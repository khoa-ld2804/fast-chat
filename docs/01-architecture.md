# 01 — Architecture

## 1. Goals and constraints

- Low-latency writes: client → core over one persistent gRPC/Connect HTTP/2 channel; ack after durable commit.
- One transport for commands **and** realtime: ConnectRPC (Connect + gRPC + gRPC-Web) with protobuf binary over HTTP/2; realtime is a server-streaming RPC (`RealtimeService.Subscribe`) on the same channel. No external message broker or WebSocket gateway.
- In-process fan-out hub: room shard commit → hub → per-subscriber bounded queues → gRPC streams.
- Single source of truth in the core (Go stable, Zig extreme). Thin clients: no business rules that affect consistency/security.
- Lightweight auth: opaque random session tokens (hashed server-side; Postgres truth + Kvrocks cache), no JWT; email/password + passkeys (WebAuthn) + SSO (OIDC) + MFA TOTP with recovery codes and step-up (docs/12).
- Modular adapters: metadata store, session/rate-limit cache, message log, blob store, mailer, push provider, event hooks.
- Data roles: **Postgres + ParadeDB** = metadata truth + BM25 search; **custom WAL/group commit + snapshots** = message truth; **Kvrocks** = derived/ephemeral cache (sessions, rate limits, presence, ceremonies, hot room cache); **RustFS/S3** = blobs; **Mailpit** = dev SMTP.
- v1 single-node topology; design leaves multi-node seams (sharded core, replicated metadata, Redis-protocol fan-out through the hub interface).

## 2. System diagram

```
                     HTTPS (auth pages, API, static) + HTTP/2 (ConnectRPC stream)
          ┌──────────────────────────────────────────────────────────────┐
          │                                                              ▼
 ┌────────┴─────────┐   one HTTP/2 channel: unary RPCs + Subscribe stream ┌─────────────┐
 │  Clients         │ ────────────────────────────────────────────────▶ │ Reverse     │
 │  Qwik web        │   Connect / gRPC / gRPC-Web, protobuf binary       │ proxy/TLS   │
 │  Rune desktop    │ ◀──────────────────────────────────────────────── │ (Caddy, h2) │
 │  Swift mobile    │        single-stream multiplexed responses          └──────┬──────┘
 └───────┬──────────┘                                                          │ HTTP/2 (h2c loopback)
         │ presigned PUT/GET (RustFS/S3, CDN)                                   ▼
         │                  ┌─────────────────────────────────────────────────────────────┐
         │                  │ Core (Go 1.27; Zig later, same proto)                       │
         │                  │  ConnectRPC handler ── auth interceptors ── session cache  │
         │                  │  AuthService + /auth HTTP endpoints (OIDC, verify, reset)  │
         │                  │  Realtime hub (subscriptions, queues, heartbeat, presence) │
         │                  │  Room shards ── WAL group commit + snapshots ── hot cache  │
         │                  │  Adapters: metadata, kv, blob presign, mail, push(later)   │
         │                  └───┬───────────────┬───────────────┬───────────────┬────────────┘
         │                      │ SQL           │ Redis proto   │ S3 API        │ SMTP
         │                      ▼               ▼               ▼               ▼
         │              ┌──────────────┐ ┌────────────┐ ┌────────────┐ ┌──────────────┐
         └─────────────▶│ Postgres +   │ │ Kvrocks    │ │ RustFS     │ │ Mailpit (dev)│
                        │ ParadeDB     │ │ cache      │ │ (S3 API)   │ │ SMTP :1025   │
                        │ metadata +   │ │ sessions,  │ │ blobs,     │ │ web  :8025   │
                        │ pg_search    │ │ limits,    │ │ CDN/GET    │ │ prod: SMTP   │
                        │ BM25 index   │ │ presence,  │ └────────────┘ └──────────────┘
                        └──────────────┘ │ ceremonies │
                                         └────────────┘
```

## 3. Components

