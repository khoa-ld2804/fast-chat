//! Forum feed and detail post cards with action controls.

use chat_ui::kit::{
    self, ButtonSize, ButtonVariant, ForumPostCard, ForumPostVariant, Style, Tone, VoteRail,
};
use chat_ui::primitives::{ButtonKind, button};
use chat_ui::theme::{ChatTokens, scale};
use rune::{El, col, row};

use crate::documents::view::plain_markdown;
use crate::forum::state::{ForumAction, ForumState};
use crate::forum::types::*;
use crate::i18n::{comments_count, t as i18n_t, tr as i18n_tr};

use super::feed::{forum_time_label, rich_post_body, score_i32, vote_state};
use super::host::ForumHost;
use super::shared::{author_initials, author_label};

pub(super) fn post_card<S: ForumHost + 'static>(
    forum: &ForumState,
    post: &ForumPost,
    t: &ChatTokens,
    compact: bool,
) -> El {
    let s = Style::from_tokens(t).compact(compact);
    let mut card = ForumPostCard::new(
        author_label(&post.author_id),
        author_initials(&post.author_id),
        forum_time_label(post.created_at_ms()),
        post.title.clone(),
        plain_markdown(&post.body_markdown),
    )
    .variant(if post.pinned {
        ForumPostVariant::Pinned
    } else {
        ForumPostVariant::Open
    })
    .score(score_i32(post.score))
    .vote(vote_state(forum.my_vote(ForumTargetType::Post, &post.id)))
    .comments(post.comment_count)
    .deleted(post.is_deleted())
    .compact(compact);
    if post.is_pending() {
        card = card.tag(i18n_t("forum.posting"), Tone::Neutral);
    }
    for tag in &post.tags {
        card = card.tag(tag.clone(), Tone::Neutral);
    }
    let post_id = post.id.clone();
    let card = card
        .build(&s)
        .key(format!("forum-post-{}", post.id))
        .on_press(move |s: &mut S| {
            s.forum_mut()
                .dispatch(ForumAction::SelectPost(Some(post_id.clone())));
        });
    col()
        .w_full()
        .gap(scale::SPACE_1)
        .child(card)
        .child(post_actions::<S>(forum, post, t, compact))
}

pub(super) fn detail_post_card<S: ForumHost + 'static>(
    forum: &ForumState,
    post: &ForumPost,
    t: &ChatTokens,
    compact: bool,
) -> El {
    let s = Style::from_tokens(t).compact(compact);
    let vote = VoteRail::new(score_i32(post.score))
        .state(vote_state(forum.my_vote(ForumTargetType::Post, &post.id)))
        .compact(compact)
        .build(&s)
        .key(format!("forum-post-vote-{}", post.id));
    let mut description = format!(
        "{} · {}",
        author_label(&post.author_id),
        forum_time_label(post.created_at_ms())
    );
    if post.is_pending() {
        description.push_str(" · ");
        description.push_str(&i18n_t("forum.posting"));
    }
    let header = kit::card_header(&s, post.title.clone(), Some(&description), None);
    let mut body_section = col().w_full().gap(scale::SPACE_2).child(header).child(
        col()
            .w_full()
            .child(rich_post_body::<S>(&s, &post.body_markdown)),
    );
    if !post.tags.is_empty() {
        let mut tag_row = row().gap(scale::SPACE_1).items_center().flex_wrap();
        for tag in &post.tags {
            tag_row = tag_row.child(kit::label_chip(&s, tag.clone(), Tone::Neutral, false));
        }
        body_section = body_section.child(tag_row);
    }
    body_section = body_section.child(post_actions::<S>(forum, post, t, compact));
    let mut card = row()
        .key(format!("forum-post-{}", post.id))
        .w_full()
        .items_start()
        .gap(if compact { 10.0 } else { 12.0 })
        .padding(if compact { 12.0 } else { 14.0 })
        .fill(t.surface_1);
    card = s.radius(card, kit::Radius::Feature);
    card = s.border(
        card,
        if post.pinned {
            kit::BorderKind::Accent
        } else {
            kit::BorderKind::Subtle
        },
    );
    if s.is_handdrawn() {
        card = s.lift(card, 2.0);
    }
    card.child(vote).child(body_section)
}

pub(super) fn post_actions<S: ForumHost + 'static>(
    forum: &ForumState,
    post: &ForumPost,
    t: &ChatTokens,
    compact: bool,
) -> El {
    let s = Style::from_tokens(t).compact(compact);
    let post_id = post.id.clone();
    let comments_label = if post.comment_count == 0 {
        i18n_t("forum.commentAction")
    } else {
        comments_count(post.comment_count)
    };
    let mut actions = row().w_full().items_center().gap(scale::SPACE_1).child(
        button(t, comments_label, ButtonKind::Ghost)
            .key(format!("forum-comments-{}", post.id))
            .h(28.0)
            .px(6.0)
            .on_press(move |s: &mut S| {
                let post_id = post_id.clone();
                s.forum_mut()
                    .dispatch(ForumAction::SelectPost(Some(post_id.clone())));
                s.forum_mut().dispatch(ForumAction::LoadComments {
                    post_id,
                    parent_id: None,
                });
            }),
    );
    if forum.can_delete_post(&post.id) {
        let post_id = post.id.clone();
        actions = actions.child(
            kit::Button::new(&i18n_t("forum.delete"))
                .variant(ButtonVariant::Danger)
                .size(ButtonSize::Sm)
                .build(&s)
                .key(format!("forum-delete-{}", post.id))
                .on_press(move |s: &mut S| {
                    s.forum_mut()
                        .dispatch(ForumAction::DeletePost(post_id.clone()));
                }),
        );
    }
    if post.comment_count > 0 && !compact {
        let post_id = post.id.clone();
        let label = i18n_tr(
            "forum.viewComments",
            &[("count", &post.comment_count.to_string())],
        );
        actions = actions.child(
            button(t, label, ButtonKind::Ghost)
                .key(format!("forum-open-comments-{}", post.id))
                .h(28.0)
                .px(6.0)
                .on_press(move |s: &mut S| {
                    s.forum_mut()
                        .dispatch(ForumAction::SelectPost(Some(post_id.clone())));
                }),
        );
    }
    actions
}
