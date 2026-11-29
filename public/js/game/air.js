// Airplanes: an arcade dogfight. Pure game logic (the look lives in render/sky.js,
// the HUD in airui.js).
//
//  - Two teams of planes fly over the sea and shoot each other down. Every plane
//    shot down scores a point for the other team; it respawns a few seconds later.
//  - First team to the kill target wins; when time runs out, more kills wins.
//  - Guns (hold) with a little aim assist, homing missiles on a cooldown, a boost
//    meter, and a barrel roll that dodges bullets and can shake off a missile.
//  - CPU pilots are deliberately very easy: lazy turns, short inaccurate bursts,
//    soft bullets, and they almost never use missiles.
//
// Axes: y is up, the sea is at y = 0. A plane's heading is yaw (0 = +z) and its
// nose angle is pitch (+ = climbing).

export const ARENA_R = 260;      // fly farther than this from the center and you're turned back
export const CEILING = 150;
export const FLOOR = 8;          // below this the plane pulls itself up
const STEP = 1 / 120;
const MAX_STEPS = 12;

const SPEED = 38, CPU_SPEED = 36;   // plane cruise speeds (CPUs fly this much slower)
const BULLET_SPEED = 170, BULLET_LIFE = 1.1, GUN_CD = 0.085;
const MISSILE_SPEED = 78, MISSILE_TURN = 1.9, MISSILE_LIFE = 6, MISSILE_CD = 5, MISSILE_DMG = 34;
const ROLL_TIME = 0.6, ROLL_CD = 1.2;
const RESPAWN = 3.5, SPAWN_SAFE = 2.5;

// Pilot skill. assist: aim-assist cone (radians); dmg: damage per bullet.
const SKILL = {
  human: { assist: 0.17, spread: 0.008, dmg: 3.6 },
  cpu: { assist: 0.06, spread: 0.05, dmg: 2.2 },
};

export const TEAM_COLORS = [0x2a6ae0, 0xe0402a];

// What you fly. Each craft trades speed, agility and toughness differently.
//   speed / boost: cruise and boost speed   turn / pitch: how fast it turns and tilts
//   hp: health   hitR: how big a target it is   hover: climbs straight up and down
//   (the nose only tilts a little) instead of pitching like a plane
export const CRAFTS = {
  plane: {
    label: 'Fighter Jet', desc:'All-rounder: good speed, good turning.',
    speed: 38, boost: 62, turn: 1.35, pitch: 1.15, hp: 100, hitR: 2.4, bank: 0.85, boostFill: 0.18,
  },
  quad: {
    label: 'Quadcopter', desc: 'Slow, but spins on the spot and climbs straight up. Small target.',
    speed: 24, boost: 40, turn: 2.6, pitch: 2.2, hp: 85, hitR: 1.8, bank: 0.35, boostFill: 0.22, hover: true, climb: 24,
  },
  rocket: {
    label: 'Rocket', desc: 'Blazing fast and tough, but turns wide. Can outrun missiles.',
    speed: 56, boost: 90, turn: 0.85, pitch: 0.8, hp: 120, hitR: 2.4, bank: 0.5, boostFill: 0.26,
  },
};
export const CRAFT_IDS = Object.keys(CRAFTS);

// ---------------------------------------------------------------- your own aircraft
// The Design Aircraft screen builds a craft from parts. A design is plain data
// (saved on the device), turned into a craft (same fields as CRAFTS) by buildCraft().
//   frame: which body it starts from (plane / quad / rocket: how it flies)
//   wings: wing shape (planes and rockets; quadcopters have rotors instead)
//   engine / armor / handling: stat points, 1-5 each, sharing a budget
//   color / trim: body and trim colors      name: shown over the aircraft
export const WINGS = {
  straight: { label: 'Straight', desc: 'Steady all-rounder.', speed: 1, turn: 1, pitch: 1, hitR: 1 },
  swept: { label: 'Swept', desc: 'Faster, but turns a little wider.', speed: 1.1, turn: 0.88, pitch: 0.95, hitR: 0.95 },
  delta: { label: 'Delta', desc: 'Snappy climbs and a smaller target.', speed: 0.97, turn: 0.95, pitch: 1.2, hitR: 0.88 },
  biplane: { label: 'Biplane', desc: 'Turns on a dime, but slow and a big target.', speed: 0.85, turn: 1.25, pitch: 1.2, hitR: 1.15 },
};
export const WING_IDS = Object.keys(WINGS);
export const DESIGN_STAT_MIN = 1;
export const DESIGN_STAT_MAX = 5;
export const DESIGN_BUDGET = 10;
export const DEFAULT_DESIGN = { name: 'MY JET', frame: 'plane', wings: 'swept', engine: 4, armor: 3, handling: 3, color: 0xe0402a, trim: 0xf2f2f2 };

