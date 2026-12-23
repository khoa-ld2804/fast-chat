//! Settings rail groups, section metadata, search and grouping.

// ---------------------------------------------------------------------------
// Section metadata (mirrors web `components/settings/sections.ts`)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum SettingsGroup {
    Personal,
    Workspace,
}

impl SettingsGroup {
    pub const ALL: [SettingsGroup; 2] = [SettingsGroup::Personal, SettingsGroup::Workspace];

    pub const fn id(self) -> &'static str {
        match self {
            SettingsGroup::Personal => "personal",
            SettingsGroup::Workspace => "workspace",
        }
    }

    pub const fn label(self) -> &'static str {
        match self {
            SettingsGroup::Personal => "Personal",
            SettingsGroup::Workspace => "Workspace",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum SettingsSection {
    Account,
    Appearance,
    Language,
    Composer,
    Notifications,
    Privacy,
    Security,
    Shortcuts,
    Advanced,
    About,
    General,
    Members,
    Permissions,
    Audit,
    Danger,
}

impl SettingsSection {
    /// Rail order from the web settings dialog plus native language,
    /// shortcuts and about screens.
    pub const ALL: [SettingsSection; 15] = [
        SettingsSection::Account,
        SettingsSection::Appearance,
        SettingsSection::Language,
        SettingsSection::Composer,
        SettingsSection::Notifications,
        SettingsSection::Privacy,
        SettingsSection::Security,
        SettingsSection::Shortcuts,
        SettingsSection::Advanced,
        SettingsSection::About,
        SettingsSection::General,
        SettingsSection::Members,
        SettingsSection::Permissions,
        SettingsSection::Audit,
        SettingsSection::Danger,
    ];

    pub const fn id(self) -> &'static str {
        match self {
            SettingsSection::Account => "account",
            SettingsSection::Appearance => "appearance",
            SettingsSection::Language => "language",
            SettingsSection::Composer => "composer",
            SettingsSection::Notifications => "notifications",
            SettingsSection::Privacy => "privacy",
            SettingsSection::Security => "security",
            SettingsSection::Shortcuts => "shortcuts",
            SettingsSection::Advanced => "advanced",
            SettingsSection::About => "about",
            SettingsSection::General => "general",
            SettingsSection::Members => "members",
            SettingsSection::Permissions => "permissions",
            SettingsSection::Audit => "audit",
            SettingsSection::Danger => "danger",
        }
    }

    pub const fn group(self) -> SettingsGroup {
        match self {
            SettingsSection::Account
            | SettingsSection::Appearance
            | SettingsSection::Language
            | SettingsSection::Composer
            | SettingsSection::Notifications
            | SettingsSection::Privacy
            | SettingsSection::Security
            | SettingsSection::Shortcuts
            | SettingsSection::Advanced
            | SettingsSection::About => SettingsGroup::Personal,
            SettingsSection::General
            | SettingsSection::Members
            | SettingsSection::Permissions
            | SettingsSection::Audit
            | SettingsSection::Danger => SettingsGroup::Workspace,
        }
    }

    pub fn meta(self) -> &'static SettingsSectionMeta {
        SETTINGS_SECTIONS
            .iter()
            .find(|meta| meta.id == self)
            .expect("every section has metadata")
    }

    pub fn label(self) -> &'static str {
        self.meta().label
    }

    pub fn description(self) -> &'static str {
        self.meta().description
    }

    pub fn from_id(id: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|section| section.id() == id)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SettingsSectionMeta {
    pub id: SettingsSection,
    pub group: SettingsGroup,
    pub label: &'static str,
    pub description: &'static str,
    pub icon: &'static str,
    pub keywords: &'static [&'static str],
}

