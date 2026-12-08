// Your land around your home in Mega Mix: build whatever you like. Fences,
// fields, animals and workshops (a forge, an oven, a loom...) all make
// things, and you sell what you make to the townspeople (game/trade.js).
// There's no "kind" of place to pick: build a ranch, a farm, a blacksmith's,
// or all of them at once; whatever you build decides what you make.
//
//   View button / C on your land: the build menu (worldui.js), then
//   A place · LB / RB (Q / E) turn · B stop · View / C back to the menu.
//   Walk up to an animal, a ripe field or a workshop to collect what it made.
//   Workshops that need something (the oven needs wheat and an egg) take it
//   from your bag when they start.
//
// Pure game logic; render/ranch.js draws it.
import { HOME } from './world.js';

// Your land: a circle around the house (the yard and the field south of it).
// Made on first use: game/world.js imports this file before HOME exists.
let land = null;
export const landArea = () => land || (land = { x: HOME.x, z: HOME.z + 10, r: 23 });

// What you make, and what it sells for (traders who like it pay more)
export const GOODS = {
  egg:       { name: 'Eggs', one: 'Egg', icon: '🥚', price: 3, food: true },
  milk:      { name: 'Milk', one: 'Milk', icon: '🥛', price: 5, food: true },
  wool:      { name: 'Wool', one: 'Wool', icon: '🐑', price: 6 },
  truffle:   { name: 'Truffles', one: 'Truffle', icon: '🍄', price: 12, food: true },
  wheat:     { name: 'Wheat', one: 'Wheat', icon: '🌾', price: 2, food: true },
  carrot:    { name: 'Carrots', one: 'Carrot', icon: '🥕', price: 3, food: true },
  tools:     { name: 'Iron Tools', one: 'Iron Tool', icon: '🔧', price: 9, metal: true },
  sword:     { name: 'Iron Swords', one: 'Iron Sword', icon: '🗡️', price: 22, metal: true },
  bread:     { name: 'Bread', one: 'Bread', icon: '🍞', price: 16, food: true },
  butter:    { name: 'Butter', one: 'Butter', icon: '🧈', price: 12, food: true },
  cloth:     { name: 'Cloth', one: 'Cloth', icon: '🧵', price: 15, craft: true },
  chair:     { name: 'Chairs', one: 'Chair', icon: '🪑', price: 14, craft: true },
};

// Everything you can build. size: [w, d] in meters (before turning); solid:
// you (and animals) can't walk through it. makes / every: what it makes and
// how often (seconds). needs: what it takes from your bag each time. max:
// how many can pile up before you collect them.
export const BUILDS = {
  fence:    { name: 'Fence', icon: '🪵', price: 3, size: [2, 0.25], solid: true, desc: 'Keep your animals in (leave a gap to walk through)' },
  wheat:    { name: 'Wheat Field', icon: '🌾', price: 12, size: [3, 3], makes: 'wheat', every: 70, max: 3, crop: true, desc: 'Grows 3 wheat. Walk onto it when it\'s golden' },
  carrots:  { name: 'Carrot Patch', icon: '🥕', price: 15, size: [3, 3], makes: 'carrot', every: 55, max: 3, crop: true, desc: 'Grows 3 carrots' },
  chicken:  { name: 'Chicken', icon: '🐔', price: 15, animal: true, makes: 'egg', every: 35, max: 3, desc: 'Lays eggs' },
  cow:      { name: 'Cow', icon: '🐄', price: 60, animal: true, makes: 'milk', every: 55, max: 3, desc: 'Gives milk' },
  sheep:    { name: 'Sheep', icon: '🐑', price: 40, animal: true, makes: 'wool', every: 60, max: 3, desc: 'Grows wool' },
  pig:      { name: 'Pig', icon: '🐖', price: 35, animal: true, makes: 'truffle', every: 80, max: 2, desc: 'Sniffs out truffles' },
  forge:    { name: 'Forge & Anvil', icon: '🔥', price: 90, size: [2.6, 1.4], solid: true, makes: 'tools', every: 40, max: 5, desc: 'Hammers out iron tools' },
  smithy:   { name: 'Grindstone', icon: '🗡️', price: 70, size: [1.8, 0.8], solid: true, makes: 'sword', every: 45, max: 4, needs: { tools: 2 }, desc: '2 iron tools → a sharp sword' },
  oven:     { name: 'Bread Oven', icon: '🍞', price: 70, size: [1.8, 1.8], solid: true, makes: 'bread', every: 20, max: 5, needs: { wheat: 1, egg: 1 }, desc: 'Wheat + an egg → bread' },
  churn:    { name: 'Butter Churn', icon: '🧈', price: 40, size: [0.9, 0.9], solid: true, makes: 'butter', every: 18, max: 5, needs: { milk: 1 }, desc: 'Milk → butter' },
  loom:     { name: 'Loom', icon: '🧵', price: 60, size: [1.8, 1.2], solid: true, makes: 'cloth', every: 25, max: 5, needs: { wool: 1 }, desc: 'Wool → cloth' },
  bench:    { name: 'Workbench', icon: '🪚', price: 45, size: [1.8, 0.9], solid: true, makes: 'chair', every: 50, max: 4, desc: 'Builds chairs' },
  remove:   { name: 'Pick something up', icon: '🧹', price: 0, tool: true, desc: 'Take back something you built (half the gold back)' },
};
export const BUILD_IDS = Object.keys(BUILDS);

