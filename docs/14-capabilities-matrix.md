# 14 — Capability Matrix (what Fast Chat actually supports today)

Snapshot: **2026-12-19** for the local-dev stack (`cmd/core` + `clients/web`); native Rune and CI rows updated **2026-12-21**. Describes what runs and what is
only designed, not the target roadmap. Contracts: `proto/chat/v1/chat.proto`, `events.proto`; behavior:
docs/02, docs/04, docs/10, docs/12, docs/13.

| Label | Meaning |
|---|---|
| **Supported** | Implemented, wired end-to-end, and covered by tests and/or the live real-world report |
| **Partial** | Implemented, but limited, not exercised live, has a known bug, or deviates from the contract |
| **Gap** | Expected/announced for the live product but absent today |
| **Specified-not-implemented** | Spec/design only, or non-usable scaffolding in progress |

Evidence keys: **RW** = live multi-user report `/tmp/opencode/realworld/tests.md` + raw JSON/screenshots in
`/tmp/opencode/realworld/` (2026-12-19, API + Playwright Chromium; temporary artifact outside the repo);
**proto** = checked-in `.proto` + precompiled `gen/go` and `clients/web/src/gen`; **code** = source path;
**tests** = existing automated suites (not re-run for this docs-only snapshot).

## 1. Platform, stack, clients

| Capability | Status | Evidence / notes |
|---|---|---|
| Go core, unary ConnectRPC over HTTP/2 | Supported | `cmd/core/main.go` registers Auth, Session, Room, Workspace, Message, Search, Forum, Document, Attachment, Realtime, Push, ProjectService; `/healthz`, `/readyz` (`internal/httpx/httpx.go:42–45`); RW API calls 1–24; PM live API 155/155. |
| Postgres + ParadeDB metadata/BM25 | Supported | `migrations/0001`–`0008`; trigger-synced `search_messages` + `search_tasks` (BM25, Lindera Japanese); RW BM25 search 38.7 ms with hits incl. edited text/reactions; live writes, sessions, idempotency, PM live 155/155 API + 14/14 attachment verified. `0008` is the PM schema (42 `ProjectService` RPCs + `SearchService.SearchTasks`). |
| Kvrocks cache / rate-limit / ceremonies | Supported | Session cache + ceremonies + rate limiter (`internal/auth`, `internal/ratelimit`); RW sessions/revocation and auth error behavior; direct cache-loss drills not in RW (Go live e2e covers core session paths). |
| Centrifugo binary Protobuf realtime | Supported (deployment caveat) | WS message/edit/delete/reaction/typing/presence/thread-count live (RW 7–12; WS delivery 39 ms); subscriptions and decode in `clients/web/src/data/realtime/**`. Caveat: compose embeds a fixed Tailscale WS URL `ws://100.117.199.126:58000/...` (`deploy/compose.yaml:86`), not host-relative. |
| RustFS presigned uploads | Partial | Upload path works end-to-end (RW 14): CreateUpload 7–43.9 ms, presigned PUT 200, CompleteUpload 7–17 ms, 25 MiB/type/filename limits enforced. Post-send preview/download broken (see Attachments). |
| Mailpit dev SMTP | Supported | Verification email with `/verify-email#token=...` link delivered and consumed in UI/API (RW 2–3; `internal/auth/mail.go`). Reset email uses same adapter (not in RW). |
| Qwik web real mode (default) | Supported | ConnectRPC + Centrifugo + RustFS by default (`clients/web/src/data/api/remote.ts`, `remote-auth.ts`, `data/chat/remote-bridge.ts`); RW browser flows across auth, messaging, forum, docs, search, mobile. Known defects listed in §10. |
| Deterministic mock mode (`VITE_CHAT_MODE=mock`) | Partial | LocalStorage mock API/auth/realtime bus, no network calls (docs/09 §8; 296 Node tests, incl. PM mock-backend/remote mapping). Real-mode UI still leaks mock/local state in a few paths: zero-workspace new user lands on mock seed, fresh remote document rev ≤ 3 overridden by mock seed, profile/workspace settings copy says browser-local (RW 4, 16, 21). |
| Precompiled protobuf bindings | Supported | Go (`gen/go/chat/v1/**`), Connect stubs, TS (`clients/web/src/gen/**`), events; no runtime codegen (`buf.gen*.yaml` checked in). |
| Workspace rooms: group/text, DM, forum, document | Supported | Core `RoomKind` GROUP/DIRECT/FORUM/DOCUMENT; room create/list/get/join/leave and DM dedupe (RW 6, 20; `internal/chat/rooms.go`, `membership.go`). |
| Voice rooms / calls | Gap | Qwik has mock/preview voice UI and seed (`components/chat/workspace/voice/*`, `core/chat/seed.ts`), but proto has no voice kind or signaling RPC; real mode maps `voice` → `GROUP` (`remote-bridge.ts:955`). Voice/video calls are v1 non-goals (README). |
| Rune native client (desktop + mobile) | Partial | `clients/rune` single Rust workspace (auth, messaging/upload, search, forum-docs, projects, settings, platform adapters) built against pinned Rune. Verified 2026-12-21: workspace tests/clippy exit 0, live Go core + Centrifugo e2e pass, Linux release bundle (`linux-dir`/`tar.gz`/`deb`), arm64-v8a release APK built + zipalign/apksigner/aapt2 checked. Not verified here: Windows/macOS/iOS builds, OS signing/store upload, emulator/device UI launch; push/passkey bridges are stubs (see `clients/rune/README.md`). |
| PWA static shell | Partial | `clients/web/public/{sw.js,manifest.json,offline.html}`; static shell only, no API cache/web push; not exercised in RW. |
| CI workflows | Partial | `.github/workflows/rune.yml` (lint + Linux/Windows/macOS/Android/iOS jobs, mirrored at `clients/rune/ci/github-platform-matrix.yml`); static checks ran locally, GitHub-hosted runs not verified. Go core + Qwik web remain un-gated by this workflow. |

