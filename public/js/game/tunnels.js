// Tunnels in Mega Mix: grab the 🪏 shovel leaning by your front door, then
// dig down anywhere on open flat land (Y). Underground you walk only where
// you've dug: A digs the wall you're facing (two hits a block), and every new
// block might turn up buried coins or ore. Y on a ladder climbs out; Y anywhere
// else digs a new way up to the surface (if there's open land above).
// The Excavator (a vehicle from the garage) digs much faster: every scoop
// digs open pits up top, deeper each scoop (digPit), and carves out 3 × 3
// rooms down in the tunnels (scoop / scoopHit).
// It can also drive down into the tunnels (X / L) and carve them out wide as
// it goes; you can get out down there and climb back in (excavatorDown / Up).
// The ⚒️ jackhammer (leaning on the other side of the front door) drills
// much faster: hold A and it rattles through two blocks at a time, in a
// fraction of a second. Underground, B swaps between it and the shovel.
// Every ladder is also a 🌀 warp point: at one (underground, or by its hole
// up top), X / L opens a list of your other tunnel exits (worldui.js
// openWarp): pick one and you're whisked there, however far away.
//
// The tunnels are a grid of CELL-sized blocks. They're drawn deep under the
// map (h.elev = UNDER), straight below where you dug, so nothing from the
// surface gets in the way (render/tunnels.js). Nobody can hurt you down there.
// Pure game logic; world.js calls surfaceUse / act on foot and updateUnder
// while you're underground. Kept in your saved game (save / load).
import { LAND_Y, HOME, ISLANDS, PITS, groundAt, insideHome } from './world.js';
import { GOODS } from './ranch.js';

export const CELL = 3.5;              // one block of tunnel (m)
const OLD_CELL = 2.5;                 // block size in saves from before the tunnels got bigger
export const UNDER = -42;             // h.elev underground: the tunnel floor is LAND_Y + UNDER
export const TUNNEL_H = 4.5;          // floor to ceiling (room for the excavator's arm)
const HITS = 2;                       // shovel hits to dig out a block
const DIG_CD = 0.32, REACH = 2.3, SPEED = 4.4, R = 0.38;
const JACK_HITS = 2, JACK_CD = 0.08;   // the jackhammer: quick little hits (hold A), two blocks deep
export const SCOOP_T = 0.5;           // one swing of the excavator's arm (s): quick, so it digs fast
const SCOOP_REACH = 5.2;
// Up top: each scoop digs the open-pit mine this much deeper, down to PIT_MAX
export const PIT_STEP = 1.5, PIT_MAX = 24;
// A ☢️ mining nuke (game/ranch.js) blows a crater this deep in the middle, NUKE_R cells across each way
export const NUKE_MAX = 60, NUKE_R = 6;
// The open-pit mine's ores, by depth (m): [what, chance] for each roll
const MINE_ORES = [
  { to: 4.5, ores: [['coal', 0.45], ['copper', 0.25], ['iron', 0.12]] },
  { to: 10.5, ores: [['coal', 0.3], ['copper', 0.18], ['iron', 0.25], ['silver', 0.12], ['gold', 0.05]] },
  { to: 16.5, ores: [['coal', 0.15], ['iron', 0.25], ['silver', 0.2], ['gold', 0.15], ['gem', 0.08]] },
  { to: 99, ores: [['coal', 0.08], ['iron', 0.15], ['silver', 0.2], ['gold', 0.25], ['gem', 0.15], ['diamond', 0.08]] },
];
// Digging a room deeper underground (X on foot, or the excavator's bucket on
// ground that's already dug): its floor goes down DEEP_STEP a time, to DEEP_MAX
export const DEEP_STEP = 1.5, DEEP_MAX = 6;
const CRAFT_GEAR = 0.5, DIGGER_R = 1.3;   // the excavator: height of its middle (world.js CRAFT.digger.gear) and half its size
              // how far in front of the excavator its bucket digs (m)
// What a new block might hold (chance, what)
const FINDS = [[0.10, 'coins'], [0.07, 'coal'], [0.05, 'iron'], [0.02, 'gold'], [0.008, 'gem']];

const key = (i, j) => i + ',' + j;
const cellOf = (v) => Math.floor(v / CELL);
export const cellCenter = (i) => (i + 0.5) * CELL;

export class Tunnels {
  constructor(w) {
    this.w = w;
    this.cells = new Map();        // "i,j" -> { i, j, hole }: dug blocks (hole: a ladder up to the surface)
    this.pits = new Map();         // "i,j" -> { i, j, d }: open pits up top, d meters deep
    PITS.at = (x, z) => { const d = this.pitDepthAt(x, z); return d ? { h: LAND_Y - d, kind: 'land', island: null, pit: true } : null; };
    this.progress = new Map();     // "i,j" -> hits so far on a block not dug out yet
    this.version = 0;              // goes up whenever the tunnels change (render/tunnels.js rebuilds)
    this.hasShovel = false;        // the whole team shares the one shovel
    this.shovel = { x: HOME.x + 3.2, z: HOME.z + HOME.d / 2 + 1.3 };   // leaning by the front door
    this.hasJack = false;          // the ⚒️ jackhammer, shared the same way
    this.jack = { x: HOME.x - 3.2, z: HOME.z + HOME.d / 2 + 1.3 };     // on the other side of the door
  }

