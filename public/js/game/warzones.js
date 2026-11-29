// War zones for Mega Mix (game/world.js): the whole country is at war, but the
// fighting is spread out in local battles. Each zone is a patch of countryside
// where a blue squad (your side) and the Red Army trade fire across a front
// line, with shells landing now and then.
//
// Zones only come alive when a player is near (ACTIVE_R), so far-away battles
// cost nothing; walk or fly away and they pause until you come back. Help the
// blue side: once the Red Army's reinforcements for a zone run out and the
// last red soldier is down, the zone is SECURED (blue flag, a reward, and a
// few friendly soldiers stay to guard it).
//
// Red soldiers are ordinary world mobs (so your fists, swords, bows, rifle and
// guns all work on them) with a `zone` field; this module runs their AI
// instead of world.updateMob. Blue soldiers live in `allies`.
//
// Hooks in world.js: `world.war = new WarZones(world)`, `this.war.update(dt)`
// in update(), and `if (m.zone) return;` at the top of updateMob().

import { groundAt, ISLANDS, LAKES, LAND_Y } from './world.js';

export const ZONES_DEF = [
  { id: 'windmill', name: 'Windmill Ridge', x: 250, z: -350, red: 12 },
  { id: 'muddy', name: 'Muddy Fields', x: -300, z: -150, red: 10 },
  { id: 'bridge', name: 'Broken Bridge', x: 600, z: 400, red: 12 },
  { id: 'crater', name: 'Crater Valley', x: -600, z: 650, red: 14 },
  { id: 'farm', name: 'Old Farm', x: -950, z: -750, red: 12 },
  { id: 'pinehill', name: 'Pine Hill', x: 1000, z: -700, red: 14 },
  { id: 'road', name: 'Dusty Road', x: -400, z: 1000, red: 14 },
  { id: 'shore', name: 'Lakeshore Line', x: 400, z: 1150, red: 16 },
];
export const ZONE_R = 42;          // how big a battle is
const ACTIVE_R = 320;              // comes alive when a player is this close
const SLEEP_R = 450;               // and pauses when everyone is this far
const BLUE_ON_FIELD = 5, RED_ON_FIELD = 6;
const BLUE_EVERY = 9, RED_EVERY = 6;   // seconds between reinforcements
const SHOT_RANGE = 26;
const REWARD = 50;

const rand = (a, b) => a + Math.random() * (b - a);
const wrap = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

// Ally (blue) soldiers: tuned so they hold their own but need your help to win.
const ALLY = { hp: 45, speed: 2.0, r: 0.4, dmg: 7, acc: 0.22, cd: [1.4, 2.2], windup: 0.5 };
const RED_ACC = 0.25;              // chance a red shot at a blue soldier hits

export class WarZones {
  constructor(world) {
    this.w = world;
    this.allies = [];
    this.tracers = [];             // short-lived shot lines, for the renderer
    // Put each zone on open land (nudge it off lakes / towns if needed) and
    // pick the front: red attacks from the side facing away from Home Field.
    this.zones = ZONES_DEF.map((d) => {
      let { x, z } = d;
      for (let k = 0; k < 30 && !this.openLand(x, z); k++) { x += rand(-40, 40); z += rand(-40, 40); }
      const away = Math.atan2(z, x);
      return {
        ...d, x, z, dir: { x: Math.cos(away), z: Math.sin(away) }, active: false, secured: false,
        redLeft: d.red, redT: 0, blueT: 0, shellT: rand(2, 5), control: 0,
        // Sandbag lines and craters for the renderer (fixed per zone)
        cover: Array.from({ length: 8 }, (_, i) => ({ side: i < 4 ? -1 : 1, along: (i % 4 - 1.5) * 9 + rand(-2, 2) })),
        craters: Array.from({ length: 7 }, () => ({ dx: rand(-ZONE_R, ZONE_R) * 0.8, dz: rand(-ZONE_R, ZONE_R) * 0.8, r: rand(1.5, 3.2) })),
      };
    });
  }

  openLand(x, z) {
    if (groundAt(x, z).kind !== 'land') return false;
    if (LAKES.some((l) => Math.hypot(x - l.x, z - l.z) < l.r + ZONE_R)) return false;
    return !ISLANDS.some((i) => Math.hypot(x - i.x, z - i.z) < i.r + ZONE_R + 20);
  }

  get securedCount() { return this.zones.filter((z) => z.secured).length; }
  zoneAt(x, z) { return this.zones.find((zn) => Math.hypot(x - zn.x, z - zn.z) < ZONE_R + 15) || null; }
  // A point on one side of a zone's front line (side -1 = blue, +1 = red)
  linePoint(zn, side, along, depth = 12) {
    const px = -zn.dir.z, pz = zn.dir.x;     // along the front
    return { x: zn.x + zn.dir.x * depth * side + px * along, z: zn.z + zn.dir.z * depth * side + pz * along };
  }

