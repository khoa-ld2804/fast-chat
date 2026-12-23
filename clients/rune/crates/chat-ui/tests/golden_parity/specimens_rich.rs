//! Golden specimens: docs tree, theme swatches, rich content, tooltip, brand.

use chat_ui::icons;
use chat_ui::kit::*;
use chat_ui::theme::Palette;
use rune::{El, col, el, row, text};

use super::state::{GoldenState, media_pixels};

pub(super) fn body(id: &str, st: &GoldenState) -> Option<El> {
    let s = &st.style;
    let t = s.tokens();
    let body = match id {
        "DocTreeRow" => col()
            .w_full()
            .min_w(0.0)
            .gap(2.0)
            .child(
                row().px(10.0).pb(4.0).child(
                    text("FOUNDATIONS".to_string())
                        .font(s.mono(9.5, 600.0))
                        .color(t.text_tertiary),
                ),
            )
            .child(
                DocTreeRow::new("Launch brief")
                    .variant(DocTreeVariant::Active)
                    .glyph(icons::FILE_TEXT)
                    .build(s),
            )
            .child(
                DocTreeRow::new("Design principles")
                    .variant(DocTreeVariant::Inactive)
                    .glyph(icons::FILE_TEXT)
                    .build(s),
            )
            .child(
                DocTreeRow::new("Thread hints")
                    .variant(DocTreeVariant::Nested)
                    .depth(1)
                    .build(s),
            )
            .child(
                DocTreeRow::new("Message RPC v1")
                    .variant(DocTreeVariant::Proto)
                    .depth(1)
                    .glyph(icons::CODE)
                    .build(s),
            ),
        "ThemeSwatchTile" => {
            let mut c = col().w_full().min_w(0.0).gap(6.0);
            for palette in Palette::ALL {
                c = c.child(
                    ThemeSwatchTile::new(palette)
                        .selected(palette == Palette::Notebook)
                        .build(s),
                );
            }
            c.child(ThemeSwatchTile::new(Palette::Notebook).dark(true).build(s))
                .child(
                    ThemeSwatchTile::new(Palette::Mono)
                        .dark(true)
                        .selected(true)
                        .build(s),
                )
        }
        "RichContent" => {
            let mut blocks = vec![
                RichBlock::heading(2, vec![RichInline::text("Launch brief")]),
                RichBlock::paragraph(vec![
                    RichInline::text("Ship "),
                    RichInline::bold("bold"),
                    RichInline::text(", "),
                    RichInline::italic("italic"),
                    RichInline::text(", "),
                    RichInline::code("cargo test"),
                    RichInline::text(" — read "),
                    RichInline::link("the guide", "https://example.com"),
                    RichInline::text(" and ask "),
                    RichInline::mention("maya"),
                    RichInline::text("."),
                ]),
                RichBlock::code("rust", "fn main() {\n    println!(\"hi\");\n}"),
                RichBlock::quote(vec![
                    RichBlock::paragraph(vec![RichInline::text(
                        "Keep tags predictable across channels.",
                    )]),
                    RichBlock::paragraph(vec![RichInline::bold("At most two words.")]),
                ]),
                RichBlock::list(
                    false,
                    1,
                    vec![
                        vec![RichInline::text("Token-only colors")],
                        vec![RichInline::text("Hand-cut Notebook radii")],
                    ],
                ),
                RichBlock::list(
                    true,
                    1,
                    vec![
                        vec![RichInline::text("Parse the request")],
                        vec![RichInline::text("Render the block")],
                    ],
                ),
                RichBlock::attachment(
                    "launch-brief.md",
                    "12 KB · Markdown",
                    AttachmentStatus::Ready,
                ),
                RichBlock::image(
                    "Notebook swatch study",
                    Some("Inline media · 4:1"),
                    media_pixels(t),
                    84.0,
                ),
                RichBlock::Rule,
            ];
            let own = RichContent::new(vec![RichBlock::paragraph(vec![
                RichInline::text("Own bubble: "),
                RichInline::bold("light on accent"),
                RichInline::text(" with "),
                RichInline::code("inline code"),
                RichInline::text("."),
            ])])
            .on_accent(true)
            .build(s);
            // Keep `blocks` mutable to exercise the same builder path as production.
            blocks.push(RichBlock::Rule);
            blocks.pop();
            col()
                .w_full()
                .min_w(0.0)
                .gap(10.0)
                .child(RichContent::new(blocks).build(s))
                .child(
                    row()
                        .w_full()
                        .min_w(0.0)
                        .padding(10.0)
                        .fill(t.bubble_mine_bg)
                        .radius(10.0)
                        .child(el().grow(1.0).min_w(0.0).child(own)),
                )
        }
        "Tooltip" => {
            let tip_anchor_label =
                button(s, "Copy link", ButtonVariant::Subtle).key("gp-tip-anchor-label");
            let tip_anchor_panel =
                button(s, "Formatting help", ButtonVariant::Ghost).key("gp-tip-anchor-panel");
            col()
                .w_full()
                .min_w(0.0)
                .h(150.0)
                .center()
                .gap(8.0)
                .child(
                    row()
                        .gap(8.0)
                        .flex_wrap()
                        .child(tip_anchor_label)
                        .child(tip_anchor_panel),
                )
                .child(
                    Tooltip::label("Copy link")
                        .side(TooltipSide::Top)
                        .delay_ms(180)
                        .shortcut("⌘C")
                        .build(s, "gp-tip-anchor-label"),
                )
                .child(
                    Tooltip::panel(
                        "Thread replies",
                        "Posts in this forum are visible to every workspace member.",
                    )
                    .side(TooltipSide::Bottom)
                    .delay_ms(220)
                    .shortcut("?")
                    .build(s, "gp-tip-anchor-panel"),
                )
        }
        "GradientMark" => col()
            .w_full()
            .gap(8.0)
            .child(
                row()
                    .items_center()
                    .gap(8.0)
                    .child(gradient_mark(s, false))
                    .child(meta_text(s, "inline pixel mark")),
            )
            .child(
                row()
                    .w_full()
                    .min_w(0.0)
                    .padding(10.0)
                    .gap(8.0)
                    .items_center()
                    .fill(t.surface_0)
                    .border(1.0, t.border_subtle)
                    .radius(10.0)
                    .child(gradient_mark(s, true))
                    .child(
                        text("Brand · hairline rule".to_string())
                            .font(s.ui(11.5, 500.0))
                            .color(t.text_secondary)
                            .truncate(),
                    ),
            ),
        _ => return None,
    };
    Some(body)
}
