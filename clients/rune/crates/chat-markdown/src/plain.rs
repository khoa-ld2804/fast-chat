use crate::MAX_INLINE_DEPTH;
use crate::ast::{Block, Inline, MarkdownDocument};
use crate::inline::parse_inlines;

pub fn inline_plain_text(nodes: &[Inline]) -> String {
    let mut out = String::new();
    for node in nodes {
        match node {
            Inline::Text(t) | Inline::Code(t) | Inline::Mention(t) | Inline::Channel(t) => {
                out.push_str(t)
            }
            Inline::Emoji { text, .. } => out.push_str(text),
            Inline::Strong(children)
            | Inline::Emphasis(children)
            | Inline::Strikethrough(children) => out.push_str(&inline_plain_text(children)),
            Inline::Link { label, .. } => out.push_str(label),
            Inline::Break => out.push('\n'),
        }
    }
    out
}

pub fn plain_text(doc: &MarkdownDocument) -> String {
    fn blocks_text(blocks: &[Block], out: &mut Vec<String>) {
        for block in blocks {
            match block {
                Block::Paragraph { inlines } | Block::Heading { inlines, .. } => {
                    out.push(inline_plain_text(inlines))
                }
                Block::Code { code, .. } => out.push(code.clone()),
                Block::Blockquote { blocks } => {
                    let mut nested = Vec::new();
                    blocks_text(blocks, &mut nested);
                    out.push(nested.join(" "));
                }
                Block::List { items, .. } => {
                    for item in items {
                        blocks_text(&item.blocks, out);
                    }
                }
                Block::ThematicBreak => {}
            }
        }
    }
    let mut pieces = Vec::new();
    blocks_text(&doc.blocks, &mut pieces);
    pieces.join("\n")
}

/// Legacy messaging-compatible inline parse helper (same canonical parser).
/// `depth` counts recursive inline nesting; beyond `MAX_INLINE_DEPTH` input
/// stays literal text.
pub fn parse_inline(source: &str, depth: usize) -> Vec<Inline> {
    if depth >= MAX_INLINE_DEPTH {
        return vec![Inline::Text(source.to_owned())];
    }
    parse_inlines(source, depth)
}

/// Flatten inline nodes to plain text.
pub fn inline_plain(nodes: &[Inline]) -> String {
    inline_plain_text(nodes)
}
