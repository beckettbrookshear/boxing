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
//
// Every zone also has one of the other games in it (there are no separate
// stations any more): a sniper TOWER (Army), a monster CRYPT (Dungeon), a
// boxing RING with a Red Army champion (Boxing), or Red Army PLANES overhead
// (Airplanes). Doing each once earns its badge (world.award).

import { groundAt, ISLANDS, LAKES, LAND_Y } from './world.js';
import { botsNear, hurtBot } from './warbots.js';
import { hasPower } from './orbs.js';

export const ZONES_DEF = [
  { id: 'windmill', name: 'Windmill Ridge', x: 250, z: -350, red: 12, feature: 'tower' },
  { id: 'muddy', name: 'Muddy Fields', x: -300, z: -150, red: 10, feature: 'ring' },
  { id: 'bridge', name: 'Broken Bridge', x: 600, z: 400, red: 12, feature: 'air' },
  { id: 'crater', name: 'Crater Valley', x: -600, z: 650, red: 14, feature: 'crypt' },
  { id: 'farm', name: 'Old Farm', x: -950, z: -750, red: 12, feature: 'tower' },
  { id: 'pinehill', name: 'Pine Hill', x: 1000, z: -700, red: 14, feature: 'air' },
  { id: 'road', name: 'Dusty Road', x: -400, z: 1000, red: 14, feature: 'crypt' },
  { id: 'shore', name: 'Lakeshore Line', x: 400, z: 1150, red: 16, feature: 'ring' },
];
export const ZONE_R = 42;          // how big a battle is
const ACTIVE_R = 320;              // comes alive when a player is this close
const SLEEP_R = 450;               // and pauses when everyone is this far
const BLUE_ON_FIELD = 5, RED_ON_FIELD = 6;
const BLUE_EVERY = 9, RED_EVERY = 6;   // seconds between reinforcements
const SHOT_RANGE = 26;
const REWARD = 50;
// Roaming fights all over the countryside (on a grid, only near players):
// most spots are a Red Army patrol, some are a skirmish with blue soldiers.
// None near your home base or inside towns.
const SKIRMISH_GRID = 85, SKIRMISH_ACTIVE = 180, SKIRMISH_SLEEP = 255;
const SKIRMISH_BLUE = 3, SKIRMISH_RED = 6, PATROL_RED = 7;
const SKIRMISH_SCAN = 2;           // grid cells around each player to fill
const HOME_SAFE = 260;             // no Red Army this close to Home Field

const rand = (a, b) => a + Math.random() * (b - a);
const wrap = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

// Ally (blue) soldiers: tuned so they hold their own but need your help to win.
const ALLY = { hp: 45, speed: 2.0, r: 0.4, dmg: 7, acc: 0.22, cd: [1.4, 2.2], windup: 0.5 };
const RED_ACC = 0.25;              // chance a red shot at a blue soldier hits
const TOWER_H = 9, TOWER_KILLS = 5;
const CRYPT_WAVES = [['zombie', 'zombie', 'zombie'], ['skeleton', 'skeleton', 'spider', 'spider'], ['skeleton', 'skeleton', 'knight']];
const CHAMPIONS = ['Iron Ivan', 'Big Bruno', 'Knuckles Kozlov', 'Red Rocky'];
const PLANES = 3, PLANE_HP = 40, PLANE_R = 4;

