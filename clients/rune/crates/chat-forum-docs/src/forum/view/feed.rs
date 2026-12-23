//! Forum feed view: composer, loading, post list and shared display helpers.

use chat_ui::kit::{self, Style, VoteState};
use chat_ui::primitives::{ButtonKind, button, empty_state};
use chat_ui::theme::{ChatTokens, scale};
use rune::{El, GrowthSpec, col, row};

use crate::documents::view::rich_markdown;
use crate::forum::state::{ForumAction, ForumState};
use crate::forum::types::*;
use crate::i18n::t as i18n_t;
use crate::links::handle_link;

use super::cards::post_card;
use super::composer::new_post_composer;
use super::error::error_banner;
use super::host::ForumHost;
use super::shared::{stack_index_key, stack_key};

pub(super) fn feed_view<S: ForumHost + 'static>(
    forum: &ForumState,
    t: &ChatTokens,
    compact: bool,
) -> El {
    let mut root = col().w_full().gap(scale::SPACE_3);

    if let Some(error) = &forum.error {
        root = root.child(error_banner::<S>(error, t));
    }

    root = root.child(new_post_composer::<S>(forum, t, compact));

    // Loading state.
    if forum.loading && forum.posts.is_empty() {
        root = root.child(loading_state(t, &i18n_t("forum.loadingPosts")));
        return root;
    }

    if forum.posts.is_empty() {
        root = root.child(
            col()
                .w_full()
                .padding(scale::SPACE_4)
                .radius(scale::RADIUS_LG)
                .fill(t.surface_1)
                .border(1.0, t.border_subtle)
                .child(empty_state(
                    t,
                    &i18n_t("forum.noPosts"),
                    &i18n_t("forum.emptyBody"),
                )),
        );
        return root;
    }

    let tokens = *t;
    let feed = col()
        .key("forum-feed")
        .w_full()
        .gap(scale::SPACE_3)
        .growth(GrowthSpec::default())
        .virtual_keep_mounted_up_to(24)
        .virtual_rows_key_with(
            forum.posts.len(),
            148.0,
            move |s: &S, index, emit| match s.forum().posts.get(index) {
                Some(post) => stack_key("forum-post-", &post.id, emit),
                None => stack_index_key("forum-post-missing-", index, emit),
            },
            move |s: &S, index| match s.forum().posts.get(index) {
                Some(post) => post_card::<S>(s.forum(), post, &tokens, compact),
                None => col().key("forum-post-missing").w_full(),
            },
        );
    root = root.child(feed);

    if forum.next_cursor.is_some() {
        let label = if forum.loading {
            i18n_t("common.loading")
        } else {
            i18n_t("forum.loadMorePosts")
        };
        root = root.child(
            row().w_full().justify_center().child(
                button(t, label, ButtonKind::Secondary)
                    .key("forum-load-more")
                    .on_press(|s: &mut S| {
                        s.forum_mut().dispatch(ForumAction::LoadMore);
                    }),
            ),
        );
    }
    root
}

fn loading_state(t: &ChatTokens, label: &str) -> El {
    let s = Style::from_tokens(t);
    col()
        .key("forum-loading")
        .w_full()
        .padding(scale::SPACE_4)
        .radius(scale::RADIUS_LG)
        .fill(t.surface_1)
        .border(1.0, t.border_subtle)
        .gap(scale::SPACE_2)
        .role("status")
        .label(label)
        .child(kit::skeleton_row(&s))
        .child(kit::skeleton_row(&s))
        .child(kit::skeleton(&s, 180.0, 10.0))
}

pub(super) fn vote_state(value: ForumVoteValue) -> VoteState {
    match value {
        ForumVoteValue::Up => VoteState::Up,
        ForumVoteValue::Down => VoteState::Down,
        ForumVoteValue::None => VoteState::Neutral,
    }
}

pub(super) fn forum_time_label(ms: Option<i64>) -> String {
    let Some(ms) = ms else {
        return String::new();
    };
    let seconds = ms.div_euclid(1000).rem_euclid(86_400);
    format!("{:02}:{:02}", seconds / 3600, (seconds % 3600) / 60)
}

pub(super) fn score_i32(score: i64) -> i32 {
    score.clamp(i32::MIN as i64, i32::MAX as i64) as i32
}

pub(super) fn rich_post_body<S: ForumHost + 'static>(s: &Style, body_markdown: &str) -> El {
    rich_markdown::<S, _>(s, body_markdown, |s: &mut S, href, safety, tx| {
        handle_link(&mut s.forum_mut().pending_link, href, safety, tx);
    })
}
