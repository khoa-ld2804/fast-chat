#!/usr/bin/env python3
"""Validate design/component-parity.md + design/component-manifest.json.

Read-only, stdlib only. Exit 0 = manifest internally consistent, synced with
the Rune CATALOG / FigCraft catalog, and every blocking (component, surface)
gap is covered by an open closure-queue entry. Legacy Penpot gaps are checked
as explicitly flagged/exempt legacy and do not block alpha.

Usage: python3 design/validate_component_parity.py
"""
from __future__ import annotations

import json
import re
import sys
from collections import Counter
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
DESIGN = REPO / "design"
MANIFEST = DESIGN / "component-manifest.json"
MATRIX = DESIGN / "component-parity.md"
FIGCATALOG = DESIGN / "figcraft" / "component-catalog.json"
KIT_MOD = REPO / "clients/rune/crates/chat-ui/src/kit/mod.rs"
KIT_DIR = KIT_MOD.parent

OK_STATUS = {"exact", "mapped"}
BLOCKING = {"partial", "unused", "missing"}
VALID = OK_STATUS | BLOCKING
IMPL_SURFACES = ("web", "desktop", "mobile")
DESIGN_SURFACES = ("penpot", "figcraft")
ALL_SURFACES = IMPL_SURFACES + DESIGN_SURFACES
NEW9 = {"Comment", "DocTreeRow", "ForumPostCard", "TaskCard", "ThemeSwatchTile",
        "VoteRail", "RichContent", "Tooltip", "GradientMark"}
REMAINING_UNUSED: set[str] = set()
C3_C8_ADOPTED = {
    "MessageBubble", "DayDivider", "TypingIndicator", "AttachmentCard", "PresenceDot",
    "RoomRow", "RailItem", "UserRow", "SearchField", "Toast", "Skeleton", "CardHeader",
    "ProgressBar", "Tabs", "TaskCard", "ThemeSwatchTile", "GradientMark", "VoteRail",
    "ForumPostCard", "Comment", "RichContent", "DocTreeRow",
}

errors: list[str] = []
warnings: list[str] = []


def err(msg: str) -> None:
    errors.append(msg)


def load_manifest() -> dict:
    if not MANIFEST.exists():
        err(f"missing {MANIFEST.relative_to(REPO)}")
        return {}
    try:
        return json.loads(MANIFEST.read_text())
    except json.JSONDecodeError as exc:
        err(f"manifest is not valid JSON: {exc}")
        return {}


def parse_kit_catalog() -> list[str]:
    if not KIT_MOD.exists():
        return []
    src = KIT_MOD.read_text()
    return re.findall(
        r'CatalogEntry\s*\{\s*name:\s*"([^"]+)",\s*module:\s*"[^"]+",\s*variants:\s*"[^"]+",\s*screens:\s*"[^"]+",\s*\}',
        src,
        re.S,
    )


def status(c: dict, surface: str) -> str:
    if surface in DESIGN_SURFACES:
        return c["surfaces"]["design"][surface]["status"]
    return c["surfaces"][surface]["status"]


def is_legacy_penpot(c: dict) -> bool:
    pp = c["surfaces"]["design"]["penpot"]
    return pp.get("legacy") is True and pp.get("supersededBy") == "design.figcraft" and pp.get("blockingForAlpha") is False


