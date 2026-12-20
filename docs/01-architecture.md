# 01 — Architecture

## 1. Goals and constraints

- Low-latency writes: client → core over one persistent gRPC/Connect HTTP/2 channel; ack after durable commit.
- Two transports, one protobuf contract: **RPC** via ConnectRPC (Connect + gRPC + gRPC-Web, protobuf binary over HTTP/2); **realtime** via **Centrifugo** (Go, Apache-2.0, pin exact release at M0; memory engine v1), using its binary Protobuf client protocol and carrying our raw `events.proto` payload bytes. No REST/JSON API layer; no separate message broker.
- Realtime fan-out: room shard commit → core publisher → Centrifugo gRPC server API → subscribed clients. Centrifugo owns connections, subscriptions, heartbeats/reconnect, short history, presence views, and push/disconnect server calls (after core-authorized channel checks); core owns durable history, ordering, authz, and event truth.
- Single source of truth in the core (Go stable, Zig extreme). Thin clients: no business rules that affect consistency/security.
- Lightweight auth: opaque random session tokens (hashed server-side; Postgres truth + Kvrocks cache), no JWT; email/password + passkeys (WebAuthn) + SSO (OIDC) + MFA TOTP with recovery codes and step-up (docs/12).
- Modular adapters: metadata store, session/rate-limit cache, message log, blob store, mailer, push provider, event hooks.
- Data roles: **Postgres + ParadeDB** = metadata truth + BM25 search; **custom WAL/group commit + snapshots** = message truth; **Kvrocks** = derived/ephemeral cache (sessions, rate limits, ceremonies, hot room cache); **RustFS/S3** = blobs; **Mailpit** = dev SMTP.
- v1 single-node topology; design leaves multi-node seams (sharded core, replicated metadata, Centrifugo shared Redis-protocol engine for horizontal realtime).

## 2. System diagram

```
Clients: Qwik web, Rune native (desktop + mobile from one Rust codebase)
  │ RPC: ConnectRPC over HTTP/2, protobuf binary ──▶ proxy ──h2c──▶ Core
  │ Realtime: Centrifugo binary Protobuf protocol ──▶ proxy ──WS/HTTP-stream──▶ Centrifugo
  │ Presigned PUT/GET: HTTPS direct (RustFS/S3, CDN)
Core ──gRPC server API (publish raw events.proto bytes)──▶ Centrifugo
Core ◀──subscription/user authz checks──▶ Centrifugo
Clients ◀──room:<room_id> / user:<user_id> publications── Centrifugo

┌─────────────────────────────────────────────────────────────────────────────┐
│ Core (Go 1.27; Zig later, same proto)                                       │
│  ConnectRPC handler ── auth interceptors ── session cache                    │
│  AuthService + /auth HTTP endpoints (OIDC, verify, reset)                   │
│  Realtime publisher (Centrifugo gRPC server API, after commit; ephemeral     │
│  SendTyping / presence helpers)                                             │
│  Room shards ── WAL group commit + snapshots ── hot cache                   │
│  Adapters: metadata, kv, blob presign, mail, push(later)                    │
└───┬───────────────┬───────────────┬───────────────┬─────────────────────────┘
    │ SQL           │ Redis proto   │ S3 API        │ SMTP
    ▼               ▼               ▼               ▼
┌──────────────┐ ┌────────────┐ ┌────────────┐ ┌──────────────┐
│ Postgres +   │ │ Kvrocks    │ │ RustFS     │ │ Mailpit (dev)│
│ ParadeDB     │ │ cache      │ │ (S3 API)   │ │ SMTP :1025   │
│ metadata +   │ │ sessions,  │ │ blobs,     │ │ web  :8025   │
│ pg_search    │ │ limits,    │ │ CDN/GET    │ │ prod: SMTP   │
│ BM25 index   │ │ ceremonies │ └────────────┘ └──────────────┘
└──────────────┘ └────────────┘
```

## 3. Components

### 3.1 Reverse proxy / edge
- Terminates TLS; speaks HTTP/2 (h2c) to core for ConnectRPC. Proxies Centrifugo's realtime endpoints (WebSocket / HTTP-streaming upgrade, `/connection/*` path) to the `centrifugo` service — the only WebSocket/stream-upgrade surface.
- Serves static Qwik assets and CDN redirects; enforces body limits, request timeouts for unary RPCs (realtime/stream upgrade exempt), `Origin` allowlist for browser CORS, forwards `X-Request-Id`.
- `/metrics` and admin endpoints are not exposed through the proxy.

