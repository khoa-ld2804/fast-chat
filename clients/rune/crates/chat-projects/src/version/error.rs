use chat_core::CoreError;
use tonic::Code;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProjectError {
    pub code: String,
    pub reason: String,
    pub message: String,
    pub field: Option<String>,
    pub limit: Option<u64>,
    pub current_revision: Option<i64>,
    pub retryable: bool,
    pub retry_after_ms: Option<u32>,
    /// Preserved `ErrorInfo.action` hint (docs/10).
    pub action: Option<String>,
    /// Preserved `ErrorInfo.provider_id` when present.
    pub provider_id: Option<String>,
    /// Preserved `ErrorInfo.step_up_max_age_s` when present.
    pub step_up_max_age_s: Option<u32>,
}

impl ProjectError {
    pub fn from_reason(reason: &str, message: impl Into<String>) -> Self {
        let message = message.into();
        Self {
            code: project_error_code("", reason).to_string(),
            reason: reason.to_string(),
            message,
            field: None,
            limit: None,
            current_revision: None,
            retryable: matches!(
                reason,
                "unavailable" | "rate_limited" | "overloaded" | "conflict"
            ),
            retry_after_ms: None,
            action: None,
            provider_id: None,
            step_up_max_age_s: None,
        }
    }

    /// Map any `CoreError` from `ChatRpc` into the stable ProjectError taxonomy.
    pub fn from_core(error: &CoreError) -> Self {
        match error {
            CoreError::Rpc {
                code,
                message,
                detail,
            } => {
                let transport = grpc_code_name(*code);
                let reason = detail
                    .as_ref()
                    .map(|d| d.reason.as_str())
                    .filter(|r| !r.is_empty())
                    .unwrap_or(match code {
                        Code::InvalidArgument => "invalid_argument",
                        Code::NotFound => "not_found",
                        Code::PermissionDenied => "permission_denied",
                        Code::AlreadyExists => "already_exists",
                        Code::FailedPrecondition => "failed_precondition",
                        Code::Aborted => "aborted",
                        Code::ResourceExhausted => "resource_exhausted",
                        Code::Unauthenticated => "unauthenticated",
                        Code::Unavailable => "unavailable",
                        _ => "internal",
                    });
                let mut out = Self {
                    code: project_error_code(transport, reason).to_string(),
                    reason: reason.to_string(),
                    message: if message.is_empty() {
                        "Request failed".into()
                    } else {
                        message.clone()
                    },
                    field: None,
                    limit: None,
                    current_revision: None,
                    retryable: matches!(code, Code::Unavailable | Code::DeadlineExceeded),
                    retry_after_ms: None,
                    action: None,
                    provider_id: None,
                    step_up_max_age_s: None,
                };
                if let Some(d) = detail {
                    if !d.field.is_empty() {
                        out.field = Some(d.field.clone());
                    }
                    if d.limit > 0 {
                        out.limit = Some(d.limit);
                    }
                    if d.current_revision > 0 {
                        out.current_revision = Some(d.current_revision);
                    }
                    if d.retryable {
                        out.retryable = true;
                    }
                    if d.retry_after_ms > 0 {
                        out.retry_after_ms = Some(d.retry_after_ms);
                    }
                    if !d.action.is_empty() {
                        out.action = Some(d.action.clone());
                    }
                    if !d.provider_id.is_empty() {
                        out.provider_id = Some(d.provider_id.clone());
                    }
                    if d.step_up_max_age_s > 0 {
                        out.step_up_max_age_s = Some(d.step_up_max_age_s);
                    }
                }
                out
            }
            CoreError::Transport(_) | CoreError::Closed => Self {
                code: "unavailable".into(),
                reason: "unavailable".into(),
                message: error.to_string(),
                field: None,
                limit: None,
                current_revision: None,
                retryable: true,
                retry_after_ms: None,
                action: None,
                provider_id: None,
                step_up_max_age_s: None,
            },
            CoreError::Protocol(_) | CoreError::Config(_) => Self {
                code: "internal".into(),
                reason: "internal".into(),
                message: error.to_string(),
                field: None,
                limit: None,
                current_revision: None,
                retryable: false,
                retry_after_ms: None,
                action: None,
                provider_id: None,
                step_up_max_age_s: None,
            },
            CoreError::Realtime { message, .. } => Self {
                code: "unavailable".into(),
                reason: "unavailable".into(),
                message: message.clone(),
                field: None,
                limit: None,
                current_revision: None,
                retryable: true,
                retry_after_ms: None,
                action: None,
                provider_id: None,
                step_up_max_age_s: None,
            },
        }
    }

    pub fn is_version_conflict(&self) -> bool {
        self.reason == "version_conflict"
    }

    pub fn is_anchor_conflict(&self) -> bool {
        self.reason == "conflict" && (self.code == "aborted" || self.retryable)
    }

    pub fn is_retryable(&self) -> bool {
        if self.is_version_conflict() {
            return false;
        }
        if matches!(
            self.reason.as_str(),
            "unavailable" | "rate_limited" | "overloaded"
        ) {
            return true;
        }
        self.retryable || self.code == "aborted" || self.code == "unavailable"
    }

    pub fn is_not_found(&self) -> bool {
        self.code == "not_found" || self.reason.ends_with("_not_found")
    }

    pub fn is_permission_denied(&self) -> bool {
        self.code == "permission_denied" || self.reason == "project_permission_denied"
    }

    pub fn needs_sync(&self) -> bool {
        self.is_version_conflict() || self.is_anchor_conflict() || self.reason == "conflict"
    }
}

fn grpc_code_name(code: Code) -> &'static str {
    match code {
        Code::InvalidArgument => "invalid_argument",
        Code::NotFound => "not_found",
        Code::PermissionDenied => "permission_denied",
        Code::AlreadyExists => "already_exists",
        Code::FailedPrecondition => "failed_precondition",
        Code::Aborted => "aborted",
        Code::ResourceExhausted => "resource_exhausted",
        Code::Unauthenticated => "unauthenticated",
        Code::Unavailable => "unavailable",
        Code::Unimplemented => "unimplemented",
        _ => "internal",
    }
}

pub fn project_error_code(transport_code: &str, reason: &str) -> &'static str {
    const KNOWN: [&str; 10] = [
        "invalid_argument",
        "not_found",
        "permission_denied",
        "already_exists",
        "failed_precondition",
        "aborted",
        "resource_exhausted",
        "unauthenticated",
        "unavailable",
        "internal",
    ];
    for candidate in [transport_code, reason] {
        if let Some(found) = KNOWN.iter().find(|k| **k == candidate) {
            return found;
        }
    }
    if reason == "version_conflict" {
        "failed_precondition"
    } else if reason == "conflict" {
        "aborted"
    } else if reason.ends_with("_not_found") {
        "not_found"
    } else if reason.ends_with("_limit_reached") {
        "resource_exhausted"
    } else if reason == "project_permission_denied" {
        "permission_denied"
    } else if reason == "project_key_exists" {
        "already_exists"
    } else if reason.ends_with("_required") {
        "failed_precondition"
    } else if reason.starts_with("invalid_") {
        "invalid_argument"
    } else if reason == "rate_limited" || reason == "overloaded" {
        "resource_exhausted"
    } else {
        "internal"
    }
}
