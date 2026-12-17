# 03 — Data Model, Durability, Ordering

## 1. Store split

| Data | Store | Truth |
|---|---|---|
| users, identities, sessions, rooms, memberships, read states, attachments metadata, push tokens | Metadata DB (Postgres baseline; SQLite dev/test) | authoritative; session cache is derived |
| room messages/events | Message log (WAL + snapshots per core shard) | authoritative; hot cache is derived |
| blobs | S3-compatible object storage | authoritative for bytes; metadata row references object key |
| Centrifugo history/presence | Centrifugo memory engine | ephemeral, optimization only |

## 2. Metadata schema (baseline Postgres DDL sketch)

```sql
users(id text PK, handle text UNIQUE NOT NULL, display_name text NOT NULL,
      avatar_url text, created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL);
identities(provider text, subject text, user_id text REFERENCES users,
           email text, created_at timestamptz, PRIMARY KEY(provider, subject));
sessions(id text PK, user_id text NOT NULL REFERENCES users, device_id text NOT NULL,
         token_hash bytea UNIQUE NOT NULL, created_at timestamptz NOT NULL,
         expires_at timestamptz NOT NULL, last_used_at timestamptz NOT NULL,
         revoked_at timestamptz, superseded_at timestamptz,
         user_agent text, ip inet);
rooms(id text PK, kind smallint NOT NULL, name text, topic text,
      owner_id text REFERENCES users, direct_key text UNIQUE,  -- hash(sorted member ids) for DM dedupe
      last_seq bigint NOT NULL DEFAULT 0, last_activity_at timestamptz NOT NULL,
      created_at timestamptz NOT NULL);
room_members(room_id text REFERENCES rooms, user_id text REFERENCES users,
             role smallint NOT NULL, joined_at timestamptz NOT NULL,
             PRIMARY KEY(room_id, user_id));
read_states(room_id text, user_id text, last_read_seq bigint NOT NULL,
            updated_at timestamptz NOT NULL, PRIMARY KEY(room_id, user_id));
attachments(id text PK, uploader_id text NOT NULL, room_id text, object_key text NOT NULL,
            filename text NOT NULL, content_type text NOT NULL, size bigint NOT NULL,
            status smallint NOT NULL,  -- pending|ready|deleted
            created_at timestamptz NOT NULL, completed_at timestamptz);
push_tokens(token text PK, user_id text NOT NULL, device_id text NOT NULL,
            platform smallint NOT NULL, created_at timestamptz NOT NULL);
```

- IDs: UUIDv7 strings (time-ordered) for users, sessions, rooms, messages, attachments, client_message_id. Room ids random UUIDv7.
- Reads: `MarkRead` updates `read_states` with `GREATEST(last_read_seq, new)`; unread count for ListRooms = `rooms.last_seq - COALESCE(read_state.last_read_seq, 0)`; `rooms.last_seq` updated asynchronously/on commit batch (also derivable from shard hot state; cache).
- Room membership cache in core: LRU keyed room_id → member set + version; invalidate on membership writes; fallback to DB on miss. Single-node v1 can hold all memberships in memory (bounded by config) with write-through updates.
- `last_seq` truth lives in message log; rooms.last_seq is a denormalized cache updated after commit and rebuilt on startup from log replay before serving.

## 3. Message log design

### 3.1 Sharding
- N shards = configurable power of two (default 64 or 2×GOMAXPROCS, benchmark later). `shard = hash(room_id) % N`.
- Each shard has exactly one writer goroutine/thread owning mutable state for its rooms: `map[room_id]*RoomState`, `wal *SegmentWriter`, sequence counters. All log records + cache updates for a room are serialized by this writer; no locks inside hot path (channel/queue per shard; batch drain).
- This removes cross-room contention; later multi-node can assign shard ownership to nodes.

### 3.2 Logical record

Protobuf `LogRecord` (internal, versioned):
```
message LogRecord {
  uint32 version = 1;
  uint64 shard_seq = 2;        // monotonic per shard log, starts 1; assigned at append
  string room_id = 3;
  int64 room_seq = 4;          // monotonic per room, starts 1
  RecordType type = 5;         // ROOM_CREATED, MESSAGE_CREATED, MESSAGE_UPDATED, MESSAGE_DELETED, ROOM_UPDATED, MEMBER_ADDED? (membership stays metadata), SNAPSHOT_MARKER
  bytes payload = 6;           // protobuf Message / Room snapshot as applicable
  int64 created_at_ms = 7;
  string client_message_id = 8;
  string sender_id = 9;
}
```
- On-disk frame: `[u32 length][u32 crc32c of body][body = LogRecord protobuf]`. CRC covers body only; length validated first (max frame limit 1 MiB).
- Segment header magic + format version at segment creation; segment file name `shard-<n>/<first_shard_seq>.seg`; rotation at 64 MiB (configurable).
- Edits/deletes create new records with new `room_seq` and reference target message id; replay applies in order → final state. Delete = tombstone record (payload `{message_id, deleted_at, deleted_by}`); replay retains tombstone (needed for history correctness) until retention purge.

