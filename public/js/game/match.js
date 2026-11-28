// Match rules: rounds, clock, hit resolution, knockdowns, 10-point-must scoring.
import { MOVES } from './fighter.js';

export const RING_HALF = 3.55;   // playable half-width inside the ropes
const MIN_SEP = 0.95;
const COUNT_INTERVAL = 0.9;

const IDLE_INTENT = { moveX: 0, moveY: 0, block: false, attack: null, slip: 0, mash: false };

export class Match {
  constructor({ fighters, controllers, rounds = 3, roundTime = 90, demo = false }) {
    this.f = fighters;          // [player side, opponent side]
    this.c = controllers;
    this.rounds = rounds;
    this.roundTime = roundTime;
    this.demo = demo;
    this.listeners = [];
    this.round = 0;
    this.scores = [];           // [{a, b}] per completed round
    this.result = null;
    this.timeScale = 1;
  }

  on(fn) { this.listeners.push(fn); }
  emit(type, data = {}) { const e = { ...data, type }; for (const fn of this.listeners) fn(e, this); }

  start() {
    for (const f of this.f) f.resetForFight();
    this.startRound(1);
  }

  startRound(n) {
    this.round = n;
    this.clock = this.roundTime;
    this.roundDamage = [0, 0];
    this.f[0].resetPosition(-1.7, 0);
    this.f[1].resetPosition(1.7, 0);
    for (const f of this.f) f.roundKnockdowns = 0;
    this.setPhase('intro');
    this.emit('roundIntro', { round: n, final: n === this.rounds });
  }

  setPhase(p) { this.phase = p; this.phaseT = 0; }

  other(f) { return f === this.f[0] ? this.f[1] : this.f[0]; }
  indexOf(f) { return f === this.f[0] ? 0 : 1; }

  update(rawDt) {
    // Slow motion during the knockout moment
    this.timeScale = this.phase === 'ko' && this.phaseT < 1.6 ? 0.35 : 1;
    const dt = rawDt * this.timeScale;
    this.phaseT += dt;

    const [a, b] = this.f;
    let ia = IDLE_INTENT, ib = IDLE_INTENT;

    switch (this.phase) {
      case 'intro':
        if (this.phaseT >= 1.8) { this.setPhase('fight'); this.emit('fight', { round: this.round }); }
        break;
      case 'fight':
        ia = this.c[0].getIntent(a, b, dt, this);
        ib = this.c[1].getIntent(b, a, dt, this);
        this.clock -= dt;
        if (this.clock <= 10 && this.clock + dt > 10) this.emit('tenSeconds');
        if (this.clock <= 0) { this.clock = 0; this.endRound(); }
        break;
      case 'knockdown':
        ia = this.neutralIntent(a);
        ib = this.neutralIntent(b);
        this.updateCount(dt);
        break;
      case 'getup':
        if (this.downed.state === 'idle') { this.setPhase('fight'); this.emit('resume'); }
        break;
      case 'roundEnd':
        if (this.phaseT >= 3.2) {
          if (this.round >= this.rounds) this.decision();
          else { this.setPhase('rest'); this.emit('rest', { next: this.round + 1 }); this.recover(); }
        }
        break;
      case 'rest':
        if (this.phaseT >= 3.0) this.startRound(this.round + 1);
        break;
      case 'ko':
        if (this.phaseT >= 3.5) { this.setPhase('over'); this.emit('over', { result: this.result }); }
        break;
      default:
        break;
    }

    a.update(dt, ia, b, this);
    b.update(dt, ib, a, this);
    this.constrain();
    return dt;
  }

  neutralIntent(f) {
    if (f.isDown || f.state !== 'idle') return IDLE_INTENT;
    const o = this.other(f);
    const d = Math.hypot(o.pos.x - f.pos.x, o.pos.z - f.pos.z);
    return { ...IDLE_INTENT, moveY: d < 3 ? -0.8 : 0, moveX: d < 3 ? 0.3 : 0 };
  }

  constrain() {
    const [a, b] = this.f;
    const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
    const d = Math.hypot(dx, dz) || 0.0001;
    const min = a.isDown || b.isDown ? 1.4 : MIN_SEP;
    if (d < min) {
      const push = (min - d) / 2, nx = dx / d, nz = dz / d;
      const wa = a.isDown ? 0 : b.isDown ? 2 : 1;
      const wb = b.isDown ? 0 : a.isDown ? 2 : 1;
      a.pos.x -= nx * push * wa; a.pos.z -= nz * push * wa;
      b.pos.x += nx * push * wb; b.pos.z += nz * push * wb;
    }
    for (const f of this.f) {
      f.pos.x = Math.max(-RING_HALF, Math.min(RING_HALF, f.pos.x));
      f.pos.z = Math.max(-RING_HALF, Math.min(RING_HALF, f.pos.z));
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
      this.emit('slipped', { attacker: att, defender: def, punch: type });
      return;
    }

    const counter = def.state === 'attack' && def.attackPhase !== 'active';
    const staminaFactor = 0.55 + 0.45 * (att.stamina / 100);
    let dmg = move.damage * att.power * staminaFactor * (counter ? 1.5 : 1);

    if (def.blocking) {
      dmg *= move.blockMult;
      def.hp = Math.max(1, def.hp - dmg);
      def.stamina -= move.stamina * 0.7;
      def.vel.x = nx * move.push * 2.5;
      def.vel.z = nz * move.push * 2.5;
      let guardBreak = false;
      if (def.stamina <= 0) {
        def.stamina = 0;
        def.stunTime = 0.7;
        def.setState('hitstun');
        guardBreak = true;
      }
      this.emit('block', { attacker: att, defender: def, punch: type, guardBreak });
      return;
    }

    const dealt = def.takeHit(dmg, type, nx, nz, counter);
    att.stats.landed++;
    att.stats.damage += dealt;
    this.roundDamage[this.indexOf(att)] += dealt;
    this.emit('hit', { attacker: att, defender: def, punch: type, counter, damage: dealt });

    if (def.hp <= 0) this.knockdown(def, att);
  }

