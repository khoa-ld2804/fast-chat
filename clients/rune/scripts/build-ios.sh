#!/usr/bin/env bash
# Build and bundle the native iOS app with Rune's `scripts/ios-app` (macOS + Xcode only).
# Requires Xcode + iOS SDK and Rust targets
# (`rustup target add aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios`).
# Usage: scripts/build-ios.sh [--target sim|device|sim-x86_64] [--debug|--release] [--sign "<identity>"] [--no-sign] [--ipa] [--push-entitlements] [extra ios-app args...]
# Env:
#   RUNE_DIR               Rune checkout pinned to 1b5291f3165a121b4a034940a6adf8142fccbda8
#   RUNE_IOS_APP_SCRIPT    override path to scripts/ios-app
#   IOS_APP_OUT            output directory passed to `--out` (default: target/ios-app)
#   IOS_BUNDLE_ID          bundle id override (default: dev.fastchat.rune); rewrites
#                          CFBundleIdentifier + CFBundleURLName in a staged Info.plist copy
#   IOS_ENTITLEMENTS       explicit entitlements plist to forward to `--entitlements`
#   IOS_PUSH_ENTITLEMENTS=1  attach mobile/ios/FastChat.entitlements (APNs push; not wired yet)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

TARGET="sim"
PROFILE_FLAGS=(--debug)
SIGN_ARGS=()
NO_SIGN=0
SIGN_REQUESTED=0
ENTITLEMENTS="${IOS_ENTITLEMENTS:-}"
EXTRA_ARGS=()

while [ "$#" -gt 0 ]; do
  case "$1" in
    --target)
      shift
      [ "$#" -gt 0 ] || { echo "--target requires sim|device|sim-x86_64" >&2; exit 2; }
      TARGET="$1"
      ;;
    --debug) PROFILE_FLAGS=(--debug) ;;
    --release) PROFILE_FLAGS=(--release) ;;
    --sign)
      shift
      [ "$#" -gt 0 ] || { echo "--sign requires an identity" >&2; exit 2; }
      SIGN_REQUESTED=1
      SIGN_ARGS=(--sign "$1")
      ;;
    --no-sign) NO_SIGN=1; SIGN_ARGS=(--no-sign) ;;
    --ipa) SIGN_ARGS+=(--ipa) ;;
    --entitlements)
      shift
      [ "$#" -gt 0 ] || { echo "--entitlements requires a path" >&2; exit 2; }
      ENTITLEMENTS="$1"
      ;;
    --push-entitlements)
      echo "build-ios: warning: APNs push is not wired; attaching mobile/ios/FastChat.entitlements requires a push-enabled App ID/profile." >&2
      ENTITLEMENTS="$ROOT/mobile/ios/FastChat.entitlements"
      ;;
    -h|--help)
      sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *) EXTRA_ARGS+=("$1") ;;
  esac
  shift
done

case "$TARGET" in
  sim|device|sim-x86_64) ;;
  *) echo "build-ios: invalid --target '$TARGET' (expected sim|device|sim-x86_64)." >&2; exit 2 ;;
esac

if [ "${IOS_PUSH_ENTITLEMENTS:-0}" = "1" ]; then
  echo "build-ios: warning: IOS_PUSH_ENTITLEMENTS=1 attaches APNs entitlements (push is not wired)." >&2
  ENTITLEMENTS="$ROOT/mobile/ios/FastChat.entitlements"
fi

if [ "$NO_SIGN" -eq 1 ] && [ "$SIGN_REQUESTED" -eq 1 ]; then
  echo "build-ios: --sign and --no-sign are mutually exclusive." >&2
  exit 2
fi

if [ "$(uname -s)" != "Darwin" ]; then
  echo "build-ios: macOS + Xcode required (xcodebuild, codesign, xcrun)." >&2
  exit 1
fi

if [ -n "${RUNE_IOS_APP_SCRIPT:-}" ]; then
  IOS_APP="$RUNE_IOS_APP_SCRIPT"
elif [ -n "${RUNE_DIR:-}" ]; then
  IOS_APP="$RUNE_DIR/scripts/ios-app"
else
  echo "build-ios: set RUNE_DIR to a Rune checkout or RUNE_IOS_APP_SCRIPT to scripts/ios-app." >&2
  exit 1
fi

if [ ! -f "$IOS_APP" ]; then
  echo "build-ios: ios-app script not found at $IOS_APP" >&2
  echo "Clone and check out Rune at 1b5291f3165a121b4a034940a6adf8142fccbda8." >&2
  exit 1
fi

# Rune's ios-app copies a custom --info-plist verbatim (it ignores --bundle-id
# for custom plists), so stage a copy with the requested bundle id and preserve
# every other key (URL scheme, scene manifest, icon declarations, etc.).
BUNDLE_ID="${IOS_BUNDLE_ID:-dev.fastchat.rune}"
INFO_PLIST="$ROOT/mobile/ios/Info.plist"
if [ ! -f "$INFO_PLIST" ]; then
  echo "build-ios: Info.plist not found at $INFO_PLIST" >&2
  exit 1
fi
if ! command -v plutil >/dev/null 2>&1; then
  echo "build-ios: plutil not found (required to stage Info.plist for the bundle id)." >&2
  exit 1
fi
TMP_INFO_PLIST="$(mktemp "${TMPDIR:-/tmp}/fastchat-ios-info.XXXXXX.plist")"
cleanup() {
  if [ -n "${TMP_INFO_PLIST:-}" ]; then
    rm -f "$TMP_INFO_PLIST"
  fi
}
trap cleanup EXIT
cp "$INFO_PLIST" "$TMP_INFO_PLIST"
plutil -replace CFBundleIdentifier -string "$BUNDLE_ID" "$TMP_INFO_PLIST"
plutil -replace CFBundleURLTypes.0.CFBundleURLName -string "$BUNDLE_ID" "$TMP_INFO_PLIST"
INFO_PLIST="$TMP_INFO_PLIST"

ICON="$ROOT/mobile/ios/Assets.xcassets"
ARGS=(
  --manifest-path "$ROOT/Cargo.toml"
  -p chat-rune
  --bin chat-rune
  --name FastChat
  --display-name "Fast Chat"
  --bundle-id "$BUNDLE_ID"
  --version 0.0.1
  --build-number 1
  --deployment-target 15.0
  --info-plist "$INFO_PLIST"
  --no-default-features
  --features mobile-render
  --target "$TARGET"
  "${PROFILE_FLAGS[@]}"
)
if [ -d "$ICON" ] || [ -f "$ICON" ]; then
  ARGS+=(--icon "$ICON")
fi
IOS_APP_OUT="${IOS_APP_OUT:-target/ios-app}"
if [ -n "$IOS_APP_OUT" ]; then
  ARGS+=(--out "$IOS_APP_OUT")
fi
if [ -n "$ENTITLEMENTS" ]; then
  ARGS+=(--entitlements "$ENTITLEMENTS")
fi

echo "== bash $IOS_APP ${ARGS[*]} ${SIGN_ARGS[*]} ${EXTRA_ARGS[*]} =="
bash "$IOS_APP" "${ARGS[@]}" "${SIGN_ARGS[@]}" "${EXTRA_ARGS[@]}"
