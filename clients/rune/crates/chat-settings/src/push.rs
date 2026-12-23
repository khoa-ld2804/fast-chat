//! Push token registration state, exact `PushService` validation and inbound
//! push payload state.

use serde::{Deserialize, Serialize};

use crate::error::SettingsError;

pub const PUSH_TOKEN_MAX_BYTES: usize = 4096;
pub const PUSH_DEVICE_ID_MAX_CHARS: usize = 64;

/// Platforms accepted by `RegisterPushToken` (proto `PushPlatform`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PushPlatformId {
    Ios,
    Android,
    Web,
}

impl PushPlatformId {
    pub const ALL: [PushPlatformId; 3] = [
        PushPlatformId::Ios,
        PushPlatformId::Android,
        PushPlatformId::Web,
    ];

    pub const fn id(self) -> &'static str {
        match self {
            PushPlatformId::Ios => "ios",
            PushPlatformId::Android => "android",
            PushPlatformId::Web => "web",
        }
    }

    pub const fn label(self) -> &'static str {
        match self {
            PushPlatformId::Ios => "iOS (APNs)",
            PushPlatformId::Android => "Android (FCM)",
            PushPlatformId::Web => "Web Push",
        }
    }

    pub fn from_id(id: &str) -> Option<Self> {
        match id {
            "ios" | "apns" => Some(PushPlatformId::Ios),
            "android" | "fcm" => Some(PushPlatformId::Android),
            "web" | "desktop" => Some(PushPlatformId::Web),
            _ => None,
        }
    }

    /// Proto enum wire name for JSON/debug purposes.
    pub const fn proto_name(self) -> &'static str {
        match self {
            PushPlatformId::Ios => "PUSH_PLATFORM_IOS",
            PushPlatformId::Android => "PUSH_PLATFORM_ANDROID",
            PushPlatformId::Web => "PUSH_PLATFORM_WEB",
        }
    }

    pub fn from_platform(platform: chat_platform::PushPlatform) -> Self {
        match platform {
            chat_platform::PushPlatform::Apns => PushPlatformId::Ios,
            chat_platform::PushPlatform::Fcm => PushPlatformId::Android,
            chat_platform::PushPlatform::Desktop => PushPlatformId::Web,
        }
    }
}

/// A device token registered with `PushService` (trimmed, validated).
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PushRegistration {
    pub platform: PushPlatformId,
    pub token: String,
    pub device_id: String,
}

impl std::fmt::Debug for PushRegistration {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("PushRegistration")
            .field("platform", &self.platform)
            .field("token", &self.masked_token())
            .field("device_id", &self.device_id)
            .finish()
    }
}

impl PushRegistration {
    /// Safe display form: only the last 4 chars of the token are preserved.
    pub fn masked_token(&self) -> String {
        mask_secret(&self.token)
    }

    /// Safe display form for the device id (last 4 chars only).
    pub fn masked_device_id(&self) -> String {
        mask_secret(&self.device_id)
    }
    /// Trim + validate per `internal/chat/push.go`:
    /// platform in ios/android/web; token trimmed non-empty ≤4096 bytes;
    /// device_id trimmed ≤64 runes (empty allowed, server stores it).
    pub fn new(
        platform: PushPlatformId,
        token: impl Into<String>,
        device_id: impl Into<String>,
    ) -> Result<Self, SettingsError> {
        let registration = Self {
            platform,
            token: token.into().trim().to_owned(),
            device_id: device_id.into().trim().to_owned(),
        };
        registration.validate()?;
        Ok(registration)
    }

    pub fn validate(&self) -> Result<(), SettingsError> {
        let token = self.token.trim();
        if token.is_empty() || token.len() > PUSH_TOKEN_MAX_BYTES {
            return Err(SettingsError::InvalidPushToken);
        }
        if self.device_id.trim().chars().count() > PUSH_DEVICE_ID_MAX_CHARS {
            return Err(SettingsError::InvalidDeviceId);
        }
        Ok(())
    }
}

/// Mask a secret, preserving at most its last 4 characters.
pub fn mask_secret(value: &str) -> String {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return "—".into();
    }
    let chars: Vec<char> = trimmed.chars().collect();
    let tail_start = chars.len().saturating_sub(4);
    let tail: String = chars[tail_start..].iter().collect();
    format!("••••{tail}")
}

/// Validate an `UnregisterPushToken` token exactly like the Go handler.
pub fn validate_unregister_token(token: &str) -> Result<String, SettingsError> {
    let token = token.trim();
    if token.is_empty() || token.len() > PUSH_TOKEN_MAX_BYTES {
        return Err(SettingsError::InvalidPushToken);
    }
    Ok(token.to_owned())
}

/// Push permission state surfaced in Settings (web `DesktopPermission`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PushPermission {
    #[default]
    Default,
    Granted,
    Denied,
    Unsupported,
}

impl PushPermission {
    pub const fn id(self) -> &'static str {
        match self {
            PushPermission::Default => "default",
            PushPermission::Granted => "granted",
            PushPermission::Denied => "denied",
            PushPermission::Unsupported => "unsupported",
        }
    }

    pub const fn is_granted(self) -> bool {
        matches!(self, PushPermission::Granted)
    }
}

/// Local state of the push registration lifecycle.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PushState {
    #[serde(default)]
    pub permission: PushPermission,
    /// Last registration accepted locally / registered with `PushService`.
    #[serde(default)]
    pub registered: Option<PushRegistration>,
    /// Last error/status line for the settings panel.
    #[serde(default)]
    pub status: Option<String>,
}

