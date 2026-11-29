// Battlefield mode: you alone, sword in hand, against waves of weaker swordfighters.
// Pure game logic (the look lives in render/battlefield.js, the HUD in battleui.js).
//
//  - The battlefield is a long path running toward -z, split into zones. Each zone
//    holds one wave. Beat every enemy in it, then march on to the next.
//  - Enemies are weaker than you (less health, softer hits, slow to react), but there
//    are lots of them. They surround you and take turns: only a few attack at once
//    (more on harder difficulties), while the rest circle and wait for an opening.
//  - Your sword reaches further than fists, and a hook (a wide slash) or a power move
//    hits every enemy in front of you.
//  - Between waves you get some health back. Fall once and the battle is over.
import { Fighter } from './fighter.js';

export const FIELD_HALF_X = 6;     // half-width of the path
export const ZONE_LEN = 18;        // distance between wave zones
const ZONE_FRONT = 7;              // how far ahead of a zone's center you can go while it's being fought
const ZONE_BACK = 8;               // ...and how far behind it
export const zoneCenter = (k) => -k * ZONE_LEN;

const STEP = 1 / 240;              // fixed simulation step (same as match.js)
const MAX_STEPS = 24;
const MIN_SEP = 0.9;
const KO_LINGER = 3.2;             // seconds a beaten enemy stays on the ground

export const WAVES = [
  { grunt: 3 },
  { grunt: 5 },
  { grunt: 5, veteran: 1 },
  { grunt: 6, veteran: 2 },
  { grunt: 4, veteran: 2, captain: 1 },
];

// Enemy types. reaction: delay before they swing once in range (seconds, min-max);
// block: chance to raise a guard against your swing; maxSwings: swings in a row before
// they step back and let someone else have a go.
export const ENEMY_KINDS = {
  grunt: {
    name: 'Soldier', maxHp: 24, power: 0.45, speed: 0.82, reaction: [0.45, 0.85], block: 0.12,
    cooldown: [1.3, 2.4], maxSwings: 1, moves: ['jab', 'cross', 'hook'],
    colors: { trunks: 0x5a5046, gloves: 0x6b5a44, shoes: 0x2a2018 },
  },
  veteran: {
    name: 'Veteran', maxHp: 50, power: 0.6, speed: 0.95, reaction: [0.3, 0.55], block: 0.3,
    cooldown: [1.0, 1.8], maxSwings: 2, moves: ['jab', 'cross', 'hook', 'upper'],
    colors: { trunks: 0x7a1e1e, gloves: 0x4a1010, shoes: 0x1a1010 },
  },
  captain: {
    name: 'Captain', maxHp: 150, power: 0.85, speed: 1.0, reaction: [0.18, 0.35], block: 0.5,
    cooldown: [0.6, 1.2], maxSwings: 3, moves: ['jab', 'cross', 'hook', 'upper'], scale: 1.2,
    colors: { trunks: 0x15151a, gloves: 0xd8a400, shoes: 0x111111, hair: 0x111111 },
    powerMove: { name: 'Warlord Cleave', style: 'haymaker', element: 'shadow', power: 4, speed: 3, reach: 3 },
  },
};

// attackers: how many enemies may attack at the same time; dmg: their damage multiplier.
const DIFFICULTY = {
  easy: { attackers: 1, dmg: 0.7 },
  normal: { attackers: 2, dmg: 1 },
  hard: { attackers: 3, dmg: 1.3 },
};

// How wide a swing sweeps (cosine of the half-angle in front of the swinger).
// Hooks are wide slashes; jabs and crosses are thrusts.
const ARC = { jab: 0.8, cross: 0.75, hook: 0.05, upper: 0.45, power: -0.2 };

const SKINS = [0xffdbac, 0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0x5c3a1e];
const HAIRS = [0x111111, 0x2a1a0a, 0x6a4020, 0x9a9a9a, null];
const IDLE = { moveX: 0, moveY: 0, block: false, attack: null, slip: 0 };

