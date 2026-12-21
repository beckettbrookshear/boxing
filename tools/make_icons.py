#!/usr/bin/env python3
"""Generate the app icons with only the standard library: a glowing nebula in
the vague shape of a controller (Xbox style: left stick up high, D-pad low,
right stick low, A B X Y up high on the right), shaded so it looks 3D. Its
middle button is the bright core of a spiral galaxy, and the edges fade off
into wisps of gas instead of a hard outline.
Writes public/icons/icon-192.png, icon-512.png and icon.svg (the SVG draws
the same idea with SVG gradients, turbulence and lighting filters)."""
import math
import os
import random
import struct
import zlib

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "icons")

# ------------------------------------------------------------------ the shape
# Everything in unit coordinates: (0, 0) top left, (1, 1) bottom right.
BODY = (0.5, 0.41, 0.31, 0.125, 0.11)          # center x, y, half width, half height, corner radius
SHOULDERS = [(0.31, 0.36, 0.14), (0.69, 0.36, 0.14)]
GRIPS = [((0.30, 0.47), (0.16, 0.72)), ((0.70, 0.47), (0.84, 0.72))]
GRIP_R = 0.115
LSTICK, RSTICK, STICK_R = (0.29, 0.39), (0.61, 0.52), 0.058
DPAD, DPAD_ARM, DPAD_W = (0.39, 0.52), 0.045, 0.016
BUTTONS, BUTTON_GAP, BUTTON_R = (0.72, 0.39), 0.052, 0.022
GUIDE = (0.5, 0.33)                            # the galaxy's core is the middle button
BUTTON_COLORS = [((0, -1), (255, 214, 80)), ((1, 0), (255, 90, 110)), ((0, 1), (90, 255, 140)), ((-1, 0), (90, 170, 255))]
LIGHT = (-0.5, -0.65, 0.58)                    # from the top left, towards you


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
    for cx, cy, r in SHOULDERS:
        d = smin(d, math.hypot(x - cx, y - cy) - r, 0.1)
    for a, b in GRIPS:
        d = smin(d, sd_capsule(x, y, a, b, GRIP_R), 0.12)
    return d


