//! Forum feed loading, post detail opening and comment tree loading.

use crate::error::DomainResult;
use crate::forum::loader::{CommentPage, CommentTreeBuilder};
use crate::forum::state::ForumAction;
use crate::forum::types::*;

use super::client::{ForumController, ForumRpcClient};

impl<R: ForumRpcClient> ForumController<R> {
    /// Lists feed posts (page 1 replaces; `load_more` appends via cursor).
    pub async fn load_posts(&mut self, replace: bool) -> DomainResult<()> {
        let sort = self.state.sort;
        let cursor = if replace {
            None
        } else {
            match self.state.next_cursor.clone() {
                Some(cursor) => Some(cursor),
                None => return Ok(()),
            }
        };
        if !replace {
            if self.state.loading {
                return Ok(());
            }
            self.state.loading = true;
        }
        let result = self
            .rpc
            .list_posts(
                &self.state.room_id,
                sort,
                cursor.as_deref(),
                FORUM_PAGE_LIMIT,
            )
            .await;
        match result {
            Ok(response) => {
                self.state.apply_posts_page_proto(response, replace);
                Ok(())
            }
            Err(error) => {
                self.state.loading = false;
                self.record_error(&error);
                Err(error)
            }
        }
    }

    pub async fn refresh(&mut self) -> DomainResult<()> {
        self.load_posts(true).await
    }

    pub async fn load_more(&mut self) -> DomainResult<()> {
        self.load_posts(false).await
    }

    /// Paginates the complete comment tree for a post and commits it to state
    /// only after the loader generation check succeeds. The fetched tree is
    /// deep-merged with local state so pending comments, loaded children,
    /// tombstones and optimistic votes survive.
    pub async fn load_comments(&mut self, post_id: &str) -> DomainResult<()> {
        let observed = self.loader.generation();
        let mut builder = CommentTreeBuilder::new(post_id);
        while let Some(request) = builder.next_request() {
            let response = self
                .rpc
                .list_comments(
                    &request.post_id,
                    request.parent_id.as_deref(),
                    request.cursor.as_deref(),
                    request.limit,
                )
                .await?;
            let page = CommentPage {
                comments: response
                    .comments
                    .into_iter()
                    .map(ForumComment::from)
                    .collect(),
                next_cursor: if response.next_cursor.is_empty() {
                    None
                } else {
                    Some(response.next_cursor)
                },
            };
            builder.apply_page(page)?;
        }
        let thread = builder.finish();
        if self.loader.generation() != observed {
            return Ok(());
        }
        let merged = self.state.merged_comment_thread(post_id, &thread);
        if !self.loader.commit(post_id, thread, observed) {
            return Ok(());
        }
        self.state
            .comments_by_post
            .insert(post_id.to_owned(), merged);
        self.state.clear_error();
        Ok(())
    }

    /// Fetches one comment page for the requested parent/cursor and merges it
    /// into state (honors paged `LoadComments` effects).
    pub async fn load_comment_page(
        &mut self,
        post_id: &str,
        parent_id: Option<&str>,
        cursor: Option<&str>,
        limit: u32,
    ) -> DomainResult<()> {
        let observed = self.loader.generation();
        let response = self
            .rpc
            .list_comments(post_id, parent_id, cursor, limit)
            .await?;
        if self.loader.generation() != observed {
            return Ok(());
        }
        let comments = response
            .comments
            .into_iter()
            .map(ForumComment::from)
            .collect();
        let next_cursor = if response.next_cursor.is_empty() {
            None
        } else {
            Some(response.next_cursor)
        };
        self.state
            .apply_comments_page_checked(post_id, parent_id, comments, next_cursor)?;
        Ok(())
    }

    /// Convenience for the UI: open a post and lazily fetch its comments.
    pub async fn open_post(&mut self, post_id: &str) -> DomainResult<()> {
        self.state
            .dispatch(ForumAction::SelectPost(Some(post_id.to_owned())));
        if self
            .state
            .thread(post_id)
            .map(|t| t.is_empty())
            .unwrap_or(true)
        {
            self.load_comments(post_id).await?;
        }
        Ok(())
    }
}
