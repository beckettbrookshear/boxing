// Fighter simulation. Pure game logic: no rendering code lives here, so the
// graphics layer can be swapped (blocky -> high detail) without touching gameplay.
import { buildPowerMove, cleanPower, METER_MAX } from './powers.js';
import { armed } from './weapons.js';

export const MOVES = {
  //        windup  active  recovery  dmg  stamina reach  stun   push  blockMult            line
  jab:   { windup: 0.07, active: 0.08, recovery: 0.16, damage: 4,  stamina: 5,  reach: 1.65, stun: 0.18, push: 0.15, blockMult: 0.12, hand: 'L', line: 'high' },
  cross: { windup: 0.13, active: 0.08, recovery: 0.24, damage: 8,  stamina: 10, reach: 1.75, stun: 0.28, push: 0.30, blockMult: 0.18, hand: 'R', line: 'high' },
  hook:  { windup: 0.17, active: 0.09, recovery: 0.30, damage: 11, stamina: 14, reach: 1.40, stun: 0.36, push: 0.35, blockMult: 0.28, hand: 'L', line: 'side' },
  upper: { windup: 0.21, active: 0.09, recovery: 0.34, damage: 14, stamina: 17, reach: 1.25, stun: 0.45, push: 0.45, blockMult: 0.45, hand: 'R', line: 'low' },
};

// Directional guarding (like a sword duel): every attack comes in on a line,
// and a block only stops it if the guard is raised on that same line.
//   high: straight shots to the face (default guard)   side: hooks   low: uppercuts
// Holding block, the stick picks the guard: down = low, left/right = side.
export const LINES = ['high', 'side', 'low'];
const POWER_LINE = { haymaker: 'high', rocket: 'low', rush: 'high', tornado: 'side', comet: 'high' };
export const lineOf = (move) => move.line || POWER_LINE[move.style] || 'high';
export const PARRY_WINDOW = 0.2; // guard raised this recently on the right line = parry

const FALL_GRAVITY = 16;  // a ring-out fall (a bit heavier than real gravity, so it reads)
const OUT_DEPTH = -4;      // fallen this far = out of the round

export const SLIP_TIME = 0.32;
export const SLIP_INVULN = 0.24;
export const GETUP_TIME = 1.8; // after a K.O., long enough to roll to one knee and stand (render/knockdown.js)

export class Fighter {
  constructor({ name, nickname = '', colors, power = 1, speed = 1, chin = 1, powerMove, maxHp = 140, scale = 1, poise = 1, weight = 1 }) {
    this.name = name;
    this.nickname = nickname;
    this.colors = colors;
    this.power = power;   // damage multiplier
    this.speedMult = speed;
    this.chin = chin;     // damage taken divisor
    this.maxHp = maxHp;
    this.scale = scale;   // body size (the 2-on-1 boss is bigger)
    this.mass = scale ** 3 * weight; // grows with volume (and a heavy build): harder to shove, shoves harder
    this.poise = poise;   // stagger time multiplier when hit (the boss shrugs hits off faster)
    this.setPowerMove(powerMove);
    this.resetForFight();
  }

  // def: { name, style, element, power, speed, reach } (see powers.js)
  setPowerMove(def) {
    this.powerDef = cleanPower(def);
    this.powerMove = buildPowerMove(this.powerDef);
  }

  get powerReady() { return this.meter >= METER_MAX; }

  addMeter(amount, match) {
    if (this.meter >= METER_MAX) return;
    this.meter = Math.min(METER_MAX, this.meter + amount);
    if (this.meter >= METER_MAX && match) match.emit('powerReady', { fighter: this });
  }

  resetForFight() {
    this.hp = this.maxHp;
    this.stamina = 100;
    this.meter = 0;
    this.attackId = 0;
    this.stats = { thrown: 0, landed: 0, damage: 0, kos: 0, powerLanded: 0 };
    this.resetPosition(0, 0);
  }

  // Fresh health and stamina for a new round. The power meter carries over.
  resetForRound(x, z) {
    this.hp = this.maxHp;
    this.stamina = 100;
    this.resetPosition(x, z);
  }

