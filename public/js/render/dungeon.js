// Draws the Dungeon game (game/dungeon.js): stone rooms and corridors built
// from blocks, torches, gates, chests, the heroes and mobs as blocky figures,
// weapons, arrows, loot and effects. A fixed camera looks down at an angle and
// follows the heroes (both of them in 2-player mode). Renders through the active
// graphics tier's WebGLRenderer into its own scene, like render/sky.js.
import * as THREE from '../../vendor/three.module.js';
import { MAP_W, MAP_H } from '../game/dungeon.js';

const v = (x, y, z) => new THREE.Vector3(x, y, z);
const rand = (a, b) => a + Math.random() * (b - a);
const CAM_OFFSET = v(0, 10.5, 7.6);

// Pixel-art textures drawn on a tiny canvas (nearest filtering keeps them crisp).
function pixelTexture(draw, size = 16) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestMipmapLinearFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const noise = (g, n, base, spread) => {
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const k = base + Math.floor(rand(-spread, spread));
    g.fillStyle = `rgb(${k},${k},${k + 4})`;
    g.fillRect(x, y, 1, 1);
  }
};

export class DungeonScene {
  constructor(tier, game) {
    this.tier = tier;
    this.gl = tier.renderer;
    this.g = game;
    this.time = 0;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0e0c14);
    this.scene.fog = new THREE.Fog(0x0e0c14, 18, 34);
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.5, 120);
    this.camTarget = v(0, 0, 0);
    this.shake = 0;
    this.views = [{ camera: this.camera, rect: { x: 0, y: 0, w: 1, h: 1 } }];

    this.buildLevel();
    this.figures = new Map();   // entity id -> figure
    this.shotMeshes = new Map();
    this.itemMeshes = new Map();
    this.blastMeshes = [];
    this.buildFx();
    const h = game.heroes[0];
    this.camTarget.set(h.x, 0, h.z);
    game.on((e) => this.effect(e));
  }

  dispose() {
    this.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) { if (m.map) m.map.dispose(); m.dispose(); }
    });
  }

  // ---------------------------------------------------------------- level
  buildLevel() {
    const g = this.g, s = this.scene;
    s.add(new THREE.HemisphereLight(0x9aa0c8, 0x2a2018, 1.1));
    const moon = new THREE.DirectionalLight(0xc8d0ff, 0.9);
    moon.position.set(-10, 30, 14);
    s.add(moon);
    // A warm light that travels with the heroes
    this.heroLight = new THREE.PointLight(0xffd8a0, 30, 14, 1.6);
    s.add(this.heroLight);

    const floorTex = pixelTexture((c, n) => {
      noise(c, n, 120, 14);
      c.fillStyle = 'rgba(0,0,0,0.25)';
      c.fillRect(0, 0, n, 1); c.fillRect(0, 0, 1, n);
      c.fillRect(8, 8, 8, 1); c.fillRect(8, 8, 1, 8);
    });
    const wallTex = pixelTexture((c, n) => {
      noise(c, n, 110, 16);
      c.fillStyle = 'rgba(0,0,0,0.35)';
      for (const y of [0, 5, 10, 15]) c.fillRect(0, y, n, 1);
      for (const [x, y] of [[4, 0], [12, 5], [6, 10], [14, 15]]) c.fillRect(x, y, 1, 5);
    });
    const floorMat = new THREE.MeshLambertMaterial({ map: floorTex });
    const wallMat = new THREE.MeshLambertMaterial({ map: wallTex });
    const capMat = new THREE.MeshLambertMaterial({ color: 0x3a3640 });

    // Count tiles first
    const floors = [], walls = [];
    for (let z = 0; z < MAP_H; z++) {
      for (let x = 0; x < MAP_W; x++) {
        if (g.floor(x, z)) { floors.push([x, z]); continue; }
        let near = false;
        for (let dz = -1; dz <= 1 && !near; dz++) for (let dx = -1; dx <= 1; dx++) if (g.floor(x + dx, z + dz)) { near = true; break; }
        // Walls on the camera side of a floor are kept low so they don't hide the action
        if (near) walls.push([x, z, g.floor(x, z - 1) || (g.floor(x - 1, z - 1) && !g.floor(x - 1, z)) || (g.floor(x + 1, z - 1) && !g.floor(x + 1, z)) ? 0.5 : 2.4]);
      }
    }
    const m4 = new THREE.Matrix4(), col = new THREE.Color();
    const floorMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.2, 1), floorMat, floors.length);
    floors.forEach(([x, z], i) => {
      m4.makeTranslation(x + 0.5, -0.1, z + 0.5);
      floorMesh.setMatrixAt(i, m4);
      const room = g.roomAt(x, z);
      const k = rand(0.82, 1.05);
      if (room && room.boss) col.setRGB(0.75 * k, 0.62 * k, 0.78 * k);
      else if (!room) col.setRGB(0.62 * k, 0.6 * k, 0.58 * k); // corridors are darker
      else col.setRGB(k, k * 0.97, k * 0.92);
      floorMesh.setColorAt(i, col);
    });
    s.add(floorMesh);
    const wallMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), wallMat, walls.length);
    const capMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1.02, 0.12, 1.02), capMat, walls.length);
    walls.forEach(([x, z, hgt], i) => {
      m4.makeScale(1, hgt, 1).setPosition(x + 0.5, hgt / 2, z + 0.5);
      wallMesh.setMatrixAt(i, m4);
      const k = rand(0.75, 1);
      wallMesh.setColorAt(i, col.setRGB(k * 0.85, k * 0.82, k * 0.9));
      m4.makeTranslation(x + 0.5, hgt + 0.06, z + 0.5);
      capMesh.setMatrixAt(i, m4);
    });
    s.add(wallMesh, capMesh);

    // Pillars: tall stone columns
    const pillarMat = new THREE.MeshLambertMaterial({ map: wallTex, color: 0xb8b0c0 });
    for (const r of g.rooms) {
      for (const [x, z] of r.pillars || []) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(2, 2.6, 2), pillarMat);
        p.position.set(x + 1, 1.3, z + 1);
        s.add(p);
      }
    }

    // Torches on the back walls of each room, and one light per room
    const stick = new THREE.MeshLambertMaterial({ color: 0x5a3a1a });
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xffb030 });
    this.flames = [];
    for (const r of g.rooms) {
      const spots = [r.x + 2, r.x + r.w - 3];
      for (const x of spots) {
        if (g.floor(x, r.z - 1)) continue;
        const t = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.45, 0.12), stick);
        t.position.set(x + 0.5, 1.5, r.z + 0.08);
        t.rotation.x = 0.35;
        const f = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.2, 0.18), flameMat);
        f.position.set(x + 0.5, 1.82, r.z + 0.16);
        s.add(t, f);
        this.flames.push(f);
      }
      const light = new THREE.PointLight(r.boss ? 0xc070ff : 0xffa040, r.boss ? 60 : 35, Math.max(r.w, r.h) * 0.9, 1.4);
      light.position.set(r.x + r.w / 2, 3.2, r.z + r.h / 3);
      s.add(light);
      r.light = light;
    }

    // Boss room: a red carpet up to a throne
    const boss = g.rooms.find((r) => r.boss);
    if (boss) {
      const carpet = new THREE.Mesh(new THREE.BoxGeometry(boss.w - 6, 0.04, 3), new THREE.MeshLambertMaterial({ color: 0x8a1a2a }));
      carpet.position.set(boss.x + boss.w / 2, 0.02, boss.z + boss.h / 2);
      s.add(carpet);
      const gold = new THREE.MeshLambertMaterial({ color: 0xd8a020 });
      const dark = new THREE.MeshLambertMaterial({ color: 0x3a2a40 });
      const throne = new THREE.Group();
      const add = (w, h, d, x, y, z, m) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); throne.add(b); };
      add(2.2, 0.6, 2, 0, 0.3, 0, dark);
      add(2.2, 3.2, 0.4, 0.9, 1.6, 0, dark);
      add(0.3, 3.6, 0.3, 0.9, 1.8, -1, gold);
      add(0.3, 3.6, 0.3, 0.9, 1.8, 1, gold);
      throne.position.set(boss.x + boss.w - 2.5, 0, boss.z + boss.h / 2);
      s.add(throne);
    }

    // Gates: iron bars in each room's doorways (they sink into the floor when open)
    const iron = new THREE.MeshLambertMaterial({ color: 0x55525e });
    const barGeo = new THREE.BoxGeometry(0.1, 2.2, 0.1);
    const railGeo = new THREE.BoxGeometry(1, 0.12, 0.12);
    this.gates = g.rooms.map((r) => {
      const grp = new THREE.Group();
      for (const [x, z] of r.gates) {
        const across = g.floor(x - 1, z) && g.floor(x + 1, z) ? 'x' : 'z';
        for (let i = 0; i < 4; i++) {
          const b = new THREE.Mesh(barGeo, iron);
          const o = (i + 0.5) / 4;
          b.position.set(across === 'z' ? x + 0.5 : x + o, 1.1, across === 'z' ? z + o : z + 0.5);
          grp.add(b);
        }
        for (const y of [0.4, 1.8]) {
          const rail = new THREE.Mesh(railGeo, iron);
          rail.position.set(x + 0.5, y, z + 0.5);
          if (across === 'z') rail.rotation.y = Math.PI / 2;
          grp.add(rail);
        }
      }
      grp.position.y = -2.4;
      grp.visible = false;
      s.add(grp);
      return grp;
    });

    // Chests
    const wood = new THREE.MeshLambertMaterial({ color: 0x8a5a2a });
    const band = new THREE.MeshLambertMaterial({ color: 0x3a3a3a });
    const lock = new THREE.MeshLambertMaterial({ color: 0xe0b030 });
    this.chestMeshes = g.chests.map((c) => {
      const grp = new THREE.Group();
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.5, 0.65), wood);
      base.position.y = 0.25;
      const lidPivot = new THREE.Group();
      lidPivot.position.set(0, 0.5, -0.325);
      const lid = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.25, 0.67), wood);
      lid.position.set(0, 0.125, 0.325);
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.27, 0.08), band);
      strap.position.set(0, 0.125, 0.325);
      const lk = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.18, 0.06), lock);
      lk.position.set(0, 0.0, 0.67);
      lidPivot.add(lid, strap, lk);
      grp.add(base, lidPivot);
      grp.position.set(c.x, 0, c.z);
      // Glow so you notice it
      const glow = new THREE.Mesh(new THREE.CircleGeometry(0.9, 20).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0xffd040, transparent: true, opacity: 0.25, depthWrite: false }));
      glow.position.y = 0.02;
      grp.add(glow);
      s.add(grp);
      return { grp, lidPivot, glow };
    });
  }

  // ---------------------------------------------------------------- figures
  // A box part: w,h,d with its top at the pivot (so it hangs down from it).
  static box(w, h, d, mat, y = -h / 2) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.y = y;
    return m;
  }

  // Weapons are built pointing along -y from the hand.
  weaponMesh(id) {
    const grp = new THREE.Group();
    const L = (c) => new THREE.MeshLambertMaterial({ color: c });
    const steel = L(0xd8dde6), wood = L(0x7a4a22), gold = L(0xd8a020), darkSteel = L(0x7a808c);
    const b = (w, h, d, m, x, y, z) => { const p = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); p.position.set(x, y, z); grp.add(p); return p; };
    switch (id) {
      case 'sword':
        b(0.06, 0.18, 0.06, wood, 0, 0.02, 0); b(0.28, 0.06, 0.08, gold, 0, -0.08, 0); b(0.1, 0.75, 0.04, steel, 0, -0.48, 0);
        break;
      case 'axe':
        b(0.07, 0.95, 0.07, wood, 0, -0.35, 0); b(0.06, 0.34, 0.36, darkSteel, 0, -0.7, 0.16); b(0.07, 0.3, 0.06, steel, 0, -0.7, 0.36);
        break;
      case 'spear':
        b(0.06, 1.7, 0.06, wood, 0, -0.55, 0); b(0.12, 0.3, 0.04, steel, 0, -1.52, 0); b(0.14, 0.06, 0.06, gold, 0, -1.36, 0);
        break;
      case 'daggers':
        b(0.05, 0.12, 0.05, wood, 0, 0, 0); b(0.16, 0.04, 0.05, gold, 0, -0.07, 0); b(0.07, 0.36, 0.03, steel, 0, -0.27, 0);
        break;
      case 'hammer':
        b(0.08, 1.05, 0.08, wood, 0, -0.4, 0); b(0.34, 0.34, 0.6, darkSteel, 0, -0.9, 0); b(0.36, 0.08, 0.62, gold, 0, -0.9, 0);
        break;
      case 'bow': case 'triple': {
        const c = id === 'triple' ? L(0x5a8ad0) : wood;
        b(0.06, 0.4, 0.06, c, 0, -0.1, 0.08); b(0.06, 0.4, 0.06, c, 0, 0.25, 0.02); b(0.06, 0.4, 0.06, c, 0, -0.45, 0.02);
        b(0.02, 0.9, 0.02, L(0xeeeeee), 0, -0.1, -0.06);
        break;
      }
      case 'crossbow':
        b(0.1, 0.1, 0.7, wood, 0, -0.05, 0.1); b(0.8, 0.06, 0.06, darkSteel, 0, -0.05, 0.38);
        break;
      default:
        break;
    }
    return grp;
  }

  // Humanoid: heroes, zombies, skeletons and the Bone King.
  buildHumanoid({ skin, shirt, pants, thin = false, scale = 1, hair = null }) {
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);
    const mats = [];
    const L = (c) => { const m = new THREE.MeshLambertMaterial({ color: c }); mats.push(m); return m; };
    const mSkin = L(skin), mShirt = L(shirt), mPants = L(pants);
    const limb = thin ? 0.1 : 0.2;
    const legs = [-1, 1].map((s) => {
      const p = new THREE.Group();
      p.position.set(s * 0.12, 0.6, 0);
      p.add(DungeonScene.box(limb, 0.6, limb, mPants));
      body.add(p);
      return p;
    });
    const torso = DungeonScene.box(0.46, 0.58, 0.26, mShirt, 0.6 + 0.29);
    body.add(torso);
    const arms = [-1, 1].map((s) => {
      const p = new THREE.Group();
      p.position.set(s * (0.23 + limb / 2), 1.14, 0);
      p.add(DungeonScene.box(limb, 0.55, limb, thin ? mSkin : mShirt));
      if (!thin) { const hand = DungeonScene.box(limb * 0.96, 0.12, limb * 0.96, mSkin, -0.5); p.add(hand); }
      body.add(p);
      return p;
    });
    const head = new THREE.Group();
    head.position.y = 1.18;
    head.add(DungeonScene.box(0.4, 0.4, 0.4, mSkin, 0.2));
    if (hair != null) { const hm = L(hair); head.add(DungeonScene.box(0.42, 0.12, 0.42, hm, 0.36)); head.add(DungeonScene.box(0.42, 0.25, 0.08, hm, 0.27)).position.z = -0.18; }
    body.add(head);
    root.scale.setScalar(scale);
    // Hand anchor for weapons: the right arm's hand
    const hand = new THREE.Group();
    hand.position.y = -0.52;
    arms[1].add(hand);
    const offHand = new THREE.Group();
    offHand.position.y = -0.52;
    arms[0].add(offHand);
    return { root, body, legs, arms, head, torso, hand, offHand, mats, eyes: [] };
  }

  addEyes(fig, color, y = 0.24, glow = false) {
    const m = glow ? new THREE.MeshBasicMaterial({ color }) : new THREE.MeshLambertMaterial({ color });
    for (const s of [-1, 1]) {
      const e = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.02), m);
      e.position.set(s * 0.09, y, 0.205);
      fig.head.add(e);
    }
  }

  buildFigure(e) {
    let fig;
    if (e.kind === 'hero') {
      fig = this.buildHumanoid({ skin: 0xe0ac69, shirt: e.color, pants: 0x3a3048, hair: e.slot === 1 ? 0xd8b040 : 0x3a2210 });
      this.addEyes(fig, 0x222244);
      // Shoulder pads and a belt in metal
      const metal = new THREE.MeshLambertMaterial({ color: 0xa0a4b0 });
      fig.mats.push(metal);
      for (const arm of fig.arms) arm.add(DungeonScene.box(0.26, 0.12, 0.28, metal, 0.02));
      fig.body.add(DungeonScene.box(0.48, 0.08, 0.28, metal, 0.64));
      fig.weaponId = null;
      fig.bowId = null;
      fig.back = new THREE.Group();
      fig.back.position.set(0, 1.0, -0.17);
      fig.back.rotation.z = 0.6;
      fig.body.add(fig.back);
    } else if (e.kind === 'zombie') {
      fig = this.buildHumanoid({ skin: 0x5a9a4a, shirt: 0x2a8a8a, pants: 0x34348a });
      this.addEyes(fig, 0x101010);
      fig.armsOut = true;
    } else if (e.kind === 'skeleton') {
      fig = this.buildHumanoid({ skin: 0xd8d8d0, shirt: 0xc8c8c0, pants: 0xc8c8c0, thin: true });
      this.addEyes(fig, 0x101010);
      fig.hand.add(this.weaponMesh('bow'));
      fig.hand.children[0].rotation.x = Math.PI / 2;
    } else if (e.kind === 'boneking') {
      fig = this.buildHumanoid({ skin: 0xe8e4d8, shirt: 0x5a2a8a, pants: 0x3a1a5a, thin: false, scale: 2.1 });
      this.addEyes(fig, 0xc060ff, 0.24, true);
      const gold = new THREE.MeshLambertMaterial({ color: 0xe0b020 });
      fig.mats.push(gold);
      // Crown
      fig.head.add(DungeonScene.box(0.46, 0.1, 0.46, gold, 0.45));
      for (const [x, z] of [[-0.18, 0.18], [0.18, 0.18], [-0.18, -0.18], [0.18, -0.18], [0, 0.2]]) { const p = DungeonScene.box(0.08, 0.14, 0.08, gold, 0.55); p.position.x = x; p.position.z = z; fig.head.add(p); }
      // Robe and staff
      fig.body.add(DungeonScene.box(0.56, 0.55, 0.34, fig.mats[1], 0.62));
      const staff = new THREE.Group();
      staff.add(DungeonScene.box(0.07, 1.6, 0.07, new THREE.MeshLambertMaterial({ color: 0x4a3a2a }), -0.3));
      const orb = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), new THREE.MeshBasicMaterial({ color: 0xc060ff }));
      orb.position.y = 0.55;
      staff.add(orb);
      fig.orb = orb;
      fig.offHand.add(staff);
    } else if (e.kind === 'spider') {
      fig = this.buildSpider();
    } else if (e.kind === 'slime' || e.kind === 'slimelet') {
      fig = this.buildSlime(e.r);
    } else if (e.kind === 'blastbug') {
      fig = this.buildBug();
    }
    // Blob shadow
    const sh = new THREE.Mesh(new THREE.CircleGeometry(e.r * 1.1, 16).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }));
    sh.position.y = 0.015;
    fig.shadow = sh;
    this.scene.add(sh);
    fig.root.rotation.order = 'YXZ';
    this.scene.add(fig.root);
    fig.kind = e.kind;
    return fig;
  }

  buildSpider() {
    const root = new THREE.Group(), body = new THREE.Group();
    root.add(body);
    const dark = new THREE.MeshLambertMaterial({ color: 0x2a2626 }), mid = new THREE.MeshLambertMaterial({ color: 0x3e3434 });
    const red = new THREE.MeshBasicMaterial({ color: 0xff2020 });
    const abd = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.45, 0.7), dark); abd.position.set(0, 0.45, -0.35);
    const thorax = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.35, 0.4), mid); thorax.position.set(0, 0.4, 0.15);
    const head = new THREE.Group(); head.position.set(0, 0.42, 0.42);
    head.add(new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.32, 0.3), dark));
    for (const [x, y] of [[-0.1, 0.05], [0.1, 0.05], [-0.15, -0.05], [0.15, -0.05]]) { const e = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.02), red); e.position.set(x, y, 0.16); head.add(e); }
    body.add(abd, thorax, head);
    const legs = [];
    for (let i = 0; i < 8; i++) {
      const s = i < 4 ? -1 : 1, k = i % 4;
      const p = new THREE.Group();
      p.position.set(s * 0.2, 0.42, 0.3 - k * 0.15);
      p.rotation.y = s * (0.5 - k * 0.33) + (s < 0 ? Math.PI : 0);
      const seg = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.07, 0.07), dark);
      seg.position.x = -0.35 * -1;
      seg.rotation.z = -0.5;
      p.add(seg);
      body.add(p);
      legs.push(p);
    }
    return { root, body, legs, arms: [], head, mats: [dark, mid], spider: true };
  }

  buildSlime(r) {
    const root = new THREE.Group(), body = new THREE.Group();
    root.add(body);
    const s = r * 1.9;
    const outer = new THREE.MeshLambertMaterial({ color: 0x6ad050, transparent: true, opacity: 0.62 });
    const inner = new THREE.MeshLambertMaterial({ color: 0x3a9a30 });
    const cube = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), outer); cube.position.y = s / 2;
    const core = new THREE.Mesh(new THREE.BoxGeometry(s * 0.5, s * 0.5, s * 0.5), inner); core.position.y = s / 2;
    const eyeM = new THREE.MeshLambertMaterial({ color: 0x102010 });
    const head = new THREE.Group(); head.position.y = s * 0.62;
    for (const x of [-1, 1]) { const e = new THREE.Mesh(new THREE.BoxGeometry(s * 0.14, s * 0.14, 0.02), eyeM); e.position.set(x * s * 0.2, 0, s / 2 + 0.01); head.add(e); }
    body.add(cube, core, head);
    return { root, body, legs: [], arms: [], head, mats: [outer, inner], slime: true, size: s };
  }

  buildBug() {
    const root = new THREE.Group(), body = new THREE.Group();
    root.add(body);
    const shell = new THREE.MeshLambertMaterial({ color: 0x3a2a1a });
    const glow = new THREE.MeshBasicMaterial({ color: 0xff7020 });
    const sh = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.36, 0.8), shell); sh.position.y = 0.32;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.06, 0.82), glow); stripe.position.y = 0.4;
    const stripe2 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.38, 0.82), glow); stripe2.position.y = 0.33;
    const head = new THREE.Group(); head.position.set(0, 0.28, 0.48);
    head.add(new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.24, 0.2), shell));
    for (const x of [-1, 1]) { const e = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.02), glow); e.position.set(x * 0.09, 0.03, 0.11); head.add(e); }
    body.add(sh, stripe, stripe2, head);
    const legs = [];
    for (let i = 0; i < 6; i++) {
      const s = i < 3 ? -1 : 1, k = i % 3;
      const p = new THREE.Group();
      p.position.set(s * 0.3, 0.2, 0.25 - k * 0.25);
      const seg = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.06), shell);
      seg.position.x = s * 0.12; seg.rotation.z = s * -0.6;
      p.add(seg); body.add(p); legs.push(p);
    }
    return { root, body, legs, arms: [], head, mats: [shell], bug: true, glow };
  }

  setHeroGear(fig, h) {
    if (fig.weaponId !== h.melee) {
      fig.hand.clear();
      fig.offHand.clear();
      // The blade carries on from the arm, tipped up a little
      const w = this.weaponMesh(h.melee);
      w.rotation.x = -0.7;
      fig.hand.add(w);
      if (h.melee === 'daggers') { const w2 = this.weaponMesh('daggers'); w2.rotation.x = -0.7; fig.offHand.add(w2); }
      fig.weaponId = h.melee;
      if (fig.bowHeld) fig.bowHeld = null; // offHand was cleared
    }
    if (fig.bowId !== h.ranged) {
      fig.back.clear();
      fig.back.add(this.weaponMesh(h.ranged));
      fig.bowId = h.ranged;
    }
  }

  // ---------------------------------------------------------------- effects
  buildFx() {
    // Particles: a pool of little cubes
    this.parts = [];
    const geo = new THREE.BoxGeometry(1, 1, 1);
    this.partMesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff }), 600);
    this.partMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.partMesh.setColorAt(0, new THREE.Color(0xffffff)); // make the color buffer up front
    this.partMesh.count = 0;
    this.partMesh.frustumCulled = false;
    this.scene.add(this.partMesh);
    // Swing trails
    this.slashes = [];
    // Shot shapes
    this.shotGeo = {
      arrow: new THREE.BoxGeometry(0.06, 0.06, 0.6),
      bolt: new THREE.BoxGeometry(0.09, 0.09, 0.55),
      bone: new THREE.BoxGeometry(0.22, 0.22, 0.22),
    };
    this.shotMat = {
      arrow: new THREE.MeshLambertMaterial({ color: 0xe8e0c8 }),
      bolt: new THREE.MeshLambertMaterial({ color: 0x9aa4b0 }),
      bone: new THREE.MeshBasicMaterial({ color: 0xd080ff }),
    };
  }

  burst(at, color, n = 10, { speed = 3, up = 3, size = 0.12, life = 0.7, y = 0.6 } = {}) {
    for (let i = 0; i < n && this.parts.length < 600; i++) {
      const a = Math.random() * Math.PI * 2, s = rand(0.3, 1) * speed;
      this.parts.push({ x: at.x, y: at.y ?? y, z: at.z, vx: Math.cos(a) * s, vy: rand(0.4, 1) * up, vz: Math.sin(a) * s,
        size: size * rand(0.7, 1.3), life: life * rand(0.7, 1.2), t: 0, color: new THREE.Color(color) });
    }
  }

  slash(h, weapon, big) {
    const reach = { sword: 1.7, axe: 1.8, spear: 2.8, daggers: 1.4, hammer: 2.1 }[weapon] || 1.6;
    const arc = { sword: 1.9, axe: 2.6, spear: 0.4, daggers: 1.2, hammer: Math.PI * 2 }[weapon] || 1.6;
    if (this.slashes.length > 12) return;
    const geo = new THREE.RingGeometry(reach * 0.72, reach, 24, 1, -arc / 2, arc).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ color: big ? 0xffe070 : 0xffffff, transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(h.x, 0.7, h.z);
    m.rotation.y = -h.face;
    if (weapon === 'hammer') m.position.y = 0.08;
    this.scene.add(m);
    // Sword and axe trails draw in behind the blade, in the direction of the swing
    // (see poseSlash): the forehand and the chop start on the sword-arm side
    // (the ring's far end), the backhand starts on the other side.
    const sweep = weapon === 'sword' || weapon === 'axe' ? (h.combo === 2 ? 1 : -1) : 0;
    if (sweep) { m.position.y = h.combo === 0 ? 0.9 : 0.75; geo.setDrawRange(0, 0); }
    this.slashes.push({ m, t: 0, life: weapon === 'hammer' ? 0.35 : sweep ? 0.26 : 0.16, sweep, total: geo.index.count });
  }

  effect(e) {
    switch (e.type) {
      case 'hit': {
        const m = e.target;
        this.burst({ x: m.x, z: m.z, y: m.def.boss ? 1.6 : 0.7 }, m.kind === 'skeleton' || m.kind === 'boneking' ? 0xeeeedd : m.kind.startsWith('slime') ? 0x70e050 : 0xd03030, 6, { speed: 2.5 });
        break;
      }
      case 'heroHit': this.burst({ x: e.hero.x, z: e.hero.z, y: 0.9 }, 0xff3030, 8, { speed: 2.5 }); this.shake = Math.max(this.shake, 0.25); break;
      case 'kill': {
        const m = e.mob;
        const c = { zombie: 0x5a9a4a, skeleton: 0xe8e8e0, spider: 0x2a2626, slime: 0x6ad050, slimelet: 0x6ad050, blastbug: 0xff7020, boneking: 0xc060ff }[m.kind] || 0xffffff;
        this.burst({ x: m.x, z: m.z, y: 0.5 }, c, m.def.boss ? 80 : 16, { speed: m.def.boss ? 6 : 3, up: 4, size: m.def.boss ? 0.25 : 0.14, life: 1 });
        this.burst({ x: m.x, z: m.z, y: 0.5 }, 0xcccccc, 8, { speed: 1, up: 2, size: 0.3, life: 0.8 });
        break;
      }
      case 'explode':
        this.burst({ x: e.at.x, z: e.at.z, y: 0.4 }, 0xff8020, 40, { speed: 7, up: 5, size: 0.22, life: 0.8 });
        this.burst({ x: e.at.x, z: e.at.z, y: 0.4 }, 0x333333, 25, { speed: 3, up: 3, size: 0.4, life: 1.2 });
        this.shake = Math.max(this.shake, 0.7);
        break;
      case 'slam':
        this.burst({ x: e.at.x, z: e.at.z, y: 0.2 }, 0xc060ff, 40, { speed: 7, up: 2.5, size: 0.2, life: 0.7 });
        this.shake = Math.max(this.shake, 0.9);
        break;
      case 'swing': this.slash(e.hero, e.weapon, e.big); if (e.weapon === 'hammer') this.shake = Math.max(this.shake, 0.2); break;
      case 'spawn': this.burst({ x: e.mob.x, z: e.mob.z, y: 0.1 }, e.mob.def.boss ? 0xc060ff : 0x55505a, e.mob.def.boss ? 40 : 12, { speed: 1.5, up: 2.5, size: 0.18 }); break;
      case 'potion': this.burst({ x: e.hero.x, z: e.hero.z, y: 1 }, 0xff4060, 20, { speed: 1.5, up: 3, size: 0.12 }); break;
      case 'respawn': this.burst({ x: e.hero.x, z: e.hero.z, y: 0.5 }, 0xffffff, 24, { speed: 2, up: 4 }); break;
      case 'chest': this.burst({ x: e.chest.x, z: e.chest.z, y: 0.6 }, 0xffd040, 24, { speed: 2.5, up: 4 }); break;
      case 'collect': if (e.item.type === 'gem') this.burst({ x: e.item.x, z: e.item.z, y: 0.5 }, 0x40e0d0, 5, { speed: 1, up: 2, size: 0.08 }); break;
      case 'shotWall': this.burst({ x: e.shot.x, z: e.shot.z, y: 0.7 }, e.shot.kind === 'bone' ? 0xc060ff : 0xaaaaaa, 4, { speed: 1.5, up: 1.5, size: 0.08 }); break;
      case 'bossDown': this.shake = 1.2; break;
      default: break;
    }
  }

  // ---------------------------------------------------------------- frame
  layout() {
    const w = window.innerWidth, h = window.innerHeight;
    this.views[0].rect = { x: 0, y: 0, w, h };
    if (this.camera.aspect !== w / h) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  }

  // Where a world point lands on screen (CSS pixels).
  project(p) {
    const q = v(p.x, p.y ?? 0, p.z).project(this.camera);
    return { x: (q.x * 0.5 + 0.5) * window.innerWidth, y: (-q.y * 0.5 + 0.5) * window.innerHeight, behind: q.z > 1 };
  }

  render(dt) {
    this.time += dt;
    const g = this.g, t = this.time;
    this.layout();

    // Figures: create for new entities, pose, remove for gone ones
    const seen = new Set();
    for (const e of [...g.heroes, ...g.mobs]) {
      seen.add(e.id);
      let fig = this.figures.get(e.id);
      if (!fig) { fig = this.buildFigure(e); this.figures.set(e.id, fig); }
      this.pose(fig, e, dt);
    }
    for (const [id, fig] of this.figures) {
      if (seen.has(id)) continue;
      this.scene.remove(fig.root, fig.shadow);
      fig.root.traverse((o) => o.geometry && o.geometry.dispose());
      this.figures.delete(id);
    }

    // Gates rise and sink
    g.rooms.forEach((r, i) => {
      const grp = this.gates[i];
      const target = r.gatesShut ? 0 : -2.4;
      grp.position.y += (target - grp.position.y) * Math.min(1, dt * 6);
      grp.visible = grp.position.y > -2.35;
    });
    // Chests
    g.chests.forEach((c, i) => {
      const cm = this.chestMeshes[i];
      const goal = c.open ? -1.9 : 0;
      cm.lidPivot.rotation.x += (goal - cm.lidPivot.rotation.x) * Math.min(1, dt * 8);
      cm.glow.visible = !c.open;
      cm.glow.material.opacity = 0.18 + Math.sin(t * 3) * 0.08;
    });
    // Flickering torches
    this.flames.forEach((f, i) => { f.scale.y = 0.8 + Math.sin(t * 13 + i * 2.1) * 0.25; });
    for (const r of g.rooms) if (r.light) r.light.intensity = (r.boss ? 60 : 35) * (0.9 + Math.sin(t * 9 + r.index) * 0.06);

    this.drawShots();
    this.drawItems(dt);
    this.drawBlasts();
    this.drawParticles(dt);
    for (const s of this.slashes) {
      s.t += dt;
      const k = Math.min(1, s.t / s.life);
      if (s.sweep) {
        // Reveal the arc over the strike (about the first half), then fade it out.
        const reveal = 1 - (1 - Math.min(1, k / 0.45)) ** 3;
        const n = Math.round(reveal * s.total / 6) * 6; // whole segments (6 indices each)
        s.m.geometry.setDrawRange(s.sweep > 0 ? 0 : s.total - n, n);
        s.m.material.opacity = 0.5 * (k < 0.45 ? 1 : 1 - (k - 0.45) / 0.55);
      } else {
        s.m.material.opacity = 0.4 * (1 - k);
        if (s.m.position.y < 0.1) s.m.scale.setScalar(0.5 + k);
      }
    }
    for (const s of this.slashes.filter((x) => x.t >= x.life)) { this.scene.remove(s.m); s.m.geometry.dispose(); s.m.material.dispose(); }
    this.slashes = this.slashes.filter((x) => x.t < x.life);

    // Camera: follow the heroes (the middle of both in 2-player mode)
    const live = g.heroes.filter((h) => h.alive);
    const follow = live.length ? live : g.heroes;
    let cx = 0, cz = 0;
    for (const h of follow) { cx += h.x; cz += h.z; }
    cx /= follow.length; cz /= follow.length;
    let spread = 0;
    for (const h of follow) spread = Math.max(spread, Math.hypot(h.x - cx, h.z - cz));
    const k = dt > 0 ? 1 - Math.exp(-5 * dt) : 1;
    this.camTarget.lerp(v(cx, 0, cz), k);
    const zoom = 1 + Math.max(0, spread - 4) * 0.06;
    const cam = this.camera;
    cam.position.copy(this.camTarget).addScaledVector(CAM_OFFSET, zoom);
    if (this.shake > 0.01) {
      cam.position.add(v(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(this.shake * 0.3));
      this.shake *= Math.exp(-7 * dt);
    }
    cam.lookAt(this.camTarget.x, 0.6, this.camTarget.z - 0.4);
    this.heroLight.position.set(this.camTarget.x, 3.5, this.camTarget.z + 1);

    const gl = this.gl;
    gl.setViewport(0, 0, window.innerWidth, window.innerHeight);
    gl.render(this.scene, cam);
  }

  pose(fig, e, dt) {
    const t = this.time;
    fig.root.position.set(e.x, 0, e.z);
    fig.shadow.position.set(e.x, 0.015, e.z);
    const yaw = Math.PI / 2 - e.face;
    // Smoothly turn
    let d = yaw - fig.root.rotation.y;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    fig.root.rotation.y += d * Math.min(1, dt * 18);
    fig.root.rotation.x = 0;
    fig.root.rotation.z = 0;
    const flash = e.hurtT > 0 ? 0.6 : 0;
    const isHero = e.kind === 'hero';
    if (isHero) this.setHeroGear(fig, e);

    // Hurt flash (red-white) and blinking while safe after respawning
    for (const m of fig.mats) if (m.emissive) m.emissive.setRGB(flash, flash * 0.3, flash * 0.3);
    fig.root.visible = !(isHero && e.alive && e.safeT > 1 && Math.sin(t * 30) > 0.3);

    // Dead: topple and sink away
    const dead = !e.alive;
    if (dead) {
      const k = Math.min(1, e.deadT / 0.4);
      fig.root.rotation.x = -k * Math.PI / 2 * (fig.slime || fig.spider || fig.bug ? 0 : 1);
      fig.root.position.y = -Math.max(0, e.deadT - 0.6) * 1.2;
      if (fig.slime) fig.body.scale.set(1 + k * 0.4, 1 - k * 0.8, 1 + k * 0.4);
      if (fig.spider || fig.bug) fig.body.scale.y = 1 - k * 0.6;
      fig.shadow.visible = e.deadT < 0.8;
      if (isHero) fig.root.position.y = 0;
      return;
    }
    fig.shadow.visible = true;
    fig.body.scale.set(1, 1, 1);

    // Spawning: rise out of the floor
    if (e.state === 'spawn') {
      const k = Math.min(1, Math.max(0, (e.stateT - Math.max(0, e.spawnDelay || 0)) / 0.9));
      fig.root.position.y = -(1 - k) * 1.6 * (e.def.boss ? 2 : 1);
      if (k <= 0) { fig.root.visible = false; fig.shadow.visible = false; }
    }

    const swing = Math.sin(e.walk * 2.2) * (e.moving ? 0.8 : 0);
    if (fig.slime) {
      const hop = e.moving ? Math.max(0, Math.sin(this.g.time * 6 + e.id)) : 0;
      fig.root.position.y += hop * 0.5;
      const sq = e.state === 'windup' ? 1 - Math.min(1, e.stateT / e.def.windup) * 0.3 : 1 - hop * 0.15;
      fig.body.scale.set(1 + (1 - sq) * 0.5, sq, 1 + (1 - sq) * 0.5);
      return;
    }
    if (fig.spider || fig.bug) {
      fig.legs.forEach((l, i) => { l.rotation.x = Math.sin(e.walk * 3 + i * 1.3) * (e.moving || e.state === 'lunge' ? 0.5 : 0.05); });
      if (fig.spider) fig.body.rotation.x = e.state === 'windup' ? -0.35 : e.state === 'lunge' ? 0.15 : 0;
      if (fig.bug) {
        // Swells and flashes while the fuse burns
        const fuse = e.state === 'windup' ? Math.min(1, e.stateT / e.def.windup) : 0;
        const s = 1 + fuse * 0.35 + (fuse > 0 ? Math.sin(t * (20 + fuse * 30)) * 0.05 : 0);
        fig.body.scale.set(s, s, s);
        const on = fuse > 0 && Math.sin(t * (12 + fuse * 40)) > 0;
        fig.mats[0].emissive.setRGB(on ? 0.9 : flash, on ? 0.9 : flash * 0.3, on ? 0.9 : flash * 0.3);
        fig.glow.color.setHex(on ? 0xffffff : 0xff7020);
      }
      return;
    }

    // Humanoids: walk cycle
    fig.legs[0].rotation.x = swing;
    fig.legs[1].rotation.x = -swing;
    fig.arms[0].rotation.set(-swing * 0.7, 0, 0);
    fig.arms[1].rotation.set(swing * 0.7, 0, 0);
    fig.body.rotation.set(0, 0, 0);
    fig.body.position.set(0, 0, 0);

    if (fig.armsOut) { // zombie
      const reach = e.state === 'windup' ? -2.1 - Math.min(1, e.stateT / e.def.windup) * 0.5 : e.state === 'recover' ? -1.2 : -1.5;
      fig.arms[0].rotation.x = reach + swing * 0.15;
      fig.arms[1].rotation.x = reach - swing * 0.15;
    }
    if (e.kind === 'skeleton') {
      if (e.state === 'windup' || e.state === 'chase') {
        const aim = e.state === 'windup';
        fig.arms[1].rotation.x = aim ? -Math.PI / 2 : swing * 0.5;
        fig.arms[0].rotation.x = aim ? -Math.PI / 2 : -swing * 0.5;
        if (aim) { fig.arms[0].rotation.y = -0.4; fig.arms[0].position.z = -Math.min(1, e.stateT / e.def.windup) * 0.15; }
        else { fig.arms[0].rotation.y = 0; fig.arms[0].position.z = 0; }
      }
    }
    if (e.kind === 'boneking') {
      fig.orb.material.color.setHSL(0.78, 1, 0.55 + Math.sin(t * 5) * 0.15);
      if (e.state === 'slam') {
        const k = Math.min(1, e.stateT / (e.def.windup * (e.phase2 ? 0.7 : 1)));
        fig.arms[0].rotation.x = -Math.PI * 0.95 * k;
        fig.arms[1].rotation.x = -Math.PI * 0.95 * k;
        fig.body.rotation.x = -0.2 * k;
      } else if (e.state === 'recover' && e.stateT < 0.3) {
        fig.arms[0].rotation.x = -0.6; fig.arms[1].rotation.x = -0.6; fig.body.rotation.x = 0.3;
      } else if (e.state === 'volley' || e.state === 'summon') {
        fig.arms[0].rotation.x = -Math.PI * 0.85 + Math.sin(t * 8) * 0.1;
        fig.arms[1].rotation.x = e.state === 'summon' ? -Math.PI * 0.85 : -Math.PI / 2;
        fig.body.position.y = e.state === 'summon' ? Math.sin(t * 10) * 0.03 : 0;
      }
    }

    if (isHero) {
      const w = e.melee;
      // Melee swing: arm sweeps across (or stabs / smashes)
      if (e.swingT > 0) {
        const dur = Math.min(0.3, ({ sword: 0.38, axe: 0.62, spear: 0.45, daggers: 0.18, hammer: 0.95 }[w] || 0.4) * 0.85);
        const k = 1 - e.swingT / dur;
        const right = fig.arms[1], left = fig.arms[0];
        if (w === 'spear') { right.rotation.set(-Math.PI / 2, 0, 0); right.position.z = Math.sin(k * Math.PI) * 0.45; }
        else if (w === 'hammer') { right.rotation.set(-Math.PI * (1 - k) - 0.6 * k, 0, 0); left.rotation.set(right.rotation.x, 0, 0); fig.body.rotation.x = 0.25 * k; }
        else if (w === 'daggers') { const arm = e.combo % 2 ? left : right; arm.rotation.set(-Math.PI / 2, 0, 0); arm.position.z = Math.sin(k * Math.PI) * 0.25; }
        else this.poseSlash(fig, e, k, w);
      } else { fig.arms[1].position.z = 0; fig.arms[0].position.z = 0; fig.hand.rotation.set(0, 0, 0); }
      // Shooting: hold the bow out with the left hand
      if (e.shootT > 0) {
        fig.arms[0].rotation.set(-Math.PI / 2, 0, 0);
        fig.arms[1].rotation.set(-Math.PI / 2, 0.5, 0);
        fig.back.visible = false;
        if (!fig.bowHeld || fig.bowHeld.userData.id !== e.ranged) {
          if (fig.bowHeld) fig.offHand.remove(fig.bowHeld);
          fig.bowHeld = this.weaponMesh(e.ranged);
          fig.bowHeld.userData.id = e.ranged;
          fig.bowHeld.rotation.x = Math.PI / 2;
          fig.offHand.add(fig.bowHeld);
        }
        fig.bowHeld.visible = true;
      } else {
        fig.back.visible = true;
        if (fig.bowHeld) fig.bowHeld.visible = false;
      }
      // Dodge roll: tuck and spin forward
      if (e.rollT > 0) {
        const k = 1 - e.rollT / 0.35;
        fig.root.rotation.x = k * Math.PI * 2;
        fig.root.position.y = 0.35 * Math.sin(k * Math.PI);
      }
      // Otherwise the weapon is held ready in front
      if (e.swingT <= 0 && e.shootT <= 0) fig.arms[1].rotation.x = -0.6 + swing * 0.2 + Math.sin(t * 2) * 0.04;
    }
  }

  // Sword and axe: a three-hit combo (game/dungeon.js counts h.combo 1, 2, 0).
  //   1: forehand slash, from the sword-arm side across the body
  //   2: backhand slash, back the other way
  //   0: the big third hit, an overhead chop
  // Each swing has a short wind-up (coil the body, cock the wrist), a fast strike
  // that slows into a follow-through, then eases back to the ready pose.
  // Arms use rotation order YXZ: x raises the arm forward, then y sweeps it
  // sideways, so the arm itself travels across instead of spinning on its axis.
  poseSlash(fig, e, k, w) {
    const heavy = w === 'axe';
    const WIND = heavy ? 0.22 : 0.15, STRIKE = heavy ? 0.58 : 0.5; // where each phase ends (0..1)
    const READY = { x: -0.6, y: 0, twist: 0, lean: 0, step: 0, wx: 0, wz: 0 };
    let from, to;
    if (e.combo === 0) {
      from = { x: -2.85, y: 0.2, twist: 0.2, lean: -0.15, step: -0.05, wx: 0.7, wz: 0 };
      to = { x: -0.3, y: -0.05, twist: -0.05, lean: 0.35, step: 0.16, wx: -0.5, wz: 0 };
    } else {
      const s = e.combo === 1 ? 1 : -1; // 1: start on the sword-arm side
      from = { x: -1.95, y: s * 1.55, twist: s * 0.6, lean: -0.05, step: -0.03, wx: 0, wz: s * 0.55 };
      to = { x: -1.2, y: -s * 1.15, twist: -s * 0.55, lean: 0.12, step: 0.1, wx: 0, wz: -s * 0.6 };
    }
    const smooth = (x) => x * x * (3 - 2 * x);
    const out = (x) => 1 - (1 - x) ** 3; // fast start, slows down: the strike, then follow-through
    let a, b, u;
    if (k < WIND) { a = READY; b = from; u = smooth(k / WIND); }
    else if (k < STRIKE) { a = from; b = to; u = out((k - WIND) / (STRIKE - WIND)); }
    else { a = to; b = READY; u = smooth((k - STRIKE) / (1 - STRIKE)); }
    const p = {};
    for (const key in READY) p[key] = a[key] + (b[key] - a[key]) * u;

    const arm = fig.arms[1], off = fig.arms[0];
    arm.rotation.order = 'YXZ';
    off.rotation.order = 'YXZ';
    arm.rotation.set(p.x, p.y, 0);
    fig.hand.rotation.set(p.wx, 0, p.wz);          // the wrist leads, then snaps the blade through
    fig.body.rotation.y = p.twist;                 // the hips and shoulders turn into it
    fig.body.rotation.x = p.lean;
    fig.body.position.z = p.step;                  // a small step in on the strike
    if (e.combo === 0 && heavy) {
      off.rotation.set(p.x * 0.9, -0.3, 0);        // two hands on the axe for the chop
    } else {
      // The free arm swings the other way for balance.
      off.rotation.set(-0.45 - Math.abs(p.twist) * 0.4, -p.twist * 0.8, 0);
    }
  }

  drawShots() {
    const g = this.g, seen = new Set();
    for (const s of g.shots) {
      seen.add(s.id);
      let m = this.shotMeshes.get(s.id);
      if (!m) { m = new THREE.Mesh(this.shotGeo[s.kind], this.shotMat[s.kind]); this.scene.add(m); this.shotMeshes.set(s.id, m); }
      m.position.set(s.x, s.kind === 'bone' ? 1.1 : 0.85, s.z);
      m.rotation.y = Math.atan2(s.vx, s.vz);
      if (s.kind === 'bone') { m.rotation.x = this.time * 12; }
    }
    for (const [id, m] of this.shotMeshes) if (!seen.has(id)) { this.scene.remove(m); this.shotMeshes.delete(id); }
  }

  itemMesh(it) {
    const grp = new THREE.Group();
    if (it.type === 'gear') {
      const w = this.weaponMesh(it.gear);
      w.rotation.z = Math.PI / 4;
      w.position.y = 0.4;
      const holder = new THREE.Group();
      holder.add(w);
      holder.position.y = 0.55;
      grp.add(holder);
      grp.userData.spin = holder;
      // A beam of light so loot stands out
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 3, 12, 1, true),
        new THREE.MeshBasicMaterial({ color: 0xffe080, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }));
      beam.position.y = 1.5;
      grp.add(beam);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.55, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd040, transparent: true, opacity: 0.6 }));
      ring.position.y = 0.03;
      grp.add(ring);
      grp.userData.gear = it.gear;
    } else if (it.type === 'gem') {
      const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.16), new THREE.MeshLambertMaterial({ color: 0x30e0c8, emissive: 0x0a5048 }));
      m.position.y = 0.35; m.scale.y = 1.4;
      grp.add(m); grp.userData.spin = m;
    } else if (it.type === 'arrows') {
      const holder = new THREE.Group();
      for (let i = 0; i < 4; i++) { const a = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.6), this.shotMat.arrow); a.position.set((i - 1.5) * 0.08, 0, 0); a.rotation.y = (i - 1.5) * 0.1; holder.add(a); }
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.08, 0.1), new THREE.MeshLambertMaterial({ color: 0x8a4a20 }));
      holder.add(band);
      holder.position.y = 0.3;
      grp.add(holder); grp.userData.spin = holder;
    } else if (it.type === 'food') {
      const holder = new THREE.Group();
      holder.add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.3), new THREE.MeshLambertMaterial({ color: 0xd02a2a })));
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.04), new THREE.MeshLambertMaterial({ color: 0x40a030 }));
      leaf.position.set(0.04, 0.2, 0);
      holder.add(leaf);
      holder.position.y = 0.35;
      grp.add(holder); grp.userData.spin = holder;
    }
    this.scene.add(grp);
    return grp;
  }

  drawItems(dt) {
    const g = this.g, seen = new Set();
    for (const it of g.items) {
      seen.add(it.id);
      let m = this.itemMeshes.get(it.id);
      if (m && it.type === 'gear' && m.userData.gear !== it.gear) { this.scene.remove(m); m = null; }
      if (!m) { m = this.itemMesh(it); this.itemMeshes.set(it.id, m); }
      m.position.set(it.x, Math.sin(this.time * 3 + it.id) * 0.06, it.z);
      if (m.userData.spin) m.userData.spin.rotation.y += dt * 2;
    }
    for (const [id, m] of this.itemMeshes) if (!seen.has(id)) { this.scene.remove(m); this.itemMeshes.delete(id); }
  }

  // Red/purple warning circles where something is about to hit the ground
  drawBlasts() {
    const g = this.g;
    while (this.blastMeshes.length < g.blasts.length) {
      const fill = new THREE.Mesh(new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0xff4020, transparent: true, opacity: 0.25, depthWrite: false }));
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 40).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0xff4020, transparent: true, opacity: 0.8, depthWrite: false }));
      const grp = new THREE.Group();
      grp.add(fill, ring);
      grp.userData = { fill, ring };
      this.scene.add(grp);
      this.blastMeshes.push(grp);
    }
    this.blastMeshes.forEach((grp, i) => {
      const b = g.blasts[i];
      grp.visible = !!b;
      if (!b) return;
      const x = b.follow ? b.follow.x : b.x, z = b.follow ? b.follow.z : b.z;
      grp.position.set(x, 0.03, z);
      grp.userData.ring.scale.setScalar(b.r);
      grp.userData.fill.scale.setScalar(b.r * Math.min(1, b.t / b.life));
      grp.userData.fill.material.color.setHex(b.color);
      grp.userData.ring.material.color.setHex(b.color);
    });
  }

  drawParticles(dt) {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = v(1, 1, 1), pos = v(0, 0, 0);
    let n = 0;
    for (const p of this.parts) {
      p.t += dt;
      p.vy -= 9 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 0.05) { p.y = 0.05; p.vy *= -0.3; p.vx *= 0.6; p.vz *= 0.6; }
      const k = 1 - p.t / p.life;
      if (k <= 0) continue;
      sc.setScalar(p.size * Math.min(1, k * 2));
      m4.compose(pos.set(p.x, p.y, p.z), q, sc);
      this.partMesh.setMatrixAt(n, m4);
      this.partMesh.setColorAt(n, p.color);
      n++;
    }
    this.parts = this.parts.filter((p) => p.t < p.life);
    this.partMesh.count = n;
    this.partMesh.instanceMatrix.needsUpdate = true;
    if (this.partMesh.instanceColor) this.partMesh.instanceColor.needsUpdate = true;
  }
}