### 3.1 Reverse proxy / edge
- Terminates TLS; speaks HTTP/2 (h2c) to core; no WebSocket upgrade needed (Subscribe is a normal HTTP/2 server stream).
- Serves static Qwik assets and CDN redirects; enforces body limits, request timeouts for unary RPCs (streams exempt from response timeout), `Origin` allowlist for browser CORS, forwards `X-Request-Id`.
- `/metrics` and admin endpoints are not exposed through the proxy.

### 3.2 Core (`server/go`, `server/zig`)
Single deployable exposing:
1. **ConnectRPC handler** (`connectrpc.com/connect` + protobuf; protocols Connect, gRPC, gRPC-Web) for all services in `proto/chat/v1/chat.proto` and `events.proto`, including server-streaming `RealtimeService.Subscribe`.
2. **Auth surface** — `AuthService` RPCs + HTTPS OIDC redirect endpoints `GET /auth/oidc/{provider}/start` and `/auth/oidc/{provider}/callback` (docs/12); verification/reset links open SPA routes that call Connect RPCs; `/healthz`, `/readyz`, `/metrics` on the admin listener `:9100`.
3. **Auth interceptors** — validate opaque bearer token via Kvrocks session cache (read-through Postgres), enforce session expiry/revocation, step-up window, per-session rate limits, Origin checks.
4. **Session cache** — Kvrocks-backed with in-process hot LRU; write-through Postgres on login/refresh/revoke/step-up; `last_used` flushed async.
5. **Realtime hub** — in-process registry `session → stream → subscriptions`; bounded per-stream queues (256 events); fan-out filters events by room membership + session visibility; emits heartbeats (20 s idle), `StreamReady` on open, ends streams on session revoke; presence updates to Kvrocks. No replay buffer: history reconciliation is authoritative.
6. **Room shards** — N shards, each with one writer goroutine/thread; rooms assigned by hash(room_id) % N. Writer assigns per-room `room_seq`, appends to WAL, applies to hot state, wakes group commit, then hands committed events to the hub.
7. **Hot room cache** — recent messages ring per active room, last_seq, recent client_message_id → message_id map; optional Kvrocks warm cache.
8. **Message log** — WAL segments + snapshots per shard; group commit fsync; cold segments offloaded to object storage (adapter). Message truth (Postgres holds only projections/search index).
9. **Search indexer** — async projection from WAL/outbox into Postgres `search_messages` with ParadeDB `pg_search` BM25 index (docs/03, docs/07); never on write path.
10. **Adapters** — interfaces listed in §6.

Zig extreme implements the same core contract. See risk R1 for protocol stack strategy.

### 3.3 Metadata + search store (Postgres + ParadeDB)
Postgres 18 with ParadeDB extensions (`pg_search`, `pgvector`) as the single database image. Truth for users, credentials, sessions, identities, rooms, memberships, read states, documents, forum projections, attachments, push tokens, auth audit. `pg_search` BM25 index over `search_messages` for message search. No SQLite dev adapter: tests and dev use the same Postgres/ParadeDB image (docs/09).

### 3.4 Kvrocks (cache/ephemeral)
Redis-protocol KV store for: session/token cache, rate limits, presence and hot room state, short-lived ceremonies (WebAuthn, OIDC state/nonce, TOTP enrollment, MFA challenge, one-time auth codes). TTL-bound keys, `maxmemory` + volatile-lru; AOF everysec + snapshots for warm restart. Never truth: Postgres/WAL remain authoritative; loss degrades gracefully (docs/12 §2.3).

### 3.5 Blob storage (RustFS / S3-compatible)
RustFS in dev (S3-compatible, single-node with disk); any S3-compatible store in prod. Presigned PUT for upload (15 min; multipart for >8 MiB), presigned/CDN GET for download. Core never proxies blob bytes.

### 3.6 Mail (Mailpit dev / SMTP prod)
Verification, password reset, and security notice emails via SMTP adapter. Dev: Mailpit catches all mail (`smtp:1025`, web UI `:8025`); prod: operator SMTP (TLS/auth). Templates generic, no sensitive content beyond single-use links (docs/12 §9).

