//! Appearance and brand primitives: palette swatch tiles and the gradient mark.
//!
//! Mirrors `clients/web/src/components/settings/controls/ThemeSection.tsx`
//! (swatch tiles) and `clients/web/src/components/ui/GradientMark.tsx`
//! (signature accent → accent-2 pixel mark).

use rune::{El, el, icon, row, text};

use super::style::{BorderKind, Radius, Style};
use crate::icons;
use crate::theme::{ChatTokens, Palette, scale};

/* ----------------------------- theme swatch tile -------------------------- */

/// Palette preview tile used by Settings → Appearance.
///
/// Shows the palette's background/surface/accent/text swatches for the chosen
/// light/dark preview, the palette name, and a selected check indicator.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ThemeSwatchTile {
    palette: Palette,
    dark: bool,
    selected: bool,
}

impl ThemeSwatchTile {
    pub const fn new(palette: Palette) -> Self {
        Self {
            palette,
            dark: false,
            selected: false,
        }
    }

    /// Preview the palette's dark variant instead of light.
    pub const fn dark(mut self, dark: bool) -> Self {
        self.dark = dark;
        self
    }

    pub const fn selected(mut self, selected: bool) -> Self {
        self.selected = selected;
        self
    }

    pub fn build(self, s: &Style) -> El {
        let t = s.tokens();
        let preview = ChatTokens::for_appearance(self.palette, self.dark);
        let swatch = row()
            .w(34.0)
            .h(24.0)
            .clip_corners(s.corners(Radius::Sm))
            .border(1.0, preview.border_subtle)
            .child(el().h_full().grow(1.0).fill(preview.surface_0))
            .child(el().h_full().grow(1.0).fill(preview.surface_1))
            .child(el().h_full().grow(1.0).fill(preview.accent))
            .child(el().h_full().grow(1.0).fill(preview.text_primary));
        let swatch = s.radius(swatch, Radius::Sm);

        let mut tile = row()
            .role("button")
            .w_full()
            .min_w(0.0)
            .gap(8.0)
            .items_center()
            .padding(6.0)
            .fill(if self.selected {
                t.accent_soft
            } else {
                t.surface_0
            })
            .hover(if self.selected {
                t.accent_soft
            } else {
                t.surface_2
            })
            .child(swatch)
            .child(
                text(self.palette.label().to_string())
                    .font(s.ui(12.0, 600.0))
                    .color(t.text_primary)
                    .grow(1.0)
                    .min_w(0.0)
                    .truncate(),
            );
        if self.selected {
            tile = tile.child(icon(icons::CHECK, 11.0).color(t.accent_text));
        }
        let tile = s.radius(tile, Radius::Md);
        s.border(
            tile,
            if self.selected {
                BorderKind::Accent
            } else {
                BorderKind::Subtle
            },
        )
    }
}

/// Convenience constructor for a palette swatch tile.
pub fn theme_swatch_tile(s: &Style, palette: Palette, dark: bool, selected: bool) -> El {
    ThemeSwatchTile::new(palette)
        .dark(dark)
        .selected(selected)
        .build(s)
}

/* ------------------------------- gradient mark ---------------------------- */

/// Signature brand mark: a 10 px accent → accent-2 pixel, optionally followed
/// by the 20 px hairline rule. Draws through Rune's linear-gradient path
/// (uber shaders), never a raw palette literal.
pub fn gradient_mark(s: &Style, rule: bool) -> El {
    let t = s.tokens();
    let pixel = el()
        .size(10.0, 10.0)
        .radius(scale::RADIUS_SM)
        .linear_gradient(
            3.0 * std::f32::consts::FRAC_PI_4,
            vec![(0.0, t.accent), (1.0, t.accent_2)],
        );
    let mut mark = row()
        .role("presentation")
        .items_center()
        .gap(6.0)
        .child(pixel);
    if rule {
        mark = mark.child(el().w(20.0).h(1.0).fill(t.border_strong));
    }
    mark
}

/// Brand mark shorthand with the default hairline rule.
pub fn gradient_mark_with_rule(s: &Style) -> El {
    gradient_mark(s, true)
}
