import { Input } from './input.js';
import { Sound } from './audio.js';
import { UI, Menu } from './ui.js';
import { Fighter } from './game/fighter.js';
import { Match } from './game/match.js';
import { HumanController, AIController } from './game/controllers.js';
import { BlockyRenderer } from './render/blocky.js';
import { SmoothRenderer } from './render/smooth.js';
import { HDRenderer } from './render/hd.js';

// ------------------------------------------------------------------ roster
const PLAYER = {
  name: 'YOU', colors: { skin: 0xe0ac69, trunks: 0xc81e1e, gloves: 0xd42020, shoes: 0xffffff, hair: 0x2a1a0a, mouthguard: 0x3366ff },
};
const OPPONENTS = [
  { name: 'Brick Malone', nickname: 'The Wall', colors: { skin: 0x8d5524, trunks: 0x1e3cc8, gloves: 0x1e40d4, shoes: 0x111111, hair: 0x111111 }, chin: 1.25, power: 0.95, speed: 0.92 },
  { name: 'Cubic Carl', nickname: 'Square Jaw', colors: { skin: 0xffdbac, trunks: 0x1a9a4a, gloves: 0x22aa55, shoes: 0x222222, hair: 0xd8b040 }, chin: 1, power: 1, speed: 1.05 },
  { name: 'Voxel Vega', nickname: 'The Pixel Puncher', colors: { skin: 0xc68642, trunks: 0x7a22aa, gloves: 0xeeeeee, shoes: 0x7a22aa, hair: 0x331100 }, chin: 0.9, power: 1.15, speed: 1.1 },
];

