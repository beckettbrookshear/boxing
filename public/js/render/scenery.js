// More scenery for Mega Mix (render/world.js), on top of the land, trees and
// grass:
//
//   - wildflowers in colorful patches around each player (drawn on the GPU
//     the same way as the grass in render/grass.js, using its grass map, so
//     they only grow where grass grows)
//   - boulders, leafy bushes, fallen logs and mushrooms scattered over the
//     countryside, and reeds with cattails along the lakes and rivers
//   - treetops and bushes that sway in the wind
//   - flocks of birds circling overhead by day, butterflies over the
//     grass, and fireflies blinking at night
//   - foam rolling in along the coast and lapping at the lake shores
//
// Everything is instanced (a handful of draw calls) and casts no extra
// shadows, so it stays light on weak graphics chips. At war the bushes,
// flowers, mushrooms and butterflies are gone from the battlefield; they come
// back in peacetime (setPeace), like the trees.
import * as THREE from '../../vendor/three.module.js';
import { mergeGeometries } from '../../vendor/addons/utils/BufferGeometryUtils.js';
import { ISLANDS, HOUSES, WELLS, LAKES, RIVERS, HOME, LAND_Y, CONTINENT_R, TREES, coastR, groundAt, riverAt } from '../game/world.js';
import { landArea } from '../game/ranch.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);

function rng(seed) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}
const flat = (g) => (g.index ? g.toNonIndexed() : g);
const faceted = (g) => { const f = flat(g); f.computeVertexNormals(); return f; };
// One color over a whole geometry (vertex colors)
const paint = (g, color, extra = {}) => {
  const c = new THREE.Color(color), n = g.attributes.position.count, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  for (const [k, val] of Object.entries(extra)) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(n).fill(val), 1));
  return g;
};
// Lumpy low-poly blob (rocks, bushes)
const lumpy = (rad, detail, rnd, squash = 1, wobble = 0.22) => {
  const g = new THREE.IcosahedronGeometry(rad, detail);
  const p = g.attributes.position, seen = new Map();
  for (let i = 0; i < p.count; i++) {
    // Same corner, same push (so the faces stay joined)
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!seen.has(key)) seen.set(key, 1 - wobble / 2 + rnd() * wobble);
    const k = seen.get(key);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * squash, p.getZ(i) * k);
  }
  return g;
};

// A wind value shared by every swaying thing
const WIND_GLSL = /* glsl */`
  float windAt(vec2 p, float t) {
    return sin(t * 1.1 + p.x * 0.045 + p.y * 0.031) * 0.6 + sin(t * 2.3 + p.x * 0.23 - p.y * 0.17) * 0.25;
  }`;

export class Scenery {
  constructor(ws) {
    this.ws = ws;
    this.scene = ws.scene;
    this.time = { value: 0 };
    this.night = { value: 0 };
    this.peace = null;
    this.rnd = rng(4242);
    this.buildSpots();
    this.buildRocks();
    this.buildBushes();
    this.buildLogs();
    this.buildMushrooms();
    this.buildReeds();
    this.buildFoam();
    this.swayTrees();
    if (ws.grass) this.buildFlowers();
    this.buildBirds();
    this.buildButterflies();
    this.buildFireflies();
  }