def smooth(e0, e1, v):
    t = max(0.0, min(1.0, (v - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


def sd_plus(x, y):
    dx, dy = abs(x - DPAD[0]), abs(y - DPAD[1])
    return min(max(dx - DPAD_ARM, dy - DPAD_W), max(dx - DPAD_W, dy - DPAD_ARM))


def height(x, y):
    """How far the surface sticks out toward you: a soft pillow, with the
    sticks, D-pad and buttons raised on it."""
    h = smooth(0.0, 0.11, -shape(x, y))
    for sx, sy in (LSTICK, RSTICK):
        r = math.hypot(x - sx, y - sy) / STICK_R
        if r < 1.25:
            h += 0.42 * smooth(1.15, 0.85, r) - 0.1 * math.exp(-r * r * 3)    # a stick with a dished top
    h += 0.16 * smooth(0.01, -0.006, sd_plus(x, y))
    for (ox, oy), _ in BUTTON_COLORS:
        r = math.hypot(x - BUTTONS[0] - ox * BUTTON_GAP, y - BUTTONS[1] - oy * BUTTON_GAP) / BUTTON_R
        if r < 1.3:
            h += 0.16 * math.sqrt(max(0.0, 1 - min(1.0, r) ** 2))
    r = math.hypot(x - GUIDE[0], y - GUIDE[1]) / 0.04
    if r < 1.3:
        h += 0.2 * math.sqrt(max(0.0, 1 - min(1.0, r) ** 2))
    return h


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
    """The nebula's own color (0..255 floats) at a point."""
    # Swirl the gas around the core
    dx, dy = x - GUIDE[0], (y - GUIDE[1]) * 1.3
    r, th = math.hypot(dx, dy), math.atan2(dy, dx)
    tw = th + 3.2 * r
    sx, sy = GUIDE[0] + math.cos(tw) * r, GUIDE[1] + math.sin(tw) * r
    n1 = fbm(sx * 7 + 3, sy * 7 + 11)
    n2 = fbm(x * 4 + 40, y * 4 + 7, 4)
    dust = fbm(sx * 13 + 90, sy * 13 + 50, 4)
    arms = (0.5 + 0.5 * math.cos(2 * th - 10 * math.log(r + 0.03))) ** 3 * math.exp(-r / 0.2)
    t = max(0.0, min(1.0, x * 1.15 - 0.08 + (n2 - 0.5) * 0.7))
    if t < 0.33:
        col = mix(CYAN, BLUE, t / 0.33)
    elif t < 0.66:
        col = mix(BLUE, VIOLET, (t - 0.33) / 0.33)
    else:
        col = mix(VIOLET, MAGENTA, (t - 0.66) / 0.34)
    col = mix(col, PINK, max(0.0, n1 - 0.62) * 1.6)
    bright = 0.4 + 1.05 * n1 ** 1.5 + 1.1 * arms
    bright *= 0.55 + 0.45 * min(1.0, dust * 1.7)          # dark dust lanes
    col = mix(INDIGO, col, min(1.0, bright))
    if bright > 1:
        col = mix(col, (255, 255, 255), min(0.6, (bright - 1) * 0.6))
    core = math.exp(-(r * r) / 0.0022)
    return mix(col, (255, 246, 225), core)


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
                buf[k + c] += (color[c] * (1 - core * white) + 255 * core * white) * g
            buf[k + 3] = max(buf[k + 3], min(1.0, g))


def render(size):
    buf = [0.0] * (size * size * 4)
    L = LIGHT
    ln = math.sqrt(sum(c * c for c in L))
    L = tuple(c / ln for c in L)
    H = (L[0], L[1], L[2] + 1)
    hn = math.sqrt(sum(c * c for c in H))
    H = tuple(c / hn for c in H)
    e = 1.0 / size
    for py in range(size):
        for px in range(size):
            x, y = (px + 0.5) / size, (py + 0.5) / size
            d0 = shape(x, y)
            ds = shape(x - 0.012, y - 0.03)            # the shadow, below and to the right
            k = (py * size + px) * 4
            if d0 > 0.1 and ds > 0.07:
                continue
            # Vague edge: the gas thins out over a wide, ragged band, with wisps beyond it
            n2 = fbm(x * 5 + 40, y * 5 + 7, 4)
            wn = fbm(x * 9 + 5, y * 9 + 60, 4)
            dn = d0 + (n2 - 0.5) * 0.075
            a = smooth(0.03, -0.035, dn)
            wisp = max(0.0, wn - 0.5) * 2.2 * math.exp(-max(dn, 0) / 0.035) * (1 - a)
            col = gas(x, y)
            # 3D: light and shine on the pillow-shaped surface
            hx = (height(x + e, y) - height(x - e, y)) / (2 * e)
            hy = (height(x, y + e) - height(x, y - e)) / (2 * e)
            nx, ny, nz = -hx * 0.055, -hy * 0.055, 1.0
            nl = math.sqrt(nx * nx + ny * ny + nz * nz)
            nx, ny, nz = nx / nl, ny / nl, nz / nl
            diff = max(0.0, nx * L[0] + ny * L[1] + nz * L[2])
            spec = max(0.0, nx * H[0] + ny * H[1] + nz * H[2]) ** 40
            shade = 0.5 + 0.75 * diff
            col = tuple(min(400.0, col[c] * shade + spec * 150 * (0.8 + 0.2 * (c != 1))) for c in range(3))
            # Gas: the body plus faint wisps (violet, a little see-through)
            wc = (160, 110, 255)
            alpha = a + wisp * 0.7
            if alpha > 0:
                col = tuple((col[c] * a + wc[c] * wisp * 0.7) / alpha for c in range(3))
            alpha = min(1.0, alpha)
            # A soft glow, then a soft shadow, under it all
            glow = 0.35 * math.exp(-max(d0, 0) / 0.03) * (1 - alpha)
            if glow > 0:
                hc = (130, 80, 240)
                tot = alpha + glow
                col = tuple((col[c] * alpha + hc[c] * glow) / tot for c in range(3))
                alpha = tot
            sh = 0.4 * smooth(0.05, -0.03, ds) * (1 - alpha)
            if sh > 0:
                tot = alpha + sh
                col = tuple((col[c] * alpha + 8 * sh) / tot for c in range(3))
                alpha = tot
            buf[k:k + 4] = [col[0], col[1], col[2], min(1.0, alpha)]
    # Stars sprinkled through the gas (not on the sticks and buttons)
    rng = random.Random(42)
    placed = 0
    keep_off = [(LSTICK, 0.075), (RSTICK, 0.075), (DPAD, 0.06), (BUTTONS, 0.085)]
    while placed < 75:
        x, y = rng.random(), rng.random()
        if shape(x, y) > -0.015 or any(math.hypot(x - p[0], y - p[1]) < r for p, r in keep_off):
            continue
        placed += 1
        big = rng.random() < 0.12
        light(buf, size, x, y, (220, 230, 255), (0.006 if big else 0.0032) * max(1, 192 / size * 0.9), 0.9 if big else 0.55, 0.25 if big else 0)
    # Sticks: a ring of light round each
    for sx, sy in (LSTICK, RSTICK):
        for i in range(64):
            a = i / 64 * math.pi * 2
            w = 0.5 + 0.5 * math.cos(a + 2.2)         # brightest on the lit side
            light(buf, size, sx + math.cos(a) * STICK_R * 0.95, sy + math.sin(a) * STICK_R * 0.95, (150, 210, 255), 0.006, 0.05 + 0.11 * w, 0, 0.3)
    # The D-pad: a cross of starlight
    for t in [i / 10 for i in range(-10, 11)]:
        for ox, oy in ((t, 0), (0, t)):
            light(buf, size, DPAD[0] + ox * DPAD_ARM, DPAD[1] + oy * DPAD_ARM, (120, 230, 255), 0.011, 0.22)
    # A B X Y: four colored stars
    for (ox, oy), col in BUTTON_COLORS:
        bx, by = BUTTONS[0] + ox * BUTTON_GAP, BUTTONS[1] + oy * BUTTON_GAP
        light(buf, size, bx, by, col, 0.021, 1.1, 0, 0.0)
        light(buf, size, bx - 0.005, by - 0.006, col, 0.007, 0.9, 0.2, 0.5)
    # The galaxy's core sparkles (the middle button)
    light(buf, size, GUIDE[0], GUIDE[1], (255, 240, 210), 0.022, 0.9, 0.55)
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
            row += bytes([int(255 * (1 - math.exp(-c / 200))) if c > 0 else 0 for c in (r, g, b)] + [int(min(1.0, a) * 255)])
        rows.append(bytes(row))
    raw = zlib.compress(b"".join(rows), 9)

    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)

    data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)) + chunk(b"IDAT", raw) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(data)