### 3.3 Write pipeline (per shard)
1. Request enters shard queue (bounded; backpressure → `resource_exhausted` if full).
2. Writer validates idempotency (recent client id map), assigns `room_seq` (in-memory current counter for room), constructs record, assigns `shard_seq`.
3. Append bytes to current segment buffer (write syscall) and register a commit waiter.
4. Group commit: flush when batch reaches 256 records OR oldest waiter age ≥ 2 ms (configurable `commit_interval`, `commit_max_batch`), then `fdatasync` segment fd. On success: update in-memory hot state (apply committed records in order), advance committed `shard_seq`, notify waiters (RPC response), enqueue events to publisher queue. On failure: fsync error → mark shard unhealthy, fail waiters with `internal`/`unavailable` (do not ack), stop accepting writes until recovery/reopen; clients retry idempotently.
5. Waiter/RPC ack is sent only after step 4 success in default **durable** mode.

Durability modes (config, default `durable`):
- `durable`: ack after fdatasync group commit. Guarantee: acked messages survive `kill -9` and OS crash on same disk (barring disk cache lies / hardware failure).
- `fast`: ack after `write(2)` to page cache, fsync batched by interval (e.g., 10–50 ms). Loss window ≤ interval on OS/power crash (process crash does not lose). Optional extreme-profile knob; must be documented to users; benchmark separately.
- Data remains consistent after crash because WAL is append-only with CRC frames; recovery stops at first incomplete/corrupt frame and truncates tail.

### 3.4 Hot cache
- Per active room `RoomState`: `last_seq`, ring buffer of last `HOT_MESSAGES` (default 200, configurable) full `Message` protobufs, `client_id → (message_id, room_seq)` LRU/hash for idempotency (default window 1000 entries / 24h, bounded), room metadata minimal.
- Idle rooms may be evicted from memory after configurable idle TTL (e.g., 10 min) provided hot cache has no uncommitted state; state rebuilt from log on demand (GetHistory) and current seq recovered from `room_seq` index/snapshot.
- Memory estimate: Message with 500B text + overhead ≈ 700B–1KB in memory; 10k rooms × 200 messages ≈ 2M msgs ≈ 1.4–2 GB worst-case if all hot. Default caps: max hot rooms (e.g., 5k) + max hot messages per room; LRU evict idle rooms. Sessions: ~300B each; 1M sessions ≈ ~300 MB in Go (hash map overhead incl.) — keep sessions table pruned to active/non-expired; typical much less.
- `last_seq` recovery: snapshot file stores room_id → last_seq map; WAL replay updates. No metadata dependency.

### 3.5 Snapshots & cold segments
- Trigger: every `snapshot_records` (e.g., 100k records) or `snapshot_bytes` (e.g., 128 MiB) per shard, or on graceful shutdown; background writer serializes shard checkpoint: `{shard_seq, created_at, room_id → {room_seq, last N messages, tombstones?}}` protobuf + CRC, written atomically (tmp + fsync + rename). On restart: load latest valid snapshot + replay segments with records > snapshot.shard_seq. Old segments before snapshot can be moved to cold/object storage after snapshot durable (offload policy configurable; default keep them locally until `cold_after_days`).
- Cold/history reads older than hot cache read from segments (local or object store via `MessageLog` adapter); query by room_id + seq range scans record index. v1 may keep a per-shard in-memory sparse index per segment (min/max seq, room index) built at open; optimize later with per-room blocks.
- Snapshot serialization format versioned; unknown fields ignored; snapshot load failure → fall back to previous snapshot / full replay from segment 1 (slow path, logged).

