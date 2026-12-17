# 11 — Frontend Architecture & Efficiency

Concise map of `clients/web` (Qwik 2 RC + Qwik Router SSR + Tailwind CSS 4): module boundaries, the docs build-time pipeline, the preview compile-out factory, and the efficiency rules that keep the preview network-free and snappy.

## 1. Module boundaries & hierarchy

```text
src/routes/**                 thin route entries: compose + DocumentHead only
src/components/**             UI composition (Qwik components)
src/lib/**                    pure data, helpers, stores, build-time tooling (no JSX)
src/preview/**                preview-only implementation + production stubs
src/styles/**, global.css     tokens, palettes, docs prose CSS
```

- **Routes.** `/` renders `<Workspace />`; `/design/`, `/templates/`, `/cursors/` are preview-only routes compiled out of production; `/docs/` and `/docs/[slug]/` render `<DocsShell />`. Routes contain no business logic.
- **Workspace domain (`components/chat/`).** `Workspace.tsx` is thin composition over `workspace/` hooks split by concern: `useWorkspaceModel` (signals/stores + derived view data, lazy `buildSeed()`), `useConversationActions` (send/reply/reactions/search selection), `useRoomActions` (room switching/loading), `useChromeActions` (panels/search/settings/toasts), `useWorkspaceLifecycle` (nav warm + cleanup), with `workspace/types.ts` and `workspace/seed.ts`. Markup lives in feature folders `workspace/{sidebar,messages,composer,thread,channel,search,voice}/` plus top-level `Sidebar`, `MessageList`, `Composer`, `ThreadPanel`, `ChannelPanel`, `SearchOverlay`, `VoiceStage`, `WorkspaceRail`; `primitives/` (`types.ts`, `helpers.ts`, `index.tsx`) holds shared domain types/helpers/small pieces and `mockView.tsx` adapts seed data. Only cross-sibling UI state lives in the model; component-local state stays local.
- **UI primitives (`components/ui/`).** `Button`, `Input`, `Dialog`, `Switch`, `Tabs`, `SegmentedControl`, `Dropdown`, `Toast`, etc. are domain-agnostic and never import chat mock data. `cx.tsx` centralizes class composition + `focusRing`.
- **Settings (`components/settings/` + `lib/settings/`).** `sections.ts` is the single metadata registry for the Personal and Workspace groups (labels, descriptions, icons, search keywords); `dialog/` holds the shell/nav + `sectionLoader.ts` (account eager, every other section lazy-imported per chunk and preloaded on hover/focus), `controls/` holds appearance controls, `personal/` and `workspace/` hold section panels, `profile/` holds account-menu panels. `lib/settings/` and `lib/permissions/` are SSR-safe stores (localStorage + custom events, normalized state/validators). Production builds alias `~/preview-settings` to `src/preview/settings/stub.tsx`.
- **Data & pure logic (`lib/`).** Deterministic, network-free mock data lives in `lib/mock/` (users, rooms, messages, workspace, audit, barrel `index.ts`); RBAC/overrides in `lib/permissions/`; pure helpers for send behavior (`send-strategy.ts`), room loading (`room-load.ts`), appearance (`design.ts`, `theme.ts`), cursors (`cursor/`: settings, geometry, colors, svg, engine, barrel `index.ts`), view transitions (`view-transition.ts`), and prefetching (`route-prefetch.ts`). Helpers are SSR-safe: no DOM access at module top or during render.
- **Preview compile-out factory (`src/preview/`).** Two stable contracts (`runtime/contract.ts`, `settings/contract.ts`) have matching `preview.tsx` (real implementation) and `stub.tsx` (no-op) modules. `vite.config.ts` aliases `~/preview-runtime` and `~/preview-settings` by build mode, mirrors routes into `.qwik/routes-prod` without preview routes, excludes preview sources from Tailwind scanning, and strips preview cursor assets from production output. Production JS/CSS therefore carries no preview implementation.
- **Root shell (`root.tsx`).** `useQwikRouter`, head fallback, critical canvas CSS for first paint, inline appearance boot script, conservative Speculation Rules, root runtime/theme components, `RoutePrefetch`, `RouterOutlet`.

## 2. Docs build-time pipeline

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

## 3. Design tokens & CSS-driven preferences

- `styles/palettes.css` is the only raw color source; components use semantic variables (`--surface-*`, `--border-*`, `--text-*`, `--accent*`, status, bubbles).
- Appearance preferences are written as root attributes/classes (`html.dark`, `data-palette`, `data-radius`, `data-density`, `data-messages`, `data-bubbles`, `data-bubble-mine`, `data-motion`, `data-timestamps`, `data-send-mode`). CSS selectors implement layout/theme variants without JS branches or per-message logic. The preview boot script paints stored theme/design attrs before body parse to avoid flashes; controller components (`DesignTheme`, `CursorTheme`, `useThemeController`) only reconcile state after load.
- **Docs prose** (`styles/docs.css`) is scoped under `.docs-prose` and generated HTML classes (`.docs-code`, `.docs-table-wrap`, `.docs-copy`, `.docs-ext-image`, `.docs-hit-mark`). All docs interactions are delegated document listeners (`DocsShell` copy, `DocsTopbar` shortcuts/outside click) or tiny local signals.

