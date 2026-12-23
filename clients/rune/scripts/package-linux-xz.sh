#!/usr/bin/env bash
# Package Rune's Linux staging tree + deb into small, standard xz artifacts.
# Usage: scripts/package-linux-xz.sh [--out-dir DIR] [--arch ARCH] [--version VER]
#         [--max-bytes N] [--xz-preset 9e] [--source-date-epoch EPOCH]
#         [--skip-deb] [--require-deb]
# Inputs:
#   OUT_DIR/chat-rune-linux-<arch>/            staging tree from `rune bundle`
#   OUT_DIR/chat-rune_<version>_<debarch>.deb  Rune deb (control metadata source)
# Outputs (replacing the .deb and legacy .tar.gz):
#   OUT_DIR/chat-rune-linux-<arch>.tar.xz
#   OUT_DIR/chat-rune_<version>_<debarch>.deb  ar: debian-binary,
#                                              control.tar.xz, data.tar.xz
# Requires: bash, tar, xz, ar, python3 (verification + bundle.json update).
# SOURCE_DATE_EPOCH defaults to 0; mtimes and archive ownership are normalized
# to root:root so outputs are reproducible for a fixed xz version.
set -euo pipefail
export LC_ALL=C TZ=UTC

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

OUT_DIR="target/bundle"
ARCH="$(uname -m)"
VERSION=""
MAX_BYTES="${MAX_BYTES:-10000000}"
XZ_PRESET="${XZ_PRESET:-9e}"
SOURCE_DATE_EPOCH="${SOURCE_DATE_EPOCH:-0}"
DO_DEB=1
DEB_REQUIRED=0

usage() {
  sed -n '2,14p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

die() {
  echo "package-linux-xz: $*" >&2
  exit 1
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --out-dir) OUT_DIR="${2:?--out-dir needs a value}"; shift 2 ;;
    --arch) ARCH="${2:?--arch needs a value}"; shift 2 ;;
    --version) VERSION="${2:?--version needs a value}"; shift 2 ;;
    --max-bytes) MAX_BYTES="${2:?--max-bytes needs a value}"; shift 2 ;;
    --xz-preset) XZ_PRESET="${2:?--xz-preset needs a value}"; shift 2 ;;
    --source-date-epoch) SOURCE_DATE_EPOCH="${2:?--source-date-epoch needs a value}"; shift 2 ;;
    --skip-deb) DO_DEB=0; DEB_REQUIRED=0; shift ;;
    --require-deb) DO_DEB=1; DEB_REQUIRED=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) die "unknown argument: $1 (try --help)" ;;
  esac
done

for tool in tar xz ar python3; do
  command -v "$tool" >/dev/null 2>&1 || die "missing required tool: $tool"
done

case "$ARCH" in
  amd64) ARCH=x86_64 ;;
  arm64) ARCH=aarch64 ;;
esac
case "$ARCH" in
  x86_64) DEB_ARCH=amd64 ;;
  aarch64) DEB_ARCH=arm64 ;;
  *) DEB_ARCH="$ARCH" ;;
esac

if [ -z "$VERSION" ]; then
  VERSION="$(awk '
    /^\[workspace.package\]/ { in_pkg=1; next }
    /^\[/ { in_pkg=0 }
    in_pkg && $1 == "version" { gsub(/"/, "", $3); print $3; exit }
  ' Cargo.toml)"
fi
[ -n "$VERSION" ] || die "could not determine version (pass --version)"
case "$VERSION" in
  *[!0-9A-Za-z.+~-]*) die "invalid version: $VERSION" ;;
esac
case "$MAX_BYTES" in
  ''|*[!0-9]*) die "invalid --max-bytes: $MAX_BYTES" ;;
esac
case "$SOURCE_DATE_EPOCH" in
  ''|*[!0-9]*) die "invalid --source-date-epoch: $SOURCE_DATE_EPOCH" ;;
esac

mkdir -p "$OUT_DIR"
OUT_DIR="$(cd "$OUT_DIR" && pwd)"
STAGING="$OUT_DIR/chat-rune-linux-$ARCH"
[ -d "$STAGING" ] || die "missing staging dir $STAGING (run rune bundle --format linux-dir first)"
[ -f desktop/linux/dev.fastchat.rune.metainfo.xml ] || die "missing AppStream metainfo source"

# Rune's linux-dir omits AppStream metadata; stage it into the tree so both
# the tar.xz and the deb data archive ship /usr/share/metainfo.
install -Dm644 desktop/linux/dev.fastchat.rune.metainfo.xml \
  "$STAGING/usr/share/metainfo/dev.fastchat.rune.metainfo.xml"

for rel in \
  usr/bin/chat-rune \
  usr/share/applications/dev.fastchat.rune.desktop \
  usr/share/icons/hicolor/256x256/apps/dev.fastchat.rune.png \
  usr/share/chat-rune/licenses/LICENSE \
  usr/share/chat-rune/licenses/NOTICE \
  usr/share/metainfo/dev.fastchat.rune.metainfo.xml; do
  [ -f "$STAGING/$rel" ] || die "staging tree missing $rel"
