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
  - Response 200 JSON: `{ "token": "ct1_<43 chars>", "expires_at": "<RFC3339>", "user": {id, handle, display_name, avatar_url, team?} }`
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
- `GetMe({}) → User` (`User.team` is optional display metadata synced from identity/workspace directory; drives Teams message layout, not a room kind; no new RPCs)
- `RefreshSession({}) → {token, expires_at}`
- `Logout({}) → {}`

`RoomService`
- `CreateRoom({kind, name?, member_ids[]}) → Room` (kind GROUP/DIRECT/FORUM/DOCUMENT; direct rooms dedupe by member pair; FORUM requires name; DOCUMENT creates a `documents` row at revision 1, title/body empty, updated_by = creator; idempotent via `client_request_id`)
- `ListRooms({cursor?, page_size}) → {rooms[], read_states[], cursor?}` (ordered by last activity desc; includes `last_seq`, unread count)
- `GetRoom({room_id}) → Room`
- `JoinRoom({room_id}) → RoomMember` (public rooms; private/direct via invite/membership rule)
- `LeaveRoom({room_id}) → {}`
- `MarkRead({room_id, up_to_seq}) → ReadState` (monotonic; server clamps to room last_seq)
- `GetReadStates({room_ids[]}) → {read_states[]}`

`MessageService`
- `SendMessage({room_id, client_message_id, kind, text?, attachment_ids[], sticker_id?, reply_to_message_id?}) → Message` (kind TEXT/IMAGE/FILE/AUDIO/STICKER; SYSTEM server-only; proposed sticker fields not yet in `chat.proto`: STICKER requires `sticker_id` referencing a visible non-deleted built-in/workspace/personal sticker and empty text/attachments; sticker validation happens before room_seq like attachment binding; Message carries `sticker_id` + resolved sticker snapshot `{sticker_id, shortcode, content_type, url, width, height, duration_ms, alt_text}` so rendering/history survives pack edits/deletes; replies/reactions/threads/delete/idempotency behave like any other message)
- `EditMessage({message_id, text}) → Message` (sender only; creates new room_seq event; sticker messages are not editable — `failed_precondition/not_editable`)
- `DeleteMessage({message_id}) → {}` (sender or room admin; tombstone, creates room_seq event)
- Reactions (docs/04 §1.5/§1.9; reaction RPCs referenced by the client spec are not yet in `chat.proto` — proposed toggle RPC `{target_type: MESSAGE|FORUM_POST|FORUM_COMMENT, target_id, emoji | custom_emoji_id}` → `{reactions[], mine}` + matching room event, semantics unchanged): reaction key is a Unicode emoji string or a workspace `custom_emoji_id`; custom emoji must belong to caller's workspace; deleted/missing custom emoji reactions render literal `:shortcode:` fallback.
- `GetHistory({room_id, after_seq?, before_seq?, limit}) → {messages[], has_more, first_seq?, last_seq?}` (ascending; after_seq exclusive lower bound; before_seq exclusive upper bound; limit default 50 max 200; GROUP/DIRECT rooms only)

`ForumService` (FORUM rooms only; message RPCs reject FORUM rooms and forum RPCs reject non-FORUM rooms with `failed_precondition/room_kind_mismatch`)
- `ListForumPosts({room_id, sort: TOP|NEW, cursor?, limit}) → {posts[], next_cursor?}` (sort UNSPECIFIED = TOP = score desc, newest tiebreak; NEW = newest first; limit default/max 50; cursor opaque; `my_vote` computed per caller)
- `CreateForumPost({room_id, client_post_id, title, body, tags[]}) → ForumPost` (idempotent via `client_post_id`; consumes one room_seq)
- `DeleteForumPost({post_id, client_request_id?}) → ForumPost` (author or room owner/admin; returns tombstone with `deleted_at`; children preserved; already deleted returns existing tombstone without new event)
- `ListForumComments({post_id, parent_comment_id?, cursor?, limit}) → {comments[], next_cursor?}` (ascending room_seq / oldest-first; empty parent = roots, set = direct replies; limit default/max 100; `my_vote` per caller)
- `CreateForumComment({post_id, parent_comment_id?, client_comment_id, body}) → ForumComment` (idempotent via `client_comment_id`; depth = parent.depth + 1, max 8; consumes one room_seq)
- `DeleteForumComment({comment_id, client_request_id?}) → ForumComment` (author or room owner/admin; returns tombstone; children preserved; already deleted returns existing tombstone without new event)
- `SetForumVote({target_type: POST|COMMENT, target_id, value: UP|DOWN|NONE}) → ForumVoteResult{score, upvotes, downvotes, my_vote}` (declarative desired final state; same value = success no-op with no room_seq; changed value/NONE consumes one room_seq)

