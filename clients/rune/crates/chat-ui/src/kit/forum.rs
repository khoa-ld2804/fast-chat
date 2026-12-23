//! Forum composites: nested comment tree rows, post cards and the vote rail.
//!
//! Mirrors `clients/web/src/components/chat/workspace/forum/{CommentNode,
//! PostCard,VoteControl}.tsx` and the Penpot `Forum / Comment`, `Forum / Post
//! card`, `Forum / Vote rail` masters with token-driven Notebook styling.
//!
//! All builders return detached [`rune::El`] trees; call sites attach
//! `.key(...)` / `.on_press(...)` themselves.

mod comments;
mod post;
mod voting;

pub use comments::{Comment, CommentVariant, comment};
pub use post::{ForumPostCard, ForumPostVariant};
pub use voting::{VoteRail, VoteState, vote_rail};
