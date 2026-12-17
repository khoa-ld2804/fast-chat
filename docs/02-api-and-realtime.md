# 02 — API, Auth, Realtime

## 1. Transport split

| Traffic | Transport | Notes |
|---|---|---|
| OAuth login exchange, health, static | HTTPS/JSON (auth only) | cold path; no session cookies |
| Commands (send/edit/delete/room ops/reads/uploads/push tokens) | gRPC/ConnectRPC, HTTP/2, persistent channel | protobuf; `authorization: Bearer <opaque>` metadata |
| Events: fan-out, presence, recovery hints | Centrifugo WSS, protobuf | read-only channels; auth via gRPC connect proxy |
| Uploads/downloads | HTTPS presigned S3 / CDN | never through core or Centrifugo |
| Core → Centrifugo publish | local gRPC/HTTP API over loopback/Unix | not client-facing |

"gRPC instead of HTTP" = replacing REST/JSON endpoints with typed HTTP/2 RPCs; HTTP/2 framing remains underneath.

## 2. HTTP auth endpoints (only pre-session surface)

- `POST /auth/oauth/exchange`
  - Request JSON: `{ "provider": "github|google|...", "code": "...", "code_verifier": "...", "redirect_uri": "..." }`
  - Validates via `AuthProvider`; upserts user + identity; creates device session.
  - Response 200 JSON: `{ "token": "ct1_<43 chars>", "expires_at": "<RFC3339>", "user": {id, handle, display_name, avatar_url} }`
  - Errors: `{ "code": "invalid_grant|provider_unavailable|...", "message": "..." }` with 400/401/503.
- `GET /healthz`, `GET /readyz` (ready = WAL open, metadata reachable, publisher reachable/deg), `GET /metrics` (Prometheus; internal only).
- Optional dev only: `POST /auth/dev/login {handle}` disabled unless `CHAT_DEV_MODE=1`.
- OAuth start URL: client constructs authorize URL with PKCE; `/auth/oauth/start?provider=` optional redirector for web.
- No refresh endpoint over HTTP required: refresh is an authenticated gRPC call (below). ("Handshake at login only" preserved.)

## 3. Opaque session tokens

- Format: `ct1_` + base64url-no-padding(32 random bytes) → 47 chars. Prefix allows future rotation/versioning and secret scanning.
- Storage: `sessions.token_hash = SHA-256(token)` binary; never store raw token. Session record: `id, user_id, device_id, token_hash, created_at, expires_at, last_used_at, revoked_at, user_agent, ip`.
- Cache: sharded map `[32]byte → *Session`; loaded at startup from store (non-revoked, unexpired). Lookups take RLock per shard; `last_used_at` updated in memory and flushed asynchronously (e.g., every 60s or on shutdown).
- Issue: HTTPS auth exchange only. TTL default 30 days sliding; rotation via `RefreshSession`.
- `SessionService.RefreshSession`: authenticated with current token; returns new token + new `expires_at`; old token remains valid for a grace window (default 60s) for in-flight calls/reconnects, then revoked. Store both hashes atomically (new insert + old `superseded_at`).
- `SessionService.Logout`: revokes current session immediately (memory + store). Optional `LogoutAll`.
- Max active sessions per user (default 10): oldest by `last_used_at` revoked on new login.
- Validation failure → Connect `UNAUTHENTICATED` with error info `session_expired|session_revoked|invalid_token`. Clients clear local token only on `session_revoked|invalid_token`, not on network error.
- Transport: gRPC metadata `authorization: Bearer ct1_...` on every call. HPACK indexes the repeated header after first use; wire cost amortizes to ~1–2 bytes.
- Centrifugo: token passed once at WS connect in SDK connection `data` (JSON `{"token":"ct1_..."}`); passed to core `Connect` proxy as data; core validates from same session map. Reconnect = new proxy `Connect` call. No JWT, no signing keys.
- Threat notes: TLS mandatory; token never logged (redact `authorization`, data fields); `allowed_origins` set on Centrifugo and Origin checked in proxy; bind sessions to device_id supplied by client? device_id is client-generated random UUID stored client-side, returned at login; sessions listed/revocable per device.

## 4. RPC surface (see `proto/chat/v1/chat.proto` for exact fields)

Package `chat.v1`. All services served through ConnectRPC handler on the core (supports Connect, gRPC, gRPC-Web protocols). Browser uses Connect protocol via `connect-web`; Rust `tonic` uses gRPC; Swift `grpc-swift 2` gRPC or `connect-swift` Connect protocol.

`SessionService`
- `GetMe({}) → User`
- `RefreshSession({}) → {token, expires_at}`
- `Logout({}) → {}`

`RoomService`
- `CreateRoom({kind, name?, member_ids[]}) → Room` (direct rooms dedupe by member pair)
- `ListRooms({cursor?, page_size}) → {rooms[], read_states[], cursor?}` (ordered by last activity desc; includes `last_seq`, unread count)
- `GetRoom({room_id}) → Room`
- `JoinRoom({room_id}) → RoomMember` (public rooms; private/direct via invite/membership rule)
- `LeaveRoom({room_id}) → {}`
- `MarkRead({room_id, up_to_seq}) → ReadState` (monotonic; server clamps to room last_seq)
- `GetReadStates({room_ids[]}) → {read_states[]}`

