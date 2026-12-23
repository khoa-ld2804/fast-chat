use std::rc::Rc;

use chat_ui::theme::{ChatTokens, scale};
use rune::{El, Tx, el, row, text};

use crate::ast::{Block, Inline, LinkSafety};
use crate::block::parse_markdown;
use crate::plain::inline_plain_text;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MarkdownDensity {
    Compact,
    Page,
}

fn inline_text_style(
    t: &ChatTokens,
    density: MarkdownDensity,
    strong: bool,
) -> rune::tok::TextStyle {
    let _ = density;
    if strong { t.heading() } else { t.body() }
}

struct LinkHandler<S: 'static> {
    on_open: Rc<dyn Fn(&mut S, &str, LinkSafety, &mut Tx)>,
}

fn render_inlines<S: 'static>(
    t: &ChatTokens,
    nodes: &[Inline],
    density: MarkdownDensity,
    links: Option<&LinkHandler<S>>,
) -> El {
    let mut row_el = row().w_full().items_center().gap(2.0);
    for node in nodes {
        let child = match node {
            Inline::Text(value) => text(value.clone())
                .font(inline_text_style(t, density, false))
                .color(t.text_primary)
                .wrap(),
            Inline::Strong(children) => render_inlines_dim(t, children, density, true, links),
            Inline::Emphasis(children) => {
                let mut c = render_inlines(t, children, density, links);
                c = c.key("em");
                c
            }
            Inline::Strikethrough(children) => render_inlines(t, children, density, links),
            Inline::Code(code) => text(code.clone())
                .font(t.label())
                .color(t.text_primary)
                .padding(2.0)
                .radius(scale::RADIUS_SM)
                .fill(t.surface_2)
                .border(1.0, t.border_subtle),
            Inline::Break => el().w_full().h(4.0),
            Inline::Mention(value) | Inline::Channel(value) => {
                text(value.clone()).font(t.body()).color(t.accent_text)
            }
            Inline::Emoji { text: emoji, .. } => {
                text(emoji.clone()).font(t.body()).color(t.text_primary)
            }
            Inline::Link {
                href,
                safety,
                children,
                label,
            } => {
                let color = match safety {
                    LinkSafety::Secure => t.accent_text,
                    LinkSafety::Insecure => t.warning,
                };
                let accessible_label = match safety {
                    LinkSafety::Secure => format!("{label} (opens in a new tab)"),
                    LinkSafety::Insecure => {
                        format!("{label} (not secure link, opens in a new tab)")
                    }
                };
                let mut link = row()
                    .gap(2.0)
                    .items_center()
                    .child(render_inlines_dim(t, children, density, true, links));
                if *safety == LinkSafety::Insecure {
                    link = link.child(
                        text("Not secure")
                            .font(t.label())
                            .color(t.warning)
                            .padding(1.0)
                            .radius(scale::RADIUS_SM)
                            .border(1.0, t.warning),
                    );
                }
                let link = match links {
                    Some(links) => {
                        let on_open = links.on_open.clone();
                        let event_href = href.clone();
                        let event_safety = *safety;
                        link.role("link")
                            .label(accessible_label)
                            .href(href.clone())
                            .on_press(move |s: &mut S, tx: &mut Tx| {
                                on_open(s, &event_href, event_safety, tx);
                            })
                            .key(format!("md-link-{href}"))
                            .color(color)
                    }
                    // Without an open handler the preview is inert: do not
                    // expose fake link semantics or a press target.
                    None => link.key(format!("md-link-{href}")).color(color),
                };
                link
            }
        };
        row_el = row_el.child(child);
    }
    row_el
}

fn render_inlines_dim<S: 'static>(
    t: &ChatTokens,
    nodes: &[Inline],
    density: MarkdownDensity,
    strong: bool,
    links: Option<&LinkHandler<S>>,
) -> El {
    if !strong {
        return render_inlines(t, nodes, density, links);
    }
    let mut row_el = row().gap(2.0).items_center();
    for node in nodes {
        let child = match node {
            Inline::Text(value) => text(value.clone())
                .font(t.heading())
                .color(t.text_primary)
                .wrap(),
            Inline::Strong(children) => render_inlines_dim(t, children, density, true, links),
            other => render_inlines(t, std::slice::from_ref(other), density, links),
        };
        row_el = row_el.child(child);
    }
    row_el
}

