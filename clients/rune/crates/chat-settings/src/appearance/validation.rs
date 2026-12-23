//! Wire normalization, validation and LanguageId serde for appearance.

use chat_core::proto;
use serde::{Deserialize, Serialize};

use super::bounds::{
    FONT_SIZE_MESSAGE, FONT_SIZE_UI, TEXT_DENSITY, WIRE_APPEARANCE_BYTES_MAX,
    WIRE_FONT_SIZE_MESSAGE_MAX, WIRE_FONT_SIZE_MESSAGE_MIN, WIRE_FONT_SIZE_STEP,
    WIRE_FONT_SIZE_UI_MAX, WIRE_FONT_SIZE_UI_MIN, density_id_for, normalize_range,
    normalize_text_density,
};
use super::options::{BubbleStyleId, DensityId, MessageLayoutId, RadiusId, SendModeId};
use super::preferences::AppearancePreferences;
use crate::error::SettingsError;
use crate::i18n::LanguageId;
use crate::theme::{PaletteId, ThemeMode};

impl AppearancePreferences {
    /// Normalize arbitrary JSON/store fields with web-compatible fallbacks.
    pub fn normalize(raw: Option<&serde_json::Value>) -> Self {
        let mut out = Self::default();
        let Some(serde_json::Value::Object(map)) = raw else {
            return out;
        };

        if let Some(value) = map.get("palette").and_then(|v| v.as_str()) {
            if let Some(parsed) = PaletteId::from_id(value) {
                out.palette = parsed;
            }
        }
        if let Some(value) = map
            .get("themeMode")
            .and_then(|v| v.as_str())
            .or_else(|| map.get("theme_mode").and_then(|v| v.as_str()))
        {
            if let Some(parsed) = ThemeMode::from_id(value) {
                out.theme_mode = parsed;
            }
        }
        if let Some(value) = map.get("radius").and_then(|v| v.as_str()) {
            if let Some(parsed) = RadiusId::from_id(value) {
                out.radius = parsed;
            }
        }
        if let Some(value) = map
            .get("messageLayout")
            .and_then(|v| v.as_str())
            .or_else(|| map.get("message_layout").and_then(|v| v.as_str()))
        {
            if let Some(parsed) = MessageLayoutId::from_id(value) {
                // `teams` has no server contract in proto v1; migrate stored
                // legacy selections to the default bubbles layout.
                if parsed != MessageLayoutId::Teams {
                    out.message_layout = parsed;
                }
            }
        }

        let legacy_style = map
            .get("bubbleStyle")
            .or_else(|| map.get("bubble_style"))
            .and_then(|v| v.as_str())
            .and_then(BubbleStyleId::from_id);
        let legacy_mine = map
            .get("bubbleMine")
            .or_else(|| map.get("bubble_mine"))
            .and_then(|v| v.as_bool());

        if let Some(style) = map
            .get("bubbleStyleMine")
            .or_else(|| map.get("bubble_style_mine"))
            .and_then(|v| v.as_str())
            .and_then(BubbleStyleId::from_id)
        {
            out.bubble_style_mine = style;
        } else if let Some(style) = legacy_style {
            out.bubble_style_mine = if style == BubbleStyleId::None || legacy_mine == Some(false) {
                BubbleStyleId::None
            } else {
                style
            };
        } else if legacy_mine == Some(false) {
            out.bubble_style_mine = BubbleStyleId::None;
        }

        if let Some(style) = map
            .get("bubbleStyleOther")
            .or_else(|| map.get("bubble_style_other"))
            .and_then(|v| v.as_str())
            .and_then(BubbleStyleId::from_id)
        {
            out.bubble_style_other = style;
        } else if let Some(style) = legacy_style {
            out.bubble_style_other = style;
        }

        let legacy_density = map
            .get("density")
            .and_then(|v| v.as_str())
            .and_then(|id| match id {
                "compact" => Some(90.0),
                "comfortable" => Some(100.0),
                "roomy" => Some(112.0),
                _ => None,
            });
        let density_value = map
            .get("textDensity")
            .or_else(|| map.get("text_density"))
            .and_then(|v| v.as_f64())
            .or(legacy_density)
            .unwrap_or(TEXT_DENSITY.default as f64);
        out.text_density = normalize_text_density(density_value);

        let message_size = map
            .get("fontSizeMessage")
            .or_else(|| map.get("font_size_message"))
            .and_then(|v| v.as_f64())
            .unwrap_or(FONT_SIZE_MESSAGE.default as f64);
        out.font_size_message = normalize_range(
            message_size,
            FONT_SIZE_MESSAGE.min as f64,
            FONT_SIZE_MESSAGE.max as f64,
            FONT_SIZE_MESSAGE.step as f64,
            FONT_SIZE_MESSAGE.default as f64,
        ) as f32;

        let ui_size = map
            .get("fontSizeUi")
            .or_else(|| map.get("font_size_ui"))
            .and_then(|v| v.as_f64())
            .unwrap_or(FONT_SIZE_UI.default as f64);
        out.font_size_ui = normalize_range(
            ui_size,
            FONT_SIZE_UI.min as f64,
            FONT_SIZE_UI.max as f64,
            FONT_SIZE_UI.step as f64,
            FONT_SIZE_UI.default as f64,
        ) as f32;

        if let Some(value) = map.get("language").and_then(|v| v.as_str()) {
            if let Some(parsed) = LanguageId::from_id(value) {
                out.language = parsed;
            }
        }
        if let Some(value) = map
            .get("sendMode")
            .and_then(|v| v.as_str())
            .or_else(|| map.get("send_mode").and_then(|v| v.as_str()))
        {
            if let Some(parsed) = SendModeId::from_id(value) {
                out.send_mode = parsed;
            }
        }
        if let Some(value) = map
            .get("reduceMotion")
            .or_else(|| map.get("reduce_motion"))
            .and_then(|v| v.as_bool())
        {
            out.reduce_motion = value;
        }
        if let Some(value) = map
            .get("showTimestamps")
            .or_else(|| map.get("show_timestamps"))
            .and_then(|v| v.as_bool())
        {
            out.show_timestamps = value;
        }
        out
    }

