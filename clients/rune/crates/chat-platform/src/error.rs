//! Uniform platform adapter errors.

/// Error returned by platform adapters.
#[derive(Debug, thiserror::Error)]
pub enum PlatformError {
    /// The capability is not implemented on this target yet.
    #[error("platform capability unsupported: {0}")]
    Unsupported(&'static str),
    /// OS credential / storage failure.
    #[error("platform storage error: {0}")]
    Storage(String),
    /// User denied the permission request.
    #[error("permission denied: {0}")]
    PermissionDenied(&'static str),
    /// Another instance of the app already owns the lock.
    #[error("another instance is already running")]
    AlreadyRunning,
    /// Operation elapsed its deadline.
    #[error("platform operation timed out")]
    Timeout,
    /// Malformed input (URL, redirect state mismatch, ...).
    #[error("invalid platform input: {0}")]
    InvalidInput(String),
    /// Filesystem / network I/O failure.
    #[error("platform I/O error: {0}")]
    Io(#[from] std::io::Error),
}
