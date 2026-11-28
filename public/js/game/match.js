// Match rules: best-of-N rounds, clock, hit resolution. Empty a health bar to
// win the round by K.O.; when time runs out, more health left wins it.
import { MOVES } from './fighter.js';
import { WeaponSystem } from './weapons.js';

export const ARENA_HALF = 3.55;  // playable half-width inside the arena barrier
const MIN_SEP = 0.95;

// The simulation always advances in fixed steps, whatever the display's frame
// rate, so knockback, footwork and the AI play out the same at 30, 60 or 144 fps.
export const STEP = 1 / 240;
const MAX_STEPS = 24;            // never try to catch up more than 0.1 s at once
const WALL_BOUNCE = 0.35;        // fraction of speed the barrier gives back
const BODY_BOUNCE = 0.1;         // fighters bumping into each other barely bounce

const IDLE_INTENT = { moveX: 0, moveY: 0, block: false, attack: null, slip: 0 };

// Button presses (attack, slip) are one-off events. A frame can run zero,
// one or several sim steps, so presses are held until a step uses them, and
// each one is used exactly once.
class IntentLatch {
  constructor() { this.cur = { ...IDLE_INTENT }; this.attack = null; this.slip = 0; }
  sample(intent) {
    this.cur = intent;
    if (intent.attack) this.attack = intent.attack;
    if (intent.slip) this.slip = intent.slip;
  }
  take() {
    const out = { ...this.cur, attack: this.attack, slip: this.slip };
    this.attack = null; this.slip = 0;
    return out;
  }
  clear() { this.attack = null; this.slip = 0; }
}

export class Match {
  // rounds: "best of" this many (3 = first to win 2 rounds).
  // weapons: drop weapon pickups into the arena (game/weapons.js); match.weapons is null without them.
  constructor({ fighters, controllers, rounds = 3, roundTime = 60, demo = false, weapons = false }) {
    this.f = fighters;          // [player side, opponent side]
    this.c = controllers;
    this.rounds = rounds;
    this.winsNeeded = Math.ceil(rounds / 2);
    this.roundTime = roundTime;
    this.demo = demo;
    this.listeners = [];
    this.round = 0;
    this.wins = [0, 0];         // rounds won by each side
    this.roundLog = [];         // [{ winner: 0 | 1 | -1 (draw), how: 'KO' | 'Time' | 'Draw', perfect }]
    this.result = null;
    this.timeScale = 1;
    this.acc = 0;
    this.latch = [new IntentLatch(), new IntentLatch()];
    this.weapons = weapons ? new WeaponSystem(this) : null;
  }

  // Human controllers are read once per frame (that's when input changes);
  // computer controllers think every step, since they keep their own timers.
  intentFor(i, me, opp, dt) {
    const c = this.c[i];
    return c.isHuman ? this.latch[i].take() : c.getIntent(me, opp, dt, this);
  }

  on(fn) { this.listeners.push(fn); }
  emit(type, data = {}) {
    if (type === 'powerStart') this.slowT = 0.35; // a dramatic beat as the power move winds up
    const e = { ...data, type };
    for (const fn of this.listeners) fn(e, this);
  }

  start() {
    for (const f of this.f) f.resetForFight();
    this.startRound(1);
  }

  // Every round starts on full health and stamina; the power meter carries over.
  startRound(n) {
    this.round = n;
    this.clock = this.roundTime;
    this.downed = null;
    this.f[0].resetForRound(-1.7, 0);
    this.f[1].resetForRound(1.7, 0);
    this.setPhase('intro');
    // Final round: one more round decides it for either side.
    const final = this.winsNeeded > 1 && this.wins.every((w) => w === this.winsNeeded - 1);
    this.emit('roundIntro', { round: n, final });
  }

  setPhase(p) { this.phase = p; this.phaseT = 0; }

  other(f) { return f === this.f[0] ? this.f[1] : this.f[0]; }
  indexOf(f) { return f === this.f[0] ? 0 : 1; }

  // Called once per display frame with the real elapsed time. Returns the
  // (slow-motion scaled) game time that passed.
  update(rawDt) {
    // Slow motion during the knockout moment
    this.slowT = Math.max(0, (this.slowT || 0) - rawDt);
    this.timeScale = this.phase === 'ko' && this.phaseT < 1.6 ? 0.35 : this.slowT > 0 ? 0.45 : 1;
    const dt = rawDt * this.timeScale;

    const [a, b] = this.f;
    for (let i = 0; i < 2; i++) {
      if (this.c[i].isHuman) this.latch[i].sample(this.c[i].getIntent(this.f[i], this.f[1 - i], dt, this));
    }

    this.acc = Math.min(this.acc + dt, STEP * MAX_STEPS);
    while (this.acc >= STEP) {
      this.acc -= STEP;
      this.step(STEP, a, b);
    }
    return dt;
  }

