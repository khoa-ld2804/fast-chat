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

### 1.5 Forum channels — nested replies

`FORUM` rooms (`RoomKind.FORUM = 3`; web `ChatRoomKind` adds `"forum"`) replace the flat message list with a post feed and nested comment trees. Message RPCs reject forum rooms (`failed_precondition/room_kind_mismatch`); forum RPCs reject non-forum rooms with the same reason.

- **Feed and posts.** Top-level items are posts (`title`, `body`, author, time, optional `tags`, `score`, `comment_count`, `pinned`); deleted posts are tombstones (`deleted_at` set, title/body cleared) that keep their comment tree. Sort `Top` (score desc, newest first tiebreak) or `New` (newest first); sort switch refetches from `ListForumPosts` (opaque cursor, page ≤ 50). Pinned posts show a pinned badge (pin mutation is outside the v1 RPC surface; field reserved). "New post" composer sits above the feed.
- **Nested comments.** Replies form a tree up to server max depth 8; roots and direct replies page via `ListForumComments` (ascending `room_seq`, oldest-first, page ≤ 100). Reply composer sits inline under the focused comment. Deleted comments are tombstones that keep children in place. `reply_count` = direct non-deleted children; `comment_count` = non-deleted comments in the post. Any branch collapses/expands while keeping descendant count visible ("N replies hidden") derived from the loaded normalized tree.
- **Votes.** One vote per user per post/comment: `UP`, `DOWN`, or `NONE` (row absent); clicking the active vote sends `NONE` (toggle off); `score = upvotes - downvotes`. `SetForumVote` is declarative (desired final value), so retries are safe; setting the current value is a server no-op. Optimistic votes update `my_vote` + counts locally and reconcile with `ForumVoteResult` and `FORUM_VOTE_UPDATED`; failure rolls back and shows a toast.
- **Visual depth cap.** Indentation stops at 4 levels: depth 1–4 indents normally; depth > 4 renders flattened at depth 4 with a "continue thread" affordance opening that deep branch in context. Full-width compact layout (no centered max-width tuck); sidebar/header/details show a forum icon/badge; forum rooms have no chat Thread panel button.
- **Accessibility and motion.** Semantic nested lists (`<ul>/<li>` on web, platform list semantics on native), `aria-expanded` on collapse toggles, `aria-pressed` on vote buttons, keyboard reachable reply/collapse/vote controls; short fade only (≤200 ms token durations, disabled under `prefers-reduced-motion`).
- **State shape.** Per forum room:

```
ForumState {
  sort: 'top' | 'new'
  postsById: Map<postId, ForumPost>
  postOrder: postId[]                    // loaded page(s) in active sort
  feedCursor?: string
  commentsByPost: Map<postId, {
    byId: Map<commentId, ForumComment>
    rootIds: commentId[]                 // ascending room_seq
    childrenByParentId: Map<commentId | '', commentId[]>
    nextCursorByParent?: Map<commentId | '', string>
  }>
  collapsedIds: Set<commentId>           // expanded unless collapsed
  myVotes: Map<string, 'up' | 'down' | 'none'>  // key "post:<id>" | "comment:<id>"
  pendingPosts: PendingForumWrite[]      // keyed by client_post_id
  pendingComments: PendingForumWrite[]   // keyed by client_comment_id
  pendingVotes: Map<string, {value, previous}>  // rollback snapshot per target key
}
```

- Server events apply only via the §1.1 `room_seq` rule (exact next seq; buffer/gap refresh; ignore stale/duplicate); vote/count fields in events are absolute and idempotent. `my_vote` in broadcast events is `NONE` (not viewer-specific); overlay local `myVotes`. On gap/catch-up in a forum room, refetch visible post pages + loaded comment pages (`ListForumPosts`/`ListForumComments`) and replay buffered events; `GetHistory` is not used for forum rooms.
- **Cache.** IndexedDB/SQLite stores forum posts by room/sort, normalized comments by post, own votes, and pending forum writes keyed by client id; tombstones stay with children; oldest comment trees evicted under cache budget. Pending writes reconcile by client id against RPC ack/event and roll back on terminal error.
- **Preview status.** `/design/` currently ships the "Forum" specimen section (post card variants, comment depth levels 1–4 + continued-thread row, vote states, collapsed branch, tombstones, New post + inline reply composers, empty/loading/error states). Live `/` workspace forum rendering and a `/templates/` frame remain target implementation; the preview app stays network-free.