### 3.2 Core (`server/go`, `server/zig`)
Single deployable exposing:
1. **ConnectRPC handler** (`connectrpc.com/connect` + protobuf; protocols Connect, gRPC, gRPC-Web) for all services in `proto/chat/v1/chat.proto` and the unary RPCs in `events.proto` (`SendTyping`, `GetPresence`). Realtime event delivery is owned by Centrifugo; no server-streaming `Subscribe` RPC is served by core.
2. **Auth surface** — `AuthService` RPCs + HTTPS OIDC redirect endpoints `GET /auth/oidc/{provider}/start` and `/auth/oidc/{provider}/callback` (docs/12); verification/reset links open SPA routes that call Connect RPCs; `/healthz`, `/readyz`, `/metrics` on the admin listener `:9100`.
3. **Auth interceptors** — validate opaque bearer token via Kvrocks session cache (read-through Postgres), enforce session expiry/revocation, step-up window, per-session rate limits, Origin checks.
4. **Session cache** — Kvrocks-backed with in-process hot LRU; write-through Postgres on login/refresh/revoke/step-up; `last_used` flushed async.
5. **Realtime publisher (Centrifugo client)** — after commit (async, never blocks ack) encodes `RoomEvent` / `UserEvent` bytes and calls Centrifugo's gRPC server API (`publish` to `room:<room_id>` / `user:<user_id>`); `SendTyping` publishes ephemeral `TypingEvent` bytes; `GetPresence` reads Centrifugo presence for the room when authorized. Channel subscription authorization is enforced against room membership via Centrifugo proxy mode or a short-lived subscription credential issued by core (choose in M3 spike; core is authority, never trusts client-supplied room lists). Core also calls Centrifugo server API for disconnect actions and ephemeral helpers; Centrifugo owns connection heartbeats/reconnect/subscriptions and short channel history; durable history stays in core (no replay buffer). Clients never publish domain events.
6. **Room shards** — N shards, each with one writer goroutine/thread; rooms assigned by hash(room_id) % N. Writer assigns per-room `room_seq`, appends to WAL, applies to hot state, wakes group commit, then hands committed events to the publisher (Centrifugo).
7. **Hot room cache** — recent messages ring per active room, last_seq, recent client_message_id → message_id map; optional Kvrocks warm cache.
8. **Message log** — WAL segments + snapshots per shard; group commit fsync; cold segments offloaded to object storage (adapter). Message truth (Postgres holds only projections/search index).
9. **Search projection** — derived Postgres `search_messages` with ParadeDB `pg_search` BM25 + Lindera/IPADIC Japanese index (`docs/03`, `docs/07`); single-node v1 syncs via `messages` trigger, async WAL-tail indexer is the scale-out path; queried by `SearchService` (Bun + `pgdialect` over the shared pgx pool).
10. **Project management module (IMPLEMENTED v1, PM0–PM1 scope as built; docs/13)** — additive `ProjectService` + `SearchService.SearchTasks`: projects/sections/tasks/labels/comments/checklist/links/attachments/notifications stored in Postgres (metadata truth, no WAL/`room_seq`); shared workspace+project visibility/permission resolver; per-project `activity_seq` + `project_activity` outbox; notification creation in the mutation transaction; `ProjectEvent`/`UserEvent` publisher to `project:<project_id>` / `user:<user_id>`; trigger-synced `search_tasks` BM25 projection and 30-day purge sweeper.
11. **Adapters** — interfaces listed in §6.

Zig extreme implements the same core contract. See risk R1 for protocol stack strategy.

### 3.3 Metadata + search store (Postgres + ParadeDB)
Postgres 18 with ParadeDB extensions (`pg_search`, `pgvector`) as the single database image. Truth for users, credentials, sessions, identities, rooms, memberships, read states, documents, forum projections, attachments, push tokens, auth audit, and (implemented v1; docs/13) PM projects/sections/tasks/comments/links/notifications/activity/audit. `pg_search` BM25 indexes over the derived `search_messages` projection and (docs/13 §5.3) `search_tasks` projection (Lindera/IPADIC Japanese tokenization; trigger-synced in single-node v1) for `SearchService.SearchMessages`/`SearchTasks`. No SQLite dev adapter: tests and dev use the same Postgres/ParadeDB image (docs/09).

