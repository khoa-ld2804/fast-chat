//! Forum comment acknowledgement, failure rollback and delete flows.

use crate::error::{DomainError, DomainResult};
use crate::forum::types::*;

use super::model::{ForumState, tombstone_comment};

impl ForumState {
    /// Replaces the optimistic comment (and remaps any optimistic descendants)
    /// with the authoritative server record.
    pub fn ack_create_comment(&mut self, client_comment_id: &str, server: ForumComment) -> bool {
        let Some(index) = self
            .pending_comments
            .iter()
            .position(|entry| entry.client_id == client_comment_id)
        else {
            self.error = None;
            return false;
        };
        let pending = self.pending_comments.remove(index);
        let old_id = pending.entity_id;
        let post_id = server.post_id.clone();
        let server_id = server.id.clone();
        let server_vote = server.my_vote;
        let pending_descendant_ids: Vec<String> = self
            .pending_comments
            .iter()
            .filter(|entry| entry.entity_id != old_id)
            .map(|entry| entry.entity_id.clone())
            .collect();
        let Some(thread) = self.comments_by_post.get_mut(&post_id) else {
            self.error = None;
            return false;
        };
        if let Some(mut old) = thread.by_id.remove(&old_id) {
            if old.id != server_id {
                if let Some(parent) = old.parent_id.clone() {
                    if let Some(siblings) = thread.children_by_parent_id.get_mut(&parent) {
                        for id in siblings.iter_mut() {
                            if *id == old.id {
                                *id = server_id.clone();
                            }
                        }
                    }
                } else if let Some(pos) = thread.root_ids.iter().position(|r| r == &old.id) {
                    thread.root_ids[pos] = server_id.clone();
                }
                if let Some(children) = thread.children_by_parent_id.remove(&old.id) {
                    for child_id in &children {
                        if let Some(child) = thread.by_id.get_mut(child_id) {
                            if pending_descendant_ids.contains(child_id) {
                                child.parent_id = Some(server_id.clone());
                            }
                        }
                    }
                    thread
                        .children_by_parent_id
                        .insert(server_id.clone(), children);
                }
                // Pending descendants whose parent was the optimistic comment id.
                for descendant in &pending_descendant_ids {
                    if let Some(child) = thread.by_id.get_mut(descendant) {
                        if child.parent_id.as_deref() == Some(old_id.as_str()) {
                            child.parent_id = Some(server_id.clone());
                        }
                    }
                }
                old.id = server_id.clone();
            }
            let client_comment_id = server.client_comment_id.clone();
            let mut stored = server;
            stored.client_comment_id = client_comment_id;
            thread.by_id.insert(server_id.clone(), stored);
        } else {
            thread.by_id.insert(server_id.clone(), server);
        }
        let vote_key = forum_vote_key(ForumTargetType::Comment, &server_id);
        if server_vote == ForumVoteValue::None {
            self.my_votes.remove(&vote_key);
        } else {
            self.my_votes.insert(vote_key, server_vote);
        }
        self.error = None;
        true
    }

    pub fn ack_create_comment_proto(
        &mut self,
        client_comment_id: &str,
        server: chat_proto::v1::ForumComment,
    ) -> bool {
        self.ack_create_comment(client_comment_id, ForumComment::from(server))
    }

    /// Removes the optimistic comment subtree after a server failure.
    pub fn fail_create_comment(
        &mut self,
        client_comment_id: &str,
        error: Option<DomainError>,
    ) -> bool {
        let Some(index) = self
            .pending_comments
            .iter()
            .position(|entry| entry.client_id == client_comment_id)
        else {
            self.error = error;
            return false;
        };
        let pending = self.pending_comments.remove(index);
        let removed_ids = self.remove_comment_subtree_by_entity(&pending.entity_id);
        for removed in removed_ids {
            self.pending_comments
                .retain(|entry| entry.entity_id != removed);
        }
        self.error = error;
        true
    }

