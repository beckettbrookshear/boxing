// Everything on screen for the Mega Mix world (game/world.js): your health and
// gear, the four trophies, where you are, a minimap of the islands, the
// "press Y" prompt for the jet and landmarks, the jet's flight readouts,
// floating damage numbers, banners and sounds, and the pause menu.
import { Menu, esc } from './ui.js';
import { GEAR, LANDMARKS, BADGES, ISLANDS, LAKES, TROPHY_KINDS, MELEE, RANGED, CAMP_IDS, WORLD_R, coastR, groundAt } from './game/world.js';

const CSS = `
#wd-hud { position: fixed; inset: 0; pointer-events: none; font-weight: 800; text-shadow: 0 2px 0 #000; }
#wd-hud .top { position: absolute; left: 4%; top: var(--safe-y, 4vh); font-size: clamp(14px, 1.7vw, 26px); }
#wd-hud .top .place { font-style: italic; font-weight: 900; font-size: clamp(16px, 2vw, 30px); }
#wd-hud .top .citizen { margin-top: 0.4vh; max-width: 46vw; color: #ffe9a0; text-shadow: 0 2px 0 #000; }
#wd-hud .top .citizen .task { color: #fff; font-size: 0.9em; }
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
#wd-hud .stats { margin-top: 0.5vh; font-size: clamp(13px, 1.5vw, 22px); }
#wd-hud .quests { margin-top: 0.8vh; font-size: clamp(12px, 1.3vw, 19px); max-width: 36vw; }
#wd-hud .quests div { background: #0007; border-left: 4px solid #ffd23f; padding: 0.15em 0.5em; margin-top: 0.3em; }
#wd-hud .talk { position: absolute; left: 50%; bottom: 13vh; transform: translateX(-50%); width: min(60vw, 760px); background: #000c; border: 3px solid #fff8;
  border-radius: 14px; padding: 0.6em 1em; font-size: clamp(14px, 1.7vw, 24px); font-weight: 700; text-shadow: none; }
#wd-hud .talk b { color: #ffd23f; display: block; font-size: 0.85em; }
#wd-hud .boss { position: absolute; left: 50%; top: var(--safe-y, 4vh); transform: translateX(-50%); width: min(40vw, 520px); text-align: center; }
#wd-hud .boss .name { font-size: clamp(15px, 1.9vw, 28px); font-style: italic; font-weight: 900; color: #ff8060; }
#wd-hud .player { position: absolute; top: 0; bottom: 0; }
#wd-hud .player + .player { border-left: 3px solid #0008; }
#wd-hud .player .card { left: 6%; width: min(80%, 400px); }
#wd-hud .card .who { font-size: clamp(14px, 1.8vw, 26px); font-style: italic; font-weight: 900; }
#wd-hud .map.mid { right: auto; left: 50%; transform: translateX(-50%); width: min(16vw, 200px); height: min(16vw, 200px); }
#wd-hud .scope { position: absolute; inset: 0; background: radial-gradient(circle at 50% 50%, transparent 0 32%, #000d 33%, #000 60%); }
#wd-hud .scope::before, #wd-hud .scope::after { content: ''; position: absolute; left: 50%; top: 50%; background: #000c; }
#wd-hud .scope::before { width: 2px; height: 60vh; margin: -30vh 0 0 -1px; }
#wd-hud .scope::after { width: min(60vh, 66%); height: 2px; margin: -1px 0 0 calc(min(60vh, 66%) / -2); }
#wd-hud .scope .dot { position: absolute; left: 50%; top: 50%; width: 8px; height: 8px; margin: -4px 0 0 -4px; border-radius: 50%; background: #ff3030; }
#wd-hud .scope .tip { position: absolute; left: 50%; bottom: 14vh; transform: translateX(-50%); font-size: clamp(13px, 1.5vw, 22px); white-space: nowrap; }
#wd-hud .zone { margin-top: 0.5vh; font-size: clamp(13px, 1.5vw, 22px); color: #ff9070; }
#wd-hud .zone.won { color: #80b0ff; }
#wd-hud .help { position: absolute; left: 50%; bottom: 1.6vh; transform: translateX(-50%); max-width: 94%; font-size: clamp(11px, 1.2vw, 17px); opacity: 0.85; text-align: center; line-height: 1.2; }
@media (max-width: 700px) {
  #wd-hud .help { width: 92%; white-space: normal; text-align: center; line-height: 1.2; }
  #wd-hud .player .card, #wd-hud .map { bottom: calc(5vh + 3em); }
}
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
    this.mouse = { dx: 0, dy: 0, locked: false, pointerLocked: false, lastX: 0, lastY: 0, lockTimer: null };
    this.active = false;
    this.setupMouse();
  }

  startCursorLook(e) {
    this.mouse.locked = true;
    this.mouse.pointerLocked = false;
    this.mouse.lastX = e.clientX;
    this.mouse.lastY = e.clientY;
    this.mouse.dx = this.mouse.dy = 0;
  }

  setupMouse() {
    const canvas = () => document.getElementById('game');
    window.addEventListener('mousemove', (e) => {
      if (!this.active || !this.mouse.locked) return;
      if (document.pointerLockElement === canvas()) {
        this.mouse.dx += e.movementX || 0;
        this.mouse.dy += e.movementY || 0;
      } else {
        this.mouse.dx += e.clientX - this.mouse.lastX;
        this.mouse.dy += e.clientY - this.mouse.lastY;
        this.mouse.lastX = e.clientX;
        this.mouse.lastY = e.clientY;
      }
    });
    window.addEventListener('mousedown', (e) => {
      const target = canvas();
      if (!this.active || this.mouse.locked || e.button !== 0 || !target || e.target !== target) return;
      if (!target.requestPointerLock) {
        this.startCursorLook(e);
        return;
      }
      try {
        const request = target.requestPointerLock();
        if (request && request.catch) request.catch(() => {
          if (this.active && !this.mouse.locked) this.startCursorLook(e);
        });
        this.mouse.lockTimer = setTimeout(() => {
          if (this.active && !this.mouse.pointerLocked && !this.mouse.locked) this.startCursorLook(e);
        }, 350);
      } catch {
        this.startCursorLook(e);
      }
    });
    window.addEventListener('dblclick', (e) => {
      if (!this.active || !this.mouse.locked) return;
      e.preventDefault();
      clearTimeout(this.mouse.lockTimer);
      if (document.pointerLockElement === canvas()) document.exitPointerLock();
      else {
        this.mouse.locked = false;
        this.mouse.dx = this.mouse.dy = 0;
      }
    });
    document.addEventListener('pointerlockchange', () => {
      clearTimeout(this.mouse.lockTimer);
      this.mouse.pointerLocked = document.pointerLockElement === canvas();
      this.mouse.locked = this.mouse.pointerLocked;
      this.mouse.dx = this.mouse.dy = 0;
    });
    document.addEventListener('contextmenu', (e) => {
      if (this.active && this.mouse.locked) e.preventDefault();
    });
  }

  show(screen) {
    this.active = screen === 'world';
    if (!this.active && this.mouse.locked) {
      clearTimeout(this.mouse.lockTimer);
      if (document.pointerLockElement === document.getElementById('game')) document.exitPointerLock();
      this.mouse.locked = false;
      this.mouse.dx = this.mouse.dy = 0;
    }
    this.hud.classList.toggle('hidden', screen !== 'world' && screen !== 'worldPause');
    if (screen === 'worldPause') {
      this.pauseMenu.index = 0;
      this.pauseMenu.render();
      const w = this.world;
      this.pauseEl.querySelector('.trophy-list').innerHTML = w ? BADGES.map((b) =>
        `<div>${w.trophies[b.kind] ? '🏅' : '⬜'} ${b.icon} <b>${esc(b.name)}</b>: ${esc(b.goal)}</div>`).join('') : '';
    }
  }

  start(world, scene) {
    this.world = world;
    this.scene = scene;
    for (const n of this.nums) n.el.remove();
    this.nums = [];
    this.hud.innerHTML = `
      <div class="top"><div class="place"></div><div class="trophies">${BADGES.map((b) => `<span data-k="${b.kind}" title="${esc(b.goal)}">${b.icon}</span>`).join('')}</div>
        <div class="stats"></div><div class="citizen hidden"></div><div class="zone hidden"></div><div class="quests"></div></div>
      <div class="boss hidden"><div class="name"></div><div class="bar"><div class="fill"></div></div></div>
      <div class="talk hidden"></div>
      ${world.heroes.map((h, i) => `<div class="player" data-i="${i}">
        <div class="scope hidden"><div class="dot"></div><div class="tip">🎯 Stick aim · A shoot · B close scope</div></div>
        <div class="warn hidden"></div>
        <div class="card">${world.heroes.length > 1 ? `<div class="who" style="color:${hex(h.color)}">${h.name}</div>` : ''}<div class="bar hp"><div class="fill"></div></div>
          <div class="gear"><span class="melee"></span><span class="ranged"></span></div>
          <div class="fly hidden"></div><div class="state hidden"></div><div class="down hidden"></div></div>
        <div class="prompt hidden"></div></div>`).join('')}
      <canvas class="map${world.heroes.length > 1 ? ' mid' : ''}" width="240" height="240"></canvas>
      <div class="help"></div>`;
    this.q = (sel) => this.hud.querySelector(sel);
    this.players = [...this.hud.querySelectorAll('.player')];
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
    const h0 = w.heroes[0], j0 = w.jets[0];
    const g = groundAt(h0.inJet ? j0.x : h0.x, h0.inJet ? j0.z : h0.z);
    const px = h0.inJet ? j0.x : h0.x, pz = h0.inJet ? j0.z : h0.z;
    const lake = LAKES.find((l) => Math.hypot(px - l.x, pz - l.z) < l.r);
    this.set(this.q('.place'), 'place', g.island ? esc(g.island.name) : g.kind === 'sea' ? (lake ? lake.name : 'Over the sea') : 'Countryside');
    for (const el of this.hud.querySelectorAll('.trophies span')) el.classList.toggle('won', !!w.trophies[el.dataset.k]);
    const freed = CAMP_IDS.filter((c) => w.liberated[c]).length;
    const zones = w.war ? ` &nbsp; ⚔️ Zones ${w.war.securedCount} / ${w.war.zones.length}` : '';
    // The time of day: a 24-hour clock from the world's 0..1 clock
    const hours = ((w.clock ?? 0.5) * 24) % 24, hh = Math.floor(hours), mm = Math.floor((hours - hh) * 6) * 10;
    const tod = `${w.isNight ? '🌙' : '☀️'} ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}${w.isNight ? ' Night' : ''}`;
    this.set(this.q('.stats'), 'stats', `${tod} &nbsp; 🪙 ${w.gold} &nbsp; 🚩 Camps freed ${freed} / ${CAMP_IDS.length}${zones}${w.carrying ? ' &nbsp; 📦' : ''}${w.warWon ? ' &nbsp; 🎉 War won!' : ''}`);
    // Peacetime (game/citizen.js): your goal, your jobs, and what to do next
    const cz = w.citizen, czEl = this.q('.citizen');
    czEl.classList.toggle('hidden', !(cz && cz.active));
    if (cz && cz.active) this.set(czEl, 'citizen', `🕊️ ${esc(cz.statusLine)}<div class="task">➡️ ${esc(cz.taskLine)}</div>`);
    // The battle you're in (or flying over)
    const zn = w.war && w.war.zoneAt(px, pz);
    const zEl = this.q('.zone');
    zEl.classList.toggle('hidden', !zn);
    if (zn) {
      zEl.classList.toggle('won', zn.secured);
      const left = zn.redLeft + w.war.reds(zn).filter((m) => m.alive).length;
      this.set(zEl, 'zone', zn.secured ? `⚔️ ${esc(zn.name)}: secured 🟦` : `⚔️ ${esc(zn.name)}: Red Army ${left} left · help the blue soldiers!`);
    }
    // Quest list: what you're doing right now
    const lines = w.activeQuests.map((q) => {
      const town = ISLANDS.find((i) => i.id === q.town).name;
      if (q.type === 'raid') return `${town}: beat the raiders (${q.mobs.filter((m) => !m.alive).length} / ${q.mobs.length})`;
      if (q.type === 'duel') return `${town}: beat ${esc(q.foe)} in a sword fight`;
      if (q.type === 'fetch') return w.carrying === q.id ? `${town}: bring the ${esc(q.item)} back` : `${town}: find the ${esc(q.item)} on ${ISLANDS.find((i) => i.id === q.where).name}`;
      return `${town}: free ${ISLANDS.find((i) => i.id === q.camp).name}`;
    });
    if (!lines.length && w.quests.some((q) => q.status === 'available')) lines.push('Talk to the people with a ❗ in the towns 🏠');
    this.set(this.q('.quests'), 'quests', lines.map((l) => `<div>📜 ${l}</div>`).join(''));
    // Health bar for the swordsman you're fighting
    const foe = w.mobs.find((m) => m.alive && m.def.duelist && (m.challenger || m.boss) && m.state !== 'idle');
    const bossEl = this.q('.boss');
    bossEl.classList.toggle('hidden', !foe);
    if (foe) { this.set(bossEl.querySelector('.name'), 'boss', `⚔️ ${esc(foe.name)}`); bossEl.querySelector('.fill').style.width = Math.max(0, foe.hp) / foe.maxHp * 100 + '%'; }
    // What someone just said
    const talk = this.q('.talk');
    if (this.talkT > 0) this.talkT -= dt;
    talk.classList.toggle('hidden', !(this.talkT > 0));

    // Each player's card (health and gear on foot, or the jet's readouts) and prompt
    w.heroes.forEach((h, i) => {
      const el = this.players[i], view = sc.views[i], j = w.jets[i], k = `${i}:`;
      el.style.left = view.rect.x + 'px';
      el.style.width = view.rect.w + 'px';
      const $ = (sel) => el.querySelector(sel);
      const fill = $('.hp .fill');
      const pct = Math.max(0, h.hp) / h.maxHp * 100;
      fill.style.width = pct + '%';
      fill.classList.toggle('low', pct < 30);
      const m = MELEE[h.melee], r = h.ranged ? RANGED[h.ranged] : null;
      this.set($('.melee'), k + 'm', `${m.icon} ${m.name}`);
      this.set($('.ranged'), k + 'r', r ? `${r.icon} ${r.name} ${r.infinite ? '∞' : '×' + h.arrows}` : '🏹 No bow yet');
      const fly = $('.fly'), st = $('.state');
      const flying = h.inJet && !h.inRocket;
      fly.classList.toggle('hidden', !flying);
      const bombs = j.craft === 'car' ? '' : ` · 💣 ${j.bombs ?? 8}`;
      const missile = j.craft === 'car' ? '' : j.missileCD > 0 ? ` · 🚀 ${j.missileCD.toFixed(1)}s` : ` · 🚀 ${!j.landed && !j.scope && w.missileTarget(j) ? 'LOCK' : 'READY'}`;
      if (flying) this.set(fly, k + 'fly', `✈️ Height ${Math.max(0, Math.round(j.agl))} m · Speed ${Math.round(j.speed * 3.6)} km/h · ${j.spool > 0.05 ? '🔥' : '💤'} Engines: Y${bombs}${missile}`);
      $('.scope').classList.toggle('hidden', !((flying && j.alive && j.scope) || (!h.inJet && h.scope)));
      st.classList.toggle('hidden', !flying || !j.status);
      if (flying && j.status) this.set(st, k + 'st', j.status);
      const down = $('.down');
      down.classList.toggle('hidden', h.alive);
      if (!h.alive) this.set(down, k + 'down', `Knocked out · back home in ${Math.max(0, 3 - h.deadT).toFixed(1)}s`);
      const warn = $('.warn');
      warn.classList.toggle('hidden', !flying || !j.warn);
      if (flying && j.warn) this.set(warn, k + 'warn', j.warn);
      // "Press Y" prompt
      const pr = $('.prompt');
      const use = h.alive && (!h.inJet || h.inRocket) ? h.use : null;
      const p = use && sc.project({ x: use.x, y: 4.5, z: use.z }, view);
      pr.classList.toggle('hidden', !use || p.behind);
      if (use && !p.behind) {
        pr.style.left = p.x - view.rect.x + 'px';
        pr.style.top = p.y + 'px';
        const won = use.kind === 'mission' && w.trophies[use.landmark.kind] ? ' <small>(🏆 won, play again?)</small>' : use.kind === 'talk' && use.npc.mark ? ` ${use.npc.mark === '!' ? '❗' : '❓'}` : '';
        this.set(pr, k + 'pr', `<b>${this.useKey(h)}</b>: ${esc(use.label)}${won}`);
      }
    });
    const h = h0;
    const controls = (w.heroes.length > 1
      ? '🎮 On foot: A attack · X shoot · B roll · Y use · Aircraft: A guns · X bomb · B scope · RS missile · ⌨ Missile U, or V / Enter on split keyboard'
      : h.inRocket ? '🚀 Rocket interior: move with the stick / WASD · Y climb, exit, or take the controls'
      : h.tower ? '🎯 Sniper tower: stick aim · A shoot · Y / B climb down · ⌨ WASD · J · I'
      : h.inJet
        ? `🎮 Stick steer (up = climb) · A guns · X bomb · B scope${w.jets[0].craft === 'car' ? '' : ' · RS missile'} · LB/RB stop & hover · LT/RT boost · Y engines (landed: get out) · ⌨ WASD · J · L · K${w.jets[0].craft === 'car' ? '' : ' · U'} · Q/E · Space · I`
        : `🎮 A punch / swing · X ${h.ranged === 'rifle' ? 'rifle' : h.ranged === 'sniper' ? 'sniper' : h.ranged === 'pistol' ? 'pistol' : 'bow'} · B roll · Y talk / use · ⌨ Arrows / WASD · J · L · K · I`) + (w.heroes.length > 1 ? ' · P1 C / View, P2 N / View: switch perspective' : ' · C / View: switch perspective');
    const mouseHelp = w.heroes.length > 1 ? '🖱 P1 click to look · double-click for cursor' : '🖱 Click to look · double-click for cursor';
    this.set(this.q('.help'), 'help', `${controls} · ${mouseHelp}`);

    this.drawMap();

    // Floating numbers
    for (const n of this.nums) {
      n.t += dt;
      const p = sc.project({ x: n.x, y: n.y + n.t * 1.2, z: n.z }, sc.views[n.view || 0]);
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
    const c = this.map, w = this.world, S = 240, k = (S / 2 - 8) / (WORLD_R * 0.72);
    const X = (x) => S / 2 + x * k, Z = (z) => S / 2 + z * k;
    c.clearRect(0, 0, S, S);
    // The continent, its lakes, and the islands in them
    c.fillStyle = '#5a9a42';
    c.beginPath();
    for (let i = 0; i <= 72; i++) { const a = (i / 72) * Math.PI * 2, r = coastR(Math.cos(a), Math.sin(a)); c.lineTo(X(Math.cos(a) * r), Z(Math.sin(a) * r)); }
    c.fill();
    c.fillStyle = '#2a78b0';
    for (const l of LAKES) { c.beginPath(); c.arc(X(l.x), Z(l.z), l.r * k, 0, 7); c.fill(); }
    for (const is of ISLANDS) {
      if (!is.island) continue;
      c.fillStyle = '#e8d49a'; c.beginPath(); c.arc(X(is.x), Z(is.z), Math.max(3, is.r * k), 0, 7); c.fill();
    }
    c.font = '18px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const is of ISLANDS) {
      if (is.town) c.fillText('🏠', X(is.x), Z(is.z));
      if (is.camp) { c.fillStyle = w.liberated[is.id] ? '#3a6ae0' : '#d03020'; c.fillRect(X(is.x) - 2, Z(is.z) - 10, 3, 16); c.fillRect(X(is.x) + 1, Z(is.z) - 10, 9, 6); }
    }
    // Where your quests point
    for (const q of w.activeQuests) {
      const tgt = q.type === 'fetch' ? (w.carrying === q.id ? ISLANDS.find((i) => i.id === q.town) : ISLANDS.find((i) => i.id === q.where))
        : q.type === 'liberate' ? ISLANDS.find((i) => i.id === q.camp) : ISLANDS.find((i) => i.id === q.town);
      if (tgt) { c.strokeStyle = '#ffd23f'; c.lineWidth = 3; c.beginPath(); c.arc(X(tgt.x), Z(tgt.z), 11 + Math.sin(performance.now() / 200) * 2, 0, 7); c.stroke(); }
    }
    // War zones: crossed swords, red while the battle's on, blue once secured
    if (w.war) for (const zn of w.war.zones) {
      c.fillStyle = zn.secured ? '#3a6ae0' : '#d03020';
      c.beginPath(); c.arc(X(zn.x), Z(zn.z), 7, 0, 7); c.fill();
      c.fillStyle = '#fff'; c.font = '10px sans-serif'; c.fillText('⚔', X(zn.x), Z(zn.z) + 1);
      c.font = '18px sans-serif';
    }
    for (const l of LANDMARKS) {
      if (w.trophies[l.kind]) { c.fillStyle = '#ffd23f'; c.beginPath(); c.arc(X(l.x), Z(l.z), 12, 0, 7); c.fill(); }
      c.fillText(l.icon, X(l.x), Z(l.z));
    }
    w.heroes.forEach((h, i) => {
      const j = w.jets[i];
      if (j.alive && !h.inJet) { c.fillStyle = '#ffffff'; c.fillText('✈', X(j.x), Z(j.z)); }
      // Each player: an arrow pointing where they're heading
      const px = h.inJet ? j.x : h.x, pz = h.inJet ? j.z : h.z;
      const ang = h.inJet ? Math.atan2(Math.cos(j.yaw), Math.sin(j.yaw)) : h.face;
      c.save();
      c.translate(X(px), Z(pz));
      c.rotate(ang);
      c.fillStyle = w.heroes.length > 1 ? hex(h.color) : '#ff3b2f'; c.strokeStyle = '#fff'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(9, 0); c.lineTo(-6, -6); c.lineTo(-3, 0); c.lineTo(-6, 6); c.closePath(); c.fill(); c.stroke();
      c.restore();
    });
  }

  // The "use" button for a player: Y on a controller, or their keyboard key
  useKey(h) {
    const slot = h.slot == null ? null : this.input.slots[h.slot];
    if (!slot) return 'Y / I';
    return slot.pad ? 'Y' : slot.label.includes('left') ? 'T' : 'I';
  }

  // Show what someone said in the talk box for a few seconds
  say(name, text) {
    const el = this.q('.talk');
    el.innerHTML = `<b>${esc(name)}</b>${esc(text)}`;
    this.talkT = Math.min(9, 3 + text.length / 18);
  }

  number(at, text, cls, y = 3.4, view = 0) {
    if (this.nums.length > 40) return;
    const el = document.createElement('div');
    el.className = 'num ' + cls;
    el.textContent = text;
    this.hud.appendChild(el);
    this.nums.push({ el, x: at.x + (Math.random() - 0.5) * 0.4, y, z: at.z, t: 0, view });
  }

  // Banners, sounds and rumble for world events.
  onEvent(e, w) {
    const { ui, sound, input } = this;
    const ok = sound.ok;
    // Popups go to the half of the screen of the player it happened to
    const side = (e.hero || w.hero || {}).index || 0;
    switch (e.type) {
      case 'swing': if (ok) sound.noiseBurst({ freq: e.weapon === 'fists' ? 900 : 1400, q: 0.7, dur: 0.07, gain: 0.1 }); if (e.hit && ok && e.weapon === 'fists') sound.punch(e.big ? 0.9 : 0.5); break;
      case 'shoot': if (ok) sound.tone({ freq: 700, endFreq: 300, dur: 0.08, gain: 0.08, type: 'triangle' }); break;
      case 'mobShoot': if (ok) sound.noiseBurst({ freq: e.mob.kind === 'soldier' ? 1200 : 500, q: 0.8, dur: 0.05, gain: 0.05 }); break;
      case 'hit':
        this.number({ x: e.target.x, z: e.target.z }, String(e.dmg), e.dmg >= 15 ? 'big' : '');
        if (ok && e.by) sound.punch(0.3);
        input.rumble(0.1, 0.25, 40);
        break;
      case 'heroHit': this.number(e.at, '-' + e.dmg, 'hurt', 3.8, e.hero.index); if (ok) sound.punch(0.7); input.rumble(0.6, 0.6, 140, e.hero.slot); break;
      case 'kill': if (ok) sound.tone({ freq: 220, endFreq: 90, dur: 0.18, gain: 0.08, type: 'square' }); break;
      case 'roll': if (ok) sound.whoosh(); break;
      case 'nope': ui.popup(e.why === 'bow' ? 'NO BOW YET: FIND A CHEST!' : e.why === 'bombs' ? 'NO BOMBS: LAND TO RELOAD' : e.why === 'sleepDanger' ? 'YOU CAN\'T SLEEP: MONSTERS NEARBY!' : e.why === 'hatch' ? 'LAND BEFORE OPENING THE HATCH' : 'NO ARROWS!', side, 'counter'); break;
      case 'slept':
        if (e.night) ui.flash('☀️ GOOD MORNING', 'You slept through the night. Everyone is fully healed.', 2400);
        else ui.popup('🛏️ RESTED: +HEALTH', side);
        if (ok) sound.tone({ freq: 392, endFreq: 784, dur: 0.8, gain: 0.07, type: 'sine' });
        break;
      case 'bombDrop': if (ok) sound.tone({ freq: 900, endFreq: 200, dur: 0.6, gain: 0.06, type: 'sine' }); break;
      case 'missile':
        if (ok) sound.whoosh();
        ui.popup(e.target ? 'MISSILE LOCKED!' : 'MISSILE!', side, 'counter');
        break;
      case 'missileBoom':
        if (ok) sound.noiseBurst({ freq: 110, q: 0.4, dur: 0.5, gain: 0.4, type: 'lowpass' });
        if (e.hit) input.rumble(0.5, 0.4, 150, e.hero.slot);
        break;
      case 'warBoom':
        if (ok) {
          const d = Math.min(...w.heroes.map((h) => Math.hypot(h.x - e.at.x, h.z - e.at.z)));
          if (d < 120) sound.noiseBurst({ freq: 110, q: 0.4, dur: e.bomb ? 0.9 : 0.6, gain: (e.bomb ? 0.8 : 0.5) * Math.max(0.15, 1 - d / 120), type: 'lowpass' });
        }
        if (e.bomb) input.rumble(0.5, 0.4, 150, side === 1 ? 1 : w.heroes.length > 1 ? 0 : null);
        break;
      case 'warShot':
        if (ok && Math.random() < 0.35) {
          const d = Math.min(...w.heroes.map((h) => Math.hypot(h.x - e.at.x, h.z - e.at.z)));
          if (d < 80) sound.noiseBurst({ freq: e.red ? 1300 : 1000, q: 0.8, dur: 0.04, gain: 0.08 * (1 - d / 80) });
        }
        break;
      case 'scope': ui.popup(e.on ? '🎯 SCOPE' : 'SCOPE CLOSED', side); break;
      case 'hold': ui.popup(e.on ? (e.air ? '⏸ HOVERING' : '⏸ STOPPED') : '▶ GO!', side); break;
      case 'snipe': if (ok) sound.noiseBurst({ freq: 600, q: 0.5, dur: 0.25, gain: 0.35 }); if (e.hit) ui.popup('🎯 HIT!', side); break;
      case 'zoneWake':
        if (!this.seenZones) this.seenZones = new Set();
        if (!e.zone.secured && !this.seenZones.has(e.zone.id)) { this.seenZones.add(e.zone.id); ui.flash(`⚔️ BATTLE AT ${e.zone.name.toUpperCase()}`, 'Help the blue soldiers push the Red Army back!', 2200, 'fight'); }
        break;
      case 'zoneSecured':
        ui.flash(`🟦 ${e.zone.name.toUpperCase()} SECURED!`, `🪙 +${e.gold} · ${e.count} of ${e.total} war zones`, 2600, 'fight');
        if (ok) { sound.bell(2); sound.cheer(1.5); }
        break;
      case 'allZonesSecured':
        setTimeout(() => ui.flash('🟦 EVERY WAR ZONE SECURED! 🟦', 'The countryside is safe!', 3500, 'fight'), 2800);
        break;
      case 'chest': {
        const g = GEAR[e.gear];
        ui.popup(e.gear === 'arrows' ? '+20 ARROWS!' : `${g.icon} ${g.name.toUpperCase()}!`, side);
        if (ok) sound.powerReady();
        break;
      }
      case 'collect':
        if (ok) sound.tone({ freq: 600, endFreq: 900, dur: 0.1, gain: 0.08 });
        ui.popup(e.item.type === 'food' ? '+ HEALTH' : e.item.type === 'parcel' ? `📦 FOUND THE ${e.item.name.toUpperCase()}!` : `+${e.item.n} AMMO`, side);
        break;
      case 'talk': this.say(e.name, e.text); if (ok) sound.tone({ freq: 500, endFreq: 650, dur: 0.08, gain: 0.05 }); break;
      case 'questStart': ui.popup('📜 NEW QUEST', side); break;
      case 'questDone': {
        const r = e.reward || {};
        this.say(e.name, e.text);
        const gear = r.gear ? ` · ${GEAR[r.gear].icon} ${GEAR[r.gear].name}` : '';
        ui.flash('QUEST COMPLETE!', `🪙 +${r.gold || 0}${r.maxHp ? ` · ❤️ +${r.maxHp} health` : ''}${gear}`, 2600, 'fight');
        if (ok) { sound.bell(1); sound.cheer(1); }
        break;
      }
      case 'citizenMsg':
        if (e.big) ui.flash(e.title, e.sub, 3200, 'fight');
        else { ui.popup(e.title, side); if (e.sub) this.say('', e.sub); }
        if (ok) sound.tone({ freq: 523, endFreq: 784, dur: 0.35, gain: 0.07, type: 'triangle' });
        break;
      case 'nightfall': ui.flash('🌙 NIGHT FALLS', 'More monsters are roaming. Stay close to town!', 2400); if (ok) sound.tone({ freq: 330, endFreq: 165, dur: 1.2, gain: 0.08, type: 'sine' }); break;
      case 'daybreak': ui.flash('☀️ DAYBREAK', 'The night monsters wander off', 2000); if (ok) sound.tone({ freq: 330, endFreq: 660, dur: 0.9, gain: 0.08, type: 'sine' }); break;
      case 'challenge': ui.flash(`${e.boxing ? '🥊' : '⚔️'} ${e.name.toUpperCase()}`, e.boxing ? 'challenges you to a BOXING match: fists only!' : 'challenges you to a duel!', 2200, 'fight'); if (ok) sound.bell(1); break;
      case 'fistsOnly': ui.popup('🥊 FISTS ONLY! Walk up and punch!', e.hero ? e.hero.index : 0, 'counter'); break;
      case 'champBeaten': ui.popup(`🥊 ${e.name.toUpperCase()} IS DOWN!`, side); if (ok) sound.cheer(1.5); break;
      case 'towerClimb': ui.popup('🎯 UP THE TOWER: SNIPE 5 RED SOLDIERS', side); break;
      case 'towerKill': ui.popup(`🎯 ${e.kills} / ${e.need}`, side); break;
      case 'cryptWave': ui.flash(`💀 THE CRYPT OPENS`, `Wave ${e.wave} of ${e.waves}${e.wave === e.waves ? ': the Bone Knight!' : ''}`, 1800, 'fight'); if (ok) sound.bell(1); break;
      case 'cryptCleared': ui.popup('💀 CRYPT CLEARED!', side); break;
      case 'planeDown': ui.popup(`✈️ RED PLANE DOWN! ${e.left ? `${e.left} left` : ''}`, side); if (ok) sound.noiseBurst({ freq: 150, q: 0.4, dur: 0.8, gain: 0.5, type: 'lowpass' }); break;
      case 'skyCleared': ui.popup('✈️ THE SKY IS CLEAR!', side); break;
      case 'jetHit': ui.popup('⚠ HIT BY A RED PLANE!', e.hero ? e.hero.index : 0, 'counter'); input.rumble(0.5, 0.5, 120, e.hero ? e.hero.slot : null); break;
      case 'challengeWon': ui.popup(`BEAT ${e.name.toUpperCase()}! +${e.gold} 🪙`, side); if (ok) sound.cheer(0.8); break;
      case 'blocked': if (ok) sound.block(); break;
      case 'duelWindup': if (ok) sound.whoosh(); break;
      case 'liberated':
        ui.flash(`🚩 ${e.island.name.toUpperCase()} IS FREE!`, `${e.relic ? `You took their ${e.relic.icon} ${e.relic.name}! ` : ''}${e.count} of ${CAMP_IDS.length} Red Army camps freed`, 3200, 'fight');
        if (ok) { sound.bell(2); sound.cheer(2); }
        break;
      case 'warWon':
        setTimeout(() => ui.flash('🎉 THE WAR IS WON! 🎉', 'Every camp is free. The towns are safe!', 4000, 'fight'), 3000);
        if (ok) setTimeout(() => { sound.bell(3); sound.cheer(3); }, 3000);
        break;
      case 'heroDown': ui.popup('KNOCKED OUT!', side, 'counter'); input.rumble(1, 1, 400); break;
      case 'board': ui.popup('ENGINES ON: PULL BACK TO TAKE OFF', side); if (ok) sound.tone({ freq: 80, endFreq: 220, dur: 1.2, gain: 0.12, type: 'sawtooth' }); break;
      case 'getOut': ui.popup('ON FOOT', side); break;
      case 'engine':
        ui.popup(e.on ? 'ENGINES ON' : 'ENGINES OFF', side);
        if (ok) sound.tone({ freq: e.on ? 80 : 220, endFreq: e.on ? 220 : 60, dur: e.on ? 1.2 : 0.6, gain: 0.12, type: 'sawtooth' });
        break;
      case 'gun': if (ok && Math.random() < 0.5) sound.noiseBurst({ freq: 900, q: 0.8, dur: 0.04, gain: 0.1 }); break;
      case 'landed': ui.popup('LANDED!', side); if (ok) sound.noiseBurst({ freq: 200, q: 0.5, dur: 0.3, gain: 0.3, type: 'lowpass' }); input.rumble(0.4, 0.3, 150); break;
      case 'takeoff': if (!w.jet.landed) ui.popup('TAKE OFF!', side); break;
      case 'jetCrash':
        ui.popup(e.how === 'splash' ? 'SPLASH! BACK HOME…' : 'CRASHED! BACK HOME…', side, 'counter');
        if (ok) sound.noiseBurst({ freq: 120, q: 0.4, dur: 1.1, gain: 0.9, type: 'lowpass' });
        input.rumble(1, 1, 500);
        break;
      case 'jetBack': ui.popup('YOUR JET IS BACK ON THE RUNWAY', side); break;
      case 'trophy': {
        const b = BADGES.find((x) => x.kind === e.kind);
        ui.flash(e.first ? `${b.icon} ${b.name.toUpperCase()} BADGE!` : `${b.icon} DONE AGAIN!`, `${e.count} of ${TROPHY_KINDS.length} badges${e.first ? ' · 🪙 +40' : ''}`, 2600, 'fight');
        if (ok) { sound.bell(2); sound.cheer(1.5); }
        break;
      }
      case 'missionLost': ui.flash('NOT THIS TIME', e.camp ? 'The dungeon beat you. Go back down when you\'re ready!' : 'Try again whenever you like', 2400); break;
      case 'allTrophies':
        setTimeout(() => ui.flash('🏆 ALL FOUR TROPHIES! 🏆', 'You conquered the whole world!', 4000, 'fight'), 2800);
        if (ok) setTimeout(() => { sound.bell(3); sound.cheer(3); }, 2800);
        break;
      default: break;
    }
  }
}
