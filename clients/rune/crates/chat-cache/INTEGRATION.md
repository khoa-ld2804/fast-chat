# chat-cache

Bounded local disk cache + compact ring buffers for Rune cold data.
Disk storage uses **redb 5.0.1** (pure-Rust ACID embedded KV, MIT/Apache,
MSRV 1.90, `std` feature only; its only dependency is target `libc`). Room
payloads use prost; ring buffers are stdlib.

## What to spill (and what not)

Measured/estimated baseline (see Benchmarks):

- In-memory room cost in `ChatStore`: `BTreeMap<seq, Message>` + `HashMap<id,
  seq>` + protobuf `Message` allocations ≈ **770 B/message** for 400 B text
  (≈154 KiB per 200-message room).
- Disk payload for the same room: **≈87 KiB** (prost binary, 2× smaller than
  estimated RAM); cold rooms cost no persistent RSS once evicted.
- Active room stays fully in memory for frame-rate UI access.
- Worth spilling:
  - **Cold room pages** (`store_room`/`get_room`): messages + `last_seq` +
    `read_seq`. Target ≤100 ms active cached-room load; measured ~0.08 ms warm,
    ~0.12 ms after reopening the DB.
  - **Per-room `last_seq`/`read_seq` metadata** (`save_meta`/`load_meta`/
    `all_meta`): ~50–70 B per room, keeps unread/read state across cold
    eviction and boot without network.
  - **Generic cold snapshots** (`put_blob`/`get_blob`): docs (`DocState`),
    forum post pages, project/workspace lists, search corpus. JSON bytes from
    the existing controllers are fine.
- Not worth spilling / out of scope:
  - Rune/GPU floor, ephemeral typing/presence, UI state.
  - Secrets/tokens: **never** stored here (tokens stay in
    `chat_platform::SecretStore`).
  - Pending sends/drafts/session metadata: docs/04 lists them in the local
    cache schema, but current native client keeps pending sends in memory and
    drafts in UI state. They are small; if persistence is needed later they can
    be added as generic blobs (`drafts-<user>`), still excluding tokens.

## Storage format (redb, no hand-rolled KV)

Single database file `<root>/cache.redb`; dir `0700` / DB file `0600` on Unix
(chmod after create; Windows uses normal ACLs). No custom frame/magic/CRC
layer: redb provides page checksums, ACID transactions, crash recovery and
exclusive file locking (`ConcurrencyMode::ExclusiveWriter`, its default).

Tables (`TableDefinition<&str, &[u8]>`; strings and raw bytes only):

| Table | Key | Value |
| --- | --- | --- |
| `rooms` | room_id | prost `StoredRoomWire` (room_id, last_seq, read_seq, messages) |
| `meta` | room_id | prost `StoredRoomWire` (same fields, messages empty) |
| `blobs` | blob key | opaque caller bytes |
| `index` | `"rooms:<id>"`, `"meta:<id>"`, `"blobs:<key>"` | 16 bytes LE: `write_seq u64 \|\| payload_len u64` |

- Codec (`src/codec.rs`): prost only, validates key-safe ids (1..=128 ASCII
  `[A-Za-z0-9._-]`, no leading `.`), `0 <= read_seq <= last_seq`, message count
  cap, non-empty unique message ids, positive unique `room_seq`, matching
  `room_id`; sorts messages by `room_seq` on encode/decode. Wire tag numbers
  are part of the on-disk format and must not be renumbered.
- redb config: `Builder::new().set_cache_size(config.cache_size_bytes)
  .set_check_integrity_on_open(true)`. Default page cache **2 MiB**
  (`DEFAULT_CACHE_SIZE_BYTES`, configurable via `CacheConfig::cache_size_bytes`
  / alias `DiskCacheConfig`), overriding redb's 1 GiB default. Integrity
  check on open makes tampered/truncated files return an error (redb's plain
  open may panic on tampered files) at ~7 ms open cost for an empty DB.
- Durability: redb default `Durability::Immediate` (fsync per write); measured
  ~1.5 ms per room write. Fine for room-switch spills; this is not a hot
  per-message path.
- Quota: logical payload bytes tracked in `index`; after each write one redb
  write transaction inserts/replaces the payload, updates `index`, and evicts
  least-recently-used entries (recency = max of write sequence and an
  in-memory read-recency overlay, so reads do not commit) until total payload
  ≤ `max_bytes` and each category ≤ `max_rooms`. Evicting a room page also
  removes its `meta` row. The just-written entry (and its meta) is protected.
