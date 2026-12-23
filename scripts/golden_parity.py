#!/usr/bin/env python3
"""Build and verify the Rune kit golden visual parity matrix.

Committed artifacts live under design/golden/native/ and are indexed by
design/golden/golden-manifest.json + design/golden/native/README.md.

Workflow:
  1. Generate raw renders (Rust):
       cd clients/rune
       cargo test -p chat-ui --test golden_parity generate_goldens -- --ignored
  2. Optimize + install committed goldens, manifest and README:
       python3 scripts/golden_parity.py build
  3. Verify (also run automatically by `cargo test -p chat-ui --test golden_parity`):
       python3 scripts/golden_parity.py verify --actual /tmp/opencode/golden/actual \
           --themes /tmp/opencode/golden/theme-overviews

Build converts raw RGBA PNGs to lossless optimized RGB PNGs (exact pixels, small
files) and writes the mapping index. Verify decodes the freshly rendered raw
sheets, compares every pixel with the committed goldens, checks dimensions and
cell boxes, verifies all 51 canonical components are covered, and checks that
README/index are in sync.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path

try:
    from PIL import Image
except ImportError as exc:  # pragma: no cover
    raise SystemExit("golden_parity.py requires Pillow (python3 -m pip install pillow)") from exc

REPO = Path(__file__).resolve().parent.parent
DESIGN = REPO / "design"
MANIFEST = DESIGN / "component-manifest.json"
FIGCATALOG = DESIGN / "figcraft" / "component-catalog.json"
GOLDEN = DESIGN / "golden"
NATIVE = GOLDEN / "native"
INDEX = GOLDEN / "golden-manifest.json"
README = NATIVE / "README.md"
TMP = Path("/tmp/opencode/golden")

FAMILIES = [
    ("controls", "01 · Controls"),
    ("inputs-navigation", "02 · Inputs & Navigation"),
    ("surfaces", "03 · Surfaces & Feedback"),
    ("data-chat", "04 · Data & Chat"),
    ("layout-overlays", "05 · Layout & Overlays"),
    ("composites", "06 · Composites & Rich Primitives"),
]
FAMILY_TITLES = dict(FAMILIES)
THEMES = [
    ("discord", "light"),
    ("discord", "dark"),
    ("slack", "light"),
    ("slack", "dark"),
    ("linear", "light"),
    ("linear", "dark"),
    ("mono", "light"),
    ("mono", "dark"),
    ("notebook", "light"),
    ("notebook", "dark"),
]
THEME_LABELS = {
    "discord": "Discord",
    "slack": "Slack",
    "linear": "Linear",
    "mono": "Mono",
    "notebook": "Notebook",
}
MAX_TOTAL_BYTES = 18 * 1024 * 1024


def repo_rel(path: Path) -> str:
    return str(path.relative_to(REPO))


def load_json(path: Path):
    return json.loads(path.read_text())


def png_rgb_bytes(path: Path) -> tuple[int, int, bytes]:
    with Image.open(path) as im:
        rgb = im.convert("RGB")
        return rgb.width, rgb.height, rgb.tobytes()


def png_sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def convert_rgb(src: Path, dst: Path) -> tuple[int, int, int]:
    with Image.open(src) as im:
        rgb = im.convert("RGB")
        dst.parent.mkdir(parents=True, exist_ok=True)
        rgb.save(dst, format="PNG", optimize=True, compress_level=9)
        return rgb.width, rgb.height, dst.stat().st_size


def build_manifest() -> dict:
    comp_manifest = load_json(MANIFEST)
    figcat = load_json(FIGCATALOG)
    fig_sets = {entry["name"]: entry for entry in figcat["implemented"]}
    canonical = [c["id"] for c in comp_manifest["components"]]
    comp_by_id = {c["id"]: c for c in comp_manifest["components"]}

    raw = TMP / "raw"
    themes_raw = TMP / "themes"
    sheets_meta = []
    components_map = {
        cid: {
            "family": None,
            "cells": [],
            "themeOverviewSheets": [],
            "webRef": comp_by_id[cid].get("surfaces", {}).get("web", {}).get("ref", ""),
            "nativeRef": comp_by_id[cid].get("surfaces", {}).get("desktop", {}).get("ref", ""),
            "figcraftSet": comp_by_id[cid].get("surfaces", {}).get("design", {}).get("figcraft", {}).get("set", cid),
            "figcraftVariants": len(fig_sets.get(cid, {}).get("variants", [])),
        }
        for cid in canonical
    }

    # Family sheets: Notebook light/dark x desktop/mobile.
    for slug, title in FAMILIES:
        for mode in ("light", "dark"):
            for context in ("desktop", "mobile"):
                stem = f"{slug}-{mode}-{context}"
                src_png = raw / f"{stem}.png"
                src_json = raw / f"{stem}.json"
                if not src_png.exists() or not src_json.exists():
                    raise SystemExit(
                        f"missing raw sheet {src_png} / {src_json}; run generate_goldens first"
                    )
                dst_png = NATIVE / f"{stem}.png"
                width, height, nbytes = convert_rgb(src_png, dst_png)
                side = load_json(src_json)
                assert side["width"] == width and side["height"] == height, f"size mismatch {stem}"
                cells = []
                for cell in side["cells"]:
                    cells.append(
                        {
                            "id": cell["id"],
                            "key": cell["key"],
                            "box": [round(v, 2) for v in cell["box"]],
                        }
                    )
                    cid = cell["id"]
                    assert cid in components_map, f"unknown component {cid} in {stem}"
                    entry = components_map[cid]
                    assert entry["family"] in (None, slug), f"{cid} assigned to multiple families"
                    entry["family"] = slug
                    entry["cells"].append(
                        {
                            "sheet": dst_png.name,
                            "key": cell["key"],
                            "context": context,
                            "mode": mode,
                            "palette": "notebook",
                            "box": [round(v, 2) for v in cell["box"]],
                        }
                    )
                sheets_meta.append(
                    {
                        "file": f"design/golden/native/{dst_png.name}",
                        "kind": "family",
                        "family": slug,
                        "title": title,
                        "palette": "notebook",
                        "mode": mode,
                        "context": context,
                        "width": width,
                        "height": height,
                        "bytes": nbytes,
                        "pixelsSha256": hashlib.sha256(png_rgb_bytes(dst_png)[2]).hexdigest(),
                        "components": [c["id"] for c in cells],
                        "cells": cells,
                    }
                )

    # Theme overview sheets: all 10 themes, desktop 1600.
    for palette, mode in THEMES:
        stem = f"{palette}-{mode}-desktop"
        src_png = themes_raw / f"{stem}.png"
        src_json = themes_raw / f"{stem}.json"
        if not src_png.exists() or not src_json.exists():
            raise SystemExit(f"missing theme overview {src_png}; run generate_goldens first")
        dst_png = NATIVE / f"{stem}.png"
        width, height, nbytes = convert_rgb(src_png, dst_png)
        side = load_json(src_json)
        assert side["width"] == width and side["height"] == height, f"size mismatch {stem}"
        cells = [
            {"id": c["id"], "key": c["key"], "box": [round(v, 2) for v in c["box"]]}
            for c in side["cells"]
        ]
        for cell in cells:
            cid = cell["id"]
            assert cid in components_map, f"unknown component {cid} in {stem}"
            components_map[cid]["themeOverviewSheets"].append(dst_png.name)
        sheets_meta.append(
            {
                "file": f"design/golden/native/{dst_png.name}",
                "kind": "theme-overview",
                "family": None,
                "title": f"{THEME_LABELS[palette]} · {mode.title()}",
                "palette": palette,
                "mode": mode,
                "context": "desktop",
                "width": width,
                "height": height,
                "bytes": nbytes,
                "pixelsSha256": hashlib.sha256(png_rgb_bytes(dst_png)[2]).hexdigest(),
                "components": [c["id"] for c in cells],
                "cells": cells,
            }
        )

    # Every canonical component must have a family and all 4 Notebook family cells.
    missing = [cid for cid in canonical if not components_map[cid]["family"]]
    if missing:
        raise SystemExit(f"components missing from golden sheets: {missing}")
    for cid in canonical:
        cells = components_map[cid]["cells"]
        got = {(c["mode"], c["context"]) for c in cells}
        want = {("light", "desktop"), ("dark", "desktop"), ("light", "mobile"), ("dark", "mobile")}
        if got != want:
            raise SystemExit(f"{cid}: expected {want} Notebook family cells, got {got}")

    total_bytes = sum(s["bytes"] for s in sheets_meta)
    return {
        "schemaVersion": 1,
        "updated": "2026-12-22",
        "description": (
            "Golden visual parity index for the 51 canonical Rune kit components: "
            "Notebook light/dark desktop+mobile family contact sheets, all-10-theme "
            "overview sheets, and component->sheet/cell/design mapping."
        ),
        "generator": {
            "render": "cargo test -p chat-ui --test golden_parity generate_goldens -- --ignored",
            "build": "python3 scripts/golden_parity.py build",
            "verify": "cargo test -p chat-ui --test golden_parity (or python3 scripts/golden_parity.py verify)",
            "rawRenderDir": str(TMP),
            "encode": "RGBA8 headless render -> lossless optimized RGB8 PNG (exact pixels)",
        },
        "coverage": {
            "canonicalComponents": len(canonical),
            "familySheets": len(FAMILIES) * 4,
            "themeOverviewSheets": len(THEMES),
            "themes": [{"palette": p, "mode": m, "id": f"{p}-{m}"} for p, m in THEMES],
            "primaryThemes": ["notebook-light", "notebook-dark"],
            "contexts": {"desktop": 1600, "mobile": 390},
            "overviewRepresentatives": [
                c["id"]
                for c in next(s for s in sheets_meta if s["kind"] == "theme-overview")["cells"]
            ],
            "allComponentsAllThemesGate": (
                "cargo test -p chat-ui --test golden_parity: 10 themes x desktop/mobile layout, "
                "overflow and cell-overlap checks for all 51 components; web CSS token parity "
                "for all 10 themes (260 color token assertions)"
            ),
        },
        "sheets": sheets_meta,
        "components": components_map,
        "totals": {
            "components": len(canonical),
            "sheets": len(sheets_meta),
            "cells": sum(len(s["cells"]) for s in sheets_meta),
            "bytes": total_bytes,
        },
    }


def render_readme(index: dict) -> str:
    cov = index["coverage"]
    lines: list[str] = []
    lines.append("# Native Rune kit — golden visual matrix")
    lines.append("")
    lines.append(
        "Generated index of committed golden contact sheets for the **51 canonical components** "
        "(`design/component-manifest.json`). Machine-readable source: "
        "[`../golden-manifest.json`](../golden-manifest.json)."
    )
    lines.append("")
    lines.append("## What is covered")
    lines.append("")
    lines.append(
        f"- **Family contact sheets:** {cov['familySheets']} PNGs = 6 families x "
        "**Notebook light/dark** x **desktop 1600px / compact mobile 390px**; every sheet "
        "contains every canonical component cell of its family (`gp::<Component>`), "
        "key variants/states, rendered with Bricolage Grotesque, Geist, Geist Mono, "
        "Caveat and Patrick Hand."
    )
    lines.append(
        f"- **Theme overview sheets:** {cov['themeOverviewSheets']} PNGs = all **10 themes** "
        "(Discord, Slack, Linear, Mono, Notebook x light/dark) with 10 token swatches plus "
        f"{len(cov['overviewRepresentatives'])} representative specimens: "
        + ", ".join(f"`{x}`" for x in cov["overviewRepresentatives"])
        + "."
    )
    lines.append(
        "- **Layout gate (all themes x all components):** `cargo test -p chat-ui --test golden_parity` "
        "lays out all 51 components on all 10 themes at 1600px desktop and 390px mobile and "
        "asserts no collapsed cells, horizontal/vertical overflow, Rune overflow warnings or "
        "sibling cell overlaps."
    )
    lines.append(
        "- **Token parity:** the same test parses `clients/web/src/styles/{palettes,notebook}.css` "
        "and asserts all 260 semantic color tokens (26 tokens x 10 themes) match Rune `ChatTokens` "
        "exactly."
    )
    lines.append(
        "- **Pixel diff gate:** freshly rendered RGBA sheets are compared pixel-for-pixel "
        "(exact, lossless RGB8 conversion) against these committed PNGs by `scripts/golden_parity.py verify`."
    )
    lines.append("")
    lines.append("## Honest scope / gaps")
    lines.append("")
    lines.append(
        "- Full pixel-by-pixel rendered goldens are committed for Notebook light/dark "
        "(desktop + mobile, all 51 components) plus one desktop overview per theme. "
        "Non-Notebook themes are covered by rendered overview specimens, all-51 layout/overflow "
        "checks and CSS token parity, not by 48 additional full-catalog PNGs."
    )
    lines.append(
        "- States are the deterministic default render frames of key variants (hover/press/pending "
        "motion frames are not animated/captured; component contract tests cover logic/behavior)."
    )
    lines.append(
        "- **Human visual sign-off remains pending** (`counts.visualReview.humanSignoff`); these "
        "goldens prove deterministic rendered parity against the implementation and web tokens, "
        "not an independent human aesthetic approval."
    )
    lines.append("")
    lines.append("## Regenerate & verify")
    lines.append("")
    lines.append("```bash")
    lines.append("cd clients/rune")
    lines.append("cargo test -p chat-ui --test golden_parity -- --ignored generate_goldens")
    lines.append("cd ../..")
    lines.append("python3 scripts/golden_parity.py build")
    lines.append("cargo test -p chat-ui --test golden_parity")
    lines.append("```")
    lines.append("")
    lines.append("Raw RGBA renders and analysis scratch files stay in `/tmp/opencode/golden/`; only "
                 "optimized lossless PNGs and the index/README are committed.")
    lines.append("")
    lines.append("## Theme overview sheets (10 themes)")
    lines.append("")
    lines.append("| Sheet | Theme | Mode | Size | Components | Bytes |")
    lines.append("|---|---|---|---|---|---|")
    for s in index["sheets"]:
        if s["kind"] != "theme-overview":
            continue
        lines.append(
            f"| [`{Path(s['file']).name}`]({Path(s['file']).name}) | {THEME_LABELS[s['palette']]} | "
            f"{s['mode']} | {s['width']}x{s['height']} | {len(s['components'])} | {s['bytes']:,} |"
        )
    lines.append("")
    lines.append("## Family contact sheets (Notebook, 24 sheets)")
    lines.append("")
    lines.append("| Family | Mode | Context | Sheet | Size | Components | Bytes |")
    lines.append("|---|---|---|---|---|---|---|")
    for s in index["sheets"]:
        if s["kind"] != "family":
            continue
        lines.append(
            f"| {s['title']} | {s['mode']} | {s['context']} | "
            f"[`{Path(s['file']).name}`]({Path(s['file']).name}) | {s['width']}x{s['height']} | "
            f"{len(s['components'])} | {s['bytes']:,} |"
        )
    lines.append("")
    lines.append("## Component map — web / native PC+mobile / FigCraft / golden cells")
    lines.append("")
    lines.append(
        "Every canonical component maps to its web source, shared Rune kit source (used by both "
        "desktop and mobile), FigCraft native set/variants, and its keyed cell in the Notebook "
        "light/dark desktop+mobile family sheets. Cells marked `overview` also appear in all 10 "
        "theme overview sheets."
    )
    lines.append("")
    lines.append(
        "| # | Component | Family | Web | Native kit (PC + mobile) | FigCraft set (variants) | Golden cell key | Sheets | Overview |"
    )
    lines.append("|---|---|---|---|---|---|---|---|---|")
    canonical_order = [c["id"] for c in load_json(MANIFEST)["components"]]
    for i, cid in enumerate(canonical_order, 1):
        c = index["components"][cid]
        family_sheets = sorted({cell["sheet"] for cell in c["cells"]})
        web = c["webRef"].replace("clients/web/src/", "")
        native = c["nativeRef"].replace("clients/rune/crates/chat-ui/src/", "")
        overview = "yes" if c["themeOverviewSheets"] else "layout gate only"
        lines.append(
            f"| {i} | `{cid}` | {FAMILY_TITLES[c['family']]} | `{web}` | `{native}` | "
            f"{c['figcraftSet']} ({c['figcraftVariants']}) | `gp::{cid}` | "
            f"{', '.join(f'`{s}`' for s in family_sheets)} | {overview} |"
        )
    lines.append("")
    lines.append("## Totals")
    lines.append("")
    totals = index["totals"]
    lines.append(
        f"- Components: **{totals['components']}** · Sheets: **{totals['sheets']}** · "
        f"Cells: **{totals['cells']}** · Committed PNG bytes: **{totals['bytes']:,}** "
        f"(budget {MAX_TOTAL_BYTES:,})."
    )
    lines.append("")
    return "\n".join(lines)


def cmd_build(_args: argparse.Namespace) -> int:
    NATIVE.mkdir(parents=True, exist_ok=True)
    index = build_manifest()
    if index["totals"]["bytes"] > MAX_TOTAL_BYTES:
        raise SystemExit(
            f"golden PNGs exceed budget: {index['totals']['bytes']} > {MAX_TOTAL_BYTES}"
        )
    INDEX.write_text(json.dumps(index, indent=1) + "\n")
    README.write_text(render_readme(index))
    print(
        f"built {index['totals']['sheets']} sheets / {index['totals']['cells']} cells / "
        f"{index['totals']['bytes'] / 1_000_000:.2f} MB -> {repo_rel(NATIVE)}"
    )
    return 0


def first_diff(actual: bytes, expected: bytes, width: int) -> tuple[int, int, int, int] | None:
    if actual == expected:
        return None
    count = 0
    max_delta = 0
    first = None
    for i in range(0, min(len(actual), len(expected)), 3):
        if actual[i : i + 3] != expected[i : i + 3]:
            if first is None:
                px = i // 3
                first = (px % width, px // width)
            count += 1
            for j in range(3):
                max_delta = max(max_delta, abs(actual[i + j] - expected[i + j]))
    if len(actual) != len(expected) and first is None:
        first = (-1, -1)
        count = abs(len(actual) - len(expected))
    assert first is not None
    return first[0], first[1], count, max_delta


def verify_sheet(
    label: str,
    actual_png: Path,
    committed_png: Path,
    meta: dict,
    actual_sidecar: Path | None,
    errors: list[str],
) -> int:
    if not committed_png.exists():
        errors.append(f"{label}: committed golden missing: {repo_rel(committed_png)}")
        return 0
    if not actual_png.exists():
        errors.append(f"{label}: actual render missing: {actual_png}")
        return 0
    aw, ah, ab = png_rgb_bytes(actual_png)
    cw, ch, cb = png_rgb_bytes(committed_png)
    if (aw, ah) != (cw, ch):
        errors.append(f"{label}: dimensions actual {aw}x{ah} != committed {cw}x{ch}")
        return 0
    if (cw, ch) != (meta["width"], meta["height"]):
        errors.append(f"{label}: committed dims {cw}x{ch} != manifest {meta['width']}x{meta['height']}")
    if committed_png.stat().st_size != meta["bytes"]:
        errors.append(f"{label}: committed bytes {committed_png.stat().st_size} != manifest {meta['bytes']}")
    diff = first_diff(ab, cb, cw)
    if diff is not None:
        x, y, count, delta = diff
        errors.append(
            f"{label}: pixel diff at ({x},{y}) — {count} differing pixels, max channel delta {delta}"
        )
    if actual_sidecar is not None:
        if not actual_sidecar.exists():
            errors.append(f"{label}: actual sidecar missing: {actual_sidecar}")
        else:
            side = load_json(actual_sidecar)
            cells = {c["id"]: c["box"] for c in side["cells"]}
            for cell in meta["cells"]:
                box = cells.get(cell["id"])
                if box is None:
                    errors.append(f"{label}: cell {cell['id']} missing from actual layout")
                    continue
                if any(abs(a - b) > 0.02 for a, b in zip(box, cell["box"])):
                    errors.append(
                        f"{label}: cell {cell['id']} box drifted actual={box} manifest={cell['box']}"
                    )
    return 1


def cmd_verify(args: argparse.Namespace) -> int:
    errors: list[str] = []
    if not INDEX.exists():
        raise SystemExit(f"missing golden index {INDEX}; run scripts/golden_parity.py build")
    index = load_json(INDEX)
    comp_manifest = load_json(MANIFEST)
    canonical = [c["id"] for c in comp_manifest["components"]]

    # 1) Index/README freshness.
    expected_readme = render_readme(index)
    if not README.exists():
        errors.append("missing design/golden/native/README.md")
    elif README.read_text() != expected_readme:
        errors.append("design/golden/native/README.md is stale vs golden-manifest.json")
    if set(index["components"]) != set(canonical):
        errors.append(
            "golden manifest component set mismatch: "
            f"missing={sorted(set(canonical) - set(index['components']))} "
            f"extra={sorted(set(index['components']) - set(canonical))}"
        )
    sheets = {Path(s["file"]).name: s for s in index["sheets"]}
    totals_bytes = 0
    for s in index["sheets"]:
        path = REPO / s["file"]
        if not path.exists():
            errors.append(f"missing committed sheet {s['file']}")
        else:
            totals_bytes += path.stat().st_size
            if path.stat().st_size != s["bytes"]:
                errors.append(f"{path.name}: bytes changed ({path.stat().st_size} != {s['bytes']})")
        # Coverage / bounds sanity.
        for cell in s["cells"]:
            x, y, w, h = cell["box"]
            if w <= 0 or h <= 0 or x < -0.5 or y < -0.5 or x + w > s["width"] + 0.5 or y + h > s["height"] + 0.5:
                errors.append(f"{path.name}: cell {cell['id']} box out of bounds: {cell['box']}")
    if totals_bytes > MAX_TOTAL_BYTES:
        errors.append(f"golden PNG bytes {totals_bytes} exceed budget {MAX_TOTAL_BYTES}")

    # 2b) Web/native/FigCraft mapping refs must exist and FigCraft variant
    #     counts must match the design catalog.
    figcat = load_json(FIGCATALOG)
    fig_sets = {entry["name"]: entry for entry in figcat["implemented"]}
    for cid in canonical:
        entry = index["components"].get(cid)
        if not entry:
            continue
        for ref_key in ("webRef", "nativeRef"):
            refs = [part.strip() for part in entry.get(ref_key, "").split(";") if part.strip()]
            if not refs:
                errors.append(f"{cid}: empty {ref_key}")
            for ref in refs:
                if not (REPO / ref).exists():
                    errors.append(f"{cid}: {ref_key} does not resolve: {ref!r}")
        fset = fig_sets.get(entry.get("figcraftSet", ""))
        if fset is None:
            errors.append(f"{cid}: FigCraft set missing: {entry.get('figcraftSet')!r}")
        elif len(fset.get("variants", [])) != entry.get("figcraftVariants"):
            errors.append(
                f"{cid}: FigCraft variant count {entry.get('figcraftVariants')} != catalog {len(fset['variants'])}"
            )

    # 2c) Every PNG in design/golden/native must be indexed (except README).
    indexed_files = {Path(s["file"]).name for s in index["sheets"]} | {"README.md"}
    if NATIVE.is_dir():
        extras = sorted(p.name for p in NATIVE.iterdir() if p.is_file() and p.name not in indexed_files)
        if extras:
            errors.append(f"unindexed files in design/golden/native: {extras}")

    # 3) Pixel diffs against freshly rendered PNGs.
    compared = 0
    actual_dir = Path(args.actual)
    for s in index["sheets"]:
        name = Path(s["file"]).name
        if s["kind"] == "family":
            actual_png = actual_dir / name
            if not actual_dir.is_dir():
                errors.append(f"actual dir missing: {actual_dir}")
                break
            compared += verify_sheet(
                name,
                actual_png,
                NATIVE / name,
                s,
                actual_dir / f"{Path(name).stem}.json",
                errors,
            )
        else:
            themes_dir = Path(args.themes)
            actual_png = themes_dir / name
            if not themes_dir.is_dir():
                errors.append(f"theme-overviews dir missing: {themes_dir}")
                break
            compared += verify_sheet(
                name,
                actual_png,
                NATIVE / name,
                s,
                themes_dir / f"{Path(name).stem}.json",
                errors,
            )
    # All cells across committed sheets must include every canonical component's
    # 4 Notebook family contexts.
    for cid in canonical:
        entry = index["components"].get(cid)
        if not entry:
            continue
        got = {(c["mode"], c["context"]) for c in entry["cells"]}
        want = {("light", "desktop"), ("dark", "desktop"), ("light", "mobile"), ("dark", "mobile")}
        if got != want:
            errors.append(f"{cid}: incomplete Notebook cells {sorted(got)}")
        if not entry.get("webRef") or not entry.get("nativeRef"):
            errors.append(f"{cid}: missing web/native mapping ref")

    if errors:
        for e in errors:
            print(f"FAIL: {e}", file=sys.stderr)
        print(f"golden gate FAILED ({len(errors)} issues)", file=sys.stderr)
        return 1
    print(
        f"golden gate OK: {compared} sheets pixel-identical "
        f"({len([s for s in index['sheets'] if s['kind'] == 'family'])} Notebook family + "
        f"{len([s for s in index['sheets'] if s['kind'] == 'theme-overview'])} theme overview), "
        f"{len(canonical)}/51 components mapped, {index['totals']['cells']} cells, "
        f"{totals_bytes / 1_000_000:.2f} MB committed PNGs"
    )
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="cmd", required=True)
    p_build = sub.add_parser("build", help="optimize raw renders + write manifest/README")
    p_build.set_defaults(func=cmd_build)
    p_verify = sub.add_parser("verify", help="pixel-diff actual renders vs committed goldens")
    p_verify.add_argument("--actual", default=str(TMP / "actual"))
    p_verify.add_argument("--themes", default=str(TMP / "theme-overviews"))
    p_verify.set_defaults(func=cmd_verify)
    args = parser.parse_args()
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
