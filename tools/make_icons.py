#!/usr/bin/env python3
"""Generate the PNG app icons (blocky boxing glove) with only the standard library."""
import os
import struct
import zlib

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "icons")

RED, WHITE, GOLD, SHADE = (200, 30, 30), (255, 255, 255), (255, 210, 63), (230, 190, 190)
# Rectangles on a 64x64 grid, drawn in order (same shapes as icon.svg)
SHAPES = [
    (0, 0, 64, 64, RED),
    (14, 12, 32, 30, WHITE),
    (10, 22, 10, 14, WHITE),
    (16, 42, 26, 10, GOLD),
    (20, 18, 20, 4, SHADE),
]


def png(size, path):
    s = size / 64
    rows = []
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            c = (0, 0, 0)
            gx, gy = x / s, y / s
            for (rx, ry, rw, rh, col) in SHAPES:
                if rx <= gx < rx + rw and ry <= gy < ry + rh:
                    c = col
            row += bytes(c)
        rows.append(bytes(row))
    raw = zlib.compress(b"".join(rows), 9)

    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)

    data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)) + chunk(b"IDAT", raw) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(data)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for n in (192, 512):
        png(n, os.path.join(OUT, f"icon-{n}.png"))
    print("icons written to", os.path.abspath(OUT))
