// Everything on screen for the Army game (game/army.js): for each sniper (2
// players: each half of the screen) the crosshair and scope, health, gun and
// ammo, hit markers and damage numbers; shared across the top, both bases'
// health and the wave. Also banners and sounds for its events, mouse aiming
// (double-click the game to lock the mouse), and its pause and results screens.
// Builds its own elements and styles, like dungeonui.js.
import { Menu, esc } from './ui.js';
import { GUNS, GUN_IDS } from './game/army.js';

// What each control scheme's keys do (see game/army.js).
const HELP = {
  pad: '🎮 Left stick walk · right stick aim · LT scope · RT / A shoot · X reload · LB / RB switch gun · Y tank',
  full: '⌨ WASD walk · double-click, then mouse / arrows aim · right-click / Space scope · click / J shoot · R reload · Q / E switch gun · T tank',
  left: '⌨ WASD walk · double-click, then mouse aim · right-click / Space scope · click / F shoot · R reload · Q / E switch gun · V tank',
  right: '⌨ Arrows walk · I J K L aim · U scope · O / Enter shoot · H reload · , / . switch gun · B tank',
};
const TANK_HELP = {
  pad: '🎮 Left stick drive · right stick aim · RT / A fire cannon · Y exit tank',
  full: '⌨ WASD drive · double-click, then mouse / arrows aim · click / J fire cannon · T exit tank',
  left: '⌨ WASD drive · double-click, then mouse aim · click / F fire cannon · V exit tank',
  right: '⌨ Arrows drive · I J K L aim · O / Enter fire cannon · B exit tank',
};

