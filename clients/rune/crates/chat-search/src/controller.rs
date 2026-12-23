//! Global search state machine/controller, transport-agnostic.
//!
//! Responsibilities:
//! - query validation and backend request scheduling (`SearchEffect::Request`)
//! - latest-wins cancellation: every new query/filter/close bumps a generation,
//!   emits `Cancel` for superseded in-flight requests and ignores stale results
//! - local corpus ranking (always available) merged with backend BM25 hits
//!   while current, falling back to local results on any backend failure
//! - pagination via backend `next_cursor` (`LoadMore`), deduping appended hits
//! - scope/mode/filter state, keyboard selection index, recent searches
//! - `JumpTarget` dispatch for result activation
//!
//! UI and integration layers drain [`SearchState::take_effects`] after each
//! dispatch/frame and fulfil `Request` effects with `SearchRpc::search_messages`
//! (dispatching `Action::BackendResult`), or handle `Cancel` by dropping a
//! cached future/abort handle.

mod backend;
mod dispatch;
mod search;
mod state;
mod types;

pub use types::{DEFAULT_CONTROLLER_LIMIT, SearchAction, SearchEffect, SearchState};

#[cfg(test)]
mod tests;
