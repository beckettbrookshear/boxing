import { Input } from './input.js';
import { Sound } from './audio.js';
import { UI, Menu, esc, hex } from './ui.js';
import { Fighter } from './game/fighter.js';
import { Match } from './game/match.js';
import { HumanController, AIController, PreviewController, DummyController } from './game/controllers.js';
import { STYLES, ELEMENTS, STAT_MIN, STAT_MAX, STAT_BUDGET, DEFAULT_POWER, pointsUsed, cleanPower, buildPowerMove } from './game/powers.js';
import { AirGame, TEAM_COLORS, CRAFTS, CRAFT_IDS, buildCraft } from './game/air.js';
import { BlockyRenderer } from './render/blocky.js';
import { SmoothRenderer } from './render/smooth.js';
import { HDRenderer } from './render/hd.js';
import { SkyScene } from './render/sky.js';
import { AirUI } from './airui.js';
import { AirDesigner, loadDesign } from './airdesign.js';
import { DungeonGame } from './game/dungeon.js';
import { DungeonScene } from './render/dungeon.js';
import { DungeonUI } from './dungeonui.js';
import { allAddons, isOn, onCount, customCount, setAddon, importAddon, removeCustom, loadAddons, lookFilter, EXAMPLE } from './game/addons.js';
import { MAPS, MAP_IDS, mapOf, saveSlotFor } from './game/maps.js';
import { World, CRAFT_IDS as WORLD_CRAFTS, CAMP_IDS, MELEE as WORLD_MELEE, RANGED as WORLD_RANGED } from './game/world.js';
import { WorldScene } from './render/world.js';
import { WorldUI } from './worldui.js';
import { WarZones } from './game/warzones.js';
import { Commands } from './worldcmd.js';
import { Citizen } from './game/citizen.js';
import { snapshot, restore, describe } from './game/save.js';
import { loadSave, writeSave } from './savestore.js';
import { ArmyGame, GUNS, GUN_IDS } from './game/army.js';
import { ArmyScene } from './render/army.js';
import { ArmyUI } from './armyui.js';
import { BedsGame } from './game/beds.js';
import { BedsScene } from './render/beds.js';
import { BedsUI } from './bedsui.js';
import { NetHost, NetClient, HOST_ONLY, FX, whoseEvent } from './net.js';

