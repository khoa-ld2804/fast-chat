# 10 — Limits, Validation Boundaries, Error Handling

Principle: limits are declared once (config constants), enforced before expensive work, tested at boundaries, and every rejection maps to a stable typed error. No silent truncation, no partial commits, no ambiguous failures.

## 1. Limit rule vocabulary

- **Reject** — return error, nothing changes (default for all hard limits).
- **Clamp** — only where explicitly listed (e.g., MarkRead above last_seq), response shows effective value.
- **Coalesce/drop** — only ephemeral signals (typing), documented.
- **Normalize** — only where explicitly listed; never silently rewrite user message text.
- Unknown/unsupported enum value in a **request** → reject `invalid_argument/unsupported_value`. Unknown fields → ignored (proto3). Unknown enum in a **response** → client shows "unsupported" fallback, never crashes.

## 2. Validation order (precedence)

1. Transport/auth: valid session token → else `UNAUTHENTICATED` (`invalid_token`, `session_expired`, `session_revoked`). Auth failures never reveal payload validation details.
2. Rate limit / request size guards → `RESOURCE_EXHAUSTED` or transport `message_too_large`.
3. Syntax/limits validation (formats, lengths, ranges, enum values) → `INVALID_ARGUMENT`.
4. Visibility/existence → non-member/private/nonexistent room or message → `NOT_FOUND` (do not distinguish "exists but hidden" for rooms/messages user cannot see). Known room, known message, forbidden action → `PERMISSION_DENIED`.
5. Business preconditions → `FAILED_PRECONDITION` (deleted message, attachment not ready).
6. Idempotency check → replay original success or `ALREADY_EXISTS` on key reuse with different payload.
7. Commit. Any storage failure → `UNAVAILABLE`/`INTERNAL`; client retries idempotent writes.

Exceptions: GetMe/Refresh/Logout validate auth only. Implementation must not leak existence via different codes for "room hidden" vs "room missing".

## 3. Limits table (v1 defaults; single `limits` package/config)

### 3.1 Identity, auth, sessions
| Item | Rule | Boundary | Error on violation |
|---|---|---|---|
| handle | 3–32 chars, `[a-z0-9_]+`, reserved list; unique | inclusive | `invalid_argument/invalid_handle`; taken → generic register success (no enumeration) |
| display_name | 1–64 Unicode code points; trimmed; NFC; no C0 controls | inclusive | `invalid_argument/invalid_display_name` |
| avatar_url | ≤ 2048 bytes; https scheme; valid URL | inclusive | `invalid_argument/invalid_avatar_url` |
| team | optional display label; ≤ 64 bytes UTF-8; synced from identity/workspace directory (no client write RPC v1) | inclusive | `invalid_argument/invalid_team` (sync boundary only; never rejects auth) |
| email | valid UTF-8; trimmed; lowercased; 3–254 bytes; single `@`, non-empty local/domain, dot in domain; no C0/whitespace; unique case-insensitive | inclusive | `invalid_argument/invalid_email` |
| password | 12–128 bytes UTF-8; no composition rules; no truncation; NFC; validated before Argon2id; breached-password check post-v1 (open question) | inclusive | `invalid_argument/invalid_password` (limit=128) |
| password hashing | Argon2id `t=3, m=64 MiB, p=2, keyLen=32`, salt 16 random bytes; PHC string stored; rehash on login if params lower | strict | internal; concurrency semaphore excess → `resource_exhausted/overloaded` retryable |
| register/resend/reset request | always empty success for syntax-valid input (no enumeration); uniform timing | — | syntax errors only |
| verify email token | 32 random bytes base64url; SHA-256 hash stored; TTL 24 h; single-use; purpose `verify_email` | strict | `invalid_argument/invalid_token` (generic for unknown/expired/used) |
| password reset token | 32 random bytes; SHA-256 hash stored; TTL 30 min; single-use; one active per user; purpose `reset_password`; reset revokes all sessions, does not bypass TOTP | strict | `invalid_argument/invalid_token` (generic) |
| login failure backoff | 5 failures / 15 min per account (email hash bucket) → exponential delay 1,2,4,8,16,30 s cap (`retry_after_ms`); IP bucket below | inclusive | `unauthenticated/invalid_credentials` or `resource_exhausted/rate_limited` |
| unverified email login | valid password + unverified → blocked; also unverified account cannot use password login | — | `failed_precondition/email_not_verified` (`action=verify_email`) |
| TOTP code | 6 digits; 30 s step; window ±1 (T-1,T,T+1); HMAC-SHA1 RFC 6238/4226; `step > last_used_step` enforced | strict | `invalid_argument/invalid_code` (generic; no step leak) |
| TOTP enrollment ceremony | 10 min TTL; bound to user+session; ≤5 confirm attempts then destroyed; 160-bit secret encrypted AES-256-GCM | inclusive | `invalid_argument/invalid_code`; expired → `failed_precondition/ceremony_expired` |
| TOTP challenge / step-up attempts | challenge 5 min TTL, ≤5 failures then invalidated; per-user TOTP attempts 5/5 min; recovery code attempts share bucket | inclusive | `failed_precondition/mfa_challenge_expired`; `resource_exhausted/rate_limited` |
| recovery codes | 10 per set; 16 base32 chars (10 random bytes, ~80 bits) formatted `XXXX-XXXX-XXXX-XXXX`; stored SHA-256 hashed; single-use atomic; regenerate replaces all; remaining count surfaced in `GetMfaStatus` | count 10 | `invalid_argument/invalid_code`; disabled TOTP → `failed_precondition/mfa_not_enabled` |
| passkeys/user | max 10; credential_id 1–1024 bytes stored binary; UV required; attestation none; RP ID exact host + origin allowlist (HTTPS; `localhost` dev only) | count 10 | `resource_exhausted/passkey_limit_reached`; duplicate → `already_exists/passkey_exists` |
| passkey ceremony | 5 min TTL; single-use; ≤5 finish attempts; login discoverable credentials; sign counter regression → cloned warning + reject | strict | `invalid_argument/invalid_token` / `unauthenticated/passkey_counter_invalid` |
| OIDC ceremony | state/nonce/verifier TTL 10 min; single-use; state cookie HttpOnly `SameSite=Lax` Path=/auth/oidc; redirect_uri exact allowlist; clock skew ±60 s | strict | generic redirect `#error=oidc_failed`; RPC `unauthenticated/invalid_grant` |
| OIDC auth code (`cta_`) | 32 random bytes; SHA-256 hash in Kvrocks; TTL 60 s; single-use; bound to provider/user | strict | `unauthenticated/invalid_grant` |
| session token | format `ct1_` + 43 base64url chars (47 total) | strict | `unauthenticated/invalid_token` |
| device_id | 1–64 bytes `[A-Za-z0-9_-]` | inclusive | `invalid_argument/invalid_device_id` |
| device_name | optional 0–64 Unicode code points, trimmed, no controls | inclusive | `invalid_argument/invalid_device_name` |
| token_hash | SHA-256 raw (32 bytes) | strict | internal |
| active sessions/user | max 10; creating 11th revokes oldest by last_used | — | not an error (rotation) |
| session TTL | 30 days sliding; absolute cap 90 days; refresh grace 60 s for old token | — | expired → `unauthenticated/session_expired` |
| refresh when revoked | always rejected | — | `unauthenticated/session_revoked` |
| step-up window | 5 min (`step_up_max_age_s=300`); required for sensitive RPCs; passkey UV/TOTP/recovery proof; password proof rejected when TOTP enabled | inclusive | `failed_precondition/step_up_required` (`ErrorInfo{step_up_max_age_s:300, action:"reauth"}`) |
| last auth method | removing/unlinking the only login factor rejected | — | `failed_precondition/last_auth_method` |
| auth HTTP body | ≤ 32 KiB | inclusive | HTTP 413 `body_too_large` |
| OIDC provider | id from server config allowlist (enabled only, no enum) | — | HTTP 404/generic error; `ListOidcProviders` hides disabled |
| OIDC callback code | 1–4096 bytes | inclusive | generic `#error=oidc_failed`; `unauthenticated/invalid_grant` |

