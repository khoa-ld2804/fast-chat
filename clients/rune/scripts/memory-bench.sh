#!/usr/bin/env bash
# Hard regression gate for native Rune client memory.
#
# Every gated scenario samples the real process's `/proc/PID/smaps_rollup`
# (RSS and PSS) plus `/proc/PID/status:VmHWM`, records median / p95 / peak,
# and exits non-zero when peak RSS or PSS exceeds MEMORY_BENCH_BUDGET_BYTES
# (default 40,000,000 bytes = 40 MB decimal). The headless PNG snapshot probe
# is informational: its offscreen RGBA/PNG buffers are tooling transients,
# not shipped runtime memory, and are attributed separately.
#
# Scenarios:
#   demo-idle       FASTCHAT_DEMO=1 windowed, bound first frame + demo data
#   demo-all-states FASTCHAT_DEMO=1 FASTCHAT_BENCH_CYCLE=1: cycles every
#                   screen × 5 palettes × light/dark × 6 locales and all 15
#                   settings sections on the real CPU-painted window (150 s
#                   covers all 60 palette/mode/locale combinations; default
#                   soak 180 s). State cadence is 2.5 s so Rune's idle trim
#                   runs between navigations, like normal use; override with
#                   MEMORY_BENCH_CYCLE_MS for tighter stress.
#   live-idle       seeded signed-in live stack (Go core + Centrifugo), waits
#                   for boot READY then samples steady all-loaded GUI
#   headless-snap   (informational) English + Japanese 1024x640 scale-1 snap
#
# Usage:
#   scripts/memory-bench.sh
#   MEMORY_BENCH_ITERS=3 scripts/memory-bench.sh
#   MEMORY_BENCH_SOAK_SECS=300 scripts/memory-bench.sh
#   MEMORY_BENCH_SKIP_LIVE=1 scripts/memory-bench.sh
#   MEMORY_BENCH_REQUIRE_LIVE=1 scripts/memory-bench.sh  # fail instead of skip
#
# Requires a built release binary (`cargo build -p chat-rune --release`) and
# Linux /proc. Live needs the local stack (:58080/:58000/:58025) and the
# ignored boot fixture (seeded automatically, as in boot-bench.sh).
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BIN="${MEMORY_BENCH_BIN:-$ROOT/target/release/chat-rune}"
SNAP_BIN="${MEMORY_BENCH_SNAP_BIN:-$BIN}"
BUDGET_BYTES="${MEMORY_BENCH_BUDGET_BYTES:-40000000}"
ITERS="${MEMORY_BENCH_ITERS:-1}"
IDLE_SECS="${MEMORY_BENCH_IDLE_SECS:-6}"
CYCLE_MS="${MEMORY_BENCH_CYCLE_MS:-2500}"
SOAK_SECS="${MEMORY_BENCH_SOAK_SECS:-180}"
SNAP_DIR="${MEMORY_BENCH_TMP:-/tmp/opencode/memory-bench}"
SAMPLE_MS="${MEMORY_BENCH_SAMPLE_MS:-50}"
export CHAT_CORE_URL="${CHAT_CORE_URL:-http://127.0.0.1:58080}"
export CHAT_CENTRIFUGO_URL="${CHAT_CENTRIFUGO_URL:-ws://127.0.0.1:58000/connection/websocket}"
export XDG_DATA_HOME="${MEMORY_BENCH_XDG:-/tmp/opencode/boot-bench/xdg}"
export FASTCHAT_SECRET_FILE=1
export FASTCHAT_BOOT_TRACE=1
TMP="/tmp/opencode/memory-bench.$$"
RESULTS="$TMP/results.tsv"
FAIL=0
LIVE_OK=1
mkdir -p "$TMP" "$SNAP_DIR"
trap 'rm -rf "$TMP"' EXIT

if [[ ! -x "$BIN" ]]; then
  echo "missing release binary: $BIN (run: cargo build -p chat-rune --release)" >&2
  exit 2
