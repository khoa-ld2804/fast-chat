use std::fmt;

use chat_core::{CoreError, ErrorInfo};
use serde::{Deserialize, Serialize};
use tonic::{Code, Status};

use super::reason::AuthErrorReason;

/// Structured auth error (safe to render only through `title()/detail()`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AuthError {
    pub reason: AuthErrorReason,
    /// Only present on rate_limited/overloaded when the server supplied it.
    pub retry_after_ms: Option<u32>,
    /// Optional attempts left before a challenge/ceremony locks.
    pub attempts_remaining: Option<u32>,
    /// Server-supplied `ErrorInfo.retryable`.
    pub retryable: bool,
    /// Server-supplied `ErrorInfo.current_revision` when non-zero.
    pub current_revision: Option<i64>,
    /// Offending request field (from `ErrorInfo.field`).
    pub field: Option<String>,
    /// Violated limit value (bytes, count) when supplied.
    pub limit: Option<u64>,
    /// Required step-up freshness in seconds when reason = step_up_required.
    pub step_up_max_age_s: Option<u32>,
    /// OIDC provider id attached to identity/OIDC failures.
    pub provider_id: Option<String>,
    /// Machine action hint (`verify_email`, `enroll_mfa`, `reauth`).
    pub action: Option<String>,
    /// Server or local diagnostic message; never rendered as primary copy.
    pub message: String,
}

impl AuthError {
    pub fn new(reason: AuthErrorReason) -> Self {
        Self {
            reason,
            retry_after_ms: None,
            attempts_remaining: None,
            retryable: false,
            current_revision: None,
            field: None,
            limit: None,
            step_up_max_age_s: None,
            provider_id: None,
            action: None,
            message: String::new(),
        }
    }

    pub fn rate_limited(retry_after_ms: Option<u32>) -> Self {
        let mut error = Self::new(AuthErrorReason::RateLimited);
        error.retry_after_ms = retry_after_ms;
        error
    }

    pub fn with_message(mut self, message: impl Into<String>) -> Self {
        self.message = message.into();
        self
    }

    pub fn with_field(mut self, field: impl Into<String>) -> Self {
        self.field = Some(field.into());
        self
    }

    pub fn from_proto_detail(reason: AuthErrorReason, detail: &ErrorInfo) -> Self {
        let mut error = Self::new(reason);
        error.retryable = detail.retryable;
        if detail.current_revision != 0 {
            error.current_revision = Some(detail.current_revision);
        }
        if !detail.field.is_empty() {
            error.field = Some(detail.field.clone());
        }
        if detail.retry_after_ms > 0 {
            error.retry_after_ms = Some(detail.retry_after_ms);
        }
        if detail.limit > 0 {
            error.limit = Some(detail.limit);
        }
        if detail.step_up_max_age_s > 0 {
            error.step_up_max_age_s = Some(detail.step_up_max_age_s);
        }
        if !detail.provider_id.is_empty() {
            error.provider_id = Some(detail.provider_id.clone());
        }
        if !detail.action.is_empty() {
            error.action = Some(detail.action.clone());
        }
        error
    }

    /// Copy for the UI. Rate limits append the wait hint when known.
    pub fn copy(&self) -> (String, String) {
        let mut detail = self.reason.detail().to_owned();
        if self.reason == AuthErrorReason::RateLimited {
            if let Some(ms) = self.retry_after_ms {
                detail.push_str(&format!(" Try again in {}.", format_wait(ms)));
            }
        }
        (self.reason.title().to_owned(), detail)
    }

    pub fn from_core(error: &CoreError) -> Self {
        match error {
            CoreError::Rpc {
                code,
                message,
                detail,
            } => {
                let reason = detail
                    .as_ref()
                    .map(|d| d.reason.as_str())
                    .filter(|r| !r.is_empty())
                    .map(AuthErrorReason::from_reason)
                    .unwrap_or_else(|| map_code(*code));
                let mut out = match detail {
                    Some(d) => Self::from_proto_detail(reason, d),
                    None => Self::new(reason),
                };
                out.message = message.clone();
                if out.retry_after_ms.is_none() && reason == AuthErrorReason::RateLimited {
                    out.retry_after_ms = parse_retry_after(message);
                }
                out
            }
            CoreError::Transport(message) => {
                Self::new(AuthErrorReason::Unavailable).with_message(message.clone())
            }
            other => Self::new(AuthErrorReason::Internal).with_message(other.to_string()),
        }
    }
}

/// Map a tonic status using `chat-core`'s `ErrorInfo` decoder.
pub fn map_status(status: Status) -> AuthError {
    AuthError::from_core(&CoreError::from_status(status))
}

/// Map a gRPC code to a fallback reason when no `ErrorInfo` detail exists.
pub fn map_code(code: Code) -> AuthErrorReason {
    match code {
        Code::Unauthenticated => AuthErrorReason::Unauthenticated,
        Code::PermissionDenied => AuthErrorReason::PermissionDenied,
        Code::NotFound => AuthErrorReason::NotFound,
        Code::AlreadyExists => AuthErrorReason::AlreadyExists,
        Code::InvalidArgument => AuthErrorReason::InvalidArgument,
        Code::FailedPrecondition => AuthErrorReason::FailedPrecondition,
        Code::ResourceExhausted => AuthErrorReason::RateLimited,
        Code::Unavailable | Code::DeadlineExceeded | Code::Cancelled => {
            AuthErrorReason::Unavailable
        }
        Code::Unimplemented => AuthErrorReason::NotImplemented,
        Code::Aborted => AuthErrorReason::Conflict,
        Code::Internal | Code::Unknown | Code::DataLoss => AuthErrorReason::Internal,
        _ => AuthErrorReason::Unknown,
    }
}

/// Parse a "retry after Ns" style wait from a rate-limit message if present.
pub(super) fn parse_retry_after(message: &str) -> Option<u32> {
    let lower = message.to_ascii_lowercase();
    let idx = lower.find("retry")?;
    let mut tail = lower[idx + "retry".len()..].trim_start();
    for prefix in ["after", "in"] {
        if let Some(rest) = tail.strip_prefix(prefix) {
            tail = rest.trim_start();
            break;
        }
    }
    let digits: String = tail.chars().take_while(|c| c.is_ascii_digit()).collect();
    if digits.is_empty() {
        return None;
    }
    let rest = &tail[digits.len()..];
    let unit = rest.trim_start();
    if !(unit.is_empty()
        || unit.starts_with('s')
        || unit.starts_with("sec")
        || unit.starts_with('.'))
    {
        return None;
    }
    let seconds: u32 = digits.parse().ok()?;
    Some(seconds.saturating_mul(1000))
}

pub fn format_wait(ms: u32) -> String {
    let seconds = (u64::from(ms) + 999) / 1000;
    if seconds < 60 {
        format!("{seconds} s")
    } else {
        format!("{} min", (seconds + 59) / 60)
    }
}

impl fmt::Display for AuthError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}", self.reason)?;
        if !self.message.is_empty() {
            write!(f, ": {}", self.message)?;
        }
        Ok(())
    }
}

impl std::error::Error for AuthError {}