const rand = (a, b) => a + Math.random() * (b - a);
const pickOne = (arr) => arr[Math.floor(Math.random() * arr.length)];

// The enemy "brain": a deliberately clumsy AI. See Battle.enemyIntent.
class Brain {
  constructor(kind, k) {
    this.kind = kind;
    this.cfg = ENEMY_KINDS[kind];
    this.role = 'wait';                 // 'wait' (circle at a distance) or 'engage' (go in and swing)
    this.angle = rand(0, Math.PI * 2);  // where around you they wait
    this.circle = Math.random() < 0.5 ? -1 : 1;
    this.rest = rand(0.4, 1.2) + k * 0.15; // don't all rush in the moment they arrive
    this.cd = rand(...this.cfg.cooldown) * 0.5;
    this.windT = -1;                     // telegraph timer before a swing
    this.swings = 0;
    this.blockT = 0;
    this.seen = -1;
  }
}

export class Battle {
  // heroDef: a fighter definition (as in main.js). heroController: a HumanController.
  constructor({ heroDef, heroController, difficulty = 'normal' }) {
    this.diff = DIFFICULTY[difficulty] || DIFFICULTY.normal;
    this.difficulty = difficulty;
    this.ctrl = heroController;
    this.hero = new Fighter(heroDef);
    this.hero.maxHp = 200;
    this.hero.resetForFight();
    this.hero.weapon = { type: 'sword', uses: Infinity };
    this.hero.resetPosition(0, 4);
    this.hero.yaw = Math.PI; // facing down the path (-z)
    this.enemies = [];        // everyone spawned this wave (beaten ones linger, then go)
    this.listeners = [];
    this.wave = -1;
    this.kos = 0;
    this.time = 0;
    this.damageTaken = 0;
    this.result = null;
    this.timeScale = 1;
    this.slowT = 0;
    this.acc = 0;
    this.target = null;
    this.pending = { attack: null, slip: 0 };
    this.cur = IDLE;
    this.nextId = 1;
  }

  get totalWaves() { return WAVES.length; }
  get standingEnemies() { return this.enemies.filter((e) => !e.isDown); }
  // Everyone the renderer should draw.
  get fighters() { return [this.hero, ...this.enemies]; }

  on(fn) { this.listeners.push(fn); }
  emit(type, data = {}) {
    if (type === 'powerStart') this.slowT = 0.35;
    const e = { ...data, type };
    for (const fn of this.listeners) fn(e, this);
  }

  start() {
    this.startWave(0);
  }

  setPhase(p) { this.phase = p; this.phaseT = 0; }

  startWave(k) {
    this.wave = k;
    const c = zoneCenter(k);
    const w = WAVES[k];
    const list = [];
    for (const kind of ['captain', 'veteran', 'grunt']) for (let i = 0; i < (w[kind] || 0); i++) list.push(kind);
    list.forEach((kind, i) => this.spawn(kind, i, list.length, c));
    this.setPhase('intro');
    this.emit('waveStart', { wave: k + 1, total: WAVES.length, count: list.length, captain: !!w.captain, final: k === WAVES.length - 1 });
  }

  // Enemies line up across the far side of the zone, a few coming in from the flanks.
  spawn(kind, i, n, c) {
    const cfg = ENEMY_KINDS[kind];
    const colors = { skin: pickOne(SKINS), hair: pickOne(HAIRS), ...cfg.colors };
    const f = new Fighter({
      name: cfg.name, colors, power: cfg.power, speed: cfg.speed,
      powerMove: cfg.powerMove || { name: '-', style: 'haymaker', element: 'fire' },
    });
    f.maxHp = cfg.maxHp;
    f.resetForFight();
    f.id = this.nextId++;
    f.kind = kind;
    f.scale = cfg.scale || 1;
    f.weapon = { type: 'sword', uses: Infinity };
    f.brain = new Brain(kind, i);
    const flank = n > 3 && i >= n - 2;
    const x = flank ? (i % 2 ? 1 : -1) * (FIELD_HALF_X - 0.8) : (i - (n - (n > 3 ? 2 : 0) - 1) / 2) * 1.6;
    const z = flank ? c - 1 + Math.random() : c - ZONE_FRONT + 1.2 + Math.random() * 1.5;
    f.resetPosition(x, z);
    f.yaw = 0; // facing back up the path, toward you
    this.enemies.push(f);
  }

