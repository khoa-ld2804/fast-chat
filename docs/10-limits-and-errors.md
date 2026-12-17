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
| team | optional display label; ≤ 64 bytes UTF-8; synced from identity/workspace directory (no client write RPC v1) | inclusive | `invalid_argument/invalid_team` (sync boundary only; never rejects auth) |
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

### 3.6 Realtime / streams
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
| SendTyping per (session, room) | debounce 2 s; per session 30/min | same |
| MarkRead per (session, room) | 5/s coalesced client-side; server bucket 10/s burst 20 | same |
| Centrifugo-free WS/stream connects per IP at edge | 30/min burst 10 (before TLS handshake limit) | HTTP 429 |
| Login attempts per IP | 10/min burst 5 | HTTP 429 |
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
| FAILED_PRECONDITION | never (except upload retry flow) | show specific reason (message deleted, sticker deleted/not editable, attachment expired, forum target deleted, max depth exceeded, document conflict → keep draft + offer reload latest using `ErrorInfo.current_revision`, conversion failed/cancelled) |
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
- E2E asserts one representative per family (text too long, upload too large, rate limited, history limit, stream queue overflow/slow consumer, forum max depth exceeded / post full, document title/body oversize / stale revision conflict, custom emoji shortcode collision / emoji over 256 KiB, sticker over 2 MiB / >3 s animation, GIF trim >3 s, sticker message send + literal fallback render) — not every field; unit/integration own the full table (docs/09 §6a).
- Fuzz: request validators, filename sanitizer, history pagination params, WAL frame parser, image/GIF/APNG decoders and conversion params.
- Property: never panic on any input; no partial DB/WAL mutation on validation failure (wrap multi-step writes in transaction/validate first).
- Idempotency boundary: replay same key within dedupe window returns identical response; after window may re-execute (client UUID makes collision negligible); different payload with same key → `ALREADY_EXISTS`.

## 6. Client-side mirror rules

- Clients validate the same hard limits locally for instant feedback (composer byte counter for 16 KiB, attachment count/size, filename; forum title 160 code points, post body 10,000-byte / comment body 4,000-byte counters, tag count, reply depth/tombstone state; document title 160 code points, body_markdown 100,000-byte counter, revision conflict state; custom emoji shortcode + ≤128×128/≤256 KiB; sticker shortcode, ≤512×512/≤2 MiB/≤3 s, pack name/description/order, GIF trim ≤3 s) using generated constants shared from `limits` (a JSON exported to TS/Swift/Rust or generated code); server remains authoritative; client rejection messages match server reasons for consistency.
- Never rely on client validation for security.
- Error UI: map code/reason → calm copy + action; unknown reason → generic "Something went wrong. Try again."; never show raw codes to users except in diagnostics copy.
