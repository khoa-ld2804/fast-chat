#!/usr/bin/env bash
# Build the Android APK with Rune's `rune android build` (no Gradle).
# Requires Android SDK 35 / NDK 27 + JDK 17 on PATH, kotlinc (Kotlin 2.x,
# Rune passes `-jvm-target 11`), Rust Android targets
# (`rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android`),
# plus a `rune` CLI built from the pinned Rune rev.
# Usage: scripts/build-android.sh [--abi <abi>] [--release] [--compact] [extra rune android build args...]
# Env:
#   RUNE_BIN     rune CLI executable (default: `rune` on PATH)
#   ABI          target ABI: x86_64 (default), arm64-v8a, armeabi-v7a
#   OUT_DIR      APK output dir (--out-dir); default is Rune's target dir
#   RELEASE=1    build release profile
#   Release signing (Rune env names): RUNE_ANDROID_KEYSTORE,
#   RUNE_ANDROID_STORE_PASS, RUNE_ANDROID_KEY_ALIAS, RUNE_ANDROID_KEY_PASS.
#   Without RUNE_ANDROID_KEYSTORE, --release falls back to Rune's generated debug keystore.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

RUNE_BIN="${RUNE_BIN:-rune}"
ABI="${ABI:-x86_64}"
ARGS=()
EXTRA_ARGS=()

while [ "$#" -gt 0 ]; do
  case "$1" in
    --abi)
      shift
      [ "$#" -gt 0 ] || { echo "--abi requires a value" >&2; exit 2; }
      ABI="$1"
      ;;
    --release)
      ARGS+=(--release)
      ;;
    --compact)
      ARGS+=(--compact)
      ;;
    -h|--help)
      sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *) EXTRA_ARGS+=("$1") ;;
  esac
  shift
done

if [ -n "${RELEASE:-}" ] && [ "${RELEASE}" != "0" ]; then
  case " ${ARGS[*]} " in
    *" --release "*) ;;
    *) ARGS+=(--release) ;;
  esac
fi

if ! command -v "$RUNE_BIN" >/dev/null 2>&1; then
  echo "build-android: '$RUNE_BIN' CLI not found." >&2
  echo "Install from git: cargo install --git https://github.com/anomalyco/rune --rev 1b5291f3165a121b4a034940a6adf8142fccbda8 rune-cli" >&2
  exit 1
fi

if [ -z "${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}" ]; then
  echo "build-android: set ANDROID_HOME or ANDROID_SDK_ROOT (Android SDK 35, NDK, JDK 17, kotlinc 2.x)." >&2
  exit 1
fi

if ! command -v kotlinc >/dev/null 2>&1; then
  echo "build-android: kotlinc not found (Rune requires Kotlin 2.x for -jvm-target 11)." >&2
  exit 1
fi

case " ${ARGS[*]} " in
  *" --release "*)
    if [ -z "${RUNE_ANDROID_KEYSTORE:-}" ]; then
      echo "build-android: warning: RUNE_ANDROID_KEYSTORE not set; release APK will be signed with Rune's generated debug keystore." >&2
    fi
    ;;
esac

if [ -n "${OUT_DIR:-}" ]; then
  ARGS+=(--out-dir "$OUT_DIR")
fi

# Rune resolves `[package.metadata.rune.android]` manifest, res
# (mobile/android/res adaptive launcher icon) and lib_name from Cargo.toml;
# package `chat-rune` builds `libchat_rune.so`.
echo "== rune android build --manifest-path Cargo.toml -p chat-rune --abi $ABI =="
"$RUNE_BIN" android build \
  --manifest-path Cargo.toml \
  -p chat-rune \
  --no-default-features \
  --features mobile-render \
  --abi "$ABI" \
  "${ARGS[@]}" \
  "${EXTRA_ARGS[@]}"