## 2. Auth, sessions, security

| Capability | Status | Evidence / notes |
|---|---|---|
| Email/password register + Mailpit verify + login | Supported | RW 1–3: Register 200 `{}`, unverified login 400 `failed_precondition/email_not_verified`, one-time verify token, verified login 73.9 ms API / 3.0–3.2 s UI; duplicate register generic 200; login failures generic 401 `invalid_credentials`. |
| Password reset flow | Supported | `RequestPasswordReset`/`ResetPassword` (`internal/auth/service.go:470,511`), web adapter (`remote-auth.ts:412,419`), `/reset-password` route; Go tests. Not exercised in RW. |
| Resend verification / change password | Supported | Backend + remote-auth hooks (`service.go:426,560`; `remote-auth.ts:405,426`), Go tests; not exercised in RW. |
| Opaque session tokens, per-device sessions, refresh, revoke, logout all | Supported | `ct1_...` hashed in Postgres/Kvrocks; 10 active-session cap enforced (RW 5; excess logins evicted older sessions); `ListSessions`/`RevokeSession`/`RefreshSession`/`LogoutAll` implemented; web security settings. |
| Passkeys (WebAuthn register/login/step-up/list/delete, last-method guard) | Supported | `internal/auth/passkey.go` all RPCs; `remote-auth.ts` methods; Go live e2e + web mock auth tests + security UI cards. Requires secure context; not exercised in RW browser run. |
| TOTP MFA + recovery codes + step-up | Supported | `internal/auth/mfa.go`, `totp.go` (RFC vectors in `auth_extra_test.go`); `CompleteMfa`/`GetMfaStatus`/`BeginTotpEnrollment`/`ConfirmTotpEnrollment`/`DisableTotp`/`RegenerateRecoveryCodes`/`StepUp`; remote-auth + security settings UI. Not exercised in RW. |
| OIDC SSO (PKCE, redirect callback, link/unlink, identities) | Partial | Full flow code + Go live e2e + web callback screen, but only built-in development IdP (`internal/auth/oidc.go`: `dev` provider "Dev SSO", `/auth/oidc/dev/authorize`); no configured production IdP/discovery/JWKS support in code. Not exercised in RW browser run. |
| GetMe / own identity, email verified, mfa flag | Supported | API correct for all users (RW 1, 4); own-only fields per proto. |
| Edit profile (display name/handle/bio) | Gap | No `UpdateProfile` RPC (only `GetMe` + `Get/UpdatePreferences`). UI Edit profile is mock/local; RW 4 shows stale "Alex Kim" identity in other users' profile menu/footer (no UpdateProfile RPC; likely mock/local profile seed). |
| Appearance/preferences sync | Partial | `GetPreferences`/`UpdatePreferences` (version + `client_request_id`) implemented and remote transport exists (`preferences-transport.ts`); RW 4 notes settings copy "stored in this browser; no network request", and cross-device sync is not live-verified. |
| Rate limits / session cap / anti-enumeration | Supported | RW 5 (10 sessions), RW 24 (generic 401/403/404 errors); limits/rate-limit code in `internal/ratelimit`, `internal/chat/membership.go`; exhaustive rate-limit matrix not in RW. |
| Account deletion | Gap | Documented for later (docs/03 §6, docs/08 §6); no RPC/UI. |

