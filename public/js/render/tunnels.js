// Draws the tunnels you dig in Mega Mix (game/tunnels.js).
//
// On the surface: the 🪏 shovel and ⚒️ jackhammer by your front door (until
// you take them), and a hole with a ladder poking out wherever a tunnel comes up.
//
// Underground (deep below the map, so nothing from the surface gets in the
// way): dirt floors, walls and ceilings for every dug block, lanterns, and a
// ladder up into daylight at each hole, with a spinning 🌀 warp ring under it. Every face points into the tunnel, so
// from outside you see straight through it. That's how the over-the-shoulder
// camera looks down into the tunnel from above: the earth around it is drawn
// as solid tops at ceiling height (only near the player who is down there),
// with a dark box of earth all around so the sky never shows.
//
// Lights: a lamp on the wall every other block (hanging lanterns out in
// big rooms), daylight down each ladder, and any 💡 lamp you build down
// there. Their warm light is worked out once per corner of the tunnel
// (bright near a lamp, fading into shadow between them) and baked into the
// mesh, so it costs nothing to draw; car and excavator headlights still
// light it up on top.
//
// The tunnels are drawn in sections of 8x8 blocks, each one merged mesh;
// when you dig (or build or pick up a lamp down there) only the sections
// near the change are redone, so digging never stutters.
import * as THREE from '../../vendor/three.module.js';
import { LAND_Y } from '../game/world.js';
import { CELL, UNDER, TUNNEL_H, cellCenter } from '../game/tunnels.js';
import { surface } from './real.js';

const FLOOR_Y = LAND_Y + UNDER;
const CAP_R = 12;                 // earth tops drawn this many blocks around you
const DIRT = [0x7a5634, 0x6e4c2e, 0x845e3a, 0x735033];
const LADDER = 0x9a6438;
const SHAFT = 6;                  // how far down you can see into a tunnel's hole up top
const PIT_DEEPEST = 26;
const SOIL = 2.6;                 // the open-pit mine: earth this deep, then rock
const SEAMS = [[4.6, 5.3], [9.2, 10.2], [15.4, 16], [20.5, 21.3]];   // coal seams (m down)
const ORE_COLORS = { coal: 0x161412, copper: 0xc8642a, iron: 0x9a7058, silver: 0xd8dce4, gold: 0xf2c030, gem: 0x40d0f0, diamond: 0xe8faff };
// What glints out of the rock at a depth (matches game/tunnels.js MINE_ORES, roughly)
const oreFor = (depth, r) => depth < 4.5 ? (r < 0.6 ? 'coal' : r < 0.85 ? 'copper' : 'iron')
  : depth < 10.5 ? (r < 0.35 ? 'coal' : r < 0.55 ? 'copper' : r < 0.8 ? 'iron' : r < 0.93 ? 'silver' : 'gold')
  : depth < 16.5 ? (r < 0.2 ? 'coal' : r < 0.45 ? 'iron' : r < 0.65 ? 'silver' : r < 0.85 ? 'gold' : 'gem')
  : (r < 0.15 ? 'iron' : r < 0.4 ? 'silver' : r < 0.7 ? 'gold' : r < 0.88 ? 'gem' : 'diamond');
const CHUNK = 8;                  // the tunnels are drawn in sections this many blocks across
// A steady bit of roughness for a point (the same every rebuild, and on both
// sides of a shared edge)
const lump = (x, y, z) => { const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453; return s - Math.floor(s); };

function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