### 3.4 Kvrocks (cache/ephemeral)
Redis-protocol KV store for: session/token cache, rate limits, hot room state, short-lived ceremonies (WebAuthn, OIDC state/nonce, TOTP enrollment, MFA challenge, one-time auth codes). Ephemeral presence is owned by Centrifugo (memory engine), not Kvrocks. TTL-bound keys, `maxmemory` + volatile-lru; AOF everysec + snapshots for warm restart. Never truth: Postgres/WAL remain authoritative; loss degrades gracefully (docs/12 §2.3).

### 3.5 Blob storage (RustFS / S3-compatible)
RustFS in dev (S3-compatible, single-node with disk); any S3-compatible store in prod. Presigned PUT for upload (15 min; multipart for >8 MiB), presigned/CDN GET for download. Core never proxies blob bytes.

### 3.6 Mail (Mailpit dev / SMTP prod)
Verification, password reset, and security notice emails via SMTP adapter. Dev: Mailpit catches all mail (`smtp:1025`, web UI `:8025`); prod: operator SMTP (TLS/auth). Templates generic, no sensitive content beyond single-use links (docs/12 §9).

### 3.7 Clients
See `docs/04-clients-and-design.md`. Two first-party clients: Qwik web (`clients/web`) and Rune native desktop + mobile from one Rust codebase (`clients/rune`, platform targets/adapters). Each has: auth/session storage, ConnectRPC client (`connect-web` for Qwik; gRPC/Connect Rust client via `tonic` for Rune) over a persistent HTTP/2 RPC channel, Centrifugo client using the binary Protobuf protocol with our raw `events.proto` payloads (no JSON protocol), local SQLite/IndexedDB cache, sync engine, UI layer.

## 4. End-to-end flows

### 4.1 Auth (see docs/12 for full flows + state machines)
- **Email/password:** `AuthService.RegisterEmail` → verification email (Mailpit dev) → `VerifyEmail` → `LoginEmail` → `AuthResult` (`SessionGrant` or `MfaChallenge` → `CompleteMfa`). Token = `ct1_` + 32 random bytes base64url; only SHA-256 stored in Postgres; cached in Kvrocks.
- **Passkey:** `BeginPasskeyRegistration` / `FinishPasskeyRegistration` (authenticated, step-up) and `BeginPasskeyAssertion` / `FinishPasskeyAssertion` (LOGIN or STEP_UP) via go-webauthn.
- **OIDC:** system browser → `GET /auth/oidc/{provider}/start` (PKCE + state cookie + nonce) → IdP → callback → one-time `cta_` code (fragment for web, loopback for native) → `AuthService.ExchangeAuthCode` → `SessionGrant`/`MfaChallenge`.
- All subsequent API calls = ConnectRPC with `authorization: Bearer ct1_...` metadata. Refresh via `SessionService.RefreshSession`; logout via `Logout`/`LogoutAll`.

### 4.2 Open realtime connection (Centrifugo)
1. Client calls core to obtain Centrifugo connection/subscription authorization bound to its opaque session (mechanism pinned in M3 spike: Centrifugo connection/subscription proxy to core vs short-lived Centrifugo credential; same KV session cache, no new session token). Client dials Centrifugo through the proxy (WebSocket or HTTP-streaming) using the binary Protobuf client protocol and subscribes to room channels (1–200 distinct rooms, max 4 concurrent connections/subscriptions per session).
2. Centrifugo asks core to authorize each connection/subscription; core validates session (Kvrocks → Postgres fallback) and membership for the room (any hidden/missing room → `not_found/room_not_found`; invalid/revoked session → `unauthenticated`). Core is the only membership authority; clients send no room lists that bypass it.
3. On subscribe success, client runs catch-up for each subscribed room (`GetHistory` for GROUP/DIRECT, `ListForumPosts`/`ListForumComments` for FORUM, `GetDocument` for DOCUMENT), then applies live `RoomEvent` publications by contiguous `room_seq`; `TypingEvent`, `UserEvent`, `PresenceEvent` handled by type (no seq).
4. Centrifugo owns transport reconnect, ping/pong heartbeat, subscriptions, presence, and short channel history/recovery; the sync engine still treats every reconnect/foreground as a cue to run core catch-up (durable history is authoritative; Centrifugo memory history is only a transport convenience).
5. Session revoke: core updates Postgres/Kvrocks, publishes last `UserEvent{SESSION_REVOKED}` where possible, and disconnects that session's Centrifugo connections via the server API (verify exact disconnect call at pinned version). Refresh keeps the live connection until expiry; periodic revalidation (≤60 s) catches missed disconnects.

