# 03 — Data Model, Durability, Ordering

## 1. Store split

| Data | Store | Truth |
|---|---|---|
| users, identities, sessions, rooms, memberships, read states, attachments metadata, push tokens, forum projections (posts/comments/votes), documents, custom emojis, sticker packs/stickers | Metadata DB (Postgres baseline; SQLite dev/test) | query projection for forum tables; documents/other rows authoritative; session cache is derived |
| room messages/events (incl. forum post/comment/vote records and document update events) | Message log (WAL + snapshots per core shard) | authoritative; hot cache is derived |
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
rooms(id text PK, kind smallint NOT NULL, -- 1 GROUP, 2 DIRECT, 3 FORUM, 4 DOCUMENT
      name text, topic text,
      owner_id text REFERENCES users, direct_key text UNIQUE,  -- hash(sorted member ids) for DM dedupe
      last_seq bigint NOT NULL DEFAULT 0, last_activity_at timestamptz NOT NULL,
      created_at timestamptz NOT NULL);
room_members(room_id text REFERENCES rooms, user_id text REFERENCES users,
             role smallint NOT NULL, joined_at timestamptz NOT NULL,
             PRIMARY KEY(room_id, user_id));
read_states(room_id text, user_id text, last_read_seq bigint NOT NULL,
            updated_at timestamptz NOT NULL, PRIMARY KEY(room_id, user_id));
attachments(id text PK, uploader_id text NOT NULL, room_id text,
            purpose smallint NOT NULL DEFAULT 1,  -- 1 message attachment, 2 custom emoji, 3 sticker, 4 pack icon (room_id NULL for 2–4)
            object_key text NOT NULL,
            filename text NOT NULL, content_type text NOT NULL, size bigint NOT NULL,
            status smallint NOT NULL,  -- pending|ready|deleted
            created_at timestamptz NOT NULL, completed_at timestamptz);
forum_posts(id text PK, room_id text NOT NULL REFERENCES rooms,
            room_seq bigint NOT NULL, author_id text NOT NULL REFERENCES users,
            client_post_id text NOT NULL, title text NOT NULL, body text NOT NULL,
            tags text[] NOT NULL DEFAULT '{}',
            score bigint NOT NULL DEFAULT 0, upvotes integer NOT NULL DEFAULT 0,
            downvotes integer NOT NULL DEFAULT 0, comment_count integer NOT NULL DEFAULT 0,
            pinned boolean NOT NULL DEFAULT false,
            created_at timestamptz NOT NULL, edited_at timestamptz, deleted_at timestamptz,
            UNIQUE(room_id, author_id, client_post_id));
forum_comments(id text PK, room_id text NOT NULL REFERENCES rooms,
               post_id text NOT NULL REFERENCES forum_posts,
               room_seq bigint NOT NULL, author_id text NOT NULL REFERENCES users,
               client_comment_id text NOT NULL,
               parent_comment_id text REFERENCES forum_comments,  -- NULL = root
               depth smallint NOT NULL CHECK (depth BETWEEN 1 AND 8),
               body text NOT NULL,
               score bigint NOT NULL DEFAULT 0, upvotes integer NOT NULL DEFAULT 0,
               downvotes integer NOT NULL DEFAULT 0, reply_count integer NOT NULL DEFAULT 0,
               created_at timestamptz NOT NULL, edited_at timestamptz, deleted_at timestamptz,
               UNIQUE(post_id, author_id, client_comment_id));
forum_votes(target_type smallint NOT NULL CHECK (target_type IN (1, 2)), -- 1 POST, 2 COMMENT
            target_id text NOT NULL, user_id text NOT NULL REFERENCES users,
            value smallint NOT NULL CHECK (value IN (1, 2)),  -- 1 UP, 2 DOWN (NONE = row absent)
            updated_at timestamptz NOT NULL,
            PRIMARY KEY(target_type, target_id, user_id));
