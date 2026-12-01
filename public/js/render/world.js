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
import { WarZoneArt } from './warzones.js';
import { CitizenArt } from './citizen.js';
import { ISLANDS, LANDMARKS, TREES, HOUSES, WELLS, LAKES, HOME, LAND_Y, CONTINENT_R, CAMP_DUNGEONS, campDoor, coastR, insideHome, forwardOf, groundAt } from '../game/world.js';
import { LEVELS } from '../game/dungeon.js';

const v = (x, y, z) => new THREE.Vector3(x, y, z);
const rand = (a, b) => a + Math.random() * (b - a);
const SKY = 0x8ec4f0;
const NIGHT_SKY = 0x0c1430, DUSK_SKY = 0xf09a60;   // night, and the orange of sunrise / sunset
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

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
    this.scene.fog = new THREE.Fog(SKY, 220, 760);
    // One camera per player: with 2 players the screen splits left / right.
    this.views = world.heroes.map((hero) => ({
      hero, camera: new THREE.PerspectiveCamera(50, 1, 0.3, 1500),
      camPos: v(hero.x, 14, hero.z + 16), camLook: v(hero.x, 2, hero.z), shake: 0, rect: { x: 0, y: 0, w: 1, h: 1 },
    }));
    this.camera = this.views[0].camera;

    // Borrow the Dungeon scene's figure builders and effects, and the
    // Airplanes scene's jet, pointed at this scene.
    this.dg = Object.create(DungeonScene.prototype);
    Object.assign(this.dg, { scene: this.scene, time: 0, g: world, flames: [], banners: [] });
    this.dg.buildFx();
    // The rifle isn't a Dungeon weapon: draw it here, everything else as usual
    const baseWeapon = DungeonScene.prototype.weaponMesh;
    this.dg.weaponMesh = (id) => (id === 'rifle' || id === 'sniper' ? this.rifleMesh(id === 'sniper') : id === 'pistol' ? this.pistolMesh() : baseWeapon.call(this.dg, id));
    this.sky = Object.create(SkyScene.prototype);
    this.sky.scene = this.scene;

    this.buildLight();
    this.buildSea();
    this.buildIslands();
    this.buildTrees();
    this.buildWasteland();
    this.setPeace(!!world.warWon);
    this.buildHome();
    this.buildLandmarks();
    this.buildTowns();
    this.buildCamps();
    this.buildChests();
    this.figures = new Map();
    this.shotMeshes = new Map();
    this.itemMeshes = new Map();
    this.jetParts = world.jets.map((j, i) => this.buildJet(i));
    this.buildGarage();
    this.bulletMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.15, 0.15, 3), new THREE.MeshBasicMaterial({ color: 0xffe080 }), 120);
    this.bulletMesh.frustumCulled = false;
    this.scene.add(this.bulletMesh);
    world.on((e) => this.effect(e));
    // The war zones' battles (render/warzones.js), bombs, and sniper shots
    this.planeCraft = CRAFTS.plane;
    this.warArt = world.war ? new WarZoneArt(this) : null;
    this.citizenArt = world.citizen ? new CitizenArt(this) : null;   // peacetime (render/citizen.js)
    this.bombMeshes = new Map();
    this.bombGeo = new THREE.CapsuleGeometry(0.25, 0.8, 4, 8).rotateX(Math.PI / 2);
    this.bombMat = new THREE.MeshStandardMaterial({ color: 0x3a3a3a, roughness: 0.5, metalness: 0.4 });
    this.missileMeshes = new Map();
    this.missileGeo = new THREE.BoxGeometry(0.35, 0.35, 2.2);
    this.missileMat = new THREE.MeshStandardMaterial({ color: 0xeeeeee, emissive: 0x442200 });
    this.missileSmokeT = 0;
    this.markers = world.jets.map(() => {
      const m = new THREE.Mesh(new THREE.RingGeometry(1.6, 2.2, 28).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0xff5030, transparent: true, opacity: 0.85, depthWrite: false }));
      m.visible = false;
      this.scene.add(m);
      return m;
    });
    this.snipeLines = [];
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
    this.hemi = new THREE.HemisphereLight(0xdff0ff, 0x4a6a3a, 1.3);
    s.add(this.hemi);
    this.buildStars();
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
    tex.repeat.set(200, 200);
    this.seaTex = tex;
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35, metalness: 0.1 }));
    sea.receiveShadow = true;
    this.scene.add(sea);
  }

  // The land: one big continent (grass, with a sandy coast), lakes with sandy
  // shores, the islands in the lakes, hills, dirt town squares and camp ground.
  buildIslands() {
    const s = this.scene;
    const tile = (base, dots, n = 64) => {
      const t = canvasTexture(n, n, (g) => {
        g.fillStyle = base; g.fillRect(0, 0, n, n);
        for (let i = 0; i < n * 4; i++) { g.fillStyle = dots[i % dots.length]; g.fillRect(Math.floor(Math.random() * n), Math.floor(Math.random() * n), 2, 2 + (i % 3)); }
      });
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.magFilter = THREE.NearestFilter;
      return t;
    };
    // UVs of the flat shapes below are in meters, so repeat = 1 / tile size
    const grassTex = tile('#5a9a42', ['#4e8c3a', '#68a84c', '#5fa046', '#76b456', '#4a8236', '#f0e060']);
    grassTex.repeat.set(1 / 6, 1 / 6);
    const sandTex = tile('#e8d49a', ['#dcc88c', '#f0dca8', '#d8c080']);
    sandTex.repeat.set(1 / 6, 1 / 6);
    const dirtTex = tile('#9a7a52', ['#8a6a44', '#a88a60', '#7a5a3a']);
    dirtTex.repeat.set(1 / 5, 1 / 5);
    const grass = new THREE.MeshStandardMaterial({ map: grassTex, roughness: 1 });
    const sand = new THREE.MeshStandardMaterial({ map: sandTex, roughness: 1 });
    const dirt = new THREE.MeshStandardMaterial({ map: dirtTex, roughness: 1 });
    const water = new THREE.MeshStandardMaterial({ map: this.seaTex, color: 0x9ad0ff, roughness: 0.25, metalness: 0.1 });
    const flat = (shape, mat, y) => {
      const m = new THREE.Mesh(new THREE.ShapeGeometry(shape, 1).rotateX(-Math.PI / 2), mat);
      m.position.y = y;
      m.receiveShadow = true;
      s.add(m);
      return m;
    };
    // The coastline: sand a little wider than the grass, with a sloping skirt to the sea
    const outline = (extra) => {
      const sh = new THREE.Shape();
      for (let k = 0; k <= 240; k++) {
        const a = (k / 240) * Math.PI * 2, r = coastR(Math.cos(a), Math.sin(a)) + extra;
        if (k === 0) sh.moveTo(Math.cos(a) * r, -Math.sin(a) * r); else sh.lineTo(Math.cos(a) * r, -Math.sin(a) * r);
      }
      return sh;
    };
    // The ground: one even grid of 20 m tiles (big shapes with long thin
    // triangles don't draw reliably). Land is flat at LAND_Y; past the coast
    // the grid slopes down under the sea. Sand along the coast, grass inland
    // (vertex colors tint one grass texture).
    const size = (CONTINENT_R + 200) * 2, seg = 170;
    const gg = new THREE.PlaneGeometry(size, size, seg, seg).rotateX(-Math.PI / 2);
    const gp = gg.attributes.position, colors = new Float32Array(gp.count * 3);
    const sandC = new THREE.Color(1.35, 1.2, 0.85), grassC = new THREE.Color(1, 1, 1);
    // At war the land is churned earth (the grass texture tinted brown), with
    // dark scorched patches; home and the towns keep a little green.
    const warColors = new Float32Array(gp.count * 3), tmp = new THREE.Color();
    const mudC = new THREE.Color(1.34, 0.64, 0.86), scorchC = new THREE.Color(0.62, 0.36, 0.5), ashC = new THREE.Color(1.5, 0.95, 1.25);
    for (let k = 0; k < gp.count; k++) {
      const x = gp.getX(k), z = gp.getZ(k), d = Math.hypot(x, z), coast = coastR(x, z);
      gp.setY(k, d < coast ? LAND_Y : Math.max(-3, LAND_Y - (d - coast) * 0.25));
      const c = d > coast - 18 ? sandC : grassC;
      colors[k * 3] = c.r; colors[k * 3 + 1] = c.g; colors[k * 3 + 2] = c.b;
      if (d > coast - 18) tmp.copy(sandC).lerp(mudC, 0.35);
      else {
        // Patchy: blotches of scorch and ash over the mud (a cheap fixed noise)
        const n = Math.sin(x * 0.021 + Math.sin(z * 0.017) * 2) * Math.cos(z * 0.019 - Math.sin(x * 0.013) * 2);
        tmp.copy(mudC).lerp(n > 0.45 ? scorchC : ashC, n > 0.45 ? (n - 0.45) * 1.8 : Math.max(0, -n - 0.4) * 0.8);
        tmp.lerp(grassC, this.safeGreen(x, z));
      }
      warColors[k * 3] = tmp.r; warColors[k * 3 + 1] = tmp.g; warColors[k * 3 + 2] = tmp.b;
    }
    gg.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.groundColors = { peace: colors.slice(), war: warColors };
    this.groundGeo = gg;
    // UVs in meters, so the grass texture keeps its size
    const uv = gg.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, gp.getX(k), -gp.getZ(k));
    gg.computeVertexNormals();
    const groundMat = new THREE.MeshStandardMaterial({ map: grassTex, vertexColors: true, roughness: 1 });
    const ground = new THREE.Mesh(gg, groundMat);
    ground.receiveShadow = true;
    s.add(ground);
    // Lakes: water with a sandy shore
    for (const l of LAKES) {
      const shore = new THREE.Mesh(new THREE.CircleGeometry(l.r + 6, 64).rotateX(-Math.PI / 2), sand);
      shore.position.set(l.x, LAND_Y + 0.02, l.z);
      shore.receiveShadow = true;
      const lake = new THREE.Mesh(new THREE.CircleGeometry(l.r, 64).rotateX(-Math.PI / 2), water);
      lake.position.set(l.x, LAND_Y + 0.05, l.z);
      s.add(shore, lake);
    }
    const hillMat = new THREE.MeshStandardMaterial({ color: 0x4a8a3a, roughness: 1, flatShading: true });
    this.hillMat = hillMat;
    const rock = new THREE.MeshStandardMaterial({ color: 0x8a8478, roughness: 1, flatShading: true });
    for (const [i, is] of ISLANDS.entries()) {
      if (is.island) {
        // Islands sit in a lake: a sandy beach with grass on top
        const beach = new THREE.Mesh(new THREE.CylinderGeometry(is.r, is.r + 2, 0.3, 48), sand);
        beach.position.set(is.x, LAND_Y + 0.08, is.z);
        const lawn = new THREE.Mesh(new THREE.CylinderGeometry(is.r - 4, is.r - 4, 0.1, 48), is.id === 'beach' ? sand : grass);
        lawn.position.set(is.x, LAND_Y + 0.26, is.z);
        beach.receiveShadow = lawn.receiveShadow = true;
        s.add(beach, lawn);
      }
      if (is.town || is.camp) {
        // Dirt underfoot in town squares and army camps
        const ground = new THREE.Mesh(new THREE.CircleGeometry(is.r * (is.town ? 0.45 : 0.75), 40).rotateX(-Math.PI / 2), dirt);
        ground.position.set(is.x, LAND_Y + 0.03, is.z);
        ground.receiveShadow = true;
        s.add(ground);
      }
      for (const h of is.hills) {
        const hill = new THREE.Mesh(new THREE.ConeGeometry(h.r, h.h, 9), i % 2 ? rock : hillMat);
        hill.position.set(h.x, LAND_Y + h.h / 2, h.z);
        hill.castShadow = hill.receiveShadow = true;
        s.add(hill);
      }
      if (is.runway) this.buildRunway(is.runway);
    }
  }

  // Your home: walls with a doorway on the south side, a roof that hides while
  // you're inside (so you can see in), a bed, a table and a rug.
  buildHome() {
    const M = WorldScene.mat, B = WorldScene.box, { x, z, w, d, h, door } = HOME;
    const g = new THREE.Group();
    g.position.set(x, LAND_Y, z);
    const wall = M(0xe8dcc0), wood = M(0x7a4e26), t = 0.4, side = (w - door) / 2;
    B(g, w, h, t, wall, 0, h / 2, -d / 2);
    B(g, t, h, d, wall, -w / 2, h / 2, 0);
    B(g, t, h, d, wall, w / 2, h / 2, 0);
    // The front wall (with the doorway) hides along with the roof while you're inside
    const front = new THREE.Group();
    B(front, side, h, t, wall, -door / 2 - side / 2, h / 2, d / 2);
    B(front, side, h, t, wall, door / 2 + side / 2, h / 2, d / 2);
    B(front, door, h - 2.3, t, wall, 0, 2.3 + (h - 2.3) / 2, d / 2);     // over the door
    g.add(front);
    B(g, w - 0.4, 0.05, d - 0.4, M(0xb08a5a), 0, 0.04, 0);               // wooden floor
    B(g, 3, 0.03, 2, M(0xa83a4a), 0, 0.08, 0.5);                          // rug
    B(g, 1.4, 0.45, 2.4, wood, -w / 2 + 1.2, 0.25, -d / 2 + 1.6);         // bed
    B(g, 1.3, 0.2, 2.2, M(0xf0f0f0), -w / 2 + 1.2, 0.55, -d / 2 + 1.6);
    B(g, 1.3, 0.22, 0.5, M(0x3a6ae0), -w / 2 + 1.2, 0.6, -d / 2 + 0.7);  // pillow / blanket edge
    B(g, 1.4, 0.8, 1, wood, w / 2 - 1.4, 0.4, -d / 2 + 1.2);              // table
    B(g, 0.5, 0.5, 0.5, wood, w / 2 - 2.4, 0.25, -d / 2 + 1.2);           // stool
    B(g, 1.6, 1.8, 0.6, M(0x8a8a8a), 0, 0.9, -d / 2 + 0.5);               // fireplace
    B(g, 0.9, 0.5, 0.3, M(0xff8030, { emissive: 0xc04010 }), 0, 0.4, -d / 2 + 0.75);
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    const roof = new THREE.Mesh(WorldScene.roofGeometry(w, d, 2.6), M(0xa83a2a, { flatShading: true }));
    roof.position.y = h;
    roof.castShadow = true;
    g.add(roof);
    this.scene.add(g);
    this.homeRoof = roof;
    this.homeFront = front;
  }

  // A neat four-sided roof over a w x d house: the square pyramid is turned and
  // stretched in its own geometry, so it lines up with the walls (not skewed),
  // with a little overhang. Its base sits at y = 0.
  static roofGeometry(w, d, h, over = 0.35) {
    const half = w / 2 + over;
    return new THREE.ConeGeometry(half * Math.SQRT2, h, 4).rotateY(Math.PI / 4).scale(1, 1, (d / 2 + over) / half).translate(0, h / 2, 0);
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
    // At war, trees out in the battlefield are dead: no leaves, a charred trunk
    // and a couple of bare branches. They grow back in peacetime (setPeace).
    const dead = TREES.map((t) => this.safeGreen(t.x, t.z) < 0.5);
    const branches = inst(new THREE.BoxGeometry(0.22, 1, 0.22), trunkMat, TREES.length * 2);
    TREES.forEach((t, i) => {
      const a = (t.x * 3.7 + t.z * 1.3) % 6.28;
      for (let b = 0; b < 2; b++) {
        q.setFromEuler(new THREE.Euler(0, a + b * 2.4, b ? -0.7 : 0.8));
        m4.compose(v(t.x, LAND_Y + t.h * (0.55 + b * 0.18), t.z), q, v(1, t.h * 0.35, 1));
        branches.setMatrixAt(i * 2 + b, m4);
      }
    });
    q.identity();
    this.trees = { trunks, leaves, cones, branches, oaks, pines, dead };
  }

  // How much a spot keeps its green during the war: 1 at home and in towns,
  // fading to 0 (barren battlefield) a little way out.
  safeGreen(x, z) {
    let g = clamp(1 - (Math.hypot(x, z) - 150) / 80, 0, 1);
    for (const is of ISLANDS) if (is.town || is.island) g = Math.max(g, clamp(1 - (Math.hypot(x - is.x, z - is.z) - is.r - 10) / 30, 0, 1));
    return g;
  }

  // The battlefield's wreckage, scattered over the whole country (not at home,
  // in towns, on lakes or runways): shell craters, steel tank traps, barbed
  // wire, burnt-out tanks (some still burning), rubble, and smoke rising here
  // and there. All looks: nothing here blocks you. Fixed layout (seeded).
  buildWasteland() {
    let seed = 20261130;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const group = new THREE.Group();
    this.scene.add(group);
    const runways = ISLANDS.filter((is) => is.runway).map((is) => is.runway);
    const ok = (x, z, pad = 3) => {
      if (Math.hypot(x, z) > coastR(x, z) - 25 || groundAt(x, z).kind !== 'land') return false;
      if (this.safeGreen(x, z) > 0.05) return false;
      if (runways.some((r) => Math.hypot(x - r.x, z - r.z) < r.len / 2 + 15)) return false;
      return !ISLANDS.some((is) => is.hills.some((h) => Math.hypot(x - h.x, z - h.z) < h.r + pad));
    };
    const spot = (pad) => { for (let k = 0; k < 40; k++) { const a = rnd() * 6.283, d = Math.sqrt(rnd()) * CONTINENT_R; const x = Math.cos(a) * d, z = Math.sin(a) * d; if (ok(x, z, pad)) return { x, z }; } return null; };
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
    const inst = (geo, mat, n, shadow = false) => {
      const m = new THREE.InstancedMesh(geo, mat, n);
      for (let k = 0; k < n; k++) m.setMatrixAt(k, hidden);    // unplaced ones stay hidden
      m.receiveShadow = true; m.castShadow = shadow; m.frustumCulled = false; group.add(m); return m;
    };
    const put = (mesh, i, x, y, z, rx, ry, rz, sx, sy, sz) => { q.setFromEuler(e.set(rx, ry, rz)); m4.compose(v(x, y, z), q, v(sx, sy, sz)); mesh.setMatrixAt(i, m4); };
    const M = (c, extra) => new THREE.MeshStandardMaterial({ color: c, roughness: 1, ...extra });
    // Shell craters: a raised dirt rim around a dark hole
    const N_CRATER = 1400;
    const rims = inst(new THREE.CylinderGeometry(1, 1.25, 0.35, 12), M(0x5a4632), N_CRATER);
    const holes = inst(new THREE.CylinderGeometry(1, 1, 0.1, 12), M(0x1e1a16), N_CRATER);
    for (let i = 0; i < N_CRATER; i++) {
      const p = spot(2); if (!p) continue;
      const r = 1.4 + rnd() * rnd() * 4.5;
      put(rims, i, p.x, LAND_Y + 0.05, p.z, 0, rnd() * 6, 0, r, 1, r);
      put(holes, i, p.x, LAND_Y + 0.19, p.z, 0, 0, 0, r * 0.72, 1, r * 0.72);
    }
    // Tank traps: three crossed steel beams
    const N_TRAP = 420, steel = M(0x4a4846, { metalness: 0.4, roughness: 0.7 });
    const beams = inst(new THREE.BoxGeometry(0.22, 1.9, 0.22), steel, N_TRAP * 3);
    for (let i = 0; i < N_TRAP; i++) {
      const p = spot(2); if (!p) continue;
      const y0 = rnd() * 6;
      put(beams, i * 3, p.x, LAND_Y + 0.6, p.z, 0.95, y0, 0, 1, 1, 1);
      put(beams, i * 3 + 1, p.x, LAND_Y + 0.6, p.z, 0.95, y0 + 2.1, 0, 1, 1, 1);
      put(beams, i * 3 + 2, p.x, LAND_Y + 0.6, p.z, 0.95, y0 + 4.2, 0, 1, 1, 1);
    }
    // Barbed wire: runs of posts with two strands
    const N_WIRE = 160, SEG = 5;
    const posts = inst(new THREE.BoxGeometry(0.12, 1.3, 0.12), M(0x4a3a28), N_WIRE * (SEG + 1));
    const wire = inst(new THREE.BoxGeometry(0.04, 0.04, 4), M(0x8a8a88, { metalness: 0.6, roughness: 0.5 }), N_WIRE * SEG * 2);
    for (let i = 0; i < N_WIRE; i++) {
      const p = spot(3); if (!p) continue;
      const yaw = rnd() * Math.PI, dx = Math.sin(yaw) * 4, dz = Math.cos(yaw) * 4;
      for (let k = 0; k <= SEG; k++) put(posts, i * (SEG + 1) + k, p.x + dx * k, LAND_Y + 0.55, p.z + dz * k, 0, yaw, (rnd() - 0.5) * 0.3, 1, 1, 1);
      for (let k = 0; k < SEG; k++) for (let h = 0; h < 2; h++) put(wire, (i * SEG + k) * 2 + h, p.x + dx * (k + 0.5), LAND_Y + 0.45 + h * 0.45, p.z + dz * (k + 0.5), 0, yaw, 0, 1, 1, 1);
    }
    // Burnt-out tanks: hull, turret, gun, tracks (charred black and rust)
    const N_WRECK = 90, char = M(0x2a2624), rust = M(0x5a3a26);
    const hulls = inst(new THREE.BoxGeometry(3.2, 1.1, 5), char, N_WRECK, true);
    const tracks = inst(new THREE.BoxGeometry(0.7, 0.9, 5.4), rust, N_WRECK * 2);
    const turrets = inst(new THREE.BoxGeometry(2, 0.8, 2.2), char, N_WRECK, true);
    const guns = inst(new THREE.CylinderGeometry(0.13, 0.13, 3, 8).rotateX(Math.PI / 2), char, N_WRECK);
    this.wreckFires = [];
    for (let i = 0; i < N_WRECK; i++) {
      const p = spot(4); if (!p) continue;
      const yaw = rnd() * 6.283, tilt = (rnd() - 0.5) * 0.25, c = Math.cos(yaw), sn = Math.sin(yaw);
      put(hulls, i, p.x, LAND_Y + 0.85, p.z, tilt, yaw, tilt * 0.5, 1, 1, 1);
      for (const [k, side] of [[0, -1], [1, 1]]) put(tracks, i * 2 + k, p.x + c * side * 1.55, LAND_Y + 0.45, p.z - sn * side * 1.55, tilt, yaw, 0, 1, 1, 1);
      const ty = yaw + (rnd() - 0.5) * 1.6;      // turret knocked askew
      put(turrets, i, p.x, LAND_Y + 1.8, p.z, 0, ty, 0, 1, 1, 1);
      put(guns, i, p.x + Math.sin(ty) * 2.2, LAND_Y + 1.75 - rnd() * 0.3, p.z + Math.cos(ty) * 2.2, rnd() * 0.25, ty, 0, 1, 1, 1);
      if (i % 3 === 0) this.wreckFires.push({ x: p.x, z: p.z, ph: rnd() * 10 });
    }
    // Rubble: broken blocks of stone and brick
    const N_RUBBLE = 900;
    const rubble = inst(new THREE.BoxGeometry(1, 1, 1), M(0x7a726a, { flatShading: true }), N_RUBBLE);
    const col = new THREE.Color();
    for (let i = 0; i < N_RUBBLE; i += 6) {
      const p = spot(2); if (!p) continue;
      for (let k = 0; k < 6 && i + k < N_RUBBLE; k++) {
        const sz = 0.3 + rnd() * 0.8;
        put(rubble, i + k, p.x + (rnd() - 0.5) * 3, LAND_Y + sz * 0.35, p.z + (rnd() - 0.5) * 3, rnd(), rnd() * 6, rnd(), sz, sz * 0.7, sz);
        rubble.setColorAt(i + k, col.setHex([0x9a928a, 0x8a5a44, 0x6a6662, 0xa86a50][(i / 6 + k) % 4 | 0]));
      }
    }
    // Smoke columns (over the burning wrecks and some craters) and fire
    this.smokeCols = this.wreckFires.slice();
    for (let i = 0; i < 30; i++) { const p = spot(2); if (p) this.smokeCols.push({ x: p.x, z: p.z, ph: rnd() * 10 }); }
    this.PUFFS = 7;
    this.smoke = inst(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0x3a3836, roughness: 1, transparent: true, opacity: 0.5, depthWrite: false, flatShading: true }), this.smokeCols.length * this.PUFFS);
    this.fire = inst(new THREE.ConeGeometry(0.7, 1.6, 6), new THREE.MeshBasicMaterial({ color: 0xff7020 }), this.wreckFires.length);
    this.waste = { group };
  }

  // Smoke drifts up and fades; fires flicker. Only near a player (cheap).
  updateWasteland(dt) {
    if (!this.waste || !this.waste.group.visible) return;
    const t = this.time, m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), zero = new THREE.Matrix4().makeScale(0, 0, 0);
    const cam = this.views && this.views[0] && this.views[0].camera;
    const cx = cam ? cam.position.x : 0, cz = cam ? cam.position.z : 0;
    this.smokeCols.forEach((c, i) => {
      const near = Math.hypot(c.x - cx, c.z - cz) < 700;
      for (let k = 0; k < this.PUFFS; k++) {
        if (!near) { this.smoke.setMatrixAt(i * this.PUFFS + k, zero); continue; }
        const u = ((t * 0.12 + c.ph + k / this.PUFFS) % 1);
        const sz = 1.2 + u * 4.5;
        m4.compose(v(c.x + Math.sin(u * 4 + c.ph) * 2 + u * 6, LAND_Y + 2 + u * 26, c.z + Math.cos(u * 3 + c.ph) * 2), q, v(sz, sz * 0.8, sz));
        this.smoke.setMatrixAt(i * this.PUFFS + k, m4);
      }
    });
    this.smoke.instanceMatrix.needsUpdate = true;
    this.wreckFires.forEach((f, i) => {
      const fl = 0.8 + Math.sin(t * 13 + f.ph * 7) * 0.15 + Math.sin(t * 7.3 + f.ph) * 0.1;
      m4.compose(v(f.x, LAND_Y + 2.4 + fl * 0.4, f.z), q, v(fl, fl * 1.3, fl));
      this.fire.setMatrixAt(i, m4);
    });
    this.fire.instanceMatrix.needsUpdate = true;
  }

  // War or peace: the land's colors, the trees, the wreckage and the haze.
  setPeace(peace) {
    this.peace = peace;
    const ca = this.groundGeo.attributes.color;
    ca.array.set(peace ? this.groundColors.peace : this.groundColors.war);
    ca.needsUpdate = true;
    this.hillMat.color.setHex(peace ? 0x4a8a3a : 0x6a5a40);
    const T = this.trees, col = new THREE.Color(), zero = new THREE.Matrix4().makeScale(0, 0, 0);
    if (!T.index) T.index = new Map(TREES.map((t, i) => [t, i]));
    const deadAt = (t) => !peace && T.dead[T.index.get(t)];
    TREES.forEach((t, i) => {
      const d = !peace && T.dead[i];
      T.trunks.setColorAt(i, col.setRGB(d ? 0.38 : 1, d ? 0.34 : 1, d ? 0.32 : 1));
      if (!T.base) T.base = { branches: [] };
      for (let b = 0; b < 2; b++) {
        if (!T.base.branches[i * 2 + b]) { const mm = new THREE.Matrix4(); T.branches.getMatrixAt(i * 2 + b, mm); T.base.branches[i * 2 + b] = mm; }
        T.branches.setMatrixAt(i * 2 + b, d ? T.base.branches[i * 2 + b] : zero);
      }
    });
    T.trunks.instanceColor.needsUpdate = true;
    T.branches.instanceMatrix.needsUpdate = true;
    // Leaves and pine needles: hidden on dead trees (remember where they go)
    for (const [mesh, list] of [[T.leaves, T.oaks], [T.cones, T.pines]]) {
      if (!mesh.userData.base) mesh.userData.base = Array.from({ length: mesh.count }, (_, k) => { const mm = new THREE.Matrix4(); mesh.getMatrixAt(k, mm); return mm; });
      list.forEach((t, i) => { for (let b = 0; b < 2; b++) mesh.setMatrixAt(i * 2 + b, deadAt(t) ? zero : mesh.userData.base[i * 2 + b]); });
      mesh.instanceMatrix.needsUpdate = true;
    }
    if (this.waste) this.waste.group.visible = !peace;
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

  // A small dark pistol, held like the rifle (pointing along -y from the hand).
  pistolMesh() {
    const grp = new THREE.Group();
    const metal = WorldScene.mat(0x2a2c30, { metalness: 0.5, roughness: 0.4 }), grip = WorldScene.mat(0x5a3a22);
    WorldScene.box(grp, 0.07, 0.34, 0.08, metal, 0, -0.2, 0.04);   // barrel and slide
    WorldScene.box(grp, 0.07, 0.1, 0.16, grip, 0, -0.06, -0.04);   // grip
    return grp;
  }

  // sniper: the longer sniper rifle with a bigger scope and an olive stock.
  rifleMesh(sniper = false) {
    const g = new THREE.Group(), M = WorldScene.mat;
    const len = sniper ? 1.3 : 0.95;
    WorldScene.box(g, 0.07, len, 0.09, M(0x2a2a2a), 0, -len / 2 + 0.02, 0.04);  // barrel and body
    WorldScene.box(g, 0.1, 0.4, 0.14, M(sniper ? 0x4a5a3a : 0x7a4a22), 0, 0.05, 0.02); // stock
    WorldScene.box(g, sniper ? 0.08 : 0.05, sniper ? 0.3 : 0.12, sniper ? 0.08 : 0.2, M(0x3a3a3a), 0, -0.4, sniper ? 0.14 : 0.12); // scope
    return g;
  }

  // Houses with roofs, a well in each square, a signpost
  buildTowns() {
    const M = WorldScene.mat, B = WorldScene.box;
    for (const h of HOUSES) {
      const g = new THREE.Group();
      g.position.set(h.x, LAND_Y, h.z);
      g.rotation.y = h.yaw;
      B(g, h.w, h.h, h.d, M(h.wall), 0, h.h / 2, 0);
      const roof = new THREE.Mesh(WorldScene.roofGeometry(h.w, h.d, 2.2), M(h.roof, { flatShading: true }));
      roof.position.y = h.h;
      g.add(roof);
      B(g, 1.1, 2, 0.1, M(0x6a4424), 0, 1, h.d / 2 + 0.02);                    // door (faces the square)
      for (const x of [-1.5, 1.5]) B(g, 0.8, 0.8, 0.1, M(0x9fd8ff, { emissive: 0x202830 }), x, 2, h.d / 2 + 0.02);
      B(g, 0.6, 1.2, 0.6, M(0x8a5a4a), h.w * 0.3, h.h + 1.2, -h.d * 0.15);     // chimney
      g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      this.scene.add(g);
    }
    for (const w of WELLS) {
      const g = new THREE.Group();
      g.position.set(w.x, LAND_Y, w.z);
      const stone = M(0x9a9490);
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.3, 1, 12, 1, true), stone); ring.position.y = 0.5; g.add(ring);
      const water = new THREE.Mesh(new THREE.CircleGeometry(1.1, 12).rotateX(-Math.PI / 2), M(0x2a6aa0)); water.position.y = 0.6; g.add(water);
      for (const x of [-1.1, 1.1]) B(g, 0.15, 2.2, 0.15, M(0x6a4424), x, 1.1, 0);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(1.7, 0.9, 4), M(0xa83a2a)); roof.position.y = 2.6; roof.rotation.y = Math.PI / 4; g.add(roof);
      g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      this.scene.add(g);
      // Town name sign floating over the square
      const is = ISLANDS.find((i) => i.id === w.town);
      const sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: canvasTexture(512, 128, (c) => {
        c.fillStyle = 'rgba(0,0,0,0.55)'; c.beginPath(); c.roundRect(8, 8, 496, 112, 24); c.fill();
        c.fillStyle = '#fff'; c.font = 'bold 56px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(`🏠 ${is.name}`, 256, 66);
      }), transparent: true, depthWrite: false }));
      sign.position.set(w.x, LAND_Y + 12, w.z - is.r * 0.56);
      sign.scale.set(14, 3.5, 1);
      this.scene.add(sign);
    }
    // "!" and "?" markers over quest givers (one sprite each, swapped as needed)
    const mark = (ch, color) => new THREE.SpriteMaterial({ map: canvasTexture(128, 128, (c) => {
      c.fillStyle = color; c.beginPath(); c.arc(64, 64, 56, 0, 7); c.fill();
      c.lineWidth = 8; c.strokeStyle = '#000'; c.stroke();
      c.fillStyle = '#000'; c.font = 'bold 96px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(ch, 64, 70);
    }), transparent: true, depthWrite: false });
    this.markMats = { '!': mark('!', '#ffd23f'), '?': mark('?', '#80ff80') };
    this.marks = new Map();
  }

  // Red Army camps: tents, sandbags, watchtowers, and a flag that turns blue
  // when you free the camp.
  // The dungeon under each Red Army camp: a stone archway over steps going down
  // into the dark, with a skull, red torches and the dungeon's name.
  buildCampDungeons() {
    const M = WorldScene.mat, B = WorldScene.box;
    for (const [id, lv] of Object.entries(CAMP_DUNGEONS)) {
      const d = campDoor(id), level = LEVELS[lv];
      const g = new THREE.Group();
      g.position.set(d.x, LAND_Y, d.z - 3);
      const stone = M(0x5a5460), dark = new THREE.MeshBasicMaterial({ color: 0x050308 });
      B(g, 6, 4.2, 4, stone, 0, 2.1, -1);                 // the block over the stairs
      B(g, 2.6, 3, 0.1, dark, 0, 1.5, 1.02);              // the doorway
      for (let k = 0; k < 4; k++) B(g, 2.4, 0.12, 0.5, M(0x3a3640), 0, 0.06 - k * 0.0, 1.3 + k * 0.5 - 0.3).position.y = 0.05;
      B(g, 6.6, 0.6, 4.6, stone, 0, 4.5, -1);
      B(g, 0.9, 0.8, 0.8, M(0xe8e4d8), 0, 5.2, 1.0);      // skull
      for (const x of [-0.2, 0.2]) B(g, 0.2, 0.2, 0.05, dark, x, 5.3, 1.42);
      for (const x of [-3.4, 3.4]) {
        B(g, 0.9, 5, 0.9, stone, x, 2.5, 0.8);
        B(g, 0.15, 0.6, 0.15, M(0x5a3a1a), x, 3.6, 1.35);
        B(g, 0.25, 0.3, 0.25, M(level.theme.light, { emissive: level.theme.light }), x, 4.0, 1.4);
      }
      g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      this.scene.add(g);
      const sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: canvasTexture(512, 128, (c) => {
        c.fillStyle = 'rgba(40,0,0,0.7)'; c.beginPath(); c.roundRect(8, 8, 496, 112, 24); c.fill();
        c.fillStyle = '#fff'; c.font = 'bold 46px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(`💀 ${level.name}`, 256, 66);
      }), transparent: true, depthWrite: false }));
      sign.position.set(d.x, LAND_Y + 8, d.z - 3);
      sign.scale.set(12, 3, 1);
      this.scene.add(sign);
    }
  }

  buildCamps() {
    const M = WorldScene.mat, B = WorldScene.box;
    this.campFlags = {};
    this.buildCampDungeons();
    for (const is of ISLANDS.filter((i) => i.camp)) {
      const g = new THREE.Group();
      g.position.set(is.x, LAND_Y, is.z);
      const canvas = M(0x6a5a3a), sand = M(0xc8b080), wood = M(0x5a4030);
      for (let k = 0; k < 5; k++) {
        const a = k * 1.26 + 0.3, d = is.r * 0.38;
        const tent = new THREE.Mesh(new THREE.ConeGeometry(2.6, 2.6, 4), canvas);
        tent.position.set(Math.cos(a) * d, 1.3, Math.sin(a) * d); tent.rotation.y = a; g.add(tent);
      }
      for (let k = 0; k < 10; k++) { const a = k * 0.63; B(g, 1.4, 0.7, 0.8, sand, Math.cos(a) * is.r * 0.2, 0.35, Math.sin(a) * is.r * 0.2).rotation.y = -a; }
      for (const [x, z] of [[-1, -1], [1, 1]]) {
        const tx = x * is.r * 0.55, tz = z * is.r * 0.45;
        for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) B(g, 0.3, 7, 0.3, wood, tx + dx, 3.5, tz + dz);
        B(g, 3, 0.3, 3, wood, tx, 7, tz);
        B(g, 3.2, 0.3, 3.2, M(0x8a2a2a), tx, 9, tz);
      }
      B(g, 0.2, 10, 0.2, M(0xcccccc), 0, 5, 0);
      const flag = B(g, 3.2, 2, 0.06, M(0xd03020), 1.7, 9, 0);
      g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      this.scene.add(g);
      this.campFlags[is.id] = flag;
    }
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
  // Each player's vehicle. Jet, quadcopter and rocket come from the Airplanes
  // game's models; the helicopter and car are built here.
  buildJet(i) {
    const kind = this.w.jets[i].craft;
    const color = [0x2a6ae0, 0x2a9a4a][i];
    if (kind === 'heli' || kind === 'car') {
      const parts = kind === 'heli' ? this.buildHeli(color) : this.buildCar(color);
      parts.kind = kind;
      parts.interior = this.buildVehicleInterior(kind);
      parts.root.add(parts.interior);
      parts.root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      this.scene.add(parts.root);
      return parts;
    }
    const quad = kind === 'quad';
    const craftId = quad ? 'quad' : kind === 'rocket' ? 'rocket' : 'plane';
    const p = { color, team: 0, name: 'YOU', craftId,
      craft: { ...(CRAFTS[craftId] || CRAFTS.plane), design: { wings: 'swept', trim: 0xf2f2f2, armor: 0 } } };
    const parts = this.sky.buildPlane(p);
    parts.kind = kind;
    parts.tag.visible = false;
    parts.interior = this.buildVehicleInterior(kind);
    parts.root.add(parts.interior);
    if (kind === 'rocket') {
      parts.room = this.buildRocketRoom();
      this.scene.add(parts.room);
    }
    if (parts.glass) {
      parts.glass.transparent = true;
      parts.glass.opacity = 0.38;
      parts.glass.depthWrite = false;
    }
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
    if (!quad) { parts.root.add(gear); parts.gear = gear; }
    return parts;
  }

  buildVehicleInterior(kind) {
    const interior = new THREE.Group();
    const leather = WorldScene.mat(0x9a5837), cushion = WorldScene.mat(0xc78652);
    const wood = WorldScene.mat(0x68452e), brass = WorldScene.mat(0xd8ad68);
    const lamp = new THREE.MeshBasicMaterial({ color: 0xffc76a });
    const box = (w, h, d, mat, x, y, z) => WorldScene.box(interior, w, h, d, mat, x, y, z);
    const seat = (x, y, z, scale = 1) => {
      box(0.58 * scale, 0.14 * scale, 0.58 * scale, cushion, x, y, z);
      box(0.58 * scale, 0.66 * scale, 0.14 * scale, leather, x, y + 0.32 * scale, z - 0.22 * scale);
      box(0.08 * scale, 0.48 * scale, 0.16 * scale, wood, x - 0.34 * scale, y + 0.2 * scale, z - 0.2 * scale);
      box(0.08 * scale, 0.48 * scale, 0.16 * scale, wood, x + 0.34 * scale, y + 0.2 * scale, z - 0.2 * scale);
    };
    if (kind === 'car') {
      seat(-0.43, 0.4, 0.18, 0.72);
      seat(0.43, 0.4, 0.18, 0.72);
      box(1.25, 0.12, 0.28, wood, 0, 0.77, 0.66);
      box(0.72, 0.28, 0.12, wood, 0, 0.7, 0.5);
      box(0.48, 0.05, 0.48, leather, 0, 0.38, -0.58);
      box(0.18, 0.08, 0.18, lamp, 0, 0.9, 0.65);
    } else if (kind === 'heli') {
      seat(-0.34, 0.12, 1.15, 0.62);
      seat(0.34, 0.12, 1.15, 0.62);
      box(1.05, 0.2, 0.22, wood, 0, 0.62, 1.68);
      box(0.72, 0.09, 0.18, brass, 0, 0.75, 1.62);
      box(0.18, 0.12, 0.16, lamp, 0, 0.83, 1.64);
    } else if (kind === 'quad') {
      seat(0, 0.34, -0.12, 0.5);
      box(0.62, 0.12, 0.24, wood, 0, 0.65, 0.48);
      box(0.42, 0.06, 0.08, brass, 0, 0.74, 0.45);
      box(0.12, 0.08, 0.12, lamp, 0, 0.8, 0.48);
    } else if (kind === 'rocket') {
      seat(0, 0.45, 1.68, 0.42);
      box(0.42, 0.12, 0.12, wood, 0, 0.72, 2.08);
      box(0.28, 0.06, 0.05, brass, 0, 0.81, 2.05);
      box(0.08, 0.08, 0.06, lamp, 0, 0.88, 2.04);
    } else {
      seat(0, -0.04, 1.45, 0.78);
      box(0.78, 0.18, 0.24, wood, 0, 0.12, 2.18);
      box(0.56, 0.07, 0.08, brass, 0, 0.24, 2.14);
      box(0.12, 0.1, 0.08, lamp, 0, 0.31, 2.12);
    }
    return interior;
  }

  buildRocketRoom() {
    const room = new THREE.Group();
    const lowerDeck = new THREE.Group(), upperDeck = new THREE.Group(), ladder = new THREE.Group();
    room.add(lowerDeck, upperDeck, ladder);
    let bucket = lowerDeck;
    const wall = WorldScene.mat(0x687a80), trim = WorldScene.mat(0xd8ad68);
    const cutawayWall = new THREE.MeshStandardMaterial({ color: 0x82999b, roughness: 0.72, transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide });
    const floor = WorldScene.mat(0x68452e), cushion = WorldScene.mat(0xc78652);
    const upholstery = WorldScene.mat(0x9a5837), panel = WorldScene.mat(0x28383d);
    const upperFloor = new THREE.MeshStandardMaterial({ color: 0x9fc8c0, roughness: 0.65, transparent: true, opacity: 0.42, depthWrite: false });
    const glow = new THREE.MeshBasicMaterial({ color: 0xffc76a });
    const box = (w, h, d, mat, x, y, z) => WorldScene.box(bucket, w, h, d, mat, x, y, z);
    const deck = (y, mat, target) => {
      bucket = target;
      box(5.1, 0.14, 5.5, mat, 0, y, 0);
      box(0.16, 2.05, 5.5, wall, -2.55, y + 1.08, 0);
      box(0.16, 2.05, 5.5, cutawayWall, 2.55, y + 1.08, 0);
      for (const z of [-2.72, 2.72]) {
        for (const x of [-1.65, 1.65]) box(1.7, 2.05, 0.14, wall, x, y + 1.08, z);
      }
      box(0.12, 0.45, 5.5, trim, -2.55, y + 0.24, 0);
      box(0.12, 0.45, 5.5, trim, 2.55, y + 0.24, 0);
      for (const z of [-2.72, 2.72]) {
        box(0.12, 0.14, 3.3, trim, 0, y + 2.12, z);
      }
    };
    deck(-1.0, floor, lowerDeck);
    deck(1.2, upperFloor, upperDeck);
    bucket = ladder;
    for (const x of [1.32, 1.78]) {
      box(0.1, 2.25, 0.1, trim, x, 0.13, 0);
      for (let y = -0.86; y < 1.3; y += 0.36) box(0.56, 0.08, 0.1, trim, 1.55, y, 0);
    }
    // Furniture is kept along the left wall (-x) and the ends, so the see-through
    // right wall (the camera side), the ladder (+x) and the walkway stay clear.
    // Lower deck floor top: y -0.93. Upper deck floor top: y 1.27.
    const M = (c, extra) => WorldScene.mat(c, extra);
    const pine = M(0xb07a48), pineDark = M(0x7a5232), white = M(0xeeeae0), steel = M(0xb8bcc4);
    const counterTop = M(0x3a3a3e), blanket = M(0x3c7a9a), blanketStripe = M(0xe0c070), pillow = M(0xf4efe4);
    const curtain = M(0xc0504a), rug = M(0x9a3a3a), rugBorder = M(0xe0b060), green = M(0x3a8a3a), pot = M(0xb0603a);
    const glass = new THREE.MeshStandardMaterial({ color: 0x9fd8ff, roughness: 0.1, transparent: true, opacity: 0.55 });
    const screen = new THREE.MeshBasicMaterial({ color: 0x40d0a0 }), screen2 = new THREE.MeshBasicMaterial({ color: 0x4090ff });
    const flame = new THREE.MeshBasicMaterial({ color: 0xff7030 });
    const bulbs = [0xffc76a, 0xff8a7a, 0x8ad0ff, 0xa0ff9a].map((c) => new THREE.MeshBasicMaterial({ color: c }));
    // A round porthole on the left wall
    const porthole = (y, z) => {
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.06, 20).rotateZ(Math.PI / 2), trim);
      rim.position.set(-2.46, y, z);
      const pane = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.07, 20).rotateZ(Math.PI / 2), glass);
      pane.position.set(-2.45, y, z);
      bucket.add(rim, pane);
    };
    // Warm string lights along the top of the left wall
    const stringLights = (y) => {
      box(0.03, 0.03, 5.2, pineDark, -2.42, y, 0);
      for (let i = 0; i < 11; i++) box(0.09, 0.12, 0.09, bulbs[i % 4], -2.4, y - 0.08 - (i % 2) * 0.05, -2.4 + i * 0.48);
    };

    // ---- Lower deck: the camper's living space
    bucket = lowerDeck;
    const F = -0.93;
    // Bunk (its sleep spot is game/world.js ROCKET_BUNK, x -1.35 z -0.25):
    // a wooden frame, mattress, a striped blanket, a pillow, and a curtain.
    box(1.15, 0.3, 2.0, pineDark, -1.4, F + 0.15, -0.25);
    box(1.05, 0.16, 1.9, white, -1.4, F + 0.38, -0.25);
    box(1.07, 0.06, 1.25, blanket, -1.4, F + 0.48, 0.05);
    for (const z of [-0.25, 0.25]) box(1.08, 0.065, 0.1, blanketStripe, -1.4, F + 0.49, z);
    box(0.7, 0.12, 0.38, pillow, -1.4, F + 0.53, -0.98);
    box(0.1, 0.5, 2.0, pine, -0.85, F + 0.25, -0.25);                     // front rail
    box(0.05, 0.05, 2.1, steel, -0.85, F + 1.95, -0.25);                  // curtain rod
    box(0.04, 1.5, 0.7, curtain, -0.86, F + 1.2, -1.0);                   // curtain, drawn back
    box(0.04, 1.5, 0.35, curtain, -0.86, F + 1.2, 0.6);
    // Shelf over the bunk with books and a reading lamp
    box(0.32, 0.05, 1.6, pine, -2.3, F + 1.45, -0.3);
    [0xc04040, 0x4060c0, 0x40a060, 0xe0b040, 0x8a50b0].forEach((c, i) => box(0.24, 0.3 + (i % 2) * 0.06, 0.07, M(c), -2.3, F + 1.64 + (i % 2) * 0.03, -0.95 + i * 0.09));
    box(0.12, 0.14, 0.12, steel, -2.3, F + 1.55, 0.2);
    box(0.16, 0.12, 0.16, glow, -2.3, F + 1.68, 0.2);
    porthole(F + 1.0, -0.3);

    // Kitchenette along the left wall, toward the front: counter, sink,
    // two-burner stove, cupboards above, and a mini fridge at the end.
    box(0.62, 0.86, 1.5, pine, -2.12, F + 0.43, 1.35);
    box(0.66, 0.06, 1.54, counterTop, -2.12, F + 0.89, 1.35);
    for (const z of [0.85, 1.35, 1.85]) box(0.02, 0.6, 0.44, pineDark, -1.8, F + 0.42, z);   // cupboard doors
    box(0.4, 0.04, 0.38, steel, -2.12, F + 0.92, 0.9);                    // sink
    box(0.04, 0.24, 0.04, steel, -2.32, F + 1.04, 0.9);                   // tap
    box(0.16, 0.04, 0.04, steel, -2.24, F + 1.15, 0.9);
    for (const z of [1.45, 1.8]) {
      box(0.22, 0.03, 0.22, M(0x1a1a1a), -2.1, F + 0.93, z);              // burners
      box(0.12, 0.02, 0.12, flame, -2.1, F + 0.95, z);
    }
    box(0.18, 0.16, 0.18, M(0xd04030), -2.1, F + 1.04, 1.8);              // a red kettle
    box(0.42, 0.55, 1.5, pine, -2.24, F + 1.75, 1.35);                    // upper cupboards
    for (const z of [0.85, 1.35, 1.85]) box(0.02, 0.45, 0.44, pineDark, -2.02, F + 1.75, z);
    box(0.6, 1.25, 0.55, white, -2.12, F + 0.63, 2.35);                   // mini fridge
    box(0.03, 0.3, 0.04, steel, -1.81, F + 0.75, 2.15);
    box(0.02, 0.02, 0.5, M(0x9a9a9a), -1.81, F + 0.42, 2.35);

    // Dinette at the front: a table between two cushioned benches
    const dx = -0.25;
    box(0.9, 0.06, 0.7, pine, dx, F + 0.72, 1.6);
    box(0.08, 0.7, 0.08, steel, dx, F + 0.36, 1.6);
    for (const [z, back] of [[1.0, 0.76], [2.2, 2.46]]) {
      box(1.0, 0.42, 0.45, pineDark, dx, F + 0.21, z);
      box(0.96, 0.1, 0.42, cushion, dx, F + 0.47, z);
      box(0.96, 0.55, 0.1, upholstery, dx, F + 0.78, back);
    }
    box(0.14, 0.12, 0.14, M(0xe8e8f0), dx - 0.2, F + 0.81, 1.5);          // two mugs
    box(0.14, 0.12, 0.14, M(0x60a0d0), dx + 0.22, F + 0.81, 1.7);
    box(0.3, 0.02, 0.22, M(0xf0e8d0), dx + 0.05, F + 0.76, 1.85);         // a map

    // A rug in the middle, a plant and a coat hook by the hatch
    box(1.6, 0.02, 1.9, rugBorder, 0.15, F + 0.01, -0.3);
    box(1.4, 0.025, 1.7, rug, 0.15, F + 0.015, -0.3);
    box(0.3, 0.32, 0.3, pot, -2.15, F + 0.16, -2.35);
    box(0.5, 0.45, 0.5, green, -2.15, F + 0.55, -2.35);
    box(0.32, 0.35, 0.32, green, -2.1, F + 0.88, -2.3);
    box(0.06, 0.06, 0.12, trim, -1.25, F + 1.6, -2.62);                   // coat hook + jacket
    box(0.42, 0.7, 0.12, M(0x3a6a3a), -1.25, F + 1.22, -2.58);
    box(1.0, 0.02, 0.6, M(0x6a5a40), 0, F + 0.01, -2.2);                  // doormat
    // The hatch at the back: a door with a round window and a handle
    box(1.1, 1.9, 0.06, M(0x8a9aa0), 0, F + 0.95, -2.66);
    const hatchWin = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.08, 18).rotateX(Math.PI / 2), glass);
    hatchWin.position.set(0, F + 1.4, -2.62);
    bucket.add(hatchWin);
    box(0.08, 0.2, 0.06, trim, 0.38, F + 0.95, -2.6);
    stringLights(F + 2.05);
    porthole(F + 1.25, -1.75);
    box(0.22, 0.12, 0.22, glow, 0.1, F + 2.05, 0.4);                      // ceiling lamp

    // ---- Upper deck: the cockpit
    bucket = upperDeck;
    const U = 1.27;
    box(1.45, 0.18, 0.42, panel, 0, 1.56, 2.05);                          // flight console
    box(1.28, 0.08, 0.12, trim, 0, 1.68, 1.81);
    for (const x of [-0.38, 0, 0.38]) box(0.16, 0.1, 0.08, glow, x, 1.7, 1.98);
    box(0.42, 0.28, 0.04, screen, -0.42, 1.86, 2.2);                      // dashboard screens
    box(0.42, 0.28, 0.04, screen2, 0.42, 1.86, 2.2);
    box(0.05, 0.3, 0.05, M(0x2a2a2a), 0, 1.78, 1.75);                     // control stick
    box(0.1, 0.1, 0.1, M(0xd03030), 0, 1.95, 1.75);
    box(0.72, 0.14, 0.7, cushion, 0, 1.43, 0.95);                         // pilot's chair
    box(0.72, 0.72, 0.16, upholstery, 0, 1.83, 0.62);
    box(0.62, 0.12, 0.6, cushion, -1.35, 1.42, 1.0);                      // passenger seat
    box(0.62, 0.62, 0.14, upholstery, -1.35, 1.76, 0.72);
    box(0.95, 0.55, 0.04, M(0xe8d8b0), -2.44, U + 1.1, -0.6);             // a world map on the wall
    box(0.5, 0.3, 0.042, M(0x6aa060), -2.44, U + 1.15, -0.7);
    box(0.7, 0.9, 0.45, pineDark, -2.15, U + 0.45, -2.25);                // storage locker
    box(0.02, 0.8, 0.02, trim, -1.92, U + 0.45, -2.25);
    porthole(U + 1.1, 0.9);
    porthole(U + 1.1, -1.6);
    stringLights(U + 2.0);
    room.lowerDeck = lowerDeck;
    room.upperDeck = upperDeck;
    room.ladder = ladder;
    return room;
  }

  // Helicopter (nose +z): a rounded cabin, tail boom, a big main rotor on a
  // mast, a small tail rotor, and skids.
  buildHeli(color) {
    const root = new THREE.Group();
    root.rotation.order = 'YXZ';
    const body = WorldScene.mat(color), white = WorldScene.mat(0xf2f2f2), dark = WorldScene.mat(0x222428);
    const glass = new THREE.MeshStandardMaterial({ color: 0x9fd8ff, roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.38, depthWrite: false });
    const cabinMat = new THREE.MeshStandardMaterial({ color, roughness: 0.45, transparent: true });
    const cabin = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12).scale(1.05, 0.95, 1.6), cabinMat);
    root.add(cabin);
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.8, 14, 10).scale(0.95, 0.75, 0.9), glass);
    nose.position.set(0, 0.15, 1.1);
    root.add(nose);
    const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.32, 4.2, 10).rotateX(Math.PI / 2), body);
    boom.position.set(0, 0.25, -3.1);
    root.add(boom);
    WorldScene.box(root, 0.08, 1.1, 0.7, white, 0, 0.75, -5.0);                 // tail fin
    WorldScene.box(root, 1.4, 0.07, 0.45, white, 0, 0.3, -4.7);                 // tail plane
    WorldScene.box(root, 0.22, 0.5, 0.22, dark, 0, 1.15, 0);                    // rotor mast
    const rotor = new THREE.Group();
    rotor.position.set(0, 1.45, 0);
    for (const a of [0, Math.PI / 2]) { const b = WorldScene.box(rotor, 8.4, 0.05, 0.32, dark, 0, 0, 0); b.rotation.y = a; }
    root.add(rotor);
    const tail = new THREE.Group();
    tail.position.set(0.12, 0.75, -5.05);
    for (const a of [0, Math.PI / 2]) { const b = WorldScene.box(tail, 0.04, 1.3, 0.14, dark, 0, 0, 0); b.rotation.x = a; }
    root.add(tail);
    for (const x of [-0.75, 0.75]) {                                            // skids
      WorldScene.box(root, 0.1, 0.1, 2.8, dark, x, -1.08, 0.1);
      for (const z of [-0.7, 0.8]) WorldScene.box(root, 0.07, 0.35, 0.07, dark, x * 0.85, -0.9, z);
    }
    return { root, body, cabin, rotors: [rotor], tailRotor: tail };
  }

  // Car (nose +z): body, cabin with windows, four wheels, lights.
  buildCar(color) {
    const root = new THREE.Group();
    root.rotation.order = 'YXZ';
    const body = WorldScene.mat(color), dark = WorldScene.mat(0x1a1a1a), trim = WorldScene.mat(0xd8dce2);
    const roofMat = new THREE.MeshStandardMaterial({ color, roughness: 0.45, transparent: true });
    const glass = new THREE.MeshStandardMaterial({ color: 0x9fd8ff, roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.38, depthWrite: false });
    WorldScene.box(root, 1.9, 0.6, 4.0, body, 0, 0.2, 0);                       // body
    const roof = WorldScene.box(root, 1.72, 0.14, 2.0, roofMat, 0, 1.04, -0.25);
    for (const x of [-0.82, 0.82]) for (const z of [-1.22, 0.72])
      WorldScene.box(root, 0.12, 0.52, 0.12, body, x, 0.78, z);                 // window pillars
    WorldScene.box(root, 1.6, 0.42, 0.06, glass, 0, 0.78, 0.77);               // windshield
    WorldScene.box(root, 1.6, 0.4, 0.06, glass, 0, 0.78, -1.27);               // rear window
    for (const x of [-0.86, 0.86]) WorldScene.box(root, 0.04, 0.38, 1.6, glass, x, 0.8, -0.25);   // side windows
    WorldScene.box(root, 1.95, 0.18, 0.12, trim, 0, 0.0, 2.02);                // bumpers
    WorldScene.box(root, 1.95, 0.18, 0.12, trim, 0, 0.0, -2.02);
    const lamp = new THREE.MeshBasicMaterial({ color: 0xfff4c0 }), tailLamp = new THREE.MeshBasicMaterial({ color: 0xff2a2a });
    for (const x of [-0.65, 0.65]) {
      WorldScene.box(root, 0.36, 0.16, 0.05, lamp, x, 0.3, 2.01);
      WorldScene.box(root, 0.36, 0.14, 0.05, tailLamp, x, 0.3, -2.01);
    }
    const wheels = [];
    for (const [x, z] of [[-0.95, 1.3], [0.95, 1.3], [-0.95, -1.3], [0.95, -1.3]]) {
      const w = new THREE.Group();
      w.position.set(x, -0.1, z);
      const tyre = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.32, 14).rotateZ(Math.PI / 2), dark);
      w.add(tyre);
      WorldScene.box(w, 0.34, 0.5, 0.1, trim, 0, 0, 0);                         // hub spoke, shows the spin
      root.add(w);
      wheels.push(w);
    }
    return { root, body, wheels, cabinRoof: roof };
  }

  // The Vehicle Garage beside the home runway: a glowing pad under a little
  // open shed with a wrench sign. Stand on it and press Y to swap vehicles.
  buildGarage() {
    const g = this.w.garage;
    if (!g) return;
    const grp = new THREE.Group();
    grp.position.set(g.x, LAND_Y, g.z);
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 0.08, 28), new THREE.MeshBasicMaterial({ color: 0xffc830, transparent: true, opacity: 0.55 }));
    pad.position.y = 0.05;
    grp.add(pad);
    const post = WorldScene.mat(0x5a5f68), roof = WorldScene.mat(0xc8402a);
    for (const [x, z] of [[-2.4, -2.4], [2.4, -2.4], [-2.4, 2.4], [2.4, 2.4]]) WorldScene.box(grp, 0.2, 3.2, 0.2, post, x, 1.6, z);
    WorldScene.box(grp, 5.4, 0.25, 5.4, roof, 0, 3.3, 0);
    const c = document.createElement('canvas');
    c.width = 256; c.height = 96;
    const x2 = c.getContext('2d');
    x2.fillStyle = '#1c2230'; x2.fillRect(0, 0, 256, 96);
    x2.fillStyle = '#ffc830'; x2.font = 'bold 40px sans-serif'; x2.textAlign = 'center'; x2.textBaseline = 'middle';
    x2.fillText('🔧 GARAGE', 128, 50);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.2), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
    sign.position.set(0, 4.2, 0);
    grp.add(sign);
    this.garageSign = sign;
    this.garagePad = pad;
    this.scene.add(grp);
  }

  // Shake the view of whoever felt it (everyone, if no one in particular).
  shakeFor(hero, amount) {
    for (const view of this.views) if (!hero || view.hero === hero) view.shake = Math.max(view.shake, amount);
  }

  // ---------------------------------------------------------------- people and monsters
  // Shared tail for figures built here: shadows, contact shadow, add to the scene
  finishFigure(fig, e) {
    fig.root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    const sh = new THREE.Mesh(new THREE.CircleGeometry(e.r * 1.1, 16).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25, depthWrite: false }));
    fig.shadow = sh;
    this.scene.add(sh);
    fig.root.rotation.order = 'YXZ';
    this.scene.add(fig.root);
    fig.kind = e.kind;
    return fig;
  }

  buildFigure(e) {
    if (e.kind === 'villager') {
      const fig = this.dg.buildHumanoid({ ...e.look });
      this.dg.addEyes(fig, 0x222244);
      if (e.giver) fig.head.add(DungeonScene.box(0.5, 0.08, 0.5, WorldScene.mat(0x5a3a1a), 0.43)).position.y = 0.43;   // a hat
      return this.finishFigure(fig, e);
    }
    if (e.kind === 'duelist' && e.boxer) {
      // A Red Army boxing champion: bare-chested, red shorts and big red gloves
      const fig = this.dg.buildHumanoid({ skin: 0xc68642, shirt: 0xc68642, pants: 0xc81e1e, hair: 0x111111 });
      this.dg.addEyes(fig, 0x101010);
      const glove = WorldScene.mat(0xd01818);
      fig.mats.push(glove);
      fig.hand.add(DungeonScene.box(0.3, 0.3, 0.3, glove, 0.05));
      fig.offHand.add(DungeonScene.box(0.3, 0.3, 0.3, glove, 0.05));
      fig.body.add(DungeonScene.box(0.5, 0.1, 0.3, WorldScene.mat(0xffd23f), 0.62));   // a belt
      return this.finishFigure(fig, e);
    }
    if (e.kind === 'duelist' && e.bone) {
      // The Bone Knight: a skeleton in black armor with a sword
      const fig = this.dg.buildHumanoid({ skin: 0xe8e4d8, shirt: 0x1a1a22, pants: 0x1a1a22 });
      this.dg.addEyes(fig, 0xff3030, 0.24, true);
      fig.head.add(DungeonScene.box(0.46, 0.2, 0.46, WorldScene.mat(0x2a2a30), 0.42));
      const sword = this.dg.weaponMesh('sword');
      sword.rotation.x = -0.7;
      fig.hand.add(sword);
      return this.finishFigure(fig, e);
    }
    if (e.kind === 'duelist') {
      // Swordsmen: dark armor, a cape, a helmet with a plume, and a sword
      const boss = e.boss || e.challenger;
      const fig = this.dg.buildHumanoid({ skin: 0xe0ac69, shirt: boss ? 0x2a2a3a : 0x8a2a2a, pants: 0x2a2a2a, hair: 0x2a1a0a });
      this.dg.addEyes(fig, 0x101010);
      const steel = WorldScene.mat(0x9aa0aa, { metalness: 0.5, roughness: 0.4 });
      fig.mats.push(steel);
      fig.head.add(DungeonScene.box(0.46, 0.2, 0.46, steel, 0.42));
      fig.head.add(DungeonScene.box(0.08, 0.25, 0.3, WorldScene.mat(boss ? 0xffd23f : 0xd03020), 0.62));
      fig.body.add(DungeonScene.box(0.5, 0.36, 0.3, steel, 1.08));
      const cape = new THREE.Group(); cape.position.set(0, 1.16, -0.15);
      cape.add(DungeonScene.box(0.46, 0.85, 0.04, WorldScene.mat(boss ? 0x5a1a8a : 0x8a1a1a)));
      fig.body.add(cape);
      fig.cape = cape;
      const sword = this.dg.weaponMesh('sword');
      sword.rotation.x = -0.7;
      fig.hand.add(sword);
      return this.finishFigure(fig, e);
    }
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
    // Walkers stand on the flat ground (or up a sniper tower)
    fig.root.position.y += LAND_Y + (e.elev || 0);
    fig.shadow.position.y = LAND_Y + (e.elev || 0) + 0.02;
    const t = this.time;
    if (e.kind === 'hero') {
      fig.root.visible = fig.root.visible && (!e.inJet || e.inRocket);
      fig.shadow.visible = (!e.inJet || e.inRocket) && e.alive;
      // Fists: jab, cross, then a big hook
      if ((e.melee === 'fists' || e.fistMode) && e.swingT > 0) {
        const k = 1 - e.swingT / 0.22;
        const arm = e.combo === 2 ? fig.arms[0] : fig.arms[1];
        if (e.combo === 0) { fig.arms[1].rotation.set(-Math.PI / 2, -0.9 + k * 1.6, 0); fig.body.rotation.y = 0.5 - k; }
        else { arm.rotation.set(-Math.PI / 2, 0, 0); arm.position.z = Math.sin(Math.min(1, k) * Math.PI) * 0.3; }
      } else if ((e.melee === 'fists' || e.fistMode)) {
        // Guard up
        fig.arms[0].rotation.x = -1.1 + Math.sin(t * 3) * 0.05;
        fig.arms[1].rotation.x = -1.2 + Math.sin(t * 3 + 1) * 0.05;
        fig.arms[0].position.z = fig.arms[1].position.z = 0;
      }
    }
    if (e.kind === 'duelist') {
      // Sword raised during the wind-up, swung down on the strike, held across on guard
      const a = fig.arms[1];
      if (e.state === 'windup') { a.rotation.set(-Math.PI * 0.95, 0, 0); fig.body.rotation.x = -0.1; }
      else if (e.state === 'recover' && e.stateT < 0.25) { a.rotation.set(-0.5, 0, 0); fig.body.rotation.x = 0.25; }
      else if (e.state === 'guard') { a.rotation.set(-1.4, 0.9, 0); fig.arms[0].rotation.set(-1.2, -0.5, 0); }
      else a.rotation.x = -0.9 + Math.sin(t * 3) * 0.05;
      if (fig.cape) fig.cape.rotation.x = e.moving ? -0.4 : -0.06;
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
      case 'heroHit': dg.burst(at(e.hero, LAND_Y + 1), 0xff3030, 8, { speed: 2.5 }); this.shakeFor(e.hero, 0.25); break;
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
        this.shakeFor(this.w.hero, 1.4);
        break;
      }
      case 'landed': case 'takeoff': {
        const j = this.w.jet;
        dg.burst({ x: j.x, y: LAND_Y + 0.3, z: j.z }, 0xd8c8a0, 14, { speed: 3, up: 1.5, size: 0.4, life: 0.9 });
        break;
      }
      case 'snipe': {
        const geo = new THREE.BufferGeometry().setFromPoints([v(e.from.x, e.from.y, e.from.z), v(e.to.x, e.to.y, e.to.z)]);
        const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xfff0a0, transparent: true }));
        this.scene.add(line);
        this.snipeLines.push({ line, t: 0 });
        dg.burst(e.to, e.hit ? 0xff5030 : 0xb09a70, e.hit ? 10 : 5, { speed: 2, up: 2, size: 0.12 });
        break;
      }
      case 'bombSplash': dg.burst({ x: e.at.x, y: e.at.y + 0.3, z: e.at.z }, 0xd0e8ff, 30, { speed: 4, up: 10, size: 0.4, life: 1.2 }); break;
      case 'missileBoom':
        dg.burst(e.at, 0xff8020, e.hit ? 30 : 12, { speed: 5, up: 3, size: 0.35, life: 0.8 });
        dg.burst(e.at, 0x777777, e.hit ? 20 : 8, { speed: 2, up: 2, size: 0.6, life: 1.2 });
        break;
      case 'trophy': case 'allTrophies': {
        const h = this.w.hero;
        for (let i = 0; i < (e.type === 'allTrophies' ? 6 : 2); i++) dg.burst({ x: h.x + rand(-4, 4), y: LAND_Y + rand(4, 9), z: h.z + rand(-4, 4) }, [0xffd23f, 0xff5070, 0x50c0ff, 0x80ff80][i % 4], 40, { speed: 6, up: 4, size: 0.18, life: 1.6, grav: 3 });
        break;
      }
      default: break;
    }
  }

  // ---------------------------------------------------------------- frame
  // Where a world point lands on screen (CSS pixels), in a player's view.
  project(p, view = this.views[0]) {
    const q = v(p.x, p.y ?? LAND_Y, p.z).project(view.camera);
    const r = view.rect;
    return { x: r.x + (q.x * 0.5 + 0.5) * r.w, y: r.y + (-q.y * 0.5 + 0.5) * r.h, behind: q.z > 1 || Math.abs(q.x) > 1.05 };
  }

  layout() {
    const W = window.innerWidth, H = window.innerHeight, n = this.views.length;
    this.views.forEach((view, i) => {
      view.rect = { x: (i * W) / n, y: 0, w: W / n, h: H };
      const aspect = view.rect.w / H;
      if (view.camera.aspect !== aspect) { view.camera.aspect = aspect; view.camera.updateProjectionMatrix(); }
    });
  }

  // Stars for the night sky: points on a big dome that only show after dark.
  buildStars() {
    const n = 700, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, up = 0.08 + Math.random() * 0.92;
      const r = 900, c = Math.sqrt(1 - up * up);
      pos.set([Math.cos(a) * c * r, up * r, Math.sin(a) * c * r], i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.stars = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size: 2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
    this.stars.frustumCulled = false;
    this.scene.add(this.stars);
  }

  // Sky, fog and light follow the world's clock (game/world.js daylight).
  updateDayNight() {
    const w = this.w;
    const day = w.daylight ?? 1, sunH = w.sunHeight ?? 1;
    const dusk = clamp(1 - Math.abs(sunH) / 0.3, 0, 1) * (sunH > -0.2 ? 1 : 0);   // near sunrise / sunset
    const sky = this.skyColor || (this.skyColor = new THREE.Color());
    sky.setHex(NIGHT_SKY).lerp(this.daySky || (this.daySky = new THREE.Color(SKY)), day);
    sky.lerp(this.duskSky || (this.duskSky = new THREE.Color(DUSK_SKY)), dusk * 0.45);
    // At war, a dusty brown haze hangs over everything
    if (!this.peace) sky.lerp(this.hazeSky || (this.hazeSky = new THREE.Color(0x8a8276)), 0.45 * (0.4 + 0.6 * day));
    this.scene.background.copy(sky);
    this.scene.fog.color.copy(sky);
    // Shorter view at night (and in the war's haze)
    const haze = this.peace ? 1 : 0.8;
    this.scene.fog.near = (120 + 100 * day) * haze;
    this.scene.fog.far = (420 + 340 * day) * haze;
    this.sun.intensity = 0.25 + 1.95 * day;
    this.sun.color.setHex(day > 0.3 ? 0xfff0d8 : 0xa8b8ff).lerp(this.duskSun || (this.duskSun = new THREE.Color(0xffb070)), dusk * 0.6);
    this.hemi.intensity = 0.4 + 0.9 * day;
    this.hemi.color.setHex(day > 0.3 ? 0xdff0ff : 0x6a7ab8);
    if (this.stars) {
      this.stars.material.opacity = clamp(1 - day * 1.6, 0, 1);
      this.stars.visible = this.stars.material.opacity > 0.01;
      const cam = this.views && this.views[0] && this.views[0].camera;
      if (cam) this.stars.position.set(cam.position.x, 0, cam.position.z);
    }
  }

  render(dt) {
    this.time += dt;
    this.dg.time = this.time;
    const w = this.w, t = this.time;
    this.layout();
    if (this.peace !== !!w.warWon) this.setPeace(!!w.warWon);   // the land heals when the war is won
    this.updateWasteland(dt);
    this.updateDayNight();
    this.seaTex.offset.x += dt * 0.004;
    if (this.radar) this.radar.rotation.y += dt * 1.5;

    // People and monsters
    const seen = new Set();
    for (const e of [...w.heroes, ...w.mobs, ...w.npcs]) {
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
    const home = w.heroes.some((h) => !h.inJet && insideHome(h.x, h.z));
    if (this.homeRoof) { this.homeRoof.visible = !home; this.homeFront.visible = !home; }
    // Quest markers over the givers, bobbing
    for (const n of w.npcs) {
      if (!n.giver) continue;
      let m = this.marks.get(n.id);
      if (!m) { m = new THREE.Sprite(this.markMats['!']); m.scale.set(1.3, 1.3, 1); this.scene.add(m); this.marks.set(n.id, m); }
      m.visible = !!n.mark;
      if (n.mark) { m.material = this.markMats[n.mark]; m.position.set(n.x, LAND_Y + 3 + Math.sin(t * 3) * 0.2, n.z); }
    }
    // Camp flags: red until you free the camp
    for (const [id, flag] of Object.entries(this.campFlags)) {
      flag.material.color.setHex(w.liberated[id] ? 0x2a5ae0 : 0xd03020);
      flag.rotation.y = Math.sin(t * 2 + flag.position.x) * 0.15;
    }
    for (const s of this.signs) s.mat.material.opacity = 0.6 + Math.sin(t * 4) * 0.25;

    this.drawJet(dt);
    this.drawShots();
    this.drawItems(dt);
    this.drawBullets();
    this.drawMissiles(dt);
    this.dg.drawParticles(dt);
    if (this.warArt) this.warArt.render(dt);
    if (this.citizenArt) this.citizenArt.render(dt);
    this.drawBombs(dt);

    const gl = this.gl, H = window.innerHeight, split = this.views.length > 1;
    if (split) gl.setScissorTest(true);
    for (const view of this.views) {
      this.updateCamera(view, dt);
      // Looking through the scope: hide your own vehicle in your own view
      const own = this.jetParts[view.hero.index], j = w.jets[view.hero.index];
      const firstPerson = view.hero.cameraMode === 'first';
      const scoping = view.hero.inJet && !view.hero.inRocket && j.alive && j.scope;
      if (own) own.root.visible = j.alive && !scoping && !view.hero.inRocket && !(firstPerson && view.hero.inJet);
      for (const hero of w.heroes) {
        const figure = this.figures.get(hero.id);
        if (figure) figure.root.visible = hero.alive && (!hero.inJet || hero.inRocket) && !(hero.id === view.hero.id && (firstPerson || hero.scope));
      }
      // The sun's shadow box follows this view's camera
      const c = view.camLook;
      const sx = Math.round(c.x), sz = Math.round(c.z);
      this.sun.target.position.set(sx, 0, sz);
      this.sun.position.set(sx - 30, 80, sz + 20);
      const r = view.rect;
      gl.setViewport(r.x, H - r.y - r.h, r.w, r.h);
      if (split) gl.setScissor(r.x, H - r.y - r.h, r.w, r.h);
      gl.render(this.scene, view.camera);
      if (own) own.root.visible = j.alive && !view.hero.inRocket;
    }
    if (split) gl.setScissorTest(false);
    gl.setViewport(0, 0, window.innerWidth, H);
  }

  drawMissiles(dt) {
    const seen = new Set();
    this.missileSmokeT -= dt;
    for (const missile of this.w.missiles) {
      seen.add(missile.id);
      let mesh = this.missileMeshes.get(missile.id);
      if (!mesh) { mesh = new THREE.Mesh(this.missileGeo, this.missileMat); this.scene.add(mesh); this.missileMeshes.set(missile.id, mesh); }
      mesh.position.set(missile.pos.x, missile.pos.y, missile.pos.z);
      mesh.lookAt(missile.pos.x + missile.dir.x, missile.pos.y + missile.dir.y, missile.pos.z + missile.dir.z);
      if (dt > 0 && this.missileSmokeT <= 0) this.dg.burst({ x: missile.pos.x - missile.dir.x, y: missile.pos.y - missile.dir.y, z: missile.pos.z - missile.dir.z }, 0xcccccc, 1, { speed: 0.3, up: 0.2, size: 0.35, life: 0.7 });
    }
    if (this.missileSmokeT <= 0) this.missileSmokeT = 0.08;
    for (const [id, mesh] of this.missileMeshes) if (!seen.has(id)) { this.scene.remove(mesh); this.missileMeshes.delete(id); }
  }

  // Falling bombs, the bomb-aim marker under each flying vehicle, and the
  // fading lines of sniper shots
  drawBombs(dt) {
    const w = this.w, seen = new Set();
    for (const b of w.bombs) {
      seen.add(b.id);
      let m = this.bombMeshes.get(b.id);
      if (!m) { m = new THREE.Mesh(this.bombGeo, this.bombMat); m.castShadow = true; this.scene.add(m); this.bombMeshes.set(b.id, m); }
      m.position.set(b.x, b.y, b.z);
      m.lookAt(b.x + b.vx, b.y + b.vy, b.z + b.vz);
    }
    for (const [id, m] of this.bombMeshes) if (!seen.has(id)) { this.scene.remove(m); this.bombMeshes.delete(id); }
    w.jets.forEach((j, i) => {
      const mk = this.markers[i], h = w.heroes[i];
      const show = h && h.inJet && j.alive && !j.landed && !j.scope && j.bombs > 0 && j.craft !== 'car';
      mk.visible = !!show;
      if (show) {
        const p = w.bombLanding(j);
        mk.position.set(p.x, groundAt(p.x, p.z).h + 0.1, p.z);
        mk.scale.setScalar(1 + Math.sin(this.time * 6) * 0.08);
      }
    });
    for (const l of this.snipeLines) { l.t += dt; l.line.material.opacity = Math.max(0, 1 - l.t / 0.25); }
    for (const l of this.snipeLines.filter((x) => x.t > 0.25)) { this.scene.remove(l.line); l.line.geometry.dispose(); l.line.material.dispose(); }
    this.snipeLines = this.snipeLines.filter((x) => x.t <= 0.25);
  }

  drawJet() {
    this.w.jets.forEach((j, i) => {
      // Swapped at the garage: build the new vehicle's model
      if (this.jetParts[i].kind !== j.craft) {
        const old = this.jetParts[i];
        this.scene.remove(old.root);
        if (old.room) {
          this.scene.remove(old.room);
          old.room.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
        }
        if (old.tag) this.scene.remove(old.tag);
        old.root.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
        this.jetParts[i] = this.buildJet(i);
      }
      this.drawOneJet(j, this.jetParts[i]);
    });
    if (this.garageSign) {
      // The sign turns to face the camera; the pad pulses.
      const cam = this.views && this.views[0] && this.views[0].camera;
      if (cam) this.garageSign.rotation.y = Math.atan2(cam.position.x - this.w.garage.x, cam.position.z - this.w.garage.z);
      this.garagePad.material.opacity = 0.4 + 0.2 * Math.sin(this.w.time * 3);
    }
  }

  drawOneJet(j, p) {
    const hero = this.w.heroes[j.index];
    const inside = j.craft === 'rocket' && hero.inRocket;
    p.root.visible = j.alive && !inside;
    if (p.room) {
      p.room.visible = j.alive && inside;
      p.room.lowerDeck.visible = hero.rocketDeck === 0;
      p.room.upperDeck.visible = hero.rocketDeck === 1;
      p.room.position.set(j.x, j.y, j.z);
      p.room.rotation.set(-j.pitch, j.yaw, j.roll);
    }
    if (!j.alive) return;
    p.root.position.set(j.x, j.y, j.z);
    p.root.rotation.set(-j.pitch, j.yaw, j.roll);
    const stationary = Math.abs(j.speed) < 0.75;
    if (p.interior) p.interior.visible = stationary;
    if (p.cabin) {
      p.cabin.material.opacity = stationary ? 0.28 : 1;
      p.cabin.material.depthWrite = !stationary;
    }
    if (p.cabinRoof) {
      p.cabinRoof.material.opacity = stationary ? 0.3 : 1;
      p.cabinRoof.material.depthWrite = !stationary;
    }
    if (p.wheels) p.wheels.forEach((w) => { w.rotation.x += j.speed / 0.45 * (1 / 60); });
    if (p.tailRotor) p.tailRotor.rotation.x += 1.1 * j.spool;
    if (p.flame) {
      p.flame.visible = j.spool > 0.05;
      p.flame.scale.set(1, 1, Math.max(0.01, (j.boosting ? 1.6 : 0.8) * (0.85 + Math.random() * 0.3) * j.spool));
    }
    if (p.jetFlames) {
      const len = (j.boosting ? 1.5 : 0.45) * (0.9 + Math.random() * 0.2) * j.spool;
      for (const fl of p.jetFlames) { fl.scale.set(1, 1, Math.max(0.01, len)); fl.visible = j.spool > 0.05; }
    }
    if (p.gear) p.gear.visible = j.landed || j.agl < 25;
    if (p.rotors) p.rotors.forEach((r, k) => { r.rotation.y += 0.75 * (k % 3 ? -1 : 1) * j.spool; });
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
        if (it.type === 'parcel') {
          WorldScene.box(m, 0.5, 0.45, 0.5, WorldScene.mat(0xc89a4a), 0, 0, 0);
          WorldScene.box(m, 0.52, 0.47, 0.1, WorldScene.mat(0xd03050), 0, 0, 0);
          WorldScene.box(m, 0.1, 0.47, 0.52, WorldScene.mat(0xd03050), 0, 0, 0);
          const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 14, 12, 1, true),
            new THREE.MeshBasicMaterial({ color: 0x80ff80, transparent: true, opacity: 0.25, depthWrite: false, side: THREE.DoubleSide }));
          beam.position.y = 7;
          m.add(beam);
        } else if (it.type === 'job' && this.citizenArt) {
          this.citizenArt.itemMesh(m, it);
        } else if (it.type === 'food') {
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
  updateCamera(view, dt) {
    const w = this.w, h = view.hero, j = w.jets[h.index], cam = view.camera;
    const firstPerson = h.cameraMode === 'first';
    let pos, look, fov = 50;
    if (w.demo) {
      const a = this.time * 0.08;
      pos = v(Math.cos(a) * 70, 38, Math.sin(a) * 70 + 10);
      look = v(0, 2, 0);
    } else if ((!h.inRocket && h.inJet && j.alive && j.scope) || (!h.inJet && h.scope)) {
      // The sniper scope: look out from the vehicle (or the tower top), zoomed in
      const sc = h.inJet ? j.scope : h.scope;
      const o = h.inJet ? { x: j.x, y: j.y - 0.5, z: j.z } : { x: h.x, y: LAND_Y + h.elev + 1.5, z: h.z };
      const d = forwardOf(sc.yaw, sc.pitch);
      view.camPos.set(o.x, o.y, o.z);
      view.camLook.set(o.x + d.x * 50, o.y + d.y * 50, o.z + d.z * 50);
      cam.position.copy(view.camPos);
      cam.up.set(0, 1, 0);
      cam.lookAt(view.camLook);
      if (Math.abs(cam.fov - 18) > 0.1) { cam.fov = 18; cam.updateProjectionMatrix(); }
      return;
    } else if (h.inRocket && j.alive) {
      if (firstPerson) {
        const fx = Math.cos(h.face), fz = Math.sin(h.face);
        pos = v(h.x, LAND_Y + h.elev + 1.45, h.z);
        look = v(h.x + fx * 16, LAND_Y + h.elev + 1.35, h.z + fz * 16);
        fov = 74;
      } else {
        const sideX = Math.cos(j.yaw), sideZ = -Math.sin(j.yaw);
        pos = v(j.x + sideX * 9, LAND_Y + h.elev + 4, j.z + sideZ * 9);
        look = v(j.x, LAND_Y + h.elev + 0.5, j.z);
      }
    } else if (h.inJet && j.alive) {
      const f = forwardOf(j.yaw, j.pitch);
      if (firstPerson) {
        const eye = j.craft === 'car' ? 0.88 : j.craft === 'heli' ? 0.45 : 0.32;
        pos = v(j.x + f.x * 0.65, j.y + eye + f.y * 0.5, j.z + f.z * 0.65);
        look = v(pos.x + f.x * 36, pos.y + f.y * 36, pos.z + f.z * 36);
        fov = 76;
      } else {
        const chase = forwardOf(j.yaw, j.pitch * 0.6);
        pos = v(j.x - chase.x * 16, j.y - chase.y * 16 + 5, j.z - chase.z * 16);
        look = v(j.x + chase.x * 25, j.y + chase.y * 25 + 1.5, j.z + chase.z * 25);
        fov = j.boosting ? 72 : 62;
        pos.y = Math.max(pos.y, groundAt(pos.x, pos.z).h + 1.5);
      }
    } else {
      if (firstPerson) {
        const fx = Math.cos(h.face), fz = Math.sin(h.face);
        pos = v(h.x, LAND_Y + (h.elev || 0) + 1.5, h.z);
        look = v(h.x + fx * 18, LAND_Y + (h.elev || 0) + 1.4, h.z + fz * 18);
        fov = 74;
      } else if (h.inBuilding) {
        // Inside a city building: look down into the room from above (the
        // building around you isn't drawn), at whatever floor you're on
        const y = LAND_Y + (h.elev || 0);
        pos = v(h.x, y + 9.5, h.z + 8);
        look = v(h.x, y + 0.4, h.z - 1.5);
      } else {
        const y = LAND_Y + (h.elev || 0);
        pos = v(h.x, y + 7.5, h.z + 12);
        look = v(h.x, y + 1.2, h.z - 5);
      }
    }
    const k = dt > 0 ? 1 - Math.exp(-(h.inJet ? 6 : 5) * dt) : 1;
    if (view.camPos.distanceTo(pos) > 120) { view.camPos.copy(pos); view.camLook.copy(look); }
    view.camPos.lerp(pos, k);
    view.camLook.lerp(look, Math.min(1, k * 1.4));
    cam.position.copy(view.camPos);
    if (view.shake > 0.01) {
      cam.position.add(v(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(view.shake * 0.4));
      view.shake *= Math.exp(-6 * dt);
    }
    cam.up.set(0, 1, 0);
    cam.lookAt(view.camLook);
    if (Math.abs(cam.fov - fov) > 0.1) { cam.fov += (fov - cam.fov) * (1 - Math.exp(-4 * dt)); cam.updateProjectionMatrix(); }
  }
}
