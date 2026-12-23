//! Real gRPC ForumService client + request validation/mapping.
//!
//! Uses `chat_core::ChatRpc` (authenticated tonic channel) and the generated
//! `ForumServiceClient` from `chat-proto`. Errors decode `ErrorInfo` through
//! [`DomainError::from_core`]. All request builders are pure and unit-tested.

use chat_core::{ChatRpc, CoreError};
use chat_proto::v1 as proto;

use crate::error::{DomainError, DomainResult};
use crate::forum::types::*;
use crate::validation::validate_client_request_id;

pub const MAX_CURSOR_LEN: usize = 512;

fn check_room_id(room_id: &str) -> DomainResult<()> {
    if room_id.trim().is_empty() {
        Err(DomainError::invalid("room_id_required").with_field("room_id"))
    } else {
        Ok(())
    }
}

fn check_cursor(cursor: &str) -> DomainResult<()> {
    if cursor.len() > MAX_CURSOR_LEN {
        Err(DomainError::invalid("invalid_cursor").with_field("cursor"))
    } else {
        Ok(())
    }
}

fn check_limit(limit: u32, max: u32) -> DomainResult<()> {
    if limit > max {
        Err(DomainError::invalid("invalid_limit")
            .with_field("limit")
            .with_limit(max as u64))
    } else {
        Ok(())
    }
}

pub fn build_list_posts_request(
    room_id: &str,
    sort: ForumPostSort,
    cursor: Option<&str>,
    limit: u32,
) -> DomainResult<proto::ListForumPostsRequest> {
    check_room_id(room_id)?;
    let cursor = cursor.unwrap_or("");
    check_cursor(cursor)?;
    check_limit(limit, FORUM_PAGE_LIMIT)?;
    Ok(proto::ListForumPostsRequest {
        room_id: room_id.to_owned(),
        sort: sort.to_proto(),
        cursor: cursor.to_owned(),
        limit,
    })
}

pub fn build_create_post_request(
    draft: &ForumPostDraft,
) -> DomainResult<proto::CreateForumPostRequest> {
    validate_client_id(&draft.client_post_id, "client_post_id")?;
    let title = validate_post_title(&draft.title)?;
    validate_post_body(&draft.body_markdown)?;
    let tags = validate_tags(&draft.tags)?;
    Ok(proto::CreateForumPostRequest {
        room_id: String::new(),
        client_post_id: draft.client_post_id.clone(),
        title,
        body: draft.body_markdown.clone(),
        tags,
    })
}

pub fn build_list_comments_request(
    post_id: &str,
    parent_comment_id: Option<&str>,
    cursor: Option<&str>,
    limit: u32,
) -> DomainResult<proto::ListForumCommentsRequest> {
    if post_id.trim().is_empty() {
        return Err(DomainError::invalid("post_id_required").with_field("post_id"));
    }
    let cursor = cursor.unwrap_or("");
    check_cursor(cursor)?;
    check_limit(limit, FORUM_COMMENT_PAGE_LIMIT)?;
    Ok(proto::ListForumCommentsRequest {
        post_id: post_id.to_owned(),
        parent_comment_id: parent_comment_id.unwrap_or("").to_owned(),
        cursor: cursor.to_owned(),
        limit,
    })
}

pub fn build_create_comment_request(
    post_id: &str,
    parent_comment_id: Option<&str>,
    client_comment_id: &str,
    body: &str,
) -> DomainResult<proto::CreateForumCommentRequest> {
    if post_id.trim().is_empty() {
        return Err(DomainError::invalid("post_id_required").with_field("post_id"));
    }
    validate_client_id(client_comment_id, "client_comment_id")?;
    validate_comment_body(body)?;
    Ok(proto::CreateForumCommentRequest {
        post_id: post_id.to_owned(),
        parent_comment_id: parent_comment_id.unwrap_or("").to_owned(),
        client_comment_id: client_comment_id.to_owned(),
        body: body.to_owned(),
    })
}

/// Request builders validate caller-supplied fields; server remains authoritative.
#[derive(Clone)]
pub struct ForumRpc {
    rpc: ChatRpc,
}

impl ForumRpc {
    pub fn new(rpc: ChatRpc) -> Self {
        Self { rpc }
    }

    pub fn chat_rpc(&self) -> &ChatRpc {
        &self.rpc
    }

    pub async fn list_posts(
        &self,
        room_id: &str,
        sort: ForumPostSort,
        cursor: Option<&str>,
        limit: u32,
    ) -> DomainResult<proto::ListForumPostsResponse> {
        let request = build_list_posts_request(room_id, sort, cursor, limit)?;
        let mut client = self.rpc.forum();
        client
            .list_forum_posts(request)
            .await
            .map(tonic::Response::into_inner)
            .map_err(rpc_error)
    }

    pub async fn create_post(
        &self,
        room_id: &str,
        draft: &ForumPostDraft,
    ) -> DomainResult<proto::ForumPost> {
        check_room_id(room_id)?;
        let mut request = build_create_post_request(draft)?;
        request.room_id = room_id.to_owned();
        let mut client = self.rpc.forum();
        client
            .create_forum_post(request)
            .await
            .map(tonic::Response::into_inner)
            .map_err(rpc_error)
    }

    pub async fn delete_post(
        &self,
        post_id: &str,
        client_request_id: &str,
    ) -> DomainResult<proto::ForumPost> {
        if post_id.trim().is_empty() {
            return Err(DomainError::not_found("post_not_found").with_field("post_id"));
        }
        validate_client_request_id(client_request_id, "client_request_id")?;
        let request = proto::DeleteForumPostRequest {
            post_id: post_id.to_owned(),
            client_request_id: client_request_id.to_owned(),
        };
        let mut client = self.rpc.forum();
        client
            .delete_forum_post(request)
            .await
            .map(tonic::Response::into_inner)
            .map_err(rpc_error)
    }