### 1.6 Message display layouts

`messageLayout: "bubbles" | "stream" | "teams"` is a persisted client presentation preference (not a room kind). `Stream` stays a flat single column; `Bubbles` and `Teams` share bubble styles (`Solid` / `Outline` / `Transparent` / `None`).

- **Teams layout.** Users carry a `team` label (`User.team`, `string team = 6`; display metadata synced from identity/workspace directory; no new RPCs). Preview roster: Design = Alex (current user), Maya, Sofia, Inés; Engineering = Jonas, Theo, Daniel, Marcus, Kenji; Product = Priya; Quality = Lena.
- **Alignment.** Messages from the current user's team render on the RIGHT with the same bubble styles as Bubbles; other teams render LEFT as other bubbles. Self messages hide the entire meta row (no author name/YOU/time/edited/sending — right alignment + color signal self). Same-team teammates keep author name + time meta (no YOU chip).
- **Ordering.** Chronological DOM/reading order is unchanged (alignment is visual only). Grouping, virtualization, reply/thread alignment, and reactions follow the message side.
- **Fallback.** If a team label is absent or unknown, only messages from self render right (all others left). `Stream` remains flat single column.
- **Settings.** Settings → Messages shows 3 layout cards (Bubbles / Stream / Teams); Teams layout also shows the bubble-style selector.
- **Preview status.** `/design/` ships the "Teams" specimen (own-team right / other-team left, self vs teammate meta, all bubble styles, layout picker, fallback). The live `/` workspace currently persists Bubbles / Stream only; the 3-card Teams option in Settings remains target implementation.

### 1.7 Markdown rendering & shared editor (messages, forum, documents)

- **Format = Markdown subset (CommonMark + GFM essentials), never MDX.** User content is data, not executable JSX/JS: no `import`/`export`, no components, no expressions, no raw HTML. MDX is build-time and executable — explicitly out of scope for messages, forum posts/comments, and document pages.
- **Renderer.** Parse with a lightweight markdown parser configured `html: false`, `linkify: true`, `breaks: true` (e.g. `markdown-it` or equivalent small tokenizer) → render the token stream directly to platform VNodes/native spans. Never use `innerHTML` / `dangerouslySetInnerHTML` / `eval`; escape all text by construction. Same token model rendered by Qwik, Rune and Swift.
- **Supported syntax v1.** Inline: bold, italic, strikethrough, inline code, links, autolinks, line breaks, `@mention`, `#channel`, `:emoji:` shortcodes. Blocks: paragraphs, fenced code blocks (language label + copy action), blockquotes, ordered/unordered lists (one nesting level), headings mapped to compact in-chat styles, thematic break; tables deferred. Existing plain-text formatting (inline code, mentions, channels, URLs) remains a subset and must keep working.
- **Link safety.** Markdown links and bare URLs obey the link safety policy in §2.1: only `https://` gets accent styling; `http://` is visibly marked unsafe (warning icon + “Not secure”, warning/danger color, click-through warning, `rel="noopener noreferrer nofollow"`); `javascript:`, `data:`, `vbscript:`, `file:` and embedded-credential URLs are rejected/never linkified.
- **Shared Markdown editor UX (“advanced editor”, lightweight).** One shared Markdown editor component is used by the message composer, forum post/comment composers, and Document pages. Plain `<textarea>` as source of truth — not `contenteditable`, no ProseMirror/Lexical/TipTap. Compact toolbar: Bold, Italic, Inline code, Code block, Link, Quote, Bullet/Numbered list; toolbar acts on selection/wraps markup and restores focus. Shortcuts: `Ctrl/⌘+B` bold, `I` italic, `E` inline code, `K` link, `Shift+Enter` newline; send keys follow the `sendMode` preference (default Enter sends; editor mode Enter newlines + Ctrl/⌘+Enter sends; Document pages add `Ctrl/⌘+S` save). `Write | Preview` tabs toggle between raw markdown and the shared renderer; preview updates on tab open (not per keystroke). Drafts auto-save per room locally (same draft key as plain text) and send the markdown source as `text`. Empty/whitespace-only (after trim) cannot send; existing per-message length limit applies to source length.
- **Accessibility & responsiveness.** Toolbar buttons have `aria-label`/`aria-pressed`, shortcuts documented in titles; preview output keeps semantic lists/quotes/code and link labels; toolbar collapses to icon row (or overflow menu) on 360–390px without horizontal overflow; all controls ≥36–40px on touch.
- **Design artifacts.** Penpot ships `Doc / Toolbar`, `Markdown / Block set`, and `Doc / Editor toolbar button` component families (all variants × 8 themes) plus Document page screen pages (§3.2). A dedicated `/design` “Markdown editor” specimen and “Documents” specimen (§1.8), and a combined Penpot `Composer / Markdown editor` page, remain target design artifacts.

