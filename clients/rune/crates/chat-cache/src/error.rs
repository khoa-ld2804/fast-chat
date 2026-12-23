//! Error type shared by the disk cache and room codec.

/// Failure to open, read, encode, decode or persist a cache entry.
#[derive(Debug, thiserror::Error)]
pub enum CacheError {
    #[error("cache I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("invalid cache configuration: {0}")]
    InvalidConfig(&'static str),
    #[error("invalid cache key ({kind}): {reason}")]
    InvalidKey {
        kind: &'static str,
        reason: &'static str,
    },
    #[error("invalid cache input: {0}")]
    InvalidInput(&'static str),
    #[error("cache entry too large: {actual} bytes exceeds limit {limit} bytes")]
    TooLarge { actual: usize, limit: usize },
    #[error("corrupt cache data: {0}")]
    Corrupt(&'static str),
    #[error("cache lock poisoned")]
    LockPoisoned,
    #[error("cache backend error: {0}")]
    Backend(String),
}
