//! Golden sheet view: header, specimen grid, and swatch strip.

use chat_ui::kit::*;
use chat_ui::theme::scale;
use rune::{Cx, El, col, row, text};

use super::catalog::{SheetKind, THEME_REPS, all_ids};
use super::sheets_a::{component_card, swatch_strip};
use super::state::GoldenState;

pub(super) fn sheet_view(st: &GoldenState, _cx: &mut Cx<GoldenState>) -> El {
    let s = &st.style;
    let t = s.tokens();
    let compact = s.is_compact();
    let (eyebrow, title, blurb, ids): (String, String, &str, Vec<&'static str>) = match st.kind {
        SheetKind::Family(f) => (
            format!(
                "FAST CHAT · RUNE KIT GOLDEN · {} · {} · {}",
                f.title,
                st.palette.label().to_uppercase(),
                if st.dark { "DARK" } else { "LIGHT" }
            ),
            f.title.to_string(),
            f.blurb,
            f.ids.to_vec(),
        ),
        SheetKind::Full => (
            format!(
                "FAST CHAT · RUNE KIT GOLDEN · FULL CATALOG (51) · {} · {}",
                st.palette.label().to_uppercase(),
                if st.dark { "DARK" } else { "LIGHT" }
            ),
            "Full canonical catalog".to_string(),
            "All 51 canonical components on one surface for cross-theme layout checks.",
            all_ids(),
        ),
        SheetKind::Theme(palette, dark) => (
            format!(
                "FAST CHAT · RUNE KIT GOLDEN · THEME OVERVIEW · {} · {}",
                palette.label().to_uppercase(),
                if dark { "DARK" } else { "LIGHT" }
            ),
            format!("{} · {}", palette.label(), if dark { "Dark" } else { "Light" }),
            "Token swatches plus representative specimens rendered in this theme.",
            THEME_REPS.to_vec(),
        ),
    };
    let header = col()
        .w_full()
        .gap(4.0)
        .child(
            text(eyebrow)
                .font(s.mono(9.5, 600.0))
                .color(t.accent_text)
                .wrap(),
        )
        .child(
            text(title)
                .font(s.display(if compact { 24.0 } else { 30.0 }, 700.0))
                .color(t.text_primary)
                .wrap(),
        )
        .child(
            text(blurb.to_string())
                .font(s.ui(12.5, 400.0))
                .color(t.text_secondary)
                .wrap(),
        )
        .child(
            row()
                .gap(6.0)
                .flex_wrap()
                .child(status_badge(
                    s,
                    format!(
                        "{} · {} · {} components",
                        st.palette.id(),
                        if st.dark { "dark" } else { "light" },
                        ids.len()
                    ),
                    Tone::Accent,
                    true,
                ))
                .child(badge(
                    s,
                    if compact { "Mobile 390 · compact" } else { "Desktop 1600" },
                    Tone::Neutral,
                ))
                .child(badge(s, "Caveat / Patrick Hand / Geist Mono", Tone::Neutral)),
        );

    let cell_w = if compact {
        None
    } else if matches!(st.kind, SheetKind::Theme(..)) {
        Some(485.0)
    } else {
        Some(760.0)
    };
    let mut cards: Vec<El> = Vec::new();
    if matches!(st.kind, SheetKind::Theme(..)) {
        cards.push(
            col()
                .key("gp::theme-swatches")
                .w_full()
                .min_w(0.0)
                .padding(12.0)
                .gap(8.0)
                .fill(t.surface_1)
                .radius(scale::RADIUS_LG)
                .child(
                    text("TOKENS · surface / accent / status / text".to_string())
                        .font(s.mono(9.0, 600.0))
                        .color(t.accent_text),
                )
                .child(swatch_strip(s)),
        );
    }
    for id in &ids {
        cards.push(component_card(st, id, cell_w));
    }
    let grid = if compact {
        col().w_full().gap(12.0).children(cards)
    } else {
        row()
            .w_full()
            .flex_wrap()
            .gap(16.0)
            .items_start()
            .children(cards)
    };
    let inner = col()
        .key("gp-content")
        .w_full()
        .gap(if compact { 12.0 } else { 18.0 })
        .child(header)
        .child(grid);
    let root = col()
        .key("gp-sheet")
        .w_full()
        .fill(t.surface_0)
        .padding(if compact { 16.0 } else { 32.0 })
        .child(inner);
    t.paper(root)
}
