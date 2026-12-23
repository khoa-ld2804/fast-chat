//! Theme registry for the Chat Design System (Rune native).
//!
//! Five palettes × light/dark = ten complete themes, matching
//! `clients/web/src/styles/palettes.css` + `notebook.css` and the web
//! `PALETTES` option table. Semantic colors live in
//! [`chat_ui::theme::ChatTokens`]; this module adds stable ids, display
//! labels, blurb text and picker swatches. Pickers resolve a palette + mode
//! (`system` resolves through the platform appearance) to one of the ten.

use chat_ui::theme::{ChatTokens, Palette as UiPalette, ThemeMode as UiThemeMode};

/// Effective light/dark appearance (never `system`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum EffectiveTheme {
    Light,
    Dark,
}

impl EffectiveTheme {
    pub const ALL: [EffectiveTheme; 2] = [EffectiveTheme::Light, EffectiveTheme::Dark];

    pub const fn id(self) -> &'static str {
        match self {
            EffectiveTheme::Light => "light",
            EffectiveTheme::Dark => "dark",
        }
    }

    pub const fn label(self) -> &'static str {
        match self {
            EffectiveTheme::Light => "Light",
            EffectiveTheme::Dark => "Dark",
        }
    }

    pub const fn is_dark(self) -> bool {
        matches!(self, EffectiveTheme::Dark)
    }
}

/// User preference: light, dark or follow the operating system.
#[derive(
    Debug, Clone, Copy, PartialEq, Eq, Hash, Default, serde::Serialize, serde::Deserialize,
)]
#[serde(rename_all = "lowercase")]
pub enum ThemeMode {
    #[default]
    Light,
    Dark,
    System,
}

impl ThemeMode {
    pub const ALL: [ThemeMode; 3] = [ThemeMode::Light, ThemeMode::Dark, ThemeMode::System];

    pub const fn id(self) -> &'static str {
        match self {
            ThemeMode::Light => "light",
            ThemeMode::Dark => "dark",
            ThemeMode::System => "system",
        }
    }

    pub const fn label(self) -> &'static str {
        match self {
            ThemeMode::Light => "Light",
            ThemeMode::Dark => "Dark",
            ThemeMode::System => "System",
        }
    }

    pub fn from_id(id: &str) -> Option<Self> {
        match id {
            "light" => Some(ThemeMode::Light),
            "dark" => Some(ThemeMode::Dark),
            "system" => Some(ThemeMode::System),
            _ => None,
        }
    }

    /// Resolve against the host appearance (`system_dark`).
    pub const fn effective(self, system_dark: bool) -> EffectiveTheme {
        match self {
            ThemeMode::Light => EffectiveTheme::Light,
            ThemeMode::Dark => EffectiveTheme::Dark,
            ThemeMode::System => {
                if system_dark {
                    EffectiveTheme::Dark
                } else {
                    EffectiveTheme::Light
                }
            }
        }
    }

    pub const fn to_ui(self) -> UiThemeMode {
        match self {
            ThemeMode::Light => UiThemeMode::Light,
            ThemeMode::Dark => UiThemeMode::Dark,
            ThemeMode::System => UiThemeMode::System,
        }
    }
}

/// Palette identifiers (`data-palette` in web, proto `palette` string).
#[derive(
    Debug,
    Clone,
    Copy,
    PartialEq,
    Eq,
    Hash,
    PartialOrd,
    Ord,
    Default,
    serde::Serialize,
    serde::Deserialize,
)]
#[serde(rename_all = "lowercase")]
pub enum PaletteId {
    Discord,
    Slack,
    Linear,
    Mono,
    #[default]
    Notebook,
}

impl PaletteId {
    pub const ALL: [PaletteId; 5] = [
        PaletteId::Discord,
        PaletteId::Slack,
        PaletteId::Linear,
        PaletteId::Mono,
        PaletteId::Notebook,
    ];