  knockdown(def, att) {
    def.hp = 0;
    def.setState('down');
    def.buffer = null;
    def.roundKnockdowns++;
    def.totalKnockdowns++;
    att.stats.knockdowns++;
    this.downed = def;
    this.count = 0;
    this.countT = 0;
    this.getUpProgress = 0;

    if (def.roundKnockdowns >= 3) {
      this.finish(att, 'TKO', '3 knockdowns');
      return;
    }

    // Decide in advance whether a computer-controlled fighter beats the count.
    const ctrl = this.c[this.indexOf(def)];
    if (!ctrl.isHuman) {
      const stayDown = [0.05, 0.3, 0.6, 0.85][Math.min(def.totalKnockdowns - 1, 3)] * (ctrl.toughness ? 1 / ctrl.toughness : 1);
      this.aiGetUpAt = Math.random() < stayDown ? 99 : 3 + Math.floor(Math.random() * 5);
    }
    this.setPhase('knockdown');
    this.emit('knockdown', { defender: def, attacker: att });
  }

  updateCount(dt) {
    const def = this.downed;
    const ctrl = this.c[this.indexOf(def)];
    this.countT += dt;
    if (this.countT >= COUNT_INTERVAL) {
      this.countT -= COUNT_INTERVAL;
      this.count++;
      this.emit('count', { count: this.count, defender: def });
      if (this.count >= 10) {
        this.finish(this.other(def), 'KO', 'counted out');
        return;
      }
    }

    let up = false;
    if (ctrl.isHuman) {
      const intent = ctrl.getIntent(def, this.other(def), dt, this);
      this.getUpProgress = Math.max(0, this.getUpProgress - 0.12 * dt);
      if (intent.mash) this.getUpProgress += 0.12 / (1 + 0.5 * (def.totalKnockdowns - 1));
      up = this.getUpProgress >= 1 && this.count >= 2;
    } else {
      up = this.count >= this.aiGetUpAt;
    }
    if (up) {
      def.hp = Math.max(20, 60 - 15 * (def.totalKnockdowns - 1));
      def.stamina = Math.max(def.stamina, 50);
      def.setState('getup');
      this.setPhase('getup');
      this.emit('getup', { defender: def });
    }
  }

  finish(winner, method, detail) {
    const loser = this.other(winner);
    loser.setState('ko');
    winner.setState('victory');
    this.result = { winner, loser, method, detail, round: this.round, time: this.roundTime - this.clock };
    this.setPhase('ko');
    this.emit('ko', { winner, loser, method });
  }

  endRound() {
    const [da, db] = this.roundDamage;
    let sa = 10, sb = 10;
    if (Math.abs(da - db) > 2) { if (da > db) sb = 9; else sa = 9; }
    sa -= this.f[0].roundKnockdowns;
    sb -= this.f[1].roundKnockdowns;
    this.scores.push({ a: sa, b: sb });
    for (const f of this.f) if (f.state !== 'down') f.setState('idle');
    this.setPhase('roundEnd');
    this.emit('roundEnd', { round: this.round, score: { a: sa, b: sb } });
  }

  recover() {
    for (const f of this.f) {
      f.hp = Math.min(f.maxHp, f.hp + (f.maxHp - f.hp) * 0.35);
      f.stamina = 100;
    }
  }

  totals() {
    return this.scores.reduce((t, s) => ({ a: t.a + s.a, b: t.b + s.b }), { a: 0, b: 0 });
  }

  decision() {
    const t = this.totals();
    if (t.a === t.b) {
      this.result = { winner: null, loser: null, method: 'Draw', detail: `${t.a}-${t.b}`, round: this.round };
      for (const f of this.f) f.setState('idle');
    } else {
      const winner = t.a > t.b ? this.f[0] : this.f[1];
      this.result = { winner, loser: this.other(winner), method: 'Decision', detail: `${Math.max(t.a, t.b)}-${Math.min(t.a, t.b)}`, round: this.round };
      winner.setState('victory');
    }
    this.setPhase('over');
    this.emit('over', { result: this.result });
  }
}

export { MOVES };