const SETTINGS_KEY = 'blockbrawl.settings';
const settings = Object.assign({ difficulty: 'normal', rounds: 3, roundTime: 90, opponent: 0 }, JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'));
const saveSettings = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
const cycle = (arr, cur, d) => arr[(arr.indexOf(cur) + d + arr.length) % arr.length];

// ------------------------------------------------------------------ systems
const input = new Input();
const sound = new Sound();
const ui = new UI();

// Graphics tiers, most detailed first. Add new tiers here.
const RENDERERS = { hd: HDRenderer, smooth: SmoothRenderer, blocky: BlockyRenderer };
const GRAPHICS = Object.keys(RENDERERS);
// Move everyone onto the newest tier once when it ships; they can switch back.
if (!RENDERERS[settings.graphics] || (settings.graphicsRev || 0) < 2) {
  settings.graphics = 'hd';
  settings.graphicsRev = 2;
}

let renderer;
function createRenderer() {
  // Each tier gets a fresh canvas, so WebGL state never leaks between them.
  const old = document.getElementById('game');
  const canvas = document.createElement('canvas');
  canvas.id = 'game';
  old.replaceWith(canvas);
  if (renderer) { renderer.dispose(); renderer = null; }
  try {
    renderer = new RENDERERS[settings.graphics](canvas);
  } catch (err) {
    // Weaker devices: fall back to the next simpler tier instead of failing.
    const next = GRAPHICS[GRAPHICS.indexOf(settings.graphics) + 1];
    if (next) {
      console.warn(`${settings.graphics} graphics failed; using ${next}`, err);
      settings.graphics = next;
      return createRenderer();
    }
    document.getElementById('fatal').classList.remove('hidden');
    throw err;
  }
  if (app.match) renderer.setFighters(...app.match.f);
}

function setGraphics(dir) {
  settings.graphics = cycle(GRAPHICS, settings.graphics, dir);
  saveSettings();
  createRenderer();
}
const human = new HumanController(input);

const app = { screen: 'title', match: null, camMode: 'fight', resultT: 0 };
createRenderer();

function makeMatch(demo) {
  const oppDef = demo ? OPPONENTS[Math.floor(Math.random() * OPPONENTS.length)] : OPPONENTS[settings.opponent];
  const a = new Fighter(demo ? OPPONENTS[(OPPONENTS.indexOf(oppDef) + 1) % OPPONENTS.length] : PLAYER);
  const b = new Fighter(oppDef);
  const m = new Match({
    fighters: [a, b],
    controllers: [demo ? new AIController('normal') : human, new AIController(demo ? 'normal' : settings.difficulty)],
    rounds: demo ? 3 : settings.rounds,
    roundTime: demo ? 45 : settings.roundTime,
    demo,
  });
  renderer.setFighters(a, b);
  m.on((e) => renderer.effect(e));
  if (!demo) {
    m.on(onMatchEvent);
    ui.setNames(a, b);
  }
  m.start();
  return m;
}

function onMatchEvent(e, m) {
  const isMe = (f) => f === m.f[0];
  switch (e.type) {
    case 'roundIntro':
      ui.resetTrail();
      ui.flash(e.final ? 'FINAL ROUND' : `ROUND ${e.round}`, '', 1700);
      break;
    case 'fight':
      ui.flash('FIGHT!', '', 800, 'fight');
      sound.bell(1);
      sound.cheer(0.6);
      break;
    case 'hit': {
      const strength = e.damage / 10;
      sound.punch(Math.min(1.5, strength));
      if (e.counter) { ui.popup('COUNTER!', isMe(e.attacker) ? 0 : 1, 'counter'); sound.cheer(0.5); }
      if (isMe(e.defender)) input.rumble(0.4 + strength * 0.4, 0.6, 140 + strength * 60);
      else input.rumble(0.1, 0.3 + strength * 0.2, 60);
      break;
    }
    case 'block':
      sound.block();
      if (e.guardBreak) ui.popup('GUARD BREAK!', isMe(e.attacker) ? 0 : 1, 'counter');
      if (isMe(e.defender)) input.rumble(0.05, 0.25, 50);
      break;
    case 'whiff': sound.whoosh(); break;
    case 'slipped':
      sound.whoosh();
      ui.popup('SLIP!', isMe(e.defender) ? 0 : 1);
      break;
    case 'knockdown':
      ui.flash('DOWN!', '', 1200, 'ko');
      sound.cheer(1.5);
      input.rumble(1, 1, 400);
      break;
    case 'count':
      ui.flash(String(e.count), e.count >= 8 ? 'GET UP!' : '', 800, 'count');
      sound.tick();
      break;
    case 'getup':
      ui.flash(`${e.defender.name} is up!`, '', 1200);
      sound.cheer(0.8);
      break;
    case 'resume': ui.flash('FIGHT!', '', 700, 'fight'); break;
    case 'tenSeconds': ui.popup('10 SECONDS', 2); break;
    case 'ko':
      ui.flash(e.method === 'TKO' ? 'T.K.O.!' : 'K.O.!', `${e.winner.name} wins`, 3400, 'ko');
      sound.bell(3);
      sound.cheer(2);
      input.rumble(1, 1, 700);
      break;
    case 'roundEnd':
      sound.bell(2);
      ui.flash(`END OF ROUND ${e.round}`, `Judges: ${e.score.a} – ${e.score.b}`, 3000);
      break;
    case 'rest':
      ui.flash('CORNER BREAK', `Round ${e.next} up next`, 2800);
      break;
    case 'over':
      if (e.result.method === 'Decision' || e.result.method === 'Draw') {
        const w = e.result.winner;
        ui.flash(w ? `${w.name.toUpperCase()} WINS` : 'DRAW', e.result.method === 'Draw' ? 'Scorecards even' : `By decision ${e.result.detail}`, 2800);
      }
      app.resultT = 3;
      break;
  }
}

// ------------------------------------------------------------------ menus
const DIFFS = ['easy', 'normal', 'hard'];
const ROUNDS = [1, 3, 5];
const TIMES = [60, 90, 120, 180];

const titleMenu = new Menu(document.getElementById('title-menu'), [
  { label: 'Start Fight', action: startFight },
  { label: () => `Opponent: ${OPPONENTS[settings.opponent].name}`,
    left: () => { settings.opponent = (settings.opponent + OPPONENTS.length - 1) % OPPONENTS.length; saveSettings(); },
    right: () => { settings.opponent = (settings.opponent + 1) % OPPONENTS.length; saveSettings(); } },
  { label: () => `Difficulty: ${settings.difficulty.toUpperCase()}`,
    left: () => { settings.difficulty = cycle(DIFFS, settings.difficulty, -1); saveSettings(); },
    right: () => { settings.difficulty = cycle(DIFFS, settings.difficulty, 1); saveSettings(); } },
  { label: () => `Rounds: ${settings.rounds}`,
    left: () => { settings.rounds = cycle(ROUNDS, settings.rounds, -1); saveSettings(); },
    right: () => { settings.rounds = cycle(ROUNDS, settings.rounds, 1); saveSettings(); } },
  { label: () => `Round Length: ${settings.roundTime / 60} min`,
    left: () => { settings.roundTime = cycle(TIMES, settings.roundTime, -1); saveSettings(); },
    right: () => { settings.roundTime = cycle(TIMES, settings.roundTime, 1); saveSettings(); } },
  { label: () => `Graphics: ${settings.graphics.toUpperCase()}`, left: () => setGraphics(-1), right: () => setGraphics(1) },
  { label: 'Controls', action: () => goto('controls') },
  // Embedded views (like VS Code's Simple Browser) don't allow fullscreen.
  ...(document.fullscreenEnabled ? [{ label: 'Toggle Fullscreen', action: toggleFullscreen }] : []),
]);

const pauseMenu = new Menu(document.getElementById('pause-menu'), [
  { label: 'Resume', action: resume },
  { label: () => `Camera: ${app.camMode === 'fight' ? 'Behind Fighter' : 'Broadcast'}`, action: () => { app.camMode = app.camMode === 'fight' ? 'side' : 'fight'; } },
  { label: 'Restart Fight', action: startFight },
  { label: 'Quit to Title', action: toTitle },
], { onBack: resume });

const resultMenu = new Menu(document.getElementById('result-menu'), [
  { label: 'Rematch', action: startFight },
  { label: 'Next Opponent', action: () => { settings.opponent = (settings.opponent + 1) % OPPONENTS.length; saveSettings(); startFight(); } },
  { label: 'Main Menu', action: toTitle },
]);

function goto(screen) {
  app.screen = screen;
  ui.show({ title: 'title', controls: 'controls', paused: 'pause', result: 'result', fight: 'none' }[screen]);
  ui.showHud(screen === 'fight' || screen === 'paused');
  if (screen === 'title') titleMenu.render();
  if (screen === 'paused') { pauseMenu.index = 0; pauseMenu.render(); }
  if (screen === 'result') { resultMenu.index = 0; resultMenu.render(); }
}

function startFight() {
  sound.unlock();
  app.match = makeMatch(false);
  app.resultT = 0;
  ui.clearBanner();
  goto('fight');
}

function resume() { goto('fight'); }

function toTitle() {
  ui.clearBanner();
  app.match = makeMatch(true);
  goto('title');
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else document.documentElement.requestFullscreen?.().catch(() => {});
}

// ------------------------------------------------------------------ loop
let last = performance.now();
let padShown = null;

function frame(now) {
  requestAnimationFrame(frame);
  // Clamp: the first rAF timestamp can predate `last`, and a negative dt
  // would push the camera away and run physics backwards.
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
  last = now;
  const s = input.poll(dt);
  if (s.anyPress) sound.unlock();
  const padKey = input.padName + (input.gamepadBlocked ? '#blocked' : '');
  if (padShown !== padKey) { padShown = padKey; ui.setPad(input.padName, input.gamepadBlocked); }
  updateFocusOverlay();

  const m = app.match;
  switch (app.screen) {
    case 'title':
      titleMenu.handle(s);
      m.update(dt);
      if (m.phase === 'over' && m.phaseT > 4) app.match = makeMatch(true);
      break;
    case 'controls':
      if (s.back || s.confirm) goto('title');
      m.update(dt);
      break;
    case 'fight':
      if (s.pause || s.disconnected) { goto('paused'); break; }
      if (s.camToggle) app.camMode = app.camMode === 'fight' ? 'side' : 'fight';
      m.update(dt);
      ui.updateHud(m);
      if (m.phase === 'over') {
        app.resultT -= dt;
        if (app.resultT <= 0) { ui.showResult(m); goto('result'); }
      }
      break;
    case 'paused':
      if (s.pause) { resume(); break; }
      pauseMenu.handle(s);
      break;
    case 'result':
      resultMenu.handle(s);
      m.update(dt);
      break;
  }

  const mode = app.screen === 'title' || app.screen === 'controls' ? 'orbit' : app.camMode;
  renderer.render(app.screen === 'paused' ? 0 : dt, { mode, match: app.match });
}

// ------------------------------------------------------------------ focus
// When the game is embedded (VS Code's Simple Browser, an iframe, etc.) keys go
// to the surrounding app until the game is clicked. Show a prompt until it has
// focus, and pause the fight whenever focus leaves.
const focusEl = document.getElementById('focus-overlay');
let hadFocus = true;
function updateFocusOverlay() {
  const has = document.hasFocus();
  if (has !== hadFocus) {
    hadFocus = has;
    focusEl.classList.toggle('hidden', has);
    if (!has && app.screen === 'fight') goto('paused');
  }
}
focusEl.addEventListener('pointerdown', () => { window.focus(); focusEl.classList.add('hidden'); });
// Start audio directly inside a user gesture: embedded frames require it.
for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, () => sound.unlock());

toTitle();
// Dev shortcut: index.html?autostart jumps straight into a fight.
if (new URLSearchParams(location.search).has('autostart')) startFight();
requestAnimationFrame(frame);

// Offline / installable app support (needs https or localhost)
if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