    fn remove_comment_subtree_by_entity(&mut self, entity_id: &str) -> Vec<String> {
        let mut post_id: Option<String> = None;
        for (pid, thread) in &self.comments_by_post {
            if thread.by_id.contains_key(entity_id) {
                post_id = Some(pid.clone());
                break;
            }
        }
        let Some(post_id) = post_id else {
            return Vec::new();
        };
        let Some(thread) = self.comments_by_post.get_mut(&post_id) else {
            return Vec::new();
        };
        let Some(comment) = thread.by_id.get(entity_id).cloned() else {
            return Vec::new();
        };
        if comment.is_deleted() {
            return Vec::new();
        }
        let mut to_remove = vec![entity_id.to_owned()];
        let mut cursor = 0usize;
        while cursor < to_remove.len() {
            let current = to_remove[cursor].clone();
            cursor += 1;
            if let Some(children) = thread.children_by_parent_id.get(&current).cloned() {
                for child in children {
                    if !to_remove.contains(&child) {
                        to_remove.push(child);
                    }
                }
            }
        }
        let mut removed_non_deleted = 0usize;
        for id in &to_remove {
            if let Some(removed) = thread.by_id.remove(id) {
                if !removed.is_deleted() {
                    removed_non_deleted += 1;
                }
                let key = forum_vote_key(ForumTargetType::Comment, id);
                self.my_votes.remove(&key);
                self.pending_votes.remove(&key);
            }
            thread.children_by_parent_id.remove(id);
        }
        if let Some(parent) = comment.parent_id.as_deref() {
            if let Some(siblings) = thread.children_by_parent_id.get_mut(parent) {
                siblings.retain(|id| !to_remove.contains(id));
            }
            if let Some(parent_comment) = thread.by_id.get_mut(parent) {
                parent_comment.reply_count = parent_comment
                    .reply_count
                    .saturating_sub(removed_non_deleted as u32);
            }
        } else {
            thread.root_ids.retain(|id| !to_remove.contains(id));
        }
        if let Some(post) = self.posts.iter_mut().find(|post| post.id == post_id) {
            post.comment_count = post
                .comment_count
                .saturating_sub(removed_non_deleted as u32);
        }
        to_remove
    }

    /// Optimistically soft-deletes a comment (tombstone keeps children).
    pub fn begin_delete_comment(
        &mut self,
        post_id: &str,
        comment_id: &str,
    ) -> DomainResult<Option<chat_proto::v1::DeleteForumCommentRequest>> {
        let Some(comment) = self.comment(post_id, comment_id).cloned() else {
            return self.fail(DomainError::not_found("comment_not_found").with_field("comment_id"));
        };
        if comment.is_deleted() {
            self.error = None;
            return Ok(None);
        }
        if comment.author_id != self.viewer_id && !self.can_moderate {
            return self.fail(DomainError::permission_denied("not_allowed"));
        }
        let client_request_id = self.next_client_id();
        let now = self.now_ms;
        let parent_id = comment.parent_id.clone();
        let was_deleted = comment.is_deleted();
        self.pending_deleted_comments
            .entry(comment_id.to_owned())
            .or_insert_with(|| comment.clone());
        if let Some(thread) = self.comments_by_post.get_mut(post_id) {
            if let Some(stored) = thread.by_id.get_mut(comment_id) {
                tombstone_comment(stored, now);
            }
            if let Some(parent) = parent_id.as_deref() {
                if let Some(parent_comment) = thread.by_id.get_mut(parent) {
                    parent_comment.reply_count = parent_comment.reply_count.saturating_sub(1);
                }
            }
        }
        if !was_deleted {
            if let Some(post) = self.post_mut(post_id) {
                post.comment_count = post.comment_count.saturating_sub(1);
            }
        }
        let key = forum_vote_key(ForumTargetType::Comment, comment_id);
        self.my_votes.remove(&key);
        self.pending_votes.remove(&key);
        self.error = None;
        Ok(Some(chat_proto::v1::DeleteForumCommentRequest {
            comment_id: comment_id.to_owned(),
            client_request_id,
        }))
    }

