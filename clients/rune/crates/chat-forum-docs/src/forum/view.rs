//! Rune views for the Forum domain using `chat_ui` tokens/primitives.
//!
//! `forum::view` composes directly over [`ForumState`]; optimistic actions
//! apply immediately via [`ForumState::dispatch`]. Any returned [`ForumEffect`]
//! is executed by [`super::ForumController`] (loads/lazy comment pages, RPC
//! acknowledgements, rollback on error). Layout is full-width compact on
//! desktop and stacked single-column on mobile (`compact`).

mod cards;
mod comments;
mod composer;
mod detail;
mod error;
mod feed;
mod host;
mod render;
mod shared;

pub use error::forum_error_message;
pub use host::ForumHost;
pub use render::view;
pub use shared::author_label;
