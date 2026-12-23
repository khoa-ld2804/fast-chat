#!/usr/bin/env bash
# Build and package the native client on Linux.
# Release/package builds are lean (default features: no Rune devtools/headless
# tooling): rounded paint, shadows, gradients, icons, text, a11y and desktop
# windowing stay enabled; release `--snap`/`--list-scenes` are not compiled.
# For headless snapshots use `cargo run -p chat-rune --features desktop-tools -- --snap ...`.
# Usage: scripts/build-linux.sh [--dry-run] [--no-snap] [--format <list>] [--allow-missing-rune] [extra rune bundle args...]
# Env:
#   RUNE_BIN       rune CLI executable (default: `rune` on PATH)
#   FORMATS        bundle formats (default: linux-dir,tar-gz,deb); Linux tar-gz/deb
#                  outputs are post-processed into xz artifacts <=10,000,000 bytes:
#                  chat-rune-linux-<arch>.tar.xz and a repacked .deb with
#                  control.tar.xz + data.tar.xz. linux-dir is required with them.
#   OUT_DIR        bundle output dir (default: target/bundle)
#   CATEGORY       desktop category (default: Network;Chat;)
#   MAX_BYTES      artifact byte limit (default: 10000000)
#   XZ_PRESET      xz LZMA2 preset (default: 9e; x86 filter also enabled)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

RUNE_BIN="${RUNE_BIN:-rune}"
FORMATS="${FORMATS:-linux-dir,tar-gz,deb}"
OUT_DIR="${OUT_DIR:-target/bundle}"
CATEGORY="${CATEGORY:-Network;Chat;}"
DRY_RUN=0
NO_SNAP=0
ALLOW_MISSING_RUNE=0
EXTRA_ARGS=()

while [ "$#" -gt 0 ]; do
  case "$1" in
    --dry-run) DRY_RUN=1 ;;
    --no-snap) NO_SNAP=1 ;;
    --format)
      shift
      [ "$#" -gt 0 ] || { echo "--format requires a value" >&2; exit 2; }
      FORMATS="$1"
      ;;
    --format=*) FORMATS="${1#--format=}" ;;
    --allow-missing-rune) ALLOW_MISSING_RUNE=1 ;;
    -h|--help)
      sed -n '2,14p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *) EXTRA_ARGS+=("$1") ;;
  esac
  shift
done

if [ -z "$FORMATS" ]; then
  echo "build-linux: --format must not be empty." >&2
  exit 2
fi

needs_xz=0
case ",$FORMATS," in
  *,tar-gz,*|*,deb,*) needs_xz=1 ;;
esac
if [ "$needs_xz" -eq 1 ]; then
  case ",$FORMATS," in
    *,linux-dir,*) ;;
    *)
      echo "build-linux: tar-gz/deb post-processing needs linux-dir in --format (e.g. linux-dir,tar-gz,deb)." >&2
      exit 2
      ;;
  esac
fi

if [ "$DRY_RUN" -eq 0 ]; then
  echo "== cargo build chat-rune (release, lean default features) =="
  cargo build -p chat-rune --release

  if [ "$NO_SNAP" -eq 0 ]; then
    # Release packaging must stay lean (no desktop-tools); headless snapshots
    # are a dev/CI step (`cargo run -p chat-rune --features desktop-tools -- --snap ...`).
    echo "build-linux: release packaging is lean; skipping release --snap (use --features desktop-tools for headless smoke)."
  fi
fi

if ! command -v "$RUNE_BIN" >/dev/null 2>&1; then
  echo "build-linux: '$RUNE_BIN' CLI not found." >&2
  echo "Install from git: cargo install --git https://github.com/anomalyco/rune --rev 1b5291f3165a121b4a034940a6adf8142fccbda8 rune-cli" >&2
  if [ "$ALLOW_MISSING_RUNE" -eq 1 ]; then
    echo "build-linux: --allow-missing-rune set; skipping rune bundle." >&2
    exit 0
  fi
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
if [ "$DRY_RUN" -eq 1 ]; then
  BUNDLE_ARGS+=(--dry-run)
fi
echo "== rune ${BUNDLE_ARGS[*]} =="
"$RUNE_BIN" "${BUNDLE_ARGS[@]}" "${EXTRA_ARGS[@]}"

# Rune's Linux bundler does not install AppStream metainfo; stage it in the FHS
# linux-dir output, then repack Rune's tar.gz/deb into xz-compressed artifacts
# under the decimal size budget (see scripts/package-linux-xz.sh).
if [ "$DRY_RUN" -eq 0 ]; then
  case ",$FORMATS," in
    *,linux-dir,*)
      arch="$(uname -m)"
      linux_dir="$OUT_DIR/chat-rune-linux-$arch"
      if [ -d "$linux_dir" ]; then
        mkdir -p "$linux_dir/usr/share/metainfo"
        install -Dm644 desktop/linux/dev.fastchat.rune.metainfo.xml \
          "$linux_dir/usr/share/metainfo/dev.fastchat.rune.metainfo.xml"
        echo "Staged AppStream metainfo in $linux_dir/usr/share/metainfo/"
      fi
      if [ "$needs_xz" -eq 1 ]; then
        PACK_ARGS=(--out-dir "$OUT_DIR" --arch "$arch")
        if [ -n "${MAX_BYTES:-}" ]; then
          PACK_ARGS+=(--max-bytes "$MAX_BYTES")
        fi
        if [ -n "${XZ_PRESET:-}" ]; then
          PACK_ARGS+=(--xz-preset "$XZ_PRESET")
        fi
        case ",$FORMATS," in
          *,deb,*) PACK_ARGS+=(--require-deb) ;;
          *) PACK_ARGS+=(--skip-deb) ;;
        esac
        bash scripts/package-linux-xz.sh "${PACK_ARGS[@]}"
      fi
      ;;
  esac
fi
