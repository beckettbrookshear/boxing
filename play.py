#!/usr/bin/env python3
"""Play Block Brawlers in its own app window.

    python3 play.py

Starts the game server privately on this computer, opens the game in a
Chrome "app" window (no tabs or address bar), and shuts the server down
when you close the window. In VS Code, just press F5.

To play on an Xbox or another device instead, use `python3 server.py`.
"""
import os
import shutil
import socket
import subprocess
import threading
import time
from functools import partial

import server  # the game's own server (server.py in this folder)

# A separate browser profile so the game gets its own window/process,
# keeps its saved settings, and doesn't touch your normal Chrome.
PROFILE = os.path.join(
    os.environ.get("XDG_DATA_HOME", os.path.expanduser("~/.local/share")),
    "block-brawl-boxing", "browser-profile",  # old name kept so saved fighters carry over
)
BROWSERS = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser",
            "microsoft-edge", "brave-browser"]


def free_port(preferred=8765):
    for port in (preferred, 0):
        with socket.socket() as s:
            try:
                s.bind(("127.0.0.1", port))
                return s.getsockname()[1]
            except OSError:
                continue
    raise RuntimeError("No free port found")


def start_server(port):
    os.environ.setdefault("QUIET", "1")
    httpd = server.Server(("127.0.0.1", port), partial(server.Handler, directory=server.ROOT))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def open_window(url):
    for name in BROWSERS:
        exe = shutil.which(name)
        if exe:
            os.makedirs(PROFILE, exist_ok=True)
            # On Wayland, Chrome names its window so the app menu entry can't
            # match it (the dock shows a plain gear). Run it through X11 when
            # that's there: the window is then "BlockBrawlers", like the
            # menu entry's StartupWMClass, so the dock shows the game's icon.
            x11 = ["--ozone-platform=x11"] if os.environ.get("WAYLAND_DISPLAY") and os.environ.get("DISPLAY") else []
            return subprocess.Popen([
                exe,
                *x11,
                f"--app={url}",
                f"--user-data-dir={PROFILE}",
                "--window-size=1280,760",
                "--start-maximized",
                "--no-first-run",
                "--no-default-browser-check",
                "--autoplay-policy=no-user-gesture-required",
                "--class=BlockBrawlers",
            ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    firefox = shutil.which("firefox")
    if firefox:
        print("Chrome not found, opening in Firefox instead (it will be a normal browser tab).")
        return subprocess.Popen([firefox, "--new-window", url],
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    print(f"No browser found. Open this address yourself: {url}")
    return None


def main():
    port = free_port()
    httpd = start_server(port)
    url = f"http://localhost:{port}/"
    print(f"Block Brawlers is running at {url}")
    window = open_window(url)
    try:
        if window is not None and window.args[0] != shutil.which("firefox"):
            print("Close the game window to quit.")
            window.wait()
        else:
            print("Press Ctrl+C (or the red Stop button in VS Code) to quit.")
            while True:
                time.sleep(1)
    except KeyboardInterrupt:
        if window is not None and window.poll() is None:
            window.terminate()
    finally:
        httpd.shutdown()
        print("Game closed.")


if __name__ == "__main__":
    main()
