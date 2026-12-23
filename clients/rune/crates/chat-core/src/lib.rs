//! Shared native-core contract for Fast Chat (Rune desktop + mobile).
//!
//! - [`config`] — backend endpoints (Go core `:58080`, Centrifugo
//!   `ws://...:58000/connection/websocket`, RustFS presigned uploads).
//! - [`session`] — opaque bearer-token session state persisted via
//!   [`chat_platform::SecretStore`].
//! - [`rpc`] — tonic/grpc unary clients generated from `proto/chat/v1/*.proto`
//!   (ConnectRPC's Connect-go server speaks the same gRPC protocol over h2c).
//! - [`realtime`] — Centrifugo client protocol over WebSocket using **binary
//!   Protobuf** framing, subscriptions, reconnect, token refresh and catch-up
//!   triggers.
//! - [`store`] — deterministic room/message/read/pending-send state keyed by
//!   `room_seq`.

pub mod config;
pub mod error;
pub mod realtime;
pub mod rpc;
pub mod session;
pub mod store;

pub use chat_proto::v1 as proto;
pub use config::{AppConfig, RealtimeConfig};
pub use error::{CoreError, ErrorInfo};
pub use rpc::{AuthInterceptor, ChatRpc};
pub use session::{SessionManager, SessionState, StoredSession};
pub use store::{ChatStore, PendingSend, StoreApply};

/// Interval suggested by the core for realtime token refresh (docs/02:
/// short-lived Centrifugo tokens, `CENTRIFUGO_TOKEN_TTL=10m`).
pub const DEFAULT_TOKEN_REFRESH_MARGIN: std::time::Duration = std::time::Duration::from_secs(60);
