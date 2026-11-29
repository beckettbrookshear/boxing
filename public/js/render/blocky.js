// "Blocky" graphics tier: everything is built from boxes in code, no model files.
//
// To move up to high-detail graphics later, write a new renderer (e.g.
// render/hd.js using GLTF models + skeletal animation) that exposes the same
// methods: setFighters(), effect(), excite(), resize(), render(). Gameplay code
// never touches Three.js, so nothing else needs to change.
import * as THREE from '../../vendor/three.module.js';
import { downPose, mix } from './knockdown.js';

export const v =(x, y, z) => new THREE.Vector3(x, y, z);
const Z_AXIS = v(0, 0, 1);
export const WAIST_Y = 1.05;

export const POSE = {
  guardL: v(-0.2, 0.52, 0.34), guardR: v(0.2, 0.46, 0.3),
  blockL: v(-0.11, 0.72, 0.3), blockR: v(0.11, 0.72, 0.3),       // high guard: gloves in front of the face
  sideL: v(-0.3, 0.8, 0.12), sideR: v(0.3, 0.8, 0.12),            // side guard: gloves at the temples, elbows out
  lowL: v(-0.15, 0.2, 0.36), lowR: v(0.15, 0.24, 0.36),           // low guard: gloves down over the body
  winL: v(-0.32, 1.25, 0.1), winR: v(0.32, 1.25, 0.1),
  shoulderL: v(-0.34, 0.52, 0), shoulderR: v(0.34, 0.52, 0),
};

const MOVE_POSE = {
  jab:   { hand: 'L', wind: v(-0.22, 0.5, 0.22), ext: v(-0.05, 0.68, 1.05), twist: 0.25, lean: 0.08 },
  cross: { hand: 'R', wind: v(0.24, 0.45, 0.14), ext: v(0.02, 0.68, 1.12), twist: -0.45, lean: 0.15 },
  hook:  { hand: 'L', wind: v(-0.62, 0.6, 0.2), ext: v(0.2, 0.7, 0.75), twist: 0.6, lean: 0.1, mid: v(-0.5, 0.66, 0.8) },
  upper: { hand: 'R', wind: v(0.26, 0.05, 0.3), ext: v(0.04, 0.82, 0.6), twist: -0.3, lean: -0.04, dip: 0.12 },
};

// Power move poses, one per style in game/powers.js.
//   wind/ext: striking glove at the end of the windup / at full extension
//   twist/lean: torso rotation during windup (W) and strike (A)
const POWER_POSE = {
  haymaker: { hand: 'R', wind: v(0.42, 1.05, -0.3), ext: v(0, 0.6, 1.15), twistW: 0.9, twistA: -0.8, leanW: -0.15, leanA: 0.32 },
  rocket:   { hand: 'R', wind: v(0.22, -0.05, 0.3), ext: v(0.03, 1.35, 0.45), twistW: 0.3, twistA: -0.35, leanW: 0.28, leanA: -0.18, dipW: 0.32, jump: 0.55 },
  tornado:  { hand: 'L', wind: v(-0.62, 0.7, 0.05), ext: v(0.35, 0.72, 0.85), twistW: 0, twistA: 0.7, leanW: 0.05, leanA: 0.12, spin: true },
  comet:    { hand: 'R', wind: v(0.32, 0.5, -0.25), ext: v(0.02, 0.7, 1.2), twistW: 0.5, twistA: -0.5, leanW: 0.12, leanA: 0.45, other: v(-0.3, 0.45, -0.2) },
  rush:     { hand: 'L', wind: v(-0.13, 0.62, 0.32), ext: v(-0.05, 0.68, 1.05), twistW: 0, twistA: 0, leanW: 0.22, leanA: 0.25, rush: true },
};

// Leg dimensions and standing stance; each tier can override legConfig().
//   hipY: hip joint height in the model; thighLen/shinLen/foot: hip->knee->ankle->sole
//   thigh/knee: stance angles; swing/kneeSwing: walk cycle; twist: torso turn in stance
const BLOCKY_LEGS = { hipY: 0.92, thighLen: 0.5, shinLen: 0.34, foot: 0.08, thigh: 0, knee: 0, swing: 0.5, kneeSwing: 0.5, twist: 0 };

const ease = (t) => t * t * (3 - 2 * t);
const clamp01 = (t) => Math.max(0, Math.min(1, t));
const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));

