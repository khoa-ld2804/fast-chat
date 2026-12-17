# 05 — Delivery Plan, Verification, Risks

## 1. Milestones (each with exit criteria)

### M0 — Contract & skeleton
- `proto/` finalized for v1: `chat.proto`, `events.proto`, internal `log.proto`, `buf.yaml`/`buf.gen.yaml`; lint + breaking-change check in CI.
- Go module builds `cmd/core` with Connect handler, health endpoints, config loader; Docker Compose: Postgres, Centrifugo 6.10.x, MinIO, reverse proxy.
- Exit: `buf lint` clean; core starts, `/healthz` 200; generated clients compile in TS and Swift/Rust (smoke type only).

### M1 — Auth handshake + sessions
- `/auth/oauth/exchange` (real OIDC provider + dev login gated by env), session store with opaque tokens, RefreshSession/Logout/LogoutAll/GetMe over Connect.
- Centrifugo connect/refresh gRPC proxy implemented and tested: WS connects with opaque token in connect data; invalid/expired token rejected; subscriptions delivered from ConnectResponse.
- Exit: e2e test: login → token → gRPC GetMe; WS connect succeeds; revoked token fails reconnect; token hash never logged.

### M2 — Go core writes + durable log
- Metadata store adapter (Postgres), room/membership/read-state operations; shard writers + WAL group commit + hot cache + MessageService (Send/Edit/Delete/GetHistory), idempotency, attachments presign flow (MinIO).
- RealtimePublisher publishes after commit; GetHistory serves from hot cache + segments; crash/recovery tests.
- Exit: durable write benchmark meets targets on reference hardware; kill -9 test: acked messages present after restart, unacked absent; duplicate SendMessage returns same message; concurrent same-room writers produce contiguous room_seq.

### M3 — Realtime fan-out + recovery
- Room channel events for created/updated/deleted; typing channel; user channel for read sync/membership/session events; catch-up algorithm verified against forced gaps (drop publishes, restart Centrifugo, offline client).
- Exit: 2+ simulated clients converge on identical room state under: dropped WS events, Centrifugo restart, core restart, client background/foreground, out-of-order duplicates; no duplicate/lost committed message in final state.

### M4 — Qwik web client (thin slice)
- Login page + workspace: room list, chat screen, composer, attachments upload, optimistic send/reconcile, typing, read state, reconnect/catch-up, design lab `/design`. Forum channel (`kind: forum`): post feed with Top/New sort + pagination, New post composer, post detail with nested comment tree (server depth ≤ 8, visual indent cap 4 + "continue thread"), collapse/expand with descendant count, votes (UP/DOWN/NONE toggle, optimistic + rollback), tombstones, inline reply composer, forum icon/badge (no Thread panel button), `Forum` specimen in `/design`. Teams message display layout: persisted `messageLayout` (`bubbles`/`stream`/`teams`), Settings → Messages 3 layout cards, Teams split (own team right with bubble styles, other teams left, self hides meta row, same-team teammates keep name + time meta without YOU chip, chronological DOM order unchanged, fallback only self right), `Teams` specimen in `/design`. Document page (`kind: doc`): one editable Markdown document (no message list/composer/Thread panel/forum feed), file-text icon + DOC badge, header title + Edit + "Edited by …" status, read mode through §1.7 safe pipeline (empty state + `Write document` CTA), edit mode reusing the shared Markdown editor (title field, toolbar, Write|Preview, Ctrl/⌘+B/I/E/K/S, Save/Cancel), unsaved-changes guard + per-document local draft, optimistic pending/saved/error states, revision conflict detection with reload-latest affordance, `http://` marked unsafe, `Documents` + shared `Markdown editor` specimens in `/design`.
- Exit: two browser sessions exchange messages live; forum flows (create post/reply/vote/delete, sort, collapse, reconnect catch-up, optimistic rollback on injected failures) pass against the shared contract; document flows (read render, edit/save/preview, shortcut, conflict reload keeping draft, title/body limits, `http://` unsafe link, dirty remote-update notice, no message events in doc rooms) pass against the shared contract; Teams layout split/fallback verified (own-team right, other-team left, meta rules, DOM order, bubble styles, persisted preference) against the shared contract; offline/reconnect converges; `/design` renders token/component sheet + Forum + Teams + Documents + Markdown editor specimens; snapshot tests; token stored per doc; CSP set.

### M5 — Swift mobile (Skip Lite)
- Spike first (see §3 S1/S2) before UI build. Then: auth via system browser + deep link, room list, chat, composer, attachments, push registration (basic), background/foreground reconnect + catch-up.
- Exit: same feature slice as M4 on iOS simulator + Android emulator/device; Skip Lite release AAB size measured; snapshot tests iOS; visual QA; realtime under Skip proven.

### M6 — Rune desktop
- Spike first (see §3 R2). Then: same feature slice; DnD attachments, native menus/tray minimal, OS keychain, self-update plan; packaging/signing per OS documented.
- Exit: spike criteria passed; release artifacts for target OS; feature parity slice; DnD and keyboard shortcuts tested.

