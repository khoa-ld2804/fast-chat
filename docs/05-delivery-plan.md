# 05 — Delivery Plan, Verification, Risks

## 1. Milestones (each with exit criteria)

### M0 — Contract & skeleton
- `proto/` finalized for v1: `chat.proto` (incl. `AuthService`, `SessionService` extensions), `events.proto` (incl. `RealtimeService.Subscribe`, `SendTyping`, `GetPresence`), internal `log.proto`, `buf.yaml`/`buf.gen.yaml`; lint + breaking-change check in CI.
- Go module builds `cmd/core` with Connect handler, auth HTTP endpoints, health endpoints (`/healthz`, `/readyz`, `/metrics` on admin `:9100`), config loader, embedded SQL migrations; Podman Compose stack: `proxy` (Caddy), `postgres` (ParadeDB), `kvrocks`, `rustfs`, `mailpit`, `core`.
- Exit: `buf lint` clean; proto syntax/codegen compiles; core starts, `/readyz` 200 with all deps; generated clients compile in TS and Swift/Rust (smoke type only).

### M1 — Auth + sessions (docs/12)
- Email/password: `RegisterEmail`, `VerifyEmail`, `ResendVerificationEmail`, `LoginEmail`, `RequestPasswordReset`, `ResetPassword`, `ChangePassword`; Argon2id hashing, generic responses/timing equalization, Mailpit dev SMTP, email tokens hashed + TTL, rate limits in Kvrocks.
- Passkeys: `Begin/FinishPasskeyRegistration`, `Begin/FinishPasskeyAssertion` (LOGIN/STEP_UP, discoverable creds, UV, counter checks), `ListPasskeys`, `DeletePasskey` (go-webauthn; localhost HTTPS-or-localhost constraint).
- SSO OIDC: `/auth/oidc/{provider}/start` + `/callback` (PKCE, state cookie, nonce, ID token validation, verified-email linking, one-time `cta_` code), `ListOidcProviders`, `ExchangeAuthCode`, `ListIdentities`, `BeginOidcLink`, `UnlinkOidcIdentity`; generic discovery config + fake OIDC IdP in tests.
- MFA: TOTP enrollment/confirm (encrypted secret), `CompleteMfa` (TOTP/recovery codes hashed single-use), `GetMfaStatus`, `DisableTotp`, `RegenerateRecoveryCodes`, `StepUp` (5 min window).
- Sessions: opaque `ct1_` tokens hashed in Postgres + Kvrocks cache, `SessionService.GetMe/RefreshSession` (rotation + 60 s grace), `Logout`, `LogoutAll`, `ListSessions`, `RevokeSession`; auth audit table; redaction tests.
- Exit: e2e tests for register→verify→login, passkey login, OIDC login/exchange, TOTP challenge + recovery, step-up rejection/acceptance, refresh rotation/grace, logout-all revocation; no raw tokens/secrets in logs; no account enumeration in responses/timing.

### M2 — Go core writes + durable log + search projection
- Metadata store adapter (Postgres + ParadeDB), room/membership/read-state operations; shard writers + WAL group commit + hot cache + MessageService (Send/Edit/Delete/GetHistory), idempotency, attachments presign flow (RustFS), forum/document/emoji-sticker metadata paths as specified.
- In-process hub publisher after commit (no external broker); GetHistory serves from hot cache + segments; crash/recovery tests; ParadeDB `pg_search` migration + async search projection indexer (cursor from WAL, tombstone handling, rebuild command; `SearchService` RPC later milestone).
- Exit: durable write benchmark meets targets on reference hardware; kill -9 test: acked messages present after restart, unacked absent; duplicate SendMessage returns same message; concurrent same-room writers produce contiguous room_seq; `search_messages` catches up from WAL and rebuilds cleanly.

### M3 — Realtime fan-out + recovery
- `RealtimeService.Subscribe` server-streaming on the same HTTP/2 channel: `StreamReady` first frame, room validation, hub registry, bounded per-stream queues (slow consumer closure), heartbeat 20 s / dead 45 s, `RoomEvent`/`TypingEvent`/`UserEvent`/`PresenceEvent` multiplexing; `SendTyping`; `GetPresence` backed by Kvrocks TTL; session revoke ends streams (`aborted/session_revoked`) + `SESSION_REVOKED` event; membership change refresh flow; 4 streams/session cap.
- Exit: 2+ simulated clients converge on identical room state under: dropped live events, slow consumer disconnect, core restart, client background/foreground, out-of-order duplicates, subscription change on membership event; revoked session streams end; no duplicate/lost committed message in final state; presence converges after TTL expiry.

