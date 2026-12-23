//! Error mapping from gRPC/Connect status to app-facing errors.

use chat_proto::v1::ErrorInfo as ProtoErrorInfo;
use prost::Message;
use tonic::{Code, Status};

/// Decoded `chat.v1.ErrorInfo` embedded in gRPC status details.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct ErrorInfo {
    pub reason: String,
    pub field: String,
    pub retryable: bool,
    pub retry_after_ms: u32,
    pub limit: u64,
    pub current_revision: i64,
    pub step_up_max_age_s: u32,
    pub provider_id: String,
    pub action: String,
}

impl From<chat_proto::v1::ErrorInfo> for ErrorInfo {
    fn from(value: chat_proto::v1::ErrorInfo) -> Self {
        Self {
            reason: value.reason,
            field: value.field,
            retryable: value.retryable,
            retry_after_ms: value.retry_after_ms,
            limit: value.limit,
            current_revision: value.current_revision,
            step_up_max_age_s: value.step_up_max_age_s,
            provider_id: value.provider_id,
            action: value.action,
        }
    }
}

/// Unified client error across RPC, realtime and local config/storage.
#[derive(Debug, Clone, thiserror::Error)]
pub enum CoreError {
    #[error("configuration error: {0}")]
    Config(String),
    #[error("transport error: {0}")]
    Transport(String),
    #[error("protocol error: {0}")]
    Protocol(String),
    #[error("client closed")]
    Closed,
    #[error("rpc failed ({code:?}): {message}")]
    Rpc {
        code: Code,
        message: String,
        detail: Option<ErrorInfo>,
    },
    #[error("realtime error ({code}): {message}")]
    Realtime {
        code: u32,
        message: String,
        temporary: bool,
    },
}

impl CoreError {
    /// Map a tonic status into a `CoreError::Rpc`, decoding `ErrorInfo` from
    /// gRPC status details when present.
    pub fn from_status(status: Status) -> Self {
        let code = status.code();
        let message = status.message().to_owned();
        let detail = decode_error_info(status.details());
        Self::Rpc {
            code,
            message,
            detail,
        }
    }

    pub fn code(&self) -> Option<Code> {
        match self {
            CoreError::Rpc { code, .. } => Some(*code),
            _ => None,
        }
    }

    /// Machine `reason` from `ErrorInfo`, e.g. `room_not_found`.
    pub fn reason(&self) -> Option<&str> {
        match self {
            CoreError::Rpc {
                detail: Some(detail),
                ..
            } if !detail.reason.is_empty() => Some(&detail.reason),
            _ => None,
        }
    }

    pub fn detail(&self) -> Option<&ErrorInfo> {
        match self {
            CoreError::Rpc { detail, .. } => detail.as_ref(),
            _ => None,
        }
    }

    /// Whether a realtime error is temporary (retry with backoff).
    pub fn is_temporary_realtime(&self) -> bool {
        matches!(
            self,
            CoreError::Realtime {
                temporary: true,
                ..
            }
        )
    }

    /// Whether retrying (with backoff) can succeed, per docs/10 §4:
    /// `Unavailable`/`DeadlineExceeded` are always retryable regardless of the
    /// server's default `ErrorInfo.retryable=false`; `ResourceExhausted`,
    /// `Aborted` and `Internal` only when the server flags them retryable.
    pub fn is_retryable(&self) -> bool {
        match self {
            CoreError::Transport(_) => true,
            CoreError::Rpc { code, detail, .. } => match code {
                Code::Unavailable | Code::DeadlineExceeded => true,
                Code::ResourceExhausted | Code::Aborted | Code::Internal => {
                    detail.as_ref().is_some_and(|detail| detail.retryable)
                }
                _ => false,
            },
            _ => false,
        }
    }

    /// Server-provided retry delay (`ErrorInfo.retry_after_ms`), when set.
    pub fn retry_after_ms(&self) -> Option<u32> {
        match self {
            CoreError::Rpc {
                detail: Some(detail),
                ..
            } if detail.retry_after_ms > 0 => Some(detail.retry_after_ms),
            _ => None,
        }
    }

    pub fn is_unauthenticated(&self) -> bool {
        matches!(self.code(), Some(Code::Unauthenticated))
    }

    /// Session expired: refresh the token once (docs/12 §2.2).
    pub fn is_token_expired(&self) -> bool {
        self.reason() == Some("session_expired")
    }

    /// Token invalid/revoked: clear local session and sign out; do not refresh.
    pub fn requires_logout(&self) -> bool {
        matches!(self.reason(), Some("invalid_token" | "session_revoked"))
    }

    /// Step-up authentication required (sensitive action), not a token expiry.
    pub fn is_step_up_required(&self) -> bool {
        match self.detail() {
            Some(detail) => detail.reason == "step_up_required" || detail.action == "reauth",
            None => false,
        }
    }
}

impl From<Status> for CoreError {
    fn from(status: Status) -> Self {
        Self::from_status(status)
    }
}