// Four games in one: Boxing (the fighting game), Airplanes (a dogfight),
// Dungeon (a dungeon crawl, 1 player or 2 players together) and Army
// (snipers for an army of CPU soldiers, 1 player or 2 together). Boxing and Airplanes
// have the same three modes, and every CPU opponent is set to extremely easy.
const MODES = ['1vCPU', '1v1', '2vCPU'];
const MODE_LABELS = { '1vCPU': '1 Player vs CPU', '1v1': '2 Players: Versus', '2vCPU': '2 Players vs CPUs' };
const CPU_LEVEL = 'beginner';    // see controllers.js; the title-screen demo uses 'normal'
const CPU_POWER = 0.7;           // CPU boxers also hit softer
const TEAM_CPUS = { boxing: 3, air: 4 };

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
let saved = {};
try { saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') || {}; } catch { saved = {}; }
const settings = Object.assign({ mode: '1vCPU', rounds: 3, roundTime: 60, opponent: 0, fighter: -1, fighter2: 0, kills: 5, craft: 'plane', craft2: 'plane', arena: 'platform', foes: 'crew' }, saved);
// Older saves had players: 1 / 2 instead of a mode.
if (!MODES.includes(settings.mode)) settings.mode = saved.players === 2 ? '1v1' : '1vCPU';
const validFighter = (i) => i >= -1 && i < OPPONENTS.length;
if (!validFighter(settings.fighter)) settings.fighter = -1;
if (!validFighter(settings.fighter2)) settings.fighter2 = 0;
if (!(settings.opponent >= 0 && settings.opponent < OPPONENTS.length)) settings.opponent = 0;
// Rounds are "best of" and timed in seconds; old saves used 1-3 minute rounds.
if (![1, 3, 5].includes(settings.rounds)) settings.rounds = 3;
if (![30, 60, 99].includes(settings.roundTime)) settings.roundTime = 60;
if (![3, 5, 10].includes(settings.kills)) settings.kills = 5;
// 'custom' = the aircraft from the Design Aircraft screen.
for (const k of ['craft', 'craft2']) if (!CRAFTS[settings[k]] && settings[k] !== 'custom') settings[k] = 'plane';
// arena: 'platform' (no walls: knock them off the edge for a RING OUT) or 'barrier'.
if (!['platform', 'barrier'].includes(settings.arena)) settings.arena = 'platform';
// foes (Boxing, 2 Players vs CPU): 'crew' = the whole CPU roster, 'boss' = one big CPU boss.
if (!['crew', 'boss'].includes(settings.foes)) settings.foes = 'crew';
// Dungeon: 1 hero, or 2 heroes playing together.
if (![1, 2].includes(settings.dgPlayers)) settings.dgPlayers = 1;
// Mega Mix: 1 player, or 2 players together (split screen).
if (![1, 2].includes(settings.worldPlayers)) settings.worldPlayers = 1;
if (typeof settings.netName !== 'string' || !settings.netName.trim()) settings.netName = 'Player';   // your name in online games (net.js)
// Mega Mix: what each player starts with ('jet' or 'quad').
for (const k of ['worldCraft', 'worldCraft2']) if (!WORLD_CRAFTS.includes(settings[k])) settings[k] = 'jet';
settings.worldMap = mapOf(settings.worldMap);   // which ready-made Mega Mix world (game/maps.js)
// Army: which of the four guns you start with.
if (!GUNS[settings.armyGun]) settings.armyGun = 'classic';
// Army: 1 sniper, or 2 snipers playing together (split screen).
if (![1, 2].includes(settings.armyPlayers)) settings.armyPlayers = 1;
// Sky Beds: 1 player, or 2 players together on the blue team (split screen).
if (![1, 2].includes(settings.bedsPlayers)) settings.bedsPlayers = 1;
const saveSettings = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
// Mega Mix add-ons (game/addons.js): which are on, and your own ones
loadAddons(settings.addons, (a) => { settings.addons = a; saveSettings(); });
const cycle = (arr, cur, d) => arr[(arr.indexOf(cur) + d + arr.length) % arr.length];
// -1 is your custom fighter; 0..n are the roster.
const fighterDef = (i) => (i === -1 ? customDef() : OPPONENTS[i]);
const FIGHTER_CHOICES = [-1, ...OPPONENTS.map((_, i) => i)];
const twoHumans = () => settings.mode !== '1vCPU';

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

// screen: which screen is showing. menu: on the title screen, 'pick' (choose a
// game) or that game's menu ('boxing' / 'air'). match: the boxing match (or the
// title demo). air / sky: the airplane game and its scene (or the menu's demo).
// dungeon / dscene: the same for the Dungeon game; army / ascene for Army.
// world / wscene: the Mega Mix world. mission: while a Mega Mix landmark's game
// is being played, which one ('boxing' / 'air' / 'dungeon' / 'army'); its end
// goes back to the world instead of that game's menus.
const app = { screen: 'title', menu: 'pick', match: null, mode: '1vCPU', cams: { 1: 'fight', 2: 'side' }, resultT: 0, air: null, sky: null, dungeon: null, dscene: null, army: null, ascene: null, beds: null, bscene: null, world: null, wscene: null, mission: null };
Object.defineProperty(app, 'camMode', {
  get() { return this.cams[app.mode === '1vCPU' ? 1 : 2]; },
  set(v) { this.cams[app.mode === '1vCPU' ? 1 : 2] = v; },
});

// Boxing is always Blocky. The Graphics setting only applies to Airplanes (its
// menu, the flight and its pause/result screens).
const inAir = () => app.screen.startsWith('air') || (app.screen === 'title' && app.menu === 'air');
const wantedTier = () => (inAir() ? settings.graphics : 'blocky');

let renderer, rendererTier = null;
function createRenderer() {
  const tier = wantedTier();
  // Each tier gets a fresh canvas, so WebGL state never leaks between them.
  const old = document.getElementById('game');
  const canvas = document.createElement('canvas');
  canvas.id = 'game';
  old.replaceWith(canvas);
  if (renderer) { renderer.dispose(); renderer = null; }
  try {
    renderer = new RENDERERS[tier](canvas);
    rendererTier = tier;
  } catch (err) {
    // Weaker devices: fall back to the next simpler tier instead of failing.
    const next = GRAPHICS[GRAPHICS.indexOf(tier) + 1];
    if (next) {
      console.warn(`${tier} graphics failed; using ${next}`, err);
      settings.graphics = next;
      return createRenderer();
    }
    document.getElementById('fatal').classList.remove('hidden');
    throw err;
  }
  applyResolution();
  if (app.match) { renderer.setFighters(...app.match.f); renderer.setArena(app.match.arena); }
  // The sky draws through the tier's WebGL renderer, so rebuild it too.
  if (app.air) {
    if (app.sky) app.sky.dispose();
    app.sky = new SkyScene(renderer, app.air);
    if (!app.air.demo) airUI.start(app.air, app.sky, app.airNames);
  }
  if (app.dungeon) {
    if (app.dscene) app.dscene.dispose();
    app.dscene = new DungeonScene(renderer, app.dungeon);
    if (!app.dungeon.demo) dungeonUI.start(app.dungeon, app.dscene);
  }
  if (app.army) {
    if (app.ascene) app.ascene.dispose();
    app.ascene = new ArmyScene(renderer, app.army);
    if (!app.army.demo) armyUI.start(app.army, app.ascene);
  }
  if (app.beds) {
    if (app.bscene) app.bscene.dispose();
    app.bscene = new BedsScene(renderer, app.beds);
    if (!app.beds.demo) bedsUI.start(app.beds, app.bscene);
  }
  if (app.world && app.wscene) {
    app.wscene.dispose();
    app.wscene = new WorldScene(renderer, app.world);
    if (!app.world.demo) worldUI.start(app.world, app.wscene);
  }
}

function setGraphics(dir) {
  settings.graphics = cycle(GRAPHICS, settings.graphics, dir);
  saveSettings();
  createRenderer();
}
// Swap renderers when moving between Boxing and Airplanes.
function syncTier() { if (rendererTier !== wantedTier()) createRenderer(); }
const human = new HumanController(input);               // 1 player: any device
const versus = [new HumanController(input, 0), new HumanController(input, 1)]; // 2 players
const cpu = () => new AIController(CPU_LEVEL);

// The CPU boss in 2 Players vs Boss: bigger, heavier, and much more health.
// Tuning: poise = stagger time when hit; weight = extra heft on top of size
// (harder to knock off a platform).
const BOSS_HP = 1.9, BOSS_POWER = 1.12, BOSS_SCALE = 1.22, BOSS_POISE = 0.6, BOSS_WEIGHT = 2;
const bossFight = () => app.mode === '2vCPU' && settings.foes === 'boss';

// ================================================================== BOXING
// A CPU boxer: the roster fighter, hitting softer. `twin` renames a mirror match.
const cpuDef = (def, twin = false) => ({
  ...def, power: (def.power || 1) * CPU_POWER,
  ...(twin ? { name: `${def.name} II`, colors: { ...def.colors, trunks: 0x1a1a1a, gloves: 0xd8a400 } } : {}),
});

function makeMatch(demo) {
  let fighters, controllers, teams = null;
  const mode = demo ? 'demo' : app.mode;
  if (mode === 'demo') {
    // Any two different fighters, sometimes including yours.
    const pool = [...FIGHTER_CHOICES].sort(() => Math.random() - 0.5);
    fighters = [new Fighter(fighterDef(pool[0])), new Fighter(fighterDef(pool[1]))];
    controllers = [new AIController('normal'), new AIController('normal')];
  } else if (mode === '1vCPU') {
    const opp = settings.opponent;
    fighters = [new Fighter(fighterDef(settings.fighter)), new Fighter(cpuDef(OPPONENTS[opp], settings.fighter === opp))];
    controllers = [human, cpu()];
  } else if (mode === '1v1') {
    const same = settings.fighter === settings.fighter2;
    const b = fighterDef(settings.fighter2);
    fighters = [new Fighter(fighterDef(settings.fighter)), new Fighter(same ? { ...b, name: `${b.name} II`, colors: { ...b.colors, trunks: 0x1a1a1a, gloves: 0xd8a400 } } : b)];
    controllers = versus;
  } else if (settings.foes === 'boss') {
    // 2 players vs one big CPU boss: [P1, boss, P2], teams [0, 1, 0].
    const p1 = new Fighter(fighterDef(settings.fighter));
    const p2def = fighterDef(settings.fighter2);
    const p2 = new Fighter(settings.fighter2 === settings.fighter ? { ...p2def, name: `${p2def.name} II`, colors: { ...p2def.colors, trunks: 0x10a0a0, gloves: 0x10a0a0 } } : p2def);
    const bDef = cpuDef(OPPONENTS[settings.opponent]);
    const boss = new Fighter({
      ...bDef, name: `BOSS ${bDef.name}`, maxHp: 140 * BOSS_HP, scale: BOSS_SCALE, poise: BOSS_POISE, weight: BOSS_WEIGHT,
      power: (bDef.power || 1) * BOSS_POWER,
    });
    fighters = [p1, boss, p2];
    teams = [0, 1, 0];
    controllers = [versus[0], cpu(), versus[1]];
  } else {
    // 2 players vs the whole roster. Order [P1, CPU, P2, CPU, CPU] keeps f[0] and
    // f[1] opponents (the HUD's two sides and the camera use them).
    const p1 = new Fighter(fighterDef(settings.fighter));
    const p2def = fighterDef(settings.fighter2);
    const p2 = new Fighter(settings.fighter2 === settings.fighter ? { ...p2def, name: `${p2def.name} II`, colors: { ...p2def.colors, trunks: 0x10a0a0, gloves: 0x10a0a0 } } : p2def);
    const cpus = OPPONENTS.slice(0, TEAM_CPUS.boxing).map((d, i) => new Fighter(cpuDef(d, i === settings.fighter || i === settings.fighter2)));
    fighters = [p1, cpus[0], p2, cpus[1], cpus[2]];
    teams = [0, 1, 0, 1, 1];
    controllers = [versus[0], cpu(), versus[1], cpu(), cpu()];
  }
  const m = new Match({
    fighters, controllers, teams, arena: settings.arena,
    rounds: demo ? 3 : app.mission ? 1 : settings.rounds,
    roundTime: demo ? 45 : settings.roundTime,
    demo,
  });
  renderer.setFighters(...fighters);
  renderer.setArena(m.arena);
  m.on((e) => renderer.effect(e));
  if (!demo) {
    m.on(onMatchEvent);
    ui.setNames(m, sideLabels(m));
  }
  m.start();
  return m;
}

// What each HUD side is called: a fighter's name in 1-on-1, the team in team fights.
function sideLabels(m) {
  if (app.mode === '2vCPU') return ['PLAYERS', m.handicap ? m.f[1].name : 'CPUs'];
  if (app.mode === '1v1') return [`P1 · ${m.f[0].name}`, `${m.f[1].name} · P2`];
  return [m.f[0].name, m.f[1].name];
}
const teamTitle = (m, team) => (app.mode === '2vCPU' && !(m.handicap && team === 1) ? ['PLAYERS', 'CPUs'][team] : m.members(team)[0].name.toUpperCase());
const pluralTeam = (m, team) => app.mode === '2vCPU' && !(m.handicap && team === 1);

function onMatchEvent(e, m) {
  const side = (f) => m.teamOf(f); // 0 = left HUD, 1 = right
  // Rumble the controller of whoever drives fighter f (only humans have one).
  const feel = (f, strong, weak, ms) => {
    const c = m.c[m.indexOf(f)];
    if (c && c.isHuman) input.rumble(strong, weak, ms, c.slot);
  };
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
      if (m.c[m.indexOf(e.fighter)].isHuman) {
        ui.popup('POWER READY!', side(e.fighter), 'counter');
        sound.powerReady();
        feel(e.fighter, 0.15, 0.5, 120);
      }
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
      // Knocked off the platform. The last one off a side also gets a 'ko' (below).
      sound.whoosh();
      sound.cheer(e.final ? 2 : 1.2);
      if (!e.final) {
        ui.popup('RING OUT!', side(e.fighter), 'counter');
        feel(e.fighter, 1, 0.6, 500);
      }
      break;
    case 'whiff': sound.whoosh(); break;
    case 'slipped':
      sound.whoosh();
      ui.popup('SLIP!', side(e.defender));
      break;
    case 'tenSeconds': ui.popup('10 SECONDS', 2); break;
    case 'down':
      // A team fight: one fighter is out, but their side fights on.
      if (e.ringOut) break; // 'ringOut' already showed it
      ui.popup(`${e.fighter.name.toUpperCase()} IS DOWN!`, side(e.fighter), 'counter');
      sound.cheer(1.3);
      feel(e.fighter, 1, 1, 450);
      setTimeout(() => feel(e.fighter, 0.8, 0.5, 400), 900);
      feel(e.by, 0.2, 0.4, 200);
      break;
    case 'ko':
      ui.flash(e.ringOut ? 'RING OUT!' : 'K.O.!', e.perfect ? 'PERFECT!' : '', 2300, 'ko');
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
      const score = `${e.wins[0]} – ${e.wins[1]}`;
      const who = e.team >= 0 ? teamTitle(m, e.team) : '';
      const s = e.team >= 0 && pluralTeam(m, e.team) ? '' : 'S';
      const title = e.team < 0 ? 'DRAW ROUND' : e.matchOver ? `${who} WIN${s}!` : `${who} TAKE${s} ROUND ${e.round}`;
      const how = e.how === 'Ring Out' ? 'Ring out · ' : '';
      ui.flash(title, e.perfect ? `Perfect! · ${how}${score}` : how + score, 2700);
      if (e.team >= 0) sound.cheer(1.2);
      break;
    }
    case 'over':
      if (!e.result.winner) ui.flash('DRAW', `Rounds ${e.result.detail}`, 2800);
      app.resultT = 1.5;
      break;
  }
}

// ================================================================== AIRPLANES
const airUI = new AirUI({
  ui, sound, input,
  actions: { resume: () => goto('air'), retry: () => startAir(), quit: () => toMenu('air') },
});

function airPilots() {
  const p1 = fighterDef(settings.fighter).name;
  if (app.mode === '1vCPU') {
    return { names: ['YOU', 'CPU'], pilots: [
      { team: 0, name: p1, kind: 'human', slot: null, craft: craftFor('craft') },
      { team: 1, name: 'CPU', kind: 'cpu' },
    ] };
  }
  if (app.mode === '1v1') {
    return { names: ['P1', 'P2'], pilots: [
      { team: 0, name: `P1 · ${p1}`, kind: 'human', slot: 0, craft: craftFor('craft') },
      { team: 1, name: `P2 · ${fighterDef(settings.fighter2).name}`, kind: 'human', slot: 1, craft: craftFor('craft2') },
    ] };
  }
  const reds = [0xe0402a, 0xe07a20, 0xc02a5a, 0xd8a400];
  return { names: ['PLAYERS', 'CPU'], pilots: [
    { team: 0, name: `P1 · ${p1}`, kind: 'human', slot: 0, craft: craftFor('craft') },
    { team: 0, name: `P2 · ${fighterDef(settings.fighter2).name}`, kind: 'human', slot: 1, color: 0x10b0a0, craft: craftFor('craft2') },
    ...reds.slice(0, TEAM_CPUS.air).map((color, i) => ({ team: 1, name: `CPU ${i + 1}`, kind: 'cpu', color, craft: CRAFT_IDS[i % CRAFT_IDS.length] })),
  ] };
}

