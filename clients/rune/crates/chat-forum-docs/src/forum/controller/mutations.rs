//! Forum post/comment mutations and voting.

use crate::error::{DomainError, DomainResult};
use crate::forum::types::*;

use super::client::{ForumController, ForumRpcClient, validate_delete_request_id};

impl<R: ForumRpcClient> ForumController<R> {
    pub async fn create_post(&mut self, draft: ForumPostDraft) -> DomainResult<ForumPost> {
        let client_post_id = draft.client_post_id.clone();
        match self.state.begin_create_post(draft.clone()) {
            Ok(Some(_)) => {}
            Ok(None) => {
                // Idempotent replay: return the already pending record if present.
                if let Some(post) = self
                    .state
                    .posts
                    .iter()
                    .find(|post| post.client_post_id == client_post_id)
                {
                    return Ok(post.clone());
                }
                return Err(DomainError::failed_precondition("create_in_progress"));
            }
            Err(error) => return Err(error),
        }
        let result = self.rpc.create_post(&self.state.room_id, &draft).await;
        match result {
            Ok(proto_post) => {
                self.state
                    .ack_create_post_proto(&client_post_id, proto_post);
                self.state
                    .posts
                    .iter()
                    .find(|post| post.client_post_id == client_post_id)
                    .cloned()
                    .ok_or_else(|| DomainError::not_found("post_not_found"))
            }
            Err(error) => {
                self.state
                    .fail_create_post(&client_post_id, Some(error.clone()));
                Err(error)
            }
        }
    }

    pub async fn delete_post(&mut self, post_id: &str) -> DomainResult<()> {
        let snapshot = self.state.clone();
        let request = self.state.begin_delete_post(post_id)?;
        let Some(request) = request else {
            return Ok(());
        };
        if let Err(error) = validate_delete_request_id(&request.client_request_id) {
            self.state = snapshot;
            self.record_error(&error);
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
                // Restore full pre-mutation snapshot on failure.
                self.state = snapshot;
                self.record_error(&error);
                Err(error)
            }
        }
    }

    pub async fn create_comment(
        &mut self,
        post_id: &str,
        parent_id: Option<&str>,
        body: &str,
    ) -> DomainResult<ForumComment> {
        let client_comment_id = self.state.next_client_id();
        let draft = ForumCommentDraft {
            client_comment_id: client_comment_id.clone(),
            post_id: post_id.to_owned(),
            parent_id: parent_id.map(str::to_owned),
            body_markdown: body.to_owned(),
        };
        match self.state.begin_create_comment(draft)? {
            Some(request) => {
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
                        let comment = ForumComment::from(proto_comment);
                        self.state
                            .ack_create_comment(&client_comment_id, comment.clone());
                        Ok(comment)
                    }
                    Err(error) => {
                        self.state
                            .fail_create_comment(&client_comment_id, Some(error.clone()));
                        Err(error)
                    }
                }
            }
            None => Err(DomainError::failed_precondition("create_in_progress")),
        }
    }

    pub async fn delete_comment(&mut self, post_id: &str, comment_id: &str) -> DomainResult<()> {
        let snapshot = self.state.clone();
        let request = self.state.begin_delete_comment(post_id, comment_id)?;
        let Some(request) = request else {
            return Ok(());
        };
        if let Err(error) = validate_delete_request_id(&request.client_request_id) {
            self.state = snapshot;
            self.record_error(&error);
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
                self.state = snapshot;
                self.record_error(&error);
                Err(error)
            }
        }
    }

    pub async fn vote(
        &mut self,
        target_type: ForumTargetType,
        post_id: &str,
        target_id: &str,
        value: ForumVoteValue,
    ) -> DomainResult<()> {
        if !self
            .state
            .apply_vote(target_type, post_id, target_id, value)?
        {
            return Ok(());
        }
        let result = self.rpc.set_vote(target_type, target_id, value).await;
        match result {
            Ok(vote_result) => {
                self.state
                    .ack_vote(target_type, post_id, target_id, vote_result);
                Ok(())
            }
            Err(error) => {
                // Roll back only this vote delta, preserving concurrent changes.
                self.state
                    .rollback_vote(target_type, post_id, target_id, Some(error.clone()));
                Err(error)
            }
        }
    }
}