CREATE INDEX forum_posts_room_top ON forum_posts(room_id, score DESC, created_at DESC, id DESC);
CREATE INDEX forum_posts_room_new ON forum_posts(room_id, created_at DESC, id DESC);
CREATE INDEX forum_comments_post_seq ON forum_comments(post_id, room_seq);
CREATE INDEX forum_comments_replies ON forum_comments(post_id, parent_comment_id, room_seq);
documents(room_id text PK REFERENCES rooms, title text NOT NULL DEFAULT '',
          body_markdown text NOT NULL DEFAULT '', revision bigint NOT NULL DEFAULT 1,
          updated_by text NOT NULL REFERENCES users,
          created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL);
custom_emojis(id text PK, workspace_id text NOT NULL DEFAULT 'default',
              shortcode text NOT NULL, attachment_id text NOT NULL REFERENCES attachments,
              created_by text NOT NULL REFERENCES users,
              created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL, deleted_at timestamptz);
CREATE UNIQUE INDEX custom_emojis_shortcode ON custom_emojis(workspace_id, shortcode) WHERE deleted_at IS NULL;
sticker_packs(id text PK, workspace_id text NOT NULL DEFAULT 'default',
              scope smallint NOT NULL CHECK (scope IN (1, 2)),  -- 1 WORKSPACE, 2 PERSONAL
              owner_user_id text REFERENCES users,  -- NULL for workspace/built-in packs; set for PERSONAL
              name text NOT NULL, description text NOT NULL DEFAULT '',
              icon_attachment_id text REFERENCES attachments,
              visibility smallint NOT NULL DEFAULT 1,  -- 1 WORKSPACE (all members), 2 PRIVATE (owner only)
              is_builtin boolean NOT NULL DEFAULT false, sort_order integer NOT NULL DEFAULT 0,
              created_by text REFERENCES users,
              created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL, deleted_at timestamptz);
stickers(id text PK, pack_id text NOT NULL REFERENCES sticker_packs,
         shortcode text NOT NULL, attachment_id text NOT NULL REFERENCES attachments,
         content_type text NOT NULL, width integer NOT NULL, height integer NOT NULL,
         duration_ms integer,  -- NULL = static; animated stickers ≤ 3000 ms
         alt_text text NOT NULL DEFAULT '', source_attribution text,
         position integer NOT NULL DEFAULT 0, created_by text REFERENCES users,
         created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL, deleted_at timestamptz,
         UNIQUE(pack_id, shortcode));
CREATE INDEX sticker_packs_visible ON sticker_packs(workspace_id, scope, owner_user_id) WHERE deleted_at IS NULL;
CREATE INDEX stickers_pack_position ON stickers(pack_id, position) WHERE deleted_at IS NULL;
push_tokens(token text PK, user_id text NOT NULL, device_id text NOT NULL,
            platform smallint NOT NULL, created_at timestamptz NOT NULL);
