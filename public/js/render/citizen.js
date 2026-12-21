// Draws peacetime in Mega Mix (game/citizen.js): the businesses (a shop
// building with a colored awning and a floating sign), the new cities' houses,
// the things you collect on a job, the shop counters, and a beam of light
// over where your current task wants you to go.
//
// Hooks in render/world.js: `this.citizenArt = world.citizen ? new CitizenArt(this) : null`,
// `this.citizenArt.render(dt)` each frame, and `itemMesh(group, item)` for
// items of type 'job' in drawItems().
import * as THREE from '../../vendor/three.module.js';
import { LAND_Y } from '../game/world.js';
import { FLOOR_H } from '../game/citizen.js';

function signTexture(text, color) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(0,0,0,0.6)'; g.beginPath(); g.roundRect(8, 8, 496, 112, 24); g.fill();
  g.fillStyle = '#' + new THREE.Color(color).getHexString(); g.fillRect(8, 104, 496, 14);
  g.fillStyle = '#fff'; g.font = 'bold 50px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text.length > 22 ? text.slice(0, 21) + '…' : text, 256, 60);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function emojiTexture(icon) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.font = '96px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(icon, 64, 72);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Windows for city buildings: a grid of panes, some lit (the lit ones also
// glow at night through the emissive map).
function windowTextures() {
  const make = (lit) => {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = lit ? '#000' : '#ffffff'; g.fillRect(0, 0, 64, 64);
    let seed = 7;
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      seed = (seed * 16807) % 2147483647;
      const on = seed % 5 < 2;
      g.fillStyle = lit ? (on ? '#ffd890' : '#000') : (on ? '#f0e0b0' : '#3a4a5c');
      g.fillRect(x * 16 + 3, y * 16 + 4, 10, 9);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.NearestFilter;
    return t;
  };
  return { base: make(false), lit: make(true) };
}

export class CitizenArt {
  constructor(scene) {
    this.s = scene;
    this.w = scene.w;
    this.built = false;
    this.emoji = new Map();
  }

  mat(c, extra) { return this.s.constructor.mat(c, extra); }
  box(g, w, h, d, m, x, y, z) { return this.s.constructor.box(g, w, h, d, m, x, y, z); }

  build() {
    this.built = true;
    const cz = this.w.citizen, scene = this.s.scene;
    for (const b of cz.buildings) {
      const g = new THREE.Group();
      g.position.set(b.x, LAND_Y, b.z);
      g.rotation.y = b.yaw;
      if (b.kind === 'house') {
        this.box(g, b.w, b.h, b.d, this.mat(b.wall), 0, b.h / 2, 0);
        const roof = new THREE.Mesh(this.s.constructor.roofGeometry(b.w, b.d, 2.2), this.mat(b.roof, { flatShading: true }));
        roof.position.y = b.h;
        g.add(roof);
        this.box(g, 1.1, 2, 0.1, this.mat(0x6a4424), 0, 1, b.d / 2 + 0.02);
        for (const x of [-1.5, 1.5]) this.box(g, 0.8, 0.8, 0.1, this.mat(0x9fd8ff, { emissive: 0x202830 }), x, 2, b.d / 2 + 0.02);
      } else {
        // A shop: walls in a light shade, a flat roof with a trim in the business color,
        // a big front window, a door, a striped awning, and a sign floating above.
        const biz = b.biz, col = new THREE.Color(biz.color);
        const wall = this.mat(new THREE.Color(0xf2ece0).lerp(col, 0.18).getHex());
        this.box(g, b.w, b.h, b.d, wall, 0, b.h / 2, 0);
        this.box(g, b.w + 0.3, 0.4, b.d + 0.3, this.mat(biz.color), 0, b.h + 0.2, 0);
        this.box(g, b.w * 0.5, 1.6, 0.1, this.mat(0x9fd8ff, { emissive: 0x304050 }), -b.w * 0.18, 1.7, b.d / 2 + 0.02);
        this.box(g, 1.2, 2.3, 0.1, this.mat(0x6a4424), b.w * 0.3, 1.15, b.d / 2 + 0.02);
        for (let i = 0; i < 6; i++) {
          const stripe = this.box(g, b.w / 6, 0.08, 1.4, this.mat(i % 2 ? 0xf8f8f8 : biz.color), -b.w / 2 + b.w / 12 + (i * b.w) / 6, 2.85, b.d / 2 + 0.7);
          stripe.rotation.x = 0.35;
        }
        const sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTexture(`${biz.icon} ${biz.name}`, biz.color), depthWrite: false }));
        sign.scale.set(8, 2, 1);
        sign.position.y = b.h + 2.2;
        g.add(sign);
      }
      g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      scene.add(g);
    }
    // Shop counters: a little stall with a glowing price tag
    this.counters = [];
    for (const biz of cz.buildings.filter((b) => b.kind === 'business' && b.biz.counter).map((b) => b.biz)) {
      const g = new THREE.Group();
      g.position.set(biz.counter.x, LAND_Y, biz.counter.z);
      g.rotation.y = biz.pos.yaw;
      this.box(g, 1.8, 1.0, 0.8, this.mat(0x8a5a30), 0, 0.5, 0);
      this.box(g, 1.9, 0.08, 0.9, this.mat(biz.color), 0, 1.04, 0);
      const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: emojiTexture('🛒'), depthWrite: false }));
      tag.scale.set(1.1, 1.1, 1);
      tag.position.y = 2;
      g.add(tag);
      scene.add(g);
      this.counters.push(tag);
    }
    this.buildCity();
    // The task beacon: a tall column of light
    this.beacon = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 40, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }));
    this.beacon.visible = false;
    scene.add(this.beacon);
  }

  // The cities: tall buildings (windows, rooftop boxes, antennas), avenues
  // with a center line, street lights, and parked cars.
  buildCity() {
    const C = this.w.citizen.city, scene = this.s.scene;
    if (!C) return;
    const win = windowTextures();
    const geo = new THREE.BoxGeometry(1, 1, 1);
    this.towerParts = [];
    for (const t of C.towers) {
      const parts = (this.towerParts[t.id] = []);
      const add0 = scene.add.bind(scene);
      const sceneAdd = (...objs) => { parts.push(...objs); add0(...objs); };
      const base = win.base.clone(), lit = win.lit.clone();
      for (const tx of [base, lit]) { tx.needsUpdate = true; tx.repeat.set(Math.max(1, Math.round(t.w / 3.2)), Math.max(1, Math.round(t.h / 3.4))); }
      const mat = new THREE.MeshStandardMaterial({ color: t.color, map: base, emissive: 0xffd890, emissiveMap: lit, emissiveIntensity: 0.55, roughness: 0.7 });
      const m = new THREE.Mesh(geo, mat);
      m.scale.set(t.w, t.h, t.d);
      m.position.set(t.x, LAND_Y + t.h / 2, t.z);
      m.castShadow = m.receiveShadow = true;
      sceneAdd(m);
      // Front door (glass, with a little awning), facing the old town center
      const door = new THREE.Mesh(geo, this.mat(0x9fd8ff, { emissive: 0x304858, metalness: 0.3, roughness: 0.2 }));
      const ds = t.side, half = ds.dx ? t.w / 2 : t.d / 2;
      door.scale.set(ds.dx ? 0.12 : 2.2, 2.6, ds.dx ? 2.2 : 0.12);
      door.position.set(t.x + ds.dx * (half + 0.02), LAND_Y + 1.3, t.z + ds.dz * (half + 0.02));
      const awning = new THREE.Mesh(geo, this.mat(0x3a3e46));
      awning.scale.set(ds.dx ? 1.4 : 3.2, 0.15, ds.dx ? 3.2 : 1.4);
      awning.position.set(t.x + ds.dx * (half + 0.7), LAND_Y + 2.9, t.z + ds.dz * (half + 0.7));
      sceneAdd(door, awning);
      // Roof: a ledge, and a box or an antenna on top
      const top = new THREE.Mesh(geo, this.mat(0x5a5e66));
      top.scale.set(t.w + 0.4, 0.5, t.d + 0.4);
      top.position.set(t.x, LAND_Y + t.h + 0.25, t.z);
      sceneAdd(top);
      if (!t.roof && t.h <= 30) {
        // A helipad: land on it (world.js ROOFS). Dark pad, white H, yellow ring.
        const r = Math.min(t.w, t.d) * 0.36;
        const pad = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.06, 24), this.mat(0x3a3c40));
        pad.position.set(t.x, LAND_Y + t.h + 0.53, t.z);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 0.9, 0.12, 6, 32).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd23f }));
        ring.position.set(t.x, LAND_Y + t.h + 0.58, t.z);
        sceneAdd(pad, ring);
        for (const [w2, d2, ox] of [[0.35, r * 1.0, -r * 0.3], [0.35, r * 1.0, r * 0.3], [r * 0.6, 0.35, 0]]) {
          const bar = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xf8f8f8 }));
          bar.scale.set(w2, 0.04, d2);
          bar.position.set(t.x + ox, LAND_Y + t.h + 0.58, t.z);
          sceneAdd(bar);
        }
      } else if (t.roof) {
        const box = new THREE.Mesh(geo, this.mat(0x8a8e96));
        box.scale.set(t.w * 0.4, 2, t.d * 0.4);
        box.position.set(t.x, LAND_Y + t.h + 1.5, t.z);
        sceneAdd(box);
      } else if (t.h > 30) {
        const ant = new THREE.Mesh(geo, this.mat(0xd0d0d0));
        ant.scale.set(0.25, 7, 0.25);
        ant.position.set(t.x, LAND_Y + t.h + 4, t.z);
        sceneAdd(ant);
        const tip = new THREE.Mesh(new THREE.SphereGeometry(0.4, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff3020 }));
        tip.position.set(t.x, LAND_Y + t.h + 7.6, t.z);
        sceneAdd(tip);
      }
    }
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = (x, y, z) => new THREE.Vector3(x, y, z), col = new THREE.Color();
    const inst = (g, mat, n) => { const m = new THREE.InstancedMesh(g, mat, Math.max(1, n)); m.count = n; m.receiveShadow = true; m.frustumCulled = false; scene.add(m); return m; };
    // Avenues: 8 m road tiles with a dashed center line
    const roads = inst(geo, this.mat(0x3a3c40), C.roads.length);
    const lines = inst(geo, new THREE.MeshBasicMaterial({ color: 0xf0e070 }), C.roads.length);
    C.roads.forEach((r, i) => {
      const along = r.along === 'x';
      m4.compose(v(r.x, LAND_Y + 0.06, r.z), q, v(along ? 8.2 : 7, 0.08, along ? 7 : 8.2)); roads.setMatrixAt(i, m4);
      m4.compose(v(r.x, LAND_Y + 0.11, r.z), q, v(along ? 3 : 0.25, 0.02, along ? 0.25 : 3)); lines.setMatrixAt(i, m4);
    });
    // Sidewalks: a raised strip with a curb on both sides of every avenue
    const walks = inst(geo, this.mat(0xb8b4ac), C.roads.length * 2), curbs = inst(geo, this.mat(0x8a8680), C.roads.length * 2);
    C.roads.forEach((r, i) => {
      const along = r.along === 'x';
      for (const [k, side] of [[0, -1], [1, 1]]) {
        const ox = along ? 0 : side * 4.7, oz = along ? side * 4.7 : 0;
        m4.compose(v(r.x + ox, LAND_Y + 0.12, r.z + oz), q, v(along ? 8.2 : 2.4, 0.2, along ? 2.4 : 8.2)); walks.setMatrixAt(i * 2 + k, m4);
        const cx = along ? 0 : side * 3.55, cz = along ? side * 3.55 : 0;
        m4.compose(v(r.x + cx, LAND_Y + 0.14, r.z + cz), q, v(along ? 8.2 : 0.25, 0.26, along ? 0.25 : 8.2)); curbs.setMatrixAt(i * 2 + k, m4);
      }
    });
    // Street lights: a pole, an arm and a glowing lamp
    const poles = inst(geo, this.mat(0x4a4e56), C.lights.length);
    const lamps = inst(new THREE.SphereGeometry(0.35, 8, 6), new THREE.MeshBasicMaterial({ color: 0xfff0c0 }), C.lights.length);
    C.lights.forEach((l, i) => {
      m4.compose(v(l.x, LAND_Y + 2.6, l.z), q, v(0.18, 5.2, 0.18)); poles.setMatrixAt(i, m4);
      m4.compose(v(l.x, LAND_Y + 5.3, l.z), q, v(1, 1, 1)); lamps.setMatrixAt(i, m4);
    });
    // Parked cars: body and cabin, in the car's color
    const bodies = inst(geo, this.mat(0xffffff), C.cars.length), cabins = inst(geo, this.mat(0x9fc8e8), C.cars.length);
    C.cars.forEach((c, i) => {
      q.setFromAxisAngle(v(0, 1, 0), c.yaw);
      m4.compose(v(c.x, LAND_Y + 0.55, c.z), q, v(1.8, 0.7, 4)); bodies.setMatrixAt(i, m4);
      bodies.setColorAt(i, col.setHex(c.color));
      m4.compose(v(c.x, LAND_Y + 1.15, c.z), q, v(1.6, 0.55, 2)); cabins.setMatrixAt(i, m4);
    });
    q.identity();
  }

  // ---------------------------------------------------------------- building interiors
  // Whoever is inside a building: hide that building and draw the room for
  // their floor (rebuilt when they change floors).
  updateInteriors() {
    const inside = new Set();
    this.rooms = this.rooms || new Map();
    for (const h of this.w.heroes) {
      const b = h.inBuilding;
      if (!b) continue;
      inside.add(b.tower.id);
      const key = `${b.tower.id}:${b.floor}`;
      let r = this.rooms.get(h.index);
      if (r && r.key !== key) { this.disposeRoom(r.group); this.rooms.delete(h.index); r = null; }
      if (!r) { r = { key, group: this.buildRoom(b.tower, b.floor) }; this.rooms.set(h.index, r); }
    }
    for (const [i, r] of this.rooms) {
      const h = this.w.heroes[i];
      if (!h || !h.inBuilding) { this.disposeRoom(r.group); this.rooms.delete(i); }
    }
    (this.towerParts || []).forEach((parts, id) => { const show = !inside.has(id); for (const o of parts) o.visible = show; });
  }

  disposeRoom(g) {
    this.s.scene.remove(g);
    g.traverse((o) => { if (o.geometry && o.geometry !== this.unit) o.geometry.dispose(); });
  }

  // One floor of a building, in its local frame (x across, z deep; the door
  // side is t.side). Walls are full height except the one toward the camera
  // (+z), which is low so you can see in. Furniture depends on the floor kind.
  buildRoom(t, floor) {
    const cz = this.w.citizen, kind = cz.floorKind(t, floor), sp = cz.spots(t);
    const g = new THREE.Group();
    const roof = kind === 'roof';
    g.position.set(t.x, LAND_Y + (roof ? t.h + 0.5 : floor * FLOOR_H), t.z);   // the roof is on top of the building
    this.unit = this.unit || new THREE.BoxGeometry(1, 1, 1);
    const B = (w, h, d, color, x, y, z, extra) => { const m = new THREE.Mesh(this.unit, extra && extra.isMaterial ? extra : this.mat(color, extra)); m.scale.set(w, h, d); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; g.add(m); return m; };
    const W = t.w, D = t.d, hw = W / 2, hd = D / 2;
    const floorColor = { lobby: 0xd8d0c0, apartment: 0xb08a5a, office: 0x8a96a4, gym: 0x3a4a5a, cafe: 0xa87a54, arcade: 0x2a2440, roof: 0x7a7c80 }[kind];
    B(W, 0.2, D, floorColor, 0, -0.1, 0);
    if (roof) {
      // Roof: railing, AC units, a water tower and a helipad
      for (const [x, z, w, d] of [[0, -hd, W, 0.1], [0, hd, W, 0.1], [-hw, 0, 0.1, D], [hw, 0, 0.1, D]]) B(w, 1, d, 0xb0b4bc, x, 0.5, z, { metalness: 0.5 });
      B(1.4, 1.1, 1.4, 0x9aa0a8, hw - 1.4, 0.55, -hd + 1.4); B(1.4, 1.1, 1.4, 0x9aa0a8, hw - 3.2, 0.55, -hd + 1.4);
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 1.8, 12), this.mat(0x8a6a4a)); tank.position.set(-hw + 1.4, 1.6, -hd + 1.4); g.add(tank);
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(Math.min(W, D) * 0.28, Math.min(W, D) * 0.28, 0.04, 24), this.mat(0x3a3c40)); pad.position.y = 0.03; g.add(pad);
      B(0.4, 0.05, 2, 0xf0f0f0, -0.6, 0.07, 0); B(0.4, 0.05, 2, 0xf0f0f0, 0.6, 0.07, 0); B(1.2, 0.05, 0.4, 0xf0f0f0, 0, 0.07, 0);  // H
    } else {
      // Walls with a strip of windows; the camera-side wall (+z) is low
      const wallColor = { lobby: 0xf0ece4, apartment: 0xe8dcc8, office: 0xe0e4ea, gym: 0xd0d8e0, cafe: 0xf0e0c8, arcade: 0x3a2a5a }[kind];
      for (const [x, z, w, d, low] of [[0, -hd, W, 0.2, false], [0, hd, W, 0.2, true], [-hw, 0, 0.2, D, false], [hw, 0, 0.2, D, false]]) {
        const hgt = low && !this.w.heroes.every((x) => x.cameraMode === 'first') ? 0.7 : 2.9;   // first person: all four walls
        B(w, hgt, d, wallColor, x, hgt / 2, z);
        if (!low) B(w > 1 ? w * 0.8 : 0.22, 0.9, d > 1 ? d * 0.8 : 0.22, 0x9fd8ff, x, 1.7, z, { emissive: 0x203040, metalness: 0.3, roughness: 0.2 });
      }
      // A ceiling (you can look up in first person); it lets the sunlight in
      B(W, 0.15, D, 0xf4f0e8, 0, 3.0, 0).castShadow = false;
      // Elevator in the back corner: steel doors and a glowing up arrow
      B(1.6, 2.4, 1.6, 0xa8b0bc, sp.elevator.x, 1.2, sp.elevator.z, { metalness: 0.6, roughness: 0.35 });
      B(0.35, 0.35, 0.35, 0xffd23f, sp.elevator.x, 2.65, sp.elevator.z, new THREE.MeshBasicMaterial({ color: 0xffd23f }));
    }
    // A spot in the room by fractions of its size (from the center)
    const at = (fx, fz) => [fx * (hw - 1.2), fz * (hd - 1.2)];
    if (kind === 'lobby') {
      const [dx, dz] = [sp.exit.x, sp.exit.z];
      B(Math.abs(t.side.dx) ? 0.15 : 2.4, 2.5, Math.abs(t.side.dx) ? 2.4 : 0.15, 0x9fd8ff, dx * 1.12, 1.25, dz * 1.12, { emissive: 0x304858, metalness: 0.3, roughness: 0.2 });
      B(3, 1.1, 0.8, 0x6a4424, ...[at(0.1, -0.2)[0]], 0.55, at(0.1, -0.2)[1]);                     // front desk
      B(2.4, 0.6, 0.9, 0x3a5a8a, ...[at(-0.5, 0.3)[0]], 0.3, at(-0.5, 0.3)[1]);                    // couch
      B(2.4, 0.6, 0.9, 0x3a5a8a, ...[at(0.5, 0.3)[0]], 0.3, at(0.5, 0.3)[1]);
      for (const [fx, fz] of [[-0.9, -0.9], [0.9, 0.6]]) { const [x, z] = at(fx, fz); B(0.6, 0.6, 0.6, 0x8a5a3a, x, 0.3, z); B(0.9, 1.1, 0.9, 0x3a8a3a, x, 1.15, z); }
      B(3, 0.03, 2, 0xa83a4a, 0, 0.02, 0);                                                         // rug
    } else if (kind === 'apartment') {
      B(1.6, 0.5, 2.3, 0x6a4424, sp.bed.x, 0.25, sp.bed.z); B(1.5, 0.2, 2.1, 0xf0f0f0, sp.bed.x, 0.6, sp.bed.z); B(1.5, 0.25, 0.6, 0x3a6ae0, sp.bed.x, 0.65, sp.bed.z + 0.7);
      { const [x, z] = at(0.4, 0.35); B(2.2, 0.6, 0.9, 0xa84a3a, x, 0.3, z); B(1.4, 0.8, 0.12, 0x111111, x, 1.1, z - 1.8, new THREE.MeshBasicMaterial({ color: 0x4a7ab8 })); }   // sofa and TV
      { const [x, z] = at(0.8, -0.85); B(2.6, 0.95, 0.7, 0xe8e8e8, x, 0.47, z); B(0.6, 0.05, 0.4, 0x222428, x + 0.6, 0.96, z); }                                         // kitchen
      B(2.6, 0.03, 1.8, 0x5a8a6a, 0, 0.02, 0.4);
    } else if (kind === 'office') {
      for (const fx of [-0.6, 0, 0.6]) for (const fz of [-0.4, 0.4]) {
        const [x, z] = at(fx, fz);
        B(1.4, 0.75, 0.8, 0xd8d0c0, x, 0.37, z); B(0.7, 0.45, 0.06, 0x111111, x, 1.0, z - 0.2, new THREE.MeshBasicMaterial({ color: 0x5ab0e8 })); B(0.5, 0.5, 0.5, 0x2a2c30, x, 0.25, z + 0.7);
      }
      { const [x, z] = at(-0.9, 0.9); B(0.4, 1.2, 0.4, 0x9fd8ff, x, 0.6, z, { transparent: true, opacity: 0.8 }); }   // water cooler
    } else if (kind === 'gym') {
      for (const fx of [-0.6, 0, 0.6]) { const [x, z] = at(fx, -0.5); B(0.8, 0.25, 1.8, 0x222428, x, 0.12, z); B(0.8, 1.2, 0.12, 0x5a5e66, x, 0.85, z - 0.85); }
      { const [x, z] = at(0.6, 0.5); B(2.2, 1.6, 0.4, 0x3a3e46, x, 0.8, z); for (let k = 0; k < 4; k++) B(0.3, 0.3, 0.3, 0xd03020, x - 0.8 + k * 0.55, 0.5 + (k % 2) * 0.6, z + 0.3); }
      { const [x, z] = at(-0.5, 0.5); B(2.2, 0.05, 1.4, 0x3a6ae0, x, 0.03, z); }
    } else if (kind === 'cafe') {
      { const [x, z] = at(0, -0.85); B(W * 0.6, 1.0, 0.8, 0x6a4424, x, 0.5, z); B(0.5, 0.5, 0.4, 0xc0c4cc, x + 1, 1.25, z); }   // counter and coffee machine
      for (const [fx, fz] of [[-0.6, 0.1], [0.6, 0.1], [-0.2, 0.7], [0.4, 0.7]]) {
        const [x, z] = at(fx, fz);
        const top = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.06, 14), this.mat(0xf0f0f0)); top.position.set(x, 0.8, z); g.add(top);
        B(0.12, 0.8, 0.12, 0x3a3e46, x, 0.4, z);
        for (const a of [0, 2.1, 4.2]) B(0.35, 0.45, 0.35, 0xc83a3a, x + Math.cos(a) * 0.9, 0.22, z + Math.sin(a) * 0.9);
      }
    } else if (kind === 'arcade') {
      [-0.7, -0.25, 0.25, 0.7].forEach((fx, k) => {
        const [x, z] = at(fx, -0.7);
        B(0.9, 1.8, 0.8, 0x1a1a2a, x, 0.9, z);
        B(0.7, 0.55, 0.05, 0, x, 1.35, z + 0.42, new THREE.MeshBasicMaterial({ color: [0x40ff80, 0xff40c0, 0x40c0ff, 0xffd040][k] }));
      });
      { const [x, z] = at(0.4, 0.5); B(1.6, 0.9, 1.0, 0x3a8a3a, x, 0.45, z); }   // air hockey
    }
    // A warm ceiling light
    if (!roof) { const lamp = new THREE.PointLight(0xffe0b0, 6, Math.max(W, D) * 1.4, 1.6); lamp.position.set(0, 2.8, 0); g.add(lamp); }
    this.s.scene.add(g);
    return g;
  }

  // A collectible for a job: the item's emoji over a little glowing base.
  itemMesh(m, it) {
    let tex = this.emoji.get(it.icon);
    if (!tex) { tex = emojiTexture(it.icon); this.emoji.set(it.icon, tex); }
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false }));
    s.scale.set(1.1, 1.1, 1);
    s.position.y = 0.4;
    m.add(s);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.06, 14), new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.6 }));
    base.position.y = -0.3;
    m.add(base);
  }

  render(dt) {
    const cz = this.w.citizen;
    if (!cz || !cz.active) return;
    if (!this.built) this.build();
    this.updateInteriors();
    const t = this.s.time;
    for (const c of this.counters) c.position.y = 2 + Math.sin(t * 3) * 0.12;
    // Beacon over the place to go: a delivery's destination, or your boss when you're done
    const task = cz.task;
    let at = null;
    if (task) {
      if (task.type === 'deliver') at = cz.biz(task.to).door;
      else if (cz.ready(task)) at = cz.biz(task.biz).door;
    }
    this.beacon.visible = !!at;
    if (at) {
      this.beacon.position.set(at.x, LAND_Y + 20, at.z);
      this.beacon.material.opacity = 0.18 + 0.08 * Math.sin(t * 4);
    }
  }
}