### 3.2 Rooms
| Item | Rule | Boundary | Error |
|---|---|---|---|
| room_id | UUIDv7 lowercase canonical (36 chars) | format | `invalid_argument/invalid_id` |
| kind | GROUP, DIRECT, FORUM, or DOCUMENT | enum | `invalid_argument/unsupported_value` |
| name (GROUP/FORUM) | 1–64 code points; trimmed; controls rejected (newline/tab rejected) | inclusive | `invalid_argument/invalid_room_name` |
| topic | 0–256 code points (optional) | inclusive | `invalid_argument/invalid_topic` |
| initial member_ids | 1–100 distinct other users (GROUP/FORUM/DOCUMENT); DIRECT exactly 1 other user | inclusive | `invalid_argument/invalid_members` |
| room-kind RPC binding | message RPCs (SendMessage/EditMessage/DeleteMessage/GetHistory) require GROUP/DIRECT; forum RPCs require FORUM; document RPCs require DOCUMENT | — | `failed_precondition/room_kind_mismatch` |
| members per room | ≤ 500 (config; `room_full` when exceeded on join/create) | inclusive | `resource_exhausted/room_full` |
| rooms per user | ≤ 200 memberships/ownership | inclusive | `resource_exhausted/too_many_rooms` |
| client_request_id | 1–64 chars `[A-Za-z0-9_-]` optional; dedupe 10 min per session | inclusive | `invalid_argument/invalid_idempotency_key` |
| DM dedupe | `direct_key = hash(sorted user ids)` UNIQUE; concurrent create → same room | — | ALREADY_EXISTS only if key reused with different kind; duplicate DM returns existing room |
| JoinRoom | already member → success (idempotent) | — | — |
| JoinRoom private room | allowed only when room policy permits; otherwise | — | `not_found/room_not_found` |
| LeaveRoom | last owner leaves → room remains with ownership transfer to oldest member, or archived if none; leaving non-member → success no-op | — | — |
| ListRooms page_size | 1–200 (0 = default 50) | inclusive | `invalid_argument/invalid_limit` |
| GetRoom/List cursor | opaque ≤ 512 chars; server-signed/versioned; invalid → | — | `invalid_argument/invalid_cursor` |

### 3.3 Messages
| Item | Rule | Boundary | Error |
|---|---|---|---|
| message_id / client_message_id | UUIDv7 lowercase (36 chars); server rejects other UUID versions? accepts canonical 36-char UUID v4/v7, normalizes lowercase | format | `invalid_argument/invalid_id` |
| kind | TEXT/IMAGE/FILE/AUDIO/STICKER (proposed) only (SYSTEM server-only; client sending SYSTEM → rejected) | enum | `invalid_argument/unsupported_value` |
| text | valid UTF-8; ≤ 16,384 bytes; no NUL or C0 controls except `\n`, `\t`; not mutated (no trim/NFC) | inclusive bytes | `invalid_argument/text_too_long` / `invalid_argument/text_invalid` |
| text emptiness | empty/whitespace-only text allowed only if ≥1 attachment (IMAGE/FILE/AUDIO); TEXT requires non-whitespace text; STICKER (proposed) requires empty text and 0 attachments/sticker_id | — | `invalid_argument/text_empty` / `invalid_argument/sticker_invalid` |
| attachments per message | 1–10 for IMAGE/FILE/AUDIO; 0 for TEXT and STICKER | inclusive | `invalid_argument/attachments_invalid` |
| sticker_id (proposed) | required for STICKER, absent for other kinds; visible active sticker (workspace/built-in/caller personal pack); deleted/hidden → failed_precondition or not_found per docs/10 §3.10 | — | `invalid_argument/sticker_invalid`; `not_found/sticker_not_found`; `failed_precondition/sticker_deleted` |
| attachment binding | must exist, status READY, uploader = sender, room_id matches (if set), not already referenced by another message | — | `invalid_argument/attachment_not_ready` / `attachment_not_found` (if not owned) |
| reply_to_message_id | optional; must exist in same room, same visibility, not deleted | — | `not_found/message_not_found`; deleted → `failed_precondition/message_deleted` |
| duplicate client_message_id | same sender+room+payload → return stored message; same key different payload → | — | `already_exists/idempotency_key_reused` |
| client_request_id (edit/delete) | optional 1–64; dedupe 10 min per session; reuse with different payload → `already_exists` | inclusive | `invalid_argument/invalid_idempotency_key` |
| edit text | same text rules; only sender; target not deleted; sticker messages not editable | — | `permission_denied/not_message_sender`, `failed_precondition/message_deleted`, `failed_precondition/not_editable` |
| delete | sender or room owner/admin; deleted already → success (idempotent) | — | `permission_denied/not_allowed` |
| history limit | 1–200 (0 = default 50) | inclusive | `invalid_argument/invalid_limit`; >200 rejected, not clamped |
| history range | after_seq ≥ 0 (0 = none), before_seq ≥ 0 (0 = none); both set requires after_seq < before_seq; before_seq applied as exclusive upper bound | — | `invalid_argument/invalid_range`; after_seq ≥ before_seq → `invalid_argument/invalid_range` |
| GetHistory response | ascending room_seq; has_more true iff more records exist in direction; empty page allowed | — | — |