done
[ -x "$STAGING/usr/bin/chat-rune" ] || die "staging binary is not executable: $STAGING/usr/bin/chat-rune"

WORK="$(mktemp -d "$OUT_DIR/.package-linux-xz.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT

TAR_OPTS=(
  --sort=name --format=gnu --mtime="@$SOURCE_DATE_EPOCH"
  --owner=0 --group=0 --numeric-owner
)
XZ_COMMON=(--check=crc64 --threads=1)
# x86 BCJ filter improves compression of the x86_64 executable. xz -9e needs
# ~674 MiB RAM; the resulting artifacts stay under the 10,000,000 byte budget.
if [ "$ARCH" = x86_64 ]; then
  XZ_DATA_FILTERS=(--x86 "--lzma2=preset=$XZ_PRESET")
else
  XZ_DATA_FILTERS=("--lzma2=preset=$XZ_PRESET")
fi

TARXZ_NAME="chat-rune-linux-$ARCH.tar.xz"
TARXZ_PATH="$OUT_DIR/$TARXZ_NAME"
TARXZ_TMP="$WORK/$TARXZ_NAME"
tar -C "$OUT_DIR" "${TAR_OPTS[@]}" -cf - "chat-rune-linux-$ARCH" \
  | xz "${XZ_COMMON[@]}" "${XZ_DATA_FILTERS[@]}" -c > "$TARXZ_TMP"
tarxz_bytes="$(stat -c %s "$TARXZ_TMP")"
[ "$tarxz_bytes" -le "$MAX_BYTES" ] || die "$TARXZ_NAME is $tarxz_bytes bytes (limit $MAX_BYTES)"
mv -f "$TARXZ_TMP" "$TARXZ_PATH"
rm -f "$OUT_DIR/chat-rune-linux-$ARCH.tar.gz"

DEB_PATH="$OUT_DIR/chat-rune_${VERSION}_${DEB_ARCH}.deb"
if [ "$DO_DEB" -eq 1 ]; then
  if [ ! -f "$DEB_PATH" ]; then
    [ "$DEB_REQUIRED" -eq 1 ] && die "missing Rune deb $DEB_PATH (include deb in rune bundle --format)"
    echo "package-linux-xz: no deb at $DEB_PATH; skipping deb repack" >&2
    DO_DEB=0
  fi
fi

if [ "$DO_DEB" -eq 1 ]; then
  mkdir -p "$WORK/deb" "$WORK/control" "$WORK/ar"
  (cd "$WORK/deb" && ar x "$DEB_PATH")
  [ -f "$WORK/deb/debian-binary" ] || die "existing deb lacks debian-binary"
  shopt -s nullglob
  control_archives=("$WORK/deb"/control.tar.*)
  shopt -u nullglob
  [ "${#control_archives[@]}" -eq 1 ] || die "existing deb must have exactly one control.tar.* member"
  tar -xf "${control_archives[0]}" -C "$WORK/control"
  [ -f "$WORK/control/control" ] || die "existing deb control archive lacks control"
  chmod 0644 "$WORK/control/control"
  for script in postinst postrm prerm preinst; do
    if [ -f "$WORK/control/$script" ]; then
      chmod 0755 "$WORK/control/$script"
    fi
  done

  tar -C "$WORK/control" "${TAR_OPTS[@]}" -cf - . \
    | xz "${XZ_COMMON[@]}" "--lzma2=preset=$XZ_PRESET" -c > "$WORK/control.tar.xz"
  tar -C "$STAGING" "${TAR_OPTS[@]}" -cf - . \
    | xz "${XZ_COMMON[@]}" "${XZ_DATA_FILTERS[@]}" -c > "$WORK/data.tar.xz"

  cp "$WORK/deb/debian-binary" "$WORK/ar/debian-binary"
  cp "$WORK/control.tar.xz" "$WORK/ar/control.tar.xz"
  cp "$WORK/data.tar.xz" "$WORK/ar/data.tar.xz"
  (cd "$WORK/ar" && ar rcD chat-rune.deb debian-binary control.tar.xz data.tar.xz)
  deb_bytes="$(stat -c %s "$WORK/ar/chat-rune.deb")"
  [ "$deb_bytes" -le "$MAX_BYTES" ] || die "$(basename "$DEB_PATH") is $deb_bytes bytes (limit $MAX_BYTES)"
  mv -f "$WORK/ar/chat-rune.deb" "$DEB_PATH"
fi

VERIFY_ARGS=(--out-dir "$OUT_DIR" --arch "$ARCH" --version "$VERSION" --max-bytes "$MAX_BYTES")
if [ "$DO_DEB" -eq 1 ]; then
  VERIFY_ARGS+=(--deb)
fi
python3 scripts/verify-linux-packages.py "${VERIFY_ARGS[@]}"

if [ -f "$OUT_DIR/chat-rune.bundle.json" ]; then
  python3 scripts/update-bundle-json.py --out-dir "$OUT_DIR" --arch "$ARCH" --version "$VERSION"
fi

echo "Linux artifacts (limit $MAX_BYTES bytes):"
sha256sum "$TARXZ_PATH"
if [ "$DO_DEB" -eq 1 ]; then
  sha256sum "$DEB_PATH"
fi