    /// Applies the authoritative DeleteForumComment tombstone response.
    pub fn ack_delete_comment(&mut self, server: ForumComment) -> bool {
        let post_id = server.post_id.clone();
        self.pending_deleted_comments.remove(&server.id);
        let Some(thread) = self.comments_by_post.get_mut(&post_id) else {
            return false;
        };
        if let Some(existing) = thread.by_id.get_mut(&server.id) {
            let was_deleted = existing.is_deleted();
            let parent_id = server.parent_id.clone();
            *existing = server;
            if !was_deleted {
                // Server response may arrive without our optimistic decrement.
                if let Some(post) = self.post_mut(&post_id) {
                    if post.comment_count > 0 {
                        post.comment_count = post.comment_count.saturating_sub(1);
                    }
                }
                if let Some(parent) = parent_id.as_deref() {
                    if let Some(thread) = self.comments_by_post.get_mut(&post_id) {
                        if let Some(parent_comment) = thread.by_id.get_mut(parent) {
                            parent_comment.reply_count =
                                parent_comment.reply_count.saturating_sub(1);
                        }
                    }
                }
            }
            true
        } else {
            false
        }
    }

    pub fn ack_delete_comment_proto(&mut self, server: chat_proto::v1::ForumComment) -> bool {
        self.ack_delete_comment(ForumComment::from(server))
    }

    /// Rolls back a failed optimistic post delete from the pre-delete snapshot
    /// only, preserving drafts, pending writes and other concurrent edits.
    pub fn fail_delete_post(&mut self, post_id: &str, error: DomainError) -> bool {
        let Some(original) = self.pending_deleted_posts.remove(post_id) else {
            self.error = Some(error);
            return false;
        };
        let Some(index) = self.post_index(post_id) else {
            self.error = Some(error);
            return false;
        };
        let key = forum_vote_key(ForumTargetType::Post, post_id);
        if original.my_vote == ForumVoteValue::None {
            self.my_votes.remove(&key);
        } else {
            self.my_votes.insert(key.clone(), original.my_vote);
        }
        self.pending_votes.remove(&key);
        self.posts[index] = original;
        self.error = Some(error);
        true
    }

    /// Rolls back a failed optimistic comment delete without replacing the rest
    /// of the thread (drafts/replies typed while the RPC was in flight survive).
    pub fn fail_delete_comment(&mut self, comment_id: &str, error: DomainError) -> bool {
        let Some(original) = self.pending_deleted_comments.remove(comment_id) else {
            self.error = Some(error);
            return false;
        };
        let was_deleted = {
            let Some(thread) = self.comments_by_post.get_mut(&original.post_id) else {
                self.error = Some(error);
                return false;
            };
            let Some(existing) = thread.by_id.get_mut(&original.id) else {
                self.error = Some(error);
                return false;
            };
            let was_deleted = existing.is_deleted();
            *existing = original.clone();
            was_deleted
        };
        if !was_deleted {
            if let Some(post) = self.post_mut(&original.post_id) {
                post.comment_count = post.comment_count.saturating_add(1);
            }
            if let Some(parent) = original.parent_id.as_deref() {
                if let Some(parent_comment) = self
                    .comments_by_post
                    .get_mut(&original.post_id)
                    .and_then(|thread| thread.by_id.get_mut(parent))
                {
                    parent_comment.reply_count = parent_comment.reply_count.saturating_add(1);
                }
            }
        }
        let key = forum_vote_key(ForumTargetType::Comment, &original.id);
        if original.my_vote == ForumVoteValue::None {
            self.my_votes.remove(&key);
        } else {
            self.my_votes.insert(key.clone(), original.my_vote);
        }
        self.pending_votes.remove(&key);
        self.error = Some(error);
        true
    }
}
