#!/usr/bin/env bash
# Hard regression gate for native live first-load: process start -> every
# initial domain loaded and usable (auth, workspaces/rooms, active room first
# page, search corpus, forum, documents, projects/My Tasks/tasks, settings,
# notifications, realtime connected + subscribed) must finish under the budget.
#
# Usage:
#   scripts/boot-bench.sh                 # 9 iterations, 1000 ms budget
#   BOOT_BENCH_ITERS=7 scripts/boot-bench.sh
#   BOOT_BENCH_SEED=1 scripts/boot-bench.sh  # re-seed live fixture + session
#
# Requires the local live stack (Go core :58080, Centrifugo :58000, Mailpit
# :58025). On first run the script seeds a fixture account + keyring-equivalent
# file session (explicit `FASTCHAT_SECRET_FILE=1` dev opt-in) under
# /tmp/opencode/boot-bench/xdg. Exits non-zero on any budget/readiness/blocking
# regression.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BIN="${BOOT_BENCH_BIN:-$ROOT/target/release/chat-rune}"
ITERS="${BOOT_BENCH_ITERS:-9}"
BUDGET_MS="${BOOT_BENCH_BUDGET_MS:-1000}"
FIRST_FRAME_BUDGET_MS="${BOOT_BENCH_FIRST_FRAME_MS:-250}"
MIN_ROOMS="${BOOT_BENCH_MIN_ROOMS:-1}"
MIN_ROOM_MESSAGES="${BOOT_BENCH_MIN_ROOM_MESSAGES:-1}"
MIN_WORKSPACES="${BOOT_BENCH_MIN_WORKSPACES:-1}"
MIN_PROJECTS="${BOOT_BENCH_MIN_PROJECTS:-1}"
MIN_PROJECT_TASKS="${BOOT_BENCH_MIN_PROJECT_TASKS:-1}"
MIN_MY_TASKS="${BOOT_BENCH_MIN_MY_TASKS:-1}"
MIN_FORUM_POSTS="${BOOT_BENCH_MIN_FORUM_POSTS:-1}"
MIN_SEARCH_DOCS="${BOOT_BENCH_MIN_SEARCH_DOCS:-2}"

export CHAT_CORE_URL="${CHAT_CORE_URL:-http://127.0.0.1:58080}"
export CHAT_CENTRIFUGO_URL="${CHAT_CENTRIFUGO_URL:-ws://127.0.0.1:58000/connection/websocket}"
export XDG_DATA_HOME="${BOOT_BENCH_XDG:-/tmp/opencode/boot-bench/xdg}"
export FASTCHAT_SECRET_FILE=1
export FASTCHAT_BOOT_TRACE=1

FAIL=0
fail() { echo "FAIL: $*" >&2; FAIL=1; }

if [[ ! -x "$BIN" ]]; then
  echo "missing release binary: $BIN (run: cargo build -p chat-rune --release)" >&2
  exit 2
fi

# Seed fixture session/data when missing or requested.
if [[ "${BOOT_BENCH_SEED:-0}" != "0" || ! -f "$XDG_DATA_HOME/fastchat-rune/secrets/session.v1.secret" ]]; then
  echo "== seeding live boot fixture (session + workspace/room/messages/forum/doc/project/task) =="
  (cd "$ROOT" && cargo test -p chat-rune --test boot_fixture --offline -- --ignored --nocapture) \
    >/tmp/opencode/boot-bench-seed.log 2>&1 || {
    echo "fixture seed failed; see /tmp/opencode/boot-bench-seed.log" >&2
    tail -20 /tmp/opencode/boot-bench-seed.log >&2
    exit 2
  }
fi

# --- Static regression gate: no blocking calls anywhere in src/app UI code
# (only the standalone `smoke_realtime` probe helper in scene.rs may block). ---
bad=0
while IFS= read -r f; do
  if grep -nE '\.block_on\(|thread::sleep' "$f" >/dev/null; then
    echo "blocking call in UI code: $f"
    grep -nE '\.block_on\(|thread::sleep' "$f" | sed 's/^/  /'
    bad=1
  fi
