# 03 — Data Model, Durability, Ordering

## 1. Store split

| Data | Store | Truth |
|---|---|---|
| users, credentials (password/passkey/TOTP/recovery), identities, email tokens, sessions, auth audit, rooms, memberships, read states, attachments metadata, push tokens, forum projections (posts/comments/votes), documents, user preferences, custom emojis, sticker packs/stickers; PM projects, project members, sections, labels, tasks, checklist items, comments, task attachments/links/watchers, notifications, project activity, PM audit/idempotency (implemented v1, PM0–PM1 scope as built; docs/13 §5) | **Postgres + ParadeDB** (metadata DB) | authoritative (documents/other rows authoritative; PM rows authoritative metadata; forum tables = query projection of room log; session cache is derived) |
| room messages/events (incl. forum post/comment/vote records and document update events) | **Message log** (WAL + snapshots per core shard) | authoritative; hot cache is derived |
| message + task search indexes (`search_messages`, `search_tasks` + `pg_search` BM25 indexes; `search_tasks` implemented, docs/13 §5.3) | Postgres + ParadeDB (`pg_search`) | derived projections; trigger-synced from the SQL `messages`/`project_tasks` tables in single-node v1 (async WAL-tail/outbox indexer is the scale-out path); rebuildable |
| blobs (attachments, emoji/sticker assets) | **RustFS / S3-compatible** object storage | authoritative for bytes; metadata row references object key |
| session tokens cache, rate limits, hot room state, ceremonies (WebAuthn/OIDC/TOTP/MFA/auth codes) | **Kvrocks** | derived/ephemeral only; TTL-bound; loss recoverable or fail-closed (docs/12 §2.3) |
| realtime connections, subscriptions, ephemeral presence, short channel history | **Centrifugo** (memory engine v1) | ephemeral transport state only; never truth; core WAL/log + metadata remain authoritative |
| dev email outbox | Mailpit (SMTP sink) | dev only; not a store |

No SQLite adapter: dev, tests, and prod all use Postgres + ParadeDB (with `pg_search` + `pgvector` extensions), so SQL/extension behavior is identical across environments (docs/09 §2). The message log stays message truth; ParadeDB `search_messages` is a derived search projection (single-node v1 trigger-synced in the message write transaction; async WAL-tail indexer is the scale-out path). PM entities are metadata truth in Postgres only — they never append to the room log and do not consume `room_seq`; `search_tasks` is the same trigger-synced derived projection pattern (docs/13 §5).

## 2. Metadata schema (baseline Postgres DDL sketch)