  dug(i, j) { return this.cells.has(key(i, j)); }
  // What you dig with: the jackhammer once you have it (unless you swapped
  // back to the shovel with B), else the shovel
  toolOf(h) { return this.hasJack && (h.digWith !== 'shovel' || !this.hasShovel) ? 'jackhammer' : 'shovel'; }
  center(i) { return cellCenter(i); }

  // Something you built down here (game/ranch.js, `under`) that you can't
  // walk through, within r of (x, z); or null
  thingAt(x, z, r) {
    for (const t of this.w.ranch.things) {
      if (t.under && t.solid && Math.abs(x - t.x) < t.w / 2 + r && Math.abs(z - t.z) < t.d / 2 + r) return t;
    }
    return null;
  }
  // A built bed down here within reach
  bedNear(x, z) {
    return this.w.ranch.things.find((t) => t.under && t.type === 'bed' && Math.max(0, Math.abs(x - t.x) - t.w / 2) + Math.max(0, Math.abs(z - t.z) - t.d / 2) < 1.1) || null;
  }
  pitDepthAt(x, z) { if (!this.pits.size) return 0; const p = this.pits.get(key(cellOf(x), cellOf(z))); return p ? p.d : 0; }
  // How much lower than the usual tunnel floor a room's floor is (m)
  lowAt(x, z) { const c = this.cells.get(key(cellOf(x), cellOf(z))); return c ? c.low || 0 : 0; }
  cellAt(x, z) { return this.cells.get(key(cellOf(x), cellOf(z))) || null; }
  get holes() { return [...this.cells.values()].filter((c) => c.hole); }

  open(i, j, hole = false) {
    const k = key(i, j), c = this.cells.get(k);
    if (c) { if (hole && !c.hole) { c.hole = true; this.version++; } return c; }
    const n = { i, j, hole };
    this.cells.set(k, n);
    this.progress.delete(k);
    this.version++;
    return n;
  }

  // A ladder hole on the surface within reach of (x, z)
  holeNear(x, z, r = 2.8) {
    const ci = cellOf(x), cj = cellOf(z);
    let best = null, bd = r;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const c = this.cells.get(key(ci + a, cj + b));
      if (!c || !c.hole) continue;
      const d = Math.hypot(cellCenter(c.i) - x, cellCenter(c.j) - z);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }

  // Room for a hole up at the surface over block (i, j): open flat land,
  // not a bridge, not in or right by your house, nothing standing there
  canOpenUp(i, j) {
    const x = cellCenter(i), z = cellCenter(j), g = groundAt(x, z);
    if (g.kind !== 'land' || g.bridge || insideHome(x, z)) return false;
    if (Math.abs(x - HOME.x) < HOME.w / 2 + 1.5 && Math.abs(z - HOME.z) < HOME.d / 2 + 1.5) return false;
    if (this.pits.has(key(i, j))) return false;   // not in the bottom of a pit
    if (this.w.heist && this.w.heist.vaultAt(x, z)) return true;   // up into a bank vault, even close to its walls (game/heist.js)
    return !this.w.blocked(x, z, 0.6);
  }

  // Blocks under water can't be dug (they'd flood)
  canDigUnder(i, j) {
    return groundAt(cellCenter(i), cellCenter(j)).kind !== 'sea';
  }

  // ---------------------------------------------------------------- on the surface
  // Every frame on foot (world.js updateHero): pick up the shovel, and what Y
  // would do here (null if nothing). Other things to use take priority.
  surfaceUse(h) {
    if (!this.hasShovel && Math.hypot(this.shovel.x - h.x, this.shovel.z - h.z) < 1.4) {
      this.hasShovel = true;
      this.w.emit('shovel', { hero: h });
    }
    if (!this.hasJack && Math.hypot(this.jack.x - h.x, this.jack.z - h.z) < 1.4) {
      this.hasJack = true;
      this.w.heroes.forEach((o) => { o.digWith = 'jackhammer'; });
      this.w.emit('jackhammer', { hero: h });
    }
    const hole = this.holeNear(h.x, h.z);
    if (hole) return { kind: 'tunnelDown', cell: hole, x: cellCenter(hole.i), z: cellCenter(hole.j), label: '🪜 Climb down into your tunnel', warp: this.warpInfo(hole) };
    if (!(this.hasShovel || this.hasJack) || h.moving) return null;
    const i = cellOf(h.x), j = cellOf(h.z);
    if (!this.canOpenUp(i, j) && !h.jail) return null;   // (in a jail cell: dig your way out, even by the bars; game/heist.js)
    return { kind: 'digDown', i, j, x: h.x, z: h.z, label: this.toolOf(h) === 'jackhammer' ? '⚒️ Drill a tunnel down here' : '🪏 Dig a tunnel down here' };
  }