const CSS = `
#ar-hud { position: fixed; inset: 0; pointer-events: none; font-weight: 800; text-shadow: 0 2px 0 #000; }
#ar-hud > * { z-index: 2; }
#ar-hud > .num { z-index: 0; }
#ar-hud .pv { position: absolute; top: 0; bottom: 0; left: 0; width: 100%; overflow: hidden; }
#ar-hud .pv.half { width: 50%; }
#ar-hud .pv.half + .pv.half { left: 50%; border-left: 3px solid #000; }
#ar-hud .pv > * { z-index: 2; }
#ar-hud .pv .hurt { position: absolute; inset: 0; z-index: 1; opacity: 0; box-shadow: inset 0 0 12vmin 4vmin #d00; }
#ar-hud .pv .downmsg { position: absolute; left: 50%; top: 45%; transform: translate(-50%, -50%); text-align: center; font-size: clamp(18px, 2.6vw, 38px); font-style: italic; font-weight: 900; color: #ff6050; }
#ar-hud .pv .downmsg small { display: block; font-style: normal; font-weight: 700; color: #fff; font-size: 0.6em; }
#ar-hud .pv .hp { position: absolute; left: 4%; bottom: 5vh; width: min(30vw, 260px); font-size: clamp(12px, 1.4vw, 20px); }
#ar-hud .pv .hp .tag { font-style: italic; font-weight: 900; }
#ar-hud .pv .hp .fill { background: linear-gradient(#a0f0a0, #20a040); }
#ar-hud .pv .hp .fill.low { background: linear-gradient(#ffa090, #c02020); }
#ar-hud .pv .help { position: absolute; left: 50%; top: calc(var(--safe-y, 4vh) + 11vh); transform: translateX(-50%); font-size: clamp(10px, 1.1vw, 16px); opacity: 0.85; text-align: center; transition: opacity 1s; width: 94%; }
#ar-hud .scope { position: absolute; inset: 0; opacity: 0; z-index: 1;
  background: radial-gradient(circle at 50% 50%, transparent 0 38vmin, #000a 38.2vmin, #000 39vmin); }
#ar-hud .scope::before, #ar-hud .scope::after { content: ''; position: absolute; background: #000; }
#ar-hud .scope::before { left: 50%; top: 11vh; bottom: 11vh; width: 2px; transform: translateX(-1px); }
#ar-hud .scope::after { top: 50%; left: calc(50% - 39vmin); right: calc(50% - 39vmin); height: 2px; transform: translateY(-1px); }
#ar-hud .scope .dot { position: absolute; left: 50%; top: 50%; width: 6px; height: 6px; margin: -3px; border-radius: 50%; background: #ff2020; box-shadow: 0 0 6px #f00; }
#ar-hud .scope .ring { position: absolute; left: 50%; top: 50%; width: 10vmin; height: 10vmin; margin: -5vmin; border: 2px solid #0008; border-radius: 50%; }
#ar-hud .cross { position: absolute; left: 50%; top: 50%; width: 0; height: 0; }
#ar-hud .cross i { position: absolute; background: #fff; box-shadow: 0 0 2px #000, 0 0 2px #000; }
#ar-hud .cross i:nth-child(1) { left: -1px; top: -22px; width: 2px; height: 12px; }
#ar-hud .cross i:nth-child(2) { left: -1px; top: 10px; width: 2px; height: 12px; }
#ar-hud .cross i:nth-child(3) { top: -1px; left: -22px; height: 2px; width: 12px; }
#ar-hud .cross i:nth-child(4) { top: -1px; left: 10px; height: 2px; width: 12px; }
#ar-hud .marker { position: absolute; left: 50%; top: 50%; width: 0; height: 0; opacity: 0; transform: rotate(45deg); }
#ar-hud .marker i { position: absolute; background: #fff; box-shadow: 0 0 3px #000; }
#ar-hud .marker.kill i { background: #ff4040; }
#ar-hud .marker i:nth-child(1) { left: -1.5px; top: -18px; width: 3px; height: 10px; }
#ar-hud .marker i:nth-child(2) { left: -1.5px; top: 8px; width: 3px; height: 10px; }
#ar-hud .marker i:nth-child(3) { top: -1.5px; left: -18px; height: 3px; width: 10px; }
#ar-hud .marker i:nth-child(4) { top: -1.5px; left: 8px; height: 3px; width: 10px; }
#ar-hud .top { position: absolute; left: 4%; right: 4%; top: var(--safe-y, 4vh); display: flex; justify-content: space-between; align-items: flex-start; gap: 2vw; font-size: clamp(14px, 1.7vw, 26px); }
#ar-hud .wave { font-style: italic; font-weight: 900; font-size: clamp(16px, 2vw, 30px); }
#ar-hud .wave small { font-style: normal; font-weight: 700; opacity: 0.8; font-size: 0.75em; }
#ar-hud .bases { width: min(40vw, 560px); }
#ar-hud .bases .row { display: flex; align-items: center; gap: 0.6em; margin-bottom: 0.5vh; font-size: clamp(12px, 1.3vw, 19px); }
#ar-hud .bases .row span { width: 7.5em; text-align: right; }
#ar-hud .bases .bar { flex: 1; }
#ar-hud .bases .you .fill { background: linear-gradient(#8ab0ff, #2a50c0); }
#ar-hud .bases .foe .fill { background: linear-gradient(#ff9a8a, #b02a20); }
#ar-hud .score { text-align: right; }
#ar-hud .gun { position: absolute; right: 4%; bottom: 5vh; z-index: 3; text-align: right; font-size: clamp(14px, 1.7vw, 26px); }
#ar-hud .gun .name { font-style: italic; font-weight: 900; }
#ar-hud .gun .ammo { letter-spacing: 0.1em; font-size: 1.1em; }
#ar-hud .gun .ammo .out { opacity: 0.3; }
#ar-hud .gun .reload { color: #ffd23f; height: 1.3em; }
#ar-hud .gun .others { font-size: 0.7em; opacity: 0.8; font-weight: 700; }
#ar-hud .gun .others b { opacity: 1; }
#ar-hud .mousehint { position: absolute; left: 50%; top: 62%; transform: translateX(-50%); background: #000a; border: 2px solid #ffd23f; border-radius: 8px; padding: 0.2em 0.7em; font-size: clamp(12px, 1.4vw, 20px); }
#ar-hud .num { position: absolute; transform: translate(-50%, -50%); font-size: clamp(14px, 1.6vw, 24px); font-weight: 900; white-space: nowrap; }
#ar-hud .num.head { color: #ffd23f; font-size: clamp(18px, 2.2vw, 32px); }
#ar-hud .shout { position: absolute; left: 50%; top: 36%; transform: translate(-50%, -50%); font-size: clamp(18px, 2.6vw, 38px); font-style: italic; font-weight: 900; color: #ffd23f; white-space: nowrap; }
#ar-hud.two .top { font-size: clamp(12px, 1.4vw, 22px); }
#ar-hud.two .bases { width: min(30vw, 420px); }
#ar-result .stats td:first-child { text-align: left; }
#ar-result .method { font-size: clamp(16px, 2vw, 30px); font-weight: 700; opacity: 0.9; }
`;