export const designPoints = (d) => d.engine + d.armor + d.handling;

// Fill in anything missing or invalid (an old or hand-edited save).
export function cleanDesign(def = {}) {
  const d = { ...DEFAULT_DESIGN, ...def };
  if (!CRAFTS[d.frame]) d.frame = DEFAULT_DESIGN.frame;
  if (!WINGS[d.wings]) d.wings = DEFAULT_DESIGN.wings;
  d.name = String(d.name || '').trim().slice(0, 12) || 'MY JET';
  for (const k of ['engine', 'armor', 'handling']) {
    d[k] = clamp(Math.round(Number(d[k]) || 3), DESIGN_STAT_MIN, DESIGN_STAT_MAX);
  }
  while (designPoints(d) > DESIGN_BUDGET) {
    const k = ['engine', 'armor', 'handling'].sort((a, b) => d[b] - d[a])[0];
    d[k]--;
  }
  for (const k of ['color', 'trim']) d[k] = Number.isInteger(d[k]) && d[k] >= 0 && d[k] <= 0xffffff ? d[k] : DEFAULT_DESIGN[k];
  return d;
}

// Turn a design into a craft. 3 points in a stat = the stock craft's value.
export function buildCraft(def) {
  const d = cleanDesign(def);
  const base = CRAFTS[d.frame];
  const w = d.frame === 'quad' ? WINGS.straight : WINGS[d.wings];
  const engine = 0.82 + 0.06 * d.engine;      // speed, boost and how fast boost refills
  const armor = 0.7 + 0.1 * d.armor;          // health (heavier armor is a slightly bigger target)
  const handling = 0.76 + 0.08 * d.handling;  // turning and pitching
  return {
    ...base,
    label: d.name,
    desc: `Your design: ${base.label}${d.frame === 'quad' ? '' : `, ${WINGS[d.wings].label.toLowerCase()} wings`}.`,
    speed: base.speed * engine * w.speed,
    boost: base.boost * engine * w.speed,
    boostFill: base.boostFill * engine,
    turn: base.turn * handling * w.turn,
    pitch: base.pitch * handling * w.pitch,
    hp: Math.round(base.hp * armor),
    hitR: base.hitR * w.hitR * (0.94 + 0.02 * d.armor),
    ...(base.climb ? { climb: base.climb * engine } : {}),
    frame: d.frame,
    design: d,
  };
}

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

export function forwardOf(yaw, pitch) {
  const c = Math.cos(pitch);
  return { x: Math.sin(yaw) * c, y: Math.sin(pitch), z: Math.cos(yaw) * c };
}

class Plane {
  constructor({ id, team, name, color, pilot, craft }) {
    this.id = id;
    this.team = team;
    this.name = name;
    this.color = color;
    // craft: a stock craft's id, or a craft built from a design (buildCraft()).
    if (craft && typeof craft === 'object') {
      this.craft = craft;
      this.craftId = craft.frame;
    } else {
      this.craftId = CRAFTS[craft] ? craft : 'plane';
      this.craft = CRAFTS[this.craftId];
    }
    this.maxHp = this.craft.hp;
    this.pilot = pilot;            // { kind: 'human', slot } or { kind: 'cpu' }
    this.cpu = pilot.kind === 'cpu';
    this.skill = SKILL[this.cpu ? 'cpu' : 'human'];
    this.kills = 0;
    this.deaths = 0;
    this.shots = 0;
    this.hits = 0;
    this.brain = { burst: 0, wait: rand(1.5, 3.5), missileWait: rand(18, 30), wobble: rand(0, 10) };
  }

  get forward() { return forwardOf(this.yaw, this.pitch); }
  get invulnerable() { return this.safeT > 0 || this.rollT > 0; }
}