  step(dt, a, b) {
    this.phaseT += dt;
    let ia = IDLE_INTENT, ib = IDLE_INTENT;
    // Presses made outside a fight (e.g. mashing during the intro) shouldn't
    // fire the moment control returns.
    if (this.phase !== 'fight') { this.latch[0].clear(); this.latch[1].clear(); }

    switch (this.phase) {
      case 'intro':
        if (this.phaseT >= 1.8) { this.setPhase('fight'); this.emit('fight', { round: this.round }); }
        break;
      case 'fight':
        ia = this.intentFor(0, a, b, dt);
        ib = this.intentFor(1, b, a, dt);
        this.clock -= dt;
        if (this.clock <= 10 && this.clock + dt > 10) this.emit('tenSeconds');
        if (this.clock <= 0) { this.clock = 0; this.timeUp(); }
        break;
      case 'ko':
        if (this.phaseT >= 2.4) this.roundOver(this.indexOf(this.other(this.downed)), 'KO');
        break;
      case 'roundEnd':
        if (this.phaseT >= 2.8) {
          if (this.decided) this.decision();
          else this.startRound(this.round + 1);
        }
        break;
      default:
        break;
    }

    a.update(dt, ia, b, this);
    b.update(dt, ib, a, this);
    this.constrain();
    if (this.weapons) this.weapons.step(dt);
  }

  // Keep the fighters apart and inside the arena barrier. Both are real contacts:
  // positions are corrected AND the velocity into the contact is removed (with
  // a little bounce), so nobody keeps "pushing" into a wall they're touching.
  constrain() {
    const [a, b] = this.f;
    // A few passes so a fighter pinned on the barrier still gets separated from
    // the opponent instead of being pushed back through them next step.
    for (let pass = 0; pass < 3; pass++) {
      this.separate(a, b);
      this.walls(a);
      this.walls(b);
    }
  }

  separate(a, b) {
    const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
    const d = Math.hypot(dx, dz) || 0.0001;
    const min = a.isDown || b.isDown ? 1.4 : MIN_SEP;
    if (d >= min) return;
    const nx = dx / d, nz = dz / d;
    // Inverse mass: a downed fighter is immovable; one pinned on the barrier
    // can't give way in its direction.
    let ia = a.isDown ? 0 : 1, ib = b.isDown ? 0 : 1;
    if (this.pinned(a, -nx, -nz)) ia = 0;
    if (this.pinned(b, nx, nz)) ib = 0;
    if (ia + ib === 0) { ia = a.isDown ? 0 : 1; ib = b.isDown ? 0 : 1; if (ia + ib === 0) return; }
    const sa = ia / (ia + ib), sb = ib / (ia + ib);
    const over = min - d;
    a.pos.x -= nx * over * sa; a.pos.z -= nz * over * sa;
    b.pos.x += nx * over * sb; b.pos.z += nz * over * sb;
    // Closing speed along the line between them -> exchange momentum.
    const vn = (b.vel.x - a.vel.x) * nx + (b.vel.z - a.vel.z) * nz;
    if (vn < 0) {
      const j = -(1 + BODY_BOUNCE) * vn;
      a.vel.x -= nx * j * sa; a.vel.z -= nz * j * sa;
      b.vel.x += nx * j * sb; b.vel.z += nz * j * sb;
    }
  }

  // Is f touching the barrier on the side that direction (nx, nz) points to?
  pinned(f, nx, nz) {
    const e = ARENA_HALF - 0.001;
    return (nx > 0.3 && f.pos.x >= e) || (nx < -0.3 && f.pos.x <= -e)
        || (nz > 0.3 && f.pos.z >= e) || (nz < -0.3 && f.pos.z <= -e);
  }

  walls(f) {
    for (const k of ['x', 'z']) {
      const p = f.pos[k];
      if (p > ARENA_HALF || p < -ARENA_HALF) {
        const s = Math.sign(p);
        f.pos[k] = s * ARENA_HALF;
        if (f.vel[k] * s > 0) f.vel[k] = -f.vel[k] * WALL_BOUNCE;
      }
    }
  }

