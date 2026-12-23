> **Historical probe (superseded).** This records the 2026-12-22 feasibility
> probe against the pre-cleanup 46-family catalog. Production migration lives in
> `README.md`, `PARITY.md`, `FastChat-Notebook.figcraft` and `scripts/`
> (51 canonical sets / 158 variants, 10 native pages, 46 boards). Numbers below
> are kept only as probe evidence.

# FigCraft migration probe — Fast Chat / Notebook

Probe date: 2026-12-22 (Asia/Bangkok). All work in `/tmp/opencode/figcraft/**`; repo
`/home/khoale/Projects/chat` was read-only (no edits, no `design/figcraft/` written).

## Verdict

**Feasible. Use FigCraft 0.21.0 (native `.figcraft`) as the Notebook design source.**
Headless binary, Penpot 2.x import, native variables/collections/modes, real component
sets/variants, instances and PNG/SVG/PDF export all work on Linux. The full Notebook
Penpot archive imports after stripping two importer-ignored JSON fields; a native
`FastChat-Notebook.figcraft` (12 pages) is built and verified.

Not yet done / honest gaps:
- `design/component-manifest.json` did not exist during the probe. The native library
  uses the 46-family `CATALOG` in `clients/rune/crates/chat-ui/src/kit/mod.rs`.
- Imported pages 01–10 have **0 variable bindings** and `02 · Notebook Components`
  has no real components: the Penpot archive contained zero component markers, and
  the imported masters are plain rectangle/text specs. Only new pages 11–12 are truly
  variable-bound / component-driven.
- No GUI session was launched; everything below is CLI/headless verified.

## Deliverables

| Path | What |
|---|---|
| `FastChat-Notebook/FastChat-Notebook.figcraft` | Native design file, 12 pages, 33,349 nodes, 3.87 MB |
| `FastChat-Notebook/component-catalog.json` | Implemented families/variants + manifest status |
| `FastChat-Notebook/info.json` | `figcraft-cli info --json` output |
| `FastChat-Notebook/previews/*.png` | Light/dark library, instance chat, foundations, chat, forum, components spec, theme previews |
| `/tmp/opencode/figcraft/build_native_library.py` | Emits 1,060-step `run` script for page 11 |
| `/tmp/opencode/figcraft/build_instance_proof.py` | Emits 201-step script for page 12 |
| `/tmp/opencode/figcraft/bin/figcraft-cli` | Release binary 0.21.0 (symlink into extracted tarball) |
| `/tmp/opencode/figcraft/bin/figcraft` | GUI binary 0.21.0 (not launched) |

### Final file facts (`info.json`, archive inspection)

- name `Fast Chat · Notebook Native (Light + Dark)`
- 12 pages: imported 01–10 (49 boards) + new `11 · FigCraft Native Components` +
  `12 · FigCraft Instance Proof`
- 33,349 nodes; 0 images; `missingFonts: []`; `notes: []`
- 88 native variables in 2 collections (`Discord`, `Notebook`, each Light/Dark)
- 46 `componentSet`, 131 `component` variants, 76 native instance nodes
- 436 variable-bound fields on pages 11–12; switching collection `Notebook` to `Dark`
  re-renders both new pages correctly (`previews/*-dark.png`)
- page 11: one board `Notebook · Native Component Library (46 families)`, 2560×4030;
  page 12: board `Notebook · Chat composed from native instances`, 1440×1184
- `component.properties` sample: Button → Tone [Primary, Secondary, Subtle, Ghost,
  Danger] × Size [Medium, Small, Large]; MessageBubble → Kind [Mine, Other, Compact,
  Deleted]

## FigCraft setup facts

- Repo: `https://github.com/storytold/figcraft`, cloned shallow to `/tmp/opencode/figcraft/src`.
  HEAD `ee61e9a9b9c68467184335bc9687305bc8cda167` (2026-12-21 22:53 +0700); GitHub reports
  ~6,170 stars, active, not archived. Release tag `v0.21.0`.
- License: `Cargo.toml` says `MIT OR Apache-2.0`; root has `LICENSE-APACHE` + `LICENSE-MIT`;
  GitHub API license field = Apache-2.0. `README.md` links license; docs/AGENTS present.
- Workspace version `0.21.0`; `rust-version = 1.95`; host Rust 1.100.1. Release binaries
  worked, so no source build was needed.