### 1.8 Document pages (doc rooms)

`DOCUMENT` rooms (`RoomKind.ROOM_KIND_DOCUMENT = 4`; web `ChatRoomKind` adds `"doc"`) hold ONE editable long-form Markdown document (Slack-canvas / lightweight Notion page), not a message stream: no chat message list, no chat composer, no Thread panel button, no forum feed. Message and forum RPCs reject doc rooms and document RPCs reject non-document rooms with `failed_precondition/room_kind_mismatch`.

- **Chrome.** Sidebar/header show a document icon (file-text) + `DOC` badge. Header shows the document title, an `Edit` button, and `Edited by <name> · <time>` status (`updated_by`/`updated_at`).
- **Read mode.** Renders `body_markdown` through the shared safe Markdown pipeline (§1.7: CommonMark/GFM subset, parser `html: false`, tokens → native VNodes, no `innerHTML`; raw HTML/MDX/JSX never rendered; `https://` normal, `http://` visibly marked unsafe, other schemes rejected). Empty document shows a friendly empty state with a `Write document` CTA that opens edit mode.
- **Edit mode.** Reuses the SAME shared Markdown editor component as message/forum composers (§1.7): plain `<textarea>` source of truth, toolbar (Bold, Italic, Inline code, Code block, Link, Quote, List), shortcuts `Ctrl/⌘+B/I/E/K`, `Write | Preview` tabs, plus a title field (`≤160` code points) and `Save` / `Cancel` buttons; `Ctrl/⌘+S` saves. No contenteditable/ProseMirror/Lexical/TipTap. Show an unsaved-changes indicator and guard (`beforeunload` / confirm dialog) when switching rooms or navigating away with unsaved edits; local drafts are kept per document room. Edit tab preview renders through §1.7 without mutating the source.
- **Save & concurrency.** Save is explicit (`Save` button or `Ctrl/⌘+S`), optimistic UI with `pending | saved | error` states, never fake success. Client sends `UpdateDocument{room_id, base_revision, title, body_markdown}` where `base_revision` is the loaded document's monotonic `revision` (int64 starting at 1, server increments on every save). Stale base returns `failed_precondition/conflict` (`ErrorInfo.current_revision` = latest), keeps the user's draft, and offers `Reload latest` (discarding local draft requires confirmation); other validation errors keep the draft with inline field error. A retry of the same already-applied save is idempotent (returns current document).
- **State shape.** Per doc room:

```
DocState {
  roomId: string
  title: string
  bodyMarkdown: string
  revision: number
  updatedBy: string
  updatedAt: string
  mode: 'read' | 'edit' | 'preview'
  dirty: boolean
  saving: boolean
  error: {code, reason, currentRevision?} | null
}
```