export class WarZones {
  constructor(world) {
    this.w = world;
    this.allies = [];
    this.tracers = [];             // short-lived shot lines, for the renderer
    this.skirmishes = new Map();
    this.skirmishScan = 0;
    // Put each zone on open land (nudge it off lakes / towns if needed) and
    // pick the front: red attacks from the side facing away from Home Field.
    this.zones = ZONES_DEF.map((d) => {
      let { x, z } = d;
      for (let k = 0; k < 30 && !this.openLand(x, z, d.id); k++) { x += rand(-40, 40); z += rand(-40, 40); }
      const away = Math.atan2(z, x);
      return {
        ...d, x, z, dir: { x: Math.cos(away), z: Math.sin(away) }, active: false, secured: false,
        redLeft: d.red, redT: 0, blueT: 0, shellT: rand(2, 5), control: 0,
        // Sandbag lines and craters for the renderer (fixed per zone)
        cover: Array.from({ length: 8 }, (_, i) => ({ side: i < 4 ? -1 : 1, along: (i % 4 - 1.5) * 9 + rand(-2, 2) })),
        craters: Array.from({ length: 7 }, () => ({ dx: rand(-ZONE_R, ZONE_R) * 0.8, dz: rand(-ZONE_R, ZONE_R) * 0.8, r: rand(1.5, 3.2) })),
      };
    });
    // Each zone's feature: where it stands (on the blue side's flank, so you
    // can reach it), and its state
    this.planes = [];
    this.zones.forEach((zn, i) => {
      const flank = this.linePoint(zn, -1, i % 2 ? 26 : -26, 14);
      if (zn.feature === 'tower') zn.tower = { x: flank.x, z: flank.z, h: TOWER_H, kills: 0, look: { x: zn.dir.x, z: zn.dir.z }, zone: zn };
      if (zn.feature === 'crypt') zn.crypt = { ...this.linePoint(zn, 1, i % 2 ? 28 : -28, 6), wave: 0, cleared: false, mobs: [] };
      if (zn.feature === 'ring') zn.ring = { ...flank, won: false, champ: null, name: CHAMPIONS[i % CHAMPIONS.length] };
      if (zn.feature === 'air') zn.air = { cleared: false, left: PLANES };
    });
    // Towers, crypt doors and rings are solid where they stand
    for (const zn of this.zones) {
      if (zn.tower) world.solids.push({ x: zn.tower.x, z: zn.tower.z, r: 1.6 });
      if (zn.crypt) world.solids.push({ x: zn.crypt.x, z: zn.crypt.z - 1.5, r: 2.2 });
    }
  }

  // ---------------------------------------------------------------- features
  towerNear(x, z) {
    for (const zn of this.zones) if (zn.tower && Math.hypot(zn.tower.x - x, zn.tower.z - z) < 3.4) return zn.tower;
    return null;
  }

  towerKill(t) {
    t.kills++;
    this.w.emit('towerKill', { kills: t.kills, need: TOWER_KILLS });
    if (t.kills === TOWER_KILLS) this.w.award('army');
  }

  // Crypt: when you come close, monsters climb out in waves; clear them all.
  updateCrypt(zn, dt) {
    const c = zn.crypt, w = this.w;
    if (c.cleared) return;
    const near = w.heroes.some((h) => h.alive && !h.inJet && Math.hypot(h.x - c.x, h.z - c.z) < 30);
    if (c.mobs.some((m) => m.alive) || !near) return;
    c.restT = (c.restT || 0) + dt;
    if (c.wave > 0 && c.restT < 2.5) return;
    c.restT = 0;
    if (c.wave >= CRYPT_WAVES.length) { c.cleared = true; w.emit('cryptCleared', { zone: zn }); w.award('dungeon'); return; }
    c.mobs = CRYPT_WAVES[c.wave].map((kind, i) => {
      const a = (i / 3) * Math.PI - Math.PI / 2;
      const x = c.x + Math.cos(a) * 3, z = c.z + 3 + Math.sin(a) * 2;
      const m = w.spawnMob(kind === 'knight' ? 'duelist' : kind, x, z, null);
      Object.assign(m, { state: 'chase', leash: 40, crypt: zn.id });
      if (kind === 'knight') Object.assign(m, { name: 'Bone Knight', hp: 160, maxHp: 160, boss: true, bone: true });
      return m;
    });
    c.wave++;
    w.emit('cryptWave', { zone: zn, wave: c.wave, waves: CRYPT_WAVES.length });
  }

  // Ring: a Red Army boxing champion waits in the ring. Fists only!
  updateRing(zn) {
    const r = zn.ring, w = this.w;
    if (r.won) return;
    if (!r.champ || (!r.champ.alive && r.champ.deadT > 1)) {
      if (r.champ && !r.champ.alive) { r.won = true; w.emit('champBeaten', { zone: zn, name: r.name }); w.award('boxing'); return; }
      const m = w.spawnMob('duelist', r.x, r.z, null);
      Object.assign(m, { name: r.name, boxer: true, hp: 150, maxHp: 150, leash: 18, boss: true, home: { x: r.x, z: r.z } });
      r.champ = m;
    }
    const m = r.champ;
    if (m.alive && !m.announced && w.heroes.some((h) => !h.inJet && Math.hypot(h.x - r.x, h.z - r.z) < 13)) {
      m.announced = true;
      w.emit('challenge', { name: m.name, mob: m, boxing: true });
    }
  }