  // Called once per display frame with the real elapsed time.
  update(rawDt) {
    this.slowT = Math.max(0, this.slowT - rawDt);
    const slowKO = (this.phase === 'clear' || this.phase === 'defeat') && this.phaseT < 1.2;
    this.timeScale = slowKO ? 0.35 : this.slowT > 0 ? 0.45 : 1;
    const dt = rawDt * this.timeScale;

    // Human input is read once per frame; button presses are held until a step uses them.
    const intent = this.ctrl.getIntent(this.hero, null, dt, this);
    this.cur = intent;
    if (intent.attack) this.pending.attack = intent.attack;
    if (intent.slip) this.pending.slip = intent.slip;

    this.acc = Math.min(this.acc + dt, STEP * MAX_STEPS);
    while (this.acc >= STEP) {
      this.acc -= STEP;
      this.step(STEP);
    }
    return dt;
  }

  takeHeroIntent() {
    const out = { ...this.cur, attack: this.pending.attack, slip: this.pending.slip };
    this.pending.attack = null; this.pending.slip = 0;
    return out;
  }

  step(dt) {
    this.phaseT += dt;
    const hero = this.hero;
    const control = this.phase === 'fight' || this.phase === 'march' || this.phase === 'clear';
    if (!control) { this.pending.attack = null; this.pending.slip = 0; }
    if (this.phase === 'fight' || this.phase === 'march') this.time += dt;

    switch (this.phase) {
      case 'intro':
        if (this.phaseT >= 1.6) { this.setPhase('fight'); this.emit('fight', { wave: this.wave + 1 }); }
        break;
      case 'fight':
        this.assignAttackers();
        break;
      case 'clear':
        if (this.phaseT >= 2.4) {
          if (this.wave >= WAVES.length - 1) { this.finish(true); break; }
          this.setPhase('march');
          this.emit('march', { next: this.wave + 2 });
        }
        break;
      case 'march':
        // Walk on to the next zone; the next wave appears as you reach it.
        if (hero.pos.z < zoneCenter(this.wave + 1) + ZONE_BACK - 3) this.startWave(this.wave + 1);
        break;
      case 'defeat':
        if (this.phaseT >= 3) this.finish(false);
        break;
      default:
        break;
    }

    // You: the stick moves you relative to the camera (which looks down the path),
    // while you keep facing your current target.
    this.pickTarget();
    const raw = control ? this.takeHeroIntent() : IDLE;
    const opp = this.target || this.ghostAhead(raw);
    hero.update(dt, this.toFrame(raw, hero, opp), opp, this);

    for (const e of this.enemies) {
      const intent = this.phase === 'fight' && !e.isDown && hero.state !== 'ko' ? this.enemyIntent(e, dt) : this.enemyIdle(e);
      e.update(dt, intent, hero, this);
      if (e.isDown) e.koT = (e.koT || 0) + dt;
    }
    // Beaten enemies lie there a moment, then are gone.
    this.enemies = this.enemies.filter((e) => !(e.isDown && e.koT > KO_LINGER));
    this.constrain();
  }

  // ---------------------------------------------------------------- your fighter
  // Lock on to the nearest enemy; keep the same one until it's beaten or another is
  // much closer, so your facing doesn't flicker between enemies.
  pickTarget() {
    const h = this.hero.pos;
    const d = (e) => Math.hypot(e.pos.x - h.x, e.pos.z - h.z);
    let best = null, bd = 7;
    for (const e of this.standingEnemies) { const x = d(e); if (x < bd) { bd = x; best = e; } }
    const cur = this.target;
    if (cur && !cur.isDown && this.enemies.includes(cur) && d(cur) < 7 && !(best && d(best) < d(cur) * 0.6)) return;
    this.target = best;
  }

