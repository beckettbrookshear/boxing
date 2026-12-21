// Army: you're a sniper for an army of CPU soldiers (1 player, or 2 players
// together on a split screen). The red army attacks in waves (soldiers,
// heavies, then tanks); your blue soldiers march out and fight them on their
// own, and you pick enemies off. You start on the sniper tower and can walk
// anywhere: off the tower onto the battlefield, and back up its ladder.
// Enemies shoot at a sniper who comes in range; a sniper who goes down is
// back on the tower a few seconds later. Beat every wave to win. If too many
// enemies reach your base, you lose. Pure game logic, drawn by render/army.js.
//
// Controls (1 player, or a player with their own controller):
//   left stick / WASD                    walk         LT / right mouse / Space / Shift   scope (hold)
//   right stick / mouse / arrow keys     aim          B / K                              scope on/off
//   RT / A / J / left mouse              shoot        X / L / R                          reload
//   LB RB / Q E / mouse wheel            switch gun
//   Y / T / V / B                         enter or leave a nearby tank
// 2 players on one keyboard: left = WASD walk, mouse aim, F / click shoot,
// Space / right mouse scope, G scope on/off, R reload, Q E switch gun;
// right = arrows walk, I J K L aim, O / Enter shoot, U / right Shift scope,
// M scope on/off, H reload, , . switch gun.
import { KEYMAPS } from '../input.js';

// dmg: per hit; head: headshot multiplier; zoom: scope magnification;
// cd: time between shots; mag: shots before reloading; tank: damage multiplier
// against tanks; auto: hold to keep firing; pierce: goes through soldiers;
// blast: explosion radius.
export const GUNS = {
  classic: { name: 'Classic Sniper', icon: '🎯', desc: 'Strong and steady: 1 hit takes down a soldier', dmg: 100, head: 2, zoom: 4, cd: 1.0, mag: 5, reload: 2.3, tank: 1, kick: 1 },
  rapid:   { name: 'Rapid Marksman', icon: '⚡', desc: 'Hold to keep firing: 2 body hits, or 1 to the head', dmg: 55, head: 2, zoom: 2.6, cd: 0.22, mag: 12, reload: 2.0, tank: 0.8, auto: true, kick: 0.35 },
  thunder: { name: 'Thunder .50', icon: '💥', desc: 'Huge damage, shoots through a whole line of soldiers', dmg: 260, head: 1.5, zoom: 6, cd: 1.8, mag: 3, reload: 3.2, tank: 1.6, pierce: true, kick: 2 },
  boom:    { name: 'Boom Rifle', icon: '🧨', desc: 'Exploding shots hit everyone nearby', dmg: 90, head: 1.3, zoom: 3, cd: 1.4, mag: 4, reload: 2.8, tank: 1.2, blast: 3.6, kick: 1.4 },
};
export const GUN_IDS = Object.keys(GUNS);
export const TANK_CANNON = { name: 'Tank Cannon', dmg: 280, splash: 130, radius: 5, range: 180, reload: 2.4 };

// range: how far they shoot from; cd: time between shots; acc: chance to hit;
// r: body radius; baseDmg: damage to the base if they reach it.
export const UNITS = {
  rifle: { name: 'Soldier', hp: 100, speed: 2.3, range: 15, cd: [1.1, 1.8], acc: 0.32, dmg: 34, r: 0.35, baseDmg: 10 },
  heavy: { name: 'Heavy', hp: 190, speed: 1.6, range: 13, cd: [0.9, 1.4], acc: 0.3, dmg: 40, r: 0.42, scale: 1.18, baseDmg: 15 },
  tank:  { name: 'Tank', hp: 900, speed: 1.1, range: 24, cd: [3.2, 4.2], dmg: 90, splash: 2.6, r: 1.7, tank: true, baseDmg: 30 },
};

// The field runs along z: your base line at youZ, theirs at foeZ. The sniper
// tower stands behind your base, looking toward -z. SNIPER is where your eye
// is when standing on it; TOWER is its platform (center, half sizes, floor).
export const FIELD = { half: 20, youZ: 12, foeZ: -64 };
export const SNIPER = { x: 0, y: 9, z: 20 };
export const EYE = 1.6;
export const TOWER = { x: SNIPER.x, z: SNIPER.z + 0.7, hw: 2, hd: 1.5, floor: SNIPER.y - EYE };
// Where snipers can walk
export const BOUNDS = { x: FIELD.half + 6, zMin: FIELD.foeZ + 2, zMax: SNIPER.z + 8 };
const WALK = 4.2, CLIMB = 4, GRAVITY = 22;
export const DOWN_TIME = 5;
const SNIPER_HP = 100, REGEN_DELAY = 4, REGEN = 20;
export const SNIPER_LOOKS = [
  { name: 'P1', cloth: 0x3c64c8, dark: 0x24408a },
  { name: 'P2', cloth: 0x2aa0b4, dark: 0x1a6474 },
];
const SNIPER_DEF = { name: 'Sniper', r: 0.35 };
const TANK_DRIVE_SPEED = 6;
const TANK_TURN_SPEED = 1.25;
const TANK_INTERACT_RANGE = 4;
export const WAVES = 7;
const MAX_ALLIES = 7, ALLY_EVERY = 3.2, START_ALLIES = 4;
const HOLD_Z = FIELD.foeZ + 12; // your soldiers hold this line in front of the enemy fort
const INTRO = 2.5, WAVE_GAP = 3;
const PITCH_MIN = -1.2, PITCH_MAX = 0.6;

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };

// Which way the scope points for a given yaw (0 = straight down the field) and pitch.
export function aimDir(yaw, pitch) {
  return { x: Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) };
}

