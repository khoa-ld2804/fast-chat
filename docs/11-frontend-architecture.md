# 11 — Frontend Architecture & Efficiency

Concise map of `clients/web` (Qwik 2 RC + Qwik Router SSR + Tailwind CSS 4): module boundaries, the pure core → adapter → view flow, the Rune/native parity contract (`clients/rune`: desktop + mobile from one Rust codebase), the docs build-time pipeline, the preview compile-out factory, and the efficiency rules that keep the preview network-free and snappy.

Working/showcase title for the preview: **Fast Chat** ("chat, but fast"); the public design system remains **Chat Design System**.

## 0. Monorepo layout & split policy

**Single private monorepo `fast-chat`, no split for now** (GitHub `khoa-ld2804/fast-chat` showcase). All first-party code lives in one repo so a solo/small team shares proto/types/tokens and makes atomic cross-layer changes with simple CI:

```text
fast-chat/
  clients/web/       # Qwik web preview/app (this document's paths are relative to clients/web/)
  clients/rune/      # Rune native desktop + mobile from one Rust codebase (platform targets/adapters)
  server/            # Go core (stable) + later Zig extreme under same proto contract
  proto/             # chat/v1 protobuf contract (RPC + realtime event payloads)
  docs/              # design/architecture docs (source of truth)
  design/            # tokens/Penpot/tooling; tooling builds tokens.css + tokens.rs
  deploy/            # Podman Compose, proxy, service config
```

- **Split later only when a real reason appears:** separate owning teams, CI time/release cadence conflicts (especially mobile release blocking web/core), or access/permission boundaries (e.g. publishing `proto` as a versioned package) — not folder tidiness.
- **Public design system stays separate:** published as a public mirror/export (tokens/design artifacts/docs, CC BY 4.0) with fresh history; private app/backend source stays closed.
- **Native client = Rune for both desktop and mobile:** one codebase, platform targets/adapters; no separate second native client or per-platform Swift token output. Realtime integration uses Centrifugo binary Protobuf publications with shared `events.proto` payload types; RPC uses ConnectRPC/gRPC.
- This preview remains network-free with deterministic fixtures; the production integration points above do not change preview module boundaries or compile-out rules.

## 1. Module boundaries & hierarchy

Paths below are relative to `clients/web/`:

```text
src/routes/**                 thin route entries: compose + DocumentHead only
src/components/**             pure view props (*View, *PanelView) + thin wrappers/containers
src/core/{chat,settings,appearance,permissions}/**  pure framework-agnostic domain + node tests (no Qwik/JSX/DOM)
src/data/{chat,settings,appearance,permissions,preview}/**  Qwik adapters, browser ports, root engines, fixtures
src/lib/**                    docs/prefetch helpers, pure fixtures + compatibility shims for old imports (no JSX)
src/preview/**                preview-only implementation + production stubs
src/styles/**, global.css     shared tokens/themes (palettes, notebook, appearance; cursors.css legacy deferred) + docs prose CSS
```