  // With nobody to face, face where you're walking (or keep facing the same way).
  ghostAhead(intent) {
    const h = this.hero;
    let dx = intent.moveX, dz = -intent.moveY;
    if (Math.hypot(dx, dz) < 0.2) { dx = Math.sin(h.yaw); dz = Math.cos(h.yaw); }
    const l = Math.hypot(dx, dz) || 1;
    return { pos: { x: h.pos.x + (dx / l) * 10, z: h.pos.z + (dz / l) * 10 }, ghost: true };
  }

  // Turn a screen-relative stick (up = down the path) into the fighter's own
  // forward/right frame toward `opp` (which is how Fighter.update reads it).
  toFrame(intent, me, opp) {
    const wx = intent.moveX, wz = -intent.moveY;
    const dx = opp.pos.x - me.pos.x, dz = opp.pos.z - me.pos.z;
    const l = Math.hypot(dx, dz) || 1;
    const fx = dx / l, fz = dz / l, rx = -fz, rz = fx;
    return { ...intent, moveY: wx * fx + wz * fz, moveX: wx * rx + wz * rz };
  }

  // ---------------------------------------------------------------- enemies
  // Only a few enemies attack at once; the rest wait their turn.
  assignAttackers() {
    const standing = this.standingEnemies;
    const engaged = standing.filter((e) => e.brain.role === 'engage');
    let free = this.diff.attackers - engaged.length;
    if (free <= 0) return;
    const h = this.hero.pos;
    const waiting = standing
      .filter((e) => e.brain.role === 'wait' && e.brain.rest <= 0)
      .sort((a, b) => Math.hypot(a.pos.x - h.x, a.pos.z - h.z) - Math.hypot(b.pos.x - h.x, b.pos.z - h.z));
    for (const e of waiting) {
      if (free-- <= 0) break;
      e.brain.role = 'engage';
      e.brain.swings = 0;
      e.brain.windT = -1;
    }
  }

  enemyIdle(e) {
    return IDLE;
  }

  // Clumsy on purpose: slow to react, telegraphs every swing, rarely blocks.
  enemyIntent(e, dt) {
    const b = e.brain, cfg = b.cfg, hero = this.hero;
    const intent = { ...IDLE };
    const dx = hero.pos.x - e.pos.x, dz = hero.pos.z - e.pos.z;
    const dist = Math.hypot(dx, dz) || 0.001;
    b.rest = Math.max(0, b.rest - dt);
    b.cd -= dt;

    // Guard against your swing (once per swing, by chance)
    if (hero.state === 'attack' && hero.attackId !== b.seen && dist < 3) {
      b.seen = hero.attackId;
      if (Math.random() < cfg.block) b.blockT = 0.55;
    }
    if (b.blockT > 0) {
      b.blockT -= dt;
      intent.block = true;
      return intent;
    }

    if (b.role === 'wait') {
      // Circle at a distance, spread around you, waiting for a turn.
      b.angle += b.circle * 0.25 * dt;
      const R = 3.3 + (cfg.scale ? 0.4 : 0);
      const sx = hero.pos.x + Math.cos(b.angle) * R, sz = hero.pos.z + Math.sin(b.angle) * R;
      let wx = sx - e.pos.x, wz = sz - e.pos.z;
      const l = Math.hypot(wx, wz);
      if (l > 0.25) {
        const k = Math.min(1, l) * 0.75 / l;
        wx *= k; wz *= k;
        const fx = dx / dist, fz = dz / dist;
        intent.moveY = wx * fx + wz * fz;
        intent.moveX = wx * -fz + wz * fx;
      }
      return intent;
    }

    // Engaged: walk in, wind up (a visible pause), swing.
    const reach = 1.85 + (cfg.scale ? 0.2 : 0);
    if (dist > reach) {
      intent.moveY = 1;
      intent.moveX = b.circle * 0.15;
      b.windT = -1;
      return intent;
    }
    if (dist < 1.1) intent.moveY = -0.4;
    if (!e.canAct || b.cd > 0) return intent;
    if (b.windT < 0) b.windT = rand(...cfg.reaction);
    b.windT -= dt;
    if (b.windT > 0) return intent;
    b.windT = -1;
    const usePower = e.powerReady && Math.random() < 0.6;
    intent.attack = usePower ? 'power' : pickOne(cfg.moves);
    b.swings++;
    b.cd = rand(...cfg.cooldown);
    if (b.swings >= cfg.maxSwings) {
      // Step back out and let someone else try.
      b.role = 'wait';
      b.rest = rand(1.2, 2.6);
      b.angle = Math.atan2(e.pos.z - hero.pos.z, e.pos.x - hero.pos.x);
    }
    return intent;
  }

