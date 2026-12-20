# 09 — Testing Strategy (Go core first)

## 1. Verdict on "mock db e2e"

Mock DB e2e is the wrong default: it tests that handlers call mock methods in the expected order — i.e., it mirrors your implementation, breaks on refactors, and hides the bugs that actually bite: SQL mistakes, constraint violations, transaction isolation, `GREATEST`/upsert semantics, timestamp precision, `bytea` handling, migrations, connection pool behavior under concurrency. Least effort short-term, most effort when production breaks.

Use mocks/fakes in the right places:

| Test level | Store | Run time | Purpose |
|---|---|---|---|
| Unit | In-memory fake repos (hand-written, not generated mocks) | ms, no Docker | pure logic: validation, authz rules, state machines, error mapping, formatting, TOTP RFC vectors, Argon2 params, PKCE/nonce helpers, rate-limit math |
| Integration | **Real Postgres + ParadeDB** (testcontainers-go or compose service), real **Kvrocks**, real temp WAL dir, real **RustFS** container, real **Centrifugo** container | seconds | SQL, migrations/extensions/pg_search, constraints, transactions, WAL fsync/recovery, session cache/atomic token consumption, Kvrocks TTL/eviction, presign, search projection indexer, Centrifugo gRPC server API publish/authz calls |
| Contract | Minimal fake repos + generated Connect clients over `httptest` server; real Centrifugo container + binary Protobuf test client for realtime | seconds | proto wire behavior, error details, status codes, raw `events.proto` payload pub/sub decode, error mapping |
| E2E black-box | **Real core binary** + real Postgres/ParadeDB + real Kvrocks + real WAL dir + real RustFS + real Centrifugo + real Mailpit (or SMTP recorder) + fake OIDC IdP (real HTTP); no other mocks | tens of seconds | full user + auth flows (verification/reset email links, OIDC PKCE callback, TOTP, sessions), crash/restart, realtime Centrifugo fan-out/reconnect, convergence, search projection |
| Fault/chaos | Real binary subprocesses, random `kill -9`, fsync/disk fault hooks (build tag), slow consumers | minutes (nightly) | durability, idempotency, recovery, backpressure |
| Load/perf | Real binary, real Postgres not on hot path (metadata cached), real Kvrocks for sessions/limits, real WAL on NVMe, real Centrifugo | minutes | SLO + limit testing (docs/08 §2.5), Argon2 semaphore, Centrifugo fan-out |
| Fuzz | WAL frame parser, protobuf decode bounds, token parsing, history pagination, WebAuthn/OIDC JSON parsers, email/TOTP code parsers | seconds-minutes | corruption/crash/panic safety |

Rule: fakes for domain logic; real infrastructure for e2e and integration. Mock external vendors, not your database or filesystem.

## 2. Why real Postgres+ParadeDB, not SQLite/mocks

- Baseline is Postgres 18 + ParadeDB (`pg_search`, `pgvector`); SQLite dialect differences (types, `ON CONFLICT`, `GREATEST`, `bytea`, `timestamptz`, returning, BM25 DDL) create false confidence and dual-dialect maintenance. No SQLite adapter exists (docs/07).
- Testcontainers-go (or the Podman Compose stack) gives a real ParadeDB container in ~1–2s per suite; reuse one container across packages with a fresh database/schema per test (`CREATE DATABASE test_<n>` or per-test schema + `DROP`). Isolate parallel tests with a schema or a database each.
- Migrations (including `CREATE EXTENSION vector/pg_search` and BM25 index DDL) run against every integration/e2e test instance — catches broken migrations for free. Verify template-clone preserves the BM25 index (reindex in test setup if the pinned ParadeDB version requires it).
- Kvrocks, RustFS, Mailpit, and Centrifugo run as real containers in integration/e2e; unit tests use hand-written fakes only. Centrifugo image/config pinned to the release under test, memory engine, binary Protobuf protocol + gRPC server API enabled.

## 3. Real WAL, real fsync in tests

