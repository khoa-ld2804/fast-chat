# 05 — Delivery Plan, Verification, Risks

## 1. Milestones (each with exit criteria)

**Current status.** Go core + Qwik web product run together in local dev: real backend default (ConnectRPC, Centrifugo binary Protobuf, RustFS presigned uploads, Postgres/ParadeDB, Kvrocks, Mailpit) with `VITE_CHAT_MODE=mock` keeping the deterministic browser mock backend (`src/data/api/**`, `src/data/auth/**`; localStorage, 12ms latency, version/conflict/idempotency, realtime event bus; no network calls). Implemented: all auth/session UX states (docs/12 §10), workspace group/DM/forum/document rooms (voice rooms are mock/preview only; no real voice kind or signaling), forum nested replies/votes, shared Markdown editor + safe renderer, document revision conflict flow, global ⌘K search (backend BM25 `SearchService.SearchMessages` hits scoped to the active workspace merged with local matches), 12 settings sections incl. Security (TOTP/recovery/passkeys/sessions/step-up), 6 locales, PWA static shell. Note: Go core implements passkeys/TOTP/OIDC (dev provider only) and preferences with remote web adapters, but those flows were not exercised in the live browser report. Current verification: 37 Node test files / 296 tests pass (2026-12-19 rerun; includes PM core/data/components/realtime tests); Go has 21 test files across 12 internal packages (`go test ./...` passes: 49 tests/18 reported packages); Playwright smoke previously reported 47/47 production + 6/6 preview; live 24-case multi-user real-world report (`/tmp/opencode/realworld/tests.md`, 2026-12-19) confirms core flows and records gaps (attachments post-send download, zero-workspace onboarding mock fallback, profile identity leak, document UI merge, mobile toolbar, duplicate ListRooms) — full matrix: `docs/14-capabilities-matrix.md`. M5 Rune native / M7 push and multi-node scale-out remain deferred; single-node search uses trigger-synced `search_messages` with the async WAL-tail indexer planned for scale-out. Project management (PM v1) is specified in `docs/13` and implementation is in progress (not usable yet): working-tree scaffolding only — PM proto/messages/events (`ProjectService`, generated Go/TS bindings), migration `0008_project_management.sql`, `internal/projects` handler scaffold (`FilterViewable` helper, embeds `UnimplementedProjectServiceHandler`, not registered in `cmd/core`), and client pure `core/projects/**` + `data/projects/mock-backend.ts`; no routes/components wired and no PM tests counted. PM0–PM3 (`docs/13 §11`) are an additive post-v1 track that does not change existing room/message/forum/document/search contracts.

### M0 — Contract & skeleton
- `proto/` finalized for v1: `chat.proto` (incl. `AuthService`, `SessionService` extensions), `events.proto` (event payloads + unary `SendTyping`, `GetPresence`; shared schema for Centrifugo publications), internal `log.proto`, `buf.yaml`/`buf.gen.yaml`; lint + breaking-change check in CI. Pin Centrifugo release/config (binary Protobuf protocol, gRPC server API, auth proxy/credentials, memory engine) and document proxy routes.
- Go module builds `cmd/core` with Connect handler, auth HTTP endpoints, health endpoints (`/healthz`, `/readyz`, `/metrics` on admin `:9100`), config loader, embedded SQL migrations; Podman Compose stack: `proxy` (Caddy), `postgres` (ParadeDB), `kvrocks`, `rustfs`, `mailpit`, `core`, `centrifugo`.
- Exit: `buf lint` clean; proto syntax/codegen compiles; core starts, `/readyz` 200 with all deps incl. Centrifugo server API; generated clients compile in TS and Rust (smoke type only).

