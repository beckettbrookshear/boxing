#!/usr/bin/env python3
"""Generate the app icons with only the standard library: a galaxy (a glowing
nebula with a spiral core) in the shape of a video game controller. Its D-pad
and buttons are bright stars. Writes public/icons/icon-192.png, icon-512.png
and icon.svg (the SVG draws the same idea with SVG gradients and filters)."""
import math
import os
import random
import struct
import zlib

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "icons")

# ------------------------------------------------------------------ the shape
# Everything in unit coordinates: (0, 0) top left, (1, 1) bottom right.
BODY = (0.5, 0.37, 0.38, 0.155, 0.13)           # center x, y, half width, half height, corner radius
GRIPS = [((0.31, 0.41), (0.19, 0.71)), ((0.69, 0.41), (0.81, 0.71))]
GRIP_R = 0.125
CORE = (0.5, 0.41)                             # the galaxy's bright middle
DPAD = (0.26, 0.36)
BUTTONS = (0.74, 0.36)
BUTTON_GAP = 0.058
BUTTON_COLORS = [((0, -1), (255, 214, 80)), ((1, 0), (255, 90, 110)), ((0, 1), (90, 255, 140)), ((-1, 0), (90, 170, 255))]


def sd_round_box(x, y, cx, cy, hw, hh, r):
    qx, qy = abs(x - cx) - hw + r, abs(y - cy) - hh + r
    return math.hypot(max(qx, 0), max(qy, 0)) + min(max(qx, qy), 0) - r


def sd_capsule(x, y, a, b, r):
    (ax, ay), (bx, by) = a, b
    dx, dy = bx - ax, by - ay
    t = max(0.0, min(1.0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(x - ax - dx * t, y - ay - dy * t) - r


def smin(a, b, k):
    h = max(k - abs(a - b), 0) / k
    return min(a, b) - h * h * k / 4


def shape(x, y):
    """Signed distance to the controller's outline (negative inside)."""
    d = sd_round_box(x, y, *BODY)
    for a, b in GRIPS:
        d = smin(d, sd_capsule(x, y, a, b, GRIP_R), 0.08)
    return d


# ------------------------------------------------------------------ the gas
_rng = random.Random(7)
_PERM = list(range(256))
_rng.shuffle(_PERM)
_PERM += _PERM


def _fade(t):
    return t * t * (3 - 2 * t)


def noise(x, y):
    xi, yi = math.floor(x), math.floor(y)
    xf, yf = x - xi, y - yi
    xi &= 255; yi &= 255
    v = lambda i, j: _PERM[_PERM[xi + i] + yi + j] / 255
    u, w = _fade(xf), _fade(yf)
    top = v(0, 0) + (v(1, 0) - v(0, 0)) * u
    bot = v(0, 1) + (v(1, 1) - v(0, 1)) * u
    return top + (bot - top) * w


def fbm(x, y, octaves=5):
    s, a, f, tot = 0.0, 0.5, 1.0, 0.0
    for _ in range(octaves):
        s += a * noise(x * f, y * f)
        tot += a
        a *= 0.5
        f *= 2.03
    return s / tot


def mix(a, b, t):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))


CYAN, BLUE, VIOLET, MAGENTA, PINK = (70, 215, 255), (60, 90, 240), (130, 60, 230), (225, 60, 200), (255, 130, 200)
INDIGO = (18, 10, 60)


def gas(x, y):
    """The nebula's color (0..255 floats) and how see-through the edge is."""
    # Swirl the gas around the core
    dx, dy = x - CORE[0], (y - CORE[1]) * 1.25
    r, th = math.hypot(dx, dy), math.atan2(dy, dx)
    tw = th + 3.2 * r
    sx, sy = CORE[0] + math.cos(tw) * r, CORE[1] + math.sin(tw) * r
    n1 = fbm(sx * 7 + 3, sy * 7 + 11)
    n2 = fbm(x * 4 + 40, y * 4 + 7, 4)
    dust = fbm(sx * 13 + 90, sy * 13 + 50, 4)
    # Spiral arms, brightest near the core
    arms = (0.5 + 0.5 * math.cos(2 * th - 10 * math.log(r + 0.03))) ** 3 * math.exp(-r / 0.22)
    # Color: cyan and blue on the left, violet in the middle, magenta and pink on the right
    t = max(0.0, min(1.0, x * 1.15 - 0.08 + (n2 - 0.5) * 0.7))
    if t < 0.33:
        col = mix(CYAN, BLUE, t / 0.33)
    elif t < 0.66:
        col = mix(BLUE, VIOLET, (t - 0.33) / 0.33)
    else:
        col = mix(VIOLET, MAGENTA, (t - 0.66) / 0.34)
    col = mix(col, PINK, max(0.0, n1 - 0.62) * 1.6)
    bright = 0.28 + 1.05 * n1 ** 1.6 + 0.9 * arms
    bright *= 0.55 + 0.45 * min(1.0, dust * 1.7)          # dark dust lanes
    col = mix(INDIGO, col, min(1.0, bright))
    if bright > 1:
        col = mix(col, (255, 255, 255), min(0.6, (bright - 1) * 0.6))
    # The bright core
    core = math.exp(-(r * r) / 0.0035)
    col = mix(col, (255, 246, 225), core)
    # Ragged gas at the edge, with a glowing rim just inside it
    d = shape(x, y) + (n2 - 0.5) * 0.035
    rim = math.exp(-((d + 0.012) ** 2) / 0.00012)
    col = mix(col, (200, 170, 255), rim * 0.45)
    return col, d