fi
command -v awk >/dev/null && command -v sort >/dev/null || {
  echo "memory-bench needs awk and sort" >&2
  exit 2
}
[[ -r /proc/self/smaps_rollup ]] || {
  echo "memory-bench needs Linux /proc (smaps_rollup)" >&2
  exit 2
}

# stats <samples-file> <column>: prints "median p95 peak" in kB.
stats() {
  local file=$1 col=$2 vals
  vals="$(awk -v c="$col" 'NF == 2 { print $c }' "$file" | sort -n)"
  [[ -n "$vals" ]] || { echo "0 0 0"; return; }
  awk '{ a[NR] = $1 } END {
    med = a[int((NR + 1) / 2)]
    if (NR % 2 == 0) med = (a[NR / 2] + a[NR / 2 + 1]) / 2
    p95 = a[int(NR * 0.95 + 0.999999)]
    printf "%.0f %.0f %.0f\n", med, p95, a[NR]
  }' <<<"$vals"
}

# sample_until <pid> <out-file> <max-ms>: polls smaps_rollup every SAMPLE_MS.
sample_until() {
  local pid=$1 out=$2 max_ms=$3 start now r p
  start=$(date +%s%N)
  while [[ -r /proc/$pid/status ]]; do
    now=$(date +%s%N)
    if (( (now - start) / 1000000 >= max_ms )); then break; fi
    r=0 p=0
    while read -r key value _; do
      case "$key" in
        Rss:) r=$value ;;
        Pss:) p=$value ;;
      esac
    done <"/proc/$pid/smaps_rollup" 2>/dev/null || break
    [[ -n "$r" && -n "$p" ]] && echo "$r $p" >>"$out"
    sleep "0.$(printf '%03d' "$SAMPLE_MS")"
  done
}

# run_window <name> <warmup-ms> <sample-ms> [ENV=VAL ... --] [BIN ARGS ...]
# The caller sets RUN_BIN / RUN_ARGS / RUN_ENV globals.
run_window() {
  local name=$1 warmup_ms=$2 duration_ms=$3
  local samples="$TMP/$name.samples" log="$TMP/$name.log" pid hwm=""
  : >"$samples"
  env "${RUN_ENV[@]}" "$RUN_BIN" "${RUN_ARGS[@]}" >"$log" 2>&1 &
  pid=$!
  if (( warmup_ms > 0 )); then sleep "$((warmup_ms / 1000)).$(printf '%03d' $((warmup_ms % 1000)))"; fi
  if [[ -r /proc/$pid/status ]]; then
    hwm="$(awk '/^VmHWM:/{print $2}' /proc/$pid/status)"
    sample_until "$pid" "$samples" "$duration_ms"
    latest="$(awk '/^VmHWM:/{print $2}' /proc/$pid/status 2>/dev/null || true)"
    [[ -n "$latest" ]] && hwm="$latest"
  fi
  kill "$pid" 2>/dev/null
  wait "$pid" 2>/dev/null
  if [[ ! -s "$samples" ]]; then
    echo "$name: no memory samples (process exited early); log:" >&2
    tail -5 "$log" >&2
    FAIL=1
    return
  fi
  eval "$(stats "$samples" 1 | awk '{printf "rmed=%s r95=%s rmax=%s\n",$1,$2,$3}')"
  eval "$(stats "$samples" 2 | awk '{printf "pmed=%s p95=%s pmax=%s\n",$1,$2,$3}')"
  [[ -n "$hwm" && "$hwm" -gt "$rmax" ]] && rmax=$hwm
  local bytes=$((rmax * 1024))
  local pbytes=$((pmax * 1024))
  local verdict="OK"
  if [[ "$GATE" == 1 ]] && (( bytes > BUDGET_BYTES || pbytes > BUDGET_BYTES )); then
    verdict="OVER"
    FAIL=1
  fi
  printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' \
    "$name" "$rmed" "$r95" "$rmax" "$pmed" "$p95" "$pmax" "$bytes" "$pbytes" "$verdict" "$log" >>"$RESULTS"
  printf '%-18s rss med/p95/peak %7s %7s %7s kB | pss %7s %7s %7s kB | peak %.2f MB %s\n' \
    "$name" "$rmed" "$r95" "$rmax" "$pmed" "$p95" "$pmax" "$(awk -v b="$bytes" 'BEGIN{printf "%.2f", b/1e6}')" "$verdict"
}

