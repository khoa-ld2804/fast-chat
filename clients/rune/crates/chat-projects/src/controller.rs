//! Pure PM state + action controller (no transport, no DOM).
//!
//! Integration contract:
//! - call `ProjectsState::apply_action(action)` for UI/realtime/ack actions,
//! - call `ProjectApi` async methods for RPCs (see `api.rs`), then apply the
//!   result with `ApplyProjects` / `ApplyProjectView` / `ApplyTasks` etc.,
//! - optimistic moves enqueue an `OutboxEntry` with a stable
//!   `client_request_id`; use `AckMove` / `RejectMove` to converge.

mod action;
mod events;
mod moves;
mod outbox;
mod runtime;
mod state;
#[cfg(test)]
mod tests;
mod types;
mod workspace;

pub use crate::selectors::ProjectViewKind;
pub use types::{
    ConflictNotice, Overlay, ProjectWorkspace, ProjectsAction, ProjectsCommand, ProjectsDrafts,
    ProjectsRoute, ProjectsState,
};
