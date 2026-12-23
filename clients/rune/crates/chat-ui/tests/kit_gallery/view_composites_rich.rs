//! 07b · docs, swatches, rich content, tooltip & brand composite specimens.

use chat_ui::icons;
use chat_ui::kit::*;
use chat_ui::theme::Palette;
use rune::{El, col, el, row, text};

pub(super) fn cells(s: &Style) -> (El, El, El, El, El) {
    let t = s.tokens();

    let docs_col = col()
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
                .build(&s),
        )
        .child(
            DocTreeRow::new("Design principles")
                .variant(DocTreeVariant::Inactive)
                .glyph(icons::FILE_TEXT)
                .build(&s),
        )
        .child(
            DocTreeRow::new("Thread hints")
                .variant(DocTreeVariant::Nested)
                .depth(1)
                .build(&s),
        )
        .child(
            DocTreeRow::new("Message RPC v1")
                .variant(DocTreeVariant::Proto)
                .depth(1)
                .glyph(icons::CODE)
                .build(&s),
        );

    let mut swatches_col = col().w_full().min_w(0.0).gap(6.0);
    for palette in Palette::ALL {
        swatches_col = swatches_col.child(
            ThemeSwatchTile::new(palette)
                .selected(palette == Palette::Notebook)
                .build(&s),
        );
    }
    swatches_col = swatches_col
        .child(ThemeSwatchTile::new(Palette::Notebook).dark(true).build(&s))
        .child(
            ThemeSwatchTile::new(Palette::Mono)
                .dark(true)
                .selected(true)
                .build(&s),
        );

    let media_w = 32u32;
    let media_h = 10u32;
    let mut media_rgba = Vec::with_capacity((media_w * media_h * 4) as usize);
    for y in 0..media_h {
        for x in 0..media_w {
            let c = if x < 12 {
                t.accent
            } else if x < 22 {
                t.accent_2
            } else if (x + y) / 3 % 2 == 0 {
                t.surface_2
            } else {
                t.surface_1
            };
            media_rgba.extend_from_slice(&[
                (c.r.clamp(0.0, 1.0) * 255.0) as u8,
                (c.g.clamp(0.0, 1.0) * 255.0) as u8,
                (c.b.clamp(0.0, 1.0) * 255.0) as u8,
                255,
            ]);
        }
    }
    let media_pixels = rune::Pixels::from_rgba(media_w, media_h, media_rgba);
    let rich_blocks = vec![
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
            media_pixels,
            84.0,
        ),
        RichBlock::Rule,
    ];
    let rich_col = col()
        .w_full()
        .min_w(0.0)
        .gap(10.0)
        .child(RichContent::new(rich_blocks.clone()).build(&s))
        .child(
            row()
                .w_full()
                .min_w(0.0)
                .padding(10.0)
                .fill(t.bubble_mine_bg)
                .child(
                    el().grow(1.0).min_w(0.0).child(
                        RichContent::new(vec![RichBlock::paragraph(vec![
                            RichInline::text("Own bubble: "),
                            RichInline::bold("light on accent"),
                            RichInline::text(" with "),
                            RichInline::code("inline code"),
                            RichInline::text("."),
                        ])])
                        .on_accent(true)
                        .build(&s),
                    ),
                )
                .radius(12.0),
        );

    let tip_anchor_label = button(&s, "Copy link", ButtonVariant::Subtle).key("g-tip-anchor-label");
    let tip_anchor_panel =
        button(&s, "Formatting help", ButtonVariant::Ghost).key("g-tip-anchor-panel");
    let tip_cell = col()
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
                .build(&s, "g-tip-anchor-label"),
        )
        .child(
            Tooltip::panel(
                "Thread replies",
                "Posts in this forum are visible to every workspace member.",
            )
            .side(TooltipSide::Bottom)
            .delay_ms(220)
            .shortcut("?")
            .build(&s, "g-tip-anchor-panel"),
        );

    let grad_cell = col()
        .w_full()
        .min_w(0.0)
        .gap(8.0)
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
                .child(gradient_mark(&s, false))
                .child(
                    text("Fast Chat".to_string())
                        .font(s.display(16.0, 700.0))
                        .color(t.text_primary)
                        .truncate(),
                ),
        )
        .child(
            row()
                .w_full()
                .min_w(0.0)
                .padding(10.0)
                .gap(8.0)
                .items_center()
                .fill(t.surface_1)
                .border(1.0, t.border_subtle)
                .radius(10.0)
                .child(gradient_mark(&s, true))
                .child(
                    text("Brand · hairline rule".to_string())
                        .font(s.ui(11.5, 500.0))
                        .color(t.text_secondary)
                        .truncate(),
                ),
        );

    (docs_col, swatches_col, rich_col, tip_cell, grad_cell)
}
