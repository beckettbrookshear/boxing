// Mega Mix: one big world that mixes all four games. Walk around a sea of
// islands as a blocky hero, punch or sword your way past monsters and red
// soldiers, fly your jet between islands (engines off to glide, land on any
// flat ground), and step into the four landmarks to play the real games as
// missions. Win a mission to earn its trophy; collect all four.
// Pure game logic, drawn by render/world.js; worldui.js shows the HUD.
//
// Coordinates: y is up, the sea is at y = 0 and flat land at LAND_Y. A walker's
// `face` angle: 0 faces +x, PI/2 faces +z (toward the camera). The jet uses the
// Airplanes convention: yaw 0 = nose toward +z, pitch + = climbing.
//
// Controls:
//   On foot: stick / WASD move · A / J attack (hold to keep going) · X / L bow
//            B / K dodge roll · Y / I use (get in the jet, enter a landmark)
//   Flying:  stick / WASD steer (up = climb) · A / J guns · LT RT / Space boost
//            Y / I engines off / on; once landed and stopped, Y / I gets out

import { MOBS as DUNGEON_MOBS, MELEE as DUNGEON_MELEE, RANGED } from './dungeon.js';

export const LAND_Y = 2;
const SPAWN = { x: -26, z: -3 };          // on Home Island, next to the parked jet
export const WORLD_R = 650;           // fly past this and the jet turns back

// ------------------------------------------------------------------ the map
// Islands: flat ground at LAND_Y with solid hills on some. Runways are flat
// strips that are kept clear of trees.
export const ISLANDS = [
  { id: 'home', name: 'Home Island', x: 0, z: 0, r: 62, hills: [{ x: -38, z: 34, r: 13, h: 16 }],
    runway: { x: 0, z: -14, yaw: Math.PI / 2, len: 84, w: 10 } },
  { id: 'arena', name: 'Champion Island', x: 270, z: -150, r: 44, hills: [{ x: 292, z: -178, r: 10, h: 12 }] },
  { id: 'castle', name: 'Castle Island', x: -250, z: -230, r: 50, hills: [{ x: -282, z: -258, r: 13, h: 22 }] },
  { id: 'fort', name: 'Fort Island', x: -20, z: -380, r: 54, hills: [] },
  { id: 'airbase', name: 'Sky Base', x: 320, z: 210, r: 50, hills: [{ x: 345, z: 240, r: 10, h: 14 }],
    runway: { x: 312, z: 196, yaw: 0.4, len: 76, w: 10 } },
  { id: 'woods', name: 'Spider Woods', x: 110, z: 200, r: 36, hills: [{ x: 120, z: 210, r: 9, h: 10 }] },
  { id: 'beach', name: 'Bone Beach', x: -290, z: 80, r: 40, hills: [] },
];

// Landmarks: step up to the door (the south side, toward the camera) and press
// Y to play that game. `solid` is the radius you can't walk through.
export const LANDMARKS = [
  { kind: 'boxing', island: 'arena', name: 'Boxing Arena', x: 270, z: -150, solid: 9, icon: '🥊', goal: 'Beat the champion in the ring' },
  { kind: 'dungeon', island: 'castle', name: 'Dungeon Castle', x: -250, z: -232, solid: 10, icon: '⚔️', goal: 'Fight through the dungeon and beat the Bone King' },
  { kind: 'army', island: 'fort', name: 'Army Fort', x: -20, z: -385, solid: 9, icon: '🎯', goal: 'Climb the sniper tower and stop the red army' },
  { kind: 'air', island: 'airbase', name: 'Sky Base', x: 335, z: 172, solid: 7, icon: '✈️', goal: 'Win a dogfight: first to 3 shoot-downs' },
];
for (const l of LANDMARKS) l.door = { x: l.x, z: l.z + l.solid + 1.6 };
export const TROPHY_KINDS = LANDMARKS.map((l) => l.kind);

// Chests: what you find on each island
const CHESTS = [
  { x: 112, z: 186, gear: 'sword' },
  { x: -282, z: 96, gear: 'bow' },
  { x: -226, z: -205, gear: 'axe' },
  { x: 8, z: -352, gear: 'crossbow' },
  { x: 250, z: -128, gear: 'hammer' },
  { x: 16, z: 22, gear: 'arrows' },
];

// Monsters and soldiers that live on each island (they come back a while
// after you leave).
const NESTS = [
  { island: 'woods', kinds: ['spider', 'spider', 'spider', 'zombie', 'zombie'] },
  { island: 'beach', kinds: ['skeleton', 'skeleton', 'zombie', 'zombie', 'spider'] },
  { island: 'castle', kinds: ['skeleton', 'skeleton', 'zombie', 'zombie'] },
  { island: 'fort', kinds: ['soldier', 'soldier', 'soldier', 'soldier', 'soldier'] },
  { island: 'arena', kinds: ['zombie', 'zombie', 'soldier'] },
  { island: 'airbase', kinds: ['soldier', 'soldier', 'spider'] },
];

