//! Safe rich-content block renderer for native chat, forum and docs excerpts.
//!
//! Mirrors the block/inline surface of `clients/web/src/components/chat/
//! RichContent.tsx` (paragraphs, headings, emphasis, inline code, links,
//! mentions, quotes, lists, attachments, inline media and rules) as Rune
//! elements built from Chat semantic tokens. No HTML strings, no raw colors.

use rune::{Color, El, Span, col, el, row, text};

use super::data::meta_text;
use super::style::{BorderKind, Radius, Style};
use super::surfaces::{AttachmentStatus, attachment_card};
use crate::theme::scale;

/// Inline nodes inside paragraphs, headings, list items and quotes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RichInline {
    Text(String),
    Bold(String),
    Italic(String),
    Code(String),
    Link { label: String, href: String },
    Mention(String),
    Break,
}

impl RichInline {
    pub fn text(value: impl Into<String>) -> Self {
        RichInline::Text(value.into())
    }

    pub fn bold(value: impl Into<String>) -> Self {
        RichInline::Bold(value.into())
    }

    pub fn italic(value: impl Into<String>) -> Self {
        RichInline::Italic(value.into())
    }

    pub fn code(value: impl Into<String>) -> Self {
        RichInline::Code(value.into())
    }

    pub fn link(label: impl Into<String>, href: impl Into<String>) -> Self {
        RichInline::Link {
            label: label.into(),
            href: href.into(),
        }
    }

    pub fn mention(name: impl Into<String>) -> Self {
        RichInline::Mention(name.into())
    }
}

/// Block nodes rendered by [`RichContent`].
#[derive(Debug, Clone)]
pub enum RichBlock {
    Paragraph(Vec<RichInline>),
    Heading {
        level: u8,
        inlines: Vec<RichInline>,
    },
    CodeBlock {
        language: Option<String>,
        code: String,
    },
    Quote(Vec<RichBlock>),
    List {
        ordered: bool,
        start: u32,
        items: Vec<Vec<RichInline>>,
    },
    Attachment {
        name: String,
        meta: String,
        status: AttachmentStatus,
    },
    Image {
        alt: String,
        caption: Option<String>,
        pixels: rune::Pixels,
        height: f32,
    },
    Rule,
}

impl RichBlock {
    pub fn paragraph(inlines: Vec<RichInline>) -> Self {
        RichBlock::Paragraph(inlines)
    }

    pub fn heading(level: u8, inlines: Vec<RichInline>) -> Self {
        RichBlock::Heading { level, inlines }
    }

    pub fn code(language: impl Into<String>, code: impl Into<String>) -> Self {
        RichBlock::CodeBlock {
            language: Some(language.into()),
            code: code.into(),
        }
    }

    pub fn code_plain(code: impl Into<String>) -> Self {
        RichBlock::CodeBlock {
            language: None,
            code: code.into(),
        }
    }

    pub fn quote(blocks: Vec<RichBlock>) -> Self {
        RichBlock::Quote(blocks)
    }

    pub fn list(ordered: bool, start: u32, items: Vec<Vec<RichInline>>) -> Self {
        RichBlock::List {
            ordered,
            start,
            items,
        }
    }

    pub fn attachment(
        name: impl Into<String>,
        meta: impl Into<String>,
        status: AttachmentStatus,
    ) -> Self {
        RichBlock::Attachment {
            name: name.into(),
            meta: meta.into(),
            status,
        }
    }

    pub fn image(
        alt: impl Into<String>,
        caption: Option<&str>,
        pixels: rune::Pixels,
        height: f32,
    ) -> Self {
        RichBlock::Image {
            alt: alt.into(),
            caption: caption.map(str::to_owned),
            pixels,
            height,
        }
    }
}

/// Rich-content renderer builder. Screens compose blocks and call
/// [`RichContent::build`] with their resolved [`Style`].
#[derive(Debug, Clone)]
pub struct RichContent {
    blocks: Vec<RichBlock>,
    on_accent: bool,
}

impl RichContent {
    pub fn new(blocks: Vec<RichBlock>) -> Self {
        Self {
            blocks,
            on_accent: false,
        }
    }

    /// Render light-on-accent styles for own message bubbles.
    pub fn on_accent(mut self, on_accent: bool) -> Self {
        self.on_accent = on_accent;
        self
    }

    pub fn build(&self, s: &Style) -> El {
        let t = s.tokens();
        let base = if self.on_accent {
            t.bubble_mine_fg
        } else {
            t.text_primary
        };
        let mut root = col().w_full().min_w(0.0).gap(scale::SPACE_2);
        for block in &self.blocks {
            root = root.child(render_block(s, block, base, self.on_accent));
        }
        root
    }
}

/// Convenience constructors for a rich-content tree.
pub fn rich_content(s: &Style, blocks: &[RichBlock]) -> El {
    RichContent::new(blocks.to_vec()).build(s)
}

/// Single-paragraph rich text (for inline-only previews/snippets).
pub fn rich_inline(s: &Style, inlines: &[RichInline]) -> El {
    render_inlines(s, inlines, s.text_primary, s.ui(13.0, 400.0), false)
}

