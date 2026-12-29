// Draws Sky Beds (game/beds.js): floating block islands over a sea of clouds,
// the beds, generators and shops, everyone on the four teams, the blocks you
// place, fireballs, and bits flying when things break. One view per player
// (2 players: side by side), third person or first person; on the menu a
// camera circles the islands.
// Layers: player i's own body (1 + i) and their block outline (5 + i) only
// show where they should.
import * as THREE from '../../vendor/three.module.js';
import { TEAMS, SWORDS, CLOUD_Y, forward } from '../game/beds.js';

const SKY = 0x8ccfff;
const rand = (a, b) => a + Math.random() * (b - a);
const SKINS = [0xffdbac, 0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524];

function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// A little pixel-art texture, drawn 16 x 16
function pixels(draw, seed = 1) {
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  draw(c.getContext('2d'), seeded(seed));
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestMipmapLinearFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const speckle = (base, spread) => (g, r) => {
  const c = new THREE.Color(base);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const k = 1 + (r() - 0.5) * spread;
    g.fillStyle = `rgb(${Math.min(255, c.r * 255 * k) | 0},${Math.min(255, c.g * 255 * k) | 0},${Math.min(255, c.b * 255 * k) | 0})`;
    g.fillRect(x, y, 1, 1);
  }
};