// Monster stats come from the Dungeon game; soldiers are new here.
export const MOBS = {
  zombie: DUNGEON_MOBS.zombie,
  skeleton: DUNGEON_MOBS.skeleton,
  spider: DUNGEON_MOBS.spider,
  soldier: { name: 'Soldier', hp: 30, speed: 2.0, r: 0.4, dmg: 6, reach: 12, windup: 0.55, cd: 1.9, gems: 1, ranged: true },
};
// Fists (boxing): every third punch is a big hook. Other weapons come from the Dungeon.
export const MELEE = {
  fists: { name: 'Fists', icon: '🥊', dmg: 8, reach: 1.45, arc: 1.8, cd: 0.26, push: 3, desc: 'Jab, cross, hook!' },
  ...DUNGEON_MELEE,
};
export const GEAR = { ...MELEE, ...RANGED };

const HERO_SPEED = 5.2, HERO_R = 0.38, HERO_HP = 100;
const ROLL_TIME = 0.35, ROLL_SPEED = 11, ROLL_CD = 0.8;
const REGEN_DELAY = 5, REGEN = 5;          // health back per second when out of a fight
const RESPAWN_TIME = 3, MOB_RESPAWN = 45;
const USE_R = 3.2;                          // how close to a door or the jet to use it

// The jet (same feel as the Airplanes game's Fighter Jet)
const JET = { cruise: 38, boost: 62, turn: 1.3, pitch: 1.1, bank: 0.85, gear: 1.0 };
const FLOOR = 8, CEILING = 160;
const SPOOL_UP = 0.6, SPOOL_DOWN = 1.6, GRAVITY = 9.8, LAND_MAX_SINK = 11;
const BULLET_SPEED = 160, GUN_CD = 0.09;

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
export const forwardOf = (yaw, pitch) => ({ x: Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: Math.cos(yaw) * Math.cos(pitch) });
const islandById = (id) => ISLANDS.find((i) => i.id === id);

// Repeatable random numbers, so trees are always in the same places.
function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function onRunway(rw, x, z, pad = 0) {
  const dx = x - rw.x, dz = z - rw.z;
  const along = dx * Math.sin(rw.yaw) + dz * Math.cos(rw.yaw), across = dx * Math.cos(rw.yaw) - dz * Math.sin(rw.yaw);
  return Math.abs(along) < rw.len / 2 + pad && Math.abs(across) < rw.w / 2 + pad;
}

// Trees: scattered on every island, away from runways, landmarks, chests and doors.
export const TREES = (() => {
  const rnd = seeded(99), list = [];
  for (const is of ISLANDS) {
    const n = Math.round(is.r * 0.45);
    for (let i = 0, tries = 0; i < n && tries < 400; tries++) {
      const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * (is.r - 4);
      const x = is.x + Math.cos(a) * d, z = is.z + Math.sin(a) * d;
      if (is.runway && onRunway(is.runway, x, z, 8)) continue;
      if (LANDMARKS.some((l) => Math.hypot(l.x - x, l.z - z) < l.solid + 7)) continue;
      if (CHESTS.some((c) => Math.hypot(c.x - x, c.z - z) < 4)) continue;
      if (is.hills.some((h) => Math.hypot(h.x - x, h.z - z) < h.r + 1)) continue;
      if (is.id === 'home' && Math.hypot(x - SPAWN.x, z - SPAWN.z) < 10) continue;   // the spawn
      list.push({ x, z, r: 0.6, h: 3 + rnd() * 2.5, kind: rnd() < 0.3 ? 'pine' : 'oak' });
      i++;
    }
  }
  return list;
})();

// What's under a point: { h, kind: 'sea' | 'land' | 'hill', island }
export function groundAt(x, z) {
  for (const is of ISLANDS) {
    if (Math.abs(x - is.x) > is.r || Math.abs(z - is.z) > is.r) continue;
    if (Math.hypot(x - is.x, z - is.z) > is.r) continue;
    for (const h of is.hills) {
      const d = Math.hypot(x - h.x, z - h.z);
      if (d < h.r) return { h: LAND_Y + h.h * (1 - d / h.r), kind: 'hill', island: is };
    }
    return { h: LAND_Y, kind: 'land', island: is };
  }
  return { h: 0, kind: 'sea', island: null };
}

export class World {
  constructor({ input = null, demo = false } = {}) {
    this.input = input;
    this.demo = demo;
    this.listeners = [];
    this.time = 0;
    this.nextId = 1;
    this.trophies = {};
    this.allDone = false;
    this.mobs = [];
    this.shots = [];
    this.bullets = [];
    this.items = [];
    this.blasts = [];       // (unused here; the dungeon renderer's warning circles)
    this.chests = CHESTS.map((c) => ({ ...c, id: this.nextId++, open: false }));
    // Walls you can't walk through: trees, landmarks, hills
    this.solids = [
      ...TREES.map((t) => ({ x: t.x, z: t.z, r: t.r })),
      ...LANDMARKS.map((l) => ({ x: l.x, z: l.z, r: l.solid })),
      ...ISLANDS.flatMap((is) => is.hills.map((h) => ({ x: h.x, z: h.z, r: h.r * 0.92 }))),
    ];
    this.nests = NESTS.map((n) => ({ ...n, mobs: [], deadT: 0 }));
    for (const n of this.nests) this.fillNest(n);

    this.hero = {
      id: this.nextId++, kind: 'hero', slot: 0, name: 'YOU', color: 0x2f7de0,
      x: SPAWN.x, z: SPAWN.z, y: LAND_Y, r: HERO_R, face: -Math.PI / 2,
      hp: HERO_HP, maxHp: HERO_HP, alive: true, deadT: 0,
      melee: 'fists', ranged: null, arrows: 0,
      attackCD: 0, swingT: 0, combo: 0, shootCD: 0, shootT: 0,
      rollT: 0, rollCD: 0, rollDir: 0, hurtT: 0, safeT: 0, calmT: 99,
      moving: false, walk: 0, kills: 0, dmgDealt: 0, inJet: false, use: null,
    };
    this.jet = this.newJet();
  }

