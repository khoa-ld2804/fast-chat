//! Safe, DOM-free Markdown subset parser for documents, forum posts, comments.
//!
//! Canonical implementation lives in the shared `chat-markdown` crate (used by
//! messaging and forum/docs); this module re-exports it at the historical
//! `chat_forum_docs::markdown` path. Raw HTML/MDX is plain text, link targets
//! are classified (https/http only; others blocked), and blocks render as Rune
//! `El` nodes with semantic roles and Chat tokens — no HTML string injection.

pub use chat_markdown::*;
