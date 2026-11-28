// Everything on screen for Battlefield mode (game/battle.js): the HUD, banners and
// sounds for its events, and its pause and results screens. Builds its own elements
// and styles, so it doesn't need anything in index.html or style.css.
import { Menu, esc } from './ui.js';

const CSS = `
#battle-hud { position: fixed; inset: 0; pointer-events: none; padding: var(--safe-y, 4vh) var(--safe-x, 5vw); font-weight: 800; }
#battle-hud .me { width: min(42vw, 640px); }
#battle-hud .name { font-size: clamp(16px, 2.2vw, 34px); font-style: italic; font-weight: 900; text-shadow: 0 3px 0 #000; text-transform: uppercase; }
#battle-hud .info { position: absolute; right: var(--safe-x, 5vw); top: var(--safe-y, 4vh); text-align: right; text-shadow: 0 3px 0 #000; }
#battle-hud .wave { font-size: clamp(20px, 3vw, 46px); font-style: italic; font-weight: 900; }
#battle-hud .left, #battle-hud .kos { font-size: clamp(14px, 1.7vw, 26px); margin-top: 0.3vh; }
#battle-hud .left b, #battle-hud .kos b { color: var(--gold, #ffd23f); }
#battle-hud .go { position: absolute; left: 50%; top: 24vh; transform: translateX(-50%); font-size: clamp(22px, 3.4vw, 54px);
  font-style: italic; font-weight: 900; color: var(--gold, #ffd23f); text-shadow: 0 4px 0 #000; animation: pulse 0.5s infinite alternate; }
#battle-result .stats td:first-child { text-align: left; }
#battle-result .method { font-size: clamp(16px, 2vw, 30px); font-weight: 700; opacity: 0.9; }
`;

