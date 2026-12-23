//! Forum comment tree merging, pagination and optimistic create begin.

use crate::error::{DomainError, DomainResult};
use crate::forum::types::*;

use super::model::ForumState;

impl ForumState {
    // ---------- Comments ----------

    /// Merges one ListForumComments page into the post's thread. Existing
    /// optimistic comments/children are preserved. Returns `(added, next_cursor)`.
    pub fn apply_comments_page(
        &mut self,
        post_id: &str,
        parent_id: Option<&str>,
        comments: Vec<ForumComment>,
        next_cursor: Option<String>,
    ) -> (usize, Option<String>) {
        self.apply_comments_page_checked(post_id, parent_id, comments, next_cursor)
            .unwrap_or_else(|_| {
                (
                    0,
                    self.comments_by_post
                        .get(post_id)
                        .and_then(|thread| thread.next_cursor(parent_id))
                        .map(str::to_owned),
                )
            })
    }

    /// Validated variant of [`Self::apply_comments_page`]. Rejects a page whose
    /// wire `parent_id` disagrees with the requested parent without mutating
    /// the thread or re-parenting comments.
    pub fn apply_comments_page_checked(
        &mut self,
        post_id: &str,
        parent_id: Option<&str>,
        comments: Vec<ForumComment>,
        next_cursor: Option<String>,
    ) -> DomainResult<(usize, Option<String>)> {
        let parent_key = parent_id.filter(|parent| !parent.is_empty());
        let mut checked = Vec::with_capacity(comments.len());
        for comment in comments {
            if !comment.post_id.is_empty() && comment.post_id != post_id {
                continue;
            }
            let wire_parent = comment
                .parent_id
                .as_deref()
                .filter(|parent| !parent.is_empty());
            if let Some(wire_parent) = wire_parent {
                if Some(wire_parent) != parent_key {
                    return self
                        .fail(DomainError::invalid("parent_mismatch").with_field("parent_id"));
                }
            }
            checked.push(comment);
        }
        let thread = self.comments_by_post.entry(post_id.to_owned()).or_default();
        let cursor_key = parent_key.unwrap_or("");
        let mut added = 0usize;
        for mut comment in checked {
            comment.post_id = post_id.to_owned();
            if comment.room_id.is_empty() {
                comment.room_id = self.room_id.clone();
            }
            let key = forum_vote_key(ForumTargetType::Comment, &comment.id);
            if comment.my_vote == ForumVoteValue::None {
                self.my_votes.remove(&key);
            } else {
                self.my_votes.insert(key, comment.my_vote);
            }
            if let Some(existing) = thread.by_id.get_mut(&comment.id) {
                if existing.is_deleted() && !comment.is_deleted() {
                    comment = existing.clone();
                } else if self
                    .pending_votes
                    .contains_key(&forum_vote_key(ForumTargetType::Comment, &comment.id))
                {
                    comment.my_vote = existing.my_vote;
                    comment.score = existing.score;
                    comment.upvotes = existing.upvotes;
                    comment.downvotes = existing.downvotes;
                }
                *existing = comment;
            } else {
                let id = comment.id.clone();
                let child_parent = comment
                    .parent_id
                    .clone()
                    .filter(|parent| !parent.is_empty())
                    .or_else(|| parent_key.map(str::to_owned));
                comment.parent_id = child_parent.clone();
                thread.by_id.insert(id.clone(), comment);
                match child_parent.as_deref() {
                    Some(parent) => {
                        let siblings = thread
                            .children_by_parent_id
                            .entry(parent.to_owned())
                            .or_default();
                        if !siblings.contains(&id) {
                            siblings.push(id.clone());
                        }
                    }
                    None => {
                        if !thread.root_ids.contains(&id) {
                            thread.root_ids.push(id.clone());
                        }
                    }
                }
                added += 1;
            }
        }
        let cursor = next_cursor.filter(|cursor| !cursor.is_empty());
        match &cursor {
            Some(value) => {
                thread
                    .next_cursor_by_parent
                    .insert(cursor_key.to_owned(), value.clone());
            }
            None => {
                thread.next_cursor_by_parent.remove(cursor_key);
            }
        }
        self.error = None;
        Ok((added, cursor))
    }

