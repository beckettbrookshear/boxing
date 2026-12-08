#!/usr/bin/env bash
# Install Block Universe as a Linux app for you (no sudo needed): it shows up
# in your app menu with its icon, and runs in its own window (see play.py).
#
#   linux/install.sh           copy the game into ~/.local/share/block-brawlers
#   linux/install.sh --link    run straight from this folder instead, so your
#                              changes show up without installing again
#   linux/install.sh --remove  uninstall
set -euo pipefail

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DATA="${XDG_DATA_HOME:-$HOME/.local/share}"
APP_DIR="$DATA/block-brawlers"
BIN="$HOME/.local/bin/block-brawlers"
DESKTOP="$DATA/applications/block-brawlers.desktop"
ICONS="$DATA/icons/hicolor"

refresh() {
  update-desktop-database "$DATA/applications" >/dev/null 2>&1 || true
  gtk-update-icon-cache -q -t "$ICONS" >/dev/null 2>&1 || true
}

if [[ "${1:-}" == "--remove" ]]; then
  rm -rf "$APP_DIR"
  rm -f "$BIN" "$DESKTOP" "$ICONS/192x192/apps/block-brawlers.png" "$ICONS/512x512/apps/block-brawlers.png" "$ICONS/scalable/apps/block-brawlers.svg"
  refresh
  echo "Block Universe removed. (Your saved fighters and settings are kept in ~/.local/share/block-brawl-boxing.)"
  exit 0
fi

command -v python3 >/dev/null || { echo "Block Universe needs Python 3. Install it first (sudo apt install python3)." >&2; exit 1; }

if [[ "${1:-}" == "--link" ]]; then
  GAME="$SRC"
  rm -rf "$APP_DIR"
else
  GAME="$APP_DIR"
  rm -rf "$APP_DIR"
  mkdir -p "$APP_DIR"
  cp -r "$SRC/public" "$SRC/server.py" "$SRC/play.py" "$APP_DIR/"
  rm -rf "$APP_DIR/public/dev"
fi

mkdir -p "$(dirname "$BIN")" "$(dirname "$DESKTOP")" "$ICONS/192x192/apps" "$ICONS/512x512/apps" "$ICONS/scalable/apps"
cat > "$BIN" <<EOF
#!/bin/sh
exec python3 "$GAME/play.py" "\$@"
EOF
chmod +x "$BIN"

cp "$SRC/public/icons/icon-192.png" "$ICONS/192x192/apps/block-brawlers.png"
cp "$SRC/public/icons/icon-512.png" "$ICONS/512x512/apps/block-brawlers.png"
cp "$SRC/public/icons/icon.svg" "$ICONS/scalable/apps/block-brawlers.svg"
sed "s|^Exec=.*|Exec=$BIN|" "$SRC/linux/block-brawlers.desktop" > "$DESKTOP"
refresh

echo "Block Universe is installed. Find it in your app menu, or run: block-brawlers"
[[ "${1:-}" == "--link" ]] && echo "(Linked to $SRC: it always runs the latest code in that folder.)"
exit 0