// Where a sniper's eye is.
export const eyeOf = (sn) => ({ x: sn.x, y: sn.y + EYE, z: sn.z });
const onTower = (x, z) => Math.abs(x - TOWER.x) <= TOWER.hw && Math.abs(z - TOWER.z) <= TOWER.hd;

// The yaw / pitch that points from `o` at a spot, and how far away it is.
function anglesTo(o, x, y, z) {
  const dx = x - o.x, dy = y - o.y, dz = z - o.z;
  const flat = Math.hypot(dx, dz);
  return { yaw: Math.atan2(dx, -dz), pitch: Math.atan2(dy, flat), dist: Math.hypot(flat, dy) };
}

// Wave n (1..WAVES): more soldiers each time, heavies from wave 2, tanks from wave 3.
function waveList(n) {
  const list = [];
  for (let i = 0; i < 2 + n * 2; i++) list.push('rifle');
  for (let i = 0; i < Math.min(n - 1, 5); i++) list.splice(Math.floor(Math.random() * list.length), 0, 'heavy');
  if (n >= 3) list.splice(Math.floor(list.length / 2), 0, 'tank');
  if (n >= 5) list.push('tank');
  if (n >= 7) list.push('tank');
  return list;
}

// Where a unit (or sniper) is aimed at (chest height).
const chestY = (u) => (u.y || 0) + (u.def.tank ? 0.9 : 1.05 * (u.def.scale || 1));

export class ArmyGame {
  // input: the shared Input (state for 1 player, players[] / slots[] for 2).
  // mouse: { dx, dy, left, right, pressed, wheel } (filled by armyui.js), or
  // null. gun: the starting gun. players: 1 or 2. demo: a CPU sniper plays by
  // itself (the menu background).
  constructor({ input = null, mouse = null, gun = 'classic', players = 1, demo = false } = {}) {
    this.input = input;
    this.mouse = mouse;
    this.demo = demo;
    this.listeners = [];
    this.nextId = 1;
    this.units = [];
    this.time = 0;
    this.phase = 'intro';   // intro -> play -> won / lost
    this.phaseT = 0;
    // [your base's health, how much of the whole enemy army is left], in %
    this.base = [100, 100];
    this.foesTotal = 0;
    for (let n = 1; n <= WAVES; n++) this.foesTotal += waveList(n).length;
    this.foesBeaten = 0;
    this.wave = 0;
    this.waves = WAVES;
    this.queue = [];
    this.spawnT = 0;
    this.allyT = ALLY_EVERY;
    this.gapT = 0;
    this.result = null;
    if (!GUNS[gun]) gun = 'classic';
    const n = demo ? 1 : players === 2 ? 2 : 1;
    this.snipers = [];
    for (let i = 0; i < n; i++) this.snipers.push(this.makeSniper(i, n > 1 ? i : null, gun));
    this.stats = { shots: 0, hits: 0, kills: 0, heads: 0, tanks: 0, longest: 0 };
    for (let i = 0; i < START_ALLIES; i++) {
      const u = this.spawn(0, 'rifle');
      u.z = FIELD.youZ - rand(2, 8);
    }
  }

  on(fn) { this.listeners.push(fn); }
  emit(type, data = {}) { const e = { type, ...data }; for (const f of this.listeners) f(e, this); }

  // Player 1's sniper (the only one with 1 player).
  get sniper() { return this.snipers[0]; }
  get gun() { return GUNS[this.sniper.gun]; }
  get playing() { return this.phase === 'play'; }
  get over() { return this.phase === 'won' || this.phase === 'lost'; }
  // Enemies still to beat this wave (on the field + still coming).
  get foesLeft() { return this.queue.length + this.units.filter((u) => u.team === 1 && u.alive).length; }

  update(dt) {
    if (!(dt > 0)) return;
    this.time += dt;
    this.phaseT += dt;
    if (this.phase === 'intro' && this.phaseT >= (this.demo ? 0.5 : INTRO)) { this.phase = 'play'; this.phaseT = 0; this.nextWave(); }
    for (const sn of this.snipers) this.updateSniper(sn, dt);
    if (this.phase === 'play') this.updateSpawns(dt);
    for (const u of this.units) this.updateUnit(u, dt);
    this.separate();
    this.units = this.units.filter((u) => !u.gone && (u.alive || u.deadT < 4));
    if (this.phase === 'play') this.checkEnd();
  }

  // ---------------------------------------------------------------- waves
  nextWave() {
    this.wave++;
    this.queue = waveList(this.wave);
    this.spawnT = 1;
    this.gapT = 0;
    this.emit('wave', { wave: this.wave, waves: this.waves, tanks: this.queue.filter((k) => k === 'tank').length });
  }

  updateSpawns(dt) {
    this.spawnT -= dt;
    if (this.queue.length && this.spawnT <= 0) {
      const kind = this.queue.shift();
      this.spawn(1, kind);
      if (kind === 'tank') this.emit('tankComing');
      this.spawnT = kind === 'tank' ? 3 : rand(1, 1.8);
    }
    if (!this.queue.length && !this.units.some((u) => u.team === 1 && u.alive) && this.wave < this.waves) {
      this.gapT += dt;
      if (this.gapT >= WAVE_GAP) this.nextWave();
    }
    // Reinforcements for your side
    this.allyT -= dt;
    const allies = this.units.filter((u) => u.team === 0 && u.alive).length;
    if (this.allyT <= 0 && allies < MAX_ALLIES) {
      this.spawn(0, this.wave >= 3 && Math.random() < 0.25 ? 'heavy' : 'rifle');
      this.allyT = ALLY_EVERY;
    }
  }