# run_idle_rest <name> <warmup-ms> <rest-secs>: launches the real window, then
# records the all-loaded idle curve at 0/5/15/30/60/120 s and gates the steady
# rest sample (last 5 s): RSS/PSS under the hard budget, CPU ~0 (<=1 tick/5 s).
run_idle_rest() {
  local name=$1 warmup_ms=$2 rest_secs=$3
  local samples="$TMP/$name.samples" log="$TMP/$name.log" pid t0 now target wait_s
  local r p a h threads j0 j1 ticks
  : >"$samples"
  env "${RUN_ENV[@]}" "$RUN_BIN" "${RUN_ARGS[@]}" >"$log" 2>&1 &
  pid=$!
  sleep "$((warmup_ms / 1000)).$(printf '%03d' $((warmup_ms % 1000)))"
  t0=$(date +%s)
  for target in 0 5 15 30 60 120; do
    (( target > rest_secs )) && break
    now=$(( $(date +%s) - t0 )); wait_s=$(( target - now ))
    (( wait_s > 0 )) && sleep "$wait_s"
    if [[ ! -r /proc/$pid/smaps_rollup ]]; then break; fi
    r=$(awk '/^Rss:/{print $2}' /proc/$pid/smaps_rollup)
    p=$(awk '/^Pss:/{print $2}' /proc/$pid/smaps_rollup)
    a=$(awk '/^Anonymous:/{print $2}' /proc/$pid/smaps_rollup)
    h=$(awk '/^VmHWM:/{print $2}' /proc/$pid/status)
    threads=$(awk '/^Threads:/{print $2}' /proc/$pid/status)
    printf 'idle-curve %-12s t=%-3ds rss=%d kB pss=%d kB anon=%d kB hwm=%d kB threads=%s\n' \
      "$name" "$target" "$r" "$p" "$a" "$h" "$threads"
  done
  # Steady 5 s window at the end of rest: sample RSS/PSS and count CPU ticks.
  if [[ -r /proc/$pid/status ]]; then
    now=$(( $(date +%s) - t0 )); wait_s=$(( rest_secs - now ))
    (( wait_s > 0 )) && sleep "$wait_s"
    : >"$samples"
    j0=$(awk '{print $14 + $15}' /proc/$pid/stat)
    sample_until "$pid" "$samples" 5000
    j1=$(awk '{print $14 + $15}' /proc/$pid/stat 2>/dev/null || echo "$j0")
    ticks=$((j1 - j0))
  fi
  hwm="$(awk '/^VmHWM:/{print $2}' /proc/$pid/status 2>/dev/null || true)"
  kill "$pid" 2>/dev/null
  wait "$pid" 2>/dev/null
  if [[ ! -s "$samples" ]]; then
    echo "$name: no idle-rest samples; log:" >&2
    tail -5 "$log" >&2
    FAIL=1
    return
  fi
  eval "$(stats "$samples" 1 | awk '{printf "rmed=%s r95=%s rmax=%s\n",$1,$2,$3}')"
  eval "$(stats "$samples" 2 | awk '{printf "pmed=%s p95=%s pmax=%s\n",$1,$2,$3}')"
  [[ -n "$hwm" && "$hwm" -gt "$rmax" ]] && rmax=$hwm
  local bytes=$((rmax * 1024)) pbytes=$((pmax * 1024))
  local goal_bytes="${MEMORY_BENCH_IDLE_GOAL_BYTES:-25000000}"
  local verdict="OK"
  if (( bytes > BUDGET_BYTES || pbytes > BUDGET_BYTES || ticks > 1 )); then
    verdict="OVER"
    FAIL=1
  elif (( bytes > goal_bytes )); then
    verdict="FLOOR"
  fi
  printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' \
    "$name" "$rmed" "$r95" "$rmax" "$pmed" "$p95" "$pmax" "$bytes" "$pbytes" "$verdict" "$log" >>"$RESULTS"
  printf '%-18s rss med/p95/peak %7s %7s %7s kB | pss %7s %7s %7s kB | peak %.2f MB | %s (goal %.2f MB, cpu_ticks_5s=%s)\n' \
    "$name" "$rmed" "$r95" "$rmax" "$pmed" "$p95" "$pmax" \
    "$(awk -v b="$bytes" 'BEGIN{printf "%.2f", b/1e6}')" "$verdict" \
    "$(awk -v b="$goal_bytes" 'BEGIN{printf "%.2f", b/1e6}')" "$ticks"
}