done < <(find "$ROOT/src/app" -name '*.rs' ! -name 'scene.rs' | sort)
if [ "$bad" -ne 0 ]; then fail "blocking call remains in app UI code (src/app/**)"; fi
if ! grep -q 'rt.spawn(async move' "$ROOT/src/app/boot.rs"; then
  fail "async effect/boot tasks no longer spawn on the runtime"
fi
if ! grep -q 'execute_remote_effect' "$ROOT/src/app/pump.rs"; then
  fail "messaging effects no longer run through execute_remote_effect"
fi

TMP="$(mktemp -d /tmp/opencode/boot-bench.XXXXXX)"
trap 'rm -rf "$TMP"' EXIT
RESULTS="$TMP/results.tsv"
: >"$RESULTS"

run_once() { # $1=bin $2=out-prefix ; prints "wall_ms<TAB>ready_line<TAB>stderr_file"
  local bin="$1"
  local prefix="$2"
  local fifo="$TMP/${prefix}.fifo"
  local err="$TMP/${prefix}.err"
  : >"$err"
  rm -f "$fifo"; mkfifo "$fifo"
  exec 3<>"$fifo"
  "$bin" --realtime --duration 5 >/dev/null 2>"$fifo" &
  local pid=$!
  local start end ready="" total="" status=0
  start="$(date +%s%N)"
  while IFS= read -r -t 5 line <&3; do
    printf '%s\n' "$line" >>"$err"
    case "$line" in
      *"fastchat-boot: READY "*)
        ready="$line"
        end="$(date +%s%N)"
        break
        ;;
    esac
  done
  if [[ -z "$ready" ]]; then
    status=1
    end="$(date +%s%N)"
  fi
  kill -TERM "$pid" 2>/dev/null
  wait "$pid" 2>/dev/null
  exec 3>&-
  rm -f "$fifo"
  local wall_ms=$(( (end - start) / 1000000 ))
  echo "$wall_ms"$'\t'"$ready"$'\t'"$err"
}

echo "== boot-bench: $ITERS iterations =="
echo "bin=$BIN ($(stat -c '%s bytes, mtime %y' "$BIN" 2>/dev/null || stat -f '%z bytes' "$BIN"))"
echo "host=$(uname -srm) cpus=$(nproc 2>/dev/null || sysctl -n hw.ncpu 2>/dev/null || echo '?') cpu=$(awk -F: '/model name/{gsub(/^ +/,"",$2); print $2; exit}' /proc/cpuinfo 2>/dev/null || echo '?')"
echo "session=${XDG_SESSION_TYPE:-?}/${XDG_CURRENT_DESKTOP:-?} core=$CHAT_CORE_URL realtime=$CHAT_CENTRIFUGO_URL"
echo "budget: all-ready <= ${BUDGET_MS} ms (p95 & max), first frame <= ${FIRST_FRAME_BUDGET_MS} ms"

for i in $(seq 1 "$ITERS"); do
  IFS=$'\t' read -r wall_ms ready_line err_file < <(run_once "$BIN" "rel$i")
  if [[ -z "$ready_line" ]]; then
    fail "iteration $i: READY marker missing (timeout/hang); stderr: $err_file"
    [[ -f "$err_file" ]] && tail -5 "$err_file" >&2
    continue
  fi
  printf '%s\t%s\n' "$wall_ms" "$ready_line" >>"$RESULTS"
  # Copy stderr for phase extraction before temp cleanup.
  cp "$err_file" "$TMP/iter$i.err"
done

# --- Source-level checks on the debug-phase traces for stalls. ---
if [[ -x "$ROOT/target/debug/chat-rune" && "${BOOT_BENCH_SKIP_DEBUG_STALL:-0}" == "0" ]]; then
  IFS=$'\t' read -r _ _ debug_err < <(run_once "$ROOT/target/debug/chat-rune" "dbg")
  if grep -qE '`(poll|view|layout|draw)` blocked' "$debug_err"; then
    grep -E '`(poll|view|layout|draw)` blocked' "$debug_err" | head -3 >&2
    fail "debug stall detector: poll/view blocked on the main thread"
  fi
