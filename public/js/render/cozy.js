// The cozy cartoon look for Mega Mix (render/world.js): bright flat colors,
// chunky low-poly trees and hills, turquoise water, a cheerful sky with puffy
// clouds, and round, big-headed people with dot eyes.
//
// Made for weak graphics chips (a 2013 Intel laptop GPU): no textures to
// sample on the land, no extra render passes. The sky's light
// (scene.environment) is re-made only when the sky's colors change a fair bit.
import * as THREE from '../../vendor/three.module.js';
import { mergeGeometries } from '../../vendor/addons/utils/BufferGeometryUtils.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// A tiny seeded random number generator
function rng(seed) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}
// Non-indexed with face normals: the crisp low-poly facets
const faceted = (g) => { const f = g.index ? g.toNonIndexed() : g; f.computeVertexNormals(); return f; };
const flat = (g) => (g.index ? g.toNonIndexed() : g);
const paint = (g, color) => {
  const c = new THREE.Color(color), n = g.attributes.position.count, arr = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i += 3) { arr[i] = c.r; arr[i + 1] = c.g; arr[i + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
};

// ------------------------------------------------------------------ colors
// The palette, in one place so the land, hills and trees match.
export const PALETTE = {
  grass: 0x7cbf4e, grassLight: 0x92cc5a, grassDark: 0x66ac46,
  sand: 0xf3dfa2, dirt: 0xc89a62, rock: 0xb4b2ac,
  mud: 0x8e6e48, scorch: 0x56463a, ash: 0xa49a8c,
  water: 0x38c4d4, lake: 0x46ccd6,
  leaf: 0x5cbc44, pine: 0x2f9a58, trunk: 0x9a6438,
};

// ------------------------------------------------------------------ water
// Gentle ripples: a small normal map (just enough for the sky's sparkle)
export function waterNormalTexture(aniso = 4) {
  const S = 128, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d'), img = g.createImageData(S, S), d = img.data;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const a = (x / S) * Math.PI * 2, b = (y / S) * Math.PI * 2;
      const dx = Math.cos(a * 3 + Math.sin(b * 2)) * 0.5 + Math.cos(a * 7 + b * 2) * 0.25;
      const dy = Math.cos(b * 4 + Math.sin(a * 2)) * 0.5 + Math.cos(b * 9 - a * 3) * 0.25;
      const len = Math.hypot(dx, dy, 3), k = (y * S + x) * 4;
      d[k] = (dx / len * 0.5 + 0.5) * 255; d[k + 1] = (dy / len * 0.5 + 0.5) * 255; d[k + 2] = (3 / len * 0.5 + 0.5) * 255; d[k + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  return t;
}
// Bright turquoise water with a soft shine from the sky
export function waterMaterial(normalMap, color = PALETTE.water) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.22, metalness: 0, normalMap, normalScale: new THREE.Vector2(0.18, 0.18), envMapIntensity: 0.7 });
}

// ------------------------------------------------------------------ sky
// A dome that follows the camera: a clear blue gradient, a soft round sun,
// puffy cartoon clouds with flat bright tops and shaded bottoms, and the moon.
const SKY_VERT = /* glsl */`
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww;   // always at the far end, behind everything
  }`;
