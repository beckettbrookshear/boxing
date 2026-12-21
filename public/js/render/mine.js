// Draws the mines in Mega Mix (game/mine.js) in the cozy low-poly style: a
// gravel quarry yard, a tunnel into the mountain with a timber frame, rails, a
// minecart and lanterns, a name board over the way in, and the ore rocks:
// grey boulders studded with crystals of their ore's color. A rock shakes when
// you hit it, leaves rubble when it breaks, and grows back.
//
// Made for weak graphics chips: each mine's fixed parts are merged into one
// mesh per material, and all the rocks are instanced.
import * as THREE from '../../vendor/three.module.js';
import { mergeGeometries } from '../../vendor/addons/utils/BufferGeometryUtils.js';
import { LAND_Y } from '../game/world.js';
import { ORES, TUNNEL_W, TUNNEL_D, TUNNEL_H, WALL } from '../game/mine.js';

const faceted = (g) => { const f = g.index ? g.toNonIndexed() : g; f.computeVertexNormals(); return f; };
const CRYSTALS = 4;          // on each rock
const RUBBLE = 3;            // stones left when a rock breaks

function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

export class MineArt {
  constructor(ws) {
    this.ws = ws;
    this.w = ws.w;
    this.scene = ws.scene;
    this.mats = new Map();
    this.roofs = new Map();   // mine id -> its tunnel roof (hidden for the outside camera while you're in it)
    for (const m of this.w.mines.list) this.buildMine(m);
    this.buildRocks();
  }

  mat(color, extra) {
    const key = color + (extra ? JSON.stringify(extra) : '');
    if (!this.mats.has(key)) this.mats.set(key, new THREE.MeshStandardMaterial({ color, roughness: 1, metalness: 0, flatShading: true, ...extra }));
    return this.mats.get(key);
  }

