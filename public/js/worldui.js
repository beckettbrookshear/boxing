// Everything on screen for the Mega Mix world (game/world.js): your health and
// gear, the four trophies, where you are, a minimap of the islands, the
// "press Y" prompt for the jet and landmarks, the jet's flight readouts,
// floating damage numbers, banners and sounds, and the pause menu.
import { Menu, esc } from './ui.js';
import { offers, trade, traderTitle, traderHello, isFriend } from './game/trade.js';
import { cityPlanFrom, foundCity, cityDone, rentOf, CITY_PRICE } from './game/workers.js';
import { BUILDS, BUILD_IDS, GOODS, underOk, landArea, growPrice, plotPrice, GROW_R, GROW_MAX, PLOT_MAX, PLOT_R, BARTER_BONUS, HAGGLE_MIN } from './game/ranch.js';
import { BOATS } from './game/boats.js';
import { HUNGRY, WELL_FED, hungerLabel, foodName, FILL } from './game/hunger.js';
import { allAddons, isOn, setAddon, onCount, rules } from './game/addons.js';
import { SmithUI } from './smithui.js';
import { POWERS, POWER_IDS, TIER_NAME, activePowers, hex as orbHex } from './game/orbs.js';

// "340 m north-east" from (x, z) to a spot (the map's up is north: -z)
const wayTo = (h, p) => {
  const dx = p.x - h.x, dz = p.z - h.z, d = Math.hypot(dx, dz);
  if (d < 25) return 'right here';
  const dirs = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
  return `${Math.round(d / 10) * 10} m ${dirs[(Math.round(Math.atan2(dz, dx) / (Math.PI / 4)) + 8) % 8]}`;
};
import { GEAR, LANDMARKS, BADGES, ISLANDS, LAKES, RIVERS, WILDWOODS, MAZES, wildwoodEdge, TROPHY_KINDS, MELEE, RANGED, CAMP_IDS, WORLD_R, coastR, groundAt, insideHome, CRAFT, ARTY } from './game/world.js';