### 4.3 Send message (write path)
1. Client generates `client_message_id` (UUIDv7), renders optimistic message, calls `MessageService.SendMessage` on the same HTTP/2 channel.
2. Auth interceptor validates opaque token → user_id; authz validates membership (cache → DB fallback); rate/size limits checked (Kvrocks token bucket + in-process fallback).
3. Shard writer checks recent `client_message_id` map for sender; duplicate → return stored message (no new seq).
4. Writer assigns `room_seq`, builds log record, enqueues into group commit; waits for fsync (default durable mode).
5. On commit: apply to hot cache, respond to caller with committed `Message`; hand proto-encoded `RoomEvent` bytes to the Centrifugo publisher (async, never blocks commit/ack).
6. Core publishes to Centrifugo via gRPC server API (`room:<room_id>`); sender reconciles optimistic entry by `client_message_id` (idempotent).
7. Other subscribed members receive the live event over Centrifugo with `room_seq`; apply in order; on gap → `GetHistory` (docs/02).

### 4.4 History / gap fill
- `MessageService.GetHistory(room_id, after_seq?, before_seq?, limit)` returns committed messages ascending plus `has_more`, served from hot cache then log segments.
- Clients keep `last_applied_seq` per room; on any seq gap, Centrifugo reconnect, foreground, or periodic visible-room sync, call `GetHistory`. Core history is always authoritative (Centrifugo short history is not a correctness dependency).

### 4.5 Upload + send attachment
1. `AttachmentService.CreateUpload(filename, content_type, size)` → validates, creates pending attachment row, returns presigned PUT URL(s) + `attachment_id` (RustFS/S3).
2. Client PUTs directly to RustFS/S3 (HTTPS).
3. `AttachmentService.CompleteUpload(attachment_id)` → verifies object via HEAD, marks ready, returns `Attachment`.
4. `MessageService.SendMessage(kind=IMAGE|FILE|AUDIO, attachment_ids=[...])`.
5. Download URL = CDN/presigned GET; clients cache locally.

### 4.6 Realtime recovery on mobile/background
- OS suspends app → Centrifugo connection drops. On `foreground`/resume: reconnect Centrifugo (same credential flow/token) and resubscribe rooms, then run catch-up `GetHistory(after_seq=last_seq)` for each cached active room (FORUM: refresh pages; DOCUMENT: `GetDocument`). Push notification wakes app for offline messages (later milestone; Centrifugo presence informs push suppression).

### 4.7 Project/task write + sync (docs/13 §5–7; implemented v1, PM0–PM1 scope as built)

1. Client sends `ProjectService` mutation (`CreateTask`/`MoveTask`/`UpdateTask`/comment/…) with `base_version` + `client_request_id` over the same ConnectRPC channel; UI applies optimistically.
2. Auth interceptor (opaque session) → workspace membership + project visibility/role check; validation/limits (docs/10 §3.13); idempotency replay check (`pm_idempotency`).
3. Single Postgres transaction: per-project advisory lock, optimistic version check, entity write, trigger-synced `search_tasks` row, `activity_seq` increment + `project_activity` row, notification rows, optional `pm_audit`; commit (`synchronous_commit=on`) → ack. No room WAL append / `room_seq` consumed.
4. After commit (async, never blocks ack): publish `ProjectEvent` bytes to `project:<project_id>` and coalesced `UserEvent{NotificationSummary}` to affected users; updates on `user:<user_id>` for access changes.
5. Subscribers apply events in `activity_seq` order; gap or reconnect/foreground → `SyncProject(after_seq=last_seq)` (full snapshot + refetch when history compacted). Task links (`task_refs`) are resolved live per caller permission.

## 5. Deployment (v1 single node) — Podman Compose topology

Normative local/dev stack is Podman Compose (`deploy/compose.yaml`); prod is the same images with external secrets/TLS. All containers share one network; only `proxy`, RustFS (dev presigned URLs), Mailpit (dev), and loopback-bound services are published to the host.