    /// Deep-merges a fetched full server tree into an existing thread without
    /// mutating state: union by id, server records win except local tombstones
    /// and pending votes, and existing loaded children/pending comments stay.
    pub fn merged_comment_thread(
        &self,
        post_id: &str,
        server: &ForumCommentThread,
    ) -> ForumCommentThread {
        let mut merged = self
            .comments_by_post
            .get(post_id)
            .cloned()
            .unwrap_or_default();
        for (id, remote) in &server.by_id {
            let mut next = remote.clone();
            next.post_id = post_id.to_owned();
            if next.room_id.is_empty() {
                next.room_id = self.room_id.clone();
            }
            if let Some(local) = merged.by_id.get(id) {
                if local.is_deleted() && !next.is_deleted() {
                    next = local.clone();
                } else {
                    let key = forum_vote_key(ForumTargetType::Comment, id);
                    let pending_vote = self.pending_votes.contains_key(&key)
                        || (local.my_vote != next.my_vote
                            && self.my_votes.get(&key) == Some(&local.my_vote));
                    if pending_vote {
                        next.my_vote = local.my_vote;
                        next.score = local.score;
                        next.upvotes = local.upvotes;
                        next.downvotes = local.downvotes;
                    }
                    let has_pending_children = merged
                        .children_by_parent_id
                        .get(id)
                        .is_some_and(|children| children.iter().any(|c| c.starts_with("pending:")));
                    if has_pending_children {
                        next.reply_count = next.reply_count.max(local.reply_count);
                    }
                }
                merged.by_id.insert(id.clone(), next);
            } else {
                let parent = next.parent_id.clone().filter(|parent| !parent.is_empty());
                merged.by_id.insert(id.clone(), next);
                match parent.as_deref() {
                    Some(parent) => {
                        let siblings = merged
                            .children_by_parent_id
                            .entry(parent.to_owned())
                            .or_default();
                        if !siblings.contains(id) {
                            siblings.push(id.clone());
                        }
                    }
                    None => {
                        if !merged.root_ids.contains(id) {
                            merged.root_ids.push(id.clone());
                        }
                    }
                }
            }
        }
        merged.next_cursor_by_parent = server.next_cursor_by_parent.clone();
        merged
    }

    pub fn apply_comments_page_proto(
        &mut self,
        post_id: &str,
        parent_id: Option<&str>,
        response: chat_proto::v1::ListForumCommentsResponse,
    ) -> (usize, Option<String>) {
        self.apply_comments_page(
            post_id,
            parent_id,
            response
                .comments
                .into_iter()
                .map(ForumComment::from)
                .collect(),
            if response.next_cursor.is_empty() {
                None
            } else {
                Some(response.next_cursor)
            },
        )
    }

