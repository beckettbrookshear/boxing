// Everything on screen for the Dungeon game (game/dungeon.js): hero cards
// (health, weapons, arrows, potion), room progress, lives and gems, the boss's
// health bar, floating damage numbers, the "take weapon" prompt, banners and
// sounds for its events, and its pause and results screens. Builds its own
// elements and styles, like airui.js.
import { Menu, esc } from './ui.js';
import { GEAR, MELEE, RANGED } from './game/dungeon.js';
// The game's own tables (g.gearDefs etc.) also hold Mega Mix's fists and guns.
const gearOf = (g) => g.gearDefs || GEAR, meleeOf = (g) => g.meleeDefs || MELEE, rangedOf = (g) => g.rangedDefs || RANGED;

const CSS = `
#dg-hud { position: fixed; inset: 0; pointer-events: none; font-weight: 800; text-shadow: 0 2px 0 #000; }
#dg-hud .top { position: absolute; left: 4%; top: var(--safe-y, 4vh); font-size: clamp(14px, 1.7vw, 26px); }
#dg-hud .top .room { font-style: italic; font-weight: 900; font-size: clamp(16px, 2vw, 30px); }
#dg-hud .top .room small { opacity: 0.75; font-weight: 700; font-style: normal; }
#dg-hud .top .stats { margin-top: 0.4vh; }
#dg-hud .boss { position: absolute; left: 50%; top: var(--safe-y, 4vh); transform: translateX(-50%); width: min(46vw, 640px); text-align: center; }
#dg-hud .boss .name { font-size: clamp(16px, 2vw, 30px); font-style: italic; font-weight: 900; color: #d080ff; }
#dg-hud .boss .bar .fill { background: linear-gradient(#d080ff, #7a20c0); }
#dg-hud .cards { position: absolute; left: 4%; right: 4%; bottom: 5vh; display: flex; justify-content: space-between; align-items: flex-end; }
#dg-hud .card { width: min(30vw, 380px); }
#dg-hud .card .who { font-size: clamp(14px, 1.8vw, 26px); font-style: italic; font-weight: 900; }
#dg-hud .card .bar { margin-top: 0.5vh; }
#dg-hud .card .gear { display: flex; gap: 0.6em; margin-top: 0.7vh; font-size: clamp(12px, 1.35vw, 20px); }
#dg-hud .card .gear span { background: #0008; border: 2px solid #fff4; border-radius: 6px; padding: 0.15em 0.45em; white-space: nowrap; }
#dg-hud .card .gear .ready { border-color: #ff5070; }
#dg-hud .card .gear .empty { color: #ff6060; }
#dg-hud .card .down { color: #ff6060; font-size: clamp(13px, 1.5vw, 22px); }
#dg-hud .help { position: absolute; left: 50%; bottom: 1.6vh; transform: translateX(-50%); font-size: clamp(11px, 1.2vw, 17px); opacity: 0.8; white-space: nowrap; transition: opacity 1s; }
#dg-hud .prompt { position: absolute; transform: translate(-50%, -100%); background: #000a; border: 2px solid #ffd23f; border-radius: 8px;
  padding: 0.2em 0.6em; font-size: clamp(12px, 1.4vw, 20px); white-space: nowrap; }
#dg-hud .prompt small { opacity: 0.8; font-weight: 600; }
#dg-hud .num { position: absolute; transform: translate(-50%, -50%); font-size: clamp(14px, 1.6vw, 24px); font-weight: 900; white-space: nowrap; }
#dg-hud .num.hurt { color: #ff4040; }
#dg-hud .num.big { color: #ffd23f; font-size: clamp(18px, 2.2vw, 32px); }
#dg-result .stats td:first-child { text-align: left; }
#dg-result .method { font-size: clamp(16px, 2vw, 30px); font-weight: 700; opacity: 0.9; }
`;