export class BlockyRenderer {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x05060a);
    this.scene.fog = new THREE.Fog(0x05060a, 14, 34);

    this.camera = new THREE.PerspectiveCamera(55, 1, 0.1, 100);
    this.camera.position.set(0, 4, 9);
    this.camLook = v(0, 1.2, 0);
    this.camPos = this.camera.position.clone();
    this.shake = 0;
    this.excitement = 0.2;
    this.time = 0;
    this.fxBoost = 1;    // brightness of power-move sparks (HD raises it so they bloom)
    this.gloveGlow = 0.8; // how brightly gloves light up with a power move

    this.buildLights();
    this.buildArena();
    this.buildCrowd();
    this.buildParticles();
    this.buildPowerFx();
    this.models = [];
    this.onResize = () => this.resize();
    this.resize();
    window.addEventListener('resize', this.onResize);
  }

  dispose() {
    window.removeEventListener('resize', this.onResize);
    for (const m of this.models) m.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  // Geometry hooks: subclasses (e.g. smooth.js) override these for a different look.
  crowdGeometry() {
    return { body: new THREE.BoxGeometry(0.45, 0.6, 0.3), head: new THREE.BoxGeometry(0.26, 0.28, 0.26), flat: true };
  }

  particleGeometry() { return new THREE.BoxGeometry(0.06, 0.06, 0.06); }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- scene
  buildLights() {
    this.scene.add(new THREE.HemisphereLight(0x8090ff, 0x201008, 0.6));
    const spot = new THREE.SpotLight(0xfff4e0, 3.2, 0, 0.62, 0.5, 0);
    spot.position.set(0, 11, 0);
    spot.target.position.set(0, 0, 0);
    spot.castShadow = true;
    spot.shadow.mapSize.set(2048, 2048);
    spot.shadow.camera.near = 4;
    spot.shadow.camera.far = 16;
    spot.shadow.bias = -0.0005;
    this.scene.add(spot, spot.target);
    const fill = new THREE.DirectionalLight(0x99aaff, 0.5);
    fill.position.set(-5, 6, 8);
    this.scene.add(fill);
  }

  buildArena() {
    const s = this.scene;
    const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, flatShading: true, ...extra });

    // Floor
    const floor = new THREE.Mesh(new THREE.BoxGeometry(60, 0.2, 60), std(0x111216));
    floor.position.y = -0.9;
    this.floor = floor;
    floor.receiveShadow = true;
    s.add(floor);

    // Arena platform
    const apron = new THREE.Mesh(new THREE.BoxGeometry(9.4, 0.8, 9.4), std(0x1b2a6b));
    apron.position.y = -0.43; // top just under the mat, so they don't z-fight
    apron.receiveShadow = true;
    s.add(apron);

    const mat = new THREE.Mesh(new THREE.BoxGeometry(9, 0.04, 9), new THREE.MeshStandardMaterial({ map: this.matTexture(), roughness: 0.9 }));
    mat.position.y = -0.02;
    mat.receiveShadow = true;
    s.add(mat);

    // Arena edge: corner pillars and a glowing energy barrier (no ring ropes)
    this.buildBarrier((w, h, d) => new THREE.BoxGeometry(w, h, d), std);

    // Commentary table
    const table = new THREE.Mesh(new THREE.BoxGeometry(4, 0.7, 0.9), std(0x222222));
    table.position.set(0, -0.45, 5.6);
    s.add(table);

    // Lighting truss overhead
    const truss = new THREE.Group();
    const trussMat = std(0x333333, { metalness: 0.7, roughness: 0.4 });
    for (const [w, d, x, z] of [[8, 0.2, 0, -4], [8, 0.2, 0, 4], [0.2, 8, -4, 0], [0.2, 8, 4, 0]]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(w, 0.2, d), trussMat);
      bar.position.set(x, 0, z);
      truss.add(bar);
    }
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff6d8 });
    for (let i = -3; i <= 3; i += 2) {
      for (const z of [-4, 4]) {
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.15, 0.4), lampMat);
        lamp.position.set(i, -0.15, z);
        truss.add(lamp);
      }
    }
    truss.position.y = 8;
    s.add(truss);

    // Jumbotron-ish screens around the arena
    const screenMat = new THREE.MeshBasicMaterial({ color: 0x1a2a55 });
    for (let i = 0; i < 4; i++) {
      const scr = new THREE.Mesh(new THREE.BoxGeometry(6, 2.5, 0.2), screenMat);
      const a = (i * Math.PI) / 2;
      scr.position.set(Math.sin(a) * 17, 6, Math.cos(a) * 17);
      scr.rotation.y = a;
      s.add(scr);
    }
  }

  // Pillars at the four corners and a see-through energy wall between them,
  // standing where the fighters' bodies meet the arena limit (ARENA_HALF in match.js).
  // box(w, h, d) makes the pillar shapes; std(color, extra) makes materials.
  buildBarrier(box, std) {
    // Grouped so setArena('platform') can take the whole barrier away.
    const s = new THREE.Group();
    this.barrier = s;
    this.scene.add(s);
    const E = 4.2;
    const corners = [[-E, -E], [E, -E], [E, E], [-E, E]];
    // Red and blue sides for the two fighters; gold on the neutral corners.
    const glowColors = [0xff3b2f, 0xffc23a, 0x3b7bff, 0xffc23a];
    const stone = std(0x2a2d36, { roughness: 0.6, metalness: 0.3 });
    corners.forEach(([x, z], i) => {
      const pillar = new THREE.Mesh(box(0.42, 1.3, 0.42), stone);
      pillar.position.set(x, 0.65, z);
      pillar.castShadow = true;
      pillar.receiveShadow = true;
      s.add(pillar);
      const cap = new THREE.Mesh(box(0.46, 0.14, 0.46), new THREE.MeshBasicMaterial({ color: glowColors[i] }));
      cap.position.set(x, 1.36, z);
      s.add(cap);
      const band = new THREE.Mesh(box(0.44, 0.06, 0.44), new THREE.MeshBasicMaterial({ color: glowColors[i] }));
      band.position.set(x, 0.3, z);
      s.add(band);
    });
    const wallMat = new THREE.MeshBasicMaterial({
      map: this.barrierTexture(), color: 0x66ccff, transparent: true, opacity: 0.55,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    const lineMat = new THREE.MeshBasicMaterial({ color: 0x7fd8ff });
    for (let i = 0; i < 4; i++) {
      const [x1, z1] = corners[i], [x2, z2] = corners[(i + 1) % 4];
      const len = Math.hypot(x2 - x1, z2 - z1) - 0.42;
      const rot = Math.atan2(x2 - x1, z2 - z1) - Math.PI / 2;
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(len, 1.2), wallMat);
      wall.position.set((x1 + x2) / 2, 0.6, (z1 + z2) / 2);
      wall.rotation.y = rot;
      wall.renderOrder = 2;
      s.add(wall);
      const line = new THREE.Mesh(new THREE.BoxGeometry(len, 0.03, 0.05), lineMat);
      line.position.set((x1 + x2) / 2, 0.02, (z1 + z2) / 2);
      line.rotation.y = rot;
      s.add(line);
    }
  }

  // Faint at the top, bright at the floor, with scan lines.
  barrierTexture() {
    const c = document.createElement('canvas');
    c.width = 4; c.height = 128;
    const g = c.getContext('2d');
    const grd = g.createLinearGradient(0, 0, 0, 128);
    grd.addColorStop(0, 'rgba(255,255,255,0)');
    grd.addColorStop(0.7, 'rgba(255,255,255,0.18)');
    grd.addColorStop(1, 'rgba(255,255,255,0.6)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 4, 128);
    g.fillStyle = 'rgba(255,255,255,0.12)';
    for (let y = 0; y < 128; y += 8) g.fillRect(0, y, 4, 2);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  matTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const g = c.getContext('2d');
    g.fillStyle = '#cfd6e3';
    g.fillRect(0, 0, 512, 512);
    g.strokeStyle = '#b8c0d0';
    g.lineWidth = 2;
    for (let i = 0; i <= 512; i += 32) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 512); g.stroke();
      g.beginPath(); g.moveTo(0, i); g.lineTo(512, i); g.stroke();
    }
    g.fillStyle = '#1b2a6b';
    g.fillRect(166, 206, 180, 100);
    g.fillStyle = '#ffffff';
    g.font = 'bold 34px sans-serif';
    g.textAlign = 'center';
    g.fillText('BLOCK', 256, 250);
    g.font = 'bold 30px sans-serif';
    g.fillText('BRAWLERS', 256, 290);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  buildCrowd() {
    const spots = [];
    for (let side = 0; side < 4; side++) {
      const a = (side * Math.PI) / 2;
      for (let row = 0; row < 7; row++) {
        const dist = 7 + row * 1.0;
        const half = dist - 0.5;
        for (let c = -half; c <= half; c += 0.75) {
          if (Math.random() < 0.12) continue;
          const lx = c + (Math.random() - 0.5) * 0.15, lz = dist;
          spots.push({
            x: Math.sin(a) * lz + Math.cos(a) * lx,
            z: Math.cos(a) * lz - Math.sin(a) * lx,
            y: -0.8 + row * 0.5,
            yaw: a + Math.PI,
            phase: Math.random() * Math.PI * 2,
            freq: 5 + Math.random() * 5,
          });
        }
      }
    }
    // Seat tiers
    for (let side = 0; side < 4; side++) {
      const a = (side * Math.PI) / 2;
      for (let row = 0; row < 7; row++) {
        const dist = 7 + row * 1.0, w = 2 * dist + 1;
        const tier = new THREE.Mesh(new THREE.BoxGeometry(w, 0.5 * (row + 1), 1), new THREE.MeshStandardMaterial({ color: 0x15161c, roughness: 1 }));
        tier.position.set(Math.sin(a) * (dist + 0.1), -0.8 + 0.25 * (row + 1) - 0.25, Math.cos(a) * (dist + 0.1));
        tier.rotation.y = a;
        this.scene.add(tier);
      }
    }
    const n = spots.length;
    const cg = this.crowdGeometry();
    const bodyMat = new THREE.MeshStandardMaterial({ roughness: 1, flatShading: cg.flat });
    this.crowdBodies = new THREE.InstancedMesh(cg.body, bodyMat, n);
    this.crowdHeads = new THREE.InstancedMesh(cg.head, new THREE.MeshStandardMaterial({ roughness: 0.9 }), n);
    const shirt = [0x8a2b2b, 0x2b4a8a, 0x2b8a4a, 0x8a7a2b, 0x5a2b8a, 0x444444, 0xaaaaaa, 0x8a4a2b];
    const skin = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0x5c3a1e, 0xffdbac];
    const col = new THREE.Color();
    spots.forEach((p, i) => {
      this.crowdBodies.setColorAt(i, col.setHex(shirt[i % shirt.length]));
      this.crowdHeads.setColorAt(i, col.setHex(skin[(i * 7) % skin.length]));
    });
    this.crowdSpots = spots;
    this.scene.add(this.crowdBodies, this.crowdHeads);
    this.dummy = new THREE.Object3D();

    // Camera flashes
    this.flashes = [];
    const fm = new THREE.MeshBasicMaterial({ color: 0xffffff });
    for (let i = 0; i < 24; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.12), fm);
      m.visible = false;
      this.scene.add(m);
      this.flashes.push({ mesh: m, t: 0 });
    }
    this.updateCrowd(0);
  }

  updateCrowd(dt) {
    const t = this.time, ex = this.excitement, d = this.dummy;
    this.crowdSpots.forEach((p, i) => {
      const jump = Math.max(0, Math.sin(t * p.freq + p.phase)) * (0.04 + 0.3 * ex * ((i % 3) / 2 + 0.3));
      d.position.set(p.x, p.y + 0.3 + jump, p.z);
      d.rotation.set(0, p.yaw, 0);
      d.updateMatrix();
      this.crowdBodies.setMatrixAt(i, d.matrix);
      d.position.y += 0.45;
      d.updateMatrix();
      this.crowdHeads.setMatrixAt(i, d.matrix);
    });
    this.crowdBodies.instanceMatrix.needsUpdate = true;
    this.crowdHeads.instanceMatrix.needsUpdate = true;

    for (const f of this.flashes) {
      f.t -= dt;
      if (f.t <= 0) {
        f.mesh.visible = false;
        if (Math.random() < dt * (0.5 + 8 * ex)) {
          const p = this.crowdSpots[Math.floor(Math.random() * this.crowdSpots.length)];
          f.mesh.position.set(p.x, p.y + 1, p.z);
          f.mesh.visible = true;
          f.t = 0.06;
        }
      }
    }
    this.excitement = damp(this.excitement, 0.15, 0.6, dt);
  }

  buildParticles() {
    this.particles = [];
    const geo = this.particleGeometry();
    const mats = [0xffffff, 0xffe066, 0xaad8ff].map((c) => new THREE.MeshBasicMaterial({ color: c }));
    for (let i = 0; i < 120; i++) {
      const m = new THREE.Mesh(geo, mats[i % 3]);
      m.visible = false;
      this.scene.add(m);
      this.particles.push({ mesh: m, vel: v(0, 0, 0), life: 0 });
    }
    this.pIndex = 0;
  }

  burst(pos, count, speed) {
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.pIndex++ % this.particles.length];
      p.mesh.position.copy(pos);
      p.vel.set((Math.random() - 0.5) * speed, Math.random() * speed * 0.8, (Math.random() - 0.5) * speed);
      p.life = 0.25 + Math.random() * 0.35;
      p.mesh.visible = true;
      p.mesh.scale.setScalar(0.6 + Math.random() * 1.2);
    }
  }

  updateParticles(dt) {
    for (const p of this.particles) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.vel.y -= 9 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      if (p.life <= 0) p.mesh.visible = false;
    }
  }

  // ---------------------------------------------------------------- power-move effects
  // Colored sparks (each has its own material so it can take the move's element
  // color) and expanding shockwave rings.
  buildPowerFx() {
    this.pfx = [];
    const geo = this.particleGeometry();
    for (let i = 0; i < 160; i++) {
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff }));
      mesh.visible = false;
      this.scene.add(mesh);
      this.pfx.push({ mesh, vel: v(0, 0, 0), life: 0, max: 1, grav: 0, size: 1 });
    }
    this.pfxIndex = 0;
    this.rings = [];
    const ringGeo = new THREE.RingGeometry(0.32, 0.42, 48);
    for (let i = 0; i < 4; i++) {
      const mesh = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
      mesh.visible = false;
      this.scene.add(mesh);
      this.rings.push({ mesh, t: 1, dur: 0.45, grow: 8 });
    }
    this.ringIndex = 0;
    this._fxPos = v(0, 0, 0);
  }

  sparks(pos, color, count, speed, { life = 0.45, grav = 4, size = 1.4, up = 0.4 } = {}) {
    for (let i = 0; i < count; i++) {
      const p = this.pfx[this.pfxIndex++ % this.pfx.length];
      p.mesh.position.copy(pos);
      p.vel.set((Math.random() - 0.5) * speed, (Math.random() - 0.5 + up) * speed, (Math.random() - 0.5) * speed);
      p.max = p.life = life * (0.6 + Math.random() * 0.6);
      p.grav = grav;
      p.size = size * (0.6 + Math.random() * 0.8);
      p.mesh.material.color.setHex(color).multiplyScalar(this.fxBoost);
      p.mesh.visible = true;
    }
  }

  shockwave(pos, color, { dur = 0.45, grow = 8 } = {}) {
    const r = this.rings[this.ringIndex++ % this.rings.length];
    r.mesh.position.copy(pos);
    r.mesh.material.color.setHex(color).multiplyScalar(this.fxBoost);
    r.mesh.visible = true;
    r.t = 0; r.dur = dur; r.grow = grow;
  }

  updatePowerFx(dt) {
    for (const p of this.pfx) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.vel.y -= p.grav * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.scale.setScalar(p.size * Math.max(0.05, p.life / p.max));
      if (p.life <= 0) p.mesh.visible = false;
    }
    for (const r of this.rings) {
      if (r.t >= r.dur) continue;
      r.t += dt;
      const k = Math.min(1, r.t / r.dur);
      r.mesh.scale.setScalar(1 + k * r.grow);
      r.mesh.material.opacity = 1 - k;
      r.mesh.lookAt(this.camera.position); // always face the viewer
      if (r.t >= r.dur) r.mesh.visible = false;
    }
    if (!this.fighters) return;
    // Gloves glow in the power move's color: pulsing when ready, full blast while it's thrown.
    // Needs model.gloveMat (the glove material) from buildFighter.
    this.fighters.forEach((f, i) => {
      const m = this.models[i];
      if (!m.gloveMat) return;
      const powering = f.state === 'attack' && f.move && f.move.isPower;
      const glow = powering ? 1 : f.powerReady && !f.isDown ? 0.3 + 0.2 * Math.sin(f.time * 8) : 0;
      m.gloveMat.emissive.setHex(f.powerMove.color).multiplyScalar(glow * this.gloveGlow);
    });
    // Trails from the gloves during a power move, and a simmer when one is ready.
    if (dt <= 0) return;
    this.fighters.forEach((f, i) => {
      const m = this.models[i];
      const color = f.powerMove.color;
      const striking = f.state === 'attack' && f.move && f.move.isPower && f.attackPhase !== 'recovery';
      const ready = f.powerReady && !f.isDown && f.state !== 'attack';
      if (!striking && !(ready && Math.random() < dt * 10)) return;
      for (const arm of m.arms) {
        if (striking && f.move.style !== 'rush' && f.move.style !== 'tornado' && arm.hand !== f.move.hand) continue;
        arm.glove.getWorldPosition(this._fxPos);
        if (striking) this.sparks(this._fxPos, color, 2, 1.2, { life: 0.35, grav: 0, size: 1.6, up: 0 });
        else this.sparks(this._fxPos, color, 1, 0.6, { life: 0.5, grav: -1.5, size: 1, up: 0.6 });
      }
    });
  }

  // ---------------------------------------------------------------- fighters
  // Any number of fighters (2, or 3 for a 2-on-1). The first two face each other.
  setFighters(...fighters) {
    for (const m of this.models) { this.scene.remove(m.root); m.dispose(); }
    this.fighters = fighters;
    this.models = fighters.map((f) => this.buildFighter(f));
    for (const m of this.models) this.scene.add(m.root);
  }

  // 'barrier': the energy wall around the edge. 'platform': no wall, the mat
  // is a raised stage over a deep drop (fighters can be knocked off it).
  setArena(kind) {
    const platform = kind === 'platform';
    if (platform && !this.platform) this.buildPlatform();
    if (this.barrier) this.barrier.visible = !platform;
    if (this.platform) this.platform.visible = platform;
    if (this.floor) {
      if (this.floorY == null) this.floorY = this.floor.position.y;
      this.floor.position.y = platform ? -16 : this.floorY;
    }
    this.arenaKind = kind;
  }

  // A tall column under the arena (so it reads as a stage over a drop) and a
  // glowing warning strip along the edge.
  buildPlatform() {
    const g = new THREE.Group();
    const column = new THREE.Mesh(new THREE.BoxGeometry(9.2, 14, 9.2),
      new THREE.MeshStandardMaterial({ color: 0x1b2340, roughness: 0.7, metalness: 0.2 }));
    column.position.y = -7.85;
    g.add(column);
    const rim = new THREE.MeshBasicMaterial({ color: 0xffb020 });
    const E = 4.52;
    for (const [w, d, x, z] of [[2 * E, 0.08, 0, E], [2 * E, 0.08, 0, -E], [0.08, 2 * E, E, 0], [0.08, 2 * E, -E, 0]]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(w, 0.03, d), rim);
      strip.position.set(x, 0.015, z);
      g.add(strip);
    }
    // Light strips running down the column's corners
    const glow = new THREE.MeshBasicMaterial({ color: 0x3b7bff });
    for (const [x, z] of [[-4.6, -4.6], [4.6, -4.6], [4.6, 4.6], [-4.6, 4.6]]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 14, 0.08), glow);
      bar.position.set(x, -7.85, z);
      g.add(bar);
    }
    this.platform = g;
    this.scene.add(g);
  }

  buildFighter(f) {
    const c = f.colors;
    const mats = [];
    const mat = (color, extra) => { const m = new THREE.MeshStandardMaterial({ color, roughness: 0.65, flatShading: true, ...extra }); mats.push(m); return m; };
    const skin = mat(c.skin), trunks = mat(c.trunks), glove = mat(c.gloves, { roughness: 0.9 }); // cloth hand wraps
    const shoe = mat(c.shoes || 0x111111), hair = mat(c.hair || 0x222222), white = mat(0xffffff), black = mat(0x111111);
    const box = (w, h, d, m, parent, x = 0, y = 0, z = 0) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };

    const root = new THREE.Group();
    root.rotation.order = 'YXZ';
    const body = new THREE.Group();
    root.add(body);

    // Legs: hip -> knee
    const legParts = [-1, 1].map((side) => {
      const hip = new THREE.Group();
      hip.position.set(side * 0.16, 0.92, 0);
      body.add(hip);
      box(0.22, 0.5, 0.24, skin, hip, 0, -0.27, 0);
      const knee = new THREE.Group();
      knee.position.y = -0.5;
      hip.add(knee);
      box(0.22, 0.38, 0.24, skin, knee, 0, -0.18, 0);
      box(0.25, 0.12, 0.34, shoe, knee, 0, -0.36, 0.04);
      box(0.24, 0.14, 0.26, white, knee, 0, -0.26, 0); // socks
      return { hip, knee };
    });
    const legs = legParts.map((l) => l.hip);

    // Trunks
    box(0.52, 0.34, 0.32, trunks, body, 0, 0.92, 0);
    box(0.54, 0.07, 0.34, white, body, 0, 1.08, 0);

    // Torso
    const torso = new THREE.Group();
    torso.position.y = WAIST_Y;
    body.add(torso);
    // Short-sleeved shirt in the fighter's kit color
    const shirt = mat(c.shirt ?? c.trunks, { roughness: 0.85 });
    box(0.5, 0.32, 0.28, shirt, torso, 0, 0.16, 0);
    box(0.62, 0.3, 0.32, shirt, torso, 0, 0.44, 0);
    box(0.2, 0.03, 0.2, white, torso, 0, 0.6, 0); // collar

    // Head
    const head = new THREE.Group();
    head.position.y = 0.72;
    torso.add(head);
    box(0.13, 0.1, 0.13, skin, head, 0, -0.1, 0); // neck
    box(0.32, 0.34, 0.32, skin, head, 0, 0.1, 0);
    box(0.34, 0.1, 0.34, hair, head, 0, 0.3, -0.01);
    box(0.06, 0.05, 0.02, black, head, -0.08, 0.13, 0.165);
    box(0.06, 0.05, 0.02, black, head, 0.08, 0.13, 0.165);
    box(0.14, 0.04, 0.02, c.mouthguard ? mat(c.mouthguard) : white, head, 0, 0.0, 0.165);

    // Arms (upper + fore segments stretched between points) and wrapped fists
    const seg = () => { const m = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 1), skin); m.castShadow = true; torso.add(m); return m; };
    // Sleeve: rides on the upper arm (which placeSeg stretches along z), covering its top 40%
    const sleeve = (arm) => { const s = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.17, 0.4), shirt); s.position.z = -0.3; s.castShadow = true; arm.add(s); return arm; };
    const arms = ['L', 'R'].map((hand) => {
      const g = box(0.18, 0.18, 0.2, glove, torso);
      box(0.15, 0.15, 0.12, glove, g, 0, 0, -0.15); // wrapped wrist
      return { hand, upper: sleeve(seg()), fore: seg(), glove: g, cur: (hand === 'L' ? POSE.guardL : POSE.guardR).clone() };
    });

    const model = {
      root, body, torso, head, legs, legParts, arms, mats, hitMats: [skin, shirt, trunks], gloveMat: glove,
      walk: 0, fallen: 0, dw: 0, lean: 0, twist: 0, headX: 0, headY: 0, slip: 0, dip: 0,
      dispose() { root.traverse((o) => o.geometry && o.geometry.dispose()); mats.forEach((m) => m.dispose()); },
    };
    return model;
  }

  legConfig() { return BLOCKY_LEGS; }
  shoulder(hand) { return hand === 'L' ? POSE.shoulderL : POSE.shoulderR; }

  // Standing pose: stance angles plus walk cycle; hips lowered so the planted foot stays down.
  standPose(m, f, dt, cfg) {
    m.walk += dt * f.speed * 6;
    const crouch = f.blocking ? 1.3 : 1, swing = Math.min(1, f.speed / 2);
    const legs = [0, 1].map((i) => {
      const ph = m.walk + i * Math.PI;
      return [cfg.thigh * crouch + Math.sin(ph) * cfg.swing * swing,
        cfg.knee * crouch + Math.max(0, Math.cos(ph)) * cfg.kneeSwing * swing];
    });
    let hipH = 0;
    for (const [th, kn] of legs) hipH = Math.max(hipH, cfg.thighLen * Math.cos(th) + cfg.shinLen * Math.cos(th + kn) + cfg.foot);
    return {
      hipH, hipZ: 0, pitch: 0, roll: 0, lean: 0.06, head: 0, headY: 0,
      tL: legs[0][0], kL: legs[0][1], tR: legs[1][0], kR: legs[1][1],
      L: POSE.guardL.toArray(), R: POSE.guardR.toArray(),
    };
  }

  // Upper arm + forearm stretched between shoulder, a guessed elbow and the glove.
  placeArm(arm, sh, g) {
    const len = sh.distanceTo(g);
    const bend = clamp01(1 - len / 1.1);
    const side = arm.hand === 'L' ? -1 : 1;
    const elbow = sh.clone().lerp(g, 0.5).add(v(side * 0.14 * bend, -0.2 * bend, -0.06 * bend));
    placeSeg(arm.upper, sh, elbow);
    placeSeg(arm.fore, elbow, g);
    if (arm.elbow) arm.elbow.position.copy(elbow);
    arm.glove.position.copy(g);
    arm.glove.quaternion.copy(arm.fore.quaternion);
  }

  poseFighter(m, f, dt, match) {
    const t = f.time;
    m.root.visible = f.state !== 'out';
    m.root.position.set(f.pos.x, 0, f.pos.z);
    m.root.rotation.y = f.yaw;
    m.root.scale.setScalar(f.scale || 1);

    // Defaults
    let L = POSE.guardL, R = POSE.guardR;
    let lean = 0.06, twist = 0, headX = 0, headY = 0, slip = 0, dip = 0;
    let snap = false, snapHand = null, spin = 0, jump = 0;
    const bob = Math.sin(t * 7) * 0.025;

    if (f.state === 'attack' && f.move && f.move.isPower) {
      ({ L, R, twist, lean, dip, spin, jump, snapHand } = powerPose(f));
      snap = true;
    } else if (f.state === 'attack' && f.move) {
      const mp = MOVE_POSE[f.moveType];
      const mv = f.move, at = f.stateT;
      const guard = mp.hand === 'L' ? POSE.guardL : POSE.guardR;
      let pos, k;
      if (at < mv.windup) { k = ease(at / mv.windup); pos = guard.clone().lerp(mp.wind, k); k *= 0.3; }
      else if (at < mv.windup + mv.active) {
        k = clamp01((at - mv.windup) / mv.active);
        if (mp.mid) pos = k < 0.5 ? mp.wind.clone().lerp(mp.mid, k * 2) : mp.mid.clone().lerp(mp.ext, (k - 0.5) * 2);
        else pos = mp.wind.clone().lerp(mp.ext, ease(Math.min(1, k * 1.6)));
        k = 1;
      } else {
        k = 1 - ease(clamp01((at - mv.windup - mv.active) / mv.recovery));
        pos = guard.clone().lerp(mp.ext, k);
      }
      if (mp.hand === 'L') L = pos; else R = pos;
      twist = mp.twist * k;
      lean = 0.06 + mp.lean * k;
      dip = (mp.dip || 0) * (at < mv.windup ? ease(at / mv.windup) : k * 0.3);
      snap = true;
      snapHand = mp.hand;
    } else if (f.blocking) {
      if (f.guard === 'low') { L = POSE.lowL; R = POSE.lowR; lean = 0.32; dip = 0.12; }
      else if (f.guard === 'side') { L = POSE.sideL; R = POSE.sideR; lean = 0.1; dip = 0.06; }
      else { L = POSE.blockL; R = POSE.blockR; lean = 0.18; dip = 0.04; }
    } else if (f.state === 'fall') {
      // Arms flailing as they go over the edge
      const w = Math.sin(t * 22) * 0.25;
      L = v(-0.55, 1.1 + w, 0.1); R = v(0.55, 1.1 - w, 0.1); lean = -0.5; headX = -0.4;
    } else if (f.state === 'slip') {
      const k = Math.sin(Math.PI * clamp01(f.stateT / 0.32));
      slip = -f.slipDir * 0.45 * k; dip = 0.18 * k;
    } else if (f.state === 'hitstun' && f.lastHit) {
      const k = clamp01(1 - f.stateT / Math.max(0.01, f.stunTime));
      const type = f.lastHit.type;
      const big = f.lastHit.power;
      headX = (type === 'parried' ? -0.2 : -(type === 'upper' || big ? 0.85 : 0.45)) * k;
      lean = (big ? -0.42 : -0.25) * k;
      if (type === 'hook') headY = 0.6 * k;
      L = POSE.guardL.clone().add(v(-0.1, -0.15, -0.1));
      R = POSE.guardR.clone().add(v(0.1, -0.15, -0.1));
    } else if (f.state === 'victory') {
      L = POSE.winL.clone().add(v(0, Math.sin(t * 6) * 0.05, 0));
      R = POSE.winR.clone().add(v(0, Math.cos(t * 6) * 0.05, 0));
      lean = -0.1;
    }

    // Lower body: standing stance + walk cycle, or the knockdown / get-up keyframes
    // (render/knockdown.js), blended in smoothly so nothing snaps.
    const cfg = this.legConfig();
    const stand = this.standPose(m, f, dt, cfg);
    const downish = f.isDown || f.state === 'getup';
    m.dw = damp(m.dw, downish ? 1 : 0, 12, dt);
    let P = stand;
    if (downish) {
      const effort = match && match.downed === f && f.state === 'down' ? match.getUpProgress || 0 : 0;
      const K = downPose(f, effort, stand, this.time);
      P = mix(stand, K, m.dw);
      // Crossfade over a state change (e.g. K.O. -> get up) so the body never snaps.
      if (m.kState !== f.state) { m.kFrom = m.kLast || P; m.kState = f.state; m.kT = 0; }
      m.kT += dt;
      if (m.kT < 0.3) P = mix(m.kFrom, P, ease(m.kT / 0.3));
      m.kLast = P;
      lean = K.lean; headX = K.head; headY = K.headY;
      twist = 0; slip = 0; dip = 0; snap = false;
      L = v(...K.L); R = v(...K.R);
    }
    const live = 1 - m.dw; // 1 = on their feet
    m.fallen = clamp01(-P.pitch / 1.5);

    // Falling off a platform: drop and tip over backward.
    m.root.rotation.x = f.state === 'fall' ? Math.max(-1.3, f.fallY * 0.5) : 0;
    m.root.rotation.y = f.yaw + spin;
    m.root.position.y = jump + (f.fallY || 0);

    m.lean = damp(m.lean, lean, downish ? 10 : 16, dt);
    m.twist = damp(m.twist, twist, snap ? 30 : 14, dt);
    m.headX = damp(m.headX, headX, downish ? 10 : 20, dt);
    m.headY = damp(m.headY, headY, downish ? 8 : 20, dt);
    m.slip = damp(m.slip, slip, 20, dt);
    m.dip = damp(m.dip, dip, 18, dt);

    m.torso.rotation.set(m.lean, m.twist + cfg.twist * live, m.slip);
    m.head.rotation.set(m.headX, m.headY, 0);

    // Body pivots around the hips: tip it, then put the hips where the pose says.
    m.body.rotation.set(P.pitch, P.roll, 0);
    _hip.set(0, cfg.hipY, 0).applyEuler(m.body.rotation);
    m.body.position.set(-_hip.x, P.hipH - _hip.y + live * (bob - m.dip), P.hipZ - _hip.z);

    m.legParts.forEach((lp, i) => {
      const th = i ? P.tR : P.tL, kn = i ? P.kR : P.kL;
      lp.hip.rotation.x = th;
      if (lp.knee) lp.knee.rotation.x = kn;
      // Keep feet flat on the canvas (or relaxed, toes up, when lying down)
      if (lp.ankle) lp.ankle.rotation.x = Math.max(-0.6, Math.min(0.8, -(P.pitch + th + kn)));
    });

    // Arms
    for (const arm of m.arms) {
      const target = arm.hand === 'L' ? L : R;
      if (snap && arm.hand === snapHand) arm.cur.copy(target);
      else arm.cur.lerp(target, 1 - Math.exp(-(downish ? 12 : 22) * dt));
      this.placeArm(arm, this.shoulder(arm.hand), arm.cur);
    }

    // Hit flash
    for (const mat of m.hitMats) mat.emissive.setRGB(f.hitFlash * 0.9, f.hitFlash * 0.25, f.hitFlash * 0.1);
  }

  headWorld(i) {
    const p = new THREE.Vector3();
    this.models[i].head.getWorldPosition(p);
    return p;
  }

  // Visual reaction to gameplay events
  effect(e) {
    if (!this.fighters) return;
    if (e.type === 'weaponBreak' || e.type === 'weaponDrop') {
      const at = this.headWorld(this.fighters.indexOf(e.fighter)).add(v(0, -0.2, 0));
      this.burst(at, e.type === 'weaponBreak' ? 30 : 10, 4);
      if (e.type === 'weaponBreak') this.shake = Math.max(this.shake, 0.15);
      return;
    }
    if (e.type === 'powerStart') {
      const i = this.fighters.indexOf(e.attacker);
      const chest = this.headWorld(i).add(v(0, -0.45, 0));
      this.sparks(chest, e.move.color, 36, 3.5, { grav: -2, up: 0.3 });
      this.shockwave(chest, e.move.color, { dur: 0.5, grow: 6 });
      this.shake = Math.max(this.shake, 0.06);
      this.excitement = Math.min(1, this.excitement + 0.3);
      return;
    }
    if (e.type === 'hit' && e.power) {
      const i = this.fighters.indexOf(e.defender);
      const at = this.headWorld(i);
      const last = e.hitIndex >= e.hits - 1;
      const speed = e.power.element === 'lightning' ? 9 : e.power.element === 'ice' ? 3.5 : 6;
      this.sparks(at, e.power.color, last ? 50 : 14, speed, { grav: e.power.element === 'wind' ? -3 : 5 });
      this.shockwave(at, e.power.color, { dur: last ? 0.5 : 0.25, grow: last ? 10 : 4 });
      this.shake = Math.max(this.shake, last ? 0.4 : 0.12);
      this.excitement = Math.min(1, this.excitement + (last ? 0.6 : 0.15));
    }
    if (e.type === 'block' && e.power) {
      const i = this.fighters.indexOf(e.defender);
      this.shockwave(this.headWorld(i).add(v(0, -0.15, 0)), e.power.color, { dur: 0.3, grow: 5 });
    }
    if (e.type === 'hit') {
      const i = this.fighters.indexOf(e.defender);
      const big = e.type === 'hit' && (e.counter || e.damage > 9);
      this.burst(this.headWorld(i).add(v(0, 0.1, 0)), big ? 26 : 12, big ? 5 : 3);
      this.shake = Math.max(this.shake, big ? 0.22 : 0.08);
      this.excitement = Math.min(1, this.excitement + (big ? 0.35 : 0.1));
    } else if (e.type === 'block') {
      const i = this.fighters.indexOf(e.defender);
      this.burst(this.headWorld(i).add(v(0, -0.15, 0)), 5, 2);
      this.shake = Math.max(this.shake, 0.03);
    } else if (e.type === 'parry') {
      const i = this.fighters.indexOf(e.defender);
      const at = this.headWorld(i).add(v(0, -0.1, 0));
      this.sparks(at, 0xffffff, 22, 4.5, { life: 0.3, grav: 2 });
      this.shockwave(at, 0xfff2a0, { dur: 0.25, grow: 4 });
      this.shake = Math.max(this.shake, 0.12);
      this.excitement = Math.min(1, this.excitement + 0.3);
    } else if (e.type === 'ringOut') {
      this.shake = Math.max(this.shake, 0.25);
      this.excitement = 1;
    } else if (e.type === 'ko') {
      this.shake = 0.4;
      this.excitement = 1;
    }
  }

  // ---------------------------------------------------------------- camera
  updateCamera(dt, mode, match) {
    let pos, look;
    const [a, b] = this.fighters || [];
    if (!a || mode === 'orbit') {
      const ang = this.time * 0.12;
      pos = v(Math.sin(ang) * 8.5, 3.4, Math.cos(ang) * 8.5);
      look = v(0, 1.1, 0);
    } else {
      const ax = a.pos.x, az = a.pos.z, bx = b.pos.x, bz = b.pos.z;
      const dx = bx - ax, dz = bz - az, d = Math.hypot(dx, dz) || 1;
      const fx = dx / d, fz = dz / d, rx = -fz, rz = fx;
      const phase = match && match.phase;
      if (phase === 'ko' && match.downed) {
        const p = match.downed.pos;
        pos = v(p.x + rx * 3 - fx * 1.5, 1.6, p.z + rz * 3 - fz * 1.5);
        look = v(p.x, 0.4, p.z);
      } else if (phase === 'over' || phase === 'roundEnd') {
        const mx = (ax + bx) / 2, mz = (az + bz) / 2;
        const ang = this.time * 0.25;
        pos = v(mx + Math.sin(ang) * 5, 2.6, mz + Math.cos(ang) * 5);
        look = v(mx, 1.2, mz);
      } else if (mode === 'side') {
        // Frame everyone still on the mat (2-on-1 has a third fighter).
        const on = this.fighters.filter((f) => !f.isOut);
        const list = on.length ? on : [a, b];
        const mx = list.reduce((s, f) => s + f.pos.x, 0) / list.length;
        const mz = list.reduce((s, f) => s + f.pos.z, 0) / list.length;
        const spread = Math.max(d, ...list.map((f) => 2 * Math.hypot(f.pos.x - mx, f.pos.z - mz)));
        const dist = 4.5 + spread * 0.6;
        pos = v(mx - rx * dist, 2.3, mz - rz * dist);
        look = v(mx, 1.25, mz);
      } else {
        // Over-the-shoulder behind fighter A (the player)
        pos = v(ax - fx * 3.0 + rx * 1.15, 2.45, az - fz * 3.0 + rz * 1.15);
        look = v(ax + dx * 0.65, 1.3, az + dz * 0.65);
      }
    }
    this.camPos.lerp(pos, 1 - Math.exp(-4 * dt));
    this.camLook.lerp(look, 1 - Math.exp(-6 * dt));
    this.camera.position.copy(this.camPos);
    if (this.shake > 0.001) {
      this.camera.position.add(v((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake));
      this.shake *= Math.exp(-10 * dt);
    }
    this.camera.lookAt(this.camLook);
  }

  render(dt, { mode = 'fight', match = null } = {}) {
    this.time += dt;
    if (this.fighters) this.fighters.forEach((f, i) => this.poseFighter(this.models[i], f, dt, match));
    this.updateParticles(dt);
    this.updateCrowd(dt);
    this.updateCamera(dt, mode, match);
    this.updatePowerFx(dt);
    this.updateWeapons(match);
    this.draw();
  }

  // ---------------------------------------------------------------- weapons
  // One model per weapon type, grip at the origin, pointing up +Y. Floor pickups
  // and held weapons are clones (they share geometry and materials).
  weaponModel(type) {
    this.weaponProtos = this.weaponProtos || {};
    if (this.weaponProtos[type]) return this.weaponProtos[type];
    const g = new THREE.Group();
    const std = (color, extra) => new THREE.MeshStandardMaterial({ color, roughness: 0.5, ...extra });
    const add = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; g.add(m); return m; };
    if (type === 'bat') {
      const wood = std(0xc89a5a, { roughness: 0.6 });
      add(new THREE.CylinderGeometry(0.024, 0.022, 0.3, 10), std(0x222222), 0, 0.12, 0); // taped grip
      add(new THREE.CylinderGeometry(0.055, 0.03, 0.5, 12), wood, 0, 0.52, 0);
      add(new THREE.SphereGeometry(0.055, 12, 8), wood, 0, 0.77, 0);
    } else if (type === 'chair') {
      // Folding chair swung by its back leg
      const metal = std(0x8a9098, { metalness: 0.7, roughness: 0.35 });
      for (const [x, z] of [[-0.16, -0.16], [0.16, -0.16], [-0.16, 0.16], [0.16, 0.16]]) add(new THREE.BoxGeometry(0.03, 0.45, 0.03), metal, x + 0.16, 0.22, z + 0.16);
      add(new THREE.BoxGeometry(0.38, 0.04, 0.38), std(0x303438), 0.16, 0.46, 0.16);
      add(new THREE.BoxGeometry(0.38, 0.3, 0.03), std(0x303438), 0.16, 0.66, 0.01);
    } else if (type === 'hammer') {
      add(new THREE.CylinderGeometry(0.03, 0.03, 0.6, 10), std(0xf0c020), 0, 0.3, 0);
      const head = add(new THREE.CylinderGeometry(0.13, 0.13, 0.36, 16), std(0xe03a5a, { roughness: 0.8 }), 0, 0.7, 0);
      head.rotation.z = Math.PI / 2;
    } else {
      // Rubber fish, held by the tail
      const rubber = std(0xff8a20, { roughness: 0.3 });
      add(new THREE.ConeGeometry(0.08, 0.12, 4), rubber, 0, 0.04, 0).rotation.x = Math.PI;
      add(new THREE.SphereGeometry(0.1, 14, 10), rubber, 0, 0.32, 0).scale.set(0.7, 2.3, 1);
      for (const s of [-1, 1]) add(new THREE.SphereGeometry(0.018, 8, 6), std(0x111111), s * 0.06, 0.5, 0.04);
    }
    this.weaponProtos[type] = g;
    return g;
  }

  updateWeapons(match) {
    const ws = match && match.weapons;
    const st = this.weaponState || (this.weaponState = { floor: new Map(), held: [null, null] });
    // Pickups on the floor: spin and bob above a glowing marker.
    const live = new Set();
    for (const it of ws ? ws.items : []) {
      live.add(it.id);
      let g = st.floor.get(it.id);
      if (!g) {
        g = new THREE.Group();
        // Models have their grip at the origin; center this one over its marker.
        const model = this.weaponModel(it.type).clone();
        const box = new THREE.Box3().setFromObject(model), c = box.getCenter(new THREE.Vector3());
        model.position.set(-c.x, -box.min.y, -c.z);
        const pivot = new THREE.Group();
        pivot.add(model);
        g.add(pivot);
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.42, 32).rotateX(-Math.PI / 2),
          new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.8, depthWrite: false }));
        g.add(ring);
        g.userData.ring = ring;
        this.scene.add(g);
        st.floor.set(it.id, g);
      }
      const landed = it.fall <= 0;
      const item = g.children[0];
      g.position.set(it.x, 0, it.z);
      item.position.y = it.y + (landed ? 0.25 + Math.sin(this.time * 3 + it.id) * 0.06 : 0.25);
      item.rotation.y = this.time * 1.8 + it.id;
      item.rotation.z = landed ? 0.35 : this.time * 9; // tumbles while falling
      const ring = g.userData.ring;
      ring.position.y = 0.02;
      ring.visible = landed;
      // Blink when it is about to disappear
      ring.material.opacity = it.ttl < 3 ? (Math.sin(this.time * 18) > 0 ? 0.9 : 0.15) : 0.55 + 0.3 * Math.sin(this.time * 4);
    }
    for (const [id, g] of st.floor) {
      if (live.has(id)) continue;
      this.scene.remove(g);
      g.userData.ring.geometry.dispose();
      g.userData.ring.material.dispose();
      st.floor.delete(id);
    }

    // Held weapons ride in the striking hand (right hand when idle).
    (this.fighters || []).forEach((f, i) => {
      const want = ws && f.weapon ? f.weapon.type : null;
      let h = st.held[i];
      if (h && (h.type !== want || h.model !== this.models[i])) { h.mesh.removeFromParent(); st.held[i] = h = null; }
      if (!want) return;
      if (!h) {
        const mesh = this.weaponModel(want).clone();
        mesh.rotation.x = 0.7; // up and forward, ready to swing
        st.held[i] = h = { type: want, model: this.models[i], mesh };
      }
      const hand = f.state === 'attack' && f.move && !f.move.isPower && f.move.hand === 'L' ? 'L' : 'R';
      const arm = this.models[i].arms.find((a) => a.hand === hand);
      if (arm && h.mesh.parent !== arm.glove) arm.glove.add(h.mesh);
    });
  }

  // Subclasses can override to draw through a post-processing pipeline.
  draw() { this.renderer.render(this.scene, this.camera); }
}

