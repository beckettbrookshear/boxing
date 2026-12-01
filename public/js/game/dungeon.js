// Dungeon: a one-level dungeon crawler seen from above. One or two heroes fight
// room by room through a blocky dungeon to the Bone King's throne room. Gates
// lock behind you until a room is cleared. Swap weapons from chests and drops.
// Pure game logic (no graphics): render/dungeon.js draws it, dungeonui.js shows
// the HUD.
//
// Coordinates: the floor is a grid of 1 m tiles; x goes right, z goes down the
// map (toward the camera). Angles: 0 faces +x, PI/2 faces +z.
//
// Controls (Xbox / keyboard via input.js):
//   left stick / WASD   move           A / J   attack (hold to keep swinging)
//   X / L               shoot           B / K   dodge roll
//   Y / I               health potion   LB / RB / Q / E / Space   pick up the weapon next to you

// ------------------------------------------------------------------ gear
// Melee weapons. dmg per hit, reach (m), arc (radians, full width), cd (s
// between swings), push (knockback), combo: every third swing hits harder.
export const MELEE = {
  sword:   { name: 'Sword',   icon: '🗡️', dmg: 10, reach: 1.7, arc: 1.9, cd: 0.38, push: 3, desc: 'Fast and balanced' },
  axe:     { name: 'Axe',     icon: '🪓', dmg: 17, reach: 1.8, arc: 2.6, cd: 0.62, push: 5, desc: 'Wide, heavy chops' },
  spear:   { name: 'Spear',   icon: '🔱', dmg: 12, reach: 2.8, arc: 0.7, cd: 0.45, push: 4, desc: 'Long reach' },
  daggers: { name: 'Daggers', icon: '🔪', dmg: 6,  reach: 1.4, arc: 1.6, cd: 0.18, push: 1.5, desc: 'Very fast stabs' },
  hammer:  { name: 'Hammer',  icon: '🔨', dmg: 24, reach: 2.1, arc: Math.PI * 2, cd: 0.95, push: 8, desc: 'Slow, smashes all around' },
};
// Ranged weapons use arrows. n arrows per shot spread over `spread` radians.
export const RANGED = {
  bow:      { name: 'Bow',        icon: '🏹', dmg: 9,  speed: 22, cd: 0.4, n: 1, spread: 0, pierce: false, desc: 'Quick shots' },
  crossbow: { name: 'Crossbow',   icon: '🎯', dmg: 20, speed: 30, cd: 0.95, n: 1, spread: 0, pierce: true, desc: 'Slow, shoots through enemies' },
  triple:   { name: 'Triple Bow', icon: '🎆', dmg: 7,  speed: 20, cd: 0.6, n: 3, spread: 0.35, pierce: false, desc: 'Three arrows at once' },
};
export const GEAR = { ...MELEE, ...RANGED };

// ------------------------------------------------------------------ mobs
// hp, speed (m/s), r: body radius, dmg, reach: how close they attack from,
// windup: warning time before a hit lands, cd: time between attacks.
export const MOBS = {
  zombie:   { name: 'Zombie',    hp: 30, speed: 1.7, r: 0.4, dmg: 7, reach: 1.1, windup: 0.55, cd: 1.3, gems: 1 },
  skeleton: { name: 'Skeleton',  hp: 22, speed: 1.9, r: 0.35, dmg: 6, reach: 9, windup: 0.6, cd: 2.0, gems: 1, ranged: true },
  spider:   { name: 'Spider',    hp: 20, speed: 3.3, r: 0.5, dmg: 6, reach: 3.2, windup: 0.45, cd: 1.6, gems: 1, lunge: true },
  slime:    { name: 'Slime',     hp: 40, speed: 1.5, r: 0.6, dmg: 8, reach: 1.2, windup: 0.4, cd: 1.2, gems: 2, splits: 'slimelet' },
  slimelet: { name: 'Slimelet',  hp: 12, speed: 2.2, r: 0.33, dmg: 4, reach: 0.9, windup: 0.35, cd: 1.0, gems: 0 },
  blastbug: { name: 'Blast Bug', hp: 14, speed: 2.7, r: 0.4, dmg: 25, reach: 1.6, windup: 1.2, cd: 99, gems: 1, explodes: true },
  boneking: { name: 'The Bone King', hp: 700, speed: 1.4, r: 1.1, dmg: 18, reach: 2.8, windup: 0.9, cd: 2.2, gems: 25, boss: true },
  // The Red Army, for the dungeons under Mega Mix's army camps (army: true).
  // Each one fights like the monster it stands in for (ARMY_SWAP).
  rifleman: { name: 'Rifleman',    hp: 28, speed: 2.0, r: 0.4, dmg: 7, reach: 10, windup: 0.6, cd: 1.9, gems: 1, ranged: true, shot: 'bullet', army: true },
  trooper:  { name: 'Trooper',     hp: 34, speed: 2.0, r: 0.4, dmg: 8, reach: 1.3, windup: 0.5, cd: 1.2, gems: 1, army: true },
  dog:      { name: 'Army Dog',    hp: 22, speed: 3.5, r: 0.45, dmg: 6, reach: 3.2, windup: 0.45, cd: 1.6, gems: 1, lunge: true, army: true },
  heavy:    { name: 'Heavy',       hp: 60, speed: 1.4, r: 0.55, dmg: 10, reach: 1.5, windup: 0.6, cd: 1.4, gems: 2, army: true },
  drone:    { name: 'Bomb Drone',  hp: 14, speed: 2.8, r: 0.4, dmg: 25, reach: 1.6, windup: 1.2, cd: 99, gems: 1, explodes: true, army: true },
  general:  { name: 'The Red General', hp: 650, speed: 1.6, r: 0.95, dmg: 16, reach: 2.6, windup: 0.85, cd: 2.2, gems: 25, boss: true, army: true },
};
// An army dungeon spawns soldiers where a monster dungeon spawns monsters.
const ARMY_SWAP = { zombie: 'trooper', skeleton: 'rifleman', spider: 'dog', slime: 'heavy', slimelet: 'trooper', blastbug: 'drone', boneking: 'general' };

