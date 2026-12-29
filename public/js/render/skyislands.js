// The Sky Islands map for Mega Mix (game/maps.js): the same land as the
// Countryside, floating high in the sky. Where the Countryside has water
// (the sea, the lakes and the rivers) there's nothing but sky and a sea of
// clouds far below. The rivers become deep gaps that split the land into
// islands, and their bridges cross the gaps.
//
// Only the look changes: water already stops you on foot and in the car
// (game/world.js groundAt says 'sea'), so the edges work like cliffs, and
// everything else in the game plays the same.
//
//   voidMask()          which parts of the ground are open sky (the ground
//                       material cuts them out: render/real.js groundMaterial)
//   new SkyIslands(ws)  rock cliffs around every edge, rock under the
//                       islands, and the clouds below
import * as THREE from '../../vendor/three.module.js';
import { ISLANDS, LAKES, RIVERS, LAND_Y, CONTINENT_R, coastR, groundAt } from '../game/world.js';
import { surface } from './real.js';

export const CLOUD_Y = -70;          // the top of the sea of clouds
const WALL_ROWS = [                  // how far down each row of a cliff is, and how far it leans in under the land
  [LAND_Y + 0.02, 0], [LAND_Y - 1.2, 0.9], [-5, 1.6], [-14, 2.4], [-28, 3.4], [-46, 4.4], [CLOUD_Y - 12, 5.5],
];
const COAST_LEAN = 6;                // the big outside cliff leans in this much more for each row (floating-island shape)

// A little seeded random, so the rocks are the same every time
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
const bumpy = (x, z, k) => Math.sin(x * 0.31 + k * 1.7) * Math.cos(z * 0.27 - k * 2.3) + Math.sin((x + z) * 0.11 + k) * 0.5;

// ------------------------------------------------------------------ the holes
// A map of the ground, one texel every ~1.6 m: 1 where it's open sky (past
// the coast, in a lake, in a river), 0 on land, smooth along the edges so the
// cut follows a clean curve.
export function voidMask() {
  const N = 2048, H = CONTINENT_R + 200, step = (H * 2) / N, data = new Uint8Array(N * N);
  const put = (i, j, v) => { const k = j * N + i, b = Math.round(Math.min(1, Math.max(0, v)) * 255); if (b > data[k]) data[k] = b; };
  const edge = (inside) => inside / step + 0.5;   // meters inside an edge -> how much of the texel is past it
  // Past the coast
  for (let j = 0; j < N; j++) {
    const z = -H + (j + 0.5) * step;
    for (let i = 0; i < N; i++) {
      const x = -H + (i + 0.5) * step, d = Math.hypot(x, z);
      if (d > CONTINENT_R - 100) put(i, j, edge(d - coastR(x, z)));
    }
  }
  // Fill in a box of texels from a "how far inside" function
  const area = (x0, x1, z0, z1, inside) => {
    const i0 = Math.max(0, Math.floor((x0 + H) / step)), i1 = Math.min(N - 1, Math.ceil((x1 + H) / step));
    const j0 = Math.max(0, Math.floor((z0 + H) / step)), j1 = Math.min(N - 1, Math.ceil((z1 + H) / step));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) put(i, j, edge(inside(-H + (i + 0.5) * step, -H + (j + 0.5) * step)));
  };
  for (const l of LAKES) area(l.x - l.r - 4, l.x + l.r + 4, l.z - l.r - 4, l.z + l.r + 4, (x, z) => l.r - Math.hypot(x - l.x, z - l.z));
  for (const rv of RIVERS) {
    const half = rv.w / 2;
    for (const g of rv.segs) {
      const dx = g.bx - g.ax, dz = g.bz - g.az, L2 = g.len * g.len || 1;
      area(Math.min(g.ax, g.bx) - half - 4, Math.max(g.ax, g.bx) + half + 4, Math.min(g.az, g.bz) - half - 4, Math.max(g.az, g.bz) + half + 4, (x, z) => {
        const u = Math.min(1, Math.max(0, ((x - g.ax) * dx + (z - g.az) * dz) / L2));
        return half - Math.hypot(x - g.ax - dx * u, z - g.az - dz * u);
      });
    }
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RedFormat, THREE.UnsignedByteType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return { tex, half: H };
}

// ------------------------------------------------------------------ the rocks
export class SkyIslands {
  constructor(ws) {
    this.ws = ws;
    this.scene = ws.scene;
    this.rnd = rng(777);
    this.rock = surface('rock', { mode: 'tri', scale: 6, bump: 1.3, vertexColors: true, side: THREE.DoubleSide });
    this.buildCliffs();
    this.buildFloaters();
    this.buildClouds();
  }

