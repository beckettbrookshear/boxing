import { Input } from './input.js';
import { Sound } from './audio.js';
import { UI, Menu, esc, hex } from './ui.js';
import { WEAPONS } from './game/weapons.js';
import { Fighter } from './game/fighter.js';
import { Match } from './game/match.js';
import { HumanController, AIController, PreviewController, DummyController } from './game/controllers.js';
import { STYLES, ELEMENTS, STAT_MIN, STAT_MAX, STAT_BUDGET, DEFAULT_POWER, pointsUsed, cleanPower, buildPowerMove } from './game/powers.js';
import { BlockyRenderer } from './render/blocky.js';
import { SmoothRenderer } from './render/smooth.js';
import { HDRenderer } from './render/hd.js';
import { Hub, hubUnlocks, markBeaten } from './game/hub.js';
import { HubScene } from './render/hubscene.js';
import { HubUI } from './hubui.js';
import { Battle } from './game/battle.js';
import { BattleScene } from './render/battlefield.js';
import { BattleUI } from './battleui.js';

// ------------------------------------------------------------------ roster
// Every fighter has a signature power move (see game/powers.js).
const OPPONENTS = [
  { name: 'Brick Malone', nickname: 'The Wall', colors: { skin: 0x8d5524, trunks: 0x1e3cc8, gloves: 0x1e40d4, shoes: 0x111111, hair: 0x111111 }, chin: 1.25, power: 0.95, speed: 0.92,
    powerMove: { name: 'Wrecking Ball', style: 'tornado', element: 'wind', power: 4, speed: 2, reach: 4 } },
  { name: 'Cubic Carl', nickname: 'Square Jaw', colors: { skin: 0xffdbac, trunks: 0x1a9a4a, gloves: 0x22aa55, shoes: 0x222222, hair: 0xd8b040 }, chin: 1, power: 1, speed: 1.05,
    powerMove: { name: 'Ice Cube Uppercut', style: 'rocket', element: 'ice', power: 4, speed: 3, reach: 3 } },
  { name: 'Voxel Vega', nickname: 'The Pixel Puncher', colors: { skin: 0xc68642, trunks: 0x7a22aa, gloves: 0xeeeeee, shoes: 0x7a22aa, hair: 0x331100 }, chin: 0.9, power: 1.15, speed: 1.1,
    powerMove: { name: 'Pixel Storm', style: 'rush', element: 'lightning', power: 3, speed: 5, reach: 2 } },
];

// Palettes for the Create Fighter screen
const SKINS = [['Light', 0xffdbac], ['Fair', 0xf1c27d], ['Tan', 0xe0ac69], ['Bronze', 0xc68642], ['Brown', 0x8d5524], ['Deep', 0x5c3a1e]];
const HAIRS = [['Black', 0x111111], ['Brown', 0x2a1a0a], ['Blonde', 0xd8b040], ['Red', 0xa8401a], ['Gray', 0x9a9a9a], ['Bald', null]];
const KIT = [['Red', 0xc81e1e], ['Blue', 0x1e3cc8], ['Green', 0x1a9a4a], ['Purple', 0x7a22aa], ['Gold', 0xd8a400], ['Orange', 0xe06010],
  ['Pink', 0xe04a9a], ['Teal', 0x10a0a0], ['Black', 0x1a1a1a], ['White', 0xeeeeee]];

// Your custom fighter, saved on this device.
const CUSTOM_KEY = 'blockbrawl.custom';
const custom = loadCustom();
function loadCustom() {
  let c = {};
  try { c = JSON.parse(localStorage.getItem(CUSTOM_KEY) || '{}') || {}; } catch { c = {}; }
  const colors = { skin: 0xe0ac69, hair: 0x2a1a0a, trunks: 0xc81e1e, gloves: 0xd42020, ...(c.colors || {}) };
  return { name: String(c.name || 'YOU').slice(0, 16), colors, powerMove: cleanPower(c.powerMove || DEFAULT_POWER) };
}
const saveCustom = () => localStorage.setItem(CUSTOM_KEY, JSON.stringify(custom));
const customDef = () => ({
  name: custom.name, nickname: 'Custom',
  colors: { ...custom.colors, shoes: 0xffffff, mouthguard: 0x3366ff },
  powerMove: custom.powerMove,
});