export class AirGame {
  // pilots: [{ team, name, kind: 'human' | 'cpu', slot, craft: 'plane' | 'quad' | 'rocket' | buildCraft(design) }]
  // input: the Input (for human pilots). killsToWin; timeLimit in seconds, or 0
  // for none (the fight goes on until a side reaches killsToWin).
  constructor({ pilots, input, killsToWin = 5, timeLimit = 0, demo = false }) {
    this.input = input;
    this.killsToWin = killsToWin;
    this.timeLimit = timeLimit;
    this.demo = demo;
    this.listeners = [];
    this.planes = pilots.map((p, i) => new Plane({
      id: i, team: p.team, name: p.name, color: p.color ?? (p.craft && p.craft.design ? p.craft.design.color : TEAM_COLORS[p.team]),
      pilot: { kind: p.kind, slot: p.slot ?? null }, craft: p.craft,
    }));
    this.bullets = [];
    this.missiles = [];
    this.score = [0, 0];
    this.clock = timeLimit; // counts down, or up from 0 with no time limit
    this.acc = 0;
    this.time = 0;
    this.result = null;
    this.nextId = 1;
    this.held = this.planes.map(() => ({ missile: false, roll: 0 }));
  }

  get humans() { return this.planes.filter((p) => !p.cpu); }
  enemiesOf(p) { return this.planes.filter((q) => q.team !== p.team); }

  on(fn) { this.listeners.push(fn); }
  emit(type, data = {}) {
    const e = { ...data, type };
    for (const fn of this.listeners) fn(e, this);
  }

  start() {
    // Spread each team along its side of the arena, all facing the middle.
    for (const team of [0, 1]) {
      const list = this.planes.filter((p) => p.team === team);
      list.forEach((p, k) => this.spawn(p, k, list.length));
    }
    this.setPhase('intro');
    this.emit('intro');
  }

  setPhase(p) { this.phase = p; this.phaseT = 0; }

  spawn(p, k = Math.floor(Math.random() * 3), n = 3) {
    const side = p.team === 0 ? -1 : 1;
    const z = (k - (n - 1) / 2) * 30;
    p.pos = { x: side * 160, y: 55 + (k % 2) * 14, z };
    p.vel = { x: 0, y: 0, z: 0 };
    p.yaw = side < 0 ? Math.PI / 2 : -Math.PI / 2;
    p.pitch = 0;
    p.roll = 0;
    p.speed = this.cruise(p);
    p.hp = p.maxHp;
    p.alive = true;
    p.deadT = 0;
    p.safeT = SPAWN_SAFE;
    p.boost = 1;
    p.boosting = false;
    p.gunCD = 0;
    p.missileCD = 2;
    p.rollT = 0;
    p.rollCD = 0;
    p.rollDir = 0;
    p.lastHitBy = null;
    p.warn = null;
    p.turnIn = 0;
  }

  // ---------------------------------------------------------------- loop
  update(rawDt) {
    // Slow motion for the final kill
    const dt = this.phase === 'over' && this.phaseT < 1.5 ? rawDt * 0.35 : rawDt;
    // Button presses happen between frames; keep them until a step uses them.
    this.planes.forEach((p, i) => {
      if (p.cpu) return;
      const s = this.stateFor(p);
      if (s.cross) this.held[i].missile = true;
      if (s.slipL) this.held[i].roll = -1;
      if (s.slipR) this.held[i].roll = 1;
    });
    this.acc = Math.min(this.acc + dt, STEP * MAX_STEPS);
    while (this.acc >= STEP) {
      this.acc -= STEP;
      this.step(STEP);
    }
    return dt;
  }

  stateFor(p) {
    const inp = this.input;
    if (!inp) return {};
    return p.pilot.slot == null ? inp.state : inp.players[p.pilot.slot];
  }

  controlsFor(p, i, dt) {
    if (p.cpu) return this.cpuControls(p, dt);
    const s = this.stateFor(p);
    const h = this.held[i];
    const c = { turn: s.moveX || 0, pitch: s.moveY || 0, fire: !!s.fireHeld, boost: !!s.block, missile: h.missile, roll: h.roll };
    h.missile = false;
    h.roll = 0;
    return c;
  }