// ------------------------------------------------------------------ level
// Rooms are rectangles of floor (x, z, w, h in tiles), joined by corridors.
// Each room's waves of mobs spawn when a hero walks in; the gates close until
// every wave is beaten. `pillars` are solid blocks inside a room.
const ROOMS = [
  { name: 'Entrance Hall', x: 2, z: 22, w: 10, h: 10, waves: [], chest: [6, 24, 'axe'], start: true },
  { name: 'Crypt', x: 18, z: 20, w: 14, h: 14, pillars: [[21, 23], [28, 23], [21, 30], [28, 30]],
    waves: [['zombie', 'zombie', 'zombie'], ['zombie', 'zombie', 'spider', 'zombie']] },
  { name: 'Bone Gallery', x: 17, z: 40, w: 16, h: 12, pillars: [[22, 45], [27, 45]],
    waves: [['skeleton', 'skeleton', 'zombie', 'zombie'], ['spider', 'spider', 'skeleton', 'skeleton']], chest: [31, 50, 'crossbow'] },
  { name: 'Slime Pit', x: 39, z: 38, w: 14, h: 14,
    waves: [['slime', 'slime', 'blastbug'], ['slime', 'blastbug', 'blastbug', 'zombie', 'skeleton']], chest: [51, 50, 'hammer'] },
  { name: 'Spider Hall', x: 38, z: 16, w: 16, h: 14, pillars: [[42, 20], [49, 20], [42, 25], [49, 25]],
    waves: [['spider', 'spider', 'spider', 'skeleton'], ['zombie', 'zombie', 'blastbug', 'spider', 'skeleton', 'slime']], chest: [40, 17, 'triple'] },
  { name: "The Bone King's Throne", x: 60, z: 12, w: 22, h: 24, pillars: [[64, 16], [77, 16], [64, 31], [77, 31]],
    waves: [['boneking']], boss: true },
];
const CORRIDORS = [
  { x: 12, z: 26, w: 6, h: 3 },
  { x: 23, z: 34, w: 3, h: 6 },
  { x: 33, z: 45, w: 6, h: 3 },
  { x: 45, z: 30, w: 3, h: 8 },
  { x: 54, z: 22, w: 6, h: 3 },
];
// Loot spread around for you to find
const LOOT = [
  [9, 30, 'daggers'], [25, 21, 'spear'],
];
export const MAP_W = 84;
export const MAP_H = 54;

// Levels. 'crypt' is the Dungeon game's own level (the Bone King). The others
// are the Red Army's dungeons in Mega Mix, one under each camp: each looks and
// plays differently, and at the end of each (once its last room is clear) is
// an object on a pedestal. Pick it up and the dungeon is won.
//   theme: floor / wall tints, darkness (fog + background), light colors.
export const LEVELS = {
  crypt: { name: 'The Dungeon', rooms: ROOMS, corridors: CORRIDORS, loot: LOOT,
    theme: { floor: [1, 0.97, 0.92], corridor: [0.62, 0.6, 0.58], wall: [0.85, 0.82, 0.9], bg: 0x0e0c14, light: 0xffa040, hero: 0xffd8a0 } },
  ice: { name: 'The Frozen Vault', relic: { id: 'crystal', name: 'Frost Crystal', icon: '❄️', color: 0x80e0ff },
    rooms: [
      { name: 'Vault Doors', x: 2, z: 2, w: 10, h: 10, waves: [], start: true },
      { name: 'Icicle Hall', x: 18, z: 1, w: 16, h: 12, pillars: [[22, 5], [29, 5]], waves: [['skeleton', 'skeleton', 'spider'], ['skeleton', 'spider', 'spider', 'skeleton']] },
      { name: 'Frozen Lake', x: 16, z: 20, w: 20, h: 14, pillars: [[20, 24], [31, 24], [20, 29], [31, 29]], chest: [34, 32, 'spear'],
        waves: [['slime', 'slime', 'skeleton'], ['spider', 'spider', 'slime', 'skeleton', 'skeleton']] },
      { name: 'Glacier Gallery', x: 44, z: 18, w: 14, h: 18, chest: [56, 19, 'crossbow'],
        waves: [['skeleton', 'skeleton', 'skeleton', 'spider'], ['slime', 'slime', 'spider', 'spider', 'skeleton']] },
      { name: 'The Crystal Vault', x: 42, z: 42, w: 20, h: 11, pillars: [[46, 45], [56, 45]], relic: true,
        waves: [['skeleton', 'skeleton', 'spider', 'spider', 'slime'], ['skeleton', 'skeleton', 'skeleton', 'spider', 'spider', 'slime']] },
    ],
    corridors: [{ x: 12, z: 5, w: 6, h: 3 }, { x: 24, z: 13, w: 3, h: 7 }, { x: 36, z: 25, w: 8, h: 3 }, { x: 49, z: 36, w: 3, h: 6 }],
    loot: [[8, 9, 'daggers']],
    theme: { floor: [0.78, 0.92, 1.12], corridor: [0.55, 0.66, 0.82], wall: [0.62, 0.78, 1.0], bg: 0x0a1a2a, light: 0x80c8ff, hero: 0xd8f0ff } },
  lava: { name: 'The Lava Forge', relic: { id: 'heart', name: 'Iron Heart', icon: '🔥', color: 0xff6020 },
    rooms: [
      { name: 'Forge Gate', x: 36, z: 44, w: 12, h: 8, waves: [], start: true },
      { name: 'Ember Hall', x: 17, z: 40, w: 14, h: 12, waves: [['zombie', 'zombie', 'blastbug'], ['zombie', 'blastbug', 'blastbug', 'zombie']] },
      { name: 'The Smelter', x: 14, z: 16, w: 16, h: 15, pillars: [[18, 20], [25, 20], [18, 26], [25, 26]], chest: [15, 17, 'hammer'],
        waves: [['slime', 'slime', 'zombie', 'blastbug'], ['blastbug', 'blastbug', 'slime', 'zombie', 'zombie']] },
      { name: 'Anvil Chamber', x: 40, z: 14, w: 16, h: 14, chest: [54, 15, 'axe'],
        waves: [['zombie', 'zombie', 'zombie', 'spider', 'blastbug'], ['slime', 'slime', 'blastbug', 'zombie', 'zombie', 'spider']] },
      { name: 'The Heart of the Forge', x: 64, z: 10, w: 18, h: 22, pillars: [[68, 14], [77, 14], [68, 27], [77, 27]], relic: true,
        waves: [['zombie', 'zombie', 'blastbug', 'blastbug', 'slime'], ['zombie', 'zombie', 'zombie', 'blastbug', 'slime', 'slime', 'spider']] },
    ],
    corridors: [{ x: 31, z: 46, w: 5, h: 3 }, { x: 22, z: 31, w: 3, h: 9 }, { x: 30, z: 21, w: 10, h: 3 }, { x: 56, z: 19, w: 8, h: 3 }],
    loot: [[44, 50, 'triple']],
    theme: { floor: [1.15, 0.72, 0.55], corridor: [0.75, 0.42, 0.32], wall: [0.62, 0.42, 0.38], bg: 0x1a0804, light: 0xff5a1a, hero: 0xffb070 } },
  maze: { name: 'The Shadow Maze', relic: { id: 'plans', name: "General's Battle Plans", icon: '📜', color: 0xf0e0a0 },
    rooms: [
      { name: 'Maze Entrance', x: 2, z: 22, w: 8, h: 8, waves: [], start: true },
      { name: 'Whispering Room', x: 14, z: 22, w: 8, h: 8, waves: [['spider', 'spider', 'spider']] },
      { name: 'Dark Corner', x: 14, z: 34, w: 8, h: 8, waves: [['skeleton', 'skeleton', 'blastbug']] },
      { name: 'Mirror Room', x: 26, z: 34, w: 8, h: 8, chest: [32, 40, 'triple'], waves: [['spider', 'skeleton', 'spider', 'skeleton']] },
      { name: 'Echo Hall', x: 26, z: 22, w: 8, h: 8, waves: [['blastbug', 'blastbug', 'spider', 'spider']] },
      { name: 'Shadow Hall', x: 26, z: 10, w: 8, h: 8, waves: [['skeleton', 'skeleton', 'skeleton', 'spider']] },
      { name: 'Twisting Room', x: 38, z: 10, w: 8, h: 8, waves: [['spider', 'spider', 'blastbug', 'skeleton', 'skeleton']] },
      { name: 'Long Gallery', x: 36, z: 24, w: 14, h: 8, chest: [48, 30, 'spear'],
        waves: [['skeleton', 'skeleton', 'spider', 'spider', 'blastbug'], ['skeleton', 'skeleton', 'skeleton', 'spider']] },
      { name: "The General's Room", x: 56, z: 18, w: 20, h: 20, pillars: [[60, 22], [70, 22], [60, 32], [70, 32]], relic: true,
        waves: [['skeleton', 'skeleton', 'spider', 'spider', 'blastbug', 'blastbug'], ['skeleton', 'skeleton', 'skeleton', 'spider', 'spider', 'blastbug', 'slime']] },
    ],
    corridors: [{ x: 10, z: 25, w: 4, h: 2 }, { x: 17, z: 30, w: 2, h: 4 }, { x: 22, z: 37, w: 4, h: 2 }, { x: 29, z: 30, w: 2, h: 4 },
      { x: 29, z: 18, w: 2, h: 4 }, { x: 34, z: 13, w: 4, h: 2 }, { x: 41, z: 18, w: 2, h: 6 }, { x: 50, z: 27, w: 6, h: 2 }],
    loot: [[6, 28, 'axe']],
    theme: { floor: [0.6, 0.5, 0.75], corridor: [0.5, 0.42, 0.66], wall: [0.45, 0.38, 0.6], bg: 0x05030a, light: 0x9a50ff, hero: 0xc8a8ff } },
};