- WAL adapter writes to a temp dir; integration tests exercise segment rotation (small limit), CRC errors (truncate/flip byte), snapshot + replay, `fdatasync`.
- Fast tests can inject an fsync hook; durability tests use real `fdatasync` (temp dir on tmpfs/SSD).
- Property test: random sequence of appends/crashes (simulated truncation at random byte) → recovery must yield a valid prefix, never panic, never duplicate room_seq.

## 4. E2E harness (Go, black-box)

- Build `core` binary once in `TestMain` (or use `go run` cache), start with config pointing to test Postgres+ParadeDB, Kvrocks, temp WAL dir, RustFS bucket, real Centrifugo (memory engine, binary Protobuf protocol, gRPC server API, authz to test core), Mailpit (or in-process SMTP sink), and fake OIDC IdP (`httptest` implementing discovery, authorize, token, JWKS/userinfo; PKCE/state/nonce validated).
- Start on random loopback ports; wait `/readyz` (includes Centrifugo server API reachability).
- Use generated Connect clients directly in Go for unary RPCs, plus a real Centrifugo binary Protobuf-protocol test client decoding raw proto-encoded `events.proto` payloads. No browser needed for backend e2e.
- Helper "test client" simulating app behavior: sync engine rules (apply room_seq, buffer gaps, GetHistory catch-up, retry idempotent writes) — used to assert convergence between multiple clients.
- Fault injection hooks (env-gated): fail fsync after N, drop next Centrifugo publish, pause/drop realtime connection; plus real OS `SIGKILL` on subprocess for crash tests and Centrifugo container restart for reconnect/catch-up.
- Assertions on truth: read Postgres rows, read WAL files directly (parse), restart binary, check acked messages present exactly once, room_seq contiguous per room, unacked messages absent, sessions valid/revoked as expected.

