/// Palette identifiers matching the web client's `data-palette` values.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default)]
pub enum Palette {
    Discord,
    Slack,
    Linear,
    Mono,
    #[default]
    Notebook,
}

impl Palette {
    pub const ALL: [Palette; 5] = [
        Palette::Discord,
        Palette::Slack,
        Palette::Linear,
        Palette::Mono,
        Palette::Notebook,
    ];

    pub const fn id(self) -> &'static str {
        match self {
            Palette::Discord => "discord",
            Palette::Slack => "slack",
            Palette::Linear => "linear",
            Palette::Mono => "mono",
            Palette::Notebook => "notebook",
        }
    }

    pub const fn label(self) -> &'static str {
        match self {
            Palette::Discord => "Discord",
            Palette::Slack => "Slack",
            Palette::Linear => "Linear",
            Palette::Mono => "Mono",
            Palette::Notebook => "Notebook",
        }
    }

    /// Decode a persisted palette id (unknown values fall back to Discord).
    pub fn from_id(id: &str) -> Self {
        Self::ALL
            .into_iter()
            .find(|palette| palette.id() == id)
            .unwrap_or(Palette::Notebook)
    }
}

/// Light/dark/system preference (matches web `ThemeMode`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum ThemeMode {
    #[default]
    Light,
    Dark,
    System,
}

impl ThemeMode {
    pub fn resolve(self, system_dark: bool) -> bool {
        match self {
            ThemeMode::Light => false,
            ThemeMode::Dark => true,
            ThemeMode::System => system_dark,
        }
    }
}
