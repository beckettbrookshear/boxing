// Draws the Mega Mix world (game/world.js): the sea, islands with trees and
// hills, runways, the four landmarks (boxing arena, dungeon castle, army fort,
// sky base) with signs that show your trophies, chests, the hero and monsters,
// and the jet. Renders through the active graphics tier's WebGLRenderer.
//
// The blocky people and monsters, their animations and the particle bursts
// come from the Dungeon's scene (render/dungeon.js), and the jet model from the
// Airplanes scene (render/sky.js), so all the games share one look.
import * as THREE from '../../vendor/three.module.js';
import { DungeonScene } from './dungeon.js';
import { SkyScene } from './sky.js';
import { CRAFTS } from '../game/air.js';
import { ISLANDS, LANDMARKS, TREES, LAND_Y, forwardOf, groundAt } from '../game/world.js';

const v = (x, y, z) => new THREE.Vector3(x, y, z);
const rand = (a, b) => a + Math.random() * (b - a);
const SKY = 0x8ec4f0;

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class WorldScene {
  constructor(tier, world) {
    this.tier = tier;
    this.gl = tier.renderer;
    this.w = world;
    this.time = 0;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(SKY);
    this.scene.fog = new THREE.Fog(SKY, 160, 520);
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.3, 1500);
    this.camPos = v(6, 14, 22);
    this.camLook = v(6, 2, 8);
    this.shake = 0;

    // Borrow the Dungeon scene's figure builders and effects, and the
    // Airplanes scene's jet, pointed at this scene.
    this.dg = Object.create(DungeonScene.prototype);
    Object.assign(this.dg, { scene: this.scene, time: 0, g: world, flames: [], banners: [] });
    this.dg.buildFx();
    this.sky = Object.create(SkyScene.prototype);
    this.sky.scene = this.scene;

    this.buildLight();
    this.buildSea();
    this.buildIslands();
    this.buildTrees();
    this.buildLandmarks();
    this.buildChests();
    this.figures = new Map();
    this.shotMeshes = new Map();
    this.itemMeshes = new Map();
    this.buildJet();
    this.bulletMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.15, 0.15, 3), new THREE.MeshBasicMaterial({ color: 0xffe080 }), 120);
    this.bulletMesh.frustumCulled = false;
    this.scene.add(this.bulletMesh);
    world.on((e) => this.effect(e));
  }

  dispose() {
    this.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) { if (m.map) m.map.dispose(); m.dispose(); }
    });
  }

  // ---------------------------------------------------------------- world
  buildLight() {
    const s = this.scene;
    s.add(new THREE.HemisphereLight(0xdff0ff, 0x4a6a3a, 1.3));
    const sun = new THREE.DirectionalLight(0xfff0d8, 2.2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 220 });
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.04;
    s.add(sun, sun.target);
    this.sun = sun;
  }

  buildSea() {
    const tex = canvasTexture(256, 256, (g) => {
      g.fillStyle = '#2a78b0';
      g.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 300; i++) {
        g.fillStyle = Math.random() < 0.5 ? '#3a8cc4' : '#246aa0';
        g.globalAlpha = 0.4;
        g.fillRect(Math.random() * 256, Math.random() * 256, 20 + Math.random() * 30, 2);
      }
    });
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(90, 90);
    this.seaTex = tex;
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35, metalness: 0.1 }));
    sea.receiveShadow = true;
    this.scene.add(sea);
  }

  buildIslands() {
    const s = this.scene;
    const sand = new THREE.MeshStandardMaterial({ color: 0xe8d49a, roughness: 1 });
    // Grass with blades and patches (pixel texture, repeated)
    const grassTex = canvasTexture(64, 64, (g) => {
      g.fillStyle = '#5a9a42'; g.fillRect(0, 0, 64, 64);
      for (let i = 0; i < 260; i++) {
        const c = ['#4e8c3a', '#68a84c', '#5fa046', '#76b456', '#4a8236'][i % 5];
        g.fillStyle = c; g.fillRect(Math.floor(Math.random() * 64), Math.floor(Math.random() * 64), 2, 2 + (i % 3));
      }
      for (let i = 0; i < 6; i++) { g.fillStyle = i % 2 ? '#f0e060' : '#ffffff'; g.fillRect(Math.floor(Math.random() * 62), Math.floor(Math.random() * 62), 2, 2); }
    });
    grassTex.wrapS = grassTex.wrapT = THREE.RepeatWrapping;
    grassTex.magFilter = THREE.NearestFilter;
    grassTex.repeat.set(30, 30);
    const grass = new THREE.MeshStandardMaterial({ color: 0xffffff, map: grassTex, roughness: 1 });
    const hillMat = new THREE.MeshStandardMaterial({ color: 0x4a8a3a, roughness: 1, flatShading: true });
    const rock = new THREE.MeshStandardMaterial({ color: 0x8a8478, roughness: 1, flatShading: true });
    for (const [i, is] of ISLANDS.entries()) {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(is.r, is.r * 1.08, 3, 48), sand);
      base.position.set(is.x, LAND_Y - 1.5, is.z);
      base.receiveShadow = true;
      const lawn = new THREE.Mesh(new THREE.CylinderGeometry(is.r - 3.5, is.r - 3.5, 0.1, 48), is.id === 'beach' ? sand : grass);
      lawn.position.set(is.x, LAND_Y + 0.02, is.z);
      lawn.receiveShadow = true;
      s.add(base, lawn);
      for (const h of is.hills) {
        const hill = new THREE.Mesh(new THREE.ConeGeometry(h.r, h.h, 9), i % 2 ? rock : hillMat);
        hill.position.set(h.x, LAND_Y + h.h / 2, h.z);
        hill.castShadow = hill.receiveShadow = true;
        s.add(hill);
      }
      if (is.runway) this.buildRunway(is.runway);
    }
  }

  buildRunway(rw) {
    const grp = new THREE.Group();
    grp.position.set(rw.x, LAND_Y + 0.08, rw.z);
    grp.rotation.y = rw.yaw;
    const mat = (c, e = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9, emissive: e });
    const add = (w, h, d, m, x, y, z) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.receiveShadow = true; grp.add(b); return b; };
    add(rw.w, 0.1, rw.len, mat(0x3a3a40), 0, 0, 0);
    const white = mat(0xf0f0f0);
    for (let z = -rw.len / 2 + 8; z < rw.len / 2 - 6; z += 8) add(0.5, 0.12, 4, white, 0, 0, z);
    const light = mat(0xffd060, 0xffb020);
    for (let z = -rw.len / 2; z <= rw.len / 2; z += 8) for (const x of [-rw.w / 2 - 0.6, rw.w / 2 + 0.6]) add(0.35, 0.35, 0.35, light, x, 0.2, z);
    this.scene.add(grp);
  }

  buildTrees() {
    const oaks = TREES.filter((t) => t.kind === 'oak'), pines = TREES.filter((t) => t.kind === 'pine');
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6a4424, roughness: 1 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x3e8a36, roughness: 1, flatShading: true });
    const pineMat = new THREE.MeshStandardMaterial({ color: 0x2a6a3a, roughness: 1, flatShading: true });
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), col = new THREE.Color();
    const inst = (geo, mat, n) => { const m = new THREE.InstancedMesh(geo, mat, n); m.castShadow = m.receiveShadow = true; this.scene.add(m); return m; };
    const trunks = inst(new THREE.BoxGeometry(0.5, 1, 0.5), trunkMat, TREES.length);
    TREES.forEach((t, i) => { m4.compose(v(t.x, LAND_Y + t.h * 0.3, t.z), q, v(1, t.h * 0.6, 1)); trunks.setMatrixAt(i, m4); });
    const leaves = inst(new THREE.BoxGeometry(1, 1, 1), leafMat, oaks.length * 2);
    oaks.forEach((t, i) => {
      q.setFromAxisAngle(v(0, 1, 0), (t.x * 7 + t.z) % 3);
      m4.compose(v(t.x, LAND_Y + t.h * 0.7, t.z), q, v(2.6, 2, 2.6)); leaves.setMatrixAt(i * 2, m4);
      m4.compose(v(t.x, LAND_Y + t.h * 0.7 + 1.3, t.z), q, v(1.6, 1.2, 1.6)); leaves.setMatrixAt(i * 2 + 1, m4);
      const k = 0.85 + ((t.x * 13.7 + t.z * 3.1) % 1 + 1) % 1 * 0.3;
      leaves.setColorAt(i * 2, col.setRGB(k, k, k)); leaves.setColorAt(i * 2 + 1, col.setRGB(k, k, k));
    });
    q.identity();
    const cones = inst(new THREE.ConeGeometry(1, 1, 6), pineMat, pines.length * 2);
    pines.forEach((t, i) => {
      m4.compose(v(t.x, LAND_Y + t.h * 0.55, t.z), q, v(1.7, t.h * 0.55, 1.7)); cones.setMatrixAt(i * 2, m4);
      m4.compose(v(t.x, LAND_Y + t.h * 0.9, t.z), q, v(1.2, t.h * 0.45, 1.2)); cones.setMatrixAt(i * 2 + 1, m4);
    });
  }

  // ---------------------------------------------------------------- landmarks
  buildLandmarks() {
    this.signs = [];
    for (const l of LANDMARKS) {
      const grp = new THREE.Group();
      grp.position.set(l.x, LAND_Y, l.z);
      this[`build_${l.kind}`](grp, l);
      grp.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      this.scene.add(grp);
      // A glowing doormat where you press Y
      const mat = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.5, 28).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.8 }));
      mat.position.set(l.door.x, LAND_Y + 0.06, l.door.z);
      this.scene.add(mat);
      // A sign floating over it, showing the trophy once you've won
      const sign = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false }));
      sign.position.set(l.x, LAND_Y + l.solid * 1.3 + 6, l.z);
      sign.scale.set(16, 4, 1);
      this.scene.add(sign);
      this.signs.push({ l, sign, mat, won: null });
    }
    this.updateSigns(true);
  }

  updateSigns(force = false) {
    for (const s of this.signs) {
      const won = !!this.w.trophies[s.l.kind];
      if (!force && s.won === won) continue;
      s.won = won;
      if (s.sign.material.map) s.sign.material.map.dispose();
      s.sign.material.map = canvasTexture(512, 128, (g) => {
        g.fillStyle = won ? 'rgba(80,60,0,0.75)' : 'rgba(0,0,0,0.6)';
        g.beginPath(); g.roundRect(8, 8, 496, 112, 24); g.fill();
        g.strokeStyle = won ? '#ffd23f' : '#ffffff'; g.lineWidth = 6; g.stroke();
        g.fillStyle = won ? '#ffd23f' : '#ffffff';
        g.font = 'bold 54px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(`${s.l.icon} ${s.l.name}${won ? ' 🏆' : ''}`, 256, 66);
      });
      s.sign.material.needsUpdate = true;
      s.mat.material.color.setHex(won ? 0x80ff80 : 0xffd23f);
    }
  }

  static mat(c, extra = {}) { return new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, ...extra }); }
  static box(grp, w, h, d, m, x, y, z) { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); grp.add(b); return b; }

  // A boxing ring under open stands, with a big banner
  build_boxing(g, l) {
    const M = WorldScene.mat, B = WorldScene.box;
    const r = l.solid;
    // Stands: four low blocks of seats around the ring, open at the front (door side)
    const seat = M(0x8a8a96), red = M(0xc81e1e), blue = M(0x1e3cc8);
    B(g, r * 2, 2.2, 2.4, seat, 0, 1.1, -r + 1.2);
    B(g, 2.4, 2.2, r * 2, seat, -r + 1.2, 1.1, 0);
    B(g, 2.4, 2.2, r * 2, seat, r - 1.2, 1.1, 0);
    B(g, r * 2, 0.3, 2.6, red, 0, 2.35, -r + 1.2);
    // The ring: canvas, posts and ropes
    B(g, 8, 1, 8, M(0x2a2a3a), 0, 0.5, 0);
    B(g, 7.6, 0.1, 7.6, M(0xf0f0f0), 0, 1.05, 0);
    const posts = [[-3.7, -3.7, red], [3.7, 3.7, blue], [-3.7, 3.7, M(0xeeeeee)], [3.7, -3.7, M(0xeeeeee)]];
    for (const [x, z, m] of posts) B(g, 0.3, 1.8, 0.3, m, x, 1.9, z);
    const rope = M(0xffffff);
    for (const y of [1.5, 2.0, 2.5]) {
      B(g, 7.4, 0.07, 0.07, rope, 0, y, -3.7); B(g, 7.4, 0.07, 0.07, rope, 0, y, 3.7);
      B(g, 0.07, 0.07, 7.4, rope, -3.7, y, 0); B(g, 0.07, 0.07, 7.4, rope, 3.7, y, 0);
    }
    // Light rigs on poles
    for (const [x, z] of [[-r + 1, -r + 1], [r - 1, -r + 1]]) { B(g, 0.4, 9, 0.4, M(0x555560), x, 4.5, z); B(g, 2, 0.8, 0.8, M(0xffffe0, { emissive: 0x666650 }), x, 9, z); }
  }

  // A stone castle with towers and a dark gate
  build_dungeon(g, l) {
    const M = WorldScene.mat, B = WorldScene.box;
    const r = l.solid, stone = M(0x8a8494), dark = M(0x2a2630), roof = M(0x5a2a6a);
    B(g, r * 1.6, 6, r * 1.6, stone, 0, 3, 0);
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      B(g, 3.2, 9, 3.2, stone, x * r * 0.8, 4.5, z * r * 0.8);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(2.4, 3.5, 4), roof);
      cone.position.set(x * r * 0.8, 10.7, z * r * 0.8); cone.rotation.y = Math.PI / 4; g.add(cone);
    }
    // Battlements
    for (let i = -3; i <= 3; i++) for (const z of [-1, 1]) B(g, 0.9, 0.9, 0.9, stone, i * r * 0.22, 6.45, z * r * 0.8);
    // Gate (facing the door mat) and a purple banner
    B(g, 3.2, 4, 0.4, dark, 0, 2, r * 0.8 + 0.05);
    B(g, 3.6, 0.5, 0.6, stone, 0, 4.2, r * 0.8 + 0.1);
    B(g, 1.6, 3, 0.1, M(0x6a2a8a), 3.5, 4, r * 0.8 + 0.1);
    B(g, 1.6, 3, 0.1, M(0x6a2a8a), -3.5, 4, r * 0.8 + 0.1);
  }

  // A wooden fort with a tall sniper tower and flags
  build_army(g, l) {
    const M = WorldScene.mat, B = WorldScene.box;
    const r = l.solid, wood = M(0x7a5230), sand = M(0xc8b080), green = M(0x4a6a3a);
    // Palisade walls (gap at the front for the gate)
    for (let i = -r; i <= r; i += 1.1) {
      B(g, 0.9, 3 + (i * 7 % 1) * 0.4, 0.9, wood, i, 1.5, -r);
      B(g, 0.9, 3, 0.9, wood, -r, 1.5, i);
      B(g, 0.9, 3, 0.9, wood, r, 1.5, i);
      if (Math.abs(i) > 2.2) B(g, 0.9, 3, 0.9, wood, i, 1.5, r);
    }
    // Sandbags and tents
    for (let i = -2; i <= 2; i++) B(g, 1.4, 0.6, 0.8, sand, i * 1.5, 0.3, r - 2);
    const tent = new THREE.Mesh(new THREE.ConeGeometry(2.5, 2.5, 4), green); tent.position.set(-r + 3.5, 1.25, -r + 3.5); tent.rotation.y = Math.PI / 4; g.add(tent);
    // The sniper tower: four legs, a platform with a roof
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) B(g, 0.4, 12, 0.4, wood, x * 1.6 + 2, 6, z * 1.6 - 1);
    B(g, 4.4, 0.4, 4.4, wood, 2, 12, -1);
    B(g, 4.4, 1, 0.2, wood, 2, 12.7, 1.1); B(g, 4.4, 1, 0.2, wood, 2, 12.7, -3.1);
    B(g, 5, 0.3, 5, M(0x4a3a2a), 2, 15, -1);
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) B(g, 0.2, 2.6, 0.2, wood, x * 2 + 2, 13.6, z * 2 - 1);
    // Flags: blue (you) and red (them)
    B(g, 0.15, 7, 0.15, M(0xcccccc), -r + 1, 3.5, r - 1); B(g, 2, 1.2, 0.05, M(0x2a5ae0), -r + 2.1, 6.4, r - 1);
    B(g, 0.15, 7, 0.15, M(0xcccccc), r - 1, 3.5, -r + 1); B(g, 2, 1.2, 0.05, M(0xd03020), r - 2.1, 6.4, -r + 1);
  }

  // An air base: hangar, control tower with a radar dish, and a parked plane
  build_air(g, l) {
    const M = WorldScene.mat, B = WorldScene.box;
    B(g, 12, 6, 9, M(0x9a9aa0), 0, 3, -1);
    B(g, 12.4, 1, 9.4, M(0x2a6ae0), 0, 6.4, -1);
    B(g, 7, 4.5, 0.2, M(0x3a3a44), 0, 2.3, 3.55);
    B(g, 2.6, 11, 2.6, M(0xd8d8d0), 6.5, 5.5, 3);
    B(g, 3.8, 2.4, 3.8, M(0x9fd8ff, { emissive: 0x203040 }), 6.5, 12.2, 3);
    B(g, 4.2, 0.5, 4.2, M(0x2a6ae0), 6.5, 13.6, 3);
    const dish = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 0.2, 0.4, 12), M(0xffffff));
    dish.position.set(6.5, 14.6, 3); dish.rotation.x = 0.6; g.add(dish);
    this.radar = dish;
  }

  buildChests() {
    const wood = WorldScene.mat(0x8a5a2a), band = WorldScene.mat(0x3a3a3a), gold = WorldScene.mat(0xe0b030, { emissive: 0x302000 });
    this.chestMeshes = this.w.chests.map((c) => {
      const grp = new THREE.Group();
      WorldScene.box(grp, 0.9, 0.5, 0.65, wood, 0, 0.25, 0);
      const lid = new THREE.Group();
      lid.position.set(0, 0.5, -0.325);
      WorldScene.box(lid, 0.92, 0.25, 0.67, wood, 0, 0.125, 0.325);
      WorldScene.box(lid, 0.94, 0.27, 0.08, band, 0, 0.125, 0.325);
      WorldScene.box(lid, 0.16, 0.18, 0.06, gold, 0, 0, 0.67);
      grp.add(lid);
      grp.position.set(c.x, LAND_Y, c.z);
      grp.rotation.y = Math.atan2(-c.x, -c.z) + Math.PI;
      grp.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 6, 12, 1, true),
        new THREE.MeshBasicMaterial({ color: 0xffe080, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide }));
      beam.position.y = 3;
      grp.add(beam);
      this.scene.add(grp);
      return { grp, lid, beam };
    });
  }

  // ---------------------------------------------------------------- the jet
  buildJet() {
    if (this.jetParts) this.scene.remove(this.jetParts.root, this.jetParts.tag);
    const p = { color: 0x2a6ae0, team: 0, name: 'YOU', craftId: 'plane', craft: { ...CRAFTS.plane, design: { wings: 'swept', trim: 0xf2f2f2, armor: 0 } } };
    const parts = this.sky.buildPlane(p);
    parts.tag.visible = false;
    parts.root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    // Wheels (down when landed or low)
    const gear = new THREE.Group();
    const tyre = WorldScene.mat(0x1a1a1a), strut = WorldScene.mat(0xb8bcc4);
    for (const [x, z] of [[0, 1.6], [-0.9, -0.9], [0.9, -0.9]]) {
      WorldScene.box(gear, 0.08, 0.5, 0.08, strut, x, -0.45, z);
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.16, 12).rotateZ(Math.PI / 2), tyre);
      w.position.set(x, -0.78, z);
      gear.add(w);
    }
    parts.root.add(gear);
    parts.gear = gear;
    this.jetParts = parts;
  }

  // ---------------------------------------------------------------- people and monsters
  buildFigure(e) {
    if (e.kind !== 'soldier') return this.dg.buildFigure(e);
    // Red soldiers: helmet and rifle on a Dungeon humanoid
    const fig = this.dg.buildHumanoid({ skin: 0xe0ac69, shirt: 0xb02a2a, pants: 0x5a3a2a });
    this.dg.addEyes(fig, 0x222222);
    const helm = WorldScene.mat(0x4a5a3a);
    fig.mats.push(helm);
    fig.head.add(DungeonScene.box(0.46, 0.16, 0.46, helm, 0.46));
    const gun = new THREE.Group();
    gun.add(DungeonScene.box(0.08, 0.1, 0.8, WorldScene.mat(0x2a2a2a), 0));
    gun.children[0].position.z = 0.3;
    fig.hand.add(gun);
    fig.root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    const sh = new THREE.Mesh(new THREE.CircleGeometry(e.r * 1.1, 16).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25, depthWrite: false }));
    fig.shadow = sh;
    this.scene.add(sh);
    fig.root.rotation.order = 'YXZ';
    this.scene.add(fig.root);
    fig.kind = 'soldier';
    return fig;
  }

  poseFigure(fig, e, dt) {
    this.dg.pose(fig, e, dt);
    // Walkers stand on the island's flat ground
    fig.root.position.y += LAND_Y;
    fig.shadow.position.y = LAND_Y + 0.02;
    const t = this.time;
    if (e.kind === 'hero') {
      fig.root.visible = fig.root.visible && !e.inJet;
      fig.shadow.visible = !e.inJet && e.alive;
      // Fists: jab, cross, then a big hook
      if (e.melee === 'fists' && e.swingT > 0) {
        const k = 1 - e.swingT / 0.22;
        const arm = e.combo === 2 ? fig.arms[0] : fig.arms[1];
        if (e.combo === 0) { fig.arms[1].rotation.set(-Math.PI / 2, -0.9 + k * 1.6, 0); fig.body.rotation.y = 0.5 - k; }
        else { arm.rotation.set(-Math.PI / 2, 0, 0); arm.position.z = Math.sin(Math.min(1, k) * Math.PI) * 0.3; }
      } else if (e.melee === 'fists') {
        // Guard up
        fig.arms[0].rotation.x = -1.1 + Math.sin(t * 3) * 0.05;
        fig.arms[1].rotation.x = -1.2 + Math.sin(t * 3 + 1) * 0.05;
        fig.arms[0].position.z = fig.arms[1].position.z = 0;
      }
    }
    if (e.kind === 'soldier') {
      const aim = e.state === 'windup' || e.state === 'chase';
      fig.arms[1].rotation.x = aim ? -Math.PI / 2 : fig.arms[1].rotation.x;
      fig.arms[0].rotation.x = aim ? -1.3 : fig.arms[0].rotation.x;
      fig.arms[0].rotation.y = aim ? 0.5 : 0;
    }
  }

  // ---------------------------------------------------------------- effects
  effect(e) {
    const dg = this.dg;
    const at = (p, y = LAND_Y + 0.8) => ({ x: p.x, y, z: p.z });
    switch (e.type) {
      case 'hit': {
        const m = e.target;
        dg.burst(at(m), m.kind === 'skeleton' ? 0xeeeedd : m.kind === 'soldier' ? 0xffd080 : 0xd03030, 6, { speed: 2.5 });
        break;
      }
      case 'heroHit': dg.burst(at(e.hero, LAND_Y + 1), 0xff3030, 8, { speed: 2.5 }); this.shake = Math.max(this.shake, 0.25); break;
      case 'kill': {
        const m = e.mob;
        const c = { zombie: 0x5a9a4a, skeleton: 0xe8e8e0, spider: 0x2a2626, soldier: 0xb02a2a }[m.kind] || 0xffffff;
        dg.burst(at(m, LAND_Y + 0.5), c, 16, { speed: 3, up: 4, size: 0.14, life: 1 });
        dg.burst(at(m, LAND_Y + 0.5), 0xcccccc, 8, { speed: 1, up: 2, size: 0.3, life: 0.8 });
        break;
      }
      case 'swing': if (e.hit) dg.burst(at({ x: e.hero.x + Math.cos(e.hero.face), z: e.hero.z + Math.sin(e.hero.face) }, LAND_Y + 1.1), 0xffffff, e.big ? 10 : 4, { speed: 2, up: 1.5, size: 0.08 }); break;
      case 'chest': dg.burst(at(e.chest, LAND_Y + 0.6), 0xffd040, 24, { speed: 2.5, up: 4 }); break;
      case 'respawn': dg.burst(at(e.hero, LAND_Y + 0.5), 0xffffff, 24, { speed: 2, up: 4 }); break;
      case 'shotWall': dg.burst(at(e.shot, LAND_Y + 0.8), 0xaaaaaa, 4, { speed: 1.5, up: 1.5, size: 0.08 }); break;
      case 'bulletGround': dg.burst({ x: e.at.x, y: Math.max(e.at.y, 0.2), z: e.at.z }, groundAt(e.at.x, e.at.z).kind === 'sea' ? 0xd0e8ff : 0xb09a70, 3, { speed: 2, up: 3, size: 0.15 }); break;
      case 'jetCrash': {
        const sea = e.how === 'splash';
        dg.burst(e.at, sea ? 0xffffff : 0xff8020, 60, { speed: 9, up: sea ? 14 : 7, size: 0.5, life: 1.4 });
        dg.burst(e.at, sea ? 0x9fd0f0 : 0x333333, 40, { speed: 5, up: 6, size: 0.8, life: 1.6 });
        this.shake = 1.4;
        break;
      }
      case 'landed': case 'takeoff': {
        const j = this.w.jet;
        dg.burst({ x: j.x, y: LAND_Y + 0.3, z: j.z }, 0xd8c8a0, 14, { speed: 3, up: 1.5, size: 0.4, life: 0.9 });
        break;
      }
      case 'trophy': case 'allTrophies': {
        const h = this.w.hero;
        for (let i = 0; i < (e.type === 'allTrophies' ? 6 : 2); i++) dg.burst({ x: h.x + rand(-4, 4), y: LAND_Y + rand(4, 9), z: h.z + rand(-4, 4) }, [0xffd23f, 0xff5070, 0x50c0ff, 0x80ff80][i % 4], 40, { speed: 6, up: 4, size: 0.18, life: 1.6, grav: 3 });
        break;
      }
      default: break;
    }
  }

  // ---------------------------------------------------------------- frame
  project(p) {
    const q = v(p.x, p.y ?? LAND_Y, p.z).project(this.camera);
    return { x: (q.x * 0.5 + 0.5) * window.innerWidth, y: (-q.y * 0.5 + 0.5) * window.innerHeight, behind: q.z > 1 };
  }

  render(dt) {
    this.time += dt;
    this.dg.time = this.time;
    const w = this.w, t = this.time;
    const aspect = window.innerWidth / window.innerHeight;
    if (this.camera.aspect !== aspect) { this.camera.aspect = aspect; this.camera.updateProjectionMatrix(); }
    this.seaTex.offset.x += dt * 0.004;
    if (this.radar) this.radar.rotation.y += dt * 1.5;

    // People and monsters
    const seen = new Set();
    for (const e of [w.hero, ...w.mobs]) {
      seen.add(e.id);
      let fig = this.figures.get(e.id);
      if (!fig) { fig = this.buildFigure(e); this.figures.set(e.id, fig); }
      this.poseFigure(fig, e, dt);
    }
    for (const [id, fig] of this.figures) {
      if (seen.has(id)) continue;
      this.scene.remove(fig.root, fig.shadow);
      fig.root.traverse((o) => o.geometry && o.geometry.dispose());
      this.figures.delete(id);
    }

    // Chests
    w.chests.forEach((c, i) => {
      const cm = this.chestMeshes[i];
      cm.lid.rotation.x += ((c.open ? -1.9 : 0) - cm.lid.rotation.x) * Math.min(1, dt * 8);
      cm.beam.visible = !c.open;
      cm.beam.material.opacity = 0.15 + Math.sin(t * 3) * 0.06;
    });
    this.updateSigns();
    for (const s of this.signs) s.mat.material.opacity = 0.6 + Math.sin(t * 4) * 0.25;

    this.drawJet(dt);
    this.drawShots();
    this.drawItems(dt);
    this.drawBullets();
    this.dg.drawParticles(dt);
    this.updateCamera(dt);

    // The sun's shadow box follows the camera
    const c = this.camLook;
    const sx = Math.round(c.x), sz = Math.round(c.z);
    this.sun.target.position.set(sx, 0, sz);
    this.sun.position.set(sx - 30, 80, sz + 20);

    const gl = this.gl;
    gl.setViewport(0, 0, window.innerWidth, window.innerHeight);
    gl.render(this.scene, this.camera);
  }

  drawJet() {
    const j = this.w.jet, p = this.jetParts;
    p.root.visible = j.alive;
    if (!j.alive) { if (!this.jetGone) { this.jetGone = true; } return; }
    if (this.jetGone) { this.jetGone = false; }
    p.root.position.set(j.x, j.y, j.z);
    p.root.rotation.set(-j.pitch, j.yaw, j.roll);
    if (p.jetFlames) {
      const len = (j.boosting ? 1.5 : 0.45) * (0.9 + Math.random() * 0.2) * j.spool;
      for (const fl of p.jetFlames) { fl.scale.set(1, 1, Math.max(0.01, len)); fl.visible = j.spool > 0.05; }
    }
    p.gear.visible = j.landed || j.agl < 25;
  }

  drawShots() {
    const w = this.w, seen = new Set();
    const geo = this.shotGeo || (this.shotGeo = { arrow: new THREE.BoxGeometry(0.06, 0.06, 0.6), bolt: new THREE.BoxGeometry(0.09, 0.09, 0.55), bullet: new THREE.BoxGeometry(0.08, 0.08, 0.5) });
    const mat = this.shotMat || (this.shotMat = { arrow: WorldScene.mat(0xe8e0c8), bolt: WorldScene.mat(0x9aa4b0), bullet: new THREE.MeshBasicMaterial({ color: 0xffd060 }) });
    for (const s of w.shots) {
      seen.add(s.id);
      let m = this.shotMeshes.get(s.id);
      if (!m) { m = new THREE.Mesh(geo[s.kind], mat[s.kind]); this.scene.add(m); this.shotMeshes.set(s.id, m); }
      m.position.set(s.x, LAND_Y + 0.9, s.z);
      m.rotation.y = Math.atan2(s.vx, s.vz);
    }
    for (const [id, m] of this.shotMeshes) if (!seen.has(id)) { this.scene.remove(m); this.shotMeshes.delete(id); }
  }

  drawItems(dt) {
    const w = this.w, seen = new Set();
    for (const it of w.items) {
      seen.add(it.id);
      let m = this.itemMeshes.get(it.id);
      if (!m) {
        m = new THREE.Group();
        if (it.type === 'food') {
          WorldScene.box(m, 0.3, 0.3, 0.3, WorldScene.mat(0xd02a2a), 0, 0, 0);
          WorldScene.box(m, 0.1, 0.12, 0.04, WorldScene.mat(0x40a030), 0.04, 0.2, 0);
        } else for (let i = 0; i < 4; i++) WorldScene.box(m, 0.05, 0.05, 0.6, WorldScene.mat(0xe8e0c8), (i - 1.5) * 0.08, 0, 0);
        this.scene.add(m);
        this.itemMeshes.set(it.id, m);
      }
      m.position.set(it.x, LAND_Y + 0.35 + Math.sin(this.time * 3 + it.id) * 0.06, it.z);
      m.rotation.y += dt * 2;
    }
    for (const [id, m] of this.itemMeshes) if (!seen.has(id)) { this.scene.remove(m); this.itemMeshes.delete(id); }
  }

  drawBullets() {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), one = v(1, 1, 1), Z = v(0, 0, 1);
    let n = 0;
    for (const b of this.w.bullets) {
      if (n >= 120) break;
      q.setFromUnitVectors(Z, v(b.vx, b.vy, b.vz).normalize());
      m4.compose(v(b.x, b.y, b.z), q, one);
      this.bulletMesh.setMatrixAt(n++, m4);
    }
    this.bulletMesh.count = n;
    this.bulletMesh.instanceMatrix.needsUpdate = true;
  }

  // On foot: up and behind, looking down a little ahead of the hero. In the
  // jet: a chase camera. The demo (menu background) circles Home Island.
  updateCamera(dt) {
    const w = this.w, h = w.hero, j = w.jet, cam = this.camera;
    let pos, look, fov = 50;
    if (w.demo) {
      const a = this.time * 0.08;
      pos = v(Math.cos(a) * 70, 38, Math.sin(a) * 70 + 10);
      look = v(0, 2, 0);
    } else if (h.inJet && j.alive) {
      const f = forwardOf(j.yaw, j.pitch * 0.6);
      pos = v(j.x - f.x * 16, j.y - f.y * 16 + 5, j.z - f.z * 16);
      look = v(j.x + f.x * 25, j.y + f.y * 25 + 1.5, j.z + f.z * 25);
      fov = j.boosting ? 72 : 62;
      pos.y = Math.max(pos.y, groundAt(pos.x, pos.z).h + 1.5);
    } else {
      pos = v(h.x, LAND_Y + 7.5, h.z + 12);
      look = v(h.x, LAND_Y + 1.2, h.z - 5);
    }
    const k = dt > 0 ? 1 - Math.exp(-(h.inJet ? 6 : 5) * dt) : 1;
    if (this.camPos.distanceTo(pos) > 120) { this.camPos.copy(pos); this.camLook.copy(look); }
    this.camPos.lerp(pos, k);
    this.camLook.lerp(look, Math.min(1, k * 1.4));
    cam.position.copy(this.camPos);
    if (this.shake > 0.01) {
      cam.position.add(v(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(this.shake * 0.4));
      this.shake *= Math.exp(-6 * dt);
    }
    cam.up.set(0, 1, 0);
    cam.lookAt(this.camLook);
    if (Math.abs(cam.fov - fov) > 0.1) { cam.fov += (fov - cam.fov) * (1 - Math.exp(-4 * dt)); cam.updateProjectionMatrix(); }
  }
}
