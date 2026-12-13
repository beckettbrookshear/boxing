// Grass for Mega Mix: real 3D blades around each player, swaying in the
// wind, plus a fine grassy texture on the ground farther out.
//
// The blades: one instanced mesh of BLADES blades scattered over a TILE-meter
// square that repeats around whoever's view is being drawn (the GPU moves
// each blade to the copy of its spot nearest the camera, so nothing is
// updated on the CPU). They fade out toward RADIUS. Where grass grows, and
// its color, come from a map of the whole country (MAP x MAP texels): no
// grass in water, on sand, roads, bridges, town squares, camps, quarries,
// runways, or inside your house, and only near home and the towns while the
// land is a battlefield (it grows back everywhere in peacetime).
import * as THREE from '../../vendor/three.module.js';
import { ISLANDS, HOUSES, WELLS, HOME, LAND_Y, CONTINENT_R, coastR, groundAt } from '../game/world.js';
import { cellCenter } from '../game/tunnels.js';

const BLADES = 200000;
const TILE = 96;            // the blades' square (m), repeated around the camera
const RADIUS = 46;          // they fade out by here
const MAP = 512;            // the grass map: texels across the whole country
const EXTENT = (CONTINENT_R + 200) * 2;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class Grass {
  constructor(ws) {
    this.ws = ws;
    this.scene = ws.scene;
    this.uniforms = {
      uTime: { value: 0 },
      uCenter: { value: new THREE.Vector3() },
      uMask: { value: null },
      uMapMin: { value: new THREE.Vector2(-EXTENT / 2, -EXTENT / 2) },
      uMapSize: { value: EXTENT },
      uRadius: { value: RADIUS },
      uTile: { value: TILE },
      uLandY: { value: LAND_Y },
    };
    this.peace = null;
    this.buildBlades();
  }

  // ---------------------------------------------------------------- the map
  // RGB: the grass color there; A: how thick it grows (0 = none)
  buildMap(peace) {
    const ws = this.ws;
    const c = document.createElement('canvas');
    c.width = c.height = MAP;
    const x2 = c.getContext('2d');
    const img = x2.createImageData(MAP, MAP), d = img.data;
    // Natural greens (to match the photo ground, render/real.js): drier and yellower in some patches, deep green in others
    const grassC = new THREE.Color(0x5e9436), lightC = new THREE.Color(0x8aa440), darkC = new THREE.Color(0x3f7a2a), tmp = new THREE.Color();
    const step = EXTENT / MAP;
    for (let j = 0; j < MAP; j++) {
      for (let i = 0; i < MAP; i++) {
        const x = -EXTENT / 2 + (i + 0.5) * step, z = -EXTENT / 2 + (j + 0.5) * step, k = (j * MAP + i) * 4;
        let a = 0;
        if (Math.hypot(x, z) < coastR(x, z) - 20) {
          const g = groundAt(x, z);
          if (g.kind === 'land' && !g.bridge && !g.maze && !g.crater && !g.pit) a = peace ? 1 : clamp(ws.safeGreen(x, z) * 1.4 - 0.2, 0, 1);
        }
        // Same soft light and dark patches as the ground (render/world.js)
        const n = Math.sin(x * 0.013 + Math.sin(z * 0.009) * 2.3) * Math.cos(z * 0.011 - Math.sin(x * 0.007) * 1.7);
        tmp.copy(grassC).lerp(n > 0 ? lightC : darkC, Math.min(1, Math.abs(n) * 1.3));
        d[k] = tmp.r * 255; d[k + 1] = tmp.g * 255; d[k + 2] = tmp.b * 255; d[k + 3] = a * 255;
      }
    }
    x2.putImageData(img, 0, 0);
    // Clear spots drawn on top (smaller than a texel: houses, wells)
    const big = document.createElement('canvas');
    big.width = big.height = MAP * 4;
    const b = big.getContext('2d');
    b.imageSmoothingEnabled = true;
    b.drawImage(c, 0, 0, MAP * 4, MAP * 4);
    const k = (MAP * 4) / EXTENT, X = (x) => (x + EXTENT / 2) * k, Z = (z) => (z + EXTENT / 2) * k;
    b.globalCompositeOperation = 'destination-out';
    const circle = (x, z, r) => { b.beginPath(); b.arc(X(x), Z(z), Math.max(1, r * k), 0, 7); b.fill(); };
    const rect = (x, z, w, dd, yaw = 0) => { b.save(); b.translate(X(x), Z(z)); b.rotate(-yaw); b.fillRect(-w * k / 2, -dd * k / 2, w * k, dd * k); b.restore(); };
    for (const is of ISLANDS) {
      if (is.town) circle(is.x, is.z, is.r * 0.5);
      if (is.camp) circle(is.x, is.z, is.r * 0.8);
      if (is.mine) circle(is.x, is.z + 4, 22);
      for (const h of is.hills) circle(h.x, h.z, h.r);
      if (is.runway) { const r = is.runway; rect(r.x, r.z, r.w + 4, r.len + 4, r.yaw); }
    }
    for (const h of HOUSES) rect(h.x, h.z, h.w + 1.2, h.d + 1.2, h.yaw);
    for (const w of WELLS) circle(w.x, w.z, 2);
    rect(HOME.x, HOME.z, HOME.w + 4, HOME.d + 4);   // a texel is ~1.6 m: room so none pokes through the floor by the walls
    if (ws.w.garage) circle(ws.w.garage.x, ws.w.garage.z, 3.5);
    // Grocery stores and banks (game/heist.js)
    for (const b of ws.w.heist ? ws.w.heist.all : []) rect(b.x, b.z, (b.rot % 2 ? b.D : b.W) + 4, (b.rot % 2 ? b.W : b.D) + 4);
    // Tunnel holes you dug (game/tunnels.js); new ones are cleared with clearAt
    for (const h of ws.w.tunnels ? ws.w.tunnels.holes : []) circle(cellCenter(h.i), cellCenter(h.j), 2.6);
    const tex = new THREE.CanvasTexture(big);
    this.clearAt = (x, z, r) => { circle(x, z, r); tex.needsUpdate = true; };
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = false;   // canvas row 0 is the map's north edge (z = -EXTENT/2), same as uv.y = 0
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    return tex;
  }

  // Start the grass map over (after /sphere puts things back the way they began)
  rebuildMap() {
    const old = this.uniforms.uMask.value;
    this.uniforms.uMask.value = this.buildMap(this.peace);
    if (old) old.dispose();
  }

  setPeace(peace) {
    if (this.peace === peace) return;
    this.peace = peace;
    const old = this.uniforms.uMask.value;
    this.uniforms.uMask.value = this.buildMap(peace);
    if (old) old.dispose();
  }

  // ---------------------------------------------------------------- the blades
  buildBlades() {
    // One blade: a thin tapering strip, 4 segments tall, curving forward a
    // little. Unit height; each instance is scaled.
    const seg = 4, pos = [], uv = [], idx = [];
    for (let i = 0; i <= seg; i++) {
      const t = i / seg, w = 0.032 * (1 - t * 0.9), bend = t * t * 0.22;
      pos.push(-w, t, bend, w, t, bend);
      uv.push(0, t, 1, t);
      if (i < seg) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const blade = new THREE.InstancedBufferGeometry();
    blade.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    blade.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    blade.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    blade.setIndex(idx);
    // Each blade: where in the square (x, z), and three random numbers
    // (thickness test, height, turn)
    let seed = 1234567;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const data = new Float32Array(BLADES * 4), extra = new Float32Array(BLADES);
    for (let i = 0; i < BLADES; i++) {
      data[i * 4] = rnd() * TILE; data[i * 4 + 1] = rnd() * TILE; data[i * 4 + 2] = rnd(); data[i * 4 + 3] = rnd();
      extra[i] = rnd();
    }
    blade.setAttribute('blade', new THREE.InstancedBufferAttribute(data, 4));
    blade.setAttribute('bladeTurn', new THREE.InstancedBufferAttribute(extra, 1));
    blade.instanceCount = BLADES;

    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.uniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          uniform float uTime, uMapSize, uRadius, uTile, uLandY;
          uniform vec3 uCenter;
          uniform vec2 uMapMin;
          uniform sampler2D uMask;
          attribute vec4 blade;
          attribute float bladeTurn;
          varying vec3 vGrass;`)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
        .replace('#include <begin_vertex>', `
          // This blade's copy nearest the camera
          vec2 home = blade.xy;
          vec2 spot = home + uTile * floor((uCenter.xz - home) / uTile + 0.5);
          vec4 m = texture2D(uMask, (spot - uMapMin) / uMapSize);
          float far = distance(spot, uCenter.xz);
          float grow = step(blade.z, m.a) * smoothstep(uRadius, uRadius * 0.45, far);
          float h = grow * (0.16 + blade.w * 0.3);
          float a = bladeTurn * 6.2832, ca = cos(a), sa = sin(a);
          vec3 transformed = vec3(position.x * ca - position.z * sa, position.y * h, position.x * sa + position.z * ca);
          transformed.xz *= h / 0.5 * 0.7 + 0.3;
          transformed *= step(0.0001, h);     // none here: gone, not lying flat
          // Wind: gusts rolling across the field, more at the tip
          float tip = position.y * position.y;
          float gust = sin(uTime * 1.3 + spot.x * 0.21 + spot.y * 0.13) * 0.5 + sin(uTime * 2.7 + spot.x * 0.9 - spot.y * 0.7) * 0.2;
          transformed.x += gust * 0.16 * tip * h / 0.5;
          transformed.z += gust * 0.07 * tip * h / 0.5;
          transformed.xz += spot;
          transformed.y += uLandY + 0.01;
          // Darker down at the roots, lighter at the tip, every blade a little different
          vGrass = m.rgb * mix(0.45, 1.12, position.y) * (0.82 + bladeTurn * 0.3);`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vGrass;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vGrass;');
    };
    const mesh = new THREE.Mesh(blade, mat);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    this.mesh = mesh;
    this.scene.add(mesh);
  }

  // Before drawing each player's view: grow the grass around its camera
  setCenter(p) { this.uniforms.uCenter.value.copy(p); }

  update(dt) {
    this.uniforms.uTime.value += dt;
  }
}

// A fine grassy texture for the ground (multiplied on its colors): little
// streaks and specks so the land up close isn't one flat color. Repeats every
// few meters (render/world.js gives the ground matching UVs).
export function groundDetailTexture(aniso = 4) {
  const N = 256, c = document.createElement('canvas');
  c.width = c.height = N;
  const x = c.getContext('2d');
  x.fillStyle = 'rgb(236,236,236)';
  x.fillRect(0, 0, N, N);
  let seed = 98765;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  // Soft blotches, then lots of short blade-like streaks, light and dark
  for (let i = 0; i < 60; i++) {
    const v = 200 + rnd() * 55;
    x.fillStyle = `rgba(${v},${v},${v},0.35)`;
    x.beginPath(); x.arc(rnd() * N, rnd() * N, 6 + rnd() * 22, 0, 7); x.fill();
  }
  for (let i = 0; i < 2600; i++) {
    const v = rnd() < 0.5 ? 150 + rnd() * 60 : 255;
    x.strokeStyle = `rgba(${v},${v},${v},${0.25 + rnd() * 0.35})`;
    x.lineWidth = 0.6 + rnd() * 1.2;
    const px = rnd() * N, py = rnd() * N, a = -Math.PI / 2 + (rnd() - 0.5) * 1.2, l = 2 + rnd() * 6;
    for (const [ox, oy] of [[0, 0], [N, 0], [-N, 0], [0, N], [0, -N]]) {   // wrap at the edges so it tiles
      x.beginPath(); x.moveTo(px + ox, py + oy); x.lineTo(px + ox + Math.cos(a) * l, py + oy + Math.sin(a) * l); x.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}