results_rows=0
echo "memory-bench: bin=$BIN budget=$BUDGET_BYTES bytes ($(awk -v b="$BUDGET_BYTES" 'BEGIN{printf "%.1f",b/1e6}') MB) iters=$ITERS soak=${SOAK_SECS}s cadence=${CYCLE_MS}ms"
printf 'scenario\trss_med_kb\trss_p95_kb\trss_peak_kb\tpss_med_kb\tpss_p95_kb\tpss_peak_kb\tpeak_rss_bytes\tpeak_pss_bytes\tstatus\n'

# 1. Demo idle (real CPU-painted window, demo data bound).
for ((i = 1; i <= ITERS; i++)); do
  RUN_BIN="$BIN"; RUN_ARGS=(); RUN_ENV=("FASTCHAT_DEMO=1"); GATE=1
  run_window "demo-idle-$i" 1500 "$((IDLE_SECS * 1000))"
done

# 2. Demo all states (screens × 5 palettes × light/dark × 6 locales + settings
#    sections + soak). Rest 30 s first: steady idle peak must stay under the
#    hard budget, CPU must be quiescent, and the <=25 MB idle goal is reported.
IDLE_REST_SECS="${MEMORY_BENCH_IDLE_REST_SECS:-30}"
for ((i = 1; i <= ITERS; i++)); do
  RUN_BIN="$BIN"; RUN_ARGS=(); RUN_ENV=("FASTCHAT_DEMO=1")
  run_idle_rest "demo-idle-rest-$i" 1500 "$IDLE_REST_SECS"
done

# 3. Demo all states (screens × 5 palettes × light/dark × 6 locales + settings
#    sections + soak). 60 palette/mode/locale combos × cadence; never below 155 s.
cycle_secs=$(( (60 * CYCLE_MS + 999) / 1000 + 5 ))
[[ "$SOAK_SECS" -gt "$cycle_secs" ]] && cycle_secs="$SOAK_SECS"
for ((i = 1; i <= ITERS; i++)); do
  RUN_BIN="$BIN"; RUN_ARGS=()
  RUN_ENV=("FASTCHAT_DEMO=1" "FASTCHAT_BENCH_CYCLE=1" "FASTCHAT_BENCH_CYCLE_MS=$CYCLE_MS")
  GATE=1
  run_window "demo-all-$i" 0 "$((cycle_secs * 1000))"
done

# 3. Live signed-in all-loaded GUI (seed once if needed, like boot-bench.sh).
if [[ "${MEMORY_BENCH_SKIP_LIVE:-0}" != "0" ]]; then
  LIVE_OK=0
  echo "live-idle          SKIPPED (MEMORY_BENCH_SKIP_LIVE=1)"
