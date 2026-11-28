// Unified input: Xbox controller (standard Gamepad API mapping) + keyboard fallback.
//
// Xbox "standard" mapping:
//   0 A   1 B   2 X   3 Y   4 LB   5 RB   6 LT   7 RT
//   8 View   9 Menu   10 LS   11 RS   12-15 D-pad up/down/left/right
//   axes 0/1 = left stick, 2/3 = right stick

const BTN = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, VIEW: 8, MENU: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
const DEADZONE = 0.22;
const NAV_REPEAT_DELAY = 0.38;
const NAV_REPEAT_RATE = 0.12;

// Keys we never want the browser to act on (scrolling, etc.)
const BLOCKED_KEYS = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab']);

export class Input {
  constructor() {
    this.keys = new Set();
    this.keysDown = new Set();
    this.prevButtons = [];
    this.pad = null;
    this.padName = '';
    this.justDisconnected = false;
    this.nav = { dir: null, t: 0 };
    this.state = emptyState();
    this.gamepadBlocked = false;

    // Old Xbox Edge: stop the controller from driving a mouse cursor.
    try { if ('gamepadInputEmulation' in navigator) navigator.gamepadInputEmulation = 'gamepad'; } catch { /* ignore */ }

    window.addEventListener('keydown', (e) => {
      if (BLOCKED_KEYS.has(e.code)) e.preventDefault();
      if (!e.repeat) this.keysDown.add(e.code);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    window.addEventListener('gamepaddisconnected', () => { this.justDisconnected = true; });
  }

  findPad() {
    // Embedded views (e.g. VS Code's Simple Browser) can block the Gamepad API
    // and make getGamepads() throw; fall back to keyboard instead of crashing.
    let pads = [];
    try {
      pads = navigator.getGamepads ? navigator.getGamepads() : [];
    } catch {
      this.gamepadBlocked = true;
      return null;
    }
    let best = null;
    for (const p of pads) {
      if (!p || !p.connected) continue;
      if (!best || p.mapping === 'standard') best = p;
      if (p.mapping === 'standard') break;
    }
    return best;
  }

  poll(dt) {
    const pad = this.findPad();
    this.pad = pad;
    this.padName = pad ? pad.id : '';

    const btns = [];
    for (let i = 0; i < 17; i++) {
      const b = pad && pad.buttons[i];
      btns[i] = !!b && (b.pressed || b.value > 0.5);
    }
    const prev = this.prevButtons;
    const edge = (i) => btns[i] && !prev[i];
    this.prevButtons = btns;

    const kd = this.keysDown;
    this.keysDown = new Set();
    const kEdge = (...c) => c.some((k) => kd.has(k));
    const kHeld = (...c) => c.some((k) => this.keys.has(k));

    // Movement: left stick (radial deadzone) + WASD / arrows
    let mx = 0, my = 0;
    if (pad) {
      const ax = pad.axes[0] || 0, ay = pad.axes[1] || 0;
      const mag = Math.hypot(ax, ay);
      if (mag > DEADZONE) {
        const scale = Math.min(1, (mag - DEADZONE) / (1 - DEADZONE)) / mag;
        mx = ax * scale;
        my = -ay * scale;
      }
      if (btns[BTN.LEFT]) mx = -1;
      if (btns[BTN.RIGHT]) mx = 1;
      if (btns[BTN.UP]) my = 1;
      if (btns[BTN.DOWN]) my = -1;
    }
    if (kHeld('KeyA', 'ArrowLeft')) mx = -1;
    if (kHeld('KeyD', 'ArrowRight')) mx = 1;
    if (kHeld('KeyW', 'ArrowUp')) my = 1;
    if (kHeld('KeyS', 'ArrowDown')) my = -1;
    const m = Math.hypot(mx, my);
    if (m > 1) { mx /= m; my /= m; }

    const s = emptyState();
    s.moveX = mx;
    s.moveY = my;
    s.block = btns[BTN.LT] || btns[BTN.RT] || kHeld('Space', 'ShiftLeft', 'ShiftRight');
    s.jab = edge(BTN.A) || kEdge('KeyJ');
    s.cross = edge(BTN.B) || kEdge('KeyK');
    s.hook = edge(BTN.X) || kEdge('KeyL');
    s.upper = edge(BTN.Y) || kEdge('KeyI');
    s.slipL = edge(BTN.LB) || kEdge('KeyQ');
    s.slipR = edge(BTN.RB) || kEdge('KeyE');
    s.pause = edge(BTN.MENU) || kEdge('Escape', 'KeyP');
    s.camToggle = edge(BTN.VIEW) || kEdge('KeyC');
    s.confirm = edge(BTN.A) || kEdge('Enter', 'Space');
    s.back = edge(BTN.B) || kEdge('Escape', 'Backspace');
    s.mash = s.jab || s.cross || s.hook || s.upper || kEdge('Space');

    // Menu navigation with key-repeat style stick handling
    let dir = null;
    if (pad) {
      const ax = pad.axes[0] || 0, ay = pad.axes[1] || 0;
      if (ay < -0.6 || btns[BTN.UP]) dir = 'up';
      else if (ay > 0.6 || btns[BTN.DOWN]) dir = 'down';
      else if (ax < -0.6 || btns[BTN.LEFT]) dir = 'left';
      else if (ax > 0.6 || btns[BTN.RIGHT]) dir = 'right';
    }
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

    s.anyPress = kd.size > 0 || btns.some((b, i) => b && !prev[i]);
    s.disconnected = this.justDisconnected;
    this.justDisconnected = false;

    this.state = s;
    return s;
  }

  rumble(strong = 0.5, weak = 0.5, ms = 120) {
    const act = this.pad && this.pad.vibrationActuator;
    if (!act || !act.playEffect) return;
    act.playEffect('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak }).catch(() => {});
  }
}

function cap(s) { return s[0].toUpperCase() + s.slice(1); }

function emptyState() {
  return {
    moveX: 0, moveY: 0, block: false,
    jab: false, cross: false, hook: false, upper: false, slipL: false, slipR: false,
    pause: false, camToggle: false, confirm: false, back: false, mash: false,
    navUp: false, navDown: false, navLeft: false, navRight: false,
    anyPress: false, disconnected: false,
  };
}