- **Cache & realtime.** Normalize `DocState` per room and cache locally with `revision` (IndexedDB/SQLite). `DOCUMENT_UPDATED` events carry the full `Document` snapshot and are applied in `room_seq` order (idempotent; stale/duplicate ignored; gap/reconnect catch-up via `GetDocument`). If local state is clean, update read view in place; if a local draft is dirty, keep the draft and mark "updated remotely" with a reload affordance. No per-keystroke collaboration/CRDT in v1.
- **Permissions.** Room members can read (`GetDocument`); members with edit role/write permission can update (owner/admin/member per existing room policy; if a read-only viewer role is present it is read-only → `permission_denied/not_allowed`). Non-members get `not_found/room_not_found`. No anonymous edits; all writes require a valid session.
- **Accessibility & mobile.** Document preview keeps semantic headings/lists/quotes/code and link labels; editor toolbar/buttons have `aria-label`/`aria-pressed`, shortcuts documented in titles, visible focus rings, and live-region announcements for pending/saved/error/conflict; touch targets ≥44pt/48dp. Narrow/mobile layout (390px) stacks header title/Edit + status, keeps title field and sticky `Save`/`Cancel`, no horizontal overflow; toolbar collapses to icon row/overflow menu.
- **Preview status.** Penpot ships the `Document page` (desktop read + edit, 16 frames) and `Document mobile` (390×844 read + edit) pages across all 8 themes (§3.2). Live `/` workspace Document rendering and the `/design` “Documents” + “Markdown editor” specimens remain target implementation; the preview app stays network-free.

## 2. Platform specifics

### 2.1 Web — Qwik

