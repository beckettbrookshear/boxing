// Mines in Mega Mix: a rocky mountain with a tunnel dug into it, and a quarry
// yard in front, full of ore rocks. Hit a rock (A / J, any weapon or your fists)
// until it breaks: its ore goes into your bag (game/ranch.js GOODS), to sell in
// town or to feed your forge (it needs iron ore and coal to make tools). The
// best ore is deep in the tunnel, and the farther a mine is from home, the
// better its ore. Broken rocks grow back after a while.
//
// The mines themselves are areas in game/world.js ISLANDS (`mine: { ores, deep }`),
// so the map, the trees and the war zones all keep clear of them.
// Pure game logic; render/mine.js draws it.
import { ISLANDS, LAND_Y } from './world.js';
import { GOODS } from './ranch.js';

// How many hits each ore takes, how much it gives, and its rock's color
// (render/mine.js). The goods themselves (name, icon, price) are in GOODS.
export const ORES = {
  coal: { hits: 3, give: [2, 3], color: 0x2a2a30 },
  iron: { hits: 4, give: [1, 2], color: 0xc8743a },
  gold: { hits: 5, give: [1, 2], color: 0xffcc22 },
  gem:  { hits: 6, give: [1, 1], color: 0x50e0ff },
};

// The tunnel: TUNNEL_W wide, from the mine's middle back TUNNEL_D meters into
// the mountain (toward -z; the mountain sits behind it, see world.js).
export const TUNNEL_W = 4, TUNNEL_D = 9.5, TUNNEL_H = 3.2, WALL = 1.6;
const ROCK_R = 0.6;
const REGROW = [75, 120];             // seconds before a broken rock is back
import { FORGED } from './forged.js';
const HEAVY = new Set(['hammer', 'axe']);   // these break rock faster

function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

export class Mines {
  constructor(world) {
    this.w = world;
    this.list = ISLANDS.filter((is) => is.mine);
    this.rocks = [];
    this.where = new Map();   // hero -> id of the mine they're in (for the "welcome" tip)
    this.list.forEach((m, mi) => {
      const rnd = seeded(7919 * (mi + 1));
      const pick = () => m.mine.ores[Math.floor(rnd() * m.mine.ores.length)];
      // In the tunnel: the mine's best ore, two on each side
      for (const dz of [-3, -7.3]) for (const side of [-1, 1]) {
        this.addRock(m, m.x + side * (TUNNEL_W / 2 - ROCK_R - 0.05), m.z + dz, m.mine.deep, rnd);
      }
      // The quarry yard in front: whatever this mine has, scattered about,
      // with the way out of the tunnel (where the rails run) kept clear
      let tries = 0;
      while (this.rocks.filter((r) => r.mine === m.id).length < 14 && tries++ < 200) {
        const a = rnd() * Math.PI, d = 5 + rnd() * 12;
        const x = m.x + Math.cos(a) * d * 1.2, z = m.z + 3 + Math.sin(a) * d;
        if (Math.abs(x - m.x) < 2.2) continue;
        if (this.rocks.some((r) => Math.hypot(r.x - x, r.z - z) < 2.6)) continue;
        this.addRock(m, x, z, pick(), rnd);
      }
      // The tunnel's walls and the back wall (boxes you can't walk through)
      const half = TUNNEL_W / 2 + WALL / 2;
      for (const box of [
        { x: m.x - half, z: m.z - TUNNEL_D / 2, w: WALL, d: TUNNEL_D },
        { x: m.x + half, z: m.z - TUNNEL_D / 2, w: WALL, d: TUNNEL_D },
        { x: m.x, z: m.z - TUNNEL_D - 0.5, w: TUNNEL_W + WALL * 2, d: 1 },
      ]) world.solids.push({ ...box, box: true, r: Math.hypot(box.w, box.d) / 2 });
    });
  }

  addRock(m, x, z, ore, rnd) {
    const solid = { x, z, r: ROCK_R };
    this.w.solids.push(solid);
    this.rocks.push({ id: this.w.nextId++, mine: m.id, x, z, y: LAND_Y, ore, hp: ORES[ore].hits, regrowT: 0,
      solid, spin: rnd() * Math.PI * 2, size: 0.9 + rnd() * 0.3, shakeT: 0 });
  }

  // The mine at a spot (in its yard or tunnel), or null
  at(x, z) {
    return this.list.find((m) => Math.hypot(x - m.x, z - m.z) < m.r * 0.7) || null;
  }

  // Inside a mine's tunnel (render/mine.js hides its roof for the
  // over-the-shoulder camera)
  inTunnel(m, x, z) {
    return Math.abs(x - m.x) < TUNNEL_W / 2 + 0.2 && z < m.z + 0.3 && z > m.z - TUNNEL_D - 0.2;
  }

  // A swing at whatever's in front of hero h (world.js swing). Hits the
  // nearest whole rock in reach; returns 1 if it hit one.
  swing(h, reach, big, weapon) {
    let best = null, bd = Infinity;
    for (const r of this.rocks) {
      if (r.hp <= 0) continue;
      const dx = r.x - h.x, dz = r.z - h.z;
      if (Math.abs(dx) > reach + 2 || Math.abs(dz) > reach + 2) continue;
      const d = Math.hypot(dx, dz) - ROCK_R;
      if (d > reach + 0.3) continue;
      const off = Math.abs(Math.atan2(Math.sin(Math.atan2(dz, dx) - h.face), Math.cos(Math.atan2(dz, dx) - h.face)));
      if (off > 1.0 && d > 0.25) continue;
      if (d < bd) { bd = d; best = r; }
    }
    if (!best) return 0;
    const dmg = 1 + (big ? 1 : 0) + (HEAVY.has(FORGED[weapon] ? FORGED[weapon].type : weapon) ? 1 : 0);
    best.hp = Math.max(0, best.hp - dmg);
    best.shakeT = 0.25;
    this.w.emit('mineHit', { hero: h, rock: best, broke: best.hp <= 0 });
    if (best.hp <= 0) this.breakRock(h, best);
    return 1;
  }

  breakRock(h, r) {
    const o = ORES[r.ore], n = o.give[0] + Math.floor(Math.random() * (o.give[1] - o.give[0] + 1));
    const bag = this.w.ranch.bag;
    bag[r.ore] = (bag[r.ore] || 0) + n;
    r.regrowT = REGROW[0] + Math.random() * (REGROW[1] - REGROW[0]);
    r.solid.r = 0;   // the rubble left behind doesn't block you
    this.w.emit('harvest', { hero: h, n, good: GOODS[r.ore], kind: r.ore, mined: true });
  }

  update(dt) {
    for (const r of this.rocks) {
      r.shakeT = Math.max(0, r.shakeT - dt);
      if (r.hp > 0) continue;
      r.regrowT -= dt;
      // Grows back only when nobody's standing on it
      if (r.regrowT <= 0 && !this.w.heroes.some((h) => Math.hypot(h.x - r.x, h.z - r.z) < ROCK_R + 0.6)) {
        r.hp = ORES[r.ore].hits;
        r.solid.r = ROCK_R;
      }
    }
    // A tip the first time you walk into each mine (each visit)
    for (const h of this.w.heroes) {
      const m = h.inJet || h.under || h.glide || !h.alive ? null : this.at(h.x, h.z);
      const was = this.where.get(h) || null;
      if (m && m.id !== was) this.w.emit('mineEnter', { hero: h, mine: m });
      this.where.set(h, m ? m.id : null);
    }
  }
}