const HERO_R = 0.38;
const HERO_HP = 100;
const HERO_SPEED = 4.6;
const ROLL_TIME = 0.35, ROLL_SPEED = 11, ROLL_CD = 0.8;
const POTION_CD = 18, POTION_HEAL = 55;
const LIVES = 3;
const RESPAWN_TIME = 3;
const PICKUP_R = 1.5;   // how close a weapon must be to pick it up (m)
const LEASH = 15;            // 2 players: how far apart you can get (one screen)
const START_ARROWS = 24;

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };

export class DungeonGame {
  // players: 1 or 2. input: the shared Input (state for 1 player, players[] for 2).
  // demo: no humans; a CPU hero wanders and fights (for menu backgrounds).
  // level: which dungeon (see LEVELS; 'crypt' is the Dungeon game's own).
  // army: Red Army soldiers instead of monsters (Mega Mix's camp dungeons).
  // gear: { melee, ranged } extra weapon tables (Mega Mix's fists and guns).
  // loadout: per hero { melee, ranged, arrows, hp, maxHp, fallback }: what each
  //   hero brings in. fallback: the never-empty gun to switch to when out of ammo.
  constructor({ players = 1, input = null, demo = false, level = 'crypt', army = false, gear = null, loadout = null } = {}) {
    this.level = LEVELS[level] || LEVELS.crypt;
    this.levelId = LEVELS[level] ? level : 'crypt';
    this.theme = this.level.theme;
    this.army = army;
    this.meleeDefs = { ...MELEE, ...(gear && gear.melee) };
    this.rangedDefs = { ...RANGED, ...(gear && gear.ranged) };
    this.gearDefs = { ...this.meleeDefs, ...this.rangedDefs };
    this.bossName = MOBS[army ? 'general' : 'boneking'].name;
    this.input = input;
    this.demo = demo;
    this.listeners = [];
    this.time = 0;
    this.phase = 'play';
    this.result = null;
    this.lives = LIVES;
    this.gems = 0;
    this.kills = 0;
    this.nextId = 1;

    this.buildMap();
    this.mobs = [];
    this.shots = [];
    this.items = [];
    this.chests = [];
    this.blasts = [];     // ground warnings (boss slam, bug fuse) for the renderer
    for (const r of this.rooms) if (r.chest) this.chests.push({ id: this.nextId++, x: r.chest[0] + 0.5, z: r.chest[1] + 0.5, gear: r.chest[2], open: false, openT: 0 });
    for (const [x, z, gear] of this.level.loot) this.dropItem('gear', x + 0.5, z + 0.5, gear);

    const start = this.rooms[0];
    const n = demo ? 1 : players;
    const names = n > 1 ? ['P1', 'P2'] : ['YOU'];
    const colors = [0x2f7de0, 0x30b050];
    this.heroes = [];
    for (let i = 0; i < n; i++) {
      this.heroes.push({
        id: this.nextId++, kind: 'hero', slot: n > 1 ? i : null, name: names[i], color: colors[i],
        x: start.x + 3 + i * 1.5, z: start.z + start.h / 2, r: HERO_R, face: 0,
        hp: HERO_HP, maxHp: HERO_HP, alive: true, deadT: 0,
        melee: 'sword', ranged: 'bow', arrows: START_ARROWS,
        attackCD: 0, swingT: 0, combo: 0, shootCD: 0, shootT: 0,
        rollT: 0, rollCD: 0, rollDir: 0, potionCD: 0, hurtT: 0, safeT: 0,
        moving: false, walk: 0, onItem: null, kills: 0, dmgDealt: 0, cpu: demo, fallback: null,
      });
      // Coming in from Mega Mix: you keep your own weapons, ammo and health.
      const l = loadout && loadout[i];
      if (l) {
        const h = this.heroes[i];
        if (this.meleeDefs[l.melee]) h.melee = l.melee;
        if (this.rangedDefs[l.ranged]) h.ranged = l.ranged;
        if (l.fallback && this.rangedDefs[l.fallback]) h.fallback = l.fallback;
        if (l.arrows != null) h.arrows = l.arrows;
        if (l.maxHp) h.maxHp = l.maxHp;
        h.hp = Math.max(1, Math.min(h.maxHp, l.hp ?? h.maxHp));
      }
    }
    this.checkpoint = start;
    this.room = null;          // the room whose gates are shut right now
    this.boss = null;
  }

  on(fn) { this.listeners.push(fn); }
  emit(type, data = {}) { const e = { type, ...data }; for (const fn of this.listeners) fn(e, this); }