  step(dt) {
    this.phaseT += dt;
    this.time += dt;
    const flying = this.phase === 'fight';
    switch (this.phase) {
      case 'intro': {
        const n = Math.ceil(3 - this.phaseT);
        if (n !== this.count && n > 0) { this.count = n; this.emit('count', { n }); }
        if (this.phaseT >= 3) { this.setPhase('fight'); this.emit('go'); }
        break;
      }
      case 'fight':
        if (!this.timeLimit) { this.clock += dt; break; }
        this.clock -= dt;
        if (this.clock <= 10 && this.clock + dt > 10) this.emit('tenSeconds');
        if (this.clock <= 0) { this.clock = 0; this.finish('time'); }
        break;
      default:
        break;
    }

    this.planes.forEach((p, i) => {
      if (!p.alive) { this.updateDead(p, dt); return; }
      // Before the start everyone cruises straight; after the end, they keep flying.
      const c = flying ? this.controlsFor(p, i, dt) : { turn: 0, pitch: 0 };
      this.fly(p, c, dt);
      if (flying) this.weapons(p, c, dt);
    });
    this.updateBullets(dt);
    this.updateMissiles(dt);
  }

  // ---------------------------------------------------------------- flight
  // Cruise speed: CPUs fly a little slower than their craft's normal speed.
  cruise(p) { return p.cpu ? p.craft.speed * (CPU_SPEED / SPEED) : p.craft.speed; }

  fly(p, c, dt) {
    const k = p.craft;
    p.safeT = Math.max(0, p.safeT - dt);
    p.rollCD = Math.max(0, p.rollCD - dt);
    if (c.roll && p.rollCD <= 0 && p.rollT <= 0) {
      p.rollT = ROLL_TIME;
      p.rollDir = c.roll;
      p.rollCD = ROLL_CD;
      this.emit('roll', { plane: p });
    }

    let turn = clamp(c.turn || 0, -1, 1), pitchIn = clamp(c.pitch || 0, -1, 1);
    p.warn = null;
    // Arena edge: turn back toward the middle by itself.
    const r = Math.hypot(p.pos.x, p.pos.z);
    if (r > ARENA_R) {
      const want = Math.atan2(-p.pos.x, -p.pos.z);
      const err = wrap(want - p.yaw);
      turn = clamp(-err * 2, -1, 1);
      p.warn = 'TURN BACK';
    }
    // Too low: pull up. Too high: level off.
    if (p.pos.y < FLOOR + 10) {
      pitchIn = Math.max(pitchIn, (FLOOR + 10 - p.pos.y) / 6);
      p.warn = 'PULL UP';
    }
    if (p.pos.y > CEILING) pitchIn = Math.min(pitchIn, -(p.pos.y - CEILING) / 10);

    p.turnIn = turn;
    p.climbIn = pitchIn;
    p.yaw = wrap(p.yaw - turn * k.turn * dt);
    if (k.hover) {
      // Quadcopter: the stick climbs and sinks; the nose just tips toward it.
      const tilt = pitchIn * 0.3;
      p.pitch += (tilt - p.pitch) * (1 - Math.exp(-k.pitch * 2 * dt));
    } else {
      p.pitch = clamp(p.pitch + pitchIn * k.pitch * dt, -1.0, 1.0);
      // With the stick let go, the nose drifts back to level (easier to fly).
      if (Math.abs(pitchIn) < 0.1) p.pitch *= 1 - 0.6 * dt;
    }

    // Boost meter
    p.boosting = !!c.boost && p.boost > 0.02 && !p.cpu;
    p.boost = clamp(p.boost + (p.boosting ? -0.4 : k.boostFill) * dt, 0, 1);
    const target = p.boosting ? k.boost : this.cruise(p);
    p.speed += (target - p.speed) * (1 - Math.exp(-2 * dt));

    // Bank into turns; a barrel roll spins all the way round and slides sideways.
    const bank = turn * k.bank;
    if (p.rollT > 0) {
      p.rollT -= dt;
      const k = 1 - p.rollT / ROLL_TIME;
      p.roll = bank + p.rollDir * k * Math.PI * 2;
    } else {
      p.roll += (bank - p.roll) * (1 - Math.exp(-5 * dt));
    }

    const f = p.forward;
    if (k.hover) {
      // Level flight forward, plus straight up or down from the stick.
      p.vel = { x: Math.sin(p.yaw) * p.speed, y: pitchIn * k.climb, z: Math.cos(p.yaw) * p.speed };
    } else {
      p.vel = { x: f.x * p.speed, y: f.y * p.speed, z: f.z * p.speed };
    }
    if (p.rollT > 0) {
      // Slide to the side of the roll (right = (-cos yaw, 0, sin yaw))
      const side = Math.sin(Math.PI * (1 - p.rollT / ROLL_TIME)) * 16 * p.rollDir;
      p.vel.x += -Math.cos(p.yaw) * side;
      p.vel.z += Math.sin(p.yaw) * side;
    }
    p.pos.x += p.vel.x * dt;
    p.pos.y += p.vel.y * dt;
    p.pos.z += p.vel.z * dt;
    if (p.pos.y < 1.5) this.shotDown(p, p.lastHitBy, 'crash');
  }