### M4 — Qwik web client (thin slice)
- Auth UX states per docs/12 §10 (sign-in email/password + passkey + OIDC buttons, register, check-email, verify, reset, MFA challenge, TOTP enrollment QR + recovery codes reveal/confirm, step-up modal, passkey manager, active sessions) using semantic tokens, all 10 themes (web supports 10; Penpot artifact still has 8 until Notebook expansion), a11y; `connect-web` one HTTP/2 channel for unary RPCs + `Subscribe` stream .
- Workspace: room list, chat screen, composer, attachments upload, optimistic send/reconcile, typing, presence, read state, reconnect/catch-up, design lab `/design`. Forum channel (`kind: forum`): post feed with Top/New sort + pagination, New post composer, post detail with nested comment tree (server depth ≤ 8, visual indent cap 4 + "continue thread"), collapse/expand with descendant count, votes (UP/DOWN/NONE toggle, optimistic + rollback), tombstones, inline reply composer, forum icon/badge (no Thread panel button), `Forum` specimen in `/design`. Teams message display layout: persisted `messageLayout` (`bubbles`/`stream`/`teams`), Settings → Messages 3 layout cards, Teams split (own team right with bubble styles, other teams left, self hides meta row, same-team teammates keep name + time meta without YOU chip, chronological DOM order unchanged, fallback only self right), `Teams` specimen in `/design`. Document page (`kind: doc`): one editable Markdown document (no message list/composer/Thread panel/forum feed), file-text icon + DOC badge, header title + Edit + "Edited by …" status, read mode through §1.7 safe pipeline (empty state + `Write document` CTA), edit mode reusing the shared Markdown editor (title field, toolbar, Write|Preview, Ctrl/⌘+B/I/E/K/S, Save/Cancel), unsaved-changes guard + per-document local draft, optimistic pending/saved/error states, revision conflict detection with reload-latest affordance, `http://` marked unsafe, `Documents` + shared `Markdown editor` specimens in `/design`. Auth specimens in `/design` (sign-in, MFA, passkey, step-up, recovery codes).
- Exit: two browser sessions exchange messages + presence + typing live over `Subscribe`; auth flows (register via Mailpit link, login, passkey via virtual authenticator, OIDC via fake IdP redirect, TOTP enroll/challenge/recovery, step-up, sessions revoke) pass against the shared contract; forum flows (create post/reply/vote/delete, sort, collapse, reconnect catch-up, optimistic rollback on injected failures) pass; document flows (read render, edit/save/preview, shortcut, conflict reload keeping draft, title/body limits, `http://` unsafe link, dirty remote-update notice, no message events in doc rooms) pass; Teams layout split/fallback verified (own-team right, other team left, meta rules, DOM order, bubble styles, persisted preference) against the shared contract; offline/reconnect converges; `/design` renders token/component sheet + auth + Forum + Teams + Documents + Markdown editor specimens; snapshot tests; token stored per doc; CSP set.

### M5 — Swift mobile (Skip Lite)
- Spike first (see §3 S1/S2) before UI build. Then: auth via system browser + loopback OIDC exchange, passkey support where platform WebAuthn available, email/password + TOTP + recovery, room list, chat, composer, attachments, push registration (basic), background/foreground reconnect + catch-up over `Subscribe`.
- Exit: same feature slice as M4 on iOS simulator + Android emulator/device; Skip Lite release AAB size measured; snapshot tests iOS; visual QA; realtime streaming under Skip proven.

### M6 — Rune desktop
- Spike first (see §3 R2). Then: same feature slice; DnD attachments, native menus/tray minimal, OS keychain, self-update plan; packaging/signing per OS documented.
- Exit: spike criteria passed; release artifacts for target OS; feature parity slice; DnD and keyboard shortcuts tested.

### M7 — Push + polish (post parity)
- APNs/FCM server sender + token registry; background push behavior (presence from Kvrocks informs suppression); moderation hooks, rate limit tuning, retention/cold offload, account deletion.

## 2. Verification plan

See `docs/09-testing-strategy.md` for the concrete test pyramid, fakes policy, e2e harness and required test list (fakes for unit tests; real Postgres+ParadeDB, real WAL, Kvrocks, RustFS, Mailpit, fake OIDC IdP in integration + black-box e2e — not mock DB e2e).