`DocumentService` (DOCUMENT rooms only; message/forum RPCs reject DOCUMENT rooms and document RPCs reject non-DOCUMENT rooms with `failed_precondition/room_kind_mismatch`)
- `GetDocument({room_id}) → {document}` (room members only; returns `Document{room_id, title, body_markdown, revision, updated_by, updated_at, created_at}`; non-member/nonexistent → `not_found/room_not_found`)
- `UpdateDocument({room_id, base_revision, title, body_markdown}) → {document}` (explicit save; room owner/admin/member with write permission; validates title/body limits; optimistic concurrency: requires `base_revision == current revision`, increments `revision` by 1, sets `updated_by/updated_at`, consumes one `room_seq` and emits `DOCUMENT_UPDATED`; stale base → `failed_precondition/conflict` with `ErrorInfo{field:"base_revision", current_revision: latest, retryable:false}`, nothing changes and the client keeps its draft; no writes for non-members (`not_found/room_not_found`) or read-only/viewer roles (`permission_denied/not_allowed`); no anonymous edits. Idempotency: a retry of an already-applied save (same caller, `revision == base_revision + 1`, identical title/body) returns the current document without a second event; otherwise repeated base is rejected as conflict.)

`AttachmentService` (proposed `purpose` extension; defaults to ATTACHMENT so existing calls are unchanged)
- `CreateUpload({filename, content_type, size, room_id?, purpose?}) → {attachment_id, upload_url, method, headers map, expires_at}` (purpose `ATTACHMENT | CUSTOM_EMOJI | STICKER | PACK_ICON`; emoji/sticker/pack-icon purposes must omit `room_id`, validate declared MIME/size per docs/10 §3.10, and reuse the same presigned PUT flow; existing `image/gif` allowlist is reused for GIF sources)
- `CompleteUpload({attachment_id}) → Attachment` (HEAD + magic-byte sniff; verifies dimensions/animation/size for emoji/sticker purposes; READY attachment is consumed once by `CreateCustomEmoji`/`CreateSticker`/`CreateStickerPack` and expires in 24 h if unused)