### 3.4 Attachments / uploads
| Item | Rule | Boundary | Error |
|---|---|---|---|
| filename | 1–255 bytes valid UTF-8; no `/` `\` NUL or control chars; not `.`/`..` | inclusive | `invalid_argument/invalid_filename` |
| content_type | allowlist (config): `image/jpeg`, `image/png`, `image/gif`, `image/webp`, `image/avif`, `audio/ogg`, `audio/mpeg`, `audio/mp4`, `audio/webm`, `application/pdf`, `text/plain`, `application/octet-stream`; upload `purpose` CUSTOM_EMOJI/STICKER/PACK_ICON uses the stricter per-purpose rules in §3.10 and reuses the `image/gif` allowlist for GIF sources | exact lowercased | `invalid_argument/invalid_content_type` |
| size | 1 byte–25 MiB (26,214,400 bytes) | inclusive | `invalid_argument/attachment_too_large`, `attachment_empty` |
| room_id binding | optional; if set user must be member | — | `not_found/room_not_found` |
| upload URL | presigned PUT, expiry 15 min | — | expired → `failed_precondition/upload_expired` |
| pending attachment | expires 24 h; sweeper deletes object + row | — | CompleteUpload after expiry → `failed_precondition/attachment_expired` |
| CompleteUpload | HEAD object; verify exists, size == declared, content-type matches | — | `invalid_argument/attachment_mismatch`; repeated call after READY returns Attachment (idempotent); DELETED → `not_found/attachment_not_found` |
| download_url | presigned GET ≤ 1 h TTL or CDN URL | — | — |
| inline gRPC message size | ≤ 1 MiB (never inline blobs) | inclusive | transport `resource_exhausted/message_too_large` (HTTP 413 at edge) |

### 3.5 Forum
| Item | Rule | Boundary | Error |
|---|---|---|---|
| post title | valid UTF-8; trimmed; 1–160 Unicode code points; no NUL/C0 controls or newlines | inclusive | `invalid_argument/post_title_too_long` (ErrorInfo.limit=160); `invalid_argument/invalid_post_title` |
| post body | valid UTF-8; 0–10,000 bytes; empty allowed; no NUL/C0 controls except `\n`, `\t`; not mutated (no trim/NFC) | inclusive bytes | `invalid_argument/post_body_too_long` (limit=10000); `invalid_argument/post_body_invalid` |
| post tags | 0–5 entries; each trimmed 1–24 code points; no whitespace/control; no duplicates | inclusive | `invalid_argument/too_many_tags` (limit=5); `invalid_argument/invalid_tag` |
| comment body | valid UTF-8; 1–4,000 bytes; not whitespace-only; no NUL/C0 except `\n`, `\t`; not mutated (no trim/NFC) | inclusive bytes | `invalid_argument/comment_body_too_long` (limit=4000); `invalid_argument/comment_body_empty`; `invalid_argument/comment_body_invalid` |
| parent_comment_id | optional; if set must exist in same post | — | `not_found/comment_not_found`; cross-post parent → `invalid_argument/parent_post_mismatch` |
| reply target state | parent comment or post must not be deleted | — | `failed_precondition/comment_deleted` / `failed_precondition/post_deleted` |
| comment depth | roots depth 1; reply depth = parent.depth + 1; max 8 (depth 9 rejected; UI visual indent caps at 4) | inclusive | `failed_precondition/max_depth_exceeded` (limit=8) |
| comments per post | ≤ 2,000 non-deleted comments per post (tombstones do not count) | inclusive | `resource_exhausted/post_full` (limit=2000) |
| client_post_id / client_comment_id | canonical UUIDv7 36 chars; idempotent per author+room (post) / author+post (comment); same id + same payload → replay original; different payload → | — | `invalid_argument/invalid_id`; `already_exists/idempotency_key_reused` |
| post list sort/limit/cursor | sort TOP or NEW (UNSPECIFIED = TOP); limit 1–50 (0 = default 50), >50 rejected not clamped; cursor opaque ≤ 512 chars | inclusive | `invalid_argument/invalid_limit`; `invalid_argument/invalid_cursor`; `invalid_argument/unsupported_value` |
| comment list limit/cursor | ascending room_seq (oldest-first); parent_comment_id empty = roots, set = direct replies; limit 1–100 (0 = default 100), >100 rejected not clamped; cursor opaque ≤ 512 chars | inclusive | `invalid_argument/invalid_limit`; `invalid_argument/invalid_cursor` |
| SetForumVote value | UP, DOWN, or NONE (clears vote); UNSPECIFIED rejected; one vote per (user, target); same value → success no-op, no room_seq/event | enum | `invalid_argument/unsupported_value` |
| SetForumVote target | target exists, is in a visible FORUM room, and not deleted; target_type POST/COMMENT | — | `not_found/post_not_found` / `not_found/comment_not_found`; `failed_precondition/post_deleted` / `failed_precondition/comment_deleted` |
| delete post/comment | author or room owner/admin; already deleted → success returning existing tombstone (no new event); tombstone keeps children | — | `permission_denied/not_allowed` |

### 3.6 Realtime (Centrifugo)
| Item | Rule | Boundary | Error |
|---|---|---|---|
| room channels | 1–200 distinct room ids per client/subscription intent | inclusive | `invalid_argument/invalid_members` / `resource_exhausted/too_many_subscriptions` |
| channel authorization | user must be member of every room channel at subscribe time (core authz via proxy/credential); reject unauthorized room with `not_found/room_not_found` (no partial) | — | `not_found/room_not_found` |
| connections/subscriptions per session | max 4 concurrent Centrifugo connections/subscriptions per session; 5th rejected | inclusive | `resource_exhausted/too_many_streams` |
| client/server queue | Centrifugo queue/backpressure config (pin exact limit at release; benchmark target ~256 messages) | configured | slow consumer connection closed `resource_exhausted/slow_consumer`; client reconnects + GetHistory |
| event payload | ≤ 1 MiB; raw proto `events.proto` bytes (RoomEvent/TypingEvent/UserEvent/PresenceEvent); full Message proto (text ≤ 16 KiB + attachment meta) | inclusive | internal if exceeded (bug); publish rejected/dropped + logged |
| SendTyping | debounce 1 per 2 s per (session, room): within debounce → success no publish; flood beyond session rate limit → | — | `resource_exhausted/rate_limited` |
| GetPresence | room members only; result derived from Centrifugo presence (ephemeral, TTL/config at pin); unknown/non-member room → `not_found/room_not_found` | — | `not_found/room_not_found` |
| PresenceEvent | coalesced snapshot (≤1/s per room suggested); no seq/replay; dropped under pressure like other ephemeral events | — | — |
| heartbeat/reconnect | Centrifugo ping/pong idle policy configured at pin; client sync engine runs core catch-up on every reconnect/foreground | configured | client reconnects with backoff + catch-up |
| realtime auth | session validated via core authz at connect/subscribe; session revoked → Centrifugo connections disconnected via server API (+ best-effort `UserEvent{SESSION_REVOKED}`); periodic revalidation ≤60 s; expired refresh → `unauthenticated` | — | `unauthenticated/invalid_token|session_expired|session_revoked` |

### 3.7 Rate limits
| Scope | Limit | Error |
|---|---|---|
| SendMessage per session | token bucket 10/s, burst 20 | `resource_exhausted/rate_limited` (retry_after_ms) |
| Edit/Delete per session | 20/s burst 40 | same |
| Forum writes per session | posts/comments 10/s burst 20; votes 20/s burst 40 | same |
| Document writes per session | saves 10/s burst 20 | same |
| Custom emoji / sticker pack / sticker writes per session (proposed) | 20/s burst 40 | same |
| GIF→sticker conversions per session (proposed) | 5/min burst 2; output decode/encode compute capped per core worker | `resource_exhausted/rate_limited`; overload → `resource_exhausted/overloaded`, retryable |
| Moderation/report writes per session (proposed) | 20/min burst 5 | `resource_exhausted/rate_limited` |
| Room ops (create/join/leave/read) per session | 60/min burst 20 | same |
| Project management writes per session (implemented v1, docs/13) | 20/s burst 40; project creation 10/hour burst 3; comment creation 10/s burst 20 | same |
| Project management notification mark-read per session (implemented v1) | 10/s burst 20 | same |
| SendTyping per (session, room) | debounce 2 s; per session 30/min | same |
| MarkRead per (session, room) | 5/s coalesced client-side; server bucket 10/s burst 20 | same |
| Realtime connection opens / auth HTTP requests per IP at edge | 30/min burst 10 (before TLS handshake limit) | HTTP 429 |
| Login attempts per IP | 10/min burst 5 | `resource_exhausted/rate_limited` / HTTP 429 |
| Login failures per account (email) | 5 / 15 min → exponential delay 1–30 s (`retry_after_ms`) | `resource_exhausted/rate_limited` (generic; does not reveal account existence) |
| Register per IP | 5/hour burst 2 | `resource_exhausted/rate_limited` |
| Verify-email resend per email + per IP | 3/hour per hashed email; 10/hour per IP; 60 s cooldown (bucket keyed by hash(email) so existing/unknown behave identically) | `resource_exhausted/rate_limited` (retry_after_ms; same for existing/unknown) |
| Password reset request per email + per IP | 3/15 min per hashed email; 10/hour per IP (identical for existing/unknown email) | `resource_exhausted/rate_limited` |
| Password reset / verify token submissions per IP | 10/15 min burst 5 | `resource_exhausted/rate_limited` |
| TOTP / recovery code attempts per user + per IP | 5/5 min per user; 20/15 min per IP | `resource_exhausted/rate_limited`; invalid code generic |
| Passkey ceremonies per session + per IP | 20/min burst 5 per session; 30/min burst 10 per IP | `resource_exhausted/rate_limited` |
| Step-up attempts per session | 5/5 min | `resource_exhausted/rate_limited` |
| OIDC start/callback per IP | 30/min burst 10 | HTTP 429 / generic error redirect |
| Argon2id concurrent hashes | `GOMAXPROCS` (min 2) semaphore; queue wait ≤ 2 s | `resource_exhausted/overloaded` (retryable) |
| Verification/reset email sends | per-user limits above + global SMTP queue cap 1000 | async retry; alert on failure |
| Rate limit error contract | `RESOURCE_EXHAUSTED`, `ErrorInfo{reason:"rate_limited", retryable:true, retry_after_ms:N}`; header/limit details not leaked beyond retry | — |

### 3.8 Platform guardrails
| Item | Limit | Failure behavior |
|---|---|---|
| core RPC handler max concurrent requests | bounded worker/semaphore (config; e.g., 4096) | excess → `resource_exhausted/overloaded`, retryable |
| per-shard queue depth | 1024 records | full → `resource_exhausted/overloaded`, retryable |
| per-session open streams | 4 | see above |
| metadata DB pool | max conns config | pool timeout → `unavailable/metadata_unavailable`, retryable |
| WAL disk free | alerts at 80%; reject writes at < 1 GiB free with `resource_exhausted/storage_full`, non-retryable until operator action | never lose acked data |
| WAL frame size | 1 MiB read/write cap | corrupt/oversize frame → log, stop replay at last valid frame, alert |
| snapshot size | no hard cap; chunked streaming to disk; tmp+rename atomic | failure keeps previous snapshot |
| Centrifugo client queue / channel caps | Centrifugo config (pin limit/history/presence caps at release; target ~256 queue) | overflow → close connection `resource_exhausted/slow_consumer`; writer unaffected |
| Centrifugo connections per session | 4 | excess → `resource_exhausted/too_many_streams` |
| Project channels per session (implemented v1, docs/13) | 50 in addition to room channels | excess → `resource_exhausted/too_many_streams` |
| Centrifugo total connections per node | config at pin (benchmark target 10k–50k) | excess → `resource_exhausted/overloaded`, retryable |
| Kvrocks memory | `maxmemory` 512 MiB default, volatile-lru; TTL on every key | eviction safe (cache/ceremonies fail closed); alert on evictions/errors; down → Postgres fallback + in-process limits |
| auth ceremony rate | bounded per user/IP (above); ceremonies single-use | expired/over-limit → generic errors |

### 3.9 Documents
| Item | Rule | Boundary | Error |
|---|---|---|---|
| doc title | valid UTF-8; 0–160 Unicode code points; no NUL/C0 controls or newlines; empty allowed (renders "Untitled document"); not mutated | inclusive code points | `invalid_argument/document_title_too_long` (ErrorInfo.limit=160); `invalid_argument/document_title_invalid` |
| document body_markdown | valid UTF-8; 0–100,000 bytes; empty allowed; no NUL/C0 controls except `\n`, `\t`; not mutated (no trim/NFC) | inclusive bytes | `invalid_argument/document_body_too_long` (limit=100000); `invalid_argument/document_body_invalid` |
| revision | int64 monotonic; starts at 1; server increments by 1 per saved update; `base_revision` must be ≥1 and equal current revision | strict | `invalid_argument/invalid_revision` (base < 1); `failed_precondition/conflict` with `ErrorInfo{field:"base_revision", current_revision:latest, retryable:false}` |
| embedded binary attachments | not supported v1; images/links via URL only; upload binding to DOCUMENT room rejected | — | `invalid_argument/unsupported_value` |
| Document RPC access | GetDocument: room members; UpdateDocument: owner/admin/member with write permission; viewer/read-only role → read-only; non-member/nonexistent → hidden; no anonymous edits | — | `not_found/room_not_found`; `permission_denied/not_allowed` |
| DOCUMENT room kind | document RPCs reject non-DOCUMENT rooms; message/forum RPCs reject DOCUMENT rooms | — | `failed_precondition/room_kind_mismatch` |
| duplicate save retry | same caller, `revision == base_revision + 1`, identical title/body → return current document, no new event; otherwise stale base → conflict | — | `failed_precondition/conflict` |

### 3.10 Custom emoji & stickers (proposed, docs/04 §1.9)
| Item | Rule | Boundary | Error |
|---|---|---|---|
| shortcode (emoji/sticker) | lowercase `[a-z0-9_]{2,32}`; not a reserved built-in name (`here`, `channel`, `everyone`, etc.); unique per workspace (custom emoji, active rows) or per pack (sticker, active rows) | inclusive 2–32 | `invalid_argument/invalid_shortcode`; `already_exists/shortcode_taken` |
| custom emoji asset | PNG/WebP or animated GIF/WebP (no SVG/HTML/APNG); square; 1–128×128 px; 1 byte–256 KiB (262,144 bytes); magic-byte sniffed + sanitized/re-encoded; frame/pixel decode guard (≤300 frames) | inclusive | `invalid_argument/emoji_too_large`, `emoji_invalid_dimensions`, `invalid_content_type`, `emoji_invalid_asset` |
| custom emoji counts | ≤500 active custom emoji per workspace | inclusive | `resource_exhausted/emoji_limit_reached` |
| custom emoji permissions | create: owner/admin; member only if workspace policy allows; delete: owner/admin or creator per policy; policy-denied or non-member | — | `permission_denied/not_allowed`; non-member → `not_found/emoji_not_found` / workspace hidden |
| reaction key (message + forum, proposed) | Unicode emoji (non-empty single grapheme/ZWJ sequence, ≤64 bytes) OR workspace `custom_emoji_id` active and visible to caller; custom emoji from another workspace/unknown → hidden as not found | — | `invalid_argument/invalid_reaction_emoji`; `not_found/custom_emoji_not_found` |
| sticker pack name | valid UTF-8; trimmed; 1–48 Unicode code points; no NUL/C0 controls or newlines | inclusive | `invalid_argument/invalid_pack_name`; `pack_name_too_long` (limit=48) |
| sticker pack description | valid UTF-8; 0–200 bytes; no NUL/C0 controls except `\n`, `\t`; not mutated | inclusive bytes | `invalid_argument/description_too_long` (limit=200); `invalid_description` |
| sticker pack icon | PNG/WebP/GIF; square ≤128×128 px; ≤256 KiB | — | `invalid_argument/invalid_pack_icon` |
| sticker pack/sticker counts | ≤100 active workspace packs per workspace; ≤20 active personal packs per user; ≤200 active stickers per pack | inclusive | `resource_exhausted/pack_limit_reached`; `sticker_limit_reached` |
| sticker asset | PNG/WebP/GIF/APNG, static or animated; each dimension 16–512 px; 1 byte–2 MiB (2,097,152 bytes); animation duration ≤3,000 ms, loop preserved, frames ≤1,000, decoded pixels bounded (decompression-bomb guard); transparency allowed | inclusive | `invalid_argument/sticker_too_large`, `sticker_invalid_dimensions`, `invalid_content_type`, `sticker_duration_too_long` (limit=3000), `sticker_invalid_asset` |
| sticker alt text | 0–128 Unicode code points; no NUL/C0 controls or newlines; default `:shortcode:` | inclusive | `invalid_argument/invalid_alt_text` |
| third-party GIF attribution | GIF-derived stickers from third-party sources require non-empty attribution + license attestation (each ≤280 bytes); stored on sticker | — | `invalid_argument/attribution_required` |
| pack management permissions | workspace packs: owner/admin, members only if workspace policy allows; personal packs: owner only; built-in packs read-only; other user's private/personal pack hidden | — | `permission_denied/not_allowed`; hidden pack/sticker → `not_found/pack_not_found` / `not_found/sticker_not_found`; built-in mutation → `permission_denied/not_allowed` |
| pack reorder | `sticker_order[]` must be an exact permutation of active sticker ids in the pack; duplicates/unknown/missing reject atomically | exact | `invalid_argument/invalid_sticker_order` |
| sticker send (admin-hidden/deleted) | pack/sticker soft-deleted or hidden after load → reject new sends; historical messages keep snapshot or render literal `:shortcode:` | — | `failed_precondition/sticker_deleted`; `not_found/sticker_not_found` (hidden/unknown) |
| upload purposes | purpose CUSTOM_EMOJI/STICKER/PACK_ICON must omit room_id; caps validated at `CreateUpload` before presign and again at `CompleteUpload` on actual bytes/dims/animation; READY attachment consumed once; unused expires 24 h | — | `invalid_argument/invalid_upload_purpose`; `invalid_argument/invalid_attachment_binding`; `failed_precondition/upload_expired` |
| GIF conversion source | READY caller-owned `image/gif` attachment (existing ≤25 MiB upload cap); not owned → hidden not found; non-GIF/not ready/expired | — | `invalid_argument/invalid_content_type`; `failed_precondition/attachment_not_ready`; `not_found/attachment_not_found`; `failed_precondition/attachment_expired` |
| GIF conversion trim/crop | `0 ≤ start_ms < end_ms`, `end_ms − start_ms ≤ 3,000 ms`, range within source duration (≤1 frame tolerance); crop inside frame bounds; target_format WEBP or GIF only | inclusive | `invalid_argument/invalid_trim_range` (limit=3000); `invalid_argument/invalid_crop`; `invalid_argument/unsupported_value` |
| GIF conversion output | output dims ≤320 default / ≤512 hard cap each side; decoded frames/pixels bounded; metadata stripped; output must satisfy sticker asset caps (≤2 MiB, ≤3 s) or reject with guidance | inclusive | `invalid_argument/sticker_too_large`; `sticker_invalid_dimensions`; `sticker_duration_too_long`; `failed_precondition/conversion_failed` |
| GIF conversion job | result attachment expires 24 h if unused; job status retained 1 h; failed/cancelled leaves no sticker; repeat `client_request_id` returns original job/result | — | `not_found/job_not_found`; `failed_precondition/upload_expired`; `failed_precondition/conversion_failed` |
| moderation/report | any member may report a custom emoji, sticker or pack (reason 1–100 code points); owner/admin hide/delete with audit entry; reported-but-active assets remain usable until hidden/deleted | — | `permission_denied/not_allowed`; `not_found/*_not_found` |

### 3.11 Appearance preferences (`SessionService.GetPreferences` / `UpdatePreferences`)
Server validates authoritatively; clients mirror these bounds for instant local apply/normalize. No clamping/normalization server-side: any invalid field rejects the whole update with `invalid_argument/invalid_preferences` (`retryable:false`), nothing changes. `ErrorInfo.field` names the offending field (snake_case proto name); `limit` set where a numeric bound is violated.
| Item | Rule | Boundary | Error |
|---|---|---|---|
| appearance payload | full replacement; every field present and valid; compact canonical JSON ≤4,096 bytes; no arbitrary/unknown keys in stored JSONB | inclusive 4,096 bytes | `invalid_argument/invalid_preferences` (`field:"appearance"`, limit=4096) |
| `palette` | one of `discord`, `slack`, `linear`, `mono`, `notebook`; default `discord` | closed set | `invalid_argument/invalid_preferences` (field=`palette`) |
| `theme_mode` | one of `light`, `dark`, `system`; default `dark` | closed set | `invalid_argument/invalid_preferences` |
| `radius` | one of `sharp`, `soft`, `round`; default `soft` | closed set | `invalid_argument/invalid_preferences` |
| `text_density` | integer percent 50–200; default 100 | inclusive | `invalid_argument/invalid_preferences` (limit=200 on overflow, 50 on underflow) |
| `message_layout` | one of `bubbles`, `stream`; default `bubbles` | closed set | `invalid_argument/invalid_preferences` |
| `bubble_style_mine` / `bubble_style_other` | each one of `solid`, `outline`, `transparent`, `none`; independent; default `solid`/`solid` | closed set | `invalid_argument/invalid_preferences` |
| `font_size_message` | finite px 10.0–36.0, on 0.1 px grid (tolerance 1e-6); default 13.5 | inclusive | `invalid_argument/invalid_preferences` (limit=36.0 on overflow, 10.0 on underflow, or out-of-grid) |
| `font_size_ui` | finite px 9.0–24.0, on 0.1 px grid (tolerance 1e-6); default 13.5 | inclusive | `invalid_argument/invalid_preferences` |
| `language` | one of `en`, `vi`, `ja`, `es`, `fr`, `zh`; default `en` | closed set | `invalid_argument/invalid_preferences` |
| `send_mode` | one of `enter`, `editor`; default `enter` | closed set | `invalid_argument/invalid_preferences` |
| `reduce_motion` / `show_timestamps` | booleans; defaults `false` / `true` | — | — |
| `expected_version` | must equal current `UserPreferences.version`; `0` valid only when no row exists (creates `version=1`) | exact | `failed_precondition/preference_version_conflict` (`retryable:false`, `ErrorInfo{field:"expected_version", current_revision: current_version}`; not auto-retried) |
| `client_request_id` | required idempotency key; 1–64 chars `[A-Za-z0-9_-]`; UUIDv7 recommended; scoped per user. Replay same key + same payload while it is the most recent accepted write (`version == expected_version + 1`, hash match) → return stored `UserPreferences` unchanged (no new version); same key + different payload at expected version | inclusive 1–64 | `invalid_argument/invalid_idempotency_key`; `already_exists/idempotency_key_reuse` |
| write rate | coalesced client writes (no RPC per slider tick); ≤30 `UpdatePreferences`/min per user | inclusive | `resource_exhausted/rate_limited` (`retryable:true`, with `retry_after_ms`) |
| auth scope | authenticated user only; preferences are always caller-owned (no `user_id` parameter); unauthenticated | — | `unauthenticated/*` |

### 3.12 Search (`SearchService.SearchMessages`)
| Item | Rule | Boundary | Error |
|---|---|---|---|
| query | non-empty after trim; ≤256 Unicode runes; no NUL/CR/LF; ParadeDB parse errors surface as invalid query | inclusive 256 runes | `invalid_argument/empty_query`, `invalid_argument/query_too_long`, `invalid_argument/invalid_query` |
| limit | 0 = default 25; otherwise 1–50; >50 rejected, not clamped | inclusive 50 | `invalid_argument/invalid_limit` |
| cursor | empty = offset 0; otherwise opaque base64url `o:<non-negative offset>` from a previous response | format | `invalid_argument/invalid_cursor` |
| visibility | caller's joined rooms only; optional `workspace_id` narrows to rooms in that workspace; deleted messages excluded (`deleted_at IS NULL`) | — | empty result (no error) when no joined rooms |
| paging/ordering | score DESC then `message_id` ASC; page size `limit`; `next_cursor` present iff more rows exist (`limit+1` lookahead) | — | — |
| snippet | plain-text rune-safe excerpt around first case-insensitive matching query term, ~220 runes + ellipsis; `Message.text` remains full text | — | — |
| budget/storage | 5s request budget; ranked BM25 phase waited up to 100ms — on timeout (ultra-common terms) serves an unranked matching window with BM25 scores filled for the returned page while the exact ranked page completes into a short-lived single-flight cache; BM25 indexes prewarmed into shared_buffers at startup (`pg_prewarm`); storage/query failures map to storage_unavailable; auth required | — | `unavailable/storage_unavailable`; `unauthenticated/invalid_token` |

### 3.13 Project management (implemented v1, PM0–PM1 scope as built; docs/13 §5–6)

| Item | Rule | Boundary | Error |
|---|---|---|---|
| project key | 2–6 chars `[A-Z][A-Z0-9]*`; unique per workspace case-insensitively; immutable after create | inclusive 2/6 | `invalid_argument/invalid_project_key`; duplicate active project → `already_exists/project_key_exists` |
| project name / description | name 1–80 Unicode code points trimmed NFC, no C0; description valid UTF-8 0–4,000 bytes, NUL/C0 rejected except `\n`/`\t` | inclusive | `invalid_argument/invalid_project_name`, `invalid_argument/invalid_description` (ErrorInfo.limit) |
| project visibility / status | visibility `WORKSPACE`=1, `PRIVATE`=2; status server-managed ACTIVE/ARCHIVED | closed set | `invalid_argument/invalid_visibility` |
| projects per workspace | ≤200 non-deleted projects per workspace | inclusive 200 | `resource_exhausted/project_limit_reached` |
| project members | ≤500 per project; role VIEWER=1, EDITOR=2, LEAD=3; target must be workspace member; at least one LEAD remains | inclusive 500 | `resource_exhausted/member_limit_reached`; `failed_precondition/last_lead_required`; `invalid_argument/invalid_role`; `failed_precondition/not_workspace_member` |
| delete project | requires `confirm_key == project.key` (case-sensitive); soft delete 30-day purge | exact | `invalid_argument/invalid_confirm_key`; already deleted → `not_found/project_not_found` |
| JoinProject | self-join only on `WORKSPACE` projects as EDITOR; private → `not_found/project_not_found`; existing member returns current membership (idempotent) | — | `not_found/project_not_found`; `failed_precondition/project_archived` |
| sections | per project 1–20; ≥1 of each kind TODO=1 / IN_PROGRESS=2 / DONE=3; name 1–48 code points unique per project; delete non-empty requires editable `target_section_id` in same project; cannot delete last section of a kind | inclusive 20/48 | `resource_exhausted/section_limit_reached`; `already_exists/section_name_exists`; `invalid_argument/invalid_section_name`, `invalid_argument/invalid_section_kind`; `failed_precondition/section_not_empty`, `failed_precondition/last_done_section`; `invalid_argument/invalid_target_section` |
| labels | per project ≤50; name 1–24 code points unique per project case-insensitively; tone closed set `neutral|accent|success|warning|danger` (1–5); ≤5 labels per task | inclusive | `resource_exhausted/label_limit_reached`; `already_exists/label_name_exists`; `invalid_argument/invalid_label_name`, `invalid_argument/invalid_label_tone`, `invalid_argument/invalid_labels` (limit=5) |
| task title | 1–200 Unicode code points, trimmed NFC, no C0 controls | inclusive 200 | `invalid_argument/invalid_task_title` (limit=200) |
| task description | valid UTF-8 0–16,384 bytes; NUL/C0 rejected except `\n`/`\t`; rendered via docs/04 §1.7 safe Markdown | inclusive 16,384 | `invalid_argument/invalid_task_description` (limit=16384) |
| task priority / due date | priority NONE=0, LOW=1, MEDIUM=2, HIGH=3, URGENT=4; due_date `YYYY-MM-DD` real calendar date 1970-01-01..2100-12-31 (date-only, no timezone) | closed set / date range | `invalid_argument/invalid_priority`, `invalid_argument/invalid_due_date` |
| task assignee | null/cleared, or a workspace member who can view the project (explicit member, or any workspace member on WORKSPACE project); implicit viewer assignment does not grant role | — | `invalid_argument/invalid_assignee`; hidden user on private project → same `invalid_argument/invalid_assignee` (no existence leak) |
| tasks per project | ≤5,000 non-deleted tasks per project | inclusive 5,000 | `resource_exhausted/task_limit_reached` |
| checklist | ≤50 items/task; text 1–200 code points trimmed, no C0; done boolean | inclusive | `resource_exhausted/checklist_limit_reached`; `invalid_argument/invalid_checklist_text` |
| comments | body valid UTF-8 1–4,000 bytes, NUL/C0 rejected except `\n`/`\t`; edit author only; deleted comment immutable | inclusive 4,000 | `invalid_argument/invalid_comment_body`; `permission_denied/not_comment_author`; `failed_precondition/comment_deleted` |
| attachments/task | ≤20 bound attachments; uploader-owned READY attachment with `purpose=TASK_ATTACHMENT` (5), not bound to another task; existing 25 MiB size cap | inclusive 20 | `resource_exhausted/attachment_limit_reached`; `not_found/attachment_not_found`; `failed_precondition/attachment_not_ready`; `already_exists/attachment_already_bound`; `invalid_argument/invalid_attachment_binding` |
| links/task | ≤20/task; kind MESSAGE=1, ROOM=2, DOCUMENT_ROOM=3, FORUM_POST=4, EXTERNAL_URL=5; ref target must be readable by caller at add time; external URL `https` only, valid URL, ≤2,048 bytes, no credentials/userinfo; core never fetches; duplicate ref kind+ref_id rejected | inclusive 20 / 2,048 | `resource_exhausted/link_limit_reached`; `not_found/link_target_not_found`; `invalid_argument/invalid_link_kind`, `invalid_argument/invalid_link_url`; `already_exists/link_exists` |
| message `task_refs` | ≤5 task ids per SendMessage; all must be viewable by sender else whole send rejected (like invalid reply/attachment); task must not be deleted | inclusive 5 | `invalid_argument/invalid_task_refs` (limit=5); `not_found/task_not_found`; `failed_precondition/task_deleted` |
| `ResolveTaskRefs` | 1–20 distinct task ids per call; inaccessible/deleted returned `{task_id, accessible:false}` in same order, no error | inclusive 20 | `invalid_argument/invalid_task_refs` (limit=20) |
| `client_request_id` | required on all PM writes; 1–64 chars `[A-Za-z0-9_-]`; scoped per user; replay same rpc+payload while unexpired (24 h) returns stored response; same key different request → conflict | inclusive 64 | `invalid_argument/invalid_request_id`; `already_exists/idempotency_key_reuse` |
| `client_task_id` / `client_comment_id` | create idempotency key; 1–64 chars `[A-Za-z0-9_-]`, UUIDv7 recommended; unique per project (task) / task+author (comment); same id + same payload replays entity, different payload conflicts | inclusive 64 | `invalid_argument/invalid_client_task_id` / `invalid_client_comment_id`; `already_exists/idempotency_key_reuse` |
| `base_version` | integer ≥1, must equal current entity `version`; `0` invalid for updates | strict | `invalid_argument/invalid_version` (<1); `failed_precondition/version_conflict` (`ErrorInfo{field, current_revision: current, retryable:false}`) |
| MoveTask / MoveSection | `after_task_id`/`after_section_id` null = first, else must exist in target scope at commit; rank >255 bytes triggers section-local rebalance (no extra events) | — | `invalid_argument/invalid_rank_anchor`; anchor vanished concurrently → `aborted/conflict` (`retryable:true`) |
| deleted/archived targets | soft-deleted task/comment/section/label/project rejects reads/writes as not_found; archived project readable, writes rejected until unarchive (except unarchive/delete) | — | `not_found/*`; `failed_precondition/project_archived`; `failed_precondition/task_deleted` |
| pagination (`ListProjects`/`ListTasks`/`ListTaskComments`/`ListNotifications`) | cursor opaque from previous response; limit 0 = default; projects default 25 max 100; tasks default 100 max 200; comments default 50 max 200; notifications default 25 max 50; >max rejected, not clamped | inclusive max | `invalid_argument/invalid_limit`, `invalid_argument/invalid_cursor` |
| `SyncProject` | `after_seq ≥ 0` and ≤ current `activity_seq`; limit 0 = default 100, max 200; `after_seq` older than retained 180-day window → `full_snapshot=true` + current project/sections/labels (no error); `limit+1` lookahead sets `has_more` | inclusive 200 | `invalid_argument/invalid_range`, `invalid_argument/invalid_limit`; `not_found/project_not_found` |
| `SearchTasks` | same query/limit/cursor rules as §3.12; visibility = caller's viewable non-deleted projects in workspace (PRIVATE requires membership or owner/admin); archived excluded unless `project_id` given and viewable; deleted tasks excluded; project_id hidden/unknown → empty result | — | `invalid_argument/empty_query`, `invalid_argument/query_too_long`, `invalid_argument/invalid_query`, `invalid_argument/invalid_limit`, `invalid_argument/invalid_cursor`; `unavailable/storage_unavailable` |
| notifications | caller-owned only (`user_id` never a parameter); mark-read ids ≤100/call or `all=true`; already read → idempotent; unknown/other-user id → `not_found/notification_not_found` (no existence leak) | inclusive 100 | `invalid_argument/invalid_limit`; `not_found/notification_not_found` |
| channels | `project:<project_id>` counts toward 50 project channels/session cap; subscribe only to viewable projects; unauthorized/missing project → rejected, no partial auth | — | `resource_exhausted/too_many_streams`; `not_found/project_not_found` |
| feature flag | `PM_ENABLED` off → all `ProjectService`/`SearchTasks` + project channel auth unavailable | — | `unimplemented/feature_disabled` |
| rate limits | see §3.7 (20/s burst 40 writes; 10/hour burst 3 project creation; comment 10/s burst 20; mark-read 10/s burst 20) | — | `resource_exhausted/rate_limited` (`retry_after_ms`), `resource_exhausted/overloaded` |

**PM error reasons (stable contract; `ErrorInfo` same as §4):** validation `invalid_argument/*` listed above; visibility/existence → `not_found/{project,task,section,label,comment,link,link_target,attachment,notification}_not_found` (never distinguish hidden); insufficient role on a visible project → `permission_denied/project_permission_denied`; stale version → `failed_precondition/version_conflict` with `current_revision`; anchor race → `aborted/conflict` (`retryable:true`); limits → `resource_exhausted/{project,member,section,label,task,checklist,attachment,link}_limit_reached`; storage down → `unavailable/storage_unavailable`. Error copy never reveals private-project existence or inaccessible link/task titles.

## 4. Error contract

- Every RPC error: Connect code + `ErrorInfo{reason, field, retryable, retry_after_ms, limit, current_revision, step_up_max_age_s, provider_id, action}` in details. `reason` is the stable machine contract; message text is human copy (not parsed by clients).
- ErrorInfo `limit` (new field in proto) carries the violated limit when applicable so clients can show exact guidance ("max 16 KB").
- Never include raw SQL/driver errors, stack traces, tokens, message text, internal paths in errors. Map storage errors: constraint violation (expected) → corresponding app error; unknown → `INTERNAL/storage_error` logged with request id.
- Client retry matrix:

| Code | Auto retry? | Client action |
|---|---|---|
| UNAUTHENTICATED | refresh once, then logout | clear token/local cache only on `invalid_token`/`session_revoked`; `session_expired` → refresh; `invalid_credentials` → inline generic error; `invalid_grant` → restart OIDC flow; `passkey_counter_invalid` → prompt another method + security notice |
| INVALID_ARGUMENT | never | show field error (inline for composer/auth limits; `invalid_credentials`/`invalid_code`/`invalid_token` use calm generic copy, never reveal which part was wrong) |
| PERMISSION_DENIED / NOT_FOUND | never | calm message; remove stale UI item if resource gone |
| FAILED_PRECONDITION | never (except upload retry flow) | show specific reason (step_up_required → open step-up modal and resume action; email_not_verified → resend cooldown; last_auth_method; mfa_challenge_expired → restart login; ceremony_expired → restart ceremony; message deleted, sticker deleted/not editable, attachment expired, forum target deleted, max depth exceeded, document conflict → keep draft + offer reload latest using `ErrorInfo.current_revision`, `preference_version_conflict` → abort pending write, `GetPreferences`, then re-apply the pending snapshot with the new `expected_version` only if still desired, conversion failed/cancelled) |
| ALREADY_EXISTS | never | passkey_exists/identity_linked_elsewhere → inline explanation; `idempotency_key_reuse` → regenerate `client_request_id` and resend pending snapshot once (preferences); otherwise likely idempotency key bug → generic failure |
| RESOURCE_EXHAUSTED | only if `retryable` | honor `retry_after_ms`; rate-limit toasts for typing suppressed; auth `rate_limited` shows countdown without account-existence hints; `overloaded` retries with backoff |
| DEADLINE_EXCEEDED / UNAVAILABLE | yes, idempotent calls, exp backoff+jitter, deadline caps | pending send stays queued; offline banner |
| ABORTED / CANCELLED | no auto (unless user-initiated retry) | realtime disconnect/reconnect; if session_revoked → logout |
| INTERNAL | limited retry for idempotent send only (once) | error state with retry button |
| UNIMPLEMENTED | never | client feature-flag/version mismatch |

## 5. Boundary test discipline

- One limits source (`internal/limits` or config defaults exported in a table); validation tests are table-driven from it: for each rule test `min-1` (reject), `min` (accept), `max` (accept), `max+1` (reject), plus missing/zero/negative where meaningful. Auth limits are tested at boundaries: password 11/12/128/129 bytes, TOTP window T-2/T-1/T/T+1/T+2, recovery code reuse, 10th/11th passkey, 5th/6th failed login/TOTP attempt, session 10/11, 30 d/90 d expiry, 60 s refresh grace, ceremony TTL/attempt exhaustion, OIDC state/nonce replay, token TTL 24 h/30 min/60 s. PM boundaries (implemented §3.13; live boundary checks in `/tmp/opencode/pm/backend/`): key 1/2/6/7 chars, project name 80/81, description 16,384/16,385 bytes, 200/201 projects, 20/21 sections, 50/51 labels, 5/6 labels per task, 5,000/5,001 tasks, 50/51 checklist items, 4,000/4,001 comment bytes, 20/21 attachments, 20/21 links, 5/6 `task_refs`, 20/21 `ResolveTaskRefs`, `base_version` 0/current/current+1, `SyncProject` after_seq window boundary, rate-limit buckets; proto/wire tests assert every reason row.
- Byte limits tested with multi-byte UTF-8 exactly at boundary (e.g., 4-byte emoji filling remaining bytes; cutting mid-codepoint rejected as invalid UTF-8).
- Proto/wire contract tests assert code + reason + ErrorInfo fields for every rejection row above (generated table keeps code/tests in sync).
- E2E asserts one representative per family (text too long, upload too large, rate limited, history limit, Centrifugo queue overflow/slow consumer, forum max depth exceeded / post full, document title/body oversize / stale revision conflict, custom emoji shortcode collision / emoji over 256 KiB, sticker over 2 MiB / >3 s animation, GIF trim >3 s, sticker message send + literal fallback render) — not every field; unit/integration own the full table (docs/09 §6a).
- Fuzz: request validators, filename sanitizer, history pagination params, WAL frame parser, image/GIF/APNG decoders and conversion params.
- Property: never panic on any input; no partial DB/WAL mutation on validation failure (wrap multi-step writes in transaction/validate first); auth side effects (token consume, session revoke, recovery-code use, TOTP step) are atomic and single-use.
- Idempotency boundary: replay same key within dedupe window returns identical response; after window may re-execute (client UUID makes collision negligible); different payload with same key → `ALREADY_EXISTS`.

## 6. Client-side mirror rules

- Clients validate the same hard limits locally for instant feedback (auth: email format, password 12–128 bytes, handle, TOTP 6 digits, recovery code format, passkey name; composer byte counter for 16 KiB, attachment count/size, filename; forum title 160 code points, post body 10,000-byte / comment body 4,000-byte counters, tag count, reply depth/tombstone state; document title 160 code points, body_markdown 100,000-byte counter, revision conflict state; custom emoji shortcode + ≤128×128/≤256 KiB; sticker shortcode, ≤512×512/≤2 MiB/≤3 s, pack name/description/order, GIF trim ≤3 s) using generated constants shared from `limits` (a JSON exported to TS/Swift/Rust or generated code); server remains authoritative; client rejection messages match server reasons for consistency. Auth UI must not reveal whether an email/handle exists; copy is uniform for success/unknown.
- Never rely on client validation for security.
- Error UI: map code/reason → calm copy + action; unknown reason → generic "Something went wrong. Try again."; never show raw codes to users except in diagnostics copy; auth screens keep the entered email/device state, never clear drafts on retryable errors, and announce errors to screen readers (`aria-live`).
