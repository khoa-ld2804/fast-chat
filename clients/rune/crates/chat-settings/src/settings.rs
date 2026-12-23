//! Per-user runtime settings persisted locally at `chat.settings.v1`
//! (profile draft, notifications, privacy, advanced) plus normalization.

use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const SETTINGS_STORAGE_KEY: &str = "chat.settings.v1";
pub const PROFILE_DISPLAY_NAME_MAX: usize = 48;
pub const PROFILE_HANDLE_MAX: usize = 32;
pub const PROFILE_BIO_MAX: usize = 160;
pub const PROFILE_STATUS_NOTE_MAX: usize = 80;

/// Presence status (web `PresenceStatus`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PresenceStatus {
    #[default]
    Online,
    Idle,
    Dnd,
    Offline,
}

impl PresenceStatus {
    pub const ALL: [PresenceStatus; 4] = [
        PresenceStatus::Online,
        PresenceStatus::Idle,
        PresenceStatus::Dnd,
        PresenceStatus::Offline,
    ];

    pub const fn id(self) -> &'static str {
        match self {
            PresenceStatus::Online => "online",
            PresenceStatus::Idle => "idle",
            PresenceStatus::Dnd => "dnd",
            PresenceStatus::Offline => "offline",
        }
    }

    pub const fn label(self) -> &'static str {
        match self {
            PresenceStatus::Online => "Online",
            PresenceStatus::Idle => "Away",
            PresenceStatus::Dnd => "Do not disturb",
            PresenceStatus::Offline => "Invisible",
        }
    }

    pub const fn hint(self) -> &'static str {
        match self {
            PresenceStatus::Online => "Available to chat",
            PresenceStatus::Idle => "Away from keyboard",
            PresenceStatus::Dnd => "Mute incoming notifications",
            PresenceStatus::Offline => "Appear offline to others",
        }
    }

    pub fn from_id(id: &str) -> Option<Self> {
        match id {
            "online" => Some(PresenceStatus::Online),
            "idle" => Some(PresenceStatus::Idle),
            "dnd" => Some(PresenceStatus::Dnd),
            "offline" => Some(PresenceStatus::Offline),
            _ => None,
        }
    }
}

/// Who may start a direct message conversation (web `DmPolicy`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DmPolicy {
    #[default]
    Everyone,
    Members,
    Nobody,
}

impl DmPolicy {
    pub const ALL: [DmPolicy; 3] = [DmPolicy::Everyone, DmPolicy::Members, DmPolicy::Nobody];

    pub const fn id(self) -> &'static str {
        match self {
            DmPolicy::Everyone => "everyone",
            DmPolicy::Members => "members",
            DmPolicy::Nobody => "nobody",
        }
    }

    pub const fn label(self) -> &'static str {
        match self {
            DmPolicy::Everyone => "Everyone",
            DmPolicy::Members => "Workspace members",
            DmPolicy::Nobody => "Nobody",
        }
    }

    pub const fn hint(self) -> &'static str {
        match self {
            DmPolicy::Everyone => "Anyone in the workspace can message you.",
            DmPolicy::Members => "Only people in your workspaces can message you.",
            DmPolicy::Nobody => "Only people you message first can reach you.",
        }
    }

    pub fn from_id(id: &str) -> Option<Self> {
        match id {
            "everyone" => Some(DmPolicy::Everyone),
            "members" => Some(DmPolicy::Members),
            "nobody" => Some(DmPolicy::Nobody),
            _ => None,
        }
    }
}

/// Profile draft settings. `display_name`, `handle`, `avatar_url` mirror
/// `GetMe`; `bio`/`presence`/`status_note` are local-only (the proto has no
/// `UpdateProfile` RPC — docs/14 capability matrix).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileSettings {
    pub display_name: String,
    pub handle: String,
    #[serde(default)]
    pub bio: String,
    #[serde(default)]
    pub presence: PresenceStatus,
    #[serde(default)]
    pub status_note: String,
}

impl Default for ProfileSettings {
    fn default() -> Self {
        Self {
            display_name: String::new(),
            handle: String::new(),
            bio: String::new(),
            presence: PresenceStatus::Online,
            status_note: String::new(),
        }
    }
}

/// Local notification toggles. Delivery/push pipeline is post-v1 (docs/14):
/// these are client preferences only; the server has no notification-settings
/// RPC in `proto/chat/v1`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotificationSettings {
    pub direct_messages: bool,
    pub mentions: bool,
    pub message_sounds: bool,
    pub desktop_alerts: bool,
    pub weekly_digest: bool,
}

impl Default for NotificationSettings {
    fn default() -> Self {
        Self {
            direct_messages: true,
            mentions: true,
            message_sounds: false,
            desktop_alerts: false,
            weekly_digest: false,
        }
    }
}

/// Local privacy toggles + DM policy.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrivacySettings {
    pub read_receipts: bool,
    pub typing_indicators: bool,
    pub show_presence: bool,
    pub dm_policy: DmPolicy,
}

impl Default for PrivacySettings {
    fn default() -> Self {
        Self {
            read_receipts: true,
            typing_indicators: true,
            show_presence: true,
            dm_policy: DmPolicy::Everyone,
        }
    }
}

/// Local advanced/developer toggles.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdvancedSettings {
    pub telemetry: bool,
    pub auto_download: bool,
    pub developer_mode: bool,
}

impl Default for AdvancedSettings {
    fn default() -> Self {
        Self {
            telemetry: false,
            auto_download: true,
            developer_mode: false,
        }
    }
}