### M7 — Push + polish (post parity)
- APNs/FCM server sender + token registry; background push behavior; moderation hooks, rate limit tuning, retention/cold offload, account deletion.

## 2. Verification plan

See `docs/09-testing-strategy.md` for the concrete test pyramid, fakes policy, e2e harness and required test list (fakes for unit tests; real Postgres/WAL/MinIO for integration + black-box e2e — not mock DB e2e).

### 2.1 Unit / contract
- Proto lint + breaking check (buf). Generated code consistency across TS/Rust/Swift.
- Go/Zig unit tests for encoding, ordering, idempotency, session cache, validation.
- Fuzz protobuf decode boundaries and WAL frame parser (corrupt/truncated frames).

### 2.2 Integration / e2e
- Docker Compose stack test: real Postgres, Centrifugo, MinIO; test harness client exercising RPC + WS.
- Scenarios: happy flow; duplicate sends after timeout; gap injection (drop publish); Centrifugo restart (memory engine wipe) + catch-up; core restart mid-write; session revoke; expired token refresh; membership change subscription refresh; upload oversized/wrong type; Origin rejection on WS connect.
- Forum scenarios: nested comment tree to depth 8 (depth 9 → `max_depth_exceeded`), tombstone delete preserves children, vote toggle/score math + concurrent votes/latest seq wins, Top/New sort pagination, collapse/expand keeps descendant count, optimistic post/comment/vote rollback on RPC error, room_seq gap/reconnect full-page catch-up, 2,000-comment cap rejection, duplicate `client_post_id`/`client_comment_id` replay.
- Document scenarios: read/update round trip, stale `base_revision` → `failed_precondition/conflict` with `ErrorInfo.current_revision` and draft preserved, concurrent updates revision monotonic/latest wins, same-payload retry idempotent, title >160 code points and body >100,000 bytes → `invalid_argument` with limit, non-member `not_found`, read-only/viewer `permission_denied`, DOCUMENT_UPDATED room_seq ordering + idempotent duplicate/stale ignore, no `MESSAGE_*`/`FORUM_*` in doc rooms, reconnect catch-up via `GetDocument`, document RPCs reject non-DOCUMENT rooms (`room_kind_mismatch`), uploads bound to DOCUMENT room rejected.
- Failure injection: kill -9 core at random points, disk-full simulation, fsync error (stub), metadata DB down.

### 2.3 Benchmarks (reference hardware documented per run; same host as components)
- gRPC write: `ghz`/custom load generator — p50/p95/p99 of SendMessage at rates 1k/5k/10k msg/s across 1/100/10k rooms; measure fsync group commit latency distribution separately; measure fast vs durable mode.
- Fanout: publish → Centrifugo → N WS clients (N=1k, 10k) on loopback/LAN; report delivery p50/p99, CPU, memory per connection; verify room_seq gap rates at load.
- Recovery: startup replay time with snapshot cadence; WAL replay MB/s; snapshot write pause (should be background, minimal impact).
- Session lookup microbenchmark; history read p50/p99 hot vs cold.
- Client size checks: Skip Lite AAB per ABI; Qwik initial bundle; Rune release binary.
- Targets in `01-architecture.md §7`; fix or document misses before M3 exit.

### 2.4 Security review checklist (M4/M5 exit)
- Token handling/redaction; hash at rest; session expiry/rotation/grace; CORS/Origin; TLS; CSP; input validation; attachment MIME/size; rate limits; authz per room; no PII in logs.

## 3. Spike gates (timeboxed, before committing those clients)

### S1 — Skip Lite realtime + platform modules (mobile)
1. SwiftUI screen under Skip Lite on iOS sim + Android device.
2. Connect/gRPC from Skip-transpiled Swift (grpc-swift/connect-swift viability) and protobuf types.
3. Centrifugo WS from Android build: try `centrifuge-swift` under Skip; else bridge `centrifuge-java`; else minimal client via available WebSocket API. Connect proxy token data shape verified.
4. Keychain/secure storage; APNs/FCM registration path; background/foreground lifecycle hook.
5. Measure release AAB size, startup, scroll perf. 
- Pass: realtime + RPC + push registration work on Android without maintaining a hand-written Kotlin client. Fail: fallback to bridged Kotlin realtime module (documented) or revisit client choice.