### 3.7 Clients
See `docs/04-clients-and-design.md`. Each client has: auth/session storage, ConnectRPC client (`connect-web` for Qwik; `tonic` gRPC for Rune; `grpc-swift 2` or `connect-swift` for Swift), one persistent HTTP/2 channel carrying unary RPCs + `Subscribe` stream, local SQLite/IndexedDB cache, sync engine, UI layer.

## 4. End-to-end flows

### 4.1 Auth (see docs/12 for full flows + state machines)
- **Email/password:** `AuthService.RegisterEmail` → verification email (Mailpit dev) → `VerifyEmail` → `LoginEmail` → `AuthResult` (`SessionGrant` or `MfaChallenge` → `CompleteMfa`). Token = `ct1_` + 32 random bytes base64url; only SHA-256 stored in Postgres; cached in Kvrocks.
- **Passkey:** `BeginPasskeyRegistration` / `FinishPasskeyRegistration` (authenticated, step-up) and `BeginPasskeyAssertion` / `FinishPasskeyAssertion` (LOGIN or STEP_UP) via go-webauthn.
- **OIDC:** system browser → `GET /auth/oidc/{provider}/start` (PKCE + state cookie + nonce) → IdP → callback → one-time `cta_` code (fragment for web, loopback for native) → `AuthService.ExchangeAuthCode` → `SessionGrant`/`MfaChallenge`.
- All subsequent API calls = ConnectRPC with `authorization: Bearer ct1_...` metadata. Refresh via `SessionService.RefreshSession`; logout via `Logout`/`LogoutAll`.

### 4.2 Open realtime connection (same HTTP/2 channel)
1. Client calls `RealtimeService.Subscribe({rooms:[{room_id}...]})` with bearer metadata; 1–200 distinct rooms, max 4 streams/session.
2. Auth interceptor validates token/session (Kvrocks → Postgres fallback); rejects revoked/expired with `unauthenticated` / ends with `aborted/session_revoked`.
3. Core validates membership for every room (any hidden/missing → whole request `not_found/room_not_found`), registers stream in hub with bounded queue, records presence in Kvrocks (`chat:presence:room:<id>`), sends `StreamReady{stream_id, room_ids, server_timestamp_ms}` as first frame.
4. Client runs catch-up for each subscribed room (`GetHistory` for GROUP/DIRECT, `ListForumPosts`/`ListForumComments` for FORUM, `GetDocument` for DOCUMENT), then applies live events by contiguous `room_seq`; `TypingEvent`, `UserEvent`, `PresenceEvent` handled by type (no seq).
5. Hub sends `Heartbeat` every 20 s idle; client treats 45 s silence as dead and reconnects with exponential backoff + jitter. On reconnect or foreground, repeat from step 1 + catch-up.
6. Session revoke: hub ends streams with `aborted/session_revoked`; refresh keeps the stream open (stream validated at open; periodic revalidation uses session cache; expired refresh → `unauthenticated`).

### 4.3 Send message (write path)
1. Client generates `client_message_id` (UUIDv7), renders optimistic message, calls `MessageService.SendMessage` on the same HTTP/2 channel.
2. Auth interceptor validates opaque token → user_id; authz validates membership (cache → DB fallback); rate/size limits checked (Kvrocks token bucket + in-process fallback).
3. Shard writer checks recent `client_message_id` map for sender; duplicate → return stored message (no new seq).
4. Writer assigns `room_seq`, builds log record, enqueues into group commit; waits for fsync (default durable mode).
5. On commit: apply to hot cache, respond to caller with committed `Message`; hand `RoomEvent` to in-process hub (async, never blocks commit/ack).
6. Hub fans out to subscribed streams (per-stream queues); sender reconciles optimistic entry by `client_message_id` (idempotent).
7. Other members receive live event with `room_seq`; apply in order; on gap → `GetHistory` (docs/02).

### 4.4 History / gap fill
- `MessageService.GetHistory(room_id, after_seq?, before_seq?, limit)` returns committed messages ascending plus `has_more`, served from hot cache then log segments.
- Clients keep `last_applied_seq` per room; on any seq gap, stream reconnect, foreground, or periodic visible-room sync, call `GetHistory`. The stream has no replay buffer; core history is always authoritative.