  // ---------------------------------------------------------------- map
  buildMap() {
    const g = new Uint8Array(MAP_W * MAP_H); // 0 wall, 1 floor
    const fill = (x, z, w, h, v) => { for (let j = z; j < z + h; j++) for (let i = x; i < x + w; i++) g[j * MAP_W + i] = v; };
    this.rooms = this.level.rooms.map((r, i) => ({ ...r, index: i, cleared: !!r.start || !r.waves.length, active: false, wave: -1, gates: [] }));
    // The army's boss room is the General's, not the Bone King's
    if (this.army) for (const r of this.rooms) if (r.boss) r.name = "The General's Headquarters";
    for (const r of this.rooms) fill(r.x, r.z, r.w, r.h, 1);
    for (const c of this.level.corridors) fill(c.x, c.z, c.w, c.h, 1);
    for (const r of this.rooms) for (const [x, z] of r.pillars || []) fill(x, z, 2, 2, 0);
    this.grid = g;
    // Gates: corridor tiles touching a room's edge.
    for (const r of this.rooms) {
      for (let z = r.z - 1; z <= r.z + r.h; z++) {
        for (let x = r.x - 1; x <= r.x + r.w; x++) {
          const inside = x >= r.x && x < r.x + r.w && z >= r.z && z < r.z + r.h;
          if (inside || !this.floor(x, z)) continue;
          const corner = (x < r.x || x >= r.x + r.w) && (z < r.z || z >= r.z + r.h);
          if (!corner) r.gates.push([x, z]);
        }
      }
    }
    this.gateGrid = new Uint8Array(MAP_W * MAP_H);
  }

  floor(x, z) { return x >= 0 && z >= 0 && x < MAP_W && z < MAP_H && this.grid[z * MAP_W + x] === 1; }
  solid(x, z) { return !this.floor(x, z) || this.gateGrid[z * MAP_W + x] === 1; }
  roomAt(x, z) {
    return this.rooms.find((r) => x >= r.x && x < r.x + r.w && z >= r.z && z < r.z + r.h) || null;
  }
  setGates(room, shut) {
    for (const [x, z] of room.gates) this.gateGrid[z * MAP_W + x] = shut ? 1 : 0;
    room.gatesShut = shut;
  }

