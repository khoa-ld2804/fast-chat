//! Client-side slider bounds, wire limits and normalization helpers.

use super::options::DensityId;
/// Client-side slider bounds (web `design.ts`). These are wider than the
/// server's authoritative wire bounds below.
pub const FONT_SIZE_MESSAGE: RangeSpec = RangeSpec {
    min: 8.0,
    max: 36.0,
    step: 0.1,
    slider_step: 0.5,
    default: 13.5,
};
pub const FONT_SIZE_UI: RangeSpec = RangeSpec {
    min: 6.0,
    max: 40.0,
    step: 0.1,
    slider_step: 0.5,
    default: 13.5,
};
pub const TEXT_DENSITY: IntRangeSpec = IntRangeSpec {
    min: 50,
    max: 200,
    step: 1,
    default: 100,
};

/// Server-authoritative preference bounds (docs/10 §3.11).
pub const WIRE_FONT_SIZE_MESSAGE_MIN: f64 = 10.0;
pub const WIRE_FONT_SIZE_MESSAGE_MAX: f64 = 36.0;
pub const WIRE_FONT_SIZE_UI_MIN: f64 = 9.0;
pub const WIRE_FONT_SIZE_UI_MAX: f64 = 24.0;
pub const WIRE_FONT_SIZE_STEP: f64 = 0.1;
pub const WIRE_APPEARANCE_BYTES_MAX: usize = 4096;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct RangeSpec {
    pub min: f32,
    pub max: f32,
    pub step: f32,
    pub slider_step: f32,
    pub default: f32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct IntRangeSpec {
    pub min: u32,
    pub max: u32,
    pub step: u32,
    pub default: u32,
}

/// Clamp + step a range value like web `normalizeRanged` (2 decimal places).
pub fn normalize_range(value: f64, min: f64, max: f64, step: f64, fallback: f64) -> f64 {
    if !value.is_finite() {
        return fallback;
    }
    let clamped = value.clamp(min, max);
    let stepped = ((clamped / step).round() * step).clamp(min, max);
    (stepped * 100.0).round() / 100.0
}

pub fn normalize_text_density(value: f64) -> u32 {
    if !value.is_finite() {
        return TEXT_DENSITY.default;
    }
    (value.round() as i64).clamp(TEXT_DENSITY.min as i64, TEXT_DENSITY.max as i64) as u32
}

/// Nearest legacy density label (web `densityIdFor`).
pub fn density_id_for(text_density: u32) -> DensityId {
    if text_density < 95 {
        DensityId::Compact
    } else if text_density > 108 {
        DensityId::Roomy
    } else {
        DensityId::Comfortable
    }
}

/// CSS scale factor for fixed-px UI (1 at the 13.5 px default), 6 decimals.
pub fn ui_font_scale(font_size_ui: f32) -> f32 {
    ((font_size_ui / FONT_SIZE_UI.default) * 1_000_000.0).round() / 1_000_000.0
}

/// CSS scale factor for layout/message rhythm (1 at 100%).
pub fn density_scale(text_density: u32) -> f32 {
    ((text_density as f32 / TEXT_DENSITY.default as f32) * 1_000_000.0).round() / 1_000_000.0
}