  // Planes: circle the zone, bomb the blue line now and then, and shoot at
  // players' vehicles that come close.
  updateAir(zn, dt) {
    const a = zn.air, w = this.w;
    if (a.cleared) return;
    let mine = this.planes.filter((p) => p.zone === zn.id);
    if (!mine.length && a.left > 0) {
      for (let i = 0; i < a.left; i++) this.planes.push({ id: w.nextId++, zone: zn.id, ang: (i / a.left) * Math.PI * 2, rad: 55 + i * 12, alt: 45 + i * 10,
        x: zn.x, y: LAND_Y + 50, z: zn.z, yaw: 0, pitch: 0, roll: 0.5, hp: PLANE_HP, alive: true, fallT: 0, bombT: rand(4, 9), gunT: rand(1, 3) });
      mine = this.planes.filter((p) => p.zone === zn.id);
    }
    for (const p of mine) {
      if (!p.alive) {
        // Spinning down in flames
        p.fallT += dt;
        p.y -= (8 + p.fallT * 14) * dt; p.roll += 6 * dt; p.ang += 0.25 * dt;
        p.x = zn.x + Math.cos(p.ang) * p.rad; p.z = zn.z + Math.sin(p.ang) * p.rad;
        if (p.y <= LAND_Y && !p.crashed) { p.crashed = true; this.explode({ x: p.x, z: p.z }, 6, 40, false, null); }
        continue;
      }
      p.ang += (30 / p.rad) * dt;
      const nx = zn.x + Math.cos(p.ang) * p.rad, nz = zn.z + Math.sin(p.ang) * p.rad;
      p.yaw = Math.atan2(nx - p.x, nz - p.z);
      p.x = nx; p.z = nz; p.y = LAND_Y + p.alt + Math.sin(w.time * 0.7 + p.id) * 4;
      // Bomb run on the blue line
      p.bombT -= dt;
      if (p.bombT <= 0) {
        p.bombT = rand(6, 11);
        const tgt = this.blues(zn).find((s) => s.alive);
        if (tgt) this.explode({ x: tgt.x + rand(-3, 3), z: tgt.z + rand(-3, 3) }, 5, 30, true, null);
      }
      // Guns at nearby player vehicles
      p.gunT -= dt;
      if (p.gunT <= 0) {
        p.gunT = rand(1.2, 2.2);
        w.heroes.forEach((h, i) => {
          const j = w.jets[i];
          if (!h.inJet || !j.alive || j.landed) return;
          const d = Math.hypot(j.x - p.x, j.y - p.y, j.z - p.z);
          if (d < 90) { this.tracers.push({ x1: p.x, z1: p.z, x2: j.x, z2: j.z, y1: p.y, y2: j.y, t: 0, red: true }); if (Math.random() < 0.45) w.damageJet(j, 8, h); }
        });
      }
    }
    if (a.left <= 0 && mine.every((p) => !p.alive)) { a.cleared = true; w.emit('skyCleared', { zone: zn }); w.award('air'); }
  }

  hurtPlane(p, dmg, by) {
    if (!p.alive) return;
    p.hp -= dmg;
    this.w.emit('planeHit', { plane: p });
    if (p.hp <= 0) {
      p.alive = false;
      const zn = this.zones.find((z) => z.id === p.zone);
      zn.air.left--;
      this.w.gold += 15;
      this.w.emit('planeDown', { plane: p, left: zn.air.left, by });
    }
  }

  bulletHitsPlane(b) {
    for (const p of this.planes) {
      if (p.alive && Math.hypot(p.x - b.x, p.y - b.y, p.z - b.z) < PLANE_R) { this.hurtPlane(p, 12, null); return true; }
    }
    return false;
  }

