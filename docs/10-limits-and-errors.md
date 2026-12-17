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

### 3.1 Identity / sessions
| Item | Rule | Boundary | Error on violation |
|---|---|---|---|
| handle | 3–32 chars, `[a-z0-9_]+`, reserved list | inclusive | `invalid_argument/invalid_handle` |
| display_name | 1–64 Unicode code points; trimmed; NFC; no C0 controls | inclusive | `invalid_argument/invalid_display_name` |
| avatar_url | ≤ 2048 bytes; https scheme; valid URL | inclusive | `invalid_argument/invalid_avatar_url` |
| OAuth provider | enum allowlist | — | HTTP 400 `unsupported_provider` |
| OAuth code | 1–4096 bytes | inclusive | HTTP 400 `invalid_grant` |
| redirect_uri | must match configured allowlist exactly | exact | HTTP 400 `redirect_uri_mismatch` |
| auth HTTP body | ≤ 32 KiB | inclusive | HTTP 413 `body_too_large` |
| session token | format `ct1_` + 43 base64url chars (47 total) | strict | `unauthenticated/invalid_token` |
| device_id | 1–64 bytes `[A-Za-z0-9_-]` | inclusive | `invalid_argument/invalid_device_id` |
| token_hash | SHA-256 raw (32 bytes) | strict | internal |
| active sessions/user | max 10; creating 11th revokes oldest by last_used | — | not an error (rotation) |
| session TTL | 30 days sliding; refresh grace 60 s for old token | — | expired → `unauthenticated/session_expired` |
| refresh when revoked | always rejected | — | `unauthenticated/session_revoked` |

### 3.2 Rooms
| Item | Rule | Boundary | Error |
|---|---|---|---|
| room_id | UUIDv7 lowercase canonical (36 chars) | format | `invalid_argument/invalid_id` |
| kind | GROUP or DIRECT only | enum | `invalid_argument/unsupported_value` |
| name (GROUP) | 1–64 code points; trimmed; controls rejected (newline/tab rejected) | inclusive | `invalid_argument/invalid_room_name` |
| topic | 0–256 code points (optional) | inclusive | `invalid_argument/invalid_topic` |
| initial member_ids | 1–100 distinct other users (GROUP); DIRECT exactly 1 other user | inclusive | `invalid_argument/invalid_members` |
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
| kind | TEXT/IMAGE/FILE/AUDIO only (SYSTEM server-only; client sending SYSTEM → rejected) | enum | `invalid_argument/unsupported_value` |
| text | valid UTF-8; ≤ 16,384 bytes; no NUL or C0 controls except `\n`, `\t`; not mutated (no trim/NFC) | inclusive bytes | `invalid_argument/text_too_long` / `invalid_argument/text_invalid` |
| text emptiness | empty/whitespace-only text allowed only if ≥1 attachment (IMAGE/FILE/AUDIO); TEXT kind requires non-whitespace text | — | `invalid_argument/text_empty` |
| attachments per message | 1–10 for non-TEXT kinds; 0 for TEXT | inclusive | `invalid_argument/attachments_invalid` |
| attachment binding | must exist, status READY, uploader = sender, room_id matches (if set), not already referenced by another message | — | `invalid_argument/attachment_not_ready` / `attachment_not_found` (if not owned) |
| reply_to_message_id | optional; must exist in same room, same visibility, not deleted | — | `not_found/message_not_found`; deleted → `failed_precondition/message_deleted` |
| duplicate client_message_id | same sender+room+payload → return stored message; same key different payload → | — | `already_exists/idempotency_key_reused` |
| client_request_id (edit/delete) | optional 1–64; dedupe 10 min per session; reuse with different payload → `already_exists` | inclusive | `invalid_argument/invalid_idempotency_key` |
| edit text | same text rules; only sender; target not deleted | — | `permission_denied/not_message_sender`, `failed_precondition/message_deleted` |
| delete | sender or room owner/admin; deleted already → success (idempotent) | — | `permission_denied/not_allowed` |
| history limit | 1–200 (0 = default 50) | inclusive | `invalid_argument/invalid_limit`; >200 rejected, not clamped |
| history range | after_seq ≥ 0 (0 = none), before_seq ≥ 0 (0 = none); both set requires after_seq < before_seq; before_seq applied as exclusive upper bound | — | `invalid_argument/invalid_range`; after_seq ≥ before_seq → `invalid_argument/invalid_range` |
| GetHistory response | ascending room_seq; has_more true iff more records exist in direction; empty page allowed | — | — |