```

- IDs: UUIDv7 strings (time-ordered) for users, sessions, rooms, messages, attachments, client_message_id. Room ids random UUIDv7; forum post/comment ids and client_post_id/client_comment_id follow the same rules.
- Forum tables are the Postgres query projection of room-log records (`FORUM_POST_*`, `FORUM_COMMENT_*`, `FORUM_VOTE_UPDATED`); the log is authoritative for ordering/tombstones. Rows are upserted idempotently in `room_seq` order after log commit and rebuildable from log replay. `room_seq` is unique per room across posts and comments (shard writer assigns; both tables share the room's sequence). Deletes set `deleted_at` and clear title/body; rows and children are retained (tombstone). `NONE` vote deletes the `forum_votes` row. Denormalized counters (`upvotes`, `downvotes`, `score = upvotes - downvotes`, `comment_count` = non-deleted comments in post, `reply_count` = direct non-deleted children) are reconciled against `forum_votes`/`forum_comments` and log truth by a periodic/idle job; mismatches log + repair. `rooms.kind` 3 = FORUM.
- Documents: one row per DOCUMENT room (created with the room at revision 1, empty title/body, `updated_by` = creator); metadata DB is the content truth, while document update events live in the room log for ordering/invalidation (`DOCUMENT_UPDATED` metadata-only record; doc rooms keep `last_seq` for invalidation/revision events and do not append message entries). Optimistic concurrency update in a transaction: `UPDATE documents SET title=$3, body_markdown=$4, revision=revision+1, updated_by=$5, updated_at=now() WHERE room_id=$1 AND revision=$2`; zero rows updated → `failed_precondition/conflict` with the current revision (re-read after commit/abort; no log record on conflict). Successful update (row updated, revision now `base_revision+1`) is committed with the `room_seq` log record; if log append fails, roll back metadata so both stay consistent; `rooms.last_activity_at` updates on save. No embedded binary attachments: only URL links/images inside Markdown. `rooms.kind` 4 = DOCUMENT.
- Custom emoji & sticker packs (docs/04 §1.9, docs/02 §4 proposed `EmojiStickerService`): metadata DB is truth; mutations are metadata writes and never append to the room log or consume `room_seq`. Single-workspace v1 uses `workspace_id = 'default'`; the column and `owner_user_id`/`visibility` reserve multi-workspace and personal packs. Built-in packs are seeded client-side (or `is_builtin=true, scope=WORKSPACE` with no owner); workspace packs are owner/admin-managed per policy, personal packs are owner-only. Assets upload through the same presigned `attachments` pipeline with `purpose` 2/3/4 and `room_id` NULL; `CompleteUpload` validates magic bytes/MIME/dimensions/animation/size (docs/10 §3.10) before READY, and an attachment is consumed once by the emoji/sticker/pack row it backs; unused READY/pending rows expire/sweep on the same 24 h timer. Emoji/sticker/pack rows soft-delete via `deleted_at`; the partial unique shortcode index applies to active rows (shortcode reusable after delete). Deleted assets referenced by historical messages/reactions remain readable per retention or render the literal `:shortcode:` fallback; `source_attribution` stores GIF attribution/license attestation.
- Message sticker reference: `SendMessage(kind=MESSAGE_KIND_STICKER, sticker_id)` snapshots the sticker (id, shortcode, content_type, asset object key/url, width, height, duration_ms, alt_text) into the `Message` proto/log record (proposed fields docs/02); replay/history is self-contained and does not require joining mutable `stickers`/`sticker_packs` rows. Sticker messages share normal message ids, `client_message_id` idempotency, `room_seq` ordering, tombstones, replies/reactions/threads; edit is rejected (`failed_precondition/not_editable`). Pack/sticker visibility and not-deleted checks run before room_seq assignment, like attachment ownership binding.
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
  RecordType type = 5;         // ROOM_CREATED, MESSAGE_CREATED, MESSAGE_UPDATED, MESSAGE_DELETED, ROOM_UPDATED, MEMBER_ADDED? (membership stays metadata), FORUM_POST_CREATED, FORUM_POST_UPDATED, FORUM_POST_DELETED, FORUM_COMMENT_CREATED, FORUM_COMMENT_UPDATED, FORUM_COMMENT_DELETED, FORUM_VOTE_UPDATED, DOCUMENT_UPDATED, SNAPSHOT_MARKER
  bytes payload = 6;           // protobuf Message / Room snapshot / ForumPost / ForumComment / ForumVoteUpdated / Document as applicable
  int64 created_at_ms = 7;
  string client_message_id = 8;  // also client_post_id / client_comment_id for forum records
  string sender_id = 9;          // also author_id / vote actor_id for forum records
}
```
- On-disk frame: `[u32 length][u32 crc32c of body][body = LogRecord protobuf]`. CRC covers body only; length validated first (max frame limit 1 MiB).
- Segment header magic + format version at segment creation; segment file name `shard-<n>/<first_shard_seq>.seg`; rotation at 64 MiB (configurable).
- Edits/deletes create new records with new `room_seq` and reference target message id; replay applies in order → final state. Delete = tombstone record (payload `{message_id, deleted_at, deleted_by}`); replay retains tombstone (needed for history correctness) until retention purge.
- Forum records share the room's `room_seq` stream: `FORUM_POST_CREATED/UPDATED/DELETED` payload = `ForumPost`, `FORUM_COMMENT_CREATED/UPDATED/DELETED` payload = `ForumComment`, `FORUM_VOTE_UPDATED` payload = `ForumVoteUpdated` (absolute counters + actor's resulting vote); tombstones carry the proto with `deleted_at` set and title/body cleared; replay retains child rows. `SetForumVote` same-value is not logged (no-op). Replay sets/clears the actor's `forum_votes` row and overwrites the target's counters, so records are idempotent by `room_seq`.
- Document records share the room's `room_seq` stream: `DOCUMENT_UPDATED` payload = `Document` (metadata-only record: room_id, title, body_markdown, revision, updated_by, timestamps). Replay applies only if `document.revision > stored.revision` (or overwrites in order); document content truth is the metadata `documents` row updated transactionally with the log append; no message-log entries are required beyond these update events; doc rooms still maintain `last_seq` for invalidation/revision events and idempotent replay.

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
- Per active room `RoomState`: `last_seq`, ring buffer of last `HOT_MESSAGES` (default 200, configurable) full `Message` protobufs, `client_id → (message_id, room_seq)` LRU/hash for idempotency (default window 1000 entries / 24h, bounded), room metadata minimal. For FORUM rooms: writer also keeps (or reads from the Postgres projection) per-post comment count/depth state and per-target counters + author vote map needed to validate depth ≤ 8, 2,000-comment cap, and vote no-op checks; rebuilt from log replay on cold load.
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
- Forum idempotency/ordering: `client_post_id` is unique per author+room and `client_comment_id` per author+post (dedupe in writer hot state + log replay; replay returns original post/comment with original `room_seq`, no new record). Depth (`parent.depth + 1 ≤ 8`), 2,000-comment cap (non-deleted comments per post), deleted-target rejection, and reply-target-in-same-post are validated against writer state before assigning `room_seq`; rejection commits nothing. `SetForumVote` compares the caller's stored vote: unchanged → no-op (no `room_seq`); otherwise delete/insert `forum_votes` row and append `FORUM_VOTE_UPDATED` with recomputed absolute counters. Delete already deleted → return existing tombstone, no record.
- Document concurrency/ordering: `UpdateDocument` is optimistic concurrency via monotonic `Document.revision` (starts 1, server increments by 1 on save) using `WHERE room_id=$1 AND revision=$2`; stale `base_revision` → `failed_precondition/conflict` (no row change, no log record, client keeps draft and can reload latest). A retry of an already-applied save (`revision == base_revision + 1`, same caller, identical title/body) returns the current document with no new event. Successful save appends `DOCUMENT_UPDATED` and consumes one `room_seq`; document rooms never emit `MESSAGE_*`/`FORUM_*`.
- Custom emoji/sticker pack ordering & idempotency: all mutations run in metadata DB transactions with `client_request_id` replay returning the original result (10 min dedupe); unique shortcode conflicts → `already_exists/shortcode_taken`; attachment consumption is atomic (single `UPDATE ... WHERE status='ready' AND consumed_by IS NULL` or equivalent) so one upload cannot back two emojis/stickers; reorder writes positions in one transaction; soft-delete is idempotent. No metadata write touches the WAL/shard writer; emoji/sticker uploads and `ConvertGifToSticker` outputs are purpose-CUSTOM_EMOJI/STICKER attachments with 24 h expiry if unused. Sticker message send still commits a normal `MESSAGE_CREATED` log record with the sticker snapshot in the `Message` payload; `room_seq` validation order is unchanged.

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
