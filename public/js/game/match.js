// Match rules: best-of-N rounds, clock, hit resolution. Empty a health bar to
// win the round by K.O.; when time runs out, more health left wins it.
//
// Fighters are on teams: 1v1 is teams [0, 1]; 2-on-1 handicap is [0, 1, 0]
// (player 1, the CPU boss, player 2). f[0] and f[1] are always opponents, so
// code that only knows about two fighters (camera, HUD) still makes sense.
//
// Arenas: 'barrier' (an energy wall keeps everyone in) or 'platform' (no wall:
// get knocked off the edge and you're out of the round: a RING OUT).
import { MOVES, lineOf, PARRY_WINDOW } from './fighter.js';
import { WeaponSystem } from './weapons.js';

export const ARENA_HALF = 3.55;    // playable half-width inside the arena barrier
export const PLATFORM_EDGE = 4.35; // platform arena: past this, you fall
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
  constructor({ fighters, controllers, teams = null, arena = 'barrier', rounds = 3, roundTime = 60, demo = false, weapons = false }) {
    this.f = fighters;
    this.c = controllers;
    this.teams = teams || fighters.map((_, i) => i % 2);
    this.arena = arena;
    this.rounds = rounds;
    this.winsNeeded = Math.ceil(rounds / 2);
    this.roundTime = roundTime;
    this.demo = demo;
    this.listeners = [];
    this.round = 0;
    this.wins = [0, 0];         // rounds won by each team
    this.roundLog = [];         // [{ winner: 0 | 1 | -1 (draw), how: 'KO' | 'Ring Out' | 'Time' | 'Draw', perfect }]
    this.result = null;
    this.timeScale = 1;
    this.acc = 0;
    this.latch = fighters.map(() => new IntentLatch());
    this.targets = fighters.map(() => null);
    this.retargetT = fighters.map(() => 0);
    this.weapons = weapons ? new WeaponSystem(this) : null;
  }

  get handicap() { return this.f.length > 2; }
  // How far from the center a fighter can go.
  get half() { return this.arena === 'platform' ? PLATFORM_EDGE : ARENA_HALF; }

  teamOf(f) { return this.teams[this.f.indexOf(f)]; }
  members(team) { return this.f.filter((_, i) => this.teams[i] === team); }
  enemies(f) { const t = this.teamOf(f); return this.f.filter((_, i) => this.teams[i] !== t); }
  // The first opponent (in 1v1, the opponent).
  other(f) { return this.enemies(f)[0]; }
  indexOf(f) { return this.f.indexOf(f); }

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
    this.roundWinner = -1;
    // Team 0 starts on the left, team 1 on the right; teammates side by side.
    for (const team of [0, 1]) {
      const list = this.members(team);
      list.forEach((f, k) => {
        const z = list.length > 1 ? (k - (list.length - 1) / 2) * 2.2 : 0;
        f.resetForRound(team === 0 ? -1.7 : 1.7, z);
      });
    }
    this.targets = this.f.map(() => null);
    this.setPhase('intro');
    // Final round: one more round decides it for either side.
    const final = this.winsNeeded > 1 && this.wins.every((w) => w === this.winsNeeded - 1);
    this.emit('roundIntro', { round: n, final });
  }

  setPhase(p) { this.phase = p; this.phaseT = 0; }

  // Who fighter i is facing and punching at. With one opponent it's simply
  // them. Against two, stick with the current target for a while, but turn to
  // face whoever is winding up a punch nearby (that's how a boss gets ganged up on).
  target(i, dt) {
    const me = this.f[i];
    const foes = this.enemies(me).filter((o) => o.standing);
    if (!foes.length) return this.enemies(me).find((o) => !o.isOut) || null;
    if (foes.length === 1) return (this.targets[i] = foes[0]);
    const dist = (o) => Math.hypot(o.pos.x - me.pos.x, o.pos.z - me.pos.z);
    let cur = this.targets[i];
    this.retargetT[i] -= dt;
    if (!cur || !foes.includes(cur)) { cur = null; this.retargetT[i] = 0; }
    const threat = foes.find((o) => o !== cur && o.state === 'attack' && o.attackPhase === 'windup' && dist(o) < 2.2);
    if (threat && this.retargetT[i] <= 0) { cur = threat; this.retargetT[i] = 0.6; }
    if (!cur || this.retargetT[i] <= -3) {
      cur = foes.reduce((a, b) => (dist(a) <= dist(b) ? a : b));
      this.retargetT[i] = 0;
    }
    return (this.targets[i] = cur);
  }

  // Called once per display frame with the real elapsed time. Returns the
  // (slow-motion scaled) game time that passed.
  update(rawDt) {
    this.f.forEach((f, i) => {
      if (this.c[i].isHuman) this.latch[i].sample(this.c[i].getIntent(f, this.targets[i] || this.other(f), rawDt * this.timeScale, this));
    });

    // Every step advances the game by STEP. Slow motion makes each step cost
    // more real time, and it's decided step by step too, so it lasts exactly
    // as long at any frame rate.
    const before = this.simTime || 0;
    this.acc = Math.min(this.acc + rawDt, STEP * MAX_STEPS / 0.35);
    for (;;) {
      this.timeScale = this.phase === 'ko' && this.phaseT < 1.6 ? 0.35 : this.slowT > 0 ? 0.45 : 1;
      const real = STEP / this.timeScale;
      if (this.acc < real) break;
      this.acc -= real;
      this.slowT = Math.max(0, (this.slowT || 0) - real); // slow-mo beats are timed in real seconds
      this.step(STEP);
      this.simTime = (this.simTime || 0) + STEP;
      this.steps = (this.steps || 0) + 1;
    }
    return this.simTime - before;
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
        break;
      case 'ko':
        if (this.phaseT >= 2.4) this.roundOver(this.roundWinner, this.koHow);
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

    const targets = this.f.map((f, i) => this.target(i, dt));
    const intents = this.f.map((f, i) => (fighting && f.standing ? this.intentFor(i, f, targets[i], dt) : IDLE_INTENT));
    this.f.forEach((f, i) => {
      const wasOut = f.state === 'out';
      f.update(dt, intents[i], targets[i], this);
      if (!wasOut && f.state === 'out') this.eliminated(f);
    });
    this.constrain();
    if (this.weapons) this.weapons.step(dt);

    if (this.phase === 'fight' && this.clock <= 0) { this.clock = 0; this.timeUp(); }
  }

  // Keep the fighters apart and inside the arena. Both are real contacts:
  // positions are corrected AND the velocity into the contact is removed (with
  // a little bounce), so nobody keeps "pushing" into a wall they're touching.
  constrain() {
    const solid = this.f.filter((f) => !f.isOut);
    // A few passes so a fighter pinned on the barrier still gets separated from
    // the opponent instead of being pushed back through them next step.
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < solid.length; i++) {
        for (let j = i + 1; j < solid.length; j++) this.separate(solid[i], solid[j]);
      }
      for (const f of solid) this.edges(f);
    }
  }

  separate(a, b) {
    const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
    const d = Math.hypot(dx, dz) || 0.0001;
    const min = a.isDown || b.isDown ? 1.4 : MIN_SEP * (a.scale + b.scale) / 2;
    if (d >= min) return;
    const nx = dx / d, nz = dz / d;
    // Inverse mass: a downed fighter is immovable; one pinned on the barrier
    // can't give way in its direction. Bigger fighters are heavier.
    let ia = a.isDown ? 0 : 1 / a.mass, ib = b.isDown ? 0 : 1 / b.mass;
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

  // Is f held at the arena edge on the side that direction (nx, nz) points to?
  pinned(f, nx, nz) {
    if (this.arena === 'platform' && this.canFall(f)) return false; // nothing holds you up there
    const e = this.half - 0.001;
    return (nx > 0.3 && f.pos.x >= e) || (nx < -0.3 && f.pos.x <= -e)
        || (nz > 0.3 && f.pos.z >= e) || (nz < -0.3 && f.pos.z <= -e);
  }

  // On a platform you can't just walk off; you have to be knocked off
  // (staggered by a hit, or still sliding from being shoved, even on a block).
  canFall(f) { return f.state === 'hitstun' || f.pushT > 0; }

  edges(f) {
    if (f.isOut) return; // already went over (this runs several passes per step)
    const half = this.half;
    for (const k of ['x', 'z']) {
      const p = f.pos[k];
      if (p > half || p < -half) {
        if (this.arena === 'platform' && this.canFall(f) && !f.isDown) {
          f.startFall();
          // Last one standing on their team: the round ends as they go over
          // (so the slow-motion moment shows the fall).
          const final = this.phase === 'fight' && !this.teamStanding(this.teamOf(f));
          if (final) {
            const by = f.lastAttacker;
            const winner = by && this.teamOf(by) !== this.teamOf(f) ? by : this.other(f);
            if (winner.standing) winner.setState('victory');
            this.endByKO(f, winner, 'Ring Out');
          }
          this.emit('ringOut', { fighter: f, by: f.lastAttacker, final });
          return;
        }
        const s = Math.sign(p);
        f.pos[k] = s * half;
        if (f.vel[k] * s > 0) f.vel[k] = this.arena === 'platform' ? 0 : -f.vel[k] * WALL_BOUNCE;
      }
    }
  }

  // How hard a hit shoves: a heavier attacker hits with more weight behind it,
  // and a heavier defender is harder to move (see Fighter.mass).
  // On a platform, knockback also grows the more hurt you are.
  knockScale(att, def) {
    const hurt = this.arena === 'platform' ? 1.35 + 1.25 * (1 - Math.max(0, def.hp) / def.maxHp) : 1;
    return Math.sqrt(att.mass) / def.mass * hurt;
  }

  resolveHit(att, def, move, type) {
    if (this.phase !== 'fight' || !def || def.ghost) return;
    const dx = def.pos.x - att.pos.x, dz = def.pos.z - att.pos.z;
    const dist = Math.hypot(dx, dz) || 0.0001;
    const nx = dx / dist, nz = dz / dist;
    const facing = Math.sin(att.yaw) * nx + Math.cos(att.yaw) * nz;
    // Bigger bodies are easier to reach.
    const reach = move.reach + (def.scale - 1) * 0.6;

    if (dist > reach || facing < 0.6 || !def.standing || def.state === 'getup') {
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
    const line = lineOf(move);
    const counter = def.state === 'attack' && def.attackPhase !== 'active';
    // Power moves keep full strength even when tired: the meter paid for them.
    const staminaFactor = power ? 1 : 0.55 + 0.45 * (att.stamina / 100);
    let dmg = (move.damage / hits) * att.power * staminaFactor * (counter ? 1.5 : 1);
    if (power?.element === 'fire') dmg *= 1.15;
    const push = this.knockScale(att, def);
    def.lastAttacker = att;

    const rightGuard = def.blocking && def.guard === line;
    // Parry: the right guard, raised just in time, turns a punch away and
    // leaves the attacker wide open. (Power moves are too heavy to parry.)
    if (rightGuard && !power && def.guardT <= PARRY_WINDOW) {
      att.stunTime = 0.55;
      att.setState('hitstun');
      att.lastHit = { type: 'parried', counter: false, power: false };
      att.knock(-nx, -nz, 2.2 * this.knockScale(def, att));
      def.addMeter(8, this);
      def.stamina = Math.min(100, def.stamina + 6);
      this.emit('parry', { attacker: att, defender: def, punch: type, line });
      return;
    }

    if (rightGuard) {
      dmg *= Math.min(1, move.blockMult * (power?.element === 'shadow' ? 1.7 : 1));
      def.hp = Math.max(1, def.hp - dmg);
      def.stamina -= power ? 32 / hits : move.stamina * 0.7;
      def.knock(nx, nz, move.push * 2.5 * push);
      // Equal and opposite: striking a solid guard bounces you back a bit.
      att.knock(-nx, -nz, move.push * 1.2 * Math.sqrt(def.mass) / att.mass);
      let guardBreak = false;
      if (def.stamina <= 0) {
        def.stamina = 0;
        def.stunTime = 0.7;
        def.setState('hitstun');
        guardBreak = true;
      }
      def.addMeter(3, this);
      if (!power) att.addMeter(1.5, this);
      this.emit('block', { attacker: att, defender: def, punch: type, guardBreak, power, line });
      return;
    }

    // Guarding the wrong line: the punch slips right past it.
    const wrongGuard = def.blocking;
    const dealt = def.takeHit(dmg, move, nx, nz, counter, type);
    if (push !== 1) def.knock(nx, nz, move.push * 6 * push);
    if (power) {
      // Element twists
      if (power.element === 'ice') def.stunTime *= 1.6;
      if (power.element === 'lightning') def.stamina = Math.max(0, def.stamina - 28 / hits);
      if (power.element === 'wind') def.knock(nx, nz, move.push * 6 * 1.8 * push);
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
    this.emit('hit', { attacker: att, defender: def, punch: type, counter, damage: dealt, power, hitIndex: att.hitsDone - 1, hits, wrongGuard, line });

    if (def.hp <= 0) this.knockout(def, att);
  }

  // Is anyone on this team still on their feet?
  teamStanding(team) { return this.members(team).some((f) => f.standing); }

  // Health hit zero. In 2-on-1, a player who goes down stays down for the
  // rest of the round while their partner fights on.
  knockout(def, att) {
    def.hp = 0;
    def.setState('ko');
    def.buffer = null;
    att.stats.kos++;
    const team = this.teamOf(def);
    if (this.teamStanding(team)) {
      this.emit('ko', { winner: att, loser: def, round: this.round, partial: true });
      return;
    }
    att.setState('victory');
    this.endByKO(def, att, 'KO');
    this.emit('ko', { winner: att, loser: def, round: this.round, perfect: att.hp >= att.maxHp });
  }

  // Fell all the way off the platform: whoever knocked them off gets the credit.
  eliminated(f) {
    const by = f.lastAttacker;
    if (by && this.teamOf(by) !== this.teamOf(f)) by.stats.kos++;
  }

  endByKO(loser, winner, how) {
    this.downed = loser;
    this.roundWinner = this.teamOf(winner);
    this.koHow = how;
    this.setPhase('ko');
  }

  // The clock ran out: whichever team has more health left takes the round.
  timeUp() {
    const share = (team) => {
      const list = this.members(team);
      return list.reduce((s, f) => s + (f.isOut ? 0 : Math.max(0, f.hp)), 0) / list.reduce((s, f) => s + f.maxHp, 0);
    };
    const ra = share(0), rb = share(1);
    const w = Math.abs(ra - rb) < 0.005 ? -1 : ra > rb ? 0 : 1;
    for (const f of this.f) if (f.standing) f.setState('idle');
    if (w >= 0) for (const f of this.members(w)) if (f.standing) f.setState('victory');
    this.emit('timeUp');
    this.roundOver(w, w < 0 ? 'Draw' : 'Time');
  }

  // Team that won the round (0 or 1), or -1 for a drawn round (both get it).
  roundOver(w, how) {
    const winners = w >= 0 ? this.members(w) : [];
    const winner = winners.find((f) => f.standing) || winners[0] || null;
    const perfect = !!winner && winners.every((f) => f.hp >= f.maxHp);
    if (w >= 0) this.wins[w]++;
    else { this.wins[0]++; this.wins[1]++; }
    this.roundLog.push({ winner: w, how, perfect });
    // K.O.'d fighters pick themselves up for the next round.
    if (!this.decided) for (const f of this.f) if (f.state === 'ko') f.setState('getup');
    this.setPhase('roundEnd');
    this.emit('roundEnd', { round: this.round, winner, team: w, how, perfect, wins: [...this.wins], matchOver: this.decided });
  }

  get decided() { return this.wins[0] >= this.winsNeeded || this.wins[1] >= this.winsNeeded; }

  decision() {
    const [wa, wb] = this.wins;
    const last = this.roundLog[this.roundLog.length - 1];
    const base = { round: this.round, time: this.roundTime - this.clock, detail: `${Math.max(wa, wb)}-${Math.min(wa, wb)}` };
    if (wa === wb) {
      this.result = { ...base, winner: null, loser: null, team: -1, method: 'Draw' };
      for (const f of this.f) if (f.standing) f.setState('idle');
    } else {
      const team = wa > wb ? 0 : 1;
      const winner = this.members(team)[0];
      this.result = { ...base, winner, loser: this.members(1 - team)[0], team, method: last.how === 'Time' ? 'Time' : last.how };
      for (const f of this.members(team)) if (f.standing) f.setState('victory');
    }
    this.setPhase('over');
    this.emit('over', { result: this.result });
  }
}

export { MOVES };
