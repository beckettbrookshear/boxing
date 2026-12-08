#!/usr/bin/env bash
# Make a folder that's just the Block Brawlers app: the game, its little
# server, a launcher you can double-click, and an installer for the app menu.
# No code, tools or dev pages. Copy it anywhere (or to another computer).
#
#   linux/make-folder.sh                    makes ~/Block Brawlers
#   linux/make-folder.sh /some/other/place  makes it there instead
#
# Run it again after changing the game to update the folder (your saved games
# are stored elsewhere, so they're safe).
set -euo pipefail

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="${1:-$HOME/Block Brawlers}"

rm -rf "$OUT/game"
mkdir -p "$OUT/game"
cp -r "$SRC/public" "$SRC/server.py" "$SRC/play.py" "$OUT/game/"
rm -rf "$OUT/game/public/dev"
find "$OUT/game" -name '__pycache__' -prune -exec rm -rf {} +
cp "$SRC/public/icons/icon-512.png" "$OUT/icon.png"

# Start the game from wherever this folder is
cat > "$OUT/block-brawlers" <<'EOF'
#!/bin/sh
# Start Block Brawlers (in its own window)
exec python3 "$(dirname "$(readlink -f "$0")")/game/play.py" "$@"
EOF
chmod +x "$OUT/block-brawlers"

# Double-click to play (it finds the folder from its own location, %k)
cat > "$OUT/Play Block Brawlers.desktop" <<'EOF'
[Desktop Entry]
Type=Application
Name=Play Block Brawlers
Comment=Start the game
Exec=sh -c "exec \\"\\$(dirname \\"\\$1\\")/block-brawlers\\"" sh %k
Icon=block-brawlers
Terminal=false
Categories=Game;
StartupWMClass=BlockBrawlers
EOF
chmod +x "$OUT/Play Block Brawlers.desktop"
gio set "$OUT/Play Block Brawlers.desktop" metadata::trusted true 2>/dev/null || true

# Put it in the app menu (pointing at this folder), or take it out again
cat > "$OUT/install.sh" <<'EOF'
#!/bin/sh
# Add Block Brawlers to your app menu (for this folder, where it is now).
#   ./install.sh           add it
#   ./install.sh --remove  take it out (your saved games are kept)
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
DATA="${XDG_DATA_HOME:-$HOME/.local/share}"
BIN="$HOME/.local/bin/block-brawlers"
DESKTOP="$DATA/applications/block-brawlers.desktop"
ICON="$DATA/icons/hicolor/512x512/apps/block-brawlers.png"
if [ "$1" = "--remove" ]; then
  rm -f "$BIN" "$DESKTOP" "$ICON"
  echo "Block Brawlers removed from the app menu."
  exit 0
fi
mkdir -p "$(dirname "$BIN")" "$(dirname "$DESKTOP")" "$(dirname "$ICON")"
printf '#!/bin/sh\nexec "%s/block-brawlers" "$@"\n' "$HERE" > "$BIN"
chmod +x "$BIN"
cp "$HERE/icon.png" "$ICON"
cat > "$DESKTOP" <<END
[Desktop Entry]
Type=Application
Name=Block Brawlers
GenericName=Arcade Game
Comment=Boxing, airplane dogfights, dungeons and the Mega Mix world, built for Xbox controllers
Exec=$BIN
Icon=block-brawlers
Terminal=false
Categories=Game;ActionGame;
StartupWMClass=BlockBrawlers
END
update-desktop-database "$DATA/applications" >/dev/null 2>&1 || true
gtk-update-icon-cache -q -t "$DATA/icons/hicolor" >/dev/null 2>&1 || true
echo "Block Brawlers is in your app menu (and the command: block-brawlers)."
EOF
chmod +x "$OUT/install.sh"

cat > "$OUT/README.txt" <<'EOF'
BLOCK BRAWLERS

To play: double-click "Play Block Brawlers"
  (the first time, your computer may ask you to "Allow Launching": say yes),
  or run ./block-brawlers in a terminal.

To add it to your app menu: run ./install.sh   (./install.sh --remove takes it out)

You need Python 3 and Google Chrome (or Chromium, Edge or Brave).
Your saved games are kept in ~/.local/share/block-brawl-boxing/saves,
so updating or moving this folder never loses them.
EOF
echo "Made $OUT"
