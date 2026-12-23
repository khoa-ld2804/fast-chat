#!/usr/bin/env python3
"""Extract FigCraft component-set name -> id map from `.work/component-list.jsonl`."""
from __future__ import annotations

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
WORK = HERE / ".work"


def main():
    rows = []
    for line in (WORK / "component-list.jsonl").read_text().splitlines():
        if line.startswith("{"):
            obj = json.loads(line)
            if obj.get("ok") and isinstance(obj.get("result"), list):
                rows = obj["result"]
                break
    sets = {x["name"]: x["id"] for x in rows if x.get("type") == "COMPONENT_SET"}
    comps = [x for x in rows if x.get("type") == "COMPONENT"]
    (WORK / "component-set-ids.json").write_text(json.dumps(sets, indent=1))
    print(f"sets={len(sets)} variants={len(comps)}")
    if not sets:
        raise SystemExit("no COMPONENT_SET entries in component-list.jsonl")


if __name__ == "__main__":
    main()