// A stock craft id, or a craft built from your saved design.
const craftFor = (key) => (settings[key] === 'custom' ? buildCraft(loadDesign()) : settings[key]);

const airDesigner = new AirDesigner({
  setPreview: (game) => setAir(game),
  onDone: () => {
    settings.craft = 'custom'; // you built it, so fly it
    saveSettings();
    toMenu('air');
  },
});

function setAir(game) {
  if (app.sky) app.sky.dispose();
  app.air = game;
  app.sky = game ? new SkyScene(renderer, game) : null;
}

function startAir() {
  sound.unlock();
  ui.clearBanner();
  setArmy(null);
  setBeds(null);
  app.mode = app.mission ? missionMode() : settings.mode;
  const { names, pilots } = airPilots();
  app.airNames = names;
  // No time limit: the fight goes on until a side reaches the shoot-down target.
  const game = new AirGame({ pilots, input, killsToWin: app.mission ? 3 : settings.kills });
  game.on((e, g) => airUI.onEvent(e, g));
  setAir(game);
  airUI.start(game, app.sky, names);
  app.resultT = 2.8;
  game.start();
  goto('air');
}

// Background for the Airplanes menu: four CPUs having a friendly scrap.
function airDemo() {
  const pilots = [0, 1, 0, 1].map((team, i) => ({ team, name: `CPU ${i + 1}`, kind: 'cpu', craft: ['plane', 'quad', 'rocket', 'plane'][i] }));
  const g = new AirGame({ pilots, killsToWin: 999, timeLimit: 99999, demo: true });
  setAir(g);
  g.start();
}

// ================================================================== DUNGEON
const dungeonUI = new DungeonUI({
  ui, sound, input,
  actions: { resume: () => goto('dungeon'), retry: () => startDungeon(), quit: () => toMenu('dungeon') },
});

function setDungeon(game) {
  if (app.dscene) app.dscene.dispose();
  app.dungeon = game;
  app.dscene = game ? new DungeonScene(renderer, game) : null;
}

function startDungeon() {
  sound.unlock();
  ui.clearBanner();
  setAir(null);
  setArmy(null);
  setBeds(null);
  app.match = null;
  const players = app.mission ? app.world.heroes.length : settings.dgPlayers;
  app.mode = players === 2 ? '1v1' : '1vCPU'; // who plays on what (input slots)
  const info = app.mission && app.missionInfo || {};
  const level = info.level || 'crypt';
  // From Mega Mix: you keep your own weapons, ammo and health down there, and
  // the dungeons under army camps are full of Red Army soldiers.
  const loadout = app.mission ? app.world.heroes.map((h) => ({ melee: h.melee, ranged: h.ranged || 'sniper', arrows: h.arrows, hp: h.hp, maxHp: h.maxHp, fallback: 'sniper' })) : null;
  const game = new DungeonGame({ players, input, level, army: !!info.camp, loadout, gear: app.mission ? { melee: WORLD_MELEE, ranged: WORLD_RANGED } : null });
  game.on((e, g) => dungeonUI.onEvent(e, g));
  setDungeon(game);
  dungeonUI.start(game, app.dscene);
  app.resultT = 3;
  goto('dungeon');
  if (game.level.relic) ui.flash(game.level.name.toUpperCase(), `Fight to the end and take the ${game.level.relic.icon} ${game.level.relic.name}!`, 2600, 'fight');
  else if (game.army) ui.flash('THE BUNKER', `Fight through the soldiers and beat ${game.bossName.replace(/^The /, 'the ')}!`, 2400, 'fight');
  else ui.flash('THE DUNGEON', 'Clear every room and beat the Bone King!', 2400, 'fight');
}

// Background for the Dungeon menu: a CPU hero fighting through the rooms.
function dungeonDemo() {
  setDungeon(new DungeonGame({ demo: true }));
}

// ================================================================== ARMY
const nextGun = () => cycle(GUN_IDS, settings.armyGun, 1);
const armyUI = new ArmyUI({
  ui, sound, input,
  actions: {
    pause: () => { if (app.screen === 'army') goto('armyPause'); },
    resume: () => goto('army'), retry: () => startArmy(), quit: () => toMenu('army'),
    peekGun: nextGun,
    nextGun: () => { settings.armyGun = nextGun(); saveSettings(); startArmy(); },
  },
});

function setArmy(game) {
  if (app.ascene) app.ascene.dispose();
  app.army = game;
  app.ascene = game ? new ArmyScene(renderer, game) : null;
}

function startArmy() {
  sound.unlock();
  ui.clearBanner();
  setAir(null);
  setDungeon(null);
  app.match = null;
  // A Mega Mix mission brings everyone playing the world.
  const players = app.mission ? app.world.heroes.length : settings.armyPlayers;
  app.mode = players === 2 ? '1v1' : '1vCPU'; // who plays on what (input slots)
  const game = new ArmyGame({ input, mouse: armyUI.mouse, gun: settings.armyGun, players });
  game.on((e, g) => armyUI.onEvent(e, g));
  setArmy(game);
  armyUI.start(game, app.ascene);
  app.resultT = 3;
  goto('army');
  ui.flash('BATTLE STATIONS', players === 2 ? 'Snipe the red army together and protect your base!' : 'Snipe the red army and protect your base!', 2400, 'fight');
}

// Background for the Army menu: a CPU sniper covering the blue army.
function armyDemo() {
  setArmy(new ArmyGame({ demo: true, gun: settings.armyGun }));
}

// ================================================================== SKY BEDS
// Four teams on floating islands, a bed each (game/beds.js).
const bedsUI = new BedsUI({
  ui, sound, input,
  actions: {
    pause: () => { if (app.screen === 'beds') goto('bedsPause'); },
    resume: () => goto('beds'), retry: () => startBeds(), quit: () => toMenu('beds'),
    closeShop: () => goto('beds'),
  },
});
function setBeds(game) {
  if (app.bscene) app.bscene.dispose();
  app.beds = game;
  app.bscene = game ? new BedsScene(renderer, game) : null;
}

function startBeds() {
  sound.unlock();
  ui.clearBanner();
  setAir(null);
  setDungeon(null);
  setArmy(null);
  if (app.world && !app.world.demo) setWorld(null);
  app.match = null;
  const players = settings.bedsPlayers;
  app.mode = players === 2 ? '1v1' : '1vCPU';   // who plays on what (input slots)
  const game = new BedsGame({ input, players });
  game.on((e, g) => {
    bedsUI.onEvent(e, g);
    if (e.type === 'shopOpen' && app.screen === 'beds') { bedsUI.openShop(e.person); goto('bedsShop'); }
  });
  setBeds(game);
  bedsUI.start(game, app.bscene);
  app.resultT = 3;
  goto('beds');
  ui.flash('🛏️ SKY BEDS', players === 2 ? 'Protect your bed together and break the others!' : 'Protect your bed and break the others!', 2400, 'fight');
}

// Background for the Sky Beds menu: four CPU teams battling
function bedsDemo() { setBeds(new BedsGame({ demo: true })); }

// ================================================================== MEGA MIX
// One big world of islands. Its four landmarks start the real games above as
// missions; when a mission ends you're back in the world (with a trophy if you won).
// Cheat commands in Mega Mix (worldcmd.js): / or Enter opens the box
const commands = new Commands({ getWorld: () => app.world });
window.addEventListener('keydown', (e) => {
  if (app.screen !== 'world' || !app.world || app.world.demo || commands.isOpen || e.repeat || (app.net && app.net.isClient)) return;
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
  const cmdCtrl = e.metaKey && e.ctrlKey;   // Command + Control (Mac), pressed together in either order
  if (cmdCtrl || e.key === '/' || (e.key === 'Enter' && settings.worldPlayers !== 2)) { e.preventDefault(); commands.open('/'); }
});
const worldUI = new WorldUI({
  ui, sound, input,
  actions: { resume: () => goto('world'), commands: () => { goto('world'); commands.open(); }, addons: () => { worldUI.openAddons(); goto('worldTrade'); }, weapons: () => { worldUI.smith.open(app.world.locals[0], 'rack'); goto('worldTrade'); }, closeTrade: () => { if (app.screen === 'worldTrade') goto('world'); }, quit: () => { setWorld(null); toMenu('world'); } },
});

// A mission from a 2-player Mega Mix starts that game with both players on
// the same side ("2 Players vs CPUs").
const missionMode = () => (app.world && app.world.heroes.length > 1 ? '2vCPU' : '1vCPU');

function setWorldScene(on) {
  if (app.wscene) { app.wscene.dispose(); app.wscene = null; }
  if (on && app.world) app.wscene = new WorldScene(renderer, app.world);
}
function setWorld(world) {
  if (app.world && app.world !== world) saveWorld();   // quitting (or replacing) a game saves it
  if (app.net && app.net.w !== world) stopNet();       // ...and ends an online game
  app.world = world;
  setWorldScene(!!world);
}

// ------------------------------------------------------------------ saving
// Mega Mix saves itself (game/save.js, stored by savestore.js): every
// SAVE_EVERY seconds while you play, soon after anything big happens, and when
// you quit or close the window. "Continue Adventure" picks it back up. Each
// map (game/maps.js) has its own save.
const SAVE_EVERY = 15;
const SAVE_SOON = new Set(['chest', 'questStart', 'questDone', 'liberated', 'trophy', 'warWon', 'zoneSecured', 'swapCraft', 'landed', 'getOut', 'trade', 'boatOut', 'build', 'powerUnlocked', 'smelted', 'forged']);
const worldSaves = {};   // map id -> its saved game
const mapSave = () => worldSaves[settings.worldMap] || null;   // the save for the map picked on the menu
for (const id of MAP_IDS) loadSave(saveSlotFor(id)).then((s) => { worldSaves[id] = s; if (app.screen === 'title' && app.menu === 'world') syncTitleItems(); });
function saveWorld() {
  const w = app.world;
  if (!w || w.demo || w.noSave) return;
  worldSaves[w.map] = snapshot(w);
  writeSave(saveSlotFor(w.map), worldSaves[w.map]);
}
window.addEventListener('pagehide', saveWorld);
document.addEventListener('visibilitychange', () => { if (document.hidden) saveWorld(); });

