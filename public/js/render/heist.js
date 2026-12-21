// Draws the grocery stores and banks (game/heist.js): the buildings (the roof
// lifts off while you're inside, unless you're in first person), shelves of
// food that empty as you take it, the checkout, the shopkeeper's view (a cone
// on the floor while you're in the store) and what they're up to (📞 📄 ? !),
// and in the bank the steel vault, its door swinging open when the alarm
// rings, the money bags, and a flashing alarm light.
//
// Hooks in render/world.js: `this.heistArt = world.heist && !world.demo ? new HeistArt(this) : null`
// and `this.heistArt.render(dt)` each frame.
import * as THREE from '../../vendor/three.module.js';
import { LAND_Y } from '../game/world.js';
import { GOODS } from '../game/ranch.js';
import { cellCenter } from '../game/tunnels.js';

function emojiTexture(icon, ring) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  if (ring) { g.fillStyle = ring; g.beginPath(); g.arc(64, 64, 58, 0, Math.PI * 2); g.fill(); }
  g.font = '92px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#fff';
  g.fillText(icon, 64, 72);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function signTexture(text, color) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = color; g.beginPath(); g.roundRect(6, 6, 500, 116, 22); g.fill();
  g.fillStyle = '#fff'; g.font = 'bold 48px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text.length > 24 ? text.slice(0, 23) + '…' : text, 256, 66);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class HeistArt {
  constructor(scene) {
    this.s = scene;
    this.w = scene.w;
    this.H = scene.w.heist;
    this.tex = new Map();
    this.parts = new Map();   // building id -> its meshes
    this.tunnelV = -1;
    this.build();
  }

  mat(c, extra) { return this.s.constructor.mat(c, extra); }
  box(g, w, h, d, m, x, y, z) { return this.s.constructor.box(g, w, h, d, m, x, y, z); }
  sprite(icon, size, ring) {
    const k = icon + (ring || '');
    if (!this.tex.has(k)) this.tex.set(k, new THREE.SpriteMaterial({ map: emojiTexture(icon, ring), depthWrite: false }));
    const s = new THREE.Sprite(this.tex.get(k));
    s.scale.set(size, size, 1);
    return s;
  }

  build() {
    const scene = this.s.scene;
    for (const b of this.H.all) {
      const store = b.kind === 'store', cop = b.kind === 'police';
      const g = new THREE.Group();
      g.position.set(b.x, LAND_Y, b.z);
      g.rotation.y = -b.rot * Math.PI / 2;   // (matches game/heist.js frame())
      const P = { g, b };
      const wallM = this.mat(store ? 0xf4efe2 : cop ? 0xc8d4e8 : 0xd8d2c4);
      const trim = store ? 0x2a9a4a : cop ? 0x1a3a8a : 0x2a3a6a;
      P.walls = [];   // (cut down low while you're inside in third person, so you can see in)
      P.tall = [];    // (and these hidden then)
      for (const o of b.solids) {
        if (o.tag === 'wall') P.walls.push(this.box(g, o.lw, b.H, o.ld, wallM, o.lx, b.H / 2, o.lz));
      }
      // Front: big windows (store) or stone columns (bank), a trim and the sign
      const side = (b.W - 2.6) / 2;
      if (store) {
        for (const sx of [-1, 1]) P.tall.push(this.box(g, side - 1.2, 1.7, 0.12, this.mat(0x9fd8ff, { emissive: 0x304050, transparent: true, opacity: 0.75 }), sx * (1.3 + side / 2), 1.6, b.D / 2 + 0.12));
        for (let i = 0; i < 8; i++) {
          const st = this.box(g, b.W / 8, 0.08, 1.3, this.mat(i % 2 ? 0xf8f8f8 : trim), -b.W / 2 + b.W / 16 + (i * b.W) / 8, b.H - 0.55, b.D / 2 + 0.75);
          st.rotation.x = 0.35;
          P.tall.push(st);
        }
      } else if (cop) {
        // A blue light over the door
        P.lamp = this.box(g, 0.6, 0.35, 0.35, new THREE.MeshBasicMaterial({ color: 0x3060ff }), 0, 2.9, b.D / 2 + 0.25);
        P.tall.push(P.lamp);
      } else {
        for (const sx of [-1, 1]) for (const k of [0.25, 0.75]) {
          const c = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, b.H, 12), this.mat(0xeeeae0));
          c.position.set(sx * (1.3 + side * k), b.H / 2, b.D / 2 + 0.6);
          g.add(c);
        }
        this.box(g, b.W + 0.4, 0.5, 1.6, this.mat(0xeeeae0), 0, b.H + 0.25, b.D / 2 + 0.5);
      }
      // A colored band round the top of the walls, and a plain ceiling
      const tm = this.mat(trim);
      for (const sz of [-1, 1]) P.tall.push(this.box(g, b.W + 0.3, 0.35, 0.3, tm, 0, b.H + 0.12, sz * b.D / 2));
      for (const sx of [-1, 1]) P.tall.push(this.box(g, 0.3, 0.35, b.D + 0.3, tm, sx * b.W / 2, b.H + 0.12, 0));
      const roof = new THREE.Group();
      this.box(roof, b.W + 0.2, 0.25, b.D + 0.2, this.mat(store ? 0xe8e4d8 : 0xd8d4c8), 0, b.H + 0.2, 0);
      if (!store && !cop) {
        const r = new THREE.Mesh(this.s.constructor.roofGeometry(b.W, b.D, 1.8), this.mat(0x4a5a7a, { flatShading: true }));
        r.position.y = b.H + 0.5;
        roof.add(r);
      }
      g.add(roof);
      P.roof = roof;
      const sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTexture(`${store ? '🛒' : cop ? '🚓' : '🏦'} ${b.name}`, store ? '#2a9a4a' : cop ? '#1a3a8a' : '#2a3a6a'), depthWrite: false }));
      sign.scale.set(9, 2.25, 1);
      sign.position.set(0, b.H + (store ? 2.2 : 3.6), b.D / 2);
      g.add(sign);
      // The floor: tiles, with gaps where a tunnel comes up (rebuilt when tunnels change)
      P.floor = new THREE.InstancedMesh(new THREE.BoxGeometry(0.98, 0.06, 0.98), this.mat(0xffffff), Math.ceil(b.W) * Math.ceil(b.D));
      P.floor.position.y = 0.04;
      P.floor.receiveShadow = true;
      g.add(P.floor);

      if (store) this.buildStore(P); else if (cop) this.buildPolice(P); else this.buildBank(P);
      g.traverse((o) => { if (o.isMesh && o !== P.floor) { o.castShadow = true; o.receiveShadow = true; } });
      scene.add(g);
      this.parts.set(b.id, P);
    }
    // Over the shopkeepers' and guards' heads: what they're doing
    this.icons = new Map();
  }

  buildStore(P) {
    const { g, b } = P;
    const shelfM = this.mat(0xc8c0b0), boxCols = [0xe04a3a, 0x3a8ae0, 0xf0c030, 0x40b060, 0xe07ab0, 0xf09030];
    let k = 0;
    for (const o of b.solids) {
      if (o.tag === 'shelf') {
        this.box(g, o.lw, 1.7, o.ld, shelfM, o.lx, 0.85, o.lz);
        // Rows of boxes and tins on each shelf
        const long = o.ld > o.lw, len = long ? o.ld : o.lw;
        for (const y of [0.55, 1.05, 1.55]) for (let t = -len / 2 + 0.3; t < len / 2 - 0.2; t += 0.45) {
          const c = this.mat(boxCols[k++ % boxCols.length]);
          for (const sd of long ? [-1, 1] : [1]) this.box(g, 0.28, 0.3, 0.28, c, long ? o.lx + sd * (o.lw / 2 + 0.05) : o.lx + t, y, long ? o.lz + t : o.lz + o.ld / 2 + 0.05);
        }
      } else if (o.tag === 'counter') {
        this.box(g, o.lw, 1.05, o.ld, this.mat(0x7a5a3a), o.lx, 0.52, o.lz);
        this.box(g, o.lw + 0.1, 0.06, o.ld + 0.1, this.mat(0x2a9a4a), o.lx, 1.08, o.lz);
        this.box(g, 0.45, 0.35, 0.4, this.mat(0x3a3a40), o.lx, 1.28, o.lz - 0.6);   // the till
        this.box(g, 0.5, 0.08, 1.2, this.mat(0x222222), o.lx, 1.12, o.lz + 0.5);    // the belt
      }
    }
    // The food you can take: an icon over each shelf spot (gone when it's empty)
    P.spots = b.spots.map((sp) => {
      const s = this.sprite(GOODS[sp.good].icon, 0.6);
      s.position.set(sp.lx, 1.45, sp.lz);
      g.add(s);
      return s;
    });
    const pay = this.sprite('🛒', 0.8, 'rgba(42,154,74,0.85)');
    pay.position.set(b.payAt.lx, 2.3, b.payAt.lz);
    g.add(pay);
    P.pay = pay;
    // The shopkeeper's view: a fan on the floor
    const R = 11, half = 0.75, geo = new THREE.CircleGeometry(1, 24, -half, half * 2).rotateX(-Math.PI / 2);
    P.cone = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffe060, transparent: true, opacity: 0.18, depthWrite: false }));
    P.cone.scale.set(R, 1, R);
    P.cone.renderOrder = 2;
    this.s.scene.add(P.cone);
    P.floorCol = 0xe8e8e8;
  }

  buildPolice(P) {
    const { g, b } = P;
    const steel = this.mat(0x4a4e56, { metalness: 0.6, roughness: 0.4 });
    // Bars: rows of thin posts along each barred side, and a rail top and bottom
    const bars = (o, grp, x0 = o.lx, z0 = o.lz) => {
      const long = o.lw > o.ld, len = long ? o.lw : o.ld;
      for (let t = -len / 2 + 0.1; t <= len / 2 - 0.05; t += 0.22) {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.5, 6), steel);
        m.position.set(x0 + (long ? t : 0), 1.25, z0 + (long ? 0 : t));
        grp.add(m);
      }
      for (const y of [0.08, 2.45]) this.box(grp, long ? len : 0.1, 0.08, long ? 0.1 : len, steel, x0, y, z0);
    };
    for (const o of b.solids) {
      if (o.tag === 'bars') bars(o, g);
      else if (o.tag === 'desk') {
        this.box(g, o.lw, 0.8, o.ld, this.mat(0x6a4a30), o.lx, 0.4, o.lz);
        this.box(g, 0.5, 0.35, 0.1, this.mat(0x222228), o.lx + 0.4, 1.0, o.lz - 0.2);   // a computer
      }
    }
    // The cell door: slides open (to the right) when you're let out
    const d = b.door, door = new THREE.Group();
    door.position.set(d.lx, 0, d.lz);
    bars({ lx: 0, lz: 0, lw: d.lw, ld: 0.2 }, door, 0, 0);
    g.add(door);
    P.cellDoor = door;
    // A bench to sleep on in the cell, and a police car out front
    this.box(g, 3.2, 0.45, 0.8, this.mat(0x8a7a6a), b.cell.lx, 0.22, b.cell.z0 + 0.6);
    const car = new THREE.Group();
    car.position.set(b.W / 2 + 2.6, 0, b.D / 2 - 1.5);
    this.box(car, 1.9, 0.7, 4.2, this.mat(0x1a1a22), 0, 0.55, 0);
    this.box(car, 1.92, 0.08, 4.22, this.mat(0xf4f4f4), 0, 0.75, 0);
    this.box(car, 1.7, 0.6, 2.1, this.mat(0xf0f0f0), 0, 1.2, -0.2);
    this.box(car, 1.5, 0.45, 2.2, this.mat(0x9fd8ff, { emissive: 0x203040 }), 0, 1.2, -0.2);
    P.lights = [this.box(car, 0.5, 0.18, 0.3, new THREE.MeshBasicMaterial({ color: 0x601010 }), -0.3, 1.6, -0.2), this.box(car, 0.5, 0.18, 0.3, new THREE.MeshBasicMaterial({ color: 0x101060 }), 0.3, 1.6, -0.2)];
    for (const [x, z] of [[-0.95, 1.3], [0.95, 1.3], [-0.95, -1.4], [0.95, -1.4]]) { const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.25, 12).rotateZ(Math.PI / 2), this.mat(0x111111)); wh.position.set(x, 0.36, z); car.add(wh); }
    g.add(car);
    P.floorCol = 0xc8d0dc;
  }

  buildBank(P) {
    const { g, b } = P;
    const steel = this.mat(0x8a929a, { metalness: 0.6, roughness: 0.35 });
    for (const o of b.solids) {
      if (o.tag === 'vaultwall') P.walls.push(this.box(g, o.lw, b.H, o.ld, steel, o.lx, b.H / 2, o.lz));
      else if (o.tag === 'counter') {
        this.box(g, o.lw, 1.15, o.ld, this.mat(0x6a3a2a), o.lx, 0.58, o.lz);
        this.box(g, o.lw, 0.9, 0.06, this.mat(0xcfe8ff, { transparent: true, opacity: 0.35 }), o.lx, 1.6, o.lz + 0.3);   // glass screen
      }
    }
    // The vault door, hinged on its left side
    const d = b.door, hinge = new THREE.Group();
    hinge.position.set(d.lx - d.lw / 2, 0, d.lz);
    const slab = this.box(hinge, d.lw, 2.6, 0.5, this.mat(0xa8b0b8, { metalness: 0.7, roughness: 0.3 }), d.lw / 2, 1.3, 0);
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.06, 6, 16), this.mat(0xd0b040, { metalness: 0.8, roughness: 0.3 }));
    wheel.position.set(d.lw / 2, 1.3, 0.3);
    hinge.add(wheel);
    P.lintel = this.box(g, d.lw, b.H - 2.6, 0.5, steel, d.lx, 2.6 + (b.H - 2.6) / 2, d.lz);   // over the door
    g.add(hinge);
    P.door = hinge;
    P.wheel = wheel;
    slab.castShadow = true;
    // Gold bars stacked against the back wall, and the money bags
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3 - (i % 2); j++) this.box(g, 0.45, 0.16, 0.22, this.mat(0xe8c040, { metalness: 0.8, roughness: 0.25, emissive: 0x302000 }), -4.2 + i * 0.5, 0.1 + j * 0.17, b.vault.z0 + 0.45);
    P.bags = b.bags.map((bag) => {
      const m = new THREE.Group();
      const sack = new THREE.Mesh(new THREE.SphereGeometry(0.38, 12, 10), this.mat(0x8a7a4a));
      sack.scale.y = 0.9; sack.position.y = 0.36;
      m.add(sack);
      const tie = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.3, 8), this.mat(0x8a7a4a));
      tie.position.y = 0.78;
      m.add(tie);
      const tag = this.sprite('💰', 0.55);
      tag.position.y = 1.3;
      m.add(tag);
      m.position.set(bag.lx, 0, bag.lz);
      g.add(m);
      return m;
    });
    // The alarm light on the roof, and a red glow inside
    P.siren = new THREE.Mesh(new THREE.SphereGeometry(0.4, 12, 8), new THREE.MeshBasicMaterial({ color: 0x551010 }));
    P.siren.position.set(0, b.H + 2.5, 0);
    g.add(P.siren);
    P.redLight = new THREE.PointLight(0xff2020, 0, 22);
    P.redLight.position.set(0, b.H - 0.5, 0);
    g.add(P.redLight);
    P.floorCol = 0xd8d0c0;
  }

  // The floor tiles, skipping a tunnel's hole
  floor(P) {
    const b = P.b, holes = (this.w.tunnels ? this.w.tunnels.holes : []).map((c) => b.toL(cellCenter(c.i), cellCenter(c.j)));
    const M = new THREE.Matrix4(), col = new THREE.Color();
    let n = 0;
    for (let i = 0; i < Math.ceil(b.W); i++) for (let j = 0; j < Math.ceil(b.D); j++) {
      const x = -b.W / 2 + i + 0.5, z = -b.D / 2 + j + 0.5;
      if (holes.some((h) => Math.hypot(h.x - x, h.z - z) < 1.6)) continue;
      M.makeTranslation(x, 0, z);
      P.floor.setMatrixAt(n, M);
      const vault = b.vault && x > b.vault.x0 && x < b.vault.x1 && z < b.vault.z1;
      P.floor.setColorAt(n, col.setHex(vault ? 0x6a7078 : (i + j) % 2 ? P.floorCol : 0xffffff));
      n++;
    }
    P.floor.count = n;
    P.floor.instanceMatrix.needsUpdate = true;
    if (P.floor.instanceColor) P.floor.instanceColor.needsUpdate = true;
  }

  icon(n, icon, ring, size = 1) {
    let s = this.icons.get(n.id);
    const key = icon + ring;
    if (!icon) { if (s) s.visible = false; return; }
    if (!s || s.key !== key) {
      if (s) this.s.scene.remove(s);
      s = this.sprite(icon, 1, ring);
      s.key = key;
      this.s.scene.add(s);
      this.icons.set(n.id, s);
    }
    s.visible = true;
    s.scale.set(size, size, 1);
    s.position.set(n.x, LAND_Y + 2.9 + Math.sin(this.w.time * 4) * 0.12, n.z);
  }

  render() {
    const w = this.w, H = this.H, t = w.time;
    const tv = w.tunnels ? w.tunnels.version : 0;
    if (tv !== this.tunnelV) { this.tunnelV = tv; for (const P of this.parts.values()) this.floor(P); }
    const fp = w.heroes.every((h) => h.cameraMode === 'first');
    for (const P of this.parts.values()) {
      const b = P.b;
      const inside = w.heroes.some((h) => !h.inJet && !h.under && b.inside(h.x, h.z, -0.5));
      const open = !fp && inside;
      P.roof.visible = !open;
      if (P.open !== open) {
        P.open = open;
        const hgt = open ? 0.9 : b.H;
        for (const m of P.walls) { m.scale.y = hgt / b.H; m.position.y = hgt / 2; }
        if (P.lintel) P.lintel.visible = !open;
        for (const m of P.tall) m.visible = !open;
      }
      if (b.kind === 'store') {
        b.spots.forEach((sp, i) => { P.spots[i].visible = sp.stock > 0; });
        P.pay.visible = w.heroes.some((h) => h.cart && h.cart.store === b.id && h.cart.n);
        const m = b.mood, n = b.clerk;
        P.cone.visible = inside && m.mode === 'watch' && !m.chase;
        if (P.cone.visible) {
          P.cone.position.set(n.x, LAND_Y + 0.09, n.z);
          P.cone.rotation.y = -n.face;
          const wary = m.wary > 0 ? 1.4 : 1, sneak = w.heroes.some((h) => h.sneak);
          const r = (sneak ? 5.5 : 11) * wary;
          P.cone.scale.set(r, 1, r);
          P.cone.material.color.setHex(m.sus > 0.08 ? 0xff7030 : 0xffe060);
          P.cone.material.opacity = 0.14 + m.sus * 0.2;
        }
        if (m.chase) this.icon(n, '!', '#e02020', 1.3);
        else if (m.sus > 0.08) this.icon(n, '?', `rgba(240,140,30,${0.5 + m.sus * 0.5})`, 0.8 + m.sus * 0.6);
        else if (inside && m.mode === 'phone') this.icon(n, '📞', null, 0.9);
        else if (inside && m.mode === 'paper') this.icon(n, '📄', null, 0.9);
        else this.icon(n, null);
      } else if (b.kind === 'police') {
        P.cellDoor.position.x += ((b.door.lx + (b.locked ? 0 : 1.3)) - P.cellDoor.position.x) * 0.1;
        const chase = b.cops.some((c) => c.mark === '!'), f = Math.sin(t * 12) > 0;
        P.lights[0].material.color.setHex(chase && f ? 0xff2020 : 0x601010);
        P.lights[1].material.color.setHex(chase && !f ? 0x3050ff : 0x101060);
        P.lamp.material.color.setHex(chase && f ? 0x80a0ff : 0x3060ff);
        for (const c of b.cops) this.icon(c, c.mark === '!' ? '🚨' : null, null, 1.1);
      } else {
        P.door.rotation.y = b.doorOpen * 1.7;
        P.wheel.rotation.z = b.doorOpen * 6;
        b.bags.forEach((bag, i) => { P.bags[i].visible = !bag.taken; });
        const on = b.alarm.on, flash = on && Math.sin(t * 14) > 0;
        P.siren.material.color.setHex(flash ? 0xff2020 : on ? 0x881010 : 0x551010);
        P.redLight.intensity = flash ? 25 : 0;
        for (const gd of b.guards) this.icon(gd, on && gd.mark ? '!' : null, '#e02020', 1.2);
        this.icon(b.teller, on ? '🚨' : null, null, 1);
      }
    }
  }
}