  checkEnd() {
    if (this.base[0] <= 0) return this.end(false);
    const cleared = this.wave >= this.waves && !this.queue.length && !this.units.some((u) => u.team === 1 && u.alive);
    if (cleared) this.end(true);
  }

  end(won) {
    if (this.demo) { this.phase = won ? 'won' : 'lost'; return; }
    this.phase = won ? 'won' : 'lost';
    this.phaseT = 0;
    this.result = {
      won, time: this.time, wave: this.wave, ...this.stats, base: this.base[0],
      players: this.snipers.map((sn) => ({ name: sn.name, gun: sn.gun, ...sn.stats })),
    };
    this.emit(won ? 'win' : 'lose');
  }

  // ---------------------------------------------------------------- units
  spawn(team, kind) {
    const def = UNITS[kind];
    const x = rand(-14, 14);
    const u = {
      id: this.nextId++, team, kind, def, x, lane: x,
      z: team === 1 ? FIELD.foeZ - rand(0, 3) : FIELD.youZ + rand(0, 2),
      hp: def.hp, maxHp: def.hp, alive: true, gone: false,
      cd: rand(...def.cd), rot: team === 1 ? 0 : Math.PI,
      walk: Math.random() * 6, moving: false, hurtT: 0, deadT: 0, fireT: 0, target: null,
    };
    this.units.push(u);
    return u;
  }

  // The nearest enemy in range. Red soldiers also go for snipers.
  nearestFoe(u, range) {
    let best = null, bd = range * range;
    const check = (o) => {
      if (o.team === u.team || !o.alive) return;
      const d = (o.x - u.x) ** 2 + (o.z - u.z) ** 2;
      if (d < bd) { bd = d; best = o; }
    };
    for (const o of this.units) check(o);
    if (u.team === 1) for (const sn of this.snipers) check(sn);
    return best;
  }

  updateUnit(u, dt) {
    u.hurtT = Math.max(0, u.hurtT - dt);
    u.fireT = Math.max(0, u.fireT - dt);
    if (!u.alive) { u.deadT += dt; return; }
    u.moving = false;
    if (this.phase === 'intro') return;
    if (this.over) {
      // The battle's over: the winners cheer (the renderer hops them), the rest stand still.
      u.target = null;
      return;
    }
    const d = u.def;
    const target = this.nearestFoe(u, d.range);
    u.target = target;
    if (target) {
      u.rot = Math.atan2(target.x - u.x, target.z - u.z);
      u.cd -= dt;
      if (u.cd <= 0) { u.cd = rand(...d.cd); this.unitFire(u, target); }
    } else if (u.team === 0 && u.z <= HOLD_Z) {
      // Reached the line in front of the enemy fort: hold it and wait for them.
      u.rot = Math.PI;
      u.cd = Math.min(u.cd, rand(0.3, 0.9));
    } else {
      // March toward the other base, drifting back to their lane.
      const vx = (u.lane - u.x) * 0.3, vz = (u.team === 0 ? -1 : 1) * d.speed;
      u.x += vx * dt;
      u.z += vz * dt;
      u.rot = Math.atan2(vx, vz);
      u.moving = true;
      u.walk += d.speed * dt * 2.4;
      u.cd = Math.min(u.cd, rand(0.3, 0.9)); // ready to shoot soon after spotting someone
    }
    // Reached the other side's base
    // An enemy got through to your base
    if (u.team === 1 && u.z > FIELD.youZ + 2) {
      u.gone = true;
      u.alive = false;
      this.base[0] = Math.max(0, this.base[0] - u.def.baseDmg);
      this.foeGone();
      this.emit('baseHit', { team: 0, hp: this.base[0], unit: u });
    }
  }

  // One fewer enemy in the whole army (beaten, or through to your base).
  foeGone() {
    this.foesBeaten++;
    this.base[1] = Math.max(0, Math.round(100 * (1 - this.foesBeaten / this.foesTotal)));
  }

  unitFire(u, t) {
    const d = u.def;
    u.fireT = 0.1;
    const s = d.scale || 1;
    const from = { x: u.x + Math.sin(u.rot) * (d.tank ? 2.4 : 0.6 * s), y: d.tank ? 1.35 : 1.2 * s, z: u.z + Math.cos(u.rot) * (d.tank ? 2.4 : 0.6 * s) };
    if (d.tank) {
      const at = { x: t.x + rand(-1.2, 1.2), y: 0, z: t.z + rand(-1.2, 1.2) };
      this.emit('tankFire', { unit: u, from, at });
      this.blast(at, d.splash, d.dmg, u.team, u);
      return;
    }
    const hit = Math.random() < d.acc;
    const to = hit ? { x: t.x, y: chestY(t), z: t.z } : { x: t.x + rand(-1.6, 1.6), y: rand(0, 1.8), z: t.z + rand(-1.6, 1.6) };
    this.emit('tracer', { from, to, team: u.team });
    if (hit) this.damage(t, d.dmg * (t.def.tank ? 0.15 : 1), u, false, to);
  }

  // Returns the damage done. by: the unit, or the sniper, that did it.
  damage(u, dmg, by, head, at) {
    if (!u.alive) return 0;
    dmg = Math.max(1, Math.round(dmg));
    if (u.isSniper) return this.hurtSniper(u, dmg);
    u.hp -= dmg;
    u.hurtT = 0.15;
    const shooter = by && by.isSniper ? by : null;
    const byYou = !!shooter;
    this.emit('hit', { target: u, dmg, head, byYou, by: shooter, at: at || { x: u.x, y: chestY(u), z: u.z } });
    if (u.hp <= 0) {
      u.hp = 0;
      u.alive = false;
      u.deadT = 0;
      if (u.team === 1) this.foeGone();
      if (byYou) {
        for (const st of [this.stats, shooter.stats]) {
          st.kills++;
          if (head) st.heads++;
          if (u.def.tank) st.tanks++;
        }
      }
      this.emit('kill', { target: u, head, byYou, by: shooter });
    }
    return dmg;
  }

