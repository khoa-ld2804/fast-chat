# 01 — Architecture

## 1. Goals and constraints

- Low-latency writes: client → core over one persistent gRPC/Connect HTTP/2 channel; ack after durable commit.
- Fan-out via Centrifugo: core never maintains per-client WebSocket state.
- Single source of truth in the core (Go stable, Zig extreme). Thin clients: no business rules that affect consistency/security.
- Lightweight auth: opaque random session tokens, server-side session table in memory (persisted), no JWT.
- Modular adapters: auth provider, metadata store, message log, blob store, realtime publisher, push provider, event hooks.
- v1 single-node topology; design leaves multi-node seams (sharded core, Redis engine for Centrifugo, replicated metadata store).

## 2. System diagram

```
                         HTTPS (auth handshake, uploads, CDN)
             ┌────────────────────────────────────────────────────┐
             │                                                    ▼
  ┌──────────┴─────────┐   gRPC/Connect (HTTP/2, persistent)   ┌─────────────┐
  │  Clients           │ ─────────────────────────────────────▶ │  Reverse     │
  │  Qwik web          │                                        │  proxy/TLS   │
  │  Rune desktop      │ ◀───────────────────────────────────── │  (h2 + ws)   │
  │  Swift mobile      │      unary responses (ack, history)    └──────┬──────┘
  └───────┬────────────┘                                               │
          │ WSS (Protobuf, Centrifugo SDK)                             │
          │                                                            ▼
          │            gRPC proxy calls (connect/refresh)       ┌─────────────┐
          └────────────────────────────────────────────────────▶│  Core       │
                     publishes? NO: server → Centrifugo only     │  Go/Zig     │
                                                                 │             │
     ┌───────────────────┐      server API publish (gRPC/HTTP)   │  - API      │
     │  Centrifugo v6    │◀──────────────────────────────────────│  - sessions │
     │  standalone       │                                       │  - rooms    │
     │  WS fan-out       │──────────────────▶ proxy Connect RPC  │  - messages │
     │  presence/history │◀────────────────── (auth) ────────────│  - WAL      │
     └───────────────────┘                                       │  - publisher│
                                                                 └──────┬──────┘
                                                                        │ adapters
                                          ┌─────────────┬───────────────┼──────────────┐
                                          ▼             ▼               ▼              ▼
                                    Metadata DB     Message log    S3/MinIO        Push (later)
                                    (Postgres)      (WAL+snapshot) presigned URLs  APNs/FCM
```

## 3. Components

### 3.1 Reverse proxy / edge
- Terminates TLS; HTTP/2 to core; WebSocket upgrade passthrough to Centrifugo; serves static Qwik assets and CDN redirects.
- Enforces `Origin` allowlist for Centrifugo (`allowed_origins`) and request body limits; forwards `X-Request-Id`.

### 3.2 Core (`server/go`, `server/zig`)
Single deployable exposing:
1. **Connect/gRPC handler** (ConnectRPC in Go; gRPC + Connect + gRPC-Web) for all post-login RPCs.
2. **HTTPS auth endpoints** (`/auth/oauth/exchange`, `/healthz`, `/readyz`, `/metrics`).
3. **Centrifugo proxy service** implementing `centrifugal.centrifugo.proxy.CentrifugoProxy` (Connect, Refresh) over gRPC.
4. **Session cache** — sharded in-memory map keyed by SHA-256(token); loaded from Metadata DB; updated synchronously on create/rotate/revoke; `last_used` flushed async.
5. **Room shards** — N shards, each with one writer goroutine/thread; rooms assigned by hash(room_id) % N. Writer assigns per-room `room_seq`, appends to WAL, applies to hot state, wakes group commit.
6. **Hot room cache** — recent messages ring per active room, last_seq, recent client_message_id → message_id map.
7. **Message log** — WAL segments + snapshots per shard; group commit fsync; cold segments offloaded to object store (adapter).
8. **Realtime publisher** — publishes protobuf `RoomEvent` to Centrifugo server API after commit; in-process retry queue; failure never blocks commit.
9. **Adapters** — interfaces listed in §6.

Zig extreme implements the same core contract. See risk R1 for protocol stack strategy.

