// HTML overlay: HUD, banners, and controller-navigable menus.
// Sized for a TV across the room (big text, title-safe margins).
import { WEAPONS } from './game/weapons.js';

const $ = (id) => document.getElementById(id);
// Names are typed by players, so escape them before putting them in HTML.
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const hex = (n) => '#' + n.toString(16).padStart(6, '0');

export class Menu {
  // items: [{ label: string | () => string, action?, left?, right? }]
  constructor(el, items, { onBack } = {}) {
    this.el = el;
    this.items = items;
    this.index = 0;
    this.onBack = onBack;
  }

  render() {
    this.el.innerHTML = '';
    this.items.forEach((it, i) => {
      const d = document.createElement('button');
      d.className = 'menu-item' + (i === this.index ? ' selected' : '');
      const label = typeof it.label === 'function' ? it.label() : it.label;
      d.innerHTML = it.left ? `<span class="arrow">◀</span> ${label} <span class="arrow">▶</span>` : label;
      d.addEventListener('mouseenter', () => { this.index = i; this.refresh(); });
      d.addEventListener('click', () => { this.index = i; (it.action || it.right || (() => {}))(); this.render(); });
      this.el.appendChild(d);
    });
  }

  refresh() {
    [...this.el.children].forEach((c, i) => c.classList.toggle('selected', i === this.index));
  }

  handle(s) {
    const it = this.items[this.index];
    if (s.navUp) { this.index = (this.index + this.items.length - 1) % this.items.length; this.render(); return 'move'; }
    if (s.navDown) { this.index = (this.index + 1) % this.items.length; this.render(); return 'move'; }
    if (s.navLeft && it.left) { it.left(); this.render(); return 'move'; }
    if (s.navRight && it.right) { it.right(); this.render(); return 'move'; }
    if (s.confirm) { (it.action || it.right || (() => {}))(); this.render(); return 'select'; }
    if (s.back && this.onBack) { this.onBack(); return 'back'; }
    return null;
  }
}

export class UI {
  constructor() {
    this.hud = $('hud');
    this.banner = $('banner');
    this.sub = $('subbanner');
    this.popups = $('popups');
    this.bannerTimer = null;
    this.trail = [100, 100, 100];
  }

  show(id) {
    for (const s of document.querySelectorAll('.screen')) s.classList.toggle('hidden', s.id !== id);
  }

  showHud(on) { this.hud.classList.toggle('hidden', !on); }

  // HUD slots: p1 = left (player 1), p2 = right (opponent), p3 = player 2's
  // smaller bars under player 1's in 2-on-1 (fighter f[2]).
  setNames(match, twoPlayer = false) {
    const [a, b, c] = match.f;
    $('p1name').textContent = twoPlayer ? `P1 · ${a.name}` : a.name;
    $('p2name').textContent = twoPlayer && !c ? `${b.name} · P2` : b.name;
    $('p3side').classList.toggle('hidden', !c);
    if (c) $('p3name').textContent = `P2 · ${c.name}`;
    match.f.forEach((f, i) => {
      for (const el of [$(`p${i + 1}pw`).parentElement, $(`p${i + 1}pwname`)]) el.style.setProperty('--pcolor', hex(f.powerMove.color));
    });
    this.readyShown = [null, null, null];
  }

  updateHud(match) {
    match.f.forEach((f, i) => {
      const hp = Math.max(0, f.hp) / f.maxHp * 100;
      this.trail[i] = Math.max(hp, this.trail[i] - 0.4);
      const n = i + 1;
      $(`p${n}hp`).style.width = hp + '%';
      $(`p${n}trail`).style.width = this.trail[i] + '%';
      $(`p${n}st`).style.width = f.stamina + '%';
      const team = match.teams[i];
      if (i < 2) $(`p${n}kd`).textContent = '●'.repeat(match.wins[team]) + '○'.repeat(Math.max(0, match.winsNeeded - match.wins[team]));
      $(`p${n}name`).classList.toggle('out', f.isOut || f.state === 'ko');
      $(`p${n}hp`).classList.toggle('low', hp < 30);
      $(`p${n}pw`).style.width = f.meter + '%';
      // Held weapon (game/weapons.js): name and hits left before it breaks
      const w = f.weapon && WEAPONS[f.weapon.type];
      const wText = w ? `${w.icon} ${w.name} ×${f.weapon.uses}` : '';
      if ($(`p${n}wpn`).textContent !== wText) $(`p${n}wpn`).textContent = wText;
      const ready = f.powerReady;
      if (this.readyShown[i] !== ready) {
        this.readyShown[i] = ready;
        $(`p${n}pw`).parentElement.classList.toggle('ready', ready);
        $(`p${n}pwname`).classList.toggle('ready', ready);
        const how = match.c[i].isHuman && match.c[i].powerHint ? ` — ${match.c[i].powerHint}` : '';
        $(`p${n}pwname`).textContent = ready ? `★ ${f.powerMove.name} ready${how}` : f.powerMove.name;
      }
    });
    const t = Math.ceil(match.clock);
    $('timer').textContent = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
    $('timer').classList.toggle('urgent', match.clock <= 10 && match.phase === 'fight');
    $('round').textContent = `ROUND ${match.round}`;
  }

  resetTrail() { this.trail = [100, 100, 100]; }

  flash(text, sub = '', ms = 1400, cls = '') {
    clearTimeout(this.bannerTimer);
    this.banner.textContent = text;
    this.sub.textContent = sub;
    this.banner.className = 'show ' + cls;
    this.sub.className = sub ? 'show' : '';
    void this.banner.offsetWidth; // restart animation
    if (ms > 0) this.bannerTimer = setTimeout(() => this.clearBanner(), ms);
  }