## 4. Prefetch & navigation

- **Plain anchors.** No SPA link interception; SSR `<a>` navigations remain intact.
- **Native prefetch.** `RoutePrefetch` installs once on the client (`components/RoutePrefetch.tsx` → `lib/route-prefetch.ts`). After load/idle it warms route documents with `<link rel="prefetch" as="document" data-route-prefetch="true">`: preview build warms `/`, `/docs/`, `/design/`, `/templates/`, `/cursors/`; production stub warms `/`, `/docs/` (list from `preview-runtime` contract; docs default in `lib/docs/prefetch.ts`). Hover/pointer/focus/touch intent prefetches the target document before click.
- **Dedupe + etiquette.** One prefetch per path+search, skips current page, external URLs, downloads, `target="_blank"`, `data-no-prefetch`, and `Save-Data`; abortable cleanup removes links.
- **Speculation Rules.** Root head ships the conservative pointerdown rule: `{"prefetch":[{"where":{"href_matches":"/*"},"eagerness":"conservative"}]}`. No aggressive prerender rules.

## 5. Efficiency principles

1. **Prefer CSS/data attributes over JS branches.** Theme, radius, density, message layout, bubble style, motion, timestamps, and cursor states switch via root attributes + semantic tokens; components render one DOM shape.
2. **Pre-render static content.** Markdown/proto docs are HTML at build/dev time; no runtime parser, no `innerHTML` parsing on the client, no heavy hydration for article content. Only search, copy, theme toggle, and mobile drawer are interactive.
3. **Zero unnecessary copies/views.** Use `readonly` metadata, index/array slices, and derived views (`outline`, search hits). Clone only at mutation boundaries (mock seed state); never deep-clone render data or duplicate HTML into state.
4. **Lazy chunks + compile-out.** Qwik splits components/handlers into QRL chunks; Settings loads non-default section panels on demand (`dialog/sectionLoader.ts`) and preview-only features are removed from production via aliases, route mirror, Tailwind `@source not` guards, and asset cleanup. Docs keeps `marked` as a build/dev-only dependency; no new runtime libraries.
5. **Native platform APIs.** Native `<a>` navigation, Clipboard API with textarea fallback, `<dialog>` / CSS transitions, `matchMedia`, `requestIdleCallback` with timeout fallback, `prefers-reduced-data` via `Save-Data`, CSS scrollbars/cursors.
6. **SSR-safe Qwik rules.** No `window`/`document`/`localStorage` at module top or in render; DOM/storage work in event handlers or guarded tasks. Children use `<Slot />` (never `{props.children}`) so no `q:template` VNodes strand. Routes stay thin; heavy UI stays in components; pure data/helpers stay JSX-free in `lib/`.
7. **No network dependencies.** Fonts self-hosted, images external becomes text chips, mock data deterministic; no external fetches, no analytics, no icon library (inline SVG `Icon.tsx`).

## 6. Budgets & verification

| Budget | Target |
| --- | --- |
| Runtime dependencies | 0 (no UI/state/parser/icon libs; `marked` is `devDependencies`, Node-only) |
| Docs client JS for metadata + search + docs components | lean, tree-shaken virtual module; no `marked`, no raw markdown, no page HTML |
| Docs SSR HTML | body HTML + small Qwik bootstrap; page HTML not repeated in `qwik/state` |
| Workspace preview | SSR HTML + lazy QRL chunks; preview-only routes/chunks absent from `pnpm build` |
| Interactions | hover prefetch adds one `<link>` per target; clicks stay native navigations |

Measured snapshot (preview build, 32 pages): docs metadata/search chunk ≈34 KB raw (≈9.4 KB gzip) replaces the former 372.7 KB `marked` + raw-markdown chunk; `marked` has 0 hits in `dist/build`; `docs/04` SSR HTML ≈263 KB → ≈130 KB raw (≈49 KB → ≈33 KB brotli) with Qwik state 143 KB → 5 KB; `chat.proto` ≈91 KB → ≈65 KB raw; `docs/` ≈52 KB → ≈47 KB raw. All 32 docs pages (1440/360), no-JS SSR, search, copy, theme toggle, TOC, pager, native anchors, prefetch dedupe and zero `q:template` checks pass.

Verification checklist: `pnpm typecheck`, `pnpm lint`, `pnpm build` (prod) and `pnpm build:preview`; check no `marked` in browser chunks; SSR docs smoke for all slugs (TOC, search, copy, theme, mobile drawer, native links, prefetch, zero `q:template`, no console errors).