### 4.5 Upload + send attachment
1. `AttachmentService.CreateUpload(filename, content_type, size)` → validates, creates pending attachment row, returns presigned PUT URL(s) + `attachment_id` (RustFS/S3).
2. Client PUTs directly to RustFS/S3 (HTTPS).
3. `AttachmentService.CompleteUpload(attachment_id)` → verifies object via HEAD, marks ready, returns `Attachment`.
4. `MessageService.SendMessage(kind=IMAGE|FILE|AUDIO, attachment_ids=[...])`.
5. Download URL = CDN/presigned GET; clients cache locally.

### 4.6 Realtime recovery on mobile/background
- OS suspends app → HTTP/2 stream drops. On `foreground`/resume: reconnect channel + `Subscribe` with current token; after `StreamReady`, run catch-up `GetHistory(after_seq=last_seq)` for each cached active room (FORUM: refresh pages; DOCUMENT: `GetDocument`). Push notification wakes app for offline messages (later milestone; presence from Kvrocks informs push suppression).

## 5. Deployment (v1 single node) — Podman Compose topology

Normative local/dev stack is Podman Compose (`deploy/compose.yaml`); prod is the same images with external secrets/TLS. All containers share one network; only `proxy`, RustFS (dev presigned URLs), Mailpit (dev), and loopback-bound services are published to the host.

| Service | Image / build | Ports (host → container) | Purpose / persistence |
|---|---|---|---|
| `proxy` | Caddy (or Nginx) | `8080:80`, `8443:443` (prod `80/443`) | TLS termination, HTTP/2 to core, static web build, CORS/body limits |
| `core` | built `server/go/cmd/core` (Go 1.27.x) | `127.0.0.1:9000:9000` API; `127.0.0.1:9100:9100` admin | ConnectRPC API + auth HTTP; `/healthz`, `/readyz`, `/metrics` on 9100; WAL volume `/var/lib/chat` |
| `postgres` | `paradedb/paradedb` (Postgres 18 + `pg_search` + `pgvector`) | `127.0.0.1:5432:5432` | metadata truth + BM25 search; volume `pgdata` |
| `kvrocks` | `apache/kvrocks` (pin latest stable) | `127.0.0.1:6666:6666` | session cache, rate limits, presence, ceremonies, hot room state; volume `kvrocksdata`; password auth |
| `rustfs` | RustFS (S3-compatible) | `127.0.0.1:9002:9000` S3 API, `127.0.0.1:9003:9001` console | blobs; bucket `chat-blobs` created by init job; volume `rustfsdata` |
| `mailpit` | `axllent/mailpit` (dev only) | `127.0.0.1:1025:1025` SMTP, `127.0.0.1:8025:8025` web UI | dev SMTP sink; not deployed in prod |
| `web` | Qwik static build served by `proxy` | via proxy | preview/dev UI (prod: same static assets/CDN) |

- Addressing inside compose: `postgres:5432`, `kvrocks:6666`, `rustfs:9000`, `mailpit:1025`, `core:9000`, `core:9100`; public origin `APP_PUBLIC_URL` (dev `http://localhost:8080`, prod `https://chat.example.com`); S3 public endpoint for presigned URLs (`S3_PUBLIC_ENDPOINT`, dev `http://localhost:9002`).
- Health: core `GET /healthz` (process alive, 200), `GET /readyz` on :9100 (ready when WAL open/replayed, Postgres + ParadeDB reachable, Kvrocks reachable, RustFS reachable; degraded mode details docs/03 §7; 503 + JSON reasons when not ready), `GET /metrics` Prometheus on :9100 (internal only; compose/Podman healthchecks wired to `/healthz`).
- Migrations: embedded SQL migrations in the core binary applied by `core migrate` (or `cmd/migrate`) at startup/one-shot job before core serves; forward migrations versioned, tested forward + rollback (docs/08 §2.4); ParadeDB extension creation and BM25 index DDL are part of migrations. Kvrocks requires no schema (keys are prefixed, TTL-bound); index bootstrap is a migration/backfill job.
- Processes in prod: `proxy`, `core`, `postgres` (ParadeDB), `kvrocks`, `rustfs`/external S3, SMTP (external). Single host with persistent WAL disk (NVMe for benchmark targets).
- Multi-node later: hub adapter interface allows cross-node stream routing (e.g., internal gRPC or Redis-protocol pub/sub); core remains single writer until sharding-by-owner/replication milestone. Sessions/rate limits/presence in shared Kvrocks already support multi-node.

