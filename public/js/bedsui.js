// Everything on screen for Sky Beds (game/beds.js): for each player (2
// players: each half of the screen) health, what you're carrying, your
// sword, a crosshair, and what to press; across the top, each team and
// whether its bed still stands. Also the shop, banners and sounds for its
// events, and its pause and results screens. Builds its own elements and
// styles, like armyui.js.
import { Menu, esc } from './ui.js';
import { TEAMS, SHOP, SWORDS, RES, BED_ROT } from './game/beds.js';

const HELP = {
  pad: '🎮 Left stick walk · right stick look · A hit · B jump · X place block · Y shop / throw fireball · View camera',
  full: '⌨ WASD walk · double-click, then mouse / arrows look · click / J hit · Space / K jump · right-click / L place block · I shop / fireball · C camera',
  left: '⌨ WASD walk · F hit · G / Space jump · R place block · T shop / fireball',
  right: '⌨ Arrows walk · J hit · K jump · L place block · I shop / fireball',
};

const CSS = `
#bd-hud { position: fixed; inset: 0; pointer-events: none; font-weight: 800; text-shadow: 0 2px 0 #000; color: #fff; }
#bd-hud .pv { position: absolute; top: 0; bottom: 0; left: 0; width: 100%; overflow: hidden; }
#bd-hud .pv.half { width: 50%; }
#bd-hud .pv.half + .pv.half { left: 50%; border-left: 3px solid #000; }
#bd-hud .pv .hurt { position: absolute; inset: 0; opacity: 0; box-shadow: inset 0 0 12vmin 4vmin #d00; }
#bd-hud .pv .cross { position: absolute; left: 50%; top: 50%; width: 14px; height: 14px; margin: -7px; }
#bd-hud .pv .cross::before, #bd-hud .pv .cross::after { content: ''; position: absolute; background: #fff; box-shadow: 0 0 2px #000; }
#bd-hud .pv .cross::before { left: 6px; top: 0; width: 2px; height: 14px; }
#bd-hud .pv .cross::after { top: 6px; left: 0; height: 2px; width: 14px; }
#bd-hud .pv .msg { position: absolute; left: 50%; top: 40%; transform: translate(-50%, -50%); text-align: center; font-size: clamp(20px, 3vw, 44px); font-style: italic; font-weight: 900; color: #ffd23f; white-space: nowrap; }
#bd-hud .pv .msg small { display: block; font-style: normal; font-weight: 700; color: #fff; font-size: 0.5em; }
#bd-hud .pv .prompt { position: absolute; left: 50%; top: 60%; transform: translateX(-50%); background: #000a; border: 2px solid #ffd23f; border-radius: 8px; padding: 0.2em 0.7em; font-size: clamp(12px, 1.4vw, 20px); white-space: nowrap; }
#bd-hud .pv .hp { position: absolute; left: 4%; bottom: 5vh; width: min(30vw, 260px); font-size: clamp(12px, 1.4vw, 20px); }
#bd-hud .pv .hp .fill { background: linear-gradient(#a0f0a0, #20a040); }
#bd-hud .pv .hp .fill.low { background: linear-gradient(#ffa090, #c02020); }
#bd-hud .pv .inv { position: absolute; right: 4%; bottom: 5vh; text-align: right; font-size: clamp(14px, 1.7vw, 26px); line-height: 1.35; }
#bd-hud .pv .inv .gear { font-size: 0.75em; opacity: 0.9; }
#bd-hud .pv .help { position: absolute; left: 50%; bottom: 1.2vh; transform: translateX(-50%); font-size: clamp(10px, 1vw, 15px); opacity: 0.85; text-align: center; width: 94%; transition: opacity 1s; }
#bd-hud .top { position: absolute; left: 50%; top: var(--safe-y, 3vh); transform: translateX(-50%); display: flex; gap: 0.8vw; font-size: clamp(13px, 1.5vw, 22px); }
#bd-hud .team { background: #0008; border: 3px solid var(--c); border-radius: 10px; padding: 0.15em 0.6em; text-align: center; min-width: 5.5em; }
#bd-hud .team.out { opacity: 0.35; }
#bd-hud .team b { color: var(--c); font-style: italic; }
#bd-hud .clock { position: absolute; right: 3%; top: var(--safe-y, 3vh); font-size: clamp(12px, 1.3vw, 19px); text-align: right; }
#bd-hud .shout { position: absolute; left: 50%; top: 22%; transform: translate(-50%, -50%); font-size: clamp(20px, 3vw, 44px); font-style: italic; font-weight: 900; white-space: nowrap; }
#bd-hud .mousehint { position: absolute; left: 50%; top: 68%; transform: translateX(-50%); background: #000a; border: 2px solid #ffd23f; border-radius: 8px; padding: 0.2em 0.7em; font-size: clamp(12px, 1.4vw, 20px); }
#bd-shop .wallet { font-size: clamp(16px, 2vw, 28px); font-weight: 800; margin-bottom: 0.6em; }
#bd-shop .menu-item small { display: block; font-size: 0.6em; opacity: 0.8; text-transform: none; }
#bd-shop .menu-item.cant { opacity: 0.45; }
#bd-result .stats td:first-child { text-align: left; }
`;

