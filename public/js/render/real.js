// Realistic materials for Mega Mix (render/world.js, render/scenery.js): photo
// textures with normal maps (public/textures, from Poly Haven, CC0; see
// CREDITS.txt there) for the ground, rocks, bark and buildings, and trees and
// bushes made of leaf cards cut from real leaf photos.
//
// Kept light for weak graphics chips: the textures are 1024 px (normal maps
// 512), most surfaces take their texture coordinates from where they are in
// the world (so nothing needs special UVs and big shapes don't stretch it),
// and leaves are a few dozen flat cards per tree, all instanced.
//
// Every texture loads in the background. Until it arrives a material shows
// its plain color (leaves: nothing), then the texture just appears.
import * as THREE from '../../vendor/three.module.js';
import { mergeGeometries } from '../../vendor/addons/utils/BufferGeometryUtils.js';

const BASE = new URL('../../textures/', import.meta.url).href;
const loader = new THREE.TextureLoader();
const cache = new Map();
let aniso = 4;
export function setAnisotropy(a) { aniso = a; for (const t of cache.values()) t.anisotropy = a; }

// A texture from public/textures (color ones in sRGB, normal maps linear)
export function tex(name, color = true) {
  const key = `${name}|${color}`;
  if (cache.has(key)) return cache.get(key);
  const t = loader.load(`${BASE}${name}`);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = aniso;
  cache.set(key, t);
  return t;
}
const map = (n) => tex(`${n}.jpg`);
// Each photo's average color (sRGB), so a surface can keep just the photo's
// detail and take its overall color from the tint instead (norm: 1)
const AVG = {
  plaster: [124, 113, 87], brick: [135, 120, 94], planks: [66, 51, 44], floor: [162, 118, 84], rock: [167, 155, 140], mossy_rock: [108, 106, 87],
  grass: [151, 131, 89], sand: [130, 115, 92], dirt: [106, 90, 68], roof_tiles: [89, 51, 27], roof_slate: [147, 138, 97], bark: [94, 85, 62],
};
const avgOf = (n) => { const a = AVG[n] || [128, 128, 128]; return new THREE.Color().setRGB(a[0] / 255, a[1] / 255, a[2] / 255, THREE.SRGBColorSpace); };
const nrm = (n) => tex(`${n}_normal.jpg`, false);

function rng(seed) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ------------------------------------------------------------------ world-projected surfaces
// The vertex shader passes on where each point is in the world, and its
// normal there (instanced meshes included).
const PROJ_VERT_COMMON = /* glsl */`
  varying vec3 vRealPos;
  varying vec3 vRealN;`;
const PROJ_VERT = /* glsl */`
  {
    vec4 rp = vec4(transformed, 1.0);
    vec3 rn = objectNormal;
    #ifdef USE_INSTANCING
      rp = instanceMatrix * rp;
      rn = mat3(instanceMatrix) * rn;
    #endif
    vRealPos = (modelMatrix * rp).xyz;
    vRealN = normalize(mat3(modelMatrix) * rn);
  }`;
// The fragment side: sample a texture from above (top), from the sides
// (sides: walls, roofs) or from all three directions (tri: rocks, hills),
// at two scales mixed so the repeat doesn't show, and bend the normal with
// the normal map.
const PROJ_FRAG_COMMON = /* glsl */`
  varying vec3 vRealPos;
  varying vec3 vRealN;
  vec3 realWeights(vec3 n, float mode) {
    vec3 w = pow(abs(n), vec3(6.0));
    if (mode < 0.5) w = vec3(0.0, 1.0, 0.0);                  // top
    else if (mode > 1.5) w.y = 0.0;                           // sides
    return w / max(1e-4, w.x + w.y + w.z);
  }
  vec4 realTri(sampler2D t, vec3 p, vec3 w, float s) {
    vec4 c = vec4(0.0);
    if (w.x > 0.0) c += texture2D(t, p.zy / s) * w.x;
    if (w.y > 0.0) c += texture2D(t, p.xz / s) * w.y;
    if (w.z > 0.0) c += texture2D(t, p.xy / s) * w.z;
    return c;
  }
  // The normal map, turned into a nudge in world space
  vec3 realBend(sampler2D t, vec3 p, vec3 w, float s, vec3 n) {
    vec3 b = vec3(0.0);
    if (w.x > 0.0) { vec2 m = texture2D(t, p.zy / s).xy * 2.0 - 1.0; b += vec3(0.0, m.y, m.x) * w.x; }
    if (w.y > 0.0) { vec2 m = texture2D(t, p.xz / s).xy * 2.0 - 1.0; b += vec3(m.x, 0.0, -m.y) * w.y; }
    if (w.z > 0.0) { vec2 m = texture2D(t, p.xy / s).xy * 2.0 - 1.0; b += vec3(m.x, m.y, 0.0) * w.z; }
    return b;
  }`;

