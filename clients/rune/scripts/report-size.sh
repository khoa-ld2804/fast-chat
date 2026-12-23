#!/usr/bin/env bash
# Report exact artifact sizes in decimal bytes and MiB, optionally enforcing a budget.
# Usage: scripts/report-size.sh [--max-bytes N] <label> <path>...
# Paths may be files or directories; a directory's size is the sum of its regular files.
# Exit status is non-zero only when --max-bytes is exceeded or a path is missing.
set -euo pipefail

MAX_BYTES=""
if [ "${1:-}" = "--max-bytes" ]; then
  [ "$#" -ge 2 ] || { echo "report-size: --max-bytes needs a value" >&2; exit 2; }
  MAX_BYTES="$2"
  shift 2
fi
if [ "$#" -lt 2 ]; then
  echo "usage: scripts/report-size.sh [--max-bytes N] <label> <path>..." >&2
  exit 2
fi
LABEL="$1"
shift

size_of() {
  local path="$1"
  if [ -f "$path" ]; then
    stat -c '%s' "$path" 2>/dev/null || stat -f '%z' "$path"
  elif [ -d "$path" ]; then
    local total=0 bytes
    while IFS= read -r -d '' file; do
      bytes="$(stat -c '%s' "$file" 2>/dev/null || stat -f '%z' "$file")"
      total=$((total + bytes))
    done < <(find "$path" -type f -print0)
    printf '%s\n' "$total"
  else
    echo "report-size: missing path: $path" >&2
    return 1
  fi
}

TOTAL=0
for path in "$@"; do
  bytes="$(size_of "$path")"
  TOTAL=$((TOTAL + bytes))
  printf '%s: %s bytes (%.2f MiB) [%s]\n' "$LABEL" "$bytes" \
    "$(awk -v b="$bytes" 'BEGIN { printf "%.2f", b / 1048576 }')" "$path"
done

if [ -n "$MAX_BYTES" ]; then
  if [ "$TOTAL" -gt "$MAX_BYTES" ]; then
    echo "report-size: $LABEL is $TOTAL bytes (limit $MAX_BYTES)" >&2
    exit 1
  fi
  echo "report-size: $LABEL is $TOTAL bytes (limit $MAX_BYTES) OK"
fi
