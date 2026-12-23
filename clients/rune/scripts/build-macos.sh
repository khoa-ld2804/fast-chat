#!/usr/bin/env bash
# Build and package the native client on macOS (requires Xcode CLT; signing and
# notarization need a Developer ID certificate / notary credentials).
# Uses Rune's lean default features (no devtools/headless tooling); run
# `cargo run -p chat-rune --features desktop-tools -- --snap ...` for snapshots.
# Usage: scripts/build-macos.sh [--sign] [--notarize] [--dry-run] [extra rune bundle args...]
# Env:
#   RUNE_BIN              rune CLI executable (default: `rune` on PATH)
#   FORMATS               bundle formats (default: app,app-zip,dmg)
#   OUT_DIR               bundle output dir (default: target/bundle)
#   CATEGORY              LSApplicationCategoryType (default: public.app-category.social-networking)
#   APPLE_SIGN_IDENTITY / RUNE_BUNDLE_SIGN_IDENTITY
#   APPLE_NOTARY_PROFILE, or all three of APPLE_NOTARY_KEY + APPLE_NOTARY_KEY_ID + APPLE_NOTARY_ISSUER_ID
#   IOS_APP_BUNDLE_ID     macOS bundle id override (default: dev.fastchat.rune)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

RUNE_BIN="${RUNE_BIN:-rune}"
FORMATS="${FORMATS:-app,app-zip,dmg}"
OUT_DIR="${OUT_DIR:-target/bundle}"
CATEGORY="${CATEGORY:-public.app-category.social-networking}"
SIGN=0
NOTARIZE=0
DRY_RUN=0
EXTRA_ARGS=()

while [ "$#" -gt 0 ]; do
  case "$1" in
    --sign) SIGN=1 ;;
    --notarize) NOTARIZE=1; SIGN=1 ;;
    --dry-run) DRY_RUN=1 ;;
    -h|--help)
      sed -n '2,11p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *) EXTRA_ARGS+=("$1") ;;
  esac
  shift
done

if [ "$(uname -s)" != "Darwin" ] && [ "$DRY_RUN" -eq 0 ]; then
  echo "build-macos: macOS host required (Xcode CLT, AppKit/Metal, codesign)." >&2
  exit 1
fi

if ! command -v "$RUNE_BIN" >/dev/null 2>&1; then
  echo "build-macos: '$RUNE_BIN' CLI not found." >&2
  echo "Install from git: cargo install --git https://github.com/anomalyco/rune --rev 1b5291f3165a121b4a034940a6adf8142fccbda8 rune-cli" >&2
  exit 1
fi

BUNDLE_ARGS=(
  bundle
  --manifest-path Cargo.toml
  -p chat-rune
  --bin chat-rune
  --format "$FORMATS"
  --out-dir "$OUT_DIR"
  --category "$CATEGORY"
)
if [ -f "$ROOT/assets/icons/fastchat.icns" ]; then
  BUNDLE_ARGS+=(--icon "$ROOT/assets/icons/fastchat.icns")
fi
if [ "$SIGN" -eq 1 ]; then
  SIGN_IDENTITY="${APPLE_SIGN_IDENTITY:-${RUNE_BUNDLE_SIGN_IDENTITY:-}}"
  if [ -z "$SIGN_IDENTITY" ]; then
    echo "build-macos: --sign needs APPLE_SIGN_IDENTITY or RUNE_BUNDLE_SIGN_IDENTITY." >&2
    exit 1
  fi
  BUNDLE_ARGS+=(--sign-identity "$SIGN_IDENTITY")
  if [ -f "$ROOT/desktop/macos/FastChat.entitlements" ]; then
    BUNDLE_ARGS+=(--entitlements "$ROOT/desktop/macos/FastChat.entitlements")
  fi
fi
if [ "$NOTARIZE" -eq 1 ]; then
  if [ -z "${APPLE_NOTARY_PROFILE:-}" ]; then
    if [ -z "${APPLE_NOTARY_KEY:-}" ] || [ -z "${APPLE_NOTARY_KEY_ID:-}" ] || [ -z "${APPLE_NOTARY_ISSUER_ID:-}" ]; then
      echo "build-macos: --notarize needs APPLE_NOTARY_PROFILE or all three of APPLE_NOTARY_KEY, APPLE_NOTARY_KEY_ID, APPLE_NOTARY_ISSUER_ID." >&2
      exit 1
    fi
  fi
  BUNDLE_ARGS+=(--notarize)
fi
if [ "$DRY_RUN" -eq 1 ]; then
  BUNDLE_ARGS+=(--dry-run)
fi

echo "== rune ${BUNDLE_ARGS[*]} =="
"$RUNE_BIN" "${BUNDLE_ARGS[@]}" "${EXTRA_ARGS[@]}"

if [ "$DRY_RUN" -eq 0 ] && [ "$SIGN" -eq 0 ]; then
  echo "Note: unsigned bundle built. For distribution pass --sign (and --notarize)."
fi
