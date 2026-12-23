//! Search error taxonomy mapped from contract validation and gRPC statuses.

use chat_core::CoreError;

/// Errors surfaced by validation, the RPC backend, and the controller.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SearchError {
    EmptyQuery,
    QueryTooLong,
    /// Backend parser rejected the query syntax (ParadeDB parse errors).
    InvalidQuery(String),
    InvalidLimit,
    InvalidCursor,
    Unauthenticated,
    /// Storage/transport failure; callers fall back to the local corpus.
    Unavailable(String),
    /// Other RPC/status failure (invalid argument not covered above, internal).
    Other(String),
}

impl SearchError {
    /// Stable machine reason (`docs/10` §3.12 names where defined).
    pub fn reason(&self) -> &'static str {
        match self {
            Self::EmptyQuery => "empty_query",
            Self::QueryTooLong => "query_too_long",
            Self::InvalidQuery(_) => "invalid_query",
            Self::InvalidLimit => "invalid_limit",
            Self::InvalidCursor => "invalid_cursor",
            Self::Unauthenticated => "unauthenticated",
            Self::Unavailable(_) => "storage_unavailable",
            Self::Other(_) => "search_failed",
        }
    }

    pub fn message(&self) -> String {
        match self {
            Self::EmptyQuery => "query is required".into(),
            Self::QueryTooLong => "query must be at most 256 characters".into(),
            Self::InvalidQuery(detail) if !detail.is_empty() => detail.clone(),
            Self::InvalidQuery(_) => "invalid search query".into(),
            Self::InvalidLimit => "limit must be 1..50".into(),
            Self::InvalidCursor => "invalid search cursor".into(),
            Self::Unauthenticated => "unauthenticated".into(),
            Self::Unavailable(detail) => detail.clone(),
            Self::Other(detail) => detail.clone(),
        }
    }

    pub fn is_unavailable(&self) -> bool {
        matches!(self, Self::Unavailable(_))
    }

    pub fn is_validation(&self) -> bool {
        matches!(
            self,
            Self::EmptyQuery
                | Self::QueryTooLong
                | Self::InvalidQuery(_)
                | Self::InvalidLimit
                | Self::InvalidCursor
        )
    }

    /// Map a `chat_core::CoreError` (tonic status decoded by `chat-core`).
    pub fn from_core(err: &CoreError) -> Self {
        match err {
            CoreError::Rpc {
                code,
                message,
                detail,
            } => {
                use tonic::Code;
                let reason = detail.as_ref().map(|d| d.reason.as_str()).unwrap_or("");
                match (code, reason) {
                    (Code::Unauthenticated, _) => Self::Unauthenticated,
                    (Code::InvalidArgument, "empty_query") => Self::EmptyQuery,
                    (Code::InvalidArgument, "query_too_long") => Self::QueryTooLong,
                    (Code::InvalidArgument, "invalid_query") => Self::InvalidQuery(message.clone()),
                    (Code::InvalidArgument, "invalid_limit") => Self::InvalidLimit,
                    (Code::InvalidArgument, "invalid_cursor") => Self::InvalidCursor,
                    (Code::Unavailable, _)
                    | (Code::DeadlineExceeded, _)
                    | (Code::ResourceExhausted, _) => Self::Unavailable(if message.is_empty() {
                        "storage unavailable".into()
                    } else {
                        message.clone()
                    }),
                    _ => Self::Other(format!("{code:?}: {message}")),
                }
            }
            CoreError::Transport(_) | CoreError::Protocol(_) | CoreError::Closed => {
                Self::Unavailable(err.to_string())
            }
            CoreError::Config(_) => Self::Other(err.to_string()),
            CoreError::Realtime { message, .. } => Self::Unavailable(message.clone()),
        }
    }
}

impl std::fmt::Display for SearchError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}: {}", self.reason(), self.message())
    }
}

impl std::error::Error for SearchError {}

impl From<CoreError> for SearchError {
    fn from(err: CoreError) -> Self {
        Self::from_core(&err)
    }
}
