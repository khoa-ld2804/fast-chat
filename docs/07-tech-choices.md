# 07 — Storage/Infra Tech Choices (ParadeDB, Kvrocks, Postgres, WAL)

## Bottom line

- **Realtime is Centrifugo, not a hand-rolled hub.** Standalone Centrifugo OSS (Go, Apache-2.0; pin exact release at M0 — current verified v6.10.6, Dec 14, 2026; memory engine v1 so no extra broker/Redis). Clients use Centrifugo's binary Protobuf client protocol and our raw proto-encoded `events.proto` payload bytes; core publishes via Centrifugo's gRPC server API after commit (async, never blocks ack), and Centrifugo proxy/credential auth validates sessions/room membership with core. No REST/JSON layer, no custom WebSocket streaming stack. Multi-node later swaps Centrifugo to its Redis-protocol engine (same client protocol/payloads).
- **v1 truth stores:** **Postgres + ParadeDB** (metadata + search index) + **custom WAL/snapshots per core shard** (messages) + **RustFS/S3-compatible blobs**. Postgres handles all transactional metadata; WAL keeps messages off the Postgres hot path.
- **ParadeDB is in v1** as the Postgres image (`pg_search` BM25; extension requires `pgvector`): metadata tables + derived `search_messages` projection. Single-node v1 keeps it in sync with an `AFTER INSERT/UPDATE/DELETE ON messages` trigger (same DB transaction as the SQL message write); the async WAL-tail indexer is the scale-out path that moves indexing off the write path. `SearchService.SearchMessages` is implemented (docs/02).
- **Kvrocks is in v1** as the shared TTL cache: session/token cache, rate limits, hot room state, and auth ceremonies. Ephemeral presence is owned by Centrifugo. It is **never truth**; loss is tolerated (Postgres/WAL remain authoritative).
- **ScyllaDB:** still deferred; drop-in `MessageLog` adapter option for horizontal history scale / multi-node.

## Component map

| Need | v1 | Scale / later |
|---|---|---|
| Auth, users, credentials, sessions, identities, rooms, memberships, reads, documents, attachments metadata, forum projections, audit, push tokens | **Postgres 18 + ParadeDB** (metadata truth) | same Postgres; read replicas later |
| Messages / room event log | Core shard writer + WAL segments + fsync group commit + snapshots (message truth) | ScyllaDB adapter or replicated shard log |
| Session token cache, rate limits, hot room state, auth ceremonies | **Kvrocks** (shared, TTL-bound, derived) | same Kvrocks (already multi-node safe via shared instance/cluster) |
| Realtime fan-out, typing, presence, short channel history | **Centrifugo** (standalone Go server; binary Protobuf protocol; raw proto bytes via gRPC server API; memory engine v1) | Centrifugo Redis-protocol engine for multi-node; ephemeral state only, never truth |
| Blobs | **RustFS** dev / S3-compatible prod | same + CDN |
| Search (messages) | **ParadeDB `pg_search` BM25** over trigger-synced `search_messages` (Lindera/IPADIC Japanese tokenization); Postgres FTS fallback not needed | async WAL-tail indexer (decouples writes) + vector search (`pgvector` already present) |
| Dev email | **Mailpit** (SMTP sink) | operator SMTP relay (prod) |
| Metrics/logs | Prometheus + structured logs | add tracing (OTel) |
| Local orchestration | **Podman Compose** (proxy, core, postgres/ParadeDB, kvrocks, rustfs, mailpit) | systemd/containers; same images |

## ParadeDB (Postgres + pg_search)

Verified (2026-12): ParadeDB Community is AGPL-3.0; `pg_search` 0.26.2 prebuilt for Postgres 15+ (Debian/Ubuntu/RHEL/macOS); full-text BM25 (Tantivy-based) + vector search; requires `pgvector` since 0.25.0; `CREATE EXTENSION pg_search CASCADE`; Enterprise features commercial.