```sql
-- identity & auth (docs/12)
users(id text PK, handle text UNIQUE NOT NULL, display_name text NOT NULL,
      avatar_url text, email text NOT NULL, email_verified_at timestamptz,
      team text, created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL);
CREATE UNIQUE INDEX users_email_lower_uniq ON users (lower(email));
password_credentials(user_id text PRIMARY KEY REFERENCES users ON DELETE CASCADE,
      password_hash text NOT NULL,           -- Argon2id PHC string (params encoded)
      updated_at timestamptz NOT NULL);
passkeys(id text PK, user_id text NOT NULL REFERENCES users ON DELETE CASCADE,
      credential_id bytea UNIQUE NOT NULL, public_key bytea NOT NULL,
      sign_count bigint NOT NULL DEFAULT 0, transports text[] NOT NULL DEFAULT '{}',
      aaguid bytea, backup_eligible boolean NOT NULL DEFAULT false,
      backup_state boolean NOT NULL DEFAULT false, name text NOT NULL DEFAULT '',
      cloned_warning_at timestamptz, created_at timestamptz NOT NULL, last_used_at timestamptz);
identities(provider text, subject text, user_id text NOT NULL REFERENCES users ON DELETE CASCADE,
      email text, email_verified boolean NOT NULL DEFAULT false, display_name text, avatar_url text,
      created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
      PRIMARY KEY(provider, subject));
totp_credentials(user_id text PRIMARY KEY REFERENCES users ON DELETE CASCADE,
      secret_ciphertext bytea NOT NULL, key_version smallint NOT NULL DEFAULT 1,
      confirmed_at timestamptz NOT NULL, last_used_step bigint NOT NULL);
recovery_codes(user_id text NOT NULL REFERENCES users ON DELETE CASCADE,
      code_hash bytea NOT NULL, created_at timestamptz NOT NULL, used_at timestamptz,
      PRIMARY KEY(user_id, code_hash));
email_tokens(token_hash bytea PK, user_id text NOT NULL REFERENCES users ON DELETE CASCADE,
      purpose smallint NOT NULL,              -- 1 verify_email, 2 reset_password
      expires_at timestamptz NOT NULL, used_at timestamptz, created_at timestamptz NOT NULL);
CREATE INDEX email_tokens_user_purpose ON email_tokens(user_id, purpose) WHERE used_at IS NULL;
sessions(id text PK, user_id text NOT NULL REFERENCES users ON DELETE CASCADE,
      device_id text NOT NULL, device_name text NOT NULL DEFAULT '',
      token_hash bytea UNIQUE NOT NULL, auth_method smallint NOT NULL, -- 1 password, 2 passkey, 3 oidc
      mfa_verified boolean NOT NULL DEFAULT false, step_up_at timestamptz,
      created_at timestamptz NOT NULL, expires_at timestamptz NOT NULL,
      last_used_at timestamptz NOT NULL, revoked_at timestamptz, superseded_at timestamptz,
      user_agent text, ip inet);
CREATE INDEX sessions_user_active ON sessions(user_id) WHERE revoked_at IS NULL;
auth_audit(id text PK, user_id text REFERENCES users ON DELETE SET NULL, session_id text,
      event text NOT NULL, ip_prefix inet, created_at timestamptz NOT NULL);
CREATE INDEX auth_audit_user_time ON auth_audit(user_id, created_at DESC);
-- residency/message metadata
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
documents(room_id text PK REFERENCES rooms, title text NOT NULL DEFAULT '',
          body_markdown text NOT NULL DEFAULT '', revision bigint NOT NULL DEFAULT 1,
          updated_by text REFERENCES users, updated_at timestamptz NOT NULL, created_at timestamptz NOT NULL);
user_preferences(user_id text PRIMARY KEY REFERENCES users ON DELETE CASCADE,
          schema_version smallint NOT NULL DEFAULT 1,  -- AppearancePreferences jsonb shape version
          appearance jsonb NOT NULL CHECK (jsonb_typeof(appearance) = 'object'),  -- validated typed fields; no arbitrary blobs
          version bigint NOT NULL DEFAULT 1,            -- optimistic concurrency; increments per accepted update
          last_request_id text NOT NULL,                -- most recent accepted client_request_id
          last_request_hash bytea NOT NULL,             -- SHA-256(canonical expected_version + appearance) for replay check
          updated_at timestamptz NOT NULL);
cache_invalidation(id bigserial PK, workspace_id text NOT NULL DEFAULT 'default',
          kind smallint NOT NULL, -- e.g. EMOJI, STICKER_PACK
          created_at timestamptz NOT NULL);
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
-- + indexes on forum_posts(room_id, room_seq), forum_comments(post_id, room_seq), etc.
-- custom emoji / sticker tables: workspace-scoped (workspace_id default 'default'), soft-deleted via deleted_at,
-- partial unique indexes on active shortcodes, sticker_packs/stickers with position/order, push_tokens(token PK, ...)
-- message search projection (ParadeDB pg_search BM25; derived, trigger-synced in v1)
search_messages(message_id text PK, room_id text NOT NULL, sender_id text NOT NULL,
                created_at timestamptz NOT NULL, deleted_at timestamptz,
                text text NOT NULL, attachments jsonb);
CREATE INDEX search_messages_bm25 ON search_messages USING paradedb
  (message_id, (text::pdb.lindera(japanese)), room_id, sender_id, created_at);
-- migration 0006: messages_search_sync AFTER INSERT OR UPDATE OF text, room_id, sender_id,
-- deleted_at, created_at, attachments OR DELETE ON messages -> search_messages upsert/delete
-- migration 0008 (implemented; docs/13 §5.2-5.3):
--   projects, project_members, project_sections, project_labels, project_tasks, project_task_labels,
--   project_task_watchers, project_checklist_items, project_comments, project_task_attachments,
--   project_task_links, project_activity, notifications, pm_audit, pm_idempotency;
--   attachments.purpose += 5 (TASK_ATTACHMENT, room_id NULL); message_task_refs(message_id, task_id);
--   trigger-synced search_tasks(task_id PK, project_id, workspace_id, visibility, title,
--   description_markdown, label_names text[], updated_at) + pg_search BM25 (Lindera Japanese)
--   with visibility/filter columns; trigger on task INSERT / UPDATE OF title, description_markdown,
--   deleted_at, project_id / DELETE. Full DDL sketch: docs/13 §5.2.
```

