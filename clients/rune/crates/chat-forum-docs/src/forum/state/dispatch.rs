//! Forum action dispatch to controller effects.

use rune::TextEdit;

use crate::forum::types::*;

use super::model::{ForumAction, ForumEffect, ForumState};

impl ForumState {
    // ---------- Action dispatch (view → controller effect) ----------

    /// Applies a UI action and returns the RPC/load effect the controller must
    /// execute, if any. Validation errors are stored in `self.error`.
    /// Takes the last emitted async effect (for controllers that drive
    /// `view` without wiring dispatch return values).
    pub fn take_pending_effect(&mut self) -> Option<ForumEffect> {
        self.pending_effect.take()
    }

    pub fn dispatch(&mut self, action: ForumAction) -> Option<ForumEffect> {
        let effect = self.dispatch_inner(action);
        if effect.is_some() {
            self.pending_effect = effect.clone();
        }
        effect
    }

    fn dispatch_inner(&mut self, action: ForumAction) -> Option<ForumEffect> {
        match action {
            ForumAction::SetSort(sort) => {
                self.set_sort(sort);
                Some(ForumEffect::ListPosts {
                    room_id: self.room_id.clone(),
                    sort: self.sort,
                    cursor: None,
                    limit: FORUM_PAGE_LIMIT,
                })
            }
            ForumAction::NewPostTitle(value) => {
                self.new_post_title.text = value;
                None
            }
            ForumAction::NewPostBody(value) => {
                self.new_post_body.text = value;
                None
            }
            ForumAction::ToggleNewPostTag(tag) => {
                if let Some(pos) = self.new_post_tags.iter().position(|t| t == &tag) {
                    self.new_post_tags.remove(pos);
                } else {
                    self.new_post_tags.push(tag);
                }
                None
            }
            ForumAction::SubmitNewPost => {
                let title = std::mem::take(&mut self.new_post_title.text);
                let body = std::mem::take(&mut self.new_post_body.text);
                let tags = std::mem::take(&mut self.new_post_tags);
                let client_post_id = self.next_client_id();
                let draft = ForumPostDraft {
                    client_post_id,
                    title: title.clone(),
                    body_markdown: body.clone(),
                    tags: tags.clone(),
                };
                match self.begin_create_post(draft) {
                    Ok(Some(request)) => Some(ForumEffect::CreatePost(request)),
                    Ok(None) => None,
                    Err(_) => {
                        // Keep the draft so the user can fix the error.
                        self.new_post_title.text = title;
                        self.new_post_body.text = body;
                        self.new_post_tags = tags;
                        None
                    }
                }
            }
            ForumAction::SelectPost(Some(post_id)) => {
                self.selected_post_id = Some(post_id);
                None
            }
            ForumAction::SelectPost(None) => {
                self.selected_post_id = None;
                None
            }
            ForumAction::ToggleCollapse(comment_id) => {
                self.toggle_collapsed(&comment_id);
                None
            }
            ForumAction::ToggleReplyTarget(target_id) => {
                if self.reply_target.as_deref() == Some(target_id.as_str()) {
                    self.reply_target = None;
                } else {
                    self.reply_drafts.entry(target_id.clone()).or_default();
                    self.reply_target = Some(target_id);
                }
                None
            }
            ForumAction::ReplyDraft { target_id, body } => {
                self.reply_drafts.insert(target_id, TextEdit::new(body));
                None
            }
            ForumAction::SubmitReply {
                post_id,
                parent_id,
                target_id,
            } => {
                let body = self
                    .reply_drafts
                    .remove(&target_id)
                    .map(|edit| edit.text.clone())
                    .unwrap_or_default();
                let client_comment_id = self.next_client_id();
                let draft = ForumCommentDraft {
                    client_comment_id,
                    post_id,
                    parent_id,
                    body_markdown: body.clone(),
                };
                match self.begin_create_comment(draft) {
                    Ok(Some(request)) => Some(ForumEffect::CreateComment(request)),
                    Ok(None) => None,
                    Err(_) => {
                        self.reply_drafts.insert(target_id, TextEdit::new(body));
                        None
                    }
                }
            }
            ForumAction::DeletePost(post_id) => match self.begin_delete_post(&post_id) {
                Ok(Some(request)) => Some(ForumEffect::DeletePost(request)),
                _ => None,
            },
            ForumAction::DeleteComment {
                post_id,
                comment_id,
            } => match self.begin_delete_comment(&post_id, &comment_id) {
                Ok(Some(request)) => Some(ForumEffect::DeleteComment(request)),
                _ => None,
            },
            ForumAction::Vote {
                target_type,
                post_id,
                target_id,
                value,
            } => match self.apply_vote(target_type, &post_id, &target_id, value) {
                Ok(true) => Some(ForumEffect::SetVote(self.vote_request(
                    target_type,
                    &target_id,
                    value,
                ))),
                _ => None,
            },
            ForumAction::ToggleReaction {
                target_type,
                post_id,
                target_id,
                emoji,
            } => {
                let _ = self.toggle_reaction(target_type, &post_id, &target_id, &emoji);
                None
            }
            ForumAction::LoadMore => {
                if self.next_cursor.is_none() || self.loading {
                    return None;
                }
                self.loading = true;
                Some(ForumEffect::ListPosts {
                    room_id: self.room_id.clone(),
                    sort: self.sort,
                    cursor: self.next_cursor.clone(),
                    limit: FORUM_PAGE_LIMIT,
                })
            }
            ForumAction::LoadComments { post_id, parent_id } => {
                let cursor = self
                    .comments_by_post
                    .get(&post_id)
                    .and_then(|thread| thread.next_cursor(parent_id.as_deref()))
                    .map(str::to_owned);
                Some(ForumEffect::LoadComments {
                    post_id,
                    parent_id,
                    cursor,
                    limit: FORUM_COMMENT_PAGE_LIMIT,
                })
            }
            ForumAction::ClearError => {
                self.error = None;
                None
            }
        }
    }
}