  act(h, use) {
    if (use.kind === 'tunnelDown') { this.enter(h, use.cell.i, use.cell.j); return; }
    const c = this.open(use.i, use.j, true);
    this.w.emit('dig', { hero: h, broke: true, down: true, at: { x: h.x, y: LAND_Y + 0.3, z: h.z } });
    this.enter(h, c.i, c.j);
  }

  enter(h, i, j) {
    if (h.placing) this.w.ranch.stopPlacing(h);
    Object.assign(h, { under: true, elev: UNDER, x: cellCenter(i), z: cellCenter(j), use: null, scope: null, rollT: 0, moving: false });
    this.w.emit('tunnelIn', { hero: h });
  }

  leave(h) {
    const c = this.cellAt(h.x, h.z);
    Object.assign(h, { under: false, elev: 0, use: null, moving: false });
    if (c) { h.x = cellCenter(c.i); h.z = cellCenter(c.j); }
    this.w.emit('tunnelOut', { hero: h });
  }

  // ---------------------------------------------------------------- underground
  // You fit wherever all four corners of you are in dug blocks
  free(x, z) {
    return this.dug(cellOf(x - R), cellOf(z - R)) && this.dug(cellOf(x + R), cellOf(z - R))
      && this.dug(cellOf(x - R), cellOf(z + R)) && this.dug(cellOf(x + R), cellOf(z + R));
  }

  updateUnder(h, s, dt) {
    const w = this.w;
    h.safeT = Math.max(h.safeT, 0.2);              // nothing can reach you down here
    h.hurtT = Math.max(0, h.hurtT - dt);
    h.calmT += dt;
    if (h.hp < h.maxHp) h.hp = Math.min(h.maxHp, h.hp + 5 * dt);
    h.attackCD -= dt;
    h.swingT = Math.max(0, h.swingT - dt);
    h.drillT = Math.max(0, (h.drillT || 0) - dt);
    h.digTool = this.toolOf(h);   // shown in your hands (render/world.js, dungeon.js)
    w.lookAround(h, s, dt);
    const d = w.walkDir(h, s), ox = h.x, oz = h.z;
    // Building down here (game/ranch.js): View / C opens the menu; while
    // placing, A places and B stops (instead of digging)
    const building = w.ranch.handle(h, s);
    if (Math.hypot(d.x, d.z) > 0.15) {
      const nx = h.x + d.x * SPEED * dt, nz = h.z + d.z * SPEED * dt;
      // (if you're somehow already inside something, you can still walk out)
      const ok = (x, z) => this.free(x, z) && (!this.thingAt(x, z, R) || !!this.thingAt(h.x, h.z, R));
      if (ok(nx, h.z)) h.x = nx;
      if (ok(h.x, nz)) h.z = nz;
    }
    const moved = Math.hypot(h.x - ox, h.z - oz);
    h.moving = moved > 0.002;
    h.walk += moved * 2.2;

    // B: swap between the jackhammer and the shovel
    if (!building && s.cross && this.hasJack && this.hasShovel) {
      h.digWith = h.digTool === 'jackhammer' ? 'shovel' : 'jackhammer';
      h.digTool = this.toolOf(h);
      w.emit('digTool', { hero: h, tool: h.digTool });
    }
    if (!building && (s.fireHeld || s.jab) && h.attackCD <= 0) this.dig(h);
    // Down and up the steps between deeper and shallower rooms
    h.elev += (UNDER - this.lowAt(h.x, h.z) - h.elev) * Math.min(1, 10 * dt);
    // X (away from a ladder): dig the floor you're standing on deeper
    if (!building && s.hook && h.attackCD <= 0) { const here = this.cellAt(h.x, h.z); if (here && !here.hole) this.digDeeper(h, here); }

    // Y: up the ladder, or dig a new way up
    // (the prompt floats just ahead of you)
    const c = this.cellAt(h.x, h.z), y = LAND_Y + UNDER + 1.6, px = h.x + Math.cos(h.face) * 1.2, pz = h.z + Math.sin(h.face) * 1.2;
    h.use = null;
    const j = w.jets[h.index];
    const ride = j && j.alive && j.under && Math.hypot(j.x - h.x, j.z - h.z) < 4.2;
    if (ride && !(c && c.hole)) h.use = { kind: 'ride', x: j.x, y: y + 1.4, z: j.z, label: '🚜 Drive the excavator' };
    else if (c && c.hole) {
      h.use = { kind: 'tunnelUp', x: px, y, z: pz, label: '🪜 Climb the ladder out' };
      // Warp: pick another tunnel exit to go to (X / L)
      h.use.warp = this.warpInfo(c);
      if (s.hook) { this.chooseWarp(h, c); return; }
    }
    else if (c && this.canOpenUp(c.i, c.j)) h.use = { kind: 'digUp', x: px, y, z: pz, label: h.digTool === 'jackhammer' ? '⚒️ Drill up to the surface here' : '🪏 Dig up to the surface here' };
    // A bed you built down here
    const bed = !ride && this.bedNear(h.x, h.z);
    if (bed) h.use = { kind: 'sleep', x: bed.x, y, z: bed.z, label: w.isNight || w.sunHeight < 0.12 ? '🛏️ Sleep until morning' : '🛏️ Rest in bed' };
    if (!s.upper || !h.use) return;
    if (h.use.kind === 'sleep') { w.sleep(h); return; }
    if (h.use.kind === 'ride') { Object.assign(h, { under: false, elev: 0 }); w.board(); return; }
    if (h.use.kind === 'digUp') {
      this.open(c.i, c.j, true);
      w.emit('dig', { hero: h, broke: true, up: true, at: { x: h.x, y: LAND_Y + 0.3, z: h.z } });
    }
    this.leave(h);
  }