const SETTINGS_KEY = 'blockbrawl.settings';
// players: 1 = you vs the CPU, 2 = player vs player, 3 = two players as a team vs a CPU boss (2-on-1).
// arena: 'platform' (no walls: knock them off the edge for a RING OUT) or 'barrier'.
const settings = Object.assign({ difficulty: 'normal', rounds: 3, roundTime: 60, opponent: 0, fighter: -1, partner: 1, players: 1, arena: 'platform', weapons: true }, JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'));
if (!(settings.fighter >= -1 && settings.fighter < OPPONENTS.length)) settings.fighter = -1;
if (!(settings.partner >= -1 && settings.partner < OPPONENTS.length)) settings.partner = 1;
if (![1, 2, 3].includes(settings.players)) settings.players = 1;
if (!['platform', 'barrier'].includes(settings.arena)) settings.arena = 'platform';
// Rounds are "best of" and timed in seconds; old saves used 1-3 minute rounds.
if (![1, 3, 5].includes(settings.rounds)) settings.rounds = 3;
if (![30, 60, 99].includes(settings.roundTime)) settings.roundTime = 60;
const saveSettings = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
const cycle = (arr, cur, d) => arr[(arr.indexOf(cur) + d + arr.length) % arr.length];
// -1 is your custom fighter; 0..n are the roster.
const fighterDef = (i) => (i === -1 ? customDef() : OPPONENTS[i]);
const FIGHTER_CHOICES = [-1, ...OPPONENTS.map((_, i) => i)];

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
  if (app.match) { renderer.setFighters(...app.match.f); renderer.setArena(app.match.arena); }
  // Block Street borrows the tier's fighter models, so rebuild it with the new tier.
  if (app.hub) { if (app.hubScene) app.hubScene.dispose(); app.hubScene = new HubScene(renderer, app.hub); }
  // So does Battlefield mode.
  if (app.battle) { if (app.battleScene) app.battleScene.dispose(); app.battleScene = new BattleScene(renderer, app.battle); }
}

function setGraphics(dir) {
  settings.graphics = cycle(GRAPHICS, settings.graphics, dir);
  saveSettings();
  createRenderer();
}
const human = new HumanController(input);               // 1 player: any device
const versus = [new HumanController(input, 0), new HumanController(input, 1)]; // 2 players (versus or as a team)

// The CPU boss in 2-on-1: bigger, heavier, and much more health.
// Tuning: poise = stagger time when hit; weight = extra heft on top of size
// (harder to knock off a platform).
const BOSS_HP = 1.9, BOSS_POWER = 1.12, BOSS_SCALE = 1.22, BOSS_POISE = 0.6, BOSS_WEIGHT = 2;

// twoP is fixed when a fight starts. Each mode remembers its own camera:
// 2 players start on the broadcast view, since "behind fighter" favors player 1.
// hub / hubScene: Block Street while exploring. fromHub: the roster index of the
// fighter you challenged there (null for fights started from the title menu).
const app = { screen: 'title', match: null, twoP: false, cams: { 1: 'fight', 2: 'side' }, resultT: 0, hub: null, hubScene: null, fromHub: null };
Object.defineProperty(app, 'camMode', {
  get() { return this.cams[this.twoP ? 2 : 1]; },
  set(v) { this.cams[this.twoP ? 2 : 1] = v; },
});
createRenderer();

function makeMatch(demo) {
  let aDef, bDef;
  if (demo) {
    // Any two different fighters, sometimes including yours.
    const pool = [...FIGHTER_CHOICES].sort(() => Math.random() - 0.5);
    aDef = fighterDef(pool[0]);
    bDef = fighterDef(pool[1]);
  } else {
    const opp = app.fromHub != null ? app.fromHub : settings.opponent;
    aDef = fighterDef(settings.fighter);
    bDef = OPPONENTS[opp];
    // Mirror match: give the opponent a different kit so you can tell them apart.
    if (settings.fighter === opp) {
      bDef = { ...bDef, name: `${bDef.name} II`, colors: { ...bDef.colors, trunks: 0x1a1a1a, gloves: 0xd8a400 } };
    }
  }
  // app.twoP is set when the fight starts (Block Street fights are always 1 player).
  const twoP = !demo && app.twoP;
  const coop = twoP && settings.players === 3;
  const a = new Fighter(aDef);
  let fighters, controllers, teams;
  if (coop) {
    // Player 1 and player 2 against one big CPU boss.
    let cDef = fighterDef(settings.partner);
    if (settings.partner === settings.fighter) cDef = { ...cDef, name: `${cDef.name} II`, colors: { ...cDef.colors, trunks: 0xeeeeee, gloves: 0x10a0a0 } };
    const boss = new Fighter({
      ...bDef, name: `BOSS ${bDef.name}`, maxHp: 140 * BOSS_HP, scale: BOSS_SCALE, poise: BOSS_POISE, weight: BOSS_WEIGHT,
      power: (bDef.power || 1) * BOSS_POWER, chin: bDef.chin || 1,
    });
    fighters = [a, boss, new Fighter(cDef)];
    controllers = [versus[0], new AIController(settings.difficulty), versus[1]];
    teams = [0, 1, 0];
  } else {
    fighters = [a, new Fighter(bDef)];
    controllers = demo ? [new AIController('normal'), new AIController('normal')]
      : twoP ? versus
        : [human, new AIController(settings.difficulty)];
  }
  const m = new Match({
    fighters, controllers, teams, arena: settings.arena,
    rounds: demo ? 3 : settings.rounds,
    roundTime: demo ? 45 : settings.roundTime,
    demo,
    weapons: settings.weapons !== false,
  });
  renderer.setFighters(...fighters);
  renderer.setArena(m.arena);
  m.on((e) => renderer.effect(e));
  if (!demo) {
    m.on(onMatchEvent);
    ui.setNames(m, twoP);
  }
  m.start();
  return m;
}

