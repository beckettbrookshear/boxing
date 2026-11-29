// Everything on screen for the Airplanes game (game/air.js): a HUD for each human
// pilot (health, boost, missile, crosshair, missile lock, an arrow to the nearest
// enemy, warnings), the score and clock, banners and sounds for its events, and
// its pause and results screens. Builds its own elements and styles.
import { Menu, esc } from './ui.js';
import { TEAM_COLORS, forwardOf } from './game/air.js';

const CSS = `
#air-hud { position: fixed; inset: 0; pointer-events: none; font-weight: 800; }
#air-hud .score { position: absolute; left: 50%; top: var(--safe-y, 4vh); transform: translateX(-50%); text-align: center; text-shadow: 0 3px 0 #000; }
#air-hud .score .nums { font-size: clamp(26px, 4vw, 64px); font-style: italic; font-weight: 900; }
#air-hud .score .nums b { padding: 0 0.3em; }
#air-hud .score .goal, #air-hud .score .clock { font-size: clamp(13px, 1.5vw, 22px); }
#air-hud .score .clock.urgent { color: #ff5050; }
#air-hud .pilot { position: absolute; top: 0; bottom: 0; }
#air-hud .pilot + .pilot { border-left: 3px solid #0008; }
#air-hud .card { position: absolute; left: 4%; bottom: 5vh; width: min(34vw, 420px); text-shadow: 0 2px 0 #000; }
#air-hud .pilot.half .card { width: 70%; }
#air-hud .card .who { font-size: clamp(14px, 1.8vw, 26px); font-style: italic; font-weight: 900; }
#air-hud .card .bar { margin-top: 0.5vh; }
#air-hud .card .bar.boost .fill { background: linear-gradient(#a8f0ff, #20a0e0); }
#air-hud .card .bar.boost { height: clamp(6px, 1vh, 12px); border-width: 2px; }
#air-hud .card .msl { font-size: clamp(12px, 1.4vw, 20px); margin-top: 0.6vh; }
#air-hud .card .msl.ready { color: var(--gold, #ffd23f); }
#air-hud .card .kd { font-size: clamp(12px, 1.4vw, 20px); color: #fff; opacity: 0.85; }
#air-hud .card .fly { font-size: clamp(12px, 1.4vw, 20px); color: #fff; opacity: 0.9; }
#air-hud .card .state { font-size: clamp(13px, 1.6vw, 24px); color: var(--gold, #ffd23f); font-style: italic; }
#air-hud .cross { position: absolute; width: 34px; height: 34px; margin: -17px 0 0 -17px; border: 3px solid #fffc; border-radius: 50%; box-shadow: 0 0 4px #000; }
#air-hud .cross::after { content: ''; position: absolute; left: 50%; top: 50%; width: 4px; height: 4px; margin: -2px 0 0 -2px; background: #fff; }
#air-hud .lock { position: absolute; width: 54px; height: 54px; margin: -27px 0 0 -27px; border: 3px solid #ff3b2f; box-shadow: 0 0 8px #ff3b2f; }
#air-hud .lock.ready { animation: pulse 0.25s infinite alternate; }
#air-hud .arrow { position: absolute; width: 0; height: 0; margin: -14px 0 0 -14px; border: 14px solid transparent; border-left: 26px solid #ff3b2f; filter: drop-shadow(0 0 3px #000); }
#air-hud .warn { position: absolute; left: 50%; top: 30%; transform: translateX(-50%); font-size: clamp(20px, 3vw, 44px); font-style: italic; font-weight: 900;
  color: #ff5050; text-shadow: 0 3px 0 #000; animation: pulse 0.3s infinite alternate; white-space: nowrap; }
#air-hud .down { position: absolute; left: 50%; top: 45%; transform: translateX(-50%); font-size: clamp(18px, 2.6vw, 38px); font-weight: 900; text-shadow: 0 3px 0 #000; white-space: nowrap; }
#air-result .stats td:first-child { text-align: left; }
#air-result .method { font-size: clamp(16px, 2vw, 30px); font-weight: 700; opacity: 0.9; }
`;