  on(fn) { this.listeners.push(fn); }
  emit(type, data = {}) { const e = { type, ...data }; for (const fn of this.listeners) fn(e, this); }

  // ---------------------------------------------------------------- setup
  newJet() {
    const rw = ISLANDS[0].runway;
    return {
      x: rw.x - rw.len / 2 + 10, z: rw.z, y: LAND_Y + JET.gear, yaw: rw.yaw, pitch: 0, roll: 0,
      speed: 0, spool: 0, engineOn: false, landed: true, sink: 0, agl: 0, boost: 1, boosting: false,
      gunCD: 0, alive: true, deadT: 0, vel: { x: 0, y: 0, z: 0 }, warn: null, status: null,
    };
  }

  fillNest(n) {
    const is = islandById(n.island);
    n.mobs = n.kinds.map((kind) => {
      let x, z, tries = 0;
      do {
        const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * (is.r - 6);
        x = is.x + Math.cos(a) * d; z = is.z + Math.sin(a) * d; tries++;
      } while (tries < 40 && (groundAt(x, z).kind !== 'land' || this.blocked(x, z, 1) || LANDMARKS.some((l) => Math.hypot(l.door.x - x, l.door.z - z) < 8)));
      return this.spawnMob(kind, x, z, n);
    });
  }

  spawnMob(kind, x, z, nest) {
    const def = MOBS[kind];
    const m = {
      id: this.nextId++, kind, def, x, z, y: LAND_Y, r: def.r, face: Math.random() * 6.28,
      hp: def.hp, maxHp: def.hp, alive: true, deadT: 0, home: { x, z }, nest,
      state: 'idle', stateT: rand(0, 2), cd: rand(0.5, 1.5), hurtT: 0, vx: 0, vz: 0,
      walk: 0, moving: false, wanderT: rand(1, 4), wanderA: Math.random() * 6.28,
    };
    this.mobs.push(m);
    return m;
  }

  blocked(x, z, r) { return this.solids.some((s) => Math.hypot(s.x - x, s.z - z) < s.r + r); }

  // Keep a walker on land and out of trees, hills and buildings.
  walkTo(e, nx, nz) {
    const ok = (x, z) => groundAt(x, z).kind === 'land';
    if (ok(nx, nz)) { e.x = nx; e.z = nz; } else if (ok(nx, e.z)) e.x = nx; else if (ok(e.x, nz)) e.z = nz;
    for (const s of this.solids) {
      if (Math.abs(s.x - e.x) > s.r + e.r || Math.abs(s.z - e.z) > s.r + e.r) continue;
      const dx = e.x - s.x, dz = e.z - s.z, d = Math.hypot(dx, dz), min = s.r + e.r;
      if (d < min && d > 1e-6) { e.x = s.x + (dx / d) * min; e.z = s.z + (dz / d) * min; }
    }
    if (!ok(e.x, e.z)) { // pushed into the sea by a tree: step back toward the island
      const g = groundAt(e.x, e.z), is = g.island || ISLANDS.reduce((a, b) => (Math.hypot(b.x - e.x, b.z - e.z) - b.r < Math.hypot(a.x - e.x, a.z - e.z) - a.r ? b : a));
      const a = Math.atan2(e.z - is.z, e.x - is.x);
      e.x = is.x + Math.cos(a) * (is.r - 0.5); e.z = is.z + Math.sin(a) * (is.r - 0.5);
    }
  }

  // ---------------------------------------------------------------- update
  update(dt) {
    if (dt <= 0) return;
    dt = Math.min(dt, 0.05);
    this.time += dt;
    const s = this.demo ? {} : this.controls();
    if (this.hero.inJet) this.flyJet(s, dt);
    else this.updateHero(s, dt);
    if (!this.hero.inJet && this.jet.alive) this.parkedJet(dt);
    if (!this.jet.alive) {
      this.jet.deadT += dt;
      if (this.jet.deadT > RESPAWN_TIME) { this.jet = this.newJet(); this.emit('jetBack'); }
    }
    for (const m of this.mobs) this.updateMob(m, dt);
    this.mobs = this.mobs.filter((m) => m.alive || m.deadT < 1.2);
    this.updateNests(dt);
    this.updateShots(dt);
    this.updateBullets(dt);
    this.updateItems(dt);
  }

