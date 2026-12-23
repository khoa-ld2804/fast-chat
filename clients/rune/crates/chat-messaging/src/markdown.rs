//! Message Markdown adapter over the canonical `chat-markdown` crate.
//!
//! There is a single parser/sanitizer implementation shared with forum/docs
//! (`chat_markdown`); this module keeps the historical messaging function
//! names and Rune bubble rendering. Raw HTML stays literal text, links are
//! classified (http/https only; blocked schemes stay literal), nesting is
//! bounded, and UTF-8 slicing is safe.

use chat_ui::theme::ChatTokens;
use rune::{Color, El};

pub use chat_markdown::{
    Block, Inline, LinkClassification, LinkSafety, ListItem, MAX_BLOCK_DEPTH, MAX_INLINE_DEPTH,
    MAX_MARKDOWN_INPUT, MarkdownDensity, MarkdownDocument, classify_link, escape_html,
    escape_markdown, inline_plain, inline_plain_text, is_safe_url, message_to_plain, parse_inline,
    parse_markdown, plain_text, render_markdown, render_markdown_with_links,
    render_message_inlines,
};

/// Parse markdown into canonical blocks.
pub fn parse(input: &str) -> Vec<Block> {
    parse_markdown(input).blocks
}

/// Full markdown -> plain text (for snippets / accessibility labels).
pub fn markdown_to_plain(input: &str) -> String {
    message_to_plain(input)
}

/// Build a wrapped Rune rich-text element from canonical inline nodes.
pub fn render_inlines(
    nodes: &[Inline],
    t: &ChatTokens,
    base_color: Color,
    base_font: rune::TextStyle,
) -> El {
    render_message_inlines(nodes, t, base_color, base_font)
}

/// Render markdown into a Rune column of blocks. `base_color` is the bubble
/// foreground token so message text keeps contrast in dark/light palettes.
pub fn render(input: &str, t: &ChatTokens, base_color: Color) -> El {
    chat_markdown::render_message(input, t, base_color)
}

#[cfg(test)]
mod tests {
    use super::*;
    use chat_ui::theme::{ChatTokens, Palette, ThemeMode};

    fn tokens() -> ChatTokens {
        ChatTokens::resolve(Palette::Discord, ThemeMode::Dark, true)
    }

    #[test]
    fn parser_blocks_and_inlines() {
        let blocks = parse(
            "# Title\n\nHello **bold** *em* `code` ~~gone~~ and [link](https://example.com).\n\n- one\n- two\n\n> quote\n\n```rust\nfn main() {}\n```\n\n---",
        );
        assert!(matches!(&blocks[0], Block::Heading { level: 1, .. }));
        match &blocks[1] {
            Block::Paragraph { inlines } => {
                assert!(inlines.iter().any(|i| matches!(i, Inline::Strong(_))));
                assert!(inlines.iter().any(|i| matches!(i, Inline::Emphasis(_))));
                assert!(inlines.iter().any(|i| matches!(i, Inline::Code(_))));
                assert!(
                    inlines
                        .iter()
                        .any(|i| matches!(i, Inline::Strikethrough(_)))
                );
                assert!(inlines.iter().any(
                    |i| matches!(i, Inline::Link { href, .. } if href == "https://example.com")
                ));
            }
            other => panic!("unexpected block {other:?}"),
        }
        assert!(
            blocks.iter().any(
                |b| matches!(b, Block::List { ordered: false, items, .. } if items.len() == 2)
            )
        );
        assert!(blocks.iter().any(|b| matches!(b, Block::Code { lang: Some(l), code, .. } if l == "rust" && code == "fn main() {}")));
        assert!(blocks.iter().any(|b| matches!(b, Block::Blockquote { .. })));
        assert!(blocks.iter().any(|b| matches!(b, Block::ThematicBreak)));
    }

    #[test]
    fn raw_html_and_script_stay_literal_text() {
        let md = "<script>alert('x')</script> <img src=x onerror=alert(1)>";
        assert_eq!(markdown_to_plain(md), md);
        assert_eq!(
            escape_html(md),
            "&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt; &lt;img src=x onerror=alert(1)&gt;"
        );
        assert!(matches!(&parse(md)[0], Block::Paragraph { .. }));
    }

    #[test]
    fn unsafe_link_schemes_are_not_links() {
        assert!(!is_safe_url("javascript:alert(1)"));
        assert!(!is_safe_url("data:text/html,<script>"));
        assert!(!is_safe_url("vbscript:msgbox(1)"));
        assert!(!is_safe_url(" java\nscript:alert(1)"));
        assert!(is_safe_url("https://example.com/a?b=c"));
        assert!(is_safe_url("http://127.0.0.1:8080"));

        // Blocked schemes stay literal markdown text, never a Link node.
        let inlines = parse_inline("[click](javascript:alert(1))", 0);
        assert!(!inlines.iter().any(|i| matches!(i, Inline::Link { .. })));
        assert!(inline_plain(&inlines).contains("javascript:alert(1)"));

        let safe = parse_inline("[click](https://example.com)", 0);
        assert!(matches!(&safe[0], Inline::Link { href, .. } if href == "https://example.com"));
        assert_eq!(inline_plain(&safe), "click");

        let t = tokens();
        let _el = render("[click](javascript:alert(1))", &t, t.text_primary);
        let _el2 = render("<script>alert(1)</script>", &t, t.text_primary);
    }

    #[test]
    fn list_plain_keeps_markers_and_utf8_safe_truncation() {
        assert_eq!(
            markdown_to_plain("1. first\n2. second"),
            "1. first\n2. second"
        );
        assert_eq!(markdown_to_plain("- one\n- two"), "• one\n• two");
        let deep = "**".repeat(40) + "x" + &"**".repeat(40);
        let _ = parse_inline(&deep, 0);
        let emoji = "日本語 😀 **bold**";
        let _ = markdown_to_plain(emoji);
        let _ = render(emoji, &tokens(), tokens().text_primary);
    }

    #[test]
    fn code_fence_preserves_markup() {
        let md = "```html\n<script>alert(1)</script>\n```";
        let blocks = parse(md);
        assert!(
            matches!(&blocks[0], Block::Code { lang: Some(l), code, .. } if l == "html" && code == "<script>alert(1)</script>")
        );
    }
}
