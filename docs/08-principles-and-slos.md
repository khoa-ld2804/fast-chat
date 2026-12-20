# 08 — Product Principles: Trust, Reliability, Polish (Quality Contract)

Positioning: we don't sell features; we sell trust. Reliability is the primary feature. Every engineering decision is judged by: does this make the product more trustworthy, snappier, cleaner, lighter?

## 1. Non-negotiable promises (what users can rely on)

1. **No lost messages.** Durable mode: ack only after WAL fsync. The UI never shows "sent" unless server acknowledged committed; states are honest: `queued → sending → sent → delivered?` (delivered/read only if that guarantee exists).
2. **No silent failures.** Every failed action produces visible, actionable state (retry, offline indicator, error copy). No fake success, no dead spinners.
3. **Convergence.** After reconnect/background/network loss, every client reaches the same room state as the server (room_seq + GetHistory catch-up). Tested with fault injection, not assumed.
4. **Fast by construction, always.** Performance budgets hold on worst-case data (100k-message room, 10k members, huge attachments, 1000 unread rooms), not only on demo data.
5. **Clean, consistent UI.** One design system (DTCG tokens + Penpot specs). No raw literals. All states designed: loading/skeleton, empty, error, offline, slow network, permissions, destructive confirm.
6. **Lightweight.** No heavy SDKs, no tracking bloat, no unbounded caches. Clients stay in tens of MB; memory bounded by explicit caps.
7. **Data ownership & privacy.** Minimal data collection; no message content in analytics/logs; export; delete means deleted (tombstones + retention/compaction); transparent retention; no dark patterns.
8. **Honest status.** Plain communication during incidents; status page; postmortems for trust events; no hiding failures.

## 2. Reliability engineering

### 2.1 Durability / recovery
- Ack after fsync (durable mode default, non-configurable for normal product use; "fast" mode is benchmark-only or explicitly opt-in self-host flag).
- Crash tests in CI: `kill -9` at random points; acked messages must survive; unacked absent or deduped on retry (client_message_id).
- Snapshots + WAL; startup replay verified contiguously; corruption stops at last valid frame with alert.
- Backups: WAL + snapshots + Postgres/ParadeDB + RustFS/S3 + Kvrocks config (cache rebuildable, not backed up for truth); **tested restore** monthly (restore into fresh env and run verification script). Backup failure = P1.
- Auth truth = Postgres credential/session rows; Kvrocks loss is tolerated (reload sessions, fallback limits, fail-closed ceremonies); email verification/reset tokens single-use and hashed.
- Single-node v1 is an availability risk: mitigate with automated restart, on-disk fsync discipline, tested restore, fast RTO. Multi-node/replication is the next reliability milestone after core correctness — not a "later maybe".
- RTO/RPO targets: crash — RPO 0 for acked, RTO ≤ 30s replay; restore from backup — RPO ≤ 5m (WAL archive), RTO ≤ 1h (verify actual numbers).
- Multi-node plan: commit log replication (quorum) + Centrifugo shared Redis-protocol engine for cross-node realtime fan-out/presence/history (same binary Protobuf protocol + proto event bytes); revisit before claiming 99.9%.

### 2.2 Client reliability
- Idempotent retries for all writes; pending sends persisted locally, retried on reconnect in order.
- Every network transition handled: offline, online_no_realtime, reconnecting, degraded — visible subtly, never modal-blocking.
- Catch-up triggers: Centrifugo channel subscribed/ready (logical `StreamReady`), reconnect, foreground, visibility, gap, periodic visible-room sync.
- Never trust local clock/order; `room_seq` is the only order.
- Logout/session revoked: wipe local caches + in-flight state; clear message store.
- Offline read: cached rooms/messages readable; composer disabled or queued (bounded), clearly communicated.
- Appearance preferences: apply locally at once (no network wait); sync to server in the background (coalesced, optimistic `version` + `client_request_id`). Server is authority; other devices converge on next `GetPreferences` (foreground/settings open/conflict). Offline/errors keep the local setting and retry; a version conflict refetches and reapplies the pending snapshot only if still desired.
- Project management (implemented v1, PM0–PM1 scope as built; docs/13 §7): task/board edits apply optimistically with `base_version` + `client_request_id`; stale version → rollback + draft kept + calm "Show latest" conflict state (never silent overwrite); backend idempotency replays queued mutations with `client_task_id`/`client_comment_id` (web IndexedDB offline outbox/cache not yet implemented); `activity_seq` gaps trigger `SyncProject` (full snapshot + task refetch when compacted); access revoke handling and notification unread convergence via `UserEvent{NotificationSummary}` + `ListNotifications` (web notification UI currently unread badges only).