def svg(path):
    """The same icon as vectors: the outline (roughened and blurred so it's
    vague) filled with gradients and turbulence, lit by a lighting filter."""
    S = 64
    bx, by, hw, hh, cr = (v * S for v in BODY)
    parts = [f'<rect x="{bx - hw:.2f}" y="{by - hh:.2f}" width="{hw * 2:.2f}" height="{hh * 2:.2f}" rx="{cr:.2f}"/>']
    parts += [f'<circle cx="{cx * S:.2f}" cy="{cy * S:.2f}" r="{r * S:.2f}"/>' for cx, cy, r in SHOULDERS]
    parts += [f'<line x1="{a[0] * S:.2f}" y1="{a[1] * S:.2f}" x2="{b[0] * S:.2f}" y2="{b[1] * S:.2f}" stroke-width="{GRIP_R * S * 2:.2f}" stroke-linecap="round"/>'
              for a, b in GRIPS]
    shape_el = "".join(parts)
    rng = random.Random(42)
    stars = []
    keep_off = [(LSTICK, 0.075), (RSTICK, 0.075), (DPAD, 0.06), (BUTTONS, 0.085)]
    while len(stars) < 40:
        x, y = rng.random(), rng.random()
        if shape(x, y) > -0.02 or any(math.hypot(x - p[0], y - p[1]) < r for p, r in keep_off):
            continue
        stars.append(f'<circle cx="{x * S:.2f}" cy="{y * S:.2f}" r="{0.3 + rng.random() * 0.35:.2f}" fill="#eef"/>')
    hexc = lambda c: "#%02x%02x%02x" % c
    buttons = "".join(
        f'<circle cx="{(BUTTONS[0] + ox * BUTTON_GAP) * S:.2f}" cy="{(BUTTONS[1] + oy * BUTTON_GAP) * S:.2f}" r="1.8" fill="{hexc(c)}" filter="url(#glow)"/>'
        f'<circle cx="{(BUTTONS[0] + ox * BUTTON_GAP) * S - 0.3:.2f}" cy="{(BUTTONS[1] + oy * BUTTON_GAP) * S - 0.4:.2f}" r="0.7" fill="#fff"/>'
        for (ox, oy), c in BUTTON_COLORS)
    sticks = "".join(
        f'<circle cx="{sx * S:.2f}" cy="{sy * S:.2f}" r="{STICK_R * S:.2f}" fill="url(#stick)"/>'
        f'<circle cx="{sx * S:.2f}" cy="{sy * S:.2f}" r="{STICK_R * S * 0.95:.2f}" fill="none" stroke="#9fd8ff" stroke-opacity="0.55" stroke-width="0.6"/>'
        for sx, sy in (LSTICK, RSTICK))
    dp = DPAD[0] * S, DPAD[1] * S
    arm, dw = DPAD_ARM * S, DPAD_W * S
    gx, gy = GUIDE[0] * S, GUIDE[1] * S
    with open(path, "w") as f:
        f.write(f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <defs>
    <linearGradient id="hue" x1="0" x2="1">
      <stop offset="0.05" stop-color="#46d7ff"/><stop offset="0.35" stop-color="#3c5af0"/>
      <stop offset="0.6" stop-color="#823ce6"/><stop offset="0.95" stop-color="#e13cc8"/>
    </linearGradient>
    <radialGradient id="core" cx="{gx}" cy="{gy}" r="15" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#fff6e1"/><stop offset="0.22" stop-color="#ffd2f0" stop-opacity="0.7"/><stop offset="1" stop-color="#ffd2f0" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="stick" cx="0.38" cy="0.32" r="0.75">
      <stop offset="0" stop-color="#d9ecff" stop-opacity="0.55"/><stop offset="0.5" stop-color="#7a6cff" stop-opacity="0.15"/><stop offset="1" stop-color="#10082a" stop-opacity="0.45"/>
    </radialGradient>
    <!-- A vague edge: roughen the outline with turbulence, then blur it -->
    <filter id="vague" x="-15%" y="-15%" width="130%" height="130%">
      <feTurbulence type="fractalNoise" baseFrequency="0.08" numOctaves="3" seed="5" result="t"/>
      <feDisplacementMap in="SourceGraphic" in2="t" scale="6" xChannelSelector="R" yChannelSelector="G"/>
      <feGaussianBlur stdDeviation="1.4"/>
    </filter>
    <filter id="gas" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.07" numOctaves="5" seed="7"/>
      <feColorMatrix type="matrix" values="0 0 0 0 0.06  0 0 0 0 0.02  0 0 0 0 0.2  -3 0 0 0 1.75"/>
    </filter>
    <filter id="wisp" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.05 0.1" numOctaves="4" seed="3"/>
      <feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 0.75  0 0 0 0 0.95  3.5 0 0 0 -1.6"/>
    </filter>
    <!-- 3D: light from the top left on a pillow made from the blurred outline -->
    <filter id="lit" x="-10%" y="-10%" width="120%" height="120%">
      <feGaussianBlur in="SourceAlpha" stdDeviation="3.2" result="bump"/>
      <feDiffuseLighting in="bump" surfaceScale="9" diffuseConstant="1.15" lighting-color="#fff" result="diff">
        <feDistantLight azimuth="235" elevation="42"/>
      </feDiffuseLighting>
      <feComposite in="SourceGraphic" in2="diff" operator="arithmetic" k1="0.95" k2="0.15" result="shaded"/>
      <feSpecularLighting in="bump" surfaceScale="9" specularConstant="0.7" specularExponent="28" lighting-color="#f3e8ff" result="spec">
        <feDistantLight azimuth="235" elevation="42"/>
      </feSpecularLighting>
      <feComposite in="spec" in2="SourceAlpha" operator="in" result="shine"/>
      <feComposite in="shaded" in2="shine" operator="arithmetic" k2="1" k3="0.35"/>
      <feComposite in2="SourceAlpha" operator="in"/>
    </filter>
    <filter id="soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="2.4"/></filter>
    <filter id="glow" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="0.8"/></filter>
    <mask id="ctl"><g fill="#fff" stroke="#fff" filter="url(#vague)">{shape_el}</g></mask>
  </defs>
  <g filter="url(#soft)" opacity="0.4" transform="translate(0.8 2)">{shape_el.replace("<rect", '<rect fill="#000"').replace("<circle", '<circle fill="#000"').replace("<line", '<line stroke="#000"')}</g>
  <g filter="url(#soft)" opacity="0.55" fill="#8a55ff" stroke="#8a55ff">{shape_el}</g>
  <g filter="url(#lit)">
    <g mask="url(#ctl)">
      <rect width="64" height="64" fill="url(#hue)"/>
      <rect width="64" height="64" fill="#000" filter="url(#gas)"/>
      <rect width="64" height="64" fill="#ff8ccf" opacity="0.35" filter="url(#wisp)"/>
      <rect width="64" height="64" fill="url(#core)"/>
    </g>
  </g>
  <g mask="url(#ctl)">{"".join(stars)}</g>
  {sticks}
  <g fill="#78e6ff" filter="url(#glow)">
    <rect x="{dp[0] - arm:.2f}" y="{dp[1] - dw:.2f}" width="{arm * 2:.2f}" height="{dw * 2:.2f}" rx="0.6"/>
    <rect x="{dp[0] - dw:.2f}" y="{dp[1] - arm:.2f}" width="{dw * 2:.2f}" height="{arm * 2:.2f}" rx="0.6"/>
  </g>
  <g fill="#e6fbff">
    <rect x="{dp[0] - arm * 0.85:.2f}" y="{dp[1] - 0.4:.2f}" width="{arm * 1.7:.2f}" height="0.8" rx="0.4"/>
    <rect x="{dp[0] - 0.4:.2f}" y="{dp[1] - arm * 0.85:.2f}" width="0.8" height="{arm * 1.7:.2f}" rx="0.4"/>
  </g>
  {buttons}
  <circle cx="{gx}" cy="{gy}" r="1.3" fill="#fff"/>
</svg>
''')


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for n in (192, 512):
        png(n, os.path.join(OUT, f"icon-{n}.png"))
    svg(os.path.join(OUT, "icon.svg"))
    print("icons written to", os.path.abspath(OUT))