const fmt = (s) => { s = Math.max(0, Math.floor(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export class BattleUI {
  // ui: the shared UI (banners/popups); sound, input: for effects and rumble.
  // actions: { resume, retry, quit } callbacks.
  constructor({ ui, sound, input, actions }) {
    this.ui = ui;
    this.sound = sound;
    this.input = input;
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);

    this.hud = document.createElement('div');
    this.hud.id = 'battle-hud';
    this.hud.className = 'hidden';
    this.hud.innerHTML = `
      <div class="me">
        <div class="name" id="bt-name"></div>
        <div class="bar hp"><div class="trail" id="bt-trail"></div><div class="fill" id="bt-hp"></div></div>
        <div class="bar st"><div class="fill" id="bt-st"></div></div>
        <div class="bar pw"><div class="fill" id="bt-pw"></div></div>
        <div class="pwname" id="bt-pwname"></div>
      </div>
      <div class="info">
        <div class="wave" id="bt-wave"></div>
        <div class="left" id="bt-left"></div>
        <div class="kos" id="bt-kos"></div>
      </div>
      <div class="go hidden" id="bt-go">ONWARD ▲</div>`;

    // Screens use the shared .screen class, so ui.show() switches them like the others.
    const screen = (id, inner) => {
      const d = document.createElement('div');
      d.id = id;
      d.className = 'screen hidden';
      d.innerHTML = inner;
      return d;
    };
    this.pauseEl = screen('battle-pause', `<div class="panel"><h2>PAUSED</h2><div class="menu"></div></div>`);
    this.resultEl = screen('battle-result', `<div class="panel wide"><h2 class="title"></h2><div class="method"></div>
      <table class="stats"></table><div class="menu"></div></div>`);
    const before = document.getElementById('pad-status');
    for (const el of [this.hud, this.pauseEl, this.resultEl]) document.body.insertBefore(el, before);
    this.q = (sel) => this.hud.querySelector(sel);

    this.pauseMenu = new Menu(this.pauseEl.querySelector('.menu'), [
      { label: 'Resume', action: actions.resume },
      { label: 'Restart Battle', action: actions.retry },
      { label: 'Quit to Title', action: actions.quit },
    ], { onBack: actions.resume });
    this.resultMenu = new Menu(this.resultEl.querySelector('.menu'), [
      { label: 'Fight Again', action: actions.retry },
      { label: 'Main Menu', action: actions.quit },
    ]);
    this.trail = 100;
  }

  show(screen) {
    this.hud.classList.toggle('hidden', screen !== 'battle' && screen !== 'battlePause');
    if (screen === 'battlePause') { this.pauseMenu.index = 0; this.pauseMenu.render(); }
    if (screen === 'battleResult') { this.resultMenu.index = 0; this.resultMenu.render(); }
  }

  start(battle) {
    this.trail = 100;
    this.readyShown = null;
    this.q('#bt-name').textContent = battle.hero.name;
    const color = '#' + battle.hero.powerMove.color.toString(16).padStart(6, '0');
    for (const el of [this.q('#bt-pw').parentElement, this.q('#bt-pwname')]) el.style.setProperty('--pcolor', color);
  }

  update(b) {
    const h = b.hero;
    const hp = Math.max(0, h.hp) / h.maxHp * 100;
    this.trail = Math.max(hp, this.trail - 0.4);
    this.q('#bt-hp').style.width = hp + '%';
    this.q('#bt-hp').classList.toggle('low', hp < 30);
    this.q('#bt-trail').style.width = this.trail + '%';
    this.q('#bt-st').style.width = h.stamina + '%';
    this.q('#bt-pw').style.width = h.meter + '%';
    const ready = h.powerReady;
    if (this.readyShown !== ready) {
      this.readyShown = ready;
      this.q('#bt-pw').parentElement.classList.toggle('ready', ready);
      this.q('#bt-pwname').classList.toggle('ready', ready);
      this.q('#bt-pwname').textContent = ready ? `★ ${h.powerMove.name} ready — RS / U` : h.powerMove.name;
    }
    this.q('#bt-wave').textContent = `WAVE ${b.wave + 1} / ${b.totalWaves}`;
    this.q('#bt-left').innerHTML = `Enemies left: <b>${b.standingEnemies.length}</b>`;
    this.q('#bt-kos').innerHTML = `K.O.s: <b>${b.kos}</b> · ${fmt(b.time)}`;
    this.q('#bt-go').classList.toggle('hidden', b.phase !== 'march');
  }

  // Banners, sounds and rumble for battle events.
  onEvent(e, b) {
    const { ui, sound, input } = this;
    const mine = (f) => f === b.hero;
    switch (e.type) {
      case 'waveStart':
        ui.flash(e.final ? 'FINAL WAVE' : `WAVE ${e.wave}`, e.captain ? `${e.count} enemies · the Captain is here!` : `${e.count} enemies`, 1500);
        sound.bell(1);
        break;
      case 'fight':
        ui.flash('FIGHT!', '', 700, 'fight');
        sound.cheer(0.5);
        break;
      case 'powerStart':
        ui.flashPower(e.move.name, e.move.color, e.attacker.name);
        sound.powerUp();
        if (mine(e.attacker)) input.rumble(0.3, 0.6, 250);
        break;
      case 'powerReady':
        if (mine(e.fighter)) { ui.popup('POWER READY!', 0, 'counter'); sound.powerReady(); input.rumble(0.15, 0.5, 120); }
        break;
      case 'hit':
        // Steel on flesh: a sharp swish plus a thud.
        sound.noiseBurst({ freq: 2400, q: 1.2, dur: 0.07, gain: 0.35 });
        if (e.power) sound.powerHit(e.hitIndex >= e.hits - 1); else sound.punch(Math.min(1.3, e.damage / 12));
        if (mine(e.defender)) input.rumble(0.5, 0.8, 160);
        else if (mine(e.attacker)) input.rumble(0.1, 0.35, 60);
        if (e.counter && mine(e.attacker)) ui.popup('COUNTER!', 0, 'counter');
        break;
      case 'block':
        // Blade on blade: a bright ring.
        sound.noiseBurst({ freq: 3600, q: 9, dur: 0.1, gain: 0.3 });
        sound.tone({ freq: 1900, endFreq: 1750, dur: 0.3, gain: 0.12, type: 'triangle' });
        if (e.guardBreak) ui.popup('GUARD BREAK!', mine(e.attacker) ? 0 : 1, 'counter');
        if (mine(e.defender)) input.rumble(0.05, 0.3, 50);
        break;
      case 'whiff': if (mine(e.attacker)) sound.whoosh(); break;
      case 'slipped': sound.whoosh(); if (mine(e.defender)) ui.popup('DODGE!', 0); break;
      case 'enemyDown':
        sound.cheer(e.kind === 'captain' ? 2 : 0.5);
        if (e.kind === 'captain') ui.flash('CAPTAIN DEFEATED!', '', 1800, 'ko');
        break;
      case 'waveClear':
        if (!e.last) { ui.flash('WAVE CLEARED!', 'The barricade is down. Move on!', 2200, 'fight'); sound.bell(2); }
        else { ui.flash('VICTORY!', 'The fortress is yours', 2600, 'fight'); sound.bell(3); sound.cheer(2); }
        break;
      case 'heroDown':
        ui.flash('DEFEATED', '', 2600, 'ko');
        sound.bell(3);
        input.rumble(1, 1, 600);
        break;
      default:
        break;
    }
  }

  showResult(b) {
    const r = b.result;
    const title = this.resultEl.querySelector('.title');
    title.textContent = r.won ? 'VICTORY!' : 'DEFEATED';
    title.className = 'title ' + (r.won ? 'win' : 'lose');
    this.resultEl.querySelector('.method').textContent = r.won
      ? `All ${r.waves} waves beaten in ${fmt(r.time)}`
      : `Fell in wave ${r.wave} of ${r.waves}`;
    const s = r.stats;
    const acc = s.thrown ? Math.round(s.landed / s.thrown * 100) : 0;
    const rows = [
      ['Enemies defeated', r.kos],
      ['Waves cleared', r.won ? r.waves : r.wave - 1],
      ['Time', fmt(r.time)],
      ['Accuracy', acc + '%'],
      ['Damage dealt', Math.round(s.damage)],
      ['Damage taken', Math.round(r.damageTaken)],
      ['Power moves landed', s.powerLanded],
    ];
    this.resultEl.querySelector('.stats').innerHTML =
      `<tr><th></th><th>${esc(b.hero.name)}</th></tr>` + rows.map(([k, x]) => `<tr><td>${k}</td><td>${x}</td></tr>`).join('');
  }
}
