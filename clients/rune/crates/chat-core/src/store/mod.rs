//! Deterministic domain/state store for the native client.
//!
//! Semantics mirror the shared client architecture (docs/04 §1.1):
//! - room updates apply only at the exact next `room_seq` (or idempotently
//!   replace an existing seq); gaps signal catch-up instead of applying out of
//!   order,
//! - pending sends live until confirmed by `client_message_id` or failed,
//! - read state, typing (ephemeral, TTL handled by UI), presence and project
//!   access changes are stored explicitly,
//! - values are generated `chat.v1` proto messages (no parallel models).
//!
//! The store is pure (no I/O, no globals) so UI and feature modules can call
//! it from tests and background workers alike.

mod catchup;
mod ephemeral;
mod events;
mod helpers;
mod pending;
mod rooms;
mod state;
#[cfg(test)]
mod tests;
mod types;

pub use state::ChatStore;
pub use types::{PendingSend, StoreApply, StoreLimits};
