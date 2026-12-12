// Draws your land in Mega Mix (game/ranch.js): fences, fields that grow and
// turn golden, workshops (forge, oven, loom...), and the animals you bought,
// in the cozy cartoon style (render/cozy.js). Anything that has made
// something shows a bobbing icon of it. While you're placing something, a
// see-through copy shows where it'll go (green: fits, red: it doesn't).
import * as THREE from '../../vendor/three.module.js';
import { BUILDS, GOODS, FREIGHT_TRIP, BORE_R, landArea } from '../game/ranch.js';
import { surface } from './real.js';
import { LAND_Y } from '../game/world.js';
import { UNDER } from '../game/tunnels.js';

// The deep drill's shaft: rock that changes as it goes down (earth, grey
// stone, dark basalt, then red-hot near the bottom), bits of ore glinting in
// it, lit by daylight from the top and the lift cage's lamp
let rockTex = null;
function shaftMaterial() {
  if (!rockTex) rockTex = surface('rock').userData.real.uRealMap.value;
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { uMap: { value: rockTex }, uCenter: { value: new THREE.Vector2() }, uTop: { value: 0 }, uCage: { value: 0 }, uBottom: { value: -1 }, uTime: { value: 0 } },
    vertexShader: `
      varying vec3 vW; varying vec2 vUv;
      void main() { vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: `
      uniform sampler2D uMap; uniform vec2 uCenter; uniform float uTop, uCage, uBottom, uTime;
      varying vec3 vW; varying vec2 vUv;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main() {
        float depth = uTop - vW.y;
        float ang = atan(vW.z - uCenter.y, vW.x - uCenter.x);
        vec3 rock = texture2D(uMap, vec2(ang * 1.6, vW.y / 1.0)).rgb;
        // The kind of rock, by depth
        vec3 tint = depth < 3.0 ? vec3(0.62, 0.45, 0.3)
          : mix(mix(vec3(0.9, 0.86, 0.8), vec3(0.6, 0.6, 0.66), smoothstep(80.0, 400.0, depth)), vec3(0.36, 0.28, 0.26), smoothstep(450.0, 900.0, depth));
        tint *= 0.85 + 0.15 * sin(vW.y * 0.9 + sin(vW.y * 0.13) * 3.0);   // layers
        // Light: the sky above fading fast, the cage's lamp, the heat far down
        float day = 1.2 * exp(-depth / 22.0);
        float lamp = 0.62 * exp(-abs(vW.y - uCage) / 2.2);
        float heat = smoothstep(850.0, 1200.0, depth);
        vec3 col = rock * tint * (0.03 + day + lamp);
        // red-hot cracks glowing through the rock
        float crack = smoothstep(0.55, 0.75, 1.0 - rock.g * 1.4);
        col += vec3(1.0, 0.3, 0.05) * heat * (0.06 + crack * 0.7) * (0.8 + 0.2 * sin(uTime * 2.0 + vW.y));
        // Ore glinting in the rock: coal and copper high up, silver and gold, then gems and diamonds
        vec2 cp = vec2(ang * 5.3, vW.y * 3.3), cell = floor(cp);   // cells about 30 cm square
        float h = hash(cell), k = hash(cell + 7.3);
        vec2 off = fract(cp) - 0.5 + (vec2(hash(cell + 1.7), hash(cell + 2.9)) - 0.5) * 0.3;
        if (h > 0.9 && depth > 3.0 && length(off * vec2(1.0, 1.3)) < 0.16 + 0.12 * hash(cell + 3.1)) {
          vec3 oc = depth < 100.0 ? (k < 0.5 ? vec3(0.05) : vec3(0.8, 0.4, 0.15))
            : depth < 300.0 ? (k < 0.5 ? vec3(0.85, 0.87, 0.9) : vec3(0.6, 0.45, 0.35))
            : depth < 600.0 ? (k < 0.4 ? vec3(1.0, 0.78, 0.2) : k < 0.7 ? vec3(0.04, 0.03, 0.02) : vec3(0.3, 0.85, 1.0))
            : (k < 0.5 ? vec3(0.3, 0.85, 1.0) : vec3(0.95, 1.0, 1.0));
          col = mix(col, oc * (0.15 + day + lamp * 2.2), 0.92);
        }
        // The bottom: where the drill is cutting
        if (vW.y < uBottom + 0.05) col = rock * vec3(0.4, 0.35, 0.32) * (0.05 + lamp) + vec3(1.0, 0.35, 0.08) * heat * 0.6;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
// City windows: panes on a grid, some lit (they glow at night through the emissive map)
function cityWindows() {
  const make = (lit) => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = lit ? '#000' : '#fff'; g.fillRect(0, 0, 64, 64);
    let seed = 11;
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      seed = (seed * 16807) % 2147483647;
      const on = seed % 5 < 2;
      g.fillStyle = lit ? (on ? '#ffd890' : '#000') : (on ? '#f0e0b0' : '#3a4a5c');
      g.fillRect(x * 16 + 3, y * 16 + 4, 10, 9);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  };
  return { base: make(false), lit: make(true) };
}
const FLOOD_AT = 10;   // a floodlight lights the ground this far in front of it (m)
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
    // Floodlights: a couple of real lights, always in the scene (so the
    // lighting never changes shape), given to the towers nearest you after
    // dark. Every tower also has a glowing beam and a pool of light on the ground.
    this.floodSpots = [0, 1].map(() => {
      const s = new THREE.SpotLight(0xf4f8ff, 0, 55, 0.62, 0.5, 1);
      s.castShadow = false;
      this.scene.add(s, s.target);
      return s;
    });
    this.floodFace = new THREE.MeshStandardMaterial({ color: 0xf8fbff, emissive: 0xeef4ff, emissiveIntensity: 0.2, roughness: 0.2 });
    this.floodBeam = new THREE.MeshBasicMaterial({ color: 0xeef4ff, transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false });
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const x = c.getContext('2d'), grad = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,250,235,1)'); grad.addColorStop(0.5, 'rgba(255,248,230,0.55)'); grad.addColorStop(1, 'rgba(255,245,225,0)');
    x.fillStyle = grad; x.fillRect(0, 0, 128, 128);
    this.floodPool = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, fog: false });
  }

  // ---------------------------------------------------------------- the deep drill
  // Its shaft (made the first time, then stretched as it bores deeper), the
  // lift cage at whoever's riding it, and the cable down to the cage
  drawRig(th, m) {
    const ud = m.group.userData, w = this.w, depth = Math.max(0.5, th.depth || 0);
    if (!ud.shaft) {
      const mat = shaftMaterial();
      const wall = new THREE.Mesh(new THREE.CylinderGeometry(BORE_R, BORE_R, 1, 28, 1, true).translate(0, -0.5, 0), mat);
      const floor = new THREE.Mesh(new THREE.CircleGeometry(BORE_R, 28).rotateX(-Math.PI / 2), mat);
      wall.frustumCulled = floor.frustumCulled = false;
      m.group.add(wall, floor);
      ud.shaft = { wall, floor, mat };
      if (this.ws.grass && this.ws.grass.clearAt) this.ws.grass.clearAt(th.x, th.z, 2.9);   // no grass through the drill floor
    }
    const { wall, floor, mat } = ud.shaft;
    wall.scale.y = depth;
    floor.position.y = -depth;
    // The cage: down the shaft with whoever's in it, or waiting at the top
    const rider = w.heroes.find((h) => h.lift && h.lift.rig === th.id);
    const cageY = rider ? LAND_Y + rider.elev - m.group.position.y : 0.3;
    ud.cage.position.y = cageY;
    ud.cable.scale.y = ud.top - (cageY + 2.5);
    ud.cable.position.y = (ud.top + cageY + 2.5) / 2;
    mat.uniforms.uCenter.value.set(th.x, th.z);
    mat.uniforms.uTop.value = m.group.position.y;
    mat.uniforms.uCage.value = m.group.position.y + cageY + 2;
    mat.uniforms.uBottom.value = m.group.position.y - depth;
    mat.uniforms.uTime.value = this.ws.time;
  }

  // After dark: floodlight beams, pools of light and the two real lights
  drawFloods(list) {
    const w = this.w, dark = (w.daylight ?? 1) < 0.55;
    this.floodFace.emissiveIntensity = dark ? 4 : 0.2;
    const hero = w.hero || w.heroes[0], near = [];
    for (const { th, m } of list) {
      const ud = m.group.userData, a = th.rot * Math.PI / 2;
      // where it shines: FLOOD_AT ahead, on the ground (even down in your mine)
      const tx = th.x + Math.cos(a) * FLOOD_AT, tz = th.z - Math.sin(a) * FLOOD_AT;
      const ty = LAND_Y - w.tunnels.pitDepthAt(tx, tz);
      ud.pool.position.y = ty - m.group.position.y + 0.06;
      ud.pool.visible = ud.beam.visible = dark;
      if (dark) near.push({ th, d: Math.hypot(th.x - hero.x, th.z - hero.z), top: m.group.position.y + 8.6, tx, ty, tz });
    }
    near.sort((p, q) => p.d - q.d);
    this.floodSpots.forEach((s, i) => {
      const f = near[i];
      s.intensity = f && f.d < 120 ? 260 : 0;
      if (!s.intensity) return;
      s.position.set(f.th.x, f.top, f.th.z);
      s.target.position.set(f.tx, f.ty, f.tz);
    });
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

  // Little posts with flags around the edge of your land (and every plot you
  // bought), so you know where it is. Remade when you buy more.
  buildBorder() {
    const r = this.w.ranch, lands = r ? r.lands() : [landArea()];
    const key = lands.map((L) => `${L.x},${L.z},${L.r}`).join(';');
    if (key === this.borderKey) return;
    this.borderKey = key;
    if (this.border) this.scene.remove(this.border);
    const g = this.border = new THREE.Group();
    lands.forEach((L, k) => {
      const n = Math.max(12, Math.round((Math.PI * 2 * L.r) / 5));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, x = L.x + Math.cos(a) * L.r, z = L.z + Math.sin(a) * L.r;
        if (this.w.blocked(x, z, 0.2)) continue;
        if (lands.some((o, j) => j !== k && Math.hypot(x - o.x, z - o.z) < o.r - 0.5)) continue;   // inside your other land: no fence between
        this.part(g, 'cyl', 0.08, 0.9, 0.08, 0xe8d8b0, x, LAND_Y + 0.45, z);
        this.part(g, 'box', 0.02, 0.18, 0.28, k ? 0x40b0ff : 0xff9a3a, x, LAND_Y + 0.8, z + 0.14);   // bought plots: blue flags
      }
    });
    this.scene.add(g);
  }

  // ---------------------------------------------------------------- your cities (game/workers.js)
  // Roads across the plot (with lines, curbs and street lights), and each
  // building: a stake while it's planned, scaffolding round a rising frame
  // while the robots build it, then a finished tower or shop with lit windows
  drawCities() {
    const r = this.w.ranch;
    this.cityArt = this.cityArt || new Map();
    for (const L of r.plots) {
      if (!L.city) continue;
      const key = L.x + ',' + L.z;
      let art = this.cityArt.get(key);
      if (!art) {
        art = { group: new THREE.Group(), bldg: new Map() };
        this.scene.add(art.group);
        this.cityArt.set(key, art);
        const g = new THREE.Group(), P = (...q) => this.part(g, ...q), len = L.r * 2 - 1;
        for (const along of ['x', 'z']) {
          const X = along === 'x', road = P('box', X ? len : 4, 0.06, X ? 4 : len, 0x3a3c40, L.x, LAND_Y + 0.03, L.z, { roughness: 0.95 });
          road.castShadow = false;
          for (let d = -len / 2 + 1; d < len / 2 - 1; d += 3) if (Math.abs(d) > 2.5) P('box', X ? 1.4 : 0.14, 0.02, X ? 0.14 : 1.4, 0xf0d040, L.x + (X ? d : 0), LAND_Y + 0.07, L.z + (X ? 0 : d));   // center line
          for (const s of [-1, 1]) P('box', X ? len : 0.3, 0.14, X ? 0.3 : len, 0xb8b8b0, L.x + (X ? 0 : s * 2.15), LAND_Y + 0.07, L.z + (X ? s * 2.15 : 0));   // curbs
        }
        for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {   // street lights at the crossroads
          P('cyl', 0.1, 4.2, 0.1, 0x3a3e44, L.x + a * 2.6, LAND_Y + 2.1, L.z + b * 2.6, { metalness: 0.6 });
          P('ball', 0.35, 0.25, 0.35, 0xfff0c0, L.x + a * 2.6, LAND_Y + 4.3, L.z + b * 2.6, new THREE.MeshBasicMaterial({ color: 0xfff2c8 }));
        }
        art.group.add(g);
        if (this.ws.grass && this.ws.grass.clearAt) for (let d = -L.r; d <= L.r; d += 2) { this.ws.grass.clearAt(L.x + d, L.z, 2.3); this.ws.grass.clearAt(L.x, L.z + d, 2.3); }
      }
      for (const b of L.city.bldgs) {
        const state = !b.paid ? 'plan' : b.prog >= 1 ? 'done' : 'up' + Math.floor(b.prog * 25);
        let e = art.bldg.get(b);
        if (e && e.state === state) continue;
        if (e) art.group.remove(e.g);
        e = { state, g: this.cityBuilding(b, state) };
        art.bldg.set(b, e);
        art.group.add(e.g);
        if (state !== 'plan' && this.ws.grass && this.ws.grass.clearAt && !b.grassCut) { b.grassCut = true; this.ws.grass.clearAt(b.x, b.z, Math.max(b.w, b.d) * 0.7); }
      }
    }
  }
  cityBuilding(b, state) {
    const g = new THREE.Group(), P = (...q) => this.part(g, ...q);
    g.position.set(b.x, LAND_Y, b.z);
    if (state === 'plan') {   // surveyor's stakes at the corners
      for (const [a, c] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { P('box', 0.08, 0.7, 0.08, 0xe8d8b0, a * b.w / 2, 0.35, c * b.d / 2); P('box', 0.1, 0.12, 0.1, 0xff6a20, a * b.w / 2, 0.68, c * b.d / 2); }
      return g;
    }
    const k = state === 'done' ? 1 : b.prog, h = Math.max(0.3, b.h * k);
    P('box', b.w + 0.6, 0.2, b.d + 0.6, 0xa8a8a0, 0, 0.1, 0);   // foundation
    if (state !== 'done') {
      // The frame going up, and scaffolding all round it to the top
      P('box', b.w - 0.4, h, b.d - 0.4, 0x8a8e94, 0, h / 2, 0, { metalness: 0.4 });
      const top = b.h * Math.min(1, k + 0.15);
      for (const [a, c] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) P('box', 0.1, top, 0.1, 0xd8a020, a * (b.w / 2 + 0.3), top / 2, c * (b.d / 2 + 0.3));
      for (let y = 1.5; y < top; y += 1.5) for (const [w2, d2, x, z] of [[b.w + 0.7, 0.08, 0, b.d / 2 + 0.3], [b.w + 0.7, 0.08, 0, -b.d / 2 - 0.3], [0.08, b.d + 0.7, b.w / 2 + 0.3, 0], [0.08, b.d + 0.7, -b.w / 2 - 0.3, 0]]) P('box', w2, 0.08, d2, 0xd8a020, x, y, z);
      return g;
    }
    const win = this.windowTex || (this.windowTex = cityWindows());
    const base = win.base.clone(), lit = win.lit.clone();
    for (const tx of [base, lit]) { tx.needsUpdate = true; tx.repeat.set(Math.max(1, Math.round(b.w / 2.4)), Math.max(1, Math.round(b.h / 3.2))); }
    const m = P('box', b.w, b.h, b.d, b.color, 0, b.h / 2, 0, new THREE.MeshStandardMaterial({ color: b.color, map: base, emissive: 0xffd890, emissiveMap: lit, emissiveIntensity: 0.5, roughness: 0.7 }));
    m.castShadow = m.receiveShadow = true;
    P('box', b.w + 0.3, 0.4, b.d + 0.3, 0x5a5e66, 0, b.h + 0.2, 0);   // roof ledge
    if (b.kind === 'tower') { P('box', b.w * 0.4, 1.4, b.d * 0.4, 0x7a7e86, 0, b.h + 1.1, 0); P('cyl', 0.06, 3, 0.06, 0x9a9ea6, b.w * 0.25, b.h + 1.9, 0); }
    else for (const s of [-1, 1]) P('box', 0.6, 0.12, b.d * 0.9, [0xd84040, 0x3a8ad8, 0x40a060][Math.abs(Math.round(b.x)) % 3], s * (b.w / 2 + 0.3), 2.6, 0);   // shop awnings
    for (const s of [-1, 1]) P('box', 0.1, 2.2, 1.6, 0x9fd8ff, s * (b.w / 2 + 0.02), 1.1, 0, { emissive: 0x304858, metalness: 0.3, roughness: 0.2 });   // glass doors
    return g;
  }

  // ---------------------------------------------------------------- tubes
  // A tube: a junction on a little stand, with a steel pipe out to each side
  // that joins something (game/ranch.js nets: arms [dir, length]), flanged
  // where it meets a machine, and a glass window that glows while things flow
  tubeParts(g, th) {
    for (const c of [...g.children]) if (!c.isSprite) g.remove(c);
    const steel = { metalness: 0.65, roughness: 0.35 }, Y = 0.45, arms = th.arms || [];
    const P = (...q) => this.part(g, ...q);
    P('box', 0.12, Y, 0.12, 0x5a6068, 0, Y / 2, 0, steel);                       // stand
    P('ball', 0.42, 0.42, 0.42, th.net ? 0x3aa0d8 : 0x8a929a, 0, Y, 0, steel);  // junction (blue: linked up)
    if (!arms.length) { const a = P('cyl', 0.28, 0.9, 0.28, 0x9aa2aa, 0, Y, 0, steel); a.rotation.z = Math.PI / 2; }
    for (const [dir, len] of arms) {
      const ang = dir * Math.PI / 2, cx = Math.cos(ang), cz = Math.sin(ang);
      const pipe = P('cyl', 0.3, len, 0.3, 0x9aa2aa, cx * len / 2, Y, cz * len / 2, steel);
      pipe.rotation.set(dir % 2 ? Math.PI / 2 : 0, 0, dir % 2 ? 0 : Math.PI / 2);
      const glass = P('cyl', 0.32, len * 0.45, 0.32, 0x60e0ff, cx * len * 0.55, Y, cz * len * 0.55, { emissive: 0x20a0d0, emissiveIntensity: th.net ? 0.8 : 0, transparent: true, opacity: 0.8 });
      glass.rotation.copy(pipe.rotation);
      if (len > 0.55) { const f = P('cyl', 0.44, 0.08, 0.44, 0xe0b020, cx * (len - 0.04), Y, cz * (len - 0.04), steel); f.rotation.copy(pipe.rotation); }   // flange on the machine
    }
  }

  // ---------------------------------------------------------------- the factory hub's conveyor belts
  // An overhead belt from the nearest hub to each machine on your land, on
  // posts you can walk under, with crates riding along it: in to the hub
  // from what makes things, out from the hub to the sellers. Remade when you
  // build or pick up something.
  buildBelts() {
    const r = this.w.ranch, T = this.w.tunnels;
    const hubs = r.things.filter((t) => t.type === 'hub' && !t.under);
    const key = hubs.length ? r.things.map((t) => t.id).join(',') + '|' + r.lands().map((L) => L.r).join(',') : '';
    if (key === this.beltKey) return;
    this.beltKey = key;
    if (this.belts) this.scene.remove(this.belts);
    this.belts = null;
    this.beltList = [];
    if (!hubs.length) return;
    const g = this.belts = new THREE.Group(), H = 2.5, steel = { metalness: 0.6, roughness: 0.45 };
    const OUT = { stall: 1, depot: 1 }, LINK = { silo: 1, parlor: 1, warehouse: 1 };
    for (const t of r.things) {
      const def = BUILDS[t.type];
      if (t.under || t.type === 'hub' || !(def.makes || def.needs || OUT[t.type] || LINK[t.type])) continue;
      const hub = r.hubFor(t, hubs);
      if (!hub) continue;
      const bd = Math.hypot(hub.x - t.x, hub.z - t.z);
      // From the edge of the machine to the edge of the hub
      const dx = hub.x - t.x, dz = hub.z - t.z, ux = dx / bd, uz = dz / bd;
      const edge = (o) => Math.min(o.w / 2 / Math.max(Math.abs(ux), 1e-3), o.d / 2 / Math.max(Math.abs(uz), 1e-3)) + 0.2;
      const a = { x: t.x + ux * edge(t), z: t.z + uz * edge(t) }, b = { x: hub.x - ux * edge(hub), z: hub.z - uz * edge(hub) };
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < 0.5) continue;
      const belt = new THREE.Group();
      belt.position.set((a.x + b.x) / 2, LAND_Y, (a.z + b.z) / 2);
      belt.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
      const P = (...q) => this.part(belt, ...q);
      P('box', len, 0.16, 0.7, 0x4a5058, 0, H, 0, steel);                       // the frame
      P('box', len, 0.03, 0.56, 0x1c1c1e, 0, H + 0.09, 0, { roughness: 0.9 });   // the rubber belt
      for (const s of [-1, 1]) P('box', len, 0.12, 0.04, 0xe0b020, 0, H + 0.12, s * 0.33, steel);   // yellow side rails
      const posts = Math.max(2, Math.ceil(len / 4) + 1);
      for (let i = 0; i < posts; i++) {
        const x = -len / 2 + (len * i) / (posts - 1);
        for (const s of [-1, 1]) P('box', 0.08, H, 0.08, 0x5a6068, x, H / 2, s * 0.3, steel);
        P('box', 0.08, 0.08, 0.66, 0x5a6068, x, H * 0.55, 0, steel);
      }
      for (const s of [-1, 1]) P('box', 0.5, 0.7, 0.6, 0x6a7078, s * len / 2, H - 0.4, 0, steel);   // chutes at each end
      // Crates riding along
      const out = !!OUT[t.type], crates = [];
      const cols = [0xb07a40, 0x9a6a38, 0xc08a50];
      for (let i = 0; i < Math.max(1, Math.floor(len / 2.2)); i++) crates.push(P('box', 0.42, 0.34, 0.42, cols[i % 3], 0, H + 0.28, 0));
      g.add(belt);
      this.beltList.push({ len, crates, dir: out ? -1 : 1 });
    }
    this.scene.add(g);
  }
  moveBelts(time) {
    for (const b of this.beltList || []) {
      const gap = b.len / b.crates.length;
      b.crates.forEach((c, i) => { c.position.x = b.dir * (-b.len / 2 + ((time * 1.6 + i * gap) % b.len)); });
    }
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
      // The warehouse: walls (matching game/ranch.js wallBoxes), a doorway in
      // its front (+x), a pitched roof, shelves, and crates that fill up as
      // your bag does (see render)
      case 'warehouse': {
        const W = 8, D = 6, H = 3.6, t = 0.3, door = 2.4, side = (D - door) / 2, plank = 0xb0703e, trim = 0x6a4428;
        P('box', W, 0.06, D, 0x9a8a74, 0, 0.03, 0);                                   // concrete floor
        P('box', t, H, D, plank, -W / 2 + t / 2, H / 2, 0);
        for (const s of [-1, 1]) {
          P('box', W, H, t, plank, 0, H / 2, s * (D / 2 - t / 2));
          P('box', t, H, side, plank, W / 2 - t / 2, H / 2, s * (D / 2 - side / 2));
        }
        P('box', t, H - 2.6, door, plank, W / 2 - t / 2, 2.6 + (H - 2.6) / 2, 0);      // over the door
        for (const s of [-1, 1]) P('box', t + 0.06, 2.6, 0.14, trim, W / 2 - t / 2, 1.3, s * door / 2);   // door frame
        P('box', 0.06, 0.6, 1.8, 0x2f6ab0, W / 2 + 0.02, H + 0.2, 0);                // the sign
        P('box', 0.04, 0.4, 1.4, 0xf4e8c8, W / 2 + 0.05, H + 0.2, 0);
        // Roof: two slopes and gable ends
        const rise = 1.4, slope = Math.hypot(D / 2 + 0.3, rise);
        for (const s of [-1, 1]) {
          const r = P('box', W + 0.5, 0.18, slope, 0x8a3a2a, 0, H + rise / 2, s * (D / 4 + 0.075));
          r.rotation.x = s * Math.atan2(rise, D / 2 + 0.3);
        }
        const tri = new THREE.Shape([new THREE.Vector2(-D / 2, 0), new THREE.Vector2(D / 2, 0), new THREE.Vector2(0, rise)]);
        const gableGeo = new THREE.ExtrudeGeometry(tri, { depth: t, bevelEnabled: false }).translate(0, 0, -t / 2).rotateY(Math.PI / 2);
        for (const x of [-W / 2 + t / 2, W / 2 - t / 2]) {
          const gable = new THREE.Mesh(gableGeo, this.mat(plank));
          gable.position.set(x, H, 0);
          gable.castShadow = gable.receiveShadow = true;
          g.add(gable);
        }
        // Shelves on the back and side walls, and the crates on them
        g.userData.crates = [];
        const crateCols = [0xc89a5a, 0xb07a40, 0xd8aa6a];
        const shelfAt = [];
        for (let i = 0; i < 4; i++) shelfAt.push([-W / 2 + 0.75, -D / 2 + 0.9 + i * 1.4, 0]);
        for (let i = 0; i < 4; i++) for (const s of [-1, 1]) shelfAt.push([-W / 2 + 2.2 + i * 1.3, s * (D / 2 - 0.65), 1]);
        for (const [sx, sz, along] of shelfAt) {
          for (const y of [0.05, 1.0, 1.95]) P('box', along ? 1.2 : 0.9, 0.06, along ? 0.9 : 1.2, trim, sx, y + 0.03, sz);
          for (const dx of [-1, 1]) for (const dz of [-1, 1]) P('box', 0.06, 2.5, 0.06, trim, sx + dx * (along ? 0.57 : 0.42), 1.25, sz + dz * (along ? 0.42 : 0.57));
          for (const y of [0.1, 1.05, 2.0]) {
            const c = P('box', 0.6, 0.55, 0.6, crateCols[g.userData.crates.length % 3], sx, y + 0.28, sz);
            c.rotation.y = (g.userData.crates.length * 0.7) % 0.4 - 0.2;
            c.visible = false;
            g.userData.crates.push(c);
          }
        }
        break;
      }
      // Automation (game/ranch.js): a drilling rig, a market stall, a farm robot
      // ---- Industrial (game/ranch.js)
      case 'nuke': {
        // A fat yellow bomb standing on its fins in a cradle, black bands,
        // radiation signs on the sides, a timer box, and a red light that
        // blinks faster and faster
        const metal = { metalness: 0.5, roughness: 0.4, flatShading: false };
        P('box', 1.3, 0.12, 1.3, 0x3a3e44, 0, 0.06, 0, metal);                   // cradle
        for (const [x, z] of [[0.5, 0.5], [0.5, -0.5], [-0.5, 0.5], [-0.5, -0.5]]) P('box', 0.08, 0.5, 0.08, 0x3a3e44, x, 0.3, z, metal);
        for (let i = 0; i < 4; i++) { const f = P('box', 0.04, 0.4, 0.5, 0x2a2e34, 0, 0.32, 0, metal); f.rotation.y = i * Math.PI / 4; }   // fins
        P('cyl', 0.8, 1.3, 0.8, 0xf0c818, 0, 1.0, 0, metal);                      // body
        P('ball', 0.8, 0.9, 0.8, 0xf0c818, 0, 1.65, 0, metal);                    // nose
        P('cone', 0.8, 0.35, 0.8, 0x2a2e34, 0, 0.25, 0, metal).rotation.x = Math.PI;   // tail
        for (const y of [0.55, 1.45]) P('cyl', 0.82, 0.1, 0.82, 0x1a1a1a, 0, y, 0, metal);
        for (const s of [-1, 1]) {   // ☢ on both sides: a black disc with three yellow gaps
          P('cyl', 0.5, 0.02, 0.5, 0x1a1a1a, s * 0.405, 1.0, 0).rotation.z = Math.PI / 2;
          for (let k = 0; k < 3; k++) { const a = k * 2 * Math.PI / 3 + Math.PI / 2; P('box', 0.03, 0.16, 0.08, 0xf0c818, s * 0.42, 1.0 + Math.sin(a) * 0.13, Math.cos(a) * 0.13); }
          P('ball', 0.1, 0.1, 0.1, 0xf0c818, s * 0.42, 1.0, 0);
        }
        P('box', 0.3, 0.2, 0.12, 0x2a2e34, 0, 1.1, 0.43, metal);                 // timer
        P('box', 0.2, 0.08, 0.02, 0xff3020, 0, 1.12, 0.5, new THREE.MeshBasicMaterial({ color: 0xff4030 }));
        const lamp = P('ball', 0.14, 0.14, 0.14, 0xff2020, 0, 2.15, 0, new THREE.MeshBasicMaterial({ color: 0xff2a2a }));
        g.userData.blink = lamp;
        g.userData.nukeBlink = true;
        break;
      }
      case 'blast': {
        // A bundle of red sticks of dynamite taped together, a detonator box
        // with a plunger, and a light that blinks faster as it counts down
        for (let i = 0; i < 6; i++) {
          const a = i * Math.PI / 3, st = P('cyl', 0.13, 0.62, 0.13, 0xc8281e, Math.cos(a) * 0.12, 0.32, Math.sin(a) * 0.12, { roughness: 0.7 });
          st.rotation.z = 0.04 * Math.cos(a);
        }
        P('cyl', 0.13, 0.62, 0.13, 0xc8281e, 0, 0.32, 0, { roughness: 0.7 });
        for (const y of [0.18, 0.46]) P('cyl', 0.41, 0.06, 0.41, 0x2a2a2a, 0, y, 0);              // tape
        P('box', 0.32, 0.22, 0.24, 0x3a3a34, 0.42, 0.11, 0.2, { metalness: 0.5, roughness: 0.5 });   // detonator
        P('cyl', 0.03, 0.22, 0.03, 0x888888, 0.42, 0.33, 0.2, { metalness: 0.8 });
        P('box', 0.16, 0.04, 0.05, 0xd8b020, 0.42, 0.45, 0.2);
        const lamp = P('ball', 0.1, 0.1, 0.1, 0xff2020, 0, 0.7, 0, new THREE.MeshBasicMaterial({ color: 0xff2a2a }));
        g.userData.blink = lamp;
        // the wire, in a loop on the ground
        for (let i = 0; i < 8; i++) { const w = P('cyl', 0.02, 0.12, 0.02, 0xd8c020, 0.18 + i * 0.03, 0.02, 0.1 + Math.sin(i) * 0.05); w.rotation.z = Math.PI / 2; }
        break;
      }
      case 'parlor': {
        // A steel shed, open at the front: milking stalls with clusters on
        // hoses, a milk pipe along the back, and a big steel bulk tank
        const W = 5, D = 3.6, H = 2.8, tin = { metalness: 0.55, roughness: 0.45, flatShading: false }, steel = { metalness: 0.85, roughness: 0.22, flatShading: false };
        P('box', W, 0.12, D, 0xa8a8a2, 0, 0.06, 0);                                       // concrete floor
        P('box', 0.12, H, D, 0x9aa6ae, -W / 2 + 0.06, H / 2, 0, tin);                       // back wall
        for (const s of [-1, 1]) P('box', W, H, 0.1, 0x9aa6ae, 0, H / 2, s * (D / 2 - 0.05), tin);
        for (let i = 0; i < 10; i++) P('box', 0.04, H - 0.1, 0.02, 0x7a868e, -W / 2 + 0.3 + i * 0.5, H / 2, -D / 2 - 0.01, tin);   // corrugations
        const roof = P('box', W + 0.4, 0.08, D + 0.5, 0x6a7680, 0, H + 0.12, 0, tin);
        roof.rotation.z = -0.08;
        for (let i = 0; i < 3; i++) {                                                     // stalls
          const z = -1.1 + i * 1.1;
          P('box', 1.8, 0.05, 0.05, 0xc8ccd0, -0.6, 1.0, z + 0.5, steel);
          P('box', 0.05, 1.0, 0.05, 0xc8ccd0, 0.3, 0.5, z + 0.5, steel);
          P('box', 0.05, 1.0, 0.05, 0xc8ccd0, -1.5, 0.5, z + 0.5, steel);
          P('cyl', 0.16, 0.2, 0.16, 0xe8ecf0, -0.4, 0.55, z, steel);                        // milking cluster
          const hose = P('cyl', 0.04, 1.6, 0.04, 0x2a2a2a, -1.0, 1.3, z); hose.rotation.z = 0.9;
        }
        P('cyl', 0.08, D - 0.3, 0.08, 0xe0e4e8, -W / 2 + 0.3, 2.0, 0, steel).rotation.x = Math.PI / 2;   // milk line
        const tank = P('cyl', 1.1, 1.5, 1.1, 0xe4e8ec, -1.7, 0.95, 1.0, steel);           // bulk tank
        tank.rotation.z = Math.PI / 2;
        P('box', 0.5, 0.5, 0.4, 0x2a6ab0, -1.95, 0.25, -1.2);                             // vacuum pump
        P('box', 0.06, 0.5, 1.6, 0x2a6ab0, W / 2 + 0.02, H + 0.5, 0);                        // sign
        P('box', 0.04, 0.34, 1.3, 0xf4f4f4, W / 2 + 0.05, H + 0.5, 0);
        break;
      }
      case 'tube':
        g.userData.tube = true;   // its pipes are drawn to fit what it joins (tubeParts)
        break;
      case 'hub': {
        // The factory control hub: a steel control house on a concrete pad,
        // windows all round, a sloped roof with a radio mast and a turning
        // amber beacon, and belt ports on every side
        const steel = { metalness: 0.6, roughness: 0.4 };
        P('box', 3, 0.25, 3, 0x9a9a94, 0, 0.12, 0);                                  // pad
        P('box', 2.7, 2.2, 2.7, 0x5c7a96, 0, 1.35, 0, steel);                        // walls
        for (let y = 0.5; y < 2.4; y += 0.35) P('box', 2.74, 0.04, 2.74, 0x4a6680, 0, y, 0, steel);   // ribs
        for (const [x, z, w, d] of [[1.37, 0, 0.04, 2.1], [-1.37, 0, 0.04, 2.1], [0, 1.37, 2.1, 0.04], [0, -1.37, 2.1, 0.04]])
          P('box', w, 0.6, d, 0x9ad8ff, x, 2.05, z, { emissive: 0x2a5a80, emissiveIntensity: 0.6, metalness: 0.2, roughness: 0.1 });   // control-room windows
        P('box', 2.9, 0.15, 2.9, 0x3a3e44, 0, 2.52, 0, steel);                       // roof
        P('box', 1.4, 0.5, 1.4, 0x5c7a96, 0, 2.85, 0, steel);                        // roof machinery
        P('cyl', 0.06, 2.2, 0.06, 0x8a8e94, 0.9, 3.6, 0.9, steel);                   // mast
        P('ball', 0.18, 0.18, 0.18, 0xff3020, 0.9, 4.75, 0.9, { emissive: 0xff2010, emissiveIntensity: 1.5 });
        P('box', 1.1, 1.6, 0.06, 0x2a2e34, 1.37, 0.9, 0, steel);                     // door (front)
        P('cyl', 0.3, 0.12, 0.3, 0x3a3e44, 0, 3.16, 0, steel);
        const beacon = P('box', 0.3, 0.22, 0.12, 0xffa020, 0, 3.32, 0, { emissive: 0xff8a10, emissiveIntensity: 1.6 });
        for (const [x, z] of [[1.4, 0.9], [-1.4, 0], [0, 1.4], [0, -1.4]]) P('box', 0.5, 0.5, 0.5, 0xe0b020, x * 0.98, 2.2, z * 0.98, steel);   // belt ports
        g.userData.beacon = beacon;
        break;
      }
      case 'silo': {
        // A tall corrugated steel grain silo with a domed top, a ladder, and an
        // auger chute down to a hopper
        const steel = { metalness: 0.7, roughness: 0.35, flatShading: false };
        P('cyl', 2.7, 0.3, 2.7, 0x9a9a94, 0, 0.15, 0);                                     // concrete base
        P('cyl', 2.5, 8, 2.5, 0xc4ccd2, 0, 4.3, 0, steel);
        for (let y = 0.9; y < 8.2; y += 0.55) P('cyl', 2.54, 0.06, 2.54, 0xa8b0b8, 0, y, 0, steel);   // ribs
        P('cone', 2.6, 1.3, 2.6, 0xb8c0c8, 0, 8.95, 0, steel);
        P('cyl', 0.4, 0.3, 0.4, 0x8a929a, 0, 9.7, 0, steel);
        for (const s of [-1, 1]) P('box', 0.05, 8.6, 0.05, 0x5a6066, 1.32, 4.4, s * 0.22, steel);   // ladder
        for (let y = 0.6; y < 8.8; y += 0.4) P('box', 0.04, 0.04, 0.46, 0x5a6066, 1.32, y, 0, steel);
        const chute = P('cyl', 0.22, 3.6, 0.22, 0xd8a020, 1.3, 2.4, -0.9, steel);           // auger
        chute.rotation.x = -0.5;
        P('cone', 0.9, 0.8, 0.9, 0xd8a020, 1.3, 0.75, -1.65, steel).rotation.x = Math.PI;   // hopper
        break;
      }
      case 'depot': {
        // A loading dock with shipping containers, and the freight truck
        // (it drives off with your goods: see render)
        const W = 6.5, D = 4, steel = { metalness: 0.5, roughness: 0.5, flatShading: false };
        P('box', W, 0.1, D, 0x8a8a86, 0, 0.05, 0);                                         // concrete
        P('box', 2.2, 1.1, D, 0x9a9a94, -W / 2 + 1.1, 0.55, 0);                             // loading dock
        P('box', 0.15, 0.25, D, 0x2a2a2a, -W / 2 + 2.25, 0.95, 0);                          // bumper
        const crate = (x, y, z, c) => {
          P('box', 2.4, 1.2, 1.15, c, x, y, z, steel);
          for (let i = 0; i < 9; i++) P('box', 0.03, 1.1, 1.17, c, x - 1.1 + i * 0.275, y, z, steel);   // ridges
          P('box', 0.04, 1.1, 1.0, 0x3a3a3a, x + 1.21, y, z);                                 // doors
        };
        crate(-W / 2 + 1.1, 1.72, -1.1, 0x2a6ab0); crate(-W / 2 + 1.1, 1.72, 0.2, 0xc8501e); crate(-W / 2 + 1.1, 2.92, -0.45, 0x3a8a4a);
        // The truck: a red cab and a long box trailer, facing out (+x)
        const truck = new THREE.Group();
        g.add(truck);
        const T = (...a) => this.part(truck, ...a);
        T('box', 3.4, 1.5, 1.6, 0xe4e4e0, -0.8, 1.45, 0, steel);                           // trailer box
        T('box', 3.5, 0.15, 1.5, 0x2a2a2a, -0.8, 0.62, 0);                                 // chassis
        T('box', 1.2, 1.3, 1.6, 0xc8281e, 1.6, 1.25, 0, { metalness: 0.4, roughness: 0.25, flatShading: false });   // cab
        T('box', 0.05, 0.55, 1.4, 0x1a2a3a, 2.21, 1.55, 0, { metalness: 0.2, roughness: 0.05 });   // windscreen
        T('box', 0.1, 0.25, 1.5, 0x888888, 2.24, 0.75, 0, { metalness: 0.8 });              // bumper
        for (const x of [-2.0, -1.4, 1.6]) for (const z of [-0.72, 0.72]) T('cyl', 0.62, 0.3, 0.62, 0x1a1a1a, x, 0.32, z).rotation.x = Math.PI / 2;
        truck.position.set(0.9, 0, 0.6);
        g.userData.truck = truck;
        break;
      }
      case 'bigdrill': {
        // An oil derrick: a tall tapering steel lattice tower over the shaft,
        // a crown block of pulleys on top, the traveling block hanging in it,
        // the drawworks winch and mud tanks beside it, and the lift cage on
        // its cable (it rides down the shaft: see render)
        const steel = { metalness: 0.6, roughness: 0.4, flatShading: false }, red = 0xc83a22, grey = 0x8a9098;
        const beam = (a, b, t, color, parent = g) => {
          const d = new THREE.Vector3().subVectors(b, a), m = new THREE.Mesh(UNIT.box, this.mat(color, steel));
          m.scale.set(t, d.length(), t);
          m.position.copy(a).addScaledVector(d, 0.5);
          m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
          m.castShadow = true;
          parent.add(m);
          return m;
        };
        const V = (x, y, z) => new THREE.Vector3(x, y, z);
        const HT = 19, B = 1.85, Tp = 0.55;
        const at = (sx, sz, y) => { const k = B + (Tp - B) * (y / HT); return V(sx * k, y, sz * k); };
        // The drill floor: steel decking round the hole, and a collar on the shaft
        for (const [x, z, w, d] of [[0, 1.82, 4, 0.36], [0, -1.82, 4, 0.36], [1.82, 0, 0.36, 3.3], [-1.82, 0, 0.36, 3.3]]) P('box', w, 0.3, d, 0x6a6e74, x, 0.15, z, steel);
        const collar = new THREE.Mesh(new THREE.CylinderGeometry(BORE_R + 0.08, BORE_R + 0.08, 0.6, 28, 1, true), this.mat(0x5a5e66, { ...steel, side: THREE.DoubleSide }));
        collar.position.y = 0.05; g.add(collar);
        // Legs, girts and cross-braces up all four faces
        const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
        for (const [sx, sz] of corners) beam(at(sx, sz, 0.3), at(sx, sz, HT), 0.16, red);
        for (let y = 2.4, n = 0; y < HT; y += 2.4, n++) {
          for (let k = 0; k < 4; k++) {
            const [ax, az] = corners[k], [bx, bz] = corners[(k + 1) % 4];
            beam(at(ax, az, y), at(bx, bz, y), 0.08, red);
            beam(at(ax, az, y - 2.4), at(bx, bz, y), 0.05, grey);   // X-braces
            beam(at(bx, bz, y - 2.4), at(ax, az, y), 0.05, grey);
          }
        }
        // Crown block, the monkey board (a little platform up the tower), and the sign
        P('box', 1.6, 0.45, 1.6, 0x4a4e56, 0, HT + 0.2, 0, steel);
        for (const z of [-0.4, 0, 0.4]) P('cyl', 0.55, 0.18, 0.55, 0xd0b030, 0, HT + 0.5, z, steel).rotation.x = Math.PI / 2;
        P('box', 1.9, 0.08, 0.6, 0x6a6e74, 0.75, 13, 0, steel);
        P('box', 0.06, 0.8, 1.6, 0x1a3a7a, at(1, 1, 7).x + 0.02, 7, 0);
        P('box', 0.04, 0.55, 1.3, 0xf2d040, at(1, 1, 7).x + 0.05, 7, 0);
        // Drawworks (the big winch) and its engine, and the mud tanks
        P('box', 1.2, 1.1, 2.4, 0x2e5a8a, -2.6, 0.55, 0, steel);
        P('cyl', 0.9, 1.9, 0.9, 0x3a3e44, -2.55, 1.35, 0, steel).rotation.x = Math.PI / 2;
        P('box', 3.4, 1.3, 1.1, 0x8a8e94, 0, 0.65, -2.55, steel);
        for (const x of [-1.1, 0, 1.1]) P('cyl', 0.3, 0.3, 0.3, 0x3a3e44, x, 1.45, -2.55, steel);
        // The lift cage, and its cable up to the crown block
        const cage = new THREE.Group();
        g.add(cage);
        const C = (...a) => this.part(cage, ...a);
        C('box', 1.6, 0.1, 1.6, 0x4a4e56, 0, 0.05, 0, steel);                         // floor
        C('box', 1.6, 0.1, 1.6, 0x4a4e56, 0, 2.45, 0, steel);                         // roof
        for (const [x, z] of [[-0.75, -0.75], [0.75, -0.75], [0.75, 0.75], [-0.75, 0.75]]) C('box', 0.08, 2.4, 0.08, 0xe0b020, x, 1.25, z, steel);
        for (const y of [0.55, 1.1]) for (const [x, z, w, d] of [[0, -0.76, 1.5, 0.04], [0, 0.76, 1.5, 0.04], [-0.76, 0, 0.04, 1.5]]) C('box', w, 0.05, d, 0xe0b020, x, y, z, steel);
        C('box', 0.24, 0.14, 0.24, 0xffffff, 0, 2.35, 0, new THREE.MeshBasicMaterial({ color: 0xfff4d8 }));   // its lamp
        const cable = new THREE.Mesh(UNIT.cyl, this.mat(0x2a2a2a));
        cable.scale.set(0.05, 1, 0.05);
        g.add(cable);
        Object.assign(g.userData, { cage, cable, rig: true, top: HT });
        break;
      }
      case 'smelter': {
        // A brick furnace with a tall chimney and a glowing mouth, a crucible
        // and a heap of coal
        const brick = { roughness: 0.95 };
        P('box', 2.2, 1.6, 2.2, 0x8a3a2a, 0, 0.8, 0, brick);
        for (let y = 0.2; y < 1.6; y += 0.2) P('box', 2.24, 0.02, 2.24, 0x6a2a1e, 0, y, 0);   // mortar lines
        P('cone', 2.3, 1.2, 2.3, 0x7a3426, 0, 2.2, 0, brick);
        P('cyl', 0.6, 4.2, 0.6, 0x6a2e22, 0, 4.4, 0, brick);
        P('cyl', 0.7, 0.2, 0.7, 0x3a3a3a, 0, 6.5, 0);
        P('box', 0.1, 0.7, 0.8, 0xff7a20, 1.1, 0.6, 0, new THREE.MeshBasicMaterial({ color: 0xff8a30 }));   // the fire
        P('cyl', 0.45, 0.45, 0.45, 0x4a4a4a, 1.55, 0.25, 0.7, { metalness: 0.6 });          // crucible
        P('cyl', 0.36, 0.05, 0.36, 0xffa040, 1.55, 0.46, 0.7, new THREE.MeshBasicMaterial({ color: 0xffb050 }));
        for (let i = 0; i < 7; i++) P('ball', 0.3, 0.22, 0.3, 0x1a1816, 1.3 + (i % 3) * 0.2, 0.1 + Math.floor(i / 3) * 0.12, -0.7 + (i % 2) * 0.15);   // coal heap
        g.userData.smoke = [0, 1, 2].map(() => { const s = P('ball', 0.6, 0.6, 0.6, 0x8a8a8a, 0, 7, 0, new THREE.MeshBasicMaterial({ color: 0x9a9a9a, transparent: true, opacity: 0.4, depthWrite: false })); s.castShadow = false; return s; });
        break;
      }
      case 'refinery': {
        // Steel tanks and pipes, a small furnace, and gold bars stacked up as it makes them
        const steel = { metalness: 0.85, roughness: 0.25, flatShading: false };
        for (const [x, z, h] of [[-0.8, -0.6, 2.6], [-0.8, 0.6, 2.0]]) { P('cyl', 0.9, h, 0.9, 0xd0d6dc, x, h / 2, z, steel); P('ball', 0.9, 0.5, 0.9, 0xd0d6dc, x, h, z, steel); }
        P('cyl', 0.12, 1.6, 0.12, 0xb07030, -0.2, 2.0, 0, steel).rotation.z = Math.PI / 2;
        P('cyl', 0.12, 1.8, 0.12, 0xb07030, 0.6, 1.1, -0.6, steel);
        P('box', 1.1, 1.1, 1.1, 0x5a5e66, 0.8, 0.55, 0.3, { metalness: 0.5, roughness: 0.5 });   // furnace
        P('box', 0.05, 0.4, 0.6, 0xffa030, 1.36, 0.5, 0.3, new THREE.MeshBasicMaterial({ color: 0xffb040 }));
        P('cyl', 0.25, 2.2, 0.25, 0x5a5e66, 0.8, 2.2, 0.3);
        P('box', 0.9, 0.08, 0.7, 0x7a4e2a, 1.0, 0.04, -0.75);                                // pallet
        g.userData.bars = [];
        for (let i = 0; i < 4; i++) g.userData.bars.push(P('box', 0.36, 0.12, 0.18, 0xf2c030, 0.82 + (i % 2) * 0.38, 0.14 + Math.floor(i / 2) * 0.13, -0.75, { metalness: 1, roughness: 0.18, flatShading: false }));
        break;
      }
      case 'wiremill': {
        // A green machine drawing copper wire off big spools that turn
        const paint = { metalness: 0.35, roughness: 0.4, flatShading: false };
        P('box', 2.3, 0.8, 1.3, 0x2e6a4a, 0, 0.4, 0, paint);
        P('box', 0.8, 0.6, 0.9, 0x2e6a4a, 0.5, 1.1, 0, paint);
        P('box', 0.3, 0.2, 0.3, 0xe0c020, 0.5, 1.5, 0);                                     // warning light
        g.userData.spools = [];
        for (const x of [-0.7, -0.1]) {
          const sp = new THREE.Group(); sp.position.set(x, 1.1, 0); g.add(sp);
          this.part(sp, 'cyl', 0.8, 0.12, 0.8, 0x5a5a5a, 0, 0, -0.32, { metalness: 0.7 }).rotation.x = Math.PI / 2;
          this.part(sp, 'cyl', 0.8, 0.12, 0.8, 0x5a5a5a, 0, 0, 0.32, { metalness: 0.7 }).rotation.x = Math.PI / 2;
          this.part(sp, 'cyl', 0.6, 0.55, 0.6, 0xc8642a, 0, 0, 0, { metalness: 0.8, roughness: 0.3, flatShading: false }).rotation.x = Math.PI / 2;
          g.userData.spools.push(sp);
        }
        for (let i = 0; i < 3; i++) P('cyl', 0.34, 0.1, 0.34, 0xc8642a, 0.9, 0.85 + i * 0.1, 0.4, { metalness: 0.8, roughness: 0.3 });   // coils made
        break;
      }
      case 'flood': {
        // A steel mast on a concrete footing with a little generator, and a
        // frame of six lamps up top tipped down towards the front (+x)
        const steel = { metalness: 0.75, roughness: 0.35, flatShading: false };
        P('box', 1.2, 0.35, 1.2, 0x9a9a94, 0, 0.17, 0);
        P('box', 0.7, 0.55, 0.5, 0xe0b020, -0.1, 0.62, 0.25, { metalness: 0.3, roughness: 0.4 });   // generator
        P('cyl', 0.08, 0.3, 0.08, 0x3a3a3a, -0.25, 1.0, 0.3);                                         // its exhaust
        for (const [x, z] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]]) {
          const leg = P('box', 0.07, 8.4, 0.07, 0x8a9098, x * 0.55, 4.4, z * 0.55, steel);
          leg.rotation.set(z * 0.035, 0, -x * 0.035);
        }
        for (let y = 1.2; y < 8.3; y += 0.9) P('box', 0.38, 0.04, 0.38, 0x8a9098, 0, y, 0, steel);   // rungs
        const head = new THREE.Group();
        head.position.set(0.15, 8.6, 0);
        head.rotation.z = -0.55;                     // tipped down to light the ground ahead
        g.add(head);
        const H = (...a) => this.part(head, ...a);
        H('box', 0.12, 1.2, 2.1, 0x5a6068, 0, 0, 0, steel);                                          // frame
        for (const y of [-0.38, 0.38]) for (const z of [-0.68, 0, 0.68]) {
          H('box', 0.3, 0.6, 0.6, 0x3a3e44, 0.18, y, z, steel);                                     // lamp housing
          H('box', 0.04, 0.48, 0.48, 0xffffff, 0.34, y, z, this.floodFace);                          // the glass
        }
        // Its beam, and the pool of light where it lands (only after dark)
        const beamLen = Math.hypot(FLOOD_AT - 0.3, 8.6);
        const beam = new THREE.Mesh(new THREE.ConeGeometry(4.2, beamLen, 24, 1, true).translate(0, -beamLen / 2, 0), this.floodBeam);
        beam.position.set(0.3, 8.6, 0);
        beam.rotation.z = Math.atan2(FLOOD_AT - 0.3, 8.6);   // apex at the lamps, opening down towards the ground ahead
        beam.visible = false;
        g.add(beam);
        const pool = new THREE.Mesh(new THREE.CircleGeometry(7.5, 32).rotateX(-Math.PI / 2), this.floodPool);
        pool.position.set(FLOOD_AT, 0.06, 0);
        pool.scale.set(1.25, 1, 1);
        pool.visible = false;
        g.add(pool);
        Object.assign(g.userData, { beam, pool, flood: true });
        break;
      }
      case 'drill': {
        const steel = { metalness: 0.7, roughness: 0.38, flatShading: false }, paint = { metalness: 0.3, roughness: 0.45, flatShading: false };
        P('box', 1.6, 0.18, 1.6, 0x55585e, 0, 0.09, 0, steel);                    // steel base plate
        P('cyl', 0.62, 0.03, 0.62, 0x1a1410, 0, 0.19, 0);                         // the hole it's drilling
        for (const x of [-0.62, 0.62]) for (const z of [-0.62, 0.62]) {           // derrick legs, leaning in
          const l = P('box', 0.1, 2.7, 0.1, 0xe8b020, x * 0.8, 1.45, z * 0.8, paint);
          l.rotation.set(z * 0.12, 0, -x * 0.12);
        }
        for (const y of [0.9, 1.8]) for (const [a, b, w, d] of [[0, 0.5, 1.0, 0.07], [0, -0.5, 1.0, 0.07], [0.5, 0, 0.07, 1.0], [-0.5, 0, 0.07, 1.0]]) {
          const k = 1 - (y - 0.9) * 0.18;
          P('box', w * k + 0.05, 0.07, d * k + 0.05, 0xe8b020, a * k, y, b * k, paint);   // cross braces
        }
        P('box', 0.7, 0.2, 0.7, 0xe8b020, 0, 2.85, 0, paint);                     // crown block
        const motor = P('box', 0.55, 0.45, 0.5, 0x3a4048, -0.45, 0.45, 0.45, steel);   // engine with a stack
        motor.rotation.y = 0.3;
        P('cyl', 0.1, 0.5, 0.1, 0x2a2a2e, -0.55, 0.9, 0.5, steel);
        P('box', 0.3, 0.2, 0.05, 0xff3a2a, -0.42, 0.55, 0.71, new THREE.MeshBasicMaterial({ color: 0xff5040 }));   // warning light
        // The spinning part: a shaft and a spiral bit going into the ground
        const spin = new THREE.Group();
        g.add(spin);
        const S = (...a) => this.part(spin, ...a);
        S('cyl', 0.16, 2.5, 0.16, 0xb8bcc4, 0, 1.45, 0, steel);
        S('cyl', 0.34, 0.3, 0.34, 0x6a6e76, 0, 2.55, 0, steel);
        for (let i = 0; i < 6; i++) { const f = S('box', 0.5, 0.05, 0.12, 0xd0d4dc, 0, 0.3 + i * 0.12, 0, steel); f.rotation.y = i * 1.05; }
        S('cone', 0.22, 0.4, 0.22, 0xd0d4dc, 0, 0.1, 0, steel).rotation.x = Math.PI;
        g.userData.spin = spin;
        // An ore cart beside it
        P('box', 0.5, 0.32, 0.4, 0x6a4a30, 0.55, 0.36, -0.55);
        for (const x of [0.4, 0.7]) for (const z of [-0.75, -0.35]) P('cyl', 0.14, 0.05, 0.14, 0x2a2a2a, x, 0.25, z).rotation.x = Math.PI / 2;
        g.userData.ore = [0, 1, 2].map((i) => P('ball', 0.16, 0.13, 0.16, 0x2a2a2a, 0.47 + i * 0.09, 0.55, -0.55 + (i % 2) * 0.08));
        break;
      }
      case 'stall': {
        const stripes = [0xd83a3a, 0xf4f0e8];
        P('box', 1.1, 0.95, 2.3, 0xa8743e, 0.1, 0.48, 0);                          // counter
        P('box', 1.2, 0.06, 2.4, 0x7a4e2a, 0.1, 0.98, 0);                          // counter top
        for (const x of [-0.55, 0.62]) for (const z of [-1.12, 1.12]) P('box', 0.09, 2.3, 0.09, 0x7a4e2a, x, 1.15, z);   // posts
        for (let i = 0; i < 8; i++) {                                              // striped awning
          const a = P('box', 1.5, 0.05, 0.31, stripes[i % 2], 0.25, 2.3, -1.08 + i * 0.31);
          a.rotation.z = -0.28;
        }
        for (let i = 0; i < 8; i++) P('box', 0.05, 0.18, 0.31, stripes[i % 2], 0.98, 2.05, -1.08 + i * 0.31);   // its flap
        // Crates of goods on the counter (they show what you've got to sell)
        g.userData.goods = [];
        for (let i = 0; i < 4; i++) {
          const z = -0.85 + i * 0.57;
          P('box', 0.5, 0.18, 0.45, 0xc89a5a, 0.2, 1.1, z);
          const pile = P('ball', 0.4, 0.16, 0.36, [0xe8c050, 0xf08a30, 0xf4f0e0, 0x9a6ad8][i], 0.2, 1.2, z);
          g.userData.goods.push(pile);
        }
        P('box', 0.06, 0.5, 1.4, 0x2a6a3a, 0.65, 2.65, 0);                          // the sign
        const coin = new THREE.Sprite(this.icon('coinsign'));
        coin.position.set(0.72, 2.65, 0); coin.scale.set(0.55, 0.55, 1);
        g.add(coin);
        P('box', 0.3, 0.22, 0.3, 0xd8b040, -0.2, 1.12, 0.95, { metalness: 0.8, roughness: 0.3 });   // cash box
        break;
      }
      case 'robot': {
        const shell = { metalness: 0.35, roughness: 0.3, flatShading: false }, metal = { metalness: 0.8, roughness: 0.3, flatShading: false };
        const body = new THREE.Group();
        g.add(body);
        const B = (...a) => this.part(body, ...a);
        B('ball', 0.62, 0.55, 0.62, 0xf2f4f6, 0, 0.75, 0, shell);                // round body
        B('cyl', 0.64, 0.08, 0.64, 0x3a8ad8, 0, 0.75, 0, shell);                 // blue band
        B('ball', 0.46, 0.4, 0.46, 0xf2f4f6, 0, 1.18, 0, shell);                 // head
        B('box', 0.12, 0.16, 0.34, 0x10141a, 0.2, 1.2, 0, metal);                // visor
        for (const z of [-0.08, 0.08]) B('ball', 0.07, 0.07, 0.07, 0x60e8ff, 0.27, 1.21, z, new THREE.MeshBasicMaterial({ color: 0x70f0ff }));   // eyes
        B('cyl', 0.03, 0.18, 0.03, 0x888c94, 0, 1.45, 0, metal);                // propeller mast
        const prop = new THREE.Group();
        prop.position.set(0, 1.55, 0);
        body.add(prop);
        for (const r of [0, Math.PI / 2]) { const b = this.part(prop, 'box', 0.9, 0.02, 0.09, 0x3a8ad8, 0, 0, 0, shell); b.rotation.y = r; }
        for (const z of [-1, 1]) {                                               // arms holding a basket
          const arm = B('cyl', 0.07, 0.42, 0.07, 0xb8bcc4, 0.2, 0.7, z * 0.3, metal);
          arm.rotation.z = Math.PI / 2.6;
        }
        B('cyl', 0.38, 0.2, 0.38, 0xb07a40, 0.4, 0.55, 0);                      // basket
        B('cone', 0.24, 0.16, 0.24, 0x60e8ff, 0, 0.42, 0, new THREE.MeshBasicMaterial({ color: 0x80f0ff, transparent: true, opacity: 0.7 }));   // hover glow
        body.position.y = 0.3;
        g.userData.robot = { body, prop };
        break;
      }
      case 'worker': {
        // A Work Robot: a sturdy orange robot in a hard hat, with a glowing
        // visor, working arms, and a jetpack for flying off to town
        const shell = { metalness: 0.4, roughness: 0.35, flatShading: false }, metal = { metalness: 0.8, roughness: 0.3, flatShading: false };
        const body = new THREE.Group();
        g.add(body);
        const B = (...a) => this.part(body, ...a);
        B('box', 0.46, 0.58, 0.6, 0xe88a20, 0, 1.05, 0, shell);                  // chest
        B('box', 0.2, 0.22, 0.3, 0x2a2e34, 0.24, 1.1, 0, metal);                 // chest panel
        B('ball', 0.06, 0.06, 0.06, 0x50ff70, 0.35, 1.15, -0.07, new THREE.MeshBasicMaterial({ color: 0x60ff80 }));
        B('box', 0.48, 0.12, 0.62, 0x2a2e34, 0, 0.72, 0, metal);                 // belt
        B('box', 0.38, 0.34, 0.4, 0xdadee2, 0, 1.53, 0, shell);                  // head
        B('box', 0.06, 0.12, 0.32, 0x40e0ff, 0.2, 1.55, 0, new THREE.MeshBasicMaterial({ color: 0x60e8ff }));   // visor
        B('cyl', 0.5, 0.07, 0.5, 0xf0c020, 0, 1.72, 0, shell);                   // hard hat brim
        B('ball', 0.42, 0.3, 0.42, 0xf0c020, 0, 1.75, 0, shell);                 // hard hat
        const legs = [], arms = [], flames = [];
        for (const z of [-0.15, 0.15]) {
          const leg = new THREE.Group(); leg.position.set(0, 0.68, z); body.add(leg);
          this.part(leg, 'box', 0.18, 0.5, 0.18, 0x5a6068, 0, -0.25, 0, metal);
          this.part(leg, 'box', 0.28, 0.1, 0.2, 0x2a2e34, 0.04, -0.52, 0, metal);   // foot
          legs.push(leg);
          const arm = new THREE.Group(); arm.position.set(0, 1.28, z * 2.3); body.add(arm);
          this.part(arm, 'box', 0.14, 0.5, 0.14, 0x5a6068, 0, -0.25, 0, metal);
          this.part(arm, 'box', 0.18, 0.12, 0.18, 0xe88a20, 0, -0.52, 0, shell);   // hand
          arms.push(arm);
          B('cyl', 0.14, 0.42, 0.14, 0x8a8e94, -0.36, 1.08, z, metal);            // jetpack
          const f = B('cone', 0.12, 0.34, 0.12, 0xffa030, -0.36, 0.7, z, new THREE.MeshBasicMaterial({ color: 0xffb040, transparent: true, opacity: 0.85 }));
          f.rotation.z = Math.PI;
          flames.push(f);
        }
        g.userData.worker = { body, legs, arms, flames };
        break;
      }
      case 'warbot': {
        // A Battle Robot: a big blue-and-steel armored robot with a laser
        // cannon for a right arm, a rocket pod on its shoulder, a red visor
        // and a jetpack
        const shell = { metalness: 0.55, roughness: 0.3, flatShading: false }, metal = { metalness: 0.85, roughness: 0.28, flatShading: false };
        const glow = (c) => new THREE.MeshBasicMaterial({ color: c });
        const body = new THREE.Group();
        g.add(body);
        g.scale.setScalar(1.25);
        const B = (...a) => this.part(body, ...a);
        B('box', 0.6, 0.7, 0.8, 0x2a5ab0, 0, 1.15, 0, shell);                    // armored chest
        B('box', 0.12, 0.42, 0.5, 0x1a3a7a, 0.31, 1.18, 0, shell);               // chest plate
        B('ball', 0.1, 0.1, 0.1, 0x60e8ff, 0.37, 1.22, 0, glow(0x80f0ff));        // power core
        B('box', 0.62, 0.16, 0.84, 0x30343a, 0, 0.76, 0, metal);                 // hips
        B('box', 0.42, 0.36, 0.44, 0x8a929c, 0.02, 1.68, 0, metal);              // head
        B('box', 0.06, 0.1, 0.36, 0xff3030, 0.24, 1.7, 0, glow(0xff4030));       // red visor
        B('cyl', 0.03, 0.3, 0.03, 0x30343a, -0.12, 1.98, 0.14, metal);           // antenna
        B('ball', 0.06, 0.06, 0.06, 0xff3030, -0.12, 2.14, 0.14, glow(0xff5040));
        for (const z of [-0.48, 0.48]) B('box', 0.44, 0.22, 0.3, 0x2a5ab0, 0, 1.5, z, shell);   // shoulder pads
        // Rocket pod on the left shoulder: a box of 4 tubes
        const pod = B('box', 0.5, 0.32, 0.32, 0x4a5a3a, -0.02, 1.8, -0.5, metal);
        for (const [y, z] of [[1.73, -0.57], [1.73, -0.43], [1.87, -0.57], [1.87, -0.43]]) B('cyl', 0.05, 0.06, 0.05, 0x111111, 0.26, y, z, metal).rotation.z = Math.PI / 2;
        const legs = [], arms = [], flames = [];
        for (const z of [-0.2, 0.2]) {
          const leg = new THREE.Group(); leg.position.set(0, 0.72, z); body.add(leg);
          this.part(leg, 'box', 0.24, 0.42, 0.24, 0x2a5ab0, 0, -0.2, 0, shell);
          this.part(leg, 'box', 0.18, 0.3, 0.18, 0x5a6068, 0, -0.45, 0, metal);
          this.part(leg, 'box', 0.4, 0.12, 0.28, 0x30343a, 0.06, -0.64, 0, metal);   // boot
          legs.push(leg);
          B('cyl', 0.16, 0.5, 0.16, 0x6a7078, -0.44, 1.15, z * 0.9, metal);       // jetpack
          const f = B('cone', 0.14, 0.42, 0.14, 0x40a0ff, -0.44, 0.7, z * 0.9, new THREE.MeshBasicMaterial({ color: 0x60c0ff, transparent: true, opacity: 0.85 }));
          f.rotation.z = Math.PI;
          flames.push(f);
        }
        // Left arm: a fist. Right arm: the laser cannon (aims at what it shoots)
        const armL = new THREE.Group(); armL.position.set(0, 1.45, -0.5); body.add(armL);
        this.part(armL, 'box', 0.18, 0.55, 0.18, 0x5a6068, 0, -0.28, 0, metal);
        this.part(armL, 'box', 0.24, 0.2, 0.24, 0x2a5ab0, 0, -0.6, 0, shell);
        arms.push(armL);
        const gun = new THREE.Group(); gun.position.set(0, 1.45, 0.5); body.add(gun);
        this.part(gun, 'box', 0.22, 0.4, 0.22, 0x5a6068, 0, -0.2, 0, metal);
        this.part(gun, 'box', 0.7, 0.22, 0.22, 0x30343a, 0.3, -0.38, 0, metal);   // cannon
        this.part(gun, 'cyl', 0.07, 0.3, 0.07, 0x111111, 0.75, -0.38, 0, metal).rotation.z = Math.PI / 2;
        const muzzle = this.part(gun, 'ball', 0.14, 0.14, 0.14, 0xff4040, 0.92, -0.38, 0, new THREE.MeshBasicMaterial({ color: 0xff6040, transparent: true, opacity: 0.9 }));
        // Health bar over its head
        // (sprites, so it always faces you)
        const bar = new THREE.Group(); bar.position.y = 2.45; g.add(bar);
        const barBg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x220000, depthTest: false }));
        const barFill = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x40ff60, depthTest: false }));
        barBg.scale.set(1.1, 0.12, 1); barFill.scale.set(1, 0.08, 1);
        barBg.renderOrder = 5; barFill.renderOrder = 6;
        bar.add(barBg, barFill);
        g.userData.warbot = { body, legs, arms, flames, gun, muzzle, pod, bar, barFill };
        break;
      }
      // Furniture (inside the house)
      case 'sofa':
        P('box', 2, 0.42, 0.85, 0x3a6ab0, 0, 0.3, 0.02);                             // seat
        P('box', 2, 0.55, 0.22, 0x325c9a, 0, 0.72, -0.33);                           // back
        for (const x of [-0.92, 0.92]) P('box', 0.18, 0.62, 0.85, 0x325c9a, x, 0.4, 0.02);   // arms
        for (const x of [-0.5, 0.5]) P('box', 0.9, 0.14, 0.6, 0x4a7ac8, x, 0.57, 0.08);    // cushions
        break;
      case 'armchair':
        P('box', 0.85, 0.42, 0.85, 0xc05a3a, 0, 0.3, 0);
        P('box', 0.2, 0.6, 0.85, 0xa84a2e, -0.33, 0.75, 0);
        for (const z of [-0.36, 0.36]) P('box', 0.85, 0.55, 0.14, 0xa84a2e, 0, 0.4, z);
        P('box', 0.6, 0.12, 0.6, 0xd86a48, 0.05, 0.56, 0);
        break;
      case 'dtable':
        P('box', 1.4, 0.08, 0.9, 0xb07a48, 0, 0.76, 0);
        for (const x of [-0.6, 0.6]) for (const z of [-0.36, 0.36]) P('box', 0.08, 0.74, 0.08, 0x7a4e2a, x, 0.37, z);
        P('cyl', 0.24, 0.02, 0.24, 0xffffff, -0.35, 0.81, 0); P('cyl', 0.24, 0.02, 0.24, 0xffffff, 0.35, 0.81, 0);   // plates
        P('cyl', 0.12, 0.22, 0.12, 0xff6a6a, 0, 0.91, 0);                                                         // a vase
        break;
      case 'chair':
        P('box', 0.5, 0.06, 0.5, 0xd8a060, 0, 0.46, 0);
        for (const x of [-0.21, 0.21]) for (const z of [-0.21, 0.21]) P('box', 0.05, 0.45, 0.05, 0x9a6438, x, 0.22, z);
        P('box', 0.05, 0.5, 0.5, 0xd8a060, -0.23, 0.74, 0);
        break;
      case 'shelf': {
        const colors = [0xd04040, 0x3a8ad0, 0x40a050, 0xe0b030, 0x8a4ac0, 0xe07a30];
        P('box', 1.4, 1.9, 0.08, 0x7a4e2a, 0, 0.95, -0.19);
        for (const x of [-0.68, 0.68]) P('box', 0.06, 1.9, 0.45, 0x8a5a32, x, 0.95, 0);
        for (const y of [0.05, 0.6, 1.15, 1.7]) P('box', 1.4, 0.05, 0.45, 0x8a5a32, 0, y, 0);
        for (const y of [0.08, 0.63, 1.18]) for (let i = 0; i < 9; i++) P('box', 0.1, 0.3 + ((i * 7 + y * 10) % 3) * 0.06, 0.3, colors[(i + y * 10) % 6 | 0], -0.55 + i * 0.135, y + 0.2, 0.02);
        break;
      }
      case 'tv':
        P('box', 1.2, 0.45, 0.45, 0x5a3a24, 0, 0.23, 0);                               // stand
        P('box', 1.1, 0.65, 0.06, 0x1a1a1e, 0, 0.85, -0.05);                           // screen
        P('box', 1.0, 0.56, 0.02, 0x3a7ad8, 0, 0.85, -0.01, new THREE.MeshBasicMaterial({ color: 0x5a9ae8 }));   // the picture
        break;
      case 'lamp':
        P('cyl', 0.34, 0.05, 0.34, 0x3a3a3a, 0, 0.03, 0);
        P('cyl', 0.04, 1.45, 0.04, 0x3a3a3a, 0, 0.75, 0);
        P('cone', 0.42, 0.34, 0.42, 0xffe8a0, 0, 1.55, 0, new THREE.MeshBasicMaterial({ color: 0xfff0b0 }));
        break;
      case 'plant':
        P('cyl', 0.36, 0.36, 0.36, 0xc0603a, 0, 0.18, 0);
        for (let i = 0; i < 5; i++) { const l = P('cone', 0.16, 0.6, 0.16, 0x3aa048, Math.cos(i * 1.26) * 0.1, 0.62, Math.sin(i * 1.26) * 0.1); l.rotation.set(Math.sin(i * 1.26) * 0.5, 0, -Math.cos(i * 1.26) * 0.5); }
        break;
      case 'bed':
        P('box', 1.2, 0.3, 2.1, 0x8a5a32, 0, 0.2, 0);                                // frame
        P('box', 1.1, 0.18, 2.0, 0xf4f0e8, 0, 0.42, 0.02);                            // mattress
        P('box', 1.12, 0.08, 1.3, 0x3a7ad0, 0, 0.54, 0.35);                           // blanket
        P('box', 0.7, 0.12, 0.35, 0xffffff, 0, 0.56, -0.72);                          // pillow
        P('box', 1.2, 0.85, 0.1, 0x7a4e2a, 0, 0.45, -1.02);                           // headboard
        break;
      case 'rug2':
        P('box', 2, 0.02, 1.4, 0x3a6ad0, 0, 0.011, 0);
        P('box', 1.6, 0.022, 1.0, 0x7aa8f0, 0, 0.012, 0);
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
      x.fillText(kind === 'coinsign' ? '🪙' : GOODS[kind].icon, 48, 52);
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
    r.nets();   // (works out which tubes join what, if anything changed)
    this.buildBorder();
    this.buildBelts();
    this.moveBelts(t);
    const seen = new Set(), floods = [], rigs = [];
    for (const th of [...r.things, ...r.animals]) {
      seen.add(th.id);
      let m = this.meshes.get(th.id);
      if (!m) {
        const group = this.model(th.type);
        const sprite = new THREE.Sprite(this.icon(BUILDS[th.type].makes || 'wheat'));
        sprite.scale.setScalar(0.7);
        sprite.visible = false;
        group.add(sprite);
        group.position.set(th.x, LAND_Y + (th.under ? UNDER - this.w.tunnels.lowAt(th.x, th.z) : 0), th.z);   // (built in your tunnels: down there)
        if (th.rot != null) group.rotation.y = th.rot * Math.PI / 2;
        this.scene.add(group);
        m = { group, sprite, top: { nuke: 2.6, cow: 2, chicken: 1, drill: 3.4, bigdrill: 20.5, smelter: 3.2, silo: 2.5, parlor: 3.6, refinery: 3.3, wiremill: 2 }[th.type] || (BUILDS[th.type].crop ? 1.3 : 1.8) };
        this.meshes.set(th.id, m);
      }
      const def = BUILDS[th.type];
      // Things up top sit on the ground, even down in your open-pit mine
      if (!def.animal && !th.under) m.group.position.y = LAND_Y - this.w.tunnels.pitDepthAt(th.x, th.z);
      const ud = m.group.userData;
      if (ud.flood) floods.push({ th, m });
      if (ud.rig) { this.drawRig(th, m); rigs.push(th); }
      // 💣 The charge's light blinks faster and faster
      if (ud.blink) ud.blink.visible = ud.nukeBlink ? Math.sin(th.t * th.t * 0.6) > 0 : Math.sin(th.t * th.t * 2.2) > 0;
      if (ud.beacon) ud.beacon.rotation.y = t * 4;   // the hub's beacon turns
      if (ud.tube) {   // re-plumbed when what it joins changes
        const key = JSON.stringify(th.arms || []) + !!th.net;
        if (m.tubeKey !== key) { m.tubeKey = key; this.tubeParts(m.group, th); }
      }
      // 🚛 The freight truck drives off with your goods and back again
      if (ud.truck) {
        const tr = th.trip, tk = ud.truck;
        let off = 0, back = false;
        if (tr && tr.away) {
          const p = tr.t;
          if (p < 4) off = (p / 4) ** 2 * 40;
          else if (p > FREIGHT_TRIP - 4) { off = ((FREIGHT_TRIP - p) / 4) ** 2 * 40; back = true; }
          else off = 99;
        }
        tk.visible = off < 40;
        tk.position.x = 0.9 + off;
        tk.rotation.y = back ? Math.PI : 0;
      }
      // Smoke from the smelter's chimney
      if (ud.smoke) ud.smoke.forEach((s, i) => { const k = ((t * 0.35 + i / 3) % 1); s.position.set(k * 0.8, 6.8 + k * 3, k * 0.3); s.scale.setScalar(0.5 + k * 1.4); s.material.opacity = 0.45 * (1 - k); });
      // The wire mill's spools turn while it works
      if (ud.spools && th.busy && th.stock < def.max) ud.spools.forEach((s) => { s.rotation.z -= 0.06; });
      // Gold bars stack up at the refinery
      if (ud.bars) ud.bars.forEach((b, i) => { b.visible = i < th.stock; });
      // Work Robots: walk or fly (jetpack lit), arms busy while they work,
      // holding up what they collected; on a trip to town, their cargo
      if (def.worker) {
        const u = m.group.userData.worker, alt = th.alt || 0, fly = alt > 0.8;
        m.group.position.set(th.x, LAND_Y + alt + (fly ? Math.sin(t * 3 + th.id) * 0.08 : 0), th.z);
        m.group.rotation.y = -th.face;
        u.flames.forEach((f) => { f.visible = fly || !!th.trip; f.scale.y = 0.8 + Math.random() * 0.6; });
        u.legs.forEach((l, i) => { l.rotation.z = fly ? 0.35 : th.moving ? Math.sin(th.walk * 3 + i * Math.PI) * 0.5 : 0; });
        u.arms.forEach((a, i) => { a.rotation.z = th.working ? -1.2 + Math.sin(th.walk * 2 + i * Math.PI) * 0.6 : fly ? 0.5 : th.moving ? Math.sin(th.walk * 3 + i * Math.PI + Math.PI) * 0.4 : 0; });
        u.body.rotation.z = fly && th.moving ? -0.35 : 0;
        const show = th.trip && th.trip.out ? Object.keys(th.trip.cargo)[0] : th.trip ? 'coinsign' : th.carry ? th.carry.kind : null;
        m.sprite.visible = !!show;
        if (show) { m.sprite.material = this.icon(show); m.sprite.position.set(0, 2.3, 0); }
        continue;
      }
      // Battle Robots: walk, or fly on their jetpack; aim the laser cannon at
      // what they're shooting; a health bar that faces you; smoke when hurt
      if (def.warbot) {
        const u = m.group.userData.warbot, alt = th.alt || 0, fly = alt > 0.6;
        m.group.position.set(th.x, LAND_Y + alt + (fly ? Math.sin(t * 3 + th.id) * 0.1 : 0), th.z);
        m.group.rotation.y = -th.face;
        u.flames.forEach((f) => { f.visible = fly; f.scale.y = 0.8 + Math.random() * 0.7; });
        u.legs.forEach((l, i) => { l.rotation.z = fly ? 0.3 : th.moving ? Math.sin(th.walk * 2 + i * Math.PI) * 0.55 : 0; });
        u.arms[0].rotation.z = th.working ? -1 + Math.sin(t * 8) * 0.5 : fly ? 0.4 : th.moving ? Math.sin(th.walk * 2) * 0.4 : 0;
        u.gun.rotation.z = th.target ? -Math.PI / 2 + 0.05 : fly ? 0.4 : 0;   // up level with the shoulder to fire
        u.muzzle.visible = (th.zapT || 0) > 0;
        u.body.rotation.z = fly && th.moving ? -0.3 : th.fixing && th.hp <= 0 ? 0.5 : 0;
        const hp = Math.max(0, (th.hp ?? 1) / 160);
        u.bar.visible = hp < 0.999;
        u.barFill.scale.x = Math.max(0.01, hp); u.barFill.center.x = 0.5 / Math.max(0.01, hp);   // left edges lined up
        u.barFill.material.color.setHex(hp > 0.5 ? 0x40ff60 : hp > 0.3 ? 0xffd040 : 0xff4030);
        if (th.fixing && Math.random() < 0.15 && this.ws.dg) this.ws.dg.burst({ x: th.x, y: LAND_Y + alt + 2, z: th.z }, 0x333333, 1, { speed: 0.4, up: 1.5, size: 0.4, life: 1.2 });
        m.sprite.visible = !!th.fixing;
        if (th.fixing) { m.sprite.material = this.icon('tools'); m.sprite.position.set(0, 2.9, 0); }
        continue;
      }
      // Animals walk about
      if (def.helper) {
        // The farm robot hovers and bobs, its propeller spinning; it tips
        // forward as it flies and holds up what it just picked up
        const ud = m.group.userData.robot;
        m.group.position.set(th.x, LAND_Y + Math.sin(t * 2.2 + th.id) * 0.08, th.z);
        m.group.rotation.y = -th.face;
        ud.prop.rotation.y += 0.6;
        ud.body.rotation.z = th.moving ? -0.18 : 0;
        if (th.carry) { m.sprite.visible = true; m.sprite.material = this.icon(th.carry.kind); m.sprite.position.set(0.4, 1.0 + 0.3 * (1.2 - th.carry.t), 0); continue; }
      } else if (def.animal) {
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
      // The drill's bit spins while it's digging; its cart fills with ore
      if (m.group.userData.spin) {
        if (th.stock < def.max) { m.group.userData.spin.rotation.y += 0.25; m.group.userData.spin.position.y = Math.sin(t * 9) * 0.03; }
        const col = { coal: 0x26262a, iron: 0x8a6a5a, gold: 0xf0c030, gem: 0x50d0f0 }[th.kind] || 0x2a2a2a;
        m.group.userData.ore.forEach((o, i) => { o.visible = i < th.stock; o.material = this.mat(col, { metalness: th.kind === 'gold' ? 0.8 : 0.1, roughness: 0.4 }); });
      }
      // The stall's crates show what's in your bag to sell
      if (m.group.userData.goods) {
        const total = Object.values(r.bag).reduce((a, n) => a + Math.max(0, n), 0);
        m.group.userData.goods.forEach((p, i) => { p.visible = total > i * 2; });
      }
      // The warehouse's crates: more of them the more you have stored
      if (m.group.userData.crates) {
        const total = Object.values(r.bag).reduce((a, n) => a + Math.max(0, n), 0);
        const show = Math.min(m.group.userData.crates.length, Math.ceil(total / 3));
        m.group.userData.crates.forEach((c, i) => { c.visible = i < show; });
      }
      // Something to collect: its icon bobs above it (the sprite turns with
      // the group, so it's placed in the group's own space)
      m.sprite.visible = th.stock > 0;
      if (th.stock > 0) { m.sprite.position.set(0, m.top + Math.sin(t * 3 + th.id) * 0.12, 0); m.sprite.material = this.icon(th.kind || def.makes); }
      else if ((th.cond ?? 1) < 0.6) { m.sprite.visible = Math.sin(t * 5) > -0.3; m.sprite.position.set(0, m.top, 0); m.sprite.material = this.icon('tools'); }   // 🔧 worn: needs fixing
    }
    for (const [id, m] of this.meshes) if (!seen.has(id)) { this.scene.remove(m.group); this.meshes.delete(id); }
    this.drawFloods(floods);
    this.drawCities(t);
    // The deep drills' shafts are cut out of the ground (render/real.js)
    const P = this.ws.groundMat && this.ws.groundMat.userData.pits;
    if (P) { rigs.slice(0, 8).forEach((th, k) => P.bores.value[k].set(th.x, th.z, BORE_R)); P.boreN.value = Math.min(8, rigs.length); }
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
      gh.group.position.set(tgt ? tgt.x : p.x, LAND_Y + (p.under ? UNDER - this.w.tunnels.lowAt(p.x, p.z) : 0) + 0.03, tgt ? tgt.z : p.z);
      gh.group.rotation.y = BUILDS[p.type].animal ? -h.face + Math.PI : p.rot * Math.PI / 2;
      if (tgt) gh.group.scale.setScalar(tgt.w ? Math.max(tgt.w, tgt.d) / 1.4 + 0.3 : 1);
      else gh.group.scale.setScalar(1);
    }
  }
}
