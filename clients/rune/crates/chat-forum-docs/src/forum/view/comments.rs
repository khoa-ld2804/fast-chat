//! Forum comment row view with connectors, voting and reply controls.

use chat_ui::kit::{
    Comment, CommentVariant, Style,
};
use chat_ui::primitives::{ButtonKind, button, danger_button};
use chat_ui::theme::{ChatTokens, scale};
use rune::{El, TextEdit, col, el, row, text_input};

use crate::documents::view::plain_markdown;
use crate::forum::loader::ThreadConnector;
use crate::forum::state::{ForumAction, ForumState};
use crate::forum::types::*;
use crate::i18n::t as i18n_t;

use super::feed::{forum_time_label, score_i32, vote_state};
use super::host::ForumHost;
use super::shared::{author_initials, author_label};

#[allow(clippy::too_many_arguments)]
pub(super) fn comment_row<S: ForumHost + 'static>(
    forum: &ForumState,
    thread: &ForumCommentThread,
    post_id: &str,
    connector: &ThreadConnector,
    t: &ChatTokens,
    compact: bool,
) -> El {
    let comment_id = connector.comment_id.as_str();
    let Some(comment) = thread.by_id.get(comment_id) else {
        return el();
    };
    let collapsed = forum.is_collapsed(comment_id);
    let flat = connector.flat;
    let hidden = connector.hidden_reply_count;
    let depth = connector.depth;
    let deleted = comment.is_deleted();
    let open_reply = forum.reply_target.as_deref() == Some(comment_id);
    let can_delete = comment.author_id == forum.viewer_id || forum.can_moderate;
    let s = Style::from_tokens(t).compact(compact);

    let variant = if deleted {
        CommentVariant::Deleted
    } else if collapsed {
        CommentVariant::Collapsed
    } else if flat {
        CommentVariant::DepthCapped
    } else if depth > 1 {
        CommentVariant::Nested
    } else {
        CommentVariant::TopLevel
    };
    let core = Comment::new(
        author_label(&comment.author_id),
        author_initials(&comment.author_id),
        forum_time_label(comment.created_at_ms()),
        plain_markdown(&comment.body_markdown),
    )
    .variant(variant)
    .depth(depth.clamp(1, 4) as u8)
    .score(score_i32(comment.score))
    .vote(vote_state(
        forum.my_vote(ForumTargetType::Comment, comment_id),
    ))
    .hidden_replies(hidden);
    let mut core = core.build(&s);
    if collapsed {
        let toggle_id = comment_id.to_owned();
        core = core
            .key(if hidden > 0 {
                format!("replies-hidden-{comment_id}")
            } else {
                format!("collapse-{comment_id}")
            })
            .on_press(move |s: &mut S| {
                s.forum_mut()
                    .dispatch(ForumAction::ToggleCollapse(toggle_id.clone()));
            });
    } else if !deleted {
        let target = comment_id.to_owned();
        core = core
            .key(format!("reply-toggle-{comment_id}"))
            .on_press(move |s: &mut S| {
                s.forum_mut()
                    .dispatch(ForumAction::ToggleReplyTarget(target.clone()));
            });
    }
    let mut body = col()
        .key(format!("forum-comment-{comment_id}"))
        .w_full()
        .min_w(0.0)
        .gap(scale::SPACE_1)
        .child(core);

    if !deleted {
        if can_delete {
            let comment_delete = comment_id.to_owned();
            let post_delete = post_id.to_owned();
            body = body.child(
                row().w_full().justify_end().child(
                    danger_button(t, &i18n_t("forum.delete"))
                        .key(format!("comment-delete-{comment_id}"))
                        .h(28.0)
                        .on_press(move |s: &mut S| {
                            s.forum_mut().dispatch(ForumAction::DeleteComment {
                                post_id: post_delete.clone(),
                                comment_id: comment_delete.clone(),
                            });
                        }),
                ),
            );
        }
        if open_reply {
            let fallback = TextEdit::default();
            let edit = forum.reply_drafts.get(comment_id).unwrap_or(&fallback);
            let key_target = comment_id.to_owned();
            let field = text_input(edit, t.body())
                .key(format!("reply-input-{comment_id}"))
                .label(&i18n_t("forum.reply"))
                .placeholder(&i18n_t("forum.replyPlaceholder"), t.text_tertiary)
                .color(t.text_primary)
                .w_full()
                .min_h(if compact { 48.0 } else { 56.0 })
                .padding(scale::SPACE_2)
                .radius(scale::RADIUS_MD)
                .fill(t.surface_inset)
                .border(1.0, t.border_subtle)
                .on_edit(move |s: &mut S| {
                    let forum = s.forum_mut();
                    forum.reply_drafts.entry(key_target.clone()).or_default()
                });
            let parent_id = Some(comment_id.to_owned());
            let post_submit = post_id.to_owned();
            let target_submit = comment_id.to_owned();
            let target_cancel = comment_id.to_owned();
            body = body.child(
                col().w_full().gap(scale::SPACE_2).child(field).child(
                    row()
                        .w_full()
                        .justify_end()
                        .gap(scale::SPACE_2)
                        .child(
                            button(t, &i18n_t("common.cancel"), ButtonKind::Ghost)
                                .key(format!("reply-cancel-{comment_id}"))
                                .on_press(move |s: &mut S| {
                                    s.forum_mut().dispatch(ForumAction::ToggleReplyTarget(
                                        target_cancel.clone(),
                                    ));
                                }),
                        )
                        .child(
                            button(t, &i18n_t("forum.reply"), ButtonKind::Primary)
                                .key(format!("reply-submit-{comment_id}"))
                                .on_press(move |s: &mut S| {
                                    s.forum_mut().dispatch(ForumAction::SubmitReply {
                                        post_id: post_submit.clone(),
                                        parent_id: parent_id.clone(),
                                        target_id: target_submit.clone(),
                                    });
                                }),
                        ),
                ),
            );
        }
    }

    let show_collapse = thread
        .children_by_parent_id
        .get(comment_id)
        .map(|c| !c.is_empty())
        .unwrap_or(false);
    if show_collapse && !flat && !collapsed {
        let toggle_id = comment_id.to_owned();
        body = body.child(
            button(t, i18n_t("forum.hideReplies"), ButtonKind::Ghost)
                .key(format!("collapse-{comment_id}"))
                .label(i18n_t("forum.hideReplies"))
                .h(24.0)
                .px(6.0)
                .on_press(move |s: &mut S| {
                    s.forum_mut()
                        .dispatch(ForumAction::ToggleCollapse(toggle_id.clone()));
                }),
        );
    }
    row().w_full().child(body)
}