// Pose for a fighter in the middle of a power move (f.move.isPower).
// Returns glove targets L/R, torso twist/lean/dip, a whole-body spin (added to
// yaw), a jump height (added to root y), and which hand to snap exactly.
export function powerPose(f) {
  const mv = f.move, at = f.stateT;
  const P = POWER_POSE[mv.style] || POWER_POSE.haymaker;
  const kw = clamp01(at / mv.windup);
  const ka = clamp01((at - mv.windup) / mv.active);
  const kr = clamp01((at - mv.windup - mv.active) / mv.recovery);
  const phase = at < mv.windup ? 'wind' : at < mv.windup + mv.active ? 'active' : 'recover';
  let L = POSE.guardL, R = POSE.guardR, hand = P.hand;
  let pos, twist, lean, dip = 0, spin = 0, jump = 0;

  if (P.rush && phase === 'active') {
    // Alternating flurry: one punch per hit, out and back.
    const n = mv.hits || 6;
    const i = Math.min(n - 1, Math.floor(ka * n)), frac = ka * n - i;
    hand = i % 2 ? 'R' : 'L';
    const guard = hand === 'L' ? POSE.guardL : POSE.guardR;
    const ext = v(hand === 'L' ? -0.08 : 0.06, 0.62 + 0.06 * (i % 3), 1.05);
    pos = guard.clone().lerp(ext, Math.sin(Math.PI * frac));
    twist = (hand === 'L' ? 0.35 : -0.35) * Math.sin(Math.PI * frac);
    lean = 0.06 + P.leanA;
    dip = 0.08;
  } else {
    const guard = hand === 'L' ? POSE.guardL : POSE.guardR;
    if (phase === 'wind') {
      const k = ease(kw);
      pos = guard.clone().lerp(P.wind, k);
      twist = P.twistW * k;
      lean = 0.06 + P.leanW * k;
      dip = (P.dipW || 0) * k;
      if (P.rush) { L = POSE.blockL; R = POSE.blockR; pos = hand === 'L' ? L : R; }
      if (P.spin) {
        spin = Math.PI * 2 * k;
        // Arms flung wide while spinning
        const s = Math.sin(Math.PI * kw);
        L = POSE.guardL.clone().lerp(v(-0.6, 0.7, 0.05), s);
        R = POSE.guardR.clone().lerp(v(0.6, 0.7, 0.05), s);
      }
    } else if (phase === 'active') {
      pos = P.wind.clone().lerp(P.ext, ease(Math.min(1, ka * 1.6)));
      twist = P.twistA;
      lean = 0.06 + P.leanA;
      dip = (P.dipW || 0) * (1 - ease(Math.min(1, ka * 2)));
    } else {
      const k = 1 - ease(kr);
      pos = guard.clone().lerp(P.ext, k);
      twist = P.twistA * k;
      lean = 0.06 + P.leanA * k;
    }
    if (P.other) {
      const o = phase === 'recover' ? 1 - ease(kr) : phase === 'active' ? 1 : ease(kw);
      const og = hand === 'L' ? POSE.guardR : POSE.guardL;
      if (hand === 'L') R = og.clone().lerp(P.other, o); else L = og.clone().lerp(P.other, o);
    }
    if (P.jump && phase !== 'wind') {
      const jt = clamp01((at - mv.windup) / (mv.active + mv.recovery * 0.7));
      jump = Math.sin(Math.PI * jt) * P.jump;
    }
  }
  if (hand === 'L') L = pos; else R = pos;
  return { L, R, twist, lean, dip, spin, jump, snapHand: hand };
}

const _hip = new THREE.Vector3();
const _dir = new THREE.Vector3();
export function placeSeg(mesh, a, b) {
  _dir.subVectors(b, a);
  const len = Math.max(0.01, _dir.length());
  mesh.position.copy(a).addScaledVector(_dir, 0.5);
  mesh.quaternion.setFromUnitVectors(Z_AXIS, _dir.normalize());
  mesh.scale.set(1, 1, len);
}