- Official release assets for v0.21.0 include Linux x86_64 `.tar.gz`, `.deb`, `.rpm`,
  `.flatpak`, `.pkg.tar.zst`, `.AppImage`, FreeBSD tarballs, macOS/Windows builds,
  `figcraft-web-0.21.0.zip`, `figcraft-server-0.21.0-linux-x86_64.tar.gz`,
  `figcraft-cli-0.21.0-macos-universal.zip`, SHA256SUMS + signatures. Downloaded only the
  137.7 MB Linux x86_64 tar.gz and verified the two binaries:
  `figcraft-cli 0.21.0` (123 MB), `FigCraft 0.21.0 (8484515ecdaaeb1da86e4a452cad52b4d9bd5857)`
  (177 MB). No sudo used; extracted under `/tmp/opencode/figcraft/bin/extracted`.
- Web and server artifacts were not downloaded or executed.

### Formats (from `figcraft-cli --help` / `docs/`)

Native `.figcraft` (ZIP archive: `document.json` + `thumbnail.png`); also opens/saves
`.json` (FigCraft / REST file JSON), imports `.penpot` (Penpot 2.x), `.fig` (best effort),
`.sketch`, `.xd`, `.svg`, raster images; exports png/jpg/svg/webp/pdf/xml(Android vector
drawable)/fig/jam/penpot/mp4/webm via `export`/`convert`. CLI subcommands: `info`, `diff`,
`export`, `convert`, `render`, `run` (headless command scripts), `commands`, `mcp`
(stdio; can attach to an open app), plus plugin publish/code-connect commands.

### Automation surfaces verified

All operations were driven by `figcraft-cli run script.json` (JSON-lines result per step,
atomic undo batch, rolls back the document on an invalid step). Needs
`figcraft-cli run script.json --in base.figcraft --out new.figcraft`.
Commands exercised successfully: `page.add`, `page.select`, `frame.create`,
`text.create`, `node.create` (rectangle, ellipse), `component.createSet`,
`component.create`, `combineVariants`, `object.rename`, `component.properties`,
`component.list`, `instance.create`, `instance.setProperties`, `variable.createCollection`,
`variable.create`, `variable.bind`, `variable.setMode`, `variable.list`.

- 1,060 steps applied to the imported doc in ~1.0 s wall.
- 201 more steps for page 12 in ~0.7 s.
- `export --node <name>` / `--page <name>` PNG takes ~0.5 s.
- Params are strictly validated (first probe failed on unknown `corners`; another on
  `fills: [{$var:...}]`). Use `fill`/`stroke` for variable refs or bind afterwards.
- On-create `props.fill: {"$var": ...}` binds frames, but for text it resolved to the
  wrong mode in a probe; explicit `variable.bind` after creation is reliable.

### Features documented but NOT runtime-verified in this probe

Auto layout, vector networks/edit mode, boolean ops, prototyping/smart animate,
comments, real-time collaboration/sync, `figcraft-server`, web app, plugins, MCP transport,
GUI/window control, Figma `.fig`/Sketch/XD import quality, PDF/MP4 export. Treat as repo
claims until tested. Server docs (`docs/server.md`) describe `figcraft-server` as a Rust
file/shared-session server with share links (not end-to-end encrypted). No mobile
(iOS/Android) build was seen; platforms are macOS/Windows/Linux/FreeBSD/Web. "Mobile
parity" here means 390×844 design frames, as in the Penpot pages.

## Penpot import findings and blockers

1. **Hard value budget**: original `Fast-Chat-Notebook-Native.penpot` (24.0 MB, 32,597
   shapes) fails with `Penpot: JSON structure exceeds import value budget`. Cause:
   `MAX_JSON_VALUES = 4_000_000` at `crates/format/src/penpot.rs:34`; archive contains
   **4,184,286** JSON values (keys+strings+numbers; just 4.6% over).
2. **Workaround verified**: strip the two fields the importer ignores, `points` and
   `transformInverse`, from every JSON member → 3,010,794 values, 24.1 MB. Imports in
   ~1.3 s; 10 pages, 32,597 nodes, 88 tokens in 2 collections, notes: 7 Penpot tokens
   (math/composite/mismatched refs) not converted. Source kept untouched; slim copy in
   `/tmp/opencode/figcraft/out/Fast-Chat-Notebook-slim.penpot`.