### 2.3 Observability & SLOs (v1 targets, measured continuously)

| SLI | Target (v1 single node) | Measurement |
|---|---|---|
| Write availability (SendMessage non-error) | ≥ 99.5% monthly (aim 99.9% after HA) | server error counters |
| Durable ack latency | p50 ≤ 1ms, p99 ≤ 10ms (local NVMe) | histograms per commit batch |
| Server receive → stream send | p99 ≤ 5ms | event timestamps |
| Realtime subscribe ready (connect + channel authorized + subscribed) | p95 ≤ 300ms, p99 ≤ 1s | Centrifugo + core authz timings |
| Session lookup | p99 ≤ 1ms (Kvrocks hit), ≤5ms (Postgres fallback) | histograms |
| Auth credential verify (Argon2id) | p95 ≤ 400ms under concurrency cap; excess `resource_exhausted/overloaded` retryable | histograms + counter |
| Message convergence online | p99 ≤ 1s | synthetic delivery probe |
| Reconnect after network restore | p95 ≤ 2s, p99 ≤ 5s | client telemetry (opt-in, no content) |
| Recovery RTO | ≤ 30s; RPO 0 acked | chaos test |
| Invalid/failed requests | < 0.1% unexpected 5xx | metrics + logs |
| Client crash-free sessions | ≥ 99.8% | crash reporting (opt-in, no content) |
| PM write ack (task/project/section/label/comment; implemented v1 target, not benchmarked, docs/13 §10) | p50 ≤ 15ms, p99 ≤ 100ms (local NVMe, single node) | RPC histograms |
| PM board/list/detail read (GetProject/ListTasks/GetTask, ≤500 tasks) | p99 ≤ 100ms | RPC histograms |
| PM board load (500 tasks, client + server) | p95 ≤ 300ms | opt-in client telemetry + server timings |
| PM write availability | ≥ 99.5% monthly | RPC non-error counter |
| PM project event delivery (commit → live subscriber) | p99 ≤ 1s | synthetic probe |
| PM conflict honesty | 100% stale `base_version` → `version_conflict`; 0 silent overwrites | contract/integration tests + counter |
| PM task search query | p95 ≤ 300ms (5s budget cap) | histogram |
| PM notification unread convergence across devices | p99 ≤ 2s online | synthetic/e2e probe |
| PM sync gap recovery (≤200-event gap) | p99 ≤ 1s | probe + counter |

- Alert on: fsync failures, replay anomalies, WAL lag, Centrifugo slow-consumer/disconnect/error spikes + publish failures, search indexer lag, auth failure/rate-limit spikes, email send failures, Kvrocks/Postgres/RustFS/Centrifugo health, RPC error budget burn, disk >80%, backup failures, restore verification failures; PM (proposed): `pm_publish_failures_total`, `pm_sync_gap_total` spikes, `pm_search_sync_errors_total`, notification backlog, rank rebalance storms, Postgres error budget burn.
- Structured logs with request id; no tokens/message text/task text/comment bodies; metrics per RPC/realtime connection + publish (PM metrics by method/code/reason only, no project/user/task ids); traces optional later.
- Status page + known-issues; incident postmortems stored in repo docs/incidents.

### 2.4 Change safety
- Docs-as-source-of-truth: `docs/` + `proto/` are the single source of truth for requirements, contracts, and design specs; spec changes land there before Penpot, the design lab, or client/server code.
- Proto contract: buf breaking check in CI; additive-only within v1.
- DB migrations forward + rollback tested (including ParadeDB extension/BM25 index DDL); zero-downtime patterns where possible; single-node v1 uses drain + fast restart documented.
- Release gates: unit + integration + fault injection + perf budgets + snapshot tests + security checklist (auth review checklist docs/05 §2.4, docs/12).
- Feature flags for risky UI changes; kill switch for new surfaces; rollback within one deploy.
- **Two cores, one contract:** Go stable core is the reference implementation; Zig extreme core implements the same protobuf contract but the same guarantees are required. Zig is user-facing only after it passes the shared conformance suite (wire bytes, errors, limits, ordering, idempotency), chaos/fault suite, soak test, and comparative perf benchmark on identical scenarios. Not "beta quality" — the gate proves equivalence. Untested builds never reach users. Native clients are preferred; Rune/Skip are spike-gated by the same polish/reliability bar.