`MessageService`
- `SendMessage({room_id, client_message_id, kind, text?, attachment_ids[], reply_to_message_id?}) → Message`
- `EditMessage({message_id, text}) → Message` (sender only; creates new room_seq event)
- `DeleteMessage({message_id}) → {}` (sender or room admin; tombstone, creates room_seq event)
- `GetHistory({room_id, after_seq?, before_seq?, limit}) → {messages[], has_more, first_seq?, last_seq?}` (ascending; after_seq exclusive lower bound; before_seq exclusive upper bound; limit default 50 max 200)

`AttachmentService`
- `CreateUpload({filename, content_type, size}) → {attachment_id, upload_url, method, headers map, expires_at}`
- `CompleteUpload({attachment_id}) → Attachment`

`RealtimeService`
- `SendTyping({room_id, typing: bool}) → {}` (rate-limited; core publishes to typing channel)

`PushService`
- `RegisterPushToken({platform, token, device_id}) → {}`
- `UnregisterPushToken({token}) → {}`

Every request is single-shot unary; streaming RPCs are not part of v1 (events flow via Centrifugo). This keeps the browser (connect-web) and native clients on the same surface.

## 5. Errors, deadlines, retries

- Transport errors are Connect codes (`invalid_argument`, `unauthenticated`, `permission_denied`, `not_found`, `already_exists`, `resource_exhausted`, `failed_precondition`, `aborted`, `unavailable`, `deadline_exceeded`, `internal`).
- App-level detail: protobuf `ErrorInfo` (own message in `chat.v1`, attached via Connect error details) `{reason enum/string, field?, retryable bool, retry_after_ms?}`. Clients switch on `reason`; logs carry code+reason.
- Deadlines: commands 2s default (tight), GetHistory 5s, upload init/complete 5s, session 1s. Clients always set a deadline.
- Retries: only idempotent operations automatically retried: `SendMessage` (idempotency via `client_message_id`), `MarkRead`, `JoinRoom` (idempotent), reads; with exponential backoff+jitter on `unavailable`/`deadline_exceeded` until UI timeout. Mutating non-idempotent RPCs require explicit user retry or server idempotency key (`client_request_id` on CreateRoom/Edit/Delete; server dedupes per session for 10m).
- Errors never carry stack traces or secrets.

## 6. Limits (initial defaults, configurable)

- Text message: ≤ 16 KiB UTF-8 (text body only). Attachments: max 25 MiB per file, max 10 attachments per message, declared size ≤ limit; MIME allowlist; server verifies object HEAD size/type.
- Writes per session: token bucket 10 msg/s burst 20, 60 room ops/min, typing 1 per 2s per room. Per-IP connection/login throttles at edge.
- History limit: default 50, max 200 per page. Membership cap per room (v1 default 500, configurable) and max rooms per user (default 200).
- Centrifugo `client.rate_limit` configured tight for its command endpoints; clients never send publish commands (disabled).

## 7. Centrifugo configuration (v6.10.x)

Reference config (values configurable; exact key layout follows the pinned Centrifugo version):

- Transports: WebSocket bidirectional (protobuf preferred; JSON permitted for debugging only), optional later HTTP/2 extended connect/SSE fallback; `allowed_origins` = app domains only.
- Client auth: **JWT auth disabled**; `client.proxy.connect` enabled endpoint `grpc://core:9000` (timeout 1s); `client.proxy.refresh` enabled endpoint `grpc://core:9000`.
- Core implements `centrifugal.centrifugo.proxy.CentrifugoProxy` service from the pinned Centrifugo `proxy.proto` (see Centrifugo repo internal/proxyproto/proxy.proto):
  - `Connect(ConnectRequest) → ConnectResponse`: read opaque token from request `data` (JSON or binary-encoded form), validate via session cache, reject invalid with permission denied. Populate: user = user_id, expire_at = session expiry (unix ts), info/meta (display name), server-side subscriptions per user's joined rooms: `room.{room_id}`, `room.{room_id}.typing`, plus `user.{user_id}`. Must validate Origin header when present.
  - `Refresh(RefreshRequest) → RefreshResponse`: re-validate session; return updated expire_at = session expiry (or reject if revoked/expired). Client SDK stays connected; API token is refreshed separately by client on schedule.
- Client publish disabled (`publish: false`, no publish proxy); RPC proxy unused; subscribe proxy unused in v1 (server-side subscriptions only). Server API enabled for core publish.
- Namespaces/channels:
  - `room`: `room.{room_id}` (ULID/UUID room id). History: `history_size=200`, `history_ttl=5m`, `force_recovery=false` (optional optimization), presence enabled, join/leave disabled (presence API usable), publication payload = protobuf `RoomEvent`.
  - `room_typing`: channel pattern `room.{room_id}.typing`, no history, no presence, payload = protobuf `TypingEvent`.
  - `user`: `user.{user_id}` personal channel for cross-device/session events (e.g., `read.updated` from another device, logout notice), no history required, payload = protobuf `UserEvent`.
