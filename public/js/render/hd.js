// "HD" graphics tier: realistic human proportions, sculpted in code.
//  - Real-size head, shoulders, hips and fists for a ~1.92 m heavyweight
//  - One continuous sculpted torso (chest, abs, lats) and head (brow, eye sockets,
//    nose, lips, chin), with vertex-color shading in the grooves
//  - Fixed-length two-bone arms (no stretching), knees and ankles for a fighting stance
//  - Image-based reflections, sweaty skin sheen, cloth hand wraps
//  - Post-processing: multisampled anti-aliasing and bloom on bright lights and sparks
// It extends the Smooth tier, which reuses the arena, crowd and camera.
import * as THREE from '../../vendor/three.module.js';
import { EffectComposer } from '../../vendor/addons/postprocessing/EffectComposer.js';
import { RenderPass } from '../../vendor/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '../../vendor/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '../../vendor/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from '../../vendor/addons/environments/RoomEnvironment.js';
import { mergeVertices } from '../../vendor/addons/utils/BufferGeometryUtils.js';
import { SmoothRenderer, roundedBox } from './smooth.js';
import { POSE, WAIST_Y, placeSeg } from './blocky.js';

const PI = Math.PI;
const gauss = (d, w) => Math.exp(-(d * d) / (w * w));
const smooth01 = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// Real human proportions for a ~1.92 m heavyweight (meters).
const THIGH = 0.44, SHIN = 0.40, FOOT = 0.09, HIP_Y = 0.93, HIP_X = 0.1;
const UPPER = 0.34, FORE = 0.29, HAND = 0.085;       // shoulder->elbow, elbow->wrist, wrist->glove center
const SHOULDER_X = 0.21, SHOULDER_Y = POSE.shoulderL.y;
const HEAD_W = 0.087, HEAD_H = 0.116, HEAD_D = 0.102;    // half sizes of the skull
const HD_LEGS = { hipY: HIP_Y, thighLen: THIGH, shinLen: SHIN, foot: FOOT, thigh: -0.3, knee: 0.58, swing: 0.42, kneeSwing: 0.55, twist: 0.14 };
const SHOULDERS = { L: new THREE.Vector3(-SHOULDER_X, SHOULDER_Y, 0), R: new THREE.Vector3(SHOULDER_X, SHOULDER_Y, 0) };

// Revolve a [radius, t] profile (t: 0..1 bottom to top) around +Y.
function latheY(profile, height, segs = 28) {
  const pts = profile.map(([r, t]) => new THREE.Vector2(Math.max(0.0005, r), t * height));
  return new THREE.LatheGeometry(pts, segs);
}
// Unit-length limb along +Z, centered: t=0 at the start joint (for placeSeg).
function limbZ(profile, segs = 20) {
  return latheY(profile, 1, segs).translate(0, -0.5, 0).rotateX(PI / 2);
}
// Hanging limb: top at y=0, extends down to y=-height. Profile t=0 is the bottom.
function limbDown(profile, height, segs = 22) {
  return latheY(profile, height, segs).translate(0, -height, 0);
}

// Finish a sculpted geometry: weld the seams so normals are smooth everywhere.
function weld(g, colors) {
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  if (colors) g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g = mergeVertices(g, 1e-5);
  g.computeVertexNormals();
  return g;
}

// Sphere sculpted by a displacement function.
function sculpt(radius, ws, hs, fn) {
  const g = new THREE.SphereGeometry(radius, ws, hs);
  const pos = g.attributes.position, n = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    n.copy(p).normalize();
    fn(p, n);
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  return weld(g);
}

