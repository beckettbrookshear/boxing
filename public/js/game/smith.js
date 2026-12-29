// The Smithy in Mega Mix: a furnace and an anvil outside your home. Press Y
// there to smelt ore into metal bars yourself, and to forge custom weapons out
// of the bars. Both are little games (Smelt and Hammer below; smithui.js draws
// them): the better you do, the more bars you get and the harder the weapon hits.
// Any Forge or Smelter you build on your land opens the same menu.
import { MELEE, HOME, groundAt } from './world.js';
import { GOODS } from './ranch.js';
import { METALS, EFFECTS, HANDLES, BARS, EFFECT_GEMS, FORGED } from './forged.js';

export const RECIPES = [
  { id: 'copperbar', needs: { copper: 1, coal: 1 } },
  { id: 'ironbar', needs: { iron: 1, coal: 1 } },
  { id: 'silverbar', needs: { silver: 1, coal: 1 } },
  { id: 'steel', needs: { iron: 2, coal: 1 } },
  { id: 'goldbar', needs: { gold: 3, coal: 1 } },
];
export const WEAPONS_MAX = 12;
const STARTER = { iron: 4, copper: 3, coal: 8, gem: 1 };   // the first time you use it
const USE_R = 2.4;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const has = (o, k) => typeof k === 'string' && Object.hasOwn(o, k);
export const starsOf = (q) => (q >= 0.8 ? 3 : q >= 0.5 ? 2 : 1);

