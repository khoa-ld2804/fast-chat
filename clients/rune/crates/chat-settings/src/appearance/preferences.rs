//! Local design preferences model and default values.

use serde::{Deserialize, Serialize};

use super::bounds::{FONT_SIZE_MESSAGE, FONT_SIZE_UI, TEXT_DENSITY};
use super::options::{BubbleStyleId, MessageLayoutId, RadiusId, SendModeId};
use crate::i18n::LanguageId;
use crate::theme::{PaletteId, ThemeMode};

/// Local design settings (web `DesignSettings` + resolved palette/mode).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppearancePreferences {
    #[serde(default)]
    pub palette: PaletteId,
    #[serde(default)]
    pub theme_mode: ThemeMode,
    #[serde(default)]
    pub radius: RadiusId,
    #[serde(default = "default_text_density")]
    pub text_density: u32,
    #[serde(default)]
    pub message_layout: MessageLayoutId,
    #[serde(default)]
    pub bubble_style_mine: BubbleStyleId,
    #[serde(default)]
    pub bubble_style_other: BubbleStyleId,
    #[serde(default = "default_font_size_message")]
    pub font_size_message: f32,
    #[serde(default = "default_font_size_ui")]
    pub font_size_ui: f32,
    #[serde(default)]
    pub language: LanguageId,
    #[serde(default)]
    pub send_mode: SendModeId,
    #[serde(default)]
    pub reduce_motion: bool,
    #[serde(default = "default_true")]
    pub show_timestamps: bool,
}

fn default_text_density() -> u32 {
    TEXT_DENSITY.default
}
fn default_font_size_message() -> f32 {
    FONT_SIZE_MESSAGE.default
}

fn default_font_size_ui() -> f32 {
    FONT_SIZE_UI.default
}
fn default_true() -> bool {
    true
}

impl Default for AppearancePreferences {
    fn default() -> Self {
        Self {
            palette: PaletteId::Notebook,
            theme_mode: ThemeMode::Light,
            radius: RadiusId::Soft,
            text_density: TEXT_DENSITY.default,
            message_layout: MessageLayoutId::Bubbles,
            bubble_style_mine: BubbleStyleId::Solid,
            bubble_style_other: BubbleStyleId::Solid,
            font_size_message: FONT_SIZE_MESSAGE.default,
            font_size_ui: FONT_SIZE_UI.default,
            language: LanguageId::En,
            send_mode: SendModeId::Enter,
            reduce_motion: false,
            show_timestamps: true,
        }
    }
}
