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
import { HeistArt } from './heist.js';
import { RanchArt } from './ranch.js';
import { MineArt } from './mine.js';
import { TunnelArt } from './tunnels.js';
import { Look } from './look.js';
import { FarCull } from './farcull.js';
import { SkyIslands, voidMask } from './skyislands.js';
import { SCOOP_T } from '../game/tunnels.js';
import { loadPeople, peopleReady, realFigure, poseReal } from './people.js';
import { Grass, groundDetailTexture } from './grass.js';
import { Scenery } from './scenery.js';
import { finishVehicle, setAnisotropy, surface, groundMaterial, cutByPits, barkMaterial, foliageTexture, needleTexture, leafMaterial, crownGeometry, firGeometry, dress } from './real.js';
import { CRATERS, CRATER_RIM, CRATER_LIP, FILLS_MAX } from '../game/world.js';
import { ISLANDS, LANDMARKS, TREES, HOUSES, WELLS, LAKES, RIVERS, WILDWOODS, MAZES, mazeAt,HOME, LAND_Y, CONTINENT_R, CAMP_DUNGEONS, campDoor, coastR, insideHome, forwardOf, groundAt, ARTY } from '../game/world.js';
import { LEVELS } from '../game/dungeon.js';
import { POWERS } from '../game/orbs.js';
import { poseElytra } from './elytra.js';
import { SmithScene } from './smith.js';
import { rules } from '../game/addons.js';
import { Sky, Environment, PALETTE, waterNormalTexture, waterMaterial, treeGeometries, hillGeometry, smoothHumanoid, smoothEyes, firstPersonArms, GEAR as LOOK } from './cozy.js';