const SKY_FRAG = /* glsl */`
  uniform vec3 uTop, uHorizon, uGround, uSunDir, uSunColor, uMoonDir, uCloudLit, uCloudShade;
  uniform float uSun, uMoon, uDisk, uTime, uCloudCover;
  varying vec3 vDir;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 3; i++) { v += noise(p) * a; p = p * 2.03 + 17.0; a *= 0.5; } return v; }
  void main() {
    vec3 d = normalize(vDir);
    float up = d.y;
    vec3 col = up > 0.0 ? mix(uHorizon, uTop, smoothstep(0.0, 0.6, up)) : mix(uHorizon, uGround, clamp(-up * 4.0, 0.0, 1.0));
    // The sun: a soft round disk with a warm halo
    float s = max(dot(d, uSunDir), 0.0);
    col += uSunColor * (pow(s, 8.0) * 0.22) * uSun;
    col = mix(col, uSunColor * 1.6, smoothstep(0.9975, 0.998, s) * uSun * uDisk);
    // The moon: a pale disk
    float m = max(dot(d, uMoonDir), 0.0);
    col = mix(col, vec3(0.95, 0.96, 1.0), smoothstep(0.9982, 0.9986, m) * uMoon * uDisk);
    // Puffy clouds: crisp edges, a bright top and a shaded underside
    if (up > 0.0) {
      vec2 uv = d.xz / (up + 0.15) * 1.1 + vec2(uTime * 0.005, uTime * 0.0015);
      float c = fbm(uv * 1.2);
      float edge = 1.0 - uCloudCover;
      float cover = smoothstep(edge, edge + 0.035, c) * smoothstep(0.02, 0.15, up);
      float lit = smoothstep(edge + 0.02, edge + 0.12, fbm(uv * 1.2 + vec2(0.0, 0.06)));
      vec3 cloud = mix(uCloudShade, uCloudLit, 0.35 + 0.65 * lit);
      col = mix(col, cloud, cover);
    }
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export class Sky {
  constructor(radius = 1200) {
    this.uniforms = {
      uTop: { value: new THREE.Color(0x3a9af0) }, uHorizon: { value: new THREE.Color(0xc4ecff) }, uGround: { value: new THREE.Color(0x9ad0e0) },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: new THREE.Color(0xfff6d0) }, uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
      uCloudLit: { value: new THREE.Color(0xffffff) }, uCloudShade: { value: new THREE.Color(0xc8d8ec) },
      uSun: { value: 1 }, uMoon: { value: 0 }, uDisk: { value: 1 }, uTime: { value: 0 }, uCloudCover: { value: 0.4 },
    };
    this.material = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, fog: false });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 16), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
    // A copy of the sky alone, to light the world from (see Environment)
    this.envScene = new THREE.Scene();
    this.envMesh = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), this.material);
    this.envScene.add(this.envMesh);
  }
}

// The world's soft fill light, taken from the sky. Rebuilt only when the sky
// has changed enough to notice (it changes slowly with the time of day).
export class Environment {
  constructor(renderer, sky) {
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.sky = sky;
    this.target = null;
    this.key = null;
  }
  // key: numbers describing the sky now. Returns the new env texture or null.
  update(key) {
    if (this.key && key.every((k, i) => Math.abs(k - this.key[i]) < 0.04)) return null;
    this.key = key.slice();
    const u = this.sky.uniforms;
    const disk = u.uDisk.value;
    u.uDisk.value = 0;      // no sun spot in reflections
    const old = this.target;
    this.target = this.pmrem.fromScene(this.sky.envScene, 0, 1, 500);
    u.uDisk.value = disk;
    if (old) old.dispose();
    return this.target.texture;
  }
  dispose() { if (this.target) this.target.dispose(); this.pmrem.dispose(); }
}

// ------------------------------------------------------------------ trees and hills
// Unit-sized low-poly shapes for the instanced trees (render/world.js
// buildTrees keeps its instance layout and scales these). Vertex colors give
// each facet a slightly different green, like a hand-painted toy.
export function treeGeometries() {
  const r = rng(7);
  const tint = (g, dark, light) => {
    const p = g.attributes.position, c = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i += 3) {
      // one shade per triangle: lighter higher up, plus a little random
      const y = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3;
      const k = clamp(dark + (light - dark) * (y + 0.5) + (r() - 0.5) * 0.08, 0, 1.3);
      for (let j = 0; j < 3; j++) c.set([k, k, k], (i + j) * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    return g;
  };
  // Round tree: a couple of chunky faceted balls
  const blob = (rad, x, y, z) => {
    const g = new THREE.IcosahedronGeometry(rad, 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const k = 0.92 + r() * 0.16; p.setXYZ(i, p.getX(i) * k + x, p.getY(i) * k * 0.9 + y, p.getZ(i) * k + z); }
    return flat(g);
  };
  const canopy = tint(faceted(mergeGeometries([blob(0.46, 0, 0, 0), blob(0.3, 0.3, -0.1, 0.12), blob(0.28, -0.28, -0.06, -0.14)])), 0.72, 1.12);
  // Pine: three stacked cones with few sides
  const pine = tint(faceted(mergeGeometries([[1, 0, 0.5], [0.74, 0.3, 0.45], [0.46, 0.58, 0.4]].map(([rad, y, h], i) => {
    const g = new THREE.ConeGeometry(rad, h, 7, 1);
    g.rotateY(i * 0.45);
    g.translate(0, y - 0.5 + h / 2, 0);
    return flat(g);
  }))), 0.7, 1.15);
  const trunk = faceted(new THREE.CylinderGeometry(0.17, 0.24, 1, 6));
  const branch = faceted(new THREE.CylinderGeometry(0.05, 0.1, 1, 5));
  return { canopy, pine, trunk, branch };
}

// A low-poly hill shaped like the game's cone (game/world.js groundAt), with a
// rounded top and a slightly lumpy outline. Faceted.
export function hillGeometry(r, h, seed = 1) {
  const rnd = rng(seed * 31 + 3);
  const g = new THREE.ConeGeometry(r, h, 14, 4);
  const p = g.attributes.position;
  const lumps = Array.from({ length: 15 }, () => 0.9 + rnd() * 0.2);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), d = Math.hypot(x, z);
    const t = (y + h / 2) / h;                         // 0 at the foot, 1 at the top
    const a = Math.atan2(z, x), seg = Math.round(((a / (Math.PI * 2)) + 1) % 1 * 14);
    const lump = t < 0.01 ? 1 : lumps[seg];            // the foot stays round (it meets the ground)
    const round = t > 0.75 ? 1 - (t - 0.75) * 0.8 : 1; // flatten the very tip
    const nd = d * lump, ny = (y + h / 2) * round - h / 2;
    if (d > 1e-4) { p.setX(i, x / d * nd); p.setZ(i, z / d * nd); }
    p.setY(i, ny);
  }
  return faceted(g);
}

// ------------------------------------------------------------------ people
// Round, chunky cartoon people: a big head with dot eyes, a pear-shaped body,
// stubby limbs and mitten hands. Same parts and pivots as the Dungeon's block
// people (DungeonScene.buildHumanoid), so every pose and weapon still works:
//   { root, body, legs[2], arms[2], head, torso, hand, offHand, mats, eyes }.
// Each body part is one mesh with its colors baked in (vertex colors), so a
// person is only six meshes, and people who look alike share their shapes.
const SHAPES = new Map();
const keep = (g) => { g.userData.keep = true; return g; };   // shared: never disposed with a figure
// One shared copy of each small shape (helmets, eyes...), made the first time
const shape = (k, make) => { if (!SHAPES.has(k)) SHAPES.set(k, keep(make())); return SHAPES.get(k); };
function baked(key, build) {
  let g = SHAPES.get(key);
  if (!g) {
    const parts = [];
    const add = (geo, color, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, rx = 0) => {
      const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, 0)), new THREE.Vector3(sx, sy, sz));
      const gg = paint(flat(geo.clone().applyMatrix4(m)), color);
      gg.deleteAttribute('uv');
      parts.push(gg);
    };
    build(add);
    g = keep(mergeGeometries(parts));
    SHAPES.set(key, g);
  }
  return g;
}
const G = {
  cap: (r, l, rs = 10) => new THREE.CapsuleGeometry(r, l, 3, rs),
  ball: (r, w = 14, h = 10) => new THREE.SphereGeometry(r, w, h),
  dome: (r, part = 0.5) => new THREE.SphereGeometry(r, 16, 7, 0, Math.PI * 2, 0, Math.PI * part),
  cyl: (r1, r2, h, s = 12) => new THREE.CylinderGeometry(r1, r2, h, s),
};
const hx = (c) => (c == null ? 'n' : c.toString(16));
// The head: a big ball whose center is HEAD_Y above the neck pivot
export const HEAD_R = 0.25, HEAD_Y = 0.22;

// Matte, soft colors (cartoon people aren't shiny)
const matte = (opts) => new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, ...opts });

export function smoothHumanoid({ skin, shirt, pants, thin = false, scale = 1, hair = null, shoes = 0x4a3a30, sleeves = true }) {
  const key = [skin, shirt, pants, hair, shoes, thin, sleeves].map((c) => (typeof c === 'number' ? hx(c) : String(c))).join('|');
  const root = new THREE.Group(), body = new THREE.Group();
  root.add(body);
  const mat = matte({ vertexColors: true });
  // Legs: short and thick, with round shoes (hip pivot at 0.6 m)
  const legGeo = baked('leg|' + key, (add) => {
    const t = thin ? 0.04 : 0.105;
    add(G.cap(t, 0.32, 10), pants, 0, -0.24);
    add(G.ball(thin ? 0.06 : 0.1, 12, 8), shoes, 0, -0.52, 0.04, 1.05, 0.7, 1.4);
  });
  const legs = [-1, 1].map((s) => {
    const p = new THREE.Group();
    p.position.set(s * 0.105, 0.6, 0);
    p.add(new THREE.Mesh(legGeo, mat));
    body.add(p);
    return p;
  });
  // Body: a soft pear shape (wider at the bottom), and a short neck
  const torsoGeo = baked('torso|' + key, (add) => {
    if (thin) {
      add(G.ball(0.13, 10, 8), pants, 0, 0.64, 0, 1.2, 0.6, 0.8);
      add(G.cyl(0.035, 0.035, 0.5, 6), skin, 0, 0.9, -0.03);
      for (let i = 0; i < 3; i++) add(G.cyl(0.15 - i * 0.025, 0.14 - i * 0.025, 0.04, 8), skin, 0, 1.04 - i * 0.1, 0, 1, 1, 0.65);
      add(G.cyl(0.035, 0.04, 0.12, 6), skin, 0, 1.18);
      return;
    }
    add(G.ball(0.24, 16, 12), pants, 0, 0.7, 0, 1.0, 0.55, 0.85);          // hips and bottom
    add(G.ball(0.26, 16, 12), shirt, 0, 0.9, 0, 1, 0.9, 0.86);            // round belly and chest
    add(G.cyl(0.07, 0.08, 0.12, 10), skin, 0, 1.17);                         // neck
  });
  const torso = new THREE.Mesh(torsoGeo, mat);
  body.add(torso);
  // Arms: one chunky sausage each, with a round mitten hand (shoulder pivot at 1.11 m)
  const armGeo = baked('arm|' + key, (add) => {
    const u = thin ? 0.035 : 0.075;
    add(G.ball(u * 1.15, 10, 8), shirt, 0, -0.02);
    add(G.cap(u, 0.26, 10), shirt, 0, -0.18);
    if (!sleeves) add(G.cap(u * 0.95, 0.1, 10), skin, 0, -0.34);
    add(G.ball(thin ? 0.045 : 0.075, 12, 8), skin, 0, -0.47, 0, 0.9, 1.05, 1);   // mitten
  });
  const arms = [-1, 1].map((s) => {
    const p = new THREE.Group();
    p.position.set(s * (thin ? 0.2 : 0.27), 1.06, 0);
    p.add(new THREE.Mesh(armGeo, mat));
    body.add(p);
    return p;
  });
  // Head: a big round ball with a little nose and ears, and a cap of hair
  // (the dot eyes come from smoothEyes)
  const head = new THREE.Group();
  head.position.y = 1.18;
  const headGeo = baked('head|' + key, (add) => {
    add(G.ball(HEAD_R, 20, 14), skin, 0, HEAD_Y, 0, 1, 0.96, 0.96);
    if (!thin) {
      add(G.ball(0.032, 8, 6), skin, 0, HEAD_Y - 0.03, HEAD_R * 0.95, 1, 0.85, 0.9);                     // nose
      for (const s of [-1, 1]) add(G.ball(0.045, 8, 6), skin, s * HEAD_R * 0.98, HEAD_Y, 0, 0.5, 1, 0.8);   // ears
    }
    if (hair != null) {
      add(G.dome(HEAD_R * 1.05, 0.38), hair, 0, HEAD_Y + 0.005, -0.012, 1, 1.02, 1);
      add(G.ball(HEAD_R * 0.98, 14, 8), hair, 0, HEAD_Y + 0.01, -0.04, 1, 0.95, 0.86);   // back of the head
    }
  });
  head.add(new THREE.Mesh(headGeo, mat));
  body.add(head);
  root.scale.setScalar(scale);
  const hand = new THREE.Group();
  hand.position.y = -0.5;
  arms[1].add(hand);
  const offHand = new THREE.Group();
  offHand.position.y = -0.5;
  arms[0].add(offHand);
  return { root, body, legs, arms, head, torso, hand, offHand, mats: [mat], eyes: [], smooth: true };
}

// Dot eyes: two little shiny black ovals (or glowing ones for monsters).
export function smoothEyes(fig, color, glow = false) {
  const dot = shape('eyeDot', () => G.ball(0.034, 10, 8)), shine = shape('eyeShine', () => G.ball(0.011, 6, 4));
  const mp = glow ? new THREE.MeshBasicMaterial({ color }) : new THREE.MeshStandardMaterial({ color: 0x1a1820, roughness: 0.3 });
  const ms = new THREE.MeshBasicMaterial({ color: 0xffffff });
  fig.mats.push(mp, ms);
  for (const s of [-1, 1]) {
    const x = s * 0.09, y = HEAD_Y + 0.035, z = HEAD_R * 0.87;
    const p = new THREE.Mesh(dot, mp); p.position.set(x, y, z); p.scale.set(glow ? 1.3 : 1, glow ? 1.1 : 1.45, 0.6); fig.head.add(p);
    if (!glow) { const sh = new THREE.Mesh(shine, ms); sh.position.set(x + 0.008, y + 0.014, z + 0.014); fig.head.add(sh); }
  }
}

// Headgear and gear for the round people, sized to the big head.
const HY = HEAD_Y, HR = HEAD_R;
export const GEAR = {
  helmet(fig, color, stripe = null) {          // a round army helmet with a brim
    const m = matte({ color, roughness: 0.7 });
    fig.mats.push(m);
    const h = new THREE.Mesh(shape('helmet', () => G.dome(HR * 1.12, 0.5)), m);
    h.position.set(0, HY + 0.03, -0.01); h.scale.set(1, 0.9, 1.05);
    const brim = new THREE.Mesh(shape('brim', () => G.cyl(HR * 1.24, HR * 1.24, 0.02, 18)), m);
    brim.position.set(0, HY + 0.03, 0.01);
    fig.head.add(h, brim);
    if (stripe != null) {
      const sm = matte({ color: stripe });
      const st = new THREE.Mesh(shape('stripe', () => G.dome(HR * 1.13, 0.5)), sm);
      st.position.copy(h.position); st.scale.set(0.22, 0.91, 1.06);
      fig.head.add(st);
    }
    return h;
  },
  hat(fig, color) {                            // a floppy brimmed hat (quest givers)
    const m = matte({ color });
    fig.mats.push(m);
    const brim = new THREE.Mesh(shape('hatBrim', () => G.cyl(HR * 1.5, HR * 1.5, 0.02, 18)), m); brim.position.y = HY + HR * 0.62;
    const top = new THREE.Mesh(shape('hatTop', () => G.cyl(HR * 0.78, HR * 0.9, 0.16, 16)), m); top.position.y = HY + HR * 0.62 + 0.08;
    fig.head.add(brim, top);
  },
  knightHelm(fig, color, plume) {              // a shiny round helmet with a plume
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.6 });
    fig.mats.push(m);
    const h = new THREE.Mesh(shape('knightHelm', () => G.dome(HR * 1.1, 0.6)), m); h.position.set(0, HY - 0.01, -0.005); h.scale.set(1, 1.02, 1.04);
    fig.head.add(h);
    if (plume != null) {
      const pm = matte({ color: plume });
      const p = new THREE.Mesh(shape('plume', () => G.cap(0.045, 0.2, 8)), pm); p.position.set(0, HY + HR + 0.1, -0.04); p.rotation.x = -0.9;
      fig.head.add(p);
    }
    return m;
  },
  breastplate(fig, color) {
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.6 });
    fig.mats.push(m);
    const b = new THREE.Mesh(shape('plate', () => G.ball(0.24, 16, 10, 0)), m); b.position.set(0, 0.93, 0.02); b.scale.set(1.02, 0.78, 0.86);
    fig.body.add(b);
    for (const s of [-1, 1]) { const pad = new THREE.Mesh(shape('pad', () => G.dome(0.09, 0.5)), m); pad.scale.set(1.15, 0.8, 1.15); fig.arms[s < 0 ? 0 : 1].add(pad); }
    return m;
  },
  cape(fig, color, len = 0.85) {
    const m = matte({ color, side: THREE.DoubleSide });
    fig.mats.push(m);
    const cape = new THREE.Group(); cape.position.set(0, 1.1, -0.19);
    const g = shape('cape' + len, () => {
      const pg = new THREE.PlaneGeometry(0.46, len, 1, 4).translate(0, -len / 2, 0);
      const p = pg.attributes.position;
      for (let i = 0; i < p.count; i++) p.setZ(i, -Math.pow(Math.max(0, -p.getY(i) / len), 1.5) * 0.12 - Math.abs(p.getX(i)) * 0.15);
      pg.computeVertexNormals();
      return pg;
    });
    cape.add(new THREE.Mesh(g, m));
    fig.body.add(cape);
    fig.cape = cape;
    return cape;
  },
  belt(fig, color, buckle = 0xf0c040) {
    const m = matte({ color });
    const bm = new THREE.MeshStandardMaterial({ color: buckle, roughness: 0.4, metalness: 0.5 });
    fig.mats.push(m, bm);
    const b = new THREE.Mesh(shape('belt', () => G.cyl(0.24, 0.24, 0.06, 18)), m); b.position.y = 0.76; b.scale.set(0.99, 1, 0.84);
    const k = new THREE.Mesh(shape('buckle', () => new THREE.BoxGeometry(0.08, 0.065, 0.03)), bm); k.position.set(0, 0.76, 0.2);
    fig.body.add(b, k);
  },
  gloves(fig, color) {                         // boxing gloves
    const m = matte({ color, roughness: 0.5 });
    fig.mats.push(m);
    for (const hnd of [fig.hand, fig.offHand]) { const g = new THREE.Mesh(shape('glove', () => G.ball(0.11, 14, 10)), m); g.scale.set(0.9, 1.05, 1.1); hnd.add(g); }
  },
};

// ------------------------------------------------------------------ first person
// Your own arms in front of the camera: a chunky sleeve and mitten for each
// hand (in your shirt color), each holding a group the weapon goes in.
// Camera space: x right, y up, -z forward.
export function firstPersonArms(shirt, skin = 0xf0b88a) {
  const root = new THREE.Group();
  const mat = matte({ vertexColors: true });
  const geo = baked(`fpArm|${hx(shirt)}|${hx(skin)}`, (add) => {
    add(G.cap(0.06, 0.5, 10), shirt, 0, 0, 0.3, 1, 1, 1, Math.PI / 2);    // sleeve, back toward the camera
    add(G.ball(0.07, 12, 8), skin, 0, 0, -0.02, 1, 0.95, 1.1);             // mitten
  });
  const arms = [-1, 1].map((s) => {
    const arm = new THREE.Group();
    arm.add(new THREE.Mesh(geo, mat));
    const grip = new THREE.Group();
    grip.position.set(0, 0, -0.06);
    arm.add(grip);
    arm.userData.grip = grip;
    arm.userData.side = s;
    root.add(arm);
    return arm;
  });
  root.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  return { root, arms, mat };
}
