// Weapons that drop into the arena during a fight. Pure game logic (the look
// lives in render/blocky.js).
//  - Every so often one falls into the arena. Walk over it to grab it.
//  - While armed, your normal attack buttons swing it: more damage and reach,
//    but slower to wind up.
//  - It wears out after a few hits (blocked swings count) and breaks.
//  - Taking a big hit knocks it out of your hands, and anyone can pick it up.

export const WEAPONS = {
  //       uses: hits before it breaks; the rest multiply (or add to) the attack
  bat:    { name: 'Baseball Bat',  icon: '🏏', uses: 4, damage: 1.6,  reach: 0.55, windup: 1.25, stun: 1.2, push: 1.4, blockMult: 1.3 },
  chair:  { name: 'Folding Chair', icon: '🪑', uses: 3, damage: 1.9,  reach: 0.3,  windup: 1.4,  stun: 1.5, push: 1.6, blockMult: 1.8 },
  hammer: { name: 'Foam Hammer',   icon: '🔨', uses: 5, damage: 1.25, reach: 0.45, windup: 1.1,  stun: 1.0, push: 2.4, blockMult: 1.0 },
  fish:   { name: 'Rubber Fish',   icon: '🐟', uses: 8, damage: 1.15, reach: 0.3,  windup: 0.9,  stun: 1.1, push: 1.1, blockMult: 1.0 },
  // Everyone's sword in Battlefield mode (game/battle.js). Never drops in a normal fight.
  sword:  { name: 'Sword', icon: '⚔️', uses: Infinity, damage: 1.5, reach: 0.6, windup: 1.1, stun: 1.1, push: 1.0, blockMult: 1.0, noDrop: true },
};
const TYPES = Object.keys(WEAPONS).filter((t) => !WEAPONS[t].noDrop);

const FIRST_DROP = [6, 10];   // seconds into a round before the first weapon falls
const NEXT_DROP = [9, 15];    // wait after a weapon is picked up, breaks or disappears
const FLOOR_TIME = 14;        // a weapon nobody grabs disappears after this long
const FALL_TIME = 0.7;        // seconds a new weapon takes to fall in
const FALL_FROM = 6;          // ...from this height
const PICK_DIST = 0.6;        // how close you need to be to grab one
const SPAWN_HALF = 2.6;       // weapons land inside this half-width (the arena is 3.55)
const BIG_HIT = 12;           // damage that knocks a weapon out of your hands (counters: 8)
const MAX_FLOOR = 2;

const rand = (a, b) => a + Math.random() * (b - a);

// A punch turned into a weapon swing. Cached so the same object is reused.
const armedCache = new WeakMap();
export function armed(move, type) {
  let byType = armedCache.get(move);
  if (!byType) { byType = {}; armedCache.set(move, byType); }
  if (!byType[type]) {
    const w = WEAPONS[type];
    byType[type] = {
      ...move,
      damage: move.damage * w.damage,
      reach: move.reach + w.reach,
      windup: move.windup * w.windup,
      stun: move.stun * w.stun,
      push: move.push * w.push,
      blockMult: Math.min(1, move.blockMult * w.blockMult),
      stamina: move.stamina * 1.15,
      weapon: type,
    };
  }
  return byType[type];
}

export class WeaponSystem {
  constructor(match) {
    this.m = match;
    this.items = [];   // weapons on the floor: { id, type, uses, x, z, y, fall, ttl }
    this.nextId = 1;
    this.lastType = null;
    this.timer = rand(...FIRST_DROP);
    match.on((e) => this.onEvent(e));
  }

  // Every round starts empty-handed with a clean floor.
  reset() {
    this.items = [];
    for (const f of this.m.f) f.weapon = null;
    this.timer = rand(...FIRST_DROP);
  }

  onEvent(e) {
    switch (e.type) {
      case 'roundIntro': this.reset(); break;
      case 'hit':
        if (!e.power && e.attacker.weapon) this.wear(e.attacker);
        if (e.defender.weapon && (e.power || e.damage >= BIG_HIT || (e.counter && e.damage >= 8))) this.drop(e.defender, e.attacker);
        break;
      case 'block':
        if (!e.power && e.attacker.weapon) this.wear(e.attacker);
        break;
      case 'ko':
        if (e.loser.weapon) this.drop(e.loser, e.winner);
        break;
    }
  }