function onMatchEvent(e, m) {
  const side = (f) => m.teamOf(f); // 0 = left HUD (player 1's team), 1 = right
  // Rumble the controller of whoever drives fighter f (only player 1 vs the CPU).
  const slotOf = (f) => { const c = m.c[m.indexOf(f)]; return c && c.isHuman ? c.slot : null; };
  const feel = (f, strong, weak, ms) => {
    if (app.twoP) { const slot = slotOf(f); if (slot != null) input.rumble(strong, weak, ms, slot); }
    else if (f === m.f[0]) input.rumble(strong, weak, ms);
  };
  const teamName = (team) => (m.handicap && team === 0 ? 'PLAYERS' : m.members(team)[0].name.toUpperCase());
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
    case 'powerStart':
      ui.flashPower(e.move.name, e.move.color, e.attacker.name);
      sound.powerUp();
      sound.cheer(0.9);
      feel(e.attacker, 0.3, 0.6, 250);
      break;
    case 'powerReady':
      ui.popup('POWER READY!', side(e.fighter), 'counter');
      if (app.twoP || side(e.fighter) === 0) sound.powerReady();
      feel(e.fighter, 0.15, 0.5, 120);
      break;
    case 'hit': {
      const strength = e.damage / 10;
      if (e.power) {
        const last = e.hitIndex >= e.hits - 1;
        sound.powerHit(last);
        if (last) sound.cheer(1.4);
        feel(e.defender, last ? 1 : 0.5, 1, last ? 400 : 90);
        feel(e.attacker, 0.3, 0.6, last ? 200 : 60);
        if (e.counter && last) ui.popup('COUNTER!', side(e.attacker), 'counter');
        break;
      }
      sound.punch(Math.min(1.5, strength));
      if (e.counter) { ui.popup('COUNTER!', side(e.attacker), 'counter'); sound.cheer(0.5); }
      else if (e.wrongGuard) ui.popup('WRONG GUARD!', side(e.defender));
      feel(e.defender, 0.4 + strength * 0.4, 0.6, 140 + strength * 60);
      feel(e.attacker, 0.1, 0.3 + strength * 0.2, 60);
      break;
    }
    case 'block':
      sound.block();
      if (e.guardBreak) ui.popup('GUARD BREAK!', side(e.attacker), 'counter');
      feel(e.defender, 0.05, 0.25, 50);
      break;
    case 'parry':
      sound.block();
      sound.cheer(0.7);
      ui.popup('PARRY!', side(e.defender), 'counter');
      feel(e.defender, 0.2, 0.7, 120);
      feel(e.attacker, 0.5, 0.3, 200);
      break;
    case 'ringOut':
      sound.whoosh();
      sound.cheer(e.final ? 2 : 1.2);
      if (e.final) { ui.flash('RING OUT!', '', 2300, 'ko'); sound.bell(3); }
      else ui.popup('RING OUT!', side(e.fighter), 'counter');
      feel(e.fighter, 1, 0.6, 500);
      break;
    case 'whiff': sound.whoosh(); break;
    case 'slipped':
      sound.whoosh();
      ui.popup('SLIP!', side(e.defender));
      break;
    case 'tenSeconds': ui.popup('10 SECONDS', 2); break;
    // Weapons (game/weapons.js)
    case 'weaponSpawn':
      ui.popup(`${WEAPONS[e.weapon].icon} WEAPON DROP!`, 2);
      sound.whoosh();
      break;
    case 'weaponPickup':
      ui.popup(`${WEAPONS[e.weapon].icon} ${WEAPONS[e.weapon].name.toUpperCase()}!`, side(e.fighter), 'counter');
      sound.powerReady();
      feel(e.fighter, 0.2, 0.4, 100);
      break;
    case 'weaponBreak':
      ui.popup(`${WEAPONS[e.weapon].name.toUpperCase()} BROKE!`, side(e.fighter), 'counter');
      sound.block();
      sound.cheer(0.7);
      feel(e.fighter, 0.6, 0.6, 180);
      break;
    case 'weaponDrop':
      ui.popup('DROPPED IT!', side(e.fighter));
      sound.cheer(0.5);
      break;
    case 'ko':
      if (e.partial) { // 2-on-1: one player down, their partner fights on
        ui.popup(`${e.loser.name.toUpperCase()} IS DOWN!`, side(e.loser), 'counter');
        sound.cheer(1.2);
        feel(e.loser, 1, 1, 450);
        break;
      }
      ui.flash('K.O.!', e.perfect ? 'PERFECT!' : '', 2300, 'ko');
      sound.bell(3);
      sound.cheer(2);
      // Knocked to the ground: a heavy hit, then a second thud as the body
      // lands on the floor (the fall plays in slow motion). The winner gets a light buzz.
      feel(e.loser, 1, 1, 450);
      setTimeout(() => feel(e.loser, 0.8, 0.5, 400), 900);
      feel(e.winner, 0.2, 0.4, 200);
      break;
    case 'timeUp':
      ui.flash('TIME!', '', 1400, 'ko');
      sound.bell(2);
      break;
    case 'roundEnd': {
      const w = e.team;
      const score = `${e.wins[0]} – ${e.wins[1]}`;
      const name = w < 0 ? '' : teamName(w);
      const plural = m.handicap && w === 0;
      const title = w < 0 ? 'DRAW ROUND' : e.matchOver ? `${name} ${plural ? 'WIN' : 'WINS'}!` : `${name} ${plural ? 'TAKE' : 'TAKES'} ROUND ${e.round}`;
      const how = e.how === 'Ring Out' ? 'Ring out · ' : '';
      ui.flash(title, e.perfect ? `Perfect! · ${how}${score}` : how + score, 2700);
      if (w >= 0) sound.cheer(1.2);
      break;
    }
    case 'over':
      if (app.fromHub != null && e.result.winner === m.f[0]) markBeaten(app.fromHub);
      if (!e.result.winner) ui.flash('DRAW', `Rounds ${e.result.detail}`, 2800);
      app.resultT = 1.5;
      break;
  }
}