// ------------------------------------------------------------------ dev shortcuts
// Only when the game is served from this computer or the home network
// (localhost, 127.x, 192.168.x, 10.x, 172.16-31.x, *.local, or a file). On the
// public site (GitHub Pages) these are hidden and do nothing, so the code can
// be pushed along with everything else.
const LOCAL_DEV = (() => {
  const h = location.hostname;
  return location.protocol === 'file:' || h === '' || h === 'localhost' || h === '::1' || h === '[::1]' || h.endsWith('.local')
    || /^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h);
})();

// Only the computer the game runs on (not the Xbox or anything else on the
// home network): opened at localhost / 127.x, or as a file.
const THIS_COMPUTER = (() => {
  const h = location.hostname;
  return location.protocol === 'file:' || h === '' || h === 'localhost' || h === '::1' || h === '[::1]' || /^127\./.test(h);
})();
// Test mode: infinite everything in Mega Mix, for trying things out. A setting
// you can only see (and that only works) on this computer. Test games are
// never saved, so your real adventure stays as it was.
const testMode = () => THIS_COMPUTER && !!settings.testMode;

// Skip the Mega Mix war: free every Red Army camp at once, which wins the war
// and starts peacetime (game/citizen.js).
function devSkipWar() {
  const w = app.world;
  if (!LOCAL_DEV || !w || w.demo || w.warWon) return;
  for (const id of CAMP_IDS) w.liberateCamp(id);
  w.winWar();
  ui.flash('🛠️ DEV: WAR SKIPPED', 'All camps freed. Peacetime! (local only)', 2400);
}
if (LOCAL_DEV) {
  // F9 in Mega Mix: skip the war
  window.addEventListener('keydown', (e) => { if (e.code === 'F9' && app.screen === 'world') { e.preventDefault(); devSkipWar(); } });
}

function startWorld(opts = {}) {
  sound.unlock();
  ui.clearBanner();
  setAir(null);
  setDungeon(null);
  setArmy(null);
  setBeds(null);
  app.match = null;
  const players = opts.host ? 1 : settings.worldPlayers;   // (online: one player on this screen, friends on theirs)
  app.mode = players === 2 ? '1v1' : '1vCPU';   // who plays on what (input slots)
  const world = new World({ input, players, crafts: [settings.worldCraft, settings.worldCraft2], map: settings.worldMap });
  world.war = new WarZones(world);   // the battles all over the countryside
  world.citizen = new Citizen(world);   // peacetime once the war is won: businesses and jobs
  // Continue a saved game, or start over (the old save is kept as a backup)
  if (opts.save) {
    restore(world, opts.save);
    // The vehicle picked on the menu wins over the one in the save
    [settings.worldCraft, settings.worldCraft2].forEach((c, i) => {
      if (world.jets[i] && world.crafts[i] !== c) { world.crafts[i] = c; world.jets[i] = world.newJet(i); }
    });
    world.jet = world.jets[0];
  }
  else if (mapSave() && !opts.skipWar) writeSave(saveSlotFor(settings.worldMap) + '-backup', mapSave());
  world.noSave = !!opts.skipWar;   // a dev shortcut game never replaces your real save
  if (testMode()) { world.testMode = true; world.noSave = true; world.topUp(); }
  app.saveT = 2;
  world.on((e, w) => {
    if (SAVE_SOON.has(e.type)) app.saveT = Math.min(app.saveT, 1);
    // Online: a friend's doings show on their screen, not here (net.js), and
    // nothing pops up over a mini-game you're playing meanwhile
    if (app.net && app.net.isHost && ((whoseEvent(e) || {}).remote || app.mission)) return;
    worldUI.onEvent(e, w);
    if (e.type === 'mission') startMission(e.kind, e);
    if (e.type === 'tradeOpen' && app.screen === 'world') { worldUI.openTrade(e.npc, e.hero); goto('worldTrade'); }
    if (e.type === 'smithOpen' && app.screen === 'world') { worldUI.smith.open(e.hero); goto('worldTrade'); }
    if (e.type === 'buildOpen' && app.screen === 'world') { worldUI.openBuild(e.hero); goto('worldTrade'); }
    if (e.type === 'warpOpen' && app.screen === 'world') { worldUI.openWarp(e.hero, e.from); goto('worldTrade'); }
    if (e.type === 'powersOpen' && app.screen === 'world') { worldUI.openPowers(e.hero); goto('worldTrade'); }
    // Teleport (game/orbs.js): the big map to pick a spot (from the powers menu, or /power teleport)
    if (e.type === 'teleportMapOpen' && (app.screen === 'world' || app.screen === 'worldTrade')) { worldUI.openTeleportMap(e.hero); if (app.screen === 'world') goto('worldTrade'); }
  });
  setWorld(world);
  if (opts.host) startHosting(world);
  worldUI.start(world, app.wscene);
  if (opts.skipWar) devSkipWar();
  goto('world');
  if (opts.host) return;   // (startHosting says how friends join)
  if (world.testMode) ui.flash('🧪 TEST MODE', 'Infinite everything · this game won\'t be saved', 2600, 'fight');
  else if (opts.save) ui.flash('🌍 WELCOME BACK', describe(opts.save), 2600, 'fight');
  else if (world.map !== 'classic') ui.flash(`${MAPS[world.map].icon} ${MAPS[world.map].name.toUpperCase()}`, 'Win the 4 trophies: 🥊 ✈️ ⚔️ 🎯', 2600, 'fight');
  else ui.flash('🌍 MEGA MIX', 'Win the 4 trophies: 🥊 ✈️ ⚔️ 🎯', 2600, 'fight');
}

// Background for the Mega Mix menu: the camera circles Home Island.
function worldDemo() { setWorld(new World({ demo: true, map: settings.worldMap })); }
// Pick another map on the menu: its save, and its world behind the menu
function pickMap(dir) {
  settings.worldMap = cycle(MAP_IDS, settings.worldMap, dir);
  saveSettings();
  syncTitleItems();
  if (app.screen === 'title' && app.menu === 'world') worldDemo();
}

// ------------------------------------------------------------------ online (net.js)
// Host: this computer runs the game and friends join it from their browsers,
// over Tailscale (a private network for you and your friends) or the home Wi-Fi.
// Join: this screen shows a friend's game and sends them your controls.
const netBadge = document.createElement('div');
netBadge.id = 'net-badge';
netBadge.className = 'hidden';
netBadge.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);top:8px;z-index:30;padding:4px 12px;border-radius:12px;background:rgba(10,20,40,0.72);color:#fff;font:600 13px system-ui,sans-serif;pointer-events:none;text-align:center;max-width:90vw';
document.body.appendChild(netBadge);
let netBadgeText = '';
function showNetBadge(text) {
  if (text === netBadgeText) return;
  netBadgeText = text;
  netBadge.innerHTML = text;
  netBadge.classList.toggle('hidden', !text);
}

// Where friends open the game: this computer's Tailscale (or home network) address
function joinLink(info) {
  const ip = info.tailscale || info.lan;
  return ip ? `http://${ip}:${info.port}/${info.key ? `?key=${encodeURIComponent(info.key)}` : ''}` : '';
}

function startHosting(world) {
  world.heroes[0].name = settings.netName;
  app.net = new NetHost(world, {
    onChange: (c = {}) => {
      if (c.joined) { ui.popup(`🌐 ${c.joined.name.toUpperCase()} JOINED THE GAME!`, 0); sound.bell(1); }
      if (c.left) ui.popup(`🌐 ${c.left.name.toUpperCase()} LEFT`, 0, 'counter');
    },
  });
  app.netInfo = null;
  fetch('api/netinfo', { cache: 'no-store' }).then((r) => r.json()).then((info) => {
    app.netInfo = info;
    const link = joinLink(info);
    ui.flash('🌐 ONLINE GAME', link ? `Friends open ${link} and pick 🌍 Mega Mix → 🌐 Join` : 'Friends open this game\'s address and pick 🌍 Mega Mix → 🌐 Join', 6000, 'fight');
  }).catch(() => ui.flash('🌐 ONLINE GAME', 'Friends pick 🌍 Mega Mix → 🌐 Join', 4000, 'fight'));
}

function stopNet() {
  const net = app.net;
  app.net = null;
  if (net) net.close();
  showNetBadge('');
}

function joinGame() {
  sound.unlock();
  stopNet();
  ui.flash('🌐 JOINING...', 'Looking for your friend\'s game', 2500);
  const net = new NetClient(settings.netName, {
    makeWorld: (map) => new World({ players: 1, map }),
    onWelcome: (w) => {
      if (app.net !== net) return;
      ui.clearBanner();
      setAir(null); setDungeon(null); setArmy(null); setBeds(null);
      app.match = null;
      app.mode = '1vCPU';
      setWorld(w);
      worldUI.start(w, app.wscene);
      goto('world');
      ui.flash('🌐 YOU\'RE IN!', `${net.name}, in ${net.hostName || 'your friend'}'s world`, 2600, 'fight');
    },
    onEvent: (e, mine) => {
      const w = app.world;
      if (app.net !== net || !w || w !== net.w) return;
      try {
        if (mine && HOST_ONLY.has(e.type)) { ui.popup('🔒 ONLY THE HOST CAN DO THAT IN AN ONLINE GAME (FOR NOW)', 0, 'counter'); return; }
        const who = whoseEvent(e);
        if (mine || !who) worldUI.onEvent(e, w);
        if (app.wscene && (mine || !who || FX.has(e.type))) app.wscene.effect(e);
      } catch (err) { console.warn('online event', e.type, err); }
    },
    onStatus: (st) => {
      if (app.net !== net) return;
      const playing = !!net.w && app.world === net.w;
      if (st === 'nohost') ui.flash('🌐 NO GAME TO JOIN', 'Ask your friend to pick 🌐 Host an online game first (on their computer)', 4000);
      else if (st === 'hostgone') ui.flash('🌐 GAME OVER', `${net.hostName || 'Your friend'} stopped hosting`, 3500);
      else if (st === 'closed') ui.flash('🌐 DISCONNECTED', 'Lost the connection to your friend\'s game', 3500);
      else return;
      stopNet();
      if (playing) { setWorld(null); toMenu('world'); }
    },
  });
  app.net = net;
}