Test list (must exist before M2/M3 exit):
1. login/register flows: RegisterEmail → Mailpit verify link → VerifyEmail → LoginEmail → GetMe; generic responses for existing/unknown email; refresh rotates token + grace window; logout revokes; LogoutAll; session list/revoke.
1a. Password reset: RequestPasswordReset (generic) → Mailpit link → ResetPassword revokes all sessions; expired/reused token rejected; ChangePassword step-up + rehash.
1b. Passkeys: Begin/Finish registration (step-up) + LOGIN discoverable assertion + STEP_UP; sign-counter regression rejected + cloned warning; UV=false rejected; max 10; last auth method cannot be deleted; ceremony consumed once/expired rejected. Browser e2e runs the same flows against a **Playwright virtual authenticator** (Chromium CDP `WebAuthn.enable`/`addVirtualAuthenticator`).
1c. OIDC: /start → fake IdP → /callback → one-time cta_ code → ExchangeAuthCode → session; PKCE verifier mismatch/state mismatch/nonce mismatch/audience mismatch rejected; verified-email auto-link rule; unverified collision requires link; link/unlink step-up; code reuse rejected.
1d. TOTP + recovery: enroll (confirm code), login challenge (TOTP within ±1 step), replay of used step rejected, 5 failures lock challenge, recovery code consumed once, regenerate invalidates old, disable requires step-up, step-up window 5 min enforced (`step_up_required`), password-only step-up rejected when TOTP enabled. RFC 6238/4226 test vectors in unit tests.
1e. Session hashing + cache: raw token never in Postgres/Kvrocks/logs; token_hash = SHA-256; Kvrocks loss falls back to Postgres; revoke tombstone blocks stale cache; rate-limit buckets (IP/account/login/reset/verify) enforce + return retry_after_ms.
2. CreateRoom/DM dedupe; ListRooms ordering/unread counts; Join/Leave; MarkRead monotonic clamp.
2a. OIDC HTTP endpoint safety: state cookie required, redirect_uri allowlist exact, unknown provider generic, provider down → retryable generic error.
3. SendMessage: ack has room_seq; duplicate client_message_id returns same message (no extra seq/event); concurrent sends across same room contiguous; across rooms independent.
4. Edit/Delete: new room_seq event; unauthorized rejected; history reflects; tombstone visible.
5. GetHistory: pagination upward/downward; after_seq gap fill; hot vs cold (after eviction/restart); limit bounds.
6. Centrifugo realtime: binary Protobuf protocol client connects/subscribes via core authz, receives raw proto-encoded room events, typing ephemeral, user events (read sync, membership changed, session revoked), presence events + `GetPresence` via Centrifugo presence; unauthorized/invalid room rejected (no partial); 4 connections/subscriptions cap; session revoke disconnects via server API (+ `SESSION_REVOKED` best-effort); no JSON protocol accepted.
7. Gap recovery: drop next Centrifugo publish (fault hook) then next event arrives → client detects gap, GetHistory fills, state converges hash-equal across clients.
8. Crash: kill -9 after acked writes → restart → all acked present, seq contiguous; kill -9 between WAL write and ack → message present (acked later via idempotent retry) or absent, no partial frame; recovery succeeds.
9. Slow consumer: subscriber paused/not reading → Centrifugo queue/backpressure config closes connection with `resource_exhausted/slow_consumer` (verify exact behavior at pin), writer + other clients unaffected, client reconnect + catchup converges.
10. Session cache invariant: revoke while Kvrocks cache has entry → immediate denial (tombstone) + Centrifugo connection disconnected (`SESSION_REVOKED` best-effort); cache miss loads Postgres and matches; Kvrocks restart reloads via read-through. Channel authorization rejects non-member rooms and invalid/revoked sessions (no JSON protocol accepted).
11. Attachments: CreateUpload → presigned PUT to RustFS → CompleteUpload (HEAD verify) → SendMessage with attachment → download URL; oversized/wrong type/expired presign rejected; orphan cleanup.
12. Rate limits: per-session message/typing limits; auth per-IP/per-account/per-email buckets; edge IP limits (unit/edge test); Kvrocks down → in-process fallback.
13. Auth HTTP endpoints: OIDC start/callback happy path, invalid state/error param, provider down; no dev-login endpoint exists; verify-email/reset links handled by SPA calling Connect RPCs.
14. Proto errors: codes + ErrorInfo reasons stable (incl. step_up_required fields); unknown fields tolerated.
14a. Search projection: message insert/update/delete → trigger-synced `search_messages` row; deleted hidden; Japanese/English BM25 query + cursor paging; rebuild path (and async WAL-tail indexer at scale-out).
15. Origin check / security unit tests: token redaction, CORS, allowed origins.
16. Project management (IMPLEMENTED v1, PM0–PM1 scope as built; docs/13 §12): project CRUD/visibility/members/roles + last-LEAD protection; board/list/task CRUD with `base_version` conflict + `client_request_id` replay/no-duplicate effects + `client_task_id`/`client_comment_id`; section delete-with-move + completion derived from section kind; label/checklist/comment/attachment/link caps and tombstones; rank moves concurrent editors + rebalance emits no spurious events; RBAC leak matrix (private project hidden from non-member across Get/List/Search/Sync/ResolveTaskRefs/events, `not_found` not `permission_denied`); `activity_seq` contiguous under concurrent commits; `SyncProject` gap fill + history compaction → full snapshot; dropped publish/core kill/Centrifugo restart convergence; member removal from private project revokes channel auth + `ProjectAccessChanged` + client cache purge; notification creation/dedupe/unread summary across sessions; message→task→share-to-room (`task_refs`) + inaccessible link/task redaction; task search trigger sync/delete/archive/rebuild + visibility filter; 30-day purge, audit rows, account-deletion anonymization; mock vs real contract parity; limits ladder.

## 4b. Frozen fixture DB lifecycle (template clone model)

You do not need a long-lived mutable DB. Use an ephemeral instance per run + a frozen seeded template + a clone per test:

1. **Run start (`TestMain` / `make e2e`):** start Postgres+ParadeDB, Kvrocks, RustFS, Mailpit (dev SMTP), Centrifugo containers; stop/remove containers (and their volumes/tmpfs) at the end → data gone automatically, no manual reset. Per test, Centrifugo memory state is isolated by fresh channel/user ids or container/process restart where needed.
2. **Build template once per run:** `CREATE DATABASE chat_template`; run all migrations; load `testdata/seed.sql` (or Go seeder with explicit deterministic UUIDs) containing frozen baseline fixtures: users, identities, sessions (token hashes for known opaque tokens), rooms, memberships, read states. Version-controlled; changes only when a new precondition is added. Template is never written to after seeding.
3. **Per test:** `CREATE DATABASE test_<n> TEMPLATE chat_template` (Postgres file copy, milliseconds; no active connections to template, so no need to allow connections — or `ALLOW_CONNECTIONS false`). Launch core binary with that DSN, a fresh temp WAL dir, fresh Kvrocks key prefix/db, fresh RustFS bucket, empty Mailpit inbox; random loopback ports. Run test; assert; drop database, remove WAL dir, clear Kvrocks prefix, delete bucket. Tests can run in parallel safely; each starts from identical frozen data.
4. **Run end:** close containers → everything discarded. No shutdown reset logic, no ordering dependence, no leftover state. A crashed run leaves nothing behind after container removal.
5. **Growing coverage:** adding a case = add seed rows for its preconditions + test + assertions. Tests don't mutate shared fixture rows (or if they do, they mutate their private clone). Large fixtures (100k messages) are generated programmatically by helper, not stored in seed.

Why not one shared mutable test DB: hidden test-order dependence, stale rows, flaky runs, manual reset scripts. Why not transaction-rollback per test: black-box e2e runs a real binary with its own connections and commits (WAL/streams/crash tests require real commits) — template clone gives isolation with real commits.

Store-level integration tests (not black-box) may use either template clone or `BEGIN … ROLLBACK` per test for speed. Fixture seed must never contain real user data or production secrets.

## 4c. Project management test plan (IMPLEMENTED v1, PM0–PM1 scope as built; docs/13 §12)

**As built (2026-12-19):** Go `internal/projects/{service,validation}_test.go`, `internal/search/tasks_test.go`, `internal/realtime/pm_test.go`; live backend API 155/155, attachment 14/14, Centrifugo binary Protobuf project channel 9/9; web `core/projects`, `data/projects` mock/remote mapping, `components/projects` UI helpers, realtime project-channel Node tests (37 files / 296 tests overall). Not yet automated: retention/purge sweeper + account-deletion anonymization jobs, 10k-task/100-subscriber load/perf ladder, full Playwright a11y/convergence matrix (screenshots only). Plan below remains the acceptance target:

- **Unit (fakes, no Docker):** validation/limits (docs/10 §3.13), RBAC/visibility matrix resolver, fractional rank generation + section rebalance, completion derivation from section kind, watcher/notification fan-out + dedupe, mention parsing, link resolution filtering, version/idempotency replay/key-reuse, cursor math.
- **Contract/proto:** `buf lint`/breaking; generated TS/Rust consistency; error-table rows asserted code+reason+ErrorInfo; unknown fields tolerated; `ProjectEvent`/`UserEvent` decode fixtures.
- **Integration (real Postgres+ParadeDB, no mocks):** migration `0008` forward; unique partial indexes; cascade + 30-day purge sweeper (sweeper job deferred); concurrent moves/two-client version conflicts; advisory-lock serialization; idempotency replay + 24h expiry; `activity_seq` gapless under concurrent commits; transactional notifications; RBAC SQL visibility across every read path (including private-project leaks); trigger-synced `search_tasks` create/edit/delete/rebuild; account-deletion anonymization; `pm_audit` rows; attachment bind/unbind + sweeper.
- **E2E black-box (Go harness + real Centrifugo):** multi-client happy paths; dropped publish → gap → `SyncProject`; core kill after acked PM mutation; Centrifugo restart; private-project removal → channel auth revoke ≤60 s + `ProjectAccessChanged`; notification unread sync across devices; create-task-from-message → share (`task_refs`) → `ResolveTaskRefs` redaction; conflict + retry same `client_request_id`; limits ladder; web mock-vs-real contract parity.
- **Perf/load/chaos:** 500-task board (20 sections) p99; 10k-task project list/filter pagination; 50 concurrent editors moving/updating tasks in one project; 100 subscribers on one project channel; `SearchTasks` latency; Postgres stop mid-write → no fake ack; publish blackhole; activity compaction → full snapshot; rebalance storm guard.
- **Web:** Node tests for pure PM core + mock/remote adapters (state machine, optimistic rollback, offline queue replay, conflict state, mapping); Playwright board/list/task detail/drag + keyboard move + a11y smoke; typecheck/lint/build gates; mock network-free assertions.
- **CI placement:** PM unit/contract/integration join existing `unit`/`integration` jobs; PM e2e joins `e2e`; perf/load/chaos join nightly `perf`/soak jobs; no separate duplicate workflow (same once-per-trigger mapping as §6a).