  controls() { return this.input ? this.input.state : {}; }

  // ---------------------------------------------------------------- on foot
  updateHero(s, dt) {
    const h = this.hero;
    h.hurtT = Math.max(0, h.hurtT - dt);
    h.safeT = Math.max(0, h.safeT - dt);
    if (!h.alive) {
      h.deadT += dt;
      if (h.deadT > RESPAWN_TIME) this.respawnHero();
      return;
    }
    h.calmT += dt;
    if (h.calmT > REGEN_DELAY && h.hp < h.maxHp) h.hp = Math.min(h.maxHp, h.hp + REGEN * dt);
    h.attackCD -= dt; h.shootCD -= dt; h.rollCD -= dt;
    h.swingT = Math.max(0, h.swingT - dt);
    h.shootT = Math.max(0, h.shootT - dt);

    let mx = s.moveX || 0, mz = -(s.moveY || 0);
    const mag = Math.hypot(mx, mz);
    if (mag > 0.15) h.face = Math.atan2(mz, mx);
    if (s.cross && h.rollCD <= 0 && h.rollT <= 0) {
      h.rollT = ROLL_TIME; h.rollCD = ROLL_CD;
      h.rollDir = mag > 0.15 ? Math.atan2(mz, mx) : h.face;
      h.face = h.rollDir;
      this.emit('roll', { hero: h });
    }
    let speed = HERO_SPEED;
    if (h.swingT > 0) speed *= 0.5;
    if (h.rollT > 0) { h.rollT -= dt; mx = Math.cos(h.rollDir); mz = Math.sin(h.rollDir); speed = ROLL_SPEED; } else if (mag > 1) { mx /= mag; mz /= mag; }
    const ox = h.x, oz = h.z;
    this.walkTo(h, h.x + mx * speed * dt, h.z + mz * speed * dt);
    const moved = Math.hypot(h.x - ox, h.z - oz);
    h.moving = moved > 0.01;
    h.walk += moved * 2.2;

    if (h.rollT <= 0) {
      if ((s.fireHeld || s.jab) && h.attackCD <= 0) this.swing(h);
      if (s.hook && h.shootCD <= 0) this.shoot(h);
    }

    // What Y would do here: get in the jet, or enter a landmark
    h.use = null;
    const j = this.jet;
    if (j.alive && j.landed && j.speed < 3 && Math.hypot(j.x - h.x, j.z - h.z) < USE_R + 1.5) h.use = { kind: 'jet', x: j.x, z: j.z, label: 'Fly the jet' };
    for (const l of LANDMARKS) {
      if (Math.hypot(l.door.x - h.x, l.door.z - h.z) < USE_R) h.use = { kind: 'mission', landmark: l, x: l.door.x, z: l.door.z, label: `${l.icon} ${l.name}: ${l.goal}` };
    }
    if (s.upper && h.use) {
      if (h.use.kind === 'jet') this.board();
      else this.emit('mission', { kind: h.use.landmark.kind, landmark: h.use.landmark });
    }

    // Chests open when you walk up to them
    for (const c of this.chests) {
      if (c.open || Math.hypot(c.x - h.x, c.z - h.z) > 1.5) continue;
      c.open = true;
      this.giveGear(h, c.gear);
      this.emit('chest', { chest: c, hero: h, gear: c.gear });
    }
  }

  giveGear(h, gear) {
    if (gear === 'arrows') { h.arrows += 20; if (!h.ranged) h.ranged = 'bow'; return; }
    if (RANGED[gear]) { h.ranged = gear; h.arrows += 15; } else h.melee = gear;
  }

  respawnHero() {
    const h = this.hero;
    Object.assign(h, { x: SPAWN.x, z: SPAWN.z, alive: true, hp: h.maxHp, deadT: 0, safeT: 2, rollT: 0, inJet: false });
    this.emit('respawn', { hero: h });
  }

  autoAim(h, range, cone) {
    let best = null, bd = Infinity;
    for (const m of this.mobs) {
      if (!m.alive) continue;
      const dx = m.x - h.x, dz = m.z - h.z, d = Math.hypot(dx, dz);
      if (d > range) continue;
      const off = Math.abs(wrap(Math.atan2(dz, dx) - h.face));
      if (off > cone) continue;
      if (d + off * 3 < bd) { bd = d + off * 3; best = m; }
    }
    if (best) h.face = Math.atan2(best.z - h.z, best.x - h.x);
    return best;
  }

  swing(h) {
    const w = MELEE[h.melee];
    h.combo = (h.combo + 1) % 3;
    const big = h.combo === 0;
    h.attackCD = w.cd * (big ? 1.3 : 1);
    h.swingT = Math.min(0.3, w.cd * 0.85);
    this.autoAim(h, w.reach + 1.5, 1.2);
    const dmg = w.dmg * (big ? 1.8 : 1);
    let hit = 0;
    for (const m of this.mobs) {
      if (!m.alive) continue;
      const dx = m.x - h.x, dz = m.z - h.z, d = Math.hypot(dx, dz) - m.r;
      if (d > w.reach) continue;
      if (w.arc < Math.PI * 2 && Math.abs(wrap(Math.atan2(dz, dx) - h.face)) > w.arc / 2 + 0.2) continue;
      this.hurtMob(m, dmg, h, w.push * (big ? 1.5 : 1));
      hit++;
    }
    this.emit('swing', { hero: h, weapon: h.melee, big, hit });
  }

