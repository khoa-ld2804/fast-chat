# 02 — API, Auth, Realtime

Auth flows, threat model, MFA/passkeys/OIDC/step-up details: `docs/12-auth-and-security.md`.
Limits and error reasons: `docs/10-limits-and-errors.md`. Schemas: `proto/chat/v1/chat.proto`,
`proto/chat/v1/events.proto`.

## 1. Transport split

| Traffic | Transport | Notes |
|---|---|---|
| Auth RPCs + all commands/reads/uploads/push tokens | ConnectRPC over HTTP/2, persistent channel, protobuf binary | one channel per client; protocols Connect (browser `connect-web`), gRPC (`tonic` for Rune; gRPC-Web for browser fallback); `authorization: Bearer <opaque>` metadata |
| Realtime events | **Centrifugo** over proxy (WebSocket / HTTP-streaming; binary Protobuf client protocol) | publishes our raw proto-encoded `events.proto` event bytes on `room:<room_id>` / `user:<user_id>` channels; Centrifugo owns subscriptions, heartbeats/reconnect, ephemeral presence, short channel history; read-only domain events (clients never publish); `TypingEvent`, `PresenceEvent`, `UserEvent`, `RoomEvent` decoded with the same proto schemas |
| OIDC redirect handshake | HTTPS browser redirects (`GET /auth/oidc/{provider}/start`, `/callback`) | system browser; PKCE + state cookie + nonce + one-time `cta_` code exchanged via `AuthService.ExchangeAuthCode` |
| Uploads/downloads | HTTPS presigned S3 API (RustFS dev / S3 prod) / CDN | never through core |
| Email links | HTTPS SPA routes `/verify-email#token=...`, `/reset-password#token=...` | token in fragment; client calls Connect RPC |

"gRPC instead of HTTP" = typed HTTP/2 RPCs; HTTP/2 framing remains underneath. No REST/JSON API
layer. Realtime uses Centrifugo (one configured binary Protobuf protocol; never mix binary and JSON
clients) rather than a server-streaming RPC or custom WebSocket gateway. Non-RPC HTTP exists only for
OIDC redirects, health/metrics, presigned uploads, and email links.

## 2. HTTP surface (non-RPC)

- `GET /auth/oidc/{provider}/start?intent=login|link&redirect_uri=<allowlisted>`
  - `redirect_uri` is the post-auth app destination (web: same-origin allowlisted path, default `/auth/callback`; native: loopback only); the IdP callback is always `{APP_PUBLIC_URL}/auth/oidc/{provider}/callback`.
  - Generates state + nonce + PKCE S256 verifier, stores ceremony in Kvrocks (10 min TTL), sets HttpOnly `SameSite=Lax; Secure` cookie `chat_oidc_state` (Path=/auth/oidc, 10 min), 302 to IdP authorize URL.
  - Link intent: requires `BeginOidcLink` (authenticated + step-up) which returns this `start_url` with a bound one-time `link_ticket`.
  - Unknown/disabled provider → generic 404/redirect error; no provider list leak beyond `ListOidcProviders`.
- `GET /auth/oidc/{provider}/callback?code=...&state=...&error=...`
  - Verifies cookie state == query state, consumes ceremony once, exchanges code at token endpoint with PKCE verifier, validates ID token (iss/aud/exp/nonce/signature), resolves/creates user + identity, issues one-time auth code `cta_...` (60 s, hash in Kvrocks), 302 to `redirect_uri#code=cta_...` (web) or loopback `?code=cta_...` (native). Errors redirect with generic `#error=oidc_failed` (no account existence details).
- `GET /healthz` (200 alive), `GET /readyz` (503 until WAL open/replayed, Postgres+ParadeDB, Kvrocks, S3 reachable, per docs/03 §7), `GET /metrics` (Prometheus, internal only, not proxied) on admin listener `:9100`; `/healthz` also on `:9000` for proxy checks? No: liveness/readiness live on `:9100`; compose healthchecks target `core:9100`.
- No JSON session/auth API, no dev login endpoint. Dev/test auth uses real flows against Mailpit + fake OIDC IdP (docs/09).
- No session cookies. Only the short-lived OIDC state cookie exists (handshake CSRF defense; cleared at callback).

## 3. Opaque session tokens