fi

if [[ ! -s "$RESULTS" ]]; then
  echo "no successful iterations" >&2
  exit 1
fi

# --- Extract per-iteration metrics. ---
METRICS="$TMP/metrics.tsv"
: >"$METRICS"
DOMAINS="$TMP/domains.tsv"
: >"$DOMAINS"
iter=0
while IFS=$'\t' read -r wall_ms ready_line; do
  iter=$((iter + 1))
  total="$(sed -E 's/.*total_ms=([0-9.]+).*/\1/' <<<"$ready_line")"
  first="$(sed -E 's/.*first_view_ms=([0-9.]+).*/\1/' <<<"$ready_line")"
  flags="$(sed -E 's/.*flags\[([^]]*)\].*/\1/' <<<"$ready_line")"
  get_num() { sed -E "s/.* $1=([0-9]+).*/\1/" <<<"$ready_line"; }
  rooms="$(get_num rooms)"; msgs="$(get_num room_messages)"; wss="$(get_num workspaces)"
  projects="$(get_num projects)"; ptasks="$(get_num project_tasks)"; mytasks="$(get_num my_tasks)"
  forum_posts="$(get_num forum_posts)"; doc_chars="$(get_num doc_chars)"; search_docs="$(get_num search_docs)"
  printf '%s\t%s\t%s\n' "$wall_ms" "$total" "$first" >>"$METRICS"

  bad_flags=0
  for flag in auth messaging room search forum docs projects settings notifications realtime; do
    grep -q "$flag=true" <<<"$flags" || { fail "iteration $iter: domain not ready: $flag ($flags)"; bad_flags=1; }
  done
  [[ "$rooms" -ge "$MIN_ROOMS" ]] || fail "iteration $iter: rooms=$rooms < $MIN_ROOMS"
  [[ "$msgs" -ge "$MIN_ROOM_MESSAGES" ]] || fail "iteration $iter: active room messages=$msgs < $MIN_ROOM_MESSAGES"
  [[ "$wss" -ge "$MIN_WORKSPACES" ]] || fail "iteration $iter: workspaces=$wss < $MIN_WORKSPACES"
  [[ "$projects" -ge "$MIN_PROJECTS" ]] || fail "iteration $iter: projects=$projects < $MIN_PROJECTS"
  [[ "$ptasks" -ge "$MIN_PROJECT_TASKS" ]] || fail "iteration $iter: project_tasks=$ptasks < $MIN_PROJECT_TASKS"
  [[ "$mytasks" -ge "$MIN_MY_TASKS" ]] || fail "iteration $iter: my_tasks=$mytasks < $MIN_MY_TASKS"
  [[ "$forum_posts" -ge "$MIN_FORUM_POSTS" ]] || fail "iteration $iter: forum_posts=$forum_posts < $MIN_FORUM_POSTS"
  [[ "$doc_chars" -ge 1 ]] || fail "iteration $iter: document not loaded (doc_chars=$doc_chars)"
  [[ "$search_docs" -ge "$MIN_SEARCH_DOCS" ]] || fail "iteration $iter: search_docs=$search_docs < $MIN_SEARCH_DOCS"
  grep -q 'realtime_status=Some(Connected)' <<<"$ready_line" || fail "iteration $iter: realtime not connected"
  grep -q 'subscribed=\[.*room:' <<<"$ready_line" || fail "iteration $iter: no room subscribed"

  # Per-domain timestamps from the trace.
  err="$TMP/iter$iter.err"
  [[ -f "$err" ]] || err="$TMP/rel$iter.err"
  for d in first_view auth messaging room search forum documents projects settings; do
    ts="$(grep -E "fastchat-boot: $d \\+[0-9.]+ms" "$err" | head -1 | sed -E 's/.*\+([0-9.]+)ms.*/\1/')"
    [[ -n "$ts" ]] && printf '%s\t%s\t%s\n' "$d" "$iter" "$ts" >>"$DOMAINS"
  done
  rt="$(grep -E 'fastchat-boot: realtime \+[0-9.]+ms' "$err" | sed -E 's/.*\+([0-9.]+)ms.*/\1/' | sort -n | tail -1)"
  [[ -n "$rt" ]] && printf 'realtime\t%s\t%s\n' "$iter" "$rt" >>"$DOMAINS"
  printf 'all_ready\t%s\t%s\n' "$iter" "$total" >>"$DOMAINS"
