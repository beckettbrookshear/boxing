// Draws the war zones (game/warzones.js) inside the Mega Mix world scene
// (render/world.js): sandbag lines, shell craters and scorched ground, a flag
// that turns blue when the zone is secured, smoke columns you can see from far
// off (so the whole country looks at war), tracer fire, shell blasts, and the
// blue soldiers. Red soldiers are world mobs, drawn by the world scene.
//
// Hooks in render/world.js: `this.warArt = world.war ? new WarZoneArt(this) : null`
// after the world is built, and `this.warArt.render(dt)` in render().
import * as THREE from '../../vendor/three.module.js';
import { ZONE_R } from '../game/warzones.js';
import { LAND_Y } from '../game/world.js';
import { peopleReady, realFigure, poseReal } from './people.js';

const v = (x, y, z) => new THREE.Vector3(x, y, z);
const rand = (a, b) => a + Math.random() * (b - a);
const M = (c, extra = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9, ...extra });

export class WarZoneArt {
  constructor(ws) {
    this.ws = ws;                   // the WorldScene
    this.scene = ws.scene;
    this.war = ws.w.war;
    this.figures = new Map();
    this.flags = [];
    this.smoke = [];
    this.buildZones();
    // Tracer lines: one buffer, rewritten every frame
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(200 * 6), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(200 * 6), 3));
    this.tracerLines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9 }));
    this.tracerLines.frustumCulled = false;
    this.scene.add(this.tracerLines);
    ws.w.on((e) => this.effect(e));
  }

  buildZones() {
    const sand = M(0xc8b080), dirt = M(0x5a4a3a), scorch = new THREE.MeshBasicMaterial({ color: 0x2a2420, transparent: true, opacity: 0.55, depthWrite: false });
    const smokeMat = new THREE.MeshLambertMaterial({ color: 0x5a5a5a, transparent: true, opacity: 0.45, depthWrite: false });
    for (const zn of this.war.zones) {
      const g = new THREE.Group();
      g.position.set(zn.x, LAND_Y, zn.z);
      this.scene.add(g);
      // Churned-up ground and craters
      const mud = new THREE.Mesh(new THREE.CircleGeometry(ZONE_R * 0.9, 40).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x7a6448, roughness: 1, transparent: true, opacity: 0.75, depthWrite: false }));
      mud.position.y = 0.04;
      mud.receiveShadow = true;
      g.add(mud);
      for (const c of zn.craters) {
        const cr = new THREE.Mesh(new THREE.CircleGeometry(c.r, 14).rotateX(-Math.PI / 2), scorch);
        cr.position.set(c.dx, 0.06, c.dz);
        g.add(cr);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(c.r, 0.25, 4, 14).rotateX(Math.PI / 2), dirt);
        rim.position.set(c.dx, 0.1, c.dz);
        g.add(rim);
      }
      // Sandbag walls along both sides of the front line
      for (const cv of zn.cover) {
        const p = this.war.linePoint(zn, cv.side, cv.along, 9);
        const wall = new THREE.Group();
        wall.position.set(p.x - zn.x, 0, p.z - zn.z);
        wall.rotation.y = Math.atan2(zn.dir.x, zn.dir.z);
        for (let i = 0; i < 5; i++) for (let k = 0; k < 2; k++) {
          const b = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.38, 0.6), sand);
          b.position.set((i - 2) * 0.85 + (k ? 0.42 : 0), 0.2 + k * 0.38, 0);
          b.castShadow = b.receiveShadow = true;
          wall.add(b);
        }
        g.add(wall);
      }
      // Flag: red until the zone is secured
      const pole = new THREE.Mesh(new THREE.BoxGeometry(0.18, 9, 0.18), M(0xcccccc));
      pole.position.y = 4.5;
      const flag = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.7, 0.06), M(0xd03020));
      flag.position.set(1.5, 8, 0);
      pole.castShadow = flag.castShadow = true;
      g.add(pole, flag);
      this.flags.push({ zn, flag });
      // A smoke column (a stack of puffs that drift up and loop) — visible from far away
      const col = [];
      for (let i = 0; i < 9; i++) {
        const p = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 0), smokeMat);
        g.add(p);
        col.push({ p, t: i / 9 });
      }
      this.smoke.push({ zn, col, dx: rand(-10, 10), dz: rand(-10, 10) });
      // The zone's feature (one of the other games)
      if (zn.tower) this.buildTower(zn.tower);
      if (zn.crypt) this.buildCrypt(zn.crypt);
      if (zn.ring) this.buildRing(zn.ring);
      // Name sign
      const icon = { tower: '🎯', crypt: '💀', ring: '🥊', air: '✈️' }[zn.feature] || '⚔️';
      const sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.label(`${icon} ${zn.name}`), transparent: true, depthWrite: false }));
      sign.position.set(0, 14, 0);
      sign.scale.set(14, 3.5, 1);
      g.add(sign);
      zn.sign = sign;
    }
  }

  // A wooden sniper tower: four legs, a ladder, a railed platform and a roof
  buildTower(t) {
    const g = new THREE.Group(), wood = M(0x7a5230), dark = M(0x4a3a2a);
    g.position.set(t.x, LAND_Y, t.z);
    const box = (w, h, d, m, x, y, z) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; g.add(b); return b; };
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(0.35, t.h, 0.35, wood, x * 1.3, t.h / 2, z * 1.3);
    box(3.4, 0.3, 3.4, wood, 0, t.h, 0);
    for (const [x, z, w, d] of [[0, -1.6, 3.4, 0.15], [0, 1.6, 3.4, 0.15], [-1.6, 0, 0.15, 3.4], [1.6, 0, 0.15, 3.4]]) box(w, 1, d, wood, x, t.h + 0.6, z);
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(0.15, 2.4, 0.15, wood, x * 1.5, t.h + 1.3, z * 1.5);
    box(4, 0.25, 4, dark, 0, t.h + 2.5, 0);
    for (let y = 0.5; y < t.h; y += 0.6) box(1, 0.1, 0.1, dark, 0, y, 1.75);           // ladder rungs
    for (const x of [-0.5, 0.5]) box(0.1, t.h, 0.1, dark, x, t.h / 2, 1.75);
    this.scene.add(g);
  }

  // A crypt: a stone doorway into the ground, with a skull over it
  buildCrypt(c) {
    const g = new THREE.Group(), stone = M(0x6a6470), black = new THREE.MeshBasicMaterial({ color: 0x050308 });
    g.position.set(c.x, LAND_Y, c.z);
    const box = (w, h, d, m, x, y, z) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; g.add(b); return b; };
    box(5, 3.4, 3, stone, 0, 1.7, -1.5);
    box(2, 2.4, 0.1, black, 0, 1.2, 0.02);
    box(5.4, 0.5, 3.4, stone, 0, 3.6, -1.5);
    box(0.8, 0.7, 0.7, M(0xe8e4d8), 0, 4.2, -0.4);
    for (const x of [-0.18, 0.18]) box(0.18, 0.18, 0.05, black, x, 4.3, -0.03);
    for (const x of [-2.8, 2.8]) box(0.8, 4.4, 0.8, stone, x, 2.2, 0);
    this.scene.add(g);
  }

  // A boxing ring on the ground: canvas, corner posts and ropes
  buildRing(r) {
    const g = new THREE.Group(), red = M(0xc81e1e), blue = M(0x1e3cc8), white = M(0xf0f0f0);
    g.position.set(r.x, LAND_Y, r.z);
    const box = (w, h, d, m, x, y, z) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; g.add(b); return b; };
    box(10, 0.12, 10, white, 0, 0.06, 0);
    box(10.4, 0.1, 10.4, M(0x2a2a3a), 0, 0.03, 0);
    for (const [x, z, m] of [[-5, -5, red], [5, 5, blue], [-5, 5, white], [5, -5, white]]) box(0.3, 1.8, 0.3, m, x, 0.9, z);
    for (const y of [0.6, 1.1, 1.6]) {
      box(10, 0.06, 0.06, white, 0, y, -5); box(0.06, 0.06, 10, white, -5, y, 0); box(0.06, 0.06, 10, white, 5, y, 0);
      for (const x of [-3.5, 3.5]) box(3, 0.06, 0.06, white, x, y, 5);   // a gap in the front ropes to climb in
    }
    this.scene.add(g);
  }

  label(text) {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(60,0,0,0.6)'; g.beginPath(); g.roundRect(8, 8, 496, 112, 24); g.fill();
    g.fillStyle = '#fff'; g.font = 'bold 52px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 256, 66);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  // Blue soldiers: the red soldier model in blue, with a green helmet
  buildAlly(a) {
    // Realistic people (render/people.js) once loaded, in blue
    if (peopleReady('soldier', a.id)) return this.ws.finishReal(realFigure('soldier', a, { tint: 0x2a5ad8, tintAmount: 0.65, weapon: this.ws.rifleMesh() }), a);
    const fig = this.ws.soldierFigure({ skin: [0xe0ac69, 0xc68642, 0xffdbac, 0x8d5524][a.id % 4], shirt: 0x2a5ab0, pants: 0x2a3a5a, helmet: 0x3a5a3a });
    fig.placeholder = true;
    return this.ws.finishFigure(fig, a);
  }

  effect(e) {
    const dg = this.ws.dg;
    if (e.type === 'warBoom') {
      dg.burst({ x: e.at.x, y: LAND_Y + 0.5, z: e.at.z }, 0xff8020, e.bomb ? 40 : 22, { speed: e.bomb ? 8 : 5, up: 6, size: e.bomb ? 0.35 : 0.25, life: 0.8 });
      dg.burst({ x: e.at.x, y: LAND_Y + 0.5, z: e.at.z }, 0x3a3430, e.bomb ? 30 : 16, { speed: 3, up: 5, size: 0.6, life: 1.4, grav: 2 });
      // Shake the view of anyone close by
      for (const view of this.ws.views) {
        const h = view.hero, d = Math.hypot(h.x - e.at.x, h.z - e.at.z);
        if (d < 40) view.shake = Math.max(view.shake, (e.bomb ? 1 : 0.6) * (1 - d / 40));
      }
    }
    if (e.type === 'planeHit') dg.burst({ x: e.plane.x, y: e.plane.y, z: e.plane.z }, 0xfff0a0, 5, { speed: 4, up: 1, size: 0.3, grav: 0 });
    if (e.type === 'planeDown') dg.burst({ x: e.plane.x, y: e.plane.y, z: e.plane.z }, 0xff8020, 30, { speed: 7, up: 3, size: 0.5, life: 1, grav: 2 });
    if (e.type === 'allyDown') dg.burst({ x: e.ally.x, y: LAND_Y + 0.6, z: e.ally.z }, 0x2a5ab0, 12, { speed: 2.5, up: 3 });
    if (e.type === 'zoneSecured') {
      const zn = e.zone;
      for (let i = 0; i < 4; i++) dg.burst({ x: zn.x + rand(-6, 6), y: LAND_Y + rand(6, 10), z: zn.z + rand(-6, 6) }, [0x3a6ae0, 0xffffff, 0xffd23f][i % 3], 30, { speed: 6, up: 4, size: 0.18, life: 1.5, grav: 3 });
    }
  }

  render(dt) {
    const war = this.war, t = this.ws.time;
    // Blue soldiers: build, pose, remove
    const seen = new Set();
    for (const a of war.allies) {
      seen.add(a.id);
      let fig = this.figures.get(a.id);
      if (fig && fig.placeholder && peopleReady('soldier', a.id)) { this.ws.constructor.dropFigure(this.scene, fig); fig = null; }
      if (!fig) { fig = this.buildAlly(a); this.figures.set(a.id, fig); }
      if (fig.real) {
        poseReal(fig, a, dt, this.ws.w.heroes, a.alive && a.state === 'chase' ? 'aim' : null);
        fig.root.position.y += LAND_Y;
        fig.shadow.position.y = LAND_Y + 0.02;
        continue;
      }
      this.ws.dg.pose(fig, a, dt);
      fig.root.position.y += LAND_Y;
      fig.shadow.position.y = LAND_Y + 0.02;
      if (a.alive && a.state === 'chase') { fig.arms[1].rotation.x = -Math.PI / 2; fig.arms[0].rotation.set(-1.3, 0.5, 0); }
    }
    for (const [id, fig] of this.figures) {
      if (seen.has(id)) continue;
      this.ws.constructor.dropFigure(this.scene, fig);
      this.figures.delete(id);
    }
    // Flags and signs
    for (const { zn, flag } of this.flags) {
      flag.material.color.setHex(zn.secured ? 0x2a5ae0 : 0xd03020);
      flag.rotation.y = Math.sin(t * 2 + zn.x) * 0.15;
    }
    // Smoke: rising, growing, fading puffs; thick while the battle is on, a
    // thin wisp once secured
    for (const s of this.smoke) {
      const k = s.zn.secured ? 0.35 : 1;
      for (const c of s.col) {
        c.t = (c.t + dt * 0.08) % 1;
        const size = (1.5 + c.t * 6) * k;
        c.p.position.set(s.dx + Math.sin(c.t * 6 + s.dx) * 2, 2 + c.t * 40 * k, s.dz + c.t * 8);
        c.p.scale.setScalar(size);
        c.p.visible = k > 0.4 || c.t < 0.5;
      }
    }
    // Red Army planes (the Airplanes game's fighter, in red)
    if (!this.planeParts) this.planeParts = new Map();
    const live = new Set();
    for (const p of war.planes) {
      live.add(p.id);
      let parts = this.planeParts.get(p.id);
      if (!parts) {
        parts = this.ws.sky.buildPlane({ color: 0xc02a2a, team: 1, name: 'RED', craftId: 'plane', craft: { ...this.ws.planeCraft, design: { wings: 'swept', trim: 0x2a2a2a, armor: 0 } } });
        parts.tag.visible = false;
        this.planeParts.set(p.id, parts);
      }
      parts.root.visible = !p.crashed;
      parts.root.position.set(p.x, p.y, p.z);
      parts.root.rotation.set(p.alive ? 0 : 0.5, p.yaw, p.alive ? 0.45 : p.roll);
      if (!p.alive && !p.crashed && Math.random() < 0.5) this.ws.dg.burst({ x: p.x, y: p.y, z: p.z }, Math.random() < 0.4 ? 0xff7a20 : 0x2a2a2a, 1, { speed: 0.5, up: 1, size: 0.6, life: 1.2, grav: -1 });
    }
    for (const [id, parts] of this.planeParts) if (!live.has(id)) { this.scene.remove(parts.root, parts.tag); this.planeParts.delete(id); }
    // Tracers
    const pos = this.tracerLines.geometry.attributes.position, col = this.tracerLines.geometry.attributes.color;
    let n = 0;
    for (const tr of war.tracers) {
      if (n >= 200) break;
      pos.setXYZ(n * 2, tr.x1, tr.y1 ?? LAND_Y + 1.1, tr.z1); pos.setXYZ(n * 2 + 1, tr.x2, tr.y2 ?? LAND_Y + 1.0, tr.z2);
      const c = tr.red ? [1, 0.45, 0.3] : [0.5, 0.8, 1];
      col.setXYZ(n * 2, ...c); col.setXYZ(n * 2 + 1, ...c);
      n++;
    }
    this.tracerLines.geometry.setDrawRange(0, n * 2);
    pos.needsUpdate = col.needsUpdate = true;
  }
}

export { v as vec };