const REACH = 2.2;         // how close you walk to collect
const AHEAD = 3.2;         // the piece you're placing floats this far in front of you
const ANIMAL_SPEED = 0.9;

export class Ranch {
  constructor(world) {
    this.w = world;
    this.things = [];      // built pieces: { id, type, x, z, rot, w, d, t, stock, busy, solid }
    this.animals = [];     // { id, type, x, z, face, home, t, stock, goT, tx, tz, moving, walk }
    this.bag = {};         // what you've made and collected (shared by the team): { egg: 3, ... }
  }

  inLand(x, z, pad = 0) { const L = landArea(); return Math.hypot(x - L.x, z - L.z) <= L.r - pad; }

  // ---------------------------------------------------------------- placing
  // From the build menu: start placing a piece (or the pick-up tool)
  startPlacing(h, type) {
    h.placing = { type, rot: h.placing ? h.placing.rot : 0, ok: false, x: h.x, z: h.z, why: '' };
    this.aim(h);
  }
  stopPlacing(h) { h.placing = null; }

  // Where the piece would go: in front of you, snapped to a half-meter grid
  // (fences to whole meters, so they line up end to end), and whether it fits.
  aim(h) {
    const p = h.placing, def = BUILDS[p.type];
    const snap = p.type === 'fence' ? 1 : 0.5;
    p.x = Math.round((h.x + Math.cos(h.face) * AHEAD) / snap) * snap;
    p.z = Math.round((h.z + Math.sin(h.face) * AHEAD) / snap) * snap;
    p.target = null;
    if (def.tool) {
      p.target = this.pick(p.x, p.z);
      p.ok = !!p.target;
      p.why = p.ok ? '' : 'Aim at something you built';
      return;
    }
    p.why = this.fits(p.type, p.x, p.z, p.rot);
    p.ok = !p.why && this.w.gold >= def.price;
    if (!p.why && !p.ok) p.why = `Need ${def.price - this.w.gold} more 🪙`;
  }

  // Why a piece can't go here ('' if it can)
  fits(type, x, z, rot) {
    const def = BUILDS[type], w = this.w;
    const [bw, bd] = def.size ? (rot % 2 ? [def.size[1], def.size[0]] : def.size) : [0.8, 0.8];
    if (!this.inLand(x, z, Math.max(bw, bd) / 2)) return 'Only on your land (around your house)';
    // Not in the house, and not right in front of its door
    if (Math.abs(x - HOME.x) < HOME.w / 2 + bw / 2 + 0.3 && Math.abs(z - HOME.z) < HOME.d / 2 + bd / 2 + 0.3) return 'Too close to the house';
    if (Math.abs(x - HOME.x) < 1.8 + bw / 2 && z > HOME.z && z - bd / 2 < HOME.z + HOME.d / 2 + 2.6) return 'Keep the door clear';
    // Not on top of trees, hills or anything already built
    if (w.solids.some((s) => !s.ranch && (s.box ? Math.abs(x - s.x) < s.w / 2 + bw / 2 && Math.abs(z - s.z) < s.d / 2 + bd / 2 : Math.hypot(s.x - x, s.z - z) < s.r + Math.min(bw, bd) / 2))) return 'Something is in the way';
    for (const t of this.things) {
      if (Math.abs(x - t.x) < (t.w + bw) / 2 - 0.05 && Math.abs(z - t.z) < (t.d + bd) / 2 - 0.05) return 'Something is in the way';
    }
    if (def.animal && this.animals.length >= 24) return 'Your land is full of animals!';
    // Not on top of you or your friend (you'd be stuck inside it)
    if (def.solid) for (const x2 of w.heroes) if (Math.abs(x2.x - x) < bw / 2 + 0.45 && Math.abs(x2.z - z) < bd / 2 + 0.45) return 'You\'re standing there';
    return '';
  }