elif ! command -v timeout >/dev/null || ! command -v cargo >/dev/null; then
  LIVE_OK=0
  if [[ "${MEMORY_BENCH_REQUIRE_LIVE:-0}" != "0" ]]; then FAIL=1; fi
  echo "live-idle          SKIPPED (timeout/cargo unavailable)"
else
  if [[ ! -f "$XDG_DATA_HOME/fastchat-rune/secrets/session.v1.secret" ]]; then
    echo "== seeding live memory fixture (session + domains) =="
    (cd "$ROOT" && timeout 600 cargo test -p chat-rune --test boot_fixture --offline -- --ignored --nocapture) \
      >"$TMP/seed.log" 2>&1 || {
      LIVE_OK=0
      if [[ "${MEMORY_BENCH_REQUIRE_LIVE:-0}" != "0" ]]; then FAIL=1; fi
      echo "live-idle          SKIPPED (fixture seed failed; $TMP/seed.log)" >&2
      tail -5 "$TMP/seed.log" >&2
    }
  fi
  if [[ "$LIVE_OK" == 1 ]]; then
    for ((i = 1; i <= ITERS; i++)); do
      RUN_BIN="$BIN"; RUN_ARGS=(); RUN_ENV=("FASTCHAT_DEMO=0" "FASTCHAT_BOOT_TRACE=1"); GATE=1
      run_window "live-idle-$i" 2500 "$((IDLE_SECS * 1000))"
      log="$TMP/live-idle-$i.log"
      if ! grep -q 'fastchat-boot: READY' "$log"; then
        LIVE_OK=0
        if [[ "${MEMORY_BENCH_REQUIRE_LIVE:-0}" != "0" ]]; then FAIL=1; fi
        echo "live-idle-$i       WARN: boot READY missing (live stack down?); not a memory gate pass" >&2
      fi
    done
  fi
fi

# 4. Informational headless snapshot probe (Rune tooling build only).
if [[ -x "$SNAP_BIN" ]] && timeout 10 "$SNAP_BIN" --list-scenes 2>/dev/null | grep -q '^notebook-light$'; then
  cat >"$TMP/lang-ja.json" <<'JSON'
[{"t": 0.1, "type": "tap", "key": "rail-settings"},
 {"t": 0.25, "type": "tap", "key": "settings-nav-language"},
 {"t": 0.4, "type": "tap", "key": "settings-language-ja"}]
JSON
  for lang in en ja; do
    args=(--snap "$SNAP_DIR/snap-$lang.png" --size 1024x640 --scale 1 --scene settings)
    [[ "$lang" == ja ]] && args+=(--script "$TMP/lang-ja.json")
    if [[ -x /usr/bin/time ]]; then
      maxrss="$(/usr/bin/time -f '%M' timeout 30 env FASTCHAT_DEMO=1 "$SNAP_BIN" "${args[@]}" 2>&1 >/dev/null | tail -1)"
      if [[ "$maxrss" =~ ^[0-9]+$ ]]; then
        printf 'headless-snap-%-2s maxrss=%s kB (%.2f MB) transient offscreen RGBA/PNG buffers, informational\n' \
          "$lang" "$maxrss" "$(awk -v k="$maxrss" 'BEGIN{printf "%.2f", k*1024/1e6}')"
      fi
    fi
  done
  rm -f "$SNAP_DIR/snap-en.png" "$SNAP_DIR/snap-ja.png"
else
  echo "headless-snap      SKIPPED (no tooling build; build with --features desktop-tools)"
fi

echo
if (( FAIL != 0 )); then
  echo "MEMORY BENCH FAILED: peak RSS or PSS exceeded $BUDGET_BYTES bytes" >&2
  awk -F'\t' 'NR>1 && ($9 == "OVER" || $10 == "OVER") {printf "  OVER %s peak_rss=%s bytes peak_pss=%s bytes\n", $1, $8, $9}' "$RESULTS" >&2
  exit 1
fi
echo "MEMORY BENCH PASSED: every gated scenario stayed at or below $BUDGET_BYTES bytes RSS and PSS"
