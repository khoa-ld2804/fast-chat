# 04 — Clients, Sync, Design System

## 1. Shared client architecture (all 3 platforms)

```
UI (Qwik / Rune / SwiftUI)
   │ observes state
State store (rooms, messages by room, read state, connection status, pending sends)
   │
Sync engine:
   ├─ RPC client (Connect/gRPC over one persistent HTTP/2 channel, opaque bearer token)
   ├─ Realtime client (Centrifugo SDK, WS protobuf, token in connect data, server-side subs)
   ├─ Local cache (SQLite or IndexedDB): rooms, messages, last_seq per room, read states, pending sends, drafts
   └─ Sync policy:
        - optimistic writes keyed by client_message_id
        - per-room ordering by room_seq
        - gap detection → GetHistory(after_seq)
        - catch-up on subscribe/reconnect/foreground/periodic
        - dedupe/stale ignore; reconcile ack vs WS
Auth/session:
   - opaque token in memory + secure persistence (scoped)
   - refresh via SessionService.RefreshSession before expiry / on UNAUTHENTICATED
   - logout revokes
```

### 1.1 State model (identical semantics across platforms)

- `ConnectionState`: `offline | connecting_rpc | online_no_realtime | online | reconnecting` (UI reflects degraded states subtly).
- `RoomState`: `{room_id, last_seq_applied, messages[recent], unread_count, read_seq, pending_sends[], typing_users[]}`.
- `PendingSend`: `{client_message_id, room_id, kind, text, attachment_ids, state: queued|sending|failed|sent, created_at_local}`; stored locally; on ack replaced/reconciled with server Message (same client_message_id). Retry with backoff while queued/sending; idempotent server-side.
- Ordering rule: apply events only if `room_seq == last_seq_applied + 1`; buffer if ahead → fetch gap; ignore if `room_seq <= last_seq_applied`. Local pending messages displayed at end of list sorted after committed messages, keyed by local created time.
- Dedupe: server message id + client_message_id maps; WS `message.created` may arrive before/after gRPC ack — whichever first commits to store, other is no-op.
- Typing: send `SendTyping(true)` on first keystroke, repeat every 2s while composing, `false` after 3s idle or on send; render received typing with 5s expiry; never persisted.
- Read state: when visible room gains new messages from others, call `MarkRead(up_to_seq=last_seq_applied)` debounced 300ms on focus/visibility; update local read_seq immediately (monotonic max); apply `user.{id}` read.updated events from other devices.
- Catch-up triggers: (a) realtime subscription ack received, (b) WS reconnected, (c) app foregrounded/visibility visible, (d) seq gap detected while applying, (e) periodic 60s for visible room (cheap safety net), (f) after own send ack if room_seq differs. Catch-up: `GetHistory(after_seq=last_seq_applied, limit=200)` loop until `has_more=false` but cap e.g. 5 pages then continue on scroll/core request; if excessive, show "sync older" affordance.
- History pagination upward for scroll: `GetHistory(before_seq=oldest_loaded_seq, limit=50)`.
- Offline: allow reading cached rooms/messages; sending queues up to configurable limit? v1: disable send when offline (show retry) or queue pending sends limited to e.g. 10 and send on reconnect (idempotent). Choose queued with limit for better UX; document.
- Logout: clear local DB/cache + token; cancel subscriptions; reconnect not attempted.

### 1.2 Auth token storage per platform

- **Qwik web:** token in memory; persisted in IndexedDB (or localStorage) scoped to origin for reload survival; strict CSP (no inline scripts except Qwik needs hashes? configure CSP with hashes and `connect-src` limited to API/WSS origins); refresh token rotation reduces reuse window; XSS is the residual risk — mitigate with CSP, no third-party scripts in app, SRI if any, and short session rotation. Never put token in URL. (Cookie-based HttpOnly option exists for pure-web later; not used now for parity with native clients.)
- **Rune desktop:** OS secret store (keyring crate: macOS Keychain / Windows Credential Manager / Secret Service on Linux); fallback encrypted file only if keyring unavailable (flagged).
- **Swift mobile:** Keychain (via SkipKeychain or platform bridge); shared between app restarts, not synced to iCloud unless chosen. Skip Lite Android: bridged EncryptedSharedPreferences/Keystore implementation.

### 1.3 Uploads