/// Persisted runtime settings envelope (`chat.settings.v1`).
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeSettings {
    #[serde(default)]
    pub profile: ProfileSettings,
    #[serde(default)]
    pub notifications: NotificationSettings,
    #[serde(default)]
    pub privacy: PrivacySettings,
    #[serde(default)]
    pub advanced: AdvancedSettings,
}

fn read_string(value: Option<&Value>, fallback: &str, max_chars: usize) -> String {
    match value.and_then(|v| v.as_str()) {
        Some(raw) => raw.chars().take(max_chars).collect(),
        None => fallback.to_owned(),
    }
}

fn read_bool(value: Option<&Value>, fallback: bool) -> bool {
    value.and_then(|v| v.as_bool()).unwrap_or(fallback)
}

/// Strip leading `@`, lowercase, keep `[a-z0-9._-]`, max 32 chars (web
/// `normalizeHandle`); empty falls back.
pub fn normalize_handle(raw: &str, fallback: &str) -> String {
    let stripped = raw.trim().trim_start_matches('@').to_ascii_lowercase();
    let cleaned: String = stripped
        .chars()
        .filter(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, '.' | '_' | '-'))
        .take(PROFILE_HANDLE_MAX)
        .collect();
    if cleaned.is_empty() {
        fallback.to_owned()
    } else {
        cleaned
    }
}

impl RuntimeSettings {
    /// Normalize arbitrary JSON with web-compatible truncation/default rules.
    pub fn normalize(raw: Option<&Value>) -> Self {
        let defaults = Self::default();
        let root = raw.and_then(|v| v.as_object());
        let record = |key: &str| -> Option<&serde_json::Map<String, Value>> {
            root.and_then(|r| r.get(key)).and_then(|v| v.as_object())
        };
        let profile = record("profile");
        let notifications = record("notifications");
        let privacy = record("privacy");
        let advanced = record("advanced");

        let display_name = read_string(
            profile.and_then(|p| p.get("displayName")),
            &defaults.profile.display_name,
            PROFILE_DISPLAY_NAME_MAX,
        );
        let display_name = if display_name.trim().is_empty() {
            defaults.profile.display_name.clone()
        } else {
            display_name
        };
        let handle_raw = read_string(
            profile.and_then(|p| p.get("handle")),
            &defaults.profile.handle,
            PROFILE_HANDLE_MAX + 8,
        );
        let handle = normalize_handle(&handle_raw, &defaults.profile.handle);
        let bio = read_string(
            profile.and_then(|p| p.get("bio")),
            &defaults.profile.bio,
            PROFILE_BIO_MAX,
        );
        let presence = profile
            .and_then(|p| p.get("presence"))
            .and_then(|v| v.as_str())
            .and_then(PresenceStatus::from_id)
            .unwrap_or(defaults.profile.presence);
        let status_note = read_string(
            profile.and_then(|p| p.get("statusNote")),
            &defaults.profile.status_note,
            PROFILE_STATUS_NOTE_MAX,
        );

        Self {
            profile: ProfileSettings {
                display_name,
                handle,
                bio,
                presence,
                status_note,
            },
            notifications: NotificationSettings {
                direct_messages: read_bool(
                    notifications.and_then(|n| n.get("directMessages")),
                    defaults.notifications.direct_messages,
                ),
                mentions: read_bool(
                    notifications.and_then(|n| n.get("mentions")),
                    defaults.notifications.mentions,
                ),
                message_sounds: read_bool(
                    notifications.and_then(|n| n.get("messageSounds")),
                    defaults.notifications.message_sounds,
                ),
                desktop_alerts: read_bool(
                    notifications.and_then(|n| n.get("desktopAlerts")),
                    defaults.notifications.desktop_alerts,
                ),
                weekly_digest: read_bool(
                    notifications.and_then(|n| n.get("weeklyDigest")),
                    defaults.notifications.weekly_digest,
                ),
            },
            privacy: PrivacySettings {
                read_receipts: read_bool(
                    privacy.and_then(|p| p.get("readReceipts")),
                    defaults.privacy.read_receipts,
                ),
                typing_indicators: read_bool(
                    privacy.and_then(|p| p.get("typingIndicators")),
                    defaults.privacy.typing_indicators,
                ),
                show_presence: read_bool(
                    privacy.and_then(|p| p.get("showPresence")),
                    defaults.privacy.show_presence,
                ),
                dm_policy: privacy
                    .and_then(|p| p.get("dmPolicy"))
                    .and_then(|v| v.as_str())
                    .and_then(DmPolicy::from_id)
                    .unwrap_or(defaults.privacy.dm_policy),
            },
            advanced: AdvancedSettings {
                telemetry: read_bool(
                    advanced.and_then(|a| a.get("telemetry")),
                    defaults.advanced.telemetry,
                ),
                auto_download: read_bool(
                    advanced.and_then(|a| a.get("autoDownload")),
                    defaults.advanced.auto_download,
                ),
                developer_mode: read_bool(
                    advanced.and_then(|a| a.get("developerMode")),
                    defaults.advanced.developer_mode,
                ),
            },
        }
    }

    /// Parse stored JSON; malformed input returns defaults.
    pub fn from_json_lossy(json: Option<&str>) -> Self {
        let Some(json) = json else {
            return Self::default();
        };
        match serde_json::from_str::<Value>(json) {
            Ok(value) => Self::normalize(Some(&value)),
            Err(_) => Self::default(),
        }
    }

    pub fn to_json(&self) -> String {
        serde_json::to_string(self).unwrap_or_else(|_| "{}".into())
    }
}