## 6. Adapter interfaces (core-internal, extensible via gRPC/HTTP webhooks later)

| Adapter | Responsibility | v1 impl |
|---|---|---|
| `OIDCProvider` | discovery, PKCE authorize URL, code exchange, ID token verification | `coreos/go-oidc/v3` + `x/oauth2`; fake OIDC IdP in tests |
| `WebAuthn` | passkey registration/assertion ceremonies | `go-webauthn/webauthn` |
| `MetadataStore` | users, credentials, sessions, identities, rooms, memberships, reads, attachments, push subs, audit, search index | Postgres + ParadeDB |
| `MessageLog` | append/read/replay per shard, segments, snapshots, cold offload | local WAL + object-store snapshot/segments |
| `SessionStore` | token hash → session record; revocation tombstones; TTL | Kvrocks cache + MetadataStore write-through |
| `StateCache` | rate limits, presence, ceremonies, hot room state | Kvrocks |
| `BlobStore` | presign PUT/GET, HEAD, multipart | S3-compatible (RustFS dev) |
| `Mailer` | verification/reset/security emails | SMTP (Mailpit dev) |
| `Hub` | in-process subscribe/fan-out per stream queue | Go channels; multi-node adapter later |
| `PushProvider` | deliver offline notification | APNs/FCM later |
| `EventHook` | notify external adapters/webhooks on committed events | out-of-scope v1; async best-effort later |

Zig build mirrors these as compile-time interfaces. No plugin runtime (Lua etc.) in v1.

## 7. Non-functional targets (verify with benchmarks; baseline hardware documented per run)

- Write ack (durable, local NVMe, single shard, 1 message): p50 ≤ 1 ms, p99 ≤ 10 ms; fsync group commit max wait 2 ms / batch 256.
- Core commit → hub fan-out enqueue: p99 ≤ 1 ms local (in-process, no network hop).
- End-to-end server work (receive → stream send enqueued): p99 ≤ 5 ms excluding network/fsync variance.
- Stream fan-out to 10k subscribers in one node (benchmark fixture): document measured latency/CPU/memory per stream, no fixed promise until measured.
- Session lookup: p99 ≤ 50 µs in-process LRU; ≤ 1 ms on Kvrocks hit; Postgres fallback ≤ 5 ms.
- Hot memory: bounded per room (default 200 messages) + stream queues (256 events × stream) + session LRU; no unbounded per-room growth.
- Availability v1: single node; crash recovery from WAL; RPO = 0 for acked durable messages (same disk), RTO = replay time from snapshot + WAL tail.

## 8. Technology versions (verified 2026-12)

- Go 1.27.5 (Dec 8, 2026) — stable core.
- Zig 0.17.1 (Nov 3, 2026) — extreme core; expect language/std churn.
- ConnectRPC Go (`connectrpc.com/connect`) + `google.golang.org/protobuf`; `connect-web` for Qwik; `tonic` for Rust; `grpc-swift 2` / `connect-swift` for Swift.
- Postgres 18 + ParadeDB (pg_search 0.26.2, pgvector) — metadata + BM25 search.
- Kvrocks latest stable 2.x — cache (pin exact version at M0; verified at implementation).
- RustFS latest stable — S3-compatible blob store (dev).
- Mailpit latest stable — dev SMTP.
- Podman + Podman Compose — local topology.
- Qwik 1.x stable vs 2.0 RC (rc.6 Dec 6, 2026): pin v1 line unless project accepts RC churn.
- Rune (anomalyco/rune) — pre-release, pin a revision; spike required.
- Skip 1.9.x / SkipUI, Skip Lite mode — verify each needed module/API in spike.
- DTCG Design Tokens Format Module 2025.10 (Oct 28, 2025).