### 3.3 Centrifugo (standalone, v6.x)
- Bidirectional protocol, Protobuf encoding, WS transport (later: WS over HTTP/2 extended connect, WebTransport; not required).
- Client JWT auth disabled; `client.proxy.connect`/`refresh` → core gRPC `grpc://core:9000`.
- Clients connect with opaque session token in SDK connection `data`; core returns user, expiry, server-side subscriptions (`room.{id}`, `room.{id}.typing`, `user.{id}`).
- Clients have **no publish permission**; no subscription tokens in v1 (server-side subscriptions granted by core).
- Namespaces:
  - `room`: history enabled (default 200 publications, TTL 5m), presence enabled, join/leave events enabled, force recovery optional.
  - `room_typing` / channel pattern `room.{id}.typing`: no history, no presence.
  - `user`: personal channel for multi-device/session events; no history required.
- Client command rate limit configured (`client.rate_limit`), per-IP connection rate limiting at edge.
- Publish path: core → Centrifugo HTTP or gRPC server API, loopback/Unix socket; `publish` is the only operation core performs. If profiling later shows the local hop matters, Go stable may embed the `centrifuge` Go library; architecture and clients unchanged.

### 3.4 Metadata store (Postgres baseline adapter)
Auth identities, users, sessions, rooms, memberships, read states, attachments, push subscriptions. SQLite adapter for local dev/tests. Core caches sessions and hot membership.

### 3.5 Blob storage (S3-compatible, MinIO dev)
Presigned PUT for upload (multipart for >8 MiB), presigned/CDN GET for download. Core never proxies blob bytes.

### 3.6 Clients
See `04-clients-and-design.md`. Each client has: auth/session storage, Connect/gRPC client, Centrifugo SDK, local SQLite/IndexedDB cache, sync engine, UI layer.

## 4. End-to-end flows

### 4.1 Login (HTTPS handshake)
1. Client starts OAuth/OIDC Authorization Code + PKCE in system browser (native: ASWebAuthenticationSession / Custom Tabs + deep link; web: redirect on same origin).
2. IdP redirects to `/auth/callback` (web) or deep link with `code`.
3. Client calls `POST /auth/oauth/exchange {provider, code, code_verifier, redirect_uri}` over HTTPS. Core validates with IdP, upserts user + identity, creates session:
   - token = 32 random bytes base64url (prefix `ct1_`, 47 chars total).
   - stores `SHA-256(token)` + session row (user_id, device_id, created_at, expires_at, last_used_at, revoked_at).
   - returns `{token, expires_at, user}`. Token cached in session map.
4. All subsequent API calls = gRPC with `authorization: Bearer ct1_...` metadata. Refresh via `SessionService.RefreshSession`; logout via `Logout`.
5. Web stores token per §4.6 in `04-clients-and-design.md`.

### 4.2 Open realtime connection
1. Client calls Centrifugo SDK connect with `data = {"token": "<opaque>"}`.
2. Centrifugo → core `Connect` proxy (gRPC) with data + transport metadata (client id, transport, protocol).
3. Core validates token (hash lookup in session cache), checks session not expired/revoked, checks Origin if present, returns user id + expire_at + server-side subscriptions for the user's rooms + `user.{id}`.
4. Centrifugo confirms connection; client subscriptions are active. SDK handles ping/pong, reconnect/backoff.
5. On session near expiry, Centrifugo calls `Refresh` proxy; core slides expiry / returns new expire_at. Client separately refreshes its API session token when server returns `UNAUTHENTICATED` or before expiry; next Centrifugo reconnect uses newer token.

### 4.3 Send message (write path)
1. Client generates `client_message_id` (UUIDv7), renders optimistic message, calls `MessageService.SendMessage`.
2. Auth interceptor validates opaque token → user_id.
3. Core authorizes membership (cache → metadata store fallback), checks rate limits and size limits.
4. Idempotency: shard writer checks recent `client_message_id` map for sender; duplicate → return stored message (no new seq).
5. Writer assigns `room_seq`, builds log record, enqueues into group commit; waits for fsync (default durable mode).
6. On commit: apply to hot cache, respond to caller with committed `Message`; publish `RoomEvent{type=message.created}` to `room.{room_id}` via Centrifugo (async, retry queue).
7. Sender receives ack (gRPC response) and/or WS event; reconciles optimistic entry by `client_message_id` (idempotent).
8. Other members receive WS event with `room_seq`; apply in order; on gap → `GetHistory` (§02).

### 4.4 History / gap fill
- `MessageService.GetHistory(room_id, after_seq?, before_seq?, limit)` returns committed messages ascending plus `has_more`, served from hot cache then log segments.
- Clients keep `last_applied_seq` per room; on any seq gap or on (re)subscribe/foreground, call GetHistory. Centrifugo recovery is an optimization only; core history is authoritative.

