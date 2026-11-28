// Draws Block Street (game/hub.js): street, buildings, park, Golden Blocks, and the
// people in it. Fighters are built and animated by the active graphics tier's own
// buildFighter()/poseFighter(), so they look the same as in the arena. Renders
// straight through the tier's WebGLRenderer into its own scene and camera.
import * as THREE from '../../vendor/three.module.js';
import { BUILDINGS, TREES, BLOCKS, HUB_HALF } from '../game/hub.js';

const v = (x, y, z) => new THREE.Vector3(x, y, z);
const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));

export class HubScene {
  constructor(tier, hub) {
    this.tier = tier;              // the arena renderer (Blocky / Smooth / HD)
    this.gl = tier.renderer;       // its THREE.WebGLRenderer
    this.hub = hub;
    this.time = 0;
    this.disposables = [];

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x8fb8e8);
    this.scene.fog = new THREE.Fog(0x8fb8e8, 26, 60);
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 120);
    this.camPos = v(0, 9, 22);
    this.camLook = v(0, 1, 12);

    this.buildLights();
    this.buildGround();
    for (const b of BUILDINGS) this.buildBox(b);
    for (const t of TREES) this.buildTree(t);
    this.buildLamps();
    this.buildBlocks();
    this.buildSparkles();

    // People: the player, the roster fighters, and the coach
    this.people = [hub.player, ...hub.people.map((n) => n.fighter)];
    this.models = this.people.map((f) => {
      const m = tier.buildFighter(f);
      this.scene.add(m.root);
      if (m.blob) this.scene.add(m.blob);
      return m;
    });
    // Markers over the fighters you can challenge: red = not beaten yet, gold = beaten
    this.markers = hub.npcs.map(() => {
      const mesh = this.track(new THREE.Mesh(new THREE.OctahedronGeometry(0.16), new THREE.MeshStandardMaterial({ color: 0xff3b3b, emissive: 0x551010 })));
      this.scene.add(mesh);
      return mesh;
    });
  }

  track(mesh) { this.disposables.push(mesh); return mesh; }

  dispose() {
    for (const m of this.models) m.dispose();
    this.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const mat of mats) { if (mat.map) mat.map.dispose(); mat.dispose(); }
    });
  }

  // ---------------------------------------------------------------- scene
  buildLights() {
    this.scene.add(new THREE.HemisphereLight(0xcfe4ff, 0x4a4030, 1.2));
    const sun = new THREE.DirectionalLight(0xfff2d8, 2.2);
    sun.position.set(-10, 20, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const c = sun.shadow.camera;
    c.left = -22; c.right = 22; c.top = 22; c.bottom = -22; c.near = 1; c.far = 60;
    sun.shadow.bias = -0.0008;
    this.scene.add(sun);
  }

  buildGround() {
    const add = (w, d, color, x, z, y = 0, rough = 0.95) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.1, d), new THREE.MeshStandardMaterial({ color, roughness: rough }));
      m.position.set(x, y - 0.05, z);
      m.receiveShadow = true;
      this.scene.add(m);
      return m;
    };
    const size = HUB_HALF * 2;
    add(80, 80, 0x3a5a2a, 0, 0, -0.02);              // grass beyond the edge
    add(size, size, 0x9a9690, 0, 0);                 // sidewalk / plaza
    add(6, size, 0x34363c, 0, 0, 0.01, 0.8);         // the street
    add(size, 8, 0x4e7a34, 0, -12, 0.015);           // park lawn
    // Lane markings
    for (let z = -6; z <= 15; z += 3) add(0.18, 1.4, 0xf2d24a, 0, z, 0.03);
    // Low wall around the neighborhood so the edge reads clearly
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x6a6258, roughness: 0.9 });
    for (const [w, d, x, z] of [[size + 0.6, 0.3, 0, -HUB_HALF - 0.15], [size + 0.6, 0.3, 0, HUB_HALF + 0.15], [0.3, size, -HUB_HALF - 0.15, 0], [0.3, size, HUB_HALF + 0.15, 0]]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.6, d), wallMat);
      m.position.set(x, 0.3, z);
      m.castShadow = m.receiveShadow = true;
      this.scene.add(m);
    }
  }

  windowTexture(color, label) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#' + new THREE.Color(color).getHexString();
    g.fillRect(0, 0, 256, 256);
    g.fillStyle = 'rgba(0,0,0,0.12)';
    for (let y = 0; y < 256; y += 16) g.fillRect(0, y, 256, 2); // brick-ish courses
    for (let y = 36; y < 236; y += 56) {
      for (let x = 22; x < 236; x += 58) {
        g.fillStyle = Math.random() < 0.3 ? '#ffe9a8' : '#2a3a52';
        g.fillRect(x, y, 34, 34);
        g.fillStyle = 'rgba(255,255,255,0.25)';
        g.fillRect(x, y, 34, 4);
      }
    }
    if (label) {
      g.fillStyle = '#111a';
      g.fillRect(0, 0, 256, 30);
      g.fillStyle = '#ffd23f';
      g.font = 'bold 22px sans-serif';
      g.textAlign = 'center';
      g.fillText(label, 128, 23);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  buildBox(b) {
    const y0 = b.y || 0;
    if (b.kind === 'building' || b.kind === 'gym') {
      const side = new THREE.MeshStandardMaterial({ map: this.windowTexture(b.color, b.name), roughness: 0.9 });
      const roof = new THREE.MeshStandardMaterial({ color: 0x2a2a2e, roughness: 1 });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), [side, side, roof, roof, side, side]);
      mesh.position.set(b.x, y0 + b.h / 2, b.z);
      mesh.castShadow = mesh.receiveShadow = true;
      this.scene.add(mesh);
      if (b.kind === 'gym') {
        // Door and awning facing the street (west side)
        const door = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2, 1.4), new THREE.MeshStandardMaterial({ color: 0x1a1a1a }));
        door.position.set(b.x - b.w / 2 - 0.05, 1, 4);
        this.scene.add(door);
        const awning = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.12, 2.4), new THREE.MeshStandardMaterial({ color: 0xc81e1e }));
        awning.position.set(b.x - b.w / 2 - 0.5, 2.4, 4);
        awning.castShadow = true;
        this.scene.add(awning);
      }
      return;
    }
    if (b.kind === 'fountain') {
      const stone = new THREE.MeshStandardMaterial({ color: b.color, roughness: 0.7 });
      const base = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.7, 0.6, 24), stone);
      base.position.set(b.x, 0.3, b.z);
      const water = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 0.05, 24), new THREE.MeshStandardMaterial({ color: 0x4aa8e8, roughness: 0.1, metalness: 0.2 }));
      water.position.set(b.x, 0.58, b.z);
      const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.25, 1.4, 12), stone);
      spout.position.set(b.x, 1.0, b.z);
      for (const m of [base, water, spout]) { m.castShadow = m.receiveShadow = true; this.scene.add(m); }
      return;
    }
    if (b.kind === 'busstop') {
      const glass = new THREE.MeshStandardMaterial({ color: 0x9ad0ff, transparent: true, opacity: 0.35, roughness: 0.1 });
      const frame = new THREE.MeshStandardMaterial({ color: b.color, roughness: 0.5 });
      const back = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, 0.06), glass);
      back.position.set(b.x, b.h / 2, b.z + b.d / 2);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.2, 0.1, b.d + 0.3), frame);
      roof.position.set(b.x, b.h, b.z);
      const bench = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.8, 0.1, 0.4), frame);
      bench.position.set(b.x, 0.5, b.z + 0.1);
      for (const m of [back, roof, bench]) { m.castShadow = true; this.scene.add(m); }
      return;
    }
    // Crates and dumpsters
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), new THREE.MeshStandardMaterial({ color: b.color, roughness: 0.85 }));
    mesh.position.set(b.x, y0 + b.h / 2, b.z);
    mesh.castShadow = mesh.receiveShadow = true;
    this.scene.add(mesh);
  }

  buildTree(t) {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.28, 1.6, 8), new THREE.MeshStandardMaterial({ color: 0x5a3a22, roughness: 1 }));
    trunk.position.set(t.x, 0.8, t.z);
    const leaves = new THREE.Mesh(new THREE.IcosahedronGeometry(1.3, 0), new THREE.MeshStandardMaterial({ color: 0x3f8a3a, roughness: 0.9, flatShading: true }));
    leaves.position.set(t.x, 2.6, t.z);
    for (const m of [trunk, leaves]) { m.castShadow = m.receiveShadow = true; this.scene.add(m); }
  }

  buildLamps() {
    const pole = new THREE.MeshStandardMaterial({ color: 0x2a2a2e, metalness: 0.6, roughness: 0.4 });
    const bulb = new THREE.MeshBasicMaterial({ color: 0xfff2c8 });
    for (const z of [-6, 2, 10]) {
      for (const x of [-3.4, 3.4]) {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 3.2, 8), pole);
        p.position.set(x, 1.6, z);
        p.castShadow = true;
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), bulb);
        b.position.set(x, 3.25, z);
        this.scene.add(p, b);
      }
    }
  }

  buildBlocks() {
    const geo = new THREE.BoxGeometry(0.42, 0.42, 0.42);
    this.blockMeshes = BLOCKS.map((b) => {
      const mat = new THREE.MeshStandardMaterial({ color: 0xffc81e, emissive: 0x7a5200, metalness: 0.8, roughness: 0.25 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(b.x, (b.y || 0) + 0.7, b.z);
      mesh.castShadow = true;
      // A soft halo on the ground so they're findable
      const halo = new THREE.Mesh(new THREE.CircleGeometry(0.5, 20).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.35, depthWrite: false }));
      halo.position.set(b.x, (b.y || 0) + 0.02, b.z);
      this.scene.add(mesh, halo);
      return { id: b.id, mesh, halo, baseY: mesh.position.y };
    });
  }

  buildSparkles() {
    this.sparks = [];
    const geo = new THREE.OctahedronGeometry(0.06);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffe066 });
    for (let i = 0; i < 40; i++) {
      const m = new THREE.Mesh(geo, mat);
      m.visible = false;
      this.scene.add(m);
      this.sparks.push({ mesh: m, vel: v(0, 0, 0), life: 0 });
    }
    this.sparkI = 0;
  }

  // Burst of gold where a block was picked up.
  collectFx(block) {
    for (let i = 0; i < 30; i++) {
      const p = this.sparks[this.sparkI++ % this.sparks.length];
      p.mesh.position.set(block.x, (block.y || 0) + 0.7, block.z);
      p.vel.set((Math.random() - 0.5) * 4, 2 + Math.random() * 3, (Math.random() - 0.5) * 4);
      p.life = 0.6 + Math.random() * 0.4;
      p.mesh.visible = true;
    }
  }

  // ---------------------------------------------------------------- frame
  render(dt) {
    this.time += dt;
    const hub = this.hub;

    this.people.forEach((f, i) => this.tier.poseFighter(this.models[i], f, dt, null));

    for (const b of this.blockMeshes) {
      const gone = hub.isFound(b.id);
      b.mesh.visible = b.halo.visible = !gone;
      if (gone) continue;
      b.mesh.rotation.set(0.5, this.time * 1.8, 0.3);
      b.mesh.position.y = b.baseY + Math.sin(this.time * 2.5 + b.mesh.position.x) * 0.1;
      b.halo.material.opacity = 0.25 + 0.15 * Math.sin(this.time * 3);
    }
    hub.npcs.forEach((n, i) => {
      const mk = this.markers[i], f = n.fighter;
      const beat = hub.beaten.includes(n.index);
      mk.material.color.setHex(beat ? 0xffd23f : 0xff3b3b);
      mk.material.emissive.setHex(beat ? 0x5a4400 : 0x551010);
      mk.position.set(f.pos.x, 2.55 + Math.sin(this.time * 3 + i) * 0.08, f.pos.z);
      mk.rotation.y = this.time * 2;
    });
    for (const p of this.sparks) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.vel.y -= 9 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      if (p.life <= 0) p.mesh.visible = false;
    }

    // Camera: follows from behind (south) and above, looking a little ahead.
    const pl = hub.player.pos;
    const w = window.innerWidth, h = window.innerHeight;
    if (this.camera.aspect !== w / h) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
    this.camPos.set(damp(this.camPos.x, pl.x, 4, dt), damp(this.camPos.y, 8.5, 4, dt), damp(this.camPos.z, pl.z + 10, 4, dt));
    this.camLook.set(damp(this.camLook.x, pl.x, 6, dt), 1.1, damp(this.camLook.z, pl.z - 1.5, 6, dt));
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);

    this.gl.render(this.scene, this.camera);
  }
}