  pick(x, z) {
    let best = null, bd = 1.6;
    for (const t of this.things) { const d = Math.max(0, Math.abs(x - t.x) - t.w / 2) + Math.max(0, Math.abs(z - t.z) - t.d / 2); if (d < bd) { bd = d; best = t; } }
    for (const a of this.animals) { const d = Math.hypot(a.x - x, a.z - z) - 0.5; if (d < bd) { bd = d; best = a; } }
    return best;
  }

  place(h) {
    const p = h.placing, def = BUILDS[p.type], w = this.w;
    this.aim(h);
    if (!p.ok) { w.emit('nope', { why: 'build', text: p.why, hero: h }); return; }
    if (def.tool) { this.removeThing(p.target); return; }
    w.gold -= def.price;
    this.build(p.type, p.x, p.z, p.rot, h.face + Math.PI);
    w.emit('build', { hero: h, type: p.type, def });
    this.aim(h);   // keep placing more of the same (handy for fences)
  }

  // Put a piece down (no checks, no gold): placing, loading a save, tests
  build(type, x, z, rot = 0, face = 0, extra = {}) {
    const def = BUILDS[type], w = this.w;
    if (def.animal) {
      const a = { id: w.nextId++, type, x, z, face, home: { x, z }, t: 0, stock: 0, goT: 2, tx: x, tz: z, moving: false, walk: 0, ...extra };
      this.animals.push(a);
      return a;
    }
    const [bw, bd] = rot % 2 ? [def.size[1], def.size[0]] : def.size;
    const t = { id: w.nextId++, type, x, z, rot, w: bw, d: bd, t: 0, stock: 0, busy: !def.needs, ...extra };
    this.things.push(t);
    if (def.solid) { t.solid = { x: t.x, z: t.z, w: bw, d: bd, box: true, r: Math.hypot(bw, bd) / 2, ranch: t.id }; w.solids.push(t.solid); }
    return t;
  }

  removeThing(t) {
    const w = this.w, def = BUILDS[t.type];
    if (this.things.includes(t)) {
      this.things.splice(this.things.indexOf(t), 1);
      if (t.solid) w.solids.splice(w.solids.indexOf(t.solid), 1);
    } else this.animals.splice(this.animals.indexOf(t), 1);
    const back = Math.floor(def.price / 2);
    w.gold += back;
    w.emit('unbuild', { type: t.type, def, gold: back });
  }

  // On foot, every frame. Returns true while you're placing (so A / B place
  // and stop instead of attacking and rolling).
  handle(h, s) {
    if (s.camToggle && !h.inBuilding) {
      if (this.inLand(h.x, h.z, -6)) { this.w.emit('buildOpen', { hero: h }); return true; }
      if (h.placing) { this.stopPlacing(h); return true; }
    }
    const p = h.placing;
    if (!p) return false;
    if (!this.inLand(h.x, h.z, -10)) { this.stopPlacing(h); return false; }   // walked away
    if (s.slipL) p.rot = (p.rot + 3) % 4;
    if (s.slipR) p.rot = (p.rot + 1) % 4;
    this.aim(h);
    if (s.jab) this.place(h);
    if (s.cross || s.pause) this.stopPlacing(h);
    return true;
  }

