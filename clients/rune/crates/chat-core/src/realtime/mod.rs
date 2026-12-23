//! Centrifugo realtime client (binary Protobuf over WebSocket).
//!
//! Entry points:
//! - [`spawn_realtime`] + [`RealtimeHandle`] for the background worker.
//! - [`fetch_realtime_grant`] to mint tokens through `ChatRpc`.
//! - [`decode_publication`] `RealtimeEvent` typed view of payloads.
//! - [`channels`] naming/limits matching the web client and proto contract.

pub mod channels;
mod client;
mod event;
pub mod protocol;

pub use channels::{
    ChannelScope, MAX_SUBSCRIBED_PROJECTS, MAX_SUBSCRIBED_ROOMS, normalize_ids, parse_channel,
    project_channel, room_channel, session_channels, user_channel,
};
pub use client::{
    RealtimeChannels, RealtimeGrant, RealtimeHandle, RealtimeStatus, RealtimeUpdate,
    RealtimeUpdateReceiver, decode_frame, encode_reply_frame, fetch_realtime_grant,
    fetch_realtime_grant_with_fallback, is_terminal_disconnect_code, spawn_realtime,
};
pub use event::{RealtimeEvent, decode_publication};