// ------------------------------------------------------------------ menus
const DIFFS = ['easy', 'normal', 'hard'];
const ROUNDS = [1, 3, 5];       // best of
const TIMES = [30, 60, 99];     // seconds

const moveTag = (def) => `<small>★ ${esc(cleanPower(def.powerMove).name)}</small>`;

const versusMode = () => settings.players === 2;   // player vs player
const coopMode = () => settings.players === 3;     // 2 players vs a CPU boss
const twoHumans = () => settings.players !== 1;
const PLAYER_LABELS = { 1: '1 (vs CPU)', 2: '2 (Versus)', 3: '2 (Team vs CPU Boss)' };
function setPlayers(d) {
  settings.players = cycle([1, 2, 3], settings.players, d);
  saveSettings();
  syncTitleItems();
}
// Some rows only apply to some modes: CPU difficulty needs a CPU; the partner
// row is only for 2-on-1.
const showItem = (it) => !(it.cpuOnly && versusMode()) && !(it.coopOnly && !coopMode());
function syncTitleItems() {
  const cur = titleMenu.items[titleMenu.index];
  titleMenu.items = TITLE_ITEMS.filter(showItem);
  titleMenu.index = Math.max(0, titleMenu.items.indexOf(cur));
}
function setArena() {
  settings.arena = settings.arena === 'platform' ? 'barrier' : 'platform';
  saveSettings();
  // Show it right away in the title screen's demo fight.
  if (app.screen === 'title' && app.match) app.match = makeMatch(true);
}