// ---- Head: one continuous surface with the brow, eye sockets, nose, cheekbones,
// lips and chin sculpted into it (no stuck-on parts). n is a unit direction.
function headShape(n) {
  const front = Math.max(0, n.z), ax = Math.abs(n.x);
  let x = n.x, y = n.y, z = n.z, shade = 1, lip = 0;
  // Narrower, squarer jaw and a slimmer lower back of the head
  const jaw = smooth01(0.0, -0.8, n.y);
  x *= 1 - 0.14 * jaw;
  if (n.z < 0) z *= 1 - 0.18 * jaw;
  z *= 1 - 0.1 * front * front;  // flatter face
  // Brow ridge
  const brow = 0.07 * gauss(n.y - 0.3, 0.1) * gauss(n.x, 0.6) * front;
  z += brow;
  // Eye sockets
  const sock = 0.1 * gauss(ax - 0.4, 0.15) * gauss(n.y - 0.12, 0.11) * front;
  z -= sock;
  shade -= sock * 2.2;
  // Nose: bridge widening to the tip, then the nostril wings
  const ridge = gauss(n.x, 0.1 + 0.08 * smooth01(0.1, -0.3, n.y)) * smooth01(0.3, -0.05, n.y) * (1 - smooth01(-0.3, -0.4, n.y));
  z += 0.27 * ridge * (0.35 + 0.65 * smooth01(0.25, -0.3, n.y)) * front;
  z += 0.07 * gauss(ax - 0.17, 0.08) * gauss(n.y + 0.3, 0.07) * front;
  shade -= 0.12 * gauss(ax - 0.12, 0.06) * gauss(n.y + 0.37, 0.03) * front; // nostrils
  // Cheekbones
  const cheek = gauss(ax - 0.6, 0.18) * gauss(n.y + 0.02, 0.12) * front;
  z += 0.05 * cheek;
  x += Math.sign(n.x) * 0.03 * cheek;
  // Lips and the line between them
  const mouth = gauss(n.x, 0.28) * front;
  const upper = gauss(n.y + 0.5, 0.045), lower = gauss(n.y + 0.62, 0.05);
  z += (0.06 * upper + 0.065 * lower) * mouth;
  const line = 0.03 * gauss(n.y + 0.555, 0.014) * gauss(n.x, 0.25) * front;
  z -= line;
  shade -= line * 6;
  lip = Math.min(1, (upper + lower) * mouth * gauss(n.x, 0.24) * 1.3);
  // Chin
  z += 0.09 * gauss(n.y + 0.82, 0.12) * gauss(n.x, 0.3) * front;
  y -= 0.06 * gauss(n.y + 0.85, 0.2) * front;
  // Shadow under the brow, flushed cheeks
  shade -= 0.08 * gauss(n.y - 0.22, 0.05) * gauss(ax - 0.4, 0.2) * front;
  return { p: new THREE.Vector3(x * HEAD_W, y * HEAD_H, z * HEAD_D), shade, lip, cheek };
}

function headGeometry() {
  const g = new THREE.SphereGeometry(1, 96, 72);
  const pos = g.attributes.position, n = new THREE.Vector3(), colors = [];
  for (let i = 0; i < pos.count; i++) {
    n.fromBufferAttribute(pos, i).normalize();
    const { p, shade, lip, cheek } = headShape(n);
    pos.setXYZ(i, p.x, p.y, p.z);
    // Vertex colors multiply the skin color: darker recesses, redder lips and cheeks
    const s = clamp(shade, 0.6, 1.05);
    colors.push(s * (1 - 0.1 * lip), s * (1 - 0.32 * lip - 0.04 * cheek), s * (1 - 0.3 * lip - 0.05 * cheek));
  }
  return weld(g, colors);
}

// A point on the head surface, for placing eyes, brows and ears.
function headSurface(x, y) {
  const n = new THREE.Vector3(x, y, Math.sqrt(Math.max(0, 1 - x * x - y * y)));
  return headShape(n).p;
}

