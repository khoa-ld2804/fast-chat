#!/usr/bin/env bash
# Install FigCraft 0.21.0 CLI + desktop binaries and repo fonts into a local tools dir.
# No sudo, nothing installed system-wide. The 123/177 MB binaries are NOT committed.
#
# Usage:
#   scripts/setup_figcraft.sh [DEST]
# Defaults to $FIGCRAFT_TOOLS, else /tmp/opencode/figcraft/bin.
# Writes $DEST/env.sh — `source` it before running figcraft-cli / build_all.sh.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"   # design/figcraft
REPO="$(cd "$HERE/../.." && pwd)"                         # repo root
DEST="${1:-${FIGCRAFT_TOOLS:-/tmp/opencode/figcraft/bin}}"

VERSION="0.21.0"
TAG="v$VERSION"
ASSET="figcraft-${VERSION}-linux-x86_64.tar.gz"
URL="https://github.com/storytold/figcraft/releases/download/${TAG}/${ASSET}"
# From release v0.21.0 SHA256SUMS.txt (release signed; see .asc next to it)
SHA256="89efe1ee3cfdd1db99afe319428045041509a1dec1e64addcdd3e06662e567b7"

mkdir -p "$DEST"
if [ ! -x "$DEST/extracted/bin/figcraft-cli" ] || [ ! -x "$DEST/extracted/bin/figcraft" ]; then
  echo "Downloading $URL"
  curl -fsSL --retry 3 -o "$DEST/$ASSET" "$URL"
  echo "$SHA256  $DEST/$ASSET" | sha256sum -c -
  tar -xzf "$DEST/$ASSET" -C "$DEST"
  rm -rf "$DEST/extracted"
  mv "$DEST/figcraft-${VERSION}-linux-x86_64" "$DEST/extracted"
  rm -f "$DEST/$ASSET"
fi
ln -sf "$DEST/extracted/bin/figcraft-cli" "$DEST/figcraft-cli"
ln -sf "$DEST/extracted/bin/figcraft" "$DEST/figcraft"

# Fonts: FigCraft headless needs TTF/OTF via fontconfig. The web ships woff2; the
# repo also carries TTFs for the Rune/native client. Symlink them into a private
# XDG_DATA_HOME so no system fonts or sudo are touched.
mkdir -p "$DEST/xdg/fonts"
for f in "$REPO"/clients/rune/assets/fonts/*.ttf; do
  [ -e "$f" ] && ln -sf "$f" "$DEST/xdg/fonts/$(basename "$f")"
done
if command -v fc-cache >/dev/null 2>&1; then
  XDG_DATA_HOME="$DEST/xdg" fc-cache -f "$DEST/xdg/fonts" >/dev/null 2>&1 || true
fi

cat > "$DEST/env.sh" <<EOF
export PATH="$DEST:\$PATH"
export XDG_DATA_HOME="$DEST/xdg"
EOF

echo "FigCraft $VERSION installed in $DEST"
echo "  source $DEST/env.sh"
"$DEST/figcraft-cli" --version
XDG_DATA_HOME="$DEST/xdg" "$DEST/figcraft-cli" --help >/dev/null
echo "Fonts linked from $REPO/clients/rune/assets/fonts/*.ttf ($(ls "$DEST/xdg/fonts" | wc -l) files)"