impl PushState {
    pub fn new() -> Self {
        Self::default()
    }

    /// Mark a token registration as active (validates first).
    pub fn register(&mut self, registration: PushRegistration) -> Result<(), SettingsError> {
        registration.validate()?;
        self.registered = Some(registration);
        self.status = Some("Push device registered".into());
        Ok(())
    }

    /// Clear the active registration after `UnregisterPushToken`.
    pub fn unregister(&mut self, token: &str) -> Result<(), SettingsError> {
        let token = validate_unregister_token(token)?;
        let matches = self
            .registered
            .as_ref()
            .map(|r| r.token == token)
            .unwrap_or(false);
        if matches {
            self.registered = None;
        }
        self.status = Some("Push device unregistered".into());
        Ok(())
    }

    pub fn is_registered(&self) -> bool {
        self.registered.is_some()
    }
}

/// Category of an inbound push payload (matches server notification kinds).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PushPayloadKind {
    #[default]
    Message,
    Mention,
    Reply,
    Dm,
    Reaction,
    Forum,
    Document,
    Project,
}

/// Payload delivered by APNs/FCM/web push. Pure state; delivery is post-v1.
#[derive(Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PushPayload {
    #[serde(default)]
    pub kind: PushPayloadKind,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub room_id: Option<String>,
    #[serde(default)]
    pub message_id: Option<String>,
    #[serde(default)]
    pub workspace_id: Option<String>,
    #[serde(default)]
    pub deep_link: Option<String>,
}

impl PushPayload {
    /// Validate and bound an incoming payload. Empty title/body are accepted
    /// (the OS shows a generic notification); overlong fields are rejected.
    pub fn parse(raw: &str) -> Result<Self, SettingsError> {
        let payload: Self = serde_json::from_str(raw)
            .map_err(|err| SettingsError::Storage(format!("invalid push payload: {err}")))?;
        payload.validate()?;
        Ok(payload)
    }

    pub fn validate(&self) -> Result<(), SettingsError> {
        if self.title.chars().count() > 256 || self.body.chars().count() > 4096 {
            return Err(SettingsError::Storage("push payload too large".into()));
        }
        if let Some(link) = &self.deep_link {
            if !is_allowed_deep_link(link) {
                return Err(SettingsError::Storage("invalid push deep_link".into()));
            }
        }
        Ok(())
    }

    /// Generic lock-screen-safe copy: strips message content while keeping
    /// routing metadata. Never shows title/body on a lock screen by default.
    pub fn redacted(&self) -> Self {
        Self {
            kind: self.kind,
            title: String::new(),
            body: String::new(),
            room_id: self.room_id.clone(),
            message_id: None,
            workspace_id: self.workspace_id.clone(),
            deep_link: self.deep_link.clone(),
        }
    }

    pub fn to_json(&self) -> String {
        serde_json::to_string(self).unwrap_or_else(|_| "{}".into())
    }
}

impl std::fmt::Debug for PushPayload {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("PushPayload")
            .field("kind", &self.kind)
            .field("title", &"<redacted>")
            .field("body", &"<redacted>")
            .field("deep_link", &self.deep_link)
            .finish()
    }
}

/// Deep links must be an internal absolute route (`/path`) or an `https://`
/// URL; schemes such as `javascript:`, `data:` or cleartext http are rejected.
pub fn is_allowed_deep_link(link: &str) -> bool {
    let link = link.trim();
    if link.is_empty()
        || link.len() > 1024
        || link.chars().any(|c| c.is_control() || c.is_whitespace())
    {
        return false;
    }
    if link.starts_with('/') {
        return !link.starts_with("//") && !link.starts_with("/\\");
    }
    if let Some(rest) = link.strip_prefix("fastchat://") {
        return !rest.is_empty()
            && rest.chars().all(|c| {
                c.is_ascii_alphanumeric()
                    || matches!(c, '/' | '-' | '_' | '.' | '?' | '&' | '=' | '%' | '#')
            });
    }
    if let Some(rest) = link.strip_prefix("https://") {
        let host = rest.split(['/', '?', '#']).next().unwrap_or("");
        return !host.is_empty()
            && host
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | ':' | '[' | ']'));
    }
    false
}

/// Inbound payload queue state: last payload + unread count for UI tests.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PushPayloadState {
    #[serde(default)]
    pub last: Option<PushPayload>,
    #[serde(default)]
    pub received: u32,
    /// Opt-in to retaining raw notification content (default: redacted).
    #[serde(default)]
    pub allow_content: bool,
}

impl PushPayloadState {
    pub fn receive(&mut self, payload: PushPayload) -> Result<(), SettingsError> {
        payload.validate()?;
        let stored = if self.allow_content {
            payload
        } else {
            payload.redacted()
        };
        self.last = Some(stored);
        self.received = self.received.saturating_add(1);
        Ok(())
    }

    /// Explicit user opt-in to storing/showing raw notification content.
    pub fn set_allow_content(&mut self, allow: bool) {
        self.allow_content = allow;
    }

    pub fn receive_json(&mut self, raw: &str) -> Result<(), SettingsError> {
        let payload = PushPayload::parse(raw)?;
        self.receive(payload)
    }

    pub fn clear(&mut self) {
        self.last = None;
    }
}
