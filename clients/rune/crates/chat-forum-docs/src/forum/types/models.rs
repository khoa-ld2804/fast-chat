//! Forum domain records and proto conversions.

use std::collections::BTreeMap;

use prost_types::Timestamp;

use super::enums::*;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ForumReaction {
    pub emoji: String,
    pub count: u32,
    pub mine: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ForumPost {
    pub id: String,
    pub room_id: String,
    pub room_seq: i64,
    pub author_id: String,
    pub client_post_id: String,
    pub title: String,
    pub body_markdown: String,
    pub score: i64,
    pub upvotes: u32,
    pub downvotes: u32,
    pub my_vote: ForumVoteValue,
    pub comment_count: u32,
    pub pinned: bool,
    pub tags: Vec<String>,
    pub created_at: Option<Timestamp>,
    pub edited_at: Option<Timestamp>,
    pub deleted_at: Option<Timestamp>,
    pub reactions: Vec<ForumReaction>,
}

impl ForumPost {
    pub fn is_deleted(&self) -> bool {
        self.deleted_at.is_some()
    }

    pub fn is_pending(&self) -> bool {
        self.id.starts_with("pending:")
    }

    pub fn created_at_ms(&self) -> Option<i64> {
        self.created_at.as_ref().map(timestamp_ms)
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct ForumComment {
    pub id: String,
    pub room_id: String,
    pub post_id: String,
    pub room_seq: i64,
    pub author_id: String,
    pub client_comment_id: String,
    pub parent_id: Option<String>,
    pub depth: u32,
    pub body_markdown: String,
    pub score: i64,
    pub upvotes: u32,
    pub downvotes: u32,
    pub my_vote: ForumVoteValue,
    pub reply_count: u32,
    pub reactions: Vec<ForumReaction>,
    pub created_at: Option<Timestamp>,
    pub edited_at: Option<Timestamp>,
    pub deleted_at: Option<Timestamp>,
}

impl ForumComment {
    pub fn is_deleted(&self) -> bool {
        self.deleted_at.is_some()
    }

    pub fn is_pending(&self) -> bool {
        self.id.starts_with("pending:")
    }

    pub fn created_at_ms(&self) -> Option<i64> {
        self.created_at.as_ref().map(timestamp_ms)
    }
}

/// Comment subtree index, preserving server ascending `room_seq` order.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct ForumCommentThread {
    pub by_id: BTreeMap<String, ForumComment>,
    pub root_ids: Vec<String>,
    pub children_by_parent_id: BTreeMap<String, Vec<String>>,
    /// Key is parent comment id, or `""` for root comments.
    pub next_cursor_by_parent: BTreeMap<String, String>,
}

impl ForumCommentThread {
    pub fn empty() -> Self {
        Self::default()
    }

    pub fn is_empty(&self) -> bool {
        self.by_id.is_empty()
    }

    pub fn children(&self, parent_id: Option<&str>) -> Vec<&ForumComment> {
        let ids: &[String] = match parent_id {
            Some(parent) => self
                .children_by_parent_id
                .get(parent)
                .map(Vec::as_slice)
                .unwrap_or(&[]),
            None => &self.root_ids,
        };
        ids.iter().filter_map(|id| self.by_id.get(id)).collect()
    }

    pub fn next_cursor(&self, parent_id: Option<&str>) -> Option<&str> {
        let key = parent_id.unwrap_or("");
        self.next_cursor_by_parent
            .get(key)
            .map(String::as_str)
            .filter(|cursor| !cursor.is_empty())
    }

    pub fn count_non_deleted(&self) -> usize {
        self.by_id
            .values()
            .filter(|comment| !comment.is_deleted())
            .count()
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ForumPendingWrite {
    pub client_id: String,
    pub entity_id: String,
    pub created_at_ms: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ForumPendingVote {
    pub value: ForumVoteValue,
    pub previous: ForumVoteValue,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ForumPostDraft {
    pub client_post_id: String,
    pub title: String,
    pub body_markdown: String,
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ForumCommentDraft {
    pub client_comment_id: String,
    pub post_id: String,
    pub parent_id: Option<String>,
    pub body_markdown: String,
}

pub fn forum_vote_key(target_type: ForumTargetType, target_id: &str) -> String {
    format!("{}:{}", target_type.prefix(), target_id)
}

pub fn timestamp_ms(ts: &Timestamp) -> i64 {
    ts.seconds.saturating_mul(1000) + i64::from(ts.nanos / 1_000_000)
}

pub fn ms_to_timestamp(ms: i64) -> Timestamp {
    Timestamp {
        seconds: ms.div_euclid(1000),
        nanos: (ms.rem_euclid(1000) * 1_000_000) as i32,
    }
}

impl From<chat_proto::v1::ForumPost> for ForumPost {
    fn from(value: chat_proto::v1::ForumPost) -> Self {
        Self {
            id: value.id,
            room_id: value.room_id,
            room_seq: value.room_seq,
            author_id: value.author_id,
            client_post_id: value.client_post_id,
            title: value.title,
            body_markdown: value.body,
            score: value.score,
            upvotes: value.upvotes,
            downvotes: value.downvotes,
            my_vote: ForumVoteValue::from_proto(value.my_vote).unwrap_or(ForumVoteValue::None),
            comment_count: value.comment_count,
            pinned: value.pinned,
            tags: value.tags,
            created_at: value.created_at,
            edited_at: value.edited_at,
            deleted_at: value.deleted_at,
            reactions: Vec::new(),
        }
    }
}

impl From<ForumPost> for chat_proto::v1::ForumPost {
    fn from(value: ForumPost) -> Self {
        Self {
            id: value.id,
            room_id: value.room_id,
            room_seq: value.room_seq,
            author_id: value.author_id,
            client_post_id: value.client_post_id,
            title: value.title,
            body: value.body_markdown,
            score: value.score,
            upvotes: value.upvotes,
            downvotes: value.downvotes,
            my_vote: value.my_vote.to_proto(),
            comment_count: value.comment_count,
            pinned: value.pinned,
            tags: value.tags,
            created_at: value.created_at,
            edited_at: value.edited_at,
            deleted_at: value.deleted_at,
        }
    }
}

impl From<chat_proto::v1::ForumComment> for ForumComment {
    fn from(value: chat_proto::v1::ForumComment) -> Self {
        Self {
            id: value.id,
            room_id: value.room_id,
            post_id: value.post_id,
            room_seq: value.room_seq,
            author_id: value.author_id,
            client_comment_id: value.client_comment_id,
            parent_id: if value.parent_comment_id.is_empty() {
                None
            } else {
                Some(value.parent_comment_id)
            },
            depth: value.depth.max(1),
            body_markdown: value.body,
            score: value.score,
            upvotes: value.upvotes,
            downvotes: value.downvotes,
            my_vote: ForumVoteValue::from_proto(value.my_vote).unwrap_or(ForumVoteValue::None),
            reply_count: value.reply_count,
            reactions: Vec::new(),
            created_at: value.created_at,
            edited_at: value.edited_at,
            deleted_at: value.deleted_at,
        }
    }
}

impl From<ForumComment> for chat_proto::v1::ForumComment {
    fn from(value: ForumComment) -> Self {
        Self {
            id: value.id,
            room_id: value.room_id,
            post_id: value.post_id,
            room_seq: value.room_seq,
            author_id: value.author_id,
            client_comment_id: value.client_comment_id,
            parent_comment_id: value.parent_id.unwrap_or_default(),
            depth: value.depth,
            body: value.body_markdown,
            score: value.score,
            upvotes: value.upvotes,
            downvotes: value.downvotes,
            my_vote: value.my_vote.to_proto(),
            reply_count: value.reply_count,
            created_at: value.created_at,
            edited_at: value.edited_at,
            deleted_at: value.deleted_at,
        }
    }
}