// opts: { map, normal (texture names), scale (meters across one copy), mode:
// 'top' | 'sides' | 'tri', bump (normal strength), color, roughness, ...}
export function surface(name, opts = {}) {
  const { scale = 3, mode = 'tri', bump = 1, normal = name, mapTex, norm = 0, ...rest } = opts;
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0, ...rest });
  const u = {
    uRealMap: { value: opts.mapTex || map(name) }, uRealNormal: { value: normal ? nrm(normal) : null },
    uRealScale: { value: scale }, uRealMode: { value: { top: 0, tri: 1, sides: 2 }[mode] }, uRealBump: { value: bump },
    uRealAvg: { value: avgOf(name) }, uRealNorm: { value: norm },
  };
  mat.userData.real = u;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${PROJ_VERT_COMMON}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n${PROJ_VERT}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uRealMap;
        ${normal ? 'uniform sampler2D uRealNormal;' : ''}
        uniform float uRealScale, uRealMode, uRealBump, uRealNorm;
        uniform vec3 uRealAvg;
        ${PROJ_FRAG_COMMON}`)
      .replace('#include <map_fragment>', `
        vec3 rW = realWeights(normalize(vRealN), uRealMode);
        vec4 rC = mix(realTri(uRealMap, vRealPos, rW, uRealScale), realTri(uRealMap, vRealPos + 17.3, rW, uRealScale * 4.7), 0.3);
        vec3 rD = min(rC.rgb / uRealAvg, vec3(2.5));
        rD = mix(vec3(dot(rD, vec3(0.3333))), rD, 0.45);     // the detail, mostly without the photo's own stains of color
        diffuseColor.rgb *= mix(rC.rgb, rD, uRealNorm);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        ${normal ? `{
          vec3 rN = normalize(vRealN + realBend(uRealNormal, vRealPos, rW, uRealScale, vRealN) * uRealBump);
          normal = normalize((viewMatrix * vec4(rN, 0.0)).xyz);
        }` : ''}`);
  };
  mat.customProgramCacheKey = () => `real-${mode}-${!!normal}`;
  return mat;
}

// ------------------------------------------------------------------ the ground
// Grass, sand, forest dirt and mud blended by the ground's `surf` attribute
// (x grass, y sand, z dirt, w mud). Vertex colors (near white) shade it in
// big soft patches.
// `holes` (the Sky Islands map, render/skyislands.js voidMask): a map of where
// the ground is open sky, cut out of it.
export function groundMaterial(holes = null) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 1, metalness: 0 });
  const u = {
    uG: { value: map('grass') }, uS: { value: map('sand') }, uD: { value: map('dirt') }, uM: { value: map('mud') },
    uGn: { value: nrm('grass') }, uSn: { value: nrm('sand') }, uDn: { value: nrm('dirt') }, uMn: { value: nrm('mud') },
  };
  // Holes cut in the ground (render/tunnels.js setPit): one texel per tunnel
  // block. 255: the whole block is an open pit; 128: a round tunnel shaft in its middle.
  const PN = 1024, pitData = new Uint8Array(PN * PN);
  const pitTex = new THREE.DataTexture(pitData, PN, PN, THREE.RedFormat, THREE.UnsignedByteType);
  pitTex.magFilter = pitTex.minFilter = THREE.NearestFilter;
  pitTex.needsUpdate = true;
  // ...and round shafts anywhere (the deep drill's, render/ranch.js): x, z, radius
  const bores = { value: Array.from({ length: 8 }, () => new THREE.Vector3(0, 0, 0)) }, boreN = { value: 0 };
  Object.assign(u, { uPitMask: { value: pitTex }, uPitN: { value: PN }, uPitCell: { value: 3.5 }, uBores: bores, uBoreN: boreN });
  mat.userData.pits = { data: pitData, tex: pitTex, N: PN, bores, boreN };
  if (holes) Object.assign(u, { uHoles: { value: holes.tex }, uHolesH: { value: holes.half } });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${PROJ_VERT_COMMON}\nattribute vec4 surf;\nvarying vec4 vSurf;`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n${PROJ_VERT}\nvSurf = surf;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uG, uS, uD, uM, uGn, uSn, uDn, uMn, uPitMask;
        uniform float uPitN, uPitCell;
        uniform vec3 uBores[8];
        uniform int uBoreN;
        varying vec4 vSurf;
        ${holes ? 'uniform sampler2D uHoles;\nuniform float uHolesH;' : ''}
        ${PROJ_FRAG_COMMON}
        // Two scales, so the repeat doesn't show across a big field
        vec4 twoScale(sampler2D t, vec2 p, float s) {
          return mix(texture2D(t, p / s), texture2D(t, p / (s * 5.3) + 0.37), 0.35);
        }`)
      .replace('#include <map_fragment>', `
        vec2 gp = vRealPos.xz;
        vec2 pitC = floor(gp / uPitCell);
        float pitM = texture2D(uPitMask, (pitC + uPitN * 0.5 + 0.5) / uPitN).r;
        if (pitM > 0.75 || (pitM > 0.25 && length(gp - (pitC + 0.5) * uPitCell) < 1.2)) discard;
        for (int k = 0; k < 8; k++) { if (k >= uBoreN) break; if (length(gp - uBores[k].xy) < uBores[k].z) discard; }
        ${holes ? 'if (texture2D(uHoles, gp / (2.0 * uHolesH) + 0.5).r > 0.5) discard;' : ''}
        vec4 sw = vSurf / max(1e-3, vSurf.x + vSurf.y + vSurf.z + vSurf.w);
        // Grass: the photo, pushed a little greener to match the blades
        vec3 gC = twoScale(uG, gp, 3.2).rgb * vec3(0.72, 1.12, 0.5);
        vec3 col = gC * sw.x + twoScale(uS, gp, 4.0).rgb * sw.y + twoScale(uD, gp, 3.0).rgb * sw.z + twoScale(uM, gp, 3.5).rgb * sw.w;
        diffuseColor.rgb *= col;
        vec2 gb = (texture2D(uGn, gp / 3.2).xy * 2.0 - 1.0) * sw.x + (texture2D(uSn, gp / 4.0).xy * 2.0 - 1.0) * sw.y
                + (texture2D(uDn, gp / 3.0).xy * 2.0 - 1.0) * sw.z + (texture2D(uMn, gp / 3.5).xy * 2.0 - 1.0) * sw.w;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize((viewMatrix * vec4(normalize(vRealN + vec3(gb.x, 0.0, -gb.y) * 0.9), 0.0)).xyz);`);
  };
  mat.customProgramCacheKey = () => (holes ? 'real-ground-holes' : 'real-ground');
  return mat;
}

// The same holes in another flat material (the sea plane, which lies just
// under the land and would show in the bottom of a deep pit)
export function cutByPits(mat, ground) {
  const P = ground.userData.pits;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uPitMask: { value: P.tex }, uPitN: { value: P.N }, uPitCell: { value: 3.5 }, uBores: P.bores, uBoreN: P.boreN });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPitXZ;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvPitXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uPitMask;\nuniform float uPitN, uPitCell;\nuniform vec3 uBores[8];\nuniform int uBoreN;\nvarying vec2 vPitXZ;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec2 pitC = floor(vPitXZ / uPitCell);
        float pitM = texture2D(uPitMask, (pitC + uPitN * 0.5 + 0.5) / uPitN).r;
        if (pitM > 0.75 || (pitM > 0.25 && length(vPitXZ - (pitC + 0.5) * uPitCell) < 1.25)) discard;
        // and a little past a pit's edge, so it can't flicker through the pit's walls
        for (int k = 0; k < 4; k++) {
          vec2 o = vec2(k == 0 ? 0.7 : k == 1 ? -0.7 : 0.0, k == 2 ? 0.7 : k == 3 ? -0.7 : 0.0);
          if (texture2D(uPitMask, (floor((vPitXZ + o) / uPitCell) + uPitN * 0.5 + 0.5) / uPitN).r > 0.75) discard;
        }
        for (int k = 0; k < 8; k++) { if (k >= uBoreN) break; if (length(vPitXZ - uBores[k].xy) < uBores[k].z + 0.5) discard; }`);
  };
  mat.customProgramCacheKey = () => 'pit-cut';
  mat.needsUpdate = true;
}