### 4.5 Upload + send attachment
1. `AttachmentService.CreateUpload(filename, content_type, size)` → validates, creates pending attachment row, returns presigned PUT URL(s) + `attachment_id`.
2. Client PUTs directly to S3/MinIO (HTTPS).
3. `AttachmentService.CompleteUpload(attachment_id)` → verifies object via HEAD, marks ready, returns `Attachment`.
4. `MessageService.SendMessage(kind=IMAGE|FILE|AUDIO, attachment_ids=[...])`.
5. Download URL = CDN/presigned GET; clients cache locally.

### 4.6 Realtime recovery on mobile/background
- OS suspends app → WS drops. On `foreground`/resume: reconnect Centrifugo with current token; after subscriptions ack, run catch-up `GetHistory(after_seq=last_seq)` for each cached active room (or rely on gap detection when next event arrives; catch-up always for visible room). Push notification wakes app for offline messages (later milestone).

## 5. Deployment (v1 single node)

- One host: reverse proxy (Caddy/Nginx) → core (Go) on loopback:9000; Centrifugo on loopback:8000 via proxy; Postgres; MinIO; single persistent disk for WAL; NVMe assumed for benchmark targets.
- Processes: `proxy`, `core`, `centrifugo`, `postgres`, `minio`. Docker Compose for dev; systemd/containers for deploy.
- Optional later: Centrifugo Redis engine + multiple Centrifugo nodes (clients connect any node; publish any node); core remains single writer until sharding-by-owner/replication milestone.

## 6. Adapter interfaces (core-internal, extensible via gRPC/HTTP webhooks later)

| Adapter | Responsibility | v1 impl |
|---|---|---|
| `AuthProvider` | OAuth/OIDC code exchange, identity profile | configurable OIDC provider(s); dev stub |
| `MetadataStore` | users, sessions, rooms, memberships, reads, attachments, push subs | Postgres (SQLite dev/test) |
| `MessageLog` | append/read/replay per shard, segments, snapshots, cold offload | local WAL + object-store snapshot/segments |
| `SessionStore` | token hash → session record | in-memory sharded map + MetadataStore write-through |
| `BlobStore` | presign PUT/GET, HEAD, multipart | S3-compatible |
| `RealtimePublisher` | publish protobuf payload to channel | Centrifugo server API (HTTP/gRPC) |
| `PushProvider` | deliver offline notification | APNs/FCM later |
| `EventHook` | notify external adapters/webhooks on committed events | out-of-scope v1; async best-effort later |

Zig build mirrors these as compile-time interfaces. No plugin runtime (Lua etc.) in v1.

## 7. Non-functional targets (verify with benchmarks; baseline hardware documented per run)

- Write ack (durable, local NVMe, single shard, 1 message): p50 ≤ 1 ms, p99 ≤ 10 ms; fsync group commit max wait 2 ms / batch 256.
- Core commit → Centrifugo publish accepted: p99 ≤ 1 ms local.
- End-to-end server work (receive → publish): p99 ≤ 5 ms excluding network/fsync variance.
- Centrifugo fan-out to 10k subscribers in one node (benchmark fixture): document measured latency/CPU, no fixed promise until measured.
- Session lookup: p99 ≤ 50 µs in-memory.
- Hot memory: bounded per room (default 200 messages) + session cache; no unbounded per-room growth.
- Availability v1: single node; crash recovery from WAL; RPO = 0 for acked durable messages (same disk), RTO = replay time from snapshot + WAL tail.

## 8. Technology versions (verified 2026-12)

- Go 1.27.5 (Dec 8, 2026) — stable core.
- Zig 0.17.1 (Nov 3, 2026) — extreme core; expect language/std churn.
- Centrifugo 6.10.6 (Dec 14, 2026) — standalone.
- ConnectRPC Go; `connect-web` for Qwik; `tonic` for Rust; `grpc-swift` 2 / `connect-swift` for Swift.
- Qwik 1.x stable vs 2.0 RC (rc.6 Dec 6, 2026): pin v1 line unless project accepts RC churn.
- Rune (anomalyco/rune) — pre-release, pin a revision; spike required.
- Skip 1.9.x / SkipUI, Skip Lite mode — verify each needed module/API in spike.
- DTCG Design Tokens Format Module 2025.10 (Oct 28, 2025).
