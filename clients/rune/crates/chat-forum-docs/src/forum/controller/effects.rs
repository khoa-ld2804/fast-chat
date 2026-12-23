//! Forum effect execution on the controller and standalone RPC runner.

use crate::error::{DomainError, DomainResult};
use crate::forum::rpc::ForumRpc;
use crate::forum::state::ForumEffect;
use crate::forum::types::*;

use super::client::{ForumController, ForumRpcClient, validate_delete_request_id};
use super::remote::ForumRemoteOutcome;

impl<R: ForumRpcClient> ForumController<R> {
    /// Executes one effect emitted by [`ForumState::dispatch`].
    pub async fn execute_effect(&mut self, effect: ForumEffect) -> DomainResult<()> {
        match effect {
            ForumEffect::ListPosts {
                room_id: _,
                sort,
                cursor,
                limit: _,
            } => {
                let replace = cursor.is_none();
                if sort != self.state.sort {
                    self.state.set_sort(sort);
                }
                self.load_posts(replace).await
            }
            ForumEffect::CreatePost(request) => {
                let draft = ForumPostDraft {
                    client_post_id: request.client_post_id.clone(),
                    title: request.title.clone(),
                    body_markdown: request.body.clone(),
                    tags: request.tags.clone(),
                };
                let client_id = draft.client_post_id.clone();
                let result = self.rpc.create_post(&self.state.room_id, &draft).await;
                match result {
                    Ok(proto_post) => {
                        self.state.ack_create_post_proto(&client_id, proto_post);
                        Ok(())
                    }
                    Err(error) => {
                        self.state.fail_create_post(&client_id, Some(error.clone()));
                        Err(error)
                    }
                }
            }
            ForumEffect::DeletePost(request) => {
                if let Err(error) = validate_delete_request_id(&request.client_request_id) {
                    self.record_error(&error);
                    let _ = self.load_posts(true).await;
                    return Err(error);
                }
                let result = self
                    .rpc
                    .delete_post(&request.post_id, &request.client_request_id)
                    .await;
                match result {
                    Ok(proto_post) => {
                        self.state.ack_delete_post_proto(proto_post);
                        Ok(())
                    }
                    Err(error) => {
                        self.record_error(&error);
                        // Authoritative refetch restores the post from server.
                        let _ = self.load_posts(true).await;
                        Err(error)
                    }
                }
            }
            ForumEffect::CreateComment(request) => {
                let client_id = request.client_comment_id.clone();
                let result = self
                    .rpc
                    .create_comment(
                        &request.post_id,
                        if request.parent_comment_id.is_empty() {
                            None
                        } else {
                            Some(request.parent_comment_id.as_str())
                        },
                        &request.client_comment_id,
                        &request.body,
                    )
                    .await;
                match result {
                    Ok(proto_comment) => {
                        self.state
                            .ack_create_comment_proto(&client_id, proto_comment);
                        Ok(())
                    }
                    Err(error) => {
                        self.state
                            .fail_create_comment(&client_id, Some(error.clone()));
                        Err(error)
                    }
                }
            }
            ForumEffect::DeleteComment(request) => {
                if let Err(error) = validate_delete_request_id(&request.client_request_id) {
                    self.record_error(&error);
                    let post_id = self
                        .state
                        .comments_by_post
                        .iter()
                        .find(|(_, thread)| thread.by_id.contains_key(&request.comment_id))
                        .map(|(post_id, _)| post_id.clone());
                    if let Some(post_id) = post_id {
                        let _ = self.load_comments(&post_id).await;
                    }
                    return Err(error);
                }
                let result = self
                    .rpc
                    .delete_comment(&request.comment_id, &request.client_request_id)
                    .await;
                match result {
                    Ok(proto_comment) => {
                        self.state.ack_delete_comment_proto(proto_comment);
                        Ok(())
                    }
                    Err(error) => {
                        self.record_error(&error);
                        let post_id = self
                            .state
                            .comments_by_post
                            .iter()
                            .find(|(_, thread)| thread.by_id.contains_key(&request.comment_id))
                            .map(|(post_id, _)| post_id.clone());
                        if let Some(post_id) = post_id {
                            let _ = self.load_comments(&post_id).await;
                        }
                        Err(error)
                    }
                }
            }
            ForumEffect::SetVote(request) => {
                let value = ForumVoteValue::from_proto(request.value)?;
                let target_type = ForumTargetType::from_proto(request.target_type)?;
                let (post_id, target_id) = if target_type == ForumTargetType::Post {
                    (request.target_id.clone(), request.target_id.clone())
                } else {
                    let post_id = self
                        .state
                        .comments_by_post
                        .iter()
                        .find(|(_, thread)| thread.by_id.contains_key(&request.target_id))
                        .map(|(post_id, _)| post_id.clone())
                        .unwrap_or_default();
                    (post_id, request.target_id.clone())
                };
                let post_key = post_id.clone();
                let result = self.rpc.set_vote(target_type, &target_id, value).await;
                match result {
                    Ok(vote_result) => {
                        self.state
                            .ack_vote(target_type, &post_key, &target_id, vote_result);
                        Ok(())
                    }
                    Err(error) => {
                        self.state.rollback_vote(
                            target_type,
                            &post_key,
                            &target_id,
                            Some(error.clone()),
                        );
                        Err(error)
                    }
                }
            }
            ForumEffect::LoadComments {
                post_id,
                parent_id,
                cursor,
                limit,
            } => {
                self.load_comment_page(&post_id, parent_id.as_deref(), cursor.as_deref(), limit)
                    .await
            }
        }
    }