done <"$RESULTS"

# --- Stats (median / p95 / max). ---
stats() { # reads numbers on stdin, prints "median p95 max"
  sort -n | awk '
    { a[NR]=$1 }
    END {
      if (NR==0) { print "n/a n/a n/a"; exit }
      med=a[int((NR+1)/2)]
      if (NR%2==0) med=(a[NR/2]+a[NR/2+1])/2
      p95=a[int((NR*95+99)/100)]
      if (p95=="") p95=a[NR]
      printf "%.1f %.1f %.1f", med, p95, a[NR]
    }'
}

echo
printf '%-14s %10s %10s %10s\n' "scenario" "median_ms" "p95_ms" "max_ms"
print_summary() { # $1 label, $2 file of numbers -> sets S50 S95 SMAX
  read -r S50 S95 SMAX < <(stats <"$2")
  printf '%-14s %10s %10s %10s\n' "$1" "$S50" "$S95" "$SMAX"
}
cut -f1 "$METRICS" >"$TMP/wall.txt";     print_summary "wall_to_ready" "$TMP/wall.txt"; W50=$S50; W95=$S95; WMAX=$SMAX
cut -f2 "$METRICS" >"$TMP/total.txt";    print_summary "app_all_ready" "$TMP/total.txt"; T50=$S50; T95=$S95; TMAX=$SMAX
cut -f3 "$METRICS" >"$TMP/first.txt";    print_summary "first_view" "$TMP/first.txt"; F50=$S50; F95=$S95; FMAX=$SMAX

echo
echo "-- per-domain (app-clock ms from AppState::live; last stage seen) --"
printf '%-14s %10s %10s %10s\n' "domain" "median_ms" "p95_ms" "max_ms"
for d in first_view auth messaging settings search forum documents realtime room projects all_ready; do
  awk -F'\t' -v d="$d" '$1==d {print $3}' "$DOMAINS" >"$TMP/d.txt"
  [[ -s "$TMP/d.txt" ]] || continue
  read -r p50 p95 max < <(stats <"$TMP/d.txt")
  printf '%-14s %10s %10s %10s\n' "$d" "$p50" "$p95" "$max"
done

# --- Hard gates. ---
awk -v v="$WMAX" -v b="$BUDGET_MS" 'BEGIN{exit !(v>b)}' && fail "wall-to-ready max ${WMAX}ms > ${BUDGET_MS}ms"
awk -v v="$W95"  -v b="$BUDGET_MS" 'BEGIN{exit !(v>b)}' && fail "wall-to-ready p95 ${W95}ms > ${BUDGET_MS}ms"
awk -v v="$TMAX" -v b="$BUDGET_MS" 'BEGIN{exit !(v>b)}' && fail "app all-ready max ${TMAX}ms > ${BUDGET_MS}ms"
awk -v v="$T95"  -v b="$BUDGET_MS" 'BEGIN{exit !(v>b)}' && fail "app all-ready p95 ${T95}ms > ${BUDGET_MS}ms"
awk -v v="$FMAX" -v b="$FIRST_FRAME_BUDGET_MS" 'BEGIN{exit !(v>b)}' && fail "first_view max ${FMAX}ms > ${FIRST_FRAME_BUDGET_MS}ms"

if [[ "$FAIL" -ne 0 ]]; then
  echo
  echo "BOOT BENCH FAILED" >&2
  exit 1
fi
echo
echo "BOOT BENCH PASSED: all-ready median ${W50}ms / p95 ${W95}ms / max ${WMAX}ms (wall), first_view max ${FMAX}ms, budget ${BUDGET_MS}ms"