## 3. Workspaces, rooms, messaging, realtime

| Capability | Status | Evidence / notes |
|---|---|---|
| Workspace list/select/switch, active workspace persisted | Supported (perf caveat) | RW 6: SelectWorkspace 200, persisted across reload, invalid id 404; switch takes 1.7–1.8 s and fires 12 duplicate `ListRooms` calls; token unchanged. |
| Workspace create/update/rename/delete RPCs | Partial | Backend + web `remote.ts`/bridge implement them; RW 21: zero-workspace remote user falls back to mock seed; "Create a workspace" dialog reads local-only and no remote onboarding/invite observed. `ListRooms` without `workspace_id` returns rooms across all workspaces (RW 6/limitation 10). |
| Workspace member list / invites / role management | Partial | Workspace metadata exposes role + `member_count`; roles enforced server-side. No member-list/invite/role RPCs; members/invite/role settings are client preview/local (README gap; proto WorkspaceService has no member RPCs). |
| Room create/list/get/join/leave, DM dedupe | Supported | Maya created Group/Forum/Document + DIRECT rooms in Chat; DM duplicate returns same room id (RW 20, 22); room cap 200 memberships/user enforced (alex at 493 loadtest rows → 429 `too_many_rooms`, RW 22). |
| Send message, idempotency key, optimistic reconcile | Supported | RW 7: SendMessage 7–44 ms; UI send→own row 33 ms; live delivery 39 ms WS; duplicate client_message_id returns same message, reuse conflict 409 (RW §2). |
| Edit / delete message + tombstone, policies | Supported | RW 8–9: edit 7 ms, non-author 403, deletion tombstone; allowed author or room owner; minor UI: own edited row lacks "EDITED" badge. |
| Reply/threads + thread count | Supported | RW 11: `reply_to_message_id`; thread panel send; live "1 reply | last HH:MM" count; replies not inline in channel by design. |
| Reactions (Unicode emoji, `mine`) | Supported | RW 10: toggle/add/remove + GetHistory aggregation; picker stayed open after picking (UX bug); built-in emoji only. |
| Pins | Supported | `PinMessage` desired-state (RW 13 API 200). No separate Unpin RPC; proto uses desired `pinned` flag. |
| History pagination / lazy room load | Partial | RW 18: reload 12 RPCs / 2.2–2.4 s; one `GetHistory` per opened room; active room not restored (reopens `general`). API `GetHistory` without `before_seq` returns the oldest window ascending, not latest; web sends `beforeSeq=lastSeq+1&limit=200` (RW limitation 8). |
| Typing indicator / presence | Supported | RW 12: `SendTyping` 2–4 ms, other browser sees "is typing…"; `GetPresence` returns active user ids. |
| Read state | Supported | RW 13: `MarkRead` 6–8 ms, `GetReadStates` matches; UI marks read on room open. |
| Realtime reconnect/gap catch-up | Partial | Realtime client + reconnect/catch-up code and Go live tests exist; RW verified live delivery + reload lazy-load, not dropped-event/convergence drills. |
| Mentions (`@handle`) | Partial | Client renders `@maya`/`@nobody` as mention spans only (RW 17); no autocomplete, existence validation, server mention field, notification, or Mentions badge change. |

## 4. Forum

| Capability | Status | Evidence / notes |
|---|---|---|
| Forum posts list/create/delete, idempotent `client_post_id` | Supported | RW 15: CreateForumPost 6–9 ms, retry same id; delete author 200, non-author 403; tombstones. |
| Nested comments depth 1–8 | Supported | RW 15: depth 1→8 accepted at 4–8 ms each; depth 9 rejected 400 `failed_precondition/max_depth_exceeded`; `ListForumComments` parent-child order correct. |
| Votes (UP/DOWN/NONE) + scores | Supported | RW 15: score/upvotes/downvotes, per-caller `my_vote`, clear vote, comment votes. |
| Forum post/comment editing | Gap | No update/edit RPCs in proto (`ForumService` only list/create/delete/vote); docs/05 gap list. |
| Shared emoji reactions on forum | Partial | Spec/docs/04 described reuse; RW 15 did not verify forum reactions; proto exposes `SetForumVote` only. Treat reactions-on-forum as unverified/client-dependent until checked. |

## 5. Documents