  planeOnLine(o, d) {
    for (const p of this.planes) {
      if (!p.alive) continue;
      const cx = p.x - o.x, cy = p.y - o.y, cz = p.z - o.z, t = cx * d.x + cy * d.y + cz * d.z;
      if (t > 0 && Math.hypot(cx - d.x * t, cy - d.y * t, cz - d.z * t) < PLANE_R) return p;
    }
    return null;
  }

  // id: the zone being placed; its own Red Army camp (same id) is meant to be right behind it
  openLand(x, z, id = null) {
    if (groundAt(x, z).kind !== 'land') return false;
    if (LAKES.some((l) => Math.hypot(x - l.x, z - l.z) < l.r + ZONE_R)) return false;
    return !ISLANDS.some((i) => i.id !== id && Math.hypot(x - i.x, z - i.z) < i.r + ZONE_R + 20);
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
    // The war is won: everyone goes home and no new fighting starts.
    if (w.warWon) { if (!this.over) this.endWar(); return; }
    this.skirmishScan -= dt;
    if (this.skirmishScan <= 0) {
      this.skirmishScan = 1;
      this.updateSkirmishes();
    }
    for (const zn of this.zones) {
      const near = Math.min(...w.heroes.map((h) => Math.hypot(h.x - zn.x, h.z - zn.z)));
      if (!zn.active && near < ACTIVE_R) this.wake(zn);
      else if (zn.active && near > SLEEP_R) this.sleep(zn);
      if (zn.active) this.updateZone(zn, dt);
    }
    for (const skirmish of this.skirmishes.values()) this.updateSkirmish(skirmish, dt);
    for (const t of this.tracers) t.t += dt;
    this.tracers = this.tracers.filter((t) => t.t < 0.12);
  }

  updateSkirmishes() {
    const heroes = this.w.heroes.filter((hero) => hero.alive);
    for (const [id, skirmish] of this.skirmishes) {
      if (heroes.every((hero) => Math.hypot(hero.x - skirmish.x, hero.z - skirmish.z) > SKIRMISH_SLEEP)) {
        this.sleep(skirmish);
        this.skirmishes.delete(id);
      }
    }
    for (const hero of heroes) {
      const gx = Math.round(hero.x / SKIRMISH_GRID), gz = Math.round(hero.z / SKIRMISH_GRID);
      for (let dx = -SKIRMISH_SCAN; dx <= SKIRMISH_SCAN; dx++) for (let dz = -SKIRMISH_SCAN; dz <= SKIRMISH_SCAN; dz++) {
        const x = (gx + dx) * SKIRMISH_GRID, z = (gz + dz) * SKIRMISH_GRID;
        const id = `skirmish:${gx + dx}:${gz + dz}`;
        if (this.skirmishes.has(id) || Math.hypot(hero.x - x, hero.z - z) > SKIRMISH_ACTIVE) continue;
        if (groundAt(x, z).kind !== 'land' || this.zones.some((zone) => Math.hypot(zone.x - x, zone.z - z) < ZONE_R + 55)) continue;
        if (Math.hypot(x, z) < HOME_SAFE || ISLANDS.some((is) => is.town && Math.hypot(is.x - x, is.z - z) < is.r + 30)) continue;
        // The same spot is always the same kind (a patrol or a skirmish)
        const patrol = Math.abs(((gx + dx) * 73856093) ^ ((gz + dz) * 19349663)) % 10 < 6;
        const red = patrol ? PATROL_RED : SKIRMISH_RED, blue = patrol ? 0 : SKIRMISH_BLUE;
        const angle = Math.atan2(z || 1, x || 1);
        const skirmish = { id, x, z, dir: { x: Math.cos(angle), z: Math.sin(angle) }, active: true, redLeft: red, redT: 0, blueT: 0, control: 0, patrol, red, blue };
        this.skirmishes.set(id, skirmish);
        for (let i = 0; i < blue; i++) this.spawnBlue(skirmish);
        for (let i = 0; i < red; i++) this.spawnRed(skirmish);
      }
    }
  }

