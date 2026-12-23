//! Proto-backed profile, session, status and action view models.

use chat_core::proto;
use serde::{Deserialize, Serialize};

use super::navigation::SettingsSection;
use crate::appearance::{
    AppearancePreferences, BubbleStyleId, MessageLayoutId, RadiusId, SendModeId,
};
use crate::i18n::LanguageId;
use crate::push::{PushPayload, PushPermission, PushRegistration};
use crate::settings::{DmPolicy, PresenceStatus};
use crate::theme::{PaletteId, ThemeMode};
use crate::workspace::{WorkspaceGeneralDraft, WorkspaceSettings};

// ---------------------------------------------------------------------------
// Proto-backed user / security / workspace view models
// ---------------------------------------------------------------------------

/// Own profile from `SessionService.GetMe` (`proto::User`).
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserProfile {
    pub id: String,
    pub handle: String,
    pub display_name: String,
    pub avatar_url: String,
    #[serde(default)]
    pub team: String,
    /// Own-profile-only fields (never populated for other users/events).
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub email_verified: bool,
    #[serde(default)]
    pub mfa_enabled: bool,
    #[serde(default)]
    pub created_at_ms: i64,
}

impl From<proto::User> for UserProfile {
    fn from(user: proto::User) -> Self {
        Self {
            id: user.id,
            handle: user.handle,
            display_name: user.display_name,
            avatar_url: user.avatar_url,
            team: user.team,
            email: if user.email.is_empty() {
                None
            } else {
                Some(user.email)
            },
            email_verified: user.email_verified,
            mfa_enabled: user.mfa_enabled,
            created_at_ms: user.created_at.map(|ts| ts.seconds * 1000).unwrap_or(0),
        }
    }
}

/// Active-session row from `SessionService.ListSessions`.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSummary {
    pub id: String,
    pub device_id: String,
    pub device_name: String,
    pub user_agent: String,
    pub current: bool,
    pub mfa_verified: bool,
    pub created_at_ms: i64,
    pub last_used_at_ms: i64,
    pub expires_at_ms: i64,
}

impl From<proto::SessionInfo> for SessionSummary {
    fn from(session: proto::SessionInfo) -> Self {
        let ms =
            |value: Option<prost_types::Timestamp>| value.map(|ts| ts.seconds * 1000).unwrap_or(0);
        Self {
            id: session.id,
            device_id: session.device_id,
            device_name: session.device_name,
            user_agent: session.user_agent,
            current: session.current,
            mfa_verified: session.mfa_verified,
            created_at_ms: ms(session.created_at),
            last_used_at_ms: ms(session.last_used_at),
            expires_at_ms: ms(session.expires_at),
        }
    }
}

/// Security summary hook consumed by the Security settings section.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SecuritySummary {
    pub mfa_enabled: bool,
    pub email_verified: bool,
    pub email: Option<String>,
    pub active_sessions: Option<usize>,
    pub current_session_id: Option<String>,
}

impl From<&UserProfile> for SecuritySummary {
    fn from(profile: &UserProfile) -> Self {
        Self {
            mfa_enabled: profile.mfa_enabled,
            email_verified: profile.email_verified,
            email: profile.email.clone(),
            active_sessions: None,
            current_session_id: None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum StatusTone {
    #[default]
    Muted,
    Ok,
    Error,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StatusMessage {
    pub tone: StatusTone,
    pub text: String,
}

impl StatusMessage {
    pub fn ok(text: impl Into<String>) -> Self {
        Self {
            tone: StatusTone::Ok,
            text: text.into(),
        }
    }
    pub fn error(text: impl Into<String>) -> Self {
        Self {
            tone: StatusTone::Error,
            text: text.into(),
        }
    }
    pub fn muted(text: impl Into<String>) -> Self {
        Self {
            tone: StatusTone::Muted,
            text: text.into(),
        }
    }
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum NotificationToggle {
    DirectMessages,
    Mentions,
    MessageSounds,
    DesktopAlerts,
    WeeklyDigest,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum PrivacyToggle {
    ReadReceipts,
    TypingIndicators,
    ShowPresence,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum AdvancedToggle {
    Telemetry,
    AutoDownload,
    DeveloperMode,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Action {
    SelectSection(SettingsSection),
    SetSearchQuery(String),
    SetSystemDark(bool),
    ClearStatus,

    // Appearance (synced via SessionService.Get/UpdatePreferences)
    SetPalette(PaletteId),
    SetThemeMode(ThemeMode),
    SetRadius(RadiusId),
    SetTextDensity(u32),
    SetMessageLayout(MessageLayoutId),
    SetBubbleStyleMine(BubbleStyleId),
    SetBubbleStyleOther(BubbleStyleId),
    SetFontSizeMessage(f32),
    SetFontSizeUi(f32),
    SetLanguage(LanguageId),
    SetSendMode(SendModeId),
    SetReduceMotion(bool),
    SetShowTimestamps(bool),
    ResetAppearance,

    // Profile (local draft; GetMe supplies name/handle/avatar)
    SetUserProfile(UserProfile),
    SetDisplayName(String),
    SetHandle(String),
    SetBio(String),
    SetPresence(PresenceStatus),
    SetStatusNote(String),
    SaveProfile,
    /// Cancel unsaved profile draft edits (restores remote identity/clears local draft edits).
    ResetProfile,

    // Notifications / privacy / advanced (local persistence)
    SetNotification(NotificationToggle, bool),
    SetPrivacy(PrivacyToggle, bool),
    SetDmPolicy(DmPolicy),
    SetAdvanced(AdvancedToggle, bool),
    ResetRuntimeSettings,

    // Push
    SetPushPermission(PushPermission),
    RegisterPush(PushRegistration),
    UnregisterPush(String),
    ReceivePushPayload(PushPayload),
    ClearPushPayload,

    // Workspace / security hooks
    SetWorkspaces {
        workspaces: Vec<WorkspaceSettings>,
        active_workspace_id: Option<String>,
    },
    SelectWorkspace(String),
    UpdateWorkspaceDraft(WorkspaceGeneralDraft),
    SaveWorkspaceGeneralDraft,
    SetSecuritySummary(SecuritySummary),
    SetSessions(Vec<SessionSummary>),

    // Remote preference sync lifecycle
    ApplyRemotePreferences {
        appearance: AppearancePreferences,
        version: u64,
    },
    PreferencesSaved {
        version: u64,
    },
    PreferencesSyncFailed {
        message: String,
        retryable: bool,
        retry_after_ms: u32,
    },
    ResetAll,
}