  // Push a circle out of walls.
  collide(e) {
    const r = e.r;
    for (let pass = 0; pass < 2; pass++) {
      const x0 = Math.floor(e.x - r), x1 = Math.floor(e.x + r), z0 = Math.floor(e.z - r), z1 = Math.floor(e.z + r);
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          if (!this.solid(x, z)) continue;
          const nx = clamp(e.x, x, x + 1), nz = clamp(e.z, z, z + 1);
          let dx = e.x - nx, dz = e.z - nz;
          const d = Math.hypot(dx, dz);
          if (d >= r) continue;
          if (d < 1e-6) { // center inside the block: push out the short way
            const opts = [[x - r - e.x, 0], [x + 1 + r - e.x, 0], [0, z - r - e.z], [0, z + 1 + r - e.z]];
            opts.sort((a, b) => Math.abs(a[0] + a[1]) - Math.abs(b[0] + b[1]));
            e.x += opts[0][0]; e.z += opts[0][1];
          } else {
            const push = r - d;
            e.x += (dx / d) * push; e.z += (dz / d) * push;
          }
        }
      }
    }
  }

  // Is there a clear straight line between two points (for skeleton shots)?
  clearLine(ax, az, bx, bz) {
    const d = Math.hypot(bx - ax, bz - az), n = Math.ceil(d * 3);
    for (let i = 1; i < n; i++) {
      const t = i / n;
      if (this.solid(Math.floor(ax + (bx - ax) * t), Math.floor(az + (bz - az) * t))) return false;
    }
    return true;
  }

  // ---------------------------------------------------------------- spawning
  spawnMob(kind, x, z, extra = {}) {
    if (this.army && ARMY_SWAP[kind]) kind = ARMY_SWAP[kind];
    const def = MOBS[kind];
    const hp = Math.round(def.hp * (def.boss && this.heroes.length > 1 ? 1.5 : 1));
    const m = {
      id: this.nextId++, kind, def, x, z, r: def.r, face: Math.PI / 2,
      hp, maxHp: hp, alive: true, deadT: 0,
      state: 'spawn', stateT: 0, cd: rand(0.3, 1.2), hurtT: 0, vx: 0, vz: 0,
      walk: 0, moving: false, fuse: 0, target: null, ...extra,
    };
    if (def.boss) { m.summonT = 9; m.volleyT = 4; m.phase2 = false; }
    this.mobs.push(m);
    this.emit('spawn', { mob: m });
    return m;
  }

  startWave(room) {
    room.wave++;
    const list = room.waves[room.wave];
    // Spread spawns around the room, away from the heroes.
    list.forEach((kind, i) => {
      let x, z, tries = 0;
      do {
        if (MOBS[kind].boss) { x = room.x + room.w * 0.7; z = room.z + room.h / 2; break; }
        x = room.x + 1.5 + Math.random() * (room.w - 3);
        z = room.z + 1.5 + Math.random() * (room.h - 3);
        tries++;
      } while (tries < 30 && (this.solid(Math.floor(x), Math.floor(z)) || this.heroes.some((h) => Math.hypot(h.x - x, h.z - z) < 5)));
      this.spawnMob(kind, x, z, { spawnDelay: i * 0.25 });
    });
    this.emit('wave', { room, wave: room.wave, waves: room.waves.length });
  }

  dropItem(type, x, z, gear = null, n = 1) {
    const it = { id: this.nextId++, type, x, z, gear, n, t: 0, lockFor: null };
    this.items.push(it);
    return it;
  }

  // ---------------------------------------------------------------- update
  update(dt) {
    if (dt <= 0) return;
    this.time += dt;
    for (const h of this.heroes) this.updateHero(h, dt);
    this.updateRooms(dt);
    for (const m of this.mobs) this.updateMob(m, dt);
    this.separate();
    this.updateShots(dt);
    this.updateItems(dt);
    for (const b of this.blasts) b.t += dt;
    this.blasts = this.blasts.filter((b) => b.t < b.life);
    this.mobs = this.mobs.filter((m) => m.alive || m.deadT < 1.2);

    if (this.phase === 'play' && !this.demo) {
      if (this.heroes.every((h) => !h.alive) && this.lives <= 0) this.finish(false);
    }
    if (this.demo && this.heroes.every((h) => !h.alive)) {
      // Demo: just keep going
      for (const h of this.heroes) if (h.deadT > 2) this.respawn(h);
    }
  }

  finish(won) {
    if (this.phase !== 'play') return;
    this.phase = won ? 'won' : 'lost';
    this.result = { won, time: this.time, kills: this.kills, gems: this.gems, rooms: this.rooms.filter((r) => r.cleared).length, relic: won ? this.level.relic || null : null, level: this.levelId };
    this.emit(won ? 'win' : 'lose', { result: this.result });
  }

  controls(h) {
    if (h.cpu) return this.cpuControls(h);
    if (!this.input) return null;
    return h.slot == null ? this.input.state : this.input.players[h.slot];
  }

  updateHero(h, dt) {
    h.hurtT = Math.max(0, h.hurtT - dt);
    h.safeT = Math.max(0, h.safeT - dt);
    if (!h.alive) {
      h.deadT += dt;
      if (h.deadT >= RESPAWN_TIME && this.phase === 'play' && (this.lives > 0 || this.demo)) this.respawn(h);
      return;
    }
    const s = this.controls(h) || {};
    if (this.phase !== 'play') { h.moving = false; return; }
    h.attackCD -= dt; h.shootCD -= dt; h.rollCD -= dt; h.potionCD -= dt;
    h.swingT = Math.max(0, h.swingT - dt);
    h.shootT = Math.max(0, h.shootT - dt);

    let mx = s.moveX || 0, mz = -(s.moveY || 0);
    const mag = Math.hypot(mx, mz);
    if (mag > 0.15) h.face = Math.atan2(mz, mx);

    // Dodge roll
    if (s.cross && h.rollCD <= 0 && h.rollT <= 0) {
      h.rollT = ROLL_TIME; h.rollCD = ROLL_CD;
      h.rollDir = mag > 0.15 ? Math.atan2(mz, mx) : h.face;
      h.face = h.rollDir;
      this.emit('roll', { hero: h });
    }
    let speed = HERO_SPEED;
    if (h.swingT > 0) speed *= 0.45;
    if (h.rollT > 0) {
      h.rollT -= dt;
      mx = Math.cos(h.rollDir); mz = Math.sin(h.rollDir);
      speed = ROLL_SPEED;
    } else if (mag > 1) { mx /= mag; mz /= mag; }
    const ox = h.x, oz = h.z;
    h.x += mx * speed * dt;
    h.z += mz * speed * dt;
    this.collide(h);
    // Two players stay close enough to share the screen.
    const mate = this.heroes.find((o) => o !== h && o.alive);
    if (mate && Math.hypot(h.x - mate.x, h.z - mate.z) > LEASH && Math.hypot(h.x - mate.x, h.z - mate.z) > Math.hypot(ox - mate.x, oz - mate.z)) { h.x = ox; h.z = oz; }
    const moved = Math.hypot(h.x - ox, h.z - oz);
    h.moving = moved > 0.01;
    h.walk += moved * 2.2;

    // Attacks aim themselves at the nearest enemy you can see (see autoAim)
    if (h.rollT <= 0) {
      if ((s.fireHeld || s.jab) && h.attackCD <= 0) this.swing(h);
      if (s.hook && h.shootCD <= 0) this.shoot(h);
    }
    // Potion
    if (s.upper) {
      if (h.potionCD <= 0 && h.hp < h.maxHp) {
        h.hp = Math.min(h.maxHp, h.hp + POTION_HEAL);
        h.potionCD = POTION_CD;
        this.emit('potion', { hero: h });
      } else this.emit('nope', { hero: h, why: h.potionCD > 0 ? 'potion' : 'full' });
    }
    // Pick up the nearest weapon within reach (it doesn't have to be right underfoot).
    // LB / RB / Q / E, or the block button (LT / RT / Space), which the dungeon
    // doesn't otherwise use.
    let near = null, nd = PICKUP_R;
    for (const it of this.items) {
      if (it.type !== 'gear' || it.lockFor === h) continue;
      const d = Math.hypot(it.x - h.x, it.z - h.z);
      if (d < nd) { nd = d; near = it; }
    }
    h.onItem = near;
    const blockPress = !!s.block && !h.blockWas;
    h.blockWas = !!s.block;
    if (h.onItem && (s.slipL || s.slipR || blockPress)) this.takeGear(h, h.onItem);
    for (const it of this.items) if (it.lockFor === h && Math.hypot(it.x - h.x, it.z - h.z) > PICKUP_R + 0.3) it.lockFor = null;
    // Chests open when you walk up to them
    for (const c of this.chests) {
      if (!c.open && Math.hypot(c.x - h.x, c.z - h.z) < 1.3) {
        c.open = true;
        const a = Math.atan2(h.z - c.z, h.x - c.x);
        this.dropItem('gear', c.x + Math.cos(a) * 1.1, c.z + Math.sin(a) * 1.1, c.gear);
        this.dropItem('arrows', c.x + Math.cos(a + 1) * 1, c.z + Math.sin(a + 1) * 1, null, 10);
        this.emit('chest', { chest: c, hero: h });
      }
    }
  }

  takeGear(h, it) {
    const slot = this.rangedDefs[it.gear] ? 'ranged' : 'melee';
    const old = h[slot];
    h[slot] = it.gear;
    it.gear = old;               // your old weapon stays on the floor
    it.lockFor = h;              // until you step off it
    it.t = 0;
    this.emit('pickup', { hero: h, gear: h[slot] });
  }

  // Turn toward the best enemy in range, in any direction you can see (not
  // through walls). Enemies in front win ties, so pointing the stick at one
  // picks it; `lean` is how much (in meters of distance) facing counts.
  autoAim(h, range, lean = 2) {
    let best = null, bd = Infinity;
    for (const m of this.mobs) {
      if (!m.alive || m.state === 'spawn') continue;
      const dx = m.x - h.x, dz = m.z - h.z, d = Math.hypot(dx, dz);
      if (d > range) continue;
      const off = Math.abs(angDiff(Math.atan2(dz, dx), h.face));
      const score = d + off * lean;
      if (score >= bd || !this.clearLine(h.x, h.z, m.x, m.z)) continue;
      bd = score; best = m;
    }
    if (best) h.face = Math.atan2(best.z - h.z, best.x - h.x);
    return best;
  }

  swing(h) {
    const w = this.meleeDefs[h.melee];
    h.combo = (h.combo + 1) % 3;
    const big = h.combo === 0;
    h.attackCD = w.cd * (big ? 1.25 : 1);
    h.swingT = Math.min(0.3, w.cd * 0.85);
    this.autoAim(h, w.reach + 2.5, 1.5);
    const dmg = w.dmg * (big ? 1.6 : 1);
    let hit = 0;
    for (const m of this.mobs) {
      if (!m.alive || m.state === 'spawn') continue;
      const dx = m.x - h.x, dz = m.z - h.z, d = Math.hypot(dx, dz) - m.r;
      if (d > w.reach) continue;
      if (w.arc < Math.PI * 2 && Math.abs(angDiff(Math.atan2(dz, dx), h.face)) > w.arc / 2 + 0.2) continue;
      this.hurtMob(m, dmg, h, w.push * (big ? 1.5 : 1));
      hit++;
    }
    this.emit('swing', { hero: h, weapon: h.melee, big, hit });
  }

  shoot(h) {
    const w = this.rangedDefs[h.ranged];
    if (!w.infinite && h.arrows <= 0) {
      h.shootCD = 0.3;
      // Out of ammo: back to the gun that never runs out (Mega Mix's sniper rifle)
      if (h.fallback && h.fallback !== h.ranged) { h.ranged = h.fallback; this.emit('pickup', { hero: h, gear: h.ranged }); }
      else this.emit('nope', { hero: h, why: 'arrows' });
      return;
    }
    if (!w.infinite) h.arrows--;
    h.shootCD = w.cd;
    h.shootT = 0.25;
    this.autoAim(h, w.aim ? Math.min(w.aim, 30) : 18, 3);
    const gun = ['rifle', 'pistol', 'sniper'].includes(h.ranged);
    for (let i = 0; i < w.n; i++) {
      const a = h.face + (w.n > 1 ? (i / (w.n - 1) - 0.5) * w.spread * 2 : 0);
      this.shots.push({ id: this.nextId++, kind: h.ranged === 'crossbow' ? 'bolt' : gun ? 'bullet' : 'arrow', from: 'hero', owner: h,
        x: h.x + Math.cos(a) * 0.5, z: h.z + Math.sin(a) * 0.5, vx: Math.cos(a) * w.speed, vz: Math.sin(a) * w.speed,
        dmg: w.dmg, pierce: w.pierce, hitIds: new Set(), life: 1.4 });
    }
    this.emit('shoot', { hero: h, weapon: h.ranged });
  }

  hurtMob(m, dmg, by, push = 0) {
    if (!m.alive) return;
    dmg = Math.round(dmg);
    m.hp -= dmg;
    m.hurtT = 0.18;
    if (by) {
      by.dmgDealt += dmg;
      const a = Math.atan2(m.z - by.z, m.x - by.x);
      const k = m.def.boss ? 0.15 : 1;
      m.vx += Math.cos(a) * push * k; m.vz += Math.sin(a) * push * k;
    }
    this.emit('hit', { target: m, dmg, by, at: { x: m.x, z: m.z } });
    if (m.hp <= 0) this.killMob(m, by);
  }

  killMob(m, by) {
    m.alive = false;
    m.deadT = 0;
    this.kills++;
    if (by && by.kind === 'hero') by.kills++;
    this.gems += m.def.gems;
    // Drops
    for (let i = 0; i < m.def.gems; i++) if (Math.random() < 0.6 || m.def.boss) this.dropItem('gem', m.x + rand(-0.6, 0.6), m.z + rand(-0.6, 0.6));
    if (Math.random() < 0.3) this.dropItem('arrows', m.x + rand(-0.4, 0.4), m.z + rand(-0.4, 0.4), null, 6);
    else if (Math.random() < 0.18) this.dropItem('food', m.x + rand(-0.4, 0.4), m.z + rand(-0.4, 0.4));
    if (m.def.splits) {
      for (const s of [-1, 1]) this.spawnMob(m.def.splits, m.x + s * 0.5, m.z + s * 0.3, { state: 'chase', stateT: 0, vx: s * 3, vz: rand(-2, 2) });
    }
    this.emit('kill', { mob: m, by });
    if (m.def.boss) {
      this.blasts = [];
      for (const o of this.mobs) if (o.alive && o !== m) { o.alive = false; o.deadT = 0; this.emit('kill', { mob: o, by: null }); }
      this.emit('bossDown', { mob: m });
    }
  }

  hurtHero(h, dmg, from) {
    if (!h.alive || h.rollT > 0 || h.safeT > 0 || this.phase !== 'play') return false;
    h.hp -= dmg;
    h.hurtT = 0.3;
    h.safeT = 0.45; // a moment to get away
    if (from) {
      const a = Math.atan2(h.z - from.z, h.x - from.x);
      h.x += Math.cos(a) * 0.35; h.z += Math.sin(a) * 0.35;
      this.collide(h);
    }
    this.emit('heroHit', { hero: h, dmg, at: { x: h.x, z: h.z } });
    if (h.hp <= 0) {
      h.hp = 0;
      h.alive = false;
      h.deadT = 0;
      if (!this.demo) this.lives--;
      this.emit('heroDown', { hero: h, lives: this.lives });
    }
    return true;
  }

  respawn(h) {
    const mate = this.heroes.find((o) => o !== h && o.alive);
    if (!this.demo && !mate && this.lives <= 0) return;
    const cp = this.checkpoint;
    // Back next to your partner, or at the entrance of the last room you reached
    if (mate) { h.x = mate.x - Math.cos(mate.face); h.z = mate.z - Math.sin(mate.face); }
    else if (this.room) { const g = this.room.entry || [cp.x + cp.w / 2, cp.z + cp.h / 2]; h.x = g[0]; h.z = g[1]; }
    else { h.x = cp.x + cp.w / 2; h.z = cp.z + cp.h / 2; }
    this.collide(h);
    h.alive = true; h.hp = h.maxHp; h.deadT = 0; h.safeT = 2; h.rollT = 0;
    this.emit('respawn', { hero: h });
  }

  // ---------------------------------------------------------------- rooms
  updateRooms(dt) {
    if (this.room) {
      const r = this.room;
      const left = this.mobs.some((m) => m.alive);
      if (!left) {
        if (r.wave + 1 < r.waves.length) { r.nextWaveT = (r.nextWaveT ?? 1.2) - dt; if (r.nextWaveT <= 0) { r.nextWaveT = undefined; this.startWave(r); } }
        else {
          r.cleared = true;
          r.active = false;
          this.setGates(r, false);
          this.room = null;
          this.checkpoint = r;
          this.emit('roomClear', { room: r, last: !!r.boss });
          // A treat for clearing a room
          for (const h of this.heroes) if (h.alive) h.hp = Math.min(h.maxHp, h.hp + 20);
          if (r.boss) this.finish(true);
          // A relic room: the object appears on its pedestal in the middle
          if (r.relic) { this.dropItem('relic', r.x + r.w / 2, r.z + r.h / 2); this.emit('relicShown', { relic: this.level.relic }); }
        }
      }
      return;
    }
    // Walk into an uncleared room: shut the gates once every living hero is inside.
    for (const r of this.rooms) {
      if (r.cleared) continue;
      const live = this.heroes.filter((h) => h.alive);
      const inside = (h) => h.x > r.x + 0.6 && h.x < r.x + r.w - 0.6 && h.z > r.z + 0.6 && h.z < r.z + r.h - 0.6;
      if (live.length && live.some(inside)) {
        // Bring a partner who's still in the corridor in with you.
        const first = live.find(inside);
        for (const h of live) if (!inside(h)) { h.x = first.x - Math.cos(first.face) * 0.8; h.z = first.z - Math.sin(first.face) * 0.8; this.collide(h); }
        r.entry = [first.x, first.z];
        this.room = r;
        r.active = true;
        this.setGates(r, true);
        // Anything standing in a gate gets nudged inside
        for (const h of this.heroes) this.collide(h);
        this.emit('roomStart', { room: r });
        this.startWave(r);
        if (r.boss) this.emit('bossStart', { room: r });
        return;
      }
    }
  }

  // ---------------------------------------------------------------- mobs
  nearestHero(m) {
    let best = null, bd = Infinity;
    for (const h of this.heroes) {
      if (!h.alive) continue;
      const d = Math.hypot(h.x - m.x, h.z - m.z);
      if (d < bd) { bd = d; best = h; }
    }
    return best ? { h: best, d: bd } : null;
  }

  updateMob(m, dt) {
    if (!m.alive) { m.deadT += dt; return; }
    const def = m.def;
    m.hurtT = Math.max(0, m.hurtT - dt);
    m.stateT += dt;
    m.cd -= dt;
    // Knockback slides
    m.x += m.vx * dt; m.z += m.vz * dt;
    const fr = Math.exp(-8 * dt);
    m.vx *= fr; m.vz *= fr;

    if (m.state === 'spawn') {
      m.spawnDelay = (m.spawnDelay || 0) - dt;
      if (m.stateT > 0.9 + Math.max(0, m.spawnDelay)) this.setState(m, 'chase');
      this.collide(m);
      return;
    }
    const near = this.nearestHero(m);
    if (!near || this.phase !== 'play') { m.moving = false; this.collide(m); return; }
    const { h, d } = near;
    const toward = Math.atan2(h.z - m.z, h.x - m.x);
    let move = 0, dir = toward;

    if (def.boss) { this.updateBoss(m, dt, h, d, toward); return; }

    switch (m.state) {
      case 'chase': {
        m.face = toward;
        if (def.ranged) {
          // Keep a good shooting distance and shoot with a clear line.
          const see = d < def.reach && this.clearLine(m.x, m.z, h.x, h.z);
          // Back away a little when you get close (slowly, so you can catch them)
          if (d < 3) { move = 0.55; dir = toward + Math.PI + Math.sin(this.time + m.id) * 0.6; }
          else if (!see) move = 1;
          else if (m.cd <= 0) this.setState(m, 'windup');
          else { move = 0.4; dir = toward + Math.PI / 2 * (m.id % 2 ? 1 : -1); }
        } else if (d - h.r - m.r < (def.lunge ? def.reach : def.reach - 0.3) && m.cd <= 0 && (!def.lunge || this.clearLine(m.x, m.z, h.x, h.z))) {
          this.setState(m, 'windup');
          if (def.explodes) { this.blasts.push({ x: m.x, z: m.z, r: 2.6, t: 0, life: def.windup, follow: m, color: 0xff6020 }); this.emit('fuse', { mob: m }); }
        } else move = 1;
        break;
      }
      case 'windup':
        m.face = def.explodes || def.lunge || def.ranged ? toward : m.face;
        if (def.explodes) move = 0.35; // still creeping toward you
        if (m.stateT >= def.windup) {
          if (def.explodes) { this.explode(m); return; }
          if (def.ranged) {
            this.shots.push({ id: this.nextId++, kind: def.shot || 'arrow', from: 'mob', owner: m, x: m.x, z: m.z,
              vx: Math.cos(m.face) * 13, vz: Math.sin(m.face) * 13, dmg: def.dmg, life: 1.3, hitIds: new Set() });
            this.emit('mobShoot', { mob: m });
            m.cd = def.cd; this.setState(m, 'chase');
          } else if (def.lunge) {
            m.lungeHit = false;
            this.setState(m, 'lunge');
          } else {
            // Melee swing: hits anyone still in front
            for (const o of this.heroes) {
              const dd = Math.hypot(o.x - m.x, o.z - m.z) - o.r - m.r;
              if (o.alive && dd < def.reach && Math.abs(angDiff(Math.atan2(o.z - m.z, o.x - m.x), m.face)) < 1.1) this.hurtHero(o, def.dmg, m);
            }
            this.emit('mobSwing', { mob: m });
            m.cd = def.cd; this.setState(m, 'recover');
          }
        }
        break;
      case 'lunge':
        m.x += Math.cos(m.face) * 10 * dt; m.z += Math.sin(m.face) * 10 * dt;
        for (const o of this.heroes) {
          if (!m.lungeHit && o.alive && Math.hypot(o.x - m.x, o.z - m.z) < o.r + m.r + 0.15) { if (this.hurtHero(o, def.dmg, m)) m.lungeHit = true; }
        }
        if (m.stateT > 0.35) { m.cd = def.cd; this.setState(m, 'recover'); }
        break;
      case 'recover':
        if (m.stateT > 0.4) this.setState(m, 'chase');
        break;
      default: this.setState(m, 'chase');
    }
    if (move > 0) {
      const sp = def.speed * move * (m.hurtT > 0 ? 0.4 : 1);
      // Slimes hop
      const hop = m.kind === 'slime' || m.kind === 'slimelet' ? Math.max(0, Math.sin(this.time * 6 + m.id)) * 1.8 : 1;
      m.x += Math.cos(dir) * sp * hop * dt;
      m.z += Math.sin(dir) * sp * hop * dt;
      m.walk += sp * hop * dt * 2.2;
    }
    m.moving = move > 0;
    this.collide(m);
  }

  setState(m, s) { m.state = s; m.stateT = 0; }

  explode(m) {
    const at = { x: m.x, z: m.z };
    m.alive = false; m.deadT = 0;
    this.emit('explode', { at, by: m });
    for (const h of this.heroes) if (h.alive && Math.hypot(h.x - at.x, h.z - at.z) < 2.6) this.hurtHero(h, m.def.dmg, m);
    // It hurts other mobs too
    for (const o of this.mobs) if (o !== m && o.alive && Math.hypot(o.x - at.x, o.z - at.z) < 2.6) this.hurtMob(o, 25, { x: at.x, z: at.z, kind: 'blast', dmgDealt: 0, kills: 0 }, 6);
    this.blasts = this.blasts.filter((b) => b.follow !== m);
  }

  updateBoss(m, dt, h, d, toward) {
    const def = m.def;
    if (!m.phase2 && m.hp < m.maxHp / 2) { m.phase2 = true; this.emit('bossRage', { mob: m }); m.summonT = 1; }
    const fast = m.phase2 ? 0.7 : 1;
    m.summonT -= dt; m.volleyT -= dt;
    switch (m.state) {
      case 'chase': {
        m.face = toward;
        if (d < def.reach + 0.6 && m.cd <= 0) {
          this.setState(m, 'slam');
          this.blasts.push({ x: m.x + Math.cos(m.face) * 1.6, z: m.z + Math.sin(m.face) * 1.6, r: 3.2, t: 0, life: def.windup * fast, color: def.army ? 0xff6020 : 0xb040ff });
          this.emit('bossWindup', { mob: m, attack: 'slam' });
        } else if (m.volleyT <= 0) {
          this.setState(m, 'volley');
          m.volleyN = 0;
          this.emit('bossWindup', { mob: m, attack: 'volley' });
        } else if (m.summonT <= 0) {
          this.setState(m, 'summon');
          this.emit('bossWindup', { mob: m, attack: 'summon' });
        } else {
          const sp = def.speed * (d > 5 ? 1.3 : 0.8);
          m.x += Math.cos(toward) * sp * dt; m.z += Math.sin(toward) * sp * dt;
          m.walk += sp * dt * 1.5;
          m.moving = true;
        }
        break;
      }
      case 'slam':
        m.moving = false;
        if (m.stateT >= def.windup * fast) {
          const at = { x: m.x + Math.cos(m.face) * 1.6, z: m.z + Math.sin(m.face) * 1.6 };
          for (const o of this.heroes) if (o.alive && Math.hypot(o.x - at.x, o.z - at.z) < 3.2) this.hurtHero(o, def.dmg, at);
          this.emit('slam', { mob: m, at });
          m.cd = def.cd * fast;
          this.setState(m, 'recover');
        }
        break;
      case 'volley':
        m.moving = false;
        m.face = toward;
        // Fans of glowing bone bolts
        if (m.stateT > 0.6 + m.volleyN * 0.45 && m.volleyN < (m.phase2 ? 3 : 2)) {
          const n = m.phase2 ? 9 : 7;
          for (let i = 0; i < n; i++) {
            const a = toward + (i / (n - 1) - 0.5) * 1.6 + (m.volleyN % 2) * 0.1;
            this.shots.push({ id: this.nextId++, kind: def.army ? 'bullet' : 'bone', from: 'mob', owner: m, x: m.x + Math.cos(a) * 1.2, z: m.z + Math.sin(a) * 1.2,
              vx: Math.cos(a) * 8, vz: Math.sin(a) * 8, dmg: 9, life: 2.5, hitIds: new Set() });
          }
          m.volleyN++;
          this.emit('mobShoot', { mob: m, boss: true });
        }
        if (m.stateT > 0.6 + (m.phase2 ? 3 : 2) * 0.45 + 0.3) { m.volleyT = rand(6, 8) * fast; this.setState(m, 'recover'); }
        break;
      case 'summon':
        m.moving = false;
        if (m.stateT > 1.1) {
          const r = this.room;
          const kinds = m.phase2 ? ['skeleton', 'zombie', 'blastbug'] : ['zombie', 'skeleton'];
          const count = this.mobs.filter((o) => o.alive && !o.def.boss).length;
          if (r && count < 6) {
            kinds.forEach((k, i) => {
              const a = (i / kinds.length) * Math.PI * 2 + this.time;
              let x = m.x + Math.cos(a) * 3, z = m.z + Math.sin(a) * 3;
              if (this.solid(Math.floor(x), Math.floor(z))) { x = r.x + r.w / 2; z = r.z + r.h / 2; }
              this.spawnMob(k, x, z);
            });
          }
          m.summonT = rand(12, 15) * fast;
          this.setState(m, 'recover');
        }
        break;
      case 'recover':
        m.moving = false;
        if (m.stateT > 0.8 * fast) this.setState(m, 'chase');
        break;
      default: this.setState(m, 'chase');
    }
    this.collide(m);
  }

  // Bodies push each other apart
  separate() {
    const all = [...this.heroes.filter((h) => h.alive), ...this.mobs.filter((m) => m.alive)];
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i], b = all[j];
        const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), min = a.r + b.r;
        if (d >= min || d < 1e-6) continue;
        const push = (min - d) / 2, nx = dx / d, nz = dz / d;
        // Heavy things barely move
        const wa = a.def && a.def.boss ? 0.1 : 1, wb = b.def && b.def.boss ? 0.1 : 1;
        a.x -= nx * push * wa / ((wa + wb) / 2); a.z -= nz * push * wa / ((wa + wb) / 2);
        b.x += nx * push * wb / ((wa + wb) / 2); b.z += nz * push * wb / ((wa + wb) / 2);
      }
    }
    for (const e of all) this.collide(e);
  }

  // ---------------------------------------------------------------- shots, items
  updateShots(dt) {
    for (const s of this.shots) {
      s.life -= dt;
      const steps = 3;
      for (let k = 0; k < steps && s.life > 0; k++) {
        s.x += s.vx * dt / steps; s.z += s.vz * dt / steps;
        if (this.solid(Math.floor(s.x), Math.floor(s.z))) { s.life = 0; this.emit('shotWall', { shot: s }); break; }
        if (s.from === 'hero') {
          for (const m of this.mobs) {
            if (!m.alive || m.state === 'spawn' || s.hitIds.has(m.id)) continue;
            if (Math.hypot(m.x - s.x, m.z - s.z) < m.r + 0.2) {
              s.hitIds.add(m.id);
              this.hurtMob(m, s.dmg, s.owner, 2);
              if (!s.pierce) { s.life = 0; break; }
            }
          }
        } else {
          for (const h of this.heroes) {
            if (!h.alive || s.hitIds.has(h.id)) continue;
            if (Math.hypot(h.x - s.x, h.z - s.z) < h.r + 0.2) {
              s.hitIds.add(h.id);
              if (this.hurtHero(h, s.dmg, s)) s.life = 0;
            }
          }
        }
      }
    }
    this.shots = this.shots.filter((s) => s.life > 0);
  }

  updateItems(dt) {
    for (const it of this.items) {
      it.t += dt;
      if (it.type === 'gear' || it.t < 0.4) continue;
      for (const h of this.heroes) {
        if (!h.alive) continue;
        const d = Math.hypot(it.x - h.x, it.z - h.z);
        // Gems fly to you from a little way off
        if (it.type === 'gem' && d < 2.5) { it.x += (h.x - it.x) * Math.min(1, dt * 8); it.z += (h.z - it.z) * Math.min(1, dt * 8); }
        if (d < 0.7) {
          if (it.type === 'food' && h.hp >= h.maxHp) continue;
          it.taken = true;
          if (it.type === 'arrows') h.arrows += it.n;
          if (it.type === 'food') h.hp = Math.min(h.maxHp, h.hp + 25);
          this.emit('collect', { hero: h, item: it });
          if (it.type === 'relic') { this.emit('relic', { hero: h, relic: this.level.relic }); this.finish(true); }
          break;
        }
      }
    }
    this.items = this.items.filter((it) => !it.taken);
  }

  // ---------------------------------------------------------------- demo CPU
  // A simple hero AI for the menu background: walk to the next room, fight.
  cpuControls(h) {
    const s = { moveX: 0, moveY: 0, fireHeld: false, jab: false, hook: false, cross: false, upper: false, slipL: false, slipR: false };
    let tx, tz;
    const foe = this.mobs.filter((m) => m.alive && m.state !== 'spawn').sort((a, b) => Math.hypot(a.x - h.x, a.z - h.z) - Math.hypot(b.x - h.x, b.z - h.z))[0];
    if (foe) {
      const d = Math.hypot(foe.x - h.x, foe.z - h.z);
      tx = foe.x; tz = foe.z;
      if (d < 2.2) { s.fireHeld = true; if (d < 1.2) { tx = h.x * 2 - foe.x; tz = h.z * 2 - foe.z; } }
      else if (d < 9 && Math.random() < 0.03) s.hook = true;
      if (h.hp < 40 && h.potionCD <= 0) s.upper = true;
    } else {
      // Head for the next uncleared room through its corridor
      const next = this.rooms.find((r) => !r.cleared);
      if (!next) { // all done: start over
        return s;
      }
      const prev = this.rooms[next.index - 1];
      const cor = this.level.corridors[next.index - 1];
      const here = this.roomAt(Math.floor(h.x), Math.floor(h.z));
      const cx = cor.x + cor.w / 2, cz = cor.z + cor.h / 2;
      if (here === prev && Math.hypot(cx - h.x, cz - h.z) > 1.5) { tx = cx; tz = cz; }
      else { tx = next.x + next.w / 2; tz = next.z + next.h / 2; }
    }
    if (tx != null) {
      const dx = tx - h.x, dz = tz - h.z, d = Math.hypot(dx, dz);
      if (d > 0.3) { s.moveX = dx / d; s.moveY = -dz / d; }
    }
    return s;
  }
}