const hex = (n) => '#' + n.toString(16).padStart(6, '0');
const fmt = (s) => { s = Math.max(0, Math.floor(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export class DungeonUI {
  // ui: the shared UI (banners/popups); sound, input: effects and rumble.
  // actions: { resume, retry, quit } callbacks.
  constructor({ ui, sound, input, actions }) {
    this.ui = ui;
    this.sound = sound;
    this.input = input;
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);

    this.hud = document.createElement('div');
    this.hud.id = 'dg-hud';
    this.hud.className = 'hidden';
    const screen = (id, inner) => {
      const d = document.createElement('div');
      d.id = id;
      d.className = 'screen hidden';
      d.innerHTML = inner;
      return d;
    };
    this.pauseEl = screen('dg-pause', `<div class="panel"><h2>PAUSED</h2><div class="menu"></div></div>`);
    this.resultEl = screen('dg-result', `<div class="panel wide"><h2 class="title"></h2><div class="method"></div>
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
      { label: 'Menu', action: actions.quit },
    ]);
    this.nums = [];
  }

  show(screen) {
    this.hud.classList.toggle('hidden', screen !== 'dungeon' && screen !== 'dungeonPause');
    if (screen === 'dungeonPause') { this.pauseMenu.index = 0; this.pauseMenu.render(); }
    if (screen === 'dungeonResult') { this.resultMenu.index = 0; this.resultMenu.render(); }
  }

  start(game, scene) {
    this.game = game;
    this.scene = scene;
    this.startT = performance.now();
    for (const n of this.nums) n.el.remove();
    this.nums = [];
    const pad = this.input.pads.length > 0;
    const two = game.heroes.length > 1;
    const keys = two ? '' : ' · ⌨ J attack · L shoot · K roll · I potion · E / Space take weapon';
    this.hud.innerHTML = `
      <div class="top"><div class="room"></div><div class="stats"></div></div>
      <div class="boss hidden"><div class="name"></div><div class="bar"><div class="fill"></div></div></div>
      <div class="cards">${game.heroes.map((h, i) => `<div class="card" data-i="${i}">
        <div class="who" style="color:${hex(h.color)}">${esc(h.name)}</div>
        <div class="bar hp"><div class="fill"></div></div>
        <div class="gear"><span class="melee"></span><span class="ranged"></span><span class="potion"></span></div>
        <div class="down hidden"></div></div>`).join('')}</div>
      ${game.heroes.map(() => '<div class="prompt hidden"></div>').join('')}
      <div class="help">${pad || two ? '🎮 A attack · X shoot · B roll · Y potion · LB/RB take weapon' : ''}${keys}</div>`;
    this.q = (sel) => this.hud.querySelector(sel);
    this.cards = [...this.hud.querySelectorAll('.card')];
    this.prompts = [...this.hud.querySelectorAll('.prompt')];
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
    const cleared = g.rooms.filter((r) => r.cleared).length;
    const here = g.room || g.roomAt(Math.floor(g.heroes[0].x), Math.floor(g.heroes[0].z));
    this.set(this.q('.room'), 'room', here ? `${esc(here.name)} <small>· Room ${here.index + 1} of ${g.rooms.length}</small>` : `Corridor <small>· ${cleared} of ${g.rooms.length} rooms cleared</small>`);
    this.set(this.q('.stats'), 'stats', `${'❤️'.repeat(Math.max(0, g.lives))}${'🖤'.repeat(Math.max(0, 3 - g.lives))} &nbsp; 💎 ${g.gems} &nbsp; ⏱ ${fmt(g.time)}`);

    const boss = g.mobs.find((m) => m.def.boss && m.alive && m.state !== 'spawn');
    const bossEl = this.q('.boss');
    bossEl.classList.toggle('hidden', !boss);
    if (boss) {
      this.set(bossEl.querySelector('.name'), 'boss', esc(boss.def.name) + (boss.phase2 ? ' — ENRAGED' : ''));
      bossEl.querySelector('.fill').style.width = Math.max(0, boss.hp) / boss.maxHp * 100 + '%';
    }

    g.heroes.forEach((h, i) => {
      const el = this.cards[i];
      const fill = el.querySelector('.hp .fill');
      const pct = Math.max(0, h.hp) / h.maxHp * 100;
      fill.style.width = pct + '%';
      fill.classList.toggle('low', pct < 30);
      const m = meleeOf(g)[h.melee], r = rangedOf(g)[h.ranged];
      this.set(el.querySelector('.melee'), 'm' + i, `${m.icon} ${m.name}`);
      this.set(el.querySelector('.ranged'), 'r' + i, `${r.icon} ${r.name} <b class="${h.arrows || r.infinite ? '' : 'empty'}">${r.infinite ? '∞' : '×' + h.arrows}</b>`);
      const pot = el.querySelector('.potion');
      const ready = h.potionCD <= 0;
      this.set(pot, 'p' + i, ready ? '🧪 Ready' : `🧪 ${Math.ceil(h.potionCD)}s`);
      pot.classList.toggle('ready', ready && h.hp < h.maxHp * 0.5);
      const down = el.querySelector('.down');
      down.classList.toggle('hidden', h.alive);
      if (!h.alive) this.set(down, 'd' + i, g.lives > 0 ? `Knocked out · back in ${Math.max(0, 3 - h.deadT).toFixed(1)}s` : 'Knocked out');

      // Prompt over the weapon you're standing on
      const pr = this.prompts[i];
      const it = h.alive ? h.onItem : null;
      pr.classList.toggle('hidden', !it);
      if (it) {
        const gear = gearOf(g)[it.gear];
        const p = sc.project({ x: it.x, y: 1.7, z: it.z });
        pr.style.left = p.x + 'px';
        pr.style.top = p.y + 'px';
        const slot = h.slot == null ? null : this.input.slots[h.slot];
        const btn = !slot ? (this.input.pads.length ? 'LB / RB · E / Space' : 'E / Space')
          : slot.pad ? 'LB / RB' : slot.label.includes('right') ? 'O / M' : 'E / Space';
        this.set(pr, 'pr' + i, `<b>${btn}</b>: take ${gear.icon} ${gear.name} <small>${gear.desc}</small>`);
      }
    });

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

    const help = this.q('.help');
    if (help && performance.now() - this.startT > 20000) help.style.opacity = '0';
  }

  number(at, text, cls, y = 1.4) {
    if (this.nums.length > 40) return;
    const el = document.createElement('div');
    el.className = 'num ' + cls;
    el.textContent = text;
    this.hud.appendChild(el);
    this.nums.push({ el, x: at.x + (Math.random() - 0.5) * 0.4, y, z: at.z, t: 0 });
  }

  // Banners, sounds and rumble for game events.
  onEvent(e, g) {
    const { ui, sound, input } = this;
    const ok = sound.ok;
    const slotOf = (h) => (h && h.slot != null ? h.slot : null);
    const side = (h) => (h && h.slot === 1 ? 1 : 0);
    switch (e.type) {
      case 'swing':
        if (ok) sound.noiseBurst({ freq: e.weapon === 'hammer' ? 300 : 1400, q: 0.7, dur: e.weapon === 'hammer' ? 0.2 : 0.09, gain: 0.12 });
        break;
      case 'shoot': if (ok) sound.tone({ freq: 700, endFreq: 300, dur: 0.08, gain: 0.08, type: 'triangle' }); break;
      case 'mobShoot': if (ok) sound.tone({ freq: e.boss ? 300 : 500, endFreq: e.boss ? 150 : 250, dur: 0.1, gain: 0.05, type: 'triangle' }); break;
      case 'hit':
        this.number(e.at, String(e.dmg), e.dmg >= 20 ? 'big' : '', e.target.def.boss ? 3.6 : 1.4);
        if (ok) sound.punch(e.target.def.boss ? 0.5 : 0.3);
        if (e.by && e.by.kind === 'hero' && !e.by.cpu) input.rumble(0.1, 0.25, 40, slotOf(e.by));
        break;
      case 'heroHit':
        this.number(e.at, '-' + e.dmg, 'hurt', 1.8);
        if (ok) sound.punch(0.7);
        input.rumble(0.6, 0.6, 140, slotOf(e.hero));
        break;
      case 'kill': if (ok) sound.tone({ freq: 220, endFreq: 90, dur: 0.18, gain: 0.08, type: 'square' }); break;
      case 'explode':
        if (ok) sound.noiseBurst({ freq: 120, q: 0.4, dur: 0.8, gain: 0.7, type: 'lowpass' });
        input.rumble(1, 1, 300);
        break;
      case 'fuse': if (ok) sound.tone({ freq: 900, endFreq: 1400, dur: 1.1, gain: 0.05, type: 'square' }); break;
      case 'slam':
        if (ok) sound.noiseBurst({ freq: 90, q: 0.5, dur: 0.6, gain: 0.7, type: 'lowpass' });
        input.rumble(0.9, 0.5, 250);
        break;
      case 'roll': if (ok) sound.whoosh(); break;
      case 'potion': ui.popup('+ HEALTH', side(e.hero)); if (ok) sound.powerReady(); break;
      case 'nope':
        if (e.why === 'arrows') ui.popup('NO ARROWS!', side(e.hero), 'counter');
        if (e.why === 'potion') ui.popup(`POTION IN ${Math.ceil(e.hero.potionCD)}s`, side(e.hero));
        break;
      case 'chest': ui.popup('CHEST!', side(e.hero)); if (ok) sound.powerReady(); break;
      case 'pickup': ui.popup(`${gearOf(g)[e.gear].icon} ${gearOf(g)[e.gear].name.toUpperCase()}!`, side(e.hero)); if (ok) sound.block(); break;
      case 'collect':
        if (!ok) break;
        if (e.item.type === 'gem') sound.tone({ freq: 1500, endFreq: 2000, dur: 0.06, gain: 0.05 });
        else sound.tone({ freq: 600, endFreq: 900, dur: 0.1, gain: 0.08 });
        if (e.item.type === 'arrows') ui.popup(`+${e.item.n} ARROWS`, side(e.hero));
        if (e.item.type === 'food') ui.popup('+ FOOD', side(e.hero));
        break;
      case 'roomStart':
        ui.flash(e.room.name.toUpperCase(), e.room.boss ? `Defeat ${(g.bossName || 'the Bone King').replace(/^The /, 'the ')}!` : e.room.relic ? `Clear the room to reach the ${g.level.relic.icon} ${g.level.relic.name}!` : 'The gates are shut — clear the room!', 1600, 'fight');
        if (ok) sound.bell(1);
        break;
      case 'wave': if (e.wave > 0) ui.popup(`WAVE ${e.wave + 1} OF ${e.waves}`, 2, 'counter'); break;
      case 'roomClear':
        if (!e.last) { ui.flash('ROOM CLEARED!', 'The gates are open', 1500, 'fight'); if (ok) sound.cheer(0.5); }
        break;
      case 'bossRage': ui.popup('THE BONE KING IS ENRAGED!', 2, 'counter'); if (ok) sound.noiseBurst({ freq: 200, q: 0.5, dur: 0.8, gain: 0.4 }); break;
      case 'heroDown':
        ui.popup(g.heroes.length > 1 ? `${e.hero.name} KNOCKED OUT!` : 'KNOCKED OUT!', side(e.hero), 'counter');
        input.rumble(1, 1, 400, slotOf(e.hero));
        break;
      case 'win': ui.flash('VICTORY!', g.level && g.level.relic ? `You have the ${g.level.relic.icon} ${g.level.relic.name}!` : `${g.bossName || 'The Bone King'} is beaten!`, 2600, 'fight'); if (ok) { sound.bell(3); sound.cheer(2); } break;
      case 'relicShown': ui.flash(`${e.relic.icon} THE ${e.relic.name.toUpperCase()}!`, 'Grab it from the pedestal!', 2000, 'fight'); if (ok) sound.powerReady(); break;
      case 'lose': ui.flash('DEFEATED', 'Out of lives', 2600, ''); if (ok) sound.bell(2); break;
      default: break;
    }
  }

  showResult(g) {
    const r = g.result;
    const title = this.resultEl.querySelector('.title');
    title.textContent = r.won ? 'VICTORY!' : 'DEFEATED';
    title.className = 'title ' + (r.won ? 'win' : 'lose');
    this.resultEl.querySelector('.method').textContent = r.won
      ? (r.relic ? `You took the ${r.relic.icon} ${r.relic.name} in ${fmt(r.time)}!` : `You beat ${(g.bossName || 'the Bone King').replace(/^The /, 'the ')} in ${fmt(r.time)}!`)
      : `You cleared ${r.rooms - 1} of ${g.rooms.length - 1} rooms · ${fmt(r.time)}`;
    const rows = g.heroes.map((h) => `<tr><td><span style="color:${hex(h.color)}">■</span> ${esc(h.name)}</td><td>${h.kills}</td><td>${h.dmgDealt}</td><td>${meleeOf(g)[h.melee].icon} ${rangedOf(g)[h.ranged].icon}</td></tr>`);
    this.resultEl.querySelector('.stats').innerHTML = '<tr><th>Hero</th><th>Defeated</th><th>Damage</th><th>Gear</th></tr>' + rows.join('')
      + `<tr><td>💎 Gems</td><td colspan="3">${r.gems}</td></tr>`;
  }
}