  // A sniper is hit: down at 0 (back on the tower after DOWN_TIME).
  hurtSniper(sn, dmg) {
    if (this.demo || this.over) return 0;
    sn.hp = Math.max(0, sn.hp - dmg);
    sn.hurtT = 0.3;
    sn.calmT = REGEN_DELAY;
    this.emit('hurt', { sniper: sn, dmg });
    if (sn.hp <= 0) {
      sn.alive = false;
      sn.inTank = false;
      sn.downT = DOWN_TIME;
      sn.toggled = false;
      sn.reloadT = 0;
      sn.stats.downs++;
      this.emit('down', { sniper: sn });
    }
    return dmg;
  }

  // An explosion: hurts everyone on the other team nearby (less at the edge).
  // skip: a unit already hit directly. Returns how many it hit.
  blast(at, r, dmg, team, by, skip = null) {
    let n = 0;
    const byYou = by && by.isSniper;
    for (const u of this.units) {
      if (!u.alive || u.team === team || u === skip) continue;
      const d = Math.hypot(u.x - at.x, u.z - at.z) - (u.def.tank ? 1 : 0);
      if (d > r) continue;
      const mult = u.def.tank && byYou ? GUNS.boom.tank : u.def.tank ? 0.3 : 1;
      this.damage(u, dmg * (1 - 0.5 * Math.max(0, d) / r) * mult, by, false);
      n++;
    }
    // Enemy shells also hurt snipers standing on the ground nearby
    if (team === 1) {
      for (const sn of this.snipers) {
        if (!sn.alive || sn.y > 1.5) continue;
        const d = Math.hypot(sn.x - at.x, sn.z - at.z);
        if (d <= r) this.hurtSniper(sn, dmg * 0.5 * (1 - 0.5 * d / r));
      }
    }
    this.emit('explode', { at, r, by });
    return n;
  }

