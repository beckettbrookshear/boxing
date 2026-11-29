// Everything on screen for the Mega Mix world (game/world.js): your health and
// gear, the four trophies, where you are, a minimap of the islands, the
// "press Y" prompt for the jet and landmarks, the jet's flight readouts,
// floating damage numbers, banners and sounds, and the pause menu.
import { Menu, esc } from './ui.js';
import { GEAR, LANDMARKS, ISLANDS, TROPHY_KINDS, MELEE, WORLD_R, groundAt } from './game/world.js';
import { RANGED } from './game/dungeon.js';

const CSS = `
#wd-hud { position: fixed; inset: 0; pointer-events: none; font-weight: 800; text-shadow: 0 2px 0 #000; }
#wd-hud .top { position: absolute; left: 4%; top: var(--safe-y, 4vh); font-size: clamp(14px, 1.7vw, 26px); }
#wd-hud .top .place { font-style: italic; font-weight: 900; font-size: clamp(16px, 2vw, 30px); }
#wd-hud .trophies { margin-top: 0.5vh; display: flex; gap: 0.35em; font-size: clamp(18px, 2.4vw, 34px); }
#wd-hud .trophies span { background: #0008; border: 2px solid #fff3; border-radius: 10px; padding: 0.05em 0.25em; opacity: 0.4; filter: grayscale(1); }
#wd-hud .trophies span.won { opacity: 1; filter: none; border-color: #ffd23f; box-shadow: 0 0 10px #ffd23f88; }
#wd-hud .card { position: absolute; left: 4%; bottom: 5vh; width: min(32vw, 400px); }
#wd-hud .card .bar { margin-top: 0.5vh; }
#wd-hud .card .gear { display: flex; gap: 0.6em; margin-top: 0.7vh; font-size: clamp(12px, 1.35vw, 20px); }
#wd-hud .card .gear span { background: #0008; border: 2px solid #fff4; border-radius: 6px; padding: 0.15em 0.45em; white-space: nowrap; }
#wd-hud .card .fly { font-size: clamp(12px, 1.4vw, 20px); margin-top: 0.6vh; }
#wd-hud .card .state { font-size: clamp(13px, 1.6vw, 24px); color: var(--gold, #ffd23f); font-style: italic; }
#wd-hud .card .down { color: #ff6060; font-size: clamp(13px, 1.5vw, 22px); }
#wd-hud .warn { position: absolute; left: 50%; top: 30%; transform: translateX(-50%); font-size: clamp(20px, 3vw, 44px); font-style: italic; font-weight: 900;
  color: #ff5050; animation: pulse 0.3s infinite alternate; white-space: nowrap; }
#wd-hud .map { position: absolute; right: 3%; bottom: 5vh; width: min(22vw, 240px); height: min(22vw, 240px); border-radius: 50%; border: 3px solid #fff8; background: #1a5a8acc; box-shadow: 0 0 12px #0008; }
#wd-hud .prompt { position: absolute; transform: translate(-50%, -100%); background: #000b; border: 2px solid #ffd23f; border-radius: 8px;
  padding: 0.25em 0.7em; font-size: clamp(13px, 1.5vw, 22px); white-space: nowrap; }
#wd-hud .prompt b { color: #ffd23f; }
#wd-hud .num { position: absolute; transform: translate(-50%, -50%); font-size: clamp(14px, 1.6vw, 24px); font-weight: 900; white-space: nowrap; }
#wd-hud .num.hurt { color: #ff4040; }
#wd-hud .num.big { color: #ffd23f; font-size: clamp(18px, 2.2vw, 32px); }
#wd-hud .help { position: absolute; left: 50%; bottom: 1.6vh; transform: translateX(-50%); font-size: clamp(11px, 1.2vw, 17px); opacity: 0.85; white-space: nowrap; }
`;

const hex = (n) => '#' + n.toString(16).padStart(6, '0');