## 5. Shared contract suite (Go ↔ Zig)

- Single black-box test suite (Go test package) that takes a core base URL + deps config (incl. Centrifugo server API/authz + binary Protobuf client) and runs the e2e list; CI runs it against Go now and Zig once it exists (auth + realtime scenarios included).
- `buf breaking` + generated-code checks; golden wire fixtures for events/protobuf JSON only for debugging? (binary protobuf; test decoded equivalence).
- Zig must pass the same suite unmodified (no Zig-specific branches in tests).

## 6. CI jobs

1. `lint` — gofmt/vet/staticcheck, buf lint/breaking.
2. `unit` — `go test ./...` (no Docker), fast.
3. `integration` — real Postgres+ParadeDB + Kvrocks + RustFS via testcontainers/compose; `go test -tags=integration ./...`.
4. `e2e` — black-box binary tests; release build; includes crash tests.
5. `fuzz-short` — per PR (30s per target); longer nightly.
6. `perf` — nightly or on-demand benchmark harness; budget regression check on PR when hot path touched.
7. Nightly: soak/chaos/limit ladder.

## 6a. One owner per behavior (test once, at the right layer)

Each behavior is asserted in exactly one layer; duplicated assertions are removed.

| Behavior | Owner layer | Not repeated in |
|---|---|---|
| Validation, authz rules, error mapping, token parsing, rate-limit math, TOTP RFC vectors, Argon2 params/PKCE helpers | Unit (fake repos) | e2e per-field assertions |
| SQL correctness, constraints, races (unique DM room), MarkRead clamp, migrations/ParadeDB extensions, session hash lookup, email-token/recovery-code atomic consume, Kvrocks TTL/Lua buckets, search projection upsert | Integration (real Postgres/ParadeDB + Kvrocks) | e2e (one smoke max) |
| Wire codes, ErrorInfo reasons, stream framing/backpressure signals, WebAuthn/OIDC client fixture parsing | Contract (httptest) | e2e per error code |
| Passkey browser UX (virtual authenticator), TOTP enrollment/recovery/step-up UI, auth theme/a11y states | Playwright web e2e + snapshot | Go e2e (protocol only) |
| Send → WAL → ack → stream → peer applies; dedupe end-to-end; gap recovery convergence | E2E once per scenario | unit mock of same path |
| Crash/kill -9 acked survival; WAL recovery | E2E crash test | — |
| WAL frame corrupt/truncate/rotation | Unit/fuzz + integration | e2e |
| UI states/layout/tokens | Snapshot + bounds tests | e2e screenshots of all components |
| PM validation/RBAC/rank/notification/version+idempotency rules (implemented v1, PM0–PM1 scope as built) | Unit (fake repos) | e2e per-field assertions |
| PM SQL constraints/races/visibility/search trigger/idempotency table (implemented; purge-sweeper job tests deferred) | Integration (real Postgres+ParadeDB) | e2e (one smoke max) |
| PM sync gap/access-revoke/chat-glue convergence (backend/controller implemented; chat UI glue pending) | E2E once per scenario | unit mock of same path |

CI mapping that guarantees once-per-trigger: one workflow with concurrency cancel; build artifact once; tests split by Go build tags/packages (`unit`, `integration`, `e2e`) so sets are disjoint; PR gate runs the three Linux suites once; nightly runs only PR-excluded work (fuzz long, soak, chaos, perf ladder, multi-OS clients); job-level path filters skip unrelated surfaces. Don't add a second workflow re-running the same suite (e.g., PR + merge queue both running e2e — pick one owner).