  clearBanner() { this.banner.className = ''; this.sub.className = ''; }

  flashPower(name, color, by) {
    this.flash(name, by, 1100, 'power');
    this.banner.style.setProperty('--pcolor', hex(color));
  }

  popup(text, side = 0, cls = '') {
    const d = document.createElement('div');
    d.className = `popup side${side} ${cls}`;
    d.textContent = text;
    this.popups.appendChild(d);
    setTimeout(() => d.remove(), 900);
  }

  // slots: in 2-player mode, the two players' device labels.
  setPad(name, blocked = false, slots = null) {
    const el = $('pad-status');
    el.textContent = slots ? `P1: ${slots[0]}   ·   P2: ${slots[1]}`
      : name ? '🎮 Controller connected'
      : blocked ? '⌨ Keyboard only — this view blocks controllers; open this page in Chrome/Edge to use one'
      : '⌨ Keyboard — connect an Xbox controller and press any button';
    el.classList.toggle('connected', !!name);
  }

  // twoPlayer: announce the winning player instead of "YOU WIN / YOU LOSE".
  // In 2-on-1 the columns are player 1, player 2, and the boss.
  showResult(match, playerIndex = 0, twoPlayer = false) {
    const r = match.result;
    const me = match.f[playerIndex], them = match.f[1 - playerIndex];
    const team = match.handicap;
    let title;
    if (!r.winner) title = 'DRAW';
    else if (team) title = r.team === 0 ? 'PLAYERS WIN!' : 'THE BOSS WINS';
    else if (twoPlayer) title = `PLAYER ${match.f.indexOf(r.winner) + 1} WINS!`;
    else title = r.winner === me ? 'YOU WIN!' : 'YOU LOSE';
    $('result-title').textContent = title;
    $('result-title').className = !r.winner ? '' : twoPlayer || r.team === 0 ? 'win' : 'lose';
    const how = r.method === 'KO' ? `Rounds ${r.detail} · K.O. in round ${r.round}, ${fmt(r.time)}`
      : r.method === 'Ring Out' ? `Rounds ${r.detail} · ring out in round ${r.round}, ${fmt(r.time)}`
      : r.method === 'Time' ? `Rounds ${r.detail} · won on time in round ${r.round}`
      : `Rounds ${r.detail}`;
    $('result-method').textContent = how;
    if (team) return this.teamResult(match);

    const acc = (f) => f.stats.thrown ? Math.round(f.stats.landed / f.stats.thrown * 100) : 0;
    const rows = [
      ['Rounds won', match.wins[playerIndex], match.wins[1 - playerIndex]],
      ['Attacks landed', me.stats.landed, them.stats.landed],
      ['Attacks thrown', me.stats.thrown, them.stats.thrown],
      ['Accuracy', acc(me) + '%', acc(them) + '%'],
      ['Damage dealt', Math.round(me.stats.damage), Math.round(them.stats.damage)],
      ['Power moves landed', me.stats.powerLanded, them.stats.powerLanded],
      ['K.O.s', me.stats.kos, them.stats.kos],
    ];
    const mark = (log, side) => (log.winner === side || log.winner === -1 ? (log.how === 'KO' ? 'K.O.' : log.how) + (log.perfect && log.winner === side ? ' ★' : '') : '–');
    match.roundLog.forEach((log, i) => rows.push([`Round ${i + 1}`, mark(log, playerIndex), mark(log, 1 - playerIndex)]));
    $('result-stats').innerHTML =
      `<tr><th></th><th>${esc(me.name)}</th><th>${esc(them.name)}</th></tr>` +
      rows.map(([k, x, y]) => `<tr><td>${k}</td><td>${x}</td><td>${y}</td></tr>`).join('');
  }
}

// 2-on-1 result table: P1 | P2 | Boss
UI.prototype.teamResult = function (match) {
  const cols = [match.f[0], match.f[2], match.f[1]];
  const acc = (f) => f.stats.thrown ? Math.round(f.stats.landed / f.stats.thrown * 100) : 0;
  const rows = [
    ['Attacks landed', ...cols.map((f) => f.stats.landed)],
    ['Attacks thrown', ...cols.map((f) => f.stats.thrown)],
    ['Accuracy', ...cols.map((f) => acc(f) + '%')],
    ['Damage dealt', ...cols.map((f) => Math.round(f.stats.damage))],
    ['Power moves landed', ...cols.map((f) => f.stats.powerLanded)],
    ['K.O.s / ring outs', ...cols.map((f) => f.stats.kos)],
  ];
  const tag = (log) => (log.how === 'KO' ? 'K.O.' : log.how === 'Draw' ? 'Draw' : log.how);
  match.roundLog.forEach((log, i) => {
    const p = log.winner === 0 || log.winner === -1 ? tag(log) : '–';
    rows.push([`Round ${i + 1}`, p, p, log.winner === 1 || log.winner === -1 ? tag(log) : '–']);
  });
  $('result-stats').innerHTML =
    `<tr><th></th>${cols.map((f, i) => `<th>${i < 2 ? `P${i + 1} · ` : ''}${esc(f.name)}</th>`).join('')}</tr>` +
    rows.map((row) => `<tr>${row.map((x, i) => `<td>${x}</td>`).join('')}</tr>`).join('');
};

function fmt(s) {
  s = Math.max(0, Math.floor(s));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