    pub const fn id(self) -> &'static str {
        match self {
            PaletteId::Discord => "discord",
            PaletteId::Slack => "slack",
            PaletteId::Linear => "linear",
            PaletteId::Mono => "mono",
            PaletteId::Notebook => "notebook",
        }
    }

    /// Human palette name (web `PaletteOption.label`).
    pub const fn label(self) -> &'static str {
        match self {
            PaletteId::Discord => "Discord",
            PaletteId::Slack => "Slack",
            PaletteId::Linear => "Linear",
            PaletteId::Mono => "Mono",
            PaletteId::Notebook => "Notebook",
        }
    }

    /// One-line palette description (web `PaletteOption.blurb`).
    pub const fn blurb(self) -> &'static str {
        match self {
            PaletteId::Discord => "Lifted navy and electric blurple",
            PaletteId::Slack => "Aubergine sidebar, Slack blue, green, yellow and red",
            PaletteId::Linear => "Measured ink and electric indigo",
            PaletteId::Mono => "Toned paper and lifted grays, zero hue",
            PaletteId::Notebook => "Warm sketchbook paper, graphite ink and sage-green pencil",
        }
    }

    pub fn from_id(id: &str) -> Option<Self> {
        match id {
            "discord" => Some(PaletteId::Discord),
            "slack" => Some(PaletteId::Slack),
            "linear" => Some(PaletteId::Linear),
            "mono" => Some(PaletteId::Mono),
            "notebook" => Some(PaletteId::Notebook),
            _ => None,
        }
    }

    pub const fn to_ui(self) -> UiPalette {
        match self {
            PaletteId::Discord => UiPalette::Discord,
            PaletteId::Slack => UiPalette::Slack,
            PaletteId::Linear => UiPalette::Linear,
            PaletteId::Mono => UiPalette::Mono,
            PaletteId::Notebook => UiPalette::Notebook,
        }
    }

    pub fn from_ui(palette: UiPalette) -> Self {
        match palette {
            UiPalette::Discord => PaletteId::Discord,
            UiPalette::Slack => PaletteId::Slack,
            UiPalette::Linear => PaletteId::Linear,
            UiPalette::Mono => PaletteId::Mono,
            UiPalette::Notebook => PaletteId::Notebook,
        }
    }

    /// Preview colors for the palette picker at the effective mode.
    pub fn swatches(self, mode: EffectiveTheme) -> SwatchSet {
        PALETTE_OPTIONS
            .iter()
            .find(|option| option.id == self)
            .map(|option| option.swatches(mode))
            .unwrap_or(PALETTE_OPTIONS[0].swatches(mode))
    }
}

/// Four-color palette preview used by the appearance picker.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SwatchSet {
    pub background: &'static str,
    pub surface: &'static str,
    pub accent: &'static str,
    pub text: &'static str,
}

/// Palette picker metadata (web `PALETTES`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PaletteOption {
    pub id: PaletteId,
    pub label: &'static str,
    pub blurb: &'static str,
    dark: SwatchSet,
    light: SwatchSet,
}

impl PaletteOption {
    pub const fn swatches(&self, mode: EffectiveTheme) -> SwatchSet {
        match mode {
            EffectiveTheme::Dark => self.dark,
            EffectiveTheme::Light => self.light,
        }
    }
}

pub const PALETTE_OPTIONS: [PaletteOption; 5] = [
    PaletteOption {
        id: PaletteId::Discord,
        label: "Discord",
        blurb: "Lifted navy and electric blurple",
        dark: SwatchSet {
            background: "#141821",
            surface: "#242A39",
            accent: "#5662F0",
            text: "#F4F6FC",
        },
        light: SwatchSet {
            background: "#F1F3F8",
            surface: "#FCFDFF",
            accent: "#4653E0",
            text: "#0E1017",
        },
    },
    PaletteOption {
        id: PaletteId::Slack,
        label: "Slack",
        blurb: "Aubergine sidebar, Slack blue, green, yellow and red",
        dark: SwatchSet {
            background: "#202428",
            surface: "#31363C",
            accent: "#36C5F0",
            text: "#F7F8F9",
        },
        light: SwatchSet {
            background: "#F3F3F3",
            surface: "#FCFCFC",
            accent: "#611F69",
            text: "#1A1A1C",
        },
    },
    PaletteOption {
        id: PaletteId::Linear,
        label: "Linear",
        blurb: "Measured ink and electric indigo",
        dark: SwatchSet {
            background: "#121317",
            surface: "#22252B",
            accent: "#6E79FF",
            text: "#F4F6FA",
        },
        light: SwatchSet {
            background: "#F3F4F7",
            surface: "#FCFCFE",
            accent: "#4652D9",
            text: "#0D0F14",
        },
    },
    PaletteOption {
        id: PaletteId::Mono,
        label: "Mono",
        blurb: "Toned paper and lifted grays, zero hue",
        dark: SwatchSet {
            background: "#151515",
            surface: "#262626",
            accent: "#F2F2F2",
            text: "#F5F5F5",
        },
        light: SwatchSet {
            background: "#F2F2F2",
            surface: "#FBFBFB",
            accent: "#1F1F1F",
            text: "#141414",
        },
    },
    PaletteOption {
        id: PaletteId::Notebook,
        label: "Notebook",
        blurb: "Warm sketchbook paper, graphite ink and sage-green pencil",
        dark: SwatchSet {
            background: "#1C1B19",
            surface: "#24221F",
            accent: "#91AD96",
            text: "#F0E9DC",
        },
        light: SwatchSet {
            background: "#F6F1E7",
            surface: "#FCFAF4",
            accent: "#41634B",
            text: "#2A2722",
        },
    },
];

