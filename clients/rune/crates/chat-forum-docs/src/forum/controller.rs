//! Async Forum controller: bridges [`ForumState`]/[`ForumEffect`] to real
//! `ForumService` RPCs, handles optimistic acknowledgements and rollback.
//!
//! State-level `begin_*`/`ack_*`/`fail_*` remain usable directly (tests and
//! custom sync layers); this controller wires the full request/response flow.

mod client;
mod effects;
mod feed;
mod mutations;
mod remote;

pub use client::{ForumController, ForumRpcClient};
pub use effects::execute_effect_rpc;
pub use remote::ForumRemoteOutcome;
pub use remote::{apply_remote_error, apply_remote_outcome};