- Compaction: redb is copy-on-write, so overwrites/evictions leave freed pages
  in the file. `prune()` (called on open and explicitly) compacts
  (`CompactionMode::Maximum`, up to 4 passes) when `cache.redb` exceeds
  `2 * max_bytes + max(max_bytes / 4, 512 KiB)`. Steady-state file size is
  roughly **2× logical payload** because redb keeps two COW regions; tiny DBs
  have a ~400 KiB base footprint.
- Corruption handling:
  - Unreadable/corrupt/truncated DB on open → `CorruptionPolicy::Quarantine`
    renames it to `<root>/cache.redb.corrupt` (replacing any prior copy) and
    starts fresh; `Delete` removes it (and any stale quarantine) and recreates.
  - Invalid payload in a valid DB (bad protobuf, room-id mismatch, message cap
    mismatch, oversized value) → row + index removed and
    `Err(CacheError::Corrupt(_))` returned; callers treat it as a miss.
    `all_meta()` skips/removes bad metadata rows.
  - `clear()` wipes all tables via one transaction, clears the read overlay and
    removes any `cache.redb.corrupt`.
- Migration: opens remove a stale legacy `cache.lock` file from the previous
  custom-engine prototype; old per-entry files (`rooms/`, `meta/`, `blobs/`)
  are ignored (pre-release only).
- Concurrency: threads share `&DiskCache` (internal `Mutex<Inner>` around the
  DB handle + read overlay); redb's exclusive file lock rejects a second writer
  handle/process with `CacheError::Backend("cache database is already open...")`.
  If multi-process writers are ever needed, redb supports
  `ConcurrencyMode::MultiWriter` (not enabled; single app process assumed).

### Tradeoffs / caveats

- redb gives real ACID transactions, checksums, recovery and locking without
  custom file code; costs: larger binary/deps (see table), ~1.5 ms durable
  write, ~400 KiB minimum file, ~2× quota file footprint under live data, and
  compaction pauses (~100 ms for a 4 MiB-scale DB) when reclaiming churned
  free pages. `Database::compact` is explicit; no background auto-compaction
  beyond `prune()`/open.
- No SQL/secondary indexes; all lookups are by exact room/blob key. Full-text
  or row-level queries (e.g. pending outbox/drafts) would need extra tables or
  a separate SQLite layer; generic blobs cover cold snapshots meanwhile.
- Encryption at rest is **out of scope** (relies on OS user permissions +
  full-disk encryption). Tokens/secrets are never accepted or stored by this
  crate; blobs are opaque, so callers must not put tokens/passwords/grants in
  them. Cached messages are user content and may contain presigned attachment
  URLs — exclude from backups if that matters and clear on logout.

## API (unchanged for existing callers)

Existing `app.rs` integration compiles unchanged (`DiskCache::open_with_config`,
`CacheConfig { max_bytes, max_entry_bytes, max_messages_per_room, max_rooms,
..Default::default() }`, `all_meta`, `store_room`, `save_meta`, `get_room`,
`clear`). New items are additive: `CacheConfig::cache_size_bytes`,
`DiskCache::compact()`, `DiskCache::database_path()`, `CacheUsage::db_file_bytes`,
`DiskCacheConfig` alias, `MAX_META_ENTRY_BYTES`, `validate_key`.

```rust
use chat_cache::{
    CacheConfig, CacheError, CorruptionPolicy, DiskCache, RoomSnapshot,
    StoredRoomMeta, default_cache_dir,
};

let cache = DiskCache::open(default_cache_dir())?; // or open_with_config(root, cfg)
cache.store_room(&RoomSnapshot::new("r-general", last_seq, read_seq, messages))?;
match cache.get_room("r-general") {
    Ok(Some(snap)) => { /* paint cached page, then fetch > snap.last_seq */ }
    Ok(None) => { /* miss */ }
    Err(CacheError::Corrupt(_)) => { /* row removed; refetch */ }
    Err(_) => { /* treat as miss */ }
}
cache.save_meta(&StoredRoomMeta { room_id: "r1".into(), last_seq, read_seq })?;
let metas = cache.all_meta()?;
cache.remove_room("r-deleted")?;

cache.put_blob("doc-r1", json_bytes)?;
let doc = cache.get_blob("doc-r1")?;
cache.remove_blob("doc-r1")?;

let usage = cache.usage()?;   // logical bytes/counts + db_file_bytes
let report = cache.prune()?;  // quota + conditional compaction
cache.compact()?;             // force redb compaction
cache.clear()?;               // logout: wipe tables + quarantine copy
```

Ring buffers unchanged (`RingBuffer`/`SeqRing` with `RingPush { evicted,
rejected }`, count + byte budget, strict increasing seq for `SeqRing`).