    /// Validates and applies an optimistic comment create. Returns `Ok(None)`
    /// when the client id is already pending.
    pub fn begin_create_comment(
        &mut self,
        draft: ForumCommentDraft,
    ) -> DomainResult<Option<chat_proto::v1::CreateForumCommentRequest>> {
        if let Err(error) = validate_client_id(&draft.client_comment_id, "client_comment_id") {
            return self.fail(error);
        }
        if let Some(existing) = self
            .pending_comments
            .iter()
            .find(|entry| entry.client_id == draft.client_comment_id)
        {
            let _ = existing;
            self.error = None;
            return Ok(None);
        }
        let Some(post_index) = self.post_index(&draft.post_id) else {
            return self.fail(DomainError::not_found("post_not_found").with_field("post_id"));
        };
        if self.posts[post_index].is_deleted() {
            return self
                .fail(DomainError::failed_precondition("post_deleted").with_field("post_id"));
        }
        let parent_id = draft.parent_id.clone().filter(|id| !id.is_empty());
        let mut depth = 1u32;
        if let Some(parent) = parent_id.as_deref() {
            let parent_comment = self
                .comments_by_post
                .get(&draft.post_id)
                .and_then(|thread| thread.by_id.get(parent))
                .cloned();
            let Some(parent_comment) = parent_comment else {
                return self.fail(
                    DomainError::not_found("comment_not_found").with_field("parent_comment_id"),
                );
            };
            if parent_comment.post_id != draft.post_id {
                return self.fail(
                    DomainError::invalid("parent_post_mismatch").with_field("parent_comment_id"),
                );
            }
            if parent_comment.is_deleted() {
                return self.fail(
                    DomainError::failed_precondition("comment_deleted")
                        .with_field("parent_comment_id"),
                );
            }
            depth = parent_comment.depth + 1;
            if let Err(error) = validate_depth(depth) {
                return self.fail(error);
            }
        }
        if let Err(error) = validate_comment_body(&draft.body_markdown) {
            return self.fail(error);
        }
        let existing_count = self
            .comments_by_post
            .get(&draft.post_id)
            .map(|thread| {
                let loaded = thread.count_non_deleted();
                // Pending comments normally live in the thread, but count any
                // trailing pending writes not yet indexed so in-flight creates
                // cannot exceed the local 2,000 non-deleted cap.
                let unindexed_pending = self
                    .pending_comments
                    .iter()
                    .filter(|entry| entry.entity_id.starts_with("pending:"))
                    .filter(|entry| {
                        !thread
                            .by_id
                            .get(&entry.entity_id)
                            .is_some_and(|comment| !comment.is_deleted())
                    })
                    .count();
                loaded + unindexed_pending
            })
            .unwrap_or(0);
        if existing_count >= FORUM_COMMENTS_PER_POST_LIMIT {
            return self.fail(
                DomainError::resource_exhausted("post_full")
                    .with_field("post_id")
                    .with_limit(FORUM_COMMENTS_PER_POST_LIMIT as u64),
            );
        }
        let now = self.now_ms;
        let id = format!("pending:{}", draft.client_comment_id);
        let comment = ForumComment {
            id: id.clone(),
            room_id: self.room_id.clone(),
            post_id: draft.post_id.clone(),
            room_seq: 0,
            author_id: self.viewer_id.clone(),
            client_comment_id: draft.client_comment_id.clone(),
            parent_id: parent_id.clone(),
            depth,
            body_markdown: draft.body_markdown.clone(),
            score: 0,
            upvotes: 0,
            downvotes: 0,
            my_vote: ForumVoteValue::None,
            reply_count: 0,
            reactions: Vec::new(),
            created_at: Some(ms_to_timestamp(now)),
            edited_at: None,
            deleted_at: None,
        };
        {
            let thread = self
                .comments_by_post
                .entry(draft.post_id.clone())
                .or_default();
            thread.by_id.insert(id.clone(), comment);
            thread.children_by_parent_id.entry(id.clone()).or_default();
            match parent_id.as_deref() {
                Some(parent) => {
                    thread
                        .children_by_parent_id
                        .entry(parent.to_owned())
                        .or_default()
                        .push(id.clone());
                    if let Some(parent_comment) = thread.by_id.get_mut(parent) {
                        parent_comment.reply_count = parent_comment.reply_count.saturating_add(1);
                    }
                }
                None => thread.root_ids.push(id.clone()),
            }
        }
        if let Some(post) = self.posts.get_mut(post_index) {
            post.comment_count = post.comment_count.saturating_add(1);
        }
        self.pending_comments.push(ForumPendingWrite {
            client_id: draft.client_comment_id.clone(),
            entity_id: id,
            created_at_ms: now,
        });
        self.error = None;
        Ok(Some(chat_proto::v1::CreateForumCommentRequest {
            post_id: draft.post_id,
            parent_comment_id: parent_id.unwrap_or_default(),
            client_comment_id: draft.client_comment_id,
            body: draft.body_markdown,
        }))
    }
}
