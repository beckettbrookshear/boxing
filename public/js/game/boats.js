// Boats in Mega Mix: buy one from a town's Boatwright (game/trade.js) and it
// waits at the nearest water: a lake, a river or the sea. Walk up to it and
// press Y to get in. Stick up / W goes, down brakes and reverses, left / right
// steers; look around with the right stick or mouse as usual. Boats go under
// bridges, up and down the rivers and out to sea (and to the islands). Press Y
// near the shore to climb out. Boats are yours to keep, as many as you like
// (up to MAX), separate from your plane: they stay where you leave them.
//
// Pure game logic; render/world.js draws them.
import { groundAt, LAND_Y, WORLD_R } from './world.js';

export const BOATS = {
  rowboat:   { name: 'Rowboat', icon: '🚣', price: 60, speed: 7, turn: 1.5, desc: 'Slow and steady: row along the rivers' },
  sailboat:  { name: 'Sailboat', icon: '⛵', price: 140, speed: 13, turn: 1.1, desc: 'Catch the wind: good for lakes and the open sea' },
  speedboat: { name: 'Speedboat', icon: '🚤', price: 240, speed: 24, turn: 1.9, desc: 'Zoom! The fastest thing on the water' },
};
const MAX = 8;
const USE_R = 3.5;            // how close to a boat to get in
const DECK = 0.35;            // how high you sit above the water

const wrap = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// Water a boat can be on: lakes, rivers, the sea, and under bridges
export const isWater = (x, z) => { const g = groundAt(x, z); return g.kind === 'sea' || !!g.bridge; };

export class Boats {
  constructor(world) {
    this.w = world;
    this.list = [];    // { id, kind, x, z, face, speed, rider }
  }

  // Bought from a boatwright: it waits at the water nearest to them
  buy(kind, from) {
    if (this.list.length >= MAX) return null;
    const spot = this.nearWater(from.x, from.z);
    if (!spot) return null;
    const b = { id: this.w.nextId++, kind, x: spot.x, z: spot.z, face: spot.face, speed: 0, rider: null };
    this.list.push(b);
    return b;
  }

  // The nearest water (with a little room around it) to a point, searching outward
  nearWater(x, z) {
    for (let r = 6; r < 700; r += 6) {
      const n = Math.max(12, Math.round(r / 3));
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        if (!isWater(px, pz)) continue;
        // Room to sit: water all round it, 2.5 m out
        if (![0, 1, 2, 3, 4, 5].every((i) => isWater(px + Math.cos(i * 1.05) * 2.5, pz + Math.sin(i * 1.05) * 2.5))) continue;
        return { x: px, z: pz, face: a };   // pointing away from the shore
      }
    }
    return null;
  }

  // On foot, near a boat with nobody in it: what Y would do
  useNear(h) {
    let best = null, bd = USE_R;
    for (const b of this.list) {
      const d = Math.hypot(b.x - h.x, b.z - h.z);
      if (!b.rider && d < bd) { bd = d; best = b; }
    }
    return best ? { kind: 'boat', boat: best, x: best.x, z: best.z, label: `${BOATS[best.kind].icon} Get in the ${BOATS[best.kind].name}` } : null;
  }

  board(h, b) {
    if (b.rider) return;
    b.rider = h.id;
    b.speed = 0;
    h.inBoat = b;
    h.x = b.x; h.z = b.z; h.elev = DECK - LAND_Y;
    h.face = b.face; h.pitch = 0;
    h.placing = null;
    this.w.emit('boatIn', { hero: h, boat: b, def: BOATS[b.kind] });
  }

  // Climb out onto the nearest bit of shore (or say it's too far)
  getOut(h) {
    const b = h.inBoat;
    for (const d of [2, 3, 4, 5]) {
      for (let k = 0; k < 16; k++) {
        const a = b.face + (k / 16) * Math.PI * 2, x = b.x + Math.cos(a) * d, z = b.z + Math.sin(a) * d;
        if (groundAt(x, z).kind !== 'land' || groundAt(x, z).bridge || this.w.blocked(x, z, h.r)) continue;
        b.rider = null; b.speed = 0;
        h.inBoat = null;
        h.x = x; h.z = z; h.elev = 0;
        h.face = a;
        this.w.emit('boatOut', { hero: h, boat: b });
        return true;
      }
    }
    this.w.emit('nope', { why: 'build', text: 'Too far from the shore', hero: h });
    return false;
  }

  // Steering a boat (instead of walking), every frame
  sail(h, s, dt) {
    const b = h.inBoat, B = BOATS[b.kind], w = this.w;
    h.hurtT = Math.max(0, h.hurtT - dt);
    h.safeT = Math.max(0, h.safeT - dt);
    h.calmT += dt;
    if (h.hp < h.maxHp && h.calmT > 5) h.hp = Math.min(h.maxHp, h.hp + 5 * dt);
    const go = clamp(s.moveY || 0, -1, 1), steer = clamp(s.moveX || 0, -1, 1);
    const target = go >= 0 ? go * B.speed : go * B.speed * 0.4;
    b.speed += (target - b.speed) * (go ? 1.2 : 0.8) * dt;
    // Steering works better the faster you go (and turns you with the boat)
    const grip = clamp(Math.abs(b.speed) / 3, 0.25, 1) * Math.sign(b.speed || 1);
    const turn = steer * B.turn * grip * dt;
    b.face = wrap(b.face + turn);
    w.lookAround(h, { ...s, tank: false }, dt);
    h.face = wrap(h.face + turn);
    const nx = b.x + Math.cos(b.face) * b.speed * dt, nz = b.z + Math.sin(b.face) * b.speed * dt;
    // Keep the bow off the shore (a little room ahead), and inside the world
    const ahead = Math.sign(b.speed || 1) * 1.6;
    const ok = isWater(nx, nz) && isWater(nx + Math.cos(b.face) * ahead, nz + Math.sin(b.face) * ahead) && Math.hypot(nx, nz) < WORLD_R;
    if (ok) { b.x = nx; b.z = nz; }
    else { if (Math.abs(b.speed) > 6) w.emit('bump', { hero: h }); b.speed *= -0.2; }
    h.x = b.x; h.z = b.z; h.elev = DECK - LAND_Y;
    h.moving = false;
    // Near the shore: Y climbs out
    h.use = this.nearShore(b) ? { kind: 'boatOut', x: b.x, z: b.z, label: '🏝️ Climb out onto the shore' } : null;
    if (s.upper) { if (h.use) this.getOut(h); else w.emit('nope', { why: 'build', text: 'Too far from the shore', hero: h }); }
  }

  nearShore(b) {
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      for (const d of [2.5, 4.5]) { const g = groundAt(b.x + Math.cos(a) * d, b.z + Math.sin(a) * d); if (g.kind === 'land' && !g.bridge) return true; }
    }
    return false;
  }

  // ---------------------------------------------------------------- saving (game/save.js)
  save() { return this.list.map((b) => ({ kind: b.kind, x: Math.round(b.x * 10) / 10, z: Math.round(b.z * 10) / 10, face: Math.round(b.face * 100) / 100 })); }
  load(list) {
    this.list = [];
    for (const d of list || []) if (BOATS[d.kind] && isWater(d.x, d.z)) this.list.push({ id: this.w.nextId++, kind: d.kind, x: d.x, z: d.z, face: d.face || 0, speed: 0, rider: null });
  }
}