const CSS = `
#wd-hud .buildtip { position: absolute; left: 50%; bottom: 24%; transform: translateX(-50%); text-align: center; font-size: clamp(14px, 1.6vw, 24px);
  background: #0009; padding: 0.6vh 1.2vw; border-radius: 10px; white-space: nowrap; }
#wd-hud .buildtip .bad { color: #ff8a7a; }
#wd-hud .food { display: flex; align-items: center; gap: 0.4em; margin-top: 0.4vh; font-size: clamp(11px, 1.1vw, 16px); }
#wd-hud .food .bar.fd { flex: 0 0 55%; height: clamp(7px, 1.1vh, 13px); border-width: 2px; }
#wd-hud .food .bar.fd .fill { background: linear-gradient(#ffc070, #d07a20); transition: width 0.3s; }
#wd-hud .food .bar.fd .fill.low { background: linear-gradient(#ff7a5a, #d0200a); animation: pulse 0.6s infinite alternate; }
#wd-hud .food .txt { text-shadow: 0 1px 2px #000; white-space: nowrap; }
#wd-hud .food .txt.bad { color: #ff9a8a; font-weight: 800; }
#wd-hud .powers { display: flex; flex-wrap: wrap; gap: 0.35em; margin-top: 0.5vh; font-size: clamp(11px, 1.1vw, 16px); font-weight: 800; }
#wd-hud .powers .pw { position: relative; overflow: hidden; padding: 0.15em 0.5em 0.3em; border-radius: 8px; background: #0009; border: 2px solid var(--c);
  box-shadow: 0 0 10px var(--c); text-shadow: 0 1px 2px #000; white-space: nowrap; }
#wd-hud .powers .pw.low { animation: pulse 0.35s infinite alternate; }
#wd-hud .powers .pw.dim { box-shadow: none; opacity: 0.75; }
#wd-hud .powers .pw i { position: absolute; left: 0; bottom: 0; height: 3px; background: var(--c); }
#wd-hud .powers .bag { padding: 0.15em 0.5em; border-radius: 8px; background: #0007; border: 2px solid #fff4; white-space: nowrap; }
#wd-hud .pwtint { position: absolute; inset: 0; pointer-events: none; transition: box-shadow 0.4s; }
#wd-trade .orb { display: inline-block; width: 1.7em; text-align: center; filter: drop-shadow(0 0 6px var(--c)); }
#wd-trade .row .on { color: #9f9; font-weight: 800; margin-left: 0.4em; }
#wd-hud .food.hidden { display: none; }
#wd-hud .heisttip { position: absolute; left: 50%; bottom: 31%; transform: translateX(-50%); font-size: clamp(13px, 1.3vw, 20px); white-space: nowrap; background: rgba(0,0,0,0.45); padding: 0.3em 0.8em; border-radius: 0.6em; text-shadow: 0 1px 2px #000; }
#wd-hud .heisttip.hidden { display: none; }
#wd-hud .landtip { position: absolute; left: 50%; bottom: 27%; transform: translateX(-50%); font-size: clamp(13px, 1.3vw, 20px); opacity: 0.85; white-space: nowrap; }
#wd-trade .panel { min-width: min(620px, 92vw); max-height: 92vh; overflow-y: auto; }
#wd-trade .tpwrap { display: none; position: relative; margin: 0.6vh auto 0; width: min(68vh, 86vw); }
#wd-trade.mapmode .tpwrap { display: block; }
#wd-trade.mapmode .menu, #wd-trade.mapmode .purse { display: none; }
#wd-trade .tpwrap canvas { display: block; width: 100%; aspect-ratio: 1; border-radius: 50%; background: #1d5a8a; cursor: crosshair;
  box-shadow: 0 0 0 4px #c070ff, 0 0 28px #c070ffaa; }
#wd-trade .tpwhere { margin-top: 0.8vh; text-align: center; font-size: clamp(14px, 1.7vw, 22px); font-weight: 800; min-height: 1.4em; }
#wd-trade .tpwhere .bad { color: #ff9a8a; }
#wd-trade h2 { margin: 0 0 0.6vh; }
#wd-trade .says { font-size: clamp(14px, 1.5vw, 22px); color: #ffe9a8; min-height: 1.4em; margin-bottom: 1vh; font-style: italic; }
#wd-trade .purse { font-size: clamp(14px, 1.5vw, 22px); margin-bottom: 1vh; }
#wd-trade .menu { gap: 0.6vh; }
#wd-trade .menu-item { font-size: clamp(13px, 1.45vw, 22px); padding: 0.6vh 1vw; text-align: left; }
#wd-trade .row { display: flex; justify-content: space-between; align-items: center; gap: 1.5em; }
#wd-trade .menu-item .cost { white-space: nowrap; color: #ffd23f; }
#wd-trade .menu-item .cost.get { color: #7cf07c; }
#wd-trade .menu-item.selected .cost { color: #5a2a00; }
#wd-trade .menu-item.selected .cost.get { color: #0a5a0a; }
#wd-trade .row.no { opacity: 0.5; }
#wd-trade .menu-item small { display: block; font-size: 0.72em; opacity: 0.8; font-weight: 600; }
#wd-trade .deal { color: #ff7ad0; font-size: 0.75em; margin-left: 0.4em; }
#wd-trade .tip { margin-top: 1.2vh; font-size: clamp(12px, 1.2vw, 18px); opacity: 0.75; }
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
#wd-hud .help { position: absolute; left: 50%; bottom: 1.6vh; transform: translateX(-50%); font-size: clamp(11px, 1.2vw, 17px); opacity: 0.85; white-space: nowrap; }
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
    // The trade window (game/trade.js): what a townsperson sells and buys
    this.tradeEl = document.createElement('div');
    this.tradeEl.id = 'wd-trade';
    this.tradeEl.className = 'screen hidden';
    this.tradeEl.innerHTML = `<div class="panel"><h2></h2><div class="says"></div><div class="purse"></div><div class="menu"></div>
      <div class="tpwrap"><canvas width="720" height="720"></canvas><div class="tpwhere"></div></div>
      <div class="tip">🎮 A trade · B done &nbsp; ⌨ ↑↓ choose · Enter trade · Esc done · or click</div></div>`;
    this.tradeMenu = new Menu(this.tradeEl.querySelector('.menu'), [], { onBack: () => this.closeTrade() });
    this.smith = new SmithUI(this);   // smelting and forging (smithui.js)
    // The teleport map: point with the mouse, click to go (openTeleportMap)
    const tpc = this.tradeEl.querySelector('.tpwrap canvas');
    const toWorld = (e) => {
      const r = tpc.getBoundingClientRect(), S = tpc.width, k = (S / 2 - 8) / (WORLD_R * 0.88);
      return { x: ((e.clientX - r.left) / r.width * S - S / 2) / k, z: ((e.clientY - r.top) / r.height * S - S / 2) / k };
    };
    tpc.addEventListener('mousemove', (e) => { if (this.tpMap) Object.assign(this.tpMap, toWorld(e), { mouse: true }); });
    tpc.addEventListener('click', (e) => { if (this.tpMap) { Object.assign(this.tpMap, toWorld(e)); this.teleportGo(); } });
    this.actions = actions;
    const before = document.getElementById('pad-status');
    for (const el of [this.hud, this.pauseEl, this.tradeEl]) document.body.insertBefore(el, before);
    this.pauseMenu = new Menu(this.pauseEl.querySelector('.menu'), [
      { label: 'Resume', action: actions.resume },
      ...(actions.commands ? [{ label: '⌨️ Commands <small>(or press ⌘ Command + Control, or /, in the game)</small>', action: actions.commands }] : []),
      ...(actions.weapons ? [{ label: '🗡️ My weapons <small>(the ones you forged)</small>', action: actions.weapons }] : []),
      ...(actions.addons ? [{ label: () => `🧩 Add-ons <small>(${onCount()} on)</small>`, action: actions.addons }] : []),
      { label: 'Quit to Menu', action: actions.quit },
    ], { onBack: actions.resume });
    this.nums = [];
  }

  show(screen) {
    this.hud.classList.toggle('hidden', screen !== 'world' && screen !== 'worldPause' && screen !== 'worldTrade');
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
        <div class="stats"></div><div class="zone hidden"></div><div class="quests"></div></div>
      <div class="boss hidden"><div class="name"></div><div class="bar"><div class="fill"></div></div></div>
      <div class="talk hidden"></div>
      ${world.locals.map((h, i) => `<div class="player" data-i="${i}">
        <div class="pwtint"></div>
        <div class="scope hidden"><div class="dot"></div><div class="tip">🎯 Stick aim · A shoot · B close scope</div></div>
        <div class="warn hidden"></div><div class="buildtip hidden"></div><div class="landtip hidden"></div><div class="heisttip hidden"></div>
        <div class="card">${world.locals.length > 1 ? `<div class="who" style="color:${hex(h.color)}">${h.name}</div>` : ''}<div class="bar hp"><div class="fill"></div></div>
          <div class="food"><span class="ico">🍗</span><div class="bar fd"><div class="fill"></div></div><span class="txt"></span></div>
          <div class="powers hidden"></div>
          <div class="gear"><span class="melee"></span><span class="ranged"></span><span class="wings hidden"></span></div>
          <div class="fly hidden"></div><div class="state hidden"></div><div class="down hidden"></div></div>
        <div class="prompt hidden"></div></div>`).join('')}
      <canvas class="map${world.locals.length > 1 ? ' mid' : ''}" width="240" height="240"></canvas>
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
    this.set(this.q('.place'), 'place', g.island ? esc(g.island.name) : g.forest ? esc(g.forest.name) : g.maze ? esc(g.maze.name) : g.river ? esc(g.river.name) : g.kind === 'sea' ? (lake ? lake.name : w.map === 'sky' ? 'Above the clouds' : 'Over the sea') : 'Countryside');
    for (const el of this.hud.querySelectorAll('.trophies span')) el.classList.toggle('won', !!w.trophies[el.dataset.k]);
    const freed = CAMP_IDS.filter((c) => w.liberated[c]).length;
    const zones = w.war ? ` &nbsp; ⚔️ Zones ${w.war.securedCount} / ${w.war.zones.length}` : '';
    const bag = w.ranch.bagText();
    this.set(this.q('.stats'), 'stats', `🪙 ${w.gold}${bag ? ` &nbsp; 🧺 ${bag}` : ''} &nbsp; 🚩 Camps freed ${freed} / ${CAMP_IDS.length}${zones}${w.carrying ? ' &nbsp; 📦' : ''}${w.warWon ? ' &nbsp; 🎉 War won!' : ''}`);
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
    w.locals.forEach((h, i) => {
      const el = this.players[i], view = sc.views[i], j = w.jets[i], k = `${i}:`;
      el.style.left = view.rect.x + 'px';
      el.style.width = view.rect.w + 'px';
      const $ = (sel) => el.querySelector(sel);
      const fill = $('.hp .fill');
      const pct = Math.max(0, h.hp) / h.maxHp * 100;
      fill.style.width = pct + '%';
      fill.classList.toggle('low', pct < 30);
      // The food meter (game/hunger.js)
      const food = $('.food'), fv = h.hunger ?? 100;
      food.classList.toggle('hidden', !!w.noHunger);
      if (!w.noHunger) {
        const ff = food.querySelector('.fill'), tx = food.querySelector('.txt');
        ff.style.width = fv + '%';
        ff.classList.toggle('low', fv < HUNGRY);
        tx.classList.toggle('bad', fv < HUNGRY);
        const has = w.ranch && Object.keys(FILL).some((g) => (w.ranch.bag[g] || 0) > 0);
        this.set(tx, k + 'food', `${hungerLabel(fv)}${fv < WELL_FED && has ? ' · LB / Q: eat' : fv < HUNGRY && !has ? ' · find food!' : ''}`);
      }
      // Powers (game/orbs.js): a chip for each one that's on, and for each
      // blast power charging back up, then the button for the powers menu
      const pw = $('.powers'), act = activePowers(h), owned = w.orbs ? w.orbs.ownedCount : 0;
      pw.classList.toggle('hidden', !act.length && !owned);
      this.set(pw, k + 'pw', act.map((a) => a.on
        ? `<span class="pw${a.stuck ? ' low' : ''}" style="--c:${orbHex(a.power.color)}">${a.power.icon} ${a.stuck ? 'GET OUT OF THE WALL' : 'ON'}</span>`
        : `<span class="pw dim" style="--c:${orbHex(a.power.color)}">${a.power.icon} ${Math.ceil(a.charging)}s<i style="width:${(a.frac * 100).toFixed(0)}%"></i></span>`).join('')
        + (owned ? `<span class="bag">✨ ${owned}/${POWER_IDS.length} powers · ${this.bagKey(h)}</span>` : ''));
      // A glow around your view in the color of your powers (you can't see
      // yourself in first person)
      const on = act.filter((a) => a.on);
      const tint = on.length ? on.slice(0, 3).map((a, n) => `inset 0 0 ${40 + n * 25}px ${n * 4}px ${orbHex(a.power.color)}${a.stuck && Math.floor(performance.now() / 250) % 2 ? '22' : '44'}`).join(', ') : 'none';
      this.set($('.pwtint'), k + 'tint', '');
      if (this.last[k + 'tintS'] !== tint) { this.last[k + 'tintS'] = tint; $('.pwtint').style.boxShadow = tint; }
      const m = MELEE[h.melee], r = h.ranged ? RANGED[h.ranged] : null;
      const T = w.tunnels, both = T && T.hasJack && T.hasShovel;
      const digLabel = h.digTool === 'jackhammer' ? `⚒️ Jackhammer · hold A drills${both ? ' · B: 🪏' : ''}` : `🪏 Shovel · A digs${both ? ' · B: ⚒️' : ''}`;
      this.set($('.melee'), k + 'm', h.under ? digLabel : `${m.icon} ${m.name}${T && T.hasShovel ? ' · 🪏' : ''}${T && T.hasJack ? ' · ⚒️' : ''}`);
      this.set($('.ranged'), k + 'r', r ? `${r.icon} ${r.name} ${r.infinite ? '∞' : '×' + h.arrows}` : '🏹 No bow yet');
      const fly = $('.fly'), st = $('.state');
      const wg = $('.wings'), forever = rules.endlessFireworks || w.testMode;
      wg.classList.toggle('hidden', !h.elytra);
      if (h.elytra) this.set(wg, k + 'wg', `🪽 ${this.wingKey(h)} · 🎆 ${forever ? '∞' : h.fireworks || 0}`);
      fly.classList.toggle('hidden', !h.inJet && !h.glide);
      if (h.glide) this.set(fly, k + 'fly', `🪽 Height ${Math.round(h.glide.agl)} m · Speed ${Math.round(h.glide.speed * 3.6)} km/h · ${h.glide.boostT > 0 ? '🎆 WHOOSH!' : `${this.wingKey(h)}: firework`}`);
      const onWheels = CRAFT[j.craft] && CRAFT[j.craft].ground;
      const A = ARTY[j.arty || (onWheels ? 'rockets' : 'bomb')], ammo = !j.arty || j.arty === 'bomb' ? (j.bombs ?? 8) : j.ammo ? j.ammo[j.arty] : A.ammo;
      const bombs = j.craft === 'digger' ? '' : ` · <b>${A.icon} ${A.name} ${ammo}/${A.ammo}</b> <small>(X fire · View/C switch)</small>`;
      const missile = onWheels ? '' : j.missileCD > 0 ? ` · 🚀 ${j.missileCD.toFixed(1)}s` : ` · 🚀 ${!j.landed && !j.scope && w.missileTarget(j) ? 'LOCK' : 'READY'}`;
      if (h.inJet) this.set(fly, k + 'fly', `✈️ Height ${Math.max(0, Math.round(j.agl))} m · Speed ${Math.round(j.speed * 3.6)} km/h · ${j.spool > 0.05 ? '🔥' : '💤'} Engines: Y${bombs}${missile}`);
      $('.scope').classList.toggle('hidden', !((h.inJet && j.alive && j.scope) || (!h.inJet && h.scope)));
      st.classList.toggle('hidden', !h.inJet || !j.status);
      if (h.inJet && j.status) this.set(st, k + 'st', j.status);
      const down = $('.down');
      down.classList.toggle('hidden', h.alive);
      if (!h.alive) this.set(down, k + 'down', `Knocked out · back home in ${Math.max(0, 3 - h.deadT).toFixed(1)}s`);
      // Building on your land (game/ranch.js): what you're placing, and the hint
      const bt = $('.buildtip'), pl = h.placing, onLand = !h.inJet && !h.glide && !h.inBuilding && h.alive && !h.under && w.ranch.inLand(h.x, h.z, -2);
      bt.classList.toggle('hidden', !pl);
      if (pl) {
        const d = BUILDS[pl.type];
        this.set(bt, k + 'bt', `${d.icon} <b>${esc(d.name)}</b>${d.price ? ` · ${d.price} 🪙` : ''} ${pl.ok ? '✅' : `<span class="bad">✖ ${esc(pl.why)}</span>`}${pl.type === 'tube' ? `<br>${pl.laying ? '🟢 <b>Laying tubes</b>: walk and they go down · A stop' : 'A: start laying tubes as you walk'}` : ''}<br><small>🎮 A ${d.tool ? 'pick up' : pl.type === 'tube' ? 'lay on/off' : 'place'} · LB/RB turn · B stop · View menu &nbsp; ⌨ click / J · Q/E · K · C</small>`);
      }
      const lt = $('.landtip'), deep = !!h.under && h.alive;
      const wild = !h.glide && !onLand && !deep && !pl && !h.inBuilding && !h.jail && w.ranch.barterSpot(h);
      lt.classList.toggle('hidden', !(onLand || deep || wild) || !!pl);
      if ((onLand || deep || wild) && !pl) this.set(lt, k + 'lt', deep ? '⛏️ Your tunnels · 🔨 View button / C: build' : onLand ? '🏡 Your land · 🔨 View button / C: build' : '🤝 Like this spot? View button / C: barter for the land');
      // In a grocery store or bank, or on the run (game/heist.js)
      const ht = $('.heisttip'), heist = w.heist && h.alive && !h.inJet ? w.heist.hint(h) : '';
      ht.classList.toggle('hidden', !heist);
      if (heist) this.set(ht, k + 'ht', heist);
      const warn = $('.warn');
      warn.classList.toggle('hidden', !h.inJet || !j.warn);
      if (h.inJet && j.warn) this.set(warn, k + 'warn', j.warn);
      // "Press Y" prompt
      const pr = $('.prompt');
      const use = h.alive && !h.inJet ? h.use : null;
      const p = use && sc.project({ x: use.x, y: use.y ?? 4.5, z: use.z }, view);
      pr.classList.toggle('hidden', !use || p.behind);
      if (use && !p.behind) {
        pr.style.left = p.x - view.rect.x + 'px';
        pr.style.top = p.y + 'px';
        const won = use.kind === 'mission' && w.trophies[use.landmark.kind] ? ' <small>(🏆 won, play again?)</small>' : use.kind === 'talk' && use.npc.mark ? ` ${use.npc.mark === '!' ? '❗' : '❓'}` : '';
        const warp = use.warp ? `<br><b>${this.warpKey(h)}</b>: ${esc(use.warp.label)}` : '';   // tunnel ladders (game/tunnels.js)
        this.set(pr, k + 'pr', `<b>${this.useKey(h)}</b>: ${esc(use.label)}${won}${warp}`);
      }
    });
    const h = h0;
    this.set(this.q('.help'), 'help', w.locals.length > 1
      ? '🎮 On foot: left stick walk · right stick look · A attack · X shoot · B roll · Y use · LB eat · Aircraft: A guns · X artillery (View: switch) · B scope · RS missile · ⌨ Missile U, or V / Enter on split keyboard'
      : h.tower ? '🎯 Sniper tower: stick aim · A shoot · Y / B climb down · ⌨ WASD · J · I'
      : h.glide ? '🪽 Elytra: steer down = fast, up = climb · LT firework · View camera · ⌨ mouse / arrows / WASD · Space firework · C camera · land gently'
      : h.inJet && CRAFT[w.jets[0].craft].digger
        ? `🎮 Excavator: stick drive · A ${w.jets[0].under ? 'dig' : 'dig your mine'} · X ${w.jets[0].under ? 'drive up out of the tunnels' : 'drive down into a tunnel'} · RS warp · LB/RB stop · Y get out · ⌨ WASD · J · L · U warp · Q/E · I`
      : h.inJet && CRAFT[w.jets[0].craft].mech
        ? '🎮 Battle Mech: stick walk & turn · A arm cannons · X heavy weapon (View: switch) · RS jump & stomp · B scope · LT/RT run · LB/RB stop · Y get out · ⌨ WASD · J · L · U jump · Space run · I'
      : h.inJet && CRAFT[w.jets[0].craft].dragon
        ? '🎮 Dragon: stick steer (up = climb) · hold A breathe fire · X fireball · RS missile · LB/RB hover · LT/RT fly fast · Y land & get off · ⌨ WASD · J · L · U · Q/E · Space · I'
      : h.inJet
        ? `🎮 Stick steer (up = climb) · A guns · X artillery · View switch · B scope${CRAFT[w.jets[0].craft].ground ? '' : ' · RS missile'} · LB/RB stop & hover · LT/RT boost · Y engines (landed: get out) · ⌨ WASD · J · L · K${CRAFT[w.jets[0].craft].ground ? '' : ' · U'} · Q/E · Space · I`
        : `🎮 Left stick walk · right stick look · A punch / swing · X ${h.ranged === 'rifle' ? 'rifle' : h.ranged === 'sniper' ? 'sniper' : h.ranged === 'pistol' ? 'pistol' : 'bow'} · B roll · Y use${w.noHunger ? '' : ' · LB eat'}${h.elytra ? ' · LT / Space fly' : ''} · ⌨ WASD · double-click for mouse look · arrows look · click · right-click · K · I${w.noHunger ? '' : ' · Q eat'}`);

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
  // The map: the little one in the corner, or (c, S, f) the big one for
  // picking where to teleport (f: how much bigger its icons are)
  drawMap(c = this.map, S = 240, f = 1) {
    // (out far enough to show the offshore islands)
    const w = this.world, k = (S / 2 - 8) / (WORLD_R * 0.88);
    const X = (x) => S / 2 + x * k, Z = (z) => S / 2 + z * k;
    c.clearRect(0, 0, S, S);
    // On the Sky Islands map (game/maps.js) the water is open sky: pale blue
    const sky = w.map === 'sky', water = sky ? '#bfe0f5' : '#2a78b0';
    if (sky) { c.fillStyle = water; c.fillRect(0, 0, S, S); }
    // The continent, its lakes, and the islands in them
    c.fillStyle = '#5a9a42';
    c.beginPath();
    for (let i = 0; i <= 72; i++) { const a = (i / 72) * Math.PI * 2, r = coastR(Math.cos(a), Math.sin(a)); c.lineTo(X(Math.cos(a) * r), Z(Math.sin(a) * r)); }
    c.fill();
    c.fillStyle = water;
    for (const l of LAKES) { c.beginPath(); c.arc(X(l.x), Z(l.z), l.r * k, 0, 7); c.fill(); }
    // Rivers, with their bridges, and the Wildwoods (with their clearings)
    c.strokeStyle = water; c.lineCap = 'round'; c.lineJoin = 'round';
    for (const rv of RIVERS) { c.lineWidth = Math.max(2, rv.w * k); c.beginPath(); for (const p of rv.pts) c.lineTo(X(p.x), Z(p.z)); c.stroke(); }
    c.fillStyle = '#c89a62';
    for (const rv of RIVERS) for (const b of rv.bridges) c.fillRect(X(b.x) - 2, Z(b.z) - 2, 4, 4);
    // Maze forests: a darker green patch with a little winding-path squiggle
    for (const m of MAZES) {
      c.fillStyle = '#2f6e2a'; c.beginPath();
      for (let i = 0; i <= 36; i++) { const a = (i / 36) * Math.PI * 2, r = m.edge(m.x + Math.cos(a), m.z + Math.sin(a)); c.lineTo(X(m.x + Math.cos(a) * r), Z(m.z + Math.sin(a) * r)); }
      c.fill();
      c.strokeStyle = '#c89a62'; c.lineWidth = 1.5; c.beginPath();
      const s = m.r * k * 0.5;
      c.moveTo(X(m.x) - s, Z(m.z) - s * 0.5); c.lineTo(X(m.x) + s * 0.5, Z(m.z) - s * 0.5); c.lineTo(X(m.x) + s * 0.5, Z(m.z)); c.lineTo(X(m.x) - s * 0.5, Z(m.z)); c.lineTo(X(m.x) - s * 0.5, Z(m.z) + s * 0.5); c.lineTo(X(m.x) + s, Z(m.z) + s * 0.5);
      c.stroke();
    }
    for (const f of WILDWOODS) {
      c.fillStyle = '#1f5a24'; c.beginPath();
      for (let i = 0; i <= 36; i++) { const a = (i / 36) * Math.PI * 2, r = wildwoodEdge(f, f.x + Math.cos(a), f.z + Math.sin(a)); c.lineTo(X(f.x + Math.cos(a) * r), Z(f.z + Math.sin(a) * r)); }
      c.fill();
      c.fillStyle = '#7ac24a'; c.beginPath(); c.arc(X(f.x), Z(f.z), 2, 0, 7); c.fill();
    }
    for (const is of ISLANDS) {
      if (!is.island) continue;
      c.fillStyle = '#e8d49a'; c.beginPath(); c.arc(X(is.x), Z(is.z), Math.max(3, is.r * k), 0, 7); c.fill();
    }
    c.font = `${18 * f}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const is of ISLANDS) {
      if (is.town) c.fillText('🏠', X(is.x), Z(is.z));
      if (is.mine) {   // a little grey mountain with a gold dot of ore
        const mx = X(is.x), mz = Z(is.z);
        c.fillStyle = '#8a857e'; c.beginPath(); c.moveTo(mx - 8, mz + 6); c.lineTo(mx, mz - 7); c.lineTo(mx + 8, mz + 6); c.fill();
        c.fillStyle = '#ffcc22'; c.beginPath(); c.arc(mx, mz + 2, 2, 0, 7); c.fill();
      }
      if (is.camp) { c.fillStyle = w.liberated[is.id] ? '#3a6ae0' : '#d03020'; c.fillRect(X(is.x) - 2, Z(is.z) - 10, 3, 16); c.fillRect(X(is.x) + 1, Z(is.z) - 10, 9, 6); }
    }
    // Where your quests point
    for (const q of w.activeQuests) {
      const tgt = q.type === 'fetch' ? (w.carrying === q.id ? ISLANDS.find((i) => i.id === q.town) : ISLANDS.find((i) => i.id === q.where))
        : q.type === 'liberate' ? ISLANDS.find((i) => i.id === q.camp) : ISLANDS.find((i) => i.id === q.town);
      if (tgt) { c.strokeStyle = '#ffd23f'; c.lineWidth = 3; c.beginPath(); c.arc(X(tgt.x), Z(tgt.z), (11 + Math.sin(performance.now() / 200) * 2) * f, 0, 7); c.stroke(); }
    }
    // War zones: crossed swords, red while the battle's on, blue once secured
    if (w.war) for (const zn of w.war.zones) {
      c.fillStyle = zn.secured ? '#3a6ae0' : '#d03020';
      c.beginPath(); c.arc(X(zn.x), Z(zn.z), 7 * f, 0, 7); c.fill();
      c.fillStyle = '#fff'; c.font = `${10 * f}px sans-serif`; c.fillText('⚔', X(zn.x), Z(zn.z) + 1);
      c.font = `${18 * f}px sans-serif`;
    }
    // The power dungeons' gates (game/orbs.js): a dot in the power's color,
    // with a tick once you've won it
    if (w.orbs) for (const v of w.orbs.vaults) {
      const p = POWERS[v.kind], won = w.orbs.owned[v.kind];
      c.fillStyle = won ? '#0008' : orbHex(p.color); c.strokeStyle = won ? orbHex(p.color) : '#000'; c.lineWidth = 2;
      c.beginPath(); c.arc(X(v.x), Z(v.z), 6 * f, 0, 7); c.fill(); c.stroke();
      c.font = `${9 * f}px sans-serif`; c.fillStyle = '#fff'; c.fillText(won ? '✓' : p.icon, X(v.x), Z(v.z) + 1);
      c.font = `${18 * f}px sans-serif`;
    }
    // Your boats (game/boats.js)
    if (w.boats) { c.font = `${13 * f}px sans-serif`; for (const b of w.boats.list) if (!b.rider) c.fillText(BOATS[b.kind].icon, X(b.x), Z(b.z)); c.font = `${18 * f}px sans-serif`; }
    for (const l of LANDMARKS) {
      if (w.trophies[l.kind]) { c.fillStyle = '#ffd23f'; c.beginPath(); c.arc(X(l.x), Z(l.z), 12 * f, 0, 7); c.fill(); }
      c.fillText(l.icon, X(l.x), Z(l.z));
    }
    w.heroes.forEach((h, i) => {
      const j = w.jets[i];
      if (j.alive && !h.inJet && !h.remote) { c.fillStyle = '#ffffff'; c.fillText('✈', X(j.x), Z(j.z)); }
      // Each player: an arrow pointing where they're heading
      const px = h.inJet ? j.x : h.x, pz = h.inJet ? j.z : h.z;
      const ang = h.inJet ? Math.atan2(Math.cos(j.yaw), Math.sin(j.yaw)) : h.face;
      c.save();
      c.translate(X(px), Z(pz));
      c.rotate(ang);
      c.scale(f, f);
      c.fillStyle = w.locals.length > 1 || h.remote ? hex(h.color) : '#ff3b2f'; c.strokeStyle = '#fff'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(9, 0); c.lineTo(-6, -6); c.lineTo(-3, 0); c.lineTo(-6, 6); c.closePath(); c.fill(); c.stroke();
      c.restore();
    });
  }

  // The "use" button for a player: Y on a controller, or their keyboard key
  // The X button (shoot) for the same player
  warpKey(h) {
    const slot = h.slot == null ? null : this.input.slots[h.slot];
    if (!slot) return 'X / L';
    return slot.pad ? 'X' : slot.label.includes('left') ? 'R' : 'L';
  }

  // The powers button: RS on a controller (click the right stick), or U
  bagKey(h) {
    const slot = h.slot == null ? null : this.input.slots[h.slot];
    if (!slot) return this.input.pads && this.input.pads.length ? 'RS / U' : 'U';
    return slot.power || 'U';
  }

  // The elytra button (game/elytra.js): a trigger, or Space
  wingKey(h) {
    const slot = h.slot == null ? null : this.input.slots[h.slot];
    if (!slot) return this.input.pads && this.input.pads.length ? 'LT / Space' : 'Space';
    return slot.pad ? 'LT' : slot.label.includes('right') ? 'M' : 'Space';
  }

  useKey(h) {
    const slot = h.slot == null ? null : this.input.slots[h.slot];
    if (!slot) return 'Y / I';
    return slot.pad ? 'Y' : slot.label.includes('left') ? 'T' : 'I';
  }

  // Show what someone said in the talk box for a few seconds
  // ---------------------------------------------------------------- building
  // The build menu (in the trade window): pick something, then place it on your land
  openBuild(hero, page = null) {
    this.trading = { build: true, hero };
    const w = this.world, r = w.ranch;
    if (page === 'land') { this.openLand(hero); return; }
    if (page === 'barter' || (!hero.under && !r.inLand(hero.x, hero.z, -6) && !r.atMine(hero.x, hero.z))) { this.openBarter(hero); return; }
    // Out at your open-pit mine (off your land): only what goes in a mine
    const atMine = !hero.under && !r.inLand(hero.x, hero.z, -6);
    if (atMine) page = 'industrial';
    // Inside your house: furniture. Outside: everything else.
    // Down in your tunnels: like your house, plus workshops and machines
    const under = !!hero.under, indoors = !under && insideHome(hero.x, hero.z);
    const ind = page === 'industrial';
    this.tradeEl.querySelector('h2').textContent = ind ? (atMine ? '⛏️ Your mine' : '🏭 Industrial') : under ? '⛏️ Build in your tunnels' : indoors ? '🛋️ Furnish your house' : '🔨 Build on your land';
    this.tradeEl.querySelector('.says').textContent = ind ? (atMine ? 'Blasting charges blow your mine wider and deeper, and throw up ore. Stand well back!'
      : 'Heavy industry: blast out a mine, milk and harvest by machine, smelt and refine what you dig up, and ship it all off by freight truck.') : under ? 'Your tunnels are your underground home! Beds, furniture, workshops and machines all go down here (animals and fields need the sun).'
      : indoors ? 'Make it yours! Furniture goes anywhere in the house (but keep a way to your bed).'
      : 'Build anything: a ranch, a farm, a blacksmith\'s, a warehouse... Sell what you make in town! (Go inside your house to place furniture.)';
    this.tradeEl.querySelector('.purse').innerHTML = `🪙 <b>${w.gold}</b> gold${r.bagText() ? ` &nbsp; 🧺 ${r.bagText()}` : ''} &nbsp; 🏗️ ${r.things.length} built · 🐾 ${r.animals.length} animals`;
    const makes = (d) => (d.ores ? ` → ${Object.keys(d.ores).map((k) => GOODS[k].icon).join('')}` : d.makes ? ` → ${GOODS[d.makes].icon}` : '');
    this.tradeMenu.items = [
      // The industrial page: back to the rest, first
      ...(ind && !atMine ? [{ label: '‹ Back to everything else', action: () => { this.tradeMenu.index = 0; this.openBuild(hero); } }] : []),
      ...BUILD_IDS.filter((id) => (atMine ? BUILDS[id].mine : (BUILDS[id].both || !!BUILDS[id].industrial === ind || (under && BUILDS[id].tunnel)) && (under ? underOk(BUILDS[id]) : BUILDS[id].tool || !!BUILDS[id].indoor === indoors))).map((id) => {
        const d = BUILDS[id], ok = d.tool || w.gold >= d.price || r.hasBag(d);
        const needs = d.needs ? Object.entries(d.needs).map(([g, n]) => `${n > 1 ? n : ''}${GOODS[g].icon}`).join(' + ') + ' → ' : '';
        return {
          label: () => `<span class="row${ok ? '' : ' no'}"><span>${d.icon} ${esc(d.name)}${makes(d)}<small>${needs ? esc(needs) : ''}${esc(d.desc)}</small></span>${d.price ? `<span class="cost">${d.price} 🪙</span>` : ''}</span>`,
          action: () => { r.startPlacing(hero, id); this.closeTrade(true); },
        };
      }),
      // ...and from everything else, a way into it (not inside your house)
      ...(!ind && !indoors && !under ? [{ label: `<span class="row"><span>🗺️ Land &amp; farmland ›<small>Build a city, turn this whole plot into farmland, grow your home land, or buy the plot next door (${r.plots.length} of ${PLOT_MAX} bought)</small></span></span>`, action: () => { this.tradeMenu.index = 0; this.openBuild(hero, 'land'); } }] : []),
      ...(!ind && !indoors ? [{ label: `<span class="row"><span>🏭 Industrial ›<small>${BUILD_IDS.filter((id) => BUILDS[id].industrial && (!under || underOk(BUILDS[id]))).map((id) => BUILDS[id].icon).join(' ')}</small></span></span>`, action: () => { this.tradeMenu.index = 0; this.openBuild(hero, 'industrial'); } }] : []),
      { label: '👋 Done', action: () => this.closeTrade(true) },
    ];
    this.tradeMenu.index = Math.min(this.tradeMenu.index, this.tradeMenu.items.length - 1);
    this.tradeMenu.render();
  }

  // Buying land: grow the circle round your house, or buy a plot next to the
  // land you're standing on (game/ranch.js grow, buyPlot)
  openLand(hero) {
    const w = this.world, r = w.ranch;
    this.tradeEl.querySelector('h2').textContent = '🗺️ Your land';
    this.tradeEl.querySelector('.says').textContent = 'Farm the land you\'re standing on in one go, or get more of it: new plots join on next to the land you\'re on. Or go anywhere out in the world and press View / C to barter for the land there!';
    this.tradeEl.querySelector('.purse').innerHTML = `🪙 <b>${w.gold}</b> gold &nbsp; 🏡 home land ${Math.round(landArea().r * 2)} m across · 🗺️ ${r.plots.length} of ${PLOT_MAX} plots`;
    const row = (icon, name, desc, price, why, action) => ({
      label: () => `<span class="row${why ? ' no' : ''}"><span>${icon} ${esc(name)}<small>${esc(why || desc)}</small></span>${price ? `<span class="cost">${price} 🪙</span>` : ''}</span>`,
      action: () => {
        if (why) { if (this.sound.ok) this.sound.tone({ freq: 220, endFreq: 160, dur: 0.12, gain: 0.06 }); return; }
        action();
        this.openLand(hero);
      },
    });
    const dirs = ['east ➡️', 'south ⬇️', 'west ⬅️', 'north ⬆️'];
    const gw = r.growWhy(), here = r.landAt(hero.x, hero.z, -6), which = here && here !== landArea() ? 'this plot' : 'your home land';
    // Farmland: fill the land you're on with fields
    const farm = [['wheat', '🌾', 'wheat fields'], ['carrots', '🥕', 'carrot patches'], ['mixed', '🌾🥕', 'rows of wheat and carrots']].map(([crop, icon, what]) => {
      const spots = r.farmSpots(hero.x, hero.z, crop), cost = spots.reduce((a, f) => a + BUILDS[f.type].price, 0);
      const why = !here ? 'Stand on your land' : !spots.length ? 'No room left for fields here' : w.gold < BUILDS[spots[0].type].price ? `Need ${BUILDS[spots[0].type].price - w.gold} more 🪙` : '';
      return row(icon, `Farm all of ${which}: ${what}`, `${spots.length} fields in every free spot${w.gold < cost ? ` (you can pay for some of them now)` : ''}`, cost, why, () => r.farmAll(hero.x, hero.z, crop));
    });
    const fields = r.fieldsHere(hero.x, hero.z).length;
    // A city, built by your Work Robots, on a plot you bought
    const city = here && here.city ? here.city : null;
    const cityRow = city
      ? { label: () => `<span class="row"><span>🏙️ ${esc(city.name)}<small>${cityDone(city)} of ${city.bldgs.length} buildings up · ${city.people ? city.people.length : 0} people · all your cities pay ${rentOf(r)} 🪙 rent a minute</small></span></span>`, action: () => {} }
      : (() => {
        const c = cityPlanFrom(r, hero.x, hero.z);
        return row('🏙️', c.buy ? 'Build a city next to your land' : 'Build a city on this plot', `${c.buy ? 'Buys the plot next door for it. ' : ''}Your Work Robots build it, building by building (each paid for as it starts), and the buildings pay rent every minute`, c.cost || CITY_PRICE, c.why, () => foundCity(r, hero.x, hero.z));
      })();
    this.tradeMenu.items = [
      { label: '‹ Back to building', action: () => { this.tradeMenu.index = 0; this.openBuild(hero); } },
      cityRow,
      ...farm,
      ...(fields ? [row('🧹', `Dig up all ${fields} fields on ${which}`, 'Half their gold back', 0, '', () => r.clearFields(hero.x, hero.z))] : []),
      row('🏡', 'Grow your home land', `${GROW_R * 2} m wider all round your house`, r.grown < GROW_MAX ? growPrice(r.grown) : 0, gw, () => r.grow()),
      ...dirs.map((d, k) => {
        const p = r.plotSpot(hero.x, hero.z, k), why = r.plotWhy(p.x, p.z);
        return row('🚩', `Buy the plot to the ${d}`, `A new field 32 m across, joined on to the ${d.split(' ')[0]} of this land`, r.plots.length < PLOT_MAX ? plotPrice(r.plots.length) : 0, why, () => r.buyPlot(p.x, p.z));
      }),
      { label: '👋 Done', action: () => this.closeTrade(true) },
    ];
    this.tradeMenu.index = Math.min(this.tradeMenu.index, this.tradeMenu.items.length - 1);
    this.tradeMenu.render();
  }

  // Bartering for land anywhere out in the world (game/ranch.js barterPlot):
  // the landowner asks a price, you haggle, then pay in gold, goods or both
  openBarter(hero) {
    const w = this.world, r = w.ranch, base = plotPrice(r.plots.length);
    let b = this.barter;
    if (!b || Math.hypot(b.x - hero.x, b.z - hero.z) > 6 || b.base !== base) {
      const names = ['Farmer Hollis', 'Old Mags', 'Squire Pell', 'Widow Tansy', 'Big Rufus', 'Granny Oak', 'Ned the Herder', 'Lady Brisk'];
      b = this.barter = { x: hero.x, z: hero.z, base, ask: base, tries: 3, owner: names[Math.floor(Math.random() * names.length)], said: '' };
      b.said = `"This bit of land? It's yours for ${b.ask} 🪙... or the same worth in goods. I do love a good trade."`;
    }
    this.trading = { build: true, hero };
    this.tradeEl.querySelector('h2').textContent = `🤝 Barter for land · ${b.owner}`;
    this.tradeEl.querySelector('.says').textContent = b.said;
    const worth = r.barterWorth();
    this.tradeEl.querySelector('.purse').innerHTML = `🪙 <b>${w.gold}</b> gold${r.bagText() ? ` &nbsp; 🧺 ${r.bagText()}` : ''} &nbsp; 🤝 spare goods worth <b>${worth}</b> 🪙 to them (${Math.round((BARTER_BONUS - 1) * 100)}% over the shop price) · 🗺️ ${r.plots.length} of ${PLOT_MAX} plots`;
    const bad = () => { if (this.sound.ok) this.sound.tone({ freq: 220, endFreq: 160, dur: 0.12, gain: 0.06 }); };
    const list = (goods) => Object.entries(goods).map(([k, n]) => `${n} ${GOODS[k].icon}`).join(' ') || 'nothing';
    const pay = (icon, name, desc, mode) => {
      const why = r.barterWhy(b.x, b.z, b.ask, mode);
      return {
        label: () => `<span class="row${why ? ' no' : ''}"><span>${icon} ${esc(name)}<small>${esc(why || desc)}</small></span><span class="cost">${b.ask} 🪙</span></span>`,
        action: () => {
          if (why) { bad(); return; }
          r.barterPlot(b.x, b.z, b.ask, mode);
          this.barter = null;
          this.tradeMenu.index = 0;
          this.openLand(hero);
          this.tradeEl.querySelector('.says').textContent = `${b.owner}: "A fair trade! Mind you look after it." The land is yours: build on it, farm it, or put a city on it.`;
        },
      };
    };
    const g = r.barterGoods(b.ask), mix = r.barterGoods(b.ask);
    const mixGold = Math.max(0, b.ask - mix.worth);
    this.tradeMenu.items = [
      {
        label: () => `<span class="row${b.tries ? '' : ' no'}"><span>💬 Haggle<small>${b.tries ? `Try to talk the price down (${b.tries} ${b.tries === 1 ? 'go' : 'goes'} left), but push too hard and it goes up` : `${b.owner} won't haggle any more`}</small></span></span>`,
        action: () => {
          if (!b.tries) { bad(); return; }
          b.tries--;
          const floor = Math.round(b.base * HAGGLE_MIN);
          if (b.ask > floor && Math.random() < 0.6) {
            b.ask = Math.max(floor, Math.round(b.ask * (0.85 + Math.random() * 0.07) / 5) * 5);
            b.said = [`"Hmm... alright, ${b.ask} 🪙. But not a coin less!"`, `"You drive a hard bargain. ${b.ask} 🪙, then."`, `"Fine, fine. ${b.ask} 🪙 and you've robbed me."`][Math.floor(Math.random() * 3)];
            if (this.sound.ok) this.sound.tone({ freq: 500, endFreq: 800, dur: 0.15, gain: 0.07 });
          } else {
            b.ask = Math.round(b.ask * 1.06 / 5) * 5;
            b.tries = 0;
            b.said = `"Now you're insulting me! It's ${b.ask} 🪙 now, take it or leave it."`;
            bad();
          }
          this.openBarter(hero);
        },
      },
      pay('🪙', 'Pay in gold', `A plot ${PLOT_R * 2} m across, right where you're standing`, 'gold'),
      pay('🧺', 'Barter goods', `Hand over ${list(g.goods)} (worth ${g.worth} 🪙 to them). Your workshops keep what they need`, 'goods'),
      pay('🤝', 'Goods and gold', `${list(mix.goods)}${mixGold ? ` + ${mixGold} 🪙` : ''}`, 'mix'),
      { label: '👋 No deal', action: () => this.closeTrade(true) },
    ];
    this.tradeMenu.index = Math.min(this.tradeMenu.index, this.tradeMenu.items.length - 1);
    this.tradeMenu.render();
  }

  // ---------------------------------------------------------------- tunnel warps
  // The list of your tunnel exits (in the trade window): pick where to come out
  openWarp(hero, from) {
    const T = this.world.tunnels, list = T.warpChoices(from);
    this.trading = { warp: true, hero };
    this.tradeEl.querySelector('h2').textContent = '🌀 Warp through your tunnels';
    this.tradeEl.querySelector('.says').textContent = 'Which tunnel exit do you want to come out at?';
    this.tradeEl.querySelector('.tip').innerHTML = '🎮 A go · B stay &nbsp; ⌨ ↑↓ choose · Enter go · Esc stay · or click';
    this.tradeEl.querySelector('.purse').innerHTML = from.here ? `🚜 Your excavator is ${esc(T.placeName(from))} · ${list.length} tunnel exits to warp to`
      : `🪜 You're at the tunnel ${esc(T.placeName(from))} · ${list.length + 1} exits in all`;
    this.tradeMenu.items = [
      ...list.map((c) => ({
        label: () => `<span class="row"><span>🕳️ ${c.n}. Tunnel ${esc(c.name)}<small>${c.dist} m from here</small></span><span class="cost">🌀 Go</span></span>`,
        action: () => { this.closeTrade(); T.warp(hero, c.cell); },
      })),
      { label: '👋 Stay here', action: () => this.closeTrade() },
    ];
    this.tradeMenu.index = 0;
    this.tradeMenu.render();
  }

  // ---------------------------------------------------------------- powers
  // Your powers (game/orbs.js): A switches a lasting one ON or OFF, or sets
  // off a blast one. Powers you haven't won yet say which dungeon has them
  // and which way it is.
  openPowers(hero, keep = false) {
    const w = this.world, O = w.orbs, n = O.ownedCount;
    this.trading = { powers: true, hero };
    this.tradeEl.querySelector('h2').textContent = '✨ Your Powers';
    this.tradeEl.querySelector('.says').textContent = n ? 'Switch your powers on and off. They\'re yours forever!'
      : 'No powers yet! Each one waits at the end of a power dungeon: find their glowing gates out in the countryside (on your map too).';
    this.tradeEl.querySelector('.tip').innerHTML = `🎮 A choose · B close &nbsp; ⌨ ↑↓ choose · Enter · Esc close · or click &nbsp; · open with ${this.bagKey(hero)}`;
    this.tradeEl.querySelector('.purse').innerHTML = `✨ <b>${n}</b> of ${POWER_IDS.length} powers won &nbsp; ❤️ ${Math.ceil(hero.hp)}/${hero.maxHp}`;
    const kinds = [...POWER_IDS].sort((a, b) => (!!O.owned[b] - !!O.owned[a]) || (POWERS[a].tier - POWERS[b].tier));
    this.tradeMenu.items = [
      ...kinds.map((k) => {
        const p = POWERS[k], have = O.owned[k], on = hero.powers && hero.powers[k] > 0, cd = hero.powerCD && hero.powerCD[k] > 0 ? Math.ceil(hero.powerCD[k]) : 0;
        const v = O.vaultOf(k);
        const what = !have ? `🔒 Win it in ${esc(p.dungeon)} (${TIER_NAME[p.tier].toLowerCase()})${v ? ', ' + wayTo(hero, v) : ''}`
          : p.instant ? `${esc(p.desc)} · charges up in ${p.cd}s` : esc(p.desc);
        const btn = !have ? '🔒' : p.instant ? (cd ? `⏳ ${cd}s` : p.map ? '🗺️ Pick' : '💥 Use') : on ? '<span style="color:#9f9">● ON</span>' : 'OFF';
        return {
          label: () => `<span class="row${have ? '' : ' no'}"><span><span class="orb" style="--c:${orbHex(p.color)}">${p.icon}</span> ${esc(p.name)}<small>${what}</small></span><span class="cost">${btn}</span></span>`,
          action: () => {
            if (!have || cd) { if (this.sound.ok) this.sound.tone({ freq: 220, endFreq: 160, dur: 0.12, gain: 0.06 }); return; }
            const i = this.tradeMenu.index;
            if (!O.use(hero, k)) return;
            // A blast: back to the game to watch it. A switch: stay, to flip others
            if (p.instant) { if (!p.map) this.closeTrade(); return; }   // (Teleport: the map is open now)
            if (this.sound.ok) this.sound.tone({ freq: on ? 500 : 700, endFreq: on ? 350 : 1000, dur: 0.1, gain: 0.07, type: 'triangle' });
            this.openPowers(hero, true);
            this.tradeMenu.index = i;
            this.tradeMenu.render();
          },
        };
      }),
      { label: '👋 Close', action: () => this.closeTrade() },
    ];
    if (!keep) this.tradeMenu.index = 0;
    this.tradeMenu.index = Math.min(this.tradeMenu.index, this.tradeMenu.items.length - 1);
    this.tradeMenu.render();
  }

  // ---------------------------------------------------------------- add-ons
  // Switch add-ons on and off while you play (game/addons.js)
  openAddons(keep = false) {
    this.trading = { addons: true, hero: this.world.heroes[0] };
    this.tradeEl.querySelector('h2').textContent = '🧩 Add-ons';
    this.tradeEl.querySelector('.says').textContent = 'Switch on as many as you like: they change your world right away.';
    this.tradeEl.querySelector('.tip').innerHTML = '🎮 A on / off · B close &nbsp; ⌨ ↑↓ choose · Enter on / off · Esc close · or click';
    this.tradeEl.querySelector('.purse').innerHTML = `🧩 <b>${onCount()}</b> on &nbsp; <small>(add your own .json ones from the Mega Mix menu)</small>`;
    this.tradeMenu.items = [
      ...allAddons().map((a) => ({
        label: () => `<span class="row"><span>${esc(a.icon)} ${esc(a.name)}<small>${esc(a.description)}</small></span><span class="cost">${isOn(a.id) ? '<span style="color:#9f9">● ON</span>' : 'OFF'}</span></span>`,
        action: () => {
          const on = setAddon(a.id);
          if (this.sound.ok) this.sound.tone({ freq: on ? 700 : 500, endFreq: on ? 1000 : 350, dur: 0.1, gain: 0.07, type: 'triangle' });
          this.openAddons(true);
        },
      })),
      { label: '👋 Done', action: () => this.closeTrade() },
    ];
    if (!keep) this.tradeMenu.index = 0;
    this.tradeMenu.render();
  }

  // ---------------------------------------------------------------- the teleport map
  // Teleport (game/orbs.js): the whole map, big, with a cursor to move (stick,
  // WASD or arrows, or the mouse) and A / Enter / a click to zap there.
  openTeleportMap(hero) {
    this.trading = { tpMap: true, hero };
    this.tpMap = { hero, x: hero.x, z: hero.z, t: 0 };
    this.tradeEl.classList.add('mapmode');
    this.tradeEl.querySelector('h2').textContent = '🌀 Teleport: where to?';
    this.tradeEl.querySelector('.says').textContent = 'Move the target to any spot on the map, then go!';
    this.tradeEl.querySelector('.tip').innerHTML = '🎮 Stick move · hold LT / RT slow · A teleport · B cancel &nbsp; ⌨ WASD / arrows move · Shift slow · Enter teleport · Esc cancel · 🖱️ click the map';
    this.drawTeleportMap();
  }

  handleTeleportMap(s, dt) {
    const m = this.tpMap;
    if (!m) return;
    m.t += dt;
    const mx = (s.moveX || 0) + (s.lookX || 0), my = (s.moveY || 0) + (s.lookY || 0);
    if (mx || my) {
      // Speeds up the longer you hold it; hold block to aim carefully
      m.hold = (m.hold || 0) + dt;
      const sp = (s.block ? 60 : Math.min(900, 250 + m.hold * 500)) * dt;
      m.x += mx * sp; m.z -= my * sp;
      m.mouse = false;
    } else m.hold = 0;
    const R = WORLD_R * 0.88, d = Math.hypot(m.x, m.z);
    if (d > R) { m.x *= R / d; m.z *= R / d; }
    if (s.confirm) { this.teleportGo(); return; }
    if (s.back) { this.closeTrade(); return; }
    this.drawTeleportMap();
  }

  teleportGo() {
    const m = this.tpMap;
    if (!m) return;
    if (this.world.orbs.teleportTo(m.hero, m.x, m.z)) { this.closeTrade(); return; }
    if (this.sound.ok) this.sound.tone({ freq: 220, endFreq: 160, dur: 0.15, gain: 0.07 });
    this.tradeEl.querySelector('.says').textContent = 'No land near there! Pick a spot on the land.';
  }

  // What's near a spot on the map, for the label under it
  placeNear(x, z) {
    const w = this.world, list = [];
    for (const is of ISLANDS) if (is.name) list.push({ name: `${is.town ? '🏠 ' : is.camp ? '🚩 ' : is.mine ? '⛏️ ' : ''}${is.name}`, x: is.x, z: is.z, r: Math.max(30, is.r) });
    for (const l of LANDMARKS) list.push({ name: `${l.icon} ${l.name}`, x: l.x, z: l.z, r: 40 });
    if (w.orbs) for (const v of w.orbs.vaults) list.push({ name: `${POWERS[v.kind].icon} ${POWERS[v.kind].dungeon}`, x: v.x, z: v.z, r: 30 });
    if (w.war) for (const zn of w.war.zones) list.push({ name: `⚔️ ${zn.name}`, x: zn.x, z: zn.z, r: 40 });
    for (const f of WILDWOODS) list.push({ name: `🌲 ${f.name}`, x: f.x, z: f.z, r: f.r || 60 });
    list.push({ name: '🏡 Home', x: -20, z: 12, r: 40 });
    let best = null, bd = Infinity;
    for (const p of list) { const d = Math.hypot(p.x - x, p.z - z) / p.r; if (d < bd) { bd = d; best = p; } }
    return best && bd < 2.5 ? best.name : null;
  }

  drawTeleportMap() {
    const m = this.tpMap, cv = this.tradeEl.querySelector('.tpwrap canvas'), c = cv.getContext('2d'), S = cv.width;
    if (!m) return;
    this.drawMap(c, S, 2.2);
    const k = (S / 2 - 8) / (WORLD_R * 0.88), px = S / 2 + m.x * k, pz = S / 2 + m.z * k, h = m.hero;
    // A dotted line from you to the target
    c.save();
    c.setLineDash([10, 8]); c.lineDashOffset = -m.t * 40; c.strokeStyle = '#ffffffcc'; c.lineWidth = 3;
    c.beginPath(); c.moveTo(S / 2 + h.x * k, S / 2 + h.z * k); c.lineTo(px, pz); c.stroke();
    c.restore();
    // The target: a spinning purple ring with crosshairs
    const land = groundAt(m.x, m.z).kind === 'land', col = land ? '#d890ff' : '#ff8a7a', r = 16 + Math.sin(m.t * 6) * 2;
    c.save();
    c.translate(px, pz);
    c.shadowColor = '#c070ff'; c.shadowBlur = 14;
    c.strokeStyle = col; c.lineWidth = 5;
    c.rotate(m.t * 2);
    for (let i = 0; i < 4; i++) { c.beginPath(); c.arc(0, 0, r, i * Math.PI / 2 + 0.25, (i + 1) * Math.PI / 2 - 0.25); c.stroke(); }
    c.rotate(-m.t * 2);
    c.lineWidth = 3; c.strokeStyle = '#fff';
    c.beginPath(); c.moveTo(-r - 10, 0); c.lineTo(-6, 0); c.moveTo(6, 0); c.lineTo(r + 10, 0); c.moveTo(0, -r - 10); c.lineTo(0, -6); c.moveTo(0, 6); c.lineTo(0, r + 10); c.stroke();
    c.restore();
    const dist = Math.round(Math.hypot(m.x - h.x, m.z - h.z)), place = this.placeNear(m.x, m.z);
    const g = groundAt(m.x, m.z);
    const what = g.kind === 'land' ? (place || '🌾 Countryside') : '<span class="bad">🌊 Water: you\'ll land on the nearest shore</span>';
    this.set(this.tradeEl.querySelector('.tpwhere'), 'tpwhere', `${what} &nbsp;·&nbsp; ${dist} m away`);
  }

  // ---------------------------------------------------------------- trading
  openTrade(npc, hero) {
    this.trading = { npc, hero };
    this.tradeEl.querySelector('h2').textContent = traderTitle(npc);
    this.tradeMenu.index = 0;
    this.refreshTrade(traderHello(this.world, npc));
  }

  refreshTrade(says) {
    const { npc, hero } = this.trading, w = this.world;
    if (says != null) this.tradeEl.querySelector('.says').textContent = `“${says}”`;
    const friend = isFriend(w, npc.town);
    this.tradeEl.querySelector('.purse').innerHTML = `🪙 <b>${w.gold}</b> gold &nbsp; ❤️ ${Math.ceil(hero.hp)}/${hero.maxHp} &nbsp; ➶ ${hero.arrows}${friend ? ' &nbsp; <span style="color:#7cf07c">🤝 friend of the town: 20% off</span>' : ''}`;
    const rows = offers(w, hero, npc);
    const cost = (r) => (r.cost < 0 ? `<span class="cost get">+${-r.cost} 🪙</span>` : `<span class="cost">${r.cost} 🪙</span>`);
    this.tradeMenu.items = [
      ...rows.map((r) => ({
        label: () => `<span class="row${r.ok ? '' : ' no'}"><span>${esc(r.label)}${r.deal ? '<span class="deal">★ deal of the day</span>' : ''}<small>${esc(r.ok ? r.desc : r.why)}</small></span>${cost(r)}</span>`,
        action: () => {
          const reply = trade(w, hero, npc, r);
          if (this.sound.ok) this.sound.tone(r.ok ? { freq: 700, endFreq: 1100, dur: 0.12, gain: 0.08 } : { freq: 220, endFreq: 160, dur: 0.12, gain: 0.06 });
          this.refreshTrade(reply);
        },
      })),
      { label: '👋 Done', action: () => this.closeTrade() },
    ];
    this.tradeMenu.index = Math.min(this.tradeMenu.index, this.tradeMenu.items.length - 1);
    this.tradeMenu.render();
  }

  closeTrade() {
    if (!this.trading) return;
    if (this.tpMap) { this.tpMap = null; this.tradeEl.classList.remove('mapmode'); }
    this.tradeEl.querySelector('.tip').innerHTML = '🎮 A trade · B done &nbsp; ⌨ ↑↓ choose · Enter trade · Esc done · or click';   // (the tunnel list changes it)
    if (this.trading.smith) this.smith.closed();
    const { npc } = this.trading;
    this.trading = null;
    if (npc) this.say(npc.name, 'Come back any time!');
    this.actions.closeTrade();
  }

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
      // Flying on an elytra (game/elytra.js)
      case 'glideStart': if (ok) sound.whoosh(); break;
      case 'firework': if (ok) { sound.noiseBurst({ freq: 1600, q: 0.5, dur: 0.9, gain: 0.2, type: 'bandpass' }); sound.tone({ freq: 500, endFreq: 1500, dur: 0.5, gain: 0.05, type: 'triangle' }); } input.rumble(0.3, 0.6, 250, e.hero.slot); break;
      case 'glideLand': if (e.hard) ui.popup('💥 OUCH! PULL UP BEFORE YOU LAND', side, 'counter'); if (ok) sound.noiseBurst({ freq: 200, q: 0.5, dur: 0.2, gain: e.hard ? 0.4 : 0.15, type: 'lowpass' }); break;
      case 'glideBonk': ui.popup('💥 BONK!', side, 'counter'); if (ok) sound.punch(1); input.rumble(0.8, 0.6, 200, e.hero.slot); break;
      case 'glideBounce': if (ok) sound.noiseBurst({ freq: 350, q: 0.5, dur: 0.18, gain: 0.2, type: 'lowpass' }); break;
      case 'glideSplash': ui.popup(w.map === 'sky' ? '☁️ YOU FELL INTO THE CLOUDS! BACK ON LAND' : '💦 SPLASH! WASHED UP ON THE SHORE', side, 'counter'); if (ok) sound.noiseBurst({ freq: 900, q: 0.4, dur: 0.6, gain: 0.3 }); break;
      // Power orbs (game/orbs.js)
      case 'powerUnlocked':
        if (e.first) {
          ui.flash(`${e.power.icon} ${e.power.name.toUpperCase()}: YOURS FOREVER!`, `${e.power.desc} · ${this.bagKey(e.hero)}: your powers (${e.count} of ${POWER_IDS.length})`, 3200, 'fight');
          if (ok) { sound.bell(2); sound.cheer(1.5); sound.powerUp(); }
        } else ui.popup(`${e.power.icon} YOU ALREADY HAVE ${e.power.name.toUpperCase()}`, side);
        break;
      case 'powerReady': ui.popup(`${e.power.icon} ${e.power.name.toUpperCase()} IS CHARGED!`, side); if (ok) sound.powerReady(); break;
      case 'power':
        ui.popup(`${e.power.icon} ${e.power.name.toUpperCase()}${e.text === 'ON' ? ' ON' : '! ' + e.power.desc.toUpperCase() + (e.text ? ' · ' + e.text : '')}`, side);
        if (ok) {
          if (e.kind === 'shockwave') { sound.powerHit(true); input.rumble(1, 1, 300, e.hero.slot); }
          else if (e.kind === 'freeze') { sound.noiseBurst({ freq: 4000, q: 0.5, dur: 0.6, gain: 0.25, type: 'highpass' }); sound.tone({ freq: 1800, endFreq: 900, dur: 0.5, gain: 0.06, type: 'sine' }); }
          else if (e.kind === 'heal') { sound.tone({ freq: 523, dur: 0.12, gain: 0.08, type: 'triangle' }); sound.tone({ freq: 659, dur: 0.12, gain: 0.08, type: 'triangle', delay: 0.1 }); sound.tone({ freq: 784, dur: 0.25, gain: 0.08, type: 'triangle', delay: 0.2 }); }
          else sound.powerUp();
        }
        break;
      case 'shieldHit': if (ok) sound.tone({ freq: 1500, endFreq: 1100, dur: 0.08, gain: 0.06, type: 'triangle' }); break;
      case 'powerEnd': ui.popup(`${e.power.icon} ${e.power.name.toUpperCase()} OFF`, side); if (ok) sound.tone({ freq: 600, endFreq: 200, dur: 0.35, gain: 0.07, type: 'triangle' }); break;
      case 'powerStuck': ui.popup('👻 YOU\'RE INSIDE A WALL: GHOST GOES OFF WHEN YOU WALK OUT', side, 'counter'); break;
      case 'powerTeleport': if (ok) { sound.tone({ freq: 1400, endFreq: 300, dur: 0.18, gain: 0.08, type: 'sine' }); sound.tone({ freq: 300, endFreq: 1600, dur: 0.18, gain: 0.07, type: 'sine', delay: 0.12 }); } break;
      case 'build': if (e.what === 'nuke') { ui.popup('☢️ NUKE ARMED! 10 SECONDS: RUN!', side, 'counter'); if (ok) sound.tone({ freq: 880, endFreq: 440, dur: 0.6, gain: 0.12, type: 'square' }); break; }
        ui.popup(e.what === 'blast' ? '💣 CHARGE SET! STAND BACK: 5 SECONDS' : `${e.def.icon} ${e.def.name.toUpperCase()}!`, side, e.what === 'blast' ? 'counter' : undefined); if (ok) sound.tone({ freq: 300, endFreq: 520, dur: 0.12, gain: 0.1, type: 'triangle' }); break;
      case 'stored': if (w.heroes.some((h) => !h.inJet && w.ranch.inLand(h.x, h.z, -15))) ui.popup(`🏭 WAREHOUSE +${e.text}`, side); break;
      case 'liftIn': ui.popup(`🛗 THE SHAFT IS ${Math.round(e.depth)} M DEEP · STICK DOWN / UP TO RIDE (HOLD BLOCK: FAST) · A DIGS ORE · Y BACK UP`, side); break;
      case 'liftDepth': ui.popup(`⬇️ ${e.depth} M DOWN${e.depth >= 900 ? ' · IT\'S GETTING HOT!' : e.depth >= 300 ? ' · OIL DOWN HERE' : ''}`, side); if (ok) sound.tone({ freq: 500 - Math.min(400, e.depth / 3), dur: 0.12, gain: 0.06, type: 'triangle' }); break;
      case 'liftUp': ui.popup('🛗 GOING BACK UP!', side); break;
      case 'liftOut': ui.popup('☀️ BACK UP TOP', side); break;
      case 'nukeCount': ui.popup(`☢️ ${e.left}`, side, 'counter'); if (ok) sound.tone({ freq: 990, endFreq: 660, dur: 0.35, gain: 0.12, type: 'square' }); break;
      case 'nuke': ui.popup(`☢️ KABOOOM!${e.dug ? '' : ' (NOTHING LEFT TO BLAST HERE)'}`, side, 'counter');
        if (ok) { sound.noiseBurst({ freq: 40, q: 0.2, dur: 4, gain: 0.8, type: 'lowpass' }); sound.noiseBurst({ freq: 120, q: 0.3, dur: 2.5, gain: 0.5, type: 'lowpass' }); sound.noiseBurst({ freq: 600, q: 0.5, dur: 0.8, gain: 0.3, type: 'lowpass' }); }
        input.rumble(1, 1, 2000); break;
      case 'blast': ui.popup(`💥 BOOM!${e.dug ? '' : ' (NOTHING TO BLAST HERE)'}`, side, 'counter'); if (ok) { sound.noiseBurst({ freq: 70, q: 0.3, dur: 1.2, gain: 0.5, type: 'lowpass' }); sound.noiseBurst({ freq: 400, q: 0.5, dur: 0.4, gain: 0.25, type: 'lowpass' }); } input.rumble(1, 1, 450); break;
      case 'freightOut': ui.popup(`🚛 FREIGHT TRUCK LEAVING WITH ${e.text}`, side); break;
      case 'freightBack': ui.popup(`🚛 FREIGHT TRUCK BACK · +${e.gold} 🪙`, side); if (ok) sound.tone({ freq: 900, endFreq: 1500, dur: 0.18, gain: 0.08 }); break;
      case 'industry': if (w.heroes.some((h) => !h.inJet && w.ranch.inLand(h.x, h.z, -15))) ui.popup(`🏭 MACHINES +${e.text}`, side); break;
      case 'farmed': ui.popup(`🚜 PLANTED ${e.n} FIELDS!`, side); if (ok) sound.tone({ freq: 400, endFreq: 800, dur: 0.25, gain: 0.09 }); break;
      case 'worn': ui.popup(`🔧 YOUR ${e.def.name.toUpperCase()} IS WORN OUT · walk up to fix it`, side, 'counter'); break;
      case 'botFixed': ui.popup(`🔧 ${e.def.name.toUpperCase()} FIXED`, side); break;
      case 'botTrip': ui.popup(`🦾 OFF TO ${e.town.toUpperCase()} WITH ${e.text}`, side); break;
      case 'botSold': ui.popup(`🦾 SOLD IN ${e.town.toUpperCase()} · +${e.gold} 🪙`, side); if (ok) sound.tone({ freq: 1000, endFreq: 1700, dur: 0.16, gain: 0.08 }); break;
      case 'cityFounded': ui.popup(`🏙️ ${e.name.toUpperCase()} FOUNDED! ${e.n} BUILDINGS PLANNED`, side); if (ok) sound.tone({ freq: 500, endFreq: 1300, dur: 0.35, gain: 0.1 }); break;
      case 'cityStart': ui.popup(`🏗️ BUILDING A ${e.kind === 'tower' ? 'TOWER' : 'SHOP'} IN ${e.name.toUpperCase()} · -${e.price} 🪙`, side); break;
      case 'cityBuilt': ui.popup(`🏙️ ${e.name.toUpperCase()}: ${e.kind === 'tower' ? 'TOWER' : 'SHOP'} DONE (${e.done} of ${e.n})`, side); if (ok) sound.tone({ freq: 700, endFreq: 1400, dur: 0.22, gain: 0.09 }); break;
      case 'rent': ui.popup(`🏙️ RENT · +${e.gold} 🪙`, side); break;
      case 'landBought': ui.popup(e.grow ? `🗺️ YOUR HOME LAND GREW · ${Math.round(e.r * 2)} m across` : e.barter ? `🤝 LAND BARTERED · plot ${e.n} of ${PLOT_MAX}` : `🗺️ NEW LAND BOUGHT · plot ${e.n} of ${PLOT_MAX}`, side); if (ok) sound.tone({ freq: 600, endFreq: 1200, dur: 0.25, gain: 0.09 }); break;
      case 'autoSold': ui.popup(`${e.tubes ? '🧪 TUBES' : '🏪'} SOLD ${e.text} · +${e.gold} 🪙`, side); if (ok) sound.tone({ freq: 1200, endFreq: 1800, dur: 0.12, gain: 0.07 }); break;
      case 'helped': if (w.heroes.some((h) => !h.inJet && w.ranch.inLand(h.x, h.z, -15))) ui.popup(`🤖 +${e.n} ${e.good.icon}`, side); break;
      case 'boatIn': ui.popup(`${e.def.icon} ${e.def.name.toUpperCase()}! STICK TO STEER · Y AT THE SHORE TO GET OUT`, side); break;
      case 'unbuild': ui.popup(`🧹 PICKED UP · +${e.gold} 🪙`, side); break;
      case 'shovel': ui.popup('🪏 A SHOVEL! STAND STILL ON OPEN LAND AND PRESS Y TO DIG A TUNNEL', side); if (ok) sound.powerReady(); break;
      case 'jackhammer': ui.popup('⚒️ A JACKHAMMER! HOLD A UNDERGROUND TO DRILL SUPER FAST' + (w.tunnels.hasShovel ? ' · B SWAPS TOOLS' : ' · Y ON OPEN LAND DIGS DOWN'), side); if (ok) sound.powerReady(); break;
      case 'digTool': ui.popup(e.tool === 'jackhammer' ? '⚒️ JACKHAMMER' : '🪏 SHOVEL', side); if (ok) sound.tone({ freq: 500, endFreq: 700, dur: 0.06, gain: 0.06 }); break;
      case 'dig':
        if (e.jack && !e.broke) {
          // The jackhammer's rattle
          if (ok) { sound.noiseBurst({ freq: 1500, q: 1.5, dur: 0.06, gain: 0.12 }); sound.tone({ freq: 70, endFreq: 55, dur: 0.07, gain: 0.07, type: 'square' }); }
          input.rumble(0.35, 0.2, 60, e.hero.slot);
          break;
        }
        if (ok) sound.noiseBurst({ freq: e.broke ? 260 : 420, q: 0.6, dur: e.broke ? 0.22 : 0.1, gain: e.broke ? 0.16 : 0.1, type: 'lowpass' });
        input.rumble(0.2, e.broke ? 0.45 : 0.25, e.broke ? 90 : 50, e.hero.slot);
        break;
      case 'scoop': if (ok) sound.tone({ freq: 110, endFreq: 70, dur: 0.9, gain: 0.08, type: 'sawtooth' }); break;
      case 'tunnelIn': ui.popup('🕳️ UNDERGROUND · A DIGS AHEAD · X DIGS DEEPER · Y CLIMBS OUT OR DIGS UP' + (w.tunnels.hasJack && w.tunnels.hasShovel ? ' · B SWAPS TOOLS' : ''), side); break;
      case 'warp': ui.popup(`🌀 WARPED TO THE TUNNEL ${e.where.toUpperCase()}`, side); if (ok) sound.tone({ freq: 300, endFreq: 1400, dur: 0.45, gain: 0.1, type: 'sine' }); input.rumble(0.3, 0.3, 150, e.hero.slot); break;
      case 'tunnelOut': ui.popup('☀️ BACK UP TOP', side); break;
      case 'tunnelFind': ui.popup(e.text, side); if (ok) sound.tone({ freq: 880, endFreq: 1320, dur: 0.15, gain: 0.08 }); break;
      case 'tunnelNope': ui.popup(e.text.toUpperCase(), side, 'counter'); break;
      case 'mineHit': if (ok) sound.tone({ freq: e.broke ? 520 : 1250, endFreq: e.broke ? 180 : 900, dur: e.broke ? 0.2 : 0.06, gain: 0.09, type: e.broke ? 'square' : 'triangle' }); input.rumble(0.15, 0.3, 50, e.hero.slot); break;
      case 'mineEnter': ui.popup(`⛏️ ${e.mine.name.toUpperCase()} · HIT THE ORE ROCKS ${[...new Set([...e.mine.mine.ores, e.mine.mine.deep])].map((k) => GOODS[k].icon).join(' ')}`, side); break;
      case 'harvest': ui.popup(`+${e.n} ${e.good.icon} ${(e.n === 1 ? e.good.one : e.good.name).toUpperCase()}`, side); if (ok) sound.tone({ freq: 660, endFreq: 990, dur: 0.1, gain: 0.08 }); break;
      case 'nope': if (e.why === 'build') { ui.popup(e.text.toUpperCase(), side, 'counter'); break; }
        if (e.why === 'fireworks') { ui.popup('🎆 OUT OF FIREWORKS: BUY SOME FROM A BOATWRIGHT IN ANY TOWN', side, 'counter'); break; }
        if (e.why === 'full') { ui.popup('YOU\'RE FULL', side, 'counter'); break; }
        if (e.why === 'teleport') { ui.popup('🌀 CAN\'T TELEPORT THERE: NO LAND NEARBY', side, 'counter'); break; }
        if (e.why === 'noPower') { ui.popup(`🔒 WIN ${e.power.icon} ${e.power.name.toUpperCase()} IN ${e.power.dungeon.toUpperCase()} FIRST`, side, 'counter'); break; }
        if (e.why === 'powerCharging') { ui.popup(`${e.power.icon} ${e.power.name.toUpperCase()} IS CHARGING: ${e.left}s`, side, 'counter'); break; }
        if (e.why === 'noFood') { ui.popup('NO FOOD IN YOUR BAG: FARM SOME, OR BUY SOME FROM A COOK IN TOWN', side, 'counter'); break; }
        ui.popup(e.why === 'bow' ? 'NO BOW YET: FIND A CHEST!' : e.why === 'bombs' ? 'NO BOMBS: LAND TO RELOAD' : e.why === 'arty' ? `NO ${ARTY[e.arty].name.toUpperCase()} LEFT: LAND TO RELOAD` : 'NO ARROWS!', side, 'counter'); break;
      case 'ate':
        ui.popup(`😋 ${GOODS[e.what] ? GOODS[e.what].icon : '🍽️'} ${foodName(e.what).toUpperCase()} +${e.n} FOOD${e.full ? ' · FULL!' : ''}`, side);
        if (ok) { sound.tone({ freq: 300, endFreq: 420, dur: 0.07, gain: 0.07, type: 'square' }); setTimeout(() => sound.tone({ freq: 320, endFreq: 460, dur: 0.07, gain: 0.07, type: 'square' }), 140); }
        break;
      case 'hungry': ui.popup(e.starving ? '😫 STARVING! EAT SOMETHING (LB / Q)' : '🍗 YOU\'RE HUNGRY: HEALTH WON\'T COME BACK UNTIL YOU EAT', side, 'counter'); if (ok) sound.tone({ freq: 160, endFreq: 110, dur: 0.5, gain: 0.08, type: 'sawtooth' }); break;
      // Grocery stores and banks (game/heist.js)
      case 'grab': if (ok) sound.tone({ freq: 700, endFreq: 900, dur: 0.06, gain: 0.05, type: 'triangle' }); break;
      case 'paid': ui.popup(`🛒 PAID ${e.cost} 🪙 FOR ${e.n} THING${e.n > 1 ? 'S' : ''} · THANK YOU!`, side); if (ok) { sound.tone({ freq: 1200, dur: 0.08, gain: 0.07 }); setTimeout(() => sound.tone({ freq: 1600, dur: 0.12, gain: 0.07 }), 90); } break;
      case 'shoplift': ui.popup(e.clean ? `🤫 YOU SNUCK OUT WITH ${e.n} THING${e.n > 1 ? 'S' : ''}!` : `🏃 YOU GOT AWAY WITH ${e.n} THING${e.n > 1 ? 'S' : ''}!`, side); if (ok) sound.tone({ freq: 500, endFreq: 1000, dur: 0.3, gain: 0.08, type: 'triangle' }); break;
      case 'caught': ui.popup(`❗ ${e.name.toUpperCase()}: "${e.shout}"`, side, 'counter'); if (ok) { sound.tone({ freq: 900, endFreq: 1400, dur: 0.15, gain: 0.1, type: 'square' }); } input.rumble(0.6, 0.6, 250); break;
      case 'busted': ui.popup(`🚔 BUSTED BY ${e.who.toUpperCase()}! ${e.bank ? 'THE MONEY GOES BACK' : 'THEY TOOK IT ALL BACK'}${e.fine ? ` · FINE ${e.fine} 🪙` : ''}${e.jail ? ' · OFF TO JAIL!' : ''}`, side, 'counter'); if (ok) sound.tone({ freq: 400, endFreq: 150, dur: 0.6, gain: 0.1, type: 'sawtooth' }); input.rumble(1, 1, 400); break;
      case 'bagGrab': ui.popup(`💰 +${e.value} 🪙 BAG${e.alarmIn ? ` · ALARM IN ${e.alarmIn}s!` : ''}`, side); if (ok) sound.tone({ freq: 600, endFreq: 1100, dur: 0.12, gain: 0.08, type: 'triangle' }); break;
      case 'alarm':
        ui.popup('🚨 ALARM! THE VAULT DOOR IS OPENING · GET BACK DOWN YOUR TUNNEL!', side, 'counter');
        if (ok) for (let i = 0; i < 6; i++) setTimeout(() => sound.tone({ freq: 700, endFreq: 1100, dur: 0.35, gain: 0.08, type: 'square' }), i * 400);
        input.rumble(0.8, 0.8, 500);
        break;
      case 'alarmOff': if (w.heroes.some((h) => !h.inJet && Math.hypot(h.x - e.b.x, h.z - e.b.z) < 60)) ui.popup(`🏦 ${e.b.name.toUpperCase()} CALMED DOWN (AND PATCHED ITS FLOOR)`, side); break;
      case 'jailed': ui.popup(`🔒 LOCKED UP IN ${e.station.toUpperCase()} FOR THE NIGHT...`, side, 'counter'); if (ok) { sound.noiseBurst({ freq: 300, q: 2, dur: 0.25, gain: 0.25, type: 'bandpass' }); setTimeout(() => sound.tone({ freq: 220, endFreq: 180, dur: 0.3, gain: 0.08, type: 'square' }), 250); } break;
      case 'released': ui.popup('🌅 GOOD MORNING! YOU\'RE FREE TO GO · STAY OUT OF TROUBLE!', side, 'counter'); if (ok) sound.tone({ freq: 500, endFreq: 900, dur: 0.3, gain: 0.08 }); break;
      case 'jailbreak': ui.popup('🕳️ JAILBREAK! YOU DUG YOUR WAY OUT!', side, 'counter'); if (ok) sound.tone({ freq: 400, endFreq: 1200, dur: 0.4, gain: 0.09, type: 'triangle' }); break;
      case 'heistDone': ui.popup(`💰 HEIST COMPLETE! ${e.bags} BAG${e.bags > 1 ? 'S' : ''} FROM ${e.bank.toUpperCase()} · +${e.gold} 🪙`, side, 'counter'); if (ok) { sound.tone({ freq: 600, endFreq: 1200, dur: 0.2, gain: 0.09 }); setTimeout(() => sound.tone({ freq: 900, endFreq: 1800, dur: 0.3, gain: 0.09 }), 200); } break;
      case 'starve': if (ok) sound.tone({ freq: 140, endFreq: 100, dur: 0.2, gain: 0.05, type: 'sawtooth' }); break;
      case 'resetSphere': if (ok) { sound.tone({ freq: 300, endFreq: 1400, dur: 0.6, gain: 0.08, type: 'sine' }); sound.noiseBurst({ freq: 900, q: 0.5, dur: 0.8, gain: 0.12, type: 'bandpass' }); } break;
      case 'botZap': {
        const d = Math.min(...w.locals.map((h) => Math.hypot(h.x - e.from.x, h.z - e.from.z)));
        if (ok && d < 40) sound.tone({ freq: 1400, endFreq: 500, dur: 0.09, gain: 0.035 * (1 - d / 40), type: 'sawtooth' });
        break;
      }
      case 'warbotHurt': ui.popup(e.down ? '⚔️ BATTLE ROBOT KNOCKED OUT · FLYING HOME FOR REPAIRS' : '⚔️ BATTLE ROBOT BADLY HURT · FLYING HOME FOR REPAIRS', side, 'counter'); if (ok) sound.tone({ freq: 500, endFreq: 150, dur: 0.4, gain: 0.07, type: 'square' }); break;
      case 'warbotFixed': ui.popup('⚔️ BATTLE ROBOT REPAIRED · ON ITS WAY BACK TO YOU', side); if (ok) sound.tone({ freq: 400, endFreq: 1000, dur: 0.25, gain: 0.07 }); break;
      case 'artyPick': ui.popup(`${ARTY[e.arty].icon} ${ARTY[e.arty].name.toUpperCase()}`, side, 'counter'); if (ok) sound.tone({ freq: 700, endFreq: 900, dur: 0.08, gain: 0.06 }); break;
      case 'artyFire':
        if (ok) {
          if (e.arty === 'fireball') { sound.noiseBurst({ freq: 300, q: 0.5, dur: 0.6, gain: 0.35, type: 'lowpass' }); sound.tone({ freq: 220, endFreq: 70, dur: 0.5, gain: 0.1, type: 'sawtooth' }); }
          else if (e.arty === 'rockets') sound.noiseBurst({ freq: 1800, q: 0.6, dur: 0.35, gain: e.bot ? 0.07 : 0.18, type: 'bandpass' });
          else sound.noiseBurst({ freq: e.arty === 'cannon' ? 70 : 140, q: 0.5, dur: e.arty === 'cannon' ? 0.9 : 0.5, gain: e.arty === 'cannon' ? 0.7 : 0.4, type: 'lowpass' });
        }
        if (e.arty === 'cannon' && !e.more) input.rumble(0.7, 0.5, 200, side === 1 ? 1 : w.locals.length > 1 ? 0 : null);
        break;
      case 'bigBoom': if (ok) sound.noiseBurst({ freq: 60, q: 0.4, dur: 1.4, gain: 0.8, type: 'lowpass' }); break;
      case 'clusterOpen': if (ok) sound.noiseBurst({ freq: 2400, q: 0.8, dur: 0.15, gain: 0.12, type: 'bandpass' }); break;
      case 'bombDrop': if (ok) sound.tone({ freq: 900, endFreq: 200, dur: 0.6, gain: 0.06, type: 'sine' }); break;
      case 'missile':
        if (ok) sound.whoosh();
        ui.popup(e.target ? 'MISSILE LOCKED!' : 'MISSILE!', side, 'counter');
        break;
      case 'missileBoom':
        if (ok) sound.noiseBurst({ freq: 110, q: 0.4, dur: 0.5, gain: 0.4, type: 'lowpass' });
        if (e.hit) input.rumble(0.5, 0.4, 150, e.hero.slot);
        break;
      case 'sundialSet':
        if (e.doom) for (let k = 0; k < (w.locals.length > 1 ? 2 : 1); k++) ui.popup(`☢️ THE SUNDIAL IS SET · THE WORLD ENDS IN ${Math.round(e.secs)} S · HIDE IN YOUR TUNNELS!`, k, 'counter');
        else ui.popup(`☀️💣 SUNDIAL BOMB SET · BOOM IN ${Math.round(e.secs)} S · RUN!`, side, 'counter');
        break;
      case 'doom':
        if (ok) {
          sound.noiseBurst({ freq: 60, q: 0.3, dur: 4, gain: 1, type: 'lowpass' });
          sound.tone({ freq: 55, endFreq: 25, dur: 4, gain: 0.5, type: 'sawtooth' });
        }
        for (let k = 0; k < w.locals.length; k++) input.rumble(1, 1, 2500, w.locals.length > 1 ? k : null);
        ui.flash('☢️ THE SUNDIAL', 'The world is ending...', 3500, 'fight');
        break;
      case 'doomOver': ui.flash('🌍 THE WORLD SURVIVED', 'Only just. The sky will clear soon.', 3000, 'fight'); break;
      case 'sundialTick':
        if (ok) {
          const d = Math.min(...w.locals.map((h) => Math.hypot(h.x - e.at.x, h.z - e.at.z)));
          if (e.doom) sound.tone({ freq: 440, endFreq: 880, dur: 0.45, gain: 0.12, type: 'sawtooth' });   // the air-raid siren, heard everywhere
          else if (d < 60) sound.tone({ freq: e.left < 3 ? 1400 : 950, endFreq: e.left < 3 ? 1300 : 900, dur: 0.05, gain: 0.12 * (1 - d / 60), type: 'square' });
        }
        break;
      case 'warBoom':
        if (ok) {
          const d = Math.min(...w.locals.map((h) => Math.hypot(h.x - e.at.x, h.z - e.at.z)));
          if (d < 120) sound.noiseBurst({ freq: 110, q: 0.4, dur: e.bomb ? 0.9 : 0.6, gain: (e.bomb ? 0.8 : 0.5) * Math.max(0.15, 1 - d / 120), type: 'lowpass' });
        }
        if (e.bomb) input.rumble(0.5, 0.4, 150, side === 1 ? 1 : w.locals.length > 1 ? 0 : null);
        break;
      case 'warShot':
        if (ok && Math.random() < 0.35) {
          const d = Math.min(...w.locals.map((h) => Math.hypot(h.x - e.at.x, h.z - e.at.z)));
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
        if (e.gear === 'elytra') { ui.flash('🪽 ELYTRA!', `${this.wingKey(e.hero)} to take off · look where you want to fly`, 4200, 'fight'); if (ok) { sound.bell(1); sound.powerUp(); } break; }
        const g = GEAR[e.gear];
        ui.popup(!e.gear ? `🪙 +${e.gold} GOLD! TREASURE!` : e.gear === 'arrows' ? '+20 ARROWS!' : `${g.icon} ${g.name.toUpperCase()}!`, side);
        if (ok) sound.powerReady();
        break;
      }
      case 'collect':
        if (ok) sound.tone({ freq: 600, endFreq: 900, dur: 0.1, gain: 0.08 });
        ui.popup(e.item.type === 'food' ? '+ HEALTH' : e.item.type === 'parcel' ? `📦 FOUND THE ${e.item.name.toUpperCase()}!` : `+${e.item.n} AMMO`, side);
        break;
      case 'tradeOpen': break;   // main.js opens the window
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
        ui.flash(`🚩 ${e.island.name.toUpperCase()} IS FREE!`, `${e.count} of ${CAMP_IDS.length} Red Army camps freed`, 2800, 'fight');
        if (ok) { sound.bell(2); sound.cheer(2); }
        break;
      case 'warWon':
        setTimeout(() => ui.flash('🎉 THE WAR IS WON! 🎉', 'Every camp is free. The towns are safe!', 4000, 'fight'), 3000);
        if (ok) setTimeout(() => { sound.bell(3); sound.cheer(3); }, 3000);
        break;
      case 'heroDown': ui.popup('KNOCKED OUT!', side, 'counter'); input.rumble(1, 1, 400); break;
      case 'board':
        if (w.jet.craft === 'dragon') {
          ui.popup('🐉 ON YOUR DRAGON! PULL BACK TO FLY · HOLD A: BREATHE FIRE · X: FIREBALL', side);
          if (ok) { sound.noiseBurst({ freq: 180, q: 0.6, dur: 1.1, gain: 0.35, type: 'lowpass' }); sound.tone({ freq: 160, endFreq: 60, dur: 1.1, gain: 0.12, type: 'sawtooth' }); }
          break;
        }
        ui.popup(w.jet.craft === 'mech' ? '🤖 BATTLE MECH ONLINE! A CANNONS · X HEAVY WEAPON · RS / U JUMP & STOMP' : 'ENGINES ON: PULL BACK TO TAKE OFF', side); if (ok) sound.tone({ freq: 80, endFreq: 220, dur: 1.2, gain: 0.12, type: 'sawtooth' }); break;
      case 'getOut': ui.popup('ON FOOT', side); break;
      case 'engine':
        ui.popup(e.on ? 'ENGINES ON' : 'ENGINES OFF', side);
        if (ok) sound.tone({ freq: e.on ? 80 : 220, endFreq: e.on ? 220 : 60, dur: e.on ? 1.2 : 0.6, gain: 0.12, type: 'sawtooth' });
        break;
      case 'gun':
        // Dragon fire: a roaring whoosh (not every puff, or it's a buzz)
        if (e.fire) { if (ok && Math.random() < 0.18) sound.noiseBurst({ freq: 450 + Math.random() * 300, q: 0.4, dur: 0.3, gain: 0.16, type: 'bandpass' }); break; }
        if (ok && (e.mech || Math.random() < 0.5)) sound.noiseBurst({ freq: e.mech ? 500 : 900, q: 0.8, dur: e.mech ? 0.08 : 0.04, gain: e.mech ? 0.14 : 0.1 }); break;
      // The Battle Mech (game/world.js mechWalk): heavy footsteps, the jump jets, the slam
      case 'mechStep': if (ok) sound.noiseBurst({ freq: 120, q: 0.6, dur: 0.18, gain: 0.22, type: 'lowpass' }); input.rumble(0.3, 0.1, 60, e.hero.slot); break;
      case 'mechJump': if (ok) sound.noiseBurst({ freq: 700, q: 0.4, dur: 0.6, gain: 0.2 }); input.rumble(0.2, 0.5, 200, e.hero.slot); break;
      case 'mechSlam':
        if (e.hit) ui.popup(`💥 STOMP! ×${e.hit}`, side);
        if (ok) { sound.noiseBurst({ freq: 80, q: 0.3, dur: 0.8, gain: 0.45, type: 'lowpass' }); sound.noiseBurst({ freq: 300, q: 0.5, dur: 0.3, gain: 0.2, type: 'lowpass' }); }
        input.rumble(1, 0.8, 300, e.hero.slot);
        break;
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
      case 'missionLost': ui.flash('NOT THIS TIME', e.power ? `${POWERS[e.power].icon} ${POWERS[e.power].dungeon} is still waiting: try again whenever you like` : 'Try the landmark again whenever you like', 2200); break;
      case 'allTrophies':
        setTimeout(() => ui.flash('🏆 ALL FOUR TROPHIES! 🏆', 'You conquered the whole world!', 4000, 'fight'), 2800);
        if (ok) setTimeout(() => { sound.bell(3); sound.cheer(3); }, 2800);
        break;
      default: break;
    }
  }
}
