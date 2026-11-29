// Controllers turn "who is driving this fighter" into an intent each frame.
// HumanController reads the gamepad/keyboard, AIController thinks for itself.
// A future NetworkController (online play) would plug in the same way.
import { lineOf, LINES } from './fighter.js';

// slot: null = every device (1 player); 0 / 1 = that player's devices (2 players).
export class HumanController {
  constructor(input, slot = null) {
    this.input = input;
    this.slot = slot;
    this.isHuman = true;
  }
  // Button that fires the power move, for the HUD hint.
  get powerHint() {
    const x = this.slot == null ? null : this.input.slots[this.slot];
    return x ? x.power : 'RS / U';
  }
  getIntent() {
    const s = this.slot == null ? this.input.state : this.input.players[this.slot];
    return {
      moveX: s.moveX,
      moveY: s.moveY,
      block: s.block,
      attack: s.power ? 'power' : s.jab ? 'jab' : s.cross ? 'cross' : s.hook ? 'hook' : s.upper ? 'upper' : null,
      slip: s.slipL ? -1 : s.slipR ? 1 : 0,
    };
  }
}

const DIFFICULTY = {
  // powerUse: chance per second of firing a ready power move when in range
  // read: chance of raising the guard on the right line (high / side / low)
  easy:   { reaction: 0.34, aggression: 0.40, block: 0.30, slip: 0.08, punish: 0.20, powerUse: 0.25, read: 0.5 },
  normal: { reaction: 0.22, aggression: 0.62, block: 0.50, slip: 0.18, punish: 0.45, powerUse: 0.5, read: 0.72 },
  hard:   { reaction: 0.13, aggression: 0.82, block: 0.68, slip: 0.30, punish: 0.75, powerUse: 0.9, read: 0.9 },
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
    this.guardLine = 'high';
  }

  getIntent(me, opp, dt, match) {
    const c = this.cfg;
    const intent = { moveX: 0, moveY: 0, block: false, attack: null, slip: 0 };
    if (!opp) return intent;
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
          else if (r < c.slip + blockChance) {
            this.blockT = rand(0.35, 0.6);
            this.combo = [];
            // Read which way the punch is coming, or guess wrong.
            const line = lineOf(opp.move);
            const others = LINES.filter((l) => l !== line);
            this.guardLine = Math.random() < c.read ? line : others[Math.floor(Math.random() * others.length)];
          }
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
    // Power move: when the meter is full and the opponent is in reach. Smart
    // fighters save it for when the opponent is open (recovering or not blocking).
    const powerRange = dist < me.powerMove.reach + (me.powerMove.dash > 3 ? 1.6 : 0.1);
    if (me.powerReady && me.canAct && !me.buffer && powerRange && !tired) {
      const open = opp.attackPhase === 'recovery' || opp.state === 'hitstun' ? 3 : opp.blocking ? 0.3 : 1;
      if (Math.random() < c.powerUse * open * dt) { intent.attack = 'power'; this.combo = []; }
    }
    if (!intent.attack && this.combo.length && me.canAct && !me.buffer) {
      intent.attack = this.combo.shift();
    }

    intent.block = this.blockT > 0 || (tired && dist < 1.8 && Math.random() < 0.6 && !this.combo.length);
    if (this.blockT <= 0) this.guardLine = 'high';
    intent.guard = this.guardLine;

    // --- Footwork ---
    let desired = this.combo.length || this.attackCD < 0.3 ? 1.35 : 1.9;
    if (tired || hurt) desired = 2.6;
    intent.moveY = Math.max(-1, Math.min(1, (dist - desired) * 1.8));
    intent.moveX = this.strafeDir * (0.45 + 0.2 * c.aggression);

    // Stay off the barrier: steer toward the center if close to the edge.
    const half = match ? match.half : 3.55;
    const edge = Math.max(Math.abs(me.pos.x), Math.abs(me.pos.z));
    if (edge > half - 0.75) {
      const fx = dx / (dist || 1), fz = dz / (dist || 1);
      const rx = -fz, rz = fx;
      const side = -(me.pos.x * rx + me.pos.z * rz);
      intent.moveX = Math.sign(side || 1) * 0.9;
      // On a platform, don't back up toward the drop: step in instead.
      if (match && match.arena === 'platform' && me.pos.x * fx + me.pos.z * fz > 0) intent.moveY = Math.max(intent.moveY, 0.3);
    }

    // --- Weapons: go and grab one lying nearby (game/weapons.js) ---
    const it = match && match.weapons && !me.weapon ? match.weapons.nearest(me) : null;
    if (it) {
      // Decide once per weapon whether it's worth going for.
      if (this.weaponFor !== it.id) { this.weaponFor = it.id; this.wantWeapon = Math.random() < 0.3 + 0.6 * c.aggression; }
      const wx = it.x - me.pos.x, wz = it.z - me.pos.z, wd = Math.hypot(wx, wz) || 1;
      if (this.wantWeapon && wd < 4 && this.blockT <= 0) {
        // Movement is relative to facing the opponent: forward and right.
        const fx = dx / (dist || 1), fz = dz / (dist || 1);
        intent.moveY = (wx * fx + wz * fz) / wd;
        intent.moveX = (wx * -fz + wz * fx) / wd;
        intent.block = false;
      }
    }
    return intent;
  }
}

// Used by the Create Fighter preview: walks into range and throws the power
// move whenever asked (fire()), so you can see what you built.
export class PreviewController {
  constructor() { this.isHuman = false; this.pending = false; this.wait = 0; }
  fire() { this.pending = true; this.wait = 0; }
  getIntent(me, opp, dt) {
    const intent = { moveX: 0, moveY: 0, block: false, attack: null, slip: 0 };
    const dist = Math.hypot(opp.pos.x - me.pos.x, opp.pos.z - me.pos.z);
    const m = me.powerMove;
    // Comet Dash covers ground by itself, so wait farther back to show it off.
    const want = m.dash > 3 ? 2.6 : Math.min(1.5, m.reach - 0.2);
    intent.moveY = Math.max(-1, Math.min(1, (dist - want) * 2));
    this.wait -= dt;
    if (this.pending && me.canAct && Math.abs(dist - want) < 0.35 && this.wait <= 0) {
      me.meter = 100;
      intent.attack = 'power';
      this.pending = false;
      this.wait = 0.4;
    }
    return intent;
  }
}

// A sparring partner that just stands there.
export class DummyController {
  constructor() { this.isHuman = false; }
  getIntent() { return { moveX: 0, moveY: 0, block: false, attack: null, slip: 0 }; }
}