- Format: `ct1_` + base64url-no-padding(32 random bytes) → 47 chars. Prefix allows future rotation/versioning and secret scanning.
- Storage: `sessions.token_hash = SHA-256(token)` binary; never store raw token. Session record: `id, user_id, device_id, device_name, token_hash, auth_method, mfa_verified, step_up_at, created_at, expires_at, last_used_at, revoked_at, superseded_at, user_agent, ip`.
- Cache: Kvrocks `chat:sess:tok:<sha256hex>` (TTL = session expiry, max 30 d) + in-process hot LRU; read-through Postgres on miss, write-through on create/refresh/step-up/revoke; revocation tombstone `chat:sess:rev:<id>`; `last_used_at` updated in memory and flushed async (e.g. every 60 s or on shutdown).
- Issue: auth flow only (`LoginEmail`, `CompleteMfa`, `FinishPasskeyAssertion`, `ExchangeAuthCode`) — returns `SessionGrant{token, session_id, expires_at, user, auth_method, mfa_verified, email_verified, step_up_expires_at}`.
- TTL: default 30 days sliding via `SessionService.RefreshSession`; absolute cap 90 days from `created_at`; max 10 active sessions/user (11th login revokes oldest by `last_used_at`).
- `RefreshSession` (authenticated): returns new token + new `expires_at`; old token valid for 60 s grace (`superseded_at`) for in-flight calls/reconnects, then revoked. New hash insert + old supersede are atomic in Postgres and mirrored in Kvrocks.
- `Logout` revokes current session immediately (Postgres → Kvrocks delete/tombstone → core publishes `UserEvent{SESSION_REVOKED}` where possible and disconnects that session's Centrifugo connections via server API). `LogoutAll` revokes all sessions; other devices receive `SESSION_REVOKED`. `ListSessions` lists active sessions (device, method, last used, current); `RevokeSession` revokes one owned session.
- Validation failure → Connect `UNAUTHENTICATED` with error info `session_expired|session_revoked|invalid_token`. Clients clear local token only on `invalid_token|session_revoked`, not on network error; expired → refresh once, then logout.
- Transport: gRPC metadata `authorization: Bearer ct1_...` on every RPC call. HPACK indexes the repeated header after first use (~1–2 bytes). Centrifugo connection/subscription auth is bound to the same opaque session via core authorization (proxy or short-lived Centrifugo credential — mechanism pinned in M3 spike); core revalidates periodically and disconnects revoked sessions.
- No JWT, no signing keys, no ID token accepted as credential.
- Threat notes: TLS mandatory; token never logged (redact `authorization`, cookies, query params); CORS allowlist + Origin checks; tokens per device; sessions listed/revocable. Details docs/12.

## 4. RPC surface (see proto for exact fields)

Package `chat.v1`. All RPC services are served through the ConnectRPC handler on the core. Browser uses Connect protocol via `connect-web`; Rune Rust uses gRPC via `tonic`. One native client stack (Rune) covers desktop + mobile.

`AuthService` (details docs/12)
- Public: `RegisterEmail({email, password, handle, display_name?}) → {}` (always empty; sends verification email if new); `LoginEmail({email, password, device_id, device_name?}) → AuthResult` (`SessionGrant` or `MfaChallenge`); `VerifyEmail({token}) → {}`; `ResendVerificationEmail({email}) → {}` (always empty); `RequestPasswordReset({email}) → {}` (always empty); `ResetPassword({token, new_password}) → {}` (revokes all sessions); `BeginPasskeyAssertion({purpose: LOGIN, device_id, device_name?}) → {ceremony_id, public_key_options_json, expires_at}`; `FinishPasskeyAssertion({ceremony_id, credential_json}) → PasskeyAssertionResult`; `ListOidcProviders({}) → {providers[]}`; `ExchangeAuthCode({code, device_id, device_name?}) → AuthResult`.
- Authenticated: `ChangePassword({current_password, new_password}) → {}` (step-up); `BeginPasskeyRegistration({name?})` / `FinishPasskeyRegistration({ceremony_id, credential_json, name?})` (step-up); `BeginPasskeyAssertion({purpose: STEP_UP})` / `FinishPasskeyAssertion` (step-up); `ListPasskeys({}) → {passkeys[]}`; `DeletePasskey({passkey_id}) → {}` (step-up; cannot remove last auth method); `BeginOidcLink({provider_id}) → {start_url}` (step-up); `UnlinkOidcIdentity({provider_id}) → {}` (step-up); `ListIdentities({}) → {identities[]}`; `CompleteMfa({challenge_token, method: TOTP|RECOVERY_CODE, code}) → AuthResult`; `GetMfaStatus({}) → MfaStatus`; `BeginTotpEnrollment({}) → {ceremony_id, otpauth_uri, secret_base32, expires_at}` (step-up); `ConfirmTotpEnrollment({ceremony_id, code}) → {recovery_codes[]}`; `DisableTotp({method, code}) → {}` (step-up); `RegenerateRecoveryCodes({method, code}) → {recovery_codes[]}` (step-up); `StepUp({proof: password|totp|recovery_code}) → {step_up_expires_at}`.
- Step-up rules: fresh-auth window 5 min (`step_up_expires_at`); sensitive RPCs fail `failed_precondition/step_up_required` with `ErrorInfo{field, step_up_max_age_s:300, action:"reauth"}`. Passkey with UV satisfies MFA; password proof rejected for step-up when TOTP is enabled.

`SessionService`
- `GetMe({}) → User` (`User.email`, `email_verified`, `mfa_enabled` are own-profile only; `User.team` optional display metadata; existing RPC shape kept)
- `RefreshSession({}) → {token, expires_at}`
- `Logout({}) → {}`
- `LogoutAll({}) → {}` (kept compatible; no step-up required)
- `ListSessions({}) → {sessions[]}` (`SessionInfo{id, device_id, device_name, user_agent, auth_method, mfa_verified, created_at, last_used_at, expires_at, current}`)
- `RevokeSession({session_id}) → {}` (owned sessions only; unknown/not owned → `not_found/session_not_found`)
- `GetPreferences({}) → UserPreferences` (authenticated user only; no row → server defaults with `version=0`, `updated_at` unset)
- `UpdatePreferences({appearance, expected_version, client_request_id}) → UserPreferences` (authenticated user only; full replacement of `AppearancePreferences`; all fields required/validated; `expected_version` must equal current `version` (`0` = create only if none exists); accepted write sets `version = expected_version + 1`; stale → `failed_precondition/preference_version_conflict` with `ErrorInfo{field:"expected_version", current_revision: current_version, retryable:false}`, nothing changes; idempotent replay via `client_request_id`)

**Preferences sync (appearance settings).** Kept on `SessionService` (user-self account surface, `GetMe` precedent) rather than a new service; adding a nested group to `UserPreferences`/`AppearancePreferences` is the extension path (no arbitrary JSON blobs).
- **Light client, backend authority.** Clients apply changes locally first: write `chat.design` + dispatch, then sync. Slider drags are coalesced/debounced (one pending snapshot, no RPC per tick). Client normalizes/clamps to the same bounds; server validates authoritatively and rejects atomically (`invalid_argument/invalid_preferences`, `ErrorInfo.field` names the field). Defaults/bounds: docs/10 §3.11.
- **Offline queue.** Local cache is always readable; a single pending envelope `{appearance, expected_version, client_request_id}` is persisted and replayed on reconnect/foreground. Same `client_request_id` + same payload after an applied write (`version == expected_version + 1`, hash match) returns the stored result without a new version; same key with different payload at the expected version → `already_exists/idempotency_key_reuse`; stale version → `preference_version_conflict` (client aborts pending, `GetPreferences`, then re-applies its snapshot with the new `expected_version` if still desired).
- **Multi-device.** Server row is truth. Without a realtime event in v1, other devices converge on next `GetPreferences` (app foreground, settings open, login/refresh, conflict recovery). Optional later: `UserEvent{PREFERENCES_UPDATED}` hint; no new stream frame now.
- **Auth/transport.** Same bearer session as every SessionService call; preferences are not secret (may be cached locally in plaintext, never logged with tokens). No realtime event required v1.

`WorkspaceService` (caller-scoped directory; membership roles `owner|admin|member`, `member_count`, `owner_id`)
- `ListWorkspaces({}) → {workspaces[], active_workspace_id}`; `GetWorkspace({workspace_id}) → Workspace`; `SelectWorkspace({workspace_id}) → {active_workspace_id, workspace}`
- `CreateWorkspace({name, initials?, client_request_id?}) → {workspace, general_channel}` (creator owner, creates general channel); `UpdateWorkspaceGeneral({workspace_id, name?, initials?, tone?, domain?, invite_code?}) → {workspace}` (empty keeps current); `RenameWorkspace({workspace_id, name}) → {workspace}`; `DeleteWorkspace({workspace_id}) → {active_workspace_id}` (detaches rooms; cannot delete last workspace)

`RoomService`
- `CreateRoom({kind, name?, topic?, member_ids[], client_request_id?, workspace_id?}) → Room` (kind GROUP/DIRECT/FORUM/DOCUMENT; `workspace_id` defaults to caller's active workspace; direct rooms dedupe by member pair; FORUM requires name; DOCUMENT creates a `documents` row at revision 1, title/body empty, updated_by = creator; idempotent via `client_request_id`)
- `ListRooms({cursor?, page_size, workspace_id?}) → {rooms[], read_states[], next_cursor?}` (ordered by last activity desc; optional workspace filter; includes `last_seq`, unread count)
- `GetRoom({room_id}) → Room`
- `JoinRoom({room_id}) → RoomMember` (public rooms; private/direct via invite/membership rule)
- `LeaveRoom({room_id}) → {}`
- `MarkRead({room_id, up_to_seq}) → ReadState` (monotonic; server clamps to room last_seq)
- `GetReadStates({room_ids[]}) → {read_states[]}`

`MessageService`
- `SendMessage({room_id, client_message_id, kind, text?, attachment_ids[], sticker_id?, reply_to_message_id?}) → Message` (kind TEXT/IMAGE/FILE/AUDIO/STICKER; SYSTEM server-only; STICKER requires `sticker_id` referencing a visible non-deleted built-in/workspace/personal sticker and empty text/attachments; sticker validation before room_seq like attachment binding; Message carries `sticker_id` + resolved sticker snapshot so rendering/history survives pack edits/deletes; replies/reactions/threads/delete/idempotency behave like any other message)
- `EditMessage({message_id, text}) → Message` (sender only; creates new room_seq event; sticker messages are not editable — `failed_precondition/not_editable`)
- `DeleteMessage({message_id}) → {}` (sender or room admin; tombstone, creates room_seq event)
- Reactions/pinning (`docs/04 §1.5/§1.9`): `ToggleMessageReaction({message_id, emoji}) → Message` toggles the caller's Unicode emoji reaction (single emoji/ZWJ sequence, <=64 bytes, `invalid_argument/invalid_reaction_emoji` otherwise); `PinMessage({message_id, pinned}) → Message` pins/unpins (sender or room admin/owner; idempotent no-op consumes no room_seq). Both non-deleted room messages, consume one room_seq on change, and broadcast `EVENT_TYPE_MESSAGE_UPDATED` carrying the full Message with viewer-neutral reactions (`mine=false`). `Message.reactions[]` has `{emoji, count, mine}` with `mine` computed per caller on RPC reads/responses. Custom emoji reactions remain future work.
- `GetHistory({room_id, after_seq?, before_seq?, limit}) → {messages[], has_more, first_seq, last_seq}` (ascending; after_seq exclusive lower bound; before_seq exclusive upper bound; limit default 50 max 200; GROUP/DIRECT rooms only)

`SearchService`
- `SearchMessages({query, workspace_id?, limit?, cursor?}) → {hits[], next_cursor?, took_ms}`: ParadeDB BM25 keyword search over the `search_messages` projection (`text @@@ ?`, `pdb.score(message_id)`, index with `text::pdb.lindera(japanese)` plus literal-tokenized `message_id`/`room_id` and `deleted_at` so the room filter is pushed into the BM25 TopK scan) with Lindera/IPADIC Japanese tokenization; caller's joined rooms only (optional workspace filter), `deleted_at IS NULL`, score DESC (TopK scan; ties resolved by index doc order); default limit 25, max 50; hits carry `{message, score, room_name, snippet}` with messages hydrated through `MessageService.LoadMessage` and `snippet` a plain-text rune-safe excerpt (~220 runes, case-insensitive term search) around the first match; opaque base64url offset cursor paging with `limit+1` lookahead for `next_cursor`; 5s request budget. Errors: `unauthenticated/invalid_token`; `invalid_argument` `empty_query`, `query_too_long` (>256 runes after trim), `invalid_query` (NUL/CR/LF or query parse failure), `invalid_limit` (>50), `invalid_cursor`; `unavailable/storage_unavailable`. Queries use Bun (`uptrace/bun` + `pgdialect`) bound to the shared pgx pool via `stdlib.OpenDBFromPool`. Migration 0006 trigger sync keeps `search_messages` updated on message insert/update/delete; the table remains derived/rebuildable (async WAL-tail indexer is the scale-out path).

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

`AttachmentService` (`purpose` extension; defaults to ATTACHMENT so existing calls are unchanged)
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

`RealtimeService` (unary helpers in `events.proto`; realtime delivery transport is Centrifugo, not a core streaming RPC)
- `SendTyping({room_id, typing: bool}) → {}` (rate-limited 1/2 s per session+room; core publishes proto-encoded `TypingEvent` bytes to the room's Centrifugo channel; returns success no-op within debounce)
- `GetPresence({room_id}) → {room_id, user_ids[], updated_at_ms}` (room members only; core queries Centrifugo presence for `room:<room_id>`; `user_ids` distinct, sorted; empty on cache miss/down)
- `Subscribe`/`SubscribeRequest`/`SubscribeResponse`/`StreamReady`/`Heartbeat` and the event oneof remain the proto schema definitions for channel subscription intent and control/event payloads; Centrifugo owns the live connection, ping/pong heartbeat, reconnect and channel subscriptions (binary Protobuf protocol), and core does not serve the `Subscribe` server-streaming RPC. Subscription rules: 1–200 distinct rooms, all visible to caller else whole request `not_found/room_not_found`; max 4 concurrent connections/subscriptions per session; no durable replay buffer (catch-up via reads); slow-consumer limits enforced by Centrifugo/server-API config (`resource_exhausted/slow_consumer` where configurable, verify exact behavior at pin).

`PushService` (post-v1 client milestone)
- `RegisterPushToken({platform, token, device_id}) → {}`
- `UnregisterPushToken({token}) → {}`

Every core RPC is unary: realtime subscriptions/events travel over Centrifugo, not a server-streaming core RPC. Clients never publish domain events; `SendTyping`, `MarkRead`, and mutations are unary RPCs. Browser (`connect-web`) and native clients use the same protobuf contract for both RPCs and realtime payloads.

## 5. Errors, deadlines, retries

- Transport errors are Connect codes (`invalid_argument`, `unauthenticated`, `permission_denied`, `not_found`, `already_exists`, `resource_exhausted`, `failed_precondition`, `aborted`, `unavailable`, `deadline_exceeded`, `internal`, `unimplemented`).
- App-level detail: protobuf `ErrorInfo` (chat.v1, attached via Connect error details) `{reason, field, retryable, retry_after_ms, limit, current_revision, step_up_max_age_s, provider_id, action}`. Clients switch on `reason`; logs carry code+reason. Auth reasons and mapping: docs/12 §8, docs/10 §4.
- Deadlines: auth credential RPCs (Argon2) 5s default, other auth RPCs 3s, commands 2s default (tight), GetHistory 5s, SearchMessages 5s, upload init/complete 5s, session RPCs 1s. Centrifugo connection liveness/reconnect is transport-owned and configured at pin; clients always set deadlines on unary RPC calls.
- Retries: only idempotent operations automatically retried: `SendMessage` (idempotency via `client_message_id`), `CreateForumPost`/`CreateForumComment` (via `client_post_id`/`client_comment_id`), `SetForumVote` (declarative absolute value), `DeleteForumPost`/`DeleteForumComment` (already-deleted returns tombstone), `UpdateDocument` (optimistic concurrency; same-payload replay after timeout returns current document, stale base is conflict), `MarkRead`, `JoinRoom` (idempotent), reads, `ResendVerificationEmail`/`RequestPasswordReset`/`RegisterEmail` (always-empty, rate-limited, retry once with backoff), `Logout`/`LogoutAll`, `UpdatePreferences` (optimistic version + `client_request_id`); with exponential backoff+jitter on `unavailable`/`deadline_exceeded` until UI timeout. Not auto-retried: `LoginEmail`, `CompleteMfa`, `ExchangeAuthCode` (single-use; if response lost, restart flow), `Begin*` ceremonies (start a fresh ceremony on retry), `Finish*` (single-use; re-begin), `RefreshSession` (client refreshes only on `unauthenticated/session_expired` or schedule; old token grace 60 s). Other mutating RPCs require explicit user retry or server idempotency key (`client_request_id`; per-session dedupe 10 m).
- Errors never carry stack traces or secrets.

## 6. Limits (initial defaults, configurable)

- Text message: ≤ 16 KiB UTF-8 (text body only). Attachments: max 25 MiB per file, max 10 attachments per message, declared size ≤ limit; MIME allowlist; server verifies object HEAD size/type.
- Writes per session: token bucket 10 msg/s burst 20, 60 room ops/min, typing 1 per 2 s per room. Auth limits: docs/10 §3.7 (IP/account/email/reset/ceremony).
- History limit: default 50, max 200 per page. Membership cap per room (v1 default 500, configurable) and max rooms per user (default 200).
- Search: query 1–256 Unicode runes after trim, NUL/CR/LF rejected; default limit 25, max 50; opaque offset cursor; 5s budget. Errors: docs/10 §3.12.
- Forum: title ≤ 160 Unicode code points; post body ≤ 10,000 bytes UTF-8; comment body ≤ 4,000 bytes UTF-8; 0–5 tags; max depth 8 (`failed_precondition/max_depth_exceeded`; visual indent cap 4); max 2,000 non-deleted comments per post; pages ≤ 50 posts / ≤ 100 comments; one vote per user per target (`UP`/`DOWN`/`NONE`, score = upvotes − downvotes). Full table: docs/10 §3.5.
- Document: title ≤ 160 Unicode code points; `body_markdown` ≤ 100,000 bytes UTF-8; revision int64 monotonic starting 1; no embedded binary attachments v1 (images/links via URL only); render through docs/04 §1.7 safe Markdown pipeline. Full table: docs/10 §3.9.
- Custom emoji & stickers: shortcode `[a-z0-9_]{2,32}` unique per workspace (emoji) or pack (sticker); custom emoji PNG/WebP/GIF, square ≤128×128, ≤256 KiB, ≤500 per workspace; sticker PNG/WebP/GIF/APNG, ≤512×512, ≤2 MiB, animated ≤3 s, ≤200 stickers per pack, ≤100 workspace packs / ≤20 personal packs; GIF conversion trims ≤3 s. Full table: docs/10 §3.10.
- Auth/session/realtime limits: docs/10 §3.1, §3.6, §3.7 (password 12–128 bytes, TOTP ±1 step/30 s, 5 attempts, 10 recovery codes, 10 passkeys, ceremonies 5–10 min, sessions 30 d sliding/90 d absolute/10 per user, realtime connections/subscriptions 4 per session, Centrifugo history/queue limits pinned at M3).
- Preferences: `AppearancePreferences` JSON ≤ 4 KiB; `text_density` 50–200 (default 100); `font_size_message` 10.0–36.0 px, `font_size_ui` 9.0–24.0 px (0.1 step, default 13.5); closed token sets per field; full table docs/10 §3.11.

## 7. Realtime transport & subscription (Centrifugo)

- Transport: client opens a **Centrifugo** connection through the proxy (WebSocket or HTTP-streaming) using Centrifugo's binary Protobuf client protocol; publications carry our raw proto-encoded `events.proto` bytes (no JSON protocol, no REST/JSON layer). Channel convention: `room:<room_id>` for durable `RoomEvent` plus ephemeral `TypingEvent`/presence snapshots, `user:<user_id>` for own-device `UserEvent`. Clients never publish domain events.
- Auth: opaque session `ct1_...` is validated by core; Centrifugo connection/subscription authorization is checked with core (connection/subscription proxy mode, or a short-lived Centrifugo credential issued by core after session+membership check — mechanism pinned in M3 spike). Origin allowlist for browser clients. Max 4 concurrent connections/subscriptions per session.
- Subscribe sequence: client subscribes to 1–200 distinct room channels; core authorization validates membership for every room (any hidden/missing → whole request `not_found/room_not_found`); then client runs catch-up reads (`GetHistory`/forum reads/`GetDocument`). `StreamReady` remains the logical ready/control schema; actual ping/pong, reconnect and channel subscription acknowledgements are Centrifugo's.
- Publish: core publishes after commit via Centrifugo gRPC server API (`publish`, raw proto bytes, async, never blocks commit/ack). Centrifugo owns fan-out, subscription state, ephemeral presence, short channel history and slow-consumer/queue configuration (pin limits at M3; slow consumers observe `resource_exhausted/slow_consumer` where applicable). Per-event payload ≤ 1 MiB.
- Heartbeat/reconnect: Centrifugo ping/pong and reconnect policy are configured at pin; the client sync engine treats any reconnect/foreground as a trigger for core catch-up. `Heartbeat{server_timestamp_ms}`/`StreamReady` remain available as logical control frames; transport liveness is Centrifugo's.
- Membership changes: core publishes `UserEvent{ROOM_MEMBERSHIP_CHANGED}` to `user:<user_id>`; client updates channel subscriptions (unsubscribe/subscribe) and runs catch-up on new rooms. Core re-checks membership on channel authorization and event delivery when membership cache version changes.
- Revocation: `Logout`/`LogoutAll`/`RevokeSession`/password reset revoke sessions in Postgres+Kvrocks; core publishes best-effort final `UserEvent{SESSION_REVOKED}` and disconnects that session's Centrifugo connections via server API (verify exact disconnect call at pin; periodic revalidation catches missed revocations within 60 s).
- Client reconnect: exponential backoff + jitter; on reconnect run catch-up for all visible/cached rooms; never assume events were delivered while disconnected.

## 8. Events and realtime payload contract

- `RoomEvent` (published as raw proto bytes on Centrifugo channel `room:<room_id>`; the channel is routing only and the payload still carries `room_id`): every durable room mutation is ordered per room by `room_seq` (starts 1, contiguous): new message, edit, delete, room metadata update, forum post/comment/vote mutations, document save. Carries `version`, `room_id`, `room_seq`, `type`, `committed_at_ms`, `oneof payload {Message, DeletedMessage, Room, ForumPost, ForumComment, ForumVoteUpdated, Document}` — exact schema `events.proto`.
  - Reads are not room events: read updates go to the user's own streams as `UserEvent{READ_STATE_UPDATED}` (multi-device sync, not broadcast to other members; read receipts UI later).
  - Forum rooms emit only `FORUM_*` events (no `MESSAGE_*`): post/comment create/delete and changed votes each consume one `room_seq`; deleted records carry tombstone proto with `deleted_at` set and content cleared; no-op vote emits nothing. `ForumVoteUpdated` carries absolute counters + actor's resulting vote so events apply idempotently in `room_seq` order; `ForumPost.my_vote`/`ForumComment.my_vote` in events are NONE.
  - Document rooms emit only `DOCUMENT_UPDATED` (never `MESSAGE_*`/`FORUM_*`): full `Document` snapshot, monotonic `revision`, consumes one `room_seq`; `GetDocument`/`UpdateDocument` are server RPCs, not events.
  - Room metadata changes (`ROOM_UPDATED`) consume one `room_seq` and update clients' room list.
- `TypingEvent {room_id, user_id, typing, sent_at_ms}` — ephemeral, no seq, no replay; emitted by core from `SendTyping` unary and published as proto bytes on the room channel (debounced 1/2 s per session+room; never persisted). Client expires typers after 5 s.
- `UserEvent {version, type, sent_at_ms, oneof payload {ReadState read_state, SessionRevoked session_revoked, RoomMembershipChanged membership_changed}}` — published on `user:<user_id>` to every active connection of the user; `SESSION_REVOKED` is followed by server-API disconnect as above.
- `PresenceEvent {room_id, user_ids[], updated_at_ms}` — coalesced snapshot of distinct online users for a subscribed room (derived from Centrifugo presence, which owns ephemeral connection presence; no seq; no replay). Ephemeral; not a delivery guarantee; `GetPresence` for on-demand snapshot.
- `StreamReady`, `Heartbeat` — logical ready/control schema (see §7); transport heartbeat/reconnect is Centrifugo's.
- Payload encoding: protobuf binary; schema versioned (`version=1`); unknown fields ignored (proto3 evolution rules). App ordering uses `room_seq` only; no server offsets/epochs.
- Client application rules (per room):
  - Maintain `last_seq`.
  - If event.room_seq == last_seq+1 → apply; store.
  - If > last_seq+1 → gap: buffer event, call GetHistory(after_seq=last_seq, limit up to 200) until contiguous; if still gap (too large) fetch pages; then apply buffered. (FORUM rooms: refresh visible forum pages via `ListForumPosts`/`ListForumComments` instead of `GetHistory`, then apply buffered events in `room_seq` order. DOCUMENT rooms: refresh via `GetDocument`, then apply buffered events in `room_seq` order.)
  - If ≤ last_seq → duplicate/stale: ignore, except optimistic reconciliation by client_message_id.
  - On subscribe ready (`StreamReady`/channel subscribed)/foreground/reconnect: always schedule catch-up `GetHistory(after_seq=last_seq)` for visible/cached rooms; if `has_more` loop pages (bounded) or fetch latest page. (FORUM rooms: refresh visible post/comment pages instead; DOCUMENT rooms: `GetDocument` instead; `GetHistory` is not used for either.)
  - Persistence of last_seq + messages in local cache; draft/optimistic entries separate table.
- No server replay buffer/epoch in v1; the core log is authoritative and survives restarts. Events published while disconnected are recovered by catch-up; periodic visible-room sync (60 s) is the safety net when no further events arrive.

## 9. Publish reliability (Centrifugo fan-out)

- Commit first, publish after: WAL commit → ack to writer → encode event → async gRPC `publish` to Centrifugo. Centrifugo fan-out never blocks commits or acks; slow consumers are disconnected by Centrifugo limits, not tolerated unboundedly.
- Publish is best-effort in-memory (Centrifugo memory engine v1): if core crashes between commit and publish, or Centrifugo restarts, subscribed clients miss the live event; they still converge via seq gap detection on the next event, catch-up on reconnect/foreground, and periodic 60 s visible-room sync. Document as at-least-once convergence via history reconciliation, at-most-once live publish attempt.
- If a durable outbox is needed later, persist a publish cursor per shard and replay committed records from WAL into Centrifugo before moving the cursor; not required for v1 correctness. Short Centrifugo channel history/recovery is transport convenience only, not core truth.
- Presence/typing are ephemeral and never guaranteed.

## 10. Security checklist

- TLS everywhere; HSTS at edge; HTTP/2 only for API (h1 allowed at proxy for static/web). No session cookies; OIDC state cookie only (HttpOnly, Secure, SameSite=Lax, 10 min).
- Opaque tokens: ≥256-bit random, hashed at rest (Postgres + Kvrocks keys are SHA-256 hex), redacted logs; refresh rotation grace 60 s; revocation immediate (Postgres + Kvrocks + Centrifugo connection disconnect and `UserEvent{SESSION_REVOKED}`); session listing/revoke via SessionService.
- Auth: docs/12 (Argon2id; generic errors/no enumeration; uniform timing; passkey RP/origin/UV/counter checks; OIDC PKCE/state/nonce/iss/aud/exp/JWKS + verified-email linking; TOTP replay prevention/encrypted secret/hashed single-use recovery codes; step-up on sensitive ops; rate limits).
- AuthZ per RPC: membership checked server-side (never trust client room/user ids); sender-only edit/delete (or room admin); forum post/comment delete by author or room owner/admin, forum RPCs require FORUM room kind; document RPCs require DOCUMENT room kind, read requires membership, update requires write role (owner/admin/member; viewer read-only), no anonymous edits; attachment ownership/room binding checked on SendMessage; Centrifugo channel authorization validates every room, `GetPresence`/`SendTyping` require membership.
- Realtime: no client domain publish; server-originated event payloads only (Centrifugo binary Protobuf protocol with raw proto bytes); channel/queue limits pinned at M3; periodic revalidation/disconnect; Origin allowlist + CORS for browser Connect and Centrifugo calls; auth HTTP endpoints validate state cookie and exact redirect allowlist.
- Rate limits: edge IP limits (connections/auth HTTP), core per-session buckets in Kvrocks (+ in-process fallback), auth per-IP/per-account/per-email buckets; message/attachment size caps; body limit at proxy; Argon2 concurrency cap.
- SQL via parameterized queries only; protobuf decode with size limits (1 MiB inline); channel subscription request ≤ 200 rooms; no reflection-based debug endpoints exposed. Secrets only via env/secret manager; dev compose defaults marked dev-only.
- PII: minimal data (id, handle, display name, avatar URL, optional team label, email, OIDC subject, passkey public keys, encrypted TOTP secret); no message content in logs; auth audit minimal (docs/12 §9); account deletion flow documented later (docs/03 §6, docs/08 §6).