  updateDead(p, dt) {
    p.deadT += dt;
    if (!p.exploded) {
      // Spiral down trailing smoke, then blow up.
      p.pitch = Math.max(-1.1, p.pitch - 0.8 * dt);
      p.roll += 6 * dt;
      p.yaw += 0.8 * dt;
      const f = p.forward;
      p.pos.x += f.x * p.speed * dt;
      p.pos.y += f.y * p.speed * dt - 6 * dt;
      p.pos.z += f.z * p.speed * dt;
      if (p.pos.y < 1 || p.deadT > 2.2) {
        p.exploded = true;
        this.emit('explode', { plane: p, at: { ...p.pos } });
      }
      return;
    }
    if (p.deadT >= RESPAWN && this.phase !== 'over') {
      p.exploded = false;
      this.spawn(p);
      this.emit('respawn', { plane: p });
    }
  }

  // ---------------------------------------------------------------- weapons
  // Best enemy within `cone` (radians) of the nose, nearest-to-center first.
  findTarget(p, cone, range) {
    const f = p.forward;
    let best = null, bestScore = Infinity;
    for (const q of this.enemiesOf(p)) {
      if (!q.alive) continue;
      const dx = q.pos.x - p.pos.x, dy = q.pos.y - p.pos.y, dz = q.pos.z - p.pos.z;
      const d = Math.hypot(dx, dy, dz);
      if (d > range || d < 1) continue;
      const ang = Math.acos(clamp((dx * f.x + dy * f.y + dz * f.z) / d, -1, 1));
      if (ang > cone) continue;
      const score = ang * 3 + d / range;
      if (score < bestScore) { bestScore = score; best = q; }
    }
    return best;
  }

  weapons(p, c, dt) {
    p.gunCD -= dt;
    p.missileCD = Math.max(0, p.missileCD - dt);
    if (c.fire && p.gunCD <= 0) {
      p.gunCD = GUN_CD;
      this.fireBullet(p);
    }
    if (c.missile && p.missileCD <= 0) {
      p.missileCD = MISSILE_CD;
      this.fireMissile(p);
    }
  }

  fireBullet(p) {
    const f = p.forward;
    let d = { ...f };
    // Aim assist: bend the shot toward where a nearby enemy in front will be.
    const t = this.findTarget(p, p.skill.assist, 200);
    if (t) {
      const dist = Math.hypot(t.pos.x - p.pos.x, t.pos.y - p.pos.y, t.pos.z - p.pos.z);
      const lead = dist / BULLET_SPEED;
      const ax = t.pos.x + t.vel.x * lead - p.pos.x, ay = t.pos.y + t.vel.y * lead - p.pos.y, az = t.pos.z + t.vel.z * lead - p.pos.z;
      const l = Math.hypot(ax, ay, az) || 1;
      d = { x: ax / l, y: ay / l, z: az / l };
    }
    const s = p.skill.spread;
    d.x += rand(-s, s); d.y += rand(-s, s); d.z += rand(-s, s);
    const l = Math.hypot(d.x, d.y, d.z) || 1;
    const side = (p.shots++ % 2 ? 1 : -1) * 1.1; // alternate wing guns
    const rx = -Math.cos(p.yaw), rz = Math.sin(p.yaw);
    this.bullets.push({
      id: this.nextId++, owner: p, team: p.team, dmg: p.skill.dmg, life: BULLET_LIFE,
      pos: { x: p.pos.x + f.x * 2.5 + rx * side, y: p.pos.y + f.y * 2.5 - 0.2, z: p.pos.z + f.z * 2.5 + rz * side },
      vel: { x: d.x / l * BULLET_SPEED + p.vel.x * 0.5, y: d.y / l * BULLET_SPEED + p.vel.y * 0.5, z: d.z / l * BULLET_SPEED + p.vel.z * 0.5 },
    });
    if (!p.cpu || this.shotSound !== this.time) { this.shotSound = this.time; this.emit('shot', { plane: p }); }
  }

