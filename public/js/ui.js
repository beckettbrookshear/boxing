// HTML overlay: HUD, banners, and controller-navigable menus.
// Sized for a TV across the room (big text, title-safe margins).

const $ = (id) => document.getElementById(id);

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
    this.trail = [100, 100];
  }

  show(id) {
    for (const s of document.querySelectorAll('.screen')) s.classList.toggle('hidden', s.id !== id);
  }

  showHud(on) { this.hud.classList.toggle('hidden', !on); }

  setNames(a, b) {
    $('p1name').textContent = a.name;
    $('p2name').textContent = b.name;
  }

  updateHud(match) {
    const [a, b] = match.f;
    [a, b].forEach((f, i) => {
      const hp = Math.max(0, f.hp) / f.maxHp * 100;
      this.trail[i] = Math.max(hp, this.trail[i] - 0.4);
      const n = i + 1;
      $(`p${n}hp`).style.width = hp + '%';
      $(`p${n}trail`).style.width = this.trail[i] + '%';
      $(`p${n}st`).style.width = f.stamina + '%';
      $(`p${n}kd`).textContent = '●'.repeat(f.roundKnockdowns);
      $(`p${n}hp`).classList.toggle('low', hp < 30);
    });
    const t = Math.ceil(match.clock);
    $('timer').textContent = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
    $('timer').classList.toggle('urgent', match.clock <= 10 && match.phase === 'fight');
    $('round').textContent = `ROUND ${match.round}/${match.rounds}`;
    const mash = match.phase === 'knockdown' && match.downed === a && match.c[0].isHuman;
    $('getup').classList.toggle('hidden', !mash);
    if (mash) $('getupbar').style.width = Math.min(100, match.getUpProgress * 100) + '%';
  }

  resetTrail() { this.trail = [100, 100]; }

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

  popup(text, side = 0, cls = '') {
    const d = document.createElement('div');
    d.className = `popup side${side} ${cls}`;
    d.textContent = text;
    this.popups.appendChild(d);
    setTimeout(() => d.remove(), 900);
  }

  setPad(name, blocked = false) {
    const el = $('pad-status');
    el.textContent = name ? '🎮 Controller connected'
      : blocked ? '⌨ Keyboard only — this view blocks controllers; open http://localhost:8080 in Chrome/Edge to use one'
      : '⌨ Keyboard — connect an Xbox controller and press any button';
    el.classList.toggle('connected', !!name);
  }

  showResult(match, playerIndex = 0) {
    const r = match.result;
    const me = match.f[playerIndex], them = match.f[1 - playerIndex];
    let title;
    if (!r.winner) title = 'DRAW';
    else title = r.winner === me ? 'YOU WIN!' : 'YOU LOSE';
    $('result-title').textContent = title;
    $('result-title').className = !r.winner ? '' : r.winner === me ? 'win' : 'lose';
    let how = '';
    if (r.method === 'KO' || r.method === 'TKO') how = `${r.method} — Round ${r.round}, ${fmt(r.time)}`;
    else if (r.method === 'Decision') how = `Unanimous decision (${r.detail})`;
    else how = `Scorecards even (${r.detail})`;
    $('result-method').textContent = how;

    const acc = (f) => f.stats.thrown ? Math.round(f.stats.landed / f.stats.thrown * 100) : 0;
    const rows = [
      ['Punches landed', me.stats.landed, them.stats.landed],
      ['Punches thrown', me.stats.thrown, them.stats.thrown],
      ['Accuracy', acc(me) + '%', acc(them) + '%'],
      ['Damage dealt', Math.round(me.stats.damage), Math.round(them.stats.damage)],
      ['Knockdowns', me.stats.knockdowns, them.stats.knockdowns],
    ];
    match.scores.forEach((s, i) => rows.push([`Round ${i + 1} score`, s.a, s.b]));
    $('result-stats').innerHTML =
      `<tr><th></th><th>${me.name}</th><th>${them.name}</th></tr>` +
      rows.map(([k, x, y]) => `<tr><td>${k}</td><td>${x}</td><td>${y}</td></tr>`).join('');
  }
}

function fmt(s) {
  s = Math.max(0, Math.floor(s));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