### M1 — Auth + sessions (docs/12)
- Email/password: `RegisterEmail`, `VerifyEmail`, `ResendVerificationEmail`, `LoginEmail`, `RequestPasswordReset`, `ResetPassword`, `ChangePassword`; Argon2id hashing, generic responses/timing equalization, Mailpit dev SMTP, email tokens hashed + TTL, rate limits in Kvrocks.
- Passkeys: `Begin/FinishPasskeyRegistration`, `Begin/FinishPasskeyAssertion` (LOGIN/STEP_UP, discoverable creds, UV, counter checks), `ListPasskeys`, `DeletePasskey` (go-webauthn; localhost HTTPS-or-localhost constraint).
- SSO OIDC: `/auth/oidc/{provider}/start` + `/callback` (PKCE, state cookie, nonce, ID token validation, verified-email linking, one-time `cta_` code), `ListOidcProviders`, `ExchangeAuthCode`, `ListIdentities`, `BeginOidcLink`, `UnlinkOidcIdentity`; generic discovery config + fake OIDC IdP in tests.
- MFA: TOTP enrollment/confirm (encrypted secret), `CompleteMfa` (TOTP/recovery codes hashed single-use), `GetMfaStatus`, `DisableTotp`, `RegenerateRecoveryCodes`, `StepUp` (5 min window).
- Sessions: opaque `ct1_` tokens hashed in Postgres + Kvrocks cache, `SessionService.GetMe/RefreshSession` (rotation + 60 s grace), `Logout`, `LogoutAll`, `ListSessions`, `RevokeSession`; auth audit table; redaction tests.
- Exit: e2e tests for register→verify→login, passkey login, OIDC login/exchange, TOTP challenge + recovery, step-up rejection/acceptance, refresh rotation/grace, logout-all revocation; no raw tokens/secrets in logs; no account enumeration in responses/timing.

### M2 — Go core writes + durable log + search projection
- Metadata store adapter (Postgres + ParadeDB), room/membership/read-state operations; shard writers + WAL group commit + hot cache + MessageService (Send/Edit/Delete/GetHistory), idempotency, attachments presign flow (RustFS), forum/document/emoji-sticker metadata paths as specified.
- Async Centrifugo publisher after commit via gRPC server API (raw proto bytes; no Redis/broker, memory engine); GetHistory serves from hot cache + segments; crash/recovery tests; ParadeDB `pg_search` migration + trigger-synced `search_messages` projection (Lindera Japanese BM25 index, Japanese/English snippets) + `SearchService` RPC over Bun (`pgdialect` on shared pgx pool); async WAL-tail indexer (cursor from WAL, tombstone handling, rebuild command) remains the scale-out path.
- Exit: durable write benchmark meets targets on reference hardware; kill -9 test: acked messages present after restart, unacked absent; duplicate SendMessage returns same message; concurrent same-room writers produce contiguous room_seq; `search_messages` catches up from WAL and rebuilds cleanly.

### M3 — Realtime fan-out via Centrifugo + recovery
- Centrifugo integration: binary Protobuf client protocol + raw `events.proto` publications (`room:<room_id>` / `user:<user_id>`), core publisher via gRPC server API, connection/channel authorization against core session+membership (proxy or short-lived credential; pin exact config), `SendTyping` publish, `GetPresence` via Centrifugo presence, session revoke publish `SESSION_REVOKED` + server-API disconnect, membership change channel refresh flow, 4 connections/subscriptions per session cap; slow-consumer/queue limits configured (pin limits and `resource_exhausted/slow_consumer` behavior).
- Exit: 2+ simulated clients (Centrifugo binary Protobuf protocol) converge on identical room state under: dropped live events, slow consumer disconnect, core restart, Centrifugo restart, client background/foreground, out-of-order duplicates, subscription change on membership event; revoked session connections end; no duplicate/lost committed message in final state; presence converges after TTL expiry; no JSON protocol used.