    pub async fn list_comments(
        &self,
        post_id: &str,
        parent_comment_id: Option<&str>,
        cursor: Option<&str>,
        limit: u32,
    ) -> DomainResult<proto::ListForumCommentsResponse> {
        let request = build_list_comments_request(post_id, parent_comment_id, cursor, limit)?;
        let mut client = self.rpc.forum();
        client
            .list_forum_comments(request)
            .await
            .map(tonic::Response::into_inner)
            .map_err(rpc_error)
    }

    pub async fn create_comment(
        &self,
        post_id: &str,
        parent_comment_id: Option<&str>,
        client_comment_id: &str,
        body: &str,
    ) -> DomainResult<proto::ForumComment> {
        let request =
            build_create_comment_request(post_id, parent_comment_id, client_comment_id, body)?;
        let mut client = self.rpc.forum();
        client
            .create_forum_comment(request)
            .await
            .map(tonic::Response::into_inner)
            .map_err(rpc_error)
    }

    pub async fn delete_comment(
        &self,
        comment_id: &str,
        client_request_id: &str,
    ) -> DomainResult<proto::ForumComment> {
        if comment_id.trim().is_empty() {
            return Err(DomainError::not_found("comment_not_found").with_field("comment_id"));
        }
        validate_client_request_id(client_request_id, "client_request_id")?;
        let request = proto::DeleteForumCommentRequest {
            comment_id: comment_id.to_owned(),
            client_request_id: client_request_id.to_owned(),
        };
        let mut client = self.rpc.forum();
        client
            .delete_forum_comment(request)
            .await
            .map(tonic::Response::into_inner)
            .map_err(rpc_error)
    }

    pub async fn set_vote(
        &self,
        target_type: ForumTargetType,
        target_id: &str,
        value: ForumVoteValue,
    ) -> DomainResult<proto::ForumVoteResult> {
        if target_id.trim().is_empty() {
            return Err(DomainError::not_found("target_not_found").with_field("target_id"));
        }
        let request = proto::SetForumVoteRequest {
            target_type: target_type.to_proto(),
            target_id: target_id.to_owned(),
            value: value.to_proto(),
        };
        let mut client = self.rpc.forum();
        client
            .set_forum_vote(request)
            .await
            .map(tonic::Response::into_inner)
            .map_err(rpc_error)
    }
}

fn rpc_error(status: tonic::Status) -> DomainError {
    let core = CoreError::from_status(status);
    DomainError::from_core(&core)
}

/// Applies an authoritative `ForumVoteResult` to a post/comment record.
pub fn apply_vote_result_to_comment(comment: &mut ForumComment, result: &proto::ForumVoteResult) {
    comment.score = result.score;
    comment.upvotes = result.upvotes;
    comment.downvotes = result.downvotes;
    comment.my_vote = ForumVoteValue::from_proto(result.my_vote).unwrap_or(ForumVoteValue::None);
}

/// Applies an authoritative `ForumVoteResult` to a post record.
pub fn apply_vote_result_to_post(post: &mut ForumPost, result: &proto::ForumVoteResult) {
    post.score = result.score;
    post.upvotes = result.upvotes;
    post.downvotes = result.downvotes;
    post.my_vote = ForumVoteValue::from_proto(result.my_vote).unwrap_or(ForumVoteValue::None);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::ErrorCode;

    fn uuid() -> String {
        "0190a8f0-3333-7000-8000-000000000001".to_owned()
    }

    #[test]
    fn list_request_validation_rejects_unclamped_over_limit() {
        let err = build_list_posts_request("room-1", ForumPostSort::Top, None, 51).unwrap_err();
        assert_eq!(err.reason, "invalid_limit");
        assert_eq!(err.limit, Some(50));
        assert_eq!(err.field.as_deref(), Some("limit"));

        let err =
            build_list_comments_request("post-1", None, Some(&"x".repeat(513)), 100).unwrap_err();
        assert_eq!(err.reason, "invalid_cursor");
        assert!(build_list_comments_request("post-1", None, None, 100).is_ok());
        assert_eq!(
            build_list_comments_request("post-1", None, None, 101)
                .unwrap_err()
                .reason,
            "invalid_limit"
        );
    }

    #[test]
    fn post_request_mapping_trims_title_keeps_body() {
        let draft = ForumPostDraft {
            client_post_id: uuid(),
            title: "  Hello  ".into(),
            body_markdown: "  body\t\n".into(),
            tags: vec![" bug ".into()],
        };
        let request = build_create_post_request(&draft).unwrap();
        assert_eq!(request.title, "Hello");
        assert_eq!(request.body, "  body\t\n");
        assert_eq!(request.tags, vec!["bug"]);
    }

    #[test]
    fn create_comment_and_vote_mapping() {
        let request =
            build_create_comment_request("post-1", Some("comment-1"), &uuid(), " reply ").unwrap();
        assert_eq!(request.parent_comment_id, "comment-1");
        assert_eq!(request.body, " reply ");
        assert_eq!(
            build_create_comment_request("post-1", None, &uuid(), "   ")
                .unwrap_err()
                .reason,
            "comment_body_empty"
        );
        let err = build_list_posts_request("", ForumPostSort::Top, None, 0).unwrap_err();
        assert_eq!(err.code, ErrorCode::InvalidArgument);
    }
}