// Short-cropped hair: a cap that follows the skull, hairline higher at the front.
function hairGeometry() {
  const g = new THREE.SphereGeometry(1, 72, 28, 0, PI * 2, 0, PI * 0.42);
  const pos = g.attributes.position, n = new THREE.Vector3();
  const tilt = new THREE.Matrix4().makeRotationX(-0.55);
  for (let i = 0; i < pos.count; i++) {
    n.fromBufferAttribute(pos, i).normalize().applyMatrix4(tilt);
    const p = headShape(n).p.addScaledVector(n, 0.005);
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  return weld(g);
}

// ---- Torso: one sculpted surface (chest, abs, lats, shoulder blades) from the
// waist (inside the trunks) up to the base of the neck.
// [height above the waist, half width, half depth]
const TORSO = [[-0.16, 0.165, 0.12], [0, 0.156, 0.112], [0.1, 0.162, 0.117], [0.22, 0.183, 0.127], [0.34, 0.203, 0.136],
  [0.43, 0.212, 0.139], [0.5, 0.196, 0.127], [0.555, 0.148, 0.1], [0.6, 0.075, 0.068]];

function catmull(pts, y, k) {
  let i = 0;
  while (i < pts.length - 2 && y > pts[i + 1][0]) i++;
  const p0 = pts[Math.max(0, i - 1)][k], p1 = pts[i][k], p2 = pts[i + 1][k], p3 = pts[Math.min(pts.length - 1, i + 2)][k];
  const t = clamp((y - pts[i][0]) / (pts[i + 1][0] - pts[i][0]), 0, 1);
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
}

function torsoGeometry() {
  const y0 = TORSO[0][0], y1 = TORSO[TORSO.length - 1][0];
  const g = new THREE.CylinderGeometry(1, 1, 1, 64, 56, true);
  const pos = g.attributes.position, colors = [];
  for (let i = 0; i < pos.count; i++) {
    const s = pos.getX(i), c = pos.getZ(i);
    const y = y0 + (pos.getY(i) + 0.5) * (y1 - y0);
    const w = catmull(TORSO, y, 1), d = catmull(TORSO, y, 2) * (c < 0 ? 0.93 : 1);
    const x = s * w, z = c * d;
    const nl = Math.hypot(s / w, c / d), nx = s / w / nl, nz = c / d / nl;
    const f = Math.max(0, c), b = Math.max(0, -c);
    let disp = 0;
    for (const sx of [-1, 1]) {
      disp += 0.026 * gauss(x - sx * 0.085, 0.07) * gauss(y - 0.43, 0.05) * f;              // pecs
      for (const row of [0.08, 0.17, 0.26]) disp += 0.0065 * gauss(x - sx * 0.038, 0.022) * gauss(y - row, 0.03) * f; // abs
      disp += 0.012 * gauss(x - sx * 0.09, 0.06) * gauss(y - 0.4, 0.08) * b;              // shoulder blades
      disp += 0.008 * gauss(Math.abs(x) - 0.16, 0.03) * gauss(y - 0.3, 0.08) * (1 - f);   // lats
    }
    disp -= 0.007 * gauss(x, 0.012) * gauss(y - 0.42, 0.08) * f;   // between the pecs
    disp -= 0.004 * gauss(x, 0.008) * (y < 0.36 ? 1 : 0) * f;      // center line of the abs
    disp -= 0.008 * gauss(x, 0.015) * b;                            // spine
    pos.setXYZ(i, x + nx * disp, y, z + nz * disp);
    const shade = clamp(1 + disp * 4, 0.86, 1.06);
    colors.push(shade, shade, shade);
  }
  return weld(g, colors);
}

function gloveGeometry() {
  return sculpt(0.075, 40, 30, (p, n) => {
    p.x *= 0.9;
    p.y *= n.y < 0 ? 0.78 : 0.86;
    // Rolled knuckle pad on the punching face
    p.z += 0.012 * gauss(n.y - 0.15, 0.4) * Math.max(0, n.z) ** 2;
    p.z *= 1.18;
  });
}

function blobTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  grd.addColorStop(0, 'rgba(0,0,0,0.55)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

const _d = new THREE.Vector3(), _pole = new THREE.Vector3(), _e = new THREE.Vector3(), _w = new THREE.Vector3();
const _g = new THREE.Vector3(), _q = new THREE.Quaternion(), _t = new THREE.Vector3();
const Z_AXIS = new THREE.Vector3(0, 0, 1);

export class HDRenderer extends SmoothRenderer {
  constructor(canvas) {
    super(canvas);
    // Keep 4K TVs affordable: cap the internal resolution.
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));

    // Soft studio reflections on gloves, skin and metal
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    // Applied only to the fighters' materials (not scene-wide) so the mat and crowd stay moody.
    this.envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Make light sources bright enough to glow (unlit, untextured, near-white).
    // Many meshes share one material (24 crowd flashes, 120 sparks), so collect
    // unique materials first: boosting per mesh would compound to 4^24 and
    // overflow the half-float buffer, which bloom smears into black blocks.
    const glow = new Set();
    this.scene.traverse((o) => {
      const m = o.material;
      if (m && m.isMeshBasicMaterial && !m.map && m.color.getHSL({}).l > 0.85) glow.add(m);
    });
    for (const m of glow) m.color.multiplyScalar(4);
    for (const m of new Set(this.particles.map((p) => p.mesh.material))) m.color.multiplyScalar(2.5);
    // Power-move sparks and rings are recolored as they spawn; this makes them bloom.
    this.fxBoost = 3;
    this.gloveGlow = 1.4;

    // Post-processing: MSAA render target -> bloom -> tone mapping/sRGB
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.45, 0.5, 1.7));
    this.composer.addPass(new OutputPass());
    this.blobTex = blobTexture();
    this.resize();
  }

  resize() {
    super.resize();
    if (this.composer) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(window.innerWidth, window.innerHeight);
    }
  }

  dispose() {
    if (this.composer) this.composer.dispose();
    if (this.envMap) this.envMap.dispose();
    super.dispose();
  }

  draw() { this.composer.render(); }

  setFighters(...fighters) {
    for (const m of this.models) this.scene.remove(m.blob);
    super.setFighters(...fighters);
    for (const m of this.models) this.scene.add(m.blob);
  }

  // ---------------------------------------------------------------- fighter
  legConfig() { return HD_LEGS; }
  shoulder(hand) { return SHOULDERS[hand]; }

  buildFighter(f) {
    const c = f.colors;
    const mats = [];
    const track = (m) => { if ('envMap' in m) { m.envMap = this.envMap; m.envMapIntensity = 0.4; } mats.push(m); return m; };
    const skinColor = new THREE.Color(c.skin);
    const skinOpts = {
      color: skinColor, roughness: 0.55, clearcoat: 0.12, clearcoatRoughness: 0.4,
      sheen: 0.25, sheenColor: skinColor.clone().lerp(new THREE.Color(0xffd8c0), 0.5), sheenRoughness: 0.6,
    };
    const skin = track(new THREE.MeshPhysicalMaterial(skinOpts));
    // Same skin, shaded by vertex colors (muscle grooves, eye sockets, lips)
    const skinV = track(new THREE.MeshPhysicalMaterial({ ...skinOpts, vertexColors: true }));
    const trunks = track(new THREE.MeshPhysicalMaterial({
      color: c.trunks, roughness: 0.32, sheen: 1, sheenRoughness: 0.35, side: THREE.DoubleSide,
      sheenColor: new THREE.Color(c.trunks).lerp(new THREE.Color(0xffffff), 0.55),
    }));
    // Cloth hand wraps (stored as `gloves` so saved fighters keep their color)
    const glove = track(new THREE.MeshPhysicalMaterial({ color: c.gloves, roughness: 0.8, sheen: 0.6, sheenRoughness: 0.6 }));
    const white = track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, side: THREE.DoubleSide }));
    const shoe = track(new THREE.MeshPhysicalMaterial({ color: c.shoes || 0x111111, roughness: 0.35, clearcoat: 0.5 }));
    const hairM = c.hair != null ? track(new THREE.MeshStandardMaterial({ color: c.hair, roughness: 0.95 })) : null;
    const browM = hairM || track(new THREE.MeshStandardMaterial({ color: 0x1a120c, roughness: 0.9 }));
    const eyeW = track(new THREE.MeshPhysicalMaterial({ color: 0xeeebe4, roughness: 0.1, clearcoat: 1 }));
    const iris = track(new THREE.MeshStandardMaterial({ color: 0x3a2412, roughness: 0.3 }));
    const pupil = track(new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.2 }));
    const guard = track(new THREE.MeshPhysicalMaterial({ color: c.mouthguard || 0xffffff, roughness: 0.2, clearcoat: 1 }));

    const part = (geo, mat, parent, x = 0, y = 0, z = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };

    const root = new THREE.Group();
    root.rotation.order = 'YXZ';
    const body = new THREE.Group();
    root.add(body);

    // ---- Legs: hip -> knee -> ankle. Joint spheres match the limb ends so they don't show.
    // Thigh and shin overlap past the knee so a bent knee reads as one leg, not a doll joint.
    const KO = 0.06;
    const thighGeo = limbDown([[0, 0], [0.05, 0], [0.054, 0.06], [0.064, 0.15], [0.079, 0.35], [0.093, 0.6], [0.1, 0.85], [0.095, 1], [0, 1]], THIGH + KO);
    const shinGeo = limbDown([[0, 0], [0.037, 0], [0.04, 0.1], [0.05, 0.38], [0.066, 0.65], [0.062, 0.8], [0.054, 0.91], [0.05, 1], [0, 1]], SHIN + KO);
    const sleeveGeo = limbDown([[0.106, 0], [0.112, 0.5], [0.104, 1]], 0.24);
    const bootGeo = limbDown([[0.054, 0], [0.056, 0.5], [0.052, 1]], 0.16);
    const legParts = [-1, 1].map((side) => {
      const hip = new THREE.Group();
      hip.position.set(side * HIP_X, HIP_Y, side < 0 ? 0.08 : -0.08);
      hip.rotation.order = 'YXZ';
      hip.rotation.y = side * 0.12;
      body.add(hip);
      part(thighGeo, skin, hip);
      part(sleeveGeo, trunks, hip, 0, 0.05, 0);
      const knee = new THREE.Group();
      knee.position.y = -THIGH;
      hip.add(knee);
      part(new THREE.SphereGeometry(0.052, 20, 14), skin, knee, 0, 0, 0.004);
      part(shinGeo, skin, knee, 0, KO, 0).scale.z = 1.08; // calf
      const ankle = new THREE.Group();
      ankle.position.y = -SHIN;
      knee.add(ankle);
      part(bootGeo, shoe, ankle, 0, 0.13, 0);
      part(roundedBox(0.105, 0.08, 0.27, 0.038), shoe, ankle, 0, -0.04, 0.05);
      part(roundedBox(0.11, 0.02, 0.275, 0.009), white, ankle, 0, -0.08, 0.05);
      part(new THREE.CylinderGeometry(0.057, 0.057, 0.02, 20), white, ankle, 0, 0.14, 0); // boot trim
      return { hip, knee, ankle };
    });
    const legs = legParts.map((l) => l.hip);

    // ---- Shorts + waistband (loose fight shorts, high on the waist)
    const trunkGeo = latheY([[0, 0], [0.19, 0], [0.205, 0.3], [0.2, 0.7], [0.174, 0.95], [0.174, 1], [0, 1]], 0.38, 40);
    part(trunkGeo, trunks, body, 0, 0.72, 0).scale.z = 0.76;
    part(latheY([[0.175, 0], [0.181, 0.5], [0.175, 1]], 0.075, 40), white, body, 0, 1.06, 0).scale.z = 0.77;

    // ---- Torso: one sculpted surface, plus deltoids capping the shoulders
    const torso = new THREE.Group();
    torso.position.y = WAIST_Y;
    body.add(torso);
    // Fitted short-sleeved athletic shirt in the fighter's kit color. It uses the sculpted
    // torso's vertex shading, so the chest and shoulders still read through the fabric.
    const shirtColor = new THREE.Color(c.shirt ?? c.trunks);
    const shirt = track(new THREE.MeshPhysicalMaterial({
      color: shirtColor, roughness: 0.75, sheen: 0.8, sheenRoughness: 0.5, vertexColors: true,
      sheenColor: shirtColor.clone().lerp(new THREE.Color(0xffffff), 0.45),
    }));
    const shirtPlain = track(new THREE.MeshPhysicalMaterial({
      color: shirtColor, roughness: 0.75, sheen: 0.8, sheenRoughness: 0.5, side: THREE.DoubleSide,
      sheenColor: shirtColor.clone().lerp(new THREE.Color(0xffffff), 0.45),
    }));
    part(torsoGeometry(), shirt, torso).scale.set(1.025, 1, 1.03);
    part(new THREE.TorusGeometry(0.072, 0.009, 10, 32).rotateX(PI / 2), white, torso, 0, 0.585, -0.004).scale.set(1, 0.92, 1); // collar
    for (const sx of [-1, 1]) {
      const delt = part(new THREE.SphereGeometry(1, 24, 18), shirtPlain, torso, sx * 0.195, SHOULDER_Y - 0.02, 0);
      delt.scale.set(0.056, 0.074, 0.064);
      delt.rotation.z = sx * 0.45;
    }

    // ---- Head (real size: about 16 cm wide, 24 cm tall)
    const head = new THREE.Group();
    head.position.y = 0.56;
    torso.add(head);
    const HY = 0.185; // head center above the base of the neck
    part(limbDown([[0.088, 0], [0.074, 0.3], [0.067, 0.65], [0.064, 1]], 0.22), skin, head, 0, 0.15, -0.012).scale.z = 0.92; // neck
    const skull = new THREE.Group();
    skull.position.set(0, HY, 0);
    head.add(skull);
    part(headGeometry(), skinV, skull);
    for (const sx of [-1, 1]) {
      // Ear
      const ear = part(new THREE.SphereGeometry(1, 16, 12), skin, skull, sx * HEAD_W * 0.98, 0.0, -0.012);
      ear.scale.set(0.009, 0.029, 0.019);
      ear.rotation.y = sx * 0.3;
      // Eye: ball set into the socket, iris, pupil, upper lid
      const s = headSurface(sx * 0.4, 0.12);
      const eye = new THREE.Group();
      eye.position.set(s.x, s.y, s.z - 0.004);
      skull.add(eye);
      const r = 0.0125;
      part(new THREE.SphereGeometry(r, 20, 16), eyeW, eye);
      part(new THREE.CircleGeometry(r * 0.48, 20), iris, eye, 0, 0, r * 1.005);
      part(new THREE.CircleGeometry(r * 0.22, 16), pupil, eye, 0, 0, r * 1.01);
      const lid = part(new THREE.SphereGeometry(r * 1.1, 20, 10, 0, PI * 2, 0, PI * 0.45), skin, eye);
      lid.rotation.x = 0.15;
      // Brow
      const b = headSurface(sx * 0.42, 0.3);
      const brow = part(new THREE.CapsuleGeometry(0.0045, 0.028, 4, 8), browM, skull, b.x, b.y + 0.002, b.z - 0.001);
      brow.rotation.z = PI / 2 + sx * 0.12;
      brow.rotation.y = sx * 0.25;
      brow.scale.z = 0.6;
    }
    // A sliver of mouthguard between the lips
    const mg = headSurface(0, -0.555);
    part(new THREE.BoxGeometry(0.03, 0.003, 0.006), guard, skull, mg.x, mg.y, mg.z - 0.002);
    if (hairM) part(hairGeometry(), hairM, skull);

    // ---- Arms + wrapped fists (fixed-length bones placed every frame by placeArm)
    const upperGeo = limbZ([[0, 0], [0.046, 0.02], [0.056, 0.15], [0.061, 0.45], [0.054, 0.75], [0.045, 0.95], [0, 1]]);
    const foreGeo = limbZ([[0, 0], [0.044, 0.03], [0.05, 0.22], [0.044, 0.6], [0.036, 0.95], [0, 1]]);
    const gloveGeo = gloveGeometry();
    const cuffGeo = latheY([[0.058, 0], [0.056, 0.5], [0.05, 1]], 0.11, 28).rotateX(-PI / 2);
    const seg = (geo) => { const m = new THREE.Mesh(geo, skin); m.castShadow = true; torso.add(m); return m; };
    // Sleeve rides on the upper arm (a unit-length bone along z, shoulder at z = -0.5),
    // covering its top 45% with a white hem.
    const shirtSleeveGeo = new THREE.CylinderGeometry(0.067, 0.071, 0.45, 28, 1, true).rotateX(PI / 2).translate(0, 0, -0.275);
    const hemGeo = new THREE.TorusGeometry(0.067, 0.006, 8, 28).translate(0, 0, -0.05);
    const sleeve = (arm) => {
      for (const [geo, m] of [[shirtSleeveGeo, shirtPlain], [hemGeo, white]]) {
        const s = new THREE.Mesh(geo, m);
        s.castShadow = true;
        arm.add(s);
      }
      return arm;
    };
    const arms = ['L', 'R'].map((hand) => {
      const inner = hand === 'L' ? 1 : -1;
      const g = new THREE.Group();
      torso.add(g);
      part(gloveGeo, glove, g, 0, 0, 0.01).scale.set(0.82, 0.82, 0.72); // bare fist, not a padded glove
      const thumb = part(new THREE.CapsuleGeometry(0.02, 0.04, 6, 12), skin, g, inner * 0.055, 0.0, 0.03);
      thumb.rotation.set(PI / 2.3, 0, inner * 0.25);
      part(cuffGeo, glove, g, 0, 0, -0.05);
      return {
        hand,
        upper: sleeve(seg(upperGeo)),
        fore: seg(foreGeo),
        elbow: seg(new THREE.SphereGeometry(0.045, 16, 12)),
        glove: g,
        short: 0,
        cur: (hand === 'L' ? POSE.guardL : POSE.guardR).clone(),
      };
    });

    // ---- Soft contact shadow on the canvas
    const blob = new THREE.Mesh(
      new THREE.PlaneGeometry(1.1, 1.1).rotateX(-PI / 2),
      new THREE.MeshBasicMaterial({ map: this.blobTex, transparent: true, depthWrite: false }),
    );
    blob.renderOrder = 1;
    mats.push(blob.material);

    return {
      root, body, torso, head, legs, legParts, arms, mats, blob, hitMats: [skin, skinV, shirt, shirtPlain, trunks], gloveMat: glove,
      walk: 0, fallen: 0, dw: 0, lean: 0, twist: 0, headX: 0, headY: 0, slip: 0, dip: 0,
      dispose() {
        blob.removeFromParent();
        blob.geometry.dispose();
        root.traverse((o) => o.geometry && o.geometry.dispose());
        mats.forEach((m) => m.dispose());
      },
    };
  }

  // Two-bone arm with real, fixed bone lengths (no rubber arms): the elbow bends
  // down and out. Past full reach it may stretch a little; the rest is made up by
  // leaning into the punch (see poseFighter).
  placeArm(arm, sh, target) {
    const a = UPPER, b = FORE + HAND;
    _d.subVectors(target, sh);
    const want = _d.length() || 1e-4;
    _d.divideScalar(want);
    const reach = (a + b) * 1.1;
    arm.short = Math.max(0, want - reach);
    const d = Math.min(want, reach);
    const s = Math.max(1, d / ((a + b) * 0.995));
    const A = a * s, B = b * s;
    const dd = Math.max(d, Math.abs(A - B) + 0.01);
    const cosA = clamp((A * A + dd * dd - B * B) / (2 * A * dd), -1, 1);
    const side = arm.hand === 'L' ? -1 : 1;
    _pole.set(side * 0.55, -1, -0.3);
    _pole.addScaledVector(_d, -_pole.dot(_d)).normalize();
    _e.copy(sh).addScaledVector(_d, A * cosA).addScaledVector(_pole, A * Math.sqrt(1 - cosA * cosA));
    _g.copy(sh).addScaledVector(_d, dd);
    _t.subVectors(_g, _e).normalize();
    _w.copy(_e).addScaledVector(_t, FORE * s);
    placeSeg(arm.upper, sh, _e);
    placeSeg(arm.fore, _e, _w);
    arm.elbow.position.copy(_e);
    arm.glove.position.copy(_g);
    arm.glove.quaternion.copy(_q.setFromUnitVectors(Z_AXIS, _t));
  }

  poseFighter(m, f, dt, match) {
    super.poseFighter(m, f, dt, match);
    // Punches that reach past the arm's length: lean and shift the upper body into them.
    const short = Math.max(m.arms[0].short, m.arms[1].short);
    m.torso.rotation.x += Math.min(0.3, short * 0.8);
    m.torso.position.z = Math.min(0.12, short * 0.4);

    m.torso.getWorldPosition(_t);
    m.blob.position.set(_t.x, 0.004, _t.z);
    m.blob.visible = !f.isOut; // no shadow on the mat once they've gone over the edge
    m.blob.scale.setScalar(1 + m.fallen * 0.9);
  }
}