    /// Parse stored/local JSON; malformed JSON yields defaults.
    pub fn from_json_lossy(json: Option<&str>) -> Self {
        let Some(json) = json else {
            return Self::default();
        };
        match serde_json::from_str::<serde_json::Value>(json) {
            Ok(value) => Self::normalize(Some(&value)),
            Err(_) => Self::default(),
        }
    }

    /// Current legacy density label derived from text density.
    pub fn density(&self) -> DensityId {
        density_id_for(self.text_density)
    }

    pub fn to_json(&self) -> String {
        serde_json::to_string(self).unwrap_or_else(|_| "{}".into())
    }

    /// Validate against the server's exact docs/10 §3.11 rules.
    ///
    /// Returns `InvalidPreferences { field, limit, .. }` naming the offending
    /// snake_case proto field, matching `ErrorInfo.field` on the wire.
    pub fn validate_wire(&self) -> Result<(), SettingsError> {
        if self.message_layout.wire_id().is_none() {
            return Err(SettingsError::InvalidPreferences {
                field: "message_layout",
                reason: "invalid_preferences",
                limit: None,
            });
        }
        if !(TEXT_DENSITY.min..=TEXT_DENSITY.max).contains(&self.text_density) {
            let limit = if self.text_density > TEXT_DENSITY.max {
                Some(TEXT_DENSITY.max as u64)
            } else {
                Some(TEXT_DENSITY.min as u64)
            };
            return Err(SettingsError::InvalidPreferences {
                field: "text_density",
                reason: "invalid_preferences",
                limit,
            });
        }
        validate_wire_font(
            "font_size_message",
            self.font_size_message as f64,
            WIRE_FONT_SIZE_MESSAGE_MIN,
            WIRE_FONT_SIZE_MESSAGE_MAX,
        )?;
        validate_wire_font(
            "font_size_ui",
            self.font_size_ui as f64,
            WIRE_FONT_SIZE_UI_MIN,
            WIRE_FONT_SIZE_UI_MAX,
        )?;
        // docs/10: compact canonical JSON ≤4096 bytes, shared with the request
        // builder so client preflight matches the server's JSONB payload cap.
        validate_appearance_json_size(&self.canonical_wire_json())?;
        Ok(())
    }

    /// Canonical compact JSON for the wire payload (camelCase, declaration
    /// order matching proto field numbers, lowercase enum ids).
    pub fn canonical_wire_json(&self) -> String {
        serde_json::to_string(self).unwrap_or_else(|_| "{}".into())
    }

    /// Exact proto DTO (validated). `message_layout = teams` is rejected.
    pub fn to_proto(&self) -> Result<proto::AppearancePreferences, SettingsError> {
        self.validate_wire()?;
        Ok(self.to_proto_unchecked())
    }

    /// Export the validated proto payload plus canonical JSON metadata.
    pub fn to_wire_payload(&self) -> Result<(proto::AppearancePreferences, String), SettingsError> {
        self.validate_wire()?;
        Ok((self.to_proto_unchecked(), self.canonical_wire_json()))
    }

    fn to_proto_unchecked(&self) -> proto::AppearancePreferences {
        proto::AppearancePreferences {
            palette: self.palette.id().to_owned(),
            theme_mode: self.theme_mode.id().to_owned(),
            radius: self.radius.id().to_owned(),
            text_density: self.text_density,
            message_layout: self
                .message_layout
                .wire_id()
                .unwrap_or("bubbles")
                .to_owned(),
            bubble_style_mine: self.bubble_style_mine.id().to_owned(),
            bubble_style_other: self.bubble_style_other.id().to_owned(),
            font_size_message: ((self.font_size_message as f64) * 10.0).round() / 10.0,
            font_size_ui: ((self.font_size_ui as f64) * 10.0).round() / 10.0,
            language: self.language.id().to_owned(),
            send_mode: self.send_mode.id().to_owned(),
            reduce_motion: self.reduce_motion,
            show_timestamps: self.show_timestamps,
        }
    }