| Capability | Status | Evidence / notes |
|---|---|---|
| Document room read/edit, revision increments | Supported (API) | `DocumentService.GetDocument`/`UpdateDocument`; RW 16: get 2–8 ms, update 3–33 ms, revision increments. |
| Optimistic concurrency conflict flow | Partial | API correct: stale `base_revision` → 400 `failed_precondition/conflict` with `current_revision`; UI conflict banner + reload/keep draft works at rev ≥ 4 (RW 16). Bug: fresh remote doc rev ≤ 3 is swallowed by mock seed merge (`applyExternalDocument` expects incoming rev > local seed rev 3). |
| Body/title limits | Supported | 100,001-byte body rejected 400 `document_body_too_long` (RW 16); limits docs/10 §3.9. |
| Markdown editor + safe renderer | Supported | Shared `MarkdownEditor` + `SafeMarkdown` used in composer/forum/doc (docs/04 §1.7); RW forum/doc flows exercise; mobile toolbar clipping at 390 px (RW 19). |

## 6. Attachments

| Capability | Status | Evidence / notes |
|---|---|---|
| CreateUpload → presigned PUT → CompleteUpload | Supported | RW 14: presigned RustFS PUT 200, READY with `downloadUrl`, GET 200 byte-identical; text + image flows; UI pending/upload/send works. |
| Limits / validation | Supported (one reason mismatch) | >25 MiB 400 `attachment_too_large`, bad type `invalid_content_type`, bad filename `invalid_filename`; UI blocks >25 MB. Cross-user attachment id rejected 400 `attachment_not_ready` with misleading "not owned or missing" reason; content-type is not sniffed (`fake.png` accepted). |
| Preview / download after send | Gap | RW 14: `SendMessage`/`GetHistory` attachments omit `downloadUrl`; AttachmentCard renders `<img>` 0 times (placeholder only) and Download button is dead. Files only retrievable from CompleteUpload's short-lived URL. |

## 7. Search and discovery

| Capability | Status | Evidence / notes |
|---|---|---|
| `SearchMessages` BM25 (workspace-scoped, Japanese Lindera) | Supported | `internal/search/service.go`; RW 13: 38.7 ms hits with edited text/reactions; global ⌘K merges backend hits + local matches; Go search tests. |
| Forum/document search | Gap | No backend search for forum posts/documents; global search covers messages + local loaded/cached matches. |
| `SearchTasks` / task search | Supported | `internal/search/tasks.go` BM25 over trigger-synced `search_tasks` (title 2×, Lindera Japanese); visibility-filtered/paginated; live Japanese/English + pagination verified; web in-project search uses it. |
| Custom emoji / stickers / sticker packs | Specified-not-implemented | Docs/02/04 and docs/10 §3.10 describe RPCs/assets, but `chat.proto` has no custom-emoji/sticker RPCs or STICKER message kind; only built-in emoji picker/reactions exist. |

## 8. Push, notifications, scale-out

| Capability | Status | Evidence / notes |
|---|---|---|
| Push token register/unregister | Supported (storage only) | `internal/chat/push.go` stores/deletes per-user tokens (`PushService` wired in main); Go live e2e. No delivery pipeline. |
| Push delivery / web push | Gap (post-v1) | Docs/05 M7 deferred; no APNs/FCM/web-push sender. |
| Native Rune client | Partial | Rune Rust desktop/mobile workspace implemented; Android arm64 APK and Linux packages built/verified; other host builds and push/passkey bridges not verified — see §1. |
| Multi-node / scale-out / async WAL-tail indexer | Gap (deferred) | Single-node local dev; docs/05/07 scale-out deferred. |

## 9. Project management (IMPLEMENTED v1; PM0–PM1 scope as built)

| Capability | Status | Evidence / notes |
|---|---|---|
| PM v1 backend + realtime + search | Supported | `migrations/0008_project_management.sql`; `internal/projects/**` implements all 42 `ProjectService` RPCs + `SearchService.SearchTasks` (`internal/search/tasks.go`, BM25 title 2× + Lindera Japanese), RBAC/visibility, version conflicts, `client_request_id` idempotency, rank/rebalance, audit, activity/sync/notifications, links/attachments/task refs; `internal/realtime` `project:<id>` channels (≤50/session) with after-commit ordered publish; Centrifugo `project` namespace active (binary Protobuf 9/9); PM rate-limit policies; `SendMessage.task_refs`. Live API 155/155, attachments 14/14, `go test ./...` 49 tests/18 packages. |
| PM v1 web | Supported (listed gaps) | `/projects/` home + `?view=my` My Tasks; `/projects/[projectId]/` workspace views board/list/timeline placeholder/activity; filters/sort/search; task detail panel (title, Markdown description, priority, due, single assignee, labels, section, checklist, watch, links, attachments, comments); project/member settings; unread badges; mock/remote adapters + `project:<id>` realtime controller. 37 Node test files / 296 tests pass; `tsc`/eslint/preview build pass. |
| PM v1 partial/gaps | Partial / Gap | Web attachment flow is createUpload→completeUpload→bind without presigned PUT bytes or download/preview; internal link opens placeholder toast; `CreateTaskFromMessage`/`ResolveTaskRefs` wired in API/controller but not surfaced in chat message UI; no share-to-room UI (`SendMessage.task_refs` backend only); notification UI is unread badges only (no full inbox); settings member add uses user id/@handle (no directory picker). Retention/purge/account-deletion jobs (`docs/13 §8.4`) and 30-day sweep are not implemented; `PM_ENABLED` defaults off (`deploy/compose.yaml` enables it). |
| PM non-goals / deferred | Not in PM v1 | Milestones/roadmap, subtasks/dependencies, automation, time tracking, billing, Gantt, external integrations (`docs/13 §2/§15`). |

