// "HD" graphics tier: organic, sculpted shapes built in code.
//  - Lathe-profiled limbs and torso (biceps, calves, V-taper) instead of tubes and balls
//  - Sculpted head mesh (jaw, cheekbones, brow, eye sockets) with eyelids, lips, nose
//  - Knees and ankles: a real crouched, staggered boxing stance and a proper walk cycle
//  - Image-based reflections, sweaty skin sheen, glossy leather gloves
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
import { POSE, WAIST_Y } from './blocky.js';

const PI = Math.PI;
const gauss = (d, w) => Math.exp(-(d * d) / (w * w));
const smooth01 = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

const THIGH = 0.44, SHIN = 0.40, FOOT = 0.09, HIP_Y = 0.93;

// Revolve a [radius, t] profile (t: 0..1 bottom to top) around +Y.
function latheY(profile, height, segs = 28) {
  const pts = profile.map(([r, t]) => new THREE.Vector2(Math.max(0.0005, r), t * height));
  return new THREE.LatheGeometry(pts, segs);
}
// Unit-length limb along +Z, centered: t=0 at the start joint (for placeSeg stretching).
function limbZ(profile, segs = 20) {
  return latheY(profile, 1, segs).translate(0, -0.5, 0).rotateX(PI / 2);
}
// Hanging limb: top at y=0, extends down to y=-height. Profile t=0 is the bottom.
function limbDown(profile, height, segs = 22) {
  return latheY(profile, height, segs).translate(0, -height, 0);
}

// Sphere sculpted by a displacement function, with seamless smooth normals.
function sculpt(radius, ws, hs, fn) {
  let g = new THREE.SphereGeometry(radius, ws, hs);
  const pos = g.attributes.position, n = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    n.copy(p).normalize();
    fn(p, n);
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g, 1e-5);
  g.computeVertexNormals();
  return g;
}

function headGeometry() {
  return sculpt(0.155, 56, 40, (p, n) => {
    const front = Math.max(0, n.z);
    // Narrow, squared jaw below the cheeks
    const jaw = smooth01(0.1, -0.85, n.y);
    p.x *= 1 - 0.27 * jaw;
    p.z *= 1 - 0.12 * jaw * (n.z < 0 ? 1.6 : 0.4);
    // Chin pushes forward
    p.z += 0.022 * gauss(n.y + 0.72, 0.22) * front;
    // Brow ridge
    p.z += 0.012 * gauss(n.y - 0.32, 0.12) * front ** 3;
    // Cheekbones
    const ax = Math.abs(n.x);
    p.addScaledVector(n, 0.011 * gauss(n.y - 0.02, 0.15) * gauss(ax - 0.6, 0.18) * front);
    // Eye sockets
    p.addScaledVector(n, -0.013 * gauss(Math.hypot(ax - 0.36, n.y - 0.17), 0.13) * front);
    // Fuller back of the skull
    p.z -= 0.012 * gauss(n.y - 0.25, 0.4) * Math.max(0, -n.z);
    p.x *= 0.93; p.y *= 1.1; p.z *= 1.04;
  });
}

function hairGeometry() {
  const g = new THREE.SphereGeometry(0.163, 48, 20, 0, PI * 2, 0, PI * 0.46);
  g.scale(0.94, 1.1, 1.06);
  return g;
}

