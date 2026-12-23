//! Forum vote and reaction optimistic state transitions.

use crate::error::{DomainError, DomainResult};
use crate::forum::types::*;

use super::model::{ForumState, vote_totals};

impl ForumState {
    // ---------- Votes ----------

    /// Optimistically casts/toggles a vote. Returns `false` when the desired
    /// value already matches (no-op, no event).
    pub fn apply_vote(
        &mut self,
        target_type: ForumTargetType,
        post_id: &str,
        target_id: &str,
        value: ForumVoteValue,
    ) -> DomainResult<bool> {
        let (score, upvotes, downvotes, current, _deleted) = if target_type == ForumTargetType::Post
        {
            let Some(post) = self.post(post_id) else {
                return self.fail(DomainError::not_found("post_not_found").with_field("post_id"));
            };
            if post.is_deleted() {
                return self.fail(
                    DomainError::failed_precondition("post_deleted").with_field("target_id"),
                );
            }
            (
                post.score,
                post.upvotes,
                post.downvotes,
                post.my_vote,
                false,
            )
        } else {
            let Some(comment) = self.comment(post_id, target_id) else {
                return self
                    .fail(DomainError::not_found("comment_not_found").with_field("comment_id"));
            };
            if comment.is_deleted() {
                return self.fail(
                    DomainError::failed_precondition("comment_deleted").with_field("target_id"),
                );
            }
            (
                comment.score,
                comment.upvotes,
                comment.downvotes,
                comment.my_vote,
                false,
            )
        };
        let key = forum_vote_key(target_type, target_id);
        let previous = self.my_votes.get(&key).copied().unwrap_or(current);
        if previous == value {
            self.error = None;
            return Ok(false);
        }
        let (next_score, next_up, next_down) =
            vote_totals(score, upvotes, downvotes, previous, value);
        if target_type == ForumTargetType::Post {
            if let Some(post) = self.post_mut(post_id) {
                post.score = next_score;
                post.upvotes = next_up;
                post.downvotes = next_down;
                post.my_vote = value;
            }
        } else if let Some(thread) = self.comments_by_post.get_mut(post_id) {
            if let Some(comment) = thread.by_id.get_mut(target_id) {
                comment.score = next_score;
                comment.upvotes = next_up;
                comment.downvotes = next_down;
                comment.my_vote = value;
            }
        }
        self.my_votes.insert(key.clone(), value);
        self.pending_votes
            .insert(key, ForumPendingVote { value, previous });
        self.error = None;
        Ok(true)
    }

    pub fn vote_request(
        &self,
        target_type: ForumTargetType,
        target_id: &str,
        value: ForumVoteValue,
    ) -> chat_proto::v1::SetForumVoteRequest {
        let _ = self;
        chat_proto::v1::SetForumVoteRequest {
            target_type: target_type.to_proto(),
            target_id: target_id.to_owned(),
            value: value.to_proto(),
        }
    }

    /// Applies an authoritative `ForumVoteResult` (absolute counters).
    pub fn ack_vote(
        &mut self,
        target_type: ForumTargetType,
        post_id: &str,
        target_id: &str,
        result: chat_proto::v1::ForumVoteResult,
    ) -> bool {
        let value = ForumVoteValue::from_proto(result.my_vote).unwrap_or(ForumVoteValue::None);
        let applied = if target_type == ForumTargetType::Post {
            if let Some(post) = self.post_mut(post_id) {
                post.score = result.score;
                post.upvotes = result.upvotes;
                post.downvotes = result.downvotes;
                post.my_vote = value;
                true
            } else {
                false
            }
        } else if let Some(thread) = self.comments_by_post.get_mut(post_id) {
            if let Some(comment) = thread.by_id.get_mut(target_id) {
                comment.score = result.score;
                comment.upvotes = result.upvotes;
                comment.downvotes = result.downvotes;
                comment.my_vote = value;
                true
            } else {
                false
            }
        } else {
            false
        };
        let key = forum_vote_key(target_type, target_id);
        self.pending_votes.remove(&key);
        if value == ForumVoteValue::None {
            self.my_votes.remove(&key);
        } else {
            self.my_votes.insert(key, value);
        }
        self.error = None;
        applied
    }

    /// Rolls a failed vote back to its previous value/counters.
    pub fn rollback_vote(
        &mut self,
        target_type: ForumTargetType,
        post_id: &str,
        target_id: &str,
        error: Option<DomainError>,
    ) -> bool {
        let key = forum_vote_key(target_type, target_id);
        let Some(pending) = self.pending_votes.remove(&key) else {
            self.error = error;
            return false;
        };
        let (score, upvotes, downvotes, current) = if target_type == ForumTargetType::Post {
            let Some(post) = self.post(post_id) else {
                self.error = error;
                return false;
            };
            (post.score, post.upvotes, post.downvotes, post.my_vote)
        } else {
            let Some(comment) = self.comment(post_id, target_id) else {
                self.error = error;
                return false;
            };
            (
                comment.score,
                comment.upvotes,
                comment.downvotes,
                comment.my_vote,
            )
        };
        let (score, upvotes, downvotes) =
            vote_totals(score, upvotes, downvotes, current, pending.previous);
        if pending.previous == ForumVoteValue::None {
            self.my_votes.remove(&key);
        } else {
            self.my_votes.insert(key, pending.previous);
        }
        if target_type == ForumTargetType::Post {
            if let Some(post) = self.post_mut(post_id) {
                post.score = score;
                post.upvotes = upvotes;
                post.downvotes = downvotes;
                post.my_vote = pending.previous;
            }
        } else if let Some(thread) = self.comments_by_post.get_mut(post_id) {
            if let Some(comment) = thread.by_id.get_mut(target_id) {
                comment.score = score;
                comment.upvotes = upvotes;
                comment.downvotes = downvotes;
                comment.my_vote = pending.previous;
            }
        }
        self.error = error;
        true
    }

    // ---------- Reactions ----------

    /// Forum reactions have no proto RPC/event fields yet. Keep the action
    /// disabled instead of mutating client-local chips that vanish on reload.
    pub fn toggle_reaction(
        &mut self,
        _target_type: ForumTargetType,
        _post_id: &str,
        _target_id: &str,
        _emoji: &str,
    ) -> DomainResult<()> {
        self.fail(DomainError::failed_precondition("reactions_unavailable"))
    }
}
