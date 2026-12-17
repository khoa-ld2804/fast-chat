# Chat — Technical Design (v1 draft)

Status: design draft + Qwik preview app in `clients/web`. Review open questions in `docs/05-delivery-plan.md` before production implementation.

**Source of truth:** docs in `docs/` + `proto/` are the single source of truth for requirements, contracts, and design specs. Update them before Penpot, the design lab, or client/server code.

## Stack (locked decisions)

| Layer | Choice |
|---|---|
| Auth handshake | HTTPS only: OAuth/OIDC (PKCE, system browser) + opaque session tokens. No JWT. |
| Writes / API | gRPC/ConnectRPC straight to core. One persistent HTTP/2 channel per client after login. |
| Realtime events | Centrifugo v6 (standalone, WS + Protobuf): fan-out, recovery, presence, typing. No client publish. |
| Core (stable) | Go 1.27.x |
| Core (extreme) | Zig 0.17.x, same protobuf contract |
| Web client | Qwik (Qwik City; connect-web; centrifuge-js) |
| Desktop client | Rune (Rust, GPU UI, pre-release) — needs spike |
| Mobile client | Swift/SwiftUI, one codebase iOS + Android via Skip Lite (transpiled to Compose) |
| Blobs | HTTPS presigned upload to S3-compatible storage; downloads via CDN |
| Design | DTCG 2025.10 tokens + Penpot flex/grid specs + snapshot tests |

## Reading order

1. `docs/01-architecture.md` — system parts, flows, adapters, deployment, budgets.
2. `docs/02-api-and-realtime.md` — auth handshake, RPCs, errors, Centrifugo wiring, channels, events, sync algorithm.
3. `docs/03-data-and-durability.md` — data model, WAL/group commit, ordering, idempotency, recovery, sizing.
4. `docs/04-clients-and-design.md` — shared client state machine, per-platform notes, local cache, design system enforcement, and the implemented preview app (`clients/web`).
5. `docs/05-delivery-plan.md` — milestones, verification plan, risks, open questions, repo layout.
6. `docs/06-diagrams.md` — Mermaid + ASCII diagrams: architecture, login, write pipeline, group commit, recovery, storage, client state machine, deployment, ER.
7. `docs/07-tech-choices.md` — ParadeDB/Scylla/Postgres/Kvrocks roles, deferred decisions.
8. `docs/08-principles-and-slos.md` — quality contract: trust, reliability SLOs, performance budgets, polish rules, lightweight rules.
9. `docs/09-testing-strategy.md` — test layers, fakes policy, frozen fixture DB template clones, CI cost controls.
10. `docs/10-limits-and-errors.md` — declared data limits, validation order, boundary rules, error taxonomy, client retry matrix.
11. `proto/chat/v1/chat.proto`, `proto/chat/v1/events.proto` — draft contract.

## Preview app

`clients/web` is a network-free Qwik 2 RC + Tailwind CSS 4 preview: `/` live workspace, `/design/` design lab (tokens, components, Forum / Teams / Cursor states specimens), `/templates/` six framed templates, `/cursors/` Cursor Studio. Eight themes (Discord / Slack / Linear / Mono × light/dark), Bricolage Grotesque + Geist + Geist Mono, live settings (radius, density, message layout, bubble style, language, send mode, motion, timestamps), custom cursor and scrollbars. Design artifacts: `design/penpot/chat-design-system.penpot` (52 pages / 560 components, built by `design/penpot/build_penpot.py`) and `design/penpot/build_penpot.py`. Details: `docs/04-clients-and-design.md` §4.

NOTE: docs 01–07 still describe the Centrifugo-based transport; superseded direction is in-process fan-out over gRPC server-streaming Subscribe (see memory / pending revision pass).

## Non-goals for v1

Voice/video calls, E2E encryption, federation/bridges (Matrix/Slack/Discord), bots/plugins runtime (webhooks only), search service, multi-region, multi-node core replication, moderation tooling, web push (desktop/mobile native push comes after core flows).
