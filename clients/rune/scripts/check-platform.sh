#!/usr/bin/env bash
# Verify the platform crate and native app on the host (Linux/macOS/Windows bash).
# Usage: scripts/check-platform.sh [extra cargo args...]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

CARGO="${CARGO:-cargo}"

echo "== chat-platform tests (default features) =="
"$CARGO" test -p chat-platform "$@"

echo "== chat-platform stub path (--no-default-features) =="
"$CARGO" check -p chat-platform --no-default-features

echo "== chat-rune app check (lean default) =="
"$CARGO" check -p chat-rune

echo "== chat-rune app check (desktop-tools) =="
"$CARGO" check -p chat-rune --features desktop-tools

if command -v rustup >/dev/null 2>&1 &&
   rustup target list --installed 2>/dev/null | grep -qx 'aarch64-linux-android'; then
  echo "== chat-platform Android Rust check =="
  "$CARGO" check -p chat-platform --target aarch64-linux-android --no-default-features
else
  echo "== skipping Android target check (aarch64-linux-android not installed; run: rustup target add aarch64-linux-android) =="
fi
