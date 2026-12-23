//! Forum remote outcome application and optimistic failure rollback.

use crate::error::{DomainError, DomainResult};
use crate::forum::state::{ForumEffect, ForumState};
use crate::forum::types::*;

/// Result payload of a single Forum RPC effect. The integration layer keeps
/// the authoritative UI [`ForumState`] and applies this outcome on return, so
/// drafts/actions made while the RPC was in flight are never overwritten.
#[derive(Debug, Clone)]
pub enum ForumRemoteOutcome {
    PostsPage {
        replace: bool,
        response: chat_proto::v1::ListForumPostsResponse,
    },
    PostCreated {
        client_post_id: String,
        post: chat_proto::v1::ForumPost,
    },
    PostDeleted {
        post: chat_proto::v1::ForumPost,
    },
    CommentCreated {
        client_comment_id: String,
        comment: chat_proto::v1::ForumComment,
    },
    CommentDeleted {
        comment: chat_proto::v1::ForumComment,
    },
    Vote {
        target_type: i32,
        target_id: String,
        result: chat_proto::v1::ForumVoteResult,
    },
    CommentsPage {
        post_id: String,
        parent_id: Option<String>,
        response: chat_proto::v1::ListForumCommentsResponse,
    },
}

/// Applies a server outcome to the current UI state using ack/merge reducers
/// only (never replaces the whole `ForumState`).
pub fn apply_remote_outcome(
    state: &mut ForumState,
    effect: &ForumEffect,
    outcome: ForumRemoteOutcome,
) -> DomainResult<()> {
    match outcome {
        ForumRemoteOutcome::PostsPage { replace, response } => {
            if !matches!(effect, ForumEffect::ListPosts { .. }) {
                return Err(DomainError::failed_precondition("effect_mismatch"));
            }
            state.apply_posts_page_proto(response, replace);
            Ok(())
        }
        ForumRemoteOutcome::PostCreated {
            client_post_id,
            post,
        } => {
            if !matches!(effect, ForumEffect::CreatePost(_)) {
                return Err(DomainError::failed_precondition("effect_mismatch"));
            }
            state.ack_create_post_proto(&client_post_id, post);
            Ok(())
        }
        ForumRemoteOutcome::PostDeleted { post } => {
            if !matches!(effect, ForumEffect::DeletePost(_)) {
                return Err(DomainError::failed_precondition("effect_mismatch"));
            }
            state.ack_delete_post_proto(post);
            Ok(())
        }
        ForumRemoteOutcome::CommentCreated {
            client_comment_id,
            comment,
        } => {
            if !matches!(effect, ForumEffect::CreateComment(_)) {
                return Err(DomainError::failed_precondition("effect_mismatch"));
            }
            state.ack_create_comment_proto(&client_comment_id, comment);
            Ok(())
        }
        ForumRemoteOutcome::CommentDeleted { comment } => {
            if !matches!(effect, ForumEffect::DeleteComment(_)) {
                return Err(DomainError::failed_precondition("effect_mismatch"));
            }
            state.ack_delete_comment_proto(comment);
            Ok(())
        }
        ForumRemoteOutcome::Vote {
            target_type,
            target_id,
            result,
        } => {
            if !matches!(effect, ForumEffect::SetVote(_)) {
                return Err(DomainError::failed_precondition("effect_mismatch"));
            }
            let target_type = ForumTargetType::from_proto(target_type)?;
            let post_id = if target_type == ForumTargetType::Post {
                target_id.clone()
            } else {
                state
                    .comments_by_post
                    .iter()
                    .find(|(_, thread)| thread.by_id.contains_key(&target_id))
                    .map(|(post_id, _)| post_id.clone())
                    .unwrap_or_default()
            };
            state.ack_vote(target_type, &post_id, &target_id, result);
            Ok(())
        }
        ForumRemoteOutcome::CommentsPage {
            post_id,
            parent_id,
            response,
        } => {
            if !matches!(effect, ForumEffect::LoadComments { .. }) {
                return Err(DomainError::failed_precondition("effect_mismatch"));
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
            state.apply_comments_page_checked(
                &post_id,
                parent_id.as_deref(),
                comments,
                next_cursor,
            )?;
            Ok(())
        }
    }
}

/// Applies a failed RPC effect targeted at its optimistic entry only.
pub fn apply_remote_error(state: &mut ForumState, effect: &ForumEffect, error: DomainError) {
    match effect {
        ForumEffect::ListPosts { .. } => {
            state.loading = false;
            state.error = Some(error);
        }
        ForumEffect::CreatePost(request) => {
            state.fail_create_post(&request.client_post_id, Some(error));
        }
        ForumEffect::DeletePost(request) => {
            state.fail_delete_post(&request.post_id, error);
        }
        ForumEffect::CreateComment(request) => {
            state.fail_create_comment(&request.client_comment_id, Some(error));
        }
        ForumEffect::DeleteComment(request) => {
            state.fail_delete_comment(&request.comment_id, error);
        }
        ForumEffect::SetVote(request) => {
            let Ok(target_type) = ForumTargetType::from_proto(request.target_type) else {
                state.error = Some(error);
                return;
            };
            let post_id = if target_type == ForumTargetType::Post {
                request.target_id.clone()
            } else {
                state
                    .comments_by_post
                    .iter()
                    .find(|(_, thread)| thread.by_id.contains_key(&request.target_id))
                    .map(|(post_id, _)| post_id.clone())
                    .unwrap_or_default()
            };
            state.rollback_vote(target_type, &post_id, &request.target_id, Some(error));
        }
        ForumEffect::LoadComments { .. } => {
            state.error = Some(error);
        }
    }
}
