// "Blocky" graphics tier: everything is built from boxes in code, no model files.
//
// To move up to high-detail graphics later, write a new renderer (e.g.
// render/hd.js using GLTF models + skeletal animation) that exposes the same
// methods: setFighters(), effect(), excite(), resize(), render(). Gameplay code
// never touches Three.js, so nothing else needs to change.
import * as THREE from '../../vendor/three.module.js';

export const v = (x, y, z) => new THREE.Vector3(x, y, z);
const Z_AXIS = v(0, 0, 1);
export const WAIST_Y = 1.05;

export const POSE = {
  guardL: v(-0.2, 0.52, 0.34), guardR: v(0.2, 0.46, 0.3),
  blockL: v(-0.11, 0.72, 0.3), blockR: v(0.11, 0.72, 0.3),
  winL: v(-0.32, 1.25, 0.1), winR: v(0.32, 1.25, 0.1),
  shoulderL: v(-0.34, 0.52, 0), shoulderR: v(0.34, 0.52, 0),
};

const MOVE_POSE = {
  jab:   { hand: 'L', wind: v(-0.22, 0.5, 0.22), ext: v(-0.05, 0.68, 1.05), twist: 0.25, lean: 0.08 },
  cross: { hand: 'R', wind: v(0.24, 0.45, 0.14), ext: v(0.02, 0.68, 1.12), twist: -0.45, lean: 0.15 },
  hook:  { hand: 'L', wind: v(-0.62, 0.6, 0.2), ext: v(0.2, 0.7, 0.75), twist: 0.6, lean: 0.1, mid: v(-0.5, 0.66, 0.8) },
  upper: { hand: 'R', wind: v(0.26, 0.05, 0.3), ext: v(0.04, 0.82, 0.6), twist: -0.3, lean: -0.04, dip: 0.12 },
};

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

    this.buildLights();
    this.buildArena();
    this.buildCrowd();
    this.buildParticles();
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
    floor.receiveShadow = true;
    s.add(floor);

    // Ring platform + apron
    const apron = new THREE.Mesh(new THREE.BoxGeometry(9.4, 0.8, 9.4), std(0x1b2a6b));
    apron.position.y = -0.43; // top just under the mat, so they don't z-fight
    apron.receiveShadow = true;
    s.add(apron);

    const mat = new THREE.Mesh(new THREE.BoxGeometry(9, 0.04, 9), new THREE.MeshStandardMaterial({ map: this.matTexture(), roughness: 0.9 }));
    mat.position.y = -0.02;
    mat.receiveShadow = true;
    s.add(mat);

    // Corner posts: red, blue, and two white neutral corners
    const postColors = [0xd02020, 0xffffff, 0x2040d0, 0xffffff];
    const corners = [[-4.2, -4.2], [4.2, -4.2], [4.2, 4.2], [-4.2, 4.2]];
    corners.forEach(([x, z], i) => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.7, 0.22), std(0x999999, { metalness: 0.6, roughness: 0.4 }));
      post.position.set(x, 0.85, z);
      post.castShadow = true;
      s.add(post);
      const pad = new THREE.Mesh(new THREE.BoxGeometry(0.34, 1.1, 0.34), std(postColors[i]));
      pad.position.set(x, 0.95, z);
      s.add(pad);
    });

    // Ropes
    const ropeMat = std(0xeeeeee, { roughness: 0.5 });
    const ropeColors = [0xdd2222, 0xeeeeee, 0x2244dd];
    [0.55, 0.95, 1.35].forEach((y, ri) => {
      for (let i = 0; i < 4; i++) {
        const [x1, z1] = corners[i], [x2, z2] = corners[(i + 1) % 4];
        const len = Math.hypot(x2 - x1, z2 - z1);
        const rope = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, len), ri === 1 ? ropeMat : std(ropeColors[ri]));
        rope.position.set((x1 + x2) / 2, y, (z1 + z2) / 2);
        rope.rotation.y = Math.atan2(x2 - x1, z2 - z1);
        rope.castShadow = true;
        s.add(rope);
      }
    });

    // Steps & ringside tables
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
    g.fillText('BRAWL', 256, 290);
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

  // ---------------------------------------------------------------- fighters
  setFighters(a, b) {
    for (const m of this.models) { this.scene.remove(m.root); m.dispose(); }
    this.fighters = [a, b];
    this.models = [this.buildFighter(a), this.buildFighter(b)];
    for (const m of this.models) this.scene.add(m.root);
  }

  buildFighter(f) {
    const c = f.colors;
    const mats = [];
    const mat = (color, extra) => { const m = new THREE.MeshStandardMaterial({ color, roughness: 0.65, flatShading: true, ...extra }); mats.push(m); return m; };
    const skin = mat(c.skin), trunks = mat(c.trunks), glove = mat(c.gloves, { roughness: 0.35 });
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

    // Legs
    const legs = [-1, 1].map((side) => {
      const hip = new THREE.Group();
      hip.position.set(side * 0.16, 0.92, 0);
      body.add(hip);
      box(0.22, 0.5, 0.24, skin, hip, 0, -0.3, 0);
      box(0.22, 0.38, 0.24, skin, hip, 0, -0.68, 0);
      box(0.25, 0.12, 0.34, shoe, hip, 0, -0.86, 0.04);
      box(0.24, 0.14, 0.26, white, hip, 0, -0.76, 0); // socks
      return hip;
    });

    // Trunks
    box(0.52, 0.34, 0.32, trunks, body, 0, 0.92, 0);
    box(0.54, 0.07, 0.34, white, body, 0, 1.08, 0);

    // Torso
    const torso = new THREE.Group();
    torso.position.y = WAIST_Y;
    body.add(torso);
    box(0.5, 0.32, 0.28, skin, torso, 0, 0.16, 0);
    box(0.62, 0.3, 0.32, skin, torso, 0, 0.44, 0);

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

    // Arms (upper + fore segments stretched between points) and gloves
    const seg = () => { const m = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 1), skin); m.castShadow = true; torso.add(m); return m; };
    const arms = ['L', 'R'].map((hand) => {
      const g = box(0.24, 0.24, 0.28, glove, torso);
      box(0.18, 0.06, 0.2, white, g, 0, 0, -0.17); // cuff
      return { hand, upper: seg(), fore: seg(), glove: g, cur: (hand === 'L' ? POSE.guardL : POSE.guardR).clone() };
    });

    const model = {
      root, body, torso, head, legs, arms, mats, hitMats: [skin, trunks],
      walk: 0, fallen: 0, lean: 0, twist: 0, headX: 0, headY: 0, slip: 0, dip: 0,
      dispose() { root.traverse((o) => o.geometry && o.geometry.dispose()); mats.forEach((m) => m.dispose()); },
    };
    return model;
  }

  poseFighter(m, f, dt) {
    const t = f.time;
    m.root.position.set(f.pos.x, 0, f.pos.z);
    m.root.rotation.y = f.yaw;

    // Defaults
    let L = POSE.guardL, R = POSE.guardR;
    let lean = 0.06, twist = 0, headX = 0, headY = 0, slip = 0, dip = 0;
    let snap = false;
    const bob = Math.sin(t * 7) * 0.025;

    if (f.state === 'attack' && f.move) {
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
    } else if (f.blocking) {
      L = POSE.blockL; R = POSE.blockR; lean = 0.18; dip = 0.04;
    } else if (f.state === 'slip') {
      const k = Math.sin(Math.PI * clamp01(f.stateT / 0.32));
      slip = -f.slipDir * 0.45 * k; dip = 0.18 * k;
    } else if (f.state === 'hitstun' && f.lastHit) {
      const k = clamp01(1 - f.stateT / Math.max(0.01, f.stunTime));
      const type = f.lastHit.type;
      headX = -(type === 'upper' ? 0.8 : 0.45) * k;
      lean = -0.25 * k;
      if (type === 'hook') headY = 0.6 * k;
      L = POSE.guardL.clone().add(v(-0.1, -0.15, -0.1));
      R = POSE.guardR.clone().add(v(0.1, -0.15, -0.1));
    } else if (f.state === 'victory') {
      L = POSE.winL.clone().add(v(0, Math.sin(t * 6) * 0.05, 0));
      R = POSE.winR.clone().add(v(0, Math.cos(t * 6) * 0.05, 0));
      lean = -0.1;
    } else if (f.isDown || f.state === 'getup') {
      L = POSE.guardL.clone().add(v(-0.3, -0.3, -0.2));
      R = POSE.guardR.clone().add(v(0.3, -0.3, -0.2));
    }

    // Fall / get-up
    let fallTarget = f.isDown ? 1 : 0;
    if (f.state === 'getup') fallTarget = 1 - clamp01(f.stateT / 0.8);
    m.fallen = damp(m.fallen, fallTarget, f.isDown ? 6 : 10, dt);
    m.root.rotation.x = -m.fallen * Math.PI / 2 * 0.98;
    m.root.position.y = m.fallen * 0.16;

    m.lean = damp(m.lean, lean, 16, dt);
    m.twist = damp(m.twist, twist, snap ? 30 : 14, dt);
    m.headX = damp(m.headX, headX, 20, dt);
    m.headY = damp(m.headY, headY, 20, dt);
    m.slip = damp(m.slip, slip, 20, dt);
    m.dip = damp(m.dip, dip, 18, dt);

    m.torso.rotation.set(m.lean, m.twist, m.slip);
    m.head.rotation.set(m.headX, m.headY, 0);
    m.body.position.y = (f.isDown ? 0 : bob) - m.dip;

    // Legs: walk cycle scales with speed
    m.walk += dt * f.speed * 6;
    const sw = Math.min(1, f.speed / 2) * 0.5;
    m.legs[0].rotation.x = Math.sin(m.walk) * sw;
    m.legs[1].rotation.x = -Math.sin(m.walk) * sw;

    // Arms
    for (const arm of m.arms) {
      const target = arm.hand === 'L' ? L : R;
      if (snap && ((arm.hand === 'L') === (MOVE_POSE[f.moveType].hand === 'L'))) arm.cur.copy(target);
      else arm.cur.lerp(target, 1 - Math.exp(-22 * dt));
      const sh = arm.hand === 'L' ? POSE.shoulderL : POSE.shoulderR;
      const g = arm.cur;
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
    } else if (e.type === 'knockdown' || e.type === 'ko') {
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
      if ((phase === 'ko' || phase === 'knockdown') && match.downed !== undefined) {
        const down = phase === 'ko' ? match.result.loser : match.downed;
        const p = down.pos;
        pos = v(p.x + rx * 3 - fx * 1.5, 1.6, p.z + rz * 3 - fz * 1.5);
        look = v(p.x, 0.4, p.z);
      } else if (phase === 'over' || phase === 'roundEnd' || phase === 'rest') {
        const mx = (ax + bx) / 2, mz = (az + bz) / 2;
        const ang = this.time * 0.25;
        pos = v(mx + Math.sin(ang) * 5, 2.6, mz + Math.cos(ang) * 5);
        look = v(mx, 1.2, mz);
      } else if (mode === 'side') {
        const mx = (ax + bx) / 2, mz = (az + bz) / 2;
        const dist = 4.5 + d * 0.6;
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
    if (this.fighters) this.fighters.forEach((f, i) => this.poseFighter(this.models[i], f, dt));
    this.updateParticles(dt);
    this.updateCrowd(dt);
    this.updateCamera(dt, mode, match);
    this.draw();
  }

  // Subclasses can override to draw through a post-processing pipeline.
  draw() { this.renderer.render(this.scene, this.camera); }
}

const _dir = new THREE.Vector3();
function placeSeg(mesh, a, b) {
  _dir.subVectors(b, a);
  const len = Math.max(0.01, _dir.length());
  mesh.position.copy(a).addScaledVector(_dir, 0.5);
  mesh.quaternion.setFromUnitVectors(Z_AXIS, _dir.normalize());
  mesh.scale.set(1, 1, len);
}
