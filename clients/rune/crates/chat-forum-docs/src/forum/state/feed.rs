//! Forum feed page application.

use crate::forum::types::*;

use super::model::ForumState;

impl ForumState {
    // ---------- Feed loading ----------

    /// Replaces/merges a ListForumPosts page. Optimistic pending posts survive
    /// replacement; comments threads are kept. Returns the number of new posts.
    pub fn apply_posts_page(
        &mut self,
        server_posts: Vec<ForumPost>,
        next_cursor: Option<String>,
        replace: bool,
    ) -> usize {
        self.loading = false;
        self.loaded = true;
        self.next_cursor = next_cursor.filter(|cursor| !cursor.is_empty());
        let pending: Vec<ForumPost> = self
            .posts
            .iter()
            .filter(|post| post.is_pending())
            .cloned()
            .collect();
        if replace {
            self.posts = pending;
        }
        let mut added = 0usize;
        for post in server_posts {
            let key = forum_vote_key(ForumTargetType::Post, &post.id);
            if post.my_vote == ForumVoteValue::None {
                self.my_votes.remove(&key);
            } else {
                self.my_votes.insert(key, post.my_vote);
            }
            if let Some(existing) = self.posts.iter_mut().find(|p| p.id == post.id) {
                *existing = post;
            } else {
                self.posts.push(post);
                added += 1;
            }
        }
        self.error = None;
        added
    }

    pub fn apply_posts_page_proto(
        &mut self,
        response: chat_proto::v1::ListForumPostsResponse,
        replace: bool,
    ) -> usize {
        self.apply_posts_page(
            response.posts.into_iter().map(ForumPost::from).collect(),
            if response.next_cursor.is_empty() {
                None
            } else {
                Some(response.next_cursor)
            },
            replace,
        )
    }
}
