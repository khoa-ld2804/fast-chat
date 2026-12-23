#!/usr/bin/env python3
"""Validate design/figcraft/FastChat-Notebook.figcraft against manifest + catalog.

Pure stdlib; reads the .figcraft archive (ZIP document.json) directly, plus
info.json written by `figcraft-cli info --json`. Exit 0 only when everything
below holds.
"""
from __future__ import annotations

import json
import sys
import zipfile
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
REPO = HERE.parent.parent
DOC = HERE / "FastChat-Notebook.figcraft"
INFO = HERE / "info.json"
CATALOG = HERE / "component-catalog.json"
MANIFEST = REPO / "design/component-manifest.json"
TOKENS = HERE / "tokens.json"

EXPECTED_PAGES = [
    ("01", "01 · Foundations & Tokens", 1),
    ("02", "02 · Component Library", 1),
    ("03", "03 · Native States & Feedback", 2),
    ("04", "04 · Web & PC · Auth & Search", 6),
    ("05", "05 · Chat", 8),
    ("06", "06 · Forum", 5),
    ("07", "07 · Docs", 6),
    ("08", "08 · Projects", 6),
    ("09", "09 · Workspace & Settings", 9),
    ("10", "10 · Manifest Composites & Primitives", 2),
]
REQUIRED_BOARDS = {
    "03": ["States · Feedback, forms & overlays (desktop)", "States · Mobile"],
    "04": ["Auth · Sign in (web", "Auth · Create account (web", "Auth · Sign in (mobile)",
           "Auth · Verify code (mobile)", "Search · Global overlay (web", "Search · Results (mobile)"],
    "05": ["Chat · #general (desktop, light)", "Chat · #general (desktop, Notebook dark)",
           "Chat · Thread & replies (desktop)", "Chat · Empty channel (desktop)",
           "Chat · #general (mobile)", "Chat · Thread & replies (mobile)",
           "Chat · Empty channel (mobile)", "Chat · Channel list (mobile)"],
    "06": ["Forum · All posts (web", "Forum · Post detail & replies (web", "Forum · New post (web",
           "Forum · All posts (mobile)", "Forum · Thread & replies (mobile)"],
    "07": ["Docs · Home & recent (web", "Docs · Rich-text editor (web", "Docs · Preview & outline (web",
           "Docs · History & conflict (web 1440)", "Docs · Home (mobile)", "Docs · Editor & outline (mobile)"],
    "08": ["Projects · Overview & My Tasks (web", "Projects · Kanban board (web",
           "Projects · Task detail (web", "Projects · Home & My Tasks (mobile)",
           "Projects · Board (mobile", "Projects · Task sheet (mobile"],
    "09": ["Workspace · Company & members (web", "Settings · Appearance (web", "Settings · Security (web",
           "Settings · Notifications (web", "Workspace · Company (mobile)", "Settings · Index (mobile",
           "Settings · Appearance (mobile)", "Settings · Security (mobile", "Settings · Notifications (mobile)"],
    "10": ["Composites · Applied in screens", "Composites · Variant matrix"],
}
OBSOLETE = {"SectionHeader", "Checklist", "StatTile", "ChoiceTile"}

errors: list[str] = []
warnings: list[str] = []


def err(msg: str) -> None:
    errors.append(msg)


def warn(msg: str) -> None:
    warnings.append(msg)