  // ---------------------------------------------------------------- where things can go
  // Open countryside: not in water or on a beach, roads, bridges, mazes,
  // forests, towns, camps, mines, runways, hills, your home or your ranch.
  buildSpots() {
    const near = new Map(), cell = 8, key = (x, z) => `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
    for (const t of TREES) { const k = key(t.x, t.z); if (!near.has(k)) near.set(k, []); near.get(k).push(t); }
    this.treeNear = (x, z, r) => {
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const list = near.get(`${Math.floor(x / cell) + i},${Math.floor(z / cell) + j}`);
        if (list) for (const t of list) if (Math.hypot(t.x - x, t.z - z) < r) return t;
      }
      return null;
    };
    const ranch = landArea();
    this.open = (x, z, pad = 1.5) => {
      if (Math.hypot(x, z) > coastR(x, z) - 26) return false;
      if (Math.hypot(x - HOME.x, z - HOME.z) < 14 || Math.hypot(x - ranch.x, z - ranch.z) < ranch.r + 4) return false;
      for (const [dx, dz] of [[0, 0], [pad, 0], [-pad, 0], [0, pad], [0, -pad]]) {
        const g = groundAt(x + dx, z + dz);
        if (g.kind !== 'land' || g.bridge || g.maze || g.clearing) return false;
      }
      if (riverAt(x, z, 6)) return false;
      if (LAKES.some((l) => Math.hypot(x - l.x, z - l.z) < l.r + 8)) return false;
      for (const is of ISLANDS) {
        const d = Math.hypot(x - is.x, z - is.z);
        if ((is.town || is.camp || is.mine) && d < is.r * 1.05) return false;
        if (is.runway && Math.hypot(x - is.runway.x, z - is.runway.z) < is.runway.len / 2 + 14) return false;
        if (is.hills.some((h) => Math.hypot(h.x - x, h.z - z) < h.r + 1.5)) return false;
      }
      if (HOUSES.some((h) => Math.hypot(h.x - x, h.z - z) < 6) || WELLS.some((w) => Math.hypot(w.x - x, w.z - z) < 4)) return false;
      const gar = this.ws.w.garage;
      if (gar && Math.hypot(gar.x - x, gar.z - z) < 8) return false;
      return true;
    };
    // A random spot anywhere on the continent
    this.anywhere = () => {
      const a = this.rnd() * Math.PI * 2, d = 60 + Math.sqrt(this.rnd()) * (CONTINENT_R - 60);
      return { x: Math.cos(a) * d, z: Math.sin(a) * d };
    };
  }

  instanced(geo, mat, n, shadow = true) {
    const m = new THREE.InstancedMesh(geo, mat, Math.max(1, n));
    m.count = n;
    m.castShadow = shadow;
    m.receiveShadow = true;
    this.scene.add(m);
    return m;
  }

  // ---------------------------------------------------------------- boulders
  buildRocks() {
    const r = this.rnd, list = [];
    // Small clusters: one big stone sunk into the ground, a few smaller ones
    for (let c = 0; c < 1100; c++) {
      const p = this.anywhere();
      if (!this.open(p.x, p.z, 2.5) || this.treeNear(p.x, p.z, 2.5)) continue;
      const n = 1 + Math.floor(r() * 4);
      for (let i = 0; i < n; i++) {
        const big = i === 0 ? 0.6 + r() * 1.1 : 0.22 + r() * 0.4;
        const x = p.x + (i ? (r() - 0.5) * 3.5 : 0), z = p.z + (i ? (r() - 0.5) * 3.5 : 0);
        if (i && !this.open(x, z, 0.5)) continue;
        list.push({ x, z, s: big, sink: big * 0.3, yaw: r() * 6.3, tilt: (r() - 0.5) * 0.4, shade: 0.82 + r() * 0.3, moss: r() });
      }
    }
    const geo = faceted(mergeGeometries([lumpy(1, 1, rng(3), 0.62, 0.3)]));
    // A little moss on top: greener the higher up the face
    const p = geo.attributes.position, col = new Float32Array(p.count * 3), stone = new THREE.Color(0xa9a7a0), moss = new THREE.Color(0x7c9a52), tmp = new THREE.Color();
    for (let i = 0; i < p.count; i += 3) {
      const y = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3, k = 0.88 + ((i * 7919) % 97) / 97 * 0.18;
      tmp.copy(stone).lerp(moss, clamp((y - 0.25) * 2.2, 0, 0.75)).multiplyScalar(k);
      for (let j = 0; j < 3; j++) col.set([tmp.r, tmp.g, tmp.b], (i + j) * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, flatShading: true });
    const mesh = this.instanced(geo, mat, list.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color();
    list.forEach((k, i) => {
      q.setFromEuler(e.set(k.tilt, k.yaw, k.tilt * 0.5, 'XYZ'));
      m4.compose(v3(k.x, LAND_Y + k.s * 0.62 - k.sink, k.z), q, v3(k.s * (1 + k.moss * 0.3), k.s, k.s));
      mesh.setMatrixAt(i, m4);
      mesh.setColorAt(i, c.setRGB(k.shade, k.shade, k.shade * 0.97));
    });
    this.rocks = mesh;
  }

  // ---------------------------------------------------------------- bushes
  buildBushes() {
    const r = this.rnd, list = [];
    const add = (x, z, s) => {
      if (!this.open(x, z, 1) || this.treeNear(x, z, 1.6)) return;
      list.push({ x, z, s, yaw: r() * 6.3, k: 0.8 + r() * 0.35, berries: r() < 0.3 });
    };
    // Along the edges of the woods, and dotted about the fields
    for (const t of TREES) {
      if (t.wild || r() > 0.35) continue;
      const a = r() * 6.3, d = 2.2 + r() * 3;
      add(t.x + Math.cos(a) * d, t.z + Math.sin(a) * d, 0.55 + r() * 0.6);
    }
    for (let i = 0; i < 2600; i++) {
      const p = this.anywhere();
      const n = 1 + Math.floor(r() * 3);
      for (let j = 0; j < n; j++) add(p.x + (r() - 0.5) * 4, p.z + (r() - 0.5) * 4, 0.5 + r() * 0.7);
    }
    const rr = rng(11);
    const geo = faceted(mergeGeometries([
      lumpy(0.75, 1, rr, 0.8).translate(0, 0.55, 0), lumpy(0.55, 1, rr, 0.8).translate(0.55, 0.4, 0.15),
      lumpy(0.5, 1, rr, 0.8).translate(-0.5, 0.38, -0.2), lumpy(0.45, 1, rr, 0.8).translate(0.1, 0.35, 0.55),
    ].map(flat)));
    // Shaded darker at the bottom, each face a little different
    const p = geo.attributes.position, col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i += 3) {
      const y = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3, k = clamp(0.62 + y * 0.42 + (rr() - 0.5) * 0.1, 0, 1.2);
      for (let j = 0; j < 3; j++) col.set([k, k, k], (i + j) * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = this.swaying(new THREE.MeshStandardMaterial({ color: 0x4fae3e, vertexColors: true, roughness: 1, flatShading: true }), 0.05);
    const mesh = this.instanced(geo, mat, list.length);
    // Berries on some of them: little red dots
    const berryGeo = mergeGeometries(Array.from({ length: 9 }, (_, i) => {
      const a = i * 2.4, up = 0.25 + (i % 3) * 0.22, rad = 0.72 - up * 0.3;
      return new THREE.IcosahedronGeometry(0.06, 0).translate(Math.cos(a) * rad, up + 0.2, Math.sin(a) * rad);
    }));
    const berryMat = new THREE.MeshStandardMaterial({ color: 0xd8243a, roughness: 0.4 });
    const withBerries = list.filter((b) => b.berries);
    const berries = this.instanced(berryGeo, berryMat, withBerries.length, false);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
    let bi = 0;
    list.forEach((b, i) => {
      q.setFromAxisAngle(v3(0, 1, 0), b.yaw);
      m4.compose(v3(b.x, LAND_Y - 0.05, b.z), q, v3(b.s, b.s * (0.85 + b.k * 0.2), b.s));
      mesh.setMatrixAt(i, m4);
      mesh.setColorAt(i, c.setRGB(b.k * 0.95, b.k, b.k * 0.85));
      if (b.berries) berries.setMatrixAt(bi++, m4);
    });
    this.bushes = { mesh, berries, list, withBerries };
  }

  // ---------------------------------------------------------------- fallen logs
  buildLogs() {
    const r = this.rnd, list = [];
    for (const t of TREES) {
      if (t.wild || r() > 0.06) continue;
      const a = r() * 6.3, d = 3 + r() * 3, x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d;
      if (this.open(x, z, 2.2) && !this.treeNear(x, z, 2.2)) list.push({ x, z, yaw: r() * 6.3, len: 2.2 + r() * 2, rad: 0.18 + r() * 0.12 });
    }
    const bark = faceted(new THREE.CylinderGeometry(1, 1, 1, 7, 1, true).rotateZ(Math.PI / 2));
    const ends = faceted(mergeGeometries([-0.5, 0.5].map((x) => flat(new THREE.CircleGeometry(1, 7).rotateY(x < 0 ? -Math.PI / 2 : Math.PI / 2).translate(x, 0, 0)))));
    const barkMesh = this.instanced(bark, new THREE.MeshStandardMaterial({ color: 0x7a5232, roughness: 1, flatShading: true }), list.length);
    const endMesh = this.instanced(ends, new THREE.MeshStandardMaterial({ color: 0xd8b07a, roughness: 1 }), list.length, false);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
    list.forEach((l, i) => {
      q.setFromAxisAngle(v3(0, 1, 0), l.yaw);
      m4.compose(v3(l.x, LAND_Y + l.rad * 0.85, l.z), q, v3(l.len, l.rad, l.rad));
      barkMesh.setMatrixAt(i, m4);
      endMesh.setMatrixAt(i, m4);
    });
  }

  // ---------------------------------------------------------------- mushrooms
  buildMushrooms() {
    const r = this.rnd, list = [];
    for (const t of TREES) {
      if (r() > 0.22) continue;
      const n = 2 + Math.floor(r() * 4), a0 = r() * 6.3;
      for (let i = 0; i < n; i++) {
        const a = a0 + (r() - 0.5) * 1.4, d = 0.9 + r() * 1.3, x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d;
        const g = groundAt(x, z);
        if (g.kind === 'land' && !g.bridge) list.push({ x, z, s: 0.6 + r() * 0.8, red: r() < 0.55, yaw: r() * 6.3, wild: t.wild });
      }
    }
    const stem = paint(flat(new THREE.CylinderGeometry(0.035, 0.05, 0.16, 6).translate(0, 0.08, 0)), 0xf4ecd8, { cap: 0 });
    const cap = paint(flat(new THREE.SphereGeometry(0.11, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.7, 1).translate(0, 0.15, 0)), 0xffffff, { cap: 1 });
    const spots = paint(flat(mergeGeometries(Array.from({ length: 5 }, (_, i) => {
      const a = i * 1.26 + 0.3, up = i === 4 ? 1 : 0.6;
      return flat(new THREE.IcosahedronGeometry(0.018, 0).translate(Math.cos(a) * 0.1 * (1 - up * 0.6), 0.15 + up * 0.075, Math.sin(a) * 0.1 * (1 - up * 0.6)));
    }))), 0xffffff, { cap: 0 });
    const geo = mergeGeometries([stem, cap, spots]);
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
    // The cap takes each mushroom's own color; stems and spots stay white
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float cap;')
        .replace('#include <color_vertex>', '#include <color_vertex>\n#ifdef USE_INSTANCING_COLOR\n vColor.rgb = mix(color.rgb, instanceColor.rgb, cap);\n#endif');
    };
    mat.customProgramCacheKey = () => 'mushroom';
    const mesh = this.instanced(geo, mat, list.length, false);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
    list.forEach((m, i) => {
      q.setFromAxisAngle(v3(0, 1, 0), m.yaw);
      m4.compose(v3(m.x, LAND_Y, m.z), q, v3(m.s, m.s, m.s));
      mesh.setMatrixAt(i, m4);
      mesh.setColorAt(i, m.red ? c.setHex(0xd83a2a) : c.setHex(0xb88a58));
    });
    this.mushrooms = { mesh, list };
  }

  // ---------------------------------------------------------------- reeds
  // Clumps of reeds and cattails standing along the lake shores and riverbanks
  buildReeds() {
    const r = this.rnd, list = [];
    const clump = (x, z) => {
      const g = groundAt(x, z);
      if (g.bridge) return;
      const n = 3 + Math.floor(r() * 5);
      for (let i = 0; i < n; i++) list.push({ x: x + (r() - 0.5) * 1.4, z: z + (r() - 0.5) * 1.4, h: 0.9 + r() * 0.9, lean: (r() - 0.5) * 0.35, yaw: r() * 6.3, tail: r() < 0.35 });
    };
    for (const l of LAKES) {
      const n = Math.round(l.r * 2 * Math.PI / 9);
      for (let k = 0; k < n; k++) {
        if (r() < 0.35) continue;
        const a = (k / n) * Math.PI * 2 + r() * 0.05, d = l.r + 0.5 + r() * 2.5;
        clump(l.x + Math.cos(a) * d, l.z + Math.sin(a) * d);
      }
    }
    for (const rv of RIVERS) {
      for (let k = 1; k < rv.pts.length; k++) {
        const a = rv.pts[k - 1], b = rv.pts[k], len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        const nx = -(b.z - a.z) / len, nz = (b.x - a.x) / len;
        for (let s = 0; s < len; s += 12) {
          if (r() < 0.45) continue;
          const t = s / len, side = r() < 0.5 ? -1 : 1, off = rv.w / 2 + 0.6 + r() * 1.5;
          clump(a.x + (b.x - a.x) * t + nx * off * side, a.z + (b.z - a.z) * t + nz * off * side);
        }
      }
    }
    const blade = flat(new THREE.ConeGeometry(0.03, 1, 4, 1).translate(0, 0.5, 0));
    const tail = flat(new THREE.CylinderGeometry(0.045, 0.045, 0.2, 6).translate(0, 0.86, 0));
    const blades = this.instanced(blade, this.swaying(new THREE.MeshStandardMaterial({ color: 0x6f9e3c, roughness: 0.9 }), 0.09, true), list.length, false);
    const tails = list.filter((k) => k.tail);
    const tailMesh = this.instanced(tail, this.swaying(new THREE.MeshStandardMaterial({ color: 0x6a4224, roughness: 1 }), 0.09, true), tails.length, false);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    let ti = 0;
    list.forEach((k, i) => {
      q.setFromEuler(e.set(k.lean, k.yaw, k.lean * 0.6, 'XYZ'));
      m4.compose(v3(k.x, LAND_Y, k.z), q, v3(1, k.h, 1));
      blades.setMatrixAt(i, m4);
      if (k.tail) tailMesh.setMatrixAt(ti++, m4);
    });
  }

  // ---------------------------------------------------------------- foam
  // Waves of white foam rolling up the beach all around the coast, and a soft
  // ripple of foam at the edge of each lake.
  buildFoam() {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: this.time },
      transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
      vertexShader: /* glsl */`
        attribute float across;
        varying float vA, vS;
        varying float vDepth;
        void main() {
          vA = across; vS = uv.x;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vDepth = -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        uniform float uTime;
        varying float vA, vS, vDepth;
        void main() {
          // Two sets of waves washing in (across: 1 out at sea, 0 up the beach)
          float wobble = sin(vS * 0.9) * 0.12 + sin(vS * 2.7 + uTime * 0.4) * 0.05;
          float w1 = fract(uTime * 0.11 + vA * 1.6 + wobble);
          float w2 = fract(uTime * 0.11 + vA * 1.6 + wobble + 0.5);
          float band = smoothstep(0.82, 0.92, w1) * (1.0 - smoothstep(0.94, 1.0, w1)) + smoothstep(0.82, 0.92, w2) * (1.0 - smoothstep(0.94, 1.0, w2)) * 0.7;
          float lace = 0.6 + 0.4 * sin(vS * 11.0 + vA * 20.0 + uTime) * sin(vS * 5.3 - uTime * 0.7);
          float edge = smoothstep(0.0, 0.15, vA) * (1.0 - smoothstep(0.55, 1.0, vA));
          float a = band * lace * edge * 0.85 + (1.0 - smoothstep(0.0, 0.2, vA)) * 0.25 * lace;
          a *= 1.0 - smoothstep(250.0, 650.0, vDepth);
          gl_FragColor = vec4(vec3(0.96, 0.99, 1.0), a);
        }`,
    });
    // A ring of quads following an outline: inner edge (across 0) to outer (across 1)
    const ring = (n, at, y) => {
      const pos = [], uv = [], across = [], idx = [];
      let s = 0;
      for (let k = 0; k <= n; k++) {
        const a = (k / n) * Math.PI * 2, [ix, iz, ox, oz] = at(a);
        if (k) s += Math.hypot(ix - pos[(k - 1) * 6], iz - pos[(k - 1) * 6 + 2]);
        pos.push(ix, y, iz, ox, y, oz);
        uv.push(s / 4, 0, s / 4, 1);
        across.push(0, 1);
        if (k) { const i = k * 2; idx.push(i - 2, i - 1, i, i - 1, i + 1, i); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setAttribute('across', new THREE.Float32BufferAttribute(across, 1));
      g.setIndex(idx);
      const m = new THREE.Mesh(g, mat);
      m.frustumCulled = false;
      m.renderOrder = 1;
      this.scene.add(m);
      return m;
    };
    // The sea meets the beach about 8 m past the coast line (the ground slopes
    // down under the sea there, render/world.js buildIslands)
    ring(1400, (a) => {
      const c = Math.cos(a), s = -Math.sin(a), r = coastR(c, s);
      return [c * (r + 6), s * (r + 6), c * (r + 22), s * (r + 22)];
    }, 0.05);
    for (const l of LAKES) {
      ring(Math.round(l.r * 0.8), (a) => {
        const c = Math.cos(a), s = Math.sin(a);
        return [l.x + c * l.r, l.z + s * l.r, l.x + c * (l.r - 5), l.z + s * (l.r - 5)];
      }, LAND_Y + 0.07);
    }
  }

  // ---------------------------------------------------------------- swaying
  // Bends an instanced plant's material in the wind: more at the top, each
  // plant on its own beat.
  swaying(mat, amount, tall = false) {
    const time = this.time;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uWind = time;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>\nuniform float uWind;\n${WIND_GLSL}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          #ifdef USE_INSTANCING
            vec2 plantAt = instanceMatrix[3].xz;
          #else
            vec2 plantAt = vec2(0.0);
          #endif
          float bendUp = ${tall ? 'position.y * position.y' : 'max(position.y, 0.0)'};
          float gustNow = windAt(plantAt, uWind);
          transformed.x += gustNow * ${amount.toFixed(3)} * bendUp;
          transformed.z += (gustNow * 0.4 + sin(uWind * 1.7 + plantAt.x) * 0.3) * ${(amount * 0.6).toFixed(3)} * bendUp;`);
    };
    mat.customProgramCacheKey = () => `sway${amount}${tall}`;
    return mat;
  }

  // The trees' leaves and pine needles sway too (render/world.js buildTrees)
  swayTrees() {
    const T = this.ws.trees;
    if (!T) return;
    this.swaying(T.leaves.material, 0.1);
    this.swaying(T.cones.material, 0.05);
    T.leaves.material.needsUpdate = T.cones.material.needsUpdate = true;
  }

  // ---------------------------------------------------------------- wildflowers
  // Drawn like the grass (render/grass.js): one square of flowers that
  // repeats around the camera, placed on the GPU, growing only where the
  // grass map says grass grows, in patches of mostly one color.
  buildFlowers() {
    const G = this.ws.grass.uniforms, TILE = 72, COUNT = 16000;
    const stem = paint(flat(new THREE.CylinderGeometry(0.008, 0.012, 0.5, 3, 1, true).translate(0, 0.25, 0)), 0x4f8f2e, { petal: 0 });
    const leaf = paint(flat(new THREE.PlaneGeometry(0.05, 0.13).rotateZ(0.6).translate(0.04, 0.16, 0)), 0x5a9a34, { petal: 0 });
    const cup = paint(flat(new THREE.ConeGeometry(0.1, 0.05, 6, 1, true).rotateX(Math.PI).translate(0, 0.525, 0)), 0xffffff, { petal: 1 });
    const middle = paint(flat(new THREE.OctahedronGeometry(0.028, 0).translate(0, 0.55, 0)), 0xffd23a, { petal: 0 });
    const flower = mergeGeometries([stem, leaf, cup, middle]);
    const geo = new THREE.InstancedBufferGeometry();
    for (const k of ['position', 'uv', 'color', 'petal']) geo.setAttribute(k, flower.attributes[k]);
    const n = flower.attributes.position.count;
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: n * 3 }, (_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    const r = rng(77), data = new Float32Array(COUNT * 4);
    for (let i = 0; i < COUNT; i++) data.set([r() * TILE, r() * TILE, r(), r()], i * 4);
    geo.setAttribute('flower', new THREE.InstancedBufferAttribute(data, 4));
    geo.instanceCount = COUNT;
    const uniforms = { uTime: this.time, uCenter: G.uCenter, uMask: G.uMask, uMapMin: G.uMapMin, uMapSize: G.uMapSize, uLandY: G.uLandY, uFTile: { value: TILE }, uFRadius: { value: 40 } };
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          uniform float uTime, uMapSize, uLandY, uFTile, uFRadius;
          uniform vec3 uCenter;
          uniform vec2 uMapMin;
          uniform sampler2D uMask;
          attribute vec4 flower;
          attribute float petal;
          ${WIND_GLSL}
          float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          vec3 flowerColor(float k) {
            if (k < 0.2) return vec3(0.95, 0.25, 0.3);    // red
            if (k < 0.4) return vec3(1.0, 0.85, 0.2);     // yellow
            if (k < 0.6) return vec3(1.0, 1.0, 1.0);      // white
            if (k < 0.8) return vec3(0.65, 0.45, 1.0);    // purple
            return vec3(1.0, 0.55, 0.8);                  // pink
          }`)
        .replace('#include <color_vertex>', `#include <color_vertex>
          // This flower's copy nearest the camera
          vec2 fHome = flower.xy;
          vec2 fSpot = fHome + uFTile * floor((uCenter.xz - fHome) / uFTile + 0.5);
          vec4 fMask = texture2D(uMask, (fSpot - uMapMin) / uMapSize);
          // Patches: big soft blobs where flowers grow thick, few elsewhere
          float patchN = sin(fSpot.x * 0.11 + sin(fSpot.y * 0.07) * 2.0) * cos(fSpot.y * 0.09 - sin(fSpot.x * 0.05) * 1.7);
          float thick = fMask.a * (smoothstep(0.15, 0.6, patchN) + 0.04);
          float fFar = distance(fSpot, uCenter.xz);
          float fGrow = step(flower.z, thick) * smoothstep(uFRadius, uFRadius * 0.6, fFar);
          float fSize = fGrow * (0.75 + flower.w * 0.6);
          // Mostly the patch's own color, with a few others mixed in
          float patchK = hash2(floor(fSpot / 9.0));
          float pick = flower.z < thick * 0.75 ? patchK : fract(flower.w * 7.31);
          vColor.rgb *= mix(vec3(1.0), flowerColor(pick), petal);`)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
        .replace('#include <begin_vertex>', `
          float fTurn = flower.w * 40.0, fc = cos(fTurn), fs = sin(fTurn);
          vec3 transformed = vec3(position.x * fc - position.z * fs, position.y, position.x * fs + position.z * fc) * fSize;
          transformed *= step(0.0001, fSize);
          float fGust = windAt(fSpot, uTime);
          float fBend = position.y * position.y * 1.6 * fSize;
          transformed.x += fGust * 0.12 * fBend;
          transformed.z += sin(uTime * 2.1 + fSpot.x * 0.7) * 0.04 * fBend;
          transformed.xz += fSpot;
          transformed.y += uLandY + 0.01;`);
    };
    mat.customProgramCacheKey = () => 'flowers';
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    this.flowers = mesh;
  }

  // ---------------------------------------------------------------- flapping wings
  // A material whose wings (vertices away from the middle, |x|) beat up and
  // down; each instance flaps on its own beat (from where it is).
  flapping(color, speed, depth, opts = {}) {
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.9, side: THREE.DoubleSide, ...opts });
    const time = this.time;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uFlapT = time;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uFlapT;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          #ifdef USE_INSTANCING
            float flapBeat = dot(instanceMatrix[3].xyz, vec3(1.7, 3.1, 2.3));
          #else
            float flapBeat = 0.0;
          #endif
          float wingOut = abs(position.x);
          transformed.y += sin(uFlapT * ${speed.toFixed(2)} + flapBeat) * wingOut * ${depth.toFixed(2)};
          transformed.x *= 1.0 - abs(sin(uFlapT * ${speed.toFixed(2)} + flapBeat)) * 0.25 * step(0.01, wingOut);`);
    };
    mat.customProgramCacheKey = () => `flap${speed}${depth}`;
    return mat;
  }

  // ---------------------------------------------------------------- birds
  // Flocks wheeling slowly over the land by day. Each flock circles a spot on
  // a big grid that repeats around the first player, so there are always a
  // few in the sky wherever you go.
  buildBirds() {
    const body = flat(new THREE.ConeGeometry(0.09, 0.5, 4).rotateX(Math.PI / 2));
    const wings = flat(new THREE.BufferGeometry().setFromPoints([
      v3(0, 0, 0.12), v3(-0.75, 0.02, -0.05), v3(0, 0, -0.12),
      v3(0, 0, 0.12), v3(0, 0, -0.12), v3(0.75, 0.02, -0.05),
    ]));
    body.deleteAttribute('uv'); body.deleteAttribute('normal'); wings.deleteAttribute('uv');
    const geo = mergeGeometries([body, wings]);
    geo.computeVertexNormals();
    const r = rng(9), PER = 9;
    this.flocks = Array.from({ length: 7 }, (_, f) => ({
      hx: (r() - 0.5) * 700, hz: (r() - 0.5) * 700, y: 26 + r() * 22, rad: 18 + r() * 30, speed: (0.12 + r() * 0.1) * (r() < 0.5 ? -1 : 1), ph: r() * 6.3,
      birds: Array.from({ length: PER }, (_, i) => ({ dx: (r() - 0.5) * 9, dy: (r() - 0.5) * 3, dz: (r() - 0.5) * 9, ph: r() * 6.3, s: 0.8 + r() * 0.5 })),
    }));
    this.birds = this.instanced(geo, this.flapping(0x3a3a44, 9, 0.55), this.flocks.length * PER, false);
    this.birds.frustumCulled = false;
    this.BIRD_TILE = 700;
  }

  // ---------------------------------------------------------------- butterflies
  buildButterflies() {
    const wing = (side) => {
      const g = new THREE.BufferGeometry().setFromPoints([
        v3(0, 0, 0.02), v3(side * 0.12, 0, 0.1), v3(side * 0.13, 0, -0.01),
        v3(0, 0, 0.0), v3(side * 0.13, 0, -0.01), v3(side * 0.08, 0, -0.1),
      ]);
      return g;
    };
    const geo = mergeGeometries([wing(-1), wing(1)]);
    geo.computeVertexNormals();
    const N = 26, r = rng(5);
    this.flies = Array.from({ length: N }, () => ({ hx: r() * 50, hz: r() * 50, ph: r() * 6.3, sp: 0.6 + r() * 0.8, y: 0.4 + r() * 0.9, ok: false, key: '' }));
    const mesh = this.instanced(geo, this.flapping(0xffffff, 22, 1.1), N, false);
    mesh.frustumCulled = false;
    const c = new THREE.Color(), colors = [0xff9a2a, 0xffe14a, 0xffffff, 0x6ab0ff, 0xff6ab4];
    for (let i = 0; i < N; i++) mesh.setColorAt(i, c.setHex(colors[i % colors.length]));
    this.butterflies = mesh;
    this.FLY_TILE = 50;
  }

  // ---------------------------------------------------------------- fireflies
  buildFireflies() {
    const N = 600, TILE = 60, r = rng(13), pos = new Float32Array(N * 3), seed = new Float32Array(N);
    for (let i = 0; i < N; i++) { pos.set([r() * TILE, 0.3 + r() * 2.4, r() * TILE], i * 3); seed[i] = r(); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
    const G = this.ws.grass && this.ws.grass.uniforms;
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: this.time, uNight: this.night, uCenter: G ? G.uCenter : { value: new THREE.Vector3() }, uTile: { value: TILE }, uLandY: { value: LAND_Y }, uPx: { value: window.devicePixelRatio || 1 } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      vertexShader: /* glsl */`
        uniform float uTime, uNight, uTile, uLandY, uPx;
        uniform vec3 uCenter;
        attribute float seed;
        varying float vGlow;
        void main() {
          vec2 home = position.xz;
          vec2 spot = home + uTile * floor((uCenter.xz - home) / uTile + 0.5);
          float t = uTime * (0.3 + seed * 0.4) + seed * 50.0;
          vec3 p = vec3(spot.x + sin(t) * 1.5, uLandY + position.y + sin(t * 1.7) * 0.4, spot.y + cos(t * 0.8) * 1.5);
          float blink = 0.12 + 0.88 * pow(max(0.0, sin(uTime * (1.2 + seed) + seed * 30.0)), 3.0);
          float far = distance(spot, uCenter.xz);
          vGlow = blink * uNight * (1.0 - smoothstep(uTile * 0.38, uTile * 0.5, far));
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = (3.0 + 60.0 * vGlow / max(1.0, -mv.z * 0.3)) * uPx;
        }`,
      fragmentShader: /* glsl */`
        varying float vGlow;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float a = (smoothstep(0.5, 0.0, d) * 0.7 + smoothstep(0.18, 0.0, d)) * vGlow;
          gl_FragColor = vec4(vec3(0.75, 1.0, 0.35) * a, a);
        }`,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    this.scene.add(pts);
    this.fireflies = pts;
  }

  // ---------------------------------------------------------------- war and peace
  // At war the battlefield's bushes, berries and mushrooms are gone (the
  // trees there are dead too); in peacetime they grow back.
  setPeace(peace) {
    if (this.peace === peace) return;
    this.peace = peace;
    const ws = this.ws, zero = new THREE.Matrix4().makeScale(0, 0, 0);
    const toggle = (mesh, list) => {
      if (!mesh.userData.base) mesh.userData.base = list.map((_, i) => { const m = new THREE.Matrix4(); mesh.getMatrixAt(i, m); return m; });
      list.forEach((b, i) => mesh.setMatrixAt(i, !peace && !b.wild && ws.safeGreen(b.x, b.z) < 0.5 ? zero : mesh.userData.base[i]));
      mesh.instanceMatrix.needsUpdate = true;
    };
    toggle(this.bushes.mesh, this.bushes.list);
    toggle(this.bushes.berries, this.bushes.withBerries);
    toggle(this.mushrooms.mesh, this.mushrooms.list);
  }

  // ---------------------------------------------------------------- every frame
  update(dt, center) {
    const ws = this.ws, w = ws.w, t = (this.time.value += dt);
    if (this.peace !== ws.peace) this.setPeace(ws.peace);
    const day = w.daylight ?? 1;
    this.night.value = clamp((0.45 - day) / 0.35, 0, 1) * (ws.peace ? 1 : 0.4);
    this.fireflies.visible = this.night.value > 0.01;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();

    // Birds: only by day
    this.birds.visible = day > 0.25;
    if (this.birds.visible) {
      const T = this.BIRD_TILE;
      let k = 0;
      for (const f of this.flocks) {
        const cx = f.hx + T * Math.floor((center.x - f.hx) / T + 0.5), cz = f.hz + T * Math.floor((center.z - f.hz) / T + 0.5);
        const a = f.ph + t * f.speed, dir = Math.sign(f.speed);
        const fx = cx + Math.cos(a) * f.rad, fz = cz + Math.sin(a) * f.rad;
        const yaw = Math.atan2(-Math.sin(a) * dir, Math.cos(a) * dir);   // facing along the circle
        for (const b of f.birds) {
          const bob = Math.sin(t * 0.9 + b.ph) * 0.8;
          p.set(fx + b.dx + Math.sin(t * 0.5 + b.ph) * 1.2, LAND_Y + f.y + b.dy + bob, fz + b.dz + Math.cos(t * 0.6 + b.ph) * 1.2);
          q.setFromEuler(e.set(0, yaw, -0.25 * dir, 'YXZ'));
          m4.compose(p, q, s.setScalar(b.s));
          this.birds.setMatrixAt(k++, m4);
        }
      }
      this.birds.instanceMatrix.needsUpdate = true;
    }

    // Butterflies: by day, over the grass near the player, not in the war's battlefield
    this.butterflies.visible = day > 0.35;
    if (this.butterflies.visible) {
      const T = this.FLY_TILE;
      this.flies.forEach((f, i) => {
        const bx = f.hx + T * Math.floor((center.x - f.hx) / T + 0.5), bz = f.hz + T * Math.floor((center.z - f.hz) / T + 0.5);
        const key = `${bx | 0},${bz | 0}`;
        if (key !== f.key) {
          f.key = key;
          const g = groundAt(bx, bz);
          f.ok = g.kind === 'land' && !g.maze && Math.hypot(bx, bz) < coastR(bx, bz) - 25 && (ws.peace || ws.safeGreen(bx, bz) > 0.6);
        }
        const tt = t * f.sp + f.ph;
        p.set(bx + Math.sin(tt * 0.7) * 3 + Math.sin(tt * 2.3) * 0.5, LAND_Y + f.y + Math.abs(Math.sin(tt * 1.9)) * 0.5, bz + Math.cos(tt * 0.5) * 3 + Math.cos(tt * 2.9) * 0.5);
        const yaw = Math.atan2(Math.cos(tt * 0.7) * 0.7, -Math.sin(tt * 0.5) * 0.5);
        q.setFromEuler(e.set(0, yaw, 0, 'XYZ'));
        m4.compose(p, q, s.setScalar(f.ok ? 1.3 : 0));
        this.butterflies.setMatrixAt(i, m4);
      });
      this.butterflies.instanceMatrix.needsUpdate = true;
    }
  }
}
