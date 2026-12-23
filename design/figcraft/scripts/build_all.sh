#!/usr/bin/env bash
# Rebuild design/figcraft/FastChat-Notebook.figcraft from tokens.json + scripts.
# Needs figcraft-cli 0.21.0 on PATH and XDG_DATA_HOME from scripts/setup_figcraft.sh
# (or run: eval "$(bash scripts/setup_figcraft.sh | tail -1)" — see README).
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$HERE"
CLI="${FIGCRAFT_CLI:-figcraft-cli}"
command -v "$CLI" >/dev/null || { echo "figcraft-cli missing; run scripts/setup_figcraft.sh then source its env.sh" >&2; exit 1; }
W=".work"
mkdir -p "$W"
"$CLI" --version

# 1. New document: 88 native variables (2 collections × 2 modes) + 51 component sets / 158 variants.
python3 scripts/build_native_library.py
"$CLI" run "$W/library-script.json" --out "$W/stage1.figcraft" > "$W/library-run.log"
printf '[{"command":"component.list","params":{}}]\n' > "$W/list.json"
"$CLI" run "$W/list.json" --in "$W/stage1.figcraft" > "$W/component-list.jsonl"
python3 scripts/extract_set_ids.py

# 2. Page 01 Foundations specimen instances.
python3 scripts/build_foundations.py
"$CLI" run "$W/foundations-script.json" --in "$W/stage1.figcraft" --out "$W/stage2.figcraft" > "$W/foundations-run.log"
python3 scripts/apply_specimens.py
"$CLI" run "$W/specimens-script.json" --in "$W/stage2.figcraft" --out "$W/stage3.figcraft" > "$W/specimens-run.log"

# 3. Pages 03–09 native screens (web + PC desktop + 390×844 mobile).
prev="stage3"
next="stage4"
i=4
for g in states auth chat forum docs projects workspace; do
  python3 scripts/build_screens.py "$g" >/dev/null
  "$CLI" run "$W/screens-$g.json" --in "$W/$prev.figcraft" --out "$W/$next.figcraft" > "$W/screens-$g.log"
  echo "built screens-$g -> $next"
  prev="$next"
  if [ "$g" = "states" ]; then next="stage5"; elif [ "$g" = "auth" ]; then next="stage6"; elif [ "$g" = "chat" ]; then next="stage7"; elif [ "$g" = "forum" ]; then next="stage8"; elif [ "$g" = "docs" ]; then next="stage9"; elif [ "$g" = "projects" ]; then next="stage10"; fi
done

# 4. Page 10 manifest composites & primitives (9 sets: Comment, DocTreeRow, ForumPostCard,
#    TaskCard, ThemeSwatchTile, VoteRail, RichContent, Tooltip, GradientMark).
python3 scripts/build_composites.py >/dev/null
"$CLI" run "$W/composites-script.json" --in "$W/stage10.figcraft" --out "$W/final.figcraft" > "$W/composites.log"

cp "$W/final.figcraft" FastChat-Notebook.figcraft
"$CLI" info FastChat-Notebook.figcraft --json > info.json
python3 scripts/validate_native.py
python3 "$HERE/../../design/validate_component_parity.py"
