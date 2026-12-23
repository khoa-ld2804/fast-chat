use chat_core::proto;
use chat_core::realtime::RealtimeStatus;

/// Connection phase shown in the chat header.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ConnectionPhase {
    Offline,
    ConnectingRpc,
    OnlineNoRealtime,
    Online,
    Reconnecting,
}

impl ConnectionPhase {
    pub fn label(self) -> &'static str {
        match self {
            ConnectionPhase::Offline => "Offline",
            ConnectionPhase::ConnectingRpc => "Connecting",
            ConnectionPhase::OnlineNoRealtime => "Live updates paused",
            ConnectionPhase::Online => "Connected",
            ConnectionPhase::Reconnecting => "Reconnecting",
        }
    }

    pub fn is_reconnecting(self) -> bool {
        matches!(
            self,
            ConnectionPhase::Reconnecting | ConnectionPhase::ConnectingRpc
        )
    }

    pub fn is_online(self) -> bool {
        matches!(
            self,
            ConnectionPhase::Online | ConnectionPhase::OnlineNoRealtime
        )
    }
}

impl From<RealtimeStatus> for ConnectionPhase {
    fn from(status: RealtimeStatus) -> Self {
        match status {
            RealtimeStatus::Disconnected | RealtimeStatus::Closed => ConnectionPhase::Offline,
            RealtimeStatus::Connecting => ConnectionPhase::ConnectingRpc,
            RealtimeStatus::Connected => ConnectionPhase::Online,
            RealtimeStatus::Reconnecting => ConnectionPhase::Reconnecting,
        }
    }
}

/// App-facing error with stable code + Retryable hint.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MessagingError {
    pub code: String,
    pub message: String,
    pub retryable: bool,
}

impl MessagingError {
    pub fn new(code: impl Into<String>, message: impl Into<String>, retryable: bool) -> Self {
        let code = code.into();
        let raw = message.into();
        let message = if raw.is_empty() {
            error_text(&code).to_owned()
        } else {
            raw
        };
        Self {
            code,
            message,
            retryable,
        }
    }

    pub fn from_code(code: &'static str) -> Self {
        Self::new(code, error_text(code), false)
    }

    pub fn from_core(err: &chat_core::CoreError) -> Self {
        let code = err
            .reason()
            .map(str::to_owned)
            .or_else(|| err.code().map(|c| format!("{c:?}").to_ascii_lowercase()))
            .unwrap_or_else(|| "error".into());
        Self {
            code,
            message: err.to_string(),
            retryable: err.is_retryable(),
        }
    }
}

pub fn error_text(code: &str) -> &'static str {
    match code {
        "text_empty" => "Write a message before sending.",
        "text_too_long" => "Message is too long (16 KiB max).",
        "text_invalid" => "Message contains unsupported control characters.",
        "attachments_invalid" => {
            "Attach 1 to 10 files for media messages; text messages carry none."
        }
        "unsupported_value" => "Unsupported message or room type.",
        "invalid_room_name" => "Room name is required and must be at most 64 characters.",
        "invalid_topic" => "Topic must be at most 256 characters.",
        "invalid_members" => "Invalid room members.",
        "invalid_filename" => "File name is not allowed.",
        "invalid_content_type" => "This file type is not supported.",
        "attachment_empty" => "File is empty.",
        "attachment_too_large" => "File is larger than 25 MiB.",
        "invalid_emoji" => "Pick a single emoji reaction.",
        "upload_in_progress" => "Wait for uploads to finish or cancel them before sending.",
        "invalid_id" => "Missing or invalid identifier.",
        "invalid_limit" => "Invalid pagination limit.",
        "invalid_range" => "Invalid history range.",
        "invalid_cursor" => "Invalid cursor.",
        "canceled" => "Upload canceled.",
        "room_not_found" => "Room is no longer available.",
        "message_not_found" => "Message is no longer available.",
        "not_allowed" => "You do not have permission to do that.",
        "message_deleted" => "Message was deleted.",
        "session_expired" | "session_revoked" | "invalid_token" => {
            "Session expired. Sign in again."
        }
        _ => "Something went wrong. Try again.",
    }
}

/// Lazy history pagination state for one room.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct HistoryState {
    pub initial_loaded: bool,
    pub loading_initial: bool,
    pub loading_older: bool,
    pub has_more: bool,
    pub error: Option<MessagingError>,
    pub catch_up_inflight: bool,
    pub stale_gap: bool,
    /// Server watermark (`room.last_seq`) captured when the in-flight
    /// catch-up started; gap fill may advance the store through missing
    /// mutation sequence numbers up to this point once pages are exhausted.
    pub catch_up_target: i64,
    /// Events that arrived out of order while catch-up runs; replayed in
    /// sequence after history fills the missing message rows.
    pub pending_events: Vec<proto::RoomEvent>,
}
