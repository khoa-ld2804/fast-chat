//! Shared golden specimen state, input helper, and synthetic media pixels.

use chat_ui::kit::*;
use chat_ui::theme::{ChatTokens, Palette, ThemeMode};
use rune::{El, TextEdit, text_input};

use super::catalog::SheetKind;

pub(super) struct GoldenState {
    pub(super) style: Style,
    pub(super) palette: Palette,
    pub(super) dark: bool,
    pub(super) kind: SheetKind,
    pub(super) name: TextEdit,
    pub(super) focus: TextEdit,
    pub(super) error: TextEdit,
    pub(super) disabled: TextEdit,
    pub(super) composer: TextEdit,
}

impl GoldenState {
    pub(super) fn new(palette: Palette, dark: bool, compact: bool, kind: SheetKind) -> Self {
        let tokens = ChatTokens::resolve(
            palette,
            if dark {
                ThemeMode::Dark
            } else {
                ThemeMode::Light
            },
            false,
        );
        Self {
            style: Style::new(tokens).compact(compact),
            palette,
            dark,
            kind,
            name: TextEdit::new("Mina Park"),
            focus: TextEdit::new("Design system, critique, and interface craft"),
            error: TextEdit::new("design team"),
            disabled: TextEdit::new("Locked by workspace policy"),
            composer: TextEdit::new(""),
        }
    }
}

/* --------------------------------- helpers -------------------------------- */

pub(super) fn input_control(
    st: &GoldenState,
    edit: &TextEdit,
    key: &'static str,
    label: &str,
    placeholder: &str,
) -> El {
    let s = &st.style;
    text_input(edit, s.ui(13.5, 400.0))
        .key(key)
        .label(label.to_string())
        .placeholder(placeholder.to_string(), s.text_tertiary)
        .color(s.text_primary)
        .w_full()
        .min_w(0.0)
        .padding(4.0)
}

pub(super) fn media_pixels(t: ChatTokens) -> rune::Pixels {
    let media_w = 32u32;
    let media_h = 10u32;
    let mut rgba = Vec::with_capacity((media_w * media_h * 4) as usize);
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
            rgba.extend_from_slice(&[
                (c.r.clamp(0.0, 1.0) * 255.0) as u8,
                (c.g.clamp(0.0, 1.0) * 255.0) as u8,
                (c.b.clamp(0.0, 1.0) * 255.0) as u8,
                255,
            ]);
        }
    }
    rune::Pixels::from_rgba(media_w, media_h, rgba)
}

/* --------------------------- component specimens -------------------------- */