  // A: dig into the wall you're facing (straight ahead, along the grid)
  dig(h) {
    const w = this.w, jack = this.toolOf(h) === 'jackhammer';
    if (jack) { h.attackCD = JACK_CD; h.drillT = 0.2; h.swingT = 0.07; }
    else { h.attackCD = DIG_CD; h.swingT = 0.28; }
    h.combo = (h.combo + 1) % 3;
    const c = Math.cos(h.face), s = Math.sin(h.face);
    let di = 0, dj = 0;
    if (Math.abs(c) >= Math.abs(s)) di = Math.sign(c) || 1; else dj = Math.sign(s) || 1;
    const ci = cellOf(h.x), cj = cellOf(h.z), i = ci + di, j = cj + dj;
    // How far the wall is from you
    const gap = di > 0 ? i * CELL - h.x : di < 0 ? h.x - ci * CELL : dj > 0 ? j * CELL - h.z : h.z - cj * CELL;
    if (this.dug(i, j) || gap > REACH) {
      // Nothing in reach: the shovel swings at the air; the jackhammer just buzzes
      if (jack) h.attackCD = 0.1; else w.emit('swing', { hero: h, weapon: 'shovel', big: false, hit: 0 });
      return;
    }
    if (!this.canDigUnder(i, j)) { w.emit('tunnelNope', { hero: h, text: '💧 Water up above! Dig another way' }); return; }
    const k = key(i, j), hits = (this.progress.get(k) || 0) + 1;
    const at = {
      x: di ? (di > 0 ? i * CELL : ci * CELL) : h.x,
      y: LAND_Y + UNDER + 1.1,
      z: dj ? (dj > 0 ? j * CELL : cj * CELL) : h.z,
    };
    const broke = hits >= (jack ? JACK_HITS : HITS);
    if (broke) {
      this.open(i, j); this.find(h);
      // The jackhammer punches on through the block behind it too
      if (jack && !this.dug(i + di, j + dj) && this.canDigUnder(i + di, j + dj)) { this.open(i + di, j + dj); this.find(h); }
    } else this.progress.set(k, hits);
    w.emit('dig', { hero: h, broke, at, jack });
  }

  // ---------------------------------------------------------------- warping
  // Every other tunnel exit you could warp to from ladder `from`, numbered
  // in the order you dug them: [{ cell, n, name, dist }]
  warpChoices(from) {
    const fx = cellCenter(from.i), fz = cellCenter(from.j);
    return this.holes.map((cell, k) => ({ cell, n: k + 1, name: this.placeName(cell), dist: Math.round(Math.hypot(cellCenter(cell.i) - fx, cellCenter(cell.j) - fz)) }))
      .filter((c) => c.cell !== from);
  }

  // X / L at a ladder: open the list of exits to pick from (main.js opens
  // the window on 'warpOpen'; picking one calls warp)
  chooseWarp(h, from) {
    if (!from || !this.warpChoices(from).length) { this.warp(h, null); return; }
    this.w.emit('warpOpen', { hero: h, from });
  }

  // "near Oakvale", or "300 m north" out in the countryside
  placeName(c) {
    const x = cellCenter(c.i), z = cellCenter(c.j);
    if (Math.hypot(x - HOME.x, z - HOME.z) < 60) return 'at home';
    let best = null, bd = Infinity;
    for (const is of ISLANDS) {
      const d = Math.hypot(x - is.x, z - is.z) - is.r;
      if (d < bd) { bd = d; best = is; }
    }
    if (best && bd < 120) return `near ${best.name}`;
    const dirs = ['east', 'southeast', 'south', 'southwest', 'west', 'northwest', 'north', 'northeast'];
    const a = Math.atan2(z - HOME.z, x - HOME.x);
    return `${Math.round(Math.hypot(x - HOME.x, z - HOME.z) / 10) * 10} m ${dirs[((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8]} of home`;
  }