  updateSkirmish(skirmish, dt) {
    const reds = this.reds(skirmish).filter((soldier) => soldier.alive);
    const blues = this.blues(skirmish).filter((soldier) => soldier.alive);
    const blueSide = [...blues, ...botsNear(this.w, skirmish.x, skirmish.z, 70)];
    skirmish.redT += dt;
    skirmish.blueT += dt;
    if (skirmish.redT > RED_EVERY * 2 && reds.length < (skirmish.red || SKIRMISH_RED)) {
      skirmish.redT = 0;
      skirmish.redLeft = 1;
      this.spawnRed(skirmish);
    }
    if (skirmish.blueT > BLUE_EVERY && blues.length < (skirmish.blue ?? SKIRMISH_BLUE)) {
      skirmish.blueT = 0;
      this.spawnBlue(skirmish);
    }
    for (const soldier of this.reds(skirmish)) this.updateSoldier(soldier, skirmish, dt, blueSide, true);
    for (const soldier of this.blues(skirmish)) this.updateSoldier(soldier, skirmish, dt, reds, false);
    this.allies = this.allies.filter((ally) => ally.alive || ally.deadT < 1.5);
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
    // Features pause too: a half-done crypt wave starts over, the champion and
    // the planes wait for you
    if (zn.crypt && !zn.crypt.cleared) { if (zn.crypt.mobs.some((m) => m.alive)) zn.crypt.wave = Math.max(0, zn.crypt.wave - 1); for (const m of zn.crypt.mobs) m.alive = false; zn.crypt.mobs = []; }
    if (zn.ring && zn.ring.champ && zn.ring.champ.alive) { zn.ring.champ.alive = false; zn.ring.champ.deadT = 99; zn.ring.champ = null; }
    this.planes = this.planes.filter((p) => p.zone !== zn.id);   // the ones left come back when you do
    this.w.mobs = this.w.mobs.filter((m) => m.alive || m.deadT < 1.2);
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
    // The zone's feature
    if (zn.crypt) this.updateCrypt(zn, dt);
    if (zn.ring) this.updateRing(zn);
    if (zn.air) this.updateAir(zn, dt);
    // Soldiers fight
    const blueSide = [...blues, ...botsNear(w, zn.x, zn.z, ZONE_R + 40)];
    for (const m of this.reds(zn)) this.updateSoldier(m, zn, dt, blueSide, true);
    for (const a of this.blues(zn)) this.updateSoldier(a, zn, dt, reds, false);
    // Clean up the fallen
    this.allies = this.allies.filter((a) => a.alive || a.deadT < 1.5);
    // Who's winning: shown on the HUD
    const total = zn.red;
    zn.control = 1 - (zn.redLeft + reds.length) / total;
    // While the zone's Red Army camp (world.js, same id) still stands, it keeps
    // sending soldiers: only freeing the camp (its dungeon) wins the zone.
    const camp = this.w.liberated && this.w.liberated[zn.id] === undefined && ISLANDS.some((i) => i.camp && i.id === zn.id);
    if (camp && zn.redLeft <= 0) zn.redLeft = 3;
    if (!zn.secured && zn.redLeft <= 0 && reds.length === 0) this.secure(zn);
  }

  // Peace: every Red Army soldier leaves, the blue squads stand down, every
  // zone counts as won, and the roaming skirmishes are over for good.
  endWar() {
    this.over = true;
    for (const m of this.w.mobs) if (m.zone || m.kind === 'soldier') m.gone = true;
    this.allies = [];
    this.tracers = [];
    this.skirmishes.clear();
    for (const zn of this.zones) { zn.secured = true; zn.active = false; zn.redLeft = 0; }
  }

  // The camp behind this zone was freed (world.liberateCamp): the Red Army here gives up.
  campFreed(id) {
    const zn = this.zones.find((z) => z.id === id);
    if (!zn || zn.secured) return;
    zn.redLeft = 0;
    for (const m of this.reds(zn)) if (m.alive) m.gone = true;
    this.secure(zn);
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
    if (s.frozenT > 0) { s.moving = false; return; }   // Freeze Blast (game/orbs.js)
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
    if (red) for (const h of w.heroes) { if (!h.alive || h.inJet || h.glide || hasPower(h, 'invisible')) continue; const d = Math.hypot(h.x - s.x, h.z - s.z); if (d < td + 4) { td = d; target = h; } }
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
    if (a.warbot || a.type === 'warbot') { hurtBot(this.w, a, dmg); return; }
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