  fireMissile(p) {
    const f = p.forward;
    const target = this.findTarget(p, 0.55, 260);
    this.missiles.push({
      id: this.nextId++, owner: p, team: p.team, target, life: MISSILE_LIFE,
      pos: { x: p.pos.x + f.x * 3, y: p.pos.y - 0.8, z: p.pos.z + f.z * 3 },
      dir: { ...f }, speed: Math.max(p.speed + 10, 50),
    });
    this.emit('missile', { plane: p, target });
  }

  updateBullets(dt) {
    const keep = [];
    for (const b of this.bullets) {
      b.life -= dt;
      const ox = b.pos.x, oy = b.pos.y, oz = b.pos.z;
      b.pos.x += b.vel.x * dt; b.pos.y += b.vel.y * dt; b.pos.z += b.vel.z * dt;
      let hit = null;
      if (this.phase === 'fight') {
        for (const q of this.planes) {
          if (q.team === b.team || !q.alive || q.invulnerable) continue;
          if (segDist(ox, oy, oz, b.pos.x, b.pos.y, b.pos.z, q.pos) < q.craft.hitR) { hit = q; break; }
        }
      }
      if (hit) { this.damage(hit, b.dmg, b.owner, 'gun', { ...b.pos }); continue; }
      if (b.life > 0 && b.pos.y > 0) keep.push(b);
    }
    this.bullets = keep;
  }

  updateMissiles(dt) {
    const keep = [];
    for (const m of this.missiles) {
      m.life -= dt;
      const t = m.target;
      // A barrel roll can shake the missile off.
      if (t && t.rollT > 0 && !m.rollChecked) { m.rollChecked = true; if (Math.random() < 0.75) { m.target = null; this.emit('evaded', { plane: t }); } }
      if (m.target && m.target.alive) {
        const tx = t.pos.x - m.pos.x, ty = t.pos.y - m.pos.y, tz = t.pos.z - m.pos.z;
        const l = Math.hypot(tx, ty, tz) || 1;
        const want = { x: tx / l, y: ty / l, z: tz / l };
        const dot = clamp(want.x * m.dir.x + want.y * m.dir.y + want.z * m.dir.z, -1, 1);
        const ang = Math.acos(dot);
        const k = ang > 0.0001 ? Math.min(1, (MISSILE_TURN * dt) / ang) : 1;
        m.dir.x += (want.x - m.dir.x) * k; m.dir.y += (want.y - m.dir.y) * k; m.dir.z += (want.z - m.dir.z) * k;
        const dl = Math.hypot(m.dir.x, m.dir.y, m.dir.z) || 1;
        m.dir.x /= dl; m.dir.y /= dl; m.dir.z /= dl;
      }
      m.speed = Math.min(MISSILE_SPEED, m.speed + 40 * dt);
      m.pos.x += m.dir.x * m.speed * dt; m.pos.y += m.dir.y * m.speed * dt; m.pos.z += m.dir.z * m.speed * dt;
      let hit = null;
      if (this.phase === 'fight') {
        for (const q of this.planes) {
          if (q.team === m.team || !q.alive || q.invulnerable) continue;
          if (Math.hypot(q.pos.x - m.pos.x, q.pos.y - m.pos.y, q.pos.z - m.pos.z) < q.craft.hitR + 1.6) { hit = q; break; }
        }
      }
      if (hit) {
        this.emit('boom', { at: { ...m.pos }, big: true });
        this.damage(hit, m.owner.cpu ? MISSILE_DMG * 0.5 : MISSILE_DMG, m.owner, 'missile', { ...m.pos });
        continue;
      }
      if (m.life <= 0 || m.pos.y < 0) { this.emit('boom', { at: { ...m.pos }, big: false }); continue; }
      keep.push(m);
    }
    this.missiles = keep;
  }