// Each frame: hosting keeps the world going for your friends even while you're
// in a menu or a mini-game; joining sends your controls and moves everyone.
function netFrame(s, dt) {
  const net = app.net;
  if (!net) return;
  if (net.isHost) {
    const w = net.w, me = w.heroes[0], inWorld = app.screen === 'world';
    me.idle = !inWorld && !app.mission;
    me.away = !!app.mission;
    net.busy = !inWorld;
    if (!inWorld && app.world === w) { net.beforeUpdate(); w.update(dt); }
    net.update(dt);
    const link = app.netInfo ? joinLink(app.netInfo) : '';
    const names = [...net.friends.values()].map((f) => esc(f.name)).join(', ');
    showNetBadge(app.screen.startsWith('world') || app.mission
      ? `🌐 ${net.status === 'open' ? `Online · ${net.count ? `with ${names}` : 'waiting for friends'}` : net.status === 'closed' ? 'Offline: the game server stopped' : 'Starting...'}${link && !net.count ? ` · join at <b>${esc(link)}</b>` : ''}`
      : '');
  } else if (net.w && app.world === net.w) {
    if (app.screen !== 'world') net.frame({}, dt);   // (in my pause menu: standing still)
    showNetBadge(app.screen.startsWith('world')
      ? `🌐 In ${esc(net.hostName || 'your friend')}'s world${net.stale ? ' · ⚠️ waiting for the host...' : net.busy ? ` · ${esc(net.hostName || 'the host')} is in a menu or a mini-game` : ''}`
      : '');
  }
}

// info: extra details from the world (a camp dungeon has `level` and `camp`)
function startMission(kind, info = {}) {
  app.mission = kind;
  app.missionInfo = info;
  setWorldScene(false);
  if (kind === 'boxing') startFight();
  else if (kind === 'air') startAir();
  else if (kind === 'dungeon') startDungeon();
  else startArmy();
}

function endMission(won) {
  const kind = app.mission, info = app.missionInfo || {};
  // What you brought out of a camp's dungeon (its object), if anything
  if (app.dungeon && app.dungeon.result) info.relic = app.dungeon.result.relic;
  // Everything you carry comes back out with you: weapons, ammo, and gems as gold
  if (app.dungeon) {
    info.loadout = app.dungeon.heroes.map((h) => ({ melee: h.melee, ranged: h.ranged, arrows: h.arrows }));
    info.gems = app.dungeon.gems;
  }
  app.mission = null;
  app.missionInfo = null;
  ui.clearBanner();
  setAir(null);
  setDungeon(null);
  setArmy(null);
  setBeds(null);
  app.match = null;
  app.mode = app.world.heroes.length > 1 ? '1v1' : '1vCPU';
  setWorldScene(true);
  worldUI.start(app.world, app.wscene);
  goto('world');
  app.world.missionDone(kind, won, info);
}

// ================================================================== MENUS
const ROUNDS = [1, 3, 5];       // best of
const TIMES = [30, 60, 99];     // seconds
const KILLS = [3, 5, 10];

const moveTag = (def) => `<small>★ ${esc(cleanPower(def.powerMove).name)}</small>`;
const fighterItem = (label, key) => ({
  label: () => `${label()}: ${esc(fighterDef(settings[key]).name)} ${moveTag(fighterDef(settings[key]))}`,
  left: () => { settings[key] = cycle(FIGHTER_CHOICES, settings[key], -1); saveSettings(); },
  right: () => { settings[key] = cycle(FIGHTER_CHOICES, settings[key], 1); saveSettings(); },
});
const modeItem = {
  label: () => `Mode: ${MODE_LABELS[settings.mode]}`,
  left: () => { settings.mode = cycle(MODES, settings.mode, -1); saveSettings(); syncTitleItems(); },
  right: () => { settings.mode = cycle(MODES, settings.mode, 1); saveSettings(); syncTitleItems(); },
};
const CRAFT_CHOICES = [...CRAFT_IDS, 'custom'];
const craftLabel = (id) => (id === 'custom' ? `${esc(loadDesign().name)} <small>Your design</small>` : `${CRAFTS[id].label} <small>${CRAFTS[id].desc}</small>`);
const craftItem = (label, key) => ({
  label: () => `${label()}: ${craftLabel(settings[key])}`,
  left: () => { settings[key] = cycle(CRAFT_CHOICES, settings[key], -1); saveSettings(); },
  right: () => { settings[key] = cycle(CRAFT_CHOICES, settings[key], 1); saveSettings(); },
});
function setArena() {
  settings.arena = settings.arena === 'platform' ? 'barrier' : 'platform';
  saveSettings();
  // Show it right away in the menu's demo fight.
  if (app.screen === 'title' && app.match && app.match.demo) app.match = makeMatch(true);
}
const backItem = { label: '◀ Back to Games', action: () => openMenu('pick') };
const WORLD_CRAFT_LABELS = {
  jet: '✈️ Fighter Jet <small>Fast; needs a runway-length of flat ground to land</small>',
  quad: '🛸 Quadcopter <small>Slow; spins on the spot, lands straight down anywhere</small>',
  rocket: '🚀 Rocket <small>Very fast, turns wide; needs a long landing</small>',
  heli: '🚁 Helicopter <small>Hovers and lands straight down like the quadcopter, but faster</small>',
  car: '🚗 Car <small>Drives on land only: stick up to go, down to brake / reverse</small>',
  digger: '🚜 Excavator <small>Slow, on tracks: A scoops a hole down into a tunnel</small>',
  mech: '🤖 Battle Mech <small>A giant robot you ride: arm cannons, jump jets and a huge stomp</small>',
  dragon: '🐉 Dragon <small>Ride it anywhere, takes off and lands like a helicopter: breathes fire and spits fireballs</small>',
};
const worldCraftItem = (label, key) => ({
  label: () => `${label()}: ${WORLD_CRAFT_LABELS[settings[key]]}`,
  left: () => { settings[key] = cycle(WORLD_CRAFTS, settings[key], -1); saveSettings(); },
  right: () => { settings[key] = cycle(WORLD_CRAFTS, settings[key], 1); saveSettings(); },
});

// ------------------------------------------------------------------ add-ons
// Your own add-ons are .json files (game/addons.js says what goes in one)
const addonFile = document.createElement('input');
addonFile.type = 'file'; addonFile.accept = '.json,application/json'; addonFile.style.display = 'none';
document.body.appendChild(addonFile);
addonFile.addEventListener('change', async () => {
  const f = addonFile.files[0];
  addonFile.value = '';
  if (!f) return;
  try {
    if (f.size > 50000) throw new Error('That file is too big to be an add-on');
    const a = importAddon(await f.text());
    ui.flash(`${a.icon} ${a.name.toUpperCase()}`, 'Added, and switched on!', 2400, 'fight');
  } catch (err) { ui.flash('🧩 THAT DIDN\'T WORK', err.message, 3600); }
  if (app.screen === 'title' && app.menu === 'addons') syncAddonItems();
});
function exampleAddon() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(EXAMPLE, null, 2)], { type: 'application/json' }));
  a.download = 'my-addon.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function addonItems() {
  return [
    ...allAddons().map((a) => {
      const flip = () => { setAddon(a.id); };
      return { label: () => `${isOn(a.id) ? '🟢' : '⚪'} ${esc(a.icon)} ${esc(a.name)} <small>${esc(a.description)}</small>`, action: flip };
    }),
    { label: '📥 Add your own <small>(pick a .json file)</small>', action: () => addonFile.click() },
    { label: '📄 Get an example <small>(a .json file to change and add)</small>', action: exampleAddon },
    { show: () => customCount() > 0, label: () => `🗑️ Remove the ${customCount()} you added`, action: () => { removeCustom(); syncAddonItems(); } },
    { label: '◀ Back to Mega Mix', action: () => openMenu('world') },
  ];
}
function syncAddonItems() { MENUS.addons.items = addonItems(); const i = titleMenu.index; syncTitleItems(); titleMenu.index = Math.min(i, titleMenu.items.length - 1); titleMenu.render(); }