## 10. Evidence summary and known gaps

**Automated suites (counted 2026-12-19 working tree; rerun for this update):**
- Web: **37 Node test files / 296 tests pass** (`node --test $(find src -name '*.test.ts' | sort)`), covering core/api/auth/chat/appearance/forum/documents/markdown/i18n/search + PM `core/projects`; data mock backends/storage, PM controller/mock-backend/remote mapping, realtime project channel; `components/projects` UI helpers. PM tests: `core/projects/__tests__/projects.test.ts` (21), `mock-projects.test.ts` (5), `remote-mapping.test.ts` (3), `components/projects/__tests__/ui.test.ts` (10), `project-channel.test.ts` (2).
- Go: **21 `*_test.go` files across 12 internal packages** (`go test ./...` rerun passes: 49 tests/18 reported test packages), including PM `internal/projects/service_test.go` + `validation_test.go`, `internal/search/tasks_test.go`, `internal/realtime/pm_test.go`, auth/workspace live e2e, search cursor/snippet tests.
- Earlier reported browser smoke: Playwright 47/47 production + 6/6 preview (docs/09 §8); PM web UI verified via Playwright Chromium screenshots in `/tmp/opencode/pm/web-ui/` (2026-12-19, temporary artifact).

**Real-world report (RW, 24 cases, 2026-12-19):** core flows pass: seeded + new-user auth/verification, sessions, workspace switch, multi-user messaging/edit/delete/reactions/threads/typing/presence, forum posts/comments depth 8/votes/delete, document optimistic conflict (rev ≥ 4), search, mobile shell (no horizontal page overflow). Partial/fail/gaps observed:
1. Attachments not previewable/downloadable after send (no persisted `downloadUrl`; dead button; no content sniffing; misleading cross-user reason).
2. Zero-workspace remote user lands on mock seed; workspace create dialog is local/preview copy (no remote onboarding UI observed).
3. Profile menu/footer shows wrong identity ("Alex Kim") for other users; Edit profile is mock/local; no `UpdateProfile` RPC; settings UI claims local-only storage.
4. Fresh remote document rev ≤ 3 hidden behind mock seed; active room not restored on reload.
5. Mentions render-only; 12 duplicate `ListRooms` calls on workspace switch; API `ListRooms` unfiltered mixes workspaces; `GetHistory` default window is oldest not latest; seeded DM labels relative to alex.
6. Mobile 390 px composer toolbar clips ("Preview" cut, "List" wraps); toast overlay intercepts clicks; reaction picker stays open; own edited message misses badge.
7. Room cap: alex has 493 memberships (loadtest data) > 200 cap → 429 `too_many_rooms`; cap itself enforced as designed.
8. Deploy compose default Centrifugo WS URL was fixed to loopback `ws://127.0.0.1:58000/connection/websocket` (override with `CENTRIFUGO_WS_URL`; 2026-12-21); CI workflows now exist for Rune only (not Go core/Qwik).

**Observed latency (RW §3):** API LoginEmail 68.7–128.3 ms; SendMessage 7–44 ms (edit 7 ms); CreateUpload 43.9 ms / CompleteUpload 17 ms; forum post 6–9 ms, comments 4–8 ms, votes 8 ms; document update 3–33 ms; SearchMessages 38.7 ms. Browser: UI login 3.0–3.2 s; workspace switch 1.7–1.8 s (12 ListRooms); reload 2.2–2.4 s; send→own row 33 ms; WS delivery 39 ms; edit propagation <1 s; doc save UI ~1.5 s wait.

**Limits exercised in RW:** attachment >25 MiB/type/filename, forum depth 8 vs 9, doc body 100,001 bytes, session cap 10, room membership cap 200, idempotency same id/reuse conflict, auth/error codes 400/401/403/404/409/429.