### M4 — Qwik web client (thin slice)
- **Status:** UI/contracts feature-complete on real ConnectRPC + Centrifugo + RustFS + ParadeDB search with mock layer retained (see §1 status); live exit criteria below remain to be re-verified end-to-end.
- Auth UX states per docs/12 §10 (sign-in email/password + passkey + OIDC buttons, register, check-email, verify, reset, MFA challenge, TOTP enrollment QR + recovery codes reveal/confirm, step-up modal, passkey manager, active sessions) using semantic tokens, all 10 themes (web supports 10; Penpot artifact still has 8 until Notebook expansion), a11y; `connect-web` over HTTP/2 for RPCs + Centrifugo binary Protobuf realtime client.
- Workspace: room list, chat screen, composer, attachments upload, optimistic send/reconcile, typing, presence, read state, reconnect/catch-up, design lab `/design`. Forum channel (`kind: forum`): post feed with Top/New sort + pagination, New post composer, post detail with nested comment tree (server depth ≤ 8, visual indent cap 4 + "continue thread"), collapse/expand with descendant count, votes (UP/DOWN/NONE toggle, optimistic + rollback), tombstones, inline reply composer, forum icon/badge (no Thread panel button), `Forum` specimen in `/design`. Teams message display layout: persisted `messageLayout` (`bubbles`/`stream`/`teams`), Settings → Messages 3 layout cards, Teams split (own team right with bubble styles, other teams left, self hides meta row, same-team teammates keep name + time meta without YOU chip, chronological DOM order unchanged, fallback only self right), `Teams` specimen in `/design`. Document page (`kind: doc`): one editable Markdown document (no message list/composer/Thread panel/forum feed), file-text icon + DOC badge, header title + Edit + "Edited by …" status, read mode through §1.7 safe pipeline (empty state + `Write document` CTA), edit mode reusing the shared Markdown editor (title field, toolbar, Write|Preview, Ctrl/⌘+B/I/E/K/S, Save/Cancel), unsaved-changes guard + per-document local draft, optimistic pending/saved/error states, revision conflict detection with reload-latest affordance, `http://` marked unsafe, `Documents` + shared `Markdown editor` specimens in `/design`. Auth specimens in `/design` (sign-in, MFA, passkey, step-up, recovery codes).
- Exit: two browser sessions exchange messages + presence + typing live over Centrifugo; auth flows (register via Mailpit link, login, passkey via virtual authenticator, OIDC via fake IdP redirect, TOTP enroll/challenge/recovery, step-up, sessions revoke) pass against the shared contract; forum flows (create post/reply/vote/delete, sort, collapse, reconnect catch-up, optimistic rollback on injected failures) pass; document flows (read render, edit/save/preview, shortcut, conflict reload keeping draft, title/body limits, `http://` unsafe link, dirty remote-update notice, no message events in doc rooms) pass; Teams layout split/fallback verified (own-team right, other team left, meta rules, DOM order, bubble styles, persisted preference) against the shared contract; offline/reconnect converges; `/design` renders token/component sheet + auth + Forum + Teams + Documents + Markdown editor specimens; snapshot tests; token stored per doc; CSP set.

### M5 — Native client — Rune (desktop + mobile, one Rust codebase)
- **Status:** **partial (updated 2026-12-21).** `clients/rune` is implemented as one Rust workspace for desktop + mobile (auth/messaging/upload/search/forum/docs/projects/settings, platform adapters, pinned Rune); Android arm64 release APK and Linux bundles verified locally, plus live Go core + Centrifugo e2e. Remaining M5 exit gaps: Windows/macOS/iOS builds not verified on this host, push/passkey platform bridges are stubs, no emulator/device UI launch, desktop DnD/shortcuts need host manual QA. Web Qwik remains the primary full-parity client; M7 push server/pipeline is still pending.
- Spike first (see §3 S1/R2 for desktop + mobile targets/adapters) before UI build. One `clients/rune` codebase, platform adapters per target: auth via system browser/platform auth session + loopback OIDC exchange, passkey support per platform capability, email/password + TOTP + recovery, room list, chat, composer, attachments, push registration (basic on mobile after server milestone), background/foreground reconnect + catch-up over Centrifugo binary Protobuf protocol, DnD desktop attachments, native menus/tray minimal, OS keychain/secure storage, self-update plan; packaging/signing per target OS documented.
- Exit: spike criteria passed; desktop release artifacts for target OS + mobile target builds from the same codebase; feature parity slice with M4; DnD/keyboard shortcuts tested on desktop; realtime + RPC + push registration proven on mobile targets; binary/target size measured.

