// Draws the Army game (game/army.js) through each sniper's eyes (2 players:
// side by side): a grassy battlefield with trees, sandbags and two bases, the
// sniper tower and its ladder, blocky soldiers and tanks, the other player's
// sniper, tracers, explosions, and your rifle in view (the scope itself is
// drawn by armyui.js). Renders through the active graphics tier's
// WebGLRenderer into its own scene, like render/dungeon.js.
// Layers: a sniper's own body (layer 1 + i) and rifle (layer 5 + i) only show
// in the views that should see them.
import * as THREE from '../../vendor/three.module.js';
import { SNIPER, TOWER, FIELD, GUNS, EYE, DOWN_TIME, aimDir, eyeOf } from '../game/army.js';

const v = (x, y, z) => new THREE.Vector3(x, y, z);
const rand = (a, b) => a + Math.random() * (b - a);
const BASE_FOV = 62;
const TEAM = [
  { cloth: 0x3c64c8, dark: 0x24408a, trim: 0x8ab0ff },  // yours (blue)
  { cloth: 0xc8463c, dark: 0x8a2a22, trim: 0xffa090 },  // theirs (red)
];
const SKINS = [0xffdbac, 0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0x5c3a1e];

function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function pixelTexture(draw, size = 16, repeat = 1) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestMipmapLinearFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  return t;
}
const speckle = (r, g, b, spread) => (c, n) => {
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const k = rand(-spread, spread);
    c.fillStyle = `rgb(${r + k | 0},${g + k | 0},${b + k * 0.6 | 0})`;
    c.fillRect(x, y, 1, 1);
  }
};

const box = (w, h, d, mat, x = 0, y = 0, z = 0) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
};

