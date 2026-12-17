# 07 — Storage/Infra Tech Choices (ParadeDB, ScyllaDB, Postgres)

## Bottom line

- **Realtime is not a database choice.** Centrifugo does realtime (fan-out, subscriptions, presence, recovery). ScyllaDB is a persistence engine for message history at scale.
- **v1 truth stores:** Postgres (metadata) + custom WAL/snapshots per core shard (messages) + S3-compatible blobs. No ScyllaDB, no ParadeDB in the hot path.
- **ParadeDB:** deferred to search milestone; async index from committed message log, never on write path.
- **ScyllaDB:** deferred; drop-in `MessageLog` adapter option for horizontal history scale / multi-node.

## Component map

| Need | v1 | Scale / later |
|---|---|---|
| Auth, users, rooms, memberships, reads, attachments metadata, push tokens | Postgres (baseline adapter; SQLite dev) | same Postgres; read replicas later |
| Messages / room event log | Core shard writer + WAL segments + fsync group commit + snapshots | ScyllaDB adapter or replicated shard log |
| Sessions | In-process sharded cache + Postgres write-through | Redis/Valkey or shared Postgres cache |
| Realtime fan-out, presence, short recovery | Centrifugo v6 memory engine | Centrifugo + Redis engine, multiple nodes |
| Blobs | S3-compatible (MinIO dev) | same + CDN |
| Search (messages) | Postgres FTS (tsvector) or none | ParadeDB `pg_search` (BM25) async indexer |
| Metrics/logs | Prometheus + structured logs | add tracing (OTel) |

## ParadeDB

Verified (2026-12): ParadeDB Community is AGPL-3.0; `pg_search` 0.26.2 prebuilt for Postgres 15+ (Debian/Ubuntu/RHEL/macOS); full-text BM25 (Tantivy-based) + vector search; requires `pgvector` since 0.25.0; `CREATE EXTENSION pg_search CASCADE`; Enterprise features commercial.

Fit:
- Good for chat search (BM25 message search, filters by room/user/date, later semantic search) inside Postgres.
- **Do not put the message write path through it.** Messages live in the core log (WAL truth). Search is an async projection: outbox/WAL tail → indexer worker → `search_messages` table (message_id, room_id, sender_id, created_at, text, attachments meta) with `pg_search` index. Search is eventually consistent (sub-second to seconds). Deleted messages tombstoned in index.
- Search RPC (`SearchService.SearchMessages`) is a separate later milestone; clients query core gRPC, core queries Postgres/ParadeDB.
- v1 alternative if search wanted early: `tsvector` GIN index + `websearch_to_tsquery` in same Postgres; no extension beyond pgvector.
- License: AGPL-3.0 for Community — for a hosted SaaS you must review obligations (network-use source offer) or use ParadeDB Cloud/Enterprise; for a learning/self-host project it is fine. Note it requires a custom Postgres image/extension installation, not vanilla managed Postgres unless supported.
- Tables to mirror: messages text/room/user/time; attachments metadata; tombstones; NOT full WAL/session data.

## ScyllaDB

Verified (2026-11): latest LTS 2026.1.x, feature line 2026.3.x (2026.3.6 latest; full-text search and vnodes migration GA, Tablets default for new keyspaces). Cassandra-compatible CQL, C++ shard-per-core, RF=3 + quorum typical.

Proven pattern (Discord): partition by `(channel_id, bucket)` with time/id bucket, cluster by time-sortable message id; 177 Cassandra nodes → 72 Scylla nodes; message insert p99 ~5 ms, historical fetch p99 ~15 ms after adding a Rust data-services layer with request coalescing; hot partitions still required bucketing.

Why not v1:
- Ops weight: cluster (3 nodes for quorum/HA) + tuning; overlaps with Centrifugo engine choice and WAL learning goal.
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
- Not for: sessions, rooms metadata, search (full-text is limited vs ParadeDB), realtime subscriptions (Centrifugo).

## Go dependency policy (lean, proven libs — no hand-rolling risky code, no bloat)

Rule: don't implement security-critical or protocol-complex code yourself; use the smallest proven library that does the job. No frameworks, no ORMs, no big SDKs. Verified latest via proxy.golang.org Dec 2026:

| Need | Library (allowlist) | Why this one | Rejected for bloat |
|---|---|---|---|
| OAuth2/OIDC login (PKCE, token exchange, ID token verification) | `golang.org/x/oauth2` v0.38.0 + `github.com/coreos/go-oidc/v3` v3.22.0 | official Go OAuth2 client + focused, widely deployed OIDC verifier; small surface; no session framework implied | `goth` (provider grab-bag, gorilla deps), `zitadel/oidc` (full OP/client framework, more than needed), Auth0/Okta SDKs |
| Session tokens | stdlib `crypto/rand` + `crypto/sha256` (no library) | opaque 256-bit token issue/hash/lookup is ~50 lines; session framework (e.g. `scs`) ties to HTTP cookies/stores we don't use (gRPC metadata + custom cache). Reuse `scs` only if a cookie-based web session layer is later needed | authboss, gorilla/sessions, casdoor |
| Password hashing | none in v1 (OAuth only); `golang.org/x/crypto/argon2` if ever needed | never store passwords unless a provider requires it | bcrypt cost tuning / custom KDF |
| RPC | `connectrpc.com/connect` v1.21.1 + `google.golang.org/protobuf` | Connect + gRPC + gRPC-Web from one handler; needs ConnectRPC codegen (`protoc-gen-connect-go` / `buf`) | grpc-go alone (browser needs proxy), twirp, go-kit |
| Postgres | `github.com/jackc/pgx/v5` v5.13.0 (+ `pgxpool`, stdlib `database/sql` optional) | fastest mature Go PG driver; no ORM; explicit SQL | GORM, ent, sqlboiler |
| Migrations | embedded SQL files + tiny migrate runner or `golang-migrate` CLI | no runtime dep bloat | heavy migration frameworks |
| Blob presign (S3-compatible) | `github.com/minio/minio-go/v7` v7.4.1 | works with MinIO + S3-compatible endpoints; presign/HEAD APIs; lighter than full AWS SDK for dev/prod parity (use aws-sdk-go-v2 if S3-only enterprise features needed) | full AWS SDK if not needed |
| Config | stdlib env/flags (+ small typed config struct) | no lib needed | viper, koanf |
| Logging/metrics | stdlib `log/slog`, Prometheus client if metrics needed | minimal | zap/logrus, OpenTelemetry SDK until needed |
| Rate limiting | `golang.org/x/time/rate` | official token bucket, tiny; or ~30-line bucket | third-party limiter frameworks |
| Testing | stdlib `testing`, `testcontainers-go` (integration/e2e), `buf` CLI | no testify/mock frameworks needed (hand-written fakes per docs/09) | gomock/mockery on core path |

Crypto/OAuth/TLS/protocol: never hand-roll; stdlib or the libs above. Business logic, session cache, validation, WAL: hand-written, small, tested (docs/09). Every new dependency needs a one-line reason in PR and must beat the bloat bar.

## Other options considered

- **Redis/Valkey:** session store + Centrifugo engine at multi-node; not truth store for messages.
- **Postgres as message store (v1 simple path):** acceptable for tiny scale, but write amplification + index bloat + history scans make it a poor fit for p99 goals and custom WAL learning; keep Postgres out of message hot path.
- **Scylla + ParadeDB combined:** at scale, Scylla = message history truth, ParadeDB = async search projection from Postgres indexer; do not query Scylla for search.