export class WorldUI {
  // ui: the shared UI (banners/popups); sound, input: effects and rumble.
  // actions: { resume, quit } callbacks.
  constructor({ ui, sound, input, actions }) {
    this.ui = ui;
    this.sound = sound;
    this.input = input;
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    this.hud = document.createElement('div');
    this.hud.id = 'wd-hud';
    this.hud.className = 'hidden';
    this.pauseEl = document.createElement('div');
    this.pauseEl.id = 'wd-pause';
    this.pauseEl.className = 'screen hidden';
    this.pauseEl.innerHTML = `<div class="panel"><h2>PAUSED</h2><div class="trophy-list"></div><div class="menu"></div></div>`;
    const before = document.getElementById('pad-status');
    for (const el of [this.hud, this.pauseEl]) document.body.insertBefore(el, before);
    this.pauseMenu = new Menu(this.pauseEl.querySelector('.menu'), [
      { label: 'Resume', action: actions.resume },
      { label: 'Quit to Menu', action: actions.quit },
    ], { onBack: actions.resume });
    this.nums = [];
  }

  show(screen) {
    this.hud.classList.toggle('hidden', screen !== 'world' && screen !== 'worldPause');
    if (screen === 'worldPause') {
      this.pauseMenu.index = 0;
      this.pauseMenu.render();
      const w = this.world;
      this.pauseEl.querySelector('.trophy-list').innerHTML = w ? LANDMARKS.map((l) =>
        `<div>${w.trophies[l.kind] ? '🏆' : '⬜'} ${l.icon} <b>${esc(l.name)}</b>: ${esc(l.goal)}</div>`).join('') : '';
    }
  }

  start(world, scene) {
    this.world = world;
    this.scene = scene;
    for (const n of this.nums) n.el.remove();
    this.nums = [];
    this.hud.innerHTML = `
      <div class="top"><div class="place"></div><div class="trophies">${LANDMARKS.map((l) => `<span data-k="${l.kind}">${l.icon}</span>`).join('')}</div></div>
      <div class="warn hidden"></div>
      <div class="card"><div class="bar hp"><div class="fill"></div></div>
        <div class="gear"><span class="melee"></span><span class="ranged"></span></div>
        <div class="fly hidden"></div><div class="state hidden"></div><div class="down hidden"></div></div>
      <canvas class="map" width="240" height="240"></canvas>
      <div class="prompt hidden"></div>
      <div class="help"></div>`;
    this.q = (sel) => this.hud.querySelector(sel);
    this.map = this.q('.map').getContext('2d');
    this.last = {};
  }

  set(el, key, html) {
    if (this.last[key] === html) return;
    this.last[key] = html;
    el.innerHTML = html;
  }

  update(dt = 1 / 60) {
    const w = this.world, sc = this.scene;
    if (!w) return;
    const h = w.hero, j = w.jet;
    const g = groundAt(h.inJet ? j.x : h.x, h.inJet ? j.z : h.z);
    this.set(this.q('.place'), 'place', g.island ? esc(g.island.name) : 'Over the sea');
    for (const el of this.hud.querySelectorAll('.trophies span')) el.classList.toggle('won', !!w.trophies[el.dataset.k]);

    // Health and gear (on foot), or the jet's readouts
    const fill = this.q('.hp .fill');
    const pct = Math.max(0, h.hp) / h.maxHp * 100;
    fill.style.width = pct + '%';
    fill.classList.toggle('low', pct < 30);
    const m = MELEE[h.melee], r = h.ranged ? RANGED[h.ranged] : null;
    this.set(this.q('.melee'), 'm', `${m.icon} ${m.name}`);
    this.set(this.q('.ranged'), 'r', r ? `${r.icon} ${r.name} ×${h.arrows}` : '🏹 No bow yet');
    const fly = this.q('.fly'), st = this.q('.state');
    fly.classList.toggle('hidden', !h.inJet);
    if (h.inJet) this.set(fly, 'fly', `✈️ Height ${Math.max(0, Math.round(j.agl))} m · Speed ${Math.round(j.speed * 3.6)} km/h · ${j.spool > 0.05 ? '🔥' : '💤'} Engines: Y / I`);
    st.classList.toggle('hidden', !h.inJet || !j.status);
    if (h.inJet && j.status) this.set(st, 'st', j.status);
    const down = this.q('.down');
    down.classList.toggle('hidden', h.alive);
    if (!h.alive) this.set(down, 'down', `Knocked out · back home in ${Math.max(0, 3 - h.deadT).toFixed(1)}s`);
    const warn = this.q('.warn');
    warn.classList.toggle('hidden', !h.inJet || !j.warn);
    if (h.inJet && j.warn) this.set(warn, 'warn', j.warn);

    // "Press Y" prompt
    const pr = this.q('.prompt');
    const use = h.alive && !h.inJet ? h.use : null;
    pr.classList.toggle('hidden', !use);
    if (use) {
      const p = sc.project({ x: use.x, y: 4.5, z: use.z });
      pr.style.left = p.x + 'px';
      pr.style.top = p.y + 'px';
      const won = use.kind === 'mission' && w.trophies[use.landmark.kind] ? ' <small>(🏆 won, play again?)</small>' : '';
      this.set(pr, 'pr', `<b>Y / I</b>: ${esc(use.label)}${won}`);
    }
    this.set(this.q('.help'), 'help', h.inJet
      ? '🎮 Stick steer (up = climb) · A guns · LT/RT boost · Y engines (landed: get out) · ⌨ WASD · J · Space · I'
      : '🎮 A punch / swing · X bow · B roll · Y use · ⌨ WASD · J · L · K · I');

    this.drawMap();

    // Floating numbers
    for (const n of this.nums) {
      n.t += dt;
      const p = sc.project({ x: n.x, y: n.y + n.t * 1.2, z: n.z });
      n.el.style.left = p.x + 'px';
      n.el.style.top = p.y + 'px';
      n.el.style.opacity = String(Math.max(0, 1 - n.t / 0.9));
    }
    for (const n of this.nums.filter((x) => x.t > 0.9)) n.el.remove();
    this.nums = this.nums.filter((x) => x.t <= 0.9);
  }

