#!/usr/bin/env python3
"""Tiny static server for Game Galaxy (Python standard library only).

    python3 server.py              # serves on port 8080, all network interfaces
    PORT=3000 python3 server.py

Open the printed LAN address in the Microsoft Edge browser on your Xbox (same Wi-Fi).
"""
import base64
import collections
import hashlib
import hmac
import http.server
import json
import os
import random
import re
import socket
import socketserver
import struct
import sys
import threading
import time
from functools import partial
from http.cookies import SimpleCookie
from urllib.parse import parse_qs, urlsplit

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "public")
PORT = int(os.environ.get("PORT", "8080"))
HOST = os.environ.get("HOST", "0.0.0.0")
# Saved games live in files here (kept when the app is reinstalled or removed).
# GET /api/save/<slot> reads one (null if there isn't one), POST writes it.
if sys.platform == "darwin":
    DEFAULT_DATA_DIR = os.path.join(os.path.expanduser("~"), "Library", "Application Support", "Block Brawlers")
else:
    DEFAULT_DATA_DIR = os.path.join(
        os.environ.get("XDG_DATA_HOME", os.path.expanduser("~/.local/share")), "block-brawl-boxing")
SAVE_DIR = os.environ.get("BLOCK_BRAWLERS_SAVES") or os.path.join(DEFAULT_DATA_DIR, "saves")
ACCESS_KEY = os.environ.get("BLOCK_BRAWLERS_ACCESS_KEY", "")
AUTH_FAILURES = {}
AUTH_LOCK = threading.Lock()
SAVE_PATH = re.compile(r"^/(?:[\w.-]+/)*api/save/([a-z0-9-]{1,32})$")
SAVE_MAX = 512 * 1024


# ------------------------------------------------------------------ online play
# Mega Mix online (public/js/net.js): one computer hosts the game and its
# friends join over a private network (Tailscale). Everyone opens a WebSocket
# to /net. The host's messages are "<to>|<text>" (to = a friend's number, or *
# for everyone); a friend's messages reach the host as "<their number>|<text>".
# The server only passes them along: the host's game is the real one.
WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
WS_MAX = 8 * 1024 * 1024
NET_LOCK = threading.Lock()
NET = {"host": None, "clients": {}, "next": 1}
# For testing: pretend the players are far apart. NET_LAG_MS=40 holds every
# message back 40 ms (so 80 ms there and back, like across the country), and
# NET_JITTER_MS adds up to that much more at random.
NET_LAG = float(os.environ.get("NET_LAG_MS", "0")) / 1000
NET_JITTER = float(os.environ.get("NET_JITTER_MS", "0")) / 1000


