// Fighter simulation. Pure game logic: no rendering code lives here, so the
// graphics layer can be swapped (blocky -> high detail) without touching gameplay.

export const MOVES = {
  //        windup  active  recovery  dmg  stamina reach  stun   push  blockMult
  jab:   { windup: 0.07, active: 0.08, recovery: 0.16, damage: 4,  stamina: 5,  reach: 1.65, stun: 0.18, push: 0.15, blockMult: 0.12, hand: 'L' },
  cross: { windup: 0.13, active: 0.08, recovery: 0.24, damage: 8,  stamina: 10, reach: 1.75, stun: 0.28, push: 0.30, blockMult: 0.18, hand: 'R' },
  hook:  { windup: 0.17, active: 0.09, recovery: 0.30, damage: 11, stamina: 14, reach: 1.40, stun: 0.36, push: 0.35, blockMult: 0.28, hand: 'L' },
  upper: { windup: 0.21, active: 0.09, recovery: 0.34, damage: 14, stamina: 17, reach: 1.25, stun: 0.45, push: 0.45, blockMult: 0.45, hand: 'R' },
};

export const SLIP_TIME = 0.32;
export const SLIP_INVULN = 0.24;
export const GETUP_TIME = 1.1;

export class Fighter {
  constructor({ name, nickname = '', colors, power = 1, speed = 1, chin = 1 }) {
    this.name = name;
    this.nickname = nickname;
    this.colors = colors;
    this.power = power;   // damage multiplier
    this.speedMult = speed;
    this.chin = chin;     // damage taken divisor
    this.maxHp = 140;
    this.resetForFight();
  }

  resetForFight() {
    this.hp = this.maxHp;
    this.stamina = 100;
    this.totalKnockdowns = 0;
    this.roundKnockdowns = 0;
    this.attackId = 0;
    this.stats = { thrown: 0, landed: 0, damage: 0, knockdowns: 0 };
    this.resetPosition(0, 0);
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
    this.attackResolved = false;
    this.buffer = null;
    this.blocking = false;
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

  get attackPhase() {
    if (this.state !== 'attack') return null;
    const m = this.move, t = this.stateT;
    if (t < m.windup) return 'windup';
    if (t < m.windup + m.active) return 'active';
    return 'recovery';
  }

  get slipInvulnerable() { return this.state === 'slip' && this.stateT < SLIP_INVULN; }

  startAttack(type) {
    const m = MOVES[type];
    this.move = m;
    this.moveType = type;
    this.attackResolved = false;
    this.stamina = Math.max(0, this.stamina - m.stamina);
    this.attackId++;
    this.stats.thrown++;
    this.setState('attack');
  }

  // Returns the damage actually applied.
  takeHit(damage, type, fromX, fromZ, counter) {
    const move = MOVES[type];
    const dealt = damage / this.chin;
    this.hp -= dealt;
    this.stunTime = move.stun * (counter ? 1.35 : 1);
    this.setState('hitstun');
    const k = move.push * 6;
    this.vel.x = fromX * k;
    this.vel.z = fromZ * k;
    this.hitFlash = 1;
    this.lastHit = { type, counter };
    return dealt;
  }

  // intent: { moveX, moveY, block, attack, slip }
  update(dt, intent, opp, match) {
    this.time += dt;
    this.stateT += dt;
    this.hitFlash = Math.max(0, this.hitFlash - dt * 5);
    this.slipCD = Math.max(0, this.slipCD - dt);
    if (this.buffer) { this.buffer.t -= dt; if (this.buffer.t <= 0) this.buffer = null; }
    if (intent.attack) this.buffer = { type: intent.attack, t: 0.22 };

    const dx = opp.pos.x - this.pos.x, dz = opp.pos.z - this.pos.z;
    const dist = Math.hypot(dx, dz) || 0.0001;
    const fx = dx / dist, fz = dz / dist;  // forward (toward opponent)
    const rx = -fz, rz = fx;               // right

    let tvx = 0, tvz = 0;
    this.blocking = false;

    switch (this.state) {
      case 'idle': {
        if (this.buffer && !intent.block) {
          this.startAttack(this.buffer.type);
          this.buffer = null;
          break;
        }
        if (intent.slip && this.slipCD <= 0 && this.stamina >= 6) {
          this.slipDir = intent.slip;
          this.stamina -= 6;
          this.setState('slip');
          break;
        }
        this.blocking = !!intent.block;
        const spd = (this.blocking ? 1.2 : 2.3) * this.speedMult * (0.75 + 0.25 * this.stamina / 100);
        tvx = (fx * intent.moveY + rx * intent.moveX) * spd;
        tvz = (fz * intent.moveY + rz * intent.moveX) * spd;
        this.stamina += (this.blocking ? 7 : 13) * dt;
        break;
      }
      case 'attack': {
        const m = this.move, t = this.stateT;
        if (!this.attackResolved && t >= m.windup) {
          this.attackResolved = true;
          match.resolveHit(this, opp, m, this.moveType);
        }
        if (t < m.windup + m.active) { tvx = fx * 1.1; tvz = fz * 1.1; }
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
      default: // down, ko, victory, rest
        break;
    }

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
      this.yaw += diff * Math.min(1, dt * 12);
    }
    this.stamina = Math.max(0, Math.min(100, this.stamina));
  }
}
