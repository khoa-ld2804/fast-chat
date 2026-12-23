//! Appearance preset identifiers and picker metadata.

use serde::{Deserialize, Serialize};

/// Radius presets (proto `radius`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RadiusId {
    Sharp,
    #[default]
    Soft,
    Round,
}

impl RadiusId {
    pub const ALL: [RadiusId; 3] = [RadiusId::Sharp, RadiusId::Soft, RadiusId::Round];

    pub const fn id(self) -> &'static str {
        match self {
            RadiusId::Sharp => "sharp",
            RadiusId::Soft => "soft",
            RadiusId::Round => "round",
        }
    }

    pub const fn label(self) -> &'static str {
        match self {
            RadiusId::Sharp => "Sharp",
            RadiusId::Soft => "Soft",
            RadiusId::Round => "Round",
        }
    }

    pub const fn blurb(self) -> &'static str {
        match self {
            RadiusId::Sharp => "Almost square corners",
            RadiusId::Soft => "Slightly rounded corners",
            RadiusId::Round => "Soft, more rounded corners",
        }
    }

    /// Preview corner radius in points (web `preview`).
    pub const fn preview(self) -> f32 {
        match self {
            RadiusId::Sharp => 2.0,
            RadiusId::Soft => 5.0,
            RadiusId::Round => 11.0,
        }
    }

    pub fn from_id(id: &str) -> Option<Self> {
        match id {
            "sharp" => Some(RadiusId::Sharp),
            "soft" => Some(RadiusId::Soft),
            "round" => Some(RadiusId::Round),
            _ => None,
        }
    }
}

/// Legacy density preset label derived from continuous `text_density`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DensityId {
    Compact,
    #[default]
    Comfortable,
    Roomy,
}

impl DensityId {
    pub const ALL: [DensityId; 3] = [DensityId::Compact, DensityId::Comfortable, DensityId::Roomy];

    pub const fn id(self) -> &'static str {
        match self {
            DensityId::Compact => "compact",
            DensityId::Comfortable => "comfortable",
            DensityId::Roomy => "roomy",
        }
    }

    pub const fn label(self) -> &'static str {
        match self {
            DensityId::Compact => "Compact",
            DensityId::Comfortable => "Comfortable",
            DensityId::Roomy => "Roomy",
        }
    }

    pub const fn blurb(self) -> &'static str {
        match self {
            DensityId::Compact => "Tighter spacing, more messages on screen",
            DensityId::Comfortable => "Balanced spacing",
            DensityId::Roomy => "More space between rows and panels",
        }
    }

    /// Legacy percent text density (web `DENSITY_TEXT`).
    pub const fn text_density(self) -> u32 {
        match self {
            DensityId::Compact => 90,
            DensityId::Comfortable => 100,
            DensityId::Roomy => 112,
        }
    }
}

/// Message layout (web supports three; the server wire contract accepts
/// `bubbles` and `stream` only — see docs/10 §3.11).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MessageLayoutId {
    #[default]
    Bubbles,
    Stream,
    Teams,
}

impl MessageLayoutId {
    pub const ALL: [MessageLayoutId; 2] = [MessageLayoutId::Bubbles, MessageLayoutId::Stream];

    pub const fn id(self) -> &'static str {
        match self {
            MessageLayoutId::Bubbles => "bubbles",
            MessageLayoutId::Stream => "stream",
            MessageLayoutId::Teams => "teams",
        }
    }

    pub const fn label(self) -> &'static str {
        match self {
            MessageLayoutId::Bubbles => "Chat bubbles",
            MessageLayoutId::Stream => "Flat stream",
            MessageLayoutId::Teams => "Teams",
        }
    }

    pub const fn hint(self) -> &'static str {
        match self {
            MessageLayoutId::Bubbles => "Right & left",
            MessageLayoutId::Stream => "One column",
            MessageLayoutId::Teams => "By team",
        }
    }

    pub const fn blurb(self) -> &'static str {
        match self {
            MessageLayoutId::Bubbles => "Your messages on the right, everyone else's on the left",
            MessageLayoutId::Stream => "Every message in one left-aligned column",
            MessageLayoutId::Teams => "Your team on the right, other teams on the left",
        }
    }

    pub fn from_id(id: &str) -> Option<Self> {
        match id {
            "bubbles" => Some(MessageLayoutId::Bubbles),
            "stream" => Some(MessageLayoutId::Stream),
            "teams" => Some(MessageLayoutId::Teams),
            _ => None,
        }
    }

    /// Wire-valid values only (`bubbles` / `stream`).
    pub const fn wire_id(self) -> Option<&'static str> {
        match self {
            MessageLayoutId::Bubbles => Some("bubbles"),
            MessageLayoutId::Stream => Some("stream"),
            MessageLayoutId::Teams => None,
        }
    }
}