  shoot(h) {
    if (!h.ranged) { h.shootCD = 0.4; this.emit('nope', { why: 'bow' }); return; }
    const w = RANGED[h.ranged];
    if (h.arrows <= 0) { h.shootCD = 0.3; this.emit('nope', { why: 'arrows' }); return; }
    h.arrows--;
    h.shootCD = w.cd;
    h.shootT = 0.25;
    this.autoAim(h, 18, 0.5);
    for (let i = 0; i < w.n; i++) {
      const a = h.face + (w.n > 1 ? (i / (w.n - 1) - 0.5) * w.spread * 2 : 0);
      this.shots.push({ id: this.nextId++, kind: h.ranged === 'crossbow' ? 'bolt' : 'arrow', from: 'hero', owner: h,
        x: h.x + Math.cos(a) * 0.5, z: h.z + Math.sin(a) * 0.5, vx: Math.cos(a) * w.speed, vz: Math.sin(a) * w.speed,
        dmg: w.dmg, pierce: w.pierce, hitIds: new Set(), life: 1.4 });
    }
    this.emit('shoot', { hero: h });
  }

  hurtMob(m, dmg, by, push = 0) {
    if (!m.alive) return;
    dmg = Math.round(dmg);
    m.hp -= dmg;
    m.hurtT = 0.18;
    m.state = m.state === 'idle' ? 'chase' : m.state;   // you woke it up
    if (by) {
      if (by.dmgDealt != null) by.dmgDealt += dmg;
      const a = Math.atan2(m.z - by.z, m.x - by.x);
      m.vx += Math.cos(a) * push; m.vz += Math.sin(a) * push;
    }
    this.emit('hit', { target: m, dmg, by, at: { x: m.x, z: m.z } });
    if (m.hp <= 0) {
      m.alive = false; m.deadT = 0;
      this.hero.kills++;
      if (Math.random() < 0.3) this.items.push({ id: this.nextId++, type: 'food', x: m.x, z: m.z, t: 0 });
      else if (this.hero.ranged && Math.random() < 0.35) this.items.push({ id: this.nextId++, type: 'arrows', n: 6, x: m.x, z: m.z, t: 0 });
      this.emit('kill', { mob: m, by });
    }
  }

  hurtHero(dmg, from) {
    const h = this.hero;
    if (!h.alive || h.inJet || h.rollT > 0 || h.safeT > 0) return false;
    h.hp -= dmg; h.hurtT = 0.3; h.safeT = 0.45; h.calmT = 0;
    if (from) { const a = Math.atan2(h.z - from.z, h.x - from.x); this.walkTo(h, h.x + Math.cos(a) * 0.35, h.z + Math.sin(a) * 0.35); }
    this.emit('heroHit', { hero: h, dmg, at: { x: h.x, z: h.z } });
    if (h.hp <= 0) { h.hp = 0; h.alive = false; h.deadT = 0; this.emit('heroDown', { hero: h }); }
    return true;
  }