  resetPosition(x, z) {
    this.pos = { x, z };
    this.vel = { x: 0, z: 0 };
    this.yaw = x < 0 ? Math.PI / 2 : -Math.PI / 2;
    this.speed = 0;
    this.state = 'idle';
    this.stateT = 0;
    this.move = null;
    this.moveType = null;
    this.hitsDone = 0;
    this.buffer = null;
    this.blocking = false;
    this.guard = 'high';
    this.guardT = 9;      // time the current guard has been up
    this.pushT = 0;       // > 0 just after being knocked back: can be pushed off a platform
    this.fallY = 0;       // height below the platform while falling off it
    this.fallVy = 0;
    this.lastAttacker = null;
    this.slipDir = 0;
    this.slipCD = 0;
    this.stunTime = 0;
    this.hitFlash = 0;
    this.lastHit = null;
    this.time = 0;
  }

  setState(s) { this.state = s; this.stateT = 0; }

  get canAct() { return this.state === 'idle'; }
  get isDown() { return this.state === 'down' || this.state === 'ko'; }
  // Fell off the platform (still falling, or gone for the rest of the round).
  get isOut() { return this.state === 'fall' || this.state === 'out'; }
  // Still in the fight this round.
  get standing() { return !this.isDown && !this.isOut; }

  // Pushed over the edge of a platform arena.
  startFall() {
    this.setState('fall');
    this.blocking = false;
    this.buffer = null;
    this.move = null;
    this.fallVy = 1.2; // a little hop as they topple over
  }

  get attackPhase() {
    if (this.state !== 'attack') return null;
    const m = this.move, t = this.stateT;
    if (t < m.windup) return 'windup';
    if (t < m.windup + m.active) return 'active';
    return 'recovery';
  }

  get slipInvulnerable() { return this.state === 'slip' && this.stateT < SLIP_INVULN; }

  startAttack(type, match) {
    if (type === 'power') {
      if (!this.powerReady) return false;
      this.meter = 0;
    }
    let m = type === 'power' ? this.powerMove : MOVES[type];
    // Holding a weapon (game/weapons.js): punches become weapon swings.
    if (this.weapon && type !== 'power') m = armed(m, this.weapon.type);
    this.move = m;
    this.moveType = type;
    this.hitsDone = 0;
    this.connected = false;
    this.stamina = Math.max(0, this.stamina - m.stamina);
    this.attackId++;
    this.stats.thrown++;
    this.setState('attack');
    if (type === 'power' && match) match.emit('powerStart', { attacker: this, move: m });
    return true;
  }

  // When hit number i (0-based) of the current move connects.
  hitTime(i) {
    const m = this.move, n = m.hits || 1;
    return m.windup + m.active * (n === 1 ? (m.hitAt || 0) : i / n);
  }

  // Returns the damage actually applied.
  takeHit(damage, move, fromX, fromZ, counter, type) {
    const dealt = damage / this.chin;
    this.hp -= dealt;
    this.stunTime = move.stun * (counter ? 1.35 : 1) * this.poise;
    this.setState('hitstun');
    this.knock(fromX, fromZ, move.push * 6);
    this.hitFlash = 1;
    this.lastHit = { type, counter, power: !!move.isPower };
    return dealt;
  }

  // Knockback along direction (nx, nz): the speed along that line becomes
  // `speed` (or stays, if already moving away faster), while sideways momentum
  // is kept, so a fighter hit mid-strafe carries on drifting sideways.
  knock(nx, nz, speed) {
    this.pushT = 0.45;
    const along = this.vel.x * nx + this.vel.z * nz;
    const add = Math.max(0, speed - along);
    this.vel.x += nx * add;
    this.vel.z += nz * add;
  }

