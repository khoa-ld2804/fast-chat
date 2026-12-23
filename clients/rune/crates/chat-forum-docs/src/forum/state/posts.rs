//! Optimistic forum post creation, deletion and upserts.

use std::collections::BTreeMap;

use crate::error::{DomainError, DomainResult};
use crate::forum::types::*;

use super::model::{ForumState, tombstone_post};

impl ForumState {
    // ---------- Post create / delete ----------

    /// Validates and applies an optimistic post create. Returns `Ok(None)` when
    /// the same `client_post_id` is already pending (idempotent replay).
    pub fn begin_create_post(
        &mut self,
        draft: ForumPostDraft,
    ) -> DomainResult<Option<chat_proto::v1::CreateForumPostRequest>> {
        if let Err(error) = validate_client_id(&draft.client_post_id, "client_post_id") {
            return self.fail(error);
        }
        if let Some(existing) = self
            .pending_posts
            .iter()
            .find(|entry| entry.client_id == draft.client_post_id)
        {
            let id = existing.entity_id.clone();
            let _ = id;
            self.error = None;
            return Ok(None);
        }
        let title = match validate_post_title(&draft.title) {
            Ok(value) => value,
            Err(error) => return self.fail(error),
        };
        if let Err(error) = validate_post_body(&draft.body_markdown) {
            return self.fail(error);
        }
        let tags = match validate_tags(&draft.tags) {
            Ok(value) => value,
            Err(error) => return self.fail(error),
        };
        let now = self.now_ms;
        let id = format!("pending:{}", draft.client_post_id);
        let post = ForumPost {
            id: id.clone(),
            room_id: self.room_id.clone(),
            room_seq: 0,
            author_id: self.viewer_id.clone(),
            client_post_id: draft.client_post_id.clone(),
            title: title.clone(),
            body_markdown: draft.body_markdown.clone(),
            score: 0,
            upvotes: 0,
            downvotes: 0,
            my_vote: ForumVoteValue::None,
            comment_count: 0,
            pinned: false,
            tags: tags.clone(),
            created_at: Some(ms_to_timestamp(now)),
            edited_at: None,
            deleted_at: None,
            reactions: Vec::new(),
        };
        self.posts.insert(0, post);
        self.pending_posts.push(ForumPendingWrite {
            client_id: draft.client_post_id.clone(),
            entity_id: id.clone(),
            created_at_ms: now,
        });
        self.error = None;
        let request = chat_proto::v1::CreateForumPostRequest {
            room_id: self.room_id.clone(),
            client_post_id: draft.client_post_id,
            title,
            body: draft.body_markdown,
            tags,
        };
        Ok(Some(request))
    }

    /// Replaces the optimistic post with the authoritative server record.
    pub fn ack_create_post(&mut self, client_post_id: &str, server: ForumPost) -> bool {
        let Some(index) = self
            .pending_posts
            .iter()
            .position(|entry| entry.client_id == client_post_id)
        else {
            self.error = None;
            return false;
        };
        let pending = self.pending_posts.remove(index);
        let old_id = pending.entity_id;
        if let Some(thread) = self.comments_by_post.remove(&old_id) {
            let remapped: BTreeMap<String, ForumComment> = thread
                .by_id
                .into_iter()
                .map(|(key, mut comment)| {
                    comment.post_id = server.id.clone();
                    (key, comment)
                })
                .collect();
            self.comments_by_post.insert(
                server.id.clone(),
                ForumCommentThread {
                    by_id: remapped,
                    ..thread
                },
            );
        }
        self.pending_deleted_posts.remove(&server.id);
        let key = forum_vote_key(ForumTargetType::Post, &server.id);
        if server.my_vote == ForumVoteValue::None {
            self.my_votes.remove(&key);
        } else {
            self.my_votes.insert(key, server.my_vote);
        }
        match self.posts.iter().position(|post| post.id == old_id) {
            Some(post_index) => self.posts[post_index] = server,
            None => self.posts.insert(0, server),
        }
        self.error = None;
        true
    }

    pub fn ack_create_post_proto(
        &mut self,
        client_post_id: &str,
        server: chat_proto::v1::ForumPost,
    ) -> bool {
        self.ack_create_post(client_post_id, ForumPost::from(server))
    }

    /// Removes the optimistic post after a server failure.
    pub fn fail_create_post(&mut self, client_post_id: &str, error: Option<DomainError>) -> bool {
        let Some(index) = self
            .pending_posts
            .iter()
            .position(|entry| entry.client_id == client_post_id)
        else {
            self.error = error;
            return false;
        };
        let pending = self.pending_posts.remove(index);
        if let Some(post_index) = self
            .posts
            .iter()
            .position(|post| post.id == pending.entity_id)
        {
            self.posts.remove(post_index);
        }
        self.comments_by_post.remove(&pending.entity_id);
        self.error = error;
        true
    }

    pub fn can_delete_post(&self, post_id: &str) -> bool {
        self.post(post_id)
            .map(|post| post.author_id == self.viewer_id || self.can_moderate)
            .unwrap_or(false)
    }

    /// Optimistically soft-deletes a post (tombstone, comments preserved).
    pub fn begin_delete_post(
        &mut self,
        post_id: &str,
    ) -> DomainResult<Option<chat_proto::v1::DeleteForumPostRequest>> {
        let Some(index) = self.post_index(post_id) else {
            return self.fail(DomainError::not_found("post_not_found").with_field("post_id"));
        };
        if self.posts[index].is_deleted() {
            self.error = None;
            return Ok(None);
        }
        if !self.can_delete_post(post_id) {
            return self.fail(DomainError::permission_denied("not_allowed"));
        }
        let client_request_id = self.next_client_id();
        let now = self.now_ms;
        self.pending_deleted_posts
            .entry(post_id.to_owned())
            .or_insert_with(|| self.posts[index].clone());
        let post = &mut self.posts[index];
        tombstone_post(post, now);
        let key = forum_vote_key(ForumTargetType::Post, post_id);
        self.my_votes.remove(&key);
        self.pending_votes.remove(&key);
        self.error = None;
        Ok(Some(chat_proto::v1::DeleteForumPostRequest {
            post_id: post_id.to_owned(),
            client_request_id,
        }))
    }

    /// Applies an authoritative DeleteForumPost response snapshot.
    pub fn ack_delete_post(&mut self, server: ForumPost) -> bool {
        let Some(index) = self.post_index(&server.id) else {
            return false;
        };
        self.pending_deleted_posts.remove(&server.id);
        let key = forum_vote_key(ForumTargetType::Post, &server.id);
        if server.my_vote == ForumVoteValue::None {
            self.my_votes.remove(&key);
        } else {
            self.my_votes.insert(key, server.my_vote);
        }
        self.posts[index] = server;
        self.error = None;
        true
    }

    pub fn ack_delete_post_proto(&mut self, server: chat_proto::v1::ForumPost) -> bool {
        self.ack_delete_post(ForumPost::from(server))
    }

    /// Applies an authoritative create/delete result for a post.
    pub fn upsert_post(&mut self, post: ForumPost) {
        if let Some(existing) = self.posts.iter_mut().find(|p| p.id == post.id) {
            *existing = post;
        } else {
            self.posts.insert(0, post);
        }
        self.error = None;
    }

    /// Restores a full snapshot (controller rollback on failed optimistic RPC).
    pub fn restore_snapshot(&mut self, snapshot: ForumState) {
        *self = snapshot;
    }
}