### 2.5 Limit testing (performance to failure)

Not just "meets SLO" — measure where each core breaks and whether it fails safely.

- **Load ladder:** step throughput up (e.g., 1k → 5k → 10k → 20k msg/s and 1k → 10k → 50k concurrent Centrifugo connections/subscriptions) until saturation/error rate exceeds threshold. Report the knee: throughput at p99 ≤ 10ms, max sustainable rate, error mode at overload (`resource_exhausted`, no data loss, no unbounded memory).
- **Fair comparison harness:** identical hardware, identical protobuf contract, identical test scenarios (single hot room, 10k rooms, 100k-message history, 1k/10k subscribers, reconnect storm, mixed edit/delete/typing). Same load generator, same metrics. Run Go and Zig through the same suite; publish raw histograms, CPU, RSS, GC/runtime pauses, fsync batching stats.
- **Percentiles & tail:** p50/p95/p99/p99.9, success rate, retransmits; measure under CPU-constrained and disk-constrained runs (cgroup limits) to expose scheduler/GC/allocator behavior.
- **Correctness under load:** after each load run, verify every acked message exists exactly once, room_seq contiguous per room, all subscribers converged (hash of state), no WAL corruption; abort on any mismatch.
- **Soak & chaos:** 24h soak at 50–70% load with periodic random kill -9, fsync stalls, slow subscribers, Kvrocks/Postgres/Centrifugo restarts, disk near full; verify recovery and memory flatness.
- **Client limit tests:** Rune native (desktop + mobile targets): 100k-message room scroll frame times, 10k-room list, 1k unread, 100 msg/s flood INP, low-memory device, cold start, battery over 1h active; web same via throttled CPU/network. Native expected to win startup/scroll/memory; web budget enforced separately.
- **Artifacts:** every run saved under `bench/<date>/` (config, hardware, raw results, charts); regressions block merge when perf budgets break.

## 3. Snappy regardless of data — performance budgets

| Surface | Budget | Test fixture |
|---|---|---|
| Cold app start → interactive (cached) | ≤ 1s mobile/desktop, ≤ 2s web PWA cold | low-end device fixture |
| Room switch (cached room) | ≤ 100ms to show content; skeleton ≤ 16ms | 1000-room account |
| Room switch (cold room, first page) | ≤ 500ms p95 on 4G | 100k-msg room |
| Send → optimistic render | ≤ 16ms (next frame) | typist load |
| Scroll message list | 60fps (16.7ms frame), 120fps on capable; no jank | 100k messages, images, emoji |
| Composer keystroke latency (INP) | p75 < 100ms, p99 < 200ms | large room live updates |
| Live event apply | ≤ 4ms main thread; batched per frame | 100 msg/s flood |
| Memory per client | bounded: message window cap (e.g., 2k msgs/room active, 200 pinned rooms), total cap with LRU | soak test |
| Web initial JS (compressed) | ≤ 200KB gzip target (route-level), lazy-load rest | build report |
| Update/refresh busiest room | 100 msg/s flood keeps UI 60fps and input responsive | perf CI |

Rules: virtualized lists everywhere; no per-message component closures for whole list; images lazy, sized placeholders (no layout shift); batch event applies; avoid blocking main thread; background work off UI thread; local DB batching; cap local cache; paginate history upward; never load all rooms at once.

## 4. Clean, polished UI