- **Routes.** `/` renders `<Workspace />`; `/design/`, `/templates/`, and the legacy `/cursors/` route are preview-only routes compiled out of production; `/docs/` and `/docs/[slug]/` render `<DocsShell />`. Routes contain no business logic. `/cursors/` remains on disk unused, still resolves 200 in preview, but is unlinked and absent from `PREFETCH_PATHS`; custom cursor runtime is deferred/inactive.
- **Workspace: pure core → Qwik adapter → pure view.** `src/core/chat/` is framework-agnostic (no Qwik, JSX or DOM imports): `ChatContext` (`context.ts`), typed `ChatEvent` union + synchronous emitter (`events.ts`), injectable `ChatPorts` for clock/scheduler/url/clipboard (`ports.ts`), deterministic fixture-to-domain mapping (`seed.ts`), selectors + `selectChatView` (`selectors.ts`), and the pure action/reducer store `createChatStore` (`store.ts`). `src/data/chat/qwik.ts` (`useChatWorkspace`) instantiates the store with browser URL/clipboard ports, mirrors `getView()` into a serializable `ChatWorkspaceViewData` snapshot, subscribes to store events, handles `popstate`/keyboard listeners, and wraps store actions as QRL callbacks. `Workspace.tsx` is a thin container (adapter + `SendModeContext`); `WorkspaceView.tsx` takes view data + callbacks only. Feature markup stays in `components/chat/workspace/{sidebar,messages,composer,thread,channel,search,voice}/` plus top-level `Sidebar`, `MessageList`, `Composer`, `ThreadPanel`, `ChannelPanel`, `SearchOverlay`, `VoiceStage`, `WorkspaceRail`; `primitives/` keeps shared chat types/helpers/small pieces; component-local UI state stays local.
- **Pure views & containers (`components/**`).** Pure view files (`WorkspaceView`, `*PanelView`, `*View`, `DocsTopbarView`, `LabPalettesView`) accept plain props/callbacks and own their markup + co-located Tailwind classes; thin Qwik wrappers/containers bind persisted stores, signals and QRL actions. This view contract is what Rune/native clients port (see §2). Legacy `CursorStudioView`/`CursorStudio`/`LabCursorStates` stay on disk unused/deferred while the native pointer is active.
- **Core modules.** `core/settings/{types,normalize}.ts` — per-user profile/notifications/privacy/advanced defaults + validation; `core/appearance/{design,theme,send-strategy}.ts` — appearance settings, normalization, independent bubble/font-size options, 5-palette theme metadata, send-key strategy; `core/permissions/` — roles, permission checks, mutations, seed, validators. Node tests live under `core/**/__tests__/`.
- **UI primitives (`components/ui/`).** `Button`, `Input`, `Dialog`, `Switch`, `Tabs`, `SegmentedControl`, `Dropdown`, `Toast`, etc. are domain-agnostic and never import chat mock data. `cx.tsx` centralizes class composition + `focusRing`. Lab views such as `LabPalettesView` keep pure props alongside a thin `LabPalettes` container; `CursorStudio`/`LabCursorStates` are legacy deferred files not rendered by `/design/`.
- **Settings (`components/settings/` + `core/settings/` + `data/settings/`).** `sections.ts` is the single metadata registry for the Personal and Workspace groups (labels, descriptions, icons, search keywords); `dialog/` holds the shell/nav + `sectionLoader.ts` (account eager, every other section lazy-imported per chunk and preloaded on hover/focus); `controls/` holds appearance controls (incl. `TypographySection`, independent own/other `BubbleSection`; `CursorSection` is legacy/deferred and removed from `SettingsControls` groups); `personal/` and `workspace/` hold `*Panel` wrappers + pure `*PanelView` components; `profile/` holds account-menu panels. Pure settings types/normalization live in `core/settings/`, browser persistence + `useSettings()` in `data/settings/qwik.ts`, RBAC/overrides in `core/permissions/` + `data/permissions/`; legacy `lib/settings/` and `lib/permissions/` are compatibility shims. Production builds alias `~/preview-settings` to `src/preview/settings/stub.tsx`.
- **Data, ports & pure logic (`data/`, `lib/`).** `data/appearance/` holds browser persistence and controllers (`theme.ts`, `design.ts`, `controls.ts`, `qwik.ts`, root engine `root-engines.tsx` exporting only `DesignThemeEngine`); browser ports wrap URL/history, clipboard, scheduler/timers, storage/events (`localStorage` + `CustomEvent` + `storage` listeners) while core defaults are Node/SSR-safe (clock + timers; URL/clipboard no-ops unless injected). Deterministic, network-free mock data lives in `lib/mock/` (users, rooms, messages, workspace, audit, barrel `index.ts`) as pure TS fixtures for `core/chat/seed.ts` + permissions seeds; `data/preview/fixtures.ts` holds design-lab preview people. Build helpers stay in `lib/` (send behavior, room loading, view transitions, prefetching, docs build/search). Legacy/deferred files remain on disk unused: `lib/cursor/**`, `CursorTheme`, `CursorMotion`, `CursorStudio`, `LabCursorStates`, `OverlayScrollbars`, `/cursors/` route, `styles/cursors.css`, `public/cursors/`; runtime uses the native default pointer and native themed scrollbars. Cursor settings/domain (`core/appearance/cursor.ts`, `data/appearance/cursor.ts`, `chat.cursor.v2`) also remain legacy/deferred, not wired into Settings. `lib/settings/`, `lib/design.ts`, `lib/theme.ts`, `lib/permissions/` are compatibility shims re-exporting `core/**` + `data/**`; new code imports `core`/`data` directly. Helpers are SSR-safe: no DOM access at module top or during render.
- **Preview compile-out factory (`src/preview/`).** Two stable contracts (`runtime/contract.ts`, `settings/contract.ts`) have matching `preview.tsx` (real implementation) and `stub.tsx` (no-op) modules. `vite.config.ts` aliases `~/preview-runtime` and `~/preview-settings` by build mode, mirrors routes into `.qwik/routes-prod` without preview routes, excludes preview sources from Tailwind scanning, and strips preview cursor assets from production output. Production JS/CSS therefore carries no preview implementation.
- **Root shell (`root.tsx`).** `useQwikRouter`, head fallback, critical canvas CSS for first paint (incl. Notebook `#1C1B19`/`#F6F1E7`), inline appearance boot script (theme/palette + design attrs + font-size CSS vars), conservative Speculation Rules, `PreviewRuntime` (preview mounts only `<DesignThemeEngine />`; no cursor runtime, no `OverlayScrollbars`), `RoutePrefetch`, `RouterOutlet`. Global scrollbars are native slim themed (`scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--border-strong) 75%, transparent) transparent`) with no JS overlay/scroll/pointer observers.

