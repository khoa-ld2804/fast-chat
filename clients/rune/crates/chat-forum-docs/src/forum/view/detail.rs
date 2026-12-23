//! Forum post detail view and root reply composer.

use std::rc::Rc;

use chat_ui::kit::{self, ButtonSize, ButtonVariant, Style};
use chat_ui::primitives::{ButtonKind, button, caption, empty_state};
use chat_ui::theme::{ChatTokens, scale};
use rune::{El, GrowthSpec, TextEdit, col, row, text_input};

use crate::forum::loader::thread_connectors;
use crate::forum::state::{ForumAction, ForumState};
use crate::i18n::{t as i18n_t, tr as i18n_tr};

use super::cards::detail_post_card;
use super::comments::comment_row;
use super::error::error_banner;
use super::host::ForumHost;
use super::shared::{stack_index_key, stack_key};

pub(super) fn post_detail_view<S: ForumHost + 'static>(
    forum: &ForumState,
    post_id: &str,
    t: &ChatTokens,
    compact: bool,
) -> El {
    let Some(post) = forum.post(post_id) else {
        return empty_state(
            t,
            &i18n_t("forum.postNotFound"),
            &i18n_t("forum.postNotFoundBody"),
        );
    };
    let mut root = col().w_full().gap(scale::SPACE_3);
    if let Some(error) = &forum.error {
        root = root.child(error_banner::<S>(error, t));
    }
    root = root.child(detail_post_card::<S>(forum, post, t, compact));

    if post.is_deleted() {
        root = root.child(caption(t, &i18n_t("forum.postDeleted")));
    } else {
        root = root.child(root_reply_composer::<S>(forum, post_id, t));
    }

    let connectors = Rc::new(thread_connectors(forum, post_id));
    let thread = forum.comments_by_post.get(post_id);
    let roots = thread
        .map(|thread| thread.root_ids.clone())
        .unwrap_or_default();
    if roots.is_empty() {
        root = root.child(caption(
            t,
            if post.comment_count > 0 {
                i18n_t("forum.commentsNotLoaded")
            } else {
                i18n_t("forum.noCommentsStart")
            },
        ));
        if post.comment_count > 0 {
            let post_id_owned = post_id.to_owned();
            root = root.child(
                button(
                    t,
                    i18n_tr(
                        "forum.viewComments",
                        &[("count", &post.comment_count.to_string())],
                    ),
                    ButtonKind::Secondary,
                )
                .key("forum-load-comments")
                .on_press(move |s: &mut S| {
                    s.forum_mut().dispatch(ForumAction::LoadComments {
                        post_id: post_id_owned.clone(),
                        parent_id: None,
                    });
                }),
            );
        }
    } else if let Some(thread) = thread {
        let orders_key = Rc::clone(&connectors);
        let orders_build = connectors;
        let tokens = *t;
        let list_post_id = post_id.to_owned();
        let list = col()
            .key("forum-comments-list")
            .w_full()
            .gap(scale::SPACE_2)
            .growth(GrowthSpec::default())
            .virtual_keep_mounted_up_to(24)
            .virtual_rows_key_with(
                orders_key.len(),
                220.0,
                move |_s: &S, index, emit| match orders_key.get(index) {
                    Some(connector) => stack_key("forum-comment-row-", &connector.comment_id, emit),
                    None => stack_index_key("forum-comment-row-missing-", index, emit),
                },
                move |s: &S, index| {
                    let Some(connector) = orders_build.get(index) else {
                        return col().w_full().h(0.0);
                    };
                    let forum = s.forum();
                    let Some(thread) = forum.comments_by_post.get(list_post_id.as_str()) else {
                        return col().w_full().h(0.0);
                    };
                    comment_row::<S>(
                        forum,
                        thread,
                        list_post_id.as_str(),
                        connector,
                        &tokens,
                        compact,
                    )
                },
            );
        root = root.child(list);
        if let Some(cursor) = thread.next_cursor(None) {
            let _ = cursor;
            let post_id_owned = post_id.to_owned();
            root = root.child(
                button(t, &i18n_t("forum.loadMoreComments"), ButtonKind::Secondary)
                    .key("forum-load-more-comments")
                    .on_press(move |s: &mut S| {
                        s.forum_mut().dispatch(ForumAction::LoadComments {
                            post_id: post_id_owned.clone(),
                            parent_id: None,
                        });
                    }),
            );
        }
    }
    root
}

pub(super) fn root_reply_composer<S: ForumHost + 'static>(
    forum: &ForumState,
    post_id: &str,
    t: &ChatTokens,
) -> El {
    let is_open = forum.reply_target.as_deref() == Some(post_id);
    let post_owned = post_id.to_owned();
    let s = Style::from_tokens(t);
    if !is_open {
        return row().child(
            kit::Button::new(&i18n_t("forum.writeCommentAction"))
                .variant(ButtonVariant::Secondary)
                .size(ButtonSize::Sm)
                .build(&s)
                .key("forum-root-reply-open")
                .on_press(move |s: &mut S| {
                    s.forum_mut()
                        .dispatch(ForumAction::ToggleReplyTarget(post_owned.clone()));
                }),
        );
    }
    let fallback = TextEdit::default();
    let edit = forum.reply_drafts.get(post_id).unwrap_or(&fallback);
    let target = post_id.to_owned();
    let field = text_input(edit, t.body())
        .key("forum-root-reply")
        .label(&i18n_t("forum.commentAction"))
        .placeholder(&i18n_t("forum.commentPlaceholder"), t.text_tertiary)
        .color(t.text_primary)
        .w_full()
        .min_h(if s.is_compact() { 36.0 } else { 40.0 })
        .px(4.0)
        .py(4.0)
        .radius(scale::RADIUS_SM)
        .fill(t.surface_1)
        .on_edit({
            let key = post_id.to_owned();
            move |s: &mut S| {
                let forum = s.forum_mut();
                forum.reply_drafts.entry(key.clone()).or_default()
            }
        });
    let submit_post = post_id.to_owned();
    let mut card = col()
        .key("forum-reply-composer")
        .w_full()
        .gap(6.0)
        .padding(10.0)
        .fill(t.surface_1);
    card = s.radius(card, kit::Radius::Feature);
    card = s.border(card, kit::BorderKind::Subtle);
    if s.is_handdrawn() {
        card = s.lift(card, 2.0);
    }
    card.child(field).child(
        row()
            .gap(scale::SPACE_2)
            .justify_end()
            .child(
                button(t, i18n_t("common.cancel"), ButtonKind::Ghost)
                    .key("forum-reply-cancel")
                    .h(32.0)
                    .on_press(move |s: &mut S| {
                        s.forum_mut()
                            .dispatch(ForumAction::ToggleReplyTarget(target.clone()));
                    }),
            )
            .child(
                kit::Button::new(&i18n_t("forum.reply"))
                    .variant(ButtonVariant::Primary)
                    .size(ButtonSize::Sm)
                    .build(&s)
                    .key("forum-reply-submit")
                    .on_press(move |s: &mut S| {
                        let post_id = submit_post.clone();
                        s.forum_mut().dispatch(ForumAction::SubmitReply {
                            parent_id: None,
                            target_id: post_id.clone(),
                            post_id,
                        });
                    }),
            ),
    )
}