  damage(q, dmg, by, how, at) {
    q.hp -= dmg;
    q.lastHitBy = by;
    if (by) by.hits++;
    this.emit('hit', { plane: q, by, how, dmg, at });
    if (q.hp <= 0) this.shotDown(q, by, how);
  }

  shotDown(q, by, how) {
    if (!q.alive) return;
    q.alive = false;
    q.hp = 0;
    q.deadT = 0;
    q.exploded = how === 'crash';
    q.deaths++;
    if (how === 'crash') this.emit('explode', { plane: q, at: { ...q.pos } });
    const team = 1 - q.team; // every plane lost is a point for the other side
    if (this.phase === 'fight') {
      this.score[team]++;
      if (by && by.team === team) by.kills++;
    }
    this.emit('down', { plane: q, by: by && by.team === team ? by : null, how, score: [...this.score] });
    if (this.phase === 'fight' && this.score[team] >= this.killsToWin) this.finish('kills');
  }

  finish(why) {
    const [a, b] = this.score;
    const team = a === b ? -1 : a > b ? 0 : 1;
    this.result = { team, why, score: [...this.score], time: this.timeLimit ? this.timeLimit - this.clock : this.clock, planes: this.planes };
    this.setPhase('over');
    this.emit('over', { result: this.result });
  }

  // ---------------------------------------------------------------- CPU pilots
  // Extremely easy: they chase the nearest enemy with lazy, wobbly turns, fire
  // short inaccurate bursts only when lined up, and rarely fire a missile.
  cpuControls(p, dt) {
    const b = p.brain;
    const c = { turn: 0, pitch: 0, fire: false, missile: false, roll: 0 };
    b.wobble += dt;
    let t = null, best = Infinity;
    for (const q of this.enemiesOf(p)) {
      if (!q.alive) continue;
      const d = Math.hypot(q.pos.x - p.pos.x, q.pos.y - p.pos.y, q.pos.z - p.pos.z);
      if (d < best) { best = d; t = q; }
    }
    if (!t) {
      c.turn = Math.sin(b.wobble * 0.4) * 0.3;
      return c;
    }
    const dx = t.pos.x - p.pos.x, dy = t.pos.y - p.pos.y, dz = t.pos.z - p.pos.z;
    const wantYaw = Math.atan2(dx, dz);
    const wantPitch = Math.atan2(dy, Math.hypot(dx, dz));
    const yawErr = wrap(wantYaw - p.yaw);
    // Lazy: at most 45% of full turn, and some wobble so they're easy to dodge.
    c.turn = clamp(-yawErr * 1.2, -0.45, 0.45) + Math.sin(b.wobble * 1.3) * 0.15;
    c.pitch = clamp((wantPitch - p.pitch) * 1.5, -0.4, 0.4);

    const f = p.forward;
    const ang = Math.acos(clamp((dx * f.x + dy * f.y + dz * f.z) / (best || 1), -1, 1));
    b.wait -= dt;
    if (b.burst > 0) {
      b.burst -= dt;
      c.fire = true;
      if (b.burst <= 0) b.wait = rand(2.5, 4.5);
    } else if (b.wait <= 0 && ang < 0.14 && best < 150) {
      b.burst = rand(0.3, 0.6);
    }
    b.missileWait -= dt;
    if (b.missileWait <= 0 && ang < 0.3 && best < 200) {
      c.missile = true;
      b.missileWait = rand(25, 40);
    }
    return c;
  }
}

// Distance from point q to the segment (a -> b).
function segDist(ax, ay, az, bx, by, bz, q) {
  const vx = bx - ax, vy = by - ay, vz = bz - az;
  const wx = q.x - ax, wy = q.y - ay, wz = q.z - az;
  const l2 = vx * vx + vy * vy + vz * vz || 1;
  const t = clamp((wx * vx + wy * vy + wz * vz) / l2, 0, 1);
  return Math.hypot(wx - vx * t, wy - vy * t, wz - vz * t);
}
