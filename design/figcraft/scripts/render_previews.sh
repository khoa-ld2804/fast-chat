#!/usr/bin/env bash
# Render committed preview PNGs from FastChat-Notebook.figcraft.
# Needs figcraft-cli + fonts env from scripts/setup_figcraft.sh.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$HERE"
CLI="${FIGCRAFT_CLI:-figcraft-cli}"
command -v "$CLI" >/dev/null || { echo "figcraft-cli missing (run scripts/setup_figcraft.sh)" >&2; exit 1; }
[ -f info.json ] || "$CLI" info FastChat-Notebook.figcraft --json > info.json
mkdir -p previews .work

light=(
  "01:foundations-light" "02:library-light" "03:states" "04:auth-search"
  "05:chat-screens" "06:forum-screens" "07:docs-screens" "08:projects-screens"
  "09:workspace-settings" "10:composites"
)
for pair in "${light[@]}"; do
  n="${pair%%:*}"; f="${pair##*:}"
  pg="$(python3 -c 'import json,sys; d=json.load(open("info.json")); print(next(p["name"] for p in d["pages"] if p["name"].startswith(sys.argv[1])))' "$n")"
  "$CLI" export FastChat-Notebook.figcraft --page "$pg" -o "previews/$f.png"
done

# Dark previews: set the Notebook collection to Dark on every page in a scratch copy.
python3 - <<'PY'
import json, zipfile
from pathlib import Path
z = zipfile.ZipFile("FastChat-Notebook.figcraft")
d = json.loads(z.read("document.json"))
pids = [p if isinstance(p, int) else p["id"] for p in d["pages"]]
Path(".work/dark-pages.json").write_text(json.dumps(
    [{"command": "variable.setMode", "params": {"ids": pids, "collection": "Notebook", "mode": "Dark"}}]))
PY
"$CLI" run .work/dark-pages.json --in FastChat-Notebook.figcraft --out .work/dark.figcraft >/dev/null
for pair in "01:foundations-dark" "02:library-dark" "04:auth-search-dark" "05:chat-screens-dark"; do
  n="${pair%%:*}"; f="${pair##*:}"
  pg="$(python3 -c 'import json,sys; d=json.load(open("info.json")); print(next(p["name"] for p in d["pages"] if p["name"].startswith(sys.argv[1])))' "$n")"
  "$CLI" export .work/dark.figcraft --page "$pg" -o "previews/$f.png"
done
echo "previews rendered -> previews/"