- Engine: `memory` v1 single node (history/presence lost on Centrifugo restart — clients tolerate via core GetHistory). Multi-node later: Redis engine.
- Publishing from core: Centrifugo server HTTP/gRPC API `publish` with `channel`, protobuf `data`; optionally `history_size/ttl` left to namespace defaults. Core batches publishes when multiple events commit together (send batch API if available in pinned server; otherwise serialized local calls).

## 8. Channels and event contract

- `room.{room_id}` carries ordered durable room events. Every publication is a protobuf `RoomEvent`:
  ```
  message EventEnvelope? (see events.proto: RoomEvent)
  RoomEvent {
    uint32 version = 1;             // schema version, 1
    string room_id = 2;
    int64 room_seq = 3;             // monotonic per room, starts at 1; every durable room event consumes a seq
    EventType type = 4;             // MESSAGE_CREATED, MESSAGE_UPDATED, MESSAGE_DELETED, REACTION? (later), READ? (not in room channel), ROOM_UPDATED
    oneof payload { Message message = 10; ReadState read_state = 11; Room room = 12; DeletedMessage deleted = 13; }
    int64 committed_at_ms = 15;
  }
  ```
  - All durable mutations are ordered per room via `room_seq`: new message, edit, delete, room metadata update. Reads are not in room channel (sent to `user.{id}` or via GetHistory/ListRooms); v1 broadcasts read updates only to user's personal channel for multi-device sync, not to other members (read receipts UI later).
- `room.{room_id}.typing` carries `TypingEvent {room_id, user_id, typing, sent_at_ms}` — ephemeral, no seq.
- `user.{user_id}` carries `UserEvent {type: READ_UPDATED | SESSION_REVOKED | ...}` for own-device sync.
- Payload encoding: protobuf binary; schema versioned; unknown fields ignored (proto3 evolution rules). Centrifugo publication offset/epoch used only by SDK recovery; app ordering uses `room_seq`.
- Client application rules (per room):
  - Maintain `last_seq`.
  - If event.room_seq == last_seq+1 → apply; store.
  - If > last_seq+1 → gap: buffer event, call GetHistory(after_seq=last_seq, limit up to 200) until contiguous; if still gap (too large) fetch pages; then apply buffered.
  - If ≤ last_seq → duplicate/stale: ignore, except optimistic reconciliation by client_message_id.
  - On subscribe success / foreground / reconnect: always schedule catch-up GetHistory(after_seq=last_seq) for visible/cached rooms; if server returns has_more loop pages (bounded) or fetch latest page.
  - Persistence of last_seq + messages in local cache; draft/optimistic entries separate table.
- Centrifugo recovery (`since epoch/offset`) is optional; core history is authoritative and survives Centrifugo restart. Do not rely on Centrifugo history for cross-restart recovery.

## 9. Publish reliability

- Commit first, publish after: WAL commit → ack to writer → enqueue publish. Publish failure (Centrifugo down) is retried with backoff from an in-memory publisher queue (bounded); failures cannot block commits or acks.
- Publisher queue is not persisted in v1; if the process crashes between commit and publish, subscribers miss the WS event. They still converge: next event creates a seq gap → GetHistory; clients returning to foreground/reconnecting always run catch-up. A subsequent "no further events" case is covered because all clients run catch-up on subscribe/resume, and a periodic sync every N minutes while foregrounded (e.g., 60s for visible room) is a cheap safety net. Document this as at-least-once delivery via history reconciliation, at-most-once publish attempt tolerance.
- If a durable outbox is needed later, persist publish cursor per shard on commit (outbox column) and a worker publishes committed records from WAL before moving cursor; interface-ready but not required for v1 correctness due to reconciliation.

## 10. Security checklist

- TLS everywhere; HSTS at edge; WSS only.
- Opaque tokens: ≥256-bit random, hashed at rest, redacted logs; rotation grace 60s; revocation immediate; device/session listing + revoke-all via SessionService (v1 minimal: Logout/LogoutAll).
- AuthZ per RPC: membership checked server-side (never trust client room/user ids); sender-only edit/delete (or room admin); attachment ownership/room binding checked on SendMessage.
- Centrifugo: JWT auth off; connect/refresh proxy only; client publish disallowed; `allowed_origins` enforced; proxy verifies Origin; publish API bound to loopback; server API key/cookie file restricted permissions.
- Rate limits: edge IP limits, core per-session limits, Centrifugo per-connection limits; message/attachment size caps; body limit at proxy.
- SQL via parameterized queries only; protobuf decode with size limits; no reflection-based debug endpoints exposed.
- PII: minimal data (id, handle, display name, avatar URL, OAuth subject); deletion flow (account delete) documented later.