const MENUS = {
  addons: { heading: '🧩 ADD-ONS', items: [] },   // filled in each time it opens
  world: {
    heading: '🌍 MEGA MIX',
    items: [
      { show: () => !!mapSave(), label: () => `▶ Continue Adventure <small>(${describe(mapSave())})</small>`, action: () => startWorld({ save: mapSave() }) },
      { label: () => (mapSave() ? 'New Adventure <small>(starts over; your old save is kept as a backup)</small>' : 'Start Adventure'), action: () => startWorld() },
      { label: () => `🗺️ Map: ${MAPS[settings.worldMap].icon} ${MAPS[settings.worldMap].name} <small>${MAPS[settings.worldMap].blurb}</small>`,
        action: () => pickMap(1), left: () => pickMap(-1), right: () => pickMap(1) },
      { label: () => `🧩 Add-ons <small>(${onCount() ? `${onCount()} on` : 'change the rules and the look of your world'})</small>`, action: () => openMenu('addons') },
      // Online with friends anywhere (net.js): one of you hosts, the others join
      { label: () => `🌐 Host an online game <small>(${mapSave() ? 'your saved adventure' : 'a new adventure'}: friends join from their own computer)</small>`, action: () => startWorld({ save: mapSave(), host: true }) },
      { label: '🌐 Join a friend\'s game <small>(open your friend\'s link first)</small>', action: () => joinGame() },
      { label: () => `🏷️ Your online name: <b>${esc(settings.netName)}</b> <small>(change it)</small>`,
        action: () => editText('Your name', 12, () => settings.netName, (v) => { settings.netName = v || 'Player'; saveSettings(); }, () => syncTitleItems()) },
      // Local only (see LOCAL_DEV): start with the war already won
      { show: () => LOCAL_DEV, label: '🛠️ Dev: Skip the war → peacetime <small>(only on this computer / home network; F9 in game)</small>', action: () => startWorld({ skipWar: true }) },
      { label: () => (settings.worldPlayers === 2 ? 'Players: 2 (together, split screen)' : 'Players: 1'),
        left: () => { settings.worldPlayers = 3 - settings.worldPlayers; saveSettings(); syncTitleItems(); },
        right: () => { settings.worldPlayers = 3 - settings.worldPlayers; saveSettings(); syncTitleItems(); } },
      worldCraftItem(() => (settings.worldPlayers === 2 ? 'P1 Vehicle' : 'Vehicle'), 'worldCraft'),
      { show: () => settings.worldPlayers === 2, ...worldCraftItem(() => 'P2 Vehicle', 'worldCraft2') },
      { label: 'Starting weapon: 🎯 Sniper Rifle ∞' },
      // Only on this computer (see THIS_COMPUTER)
      { show: () => THIS_COMPUTER, label: () => `🧪 Test Mode: ${settings.testMode ? '<b>ON</b> <small>(infinite gold, ammo, health, bombs · not saved)</small>' : 'Off <small>(only on this computer)</small>'}`,
        action: () => { settings.testMode = !settings.testMode; saveSettings(); syncTitleItems(); },
        left: () => { settings.testMode = !settings.testMode; saveSettings(); syncTitleItems(); },
        right: () => { settings.testMode = !settings.testMode; saveSettings(); syncTitleItems(); } },
      backItem,
    ],
  },
  pick: {
    heading: 'GAME GALAXY',
    items: [
      { label: '🥊 Boxing', action: () => openMenu('boxing') },
      { label: '✈️ Airplanes', action: () => openMenu('air') },
      { label: '⚔️ Dungeon', action: () => openMenu('dungeon') },
      { label: '🎯 Army', action: () => openMenu('army') },
      { label: '🛏️ Sky Beds', action: () => openMenu('beds') },
      { label: '🌍 Mega Mix', action: () => openMenu('world') },
      { label: 'Controls', action: () => goto('controls') },
      // Embedded views (like VS Code's Simple Browser) don't allow fullscreen.
      ...(document.fullscreenEnabled ? [{ label: 'Toggle Fullscreen', action: toggleFullscreen }] : []),
    ],
  },
  boxing: {
    heading: '🥊 BOXING',
    items: [
      { label: 'Start Fight', action: startFight },
      modeItem,
      fighterItem(() => (twoHumans() ? 'P1 Fighter' : 'Fighter'), 'fighter'),
      { show: twoHumans, ...fighterItem(() => 'P2 Fighter', 'fighter2') },
      { show: () => settings.mode === '1vCPU',
        label: () => `Opponent: ${esc(OPPONENTS[settings.opponent].name)} ${moveTag(OPPONENTS[settings.opponent])}`,
        left: () => { settings.opponent = (settings.opponent + OPPONENTS.length - 1) % OPPONENTS.length; saveSettings(); },
        right: () => { settings.opponent = (settings.opponent + 1) % OPPONENTS.length; saveSettings(); } },
      { show: () => settings.mode === '2vCPU',
        label: () => (settings.foes === 'boss' ? 'Opponents: 1 Big CPU Boss' : `Opponents: ${OPPONENTS.map((o) => esc(o.name.split(' ')[0])).join(', ')} (CPU)`),
        left: () => { settings.foes = settings.foes === 'boss' ? 'crew' : 'boss'; saveSettings(); syncTitleItems(); },
        right: () => { settings.foes = settings.foes === 'boss' ? 'crew' : 'boss'; saveSettings(); syncTitleItems(); } },
      { show: () => settings.mode === '2vCPU' && settings.foes === 'boss',
        label: () => `Boss: ${esc(OPPONENTS[settings.opponent].name)} ${moveTag(OPPONENTS[settings.opponent])}`,
        left: () => { settings.opponent = (settings.opponent + OPPONENTS.length - 1) % OPPONENTS.length; saveSettings(); },
        right: () => { settings.opponent = (settings.opponent + 1) % OPPONENTS.length; saveSettings(); } },
      { label: () => `Arena: ${settings.arena === 'platform' ? 'Platform (ring-outs)' : 'Barrier (walled in)'}`, left: setArena, right: setArena },
      { label: 'Create Fighter', action: () => goto('create') },
      { label: () => (settings.rounds === 1 ? 'Rounds: 1' : `Rounds: Best of ${settings.rounds}`),
        left: () => { settings.rounds = cycle(ROUNDS, settings.rounds, -1); saveSettings(); },
        right: () => { settings.rounds = cycle(ROUNDS, settings.rounds, 1); saveSettings(); } },
      { label: () => `Round Time: ${settings.roundTime}s`,
        left: () => { settings.roundTime = cycle(TIMES, settings.roundTime, -1); saveSettings(); },
        right: () => { settings.roundTime = cycle(TIMES, settings.roundTime, 1); saveSettings(); } },
      backItem,
    ],
  },
  air: {
    heading: '✈️ AIRPLANES',
    items: [
      { label: 'Take Off!', action: startAir },
      modeItem,
      craftItem(() => (twoHumans() ? 'P1 Aircraft' : 'Aircraft'), 'craft'),
      { show: twoHumans, ...craftItem(() => 'P2 Aircraft', 'craft2') },
      { label: 'Design Aircraft', action: () => goto('airDesign') },
      { show: () => settings.mode === '2vCPU', label: () => `Opponents: ${TEAM_CPUS.air} CPU aircraft` },
      { label: () => `Shoot Downs to Win: ${settings.kills}`,
        left: () => { settings.kills = cycle(KILLS, settings.kills, -1); saveSettings(); },
        right: () => { settings.kills = cycle(KILLS, settings.kills, 1); saveSettings(); } },
      { label: () => `Graphics: ${settings.graphics.toUpperCase()}`, left: () => setGraphics(-1), right: () => setGraphics(1) },
      backItem,
    ],
  },
  dungeon: {
    heading: '⚔️ DUNGEON',
    items: [
      { label: 'Start Adventure', action: startDungeon },
      { label: () => (settings.dgPlayers === 2 ? 'Players: 2 (together)' : 'Players: 1'),
        left: () => { settings.dgPlayers = 3 - settings.dgPlayers; saveSettings(); },
        right: () => { settings.dgPlayers = 3 - settings.dgPlayers; saveSettings(); } },
      { label: '<small>6 rooms · 5 weapons · 3 bows · 6 kinds of monsters · 1 boss</small>' },
      backItem,
    ],
  },
  beds: {
    heading: '🛏️ SKY BEDS',
    items: [
      { label: 'Start Game', action: startBeds },
      { label: () => `Players: ${settings.bedsPlayers === 2 ? '2 (together on Blue, split screen)' : '1'}`,
        left: () => { settings.bedsPlayers = 3 - settings.bedsPlayers; saveSettings(); },
        right: () => { settings.bedsPlayers = 3 - settings.bedsPlayers; saveSettings(); } },
      { label: '<small>Four teams on floating islands, one bed each · collect iron, gold and gems · buy blocks to build bridges · break the other beds · knock people into the clouds · last team flying wins</small>' },
      backItem,
    ],
  },
  army: {
    heading: '🎯 ARMY',
    items: [
      { label: 'Start Battle', action: startArmy },
      { label: () => `Players: ${settings.armyPlayers === 2 ? '2 (together, split screen)' : '1'}`,
        left: () => { settings.armyPlayers = 3 - settings.armyPlayers; saveSettings(); },
        right: () => { settings.armyPlayers = 3 - settings.armyPlayers; saveSettings(); } },
      { label: () => `Gun: ${GUNS[settings.armyGun].icon} ${GUNS[settings.armyGun].name} <small>${GUNS[settings.armyGun].desc}</small>`,
        left: () => { settings.armyGun = cycle(GUN_IDS, settings.armyGun, -1); saveSettings(); },
        right: () => { settings.armyGun = cycle(GUN_IDS, settings.armyGun, 1); saveSettings(); } },
      { label: '<small>Snipers for the blue army · walk anywhere, or stay up on the tower · 5 waves · switch guns any time with LB / RB</small>' },
      backItem,
    ],
  },
};
const titleMenu = new Menu(document.getElementById('title-menu'), [], { onBack: () => { if (app.menu !== 'pick') openMenu(app.menu === 'addons' ? 'world' : 'pick'); } });
const visibleItems = () => MENUS[app.menu].items.filter((it) => !it.show || it.show());

function syncTitleItems() {
  const cur = titleMenu.items[titleMenu.index];
  titleMenu.items = visibleItems();
  titleMenu.index = Math.max(0, titleMenu.items.indexOf(cur));
  titleMenu.render();
}