  // intent: { moveX, moveY, block, guard?, attack, slip }
  // opp: the fighter we're facing and punching at (null if nobody is left).
  update(dt, intent, opp, match) {
    if (!opp) opp = { pos: { x: this.pos.x + Math.sin(this.yaw), z: this.pos.z + Math.cos(this.yaw) }, ghost: true };
    this.time += dt;
    this.stateT += dt;
    this.hitFlash = Math.max(0, this.hitFlash - dt * 5);
    this.slipCD = Math.max(0, this.slipCD - dt);
    this.pushT = Math.max(0, this.pushT - dt);
    if (this.buffer) { this.buffer.t -= dt; if (this.buffer.t <= 0) this.buffer = null; }
    if (intent.attack) this.buffer = { type: intent.attack, t: 0.22 };

    const dx = opp.pos.x - this.pos.x, dz = opp.pos.z - this.pos.z;
    const dist = Math.hypot(dx, dz) || 0.0001;
    const fx = dx / dist, fz = dz / dist;  // forward (toward opponent)
    const rx = -fz, rz = fx;               // right

    let tvx = 0, tvz = 0;
    const wasBlocking = this.blocking, oldGuard = this.guard;
    this.blocking = false;

    switch (this.state) {
      case 'idle': {
        if (this.buffer && !intent.block) {
          const started = this.startAttack(this.buffer.type, match);
          this.buffer = null;
          if (started) break;
        }
        if (intent.slip && this.slipCD <= 0 && this.stamina >= 6) {
          this.slipDir = intent.slip;
          this.stamina -= 6;
          this.setState('slip');
          break;
        }
        this.blocking = !!intent.block;
        if (this.blocking) {
          // Plant your feet and pick a guard line with the stick.
          this.guard = intent.guard || (intent.moveY < -0.5 ? 'low' : Math.abs(intent.moveX) > 0.5 ? 'side' : 'high');
          this.guardT = wasBlocking && this.guard === oldGuard ? this.guardT + dt : 0;
          this.stamina += 7 * dt;
          break;
        }
        const spd = 2.3 * this.speedMult * (0.75 + 0.25 * this.stamina / 100);
        tvx = (fx * intent.moveY + rx * intent.moveX) * spd;
        tvz = (fz * intent.moveY + rz * intent.moveX) * spd;
        this.stamina += 13 * dt;
        break;
      }
      case 'attack': {
        const m = this.move, t = this.stateT;
        while (this.hitsDone < (m.hits || 1) && t >= this.hitTime(this.hitsDone)) {
          this.hitsDone++;
          match.resolveHit(this, opp, m, this.moveType);
          if (this.state !== 'attack') break; // e.g. the round ended on this hit
        }
        if (this.state !== 'attack') break;
        // Step in while striking; power moves can lunge much farther. Don't run
        // through an opponent who is right on top of us.
        if (t < m.windup + m.active && (!m.isPower || t >= m.windup * 0.6)) {
          const k = m.isPower ? m.dash * (dist < 1.1 ? 0.2 : 1) : 1.1;
          tvx = fx * k; tvz = fz * k;
        }
        this.stamina += 2 * dt;
        if (t >= m.windup + m.active + m.recovery) this.setState('idle');
        break;
      }
      case 'slip': {
        const k = 3.6 * (1 - this.stateT / SLIP_TIME);
        tvx = rx * this.slipDir * k;
        tvz = rz * this.slipDir * k;
        if (this.stateT >= SLIP_TIME) { this.setState('idle'); this.slipCD = 0.35; }
        break;
      }
      case 'hitstun':
        this.stamina += 5 * dt;
        if (this.stateT >= this.stunTime) this.setState('idle');
        break;
      case 'getup':
        if (this.stateT >= GETUP_TIME) this.setState('idle');
        break;
      case 'fall':
        // Off the edge: keep the sideways momentum, gravity pulls down.
        this.fallVy -= FALL_GRAVITY * dt;
        this.fallY += this.fallVy * dt;
        this.pos.x += this.vel.x * dt;
        this.pos.z += this.vel.z * dt;
        if (this.fallY <= OUT_DEPTH) { this.setState('out'); this.vel.x = this.vel.z = 0; }
        return;
      case 'out':
        return;
      default: // down, ko, victory, rest
        break;
    }
    if (!this.blocking) this.guardT = 9;

    if (this.state === 'hitstun' || this.isDown) {
      const d = Math.exp(-6 * dt);
      this.vel.x *= d; this.vel.z *= d;
    } else {
      const k = 1 - Math.exp(-14 * dt);
      this.vel.x += (tvx - this.vel.x) * k;
      this.vel.z += (tvz - this.vel.z) * k;
    }
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.speed = Math.hypot(this.vel.x, this.vel.z);

    if (!this.isDown) {
      const target = Math.atan2(dx, dz);
      let diff = target - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * (1 - Math.exp(-12 * dt));
    }
    this.stamina = Math.max(0, Math.min(100, this.stamina));
  }
}