  // A cliff along an edge: `pts` run along the top of the edge, `land` gives
  // the way back onto the land from each point (a unit x, z). Bits where the
  // land side is itself open sky (where a river runs into a lake or the sea,
  // or two rivers meet) are left out, so no wall stands in the middle of a gap.
  cliff(pts, land, lean = 0) {
    const runs = [];
    let run = [];
    pts.forEach((p, k) => {
      const n = land(p, k), g = groundAt(p.x + n.x * 1.5, p.z + n.z * 1.5);
      if (g.kind === 'sea') { if (run.length > 1) runs.push(run); run = []; return; }
      run.push({ ...p, nx: n.x, nz: n.z });
    });
    if (run.length > 1) runs.push(run);
    const dirt = new THREE.Color(0x8a6844), rockTop = new THREE.Color(0xb0a89a), rockLow = new THREE.Color(0x6c6874), c = new THREE.Color();
    for (const r of runs) {
      const pos = [], col = [], idx = [], R = WALL_ROWS.length;
      r.forEach((p, k) => {
        WALL_ROWS.forEach(([y, inward], row) => {
          const jag = row ? bumpy(p.x, p.z, row) * 1.6 + bumpy(p.x * 3.7, p.z * 3.7, row + 4) * (0.5 + row * 0.25) : 0;
          const inn = inward + jag + lean * row;
          pos.push(p.x + p.nx * inn, y + (row && row < R - 1 ? bumpy(p.z, p.x, row) * 1.2 : 0), p.z + p.nz * inn);
          const t = row / (R - 1);
          if (row <= 1) c.copy(dirt); else c.copy(rockTop).lerp(rockLow, t);
          c.multiplyScalar(0.9 + 0.2 * (bumpy(p.x * 3, p.z * 3, 7) * 0.5 + 0.5));
          col.push(c.r, c.g, c.b);
          if (k && row) { const a = (k - 1) * R + row - 1, b = k * R + row - 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
        });
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, this.rock);
      m.receiveShadow = true;
      this.scene.add(m);
    }
  }

  buildCliffs() {
    // The outside edge, all the way round (in fine steps so river mouths open cleanly)
    const coast = [], N = 2400;
    for (let k = 0; k <= N; k++) {
      const a = (k / N) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), r = coastR(c, s);
      coast.push({ x: c * r, z: s * r, a });
    }
    this.cliff(coast, (p) => ({ x: -Math.cos(p.a), z: -Math.sin(p.a) }), COAST_LEAN);
    // Around each lake
    for (const l of LAKES) {
      const pts = [], n = Math.ceil(l.r * 2 * Math.PI / 3);
      for (let k = 0; k <= n; k++) { const a = (k / n) * Math.PI * 2; pts.push({ x: l.x + Math.cos(a) * l.r, z: l.z + Math.sin(a) * l.r, a }); }
      this.cliff(pts, (p) => ({ x: Math.cos(p.a), z: Math.sin(p.a) }), 1.2);
    }
    // Both sides of every river (now a gap)
    for (const rv of RIVERS) {
      const side = (sgn) => {
        const pts = [], norms = [];
        rv.pts.forEach((p, k) => {
          const a = rv.pts[Math.max(0, k - 1)], b = rv.pts[Math.min(rv.pts.length - 1, k + 1)];
          const tl = Math.hypot(b.x - a.x, b.z - a.z) || 1, nx = -(b.z - a.z) / tl * sgn, nz = (b.x - a.x) / tl * sgn;
          pts.push({ x: p.x + nx * rv.w / 2, z: p.z + nz * rv.w / 2 });
          norms.push({ x: nx, z: nz });
        });
        this.cliff(pts, (p, k) => norms[k], 0.8);
      };
      side(1); side(-1);
    }
  }

  // The islands out past the coast and in the lakes: a lawn on top of a
  // big point of rock hanging under it
  buildFloaters() {
    const r = this.rnd;
    for (const is of ISLANDS) {
      if (!is.island) continue;
      const R = is.r, deep = R * 1.5 + 20, seg = 28, rows = 6;
      const pos = [], col = [], idx = [];
      const top = new THREE.Color(0x8a6844), mid = new THREE.Color(0xa8a094), low = new THREE.Color(0x605c68), c = new THREE.Color();
      for (let row = 0; row <= rows; row++) {
        const t = row / rows, rr = R * (1 - t ** 1.4) * (row ? 0.96 : 1.0), y = LAND_Y - 0.2 - t * deep;
        for (let k = 0; k <= seg; k++) {
          const a = (k / seg) * Math.PI * 2, jag = row && row < rows ? (r() - 0.5) * R * 0.12 : 0;
          pos.push(is.x + Math.cos(a) * (rr + jag), y + (row && row < rows ? (r() - 0.5) * 3 : 0), is.z + Math.sin(a) * (rr + jag));
          if (row === 0) c.copy(top); else c.copy(mid).lerp(low, t);
          col.push(c.r, c.g, c.b);
          if (row && k) { const a0 = (row - 1) * (seg + 1) + k - 1, b0 = row * (seg + 1) + k - 1; idx.push(a0, b0, a0 + 1, a0 + 1, b0, b0 + 1); }
        }
      }
      // close the seam where k = 0 and k = seg meet (same spot, different jag)
      for (let row = 1; row < rows; row++) {
        const a = row * (seg + 1), b = row * (seg + 1) + seg;
        for (let q = 0; q < 3; q++) pos[b * 3 + q] = pos[a * 3 + q];
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, this.rock);
      m.castShadow = m.receiveShadow = true;
      this.scene.add(m);
      // A few little rocks floating near the big ones
      for (let k = 0; k < 3; k++) {
        const a = r() * Math.PI * 2, d = R + 14 + r() * 30, s = 3 + r() * 6;
        if (groundAt(is.x + Math.cos(a) * d, is.z + Math.sin(a) * d).kind !== 'sea') continue;
        const bit = new THREE.Mesh(new THREE.ConeGeometry(s, s * 2.2, 6, 1).rotateX(Math.PI), this.rock);
        bit.geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Array(bit.geometry.attributes.position.count * 3).fill(0.62), 3));
        bit.position.set(is.x + Math.cos(a) * d, LAND_Y - 6 - r() * 18, is.z + Math.sin(a) * d);
        bit.rotation.y = r() * 6;
        this.scene.add(bit);
      }
    }
  }

  // The sea of clouds far below: a soft white floor that drifts slowly, and
  // big puffs heaped up along the cliffs
  buildClouds() {
    const S = 256, cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const g = cv.getContext('2d');
    g.fillStyle = '#dfe9f6';
    g.fillRect(0, 0, S, S);
    const r = rng(31);
    for (let k = 0; k < 90; k++) {
      const x = r() * S, y = r() * S, rad = 12 + r() * 40;
      for (const [ox, oy] of [[0, 0], [S, 0], [-S, 0], [0, S], [0, -S]]) {   // drawn wrapped so the tiles join up
        const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, rad);
        gr.addColorStop(0, 'rgba(255,255,255,0.85)');
        gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr;
        g.beginPath(); g.arc(x + ox, y + oy, rad, 0, Math.PI * 2); g.fill();
      }
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(9000 / 260, 9000 / 260);
    this.cloudTex = tex;
    this.ws.waterTex.push(tex);   // drifts with the water (render/world.js update)
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0xffffff, map: tex, roughness: 1, metalness: 0 }));
    floor.position.y = CLOUD_Y;
    this.scene.add(floor);

    // Puffs: lumpy white balls, lit from above
    const spots = [];
    for (let k = 0; k < 520; k++) {
      const a = r() * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), d = coastR(c, s) + (r() - 0.25) * 160;
      spots.push([c * d, s * d, 16 + r() * 34]);
    }
    for (const l of LAKES) for (let k = 0; k < Math.round(l.r / 25); k++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * l.r * 0.8;
      spots.push([l.x + Math.cos(a) * d, l.z + Math.sin(a) * d, 10 + r() * 20]);
    }
    for (const is of ISLANDS) if (is.offshore) for (let k = 0; k < 10; k++) {
      const a = r() * Math.PI * 2, d = is.r * (0.8 + r() * 1.4);
      spots.push([is.x + Math.cos(a) * d, is.z + Math.sin(a) * d, 14 + r() * 26]);
    }
    const puff = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, flatShading: true }), spots.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    spots.forEach(([x, z, size], k) => {
      q.setFromEuler(e.set(0, r() * 6.3, 0));
      m4.compose(new THREE.Vector3(x, CLOUD_Y + size * 0.15, z), q, new THREE.Vector3(size, size * 0.45, size * (0.7 + r() * 0.6)));
      puff.setMatrixAt(k, m4);
    });
    puff.instanceMatrix.needsUpdate = true;
    this.scene.add(puff);
  }

  dispose() {
    const m = this.ws.voidMask;
    if (m) m.tex.dispose();
  }
}