def validate(manifest: dict) -> None:
    if not manifest:
        return
    comps = manifest.get("components")
    if not isinstance(comps, list) or not comps:
        err("components must be a non-empty list")
        return
    byid = {c.get("id"): c for c in comps}

    # --- unique IDs / canonical names + required spec fields
    ids = [c.get("id") for c in comps]
    for label, values in (("component ids", ids), ("canonical names", [c.get("canonical") for c in comps])):
        dups = [k for k, n in Counter(values).items() if n > 1]
        if dups:
            err(f"duplicate {label}: {dups}")
    for c in comps:
        cid = c.get("id")
        if cid != c.get("canonical"):
            err(f"{cid}: id and canonical must match for tool-agnostic IDs")
        spec = c.get("spec", {})
        for field in ("variants", "screens", "responsive"):
            if not spec.get(field):
                err(f"{cid}: spec.{field} required")
        if c.get("source") == "rune-kit":
            for surf in ("desktop", "mobile"):
                if not c["surfaces"][surf].get("ref"):
                    err(f"{cid}/{surf}: ref required for rune-kit")

    # --- refs exist on disk (path prefixes before ';')
    for c in comps:
        cid = c["id"]
        for surface in IMPL_SURFACES:
            s = c["surfaces"][surface]
            st = s["status"]
            if st not in VALID:
                err(f"{cid}/{surface}: invalid status {st!r}")
            ref = s.get("ref")
            if not ref:
                if st != "missing":
                    err(f"{cid}/{surface}: {st} requires ref")
                continue
            for part in re.split(r";\s*", ref):
                p = part.split(":")[0].strip()
                if p.startswith("clients/") and not (REPO / p).exists():
                    err(f"{cid}/{surface}: ref path does not exist: {p}")
        if c["surfaces"]["desktop"]["status"] != c["surfaces"]["mobile"]["status"]:
            err(f"{cid}: desktop/mobile statuses differ but both share chat-ui::kit")
        for ds in DESIGN_SURFACES:
            s = c["surfaces"]["design"][ds]
            if s["status"] not in VALID:
                err(f"{cid}/design.{ds}: invalid status {s['status']!r}")
            if s["status"] != "missing" and not s.get("ref"):
                err(f"{cid}/design.{ds}: {s['status']} requires ref")
            if ds == "penpot":
                if not is_legacy_penpot(c):
                    err(f"{cid}/design.penpot: must be flagged legacy/supersededBy=design.figcraft/blockingForAlpha=false")
                if s["status"] != "missing" and not s.get("master"):
                    err(f"{cid}/design.penpot: master required when present")
                if s["status"] == "missing" and s.get("master"):
                    err(f"{cid}/design.penpot: missing status must have null master")
            if ds == "figcraft" and s["status"] == "exact" and not s.get("set"):
                err(f"{cid}/design.figcraft: exact requires set name")
            if ds == "figcraft" and s["status"] != "missing":
                ref = s.get("ref") or ""
                if not ref.startswith("design/figcraft/"):
                    err(f"{cid}/design.figcraft: ref must point into design/figcraft/ (got {ref!r})")

    # --- CATALOG / manifest sync
    counts = manifest.get("counts", {})
    if counts.get("canonicalComponents") != len(comps):
        err(f"counts.canonicalComponents {counts.get('canonicalComponents')} != {len(comps)}")
    kit_names = parse_kit_catalog()
    manifest_kit = [c["id"] for c in comps if c.get("source") == "rune-kit"]
    if kit_names:
        if len(kit_names) != counts.get("runeKitCatalog"):
            err(f"kit CATALOG has {len(kit_names)} entries, manifest counts.runeKitCatalog={counts.get('runeKitCatalog')}")
        if set(kit_names) != set(manifest_kit):
            err(f"rune-kit ids mismatch manifest vs CATALOG: {sorted(set(kit_names) ^ set(manifest_kit))}")
        if len(kit_names) != 51:
            err(f"expected 51 Rune CATALOG entries after C4, found {len(kit_names)}")
    else:
        err("kit CATALOG not parsed from clients/rune/crates/chat-ui/src/kit/mod.rs")
    if not NEW9.issubset(set(manifest_kit)):
        err(f"C4 new components missing from rune-kit set: {sorted(NEW9 - set(manifest_kit))}")

    # --- TODO(native) marker count + unused classification
    todo_src = 0
    if KIT_DIR.exists():
        for f in KIT_DIR.glob("*.rs"):
            if f.name != "mod.rs":
                todo_src += f.read_text().count("TODO(native)")
        if todo_src != counts.get("runeKitTodoNative"):
            err(f"kit TODO(native) count {todo_src} != counts.runeKitTodoNative {counts.get('runeKitTodoNative')}")
    else:
        err("kit dir missing")
    unused = sorted(c["id"] for c in comps if c["surfaces"]["desktop"]["status"] == "unused")
    if counts.get("unusedKitComponents") != len(unused):
        err(f"counts.unusedKitComponents {counts.get('unusedKitComponents')} != desktop unused {len(unused)}")
    if todo_src != 0:
        err(f"expected 0 TODO(native) markers after C9, found {todo_src}")
    if counts.get("staleTodoNative") != []:
        err(f"counts.staleTodoNative must be [], got {counts.get('staleTodoNative')}")
    if unused:
        err(f"expected 0 unused kit components after C9, found {unused}")
    if counts.get("unusedKitComponents") != 0:
        err(f"counts.unusedKitComponents must be 0, got {counts.get('unusedKitComponents')}")
    if byid["Tabs"]["surfaces"]["desktop"]["status"] not in OK_STATUS:
        err("Tabs must be exact via chat-forum-docs/src/forum/view.rs:102")
    if byid["Dropdown"]["surfaces"]["desktop"]["status"] != "mapped" or byid["Dropdown"]["surfaces"]["mobile"]["status"] != "mapped":
        err("Dropdown must be mapped via interactive search menu primitives (view.rs:195,268 + controller + headless tests)")
    if byid["Tooltip"]["surfaces"]["desktop"]["status"] != "exact" or byid["Tooltip"]["surfaces"]["mobile"]["status"] != "exact":
        err("Tooltip must be exact via production Tooltip::attach .help call sites")
    for cid in sorted(C3_C8_ADOPTED):
        if byid[cid]["surfaces"]["desktop"]["status"] != "exact" or byid[cid]["surfaces"]["mobile"]["status"] != "exact":
            err(f"{cid}: C3/C8 adopted component must be exact on desktop/mobile")
        if "production call sites:" not in byid[cid]["surfaces"]["desktop"].get("usage", ""):
            err(f"{cid}: desktop usage must cite production call sites")
    if byid["SegmentedControl"]["surfaces"]["desktop"]["status"] != "mapped" or byid["SegmentedControl"]["surfaces"]["mobile"]["status"] != "mapped":
        err("SegmentedControl must be mapped via active segment_item/segmented_track primitives (Projects/Settings)")
    for cid in NEW9 - REMAINING_UNUSED:
        if byid[cid]["surfaces"]["desktop"]["status"] != "exact" or byid[cid]["surfaces"]["mobile"]["status"] != "exact":
            err(f"{cid}: C4 component should be production-adopted exact under C3/C8 unless in C9")

    # --- counts recomputed
    computed = {s: Counter(status(c, s) for c in comps) for s in ALL_SURFACES}
    for s in ALL_SURFACES:
        key = s if s in IMPL_SURFACES else f"design.{s}"
        declared = counts.get("surfaces", {}).get(key, {})
        got = dict(computed[s])
        if Counter(declared) != Counter(got):
            err(f"counts.surfaces.{key} {declared} != recomputed {got}")
    passing = {
        "web": sum(status(c, "web") in OK_STATUS for c in comps),
        "desktop": sum(status(c, "desktop") in OK_STATUS for c in comps),
        "mobile": sum(status(c, "mobile") in OK_STATUS for c in comps),
        "allThreeImplementationSurfaces": sum(
            all(status(c, s) in OK_STATUS for s in IMPL_SURFACES) for c in comps
        ),
        "figcraft": sum(status(c, "figcraft") in OK_STATUS for c in comps),
    }
    if counts.get("passing") != passing:
        err(f"counts.passing {counts.get('passing')} != recomputed {passing}")

    # --- Penpot legacy metadata + counts
    legacy = manifest.get("penpotLegacy", {})
    if not (legacy.get("status") == "legacy-superseded" and legacy.get("supersededBy") == "design.figcraft"
            and legacy.get("blockingForAlpha") is False):
        err("penpotLegacy must declare legacy-superseded, supersededBy=design.figcraft, blockingForAlpha=false")
    pc = counts.get("penpot", {})
    for flag in ("legacy", "blockingForAlpha"):
        if flag == "legacy" and pc.get("legacy") is not True:
            err("counts.penpot.legacy must be true")
        if flag == "blockingForAlpha" and pc.get("blockingForAlpha") is not False:
            err("counts.penpot.blockingForAlpha must be false")
    if pc.get("supersededBy") != "design.figcraft":
        err("counts.penpot.supersededBy must be design.figcraft")
    penpot_masters = [c["surfaces"]["design"]["penpot"].get("master") for c in comps
                      if c["surfaces"]["design"]["penpot"].get("master")]
    if len(penpot_masters) != len(set(penpot_masters)):
        err("duplicate Penpot master mapping")
    if len(penpot_masters) != pc.get("masters"):
        err(f"counts.penpot.masters {pc.get('masters')} != {len(penpot_masters)}")
    penpot_variants = sum(c["surfaces"]["design"]["penpot"].get("variants", 0) for c in comps)
    if penpot_variants != pc.get("variants"):
        err(f"counts.penpot.variants {pc.get('variants')} != {penpot_variants}")
    if pc.get("variantFamilies", 0) * 0 + pc.get("variantFamilyVariants", 0) + pc.get("singles", 0) != pc.get("variants"):
        err("counts.penpot variants must equal variantFamilyVariants + singles")

    # --- FigCraft cross-check against promoted catalog
    fc = counts.get("figcraft", {})
    if not FIGCATALOG.exists():
        err("missing design/figcraft/component-catalog.json (cannot verify FigCraft statuses)")
    else:
        try:
            data = json.loads(FIGCATALOG.read_text())
            sets = {x["name"]: len(x["variants"]) for x in data.get("implemented", [])}
            if fc.get("artifactSets") != len(sets):
                err(f"counts.figcraft.artifactSets {fc.get('artifactSets')} != catalog {len(sets)}")
            if fc.get("artifactVariants") != sum(sets.values()):
                err(f"counts.figcraft.artifactVariants {fc.get('artifactVariants')} != catalog {sum(sets.values())}")
            if set(sets) != set(ids):
                err(f"FigCraft catalog set names != manifest ids: {sorted(set(sets) ^ set(ids))}")
            for c in comps:
                fg = c["surfaces"]["design"]["figcraft"]
                n = sets.get(c["id"])
                if fg["status"] == "exact":
                    if n is None:
                        err(f"{c['id']}: FigCraft exact but set missing from catalog")
                    elif fg.get("variants") != n:
                        err(f"{c['id']}: FigCraft manifest variants {fg.get('variants')} != catalog {n}")
                else:
                    err(f"{c['id']}: FigCraft rebuild landed with 51 sets; status should be exact (got {fg['status']})")
        except (json.JSONDecodeError, KeyError) as exc:
            err(f"FigCraft catalog unreadable: {exc}")

    # --- closure queue: every alpha-blocking gap covered; legacy Penpot exempt
    closure = manifest.get("closureQueue", [])
    covered_open: set[tuple[str, str]] = set()
    covered_exempt: set[tuple[str, str]] = set()
    known = set(ids)
    for item in closure:
        exempt = item.get("blockingForAlpha") is False
        if not item.get("owner") or not item.get("action") or "status" not in item:
            err(f"closure {item.get('id')}: owner, action, status required")
        if exempt and item.get("status") != "exempt-legacy":
            err(f"closure {item.get('id')}: non-blocking item must have status=exempt-legacy")
        if not exempt and item.get("status") != "open":
            err(f"closure {item.get('id')}: blocking item must have status=open")
        for cid in item.get("ids", []):
            if cid not in known:
                err(f"closure {item.get('id')}: unknown component id {cid}")
            for s in item.get("surfaces", []):
                key = s.replace("design.", "")
                if key not in ALL_SURFACES:
                    err(f"closure {item.get('id')}: unknown surface {s}")
                (covered_exempt if exempt else covered_open).add((cid, key))
    blocking = set()
    for c in comps:
        for s in ALL_SURFACES:
            if status(c, s) not in BLOCKING:
                continue
            if s == "penpot" and is_legacy_penpot(c):
                continue  # legacy Penpot is informational, never alpha-blocking
            blocking.add((c["id"], s))
    uncovered = blocking - covered_open
    if uncovered:
        err(f"{len(uncovered)} alpha-blocking gaps lack open closure entry: {sorted(uncovered)[:10]}")
    if covered_open & covered_exempt:
        err(f"pairs in both open and exempt closure: {sorted(covered_open & covered_exempt)[:10]}")
    penpot_gaps = {(c["id"], "penpot") for c in comps if status(c, "penpot") in BLOCKING}
    uncovered_legacy = penpot_gaps - covered_exempt
    if uncovered_legacy:
        err(f"{len(uncovered_legacy)} legacy Penpot gaps lack exempt-legacy closure: {sorted(uncovered_legacy)[:8]}")
    if (covered_open | covered_exempt) - {(c["id"], s) for c in comps for s in ALL_SURFACES if status(c, s) in BLOCKING}:
        stale = sorted((covered_open | covered_exempt) - {(c["id"], s) for c in comps for s in ALL_SURFACES if status(c, s) in BLOCKING})
        warnings.append(f"closure entries cover non-blocking pairs: {stale[:8]}")

    # --- closed closure audit trail
    closed = {x.get("id") for x in manifest.get("closedClosure", [])}
    for req in ("C1", "C3/C8", "C4", "C7", "C9"):
        if req not in closed:
            err(f"closedClosure missing {req}")
    open_items = [x for x in manifest.get("closureQueue", []) if x.get("status") == "open"]
    if open_items:
        err(f"expected no open closure items after C9, got {[x.get('id') for x in open_items]}")
    for cid in ("Dropdown", "Tooltip"):
        for surf in ("desktop", "mobile"):
            u = byid[cid]["surfaces"][surf].get("usage", "")
            if not u or "production" not in u and "interactive" not in u:
                err(f"{cid}/{surf}: usage evidence required for C9 closure")

    # --- matrix doc present + every id referenced
    if not MATRIX.exists():
        err("missing design/component-parity.md")
    else:
        md = MATRIX.read_text()
        missing_md = [cid for cid in ids if f"`{cid}`" not in md]
        if missing_md:
            err(f"component-parity.md missing ids: {missing_md}")
        for key in ("exact", "mapped", "partial", "unused", "missing", "C3", "C9", "legacy", "superseded", "visual"):
            if key not in md:
                warnings.append(f"component-parity.md does not mention {key!r}")