- Design system: DTCG tokens (color/typography/dimension/motion) + Penpot flex/grid specs; component inventory ≤15; each component documented with anatomy, states, sizes, a11y labels.
- Every screen has designed: loading (skeleton, not spinner where possible), empty, error, offline, slow/retrying, permission-denied, destructive confirmation, success feedback.
- Copy: plain, calm, no jargon; consistent capitalization; errors say what happened + what to do; no blame.
- Motion: 100–200ms, purposeful, respects reduced-motion; no decorative animation.
- Typography/text: Markdown subset rendered through safe token pipeline (§1.7 docs/04: parser `html:false`, tokens → native nodes, no `innerHTML`; raw HTML/MDX/JSX never rendered) for messages, forum posts/comments, and document pages alike; linkify safely (`https://` accent link; `http://` visibly marked unsafe — warning icon + "Not secure", never accent; other schemes rejected); timestamps consistent, monospace/code styling, dynamic type / font scaling honored.
- Accessibility: WCAG AA contrast, labels/roles (VoiceOver/TalkBack), touch targets 44pt/48dp, keyboard navigation + focus rings on desktop/web, screen reader announcements for new messages (configurable); auth screens (sign-in, MFA, passkey, step-up, recovery codes) follow docs/12 §10 states and are keyboard/screen-reader operable.
- Platform-native chrome differences allowed; content area uses shared spec. No unilateral per-client redesign.
- Polish is DoD: snapshot tests + golden flows + device QA per release; visual bugs are release blockers, not backlog.

## 5. Lightweight

- Clients: no analytics SDKs beyond opt-in crash/telemetry; no embedded webviews on mobile; images compressed; bundle budgets enforced in CI (size-limit for web; Rune release binary per desktop OS + mobile target package size tracked).
- Server: bounded caches with explicit caps; one core process + Centrifugo (memory engine v1) + Postgres/ParadeDB + Kvrocks + RustFS/S3 (Mailpit dev only); shared cache in Kvrocks is TTL-bound and non-truth; no Scylla/Redis/further infra unless a measured need.
- Memory budgets explicit: session LRU cap, per-shard room state cap, Centrifugo connection/channel queue + history/presence caps configured at pin (max 4 connections/subscriptions per session), ceremony TTLs; eviction safe because truth is on Postgres/WAL; Kvrocks `maxmemory` + volatile-lru.

## 6. Trust-affecting edge cases to design now (not later)

- What happens when server is down: queued pending sends, clear offline bar, auto-retry, no duplicates.
- What happens on session expiry/revocation: silent refresh, else re-login with draft preserved locally; revoked sessions disconnect live Centrifugo connections immediately (+ best-effort `UserEvent{SESSION_REVOKED}`).
- Auth edge states: passkey unsupported context (non-HTTPS/non-localhost), lost authenticator → recovery codes/password reset/OIDC, OIDC provider down → retry only that button, unverified email → resend with cooldown, email enumeration impossible (always-generic copy).
- Editing/deleting: tombstone visible honestly ("message deleted"), edit shows "(edited)"; no hidden rewrites.
- Membership removal: channel disappears + local data purge policy documented.
- PM edge cases (implemented v1 backend/controller, web core; docs/13 §7–8): version conflict keeps draft + shows "Show latest"; offline queue bounded/coalesced per entity is target only (web outbox not implemented); deleted/inaccessible task link or `task_refs` renders "Task unavailable" with no title/stale snapshot leak; removed private-project access handling on `ProjectAccessChanged`/channel revalidation; 30-day soft-delete purge jobs deferred (schema + soft delete in place); tombstones honest in UI; error states never expose another project's existence (`not_found`, not `permission_denied`).
- Failed attachment upload: retry, no empty bubble; partial uploads cleaned up (TTL sweep).
- Abuse/legal: report/block surface minimal but planned before public; proactive moderation hooks later.
- Data export + account deletion: must actually delete from metadata, credentials/sessions, blobs, WAL (compaction), search index, and Kvrocks TTL entries; test end-to-end.

## 7. Scope rule

When choosing between a new feature and reliability/polish of existing flows, reliability wins every time. Feature freeze for v1: auth, rooms/DMs, text + attachments, edit/delete, read state, typing, presence, push notifications (mobile), design system. Everything else is post-trust. Project management (`docs/13`) is an additive, feature-flagged track, **implemented v1 at PM0–PM1 scope as built** (remaining gaps in docs/13 status + docs/14 §9), and must not weaken these guarantees or delay v1 reliability work; it inherits this quality contract (durable ack, honest conflicts, convergence, privacy, accessibility, lightweight).
