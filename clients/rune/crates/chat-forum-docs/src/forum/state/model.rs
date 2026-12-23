//! Forum state model, actions, effects and value helpers.

use std::collections::{BTreeMap, BTreeSet};

use rune::TextEdit;

use crate::error::DomainError;
use crate::forum::types::*;

#[derive(Debug, Clone, PartialEq)]
pub struct ForumInitOptions {
    pub viewer_id: String,
    pub viewer_name: String,
    pub can_moderate: bool,
    pub sort: ForumPostSort,
    pub now_ms: i64,
}

impl Default for ForumInitOptions {
    fn default() -> Self {
        Self {
            viewer_id: "viewer".to_owned(),
            viewer_name: "You".to_owned(),
            can_moderate: false,
            sort: ForumPostSort::Top,
            now_ms: 1_700_000_000_000,
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct ForumState {
    pub room_id: String,
    pub sort: ForumPostSort,
    /// Feed order as returned by the server (pending posts sit at the front).
    pub posts: Vec<ForumPost>,
    pub comments_by_post: BTreeMap<String, ForumCommentThread>,
    pub collapsed_ids: BTreeSet<String>,
    /// `post:<id>` / `comment:<id>` → my vote.
    pub my_votes: BTreeMap<String, ForumVoteValue>,
    pub pending_posts: Vec<ForumPendingWrite>,
    pub pending_comments: Vec<ForumPendingWrite>,
    /// Same key shape as `my_votes`.
    pub pending_votes: BTreeMap<String, ForumPendingVote>,
    /// Pre-delete snapshots for optimistic delete rollback without replacing
    /// concurrent local edits/drafts.
    pub pending_deleted_posts: BTreeMap<String, ForumPost>,
    pub pending_deleted_comments: BTreeMap<String, ForumComment>,
    pub error: Option<DomainError>,
    pub viewer_id: String,
    pub viewer_name: String,
    pub can_moderate: bool,
    pub now_ms: i64,
    pub next_cursor: Option<String>,
    pub loading: bool,
    pub loaded: bool,
    // Local composer state (kept in domain state for view binding).
    pub new_post_title: TextEdit,
    pub new_post_body: TextEdit,
    pub new_post_tags: Vec<String>,
    /// Reply draft keyed by target id (a post id for root replies or a comment id).
    pub reply_drafts: BTreeMap<String, TextEdit>,
    /// Comment id (or post id for root replies) with an open reply composer.
    pub reply_target: Option<String>,
    pub selected_post_id: Option<String>,
    /// Last effect emitted by `dispatch`, for async controllers to pick up.
    pub pending_effect: Option<ForumEffect>,
    pub id_seq: u64,
    /// Insecure link awaiting explicit confirmation in the view.
    pub pending_link: Option<crate::links::PendingLink>,
}

/// UI action surface (paired with [`ForumState::dispatch`]).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ForumAction {
    SetSort(ForumPostSort),
    NewPostTitle(String),
    NewPostBody(String),
    ToggleNewPostTag(String),
    SubmitNewPost,
    SelectPost(Option<String>),
    ToggleCollapse(String),
    ToggleReplyTarget(String),
    ReplyDraft {
        target_id: String,
        body: String,
    },
    SubmitReply {
        post_id: String,
        parent_id: Option<String>,
        target_id: String,
    },
    DeletePost(String),
    DeleteComment {
        post_id: String,
        comment_id: String,
    },
    Vote {
        target_type: ForumTargetType,
        post_id: String,
        target_id: String,
        value: ForumVoteValue,
    },
    ToggleReaction {
        target_type: ForumTargetType,
        post_id: String,
        target_id: String,
        emoji: String,
    },
    LoadMore,
    LoadComments {
        post_id: String,
        parent_id: Option<String>,
    },
    ClearError,
}

/// Controller effect corresponding to a dispatch result.
#[derive(Debug, Clone, PartialEq)]
pub enum ForumEffect {
    ListPosts {
        room_id: String,
        sort: ForumPostSort,
        cursor: Option<String>,
        limit: u32,
    },
    CreatePost(chat_proto::v1::CreateForumPostRequest),
    DeletePost(chat_proto::v1::DeleteForumPostRequest),
    CreateComment(chat_proto::v1::CreateForumCommentRequest),
    DeleteComment(chat_proto::v1::DeleteForumCommentRequest),
    SetVote(chat_proto::v1::SetForumVoteRequest),
    LoadComments {
        post_id: String,
        parent_id: Option<String>,
        cursor: Option<String>,
        limit: u32,
    },
}

pub(super) fn vote_totals(
    score: i64,
    upvotes: u32,
    downvotes: u32,
    from: ForumVoteValue,
    to: ForumVoteValue,
) -> (i64, u32, u32) {
    let delta = |value: ForumVoteValue| match value {
        ForumVoteValue::Up => 1i64,
        ForumVoteValue::Down => -1i64,
        ForumVoteValue::None => 0,
    };
    let next_score = score - delta(from) + delta(to);
    let next_up = upvotes
        .saturating_sub(u32::from(from == ForumVoteValue::Up))
        .saturating_add(u32::from(to == ForumVoteValue::Up));
    let next_down = downvotes
        .saturating_sub(u32::from(from == ForumVoteValue::Down))
        .saturating_add(u32::from(to == ForumVoteValue::Down));
    (next_score, next_up, next_down)
}

pub(super) fn tombstone_post(post: &mut ForumPost, now_ms: i64) {
    post.title.clear();
    post.body_markdown.clear();
    post.tags.clear();
    post.reactions.clear();
    post.score = 0;
    post.upvotes = 0;
    post.downvotes = 0;
    post.my_vote = ForumVoteValue::None;
    post.pinned = false;
    post.deleted_at = Some(ms_to_timestamp(now_ms));
}

pub(super) fn tombstone_comment(comment: &mut ForumComment, now_ms: i64) {
    comment.body_markdown.clear();
    comment.reactions.clear();
    comment.score = 0;
    comment.upvotes = 0;
    comment.downvotes = 0;
    comment.my_vote = ForumVoteValue::None;
    comment.deleted_at = Some(ms_to_timestamp(now_ms));
}

/// Deterministic UUIDv7-shaped client id from timestamp + counter (for
/// optimistic posts/comments; canonical 36-char lowercase form).
pub fn new_client_id(now_ms: i64, seq: u64) -> String {
    let ms = (now_ms.max(0) as u64) & 0xffff_ffff_ffff;
    let rand_a = (seq.wrapping_mul(0x9e37_79b9_7f4a_7c15) >> 12) & 0x0fff;
    let rand_b =
        (seq.wrapping_mul(0xbf58_476d_1ce4_e5b9) ^ 0x94d0_49bb_1331_11eb) & 0x3fff_ffff_ffff_ffff;
    let time_hi = ((ms >> 16) & 0xffff_ffff) as u32;
    let time_lo = (ms & 0xffff) as u16;
    format!(
        "{time_hi:08x}-{time_lo:04x}-7{rand_a:03x}-8{:03x}-{:012x}",
        (rand_b >> 48) & 0x0fff,
        rand_b & 0xffff_ffff_ffff
    )
}
