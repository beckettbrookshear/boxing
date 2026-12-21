// HTML overlay: HUD, banners, and controller-navigable menus.
// Sized for a TV across the room (big text, title-safe margins).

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
      // In a long scrolling list, keep the chosen item on screen
      if (i === this.index && d.scrollIntoView) d.scrollIntoView({ block: 'nearest' });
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

  // labels: what to call the two sides (left = team 0, right = team 1). Each side
  // shows its first fighter in full; in team fights, teammates get small bars below.
  setNames(match, labels) {
    this.leaders = [match.members(0)[0], match.members(1)[0]];
    $('p1name').textContent = labels[0];
    $('p2name').textContent = labels[1];
    this.leaders.forEach((f, i) => {
      for (const el of [$(`p${i + 1}pw`).parentElement, $(`p${i + 1}pwname`)]) el.style.setProperty('--pcolor', hex(f.powerMove.color));
      const all = match.members(i);
      $(`p${i + 1}extra`).innerHTML = all.map((m) => `<div class="mate"><span>${esc(m.name)}</span><div class="bar hp mini"><div class="fill"></div></div></div>`).join('');
      $(`p${i + 1}extra`).classList.toggle('hidden', all.length < 2);
    });
    this.readyShown = [null, null, null];
  }

  updateHud(match) {
    this.leaders.forEach((f, i) => {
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
      // Everyone on the side, small: health, or DOWN once knocked out this round
      const fills = $(`p${n}extra`).querySelectorAll('.mate');
      match.members(i).forEach((m, k) => {
        const row = fills[k];
        if (!row) return;
        const mh = Math.max(0, m.hp) / m.maxHp * 100;
        row.querySelector('.fill').style.width = mh + '%';
        row.classList.toggle('out', m.isDown);
      });
      const ready = f.powerReady;
      if (this.readyShown[i] !== ready) {
        this.readyShown[i] = ready;
        $(`p${n}pw`).parentElement.classList.toggle('ready', ready);
        $(`p${n}pwname`).classList.toggle('ready', ready);
        const c = match.c[match.indexOf(f)];
        const how = c.isHuman && c.powerHint ? ` — ${c.powerHint}` : '';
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

  // labels: the two sides' names. mode: '1vCPU', '1v1' or '2vCPU'. Stats add up
  // each side's fighters.
  showResult(match, labels, mode) {
    const r = match.result;
    let title, cls;
    if (!r.winner) { title = 'DRAW'; cls = ''; }
    else if (mode === '1v1') { title = `PLAYER ${r.team + 1} WINS!`; cls = 'win'; }
    else if (mode === '2vCPU') { title = r.team === 0 ? 'PLAYERS WIN!' : match.handicap ? 'THE BOSS WINS' : 'THE CPUs WIN'; cls = r.team === 0 ? 'win' : 'lose'; }
    else { title = r.team === 0 ? 'YOU WIN!' : 'YOU LOSE'; cls = r.team === 0 ? 'win' : 'lose'; }
    $('result-title').textContent = title;
    $('result-title').className = cls;
    const how = r.method === 'KO' ? `Rounds ${r.detail} · K.O. in round ${r.round}, ${fmt(r.time)}`
      : r.method === 'Ring Out' ? `Rounds ${r.detail} · ring out in round ${r.round}, ${fmt(r.time)}`
      : r.method === 'Time' ? `Rounds ${r.detail} · won on time in round ${r.round}`
      : `Rounds ${r.detail}`;
    $('result-method').textContent = how;
    if (team) return this.teamResult(match);

    const sum = (team, k) => match.members(team).reduce((t, f) => t + f.stats[k], 0);
    const acc = (team) => { const t = sum(team, 'thrown'); return t ? Math.round(sum(team, 'landed') / t * 100) : 0; };
    const row = (k) => [sum(0, k), sum(1, k)];
    const rows = [
      ['Rounds won', match.wins[0], match.wins[1]],
      ['Attacks landed', ...row('landed')],
      ['Attacks thrown', ...row('thrown')],
      ['Accuracy', acc(0) + '%', acc(1) + '%'],
      ['Damage dealt', ...row('damage').map(Math.round)],
      ['Power moves landed', ...row('powerLanded')],
      ['K.O.s', ...row('kos')],
    ];
    const mark = (log, side) => (log.winner === side || log.winner === -1 ? (log.how === 'KO' ? 'K.O.' : log.how) + (log.perfect && log.winner === side ? ' ★' : '') : '–');
    match.roundLog.forEach((log, i) => rows.push([`Round ${i + 1}`, mark(log, 0), mark(log, 1)]));
    $('result-stats').innerHTML =
      `<tr><th></th><th>${esc(labels[0])}</th><th>${esc(labels[1])}</th></tr>` +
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
