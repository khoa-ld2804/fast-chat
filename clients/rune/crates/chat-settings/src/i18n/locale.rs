//! Supported locale identifiers and picker metadata.

/// Closed locale set matching proto `AppearancePreferences.language`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Default)]
pub enum LanguageId {
    #[default]
    En,
    Vi,
    Ja,
    Es,
    Fr,
    Zh,
}

impl LanguageId {
    pub const ALL: [LanguageId; 6] = [
        LanguageId::En,
        LanguageId::Vi,
        LanguageId::Ja,
        LanguageId::Es,
        LanguageId::Fr,
        LanguageId::Zh,
    ];

    pub const fn id(self) -> &'static str {
        match self {
            LanguageId::En => "en",
            LanguageId::Vi => "vi",
            LanguageId::Ja => "ja",
            LanguageId::Es => "es",
            LanguageId::Fr => "fr",
            LanguageId::Zh => "zh",
        }
    }

    /// Native label shown in the language picker.
    pub const fn label(self) -> &'static str {
        match self {
            LanguageId::En => "English",
            LanguageId::Vi => "Tiếng Việt",
            LanguageId::Ja => "日本語",
            LanguageId::Es => "Español",
            LanguageId::Fr => "Français",
            LanguageId::Zh => "简体中文",
        }
    }

    pub const fn english_label(self) -> &'static str {
        match self {
            LanguageId::En => "English",
            LanguageId::Vi => "Vietnamese",
            LanguageId::Ja => "Japanese",
            LanguageId::Es => "Spanish",
            LanguageId::Fr => "French",
            LanguageId::Zh => "Chinese (Simplified)",
        }
    }

    /// BCP 47 tag handed to formatters.
    pub const fn tag(self) -> &'static str {
        match self {
            LanguageId::En => "en-US",
            LanguageId::Vi => "vi-VN",
            LanguageId::Ja => "ja-JP",
            LanguageId::Es => "es-ES",
            LanguageId::Fr => "fr-FR",
            LanguageId::Zh => "zh-CN",
        }
    }

    pub fn from_id(id: &str) -> Option<Self> {
        match id {
            "en" => Some(LanguageId::En),
            "vi" => Some(LanguageId::Vi),
            "ja" => Some(LanguageId::Ja),
            "es" => Some(LanguageId::Es),
            "fr" => Some(LanguageId::Fr),
            "zh" => Some(LanguageId::Zh),
            _ => None,
        }
    }

    /// Normalize unknown values to the default locale (`en`).
    pub fn normalize(value: &str) -> Self {
        Self::from_id(value).unwrap_or(DEFAULT_LOCALE)
    }
}

pub const LOCALE_IDS: [&str; 6] = ["en", "vi", "ja", "es", "fr", "zh"];
pub const DEFAULT_LOCALE: LanguageId = LanguageId::En;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LocaleOption {
    pub id: LanguageId,
    pub label: &'static str,
    pub english_label: &'static str,
    pub tag: &'static str,
}

pub const LOCALE_OPTIONS: [LocaleOption; 6] = [
    LocaleOption {
        id: LanguageId::En,
        label: "English",
        english_label: "English",
        tag: "en-US",
    },
    LocaleOption {
        id: LanguageId::Vi,
        label: "Tiếng Việt",
        english_label: "Vietnamese",
        tag: "vi-VN",
    },
    LocaleOption {
        id: LanguageId::Ja,
        label: "日本語",
        english_label: "Japanese",
        tag: "ja-JP",
    },
    LocaleOption {
        id: LanguageId::Es,
        label: "Español",
        english_label: "Spanish",
        tag: "es-ES",
    },
    LocaleOption {
        id: LanguageId::Fr,
        label: "Français",
        english_label: "French",
        tag: "fr-FR",
    },
    LocaleOption {
        id: LanguageId::Zh,
        label: "简体中文",
        english_label: "Chinese (Simplified)",
        tag: "zh-CN",
    },
];

pub fn is_locale_id(value: &str) -> bool {
    LanguageId::from_id(value).is_some()
}

pub fn locale_tag(locale: LanguageId) -> &'static str {
    locale.tag()
}
