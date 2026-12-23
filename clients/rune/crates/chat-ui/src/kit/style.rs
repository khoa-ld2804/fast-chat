//! Shared style context resolved once from [`ChatTokens`].
//!
//! Every kit component takes a [`Style`] instead of raw colors or radii, so
//! palette switching and light/dark resolve in one place. All palettes,
//! including Notebook, use the same web token geometry:
//!
//! - uniform radii from [`scale`] (3 / 5 / 7 / 10 / 14 px) plus full pills for
//!   buttons, badges and chips;
//! - 1 px solid token borders; dashed outlines only for tombstones/empty states;
//! - offset ink shadows and dotted paper remain Notebook-only surface texture.
//!
//! No palette literals live here; tints are derived from semantic tokens.

use std::ops::Deref;

use rune::{Color, El};

use crate::theme::{ChatTokens, scale};

/// Resolved component style context. `Copy`, cheap to pass by value.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Style {
    tokens: ChatTokens,
    compact: bool,
}

impl Style {
    /// Resolve a desktop style from semantic tokens.
    pub const fn new(tokens: ChatTokens) -> Self {
        Self {
            tokens,
            compact: false,
        }
    }

    /// Resolve from a token borrow.
    pub const fn from_tokens(tokens: &ChatTokens) -> Self {
        Self {
            tokens: *tokens,
            compact: false,
        }
    }

    /// Switch the layout density (compact is used by mobile single-pane UI).
    pub const fn compact(mut self, compact: bool) -> Self {
        self.compact = compact;
        self
    }

    pub const fn is_compact(self) -> bool {
        self.compact
    }

    pub const fn tokens(self) -> ChatTokens {
        self.tokens
    }

    pub const fn is_handdrawn(self) -> bool {
        self.tokens.handdrawn
    }

    /// Uniform token corners for every palette, including Notebook.
    ///
    /// The web Design Lab (and FigCraft component library rebuilt from it) uses
    /// the standard radius tokens everywhere: 3 / 5 / 7 / 10 / 14 px, with pills
    /// only for round shapes. Order: top-left, top-right, bottom-right,
    /// bottom-left, matching Rune's `El::corners`.
    pub fn corners(self, radius: Radius) -> [f32; 4] {
        match radius {
            Radius::None => [0.0; 4],
            Radius::Sm => [scale::RADIUS_SM; 4],
            Radius::Md => [scale::RADIUS_MD; 4],
            Radius::Lg => [scale::RADIUS_LG; 4],
            Radius::Xl => [scale::RADIUS_XL; 4],
            Radius::Xl2 => [scale::RADIUS_2XL; 4],
            Radius::Feature => [14.0; 4],
        }
    }

    /// Largest corner radius of a token, useful for clipping / previews.
    pub fn radius_value(self, radius: Radius) -> f32 {
        self.corners(radius).into_iter().fold(0.0_f32, f32::max)
    }

    /// Apply a radius token to a surface.
    pub fn radius(self, e: El, radius: Radius) -> El {
        match radius {
            Radius::None => e,
            _ => e.corners(self.corners(radius)),
        }
    }

    /// Apply a circular / pill radius (true circles and status pills stay round).
    pub fn pill(self, e: El, height: f32) -> El {
        e.radius(height / 2.0)
    }

    /// Apply a border treatment. Standard surfaces use solid 1 px token borders;
    /// only explicitly dashed surfaces (deleted-message tombstones and the
    /// empty-state frame) draw a dashed outline.
    pub fn border(self, e: El, kind: BorderKind) -> El {
        let t = &self.tokens;
        match kind {
            BorderKind::None => e,
            BorderKind::Subtle => e.border(1.0, t.border_subtle),
            BorderKind::Strong => e.border(1.0, t.border_strong),
            BorderKind::Accent => e.border(1.0, t.accent_border),
            BorderKind::Danger => e.border(1.0, t.danger),
            BorderKind::Dashed => e.border(1.0, t.border_subtle).border_dash(5.0, 4.0),
        }
    }

    /// Mark a card-like surface with the sketch ink offset on Notebook paper.
    pub fn lift(self, e: El, lift: f32) -> El {
        self.tokens.ink_shadow(e, lift)
    }

    /// Soft accent focus treatment used on focused fields and selected items.
    pub fn focus(self, e: El) -> El {
        e.border(1.5, self.tokens.accent_border)
    }

    /// Fill for hovered quiet controls.
    pub fn hover_fill(self) -> Color {
        self.tokens.surface_2
    }

    /// Tinted, borderless secondary fills used by neutral callouts.
    pub fn inset_fill(self) -> Color {
        self.tokens.surface_inset
    }

