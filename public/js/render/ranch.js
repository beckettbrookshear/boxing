// Draws your land in Mega Mix (game/ranch.js): fences, fields that grow and
// turn golden, workshops (forge, oven, loom...), and the animals you bought,
// in the cozy cartoon style (render/cozy.js). Anything that has made
// something shows a bobbing icon of it. While you're placing something, a
// see-through copy shows where it'll go (green: fits, red: it doesn't).
import * as THREE from '../../vendor/three.module.js';
import { BUILDS, GOODS, landArea } from '../game/ranch.js';
import { LAND_Y } from '../game/world.js';

const UNIT = { box: new THREE.BoxGeometry(1, 1, 1), ball: new THREE.SphereGeometry(0.5, 10, 7), cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 10), cone: new THREE.ConeGeometry(0.5, 1, 7) };
for (const g of Object.values(UNIT)) g.userData.keep = true;

export class RanchArt {
  constructor(ws) {
    this.ws = ws;
    this.w = ws.w;
    this.scene = ws.scene;
    this.mats = new Map();
    this.meshes = new Map();   // thing / animal id -> { group, kind }
    this.icons = new Map();    // goods kind -> sprite material
    this.ghosts = new Map();   // hero index -> { group, type }
    this.ghostOk = new THREE.MeshBasicMaterial({ color: 0x60ff80, transparent: true, opacity: 0.45, depthWrite: false });
    this.ghostBad = new THREE.MeshBasicMaterial({ color: 0xff5050, transparent: true, opacity: 0.45, depthWrite: false });
    this.buildBorder();
  }

  mat(color, extra) {
    const key = color + (extra ? JSON.stringify(extra) : '');
    if (!this.mats.has(key)) this.mats.set(key, new THREE.MeshStandardMaterial({ color, roughness: 1, metalness: 0, flatShading: true, ...extra }));
    return this.mats.get(key);
  }

  // A shape from a shared unit shape: kind, size [x, y, z], color, position
  part(g, kind, sx, sy, sz, color, x, y, z, extra) {
    const m = new THREE.Mesh(UNIT[kind], extra && extra.isMaterial ? extra : this.mat(color, extra));
    m.scale.set(sx, sy, sz);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
    return m;
  }