export class TunnelArt {
  constructor(ws) {
    this.ws = ws;
    this.w = ws.w;
    this.t = ws.w.tunnels;
    this.scene = ws.scene;
    this.version = -1;
    // The tunnel's own light is baked into its vertex colors and shown as
    // its glow (emissive = vertex color); the scene's lights (headlights)
    // add a little on top through the dim base color
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, color: 0x606060, roughness: 1, metalness: 0, emissive: 0xffffff });
    this.mat.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = emissive * vColor;');
    };
    this.lampKey = '';
    // A soft round glow around each lamp
    const halo = document.createElement('canvas');
    halo.width = halo.height = 64;
    const hx = halo.getContext('2d'), grad = hx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,220,150,0.9)'); grad.addColorStop(0.35, 'rgba(255,190,110,0.35)'); grad.addColorStop(1, 'rgba(255,170,90,0)');
    hx.fillStyle = grad; hx.fillRect(0, 0, 64, 64);
    this.haloMat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(halo), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    this.wood = new THREE.MeshStandardMaterial({ color: LADDER, roughness: 0.9, emissive: 0x20140a });
    this.glow = new THREE.MeshBasicMaterial({ color: 0xffd27a });
    this.sky = new THREE.MeshBasicMaterial({ color: 0xdff2ff });
    this.holeMat = new THREE.MeshBasicMaterial({ color: 0x120a05 });
    this.warpMat = new THREE.MeshBasicMaterial({ color: 0xb060ff, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false });
    this.rings = [];
    this.moundMat = new THREE.MeshStandardMaterial({ color: 0x7a5634, roughness: 1, flatShading: true });
    // Earth for pits and tunnel shafts: the dirt photo, darker the deeper it goes (vertex colors)
    this.earthMat = surface('dirt', { mode: 'tri', scale: 2.4, bump: 1.4, vertexColors: true });
    this.rockMat = surface('rock', { mode: 'tri', scale: 3.2, bump: 1.6, vertexColors: true });
    this.oreMat = new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.55, flatShading: true, emissive: 0x111111 });
    this.shaftMat = surface('dirt', { mode: 'tri', scale: 2.4, bump: 1.2, vertexColors: true, side: THREE.BackSide });
    this.shaftBottom = new THREE.MeshBasicMaterial({ color: 0x1a110a });
    this.chunks = new Map(); // the tunnels themselves, in sections
    this.surface = null;    // the holes up top
    // The shovel by your door
    this.shovel = ws.dg.weaponMesh('shovel');
    this.shovel.position.set(this.t.shovel.x, LAND_Y + 1.2, this.t.shovel.z);
    this.shovel.rotation.set(-0.22, 0.4, 0.05);
    this.shovel.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.scene.add(this.shovel);
    // And the jackhammer, standing on its bit on the other side of the door
    this.jack = ws.dg.weaponMesh('jackhammer');
    this.jack.position.set(this.t.jack.x, LAND_Y + 1.13, this.t.jack.z);
    this.jack.rotation.set(0, 0.5, 0.06);
    this.jack.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.scene.add(this.jack);
    // Per player view: earth tops and the box of earth around them
    this.views = new Map();
    // Underground, a soft warm light around each player (like the lamps
    // nearby) so you, what you've built and the excavator are lit too. Always
    // in the scene (so the lighting never changes shape), off up top.
    this.near = this.w.heroes.map(() => {
      const l = new THREE.PointLight(0xffc890, 0, 12, 1.2);
      l.castShadow = false;
      this.scene.add(l);
      return l;
    });
  }

  // ---------------------------------------------------------------- building
  rebuild() {
    if (this.surface) {
      this.scene.remove(this.surface);
      this.surface.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    }
    if (!this.chunks) this.chunks = new Map();   // "a,b" -> { group, sig, rings } for each 8x8 section of blocks
    const t = this.t, cells = [...t.cells.values()];
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const up = V(0, 1, 0), down = V(0, -1, 0);
    const surface = new THREE.Group();
    const top = FLOOR_Y + TUNNEL_H;
    const wallsOf = (cell) => [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([di, dj]) => !t.dug(cell.i + di, cell.j + dj));
    const warps = t.holes.length > 1;
    const builtLamps = this.w.ranch ? this.w.ranch.things.filter((th) => th.under && th.type === 'lamp') : [];

    // ---- Which sections need redrawing: anything within 3 blocks of a
    // section (its blocks' walls, the lamps on them, their light) is part
    // of its "signature"; only sections whose signature changed are redone
    const CH = CHUNK, SPILL = 3, ck = (a, b) => a + ',' + b;
    const sigs = new Map(), own = new Set();
    const touch = (i, j, s) => {
      for (let a = Math.floor((i - SPILL) / CH); a <= Math.floor((i + SPILL) / CH); a++)
        for (let b = Math.floor((j - SPILL) / CH); b <= Math.floor((j + SPILL) / CH); b++) {
          const k = ck(a, b);
          if (!sigs.has(k)) sigs.set(k, [warps ? 'w' : '']);
          sigs.get(k).push(s);
        }
    };
    for (const cell of cells) { own.add(ck(Math.floor(cell.i / CH), Math.floor(cell.j / CH))); touch(cell.i, cell.j, `${cell.i},${cell.j}${cell.hole ? 'h' : ''}${cell.low ? 'v' + cell.low : ''}`); }
    for (const th of builtLamps) touch(Math.floor(th.x / CELL), Math.floor(th.z / CELL), `L${th.id}:${th.x},${th.z}`);
    const dirty = [];
    for (const [k, part] of this.chunks) if (!own.has(k)) { this.dropChunk(part); this.chunks.delete(k); }
    for (const k of own) {
      const sig = sigs.get(k).join(';'), part = this.chunks.get(k);
      if (part && part.sig === sig) continue;
      if (part) this.dropChunk(part);
      dirty.push(k);
      this.chunks.set(k, { group: null, sig, rings: [] });
    }

    // ---- The lights: where they are, and how bright and what color
    const lights = [], WARM = [1.0, 0.72, 0.42], DAY = [0.85, 0.92, 1.0];
    const addLight = (x, y, z, color, power) => lights.push({ x, y, z, color, power });
    const lamps = new Map();   // (drawn below) wall lamps and lanterns by section: { x, y, z, wall: [di, dj] | null }
    const lampAt = (cell, L) => { const k = ck(Math.floor(cell.i / CH), Math.floor(cell.j / CH)); if (!lamps.has(k)) lamps.set(k, []); lamps.get(k).push(L); };
    for (const cell of cells) {
      const cx = cellCenter(cell.i), cz = cellCenter(cell.j);
      if (cell.hole) { addLight(cx, top + 0.3, cz, DAY, 1.1); continue; }   // daylight down the ladder
      const walls = wallsOf(cell);
      if (walls.length && (cell.i + cell.j) % 2 === 0) {
        // A lamp on the wall (the first one, going round)
        const [di, dj] = walls[0], lx = cx + di * (CELL / 2 - 0.22), lz = cz + dj * (CELL / 2 - 0.22);
        const ly = FLOOR_Y - (cell.low || 0) * 0.6 + 2.7;   // lower down the wall in a deeper room
        lampAt(cell, { x: lx, y: ly, z: lz, wall: [di, dj] });
        addLight(lx - di * 0.3, ly, lz - dj * 0.3, WARM, 1.0);
      } else if (!walls.length && (cell.i * 3 + cell.j * 5) % 4 === 0) {
        lampAt(cell, { x: cx, y: top - 0.6, z: cz, wall: null });   // a lantern out in a big room
        addLight(cx, top - 0.8, cz, WARM, 1.1);
      }
    }
    // 💡 lamps you built down here (game/ranch.js)
    for (const th of builtLamps) addLight(th.x, FLOOR_Y + 1.55, th.z, WARM, 1.2);
    // Looked up by block, so each corner only checks the lights near it
    const LR = 6.5, bucket = new Map(), bk = (i, j) => i + ',' + j;
    for (const L of lights) { const k = bk(Math.floor(L.x / CELL), Math.floor(L.z / CELL)); if (!bucket.has(k)) bucket.set(k, []); bucket.get(k).push(L); }
    const AMBIENT = 0.16, lit = [0, 0, 0];
    // The light at a point on a surface facing n
    const lightAt = (x, y, z, n) => {
      lit[0] = lit[1] = lit[2] = AMBIENT;
      const ci = Math.floor(x / CELL), cj = Math.floor(z / CELL);
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
        const list = bucket.get(bk(ci + a, cj + b));
        if (!list) continue;
        for (const L of list) {
          const dx = L.x - x, dy = L.y - y, dz = L.z - z, d = Math.hypot(dx, dy, dz);
          if (d >= LR) continue;
          const fall = (1 - d / LR) ** 2, face = Math.max(0.3, (dx * n.x + dy * n.y + dz * n.z) / (d || 1));
          const k = L.power * fall * face * 1.15;
          lit[0] += L.color[0] * k; lit[1] += L.color[1] * k; lit[2] += L.color[2] * k;
        }
      }
      return lit;
    };

    // ---- The tunnel mesh: each face cut into a little grid, every corner lit
    let pos, nor, col;
    const c = new THREE.Color();
    // A quad from corners a, b, cc, d (in order round), facing n, as nu x nv
    // smaller quads; `color` gives each small quad's dirt color
    const quad = (a, b, cc, d, n, color, nu = 3, nv = 3) => {
      const e1 = new THREE.Vector3().subVectors(b, a), e2 = new THREE.Vector3().subVectors(cc, a);
      const flip = new THREE.Vector3().crossVectors(e1, e2).dot(n) < 0;
      const at = (u, v) => V(
        a.x + (b.x - a.x) * u + (d.x - a.x) * v + (a.x - b.x + cc.x - d.x) * u * v,
        a.y + (b.y - a.y) * u + (d.y - a.y) * v + (a.y - b.y + cc.y - d.y) * u * v,
        a.z + (b.z - a.z) * u + (d.z - a.z) * v + (a.z - b.z + cc.z - d.z) * u * v);
      const grid = [];
      for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
        const p = at(i / nu, j / nv), L = lightAt(p.x, p.y, p.z, n);
        grid.push({ p, L: [L[0], L[1], L[2]] });
      }
      const G = (i, j) => grid[i * (nv + 1) + j];
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
        c.setHex(typeof color === 'function' ? color() : color);
        const q = [G(i, j), G(i + 1, j), G(i + 1, j + 1), G(i, j + 1)];
        const tri = flip ? [q[0], q[2], q[1], q[0], q[3], q[2]] : [q[0], q[1], q[2], q[0], q[2], q[3]];
        for (const { p, L } of tri) {
          pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z);
          col.push(Math.min(1, c.r * L[0] * 1.5), Math.min(1, c.g * L[1] * 1.5), Math.min(1, c.b * L[2] * 1.5));
        }
      }
    };
    const box = (g, w, h, d, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); g.add(m); return m; };
    const byChunk = new Map();
    for (const cell of cells) { const k = ck(Math.floor(cell.i / CH), Math.floor(cell.j / CH)); if (!byChunk.has(k)) byChunk.set(k, []); byChunk.get(k).push(cell); }

    // ---- Each section that changed
    for (const k of dirty) {
      const part = this.chunks.get(k), under = new THREE.Group();
      pos = []; nor = []; col = [];
      for (const cell of byChunk.get(k)) {
        const rnd = seeded(cell.i * 7919 + cell.j * 104729 + 13);
        const pick = () => DIRT[Math.floor(rnd() * DIRT.length)];
        const x0 = cell.i * CELL, x1 = x0 + CELL, z0 = cell.j * CELL, z1 = z0 + CELL;
        const cx = cellCenter(cell.i), cz = cellCenter(cell.j);
        // Floor (lower in a room you dug deeper), and the ceiling (or daylight up the hole)
        const low = cell.low || 0, floor = FLOOR_Y - low;
        quad(V(x0, floor, z0), V(x1, floor, z0), V(x1, floor, z1), V(x0, floor, z1), up, low ? 0x6e4c30 : 0x7a5636);
        // Steps down from a shallower room next door: earth from its floor down to this one
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const next = t.cells.get((cell.i + di) + ',' + (cell.j + dj));
          if (!next || (next.low || 0) >= low) continue;
          const n = V(-di, 0, -dj), ya = FLOOR_Y - (next.low || 0), dirt = pick(), rows = Math.max(1, Math.round((low - (next.low || 0)) / 0.75));
          const wx = di > 0 ? x1 : di < 0 ? x0 : null, wz = dj > 0 ? z1 : dj < 0 ? z0 : null;
          if (wx !== null) quad(V(wx, floor, z0), V(wx, floor, z1), V(wx, ya, z1), V(wx, ya, z0), n, dirt, 3, rows);
          else quad(V(x0, floor, wz), V(x1, floor, wz), V(x1, ya, wz), V(x0, ya, wz), n, dirt, 3, rows);
          // a wooden edge along the top of the step
          box(under, wx !== null ? 0.12 : CELL, 0.1, wx !== null ? CELL : 0.12, this.wood, wx !== null ? wx - di * 0.06 : cx, ya - 0.05, wz !== null ? wz - dj * 0.06 : cz);
        }
        if (!cell.hole) quad(V(x0, top, z0), V(x1, top, z0), V(x1, top, z1), V(x0, top, z1), down, 0x5e4430);
        // Walls where the earth hasn't been dug
        for (const [di, dj] of wallsOf(cell)) {
          const n = V(-di, 0, -dj);
          const wx = di > 0 ? x1 : di < 0 ? x0 : null, wz = dj > 0 ? z1 : dj < 0 ? z0 : null;
          const dirt = pick();
          const rows = 4 + Math.round(low / 1.5);
          if (wx !== null) quad(V(wx, floor, z0), V(wx, floor, z1), V(wx, top, z1), V(wx, top, z0), n, dirt, 3, rows);
          else quad(V(x0, floor, wz), V(x1, floor, wz), V(x1, top, wz), V(x0, top, wz), n, dirt, 3, rows);
        }
        if (cell.hole) {
          // Daylight up the hole, and a ladder up to it
          const sky = new THREE.Mesh(new THREE.PlaneGeometry(CELL * 0.7, CELL * 0.7).rotateX(Math.PI / 2), this.sky);
          sky.position.set(cx, top + 0.02, cz);
          under.add(sky);
          for (const s of [-1, 1]) box(under, 0.08, TUNNEL_H, 0.08, this.wood, cx + s * 0.28, FLOOR_Y + TUNNEL_H / 2, cz - 0.3);
          // A 🌀 warp ring on the floor (game/tunnels.js warp), when there's somewhere to warp to
          if (warps) {
            const ring = new THREE.Mesh(new THREE.RingGeometry(0.75, 1.0, 32, 1, 0, Math.PI * 1.6).rotateX(-Math.PI / 2), this.warpMat);
            ring.position.set(cx, FLOOR_Y + 0.03, cz);
            under.add(ring);
            part.rings.push(ring);
          }
          for (let y = 0.3; y < TUNNEL_H - 0.1; y += 0.38) box(under, 0.56, 0.06, 0.06, this.wood, cx, FLOOR_Y + y, cz - 0.3);
        }
      }
      // The lamps themselves, each with a soft glow round it
      for (const L of lamps.get(k) || []) {
        if (L.wall) {
          // On the wall: an iron bracket and a glowing lamp in a little cage
          const [di, dj] = L.wall, out = 0.16;
          box(under, dj ? 0.08 : 0.32, 0.08, dj ? 0.32 : 0.08, this.wood, L.x + di * out, L.y + 0.32, L.z + dj * out);
          box(under, 0.24, 0.3, 0.24, this.glow, L.x, L.y, L.z);
          box(under, 0.3, 0.05, 0.3, this.wood, L.x, L.y + 0.17, L.z);
        } else {
          // A lantern hanging from a beam
          box(under, CELL, 0.18, 0.2, this.wood, L.x, top - 0.09, L.z);
          box(under, 0.04, 0.3, 0.04, this.wood, L.x, top - 0.33, L.z);
          box(under, 0.22, 0.28, 0.22, this.glow, L.x, L.y, L.z);
        }
        const halo = new THREE.Sprite(this.haloMat);
        halo.position.set(L.x, L.y, L.z);
        halo.scale.setScalar(1.4);
        under.add(halo);
      }
      if (pos.length) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        const m = new THREE.Mesh(g, this.mat);
        m.receiveShadow = false;
        under.add(m);
      }
      under.traverse((o) => { if (o.isMesh) o.castShadow = false; });
      part.group = under;
      this.scene.add(under);
    }
    this.rings = [...this.chunks.values()].flatMap((p) => p.rings);

    // ---- Up top (cheap, so always all redone): a round shaft down into the
    // earth at each hole (the ground is cut away over it, render/real.js), a
    // heap of dirt round it and the ladder going down
    for (const cell of t.holes) {
      const cx = cellCenter(cell.i), cz = cellCenter(cell.j);
      surface.add(this.shaft(cx, cz));
      const mound = new THREE.Mesh(new THREE.TorusGeometry(1.38, 0.3, 5, 20).rotateX(Math.PI / 2), this.moundMat);
      mound.position.set(cx, LAND_Y + 0.06, cz);
      mound.receiveShadow = mound.castShadow = true;
      surface.add(mound);
      for (const s of [-1, 1]) box(surface, 0.08, SHAFT + 0.9, 0.08, this.wood, cx + s * 0.28, LAND_Y + 0.9 - (SHAFT + 0.9) / 2, cz - 0.3).castShadow = true;
      for (let y = 0.6; y > -SHAFT; y -= 0.38) box(surface, 0.56, 0.06, 0.06, this.wood, cx, LAND_Y + y, cz - 0.3);
    }
    if (t.pits.size) surface.add(this.pitMesh());
    this.cutGround();
    this.scene.add(surface);
    this.surface = surface;
    this.version = t.version;
    // Clear the grass around any new hole
    if (this.ws.grass && this.ws.grass.clearAt) for (const h of [...t.holes, ...t.pits.values()]) this.ws.grass.clearAt(cellCenter(h.i), cellCenter(h.j), 2.6);
    for (const v of this.views.values()) v.key = null;   // the earth tops need redoing too
  }

  // Take one section of tunnel out of the scene
  dropChunk(part) {
    if (!part.group) return;
    this.scene.remove(part.group);
    part.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  }

  // Tell the ground where it has holes in it: whole blocks for pits, a round
  // shaft in the middle of the block for each tunnel's hole
  cutGround() {
    const P = this.ws.groundMat && this.ws.groundMat.userData.pits;
    if (!P) return;
    P.data.fill(0);
    const set = (i, j, v) => {
      const a = i + P.N / 2, b = j + P.N / 2;
      if (a >= 0 && b >= 0 && a < P.N && b < P.N) P.data[b * P.N + a] = v;
    };
    for (const h of this.t.holes) set(h.i, h.j, 128);
    for (const p of this.t.pits.values()) set(p.i, p.j, 255);
    P.tex.needsUpdate = true;
  }

  // A tunnel's shaft seen from up top: earth walls going down into the dark
  shaft(cx, cz) {
    const g = new THREE.Group();
    const geo = new THREE.CylinderGeometry(1.2, 1.2, SHAFT, 20, 6, true).translate(0, -SHAFT / 2, 0);
    const p = geo.attributes.position, col = new Float32Array(p.count * 3);
    for (let k = 0; k < p.count; k++) {
      const depth = -p.getY(k), wob = depth > 0.05 && depth < SHAFT - 0.05 ? (lump(cx + p.getX(k), depth, cz + p.getZ(k)) - 0.5) * 0.25 : 0;
      p.setX(k, p.getX(k) * (1 + wob)); p.setZ(k, p.getZ(k) * (1 + wob));
      const shade = Math.max(0.08, 1 - depth / SHAFT * 1.05);
      col.set([shade, shade * 0.95, shade * 0.9], k * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    const wall = new THREE.Mesh(geo, this.shaftMat);
    wall.receiveShadow = true;
    const bottom = new THREE.Mesh(new THREE.CircleGeometry(1.4, 20).rotateX(-Math.PI / 2), this.shaftBottom);
    bottom.position.y = -SHAFT + 0.02;
    g.add(wall, bottom);
    g.position.set(cx, LAND_Y, cz);
    return g;
  }

  // Every open pit the excavator dug, as one mesh: a lumpy earth floor, and
  // earth walls down from the ground (or a shallower pit next door)
  pitMesh() {
    const t = this.t, out = new THREE.Group();
    const soil = { pos: [], col: [] }, rock = { pos: [], col: [] }, ores = [];
    const depthAt = (i, j) => { const p = t.pits.get(i + ',' + j); return p ? p.d : 0; };
    // Darker the deeper it goes (but never black: you can still see the bottom)
    const shadeAt = (y) => { const k = 1 - Math.min(1, (LAND_Y - y) / PIT_DEEPEST) * 0.5; return [k * 1.02, k * 0.95, k * 0.88]; };
    // Seams of coal: dark bands through the rock at these depths (m)
    const seam = (depth) => SEAMS.some(([a, b]) => depth > a - 0.01 && depth < b + 0.01);
    // A grid of points across a face; `at(u, v)` gives the point, edges stay
    // put (so neighbouring faces meet), insides get pushed by `push`. Topsoil
    // is earth; below SOIL meters it's rock.
    const sheet = (nu, nv, at, push, facing, wall) => {
      const P = [];
      for (let b = 0; b <= nv; b++) for (let a = 0; a <= nu; a++) {
        const p = at(a / nu, b / nv);
        if (a > 0 && a < nu && b > 0 && b < nv) push(p);
        P.push(p);
      }
      const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), n = new THREE.Vector3();
      for (let b = 0; b < nv; b++) for (let a = 0; a < nu; a++) {
        const q = [P[b * (nu + 1) + a], P[b * (nu + 1) + a + 1], P[(b + 1) * (nu + 1) + a + 1], P[(b + 1) * (nu + 1) + a]];
        const midY = (q[0].y + q[2].y) / 2, into = wall ? rock : (LAND_Y - midY > SOIL ? rock : soil);
        const dst = wall && LAND_Y - midY <= SOIL ? soil : into;
        for (const tri of [[q[0], q[1], q[2]], [q[0], q[2], q[3]]]) {
          n.crossVectors(e1.subVectors(tri[1], tri[0]), e2.subVectors(tri[2], tri[0]));
          const order = n.dot(facing) < 0 ? [tri[0], tri[2], tri[1]] : tri;
          for (const p of order) {
            dst.pos.push(p.x, p.y, p.z);
            const depth = LAND_Y - p.y, s = shadeAt(p.y), r = 0.9 + lump(p.x, p.y, p.z) * 0.2;
            // Walls: a dark band of topsoil just under the grass, layers in
            // the rock, and black coal where a seam runs through
            let k = wall ? (depth < 0.4 ? 0.5 : 0.78 + Math.sin(p.y * 2.1) * 0.08) : 1.08;
            if (wall && seam(depth)) k = 0.22;
            dst.col.push(s[0] * r * k, s[1] * r * k * (wall ? 0.97 : 1), s[2] * r * k * (wall ? 0.94 : 1));
          }
        }
      }
    };
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    for (const p of t.pits.values()) {
      const x0 = p.i * CELL, z0 = p.j * CELL, bottom = LAND_Y - p.d;
      // The floor: bumpy in the middle
      sheet(4, 4, (u, v) => V(x0 + u * CELL, bottom, z0 + v * CELL), (q) => { q.y += (lump(q.x, 0, q.z) - 0.5) * 0.16; }, V(0, 1, 0));
      // Walls where the ground next door is higher
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const top = LAND_Y - depthAt(p.i + di, p.j + dj);
        if (top <= bottom + 0.01) continue;
        const ex = di > 0 ? x0 + CELL : di < 0 ? x0 : null, ez = dj > 0 ? z0 + CELL : dj < 0 ? z0 : null;
        // Rows every 0.7 m, plus one at each edge of a coal seam (so the seams come out as sharp bands)
        const ys = [];
        for (let n = 0, rows = Math.max(2, Math.ceil((top - bottom) / 0.7)); n <= rows; n++) ys.push(top + (bottom - top) * n / rows);
        for (const [a, b] of SEAMS) for (const d of [a, b]) if (LAND_Y - d < top - 0.15 && LAND_Y - d > bottom + 0.15) ys.push(LAND_Y - d);
        ys.sort((p, q) => q - p);
        for (let n = ys.length - 1; n > 0; n--) if (ys[n - 1] - ys[n] < 0.12) ys.splice(ys[n] === bottom ? n - 1 : n, 1);
        sheet(4, ys.length - 1, (u, v) => {
          const y = ys[Math.round(v * (ys.length - 1))];
          return ex !== null ? V(ex, y, z0 + u * CELL) : V(x0 + u * CELL, y, ez);
        }, (q) => { const k = lump(q.x, q.y, q.z) * 0.4; q.x -= di * k; q.z -= dj * k; }, V(-di, 0, -dj), true);
        // Bits of ore poking out of the rock: what kind depends on the depth
        for (let y = top - 0.5; y > bottom + 0.3; y -= 0.6) for (let u = 0.15; u < 0.9; u += 0.17) {
          const depth = LAND_Y - y, wx = ex !== null ? ex : x0 + u * CELL, wz = ez !== null ? ez : z0 + u * CELL;
          if (depth < SOIL || lump(wx, y, wz) > 0.09) continue;
          const kind = oreFor(depth, lump(wz, y * 1.7, wx));
          ores.push({ x: wx - di * 0.32, y, z: wz - dj * 0.32, color: ORE_COLORS[kind], s: 0.18 + lump(wx, wz, y) * 0.16 });
        }
      }
    }
    for (const [part, mat] of [[soil, this.earthMat], [rock, this.rockMat]]) {
      if (!part.pos.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(part.pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(part.col, 3));
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat);
      m.receiveShadow = m.castShadow = true;   // the walls shade the floor
      out.add(m);
    }
    if (ores.length) {
      const im = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), this.oreMat, ores.length);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color();
      ores.forEach((o, n) => {
        q.setFromEuler(e.set(o.x * 3.1, o.y * 2.3, o.z * 1.7));
        m4.compose(V(o.x, o.y, o.z), q, V(o.s, o.s * 0.8, o.s));
        im.setMatrixAt(n, m4);
        im.setColorAt(n, c.setHex(o.color));
      });
      out.add(im);
    }
    return out;
  }

  // Per view: the dark earth around you and the earth tops near you
  viewParts(view) {
    let p = this.views.get(view);
    if (p) return p;
    const earth = new THREE.Mesh(new THREE.BoxGeometry(90, 30, 90), new THREE.MeshBasicMaterial({ color: 0x1c120a, side: THREE.BackSide, fog: false }));
    const capGeo = new THREE.PlaneGeometry(CELL, CELL).rotateX(-Math.PI / 2);
    const caps = new THREE.InstancedMesh(capGeo, new THREE.MeshStandardMaterial({ color: 0x2e2014, roughness: 1, emissive: 0x0e0804 }), (CAP_R * 2 + 1) ** 2);
    caps.frustumCulled = false;
    earth.visible = caps.visible = false;
    this.scene.add(earth, caps);
    p = { earth, caps, key: null };
    this.views.set(view, p);
    return p;
  }

  // ---------------------------------------------------------------- each frame
  render() {
    // Rebuilt when you dig, and when a 💡 lamp is built or picked up down there
    const lampKey = this.w.ranch ? this.w.ranch.things.filter((th) => th.under && th.type === 'lamp').map((th) => th.id).join(',') : '';
    if (this.version !== this.t.version || lampKey !== this.lampKey) { this.lampKey = lampKey; this.rebuild(); }
    this.shovel.visible = !this.t.hasShovel;
    this.jack.visible = !this.t.hasJack;
    // The warp rings spin and pulse
    const time = this.w.time;
    for (const r of this.rings) r.rotation.y = -time * 2.5;
    this.w.heroes.forEach((h, i) => {
      const j = this.w.jets[i], car = h.inJet && j && j.alive && j.under;
      const l = this.near[i];
      if (!l) return;   // (a friend playing online: no light of their own)
      l.intensity = h.under || car ? 9 : 0;
      if (l.intensity) l.position.set(car ? j.x : h.x, FLOOR_Y + TUNNEL_H - 0.6, car ? j.z : h.z);
    });
    this.warpMat.opacity = 0.55 + 0.3 * Math.sin(time * 4);
  }

  // Just before each player's view is drawn (render/world.js): only their
  // own earth shows, and the tops only for the camera above the tunnel.
  beforeView(view) {
    for (const p of this.views.values()) p.earth.visible = p.caps.visible = false;
    const h = view.hero, j = this.w.jets[h.index];
    const inDigger = h.inJet && j && j.alive && j.under;   // driving the excavator down here
    if (!h.under && !inDigger) return;
    const p = this.viewParts(view);
    p.earth.position.set(h.x, FLOOR_Y + 5, h.z);
    p.earth.visible = true;
    if (h.cameraMode === 'first') return;   // first person (on foot or in the excavator's cab): the walls are all around you
    p.caps.visible = true;
    const ci = Math.floor(h.x / CELL), cj = Math.floor(h.z / CELL), key = `${ci},${cj}`;
    if (p.key === key) return;
    p.key = key;
    const m4 = new THREE.Matrix4();
    let n = 0;
    for (let a = -CAP_R; a <= CAP_R; a++) for (let b = -CAP_R; b <= CAP_R; b++) {
      if (this.t.dug(ci + a, cj + b)) continue;
      m4.makeTranslation(cellCenter(ci + a), FLOOR_Y + TUNNEL_H, cellCenter(cj + b));
      p.caps.setMatrixAt(n++, m4);
    }
    p.caps.count = n;
    p.caps.instanceMatrix.needsUpdate = true;
  }
}