    /// Resolve tone colors from semantic tokens only.
    pub fn tone(self, tone: Tone) -> TonePalette {
        let t = &self.tokens;
        match tone {
            Tone::Neutral => TonePalette {
                bg: t.surface_2,
                fg: t.text_secondary,
                border: t.border_subtle,
                solid: t.surface_3,
                on_solid: t.text_primary,
            },
            Tone::Accent => TonePalette {
                bg: t.accent_soft,
                fg: t.accent_text,
                border: t.accent_border,
                solid: t.accent,
                on_solid: t.text_on_accent,
            },
            Tone::Success => TonePalette {
                bg: t.success_soft,
                fg: t.success,
                border: t.success.mix(t.surface_1, 0.45),
                solid: t.success,
                on_solid: t.surface_0,
            },
            Tone::Warning => TonePalette {
                bg: t.warning_soft,
                fg: t.warning,
                border: t.warning.mix(t.surface_1, 0.45),
                solid: t.warning,
                on_solid: t.surface_0,
            },
            Tone::Danger => TonePalette {
                bg: t.danger_soft,
                fg: t.danger,
                border: t.danger.mix(t.surface_1, 0.25),
                solid: t.danger,
                on_solid: t.text_on_accent,
            },
        }
    }
}

impl Deref for Style {
    type Target = ChatTokens;

    fn deref(&self) -> &Self::Target {
        &self.tokens
    }
}

impl From<&ChatTokens> for Style {
    fn from(tokens: &ChatTokens) -> Self {
        Self::from_tokens(tokens)
    }
}

impl From<ChatTokens> for Style {
    fn from(tokens: ChatTokens) -> Self {
        Self::new(tokens)
    }
}

/// Corner radius roles mirroring the web/Penpot token scale.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Radius {
    None,
    Sm,
    Md,
    Lg,
    Xl,
    Xl2,
    /// 14 px feature / panel / preview radius used by cards, attachments
    /// and empty-state panels.
    Feature,
}

/// Border roles. `Dashed` becomes a sketchy pencil dash only on Notebook.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum BorderKind {
    None,
    Subtle,
    Strong,
    Accent,
    Danger,
    Dashed,
}

/// Semantic status/accent tones shared by badges, chips, callouts and toasts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Tone {
    Neutral,
    Accent,
    Success,
    Warning,
    Danger,
}

impl Tone {
    pub const ALL: [Tone; 5] = [
        Tone::Neutral,
        Tone::Accent,
        Tone::Success,
        Tone::Warning,
        Tone::Danger,
    ];

    pub const fn id(self) -> &'static str {
        match self {
            Tone::Neutral => "neutral",
            Tone::Accent => "accent",
            Tone::Success => "success",
            Tone::Warning => "warning",
            Tone::Danger => "danger",
        }
    }
}

/// Resolved colors for one [`Tone`].
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TonePalette {
    pub bg: Color,
    pub fg: Color,
    pub border: Color,
    pub solid: Color,
    pub on_solid: Color,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::theme::{Palette, ThemeMode};

    #[test]
    fn notebook_radii_follow_web_token_scale() {
        let t = ChatTokens::resolve(Palette::Notebook, ThemeMode::Light, false);
        let s = Style::new(t);
        assert_eq!(s.corners(Radius::Sm), [scale::RADIUS_SM; 4]);
        assert_eq!(s.corners(Radius::Md), [scale::RADIUS_MD; 4]);
        assert_eq!(s.corners(Radius::Lg), [scale::RADIUS_LG; 4]);
        assert_eq!(s.corners(Radius::Xl), [scale::RADIUS_XL; 4]);
        assert_eq!(s.corners(Radius::Xl2), [scale::RADIUS_2XL; 4]);
        assert_eq!(s.corners(Radius::Feature), [14.0; 4]);
        let flat = Style::new(ChatTokens::resolve(
            Palette::Discord,
            ThemeMode::Light,
            false,
        ));
        assert_eq!(flat.corners(Radius::Md), [scale::RADIUS_MD; 4]);
        for palette in Palette::ALL {
            for dark in [false, true] {
                let style = Style::new(ChatTokens::for_appearance(palette, dark));
                assert_eq!(style.corners(Radius::Xl2), [scale::RADIUS_2XL; 4]);
            }
        }
    }

    #[test]
    fn tones_resolve_from_tokens_for_every_palette() {
        for palette in Palette::ALL {
            for dark in [false, true] {
                let t = ChatTokens::for_appearance(palette, dark);
                let s = Style::new(t);
                for tone in Tone::ALL {
                    let p = s.tone(tone);
                    assert!(p.bg.a > 0.0 && p.fg.a > 0.0, "{} {tone:?}", palette.id());
                }
            }
        }
    }
}
