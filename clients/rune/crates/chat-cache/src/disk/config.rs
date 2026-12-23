use std::path::PathBuf;

use crate::codec;
use crate::error::CacheError;

/// Default redb page-cache budget (2 MiB). Bounds RSS growth from disk reads.
pub const DEFAULT_CACHE_SIZE_BYTES: usize = 2 * 1024 * 1024;

/// Cache bounds. Defaults: 128 MiB logical quota, 16 MiB per entry, 200
/// messages per room snapshot, 1024 entries per category (rooms / metas /
/// blobs), 2 MiB redb page cache, quarantine corrupt databases.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CacheConfig {
    /// Logical cap on the sum of stored payload bytes (tracked in `index`).
    pub max_bytes: u64,
    /// Maximum payload size of any single entry (rooms/meta/blob values).
    pub max_entry_bytes: u64,
    /// Maximum messages accepted when loading/storing one room snapshot.
    pub max_messages_per_room: usize,
    /// Maximum cached rooms, metadata records, and blobs (each category).
    pub max_rooms: usize,
    /// redb page-cache budget in bytes (default 2 MiB, `0` allowed by redb).
    pub cache_size_bytes: usize,
    /// What to do with an unreadable database or invalid cached payload.
    pub on_corrupt: CorruptionPolicy,
}

impl Default for CacheConfig {
    fn default() -> Self {
        Self {
            max_bytes: 128 * 1024 * 1024,
            max_entry_bytes: 16 * 1024 * 1024,
            max_messages_per_room: 200,
            max_rooms: 1024,
            cache_size_bytes: DEFAULT_CACHE_SIZE_BYTES,
            on_corrupt: CorruptionPolicy::Quarantine,
        }
    }
}

impl CacheConfig {
    /// Reject nonsensical bounds before opening the cache.
    pub fn validate(&self) -> Result<(), CacheError> {
        if self.max_bytes == 0 {
            return Err(CacheError::InvalidConfig("max_bytes must be > 0"));
        }
        if self.max_rooms == 0 {
            return Err(CacheError::InvalidConfig("max_rooms must be > 0"));
        }
        if self.max_messages_per_room == 0
            || self.max_messages_per_room > codec::MAX_ROOM_MESSAGES_PER_ENTRY
        {
            return Err(CacheError::InvalidConfig(
                "max_messages_per_room must be within 1..=MAX_ROOM_MESSAGES_PER_ENTRY",
            ));
        }
        if self.max_entry_bytes == 0 {
            return Err(CacheError::InvalidConfig(
                "max_entry_bytes must be at least 1 byte",
            ));
        }
        if self.max_entry_bytes > self.max_bytes {
            return Err(CacheError::InvalidConfig(
                "max_entry_bytes must not exceed max_bytes",
            ));
        }
        Ok(())
    }
}

/// Alias matching the integration docs/handoff wording.
pub type DiskCacheConfig = CacheConfig;

/// Action for an unreadable database or invalid cached payload.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CorruptionPolicy {
    /// Rename a corrupt database to `<root>/cache.redb.corrupt` (replacing any
    /// earlier quarantine copy) and start fresh. Invalid individual payloads
    /// are removed from their table. Default.
    Quarantine,
    /// Delete a corrupt database / invalid payload outright.
    Delete,
}

/// Snapshot of cache accounting.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct CacheUsage {
    /// Sum of tracked payload bytes (rooms + meta + blobs).
    pub total_bytes: u64,
    pub max_bytes: u64,
    pub room_bytes: u64,
    pub meta_bytes: u64,
    pub blob_bytes: u64,
    pub room_entries: usize,
    pub meta_entries: usize,
    pub blob_entries: usize,
    /// Current size of `<root>/cache.redb` in bytes (redb file, not quota).
    pub db_file_bytes: u64,
}

/// Result of quota enforcement.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct PruneReport {
    pub removed_rooms: usize,
    pub removed_metas: usize,
    pub removed_blobs: usize,
    pub removed_bytes: u64,
}

impl PruneReport {
    pub fn removed_entries(&self) -> usize {
        self.removed_rooms + self.removed_metas + self.removed_blobs
    }
}

/// Resolve the default cache directory under the app data dir, matching
/// `chat-platform`'s secret store layout (`fastchat-rune`):
/// - Linux/other Unix: `$XDG_DATA_HOME/fastchat-rune/cache` or
///   `$HOME/.local/share/fastchat-rune/cache`
/// - macOS: `$HOME/Library/Application Support/fastchat-rune/cache`
/// - Windows: `%LOCALAPPDATA%\fastchat-rune\cache` (fallback `%APPDATA%`)
/// - fallback: `std::env::temp_dir()/fastchat-rune/cache`
pub fn default_cache_dir() -> PathBuf {
    #[cfg(target_os = "macos")]
    {
        if let Some(home) = std::env::var_os("HOME").filter(|v| !v.is_empty()) {
            return PathBuf::from(home)
                .join("Library")
                .join("Application Support")
                .join("fastchat-rune")
                .join("cache");
        }
    }
    #[cfg(target_os = "windows")]
    {
        if let Some(base) = std::env::var_os("LOCALAPPDATA")
            .filter(|v| !v.is_empty())
            .or_else(|| std::env::var_os("APPDATA").filter(|v| !v.is_empty()))
        {
            return PathBuf::from(base).join("fastchat-rune").join("cache");
        }
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        if let Some(xdg) = std::env::var_os("XDG_DATA_HOME").filter(|v| !v.is_empty()) {
            return PathBuf::from(xdg).join("fastchat-rune").join("cache");
        }
        if let Some(home) = std::env::var_os("HOME").filter(|v| !v.is_empty()) {
            return PathBuf::from(home)
                .join(".local")
                .join("share")
                .join("fastchat-rune")
                .join("cache");
        }
    }
    std::env::temp_dir().join("fastchat-rune").join("cache")
}
