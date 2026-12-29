// The Smithy's screens in Mega Mix (game/smith.js), shown in the trade window
// (worldui.js): pick an ore to smelt, design a weapon, look through the ones
// you've made, and the two mini-games (drawn on a canvas).
import { esc } from './ui.js';
import { GOODS } from './game/ranch.js';
import { MELEE } from './game/world.js';
import { METALS, EFFECTS, HANDLES, BARS, NAMES } from './game/forged.js';
import { RECIPES, WEAPONS_MAX, BLOWS, Smelt, Hammer, costOf, statsOf, starsOf, cleanName } from './game/smith.js';

const css = (n) => '#' + n.toString(16).padStart(6, '0');
const stars = (n) => '⭐'.repeat(n) + '☆'.repeat(3 - n);
const list = (cost) => Object.entries(cost).map(([k, n]) => `${n} ${GOODS[k].icon}`).join(' + ');
const step = (o, cur, d) => { const a = Array.isArray(o) ? o : Object.keys(o); return a[(a.indexOf(cur) + d + a.length) % a.length]; };
const W = 640, H = 380;

export class SmithUI {
  constructor(wui) {
    this.ui = wui;
    this.design = { type: 'sword', metal: 'iron', effect: 'none', handle: 'red', name: NAMES[0] };
    const st = document.createElement('style');
    st.textContent = `#wd-trade .smwrap { display: none; margin: 1vh auto 0; }
#wd-trade.smithgame .smwrap { display: block; } #wd-trade.smithgame .menu, #wd-trade.smithgame .purse { display: none; }
#wd-trade .menu-item:has(.arrow) small { display: inline; margin-left: 0.5em; }
#wd-trade .smwrap canvas { display: block; width: min(640px, 84vw); margin: auto; border-radius: 14px; box-shadow: 0 0 0 4px #ff9a30, 0 0 26px #ff7a1088; cursor: pointer; touch-action: none; }
#wd-trade .smname { display: none; width: 100%; box-sizing: border-box; font: inherit; font-size: 22px; padding: 8px 12px; margin-bottom: 1vh; border-radius: 8px; border: 2px solid #ffd23f; background: #000c; color: #fff; }
#wd-trade .swatch2 { display: inline-block; width: 1em; height: 1em; border-radius: 4px; vertical-align: -0.12em; border: 2px solid #fff8; background: var(--c); }`;
    document.head.appendChild(st);
    const menu = wui.tradeEl.querySelector('.menu');
    this.wrap = document.createElement('div'); this.wrap.className = 'smwrap';
    this.cv = document.createElement('canvas'); this.cv.width = W; this.cv.height = H;
    this.wrap.appendChild(this.cv);
    this.input = document.createElement('input');
    Object.assign(this.input, { className: 'smname', type: 'text', maxLength: 18, placeholder: 'Name your weapon, then Enter', spellcheck: false, autocomplete: 'off' });
    menu.before(this.input); menu.after(this.wrap);
    this.input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') this.named(true); else if (e.key === 'Escape') this.named(false); });
    this.input.addEventListener('blur', () => this.named(true));
    // The mouse (or a finger) works too
    this.cv.addEventListener('pointerdown', (e) => { e.preventDefault(); this.mouse = this.tap = true; });
    for (const t of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(t, () => { this.mouse = false; });
  }

  get smith() { return this.ui.world.smith; }
  get hero() { return this.ui.trading.hero; }
  tone(o) { if (this.ui.sound.ok) this.ui.sound.tone(o); }
  bad() { this.tone({ freq: 220, endFreq: 160, dur: 0.12, gain: 0.06 }); }

  // A page of the menu
  page(name, title, says, items, keep) {
    const el = this.ui.tradeEl, m = this.ui.tradeMenu, bag = this.ui.world.ranch.bag;
    el.classList.remove('smithgame');
    el.querySelector('h2').textContent = title;
    el.querySelector('.says').textContent = says;
    el.querySelector('.tip').innerHTML = '🎮 A choose · ◀ ▶ change · B close &nbsp; ⌨ arrows · Enter · Esc close · or click';
    const mine = ['coal', 'copper', 'iron', 'silver', 'gold', 'gem', 'copperbar', 'ironbar', 'silverbar', 'steel', 'goldbar', 'diamond'].filter((k) => bag[k] > 0);
    el.querySelector('.purse').innerHTML = `🧺 ${mine.map((k) => `${GOODS[k].icon}<b>${bag[k]}</b> <small>${esc(GOODS[k].name)}</small>`).join(' &nbsp; ') || 'No ore yet: break rocks in a mine ⛏️'}`;
    m.items = items;
    m.index = keep ? Math.min(m.index, items.length - 1) : 0;
    m.render();
  }
  row(icon, name, small, right = '', ok = true) { return `<span class="row${ok ? '' : ' no'}"><span>${icon} ${esc(name)}<small>${esc(small)}</small></span><span class="cost">${right}</span></span>`; }

  open(hero, page = 'home') {
    this.ui.trading = { smith: true, hero };
    this.fromPause = page === 'rack';
    if (page === 'rack') { this.rack(); return; }
    this.home(this.smith.welcome() ? 'Here\'s some ore to get you started! Smelt it into bars, then make a weapon.' : null);
  }

  home(says) {
    const S = this.smith;
    this.page('home', '⚒️ Your Smithy', says || 'What do you want to make?', [
      { label: this.row('🔥', 'Smelt ore', 'Heat it, pour it, get metal bars. Do it well for double!'), action: () => this.smeltMenu() },
      { label: this.row('⚒️', 'Forge a custom weapon', 'Pick the type, metal, magic, color and name'), action: () => this.forgeMenu() },
      { label: this.row('🗡️', 'My weapons', `${S.weapons.length} of ${WEAPONS_MAX} made`), action: () => this.rack() },
      { label: '👋 Done', action: () => this.ui.closeTrade() },
    ]);
  }

  smeltMenu(keep = false, says = 'Hold the button to pump the fire. Keep the needle in the green!') {
    const S = this.smith;
    this.page('smelt', '🔥 Smelt ore', says, [
      ...RECIPES.map((r) => {
        const why = S.short(r.needs), g = GOODS[r.id];
        return { label: this.row(g.icon, g.name, why ? `Need ${why}` : `Uses ${list(r.needs)}`, why ? '🔒' : '🔥 Smelt', !why), action: () => { if (!S.take(r.needs)) { this.bad(); return; } this.play(new Smelt(), { recipe: r, cost: r.needs }); } };
      }),
      { label: '‹ Back', action: () => this.home() },
    ], keep);
  }

  forgeMenu(keep = false, says = 'Make it yours! Then hammer it on the anvil.') {
    const S = this.smith, d = this.design, turn = (key, from) => ({ left: () => { d[key] = step(from, d[key], -1); this.forgeMenu(true); }, right: () => { d[key] = step(from, d[key], 1); this.forgeMenu(true); } });
    const cost = costOf(d), full = S.weapons.length >= WEAPONS_MAX, why = full ? 'Your rack is full: melt one down first' : S.short(cost) && `Need ${S.short(cost)}`;
    const lo = statsOf({ ...d, q: 0 }), hi = statsOf({ ...d, q: 1 }), fx = EFFECTS[d.effect], sw = (c) => `<span class="swatch2" style="--c:${css(c)}"></span>`;
    this.page('forge', '⚒️ Forge a weapon', says, [
      { label: `Type: ${MELEE[d.type].icon} ${MELEE[d.type].name} <small>${esc(MELEE[d.type].desc)}</small>`, ...turn('type', BARS) },
      { label: `Metal: ${sw(METALS[d.metal].blade)} ${METALS[d.metal].name}`, ...turn('metal', METALS) },
      { label: `Magic: ${fx.icon} ${fx.name} <small>${esc(fx.desc)}</small>`, ...turn('effect', EFFECTS) },
      { label: `Handle: ${sw(HANDLES[d.handle])} ${d.handle}`, ...turn('handle', HANDLES) },
      { label: `Name: <b>${esc(d.name)}</b> <small>(Enter / A: type your own)</small>`, ...turn('name', NAMES), action: () => { this.input.style.display = 'block'; this.input.value = d.name; this.input.focus(); this.input.select(); } },
      { label: this.row('🔨', 'Forge it!', why || `Hits for ${lo.dmg} to ${hi.dmg} (plain ${MELEE[d.type].name.toLowerCase()}: ${MELEE[d.type].dmg}) · ${(1 / hi.cd).toFixed(1)} hits a second`, list(cost), !why),
        action: () => { if (full || !S.take(cost)) { this.bad(); return; } this.play(new Hammer(), { design: { ...d }, cost }); } },
      { label: '‹ Back', action: () => this.home() },
    ], keep);
  }
  named(ok) {
    if (this.input.style.display !== 'block') return;
    this.input.style.display = 'none';
    const n = cleanName(this.input.value);
    if (ok && n) this.design.name = n;
    this.input.blur();
    if (this.ui.trading && this.ui.trading.smith) this.forgeMenu(true);
  }

  rack(keep = false, says = null) {
    const S = this.smith, h = this.hero;
    const melt = this.melting; this.melting = null;
    this.page('rack', '🗡️ My weapons', says || (S.weapons.length ? 'Pick one to hold it.' : 'Nothing here yet. Forge your first one at the Smithy by your home!'), [
      ...S.weapons.flatMap((d) => {
        const s = MELEE[d.id], held = h.melee === d.id;
        return [
          { label: this.row(s.icon, d.name, `${s.desc} · hits for ${s.dmg} · ${stars(starsOf(d.q))}`, held ? '<span style="color:#9f9">● Holding</span>' : 'Hold'), action: () => { h.melee = held ? 'fists' : d.id; this.tone({ freq: 700, endFreq: 1000, dur: 0.1, gain: 0.07 }); this.rack(true); } },
          ...(this.fromPause ? [] : [{ label: melt === d.id ? `<small>🔥 Really melt ${esc(d.name)}? Press again</small>` : `<small>🔥 Melt it down for half its metal</small>`, action: () => { if (melt === d.id) { S.scrap(d.id); this.ui.tradeMenu.index = 0; this.rack(true, `${d.name} is melted down.`); } else { this.melting = d.id; this.rack(true); } } }]),
        ];
      }),
      this.fromPause ? { label: '👋 Done', action: () => this.ui.closeTrade() } : { label: '‹ Back', action: () => this.home() },
    ], keep);
  }

  // ---------------------------------------------------------------- playing
  play(game, job) {
    this.game = game; this.job = job; this.tap = this.mouse = false; this.sparks = []; this.result = null; this.shown = 0; this.was = true;
    const el = this.ui.tradeEl, melt = game instanceof Smelt;
    el.classList.add('smithgame');
    el.querySelector('h2').textContent = melt ? `🔥 Smelting ${GOODS[job.recipe.id].name}` : `🔨 Forging ${job.design.name}`;
    el.querySelector('.tip').innerHTML = `🎮 A &nbsp; ⌨ Space or J &nbsp; 🖱️ click ${melt ? '(hold it)' : ''} · B / Esc stop (you get your ${melt ? 'ore' : 'metal'} back)`;
    el.querySelector('.says').textContent = '';
    this.draw();
  }
  // The window closed: give back what an unfinished game took
  closed() {
    this.named(false);
    if (this.game && !this.result) this.smith.give(this.job.cost);
    this.game = null; this.melting = null;
    this.ui.tradeEl.classList.remove('smithgame');
  }

  handle(s, dt) {
    const g = this.game, hold = !!(s.fireHeld || s.block || this.mouse), press = (hold && !this.was) || !!this.tap || !!s.jab;
    this.was = hold; this.tap = false;
    const says = this.ui.tradeEl.querySelector('.says');
    for (const p of this.sparks) { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 700 * dt; }
    this.sparks = this.sparks.filter((p) => p.t < 0.7);
    if (this.result) {
      this.shown += dt;
      if (this.shown > 0.7 && (press || s.confirm || s.back)) {
        const again = this.result; this.game = null;
        if (again.recipe) this.smeltMenu(true, 'Smelt some more, or go and forge something!'); else this.rack(false, `${again.name} is yours, and you're holding it!`);
        return;
      }
      this.draw(); return;
    }
    if (s.back) { const forge = !!this.job.design; this.smith.give(this.job.cost); this.game = null; if (forge) this.forgeMenu(true); else this.smeltMenu(true); return; }
    if (g instanceof Smelt) {
      const ph = g.phase, burns = g.burns;
      g.update(hold, dt);
      says.textContent = g.phase === 'heat' ? 'HOLD to pump the fire, let go to cool. Stay in the green!' : 'HOLD to pour. Let go at the line!';
      if (g.burns > burns) { this.burst(320, 120, 20, '#ff5020'); this.tone({ freq: 160, endFreq: 90, dur: 0.25, gain: 0.1, type: 'sawtooth' }); }
      if (ph !== g.phase) this.tone({ freq: 600, endFreq: 1100, dur: 0.2, gain: 0.08 });
      if (hold && g.phase === 'heat' && Math.random() < dt * 14) this.burst(150, 250, 2, '#ffb040');
      if (g.phase === 'done') {
        const r = this.smith.finishSmelt(this.hero, this.job.recipe, g.score), good = GOODS[this.job.recipe.id];
        this.finish({ recipe: true, stars: r.stars, line: `+${r.n} ${good.icon} ${r.n === 1 ? good.one : good.name}`, sub: g.spilled ? 'You spilled it! Let go sooner next time' : r.stars === 3 ? 'Perfect! Double bars!' : r.stars === 2 ? 'Nice! You saved a coal' : 'You can do better than that!' });
      }
    } else {
      g.update(press, dt);
      says.textContent = `Hit when the marker is on the glowing spot! ${g.hits.length} of ${BLOWS}`;
      if (g.struck) {
        g.struck = false;
        const q = g.hits.at(-1);
        this.burst(320, 215, 8 + Math.round(q * 26), q > 0.8 ? '#fff0a0' : '#ff9a40');
        this.tone({ freq: 700 + q * 700, endFreq: 500 + q * 500, dur: 0.18, gain: 0.12, type: 'triangle' });
        this.ui.input.rumble(0.3 + q * 0.5, 0.4, 90, this.hero.slot);
        this.word = q > 0.8 ? 'PERFECT!' : q > 0.45 ? 'GOOD!' : 'CLUNK'; this.wordT = 0.5;
      }
      this.wordT = Math.max(0, (this.wordT || 0) - dt);
      if (g.phase === 'done') {
        const d = this.smith.finishForge(this.hero, this.job.design, g.score);
        if (d) this.finish({ name: d.name, stars: starsOf(d.q), line: `${MELEE[d.id].icon} ${d.name}`, sub: `${MELEE[d.id].desc} · hits for ${MELEE[d.id].dmg}` });
      }
    }
    this.draw();
  }
  finish(r) {
    this.result = r; this.shown = 0;
    this.burst(320, 180, 50, '#ffd23f');
    const s = this.ui.sound;
    if (s.ok) { s.bell(1); if (r.stars === 3) s.cheer(1); }
    this.ui.tradeEl.querySelector('.says').textContent = 'Press the button to carry on';
  }
  burst(x, y, n, color) { for (let i = 0; i < n; i++) this.sparks.push({ x, y, vx: (Math.random() - 0.5) * 520, vy: -Math.random() * 420, t: 0, color }); }

  draw() {
    const g = this.game, c = this.cv.getContext('2d');
    if (!g) return;
    const box = (x, y, w, h, col, r = 8) => { c.fillStyle = col; c.beginPath(); c.roundRect(x, y, w, h, r); c.fill(); };
    const text = (t, x, y, size, col = '#fff') => { c.font = `900 ${size}px system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineWidth = size / 7; c.strokeStyle = '#000a'; c.lineJoin = 'round'; c.strokeText(t, x, y); c.fillStyle = col; c.fillText(t, x, y); };
    const bg = c.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#2a1c1a'); bg.addColorStop(1, '#4a2a1c'); c.fillStyle = bg; c.fillRect(0, 0, W, H);
    if (g instanceof Smelt) {
      const ore = css({ copperbar: 0xe08a50, ironbar: 0xc4cad4, silverbar: 0xf0f4ff, steel: 0x8fa0b8, goldbar: 0xffc830 }[this.job.recipe.id]);
      if (g.phase === 'heat') {
        // The furnace, its fire as big as it is hot, and the ore melting in it
        box(50, 60, 220, 280, '#8a4030', 14); box(80, 130, 160, 180, '#1a0c08', 30);
        for (let i = 0; i < 7; i++) {
          const x = 98 + i * 21, hgt = 25 + g.temp * 130 * (0.7 + 0.3 * Math.sin(g.t * 11 + i * 2));
          c.fillStyle = i % 2 ? '#ff7a18' : '#ffc030'; c.beginPath(); c.moveTo(x - 15, 310); c.quadraticCurveTo(x - 9, 310 - hgt * 0.6, x, 310 - hgt); c.quadraticCurveTo(x + 9, 310 - hgt * 0.6, x + 15, 310); c.fill();
        }
        c.globalAlpha = 1 - g.melt * 0.8; for (const [x, y] of [[135, 215], [165, 205], [185, 220], [150, 190]]) box(x - 14, y - 12, 28, 24, '#7a706a', 7); c.globalAlpha = 1;
        box(110, 232, 100, 26, '#3a3d45', 8); if (g.melt > 0) box(115, 236, 90 * g.melt, 14, ore, 6);
        // The heat gauge
        const Y = (v) => 330 - v * 280;
        box(320, 50, 60, 280, '#0008', 10); box(320, Y(1), 60, 24, '#d02a1a', 10);
        box(320, Y(g.zone + g.half), 60, g.half * 2 * 280, g.inZone ? '#4cff6a' : '#2a9a40', 6);
        c.fillStyle = '#fff'; c.beginPath(); c.moveTo(392, Y(g.temp)); c.lineTo(420, Y(g.temp) - 13); c.lineTo(420, Y(g.temp) + 13); c.fill(); c.fillRect(316, Y(g.temp) - 2, 78, 4);
        text('HEAT', 350, 28, 22, '#ffd98a');
        text(g.temp > 0.97 ? 'TOO HOT!' : g.inZone ? 'MELTING!' : g.temp < g.zone ? 'HOTTER!' : 'COOLER!', 530, 120, 30, g.temp > 0.97 ? '#ff6050' : g.inZone ? '#7cff8a' : '#ffd23f');
        text(`${Math.round(g.melt * 100)}% melted`, 530, 175, 24);
      } else {
        // The crucible tips over the mold; fill it to the line
        const f = Math.min(1, g.fill), pour = g.phase === 'pour' && g.pouring;
        c.save(); c.translate(230, 90); c.rotate(pour ? 0.8 : 0.1); box(-55, -45, 110, 80, '#3a3d45', 16); box(-45, -38, 90, 20, ore, 8); c.restore();
        if (pour) box(285, 110, 14, 210 - f * 150, ore, 6);
        box(200, 160, 200, 180, '#6a5a50', 10); box(220, 170, 160, 160, '#1a1210', 4); box(220, 330 - f * 160, 160, f * 160, ore, 2);
        const ly = 330 - g.line * 160; c.fillStyle = '#4cff6a'; c.fillRect(205, ly - 3, 190, 6); text('◀ stop here', 470, ly, 22, '#7cff8a');
      }
    } else {
      // The anvil, the glowing blade getting longer, and the timing bar
      const n = g.hits.length, d = this.job.design;
      box(220, 240, 200, 34, '#4a4e58', 8); box(275, 270, 90, 40, '#3a3d45', 4);
      const len = 90 + n * 34; box(320 - len / 2, 216, len, 24, '#ff8a30', 8); box(320 - len / 2 + 6, 221, len - 12, 9, css(METALS[d.metal].blade), 5); box(320 - len / 2 - 46, 220, 50, 16, css(HANDLES[d.handle]), 6);
      const up = g.wait > 0 && n ? g.wait / 0.35 : 0; c.save(); c.translate(430, 150); c.rotate(-0.2 - (1 - up) * 0.5); box(-105, -26, 60, 44, '#8a909c', 6); box(-50, -10, 130, 14, '#7a4e2a', 5); c.restore();
      box(70, 40, 500, 36, '#0009', 18);
      for (const [w, col] of [[0.14, '#a05a18'], [0.07, '#ffb020'], [0.03, '#fff0a0']]) box(70 + (g.spot - w) * 500, 40, w * 1000, 36, col, 10);
      box(70 + g.x * 500 - 4, 30, 8, 56, '#fff', 4);
      for (let i = 0; i < BLOWS; i++) { c.beginPath(); c.arc(240 + i * 40, 345, 12, 0, 7); c.fillStyle = i < n ? (g.hits[i] > 0.8 ? '#ffd23f' : g.hits[i] > 0.45 ? '#7cd07c' : '#a05040') : '#0008'; c.fill(); }
      if (this.wordT > 0) text(this.word, 320, 130, 38, '#ffd23f');
    }
    for (const p of this.sparks) { c.globalAlpha = 1 - p.t / 0.7; c.fillStyle = p.color; c.fillRect(p.x - 3, p.y - 3, 6, 6); }
    c.globalAlpha = 1;
    if (this.result) { c.fillStyle = '#140c0af2'; c.fillRect(0, 0, W, H); text(stars(this.result.stars), 320, 115, 56); text(this.result.line, 320, 200, 36, '#ffd23f'); text(this.result.sub, 320, 262, 21); }
  }
}