## 6b. CI cost controls (GitHub Actions pricing as of Dec 2026)

- Private repos: GitHub Free includes $12/month compute (≈2,000 Linux 2-core min at $0.006/min; $18 on Pro/Team ≈3,000); ubuntu-slim $0.002/min, Linux arm64 2-core $0.005, Windows $0.010, macOS $0.062 (~10× Linux). Public repos: standard runners free. Included compute is a dollar pool since Oct 28 2026; each job rounded up to whole minutes.
- Go-only PRs never trigger macOS/Windows runners. Path filters: core/proto changes → Linux lint/unit/integration/e2e (incl. Centrifugo container); web paths → Qwik job; `clients/rune` paths → Rune desktop Linux job on PR, macOS/Windows/mobile target builds nightly or path-filtered release jobs; design tokens → codegen/snapshot checks. Docs-only changes → no test jobs.
- PR gate on Linux: lint + unit + integration + e2e (target ≤5 min total, one Postgres+ParadeDB+Kvrocks+RustFS+Mailpit+Centrifugo stack per job, template-clone DBs, Go build/test caches). macOS/iOS/Android Rune target jobs: nightly or Rune-path PRs only; heavy multi-OS matrix on schedule/release; perf/chaos/soak nightly.
- Cancel superseded workflow runs (`concurrency`), cache Go modules/build + Docker images, pre-push local `go test -short` hook. Rough cost: typical Linux PR run ~6 billed minutes ≈ $0.04; 30 PRs/month ≈ $1.10 — fits free included compute. Main cost risk is hosted macOS (~$0.31 per 5-min job); keep it scarce or run macOS/iOS Rune builds/tests on a local Mac/self-hosted runner.

## 7. Fakes policy

