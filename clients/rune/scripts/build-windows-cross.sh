#!/usr/bin/env bash
# Cross-build Windows release artifacts on Linux/macOS without MSVC/mingw-w64:
# - Rust target `x86_64-pc-windows-gnu` linked by Zig's bundled lld-link + CRT
#   (scripts/zig-windows-linker.sh + scripts/zig-windows-bin/*; see .cargo/config.toml)
# - `rune bundle` win-dir / win-zip / win-setup (pure Rust, cross-host)
# - optional NSIS offline installer (`scripts/installer-windows.nsi`, LZMA solid)
#   when `makensis` (and NSISDIR on Linux) is available.
#
# Usage:
#   RUNE_BIN=/path/to/rune bash scripts/build-windows-cross.sh [--no-default-features] [--no-nsis] [--dry-run]
# Env:
#   RUNE_BIN        pinned Rune CLI (default: rune on PATH)
#   OUT_DIR         bundle output dir (default: target/bundle)
#   FORMATS         rune bundle formats (default: win-dir,win-zip,win-setup)
#   ZIG             Zig executable (default: zig on PATH, then ~/.local/bin/zig)
#   MAKENSIS        makensis executable (default: makensis on PATH)
#   NSISDIR         NSIS data dir for non-standard makensis installs (e.g. extracted Debian package)
#   CARGO_FLAGS     extra cargo build flags (split on whitespace)
#
# Notes:
# - Cargo cannot set `crate-type` per target. The root lib is `cdylib` for
#   mobile, but Zig's lld-link auto-exports every symbol for cdylib and exceeds
#   the PE 65,535-export limit, so this script temporarily builds with
#   `crate-type = ["rlib"]` and restores Cargo.toml on exit. Windows CI (MSVC)
#   and mobile builds are unaffected.
# - Default release builds are lean (no Rune devtools/headless tooling); pass
#   `--features desktop-tools` to cargo for the smallest-with-headless build.
#   `--no-default-features` is accepted for compatibility (default is empty).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

TARGET="${TARGET:-x86_64-pc-windows-gnu}"
RUNE_BIN="${RUNE_BIN:-rune}"
OUT_DIR="${OUT_DIR:-target/bundle}"
FORMATS="${FORMATS:-win-dir,win-zip,win-setup}"
CARGO_FLAGS="${CARGO_FLAGS:-}"
FEATURE_ARGS=()
BUILD_NSIS=1
DRY_RUN=0

while [ "$#" -gt 0 ]; do
  case "$1" in
    --no-default-features|--features)
      FEATURE_ARGS+=("$1")
      if [ "$1" = "--features" ]; then
        shift
        [ "$#" -gt 0 ] || { echo "--features needs a value" >&2; exit 2; }
        FEATURE_ARGS+=("$1")
      fi
      ;;
    --no-nsis) BUILD_NSIS=0 ;;
    --dry-run) DRY_RUN=1 ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
  shift
done

if [ -z "${ZIG:-}" ]; then
  if command -v zig >/dev/null 2>&1; then ZIG="$(command -v zig)"
  elif [ -x "$HOME/.local/bin/zig" ]; then ZIG="$HOME/.local/bin/zig"
  else echo "error: zig not found (set ZIG=/path/to/zig)" >&2; exit 1
  fi
fi
export ZIG
if [ ! -x "$ZIG" ]; then echo "error: ZIG not executable: $ZIG" >&2; exit 1; fi

export PATH="$ROOT/scripts/zig-windows-bin:$PATH"
export CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER="$ROOT/scripts/zig-windows-linker.sh"

# Temporary rlib-only crate-type while Cargo.lock/package flags are resolved.
BACKUP="$(mktemp "${TMPDIR:-/tmp}/chat-rune-Cargo.toml.XXXXXX")"
cp Cargo.toml "$BACKUP"
restore_manifest() {
  if [ -f "$BACKUP" ]; then
    cp "$BACKUP" "$ROOT/Cargo.toml"
    rm -f "$BACKUP"
  fi
}
trap restore_manifest EXIT
sed -i 's/crate-type = \["cdylib", "staticlib", "rlib"\]/crate-type = ["rlib"]/' Cargo.toml
if ! grep -q 'crate-type = \["rlib"\]' Cargo.toml; then
  echo "error: could not patch crate-type for cross link" >&2
  exit 1
fi

echo "== cargo build -p chat-rune --release --target $TARGET ${FEATURE_ARGS[*]:-}"
# shellcheck disable=SC2086
cargo build -p chat-rune --bin chat-rune --release --target "$TARGET" ${FEATURE_ARGS[@]+"${FEATURE_ARGS[@]}"} $CARGO_FLAGS
restore_manifest
trap - EXIT

EXE="$ROOT/target/$TARGET/release/chat-rune.exe"
[ -f "$EXE" ] || { echo "error: missing $EXE" >&2; exit 1; }

if [ "$DRY_RUN" = 1 ]; then
  echo "dry-run: built $EXE"
  exit 0
fi

if ! command -v "$RUNE_BIN" >/dev/null 2>&1 && [ ! -x "$RUNE_BIN" ]; then
  echo "error: rune CLI not found: $RUNE_BIN (set RUNE_BIN=...)" >&2; exit 1
fi

"$RUNE_BIN" bundle --manifest-path Cargo.toml -p chat-rune --bin chat-rune \
  --target "$TARGET" --bin-path "$EXE" \
  --format "$FORMATS" --out-dir "$OUT_DIR"

if [ "$BUILD_NSIS" = 1 ]; then
  if [ -z "${MAKENSIS:-}" ] && command -v makensis >/dev/null 2>&1; then
    MAKENSIS="$(command -v makensis)"
  fi
  WIN_DIR="$ROOT/$OUT_DIR/chat-rune-windows-x86_64"
  NSIS_OUT="$ROOT/$OUT_DIR/chat-rune-windows-x86_64-nsis-setup.exe"
  if [ -n "${MAKENSIS:-}" ] && [ -x "$MAKENSIS" ] && [ -d "$WIN_DIR" ]; then
    echo "== makensis -> $NSIS_OUT"
    "$MAKENSIS" -V2 \
      "-DOUTFILE=$NSIS_OUT" \
      "-DAPPDIR=$WIN_DIR" \
      "-DICONPATH=$ROOT/assets/icons/fastchat.ico" \
      "$ROOT/scripts/installer-windows.nsi"
  else
    echo "note: makensis not found (or win-dir missing); skipping NSIS installer. Set MAKENSIS=/path/to/makensis (NSISDIR=... on Linux)." >&2
  fi
fi

echo "== artifacts"
for f in "$EXE" "$OUT_DIR"/chat-rune-windows-x86_64.zip "$OUT_DIR"/chat-rune-windows-x86_64-setup.exe "$OUT_DIR"/chat-rune-windows-x86_64-nsis-setup.exe; do
  [ -f "$f" ] || continue
  printf '%12s bytes  %s\n' "$(wc -c < "$f" | tr -d ' ')" "$f"
done