  // North-up map of the whole world: islands, landmarks (gold once won), the
  // jet and you.
  drawMap() {
    const c = this.map, w = this.world, S = 240, k = (S / 2 - 8) / (WORLD_R * 0.75);
    const X = (x) => S / 2 + x * k, Z = (z) => S / 2 + z * k;
    c.clearRect(0, 0, S, S);
    for (const is of ISLANDS) {
      c.fillStyle = '#e8d49a'; c.beginPath(); c.arc(X(is.x), Z(is.z), Math.max(3, is.r * k), 0, 7); c.fill();
      c.fillStyle = '#5a9a42'; c.beginPath(); c.arc(X(is.x), Z(is.z), Math.max(2, (is.r - 4) * k), 0, 7); c.fill();
    }
    c.font = '18px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const l of LANDMARKS) {
      if (w.trophies[l.kind]) { c.fillStyle = '#ffd23f'; c.beginPath(); c.arc(X(l.x), Z(l.z), 12, 0, 7); c.fill(); }
      c.fillText(l.icon, X(l.x), Z(l.z));
    }
    const j = w.jet, h = w.hero;
    if (j.alive && !h.inJet) { c.fillStyle = '#ffffff'; c.fillText('✈', X(j.x), Z(j.z)); }
    // You: an arrow pointing where you're heading
    const px = h.inJet ? j.x : h.x, pz = h.inJet ? j.z : h.z;
    const ang = h.inJet ? Math.atan2(Math.cos(j.yaw), Math.sin(j.yaw)) : h.face;
    c.save();
    c.translate(X(px), Z(pz));
    c.rotate(ang);
    c.fillStyle = '#ff3b2f'; c.strokeStyle = '#fff'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(9, 0); c.lineTo(-6, -6); c.lineTo(-3, 0); c.lineTo(-6, 6); c.closePath(); c.fill(); c.stroke();
    c.restore();
  }

  number(at, text, cls, y = 3.4) {
    if (this.nums.length > 40) return;
    const el = document.createElement('div');
    el.className = 'num ' + cls;
    el.textContent = text;
    this.hud.appendChild(el);
    this.nums.push({ el, x: at.x + (Math.random() - 0.5) * 0.4, y, z: at.z, t: 0 });
  }

  // Banners, sounds and rumble for world events.
  onEvent(e, w) {
    const { ui, sound, input } = this;
    const ok = sound.ok;
    switch (e.type) {
      case 'swing': if (ok) sound.noiseBurst({ freq: e.weapon === 'fists' ? 900 : 1400, q: 0.7, dur: 0.07, gain: 0.1 }); if (e.hit && ok && e.weapon === 'fists') sound.punch(e.big ? 0.9 : 0.5); break;
      case 'shoot': if (ok) sound.tone({ freq: 700, endFreq: 300, dur: 0.08, gain: 0.08, type: 'triangle' }); break;
      case 'mobShoot': if (ok) sound.noiseBurst({ freq: e.mob.kind === 'soldier' ? 1200 : 500, q: 0.8, dur: 0.05, gain: 0.05 }); break;
      case 'hit':
        this.number({ x: e.target.x, z: e.target.z }, String(e.dmg), e.dmg >= 15 ? 'big' : '');
        if (ok && e.by) sound.punch(0.3);
        input.rumble(0.1, 0.25, 40);
        break;
      case 'heroHit': this.number(e.at, '-' + e.dmg, 'hurt', 3.8); if (ok) sound.punch(0.7); input.rumble(0.6, 0.6, 140); break;
      case 'kill': if (ok) sound.tone({ freq: 220, endFreq: 90, dur: 0.18, gain: 0.08, type: 'square' }); break;
      case 'roll': if (ok) sound.whoosh(); break;
      case 'nope': ui.popup(e.why === 'bow' ? 'NO BOW YET: FIND A CHEST!' : 'NO ARROWS!', 0, 'counter'); break;
      case 'chest': {
        const g = GEAR[e.gear];
        ui.popup(e.gear === 'arrows' ? '+20 ARROWS!' : `${g.icon} ${g.name.toUpperCase()}!`, 0);
        if (ok) sound.powerReady();
        break;
      }
      case 'collect': if (ok) sound.tone({ freq: 600, endFreq: 900, dur: 0.1, gain: 0.08 }); ui.popup(e.item.type === 'food' ? '+ HEALTH' : `+${e.item.n} ARROWS`, 0); break;
      case 'heroDown': ui.popup('KNOCKED OUT!', 0, 'counter'); input.rumble(1, 1, 400); break;
      case 'board': ui.popup('ENGINES ON: PULL BACK TO TAKE OFF', 0); if (ok) sound.tone({ freq: 80, endFreq: 220, dur: 1.2, gain: 0.12, type: 'sawtooth' }); break;
      case 'getOut': ui.popup('ON FOOT', 0); break;
      case 'engine':
        ui.popup(e.on ? 'ENGINES ON' : 'ENGINES OFF', 0);
        if (ok) sound.tone({ freq: e.on ? 80 : 220, endFreq: e.on ? 220 : 60, dur: e.on ? 1.2 : 0.6, gain: 0.12, type: 'sawtooth' });
        break;
      case 'gun': if (ok && Math.random() < 0.5) sound.noiseBurst({ freq: 900, q: 0.8, dur: 0.04, gain: 0.1 }); break;
      case 'landed': ui.popup('LANDED!', 0); if (ok) sound.noiseBurst({ freq: 200, q: 0.5, dur: 0.3, gain: 0.3, type: 'lowpass' }); input.rumble(0.4, 0.3, 150); break;
      case 'takeoff': if (!w.jet.landed) ui.popup('TAKE OFF!', 0); break;
      case 'jetCrash':
        ui.popup(e.how === 'splash' ? 'SPLASH! BACK HOME…' : 'CRASHED! BACK HOME…', 0, 'counter');
        if (ok) sound.noiseBurst({ freq: 120, q: 0.4, dur: 1.1, gain: 0.9, type: 'lowpass' });
        input.rumble(1, 1, 500);
        break;
      case 'jetBack': ui.popup('YOUR JET IS BACK ON THE RUNWAY', 0); break;
      case 'trophy': {
        const l = LANDMARKS.find((x) => x.kind === e.kind);
        ui.flash(e.first ? `${l.icon} TROPHY WON!` : `${l.icon} WON AGAIN!`, `${e.count} of ${TROPHY_KINDS.length} trophies`, 2600, 'fight');
        if (ok) { sound.bell(2); sound.cheer(1.5); }
        break;
      }
      case 'missionLost': ui.flash('NOT THIS TIME', 'Try the landmark again whenever you like', 2200); break;
      case 'allTrophies':
        setTimeout(() => ui.flash('🏆 ALL FOUR TROPHIES! 🏆', 'You conquered the whole world!', 4000, 'fight'), 2800);
        if (ok) setTimeout(() => { sound.bell(3); sound.cheer(3); }, 2800);
        break;
      default: break;
    }
  }
}