## 2. Core ↔ adapter flow & Rune/native parity contract

```text
UI view props + callbacks (components/**/*View*.tsx)
  → Qwik adapter (src/data/**): QRL wrappers, browser ports, storage/custom-event sync
  → pure core actions/events (src/core/**): dispatch(ChatEvent) / actions, reducer + ports
  → context + selectors: ChatContext → selectChatView → serializable ChatView / view data
  → view projection (data/chat/qwik.ts) → WorkspaceView / *PanelView props → DOM
```

- **Ports.** Core never touches browser globals. `ChatPorts` injects `clock` (epoch + formatted label), `scheduler` (`setTimeout`/`clearTimeout`), `url` (`getHref`/`replaceHref` for `?settings=` deep links and queries), and `clipboard` (`writeText`); defaults are Node/SSR-safe. Core defaults are Node/SSR-safe (clock + timers; URL/clipboard are no-ops unless the host injects adapters). Browser storage/events stay in `src/data/**` (`localStorage`, `CustomEvent`, `storage`/`popstate` listeners, root attribute/variable writes).
- **Persistence schema/keys/tokens.** Active: `chat.settings.v1` (`chat:settings-change`); `chat.design` (`chat:design-change`); `chat.mode` + `chat.palette`; `chat.workspace.v1` (`chat:workspace-change`) + `chat.preview.role` (`chat:preview-role-change`). Root contract: `html.dark`, `data-palette` (`discord|slack|linear|mono|notebook`), `data-radius`, `data-density`, `data-messages`, `data-bubbles-mine`/`data-bubbles-other` (plus legacy mirrors `data-bubbles`/`data-bubble-mine`), `data-send-mode`, `data-motion`, `data-timestamps`; CSS vars `--font-size-message`, `--font-size-ui`, `--ui-font-scale` plus semantic palette tokens (`--surface-*`, `--border-*`, `--text-*`, `--accent*`, bubble/status). Legacy/deferred (inactive): `chat.cursor.v2` (`chat:cursor-change`; legacy `chat.cursor` migration), cursor root attrs `data-cursor-motion`/`data-cursor-frame`, and `--cursor-*` vars.
- **Rune/native parity contract.** Rune (`clients/rune`, one Rust codebase targeting desktop + mobile via platform adapters) implements the same pure core contract — `ChatContext` state shape, `ChatEvent` union/action semantics, selectors/view projection, persistence schema/keys, root design tokens (generated `tokens.rs` from the same DTCG source as `tokens.css`), and view props contract (plain data + callbacks). Rune swaps the Qwik adapter for native adapters (ConnectRPC/gRPC RPC client, Centrifugo binary Protobuf realtime client with raw `events.proto` payload types, clipboard, keychain/secure storage, timers, URL/deep links, platform push/notifications) and copies the pure view markup/spec and co-located Tailwind class semantics from `components/**/*View*.tsx`, with no UI styling split away from the view. No code generator for view code: parity is maintained by shared contracts, fixtures, core node tests and snapshot/parity checks.