    /// Strict decode of a server echo: unknown enum values or invalid bounds
    /// are rejected instead of silently defaulted.
    pub fn try_from_proto(pref: &proto::AppearancePreferences) -> Result<Self, SettingsError> {
        let invalid = |field: &'static str| SettingsError::InvalidPreferences {
            field,
            reason: "invalid_preferences",
            limit: None,
        };
        let palette = PaletteId::from_id(&pref.palette).ok_or_else(|| invalid("palette"))?;
        let theme_mode =
            ThemeMode::from_id(&pref.theme_mode).ok_or_else(|| invalid("theme_mode"))?;
        let radius = RadiusId::from_id(&pref.radius).ok_or_else(|| invalid("radius"))?;
        let message_layout = MessageLayoutId::from_id(&pref.message_layout)
            .ok_or_else(|| invalid("message_layout"))?;
        let bubble_style_mine = BubbleStyleId::from_id(&pref.bubble_style_mine)
            .ok_or_else(|| invalid("bubble_style_mine"))?;
        let bubble_style_other = BubbleStyleId::from_id(&pref.bubble_style_other)
            .ok_or_else(|| invalid("bubble_style_other"))?;
        let language = LanguageId::from_id(&pref.language).ok_or_else(|| invalid("language"))?;
        let send_mode = SendModeId::from_id(&pref.send_mode).ok_or_else(|| invalid("send_mode"))?;
        let out = Self {
            palette,
            theme_mode,
            radius,
            text_density: pref.text_density,
            message_layout,
            bubble_style_mine,
            bubble_style_other,
            font_size_message: pref.font_size_message as f32,
            font_size_ui: pref.font_size_ui as f32,
            language,
            send_mode,
            reduce_motion: pref.reduce_motion,
            show_timestamps: pref.show_timestamps,
        };
        out.validate_wire()?;
        Ok(out)
    }

    /// Decode a proto `AppearancePreferences` lossily (fallback per field).
    pub fn from_proto(pref: &proto::AppearancePreferences) -> Self {
        let value = serde_json::json!({
            "palette": pref.palette,
            "themeMode": pref.theme_mode,
            "radius": pref.radius,
            "textDensity": pref.text_density,
            "messageLayout": pref.message_layout,
            "bubbleStyleMine": pref.bubble_style_mine,
            "bubbleStyleOther": pref.bubble_style_other,
            "fontSizeMessage": pref.font_size_message,
            "fontSizeUi": pref.font_size_ui,
            "language": pref.language,
            "sendMode": pref.send_mode,
            "reduceMotion": pref.reduce_motion,
            "showTimestamps": pref.show_timestamps,
        });
        Self::normalize(Some(&value))
    }
}

/// Shared canonical-JSON byte cap check (inclusive 4096 bytes).
pub fn validate_appearance_json_size(json: &str) -> Result<(), SettingsError> {
    if json.len() > WIRE_APPEARANCE_BYTES_MAX {
        return Err(SettingsError::InvalidPreferences {
            field: "appearance",
            reason: "invalid_preferences",
            limit: Some(WIRE_APPEARANCE_BYTES_MAX as u64),
        });
    }
    Ok(())
}

fn validate_wire_font(
    field: &'static str,
    value: f64,
    min: f64,
    max: f64,
) -> Result<(), SettingsError> {
    if !value.is_finite() || value < min || value > max {
        let limit = if value > max { max } else { min };
        return Err(SettingsError::InvalidPreferences {
            field,
            reason: "invalid_preferences",
            limit: Some(limit as u64),
        });
    }
    // f32 sizes round-trip with tiny representation noise (13.6f32 is
    // 13.600000381...), so snap to the integer deci-px grid with a tight
    // tolerance well above f32 epsilon but far below half a 0.1 step.
    let steps = value / WIRE_FONT_SIZE_STEP;
    let nearest = steps.round();
    if (steps - nearest).abs() > 1e-3 {
        return Err(SettingsError::InvalidPreferences {
            field,
            reason: "invalid_preferences",
            limit: None,
        });
    }
    Ok(())
}

/// Enum values serialized as lowercase strings in JSON and proto strings.
impl Serialize for LanguageId {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(self.id())
    }
}

impl<'de> Deserialize<'de> for LanguageId {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let raw = String::deserialize(deserializer)?;
        Ok(LanguageId::from_id(&raw).unwrap_or_default())
    }
}