pub const SETTINGS_SECTIONS: [SettingsSectionMeta; 15] = [
    SettingsSectionMeta {
        id: SettingsSection::Account,
        group: SettingsGroup::Personal,
        label: "Account & Profile",
        description: "Your display name, handle, bio and status. Changes save only when you press Save profile.",
        icon: "at-sign",
        keywords: &[
            "profile", "name", "handle", "bio", "status", "presence", "avatar", "sign out",
        ],
    },
    SettingsSectionMeta {
        id: SettingsSection::Appearance,
        group: SettingsGroup::Personal,
        label: "Appearance",
        description: "Theme, corners, density, language and motion. Applied instantly.",
        icon: "sun",
        keywords: &[
            "theme",
            "palette",
            "color",
            "dark",
            "light",
            "corners",
            "radius",
            "density",
            "language",
            "reduce motion",
            "font",
            "font size",
            "text size",
            "message size",
            "interface size",
            "typography",
            "slider",
            "bubble style",
            "bubble",
            "outline",
            "transparent",
            "my bubble",
            "own messages",
            "text density",
        ],
    },
    SettingsSectionMeta {
        id: SettingsSection::Language,
        group: SettingsGroup::Personal,
        label: "Language",
        description: "Applies to menus, buttons and system copy.",
        icon: "languages",
        keywords: &[
            "locale",
            "translation",
            "i18n",
            "english",
            "vietnamese",
            "japanese",
            "spanish",
            "french",
            "chinese",
        ],
    },
    SettingsSectionMeta {
        id: SettingsSection::Composer,
        group: SettingsGroup::Personal,
        label: "Composer & Messages",
        description: "Message layout, bubble style, timestamps and how Enter sends.",
        icon: "message-square",
        keywords: &[
            "send",
            "enter",
            "layout",
            "bubbles",
            "stream",
            "teams",
            "team",
            "timestamps",
            "composer",
            "font",
            "font size",
            "message size",
            "text density",
            "typography",
            "your bubble",
            "others bubble",
            "outline",
            "transparent",
        ],
    },
    SettingsSectionMeta {
        id: SettingsSection::Notifications,
        group: SettingsGroup::Personal,
        label: "Notifications",
        description: "Choose what pings you: direct messages, mentions, sounds and summaries.",
        icon: "bell",
        keywords: &[
            "dms", "mentions", "sounds", "desktop", "alerts", "digest", "email",
        ],
    },
    SettingsSectionMeta {
        id: SettingsSection::Privacy,
        group: SettingsGroup::Personal,
        label: "Privacy & Safety",
        description: "Read receipts, typing indicators, presence and who can message you.",
        icon: "lock",
        keywords: &[
            "read receipts",
            "typing",
            "presence",
            "direct messages",
            "safety",
            "block",
        ],
    },
    SettingsSectionMeta {
        id: SettingsSection::Security,
        group: SettingsGroup::Personal,
        label: "Security",
        description: "Passkeys, two-factor authentication, recovery codes and active sessions.",
        icon: "lock",
        keywords: &[
            "security",
            "passkey",
            "passkeys",
            "mfa",
            "2fa",
            "totp",
            "authenticator",
            "recovery codes",
            "sessions",
            "devices",
            "password",
            "sign in",
        ],
    },
    SettingsSectionMeta {
        id: SettingsSection::Shortcuts,
        group: SettingsGroup::Personal,
        label: "Keyboard Shortcuts",
        description: "Search, composer, Markdown formatting, document save and overlay keys.",
        icon: "keyboard",
        keywords: &[
            "keyboard", "shortcut", "keybind", "hotkey", "ctrl", "cmd", "escape", "enter", "bold",
            "italic", "link",
        ],
    },
    SettingsSectionMeta {
        id: SettingsSection::Advanced,
        group: SettingsGroup::Personal,
        label: "Advanced",
        description: "Diagnostics, downloads, developer tools and resetting preview preferences.",
        icon: "sliders",
        keywords: &[
            "telemetry",
            "developer",
            "downloads",
            "reset",
            "about",
            "version",
        ],
    },
    SettingsSectionMeta {
        id: SettingsSection::About,
        group: SettingsGroup::Personal,
        label: "About",
        description: "App version, design system theme count and locales.",
        icon: "info",
        keywords: &["about", "version", "app", "rune", "themes", "locales"],
    },
    SettingsSectionMeta {
        id: SettingsSection::General,
        group: SettingsGroup::Workspace,
        label: "General",
        description: "Workspace name, icon and invite link.",
        icon: "settings",
        keywords: &["workspace", "name", "icon", "invite", "link"],
    },
    SettingsSectionMeta {
        id: SettingsSection::Members,
        group: SettingsGroup::Workspace,
        label: "Members",
        description: "People in the workspace, their roles and pending invites.",
        icon: "users",
        keywords: &["people", "invite", "roles", "remove", "directory"],
    },
    SettingsSectionMeta {
        id: SettingsSection::Permissions,
        group: SettingsGroup::Workspace,
        label: "Roles & Permissions",
        description: "Decide what each role can do and fine-tune channel overrides.",
        icon: "check-check",
        keywords: &[
            "roles",
            "permissions",
            "moderator",
            "guest",
            "overrides",
            "access",
        ],
    },
    SettingsSectionMeta {
        id: SettingsSection::Audit,
        group: SettingsGroup::Workspace,
        label: "Audit",
        description: "Workspace change history, newest first.",
        icon: "file-text",
        keywords: &["audit log", "history", "activity", "changes"],
    },
    SettingsSectionMeta {
        id: SettingsSection::Danger,
        group: SettingsGroup::Workspace,
        label: "Danger zone",
        description: "Transfer ownership, request deletion or reset preferences.",
        icon: "alert-circle",
        keywords: &["delete", "transfer", "ownership", "reset", "owner"],
    },
];

/// Case-insensitive token search over label, description and keywords.
pub fn search_settings_sections(query: &str) -> Vec<SettingsSection> {
    let lowered = query.trim().to_lowercase();
    if lowered.is_empty() {
        return SettingsSection::ALL.to_vec();
    }
    let tokens: Vec<&str> = lowered.split_whitespace().collect();
    SETTINGS_SECTIONS
        .iter()
        .filter(|meta| {
            let haystack = format!(
                "{} {} {}",
                meta.label,
                meta.description,
                meta.keywords.join(" ")
            )
            .to_lowercase();
            tokens.iter().all(|token| haystack.contains(token))
        })
        .map(|meta| meta.id)
        .collect()
}

/// Group a filtered section list under rail headings (empty groups dropped).
pub fn group_settings_sections(
    sections: &[SettingsSection],
) -> Vec<(SettingsGroup, &'static str, Vec<SettingsSection>)> {
    SettingsGroup::ALL
        .into_iter()
        .filter_map(|group| {
            let items: Vec<SettingsSection> = sections
                .iter()
                .copied()
                .filter(|section| section.group() == group)
                .collect();
            if items.is_empty() {
                None
            } else {
                Some((group, group.label(), items))
            }
        })
        .collect()
}