/// Bubble style for a message side (proto `bubble_style_mine/other`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum BubbleStyleId {
    #[default]
    Solid,
    Outline,
    Transparent,
    None,
}

impl BubbleStyleId {
    pub const ALL: [BubbleStyleId; 4] = [
        BubbleStyleId::Solid,
        BubbleStyleId::Outline,
        BubbleStyleId::Transparent,
        BubbleStyleId::None,
    ];

    pub const fn id(self) -> &'static str {
        match self {
            BubbleStyleId::Solid => "solid",
            BubbleStyleId::Outline => "outline",
            BubbleStyleId::Transparent => "transparent",
            BubbleStyleId::None => "none",
        }
    }

    pub const fn label(self) -> &'static str {
        match self {
            BubbleStyleId::Solid => "Solid",
            BubbleStyleId::Outline => "Outline",
            BubbleStyleId::Transparent => "Transparent",
            BubbleStyleId::None => "No bubbles",
        }
    }

    pub const fn blurb(self) -> &'static str {
        match self {
            BubbleStyleId::Solid => "Filled bubble with accent depth",
            BubbleStyleId::Outline => "Bordered bubble, no fill",
            BubbleStyleId::Transparent => "Almost invisible tint",
            BubbleStyleId::None => "Plain text with no bubble shape",
        }
    }

    pub fn from_id(id: &str) -> Option<Self> {
        match id {
            "solid" => Some(BubbleStyleId::Solid),
            "outline" => Some(BubbleStyleId::Outline),
            "transparent" => Some(BubbleStyleId::Transparent),
            "none" => Some(BubbleStyleId::None),
            _ => None,
        }
    }
}

/// Composer send behavior (proto `send_mode`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SendModeId {
    #[default]
    Enter,
    Editor,
}

impl SendModeId {
    pub const ALL: [SendModeId; 2] = [SendModeId::Enter, SendModeId::Editor];

    pub const fn id(self) -> &'static str {
        match self {
            SendModeId::Enter => "enter",
            SendModeId::Editor => "editor",
        }
    }

    pub const fn label(self) -> &'static str {
        match self {
            SendModeId::Enter => "Enter to send",
            SendModeId::Editor => "Editor mode",
        }
    }

    pub const fn blurb(self) -> &'static str {
        match self {
            SendModeId::Enter => "Enter sends, Shift+Enter inserts a new line",
            SendModeId::Editor => "Ctrl/Cmd+Enter sends, Enter inserts a new line",
        }
    }

    pub fn from_id(id: &str) -> Option<Self> {
        match id {
            "enter" => Some(SendModeId::Enter),
            "editor" => Some(SendModeId::Editor),
            _ => None,
        }
    }
}

/// Corner radius picker metadata (web `RADIUS_OPTIONS`).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct RadiusOption {
    pub id: RadiusId,
    pub label: &'static str,
    pub blurb: &'static str,
    pub preview: f32,
}

pub const RADIUS_OPTIONS: [RadiusOption; 3] = [
    RadiusOption {
        id: RadiusId::Sharp,
        label: "Sharp",
        blurb: "Almost square corners",
        preview: 2.0,
    },
    RadiusOption {
        id: RadiusId::Soft,
        label: "Soft",
        blurb: "Slightly rounded corners",
        preview: 5.0,
    },
    RadiusOption {
        id: RadiusId::Round,
        label: "Round",
        blurb: "Soft, more rounded corners",
        preview: 11.0,
    },
];

/// Bubble style picker metadata (web `BUBBLE_STYLE_OPTIONS`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BubbleStyleOption {
    pub id: BubbleStyleId,
    pub label: &'static str,
    pub blurb: &'static str,
}

pub const BUBBLE_STYLE_OPTIONS: [BubbleStyleOption; 4] = [
    BubbleStyleOption {
        id: BubbleStyleId::Solid,
        label: "Solid",
        blurb: "Filled bubble with accent depth",
    },
    BubbleStyleOption {
        id: BubbleStyleId::Outline,
        label: "Outline",
        blurb: "Bordered bubble, no fill",
    },
    BubbleStyleOption {
        id: BubbleStyleId::Transparent,
        label: "Transparent",
        blurb: "Almost invisible tint",
    },
    BubbleStyleOption {
        id: BubbleStyleId::None,
        label: "No bubbles",
        blurb: "Plain text with no bubble shape",
    },
];