  // ---------------------------------------------------------------- monsters
  updateMob(m, dt) {
    if (!m.alive) { m.deadT += dt; return; }
    const def = m.def, h = this.hero;
    m.hurtT = Math.max(0, m.hurtT - dt);
    m.stateT += dt; m.cd -= dt;
    // Knockback
    if (m.vx || m.vz) { this.walkTo(m, m.x + m.vx * dt, m.z + m.vz * dt); const fr = Math.exp(-8 * dt); m.vx *= fr; m.vz *= fr; if (Math.abs(m.vx) + Math.abs(m.vz) < 0.05) m.vx = m.vz = 0; }
    const sameIsland = !h.inJet && h.alive && groundAt(h.x, h.z).island === groundAt(m.x, m.z).island;
    const d = Math.hypot(h.x - m.x, h.z - m.z);
    const toward = Math.atan2(h.z - m.z, h.x - m.x);
    let move = 0, dir = toward;
    // Asleep / wandering until you come close; give up if you run far off
    if (m.state === 'idle') {
      m.wanderT -= dt;
      if (m.wanderT <= 0) { m.wanderT = rand(2, 5); m.wanderA = Math.random() * 6.28; m.wanderGo = Math.random() < 0.6; }
      if (m.wanderGo) { move = 0.35; dir = m.wanderA; if (Math.hypot(m.x - m.home.x, m.z - m.home.z) > 8) dir = Math.atan2(m.home.z - m.z, m.home.x - m.x); }
      m.face = dir;
      if (sameIsland && d < 13) m.state = 'chase';
    } else if (!sameIsland || d > 26) {
      m.state = 'idle';
    } else {
      switch (m.state) {
        case 'chase':
          m.face = toward;
          if (def.ranged) {
            if (d < 3) { move = 0.55; dir = toward + Math.PI; } else if (d > def.reach) move = 1;
            else if (m.cd <= 0) { m.state = 'windup'; m.stateT = 0; } else { move = 0.4; dir = toward + Math.PI / 2 * (m.id % 2 ? 1 : -1); }
          } else if (d - h.r - m.r < (def.lunge ? def.reach : def.reach - 0.3) && m.cd <= 0) {
            m.state = 'windup'; m.stateT = 0;
          } else move = 1;
          break;
        case 'windup':
          m.face = toward;
          if (m.stateT >= def.windup) {
            if (def.ranged) {
              this.shots.push({ id: this.nextId++, kind: m.kind === 'soldier' ? 'bullet' : 'arrow', from: 'mob', owner: m, x: m.x, z: m.z,
                vx: Math.cos(m.face) * (m.kind === 'soldier' ? 20 : 13), vz: Math.sin(m.face) * (m.kind === 'soldier' ? 20 : 13), dmg: def.dmg, life: 1.2, hitIds: new Set() });
              this.emit('mobShoot', { mob: m });
              m.cd = def.cd; m.state = 'chase'; m.stateT = 0;
            } else if (def.lunge) {
              m.state = 'lunge'; m.stateT = 0; m.lungeHit = false;
            } else {
              if (h.alive && d - h.r - m.r < def.reach && Math.abs(wrap(toward - m.face)) < 1.1) this.hurtHero(def.dmg, m);
              this.emit('mobSwing', { mob: m });
              m.cd = def.cd; m.state = 'recover'; m.stateT = 0;
            }
          }
          break;
        case 'lunge':
          this.walkTo(m, m.x + Math.cos(m.face) * 10 * dt, m.z + Math.sin(m.face) * 10 * dt);
          if (!m.lungeHit && Math.hypot(h.x - m.x, h.z - m.z) < h.r + m.r + 0.15 && this.hurtHero(def.dmg, m)) m.lungeHit = true;
          if (m.stateT > 0.35) { m.cd = def.cd; m.state = 'recover'; m.stateT = 0; }
          break;
        case 'recover':
          if (m.stateT > 0.45) { m.state = 'chase'; m.stateT = 0; }
          break;
        default: m.state = 'chase';
      }
    }
    if (move > 0) {
      const sp = def.speed * move * (m.hurtT > 0 ? 0.4 : 1);
      const ox = m.x, oz = m.z;
      this.walkTo(m, m.x + Math.cos(dir) * sp * dt, m.z + Math.sin(dir) * sp * dt);
      m.walk += Math.hypot(m.x - ox, m.z - oz) * 2.2;
    }
    m.moving = move > 0;
    // Bump into the hero instead of standing inside them
    if (h.alive && !h.inJet && d < h.r + m.r && d > 1e-6) { m.x = h.x - Math.cos(toward) * (h.r + m.r); m.z = h.z - Math.sin(toward) * (h.r + m.r); }
  }

  // A nest's monsters come back once they're all gone and you're elsewhere.
  updateNests(dt) {
    const h = this.hero;
    for (const n of this.nests) {
      if (n.mobs.some((m) => m.alive)) { n.deadT = 0; continue; }
      n.deadT += dt;
      const here = groundAt(h.x, h.z).island;
      if (n.deadT > MOB_RESPAWN && (!here || here.id !== n.island || h.inJet)) { n.deadT = 0; this.fillNest(n); }
    }
  }

  updateShots(dt) {
    const h = this.hero;
    for (const s of this.shots) {
      s.life -= dt;
      for (let k = 0; k < 3 && s.life > 0; k++) {
        s.x += s.vx * dt / 3; s.z += s.vz * dt / 3;
        if (this.solids.some((o) => Math.hypot(o.x - s.x, o.z - s.z) < o.r)) { s.life = 0; this.emit('shotWall', { shot: s }); break; }
        if (s.from === 'hero') {
          for (const m of this.mobs) {
            if (!m.alive || s.hitIds.has(m.id) || Math.hypot(m.x - s.x, m.z - s.z) > m.r + 0.25) continue;
            s.hitIds.add(m.id);
            this.hurtMob(m, s.dmg, h, 2);
            if (!s.pierce) { s.life = 0; break; }
          }
        } else if (h.alive && !h.inJet && Math.hypot(h.x - s.x, h.z - s.z) < h.r + 0.2 && !s.hitIds.has(h.id)) {
          s.hitIds.add(h.id);
          if (this.hurtHero(s.dmg, s)) s.life = 0;
        }
      }
    }
    this.shots = this.shots.filter((s) => s.life > 0);
  }

  updateItems(dt) {
    const h = this.hero;
    for (const it of this.items) {
      it.t += dt;
      if (it.t > 30) it.taken = true;
      if (!h.alive || h.inJet || it.t < 0.4 || Math.hypot(it.x - h.x, it.z - h.z) > 0.9) continue;
      if (it.type === 'food') { if (h.hp >= h.maxHp) continue; h.hp = Math.min(h.maxHp, h.hp + 25); }
      if (it.type === 'arrows') h.arrows += it.n;
      it.taken = true;
      this.emit('collect', { item: it });
    }
    this.items = this.items.filter((it) => !it.taken);
  }

