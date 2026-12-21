// Unified input: Xbox controllers (standard Gamepad API mapping) + keyboard.
//
// Xbox "standard" mapping:
//   0 A   1 B   2 X   3 Y   4 LB   5 RB   6 LT   7 RT
//   8 View   9 Menu   10 LS   11 RS   12-15 D-pad up/down/left/right
//   axes 0/1 = left stick, 2/3 = right stick
//
// `state` merges every device (menus, and the player in 1-player mode).
// `players[0]` / `players[1]` are the two players' own inputs for 2-player mode:
//   2+ controllers -> controller 1 vs controller 2
//   1 controller   -> controller vs keyboard
//   no controller  -> two players share the keyboard (left half vs right half)

const BTN = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, VIEW: 8, MENU: 9, LS: 10, RS: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
const isTyping = (e) => e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA');
const DEADZONE = 0.22;
const NAV_REPEAT_DELAY = 0.38;
const NAV_REPEAT_RATE = 0.12;

// Keys we never want the browser to act on (scrolling, etc.)
const BLOCKED_KEYS = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'Quote', 'Slash']);

// Keyboard layouts. `full` is one player on the whole keyboard; `left` and
// `right` split it so two people can play side by side.
export const KEYMAPS = {
  full: {
    label: '⌨ Keyboard', power: 'U',
    camToggle: ['KeyC'],
    keys: {
      up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
      jab: ['KeyJ', 'Mouse0'], cross: ['KeyK'], hook: ['KeyL', 'Mouse2'], upper: ['KeyI'],
      block: ['Space', 'ShiftLeft', 'ShiftRight'], slipL: ['KeyQ'], slipR: ['KeyE'], power: ['KeyU'],
    },
    // First person (Mega Mix): the arrows look around instead of walking
    look: { left: ['ArrowLeft'], right: ['ArrowRight'], up: ['ArrowUp'], down: ['ArrowDown'] },
  },
  left: {
    label: '⌨ Keyboard left (WASD)', power: 'V', tank: true,
    camToggle: ['KeyC'],
    keys: {
      up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'],
      jab: ['KeyF'], cross: ['KeyG'], hook: ['KeyR'], upper: ['KeyT'],
      block: ['Space', 'ShiftLeft'], slipL: ['KeyQ'], slipR: ['KeyE'], power: ['KeyV'],
    },
  },
  right: {
    label: '⌨ Keyboard right (arrows)', power: 'Enter', tank: true,
    camToggle: ['KeyN'],
    keys: {
      up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'],
      jab: ['KeyJ'], cross: ['KeyK'], hook: ['KeyL'], upper: ['KeyI'],
      block: ['KeyM', 'ShiftRight'], slipL: ['KeyU'], slipR: ['KeyO'], power: ['Enter', 'NumpadEnter'],
    },
  },
};