// ------------------------------------------------------------------ bark, wood
// Bark on a mesh with its own UVs (trunks, logs): repeat across x, along y
export function barkMaterial(rx = 1, ry = 2, color = 0xffffff) {
  // Their own copies (the repeat differs per use; the browser has the file cached)
  const m = loader.load(`${BASE}bark.jpg`), n = loader.load(`${BASE}bark_normal.jpg`);
  m.colorSpace = THREE.SRGBColorSpace;
  for (const t of [m, n]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = aniso; }
  return new THREE.MeshStandardMaterial({ color, map: m, normalMap: n, normalScale: new THREE.Vector2(1.2, 1.2), roughness: 0.95 });
}

// ------------------------------------------------------------------ foliage
// A canvas full of leaves cut from the leaf photo (public/textures/leaves.png,
// eight leaves on transparent), used on every leaf card. Twigs underneath.
// `solid`: packed edge to edge with no gaps (for hedges and tree cores).
const foliageCache = {};
export function foliageTexture(solid = false) {
  const key = solid ? 'solid' : 'card';
  if (foliageCache[key]) return foliageCache[key];
  const N = 512, c = document.createElement('canvas');
  c.width = c.height = N;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = solid ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.anisotropy = aniso;
  foliageCache[key] = t;
  const img = new Image();
  img.onload = () => {
    const leaves = findLeaves(img), x = c.getContext('2d'), r = rng(solid ? 5 : 9);
    if (solid) { x.fillStyle = '#2c4418'; x.fillRect(0, 0, N, N); }
    else {
      // Twigs fanning out from the bottom middle
      x.strokeStyle = '#4a3a26'; x.lineCap = 'round';
      for (let i = 0; i < 9; i++) {
        const a = -Math.PI / 2 + (r() - 0.5) * 2.2;
        x.lineWidth = 2 + r() * 3;
        x.beginPath(); x.moveTo(N / 2, N * 0.98); x.quadraticCurveTo(N / 2 + Math.cos(a) * N * 0.2, N * 0.7, N / 2 + Math.cos(a) * N * 0.42, N / 2 + Math.sin(a) * N * 0.4); x.stroke();
      }
    }
    const count = solid ? 260 : 120;
    for (let i = 0; i < count; i++) {
      const L = leaves[Math.floor(r() * leaves.length)];
      let px, py;
      if (solid) { px = r() * N; py = r() * N; }
      else {
        // In a round puff, thicker in the middle
        const a = r() * Math.PI * 2, d = Math.sqrt(r()) * N * 0.43;
        px = N / 2 + Math.cos(a) * d; py = N * 0.47 + Math.sin(a) * d * 0.95;
      }
      const size = N * (solid ? 0.13 : 0.11) * (0.7 + r() * 0.6), ang = solid ? r() * 6.3 : Math.atan2(py - N * 0.9, px - N / 2) + Math.PI / 2 + (r() - 0.5) * 1.2;
      // Shade: darker inside and underneath, a few sunlit ones
      const shade = solid ? 0.55 + r() * 0.5 : clamp(0.6 + (1 - py / N) * 0.35 + (r() - 0.5) * 0.35, 0.4, 1.15);
      const wrap = solid ? [[0, 0], [N, 0], [-N, 0], [0, N], [0, -N]] : [[0, 0]];
      for (const [ox, oy] of wrap) {
        x.save();
        x.translate(px + ox, py + oy); x.rotate(ang);
        const k = size / Math.max(L.w, L.h);
        x.filter = `brightness(${shade.toFixed(2)}) saturate(1.15)`;
        x.drawImage(img, L.x, L.y, L.w, L.h, -L.w * k / 2, -L.h * k, L.w * k, L.h * k);
        x.restore();
      }
    }
    t.needsUpdate = true;
  };
  img.src = `${BASE}leaves.png`;
  return t;
}
// Where each leaf is in the photo: runs of columns with something in them,
// in the top half and the bottom half
function findLeaves(img) {
  const S = 256, c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d');
  x.drawImage(img, 0, 0, S, S);
  const d = x.getImageData(0, 0, S, S).data, out = [], k = img.width / S;
  for (const [y0, y1] of [[0, S / 2], [S / 2, S]]) {
    let start = -1;
    for (let i = 0; i <= S; i++) {
      let any = false;
      if (i < S) for (let j = y0; j < y1; j++) if (d[(j * S + i) * 4 + 3] > 40) { any = true; break; }
      if (any && start < 0) start = i;
      if (!any && start >= 0) {
        if (i - start > 6) {
          let top = y1, bot = y0;
          for (let j = y0; j < y1; j++) for (let ii = start; ii < i; ii++) if (d[(j * S + ii) * 4 + 3] > 40) { top = Math.min(top, j); bot = Math.max(bot, j); }
          out.push({ x: start * k, y: top * k, w: (i - start) * k, h: (bot - top + 1) * k });
        }
        start = -1;
      }
    }
  }
  return out.length ? out : [{ x: 0, y: 0, w: img.width, h: img.height }];
}