  // ---------------------------------------------------------------- the jet
  board() {
    const h = this.hero, j = this.jet;
    h.inJet = true;
    h.x = j.x; h.z = j.z;
    j.engineOn = true;
    this.emit('board');
  }

  getOut() {
    const h = this.hero, j = this.jet;
    // Step out beside the left wing (or wherever there's ground)
    const side = j.yaw + Math.PI / 2;
    const spots = [[Math.sin(side) * 3.5, Math.cos(side) * 3.5], [-Math.sin(side) * 3.5, -Math.cos(side) * 3.5], [-Math.sin(j.yaw) * 5, -Math.cos(j.yaw) * 5], [0, 0]];
    const [dx, dz] = spots.find(([a, b]) => groundAt(j.x + a, j.z + b).kind === 'land' && !this.blocked(j.x + a, j.z + b, h.r)) || [0, 0];
    h.x = j.x + dx; h.z = j.z + dz;
    h.inJet = false;
    h.face = Math.atan2(dz, dx);
    j.engineOn = false;
    this.emit('getOut');
  }

  parkedJet(dt) {
    const j = this.jet;
    j.spool = Math.max(0, j.spool - SPOOL_DOWN * dt);
    j.speed = Math.max(0, j.speed - 10 * dt);
    j.boost = Math.min(1, j.boost + 0.2 * dt);
  }

  flyJet(s, dt) {
    const j = this.jet, h = this.hero;
    if (!j.alive) return;
    h.x = j.x; h.z = j.z;
    j.gunCD -= dt;
    if (s.upper) {
      if (j.landed && j.speed < 4) { this.getOut(); return; }
      j.engineOn = !j.engineOn;
      this.emit('engine', { on: j.engineOn });
    }
    // Pulling back on the ground starts the engines by themselves
    if (j.landed && (s.moveY || 0) > 0.2 && !j.engineOn) { j.engineOn = true; this.emit('engine', { on: true }); }
    j.spool = clamp(j.spool + (j.engineOn ? SPOOL_UP : -SPOOL_DOWN) * dt, 0, 1);
    if (s.fireHeld && j.gunCD <= 0 && !j.landed) this.fireGun();
    if (j.landed) this.jetGround(s, dt); else this.jetAir(s, dt);
  }

  jetAir(s, dt) {
    const j = this.jet;
    let turn = clamp(s.moveX || 0, -1, 1), pitchIn = clamp(s.moveY || 0, -1, 1);
    j.warn = null;
    if (Math.hypot(j.x, j.z) > WORLD_R) { turn = clamp(-wrap(Math.atan2(-j.x, -j.z) - j.yaw) * 2, -1, 1); j.warn = 'TURN BACK'; }
    const below = groundAt(j.x, j.z);
    j.agl = j.y - below.h;
    const powered = j.spool > 0.5;
    if (j.agl < FLOOR && below.kind !== 'land' && powered) { pitchIn = Math.max(pitchIn, (FLOOR - j.agl) / 4); j.warn = 'PULL UP'; }
    if (j.y > CEILING) pitchIn = Math.min(pitchIn, -(j.y - CEILING) / 10);
    j.yaw = wrap(j.yaw - turn * JET.turn * dt);
    const stall = clamp(1 - j.speed / (JET.cruise * 0.55), 0, 1);
    j.pitch = clamp(j.pitch + pitchIn * JET.pitch * dt, -1, 1);
    if (Math.abs(pitchIn) < 0.1) j.pitch *= 1 - 0.6 * dt;
    if (stall > 0) j.pitch = Math.max(-0.9, j.pitch - stall * 0.9 * dt);
    j.boosting = !!s.block && j.boost > 0.02 && j.spool > 0.9;
    j.boost = clamp(j.boost + (j.boosting ? -0.4 : 0.18) * dt, 0, 1);
    const f = forwardOf(j.yaw, j.pitch);
    const target = j.boosting ? JET.boost : JET.cruise;
    j.speed = clamp(j.speed + ((target - j.speed) * 2 * j.spool + (-GRAVITY * f.y * 1.2 - 0.04 * j.speed) * (1 - j.spool)) * dt, 0, JET.boost * 1.1);
    j.sink += ((1 - j.spool) * (2.5 + 9 * stall) - j.sink) * (1 - Math.exp(-2 * dt));
    j.roll += (turn * JET.bank - j.roll) * (1 - Math.exp(-5 * dt));
    j.vel = { x: f.x * j.speed, y: f.y * j.speed - j.sink, z: f.z * j.speed };
    // Over flat land with power: ease the descent so a low, gentle approach lands
    if (below.kind === 'land' && j.agl < 14 && powered) j.vel.y = Math.max(j.vel.y, -(2.5 + j.agl * 0.6));
    j.x += j.vel.x * dt; j.y += j.vel.y * dt; j.z += j.vel.z * dt;
    const g = groundAt(j.x, j.z);
    if (j.y - JET.gear <= g.h) {
      // (forgiving: a bank or a nose a little down still counts as a landing)
      if (g.kind === 'land' && j.vel.y > -LAND_MAX_SINK && Math.abs(j.roll) < 1.0 && j.pitch > -0.6) {
        Object.assign(j, { landed: true, y: g.h + JET.gear, pitch: 0, roll: 0, sink: 0, boosting: false });
        this.emit('landed');
      } else this.crashJet(g.kind === 'sea' ? 'splash' : 'crash');
    }
    j.status = j.spool < 0.05 ? 'ENGINE OFF · gliding (Y / I to restart)' : j.spool < 1 && j.engineOn ? 'ENGINE STARTING' : null;
    if (j.spool < 0.05 && stall > 0.3) j.warn = 'STALL';
  }