export class Input {
  constructor() {
    this.keys = new Set();
    this.keysDown = new Set();
    this.prevButtons = new Map(); // gamepad index -> last frame's buttons
    this.pads = [];
    this.pad = null;
    this.padName = '';
    this.justDisconnected = false;
    this.nav = { dir: null, t: 0 };
    this.state = emptyState();
    this.players = [emptyState(), emptyState()];
    this.slots = [{ label: '', pad: null }, { label: '', pad: null }];
    this.gamepadBlocked = false;

    // Old Xbox Edge: stop the controller from driving a mouse cursor.
    try { if ('gamepadInputEmulation' in navigator) navigator.gamepadInputEmulation = 'gamepad'; } catch { /* ignore */ }

    window.addEventListener('keydown', (e) => {
      if (isTyping(e)) return; // typing a name: the keys belong to the text box
      if (BLOCKED_KEYS.has(e.code)) e.preventDefault();
      if (!e.repeat) this.keysDown.add(e.code);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    // First person: with the mouse captured (double-click the game), moving it looks
    // around, left click attacks and right click shoots.
    this.fpLook = false;
    this.mouseDX = 0; this.mouseDY = 0;
    window.addEventListener('mousemove', (e) => {
      if (!document.pointerLockElement) return;
      this.mouseDX += e.movementX || 0; this.mouseDY += e.movementY || 0;
    });
    window.addEventListener('mousedown', (e) => {
      if (!document.pointerLockElement) return;
      this.keysDown.add('Mouse' + e.button); this.keys.add('Mouse' + e.button);
    });
    // Double-click the game to aim with the mouse; double-click again to get
    // the pointer back (Escape works too).
    window.addEventListener('dblclick', (e) => {
      if (!this.fpLook) return;
      if (document.pointerLockElement) { document.exitPointerLock(); this.keys.clear(); return; }
      if (e.target && e.target.tagName === 'CANVAS' && e.target.requestPointerLock) {
        try { const p = e.target.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch { /* ignore */ }
      }
    });
    window.addEventListener('mouseup', (e) => this.keys.delete('Mouse' + e.button));
    window.addEventListener('contextmenu', (e) => { if (document.pointerLockElement) e.preventDefault(); });
    window.addEventListener('blur', () => this.keys.clear());
    window.addEventListener('gamepaddisconnected', () => { this.justDisconnected = true; });
  }

  findPads() {
    // Embedded views (e.g. VS Code's Simple Browser) can block the Gamepad API
    // and make getGamepads() throw; fall back to keyboard instead of crashing.
    let pads = [];
    try {
      pads = navigator.getGamepads ? navigator.getGamepads() : [];
    } catch {
      this.gamepadBlocked = true;
      pads = [];
    }
    // The private Apple TV wrapper forwards GameController input here when
    // WebKit does not expose the controller through the browser Gamepad API.
    const nativePads = Array.isArray(window.__bbNativeGamepads) ? window.__bbNativeGamepads : [];
    // Some drivers list one controller twice (standard + raw); prefer standard ones.
    const list = [...pads, ...nativePads].filter((p) => p && p.connected);
    const std = list.filter((p) => p.mapping === 'standard');
    return (std.length ? std : list).sort((a, b) => a.index - b.index);
  }

  // One controller's fight + menu buttons for this frame.
  readPad(pad) {
    const btns = [];
    for (let i = 0; i < 17; i++) {
      const b = pad.buttons[i];
      btns[i] = !!b && (b.pressed || b.value > 0.5);
    }
    const prev = this.prevButtons.get(pad.index) || [];
    this.prevButtons.set(pad.index, btns);
    const edge = (i) => btns[i] && !prev[i];

    const s = emptyState();
    const ax = pad.axes[0] || 0, ay = pad.axes[1] || 0;
    const mag = Math.hypot(ax, ay);
    if (mag > DEADZONE) {
      const scale = Math.min(1, (mag - DEADZONE) / (1 - DEADZONE)) / mag;
      s.moveX = ax * scale;
      s.moveY = -ay * scale;
    }
    if (btns[BTN.LEFT]) s.moveX = -1;
    if (btns[BTN.RIGHT]) s.moveX = 1;
    if (btns[BTN.UP]) s.moveY = 1;
    if (btns[BTN.DOWN]) s.moveY = -1;
    // Right stick: look around (first person). Curved so small pushes aim finely.
    const rx = pad.axes[2] || 0, ry = pad.axes[3] || 0, rmag = Math.hypot(rx, ry);
    if (rmag > DEADZONE) {
      const k = Math.min(1, (rmag - DEADZONE) / (1 - DEADZONE)), scale = (k * k) / rmag;
      s.lookX = rx * scale;
      s.lookY = -ry * scale;
    }
    s.block = btns[BTN.LT] || btns[BTN.RT];
    s.fireHeld = btns[BTN.A];     // airplanes: hold to keep firing
    s.jab = edge(BTN.A);
    s.cross = edge(BTN.B);
    s.hook = edge(BTN.X);
    s.upper = edge(BTN.Y);
    s.slipL = edge(BTN.LB);
    s.slipR = edge(BTN.RB);
    s.power = edge(BTN.RS);
    s.pause = edge(BTN.MENU);
    s.camToggle = edge(BTN.VIEW);
    s.confirm = edge(BTN.A);
    s.back = edge(BTN.B);
    s.anyPress = btns.some((b, i) => b && !prev[i]);

    let dir = null;
    if (ay < -0.6 || btns[BTN.UP]) dir = 'up';
    else if (ay > 0.6 || btns[BTN.DOWN]) dir = 'down';
    else if (ax < -0.6 || btns[BTN.LEFT]) dir = 'left';
    else if (ax > 0.6 || btns[BTN.RIGHT]) dir = 'right';
    return { s, dir };
  }

  // One keyboard layout's fight buttons for this frame.
  readKeys(map, pressed) {
    const k = map.keys;
    const held = (codes) => codes.some((c) => this.keys.has(c));
    const hit = (codes) => codes.some((c) => pressed.has(c));
    const s = emptyState();
    s.camToggle = hit(map.camToggle || []);
    // First person: keys that look around don't also walk
    const look = this.fpLook && map.look;
    const walk = (codes) => held(look ? codes.filter((c) => !c.startsWith('Arrow')) : codes);
    if (walk(k.left)) s.moveX = -1;
    if (walk(k.right)) s.moveX = 1;
    if (walk(k.up)) s.moveY = 1;
    if (walk(k.down)) s.moveY = -1;
    if (look) {
      if (held(look.left)) s.lookX -= 1;
      if (held(look.right)) s.lookX += 1;
      if (held(look.up)) s.lookY += 1;
      if (held(look.down)) s.lookY -= 1;
    }
    s.tank = !!(this.fpLook && map.tank);
    if (s.moveX && s.moveY) { s.moveX *= Math.SQRT1_2; s.moveY *= Math.SQRT1_2; }
    s.block = held(k.block);
    s.fireHeld = held(k.jab);
    s.jab = hit(k.jab);
    s.cross = hit(k.cross);
    s.hook = hit(k.hook);
    s.upper = hit(k.upper);
    s.slipL = hit(k.slipL);
    s.slipR = hit(k.slipR);
    s.power = hit(k.power);
    return s;
  }

  poll(dt) {
    const pads = this.findPads();
    this.pads = pads;
    this.pad = pads[0] || null;
    this.padName = this.pad ? this.pad.id : '';
    // Forget controllers that were unplugged.
    for (const i of [...this.prevButtons.keys()]) if (!pads.some((p) => p.index === i)) this.prevButtons.delete(i);

    const kd = this.keysDown;
    this.keysDown = new Set();
    const kEdge = (...c) => c.some((k) => kd.has(k));
    const padReads = pads.map((p) => this.readPad(p));

    // ---- Everything merged: menus, and the player in 1-player mode
    const s = merge([this.readKeys(KEYMAPS.full, kd), ...padReads.map((r) => r.s)]);
    s.pause = s.pause || kEdge('Escape', 'KeyP');
    s.camToggle = s.camToggle || kEdge('KeyC');
    s.confirm = s.confirm || kEdge('Enter', 'Space');
    s.back = s.back || kEdge('Escape', 'Backspace');

    // Menu navigation with key-repeat style stick handling
    const dir = (padReads.find((r) => r.dir) || {}).dir || null;
    if (dir) {
      if (this.nav.dir !== dir) { this.nav = { dir, t: NAV_REPEAT_DELAY }; s['nav' + cap(dir)] = true; }
      else {
        this.nav.t -= dt;
        if (this.nav.t <= 0) { this.nav.t = NAV_REPEAT_RATE; s['nav' + cap(dir)] = true; }
      }
    } else this.nav.dir = null;
    if (kEdge('ArrowUp', 'KeyW')) s.navUp = true;
    if (kEdge('ArrowDown', 'KeyS')) s.navDown = true;
    if (kEdge('ArrowLeft', 'KeyA')) s.navLeft = true;
    if (kEdge('ArrowRight', 'KeyD')) s.navRight = true;

    s.anyPress = s.anyPress || kd.size > 0;
    // Mouse look (pixels this frame) goes to the keyboard player
    const mdx = this.mouseDX, mdy = this.mouseDY;
    this.mouseDX = this.mouseDY = 0;
    s.mouseDX = mdx; s.mouseDY = mdy;
    s.disconnected = this.justDisconnected;
    this.justDisconnected = false;
    this.state = s;

    // ---- Each player's own devices, for 2-player mode
    const padSlot = (i) => ({ label: `🎮 Controller ${i + 1}`, pad: pads[i], power: 'RS', s: padReads[i].s });
    const keySlot = (name) => ({ label: KEYMAPS[name].label, pad: null, power: KEYMAPS[name].power, s: this.readKeys(KEYMAPS[name], kd) });
    const slots = pads.length >= 2 ? [padSlot(0), padSlot(1)]
      : pads.length === 1 ? [padSlot(0), keySlot('full')]
        : [keySlot('left'), keySlot('right')];
    for (const x of slots) if (!x.pad && x.label === KEYMAPS.full.label) { x.s.mouseDX = mdx; x.s.mouseDY = mdy; }
    this.slots = slots;
    this.players = slots.map((x) => x.s);
    return s;
  }

  // A short description of who uses what, e.g. for the 2-player status line.
  get slotSummary() { return this.slots.map((x) => x.label).join('|'); }

  // slot: null rumbles every controller (1 player); 0 / 1 only that player's.
  rumble(strong = 0.5, weak = 0.5, ms = 120, slot = null) {
    const targets = slot == null ? this.pads : [this.slots[slot] && this.slots[slot].pad];
    for (const pad of targets) {
      const act = pad && pad.vibrationActuator;
      if (!act || !act.playEffect) continue;
      act.playEffect('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak }).catch(() => {});
    }
  }
}

// Combine several devices' states: any button counts, movement adds up.
function merge(list) {
  const s = emptyState();
  for (const x of list) {
    for (const k of Object.keys(s)) if (typeof s[k] === 'boolean') s[k] = s[k] || x[k];
    s.moveX += x.moveX;
    s.moveY += x.moveY;
    s.lookX += x.lookX;
    s.lookY += x.lookY;
  }
  s.lookX = Math.max(-1, Math.min(1, s.lookX));
  s.lookY = Math.max(-1, Math.min(1, s.lookY));
  s.moveX = Math.max(-1, Math.min(1, s.moveX));
  s.moveY = Math.max(-1, Math.min(1, s.moveY));
  const m = Math.hypot(s.moveX, s.moveY);
  if (m > 1) { s.moveX /= m; s.moveY /= m; }
  return s;
}

function cap(s) { return s[0].toUpperCase() + s.slice(1); }

function emptyState() {
  return {
    moveX: 0, moveY: 0, lookX: 0, lookY: 0, mouseDX: 0, mouseDY: 0, tank: false, block: false, fireHeld: false,
    jab: false, cross: false, hook: false, upper: false, power: false, slipL: false, slipR: false,
    pause: false, camToggle: false, confirm: false, back: false,
    navUp: false, navDown: false, navLeft: false, navRight: false,
    anyPress: false, disconnected: false,
  };
}