// Needles: a fir branch drawn in code (dark needles both sides of a twig,
// little side twigs), tip at the right
let needleTex = null;
export function needleTexture() {
  if (needleTex) return needleTex;
  const W = 512, H = 256, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d'), r = rng(21);
  x.lineCap = 'round';
  const twig = (x0, y0, x1, y1, len, dens) => {
    const n = Math.round(Math.hypot(x1 - x0, y1 - y0) * dens);
    for (let i = 0; i < n; i++) {
      const t = i / n, px = x0 + (x1 - x0) * t, py = y0 + (y1 - y0) * t, a = Math.atan2(y1 - y0, x1 - x0);
      const l = len * (1 - t * 0.6) * (0.7 + r() * 0.5);
      for (const side of [-1, 1]) {
        const g = 70 + r() * 70;
        x.strokeStyle = `rgb(${g * 0.35 | 0},${g | 0},${g * 0.45 | 0})`;
        x.lineWidth = 1.4 + r() * 1.2;
        const na = a + side * (0.9 + r() * 0.4);
        x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(na) * l, py + Math.sin(na) * l); x.stroke();
      }
    }
    x.strokeStyle = '#4a3a22'; x.lineWidth = 3;
    x.beginPath(); x.moveTo(x0, y0); x.lineTo(x1, y1); x.stroke();
  };
  for (let i = 0; i < 7; i++) {
    const t = 0.15 + i * 0.11, px = W * t, side = i % 2 ? -1 : 1;
    twig(px, H / 2, px + W * 0.2 * (1 - t * 0.5), H / 2 + side * H * 0.32 * (1 - t * 0.6), 26, 0.5);
  }
  twig(4, H / 2, W - 8, H / 2, 34, 0.55);
  needleTex = new THREE.CanvasTexture(c);
  needleTex.colorSpace = THREE.SRGBColorSpace;
  needleTex.anisotropy = aniso;
  return needleTex;
}