### M7 — Push + polish (post parity)
- APNs/FCM server sender + token registry; background push behavior (Centrifugo presence informs suppression); moderation hooks, rate limit tuning, retention/cold offload, account deletion.

### PM0–PM3 — Project management (IMPLEMENTED v1: PM0–PM1 scope as built; docs/13 §11)
- **PM0 — contract + design (complete):** proto additions (`ProjectService` 42 RPCs, PM/event messages, `SearchTasks`, `Message.task_refs`), migration `0008_project_management.sql`, docs/13 + `design/project-management.md` + docs/04/10 §3.13; `buf lint`/breaking clean; design merged. Penpot pages 03.17–03.19 remain blocked on MCP session (design deliverable not blocking web v1).
- **PM1 — core data + RPCs (complete):** Postgres tables, visibility/RBAC resolver, tasks/sections/labels/checklist/comments/links/attachments, optimistic concurrency + `client_request_id` idempotency, activity/notifications/audit, trigger-synced `search_tasks` + `SearchService.SearchTasks`; live API 155/155, attachments 14/14, Go `internal/projects/**` + search/realtime tests (docs/13 §13 items 1–5, 7 verified in backend tests).
- **PM2 — realtime + notifications + web (implemented core, listed gaps):** `project:<id>` channel auth/publish ≤50/session after commit ordered, `SyncProject` gap/compaction, notifications API + `user:<id>` summary, web `/projects/` home (+`?view=my`), board/list/timeline placeholder/activity, filters/sort/search, task detail panel, project settings, unread badges, mock/remote adapters + controller sync; Centrifugo binary Protobuf 9/9; web 37 files / 296 tests, `tsc`/eslint/preview build pass. Gaps: attachment presigned PUT/download not wired in web, internal link toast, unread badges only (no inbox UI), member add by id/@handle (no directory picker).
- **PM3 — chat-native glue + hardening (partial):** backend `CreateTaskFromMessage`/`ResolveTaskRefs`/`Message.task_refs` + rate limits done and live-verified; web API/controller wiring exists for `CreateTaskFromMessage`/`ResolveTaskRefs` but chat message actions (`Create task`), task chips, and share-to-room UI (`SendMessage.task_refs`) are not surfaced; audit UI, full load/chaos/limit-ladder and flag rollout/rollback drill are not complete; retention/purge/account-deletion jobs absent.
- Rollout: additive migration `0008` (zero backfill, no WAL/message changes); `PM_ENABLED` feature flag gates `ProjectService`/`SearchTasks`/project channel auth and defaults off in `internal/config` (enabled in `deploy/compose.yaml`); rollback = flag off (data retained). Full detail: docs/13 §11.

## 2. Verification plan

See `docs/09-testing-strategy.md` for the concrete test pyramid, fakes policy, e2e harness and required test list (fakes for unit tests; real Postgres+ParadeDB, real WAL, Kvrocks, RustFS, Mailpit, fake OIDC IdP in integration + black-box e2e — not mock DB e2e).

### 2.1 Unit / contract
- Proto lint + breaking check (buf). Generated code consistency across TS/Rust. Centrifugo config/server-API contract pinned and smoke-tested in compose.
- Go/Zig unit tests for encoding, ordering, idempotency, session cache, validation, Argon2id params, TOTP RFC 6238/4226 vectors, recovery-code hashing, PKCE/state/nonce helpers, rate-limit math.
- Fuzz protobuf decode boundaries and WAL frame parser (corrupt/truncated frames).