- Hand-written fakes in `internal/testutil` implementing small interfaces (`OIDCProvider`, `Mailer`, `PushProvider`, `BlobStore` if needed). No mockgen/expectation frameworks on core path; no asserting call order.
- Fake OIDC IdP = real HTTP server (`httptest` with discovery, authorize, token, JWKS; validates PKCE/state/nonce); SMTP test = real Mailpit container or in-process SMTP sink capturing messages; fake APNs/FCM = HTTP stub for later push milestone.
- Never fake: MessageLog, MetadataStore/ParadeDB, Kvrocks in integration/e2e, session cache (unit only), Centrifugo in e2e/contract (real Centrifugo container + binary Protobuf client + gRPC server API; unit tests may fake core's publisher interface), WebAuthn library verification (use fixtures/virtual authenticator).
- Browser auth tests: Playwright Chromium virtual authenticator (CDP) for passkeys; WebAuthn is unavailable on plain-HTTP non-localhost origins, so tests run on `http://localhost` or HTTPS.
- TOTP tests: fixed clock + RFC 6238/4226 vectors in unit tests; live e2e uses time-derived codes against real secret.

## 8. Web frontend test suite + real-world validation (current state)

- **Current suite (2026-12-19):** `clients/web` has **37 Node test files / 296 tests pass** (`node --test $(find src -name '*.test.ts' | sort)`). Coverage: pure core (`core/{api,auth,chat,appearance,forum,documents,markdown,i18n,search,projects}`) + data adapters/mock backends (`data/api` ChatApi mock with latency/version-conflict/idempotency/realtime bus, `searchMessages` keyword/Japanese/cursor/error tests, remote search hit mapping, PM `data/projects` controller/mock/remote mapping, realtime project channel, `components/projects` UI helpers, `data/auth` mock auth state machine incl. demo seed, forum/document storage, appearance settings, reactive helpers). Auth state-machine tests cover registration/login/MFA/TOTP/recovery/passkey limits/step-up/session caps/email-verify/reset/OIDC exchange against the mock auth backend; Passkey/WebAuthn virtual-authenticator Playwright tests above remain for the real backend.
- **Build/type gates:** `pnpm typecheck`, `pnpm lint`, `pnpm build` (prod, product settings stub) and `pnpm build:preview`; PM verification logs show `tsc --noEmit` pass, eslint 0 errors (24 warnings), preview build pass, and Playwright Chromium UI checks/screenshots in `/tmp/opencode/pm/web-ui/` (temporary evidence). Earlier Playwright integration smoke 47/47 production + 6/6 preview. Go: 21 `*_test.go` files across 12 internal packages (`go test ./...` rerun passes: 49 tests/18 reported packages), including PM `internal/projects` validation/RBAC/idempotency, `internal/search/tasks_test.go`, `internal/realtime/pm_test.go`, auth/workspace live e2e, search cursor/snippet tests.
- **Network boundary:** default real mode uses ConnectRPC/Centrifugo/presigned uploads against the Go core; `VITE_CHAT_MODE=mock` makes no network calls (only same-origin static asset/SSR document fetches, service worker static shell/assets/offline, route prefetch).
- **PM (IMPLEMENTED v1, PM0–PM1 scope as built; docs/13 §9, §12):** backend `internal/projects` validation/RBAC/idempotency/rank/search tests, live API 155/155 + attachments 14/14 + Centrifugo binary 9/9; web added Node tests for `core/projects`, `data/projects` (optimistic rollback, conflict, mock/remote mapping), `components/projects` UI helpers, `project:<id>` realtime channel (see §8 counts). Still open: retention/purge/account-deletion job tests, 10k-task/100-subscriber load/perf, full Playwright a11y/keyboard/convergence matrix (UI screenshots exist in `/tmp/opencode/pm/web-ui/`).

## 8b. Real-world multi-user E2E report (2026-12-19)

- **Report:** `/tmp/opencode/realworld/tests.md` + raw JSON `api-*.json`, `ui-*.json`, `mailpit-verify-email.json`, screenshots/logs in `/tmp/opencode/realworld/` (temporary artifacts outside the repo; live Go core + Postgres/ParadeDB + Kvrocks + RustFS + Mailpit + Centrifugo, Qwik preview, Playwright Chromium).
- **24 cases:** core flows pass end-to-end — seeded + new-user register/Mailpit verify/login (API + UI), multi-device sessions (10 cap), workspace select/switch persisted, multi-user messaging/edit/delete/reactions/threads/typing/presence/read state/pins, lazy reload, forum posts + nested comments depth 8 + votes/tombstones, document API optimistic conflict, BM25 search, mobile 390×844 smoke. Partial/fail/gaps: attachments lose `downloadUrl` after send (no preview, dead Download) and no content sniffing; zero-workspace new user lands on mock seed with preview-only workspace dialog; profile menu shows "Alex Kim" for maya / Edit profile local / no UpdateProfile RPC; fresh remote document rev ≤ 3 overridden by mock seed; mentions client-render only; active room not restored; API `ListRooms` unfiltered + 12 duplicate calls on switch; API `GetHistory` default window oldest not latest; DM labels relative to alex; mobile composer toolbar clips at 390 px; toast overlay intercepts clicks; reaction picker stays open; own edited row misses badge; room cap 200 enforced (alex at 493 loadtest rows → 429); hard-coded Tailscale WS URL in compose. Clean runs had 0 console/page errors/failed requests; expected 401/400 resource errors noted on register/verify only.
- **Latency (ms, observed):** API LoginEmail 68.7–128.3; SendMessage 7–44 (edit 7); CreateUpload 43.9, CompleteUpload 17; forum post 6–9, comments 4–8, votes 8; doc Get 2–8, Update 3–33; SearchMessages 38.7. Browser: UI login 3.0–3.2 s; workspace switch 1.7–1.8 s; reload 2.2–2.4 s; send→own row 33; WS delivery to second browser 39; edit propagation <1 s; doc save observed ~1.5 s wait.
- **Limits exercised:** attachment >25 MiB (`attachment_too_large`), bad type/filename; forum depth 9 (`max_depth_exceeded`); document 100,001-byte body (`document_body_too_long`); 10-session cap; 200-room-membership cap (`too_many_rooms`); idempotency same-id/reuse 409; 400/401/403/404 error matrix incl. non-member `room_not_found` and enumeration-safe login/register. Full capability labels: `docs/14-capabilities-matrix.md`.
