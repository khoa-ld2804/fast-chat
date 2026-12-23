use rune::Color;

use super::palette::Palette;

/// Resolved semantic tokens for one palette + light/dark mode.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ChatTokens {
    pub dark: bool,
    /// True for the Notebook paper theme (Caveat/Patrick Hand faces, dotted paper).
    pub handdrawn: bool,

    pub surface_0: Color,
    pub surface_1: Color,
    pub surface_2: Color,
    pub surface_3: Color,
    pub surface_inset: Color,
    pub border_subtle: Color,
    pub border_strong: Color,
    pub text_primary: Color,
    pub text_secondary: Color,
    pub text_tertiary: Color,
    pub text_on_accent: Color,
    pub accent: Color,
    pub accent_hover: Color,
    pub accent_soft: Color,
    pub accent_border: Color,
    pub accent_text: Color,
    pub accent_2: Color,
    pub success: Color,
    pub success_soft: Color,
    pub warning: Color,
    pub warning_soft: Color,
    pub danger: Color,
    pub danger_soft: Color,
    pub bubble_mine_bg: Color,
    pub bubble_mine_fg: Color,
    pub bubble_other_bg: Color,
    pub bubble_other_fg: Color,
    pub focus_ring: Color,
}
impl Default for ChatTokens {
    /// Native default appearance: Notebook light (warm sketchbook paper).
    fn default() -> Self {
        Self::for_appearance(Palette::default(), false)
    }
}
