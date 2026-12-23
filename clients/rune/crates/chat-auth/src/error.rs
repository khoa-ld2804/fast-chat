//! Stable auth/security error reasons and gRPC `ErrorInfo` mapping.
//!
//! Mirrors `clients/web/src/core/auth/types.ts` (`AuthErrorReason`) plus the
//! server-only reasons in `internal/auth/*.go`; components never print raw
//! codes or server messages.

mod auth;
mod reason;
#[cfg(test)]
mod tests;

pub use auth::{AuthError, format_wait, map_code, map_status};
pub use reason::AuthErrorReason;