export class ArmyScene {
  constructor(tier, game) {
    this.tier = tier;
    this.gl = tier.renderer;
    this.g = game;
    this.time = 0;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x9cc8ee);
    this.scene.fog = new THREE.Fog(0x9cc8ee, 70, 190);
    // One view (camera, rifle, screen rectangle) per sniper.
    this.views = game.snipers.map((sn, i) => {
      const camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 0.05, 400);
      for (let j = 0; j < game.snipers.length; j++) if (j !== i) camera.layers.enable(1 + j);
      camera.layers.enable(5 + i);
      this.scene.add(camera);
      return { sn, i, camera, gunId: null, gunModel: null, muzzle: null, muzzleT: 0, rect: { x: 0, y: 0, w: 1, h: 1 } };
    });
    this.camera = this.views[0].camera;
    this.figs = new Map();
    this.lines = [];
    this.parts = [];
    this.flashes = [];
    this.partGeo = new THREE.BoxGeometry(1, 1, 1);
    this.partMats = new Map();
    this.buildWorld();
    this.playerTanks = game.snipers.map((sn) => ({ sn, fig: this.buildTank({ team: 0 }) }));
    // With 2 players, each sees the other's sniper.
    this.sniperFigs = game.snipers.length > 1 ? game.snipers.map((sn) => {
      const fig = this.buildSoldier({ team: 0, id: sn.index, kind: 'sniper', def: {} }, sn.look);
      fig.root.traverse((o) => o.layers.set(1 + sn.index));
      return fig;
    }) : [];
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

  // ---------------------------------------------------------------- world
  buildWorld() {
    const s = this.scene;
    s.add(new THREE.HemisphereLight(0xe4f0ff, 0x5a6a3a, 1.2));
    const sun = new THREE.DirectionalLight(0xfff0d8, 2.4);
    sun.position.set(30, 60, 10);
    sun.target.position.set(0, 0, -25);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 50, bottom: -50, near: 5, far: 140 });
    sun.shadow.bias = -0.0008;
    sun.shadow.normalBias = 0.05;
    s.add(sun, sun.target);

    const rnd = seeded(7);
    const grass = new THREE.MeshLambertMaterial({ map: pixelTexture(speckle(92, 150, 64, 14), 16, 70) });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(280, 280), grass);
    ground.rotation.x = -Math.PI / 2;
    ground.position.z = -30;
    ground.receiveShadow = true;
    s.add(ground);
    // The trampled battlefield between the bases
    const dirt = new THREE.MeshLambertMaterial({ map: pixelTexture(speckle(140, 116, 78, 16), 16, 1), transparent: false });
    dirt.map.repeat.set(10, 22);
    const field = new THREE.Mesh(new THREE.PlaneGeometry(FIELD.half * 2 + 6, FIELD.youZ - FIELD.foeZ + 8), dirt);
    field.rotation.x = -Math.PI / 2;
    field.position.set(0, 0.01, (FIELD.youZ + FIELD.foeZ) / 2);
    field.receiveShadow = true;
    s.add(field);
    // Craters
    const craterMat = new THREE.MeshLambertMaterial({ color: 0x5a4630 });
    for (let i = 0; i < 26; i++) {
      const c = new THREE.Mesh(new THREE.CircleGeometry(rand(0.6, 1.6), 10), craterMat);
      c.rotation.x = -Math.PI / 2;
      c.position.set((rnd() - 0.5) * FIELD.half * 2, 0.02, FIELD.foeZ + 6 + rnd() * (FIELD.youZ - FIELD.foeZ - 12));
      c.receiveShadow = true;
      s.add(c);
    }

    // Trees on both sides of the field
    const trunks = [], leaves = [];
    for (let i = 0; i < 160; i++) {
      const side = rnd() < 0.5 ? -1 : 1;
      const x = side * (FIELD.half + 5 + rnd() * 45), z = 30 - rnd() * 140;
      trunks.push([x, z, 0.8 + rnd() * 0.6]);
      leaves.push([x, z, 0.8 + rnd() * 0.6]);
    }
    const m4 = new THREE.Matrix4(), col = new THREE.Color();
    const trunkMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.6, 2.4, 0.6), new THREE.MeshLambertMaterial({ color: 0x6a4a2a }), trunks.length);
    const leafMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(2.6, 2.6, 2.6), new THREE.MeshLambertMaterial({ color: 0xffffff }), leaves.length);
    trunks.forEach(([x, z, k], i) => {
      m4.makeScale(k, k, k).setPosition(x, 1.2 * k, z);
      trunkMesh.setMatrixAt(i, m4);
      m4.makeScale(k, k * (0.9 + rnd() * 0.5), k).setPosition(x, 3.4 * k, z);
      leafMesh.setMatrixAt(i, m4);
      const g = 0.75 + rnd() * 0.35;
      leafMesh.setColorAt(i, col.setRGB(0.22 * g, 0.5 * g, 0.2 * g));
    });
    trunkMesh.castShadow = leafMesh.castShadow = true;
    s.add(trunkMesh, leafMesh);

    // Rocks on the field
    const rockMat = new THREE.MeshLambertMaterial({ color: 0x8a8a84 });
    for (let i = 0; i < 18; i++) {
      const r = box(rand(0.5, 1.4), rand(0.3, 0.8), rand(0.5, 1.2), rockMat, (rnd() - 0.5) * FIELD.half * 2.2, 0.2, FIELD.foeZ + 4 + rnd() * (FIELD.youZ - FIELD.foeZ - 8));
      r.rotation.y = rnd() * 3;
      r.receiveShadow = true;
      s.add(r);
    }

    // Sandbag lines in front of each base
    const bagMat = new THREE.MeshLambertMaterial({ color: 0xb8a070 });
    for (const [z, gap] of [[FIELD.youZ + 0.5, 3], [FIELD.foeZ + 3, 3]]) {
      for (let x = -FIELD.half + 1; x < FIELD.half; x += 1.1) {
        if (Math.abs(x) % 10 < gap) continue;
        for (let y = 0; y < 2; y++) s.add(box(1, 0.4, 0.6, bagMat, x + (y ? 0.5 : 0), 0.2 + y * 0.4, z));
      }
    }

    // Enemy fort at the far end, with red flags
    const wall = new THREE.MeshLambertMaterial({ map: pixelTexture((c, n) => {
      speckle(120, 112, 104, 12)(c, n);
      c.fillStyle = 'rgba(0,0,0,0.3)';
      for (const y of [0, 5, 10, 15]) c.fillRect(0, y, n, 1);
      for (const [x, y] of [[4, 0], [12, 5], [6, 10], [14, 15]]) c.fillRect(x, y, 1, 5);
    }, 16, 1) });
    const fz = FIELD.foeZ - 6;
    for (const x of [-16, -8, 8, 16]) s.add(box(8, 4, 2, wall, x, 2, fz));
    for (const x of [-21, -4.5, 4.5, 21]) s.add(box(3, 7, 3, wall, x, 3.5, fz));
    s.add(box(6, 4.5, 0.4, new THREE.MeshLambertMaterial({ color: 0x4a3020 }), 0, 2.2, fz - 0.5)); // gate
    this.flags = [];
    for (const x of [-21, -4.5, 4.5, 21]) this.flags.push(this.flag(x, 7, fz, TEAM[1].cloth));

    // Your side: tents, a blue flag and the sniper tower you stand on
    const tent = new THREE.MeshLambertMaterial({ color: 0x6a7a4a });
    for (const x of [-12, -6, 7, 13]) {
      const t = new THREE.Mesh(new THREE.ConeGeometry(2, 2.2, 4), tent);
      t.position.set(x, 1.1, FIELD.youZ + 5 + (x % 2));
      t.rotation.y = Math.PI / 4;
      t.castShadow = true;
      s.add(t);
    }
    this.flags.push(this.flag(4, 6, SNIPER.z - 1, TEAM[0].cloth));
    const wood = new THREE.MeshLambertMaterial({ color: 0x7a5a36 });
    // The platform ends just in front of you, so it only shows when you look
    // almost straight down (at most a strip of sandbags at the bottom edge).
    const floorY = TOWER.floor;
    s.add(box(TOWER.hw * 2, 0.25, TOWER.hd * 2, wood, TOWER.x, floorY - 0.125, TOWER.z));
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) s.add(box(0.3, floorY, 0.3, wood, TOWER.x + dx * (TOWER.hw - 0.2), floorY / 2, TOWER.z + dz * (TOWER.hd - 0.2)));
    for (const dx of [-1.5, -0.5, 0.5, 1.5]) s.add(box(0.95, 0.3, 0.4, bagMat, SNIPER.x + dx, floorY + 0.15, TOWER.z - TOWER.hd + 0.1));
    // Ladder up the back (walk under the tower to climb it)
    const lz = TOWER.z + TOWER.hd + 0.1;
    for (const dx of [-0.45, 0.45]) s.add(box(0.1, floorY + 1, 0.1, wood, TOWER.x + dx, (floorY + 1) / 2, lz));
    for (let y = 0.4; y < floorY + 0.8; y += 0.45) s.add(box(0.9, 0.07, 0.08, wood, TOWER.x, y, lz));
  }

  flag(x, y, z, color) {
    const pole = box(0.12, y, 0.12, new THREE.MeshLambertMaterial({ color: 0xdddddd }), x, y / 2, z);
    const cloth = box(1.6, 1, 0.05, new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide }), 0.8, 0, 0);
    const holder = new THREE.Group();
    holder.position.set(x + 0.06, y - 0.55, z);
    holder.add(cloth);
    this.scene.add(pole, holder);
    return holder;
  }

  // ---------------------------------------------------------------- figures
  // look: colors to use instead of the team's (a player's sniper).
  buildSoldier(u, look = null) {
    const c = look || TEAM[u.team];
    const mats = {
      cloth: new THREE.MeshLambertMaterial({ color: c.cloth }),
      dark: new THREE.MeshLambertMaterial({ color: c.dark }),
      skin: new THREE.MeshLambertMaterial({ color: SKINS[u.id % SKINS.length] }),
      gun: new THREE.MeshLambertMaterial({ color: 0x2a2a2a }),
      boot: new THREE.MeshLambertMaterial({ color: 0x222018 }),
    };
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);
    const leg = (x) => {
      const p = new THREE.Group();
      p.position.set(x, 0.72, 0);
      p.add(box(0.2, 0.62, 0.22, mats.dark, 0, -0.31, 0), box(0.22, 0.12, 0.3, mats.boot, 0, -0.66, 0.03));
      body.add(p);
      return p;
    };
    const legs = [leg(-0.12), leg(0.12)];
    body.add(box(0.5, 0.62, 0.3, mats.cloth, 0, 1.03, 0));
    body.add(box(0.52, 0.08, 0.32, mats.dark, 0, 0.74, 0)); // belt
    const head = box(0.3, 0.3, 0.3, mats.skin, 0, 1.5, 0);
    body.add(head);
    body.add(box(0.36, 0.13, 0.38, mats.dark, 0, 1.69, 0.01)); // helmet
    if (u.kind === 'heavy') body.add(box(0.58, 0.4, 0.36, mats.dark, 0, 1.1, 0)); // armor vest
    // Arms holding the rifle forward
    const arms = new THREE.Group();
    arms.position.set(0, 1.26, 0);
    arms.add(box(0.14, 0.14, 0.42, mats.cloth, -0.22, -0.06, 0.18), box(0.14, 0.14, 0.42, mats.cloth, 0.22, -0.06, 0.18));
    arms.add(box(0.08, 0.1, 0.8, mats.gun, 0.12, -0.04, 0.42));
    const muzzle = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.24), new THREE.MeshBasicMaterial({ color: 0xffe080 }));
    muzzle.position.set(0.12, -0.04, 0.9);
    muzzle.visible = false;
    arms.add(muzzle);
    body.add(arms);
    root.scale.setScalar(u.def.scale || 1);
    this.scene.add(root);
    return { root, body, legs, arms, muzzle, head, mats: Object.values(mats) };
  }

  buildTank(u) {
    const c = TEAM[u.team];
    const mats = {
      hull: new THREE.MeshLambertMaterial({ color: c.dark }),
      top: new THREE.MeshLambertMaterial({ color: c.cloth }),
      tread: new THREE.MeshLambertMaterial({ color: 0x2a2a2a }),
    };
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);
    body.add(box(2.2, 0.8, 3.3, mats.hull, 0, 0.75, 0));
    for (const x of [-1.25, 1.25]) body.add(box(0.55, 0.75, 3.5, mats.tread, x, 0.4, 0));
    const turret = new THREE.Group();
    turret.position.set(0, 1.4, -0.1);
    turret.add(box(1.5, 0.6, 1.7, mats.top, 0, 0, 0));
    turret.add(box(0.2, 0.2, 2.1, mats.tread, 0, 0.05, 1.7));
    turret.add(box(0.5, 0.2, 0.5, mats.hull, 0.3, 0.4, -0.3)); // hatch
    const muzzle = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.MeshBasicMaterial({ color: 0xffd060 }));
    muzzle.position.set(0, 0.05, 2.9);
    muzzle.visible = false;
    turret.add(muzzle);
    body.add(turret);
    this.scene.add(root);
    return { root, body, turret, muzzle, tank: true, mats: Object.values(mats) };
  }

  pose(fig, u, dt) {
    const t = this.time;
    fig.root.position.set(u.x, 0, u.z);
    let d = u.rot - fig.root.rotation.y;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    fig.root.rotation.y += d * Math.min(1, dt * (fig.tank ? 3 : 10));
    const flash = u.hurtT > 0 ? 0.7 : 0;
    for (const m of fig.mats) m.emissive.setRGB(flash, flash * 0.5, flash * 0.5);
    fig.muzzle.visible = u.fireT > 0;

    if (!u.alive) {
      const k = Math.min(1, u.deadT / 0.35);
      if (fig.tank) {
        for (const m of fig.mats) m.color.lerp(new THREE.Color(0x1a1a1a), Math.min(1, dt * 3));
        // The turret pops up and tips over
        fig.turret.position.y = 1.4 + Math.min(0.6, u.deadT * 3);
        fig.turret.rotation.z = Math.min(0.5, u.deadT * 2);
        if (dt > 0 && Math.random() < dt * 8) this.burst({ x: u.x, y: 1.8, z: u.z }, 0x333333, 1, { speed: 0.6, up: 2.2, size: 0.5, life: 1.6, grav: -0.4 });
      } else {
        fig.body.rotation.x = -k * Math.PI / 2;   // fall over backward
        fig.body.position.y = 0.15 * k;
        for (const l of fig.legs) l.rotation.x *= 0.8;
      }
      fig.root.position.y = -Math.max(0, u.deadT - 2.4) * 0.8;
      return;
    }
    if (fig.tank) {
      fig.body.position.y = u.moving ? Math.sin(t * 18 + u.id) * 0.03 : 0;
      return;
    }
    const cheer = this.g.over && ((this.g.phase === 'won') === (u.team === 0));
    const swing = u.moving ? Math.sin(u.walk) * 0.7 : 0;
    fig.legs[0].rotation.x = swing;
    fig.legs[1].rotation.x = -swing;
    fig.body.position.y = cheer ? Math.max(0, Math.sin(t * 9 + u.id)) * 0.35 : u.moving ? Math.abs(Math.cos(u.walk)) * 0.05 : 0;
    // Rifle up and aimed when fighting, down and swinging while marching
    const goal = cheer ? -1.2 : u.target ? -0.05 : 0.35;
    fig.arms.rotation.x += (goal - fig.arms.rotation.x) * Math.min(1, dt * 8);
    fig.arms.position.z = u.fireT > 0 ? -0.06 : 0;
  }

  // ---------------------------------------------------------------- your gun
  buildGun(view, id) {
    if (view.gunModel) { view.camera.remove(view.gunModel); view.gunModel.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); }
    view.gunId = id;
    const metal = new THREE.MeshLambertMaterial({ color: 0x2c2e32 });
    const wood = new THREE.MeshLambertMaterial({ color: 0x7a4a24 });
    const accent = new THREE.MeshLambertMaterial({ color: id === 'boom' ? 0xe06010 : id === 'rapid' ? 0x3c64c8 : id === 'thunder' ? 0xd8a400 : 0x4a5a3a });
    const g = new THREE.Group();
    const len = { classic: 1.1, rapid: 0.8, thunder: 1.4, boom: 0.9 }[id] || 1;
    const fat = id === 'thunder' ? 1.6 : id === 'boom' ? 2 : 1;
    g.add(box(0.07 * fat, 0.07 * fat, len, metal, 0, 0, -len / 2 - 0.3));          // barrel
    g.add(box(0.12, 0.14, 0.55, accent, 0, -0.02, -0.15));                          // receiver
    g.add(box(0.1, 0.16, 0.42, id === 'rapid' ? metal : wood, 0, -0.06, 0.25));     // stock
    g.add(box(0.07, 0.07, 0.36, metal, 0, 0.12, -0.15));                            // scope
    g.add(box(0.09, 0.09, 0.06, metal, 0, 0.12, -0.34));
    if (id === 'rapid') g.add(box(0.07, 0.22, 0.1, metal, 0, -0.17, -0.12));        // magazine
    if (id === 'thunder') g.add(box(0.16, 0.06, 0.16, metal, 0, 0, -len - 0.3));    // muzzle brake
    if (id === 'boom') g.add(box(0.16, 0.16, 0.12, accent, 0, 0, -len - 0.3));      // orange tip
    view.muzzle = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.18), new THREE.MeshBasicMaterial({ color: 0xffe080 }));
    view.muzzle.position.set(0, 0, -len - 0.42);
    view.muzzle.visible = false;
    g.add(view.muzzle);
    g.traverse((o) => { o.castShadow = false; o.layers.set(5 + view.i); });
    view.gunModel = g;
    view.camera.add(g);
  }

  // ---------------------------------------------------------------- effects
  partMat(color) {
    let m = this.partMats.get(color);
    if (!m) { m = new THREE.MeshBasicMaterial({ color, transparent: true }); this.partMats.set(color, m); }
    return m;
  }

  burst(at, color, n, { speed = 3, up = 2, size = 0.12, life = 0.6, grav = 9 } = {}) {
    if (this.parts.length > 400) return;
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(this.partGeo, this.partMat(color));
      m.position.set(at.x, at.y, at.z);
      const s = size * rand(0.6, 1.3);
      m.scale.setScalar(s);
      this.scene.add(m);
      this.parts.push({ m, s, vx: rand(-1, 1) * speed, vy: rand(0.3, 1) * up, vz: rand(-1, 1) * speed, t: 0, life: life * rand(0.7, 1.3), grav });
    }
  }

  line(from, to, color, life, opacity = 0.9) {
    const geo = new THREE.BufferGeometry().setFromPoints([v(from.x, from.y, from.z), v(to.x, to.y, to.z)]);
    const m = new THREE.Line(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity }));
    this.scene.add(m);
    this.lines.push({ m, t: 0, life, opacity });
  }

  flashAt(at, color, size, life) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85 }));
    m.position.set(at.x, at.y, at.z);
    m.scale.setScalar(size * 0.3);
    this.scene.add(m);
    this.flashes.push({ m, t: 0, life, size });
  }

  effect(e) {
    switch (e.type) {
      case 'fire': {
        // From the rifle's muzzle (just below and right of the eye) to where it landed
        const sn = e.sniper, eye = eyeOf(sn);
        const d = aimDir(sn.yaw, sn.pitch);
        const from = { x: eye.x + d.x * 1.2 - d.z * 0.15, y: eye.y - 0.2, z: eye.z + d.z * 1.2 + d.x * 0.15 };
        this.line(from, e.to, 0xfff0a0, 0.12);
        const view = this.views[sn.index];
        if (view && view.muzzle) { view.muzzle.visible = true; view.muzzleT = 0.06; }
        const fig = this.sniperFigs[sn.index];
        if (fig) { fig.muzzle.visible = true; fig.muzzleT = 0.08; }
        if (e.ground) this.burst(e.to, 0x9a8060, 8, { speed: 1.2, up: 2.5, size: 0.14, life: 0.6 });
        break;
      }
      case 'hurt': {
        const sn = e.sniper;
        this.burst({ x: sn.x, y: sn.y + 1.1, z: sn.z }, 0xff5040, 3, { speed: 1.2, up: 1.5, size: 0.07, life: 0.4 });
        break;
      }
      case 'tracer':
        this.line(e.from, e.to, e.team === 0 ? 0xa0c8ff : 0xffb080, 0.07, 0.8);
        break;
      case 'hit':
        this.burst(e.at, e.target.def.tank ? 0xffd060 : e.head ? 0xffffff : 0xff5040, e.byYou ? 8 : 3, { speed: 1.5, up: 2, size: e.byYou ? 0.1 : 0.07, life: 0.4 });
        break;
      case 'kill':
        if (!e.target.def.tank) this.burst({ x: e.target.x, y: 0.2, z: e.target.z }, 0xb09a70, 6, { speed: 1, up: 1, size: 0.18, life: 0.7 });
        break;
      case 'tankFire':
        this.flashAt(e.from, 0xffd060, 1.2, 0.15);
        this.burst(e.from, 0x777777, 6, { speed: 0.8, up: 1, size: 0.4, life: 1, grav: -0.5 });
        break;
      case 'cannonFire':
        this.line(e.from, e.to, 0xffd060, 0.2, 1);
        this.flashAt(e.from, 0xffd060, 1.8, 0.2);
        this.burst(e.from, 0x777777, 8, { speed: 1, up: 1.2, size: 0.35, life: 1, grav: -0.5 });
        break;
      case 'explode': {
        const big = e.r > 3;
        this.flashAt({ ...e.at, y: 0.5 }, 0xffa030, e.r, 0.3);
        this.burst({ ...e.at, y: 0.3 }, 0xff8020, big ? 18 : 12, { speed: e.r, up: 5, size: 0.22, life: 0.6 });
        this.burst({ ...e.at, y: 0.3 }, 0x555555, big ? 12 : 8, { speed: e.r * 0.5, up: 2.5, size: 0.5, life: 1.4, grav: -0.6 });
        this.burst({ ...e.at, y: 0.1 }, 0x6a5030, 10, { speed: e.r * 0.8, up: 6, size: 0.18, life: 0.9 });
        break;
      }
      default: break;
    }
  }

  // ---------------------------------------------------------------- frame
  // Side-by-side views with 2 players.
  layout() {
    const w = window.innerWidth, h = window.innerHeight, n = this.views.length;
    this.views.forEach((view, i) => {
      view.rect = { x: Math.round((i * w) / n), y: 0, w: Math.round(w / n), h };
      const aspect = view.rect.w / h;
      if (view.camera.aspect !== aspect) { view.camera.aspect = aspect; view.camera.updateProjectionMatrix(); }
    });
  }

  // Where a world point lands on screen (CSS pixels), in view i.
  project(p, i = 0) {
    const view = this.views[i] || this.views[0];
    const q = v(p.x, p.y ?? 0, p.z).project(view.camera);
    const r = view.rect;
    return { x: r.x + (q.x * 0.5 + 0.5) * r.w, y: r.y + (-q.y * 0.5 + 0.5) * r.h, behind: q.z > 1 };
  }

  // The other player sees your sniper: walking, aiming, falling when down.
  poseSniper(fig, sn, dt) {
    fig.root.position.set(sn.x, sn.y, sn.z);
    fig.root.visible = sn.alive && !sn.inTank;
    fig.root.rotation.y = Math.PI - sn.yaw;
    const flash = sn.hurtT > 0 ? 0.7 : 0;
    for (const m of fig.mats) m.emissive.setRGB(flash, flash * 0.5, flash * 0.5);
    if (fig.muzzleT > 0) { fig.muzzleT -= dt; if (fig.muzzleT <= 0) fig.muzzle.visible = false; }
    if (!sn.alive) {
      fig.body.rotation.x += (-Math.PI / 2 - fig.body.rotation.x) * Math.min(1, dt * 8);
      fig.body.position.y = 0.15;
      return;
    }
    fig.body.rotation.x = 0;
    const swing = sn.climbing ? Math.sin(this.time * 10) * 0.5 : sn.moving ? Math.sin(sn.walk) * 0.7 : 0;
    fig.legs[0].rotation.x = swing;
    fig.legs[1].rotation.x = -swing;
    fig.body.position.y = sn.moving ? Math.abs(Math.cos(sn.walk)) * 0.05 : 0;
    fig.arms.rotation.x = sn.climbing ? -1.2 : -sn.pitch;
  }

  // One sniper's camera and rifle for this frame.
  aimView(view, dt) {
    const sn = view.sn, t = this.time, cam = view.camera;
    const sway = sn.zoomK * 0.0025;
    const yaw = sn.yaw + Math.sin(t * 0.9 + view.i) * sway;
    const pitch = sn.pitch + Math.sin(t * 1.3 + view.i) * sway * 0.7 + sn.kick * 0.012 * (GUNS[sn.gun].kick || 1) / sn.zoom;
    const d = aimDir(yaw, pitch);
    const eye = sn.inTank
      ? { x: sn.vehicle.x, y: 2.15, z: sn.vehicle.z }
      : eyeOf(sn);
    // Down: the view drops to the ground and tips over.
    const down = sn.alive ? 0 : Math.min(1, (DOWN_TIME - sn.downT) / 0.4);
    if (down > 0) eye.y = sn.y + EYE - (EYE - 0.3) * down;
    // A little head bob while walking
    if (sn.alive && sn.moving && !sn.climbing) eye.y += Math.abs(Math.sin(sn.walk)) * 0.04;
    cam.position.set(eye.x, eye.y, eye.z);
    cam.up.set(Math.cos(sn.yaw) * 0.8 * down, 1, Math.sin(sn.yaw) * 0.8 * down).normalize(); // tip sideways
    cam.lookAt(eye.x + d.x, eye.y + d.y, eye.z + d.z);
    const fov = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(BASE_FOV / 2)) / sn.zoom) * 180 / Math.PI;
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }

    // The rifle: hidden behind the scope when zoomed, kicks when fired, dips to reload.
    if (view.gunId !== sn.gun) this.buildGun(view, sn.gun);
    const gm = view.gunModel;
    gm.visible = sn.zoomK < 0.6 && sn.alive && !sn.inTank;
    const reload = sn.reloadT > 0 ? Math.sin(Math.min(1, 1 - sn.reloadT / GUNS[sn.gun].reload) * Math.PI) : 0;
    const bob = sn.moving ? Math.sin(sn.walk) * 0.015 : 0;
    // Narrower (split screen) views: a slightly smaller rifle, closer to the middle
    const narrow = Math.min(1, cam.aspect / 1.6);
    gm.scale.setScalar(0.6 * (0.75 + 0.25 * narrow));
    gm.position.set(0.24 * narrow + bob, -0.22 - sn.zoomK * 0.2 - reload * 0.15 - Math.abs(bob), -0.3 + sn.kick * 0.07);
    gm.rotation.set(sn.kick * 0.12 - reload * 0.6 - (sn.climbing ? 0.9 : 0), -0.06, reload * 0.4);
    if (view.muzzleT > 0) { view.muzzleT -= dt; if (view.muzzleT <= 0) view.muzzle.visible = false; }
  }

  posePlayerTanks() {
    for (const { sn, fig } of this.playerTanks) {
      const t = sn.vehicle;
      fig.root.position.set(t.x, 0, t.z);
      fig.root.rotation.y = Math.PI - t.yaw;
      fig.turret.rotation.y = t.yaw - sn.yaw;
      fig.muzzle.visible = t.fireT > 0;
      fig.body.position.y = sn.moving ? Math.sin(this.time * 18 + sn.index) * 0.03 : 0;
      fig.root.visible = sn.alive;
    }
  }

  render(dt) {
    this.time += dt;
    const g = this.g, t = this.time;
    this.layout();

    // Units
    const seen = new Set();
    for (const u of g.units) {
      seen.add(u.id);
      let fig = this.figs.get(u.id);
      if (!fig) { fig = u.def.tank ? this.buildTank(u) : this.buildSoldier(u); this.figs.set(u.id, fig); }
      this.pose(fig, u, dt);
    }
    for (const [id, fig] of this.figs) {
      if (seen.has(id)) continue;
      this.scene.remove(fig.root);
      fig.root.traverse((o) => o.geometry && o.geometry.dispose());
      for (const m of fig.mats) m.dispose();
      this.figs.delete(id);
    }
    this.sniperFigs.forEach((fig, i) => this.poseSniper(fig, g.snipers[i], dt));
    this.posePlayerTanks();
    for (const f of this.flags) f.rotation.y = Math.sin(t * 2.2 + f.position.x) * 0.25;

    // Effects
    for (const p of this.parts) {
      p.t += dt;
      p.vy -= p.grav * dt;
      p.m.position.x += p.vx * dt; p.m.position.y += p.vy * dt; p.m.position.z += p.vz * dt;
      if (p.m.position.y < 0.05 && p.grav > 0) { p.m.position.y = 0.05; p.vx *= 0.6; p.vz *= 0.6; p.vy = 0; }
      p.m.scale.setScalar(p.s * (p.grav < 0 ? 1 + p.t : 1) * Math.max(0.05, 1 - Math.max(0, p.t / p.life - 0.6) * 2.5));
    }
    for (const p of this.parts.filter((x) => x.t >= x.life)) this.scene.remove(p.m);
    this.parts = this.parts.filter((x) => x.t < x.life);
    for (const l of this.lines) { l.t += dt; l.m.material.opacity = l.opacity * Math.max(0, 1 - l.t / l.life); }
    for (const l of this.lines.filter((x) => x.t >= x.life)) { this.scene.remove(l.m); l.m.geometry.dispose(); l.m.material.dispose(); }
    this.lines = this.lines.filter((x) => x.t < x.life);
    for (const f of this.flashes) { f.t += dt; const k = f.t / f.life; f.m.scale.setScalar(f.size * (0.3 + k)); f.m.material.opacity = 0.85 * (1 - k); }
    for (const f of this.flashes.filter((x) => x.t >= x.life)) { this.scene.remove(f.m); f.m.geometry.dispose(); f.m.material.dispose(); }
    this.flashes = this.flashes.filter((x) => x.t < x.life);

    // Each sniper's view
    const gl = this.gl, H = window.innerHeight;
    const split = this.views.length > 1;
    if (split) gl.setScissorTest(true);
    for (const view of this.views) {
      this.aimView(view, dt);
      const r = view.rect;
      gl.setViewport(r.x, H - r.y - r.h, r.w, r.h);
      if (split) gl.setScissor(r.x, H - r.y - r.h, r.w, r.h);
      gl.render(this.scene, view.camera);
    }
    if (split) gl.setScissorTest(false);
    gl.setViewport(0, 0, window.innerWidth, H);
  }
}
