// Controllers turn "who is driving this fighter" into an intent each frame.
// HumanController reads the gamepad/keyboard, AIController thinks for itself.
// A future NetworkController (online play) would plug in the same way.

export class HumanController {
  constructor(input) {
    this.input = input;
    this.isHuman = true;
  }
  getIntent() {
    const s = this.input.state;
    return {
      moveX: s.moveX,
      moveY: s.moveY,
      block: s.block,
      attack: s.jab ? 'jab' : s.cross ? 'cross' : s.hook ? 'hook' : s.upper ? 'upper' : null,
      slip: s.slipL ? -1 : s.slipR ? 1 : 0,
      mash: s.mash,
    };
  }
}

const DIFFICULTY = {
  easy:   { reaction: 0.34, aggression: 0.40, block: 0.30, slip: 0.08, punish: 0.20, toughness: 0.8 },
  normal: { reaction: 0.22, aggression: 0.62, block: 0.50, slip: 0.18, punish: 0.45, toughness: 1.0 },
  hard:   { reaction: 0.13, aggression: 0.82, block: 0.68, slip: 0.30, punish: 0.75, toughness: 1.4 },
};

const COMBOS = [
  ['jab'], ['jab'], ['jab', 'jab'], ['jab', 'cross'], ['jab', 'cross'],
  ['jab', 'jab', 'cross'], ['jab', 'cross', 'hook'], ['hook', 'upper'],
  ['cross', 'hook'], ['jab', 'upper'], ['cross', 'hook', 'upper'],
];

const rand = (a, b) => a + Math.random() * (b - a);

export class AIController {
  constructor(difficulty = 'normal') {
    this.isHuman = false;
    this.cfg = DIFFICULTY[difficulty] || DIFFICULTY.normal;
    this.toughness = this.cfg.toughness;
    this.combo = [];
    this.attackCD = rand(0.5, 1.2);
    this.strafeDir = Math.random() < 0.5 ? -1 : 1;
    this.strafeT = rand(1, 3);
    this.blockT = 0;
    this.seenAttack = -1;
    this.reactT = 0;
    this.reactFor = -1;
    this.pendingSlip = 0;
    this.punishedId = -1;
  }

  getIntent(me, opp, dt) {
    const c = this.cfg;
    const intent = { moveX: 0, moveY: 0, block: false, attack: null, slip: 0, mash: false };
    const dx = opp.pos.x - me.pos.x, dz = opp.pos.z - me.pos.z;
    const dist = Math.hypot(dx, dz);
    const tired = me.stamina < 25;
    const hurt = me.hp < 30;

    this.attackCD -= dt;
    this.blockT -= dt;
    this.strafeT -= dt;
    if (this.strafeT <= 0) { this.strafeDir *= -1; this.strafeT = rand(0.8, 2.6); }

    // --- Defense: notice incoming punches after a reaction delay ---
    if (opp.state === 'attack' && opp.attackPhase === 'windup' && opp.attackId !== this.seenAttack) {
      if (this.reactFor !== opp.attackId) { this.reactFor = opp.attackId; this.reactT = c.reaction * rand(0.7, 1.3); }
      this.reactT -= dt;
      if (this.reactT <= 0) {
        this.seenAttack = opp.attackId;
        if (dist < opp.move.reach + 0.3) {
          const r = Math.random();
          const blockChance = c.block + (hurt ? 0.15 : 0);
          if (r < c.slip) this.pendingSlip = this.strafeDir;
          else if (r < c.slip + blockChance) { this.blockT = rand(0.35, 0.6); this.combo = []; }
        }
      }
    }
    if (this.pendingSlip && me.canAct) { intent.slip = this.pendingSlip; this.pendingSlip = 0; }

    // --- Offense ---
    const inRange = dist < 1.6;
    // Punish whiffed / recovering punches
    if (opp.attackPhase === 'recovery' && opp.attackId !== this.punishedId && inRange) {
      this.punishedId = opp.attackId;
      if (Math.random() < c.punish) { this.combo = Math.random() < 0.5 ? ['cross'] : ['hook', 'upper']; this.blockT = 0; }
    }
    if (!this.combo.length && this.attackCD <= 0 && inRange && this.blockT <= 0 && !tired) {
      if (Math.random() < c.aggression) this.combo = [...COMBOS[Math.floor(Math.random() * COMBOS.length)]];
      this.attackCD = rand(0.35, 1.3) / (0.4 + c.aggression);
    }
    if (this.combo.length && me.canAct && !me.buffer) {
      intent.attack = this.combo.shift();
    }

    intent.block = this.blockT > 0 || (tired && dist < 1.8 && Math.random() < 0.6 && !this.combo.length);

    // --- Footwork ---
    let desired = this.combo.length || this.attackCD < 0.3 ? 1.35 : 1.9;
    if (tired || hurt) desired = 2.6;
    intent.moveY = Math.max(-1, Math.min(1, (dist - desired) * 1.8));
    intent.moveX = this.strafeDir * (0.45 + 0.2 * c.aggression);

    // Stay off the ropes: steer toward the center if close to the edge.
    const edge = Math.max(Math.abs(me.pos.x), Math.abs(me.pos.z));
    if (edge > 2.8) {
      const fx = dx / (dist || 1), fz = dz / (dist || 1);
      const rx = -fz, rz = fx;
      const side = -(me.pos.x * rx + me.pos.z * rz);
      intent.moveX = Math.sign(side || 1) * 0.9;
    }
    return intent;
  }
}
