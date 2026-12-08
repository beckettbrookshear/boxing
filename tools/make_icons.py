#!/usr/bin/env python3
"""Generate the app icons (a blue block: an isometric cube) with only the
standard library: public/icons/icon-192.png, icon-512.png and icon.svg."""
import os
import struct
import zlib

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "icons")

# The cube on a 64 x 64 grid: three faces (top lightest, right darkest), then
# a dark outline drawn as thin strips along every edge.
TOP, LEFT, RIGHT, EDGE = (120, 200, 255), (47, 125, 224), (26, 79, 168), (12, 40, 92)
FACES = [
    ([(32, 5), (57, 18.5), (32, 32), (7, 18.5)], TOP),
    ([(7, 18.5), (32, 32), (32, 59), (7, 45.5)], LEFT),
    ([(32, 32), (57, 18.5), (57, 45.5), (32, 59)], RIGHT),
]
EDGES = [((32, 5), (57, 18.5)), ((57, 18.5), (57, 45.5)), ((57, 45.5), (32, 59)), ((32, 59), (7, 45.5)),
         ((7, 45.5), (7, 18.5)), ((7, 18.5), (32, 5)), ((7, 18.5), (32, 32)), ((57, 18.5), (32, 32)), ((32, 32), (32, 59))]
EDGE_W = 1.6


def inside(poly, x, y):
    hit = False
    for (x1, y1), (x2, y2) in zip(poly, poly[1:] + poly[:1]):
        if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
            hit = not hit
    return hit


def near_edge(x, y):
    for (x1, y1), (x2, y2) in EDGES:
        dx, dy = x2 - x1, y2 - y1
        t = max(0.0, min(1.0, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)))
        if (x - x1 - dx * t) ** 2 + (y - y1 - dy * t) ** 2 < (EDGE_W / 2) ** 2:
            return True
    return False


def color_at(x, y):
    if near_edge(x, y):
        return EDGE + (255,)
    for poly, col in FACES:
        if inside(poly, x, y):
            return col + (255,)
    return (0, 0, 0, 0)


def png(size, path):
    s = size / 64
    sub = [(i + 0.5) / 3 for i in range(3)]   # 3 x 3 samples a pixel: smooth edges
    rows = []
    for py in range(size):
        row = bytearray([0])
        for px in range(size):
            acc = [0, 0, 0, 0]
            for oy in sub:
                for ox in sub:
                    r, g, b, a = color_at((px + ox) / s, (py + oy) / s)
                    acc[0] += r * a; acc[1] += g * a; acc[2] += b * a; acc[3] += a
            a = acc[3]
            row += bytes([acc[0] // a, acc[1] // a, acc[2] // a, a // 9] if a else [0, 0, 0, 0])
        rows.append(bytes(row))
    raw = zlib.compress(b"".join(rows), 9)

    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)

    data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)) + chunk(b"IDAT", raw) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(data)


def svg(path):
    hexc = lambda c: "#%02x%02x%02x" % c
    pts = lambda poly: " ".join(f"{x},{y}" for x, y in poly)
    faces = "\n".join(f'  <polygon points="{pts(p)}" fill="{hexc(c)}"/>' for p, c in FACES)
    lines = "\n".join(f'  <line x1="{a[0]}" y1="{a[1]}" x2="{b[0]}" y2="{b[1]}"/>' for a, b in EDGES)
    with open(path, "w") as f:
        f.write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">\n{faces}\n'
                f'  <g stroke="{hexc(EDGE)}" stroke-width="{EDGE_W}" stroke-linecap="round">\n{lines}\n  </g>\n</svg>\n')


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for n in (192, 512):
        png(n, os.path.join(OUT, f"icon-{n}.png"))
    svg(os.path.join(OUT, "icon.svg"))
    print("icons written to", os.path.abspath(OUT))
