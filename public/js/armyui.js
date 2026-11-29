// Everything on screen for the Army game (game/army.js): the crosshair and
// sniper scope, both bases' health, the wave, your gun and ammo, hit markers
// and damage numbers, banners and sounds for its events, mouse aiming (click
// the game to lock the mouse), and its pause and results screens. Builds its
// own elements and styles, like dungeonui.js.
import { Menu, esc } from './ui.js';
import { GUNS, GUN_IDS } from './game/army.js';

const CSS = `
#ar-hud { position: fixed; inset: 0; pointer-events: none; font-weight: 800; text-shadow: 0 2px 0 #000; }
#ar-hud > * { z-index: 2; }
#ar-hud > .num { z-index: 0; }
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
#ar-hud .gun { position: absolute; right: 4%; bottom: 5vh; text-align: right; font-size: clamp(14px, 1.7vw, 26px); }
#ar-hud .gun .name { font-style: italic; font-weight: 900; }
#ar-hud .gun .ammo { letter-spacing: 0.1em; font-size: 1.1em; }
#ar-hud .gun .ammo .out { opacity: 0.3; }
#ar-hud .gun .reload { color: #ffd23f; height: 1.3em; }
#ar-hud .gun .others { font-size: 0.7em; opacity: 0.8; font-weight: 700; }
#ar-hud .gun .others b { opacity: 1; }
#ar-hud .help { position: absolute; left: 50%; top: calc(var(--safe-y, 4vh) + 8vh); transform: translateX(-50%); font-size: clamp(11px, 1.2vw, 17px); opacity: 0.85; white-space: nowrap; transition: opacity 1s; }
#ar-hud .mousehint { position: absolute; left: 50%; top: 62%; transform: translateX(-50%); background: #000a; border: 2px solid #ffd23f; border-radius: 8px; padding: 0.2em 0.7em; font-size: clamp(12px, 1.4vw, 20px); }
#ar-hud .num { position: absolute; transform: translate(-50%, -50%); font-size: clamp(14px, 1.6vw, 24px); font-weight: 900; white-space: nowrap; }
#ar-hud .num.head { color: #ffd23f; font-size: clamp(18px, 2.2vw, 32px); }
#ar-hud .shout { position: absolute; left: 50%; top: 40%; transform: translate(-50%, -50%); font-size: clamp(18px, 2.6vw, 38px); font-style: italic; font-weight: 900; color: #ffd23f; white-space: nowrap; }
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
  // Clicking the game locks the mouse to it, so moving the mouse aims.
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
      if (!this.active) return;
      if (!locked()) {
        const c = document.getElementById('game');
        try { const p = c && c.requestPointerLock && c.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch { /* not allowed here */ }
        return;
      }
      if (e.button === 0) { m.left = true; m.pressed = true; }
      if (e.button === 2) m.right = true;
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) m.left = false;
      if (e.button === 2) m.right = false;
    });
    window.addEventListener('contextmenu', (e) => { if (this.active) e.preventDefault(); });
    window.addEventListener('wheel', (e) => { if (this.active && locked()) m.wheel += Math.sign(e.deltaY); }, { passive: true });
    document.addEventListener('pointerlockchange', () => {
      if (!locked() && this.active) this.actions.pause();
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
    this.markerT = 0;
    this.shoutT = 0;
    this.lastShot = 0;
    this.lastBaseWarn = -99;
    const pad = this.input.pads.length > 0;
    this.hud.innerHTML = `
      <div class="scope"><div class="ring"></div><div class="dot"></div></div>
      <div class="cross"><i></i><i></i><i></i><i></i></div>
      <div class="marker"><i></i><i></i><i></i><i></i></div>
      <div class="shout hidden"></div>
      <div class="top">
        <div class="wave"></div>
        <div class="bases">
          <div class="row you"><span>YOUR BASE</span><div class="bar"><div class="fill"></div></div></div>
          <div class="row foe"><span>ENEMY ARMY</span><div class="bar"><div class="fill"></div></div></div>
        </div>
        <div class="score"></div>
      </div>
      <div class="gun"><div class="name"></div><div class="ammo"></div><div class="reload"></div><div class="others"></div></div>
      <div class="mousehint hidden">🖱 Click to aim with the mouse</div>
      <div class="help">${pad ? '🎮 Sticks aim · LT scope · RT / A shoot · X reload · LB / RB switch gun' : ''}${pad ? ' · ' : ''}⌨ WASD / mouse aim · Space / right-click scope · J / click shoot · R reload · Q / E switch gun</div>`;
    this.q = (sel) => this.hud.querySelector(sel);
    this.last = {};
  }

  set(el, key, html) {
    if (this.last[key] === html) return;
    this.last[key] = html;
    el.innerHTML = html;
  }

  update(dt = 1 / 60) {
    const g = this.game, sc = this.scene;
    if (!g) return;
    const sn = g.sniper, gun = GUNS[sn.gun];
    // Scope fades in over the plain crosshair
    const scope = Math.max(0, Math.min(1, (sn.zoomK - 0.45) / 0.4));
    this.q('.scope').style.opacity = String(scope);
    this.q('.cross').style.opacity = String(1 - scope);

    const wave = g.wave ? `WAVE ${g.wave} <small>of ${g.waves}</small>` : 'GET READY';
    this.set(this.q('.wave'), 'wave', `${wave}<br><small>${g.wave ? `Enemies left: ${g.foesLeft}` : 'Protect your base!'}</small>`);
    this.q('.you .fill').style.width = g.base[0] + '%';
    this.q('.you .fill').classList.toggle('low', g.base[0] < 30);
    this.q('.foe .fill').style.width = g.base[1] + '%';
    this.set(this.q('.score'), 'score', `🎯 ${g.stats.kills}<br><small>💀 ${g.stats.heads} headshots</small>`);

    this.set(this.q('.gun .name'), 'gun', `${gun.icon} ${gun.name}`);
    const n = sn.ammo[sn.gun];
    this.set(this.q('.gun .ammo'), 'ammo', `${'▮'.repeat(n)}<span class="out">${'▮'.repeat(gun.mag - n)}</span>`);
    const rl = sn.reloadT > 0 ? `Reloading ${'■'.repeat(Math.round((1 - sn.reloadT / gun.reload) * 8))}${'□'.repeat(8 - Math.round((1 - sn.reloadT / gun.reload) * 8))}` : '';
    this.set(this.q('.gun .reload'), 'reload', rl);
    this.set(this.q('.gun .others'), 'others', GUN_IDS.map((id) => (id === sn.gun ? `<b>${GUNS[id].icon}</b>` : GUNS[id].icon)).join(' '));

    const hint = this.q('.mousehint');
    hint.classList.toggle('hidden', !!document.pointerLockElement || this.input.pads.length > 0 || performance.now() - this.startT > 30000);

    // Hit marker and shout
    this.markerT = Math.max(0, this.markerT - dt);
    this.q('.marker').style.opacity = String(Math.min(1, this.markerT / 0.12));
    this.shoutT = Math.max(0, this.shoutT - dt);
    this.q('.shout').classList.toggle('hidden', this.shoutT <= 0);

    // Floating numbers
    for (const nm of this.nums) {
      nm.t += dt;
      const p = sc.project({ x: nm.x, y: nm.y + nm.t * 0.8, z: nm.z });
      nm.el.style.left = p.x + 'px';
      nm.el.style.top = p.y + 'px';
      nm.el.style.opacity = String(p.behind ? 0 : Math.max(0, 1 - nm.t / 0.9));
    }
    for (const nm of this.nums.filter((x) => x.t > 0.9)) nm.el.remove();
    this.nums = this.nums.filter((x) => x.t <= 0.9);

    const help = this.q('.help');
    if (help && performance.now() - this.startT > 25000) help.style.opacity = '0';
  }

  number(at, text, cls) {
    if (this.nums.length > 30) return;
    const el = document.createElement('div');
    el.className = 'num ' + cls;
    el.textContent = text;
    this.hud.appendChild(el);
    this.nums.push({ el, x: at.x, y: at.y + 0.4, z: at.z, t: 0 });
  }

  shout(text, t = 1.1) {
    const el = this.q('.shout');
    el.textContent = text;
    this.shoutT = t;
  }

  marker(kill) {
    const el = this.q('.marker');
    el.classList.toggle('kill', kill);
    this.markerT = 0.3;
  }

  // ---------------------------------------------------------------- events
  onEvent(e, g) {
    const { ui, sound, input } = this;
    const ok = sound.ok;
    switch (e.type) {
      case 'fire': {
        const big = e.gun === 'thunder' ? 1.5 : e.gun === 'rapid' ? 0.6 : 1;
        if (ok) {
          sound.noiseBurst({ freq: 700 / big, q: 0.5, dur: 0.12 + 0.12 * big, gain: 0.35 * big, type: 'lowpass' });
          sound.noiseBurst({ freq: 2400, q: 0.8, dur: 0.05, gain: 0.2 * big });
          sound.tone({ freq: 120 / big, endFreq: 40, dur: 0.15 + 0.1 * big, gain: 0.4 * big });
        }
        input.rumble(0.25 * big, 0.5, 70 + 50 * big);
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
        this.marker(!e.target.alive);
        this.number(e.at, String(e.dmg), e.head ? 'head' : '');
        if (ok) sound.tone({ freq: e.head ? 1500 : 900, endFreq: e.head ? 1800 : 700, dur: 0.06, gain: 0.08, type: 'triangle' });
        break;
      case 'kill':
        if (!e.byYou) break;
        if (e.target.def.tank) { this.shout('TANK DESTROYED!', 1.6); if (ok) sound.cheer(1); }
        else if (e.head) { this.shout('HEADSHOT!'); if (ok) sound.tone({ freq: 1200, endFreq: 1600, dur: 0.15, gain: 0.08, type: 'square' }); }
        break;
      case 'tankFire':
        if (ok) sound.noiseBurst({ freq: 160, q: 0.5, dur: 0.35, gain: 0.25, type: 'lowpass' });
        break;
      case 'explode':
        if (ok) sound.noiseBurst({ freq: 110, q: 0.4, dur: e.by === 'you' ? 0.9 : 0.6, gain: e.by === 'you' ? 0.7 : 0.35, type: 'lowpass' });
        if (e.by === 'you') input.rumble(0.8, 0.6, 220);
        break;
      case 'reload': if (ok) sound.tone({ freq: 500, endFreq: 350, dur: 0.06, gain: 0.08, type: 'square' }); break;
      case 'reloaded': if (ok) sound.tone({ freq: 800, endFreq: 1100, dur: 0.06, gain: 0.08, type: 'square' }); break;
      case 'swap': ui.popup(`${GUNS[e.gun].icon} ${GUNS[e.gun].name.toUpperCase()}`, 2); if (ok) sound.block(); break;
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
    const acc = r.shots ? Math.round(r.hits / r.shots * 100) : 0;
    const rows = [
      ['Gun', `${GUNS[g.sniper.gun].icon} ${esc(GUNS[g.sniper.gun].name)}`],
      ['Enemies defeated', r.kills],
      ['Headshots', r.heads],
      ['Tanks destroyed', r.tanks],
      ['Accuracy', `${acc}% (${r.hits} of ${r.shots})`],
      ['Longest shot', `${r.longest} m`],
      ['Base health left', `${r.base}%`],
    ];
    this.resultEl.querySelector('.stats').innerHTML = rows.map(([k, x]) => `<tr><td>${k}</td><td>${x}</td></tr>`).join('');
  }
}