## 3. Docs build-time pipeline

Docs pages are statically rendered in Node; the browser never parses markdown.

```text
repo markdown/proto files
  → lib/docs-sources.ts      manifest: slug, source, group, title, kind
  → lib/docs-render.ts       Node-only marked renderer + code page renderer
  → lib/docs-plugin.ts       Vite plugin, caches render, serves virtual:chat-docs
      ├─ SSR env            metadata + search rows + pre-rendered HTML by slug
      └─ client env         metadata + search rows only (no HTML, no marked)
  → lib/docs/registry.ts     nav groups, slug resolution, neighbors
  → lib/docs/search.ts       pre-built search rows, scoring, highlight tokens
  → components/docs/*        DocsShell, Topbar, SearchPanel, Nav, Toc, Pager, Drawer
```

- **Single render, single copy.** `marked` renders each source once per build in Node (`gfm`, tables, task lists, anchors, heading dedupe, internal `.md` link mapping, external link hardening, network image chips, diagram-source note, frontmatter stripping, copy buttons). SSR receives one HTML string per page keyed by slug; the client virtual module exports `DOC_PAGE_HTML = {}`.
- **No Qwik state duplication.** `DocsShell` resolves the page non-reactively for the SSR document (all docs links are native `<a>` anchors). The rendered HTML lives only in the DOM/body, never inside `qwik/state`, so SSR payloads stay close to the source markdown size.
- **Compact client metadata.** Only page metadata + h2/h3 outline + compact search rows (page index, heading index, pre-lowercased haystack, order) ship to the client. Hits, hrefs, and TOC views are derived from metadata on demand; TOC uses slices of `outline`.
- **Dev cache + invalidation.** The plugin caches render results; changing any tracked source clears the cache, invalidates `virtual:chat-docs` in every Vite environment, and triggers a full reload. `virtual:chat-docs` is typed in `lib/docs/virtual.d.ts`.
- **Native navigation.** Sidebar, pager, search hits, and logo are plain anchors: full SSR navigations, no router interception, prefetch warms documents on idle/intent.

## 4. Design tokens & CSS-driven preferences