- Qwik City: SSR landing/auth pages; `/app/*` workspace rendered client-side (SPA-like with Qwik lazy handlers). Do not SSR chat data/token into HTML.
- Dependencies: `connect-web` for RPC via fetch (HTTP/2 or HTTP/3 negotiated by browser); `centrifuge-js` loaded client-side; IndexedDB wrapper (`idb`); protobuf generated TS types from shared proto (`buf generate` with connect-es / protobuf-es).
- Realtime: `centrifuge-js` with token in connect `data`; subscribe handled server-side; listen publication events with protobuf binary decoding (`protobuf-es`); reconnect automatically by SDK, plus sync engine catch-up.
- State: one external store per app (signals or Qwik store) holding RoomStates; message list UI virtualized (windowing) to keep DOM small; fine-grained updates per room/item; composer local state isolated to avoid whole-thread updates.
- Token: IndexedDB + memory; refresh before expiry (parse expires_at returned; schedule timer) and on `unauthenticated` once.
- PWA: optional later (manifest/service worker for static assets only; no offline-first requirement v1).
- Design lab route `/design` renders the live token/component sheet (executable spec) across chapters 01–09: Foundations, Controls, Inputs, Data display, Messaging, Forum, Teams, Cursor states, Overlays. Shipped specimens include "Forum" (§1.5: post cards, nested comment depths 1–4 + continued-thread row, votes, collapsed branch, tombstones, composers), "Teams" (§1.6: own-team right/other-team left rows, self vs teammate meta, all bubble styles, fallback), and "Cursor states" (rest/hover/pressed/text/disabled across 5 shapes × 8 themes). The "Markdown editor" and "Documents" specimens (§1.7, §1.8) remain target design work, not yet shipped in `/design`.
- XSS notes: render message, forum, and document text through the §1.7 Markdown pipeline (parser `html: false`, token stream → VNodes, no `innerHTML`; raw HTML/MDX/JSX never rendered); avatar/images from allowed origins only; CSP strict.
- Link safety policy: only `https://` URLs are linkified with normal accent styling. `http://` URLs are marked **unsafe** wherever rendered (messages, forum posts/comments, document pages, Markdown links, previews): visible warning icon + "Not secure" badge/label, warning/danger color instead of accent, scheme kept visible in the label, `target="_blank"` with `rel="noopener noreferrer nofollow"`, and a click-through warning (or at minimum a non-accent warning shell) before navigation. Never render `http://` as a trusted/accent link. Reject and never linkify other schemes (`javascript:`, `data:`, `vbscript:`, `file:`, `mailto:` unless explicitly supported) and URLs containing embedded credentials (`https://user:pass@host`). Markdown links follow the exact same policy; raw HTML/MDX/JSX is never rendered in user content.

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
- Penpot file (`design/penpot/chat-design-system.penpot`, generated by `design/penpot/build_penpot.py`): **52 pages / 560 components**, every page background `#E8EAED`, all variants × all 8 themes (Discord / Slack / Linear / Mono × light / dark). Current pages: `01 · Foundations`, `02 · Design Lab` + `02.1`–`02.6` lab sheets, `03 · Workspace`, `03.1 · Forum channel` (8 desktop 1440×900), `03.2 · Forum mobile` (8 × 390×844), `03.3 · Teams layout` (8 desktop 1440×900 compact: own-team right, other-team left, self drops meta, teammate name+time), `03.4 · Document page` (16 × 1440×900: 8 read + 8 edit; Mono Light edit shows Preview active), `03.5 · Document mobile` (8 × 390×844), `Cursor states — 5 states × 5 shapes × 8 themes` (8 boards × 5×5 cells: rest / pointing-finger hover / pressed finger / I-beam text / disabled slashed arrow across Folded V, Origami, Pebble, Crystal, Ink chevron), `04 · Components` with base families plus `Forum / Vote rail`, `Forum / Post card`, `Forum / Comment`, `Doc / Toolbar`, `Markdown / Block set`, and `Doc / Editor toolbar button` (all variants × 8 themes). Spec items still to add to Penpot: Settings `Message layout` option component, a combined `Composer / Markdown editor` page, Teams mobile smoke frame, and Document pending/saved/error/conflict/remote-updated states.
- Layouts authored with Penpot Flex/Grid (CSS flex/grid semantics), exact padding/gap/size; Inspect panel = measurement source. No parallel YAML spec invented.
- Component contract per component: anatomy, variants, states (default/pressed/disabled/loading/focus/selected), fixed sizes/min-max, safe-area/inset behavior, accessibility label/role notes, content rules (timestamps, truncation).
- Platform divergence explicitly allowed only for system chrome (iOS navigation/safe areas/gestures vs Android back/material vs desktop window/keyboard): content regions use shared tokens and spec; document per-platform overrides in component file.

### 3.3 Verification
- Executable spec: Qwik `/design` page renders all tokens/components/states; used in reviews and as reference.
- Per-platform snapshot tests (iOS snapshot testing; Compose screenshot tests; Rune screenshot tests if available, else golden PNG capture; Playwright/DOM snapshots for web) on component sheet + key screens at reference viewport.
- Bounds tests for key layout regions: assert composer pinned above safe area, header height, bubble max width, touch targets ≥48; tolerance ±1 logical unit.
- Golden-flow screenshots (login → room list → chat → composer) reviewed on device per release; contrast checks (WCAG AA), dynamic type/font scale, VoiceOver/TalkBack semantics.
- Definition of done for UI PR: tokens only, all states covered, snapshots added/updated, a11y labels checked, bounds/snapshot tests pass on targeted platforms.

### 3.4 Cursor event-state design (custom pointer)

Custom cursor must look clearly different per interaction state, not a subtle recolor. Design-first: Penpot Cursor Studio (5 states × 5 shapes × 8 themes) + `/design` Cursor states specimen ship before the live generator/runtime update.