const hex = (n) => '#' + n.toString(16).padStart(6, '0');
const fmt = (s) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export class AirUI {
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
    this.hud.id = 'air-hud';
    this.hud.className = 'hidden';
    const screen = (id, inner) => {
      const d = document.createElement('div');
      d.id = id;
      d.className = 'screen hidden';
      d.innerHTML = inner;
      return d;
    };
    this.pauseEl = screen('air-pause', `<div class="panel"><h2>PAUSED</h2><div class="menu"></div></div>`);
    this.resultEl = screen('air-result', `<div class="panel wide"><h2 class="title"></h2><div class="method"></div>
      <table class="stats"></table><div class="menu"></div></div>`);
    const before = document.getElementById('pad-status');
    for (const el of [this.hud, this.pauseEl, this.resultEl]) document.body.insertBefore(el, before);

    this.pauseMenu = new Menu(this.pauseEl.querySelector('.menu'), [
      { label: 'Resume', action: actions.resume },
      { label: 'Restart', action: actions.retry },
      { label: 'Quit to Menu', action: actions.quit },
    ], { onBack: actions.resume });
    this.resultMenu = new Menu(this.resultEl.querySelector('.menu'), [
      { label: 'Fly Again', action: actions.retry },
      { label: 'Menu', action: actions.quit },
    ]);
  }

  show(screen) {
    this.hud.classList.toggle('hidden', screen !== 'air' && screen !== 'airPause');
    if (screen === 'airPause') { this.pauseMenu.index = 0; this.pauseMenu.render(); }
    if (screen === 'airResult') { this.resultMenu.index = 0; this.resultMenu.render(); }
  }

  // teamNames: what to call each side, e.g. ['YOU', 'CPU'] or ['P1', 'P2'].
  start(game, scene, teamNames) {
    this.game = game;
    this.scene = scene;
    this.teamNames = teamNames;
    const views = scene.views;
    this.hud.innerHTML = `
      <div class="score"><div class="nums"></div><div class="goal"></div><div class="clock"></div></div>
      ${views.map((_, i) => `<div class="pilot${views.length > 1 ? ' half' : ''}" data-i="${i}">
        <div class="cross"></div><div class="lock hidden"></div><div class="arrow hidden"></div>
        <div class="warn hidden"></div><div class="down hidden"></div>
        <div class="card"><div class="who"></div>
          <div class="bar hp"><div class="fill"></div></div>
          <div class="bar boost"><div class="fill"></div></div>
          <div class="msl"></div><div class="fly"></div><div class="state hidden"></div><div class="kd"></div></div>
      </div>`).join('')}`;
    this.q = (sel) => this.hud.querySelector(sel);
    this.pilots = [...this.hud.querySelectorAll('.pilot')];
    this.q('.goal').textContent = `First to ${game.killsToWin}`;
  }

  update() {
    const g = this.game, sc = this.scene;
    const [a, b] = g.score;
    this.q('.nums').innerHTML = `<b style="color:${hex(TEAM_COLORS[0])}">${esc(this.teamNames[0])} ${a}</b> – <b style="color:${hex(TEAM_COLORS[1])}">${b} ${esc(this.teamNames[1])}</b>`;
    const clock = this.q('.clock');
    clock.textContent = fmt(g.clock);
    clock.classList.toggle('urgent', !!g.timeLimit && g.clock <= 10 && g.phase === 'fight');

    sc.views.forEach((view, i) => {
      const el = this.pilots[i], p = view.plane, r = view.rect;
      el.style.left = r.x + 'px';
      el.style.width = r.w + 'px';
      const $ = (s) => el.querySelector(s);
      $('.who').textContent = p.name;
      $('.who').style.color = hex(p.color);
      const hp = $('.bar.hp .fill');
      const hpPct = Math.max(0, p.hp) / (p.maxHp || 100) * 100;
      hp.style.width = hpPct + '%';
      hp.classList.toggle('low', hpPct < 30);
      $('.bar.boost .fill').style.width = p.boost * 100 + '%';
      const msl = $('.msl');
      const ready = p.missileCD <= 0;
      msl.textContent = ready ? '🚀 Missile ready (B / K)' : `🚀 Reloading ${p.missileCD.toFixed(1)}s`;
      msl.classList.toggle('ready', ready);
      $('.kd').textContent = `Shot down: ${p.kills} · Lost: ${p.deaths}`;
      // Height and speed (for landing), and what the engines / wheels are doing
      $('.fly').textContent = `Height ${Math.max(0, Math.round(p.agl ?? p.pos.y))} m · Speed ${Math.round(p.speed * 3.6)} km/h · ${p.spool > 0.05 ? '🔥' : '💤'} Engines: Y / I`;
      const st = $('.state');
      st.classList.toggle('hidden', !p.alive || !p.status);
      if (p.status) st.textContent = p.status === 'ENGINE OFF' ? 'ENGINE OFF · gliding (Y / I to restart)' : p.status === 'TAKING OFF' ? 'TAKING OFF · keep pulling up' : p.status === 'LANDING BURN' ? 'LANDING BURN · stick up to slow down' : p.status === 'LANDED' ? (p.craft.hover || p.upright > 0.5 ? 'LANDED · stick up to lift off' : 'LANDED · pull back to take off') : p.status;

      const down = $('.down');
      down.classList.toggle('hidden', p.alive);
      if (!p.alive) down.textContent = `SHOT DOWN · back in ${Math.max(0, 3.5 - p.deadT).toFixed(1)}`;
      const warn = $('.warn');
      warn.classList.toggle('hidden', !p.alive || !p.warn);
      if (p.warn) warn.textContent = p.warn;

      // Crosshair: where your guns point, a long way ahead of the nose.
      const cross = $('.cross');
      const f = forwardOf(p.yaw, p.pitch);
      const aim = sc.project(view, { x: p.pos.x + f.x * 120, y: p.pos.y + f.y * 120, z: p.pos.z + f.z * 120 });
      cross.classList.toggle('hidden', !p.alive || aim.behind);
      cross.style.left = aim.x - r.x + 'px';
      cross.style.top = aim.y + 'px';

      // Missile lock box on the enemy a missile would chase
      const lock = $('.lock');
      const t = p.alive ? g.findTarget(p, 0.55, 260) : null;
      const lp = t && sc.project(view, t.pos);
      lock.classList.toggle('hidden', !lp || lp.behind);
      if (lp) { lock.style.left = lp.x - r.x + 'px'; lock.style.top = lp.y + 'px'; lock.classList.toggle('ready', ready); }

      // Arrow toward the nearest enemy when it's off screen
      const arrow = $('.arrow');
      let near = null, nd = Infinity;
      for (const q of g.enemiesOf(p)) {
        if (!q.alive) continue;
        const d = Math.hypot(q.pos.x - p.pos.x, q.pos.y - p.pos.y, q.pos.z - p.pos.z);
        if (d < nd) { nd = d; near = q; }
      }
      const np = near && p.alive ? sc.project(view, near.pos) : null;
      const off = np && (np.behind || Math.abs(np.nx) > 0.95 || Math.abs(np.ny) > 0.95);
      arrow.classList.toggle('hidden', !off);
      if (off) {
        let dx = np.nx, dy = -np.ny;
        if (np.behind) { dx = -dx; dy = -dy; }
        const ang = Math.atan2(dy, dx);
        const cx = r.w / 2, cy = r.h / 2;
        const rad = Math.min(cx, cy) * 0.8;
        arrow.style.left = cx + Math.cos(ang) * rad + 'px';
        arrow.style.top = cy + Math.sin(ang) * rad + 'px';
        arrow.style.transform = `rotate(${ang}rad)`;
      }
    });
  }

  // Banners, sounds and rumble for game events.
  onEvent(e, g) {
    const { ui, sound, input } = this;
    const humans = g.humans;
    const slotOf = (p) => (humans.length > 1 ? humans.indexOf(p) : null);
    const mine = (p) => p && !p.cpu;
    const feel = (p, strong, weak, ms) => { if (mine(p)) input.rumble(strong, weak, ms, slotOf(p)); };
    switch (e.type) {
      case 'count': ui.flash(String(e.n), '', 800, 'count'); sound.tick(); break;
      case 'go': ui.flash('GO!', '', 900, 'fight'); sound.bell(1); break;
      case 'shot':
        if (mine(e.plane)) sound.noiseBurst({ freq: 900, q: 0.8, dur: 0.04, gain: 0.12 });
        else sound.noiseBurst({ freq: 700, q: 0.8, dur: 0.03, gain: 0.04 });
        break;
      case 'missile':
        sound.noiseBurst({ freq: 400, q: 0.5, dur: 0.5, gain: 0.25 });
        if (mine(e.plane)) ui.popup(e.target ? 'MISSILE LOCKED!' : 'MISSILE!', humans.indexOf(e.plane) === 1 ? 1 : 0, 'counter');
        if (e.target && mine(e.target)) ui.popup('⚠ MISSILE! ROLL (LB/RB)', humans.indexOf(e.target) === 1 ? 1 : 0, 'counter');
        break;
      case 'evaded': if (mine(e.plane)) ui.popup('EVADED!', humans.indexOf(e.plane) === 1 ? 1 : 0); break;
      case 'roll': if (mine(e.plane)) sound.whoosh(); break;
      case 'engine':
        if (!mine(e.plane)) break;
        ui.popup(e.on ? 'ENGINES ON' : 'ENGINES OFF', humans.indexOf(e.plane) === 1 ? 1 : 0);
        sound.tone({ freq: e.on ? 80 : 220, endFreq: e.on ? 220 : 60, dur: e.on ? 1.2 : 0.6, gain: 0.12, type: 'sawtooth' });
        break;
      case 'landed':
        if (mine(e.plane)) {
          ui.popup(e.water ? 'SPLASHDOWN!' : 'LANDED!', humans.indexOf(e.plane) === 1 ? 1 : 0);
          sound.noiseBurst(e.water ? { freq: 900, q: 0.4, dur: 0.6, gain: 0.3, type: 'bandpass' } : { freq: 200, q: 0.5, dur: 0.3, gain: 0.3, type: 'lowpass' });
          feel(e.plane, 0.4, 0.3, e.water ? 300 : 150);
        }
        break;
      case 'flip': if (mine(e.plane)) ui.popup('TAIL DOWN · LANDING', humans.indexOf(e.plane) === 1 ? 1 : 0); break;
      case 'takeoff': if (mine(e.plane) && !e.plane.landed) ui.popup('TAKE OFF!', humans.indexOf(e.plane) === 1 ? 1 : 0); break;
      case 'repaired': if (mine(e.plane)) { ui.popup('REPAIRED!', humans.indexOf(e.plane) === 1 ? 1 : 0); sound.powerReady(); } break;
      case 'hit':
        if (mine(e.plane)) { sound.punch(0.4); feel(e.plane, e.how === 'missile' ? 1 : 0.25, 0.6, e.how === 'missile' ? 350 : 60); }
        else if (mine(e.by)) sound.tone({ freq: 1400, endFreq: 1200, dur: 0.05, gain: 0.08, type: 'square' });
        break;
      case 'explode':
      case 'boom':
        sound.noiseBurst({ freq: 120, q: 0.4, dur: e.type === 'explode' ? 1.1 : 0.5, gain: e.type === 'explode' ? 0.9 : 0.4, type: 'lowpass' });
        break;
      case 'down':
        if (mine(e.plane)) { ui.popup(e.how === 'splash' ? 'SPLASH!' : e.how === 'crash' ? 'CRASHED!' : 'SHOT DOWN!', humans.indexOf(e.plane) === 1 ? 1 : 0, 'counter'); feel(e.plane, 1, 1, 500); }
        if (mine(e.by)) { ui.popup(`${e.plane.name.toUpperCase()} DOWN!`, humans.indexOf(e.by) === 1 ? 1 : 0, 'counter'); sound.cheer(0.8); feel(e.by, 0.3, 0.6, 150); }
        break;
      case 'tenSeconds': ui.popup('10 SECONDS', 2); break;
      case 'over': {
        const r = e.result;
        ui.flash(r.team < 0 ? 'DRAW!' : `${this.teamNames[r.team].toUpperCase()} WIN${this.teamNames[r.team].endsWith('S') || this.teamNames[r.team] === 'YOU' ? '' : 'S'}!`,
          `${r.score[0]} – ${r.score[1]}`, 2600, r.team < 0 ? '' : 'fight');
        sound.bell(3);
        sound.cheer(2);
        break;
      }
      default:
        break;
    }
  }

  showResult(g) {
    const r = g.result;
    const title = this.resultEl.querySelector('.title');
    const name = r.team >= 0 ? this.teamNames[r.team] : '';
    title.textContent = r.team < 0 ? 'DRAW' : name === 'YOU' ? 'YOU WIN!' : name === 'CPU' ? 'YOU LOSE' : `${name.toUpperCase()} WIN!`;
    title.className = 'title ' + (r.team < 0 ? '' : name === 'CPU' ? 'lose' : 'win');
    this.resultEl.querySelector('.method').textContent =
      `${r.score[0]} – ${r.score[1]} · ${r.why === 'kills' ? `first to ${g.killsToWin}` : 'time ran out'} · ${fmt(r.time)}`;
    const rows = g.planes.map((p) => {
      const acc = p.shots ? Math.round(p.hits / p.shots * 100) : 0;
      return `<tr><td><span style="color:${hex(p.color)}">■</span> ${esc(p.name)}</td><td>${p.kills}</td><td>${p.deaths}</td><td>${acc}%</td></tr>`;
    });
    this.resultEl.querySelector('.stats').innerHTML = '<tr><th>Pilot</th><th>Shot down</th><th>Lost</th><th>Accuracy</th></tr>' + rows.join('');
  }
}
