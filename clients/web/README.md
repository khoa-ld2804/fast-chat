# Chat — PC Design Preview

Qwik 2 RC + Qwik Router (SSR) + Tailwind CSS 4. Editorial PC chat preview, Discord/Slack/Linear/Mono themes, live templates.

```bash
pnpm install
pnpm dev      # http://localhost:5173 (binds 0.0.0.0; tailnet allowed hosts configured)
pnpm build    # tsc + lint + client/preview builds
pnpm build:preview  # preview-only entry points (VITE_CHAT_PREVIEW=1)
```

## Built preview hosting & prefetch
- **LAN host.** The built preview (`pnpm build:preview`) is served on `0.0.0.0:5173` with `vite preview` as the SSR upstream on `127.0.0.1:4173`. A lightweight Node HTTP front adds Brotli (preferred) / gzip for compressible text responses ≥512 B with `Vary: Accept-Encoding`, `Cache-Control: public, max-age=31536000, immutable` for hashed `/build/*`, `/assets/*` and `/cursors/*`, `max-age=86400` for `/fonts/*`, `no-cache` + `ETag`/`304` for SSR HTML, and `no-store` for non-200 responses. While the preview occupies `5173`, run dev on `0.0.0.0:5174`: `pnpm exec vite --mode ssr --host 0.0.0.0 --port 5174 --strictPort`.
- **Native-anchor prefetch.** Routes keep plain SSR `<a>` anchors (no Qwik `Link` interception). `RoutePrefetch` (`src/components/RoutePrefetch.tsx` → `src/lib/route-prefetch.ts`) warms the current route list after load/idle with `<link rel="prefetch" as="document" data-route-prefetch="true">` (preview: `/`, `/docs/`, `/design/`, `/templates/`, `/cursors/`; production stub: `/`, `/docs/`), prefetches on hover/focus/touch intent, dedupes by path+search, and skips same-page, external, download, new-tab, `data-no-prefetch` and `Save-Data`. Root head also emits conservative Speculation Rules (`href_matches: "/*"`). Verified at 1440×900 on localhost and LAN: hover adds one document prefetch link, native click navigates, no console/page errors or failed requests; existing settings (130), channel-loading (49) and docs-nav (35) suites pass.

## Routes
- `/` — live PC chat workspace (mock data, local interactions: rooms, sending, replies, reactions, threads, right-side channel details/config panel with topic editing, members filter, notifications, link copy, ⌘K search, voice stage, settings)
- `/design/` — design lab: appearance studio (palette cards + choose-only mode / corner radius / density presets persisted in `localStorage` `chat.design`), foundations, buttons/controls, inputs, data display, messaging, overlays; live specimens
- `/cursors/` — cursor studio: five folded arrowhead designs, palette-matched or custom body/accent colors, sizes, motion, live state previews; saved in `localStorage`
- `/templates/` — six framed templates: chat, threads, search, voice, empty, settings

## Design system
- Tokens in `src/styles/palettes.css`, mapped to Tailwind in `src/global.css`. Design presets live there too: `html[data-radius="sharp|soft|round"]` remaps `--radius-*`; `html[data-density="compact|comfortable|roomy"]` remaps layout sizing vars (`--rail-w`, `--sidebar-w`, `--header-h`, `--panel-w`, `--row-h`). Booted pre-paint in `root.tsx`; `DesignTheme` + `lib/design.ts` handle live changes.
- 4 themes × light/dark: **Discord** (default dark: cool charcoal, layered greys, blurple `#5865F2`), **Slack** (aubergine `#4A154B` / orchid dark, porcelain light), **Linear** (near-black `#08090A`, tight surface steps, indigo `#5E6AD2` fill / `#828FFF` text; dark tokens measured from linear.app 2026-12-07, light from Linear's app light theme), and **Mono** (pure black/white grayscale, white accent on black or black accent on white). Picker popover (`ThemeSwitcher`) in workspace header, gallery header, lab header, cursor studio. Each palette exposes `--accent` (fills) and `--accent-text` (readable accent ink when the brand fill is too dark for text).
- Fonts self-hosted: Inter (UI), Sora (display), Newsreader (editorial serif), JetBrains Mono (data).
- Components: `src/components/ui/*` primitives (children via Qwik `<Slot />`); chat domain in `src/components/chat/*`; pure helpers/data in `src/lib/*`.
- Cursors: stateful, theme-aware fat folded-V arrowhead set (tailless arrowhead, two folded planes, concave notch) with depth, generated per palette × light/dark × state × size by `design/cursors/gen-cursors.py` → `public/cursors/` + `src/styles/cursors.css` (96 PNGs). States: rest = ink/ivory gradient arrowhead with accent facet + lift shadow; hover (buttons/links/rows/tabs) = accent gradient arrowhead + ink facet + deeper shadow; pressed (`:active`) = deeper accent body + shallow shadow; text fields = bold serif I-beam with accent core; disabled = native `not-allowed`. Same hotspot across states/sizes. `CursorMotion` grows 20 → 26 → 32px only on genuinely fast swipes/flicks (2400/4200 px/s) and settles 180ms after stopping — normal movement never resizes it; capped at 32px so Firefox doesn't reject the `lg` cursor. Motion is on by default (no silent OS reduced-motion disable; the `/cursors/` studio switch turns it off), and custom shape/color/size/motion live in `localStorage` (`chat.cursor.v2`; legacy `chat.cursor` migrates with motion forced on). Regenerate after palette edits.
