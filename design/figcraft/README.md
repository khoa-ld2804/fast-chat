# Fast Chat — FigCraft design source

Native FigCraft source for the **Notebook** design system (light + dark) and the
Fast Chat screens across **web, PC desktop, and 390×844 mobile**.

- `FastChat-Notebook.figcraft` — the editable design file (10 pages, 46 boards,
  51 component sets / 158 variants, 88 native variables, 5,020 variable-bound layers).
- `component-catalog.json` — machine-readable inventory of all 51 native component
  families and their variants (matched 1:1 to `design/component-manifest.json`).
- `info.json` — `figcraft-cli info --json` of the committed file.
- `tokens.json` — normalized 88 variables (Notebook 60 + Discord 28 compatibility)
  captured from the Penpot 2.x import; the build reads this.
- `PARITY.md` — component/parity summary and how screens map to boards.
- `previews/` — rendered PNGs of every page (light, plus dark for the Foundations,
  Component Library, Chat and Auth/Search pages).
- `scripts/` — reproducible generators and validators.
- `PROBE.md` — the original feasibility probe (historical; numbers there predate
  the production rebuild).

No FigCraft binary is committed: the release is ~180 MB for `figcraft` and ~123 MB
for `figcraft-cli`. `scripts/setup_figcraft.sh` fetches, checksum-verifies and
unpacks it outside the repo.

## Tooling setup (Linux x86_64, no sudo)

Upstream: <https://github.com/storytold/figcraft> — release **v0.21.0**
(probe checkout `ee61e9a`, 2026-12-21), license **MIT OR Apache-2.0**
(`Cargo.toml`; repo root carries `LICENSE-MIT` + `LICENSE-APACHE`; GitHub API
reports Apache-2.0). FigCraft is a pure-Rust design/prototyping app; `.figcraft`
is its native file format (ZIP with `document.json` + `thumbnail.png`).

```sh
cd design/figcraft
bash scripts/setup_figcraft.sh            # default: /tmp/opencode/figcraft/bin
# optional custom prefix: bash scripts/setup_figcraft.sh "$HOME/.local/figcraft"
source /tmp/opencode/figcraft/bin/env.sh  # PATH + XDG_DATA_HOME for fonts

figcraft-cli --version                    # figcraft-cli 0.21.0
figcraft-cli info FastChat-Notebook.figcraft --json | head -40
```

`setup_figcraft.sh` verifies
`figcraft-0.21.0-linux-x86_64.tar.gz` SHA-256
`89efe1ee3cfdd1db99afe319428045041509a1dec1e64addcdd3e06662e567b7`
(from the release `SHA256SUMS.txt`; signatures `.asc` ship beside each asset),
extracts `figcraft` + `figcraft-cli`, and symlinks the repo TTFs from
`clients/rune/assets/fonts/*.ttf` into a private `XDG_DATA_HOME/fonts`.
That font step is required for headless layout: without it, Bricolage Grotesque,
Caveat, Geist, Geist Mono and Patrick Hand are reported in `missingFonts` and
text falls back to Inter. Web `.woff2` files are not used by the CLI.
Nothing is installed system-wide.

## Commands

```sh
export PATH=/tmp/opencode/figcraft/bin:$PATH
export XDG_DATA_HOME=/tmp/opencode/figcraft/xdg

# inspect / validate
figcraft-cli info FastChat-Notebook.figcraft --json
python3 scripts/validate_native.py              # archive ↔ manifest ↔ catalog ↔ tokens ↔ fonts
python3 ../validate_component_parity.py         # repo parity manifest consistency

# render a page or one board (PNG/JPG/SVG/WebP/PDF; --scale, --node)
figcraft-cli export FastChat-Notebook.figcraft --page "05 · Chat" -o /tmp/chat.png
figcraft-cli export FastChat-Notebook.figcraft --node "Notebook · Native Component Library (51 canonical families)" -o /tmp/library.png

# dark mode without touching the file: override the Notebook collection on selected page ids
printf '[{"command":"variable.setMode","params":{"ids":[1,2,1628],"collection":"Notebook","mode":"Dark"}}]\n' > /tmp/dark.json
figcraft-cli run /tmp/dark.json --in FastChat-Notebook.figcraft --out /tmp/dark.figcraft
figcraft-cli export /tmp/dark.figcraft --page "05 · Chat" -o /tmp/chat-dark.png
```

Page ids live in `info.json`/the archive (`pages[]`). Default mode is **Light**;
components bind `Notebook/color.*` and all text/frame paints follow mode changes.

### Full rebuild

```sh
source /tmp/opencode/figcraft/bin/env.sh
bash scripts/build_all.sh          # ~7 s after setup; builds to .work/ then replaces the file
```

`build_all.sh` runs: `build_native_library.py` (variables + 51 sets) →
`build_foundations.py` + `apply_specimens.py` (page 01) →
`build_screens.py <states|auth|chat|forum|docs|projects|workspace>` (pages 03–09) →
`build_composites.py` (page 10) → `validate_native.py` →
`../validate_component_parity.py`.

`build_native_library.py` reads `design/component-manifest.json` for the canonical
family order when present (else falls back to the kit `CATALOG` + the 9 composites).
`.work/` is scratch and git-ignored.

## File contents