    /// Consumes and executes a queued effect from `state.dispatch`.
    pub async fn pump_effect(&mut self) -> Option<DomainResult<()>> {
        let effect = self.state.take_pending_effect()?;
        Some(self.execute_effect(effect).await)
    }
}

/// Executes exactly one `ForumEffect` RPC without owning or mutating
/// [`ForumState`]. Callers apply the returned outcome to their live state.
pub async fn execute_effect_rpc(
    rpc: &ForumRpc,
    effect: &ForumEffect,
) -> DomainResult<ForumRemoteOutcome> {
    match effect {
        ForumEffect::ListPosts {
            room_id,
            sort,
            cursor,
            limit,
        } => {
            let response = rpc
                .list_posts(room_id, *sort, cursor.as_deref(), *limit)
                .await?;
            Ok(ForumRemoteOutcome::PostsPage {
                replace: cursor.is_none(),
                response,
            })
        }
        ForumEffect::CreatePost(request) => {
            let draft = ForumPostDraft {
                client_post_id: request.client_post_id.clone(),
                title: request.title.clone(),
                body_markdown: request.body.clone(),
                tags: request.tags.clone(),
            };
            let client_post_id = request.client_post_id.clone();
            let post = rpc.create_post(&request.room_id, &draft).await?;
            Ok(ForumRemoteOutcome::PostCreated {
                client_post_id,
                post,
            })
        }
        ForumEffect::DeletePost(request) => {
            if request.post_id.trim().is_empty() {
                return Err(DomainError::not_found("post_not_found").with_field("post_id"));
            }
            validate_delete_request_id(&request.client_request_id)?;
            let post = rpc
                .delete_post(&request.post_id, &request.client_request_id)
                .await?;
            Ok(ForumRemoteOutcome::PostDeleted { post })
        }
        ForumEffect::CreateComment(request) => {
            let parent = Some(request.parent_comment_id.as_str()).filter(|p| !p.is_empty());
            let client_comment_id = request.client_comment_id.clone();
            let comment = rpc
                .create_comment(
                    &request.post_id,
                    parent,
                    &request.client_comment_id,
                    &request.body,
                )
                .await?;
            Ok(ForumRemoteOutcome::CommentCreated {
                client_comment_id,
                comment,
            })
        }
        ForumEffect::DeleteComment(request) => {
            let comment = rpc
                .delete_comment(&request.comment_id, &request.client_request_id)
                .await?;
            Ok(ForumRemoteOutcome::CommentDeleted { comment })
        }
        ForumEffect::SetVote(request) => {
            let target_type = ForumTargetType::from_proto(request.target_type)?;
            let value = ForumVoteValue::from_proto(request.value)?;
            let result = rpc.set_vote(target_type, &request.target_id, value).await?;
            Ok(ForumRemoteOutcome::Vote {
                target_type: request.target_type,
                target_id: request.target_id.clone(),
                result,
            })
        }
        ForumEffect::LoadComments {
            post_id,
            parent_id,
            cursor,
            limit,
        } => {
            let response = rpc
                .list_comments(
                    post_id,
                    parent_id.as_deref().filter(|p| !p.is_empty()),
                    cursor.as_deref(),
                    *limit,
                )
                .await?;
            Ok(ForumRemoteOutcome::CommentsPage {
                post_id: post_id.clone(),
                parent_id: parent_id.clone().filter(|p| !p.is_empty()),
                response,
            })
        }
    }
}