def main() -> int:
    manifest = load_manifest()
    validate(manifest)
    if warnings:
        print("WARNINGS:")
        for w in warnings:
            print(f"  - {w}")
    if errors:
        print(f"FAIL ({len(errors)} errors):")
        for e in errors:
            print(f"  - {e}")
        return 1
    c = manifest.get("counts", {})
    s = c.get("surfaces", {})
    p = c.get("passing", {})
    print("PASS — component parity manifest consistent + all alpha-blocking gaps have open closure owners")
    print(f"  canonical components: {c.get('canonicalComponents')} "
          f"(rune kit CATALOG: {c.get('runeKitCatalog')}, TODO(native): {c.get('runeKitTodoNative')}, "
          f"unused kit total: {c.get('unusedKitComponents')})")
    print(f"  web:     {s.get('web')}  passing={p.get('web')}")
    print(f"  desktop: {s.get('desktop')}  passing={p.get('desktop')}")
    print(f"  mobile:  {s.get('mobile')}  passing={p.get('mobile')}")
    print(f"  passing on all 3 implementation surfaces: {p.get('allThreeImplementationSurfaces')}/{c.get('canonicalComponents')}")
    print(f"  design.penpot (LEGACY/superseded, non-blocking): {s.get('design.penpot')}  "
          f"masters={c.get('penpot', {}).get('masters')} variants={c.get('penpot', {}).get('variants')} "
          f"blockingForAlpha={c.get('penpot', {}).get('blockingForAlpha')}")
    print(f"  design.figcraft: {s.get('design.figcraft')}  "
          f"sets={c.get('figcraft', {}).get('artifactSets')} variants={c.get('figcraft', {}).get('artifactVariants')}  "
          f"passing={p.get('figcraft')}")
    print(f"  closure open: {[x['id'] for x in manifest.get('closureQueue', []) if x.get('status') == 'open']}; "
          f"exempt-legacy: {[x['id'] for x in manifest.get('closureQueue', []) if x.get('status') == 'exempt-legacy']}; "
          f"closed: {[x.get('id') for x in manifest.get('closedClosure', [])]}")
    vr = manifest.get("counts", {}).get("visualReview", {})
    print(f"  visual/golden signoff: golden={vr.get('golden')}; humanSignoff={vr.get('humanSignoff')}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