/// Decode `ErrorInfo` from a gRPC `grpc-status-details-bin` blob.
///
/// Connect/tonic carry a `google.rpc.Status` whose `details` are `Any`
/// messages; we avoid a hard dependency on google.rpc types by decoding the
/// three known wire fields. Also accepts a bare `chat.v1.ErrorInfo`.
pub fn decode_error_info(details: &[u8]) -> Option<ErrorInfo> {
    if details.is_empty() {
        return None;
    }
    if let Ok(info) = chat_proto::v1::ErrorInfo::decode(details) {
        if !info.reason.is_empty() || !info.field.is_empty() || !info.action.is_empty() {
            return Some(info.into());
        }
    }
    let mut pos = 0usize;
    // google.rpc.Status { 1:int32 code; 2:string message; 3:repeated Any details }
    while pos < details.len() {
        let (tag, next) = read_varint(details, pos)?;
        pos = next;
        let field = tag >> 3;
        let wire = tag & 7;
        match wire {
            0 => {
                let (_, next) = read_varint(details, pos)?;
                pos = next;
            }
            2 => {
                let (len, next) = read_varint(details, pos)?;
                let end = next.checked_add(len as usize)?;
                if end > details.len() {
                    return None;
                }
                let payload = &details[next..end];
                pos = end;
                if field == 3 {
                    if let Some(info) = decode_any_error_info(payload) {
                        return Some(info);
                    }
                }
            }
            1 => pos = pos.checked_add(8)?,
            5 => pos = pos.checked_add(4)?,
            _ => return None,
        }
    }
    None
}

fn decode_any_error_info(any: &[u8]) -> Option<ErrorInfo> {
    let mut pos = 0usize;
    let mut type_url = String::new();
    let mut value: Option<&[u8]> = None;
    while pos < any.len() {
        let (tag, next) = read_varint(any, pos)?;
        pos = next;
        let field = tag >> 3;
        let wire = tag & 7;
        match wire {
            2 => {
                let (len, next) = read_varint(any, pos)?;
                let end = next.checked_add(len as usize)?;
                if end > any.len() {
                    return None;
                }
                let payload = &any[next..end];
                pos = end;
                if field == 1 {
                    type_url = String::from_utf8_lossy(payload).into_owned();
                } else if field == 2 {
                    value = Some(payload);
                }
            }
            0 => {
                let (_, next) = read_varint(any, pos)?;
                pos = next;
            }
            1 => pos = pos.checked_add(8)?,
            5 => pos = pos.checked_add(4)?,
            _ => return None,
        }
    }
    if !type_url.ends_with("chat.v1.ErrorInfo") {
        return None;
    }
    let value = value?;
    ProtoErrorInfo::decode(value).ok().map(ErrorInfo::from)
}