  // ---------------------------------------------------------------- hits
  // Called by Fighter.update when a swing reaches its hit moment. Your swings can
  // catch every enemy in their arc; enemy swings only ever target you.
  resolveHit(att, _def, move, type) {
    if (this.phase !== 'fight') return;
    const hero = this.hero;
    const isHero = att === hero;
    const targets = isHero ? this.standingEnemies : hero.isDown ? [] : [hero];
    const arc = isHero ? ARC[type] ?? 0.6 : 0.55;
    let landed = 0;
    for (const def of targets) {
      const dx = def.pos.x - att.pos.x, dz = def.pos.z - att.pos.z;
      const dist = Math.hypot(dx, dz) || 0.0001;
      const nx = dx / dist, nz = dz / dist;
      const facing = Math.sin(att.yaw) * nx + Math.cos(att.yaw) * nz;
      const reach = move.reach + ((def.scale || 1) - 1) * 0.8;
      if (dist > reach || facing < arc || def.state === 'getup') continue;
      landed++;
      this.hitOne(att, def, move, type, nx, nz);
      if (this.phase !== 'fight') break;
    }
    if (!landed) this.emit('whiff', { attacker: att, punch: type });
  }

  hitOne(att, def, move, type, nx, nz) {
    const hero = this.hero;
    if (def.slipInvulnerable) {
      def.addMeter(4, this);
      this.emit('slipped', { attacker: att, defender: def, punch: type });
      return;
    }
    const power = move.isPower ? move : null;
    const hits = move.hits || 1;
    const counter = def.state === 'attack' && def.attackPhase !== 'active';
    const staminaFactor = power ? 1 : 0.55 + 0.45 * (att.stamina / 100);
    let dmg = (move.damage / hits) * att.power * staminaFactor * (counter ? 1.5 : 1);
    if (att !== hero) dmg *= this.diff.dmg;
    if (power?.element === 'fire') dmg *= 1.15;

    if (def.blocking) {
      dmg *= Math.min(1, move.blockMult * (power?.element === 'shadow' ? 1.7 : 1));
      def.hp = Math.max(1, def.hp - dmg);
      def.stamina -= power ? 32 / hits : move.stamina * (def === hero ? 0.7 : 1.4);
      def.knock(nx, nz, move.push * 2.5);
      att.knock(-nx, -nz, move.push * 1.2);
      let guardBreak = false;
      if (def.stamina <= 0) {
        def.stamina = 0;
        def.stunTime = 0.7;
        def.setState('hitstun');
        guardBreak = true;
      }
      def.addMeter(3, this);
      if (!power) att.addMeter(1.5, this);
      if (def === hero) this.damageTaken += dmg;
      this.emit('block', { attacker: att, defender: def, punch: type, guardBreak, power });
      return;
    }

    const dealt = def.takeHit(dmg, move, nx, nz, counter, type);
    if (power) {
      if (power.element === 'ice') def.stunTime *= 1.6;
      if (power.element === 'lightning') def.stamina = Math.max(0, def.stamina - 28 / hits);
      if (power.element === 'wind') def.knock(nx, nz, move.push * 6 * 1.8);
    } else {
      att.addMeter(dealt * (att === hero ? 0.9 : 1.5) * (counter ? 1.3 : 1), this);
    }
    def.addMeter(dealt * 0.5, this);
    if (!att.connected) {
      att.connected = true;
      att.stats.landed++;
      if (power) att.stats.powerLanded++;
    }
    att.stats.damage += dealt;
    if (def === hero) this.damageTaken += dealt;
    this.emit('hit', { attacker: att, defender: def, punch: type, counter, damage: dealt, power, hitIndex: att.hitsDone - 1, hits });
    if (def.hp <= 0) this.defeat(def, att);
  }