| Service | Image / build | Ports (host → container) | Purpose / persistence |
|---|---|---|---|
| `proxy` | Caddy (or Nginx) | `8080:80`, `8443:443` (prod `80/443`) | TLS termination, HTTP/2 to core, WebSocket/HTTP-stream realtime route to Centrifugo, static web build, CORS/body limits |
| `core` | built `server/go/cmd/core` (Go 1.27.x) | `127.0.0.1:9000:9000` API; `127.0.0.1:9100:9100` admin | ConnectRPC API + auth HTTP; `/healthz`, `/readyz`, `/metrics` on 9100; WAL volume `/var/lib/chat` |
| `centrifugo` | Centrifugo (`centrifugal/centrifugo`, pin exact release; Apache-2.0; Go) | internal only: client realtime endpoint via proxy; gRPC server API on loopback/network (e.g., `centrifugo:10000`) for core | realtime delivery: connections, subscriptions, heartbeats/reconnect, channel presence, short channel history, server API publish; memory engine v1 (no extra broker/Redis); config/deployment details verified at pin |
| `postgres` | `paradedb/paradedb` (Postgres 18 + `pg_search` + `pgvector`) | `127.0.0.1:5432:5432` | metadata truth + BM25 search; volume `pgdata` |
| `kvrocks` | `apache/kvrocks` (pin latest stable) | `127.0.0.1:6666:6666` | session cache, rate limits, ceremonies, hot room state; volume `kvrocksdata`; password auth |
| `rustfs` | RustFS (S3-compatible) | `127.0.0.1:9002:9000` S3 API, `127.0.0.1:9003:9001` console | blobs; bucket `chat-blobs` created by init job; volume `rustfsdata` |
| `mailpit` | `axllent/mailpit` (dev only) | `127.0.0.1:1025:1025` SMTP, `127.0.0.1:8025:8025` web UI | dev SMTP sink; not deployed in prod |
| `web` | Qwik static build served by `proxy` | via proxy | product web frontend static assets (real backend default; mock mode via `VITE_CHAT_MODE=mock`; dev preview) |

- Addressing inside compose: `postgres:5432`, `kvrocks:6666`, `rustfs:9000`, `mailpit:1025`, `core:9000`, `core:9100`, `centrifugo` realtime endpoint + gRPC server API port (pin exact ports/config from chosen Centrifugo release); public origin `APP_PUBLIC_URL` (dev `http://localhost:8080`, prod `https://chat.example.com`); S3 public endpoint for presigned URLs (`S3_PUBLIC_ENDPOINT`, dev `http://localhost:9002`).
- Health: core `GET /healthz` (process alive, 200), `GET /readyz` on :9100 (ready when WAL open/replayed, Postgres + ParadeDB reachable, Kvrocks reachable, RustFS reachable, Centrifugo server API reachable; degraded mode details docs/03 §7; 503 + JSON reasons when not ready), `GET /metrics` Prometheus on :9100 (internal only; compose/Podman healthchecks wired to `/healthz`).
- Migrations: embedded SQL migrations in the core binary applied by `core migrate` (or `cmd/migrate`) at startup/one-shot job before core serves; forward migrations versioned, tested forward + rollback (docs/08 §2.4); ParadeDB extension creation and BM25 index DDL are part of migrations. Kvrocks requires no schema (keys are prefixed, TTL-bound); index bootstrap is a migration/backfill job.
- Processes in prod: `proxy`, `core`, `centrifugo`, `postgres` (ParadeDB), `kvrocks`, `rustfs`/external S3, SMTP (external). Single host with persistent WAL disk (NVMe for benchmark targets). Centrifugo memory engine keeps single-node deployment free of an extra broker; enable its Redis-protocol engine only when moving multi-node (verify version-specific config).
- Multi-node later: Centrifugo scales horizontally with a shared Redis-protocol engine (e.g., Redis/Valkey-compatible) for multi-node fan-out/history; core remains single writer until sharding-by-owner/replication milestone. Sessions/rate limits in shared Kvrocks already support multi-node; clients keep the same binary Protobuf protocol and event payloads.

## 6. Adapter interfaces (core-internal, extensible via gRPC/HTTP webhooks later)