  // Keep units from standing inside each other.
  separate() {
    const list = this.units.filter((u) => u.alive);
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        const min = a.def.r + b.def.r + 0.15;
        const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
        if (d >= min || d < 1e-4) continue;
        const push = (min - d) / 2, nx = dx / d, nz = dz / d;
        // Tanks don't get shoved by soldiers
        const ka = a.def.tank && !b.def.tank ? 0 : b.def.tank && !a.def.tank ? 2 : 1;
        const kb = 2 - ka;
        a.x -= nx * push * ka; a.z -= nz * push * ka;
        b.x += nx * push * kb; b.z += nz * push * kb;
      }
    }
    for (const u of list) u.x = clamp(u.x, -FIELD.half, FIELD.half);
    // Snipers on the ground step around soldiers, tanks and each other.
    const ground = this.snipers.filter((sn) => sn.alive && sn.y < 0.5);
    for (const sn of ground) {
      for (const u of [...list, ...ground]) {
        if (u === sn) continue;
        const min = u.def.r + SNIPER_DEF.r + 0.1;
        const dx = sn.x - u.x, dz = sn.z - u.z, d = Math.hypot(dx, dz);
        if (d >= min || d < 1e-4) continue;
        const k = u.isSniper ? 0.5 : 1;
        sn.x += (dx / d) * (min - d) * k;
        sn.z += (dz / d) * (min - d) * k;
      }
    }
  }

  // ---------------------------------------------------------------- snipers
  // i: 0 / 1; slot: the input slot (2 players), or null (1 player).
  makeSniper(i, slot, gun) {
    const look = SNIPER_LOOKS[i];
    const x = SNIPER.x + (slot == null ? 0 : i ? 1 : -1);
    return {
      id: 's' + i, index: i, slot, isSniper: true, team: 0, def: SNIPER_DEF, name: look.name, look,
      x, y: TOWER.floor, z: SNIPER.z, vy: 0, moving: false, walk: 0, climbing: false,
      vehicle: { x: SNIPER.x + (slot == null ? 5 : i === 0 ? -5 : 5), z: SNIPER.z, yaw: 0, fireT: 0 },
      inTank: false, tankCD: 0,
      yaw: 0, pitch: -0.2, zoom: 1, zoomK: 0, gun, toggled: false, wasScoped: false,
      ammo: Object.fromEntries(GUN_IDS.map((g) => [g, GUNS[g].mag])), cd: 0, reloadT: 0, kick: 0,
      hp: SNIPER_HP, maxHp: SNIPER_HP, alive: true, downT: 0, hurtT: 0, calmT: 0,
      prevRT: false, prevY: false, prevKeys: new Set(),
      stats: { shots: 0, hits: 0, kills: 0, heads: 0, tanks: 0, longest: 0, downs: 0 },
    };
  }

  // Back on the tower, healed, after being down.
  respawn(sn) {
    Object.assign(sn, {
      x: SNIPER.x + (sn.slot == null ? 0 : sn.index ? 1 : -1), y: TOWER.floor, z: SNIPER.z, vy: 0,
      yaw: 0, pitch: -0.2, hp: sn.maxHp, alive: true, downT: 0, hurtT: 0, calmT: 0, toggled: false,
    });
    this.emit('respawn', { sniper: sn });
  }

  // Which keys and pads a sniper uses: 'full' (one player's whole keyboard),
  // 'left' / 'right' (two players sharing it), or 'pad' (their own controller).
  scheme(sn) {
    if (sn.slot == null) return 'full';
    const slot = this.input.slots[sn.slot];
    if (!slot || slot.pad) return 'pad';
    return slot.label === KEYMAPS.left.label ? 'left' : slot.label === KEYMAPS.right.label ? 'right' : 'full';
  }

  // Does this sniper aim with the mouse? (1 player, or the keyboard player.)
  usesMouse(sn) {
    if (!this.input) return false;
    const k = this.scheme(sn);
    return k === 'full' || k === 'left';
  }

  readControls(sn) {
    const inp = this.input;
    const c = { moveX: 0, moveY: 0, aimX: 0, aimY: 0, mdx: 0, mdy: 0, mouse: false, fire: false, fireHeld: false, zoomHeld: false, zoomToggle: false, reload: false, swap: 0, tankToggle: false };
    if (!inp) return c;
    const scheme = this.scheme(sn);
    const s = sn.slot == null ? inp.state : inp.players[sn.slot];
    const slot = sn.slot == null ? null : inp.slots[sn.slot];
    const pads = sn.slot == null ? inp.pads : slot && slot.pad ? [slot.pad] : [];
    const held = (code) => inp.keys.has(code);
    const edge = (code) => held(code) && !sn.prevKeys.has(code);
    const stick = (x, y) => {
      const mag = Math.hypot(x, y);
      if (mag <= 0.2) return [0, 0];
      const k = Math.min(1, (mag - 0.2) / 0.8) / mag;
      return [x * k, y * k];
    };

    // Controllers: left stick / D-pad walk, right stick aims, LT scope, RT shoot.
    let lt = false, rt = false, y = false;
    for (const p of pads) {
      const b = p.buttons, btn = (i) => !!(b[i] && (b[i].pressed || b[i].value > 0.35));
      lt = lt || btn(6);
      rt = rt || btn(7);
      y = y || btn(3);
      const [mx, my] = stick(p.axes[0] || 0, p.axes[1] || 0);
      c.moveX += mx + (btn(15) ? 1 : 0) - (btn(14) ? 1 : 0);
      c.moveY += -my + (btn(12) ? 1 : 0) - (btn(13) ? 1 : 0);
      const [ax, ay] = stick(p.axes[2] || 0, p.axes[3] || 0);
      c.aimX += ax;
      c.aimY -= ay;
    }
    const rtEdge = rt && !sn.prevRT;
    c.tankToggle = y && !sn.prevY;
    sn.prevRT = rt;
    sn.prevY = y;
    c.fire = rtEdge;
    c.fireHeld = rt;
    c.zoomHeld = lt;

    // Keyboard
    const keyAxis = (neg, pos) => (held(pos) ? 1 : 0) - (held(neg) ? 1 : 0);
    if (scheme === 'right') {
      c.moveX += keyAxis('ArrowLeft', 'ArrowRight');
      c.moveY += keyAxis('ArrowDown', 'ArrowUp');
      c.aimX += keyAxis('KeyJ', 'KeyL');
      c.aimY += keyAxis('KeyK', 'KeyI');
      c.fire = c.fire || edge('KeyO') || edge('Enter');
      c.fireHeld = c.fireHeld || held('KeyO') || held('Enter');
      c.zoomHeld = c.zoomHeld || held('KeyU') || held('ShiftRight');
      c.zoomToggle = edge('KeyM');
      c.reload = edge('KeyH');
      c.swap = edge('Period') ? 1 : edge('Comma') ? -1 : 0;
      c.tankToggle = c.tankToggle || edge('KeyB');
    } else {
      // full / left keyboard, or a controller (its buttons come through `s`)
      if (scheme !== 'pad') {
        c.moveX += keyAxis('KeyA', 'KeyD');
        c.moveY += keyAxis('KeyS', 'KeyW');
      }
      if (scheme === 'full') {
        c.aimX += keyAxis('ArrowLeft', 'ArrowRight');
        c.aimY += keyAxis('ArrowDown', 'ArrowUp');
        c.zoomHeld = c.zoomHeld || held('Space') || held('ShiftLeft') || held('ShiftRight');
        c.reload = held('KeyR') && !sn.prevKeys.has('KeyR');
        c.tankToggle = c.tankToggle || edge('KeyT');
      } else if (scheme === 'left') {
        c.tankToggle = c.tankToggle || edge('KeyV');
      }
      c.fire = c.fire || s.jab;
      c.fireHeld = c.fireHeld || s.fireHeld;
      c.zoomHeld = c.zoomHeld || (scheme === 'left' && s.block);
      c.zoomToggle = s.cross;
      c.reload = c.reload || s.hook;
      if (s.slipL) c.swap = -1;
      if (s.slipR) c.swap = 1;
    }
    sn.prevKeys = new Set(inp.keys);

    const m = this.mouse;
    if (m && this.usesMouse(sn)) {
      c.mdx = m.dx * 0.0022 / sn.zoom;
      c.mdy = -m.dy * 0.0022 / sn.zoom;
      c.mouse = m.dx !== 0 || m.dy !== 0;
      c.fire = c.fire || m.pressed;
      c.fireHeld = c.fireHeld || m.left;
      c.zoomHeld = c.zoomHeld || m.right;
      if (m.wheel) c.swap = Math.sign(m.wheel);
      m.dx = m.dy = m.wheel = 0;
      m.pressed = false;
    }
    const mm = Math.hypot(c.moveX, c.moveY);
    if (mm > 1) { c.moveX /= mm; c.moveY /= mm; }
    c.aimX = clamp(c.aimX, -1, 1);
    c.aimY = clamp(c.aimY, -1, 1);
    return c;
  }

  // The menu's CPU sniper: stays on the tower, picks the enemy closest to
  // your base, lines up and fires.
  cpuControls(sn, dt) {
    const c = { moveX: 0, moveY: 0, aimX: 0, aimY: 0, mdx: 0, mdy: 0, mouse: true, fire: false, fireHeld: false, zoomHeld: false, zoomToggle: false, reload: false, swap: 0 };
    this.cpuT = (this.cpuT ?? 2) - dt;
    let t = this.cpuTarget;
    if (!t || !t.alive) {
      t = null;
      for (const u of this.units) if (u.team === 1 && u.alive && (!t || u.z > t.z)) t = u;
      this.cpuTarget = t;
      this.cpuT = Math.max(this.cpuT, rand(1.2, 2.2));
    }
    if (!t) return c;
    const a = anglesTo(eyeOf(sn), t.x, chestY(t), t.z);
    const ey = angDiff(a.yaw, sn.yaw), ep = a.pitch - sn.pitch;
    const k = Math.min(1, dt * 3.5);
    c.mdx = ey * k;
    c.mdy = ep * k;
    c.zoomHeld = this.cpuT < 1;
    if (this.cpuT <= 0 && Math.hypot(ey, ep) < 0.006) { c.fire = true; this.cpuT = rand(1.4, 2.6); }
    return c;
  }

  // The enemy nearest a sniper's crosshair, within `cone` (scaled by how big
  // they look). Returns { u, ey, ep } (the turn needed to point at them) or null.
  nearCrosshair(sn, cone) {
    const eye = eyeOf(sn);
    let best = null, bo = Infinity;
    for (const u of this.units) {
      if (u.team !== 1 || !u.alive) continue;
      const a = anglesTo(eye, u.x, chestY(u), u.z);
      const ey = angDiff(a.yaw, sn.yaw), ep = a.pitch - sn.pitch;
      const off = Math.hypot(ey, ep) / (cone + u.def.r / a.dist);
      if (off < 1 && off < bo) { bo = off; best = { u, ey, ep }; }
    }
    return best;
  }

  // Walking, climbing the tower's ladder and falling off its edge.
  moveSniper(sn, c, dt) {
    const scoped = sn.zoomK > 0.5;
    const sp = WALK * (scoped ? 0.45 : 1);
    const fx = Math.sin(sn.yaw), fz = -Math.cos(sn.yaw);     // forward
    const rx = Math.cos(sn.yaw), rz = Math.sin(sn.yaw);      // right
    const wasUp = sn.y > TOWER.floor - 0.05;
    let x = sn.x + (fx * c.moveY + rx * c.moveX) * sp * dt;
    let z = sn.z + (fz * c.moveY + rz * c.moveX) * sp * dt;
    // The sandbags at the front of the platform stop you walking off that edge.
    if (wasUp && onTower(sn.x, sn.z) && z < TOWER.z - TOWER.hd + 0.25 && Math.abs(x - TOWER.x) <= TOWER.hw) z = Math.max(z, TOWER.z - TOWER.hd + 0.25);
    x = clamp(x, -BOUNDS.x, BOUNDS.x);
    z = clamp(z, BOUNDS.zMin, BOUNDS.zMax);
    sn.moving = Math.hypot(x - sn.x, z - sn.z) > 0.2 * dt;
    if (sn.moving) sn.walk += sp * dt * 2.4;
    sn.x = x;
    sn.z = z;
    const floor = onTower(x, z) ? TOWER.floor : 0;
    sn.climbing = false;
    if (sn.y < floor - 1e-3) {
      // Under the tower: up the ladder
      sn.y = Math.min(floor, sn.y + CLIMB * dt);
      sn.vy = 0;
      sn.climbing = true;
    } else if (sn.y > floor + 1e-3) {
      sn.vy -= GRAVITY * dt;
      sn.y += sn.vy * dt;
      if (sn.y <= floor) { sn.y = floor; sn.vy = 0; }
    } else {
      sn.y = floor;
      sn.vy = 0;
    }
  }

  toggleTank(sn) {
    if (sn.inTank) {
      sn.inTank = false;
      sn.tankCD = 0.35;
      this.emit('tank', { sniper: sn, entered: false });
      return;
    }
    if (Math.hypot(sn.x - sn.vehicle.x, sn.z - sn.vehicle.z) > TANK_INTERACT_RANGE) return;
    sn.inTank = true;
    sn.y = 0;
    sn.vehicle.fireT = 0;
    sn.cd = 0;
    sn.yaw = sn.vehicle.yaw;
    sn.pitch = -0.08;
    sn.tankCD = 0.35;
    this.emit('tank', { sniper: sn, entered: true });
  }

  moveTank(sn, c, dt) {
    const tank = sn.vehicle;
    sn.tankCD = Math.max(0, sn.tankCD - dt);
    if (c.tankToggle && sn.tankCD <= 0) this.toggleTank(sn);
    if (!sn.inTank) return;

    tank.yaw += c.moveX * TANK_TURN_SPEED * (c.moveY < 0 ? -1 : 1) * dt;
    const speed = TANK_DRIVE_SPEED * c.moveY * dt;
    tank.x = clamp(tank.x + Math.sin(tank.yaw) * speed, -BOUNDS.x, BOUNDS.x);
    tank.z = clamp(tank.z - Math.cos(tank.yaw) * speed, BOUNDS.zMin, BOUNDS.zMax);
    sn.x = tank.x;
    sn.y = 0;
    sn.z = tank.z;
    sn.moving = Math.abs(speed) > 0.01;
    sn.yaw = angDiff(sn.yaw + c.mdx + c.aimX * 1.8 * dt, 0);
    sn.pitch = clamp(sn.pitch + c.mdy + c.aimY * 1.35 * dt, PITCH_MIN, PITCH_MAX);
    sn.zoomK += ((c.zoomHeld || sn.toggled ? 1 : 0) - sn.zoomK) * Math.min(1, dt * 12);
    sn.zoom = 1 + 0.6 * sn.zoomK;
    sn.kick = Math.max(0, sn.kick - dt * 2);
    if (sn.vehicle.fireT > 0) sn.kick = Math.max(sn.kick, 0.25);
    if (this.phase === 'play' && (c.fire || c.fireHeld) && sn.cd <= 0) this.fireTank(sn);
  }

  fireTank(sn) {
    sn.cd = TANK_CANNON.reload;
    sn.vehicle.fireT = 0.18;
    sn.kick = 1;
    this.stats.shots++;
    sn.stats.shots++;
    const o = { x: sn.vehicle.x, y: 1.85, z: sn.vehicle.z };
    const d = aimDir(sn.yaw, sn.pitch);
    const at = (t) => ({ x: o.x + d.x * t, y: o.y + d.y * t, z: o.z + d.z * t });
    const ground = d.y < 0 ? -o.y / d.y : Infinity;
    const far = Math.min(ground, TANK_CANNON.range);
    const hits = this.raycast(o, d).filter((h) => h.t < far);
    const first = hits[0];
    let end = at(far), hit = false, dist = 0;
    if (first) {
      end = at(first.t);
      this.damage(first.u, TANK_CANNON.dmg, sn, false, end);
      hit = true;
      dist = first.t;
    }
    const blastAt = { x: end.x, y: 0, z: end.z };
    if (this.blast(blastAt, TANK_CANNON.radius, TANK_CANNON.splash, 0, sn, first && first.u) > 0) hit = true;
    if (hit) {
      this.stats.hits++;
      sn.stats.hits++;
      sn.stats.longest = Math.max(sn.stats.longest, Math.round(dist));
    }
    this.emit('cannonFire', { sniper: sn, from: o, to: end });
  }

  updateSniper(sn, dt) {
    sn.hurtT = Math.max(0, sn.hurtT - dt);
    sn.vehicle.fireT = Math.max(0, sn.vehicle.fireT - dt);
    sn.cd -= dt;
    if (!sn.alive) {
      sn.zoomK += (0 - sn.zoomK) * Math.min(1, dt * 12);
      sn.zoom = 1 + (GUNS[sn.gun].zoom - 1) * sn.zoomK;
      if (sn.y > 0) { sn.vy -= GRAVITY * dt; sn.y = Math.max(onTower(sn.x, sn.z) ? TOWER.floor : 0, sn.y + sn.vy * dt); }
      if (this.over) return;
      sn.downT -= dt;
      if (sn.downT <= 0) this.respawn(sn);
      if (this.input && !this.demo) this.readControls(sn); // keep the button edges fresh
      return;
    }
    // Heal after a while without being hit
    sn.calmT -= dt;
    if (sn.calmT <= 0 && sn.hp < sn.maxHp) sn.hp = Math.min(sn.maxHp, sn.hp + REGEN * dt);

    const c = this.demo ? this.cpuControls(sn, dt) : this.readControls(sn);
    const canShoot = this.phase === 'play';
    if (!this.demo && c.tankToggle && !this.over && !sn.inTank) this.toggleTank(sn);
    if (sn.inTank && c.zoomToggle) sn.toggled = !sn.toggled;
    if (sn.inTank) this.moveTank(sn, c, dt);
    else if (!this.over) this.moveSniper(sn, c, dt);
    else sn.moving = false;
    if (sn.inTank) return;

    if (c.swap && !this.over) {
      sn.gun = GUN_IDS[(GUN_IDS.indexOf(sn.gun) + c.swap + GUN_IDS.length) % GUN_IDS.length];
      sn.reloadT = 0;
      sn.cd = 0.35;
      this.emit('swap', { gun: sn.gun, sniper: sn });
    }
    const g = GUNS[sn.gun];

    // Scope
    if (c.zoomToggle) sn.toggled = !sn.toggled;
    const scoped = c.zoomHeld || sn.toggled;
    // Scoping in with a stick snaps onto the nearest enemy (a little help).
    if (scoped && !sn.wasScoped && !c.mouse && !this.demo) {
      const near = this.nearCrosshair(sn, 0.12);
      if (near) { sn.yaw += near.ey; sn.pitch += near.ep; }
    }
    sn.wasScoped = scoped;
    sn.zoomK += ((scoped ? 1 : 0) - sn.zoomK) * Math.min(1, dt * 12);
    sn.zoom = 1 + (g.zoom - 1) * sn.zoomK;

    // Aim: sticks / keys turn at a speed (finer when zoomed), the mouse moves directly.
    const curve = (v) => Math.sign(v) * Math.abs(v) ** 1.7;
    let speed = 1.8 / sn.zoom;
    const sticking = Math.hypot(c.aimX, c.aimY) > 0.05;
    if (sticking && !this.demo) {
      // Aim assist: slow down over an enemy and drift onto them.
      const near = this.nearCrosshair(sn, 0.02 / sn.zoom);
      if (near) {
        speed *= 0.5;
        const k = Math.min(1, dt * 2.5);
        sn.yaw += near.ey * k;
        sn.pitch += near.ep * k;
      }
    }
    sn.yaw += curve(c.aimX) * speed * dt + c.mdx;
    sn.pitch += curve(c.aimY) * speed * 0.75 * dt + c.mdy;
    sn.yaw = angDiff(sn.yaw, 0); // free to turn all the way around
    sn.pitch = clamp(sn.pitch, PITCH_MIN, PITCH_MAX);

    sn.kick = Math.max(0, sn.kick - dt * 5);
    if (sn.reloadT > 0) {
      sn.reloadT -= dt;
      if (sn.reloadT <= 0) { sn.reloadT = 0; sn.ammo[sn.gun] = g.mag; this.emit('reloaded', { gun: sn.gun, sniper: sn }); }
    }
    if (c.reload && sn.reloadT <= 0 && sn.ammo[sn.gun] < g.mag) this.startReload(sn);

    const wantFire = g.auto ? c.fireHeld || c.fire : c.fire;
    if (canShoot && wantFire && sn.cd <= 0 && sn.reloadT <= 0) {
      if (sn.ammo[sn.gun] <= 0) this.startReload(sn);
      else this.fire(sn);
    }
    // Reload by itself once the gun is empty
    if (sn.ammo[sn.gun] <= 0 && sn.reloadT <= 0 && sn.cd <= 0) this.startReload(sn);
  }

  startReload(sn) {
    sn.reloadT = GUNS[sn.gun].reload;
    this.emit('reload', { gun: sn.gun, sniper: sn });
  }

  // Everything an aimed shot passes through, nearest first: [{ u, t, head }].
  // Only enemies count: shots pass harmlessly by your own soldiers.
  raycast(o, d) {
    const hits = [];
    const sphere = (cx, cy, cz, r) => {
      const ox = o.x - cx, oy = o.y - cy, oz = o.z - cz;
      const b = ox * d.x + oy * d.y + oz * d.z;
      const disc = b * b - (ox * ox + oy * oy + oz * oz - r * r);
      if (disc < 0) return Infinity;
      const t = -b - Math.sqrt(disc);
      return t > 0 ? t : Infinity;
    };
    const box = (cx, cy, cz, hx, hy, hz) => {
      let t0 = 0, t1 = Infinity;
      for (const [oo, dd, c, h] of [[o.x, d.x, cx, hx], [o.y, d.y, cy, hy], [o.z, d.z, cz, hz]]) {
        if (Math.abs(dd) < 1e-9) { if (oo < c - h || oo > c + h) return Infinity; continue; }
        let a = (c - h - oo) / dd, b = (c + h - oo) / dd;
        if (a > b) [a, b] = [b, a];
        t0 = Math.max(t0, a); t1 = Math.min(t1, b);
        if (t0 > t1) return Infinity;
      }
      return t0;
    };
    for (const u of this.units) {
      if (u.team !== 1 || !u.alive) continue;
      if (u.def.tank) {
        // Tanks face roughly along the field, so an upright box fits them well enough.
        const t = box(u.x, 0.85, u.z, 1.3, 0.85, 1.8);
        if (t < Infinity) hits.push({ u, t, head: false });
        continue;
      }
      const s = u.def.scale || 1;
      const head = sphere(u.x, 1.6 * s, u.z, 0.21 * s);
      let body = Infinity;
      for (const y of [0.3, 0.75, 1.15]) body = Math.min(body, sphere(u.x, y * s, u.z, 0.3 * s));
      if (head < Infinity || body < Infinity) hits.push({ u, t: Math.min(head, body), head: head <= body });
    }
    return hits.sort((a, b) => a.t - b.t);
  }

  fire(sn) {
    const g = GUNS[sn.gun];
    sn.ammo[sn.gun]--;
    sn.cd = g.cd;
    sn.kick = 1;
    this.stats.shots++;
    sn.stats.shots++;
    const o = eyeOf(sn), d = aimDir(sn.yaw, sn.pitch);
    const at = (t) => ({ x: o.x + d.x * t, y: o.y + d.y * t, z: o.z + d.z * t });
    const ground = d.y < 0 ? -o.y / d.y : Infinity;
    const far = Math.min(ground, 300);
    const hits = this.raycast(o, d).filter((h) => h.t < far);
    const dmgFor = (h) => g.dmg * (h.head ? g.head : 1) * (h.u.def.tank ? g.tank : 1);
    let end = at(far), hit = false, dist = 0;
    if (g.blast) {
      const first = hits[0];
      const t = first ? first.t : ground < 300 ? ground : null;
      if (first) { this.damage(first.u, dmgFor(first), sn, first.head, at(first.t)); hit = true; dist = first.t; }
      if (t != null) {
        end = at(t);
        const p = { x: end.x, y: 0, z: end.z };
        if (this.blast(p, g.blast, g.dmg * 0.8, 0, sn, first && first.u) > 0) { hit = true; dist = dist || t; }
      }
    } else {
      for (const h of hits) {
        this.damage(h.u, dmgFor(h), sn, h.head, at(h.t));
        hit = true;
        dist = Math.max(dist, h.t);
        if (!g.pierce || h.u.def.tank) { end = at(h.t); break; }
      }
    }
    if (hit) {
      for (const st of [this.stats, sn.stats]) {
        st.hits++;
        st.longest = Math.max(st.longest, Math.round(dist));
      }
    }
    // Recoil
    sn.pitch = clamp(sn.pitch + 0.012 * g.kick / sn.zoom, PITCH_MIN, PITCH_MAX);
    this.emit('fire', { gun: sn.gun, sniper: sn, from: o, to: end, hit, ground: !hit && ground < 300 });
  }
}