const TITLE_ITEMS = [
  { label: 'Start Fight', action: startFight },
  { label: 'Explore Block Street', action: () => enterHub() },
  { label: 'Battlefield: 1 vs Army', action: () => startBattle() },
  { label: () => `Players: ${PLAYER_LABELS[settings.players]}`, left: () => setPlayers(-1), right: () => setPlayers(1) },
  { label: () => `${twoHumans() ? 'P1 Fighter' : 'Fighter'}: ${esc(fighterDef(settings.fighter).name)} ${moveTag(fighterDef(settings.fighter))}`,
    left: () => { settings.fighter = cycle(FIGHTER_CHOICES, settings.fighter, -1); saveSettings(); },
    right: () => { settings.fighter = cycle(FIGHTER_CHOICES, settings.fighter, 1); saveSettings(); } },
  { coopOnly: true,
    label: () => `P2 Fighter: ${esc(fighterDef(settings.partner).name)} ${moveTag(fighterDef(settings.partner))}`,
    left: () => { settings.partner = cycle(FIGHTER_CHOICES, settings.partner, -1); saveSettings(); },
    right: () => { settings.partner = cycle(FIGHTER_CHOICES, settings.partner, 1); saveSettings(); } },
  { label: 'Create Fighter', action: () => goto('create') },
  { label: () => `${versusMode() ? 'P2 Fighter' : coopMode() ? 'CPU Boss' : 'Opponent'}: ${esc(OPPONENTS[settings.opponent].name)} ${moveTag(OPPONENTS[settings.opponent])}`,
    left: () => { settings.opponent = (settings.opponent + OPPONENTS.length - 1) % OPPONENTS.length; saveSettings(); },
    right: () => { settings.opponent = (settings.opponent + 1) % OPPONENTS.length; saveSettings(); } },
  { cpuOnly: true,
    label: () => `Difficulty: ${settings.difficulty.toUpperCase()}`,
    left: () => { settings.difficulty = cycle(DIFFS, settings.difficulty, -1); saveSettings(); },
    right: () => { settings.difficulty = cycle(DIFFS, settings.difficulty, 1); saveSettings(); } },
  { label: () => (settings.rounds === 1 ? 'Rounds: 1' : `Rounds: Best of ${settings.rounds}`),
    left: () => { settings.rounds = cycle(ROUNDS, settings.rounds, -1); saveSettings(); },
    right: () => { settings.rounds = cycle(ROUNDS, settings.rounds, 1); saveSettings(); } },
  { label: () => `Arena: ${settings.arena === 'platform' ? 'Platform (ring-outs)' : 'Barrier (walled in)'}`, left: setArena, right: setArena },
  { label: () => `Weapons: ${settings.weapons !== false ? 'ON' : 'OFF'}`,
    left: () => { settings.weapons = settings.weapons === false; saveSettings(); },
    right: () => { settings.weapons = settings.weapons === false; saveSettings(); } },
  { label: () => `Round Time: ${settings.roundTime}s`,
    left: () => { settings.roundTime = cycle(TIMES, settings.roundTime, -1); saveSettings(); },
    right: () => { settings.roundTime = cycle(TIMES, settings.roundTime, 1); saveSettings(); } },
  { label: () => `Graphics: ${settings.graphics.toUpperCase()}`, left: () => setGraphics(-1), right: () => setGraphics(1) },
  { label: 'Controls', action: () => goto('controls') },
  // Embedded views (like VS Code's Simple Browser) don't allow fullscreen.
  ...(document.fullscreenEnabled ? [{ label: 'Toggle Fullscreen', action: toggleFullscreen }] : []),
];
const titleMenu = new Menu(document.getElementById('title-menu'), TITLE_ITEMS.filter(showItem));

const pauseMenu = new Menu(document.getElementById('pause-menu'), [
  { label: 'Resume', action: resume },
  { label: () => `Camera: ${app.camMode === 'fight' ? 'Behind Fighter' : 'Broadcast'}`, action: () => { app.camMode = app.camMode === 'fight' ? 'side' : 'fight'; } },
  { label: 'Restart Fight', action: startFight },
  { label: 'Quit to Title', action: toTitle },
], { onBack: resume });

const resultMenu = new Menu(document.getElementById('result-menu'), [
  { label: 'Rematch', action: startFight },
  { label: () => (app.fromHub != null ? 'Back to Block Street' : versusMode() ? 'Next P2 Fighter' : coopMode() ? 'Next Boss' : 'Next Opponent'),
    action: () => {
      if (app.fromHub != null) { returnToHub(); return; }
      settings.opponent = (settings.opponent + 1) % OPPONENTS.length; saveSettings(); startFight();
    } },
  { label: 'Main Menu', action: toTitle },
]);

// ------------------------------------------------------------------ create fighter
// Edits your custom fighter, with a live preview in the arena: you against a
// sparring partner who just stands there and takes it.
const $ = (id) => document.getElementById(id);
const pm = () => custom.powerMove;
const swatch = (c) => (c == null ? '' : `<span class="swatch" style="background:${hex(c)}"></span>`);
const pick = (palette, cur, d) => {
  const vals = palette.map((p) => p[1]);
  const i = Math.max(0, vals.indexOf(cur));
  return vals[(i + d + vals.length) % vals.length];
};
const paletteName = (palette, cur) => (palette.find((p) => p[1] === cur) || palette[0])[0];