- **Style policy.** Tailwind utilities are co-located in TSX views; shared tokens/themes live in `styles/palettes.css`, `styles/notebook.css`, `styles/appearance.css` (+ `styles/docs.css` and `global.css` base). `styles/cursors.css` and `preview/runtime/cursors.css` remain legacy deferred files. No per-component CSS files.
- **Palettes (10 web themes = 5 palettes × light/dark).** `styles/palettes.css` is the raw color source for the original 4 shared palettes — Discord, Slack, Linear, Mono × light/dark. `styles/notebook.css` adds the 5th palette (Notebook: warm paper `#F6F1E7` light / graphite `#1C1B19` dark, sage-green pencil accents — light `--accent #41634B`, hover `#35533D`, soft `#E4ECE4`, border `#5E7C6A`, text `#365A42`, focus `#42654E`, `--bubble-mine-bg #4F755B` with ivory `#FCFBF6` text; dark `--accent #91AD96`, hover `#A5BEA8`, soft `#2A352D`, border `#7B947F`, text `#C8D9CB`, focus `#9CB6A0`, `--bubble-mine-bg #91AD96` with `#121913` text; blurb "Warm sketchbook paper, graphite ink and sage-green pencil"; swatches green). Subtle dots `rgba(42,39,34,.08)` light / `rgba(255,255,255,.045)` dark, wobbled radii, hard offset shadows, self-hosted OFL Patrick Hand + Caveat in `public/fonts`; scoped strictly to `html[data-palette="notebook"]` so Discord/Slack/Linear/Mono stay untouched. Borders are moderate: dashed borders only on Notebook message bubbles and docs blockquotes (the broad Tailwind `.border*` override and docs dashed group are removed, as is the old `.osb-thumb` rule); contrast passes 39/39 pairs per mode. Components use semantic vars only (`--surface-*`, `--border-*`, `--text-*`, `--accent*`, status, bubbles). Penpot artifact note: the live `Chat Design System` file still has the original 4×2=8 theme boards; Notebook expansion in Penpot is pending/separate while live web/docs expose all 10 themes.
- **Cursors (deferred/inactive).** All UI uses the native default pointer. `preview/runtime/preview.tsx` renders only `<DesignThemeEngine />` (no `cursors.css`/`CursorTheme`/`CursorMotion` import), `/cursors/` is not in `PREFETCH_PATHS`, Settings removes the cursor group/`CursorSection` and pointer card, and `/design/` hides the Cursor states nav/section/`LabCursorStates`; legacy `/cursors/` route remains on disk and resolves 200 in preview unlinked/unprefetched. Legacy custom art (`design/cursors/gen-cursors.py`, palette pointer families × light/dark × 4 states × 3 sizes = 120 PNGs in `public/cursors/`, generated `styles/cursors.css`, `lib/cursor/**`, `CursorTheme`/`CursorMotion`/`CursorStudio`/`LabCursorStates`) is kept for later. Legacy prefs (`CursorSettings`, `chat.cursor.v2`, `chat:cursor-change`) remain in core/data but are not applied. Disabling custom cursor apply and overlay scrollbars eliminates trace lag (~1.5 s / 390 ms blocks from cursor apply; ~1 s JS / 890 ms layout from overlay scrollbars).
- **Root attributes/vars.** Appearance preferences are written as root attributes/classes/vars: `html.dark`, `data-palette`, `data-radius`, `data-density`, `data-messages`, `data-bubbles-mine`, `data-bubbles-other` (+ legacy `data-bubbles`, `data-bubble-mine`), `data-motion`, `data-timestamps`, `data-send-mode`, and `--font-size-message`, `--font-size-ui`, `--ui-font-scale`. CSS selectors implement layout/theme variants without per-message JS branches. The preview boot script paints stored theme/palette/design attrs + font-size vars before body parse to avoid flashes; `DesignThemeEngine` reconciles after load, syncs cross-tab, and cleans up root attrs/vars on unmount. No active cursor attrs/vars are written.
- **Typography & CSS settings UI.** Message text reads `--font-size-message` (11–18px, step 0.5, default 13.5); UI text sets `--font-size-ui` (12–16px, step 0.5, default 13.5) plus `--ui-font-scale` (UI size / 13.5). `styles/appearance.css` scales the Tailwind text utilities (base + `max-sm`/`max-md`/`sm` variants) by `--ui-font-scale` so settings/UI font size changes apply through CSS without JS layout branches.
- **Docs prose** (`styles/docs.css`) is scoped under `.docs-prose` and generated HTML classes (`.docs-code`, `.docs-table-wrap`, `.docs-copy`, `.docs-ext-image`, `.docs-hit-mark`). All docs interactions are delegated document listeners (`DocsShell` copy, `DocsTopbar` shortcuts/outside click) or tiny local signals.

## 5. Prefetch & navigation

- **Plain anchors.** No SPA link interception; SSR `<a>` navigations remain intact.
- **Native prefetch.** `RoutePrefetch` installs once on the client (`components/RoutePrefetch.tsx` → `lib/route-prefetch.ts`). After load/idle it warms route documents with `<link rel="prefetch" as="document" data-route-prefetch="true">`: preview build warms `/`, `/docs/`, `/design/`, `/templates/`; production stub warms `/`, `/docs/` (list from `preview-runtime` contract; docs default in `lib/docs/prefetch.ts`). Legacy `/cursors/` is neither linked nor prefetched. Hover/pointer/focus/touch intent prefetches the target document before click.
- **Dedupe + etiquette.** One prefetch per path+search, skips current page, external URLs, downloads, `target="_blank"`, `data-no-prefetch`, and `Save-Data`; abortable cleanup removes links.
- **Speculation Rules.** Root head ships the conservative pointerdown rule: `{"prefetch":[{"where":{"href_matches":"/*"},"eagerness":"conservative"}]}`. No aggressive prerender rules.

## 6. Efficiency principles