// Leaf card material: cut out by the leaves' outline, lit softly from both
// sides, swaying set up by whoever uses it
export function leafMaterial(tex, color = 0xffffff) {
  return new THREE.MeshStandardMaterial({ map: tex, color, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.85, metalness: 0 });
}

// Card geometry helpers: a quad (u along the card, v across), with normals
// pointing out from the plant's middle (round, soft shading like a real crown)
function card(geoList, center, pos, dirU, dirV, w, h, uv = [0, 0, 1, 1]) {
  const p = [], n = [];
  const corners = [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]];
  for (const [a, b] of corners) {
    const v = pos.clone().addScaledVector(dirU, a * w).addScaledVector(dirV, b * h);
    p.push(v.x, v.y, v.z);
    const nn = v.clone().sub(center).normalize().lerp(new THREE.Vector3(0, 1, 0), 0.25).normalize();
    n.push(nn.x, nn.y, nn.z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([uv[0], uv[1], uv[2], uv[1], uv[2], uv[3], uv[0], uv[3]], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  geoList.push(g);
}

// A round leafy crown about 1 across (centered on 0), made of leaf cards
// pointing every way, so it looks full from any side
export function crownGeometry(cards = 34, seed = 3) {
  const r = rng(seed), list = [], center = new THREE.Vector3();
  for (let i = 0; i < cards; i++) {
    // Spread over a ball, more on the outside
    const u = r() * 2 - 1, a = r() * Math.PI * 2, s = Math.sqrt(1 - u * u), d = 0.18 + Math.sqrt(r()) * 0.26;
    const out = new THREE.Vector3(Math.cos(a) * s, u * 0.8, Math.sin(a) * s);
    const pos = out.clone().multiplyScalar(d);
    // The card stands up out of the crown, turned at random
    const up = out.clone().lerp(new THREE.Vector3(0, 1, 0), 0.4).normalize();
    const side = new THREE.Vector3().crossVectors(up, new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize()).normalize();
    const size = 0.42 + r() * 0.2;
    card(list, center, pos.addScaledVector(up, -size * 0.45), side, up, size, size);
  }
  return mergeGeometries(list);
}

// A fir: rings of drooping branches getting shorter toward the top, unit
// size (radius 1 at the bottom, y from -0.5 to 0.5) like the old cone pine
export function firGeometry(seed = 5) {
  const r = rng(seed), list = [], center = new THREE.Vector3(0, 0.1, 0);
  const tiers = 7;
  for (let t = 0; t < tiers; t++) {
    const k = t / (tiers - 1), y = -0.42 + k * 0.82, len = 1.05 * (1 - k * 0.85) + 0.08, n = Math.max(3, Math.round(9 - k * 5));
    for (let i = 0; i < n; i++) {
      const a = (i / n + r() * 0.1 + t * 0.37) * Math.PI * 2;
      const out = new THREE.Vector3(Math.cos(a), -0.38 - r() * 0.2, Math.sin(a)).normalize();
      const across = new THREE.Vector3(-Math.sin(a), 0.25, Math.cos(a)).normalize();
      // The branch card: from the trunk (u = 0) to its tip (u = 1)
      const p = [], nn = [];
      const w = len * 0.42;
      const root = new THREE.Vector3(0, y, 0), tip = root.clone().addScaledVector(out, len);
      for (const [pt, s] of [[root, -1], [root, 1], [tip, 1], [tip, -1]]) {
        const v = pt.clone().addScaledVector(across, s * w / 2);
        p.push(v.x, v.y, v.z);
        const nv = v.clone().sub(center).normalize().lerp(new THREE.Vector3(0, 1, 0), 0.45).normalize();
        nn.push(nv.x, nv.y, nv.z);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nn, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 1, 1, 0], 2));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      list.push(g);
    }
  }
  // The very top: two crossed upright cards
  for (const a of [0, Math.PI / 2]) {
    const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    card(list, center, new THREE.Vector3(0, 0.3, 0), dir, new THREE.Vector3(0, 1, 0), 0.22, 0.28, [0, 0, 1, 1]);
  }
  const g = mergeGeometries(list);
  // the top cards use the branch texture sideways: fine at that size
  return g;
}