### 3.6 Recovery algorithm
1. Scan segments in order; validate headers/CRC, build in-memory segment index; stop at first invalid/incomplete frame (truncate tail to last valid frame boundary — do not delete segments; quarantine if earlier segment corrupt).
2. Load latest valid snapshot (shard_seq = S).
3. Replay records with shard_seq > S in order, applying to RoomState (skip invalid tail; if record seq doesn't match expected shard_seq+1 → stop, log, quarantine).
4. Verify each room's room_seq continuity where available; rebuild rooms.last_seq and raise to Metadata DB asynchronously (or on-demand before serving; ensure DB update before marking ready).
5. Open new segment after last shard_seq; serve.
6. Measure replay on startup; snapshot cadence keeps RTO bounded.

## 4. Ordering, idempotency, sequencing

- Per-room total order: all durable events (create/edit/delete/room update) assigned `room_seq` by shard writer at append order; group commit preserves order. No cross-room ordering guarantees.
- `room_seq` contiguous per room from 1; gaps impossible in committed log; clients detect transport gaps via out-of-order missing seq.
- `client_message_id`: generated by client (UUIDv7); unique per sender+room logically; core dedupe table in RoomState (recent) and in persisted records replay. Duplicate SendMessage returns original Message with same room_seq/id (no new event/publish).
- `Message.id` generated server-side (UUIDv7). `created_at` server clock at commit; `committed_at_ms` for events. Clock skew across nodes later → single writer per room avoids ordering by clock.
- Edit conflict semantics: last write wins in room_seq order; client sends `EditMessage`; no version precondition in v1 (optional `expected_room_seq` later).
- Read states: per-user monotonic; MarkRead with `up_to_seq` clamped to committed `last_seq`; persisted in metadata DB; broadcast on `user.{id}` channel for multi-device sync.
- Membership changes are metadata writes, not room_seq events; room channel membership for Centrifugo server-side subscriptions is evaluated at WS Connect time; newly added members' WS subscriptions refresh on reconnect / explicit client "resubscribe" (client calls a lightweight gRPC `GetRooms` or handles `room.member.added` user event → reconnect or call Centrifugo `Subscribe`? v1: client gets `user.{id}` event `ROOM_MEMBERSHIP_CHANGED` and reconnects its WS to refresh server-side subscriptions, or core grants client subscribe permission for user's rooms? Simplest v1: on membership changed event client calls `Reconnect` on Centrifugo SDK / full refresh; document.) Alternative: enable client subscriptions with subscribe proxy instead of server-side subs; v1 picks server-side subs + reconnect on membership change (or client subscribe permission via `acl`? Keep doc clear as above).
- Deleting/editing a message older than hot window: writer loads target state from log/index before append; ensure target exists and sender authorized (lookup from WAL replay index or store; message ownership index).

## 5. Delivery guarantees matrix

| Path | Guarantee |
|---|---|
| Write ack (durable mode) | committed to WAL + fsynced; durable across process crash and power loss (assuming honest disk) |
| Write ack (fast mode) | accepted to page cache; loss window ≤ fsync interval on power loss |
| WS publish | at-most-once attempt per event, best-effort async; missed events reconciled via room_seq gap detection + GetHistory; catch-up on subscribe/foreground + periodic visible-room sync |
| History read | reads committed log; linearizable with shard writer (reads routed through/consistent snapshot; v1 read from committed hot state / segments behind committed shard_seq) |
| Centrifugo history/recovery | ephemeral, may reset on restart; never source of truth |
| Session revocation | immediate in-memory; WS connect proxy denies new connections; Centrifugo refresh rejects at next refresh; existing WS may persist until next refresh/connection cycle — v1: core can call Centrifugo `disconnect` API? Optional: `DisconnectUser` via server API on Logout for immediate socket drop; include as v1.1 adapter call. |

## 6. Retention & deletion

- v1 default: keep all messages locally on disk up to disk budget; `cold_after_days` offloads segments to object storage; configurable room retention TTL later (purge deletes segments? log is immutable mixed-room per shard → retention implemented by cold offload + history filter on `created_at`/tombstones; full physical purge is a later compaction job; account deletion = tombstone user + anonymize messages (sender_id → "deleted"), remove identity/session/push rows).
- Document WAL is immutable until compaction; GDPR/erasure noted as open design item (risk R7).

## 7. Failure modes

| Failure | Behavior |
|---|---|
| Core process crash | Restart: verify WAL tail, replay snapshot+WAL; acks only for fsynced records; uncommitted in-flight requests get client timeout/retry (idempotent) |
| fsync error / disk full | Shard enters unhealthy; no acks; RPC `internal`/`resource_exhausted`; operator alert; restart/recover; never silently drop committed guarantees |
| Corrupt WAL frame | Stop at last valid frame; quarantine trailing bytes; log alert; possible loss of only un-acknowledged tail |
| Centrifugo down | Writes unaffected; publish retries queued; realtime paused; clients reconnect with backoff; history catch-up converges |
| Metadata DB down | Existing sessions serve from cache for reads? writes needing membership/room/read state fail `unavailable`; keep cache fallback read-only for memberships if loaded; login/refresh unavailable |
| Session cache lost (process restart) | Reloaded from DB at startup before ready |
| Client offline | On return: reconnect WS + catch-up GetHistory per room; optimistic pending sends retried with same client_message_id |
| Duplicate send after timeout | Idempotency map returns original committed message |

## 8. Multi-node seams (not v1)

- Shards assigned to core nodes (shard ownership map); RPC router forwards to owner (internal gRPC) or clients use consistent hash at edge.
- Metadata DB becomes shared Postgres; session store becomes DB/Redis-backed with local LRU.
- Centrifugo Redis engine for cross-node WS fan-out; core publishes to local/any Centrifugo server API.
- Log replication per shard (primary + quorum replicas) for HA; RPO/RTO specified later.
- Until then: single-node deployment; documented downtime for deploy/upgrade.