class WsConn:
    """One WebSocket: reads on the request's thread, writes from its own."""

    def __init__(self, sock, rfile):
        self.sock, self.rfile = sock, rfile
        self.queue = collections.deque()
        self.ready = threading.Condition()
        self.open = True
        threading.Thread(target=self.writer, daemon=True).start()

    def send(self, text, opcode=1):
        if not self.open:
            return
        data = text.encode() if isinstance(text, str) else text
        with self.ready:
            # A slow connection falls behind: drop the oldest (snapshots go stale anyway)
            while len(self.queue) > 48:
                self.queue.popleft()
            due = time.monotonic() + NET_LAG + random.random() * NET_JITTER if NET_LAG or NET_JITTER else 0
            if self.queue and due < self.queue[-1][0]:
                due = self.queue[-1][0]   # (messages never overtake each other)
            self.queue.append((due, opcode, data))
            self.ready.notify()

    def writer(self):
        while True:
            with self.ready:
                while self.open and not self.queue:
                    self.ready.wait(5)
                if not self.open and not self.queue:
                    return
                due, opcode, data = self.queue.popleft()
            wait = due - time.monotonic()
            if wait > 0:
                time.sleep(wait)
            n = len(data)
            head = bytes([0x80 | opcode])
            if n < 126:
                head += bytes([n])
            elif n < 65536:
                head += bytes([126]) + struct.pack("!H", n)
            else:
                head += bytes([127]) + struct.pack("!Q", n)
            try:
                self.sock.sendall(head + data)
            except OSError:
                self.close()
                return
            if opcode == 8:
                self.close()
                return

    def read_exact(self, n):
        data = self.rfile.read(n)
        if not data or len(data) < n:
            raise ConnectionError("closed")
        return data

    def recv(self):
        """The next text message, or None when the connection closes."""
        parts = []
        while True:
            b1, b2 = self.read_exact(2)
            opcode, masked, n = b1 & 0x0F, b2 & 0x80, b2 & 0x7F
            if n == 126:
                n = struct.unpack("!H", self.read_exact(2))[0]
            elif n == 127:
                n = struct.unpack("!Q", self.read_exact(8))[0]
            if n > WS_MAX:
                return None
            mask = self.read_exact(4) if masked else b"\0\0\0\0"
            data = self.read_exact(n)
            if masked and n:
                # Unmask all at once (a byte at a time is slow for big snapshots)
                key = int.from_bytes((mask * (n // 4 + 1))[:n], "big")
                data = (int.from_bytes(data, "big") ^ key).to_bytes(n, "big")
            if opcode == 8:
                return None
            if opcode == 9:
                self.send(data, 10)
                continue
            if opcode == 10:
                continue
            parts.append(data)
            if sum(len(p) for p in parts) > WS_MAX:
                return None
            if b1 & 0x80:
                return b"".join(parts).decode("utf-8", "replace")

    def close(self):
        with self.ready:
            self.open = False
            self.ready.notify()
        try:
            self.sock.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass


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
        path = urlsplit(self.path).path
        if path == "/healthz":
            body = b"ok"
            self.send_response(200)
            self.send_header("Content-Type", "text/plain")
            if ACCESS_KEY:
                self.send_header("X-Block-Brawlers-Auth", "required")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if not self.authorize():
            return
        if path.endswith("/api/netinfo"):
            # How friends reach this computer (shown to the host: net.js)
            info = {"lan": lan_ip(), "tailscale": tailscale_ip(), "port": PORT, "key": ACCESS_KEY}
            self.send_json(200, json.dumps(info).encode())
            return
        if path == "/net" and self.headers.get("Upgrade", "").lower() == "websocket":
            self.serve_net()
            return
        m = SAVE_PATH.match(path)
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
        if not self.authorize():
            return
        m = SAVE_PATH.match(urlsplit(self.path).path)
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

    def serve_net(self):
        key = self.headers.get("Sec-WebSocket-Key", "")
        if not key:
            self.send_error(400)
            return
        accept = base64.b64encode(hashlib.sha1((key + WS_GUID).encode()).digest()).decode()
        self.protocol_version = "HTTP/1.1"   # (browsers want 1.1 for a WebSocket)
        self.send_response(101, "Switching Protocols")
        self.send_header("Upgrade", "websocket")
        self.send_header("Connection", "Upgrade")
        self.send_header("Sec-WebSocket-Accept", accept)
        self.end_headers()
        self.wfile.flush()
        self.close_connection = True
        sock = self.connection
        sock.settimeout(None)
        try:
            sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        except OSError:
            pass
        conn = WsConn(sock, self.rfile)
        query = parse_qs(urlsplit(self.path).query)
        host = query.get("role", [""])[0] == "host"
        name = re.sub(r"[^\w .'-]", "", query.get("name", ["Friend"])[0])[:16] or "Friend"
        with NET_LOCK:
            if host:
                old, NET["host"] = NET["host"], conn
                cid = None
            else:
                cid = NET["next"]
                NET["next"] += 1
                NET["clients"][cid] = conn
                hostconn = NET["host"]
        if host:
            if old:
                old.send(b"", 8)
        else:
            if not hostconn:
                conn.send('{"t":"nohost"}')
            else:
                hostconn.send(f'{cid}|' + json.dumps({"t": "join", "name": name}))
        try:
            while True:
                msg = conn.recv()
                if msg is None:
                    break
                if host:
                    to, _, body = msg.partition("|")
                    with NET_LOCK:
                        targets = list(NET["clients"].values()) if to == "*" else [NET["clients"].get(int(to))] if to.isdigit() else []
                    for t in targets:
                        if t:
                            t.send(body)
                else:
                    with NET_LOCK:
                        hostconn = NET["host"]
                    if hostconn:
                        hostconn.send(f"{cid}|{msg}")
                    else:
                        conn.send('{"t":"nohost"}')
        except (ConnectionError, OSError, ValueError):
            pass
        finally:
            with NET_LOCK:
                if host and NET["host"] is conn:
                    NET["host"] = None
                    friends = list(NET["clients"].values())
                else:
                    friends = []
                if not host:
                    NET["clients"].pop(cid, None)
                    hostconn = NET["host"]
            for f in friends:
                f.send('{"t":"hostgone"}')
            if not host and hostconn:
                hostconn.send(f'{cid}|{{"t":"leave"}}')
            conn.close()

    def authorize(self):
        if not ACCESS_KEY:
            return True
        cookies = SimpleCookie()
        try:
            cookies.load(self.headers.get("Cookie", ""))
        except Exception:
            pass
        cookie = cookies.get("bb_access")
        if cookie and hmac.compare_digest(cookie.value, ACCESS_KEY):
            return True

        parsed = urlsplit(self.path)
        supplied = parse_qs(parsed.query).get("key", [""])[0]
        valid = parsed.path == "/" and hmac.compare_digest(supplied, ACCESS_KEY)
        if valid:
            self.send_response(303)
            self.send_header("Location", "/")
            self.send_header("Set-Cookie", f"bb_access={ACCESS_KEY}; Path=/; HttpOnly; SameSite=Strict")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            return False

        ip = self.client_address[0]
        now = time.monotonic()
        with AUTH_LOCK:
            start, attempts = AUTH_FAILURES.get(ip, (now, 0))
            if now - start >= 60:
                start, attempts = now, 0
            if attempts >= 8:
                self.send_error(429, "Too many access-code attempts")
                return False
            AUTH_FAILURES[ip] = (start, attempts + 1)
        self.send_error(403, "Enter the access code shown by the Mac app")
        return False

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


def tailscale_ip():
    """This computer's Tailscale address (100.x.y.z), or "" when Tailscale is off."""
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("100.100.100.100", 53))   # Tailscale's own address: only routed when it's on
            ip = s.getsockname()[0]
    except OSError:
        return ""
    parts = ip.split(".")
    return ip if len(parts) == 4 and parts[0] == "100" and 64 <= int(parts[1]) <= 127 else ""


if __name__ == "__main__":
    with Server((HOST, PORT), partial(Handler, directory=ROOT)) as httpd:
        print("Game Galaxy is running!")
        print(f"  This computer:     http://localhost:{PORT}")
        print(f"  Xbox / other devices on your network: http://{lan_ip()}:{PORT}")
        if tailscale_ip():
            print(f"  Friends on your Tailscale network:    http://{tailscale_ip()}:{PORT}")
        print("Press Ctrl+C to stop.")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nStopped.")
