// Draws the Airplanes game (game/air.js): sea, islands, clouds, blocky planes,
// tracers, missiles with smoke, and explosions. Renders through the active
// graphics tier's WebGLRenderer into its own scene. With two human pilots the
// screen is split left/right, one chase camera each.
import * as THREE from '../../vendor/three.module.js';
import { ARENA_R, CEILING, LAND_Y, ISLANDS, TEAM_COLORS, forwardOf } from '../game/air.js';

const v = (x, y, z) => new THREE.Vector3(x, y, z);
const rand = (a, b) => a + Math.random() * (b - a);

export class SkyScene {
  constructor(tier, game) {
    this.tier = tier;
    this.gl = tier.renderer;
    this.g = game;
    this.time = 0;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x8ec4f0);
    this.scene.fog = new THREE.Fog(0x8ec4f0, 180, 620);

    this.buildWorld();
    this.planes = game.planes.map((p) => this.buildPlane(p));
    this.planes.forEach((m, i) => this.addGear(m, game.planes[i]));
    this.buildFx();

    // One chase camera per human pilot (the demo follows a CPU instead).
    const watch = game.humans.length ? game.humans : [game.planes[0]];
    this.views = watch.map((p) => ({
      plane: p,
      camera: new THREE.PerspectiveCamera(62, 1, 0.5, 1200),
      pos: v(p.pos ? p.pos.x : 0, 60, 0),
      look: v(0, 50, 0),
      shake: 0,
      rect: { x: 0, y: 0, w: 1, h: 1 },
    }));
    this.demoT = 0;
    game.on((e) => this.effect(e));
  }

  dispose() {
    this.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) { if (m.map) m.map.dispose(); m.dispose(); }
    });
  }

  // ---------------------------------------------------------------- world
  buildWorld() {
    const s = this.scene;
    s.add(new THREE.HemisphereLight(0xdff0ff, 0x3a6a8a, 1.4));
    const sun = new THREE.DirectionalLight(0xfff0d8, 2.0);
    sun.position.set(-200, 300, 120);
    s.add(sun);

    // Sea with gentle bands of color
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g2 = c.getContext('2d');
    g2.fillStyle = '#2a78b0';
    g2.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 300; i++) {
      g2.fillStyle = Math.random() < 0.5 ? '#3a8cc4' : '#246aa0';
      g2.globalAlpha = 0.4;
      g2.fillRect(Math.random() * 256, Math.random() * 256, 20 + Math.random() * 30, 2);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(60, 60);
    this.seaTex = tex;
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35, metalness: 0.1 }));
    s.add(sea);

    // Islands: solid ground from game/air.js (the same shapes the planes land on)
    const sand = new THREE.MeshStandardMaterial({ color: 0xe8d49a, roughness: 1, flatShading: true });
    const grass = new THREE.MeshStandardMaterial({ color: 0x4a8a3a, roughness: 1, flatShading: true });
    const rock = new THREE.MeshStandardMaterial({ color: 0x7a7468, roughness: 1, flatShading: true });
    ISLANDS.forEach((is, i) => {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(is.r, is.r * 1.08, 3, 32), sand);
      base.position.set(is.x, LAND_Y - 1.5, is.z);
      s.add(base);
      const lawn = new THREE.Mesh(new THREE.CylinderGeometry(is.r * 0.86, is.r * 0.86, 0.1, 32), grass);
      lawn.position.set(is.x, LAND_Y + 0.02, is.z);
      s.add(lawn);
      const hill = new THREE.Mesh(new THREE.ConeGeometry(is.hill.r, is.hill.h, 9), i % 3 ? grass : rock);
      hill.position.set(is.hill.x, LAND_Y + is.hill.h / 2, is.hill.z);
      s.add(hill);
      if (is.runway) this.buildAirfield(is);
    });

    // Clouds: clusters of white blocks at different heights (they show your speed)
    const cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.92, flatShading: true });
    const cloudGeo = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < 46; i++) {
      const grp = new THREE.Group();
      const n = 3 + Math.floor(Math.random() * 4);
      for (let k = 0; k < n; k++) {
        const b = new THREE.Mesh(cloudGeo, cloudMat);
        b.scale.set(rand(10, 22), rand(5, 9), rand(8, 16));
        b.position.set(rand(-12, 12), rand(-2, 3), rand(-8, 8));
        grp.add(b);
      }
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * (ARENA_R + 120);
      grp.position.set(Math.cos(a) * r, rand(45, CEILING + 30), Math.sin(a) * r);
      s.add(grp);
    }

    // The arena edge: a faint red curtain
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(ARENA_R + 20, ARENA_R + 20, CEILING + 60, 64, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xff5040, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false }));
    wall.position.y = (CEILING + 60) / 2;
    s.add(wall);
  }

  // ---------------------------------------------------------------- planes
  buildPlane(p) {
    const root = new THREE.Group();
    root.rotation.order = 'YXZ';
    const body = new THREE.MeshStandardMaterial({ color: p.color, roughness: 0.45, metalness: 0.2, flatShading: true });
    // A designed aircraft (game/air.js buildCraft) has its own trim color and parts.
    const design = p.craft.design || null;
    const white = new THREE.MeshStandardMaterial({ color: design ? design.trim : 0xf2f2f2, roughness: 0.5, flatShading: true });
    const dark = new THREE.MeshStandardMaterial({ color: 0x222428, roughness: 0.6 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x9fd8ff, roughness: 0.1, metalness: 0.6 });
    const add = (geo, mat, x, y, z, parent = root) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); parent.add(m); return m; };
    const parts = { root, body, glass };
    const mats = { body, white, dark, glass };
    const wings = design ? design.wings : 'straight';
    // Nose points +z
    if (p.craftId === 'quad') this.buildQuad(add, parts, mats);
    else if (p.craftId === 'rocket') this.buildRocket(add, parts, mats, wings);
    else this.buildPlaneBody(add, parts, mats, wings);
    // Heavy armor shows as bolted-on plates.
    if (design && design.armor >= 4) this.addArmor(add, p.craftId, dark, design.armor);
    this.scene.add(root);

    // Name tag and team marker that stay the same size on screen. The stripe is
    // the team color, since a designed aircraft can be any color.
    const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tagTexture(p.name, TEAM_COLORS[p.team]), depthTest: false, sizeAttenuation: false, transparent: true }));
    tag.scale.set(0.12, 0.03, 1);
    tag.renderOrder = 10;
    this.scene.add(tag);
    parts.tag = tag;
    return parts;
  }

  // Quadcopter: a flat body on an X of arms, a spinning rotor at each corner.
  buildQuad(add, parts, { body, white, dark, glass }) {
    add(new THREE.BoxGeometry(1.7, 0.6, 1.9), body, 0, 0, 0);                 // body
    const canopy = add(new THREE.SphereGeometry(0.75, 12, 8), glass, 0, 0.5, -0.1);
    canopy.scale.set(0.9, 0.55, 1.05);
    add(new THREE.BoxGeometry(1.2, 0.12, 1.3), white, 0, 0.42, -0.1);         // canopy rim
    add(new THREE.BoxGeometry(0.7, 0.45, 0.35), glass, 0, -0.05, 1.05);       // camera / gun pod
    for (const a of [Math.PI / 4, -Math.PI / 4]) {                            // arms
      const arm = add(new THREE.BoxGeometry(0.3, 0.22, 5.2), dark, 0, 0.1, 0);
      arm.rotation.y = a;
    }
    const rotorBlade = new THREE.BoxGeometry(2.0, 0.06, 0.2);
    const discGeo = new THREE.CylinderGeometry(1.05, 1.05, 0.02, 20);
    const discMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.18, depthWrite: false });
    parts.rotors = [];
    for (const [x, z] of [[1.84, 1.84], [-1.84, 1.84], [1.84, -1.84], [-1.84, -1.84]]) {
      // Front motors are white so you can tell which way it faces.
      add(new THREE.CylinderGeometry(0.28, 0.32, 0.5, 8), z > 0 ? white : body, x, 0.3, z);
      const rotor = new THREE.Group();
      rotor.position.set(x, 0.6, z);
      parts.root.add(rotor);
      add(rotorBlade, dark, 0, 0, 0, rotor);
      add(rotorBlade, dark, 0, 0, 0, rotor).rotation.y = Math.PI / 2;
      add(discGeo, discMat, 0, 0, 0, rotor);
      parts.rotors.push(rotor);
    }
    for (const x of [-0.6, 0.6]) add(new THREE.BoxGeometry(0.12, 0.12, 1.8), dark, x, -0.6, 0);   // skids
  }

  // Rocket: a round body with a pointed nose, four tail fins and a flame.
  // wings: fin shape (straight, swept, delta = big fins, biplane = extra canards at the nose).
  buildRocket(add, parts, { body, white, dark, glass }, wings = 'straight') {
    const along = (geo) => geo.rotateX(Math.PI / 2);                          // cylinder axis along z
    add(along(new THREE.CylinderGeometry(0.75, 0.75, 4.6, 12)), body, 0, 0, 0);
    add(along(new THREE.ConeGeometry(0.75, 1.8, 12)), white, 0, 0, 3.2);      // nose cone
    add(along(new THREE.CylinderGeometry(0.77, 0.77, 0.35, 12)), white, 0, 0, 1.4);   // stripe
    add(new THREE.SphereGeometry(0.38, 10, 8), glass, 0, 0.55, 1.9);          // window
    const fin = { straight: [1.5, 1.5, 0], swept: [1.3, 1.9, 0.5], delta: [2.1, 2.2, 0.25], biplane: [1.3, 1.3, 0] }[wings] || [1.5, 1.5, 0];
    for (let i = 0; i < 4; i++) {                                             // fins
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const f = add(new THREE.BoxGeometry(0.14, fin[0], fin[1]), i % 2 ? white : body, Math.cos(a) * (0.2 + fin[0] / 2), Math.sin(a) * (0.2 + fin[0] / 2), -1.8);
      f.rotation.z = a - Math.PI / 2;
      f.rotation.x = fin[2];  // swept fins lean back
    }
    if (wings === 'biplane') {                                                // canards near the nose
      for (const x of [-1, 1]) add(new THREE.BoxGeometry(1.0, 0.1, 0.6), white, x * 1.1, 0, 1.6);
    }
    add(along(new THREE.CylinderGeometry(0.5, 0.65, 0.5, 12)), dark, 0, 0, -2.5);     // nozzle
    const flame = add(along(new THREE.ConeGeometry(0.5, 2.4, 10)).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: 0xffa030, transparent: true, opacity: 0.85, depthWrite: false }), 0, 0, -3.9);
    parts.flame = flame;
  }

  // Fighter jet: a pointed, smooth fuselage, bubble canopy, swept wings, twin canted
  // tails and two engines with afterburners. About the same size as the old plane.
  // wings: 'straight' | 'swept' | 'delta' | 'biplane' (see WINGS in game/air.js)
  buildPlaneBody(add, parts, { body, white, dark, glass }, wings = 'swept') {
    body.flatShading = false;
    body.metalness = 0.35;
    body.roughness = 0.35;
    const along = (geo) => geo.rotateX(Math.PI / 2);                          // cylinder axis along z
    // A flat plate from an outline of [x, z] points (seen from above), `t` thick.
    const plate = (pts, t) => {
      const s = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z)));
      const geo = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false });
      return geo.rotateX(Math.PI / 2).translate(0, t / 2, 0);                  // shape y -> z
    };
    // The same plate on both sides (mirroring the outline keeps the faces lit correctly)
    const pair = (pts, t, mat, y) => {
      add(plate(pts, t), mat, 0, y, 0);
      add(plate(pts.map(([x, z]) => [-x, z]), t), mat, 0, y, 0);
    };
    const gunmetal = new THREE.MeshStandardMaterial({ color: 0x3a3e44, roughness: 0.4, metalness: 0.7 });

    // Fuselage: wide at the engines, tapering forward into a long needle nose.
    const fus = add(along(new THREE.CylinderGeometry(0.42, 0.56, 4.4, 16)), body, 0, 0, -0.4);
    fus.scale.set(1.15, 0.78, 1);
    const nose = add(along(new THREE.CylinderGeometry(0.06, 0.42, 2.1, 16)), body, 0, 0, 2.85);
    nose.scale.set(1.15, 0.78, 1);
    add(along(new THREE.ConeGeometry(0.06, 0.35, 8)), dark, 0, 0, 4.05);      // pitot tip
    // Bubble canopy with a dark frame behind it
    const canopy = add(new THREE.SphereGeometry(0.34, 16, 10), glass, 0, 0.33, 1.75);
    canopy.scale.set(1, 0.85, 2.6);
    const spine = add(new THREE.SphereGeometry(0.3, 12, 8), body, 0, 0.28, 0.3);
    spine.scale.set(1.1, 0.7, 3.2);
    // Air intakes on each side, under the wing roots
    for (const s of [-1, 1]) {
      const intake = add(new THREE.BoxGeometry(0.34, 0.5, 1.6), body, s * 0.58, -0.06, 0.35);
      intake.rotation.y = s * 0.06;
      add(new THREE.BoxGeometry(0.3, 0.42, 0.05), dark, s * 0.6, -0.06, 1.16);
    }

    // Main wings (outline of the right wing, [x, z]), a white band near each tip,
    // and where the wingtip missiles sit.
    const WING = {
      swept: { wing: [[0.45, 1.3], [3.05, -1.25], [3.05, -1.9], [0.45, -2.1]],
        band: [[2.25, -0.5], [2.6, -0.85], [2.6, -1.85], [2.25, -1.9]], tipZ: -1.2 },
      straight: { wing: [[0.45, 0.9], [3.05, 0.35], [3.05, -0.75], [0.45, -1.15]],
        band: [[2.25, 0.52], [2.6, 0.45], [2.6, -0.7], [2.25, -0.82]], tipZ: -0.15 },
      delta: { wing: [[0.45, 1.9], [3.05, -1.85], [3.05, -2.15], [0.45, -2.25]],
        band: [[2.25, -0.68], [2.6, -1.2], [2.6, -2.12], [2.25, -2.15]], tipZ: -1.55 },
      biplane: { wing: [[0.45, 1.0], [3.05, -0.4], [3.05, -1.3], [0.45, -1.7]],
        band: [[2.25, -0.0], [2.6, -0.2], [2.6, -1.25], [2.25, -1.38]], tipZ: -0.65 },
    }[wings] || null;
    const w = WING || { wing: [[0.45, 1.3], [3.05, -1.25], [3.05, -1.9], [0.45, -2.1]], band: [[2.25, -0.5], [2.6, -0.85], [2.6, -1.85], [2.25, -1.9]], tipZ: -1.2 };
    pair(w.wing, 0.12, body, -0.08);
    pair(w.band, 0.13, white, -0.08);
    if (wings === 'biplane') {
      // A shorter upper wing above the canopy, held up by struts
      pair([[0.0, 1.1], [2.5, 0.0], [2.5, -0.75], [0.0, -1.05]], 0.1, body, 0.95);
      pair([[1.85, 0.25], [2.5, 0.0], [2.5, -0.75], [1.85, -0.9]], 0.11, white, 0.95);
      for (const s of [-1, 1]) for (const z of [0.2, -0.6]) add(new THREE.BoxGeometry(0.07, 1.0, 0.07), dark, s * 2.05, 0.45, z);
    }
    // Wingtip missiles
    for (const s of [-1, 1]) {
      add(along(new THREE.CylinderGeometry(0.07, 0.07, 1.5, 8)), white, s * 3.12, -0.08, w.tipZ);
      add(along(new THREE.ConeGeometry(0.07, 0.25, 8)), gunmetal, s * 3.12, -0.08, w.tipZ + 0.87);
    }
    // Tailplanes
    pair([[0.5, -2.0], [1.75, -2.95], [1.75, -3.25], [0.5, -3.0]], 0.09, body, -0.1);
    // Twin tails, leaning outward
    const finGeo = plate([[0, -1.2], [1.35, -2.4], [1.35, -2.85], [0, -2.95]], 0.08)
      .rotateZ(Math.PI / 2);                                                  // stand it up (x -> y)
    for (const s of [-1, 1]) {
      const fin = add(finGeo, white, s * 0.42, 0.25, 0);
      fin.rotation.z = -s * 0.32;
    }

    // Two engine nozzles with afterburner flames
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xffb040, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending });
    const coreMat = new THREE.MeshBasicMaterial({ color: 0x9fd0ff, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
    parts.jetFlames = [];
    for (const s of [-1, 1]) {
      add(along(new THREE.CylinderGeometry(0.24, 0.2, 0.55, 14, 1, true)), gunmetal, s * 0.27, -0.02, -2.75);
      add(new THREE.CircleGeometry(0.2, 14).rotateY(Math.PI), dark, s * 0.27, -0.02, -2.95);
      const flame = new THREE.Group();
      flame.position.set(s * 0.27, -0.02, -3.0);
      parts.root.add(flame);
      // Cones pointing backward from the nozzle (their base sits at the nozzle)
      add(along(new THREE.ConeGeometry(0.19, 1.4, 12)).rotateX(Math.PI).translate(0, 0, -0.7), flameMat, 0, 0, 0, flame);
      add(along(new THREE.ConeGeometry(0.1, 0.7, 10)).rotateX(Math.PI).translate(0, 0, -0.35), coreMat, 0, 0, 0, flame);
      parts.jetFlames.push(flame);
    }
  }

  // Armor plates on the sides (more armor, more plates).
  addArmor(add, craftId, mat, armor) {
    const rows = armor - 3;
    for (let r = 0; r < rows; r++) {
      for (const s of [-1, 1]) {
        if (craftId === 'quad') add(new THREE.BoxGeometry(0.12, 0.45, 1.5), mat, s * (0.92 + r * 0.12), 0, 0);
        else if (craftId === 'rocket') add(new THREE.BoxGeometry(0.14, 0.9, 1.6), mat, s * (0.82 + r * 0.14), 0, -0.4 + r * 1.2);
        else add(new THREE.BoxGeometry(0.14, 0.8, 1.4), mat, s * (0.62 + r * 0.14), 0, 0.9 - r * 1.6);
      }
    }
  }

  tagTexture(text, color) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(0,0,0,0.55)';
    g.fillRect(0, 8, 256, 48);
    g.fillStyle = '#' + new THREE.Color(color).getHexString();
    g.fillRect(0, 8, 10, 48);
    g.font = 'bold 34px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#fff';
    g.fillText(text.slice(0, 12), 133, 33);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  // ---------------------------------------------------------------- effects
  buildFx() {
    // Tracers
    this.maxBullets = 500;
    this.bulletMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.18, 0.18, 3.2), new THREE.MeshBasicMaterial({ color: 0xffe066 }), this.maxBullets);
    this.bulletMesh.frustumCulled = false;
    this.scene.add(this.bulletMesh);
    // Missiles
    this.missileMeshes = [];
    const mGeo = new THREE.BoxGeometry(0.35, 0.35, 2.2);
    const mMat = new THREE.MeshStandardMaterial({ color: 0xeeeeee, emissive: 0x442200 });
    for (let i = 0; i < 24; i++) {
      const m = new THREE.Mesh(mGeo, mMat);
      m.visible = false;
      this.scene.add(m);
      this.missileMeshes.push(m);
    }
    // Puffs: smoke, fire and sparks share one pool of fading cubes
    this.puffs = [];
    const pGeo = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < 400; i++) {
      const m = new THREE.Mesh(pGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false }));
      m.visible = false;
      this.scene.add(m);
      this.puffs.push({ mesh: m, vel: v(0, 0, 0), life: 0, max: 1, size: 1, grow: 1, grav: 0 });
    }
    this.puffI = 0;
  }

  puff(at, color, { size = 1, life = 1, grow = 2, vel = null, spread = 0, grav = 0, opacity = 0.8 } = {}) {
    const p = this.puffs[this.puffI++ % this.puffs.length];
    p.mesh.position.set(at.x, at.y, at.z);
    p.vel.set(vel ? vel.x : 0, vel ? vel.y : 0, vel ? vel.z : 0).add(v(rand(-spread, spread), rand(-spread, spread), rand(-spread, spread)));
    p.mesh.material.color.setHex(color);
    p.mesh.material.opacity = opacity;
    p.opacity = opacity;
    p.life = p.max = life * rand(0.8, 1.2);
    p.size = size;
    p.grow = grow;
    p.grav = grav;
    p.mesh.rotation.set(rand(0, 3), rand(0, 3), rand(0, 3));
    p.mesh.visible = true;
  }

  // A runway with stripes and edge lights, a hangar and a tower in the team color.
  buildAirfield(is) {
    const s = this.scene, rw = is.runway;
    const grp = new THREE.Group();
    grp.position.set(is.x, LAND_Y + 0.08, is.z);
    grp.rotation.y = rw.yaw;              // the runway runs along the group's z axis
    const mat = (c, e = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9, emissive: e });
    const add = (w, h, d, m, x, y, z) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); grp.add(b); return b; };
    add(rw.w, 0.1, rw.len, mat(0x3a3a40), 0, 0, 0);
    const white = mat(0xf0f0f0);
    for (let z = -rw.len / 2 + 8; z < rw.len / 2 - 6; z += 8) add(0.5, 0.12, 4, white, 0, 0, z);
    for (const end of [-1, 1]) for (let x = -4; x <= 4; x += 1.6) add(0.8, 0.12, 5, white, x, 0, end * (rw.len / 2 - 4));
    const light = mat(0xffd060, 0xffb020);
    for (let z = -rw.len / 2; z <= rw.len / 2; z += 8) for (const x of [-rw.w / 2 - 0.6, rw.w / 2 + 0.6]) add(0.35, 0.35, 0.35, light, x, 0.2, z);
    const team = mat(TEAM_COLORS[is.team]);
    // Hangar and control tower beside the runway
    add(14, 6, 10, mat(0x9a9aa0), rw.w / 2 + 12, 3, -12);
    add(14.4, 1, 10.4, team, rw.w / 2 + 12, 6.4, -12);
    add(3, 12, 3, mat(0xd8d8d0), rw.w / 2 + 10, 6, 14);
    add(4.4, 2.6, 4.4, mat(0x9fd8ff, 0x203040), rw.w / 2 + 10, 13.2, 14);
    add(4.8, 0.6, 4.8, team, rw.w / 2 + 10, 14.8, 14);
    s.add(grp);
  }

  // Wheels that come down near the ground (a separate parts field, so the
  // aircraft models themselves stay untouched).
  addGear(m, p) {
    if (p.craft.hover) return;
    const gear = new THREE.Group();
    const tyre = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.8 });
    const strut = new THREE.MeshStandardMaterial({ color: 0xb8bcc4, metalness: 0.5, roughness: 0.4 });
    for (const [x, z] of [[0, 1.6], [-0.9, -0.9], [0.9, -0.9]]) {
      const st = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.5, 0.08), strut);
      st.position.set(x, -0.45, z);
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.16, 12).rotateZ(Math.PI / 2), tyre);
      w.position.set(x, -0.78, z);
      gear.add(st, w);
    }
    gear.visible = false;
    m.root.add(gear);
    m.gear = gear;
    if (p.craft.vland) m.legs = this.addLegs(m, strut);
  }

  // Rocket landing legs: four struts splayed out from the tail, folded away
  // (hidden) in flight and out whenever the rocket stands on its tail.
  addLegs(m, strut) {
    const legs = new THREE.Group();
    const pad = new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.7 });
    const len = Math.hypot(1.1, 2.2);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const arm = new THREE.Group();
      arm.rotation.z = a;
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, len), strut);
      leg.position.set(1.25, 0, -2.5);
      leg.rotation.y = -Math.atan2(1.1, 2.2);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.1), pad);
      foot.position.set(1.8, 0, -3.6);
      arm.add(leg, foot);
      legs.add(arm);
    }
    legs.visible = false;
    m.root.add(legs);
    return legs;
  }

  explosion(at, big = true) {
    const n = big ? 26 : 10;
    for (let i = 0; i < n; i++) this.puff(at, [0xffd040, 0xff7a20, 0xff3a10][i % 3], { size: big ? 2.4 : 1.2, life: 0.7, grow: 3, spread: big ? 14 : 6, opacity: 1 });
    for (let i = 0; i < (big ? 14 : 4); i++) this.puff(at, 0x333333, { size: 2.6, life: 1.8, grow: 2.5, spread: 5, grav: -2, opacity: 0.7 });
    if (big) for (let i = 0; i < 12; i++) this.puff(at, 0x555a60, { size: 0.5, life: 1.6, grow: 0, spread: 20, grav: 18, opacity: 1 });
  }

  effect(e) {
    if (e.type === 'hit') {
      for (let i = 0; i < 5; i++) this.puff(e.at, 0xfff0a0, { size: 0.5, life: 0.25, grow: 1, spread: 8, opacity: 1 });
      for (const view of this.views) if (view.plane === e.plane) view.shake = Math.max(view.shake, e.how === 'missile' ? 1.2 : 0.35);
    } else if (e.type === 'explode' && e.splash) {
      // Into the sea: a big splash instead of a fireball
      for (let i = 0; i < 30; i++) this.puff(e.at, i % 3 ? 0xffffff : 0x9fd0f0, { size: 1.6, life: 1.2, grow: 2, spread: 10, grav: 14, vel: { x: 0, y: rand(10, 22), z: 0 }, opacity: 0.9 });
      for (const view of this.views) if (view.plane === e.plane) view.shake = 1;
    } else if (e.type === 'explode') {
      this.explosion(e.at, true);
      for (const view of this.views) {
        const d = Math.hypot(view.pos.x - e.at.x, view.pos.y - e.at.y, view.pos.z - e.at.z);
        view.shake = Math.max(view.shake, view.plane === e.plane ? 1.5 : Math.max(0, 1 - d / 120));
      }
    } else if (e.type === 'boom') {
      this.explosion(e.at, e.big);
    } else if ((e.type === 'landed' || e.type === 'takeoff') && e.water) {
      // Touching down on (or lifting off) the sea: a spray of white water
      const p = e.plane;
      for (let i = 0; i < 16; i++) this.puff({ x: p.pos.x, y: 0.3, z: p.pos.z }, i % 3 ? 0xffffff : 0x9fd0f0, { size: 1.1, life: 0.9, grow: 1.5, spread: 4, grav: 12, vel: { x: 0, y: rand(4, 9), z: 0 }, opacity: 0.85 });
    } else if (e.type === 'landed' || (e.type === 'takeoff' && e.plane.landed === false && e.plane.pos.y < LAND_Y + 3)) {
      // Dust kicked up by the wheels
      const p = e.plane;
      for (let i = 0; i < 10; i++) this.puff({ x: p.pos.x, y: LAND_Y + 0.4, z: p.pos.z }, 0xd8c8a0, { size: 0.9, life: 0.9, grow: 2, spread: 3, opacity: 0.6 });
    }
  }

  // ---------------------------------------------------------------- frame
  layout() {
    const w = window.innerWidth, h = window.innerHeight;
    const n = this.views.length;
    this.views.forEach((view, i) => {
      view.rect = { x: (i * w) / n, y: 0, w: w / n, h };
      const aspect = view.rect.w / h;
      if (view.camera.aspect !== aspect) { view.camera.aspect = aspect; view.camera.updateProjectionMatrix(); }
    });
  }

  // Where a world point lands on a view's part of the screen (CSS pixels).
  project(view, p) {
    const q = v(p.x, p.y, p.z).project(view.camera);
    const behind = q.z > 1;
    return {
      x: view.rect.x + (q.x * 0.5 + 0.5) * view.rect.w,
      y: view.rect.y + (-q.y * 0.5 + 0.5) * view.rect.h,
      behind, nx: q.x, ny: q.y,
    };
  }

  render(dt) {
    this.time += dt;
    const g = this.g;
    this.seaTex.offset.x += dt * 0.004;

    // Planes
    g.planes.forEach((p, i) => {
      const m = this.planes[i];
      const visible = p.alive || !p.exploded;
      m.root.visible = visible;
      m.tag.visible = visible && p.alive;
      if (!visible) return;
      m.root.position.set(p.pos.x, p.pos.y, p.pos.z);
      // Nose is +z, so pitching up is a negative x rotation; +z rotation lifts the
      // left wing (+x), which is a bank to the right.
      // A landing rocket swings its nose up to stand on its tail.
      const up = p.alive ? p.upright || 0 : 0;
      const pitch = p.pitch + (Math.PI / 2 - p.pitch) * up;
      m.root.rotation.set(-pitch, p.yaw, p.roll * (1 - up));
      if (m.jetFlames) {
        // Afterburners: short glow when cruising, long and flickering while boosting
        // (they shrink away when the engines are off)
        const len = (p.boosting ? 1.5 : 0.45) * (0.9 + Math.random() * 0.2) * p.spool;
        for (const fl of m.jetFlames) { fl.scale.set(1, 1, Math.max(0.01, len)); fl.visible = p.alive && p.spool > 0.05; }
      }
      if (m.rotors) m.rotors.forEach((r, k) => { r.rotation.y += dt * (k % 3 ? -45 : 45) * p.spool; });
      // Wheels down when close to the ground or landed
      if (m.gear) m.gear.visible = p.alive && up < 0.5 && (p.landed || (p.agl < 25 && p.speed < 70));
      if (m.legs) m.legs.visible = p.alive && up > 0.6;
      if (m.flame) {
        // Flicker, and roar longer while boosting
        // (a short landing-burn flame while it lowers itself onto its legs)
        const burn = p.burning ? 0.6 : 0;
        const len = Math.max(0.01, (p.boosting ? 1.7 : 1) * (0.85 + Math.random() * 0.3) * Math.max(p.spool, burn));
        m.flame.scale.set(1, 1, len);
        m.flame.position.z = -2.7 - 1.2 * len;
        m.flame.visible = p.alive && (p.spool > 0.05 || p.burning);
      }
      // Blink while protected after respawning
      m.body.emissive.setHex(p.safeT > 0 && Math.sin(this.time * 20) > 0 ? 0x444444 : 0x000000);
      m.tag.position.set(p.pos.x, p.pos.y + 3.2 + up * 2.6, p.pos.z);
      // Smoke when badly damaged or going down; contrails while boosting
      const f = forwardOf(p.yaw, pitch);
      const tail = { x: p.pos.x - f.x * 2.5, y: p.pos.y - f.y * 2.5, z: p.pos.z - f.z * 2.5 };
      if (dt > 0) {
        if (!p.alive) { if (Math.random() < 0.8) this.puff(tail, Math.random() < 0.4 ? 0xff7a20 : 0x2a2a2a, { size: 1.6, life: 1.4, grow: 2, spread: 1, opacity: 0.8 }); }
        else if (p.hp < 40 && Math.random() < dt * 25) this.puff(tail, 0x3a3a3a, { size: 1, life: 1.2, grow: 2, spread: 0.5, opacity: 0.6 });
        if (p.alive && p.boosting && Math.random() < dt * 40) {
          for (const s of [-1, 1]) this.puff({ x: tail.x - Math.cos(p.yaw) * 3 * s, y: tail.y, z: tail.z + Math.sin(p.yaw) * 3 * s }, 0xffffff, { size: 0.35, life: 0.6, grow: 0.5, opacity: 0.5 });
        }
        // Moving on the water: a white wake spreading out behind
        if (p.alive && p.landed && p.onWater && p.speed > 2 && Math.random() < dt * (10 + p.speed)) {
          for (const s of [-1, 1]) this.puff({ x: tail.x - Math.cos(p.yaw) * 0.8 * s, y: 0.15, z: tail.z + Math.sin(p.yaw) * 0.8 * s }, 0xffffff, { size: 0.6, life: 1.4, grow: 2.5, spread: 0.3, opacity: 0.55 });
        }
      }
    });

    // Bullets
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), one = v(1, 1, 1), Z = v(0, 0, 1);
    let n = 0;
    for (const b of g.bullets) {
      if (n >= this.maxBullets) break;
      const d = v(b.vel.x, b.vel.y, b.vel.z).normalize();
      q.setFromUnitVectors(Z, d);
      mtx.compose(v(b.pos.x, b.pos.y, b.pos.z), q, one);
      this.bulletMesh.setMatrixAt(n++, mtx);
    }
    this.bulletMesh.count = n;
    this.bulletMesh.instanceMatrix.needsUpdate = true;

    // Missiles and their smoke
    this.missileMeshes.forEach((mesh, i) => {
      const m = g.missiles[i];
      mesh.visible = !!m;
      if (!m) return;
      mesh.position.set(m.pos.x, m.pos.y, m.pos.z);
      mesh.quaternion.setFromUnitVectors(Z, v(m.dir.x, m.dir.y, m.dir.z));
      if (dt > 0) this.puff({ x: m.pos.x - m.dir.x * 1.4, y: m.pos.y - m.dir.y * 1.4, z: m.pos.z - m.dir.z * 1.4 }, 0xdddddd, { size: 0.8, life: 1.2, grow: 2.5, opacity: 0.6 });
    });

    for (const p of this.puffs) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.vel.y -= p.grav * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      const k = 1 - p.life / p.max;
      p.mesh.scale.setScalar(p.size * (1 + k * p.grow));
      p.mesh.material.opacity = p.opacity * (1 - k);
      if (p.life <= 0) p.mesh.visible = false;
    }

    // In the demo, the camera hops between planes every few seconds.
    if (g.demo) {
      this.demoT += dt;
      if (this.demoT > 7 || !this.views[0].plane.alive) {
        const alive = g.planes.filter((p) => p.alive);
        if (alive.length && (this.demoT > 7 || this.views[0].plane.deadT > 2)) { this.views[0].plane = alive[Math.floor(Math.random() * alive.length)]; this.demoT = 0; }
      }
    }

    this.layout();
    const gl = this.gl;
    const split = this.views.length > 1;
    if (split) gl.setScissorTest(true);
    for (const view of this.views) {
      this.updateCamera(view, dt);
      const r = view.rect, H = window.innerHeight;
      gl.setViewport(r.x, H - r.y - r.h, r.w, r.h);
      if (split) gl.setScissor(r.x, H - r.y - r.h, r.w, r.h);
      // Hide your own name tag in your own view
      const own = this.planes[g.planes.indexOf(view.plane)];
      if (own) own.tag.visible = false;
      gl.render(this.scene, view.camera);
      if (own) own.tag.visible = view.plane.alive;
    }
    if (split) gl.setScissorTest(false);
    gl.setViewport(0, 0, window.innerWidth, window.innerHeight);
  }

  // Chase camera: behind and a little above the plane, looking past its nose.
  updateCamera(view, dt) {
    const p = view.plane;
    const f = forwardOf(p.yaw, p.pitch * 0.6);
    let pos, look;
    if (!p.alive && p.exploded) {
      // Watch the wreck from where you were, then swing to your respawn.
      pos = view.pos.clone();
      look = view.look.clone();
    } else {
      pos = v(p.pos.x - f.x * 15, p.pos.y - f.y * 15 + 4.5, p.pos.z - f.z * 15);
      look = v(p.pos.x + f.x * 25, p.pos.y + f.y * 25 + 1.5, p.pos.z + f.z * 25);
    }
    const k = dt > 0 ? 1 - Math.exp(-6 * dt) : 0;
    if (view.pos.distanceTo(pos) > 80) view.pos.copy(pos); // respawned far away: cut
    else view.pos.lerp(pos, k);
    view.look.lerp(look, dt > 0 ? 1 - Math.exp(-8 * dt) : 0);
    const cam = view.camera;
    cam.position.copy(view.pos);
    if (view.shake > 0.01) {
      cam.position.add(v(rand(-1, 1) * view.shake, rand(-1, 1) * view.shake, rand(-1, 1) * view.shake));
      view.shake *= Math.exp(-6 * dt);
    }
    cam.up.set(Math.sin(p.alive ? p.roll * 0.25 : 0) * -Math.cos(p.yaw), 1, Math.sin(p.alive ? p.roll * 0.25 : 0) * Math.sin(p.yaw)).normalize();
    cam.lookAt(view.look);
    // A wider view while boosting feels faster.
    const fov = p.boosting ? 72 : 62;
    if (Math.abs(cam.fov - fov) > 0.1) { cam.fov += (fov - cam.fov) * (1 - Math.exp(-4 * dt)); cam.updateProjectionMatrix(); }
  }
}
