//! Real backend calls for the messaging domain (ConnectRPC/gRPC via
//! [`ChatRpc`]).
//!
//! Every method is a thin, typed wrapper over the generated `chat.v1` client;
//! contract validation that is cheap and synchronous happens in the reducer
//! and is re-checked here where the wire request shape requires it.

use std::collections::{BTreeMap, HashMap};

use chat_core::AppConfig;
use chat_core::proto;
use chat_core::rpc::ChatRpc;
use chat_core::session::timestamp_ms;

use crate::limits::{
    DEFAULT_HISTORY_LIMIT, MAX_HISTORY_LIMIT, MAX_ROOMS_PAGE_SIZE, normalize_history_limit,
    normalize_rooms_page, validate_client_request_id, validate_create_room, validate_emoji,
    validate_history_range, validate_upload,
};
use crate::state::{MessagingError, error_text};
use crate::upload::UploadItem;

/// Result alias for messaging backend operations.
pub type MsgResult<T> = Result<T, MessagingError>;

fn map_status(status: tonic::Status) -> MessagingError {
    MessagingError::from_core(&chat_core::CoreError::from_status(status))
}

/// Typed facade over `ChatRpc` for chat/messaging RPCs.
#[derive(Clone)]
pub struct MessagingBackend {
    rpc: ChatRpc,
    config: AppConfig,
}

/// Result of a paginated `ListRooms` sweep.
#[derive(Debug, Clone, Default)]
pub struct RoomDiscovery {
    pub rooms: Vec<proto::Room>,
    pub read_states: Vec<proto::ReadState>,
}

/// Result of an initial/older/catch-up history call.
#[derive(Debug, Clone, Default)]
pub struct HistoryPage {
    pub messages: Vec<proto::Message>,
    pub has_more: bool,
    pub first_seq: i64,
    pub last_seq: i64,
}

mod attachments;
mod core;
mod messages;
mod read_state;
mod realtime;
mod rooms;
mod workspaces;

/// Upload expiry helper for `CreateUploadResponse.expires_at`.
pub fn upload_expires_at_ms(resp: &proto::CreateUploadResponse) -> i64 {
    timestamp_ms(resp.expires_at.as_ref())
}

/// Helper used by integration adapters to pre-validate a `ListRooms` page
/// size before calling the backend directly.
pub fn validate_rooms_page_size(page_size: u32) -> MsgResult<u32> {
    normalize_rooms_page(page_size, "")
        .map(|(size, _)| size)
        .map_err(MessagingError::from_code)
}

/// Stable header map conversion helper for tests.
pub fn headers_to_btree(headers: &HashMap<String, String>) -> BTreeMap<String, String> {
    headers
        .iter()
        .map(|(k, v)| (k.clone(), v.clone()))
        .collect()
}

/// Human-readable error text for a code (re-export convenience).
pub fn describe_code(code: &str) -> &'static str {
    error_text(code)
}
