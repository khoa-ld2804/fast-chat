//! Version / idempotency / error helpers for PM writes (docs/13 §5, §10).
//! Mirrors `clients/web/src/core/projects/version.ts`.

mod error;
mod ids;
mod outbox;
mod reconcile;
#[cfg(test)]
mod tests;

pub use error::{ProjectError, project_error_code};
pub use ids::{CLIENT_REQUEST_ID_MAX, entity_key, format_task_key, new_client_request_id};
pub use outbox::{
    FailAction, OutboxEntry, OutboxPayload, complete_outbox, enqueue_outbox, fail_outbox,
    mark_outbox_in_flight,
};
pub use reconcile::{VersionCheck, check_base_version, reconcile_versioned};