### 2.2 Integration / e2e
- Podman Compose stack test: real Postgres+ParadeDB (`pg_search`), Kvrocks, RustFS, Mailpit, Centrifugo, fake OIDC IdP; test harness clients exercising Connect RPC over HTTP/2 and Centrifugo binary Protobuf subscriptions with raw proto event payloads.
- Auth scenarios: register/verify/login (Mailpit link), enumeration-safe generic responses, password reset revokes sessions, passkey register/login/step-up (virtual authenticator in browser e2e; library fixtures in Go), TOTP enroll/challenge/recovery/regeneration/disable, OIDC PKCE login/callback/exchange + link/unlink + verified-email collision, step-up enforcement, session rotation/grace/revocation/connections disconnected, rate limits; Centrifugo auth proxy/credential flow rejects invalid/revoked sessions and non-member channels.
- Scenario list: happy flow; duplicate sends after timeout; gap injection (drop publish); slow consumer disconnect; core restart (publish gaps, reconnect + catch-up); Centrifugo restart (connections drop, reconnect + catch-up); session revoke while subscribed; expired token refresh; membership change channel resubscribe; upload oversized/wrong type; upload via RustFS presign; Origin rejection on browser Connect call and Centrifugo connection; Mailpit SMTP failure handling.
- Forum scenarios: nested comment tree to depth 8 (depth 9 → `max_depth_exceeded`), tombstone delete preserves children, vote toggle/score math + concurrent votes/latest seq wins, Top/New sort pagination, collapse/expand keeps descendant count, optimistic post/comment/vote rollback on RPC error, room_seq gap/reconnect full-page catch-up, 2,000-comment cap rejection, duplicate `client_post_id`/`client_comment_id` replay.
- Document scenarios: read/update round trip, stale `base_revision` → `failed_precondition/conflict` with `ErrorInfo.current_revision` and draft preserved, concurrent updates revision monotonic/latest wins, same-payload retry idempotent, title >160 code points and body >100,000 bytes → `invalid_argument` with limit, non-member `not_found`, read-only/viewer `permission_denied`, DOCUMENT_UPDATED room_seq ordering + idempotent duplicate/stale ignore, no `MESSAGE_*`/`FORUM_*` in doc rooms, reconnect catch-up via `GetDocument`, document RPCs reject non-DOCUMENT rooms (`room_kind_mismatch`), uploads bound to DOCUMENT room rejected.
- Search projection: WAL append → `search_messages` upsert/tombstone/rebuild; lag/recovery after core crash.
- Failure injection: kill -9 core at random points, disk-full simulation, fsync error (stub), metadata DB down, Kvrocks down, Centrifugo down/restart, RustFS down, SMTP down.

### 2.3 Benchmarks (reference hardware documented per run; same host as components)
- gRPC write: `ghz`/custom load generator — p50/p95/p99 of SendMessage at rates 1k/5k/10k msg/s across 1/100/10k rooms; measure fsync group commit latency distribution separately; measure fast vs durable mode.
- Fanout: commit → async Centrifugo gRPC publish → N subscribed Centrifugo clients (N=1k, 10k) over loopback/LAN; report publish + delivery p50/p99, CPU, memory per connection; verify room_seq gap rates at load; slow-consumer isolation; memory engine v1 (note Redis engine later).
- Auth: Argon2id hash/verify latency and concurrency cap behavior; login/TOTP/Session lookup p50/p99 (Kvrocks hit vs Postgres fallback); rate-limit overhead.
- Search: sample BM25 query latency (5s budget) and the write-transaction cost of trigger sync; the async indexer scale-out path must keep writes unaffected when indexing stalls.
- Recovery: startup replay time with snapshot cadence; WAL replay MB/s; snapshot write pause (should be background, minimal impact).
- Session lookup microbenchmark; history read p50/p99 hot vs cold.
- Client size checks: Qwik initial bundle; Rune release binary per desktop OS + mobile target package size.
- Targets in `01-architecture.md §7`; fix or document misses before M3 exit.

### 2.4 Security review checklist (M4/M5 exit)
- Auth: Argon2id params + rehash; generic errors + timing; lockout/rate limits; token hashing/redaction/rotation/revocation; passkey RP ID/origin/UV/counter; OIDC PKCE/state/nonce/iss/aud/exp/JWKS + linking; TOTP secret encryption/replay window/recovery single-use/step-up enforcement; OIDC state cookie attributes; CORS/Origin; CSP; TLS/HSTS; security headers; input validation; attachment MIME/size/presign scope; authz per room + Centrifugo channel auth/GetPresence; Centrifugo server API/proxy exposure limited to internal network; secrets/config hygiene; no PII in logs; audit coverage.