3. **Roundtrip is not viable for large files**: `export --format penpot` writes a 26.1 MB
   archive (warning: custom dash patterns become Penpot's dashed style), and re-importing
   it hits the same 4,000,000-value budget. Don't plan Penpot export as the interchange
   for this file.
4. **Missing fonts**: headless render starts with 5 missing families (Bricolage Grotesque,
   Caveat, Geist, Geist Mono, Patrick Hand). Fixed without sudo by symlinking repo TTFs
   from `clients/rune/assets/fonts/*.ttf` into `/tmp/opencode/figcraft/xdg/fonts` and
   exporting `XDG_DATA_HOME=/tmp/opencode/figcraft/xdg`; then `missingFonts: []`.
   Repo fonts are `.woff2` on web; FigCraft needs TTF/OTF via fontconfig.
5. **No components in the Penpot archive**: zero shape files contain `componentId`,
   `componentRoot`, `variantId`, `isComponent` or related keys. Imported base has 0
   `component` / `componentSet` nodes; page 02 masters became plain rectangles + texts.
   This was a generator gap, not a FigCraft gap. Page 11 supplies real sets now.
6. **Imported pages have no variable bindings**: converted base has 0 nodes with `bound`.
   Pages 01–10 keep static light colors (dark boards in source were hand-authored light
   variants). Only pages 11–12 adapt to light/dark via variables.
7. **Manifest absent**: `design/component-manifest.json` never appeared during the probe.
   Current kit `CATALOG` has **46** components (not 47/48) at `clients/rune/crates/chat-ui/src/kit/mod.rs`;
   page 11 implements all 46 families / 131 variants.

## Suggested migration plan (exact next action)

1. Promote `FastChat-Notebook.figcraft` to `design/figcraft/` (needs your OK; repo
   untouched) and keep it as the source of truth. Copy `build_native_library.py` /
   `build_instance_proof.py` with paths changed to the repo.
2. When the parity manifest lands, regenerate page 11 from it (update family names,
   variant axes/values, extra properties) and diff with `component.list` /
   `component.properties`; make a `figcraft-cli run` verification script gate.
3. Re-author pages 01–10 as native variable-bound instances (or accept them as static
   reference sheets). This is the remaining parity bulk: 49 boards, many nested layers.
4. Keep Penpot only for small-file exchange / other themes; do not continue Notebook
   authoring in Penpot (its generator does not emit real components and FigCraft ignores
   the binding-free source anyway).

## Repro commands

```sh
export PATH=/tmp/opencode/figcraft/bin:$PATH
export XDG_DATA_HOME=/tmp/opencode/figcraft/xdg

# 1. Import slim Notebook Penpot -> .figcraft (already done)
figcraft-cli convert out/Fast-Chat-Notebook-slim.penpot out/notebook-import.figcraft

# 2. Build native component library page 11 and instance page 12
python3 build_native_library.py       # emits out/native-library-script.json
figcraft-cli run out/native-library-script.json --in out/notebook-import.figcraft --out out/probe/lib11.figcraft

printf '[{"command":"component.list","params":{}}]' > out/probe/list.json
figcraft-cli run out/probe/list.json --in out/probe/lib11.figcraft > out/component-list.jsonl
# extract set name -> id into out/component-set-ids.json (used by build_instance_proof.py)

python3 build_instance_proof.py
figcraft-cli run out/instance-proof-script.json --in out/probe/lib11.figcraft --out FastChat-Notebook/FastChat-Notebook.figcraft

# 3. Inspect / render
figcraft-cli info FastChat-Notebook/FastChat-Notebook.figcraft --json
figcraft-cli export FastChat-Notebook/FastChat-Notebook.figcraft --node "Notebook · Chat composed from native instances" -o preview.png

# 4. Dark mode check (page ids 32598 and 33097)
printf '[{"command":"variable.setMode","params":{"ids":[32598,33097],"collection":"Notebook","mode":"Dark"}}]' > dark.json
figcraft-cli run dark.json --in FastChat-Notebook/FastChat-Notebook.figcraft --out out/probe/nb-dark.figcraft
figcraft-cli export out/probe/nb-dark.figcraft --node "Notebook · Chat composed from native instances" -o dark.png
```

(`build_native_library.py` reads `/home/khoale/Projects/chat/design/component-manifest.json`
when present; the version in this probe only checks names, not the full manifest schema.
Set `ROOT`/`OUT_DIR`/`REPO` constants in the scripts before running outside this scratch.)
