//! Forum new-post composer view.

use chat_ui::kit::{self, ButtonSize, ButtonVariant, Style, Tone};
use chat_ui::primitives::avatar;
use chat_ui::theme::{ChatTokens, scale};
use rune::{El, col, row, text, text_input};

use crate::forum::state::{ForumAction, ForumState};
use crate::forum::types::*;
use crate::i18n::{t as i18n_t, tr as i18n_tr};

use super::host::ForumHost;

pub(super) fn new_post_composer<S: ForumHost + 'static>(
    forum: &ForumState,
    t: &ChatTokens,
    compact: bool,
) -> El {
    let s = Style::from_tokens(t).compact(compact);
    let expanded = compact
        || !forum.new_post_title.text.is_empty()
        || !forum.new_post_body.text.is_empty()
        || !forum.new_post_tags.is_empty();
    if !expanded {
        // Desktop collapsed composer: 54 px card (Penpot 396×54, r12).
        let mut row_card = row()
            .key("forum-new-post")
            .w_full()
            .h(54.0)
            .items_center()
            .gap(10.0)
            .px(10.0)
            .fill(t.surface_1);
        row_card = s.radius(row_card, kit::Radius::Lg);
        row_card = s.border(row_card, kit::BorderKind::Subtle);
        if s.is_handdrawn() {
            row_card = s.lift(row_card, 2.0);
        }
        let starter = text_input(&forum.new_post_body, s.ui(12.5, 400.0))
            .key("forum-new-body")
            .label(&i18n_t("forum.postBodyLabel"))
            .placeholder(&i18n_t("forum.newPost"), t.text_tertiary)
            .color(t.text_primary)
            .grow(1.0)
            .min_w(0.0)
            .h(32.0)
            .px(4.0)
            .radius(scale::RADIUS_SM)
            .fill(t.surface_1)
            .on_edit(|s: &mut S| &mut s.forum_mut().new_post_body);
        return row_card.child(avatar(t, "?", 24.0)).child(starter).child(
            kit::Button::new(&i18n_t("forum.postButton"))
                .variant(ButtonVariant::Primary)
                .size(ButtonSize::Sm)
                .build(&s)
                .key("forum-new-submit")
                .on_press(|s: &mut S| {
                    s.forum_mut().dispatch(ForumAction::SubmitNewPost);
                }),
        );
    }
    let title_field = text_input(&forum.new_post_title, t.body())
        .key("forum-new-title")
        .label(&i18n_t("forum.postTitle"))
        .placeholder(&i18n_t("forum.titlePlaceholder"), t.text_tertiary)
        .color(t.text_primary)
        .w_full()
        .min_h(36.0)
        .padding(scale::SPACE_2)
        .radius(scale::RADIUS_MD)
        .fill(t.surface_inset)
        .border(1.0, t.border_subtle)
        .on_edit(|s: &mut S| &mut s.forum_mut().new_post_title);

    let body_field = text_input(&forum.new_post_body, t.body())
        .key("forum-new-body")
        .label(&i18n_t("forum.postBodyLabel"))
        .placeholder(&i18n_t("forum.postBodyPlaceholder"), t.text_tertiary)
        .color(t.text_primary)
        .w_full()
        .min_h(if compact { 64.0 } else { 80.0 })
        .padding(scale::SPACE_2)
        .radius(scale::RADIUS_MD)
        .fill(t.surface_inset)
        .border(1.0, t.border_subtle)
        .on_edit(|s: &mut S| &mut s.forum_mut().new_post_body);

    let mut tags = row()
        .gap(scale::SPACE_1)
        .w_full()
        .items_center()
        .flex_wrap();
    for tag in FORUM_TAG_PRESETS {
        let active = forum.new_post_tags.iter().any(|value| value == tag);
        let tag_owned = tag.to_owned();
        let chip = kit::label_chip(&s, (*tag).to_owned(), Tone::Accent, active)
            .key(format!("forum-new-tag-{tag}"))
            .label(i18n_tr("forum.toggleTag", &[("tag", tag)]))
            .on_press(move |s: &mut S| {
                s.forum_mut()
                    .dispatch(ForumAction::ToggleNewPostTag(tag_owned.clone()));
            });
        tags = tags.child(chip);
    }

    let mut card = col()
        .key("forum-new-post")
        .w_full()
        .gap(scale::SPACE_2)
        .padding(if compact { 10.0 } else { 12.0 })
        .fill(t.surface_1);
    card = s.radius(card, kit::Radius::Feature);
    card = s.border(card, kit::BorderKind::Subtle);
    if s.is_handdrawn() {
        card = s.lift(card, 2.0);
    }
    card.child(
        row()
            .w_full()
            .gap(scale::SPACE_2)
            .items_center()
            .child(kit::avatar(&s, "?", kit::AvatarSize::Sm, None, false))
            .child(
                text(i18n_t("forum.newPost"))
                    .font(s.ui(12.5, 500.0))
                    .color(t.text_secondary)
                    .grow(1.0),
            )
            .child(
                kit::Button::new(&i18n_t("forum.postButton"))
                    .variant(ButtonVariant::Primary)
                    .size(ButtonSize::Sm)
                    .build(&s)
                    .key("forum-new-submit")
                    .on_press(|s: &mut S| {
                        s.forum_mut().dispatch(ForumAction::SubmitNewPost);
                    }),
            ),
    )
    .child(title_field)
    .child(body_field)
    .child(tags)
}
