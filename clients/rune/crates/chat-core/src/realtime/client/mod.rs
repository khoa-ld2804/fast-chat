//! Centrifugo realtime worker over WebSocket with binary Protobuf framing.
//!
//! Responsibilities:
//! - mint tokens via `RealtimeService.GetRealtimeToken` (caller supplies an
//!   async fetcher; helper [`fetch_realtime_grant`] uses [`crate::ChatRpc`]),
//! - connect with subprotocol `centrifuge-protobuf` + `cf_protocol=protobuf`,
//! - send `ConnectRequest`, subscribe `user:*`, `room:*`, `project:*` channels,
//! - reply to server pings with an empty `Command` (pong),
//! - decode publication payloads into `chat.v1` events,
//! - reconnect with exponential backoff, refresh tokens before expiry, and
//!   signal `Subscribed` so callers can run RPC catch-up,
//! - honor terminal disconnect/unsubscribe code ranges.

use std::time::Duration;

const SUBPROTOCOL: &str = "centrifuge-protobuf";
const MIN_TOKEN_REFRESH_DELAY: Duration = Duration::from_secs(1);

mod control;
mod grant;
mod protocol;
mod session;
#[cfg(test)]
mod tests;
mod transport;
mod worker;

pub use control::{RealtimeHandle, RealtimeUpdate, RealtimeUpdateReceiver};
pub use grant::{
    RealtimeChannels, RealtimeGrant, RealtimeStatus, fetch_realtime_grant,
    fetch_realtime_grant_with_fallback,
};
pub use protocol::{decode_frame, encode_reply_frame, is_terminal_disconnect_code};
pub use worker::spawn_realtime;
