//! Markdown AST to kit rich-content conversion and markdown renderers.

use chat_ui::kit::{RichBlock, RichContent, RichInline, Style};
use rune::{El, Tx};

use crate::markdown::{Block, Inline, LinkSafety, inline_plain_text, parse_markdown};

/// Convert the canonical `chat-markdown` AST into kit rich blocks (the single
/// production renderer is [`RichContent`]).
fn rich_inlines(nodes: &[Inline]) -> Vec<RichInline> {
    let mut out = Vec::new();
    for node in nodes {
        match node {
            Inline::Text(value) => out.push(RichInline::Text(value.clone())),
            Inline::Strong(children) => {
                out.push(RichInline::Bold(inline_plain_text(children)));
            }
            Inline::Emphasis(children) => {
                out.push(RichInline::Italic(inline_plain_text(children)));
            }
            Inline::Strikethrough(children) => {
                out.push(RichInline::Text(inline_plain_text(children)));
            }
            Inline::Code(value) => out.push(RichInline::Code(value.clone())),
            Inline::Link {
                href,
                children,
                label,
                ..
            } => {
                let label = if label.is_empty() {
                    inline_plain_text(children)
                } else {
                    label.clone()
                };
                out.push(RichInline::Link {
                    label,
                    href: href.clone(),
                });
            }
            Inline::Break => out.push(RichInline::Break),
            Inline::Mention(name) => out.push(RichInline::Mention(name.clone())),
            Inline::Channel(name) => out.push(RichInline::Mention(format!("#{name}"))),
            Inline::Emoji { text, .. } => out.push(RichInline::Text(text.clone())),
        }
    }
    out
}

fn blocks_inlines(blocks: &[Block]) -> Vec<RichInline> {
    let mut out = Vec::new();
    for block in blocks {
        if !out.is_empty() {
            out.push(RichInline::Break);
        }
        match block {
            Block::Paragraph { inlines } | Block::Heading { inlines, .. } => {
                out.extend(rich_inlines(inlines));
            }
            Block::Code { code, .. } => out.push(RichInline::Code(code.clone())),
            Block::Blockquote { blocks } => out.extend(blocks_inlines(blocks)),
            Block::List { items, .. } => {
                for item in items {
                    out.extend(blocks_inlines(&item.blocks));
                }
            }
            Block::ThematicBreak => out.push(RichInline::Text("—".to_string())),
        }
    }
    out
}

pub(super) fn rich_blocks(blocks: &[Block]) -> Vec<RichBlock> {
    let mut out = Vec::new();
    for block in blocks {
        match block {
            Block::Paragraph { inlines } => {
                out.push(RichBlock::Paragraph(rich_inlines(inlines)));
            }
            Block::Heading { level, inlines } => {
                out.push(RichBlock::Heading {
                    level: *level,
                    inlines: rich_inlines(inlines),
                });
            }
            Block::Code { lang, code } => {
                out.push(RichBlock::CodeBlock {
                    language: lang.clone(),
                    code: code.clone(),
                });
            }
            Block::Blockquote { blocks } => {
                out.push(RichBlock::Quote(rich_blocks(blocks)));
            }
            Block::List {
                ordered,
                start,
                items,
            } => {
                out.push(RichBlock::List {
                    ordered: *ordered,
                    start: *start,
                    items: items
                        .iter()
                        .map(|item| blocks_inlines(&item.blocks))
                        .collect(),
                });
            }
            Block::ThematicBreak => out.push(RichBlock::Rule),
        }
    }
    out
}

fn collect_links(nodes: &[Inline], out: &mut Vec<(String, LinkSafety)>) {
    for node in nodes {
        match node {
            Inline::Strong(children)
            | Inline::Emphasis(children)
            | Inline::Strikethrough(children) => collect_links(children, out),
            Inline::Link { href, safety, .. } => out.push((href.clone(), *safety)),
            _ => {}
        }
    }
}

pub(super) fn block_links(blocks: &[Block]) -> Vec<(String, LinkSafety)> {
    let mut out = Vec::new();
    for block in blocks {
        match block {
            Block::Paragraph { inlines } | Block::Heading { inlines, .. } => {
                collect_links(inlines, &mut out)
            }
            Block::Blockquote { blocks } => out.extend(block_links(blocks)),
            Block::List { items, .. } => {
                for item in items {
                    out.extend(block_links(&item.blocks));
                }
            }
            Block::Code { .. } | Block::ThematicBreak => {}
        }
    }
    out
}

/// Render Markdown through kit [`RichContent`], preserving pending-link safety:
/// when a document contains exactly one link, its rendered block carries the
/// `md-link-*` key and routes activation through `on_link` (`handle_link`).
pub(crate) fn rich_markdown<S: 'static, F>(s: &Style, source: &str, on_link: F) -> El
where
    F: Fn(&mut S, &str, LinkSafety, &mut Tx) + 'static,
{
    let doc = parse_markdown(source);
    let links = block_links(&doc.blocks);
    let content = RichContent::new(rich_blocks(&doc.blocks)).build(s);
    if links.len() == 1 {
        let (href, safety) = links.into_iter().next().unwrap();
        let key = format!("md-link-{href}");
        let event_href = href;
        content
            .key(key)
            .on_press(move |state: &mut S, tx: &mut Tx| {
                on_link(state, &event_href, safety, tx);
            })
    } else {
        content
    }
}

pub(crate) fn plain_markdown(source: &str) -> String {
    crate::markdown::plain_text(&parse_markdown(source))
}