v1 role:
- Single database image (`paradedb/paradedb`, Postgres 18) holds all metadata tables (docs/03 §2) and the search projection.
- Migration 0002 creates the `search_messages(message_id, room_id, sender_id, created_at, deleted_at, text, attachments)` table; migration 0006 replaces the index with `USING paradedb (message_id, (text::pdb.lindera(japanese)), room_id, sender_id, created_at)` and adds the `messages_search_sync` trigger on `messages` (INSERT/UPDATE/DELETE → `search_messages` upsert/delete).
- In single-node v1 the trigger keeps `search_messages` consistent in the same transaction as the SQL message write (edits replace text, deletes tombstone/clear visibility via `deleted_at`, physical deletes remove rows); the table stays derived/rebuildable. The async WAL-tail indexer remains the scale-out path so indexing lag never affects writes/acks.
- Search queries run in Postgres with membership filters (caller's joined rooms, optional workspace filter, `deleted_at IS NULL`) via `SearchService` over Bun (`uptrace/bun` + `pgdialect`) bound to the shared pgx pool (`stdlib.OpenDBFromPool`); 5s budget, default 25/max 50 page, opaque offset cursor. Core RPC only, not direct DB access from clients.
- **Do not make `search_messages` authoritative.** It is a derived projection, not truth for messages or metadata; it duplicates message text for search and excludes deleted rows (`deleted_at IS NULL`).
- License: AGPL-3.0 for Community — for a hosted SaaS review obligations (network-use source offer) or use ParadeDB Cloud/Enterprise; for a learning/self-host project it is fine. Requires the custom Postgres image/extension, not vanilla managed Postgres unless it supports `pg_search`.

## Kvrocks (cache / ephemeral)

Redis-protocol KV store on RocksDB (disk-backed, TTL, RESP). Chosen over Redis/Valkey because memory cost for TTL-heavy data is lower while remaining RESP-compatible with existing Go clients; persistence (AOF + RDB) gives warm restart without treating it as truth.

v1 role (key namespaces, docs/12 §2.3, docs/03 §3.4):
- `chat:sess:*` — session cache + revocation tombstones + refresh grace + user session sets (TTL = session expiry).
- `chat:rl:*` — token buckets for auth + API rate limits (per-IP/per-account/per-session); atomic via small Lua script or `INCR`+TTL.
- `chat:room:hot:*` — optional warm cache of recent events/last_seq per room; rebuilt from WAL/snapshot on miss. (Ephemeral presence lives in Centrifugo, not Kvrocks.)
- `chat:ceremony:*`, `chat:authcode:*` — single-use short-TTL ceremonies: WebAuthn challenges (5 min), OIDC state/nonce/verifier (10 min), TOTP enrollment (10 min), MFA challenges (5 min), one-time auth codes (60 s).

Config/persistence/eviction:
- `maxmemory 512mb` (configurable), `maxmemory-policy volatile-lru` (all keys TTL-bound; no no-TTL truth keys), `appendonly yes`, `appendfsync everysec`, RDB snapshots for faster warm start, password auth (`requirepass` via `KVROCKS_PASSWORD`), bind internal network only, loopback host port for dev.
- Loss/restart is safe: sessions reload read-through Postgres (revocation checked via Postgres on cache miss); rate limits fall back to in-process `x/time/rate` buckets; hot cache ignored; ceremonies fail closed `unavailable`; Centrifugo channel authorization falls back to Postgres fail-closed where needed. Kvrocks never holds data that cannot be recovered or safely dropped.
- Memory sizing: session entry ≈ 300B–1KB JSON; 1M sessions ≈ 0.3–1 GB worst case → `maxmemory` + LRU protects; prune expired sessions in Postgres daily.

## RustFS / S3-compatible blobs

- Dev: RustFS container (`127.0.0.1:9002` S3 API, console `9003`; internal `rustfs:9000`), bucket `chat-blobs` created by compose init; `S3_PUBLIC_ENDPOINT` points to `http://localhost:9002` so presigned URLs work from the browser.
- Prod: any S3-compatible store (RustFS cluster or external S3); presigned PUT/GET; CDN in front of downloads.
- Go client: `minio-go/v7` works against RustFS and S3 endpoints; HEAD verification in `CompleteUpload`; core never proxies blob bytes.

## Mailpit (dev SMTP)

- Dev: Mailpit (`smtp:1025`, web UI `127.0.0.1:8025`) captures verification, reset, and security-notice emails; no real mail leaves the host.
- Prod: operator SMTP submission (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, TLS mode, `MAIL_FROM`); generic templates, single-use links only, no secrets in logs.
- Tests use Mailpit or an in-process SMTP recorder; e2e extracts tokens from captured mail to complete verification/reset.

## ScyllaDB (deferred; MessageLog adapter v2)

Verified (2026-11): latest LTS 2026.1.x, feature line 2026.3.x (2026.3.6 latest; full-text search and vnodes migration GA, Tablets default for new keyspaces). Cassandra-compatible CQL, C++ shard-per-core, RF=3 + quorum typical.

Proven pattern (Discord): partition by `(channel_id, bucket)` with time/id bucket, cluster by time-sortable message id; 177 Cassandra nodes → 72 Scylla nodes; message insert p99 ~5 ms, historical fetch p99 ~15 ms after adding a Rust data-services layer with request coalescing; hot partitions still required bucketing.

Why not v1:
- Ops weight: cluster (3 nodes for quorum/HA) + tuning; overlaps with WAL learning goal and adds another stateful system beyond Postgres/ParadeDB/Kvrocks/RustFS.
- Latency: ack requires network write (LOCAL_QUORUM on same DC ~ sub-ms to few ms) vs in-process WAL group commit; single-node Scylla is a single point anyway.
- Ordering/idempotency remain application-level; per-room seq assignment and dedupe still need writer ownership or LWT (Paxos, slow) — don't build ordering on LWT.
- Data model constraints: one table per query pattern; partition size limits; bucketing `(room_id, bucket)` required; cross-room per-user listing needs duplicate index table.

When to adopt (MessageLog adapter v2):
- History no longer fits one node / multi-node core desired; use Scylla as durable history store with hot memory cache in core for recent messages.
- Schema sketch:
  ```sql
  CREATE TABLE messages (
    room_id uuid, bucket int, room_seq bigint,
    message_id uuid, sender_id uuid, kind smallint,
    text text, attachments blob/json,
    created_at timestamp, edited_at timestamp, deleted_at timestamp,
    PRIMARY KEY ((room_id, bucket), room_seq)
  ) WITH CLUSTERING ORDER BY (room_seq ASC);
  ```
  bucket = room_seq / 10000 or time window (whichever bounds partition size). Also `room_state(room_id PRIMARY KEY, last_seq bigint)` for loaded hot rooms; assign seq by shard owner/leader, not LWT per message. Writes batched by partition; `USING QUORUM`; tombstones for delete deferred (use null/text markers; avoid frequent updates in wide partitions? edits are point updates fine).
- Use Scylla's own commit log/replication for durability; core acks after DB write; drop custom WAL when adapter is active (hot cache still in memory).
- Not for: sessions, rooms metadata, auth ceremonies, search (full-text is limited vs ParadeDB), realtime fan-out (Centrifugo owns delivery).

## Go dependency policy (lean, proven libs — no hand-rolling risky code, no bloat)

Rule: don't implement security-critical or protocol-complex code yourself; use the smallest proven library that does the job. No frameworks, no ORMs, no big SDKs. Verified latest via proxy.golang.org Dec 2026 where listed; new entries pin latest stable at M0 after verification.

| Need | Library (allowlist) | Why this one | Rejected for bloat |
|---|---|---|---|
| OAuth2/OIDC login (PKCE, token exchange, ID token verification) | `golang.org/x/oauth2` v0.38.0 + `github.com/coreos/go-oidc/v3` v3.22.0 | official Go OAuth2 client + focused, widely deployed OIDC verifier; small surface; no session framework implied | `goth` (provider grab-bag, gorilla deps), `zitadel/oidc` (full OP/client framework), Auth0/Okta SDKs |
| Session tokens | stdlib `crypto/rand` + `crypto/sha256` (no library) | opaque 256-bit token issue/hash/lookup is ~50 lines; session framework (e.g. `scs`) ties to HTTP cookies/stores we don't use (gRPC metadata + custom cache) | authboss, gorilla/sessions, casdoor |
| Password hashing | `golang.org/x/crypto/argon2` (Argon2id, PHC encode ~30 lines) | standard, vetted KDF in x/crypto; parameters in docs/12 | bcrypt (64-byte cap, older), custom KDF |
| Passkeys / WebAuthn | `github.com/go-webauthn/webauthn` (pin latest stable at M0) | complete server ceremonies + verification, actively maintained | hand-rolled attestation/assertion parsing, passwordless frameworks |
| TOTP (RFC 6238/4226) | `github.com/pquerna/otp/totp` (pin latest stable at M0) | focused HOTP/TOTP/otpauth URI library, widely used | hand-rolled HMAC/TOTP, full 2FA frameworks |
| RPC | `connectrpc.com/connect` v1.21.1 + `google.golang.org/protobuf` | Connect + gRPC + gRPC-Web from one handler; ConnectRPC codegen (`buf`) | grpc-go alone (browser needs proxy), twirp, go-kit |
| Realtime server API client | Centrifugo gRPC server API proto client generated with `buf` from the pinned Centrifugo release; Centrifugo binary itself | typed publish/disconnect/presence calls over gRPC; no hand-rolled protocol; re-check proto/API at release pin | HTTP JSON server API (avoid JSON layer), custom WebSocket hub |
| Postgres | `github.com/jackc/pgx/v5` v5.13.0 (+ `pgxpool`); `github.com/uptrace/bun` v1.3.0 + `pgdialect` for `SearchService` queries only | pgx for explicit SQL; lightweight query builder bound to the same pgx pool via `stdlib.OpenDBFromPool` (`Store.BunDB()`) for search joins/filters | GORM, ent, sqlboiler, full ORM adoption |
| Kvrocks client | `github.com/redis/go-redis/v9` (pin latest stable at M0) | Kvrocks speaks RESP; mature client, pooling, Lua scripts for atomic buckets | custom RESP client, KV frameworks |
| Migrations | embedded SQL files + tiny migrate runner or `golang-migrate` CLI | no runtime dep bloat; tested forward/rollback | heavy migration frameworks |
| Blob presign (S3-compatible) | `github.com/minio/minio-go/v7` v7.4.1 | works with RustFS + S3-compatible endpoints; presign/HEAD APIs; lighter than full AWS SDK | full AWS SDK if not needed |
| SMTP mail | `net/smtp` + `crypto/tls` or lightweight `go-mail` (pin at M0) | submission + STARTTLS + templates; dev Mailpit has no auth/TLS | full mail frameworks |
| Config | stdlib env/flags (+ small typed config struct) | no lib needed | viper, koanf |
| Logging/metrics | stdlib `log/slog`, Prometheus client | minimal | zap/logrus, OpenTelemetry SDK until needed |
| Rate limiting | `golang.org/x/time/rate` (in-process fallback) + Kvrocks atomic buckets | official token bucket + shared state for multi-session limits | third-party limiter frameworks |
| Testing | stdlib `testing`, `testcontainers-go` (integration/e2e), `buf` CLI | no testify/mock frameworks needed (hand-written fakes per docs/09) | gomock/mockery on core path |

Crypto/OAuth/TLS/protocol: never hand-roll; stdlib or the libs above. Business logic, session cache, validation, WAL: hand-written, small, tested (docs/09). Every new dependency needs a one-line reason in PR and must beat the bloat bar.

## Project management (Projects) — implemented choices

Design source: `design/project-management.md`; **normative spec: `docs/13-project-management.md`**; UX summary: docs/04 §1.10; diagrams: docs/06 §12; frontend modules: docs/11 §8. **Implemented v1 (PM0–PM1 scope as built, 2026-12-19): these choices shipped in `migrations/0008_project_management.sql`, `internal/projects/**` (42 `ProjectService` RPCs) + `SearchService.SearchTasks`, `internal/realtime` `project:<id>`, and `clients/web/src/{routes,components,core,data}/projects/**`; they defer to docs/13 for exact fields/RPCs/limits.** Not yet built from the design choices below: web IndexedDB offline queue/outbox, List/board virtualization, full notification inbox UI, attachment PUT/download in web (see docs/14 §9).

- **Storage: reuse Postgres, no new datastore.** Project metadata (`projects`, `project_members`, `project_sections`, `labels`, `project_tasks`, `task_labels`, `task_checklist_items`, `task_comments`, `task_links`, `task_attachments`, `task_watchers`, `project_activity`, `pm_notifications`, `pm_idempotency`, `message_task_refs`) lives in the existing Postgres + ParadeDB database as transaction truth (single additive migration `0008_project_management.sql`, docs/13 §5.2), not in the message WAL log: tasks are low-volume metadata and never sit in the message hot path. `projects.task_seq` allocates `<KEY>-<number>` in the create transaction. `task_links` stores only `kind` + `ref_id` (or an https URL); message/doc/forum titles and snippets are resolved live on `GetTask` against caller permissions — no message bodies or titles copied into task tables.
- **Sections are data, not enum statuses.** Board columns are `project_sections` rows (name, kind `TODO`/`IN_PROGRESS`/`DONE`, fractional `rank`); completed state is derived from the DONE-kind section and never client-writable. Defaults seeded on create (five sections per docs/13 §3.1); ≤20 sections, ≥1 per kind.
- **Search: reuse ParadeDB `pg_search` BM25 + Lindera.** Add derived `search_tasks` projection `(task_id, project_id, workspace_id, visibility, title, description_markdown, label_names[], updated_at)` trigger-synced in the same transaction as `project_tasks` writes (INSERT / UPDATE of title/description/deleted_at/project_id / DELETE; not on checklist/rank/comment mutations), BM25 index with Lindera/IPADIC Japanese tokenization and title weighted above description. Queried via `SearchService.SearchTasks(query, workspace_id?, project_id?, limit, cursor)` with SQL visibility filtering. Rebuildable by migration/tooling; not truth. No Postgres-FTS fallback, no external search service, no pgvector needed in v1.
- **API: reuse ConnectRPC.** `ProjectService` + PM messages in `proto/chat/v1/chat.proto` + `ProjectEvent`/`UserEvent` additions in `events.proto` (all additive, `buf breaking` clean; exact surface docs/13 §6) over the existing HTTP/2 ConnectRPC transport and opaque bearer session tokens. Unary RPCs only: projects/members/sections/labels/tasks/checklist/comments, `BindTaskAttachment`/`UnbindTaskAttachment` (reuse `AttachmentService.CreateUpload(purpose=TASK_ATTACHMENT, room_id unset)`), `AddTaskLink`/`RemoveTaskLink`, `CreateTaskFromMessage`, `ResolveTaskRefs`, `SyncProject`, `ListMyTasks`, `ListNotifications`/`MarkNotificationsRead`; `MessageService.SendMessage` gains optional `task_refs[]` (≤5) for sharing tasks. Errors reuse the existing taxonomy (`version_conflict` = `failed_precondition`, duplicate key `already_exists`, permission `permission_denied`, missing/private identical `not_found`). No REST/JSON layer, no new gateway, no streaming task endpoint.
- **Realtime: reuse Centrifugo.** Subscribe per viewable project to `project:<project_id>` (≤50 channels per session; core authorizes via shared membership/permission resolver on subscribe and on membership/visibility change with the same ≤60 s revalidation + server-API disconnect as rooms). Publish `ProjectEvent{project_id, seq, type, sent_at_ms, oneof payload{full Project/Section/Label/Task/TaskComment snapshot or Deleted marker}}` via the existing gRPC server API after commit (async, never blocks ack; memory engine v1, Redis-protocol engine later multi-node). Mutations in one project are totally ordered by `activity_seq`; clients apply deterministically by `seq`, use `SyncProject({project_id, after_seq, limit?})` on gap/reconnect/foreground (compacted window → `full_snapshot=true` + snapshot then `ListTasks`). `user:<user_id>` carries coalesced `NotificationSummary` unread count; `ListNotifications` refreshes inbox on open/foreground. No per-task channels, no new broker.
- **Attachments: reuse RustFS/S3 presigned uploads.** `CreateUpload(purpose=TASK_ATTACHMENT)` → presigned PUT → `BindTaskAttachment({task_id, attachment_id, client_request_id})`; existing caps (≤20/task, 25 MiB each, docs/10), existing sweeper for unbound uploads (24 h; bound files exempt while bound, purged with task/project). No new object store, no public URLs, short-TTL presigned URLs, effective project permission enforced.
- **Optimistic concurrency: `base_version` + `client_request_id` + fractional rank.** Mutable entities carry `version` (`projects`, `project_sections`, `labels`, `project_tasks`, `task_checklist_items`, `task_comments`, `pm_notifications`); mutations carry `base_version` (where applicable), `client_request_id`, and idempotency rows in `pm_idempotency` (unique per user + method + request id; replay returns original result). Updates use explicit optional fields (proto presence) so untouched fields never overwrite concurrent edits; same-entity version mismatch → `version_conflict`, client rolls back optimistic patch, refetches, shows a notice with **Show latest**, keeps drafts where safe; no silent clobber, no retry loop. `MoveTask` takes `target_section_id` + `after_task_id` (or top) and server computes lexicographic fractional `rank` between neighbors under row locks (`FOR UPDATE`), rebalancing per docs/13 §5.1 when neighbors collide; clients never own ordering truth. Optimistic creates use `client_task_id` / `client_comment_id`; checklist items are ≤50/task. No CRDT/OT layer.
- **Offline: one pending mutation per entity, never a blind queue.** Drags/field edits/checklist/comment creates may queue in IndexedDB keyed by `client_request_id`; a second mutation to the same entity before flush either coalesces or aborts with a visible notice; conflicts on replay surface the same conflict notice. Project/section/label creation, attachments, links, invites, role changes require connection. Service worker caches shell/assets only, never API/project data.
- **Search & notifications read paths.** `SearchTasks` filters by caller visibility in SQL (WORKSPACE in workspace, member, or workspace owner/admin; `deleted_at IS NULL`; archived excluded unless `project_id` given and viewable). `pm_notifications` unread count is an index-only count on `(user_id, read_at)`; creation in the triggering transaction; no self-notification; consecutive identical `(kind, task, actor)` deduped in-transaction; inbox mark-read monotonic; web push/email digests are PM v2.
- **No new runtime dependencies (web or core).** Web keeps 0 runtime JS deps: drag/drop, windowing, popovers, date grid, markdown preview/editor reuse existing primitives/stdlib; `core/projects` is pure TypeScript with Node tests; mock backend deterministic under `VITE_CHAT_MODE=mock`. Core adds no Go dependency beyond the existing Connect/Centrifugo/Postgres stack.
- **Drag/drop: native Pointer Events, not HTML5 Drag and Drop (nor a library).** Pointer Events give one code path for mouse/touch/pen with `setPointerCapture`, explicit activation thresholds (4px mouse / 180ms touch long-press), reliable touch behavior (HTML5 DnD does not work on touch), transform-only overlay + drop placeholder/insertion indicator/edge autoscroll without browser ghost-image quirks, and clean cancel semantics (`pointercancel`/Esc). HTML5 DnD's `dataTransfer` model and inconsistent dragenter/dragleave add cross-browser edge cases and no touch parity; a drag library violates the zero-dependency budget for one board surface. Keyboard parity is an explicit move-mode state machine (Space/arrows/Enter/Esc + `Move to…` menu), which HTML5 DnD would not provide either. Server ordering is validated from neighbor ids, so client drag code never owns truth.
- **Virtualized views: tiny internal windowing helper, no virtualization library.** List uses fixed-row-height windowing (density-driven 36/40/44px rows, overscan 8) beyond 80 rows per group; Board columns use `content-visibility: auto` first, then optional per-column windowing beyond 60 cards. Cards are memoized by `id + version`; drag overlay lives on its own transform layer. No new dependency; measured against the PM2 perf budget (500-task board render p95 ≤ 300 ms, docs/13 §10).
- **Rejected alternatives.** A dedicated project DB or using Kvrocks as task store (Kvrocks remains ephemeral TTL cache only: rate limits/session cache, never task truth); storing tasks as chat messages/thread replies (poor filtering, ordering, sections, permissions, search); copying message/doc/forum titles or bodies into tasks/links (stale data + private-data leak; live resolution only); per-task Centrifugo channels or streaming task endpoints (fan-out/subscription explosion, plain reads fit unary RPC); fixed 5-value status enum instead of user-editable sections (docs/13 requires custom ordered sections with TODO/IN_PROGRESS/DONE kinds); CRDT positions/OT (complexity far beyond need); HTML5 DnD or third-party drag/virtualization/date/Markdown libraries (touch parity + zero-dep budget); raw hex status colors or an "info" label tone outside the 5-tone enum (semantic tokens across 10 themes only); milestones, real subtasks, calendar view, timeline, reminders or push in v1 (PM v2 per docs/13 §2); running `design/penpot/build_penpot.py` or hand-editing `.penpot` instead of Penpot MCP (forbidden repo rule).

## Other options considered

- **Redis/Valkey:** memory-only cache at small scale; Kvrocks chosen for lower memory cost with TTL data + disk persistence. Both are RESP-compatible; Kvrocks is not a truth store either.
- **Postgres as message store (v1 simple path):** acceptable for tiny scale, but write amplification + index bloat + history scans make it a poor fit for p99 goals and custom WAL learning; keep Postgres out of message hot path.
- **Scylla + ParadeDB combined:** at scale, Scylla = message history truth, ParadeDB = async search projection from WAL indexer; do not query Scylla for search.
- **SQLite dev adapter:** dropped; dev/tests use the same Postgres+ParadeDB image to avoid dialect drift (docs/09 §2).
- **Hand-rolled realtime hub / server-streaming `Subscribe`:** dropped in favor of Centrifugo (locked direction); avoids owning connection state, reconnects, heartbeats, presence, queue backpressure and multi-node fan-out. Cost accepted: one extra Go service (memory engine single binary), binary Protobuf protocol config, and proxy/authz surface. **Centrifugo JSON protocol / REST JSON server API:** rejected — binary Protobuf protocol + raw proto event bytes + gRPC server API keep one schema and no JSON drift. Centrifugo's Redis-protocol engine is deferred until multi-node (v1 memory engine only).
