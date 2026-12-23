//! Forum RPC transport trait and controller core type.

use crate::error::{DomainError, DomainResult};
use crate::forum::loader::ForumCommentLoader;
use crate::forum::rpc::ForumRpc;
use crate::forum::state::ForumState;
use crate::forum::types::*;
use crate::validation::validate_client_request_id;

/// Minimal ForumService transport surface used by [`ForumController`].
/// Production uses [`ForumRpc`]; tests can inject an in-memory client.
#[allow(async_fn_in_trait)]
pub trait ForumRpcClient {
    async fn list_posts(
        &self,
        room_id: &str,
        sort: ForumPostSort,
        cursor: Option<&str>,
        limit: u32,
    ) -> DomainResult<chat_proto::v1::ListForumPostsResponse>;
    async fn create_post(
        &self,
        room_id: &str,
        draft: &ForumPostDraft,
    ) -> DomainResult<chat_proto::v1::ForumPost>;
    async fn delete_post(
        &self,
        post_id: &str,
        client_request_id: &str,
    ) -> DomainResult<chat_proto::v1::ForumPost>;
    async fn list_comments(
        &self,
        post_id: &str,
        parent_comment_id: Option<&str>,
        cursor: Option<&str>,
        limit: u32,
    ) -> DomainResult<chat_proto::v1::ListForumCommentsResponse>;
    async fn create_comment(
        &self,
        post_id: &str,
        parent_comment_id: Option<&str>,
        client_comment_id: &str,
        body: &str,
    ) -> DomainResult<chat_proto::v1::ForumComment>;
    async fn delete_comment(
        &self,
        comment_id: &str,
        client_request_id: &str,
    ) -> DomainResult<chat_proto::v1::ForumComment>;
    async fn set_vote(
        &self,
        target_type: ForumTargetType,
        target_id: &str,
        value: ForumVoteValue,
    ) -> DomainResult<chat_proto::v1::ForumVoteResult>;
}

impl ForumRpcClient for ForumRpc {
    async fn list_posts(
        &self,
        room_id: &str,
        sort: ForumPostSort,
        cursor: Option<&str>,
        limit: u32,
    ) -> DomainResult<chat_proto::v1::ListForumPostsResponse> {
        ForumRpc::list_posts(self, room_id, sort, cursor, limit).await
    }
    async fn create_post(
        &self,
        room_id: &str,
        draft: &ForumPostDraft,
    ) -> DomainResult<chat_proto::v1::ForumPost> {
        ForumRpc::create_post(self, room_id, draft).await
    }
    async fn delete_post(
        &self,
        post_id: &str,
        client_request_id: &str,
    ) -> DomainResult<chat_proto::v1::ForumPost> {
        ForumRpc::delete_post(self, post_id, client_request_id).await
    }
    async fn list_comments(
        &self,
        post_id: &str,
        parent_comment_id: Option<&str>,
        cursor: Option<&str>,
        limit: u32,
    ) -> DomainResult<chat_proto::v1::ListForumCommentsResponse> {
        ForumRpc::list_comments(self, post_id, parent_comment_id, cursor, limit).await
    }
    async fn create_comment(
        &self,
        post_id: &str,
        parent_comment_id: Option<&str>,
        client_comment_id: &str,
        body: &str,
    ) -> DomainResult<chat_proto::v1::ForumComment> {
        ForumRpc::create_comment(self, post_id, parent_comment_id, client_comment_id, body).await
    }
    async fn delete_comment(
        &self,
        comment_id: &str,
        client_request_id: &str,
    ) -> DomainResult<chat_proto::v1::ForumComment> {
        ForumRpc::delete_comment(self, comment_id, client_request_id).await
    }
    async fn set_vote(
        &self,
        target_type: ForumTargetType,
        target_id: &str,
        value: ForumVoteValue,
    ) -> DomainResult<chat_proto::v1::ForumVoteResult> {
        ForumRpc::set_vote(self, target_type, target_id, value).await
    }
}

pub(super) fn validate_delete_request_id(client_request_id: &str) -> DomainResult<()> {
    if client_request_id.is_empty() {
        return Err(DomainError::invalid("invalid_idempotency_key").with_field("client_request_id"));
    }
    validate_client_request_id(client_request_id, "client_request_id")
}

pub struct ForumController<R = ForumRpc> {
    pub state: ForumState,
    pub rpc: R,
    pub loader: ForumCommentLoader,
}

impl<R> ForumController<R> {
    pub fn with_rpc(rpc: R, state: ForumState) -> Self {
        Self {
            state,
            rpc,
            loader: ForumCommentLoader::new(),
        }
    }
}

impl ForumController<ForumRpc> {
    pub fn new(rpc: ForumRpc, state: ForumState) -> Self {
        Self::with_rpc(rpc, state)
    }
}

impl<R: ForumRpcClient> ForumController<R> {
    pub(super) fn record_error(&mut self, error: &DomainError) {
        self.state.set_error(Some(error.clone()));
    }
}