  jetGround(s, dt) {
    const j = this.jet;
    j.warn = null;
    j.boosting = false;
    const pitchIn = clamp(s.moveY || 0, -1, 1);
    j.yaw = wrap(j.yaw - clamp(s.moveX || 0, -1, 1) * JET.turn * 0.7 * dt);
    const rolling = j.spool > 0.5 && (pitchIn > 0.2 || s.block);
    if (rolling) {
      j.speed += (JET.cruise - j.speed) * 0.9 * dt;
      if (j.speed > JET.cruise * 0.6 && pitchIn > 0.2) {
        j.landed = false; j.pitch = 0.25; j.y += 0.3;
        this.emit('takeoff');
        return;
      }
    } else j.speed = Math.max(0, j.speed - (8 + j.speed * 0.4) * dt);
    j.x += Math.sin(j.yaw) * j.speed * dt;
    j.z += Math.cos(j.yaw) * j.speed * dt;
    j.pitch *= 1 - Math.min(1, 6 * dt);
    j.roll *= 1 - Math.min(1, 6 * dt);
    j.vel = { x: Math.sin(j.yaw) * j.speed, y: 0, z: Math.cos(j.yaw) * j.speed };
    const g = groundAt(j.x, j.z);
    j.agl = 0;
    if (g.kind === 'hill' || (j.speed > 6 && this.solids.some((o) => o.r > 1 && Math.hypot(o.x - j.x, o.z - j.z) < o.r))) { this.crashJet('crash'); return; }
    if (g.kind === 'sea') { j.landed = false; if (j.speed < JET.cruise * 0.45) j.sink = 6; this.emit('takeoff'); return; }
    j.status = rolling ? 'TAKING OFF · keep pulling back' : j.speed < 4 ? 'LANDED · Y / I to get out, pull back to take off' : 'LANDED · braking';
  }

  fireGun() {
    const j = this.jet;
    j.gunCD = GUN_CD;
    const f = forwardOf(j.yaw, j.pitch);
    this.bullets.push({ id: this.nextId++, x: j.x + f.x * 3, y: j.y + f.y * 3 - 0.3, z: j.z + f.z * 3,
      vx: f.x * BULLET_SPEED + j.vel.x * 0.5, vy: f.y * BULLET_SPEED + j.vel.y * 0.5, vz: f.z * BULLET_SPEED + j.vel.z * 0.5, life: 1.2 });
    this.emit('gun');
  }

  updateBullets(dt) {
    for (const b of this.bullets) {
      b.life -= dt;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      if (b.y < groundAt(b.x, b.z).h) { b.life = 0; this.emit('bulletGround', { at: { x: b.x, y: b.y, z: b.z } }); continue; }
      for (const m of this.mobs) {
        if (m.alive && b.y < LAND_Y + 2.5 && Math.hypot(m.x - b.x, m.z - b.z) < m.r + 1) { this.hurtMob(m, 12, null, 2); b.life = 0; break; }
      }
    }
    this.bullets = this.bullets.filter((b) => b.life > 0);
  }

  crashJet(how) {
    const j = this.jet, h = this.hero;
    j.alive = false; j.deadT = 0; j.landed = false;
    this.emit('jetCrash', { how, at: { x: j.x, y: j.y, z: j.z }, roll: j.roll, pitch: j.pitch, vy: j.vel.y, kind: groundAt(j.x, j.z).kind });
    // The pilot is fine: back home in a moment
    h.inJet = false; h.alive = false; h.deadT = 0; h.hp = 0;
  }

  // ---------------------------------------------------------------- missions
  // Called when a landmark's game ends. Win: a trophy. Either way you're back
  // at the landmark's door.
  missionDone(kind, won) {
    const l = LANDMARKS.find((x) => x.kind === kind);
    const h = this.hero;
    if (l) { h.x = l.door.x; h.z = l.door.z + 1; h.face = Math.PI / 2; }
    h.alive = true; h.hp = h.maxHp; h.safeT = 2; h.inJet = false;
    if (!won) { this.emit('missionLost', { kind }); return; }
    const first = !this.trophies[kind];
    this.trophies[kind] = true;
    this.emit('trophy', { kind, first, count: this.trophyCount });
    if (!this.allDone && this.trophyCount === TROPHY_KINDS.length) { this.allDone = true; this.emit('allTrophies'); }
  }

  get trophyCount() { return TROPHY_KINDS.filter((k) => this.trophies[k]).length; }
  islandOf(x, z) { return groundAt(x, z).island; }
}
