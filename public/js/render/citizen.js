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
    // The task beacon: a tall column of light
    this.beacon = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 40, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }));
    this.beacon.visible = false;
    scene.add(this.beacon);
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