## Integration steps (already wired in app.rs; remaining work none required)

Owned files were not edited by this crate. Existing handoff hooks in `app.rs`
now work as-is:

1. `app.rs::open_cold_cache` opens `DiskCache::open_with_config(default_cache_dir(),
   CacheConfig { max_bytes: 8<<20, max_entry_bytes: 1<<20,
   max_messages_per_room: 200, max_rooms: 64, ..Default })`, seeds read state
   from `all_meta()`.
2. `spill_cold_room` snapshots the leaving room via `store_room` + `save_meta`
   and drops it from `ChatStore`; `load_cold_room` calls `get_room` and
   restores via `restore_cached_room`; errors are treated as miss/network load.
3. Logout/`SESSION_REVOKED` calls `clear_cold_cache` → `clear()`.

Optional next steps: call `cache.prune()` periodically after heavy room churn
if file growth matters (writes already enforce the logical quota); use
`put_blob`/`get_blob` for doc/forum/project/search cold snapshots; keep cache
I/O off the UI frame loop (redb writes are durable ~1.5 ms, opens ~7–13 ms).

## Benchmarks

Run: `cargo test -p chat-cache --offline` (25 tests, ~3.3 s) and
`cargo bench -p chat-cache --offline --bench cache_bench` (temp dir under
`/tmp/opencode/chat-cache-bench`, cleaned up). Recorded on this Linux dev
machine (release bench profile):

| Measurement | redb 5.0.1 (this revision) | previous custom files |
| --- | --- | --- |
| 200 msgs / 24 KB text payload | 34,010 B (41.7% overhead over text) | 34,030 B framed |
| encode / decode | 65 µs / 61 µs (502 / 528 MB/s) | ~124 µs / ~121 µs |
| `store_room` (33.6 KB, durable commit + quota) | mean 1.48 ms, p95 1.86 ms | mean 0.23 ms |
| `get_room` warm | mean 77 µs, p95 108 µs, max 136 µs | mean 138 µs, p95 151 µs |
| `get_room` after closing/reopening DB | mean 83 µs, p95 122 µs; open 6.8 ms | n/a (same process) |
| 32 KiB blob put / get | 1.37 ms / 4.6 µs | 0.12 ms / 73 µs |
| RSS, 60 sequential cold reads (2.4 MB text, dropped each loop) | delta **0 kB** with 2 MiB page cache and with 0 cache | delta 0 kB |
| 1000 rooms / 100k msgs fill, 4 MiB logical quota | 1.76 s (durable per-write commits), 511 rooms cached, logical 4,188,667 B ≤ quota, DB file 8,916,992 B (≈2.1× logical), prune no-op 1.3 ms, reopen 12.8 ms | 0.10 s, 510 rooms, 4,190,670 B on disk |
| 200 overwrites churn (4 MiB quota) | 389 ms; explicit `compact()` 102 ms; DB ~8.4–8.9 MB after reclaim | n/a |
| Memory: 32 rooms × 200 msgs × 400 B text | ~4.8 MiB in `ChatStore` → ~154 KiB active + ~2.6 MiB disk payload; ~4.7 MiB RAM saved | same |
| `SeqRing` 100k pushes, cap 200 / 256 KiB | 214 ns/push incl. construction; 178 ns push-only | 193 / 184 ns |
| Crate code size | chat-cache rlib 1.7 MB, redb rlib ~11 MB (unstripped); bench binary 1.1 MB vs 0.43 MB before (+~0.7 MB incl. redb); app cold-cache test passes | rlib 0.70 MB |

Dependency delta: adds only `redb 5.0.1` and its target `libc` (already present
in `Cargo.lock` via other deps); no rusqlite/C toolchain, no serde.
Target checks: `cargo check -p redb --offline --target aarch64-apple-ios --lib`
passes; `cargo check -p chat-cache --offline --target aarch64-linux-android
--lib` passes. Full `chat-cache` checks for `x86_64-linux-android` and
`aarch64-apple-ios` stop in an existing transitive `cc`-based dependency of
`chat-proto`/tonic (missing NDK clang / Xcode SDK on this machine), not in
redb.

## Known limitations

- Logical quota vs physical DB: redb file is ~2× live payload (two COW regions)
  plus ~400 KiB base; compaction only runs via `prune()`/open threshold or
  explicit `compact()`.
- Writes are durable (fsync) so ~1.5 ms each; batch only if bulk importing.
- Single-writer process lock; no multi-process concurrent writers enabled.
- No SQL queries/full-text index; no encryption at rest; no tokens/secrets.