export class BedsScene {
  constructor(tier, game) {
    this.tier = tier;
    this.gl = tier.renderer;
    this.g = game;
    this.time = 0;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(SKY);
    this.scene.fog = new THREE.Fog(SKY, 60, 150);
    const humans = game.humans;
    this.views = (humans.length ? humans : [null]).map((p, i) => {
      const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 400);
      for (let j = 0; j < 2; j++) if (j !== i || !p) camera.layers.enable(1 + j);
      camera.layers.enable(5 + i);
      this.scene.add(camera);
      return { p, i, camera, rect: { x: 0, y: 0, w: 1, h: 1 }, look: new THREE.Vector3(), pos: new THREE.Vector3(0, 30, 40), orbit: rand(0, 6) };
    });
    this.camera = this.views[0].camera;
    this.figs = new Map();
    this.parts = [];
    this.partGeo = new THREE.BoxGeometry(1, 1, 1);
    this.partMats = new Map();
    this.buildLight();
    this.buildMaterials();
    this.buildClouds();
    this.blockMeshes = [];
    this.version = -1;
    this.buildBases();
    this.ghosts = this.views.map((v, i) => {
      const m = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.02, 1.02, 1.02)), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 }));
      m.layers.set(5 + i);
      m.visible = false;
      this.scene.add(m);
      return m;
    });
    this.balls = new Map();
    game.on((e) => this.effect(e));
  }

  dispose() {
    this.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) { if (m.map) m.map.dispose(); m.dispose(); }
    });
    this.partGeo.dispose();
    for (const m of this.partMats.values()) m.dispose();
  }

  // ---------------------------------------------------------------- the world
  buildLight() {
    const s = this.scene;
    s.add(new THREE.HemisphereLight(0xe8f4ff, 0x7a8a9a, 1.25));
    const sun = new THREE.DirectionalLight(0xfff2dc, 2.2);
    sun.position.set(30, 60, 20);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const c = sun.shadow.camera;
    c.left = c.bottom = -48; c.right = c.top = 48; c.near = 1; c.far = 160;
    sun.shadow.bias = -0.0008;
    s.add(sun, sun.target);
  }

  buildMaterials() {
    const lam = (map, extra = {}) => new THREE.MeshLambertMaterial({ map, ...extra });
    const grassTop = pixels(speckle(0x6cbf3c, 0.35), 2), dirt = pixels(speckle(0x8a5e3a, 0.4), 3);
    const grassSide = pixels((g, r) => { speckle(0x8a5e3a, 0.4)(g, r); for (let x = 0; x < 16; x++) { const h = 3 + Math.floor(r() * 3); for (let y = 0; y < h; y++) { g.fillStyle = r() < 0.5 ? '#62b236' : '#74c444'; g.fillRect(x, y, 1, 1); } } }, 4);
    const stone = pixels(speckle(0x8a8a90, 0.35), 5), leaves = pixels(speckle(0x3e9a34, 0.6), 6);
    const wood = pixels((g, r) => { speckle(0x7a5232, 0.25)(g, r); g.fillStyle = '#5a3a20'; for (let x = 1; x < 16; x += 4) g.fillRect(x, 0, 1, 16); }, 7);
    const wool = (c) => pixels((g, r) => { speckle(c, 0.18)(g, r); g.fillStyle = 'rgba(0,0,0,0.12)'; for (let k = 0; k < 16; k += 4) { g.fillRect(0, k, 16, 1); g.fillRect(k, 0, 1, 16); } }, 8);
    this.mats = {
      grass: [lam(grassSide), lam(grassSide), lam(grassTop), lam(dirt), lam(grassSide), lam(grassSide)],
      dirt: lam(dirt), stone: lam(stone), wood: lam(wood), leaves: lam(leaves),
    };
    TEAMS.forEach((t, i) => { this.mats['wool' + i] = lam(wool(t.color)); });
    this.cube = new THREE.BoxGeometry(1, 1, 1);
  }

  // All the blocks, one instanced mesh for each kind (rebuilt when any block changes)
  rebuildBlocks() {
    for (const m of this.blockMeshes) { this.scene.remove(m); m.dispose(); }
    this.blockMeshes = [];
    const lists = {};
    for (const b of this.g.blocks.values()) {
      const kind = b.kind === 'wool' ? 'wool' + b.team : b.kind;
      (lists[kind] = lists[kind] || []).push(b);
    }
    const m4 = new THREE.Matrix4();
    for (const [kind, list] of Object.entries(lists)) {
      const mesh = new THREE.InstancedMesh(this.cube, this.mats[kind], list.length);
      list.forEach((b, k) => { m4.makeTranslation(b.x + 0.5, b.y + 0.5, b.z + 0.5); mesh.setMatrixAt(k, m4); });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      this.blockMeshes.push(mesh);
    }
    this.version = this.g.version;
  }

  // The sea of clouds far below, and some little rocks floating in the sky
  buildClouds() {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d'), r = seeded(9);
    g.fillStyle = '#e4eef9';
    g.fillRect(0, 0, 256, 256);
    for (let k = 0; k < 80; k++) {
      const x = r() * 256, y = r() * 256, rad = 14 + r() * 40;
      for (const [ox, oy] of [[0, 0], [256, 0], [-256, 0], [0, 256], [0, -256]]) {
        const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, rad);
        gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.beginPath(); g.arc(x + ox, y + oy, rad, 0, 7); g.fill();
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(12, 12);
    this.cloudTex = tex;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: tex, emissive: 0x8090a0, emissiveIntensity: 0.25 }));
    floor.position.y = CLOUD_Y;
    this.scene.add(floor);
    const puffMat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x8899aa, emissiveIntensity: 0.25, flatShading: true });
    const puffs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), puffMat, 90);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
    for (let k = 0; k < 90; k++) {
      const a = r() * Math.PI * 2, d = 10 + r() * 90, s = 5 + r() * 12;
      m4.compose(new THREE.Vector3(Math.cos(a) * d, CLOUD_Y + s * 0.2, Math.sin(a) * d), q, new THREE.Vector3(s, s * 0.45, s * (0.7 + r() * 0.6)));
      puffs.setMatrixAt(k, m4);
    }
    this.scene.add(puffs);
    // Floating rocks between the islands (just to look at)
    const rock = new THREE.MeshLambertMaterial({ map: this.mats.stone.map });
    for (let k = 0; k < 14; k++) {
      const a = r() * Math.PI * 2, d = 18 + r() * 40, s = 1 + r() * 2.2;
      const m = new THREE.Mesh(new THREE.ConeGeometry(s, s * 2.4, 5).rotateX(Math.PI), rock);
      m.position.set(Math.cos(a) * d, -6 - r() * 14, Math.sin(a) * d);
      m.rotation.y = r() * 6;
      this.scene.add(m);
    }
  }

  // Beds, generators and shops
  buildBases() {
    const g = this.g, M = (c) => new THREE.MeshLambertMaterial({ color: c });
    this.beds = g.bases.map((b) => {
      const grp = new THREE.Group(), col = TEAMS[b.team].color;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(1, 0.3, 2), M(0x8a5a32)); frame.position.y = 0.15;
      const sheet = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.22, 1.5), M(col)); sheet.position.set(0, 0.38, 0.22);
      const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.2, 0.42), M(0xf4f4f4)); pillow.position.set(0, 0.36, -0.75);
      for (const m of [frame, sheet, pillow]) { m.castShadow = true; grp.add(m); }
      grp.position.set(b.bed.x, 0, b.bed.z);
      grp.rotation.y = b.bed.yaw;
      this.scene.add(grp);
      return grp;
    });
    this.gens = g.gens.map((gen) => {
      const grp = new THREE.Group(), col = { iron: 0xc8a080, gold: 0xffd040, gems: 0x40e0e0 }[gen.kind];
      const pad = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.18, 1.2), M(gen.kind === 'gems' ? 0x3a6a8a : 0x5a5a62)); pad.position.y = 0.09; pad.receiveShadow = true;
      grp.add(pad);
      const cubes = [];
      const mat = new THREE.MeshLambertMaterial({ color: col, emissive: col, emissiveIntensity: 0.35 });
      for (let k = 0; k < 6; k++) { const c = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.26, 0.26), mat); c.visible = false; grp.add(c); cubes.push(c); }
      grp.position.set(gen.x, 0, gen.z);
      this.scene.add(grp);
      return { grp, cubes, gen };
    });
    this.shops = g.bases.map((b) => {
      const fig = this.buildPerson({ team: b.team, shopkeeper: true });
      fig.root.position.set(b.shop.x, 0, b.shop.z);
      fig.root.rotation.y = Math.atan2(b.center.x - b.shop.x, b.center.z - b.shop.z);
      this.scene.add(fig.root);
      const sign = this.label('🛒 SHOP', TEAMS[b.team].css);
      sign.position.set(b.shop.x, 2.5, b.shop.z);
      this.scene.add(sign);
      return fig;
    });
  }

  label(text, color) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(0,0,0,0.55)';
    g.beginPath(); g.roundRect(8, 8, 240, 48, 14); g.fill();
    g.font = 'bold 30px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = color; g.fillText(text, 128, 34);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthWrite: false }));
    s.scale.set(1.4, 0.35, 1);
    return s;
  }

  // ---------------------------------------------------------------- people
  buildPerson(p) {
    const team = TEAMS[p.team], mats = [];
    const M = (c) => { const m = new THREE.MeshLambertMaterial({ color: c }); mats.push(m); return m; };
    const skin = M(SKINS[(p.id || p.team) % SKINS.length]), cloth = M(p.shopkeeper ? 0x6a4a8a : team.color), dark = M(p.shopkeeper ? 0x3a2a4a : new THREE.Color(team.color).multiplyScalar(0.55).getHex());
    const root = new THREE.Group(), box = (w, h, d, mat, x, y, z, parent = root) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; };
    const body = box(0.5, 0.7, 0.28, cloth, 0, 1.05, 0);
    const head = box(0.46, 0.46, 0.46, skin, 0, 1.65, 0);
    box(0.47, 0.12, 0.47, M(0x3a2414), 0, 1.84, 0, root);   // hair
    const eyeM = M(0x202020);
    box(0.07, 0.07, 0.02, eyeM, -0.1, 1.68, 0.235); box(0.07, 0.07, 0.02, eyeM, 0.1, 1.68, 0.235);
    const limb = (x, y, mat, len) => { const pivot = new THREE.Group(); pivot.position.set(x, y, 0); root.add(pivot); box(0.22, len, 0.22, mat, 0, -len / 2, 0, pivot); return pivot; };
    const armL = limb(-0.36, 1.38, cloth, 0.66), armR = limb(0.36, 1.38, cloth, 0.66);
    const legL = limb(-0.13, 0.7, dark, 0.7), legR = limb(0.13, 0.7, dark, 0.7);
    // Armor: a grey chest plate (shown when bought)
    const armor = box(0.56, 0.5, 0.34, M(0xb8bcc4), 0, 1.15, 0); armor.visible = false;
    // The sword in the right hand
    const sword = new THREE.Group();
    sword.position.set(0, -0.6, 0.12);
    armR.add(sword);
    const blade = box(0.08, 0.75, 0.04, M(0xffffff), 0, 0, 0.32, sword); blade.rotation.x = Math.PI / 2;
    box(0.26, 0.06, 0.06, M(0x5a3a20), 0, 0, 0, sword);
    sword.visible = false;
    return { root, body, head, armL, armR, legL, legR, armor, sword, blade, mats, cloth };
  }

  posePerson(fig, p, dt) {
    fig.root.visible = p.alive;
    if (!p.alive) return;
    fig.root.position.set(p.x, p.y, p.z);
    fig.root.rotation.y = p.yaw;
    const sw = Math.sin(p.walk) * (p.moving ? 0.7 : 0);
    fig.legL.rotation.x = sw; fig.legR.rotation.x = -sw;
    fig.armL.rotation.x = -sw * 0.8;
    fig.armR.rotation.x = p.swing > 0 ? -1.9 * Math.sin(p.swing * Math.PI) - 0.3 : sw * 0.8;
    fig.armor.visible = p.armor;
    fig.sword.visible = p.sword !== 'fists';
    if (fig.sword.visible) fig.blade.material.color.setHex(p.sword === 'iron' ? 0xe8eef8 : 0x9a9aa0);
    // Flash red when hurt, and blink while safe after coming back
    fig.cloth.emissive.setHex(p.hurtT > 0 ? 0x802020 : 0x000000);
    if (p.safeT > 0) fig.root.visible = Math.floor(this.time * 10) % 2 === 0;
  }

  // ---------------------------------------------------------------- effects
  burst(at, color, n, { speed = 3, up = 3, size = 0.14, life = 0.7, grav = 14 } = {}) {
    let mat = this.partMats.get(color);
    if (!mat) { mat = new THREE.MeshLambertMaterial({ color }); this.partMats.set(color, mat); }
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(this.partGeo, mat);
      m.position.set(at.x, at.y, at.z);
      const s = size * rand(0.6, 1.3);
      m.scale.setScalar(s);
      this.scene.add(m);
      this.parts.push({ m, s, t: 0, life: life * rand(0.7, 1.2), grav, vx: rand(-speed, speed), vy: rand(up * 0.4, up), vz: rand(-speed, speed) });
    }
  }

  effect(e) {
    const g = this.g;
    if (e.type === 'hurt') this.burst({ x: e.person.x, y: e.person.y + 1.2, z: e.person.z }, 0xff4040, 6, { speed: 2 });
    if (e.type === 'blockBreak' || e.type === 'blockHit') this.burst({ x: e.at.x + 0.5, y: e.at.y + 0.5, z: e.at.z + 0.5 }, TEAMS[e.at.team || 0].color, e.type === 'blockBreak' ? 12 : 3);
    if (e.type === 'place') this.burst({ x: e.at.x + 0.5, y: e.at.y + 1, z: e.at.z + 0.5 }, 0xffffff, 3, { speed: 1, up: 1.5, size: 0.08 });
    if (e.type === 'bedHit') { const b = g.bases[e.team].bed; this.burst({ x: b.x, y: 0.5, z: b.z }, TEAMS[e.team].color, 5, { speed: 2 }); }
    if (e.type === 'bedBroken') { const b = g.bases[e.team].bed; this.burst({ x: b.x, y: 0.5, z: b.z }, TEAMS[e.team].color, 30, { speed: 4, up: 6, size: 0.2, life: 1.2 }); this.burst({ x: b.x, y: 0.5, z: b.z }, 0xffffff, 14, { speed: 3, up: 5 }); }
    if (e.type === 'boom') { this.burst(e.at, 0xff8020, 26, { speed: 6, up: 6, size: 0.22, life: 0.6, grav: 4 }); this.burst(e.at, 0x505050, 14, { speed: 3, up: 4, size: 0.35, life: 1, grav: -1 }); }
    if (e.type === 'died' && !e.fell) this.burst({ x: e.person.x, y: e.person.y + 1, z: e.person.z }, TEAMS[e.person.team].color, 18, { speed: 3, up: 5, size: 0.18 });
    if (e.type === 'pickup') { const p = e.person; this.burst({ x: p.x, y: p.y + 0.6, z: p.z }, { iron: 0xc8a080, gold: 0xffd040, gems: 0x40e0e0 }[e.kind], 4, { speed: 1.2, up: 3, size: 0.1 }); }
  }

  // ---------------------------------------------------------------- frame
  layout() {
    const w = window.innerWidth, h = window.innerHeight, n = this.views.length;
    this.views.forEach((view, i) => {
      view.rect = { x: Math.round((i * w) / n), y: 0, w: Math.round(w / n), h };
      const aspect = view.rect.w / h;
      if (view.camera.aspect !== aspect) { view.camera.aspect = aspect; view.camera.updateProjectionMatrix(); }
    });
  }

  // Where a world point lands on screen (CSS pixels), in view i
  project(p, i = 0) {
    const view = this.views[i] || this.views[0];
    const q = new THREE.Vector3(p.x, p.y ?? 0, p.z).project(view.camera);
    const r = view.rect;
    return { x: r.x + (q.x * 0.5 + 0.5) * r.w, y: r.y + (-q.y * 0.5 + 0.5) * r.h, behind: q.z > 1 };
  }

  aim(view, dt) {
    const p = view.p, cam = view.camera, g = this.g;
    let pos, look;
    if (!p || !p.alive) {
      // The menu, or waiting to come back: circle slowly over your island (or the middle)
      view.orbit += dt * 0.12;
      const b = p && !p.out ? g.bases[p.team].center : { x: 0, z: 0 };
      const R = p ? 16 : 52;
      pos = new THREE.Vector3(b.x + Math.cos(view.orbit) * R, p ? 12 : 30, b.z + Math.sin(view.orbit) * R);
      look = new THREE.Vector3(b.x, 0, b.z);
    } else {
      const f = forward(p.yaw), cp = Math.cos(p.pitch), d = new THREE.Vector3(f.x * cp, Math.sin(p.pitch), f.z * cp);
      const eye = new THREE.Vector3(p.x, p.y + 1.6, p.z);
      if (p.cam === 'first') { pos = eye.clone().addScaledVector(d, 0.15); look = eye.clone().addScaledVector(d, 5); }
      else { pos = eye.clone().addScaledVector(d, -4.2).add(new THREE.Vector3(0, 0.7, 0)); look = eye.clone().addScaledVector(d, 4).add(new THREE.Vector3(0, 0.3, 0)); }
    }
    const k = !p || !p.alive ? 1 - Math.exp(-3 * dt) : 1;
    view.pos.lerp(pos, k);
    view.look.lerp(look, k);
    cam.position.copy(view.pos);
    cam.lookAt(view.look);
    // Your own body hides from your own view in first person (layer 1 + i;
    // the other player still sees it), and shows to everyone in third person
    const fig = p && this.figs.get(p.id), layer = p && p.cam === 'first' ? 1 + view.i : 0;
    if (fig && fig.layer !== layer) { fig.layer = layer; fig.root.traverse((o) => o.layers.set(layer)); }
  }

  render(dt) {
    this.time += dt;
    const g = this.g, t = this.time;
    this.layout();
    if (this.version !== g.version) this.rebuildBlocks();
    this.cloudTex.offset.x += dt * 0.004;

    for (const p of g.people) {
      let fig = this.figs.get(p.id);
      if (!fig) { fig = this.buildPerson(p); this.figs.set(p.id, fig); this.scene.add(fig.root); }
      this.posePerson(fig, p, dt);
    }
    this.shops.forEach((fig, i) => { fig.armL.rotation.x = Math.sin(t * 1.5 + i) * 0.2; });
    g.bases.forEach((b, i) => {
      const grp = this.beds[i];
      grp.visible = b.bed.alive;
      grp.position.y = b.bed.hitT > 0 ? Math.random() * 0.08 : 0;
    });
    for (const gn of this.gens) {
      const n = Math.min(gn.cubes.length, gn.gen.pile);
      gn.cubes.forEach((c, k) => {
        c.visible = k < n;
        const a = t * 1.6 + k * 1.05;
        c.position.set(Math.cos(a) * 0.3, 0.4 + k * 0.12 + Math.sin(t * 3 + k) * 0.04, Math.sin(a) * 0.3);
        c.rotation.y = a;
      });
    }
    // Fireballs
    const seenBalls = new Set();
    for (const b of g.balls) {
      seenBalls.add(b.id);
      let m = this.balls.get(b.id);
      if (!m) { m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.32, 1), new THREE.MeshBasicMaterial({ color: 0xff8a20 })); this.scene.add(m); this.balls.set(b.id, m); }
      m.position.set(b.x, b.y, b.z);
      m.rotation.x += dt * 8;
      if (Math.random() < 0.6) this.burst({ x: b.x, y: b.y, z: b.z }, Math.random() < 0.5 ? 0xffc040 : 0xff5010, 1, { speed: 0.6, up: 0.6, size: 0.12, life: 0.35, grav: -2 });
    }
    for (const [id, m] of this.balls) if (!seenBalls.has(id)) { this.scene.remove(m); m.geometry.dispose(); m.material.dispose(); this.balls.delete(id); }
    // Flying bits
    for (const p of this.parts) {
      p.t += dt;
      p.vy -= p.grav * dt;
      p.m.position.x += p.vx * dt; p.m.position.y += p.vy * dt; p.m.position.z += p.vz * dt;
      p.m.scale.setScalar(p.s * Math.max(0.05, 1 - Math.max(0, p.t / p.life - 0.6) * 2.5));
    }
    for (const p of this.parts.filter((x) => x.t >= x.life)) this.scene.remove(p.m);
    this.parts = this.parts.filter((x) => x.t < x.life);

    // Each player's view
    const gl = this.gl, H = window.innerHeight, split = this.views.length > 1;
    if (split) gl.setScissorTest(true);
    for (const view of this.views) {
      this.aim(view, dt);
      // Where your next block would go
      const gh = this.ghosts[view.i], tgt = view.p && g.placeTarget(view.p);
      gh.visible = !!tgt;
      if (tgt) gh.position.set(tgt.x + 0.5, tgt.y + 0.5, tgt.z + 0.5);
      const r = view.rect;
      gl.setViewport(r.x, H - r.y - r.h, r.w, r.h);
      if (split) gl.setScissor(r.x, H - r.y - r.h, r.w, r.h);
      gl.render(this.scene, view.camera);
    }
    if (split) gl.setScissorTest(false);
    gl.setViewport(0, 0, window.innerWidth, H);
  }
}
