// Match rules: best-of-N rounds, clock, hit resolution. Empty a health bar to
// knock a fighter out; knock out the whole other side to win the round. When time
// runs out, the side with more health left takes it.
//
// Fighters are on two teams. 1-on-1 is teams [0, 1]. "2 players vs CPUs" is
// [P1, CPU, P2, CPU, CPU] with teams [0, 1, 0, 1, 1]: f[0] and f[1] are always
// opponents (the HUD's two sides and the default camera use them).
import { MOVES } from './fighter.js';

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
  // teams: team (0 or 1) of each fighter; defaults to alternating.
  constructor({ fighters, controllers, teams = null, rounds = 3, roundTime = 60, demo = false }) {
    this.f = fighters;
    this.c = controllers;
    this.teams = teams || fighters.map((_, i) => i % 2);
    this.rounds = rounds;
    this.winsNeeded = Math.ceil(rounds / 2);
    this.roundTime = roundTime;
    this.demo = demo;
    this.listeners = [];
    this.round = 0;
    this.wins = [0, 0];         // rounds won by each team
    this.roundLog = [];         // [{ winner: 0 | 1 | -1 (draw), how: 'KO' | 'Time' | 'Draw', perfect }]
    this.result = null;
    this.timeScale = 1;
    this.acc = 0;
    this.latch = fighters.map(() => new IntentLatch());
    this.targets = fighters.map(() => null);
  }

  get teamFight() { return this.f.length > 2; }
  teamOf(f) { return this.teams[this.f.indexOf(f)]; }
  members(team) { return this.f.filter((_, i) => this.teams[i] === team); }
  enemies(f) { const t = this.teamOf(f); return this.f.filter((_, i) => this.teams[i] !== t); }
  // The first opponent (in 1-on-1, the opponent).
  other(f) { return this.enemies(f)[0]; }
  indexOf(f) { return this.f.indexOf(f); }
  // Who f is facing and fighting right now.
  targetOf(f) { return this.targets[this.f.indexOf(f)] || this.other(f); }
  teamUp(team) { return this.members(team).some((f) => !f.isDown); }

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
  // Team 0 starts on the left, team 1 on the right, teammates side by side.
  startRound(n) {
    this.round = n;
    this.clock = this.roundTime;
    this.downed = null;
    for (const team of [0, 1]) {
      const list = this.members(team);
      list.forEach((f, k) => {
        const z = list.length > 1 ? (k - (list.length - 1) / 2) * 1.5 : 0;
        f.resetForRound(team === 0 ? -1.7 : 1.7, z);
      });
    }
    this.targets = this.f.map(() => null);
    this.pickTargets();
    this.setPhase('intro');
    // Final round: one more round decides it for either side.
    const final = this.winsNeeded > 1 && this.wins.every((w) => w === this.winsNeeded - 1);
    this.emit('roundIntro', { round: n, final });
  }

  setPhase(p) { this.phase = p; this.phaseT = 0; }

  // Everyone faces the nearest opponent still standing. Keep the same one until
  // they go down or someone else is much closer, so nobody's facing flickers.
  pickTargets() {
    this.f.forEach((f, i) => {
      const foes = this.enemies(f);
      const up = foes.filter((e) => !e.isDown);
      const d = (e) => Math.hypot(e.pos.x - f.pos.x, e.pos.z - f.pos.z);
      let best = null;
      for (const e of up) if (!best || d(e) < d(best)) best = e;
      const cur = this.targets[i];
      if (cur && !cur.isDown && !(best && d(best) < d(cur) * 0.7)) return;
      this.targets[i] = best || cur || foes[0];
    });
  }

  // Called once per display frame with the real elapsed time. Returns the
  // (slow-motion scaled) game time that passed.
  update(rawDt) {
    // Slow motion during the knockout moment
    this.slowT = Math.max(0, (this.slowT || 0) - rawDt);
    this.timeScale = this.phase === 'ko' && this.phaseT < 1.6 ? 0.35 : this.slowT > 0 ? 0.45 : 1;
    const dt = rawDt * this.timeScale;

    this.f.forEach((f, i) => {
      if (this.c[i].isHuman) this.latch[i].sample(this.c[i].getIntent(f, this.targetOf(f), dt, this));
    });

    this.acc = Math.min(this.acc + dt, STEP * MAX_STEPS);
    while (this.acc >= STEP) {
      this.acc -= STEP;
      this.step(STEP);
    }
    return dt;
  }

  step(dt) {
    this.phaseT += dt;
    const fighting = this.phase === 'fight';
    // Presses made outside a fight (e.g. mashing during the intro) shouldn't
    // fire the moment control returns.
    if (!fighting) for (const l of this.latch) l.clear();

    switch (this.phase) {
      case 'intro':
        if (this.phaseT >= 1.8) { this.setPhase('fight'); this.emit('fight', { round: this.round }); }
        break;
      case 'fight':
        this.clock -= dt;
        if (this.clock <= 10 && this.clock + dt > 10) this.emit('tenSeconds');
        if (this.clock <= 0) { this.clock = 0; this.timeUp(); }
        break;
      case 'ko':
        if (this.phaseT >= 2.4) this.roundOver(this.koTeam, 'KO');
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

    this.pickTargets();
    // Intents first (so everyone reacts to the same moment), then movement.
    const intents = this.f.map((f, i) => (fighting && !f.isDown ? this.intentFor(i, f, this.targetOf(f), dt) : IDLE_INTENT));
    this.f.forEach((f, i) => f.update(dt, intents[i], this.targetOf(f), this));
    this.constrain();
  }

  // Keep the fighters apart and inside the arena barrier. Both are real contacts:
  // positions are corrected AND the velocity into the contact is removed (with
  // a little bounce), so nobody keeps "pushing" into a wall they're touching.
  constrain() {
    const n = this.f.length;
    // A few passes so a fighter pinned on the barrier still gets separated from
    // the others instead of being pushed back through them next step.
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) this.separate(this.f[i], this.f[j]);
      for (const f of this.f) this.walls(f);
    }
  }

  separate(a, b) {
    const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
    const d = Math.hypot(dx, dz) || 0.0001;
    if (a.isDown && b.isDown) return;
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

  // Can att's strike reach def right now? Returns the hit direction, or null.
  reachable(att, def, move) {
    if (def.isDown || def.state === 'getup') return null;
    const dx = def.pos.x - att.pos.x, dz = def.pos.z - att.pos.z;
    const dist = Math.hypot(dx, dz) || 0.0001;
    const nx = dx / dist, nz = dz / dist;
    const facing = Math.sin(att.yaw) * nx + Math.cos(att.yaw) * nz;
    return dist <= move.reach && facing >= 0.6 ? { nx, nz, dist } : null;
  }

  resolveHit(att, aimed, move, type) {
    if (this.phase !== 'fight') return;
    // The strike lands on whoever it was aimed at, or else the nearest opponent in its path.
    let def = aimed, hit = this.reachable(att, aimed, move);
    if (!hit) {
      for (const e of this.enemies(att)) {
        const h = this.reachable(att, e, move);
        if (h && (!hit || h.dist < hit.dist)) { hit = h; def = e; }
      }
    }
    if (!hit) {
      this.emit('whiff', { attacker: att, punch: type });
      return;
    }
    const { nx, nz } = hit;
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

  // Health hit zero: that fighter is out for the rest of the round. When a whole
  // side is out, the round is over by K.O.
  knockout(def, att) {
    def.hp = 0;
    def.setState('ko');
    def.buffer = null;
    att.stats.kos++;
    const team = this.teamOf(def);
    if (this.teamUp(team)) {
      this.emit('down', { fighter: def, by: att });
      return;
    }
    const winTeam = 1 - team;
    for (const f of this.members(winTeam)) if (!f.isDown) f.setState('victory');
    this.downed = def;
    this.koTeam = winTeam;
    this.setPhase('ko');
    this.emit('ko', { winner: att, loser: def, team: winTeam, round: this.round, perfect: this.members(winTeam).every((f) => f.hp >= f.maxHp) });
  }

  // How much fight a team has left: average health of its members (0 when down).
  teamHealth(team) {
    const list = this.members(team);
    return list.reduce((t, f) => t + (f.isDown ? 0 : Math.max(0, f.hp) / f.maxHp), 0) / list.length;
  }

  // The clock ran out: whichever side has more health left takes the round.
  timeUp() {
    const ha = this.teamHealth(0), hb = this.teamHealth(1);
    const w = Math.abs(ha - hb) < 0.005 ? -1 : ha > hb ? 0 : 1;
    for (const f of this.f) if (!f.isDown) f.setState('idle');
    if (w >= 0) for (const f of this.members(w)) if (!f.isDown) f.setState('victory');
    this.emit('timeUp');
    this.roundOver(w, w < 0 ? 'Draw' : 'Time');
  }

  // w: the team that won the round, or -1 for a drawn round (both get it).
  roundOver(w, how) {
    const perfect = w >= 0 && this.members(w).every((f) => f.hp >= f.maxHp);
    if (w >= 0) this.wins[w]++;
    else { this.wins[0]++; this.wins[1]++; }
    this.roundLog.push({ winner: w, how, perfect });
    // K.O.'d fighters pick themselves up for the next round.
    if (!this.decided) for (const f of this.f) if (f.state === 'ko') f.setState('getup');
    this.setPhase('roundEnd');
    this.emit('roundEnd', {
      round: this.round, team: w, winner: w >= 0 ? this.members(w)[0] : null,
      how, perfect, wins: [...this.wins], matchOver: this.decided,
    });
  }

  get decided() { return this.wins[0] >= this.winsNeeded || this.wins[1] >= this.winsNeeded; }

  decision() {
    const [wa, wb] = this.wins;
    const last = this.roundLog[this.roundLog.length - 1];
    const base = { round: this.round, time: this.roundTime - this.clock, detail: `${Math.max(wa, wb)}-${Math.min(wa, wb)}` };
    if (wa === wb) {
      this.result = { ...base, team: -1, winner: null, loser: null, method: 'Draw' };
      for (const f of this.f) if (!f.isDown) f.setState('idle');
    } else {
      const team = wa > wb ? 0 : 1;
      const winner = this.members(team)[0];
      this.result = { ...base, team, winner, loser: this.members(1 - team)[0], method: last.how === 'KO' ? 'KO' : 'Time' };
      for (const f of this.members(team)) if (!f.isDown) f.setState('victory');
    }
    this.setPhase('over');
    this.emit('over', { result: this.result });
  }
}

export { MOVES };
