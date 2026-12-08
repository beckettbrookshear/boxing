#!/usr/bin/env bash
# Build a .deb package of Block Brawlers (for Ubuntu, Debian, Mint, Pop!_OS...)
# that anyone can install with:  sudo apt install ./dist/block-brawlers_*.deb
# It installs the game to /opt/block-brawlers, a `block-brawlers` command, an
# app menu entry and icons.
set -euo pipefail

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION="1.0.$(git -C "$SRC" rev-list --count HEAD 2>/dev/null || echo 0)"
OUT="$SRC/dist"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
PKG="$STAGE/block-brawlers"

mkdir -p "$PKG/DEBIAN" "$PKG/opt/block-brawlers" "$PKG/usr/bin" "$PKG/usr/share/applications" \
  "$PKG/usr/share/icons/hicolor/192x192/apps" "$PKG/usr/share/icons/hicolor/512x512/apps" "$PKG/usr/share/icons/hicolor/scalable/apps"

cp -r "$SRC/public" "$SRC/server.py" "$SRC/play.py" "$PKG/opt/block-brawlers/"
rm -rf "$PKG/opt/block-brawlers/public/dev"
find "$PKG/opt/block-brawlers" -name '__pycache__' -prune -exec rm -rf {} +

cat > "$PKG/usr/bin/block-brawlers" <<'EOF'
#!/bin/sh
exec python3 /opt/block-brawlers/play.py "$@"
EOF
chmod 755 "$PKG/usr/bin/block-brawlers"

cp "$SRC/linux/block-brawlers.desktop" "$PKG/usr/share/applications/"
cp "$SRC/public/icons/icon-192.png" "$PKG/usr/share/icons/hicolor/192x192/apps/block-brawlers.png"
cp "$SRC/public/icons/icon-512.png" "$PKG/usr/share/icons/hicolor/512x512/apps/block-brawlers.png"
cp "$SRC/public/icons/icon.svg" "$PKG/usr/share/icons/hicolor/scalable/apps/block-brawlers.svg"

SIZE="$(du -sk "$PKG" | cut -f1)"
cat > "$PKG/DEBIAN/control" <<EOF
Package: block-brawlers
Version: $VERSION
Section: games
Priority: optional
Architecture: all
Depends: python3
Recommends: google-chrome-stable | chromium | chromium-browser | microsoft-edge-stable | brave-browser | firefox
Installed-Size: $SIZE
Maintainer: Block Brawlers <noreply@localhost>
Description: Blocky 3D arcade games built for Xbox controllers
 Boxing, airplane dogfights, a dungeon crawl and the Mega Mix open world,
 for 1 or 2 players. Runs in its own window using a Chrome-based browser.
EOF
find "$PKG" -type d -exec chmod 755 {} +
find "$PKG" -type f -exec chmod 644 {} +
chmod 755 "$PKG/usr/bin/block-brawlers"

mkdir -p "$OUT"
dpkg-deb --root-owner-group --build "$PKG" "$OUT/block-brawlers_${VERSION}_all.deb" >/dev/null
echo "Built $OUT/block-brawlers_${VERSION}_all.deb"
echo "Install it with:  sudo apt install $OUT/block-brawlers_${VERSION}_all.deb"