// Switch the title screen between the game picker and a game's menu.
function openMenu(which) {
  const was = app.menu;
  app.menu = which;
  if (which === 'addons') MENUS.addons.items = addonItems();
  document.getElementById('title-heading').textContent = MENUS[which].heading;
  titleMenu.items = visibleItems();
  titleMenu.index = 0;
  titleMenu.render();
  // The Airplanes and Dungeon menus show their game behind them; the others show a boxing demo.
  if (which !== 'air' && was === 'air') setAir(null);
  if (which !== 'dungeon' && was === 'dungeon') setDungeon(null);
  if (which !== 'army' && was === 'army') setArmy(null);
  if (which !== 'beds' && was === 'beds') setBeds(null);
  const mega = (m) => m === 'world' || m === 'addons';   // both show the world behind them
  if (!mega(which) && mega(was)) setWorld(null);
  syncTier();
  if (which === 'air' && !app.air) airDemo();
  if (which === 'dungeon' && !app.dungeon) dungeonDemo();
  if (which === 'army' && !app.army) armyDemo();
  if (which === 'beds' && !app.beds) bedsDemo();
  if (which === 'world' && !app.world) worldDemo();
}

const pauseMenu = new Menu(document.getElementById('pause-menu'), [
  { label: 'Resume', action: resume },
  { label: () => `Camera: ${app.camMode === 'fight' ? 'Behind Fighter' : 'Broadcast'}`, action: () => { app.camMode = app.camMode === 'fight' ? 'side' : 'fight'; } },
  { label: 'Restart Fight', action: startFight },
  { label: 'Quit to Menu', action: () => toMenu('boxing') },
], { onBack: resume });

const RESULT_ITEMS = [
  { label: 'Rematch', action: startFight },
  { show: () => app.mode !== '2vCPU', label: () => (app.mode === '1v1' ? 'Next P2 Fighter' : 'Next Opponent'),
    action: () => {
      if (app.mode === '1v1') settings.fighter2 = cycle(FIGHTER_CHOICES, settings.fighter2, 1);
      else settings.opponent = (settings.opponent + 1) % OPPONENTS.length;
      saveSettings();
      startFight();
    } },
  { label: 'Menu', action: () => toMenu('boxing') },
];
const resultMenu = new Menu(document.getElementById('result-menu'), RESULT_ITEMS);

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

const colorItem = (label, key, palette) => ({
  label: () => `${label}: ${paletteName(palette, custom.colors[key])}${swatch(custom.colors[key])}`,
  left: () => { custom.colors[key] = pick(palette, custom.colors[key], -1); changed({ look: true }); },
  right: () => { custom.colors[key] = pick(palette, custom.colors[key], 1); changed({ look: true }); },
});
const statItem = (label, key) => ({
  label: () => `${label}: <span class="pips">${'●'.repeat(pm()[key])}${'○'.repeat(STAT_MAX - pm()[key])}</span>`,
  left: () => { if (pm()[key] > STAT_MIN) { pm()[key]--; changed(); } },
  right: () => { if (pm()[key] < STAT_MAX && pointsUsed(pm()) < STAT_BUDGET) { pm()[key]++; changed(); } },
});
const STYLE_KEYS = Object.keys(STYLES), ELEMENT_KEYS = Object.keys(ELEMENTS);

