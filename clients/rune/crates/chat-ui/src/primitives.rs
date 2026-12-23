//! Reusable Rune primitives built strictly from Chat semantic tokens.
//!
//! Feature agents compose these instead of hand-rolling colors/radii so
//! palettes (Discord/Slack/Linear/Mono/Notebook) and light/dark stay coherent.

use rune::{Color, El, Icon, col, el, row, text};

use crate::icons::glyph;
use crate::theme::{ChatTokens, scale};

fn transparent() -> Color {
    Color {
        r: 0.0,
        g: 0.0,
        b: 0.0,
        a: 0.0,
    }
}

/// Primary/secondary/ghost button. Attach `.key(...)` / `.on_press(...)` at
/// the call site.
pub fn button(t: &ChatTokens, label: impl Into<String>, kind: ButtonKind) -> El {
    let label = label.into();
    let (bg, fg, hover) = match kind {
        ButtonKind::Primary => (t.accent, t.text_on_accent, t.accent_hover),
        ButtonKind::Secondary => (t.surface_2, t.text_primary, t.surface_3),
        ButtonKind::Ghost => (transparent(), t.text_secondary, t.surface_2),
    };
    let mut b = row()
        .role("button")
        .label(label.clone())
        .h(32.0)
        .px(12.0)
        .radius(scale::RADIUS_MD)
        .center()
        .fill(bg)
        .hover(hover)
        .child(text(label).font(t.label()).color(fg));
    if matches!(kind, ButtonKind::Ghost) {
        b = b.border(1.0, t.border_subtle);
    }
    b
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ButtonKind {
    Primary,
    Secondary,
    Ghost,
}

/// Square quiet icon button for headers, toolbars and rails.
pub fn icon_button(t: &ChatTokens, glyph_icon: &'static Icon, size: f32) -> El {
    el().role("button")
        .size(size, size)
        .radius(scale::RADIUS_MD)
        .center()
        .hover(t.surface_2)
        .child(glyph(glyph_icon, size * 0.5, t.text_secondary))
}

/// Destructive/danger button variant.
pub fn danger_button(t: &ChatTokens, label: impl Into<String>) -> El {
    let label = label.into();
    row()
        .role("button")
        .label(label.clone())
        .h(32.0)
        .px(12.0)
        .radius(scale::RADIUS_MD)
        .center()
        .fill(t.danger_soft)
        .border(1.0, t.danger)
        .child(text(label).font(t.label()).color(t.danger))
}

/// Small status/channel badge (tight radius, sentence-case label).
pub fn badge(t: &ChatTokens, label: impl Into<String>, accent: bool) -> El {
    let label = label.into();
    let (bg, fg) = if accent {
        (t.accent_soft, t.accent_text)
    } else {
        (t.surface_2, t.text_secondary)
    };
    row()
        .h(19.0)
        .px(6.0)
        .radius(scale::RADIUS_SM)
        .center()
        .fill(bg)
        .child(text(label).font(t.section()).color(fg))
}

/// Circular initial avatar (40/32/24 from the design metrics).
pub fn avatar(t: &ChatTokens, initials: impl Into<String>, size: f32) -> El {
    let initials = initials.into();
    let font = t.display(size * 0.36, 700.0);
    el().size(size, size)
        .radius(size / 2.0)
        .fill(t.surface_3)
        .border(1.0, t.border_subtle)
        .center()
        .child(text(initials).font(font).color(t.text_primary))
}

/// Rounded workspace avatar tile (rail / masthead).
pub fn workspace_tile(t: &ChatTokens, initials: impl Into<String>, active: bool, size: f32) -> El {
    let (bg, fg, border) = if active {
        (t.accent, t.text_on_accent, t.accent_border)
    } else {
        (t.surface_2, t.text_secondary, t.border_subtle)
    };
    el().size(size, size)
        .radius(10.0)
        .fill(bg)
        .border(1.0, border)
        .center()
        .child(text(initials.into()).font(t.display(15.0, 700.0)).color(fg))
}

/// Heading + supporting copy used by empty screens.
pub fn empty_state(t: &ChatTokens, title: &str, detail: &str) -> El {
    col()
        .w_full()
        .h_full()
        .center()
        .gap(scale::SPACE_2)
        .padding(scale::SPACE_6)
        .child(
            text(title.to_owned())
                .font(t.card_title())
                .color(t.text_primary),
        )
        .child(
            text(detail.to_owned())
                .font(t.body())
                .color(t.text_secondary),
        )
}

/// Secondary supporting text.
pub fn caption(t: &ChatTokens, text_value: impl Into<String>) -> El {
    text(text_value.into())
        .font(t.body())
        .color(t.text_secondary)
}

/// Platform-native keycap label: `⌘K` stays on Apple platforms (system
/// font supplies ⌘); elsewhere `Ctrl K`, `Shift E`, ... use ASCII glyphs from
/// the bundled fonts instead of triggering system-font fallback discovery.
pub fn platform_keycap(label: impl Into<String>) -> String {
    let raw = label.into();
    #[cfg(target_vendor = "apple")]
    {
        raw
    }
    #[cfg(not(target_vendor = "apple"))]
    {
        raw.replace('⌘', "Ctrl ")
            .replace('⌥', "Alt ")
            .replace('⇧', "Shift ")
            .replace('⌃', "Ctrl ")
            .trim()
            .to_owned()
    }
}

/// Inline keycap label (`⌘K`, `Esc`).
pub fn kbd(t: &ChatTokens, label: impl Into<String>) -> El {
    row()
        .h(17.0)
        .px(5.0)
        .radius(4.0)
        .fill(t.surface_2)
        .border(1.0, t.border_subtle)
        .center()
        .child(
            text(platform_keycap(label))
                .font(t.mono_label())
                .color(t.text_tertiary),
        )
}
