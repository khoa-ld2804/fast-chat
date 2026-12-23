//! Pure text helpers for search: accent/case folding, tokenization, plural
//! variants, rune-safe snippets, highlight boundaries and Markdown flattening.
//!
//! Mirrors `clients/web/src/core/search/text.ts` while staying UTF-8 safe
//! (Japanese/CJK and emoji are never split by byte slicing):

mod fold;
mod highlight;
mod markdown;
mod snippet;
mod time;
mod tokens;

pub use fold::{HighlightPart, fold_text};
pub use highlight::{highlight_parts, highlight_ranges};
pub use markdown::plain_text_from_markdown;
pub use snippet::{make_local_snippet, make_snippet};
pub use time::relative_time_label;
pub use tokens::{term_variants, tokenize_query};

#[cfg(test)]
mod tests;