  update(dt) {
    const w = this.w;
    for (const zn of this.zones) {
      const near = Math.min(...w.heroes.map((h) => Math.hypot(h.x - zn.x, h.z - zn.z)));
      if (!zn.active && near < ACTIVE_R) this.wake(zn);
      else if (zn.active && near > SLEEP_R) this.sleep(zn);
      if (zn.active) this.updateZone(zn, dt);
    }
    for (const t of this.tracers) t.t += dt;
    this.tracers = this.tracers.filter((t) => t.t < 0.12);
  }

  reds(zn) { return this.w.mobs.filter((m) => m.zone === zn.id); }
  blues(zn) { return this.allies.filter((a) => a.zone === zn.id); }

  wake(zn) {
    zn.active = true;
    zn.redT = 0; zn.blueT = 0;
    const blue = zn.secured ? 3 : BLUE_ON_FIELD;
    for (let i = 0; i < blue; i++) this.spawnBlue(zn);
    if (!zn.secured) for (let i = 0; i < Math.min(RED_ON_FIELD, zn.redLeft); i++) this.spawnRed(zn);
    this.w.emit('zoneWake', { zone: zn });
  }

  // Everyone far away: put the battle on hold (red soldiers still alive go
  // back into the zone's reinforcements, so you can't skip a fight).
  sleep(zn) {
    zn.active = false;
    for (const m of this.reds(zn)) { if (m.alive) zn.redLeft++; m.alive = false; m.deadT = 99; }
    this.w.mobs = this.w.mobs.filter((m) => m.zone !== zn.id);
    this.allies = this.allies.filter((a) => a.zone !== zn.id);
  }

  spawnBlue(zn) {
    const along = rand(-18, 18);
    const p = this.linePoint(zn, -1, along, rand(10, 16));
    if (groundAt(p.x, p.z).kind !== 'land') return;
    this.allies.push({
      id: this.w.nextId++, kind: 'ally', team: 'blue', zone: zn.id, x: p.x, z: p.z, y: LAND_Y, r: ALLY.r,
      face: Math.atan2(zn.dir.z, zn.dir.x), hp: ALLY.hp, maxHp: ALLY.hp, alive: true, deadT: 0, hurtT: 0,
      state: 'chase', stateT: 0, cd: rand(...ALLY.cd), moving: false, walk: 0, post: along, def: ALLY,
    });
  }

  spawnRed(zn) {
    const along = rand(-18, 18);
    const p = this.linePoint(zn, 1, along, rand(10, 18));
    if (groundAt(p.x, p.z).kind !== 'land' || zn.redLeft <= 0) return;
    zn.redLeft--;
    const m = this.w.spawnMob('soldier', p.x, p.z, null);
    Object.assign(m, { zone: zn.id, team: 'red', post: along, state: 'chase', face: Math.atan2(-zn.dir.z, -zn.dir.x) });
  }

  updateZone(zn, dt) {
    const w = this.w;
    const reds = this.reds(zn).filter((m) => m.alive), blues = this.blues(zn).filter((a) => a.alive);
    // Reinforcements
    if (!zn.secured) {
      zn.redT += dt;
      if (zn.redT > RED_EVERY && reds.length < RED_ON_FIELD && zn.redLeft > 0) { zn.redT = 0; this.spawnRed(zn); }
    }
    zn.blueT += dt;
    if (zn.blueT > BLUE_EVERY && blues.length < (zn.secured ? 3 : BLUE_ON_FIELD)) { zn.blueT = 0; this.spawnBlue(zn); }
    // Shells landing now and then (not right on top of a player)
    zn.shellT -= dt;
    if (!zn.secured && zn.shellT <= 0) {
      zn.shellT = rand(3, 7);
      const at = { x: zn.x + rand(-ZONE_R, ZONE_R) * 0.8, z: zn.z + rand(-ZONE_R, ZONE_R) * 0.8 };
      if (groundAt(at.x, at.z).kind === 'land' && !w.heroes.some((h) => !h.inJet && Math.hypot(h.x - at.x, h.z - at.z) < 7)) this.explode(at, 3, 25, false);
    }
    // Soldiers fight
    for (const m of this.reds(zn)) this.updateSoldier(m, zn, dt, blues, true);
    for (const a of this.blues(zn)) this.updateSoldier(a, zn, dt, reds, false);
    // Clean up the fallen
    this.allies = this.allies.filter((a) => a.alive || a.deadT < 1.5);
    // Who's winning: shown on the HUD
    const total = zn.red;
    zn.control = 1 - (zn.redLeft + reds.length) / total;
    if (!zn.secured && zn.redLeft <= 0 && reds.length === 0) this.secure(zn);
  }

  secure(zn) {
    zn.secured = true;
    this.w.gold += REWARD;
    for (const h of this.w.heroes) { h.hp = h.maxHp; }
    this.w.emit('zoneSecured', { zone: zn, count: this.securedCount, total: this.zones.length, gold: REWARD });
    if (this.securedCount === this.zones.length) this.w.emit('allZonesSecured');
  }