  // What X / L does at a ladder: { from, label }
  warpInfo(c) {
    const n = this.warpChoices(c).length;
    if (!n) return { from: c, label: '🌀 To warp: dig another tunnel exit somewhere else' };
    return { from: c, label: n === 1 ? `🌀 Warp to your tunnel ${this.warpChoices(c)[0].name}` : `🌀 Warp: choose one of your ${n} other tunnel exits` };
  }

  // Where the excavator warps from (RS / U in it, world.js flyJet): the
  // tunnel exit it's parked at, or just where it is (it can warp from anywhere)
  excavatorSpot(j) {
    const i = cellOf(j.x), k = cellOf(j.z);
    return this.holes.find((c) => Math.abs(c.i - i) <= 1 && Math.abs(c.j - k) <= 1) || { i, j: k, here: true };
  }

  // Off to another ladder: underground you land at the bottom of it, up top
  // next to the hole
  warp(h, to) {
    if (!to) { this.w.emit('tunnelNope', { hero: h, text: this.holes.length ? '🌀 Only one tunnel exit: dig another one somewhere else to warp there' : '🌀 No tunnel exits yet: press X to drive down and make one' }); return; }
    const j = this.w.jet;
    if (h.inJet && j && j.craft === 'digger') { this.warpExcavator(h, j, to); return; }
    const y = h.under ? LAND_Y + UNDER + 1 : LAND_Y + 1;
    const from = { x: h.x, y, z: h.z };
    h.x = cellCenter(to.i); h.z = cellCenter(to.j);
    if (!h.under) { h.x += 1.3; h.z += 1.3; h.moving = false; }   // beside the hole, not in it
    h.use = null;
    this.w.emit('warp', { hero: h, from, at: { x: h.x, y, z: h.z }, where: this.placeName(to) });
  }