- **State matrix.**
  - Rest: folded-V arrow (ink/ivory body + accent facet).
  - Hover / clickable controls: custom pointing finger/hand glyph (accent-solid body + ink facet + lifted shadow; clearly different shape from rest, not a recolor).
  - Pressed (`:active`): pressed finger/hand (deeper accent, compressed shadow, same hotspot).
  - Text inputs: bold I-beam accent core.
  - Disabled / `aria-disabled`: muted/slashed folded-V arrow (custom; replacing native not-allowed preferred).
  - Optional: grab/grabbing for draggable surfaces.
- **Event mapping.** Body → rest; `button`, `a`, `summary`, `role=button`, `role=option`, `role=tab`, `role=menuitem`, `role=switch`, scrollbar track/thumb → hover finger; `:active` → pressed; `input`, `textarea`, `contenteditable` → text; disabled (`disabled` / `aria-disabled="true"`) → disabled.
- **Sizing and hotspots.** Hotspot fixed per size. Arrow canvas 28/32/36px; hover finger needs larger canvas 32/36/40px (glyph ~28/31/34px). Pointing-finger hotspot at index fingertip ≈ (5,3) at 32px, scaled proportionally. Contrast ≥ 3:1 vs `surface-0` across all 8 themes.
- **Motion.** Fast-flick growth stays existing: 5 stepped frames, 24ms up / 34ms down, size caps, motion toggle default on; OS reduced-motion must not silently disable it.

## 4. Preview app (`clients/web`) — implemented

Qwik 2.0.0-rc.6 + Qwik Router SSR + Tailwind CSS 4.3.5. Dev server `0.0.0.0:5173` (Tailscale `http://fedora-plasma.tail4c4b2f.ts.net:5173/`). All routes SSR-safe, network-free, deterministic mock data; tokens only (no raw colors).

- **Routes.** `/` live PC-first workspace (rail 52 / sidebar 260 / header 50 / panel 340 compact defaults; full-width messages and composer; 30px avatars; Bubbles + Stream layouts, 4 bubble styles; own messages right with hidden meta row in Bubbles; thread panel, channel details panel, command search `Ctrl/⌘+K`, voice stage, empty state, settings dialog + gear popover). `/design/` design lab chapters 01–09: Foundations, Buttons & controls, Inputs, Data display, Messaging, Forum, Teams, Cursor states, Overlays & feedback + live palette switcher. `/templates/` six framed workspace templates (chat, threads, search, voice, empty, settings). `/cursors/` Cursor Studio (5 shapes, 4 live states, 3 sizes, theme/custom colors, motion toggle, live preview + SVG copy/export).
- **Themes & type.** 8 high-contrast themes: Discord, Slack (authentic colors), Linear, Mono × light/dark; mode Light / Dark / System; View Transitions cross-fade 180ms (instant under reduced motion). Fonts self-hosted OFL: Bricolage Grotesque (display), Geist (UI), Geist Mono (data).
- **Design preferences.** Persisted in `localStorage` (`chat.design`) and synced across tabs: radius (sharp/soft/round), density (compact/comfortable/roomy), message layout (bubbles/stream; Teams is spec-only in the design lab), bubble style (solid/outline/transparent/none), language (en/vi/ja/es/fr/zh), send mode (enter/editor), reduce motion, show timestamps. Theme palette stored separately; cursor settings stored in `chat.cursor.v2`.
- **Motion & chrome.** Short lightweight fade tokens (`ui-page-in`, `ui-fade-in`, `ui-pop-in`, `ui-toast-in`), `ui-overlay` on panels/dialogs/drawers, dialogs/menus pop-in, toasts slide-in; reduced-motion respected. Custom scrollbars hidden until container hover, stable over scrollbars (pointer does not revert). Cursor motion 5-frame fast-flick growth (24ms up / 34ms down) independent of OS reduced-motion; custom cursor generator remains current 4-state design until §3.4 runtime update.
- **Verification.** `pnpm typecheck`; `pnpm build` (types + client + lint; 0 errors, 18 pre-existing warnings); Playwright checks at 1440/1024/768/390/360: no horizontal page overflow, `q:template` count 0, sections/themes render, panel/dialog/toast/emoji animations run, View Transition callback applies new theme state.