### R2 — Rune desktop
1. Composer text input: IME, emoji, selection, clipboard, undo on Linux + Windows + macOS.
2. Virtualized 10k-message list scroll performance; image rendering.
3. File DnD from OS onto composer; reorder rows; verify Linux system DnD status (issue #171 known missing).
4. `tonic` + `centrifuge-rust` connections with WSS/TLS; protobuf decode.
5. OS notifications, keychain, single-instance, packaging/signing feasibility; binary size/RAM.
- Pass: all core chat interactions workable; shell features implementable with reasonable effort. Fail: desktop falls back to Tauri/Qwik (documented revision) or Rune used only as experimental branch.

### W0 — Qwik + connect-web + centrifuge-js
- Already low risk; validate protobuf binary decode of events from Centrifugo, connect-web over HTTP/2 proxy, token flow in browser; confirm Qwik 1.x vs 2.0 RC choice.

## 4. Risks

| # | Risk | Impact | Mitigation |
|---|---|---|---|
| R1 | Zig gRPC/Connect server stack maturity (HTTP/2, codegen) | Zig extreme slips | Start with trailers-only/plain HTTP/2 gRPC implementation or use C library/grpc-zig if viable; keep protocol conformance test suite shared between Go and Zig; Zig build optional behind same clients |
| R2 | Rune pre-release; missing IME/DnD Linux/notifications/tray/updater | Desktop app blocked | Timeboxed spike; fallback Tauri/Qwik; pin Rune rev |
| R3 | Skip Lite/SkipUI limits; realtime SDK on Android via Skip | Mobile parity blocked | Spike S1 before UI freeze; narrow UI subset; bridging allowed; fallback Kotlin-only realtime module (still Swift UI source) |
| R4 | Centrifugo connect proxy called on every reconnect; reconnect storms | Core load spikes | Reconnect jitter/backoff, edge rate limits; session lookup in-memory; monitor; JWT reconsidered only if measured bottleneck (with key mgmt) |
| R5 | Web token XSS (IndexedDB token) | Account takeover | Strict CSP, no third-party scripts, plain-text rendering/sanitization, short rotation, optional HttpOnly-cookie mode for web later if threat model demands |
| R6 | Centrifugo memory engine loses history on restart; publish best-effort | Missed WS events | room_seq gap detection + GetHistory catch-up (authoritative core log); periodic visible-room sync; optional Redis engine later |
| R7 | Retention/GDPR deletion in immutable WAL | Compliance gap | Document; implement tombstone/anonymize + compaction/cold purge job before public launch |
| R8 | Single-node availability | Downtime on deploy/crash | Documented v1 limitation; WAL recovery; multi-node shard ownership + replication later |
| R9 | Attachment abuse (malware, CSAM, huge files) | Legal/security | Size/MIME limits, presign scoping, virus scan hook adapter before CompleteUpload, abuse reporting flow before public |
| R10 | Scope explosion (3 clients + 2 cores + realtime + design system) | Nothing ships | Milestone order; thin-slice parity; v1 feature freeze list; server first, Qwik, mobile, desktop last |

## 5. Open questions (need answers before M1/M2 coding)

1. Identity: which OAuth provider(s) first (GitHub/Google/email magic link)? Any email/password fallback? Account recovery path?
2. Rooms model v1: group rooms + DMs; public/private join rules; who can create rooms; max members.
3. Message features v1: text + attachments + replies? edits/deletes/reactions/threads — which are in freeze? (Design assumes text, attachments, edit, delete; reply field exists in proto but may stay unused.)
4. Read receipts: only own unread counts v1 (doc assumption) or visible receipts to others?
5. Retention: default retention policy and cold offload target (S3 provider); account deletion expectations.
6. Deployment target for dev/staging: single VPS? local Docker only initially?
7. Qwik line: pin 1.x stable or start 2.0 RC?
8. Rune acceptance: if spike fails, fallback Tauri desktop or delay desktop entirely?
9. Skip Lite acceptance: bridging a Kotlin realtime module acceptable if `centrifuge-swift` fails on Android?
10. Desktop OS priority (Linux dev first? Windows/macOS release order?).
11. Project/module name and repo host path (Go module path, proto package path placeholder in proto file).

## 6. Proposed repo layout (monorepo)

```
chat/
  proto/chat/v1/{chat.proto,events.proto}; proto/internal/log.proto
  buf.yaml, buf.gen.yaml
  design/{tokens.json, penpot/*.penpot or link, components/*.md}
  docs/...
  server/go/{cmd/core, internal/{api,auth,rooms,log,cache,publisher,store,proxy,config}}
  server/zig/{build.zig, src/{...}}   # extreme core, same proto
  clients/web/       # Qwik
  clients/desktop/   # Rune (Rust)
  clients/mobile/    # Swift/Skip project
  deploy/{compose.yaml, centrifugo.json, proxy/Caddyfile}
  gen/{ts,go,rust,swift}  # generated by buf
  tests/{e2e, load}
```

## 7. Definition of done (v1)

- Auth (opaque tokens, OAuth, refresh, revoke) works end to end on web + mobile + desktop.
- Text/attachment messages with optimistic send, ordering, idempotency, gap recovery converge across all clients under failure injection.
- Forum channels: post feed (Top/New), nested comments (visual indent cap 4, max depth 8), votes, collapse/expand, tombstones, and optimistic post/comment/vote rollback verified on web slice per `docs/10` limits.
- Document pages: shared safe Markdown render + shared Markdown editor, explicit save with optimistic states, revision conflict detection/reload, unsaved-changes guard, no message events in doc rooms, verified on web slice per `docs/10` limits.
- WAL durability verified by crash tests; benchmark report committed with hardware specs and measured p50/p99.
- Centrifugo proxy auth + fanout + typing + presence + user channel working; no client publish.
- Design tokens generated to CSS/Swift/Rust; design lab + snapshot tests in CI; no raw color/size literals in UI.
- Documented single-node limitations, runbook for restart/recovery/backup (WAL + DB + object store).
