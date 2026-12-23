//! Bounded local cold-storage building blocks for Rune.
//!
//! Two pieces, both dependency-light:
//!
//! - [`RingBuffer`] / [`SeqRing`] — fixed-capacity ring buffers with an
//!   optional byte budget. They replace unbounded `Vec`/`BTreeMap` growth in
//!   hot paths and support a spill hook: evicted items are returned to the
//!   caller, which can hand them to [`DiskCache::store_room`] off the UI
//!   thread.
//! - [`DiskCache`] — quota-bounded disk cache backed by a single
//!   [redb](https://docs.rs/redb/5.0.1) database file (`<root>/cache.redb`,
//!   pure-Rust ACID embedded KV) for **cold** room message pages plus per-room
//!   `last_seq` / `read_seq` metadata, and generic opaque blobs (document /
//!   forum / project / search snapshots). The active room stays in memory.
//!   redb handles transactions, durability, crash recovery and cross-process
//!   locking; values are stored as prost-encoded room payloads or opaque bytes
//!   with no extra framing layer. The page cache is capped via
//!   `Builder::set_cache_size` ([`CacheConfig::cache_size_bytes`], default
//!   2 MiB) so disk reads cannot grow RSS past that bound.
//!
//! See `INTEGRATION.md` for wiring into `app.rs` and
//! `benches/cache_bench.rs` for measurements.
//!
//! Privacy: the cache never stores session tokens or other secrets. Room
//! messages may still contain user content and presigned attachment URLs; the
//! cache directory is user-private (0700 dir / 0600 file on Unix), must be
//! excluded from backups if that matters, and must be cleared on logout /
//! `SESSION_REVOKED`. Data at rest is not encrypted (OS full-disk encryption
//! or a future key-wrapped layer is out of scope).

pub mod codec;
pub mod disk;
pub mod error;
pub mod ring;

pub use codec::{
    MAX_META_ENTRY_BYTES, MAX_ROOM_MESSAGES_PER_ENTRY, RoomSnapshot, StoredRoomMeta, validate_key,
};
pub use disk::{
    CacheConfig, CacheUsage, CorruptionPolicy, DEFAULT_CACHE_SIZE_BYTES, DiskCache, DiskCacheConfig,
    PruneReport, default_cache_dir,
};
pub use error::CacheError;
pub use ring::{RingBuffer, RingPush, SeqRing};