| # | Page | Boards | What |
|---|---|---|---|
| 01 | Foundations & Tokens | 1 | 32 colour swatches + 28 radius/type/motion tokens, 6 typefaces, native controls specimen; bound to Notebook variables; dark = switch mode |
| 02 | Component Library | 1 | 51 native component sets / 158 variants (`Tone`, `Size`, `State`, `Variant`, `Kind`, … axes) |
| 03 | Native States & Feedback | 2 | Desktop: Callout, Toast, Field states, buttons, badges, Skeleton, EmptyState, Dialog/Overlay; mobile 390×844 stack |
| 04 | Web & PC · Auth & Search | 6 | Sign in, Create account, mobile sign-in, mobile verify code, global search overlay, mobile results |
| 05 | Chat | 8 | Desktop light + Notebook dark, thread/replies, empty channel; mobile chat, thread, empty, channel list |
| 06 | Forum | 5 | All posts, post detail/replies, new-post dialog; mobile feed + thread |
| 07 | Docs | 6 | Home/recent, rich-text editor, preview + outline, history/conflict; mobile home + editor/outline |
| 08 | Projects | 6 | Overview/My Tasks, Kanban board, task detail; mobile home/tasks, board, bottom-sheet detail |
| 09 | Workspace & Settings | 9 | Company/members, Appearance, Security, Notifications; mobile workspace, settings index, appearance, security, notifications |
| 10 | Manifest Composites & Primitives | 2 | Variant matrix + applied examples for the 9 composites/primitives added for manifest C7 |

Counts verified by `scripts/validate_native.py`: 10 pages, 46 boards, 7,892
nodes, 51 `componentSet` + 158 `component` + 111 instance roots (1,256 mirror
nodes), 88 variables in 2 collections × (Light, Dark), 5,020 nodes with
`bound` (5,619 of 7,090 solid paints), `missingFonts: []`, `notes: []`.

### Screen notes

- Pages 01–10 are **fully native FigCraft**: frames/text/rectangles/ellipses,
  real component sets + variants, real instances and variable bindings. Page 02
  mirrors the live `/design/` specimens with production Lucide vectors (769
  vector nodes archive-wide: lines, ellipses and paths). Live-parity screen boards
  (pages 03–09) are rebuilt from the running app with token-matched paints
  bound to Notebook variables (unbound paints are overlay/alpha or the rebuilt
  library specimens).
- Board names carry `(web 1440)`, `(mobile)` or `(desktop)`; mobile boards are
  390×844-class frames. Dark duplicates are built for Chat desktop; bound
  paints on every other screen switch through the Notebook collection mode.

## Component parity (manifest ↔ file)

`design/component-manifest.json` lists **51 canonical components** = 51 Rune kit
`CATALOG` entries (42 post-cleanup families + 6 composites + 3 primitives added
2026-12-22). `FastChat-Notebook.figcraft`
implements all 51 as real component sets with **158 variants**:

- 42 kit families: 123 variants (same axes as the kit specs, e.g. Button
  `Tone × Size` 5×3, Badge `Tone × Style` 5×3 + dot variants, MessageBubble
  `Kind`, Field `State`, …).
- 9 composites/primitives: 35 variants — `Comment` 4, `DocTreeRow` 4,
  `ForumPostCard` 4, `TaskCard` 4, `ThemeSwatchTile` 4, `VoteRail` 3,
  `RichContent` 6, `Tooltip` 4, `GradientMark` 2.

`design/component-manifest.json` marks `design.figcraft` **51 exact / 0
mapped / 0 partial / 0 missing**; the C7 closure item is closed. The obsolete
pre-cleanup sets (`SectionHeader`, `Checklist`, `StatTile`, `ChoiceTile`) are
not in the file.

`scripts/validate_native.py` cross-checks the archive against the manifest and
`component-catalog.json` (set names, variant counts, variables, required boards,
fonts). `design/validate_component_parity.py` additionally cross-checks the live
catalog (`design/figcraft/component-catalog.json`) against the manifest,
including per-set variant counts.

**Surface caveat:** FigCraft ownership closes the *design* surface
(`design.figcraft`). Remaining implementation-side gaps are owned by other
workers per `design/component-parity.md` (C2–C4 native call-sites/partial
coverage, C5–C6 stale Penpot source). The FigCraft library itself
has every component as a native master, but native call sites in the Rune app
are tracked in the manifest, not in this file.

## Format / import findings (reference)

- FigCraft 0.21.0 opens `.figcraft`, `.json`, `.penpot` (Penpot 2.x), `.fig`
  (best effort), `.sketch`, `.xd`, `.svg`, raster images; exports
  PNG/JPG/SVG/WebP/PDF/XML/`.fig`/`.jam`/`.penpot`/video.
- Penpot import has a hard **4,000,000 JSON value budget**
  (`crates/format/src/penpot.rs:34`). The original Notebook `.penpot`
  (24 MB, 4,184,286 values) is rejected; stripping `points` and
  `transformInverse` (ignored by the importer) gives 3,010,794 values and
  imports in ~1.3 s. Do not rely on `.penpot` roundtrip: exported 26 MB archives
  exceed the same budget on re-import.
- The Penpot archive had no component markers (`componentId` etc.); its page 02
  masters were plain layers. Real components exist only in this native rebuild.
- Housekeeping: binaries live outside the repo; generated `.work/` scratch is
  disposable; Linux is the only platform verified end-to-end in the probe
  (macOS/Windows/FreeBSD releases and server/web artifacts exist upstream but
  were not exercised here).
