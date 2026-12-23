//! Real gRPC integration for every `ProjectService` RPC in
//! `proto/chat/v1/chat.proto` (42 methods) plus `SearchService.SearchTasks`.
//! All calls go through `chat_core::ChatRpc` (shared bearer interceptor +
//! endpoint), with per-call timeout and `ErrorInfo` decoding.

mod commands;
mod core;
mod manifest;
mod rpcs;
#[cfg(test)]
mod tests;

pub use commands::{CommandOutcome, filter_to_list_tasks, filter_to_list_tasks_at};
pub use core::ProjectApi;
pub use manifest::PROJECT_SERVICE_RPCS;