  defeat(def, att) {
    def.hp = 0;
    def.setState('ko');
    def.buffer = null;
    def.koT = 0;
    if (def === this.hero) {
      this.downed = def;
      for (const e of this.standingEnemies) e.setState('victory');
      this.setPhase('defeat');
      this.emit('heroDown', { by: att });
      return;
    }
    this.kos++;
    att.stats.kos++;
    if (this.target === def) this.target = null;
    this.emit('enemyDown', { enemy: def, kind: def.kind, kos: this.kos });
    if (this.standingEnemies.length === 0) {
      // Wave cleared: catch your breath and get some health back.
      const h = this.hero;
      h.hp = Math.min(h.maxHp, h.hp + (h.maxHp - h.hp) * 0.35);
      h.stamina = 100;
      this.setPhase('clear');
      this.emit('waveClear', { wave: this.wave + 1, last: this.wave === WAVES.length - 1 });
    }
  }

  finish(won) {
    const h = this.hero;
    if (won) h.setState('victory');
    this.result = {
      won,
      wave: this.wave + 1,
      waves: WAVES.length,
      kos: this.kos,
      time: this.time,
      damageTaken: this.damageTaken,
      stats: h.stats,
    };
    this.setPhase('over');
    this.emit('over', { result: this.result });
  }

  // ---------------------------------------------------------------- bodies
  // Everyone standing pushes apart; nobody leaves the path or the current zone.
  constrain() {
    const all = this.fighters.filter((f) => !f.isDown);
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) this.separate(all[i], all[j]);
      for (const f of all) this.bounds(f);
    }
  }

  separate(a, b) {
    const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
    const d = Math.hypot(dx, dz) || 0.0001;
    const min = MIN_SEP * Math.max(a.scale || 1, b.scale || 1);
    if (d >= min) return;
    const nx = dx / d, nz = dz / d, over = (min - d) / 2;
    a.pos.x -= nx * over; a.pos.z -= nz * over;
    b.pos.x += nx * over; b.pos.z += nz * over;
    const vn = (b.vel.x - a.vel.x) * nx + (b.vel.z - a.vel.z) * nz;
    if (vn < 0) {
      a.vel.x += nx * vn * 0.5; a.vel.z += nz * vn * 0.5;
      b.vel.x -= nx * vn * 0.5; b.vel.z -= nz * vn * 0.5;
    }
  }

  // The z range you can be in right now.
  get zRange() {
    const k = Math.max(0, this.wave);
    const front = this.phase === 'march' ? zoneCenter(k + 1) - ZONE_FRONT : zoneCenter(k) - ZONE_FRONT;
    return [front, zoneCenter(k) + ZONE_BACK];
  }

  bounds(f) {
    const X = FIELD_HALF_X - 0.4;
    const [zMin, zMax] = this.zRange;
    if (f.pos.x > X) { f.pos.x = X; f.vel.x = Math.min(0, f.vel.x); }
    if (f.pos.x < -X) { f.pos.x = -X; f.vel.x = Math.max(0, f.vel.x); }
    if (f.pos.z > zMax) { f.pos.z = zMax; f.vel.z = Math.min(0, f.vel.z); }
    if (f.pos.z < zMin) { f.pos.z = zMin; f.vel.z = Math.max(0, f.vel.z); }
  }
}