1. **Prefer CSS/data attributes over JS branches.** Theme, radius, density, message layout, independent own/other bubble styles, font sizes, motion, and timestamps switch via root attributes/vars + semantic tokens; components render one DOM shape.
2. **Pre-render static content.** Markdown/proto docs are HTML at build/dev time; no runtime parser, no `innerHTML` parsing on the client, no heavy hydration for article content. Only search, copy, theme toggle, and mobile drawer are interactive.
3. **Zero unnecessary copies/views.** Use `readonly` metadata, index/array slices, and derived views (`outline`, search hits). Clone only at mutation boundaries (mock seed state); never deep-clone render data or duplicate HTML into state.
4. **Lazy chunks + compile-out.** Qwik splits components/handlers into QRL chunks; Settings loads non-default section panels on demand (`dialog/sectionLoader.ts`) and preview-only features are removed from production via aliases, route mirror, Tailwind `@source not` guards, and asset cleanup. Docs keeps `marked` as a build/dev-only dependency; no new runtime libraries.
5. **Native platform APIs.** Native `<a>` navigation, Clipboard API with textarea fallback, `<dialog>` / CSS transitions, `matchMedia`, `requestIdleCallback` with timeout fallback, `prefers-reduced-data` via `Save-Data`, native slim themed scrollbars (`scrollbar-width: thin` + token `scrollbar-color`), native default cursor, CSS transitions/cursors.
6. **SSR-safe Qwik rules.** No `window`/`document`/`localStorage` at module top or in render; DOM/storage work in event handlers or guarded tasks. Children use `<Slot />` (never `{props.children}`) so no `q:template` VNodes strand. Routes stay thin; pure views/containers stay in `components/`; framework-agnostic domain stays JSX-free in `core/`, browser ports in `data/`, build-time helpers/shims in `lib/`.
7. **No network dependencies.** Fonts self-hosted, images external becomes text chips, mock data deterministic; no external fetches, no analytics, no icon library (inline SVG `Icon.tsx`).

## 7. Budgets & verification

| Budget | Target |
| --- | --- |
| Runtime dependencies | 0 (no UI/state/parser/icon libs; `marked` is `devDependencies`, Node-only) |
| Docs client JS for metadata + search + docs components | lean, tree-shaken virtual module; no `marked`, no raw markdown, no page HTML |
| Docs SSR HTML | body HTML + small Qwik bootstrap; page HTML not repeated in `qwik/state` |
| Workspace preview | SSR HTML + lazy QRL chunks; preview-only routes/chunks absent from `pnpm build` |
| Interactions | hover prefetch adds one `<link>` per target; clicks stay native navigations |

Measured snapshot (preview build, 32 pages): docs metadata/search chunk ≈34 KB raw (≈9.4 KB gzip) replaces the former 372.7 KB `marked` + raw-markdown chunk; `marked` has 0 hits in `dist/build`; `docs/04` SSR HTML ≈263 KB → ≈130 KB raw (≈49 KB → ≈33 KB brotli) with Qwik state 143 KB → 5 KB; `chat.proto` ≈91 KB → ≈65 KB raw; `docs/` ≈52 KB → ≈47 KB raw. All 32 docs pages (1440/360), no-JS SSR, search, copy, theme toggle, TOC, pager, native anchors, prefetch dedupe and zero `q:template` checks pass.

Verification checklist (run from `clients/web`):
- `pnpm typecheck`, `pnpm lint`, `pnpm build` (prod, preview stubs compiled out) and `pnpm build:preview`.
- Core node tests: `node --test src/core/chat/__tests__/chat-store.test.ts src/core/appearance/__tests__/design.test.ts` (22 tests, Node native TS stripping; covers store/events/ports/selectors, bubble migration, font-size normalization).
- Boundary greps (expect no hits): `grep -rnE "from ['\"][^'\"]*(components/|data/)|from ['\"]@qwik\.dev/core" src/core --include='*.ts' | grep -v __tests__`; `grep -rn "from ['\"][^'\"]*components/" src/data`.
- Check no `marked` in browser chunks; SSR docs smoke for all slugs (TOC, search, copy, theme, mobile drawer, native links, prefetch, zero `q:template`, no console errors); workspace/settings checks for 10 web themes (incl. Notebook sage-green tokens, moderate dashed borders, 39/39 contrast pairs per mode), independent bubble styles, font-size scaling, native default pointer (no cursor runtime imports/prefetch), native themed scrollbars with no overlay observers, and legacy `/cursors/` resolving 200 unlinked/unprefetched (Penpot artifact remains 8-theme boards pending Notebook expansion).