### 2.1 Unit / contract
- Proto lint + breaking check (buf). Generated code consistency across TS/Rust/Swift.
- Go/Zig unit tests for encoding, ordering, idempotency, session cache, validation, Argon2id params, TOTP RFC 6238/4226 vectors, recovery-code hashing, PKCE/state/nonce helpers, rate-limit math.
- Fuzz protobuf decode boundaries and WAL frame parser (corrupt/truncated frames).

### 2.2 Integration / e2e
- Podman Compose stack test: real Postgres+ParadeDB (`pg_search`), Kvrocks, RustFS, Mailpit, fake OIDC IdP; test harness client exercising Connect RPC + `Subscribe` stream over one HTTP/2 channel.
- Auth scenarios: register/verify/login (Mailpit link), enumeration-safe generic responses, password reset revokes sessions, passkey register/login/step-up (virtual authenticator in browser e2e; library fixtures in Go), TOTP enroll/challenge/recovery/regeneration/disable, OIDC PKCE login/callback/exchange + link/unlink + verified-email collision, step-up enforcement, session rotation/grace/revocation/streams closed, rate limits.
- Scenario list: happy flow; duplicate sends after timeout; gap injection (drop hub event/publish); slow consumer disconnect; core restart (streams drop, reconnect + catch-up); session revoke while streaming; expired token refresh; membership change resubscribe; upload oversized/wrong type; upload via RustFS presign; Origin rejection on browser Connect call and Subscribe; Mailpit SMTP failure handling.
- Forum scenarios: nested comment tree to depth 8 (depth 9 → `max_depth_exceeded`), tombstone delete preserves children, vote toggle/score math + concurrent votes/latest seq wins, Top/New sort pagination, collapse/expand keeps descendant count, optimistic post/comment/vote rollback on RPC error, room_seq gap/reconnect full-page catch-up, 2,000-comment cap rejection, duplicate `client_post_id`/`client_comment_id` replay.
- Document scenarios: read/update round trip, stale `base_revision` → `failed_precondition/conflict` with `ErrorInfo.current_revision` and draft preserved, concurrent updates revision monotonic/latest wins, same-payload retry idempotent, title >160 code points and body >100,000 bytes → `invalid_argument` with limit, non-member `not_found`, read-only/viewer `permission_denied`, DOCUMENT_UPDATED room_seq ordering + idempotent duplicate/stale ignore, no `MESSAGE_*`/`FORUM_*` in doc rooms, reconnect catch-up via `GetDocument`, document RPCs reject non-DOCUMENT rooms (`room_kind_mismatch`), uploads bound to DOCUMENT room rejected.
- Search projection: WAL append → `search_messages` upsert/tombstone/rebuild; lag/recovery after core crash.
- Failure injection: kill -9 core at random points, disk-full simulation, fsync error (stub), metadata DB down, Kvrocks down, RustFS down, SMTP down.

### 2.3 Benchmarks (reference hardware documented per run; same host as components)
- gRPC write: `ghz`/custom load generator — p50/p95/p99 of SendMessage at rates 1k/5k/10k msg/s across 1/100/10k rooms; measure fsync group commit latency distribution separately; measure fast vs durable mode.
- Fanout: commit → in-process hub → N open `Subscribe` streams (N=1k, 10k) over HTTP/2 loopback/LAN; report delivery p50/p99, CPU, memory per stream; verify room_seq gap rates at load; slow-consumer isolation.
- Auth: Argon2id hash/verify latency and concurrency cap behavior; login/TOTP/Session lookup p50/p99 (Kvrocks hit vs Postgres fallback); rate-limit overhead.
- Search: ParadeDB index upsert throughput/lag from WAL; sample BM25 query latency (index not on write path; writes must be unaffected when indexer stalls).
- Recovery: startup replay time with snapshot cadence; WAL replay MB/s; snapshot write pause (should be background, minimal impact).
- Session lookup microbenchmark; history read p50/p99 hot vs cold.
- Client size checks: Skip Lite AAB per ABI; Qwik initial bundle; Rune release binary.
- Targets in `01-architecture.md §7`; fix or document misses before M3 exit.

### 2.4 Security review checklist (M4/M5 exit)
- Auth: Argon2id params + rehash; generic errors + timing; lockout/rate limits; token hashing/redaction/rotation/revocation; passkey RP ID/origin/UV/counter; OIDC PKCE/state/nonce/iss/aud/exp/JWKS + linking; TOTP secret encryption/replay window/recovery single-use/step-up enforcement; OIDC state cookie attributes; CORS/Origin; CSP; TLS/HSTS; security headers; input validation; attachment MIME/size/presign scope; authz per room + Subscribe/GetPresence; secrets/config hygiene; no PII in logs; audit coverage.