| Adapter | Responsibility | v1 impl |
|---|---|---|
| `OIDCProvider` | discovery, PKCE authorize URL, code exchange, ID token verification | `coreos/go-oidc/v3` + `x/oauth2`; fake OIDC IdP in tests |
| `WebAuthn` | passkey registration/assertion ceremonies | `go-webauthn/webauthn` |
| `MetadataStore` | users, credentials, sessions, identities, rooms, memberships, reads, attachments, push subs, audit, search index; PM projects/tasks/comments/notifications/activity + `search_tasks` (docs/13) | Postgres + ParadeDB |
| `MessageLog` | append/read/replay per shard, segments, snapshots, cold offload | local WAL + object-store snapshot/segments |
| `SessionStore` | token hash → session record; revocation tombstones; TTL | Kvrocks cache + MetadataStore write-through |
| `StateCache` | rate limits, ceremonies, hot room state | Kvrocks |
| `BlobStore` | presign PUT/GET, HEAD, multipart | S3-compatible (RustFS dev) |
| `Mailer` | verification/reset/security emails | SMTP (Mailpit dev) |
| `Realtime` | publish event bytes (`room:<id>`, `project:<id>`, `user:<id>` per docs/13), connection/subscription authz, presence/disconnect helpers | Centrifugo server API (gRPC) + client protocol; memory engine v1, Redis-protocol engine for multi-node later |
| `PushProvider` | deliver offline notification | APNs/FCM later |
| `EventHook` | notify external adapters/webhooks on committed events | out-of-scope v1; async best-effort later |

Zig build mirrors these as compile-time interfaces. No plugin runtime (Lua etc.) in v1.

## 7. Non-functional targets (verify with benchmarks; baseline hardware documented per run)

- Write ack (durable, local NVMe, single shard, 1 message): p50 ≤ 1 ms, p99 ≤ 10 ms; fsync group commit max wait 2 ms / batch 256.
- Core commit → Centrifugo gRPC publish requested: p99 ≤ 3 ms local (loopback/container network; measure and tune at pin; publish is async off the ack path).
- End-to-end server work (receive → committed → publish requested): p99 ≤ 5 ms excluding network/fsync variance and client delivery latency.
- Centrifugo fan-out to 10k subscribers in one node (benchmark fixture): document measured latency/CPU/memory per connection, no fixed promise until measured.
- Session lookup: p99 ≤ 50 µs in-process LRU; ≤ 1 ms on Kvrocks hit; Postgres fallback ≤ 5 ms.
- Hot memory: bounded per room (default 200 messages) + session LRU in core; Centrifugo memory footprint bounded via configured channel history/presence limits; no unbounded per-room growth.
- Availability v1: single node; crash recovery from WAL; RPO = 0 for acked durable messages (same disk), RTO = replay time from snapshot + WAL tail.

## 8. Technology versions (verified 2026-12)

- Go 1.27.5 (Dec 8, 2026) — stable core.
- Zig 0.17.1 (Nov 3, 2026) — extreme core; expect language/std churn.
- ConnectRPC Go (`connectrpc.com/connect`) + `google.golang.org/protobuf`; `connect-web` for Qwik; `tonic` (gRPC) for Rune Rust. Both clients use Centrifugo's binary Protobuf protocol with generated `events.proto` payload types.
- Centrifugo OSS (Go, Apache-2.0) — realtime delivery; verified current release v6.10.6 (Dec 14, 2026); pin exact version + config at M0/M3 and re-verify server API/proxy details then (version-dependent).
- Postgres 18 + ParadeDB (pg_search 0.26.2, pgvector) — metadata + BM25 search.
- Kvrocks latest stable 2.x — cache (pin exact version at M0; verified at implementation).
- RustFS latest stable — S3-compatible blob store (dev).
- Mailpit latest stable — dev SMTP.
- Podman + Podman Compose — local topology.
- Qwik 2.0 RC pinned in `clients/web` (`2.0.0-rc.6`); the product frontend is built on it, wired to the Go core by default with the mock layer available via `VITE_CHAT_MODE=mock`.
- Rune (anomalyco/rune) — pre-release, pin a revision; spike required. Native client for desktop + mobile from one Rust codebase (`clients/rune`), platform targets/adapters; verify GPU UI, IME/DnD, notifications, packaging, mobile targets, and Centrifugo binary protocol client support in spike.
- DTCG Design Tokens Format Module 2025.10 (Oct 28, 2025).
