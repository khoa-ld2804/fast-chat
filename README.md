# Fast Chat — chat, but fast

Working/showcase title for this technical design and preview (demo/portfolio only; not a trademark or business). The public design system remains **Chat Design System**.

Status: Go core + Qwik web product are live together in local dev. `cmd/core` + `internal/` implement the ConnectRPC surface (auth, sessions, workspaces, rooms, messages, reactions/pin, forum, documents, attachments, realtime grants) backed by Postgres/ParadeDB, Kvrocks, RustFS, Centrifugo, and Mailpit (`deploy/compose.yaml`). `clients/web` defaults to that real backend (ConnectRPC + Centrifugo binary Protobuf + presigned RustFS uploads); `VITE_CHAT_MODE=mock` keeps the deterministic network-free mock backend for tests/preview. Remaining gaps: forum post/comment editing RPCs, workspace member-list/invite management RPCs (client preview state), voice signaling, and server-side search RPC (client snapshot search is local). `clients/web` (Qwik) ships all routes, workspace rooms, auth/session UX, settings/security, i18n, and PWA static shell on proto-shaped contracts + browser mock backend (`src/core/api/**`, `src/data/api/**`, `src/data/auth/**`, localStorage persistence, simulated latency, version/conflict/idempotency semantics, realtime event bus; no network calls); ConnectRPC/gRPC + Centrifugo binary Proto swap stays deferred. One private monorepo `fast-chat` (showcase at GitHub `khoa-ld2804/fast-chat`): `clients/web` (Qwik), `clients/rune` (Rune native desktop + mobile from one Rust codebase, platform targets/adapters), `server/` (Go core; Zig later), `proto/`, `docs/`, `design/`/tooling. No split for now (shared proto/types/tokens, atomic cross-layer changes, simple CI); split later only when team/CI/permissions require. The public design system stays a separate public mirror/export (CC BY 4.0) — private app source stays closed. See `docs/11-frontend-architecture.md` §0. Review open questions in `docs/05-delivery-plan.md` before production implementation.

**Source of truth:** docs in `docs/` + `proto/` are the single source of truth for requirements, contracts, and design specs. Update them before Penpot, the design lab, or client/server code.

## Stack (locked decisions)

| Layer | Choice |
|---|---|
| Auth | Email/password (Argon2id) + passkeys (WebAuthn) + SSO OIDC (PKCE, system browser) + TOTP MFA with recovery codes and step-up; opaque hashed session tokens only, no JWT (`docs/12`). |
| Writes / API | ConnectRPC (gRPC + Connect + gRPC-Web) with protobuf binary straight to core over one persistent HTTP/2 channel per client. No REST/JSON API layer. |
| Realtime events | **Centrifugo** (Go, Apache-2.0; pinned release, memory engine v1) with binary Protobuf client protocol and raw proto-encoded `events.proto` payloads: room events, typing, presence, own-device user events; core publishes via Centrifugo gRPC server API after commit (async). Centrifugo owns subscriptions, heartbeats/reconnect, presence and short channel history; no client publish, no JSON protocol, no message broker in v1. |
| Core (stable) | Go 1.27.x |
| Core (extreme) | Zig 0.17.x, same protobuf contract |
| Web client | Qwik (Qwik City; `connect-web` for RPC + Centrifugo browser client binary Protobuf for realtime) |
| Native client | Rune (Rust, GPU UI, pre-release) for **both desktop and mobile** from one codebase (`clients/rune`), platform targets/adapters — needs spike |
| Blobs | HTTPS presigned upload to RustFS/S3-compatible storage; downloads via CDN |
| Data | Postgres + ParadeDB (metadata truth + `pg_search` BM25 async index), custom WAL/group-commit + snapshots (message truth), Kvrocks (sessions/rate limits/ceremonies cache; hot room state), RustFS/S3 (blobs); Mailpit dev SMTP |
| Local stack | Podman Compose: proxy, core, centrifugo, postgres/ParadeDB, kvrocks, rustfs, mailpit |
| Design | DTCG 2025.10 tokens + Penpot flex/grid specs + snapshot tests |

## Reading order