const fmt = (s) => { s = Math.max(0, Math.floor(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export class ArmyUI {
  // ui: the shared UI (banners/popups); sound, input: effects and rumble.
  // actions: { pause, resume, retry, nextGun, quit } callbacks.
  constructor({ ui, sound, input, actions }) {
    this.ui = ui;
    this.sound = sound;
    this.input = input;
    this.actions = actions;
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);

    this.hud = document.createElement('div');
    this.hud.id = 'ar-hud';
    this.hud.className = 'hidden';
    const screen = (id, inner) => {
      const d = document.createElement('div');
      d.id = id;
      d.className = 'screen hidden';
      d.innerHTML = inner;
      return d;
    };
    this.pauseEl = screen('ar-pause', `<div class="panel"><h2>PAUSED</h2><div class="menu"></div></div>`);
    this.resultEl = screen('ar-result', `<div class="panel wide"><h2 class="title"></h2><div class="method"></div>
      <table class="stats"></table><div class="menu"></div></div>`);
    const before = document.getElementById('pad-status');
    for (const el of [this.hud, this.pauseEl, this.resultEl]) document.body.insertBefore(el, before);

    this.pauseMenu = new Menu(this.pauseEl.querySelector('.menu'), [
      { label: 'Resume', action: actions.resume },
      { label: 'Restart', action: actions.retry },
      { label: 'Quit to Menu', action: actions.quit },
    ], { onBack: actions.resume });
    this.resultMenu = new Menu(this.resultEl.querySelector('.menu'), [
      { label: 'Play Again', action: actions.retry },
      { label: () => `Try Another Gun: ${GUNS[actions.peekGun()].icon} ${GUNS[actions.peekGun()].name}`, action: actions.nextGun },
      { label: 'Menu', action: actions.quit },
    ]);
    this.nums = [];
    this.active = false;
    this.setupMouse();
  }

  // ---------------------------------------------------------------- mouse
  // Double-clicking the game locks the mouse to it, so moving the mouse aims;
  // double-clicking again frees it.
  // Escape (or anything that unlocks it) pauses.
  setupMouse() {
    const m = this.mouse = { dx: 0, dy: 0, left: false, right: false, pressed: false, wheel: 0 };
    const locked = () => !!document.pointerLockElement;
    window.addEventListener('mousemove', (e) => {
      if (!this.active || !locked()) return;
      m.dx += e.movementX || 0;
      m.dy += e.movementY || 0;
    });
    window.addEventListener('mousedown', (e) => {
      if (!this.active || !locked()) return;
      if (e.button === 0) { m.left = true; m.pressed = true; }
      if (e.button === 2) m.right = true;
    });
    // Double-click to aim with the mouse; double-click again to get the
    // pointer back without pausing. (Escape still pauses.)
    this.freeing = false;
    window.addEventListener('dblclick', () => {
      if (!this.active) return;
      if (locked()) {
        this.freeing = true;
        m.left = m.right = m.pressed = false;
        document.exitPointerLock();
        return;
      }
      const c = document.getElementById('game');
      try { const p = c && c.requestPointerLock && c.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch { /* not allowed here */ }
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) m.left = false;
      if (e.button === 2) m.right = false;
    });
    window.addEventListener('contextmenu', (e) => { if (this.active) e.preventDefault(); });
    window.addEventListener('wheel', (e) => { if (this.active && locked()) m.wheel += Math.sign(e.deltaY); }, { passive: true });
    document.addEventListener('pointerlockchange', () => {
      if (!locked() && this.active && !this.freeing) this.actions.pause();
      if (!locked()) this.freeing = false;
    });
  }

  resetMouse() {
    Object.assign(this.mouse, { dx: 0, dy: 0, left: false, right: false, pressed: false, wheel: 0 });
  }

  show(screen) {
    const was = this.active;
    this.active = screen === 'army';
    if (was && !this.active && document.pointerLockElement) document.exitPointerLock();
    if (this.active !== was) this.resetMouse();
    this.hud.classList.toggle('hidden', screen !== 'army' && screen !== 'armyPause');
    if (screen === 'armyPause') { this.pauseMenu.index = 0; this.pauseMenu.render(); }
    if (screen === 'armyResult') { this.resultMenu.index = 0; this.resultMenu.render(); }
  }

  // ---------------------------------------------------------------- HUD
  start(game, scene) {
    this.game = game;
    this.scene = scene;
    this.startT = performance.now();
    for (const n of this.nums) n.el.remove();
    this.nums = [];
    this.lastShot = 0;
    this.lastBaseWarn = -99;
    const two = game.snipers.length > 1;
    this.hud.classList.toggle('two', two);
    this.hud.innerHTML = `
      ${game.snipers.map((sn) => `
      <div class="pv${two ? ' half' : ''}">
        <div class="hurt"></div>
        <div class="scope"><div class="ring"></div><div class="dot"></div></div>
        <div class="cross"><i></i><i></i><i></i><i></i></div>
        <div class="marker"><i></i><i></i><i></i><i></i></div>
        <div class="shout hidden"></div>
        <div class="downmsg hidden"></div>
        <div class="hp"><div class="tag" style="color:#${two ? sn.look.cloth.toString(16).padStart(6, '0') : 'fff'}">${two ? esc(sn.name) : '❤'}</div><div class="bar"><div class="fill"></div></div></div>
        <div class="gun"><div class="name"></div><div class="ammo"></div><div class="reload"></div><div class="others"></div></div>
        <div class="help"></div>
      </div>`).join('')}
      <div class="top">
        <div class="wave"></div>
        <div class="bases">
          <div class="row you"><span>YOUR BASE</span><div class="bar"><div class="fill"></div></div></div>
          <div class="row foe"><span>ENEMY ARMY</span><div class="bar"><div class="fill"></div></div></div>
        </div>
        <div class="score"></div>
      </div>
      <div class="mousehint hidden">🖱 Double-click to aim with the mouse</div>`;
    this.q = (sel) => this.hud.querySelector(sel);
    // Each sniper's panel: its elements, and its marker / shout timers.
    this.pvs = [...this.hud.querySelectorAll('.pv')].map((el) => {
      const q = (sel) => el.querySelector(sel);
      return { el, q, markerT: 0, shoutT: 0, hurtT: 0, last: {} };
    });
    this.last = {};
  }

  set(el, key, html, last = this.last) {
    if (last[key] === html) return;
    last[key] = html;
    el.innerHTML = html;
  }

  update(dt = 1 / 60) {
    const g = this.game, sc = this.scene;
    if (!g) return;
    const two = g.snipers.length > 1;
    const wave = g.wave ? `WAVE ${g.wave} <small>of ${g.waves}</small>` : 'GET READY';
    this.set(this.q('.wave'), 'wave', `${wave}<br><small>${g.wave ? `Enemies left: ${g.foesLeft}` : 'Protect your base!'}</small>`);
    this.q('.you .fill').style.width = g.base[0] + '%';
    this.q('.you .fill').classList.toggle('low', g.base[0] < 30);
    this.q('.foe .fill').style.width = g.base[1] + '%';
    this.set(this.q('.score'), 'score', two
      ? g.snipers.map((sn) => `${esc(sn.name)} 🎯 ${sn.stats.kills}`).join('<br>')
      : `🎯 ${g.stats.kills}<br><small>💀 ${g.stats.heads} headshots</small>`);

    g.snipers.forEach((sn, i) => {
      const pv = this.pvs[i], q = pv.q, gun = GUNS[sn.gun];
      // Which keys to use (it changes as controllers connect).
      const keys = g.scheme(sn);
      this.set(q('.help'), 'help', sn.inTank ? TANK_HELP[keys] : !two && keys === 'full' && this.input.pads.length ? `${HELP.pad}<br>${HELP.full}` : HELP[keys], pv.last);
      // Scope fades in over the plain crosshair
      const scope = Math.max(0, Math.min(1, (sn.zoomK - 0.45) / 0.4));
      q('.scope').style.opacity = String(scope);
      q('.cross').style.opacity = String(sn.alive ? 1 - scope : 0);
      this.set(q('.gun .name'), 'gun', sn.inTank ? '🛡 Tank Cannon' : `${gun.icon} ${gun.name}`, pv.last);
      const n = sn.ammo[sn.gun];
      this.set(q('.gun .ammo'), 'ammo', sn.inTank ? (sn.cd > 0 ? 'RELOADING' : 'READY') : `${'▮'.repeat(n)}<span class="out">${'▮'.repeat(gun.mag - n)}</span>`, pv.last);
      const k = Math.round((1 - sn.reloadT / gun.reload) * 8);
      this.set(q('.gun .reload'), 'reload', sn.inTank ? (sn.cd > 0 ? `${sn.cd.toFixed(1)}s` : '') : sn.reloadT > 0 ? `Reloading ${'■'.repeat(k)}${'□'.repeat(8 - k)}` : '', pv.last);
      this.set(q('.gun .others'), 'others', sn.inTank ? 'EXPLOSIVE SHELL' : GUN_IDS.map((id) => (id === sn.gun ? `<b>${GUNS[id].icon}</b>` : GUNS[id].icon)).join(' '), pv.last);
      // Health
      const fill = q('.hp .fill');
      fill.style.width = (sn.hp / sn.maxHp) * 100 + '%';
      fill.classList.toggle('low', sn.hp < 35);
      pv.hurtT = Math.max(0, pv.hurtT - dt);
      q('.hurt').style.opacity = String(sn.alive ? Math.min(0.8, pv.hurtT * 2 + Math.max(0, 0.35 - sn.hp / sn.maxHp)) : 0.6);
      const dm = q('.downmsg');
      dm.classList.toggle('hidden', sn.alive || g.over);
      if (!sn.alive) this.set(dm, 'down', `YOU'RE DOWN!<small>Back on the tower in ${Math.max(1, Math.ceil(sn.downT))}</small>`, pv.last);
      // Hit marker and shout
      pv.markerT = Math.max(0, pv.markerT - dt);
      q('.marker').style.opacity = String(Math.min(1, pv.markerT / 0.12));
      pv.shoutT = Math.max(0, pv.shoutT - dt);
      q('.shout').classList.toggle('hidden', pv.shoutT <= 0);
    });

    const mouseUser = g.snipers.some((sn) => g.usesMouse(sn));
    const hint = this.q('.mousehint');
    hint.classList.toggle('hidden', !mouseUser || !!document.pointerLockElement || (!two && this.input.pads.length > 0) || performance.now() - this.startT > 30000);

    // Floating numbers
    for (const nm of this.nums) {
      nm.t += dt;
      const p = sc.project({ x: nm.x, y: nm.y + nm.t * 0.8, z: nm.z }, nm.view);
      nm.el.style.left = p.x + 'px';
      nm.el.style.top = p.y + 'px';
      nm.el.style.opacity = String(p.behind ? 0 : Math.max(0, 1 - nm.t / 0.9));
    }
    for (const nm of this.nums.filter((x) => x.t > 0.9)) nm.el.remove();
    this.nums = this.nums.filter((x) => x.t <= 0.9);

    if (performance.now() - this.startT > 25000) for (const pv of this.pvs) pv.q('.help').style.opacity = '0';
  }

  // view: which sniper's half to show it in.
  number(at, text, cls, view = 0) {
    if (this.nums.length > 30) return;
    const el = document.createElement('div');
    el.className = 'num ' + cls;
    el.textContent = text;
    this.hud.appendChild(el);
    this.nums.push({ el, x: at.x, y: at.y + 0.4, z: at.z, t: 0, view });
  }

  shout(text, t = 1.1, view = 0) {
    const pv = this.pvs[view];
    if (!pv) return;
    pv.q('.shout').textContent = text;
    pv.shoutT = t;
  }

  marker(kill, view = 0) {
    const pv = this.pvs[view];
    if (!pv) return;
    pv.q('.marker').classList.toggle('kill', kill);
    pv.markerT = 0.3;
  }

  // ---------------------------------------------------------------- events
  onEvent(e, g) {
    const { ui, sound, input } = this;
    const ok = sound.ok;
    const sn = e.sniper || e.by || null;
    const view = sn && sn.isSniper ? sn.index : 0;
    const slot = sn && sn.isSniper ? sn.slot : null;
    switch (e.type) {
      case 'fire': {
        const big = e.gun === 'thunder' ? 1.5 : e.gun === 'rapid' ? 0.6 : 1;
        if (ok) {
          sound.noiseBurst({ freq: 700 / big, q: 0.5, dur: 0.12 + 0.12 * big, gain: 0.35 * big, type: 'lowpass' });
          sound.noiseBurst({ freq: 2400, q: 0.8, dur: 0.05, gain: 0.2 * big });
          sound.tone({ freq: 120 / big, endFreq: 40, dur: 0.15 + 0.1 * big, gain: 0.4 * big });
        }
        input.rumble(0.25 * big, 0.5, 70 + 50 * big, slot);
        break;
      }
      case 'tracer': {
        // Distant gunfire, not too much of it at once
        const now = performance.now();
        if (ok && now - this.lastShot > 70) {
          this.lastShot = now;
          sound.noiseBurst({ freq: 1500 + Math.random() * 800, q: 1, dur: 0.04, gain: 0.035 });
        }
        break;
      }
      case 'hit':
        if (!e.byYou) break;
        this.marker(!e.target.alive, view);
        this.number(e.at, String(e.dmg), e.head ? 'head' : '', view);
        if (ok) sound.tone({ freq: e.head ? 1500 : 900, endFreq: e.head ? 1800 : 700, dur: 0.06, gain: 0.08, type: 'triangle' });
        break;
      case 'kill':
        if (!e.byYou) break;
        if (e.target.def.tank) { this.shout('TANK DESTROYED!', 1.6, view); if (ok) sound.cheer(1); }
        else if (e.head) { this.shout('HEADSHOT!', 1.1, view); if (ok) sound.tone({ freq: 1200, endFreq: 1600, dur: 0.15, gain: 0.08, type: 'square' }); }
        break;
      case 'hurt': {
        const pv = this.pvs[view];
        if (pv) pv.hurtT = 0.35;
        input.rumble(0.5, 0.3, 120, slot);
        if (ok) sound.noiseBurst({ freq: 400, q: 0.7, dur: 0.08, gain: 0.15 });
        break;
      }
      case 'down':
        input.rumble(1, 0.8, 400, slot);
        if (ok) sound.tone({ freq: 300, endFreq: 90, dur: 0.5, gain: 0.15, type: 'sawtooth' });
        break;
      case 'respawn': this.shout('BACK ON THE TOWER', 1.4, view); break;
      case 'tankFire':
        if (ok) sound.noiseBurst({ freq: 160, q: 0.5, dur: 0.35, gain: 0.25, type: 'lowpass' });
        break;
      case 'cannonFire':
        if (ok) sound.noiseBurst({ freq: 100, q: 0.45, dur: 0.5, gain: 0.5, type: 'lowpass' });
        input.rumble(0.75, 0.6, 180, slot);
        break;
      case 'tank':
        this.shout(e.entered ? 'TANK READY' : 'ON FOOT', 1, view);
        if (ok) sound.block();
        break;
      case 'explode': {
        const mine = e.by && e.by.isSniper;
        if (ok) sound.noiseBurst({ freq: 110, q: 0.4, dur: mine ? 0.9 : 0.6, gain: mine ? 0.7 : 0.35, type: 'lowpass' });
        if (mine) input.rumble(0.8, 0.6, 220, e.by.slot);
        break;
      }
      case 'reload': if (ok) sound.tone({ freq: 500, endFreq: 350, dur: 0.06, gain: 0.08, type: 'square' }); break;
      case 'reloaded': if (ok) sound.tone({ freq: 800, endFreq: 1100, dur: 0.06, gain: 0.08, type: 'square' }); break;
      case 'swap':
        if (g.snipers.length > 1) this.shout(`${GUNS[e.gun].icon} ${GUNS[e.gun].name.toUpperCase()}`, 1.6, view);
        else ui.popup(`${GUNS[e.gun].icon} ${GUNS[e.gun].name.toUpperCase()}`, 2);
        if (ok) sound.block();
        break;
      case 'wave':
        ui.flash(`WAVE ${e.wave}`, e.wave === e.waves ? 'The final attack!' : e.tanks ? `Look out: ${e.tanks > 1 ? `${e.tanks} tanks` : 'a tank'} this wave!` : 'Here they come!', 1800, 'fight');
        if (ok) sound.bell(1);
        break;
      case 'tankComing': ui.popup('TANK!', 2, 'counter'); break;
      case 'baseHit': {
        // An enemy got through to your base
        const now = performance.now();
        if (now - this.lastBaseWarn > 2500) { this.lastBaseWarn = now; ui.popup('YOUR BASE IS UNDER ATTACK!', 0, 'counter'); }
        input.rumble(0.6, 0.4, 200);
        if (ok) sound.noiseBurst({ freq: 200, q: 0.5, dur: 0.3, gain: 0.3 });
        break;
      }
      case 'win': ui.flash('VICTORY!', 'The enemy army is beaten!', 2600, 'fight'); if (ok) { sound.bell(3); sound.cheer(2); } break;
      case 'lose': ui.flash('BASE LOST', 'The enemy broke through', 2600, ''); if (ok) sound.bell(2); break;
      default: break;
    }
  }

  showResult(g) {
    const r = g.result;
    const title = this.resultEl.querySelector('.title');
    title.textContent = r.won ? 'VICTORY!' : 'BASE LOST';
    title.className = 'title ' + (r.won ? 'win' : 'lose');
    this.resultEl.querySelector('.method').textContent = r.won
      ? `You beat all ${g.waves} waves in ${fmt(r.time)}!`
      : `You held out until wave ${r.wave} of ${g.waves} · ${fmt(r.time)}`;
    // One column per player
    const ps = r.players;
    const acc = (p) => (p.shots ? Math.round(p.hits / p.shots * 100) : 0);
    const rows = [
      ['Gun', (p) => `${GUNS[p.gun].icon} ${esc(GUNS[p.gun].name)}`],
      ['Enemies defeated', (p) => p.kills],
      ['Headshots', (p) => p.heads],
      ['Tanks destroyed', (p) => p.tanks],
      ['Accuracy', (p) => `${acc(p)}% (${p.hits} of ${p.shots})`],
      ['Longest shot', (p) => `${p.longest} m`],
      ['Times down', (p) => p.downs],
    ];
    const head = ps.length > 1 ? `<tr><td></td>${ps.map((p) => `<td><b>${esc(p.name)}</b></td>`).join('')}</tr>` : '';
    this.resultEl.querySelector('.stats').innerHTML = head
      + rows.map(([k, f]) => `<tr><td>${k}</td>${ps.map((p) => `<td>${f(p)}</td>`).join('')}</tr>`).join('')
      + `<tr><td>Base health left</td><td colspan="${ps.length}">${r.base}%</td></tr>`;
  }
}
