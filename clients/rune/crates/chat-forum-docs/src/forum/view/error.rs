//! Forum link-confirmation and error presentation helpers.

use chat_ui::kit::{
    self, Style, Tone,
};
use chat_ui::primitives::{ButtonKind, button};
use chat_ui::theme::{ChatTokens, scale};
use rune::{El, Tx, col, row};

use crate::forum::state::ForumAction;
use crate::i18n::{t as i18n_t, tr as i18n_tr};
use crate::links::{confirm_link, dismiss_link};

use super::host::ForumHost;

pub(super) fn link_confirm_banner<S: ForumHost + 'static>(
    link: &crate::links::PendingLink,
    t: &ChatTokens,
) -> El {
    let s = Style::from_tokens(t);
    col()
        .key("forum-external-link-confirm")
        .w_full()
        .role("alert")
        .label(i18n_tr("forum.insecureOpenLabel", &[("url", &link.url)]))
        .gap(scale::SPACE_2)
        .child(kit::toast(
            &s,
            Tone::Warning,
            i18n_tr("forum.insecureWarning", &[("url", &link.url)]),
            None,
            false,
        ))
        .child(
            row()
                .w_full()
                .justify_end()
                .gap(scale::SPACE_2)
                .child(
                    button(t, i18n_t("forum.openAnyway"), ButtonKind::Secondary)
                        .key("forum-link-open")
                        .on_press(|s: &mut S, tx: &mut Tx| {
                            confirm_link(&mut s.forum_mut().pending_link, tx);
                        }),
                )
                .child(
                    button(t, i18n_t("common.cancel"), ButtonKind::Ghost)
                        .key("forum-link-cancel")
                        .on_press(|s: &mut S| {
                            dismiss_link(&mut s.forum_mut().pending_link);
                        }),
                ),
        )
}

pub(super) fn error_banner<S: ForumHost + 'static>(
    error: &crate::error::DomainError,
    t: &ChatTokens,
) -> El {
    let s = Style::from_tokens(t);
    kit::toast(&s, Tone::Danger, forum_error_message(error), None, true)
        .key("forum-error")
        .on_press(|s: &mut S| {
            s.forum_mut().dispatch(ForumAction::ClearError);
        })
}

pub fn forum_error_message(error: &crate::error::DomainError) -> String {
    match error.reason.as_str() {
        "post_title_too_long" => i18n_t("forum.error.postTitleTooLong"),
        "invalid_post_title" => i18n_t("forum.error.invalidPostTitle"),
        "post_body_too_long" => i18n_t("forum.error.postBodyTooLong"),
        "post_body_invalid" => i18n_t("forum.error.postBodyInvalid"),
        "too_many_tags" => i18n_t("forum.error.tooManyTags"),
        "invalid_tag" => i18n_t("forum.error.invalidTag"),
        "comment_body_too_long" => i18n_t("forum.error.commentBodyTooLong"),
        "comment_body_empty" => i18n_t("forum.error.commentBodyEmpty"),
        "comment_body_invalid" => i18n_t("forum.error.commentBodyInvalid"),
        "max_depth_exceeded" => i18n_t("forum.error.maxDepthExceeded"),
        "post_full" => i18n_t("forum.error.postFull"),
        "post_deleted" | "comment_deleted" => i18n_t("forum.error.deleted"),
        "not_allowed" => i18n_t("forum.error.notAllowed"),
        "conflict" => i18n_t("forum.error.conflict"),
        _ => i18n_t("forum.error.generic"),
    }
}