/// Stable identifier of one of the ten concrete themes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct ThemeSpec {
    /// `"{palette}-{mode}"`, e.g. `discord-dark`.
    pub id: &'static str,
    /// `"{Palette} {Mode}"`, e.g. `Discord Dark`.
    pub name: &'static str,
    pub palette: PaletteId,
    pub mode: EffectiveTheme,
}

impl ThemeSpec {
    /// Complete semantic token set for this theme (delegates to `chat-ui`).
    pub fn tokens(&self) -> ChatTokens {
        ChatTokens::for_appearance(self.palette.to_ui(), self.mode.is_dark())
    }

    pub fn palette_option(&self) -> &'static PaletteOption {
        PALETTE_OPTIONS
            .iter()
            .find(|option| option.id == self.palette)
            .expect("every palette has metadata")
    }

    /// Short name without repeating the palette ("Dark"/"Light").
    pub const fn mode_label(&self) -> &'static str {
        self.mode.label()
    }
}

/// The exact ten themes shipped by the web design system.
pub const THEMES: [ThemeSpec; 10] = [
    ThemeSpec {
        id: "discord-dark",
        name: "Discord Dark",
        palette: PaletteId::Discord,
        mode: EffectiveTheme::Dark,
    },
    ThemeSpec {
        id: "discord-light",
        name: "Discord Light",
        palette: PaletteId::Discord,
        mode: EffectiveTheme::Light,
    },
    ThemeSpec {
        id: "slack-dark",
        name: "Slack Dark",
        palette: PaletteId::Slack,
        mode: EffectiveTheme::Dark,
    },
    ThemeSpec {
        id: "slack-light",
        name: "Slack Light",
        palette: PaletteId::Slack,
        mode: EffectiveTheme::Light,
    },
    ThemeSpec {
        id: "linear-dark",
        name: "Linear Dark",
        palette: PaletteId::Linear,
        mode: EffectiveTheme::Dark,
    },
    ThemeSpec {
        id: "linear-light",
        name: "Linear Light",
        palette: PaletteId::Linear,
        mode: EffectiveTheme::Light,
    },
    ThemeSpec {
        id: "mono-dark",
        name: "Mono Dark",
        palette: PaletteId::Mono,
        mode: EffectiveTheme::Dark,
    },
    ThemeSpec {
        id: "mono-light",
        name: "Mono Light",
        palette: PaletteId::Mono,
        mode: EffectiveTheme::Light,
    },
    ThemeSpec {
        id: "notebook-dark",
        name: "Notebook Dark",
        palette: PaletteId::Notebook,
        mode: EffectiveTheme::Dark,
    },
    ThemeSpec {
        id: "notebook-light",
        name: "Notebook Light",
        palette: PaletteId::Notebook,
        mode: EffectiveTheme::Light,
    },
];

/// Find a concrete theme by `"{palette}-{mode}"` id.
pub fn theme_by_id(id: &str) -> Option<&'static ThemeSpec> {
    THEMES.iter().find(|theme| theme.id == id)
}

/// Resolve a palette + effective mode to its concrete theme entry.
pub fn theme_for(palette: PaletteId, mode: EffectiveTheme) -> &'static ThemeSpec {
    THEMES
        .iter()
        .find(|theme| theme.palette == palette && theme.mode == mode)
        .expect("all ten palette × mode themes exist")
}

/// Resolve a palette + preference mode + host appearance to tokens.
pub fn resolve_tokens(palette: PaletteId, mode: ThemeMode, system_dark: bool) -> ChatTokens {
    theme_for(palette, mode.effective(system_dark)).tokens()
}

/// Resolve a palette + preference mode to the concrete theme entry.
pub fn resolve_theme(palette: PaletteId, mode: ThemeMode, system_dark: bool) -> &'static ThemeSpec {
    theme_for(palette, mode.effective(system_dark))
}