// palette: a list, or a function returning one (palettes grow with Golden Blocks found on Block Street).
const colorItem = (label, key, palette) => {
  const pal = () => (typeof palette === 'function' ? palette() : palette);
  return {
    label: () => `${label}: ${paletteName(pal(), custom.colors[key])}${swatch(custom.colors[key])}`,
    left: () => { custom.colors[key] = pick(pal(), custom.colors[key], -1); changed({ look: true }); },
    right: () => { custom.colors[key] = pick(pal(), custom.colors[key], 1); changed({ look: true }); },
  };
};
const hairColors = () => [...HAIRS, ...hubUnlocks('hair')];
const kitColors = () => [...KIT, ...hubUnlocks('kit')];
const statItem = (label, key) => ({
  label: () => `${label}: <span class="pips">${'●'.repeat(pm()[key])}${'○'.repeat(STAT_MAX - pm()[key])}</span>`,
  left: () => { if (pm()[key] > STAT_MIN) { pm()[key]--; changed(); } },
  right: () => { if (pm()[key] < STAT_MAX && pointsUsed(pm()) < STAT_BUDGET) { pm()[key]++; changed(); } },
});
const STYLE_KEYS = Object.keys(STYLES), ELEMENT_KEYS = Object.keys(ELEMENTS);

const createMenu = new Menu($('create-menu'), [
  { label: () => `Name: ${esc(custom.name)}`, action: () => editText('Fighter name', 16, () => custom.name, (v) => { custom.name = v || 'YOU'; }) },
  colorItem('Skin', 'skin', SKINS),
  colorItem('Hair', 'hair', hairColors),
  // Saved as 'trunks' / 'gloves' (the original names) so existing fighters keep their colors.
  colorItem('Shorts', 'trunks', kitColors),
  colorItem('Hand Wraps', 'gloves', kitColors),
  { label: () => `Power Move: ${esc(pm().name)}`, action: () => editText('Power move name', 20, () => pm().name, (v) => { pm().name = v; }) },
  { label: () => `Move Style: ${STYLES[pm().style].label}`,
    left: () => { pm().style = cycle(STYLE_KEYS, pm().style, -1); changed({ demo: true }); },
    right: () => { pm().style = cycle(STYLE_KEYS, pm().style, 1); changed({ demo: true }); } },
  { label: () => `Element: ${ELEMENTS[pm().element].label}${swatch(ELEMENTS[pm().element].color)}`,
    left: () => { pm().element = cycle(ELEMENT_KEYS, pm().element, -1); changed({ demo: true }); },
    right: () => { pm().element = cycle(ELEMENT_KEYS, pm().element, 1); changed({ demo: true }); } },
  statItem('Power', 'power'),
  statItem('Speed', 'speed'),
  statItem('Reach', 'reach'),
  { label: 'Test Power Move', action: () => app.previewCtl && app.previewCtl.fire() },
  { label: 'Save & Back', action: leaveCreate },
], { onBack: leaveCreate });

function changed({ look = false, demo = false } = {}) {
  custom.powerMove = cleanPower(custom.powerMove);
  saveCustom();
  const m = app.match;
  if (app.screen === 'create' && m) {
    const f = m.f[0];
    f.name = custom.name;
    f.setPowerMove(custom.powerMove);
    if (look) { f.colors = customDef().colors; renderer.setFighters(...m.f); }
    if (demo) app.previewCtl.fire();
  }
  updateCreateInfo();
}

function updateCreateInfo() {
  const d = pm(), mv = buildPowerMove(d), s = STYLES[d.style], el = ELEMENTS[d.element];
  const left = STAT_BUDGET - pointsUsed(d);
  $('create-info').innerHTML =
    `<b>${s.label}:</b> ${s.desc}<br>` +
    `<b>${el.label}:</b> ${el.desc}<br>` +
    `Damage ${Math.round(mv.damage)}${mv.hits > 1 ? ` (${mv.hits} hits)` : ''} · Windup ${mv.windup.toFixed(2)}s · Reach ${mv.reach.toFixed(2)} · ` +
    `<b>${left} point${left === 1 ? '' : 's'} left</b>`;
}

// Text entry uses a real text box, so the Xbox and phones show their on-screen keyboard.
let editDone = null;
function editText(label, max, get, set) {
  const box = $('text-edit'), inp = $('text-input');
  $('text-label').textContent = label;
  inp.maxLength = max;
  inp.value = get();
  box.classList.remove('hidden');
  app.editing = true;
  editDone = (save) => {
    if (!app.editing) return;
    app.editing = false;
    editDone = null;
    box.classList.add('hidden');
    if (save) { set(inp.value.trim().slice(0, max)); changed(); }
    inp.blur();
    createMenu.render();
  };
  inp.onkeydown = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); editDone && editDone(true); }
    if (e.key === 'Escape') { e.preventDefault(); editDone && editDone(false); }
  };
  inp.onblur = () => editDone && editDone(true);
  setTimeout(() => { inp.focus(); inp.select(); }, 0);
}