fn render_block(s: &Style, block: &RichBlock, base: Color, on_accent: bool) -> El {
    let t = s.tokens();
    match block {
        RichBlock::Paragraph(inlines) => {
            render_inlines(s, inlines, base, s.ui(13.0, 400.0), on_accent)
        }
        RichBlock::Heading { level, inlines } => {
            let px = match (*level).clamp(1, 4) {
                1 => 20.0,
                2 => 17.0,
                3 => 15.0,
                _ => 14.0,
            };
            render_inlines(s, inlines, base, s.display(px, 700.0), on_accent)
        }
        RichBlock::CodeBlock { language, code } => {
            let mut body = col()
                .w_full()
                .min_w(0.0)
                .gap(4.0)
                .padding(scale::SPACE_2)
                .fill(if on_accent {
                    t.accent_hover
                } else {
                    t.surface_inset
                });
            if let Some(lang) = language {
                body = body.child(text(lang.clone()).font(s.mono(9.5, 600.0)).color(
                    if on_accent {
                        t.text_on_accent
                    } else {
                        t.text_tertiary
                    },
                ));
            }
            body = body.child(
                text(code.clone())
                    .font(s.mono(11.5, 400.0))
                    .color(if on_accent {
                        t.bubble_mine_fg
                    } else {
                        t.text_primary
                    })
                    .wrap(),
            );
            let body = s.radius(body, Radius::Md);
            s.border(body, BorderKind::Subtle)
        }
        RichBlock::Quote(blocks) => {
            let mut inner = col().w_full().min_w(0.0).gap(scale::SPACE_2);
            let quote_color = if on_accent {
                t.bubble_mine_fg.alpha(0.92)
            } else {
                t.text_secondary
            };
            for child in blocks {
                inner = inner.child(render_block(s, child, quote_color, on_accent));
            }
            let quote = row()
                .w_full()
                .min_w(0.0)
                .items_stretch()
                .gap(8.0)
                .padding(scale::SPACE_2)
                .fill(if on_accent {
                    rune::Color::TRANSPARENT
                } else {
                    t.surface_1
                })
                .child(el().w(2.0).h_full().radius(1.0).fill(if on_accent {
                    t.bubble_mine_fg.alpha(0.6)
                } else {
                    t.accent_border
                }))
                .child(el().grow(1.0).min_w(0.0).child(inner));
            let quote = s.radius(quote, Radius::Md);
            if on_accent {
                quote.border(1.0, t.bubble_mine_fg.alpha(0.35))
            } else {
                s.border(quote, BorderKind::Subtle)
            }
        }
        RichBlock::List {
            ordered,
            start,
            items,
        } => {
            let mut list = col().w_full().min_w(0.0).gap(4.0);
            for (idx, item) in items.iter().enumerate() {
                let marker = if *ordered {
                    format!("{}.", start + idx as u32)
                } else {
                    "•".to_string()
                };
                let item_el = row()
                    .w_full()
                    .min_w(0.0)
                    .items_start()
                    .gap(6.0)
                    .child(text(marker).font(s.mono(11.0, 500.0)).color(if on_accent {
                        t.bubble_mine_fg.alpha(0.75)
                    } else {
                        t.text_tertiary
                    }))
                    .child(el().grow(1.0).min_w(0.0).child(render_inlines(
                        s,
                        item,
                        base,
                        s.ui(13.0, 400.0),
                        on_accent,
                    )));
                list = list.child(item_el);
            }
            list
        }
        RichBlock::Attachment { name, meta, status } => {
            attachment_card(s, name.clone(), meta.clone(), *status)
        }
        RichBlock::Image {
            alt,
            caption,
            pixels,
            height,
        } => {
            let image = el()
                .w_full()
                .h(*height)
                .clip_corners(s.corners(Radius::Md))
                .pixels(pixels);
            let image = s.border(image, BorderKind::Subtle);
            let mut media = col().w_full().min_w(0.0).gap(4.0).child(image);
            if let Some(caption) = caption {
                media = media.child(meta_text(s, caption.clone()));
            } else if !alt.is_empty() {
                media = media.child(meta_text(s, alt.clone()));
            }
            media
        }
        RichBlock::Rule => el().w_full().h(1.0).fill(t.border_subtle),
    }
}

fn render_inlines(
    s: &Style,
    inlines: &[RichInline],
    base: Color,
    font: rune::tok::TextStyle,
    on_accent: bool,
) -> El {
    let t = s.tokens();
    let mut combined = String::new();
    let mut spans: Vec<Span> = Vec::new();
    for inline in inlines {
        match inline {
            RichInline::Text(value) => combined.push_str(value),
            RichInline::Bold(value) => {
                let start = combined.len();
                combined.push_str(value);
                spans.push(Span::new(start, combined.len()).bold());
            }
            RichInline::Italic(value) => {
                let start = combined.len();
                combined.push_str(value);
                spans.push(Span::new(start, combined.len()).italic());
            }
            RichInline::Code(value) => {
                let start = combined.len();
                combined.push_str(value);
                let mut span = Span::new(start, combined.len()).mono();
                span = if on_accent {
                    span.color(base)
                } else {
                    span.bg(t.surface_2, 2.0).color(t.accent_text)
                };
                spans.push(span);
            }
            RichInline::Link { label, href: _ } => {
                let start = combined.len();
                combined.push_str(label);
                spans.push(
                    Span::new(start, combined.len())
                        .color(if on_accent { base } else { t.accent_text })
                        .underline(if on_accent { base } else { t.accent_text }),
                );
            }
            RichInline::Mention(name) => {
                let start = combined.len();
                combined.push('@');
                combined.push_str(name);
                let span = Span::new(start, combined.len()).bold().color(if on_accent {
                    base
                } else {
                    t.accent_text
                });
                spans.push(span);
            }
            RichInline::Break => combined.push('\n'),
        }
    }
    let el = if spans.is_empty() {
        text(combined)
    } else {
        rune::rich(combined, spans)
    };
    el.font(font).color(base).wrap_anywhere()
}
