//! Quota-bounded on-disk cold cache backed by one redb database.
//!
//! Layout under the cache root:
//!
//! ```text
//! cache.redb         single redb 5.x ACID embedded KV database
//! cache.redb.corrupt quarantine copy when the whole database is unreadable
//! ```
//!
//! Tables (`&str` keys, `&[u8]` values, no serde):
//! - `rooms`: room_id -> prost `StoredRoomWire` bytes (messages + seqs)
//! - `meta`: room_id -> prost `StoredRoomWire` bytes (seqs only)
//! - `blobs`: key -> opaque caller bytes (doc/forum/project/search snapshots)
//! - `index`: `"rooms:<id>" | "meta:<id>" | "blobs:<key>"` -> 8-byte LE
//!   write sequence (used for approximate LRU quota eviction)
//!
//! redb handles transactions, checksums, crash recovery and cross-process file
//! locking (default `ConcurrencyMode::ExclusiveWriter`). The page cache is
//! bounded with `Builder::set_cache_size(config.cache_size_bytes)` (default
//! 2 MiB) instead of redb's 1 GiB default. Writes use redb's default
//! `Durability::Immediate`; compaction is explicit via [`DiskCache::prune`] /
//! [`DiskCache::compact`] because redb's copy-on-write layout keeps freed
//! pages inside the file until compaction.

use redb::TableDefinition;

mod cache;
mod config;
mod helpers;
mod kind;
mod maintenance;
mod payloads;
mod storage;
#[cfg(test)]
mod tests;

pub use cache::DiskCache;
pub use config::{
    CacheConfig, CacheUsage, CorruptionPolicy, DEFAULT_CACHE_SIZE_BYTES, DiskCacheConfig,
    PruneReport, default_cache_dir,
};

const DB_FILE: &str = "cache.redb";
const DB_CORRUPT_FILE: &str = "cache.redb.corrupt";
const LOCK_FILE_NAME: &str = "cache.lock"; // legacy custom-engine lock; cleaned on open

pub(super) const ROOMS: TableDefinition<&str, &[u8]> = TableDefinition::new("rooms");
pub(super) const METAS: TableDefinition<&str, &[u8]> = TableDefinition::new("meta");
pub(super) const BLOBS: TableDefinition<&str, &[u8]> = TableDefinition::new("blobs");
pub(super) const INDEX: TableDefinition<&str, &[u8]> = TableDefinition::new("index");