// ------------------------------------------------------------------ re-dressing buildings
// Swap a building's plain colored materials for textured ones, keeping each
// part's color as a tint. kind(material) says which texture: 'plaster',
// 'planks', 'floor', 'roof_tiles', 'roof_slate', 'brick', 'rock', or null
// (leave it).
const dressed = new Map();
export function dress(root, kind) {
  root.traverse((o) => {
    if (!o.isMesh || !o.material || Array.isArray(o.material) || !o.material.isMeshStandardMaterial || o.material.map || o.material.userData.real) return;
    const m = o.material, k = kind(m, o);
    if (!k) return;
    const key = `${k}|${m.color.getHexString()}|${m.flatShading}|${m.emissive.getHexString()}`;
    if (!dressed.has(key)) {
      const opts = DRESS[k];
      // The part keeps its own color; the photo adds the detail
      const tint = m.color.clone().multiplyScalar(opts.gain ?? 1);
      dressed.set(key, surface(opts.tex, { scale: opts.scale, mode: opts.mode, bump: opts.bump ?? 1, norm: opts.norm ?? 0.85, color: tint, roughness: opts.rough ?? 0.9, emissive: m.emissive, flatShading: m.flatShading }));
    }
    o.material = dressed.get(key);
  });
}
const DRESS = {
  plaster: { tex: 'plaster', scale: 3, mode: 'tri', norm: 1 },
  planks: { tex: 'planks', scale: 2.5, mode: 'tri', norm: 0.9, bump: 1.2 },
  floor: { tex: 'floor', scale: 3, mode: 'tri', norm: 0.6, rough: 0.6 },
  roof_tiles: { tex: 'roof_tiles', scale: 2.2, mode: 'sides', norm: 0.9, bump: 1.4 },
  roof_slate: { tex: 'roof_slate', scale: 2.2, mode: 'sides', norm: 0.9, bump: 1.4 },
  brick: { tex: 'brick', scale: 2.5, mode: 'tri', norm: 0.6 },
  rock: { tex: 'rock', scale: 3, mode: 'tri', norm: 0.8 },
  canvas: { tex: 'plaster', scale: 1.5, mode: 'tri', norm: 1, bump: 0.6 },
};
// A rough guess from a plain color: browns are wood, greys are stone, reds
// and dark slate on roofs are tiles, pale ones are plaster
export function guessKind(m, o) {
  if (m.transparent || m.emissiveIntensity > 0 && m.emissive.getHex() !== 0) return null;
  const hsl = m.color.getHSL({}), { h, s, l } = hsl;
  if (l > 0.93) return null;   // white bits (beds, signs)
  if (s < 0.12) return l < 0.75 ? 'rock' : 'plaster';
  if (h < 0.13 && s > 0.25 && l < 0.5) return 'planks';
  if (l > 0.6) return 'plaster';
  return null;
}

