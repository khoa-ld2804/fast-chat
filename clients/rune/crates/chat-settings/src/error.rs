//! App-facing error type for settings, preferences validation and push/persistence.

use chat_core::CoreError;

/// Validation/pre-flight errors mirror the server's stable `ErrorInfo.reason`
/// strings where one exists (docs/10 §3.11, `internal/chat/push.go`).
/// ErrorInfo from the wire plus a human-readable message, preserved on
/// generic failures so callers can inspect reason/field/retry/current_revision.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WireError {
    pub message: String,
    pub info: chat_core::ErrorInfo,
}

impl std::fmt::Display for WireError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        if self.message.is_empty() {
            f.write_str(&self.info.reason)
        } else if self.info.reason.is_empty() {
            f.write_str(&self.message)
        } else {
            write!(f, "{} ({})", self.message, self.info.reason)
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum SettingsError {
    #[error("invalid preferences: field={field} reason={reason}")]
    InvalidPreferences {
        field: &'static str,
        reason: &'static str,
        limit: Option<u64>,
    },
    #[error("invalid idempotency key: must be 1..=64 chars of [A-Za-z0-9_-]")]
    InvalidIdempotencyKey,
    #[error("invalid push token (1..=4096 bytes after trim)")]
    InvalidPushToken,
    #[error("invalid device_id (at most 64 characters)")]
    InvalidDeviceId,
    #[error("unsupported push platform")]
    UnsupportedPushPlatform,
    #[error("preferences conflict: server is at version {current_version}")]
    VersionConflict { current_version: u64, field: String },
    #[error("storage error: {0}")]
    Storage(String),
    #[error("core error: {0}")]
    Core(String),
    /// RPC failure with decoded `ErrorInfo` fields preserved.
    #[error("rpc error: {0}")]
    Rpc(WireError),
}

impl SettingsError {
    /// Stable app-facing reason string (proto `ErrorInfo.reason` when known).
    pub fn reason(&self) -> &str {
        match self {
            SettingsError::InvalidPreferences { reason, .. } => reason,
            SettingsError::InvalidIdempotencyKey => "invalid_idempotency_key",
            SettingsError::InvalidPushToken => "invalid_push_token",
            SettingsError::InvalidDeviceId => "invalid_device_id",
            SettingsError::UnsupportedPushPlatform => "unsupported_value",
            SettingsError::VersionConflict { .. } => "preference_version_conflict",
            SettingsError::Storage(_) => "storage_unavailable",
            SettingsError::Core(_) => "rpc_error",
            SettingsError::Rpc(err) => {
                if err.info.reason.is_empty() {
                    "rpc_error"
                } else {
                    err.info.reason.as_str()
                }
            }
        }
    }

    /// Offending field when the error refers to a specific preference field.
    pub fn field(&self) -> Option<&str> {
        match self {
            SettingsError::InvalidPreferences { field, .. } => Some(field),
            SettingsError::VersionConflict { field, .. } => {
                if field.is_empty() {
                    None
                } else {
                    Some(field.as_str())
                }
            }
            SettingsError::Rpc(err) => {
                if err.info.field.is_empty() {
                    None
                } else {
                    Some(err.info.field.as_str())
                }
            }
            _ => None,
        }
    }

    /// Numeric bound (inclusive limit) reported by docs/10 validation.
    pub fn limit(&self) -> Option<u64> {
        match self {
            SettingsError::InvalidPreferences { limit, .. } => *limit,
            SettingsError::Rpc(err) if err.info.limit > 0 => Some(err.info.limit),
            _ => None,
        }
    }

    /// Server `ErrorInfo.retryable` hint; transport failures are retryable.
    pub fn retryable(&self) -> bool {
        match self {
            SettingsError::Rpc(err) => err.info.retryable,
            SettingsError::Core(_) => false,
            _ => false,
        }
    }

    /// Server `ErrorInfo.retry_after_ms` hint (0 when absent).
    pub fn retry_after_ms(&self) -> u32 {
        match self {
            SettingsError::Rpc(err) => err.info.retry_after_ms,
            _ => 0,
        }
    }

    /// Current server revision from conflict / generic ErrorInfo.
    pub fn current_revision(&self) -> Option<u64> {
        match self {
            SettingsError::VersionConflict {
                current_version, ..
            } => Some(*current_version),
            SettingsError::Rpc(err) if err.info.current_revision > 0 => {
                Some(err.info.current_revision as u64)
            }
            _ => None,
        }
    }

    /// Decoded wire `ErrorInfo` when the failure carried one.
    pub fn error_info(&self) -> Option<&chat_core::ErrorInfo> {
        match self {
            SettingsError::Rpc(err)
                if !err.info.reason.is_empty() || !err.info.field.is_empty() =>
            {
                Some(&err.info)
            }
            _ => None,
        }
    }

    /// Map a `CoreError` from preferences RPCs, decoding version conflicts.
    pub fn from_preferences_core(err: CoreError) -> Self {
        let message = err.to_string();
        if let Some(detail) = err.detail() {
            if detail.reason == "preference_version_conflict" {
                return SettingsError::VersionConflict {
                    current_version: detail.current_revision.max(0) as u64,
                    field: detail.field.clone(),
                };
            }
            if !detail.reason.is_empty() {
                return SettingsError::Rpc(WireError {
                    message,
                    info: detail.clone(),
                });
            }
        }
        if err.is_retryable() {
            return SettingsError::Rpc(WireError {
                message,
                info: chat_core::ErrorInfo {
                    retryable: true,
                    ..Default::default()
                },
            });
        }
        SettingsError::Core(message)
    }
}

impl From<CoreError> for SettingsError {
    fn from(value: CoreError) -> Self {
        SettingsError::from_preferences_core(value)
    }
}
