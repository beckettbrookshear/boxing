#!/usr/bin/env python3
"""Tiny static server for Block Brawlers (Python standard library only).

    python3 server.py              # serves on port 8080, all network interfaces
    PORT=3000 python3 server.py

Open the printed LAN address in the Microsoft Edge browser on your Xbox (same Wi-Fi).
"""
import http.server
import json
import os
import re
import socket
import socketserver
from functools import partial

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "public")
PORT = int(os.environ.get("PORT", "8080"))
HOST = os.environ.get("HOST", "0.0.0.0")
# Saved games live in files here (kept when the app is reinstalled or removed).
# GET /api/save/<slot> reads one (null if there isn't one), POST writes it.
SAVE_DIR = os.environ.get("BLOCK_BRAWLERS_SAVES") or os.path.join(
    os.environ.get("XDG_DATA_HOME", os.path.expanduser("~/.local/share")), "block-brawl-boxing", "saves")
SAVE_PATH = re.compile(r"^/(?:[\w.-]+/)*api/save/([a-z0-9-]{1,32})$")
SAVE_MAX = 512 * 1024


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".mjs": "text/javascript",
        ".webmanifest": "application/manifest+json",
        ".json": "application/json",
        ".svg": "image/svg+xml",
        ".wasm": "application/wasm",
        ".glb": "model/gltf-binary",
        ".gltf": "model/gltf+json",
    }

    def end_headers(self):
        # Always revalidate so updates show up immediately on the console.
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def do_GET(self):
        if self.path == "/healthz":
            body = b"ok"
            self.send_response(200)
            self.send_header("Content-Type", "text/plain")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        m = SAVE_PATH.match(self.path)
        if m:
            try:
                with open(os.path.join(SAVE_DIR, m.group(1) + ".json"), "rb") as f:
                    body = f.read()
            except FileNotFoundError:
                body = b"null"
            self.send_json(200, body)
            return
        super().do_GET()

    def do_POST(self):
        m = SAVE_PATH.match(self.path)
        length = int(self.headers.get("Content-Length") or 0)
        if not m or length <= 0 or length > SAVE_MAX:
            self.send_json(400, b'{"ok":false}')
            return
        body = self.rfile.read(length)
        try:
            json.loads(body)
        except ValueError:
            self.send_json(400, b'{"ok":false}')
            return
        os.makedirs(SAVE_DIR, exist_ok=True)
        path = os.path.join(SAVE_DIR, m.group(1) + ".json")
        with open(path + ".tmp", "wb") as f:   # write, then swap in: a crash never leaves half a save
            f.write(body)
        os.replace(path + ".tmp", path)
        self.send_json(200, b'{"ok":true}')

    def send_json(self, code, body):
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, fmt, *args):
        if os.environ.get("QUIET") != "1":
            super().log_message(fmt, *args)


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True
    request_queue_size = 64   # the game loads lots of files at once; the default (5) drops some


def lan_ip():
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("10.255.255.255", 1))
            return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"


if __name__ == "__main__":
    with Server((HOST, PORT), partial(Handler, directory=ROOT)) as httpd:
        print("Block Brawlers is running!")
        print(f"  This computer:     http://localhost:{PORT}")
        print(f"  Xbox / other devices on your network: http://{lan_ip()}:{PORT}")
        print("Press Ctrl+C to stop.")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nStopped.")
