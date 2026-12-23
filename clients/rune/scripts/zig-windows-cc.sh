#!/usr/bin/env bash
# C compiler driver for `x86_64-pc-windows-gnu` cross builds (cc-rs/ring).
# Strips cargo/cc-rs's Rust-triple `--target=...` flag and forwards to Zig cc.
set -euo pipefail
if [ -n "${ZIG:-}" ] && [ -x "$ZIG" ]; then ZIG_BIN="$ZIG"
elif command -v zig >/dev/null 2>&1; then ZIG_BIN="$(command -v zig)"
elif [ -x "$HOME/.local/bin/zig" ]; then ZIG_BIN="$HOME/.local/bin/zig"
else echo "zig-windows-cc: zig not found (set ZIG=/path/to/zig)" >&2; exit 1
fi
args=()
skip=0
for a in "$@"; do
  if [ "$skip" = 1 ]; then skip=0; continue; fi
  case "$a" in
    --target=*) continue ;;
    --target) skip=1; continue ;;
  esac
  args+=("$a")
done
exec "$ZIG_BIN" cc -target x86_64-windows-gnu "${args[@]}"
