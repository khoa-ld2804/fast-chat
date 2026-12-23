#!/usr/bin/env python3
"""Emit `.work/specimens-script.json` for the Foundations specimen card.

Reads `.work/stage2.figcraft` (to find the card node id), `.work/component-set-ids.json`
and `.work/foundations-specimens.json` (written by build_foundations.py).
"""
from __future__ import annotations

import json
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
WORK = HERE / ".work"


def main():
    z = zipfile.ZipFile(WORK / "stage2.figcraft")
    doc = json.loads(z.read("document.json"))
    card_ids = [int(k) for k, v in doc["nodes"].items() if v.get("name") == "Specimen · Controls"]
    if len(card_ids) != 1:
        raise SystemExit(f"expected one specimen card, found {card_ids}")
    card = card_ids[0]
    ids = json.loads((WORK / "component-set-ids.json").read_text())
    placements = json.loads((WORK / "foundations-specimens.json").read_text())["placements"]
    steps = []
    n = 0
    for comp, x, y, props in placements:
        n += 1
        ref = f"sp{n}"
        steps.append({"command": "instance.create", "as": ref,
                      "params": {"component": ids[comp], "x": x, "y": y, "parent": card}})
        if props:
            steps.append({"command": "instance.setProperties",
                          "params": {"ids": [{"$ref": ref}], "properties": props}})
    (WORK / "specimens-script.json").write_text(json.dumps(steps, ensure_ascii=False))
    print(f"specimens={len(placements)} steps={len(steps)} card={card}")


if __name__ == "__main__":
    main()