def light(buf, size, x, y, color, radius, power, spikes=0.0, white=0.6):
    """Add a glowing star (and optional sparkle spikes) at unit position x, y."""
    px, py = x * size, y * size
    rad = radius * size
    reach = int(rad * (5 if spikes else 3.2)) + 2
    for j in range(max(0, int(py) - reach), min(size, int(py) + reach + 1)):
        for i in range(max(0, int(px) - reach), min(size, int(px) + reach + 1)):
            ddx, ddy = (i + 0.5 - px) / rad, (j + 0.5 - py) / rad
            g = math.exp(-(ddx * ddx + ddy * ddy)) * power
            if spikes:
                g += spikes * (math.exp(-ddx * ddx * 30 - abs(ddy) * 0.9) + math.exp(-ddy * ddy * 30 - abs(ddx) * 0.9))
            if g < 0.004:
                continue
            k = (j * size + i) * 4
            core = min(1.0, g)
            for c in range(3):
                # Colored glow, white-hot in the middle
                buf[k + c] += (color[c] * (1 - core * white) + 255 * core * white) * g
            buf[k + 3] = max(buf[k + 3], min(1.0, g))


def render(size):
    buf = [0.0] * (size * size * 4)
    sub = [(i + 0.5) / 3 for i in range(3)]
    for py in range(size):
        for px in range(size):
            x, y = (px + 0.5) / size, (py + 0.5) / size
            d0 = shape(x, y)
            k = (py * size + px) * 4
            if d0 > 0.08:
                continue
            col, d = gas(x, y)
            if d < -1.5 / size:
                a = 1.0
            elif d > 1.5 / size:
                a = 0.0
            else:
                # Smooth edge: sample the outline at 3 x 3 points in this pixel
                off = d - d0
                a = sum(1 for oy in sub for ox in sub if shape((px + ox) / size, (py + oy) / size) + off < 0) / 9
            # A soft violet halo outside the gas
            halo = 0.55 * math.exp(-max(d, 0) / 0.022) if d > 0 else 0
            if a < 1 and halo > 0:
                hc = (150, 90, 255)
                tot = a + halo * (1 - a)
                col = tuple((col[c] * a + hc[c] * halo * (1 - a)) / tot for c in range(3))
                a = tot
            buf[k:k + 4] = [col[0], col[1], col[2], a]
    # Stars sprinkled through the gas (not too near the buttons)
    rng = random.Random(42)
    placed = 0
    while placed < 70:
        x, y = rng.random(), rng.random()
        if shape(x, y) > -0.02 or math.hypot(x - DPAD[0], y - DPAD[1]) < 0.09 or math.hypot(x - BUTTONS[0], y - BUTTONS[1]) < 0.1:
            continue
        placed += 1
        big = rng.random() < 0.12
        light(buf, size, x, y, (220, 230, 255), (0.006 if big else 0.0032) * max(1, 192 / size * 0.9), 0.9 if big else 0.6, 0.25 if big else 0)
    # The D-pad: a cross of starlight
    for t in [i / 10 for i in range(-10, 11)]:
        for sx, sy in ((t, 0), (0, t)):
            light(buf, size, DPAD[0] + sx * 0.062, DPAD[1] + sy * 0.062, (120, 230, 255), 0.016, 0.32)
    light(buf, size, DPAD[0], DPAD[1], (180, 240, 255), 0.02, 0.6)
    # A B X Y: four colored stars
    for (ox, oy), col in BUTTON_COLORS:
        bx, by = BUTTONS[0] + ox * BUTTON_GAP, BUTTONS[1] + oy * BUTTON_GAP
        light(buf, size, bx, by, col, 0.022, 0.75, 0, 0.0)
        light(buf, size, bx, by, col, 0.008, 0.9, 0.25, 0.5)
    # The core sparkles
    light(buf, size, CORE[0], CORE[1], (255, 240, 210), 0.02, 0.9, 0.6)
    return buf


def png(size, path):
    buf = render(size)
    rows = []
    for py in range(size):
        row = bytearray([0])
        for px in range(size):
            k = (py * size + px) * 4
            r, g, b, a = buf[k:k + 4]
            # Soft clip so bright spots go white instead of flat
            row += bytes([int(255 * (1 - math.exp(-c / 200))) * 1 if c > 0 else 0 for c in (r, g, b)] + [int(min(1.0, a) * 255)])
        rows.append(bytes(row))
    raw = zlib.compress(b"".join(rows), 9)

    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)

    data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)) + chunk(b"IDAT", raw) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(data)


