//! Safe, DOM-free Markdown subset parser for documents, forum posts, comments.
//!
//! Mirrors `clients/web/src/core/documents/markdown.ts` + `SafeMarkdown.tsx`:
//! raw HTML/MDX is plain text, link targets are classified (https/http only;
//! others blocked), and blocks render as Rune `El` nodes with semantic roles
//! and Chat tokens — no HTML string injection and no `innerHTML`.

mod ast;
mod block;
mod inline;
mod link;
mod message;
mod plain;
mod render;
#[cfg(test)]
mod tests;
mod util;

pub use ast::{
    Block, Inline, LinkClassification, LinkSafety, ListItem, MAX_BLOCK_DEPTH, MAX_INLINE_DEPTH,
    MAX_MARKDOWN_INPUT, MarkdownDocument,
};
pub use block::parse_markdown;
pub use link::{classify_link, is_safe_url};
pub use message::{message_to_plain, render_message, render_message_inlines};
pub use plain::{inline_plain, inline_plain_text, parse_inline, plain_text};
pub use render::{MarkdownDensity, render_markdown, render_markdown_with_links};
pub use util::{escape_html, escape_markdown};