function startPreview() {
  const a = new Fighter(customDef());
  const b = new Fighter({ name: 'Sparring Partner', colors: { skin: 0xc68642, trunks: 0x555555, gloves: 0x777777, shoes: 0x222222, hair: 0x111111 }, powerMove: { name: '-', style: 'haymaker', element: 'shadow' } });
  app.previewCtl = new PreviewController();
  const m = new Match({ fighters: [a, b], controllers: [app.previewCtl, new DummyController()], rounds: 1, roundTime: 99999, demo: true });
  renderer.setFighters(a, b);
  renderer.setArena(m.arena); // walled in, so the power-move test never knocks the partner off
  m.on((e) => {
    renderer.effect(e);
    if (e.type === 'powerStart') sound.powerUp();
    if (e.type === 'hit') { if (e.power) sound.powerHit(e.hitIndex >= e.hits - 1); else sound.punch(1); }
    if (e.type === 'block') sound.block();
  });
  m.start();
  app.match = m;
  app.previewCtl.fire();
}

function leaveCreate() {
  if (editDone) editDone(true);
  saveCustom();
  settings.fighter = -1; // you built them, so fight as them
  saveSettings();
  toTitle();
}

// ------------------------------------------------------------------ block street
// Walk around between fights: challenge the roster where they hang out, and find
// Golden Blocks that unlock new colors in Create Fighter (game/hub.js).
const hubUI = new HubUI();
hubUI.onOption = (i) => { const ev = app.hub && app.hub.choose(i); if (ev) onHubEvent(ev); };

function enterHub(spawn) {
  sound.unlock();
  ui.clearBanner();
  app.twoP = false;
  app.fromHub = null;
  app.hub = new Hub({ playerDef: fighterDef(settings.fighter), roster: OPPONENTS, spawn });
  if (app.hubScene) app.hubScene.dispose();
  app.hubScene = new HubScene(renderer, app.hub);
  goto('hub');
}

function returnToHub() {
  const spot = app.hub && app.fromHub != null ? app.hub.returnSpot(app.fromHub) : undefined;
  enterHub(spot);
}

function leaveHub() { toTitle(); }

function onHubEvent(ev) {
  if (ev.type === 'leave') { leaveHub(); return; }
  if (ev.type === 'challenge') {
    sound.unlock();
    app.fromHub = ev.index;
    app.twoP = false;
    app.match = makeMatch(false);
    app.resultT = 0;
    ui.clearBanner();
    goto('fight');
    return;
  }
  if (ev.type === 'collect') {
    app.hubScene.collectFx(ev.block);
    sound.powerReady();
    sound.cheer(0.8);
    input.rumble(0.2, 0.6, 150);
    const r = ev.reward;
    const what = r ? `Unlocked ${r.kind === 'hair' ? 'hair color' : 'outfit color'}: <span class="hub-chip" style="background:${hex(r.color)}"></span>${esc(r.name)} (Create Fighter)` : '';
    const all = ev.count === ev.total ? '<br><b>Every Golden Block found!</b>' : '';
    hubUI.toast('GOLDEN BLOCK!', `${ev.count} / ${ev.total} found<br>${what}${all}`, all ? 4000 : 2800);
  }
}

function goto(screen) {
  app.screen = screen;
  ui.show({ title: 'title', controls: 'controls', create: 'create', paused: 'pause', result: 'result', fight: 'none', hub: 'none',
    battle: 'none', battlePause: 'battle-pause', battleResult: 'battle-result' }[screen]);
  battleUI.show(screen);
  ui.showHud(screen === 'fight' || screen === 'paused');
  hubUI.show(screen === 'hub');
  if (screen === 'create') {
    ui.clearBanner();
    startPreview();
    createMenu.index = 0;
    createMenu.render();
    updateCreateInfo();
  }
  if (screen === 'title') { syncTitleItems(); titleMenu.render(); }
  if (screen === 'paused') { pauseMenu.index = 0; pauseMenu.render(); }
  if (screen === 'result') { resultMenu.index = 0; resultMenu.render(); }
}

function startFight() {
  sound.unlock();
  // Rematch after a Block Street fight stays a 1-player fight against the same person.
  app.twoP = app.fromHub == null && twoHumans();
  app.match = makeMatch(false);
  app.resultT = 0;
  ui.clearBanner();
  goto('fight');
}

function resume() { goto('fight'); }

