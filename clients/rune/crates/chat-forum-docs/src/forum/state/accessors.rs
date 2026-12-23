//! Forum state construction, accessors, error state and composer toggles.

use std::collections::{BTreeMap, BTreeSet};

use rune::TextEdit;

use crate::error::{DomainError, DomainResult};
use crate::forum::types::*;

use super::model::{ForumInitOptions, ForumState, new_client_id};

impl ForumState {
    pub fn new(room_id: impl Into<String>) -> Self {
        Self::with_options(room_id, ForumInitOptions::default())
    }

    pub fn with_options(room_id: impl Into<String>, options: ForumInitOptions) -> Self {
        Self {
            room_id: room_id.into(),
            sort: options.sort,
            posts: Vec::new(),
            comments_by_post: BTreeMap::new(),
            collapsed_ids: BTreeSet::new(),
            my_votes: BTreeMap::new(),
            pending_posts: Vec::new(),
            pending_comments: Vec::new(),
            pending_votes: BTreeMap::new(),
            pending_deleted_posts: BTreeMap::new(),
            pending_deleted_comments: BTreeMap::new(),
            error: None,
            viewer_id: options.viewer_id,
            viewer_name: options.viewer_name,
            can_moderate: options.can_moderate,
            now_ms: options.now_ms,
            next_cursor: None,
            loading: false,
            loaded: false,
            new_post_title: TextEdit::default(),
            new_post_body: TextEdit::default(),
            new_post_tags: Vec::new(),
            reply_drafts: BTreeMap::new(),
            reply_target: None,
            selected_post_id: None,
            pending_effect: None,
            id_seq: 0,
            pending_link: None,
        }
    }

    pub fn set_error(&mut self, error: Option<DomainError>) {
        self.error = error;
    }

    pub fn clear_error(&mut self) {
        self.error = None;
    }

    pub(super) fn fail<T>(&mut self, error: DomainError) -> DomainResult<T> {
        self.error = Some(error.clone());
        Err(error)
    }

    /// Deterministic canonical UUIDv7 for client-generated idempotency keys.
    pub fn next_client_id(&mut self) -> String {
        self.id_seq = self.id_seq.wrapping_add(1);
        new_client_id(self.now_ms, self.id_seq)
    }

    pub fn post(&self, post_id: &str) -> Option<&ForumPost> {
        self.posts.iter().find(|post| post.id == post_id)
    }

    pub fn post_index(&self, post_id: &str) -> Option<usize> {
        self.posts.iter().position(|post| post.id == post_id)
    }

    pub fn thread(&self, post_id: &str) -> Option<&ForumCommentThread> {
        self.comments_by_post.get(post_id)
    }

    pub fn comment(&self, post_id: &str, comment_id: &str) -> Option<&ForumComment> {
        self.comments_by_post
            .get(post_id)
            .and_then(|thread| thread.by_id.get(comment_id))
    }

    pub fn my_vote(&self, target_type: ForumTargetType, target_id: &str) -> ForumVoteValue {
        self.my_votes
            .get(&forum_vote_key(target_type, target_id))
            .copied()
            .unwrap_or(ForumVoteValue::None)
    }

    pub fn is_collapsed(&self, comment_id: &str) -> bool {
        self.collapsed_ids.contains(comment_id)
    }

    pub fn toggle_collapsed(&mut self, comment_id: &str) {
        if !self.collapsed_ids.remove(comment_id) {
            self.collapsed_ids.insert(comment_id.to_owned());
        }
    }

    pub fn set_sort(&mut self, sort: ForumPostSort) {
        if self.sort == sort {
            return;
        }
        self.sort = sort;
        self.next_cursor = None;
    }

    pub fn post_mut(&mut self, post_id: &str) -> Option<&mut ForumPost> {
        self.posts.iter_mut().find(|post| post.id == post_id)
    }
}