## 3. Spike gates (timeboxed, before committing those clients)

### S1 — Skip Lite realtime + platform modules (mobile)
1. SwiftUI screen under Skip Lite on iOS sim + Android device.
2. Connect/gRPC from Skip-transpiled Swift (grpc-swift/connect-swift viability) and protobuf types, including **server-streaming** `RealtimeService.Subscribe` (one HTTP/2 channel for unary + stream).
3. Streaming `Subscribe` from Android build: verify HTTP/2 stream + reconnect + heartbeat handling under Skip; fallback bridged Kotlin streaming transport if needed (same proto contract).
4. Keychain/secure storage; ASWebAuthenticationSession/Custom Tabs + loopback OIDC exchange; passkey availability (platform WebAuthn or browser-assisted); APNs/FCM registration path; background/foreground lifecycle hook.
5. Measure release AAB size, startup, scroll perf.
- Pass: realtime + RPC + push registration work on Android without maintaining a hand-written Kotlin client. Fail: fallback to bridged Kotlin realtime module (documented) or revisit client choice.

### R2 — Rune desktop
1. Composer text input: IME, emoji, selection, clipboard, undo on Linux + Windows + macOS.
2. Virtualized 10k-message list scroll performance; image rendering.
3. File DnD from OS onto composer; reorder rows; verify Linux system DnD status (issue #171 known missing).
4. `tonic` unary + server-streaming `Subscribe` over HTTP/2 with TLS; protobuf decode; reconnect/catch-up.
5. OS notifications, keychain, single-instance, packaging/signing feasibility; passkey support path (system browser/WebAuthn or OS API) and OIDC loopback exchange.
- Pass: all core chat interactions workable; shell features implementable with reasonable effort. Fail: desktop falls back to Tauri/Qwik (documented revision) or Rune used only as experimental branch.

### W0 — Qwik + connect-web + Subscribe
- Already low risk; validate protobuf binary decode of stream frames over connect-web server-streaming, unary + stream multiplexed on one HTTP/2 channel, token flow in browser, WebAuthn API + virtual authenticator tests, CSP; confirm Qwik 1.x vs 2.0 RC choice.

## 4. Risks

| # | Risk | Impact | Mitigation |
|---|---|---|---|
| R1 | Zig gRPC/Connect server stack maturity (HTTP/2, streaming) | Zig extreme slips | Start with plain HTTP/2 gRPC/Connect implementation or C library/grpc-zig if viable; keep shared protocol conformance suite; Zig optional behind same clients |
| R2 | Rune pre-release; missing IME/DnD Linux/notifications/tray/updater | Desktop app blocked | Timeboxed spike; fallback Tauri/Qwik; pin Rune rev |
| R3 | Skip Lite/SkipUI limits; server-streaming + WebAuthn on Android via Skip | Mobile parity blocked | Spike S1 before UI freeze; narrow UI subset; bridging allowed; fallback Kotlin-only streaming module (same proto) |
| R4 | Auth abuse: credential stuffing, Argon2 CPU DoS, OIDC/passkey misconfig | Account takeover / core overload | Kvrocks rate limits + per-account backoff + Argon2 semaphore; generic errors; library-based WebAuthn/OIDC; external security review before public |
| R5 | Web token XSS (IndexedDB token) | Account takeover | Strict CSP, no third-party scripts, plain-text rendering/sanitization, refresh rotation, optional HttpOnly-cookie mode for web later if threat model demands |
| R6 | In-process hub: missed live events on crash or slow consumers; single-node fan-out ceiling | Missed live updates / memory growth | Bounded per-stream queues + slow-consumer disconnect; room_seq gap detection + GetHistory catch-up; periodic visible-room sync; no durable outbox needed for correctness; benchmark 10k streams |
| R7 | Retention/GDPR deletion in immutable WAL + search index | Compliance gap | Document; implement tombstone/anonymize + compaction/cold purge + search deletion before public launch |
| R8 | Single-node availability (core + Postgres/Kvrocks) | Downtime on deploy/crash | Documented v1 limitation; WAL recovery; Kvrocks loss tolerated (cache); multi-node shard ownership + replication later |
| R9 | Attachment abuse (malware, CSAM, huge files) | Legal/security | Size/MIME limits, presign scoping, virus scan hook adapter before CompleteUpload, abuse reporting flow before public |
| R10 | Scope explosion (3 clients + 2 cores + auth + realtime + design system) | Nothing ships | Milestone order; thin-slice parity; v1 feature freeze list; server first, Qwik, mobile, desktop last |
| R11 | Kvrocks/ParadeDB/RustFS ops weight in dev + prod | Setup friction / new failure modes | Single Podman Compose file, pinned images, healthchecks + migrations; Kvrocks non-truth (loss tolerated); ParadeDB off write path; RustFS S3-compatible so prod can use any S3 |

## 5. Open questions (need answers before M1/M2 coding)

1. OIDC provider list for v1 buttons (Google Workspace / Microsoft Entra / Keycloak / Auth0 / GitHub OIDC facade?) — generic discovery works, but display names/icons and first test IdPs need choosing. GitHub is OAuth2-only unless bridged.
2. Email change flow: v1 out of scope — confirm users cannot change email or add one (no RPC in proto).
3. Password breach check (k-anonymity HIBP) in v1 or post-v1?
4. Passkey + TOTP policy: v1 treats UV passkey login as satisfying MFA even when TOTP is enrolled — confirm.
5. Retention: default retention policy and cold offload target (S3 provider); account deletion timing.
6. Deployment target for staging/prod: single VPS with Podman Compose? external S3/SMTP vs bundled?
7. Qwik line: pin 1.x stable or start 2.0 RC?
8. Rune acceptance: if spike fails, fallback Tauri desktop or delay desktop entirely?
9. Skip Lite acceptance: bridging a Kotlin streaming module acceptable if Skip streaming path fails on Android?
10. Desktop OS priority (Linux dev first? Windows/macOS release order?).
11. Project/module name and repo host path (Go module path, proto package path placeholder in proto file).

## 6. Proposed repo layout (monorepo)

```
chat/
  proto/chat/v1/{chat.proto,events.proto}; proto/internal/log.proto
  buf.yaml, buf.gen.yaml
  design/{tokens.json, penpot/*.penpot or link, components/*.md}
  docs/...
  server/go/{cmd/core, cmd/migrate, internal/{api,auth,oidc,webauthn,sessions,hub,rooms,log,search,store,blob,mail,kv,config,limits}}
  server/zig/{build.zig, src/{...}}   # extreme core, same proto
  clients/web/       # Qwik
  clients/desktop/   # Rune (Rust)
  clients/mobile/    # Swift/Skip project
  deploy/{compose.yaml, proxy/Caddyfile, postgres/init.sql}
  gen/{ts,go,rust,swift}  # generated by buf
  tests/{e2e, load}
```

## 7. Definition of done (v1)

- Auth works end to end on web + mobile + desktop: email/password (verification, reset), passkeys (WebAuthn), SSO OIDC (PKCE + system browser), TOTP MFA + recovery codes + step-up, opaque session tokens (refresh, revoke, session list), Mailpit in dev.
- Password/email token hashing, Argon2id, TOTP secrets encrypted, recovery codes hashed single-use; no JWT; no raw tokens/secrets in logs.
- Text/attachment messages with optimistic send, ordering, idempotency, gap recovery converge across all clients under failure injection; attachments via RustFS presign.
- Forum channels: post feed (Top/New), nested comments (visual indent cap 4, max depth 8), votes, collapse/expand, tombstones, and optimistic post/comment/vote rollback verified on web slice per `docs/10` limits.
- Document pages: shared safe Markdown render + shared Markdown editor, explicit save with optimistic states, revision conflict detection/reload, unsaved-changes guard, no message events in doc rooms, verified on web slice per `docs/10` limits.
- WAL durability verified by crash tests; benchmark report committed with hardware specs and measured p50/p99.
- In-process realtime hub: `Subscribe` server-streaming fan-out, typing, presence (Kvrocks), user events, heartbeat, slow-consumer isolation, session-revoke stream termination; no client publish.
- ParadeDB metadata migrations + async BM25 `search_messages` projection working and rebuildable (Search RPC when exposed); Kvrocks cache/rate-limit/presence roles verified with loss tests.
- Design tokens generated to CSS/Swift/Rust; design lab + snapshot tests in CI; no raw color/size literals in UI; auth UX states theme-ready and accessible.
- Documented single-node limitations, runbook for restart/recovery/backup (WAL + Postgres/ParadeDB + Kvrocks + RustFS/S3 + secrets).