function toTitle() {
  ui.clearBanner();
  app.twoP = false;
  app.fromHub = null;
  if (app.hubScene) app.hubScene.dispose();
  app.hub = app.hubScene = null;
  endBattle();
  app.match = makeMatch(true);
  goto('title');
}

// ------------------------------------------------------------------ battlefield
// 1 vs Army (game/battle.js): your fighter, with a sword, against waves of soldiers.
const battleUI = new BattleUI({
  ui, sound, input,
  actions: { resume: () => goto('battle'), retry: () => startBattle(), quit: () => toTitle() },
});

function startBattle() {
  sound.unlock();
  endBattle();
  ui.clearBanner();
  app.twoP = false;
  app.resultT = 2.5;
  app.battle = new Battle({ heroDef: fighterDef(settings.fighter), heroController: human, difficulty: settings.difficulty });
  app.battle.on((e, b) => battleUI.onEvent(e, b));
  app.battleScene = new BattleScene(renderer, app.battle);
  battleUI.start(app.battle);
  app.battle.start();
  goto('battle');
}

function endBattle() {
  if (app.battleScene) app.battleScene.dispose();
  app.battle = app.battleScene = null;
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
  // With 2 players set up, show who plays on what (it changes as controllers connect).
  const showSlots = app.twoP || (twoHumans() && (app.screen === 'title' || app.screen === 'controls'));
  const padKey = input.padName + (input.gamepadBlocked ? '#blocked' : '') + (showSlots ? input.slotSummary : '');
  if (padShown !== padKey) { padShown = padKey; ui.setPad(input.padName, input.gamepadBlocked, showSlots ? input.slots.map((x) => x.label) : null); }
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
    case 'create':
      if (app.editing) {
        // Typing: the text box has the keyboard. A controller's Menu or View button finishes.
        if ((s.pause || s.camToggle) && editDone) editDone(true);
      } else if (s.hook || s.power) {
        app.previewCtl.fire(); // X / L / RS / U: show the move again
      } else {
        createMenu.handle(s);
      }
      if (app.screen !== 'create') break; // left the screen this frame
      m.f[0].meter = 100;           // keep the fists glowing
      m.f[1].hp = m.f[1].maxHp;     // the sparring partner never goes down
      m.update(dt);
      break;
    case 'fight':
      if (s.pause || s.disconnected) { goto('paused'); break; }
      if (s.camToggle) app.camMode = app.camMode === 'fight' ? 'side' : 'fight';
      m.update(dt);
      ui.updateHud(m);
      if (m.phase === 'over') {
        app.resultT -= dt;
        if (app.resultT <= 0) { ui.showResult(m, 0, versusMode()); goto('result'); }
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
    case 'hub': {
      const ev = app.hub.update(dt, s);
      if (ev) onHubEvent(ev);
      if (app.screen === 'hub') hubUI.update(app.hub);
      break;
    }
    case 'battle':
      if (s.pause || s.disconnected) { goto('battlePause'); break; }
      app.battle.update(dt);
      battleUI.update(app.battle);
      if (app.battle.phase === 'over') {
        app.resultT -= dt;
        if (app.resultT <= 0) { battleUI.showResult(app.battle); goto('battleResult'); }
      }
      break;
    case 'battlePause':
      if (s.pause) { goto('battle'); break; }
      battleUI.pauseMenu.handle(s);
      break;
    case 'battleResult':
      battleUI.resultMenu.handle(s);
      if (app.battle) app.battle.update(dt);
      break;
  }

  if (app.screen === 'hub') { app.hubScene.render(dt); return; }
  if (app.battleScene && app.screen.startsWith('battle')) { app.battleScene.render(app.screen === 'battlePause' ? 0 : dt); return; }
  const mode = app.screen === 'title' || app.screen === 'controls' ? 'orbit' : app.screen === 'create' ? 'side' : app.camMode;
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
    if (!has && app.screen === 'battle') goto('battlePause');
  }
}
focusEl.addEventListener('pointerdown', () => { window.focus(); focusEl.classList.add('hidden'); });
// Start audio directly inside a user gesture: embedded frames require it.
for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, () => sound.unlock());

toTitle();
// Dev shortcut: index.html?autostart jumps straight into a fight (?autostart=2 for 2 players,
// ?autostart=3 for 2 players vs a CPU boss, ?autostart=battle for Battlefield mode).
const auto = new URLSearchParams(location.search).get('autostart');
if (auto === 'battle') startBattle();
else if (auto !== null) {
  if (auto === '2' || auto === '3') settings.players = Number(auto); // this visit only; not saved
  startFight();
}
requestAnimationFrame(frame);

// Offline / installable app support (needs https or localhost)
if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