- CreateUpload → PUT to presigned URL (short-lived) → CompleteUpload → SendMessage with attachment ids.
- Client-side validations: size ≤ 25 MiB, MIME allowlist mirrors server; image compression optional before upload; progress UI.
- Download: URLs from Attachment; CDN cache; local disk cache with size cap; thumbnail endpoint can be added server-side (out of scope v1; render original with client-side downscale).

### 1.4 Push (post-v1 milestone)

- RegisterPushToken after login/permission granted; server sends push via provider when user has no active realtime presence for a room's event (presence check via Centrifugo API or last-seen heuristic); payload = generic notification + room/message ids (no message content on lockscreen by default; configurable/private).
- iOS APNs; Android FCM; desktop notifications (Rune: OS notification API — verify availability; fallback in-app). Web push skipped v1.

## 2. Platform specifics

### 2.1 Web — Qwik

- Qwik City: SSR landing/auth pages; `/app/*` workspace rendered client-side (SPA-like with Qwik lazy handlers). Do not SSR chat data/token into HTML.
- Dependencies: `connect-web` for RPC via fetch (HTTP/2 or HTTP/3 negotiated by browser); `centrifuge-js` loaded client-side; IndexedDB wrapper (`idb`); protobuf generated TS types from shared proto (`buf generate` with connect-es / protobuf-es).
- Realtime: `centrifuge-js` with token in connect `data`; subscribe handled server-side; listen publication events with protobuf binary decoding (`protobuf-es`); reconnect automatically by SDK, plus sync engine catch-up.
- State: one external store per app (signals or Qwik store) holding RoomStates; message list UI virtualized (windowing) to keep DOM small; fine-grained updates per room/item; composer local state isolated to avoid whole-thread updates.
- Token: IndexedDB + memory; refresh before expiry (parse expires_at returned; schedule timer) and on `unauthenticated` once.
- PWA: optional later (manifest/service worker for static assets only; no offline-first requirement v1).
- Design lab route `/design` renders every component/state from tokens (executable spec).
- XSS notes: render text as plain text (no HTML/Markdown v1 unless sanitizer via DOMPurify-like whitelist); URL linkify with scheme allowlist; avatar/images from allowed origins only; CSP strict.

### 2.2 Desktop — Rune (Rust)