const createMenu = new Menu($('create-menu'), [
  { label: () => `Name: ${esc(custom.name)}`, action: () => editText('Fighter name', 16, () => custom.name, (v) => { custom.name = v || 'YOU'; }) },
  colorItem('Skin', 'skin', SKINS),
  colorItem('Hair', 'hair', HAIRS),
  // Saved as 'trunks' / 'gloves' (the original names) so existing fighters keep their colors.
  colorItem('Shorts', 'trunks', KIT),
  colorItem('Hand Wraps', 'gloves', KIT),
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
function editText(label, max, get, set, after = () => { changed(); createMenu.render(); }) {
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
    if (save) set(inp.value.trim().slice(0, max));
    inp.blur();
    after(save);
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
  toMenu('boxing');
}

// ------------------------------------------------------------------ screens
function goto(screen) {
  app.screen = screen;
  syncTier();
  ui.show({ title: 'title', controls: 'controls', create: 'create', paused: 'pause', result: 'result', fight: 'none',
    air: 'none', airPause: 'air-pause', airResult: 'air-result', airDesign: 'air-design',
    dungeon: 'none', dungeonPause: 'dg-pause', dungeonResult: 'dg-result',
    army: 'none', armyPause: 'ar-pause', armyResult: 'ar-result',
    beds: 'none', bedsPause: 'bd-pause', bedsResult: 'bd-result', bedsShop: 'bd-shop',
    world: 'none', worldPause: 'wd-pause', worldTrade: 'wd-trade' }[screen]);
  ui.showHud(screen === 'fight' || screen === 'paused');
  airUI.show(screen);
  dungeonUI.show(screen);
  armyUI.show(screen);
  bedsUI.show(screen);
  worldUI.show(screen);
  if (screen === 'airDesign') { ui.clearBanner(); airDesigner.open(); }
  if (screen === 'create') {
    ui.clearBanner();
    setAir(null);
    setDungeon(null);
    setArmy(null);
    setBeds(null);
  setBeds(null);
    startPreview();
    createMenu.index = 0;
    createMenu.render();
    updateCreateInfo();
  }
  if (screen === 'title') syncTitleItems();
  if (screen === 'paused') { pauseMenu.index = 0; pauseMenu.render(); }
  if (screen === 'result') {
    resultMenu.items = RESULT_ITEMS.filter((it) => !it.show || it.show());
    resultMenu.index = 0;
    resultMenu.render();
  }
}

function startFight() {
  sound.unlock();
  setAir(null);
  setDungeon(null);
  setArmy(null);
  setBeds(null);
  app.mode = app.mission ? missionMode() : settings.mode;
  app.match = makeMatch(false);
  app.resultT = 0;
  ui.clearBanner();
  goto('fight');
}

function resume() { goto('fight'); }

// Back to the title screen, on a game's menu (or the game picker).
function toMenu(which = 'pick') {
  // Quitting a Mega Mix mission goes back to the world, not the menus.
  if (app.mission) { endMission(false); return; }
  if (app.world && !app.world.demo && which !== 'world') setWorld(null);
  ui.clearBanner();
  app.mode = '1vCPU';
  setAir(null);
  setDungeon(null);
  setArmy(null);
  setBeds(null);
  app.match = makeMatch(true);
  goto('title');
  openMenu(which);
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else document.documentElement.requestFullscreen?.().catch(() => {});
}

// ------------------------------------------------------------------ pacing
// Keeps laptops cool and their batteries going:
// - at most ~60 frames a second (120 Hz screens would otherwise draw twice as
//   often for no visible gain), and 20 while another app has focus;
// - draw at most 1.5x the page's resolution (Retina is 2x: that's 44% fewer
//   pixels, hard to tell apart), and drop lower while frames are too slow,
//   coming back up when there's room again.
const DPR = window.devicePixelRatio || 1;
const RES_MAX = Math.min(DPR, 1.5), RES_MIN = Math.max(0.75, Math.min(DPR, 1.5) * 0.66);
// (72, not 60: a 60 Hz screen's frames arrive a hair early sometimes and must not be skipped)
const FRAME_MS = 1000 / 72, BACKGROUND_MS = 1000 / 20;
const pace = { res: RES_MAX, slow: 0, fast: 0, wait: 8, last: 0 };

function applyResolution() {
  const gl = renderer && renderer.renderer;
  if (!gl || Math.abs(gl.getPixelRatio() - pace.res) < 0.01) return;
  gl.setPixelRatio(pace.res);
  renderer.resize();   // the HD tier's composer and the scenes' filters follow the drawing size
}

// Called once per drawn frame with the time since the previous one.
function adjustResolution(ms) {
  if (ms > 250) return;                     // a hiccup (tab switch, loading), not a trend
  const sec = ms / 1000;
  if (ms > 22) { pace.slow += sec; pace.fast = 0; }           // under ~45 fps
  else if (ms < 18) { pace.fast += sec; pace.slow = Math.max(0, pace.slow - sec); }
  if (pace.slow > 1.5 && pace.res > RES_MIN) {
    pace.res = Math.max(RES_MIN, +(pace.res - 0.25).toFixed(2));
    pace.slow = pace.fast = 0;
    pace.wait = Math.min(120, pace.wait * 2);   // the faster res was too much: wait longer before retrying it
    applyResolution();
  } else if (pace.fast > pace.wait && pace.res < RES_MAX) {
    pace.res = Math.min(RES_MAX, +(pace.res + 0.25).toFixed(2));
    pace.fast = 0;
    applyResolution();
  }
}

createRenderer();

// ------------------------------------------------------------------ loop
let last = performance.now();
let padShown = null;

function frame(now) {
  requestAnimationFrame(frame);
  // Skip screen refreshes we don't need (see "pacing" above)
  const gap = now - last;
  if (gap < (document.hasFocus() ? FRAME_MS : BACKGROUND_MS)) return;
  if (document.hasFocus()) adjustResolution(gap);
  // Clamp: the first rAF timestamp can predate `last`, and a negative dt
  // would push the camera away and run physics backwards.
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
  last = now;
  // Mega Mix is first person: the arrows / right stick / mouse look around
  input.fpLook = app.screen === 'world' || app.screen === 'beds';
  if (!input.fpLook && document.pointerLockElement) document.exitPointerLock();
  const s = input.poll(dt);
  if (s.anyPress) sound.unlock();
  // With 2 players set up, show who plays on what (it changes as controllers connect).
  const playing = app.screen === 'fight' || (app.screen.startsWith('air') && app.screen !== 'airDesign') || app.screen.startsWith('dungeon') || app.screen.startsWith('army') || app.screen.startsWith('world');
  const showSlots = (playing && app.mode !== '1vCPU') || (twoHumans() && (app.screen === 'title' || app.screen === 'controls'));
  const padKey = input.padName + (input.gamepadBlocked ? '#blocked' : '') + (showSlots ? input.slotSummary : '');
  if (padShown !== padKey) { padShown = padKey; ui.setPad(input.padName, input.gamepadBlocked, showSlots ? input.slots.map((x) => x.label) : null); }
  updateFocusOverlay();
  if (app.world && !app.world.demo && app.screen === 'world' && (app.saveT -= dt) <= 0) { app.saveT = SAVE_EVERY; saveWorld(); }

  const m = app.match;
  netFrame(s, dt);
  switch (app.screen) {
    case 'title':
      titleMenu.handle(s);
      if (app.air) {
        app.air.update(dt);
      } else if (app.dungeon) {
        app.dungeon.update(dt);
        // Start the demo over when it finishes or gets stuck
        if (app.dungeon.phase !== 'play' || app.dungeon.time > 240) dungeonDemo();
      } else if (app.army) {
        app.army.update(dt);
        // Start the demo battle over when it's decided or has gone on a while
        if (app.army.over || app.army.time > 240) armyDemo();
      } else if (app.beds) {
        app.beds.update(dt);
        if (app.beds.over || app.beds.time > 240) bedsDemo();
      } else if (app.world) {
        app.world.update(dt);
      } else if (m) {
        m.update(dt);
        if (m.phase === 'over' && m.phaseT > 4) app.match = makeMatch(true);
      }
      break;
    case 'controls':
      if (s.back || s.confirm) goto('title');
      if (app.air) app.air.update(dt); else if (app.dungeon) app.dungeon.update(dt); else if (app.army) app.army.update(dt); else if (app.beds) app.beds.update(dt); else if (app.world) app.world.update(dt); else m.update(dt);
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
        if (app.resultT <= 0) {
          if (app.mission) endMission(!!m.result && m.result.team === 0);
          else { ui.showResult(m, sideLabels(m), app.mode); goto('result'); }
        }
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
    case 'air':
      if (s.pause || s.disconnected) { goto('airPause'); break; }
      app.air.update(dt);
      if (app.air.phase === 'over') {
        app.resultT -= dt;
        if (app.resultT <= 0) {
          if (app.mission) endMission(!!app.air.result && app.air.result.team === 0);
          else { airUI.showResult(app.air); goto('airResult'); }
        }
      }
      break;
    case 'airPause':
      if (s.pause) { goto('air'); break; }
      airUI.pauseMenu.handle(s);
      break;
    case 'airResult':
      airUI.resultMenu.handle(s);
      if (app.air) app.air.update(dt);
      break;
    case 'airDesign':
      airDesigner.handle(s);
      if (app.screen === 'airDesign' && app.air) app.air.update(dt);
      break;
    case 'dungeon':
      if (s.pause || s.disconnected) { goto('dungeonPause'); break; }
      app.dungeon.update(dt);
      if (app.dungeon.phase !== 'play') {
        app.resultT -= dt;
        if (app.resultT <= 0) {
          if (app.mission) endMission(!!app.dungeon.result && app.dungeon.result.won);
          else { dungeonUI.showResult(app.dungeon); goto('dungeonResult'); }
        }
      }
      break;
    case 'dungeonPause':
      if (s.pause) { goto('dungeon'); break; }
      dungeonUI.pauseMenu.handle(s);
      break;
    case 'dungeonResult':
      dungeonUI.resultMenu.handle(s);
      if (app.dungeon) app.dungeon.update(dt);
      break;
    case 'army':
      if (s.pause || s.disconnected) { goto('armyPause'); break; }
      app.army.update(dt);
      if (app.army.over) {
        app.resultT -= dt;
        if (app.resultT <= 0) {
          if (app.mission) endMission(app.army.phase === 'won');
          else { armyUI.showResult(app.army); goto('armyResult'); }
        }
      }
      break;
    case 'armyPause':
      if (s.pause) { goto('army'); break; }
      armyUI.pauseMenu.handle(s);
      break;
    case 'armyResult':
      armyUI.resultMenu.handle(s);
      if (app.army) app.army.update(dt);
      break;
    case 'beds':
      if (s.pause || s.disconnected) { goto('bedsPause'); break; }
      app.beds.update(dt);
      if (app.beds.over) {
        app.resultT -= dt;
        if (app.resultT <= 0) { bedsUI.showResult(app.beds); goto('bedsResult'); }
      }
      break;
    case 'bedsPause':
      if (s.pause) { goto('beds'); break; }
      bedsUI.pauseMenu.handle(s);
      break;
    case 'bedsShop':
      // Shopping: the game waits
      if (s.pause || s.upper) { goto('beds'); break; }
      bedsUI.shopMenu.handle(s);
      break;
    case 'bedsResult':
      bedsUI.resultMenu.handle(s);
      if (app.beds) app.beds.update(dt);
      break;
    case 'world':
      if (s.pause || s.disconnected) { goto('worldPause'); break; }
      if (app.net && app.net.isClient) { app.net.frame(s, dt); break; }   // a friend's game: they run it (net.js)
      if (app.net) app.net.beforeUpdate();
      app.world.update(dt);
      break;
    case 'worldPause':
      if (s.pause) { goto('world'); break; }
      worldUI.pauseMenu.handle(s);
      break;
    case 'worldTrade':
      // Trading with a townsperson: the world waits (worldui.js tradeMenu)
      if (s.pause) { worldUI.closeTrade(); break; }
      if (worldUI.tpMap) worldUI.handleTeleportMap(s, dt);   // picking a spot to teleport to
      else if (worldUI.smith.game) worldUI.smith.handle(s, dt);   // smelting or hammering (smithui.js)
      else worldUI.tradeMenu.handle(s);
      break;
  }

  // Add-ons that change how Mega Mix looks (game/addons.js). Each graphics
  // tier makes a new canvas, so remember which one has it
  const cv = document.getElementById('game'), filter = app.wscene ? lookFilter() : '';
  if (app.filter !== filter || app.filterOn !== cv) { app.filter = filter; app.filterOn = cv; cv.style.filter = filter; }
  if (app.sky) {
    app.sky.render(app.screen === 'airPause' ? 0 : dt);
    if (app.screen === 'air' || app.screen === 'airPause') airUI.update();
    return;
  }
  if (app.dscene) {
    app.dscene.render(app.screen === 'dungeonPause' ? 0 : dt);
    if (app.screen === 'dungeon' || app.screen === 'dungeonPause') dungeonUI.update(dt);
    return;
  }
  if (app.ascene) {
    app.ascene.render(app.screen === 'armyPause' ? 0 : dt);
    if (app.screen === 'army' || app.screen === 'armyPause') armyUI.update(app.screen === 'armyPause' ? 0 : dt);
    return;
  }
  if (app.bscene) {
    app.bscene.render(app.screen === 'bedsPause' || app.screen === 'bedsShop' ? 0 : dt);
    if (app.screen === 'beds' || app.screen === 'bedsPause' || app.screen === 'bedsShop') bedsUI.update(app.screen === 'beds' ? dt : 0);
    return;
  }
  if (app.wscene) {
    app.wscene.render(app.screen === 'worldPause' || app.screen === 'worldTrade' ? 0 : dt);
    if (app.screen === 'world' || app.screen === 'worldPause' || app.screen === 'worldTrade') worldUI.update(dt);
    return;
  }
  const mode = app.screen === 'title' || app.screen === 'controls' ? 'orbit' : app.screen === 'create' ? 'side' : app.camMode;
  renderer.render(app.screen === 'paused' ? 0 : dt, { mode, match: app.match });
}

// ------------------------------------------------------------------ focus
// When the game is embedded (VS Code's Simple Browser, an iframe, etc.) keys go
// to the surrounding app until the game is clicked. Show a prompt until it has
// focus, and pause whenever focus leaves.
const focusEl = document.getElementById('focus-overlay');
let hadFocus = true;
function updateFocusOverlay() {
  const has = document.hasFocus();
  if (has !== hadFocus) {
    hadFocus = has;
    focusEl.classList.toggle('hidden', has);
    if (!has && app.screen === 'fight') goto('paused');
    if (!has && app.screen === 'air') goto('airPause');
    if (!has && app.screen === 'dungeon') goto('dungeonPause');
    if (!has && app.screen === 'army') goto('armyPause');
    if (!has && app.screen === 'world') goto('worldPause');
  }
}
focusEl.addEventListener('pointerdown', () => { window.focus(); focusEl.classList.add('hidden'); });
// Start audio directly inside a user gesture: embedded frames require it.
for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, () => sound.unlock());

// Dev shortcut: index.html?menu=dungeon (or boxing / air) opens that game's menu.
const startMenu = new URLSearchParams(location.search).get('menu');
toMenu(MENUS[startMenu] ? startMenu : 'pick');
// Dev shortcut: index.html?autostart jumps straight in. Values: (none) boxing vs CPU,
// 2 = boxing versus, team = boxing 2 vs CPUs, air / air2 / airteam = the same for planes,
// dungeon / dungeon2 = the dungeon with 1 or 2 heroes, army / army2 = the Army game.
// The mode applies to this visit only (not saved).
const auto = new URLSearchParams(location.search).get('autostart');
if (auto === 'army' || auto === 'army2') {
  settings.armyPlayers = auto === 'army2' ? 2 : 1;
  startArmy();
} else if (auto === 'world' || auto === 'world2') {
  settings.worldPlayers = auto === 'world2' ? 2 : 1;
  startWorld();
} else if (auto !== null && auto.startsWith('dungeon')) {
  settings.dgPlayers = auto === 'dungeon2' ? 2 : 1;
  startDungeon();
} else if (auto !== null) {
  const air = auto.startsWith('air');
  const kind = air ? auto.slice(3) : auto;
  settings.mode = kind === '2' ? '1v1' : kind === 'team' ? '2vCPU' : '1vCPU';
  if (air) startAir(); else startFight();
}
// Dev hook for automated tests: index.html?debug exposes the app state.
if (new URLSearchParams(location.search).has('debug')) window.dbg = { app, startMission, endMission, goto, startWorld, settings, openMenu, pickMap, startBeds, joinGame };
requestAnimationFrame(frame);

// Offline / installable app support (needs https or localhost)
if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
