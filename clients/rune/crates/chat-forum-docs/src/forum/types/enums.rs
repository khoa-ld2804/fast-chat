//! Forum limits, enums and proto conversions.

use crate::error::{DomainError, DomainResult};

pub const FORUM_POST_TITLE_LIMIT: usize = 160;
pub const FORUM_POST_BODY_BYTES_LIMIT: usize = 10_000;
pub const FORUM_COMMENT_BODY_BYTES_LIMIT: usize = 4_000;
pub const FORUM_TAGS_LIMIT: usize = 5;
pub const FORUM_TAG_CODE_POINTS_LIMIT: usize = 24;
pub const FORUM_MAX_DEPTH: u32 = 8;
pub const FORUM_COMMENTS_PER_POST_LIMIT: usize = 2_000;
pub const FORUM_PAGE_LIMIT: u32 = 50;
pub const FORUM_COMMENT_PAGE_LIMIT: u32 = 100;
pub const FORUM_MAX_VISUAL_DEPTH: u32 = 4;
pub const FORUM_REACTION_CHOICES: [&str; 6] = ["👍", "❤️", "😂", "🎉", "👀", "✅"];
pub const FORUM_TAG_PRESETS: [&str; 4] = ["question", "showcase", "bug", "idea"];
pub const FORUM_UNSPECIFIED_SORT: i32 = 0;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ForumPostSort {
    Top,
    New,
}

impl Default for ForumPostSort {
    fn default() -> Self {
        ForumPostSort::Top
    }
}

impl ForumPostSort {
    pub fn to_proto(self) -> i32 {
        match self {
            ForumPostSort::Top => chat_proto::v1::ForumPostSort::Top as i32,
            ForumPostSort::New => chat_proto::v1::ForumPostSort::New as i32,
        }
    }

    /// UNSPECIFIED defaults to TOP; unknown wire values are rejected.
    pub fn from_proto(value: i32) -> DomainResult<Self> {
        match value {
            0 | 1 => Ok(ForumPostSort::Top),
            2 => Ok(ForumPostSort::New),
            _ => Err(DomainError::invalid("unsupported_value").with_field("sort")),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ForumVoteValue {
    Up,
    Down,
    None,
}

impl Default for ForumVoteValue {
    fn default() -> Self {
        ForumVoteValue::None
    }
}

impl ForumVoteValue {
    pub fn to_proto(self) -> i32 {
        match self {
            ForumVoteValue::Up => chat_proto::v1::ForumVoteValue::Up as i32,
            ForumVoteValue::Down => chat_proto::v1::ForumVoteValue::Down as i32,
            ForumVoteValue::None => chat_proto::v1::ForumVoteValue::None as i32,
        }
    }

    /// Proto UNSPECIFIED is treated as "no vote" for read snapshots; invalid
    /// integers are rejected.
    pub fn from_proto(value: i32) -> DomainResult<Self> {
        match value {
            0 | 3 => Ok(ForumVoteValue::None),
            1 => Ok(ForumVoteValue::Up),
            2 => Ok(ForumVoteValue::Down),
            _ => Err(DomainError::invalid("unsupported_value").with_field("value")),
        }
    }

    /// Repeat-click toggle: same value clears, otherwise switch.
    pub fn toggled(self, clicked: ForumVoteValue) -> ForumVoteValue {
        match clicked {
            ForumVoteValue::None => ForumVoteValue::None,
            value if value == self => ForumVoteValue::None,
            value => value,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ForumTargetType {
    Post,
    Comment,
}

impl ForumTargetType {
    pub fn to_proto(self) -> i32 {
        match self {
            ForumTargetType::Post => chat_proto::v1::ForumTargetType::Post as i32,
            ForumTargetType::Comment => chat_proto::v1::ForumTargetType::Comment as i32,
        }
    }

    pub fn from_proto(value: i32) -> DomainResult<Self> {
        match value {
            1 => Ok(ForumTargetType::Post),
            2 => Ok(ForumTargetType::Comment),
            _ => Err(DomainError::invalid("unsupported_value").with_field("target_type")),
        }
    }

    pub fn prefix(self) -> &'static str {
        match self {
            ForumTargetType::Post => "post",
            ForumTargetType::Comment => "comment",
        }
    }
}