### 3.4 Attachments / uploads
| Item | Rule | Boundary | Error |
|---|---|---|---|
| filename | 1–255 bytes valid UTF-8; no `/` `\` NUL or control chars; not `.`/`..` | inclusive | `invalid_argument/invalid_filename` |
| content_type | allowlist (config): `image/jpeg`, `image/png`, `image/gif`, `image/webp`, `image/avif`, `audio/ogg`, `audio/mpeg`, `audio/mp4`, `audio/webm`, `application/pdf`, `text/plain`, `application/octet-stream` | exact lowercased | `invalid_argument/invalid_content_type` |
| size | 1 byte–25 MiB (26,214,400 bytes) | inclusive | `invalid_argument/attachment_too_large`, `attachment_empty` |
| room_id binding | optional; if set user must be member | — | `not_found/room_not_found` |
| upload URL | presigned PUT, expiry 15 min | — | expired → `failed_precondition/upload_expired` |
| pending attachment | expires 24 h; sweeper deletes object + row | — | CompleteUpload after expiry → `failed_precondition/attachment_expired` |
| CompleteUpload | HEAD object; verify exists, size == declared, content-type matches | — | `invalid_argument/attachment_mismatch`; repeated call after READY returns Attachment (idempotent); DELETED → `not_found/attachment_not_found` |
| download_url | presigned GET ≤ 1 h TTL or CDN URL | — | — |
| inline gRPC message size | ≤ 1 MiB (never inline blobs) | inclusive | transport `resource_exhausted/message_too_large` (HTTP 413 at edge) |

### 3.5 Realtime / streams
| Item | Rule | Boundary | Error |
|---|---|---|---|
| Subscribe room_ids | 1–200 distinct room ids per stream | inclusive | `invalid_argument/invalid_members` / `resource_exhausted/too_many_subscriptions` |
| Subscribed rooms | user must be member of every requested room at subscribe time; non-member entries skipped? NO: reject whole request with `not_found/room_not_found` (no partial) | — | `not_found/room_not_found` |
| streams per session | max 4 concurrent Subscribe streams; 5th rejected | inclusive | `resource_exhausted/too_many_streams` |
| per-stream queue | 256 events; overflow = slow consumer | inclusive | stream closed `resource_exhausted/slow_consumer`; client reconnects + GetHistory |
| event payload | ≤ 1 MiB; messages sent via stream reference full Message proto (text ≤ 16 KiB + attachment meta) | — | internal if exceeded (bug) |
| SendTyping | debounce 1 per 2 s per (session, room): within debounce → success no publish; flood beyond session rate limit → | — | `resource_exhausted/rate_limited` |
| heartbeat | server event every 20 s idle; client considers stream dead after 45 s silence | — | client reconnects |
| stream auth | token validated at stream open; session revoked → server ends all its streams (`aborted/session_revoked`) | — | — |

### 3.6 Rate limits
| Scope | Limit | Error |
|---|---|---|
| SendMessage per session | token bucket 10/s, burst 20 | `resource_exhausted/rate_limited` (retry_after_ms) |
| Edit/Delete per session | 20/s burst 40 | same |
| Room ops (create/join/leave/read) per session | 60/min burst 20 | same |
| SendTyping per (session, room) | debounce 2 s; per session 30/min | same |
| MarkRead per (session, room) | 5/s coalesced client-side; server bucket 10/s burst 20 | same |
| Centrifugo-free WS/stream connects per IP at edge | 30/min burst 10 (before TLS handshake limit) | HTTP 429 |
| Login attempts per IP | 10/min burst 5 | HTTP 429 |
| Rate limit error contract | `RESOURCE_EXHAUSTED`, `ErrorInfo{reason:"rate_limited", retryable:true, retry_after_ms:N}`; header/limit details not leaked beyond retry | — |

### 3.7 Platform guardrails
| Item | Limit | Failure behavior |
|---|---|---|
| core RPC handler max concurrent requests | bounded worker/semaphore (config; e.g., 4096) | excess → `resource_exhausted/overloaded`, retryable |
| per-shard queue depth | 1024 records | full → `resource_exhausted/overloaded`, retryable |
| per-session open streams | 4 | see above |
| metadata DB pool | max conns config | pool timeout → `unavailable/metadata_unavailable`, retryable |
| WAL disk free | alerts at 80%; reject writes at < 1 GiB free with `resource_exhausted/storage_full`, non-retryable until operator action | never lose acked data |
| WAL frame size | 1 MiB read/write cap | corrupt/oversize frame → log, stop replay at last valid frame, alert |
| snapshot size | no hard cap; chunked streaming to disk; tmp+rename atomic | failure keeps previous snapshot |

## 4. Error contract

- Every RPC error: Connect code + `ErrorInfo{reason, field, retryable, retry_after_ms, limit}` in details. `reason` is the stable machine contract; message text is human copy (not parsed by clients).
- ErrorInfo `limit` (new field in proto) carries the violated limit when applicable so clients can show exact guidance ("max 16 KB").
- Never include raw SQL/driver errors, stack traces, tokens, message text, internal paths in errors. Map storage errors: constraint violation (expected) → corresponding app error; unknown → `INTERNAL/storage_error` logged with request id.
- Client retry matrix:

| Code | Auto retry? | Client action |
|---|---|---|
| UNAUTHENTICATED | refresh once, then logout | clear token/local cache only on invalid_token/session_revoked; expired → refresh |
| INVALID_ARGUMENT | never | show field error (inline for composer limits) |
| PERMISSION_DENIED / NOT_FOUND | never | calm message; remove stale UI item if resource gone |
| FAILED_PRECONDITION | never (except upload retry flow) | show specific reason (message deleted, attachment expired) |
| ALREADY_EXISTS | never | most likely idempotency key bug; surface generic failure |
| RESOURCE_EXHAUSTED | only if `retryable` | honor `retry_after_ms`; rate-limit toasts for typing suppressed |
| DEADLINE_EXCEEDED / UNAVAILABLE | yes, idempotent calls, exp backoff+jitter, deadline caps | pending send stays queued; offline banner |
| ABORTED / CANCELLED | no auto (unless user-initiated retry) | reconnect stream if session_revoked → logout |
| INTERNAL | limited retry for idempotent send only (once) | error state with retry button |
| UNIMPLEMENTED | never | client feature-flag/version mismatch |

## 5. Boundary test discipline

- One limits source (`internal/limits` or config defaults exported in a table); validation tests are table-driven from it: for each rule test `min-1` (reject), `min` (accept), `max` (accept), `max+1` (reject), plus missing/zero/negative where meaningful.
- Byte limits tested with multi-byte UTF-8 exactly at boundary (e.g., 4-byte emoji filling remaining bytes; cutting mid-codepoint rejected as invalid UTF-8).
- Proto/wire contract tests assert code + reason + ErrorInfo fields for every rejection row above (generated table keeps code/tests in sync).
- E2E asserts one representative per family (text too long, upload too large, rate limited, history limit, stream queue overflow/slow consumer) — not every field; unit/integration own the full table (docs/09 §6a).
- Fuzz: request validators, filename sanitizer, history pagination params, WAL frame parser.
- Property: never panic on any input; no partial DB/WAL mutation on validation failure (wrap multi-step writes in transaction/validate first).
- Idempotency boundary: replay same key within dedupe window returns identical response; after window may re-execute (client UUID makes collision negligible); different payload with same key → `ALREADY_EXISTS`.

## 6. Client-side mirror rules

- Clients validate the same hard limits locally for instant feedback (composer byte counter for 16 KiB, attachment count/size, filename) using generated constants shared from `limits` (a JSON exported to TS/Swift/Rust or generated code); server remains authoritative; client rejection messages match server reasons for consistency.
- Never rely on client validation for security.
- Error UI: map code/reason → calm copy + action; unknown reason → generic "Something went wrong. Try again."; never show raw codes to users except in diagnostics copy.