fn read_varint(buf: &[u8], mut pos: usize) -> Option<(u64, usize)> {
    let mut out = 0u64;
    let mut shift = 0u32;
    while pos < buf.len() && shift < 64 {
        let byte = buf[pos];
        pos += 1;
        out |= ((byte & 0x7f) as u64) << shift;
        if byte & 0x80 == 0 {
            return Some((out, pos));
        }
        shift += 7;
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use prost::Message;

    fn status_with_error_info(code: Code, message: &str, info: &ProtoErrorInfo) -> Status {
        let any = encode_len_delimited(1, b"type.googleapis.com/chat.v1.ErrorInfo")
            .into_iter()
            .chain(encode_len_delimited(2, &info.encode_to_vec()))
            .collect::<Vec<_>>();
        let status = encode_varint_field(1, code as u64)
            .into_iter()
            .chain(encode_len_delimited(2, message.as_bytes()))
            .chain(encode_len_delimited(3, &any))
            .collect::<Vec<_>>();
        Status::with_details(code, message, status.into())
    }

    #[test]
    fn maps_basic_status_codes_and_retryability() {
        let err = CoreError::from_status(Status::unauthenticated("nope"));
        assert!(err.is_unauthenticated());
        // Unknown unauthenticated without reason is neither expiry nor logout.
        assert!(!err.is_token_expired());
        assert!(!err.requires_logout());
        assert!(!err.is_retryable());
        assert!(CoreError::from_status(Status::unavailable("down")).is_retryable());
        assert!(CoreError::from_status(Status::deadline_exceeded("slow")).is_retryable());
        assert!(
            CoreError::from_status(Status::permission_denied("no")).code()
                == Some(Code::PermissionDenied)
        );
        for code in [
            Code::ResourceExhausted,
            Code::Aborted,
            Code::Internal,
            Code::Unknown,
        ] {
            assert!(!CoreError::from_status(Status::new(code, "x")).is_retryable());
        }
    }

    #[test]
    fn retryable_matrix_respects_error_info() {
        // Go core attaches ErrorInfo with retryable=false by default.
        let unavailable = CoreError::from_status(status_with_error_info(
            Code::Unavailable,
            "storage down",
            &ProtoErrorInfo {
                reason: "storage_unavailable".into(),
                retryable: false,
                retry_after_ms: 1500,
                ..Default::default()
            },
        ));
        assert!(unavailable.is_retryable());
        assert_eq!(unavailable.retry_after_ms(), Some(1500));

        let deadline = CoreError::from_status(status_with_error_info(
            Code::DeadlineExceeded,
            "slow",
            &ProtoErrorInfo {
                reason: "timeout".into(),
                retryable: false,
                ..Default::default()
            },
        ));
        assert!(deadline.is_retryable());

        let rate = CoreError::from_status(status_with_error_info(
            Code::ResourceExhausted,
            "slow down",
            &ProtoErrorInfo {
                reason: "rate_limited".into(),
                retryable: false,
                retry_after_ms: 900,
                ..Default::default()
            },
        ));
        assert!(!rate.is_retryable());
        assert_eq!(rate.retry_after_ms(), Some(900));

        let rate_retry = CoreError::from_status(status_with_error_info(
            Code::ResourceExhausted,
            "retry",
            &ProtoErrorInfo {
                reason: "overloaded".into(),
                retryable: true,
                ..Default::default()
            },
        ));
        assert!(rate_retry.is_retryable());
        assert_eq!(rate_retry.retry_after_ms(), None);

        let aborted = CoreError::from_status(status_with_error_info(
            Code::Aborted,
            "conflict",
            &ProtoErrorInfo {
                reason: "conflict".into(),
                retryable: true,
                ..Default::default()
            },
        ));
        assert!(aborted.is_retryable());
        assert!(!CoreError::from_status(Status::invalid_argument("bad")).is_retryable());
    }

    #[test]
    fn token_expiry_and_logout_classification() {
        let expired = CoreError::from_status(status_with_error_info(
            Code::Unauthenticated,
            "expired",
            &ProtoErrorInfo {
                reason: "session_expired".into(),
                ..Default::default()
            },
        ));
        assert!(expired.is_token_expired());
        assert!(!expired.requires_logout());
        assert!(!expired.is_step_up_required());

        for reason in ["invalid_token", "session_revoked"] {
            let err = CoreError::from_status(status_with_error_info(
                Code::Unauthenticated,
                "revoked",
                &ProtoErrorInfo {
                    reason: reason.into(),
                    ..Default::default()
                },
            ));
            assert!(err.requires_logout());
            assert!(!err.is_token_expired());
        }

        let step_up = CoreError::from_status(status_with_error_info(
            Code::FailedPrecondition,
            "step up",
            &ProtoErrorInfo {
                reason: "step_up_required".into(),
                action: "reauth".into(),
                step_up_max_age_s: 300,
                ..Default::default()
            },
        ));
        assert!(step_up.is_step_up_required());
        assert!(!step_up.is_token_expired());
        assert!(!step_up.requires_logout());
    }

    #[test]
    fn decodes_connect_error_info_from_google_rpc_status_details() {
        let info = chat_proto::v1::ErrorInfo {
            reason: "room_not_found".into(),
            field: "room_id".into(),
            current_revision: 7,
            action: "resubscribe".into(),
            ..Default::default()
        };
        // Any { 1: type_url, 2: value }
        let any = encode_len_delimited(1, b"type.googleapis.com/chat.v1.ErrorInfo")
            .into_iter()
            .chain(encode_len_delimited(2, &info.encode_to_vec()))
            .collect::<Vec<_>>();
        // google.rpc.Status { 1: code=5, 2: message, 3: any }
        let status = encode_varint_field(1, 5)
            .into_iter()
            .chain(encode_len_delimited(2, b"room not found"))
            .chain(encode_len_delimited(3, &any))
            .collect::<Vec<_>>();
        let decoded = decode_error_info(&status).expect("error info");
        assert_eq!(decoded.reason, "room_not_found");
        assert_eq!(decoded.field, "room_id");
        assert_eq!(decoded.current_revision, 7);
        assert_eq!(decoded.action, "resubscribe");

        let err = CoreError::Rpc {
            code: Code::NotFound,
            message: "room not found".into(),
            detail: Some(decoded),
        };
        assert_eq!(err.reason(), Some("room_not_found"));
        assert!(!err.is_retryable());
    }

    #[test]
    fn also_accepts_bare_error_info() {
        let info = chat_proto::v1::ErrorInfo {
            reason: "invalid_token".into(),
            ..Default::default()
        };
        let decoded = decode_error_info(&info.encode_to_vec()).unwrap();
        assert_eq!(decoded.reason, "invalid_token");
    }

    fn encode_varint_field(field: u64, value: u64) -> Vec<u8> {
        let mut out = encode_varint((field << 3) | 0);
        out.extend(encode_varint(value));
        out
    }

    fn encode_len_delimited(field: u64, data: &[u8]) -> Vec<u8> {
        let mut out = encode_varint((field << 3) | 2);
        out.extend(encode_varint(data.len() as u64));
        out.extend_from_slice(data);
        out
    }

    fn encode_varint(mut value: u64) -> Vec<u8> {
        let mut out = Vec::new();
        loop {
            let mut byte = (value & 0x7f) as u8;
            value >>= 7;
            if value != 0 {
                byte |= 0x80;
            }
            out.push(byte);
            if value == 0 {
                return out;
            }
        }
    }
}