- IDs: UUIDv7 strings (time-ordered) for users, sessions, rooms, messages, attachments, client_message_id (passkey ids, audit ids too). Room ids random UUIDv7; forum post/comment ids and client_post_id/client_comment_id follow the same rules.
- Auth tables: raw tokens never stored (`token_hash` = SHA-256; OIDC/WebAuthn/TOTP ceremonies live only in Kvrocks with TTL). Password hashes are Argon2id PHC strings (params encoded so rehash-on-login upgrade works). TOTP secrets encrypted AES-256-GCM. Recovery codes SHA-256 hashed, single-use via atomic `UPDATE ... WHERE used_at IS NULL`. Details docs/12.
- `search_messages` is a derived projection. Single-node v1: migration 0006 trigger `messages_search_sync` upserts/deletes rows in the same transaction as SQL `messages` writes; `deleted_at` filters tombstones from search, edits replace text, deletes remove/tombstone visibility. It is never read for message truth; the table is rebuildable. The async WAL-tail indexer (in-process cursor/outbox, eventually consistent, rebuild from shard 0) is the scale-out path. `SearchService.SearchMessages` is implemented: clients call core RPC, core resolves joined rooms (+ optional workspace filter) via Bun and queries ParadeDB BM25 with `deleted_at IS NULL`, score DESC/`message_id` ASC, default limit 25/max 50, opaque base64url offset cursor, 5s budget.
- Forum tables are the Postgres query projection of room-log records (`FORUM_POST_*`, `FORUM_COMMENT_*`, `FORUM_VOTE_UPDATED`); the log is authoritative for ordering/tombstones. Rows are upserted idempotently in `room_seq` order after log commit and rebuildable from log replay. `room_seq` is unique per room across posts and comments (shard writer assigns; both tables share the room's sequence). Deletes set `deleted_at` and clear title/body; rows and children are retained (tombstone). `NONE` vote deletes the `forum_votes` row. Denormalized counters (`upvotes`, `downvotes`, `score = upvotes - downvotes`, `comment_count` = non-deleted comments in post, `reply_count` = direct non-deleted children) are reconciled against `forum_votes`/`forum_comments` and log truth by a periodic/idle job; mismatches log + repair. `rooms.kind` 3 = FORUM.
- Documents: one row per DOCUMENT room (created with the room at revision 1, empty title/body, `updated_by` = creator); metadata DB is the content truth, while document update events live in the room log for ordering/invalidation (`DOCUMENT_UPDATED` metadata-only record; doc rooms keep `last_seq` for invalidation/revision events and do not append message entries). Optimistic concurrency update in a transaction: `UPDATE documents SET title=$3, body_markdown=$4, revision=revision+1, updated_by=$5, updated_at=now() WHERE room_id=$1 AND revision=$2`; zero rows updated → `failed_precondition/conflict` with the current revision (re-read after commit/abort; no log record on conflict). Successful update (row updated, revision now `base_revision+1`) is committed with the `room_seq` log record; if log append fails, roll back metadata so both stay consistent; `rooms.last_activity_at` updates on save. No embedded binary attachments: only URL links/images inside Markdown. `rooms.kind` 4 = DOCUMENT.
- User preferences (docs/02 §4, docs/10 §3.11): metadata DB is truth; no WAL record, no `room_seq`, no Kvrocks cache (Postgres read-through on `GetPreferences`, small row). Row is created lazily by the first `UpdatePreferences`; no row → server returns defaults with `version=0`. `appearance` is validated/projection-mapped JSONB (typed fields only; Go canonicalizes before write, rejects non-canonical/extra keys); `schema_version` allows additive field evolution (new fields get defaults on read/rewrite). `UpdatePreferences` transaction: validate payload + compute `last_request_hash`, then `SELECT version, last_request_id, last_request_hash, appearance, updated_at FROM user_preferences WHERE user_id=$1 FOR UPDATE`; no row = version 0. Replay: if current `version == expected_version + 1` and `last_request_id == client_request_id` and hash matches → return stored row (no write); hash mismatch → `already_exists/idempotency_key_reuse`. Else if current `version != expected_version` → `failed_precondition/preference_version_conflict` with `ErrorInfo{field:"expected_version", current_revision: current_version}`. Else apply: `expected_version = 0` and no row → `INSERT ... (version=1)`; existing row → `UPDATE user_preferences SET appearance=$2::jsonb, schema_version=1, version=version+1, last_request_id=$3, last_request_hash=$4, updated_at=now() WHERE user_id=$1 AND version=$5 RETURNING appearance, version, updated_at` (conditional form doubles as concurrency guard; zero rows re-reads and conflicts; concurrent first-insert conflict re-reads as replay or conflict). Commit; idempotent retries replay as above. No realtime fan-out v1.
- Custom emoji & sticker packs (docs/04 §1.9, docs/02 §4 proposed `EmojiStickerService`): metadata DB is truth; mutations are metadata writes and never append to the room log or consume `room_seq`. Single-workspace v1 uses `workspace_id = 'default'`; the column and `owner_user_id`/`visibility` reserve multi-workspace and personal packs. Built-in packs are seeded client-side (or `is_builtin=true, scope=WORKSPACE` with no owner); workspace packs are owner/admin-managed per policy, personal packs are owner-only. Assets upload through the same presigned `attachments` pipeline with `purpose` 2/3/4 and `room_id` NULL; `CompleteUpload` validates magic bytes/MIME/dimensions/animation/size (docs/10 §3.10) before READY, and an attachment is consumed once by the emoji/sticker/pack row it backs; unused READY/pending rows expire/sweep on the same 24 h timer. Emoji/sticker/pack rows soft-delete via `deleted_at`; the partial unique shortcode index applies to active rows (shortcode reusable after delete). Deleted assets referenced by historical messages/reactions remain readable per retention or render the literal `:shortcode:` fallback; `source_attribution` stores GIF attribution/license attestation. Cache invalidation for clients: `cache_invalidation` rows + optional user event hint; clients also refetch packs/emoji on focus/connect (see docs/02 §8).
- Message sticker reference: `SendMessage(kind=MESSAGE_KIND_STICKER, sticker_id)` snapshots the sticker (id, shortcode, content_type, asset object key/url, width, height, duration_ms, alt_text) into the `Message` proto/log record; replay/history is self-contained and does not require joining mutable `stickers`/`sticker_packs` rows. Sticker messages share normal message ids, `client_message_id` idempotency, `room_seq` ordering, tombstones, replies/reactions/threads; edit is rejected (`failed_precondition/not_editable`). Pack/sticker visibility and not-deleted checks run before room_seq assignment, like attachment ownership binding.
- Project management (implemented v1, PM0–PM1 scope as built; docs/13 §5): all PM rows are Postgres metadata truth with `version` optimistic concurrency (`base_version` mismatch → `failed_precondition/version_conflict`) and required `client_request_id` idempotency (`pm_idempotency`, 24 h). Each mutation tx takes `pg_advisory_xact_lock(hashtext('pm:' || project_id))`, validates version, writes entity + trigger-synced `search_tasks` row + `project_activity` row (allocating `projects.activity_seq` in commit order) + `notifications` + optional `pm_audit`, then commits; ack after commit, async `ProjectEvent` publish to `project:<project_id>`. Ranks are fractional `text COLLATE "C"` (≤255 bytes, section-local rebalance). Deleted tasks/projects are soft-deleted and purged after 30 days; `project_activity` retained 180 days (older `SyncProject` window → full snapshot); task links store ids only and resolve live against caller permissions; task completion (`completed_at`) derives from the section kind. PM writes never touch the room log/`room_seq`.
- Reads: `MarkRead` updates `read_states` with `GREATEST(last_read_seq, new)`; unread count for ListRooms = `rooms.last_seq - COALESCE(read_state.last_read_seq, 0)`; `rooms.last_seq` updated asynchronously/on commit batch (also derivable from shard hot state; cache).
- Room membership cache in core: LRU keyed room_id → member set + version; invalidate on membership writes; fallback to DB on miss. Single-node v1 can hold all memberships in memory (bounded by config) with write-through updates. Centrifugo channel authorization uses the same cache (rechecked on version change; multipublish/event delivery never bypasses membership).
- `last_seq` truth lives in message log; `rooms.last_seq` is a denormalized cache updated after commit and rebuilt on startup from log replay before serving.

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
4. Group commit: flush when batch reaches 256 records OR oldest waiter age ≥ 2 ms (configurable `commit_interval`, `commit_max_batch`), then `fdatasync` segment fd. On success: update in-memory hot state (apply committed records in order), advance committed `shard_seq`, notify waiters (RPC response), enqueue proto-encoded events to the async Centrifugo publisher + search indexer queue. On failure: fsync error → mark shard unhealthy, fail waiters with `internal`/`unavailable` (do not ack), stop accepting writes until recovery/reopen; clients retry idempotently.
5. Waiter/RPC ack is sent only after step 4 success in default **durable** mode.

Durability modes (config, default `durable`):
- `durable`: ack after fdatasync group commit. Guarantee: acked messages survive `kill -9` and OS crash on same disk (barring disk cache lies / hardware failure).
- `fast`: ack after `write(2)` to page cache, fsync batched by interval (e.g., 10–50 ms). Loss window ≤ interval on OS/power crash (process crash does not lose). Optional extreme-profile knob; must be documented to users; benchmark separately.
- Data remains consistent after crash because WAL is append-only with CRC frames; recovery stops at first incomplete/corrupt frame and truncates tail.

### 3.4 Hot cache
- Per active room `RoomState`: `last_seq`, ring buffer of last `HOT_MESSAGES` (default 200, configurable) full `Message` protobufs, `client_id → (message_id, room_seq)` LRU/hash for idempotency (default window 1000 entries / 24h, bounded), room metadata minimal. For FORUM rooms: writer also keeps (or reads from the Postgres projection) per-post comment count/depth state and per-target counters + author vote map needed to validate depth ≤ 8, 2,000-comment cap, and vote no-op checks; rebuilt from log replay on cold load.
- Idle rooms may be evicted from memory after configurable idle TTL (e.g., 10 min) provided hot cache has no uncommitted state; state rebuilt from log on demand (GetHistory) and current seq recovered from `room_seq` index/snapshot.
- Optional warm cache in Kvrocks (`chat:room:hot:<room_id>`, TTL/LRU): recent events + last_seq for fast restart/reconnect; never authoritative — on miss/inconsistency rebuild from snapshot+WAL.
- Memory estimate: Message with 500B text + overhead ≈ 700B–1KB in memory; 10k rooms × 200 messages ≈ 2M msgs ≈ 1.4–2 GB worst-case if all hot. Default caps: max hot rooms (e.g., 5k) + max hot messages per room; LRU evict idle rooms. Sessions: cached in Kvrocks + small in-process LRU; 1M sessions ≈ ~300B–1KB each in Kvrocks + LRU cap, prune expired rows.
- `last_seq` recovery: snapshot file stores room_id → last_seq map; WAL replay updates. No metadata dependency.

### 3.5 Snapshots & cold segments
- Trigger: every `snapshot_records` (e.g., 100k records) or `snapshot_bytes` (e.g., 128 MiB) per shard, or on graceful shutdown; background writer serializes shard checkpoint: `{shard_seq, created_at, room_id → {room_seq, last N messages, tombstones?}}` protobuf + CRC, written atomically (tmp + fsync + rename). On restart: load latest valid snapshot + replay segments with records > snapshot.shard_seq. Old segments before snapshot can be moved to cold/object storage after snapshot durable (offload policy configurable; default keep them locally until `cold_after_days`).
- Cold/history reads older than hot cache read from segments (local or object store via `MessageLog` adapter); query by room_id + seq range scans record index. v1 may keep a per-shard in-memory sparse index per segment (min/max seq, room index) built at open; optimize later with per-room blocks.
- Cold segments/snapshots in RustFS/S3 (`cold_after_days` policy) are still message truth for history; not to be confused with the search projection.

### 3.6 Recovery algorithm
1. Scan segments in order; validate headers/CRC, build in-memory segment index; stop at first invalid/incomplete frame (truncate tail to last valid frame boundary — do not delete segments; quarantine if earlier segment corrupt).
2. Load latest valid snapshot (shard_seq = S).
3. Replay records with shard_seq > S in order, applying to RoomState (skip invalid tail; if record seq doesn't match expected shard_seq+1 → stop, log, quarantine).
4. Verify each room's room_seq continuity where available; rebuild rooms.last_seq and raise to Metadata DB asynchronously (or on-demand before serving; ensure DB update before marking ready).
5. Open new segment after last shard_seq; serve.
6. Measure replay on startup; snapshot cadence keeps RTO bounded.
7. Search indexer resumes from its persisted cursor (search_messages projection lag reconciled from WAL); index rebuild command replays WAL if cursor/schema invalid.

### 3.7 Realtime state (Centrifugo, external process)
- Connections, channel subscriptions, ping/pong heartbeats, pending client queues, presence sets, and short channel history/recovery live in Centrifugo (memory engine v1, in-memory only; no Redis/broker dependency).
- Core keeps no subscriber registry/stream queues; it only holds a Centrifugo gRPC server API client and room membership version cache. Channel authorization (connection/subscription proxy or short-lived credential) reuses the same core session/membership truth.
- Ephemeral only: Centrifugo restart or core restart drops connections; clients reconnect with backoff + core catch-up rebuilds state. Presence expires with Centrifugo TTL/config; durable history is always core WAL/log.

## 4. Ordering, idempotency, sequencing

- Per-room total order: all durable events (create/edit/delete/room update/forum/doc) assigned `room_seq` by shard writer at append order; group commit preserves order. No cross-room ordering guarantees.
- `room_seq` contiguous per room from 1; gaps impossible in committed log; clients detect transport gaps via out-of-order missing seq.
- `client_message_id`: generated by client (UUIDv7); unique per sender+room logically; core dedupe table in RoomState (recent) and in persisted records replay. Duplicate SendMessage returns original Message with same room_seq/id (no new event/publish).
- `Message.id` generated server-side (UUIDv7). `created_at` server clock at commit; `committed_at_ms` for events. Clock skew across nodes later → single writer per room avoids ordering by clock.
- Edit conflict semantics: last write wins in room_seq order; client sends `EditMessage`; no version precondition in v1 (optional `expected_room_seq` later).
- Read states: per-user monotonic; MarkRead with `up_to_seq` clamped to committed `last_seq`; persisted in metadata DB; publish as `UserEvent{READ_STATE_UPDATED}` on the user's own channel for multi-device sync.
- Membership changes are metadata writes, not room_seq events; Centrifugo channel authorization uses the membership cache/version. On change, core publishes `UserEvent{ROOM_MEMBERSHIP_CHANGED}` to affected users' user channels; clients refresh channel subscriptions (subscribe/unsubscribe or reconnect) and catch up. Authorization re-checks membership when the room's membership version changes.
- Deleting/editing a message older than hot window: writer loads target state from log/index before append; ensure target exists and sender authorized (lookup from WAL replay index or store; message ownership index).
- Forum idempotency/ordering: `client_post_id` is unique per author+room and `client_comment_id` per author+post (dedupe in writer hot state + log replay; replay returns original post/comment with original `room_seq`, no new record). Depth (`parent.depth + 1 ≤ 8`), 2,000-comment cap (non-deleted comments per post), deleted-target rejection, and reply-target-in-same-post are validated against writer state before assigning `room_seq`; rejection commits nothing. `SetForumVote` compares the caller's stored vote: unchanged → no-op (no `room_seq`); otherwise delete/insert `forum_votes` row and append `FORUM_VOTE_UPDATED` with recomputed absolute counters. Delete already deleted → return existing tombstone, no record.
- Preferences concurrency/idempotency: per-user `user_preferences.version` optimistic token (starts at 1; `expected_version=0` means "no row yet"); full replacement, last-writer-wins only when the expected version matches; stale writes conflict with `current_revision` and never merge. Idempotent replay bounded to the most recent accepted write (`last_request_id` + payload hash); old-request replays after newer writes conflict and refetch. No realtime event v1.
- Document concurrency/ordering: `UpdateDocument` is optimistic concurrency via monotonic `Document.revision` (starts 1, server increments by 1 on save) using `WHERE room_id=$1 AND revision=$2`; stale `base_revision` → `failed_precondition/conflict` (no row change, no log record, client keeps draft and can reload latest). A retry of an already-applied save (`revision == base_revision + 1`, same caller, identical title/body) returns the current document with no new event. Successful save appends `DOCUMENT_UPDATED` and consumes one `room_seq`; document rooms never emit `MESSAGE_*`/`FORUM_*`.
- Auth ordering: sessions/token hashes updated in Postgres then Kvrocks; revocation writes Postgres `revoked_at`, sets Kvrocks tombstone, publishes `UserEvent{SESSION_REVOKED}` and disconnects that session's Centrifugo connections via server API; single-use tokens/ceremonies consumed atomically (`UPDATE ... WHERE used_at IS NULL` in Postgres or `DEL`/Lua in Kvrocks); TOTP step update is atomic (`UPDATE totp_credentials SET last_used_step=$2 WHERE user_id=$1 AND last_used_step < $2`).

## 5. Delivery guarantees matrix

| Path | Guarantee |
|---|---|
| Write ack (durable mode) | committed to WAL + fsynced; durable across process crash and power loss (assuming honest disk) |
| Write ack (fast mode) | accepted to page cache; loss window ≤ fsync interval on power loss |
| Stream live event | Centrifugo fan-out (memory engine); at-most-once live publish attempt from core; missed events reconciled via room_seq gap detection + GetHistory/ListForum*/GetDocument; catch-up on subscribe/reconnect/foreground + periodic visible-room sync |
| History read | reads committed log; linearizable with shard writer (reads routed through/consistent snapshot; v1 read from committed hot state / segments behind committed shard_seq) |
| Typing / presence | ephemeral best-effort; presence owned by Centrifugo (connection/channel presence, memory engine); never source of truth; `GetPresence`/`PresenceEvent` snapshot only |
| Session revocation | immediate in-memory/Kvrocks (tombstone); existing connections disconnected via Centrifugo server API + `UserEvent{SESSION_REVOKED}`; new calls rejected; Postgres `revoked_at` durable; periodic revalidation catches missed notifications ≤60 s |
| Search index | derived, trigger-synced from SQL `messages` in single-node v1 (async WAL-tail indexer eventually consistent at scale-out); rebuildable; never source of truth |
| Email (verify/reset/security) | at-least-once send attempt with bounded retry; tokens single-use; verification/reset links idempotent server-side |
| PM write ack (docs/13 §5.4, §8.1) | committed in Postgres (`synchronous_commit=on`); durable across core crash; retries safe via `client_request_id` + `client_task_id`/`client_comment_id`; stale `base_version` rejected (`version_conflict`), never overwritten |
| PM realtime event | `ProjectEvent` published after commit, at-most-once best-effort to `project:<project_id>`; missed/duplicate events reconciled via `projects.activity_seq` gap + `SyncProject` (full snapshot + refetch when window compacted); `UserEvent{NotificationSummary}` coalesced best-effort, `notifications` rows truth |
| PM task search index | derived, trigger-synced from `project_tasks` in the same Postgres transaction in v1; rebuildable; never source of truth |

## 6. Retention & deletion

- v1 default: keep all messages locally on disk up to disk budget; `cold_after_days` offloads segments to object storage; configurable room retention TTL later (purge deletes segments? log is immutable mixed-room per shard → retention implemented by cold offload + history filter on `created_at`/tombstones; full physical purge is a later compaction job; account deletion = tombstone user + anonymize messages (sender_id → "deleted"), remove identity/session/push/credential rows and `user_preferences` (FK `ON DELETE CASCADE`), delete blobs, purge/zero search rows).
- Auth retention: expired sessions pruned daily (30 d after expiry); `email_tokens` expired/used purged after 7 d; `auth_audit` 90 days; Kvrocks keys expire by TTL; Mailpit is dev-only and disposable; production email content contains only the single-use link/notice (no passwords/tokens in logs).
- Document WAL is immutable until compaction; GDPR/erasure noted as open design item (risk R7).
- PM retention (implemented model, horizon per docs/13 §8.4; sweep/purge and account-deletion background jobs are not yet implemented): soft-deleted tasks/projects hidden immediately and purged 30 days later (dependents, attachments/unbound attachment sweeper, search rows, notifications, activity); `project_activity` 180 days (window compaction → `SyncProject` full snapshot); `notifications` 90 days after read / 180 days unread; `pm_audit` 90 days; `pm_idempotency` 24 h; account deletion anonymizes PM author/actor/assignee references and removes personal notifications/watchers; workspace deletion cascades PM rows.

## 7. Failure modes

| Failure | Behavior |
|---|---|
| Core process crash | Restart: verify WAL tail, replay snapshot+WAL; acks only for fsynced records; new publishes pause (clients stay connected to Centrifugo but live events gap; reconnect/catch-up converges); uncommitted in-flight requests get client timeout/retry (idempotent) |
| fsync error / disk full | Shard enters unhealthy; no acks; RPC `internal`/`resource_exhausted`; operator alert; restart/recover; never silently drop committed guarantees |
| Corrupt WAL frame | Stop at last valid frame; quarantine trailing bytes; log alert; possible loss of only un-acknowledged tail |
| Centrifugo slow consumer | Centrifugo client queue full → closes that connection with `resource_exhausted/slow_consumer` (configure/verify at pin); core writer/other clients unaffected; client reconnects + catch-up converges |
| Centrifugo down/restart | Realtime live delivery unavailable; core `/readyz` degrades (503) but commits/acks continue (publish async best-effort); clients backoff-reconnect; live events missed → gap detection/catch-up converges |
| Kvrocks down | Auth ceremonies fail closed `unavailable`; session checks fall back to Postgres (slower); rate limits fall back to in-process buckets; hot cache ignored; `/readyz` 503 but established Centrifugo connections and WAL writes continue (channel auth/presence revalidation falls back to Postgres fail-closed); Kvrocks restart resumes from AOF/RDB (disposable correctness-wise) |
| Metadata DB (Postgres/ParadeDB) down | WAL writes to already-cached rooms can still commit? Membership/room/read state needs DB → fail `unavailable` (no partial writes); session checks use Kvrocks cache until expiry unless revoke check fails (fail closed for revocations? v1: session validation uses cache, mutations requiring metadata fail `unavailable`); login/refresh unavailable; preferences stay local + pending, sync retries later; search unavailable; all PM reads/writes/notifications fail `unavailable` with cached board read-only + queued mutation retry (docs/13 §8.2) |
| Search sync/index failure | v1 single-node trigger runs inside the `messages` write transaction, so a `search_messages`/`pg_search` write failure aborts that message write; search reads return unavailable; derived table is rebuildable. Async WAL-tail indexer (scale-out path) decouples indexing so lag/stalls leave writes unaffected |
| RustFS/S3 down | Upload init/complete and download URLs fail `unavailable`; text messages/writes unaffected; pending uploads retry |
| SMTP/Mailpit down | Registration/login still work (email verification required for password accounts; resend queued/retried bounded); reset/verification requests return generic success; alert; no token leakage in logs |
| Session cache lost (Kvrocks restart) | Reloaded read-through from Postgres; revocation tombstones rebuilt from Postgres on miss; established Centrifugo connections continue and revalidate |
| Client offline | On return: reconnect Centrifugo + resubscribe rooms, catch-up GetHistory per room; optimistic pending sends retried with same client_message_id |
| Duplicate send after timeout | Idempotency map returns original committed message |
| PM publish failure / core crash after PM commit before publish | Acked PM mutation is durable in Postgres; live `ProjectEvent` missed; clients converge via `activity_seq` gap → `SyncProject` (or full snapshot when compacted); notification unread counts refresh via `ListNotifications` (docs/13 §7–8) |
| PM membership/visibility change | Event + `UserEvent{ProjectAccessChanged}`; removed private-project members lose channel authorization immediately on event and ≤60 s via revalidation; clients purge cached project data (docs/13 §7.1) |
| Process crash between commit and Centrifugo publish | Live event missed; clients converge via gap detection/catch-up/periodic sync |

## 8. Multi-node seams (not v1)

- Shards assigned to core nodes (shard ownership map); RPC router forwards to owner (internal gRPC) or clients use consistent hash at edge.
- Metadata DB becomes shared Postgres + ParadeDB (already shared); sessions/rate limits already in Kvrocks (shared).
- Centrifugo switches from memory engine to its shared Redis-protocol engine for cross-node connections/publish/presence/history; core publishers can run on every node; clients keep the same binary Protobuf protocol and proto event bytes.
- Log replication per shard (primary + quorum replicas) for HA; RPO/RTO specified later.
- PM (docs/13) needs no extra seam: Postgres is already shared truth, `projects.activity_seq` is allocated in Postgres transactions, and `project:<project_id>` channels/publishes work through the same shared-engine Centrifugo path as rooms (project visibility/permission cache invalidates on membership version like room membership).
- Until then: single-node deployment; documented downtime for deploy/upgrade.