const costText = (cost) => Object.entries(cost).map(([k, n]) => `${n} ${RES[k].icon}`).join(' + ');
const fmt = (s) => { s = Math.max(0, Math.floor(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export class BedsUI {
  // actions: { pause, resume, retry, quit, closeShop }
  constructor({ ui, sound, input, actions }) {
    this.ui = ui;
    this.sound = sound;
    this.input = input;
    this.actions = actions;
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    this.hud = document.createElement('div');
    this.hud.id = 'bd-hud';
    this.hud.className = 'hidden';
    const screen = (id, inner) => { const d = document.createElement('div'); d.id = id; d.className = 'screen hidden'; d.innerHTML = inner; return d; };
    this.pauseEl = screen('bd-pause', `<div class="panel"><h2>PAUSED</h2><div class="menu"></div></div>`);
    this.resultEl = screen('bd-result', `<div class="panel wide"><h2 class="title"></h2><table class="stats"></table><div class="menu"></div></div>`);
    this.shopEl = screen('bd-shop', `<div class="panel wide"><h2>🛒 SHOP</h2><div class="wallet"></div><div class="menu"></div></div>`);
    const before = document.getElementById('pad-status');
    for (const el of [this.hud, this.pauseEl, this.resultEl, this.shopEl]) document.body.insertBefore(el, before);
    this.pauseMenu = new Menu(this.pauseEl.querySelector('.menu'), [
      { label: 'Resume', action: actions.resume },
      { label: 'Restart', action: actions.retry },
      { label: 'Quit to Menu', action: actions.quit },
    ], { onBack: actions.resume });
    this.resultMenu = new Menu(this.resultEl.querySelector('.menu'), [
      { label: 'Play Again', action: actions.retry },
      { label: 'Menu', action: actions.quit },
    ]);
    this.shopMenu = new Menu(this.shopEl.querySelector('.menu'), [], { onBack: actions.closeShop });
  }

  show(screen) {
    this.hud.classList.toggle('hidden', screen !== 'beds' && screen !== 'bedsPause' && screen !== 'bedsShop');
    if (screen === 'bedsPause') { this.pauseMenu.index = 0; this.pauseMenu.render(); }
    if (screen === 'bedsResult') { this.resultMenu.index = 0; this.resultMenu.render(); }
  }

  // ---------------------------------------------------------------- the shop
  openShop(person) {
    const g = this.game;
    this.shopper = person;
    const items = SHOP.map((it) => ({
      label: () => {
        const owned = g.owned(person, it), ok = g.canAfford(person, it);
        return `<span class="${owned || !ok ? 'cant' : ''}">${it.icon} ${esc(it.name)} · ${owned ? (it.id === 'apple' ? 'full health' : 'owned') : costText(it.cost)}<small>${esc(it.desc)}</small></span>`;
      },
      action: () => {
        if (g.buy(person, it.id)) { this.sound.ok && this.sound.tone({ freq: 880, endFreq: 1320, dur: 0.1, gain: 0.08, type: 'triangle' }); }
        else if (this.sound.ok) this.sound.tone({ freq: 200, dur: 0.1, gain: 0.06, type: 'square' });
        this.renderShop();
      },
    }));
    items.push({ label: 'Done', action: this.actions.closeShop });
    this.shopMenu.items = items;
    this.shopMenu.index = 0;
    this.renderShop();
  }

  renderShop() {
    const p = this.shopper;
    this.shopEl.querySelector('.wallet').innerHTML = `${p.slot != null ? `${esc(p.name)} · ` : ''}${RES.iron.icon} ${p.inv.iron} &nbsp; ${RES.gold.icon} ${p.inv.gold} &nbsp; ${RES.gems.icon} ${p.inv.gems} &nbsp; 🧱 ${p.inv.blocks}`;
    this.shopMenu.render();
    // Grey out what you can't buy (the label marks it; the button follows)
    [...this.shopMenu.el.children].forEach((b) => b.classList.toggle('cant', !!b.querySelector('.cant')));
  }

  // ---------------------------------------------------------------- HUD
  start(game, scene) {
    this.game = game;
    this.scene = scene;
    this.startT = performance.now();
    this.shoutT = 0;
    const two = game.humans.length > 1;
    this.hud.innerHTML = `
      ${game.humans.map((p) => `
      <div class="pv${two ? ' half' : ''}">
        <div class="hurt"></div><div class="cross"></div>
        <div class="msg hidden"></div><div class="prompt hidden"></div>
        <div class="hp"><div>${two ? `<span style="color:${TEAMS[0].css}">${esc(p.name)}</span>` : '❤'}</div><div class="bar"><div class="fill"></div></div></div>
        <div class="inv"></div>
        <div class="help"></div>
      </div>`).join('')}
      <div class="top">${TEAMS.map((t, i) => `<div class="team" style="--c:${t.css}" data-t="${i}"></div>`).join('')}</div>
      <div class="clock"></div>
      <div class="shout hidden"></div>
      <div class="mousehint hidden">🖱 Double-click to look around with the mouse</div>`;
    this.q = (sel) => this.hud.querySelector(sel);
    this.pvs = [...this.hud.querySelectorAll('.pv')].map((el) => ({ el, q: (s) => el.querySelector(s), last: {}, hurtT: 0 }));
    this.teamEls = [...this.hud.querySelectorAll('.team')];
    this.last = {};
  }

  set(el, k, html, last = this.last) { if (last[k] === html) return; last[k] = html; el.innerHTML = html; }

  scheme(p) {
    if (p.slot == null) return 'full';
    const slot = this.input.slots[p.slot];
    if (!slot || slot.pad) return 'pad';
    return /left/i.test(slot.label) ? 'left' : /right/i.test(slot.label) ? 'right' : 'full';
  }

  shout(html, t = 2.2) {
    const el = this.q('.shout');
    el.innerHTML = html;
    el.classList.remove('hidden');
    this.shoutT = t;
  }

  update(dt = 1 / 60) {
    const g = this.game;
    if (!g) return;
    g.bases.forEach((b, i) => {
      const alive = g.teamAlive(i), left = g.people.filter((p) => p.team === i && !p.out).length;
      this.teamEls[i].classList.toggle('out', !alive);
      this.set(this.teamEls[i], 't' + i, `<b>${TEAMS[i].name}${i === 0 ? ' (you)' : ''}</b><br>${b.bed.alive ? '🛏️' : '❌'} ${alive ? '👤'.repeat(left) : 'OUT'}`);
    });
    const rot = BED_ROT - g.time;
    this.set(this.q('.clock'), 'clock', g.bases.some((b) => b.bed.alive) ? `⏱ ${fmt(g.time)}<br><small>Beds break in ${fmt(rot)}</small>` : `⏱ ${fmt(g.time)}<br><small>No beds left!</small>`);
    this.shoutT = Math.max(0, this.shoutT - dt);
    this.q('.shout').classList.toggle('hidden', this.shoutT <= 0);
    g.humans.forEach((p, i) => {
      const pv = this.pvs[i], q = pv.q;
      const fill = q('.hp .fill');
      fill.style.width = Math.max(0, p.hp) + '%';
      fill.classList.toggle('low', p.hp < 35);
      pv.hurtT = Math.max(0, pv.hurtT - dt);
      q('.hurt').style.opacity = String(p.alive ? Math.min(0.8, pv.hurtT * 2) : 0.4);
      q('.cross').style.display = p.alive && p.cam === 'first' ? '' : p.alive ? '' : 'none';
      this.set(q('.inv'), 'inv', `${RES.iron.icon} ${p.inv.iron} &nbsp;${RES.gold.icon} ${p.inv.gold} &nbsp;${RES.gems.icon} ${p.inv.gems}<br>🧱 ${p.inv.blocks}${p.fireballs ? ` &nbsp;🔥 ${p.fireballs}` : ''}<div class="gear">${SWORDS[p.sword].icon} ${SWORDS[p.sword].name}${p.armor ? ' · 🛡️' : ''}${p.pick ? ' · ⛏️' : ''}</div>`, pv.last);
      const msg = q('.msg');
      const text = p.out ? `YOU'RE OUT<small>${g.teamAlive(0) ? 'Your teammate is still in it!' : ''}</small>` : !p.alive ? `YOU FELL!<small>Back on your island in ${Math.max(1, Math.ceil(p.downT))}</small>` : g.phase === 'intro' ? `PROTECT YOUR BED!<small>Break the other beds · be the last team flying</small>` : '';
      msg.classList.toggle('hidden', !text || g.over);
      this.set(msg, 'msg', text, pv.last);
      const prompt = q('.prompt');
      const near = g.nearShop(p) && !g.over;
      const shopKey = { pad: 'Y', full: g.humans.length === 1 && this.input.pads.length ? 'Y / I' : 'I', left: 'T', right: 'I' }[this.scheme(p)];
      const tip = near ? `${shopKey}: open the shop 🛒` : p.alive && p.inv.blocks === 0 && g.time > 6 && g.time < 60 ? 'Buy blocks at your shop 🛒 to build bridges' : '';
      prompt.classList.toggle('hidden', !tip);
      this.set(prompt, 'prompt', tip, pv.last);
      this.set(q('.help'), 'help', g.humans.length === 1 && this.input.pads.length ? HELP.pad : HELP[this.scheme(p)], pv.last);
      if (performance.now() - this.startT > 40000) q('.help').style.opacity = '0';
    });
    const hint = this.q('.mousehint');
    hint.classList.toggle('hidden', !!document.pointerLockElement || this.input.pads.length > 0 || g.humans.length > 1 || performance.now() - this.startT > 30000);
  }

  // ---------------------------------------------------------------- events
  onEvent(e, g) {
    const s = this.sound, ok = s.ok, input = this.input;
    const mine = (p) => p && p.human;
    const slot = (p) => (p && p.slot != null ? p.slot : undefined);
    switch (e.type) {
      case 'swing': if (ok && mine(e.person)) s.whoosh(); break;
      case 'hurt':
        if (mine(e.person)) { const pv = this.pvs[e.person.index]; if (pv) pv.hurtT = 0.4; input.rumble(0.5, 0.4, 120, slot(e.person)); }
        if (ok && (mine(e.person) || mine(e.by))) s.punch(0.7);
        break;
      case 'place': if (ok && mine(e.by)) s.tone({ freq: 220, endFreq: 160, dur: 0.05, gain: 0.08, type: 'square' }); break;
      case 'blockBreak': if (ok) s.noiseBurst({ freq: 900, q: 0.8, dur: 0.08, gain: 0.12 }); break;
      case 'pickup': if (ok && mine(e.person)) s.tone({ freq: e.kind === 'gems' ? 1400 : e.kind === 'gold' ? 1100 : 800, endFreq: 1500, dur: 0.06, gain: 0.05, type: 'triangle' }); break;
      case 'bedHit': if (ok) s.noiseBurst({ freq: 500, q: 0.6, dur: 0.06, gain: 0.1 }); if (e.team === 0 && !mine(e.by)) this.shout(`<span style="color:#ff6050">⚠ YOUR BED IS UNDER ATTACK!</span>`, 1.2); break;
      case 'bedBroken':
        if (e.team === 0) { this.shout(`<span style="color:#ff6050">YOUR BED IS GONE!</span><br><small>Don't fall again!</small>`, 3); if (ok) s.tone({ freq: 300, endFreq: 80, dur: 0.6, gain: 0.15, type: 'sawtooth' }); }
        else { this.shout(`<span style="color:${TEAMS[e.team].css}">${TEAMS[e.team].name.toUpperCase()} BED BROKEN!</span>${mine(e.by) ? '<br><small>Nice one!</small>' : ''}`, 2.4); if (ok) s.cheer(mine(e.by) ? 1 : 0.4); }
        break;
      case 'died':
        if (mine(e.person)) { input.rumble(1, 0.7, 350, slot(e.person)); if (ok) s.tone({ freq: 400, endFreq: 120, dur: 0.4, gain: 0.12, type: 'sawtooth' }); }
        else if (mine(e.by)) { if (ok) s.tone({ freq: 900, endFreq: 1400, dur: 0.15, gain: 0.08, type: 'square' }); if (e.out) this.shout(`<span style="color:${TEAMS[e.person.team].css}">${TEAMS[e.person.team].name.toUpperCase()} IS OUT!</span>`); }
        break;
      case 'boom': if (ok) s.noiseBurst({ freq: 120, q: 0.4, dur: 0.5, gain: 0.45, type: 'lowpass' }); break;
      case 'throw': if (ok) s.whoosh(); break;
      case 'bedRot': this.shout('⏱ TIME! EVERY BED BREAKS!<br><small>Last team flying wins</small>', 3); if (ok) s.bell(2); break;
      case 'won': if (ok) s.cheer(1.2); break;
      case 'lost': break;
    }
  }

  showResult(g) {
    const won = g.phase === 'won';
    this.resultEl.querySelector('.title').textContent = won ? '🏆 YOUR TEAM WINS!' : '☁️ YOUR TEAM IS OUT';
    const rows = [['Beds broken', g.stats.beds], ['Knocked out', g.stats.kills], ['Blocks placed', g.stats.blocks], ['Falls', g.stats.falls], ['Time', fmt(g.time)]];
    this.resultEl.querySelector('.stats').innerHTML = rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('');
  }
}