  resolveHit(att, def, move, type) {
    if (this.phase !== 'fight') return;
    const dx = def.pos.x - att.pos.x, dz = def.pos.z - att.pos.z;
    const dist = Math.hypot(dx, dz) || 0.0001;
    const nx = dx / dist, nz = dz / dist;
    const facing = Math.sin(att.yaw) * nx + Math.cos(att.yaw) * nz;

    if (dist > move.reach || facing < 0.6 || def.isDown || def.state === 'getup') {
      this.emit('whiff', { attacker: att, punch: type });
      return;
    }
    if (def.slipInvulnerable) {
      def.addMeter(4, this);
      this.emit('slipped', { attacker: att, defender: def, punch: type });
      return;
    }

    const power = move.isPower ? move : null;
    const hits = move.hits || 1;
    const counter = def.state === 'attack' && def.attackPhase !== 'active';
    // Power moves keep full strength even when tired: the meter paid for them.
    const staminaFactor = power ? 1 : 0.55 + 0.45 * (att.stamina / 100);
    let dmg = (move.damage / hits) * att.power * staminaFactor * (counter ? 1.5 : 1);
    if (power?.element === 'fire') dmg *= 1.15;

    if (def.blocking) {
      dmg *= Math.min(1, move.blockMult * (power?.element === 'shadow' ? 1.7 : 1));
      def.hp = Math.max(1, def.hp - dmg);
      def.stamina -= power ? 32 / hits : move.stamina * 0.7;
      def.knock(nx, nz, move.push * 2.5);
      // Equal and opposite: striking a solid guard bounces you back a bit.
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
      this.emit('block', { attacker: att, defender: def, punch: type, guardBreak, power });
      return;
    }

    const dealt = def.takeHit(dmg, move, nx, nz, counter, type);
    if (power) {
      // Element twists
      if (power.element === 'ice') def.stunTime *= 1.6;
      if (power.element === 'lightning') def.stamina = Math.max(0, def.stamina - 28 / hits);
      if (power.element === 'wind') def.knock(nx, nz, move.push * 6 * 1.8);
    } else {
      att.addMeter(dealt * 1.5 * (counter ? 1.3 : 1), this);
    }
    def.addMeter(dealt * 0.7, this);
    // A multi-hit move counts as one punch landed (it was one punch thrown).
    if (!att.connected) {
      att.connected = true;
      att.stats.landed++;
      if (power) att.stats.powerLanded++;
    }
    att.stats.damage += dealt;
    this.emit('hit', { attacker: att, defender: def, punch: type, counter, damage: dealt, power, hitIndex: att.hitsDone - 1, hits });

    if (def.hp <= 0) this.knockout(def, att);
  }

  // Health hit zero: this round is over by K.O.
  knockout(def, att) {
    def.hp = 0;
    def.setState('ko');
    def.buffer = null;
    att.setState('victory');
    att.stats.kos++;
    this.downed = def;
    this.setPhase('ko');
    this.emit('ko', { winner: att, loser: def, round: this.round, perfect: att.hp >= att.maxHp });
  }

  // The clock ran out: whoever has more health left takes the round.
  timeUp() {
    const [a, b] = this.f;
    const ra = a.hp / a.maxHp, rb = b.hp / b.maxHp;
    const w = Math.abs(ra - rb) < 0.005 ? -1 : ra > rb ? 0 : 1;
    for (const f of this.f) if (f.state !== 'ko') f.setState('idle');
    if (w >= 0) this.f[w].setState('victory');
    this.emit('timeUp');
    this.roundOver(w, w < 0 ? 'Draw' : 'Time');
  }

  // w: index of the round's winner, or -1 for a drawn round (both get it).
  roundOver(w, how) {
    const winner = w >= 0 ? this.f[w] : null;
    const perfect = !!winner && winner.hp >= winner.maxHp;
    if (w >= 0) this.wins[w]++;
    else { this.wins[0]++; this.wins[1]++; }
    this.roundLog.push({ winner: w, how, perfect });
    // A K.O.'d fighter picks themselves up for the next round.
    if (this.downed && this.downed.state === 'ko' && !this.decided) this.downed.setState('getup');
    this.setPhase('roundEnd');
    this.emit('roundEnd', { round: this.round, winner, how, perfect, wins: [...this.wins], matchOver: this.decided });
  }

  get decided() { return this.wins[0] >= this.winsNeeded || this.wins[1] >= this.winsNeeded; }

  decision() {
    const [wa, wb] = this.wins;
    const last = this.roundLog[this.roundLog.length - 1];
    const base = { round: this.round, time: this.roundTime - this.clock, detail: `${Math.max(wa, wb)}-${Math.min(wa, wb)}` };
    if (wa === wb) {
      this.result = { ...base, winner: null, loser: null, method: 'Draw' };
      for (const f of this.f) if (f.state !== 'ko') f.setState('idle');
    } else {
      const winner = wa > wb ? this.f[0] : this.f[1];
      this.result = { ...base, winner, loser: this.other(winner), method: last.how === 'KO' ? 'KO' : 'Time' };
      winner.setState('victory');
    }
    this.setPhase('over');
    this.emit('over', { result: this.result });
  }
}

export { MOVES };
