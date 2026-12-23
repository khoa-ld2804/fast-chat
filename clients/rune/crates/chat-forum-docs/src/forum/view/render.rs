//! Top-level forum view composition.


use chat_ui::icons;
use chat_ui::kit::{
    self, IconButton, IconButtonVariant, Style, Tab, Tone, Tooltip,
    TooltipSide,
};
use chat_ui::primitives::empty_state;
use chat_ui::theme::{ChatTokens, scale};
use rune::{El, ScrollSpec, col, el, icon, row, text};

use crate::forum::state::ForumAction;
use crate::forum::types::*;
use crate::i18n::{t as i18n_t, tr as i18n_tr};

use super::detail::post_detail_view;
use super::error::link_confirm_banner;
use super::feed::feed_view;
use super::host::ForumHost;

pub fn view<S: ForumHost + 'static>(state: &S, t: &ChatTokens, compact: bool) -> El {
    let forum = state.forum();
    let s = Style::from_tokens(t).compact(compact);
    let detail = forum
        .selected_post_id
        .as_deref()
        .filter(|post_id| forum.post(post_id).is_some())
        .map(str::to_owned);
    let link_banner = forum
        .pending_link
        .as_ref()
        .map(|link| link_confirm_banner::<S>(link, t));

    // Compact 50px forum header: icon tile + display title + FORUM badge;
    // feed shows sort segments, detail shows back chevron.
    let mut head = row()
        .key("forum-header")
        .w_full()
        .h(scale::HEADER_HEIGHT)
        .px(if compact { 12.0 } else { 20.0 })
        .gap(10.0)
        .items_center();
    if detail.is_some() {
        let back = IconButton::new(icons::REPLY, i18n_t("forum.backToFeed"))
            .size(if compact { 36.0 } else { 32.0 })
            .variant(IconButtonVariant::Ghost)
            .build(&s)
            .key("forum-back");
        head = head.child(
            Tooltip::label(i18n_t("forum.backToFeed"))
                .side(TooltipSide::Bottom)
                .attach(back)
                .on_press(|s: &mut S| {
                    s.forum_mut().dispatch(ForumAction::SelectPost(None));
                }),
        );
    }
    let tile = el()
        .size(28.0, 28.0)
        .center()
        .fill(t.accent_soft)
        .child(icon(icons::MESSAGE_SQUARE, 15.0).color(t.accent_text));
    let tile = s.radius(tile, kit::Radius::Lg);
    head = head
        .child(s.border(tile, kit::BorderKind::Accent))
        .child(
            text(i18n_t("forum.title"))
                .font(s.display(if compact { 17.0 } else { 19.0 }, 700.0))
                .color(t.text_primary)
                .truncate(),
        )
        .child(kit::badge(&s, "FORUM", Tone::Accent))
        .child(el().grow(1.0));
    if detail.is_none() {
        let top_label = i18n_t("forum.sortTop");
        let new_label = i18n_t("forum.sortNew");
        let next_sort = if forum.sort == ForumPostSort::Top {
            ForumPostSort::New
        } else {
            ForumPostSort::Top
        };
        let sort_tabs = kit::tabs(
            &s,
            &[
                Tab::new(&top_label, forum.sort == ForumPostSort::Top),
                Tab::new(&new_label, forum.sort == ForumPostSort::New),
            ],
        )
        .key("forum-sort-tabs")
        .label(i18n_tr(
            "forum.sortBy",
            &[(
                "label",
                &if forum.sort == ForumPostSort::Top {
                    top_label.clone()
                } else {
                    new_label.clone()
                },
            )],
        ))
        .on_press(move |s: &mut S| {
            s.forum_mut().dispatch(ForumAction::SetSort(next_sort));
        });
        head = head.child(sort_tabs);
    }
    let header = col()
        .w_full()
        .gap(0.0)
        .child(head)
        .child(el().w_full().h(1.0).fill(t.border_subtle));

    let body = if compact {
        let inner = match detail.as_deref() {
            Some(post_id) => post_detail_view::<S>(forum, post_id, t, true),
            None => feed_view::<S>(forum, t, true),
        };
        let mut content = col()
            .w_full()
            .max_w(scale::CONTENT_MAX_WIDTH)
            .gap(scale::SPACE_3)
            .padding(scale::SPACE_3);
        if let Some(banner) = link_banner {
            content = content.child(banner);
        }
        col()
            .key("forum-scroll")
            .w_full()
            .grow(1.0)
            .min_h(0.0)
            .scroll(ScrollSpec {
                stick_bottom: false,
            })
            .child(content.child(inner))
    } else {
        // Penpot desktop two-pane: 432 px feed list + 1 px divider + 684 px
        // thread/detail column (total 1117 px inside the 1128 px main pane).
        let mut feed_content = col().w_full().gap(scale::SPACE_3).padding(18.0);
        if let Some(banner) = link_banner {
            feed_content = feed_content.child(banner);
        }
        let feed_content = feed_content.child(feed_view::<S>(forum, t, false));
        let feed_scroll = col()
            .key("forum-feed-scroll")
            .w_full()
            .h_full()
            .min_h(0.0)
            .scroll(ScrollSpec {
                stick_bottom: false,
            })
            .child(feed_content);
        let feed_pane = col()
            .key("forum-feed-pane")
            .w(432.0)
            .min_w(432.0)
            .max_w(432.0)
            .h_full()
            .min_h(0.0)
            .child(feed_scroll);
        let detail_inner = match detail.as_deref() {
            Some(post_id) => post_detail_view::<S>(forum, post_id, t, false),
            None => col()
                .key("forum-detail-empty")
                .w_full()
                .padding(scale::SPACE_6)
                .child(empty_state(
                    t,
                    &i18n_t("forum.title"),
                    &i18n_t("forum.emptyBody"),
                )),
        };
        let detail_content = col()
            .w_full()
            .gap(scale::SPACE_3)
            .padding(18.0)
            .child(detail_inner);
        let detail_scroll = col()
            .key("forum-detail-scroll")
            .w_full()
            .h_full()
            .min_h(0.0)
            .scroll(ScrollSpec {
                stick_bottom: false,
            })
            .child(detail_content);
        let detail_pane = col()
            .key("forum-detail-pane")
            .w(684.0)
            .min_w(684.0)
            .max_w(684.0)
            .h_full()
            .min_h(0.0)
            .fill(t.surface_0)
            .child(detail_scroll);
        row()
            .key("forum-columns")
            .w_full()
            .grow(1.0)
            .min_h(0.0)
            .justify_start()
            .child(feed_pane)
            .child(el().w(1.0).h_full().fill(t.border_subtle))
            .child(detail_pane)
    };
    col()
        .key("forum-view")
        .w_full()
        .h_full()
        .min_h(0.0)
        .child(header)
        .child(body)
}