  // A swing landed (or hit a guard): one use closer to breaking.
  wear(f) {
    const w = f.weapon;
    w.uses--;
    if (w.uses <= 0) {
      f.weapon = null;
      this.m.emit('weaponBreak', { fighter: f, weapon: w.type });
    }
  }

  // Knocked out of f's hands, away from the attacker, onto the floor.
  drop(f, from) {
    const w = f.weapon;
    f.weapon = null;
    if (this.items.length >= MAX_FLOOR) return;
    const dx = f.pos.x - from.pos.x, dz = f.pos.z - from.pos.z, d = Math.hypot(dx, dz) || 1;
    const lim = SPAWN_HALF + 0.5;
    const x = Math.max(-lim, Math.min(lim, f.pos.x + (dx / d) * 1.3));
    const z = Math.max(-lim, Math.min(lim, f.pos.z + (dz / d) * 1.3));
    this.items.push({ id: this.nextId++, type: w.type, uses: w.uses, x, z, y: 1, fall: 0.35, fallFrom: 1, ttl: FLOOR_TIME });
    this.m.emit('weaponDrop', { fighter: f, weapon: w.type });
  }

  spawn() {
    const [a, b] = this.m.f;
    let x = 0, z = 0;
    // Somewhere not right under either fighter's feet.
    for (let i = 0; i < 20; i++) {
      x = rand(-SPAWN_HALF, SPAWN_HALF);
      z = rand(-SPAWN_HALF, SPAWN_HALF);
      if (Math.hypot(x - a.pos.x, z - a.pos.z) > 1.3 && Math.hypot(x - b.pos.x, z - b.pos.z) > 1.3) break;
    }
    const choices = TYPES.filter((t) => t !== this.lastType);
    const type = choices[Math.floor(Math.random() * choices.length)];
    this.lastType = type;
    this.items.push({ id: this.nextId++, type, uses: WEAPONS[type].uses, x, z, y: FALL_FROM, fall: FALL_TIME, fallFrom: FALL_FROM, ttl: FLOOR_TIME });
    this.m.emit('weaponSpawn', { weapon: type, x, z });
  }

  // The closest weapon that has landed, for f (or null).
  nearest(f) {
    let best = null, bd = Infinity;
    for (const it of this.items) {
      if (it.fall > 0) continue;
      const d = Math.hypot(it.x - f.pos.x, it.z - f.pos.z);
      if (d < bd) { bd = d; best = it; }
    }
    return best;
  }

  step(dt) {
    const m = this.m;
    for (const it of this.items) {
      if (it.fall > 0) {
        it.fall = Math.max(0, it.fall - dt);
        const t = it.fall / (it.fallFrom === FALL_FROM ? FALL_TIME : 0.35);
        it.y = it.fallFrom * t * t;
      } else it.ttl -= dt;
    }
    if (this.items.some((it) => it.ttl <= 0)) {
      for (const it of this.items) if (it.ttl <= 0) m.emit('weaponGone', { weapon: it.type });
      this.items = this.items.filter((it) => it.ttl > 0);
      if (!this.items.length) this.timer = rand(...NEXT_DROP);
    }
    if (m.phase !== 'fight') return;

    // Grab: walk over a weapon with your hands free.
    for (const f of m.f) {
      if (f.weapon || !f.standing || f.state === 'hitstun' || f.state === 'attack') continue;
      const it = this.nearest(f);
      if (!it || Math.hypot(it.x - f.pos.x, it.z - f.pos.z) > PICK_DIST) continue;
      this.items.splice(this.items.indexOf(it), 1);
      f.weapon = { type: it.type, uses: it.uses };
      this.timer = rand(...NEXT_DROP);
      m.emit('weaponPickup', { fighter: f, weapon: it.type });
    }

    // Drop a new one in when the floor is empty and someone is empty-handed.
    if (!this.items.length && m.f.some((f) => !f.weapon)) {
      this.timer -= dt;
      if (this.timer <= 0) this.spawn();
    }
  }
}