// Start loading everything now (this file is imported when the game starts),
// so it's all there by the time you're in Mega Mix
for (const n of ['grass', 'sand', 'dirt', 'mud', 'rock', 'mossy_rock', 'bark', 'plaster', 'planks', 'floor', 'roof_tiles', 'roof_slate', 'brick']) { map(n); nrm(n); }

// ------------------------------------------------------------------ vehicles
// Real finishes on a vehicle's plain materials, changed in place (the game
// keeps references to some of them): glossy paint that reflects the sky,
// chrome and aluminium, matte rubber and plastic, and tinted glass.
export function finishVehicle(root) {
  const done = new Set();
  root.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      if (!m || done.has(m) || !m.isMeshStandardMaterial || m.map || m.userData.real) continue;
      done.add(m);
      const { h, s, l } = m.color.getHSL({});
      const glassy = (m.transparent && m.opacity < 0.6) || (h > 0.5 && h < 0.6 && s > 0.6 && l > 0.7);
      if (m.emissive && m.emissive.getHex() !== 0 && !glassy) continue;          // lamps
      if (glassy) {
        m.color.setHex(0x1a2a34); m.roughness = 0.03; m.metalness = 0.1; m.envMapIntensity = 2.2;
        if (m.transparent) m.opacity = Math.max(m.opacity, 0.5);
      } else if (l < 0.14) {
        m.roughness = 0.82; m.metalness = 0;                                    // tyres, rubber, plastic
      } else if (s < 0.1 && l > 0.55) {
        m.roughness = 0.22; m.metalness = 0.9; m.envMapIntensity = 1.4;         // chrome, aluminium
      } else {
        m.roughness = 0.24; m.metalness = 0.35; m.envMapIntensity = 1.5;        // glossy paint
      }
      if (m.flatShading) { m.flatShading = false; m.needsUpdate = true; }
    }
  });
}