  // ---------------------------------------------------------------- the mine
  buildMine(m) {
    const rnd = seeded(m.x * 7 + m.z * 13 + 1);
    // Pieces collected by material, then merged: [geometry, color, castShadow]
    const parts = new Map(), roofParts = new Map();
    const add = (into, geo, color, x, y, z, ry = 0) => {
      geo.rotateY(ry);
      geo.translate(x, y, z);
      if (!into.has(color)) into.set(color, []);
      into.get(color).push(geo.index ? geo.toNonIndexed() : geo);
    };
    const box = (w, h, d, color, x, y, z, ry, into = parts) => add(into, new THREE.BoxGeometry(w, h, d), color, x, y, z, ry);
    const ROCK = 0x8f8a84, ROCK2 = 0x7a756f, DARK = 0x3a3430, WOOD = 0x9a6438, WOOD2 = 0x6e4526, STEEL = 0x6a6e76, GRAVEL = 0xa89c8c;
    const X = m.x, Z = m.z, G = LAND_Y;

    // The quarry yard: gravel, and dirt inside the tunnel
    const yard = new THREE.Mesh(new THREE.CircleGeometry(21, 28).rotateX(-Math.PI / 2), this.mat(GRAVEL));
    yard.position.set(X, G + 0.04, Z + 5);
    yard.receiveShadow = true;
    this.scene.add(yard);
    box(TUNNEL_W, 0.06, TUNNEL_D, 0x5a4a3c, X, G + 0.05, Z - TUNNEL_D / 2);

    // The tunnel: thick rock walls each side, a back wall, and a roof
    const side = WALL + 1.4, half = TUNNEL_W / 2 + side / 2;
    for (const s of [-1, 1]) {
      box(side, TUNNEL_H + 1.2, TUNNEL_D + 0.6, ROCK, X + s * half, G + (TUNNEL_H + 1.2) / 2, Z - TUNNEL_D / 2 - 0.3);
      // Boulders heaped against the outside, so it looks dug into the hill
      for (let k = 0; k < 3; k++) {
        const r = 1.4 + rnd() * 1.1;
        add(parts, new THREE.DodecahedronGeometry(r, 0), k % 2 ? ROCK2 : ROCK, X + s * (TUNNEL_W / 2 + side + r * 0.35), G + r * 0.55, Z - 1 - k * 3.4 - rnd(), rnd() * 6);
      }
    }
    box(TUNNEL_W, TUNNEL_H, 1, DARK, X, G + TUNNEL_H / 2, Z - TUNNEL_D - 0.5);
    box(TUNNEL_W + side * 2, 1.4, TUNNEL_D + 0.6, ROCK, X, G + TUNNEL_H + 0.7, Z - TUNNEL_D / 2 - 0.3, 0, roofParts);
    for (let k = 0; k < 4; k++) {
      const r = 1.5 + rnd() * 1.2;
      add(roofParts, new THREE.DodecahedronGeometry(r, 0), k % 2 ? ROCK2 : ROCK, X + (rnd() - 0.5) * 6, G + TUNNEL_H + 1.2 + r * 0.4, Z - 1.5 - k * 2.4, rnd() * 6);
    }
    // Timber frames: at the way in, and two more inside holding the roof up
    for (const fz of [Z, Z - 3.6, Z - 7.2]) {
      for (const s of [-1, 1]) box(0.3, TUNNEL_H, 0.3, WOOD, X + s * (TUNNEL_W / 2 - 0.15), G + TUNNEL_H / 2, fz);
      box(TUNNEL_W + 0.3, 0.35, 0.35, WOOD, X, G + TUNNEL_H - 0.17, fz);
    }
    // The name board over the way in
    box(0.16, 0.9, 0.16, WOOD2, X - 1.6, G + TUNNEL_H + 0.45, Z + 0.25);
    box(0.16, 0.9, 0.16, WOOD2, X + 1.6, G + TUNNEL_H + 0.45, Z + 0.25);
    const board = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 0.9), new THREE.MeshBasicMaterial({ map: this.nameTexture(m.name) }));
    board.position.set(X, G + TUNNEL_H + 0.75, Z + 0.36);
    this.scene.add(board);
    // Rails from the back of the tunnel out into the yard, on sleepers
    const from = Z - TUNNEL_D + 0.6, to = Z + 12, len = to - from;
    for (const s of [-1, 1]) box(0.1, 0.1, len, STEEL, X + s * 0.5, G + 0.17, from + len / 2);
    for (let k = 0; k * 0.9 < len; k++) box(1.5, 0.08, 0.28, WOOD2, X, G + 0.08, from + k * 0.9 + 0.3);
    // A minecart full of ore at the end of the rails
    const cz = Z + 9.5, best = ORES[m.mine.deep].color;
    box(1.3, 0.75, 1.7, 0x6a4a2a, X, G + 0.72, cz);
    for (const s of [-1, 1]) for (const e of [-1, 1]) {
      const wheel = new THREE.CylinderGeometry(0.22, 0.22, 0.12, 10).rotateZ(Math.PI / 2);
      add(parts, wheel, 0x333338, X + s * 0.6, G + 0.3, cz + e * 0.55);
    }
    for (let k = 0; k < 5; k++) add(parts, new THREE.OctahedronGeometry(0.22 + rnd() * 0.08, 0), k % 2 ? best : 0x55524c, X + (rnd() - 0.5) * 0.9, G + 1.12, cz + (rnd() - 0.5) * 1.2, rnd() * 3);
    // A pickaxe and a crate by the way in
    box(0.9, 0.7, 0.9, WOOD, X + 3.4, G + 0.35, Z + 2.2, 0.4);
    box(0.08, 0.08, 1.2, WOOD2, X - 3.2, G + 0.6, Z + 1.8, 0.3);
    box(0.7, 0.08, 0.1, STEEL, X - 3.2, G + 1.15, Z + 1.8, 0.3);
    // Lanterns on the timber posts (they glow; no real light, to stay quick)
    const glow = new THREE.MeshBasicMaterial({ color: 0xffd27a });
    for (const [lx, lz] of [[-1, Z + 0.25], [1, Z + 0.25], [-1, Z - 3.35], [1, Z - 6.95]]) {
      const l = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.3, 0.22), glow);
      l.position.set(X + lx * (TUNNEL_W / 2 - 0.45), G + 2.2, lz);
      this.scene.add(l);
    }

    const merge = (from, group) => {
      for (const [color, geos] of from) {
        const mesh = new THREE.Mesh(faceted(mergeGeometries(geos)), this.mat(color));
        mesh.castShadow = mesh.receiveShadow = true;
        group.add(mesh);
      }
    };
    const g = new THREE.Group(), roof = new THREE.Group();
    merge(parts, g);
    merge(roofParts, roof);
    this.scene.add(g, roof);
    this.roofs.set(m.id, { group: roof, mine: m });
  }

  nameTexture(name) {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 110;
    const x = c.getContext('2d');
    x.fillStyle = '#7a4e2a'; x.fillRect(0, 0, 512, 110);
    x.fillStyle = '#8e5c34'; for (let i = 0; i < 4; i++) x.fillRect(0, i * 28 + 4, 512, 20);
    x.strokeStyle = '#4a2e18'; x.lineWidth = 8; x.strokeRect(4, 4, 504, 102);
    x.fillStyle = '#fff4d8'; x.font = 'bold 54px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(`⛏ ${name}`, 256, 58, 480);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  // ---------------------------------------------------------------- ore rocks
  buildRocks() {
    const rocks = this.w.mines.rocks, n = rocks.length;
    const inst = (geo, mat, count) => {
      const im = new THREE.InstancedMesh(geo, mat, Math.max(1, count));
      im.castShadow = im.receiveShadow = true;
      im.frustumCulled = false;
      this.scene.add(im);
      return im;
    };
    this.body = inst(faceted(new THREE.DodecahedronGeometry(0.62, 0)), this.mat(0x9a948c), n);
    this.rubble = inst(faceted(new THREE.DodecahedronGeometry(0.2, 0)), this.mat(0x8a847c), n * RUBBLE);
    this.crystals = {};
    for (const [ore, o] of Object.entries(ORES)) {
      const count = rocks.filter((r) => r.ore === ore).length * CRYSTALS;
      const shiny = ore === 'gold' || ore === 'gem';
      this.crystals[ore] = { mesh: inst(faceted(new THREE.OctahedronGeometry(0.17, 0)), this.mat(o.color, shiny ? { emissive: o.color, emissiveIntensity: 0.35, roughness: 0.4 } : null), count), next: 0 };
    }
    // Where each rock's crystals and rubble sit (around it, fixed)
    this.layout = rocks.map((r, i) => {
      const rnd = seeded(r.id * 31 + 7), c = this.crystals[r.ore];
      const studs = Array.from({ length: CRYSTALS }, (_, k) => {
        const a = (k / CRYSTALS) * Math.PI * 2 + rnd(), up = 0.15 + rnd() * 0.5;
        return { slot: c.next++, x: Math.cos(a) * 0.5, y: up, z: Math.sin(a) * 0.5, rx: rnd() * 3, rz: rnd() * 3, s: 0.8 + rnd() * 0.6 };
      });
      const bits = Array.from({ length: RUBBLE }, (_, k) => ({ slot: i * RUBBLE + k, x: (rnd() - 0.5) * 1, z: (rnd() - 0.5) * 1, s: 0.7 + rnd() * 0.6, r: rnd() * 6 }));
      return { studs, bits, grow: r.hp > 0 ? 1 : 0 };
    });
    this.m4 = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.e = new THREE.Euler();
    this.v = new THREE.Vector3();
    this.sv = new THREE.Vector3();
    this.zero = new THREE.Matrix4().makeScale(0, 0, 0);
  }

  set(mesh, slot, x, y, z, rx, ry, rz, sx, sy = sx, sz = sx) {
    this.e.set(rx, ry, rz);
    this.q.setFromEuler(this.e);
    this.m4.compose(this.v.set(x, y, z), this.q, this.sv.set(sx, sy, sz));
    mesh.setMatrixAt(slot, this.m4);
  }

  render(dt) {
    const rocks = this.w.mines.rocks, t = this.w.time;
    rocks.forEach((r, i) => {
      const L = this.layout[i];
      L.grow = r.hp > 0 ? Math.min(1, L.grow + dt * 1.5) : 0;
      const g = L.grow, s = r.size * g;
      const shake = r.shakeT > 0 ? Math.sin(t * 70) * r.shakeT * 0.4 : 0;
      const x = r.x + shake, z = r.z;
      if (g > 0) this.set(this.body, i, x, r.y + 0.4 * s, z, 0.3, r.spin, 0.2, s, s * 0.8, s);
      else this.body.setMatrixAt(i, this.zero);
      const c = this.crystals[r.ore].mesh;
      for (const st of L.studs) {
        if (g <= 0) { c.setMatrixAt(st.slot, this.zero); continue; }
        const ca = Math.cos(r.spin), sa = Math.sin(r.spin);
        this.set(c, st.slot, x + (st.x * ca + st.z * sa) * s, r.y + (0.25 + st.y) * s, z + (-st.x * sa + st.z * ca) * s, st.rx, r.spin, st.rz, st.s * s, st.s * s * 1.5, st.s * s);
      }
      // Rubble shows while the rock is gone (and shrinks away as it grows back)
      for (const b of L.bits) {
        const k = (1 - g) * b.s;
        if (k <= 0.01) { this.rubble.setMatrixAt(b.slot, this.zero); continue; }
        this.set(this.rubble, b.slot, r.x + b.x, r.y + 0.08, r.z + b.z, 0, b.r, 0, k, k * 0.6, k);
      }
    });
    this.body.instanceMatrix.needsUpdate = true;
    this.rubble.instanceMatrix.needsUpdate = true;
    for (const c of Object.values(this.crystals)) c.mesh.instanceMatrix.needsUpdate = true;

    // Over-the-shoulder camera: lift the roof off while someone's in the tunnel
    const fp = this.w.heroes.every((h) => h.cameraMode === 'first');
    for (const { group, mine } of this.roofs.values()) {
      group.visible = fp || !this.w.heroes.some((h) => !h.inJet && this.w.mines.inTunnel(mine, h.x, h.z));
    }
  }
}