  // ---------------------------------------------------------------- making things
  update(dt) {
    const w = this.w;
    for (const t of this.things) {
      const def = BUILDS[t.type];
      if (!def.makes || t.stock >= def.max) continue;
      // Workshops that need something take it from your bag to start
      if (!t.busy) {
        if (!Object.entries(def.needs || {}).every(([k, n]) => (this.bag[k] || 0) >= n)) continue;
        for (const [k, n] of Object.entries(def.needs || {})) this.bag[k] -= n;
        t.busy = true;
      }
      t.t += dt;
      if (t.t >= def.every) {
        t.t = 0;
        t.stock += def.crop ? def.max : 1;      // a field ripens all at once
        t.busy = !def.needs;
      }
    }
    for (const a of this.animals) this.updateAnimal(a, dt);
    // Collect: walk up to anything that has made something
    for (const h of w.heroes) {
      if (!h.alive || h.inJet || h.inBuilding || !this.inLand(h.x, h.z, -3)) continue;
      for (const t of [...this.things, ...this.animals]) {
        if (!t.stock) continue;
        const near = t.w ? Math.max(0, Math.abs(h.x - t.x) - t.w / 2) + Math.max(0, Math.abs(h.z - t.z) - t.d / 2) < REACH - 1 : Math.hypot(h.x - t.x, h.z - t.z) < REACH;
        if (!near) continue;
        const kind = BUILDS[t.type].makes, n = t.stock;
        this.bag[kind] = (this.bag[kind] || 0) + n;
        t.stock = 0;
        if (BUILDS[t.type].crop) t.t = 0;       // replanted
        w.emit('harvest', { hero: h, kind, n, good: GOODS[kind], x: t.x, z: t.z });
      }
    }
  }

  updateAnimal(a, dt) {
    const def = BUILDS[a.type], w = this.w;
    if (a.stock < def.max) { a.t += dt; if (a.t >= def.every) { a.t = 0; a.stock++; } }
    // Wander around where it was put (fences keep it in)
    a.goT -= dt;
    if (a.goT <= 0) {
      a.goT = 2 + Math.random() * 5;
      const ang = Math.random() * Math.PI * 2, d = Math.random() * 5;
      a.tx = a.home.x + Math.cos(ang) * d; a.tz = a.home.z + Math.sin(ang) * d;
      a.moving = Math.random() < 0.6;
    }
    a.moving = a.moving && Math.hypot(a.tx - a.x, a.tz - a.z) > 0.3;
    if (!a.moving) return;
    const dir = Math.atan2(a.tz - a.z, a.tx - a.x);
    a.face = dir;
    const sp = ANIMAL_SPEED * (a.type === 'chicken' ? 1.3 : a.type === 'cow' ? 0.7 : 1);
    const nx = a.x + Math.cos(dir) * sp * dt, nz = a.z + Math.sin(dir) * sp * dt;
    const r = a.type === 'cow' ? 0.6 : a.type === 'chicken' ? 0.2 : 0.4;
    if (!this.inLand(nx, nz, 1) || w.blocked(nx, nz, r)) { a.moving = false; a.goT = 0.5; return; }
    a.x = nx; a.z = nz;
    a.walk += sp * dt * 3;
  }

  // ---------------------------------------------------------------- saving (game/save.js)
  save() {
    return {
      things: this.things.map((t) => ({ type: t.type, x: t.x, z: t.z, rot: t.rot, t: Math.round(t.t), stock: t.stock, busy: t.busy })),
      animals: this.animals.map((a) => ({ type: a.type, x: a.x, z: a.z, hx: a.home.x, hz: a.home.z, t: Math.round(a.t), stock: a.stock })),
      bag: { ...this.bag },
    };
  }
  load(d) {
    for (const s of d.things || []) {
      const def = BUILDS[s.type];
      if (!def || !def.size) continue;
      this.build(s.type, s.x, s.z, s.rot | 0, 0, { t: s.t || 0, stock: s.stock | 0, busy: s.busy ?? !def.needs });
    }
    for (const s of d.animals || []) {
      if (!BUILDS[s.type] || !BUILDS[s.type].animal) continue;
      this.build(s.type, s.x, s.z, 0, 0, { home: { x: s.hx ?? s.x, z: s.hz ?? s.z }, t: s.t || 0, stock: s.stock | 0 });
    }
    for (const [k, n] of Object.entries(d.bag || {})) if (GOODS[k]) this.bag[k] = n | 0;
  }

  // What's in your bag, for the HUD: "🥚3 🥛1"
  bagText() { return Object.entries(this.bag).filter(([, n]) => n > 0).map(([k, n]) => `${GOODS[k].icon}${n}`).join(' '); }
}