function gloveGeometry() {
  return sculpt(0.13, 40, 30, (p, n) => {
    p.x *= 0.88;
    if (n.y < 0) p.y *= 0.9;
    // Rolled knuckle pad on the punching face
    p.z += 0.022 * gauss(n.y - 0.15, 0.4) * Math.max(0, n.z) ** 2;
    p.z *= 1.15;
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

  setFighters(a, b) {
    super.setFighters(a, b);
    for (const m of this.models) this.scene.add(m.blob);
  }

  // ---------------------------------------------------------------- fighter
  buildFighter(f) {
    const c = f.colors;
    const mats = [];
    const track = (m) => { if ('envMap' in m) { m.envMap = this.envMap; m.envMapIntensity = 0.45; } mats.push(m); return m; };
    const skinColor = new THREE.Color(c.skin);
    const skin = track(new THREE.MeshPhysicalMaterial({
      color: skinColor, roughness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.35,
      sheen: 0.35, sheenColor: skinColor.clone().lerp(new THREE.Color(0xffd8c0), 0.5), sheenRoughness: 0.6,
    }));
    const trunks = track(new THREE.MeshPhysicalMaterial({
      color: c.trunks, roughness: 0.32, sheen: 1, sheenRoughness: 0.35, side: THREE.DoubleSide,
      sheenColor: new THREE.Color(c.trunks).lerp(new THREE.Color(0xffffff), 0.55),
    }));
    const glove = track(new THREE.MeshPhysicalMaterial({ color: c.gloves, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.12 }));
    const trim = track(new THREE.MeshStandardMaterial({ color: c.gloves === 0xeeeeee ? c.trunks : 0xffffff, roughness: 0.5 }));
    const white = track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, side: THREE.DoubleSide }));
    const shoe = track(new THREE.MeshPhysicalMaterial({ color: c.shoes || 0x111111, roughness: 0.35, clearcoat: 0.5 }));
    const hairM = c.hair != null ? track(new THREE.MeshStandardMaterial({ color: c.hair, roughness: 0.9 })) : null;
    const browM = hairM || track(new THREE.MeshStandardMaterial({ color: 0x1a120c, roughness: 0.9 }));
    const eyeW = track(new THREE.MeshPhysicalMaterial({ color: 0xf2f0ea, roughness: 0.1, clearcoat: 1 }));
    const iris = track(new THREE.MeshStandardMaterial({ color: 0x3a2412, roughness: 0.3 }));
    const pupil = track(new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.2 }));
    const lip = track(new THREE.MeshPhysicalMaterial({ color: skinColor.clone().multiplyScalar(0.72).lerp(new THREE.Color(0x8a3a3a), 0.25), roughness: 0.35, clearcoat: 0.4 }));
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

    // ---- Legs: hip -> knee -> ankle, orthodox stance (left foot forward)
    const thighGeo = limbDown([[0, 0], [0.072, 0.02], [0.082, 0.12], [0.098, 0.45], [0.113, 0.75], [0.118, 0.93], [0.09, 1], [0, 1]], THIGH);
    const shinGeo = limbDown([[0, 0], [0.046, 0.01], [0.05, 0.12], [0.068, 0.42], [0.085, 0.66], [0.078, 0.88], [0.072, 1], [0, 1]], SHIN);
    const sleeveGeo = limbDown([[0.124, 0], [0.13, 0.5], [0.122, 1]], 0.26);
    const bootGeo = limbDown([[0.068, 0], [0.072, 0.5], [0.07, 1]], 0.16);
    const legs = [];
    const legParts = [-1, 1].map((side) => {
      const hip = new THREE.Group();
      hip.position.set(side * 0.13, HIP_Y, side < 0 ? 0.09 : -0.09);
      hip.rotation.order = 'YXZ';
      hip.rotation.y = side * 0.12;
      body.add(hip);
      part(thighGeo, skin, hip);
      part(sleeveGeo, trunks, hip, 0, 0.06, 0);
      const knee = new THREE.Group();
      knee.position.y = -THIGH;
      hip.add(knee);
      part(new THREE.SphereGeometry(0.058, 16, 12), skin, knee, 0, 0, 0.01);
      part(shinGeo, skin, knee);
      const ankle = new THREE.Group();
      ankle.position.y = -SHIN;
      knee.add(ankle);
      part(bootGeo, shoe, ankle, 0, 0.13, 0);
      part(roundedBox(0.15, 0.09, 0.29, 0.045), shoe, ankle, 0, -0.035, 0.05);
      part(roundedBox(0.155, 0.025, 0.295, 0.012), white, ankle, 0, -0.08, 0.05);
      part(new THREE.CylinderGeometry(0.073, 0.073, 0.025, 16), white, ankle, 0, 0.14, 0); // boot trim
      legs.push(hip);
      return { hip, knee, ankle };
    });

    // ---- Trunks + waistband
    const trunkGeo = latheY([[0, 0], [0.245, 0], [0.268, 0.3], [0.262, 0.7], [0.228, 0.95], [0.228, 1], [0, 1]], 0.36, 36);
    part(trunkGeo, trunks, body, 0, 0.74, 0).scale.z = 0.7;
    part(latheY([[0.229, 0], [0.237, 0.5], [0.229, 1]], 0.085, 36), white, body, 0, 1.05, 0).scale.z = 0.72;

    // ---- Torso: V-taper lathe + chest, abs, traps, deltoids
    const torso = new THREE.Group();
    torso.position.y = WAIST_Y;
    body.add(torso);
    const torsoGeo = latheY([[0, 0], [0.2, 0], [0.205, 0.12], [0.215, 0.3], [0.25, 0.48], [0.285, 0.65], [0.295, 0.78], [0.27, 0.88], [0.17, 0.96], [0.08, 1], [0, 1]], 0.66, 40);
    part(torsoGeo, skin, torso).scale.z = 0.62;
    for (const sx of [-1, 1]) {
      part(new THREE.SphereGeometry(0.13, 24, 16), skin, torso, sx * 0.12, 0.44, 0.115).scale.set(1.15, 0.72, 0.45); // pec
      part(new THREE.SphereGeometry(0.105, 24, 16), skin, torso, sx * 0.33, 0.53, 0);                             // deltoid
      part(new THREE.SphereGeometry(0.11, 20, 14), skin, torso, sx * 0.13, 0.6, -0.04).scale.set(1.2, 0.55, 0.8); // trap
      for (const [y, z] of [[0.1, 0.122], [0.18, 0.124], [0.26, 0.13]]) {
        part(new THREE.SphereGeometry(0.045, 14, 10), skin, torso, sx * 0.047, y, z).scale.set(1, 0.85, 0.35); // abs
      }
    }

    // ---- Head
    const head = new THREE.Group();
    head.position.y = 0.72;
    torso.add(head);
    part(limbDown([[0.09, 0], [0.078, 0.5], [0.074, 1]], 0.2), skin, head, 0, 0.03, -0.005).scale.z = 0.92; // neck
    part(headGeometry(), skin, head, 0, 0.13, 0);
    for (const sx of [-1, 1]) {
      // Ear
      part(new THREE.SphereGeometry(0.045, 16, 12), skin, head, sx * 0.142, 0.125, -0.005).scale.set(0.32, 1, 0.7);
      // Eye: ball, iris, pupil, upper lid
      const eye = new THREE.Group();
      eye.position.set(sx * 0.051, 0.158, 0.124);
      head.add(eye);
      part(new THREE.SphereGeometry(0.023, 20, 16), eyeW, eye);
      part(new THREE.CircleGeometry(0.011, 20), iris, eye, 0, 0, 0.0232);
      part(new THREE.CircleGeometry(0.005, 16), pupil, eye, 0, 0, 0.0234);
      const lid = part(new THREE.SphereGeometry(0.0255, 20, 10, 0, PI * 2, 0, PI * 0.45), skin, eye);
      lid.rotation.x = 0.12;
      // Brow
      const brow = part(new THREE.CapsuleGeometry(0.008, 0.045, 4, 8), browM, head, sx * 0.054, 0.19, 0.146);
      brow.rotation.z = PI / 2 + sx * 0.12;
    }
    // Nose: bridge, tip, nostrils
    part(new THREE.CapsuleGeometry(0.014, 0.04, 4, 10), skin, head, 0, 0.13, 0.15).rotation.x = -0.4;
    part(new THREE.SphereGeometry(0.016, 16, 12), skin, head, 0, 0.1, 0.16).scale.set(1.15, 0.9, 0.85);
    for (const sx of [-1, 1]) part(new THREE.SphereGeometry(0.009, 10, 8), skin, head, sx * 0.014, 0.095, 0.153);
    // Lips with mouthguard peeking through
    const upperLip = part(new THREE.CapsuleGeometry(0.0065, 0.034, 4, 8), lip, head, 0, 0.06, 0.143);
    upperLip.rotation.z = PI / 2; upperLip.scale.z = 0.6;
    const lowerLip = part(new THREE.CapsuleGeometry(0.0075, 0.03, 4, 8), lip, head, 0, 0.047, 0.141);
    lowerLip.rotation.z = PI / 2; lowerLip.scale.z = 0.6;
    part(new THREE.BoxGeometry(0.026, 0.004, 0.006), guard, head, 0, 0.0535, 0.143);
    if (hairM) {
      const hair = part(hairGeometry(), hairM, head, 0, 0.134, -0.004);
      hair.rotation.x = -0.32;
    }

    // ---- Arms + gloves (driven every frame by poseFighter)
    const upperGeo = limbZ([[0, 0], [0.08, 0.02], [0.09, 0.2], [0.096, 0.45], [0.085, 0.7], [0.067, 0.95], [0, 1]]);
    const foreGeo = limbZ([[0, 0], [0.062, 0.02], [0.075, 0.25], [0.066, 0.6], [0.054, 0.92], [0, 1]]);
    const gloveGeo = gloveGeometry();
    const cuffGeo = latheY([[0.1, 0], [0.096, 0.5], [0.086, 1]], 0.15, 28).rotateX(-PI / 2);
    const seg = (geo) => { const m = new THREE.Mesh(geo, skin); m.castShadow = true; torso.add(m); return m; };
    const arms = ['L', 'R'].map((hand) => {
      const inner = hand === 'L' ? 1 : -1;
      const g = new THREE.Group();
      torso.add(g);
      part(gloveGeo, glove, g, 0, 0, 0.03);
      const thumb = part(new THREE.CapsuleGeometry(0.04, 0.09, 6, 12), glove, g, inner * 0.098, 0.0, 0.05);
      thumb.rotation.set(PI / 2.3, 0, inner * 0.25);
      part(cuffGeo, glove, g, 0, 0, -0.07);
      part(new THREE.CylinderGeometry(0.093, 0.093, 0.03, 28).rotateX(PI / 2), trim, g, 0, 0, -0.2);
      return {
        hand,
        upper: seg(upperGeo),
        fore: seg(foreGeo),
        elbow: seg(new THREE.SphereGeometry(0.063, 16, 12)),
        glove: g,
        cur: (hand === 'L' ? POSE.guardL : POSE.guardR).clone(),
      };
    });

    // ---- Soft contact shadow on the canvas
    const blob = new THREE.Mesh(
      new THREE.PlaneGeometry(1.3, 1.3).rotateX(-PI / 2),
      new THREE.MeshBasicMaterial({ map: this.blobTex, transparent: true, depthWrite: false }),
    );
    blob.renderOrder = 1;
    mats.push(blob.material);

    return {
      root, body, torso, head, legs, legParts, arms, mats, blob, hitMats: [skin, trunks],
      walk: 0, fallen: 0, lean: 0, twist: 0, headX: 0, headY: 0, slip: 0, dip: 0,
      dispose() {
        blob.removeFromParent();
        blob.geometry.dispose();
        root.traverse((o) => o.geometry && o.geometry.dispose());
        mats.forEach((m) => m.dispose());
      },
    };
  }

  poseFighter(m, f, dt) {
    super.poseFighter(m, f, dt);
    const stand = 1 - m.fallen;
    const crouch = (f.blocking ? 1.3 : 1) * stand;
    const swing = Math.min(1, f.speed / 2) * stand;
    let height = 0;
    m.legParts.forEach((L, i) => {
      const ph = m.walk + (i ? PI : 0);
      const thigh = -0.3 * crouch + Math.sin(ph) * 0.42 * swing;
      const knee = 0.58 * crouch + Math.max(0, Math.cos(ph)) * 0.55 * swing;
      L.hip.rotation.x = thigh;
      L.knee.rotation.x = knee;
      L.ankle.rotation.x = -(thigh + knee); // keep the foot flat
      height = Math.max(height, THIGH * Math.cos(thigh) + SHIN * Math.cos(thigh + knee) + FOOT);
    });
    // Drop the body so the planted foot stays on the canvas
    // (hips are HIP_Y above the floor when the legs are straight)
    m.body.position.y += height - HIP_Y;
    // Orthodox stance: lead (left) shoulder slightly forward
    m.torso.rotation.y += 0.14 * stand;

    m.blob.position.set(f.pos.x, 0.004, f.pos.z);
    m.blob.scale.setScalar(1 + m.fallen * 0.8);
  }
}