fn render_blocks<S: 'static>(
    t: &ChatTokens,
    blocks: &[Block],
    density: MarkdownDensity,
    links: Option<&LinkHandler<S>>,
) -> El {
    let gap = match density {
        MarkdownDensity::Compact => 6.0,
        MarkdownDensity::Page => 10.0,
    };
    let mut col = rune::col().w_full().gap(gap);
    for (index, block) in blocks.iter().enumerate() {
        let child = match block {
            Block::Paragraph { inlines } => render_inlines(t, inlines, density, links),
            Block::Heading { level, inlines } => {
                let style = match level {
                    1 => t.heading(),
                    2 => t.heading(),
                    _ => t.section(),
                };
                let mut heading = row().w_full().gap(2.0);
                for node in inlines {
                    let value = match node {
                        Inline::Text(v) => v.clone(),
                        _ => inline_plain_text(std::slice::from_ref(node)),
                    };
                    heading = heading.child(text(value).font(style).color(t.text_primary).wrap());
                }
                heading
                    .role("heading")
                    .key(format!("heading-{level}-{index}"))
            }
            Block::Code { lang, code } => {
                let label = lang.clone().unwrap_or_else(|| "code".to_owned());
                let mut code_col = rune::col()
                    .w_full()
                    .gap(4.0)
                    .padding(scale::SPACE_3)
                    .radius(scale::RADIUS_LG)
                    .fill(t.surface_2)
                    .border(1.0, t.border_subtle)
                    .key(format!("codeblock-{label}"))
                    .child(text(label).font(t.label()).color(t.text_tertiary))
                    .child(
                        text(code.clone())
                            .font(t.body())
                            .color(t.text_primary)
                            .wrap(),
                    );
                code_col = code_col.role("group").label("Code block");
                code_col
            }
            Block::Blockquote { blocks } => rune::col()
                .w_full()
                .padding(scale::SPACE_3)
                .radius(scale::RADIUS_MD)
                .fill(t.surface_inset)
                .border(2.0, t.accent_border)
                .child(render_blocks(t, blocks, density, links)),
            Block::List {
                ordered,
                start,
                items,
            } => {
                let mut list = rune::col().w_full().gap(2.0);
                for (idx, item) in items.iter().enumerate() {
                    let marker = if *ordered {
                        format!("{}. ", start + idx as u32)
                    } else {
                        "• ".to_owned()
                    };
                    let body = if item.blocks.is_empty() {
                        el()
                    } else {
                        render_blocks(t, &item.blocks, density, links)
                    };
                    list = list.child(
                        row()
                            .w_full()
                            .gap(4.0)
                            .child(text(marker).font(t.body()).color(t.text_tertiary))
                            .child(rune::col().grow(1.0).min_w(0.0).child(body)),
                    );
                }
                list.role("list")
            }
            Block::ThematicBreak => el()
                .w_full()
                .h(1.0)
                .fill(t.border_subtle)
                .key(format!("hr-{index}")),
        };
        col = col.child(child);
    }
    col
}

fn render_document<S: 'static>(
    t: &ChatTokens,
    source: &str,
    density: MarkdownDensity,
    links: Option<&LinkHandler<S>>,
) -> El {
    let doc = parse_markdown(source);
    if doc.blocks.is_empty() {
        return el();
    }
    rune::col()
        .w_full()
        .gap(if matches!(density, MarkdownDensity::Compact) {
            4.0
        } else {
            8.0
        })
        .child(render_blocks(t, &doc.blocks, density, links))
}

/// Renders markdown source as safe, inert Rune elements (previews and
/// non-interactive surfaces). Links render without fake link semantics until
/// an open handler is supplied via [`render_markdown_with_links`].
/// `t` supplies palette-aware semantic tokens.
pub fn render_markdown(t: &ChatTokens, source: &str, density: MarkdownDensity) -> El {
    render_document::<()>(t, source, density, None)
}

/// Renders markdown with actionable links. Each validated link carries real
/// link semantics (`role("link")`, accessible label, `href`) and invokes
/// `on_open(state, href, safety, tx)` on press. Callers must show a
/// confirmation / warning for [`LinkSafety::Insecure`] targets before opening;
/// blocked schemes never reach this callback and stay literal text.
pub fn render_markdown_with_links<S: 'static>(
    t: &ChatTokens,
    source: &str,
    density: MarkdownDensity,
    on_open: impl Fn(&mut S, &str, LinkSafety, &mut Tx) + 'static,
) -> El {
    let links = LinkHandler {
        on_open: Rc::new(on_open),
    };
    render_document(t, source, density, Some(&links))
}