## 3. Spike gates (timeboxed, before committing those clients)

### S1 — Rune mobile targets + platform modules (Rune native, same Rust codebase)
1. Build and run a Rune screen on iOS simulator + Android device/emulator from the shared `clients/rune` codebase via platform targets/adapters.
2. RPC (`tonic` gRPC over HTTP/2) + Centrifugo binary Protobuf client with generated `events.proto` payload types from mobile targets; verify reconnect/heartbeat handling and identify available Centrifugo/Rust transport support.
3. Platform secure storage (Keychain/Keystore adapter); system-browser auth session (Custom Tabs/ASWebAuthenticationSession-style) + loopback OIDC exchange; passkey availability (platform WebAuthn or browser-assisted); APNs/FCM registration path; background/foreground lifecycle hook; notifications.
4. Measure target package size, startup, scroll perf, memory/battery.
- Pass: RPC + realtime + secure storage + auth session + push registration work on mobile targets from the same Rune codebase without a second client stack. Fail: document adapter workaround/fallback or narrow mobile target scope, recorded as a risk revision.

### R2 — Rune desktop + shared native runtime
1. Composer text input: IME, emoji, selection, clipboard, undo on Linux + Windows + macOS.
2. Virtualized 10k-message list scroll performance; image rendering.
3. File DnD from OS onto composer; reorder rows; verify Linux system DnD status (issue #171 known missing).
4. `tonic` unary gRPC over HTTP/2 with TLS; Centrifugo binary Protobuf connection/client support with raw proto event payload bytes; protobuf decode; reconnect/catch-up.
5. OS notifications, keychain, single-instance, packaging/signing feasibility; passkey support path (system browser/WebAuthn or OS API) and OIDC loopback exchange.
- Pass: all core chat interactions workable; shell features implementable with reasonable effort. Fail: desktop falls back to Tauri/Qwik (documented revision) or Rune used only as experimental branch.

### W0 — Qwik web + connect-web + Centrifugo client
- **Status:** Qwik 2.0.0-rc.6 + Qwik Router SSR adopted in `clients/web` (preview compile-out, docs SSR); `connect-web` + Centrifugo client wiring and mock contracts are in place. WebAuthn/Playwright virtual authenticator harness remains planned for real auth backend.
- Already low risk for RPC; validate `connect-web` unary RPCs over HTTP/2, Centrifugo browser client (binary Protobuf protocol) decoding raw `events.proto` payload bytes, token/auth flow in browser, WebAuthn API + virtual authenticator tests, CSP (allow API + Centrifugo origins); confirm Qwik 1.x vs 2.0 RC choice.

## 4. Risks

| # | Risk | Impact | Mitigation |
|---|---|---|---|
| R1 | Zig gRPC/Connect server stack maturity (HTTP/2, streaming) | Zig extreme slips | Start with plain HTTP/2 gRPC/Connect implementation or C library/grpc-zig if viable; keep shared protocol conformance suite; Zig optional behind same clients |
| R2 | Rune pre-release; missing IME/DnD Linux/notifications/tray/updater/packaging; mobile targets immature | Native app blocked or split | Timeboxed spike (R2 desktop + S1 mobile); pin Rune rev; fallback per platform documented (e.g. Tauri/Qwik desktop; avoid a second full client unless proven necessary) |
| R3 | Rune mobile target limits: secret store, system-browser auth, WebAuthn/passkeys, APNs/FCM push, background lifecycle, binary size | Mobile parity blocked | Spike S1 before UI freeze; narrow mobile UI subset; platform adapters in `clients/rune`; keep shared core/sync/proto contract |
| R4 | Auth abuse: credential stuffing, Argon2 CPU DoS, OIDC/passkey misconfig | Account takeover / core overload | Kvrocks rate limits + per-account backoff + Argon2 semaphore; generic errors; library-based WebAuthn/OIDC; external security review before public |
| R5 | Web token XSS (IndexedDB token) | Account takeover | Strict CSP, no third-party scripts, plain-text rendering/sanitization, refresh rotation, optional HttpOnly-cookie mode for web later if threat model demands |
| R6 | Centrifugo memory engine: missed live events on core/Centrifugo crash or slow consumers; single-node fan-out ceiling; extra process/config surface | Missed live updates / memory growth | Configured history/queue limits + slow-consumer disconnect; room_seq gap detection + GetHistory catch-up; periodic visible-room sync; no durable outbox needed for correctness; benchmark 10k clients; Redis-protocol engine seam for multi-node; pin version/config + proxy/API isolation |
| R7 | Retention/GDPR deletion in immutable WAL + search index | Compliance gap | Document; implement tombstone/anonymize + compaction/cold purge + search deletion before public launch |
| R8 | Single-node availability (core + Centrifugo + Postgres/Kvrocks) | Downtime on deploy/crash | Documented v1 limitation; WAL recovery; Kvrocks loss tolerated (cache); Centrifugo memory state ephemeral + clients reconnect/catch up; multi-node shard ownership + shared Centrifugo engine later |
| R9 | Attachment abuse (malware, CSAM, huge files) | Legal/security | Size/MIME limits, presign scoping, virus scan hook adapter before CompleteUpload, abuse reporting flow before public |
| R10 | Scope explosion (2 clients + 2 cores + auth + realtime + design system; Rune desktop+mobile targets) | Nothing ships | Single private monorepo; milestone order; thin-slice parity; v1 feature freeze list; server first, Qwik, Rune desktop then mobile targets |
| R11 | Kvrocks/ParadeDB/RustFS/Centrifugo ops weight in dev + prod | Setup friction / new failure modes | Single Podman Compose file, pinned images, healthchecks + migrations; Kvrocks non-truth (loss tolerated); ParadeDB off write path; RustFS S3-compatible so prod can use any S3; Centrifugo memory engine single binary, no extra broker |
| R12 | PM scope creep toward full PM suite (Gantt/time tracking/billing/automation/integrations) | Timeline slip, bloat, contradicts lightweight positioning | docs/13 §2 MVP/deferred list normative; v2 deferred list explicit; new asks require measured demand; PM is an additive flagged track after existing v1 work |
| R13 | PM private-project data leak via search, links, message refs, activity, audit | Trust breach | One server-side visibility resolver on every read path; links store ids only + live resolution; RBAC leak matrix tests (docs/13 §12); 30-day purge + account-deletion anonymization tests |
| R14 | PM board rank contention / version conflicts under many concurrent editors | Lost moves or janky UX | Per-project advisory lock, fractional ranks + section rebalance, stale `base_version` → `version_conflict` with draft preservation, 50-editor concurrency test (docs/13 §14 P2) |

## 5. Open questions (need answers before M1/M2 coding)

1. OIDC provider list for v1 buttons (Google Workspace / Microsoft Entra / Keycloak / Auth0 / GitHub OIDC facade?) — generic discovery works, but display names/icons and first test IdPs need choosing. GitHub is OAuth2-only unless bridged.
2. Email change flow: v1 out of scope — confirm users cannot change email or add one (no RPC in proto).
3. Password breach check (k-anonymity HIBP) in v1 or post-v1?
4. Passkey + TOTP policy: v1 treats UV passkey login as satisfying MFA even when TOTP is enrolled — confirm.
5. Retention: default retention policy and cold offload target (S3 provider); account deletion timing.
6. Deployment target for staging/prod: single VPS with Podman Compose? external S3/SMTP vs bundled?
7. Qwik line: pin 1.x stable or start 2.0 RC?
8. Rune acceptance (desktop + mobile): if desktop spike fails, fallback Tauri/Qwik or delay? If mobile target spike fails, narrow targets or add adapters?
9. Mobile target priority/order within Rune (iOS vs Android first) and minimum OS versions?
10. Desktop OS priority (Linux dev first? Windows/macOS release order?).
11. Project/module name and repo host path (Go module path, proto package path placeholder in proto file).

## 6. Repo layout (single private monorepo `fast-chat`)

One private monorepo for all first-party code: `fast-chat` (GitHub `khoa-ld2804/fast-chat` showcase). No split for now — solo/small team, shared proto/types/tokens, atomic cross-layer changes, simpler CI; split later only when team/CI/permissions require. The public design system remains a separate public mirror/export (CC BY 4.0); private app source stays closed.

```
fast-chat/
  clients/web/       # Qwik web product frontend (real backend default + mock layer)
  clients/rune/      # Rune native desktop + mobile, one Rust codebase (platform targets/adapters)
  proto/chat/v1/{chat.proto,events.proto}; proto/internal/log.proto
  buf.yaml, buf.gen.yaml
  design/{tokens.json, penpot/*.penpot or link, components/*.md}
  docs/...
  server/go/{cmd/core, cmd/migrate, internal/{api,auth,oidc,webauthn,sessions,realtime,rooms,log,search,store,blob,mail,kv,config,limits}}
  server/zig/{build.zig, src/{...}}   # extreme core, same proto (later)
  deploy/{compose.yaml, proxy/Caddyfile, centrifugo/, postgres/init.sql}
  gen/{ts,go,rust}  # generated by buf
  tests/{e2e, load}
```
Public design-system mirror lives outside this repo (tokens/design artifacts/docs only, CC BY 4.0; no private app/backend source).

## 7. Definition of done (v1)

- Auth works end to end on Qwik web + Rune native (desktop + mobile targets) from one protobuf contract: email/password (verification, reset), passkeys (WebAuthn), SSO OIDC (PKCE + system browser), TOTP MFA + recovery codes + step-up, opaque session tokens (refresh, revoke, session list), Mailpit in dev.
- Password/email token hashing, Argon2id, TOTP secrets encrypted, recovery codes hashed single-use; no JWT; no raw tokens/secrets in logs.
- Text/attachment messages with optimistic send, ordering, idempotency, gap recovery converge across all clients under failure injection; attachments via RustFS presign.
- Forum channels: post feed (Top/New), nested comments (visual indent cap 4, max depth 8), votes, collapse/expand, tombstones, and optimistic post/comment/vote rollback verified on web slice per `docs/10` limits.
- Document pages: shared safe Markdown render + shared Markdown editor, explicit save with optimistic states, revision conflict detection/reload, unsaved-changes guard, no message events in doc rooms, verified on web slice per `docs/10` limits.
- WAL durability verified by crash tests; benchmark report committed with hardware specs and measured p50/p99.
- Centrifugo realtime via binary Protobuf protocol with raw `events.proto` payloads: core gRPC server-API publish, channel auth via core, typing, presence (Centrifugo), user events, slow-consumer isolation, session-revoke disconnect + `SESSION_REVOKED`; no client domain publish; no JSON protocol/REST layer.
- ParadeDB metadata migrations + BM25 `search_messages` projection working and rebuildable + `SearchService` RPC; Kvrocks cache/rate-limit roles verified with loss tests.
- Design tokens generated to CSS/Rust; design lab + snapshot tests in CI; no raw color/size literals in UI; auth UX states theme-ready and accessible.
- Documented single-node limitations, runbook for restart/recovery/backup (WAL + Postgres/ParadeDB + Kvrocks + RustFS/S3 + Centrifugo config/secrets; Centrifugo state ephemeral).
- Project management (`docs/13`, IMPLEMENTED v1 at PM0–PM1 scope as built): backend/realtime/search complete (42 `ProjectService` RPCs + `SearchTasks`, project namespace binary 9/9, live 155/155 API + 14/14 attachments) and web core flows live; docs/13 §13 criteria remain the acceptance checklist and open PM3/retention items are tracked in docs/13 status + docs/14 §9, not claimed complete.