const v = (x, y, z) => new THREE.Vector3(x, y, z);
const rand = (a, b) => a + Math.random() * (b - a);
const SKY = 0x9cdcff;
const NIGHT_SKY = 0x1a2458, DUSK_SKY = 0xffa070;   // night, and the orange of sunrise / sunset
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
    this.farCull = new FarCull(this.scene);   // skip what the fog hides (render/farcull.js)
    // One camera per player: with 2 players the screen splits left / right.
    // (Friends playing online have no camera here: net.js)
    this.views = world.locals.map((hero) => ({
      hero, camera: new THREE.PerspectiveCamera(50, 1, 0.12, 1500),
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

    // The cozy cartoon look (render/cozy.js). Neutral tone mapping keeps the
    // bright colors bright (the other games keep their own; see dispose).
    this.aniso = Math.min(4, this.gl.capabilities.getMaxAnisotropy());
    setAnisotropy(Math.min(8, this.gl.capabilities.getMaxAnisotropy()));
    this.oldToneMapping = this.gl.toneMapping;
    this.gl.toneMapping = THREE.NeutralToneMapping;
    this.look = new Look(this.gl);   // the finishing photo filter: brighter, more colorful, a soft glow (render/look.js)
    this.buildLight();
    // The Sky Islands map (game/maps.js): the land floats, the water is open sky (render/skyislands.js)
    this.skyMap = world.map === 'sky';
    this.buildSea();
    this.buildIslands();
    this.buildRivers();
    if (this.skyMap) this.skyIsles = new SkyIslands(this);
    this.buildWildwoods();
    this.buildTrees();
    this.buildWasteland();
    this.grass = world.demo ? null : new Grass(this);   // 3D grass blades around each player (render/grass.js)
    this.setPeace(!!world.warWon);
    this.scenery = new Scenery(this);   // flowers, rocks, bushes, reeds, foam, birds, butterflies, fireflies (render/scenery.js)
    this.buildHome();
    this.buildLandmarks();
    this.buildTowns();
    this.buildCamps();
    this.buildPowerVaults();
    this.buildChests();
    this.figures = new Map();
    this.shotMeshes = new Map();
    this.itemMeshes = new Map();
    // Headlights (car and excavator): one real light per player, always in
    // the scene (so the lighting never changes shape), dark until it's needed
    this.headSpots = world.jets.map(() => {
      const spot = new THREE.SpotLight(0xfff2d8, 0, 60, 0.5, 0.45, 1);
      spot.castShadow = false;
      this.scene.add(spot, spot.target);
      return spot;
    });
    this.jetParts = world.jets.map((j, i) => this.buildJet(i));
    this.buildGarage();
    this.bulletMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.15, 0.15, 3), new THREE.MeshBasicMaterial({ color: 0xffe080 }), 120);
    this.bulletMesh.frustumCulled = false;
    this.scene.add(this.bulletMesh);
    world.on((e) => { if (!this.disposed) this.effect(e); });   // (online, the world can keep going after this scene is gone)
    // The war zones' battles (render/warzones.js), bombs, and sniper shots
    this.planeCraft = CRAFTS.plane;
    this.warArt = world.war ? new WarZoneArt(this) : null;
    this.citizenArt = world.citizen ? new CitizenArt(this) : null;   // peacetime (render/citizen.js)
    this.ranchArt = world.ranch && !world.demo ? new RanchArt(this) : null;   // your land (render/ranch.js)
    this.mineArt = world.mines ? new MineArt(this) : null;   // the mines (render/mine.js)
    this.tunnelArt = world.tunnels && !world.demo ? new TunnelArt(this) : null;   // tunnels you dig (render/tunnels.js)
    this.heistArt = world.heist && !world.demo ? new HeistArt(this) : null;   // grocery stores and banks (render/heist.js)
    loadPeople();   // realistic 3D people (render/people.js), swapped in once they've loaded
    this.bombMeshes = new Map();
    this.sundialMeshes = new Map();   // sundial bombs (drawSundials)
    // Craters (updateCraters): their meshes, and the uniforms every cut material reads
    this.craterMeshes = new Map();
    this.craterU = { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) };
    this.craterN = { value: 0 };
    this.fillU = { value: Array.from({ length: FILLS_MAX }, () => new THREE.Vector4()) };   // patches /sphere filled back in
    this.fillN = { value: 0 };
    this.craterSweepT = 0;
    this.craterKey = '';
    this.bombGeo = new THREE.CapsuleGeometry(0.25, 0.8, 4, 8).rotateX(Math.PI / 2);
    this.bombMat = new THREE.MeshStandardMaterial({ color: 0x3a3a3a, roughness: 0.5, metalness: 0.4 });
    // Artillery (game/world.js ARTY): rockets, cannon shells, cluster bombs, bomblets, mortar rounds
    const metal = (c, e = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.45, metalness: 0.5, emissive: e });
    this.artyLook = {
      rockets: { geo: new THREE.CylinderGeometry(0.12, 0.12, 1.4, 8).rotateX(Math.PI / 2), mat: metal(0xd8d8d0, 0x331100) },
      cannon:  { geo: new THREE.CapsuleGeometry(0.22, 0.6, 4, 8).rotateX(Math.PI / 2), mat: metal(0xb08a30, 0x552200) },
      cluster: { geo: new THREE.CapsuleGeometry(0.4, 1.2, 4, 10).rotateX(Math.PI / 2), mat: metal(0x4a5a2a) },
      bomblet: { geo: new THREE.SphereGeometry(0.18, 8, 6), mat: metal(0x6a6a50) },
      mortar:  { geo: new THREE.CapsuleGeometry(0.18, 0.5, 4, 8).rotateX(Math.PI / 2), mat: metal(0x3a4a3a) },
      fireball: { geo: new THREE.IcosahedronGeometry(0.75, 1), mat: new THREE.MeshBasicMaterial({ color: 0xffa020 }) },   // the dragon's
    };
    this.artySmokeT = 0;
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
    this.disposed = true;
    if (this.env) this.env.dispose();
    if (this.oldToneMapping != null) this.gl.toneMapping = this.oldToneMapping;
    if (this.look) this.look.dispose();
    if (this.skyIsles) this.skyIsles.dispose();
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
    this.sunDir = new THREE.Vector3(0, 1, 0);
    // The sky dome (follows the camera) and the light it gives the world
    this.skyDome = new Sky(1200);
    s.add(this.skyDome.mesh);
    this.env = new Environment(this.gl, this.skyDome);
    this.envT = 0;
  }

  buildSea() {
    // Bright turquoise water with gentle drifting ripples
    const tex = waterNormalTexture(this.aniso);
    tex.repeat.set(9000 / 14, 9000 / 14);
    this.seaTex = tex;
    this.waterTex = [tex];
    if (this.skyMap) { this.seaMesh = null; return; }   // no sea: a sea of clouds far below (render/skyislands.js)
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2), waterMaterial(tex, PALETTE.water));
    sea.receiveShadow = true;
    this.seaMesh = sea;
    this.scene.add(sea);
  }

  // The land: one big continent (grass, with a sandy coast), lakes with sandy
  // shores, the islands in the lakes, hills, dirt town squares and camp ground.
  buildIslands() {
    const s = this.scene;
    // Plain bright colors, no textures (render/cozy.js PALETTE)
    const matte = (color) => new THREE.MeshStandardMaterial({ color, roughness: 1, metalness: 0 });
    // Photo textures (render/real.js), projected from above
    const grass = surface('grass', { mode: 'top', scale: 3.2, color: 0xd8f0b0 }), sand = surface('sand', { mode: 'top', scale: 4 }), dirt = surface('dirt', { mode: 'top', scale: 3 });
    this.realSand = sand;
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
    // (vertex colors; the material itself is white).
    const size = (CONTINENT_R + 200) * 2, seg = 170;
    const gg = new THREE.PlaneGeometry(size, size, seg, seg).rotateX(-Math.PI / 2);
    const gp = gg.attributes.position, colors = new Float32Array(gp.count * 3);
    const sandC = new THREE.Color(PALETTE.sand), grassC = new THREE.Color(PALETTE.grass);
    const lightC = new THREE.Color(PALETTE.grassLight), darkC = new THREE.Color(PALETTE.grassDark);
    // At war the land is churned brown earth with dark scorched patches; home
    // and the towns keep a little green.
    const warColors = new Float32Array(gp.count * 3), tmp = new THREE.Color();
    const white = new THREE.Color(1, 1, 1), scorchT = new THREE.Color(0.38, 0.34, 0.31), ashT = new THREE.Color(1.15, 1.12, 1.08);
    const surf = new Float32Array(gp.count * 4), surfWar = new Float32Array(gp.count * 4);
    for (let k = 0; k < gp.count; k++) {
      const x = gp.getX(k), z = gp.getZ(k), d = Math.hypot(x, z), coast = coastR(x, z);
      gp.setY(k, d < coast || this.skyMap ? LAND_Y : Math.max(-3, LAND_Y - (d - coast) * 0.25));
      // The photo textures (render/real.js groundMaterial) blended by `surf`
      // (grass, sand, dirt, mud), shaded in big soft patches by the colors
      // (near white), so it isn't one flat field.
      const sandy = this.skyMap ? 0 : clamp((d - (coast - 24)) / 8, 0, 1);   // (no beach on the edge of a sky island)
      const n = Math.sin(x * 0.013 + Math.sin(z * 0.009) * 2.3) * Math.cos(z * 0.011 - Math.sin(x * 0.007) * 1.7);
      // and, much bigger, whole fields a little yellower or deeper green
      const n2 = Math.sin(x * 0.0041 + 1.3 + Math.sin(z * 0.0033) * 2.1) * Math.cos(z * 0.0037 - Math.sin(x * 0.0029) * 1.9);
      const lit = 1 + n * 0.16 + n2 * 0.1;
      tmp.setRGB(lit * (1 + n2 * 0.12), lit * (1 - n * 0.02), lit * (1 - n * 0.08 - n2 * 0.1)).lerp(white, sandy);
      colors[k * 3] = tmp.r; colors[k * 3 + 1] = tmp.g; colors[k * 3 + 2] = tmp.b;
      surf.set([1 - sandy, sandy, 0, 0], k * 4);
      // At war: churned mud with scorched and ashy blotches; home and the
      // towns keep their grass
      const wn = Math.sin(x * 0.021 + Math.sin(z * 0.017) * 2) * Math.cos(z * 0.019 - Math.sin(x * 0.013) * 2);
      const green = this.safeGreen(x, z) * (1 - sandy);
      tmp.setRGB(1, 1, 1).lerp(scorchT, wn > 0.45 ? Math.min(1, (wn - 0.45) * 1.8) : 0).lerp(ashT, Math.max(0, -wn - 0.4) * 0.8).lerp(white, green);
      warColors[k * 3] = tmp.r; warColors[k * 3 + 1] = tmp.g; warColors[k * 3 + 2] = tmp.b;
      surfWar.set([green, sandy * 0.6, (1 - green - sandy) * 0.25, Math.max(0, 1 - green - sandy) * 0.75 + sandy * 0.4], k * 4);
    }
    gg.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    gg.setAttribute('surf', new THREE.BufferAttribute(surf, 4));
    this.groundColors = { peace: colors.slice(), war: warColors, surf: surf.slice(), surfWar };
    this.groundGeo = gg;
    // UVs in meters (every 4 m), for the fine grassy texture (render/grass.js)
    const uv = gg.attributes.uv;
    for (let k = 0; k < gp.count; k++) uv.setXY(k, gp.getX(k) / 4, gp.getZ(k) / 4);
    gg.computeVertexNormals();
    if (this.skyMap) this.voidMask = voidMask();   // where the ground is open sky
    const groundMat = groundMaterial(this.voidMask || null);
    this.groundMat = groundMat;   // render/tunnels.js cuts pits and tunnel shafts in it
    if (this.seaMesh) cutByPits(this.seaMesh.material, groundMat);   // and in the sea under the land
    const ground = new THREE.Mesh(gg, groundMat);
    ground.receiveShadow = true;
    s.add(ground);
    // Lakes: water with a sandy shore
    for (const l of this.skyMap ? [] : LAKES) {
      const shore = new THREE.Mesh(new THREE.CircleGeometry(l.r + 6, 64).rotateX(-Math.PI / 2), sand);
      shore.position.set(l.x, LAND_Y + 0.02, l.z);
      shore.receiveShadow = true;
      const lt = this.seaTex.clone();
      lt.repeat.set(l.r * 2 / 14, l.r * 2 / 14);
      this.waterTex.push(lt);
      const lake = new THREE.Mesh(new THREE.CircleGeometry(l.r, 64).rotateX(-Math.PI / 2), waterMaterial(lt, PALETTE.lake));
      lake.position.set(l.x, LAND_Y + 0.05, l.z);
      s.add(shore, lake);
    }
    // Hills: grassy or rocky, low-poly and faceted (shaped like the game's cones)
    const hillMat = surface('grass', { mode: 'tri', scale: 3.2, color: 0xd8f0b0 });
    this.hillMat = hillMat;
    const rock = surface('rock', { mode: 'tri', scale: 5, bump: 1.3 });
    for (const [i, is] of ISLANDS.entries()) {
      if (is.island && this.skyMap) {
        // A floating island: a lawn on top (the rock under it: render/skyislands.js)
        const lawn = new THREE.Mesh(new THREE.CylinderGeometry(is.r, is.r * 0.97, 0.5, 48), is.id === 'beach' ? sand : grass);
        lawn.position.set(is.x, LAND_Y + 0.01, is.z);
        lawn.receiveShadow = true;
        s.add(lawn);
      } else if (is.island) {
        // Islands sit in a lake (or out at sea, rising from the sea floor): a
        // sandy beach with grass on top
        const tall = is.offshore ? LAND_Y + 4 : 0.3;
        const beach = new THREE.Mesh(new THREE.CylinderGeometry(is.r, is.r + (is.offshore ? 9 : 2), tall, 48), sand);
        beach.position.set(is.x, LAND_Y + 0.23 - tall / 2, is.z);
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
        const hill = new THREE.Mesh(hillGeometry(h.r, h.h, i + h.r), i % 2 || is.mine ? rock : hillMat);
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
    // Photo textures: plaster walls, oak floor, plank furniture, a brick
    // fireplace and a tiled roof (render/real.js)
    const kinds = { e8dcc0: 'plaster', '7a4e26': 'planks', b08a5a: 'floor', '8a8a8a': 'brick', a83a2a: 'roof_tiles' };
    dress(g, (m) => kinds[m.color.getHexString()] || null);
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

  // Rivers: a ribbon of water between sandy banks, from a lake to the sea, and
  // their wooden bridges (game/world.js RIVERS).
  buildRivers() {
    const sand = this.realSand;
    const ribbon = (pts, w, y, uvScale) => {
      const pos = [], uv = [], idx = [];
      let s = 0;
      pts.forEach((p, k) => {
        const a = pts[Math.max(0, k - 1)], b = pts[Math.min(pts.length - 1, k + 1)];
        const tl = Math.hypot(b.x - a.x, b.z - a.z) || 1, nx = -(b.z - a.z) / tl, nz = (b.x - a.x) / tl;
        if (k) s += Math.hypot(p.x - pts[k - 1].x, p.z - pts[k - 1].z);
        pos.push(p.x + nx * w / 2, y, p.z + nz * w / 2, p.x - nx * w / 2, y, p.z - nz * w / 2);
        uv.push(0, s / uvScale, w / uvScale, s / uvScale);
        if (k) { const i = k * 2; idx.push(i - 2, i, i - 1, i - 1, i, i + 1); }
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    };
    const wood = surface('planks', { scale: 2.5, color: 0xd0a878 }), dark = surface('planks', { scale: 2.5, color: 0x8a6448 });
    for (const rv of RIVERS) {
      // (on the Sky Islands map a river is a gap in the land: just the bridges)
      if (!this.skyMap) {
        const bank = new THREE.Mesh(ribbon(rv.pts, rv.w + 9, LAND_Y + 0.02, 14), sand);
        const lt = this.seaTex.clone();
        lt.repeat.set(1, 1);
        this.waterTex.push(lt);
        const water = new THREE.Mesh(ribbon(rv.pts, rv.w, LAND_Y + 0.045, 14), waterMaterial(lt, PALETTE.lake));
        bank.receiveShadow = water.receiveShadow = true;
        this.scene.add(bank, water);
      }
      for (const b of rv.bridges) {
        // The deck runs across the river (local z), with a rail and posts on each side
        const g = new THREE.Group();
        g.position.set(b.x, LAND_Y, b.z);
        g.rotation.y = Math.atan2(-b.tz, b.tx);
        WorldScene.box(g, b.w, 0.35, b.len, wood, 0, 0.3, 0);
        for (let z = -b.len / 2 + 0.5; z < b.len / 2; z += 1.4) WorldScene.box(g, b.w + 0.2, 0.08, 0.25, dark, 0, 0.5, z);
        for (const x of [-b.w / 2, b.w / 2]) {
          WorldScene.box(g, 0.15, 0.15, b.len, wood, x, 1.3, 0);
          for (let z = -b.len / 2; z <= b.len / 2 + 0.01; z += b.len / 6) WorldScene.box(g, 0.25, 1.2, 0.25, dark, x, 0.8, z);
        }
        g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        this.scene.add(g);
      }
    }
  }

  // The Wildwoods: dark forest floor under the trees (drawn in buildTrees) and
  // a sunny grass clearing in the middle.
  buildWildwoods() {
    const floor = surface('dirt', { mode: 'top', scale: 3, color: 0x8a9a70 });
    const grass = surface('grass', { mode: 'top', scale: 3.2, color: 0xd8f0b0 });
    // Maze forests: forest floor, dirt paths, and bushy undergrowth filling
    // every wall block (the big trees on top are in TREES)
    const path = surface('dirt', { mode: 'top', scale: 3 });
    // Hedges: packed leaves all over
    const bush = surface('leaves', { mapTex: foliageTexture(true), normal: false, mode: 'tri', scale: 1.6, color: 0xc8e0a8 });
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), col = new THREE.Color();
    for (const mz of MAZES) {
      const sh = new THREE.Shape();
      for (let k = 0; k <= 96; k++) {
        const a = (k / 96) * Math.PI * 2, x = mz.x + Math.cos(a), z = mz.z + Math.sin(a), r = mz.edge(x, z) + mz.B * 0.5;
        if (k) sh.lineTo(Math.cos(a) * r, -Math.sin(a) * r); else sh.moveTo(Math.cos(a) * r, -Math.sin(a) * r);
      }
      const m = new THREE.Mesh(new THREE.ShapeGeometry(sh, 2).rotateX(-Math.PI / 2), floor);
      m.position.set(mz.x, LAND_Y + 0.025, mz.z);
      m.receiveShadow = true;
      this.scene.add(m);
      let nPath = 0, nWall = 0;
      for (const c of mz.cells) { if (c === 2) nPath++; else if (c === 1) nWall++; }
      const tiles = new THREE.InstancedMesh(new THREE.PlaneGeometry(mz.B, mz.B).rotateX(-Math.PI / 2), path, nPath);
      const bushes = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), bush, nWall * 2);
      tiles.receiveShadow = bushes.receiveShadow = bushes.castShadow = true;
      let a = 0, b = 0;
      for (let i = 0; i < mz.N; i++) for (let j = 0; j < mz.N; j++) {
        const c = mz.cells[i * mz.N + j], x = mz.x0 + i * mz.B, z = mz.z0 + j * mz.B;
        if (c === 2) { m4.makeTranslation(x, LAND_Y + 0.04, z); tiles.setMatrixAt(a++, m4); }
        else if (c === 1) {
          for (let k = 0; k < 2; k++) {
            const h = Math.sin(i * 12.9898 + j * 78.233 + k * 3.1) * 43758.5453, u = h - Math.floor(h);
            q.setFromAxisAngle(v(0, 1, 0), u * 6.28);
            m4.compose(v(x + (k - 0.5) * 2.5 * Math.cos(u * 9), LAND_Y + 1, z + (k - 0.5) * 2.5 * Math.sin(u * 9)), q, v(4.6 + u, 2.4 + u * 0.8, 4.6 + u));
            bushes.setMatrixAt(b, m4);
            bushes.setColorAt(b++, col.setRGB(0.6 + u * 0.25, 0.75 + u * 0.2, 0.6 + u * 0.2));
          }
        }
      }
      this.scene.add(tiles, bushes);
    }
    for (const f of WILDWOODS) {
      const sh = new THREE.Shape();
      for (let k = 0; k <= 96; k++) {
        const a = (k / 96) * Math.PI * 2, r = f.r * (1 + 0.14 * Math.sin(3 * a + f.ph) + 0.07 * Math.sin(7 * a + f.ph * 2));
        if (k) sh.lineTo(Math.cos(a) * r, -Math.sin(a) * r); else sh.moveTo(Math.cos(a) * r, -Math.sin(a) * r);
      }
      const m = new THREE.Mesh(new THREE.ShapeGeometry(sh, 2).rotateX(-Math.PI / 2), floor);
      m.position.set(f.x, LAND_Y + 0.025, f.z);
      const c = new THREE.Mesh(new THREE.CircleGeometry(f.clearing + 1, 32).rotateX(-Math.PI / 2), grass);
      c.position.set(f.x, LAND_Y + 0.035, f.z);
      m.receiveShadow = c.receiveShadow = true;
      this.scene.add(m, c);
    }
  }

  buildTrees() {
    const oaks = TREES.filter((t) => t.kind === 'oak'), pines = TREES.filter((t) => t.kind === 'pine');
    // Chunky low-poly round trees and stacked-cone pines (render/cozy.js), same layout as before
    // Real bark, and crowns of leaf cards cut from leaf photos (render/real.js)
    const TG = treeGeometries();
    TG.canopy = crownGeometry(40, 3).scale(1.25, 1.1, 1.25);
    TG.pine = firGeometry(5);
    TG.trunk = new THREE.CylinderGeometry(0.15, 0.26, 1, 9, 1, true);
    TG.branch = new THREE.CylinderGeometry(0.04, 0.1, 1, 6, 1, true);
    const trunkMat = barkMaterial(1, 2);
    const leafMat = leafMaterial(foliageTexture(), 0xd8f0c0);
    const pineMat = leafMaterial(needleTexture(), 0xffffff);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), col = new THREE.Color();
    const inst = (geo, mat, n) => { const m = new THREE.InstancedMesh(geo, mat, n); m.castShadow = m.receiveShadow = true; this.scene.add(m); return m; };
    const trunks = inst(TG.trunk, trunkMat, TREES.length);
    // (t.s: a Wildwood tree's extra size, game/world.js TREES)
    TREES.forEach((t, i) => { const s = t.s || 1; m4.compose(v(t.x, LAND_Y + t.h * 0.3, t.z), q, v(s, t.h * 0.6, s)); trunks.setMatrixAt(i, m4); });
    const leaves = inst(TG.canopy, leafMat, oaks.length * 2);
    oaks.forEach((t, i) => {
      const s = t.s || 1;
      q.setFromAxisAngle(v(0, 1, 0), (t.x * 7 + t.z) % 3);
      m4.compose(v(t.x, LAND_Y + t.h * 0.7, t.z), q, v(2.6 * s, 2 * s, 2.6 * s)); leaves.setMatrixAt(i * 2, m4);
      m4.compose(v(t.x, LAND_Y + t.h * 0.7 + 1.3 * s, t.z), q, v(1.6 * s, 1.2 * s, 1.6 * s)); leaves.setMatrixAt(i * 2 + 1, m4);
      const k = 0.85 + ((t.x * 13.7 + t.z * 3.1) % 1 + 1) % 1 * 0.3;
      leaves.setColorAt(i * 2, col.setRGB(k, k, k)); leaves.setColorAt(i * 2 + 1, col.setRGB(k, k, k));
    });
    q.identity();
    const cones = inst(TG.pine, pineMat, pines.length * 2);
    pines.forEach((t, i) => {
      const s = t.s || 1;
      q.setFromAxisAngle(v(0, 1, 0), (t.x * 3 + t.z * 5) % 6.28);
      m4.compose(v(t.x, LAND_Y + t.h * 0.55, t.z), q, v(1.7 * s, t.h * 0.55, 1.7 * s)); cones.setMatrixAt(i * 2, m4);
      m4.compose(v(t.x, LAND_Y + t.h * 0.9, t.z), q, v(1.2 * s, t.h * 0.45, 1.2 * s)); cones.setMatrixAt(i * 2 + 1, m4);
    });
    // At war, trees out in the battlefield are dead: no leaves, a charred trunk
    // and a couple of bare branches. They grow back in peacetime (setPeace).
    // The Wildwoods stay green.
    const dead = TREES.map((t) => !t.wild && this.safeGreen(t.x, t.z) < 0.5);
    const branches = inst(TG.branch, trunkMat, TREES.length * 2);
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
      const g = groundAt(x, z);
      if (Math.hypot(x, z) > coastR(x, z) - 25 || g.kind !== 'land' || g.bridge || g.clearing || g.maze || mazeAt(x + 6, z) || mazeAt(x - 6, z) || mazeAt(x, z + 6) || mazeAt(x, z - 6)) return false;
      if (this.safeGreen(x, z) > 0.05) return false;
      if (runways.some((r) => Math.hypot(x - r.x, z - r.z) < r.len / 2 + 15)) return false;
      if (ISLANDS.some((is) => is.mine && Math.hypot(x - is.x, z - is.z) < is.r)) return false;   // keep the quarries clear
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
    if (this.grass) this.grass.setPeace(peace);
    const ca = this.groundGeo.attributes.color;
    ca.array.set(peace ? this.groundColors.peace : this.groundColors.war);
    ca.needsUpdate = true;
    const sa = this.groundGeo.attributes.surf;
    sa.array.set(peace ? this.groundColors.surf : this.groundColors.surfWar);
    sa.needsUpdate = true;
    this.hillMat.color.setHex(peace ? 0xd8f0b0 : 0x8a6a50);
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
      // Windows: dark glass that catches the sky, in a white frame with a cross
      for (const x of [-1.5, 1.5]) {
        B(g, 0.8, 0.8, 0.08, WorldScene.glass || (WorldScene.glass = new THREE.MeshStandardMaterial({ color: 0x24323c, roughness: 0.06, metalness: 0.3, envMapIntensity: 1.6 })), x, 2, h.d / 2 + 0.02);
        const fr = WorldScene.frame || (WorldScene.frame = M(0xf2efe6));
        for (const [w, hh, dx, dy] of [[0.95, 0.08, 0, 0.44], [0.95, 0.08, 0, -0.44], [0.08, 0.95, 0.44, 0], [0.08, 0.95, -0.44, 0], [0.8, 0.05, 0, 0], [0.05, 0.8, 0, 0]]) B(g, w, hh, 0.1, fr, x + dx, 2 + dy, h.d / 2 + 0.04);
        B(g, 1.05, 0.08, 0.22, fr, x, 1.53, h.d / 2 + 0.09);   // sill
      }
      B(g, 0.6, 1.2, 0.6, M(0x8a5a4a), h.w * 0.3, h.h + 1.2, -h.d * 0.15);     // chimney
      // Plaster walls, a plank door, a brick chimney, tiled or slate roof (render/real.js)
      dress(g, (m, o) => (o === roof ? (m.color.getHSL({}).s > 0.45 ? 'roof_tiles' : 'roof_slate') : m.color.getHex() === h.wall ? 'plaster' : m.color.getHex() === 0x6a4424 ? 'planks' : m.color.getHex() === 0x8a5a4a ? 'brick' : null));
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
      dress(g, (m) => ({ '9a9490': 'brick', '6a4424': 'planks', a83a2a: 'roof_tiles' })[m.color.getHexString()] || null);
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
      dress(g, (m) => ({ '5a5460': 'rock', '3a3640': 'rock', '5a3a1a': 'planks' })[m.color.getHexString()] || null);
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

  // The power dungeons' gates (game/orbs.js): a stone gateway over steps
  // going down, trimmed and lit in the power's color, with its orb floating
  // over the top under a beam of light, and a sign with the dungeon's name.
  // Once you've won it the beam goes out and the sign says so (updatePowerVaults).
  buildPowerVaults() {
    this.vaultArt = [];
    if (!this.w.orbs || !this.w.orbs.vaults.length) return;
    if (!this.orbMeshes) this.makeOrbArt();
    const M = WorldScene.mat, B = WorldScene.box;
    const stone = M(0x6a6672), dark = new THREE.MeshBasicMaterial({ color: 0x040308 });
    for (const v of this.w.orbs.vaults) {
      const p = POWERS[v.kind], art = this.orbArt[v.kind];
      const trim = M(p.color, { emissive: p.color, emissiveIntensity: 0.55 });
      const g = new THREE.Group();
      g.position.set(v.x, LAND_Y, v.z - 3);
      B(g, 6, 4.4, 4, stone, 0, 2.2, -1);                 // the block over the stairs
      B(g, 2.6, 3.1, 0.1, dark, 0, 1.55, 1.02);           // the doorway
      B(g, 3.0, 0.22, 0.2, trim, 0, 3.2, 1.08);           // glowing frame
      for (const x of [-1.4, 1.4]) B(g, 0.22, 3.2, 0.2, trim, x, 1.6, 1.08);
      for (let k = 0; k < 4; k++) B(g, 2.4, 0.12, 0.5, M(0x45414c), 0, 0.05, 1.0 + k * 0.5);
      B(g, 6.8, 0.6, 4.8, stone, 0, 4.7, -1);
      B(g, 7, 0.14, 5, trim, 0, 4.36, -1);
      for (const x of [-3.5, 3.5]) {
        B(g, 1, 5.6, 1, stone, x, 2.8, 0.8);
        B(g, 0.5, 0.5, 0.5, trim, x, 5.9, 0.8);
      }
      // A pedestal on the roof with the orb floating over it
      B(g, 1.4, 0.6, 1.4, stone, 0, 5.3, -1);
      const float = new THREE.Group();
      float.position.set(0, 7, -1);
      const ball = new THREE.Mesh(this.orbBall, art.ball), ring = new THREE.Mesh(this.orbRing, art.ring);
      ring.rotation.x = Math.PI / 2.6;
      const halo = new THREE.Sprite(art.halo); halo.scale.set(2.4, 2.4, 1);
      const icon = new THREE.Sprite(art.icon); icon.scale.set(1, 1, 1);
      float.add(halo, ball, new THREE.Mesh(this.orbCore, art.core), ring, icon);
      float.scale.setScalar(1.5);
      g.add(float);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.6, 60, 12, 1, true), art.beam);
      beam.position.set(0, 37, -1);
      g.add(beam);
      const light = new THREE.PointLight(p.color, 18, 14, 1.6);
      light.position.set(0, 2, 2.5);
      g.add(light);
      dress(g, (m) => ({ '6a6672': 'rock', '45414c': 'rock' })[m.color.getHexString()] || null);
      g.traverse((o) => { if (o.isMesh && o.material !== art.beam && o !== ball) { o.castShadow = true; o.receiveShadow = true; } });
      this.scene.add(g);
      const signMat = (won) => new THREE.SpriteMaterial({ map: canvasTexture(512, 128, (c) => {
        c.fillStyle = won ? 'rgba(10,40,10,0.75)' : 'rgba(0,0,0,0.65)'; c.beginPath(); c.roundRect(8, 8, 496, 112, 24); c.fill();
        c.lineWidth = 6; c.strokeStyle = art.css; c.stroke();
        c.fillStyle = '#fff'; c.font = 'bold 44px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText(won ? `✅ ${p.name}: yours!` : `${p.icon} ${p.dungeon}`, 256, 66);
      }), transparent: true, depthWrite: false });
      const sign = new THREE.Sprite(signMat(false));
      sign.position.set(v.x, LAND_Y + 11.5, v.z - 4);
      sign.scale.set(12, 3, 1);
      this.scene.add(sign);
      this.vaultArt.push({ v, float, ring, halo, beam, light, sign, signMat, won: null });
    }
  }

  updatePowerVaults(t) {
    const O = this.w.orbs;
    for (const a of this.vaultArt || []) {
      const won = !!(O && O.owned[a.v.kind]);
      if (a.won !== won) {
        a.won = won;
        a.sign.material.map.dispose(); a.sign.material.dispose();
        a.sign.material = a.signMat(won);
        a.beam.visible = !won;
        a.light.intensity = won ? 6 : 18;
        a.float.scale.setScalar(won ? 0.9 : 1.5);
      }
      a.float.position.y = 7 + Math.sin(t * 2 + a.v.x) * 0.25;
      a.float.rotation.y = t * 0.8;
      a.ring.rotation.z = t * 2;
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
      dress(g, (m) => ({ '6a5a3a': 'canvas', c8b080: 'canvas', '5a4030': 'planks', '8a2a2a': 'planks' })[m.color.getHexString()] || null);
      g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      this.scene.add(g);
      this.campFlags[is.id] = flag;
    }
  }

  // Boats (game/boats.js): bob on the water, a little wake behind when moving
  updateBoats(t) {
    if (!this.w.boats) return;
    if (!this.boatMeshes) this.boatMeshes = new Map();
    const seen = new Set();
    for (const b of this.w.boats.list) {
      seen.add(b.id);
      let g = this.boatMeshes.get(b.id);
      if (!g) { g = this.boatModel(b.kind); this.scene.add(g); this.boatMeshes.set(b.id, g); }
      const sp = Math.abs(b.speed);
      g.position.set(b.x, 0.05 + Math.sin(t * 1.8 + b.id) * 0.06, b.z);
      g.rotation.set(Math.sin(t * 1.3 + b.id) * 0.04, -b.face, Math.min(0.12, sp * 0.006));
      if (g.userData.wake) { g.userData.wake.visible = sp > 1.5; g.userData.wake.scale.set(0.6 + sp * 0.08, 1, 1); }
    }
    for (const [id, g] of this.boatMeshes) if (!seen.has(id)) { this.scene.remove(g); this.boatMeshes.delete(id); }
  }

  // A boat, facing +x, its deck about 0.35 m above the water
  boatModel(kind) {
    const g = new THREE.Group(), M = WorldScene.mat, B = (w, h, d, m, x, y, z) => WorldScene.box(g, w, h, d, m, x, y, z);
    const hullShape = (len, wide) => {
      // A pointed bow (+x), square stern: a flat outline pulled up into a hull
      const s = new THREE.Shape();
      s.moveTo(-len / 2, -wide / 2); s.lineTo(len / 2 - wide * 0.9, -wide / 2); s.quadraticCurveTo(len / 2, -wide * 0.2, len / 2, 0);
      s.quadraticCurveTo(len / 2, wide * 0.2, len / 2 - wide * 0.9, wide / 2); s.lineTo(-len / 2, wide / 2); s.closePath();
      return new THREE.ExtrudeGeometry(s, { depth: 0.55, bevelEnabled: true, bevelSize: 0.12, bevelThickness: 0.1, bevelSegments: 2 }).rotateX(-Math.PI / 2).translate(0, -0.25, 0);
    };
    const hull = (len, wide, color, deck) => {
      const m = new THREE.Mesh(hullShape(len, wide), M(color));
      m.castShadow = m.receiveShadow = true;
      g.add(m);
      B(len - wide * 0.9, 0.06, wide - 0.2, M(deck), -wide * 0.35, 0.33, 0);
    };
    if (kind === 'rowboat') {
      hull(3.2, 1.3, 0x9a6438, 0xc8955a);
      for (const x of [-0.6, 0.5]) B(0.3, 0.08, 1.2, M(0x7a4e2a), x, 0.5, 0);      // seats
      for (const s of [-1, 1]) { const oar = B(0.08, 0.08, 1.8, M(0xc8955a), 0, 0.6, s * 0.9); oar.rotation.x = s * 0.5; }
    } else if (kind === 'sailboat') {
      hull(4.4, 1.6, 0xf4f4f0, 0xc8955a);
      B(4.0, 0.08, 0.06, M(0x2f6ab0), 0, 0.35, 0.82); B(4.0, 0.08, 0.06, M(0x2f6ab0), 0, 0.35, -0.82);   // stripes
      B(0.14, 5, 0.14, M(0x7a4e2a), 0.4, 2.8, 0);                                  // mast
      B(2.4, 0.1, 0.1, M(0x7a4e2a), -0.8, 0.9, 0);                                 // boom
      const sail = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(-2.4, 0), new THREE.Vector2(0, 4.2)])),
        new THREE.MeshStandardMaterial({ color: 0xfaf6ea, roughness: 1, side: THREE.DoubleSide }));
      sail.position.set(0.35, 1.0, 0.02);
      sail.castShadow = true;
      g.add(sail);
    } else {
      hull(4.2, 1.7, 0xe03a3a, 0xf0f0f0);
      B(0.1, 0.5, 1.3, new THREE.MeshStandardMaterial({ color: 0xa8d8ff, transparent: true, opacity: 0.55, roughness: 0.1 }), 0.6, 0.7, 0);   // windshield
      B(0.7, 0.5, 1.2, M(0x2a2a2e), 0, 0.55, 0);                                   // seat
      B(0.6, 0.7, 0.5, M(0x3a3a40), -2.0, 0.3, 0);                                 // motor
    }
    // The wake: a white V behind it (shown while moving)
    const wake = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(-6, 2.2), new THREE.Vector2(-6, -2.2)])).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false }));
    wake.position.set(-1.6, 0.02, 0);
    wake.visible = false;
    g.add(wake);
    g.userData.wake = wake;
    finishVehicle(g);
    return g;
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
    const color = [0x2a6ae0, 0x2a9a4a][i] ?? ((this.w.heroes[i] || {}).color || 0xd04040);   // (a friend online: their own color)
    if (kind === 'dragon') {
      const parts = this.buildDragon(i);
      parts.kind = kind;
      parts.root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      this.scene.add(parts.root);
      return parts;
    }
    if (kind === 'heli' || kind === 'car' || kind === 'digger' || kind === 'mech') {
      const parts = kind === 'heli' ? this.buildHeli(color) : kind === 'digger' ? this.buildExcavator(color) : kind === 'mech' ? this.buildMech(color) : this.buildCar(color);
      parts.kind = kind;
      parts.interior = this.buildVehicleInterior(kind);
      parts.root.add(parts.interior);
      parts.root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      parts.root.remove(parts.interior); finishVehicle(parts.root); parts.root.add(parts.interior);   // (the seats inside stay matte)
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
    parts.root.remove(parts.interior); finishVehicle(parts.root); parts.root.add(parts.interior);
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
    } else if (kind === 'mech') {
      // The pilot's seat in the mech's chest, with a glowing control panel
      seat(0, 0.85, 0.05, 0.75);
      box(1.0, 0.16, 0.3, wood, 0, 1.25, 0.6);
      box(0.7, 0.06, 0.1, brass, 0, 1.36, 0.58);
      for (const x of [-0.3, 0, 0.3]) box(0.12, 0.06, 0.06, lamp, x, 1.4, 0.55);
    } else if (kind === 'digger') {
      seat(-0.4, 0.95, 0.1, 0.7);
      box(0.08, 0.4, 0.08, wood, -0.12, 1.2, 0.5);
      box(0.08, 0.4, 0.08, wood, -0.68, 1.2, 0.5);
      box(0.1, 0.1, 0.1, lamp, -0.12, 1.42, 0.5);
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
    // Walls like the city apartments (render/citizen.js): cream, with a strip of
    // windows, and the camera-side wall (+x) low so you can see in.
    const wall = WorldScene.mat(0xe8dcc8), trim = WorldScene.mat(0xd8ad68);
    const windowMat = WorldScene.mat(0x9fd8ff, { emissive: 0x203040, metalness: 0.3, roughness: 0.2 });
    const floor = WorldScene.mat(0x68452e), cushion = WorldScene.mat(0xc78652);
    const upholstery = WorldScene.mat(0x9a5837), panel = WorldScene.mat(0x28383d);
    const upperFloor = new THREE.MeshStandardMaterial({ color: 0x9fc8c0, roughness: 0.65, transparent: true, opacity: 0.42, depthWrite: false });
    const glow = new THREE.MeshBasicMaterial({ color: 0xffc76a });
    const box = (w, h, d, mat, x, y, z) => WorldScene.box(bucket, w, h, d, mat, x, y, z);
    const deck = (y, mat, target) => {
      bucket = target;
      box(5.1, 0.14, 5.5, mat, 0, y, 0);
      box(0.16, 2.05, 5.5, wall, -2.55, y + 1.08, 0);
      box(0.2, 0.6, 5.5 * 0.8, windowMat, -2.55, y + 1.2, 0);              // window strip
      box(0.16, 0.7, 5.5, wall, 2.55, y + 0.42, 0);                         // low wall, camera side
      for (const z of [-2.72, 2.72]) {
        for (const x of [-1.65, 1.65]) {
          box(1.7, 2.05, 0.14, wall, x, y + 1.08, z);
          box(1.7 * 0.8, 0.6, 0.18, windowMat, x, y + 1.2, z);
        }
      }
      box(0.12, 0.45, 5.5, trim, -2.55, y + 0.24, 0);
      box(0.12, 0.45, 5.5, trim, 2.55, y + 0.24, 0);
      for (const z of [-2.72, 2.72]) {
        box(3.3, 0.14, 0.12, trim, 0, y + 2.12, z);
      }
    };
    deck(-1.0, floor, lowerDeck);
    deck(1.2, upperFloor, upperDeck);
    bucket = ladder;
    for (const x of [1.32, 1.78]) {
      box(0.1, 2.25, 0.1, trim, x, 0.13, 0);
      for (let y = -0.86; y < 1.3; y += 0.36) box(0.56, 0.08, 0.1, trim, 1.55, y, 0);
    }
    // Furniture is kept along the left wall (-x) and the ends, so the low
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
    box(0.04, 0.55, 0.95, M(0xe8d8b0), -2.4, U + 1.1, -0.6);             // a world map on the wall
    box(0.042, 0.3, 0.5, M(0x6aa060), -2.39, U + 1.15, -0.7);
    box(0.7, 0.9, 0.45, pineDark, -2.15, U + 0.45, -2.25);                // storage locker
    box(0.02, 0.8, 0.02, trim, -1.92, U + 0.45, -2.25);
    stringLights(U + 2.0);
    room.lowerDeck = lowerDeck;
    room.upperDeck = upperDeck;
    room.ladder = ladder;
    return room;
  }

  // Dragon (nose +z), for riding: a scaly body with a paler belly, a long
  // neck up to a horned head with glowing eyes and a jaw that opens to
  // breathe fire, big bat wings that flap, a swaying tail with a spade at
  // the end, spikes down its back, four clawed legs (tucked up in flight),
  // and a saddle with you sitting on it. P1 rides a red dragon, P2 a green one.
  buildDragon(i) {
    const PAL = [{ skin: 0xb8322a, dark: 0x6e1a16, belly: 0xe8b860, wing: 0x8a2420 }, { skin: 0x2f8f4a, dark: 0x16502a, belly: 0xd8d070, wing: 0x226a38 }][i] || { skin: 0xb8322a, dark: 0x6e1a16, belly: 0xe8b860, wing: 0x8a2420 };
    const M = (c, extra = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.62, metalness: 0.08, flatShading: true, ...extra });
    const skin = M(PAL.skin), dark = M(PAL.dark), belly = M(PAL.belly), horn = M(0xf0e6c8, { roughness: 0.4 });
    const wingMat = M(PAL.wing, { side: THREE.DoubleSide, transparent: true, opacity: 0.92, roughness: 0.75 });
    const eye = new THREE.MeshBasicMaterial({ color: 0xffe040 }), pupil = new THREE.MeshBasicMaterial({ color: 0x111111 });
    const leather = M(0x7a4a26), gold = M(0xd8ad40, { metalness: 0.6, roughness: 0.3 });
    const ball = (r, sx, sy, sz, mat, x, y, z, parent) => {
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1).scale(sx, sy, sz), mat);
      m.position.set(x, y, z); (parent || root).add(m); return m;
    };
    const cone = (r, h, mat, x, y, z, rx, rz, parent) => {
      const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 6), mat);
      m.position.set(x, y, z); m.rotation.set(rx, 0, rz); (parent || root).add(m); return m;
    };
    const root = new THREE.Group();
    root.rotation.order = 'YXZ';
    // Body and belly
    ball(1, 1.05, 0.95, 2.1, skin, 0, 0.25, 0);
    ball(1, 0.85, 0.6, 1.8, belly, 0, -0.15, 0.1);
    // Spikes down the back
    for (let k = 0; k < 6; k++) cone(0.16, 0.5, horn, 0, 1.15 - k * 0.04, 1.3 - k * 0.6, -0.5, 0);
    // Neck: a group that bobs, curving up to the head
    const neck = new THREE.Group();
    neck.position.set(0, 0.55, 1.7);
    root.add(neck);
    for (let k = 0; k < 4; k++) {
      const r = 0.55 - k * 0.06;
      ball(r, 1, 1, 1.2, skin, 0, k * 0.28, 0.35 + k * 0.5, neck);
      ball(r * 0.8, 0.8, 0.7, 1.1, belly, 0, k * 0.28 - r * 0.45, 0.45 + k * 0.5, neck);
      cone(0.1, 0.35, horn, 0, k * 0.28 + r * 0.95, 0.35 + k * 0.5, -0.6, 0, neck);
    }
    // Head
    const head = new THREE.Group();
    head.position.set(0, 1.05, 2.35);
    neck.add(head);
    ball(0.5, 1.1, 0.95, 1.25, skin, 0, 0, 0, head);                 // skull
    ball(0.38, 1.05, 0.7, 1.5, skin, 0, -0.05, 0.62, head);          // snout
    for (const x of [-0.12, 0.12]) ball(0.05, 1, 1, 1, dark, x, 0.12, 1.12, head);   // nostrils
    for (const x of [-0.3, 0.3]) {
      ball(0.11, 1, 1, 1, eye, x, 0.22, 0.25, head);
      ball(0.05, 0.6, 1.4, 1, pupil, x * 1.22, 0.23, 0.32, head);
      cone(0.08, 0.15, dark, x * 1.05, 0.36, 0.28, 0, -x, head);       // brows
      const hn = cone(0.11, 0.85, horn, x * 0.9, 0.42, -0.35, -1.0, -x * 0.9, head);   // horns, swept back
      hn.scale.set(1, 1, 1);
    }
    // The jaw: hinged at the back, opens to breathe fire (a glow inside)
    const jaw = new THREE.Group();
    jaw.position.set(0, -0.22, 0.05);
    head.add(jaw);
    ball(0.3, 1.05, 0.38, 1.9, belly, 0, -0.05, 0.62, jaw);
    for (const x of [-0.18, 0.18]) for (const z of [0.55, 0.85]) cone(0.04, 0.14, horn, x, 0.08, z, 0, 0, jaw);   // teeth
    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffa020, transparent: true, opacity: 0.9 }));
    glow.position.set(0, -0.12, 0.85);
    head.add(glow);
    // Wings: a bony arm with a webbed membrane between the fingers. Each
    // flaps at the shoulder; the left one is the right one mirrored.
    const wings = [-1, 1].map((side) => {
      const w = new THREE.Group();
      w.position.set(side * 0.75, 0.95, 0.55);
      w.scale.x = side;
      w.userData.side = side;
      const sh = new THREE.Shape();
      sh.moveTo(0, 0.5); sh.lineTo(2.4, 0.6); sh.lineTo(5.2, 0.2);
      sh.quadraticCurveTo(4.4, -1.0, 4.0, -2.4); sh.quadraticCurveTo(3.3, -1.7, 2.7, -2.9);
      sh.quadraticCurveTo(2.0, -2.0, 1.4, -2.7); sh.quadraticCurveTo(0.8, -1.7, 0, -1.5); sh.lineTo(0, 0.5);
      const mem = new THREE.Mesh(new THREE.ShapeGeometry(sh, 6).rotateX(-Math.PI / 2), wingMat);   // shape y -> world -z (back)
      w.add(mem);
      const bone = (x0, z0, x1, z1, r) => {
        const len = Math.hypot(x1 - x0, z1 - z0);
        const b = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.6, r, len, 6).rotateZ(Math.PI / 2), dark);
        b.position.set((x0 + x1) / 2, 0.02, -(z0 + z1) / 2);
        b.rotation.y = Math.atan2(z1 - z0, x1 - x0);
        w.add(b);
      };
      bone(0, 0.5, 2.4, 0.6, 0.11); bone(2.4, 0.6, 5.2, 0.2, 0.08);
      bone(2.4, 0.6, 4.0, -2.4, 0.05); bone(2.4, 0.6, 2.7, -2.9, 0.05); bone(2.4, 0.6, 1.4, -2.7, 0.05);
      cone(0.07, 0.3, horn, 2.4, 0.08, -0.6, 0, 0, w);   // the claw at the wing's elbow
      root.add(w);
      return w;
    });
    // Tail: segments, each hung on the one before, so the whole tail sways
    const tail = [];
    let parent = root, z = -1.9, y = 0.15;
    for (let k = 0; k < 7; k++) {
      const seg = new THREE.Group();
      seg.position.set(0, k ? -0.04 : y, k ? -0.62 : z);
      parent.add(seg);
      const r = 0.5 - k * 0.06;
      ball(r, 1, 0.9, 1.25, skin, 0, 0, -0.3, seg);
      if (k % 2 === 0) cone(0.1, 0.32, horn, 0, r * 0.85, -0.3, -0.5, 0, seg);
      tail.push(seg);
      parent = seg;
    }
    const spade = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.8, 4).rotateX(-Math.PI / 2).scale(1, 0.25, 1), dark);
    spade.position.set(0, 0, -0.85);
    parent.add(spade);
    // Legs: thigh, shin and a clawed foot. Groups at the hips so they can tuck.
    const legs = [[-0.75, 1.1], [0.75, 1.1], [-0.8, -1.0], [0.8, -1.0]].map(([x, lz], n) => {
      const L = new THREE.Group();
      L.position.set(x, -0.1, lz);
      root.add(L);
      const back = n > 1;
      ball(0.36, 1, back ? 1.5 : 1.25, 1.1, skin, 0, -0.35, back ? -0.1 : 0, L);
      const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.19, 0.9, 6), skin);
      shin.position.set(0, -1.05, back ? 0.05 : 0.08);
      L.add(shin);
      ball(0.22, 1, 0.5, 1.4, dark, 0, -1.55, 0.22, L);
      for (const cx of [-0.12, 0, 0.12]) cone(0.05, 0.2, horn, cx, -1.6, 0.52, Math.PI / 2, 0, L);   // claws
      return L;
    });
    // The saddle (with stirrups) and you, riding (shown while you're on it)
    ball(0.5, 1.15, 0.28, 1.2, leather, 0, 1.1, 0.75);
    ball(0.2, 1.4, 0.9, 0.7, leather, 0, 1.28, 1.25);                  // the saddle's front horn
    for (const x of [-0.62, 0.62]) WorldScene.box(root, 0.06, 0.5, 0.06, gold, x, 0.8, 0.75);
    const rider = new THREE.Group();
    rider.position.set(0, 1.25, 0.7);
    root.add(rider);
    const shirt = M([0x2f7de0, 0x30b050][i] || 0x2f7de0), skinM = M(0xffcc99), pants = M(0x3a3048);
    WorldScene.box(rider, 0.5, 0.62, 0.3, shirt, 0, 0.42, 0);
    ball(0.2, 1, 1.05, 1, skinM, 0, 0.94, 0.02, rider);
    for (const x of [-0.24, 0.24]) {
      WorldScene.box(rider, 0.16, 0.16, 0.6, pants, x, 0.08, 0.2);           // thighs
      WorldScene.box(rider, 0.14, 0.5, 0.14, pants, x * 1.5, -0.2, 0.45);    // legs down the sides
      const arm = WorldScene.box(rider, 0.13, 0.13, 0.55, shirt, x * 1.15, 0.55, 0.3);   // reaching for the reins
      arm.rotation.x = 0.4;
    }
    for (const x of [-0.25, 0.25]) {                                         // the reins
      const rein = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.4, 4).rotateX(Math.PI / 2 - 0.35), leather);
      rein.position.set(x * 0.6, 1.5, 1.45);
      root.add(rein);
    }
    return { root, dragon: { wings, tail, neck, head, jaw, glow, legs, rider }, interior: new THREE.Group() };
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

  // Car (nose +z): a rounded, sculpted body with wheel arches, a glass cabin
  // under a painted roof (it fades when you're sitting inside), alloy wheels,
  // lights, grille and mirrors. Glossy paint, chrome and rubber (real.js
  // finishVehicle).
  buildCar(color) {
    const root = new THREE.Group();
    root.rotation.order = 'YXZ';
    const body = WorldScene.mat(color), dark = WorldScene.mat(0x141414), trim = WorldScene.mat(0xd8dce2);
    const roofMat = new THREE.MeshStandardMaterial({ color, roughness: 0.45, transparent: true });
    const glass = new THREE.MeshStandardMaterial({ color: 0x9fd8ff, roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.38, depthWrite: false });
    // A side outline (u: along the car, v: up), pushed out sideways with
    // rounded edges and centered
    const side = (pts, width, mat, bevel = 0.07) => {
      const sh = new THREE.Shape();
      pts.forEach(([u, v], i) => (i ? sh.lineTo(u, v) : sh.moveTo(u, v)));
      const g = new THREE.ExtrudeGeometry(sh, { depth: width - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 10 });
      g.rotateY(-Math.PI / 2).translate(width / 2 - bevel, 0, 0);
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat);
      root.add(m);
      return m;
    };
    // Lower body, with arches over the wheels (radius 0.55 at z = +-1.3)
    const arch = (c) => Array.from({ length: 11 }, (_, i) => { const a = Math.PI - (i / 10) * Math.PI; return [c + Math.cos(a) * 0.55, -0.1 + Math.sin(a) * 0.55]; });
    side([[-1.9, -0.06], ...arch(-1.3), [-0.65, -0.06], [0.65, -0.06], ...arch(1.3), [1.9, -0.06], [2.04, 0.08],
      [2.06, 0.3], [1.95, 0.44], [1.2, 0.56], [0.78, 0.6], [-1.45, 0.62], [-1.95, 0.56], [-2.06, 0.32], [-2.02, 0.0]], 1.9, body);
    // The cabin: glass all round under a painted roof
    side([[0.78, 0.58], [0.02, 1.0], [-1.05, 1.0], [-1.5, 0.6]], 1.68, glass, 0.04);
    const roof = side([[0.08, 0.99], [-1.08, 0.99], [-1.08, 1.07], [0.02, 1.07]], 1.72, roofMat, 0.04);
    // Pillars between the windows
    const pillar = (x, z0, y0, z1, y1) => {
      const len = Math.hypot(z1 - z0, y1 - y0), m = WorldScene.box(root, 0.07, len, 0.09, body, x, (y0 + y1) / 2, (z0 + z1) / 2);
      m.rotation.x = Math.atan2(z1 - z0, y1 - y0);
    };
    for (const x of [-0.83, 0.83]) { pillar(x, 0.76, 0.6, 0.04, 1.0); pillar(x, -0.45, 0.6, -0.45, 1.0); pillar(x, -1.46, 0.62, -1.06, 1.0); }
    // Bumpers, grille, lights, mirrors, number plates
    WorldScene.box(root, 1.86, 0.16, 0.1, dark, 0, 0.06, 2.06);
    WorldScene.box(root, 1.86, 0.16, 0.1, dark, 0, 0.06, -2.04);
    WorldScene.box(root, 0.9, 0.16, 0.04, dark, 0, 0.26, 2.08);                 // grille
    for (let k = 0; k < 4; k++) WorldScene.box(root, 0.86, 0.015, 0.03, trim, 0, 0.2 + k * 0.04, 2.1);
    const lamp = new THREE.MeshStandardMaterial({ color: 0xfff8e0, emissive: 0xfff0c0, emissiveIntensity: 0.6, roughness: 0.05 });
    const lamps = [];
    const tailLamp = new THREE.MeshStandardMaterial({ color: 0xc01010, emissive: 0xff1a1a, emissiveIntensity: 0.5, roughness: 0.1 });
    for (const x of [-0.66, 0.66]) {
      const h = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 8).scale(1.6, 0.6, 0.5), lamp);
      h.position.set(x, 0.36, 1.98);
      root.add(h);
      lamps.push(h);
      WorldScene.box(root, 0.42, 0.12, 0.05, tailLamp, x, 0.42, -2.06);
      const mirror = WorldScene.box(root, 0.2, 0.12, 0.1, body, x * 1.42, 0.7, 0.62);
      mirror.rotation.y = x > 0 ? -0.3 : 0.3;
    }
    for (const z of [2.12, -2.1]) WorldScene.box(root, 0.5, 0.12, 0.02, WorldScene.mat(0xf4f2e8), 0, 0.12, z);
    // Wheels: a tyre with a rounded wall, a silver alloy rim with five spokes
    const wheels = [];
    const tyreGeo = new THREE.TorusGeometry(0.33, 0.13, 10, 22).rotateY(Math.PI / 2).scale(1.25, 1, 1);
    const discGeo = new THREE.CylinderGeometry(0.27, 0.27, 0.2, 20).rotateZ(Math.PI / 2);
    const lipGeo = new THREE.TorusGeometry(0.27, 0.025, 6, 24).rotateY(Math.PI / 2);
    const disc = WorldScene.mat(0x2e2f33), alloy = WorldScene.mat(0xb4b8c0);
    for (const [x, z] of [[-0.86, 1.3], [0.86, 1.3], [-0.86, -1.3], [0.86, -1.3]]) {
      const w = new THREE.Group();
      w.position.set(x, -0.1, z);
      const out = x > 0 ? 1 : -1;
      w.add(new THREE.Mesh(tyreGeo, dark));
      w.add(new THREE.Mesh(discGeo, disc));                                     // dark inside of the wheel
      const lip = new THREE.Mesh(lipGeo, alloy);
      lip.position.x = out * 0.1;
      w.add(lip);
      for (let k = 0; k < 5; k++) {                                             // five alloy spokes
        const sp = WorldScene.box(w, 0.03, 0.24, 0.06, alloy, out * 0.11, 0, 0);
        sp.geometry.translate(0, 0.13, 0);
        sp.rotation.x = (k / 5) * Math.PI * 2;
      }
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.04, 10).rotateZ(Math.PI / 2), alloy);
      hub.position.x = out * 0.12;
      w.add(hub);
      root.add(w);
      wheels.push(w);
    }
    return { root, body, wheels, cabinRoof: roof, headlights: this.addHeadlights(root, lamps, lamp, 0.36, 2.05) };
  }

  // The excavator (game/world.js CRAFT.digger), facing +z: tracks, a yellow
  // body with a counterweight and a glass cab on the left, and the arm on the
  // right: boom, stick and a toothed bucket, posed by drawOneJet from j.scoopT.
  buildExcavator(color) {
    const root = new THREE.Group();
    root.rotation.order = 'YXZ';
    const yellow = WorldScene.mat(0xf2b705), dark = WorldScene.mat(0x1c1c1e), steel = WorldScene.mat(0x6a6e76), stripe = WorldScene.mat(color);
    const glass = new THREE.MeshStandardMaterial({ color: 0x9fd8ff, roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.38, depthWrite: false });
    const B = (g, w, h, d, m, x, y, z) => WorldScene.box(g, w, h, d, m, x, y, z);
    // The ground is 0.5 below the middle (CRAFT.digger.gear). Tracks, with rollers
    const wheels = [];
    for (const x of [-1.05, 1.05]) {
      B(root, 0.55, 0.62, 3.2, dark, x, -0.19, 0);
      for (const z of [-1.2, -0.4, 0.4, 1.2]) {
        const w = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.6, 12).rotateZ(Math.PI / 2), steel);
        w.position.set(x, -0.19, z);
        root.add(w);
        wheels.push(w);
      }
    }
    // Body, counterweight, a stripe in your color, engine stack
    B(root, 2.1, 0.75, 2.3, yellow, 0, 0.5, -0.25);
    B(root, 2.1, 0.6, 0.55, yellow, 0, 0.55, -1.55);
    B(root, 2.14, 0.12, 2.0, stripe, 0, 0.62, -0.3);
    B(root, 0.16, 0.6, 0.16, dark, 0.7, 1.15, -1.0);
    // The cab: a frame with glass all round
    const cab = new THREE.Group();
    cab.position.set(-0.4, 0.88, 0.25);
    root.add(cab);
    B(cab, 1.1, 0.08, 1.15, yellow, 0, 1.12, 0);
    for (const [x, z] of [[-0.52, -0.54], [0.52, -0.54], [-0.52, 0.54], [0.52, 0.54]]) B(cab, 0.08, 1.12, 0.08, yellow, x, 0.56, z);
    for (const [w, d, x, z] of [[1.0, 0.03, 0, 0.55], [1.0, 0.03, 0, -0.55], [0.03, 1.05, 0.55, 0], [0.03, 1.05, -0.55, 0]]) B(cab, w, 1.04, d, glass, x, 0.56, z);
    const lamp = new THREE.MeshStandardMaterial({ color: 0xfff8e0, emissive: 0xfff0c0, emissiveIntensity: 0.6 });
    const lamps = [B(cab, 0.18, 0.12, 0.06, lamp, 0.3, 1.0, 0.6)];
    for (const x of [-0.75, 0.15]) {
      B(root, 0.34, 0.26, 0.1, dark, x, 0.72, 0.93);                     // lamp housing
      lamps.push(B(root, 0.28, 0.2, 0.04, lamp, x, 0.72, 0.99));
    }
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.14, 10), new THREE.MeshStandardMaterial({ color: 0xff9a20, emissive: 0xff7000, emissiveIntensity: 0.8 }));
    beacon.position.set(0.35, 1.24, -0.35);
    cab.add(beacon);
    // The arm: boom from the body, stick from the end of the boom, bucket at the end
    const boom = new THREE.Group();
    boom.position.set(0.55, 0.95, 0.7);
    root.add(boom);
    B(boom, 0.34, 0.36, 2.9, yellow, 0, 0, 1.4);
    B(boom, 0.12, 0.12, 2.2, steel, 0, -0.26, 1.1);      // the ram under it
    const stick = new THREE.Group();
    stick.position.set(0, 0, 2.8);
    boom.add(stick);
    B(stick, 0.28, 2.0, 0.28, yellow, 0, -1.0, 0);
    const bucket = new THREE.Group();
    bucket.position.set(0, -2.0, 0);
    stick.add(bucket);
    B(bucket, 0.9, 0.08, 0.6, steel, 0, -0.04, 0.28);   // back
    B(bucket, 0.9, 0.6, 0.08, steel, 0, -0.3, 0.56);    // bottom (curls under when it scoops)
    for (const x of [-0.42, 0.42]) B(bucket, 0.06, 0.6, 0.6, steel, x, -0.3, 0.28);
    for (let k = 0; k < 4; k++) B(bucket, 0.1, 0.18, 0.08, dark, -0.33 + k * 0.22, -0.66, 0.56);
    const dirt = B(bucket, 0.8, 0.3, 0.45, WorldScene.mat(0x6a4a2a), 0, -0.3, 0.3);   // a full bucket
    dirt.visible = false;
    return { root, body: yellow, wheels, arm: { boom, stick, bucket, dirt }, headlights: this.addHeadlights(root, lamps.slice(1), lamp, 0.72, 1.0) };
  }

  // The Battle Mech (game/world.js CRAFT.mech, mechWalk), facing +z: the
  // middle (root) is its hips, CRAFT.mech.gear above the ground. Two legs
  // (hip, knee and ankle joints, walked by drawOneJet from j.stride), a big
  // armored chest with the cockpit window, a cannon on each arm, a rocket
  // pod on one shoulder and jump jets on its back.
  buildMech(color) {
    const root = new THREE.Group();
    root.rotation.order = 'YXZ';
    const metal = { metalness: 0.55, roughness: 0.45 };
    const armor = WorldScene.mat(0x8a939e, metal), dark = WorldScene.mat(0x33373d, metal), team = WorldScene.mat(color, metal), steel = WorldScene.mat(0x5a6068, { metalness: 0.8, roughness: 0.3 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x7fd0ff, emissive: 0x2a6a9a, emissiveIntensity: 0.6, roughness: 0.1, metalness: 0.3, transparent: true, opacity: 0.55, depthWrite: false });
    const eye = new THREE.MeshBasicMaterial({ color: 0xff3a2a });
    const B = (g, w, h, d, m, x, y, z) => WorldScene.box(g, w, h, d, m, x, y, z);
    const cyl = (g, r, len, m, x, y, z, along = 'z') => {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 12), m);
      if (along === 'z') c.rotation.x = Math.PI / 2;
      c.position.set(x, y, z); g.add(c); return c;
    };
    // Hips and legs
    B(root, 1.7, 0.5, 1.0, dark, 0, 0, 0);
    const legs = [-1, 1].map((sd) => {
      const hip = new THREE.Group(); hip.position.set(sd * 0.82, -0.1, 0); root.add(hip);
      B(hip, 0.62, 0.5, 0.7, team, 0, 0, 0);                    // hip armor
      B(hip, 0.48, 1.3, 0.56, armor, 0, -0.7, 0);                // thigh
      const knee = new THREE.Group(); knee.position.set(0, -1.32, 0); hip.add(knee);
      B(knee, 0.56, 0.36, 0.7, dark, 0, 0, 0.05);
      B(knee, 0.44, 1.15, 0.52, armor, 0, -0.62, -0.02);         // shin
      B(knee, 0.46, 0.5, 0.18, team, 0, -0.45, 0.28);            // shin guard
      cyl(knee, 0.07, 0.9, steel, 0, -0.6, -0.33, 'y');          // piston at the back
      const ankle = new THREE.Group(); ankle.position.set(0, -1.25, 0); knee.add(ankle);
      B(ankle, 0.34, 0.24, 0.34, dark, 0, 0, 0);
      B(ankle, 0.8, 0.2, 1.35, dark, 0, -0.15, 0.18);            // foot
      B(ankle, 0.82, 0.08, 0.3, steel, 0, -0.2, 0.86);           // toe plate
      return { hip, knee, ankle };
    });
    // The chest: armor, your color, the cockpit window and lights
    B(root, 2.3, 1.55, 1.75, armor, 0, 1.05, -0.05);
    B(root, 2.36, 0.18, 1.8, team, 0, 0.45, -0.05);
    B(root, 1.9, 0.5, 0.25, team, 0, 1.6, 0.85);               // brow over the window
    B(root, 1.3, 0.62, 0.1, glass, 0, 1.15, 0.82);              // cockpit window
    B(root, 0.6, 0.38, 0.3, dark, 0, 2.0, 0.25);               // sensor head
    B(root, 0.46, 0.08, 0.05, eye, 0, 2.02, 0.41);
    const lampMat = new THREE.MeshStandardMaterial({ color: 0xfff8e0, emissive: 0xfff0c0, emissiveIntensity: 0.6 });
    const lamps = [-0.8, 0.8].map((x) => { B(root, 0.3, 0.24, 0.1, dark, x, 0.72, 0.82); return B(root, 0.24, 0.16, 0.04, lampMat, x, 0.72, 0.88); });
    // Jump jets on its back, with flames that show in a jump
    const flames = [];
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xffa030, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending });
    for (const x of [-0.55, 0.55]) {
      cyl(root, 0.26, 0.9, dark, x, 0.75, -1.05, 'y');
      const f = new THREE.Mesh(new THREE.ConeGeometry(0.24, 1.4, 10).rotateX(Math.PI).translate(0, -0.7, 0), flameMat);   // wide at the nozzle, pointing down
      f.position.set(x, 0.3, -1.05);
      root.add(f); flames.push(f);
    }
    // Arms: a shoulder, an upper arm and a cannon forearm on each side
    const arms = [-1, 1].map((sd) => {
      const sh = new THREE.Group(); sh.position.set(sd * 1.42, 1.45, 0); root.add(sh);
      B(sh, 0.75, 0.6, 0.95, team, sd * 0.1, 0.1, 0);
      B(sh, 0.4, 1.0, 0.45, armor, sd * 0.12, -0.6, 0);
      const gun = new THREE.Group(); gun.position.set(sd * 0.12, -1.25, 0.1); sh.add(gun);
      B(gun, 0.5, 0.5, 1.4, dark, 0, 0, 0.35);
      cyl(gun, 0.08, 0.9, steel, -0.1, 0.08, 1.45); cyl(gun, 0.08, 0.9, steel, 0.1, 0.08, 1.45); cyl(gun, 0.08, 0.9, steel, 0, -0.1, 1.45);
      const flash = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffd060 }));
      flash.position.set(0, 0, 2.05); flash.visible = false; gun.add(flash);
      return { sh, gun, flash };
    });
    // A rocket pod on the left shoulder
    const pod = new THREE.Group(); pod.position.set(-1.45, 2.05, 0); root.add(pod);
    B(pod, 0.7, 0.5, 0.9, dark, 0, 0, 0);
    for (const [x, y] of [[-0.16, -0.1], [0.16, -0.1], [-0.16, 0.12], [0.16, 0.12]]) cyl(pod, 0.08, 0.1, eye, x, y, 0.45);
    return { root, body: armor, mech: { legs, arms, flames }, headlights: this.addHeadlights(root, lamps, lampMat, 0.72, 0.9) };
  }

  // Headlights for a vehicle facing +z: a soft beam of light out of each of
  // `lamps` (seen at night and underground), the lamps' glow (material
  // `mat`), and where the real light goes (y, z: the middle of the front).
  addHeadlights(root, lamps, mat, y, z) {
    const beamGeo = new THREE.ConeGeometry(2.4, 12, 18, 1, true).translate(0, -6, 0).rotateX(-Math.PI / 2);   // apex at the lamp, opening forward
    const beamMat = new THREE.MeshBasicMaterial({ color: 0xfff0c8, transparent: true, opacity: 0.09, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    const beams = lamps.map((l) => {
      const b = new THREE.Mesh(beamGeo, beamMat);
      b.position.copy(l.position);
      b.rotation.x = 0.06;                 // aimed a little down at the road
      b.castShadow = false;
      b.visible = false;
      root.add(b);
      return b;
    });
    return { beams, mat, y, z };
  }

  // Each frame: on while someone's driving; the beams and the real light
  // only when it's dark (dusk, night or in the tunnels)
  drawHeadlights(j, p) {
    const spot = this.headSpots[j.index], hl = p.headlights;
    const hero = this.w.heroes[j.index];
    const on = !!hl && j.alive && hero && hero.inJet && !hero.inRocket;
    const dark = on && (j.under || this.w.daylight < 0.55);
    if (hl) {
      hl.mat.emissiveIntensity = on ? 3 : 0.4;
      for (const b of hl.beams) b.visible = dark;
    }
    spot.intensity = dark ? 70 : 0;
    if (!dark) return;
    const fx = Math.sin(j.yaw), fz = Math.cos(j.yaw);
    spot.position.set(j.x + fx * hl.z, j.y + hl.y, j.z + fz * hl.z);
    spot.target.position.set(j.x + fx * (hl.z + 16), j.y + hl.y - 2.2, j.z + fz * (hl.z + 16));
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
  // Take a figure out of the scene and free what's its own (shared shapes stay)
  static dropFigure(scene, fig) {
    scene.remove(fig.root, fig.shadow);
    fig.root.traverse((o) => { if (o.geometry && !o.geometry.userData.keep) o.geometry.dispose(); });
    if (fig.mixer) { fig.mixer.stopAllAction(); fig.mixer.uncacheRoot(fig.model); }
    if (fig.smooth) for (const m of fig.mats) m.dispose();
    if (fig.shadow) { fig.shadow.geometry.dispose(); fig.shadow.material.dispose(); }
  }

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

  // Which realistic person (render/people.js) an entity is drawn as, or
  // null for the ones that keep their own look (you, monsters, the boxing
  // champions and the Bone Knight)
  static roleOf(e) {
    if (e.kind === 'villager' || e.kind === 'soldier') return e.kind;
    if (e.kind === 'duelist' && !e.boxer && !e.bone) return 'duelist';
    return null;
  }

  // A realistic person: their contact shadow, and into the scene
  finishReal(fig, e) {
    const sh = new THREE.Mesh(new THREE.CircleGeometry(e.r * 1.2, 16).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false }));
    fig.shadow = sh;
    this.scene.add(sh, fig.root);
    fig.kind = e.kind;
    return fig;
  }

  // Townspeople, soldiers and swordsmen are realistic people (render/people.js)
  // once those have loaded; until then (and for everyone else) round cartoon
  // folks (render/cozy.js). Night monsters keep the Dungeon's spooky block look.
  buildFigure(e) {
    const M = WorldScene.mat;
    const role = WorldScene.roleOf(e);
    if (role && peopleReady(role, e.id)) {
      if (role === 'soldier') return this.finishReal(realFigure(role, e, { tint: 0xd03028, tintAmount: 0.6, weapon: this.rifleMesh() }), e);
      if (role === 'duelist') {
        const boss = e.boss || e.challenger;
        return this.finishReal(realFigure(role, e, { tint: boss ? 0x7a3ac8 : 0x9a2a2a, tintAmount: 0.5, weapon: this.dg.weaponMesh('sword') }), e);
      }
      return this.finishReal(realFigure(role, e), e);
    }
    const fig = this.cartoonFigure(e);
    if (role) fig.placeholder = true;   // swapped for a realistic one once it's loaded
    return fig;
  }

  cartoonFigure(e) {
    const M = WorldScene.mat;
    if (e.kind === 'villager') {
      const fig = smoothHumanoid({ ...e.look });
      smoothEyes(fig, 0x2a2a44);
      if (e.giver) LOOK.hat(fig, 0x5a3a1a);
      return this.finishFigure(fig, e);
    }
    if (e.kind === 'hero') return this.finishFigure(this.heroFigure(e), e);
    if (e.kind === 'duelist' && e.boxer) {
      // A Red Army boxing champion: bare-chested, red shorts and big red gloves
      const fig = smoothHumanoid({ skin: 0xc68642, shirt: 0xc68642, pants: 0xc81e1e, hair: 0x111111, shoes: 0xf0f0f0, sleeves: false });
      smoothEyes(fig, 0x101010);
      LOOK.gloves(fig, 0xd01818);
      LOOK.belt(fig, 0xffd23f, 0xffffff);
      return this.finishFigure(fig, e);
    }
    if (e.kind === 'duelist' && e.bone) {
      // The Bone Knight: a skeleton in black armor with a sword
      const fig = smoothHumanoid({ skin: 0xe8e4d8, shirt: 0x1a1a22, pants: 0x1a1a22, thin: true });
      smoothEyes(fig, 0xff3030, true);
      LOOK.knightHelm(fig, 0x2a2a30, null);
      const sword = this.dg.weaponMesh('sword');
      sword.rotation.x = -0.7;
      fig.hand.add(sword);
      return this.finishFigure(fig, e);
    }
    if (e.kind === 'duelist') {
      // Swordsmen: steel armor, a cape, a helmet with a plume, and a sword
      const boss = e.boss || e.challenger;
      const fig = smoothHumanoid({ skin: 0xe0ac69, shirt: boss ? 0x2a2a3a : 0x8a2a2a, pants: 0x2a2a2a, hair: 0x2a1a0a, shoes: 0x3a2a1a });
      smoothEyes(fig, 0x101010);
      LOOK.knightHelm(fig, 0xa8aeb8, boss ? 0xffd23f : 0xd03020);
      LOOK.breastplate(fig, 0xa8aeb8);
      LOOK.cape(fig, boss ? 0x5a1a8a : 0x8a1a1a);
      const sword = this.dg.weaponMesh('sword');
      sword.rotation.x = -0.7;
      fig.hand.add(sword);
      return this.finishFigure(fig, e);
    }
    if (e.kind !== 'soldier') return this.dg.buildFigure(e);
    // Red soldiers: uniform, helmet and rifle
    const fig = this.soldierFigure({ skin: 0xe0ac69, shirt: 0xa82a28, pants: 0x4a3a2a, helmet: 0x4a5a3a });
    this.finishFigure(fig, e);
    fig.kind = 'soldier';
    return fig;
  }

  // A soldier (red army here, blue allies in render/warzones.js)
  soldierFigure({ skin, shirt, pants, helmet }) {
    const fig = smoothHumanoid({ skin, shirt, pants, shoes: 0x2a2018 });
    smoothEyes(fig, 0x222222);
    LOOK.helmet(fig, helmet);
    LOOK.belt(fig, 0x3a2a1a, 0x8a8a70);
    fig.hand.add(this.rifleMesh());
    return fig;
  }

  // You: the Dungeon hero's armor, cape and weapons on a smooth body (the
  // Dungeon's pose code puts your weapons in your hand and on your back).
  heroFigure(e) {
    const fig = smoothHumanoid({ skin: 0xe0ac69, shirt: e.color, pants: 0x3a3048, hair: e.slot === 1 ? 0xd8b040 : 0x3a2210, shoes: 0x4a3020 });
    smoothEyes(fig, 0x223355);
    LOOK.belt(fig, 0x5a3a22);
    const metal = new THREE.MeshStandardMaterial({ color: 0xb8bcc8, roughness: 0.35, metalness: 0.75 });
    fig.mats.push(metal);
    // Shoulder guards
    for (const arm of fig.arms) { const pad = new THREE.Mesh(this.padGeo || (this.padGeo = new THREE.SphereGeometry(0.09, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2)), metal); pad.scale.set(1.15, 0.8, 1.15); pad.geometry.userData.keep = true; arm.add(pad); }
    LOOK.cape(fig, new THREE.Color(e.color).multiplyScalar(0.6).getHex(), 0.8);
    fig.weaponId = null;
    fig.bowId = null;
    fig.back = new THREE.Group();
    fig.back.position.set(0, 1.0, -0.17);
    fig.back.rotation.z = 0.6;
    fig.body.add(fig.back);
    return fig;
  }

  poseFigure(fig, e, dt) {
    if (fig.real) {
      // Soldiers aim while they fight; swordsmen raise, swing and guard
      let pose = null;
      if (e.kind === 'soldier' && (e.state === 'windup' || e.state === 'chase')) pose = 'aim';
      if (e.kind === 'duelist') pose = e.state === 'windup' ? 'windup' : e.state === 'recover' && e.stateT < 0.25 ? 'strike' : e.state === 'guard' ? 'guard' : 'ready';
      poseReal(fig, e, dt, this.w.heroes, pose);
      fig.root.position.y += LAND_Y + (e.elev || 0);
      fig.shadow.position.y = LAND_Y + (e.elev || 0) + 0.02;
      return;
    }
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
      case 'swing': if (e.hit && e.strong) { dg.burst(at({ x: e.hero.x + Math.cos(e.hero.face) * 1.2, z: e.hero.z + Math.sin(e.hero.face) * 1.2 }, LAND_Y + 1.1), POWERS.strength.color, 26, { speed: 5, up: 3, size: 0.14 }); this.shakeFor(e.hero, 0.2); }
        if (e.hit) dg.burst(at({ x: e.hero.x + Math.cos(e.hero.face), z: e.hero.z + Math.sin(e.hero.face) }, LAND_Y + 1.1), 0xffffff, e.big ? 10 : 4, { speed: 2, up: 1.5, size: 0.08 }); break;
      case 'warp':
        dg.burst(e.from, 0xb060ff, 30, { speed: 3, up: 3, size: 0.12, life: 0.7, grav: 0 });
        dg.burst(e.at, 0xd8a0ff, 40, { speed: 2.5, up: 4, size: 0.14, life: 1, grav: -1 });
        break;
      case 'blast':
        // Fire, then rock and dirt flung up, then a big cloud of dust
        dg.burst(e.at, 0xffc040, 60, { speed: 9, up: 8, size: 0.5, life: 0.5, grav: 0 });
        dg.burst(e.at, 0xff6a20, 40, { speed: 6, up: 6, size: 0.7, life: 0.7, grav: 0 });
        dg.burst(e.at, 0x6a4a2a, 90, { speed: 8, up: 14, size: 0.35, life: 1.8 });
        dg.burst(e.at, 0x8a8a8a, 50, { speed: 6, up: 10, size: 0.3, life: 1.6 });
        dg.burst(e.at, 0xb8a890, 60, { speed: 3, up: 4, size: 1.4, life: 2.6, grav: -0.5 });
        for (const h of this.w.heroes) if (Math.hypot(h.x - e.at.x, h.z - e.at.z) < 60) this.shakeFor(h, 1.0);
        break;
      case 'nuke': {
        // A blinding flash, a fireball, rock and dust thrown sky-high, a ring
        // of dust racing out along the ground, and a mushroom cloud that
        // climbs and spreads, then drifts away (updated in render below)
        for (const [c, n, sp, up, sz, life] of [[0xfff8d0, 120, 30, 25, 1.6, 0.8], [0xffa030, 140, 22, 30, 2.2, 1.6], [0xff5a10, 90, 16, 24, 2.8, 2.2], [0x5a3a1a, 200, 20, 45, 0.9, 3.5], [0x8a8a8a, 140, 14, 30, 0.7, 3]])
          dg.burst(e.at, c, n, { speed: sp, up, size: sz, life, grav: c === 0x5a3a1a || c === 0x8a8a8a ? 1 : 0 });
        const g = new THREE.Group();
        g.position.set(e.at.x, LAND_Y, e.at.z);
        const mat = (c, o) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false, fog: false });
        const flash = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), mat(0xffffff, 1));
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 1, 1, 18, 1, true), mat(0xe08a40, 0.85));
        const cap = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 14), mat(0xffa040, 0.95));
        const capRing = new THREE.Mesh(new THREE.TorusGeometry(1, 0.35, 10, 28).rotateX(Math.PI / 2), mat(0xd08040, 0.85));
        const ground = new THREE.Mesh(new THREE.TorusGeometry(1, 0.25, 8, 40).rotateX(Math.PI / 2), mat(0xc8b8a0, 0.8));
        stem.material.side = THREE.DoubleSide;
        g.add(flash, stem, cap, capRing, ground);
        this.scene.add(g);
        this.nukeClouds = this.nukeClouds || [];
        this.nukeClouds.push({ g, flash, stem, cap, capRing, ground, t: 0, r: e.r || 30 });
        for (const h of this.w.heroes) this.shakeFor(h, Math.hypot(h.x - e.at.x, h.z - e.at.z) < 250 ? 3 : 1.2);
        break;
      }
      // The Battle Mech: dust from each footstep, the jump jets, the slam
      case 'mechStep': dg.burst(e.at, 0x9a8a6a, 6, { speed: 1.5, up: 1, size: 0.25, life: 0.6 }); this.shakeFor(e.hero, 0.08); break;
      case 'mechJump': dg.burst(e.at, 0xffa030, 30, { speed: 4, up: -2, size: 0.3, life: 0.4, grav: 0 }); dg.burst(e.at, 0xb8a890, 30, { speed: 5, up: 1, size: 0.6, life: 1.2, grav: -0.3 }); break;
      case 'mechSlam':
        dg.burst({ x: e.at.x, y: e.at.y + 0.3, z: e.at.z }, 0x9a8a6a, 70, { speed: 10, up: 3, size: 0.45, life: 1.0 });
        dg.burst({ x: e.at.x, y: e.at.y + 0.5, z: e.at.z }, 0xc8b898, 40, { speed: 5, up: 2, size: 1.2, life: 1.8, grav: -0.4 });
        for (const h of this.w.heroes) if (Math.hypot(h.x - e.at.x, h.z - e.at.z) < 40) this.shakeFor(h, 0.7);
        break;
      case 'dig':
        dg.burst(e.at, 0x6a4a2a, e.broke ? 26 : e.jack ? 5 : 9, { speed: e.broke ? 3 : 2, up: 3, size: e.broke ? 0.16 : 0.11, life: 0.8 });
        if (e.broke) this.shakeFor(e.hero, 0.12); else if (e.jack) this.shakeFor(e.hero, 0.04);
        break;
      // Flying on an elytra (game/elytra.js)
      case 'firework': dg.burst({ x: e.hero.x, y: LAND_Y + (e.hero.elev || 0) + 0.3, z: e.hero.z }, 0xffe080, 26, { speed: 4, up: 1, size: 0.16, life: 0.7 }); break;
      case 'glideBonk': case 'glideBounce': dg.burst({ x: e.at.x, y: e.y + 0.4, z: e.at.z }, 0x8fb060, 16, { speed: 3, up: 2 }); this.shakeFor(e.hero, 0.3); break;
      case 'glideLand': dg.burst(at(e.at, LAND_Y + (e.hero.elev || 0) + 0.15), 0xb8a888, 16, { speed: 2.5, up: 1.2, size: 0.2, life: 0.7 }); if (e.hard) this.shakeFor(e.hero, 0.6); break;
      case 'glideSplash': dg.burst({ x: e.splash.x, y: 0.4, z: e.splash.z }, 0xd8f0ff, 40, { speed: 4, up: 6, size: 0.18 }); break;
      case 'chest': dg.burst(at(e.chest, LAND_Y + 0.6), 0xffd040, 24, { speed: 2.5, up: 4 }); break;
      // Power orbs (game/orbs.js): sparkles when you collect one, and at both ends of a teleport
      case 'power':
        dg.burst(at(e.hero, LAND_Y + 1.1), e.power.color, 36, { speed: 3.5, up: 4 });
        if (e.kind === 'shockwave') { this.ringBlast(e.hero, e.power.color, e.r || 12, 0.55); this.ringBlast(e.hero, 0xffffff, (e.r || 12) * 0.7, 0.4); dg.burst(at(e.hero, LAND_Y + 0.5), 0xffd080, 60, { speed: 9, up: 3, size: 0.18, life: 0.8 }); this.shakeFor(e.hero, 0.8); }
        else if (e.kind === 'freeze') { this.ringBlast(e.hero, e.power.color, e.r || 30, 0.9); dg.burst(at(e.hero, LAND_Y + 1), 0xeaffff, 50, { speed: 7, up: 2, size: 0.12, life: 1 }); }
        else if (e.kind === 'heal') dg.burst(at(e.hero, LAND_Y + 0.3), e.power.color, 30, { speed: 1, up: 6, size: 0.12, life: 1.2, grav: -1 });
        else this.ringBlast(e.hero, e.power.color, 3, 0.45);
        break;
      case 'orbGot': dg.burst(at(e.hero, LAND_Y + 1.15), e.power.color, 22, { speed: 2.5, up: 3, size: 0.1 }); break;
      case 'shieldHit': dg.burst(at(e.hero, LAND_Y + 1), POWERS.shield.color, 10, { speed: 3, up: 1.5, size: 0.1, life: 0.4 }); break;
      case 'powerTeleport':
        dg.burst(at(e.from, LAND_Y + 1), POWERS.teleport.color, 30, { speed: 2.5, up: 3 });
        dg.burst(at(e.to, LAND_Y + 1), POWERS.teleport.color, 30, { speed: 2.5, up: 3 });
        this.ringBlast(e.from, POWERS.teleport.color, 2.5, 0.4);
        this.ringBlast(e.to, POWERS.teleport.color, 2.5, 0.4);
        break;
      case 'respawn': dg.burst(at(e.hero, LAND_Y + 0.5), 0xffffff, 24, { speed: 2, up: 4 }); break;
      case 'shotWall': dg.burst(at(e.shot, LAND_Y + 0.8), 0xaaaaaa, 4, { speed: 1.5, up: 1.5, size: 0.08 }); break;
      case 'bulletGround': if (e.fire) { dg.burst({ x: e.at.x, y: e.at.y + 0.2, z: e.at.z }, 0xff8a20, 3, { speed: 1.5, up: 1.5, size: 0.35, life: 0.5 }); break; }
        dg.burst({ x: e.at.x, y: Math.max(e.at.y, 0.2), z: e.at.z }, groundAt(e.at.x, e.at.z).kind === 'sea' ? 0xd0e8ff : 0xb09a70, 3, { speed: 2, up: 3, size: 0.15 }); break;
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
      case 'resetSphere': {
        // /reset: a glowing sphere sweeps out to the edge, then fades
        const g = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), new THREE.MeshBasicMaterial({ color: 0x80e0ff, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }));
        const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.012, 8, 64).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 }));
        g.position.set(e.at.x, LAND_Y + e.at.y, e.at.z); ring.position.copy(g.position);
        this.scene.add(g, ring);
        (this.resetFx = this.resetFx || []).push({ g, ring, r: e.r, t: 0 });
        if (this.grass && this.grass.rebuildMap) this.grass.rebuildMap();   // grass grows back where things were
        for (let i = 0; i < 6; i++) dg.burst({ x: e.at.x + rand(-1, 1) * e.r * 0.5, y: LAND_Y + 1, z: e.at.z + rand(-1, 1) * e.r * 0.5 }, 0xa0f0ff, 12, { speed: 3, up: 4, size: 0.25, life: 1.2, grav: 0 });
        break;
      }
      case 'botZap': {
        // A Battle Robot's laser: a bright red beam, and sparks where it hits
        const geo = new THREE.BufferGeometry().setFromPoints([v(e.from.x, e.from.y, e.from.z), v(e.to.x, e.to.y, e.to.z)]);
        const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xff3a3a, transparent: true }));
        this.scene.add(line);
        this.snipeLines.push({ line, t: 0 });
        dg.burst(e.from, 0xff6040, 2, { speed: 1, up: 0.5, size: 0.15, life: 0.15, grav: 0 });
        if (e.hit) dg.burst(e.to, 0xffa040, 6, { speed: 3, up: 2, size: 0.12, life: 0.4 });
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
      case 'artyFire': {
        // Muzzle flash and smoke where it left the vehicle
        if (e.arty === 'cluster') break;   // dropped, not fired
        const big = e.arty === 'cannon' || e.arty === 'mortar', j = this.w.jets.find((v) => v.alive && Math.hypot(v.x - e.at.x, v.z - e.at.z) < 6);
        // Out in front of the barrel, so it doesn't fill the cockpit view
        const at = j ? { x: e.at.x + Math.sin(j.yaw) * 4, y: e.at.y + 0.3, z: e.at.z + Math.cos(j.yaw) * 4 } : e.at;
        dg.burst(at, 0xffd060, big ? 10 : 4, { speed: big ? 4 : 2, up: 1, size: big ? 0.3 : 0.2, life: 0.2, grav: 0 });
        dg.burst(at, 0x9a9a9a, big ? 6 : 2, { speed: 2, up: 1.5, size: big ? 0.45 : 0.3, life: 0.9 });
        break;
      }
      case 'clusterOpen': dg.burst(e.at, 0xffc040, 16, { speed: 6, up: 0, size: 0.3, life: 0.3, grav: 0 }); break;
      case 'bigBoom': {
        // The cannon shell: a towering blast and a ring of dust
        const at = { x: e.at.x, y: e.at.y + 0.6, z: e.at.z };
        dg.burst(at, 0xffffff, 10, { speed: 10, up: 4, size: 0.6, life: 0.2, grav: 0 });
        dg.burst(at, 0xff7010, 50, { speed: 9, up: 12, size: 0.55, life: 1.1 });
        dg.burst(at, 0x4a403a, 40, { speed: 5, up: 9, size: 1.1, life: 2.2, grav: 2 });
        dg.burst(at, 0x8a7a60, 36, { speed: 12, up: 0.5, size: 0.7, life: 1, grav: 0 });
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
    // The sky dome: deeper blue overhead, paler at the horizon (where the fog
    // matches it), the sun's disk and glow, clouds, and the moon at night.
    const U = this.skyDome.uniforms;
    U.uTop.value.copy(sky).multiplyScalar(0.62 + 0.1 * (1 - day)).lerp(this.zenith || (this.zenith = new THREE.Color(0x2e94f0)), 0.5 * day * (this.peace ? 1 : 0.4));
    U.uHorizon.value.copy(sky).lerp(this.white || (this.white = new THREE.Color(0xffffff)), 0.3 * day);
    U.uGround.value.copy(U.uHorizon.value).multiplyScalar(0.8);
    this.scene.fog.color.copy(U.uHorizon.value);
    // The sun rises in the east (clock 0.25), sets in the west, a little to the south
    const a = 2 * Math.PI * ((w.clock ?? 0.5) - 0.25);
    this.sunDir.set(Math.cos(a), Math.sin(a) * 0.92, 0.38).normalize();
    U.uSunDir.value.copy(this.sunDir);
    U.uMoonDir.value.copy(this.sunDir).negate();
    U.uSun.value = clamp((sunH + 0.08) / 0.2, 0, 1);
    U.uMoon.value = clamp(-sunH / 0.15, 0, 1);
    U.uSunColor.value.setHex(0xfff0d0).lerp(this.duskSunSky || (this.duskSunSky = new THREE.Color(0xff8a40)), dusk);
    U.uCloudLit.value.setHex(0xffffff).lerp(this.duskCloud || (this.duskCloud = new THREE.Color(0xffb080)), dusk * 0.8).multiplyScalar(0.25 + 0.75 * day);
    U.uCloudShade.value.copy(sky).lerp(this.cloudGrey || (this.cloudGrey = new THREE.Color(0xdce4f0)), 0.7).multiplyScalar(0.45 + 0.5 * day);
    U.uCloudCover.value = this.peace ? 0.36 : 0.5;   // the war's smoke makes it cloudier
    U.uTime.value = this.time;
    // The world's light follows the sky (redone only when it changed enough)
    this.envT -= 1 / 60;
    if (this.envT <= 0) {
      this.envT = 0.5;
      const tex = this.env.update([U.uTop.value.r, U.uTop.value.g, U.uTop.value.b, U.uHorizon.value.r, U.uHorizon.value.g, U.uSun.value, this.sunDir.x * 0.5]);
      if (tex) this.scene.environment = tex;
    }
    this.scene.environmentIntensity = 0.3 + 0.5 * day;
    // Shorter view at night (and in the war's haze)
    const haze = this.peace ? 1 : 0.8;
    this.scene.fog.near = (120 + 100 * day) * haze;
    this.scene.fog.far = (420 + 340 * day) * haze;
    this.sun.intensity = 0.25 + 1.75 * day;
    this.sun.color.setHex(day > 0.3 ? 0xffe9cc : 0xa8b8ff).lerp(this.duskSun || (this.duskSun = new THREE.Color(0xffb070)), dusk * 0.6);
    this.hemi.intensity = (0.45 + 0.85 * day) * 0.95;   // soft, even fill: cartoon shadows aren't black
    this.hemi.color.setHex(day > 0.3 ? 0xeaf6ff : 0x7a8ad0);
    this.hemi.groundColor.setHex(day > 0.3 ? 0x9ab868 : 0x3a4a5a);
    if (this.stars) {
      this.stars.material.opacity = clamp(1 - day * 1.6, 0, 1);
      this.stars.visible = this.stars.material.opacity > 0.01;
      const cam = this.views && this.views[0] && this.views[0].camera;
      if (cam) this.stars.position.set(cam.position.x, 0, cam.position.z);
    }
  }

  // Online play (net.js): friends come and go, each with their own vehicle.
  // Build (or take away) their vehicles' models, and float their names above them.
  syncPlayers() {
    const w = this.w;
    while (this.jetParts.length < w.jets.length) {
      const i = this.jetParts.length;
      // (no real headlight for a friend's car: adding a light would rebuild every material)
      if (!this.headSpots[i]) this.headSpots[i] = { intensity: 0, position: new THREE.Vector3(), target: { position: new THREE.Vector3() } };
      if (!this.markers[i]) { const m = this.markers[0].clone(); m.visible = false; this.scene.add(m); this.markers[i] = m; }
      this.jetParts.push(this.buildJet(i));
    }
    while (this.jetParts.length > w.jets.length) {
      const old = this.jetParts.pop();
      this.scene.remove(old.root);
      if (old.room) this.scene.remove(old.room);
      if (old.tag) this.scene.remove(old.tag);
    }
    this.nameTags = this.nameTags || new Map();
    const seen = new Set();
    for (const h of w.heroes) {
      if (!h.remote && !w.online) continue;
      if (this.views.some((v) => v.hero === h)) continue;
      seen.add(h.id);
      let tag = this.nameTags.get(h.id);
      if (!tag || tag.userData.name !== h.name) {
        if (tag) { this.scene.remove(tag); tag.material.map.dispose(); tag.material.dispose(); }
        const col = '#' + (h.color >>> 0).toString(16).padStart(6, '0');
        tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: canvasTexture(256, 64, (c) => {
          c.font = 'bold 40px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
          c.lineWidth = 8; c.strokeStyle = 'rgba(0,0,0,0.7)'; c.strokeText(h.name, 128, 34);
          c.fillStyle = col; c.fillText(h.name, 128, 34);
        }), transparent: true, depthWrite: false, depthTest: false }));
        tag.scale.set(2.4, 0.6, 1);
        tag.renderOrder = 10;
        tag.userData.name = h.name;
        this.scene.add(tag);
        this.nameTags.set(h.id, tag);
      }
      const j = w.jets[h.index], fig = this.figures.get(h.id);
      tag.visible = h.alive || h.inJet;
      if (h.inJet && j) tag.position.set(j.x, j.y + 4, j.z);
      else if (fig) tag.position.set(fig.root.position.x, fig.root.position.y + 2.5, fig.root.position.z);
    }
    for (const [id, tag] of this.nameTags) if (!seen.has(id)) { this.scene.remove(tag); tag.material.map.dispose(); tag.material.dispose(); this.nameTags.delete(id); }
  }

  render(dt) {
    this.time += dt;
    this.dg.time = this.time;
    const w = this.w, t = this.time;
    if (this.jetParts.length !== w.jets.length || w.online) this.syncPlayers();
    this.layout();
    if (this.peace !== !!w.warWon) this.setPeace(!!w.warWon);   // the land heals when the war is won
    this.updateWasteland(dt);
    this.updateDayNight();
    for (const wt of this.waterTex) { wt.offset.x += dt * 0.012; wt.offset.y += dt * 0.007; }
    if (this.radar) this.radar.rotation.y += dt * 1.5;

    // People and monsters
    const seen = new Set();
    for (const e of [...w.heroes, ...w.mobs, ...w.npcs]) {
      seen.add(e.id);
      let fig = this.figures.get(e.id);
      // A cartoon stand-in whose realistic person has now loaded: swap it
      if (fig && fig.placeholder && peopleReady(WorldScene.roleOf(e), e.id)) { WorldScene.dropFigure(this.scene, fig); fig = null; }
      if (!fig) { fig = this.buildFigure(e); this.figures.set(e.id, fig); }
      this.poseFigure(fig, e, dt);
      // Add-ons (game/addons.js): giant or tiny monsters
      if (e.addSize && (e.addSize !== 1 || fig.sized)) {
        if (!fig.sized) fig.sized = fig.root.scale.x;
        fig.root.scale.setScalar(fig.sized * e.addSize);
      }
      if (e.kind === 'hero') {
        poseElytra(fig, e, t, dt);
        if (e.glide) {
          fig.shadow.position.y = groundAt(e.x, e.z).h + 0.03;
          const at = { x: e.x, y: LAND_Y + e.elev + 0.3, z: e.z };
          if (dt > 0 && e.glide.boostT > 0) this.dg.burst(at, Math.random() < 0.5 ? 0xffc040 : 0xff6a30, 3, { speed: 1.5, up: 0.5, size: 0.07, life: 0.6, grav: 2 });
          else if (dt > 0 && e.glide.speed > 22 && Math.random() < 0.3) this.dg.burst(at, 0xffffff, 1, { speed: 0.5, up: 0.3, size: 0.07, life: 0.7, grav: 0 });
        }
      }
    }
    for (const [id, fig] of this.figures) {
      if (seen.has(id)) continue;
      WorldScene.dropFigure(this.scene, fig);
      this.figures.delete(id);
    }

    this.updateBoats(t);
    if (!w.demo) (this.smithScene || (this.smithScene = new SmithScene(this))).update(t, dt);   // furnace and anvil (render/smith.js)
    // Chests
    w.chests.forEach((c, i) => {
      const cm = this.chestMeshes[i];
      cm.lid.rotation.x += ((c.open ? -1.9 : 0) - cm.lid.rotation.x) * Math.min(1, dt * 8);
      cm.beam.visible = !c.open;
      cm.beam.material.opacity = 0.15 + Math.sin(t * 3) * 0.06;
    });
    this.updateSigns();
    this.updatePowerVaults(t);
    const home = w.heroes.some((h) => !h.inJet && insideHome(h.x, h.z));
    // First person: the roof and front wall stay up (you're inside, looking around)
    if (this.homeRoof) { const fp = this.w.heroes.every((x) => x.cameraMode === 'first'); this.homeRoof.visible = fp || !home; this.homeFront.visible = fp || !home; }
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
    this.drawOrbs(dt);
    this.drawBullets();
    this.drawMissiles(dt);
    this.dg.drawParticles(dt);
    if (this.warArt) this.warArt.render(dt);
    if (this.citizenArt) this.citizenArt.render(dt);
    if (this.ranchArt) this.ranchArt.render(dt);
    if (this.mineArt) this.mineArt.render(dt);
    if (this.tunnelArt) this.tunnelArt.render(dt);
    if (this.heistArt) this.heistArt.render(dt);
    this.drawBombs(dt);
    this.drawSundials();
    this.drawDoom();
    this.updateCraters(dt);

    const gl = this.gl, H = window.innerHeight, split = this.views.length > 1;
    if (split) gl.setScissorTest(true);
    let post = false;
    try { post = !!this.look && this.look.begin(); } catch (err) { console.warn('Look filter off:', err); this.look.ok = false; }
    if (this.grass) this.grass.update(dt);
    this.scenery.update(dt, this.views[0].camera.position);
    this.farCull.update(this.views.map((view) => view.camera), this.scene.fog.far);
    for (const view of this.views) {
      this.updateCamera(view, dt);
      if (this.grass) this.grass.setCenter(view.camera.position);
      // Only this player's own arms show in this view
      for (const other of this.views) if (other.fp) other.fp.root.visible = false;
      this.updateFirstPersonArms(view, dt);
      // Looking through the scope: hide your own vehicle in your own view
      const own = this.jetParts[view.hero.index], j = w.jets[view.hero.index];
      const firstPerson = view.hero.cameraMode === 'first' && !(view.hero.glide && !view.hero.glideEyes);   // on your elytra: from behind (View / C switches)
      const scoping = view.hero.inJet && !view.hero.inRocket && j.alive && j.scope;
      // First person in a vehicle hides it (you're looking out of it), except the
      // excavator: you sit in its cab and watch the arm dig in front of you
      if (own) own.root.visible = j.alive && !scoping && !view.hero.inRocket && !(firstPerson && view.hero.inJet && j.craft !== 'digger' && j.craft !== 'mech' && j.craft !== 'dragon');   // (on a dragon you see its neck and wings)
      for (const hero of w.heroes) {
        const figure = this.figures.get(hero.id);
        if (figure) figure.root.visible = hero.alive && (!hero.inJet || hero.inRocket) && !(hero.id === view.hero.id && (firstPerson || hero.scope));
        // Power bubbles (drawPowerFx): not around your own camera in first person
        const fx = this.heroFx && this.heroFx.get(hero.id);
        if (fx) for (const m of Object.values(fx)) m.visible = !!m.userData.on && !(hero.id === view.hero.id && firstPerson);
      }
      // The sun's shadow box follows this view's camera
      const c = view.camLook;
      const sx = Math.round(c.x), sz = Math.round(c.z);
      this.sun.target.position.set(sx, 0, sz);
      // From the sun, or the moon at night (whichever is up)
      const ld = this.sunDir.y > -0.05 ? this.sunDir : this.skyDome.uniforms.uMoonDir.value;
      this.sun.position.set(sx + ld.x * 100, Math.max(15, ld.y * 100), sz + ld.z * 100);
      this.skyDome.mesh.position.copy(view.camera.position);
      const r = view.rect;
      gl.setViewport(r.x, H - r.y - r.h, r.w, r.h);
      if (split) gl.setScissor(r.x, H - r.y - r.h, r.w, r.h);
      if (post) this.look.view(r, H, split, view.camera);
      if (this.tunnelArt) this.tunnelArt.beforeView(view);
      gl.render(this.scene, view.camera);
      if (own) own.root.visible = j.alive && !view.hero.inRocket;
    }
    if (split) gl.setScissorTest(false);
    gl.setViewport(0, 0, window.innerWidth, H);
    if (post) this.look.end();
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
  // Sundial bombs (game/world.js placeSundial): a stone pedestal with a bronze
  // dial on top, hour marks, a slanted pointer (the gnomon) and its shadow,
  // which sweeps round once like a clock hand. Near the end the shadow and
  // the hour marks glow red, flashing faster and faster.
  buildSundial(big) {
    const g = new THREE.Group();
    const stone = new THREE.MeshStandardMaterial({ color: 0xb8b0a0, roughness: 0.9 });
    const bronze = new THREE.MeshStandardMaterial({ color: 0xc08a3a, roughness: 0.4, metalness: 0.7 });
    const glow = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, emissive: 0xff2000, emissiveIntensity: 0 });
    const shadowMat = new THREE.MeshBasicMaterial({ color: 0x1a1208, transparent: true, opacity: 0.8 });
    const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; g.add(m); return m; };
    add(new THREE.CylinderGeometry(0.55, 0.7, 0.2, 16), stone, 0, 0.1, 0);        // the foot
    add(new THREE.CylinderGeometry(0.28, 0.36, 0.85, 12), stone, 0, 0.62, 0);     // the column
    add(new THREE.CylinderGeometry(0.85, 0.7, 0.14, 24), stone, 0, 1.1, 0);       // the top
    add(new THREE.CylinderGeometry(0.75, 0.75, 0.04, 32), bronze, 0, 1.19, 0);    // the dial
    // 12 hour marks (the one at the top is the big "BOOM" mark)
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * Math.PI * 2, top = i === 0;
      const m = add(new THREE.BoxGeometry(top ? 0.12 : 0.05, 0.03, top ? 0.2 : 0.14), glow, Math.sin(a) * 0.6, 1.22, -Math.cos(a) * 0.6);
      m.rotation.y = -a;
    }
    // The gnomon: a bronze wedge pointing to the top mark
    const wedge = new THREE.Shape();
    wedge.moveTo(0, 0); wedge.lineTo(0.55, 0); wedge.lineTo(0, 0.45); wedge.lineTo(0, 0);
    const gn = add(new THREE.ExtrudeGeometry(wedge, { depth: 0.04, bevelEnabled: false }), bronze, 0.02, 1.21, 0);
    gn.rotation.y = Math.PI / 2;   // its long edge lies along -z (toward the top mark)
    // The shadow: a dark blade from the middle, turned round the dial
    const hand = new THREE.Group();
    hand.position.y = 1.215;
    const blade = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.62), shadowMat);
    blade.rotation.x = -Math.PI / 2; blade.position.z = -0.31;
    hand.add(blade);
    g.add(hand);
    // A little black bomb with a fuse, sitting on the dial (so you know it's a bomb)
    add(new THREE.SphereGeometry(0.16, 14, 10), new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.5 }), 0.42, 1.36, 0.3);
    const spark = add(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffd040 }), 0.42, 1.56, 0.3);
    if (big) g.scale.setScalar(2.2);
    return { g, hand, shadowMat, glow, spark };
  }
  drawSundials() {
    const w = this.w, seen = new Set();
    for (const s of w.sundials || []) {
      seen.add(s.id);
      let o = this.sundialMeshes.get(s.id);
      if (!o) { o = this.buildSundial(s.big); this.scene.add(o.g); this.sundialMeshes.set(s.id, o); }
      o.g.position.set(s.x, groundAt(s.x, s.z).h, s.z);
      const k = Math.min(1, s.t / s.secs), left = s.secs - s.t;
      o.hand.rotation.y = -k * Math.PI * 2;
      // The last few seconds: everything flashes red, faster and faster
      const hot = left < 4 ? (Math.sin(s.t * (left < 1.5 ? 40 : 16)) > 0 ? 1 : 0.2) : 0.25 + 0.15 * Math.sin(s.t * 4);
      o.glow.emissiveIntensity = hot * 2;
      o.shadowMat.color.setHex(left < 4 && hot > 0.5 ? 0xff2000 : 0x1a1208);
      o.spark.scale.setScalar(0.7 + Math.random() * 0.8);
      o.spark.visible = Math.random() > 0.15;
    }
    for (const [id, o] of this.sundialMeshes) if (!seen.has(id)) { this.scene.remove(o.g); this.sundialMeshes.delete(id); }
  }

  // The Sundial going off (game/world.js updateDoom): a white flash, a
  // fireball, a mushroom cloud rising miles high, the shockwave ring racing
  // out over the land, and an orange-brown sky that slowly clears.
  drawDoom() {
    const D = this.w.doom;
    if (!this.doomTint) {
      const tint = this.doomTint = document.createElement('div');
      tint.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:5;opacity:0;background:radial-gradient(ellipse at 50% 30%, #ffb040 0%, #a03a10 55%, #2a0a04 100%);mix-blend-mode:multiply';
      const flash = this.doomFlash = document.createElement('div');
      flash.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:6;opacity:0;background:#fff';
      document.body.append(tint, flash);
    }
    if (!D) {
      this.doomTint.style.opacity = 0; this.doomFlash.style.opacity = 0;
      if (this.doomArt) { this.scene.remove(this.doomArt.g); this.doomArt = null; }
      return;
    }
    if (!this.doomArt || this.doomArt.D !== D) {
      if (this.doomArt) this.scene.remove(this.doomArt.g);
      const g = new THREE.Group(), y = groundAt(D.x, D.z).h;
      g.position.set(D.x, y, D.z);
      const fireMat = new THREE.MeshBasicMaterial({ color: 0xfff0c0, transparent: true, fog: false });
      const fire = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), fireMat);
      const smoke = new THREE.MeshStandardMaterial({ color: 0x6a4a38, emissive: 0xff5010, emissiveIntensity: 1, transparent: true, roughness: 1, fog: false });
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 1, 1, 20, 1, true), smoke);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 16), smoke);
      cap.scale.y = 0.55;
      const ringMat = new THREE.MeshBasicMaterial({ color: 0xffe0a0, transparent: true, side: THREE.DoubleSide, fog: false, depthWrite: false });
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.94, 1, 96), ringMat);
      ring.rotation.x = -Math.PI / 2; ring.position.y = 1.5;
      const dustMat = new THREE.MeshBasicMaterial({ color: 0x9a6a40, transparent: true, side: THREE.DoubleSide, fog: false, depthWrite: false });
      const dust = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 96, 1, true), dustMat);
      g.add(fire, stem, cap, ring, dust);
      this.scene.add(g);
      this.doomArt = { D, g, fire, fireMat, stem, cap, smoke, ring, ringMat, dust, dustMat };
    }
    const A = this.doomArt, t = D.t;
    // The fireball: blooms in a couple of seconds, then rises into the cloud's cap
    const fr = Math.min(1, t / 2) * 160;
    A.fire.scale.setScalar(Math.max(1, fr));
    A.fire.position.y = fr * 0.6 + Math.max(0, t - 2) * 25;
    A.fireMat.opacity = Math.max(0, 1 - Math.max(0, t - 3) / 5);
    A.fireMat.color.setHSL(0.12 - Math.min(0.1, t * 0.02), 1, Math.max(0.5, 0.95 - t * 0.08));
    // The mushroom cloud: the stem climbs, the cap swells on top
    const top = Math.min(900, 60 + Math.max(0, t - 1) * 45);
    A.stem.scale.set(70 + t * 3, top, 70 + t * 3);
    A.stem.position.y = top / 2;
    A.cap.scale.set(150 + t * 9, (150 + t * 9) * 0.55, 150 + t * 9);
    A.cap.position.y = top;
    A.smoke.emissiveIntensity = Math.max(0.05, 1.2 - t * 0.06);
    A.smoke.opacity = Math.min(1, t / 1.5) * Math.max(0, 1 - Math.max(0, t - 28) / 12);
    A.stem.visible = A.cap.visible = t > 0.6;
    // The shockwave: a bright ring and a wall of dust racing out over the land
    const r = Math.max(1, D.r), going = D.r < CONTINENT_R * 2.2;
    A.ring.scale.setScalar(r);
    A.ringMat.opacity = going ? 0.85 : 0;
    A.dust.scale.set(r, 25, r);
    A.dust.position.y = 12;
    A.dustMat.opacity = going ? 0.55 : 0;
    // The flash, then the dark orange sky, clearing slowly
    this.doomFlash.style.opacity = Math.max(0, 1 - t / 1.8);
    this.doomTint.style.opacity = Math.min(0.75, t / 2) * Math.max(0, 1 - Math.max(0, t - 25) / 15);
    for (const view of this.views) view.shake = Math.max(view.shake, t < 4 ? 1.2 : 0);
    // The shockwave shakes you hard as it passes
    for (const view of this.views) { const h = view.hero, d = Math.hypot(h.x - D.x, h.z - D.z); if (Math.abs(d - D.r) < 40) view.shake = Math.max(view.shake, 2); }
  }

  // Craters the Sundial blew (game/world.js CRATERS). Each is a scorched
  // bowl with a raised rim. Everything that stood inside is gone: every
  // material in the world (but vehicles, boats, bombs and the like) is cut
  // away inside a crater from just below the old ground level up to 90 m
  // above it, shadows too. A new crater shows once the fireball has bloomed.
  updateCraters(dt) {
    const D = this.w.doom;
    const list = CRATERS.list.filter((c, i) => !(D && D.t < 1 && i === CRATERS.list.length - 1 && Math.hypot(c.x - D.x, c.z - D.z) < 2));
    const key = list.map((c) => `${c.x},${c.z},${c.r},${JSON.stringify(c.fills || [])}`).join(';');
    if (key !== this.craterKey) {
      this.craterKey = key;
      const want = new Set(list.map((c) => `${c.x},${c.z},${c.r}`));
      for (const [k, m] of this.craterMeshes) if (!want.has(k)) { this.scene.remove(m); m.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); this.craterMeshes.delete(k); }
      for (const c of list) { const k = `${c.x},${c.z},${c.r}`; if (!this.craterMeshes.has(k)) { const m = this.buildCrater(c); this.scene.add(m); this.craterMeshes.set(k, m); } }
      list.forEach((c, i) => this.craterU.value[i].set(c.x, c.z, c.r, LAND_Y));
      this.craterN.value = list.length;
      const fills = list.flatMap((c) => c.fills || []).slice(0, FILLS_MAX);
      fills.forEach((f, i) => this.fillU.value[i].set(f[0], f[1], f[2], 0));
      this.fillN.value = fills.length;
      // The grass: none in a crater (but back where it's been filled in)
      if (fills.length || this.hadFills) { if (this.grass && this.grass.rebuildMap) this.grass.rebuildMap(); }
      else if (this.grass && this.grass.clearAt) for (const c of list) this.grass.clearAt(c.x, c.z, c.r);
      this.hadFills = fills.length > 0;
      this.craterSweepT = 0;
    }
    // Anything new in the world (buildings rebuilt, things you build) gets cut too
    if (list.length && (this.craterSweepT -= dt) <= 0) { this.craterSweepT = 2; this.craterSweep(); }
    // The glowing pool at the bottom cools down
    for (const m of this.craterMeshes.values()) if (m.userData.lava) m.userData.lava.emissiveIntensity = D ? Math.max(0.5, 3 - D.t * 0.08) : 0.5;
  }
  buildCrater(c) {
    const g = new THREE.Group(), R = c.r, Rr = c.r * CRATER_RIM;
    const inner = 90, outer = 12, segs = 360, rings = inner + outer;
    const hash = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7 + c.x * 0.013 + c.z * 0.071) * 43758.5453; return v - Math.floor(v); };
    const pos = [], col = [], idx = [];
    const cDeep = new THREE.Color(0x231d1a), cMid = new THREE.Color(0x4e3626), cWall = new THREE.Color(0x7d5c3e), cRim = new THREE.Color(0x6b5038), cAsh = new THREE.Color(0x3a3734), tmp = new THREE.Color();
    pos.push(c.x, LAND_Y - c.d, c.z); col.push(cDeep.r, cDeep.g, cDeep.b);
    for (let i = 1; i <= rings; i++) {
      // Rings bunch up near the steep edge
      const r = i <= inner ? R * (1 - (1 - i / inner) ** 2) : R + (Rr - R) * (i - inner) / outer;
      for (let j = 0; j < segs; j++) {
        const a = j / segs * Math.PI * 2, x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r;
        let y;
        if (r < R) { const k = (r / R) ** 2; y = LAND_Y - c.d * Math.sqrt(Math.max(0, 1 - k * k)); }
        else y = LAND_Y + CRATER_LIP * Math.max(0, 1 - Math.abs(r - R * 1.04) / (R * 0.08)) ** 2;
        const edge = i >= rings ? 0 : 1, n = hash(i, j);
        // Lumps and gullies: big slow ones and small sharp ones
        const big = Math.sin(a * 7 + i * 0.31) * Math.sin(i * 0.23 + a * 3) + 0.5 * Math.sin(a * 17 - i * 0.5);
        y += ((n - 0.5) * (r < R ? 3 : 1.4) + big * (r < R ? 4 : 1.5)) * edge * Math.min(1, r / 40);
        pos.push(x, y, z);
        const f = r < R ? (LAND_Y - y) / c.d : 0;
        if (r >= R) tmp.copy(cRim); else if (f > 0.55) tmp.copy(cMid).lerp(cDeep, (f - 0.55) / 0.45); else tmp.copy(cWall).lerp(cMid, f / 0.55);
        // Layers of rock showing in the walls, and streaks of ash
        if (r < R && f < 0.8) tmp.multiplyScalar(0.8 + 0.35 * (0.5 + 0.5 * Math.sin(f * 46 + big)));
        if (hash(j, i) < 0.25 || Math.sin(a * 23) > 0.85) tmp.lerp(cAsh, 0.6);
        tmp.multiplyScalar(0.8 + n * 0.4);
        col.push(tmp.r, tmp.g, tmp.b);
      }
    }
    const at = (i, j) => 1 + (i - 1) * segs + (j % segs);
    for (let j = 0; j < segs; j++) idx.push(0, at(1, j + 1), at(1, j));
    for (let i = 1; i < rings; i++) for (let j = 0; j < segs; j++) {
      const a = at(i, j), b = at(i, j + 1), d = at(i + 1, j), e = at(i + 1, j + 1);
      idx.push(a, b, d, b, e, d);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const bowl = new THREE.Mesh(geo, this.fillWrap(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true })));
    bowl.receiveShadow = true;
    g.add(bowl);
    // A pool of molten glass at the very bottom
    const lava = this.fillWrap(new THREE.MeshStandardMaterial({ color: 0x2a1008, emissive: 0xff4a10, emissiveIntensity: 3, roughness: 0.3 }));
    const pool = new THREE.Mesh(new THREE.CircleGeometry(R * 0.09, 48), lava);
    pool.rotation.x = -Math.PI / 2; pool.position.set(c.x, LAND_Y - c.d + 0.9, c.z);
    g.add(pool);
    g.userData.lava = lava;
    // Boulders thrown about all over the crater
    const NB = 1400, rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), this.fillWrap(new THREE.MeshStandardMaterial({ color: 0x4a4038, roughness: 1, flatShading: true })), NB);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    for (let k = 0; k < NB; k++) {
      const a = hash(k, 7) * Math.PI * 2, r = Math.sqrt(hash(3, k)) * Rr * 0.98, x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r;
      const kk = (r / R) ** 2, y = r < R ? LAND_Y - c.d * Math.sqrt(Math.max(0, 1 - kk * kk)) : LAND_Y + 1;
      const sz = 0.8 + hash(k, k) ** 2 * 6;
      q.setFromEuler(e.set(hash(k, 1) * 6, hash(k, 2) * 6, hash(k, 3) * 6));
      m4.compose(new THREE.Vector3(x, y + sz * 0.3, z), q, new THREE.Vector3(sz, sz * (0.6 + hash(k, 5) * 0.5), sz * (0.8 + hash(k, 6) * 0.4)));
      rocks.setMatrixAt(k, m4);
    }
    rocks.castShadow = rocks.receiveShadow = true;
    g.add(rocks);
    return g;
  }
  // Cut every material in the world inside the craters (once each)
  craterSweep() {
    const skip = new Set();
    for (const p of this.jetParts) { if (p.root) skip.add(p.root); if (p.room) skip.add(p.room); if (p.tag) skip.add(p.tag); }
    for (const m of [...this.boatMeshes?.values?.() || [], ...this.bombMeshes.values(), ...this.missileMeshes.values(), ...this.craterMeshes.values()]) skip.add(m);
    for (const o of this.sundialMeshes.values()) skip.add(o.g);
    if (this.doomArt) skip.add(this.doomArt.g);
    for (const v of this.views) skip.add(v.camera);
    const visit = (o) => {
      if (skip.has(o)) return;
      if (o.isMesh) this.craterCut(o);
      for (const ch of o.children) visit(ch);
    };
    visit(this.scene);
  }
  craterCut(mesh) {
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) this.craterWrap(m);
    if (!mesh.castShadow) return;
    if (mesh.customDepthMaterial) this.craterWrap(mesh.customDepthMaterial);
    else if (!Array.isArray(mesh.material) && mesh.material && mesh.material.userData.craterCut) {
      // Its shadow is cut away too (shadows are drawn with a separate material)
      const m = mesh.material;
      this.craterDepthMats = this.craterDepthMats || new WeakMap();
      let dm = this.craterDepthMats.get(m);
      if (!dm) {
        dm = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: m.map || null, alphaMap: m.alphaMap || null, alphaTest: m.alphaTest || 0, side: m.side });
        this.craterWrap(dm);
        this.craterDepthMats.set(m, dm);
      }
      mesh.customDepthMaterial = dm;
    }
  }
  // The crater's own bowl, rocks and lava: hidden where /sphere filled it back in
  fillWrap(m) {
    const prev = m.onBeforeCompile, FU = this.fillU, FN = this.fillN;
    m.onBeforeCompile = function (sh, r) {
      prev.call(this, sh, r);
      sh.uniforms.uFills = FU; sh.uniforms.uFillN = FN;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vFlW;')
        .replace('#include <project_vertex>', `#include <project_vertex>
          { vec4 flP = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            flP = instanceMatrix * flP;
          #endif
          vFlW = (modelMatrix * flP).xyz; }`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vFlW;\nuniform vec4 uFills[${FILLS_MAX}];\nuniform int uFillN;`)
        .replace(/void main\(\)\s*\{/, `void main() {
          for (int k = 0; k < ${FILLS_MAX}; k++) { if (k >= uFillN) break; vec2 fd = vFlW.xz - uFills[k].xy; if (dot(fd, fd) < uFills[k].z * uFills[k].z) discard; }`);
    };
    m.customProgramCacheKey = () => 'cratfill';
    m.userData.craterCut = true;   // (never cut by the crater itself)
    return m;
  }
  craterWrap(m) {
    if (!m || m.userData.craterCut || m.isShaderMaterial || m.isRawShaderMaterial || m.isPointsMaterial || m.isSpriteMaterial || m.isLineBasicMaterial || m.side === THREE.BackSide) return;
    m.userData.craterCut = true;
    const prev = m.onBeforeCompile, key = m.customProgramCacheKey(), U = this.craterU, N = this.craterN, FU = this.fillU, FN = this.fillN;
    m.onBeforeCompile = function (sh, r) {
      prev.call(this, sh, r);
      if (!sh.vertexShader.includes('#include <project_vertex>') || !sh.vertexShader.includes('#include <common>') || !sh.fragmentShader.includes('#include <common>')) return;
      sh.uniforms.uCraters = U; sh.uniforms.uCraterN = N; sh.uniforms.uFills = FU; sh.uniforms.uFillN = FN;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vCrW;')
        .replace('#include <project_vertex>', `#include <project_vertex>
          { vec4 crP = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            crP = instanceMatrix * crP;
          #endif
          vCrW = (modelMatrix * crP).xyz; }`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vCrW;\nuniform vec4 uCraters[4];\nuniform int uCraterN;\nuniform vec4 uFills[${FILLS_MAX}];\nuniform int uFillN;`)
        .replace(/void main\(\)\s*\{/, `void main() {
          { bool crFilled = false;
            for (int k = 0; k < ${FILLS_MAX}; k++) { if (k >= uFillN) break; vec2 fd = vCrW.xz - uFills[k].xy; if (dot(fd, fd) < uFills[k].z * uFills[k].z) { crFilled = true; break; } }
            if (!crFilled) for (int k = 0; k < 4; k++) { if (k >= uCraterN) break; vec4 c = uCraters[k]; vec2 dd = vCrW.xz - c.xy; if (dot(dd, dd) < c.z * c.z && vCrW.y > c.w - 3.0 && vCrW.y < c.w + 90.0) discard; } }`);
    };
    m.customProgramCacheKey = () => key + '|crater';
    m.needsUpdate = true;
  }

  drawBombs(dt) {
    const w = this.w, seen = new Set();
    for (const b of w.bombs) {
      seen.add(b.id);
      let m = this.bombMeshes.get(b.id);
      const look = b.kind && this.artyLook[b.kind];
      if (!m) { m = new THREE.Mesh(look ? look.geo : this.bombGeo, look ? look.mat : this.bombMat); m.castShadow = true; this.scene.add(m); this.bombMeshes.set(b.id, m); }
      m.visible = !(b.wait > 0);
      m.position.set(b.x, b.y, b.z);
      m.lookAt(b.x + b.vx, b.y + b.vy, b.z + b.vz);
      // Smoke trails: rockets stream fire and smoke, shells a thin grey wisp
      if (m.visible && b.kind === 'fireball') {
        // A ball of fire: it churns, and leaves a trail of flame and smoke
        m.rotation.z += 0.3; m.scale.setScalar(0.9 + Math.random() * 0.25);
        this.dg.burst({ x: b.x, y: b.y, z: b.z }, Math.random() < 0.5 ? 0xff7a10 : 0xffd040, 2, { speed: 1.2, up: 0.5, size: 0.45, life: 0.35, grav: 0 });
        if (this.artySmokeT <= 0) this.dg.burst({ x: b.x, y: b.y, z: b.z }, 0x555555, 1, { speed: 0.4, up: 0.8, size: 0.6, life: 0.9 });
      }
      if (m.visible && b.t > 0.2 && this.artySmokeT <= 0 && (b.kind === 'rockets' || b.kind === 'cannon' || b.kind === 'mortar')) {
        const sp = Math.hypot(b.vx, b.vy, b.vz) || 1, back = { x: b.x - b.vx / sp, y: b.y - b.vy / sp, z: b.z - b.vz / sp };
        if (b.kind === 'rockets') this.dg.burst(back, 0xffa030, 1, { speed: 0.3, up: 0, size: 0.3, life: 0.25, grav: 0 });
        this.dg.burst(back, 0xbbbbbb, 1, { speed: 0.3, up: 0.3, size: b.kind === 'rockets' ? 0.45 : 0.3, life: b.kind === 'rockets' ? 1 : 0.6 });
      }
    }
    this.artySmokeT = this.artySmokeT <= 0 ? 0.05 : this.artySmokeT - dt;
    for (const [id, m] of this.bombMeshes) if (!seen.has(id)) { this.scene.remove(m); this.bombMeshes.delete(id); }
    w.jets.forEach((j, i) => {
      const mk = this.markers[i], h = w.heroes[i];
      const A = ARTY[j.arty || 'bomb'], ammo = j.arty && j.arty !== 'bomb' && j.ammo ? j.ammo[j.arty] : j.bombs;
      const show = h && h.inJet && j.alive && !j.scope && ammo > 0 && j.craft !== 'digger' && (A.air ? !j.landed : true);
      const p = show ? w.artyLanding(j) : null;
      mk.visible = !!p;
      if (p) {
        mk.material.color.setHex(j.arty === 'cannon' ? 0xffb020 : j.arty === 'mortar' ? 0x40ff80 : j.arty === 'rockets' ? 0xff40c0 : 0xff5030);
        mk.scale.setScalar((j.arty === 'cluster' ? 2.4 : Math.max(0.8, A.r / 7)) * (1 + Math.sin(this.time * 6) * 0.08));
        mk.position.set(p.x, groundAt(p.x, p.z).h + 0.1, p.z);
      }
    });
    for (const n of this.nukeClouds || []) {
      n.t += dt;
      const t = n.t, k = Math.min(1, t / 6), fade = t < 10 ? 1 : Math.max(0, 1 - (t - 10) / 6);
      n.flash.scale.setScalar(4 + t * 60); n.flash.material.opacity = Math.max(0, 1 - t / 0.6);
      const top = 8 + 62 * (1 - (1 - k) ** 2), capR = 6 + 18 * k;
      n.stem.scale.set(3 + 3 * k, top, 3 + 3 * k); n.stem.position.y = top / 2;
      n.cap.scale.set(capR, capR * 0.62, capR); n.cap.position.y = top + capR * 0.15;
      n.capRing.scale.set(capR * 0.95, capR * 0.95, capR * 0.6); n.capRing.position.y = top - capR * 0.1;
      const hot = Math.max(0, 1 - t / 4);   // glowing orange, cooling to grey smoke
      for (const m of [n.cap, n.capRing, n.stem]) m.material.color.setRGB(0.55 + 0.45 * hot, 0.5 + 0.12 * hot, 0.48 - 0.3 * hot);
      n.cap.material.opacity = 0.95 * fade; n.capRing.material.opacity = 0.85 * fade; n.stem.material.opacity = 0.8 * fade;
      const gr = n.r * (0.3 + 3 * Math.min(1, t / 3)); n.ground.scale.set(gr, gr, 3 + t); n.ground.position.y = 1.5; n.ground.material.opacity = 0.8 * Math.max(0, 1 - t / 5);
      n.g.position.x += dt * 1.2;   // the cloud drifts off on the wind
    }
    for (const n of (this.nukeClouds || []).filter((c) => c.t > 16)) { this.scene.remove(n.g); n.g.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); }
    if (this.nukeClouds) this.nukeClouds = this.nukeClouds.filter((c) => c.t <= 16);
    for (const f of this.resetFx || []) {
      f.t += dt;
      const k = Math.min(1, f.t / 0.8), s = Math.max(0.01, f.r * (1 - (1 - k) ** 3));
      f.g.scale.setScalar(s); f.ring.scale.setScalar(s);
      const fade = f.t < 0.8 ? 1 : Math.max(0, 1 - (f.t - 0.8) / 1.2);
      f.g.material.opacity = 0.35 * fade; f.ring.material.opacity = 0.9 * fade;
    }
    for (const f of (this.resetFx || []).filter((x) => x.t > 2)) { this.scene.remove(f.g, f.ring); for (const m of [f.g, f.ring]) { m.geometry.dispose(); m.material.dispose(); } }
    if (this.resetFx) this.resetFx = this.resetFx.filter((x) => x.t <= 2);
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
      this.drawHeadlights(j, this.jetParts[i]);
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
    if (p.interior) p.interior.visible = stationary || ((j.craft === 'digger' || j.craft === 'mech') && hero.inJet && hero.cameraMode === 'first');   // the excavator's seat and levers, around you in its cab
    if (p.cabin) {
      p.cabin.material.opacity = stationary ? 0.28 : 1;
      p.cabin.material.depthWrite = !stationary;
    }
    if (p.cabinRoof) {
      p.cabinRoof.material.opacity = stationary ? 0.3 : 1;
      p.cabinRoof.material.depthWrite = !stationary;
    }
    if (p.wheels) p.wheels.forEach((w) => { w.rotation.x += j.speed / 0.45 * (1 / 60); });
    if (p.dragon) {
      // The dragon flaps (faster climbing or flying fast, slow glides when
      // cruising, folded on the ground), sways its tail, bobs its head, tucks
      // its legs up in flight and opens its jaw to breathe fire
      const D = p.dragon, t = this.time, air = !j.landed, fast = j.boosting ? 1.5 : 1;
      D.flap = (D.flap || 0) + (air ? (3.2 + Math.max(0, j.vel.y) * 0.25) * fast : 0) * (1 / 60);
      const beat = air ? Math.sin(D.flap * Math.PI * 2) : 0;
      const fold = air ? 0 : 1;
      D.wings.forEach((w) => {
        // Flying: up and down. Landed: folded back along its sides, tips a little raised
        const k = D.fold = (D.fold ?? 1) + ((air ? 0 : 1) - (D.fold ?? 1)) * 0.08;
        w.rotation.z = (beat * 0.75 + 0.1) * (1 - k) + 0.3 * k;
        w.rotation.y = -0.05 * (1 - k) + 1.25 * k;
        w.scale.set(w.userData.side * (1 - 0.45 * k), 1, 1 - 0.35 * k);
      });
      if (air) p.root.position.y += -beat * 0.18;             // bobs with each beat
      D.tail.forEach((seg, n) => { seg.rotation.y = Math.sin(t * 2.2 - n * 0.6) * (0.12 + fold * 0.05); seg.rotation.x = air ? 0.04 : -0.05 + (n > 3 ? 0.08 : 0); });
      D.neck.rotation.x = Math.sin(t * 1.6) * 0.05 + (air ? 0.12 : -0.05) + j.pitch * 0.2;
      D.head.rotation.y = air ? -j.roll * 0.3 : Math.sin(t * 0.7) * 0.25;
      const fire = (j.breathT || 0) > 0;
      D.jaw.rotation.x += ((fire ? 0.55 : 0.04) - D.jaw.rotation.x) * 0.35;
      D.glow.visible = fire;
      if (fire) D.glow.scale.setScalar(0.8 + Math.random() * 0.5);
      D.legs.forEach((L, n) => { L.rotation.x += ((air ? (n > 1 ? 0.9 : -0.7) : 0) - L.rotation.x) * 0.15; });
      D.rider.visible = !!(hero && hero.inJet && hero.cameraMode !== 'first');
    }
    if (p.mech) {
      // The mech walks: legs swing from the hips, knees bend as each foot
      // comes forward, feet stay flat; the body dips with every step. In a
      // jump the legs tuck up and the jets fire.
      const M = p.mech, ph = j.stride || 0, walk = Math.min(1, Math.abs(j.speed) / 3), dir = j.speed < 0 ? -1 : 1, air = j.jumpY > 0;
      M.legs.forEach((L, n) => {
        const a = ph + n * Math.PI;
        let hip = -Math.sin(a) * 0.5 * walk * dir, knee = Math.max(0, Math.cos(a)) * 0.85 * walk;
        if (air) { hip = -0.55; knee = 1.1; }
        L.hip.rotation.x += (hip - L.hip.rotation.x) * 0.5;
        L.knee.rotation.x += (knee - L.knee.rotation.x) * 0.5;
        L.ankle.rotation.x = -(L.hip.rotation.x + L.knee.rotation.x);
      });
      if (!air) p.root.position.y -= Math.abs(Math.sin(ph)) * 0.18 * walk;
      for (const f of M.flames) { f.visible = air && j.jumpV > -6; f.scale.set(1, 0.7 + Math.random() * 0.6, 1); }
      // Arms swing a little as it walks; the arm that just fired kicks back
      M.arms.forEach((A, n) => {
        const side = n === 0 ? -1 : 1, fired = j.gunSide === side && j.gunCD > 0.02;
        A.sh.rotation.x = Math.sin(ph + (n ? 0 : Math.PI)) * 0.12 * walk;
        A.gun.position.z = 0.1 - (fired ? 0.3 : 0);
        A.flash.visible = fired;
      });
    }
    if (p.arm) {
      // The excavator's scoop: reach down, bite, curl the bucket and lift
      const k = j.scoopT > 0 ? 1 - j.scoopT / SCOOP_T : 1;
      const ease = (a, b, t) => a + (b - a) * (t * t * (3 - 2 * t));
      const REST = [-0.55, -0.3, -0.6], DOWN = [-0.12, -0.1, 0.45], BITE = [-0.12, -0.35, -1.3];
      const pose = k < 0.45 ? REST.map((r, n) => ease(r, DOWN[n], k / 0.45)) : k < 0.6 ? DOWN.map((d, n) => ease(d, BITE[n], (k - 0.45) / 0.15)) : BITE.map((b, n) => ease(b, REST[n], (k - 0.6) / 0.4));
      p.arm.boom.rotation.x = pose[0];
      p.arm.stick.rotation.x = pose[1];
      p.arm.bucket.rotation.x = pose[2];
      p.arm.dirt.visible = k >= 0.55 && k < 0.97;
    }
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

  // Power orbs (game/orbs.js): a glowing glass ball with its icon inside and
  // a soft halo, a ring spinning round it, a glow on the ground and a tall
  // beam of light so you can spot one from far off. Plus what your powers
  // look like: a shield bubble, a ghostly shimmer, a red glow for strength,
  // enemies frozen in ice, and rings for the blasts.
  drawOrbs(dt) {
    const w = this.w, seen = new Set(), t = this.time;
    if (!w.orbs) return;
    if (!this.orbMeshes) this.makeOrbArt();
    for (const o of w.orbs.list) {
      seen.add(o.id);
      let m = this.orbMeshes.get(o.id);
      if (!m) {
        const art = this.orbArt[o.kind];
        m = new THREE.Group();
        const float = new THREE.Group();
        m.add(float);
        const ball = new THREE.Mesh(this.orbBall, art.ball);
        const core = new THREE.Mesh(this.orbCore, art.core);
        const ring = new THREE.Mesh(this.orbRing, art.ring);
        ring.rotation.x = Math.PI / 2.6;
        const halo = new THREE.Sprite(art.halo);
        halo.scale.set(1.9, 1.9, 1);
        const icon = new THREE.Sprite(art.icon);
        icon.scale.set(0.95, 0.95, 1);
        float.add(halo, ball, core, ring, icon);
        const beam = new THREE.Mesh(this.orbBeam, art.beam);
        beam.position.y = 9;
        const glow = new THREE.Mesh(this.orbGlow, art.glow);
        glow.rotation.x = -Math.PI / 2;
        glow.position.y = 0.04;
        m.add(beam, glow);
        Object.assign(m.userData, { float, ball, ring, halo, glow, spawn: 0 });
        this.scene.add(m);
        this.orbMeshes.set(o.id, m);
      }
      const u = m.userData;
      u.spawn = Math.min(1, u.spawn + dt * 3);   // pops in
      const pop = u.spawn < 1 ? 1 - Math.pow(1 - u.spawn, 3) * Math.cos(u.spawn * 9) * 0.3 : 1;
      m.position.set(o.x, LAND_Y, o.z);
      u.float.position.y = 1.15 + Math.sin(t * 2.5 + o.id) * 0.18;
      u.float.scale.setScalar(pop * (1 + Math.sin(t * 5 + o.id) * 0.05));
      u.ball.rotation.y = t * 1.5;
      u.ring.rotation.z = t * 2.2 + o.id;
      u.halo.material.opacity = 0.32 + Math.sin(t * 3 + o.id) * 0.1;
      u.glow.scale.setScalar(1 + Math.sin(t * 2.5 + o.id) * 0.12);
    }
    for (const [id, m] of this.orbMeshes) if (!seen.has(id)) {
      this.scene.remove(m);
      this.orbMeshes.delete(id);
    }
    this.drawPowerFx(dt);
  }

  makeOrbArt() {
    this.orbMeshes = new Map();
    this.orbArt = {};
    const halo = (css) => canvasTexture(128, 128, (c) => {
      const g = c.createRadialGradient(64, 64, 4, 64, 64, 64);
      g.addColorStop(0, css + 'ff'); g.addColorStop(0.35, css + '88'); g.addColorStop(1, css + '00');
      c.fillStyle = g; c.fillRect(0, 0, 128, 128);
    });
    for (const [k, p] of Object.entries(POWERS)) {
      const css = '#' + p.color.toString(16).padStart(6, '0');
      const hl = halo(css);
      this.orbArt[k] = {
        ball: new THREE.MeshStandardMaterial({ color: p.color, emissive: p.color, emissiveIntensity: 0.6, transparent: true, opacity: 0.4, roughness: 0.05, metalness: 0.2, depthWrite: false }),
        core: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false }),
        ring: new THREE.MeshBasicMaterial({ color: p.color, transparent: true, opacity: 0.85, depthWrite: false }),
        beam: new THREE.MeshBasicMaterial({ color: p.color, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
        glow: new THREE.MeshBasicMaterial({ map: hl, color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }),
        halo: new THREE.SpriteMaterial({ map: hl, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
        icon: new THREE.SpriteMaterial({ map: canvasTexture(128, 128, (c) => {
          c.shadowColor = css; c.shadowBlur = 18;
          c.font = '88px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(p.icon, 64, 70);
        }), transparent: true, depthWrite: false, depthTest: true }),
        css,
      };
    }
    this.orbBall = new THREE.IcosahedronGeometry(0.55, 3);
    this.orbCore = new THREE.IcosahedronGeometry(0.22, 1);
    this.orbRing = new THREE.TorusGeometry(0.78, 0.035, 6, 40);
    this.orbBeam = new THREE.CylinderGeometry(0.1, 0.22, 18, 10, 1, true);
    this.orbGlow = new THREE.PlaneGeometry(2.2, 2.2);
    // Effects for powers you have on
    this.fxBubble = new THREE.IcosahedronGeometry(1.05, 3);
    this.fxIce = new THREE.BoxGeometry(1, 1, 1);
    this.fxRing = new THREE.RingGeometry(0.85, 1, 64);
    this.fxMats = {
      shield: new THREE.MeshStandardMaterial({ color: POWERS.shield.color, emissive: POWERS.shield.color, emissiveIntensity: 0.5, transparent: true, opacity: 0.22, roughness: 0.1, depthWrite: false, side: THREE.DoubleSide }),
      ghost: new THREE.MeshBasicMaterial({ color: POWERS.ghost.color, transparent: true, opacity: 0.18, depthWrite: false, blending: THREE.AdditiveBlending }),
      invisible: new THREE.MeshBasicMaterial({ color: POWERS.invisible.color, transparent: true, opacity: 0.1, depthWrite: false, blending: THREE.AdditiveBlending, wireframe: true }),
      strength: new THREE.MeshBasicMaterial({ color: POWERS.strength.color, transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending }),
      speed: new THREE.MeshBasicMaterial({ color: POWERS.speed.color, transparent: true, opacity: 0.12, depthWrite: false, blending: THREE.AdditiveBlending }),
      magnet: new THREE.MeshBasicMaterial({ color: POWERS.magnet.color, transparent: true, opacity: 0.12, depthWrite: false, blending: THREE.AdditiveBlending, wireframe: true }),
      ice: new THREE.MeshStandardMaterial({ color: 0xbff4ff, emissive: 0x3a8aa8, emissiveIntensity: 0.4, transparent: true, opacity: 0.5, roughness: 0.05, metalness: 0.1, depthWrite: false }),
    };
    this.heroFx = new Map();   // hero id -> { kind -> mesh }
    this.iceFx = new Map();    // frozen mob id -> ice block
    this.ringFx = [];          // blast rings growing outward
  }

  drawPowerFx(dt) {
    const w = this.w, t = this.time;
    // Around each player: one see-through bubble per power they have on
    const AURA = { shield: 1, ghost: 1.12, invisible: 1.2, strength: 0.95, speed: 1.28, magnet: 1.4 };
    for (const h of w.heroes) {
      let fx = this.heroFx.get(h.id);
      if (!fx) { fx = {}; this.heroFx.set(h.id, fx); }
      const show = h.alive && !h.inJet && !h.inRocket && !h.under && !h.inBuilding;
      for (const k of Object.keys(AURA)) {
        const on = show && h.powers && h.powers[k] > 0;
        let m = fx[k];
        if (!on) { if (m) m.visible = m.userData.on = false; continue; }
        if (!m) { m = fx[k] = new THREE.Mesh(this.fxBubble, this.fxMats[k]); this.scene.add(m); }
        const left = h.powers[k], blink = left < 5 && Math.floor(t * 6) % 2;
        m.visible = m.userData.on = !blink;   // (hidden in your own first-person view: render)
        const s = AURA[k] * (1 + Math.sin(t * 4 + AURA[k] * 7) * 0.04);
        m.scale.set(s * 0.9, s * 1.15, s * 0.9);
        m.position.set(h.x, LAND_Y + (h.elev || 0) + 1, h.z);
        m.rotation.y = t * (k === 'magnet' ? -1.5 : 0.8);
      }
      if (show && h.powers && h.powers.speed > 0 && h.moving && Math.random() < 0.6) this.dg.burst({ x: h.x, y: LAND_Y + 0.15, z: h.z }, POWERS.speed.color, 1, { speed: 0.6, up: 0.6, size: 0.1, life: 0.4 });
      if (show && h.powers && h.powers.ghost > 0 && Math.random() < 0.15) this.dg.burst({ x: h.x, y: LAND_Y + 1 + Math.random(), z: h.z }, POWERS.ghost.color, 1, { speed: 0.4, up: 1, size: 0.08, life: 0.7 });
    }
    // Frozen enemies: in a block of ice
    const seen = new Set();
    for (const m of [...w.mobs, ...w.npcs]) {
      if (!(m.frozenT > 0) || m.alive === false) continue;
      seen.add(m.id);
      let ice = this.iceFx.get(m.id);
      if (!ice) { ice = new THREE.Mesh(this.fxIce, this.fxMats.ice); this.scene.add(ice); this.iceFx.set(m.id, ice); }
      const big = (m.def && m.def.size) || 1, r = Math.max(0.5, (m.r || 0.4) * 2.4) * big;
      const melt = Math.min(1, m.frozenT / 1.5);   // shrinks as it thaws
      ice.scale.set(r, 2.1 * big * (0.4 + 0.6 * melt), r);
      ice.position.set(m.x, LAND_Y + ice.scale.y / 2, m.z);
      ice.rotation.y = (m.id % 7) * 0.4;
    }
    for (const [id, ice] of this.iceFx) if (!seen.has(id)) {
      this.dg.burst({ x: ice.position.x, y: ice.position.y, z: ice.position.z }, 0xd8f8ff, 10, { speed: 2, up: 2, size: 0.12, life: 0.6 });
      this.scene.remove(ice); this.iceFx.delete(id);
    }
    // Blast rings
    for (const r of this.ringFx) {
      r.t += dt;
      const k = Math.min(1, r.t / r.life);
      r.mesh.scale.setScalar(0.5 + (r.r - 0.5) * (1 - Math.pow(1 - k, 3)));
      r.mesh.material.opacity = 0.85 * (1 - k);
    }
    for (const r of this.ringFx) if (r.t >= r.life) { this.scene.remove(r.mesh); r.mesh.material.dispose(); }
    this.ringFx = this.ringFx.filter((r) => r.t < r.life);
  }

  // A flat ring that races outward along the ground
  ringBlast(at, color, radius, life = 0.6) {
    if (!this.orbMeshes) this.makeOrbArt();
    const mesh = new THREE.Mesh(this.fxRing, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(at.x, LAND_Y + 0.15, at.z);
    this.scene.add(mesh);
    this.ringFx.push({ mesh, t: 0, life, r: radius });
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
      // Dragon fire: flames (yellow near the mouth, red and smoky as it dies)
      if (b.fire) {
        const k = 1 - b.life / 0.45;
        this.dg.burst({ x: b.x, y: b.y, z: b.z }, k < 0.35 ? 0xffd040 : k < 0.7 ? 0xff7a10 : 0xd0301a, 1, { speed: 0.8, up: 0.6, size: 0.28 + k * 0.55, life: 0.22, grav: -1 });
        if (k > 0.75 && Math.random() < 0.15) this.dg.burst({ x: b.x, y: b.y, z: b.z }, 0x444444, 1, { speed: 0.3, up: 1, size: 0.7, life: 0.8, grav: -0.5 });
        continue;
      }
      if (n >= 120) break;
      q.setFromUnitVectors(Z, v(b.vx, b.vy, b.vz).normalize());
      m4.compose(v(b.x, b.y, b.z), q, one);
      this.bulletMesh.setMatrixAt(n++, m4);
    }
    this.bulletMesh.count = n;
    this.bulletMesh.instanceMatrix.needsUpdate = true;
  }

  // First person: your own arms in front of you, holding your weapon (right)
  // and your bow or gun (left). They swing when you attack, kick back when
  // you shoot, and bob as you walk.
  updateFirstPersonArms(view, dt) {
    const h = view.hero;
    if (!view.fp) {
      view.fp = firstPersonArms(h.color);
      view.fp.melee = view.fp.ranged = undefined;
      view.camera.add(view.fp.root);
      if (!view.camera.parent) this.scene.add(view.camera);
    }
    const fp = view.fp, j = this.w.jets[h.index];
    const show = !this.w.demo && !h.glide && h.cameraMode === 'first' && h.alive && !h.scope && !h.tower && (!h.inJet || h.inRocket) && !(h.inJet && j && j.scope);
    fp.root.visible = show;
    if (!show) return;
    const [left, right] = fp.arms;
    const fists = !h.under && (h.melee === 'fists' || h.fistMode);
    // The weapons in your hands (rebuilt when they change); the shovel in your tunnels
    const meleeId = h.under ? h.digTool || 'shovel' : fists ? null : h.melee, rangedId = fists || h.under ? null : h.ranged;
    const hold = (arm, id, kind) => {
      const g = arm.userData.grip;
      if (fp[kind] === id) return;
      fp[kind] = id;
      for (const c of [...g.children]) { g.remove(c); c.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); }
      if (!id) return;
      const m = this.dg.weaponMesh(id);
      m.traverse((o) => { if (o.isMesh) o.castShadow = false; });
      if (id === 'jackhammer') { m.scale.setScalar(0.6); m.position.z = 0.04; }   // (it's big, right in front of you)
      g.add(m);
      // Blades point forward and up; guns straight ahead; bows stand upright
      const gun = ['rifle', 'sniper', 'pistol', 'crossbow'].includes(id);
      g.rotation.set(kind === 'ranged' ? (gun ? Math.PI / 2 : 0.2) : id === 'jackhammer' ? Math.PI / 2 - 0.15 : Math.PI / 2 + 0.6, 0, kind === 'ranged' && !gun ? 0.25 : 0);
    };
    hold(right, meleeId, 'melee');
    hold(left, rangedId, 'ranged');
    // A new swing starts: remember how long it lasts, for the animation
    if (h.swingT > (fp.lastSwing || 0) + 0.001) fp.swingLen = h.swingT;
    fp.lastSwing = h.swingT;
    const sw = h.swingT > 0 && fp.swingLen ? 1 - h.swingT / fp.swingLen : -1;   // 0..1 through a swing
    const bob = h.moving ? Math.sin(h.walk * 1.4) * 0.014 : Math.sin(this.time * 1.6) * 0.004;
    const sway = h.moving ? Math.cos(h.walk * 0.7) * 0.012 : 0;
    // Rest: hands low on either side, reaching forward
    right.position.set(0.27 + sway, -0.3 + bob, -0.52);
    right.rotation.set(0.12, 0.12, 0);
    left.position.set(-0.27 + sway, -0.31 - bob, -0.52);
    left.rotation.set(0.12, -0.12, 0);
    if (meleeId === 'jackhammer') {
      // Both hands on the jackhammer, pointing ahead; it shakes while it drills
      right.position.set(0.2, -0.4 + bob, -0.5); left.position.set(0.06, -0.4 + bob, -0.5);
      left.rotation.set(0.12, 0.2, 0);
      if (h.drillT > 0) {
        const jx = (Math.random() - 0.5) * 0.03, jy = (Math.random() - 0.5) * 0.03, jz = Math.random() * 0.05;
        for (const arm of [left, right]) { arm.position.x += jx; arm.position.y += jy; arm.position.z -= jz; }
      }
    } else if (fists) {
      // Guard up, and punches straight out (jab, cross, then a hook)
      right.position.set(0.2, -0.25 + bob, -0.5); left.position.set(-0.2, -0.25 - bob, -0.5);
      if (sw >= 0) {
        const arm = h.combo === 1 ? left : right, k = Math.sin(sw * Math.PI);
        arm.position.z -= k * 0.22; arm.position.x *= 1 - k * 0.6; arm.position.y += k * 0.05;
      }
    } else if (sw >= 0) {
      // A sweep from right to left (a big overhead chop on the third hit)
      const k = sw < 0.25 ? sw / 0.25 : 1, back = Math.sin(sw * Math.PI);
      if (h.combo === 0) { right.rotation.x = 0.12 + 0.9 - k * 1.8; right.position.y += back * 0.08; }
      else { right.rotation.y = 0.12 + 0.9 - k * 2.0; right.position.x -= back * 0.14; right.rotation.z = -back * 0.5; }
      right.position.z -= back * 0.1;
    }
    if (h.shootT > 0) {
      // Recoil: the left hand kicks back and up
      const k = h.shootT / 0.25;
      left.position.z += k * 0.08; left.rotation.x += k * 0.35;
    }
  }

  // On foot: up and behind, looking down a little ahead of the hero. In the
  // jet: a chase camera. The demo (menu background) circles Home Island.
  updateCamera(view, dt) {
    const w = this.w, h = view.hero, j = w.jets[h.index], cam = view.camera;
    const firstPerson = h.cameraMode === 'first' && !(h.glide && !h.glideEyes);
    let pos, look, fov = 50, snap = false;
    // First person on foot: your eyes, looking where you've turned (and up / down)
    const eyes = (height) => {
      const p = h.pitch || 0, cp = Math.cos(p), bob = h.moving ? Math.abs(Math.sin(h.walk * 1.4)) * 0.05 : 0;
      pos = v(h.x, LAND_Y + (h.elev || 0) + height + bob, h.z);
      look = v(pos.x + Math.cos(h.face) * cp * 10, pos.y + Math.sin(p) * 10, pos.z + Math.sin(h.face) * cp * 10);
      fov = 74;
      snap = true;     // no lag: the view turns exactly with the stick / mouse
    };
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
      if (firstPerson) eyes(1.45);
      else {
        const sideX = Math.cos(j.yaw), sideZ = -Math.sin(j.yaw);
        pos = v(j.x + sideX * 9, LAND_Y + h.elev + 4, j.z + sideZ * 9);
        look = v(j.x, LAND_Y + h.elev + 0.5, j.z);
      }
    } else if (h.inJet && j.alive) {
      const f = forwardOf(j.yaw, j.pitch);
      if (firstPerson && j.craft === 'digger') {
        // In the excavator's cab (on its left, render buildExcavator): the
        // driver's seat, looking ahead and a little down at the arm and bucket
        const turn = new THREE.Euler(-j.pitch, j.yaw, j.roll, 'YXZ');
        const eye = v(-0.4, 1.78, 0.42).applyEuler(turn), ahead = v(0.12, -0.3, 1).normalize().applyEuler(turn);
        pos = v(j.x + eye.x, j.y + eye.y, j.z + eye.z);
        look = v(pos.x + ahead.x * 20, pos.y + ahead.y * 20, pos.z + ahead.z * 20);
        fov = 78;
        snap = true;
      } else if (firstPerson) {
        const eye = j.craft === 'car' ? 0.88 : j.craft === 'digger' ? 1.55 : j.craft === 'mech' ? 1.2 : j.craft === 'heli' ? 0.45 : j.craft === 'dragon' ? 3.0 : 0.32;
        const sit = j.craft === 'dragon' ? 0.55 : 0.65;   // on the dragon: in the saddle, behind its neck
        pos = v(j.x + f.x * sit, j.y + eye + f.y * 0.5, j.z + f.z * sit);
        look = v(pos.x + f.x * 36, pos.y + f.y * 36, pos.z + f.z * 36);
        fov = 76;
      } else {
        const chase = forwardOf(j.yaw, j.pitch * 0.6);
        if (j.under) {
          // The excavator down in the tunnels: close behind and above, looking
          // down into the tunnel (render/tunnels.js draws the earth around it)
          pos = v(j.x - chase.x * 5, j.y + 10, j.z - chase.z * 5);
          look = v(j.x + chase.x * 3, j.y + 0.5, j.z + chase.z * 3);
          fov = 62;
        } else {
        const back = j.craft === 'digger' ? 9 : j.craft === 'mech' ? 12 : j.craft === 'dragon' ? 14 : 16, lift = j.craft === 'digger' ? 4.5 : j.craft === 'mech' ? 6 : 5;   // closer behind the slow excavator
        pos = v(j.x - chase.x * back, j.y - chase.y * back + lift, j.z - chase.z * back);
        look = v(j.x + chase.x * 25, j.y + chase.y * 25 + 1.5, j.z + chase.z * 25);
        fov = j.boosting ? 72 : 62;
        pos.y = Math.max(pos.y, groundAt(pos.x, pos.z).h + 1.5);
        }
      }
    } else {
      if (firstPerson) eyes(h.glide ? 0.5 : h.alive ? 1.5 : 0.4);
      else if (h.glide) {
        // Flying on your elytra: close behind and a little above your wings
        const p = (h.pitch || 0) * 0.75, cp = Math.cos(p), c = Math.cos(h.face) * cp, s = Math.sin(h.face) * cp, y = LAND_Y + h.elev + 0.4;
        pos = v(h.x - c * 5.5, y - Math.sin(p) * 5.5 + 1.7, h.z - s * 5.5);
        look = v(h.x + c * 12, y + Math.sin(p) * 12 + 0.8, h.z + s * 12);
        pos.y = Math.max(pos.y, groundAt(pos.x, pos.z).h + 1);
        fov = h.glide.boostT > 0 ? 84 : 66 + Math.min(12, h.glide.speed * 0.35);
        snap = h.glide.t > 0.6;   // (swings round behind you as you take off, then no lag: you're fast)
      }
      else if (h.lift) {
        // In the deep drill's lift: just behind you in the cage, looking past
        // you at the shaft wall going by (no lag: it moves fast)
        const y = LAND_Y + (h.elev || 0), p = h.pitch || 0;
        const sx = -Math.sin(h.face) * 0.5, sz = Math.cos(h.face) * 0.5;   // off to one side, so you're not in the way
        pos = v(h.x - Math.cos(h.face) * 0.65 + sx, y + 2.3, h.z - Math.sin(h.face) * 0.65 + sz);
        look = v(h.x + Math.cos(h.face) * 1.6 - sx, y + 0.9 + Math.sin(p) * 4, h.z + Math.sin(h.face) * 1.6 - sz);
        fov = 72;
        snap = true;
      } else if (h.under) {
        // In your tunnels: straight down into the tunnel from above (the
        // earth around it is drawn as solid tops; render/tunnels.js)
        const y = LAND_Y + (h.elev || 0);
        pos = v(h.x, y + 11, h.z + 3);
        look = v(h.x, y + 0.6, h.z - 1.2);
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
    if (snap || view.camPos.distanceTo(pos) > 120) { view.camPos.copy(pos); view.camLook.copy(look); }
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
