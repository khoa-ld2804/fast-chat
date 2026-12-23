use chat_ui::theme::{ChatTokens, scale};
use rune::{El, el, text};

use crate::ast::{Block, Inline};
use crate::block::parse_markdown;
use crate::link::is_safe_url;
use crate::plain::inline_plain_text;

/// Markdown -> plain text for message snippets/accessibility labels, keeping
/// list markers (`1.`, `•`) and quote markers so previews stay readable.
pub fn message_to_plain(input: &str) -> String {
    fn render(blocks: &[Block], out: &mut Vec<String>) {
        for block in blocks {
            match block {
                Block::Paragraph { inlines } | Block::Heading { inlines, .. } => {
                    out.push(inline_plain_text(inlines))
                }
                Block::Code { code, .. } => out.push(code.clone()),
                Block::Blockquote { blocks } => {
                    let mut nested = Vec::new();
                    render(blocks, &mut nested);
                    out.push(format!("> {}", nested.join("\n")));
                }
                Block::List {
                    ordered,
                    start,
                    items,
                } => {
                    for (idx, item) in items.iter().enumerate() {
                        let mut nested = Vec::new();
                        render(&item.blocks, &mut nested);
                        let marker = if *ordered {
                            format!("{}. ", start + idx as u32)
                        } else {
                            "• ".to_owned()
                        };
                        out.push(format!("{marker}{}", nested.join("\n")));
                    }
                }
                Block::ThematicBreak => {}
            }
        }
    }
    let mut parts = Vec::new();
    render(&parse_markdown(input).blocks, &mut parts);
    parts.join("\n")
}

#[derive(Debug, Clone, Copy, Default, PartialEq)]
struct MessageInlineStyle {
    strong: bool,
    emphasis: bool,
    strike: bool,
    code: bool,
    link: Option<bool>, // Some(true)=safe link, Some(false)=unsafe
}

fn collect_message_runs(
    nodes: &[Inline],
    style: MessageInlineStyle,
    out: &mut Vec<(String, MessageInlineStyle)>,
) {
    for node in nodes {
        match node {
            Inline::Text(t) | Inline::Mention(t) | Inline::Channel(t) => {
                out.push((t.clone(), style))
            }
            Inline::Code(t) => out.push((
                t.clone(),
                MessageInlineStyle {
                    code: true,
                    ..style
                },
            )),
            Inline::Strong(children) => collect_message_runs(
                children,
                MessageInlineStyle {
                    strong: true,
                    ..style
                },
                out,
            ),
            Inline::Emphasis(children) => collect_message_runs(
                children,
                MessageInlineStyle {
                    emphasis: true,
                    ..style
                },
                out,
            ),
            Inline::Strikethrough(children) => collect_message_runs(
                children,
                MessageInlineStyle {
                    strike: true,
                    ..style
                },
                out,
            ),
            Inline::Link { href, children, .. } => collect_message_runs(
                children,
                MessageInlineStyle {
                    link: Some(is_safe_url(href)),
                    ..style
                },
                out,
            ),
            Inline::Break => out.push(("\n".to_owned(), style)),
            Inline::Emoji { text, .. } => out.push((text.clone(), style)),
        }
    }
}

/// Build a wrapped Rune rich-text element from canonical inline nodes.
pub fn render_message_inlines(
    nodes: &[Inline],
    t: &ChatTokens,
    base_color: rune::Color,
    base_font: rune::TextStyle,
) -> El {
    let mut runs: Vec<(String, MessageInlineStyle)> = Vec::new();
    collect_message_runs(nodes, MessageInlineStyle::default(), &mut runs);
    let mut combined = String::new();
    let mut spans: Vec<rune::Span> = Vec::new();
    for (text, style) in &runs {
        let start = combined.len();
        combined.push_str(text);
        let end = combined.len();
        if start == end || *style == MessageInlineStyle::default() {
            continue;
        }
        let mut span = rune::Span::new(start, end);
        if style.strong {
            span = span.bold();
        }
        if style.emphasis {
            span = span.italic();
        }
        if style.code {
            span = span.mono().bg(t.surface_2, 2.0).color(t.accent_text);
        }
        if style.link.is_some() {
            span = span.color(t.accent_text);
        }
        spans.push(span);
    }
    rune::rich(combined, spans)
        .font(base_font)
        .color(base_color)
        .wrap()
}

fn render_message_blocks(
    blocks: &[Block],
    t: &ChatTokens,
    base_color: rune::Color,
    mut container: El,
) -> El {
    for block in blocks {
        match block {
            Block::Paragraph { inlines } => {
                container =
                    container.child(render_message_inlines(inlines, t, base_color, t.body()));
            }
            Block::Heading { level, inlines } => {
                let font = match level {
                    1 => rune::TextStyle::new(16.0, 700.0),
                    2 => rune::TextStyle::new(15.0, 650.0),
                    _ => rune::TextStyle::new(14.0, 600.0),
                };
                container = container.child(render_message_inlines(inlines, t, base_color, font));
            }
            Block::Code { lang, code } => {
                let mut block = rune::col()
                    .w_full()
                    .gap(2.0)
                    .padding(scale::SPACE_2)
                    .radius(scale::RADIUS_MD)
                    .fill(t.surface_inset)
                    .border(1.0, t.border_subtle);
                if let Some(lang) = lang {
                    block = block.child(text(lang).font(t.section()).color(t.text_tertiary));
                }
                block = block.child(text(code).font(t.mono_label()).color(t.text_primary).wrap());
                container = container.child(block);
            }
            Block::Blockquote { blocks } => {
                let inner =
                    render_message_blocks(blocks, t, t.text_secondary, rune::col().w_full());
                container = container.child(
                    rune::col()
                        .w_full()
                        .padding(scale::SPACE_2)
                        .radius(scale::RADIUS_MD)
                        .fill(t.surface_1)
                        .border(1.0, t.border_subtle)
                        .child(inner),
                );
            }
            Block::List {
                ordered,
                start,
                items,
            } => {
                let mut list = rune::col().gap(2.0);
                for (idx, item) in items.iter().enumerate() {
                    let marker = if *ordered {
                        format!("{}.", start + idx as u32)
                    } else {
                        "•".to_owned()
                    };
                    let item_body = render_message_blocks(
                        &item.blocks,
                        t,
                        base_color,
                        rune::col().grow(1.0).min_w(0.0),
                    );
                    list = list.child(
                        rune::row()
                            .w_full()
                            .gap(scale::SPACE_2)
                            .child(text(marker).font(t.body()).color(t.text_secondary))
                            .child(item_body),
                    );
                }
                container = container.child(list);
            }
            Block::ThematicBreak => {
                container = container.child(el().w_full().h(1.0).fill(t.border_subtle));
            }
        }
    }
    container
}

/// Render message Markdown with bubble foreground color, using the canonical
/// shared parser (safe links only; raw HTML is literal text).
pub fn render_message(input: &str, t: &ChatTokens, base_color: rune::Color) -> El {
    let doc = parse_markdown(input);
    render_message_blocks(&doc.blocks, t, base_color, rune::col().gap(scale::SPACE_2))
}