- Rune app: window, chat screen, room list, composer, drag-and-drop files onto composer; native menus/tray/shortcuts/updater are NOT free in Rune — treat as work items; spike verifies what exists. If Rune lacks a required shell capability, implement minimal Rust (e.g., notify-rust for notifications, single-instance, self-updater) or fall back to Tauri decision recorded as risk R2.
- RPC: `tonic` gRPC client with generated Rust code (prost/tonic-build from shared proto). One channel per app process; keepalive; deadline per call.
- Realtime: `centrifuge-rust` (official; JSON or Protobuf; choose protobuf) with token in connect data; async runtime (likely tokio/smol per Rune's ecosystem — verify in spike).
- Local cache: SQLite (rusqlite) in app data dir; same logical schema as web (rooms, messages, last_seq, pending sends, drafts, sessions metadata).
- Tokens: OS keychain via `keyring` crate.
- File uploads: HTTP client (reqwest/curl via Rust) PUT to presigned URL, progress on UI thread via channel; DnD paths from Rune drop events.
- Build/packaging: cargo release; sign/notarize macOS, MSI/NSIS Windows, AppImage/deb Linux; document per OS.
- Spike checklist before committing (timebox 1 week): IME/emoji/selection in composer on Linux + Windows/macOS; 10k-message virtualized scroll; DnD file drop + row reorder; HTTP/2 tonic + centrifuge-rust connectivity; websocket TLS; accessibility basics; binary size/RAM vs Tauri baseline; Rune pinned revision.

### 2.3 Mobile — Swift/SwiftUI via Skip Lite

- One SwiftUI codebase; Skip transpiles app + UI modules into Kotlin/Jetpack Compose for Android (native UI output, no Swift runtime); iOS = native SwiftUI.
- RPC: shared generated Swift protobuf types + gRPC client (`grpc-swift` 2) or `connect-swift` (Connect protocol over HTTP/2 fetch/NSURLSession? verify in spike); one HTTP/2 connection; token in metadata.
- Realtime: `centrifuge-swift` for iOS. On Android (transpiled), realtime client needs Skip compatibility: `centrifuge-swift` depends on Foundation/URLSession WebSocket + SwiftNIO? Verify availability under SkipFoundation; fallback: bridge to official Java/Kotlin Centrifugo client (`centrifuge-java`) via Skip bridging or implement minimal Centrifugo client in Skip-compatible Swift using WebSocket APIs available in SkipFoundation/SkipWebSocket; last resort generated Kotlin wrapper for Android only. Spike item S1.
- Local cache: SQLite via SkipSQLite or SQLDelight; same logical schema; `last_seq` per room; pending sends.
- Tokens: Keychain via SkipKeychain (Android bridged to Keystore-encrypted storage).
- Push: APNs on iOS; FCM on Android via Skip-compatible module/bridge (spike item S2). Background: disconnect realtime when backgrounded; reconnect + catch-up on foreground; push notifications for offline messages (server-side).
- Lifecycle: foreground/background observers via SkipLifecycle/platform APIs; network reachability monitor to trigger reconnect.
- Skip constraints: check each SwiftUI feature used (List/ScrollViewReader/TextField/multiline, sheets, navigation stack, gestures, keyboard avoidance, safe areas, dynamic type, accessibility labels) against SkipUI support before UI freeze; missing features → simple custom views or bridged Compose on Android (minimal, documented). Keep UI intentionally standard; avoid exotic SwiftUI APIs.
- Size: measure Skip Lite release AAB per ABI; target low tens of MB download; R8/resource shrink on; avoid unused SDKs.
- Design conformance: SwiftUI theme built from generated tokens (Color/Dimension/Typography structs); snapshot tests with swift-snapshot-testing on iOS; Compose snapshot tests (Paparazzi/Roborazzi) on generated Android if feasible; visual QA on device.

## 3. Design system (single source of truth)

### 3.1 Tokens — DTCG 2025.10
- Repo: `design/tokens.json` in Design Tokens Format Module 2025.10 (`$value`, `$type`, groups, aliases). Semantic tokens only consumed by apps; primitives private.
- Token groups: `color` (surfaces, text, border, status, bubble mine/other, brand), `typography` (font families, size, line height, weight, letter spacing; composite typography tokens), `dimension` (spacing scale, radius, border widths, fixed sizes: header 56, avatar 40/32/24, touch target 48, icon 24/20), `motion` (duration/easing), `elevation/shadow`.
- Build: DTCG-aware generator (`Terrazzo` or Style Dictionary configured for DTCG) → `tokens.css` (CSS custom properties) for Qwik, `Tokens.swift` (enum/struct constants) for Swift, `tokens.rs` for Rune, plus optional Compose theme if needed by Skip-generated Android UI (SkipUI maps SwiftUI colors/fonts; ensure values come from tokens).
- CI check: generated files are committed/verified up to date; no raw hex colors or literal dp/pt/sp in UI source outside token/wrapper layer (grep/lint gate).

### 3.2 Layout specs — Penpot
- Penpot file: 3 key screens (login, room list, chat) at breakpoints compact 390×844 (safe areas top 47/bottom 34), tablet 768×1024, desktop 1440×900 (min 1024); components sheet (≤15 components for v1: Button, IconButton, TextField, Avatar, ListRow, MessageBubble, Badge, Header, Sheet, Dialog, Toast, EmptyState, Spinner, TypingIndicator, AttachmentTile).
- Layouts authored with Penpot Flex/Grid (CSS flex/grid semantics), exact padding/gap/size; Inspect panel = measurement source. No parallel YAML spec invented.
- Component contract per component: anatomy, variants, states (default/pressed/disabled/loading/focus/selected), fixed sizes/min-max, safe-area/inset behavior, accessibility label/role notes, content rules (timestamps, truncation).
- Platform divergence explicitly allowed only for system chrome (iOS navigation/safe areas/gestures vs Android back/material vs desktop window/keyboard): content regions use shared tokens and spec; document per-platform overrides in component file.

### 3.3 Verification
- Executable spec: Qwik `/design` page renders all tokens/components/states; used in reviews and as reference.
- Per-platform snapshot tests (iOS snapshot testing; Compose screenshot tests; Rune screenshot tests if available, else golden PNG capture; Playwright/DOM snapshots for web) on component sheet + key screens at reference viewport.
- Bounds tests for key layout regions: assert composer pinned above safe area, header height, bubble max width, touch targets ≥48; tolerance ±1 logical unit.
- Golden-flow screenshots (login → room list → chat → composer) reviewed on device per release; contrast checks (WCAG AA), dynamic type/font scale, VoiceOver/TalkBack semantics.
- Definition of done for UI PR: tokens only, all states covered, snapshots added/updated, a11y labels checked, bounds/snapshot tests pass on targeted platforms.
