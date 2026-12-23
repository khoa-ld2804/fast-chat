//! Domain errors mirroring `chat.v1.ErrorInfo` without requiring a wire round-trip.
//!
//! Codes and reasons follow `docs/10-limits-and-errors.md` §3.5 (forum) and
//! §3.9 (documents). Server failures decoded by `chat-core` keep their
//! `ErrorInfo` reason/field/limit/current_revision/retryable verbatim.

use std::fmt;

/// gRPC-style status code names used by the web client and Go core.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ErrorCode {
    InvalidArgument,
    FailedPrecondition,
    PermissionDenied,
    NotFound,
    ResourceExhausted,
    AlreadyExists,
    Unavailable,
    Internal,
}

impl ErrorCode {
    pub const fn as_str(self) -> &'static str {
        match self {
            ErrorCode::InvalidArgument => "invalid_argument",
            ErrorCode::FailedPrecondition => "failed_precondition",
            ErrorCode::PermissionDenied => "permission_denied",
            ErrorCode::NotFound => "not_found",
            ErrorCode::ResourceExhausted => "resource_exhausted",
            ErrorCode::AlreadyExists => "already_exists",
            ErrorCode::Unavailable => "unavailable",
            ErrorCode::Internal => "internal",
        }
    }

    pub const fn from_tonic(code: tonic::Code) -> Self {
        match code {
            tonic::Code::InvalidArgument => ErrorCode::InvalidArgument,
            tonic::Code::FailedPrecondition => ErrorCode::FailedPrecondition,
            tonic::Code::PermissionDenied | tonic::Code::Unauthenticated => {
                ErrorCode::PermissionDenied
            }
            tonic::Code::NotFound => ErrorCode::NotFound,
            tonic::Code::ResourceExhausted => ErrorCode::ResourceExhausted,
            tonic::Code::AlreadyExists => ErrorCode::AlreadyExists,
            tonic::Code::Unavailable | tonic::Code::DeadlineExceeded | tonic::Code::Cancelled => {
                ErrorCode::Unavailable
            }
            _ => ErrorCode::Internal,
        }
    }
}

/// Structured domain error (reason + optional `ErrorInfo` fields).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DomainError {
    pub code: ErrorCode,
    pub reason: String,
    pub field: Option<String>,
    pub limit: Option<u64>,
    pub current_revision: Option<i64>,
    pub retryable: bool,
    pub message: Option<String>,
}

impl DomainError {
    pub fn new(code: ErrorCode, reason: impl Into<String>) -> Self {
        Self {
            code,
            reason: reason.into(),
            field: None,
            limit: None,
            current_revision: None,
            retryable: false,
            message: None,
        }
    }

    pub fn invalid(reason: impl Into<String>) -> Self {
        Self::new(ErrorCode::InvalidArgument, reason)
    }

    pub fn failed_precondition(reason: impl Into<String>) -> Self {
        Self::new(ErrorCode::FailedPrecondition, reason)
    }

    pub fn permission_denied(reason: impl Into<String>) -> Self {
        Self::new(ErrorCode::PermissionDenied, reason)
    }

    pub fn not_found(reason: impl Into<String>) -> Self {
        Self::new(ErrorCode::NotFound, reason)
    }

    pub fn resource_exhausted(reason: impl Into<String>) -> Self {
        Self::new(ErrorCode::ResourceExhausted, reason)
    }

    pub fn with_field(mut self, field: impl Into<String>) -> Self {
        self.field = Some(field.into());
        self
    }

    pub fn with_limit(mut self, limit: u64) -> Self {
        self.limit = Some(limit);
        self
    }

    pub fn with_current_revision(mut self, revision: i64) -> Self {
        self.current_revision = Some(revision);
        self
    }

    pub fn with_retryable(mut self, retryable: bool) -> Self {
        self.retryable = retryable;
        self
    }

    pub fn with_message(mut self, message: impl Into<String>) -> Self {
        self.message = Some(message.into());
        self
    }

    /// Maps a transport-level failure from `chat-core` into the domain model.
    pub fn from_core(error: &chat_core::CoreError) -> Self {
        match error {
            chat_core::CoreError::Rpc {
                code,
                message,
                detail,
            } => {
                let error_code = ErrorCode::from_tonic(*code);
                let mut out = Self::new(error_code, "rpc_error").with_message(message.clone());
                if let Some(info) = detail {
                    if !info.reason.is_empty() {
                        out.reason = info.reason.clone();
                    }
                    if !info.field.is_empty() {
                        out.field = Some(info.field.clone());
                    }
                    if info.limit > 0 {
                        out.limit = Some(info.limit);
                    }
                    if info.current_revision > 0 {
                        out.current_revision = Some(info.current_revision);
                    }
                    out.retryable = info.retryable;
                    if !info.action.is_empty() && out.message.is_none() {
                        out.message = Some(info.action.clone());
                    }
                }
                out
            }
            chat_core::CoreError::Transport(_) | chat_core::CoreError::Closed => {
                Self::new(ErrorCode::Unavailable, "transport_unavailable")
                    .with_retryable(true)
                    .with_message(error.to_string())
            }
            chat_core::CoreError::Realtime {
                message, temporary, ..
            } => Self::new(
                if *temporary {
                    ErrorCode::Unavailable
                } else {
                    ErrorCode::Internal
                },
                "realtime_error",
            )
            .with_retryable(*temporary)
            .with_message(message.clone()),
            other => {
                Self::new(ErrorCode::Internal, "internal_error").with_message(other.to_string())
            }
        }
    }

    /// Project back to the protobuf `ErrorInfo` shape for callers that log or
    /// forward it as gRPC status details.
    pub fn to_error_info(&self) -> chat_proto::v1::ErrorInfo {
        chat_proto::v1::ErrorInfo {
            reason: self.reason.clone(),
            field: self.field.clone().unwrap_or_default(),
            retryable: self.retryable,
            limit: self.limit.unwrap_or(0),
            current_revision: self.current_revision.unwrap_or(0),
            ..Default::default()
        }
    }

    pub fn is_conflict(&self) -> bool {
        self.reason == "conflict"
    }
}

impl fmt::Display for DomainError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}:{}", self.code.as_str(), self.reason)?;
        if let Some(field) = &self.field {
            write!(f, " (field={field})")?;
        }
        Ok(())
    }
}

impl std::error::Error for DomainError {}

pub type DomainResult<T> = Result<T, DomainError>;

// Convenience constructors shared by module validation.
pub(crate) fn invalid(field: &str, reason: &str) -> DomainError {
    DomainError::invalid(reason).with_field(field)
}