export const cleanName = (s) => String(s || '').replace(/[^\p{L}\p{N} '!?-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 18);

// ---------------------------------------------------------------- the mini-games
// Smelting. Heat: hold to pump the bellows, let go to cool, and keep the
// needle in the green (it drifts) until the ore melts. Then pour: hold to pour
// into the mold, let go at the line.
export class Smelt {
  constructor(rnd = Math.random) {
    this.phase = 'heat'; this.t = 0; this.temp = 0.15; this.melt = 0; this.burns = 0; this.hotT = 0;
    this.drift = rnd() * 6; this.zone = 0.6; this.half = 0.12;
    this.fill = 0; this.line = 0.62 + rnd() * 0.25; this.pouring = false;
    this.armed = false;   // the button that started the game has to come up first
    this.score = 0; this.heatScore = 0;
  }
  update(hold, dt) {
    if (!hold) this.armed = true;
    const h = hold && this.armed;
    this.t += dt;
    if (this.phase === 'heat') {
      this.temp = clamp(this.temp + (h ? 0.55 : -0.38) * dt, 0, 1);
      this.zone = 0.6 + Math.sin(this.t * 0.8 + this.drift) * 0.17;
      this.inZone = Math.abs(this.temp - this.zone) < this.half;
      if (this.inZone) this.melt = Math.min(1, this.melt + dt / 4);
      if (this.temp > 0.97) { this.hotT += dt; if (this.hotT > 0.5) { this.hotT = 0; this.burns++; } } else this.hotT = 0;
      if (this.melt >= 1 || this.t > 16) {
        // Quick is best: about 6 seconds is perfect
        this.heatScore = clamp((this.melt >= 1 ? 1 - Math.max(0, this.t - 7) / 12 : this.melt * 0.4) - this.burns * 0.12, 0, 1);
        this.phase = 'pour'; this.t = 0; this.armed = !hold;
      }
    } else if (this.phase === 'pour') {
      if (h) { this.pouring = true; this.fill += (0.28 + this.fill * 0.35) * dt; }
      if (this.fill >= 1 || (this.pouring && !h) || this.t > 9) {
        const pour = this.fill >= 1 ? 0 : clamp(1.12 - Math.abs(this.fill - this.line) * 6, 0, 1);
        this.spilled = this.fill >= 1;
        this.score = (this.heatScore + pour) / 2;
        this.phase = 'done'; this.t = 0;
      }
    }
  }
}

// Forging: a marker slides back and forth; hit when it's over the glowing spot. Five hits.
export const BLOWS = 5;
export class Hammer {
  constructor(rnd = Math.random) { this.rnd = rnd; this.phase = 'hit'; this.t = 0; this.x = 0; this.dir = 1; this.hits = []; this.spot = 0.5; this.score = 0; this.wait = 0.4; this.aim(); }
  aim() { this.spot = 0.2 + this.rnd() * 0.6; }
  update(press, dt) {
    this.t += dt;
    if (this.phase !== 'hit') return;
    if (this.wait > 0) { this.wait -= dt; return; }
    this.x += this.dir * (0.75 + this.hits.length * 0.14) * dt;
    if (this.x > 1) { this.x = 2 - this.x; this.dir = -1; } else if (this.x < 0) { this.x = -this.x; this.dir = 1; }
    if (!press) return;
    this.hits.push(clamp(1.15 - Math.abs(this.x - this.spot) * 5, 0, 1));
    this.struck = true;   // (the screen makes sparks and a clang, and clears it)
    if (this.hits.length >= BLOWS) { this.score = this.hits.reduce((a, b) => a + b, 0) / BLOWS; this.phase = 'done'; this.t = 0; }
    else { this.wait = 0.35; this.aim(); }
  }
}

// ---------------------------------------------------------------- weapons
// A design: { type, metal, effect, handle, name }. What it costs from your bag:
export function costOf(d) {
  const c = { [METALS[d.metal].good]: BARS[d.type] };
  if (d.effect !== 'none') c.gem = (c.gem || 0) + EFFECT_GEMS;
  return c;
}
// Only things that exist (saves can be old or edited); null if it can't be a weapon
function cleanDesign(d) {
  if (!d || !has(BARS, d.type) || !has(METALS, d.metal)) return null;
  return {
    type: d.type, metal: d.metal, effect: has(EFFECTS, d.effect) ? d.effect : 'none', handle: has(HANDLES, d.handle) ? d.handle : 'brown',
    name: cleanName(d.name) || `${METALS[d.metal].name} ${MELEE[d.type].name}`, q: clamp(Number(d.q) || 0, 0, 1),
  };
}
export function statsOf(d) {
  const b = MELEE[d.type], m = METALS[d.metal], fx = EFFECTS[d.effect];
  return { ...b, name: d.name, dmg: Math.round(b.dmg * m.dmg * (0.85 + 0.4 * (d.q ?? 1))), cd: b.cd * m.cd, effect: d.effect,
    desc: `${m.name} ${b.name}${d.effect !== 'none' ? ` of ${fx.name}` : ''}`, icon: d.effect !== 'none' ? `${b.icon}${fx.icon}` : b.icon, custom: true };
}

export class Smithy {
  constructor(w) {
    this.w = w;
    this.weapons = [];     // { id, type, metal, effect, handle, name, q }
    this.visited = false;  // had the starter ore yet?
    this.spot = null;
    // A new world: forget the last one's weapons
    for (const id of Object.keys(FORGED)) { delete FORGED[id]; delete MELEE[id]; }
  }

  // Where the furnace stands: the first open spot near your front door, clear of
  // what you've built (found on the first frame, once a save has been put back)
  place(at = null) {
    const w = this.w, half = 1.7;
    const ok = (x, z) => {
      if (Math.abs(x - HOME.x) < HOME.w / 2 + 2.6 && Math.abs(z - HOME.z) < HOME.d / 2 + 2.6) return false;
      if (Math.abs(x - HOME.x) < 4 && z > HOME.z && z < HOME.z + 16) return false;     // your front path
      for (const a of [-half, 0, half]) for (const b of [-half, 0, half]) if (groundAt(x + a, z + b).kind !== 'land' || groundAt(x + a, z + b).crater || w.dipAt(x + a, z + b) > 0) return false;
      if (w.blocked(x, z, 2)) return false;
      if (w.ranch.things.some((t) => !t.under && Math.abs(x - t.x) < (t.w || 1) / 2 + 2.6 && Math.abs(z - t.z) < (t.d || 1) / 2 + 2.6)) return false;
      if (w.chests.some((c) => Math.hypot(c.x - x, c.z - z) < 3.5) || w.jets.some((j) => Math.hypot(j.x - x, j.z - z) < 7)) return false;
      return !(w.garage && Math.hypot(w.garage.x - x, w.garage.z - z) < 5) && !w.tunnels.holes.some((c) => Math.hypot(w.tunnels.center(c.i) - x, w.tunnels.center(c.j) - z) < 4);
    };
    let to = at && ok(at.x, at.z) ? { x: at.x, z: at.z } : null;
    for (let r = 0; r < 60 && !to; r += 1.5) for (let i = 0; i < 16 && !to; i++) {
      const a = i / 16 * Math.PI * 2, x = -10 + Math.cos(a) * r, z = 19 + Math.sin(a) * r;
      if (ok(x, z)) to = { x, z };
    }
    this.spot = to || { x: -10, z: 19 };
    w.solids.push({ x: this.spot.x, z: this.spot.z - 0.3, w: 2.8, d: 1.5, box: true, r: 1.6 });
  }

  update(dt) {
    if (!this.spot) this.place(this.savedAt);
    // Enemies on fire (a Fire weapon)
    for (const m of this.w.mobs) {
      if (!m.burn || !m.alive) continue;
      m.burn.t -= dt; m.burn.next -= dt;
      if (m.burn.next <= 0) { m.burn.next = 0.6; const by = m.burn.by; this.w.emit('forgeFx', { effect: 'fire', at: { x: m.x, z: m.z } }); this.w.hurtMob(m, m.burn.dmg, by, 0); }
      if (m.burn.t <= 0) m.burn = null;
    }
  }

  // What Y does here (world.js updateHero)
  useNear(h) {
    if (h.remote || !this.spot) return null;
    const mk = (x, z) => ({ kind: 'smith', x, z, y: 3.6, label: '⚒️ Smithy: smelt ore, forge weapons' });
    if (Math.max(Math.abs(h.x - this.spot.x) - 1.4, Math.abs(h.z - this.spot.z) - 0.9) < USE_R - 1) return mk(this.spot.x, this.spot.z);
    const t = this.w.ranch.things.find((o) => !o.under && (o.type === 'forge' || o.type === 'smelter') && Math.max(Math.abs(h.x - o.x) - o.w / 2, Math.abs(h.z - o.z) - o.d / 2) < 1.4);
    return t ? mk(t.x, t.z) : null;
  }

  // First time: some ore to try it with. True if you just got it
  welcome() {
    if (this.visited) return false;
    this.visited = true;
    this.give(STARTER);
    return true;
  }

  short(cost) { return Object.entries(cost).filter(([k, n]) => (this.w.ranch.bag[k] || 0) < n).map(([k, n]) => `${n - (this.w.ranch.bag[k] || 0)} more ${GOODS[k].icon} ${GOODS[k].name}`).join(' and '); }
  take(cost) { if (this.short(cost)) return false; for (const [k, n] of Object.entries(cost)) this.w.ranch.bag[k] -= n; return true; }
  give(cost) { for (const [k, n] of Object.entries(cost)) this.w.ranch.bag[k] = (this.w.ranch.bag[k] || 0) + n; }

  // The ore's melted and poured: 3 stars doubles the bars
  finishSmelt(h, recipe, score) {
    const stars = starsOf(score), n = stars === 3 ? 2 : 1;
    this.give({ [recipe.id]: n });
    if (stars === 2) this.give({ coal: 1 });
    this.w.emit('smelted', { hero: h, id: recipe.id, n, stars });
    return { stars, n };
  }

  register(d) { FORGED[d.id] = d; MELEE[d.id] = statsOf(d); }
  finishForge(h, design, score) {
    if (this.weapons.length >= WEAPONS_MAX) return null;
    const d = cleanDesign({ ...design, q: score });
    if (!d) return null;
    d.id = `my-${1 + Math.max(0, ...this.weapons.map((x) => +x.id.slice(3)))}`;
    this.weapons.push(d);
    this.register(d);
    h.melee = d.id;
    this.w.emit('forged', { hero: h, id: d.id, name: d.name, stars: starsOf(score) });
    return d;
  }
  // Melt one down: half its bars back
  scrap(id) {
    const d = this.weapons.find((x) => x.id === id);
    if (!d) return;
    this.weapons = this.weapons.filter((x) => x !== d);
    for (const h of this.w.heroes) if (h.melee === id) h.melee = 'fists';
    delete FORGED[id]; delete MELEE[id];
    this.give({ [METALS[d.metal].good]: Math.max(1, Math.floor(BARS[d.type] / 2)) });
  }

  // You hit something with a custom weapon: its magic
  onHit(h, m, dmg) {
    const fx = !h.fistMode && FORGED[h.melee] && FORGED[h.melee].effect, w = this.w;
    if (!fx || fx === 'none' || m.boxer) return;
    if (fx === 'fire') { m.burn = { t: 3, next: 0.6, dmg: Math.max(2, dmg * 0.2), by: h }; return; }
    if (fx === 'ice' && Math.random() < 0.35 && m.alive) m.frozenT = Math.max(m.frozenT || 0, 1.8);
    if (fx === 'life') h.hp = Math.min(h.maxHp, h.hp + Math.min(6, dmg * 0.12));
    if (fx === 'lightning') {
      const near = w.mobs.filter((o) => o !== m && o.alive && !o.boxer && Math.hypot(o.x - m.x, o.z - m.z) < 5).slice(0, 2);
      for (const o of near) { w.emit('forgeFx', { effect: fx, at: { x: o.x, z: o.z } }); w.hurtMob(o, dmg * 0.4, h, 1); }
    }
    w.emit('forgeFx', { effect: fx, at: { x: m.x, z: m.z } });
  }

  save() { return { visited: this.visited, at: this.spot, weapons: this.weapons.map((d) => ({ ...d })) }; }
  load(s) {
    if (!s) return;
    this.visited = !!s.visited;
    if (s.at && Number.isFinite(s.at.x) && Number.isFinite(s.at.z)) this.savedAt = { x: s.at.x, z: s.at.z };
    for (const x of (Array.isArray(s.weapons) ? s.weapons : []).slice(0, WEAPONS_MAX)) {
      const d = cleanDesign(x);
      if (!d || !/^my-\d{1,6}$/.test(x.id) || FORGED[x.id]) continue;
      d.id = x.id;
      this.weapons.push(d);
      this.register(d);
    }
  }
}