`EmojiStickerService` (proposed for docs/04 §1.9; not yet in `chat.proto`; workspace-scoped with single default workspace v1 — `workspace_id` reserved for multi-workspace later)
- `ListCustomEmojis({workspace_id?}) → {emojis[], version}` (workspace members; active only; `CustomEmoji{id, shortcode, content_type, url, width, height, animated, created_by, created_at}`; `version`/ETag for cache invalidation)
- `CreateCustomEmoji({workspace_id?, attachment_id, shortcode, client_request_id?}) → CustomEmoji` (owner/admin; members only when workspace policy allows; validates `[a-z0-9_]{2,32}` unique per workspace and attachment purpose/limits; idempotent via `client_request_id`)
- `DeleteCustomEmoji({emoji_id, client_request_id?}) → {}` (owner/admin or creator per policy; soft-delete; messages/reactions fall back to literal `:shortcode:`; repeat call succeeds no-op)
- `ListStickerPacks({workspace_id?, cursor?, page_size?}) → {packs[], next_cursor?}` (built-in packs + workspace-visible packs + caller's personal packs, ordered; `StickerPack{id, scope, owner_user_id, name, description, icon_url, visibility, is_builtin, sort_order, stickers[], updated_at}`; stickers ordered by `position`)
- `CreateStickerPack({workspace_id?, scope: WORKSPACE|PERSONAL, name, description?, icon_attachment_id?, visibility?, client_request_id?}) → StickerPack` (workspace packs: owner/admin, or members when policy allows; personal packs: any member for self; visibility WORKSPACE or PRIVATE; idempotent)
- `UpdateStickerPack({pack_id, name?, description?, icon_attachment_id?, visibility?, sticker_order[]?, client_request_id?}) → StickerPack` (rename/description/icon/visibility and full active sticker id order for reorder; built-in packs immutable; idempotent)
- `DeleteStickerPack({pack_id, client_request_id?}) → {}` (soft-delete; workspace packs owner/admin per policy, personal pack owner; built-ins rejected; erases pack from pickers, historical sticker messages keep snapshot/fallback; repeat call succeeds no-op)
- `CreateSticker({pack_id, attachment_id, shortcode, alt_text?, source_attribution?, client_request_id?}) → Sticker` (attachment purpose STICKER + READY; validates shortcode unique in pack, PNG/WebP/GIF/APNG, dims/size/duration per docs/10 §3.10; third-party GIF-derived stickers require attribution/license attestation; `Sticker{id, pack_id, shortcode, content_type, url, width, height, duration_ms, alt_text, position, created_by, created_at}`)
- `UpdateSticker({sticker_id, shortcode?, alt_text?, position?, client_request_id?}) → Sticker` (rename/alt text/reorder within pack)
- `DeleteSticker({sticker_id, client_request_id?}) → {}` (soft-delete; pack owner/admin/creator per policy; historical messages keep snapshot or literal fallback; repeat call succeeds no-op)
- `ConvertGifToSticker({source_attachment_id, target_format: WEBP|GIF, start_ms, end_ms, crop?, max_dimension?, attribution?, license?, client_request_id?}) → {state, result?, job_id?}` (server-side fallback when the client cannot decode/encode animated GIF; source is READY caller-owned `image/gif` attachment; validates trim ≤3 s, output dims ≤512, duration/content type/size; strips metadata; `result{attachment_id, width, height, duration_ms, content_type, size}` is a purpose-STICKER attachment consumed by `CreateSticker` and expires 24 h if unused; sync when bounded, else `state: RUNNING` + `job_id` and `GetStickerConversionJob({job_id}) → {state: RUNNING|SUCCEEDED|FAILED, result?, error?}`; idempotent via `client_request_id`, rate-limited)
- Moderation/reporting: user reports go through the moderation workflow (report RPC outside this draft proto); workspace owner/admin hide/delete via the `Delete*` RPCs above with an audit entry.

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
- Retries: only idempotent operations automatically retried: `SendMessage` (idempotency via `client_message_id`), `CreateForumPost`/`CreateForumComment` (via `client_post_id`/`client_comment_id`), `SetForumVote` (declarative absolute value), `DeleteForumPost`/`DeleteForumComment` (already-deleted returns tombstone), `UpdateDocument` (optimistic concurrency; same-payload replay after timeout returns current document, stale base is conflict), `MarkRead`, `JoinRoom` (idempotent), reads; with exponential backoff+jitter on `unavailable`/`deadline_exceeded` until UI timeout. Mutating non-idempotent RPCs require explicit user retry or server idempotency key (`client_request_id` on CreateRoom/Edit/Delete and proposed custom-emoji/sticker-pack/sticker/conversion RPCs; server dedupes per session for 10m).
- Errors never carry stack traces or secrets.

## 6. Limits (initial defaults, configurable)

- Text message: ≤ 16 KiB UTF-8 (text body only). Attachments: max 25 MiB per file, max 10 attachments per message, declared size ≤ limit; MIME allowlist; server verifies object HEAD size/type.
- Writes per session: token bucket 10 msg/s burst 20, 60 room ops/min, typing 1 per 2s per room. Per-IP connection/login throttles at edge.
- History limit: default 50, max 200 per page. Membership cap per room (v1 default 500, configurable) and max rooms per user (default 200).
- Forum: title ≤ 160 Unicode code points; post body ≤ 10,000 bytes UTF-8; comment body ≤ 4,000 bytes UTF-8; 0–5 tags; max depth 8 (`failed_precondition/max_depth_exceeded`; visual indent cap 4); max 2,000 non-deleted comments per post; pages ≤ 50 posts / ≤ 100 comments; one vote per user per target (`UP`/`DOWN`/`NONE`, score = upvotes − downvotes). Full table: docs/10 §3.5.
- Document: title ≤ 160 Unicode code points; `body_markdown` ≤ 100,000 bytes UTF-8; revision int64 monotonic starting 1; no embedded binary attachments v1 (images/links via URL only); render through §1.7 safe Markdown pipeline. Full table: docs/10 §3.9.
- Custom emoji & stickers (proposed): shortcode `[a-z0-9_]{2,32}` unique per workspace (emoji) or pack (sticker); custom emoji PNG/WebP/GIF, square ≤128×128, ≤256 KiB, ≤500 per workspace; sticker PNG/WebP/GIF/APNG, ≤512×512, ≤2 MiB, animated ≤3 s, ≤200 stickers per pack, ≤100 workspace packs / ≤20 personal packs; GIF conversion trims ≤3 s. Full table: docs/10 §3.10.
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
    EventType type = 4;             // MESSAGE_*, ROOM_UPDATED, FORUM_POST_*, FORUM_COMMENT_*, FORUM_VOTE_UPDATED, DOCUMENT_UPDATED
    oneof payload {
      Message message = 10;         // MESSAGE_CREATED / MESSAGE_UPDATED
      DeletedMessage deleted = 11;  // MESSAGE_DELETED
      Room room = 12;               // ROOM_UPDATED
      ForumPost forum_post = 13;    // FORUM_POST_CREATED / _UPDATED / _DELETED (deleted sets deleted_at)
      ForumComment forum_comment = 14; // FORUM_COMMENT_CREATED / _UPDATED / _DELETED (deleted sets deleted_at)
      ForumVoteUpdated forum_vote_updated = 15; // FORUM_VOTE_UPDATED
      Document document = 16;       // DOCUMENT_UPDATED (full snapshot; revision monotonic)
    }
    int64 committed_at_ms = 5;
  }
  ```
  - All durable mutations are ordered per room via `room_seq`: new message, edit, delete, room metadata update, and forum post/comment/vote mutations. Reads are not in room channel (sent to `user.{id}` or via GetHistory/ListRooms); v1 broadcasts read updates only to user's personal channel for multi-device sync, not to other members (read receipts UI later).
  - Forum rooms emit only `FORUM_*` events on `room.{room_id}` (no `MESSAGE_*`): post/comment create/delete and changed votes each consume one `room_seq`; deleted records carry the tombstone proto with `deleted_at` set; a no-op vote (same value) emits nothing. `ForumVoteUpdated {target_type, target_id, post_id, actor_id, value, score, upvotes, downvotes}` carries absolute counters + actor's resulting vote, so clients apply it idempotently in `room_seq` order (stale/duplicate ignored; latest seq wins, no server-side coalescing needed). `my_vote` inside `ForumPost`/`ForumComment` events is `NONE` (not viewer-specific); clients overlay their own vote state. On gap/catch-up in a forum room, refetch visible post pages and loaded comment pages (`ListForumPosts`/`ListForumComments`) and replay buffered events (`GetHistory` is not used for forum rooms).
  - Forum RPCs (`ListForumPosts`/`ListForumComments` et al.) deliberately omit `after_seq`; catch-up is full-page refresh of the visible slice + per-room `room_seq` buffering. `client_post_id`/`client_comment_id` dedupe returns the original post/comment with its original `room_seq` and emits no second event.
  - Document rooms emit only `DOCUMENT_UPDATED` events on `room.{room_id}` (no `MESSAGE_*`/`FORUM_*`, no message.created): each successful `UpdateDocument` consumes one `room_seq` and carries the full `Document` snapshot (including new `revision` and `updated_by`), so applying in `room_seq` order is idempotent; stale/duplicate events are ignored by `room_seq`/`revision`. On gap/catch-up in a document room, refetch via `GetDocument(room_id)` and replay buffered events (`GetHistory` is not used).
  - Spec note (custom emoji/sticker packs; not yet in `events.proto`): pack/emoji/sticker mutations are workspace metadata writes, never room events and never consume `room_seq`; proposed workspace-scoped invalidation events (`CUSTOM_EMOJI_CREATED/UPDATED/DELETED`, `STICKER_PACK_CREATED/UPDATED/DELETED`, `STICKER_CREATED/UPDATED/DELETED`) publish on a workspace channel (or coalesce into a generic refetch hint); clients also refetch packs/emoji on focus/connect. Sticker messages themselves are ordinary `MESSAGE_CREATED`/`MESSAGE_UPDATED`/`MESSAGE_DELETED` room events carrying `Message.kind = STICKER` + sticker snapshot; replies/reactions/threads reuse normal message semantics.
- `room.{room_id}.typing` carries `TypingEvent {room_id, user_id, typing, sent_at_ms}` — ephemeral, no seq.
- `user.{user_id}` carries `UserEvent {type: READ_UPDATED | SESSION_REVOKED | ...}` for own-device sync.
- Payload encoding: protobuf binary; schema versioned; unknown fields ignored (proto3 evolution rules). Centrifugo publication offset/epoch used only by SDK recovery; app ordering uses `room_seq`.
- Client application rules (per room):
  - Maintain `last_seq`.
  - If event.room_seq == last_seq+1 → apply; store.
  - If > last_seq+1 → gap: buffer event, call GetHistory(after_seq=last_seq, limit up to 200) until contiguous; if still gap (too large) fetch pages; then apply buffered. (FORUM rooms: refresh visible forum pages via `ListForumPosts`/`ListForumComments` instead of `GetHistory`, then apply buffered events in `room_seq` order. DOCUMENT rooms: refresh via `GetDocument`, then apply buffered events in `room_seq` order.)
  - If ≤ last_seq → duplicate/stale: ignore, except optimistic reconciliation by client_message_id.
  - On subscribe success / foreground / reconnect: always schedule catch-up GetHistory(after_seq=last_seq) for visible/cached rooms; if server returns has_more loop pages (bounded) or fetch latest page. (FORUM rooms: refresh visible post/comment pages instead; DOCUMENT rooms: `GetDocument` instead; `GetHistory` is not used for either.)
  - Persistence of last_seq + messages in local cache; draft/optimistic entries separate table.
- Centrifugo recovery (`since epoch/offset`) is optional; core history is authoritative and survives Centrifugo restart. Do not rely on Centrifugo history for cross-restart recovery.

## 9. Publish reliability

- Commit first, publish after: WAL commit → ack to writer → enqueue publish. Publish failure (Centrifugo down) is retried with backoff from an in-memory publisher queue (bounded); failures cannot block commits or acks.
- Publisher queue is not persisted in v1; if the process crashes between commit and publish, subscribers miss the WS event. They still converge: next event creates a seq gap → GetHistory; clients returning to foreground/reconnecting always run catch-up. A subsequent "no further events" case is covered because all clients run catch-up on subscribe/resume, and a periodic sync every N minutes while foregrounded (e.g., 60s for visible room) is a cheap safety net. Document this as at-least-once delivery via history reconciliation, at-most-once publish attempt tolerance.
- If a durable outbox is needed later, persist publish cursor per shard on commit (outbox column) and a worker publishes committed records from WAL before moving cursor; interface-ready but not required for v1 correctness due to reconciliation.

## 10. Security checklist

- TLS everywhere; HSTS at edge; WSS only.
- Opaque tokens: ≥256-bit random, hashed at rest, redacted logs; rotation grace 60s; revocation immediate; device/session listing + revoke-all via SessionService (v1 minimal: Logout/LogoutAll).
- AuthZ per RPC: membership checked server-side (never trust client room/user ids); sender-only edit/delete (or room admin); forum post/comment delete by author or room owner/admin, forum RPCs require FORUM room kind; document RPCs require DOCUMENT room kind, read requires membership, update requires write role (owner/admin/member; viewer read-only), no anonymous edits; attachment ownership/room binding checked on SendMessage.
- Centrifugo: JWT auth off; connect/refresh proxy only; client publish disallowed; `allowed_origins` enforced; proxy verifies Origin; publish API bound to loopback; server API key/cookie file restricted permissions.
- Rate limits: edge IP limits, core per-session limits, Centrifugo per-connection limits; message/attachment size caps; body limit at proxy.
- SQL via parameterized queries only; protobuf decode with size limits; no reflection-based debug endpoints exposed.
- PII: minimal data (id, handle, display name, avatar URL, optional team label, OAuth subject); deletion flow (account delete) documented later.