def main() -> int:
    for f in (DOC, INFO, CATALOG, MANIFEST, TOKENS):
        if not f.exists():
            err(f"missing {f}")
    if errors:
        return report()
    z = zipfile.ZipFile(DOC)
    doc = json.loads(z.read("document.json"))
    info = json.loads(INFO.read_text())
    cat = json.loads(CATALOG.read_text())
    man = json.loads(MANIFEST.read_text())
    toks = json.loads(TOKENS.read_text())
    nodes = doc["nodes"]

    # --- pages / boards
    page_ids = [p if isinstance(p, int) else p["id"] for p in doc["pages"]]
    if len(page_ids) != 10:
        err(f"expected 10 pages, have {len(page_ids)}")
    page_by_name = {nodes[str(pid)]["name"]: int(pid) for pid in page_ids}
    board_names = {}
    for pid in page_ids:
        pg = nodes[str(pid)]
        boards = [nodes[str(c)] for c in pg.get("children", []) if nodes[str(c)].get("type") == "frame"]
        board_names[pg["name"]] = [b.get("name", "") for b in boards]
    for prefix, pname, nboards in EXPECTED_PAGES:
        if pname not in page_by_name:
            err(f"missing page {pname}")
            continue
        if len(board_names[pname]) != nboards:
            err(f"{pname}: expected {nboards} boards, have {len(board_names[pname])}")
    total_boards = sum(len(v) for v in board_names.values())
    if total_boards != 46:
        err(f"expected 46 native boards, have {total_boards}")
    for prefix, req in REQUIRED_BOARDS.items():
        pname = next((n for n in page_by_name if n.startswith(prefix)), None)
        if not pname:
            continue
        for needle in req:
            if not any(needle in b for b in board_names[pname]):
                err(f"page {prefix}: missing screen board containing {needle!r}")
    # no stale Penpot imports
    for bad in ("Notebook Foundations · Light", "Notebook Components · Light", "Theme sample · Linear Dark"):
        if any(bad in b for bs in board_names.values() for b in bs):
            err(f"stale imported board still present: {bad!r}")

    # --- variables
    vars_ = doc.get("variables", {})
    collections = vars_.get("collections", [])
    variables = vars_.get("variables", [])
    if isinstance(variables, dict):
        variables = list(variables.values())
    tok_count = sum(len(c["variables"]) for c in toks["collections"])
    if len(collections) != len(toks["collections"]):
        err(f"collections {len(collections)} != tokens {len(toks['collections'])}")
    if len(variables) != tok_count:
        err(f"variables {len(variables)} != tokens {tok_count}")
    for col in collections:
        modes = [m.get("name") for m in col.get("modes", [])]
        if sorted(modes) != ["Dark", "Light"]:
            err(f"collection {col.get('name')}: modes {modes}")
    info_vars = info.get("variables")
    if info_vars != len(variables):
        err(f"info.json variables {info_vars} != archive {len(variables)}")

    # --- fonts / info basics
    if info.get("missingFonts"):
        err(f"missingFonts: {[m.get('family') for m in info['missingFonts']]}")
    if info.get("notes"):
        warn(f"info notes: {info['notes']}")
    if info.get("nodes") != len(nodes):
        err(f"info nodes {info.get('nodes')} != archive {len(nodes)}")
    if len(info.get("pages", [])) != 10:
        err("info.json page count != 10")

    # --- component sets vs manifest/catalog
    sets = {n["name"]: n for n in nodes.values() if n.get("type") == "componentSet"}
    comps = [n for n in nodes.values() if n.get("type") == "component"]
    canonical = [c["id"] for c in man["components"]]
    if len(sets) != 51:
        err(f"component sets {len(sets)} != 51")
    if len(comps) != 158:
        err(f"component variants {len(comps)} != 158")
    missing = sorted(set(canonical) - set(sets))
    extra = sorted(set(sets) - set(canonical))
    if missing:
        err(f"missing sets vs manifest: {missing}")
    if extra:
        err(f"non-canonical sets: {extra}")
    obsolete = sorted(OBSOLETE & set(sets))
    if obsolete:
        err(f"obsolete pre-cleanup sets present: {obsolete}")
    cat_by = {x["name"]: x for x in cat.get("implemented", [])}
    if cat.get("familyCount") != 51 or cat.get("variantCount") != 158:
        err(f"catalog counts stale: {cat.get('familyCount')}/{cat.get('variantCount')}")
    for c in man["components"]:
        cid = c["id"]
        f = c.get("surfaces", {}).get("design", {}).get("figcraft", {})
        if cid not in sets:
            continue
        nvariants = len([x for x in sets[cid].get("children", []) if nodes[str(x)].get("type") == "component"])
        if f.get("status") != "exact" or f.get("set") != cid:
            err(f"manifest figcraft entry for {cid} not exact/set: {f.get('status')}/{f.get('set')}")
        if f.get("variants") != nvariants:
            err(f"{cid}: manifest variants {f.get('variants')} != archive {nvariants}")
        if cid not in cat_by or len(cat_by[cid]["variants"]) != nvariants:
            err(f"{cid}: catalog mismatch")
        root = nodes[str(sets[cid]["id"])]
        if not nodes[str(root["id"])].get("children"):
            err(f"{cid}: empty set")
    declared = man.get("counts", {}).get("figcraft", {})
    if declared.get("artifactSets") != 51 or declared.get("artifactVariants") != 158:
        err(f"manifest counts.figcraft stale: {declared}")
    if man.get("counts", {}).get("surfaces", {}).get("design.figcraft") != {"exact": 51, "mapped": 0, "partial": 0, "missing": 0}:
        err("manifest design.figcraft surface counts stale")
    if any(q.get("id") == "C7" for q in man.get("closureQueue", [])):
        err("closureQueue C7 should be closed/removed")

    # --- bindings / instances
    bound_nodes = sum(1 for n in nodes.values() if n.get("bound"))
    instances = [n for n in nodes.values() if isinstance(n.get("kind"), dict) and n["kind"].get("type") == "instance"]
    if bound_nodes < 1000:
        err(f"only {bound_nodes} variable-bound nodes")
    # Library/composite/foundation pages keep native instances (pages 01 + 10).
    # Live-parity screen boards (pages 03-09) are flat primitives bound to
    # Notebook variables so their layout matches the running app pixel-for-pixel.
    if len(instances) < 100:
        err(f"only {len(instances)} native instances")
    for prefix, pname, _ in EXPECTED_PAGES:
        pid = page_by_name.get(pname)
        if pid is None:
            continue
        stack = [pid]
        seen = set()
        page_bound = 0
        while stack:
            k = stack.pop()
            if k in seen:
                continue
            seen.add(k)
            nd = nodes.get(str(k))
            if not nd:
                continue
            if nd.get("bound"):
                page_bound += 1
            stack.extend(nd.get("children", []))
        if page_bound == 0:
            err(f"page {pname}: no variable-bound layers")

    # --- report
    types = Counter(n.get("type") for n in nodes.values())
    print(f"native file: {DOC.name} ({DOC.stat().st_size:,} bytes)")
    print(f"pages={len(page_ids)} boards={total_boards} nodes={len(nodes)} "
          f"variables={len(variables)} collections={len(collections)}")
    print(f"componentSets={len(sets)} variants={len(comps)} instances={len(instances)} "
          f"boundNodes={bound_nodes}")
    print("page boards: " + ", ".join(f"{p[:2]}={len(board_names.get(p, []))}" for p in [e[1] for e in EXPECTED_PAGES]))
    print(f"missingFonts={info.get('missingFonts')} types={dict(types)}")
    return report()


def report() -> int:
    for w in warnings:
        print("WARN:", w)
    if errors:
        print(f"FAIL ({len(errors)} errors):")
        for e in errors:
            print("  -", e)
        return 1
    print("PASS — native FigCraft artifact matches manifest (51 sets / 158 variants), catalog, tokens (88), fonts and 46 native screens.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