1. `docs/01-architecture.md` — system parts, flows, adapters, deployment, budgets.
2. `docs/02-api-and-realtime.md` — auth endpoints, RPCs, errors, Centrifugo binary Protobuf realtime, events, sync algorithm.
3. `docs/03-data-and-durability.md` — data model, WAL/group commit, ordering, idempotency, recovery, sizing.
4. `docs/04-clients-and-design.md` — shared client state machine, per-platform notes, local cache, design system enforcement, product frontend status (feature-complete against mock layer).
5. `docs/05-delivery-plan.md` — milestones, verification plan, risks, open questions, repo layout.
6. `docs/06-diagrams.md` — Mermaid + ASCII diagrams: architecture, auth flows (password/passkey/OIDC/step-up), Centrifugo realtime stream, write pipeline, group commit, recovery, storage, client state machine, deployment, ER.
7. `docs/07-tech-choices.md` — Centrifugo realtime, ParadeDB (metadata + BM25), Kvrocks (cache), WAL, RustFS, Mailpit, Scylla (deferred), Go dependency policy.
8. `docs/08-principles-and-slos.md` — quality contract: trust, reliability SLOs, performance budgets, polish rules, lightweight rules.
9. `docs/09-testing-strategy.md` — test layers, fakes policy, frozen fixture DB template clones, CI cost controls.
10. `docs/10-limits-and-errors.md` — declared data/auth/realtime limits, validation order, boundary rules, error taxonomy, client retry matrix.
11. `docs/11-frontend-architecture.md` — monorepo layout/split policy, product frontend architecture (pure core → Qwik adapters → pure views, auth/forum/documents/markdown/i18n, mock backend contracts), Rune/native parity contract (desktop + mobile), docs build-time pipeline, preview compile-out, efficiency rules, verification.
12. `docs/12-auth-and-security.md` — auth, sessions, MFA, SSO, passkeys, and security/privacy threat model.
13. `proto/chat/v1/chat.proto`, `proto/chat/v1/events.proto` — draft contract.

## Product frontend + local real backend

`clients/web` is the Qwik 2 RC + Tailwind CSS 4 product app, wired by default to the local Go core via ConnectRPC, Centrifugo binary Protobuf realtime, and RustFS presigned uploads (seeded demo account `alex@example.com` / `demo-password`). Set `VITE_CHAT_MODE=mock` for the deterministic browser mock backend (`src/data/api/**`, `src/data/auth/**`; localStorage `chat.mock.api.v1` / `chat.auth.v1`, simulated latency, version/conflict/idempotency semantics, realtime event bus, no network calls). Workspace covers text/voice/forum/document rooms (nested forum replies, shared Markdown editor + safe renderer, document revision conflict handling), 12 settings sections incl. Security (TOTP, recovery codes, passkeys, sessions, step-up), 6 locales (231 English keys; translated today: settings language/motion labels + design-lab specimens), and PWA static shell (`sw.js`/manifest/offline.html; static assets only, no API cache). `/design/` design lab (tokens, components, Forum / Teams / Overlays specimens; Cursor states hidden while the native pointer is active), `/templates/` six framed templates; `/cursors/` is a legacy preview route kept on disk unused (unlinked and unprefetched, still resolves 200). Ten web themes = 5 palettes × light/dark: Discord, Slack, Linear, Mono, Notebook (warm paper `#F6F1E7` / graphite `#1C1B19`, sage-green pencil accents `#41634B` light / `#91AD96` dark, subtle paper dots, wobbled radii, dashed borders only on messages + docs blockquotes, hard offset shadows, self-hosted OFL Patrick Hand + Caveat); other 4 palettes use Bricolage Grotesque + Geist + Geist Mono. Live settings (radius, density, message layout, independent own/other bubble styles, message/interface font sizes, language, send mode, motion, timestamps). All UI uses the native default pointer and native slim themed scrollbars (custom cursor runtime/studio and OverlayScrollbars are deferred/inactive legacy files, removing ~1.5 s/390 ms cursor-apply and ~1 s JS/890 ms overlay-scrollbar lag). Architecture: pure `core/{chat,settings,appearance,permissions,api,auth,forum,documents,markdown,i18n}` domain + tests, Qwik adapters/ports/mock backends in `data/`, pure view props + thin containers; Rune/native parity contract in `docs/11`. Design artifacts: live Penpot file `Chat Design System` (`design/penpot/chat-design-system.penpot` is a saved copy) still carries the original 4×2=8 theme boards (Discord/Slack/Linear/Mono × light/dark) with layout/responsive/variant/token pages; Notebook expansion in Penpot is pending/separate while live web/docs expose 10 themes. Edited only through Penpot MCP; `design/penpot/build_penpot.py` is the legacy seed generator and must not be run to regenerate the file. Current verification reports: 28 Node test files / 240 tests passing; Go suite 32 tests across 15 packages + live real-backend browser smoke (workspace switch, reactions, pin/unpin). Details: `docs/04-clients-and-design.md` §3–§4; `docs/11-frontend-architecture.md`.


## Non-goals for v1

Voice/video calls, E2E encryption, federation/bridges (Matrix/Slack/Discord), bots/plugins runtime (webhooks only), search UI/RPC (post-v1; the ParadeDB BM25 index pipeline is in v1), multi-region, multi-node core replication, moderation tooling, web push (desktop/mobile native push comes after core flows).