def svg(path):
    """The same icon as vectors: the controller outline filled with gradients,
    a turbulence filter for the gas, and the stars as circles."""
    S = 64
    bx, by, hw, hh, cr = (v * S for v in BODY)
    gr = GRIP_R * S
    grips = "".join(
        f'<line x1="{a[0] * S:.2f}" y1="{a[1] * S:.2f}" x2="{b[0] * S:.2f}" y2="{b[1] * S:.2f}" stroke="#fff" stroke-width="{gr * 2:.2f}" stroke-linecap="round"/>'
        for a, b in GRIPS)
    shape_el = f'<rect x="{bx - hw:.2f}" y="{by - hh:.2f}" width="{hw * 2:.2f}" height="{hh * 2:.2f}" rx="{cr:.2f}" fill="#fff"/>{grips}'
    rng = random.Random(42)
    stars = []
    while len(stars) < 40:
        x, y = rng.random(), rng.random()
        if shape(x, y) > -0.02 or math.hypot(x - DPAD[0], y - DPAD[1]) < 0.09 or math.hypot(x - BUTTONS[0], y - BUTTONS[1]) < 0.1:
            continue
        stars.append(f'<circle cx="{x * S:.2f}" cy="{y * S:.2f}" r="{0.35 + rng.random() * 0.35:.2f}" fill="#eef"/>')
    dp = DPAD[0] * S, DPAD[1] * S
    hexc = lambda c: "#%02x%02x%02x" % c
    buttons = "".join(
        f'<circle cx="{(BUTTONS[0] + ox * BUTTON_GAP) * S:.2f}" cy="{(BUTTONS[1] + oy * BUTTON_GAP) * S:.2f}" r="1.9" fill="{hexc(c)}" filter="url(#glow)"/>'
        f'<circle cx="{(BUTTONS[0] + ox * BUTTON_GAP) * S:.2f}" cy="{(BUTTONS[1] + oy * BUTTON_GAP) * S:.2f}" r="0.9" fill="#fff"/>'
        for (ox, oy), c in BUTTON_COLORS)
    cx, cy = CORE[0] * S, CORE[1] * S
    with open(path, "w") as f:
        f.write(f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <defs>
    <linearGradient id="hue" x1="0" x2="1">
      <stop offset="0.05" stop-color="#46d7ff"/><stop offset="0.35" stop-color="#3c5af0"/>
      <stop offset="0.6" stop-color="#823ce6"/><stop offset="0.95" stop-color="#e13cc8"/>
    </linearGradient>
    <radialGradient id="core" cx="{cx}" cy="{cy}" r="16" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#fff6e1"/><stop offset="0.25" stop-color="#ffd2f0" stop-opacity="0.7"/><stop offset="1" stop-color="#ffd2f0" stop-opacity="0"/>
    </radialGradient>
    <filter id="gas" x="-10%" y="-10%" width="120%" height="120%">
      <feTurbulence type="fractalNoise" baseFrequency="0.07" numOctaves="5" seed="7"/>
      <feColorMatrix type="matrix" values="0 0 0 0 0.06  0 0 0 0 0.02  0 0 0 0 0.2  -3 0 0 0 1.75"/>
      <feComposite in2="SourceGraphic" operator="in"/>
    </filter>
    <filter id="wisp" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.05 0.1" numOctaves="4" seed="3"/>
      <feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 0.75  0 0 0 0 0.95  3.5 0 0 0 -1.6"/>
    </filter>
    <filter id="soft"><feGaussianBlur stdDeviation="2.2"/></filter>
    <filter id="glow" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="0.8"/></filter>
    <mask id="ctl">{shape_el}</mask>
  </defs>
  <g filter="url(#soft)" opacity="0.6"><g fill="#9659ff">{shape_el.replace('#fff', '#9659ff')}</g></g>
  <g mask="url(#ctl)">
    <rect width="64" height="64" fill="url(#hue)"/>
    <rect width="64" height="64" fill="#000" filter="url(#gas)"/>
    <rect width="64" height="64" fill="#ff8ccf" opacity="0.35" filter="url(#wisp)"/>
    <rect width="64" height="64" fill="url(#core)"/>
    {"".join(stars)}
  </g>
  <g fill="#78e6ff" filter="url(#glow)">
    <rect x="{dp[0] - 4:.2f}" y="{dp[1] - 1.2:.2f}" width="8" height="2.4" rx="1"/>
    <rect x="{dp[0] - 1.2:.2f}" y="{dp[1] - 4:.2f}" width="2.4" height="8" rx="1"/>
  </g>
  <g fill="#e6fbff">
    <rect x="{dp[0] - 3.4:.2f}" y="{dp[1] - 0.5:.2f}" width="6.8" height="1" rx="0.5"/>
    <rect x="{dp[0] - 0.5:.2f}" y="{dp[1] - 3.4:.2f}" width="1" height="6.8" rx="0.5"/>
  </g>
  {buttons}
  <circle cx="{cx}" cy="{cy}" r="1.3" fill="#fff"/>
</svg>
''')


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for n in (192, 512):
        png(n, os.path.join(OUT, f"icon-{n}.png"))
    svg(os.path.join(OUT, "icon.svg"))
    print("icons written to", os.path.abspath(OUT))
