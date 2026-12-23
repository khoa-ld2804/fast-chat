//! Pure optimistic Forum state transitions + action dispatch.
//!
//! Mirrors `clients/web/src/core/forum/state.ts` against proto
//! `ForumService` semantics. RPC transport lives in `rpc.rs`; UI calls
//! [`ForumState::dispatch`] and applies server results with `ack_*` / `fail_*`
//! (or [`ForumState::restore_snapshot`] for multi-field rollback).

mod accessors;
mod comment_ops;
mod comments;
mod dispatch;
mod feed;
mod model;
mod posts;
mod votes;

pub use model::{ForumAction, ForumEffect, ForumInitOptions, ForumState, new_client_id};