  // One soldier (red or blue): hold a spot near the line, take cover, and
  // shoot at the nearest enemy in range. Red soldiers also go for players.
  updateSoldier(s, zn, dt, enemies, red) {
    const w = this.w;
    if (!s.alive) { s.deadT += dt; return; }
    s.hurtT = Math.max(0, s.hurtT - dt);
    s.stateT += dt;
    s.cd -= dt;
    if (red && (s.vx || s.vz)) {   // knockback from your punches
      w.walkTo(s, s.x + s.vx * dt, s.z + s.vz * dt);
      const fr = Math.exp(-8 * dt); s.vx *= fr; s.vz *= fr;
      if (Math.abs(s.vx) + Math.abs(s.vz) < 0.05) s.vx = s.vz = 0;
    }
    // Target: the nearest enemy soldier, or (for red) a player on foot if closer
    let target = null, td = SHOT_RANGE;
    for (const e of enemies) { if (!e.alive) continue; const d = Math.hypot(e.x - s.x, e.z - s.z); if (d < td) { td = d; target = e; } }
    if (red) for (const h of w.heroes) { if (!h.alive || h.inJet) continue; const d = Math.hypot(h.x - s.x, h.z - s.z); if (d < td + 4) { td = d; target = h; } }
    // Where to stand: your post on the line, creeping forward while the enemy thins out
    const push = red ? 0.3 : zn.control;
    const post = this.linePoint(zn, red ? 1 : -1, s.post, 13 - push * 9);
    const dp = Math.hypot(post.x - s.x, post.z - s.z);
    let move = 0, dir = 0;
    if (target && target.kind === 'hero' && td < 14) { move = 0.7; dir = Math.atan2(target.z - s.z, target.x - s.x); if (td < 5) dir += Math.PI; }
    else if (dp > 1.5) { move = 0.8; dir = Math.atan2(post.z - s.z, post.x - s.x); }
    if (move) {
      const ox = s.x, oz = s.z, sp = (red ? s.def.speed : ALLY.speed) * move;
      w.walkTo(s, s.x + Math.cos(dir) * sp * dt, s.z + Math.sin(dir) * sp * dt);
      s.walk += Math.hypot(s.x - ox, s.z - oz) * 2.2;
      s.face = dir;
    }
    s.moving = move > 0;
    if (!target) { s.state = 'idle'; return; }
    s.face = Math.atan2(target.z - s.z, target.x - s.x);
    s.state = 'chase';           // (aiming pose)
    if (s.cd > 0) return;
    s.cd = red ? rand(1.5, 2.4) : rand(...ALLY.cd);
    this.tracers.push({ x1: s.x, z1: s.z, x2: target.x, z2: target.z, t: 0, red });
    w.emit('warShot', { at: { x: s.x, z: s.z }, red });
    if (target.kind === 'hero') {
      // A real bullet at players, so you can dodge it
      w.shots.push({ id: w.nextId++, kind: 'bullet', from: 'mob', owner: s, x: s.x, z: s.z,
        vx: Math.cos(s.face) * 22, vz: Math.sin(s.face) * 22, dmg: 5, life: 1.3, hitIds: new Set() });
    } else if (Math.random() < (red ? RED_ACC : ALLY.acc)) {
      if (red) this.hurtAlly(target, 10);
      else w.hurtMob(target, ALLY.dmg * 2, null, 0.5);
    }
  }

  hurtAlly(a, dmg) {
    a.hp -= dmg;
    a.hurtT = 0.18;
    if (a.hp <= 0 && a.alive) { a.alive = false; a.deadT = 0; this.w.emit('allyDown', { ally: a }); }
  }

  // An explosion (a shell, or one of your bombs): hurts soldiers on both sides
  // nearby, and players on foot if `hurtsPlayers`.
  explode(at, radius, dmg, hurtsPlayers, by = null) {
    const w = this.w;
    w.emit('warBoom', { at: { x: at.x, y: LAND_Y, z: at.z }, radius, bomb: !!by });
    for (const m of w.mobs) {
      if (!m.alive) continue;
      const d = Math.hypot(m.x - at.x, m.z - at.z);
      if (d < radius) w.hurtMob(m, dmg * (1 - d / radius * 0.5), by, 6);
    }
    for (const a of this.allies) {
      if (a.alive && Math.hypot(a.x - at.x, a.z - at.z) < radius) this.hurtAlly(a, by ? dmg * 0.25 : dmg);   // your bombs go easy on your side
    }
    if (hurtsPlayers) for (const h of w.heroes) if (h.alive && !h.inJet && Math.hypot(h.x - at.x, h.z - at.z) < radius) w.hurtHero(dmg * 0.5, at, h);
  }
}

export const wrapAngle = wrap;