  // Little posts with flags around the edge of your land, so you know where it is
  buildBorder() {
    const L = landArea(), g = new THREE.Group(), n = 28;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, x = L.x + Math.cos(a) * L.r, z = L.z + Math.sin(a) * L.r;
      if (this.w.blocked(x, z, 0.2)) continue;
      this.part(g, 'cyl', 0.08, 0.9, 0.08, 0xe8d8b0, x, LAND_Y + 0.45, z);
      this.part(g, 'box', 0.02, 0.18, 0.28, 0xff9a3a, x, LAND_Y + 0.8, z + 0.14);
    }
    this.scene.add(g);
  }

  // ---------------------------------------------------------------- models
  // Each model sits at the origin, facing +x, its footprint matching BUILDS[type].size.
  model(type) {
    const g = new THREE.Group(), P = (...a) => this.part(g, ...a);
    const wood = 0xc89060, dark = 0x7a4e2a, stone = 0x9a9aa2;
    switch (type) {
      case 'fence':
        for (const x of [-0.95, 0.95]) P('box', 0.14, 1, 0.14, wood, x, 0.5, 0);
        for (const y of [0.42, 0.78]) P('box', 2, 0.1, 0.07, wood, 0, y, 0);
        break;
      case 'wheat': case 'carrots': {
        P('box', 3, 0.12, 3, 0x8a5a32, 0, 0.06, 0);
        for (let r = 0; r < 3; r++) P('box', 2.8, 0.04, 0.22, 0x6e4424, 0, 0.13, -1 + r);
        g.userData.plants = [];
        for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) {
          const p = new THREE.Group();
          p.position.set(-1.05 + j * 0.7, 0.12, -1 + i);
          if (type === 'wheat') { this.part(p, 'cone', 0.16, 0.7, 0.16, 0x8ac050, 0, 0.35, 0); this.part(p, 'ball', 0.12, 0.22, 0.12, 0x8ac050, 0, 0.72, 0); }
          else { this.part(p, 'cone', 0.28, 0.35, 0.28, 0x4ab040, 0, 0.18, 0); this.part(p, 'cone', 0.14, 0.2, 0.14, 0xf08a30, 0, 0.02, 0).rotation.x = Math.PI; }
          g.add(p);
          g.userData.plants.push(p);
        }
        break;
      }
      case 'forge': {
        P('box', 1.4, 0.9, 1.3, stone, -0.5, 0.45, 0);                       // stone forge
        P('box', 0.8, 0.3, 0.1, 0xff7a20, -0.5, 0.55, 0.66, new THREE.MeshBasicMaterial({ color: 0xff8a30 }));   // the fire's glow
        P('cyl', 0.35, 1.4, 0.35, 0x7a7a82, -0.75, 1.5, -0.25);              // chimney
        P('box', 0.5, 0.45, 0.35, 0x3a3a40, 0.75, 0.22, 0);                  // anvil stand
        P('box', 0.75, 0.18, 0.32, 0x4a4a52, 0.75, 0.53, 0, { metalness: 0.5, roughness: 0.5 });
        P('cone', 0.2, 0.3, 0.2, 0x4a4a52, 1.18, 0.53, 0).rotation.z = Math.PI / 2;
        break;
      }
      case 'smithy':
        P('box', 1.6, 0.7, 0.6, wood, 0, 0.35, 0);                           // bench
        P('cyl', 0.6, 0.12, 0.6, 0xb0b0b8, 0.3, 0.95, 0).rotation.x = Math.PI / 2;   // grindstone
        P('box', 0.08, 0.5, 0.08, dark, 0.3, 0.75, 0);
        for (let i = 0; i < 3; i++) P('box', 0.06, 0.8, 0.02, 0xdde2ea, -0.6 + i * 0.18, 1.1, 0, { metalness: 0.6, roughness: 0.4 });
        break;
      case 'oven':
        P('box', 1.7, 0.6, 1.7, stone, 0, 0.3, 0);
        { const d = P('ball', 1.5, 1.3, 1.5, 0xc0603a, 0, 0.6, 0); d.scale.y = 1.3; }
        P('box', 0.5, 0.45, 0.2, 0x2a1a14, 0.75, 0.85, 0);                   // the oven's mouth
        P('cyl', 0.2, 0.6, 0.2, 0xa04a2a, -0.3, 1.45, -0.3);
        break;
      case 'churn':
        P('cyl', 0.6, 0.9, 0.6, wood, 0, 0.45, 0);
        P('cyl', 0.64, 0.06, 0.64, dark, 0, 0.3, 0); P('cyl', 0.64, 0.06, 0.64, dark, 0, 0.75, 0);
        P('cyl', 0.05, 0.7, 0.05, dark, 0, 1.15, 0);
        break;
      case 'loom':
        for (const x of [-0.8, 0.8]) for (const z of [-0.5, 0.5]) P('box', 0.1, 1.5, 0.1, wood, x, 0.75, z);
        P('box', 1.7, 0.1, 0.1, wood, 0, 1.45, -0.5); P('box', 1.7, 0.1, 0.1, wood, 0, 0.7, 0.5);
        P('box', 1.4, 0.7, 0.02, 0xd86a8a, 0, 1.05, -0.1);                   // the cloth on it
        P('box', 0.9, 0.08, 0.5, dark, 0, 0.45, 0.2);
        break;
      case 'bench':
        P('box', 1.8, 0.12, 0.9, wood, 0, 0.82, 0);
        for (const x of [-0.8, 0.8]) for (const z of [-0.35, 0.35]) P('box', 0.1, 0.8, 0.1, dark, x, 0.4, z);
        P('box', 0.5, 0.02, 0.15, 0xc8ccd4, -0.3, 0.9, 0.1, { metalness: 0.5 });   // a saw
        P('box', 0.35, 0.3, 0.35, 0xd8a060, 0.45, 1.03, 0);                       // a little chair being made
        break;
      // Animals, facing +x
      case 'chicken':
        P('ball', 0.4, 0.36, 0.32, 0xfafafa, 0, 0.3, 0);
        P('ball', 0.22, 0.22, 0.22, 0xfafafa, 0.17, 0.52, 0);
        P('cone', 0.07, 0.12, 0.07, 0xf0a020, 0.3, 0.52, 0).rotation.z = -Math.PI / 2;
        P('box', 0.1, 0.08, 0.03, 0xe02a2a, 0.17, 0.66, 0);
        for (const z of [-0.07, 0.07]) P('box', 0.03, 0.14, 0.03, 0xf0a020, 0, 0.07, z);
        for (const z of [-0.06, 0.06]) P('ball', 0.03, 0.03, 0.03, 0x111111, 0.24, 0.56, z);
        break;
      case 'cow':
        P('box', 1.3, 0.7, 0.7, 0xfafafa, 0, 0.85, 0);
        P('box', 0.5, 0.4, 0.5, 0x2a2a2a, -0.2, 1.21, 0.0);                  // a black patch on top
        P('box', 0.45, 0.45, 0.45, 0xfafafa, 0.8, 1.05, 0);
        P('box', 0.2, 0.2, 0.4, 0xf0a8a8, 1.05, 0.95, 0);                    // pink nose
        for (const z of [-0.18, 0.18]) { P('cone', 0.07, 0.18, 0.07, 0xe8e0c8, 0.78, 1.35, z); P('ball', 0.06, 0.06, 0.06, 0x111111, 1.0, 1.13, z * 0.9); }
        g.userData.legs = [];
        for (const x of [-0.45, 0.45]) for (const z of [-0.22, 0.22]) g.userData.legs.push(P('box', 0.16, 0.55, 0.16, 0xfafafa, x, 0.27, z));
        break;
      case 'sheep':
        for (const [x, y, z, r] of [[0, 0.62, 0, 0.6], [0.25, 0.68, 0.15, 0.4], [-0.25, 0.66, -0.12, 0.42], [0.1, 0.8, -0.15, 0.38]]) P('ball', r * 1.3, r, r, 0xf4f0e6, x, y, z);
        P('box', 0.3, 0.32, 0.28, 0x2a2626, 0.48, 0.75, 0);
        for (const z of [-0.07, 0.07]) P('ball', 0.05, 0.05, 0.05, 0xffffff, 0.63, 0.8, z);
        g.userData.legs = [];
        for (const x of [-0.25, 0.25]) for (const z of [-0.15, 0.15]) g.userData.legs.push(P('box', 0.1, 0.4, 0.1, 0x2a2626, x, 0.2, z));
        break;
      case 'pig':
        P('ball', 0.95, 0.6, 0.6, 0xf4a8b0, 0, 0.5, 0);
        P('ball', 0.42, 0.42, 0.42, 0xf4a8b0, 0.42, 0.62, 0);
        P('cyl', 0.16, 0.1, 0.16, 0xe88a98, 0.64, 0.58, 0).rotation.z = Math.PI / 2;
        for (const z of [-0.12, 0.12]) { P('cone', 0.12, 0.14, 0.06, 0xe88a98, 0.42, 0.86, z); P('ball', 0.05, 0.05, 0.05, 0x111111, 0.6, 0.7, z * 0.8); }
        g.userData.legs = [];
        for (const x of [-0.25, 0.25]) for (const z of [-0.15, 0.15]) g.userData.legs.push(P('box', 0.12, 0.25, 0.12, 0xf4a8b0, x, 0.12, z));
        break;
      case 'remove':
        P('cyl', 1.4, 0.05, 1.4, 0xffffff, 0, 0.05, 0);
        break;
      default:
        P('box', 1, 1, 1, 0xff00ff, 0, 0.5, 0);
    }
    return g;
  }

  // A floating picture of what something made (an emoji on a sprite)
  icon(kind) {
    if (!this.icons.has(kind)) {
      const c = document.createElement('canvas');
      c.width = c.height = 96;
      const x = c.getContext('2d');
      x.fillStyle = '#ffffffd8'; x.beginPath(); x.arc(48, 48, 44, 0, Math.PI * 2); x.fill();
      x.font = '58px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(GOODS[kind].icon, 48, 52);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      this.icons.set(kind, new THREE.SpriteMaterial({ map: t, depthWrite: false, fog: false }));
    }
    return this.icons.get(kind);
  }

  // ---------------------------------------------------------------- every frame
  render() {
    const r = this.w.ranch, t = this.ws.time;
    if (!r) return;
    const seen = new Set();
    for (const th of [...r.things, ...r.animals]) {
      seen.add(th.id);
      let m = this.meshes.get(th.id);
      if (!m) {
        const group = this.model(th.type);
        const sprite = new THREE.Sprite(this.icon(BUILDS[th.type].makes || 'wheat'));
        sprite.scale.setScalar(0.7);
        sprite.visible = false;
        group.add(sprite);
        group.position.set(th.x, LAND_Y, th.z);
        if (th.rot != null) group.rotation.y = th.rot * Math.PI / 2;
        this.scene.add(group);
        m = { group, sprite, top: th.type === 'cow' ? 2 : th.type === 'chicken' ? 1 : BUILDS[th.type].crop ? 1.3 : 1.8 };
        this.meshes.set(th.id, m);
      }
      const def = BUILDS[th.type];
      // Animals walk about
      if (def.animal) {
        m.group.position.set(th.x, LAND_Y + (th.moving ? Math.abs(Math.sin(th.walk * 2)) * 0.04 : 0), th.z);
        m.group.rotation.y = -th.face;
        const legs = m.group.userData.legs;
        if (legs) legs.forEach((l, i) => { l.rotation.z = th.moving ? Math.sin(th.walk * 2 + (i % 2) * Math.PI) * 0.5 : 0; });
        if (th.type === 'chicken' && !th.moving) m.group.rotation.z = Math.max(0, Math.sin(t * 2 + th.id)) * 0.25;   // pecking
      }
      // Fields grow, then turn golden (or show their carrots)
      if (def.crop) {
        const k = th.stock ? 1 : Math.min(1, th.t / def.every);
        for (const p of m.group.userData.plants) { p.scale.setScalar(0.25 + 0.75 * k); p.children[0].material = this.mat(th.stock ? (th.type === 'wheat' ? 0xe8c050 : 0x5ac048) : 0x8ac050); if (th.type === 'wheat') p.children[1].material = p.children[0].material; else p.children[1].visible = !!th.stock; }
      }
      // Something to collect: its icon bobs above it (the sprite turns with
      // the group, so it's placed in the group's own space)
      m.sprite.visible = th.stock > 0;
      if (th.stock > 0) { m.sprite.position.set(0, m.top + Math.sin(t * 3 + th.id) * 0.12, 0); m.sprite.material = this.icon(def.makes); }
    }
    for (const [id, m] of this.meshes) if (!seen.has(id)) { this.scene.remove(m.group); this.meshes.delete(id); }
    this.drawGhosts();
  }

  drawGhosts() {
    for (const h of this.w.heroes) {
      const p = h.placing, cur = this.ghosts.get(h.index);
      if (!p || h.inJet) { if (cur) cur.group.visible = false; continue; }
      let gh = cur;
      if (!gh || gh.type !== p.type) {
        if (gh) this.scene.remove(gh.group);
        const group = this.model(p.type);
        group.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
        this.scene.add(group);
        gh = { group, type: p.type, ok: null };
        this.ghosts.set(h.index, gh);
      }
      gh.group.visible = true;
      if (gh.ok !== p.ok) { gh.ok = p.ok; gh.group.traverse((o) => { if (o.isMesh) o.material = p.ok ? this.ghostOk : this.ghostBad; }); }
      const tgt = BUILDS[p.type].tool && p.target;
      gh.group.position.set(tgt ? tgt.x : p.x, LAND_Y + 0.03, tgt ? tgt.z : p.z);
      gh.group.rotation.y = BUILDS[p.type].animal ? -h.face + Math.PI : p.rot * Math.PI / 2;
      if (tgt) gh.group.scale.setScalar(tgt.w ? Math.max(tgt.w, tgt.d) / 1.4 + 0.3 : 1);
      else gh.group.scale.setScalar(1);
    }
  }
}