  // The excavator warps too, with you in it: down in the tunnels it comes out
  // at the foot of the ladder, up top it parks on open ground beside the hole
  warpExcavator(h, j, to) {
    const cx = cellCenter(to.i), cz = cellCenter(to.j), w = this.w;
    const from = { x: j.x, y: j.y + 1, z: j.z };
    if (j.under) {
      Object.assign(j, { x: cx, z: cz, y: LAND_Y + UNDER + CRAFT_GEAR });
    } else {
      // The first spot round the hole that's clear for the machine (not in the hole itself)
      const spots = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => [cx + Math.cos(n * Math.PI / 4 + 0.6) * 4.6, cz + Math.sin(n * Math.PI / 4 + 0.6) * 4.6]);
      const [x, z] = spots.find(([x, z]) => !w.blocked(x, z, DIGGER_R) && !this.holes.some((c) => c.i === cellOf(x) && c.j === cellOf(z))) || spots[0];
      Object.assign(j, { x, z, y: groundAt(x, z).h + CRAFT_GEAR, yaw: Math.atan2(cx - x, cz - z) + Math.PI });   // facing away from the hole
    }
    Object.assign(j, { speed: 0, vel: { x: 0, y: 0, z: 0 } });
    h.x = j.x; h.z = j.z; h.use = null;
    w.emit('warp', { hero: h, from, at: { x: j.x, y: j.y + 1, z: j.z }, where: this.placeName(to), digger: true });
  }

  // ---------------------------------------------------------------- the excavator
  // A / J in the excavator (world.js CRAFT.digger) starts a scoop; partway
  // through, the bucket bites (scoopHit): a hole with a ladder just in front
  // of the machine, and a 3 × 3 room of tunnel dug out under it.
  scoop(h, j) {
    if (j.scoopT > 0) return;
    j.scoopT = SCOOP_T;
    j.scoopDue = true;
    this.w.emit('scoop', { hero: h });
  }

  scoopHit(h, j) {
    const x = j.x + Math.sin(j.yaw) * SCOOP_REACH, z = j.z + Math.cos(j.yaw) * SCOOP_REACH;
    const i = cellOf(x), k = cellOf(z);
    if (j.under) {
      // Down in the tunnels: carve out a 3 × 3 room ahead (no hole up)
      let fresh = 0;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
        if (this.dug(i + a, k + b) || !this.canDigUnder(i + a, k + b)) continue;
        this.open(i + a, k + b);
        fresh++;
      }
      if (!fresh && !this.canDigUnder(i, k)) this.w.emit('tunnelNope', { hero: h, text: '💧 Water up above! Dig another way' });
      // Already dug out ahead: the bucket digs the floor there deeper instead
      if (!fresh && this.dug(i, k)) {
        let deeper = 0;
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
          const c = this.cells.get(key(i + a, k + b));
          if (c && this.lower(c)) deeper++;
        }
        if (deeper) { this.find(h); this.w.emit('dig', { hero: h, broke: true, scoop: true, at: { x, y: LAND_Y + UNDER - this.lowAt(x, z) + 0.6, z } }); }
        else this.w.emit('tunnelNope', { hero: h, text: 'As deep as you can dig here' });
        return;
      }
      if (fresh) { this.find(h); this.w.emit('dig', { hero: h, broke: true, scoop: true, at: { x, y: LAND_Y + UNDER + 0.6, z } }); }
      return;
    }
    this.digPit(h, i, k);
  }

  // A room's floor one step deeper, if it can go: not under a ladder, not
  // past DEEP_MAX, and nothing you built standing in it
  lower(c) {
    const low = c.low || 0;
    if (c.hole || low >= DEEP_MAX) return false;
    const x0 = c.i * CELL, z0 = c.j * CELL;
    if (this.w.ranch.things.some((t) => t.under && t.x + t.w / 2 > x0 && t.x - t.w / 2 < x0 + CELL && t.z + t.d / 2 > z0 && t.z - t.d / 2 < z0 + CELL)) return false;
    c.low = Math.min(DEEP_MAX, low + DEEP_STEP);
    this.version++;
    return true;
  }

  // On foot, X: the shovel digs the floor under you (two hits a step)
  digDeeper(h, c) {
    const jack = this.toolOf(h) === 'jackhammer';
    if (jack) { h.attackCD = JACK_CD * 2; h.drillT = 0.2; h.swingT = 0.07; }
    else { h.attackCD = DIG_CD; h.swingT = 0.25; }
    const k = 'v' + key(c.i, c.j), hits = (this.progress.get(k) || 0) + 1;
    const at = { x: h.x + Math.cos(h.face) * 0.5, y: LAND_Y + UNDER - (c.low || 0) + 0.1, z: h.z + Math.sin(h.face) * 0.5 };
    if ((c.low || 0) >= DEEP_MAX) { this.w.emit('tunnelNope', { hero: h, text: 'You can\'t dig any deeper here' }); return; }
    if (hits < (jack ? JACK_HITS : HITS)) { this.progress.set(k, hits); this.w.emit('dig', { hero: h, broke: false, at, jack }); return; }
    this.progress.delete(k);
    if (!this.lower(c)) { this.w.emit('tunnelNope', { hero: h, text: 'Move what you built here first' }); return; }
    this.find(h);
    this.w.emit('dig', { hero: h, broke: true, deeper: true, at, jack });
  }

  // Up top, the bucket digs out an open-pit mine: the 3 × 3 blocks of
  // ground ahead, each one PIT_STEP deeper (to the level just below the
  // middle one, so the floor evens out and the sides step down in benches),
  // down to PIT_MAX. Every scoop brings up ore: the deeper, the better.
  digPit(h, i, k) {
    const mid = this.pits.get(key(i, k)), target = Math.min(PIT_MAX, (mid ? mid.d : 0) + PIT_STEP);
    if (mid && mid.d >= PIT_MAX) { this.w.emit('tunnelNope', { hero: h, text: 'The mine is as deep as it goes here' }); return; }
    let dug = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const ci = i + a, cj = k + b, kk = key(ci, cj), p = this.pits.get(kk);
      if (p) { const d = Math.min(target, p.d + PIT_STEP); if (d > p.d) { p.d = d; dug++; } continue; }
      if (!this.canOpenUp(ci, cj) || (this.cells.get(kk) || {}).hole) continue;
      this.pits.set(kk, { i: ci, j: cj, d: Math.min(target, PIT_STEP) });
      dug++;
    }
    if (!dug) { this.w.emit('tunnelNope', { hero: h, text: 'Can\'t dig there: find open flat ground' }); return; }
    this.version++;
    this.mineFind(h, target, dug);
    this.w.emit('dig', { hero: h, broke: true, scoop: true, pit: true, at: { x: cellCenter(i), y: LAND_Y - target + 1.9, z: cellCenter(k) } });
  }

  // A blasting charge going off at (x, z) (game/ranch.js): a round crater
  // five blocks across, 3 m deeper (or the mine floor there 3 m deeper),
  // with ore thrown up and anyone close knocked back
  blast(x, z, h) {
    const i = cellOf(x), k = cellOf(z), w = this.w;
    let dug = 0, deepest = 0;
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
      if (Math.abs(a) + Math.abs(b) > 3) continue;   // round-ish
      const ci = i + a, cj = k + b, kk = key(ci, cj), p = this.pits.get(kk);
      const more = Math.abs(a) + Math.abs(b) <= 1 ? 2 * PIT_STEP : PIT_STEP;   // deepest in the middle
      if (p) { const d = Math.min(PIT_MAX, p.d + more); if (d > p.d) { p.d = d; dug++; } deepest = Math.max(deepest, p.d); continue; }
      if (!this.canOpenUp(ci, cj) || (this.cells.get(kk) || {}).hole) continue;
      this.pits.set(kk, { i: ci, j: cj, d: more });
      deepest = Math.max(deepest, more);
      dug++;
    }
    if (dug) { this.version++; this.mineFind(h, deepest, dug * 2); }
    // Knocked back (not hurt: it's your own charge)
    for (const o of w.heroes) {
      const dx = o.x - x, dz = o.z - z, d = Math.hypot(dx, dz);
      if (o.under || o.inJet || d > 9) continue;
      const push = (9 - d) * 0.6;
      if (d > 0.01 && !w.blocked(o.x + dx / d * push, o.z + dz / d * push, 0.4)) { o.x += dx / d * push; o.z += dz / d * push; }
    }
    w.emit('blast', { hero: h, at: { x, y: LAND_Y - this.pitDepthAt(x, z) + 1, z }, dug });
  }

  // A ☢️ mining nuke going off: a giant round crater, NUKE_MAX deep in the
  // middle and shallower out to the rim (never shallower than what's there),
  // a huge load of ore from the deepest rock, everyone blown back out of it
  // (it's yours: no harm done), and any monsters nearby gone
  nuke(x, z, h) {
    const i0 = cellOf(x), k0 = cellOf(z), w = this.w, R = NUKE_R;
    let dug = 0, deepest = 0;
    for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) {
      const dist = Math.hypot(a, b);
      if (dist > R + 0.3) continue;
      const ci = i0 + a, cj = k0 + b, kk = key(ci, cj), p = this.pits.get(kk);
      const want = Math.min(NUKE_MAX, Math.max(PIT_STEP, Math.round(NUKE_MAX * (1 - (dist / (R + 0.6)) ** 2) / PIT_STEP) * PIT_STEP));
      if (p) { if (want > p.d) { p.d = want; dug++; } deepest = Math.max(deepest, p.d); continue; }
      if (!this.canOpenUp(ci, cj) || (this.cells.get(kk) || {}).hole) continue;
      this.pits.set(kk, { i: ci, j: cj, d: want });
      deepest = Math.max(deepest, want);
      dug++;
    }
    if (dug) { this.version++; this.mineFind(h, deepest, dug * 2, '☢️ NUKED'); }
    const rim = (R + 1.5) * CELL;
    for (const o of w.heroes) {
      const dx = o.x - x, dz = o.z - z, d = Math.hypot(dx, dz);
      if (o.under || o.inJet || d > rim + 15) continue;
      const ux = d > 0.01 ? dx / d : 1, uz = d > 0.01 ? dz / d : 0;
      for (let to = Math.max(d, rim); to < rim + 30; to += 2) {   // out past the rim, wherever there's room
        if (!w.blocked(x + ux * to, z + uz * to, 0.4)) { o.x = x + ux * to; o.z = z + uz * to; break; }
      }
    }
    for (const m of w.mobs || []) if (m.alive && !m.gone && Math.hypot(m.x - x, m.z - z) < rim + 25) m.gone = true;
    w.emit('nuke', { hero: h, at: { x, y: LAND_Y - this.pitDepthAt(x, z) + 1, z }, dug, r: rim });
  }

  // A 💣 blasting charge set down in the tunnels (game/ranch.js): blows out
  // a big round room around it (not under water), throws up ore, and knocks
  // anyone nearby back along the tunnel (it's your own charge: no harm done)
  blastUnder(x, z, h) {
    const i = cellOf(x), k = cellOf(z), w = this.w;
    let dug = 0;
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
      if (Math.abs(a) + Math.abs(b) > 3 || this.dug(i + a, k + b) || !this.canDigUnder(i + a, k + b)) continue;
      this.open(i + a, k + b);
      dug++;
    }
    if (dug) this.mineFind(h, 12, dug * 2, '💣 BLASTED OUT');
    for (const o of w.heroes) {
      const dx = o.x - x, dz = o.z - z, d = Math.hypot(dx, dz);
      if (!o.under || d > 9) continue;
      const push = (9 - d) * 0.6;
      for (let f = 1; f > 0.05 && d > 0.01; f -= 0.1) {   // as far as the tunnel lets you go
        const nx = o.x + dx / d * push * f, nz = o.z + dz / d * push * f;
        if (this.free(nx, nz) && !this.thingAt(nx, nz, R)) { o.x = nx; o.z = nz; break; }
      }
    }
    w.emit('blast', { hero: h, at: { x, y: LAND_Y + UNDER - this.lowAt(x, z) + 1, z }, dug, under: true });
  }

  // What a scoop of the mine brings up, by how deep it is: coal and copper
  // near the top, then iron and silver, gold and gems, diamonds at the bottom
  mineFind(h, depth, dug, where = null) {
    const band = MINE_ORES.find((b) => depth <= b.to) || MINE_ORES[MINE_ORES.length - 1];
    const got = {}, bag = this.w.ranch.bag;
    for (let n = 1 + Math.floor(dug / 3); n > 0; n--) {
      let r = Math.random();
      for (const [what, p] of band.ores) { if (r < p) { got[what] = (got[what] || 0) + 1; break; } r -= p; }
    }
    const list = Object.entries(got);
    if (!list.length) return;
    for (const [k, n] of list) bag[k] = (bag[k] || 0) + n;
    this.w.emit('tunnelFind', { hero: h, text: (where || `⛏️ ${Math.round(depth)} M DOWN`) + ': ' + list.map(([k, n]) => `+${n} ${GOODS[k].icon}`).join(' ') });
  }


  // X / L in the excavator, stopped: down into the tunnels right here (it
  // digs a ramp: a hole with a ladder and a 3 × 3 room under it), or back up
  // to the surface (it digs a way out, if there's open land above)
  excavatorDownUp(h, j) {
    const i = cellOf(j.x), k = cellOf(j.z), gear = CRAFT_GEAR;
    if (!j.under) {
      if (!this.canOpenUp(i, k)) { this.w.emit('tunnelNope', { hero: h, text: 'Can\'t dig down here: find open flat ground' }); return; }
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (this.canDigUnder(i + a, k + b)) this.open(i + a, k + b);
      this.open(i, k, true);
      this.w.emit('dig', { hero: h, broke: true, down: true, at: { x: j.x, y: LAND_Y + 0.4, z: j.z } });
      Object.assign(j, { under: true, x: cellCenter(i), z: cellCenter(k), y: LAND_Y + UNDER + gear, speed: 0 });
      h.x = j.x; h.z = j.z;
      this.w.emit('tunnelIn', { hero: h, digger: true });
      return;
    }
    if (!this.canOpenUp(i, k)) { this.w.emit('tunnelNope', { hero: h, text: 'No way up here: drive under open flat land' }); return; }
    this.open(i, k, true);
    Object.assign(j, { under: false, x: cellCenter(i), z: cellCenter(k), speed: 0 });
    j.y = groundAt(j.x, j.z).h + gear;
    h.x = j.x; h.z = j.z;
    this.w.emit('dig', { hero: h, broke: true, up: true, at: { x: j.x, y: LAND_Y + 0.4, z: j.z } });
    this.w.emit('tunnelOut', { hero: h });
  }

  // Driving underground (world.js drive): the excavator fits where all of
  // it is in dug blocks
  roomFor(x, z) {
    const r = DIGGER_R;
    for (const a of [-r, 0, r]) for (const b of [-r, 0, r]) if (!this.dug(cellOf(x + a), cellOf(z + b))) return false;
    return !this.thingAt(x, z, r);   // and nothing you built in the way
  }

  // Getting out of the excavator underground: step out beside it
  exitExcavator(h, j) {
    const side = j.yaw + Math.PI / 2;
    const spots = [[Math.sin(side) * 2.2, Math.cos(side) * 2.2], [-Math.sin(side) * 2.2, -Math.cos(side) * 2.2], [-Math.sin(j.yaw) * 2.6, -Math.cos(j.yaw) * 2.6], [Math.sin(j.yaw) * 2.6, Math.cos(j.yaw) * 2.6], [0, 0]];
    const [dx, dz] = spots.find(([a, b]) => this.free(j.x + a, j.z + b)) || [0, 0];
    Object.assign(h, { x: j.x + dx, z: j.z + dz, inJet: false, inRocket: false, under: true, elev: UNDER, face: Math.atan2(dz, dx), pitch: 0, use: null });
    j.scope = null;
    j.engineOn = false;
    this.w.emit('getOut');
  }

  // Something buried in a block you just dug out?
  find(h) {
    let roll = Math.random();
    for (const [p, what] of FINDS) {
      if (roll >= p) { roll -= p; continue; }
      if (what === 'coins') {
        const n = 3 + Math.floor(Math.random() * 10);
        this.w.gold += n;
        this.w.emit('tunnelFind', { hero: h, text: `+${n} 🪙 BURIED COINS!` });
      } else {
        const bag = this.w.ranch.bag;
        bag[what] = (bag[what] || 0) + 1;
        this.w.emit('harvest', { hero: h, n: 1, good: GOODS[what], kind: what, mined: true });
      }
      return;
    }
  }

  // ---------------------------------------------------------------- saving
  save() {
    return { shovel: this.hasShovel, jack: this.hasJack, cell: CELL, cells: [...this.cells.values()].map((c) => (c.low ? [c.i, c.j, c.hole ? 1 : 0, c.low] : [c.i, c.j, c.hole ? 1 : 0])), pits: [...this.pits.values()].map((p) => [p.i, p.j, p.d]) };
  }

  load(d) {
    if (!d) return;
    this.hasShovel = !!d.shovel;
    this.hasJack = !!d.jack;
    // Saves from before the blocks got bigger: each old block goes into the
    // new block its middle falls in (tunnels stay joined up)
    const old = d.cell || OLD_CELL;
    for (const [i, j, hole, low] of d.cells || []) {
      if (!Number.isInteger(i) || !Number.isInteger(j)) continue;
      if (old === CELL) { const c = this.open(i, j, !!hole); if (low > 0 && !c.hole) c.low = Math.min(DEEP_MAX, low); }
      else this.open(cellOf((i + 0.5) * old), cellOf((j + 0.5) * old), !!hole);
    }
    for (const [i, j, depth] of d.pits || []) if (Number.isInteger(i) && Number.isInteger(j) && depth > 0) this.pits.set(key(i, j), { i, j, d: Math.min(NUKE_MAX, depth) });
    this.version++;
  }
}
