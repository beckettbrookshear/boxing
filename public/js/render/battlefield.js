// Draws Battlefield mode (game/battle.js): a long dirt road between wooden palisades,
// barricades that drop as you clear each wave, a fortress at the far end, and swords
// for everyone. Fighters are built and animated by the active graphics tier's own
// buildFighter()/poseFighter(), so they look the same as in the arena. Renders straight
// through the tier's WebGLRenderer into its own scene and camera (like hubscene.js).
import * as THREE from '../../vendor/three.module.js';
import { FIELD_HALF_X, ZONE_LEN, WAVES, zoneCenter } from '../game/battle.js';

const v = (x, y, z) => new THREE.Vector3(x, y, z);
const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));
const clamp01 = (t) => Math.max(0, Math.min(1, t));
const ease = (t) => t * t * (3 - 2 * t);

const ROAD_START = 16;
const ROAD_END = zoneCenter(WAVES.length - 1) - 13;
const FRONT = 7, BACK = 8; // keep in step with ZONE_FRONT / ZONE_BACK in battle.js

// Which way the blade points (in the fighter's own space: x to the side of the sword
// hand, y up, z forward) for each kind of swing. Power-move styles map onto these.
const GUARD = v(0.2, 0.8, 0.56);
const SWING = {
  thrust: { wind: v(0.15, 0.95, -0.15), from: v(0, 0.15, 1), to: v(0, 0.05, 1) },
  slash: { wind: v(1, 0.45, -0.45), from: v(0.95, 0.15, 0.35), to: v(-0.85, 0, 0.55) },
  rise: { wind: v(0.15, -0.85, 0.5), from: v(0, -0.4, 0.9), to: v(0, 1, 0.2) },
  chop: { wind: v(0, 0.8, -0.6), from: v(0, 0.9, 0.4), to: v(0, -0.4, 0.95) },
};
const KIND_OF = { jab: 'thrust', cross: 'thrust', hook: 'slash', upper: 'rise' };
const POWER_KIND = { haymaker: 'chop', rocket: 'rise', rush: 'thrust', tornado: 'slash', comet: 'thrust' };

const TRAIL_LIFE = 0.16;
const TRAIL_MAX = 28;

export class BattleScene {
  constructor(tier, battle) {
    this.tier = tier;
    this.gl = tier.renderer;
    this.b = battle;
    this.time = 0;
    this.shake = 0;
    this.models = new Map();   // fighter -> { m, sword }

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xb9c4cf);
    this.scene.fog = new THREE.Fog(0xb9c4cf, 22, 75);
    this.camera = new THREE.PerspectiveCamera(52, 1, 0.1, 160);
    const h = battle.hero.pos;
    this.camPos = v(h.x, 6, h.z + 10);
    this.camLook = v(h.x, 1, h.z - 4);

    this.buildLights();
    this.buildGround();
    this.buildPalisades();
    this.buildBarricades();
    this.buildScenery();
    this.buildFortress();
    this.buildFx();

    // Ring on the ground under the enemy you're locked on to
    this.targetRing = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.55, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xff3b2f, transparent: true, opacity: 0.8, depthWrite: false }));
    this.targetRing.visible = false;
    this.scene.add(this.targetRing);

    battle.on((e) => this.effect(e));
  }

  dispose() {
    for (const { m, sword } of this.models.values()) { m.dispose(); sword.dispose(); }
    this.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const mat of mats) { if (mat.map) mat.map.dispose(); mat.dispose(); }
    });
  }

  // ---------------------------------------------------------------- scene
  buildLights() {
    this.scene.add(new THREE.HemisphereLight(0xdde6f0, 0x4a4434, 1.3));
    const sun = new THREE.DirectionalLight(0xffe8c8, 2.3);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const c = sun.shadow.camera;
    c.left = -14; c.right = 14; c.top = 14; c.bottom = -14; c.near = 1; c.far = 60;
    sun.shadow.bias = -0.0008;
    this.scene.add(sun, sun.target);
    this.sun = sun;
  }

  noiseTexture(base, spots, n, size = 256) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    g.fillStyle = base;
    g.fillRect(0, 0, size, size);
    for (let i = 0; i < n; i++) {
      g.fillStyle = spots[i % spots.length];
      const r = 2 + Math.random() * 10;
      g.globalAlpha = 0.25 + Math.random() * 0.35;
      g.beginPath();
      g.arc(Math.random() * size, Math.random() * size, r, 0, Math.PI * 2);
      g.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }

  buildGround() {
    const grassTex = this.noiseTexture('#5b7a38', ['#4a6a2c', '#6e8c44', '#557233'], 500);
    grassTex.repeat.set(40, 40);
    const grass = new THREE.Mesh(new THREE.PlaneGeometry(220, 220).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: grassTex, roughness: 1 }));
    grass.position.set(0, -0.02, (ROAD_START + ROAD_END) / 2);
    grass.receiveShadow = true;
    this.scene.add(grass);

    const len = ROAD_START - ROAD_END;
    const dirtTex = this.noiseTexture('#8a7350', ['#7a6444', '#9a835e', '#6e5a3e', '#a08a66'], 700);
    dirtTex.repeat.set(3, len / 4);
    const road = new THREE.Mesh(new THREE.PlaneGeometry(FIELD_HALF_X * 2 + 1.2, len).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: dirtTex, roughness: 1 }));
    road.position.set(0, 0, (ROAD_START + ROAD_END) / 2);
    road.receiveShadow = true;
    this.scene.add(road);
  }

  // Sharpened log walls along both sides of the road.
  buildPalisades() {
    const len = ROAD_START - ROAD_END;
    const gap = 0.36, n = Math.ceil(len / gap);
    const geo = new THREE.CylinderGeometry(0.17, 0.19, 2.2, 7).translate(0, 1.1, 0);
    const tip = new THREE.ConeGeometry(0.17, 0.4, 7).translate(0, 2.4, 0);
    const wood = new THREE.MeshStandardMaterial({ color: 0x7a5a38, roughness: 0.9, flatShading: true });
    const logs = new THREE.InstancedMesh(geo, wood, n * 2);
    const tips = new THREE.InstancedMesh(tip, wood, n * 2);
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    let k = 0;
    for (const side of [-1, 1]) {
      for (let i = 0; i < n; i++) {
        const h = 0.85 + Math.random() * 0.3;
        q.setFromEuler(new THREE.Euler((Math.random() - 0.5) * 0.08, Math.random() * 3, side * 0.06));
        s.set(1, h, 1);
        mtx.compose(v(side * (FIELD_HALF_X + 0.5), 0, ROAD_START - i * gap), q, s);
        logs.setMatrixAt(k, mtx);
        tips.setMatrixAt(k, mtx);
        k++;
      }
    }
    for (const m of [logs, tips]) { m.castShadow = true; m.receiveShadow = true; this.scene.add(m); }
    // Cross rails
    const rail = new THREE.BoxGeometry(0.12, 0.14, len);
    for (const side of [-1, 1]) for (const y of [0.6, 1.6]) {
      const r = new THREE.Mesh(rail, wood);
      r.position.set(side * (FIELD_HALF_X + 0.3), y, (ROAD_START + ROAD_END) / 2);
      this.scene.add(r);
    }
  }

  // A row of crossed, sharpened stakes across the road.
  barricade(z) {
    const g = new THREE.Group();
    const wood = this.barricadeWood || (this.barricadeWood = new THREE.MeshStandardMaterial({ color: 0x6a4a2c, roughness: 0.9, flatShading: true }));
    const stake = this.stakeGeo || (this.stakeGeo = new THREE.CylinderGeometry(0.08, 0.1, 2.2, 6));
    const beam = this.beamGeo || (this.beamGeo = new THREE.BoxGeometry(FIELD_HALF_X * 2 + 0.6, 0.16, 0.16));
    const b = new THREE.Mesh(beam, wood);
    b.position.y = 0.75;
    b.castShadow = true;
    g.add(b);
    for (let x = -FIELD_HALF_X + 0.3; x <= FIELD_HALF_X - 0.2; x += 0.9) {
      for (const s of [-1, 1]) {
        const m = new THREE.Mesh(stake, wood);
        m.position.set(x, 0.75, 0);
        m.rotation.set(s * 0.75, 0, s * 0.2);
        m.castShadow = true;
        g.add(m);
      }
    }
    g.position.z = z;
    this.scene.add(g);
    return g;
  }

  // Each zone has a barricade in front (drops when the wave is beaten) and one behind
  // (rises when the wave starts, so there's no retreat).
  buildBarricades() {
    this.fronts = WAVES.map((_, k) => (k < WAVES.length - 1 ? this.barricade(zoneCenter(k) - FRONT - 0.5) : null));
    this.rears = WAVES.map((_, k) => this.barricade(zoneCenter(k) + BACK + 0.5));
    for (const g of [...this.fronts, ...this.rears]) if (g) g.userData.y = 0;
  }

  buildScenery() {
    // Trees beyond the walls
    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.25, 1.6, 6).translate(0, 0.8, 0);
    const leafGeo = new THREE.ConeGeometry(1.2, 3, 7).translate(0, 2.9, 0);
    const n = 70;
    const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x5a4028, roughness: 1 }), n);
    const leaves = new THREE.InstancedMesh(leafGeo, new THREE.MeshStandardMaterial({ color: 0x2f5a2a, roughness: 1, flatShading: true }), n);
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? 1 : -1;
      const x = side * (FIELD_HALF_X + 3 + Math.random() * 14);
      const z = ROAD_START - Math.random() * (ROAD_START - ROAD_END + 10);
      const k = 0.8 + Math.random() * 0.8;
      mtx.compose(v(x, 0, z), q.setFromEuler(new THREE.Euler(0, Math.random() * 6, 0)), s.set(k, k, k));
      trunks.setMatrixAt(i, mtx);
      leaves.setMatrixAt(i, mtx);
    }
    trunks.castShadow = leaves.castShadow = true;
    this.scene.add(trunks, leaves);

    // Rocks along the road edges
    const rockGeo = new THREE.DodecahedronGeometry(0.35, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x7a7670, roughness: 0.95, flatShading: true });
    for (let i = 0; i < 40; i++) {
      const r = new THREE.Mesh(rockGeo, rockMat);
      const side = i % 2 ? 1 : -1;
      r.position.set(side * (FIELD_HALF_X - 0.1 - Math.random() * 0.4), 0.05, ROAD_START - Math.random() * (ROAD_START - ROAD_END));
      r.scale.set(0.5 + Math.random(), 0.4 + Math.random() * 0.5, 0.5 + Math.random());
      r.rotation.y = Math.random() * 6;
      r.castShadow = r.receiveShadow = true;
      this.scene.add(r);
    }

    // War banners on poles at the start of each zone
    this.flags = [];
    const poleGeo = new THREE.CylinderGeometry(0.05, 0.06, 4.2, 6).translate(0, 2.1, 0);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x3a2a1a, roughness: 0.8 });
    const flagGeo = new THREE.PlaneGeometry(1.1, 0.75, 8, 1).translate(0.55, 0, 0);
    const colors = [0xc8302a, 0x2a50c8, 0xd8a400, 0x7a22aa, 0x15151a];
    WAVES.forEach((_, k) => {
      for (const side of [-1, 1]) {
        const pole = new THREE.Mesh(poleGeo, poleMat);
        pole.position.set(side * (FIELD_HALF_X - 0.2), 0, zoneCenter(k) + BACK - 1);
        pole.castShadow = true;
        const flag = new THREE.Mesh(flagGeo.clone(), new THREE.MeshStandardMaterial({ color: colors[k % colors.length], side: THREE.DoubleSide, roughness: 0.8 }));
        flag.position.y = 3.7;
        flag.castShadow = true;
        pole.add(flag);
        this.scene.add(pole);
        this.flags.push({ flag, base: flag.geometry.attributes.position.array.slice(), phase: Math.random() * 6 });
      }
    });

    // Distant hills
    const hillMat = new THREE.MeshStandardMaterial({ color: 0x6f8a5a, roughness: 1, flatShading: true });
    for (let i = 0; i < 10; i++) {
      const hill = new THREE.Mesh(new THREE.SphereGeometry(10 + Math.random() * 8, 10, 6), hillMat);
      const side = i % 2 ? 1 : -1;
      hill.position.set(side * (34 + Math.random() * 20), -6, ROAD_START - i * 12);
      hill.scale.y = 0.6;
      this.scene.add(hill);
    }
  }

  // The enemy fortress at the end of the road (the captain's last stand).
  buildFortress() {
    const z = ROAD_END - 1;
    const stone = new THREE.MeshStandardMaterial({ map: this.noiseTexture('#7d7a74', ['#6a6862', '#8c8982', '#5e5c57'], 400), roughness: 0.95 });
    const add = (w, h, d, x, y, zz) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), stone);
      m.position.set(x, y, zz);
      m.castShadow = m.receiveShadow = true;
      this.scene.add(m);
      return m;
    };
    add(30, 5, 1.6, 0, 2.5, z - 1);
    for (let x = -14.5; x <= 14.5; x += 1.4) add(0.7, 0.7, 1.6, x, 5.35, z - 1); // battlements
    for (const x of [-FIELD_HALF_X - 1.5, FIELD_HALF_X + 1.5]) {
      add(3, 8, 3, x, 4, z - 1);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(2.3, 2.5, 4), new THREE.MeshStandardMaterial({ color: 0x5a1a16, roughness: 0.8, flatShading: true }));
      roof.position.set(x, 9.25, z - 1);
      roof.rotation.y = Math.PI / 4;
      this.scene.add(roof);
    }
    const gate = new THREE.Mesh(new THREE.BoxGeometry(4, 3.6, 0.3), new THREE.MeshStandardMaterial({ color: 0x3a2818, roughness: 0.9 }));
    gate.position.set(0, 1.8, z - 0.1);
    this.scene.add(gate);
  }

  // ---------------------------------------------------------------- swords
  sword(f) {
    const big = (f.scale || 1) > 1;
    const g = new THREE.Group();
    const steel = new THREE.MeshStandardMaterial({ color: big ? 0x3a3a44 : 0xc9d0d8, metalness: 0.9, roughness: 0.25, emissive: 0x000000 });
    const gold = new THREE.MeshStandardMaterial({ color: big ? 0xd8a400 : 0x8a7350, metalness: 0.7, roughness: 0.35 });
    const grip = new THREE.MeshStandardMaterial({ color: 0x3a2214, roughness: 0.8 });
    const add = (geo, mat, y) => { const m = new THREE.Mesh(geo, mat); m.position.y = y; m.castShadow = true; g.add(m); return m; };
    add(new THREE.CylinderGeometry(0.022, 0.024, 0.2, 8), grip, 0);                 // grip (centered in the fist)
    add(new THREE.SphereGeometry(0.035, 8, 6), gold, -0.11);                         // pommel
    add(new THREE.BoxGeometry(0.24, 0.035, 0.05), gold, 0.11);                       // crossguard
    add(new THREE.BoxGeometry(0.055, 0.82, 0.014), steel, 0.54);                     // blade
    add(new THREE.ConeGeometry(0.039, 0.12, 4).scale(1, 1, 0.26).rotateY(Math.PI / 4), steel, 1.01); // point
    g.scale.setScalar(big ? 1.25 : 1);
    this.scene.add(g);

    // Swing trail: a fading ribbon between the middle and tip of the blade
    const pos = new Float32Array(TRAIL_MAX * 2 * 3), col = new Float32Array(TRAIL_MAX * 2 * 4);
    const idx = [];
    for (let i = 0; i < TRAIL_MAX - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 4));
    geo.setIndex(idx);
    const trail = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    }));
    trail.frustumCulled = false;
    this.scene.add(trail);

    return {
      g, steel, trail, samples: [], dir: GUARD.clone(),
      dispose: () => {
        this.scene.remove(g, trail);
        g.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
        geo.dispose(); trail.material.dispose();
      },
    };
  }

  // Where the blade should point (fighter space) and which hand holds it.
  swordPose(f, m) {
    let hand = 'R', dir = GUARD, active = false;
    const side = (h) => { const a = m.arms.find((x) => x.hand === h); return a && a.cur.x < 0 ? -1 : 1; };
    if (f.state === 'attack' && f.move) {
      const mv = f.move, at = f.stateT;
      hand = mv.hand || 'R';
      const kind = SWING[mv.isPower ? POWER_KIND[mv.style] || 'chop' : KIND_OF[f.moveType] || 'thrust'];
      const sx = kind === SWING.slash ? side(hand) : 1;
      const S = (p) => v(p.x * sx, p.y, p.z);
      if (at < mv.windup) dir = GUARD.clone().lerp(S(kind.wind), ease(at / mv.windup));
      else if (at < mv.windup + mv.active) {
        active = true;
        dir = S(kind.from).lerp(S(kind.to), ease(clamp01((at - mv.windup) / mv.active)));
      } else {
        const k = clamp01((at - mv.windup - mv.active) / Math.max(0.01, mv.recovery));
        active = k < 0.25;
        dir = S(kind.to).lerp(GUARD, ease(k));
      }
    } else if (f.blocking) dir = v(-0.9 * side('R'), 0.45, 0.3);
    else if (f.state === 'victory') dir = v(0.1, 1, 0.15);
    else if (f.state === 'hitstun') dir = v(0.35, 0.35, 0.6);
    else if (f.isDown) dir = v(1, -0.05, 0.3);
    return { hand, dir: dir.clone().normalize(), active };
  }

  updateSword(f, rec, dt) {
    const { m, sword: s } = rec;
    const { hand, dir, active } = this.swordPose(f, m);
    const arm = m.arms.find((a) => a.hand === hand) || m.arms[0];
    // Fighter space -> world, with the model's own orientation
    m.root.updateMatrixWorld();
    const wdir = dir.clone().transformDirection(m.root.matrixWorld);
    s.dir.lerp(wdir, 1 - Math.exp(-(active ? 45 : 16) * dt)).normalize();
    arm.glove.getWorldPosition(s.g.position);
    s.g.quaternion.setFromUnitVectors(Y, s.dir);

    // Glow when a power move is ready or under way
    const powering = f.state === 'attack' && f.move && f.move.isPower;
    const glow = powering ? 1 : f.powerReady && !f.isDown ? 0.35 + 0.25 * Math.sin(this.time * 8) : 0;
    s.steel.emissive.setHex(f.powerMove.color).multiplyScalar(glow * 0.8);

    // Trail
    const life = TRAIL_LIFE;
    for (const p of s.samples) p.age += dt;
    while (s.samples.length && s.samples[0].age > life) s.samples.shift();
    if (active) {
      const len = 1.05 * s.g.scale.x;
      s.samples.push({
        a: s.g.position.clone().addScaledVector(s.dir, len * 0.4),
        b: s.g.position.clone().addScaledVector(s.dir, len),
        age: 0,
      });
      if (s.samples.length > TRAIL_MAX) s.samples.shift();
    }
    const c = powering ? new THREE.Color(f.powerMove.color) : f === this.b.hero ? new THREE.Color(0xcfe8ff) : new THREE.Color(0xffb0a0);
    const pos = s.trail.geometry.attributes.position, col = s.trail.geometry.attributes.color;
    s.samples.forEach((p, i) => {
      const a = (1 - p.age / life) * 0.65;
      pos.setXYZ(i * 2, p.a.x, p.a.y, p.a.z);
      pos.setXYZ(i * 2 + 1, p.b.x, p.b.y, p.b.z);
      col.setXYZW(i * 2, c.r, c.g, c.b, a * 0.3);
      col.setXYZW(i * 2 + 1, c.r, c.g, c.b, a);
    });
    pos.needsUpdate = col.needsUpdate = true;
    s.trail.geometry.setDrawRange(0, Math.max(0, s.samples.length - 1) * 6);
  }

  // ---------------------------------------------------------------- fighters
  modelFor(f) {
    let rec = this.models.get(f);
    if (rec) return rec;
    const m = this.tier.buildFighter(f);
    m.root.scale.setScalar(f.scale || 1);
    this.scene.add(m.root);
    if (m.blob) this.scene.add(m.blob);
    rec = { m, sword: this.sword(f), bar: f === this.b.hero ? null : this.healthBar() };
    this.models.set(f, rec);
    return rec;
  }

  healthBar() {
    const bg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x111111, transparent: true, opacity: 0.7, depthTest: false }));
    const fill = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0xe8402f, depthTest: false }));
    bg.scale.set(0.8, 0.09, 1);
    fill.center.set(0, 0.5);
    fill.scale.set(0.76, 0.06, 1);
    bg.renderOrder = fill.renderOrder = 5;
    this.scene.add(bg, fill);
    return { bg, fill };
  }

  syncFighters(dt) {
    const live = new Set(this.b.fighters);
    for (const [f, rec] of this.models) {
      if (live.has(f)) continue;
      this.scene.remove(rec.m.root);
      if (rec.m.blob) { this.scene.remove(rec.m.blob); }
      rec.m.dispose();
      rec.sword.dispose();
      if (rec.bar) { this.scene.remove(rec.bar.bg, rec.bar.fill); rec.bar.bg.material.dispose(); rec.bar.fill.material.dispose(); }
      this.models.delete(f);
    }
    for (const f of live) {
      const rec = this.modelFor(f);
      this.tier.poseFighter(rec.m, f, dt, this.b);
      // Beaten enemies sink into the ground before they vanish
      if (f !== this.b.hero && f.isDown && f.koT > 2.2) rec.m.root.position.y = -(f.koT - 2.2) * 0.9;
      this.updateSword(f, rec, dt);
      if (rec.bar) {
        const show = !f.isDown && (f.hp < f.maxHp || f.kind !== 'grunt');
        rec.bar.bg.visible = rec.bar.fill.visible = show;
        if (show) {
          const y = 2.25 * (f.scale || 1);
          rec.bar.bg.position.set(f.pos.x, y, f.pos.z);
          rec.bar.fill.position.set(f.pos.x - 0.38, y, f.pos.z);
          rec.bar.fill.scale.x = 0.76 * Math.max(0, f.hp / f.maxHp);
          // A world-space offset to the left isn't camera-left once the camera turns; fine
          // here, since the camera always looks down the road.
          rec.bar.fill.material.color.setHex(f.kind === 'captain' ? 0xd8a400 : 0xe8402f);
        }
      }
    }
  }

  // ---------------------------------------------------------------- effects
  buildFx() {
    this.sparks = [];
    const geo = new THREE.BoxGeometry(0.05, 0.05, 0.05);
    for (let i = 0; i < 90; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff }));
      m.visible = false;
      this.scene.add(m);
      this.sparks.push({ mesh: m, vel: v(0, 0, 0), life: 0, grav: 9 });
    }
    this.sparkI = 0;
  }

  burst(at, n, color, speed = 3, grav = 9) {
    for (let i = 0; i < n; i++) {
      const p = this.sparks[this.sparkI++ % this.sparks.length];
      p.mesh.position.copy(at);
      p.vel.set((Math.random() - 0.5) * speed * 2, Math.random() * speed, (Math.random() - 0.5) * speed * 2);
      p.mesh.material.color.setHex(color);
      p.life = 0.3 + Math.random() * 0.35;
      p.grav = grav;
      p.mesh.visible = true;
    }
  }

  headOf(f) {
    const rec = this.models.get(f);
    const p = v(f.pos.x, 1.5 * (f.scale || 1), f.pos.z);
    if (rec) rec.m.head.getWorldPosition(p);
    return p;
  }

  effect(e) {
    if (e.type === 'hit') {
      const big = e.counter || e.damage > 10 || e.power;
      this.burst(this.headOf(e.defender).add(v(0, -0.25, 0)), big ? 22 : 10, e.power ? e.power.color : 0xffd080, big ? 4 : 3);
      this.shake = Math.max(this.shake, e.defender === this.b.hero ? 0.12 : big ? 0.1 : 0.04);
    } else if (e.type === 'block') {
      this.burst(this.headOf(e.defender).add(v(0, -0.4, 0)), 8, 0xcfe8ff, 2.5);
      this.shake = Math.max(this.shake, 0.03);
    } else if (e.type === 'enemyDown') {
      const p = e.enemy.pos;
      this.burst(v(p.x, 0.3, p.z), 14, 0x9a835e, 2, 4);
    } else if (e.type === 'heroDown') {
      this.shake = 0.35;
    }
  }

  // ---------------------------------------------------------------- frame
  render(dt) {
    this.time += dt;
    const b = this.b, hero = b.hero;
    this.syncFighters(dt);

    for (const p of this.sparks) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.vel.y -= p.grav * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      if (p.life <= 0) p.mesh.visible = false;
    }

    // Barricades: the one ahead drops once its wave is beaten; the one behind rises when a wave starts.
    const beaten = (k) => b.wave > k || (b.wave === k && (b.phase === 'clear' || b.phase === 'march' || (b.phase === 'over' && b.result && b.result.won)));
    this.fronts.forEach((g, k) => { if (g) { g.userData.y = damp(g.userData.y, beaten(k) ? -2.4 : 0, 3, dt); g.position.y = g.userData.y; } });
    this.rears.forEach((g, k) => { g.userData.y = damp(g.userData.y, k === 0 || b.wave >= k ? 0 : -2.4, 3, dt); g.position.y = g.userData.y; });

    // Flags flutter
    for (const fl of this.flags) {
      const pos = fl.flag.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = fl.base[i * 3];
        pos.setZ(i, Math.sin(this.time * 4 + x * 4 + fl.phase) * 0.12 * x);
      }
      pos.needsUpdate = true;
    }

    // Target marker
    const t = b.target;
    this.targetRing.visible = !!t && b.phase === 'fight';
    if (t) {
      this.targetRing.position.set(t.pos.x, 0.03, t.pos.z);
      this.targetRing.scale.setScalar((t.scale || 1) * (1 + 0.06 * Math.sin(this.time * 6)));
    }

    // Sun and its shadow follow you down the road
    this.sun.position.set(hero.pos.x - 8, 18, hero.pos.z + 6);
    this.sun.target.position.set(hero.pos.x, 0, hero.pos.z - 2);

    // Camera: behind and above you, looking down the road. Pulls back to show a
    // wave as it appears, and swings around you at the end.
    const w = window.innerWidth, h = window.innerHeight;
    if (this.camera.aspect !== w / h) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
    let pos, look;
    const hp = hero.pos;
    if (b.phase === 'over' || (b.phase === 'clear' && b.wave === WAVES.length - 1)) {
      const a = this.time * 0.3;
      pos = v(hp.x + Math.sin(a) * 4.5, 2.6, hp.z + Math.cos(a) * 4.5);
      look = v(hp.x, 1.1, hp.z);
    } else if (b.phase === 'defeat') {
      pos = v(hp.x + 2.5, 2, hp.z + 3);
      look = v(hp.x, 0.4, hp.z);
    } else if (b.phase === 'intro') {
      const c = zoneCenter(b.wave);
      pos = v(hp.x * 0.5, 7.5, hp.z + 9);
      look = v(0, 1, c - 3);
    } else {
      // Look a little toward the action: the middle of the standing enemies
      const foes = b.standingEnemies;
      let fx = 0, fz = -4;
      if (foes.length) {
        fx = foes.reduce((s, e) => s + e.pos.x, 0) / foes.length - hp.x;
        fz = Math.min(-2, foes.reduce((s, e) => s + e.pos.z, 0) / foes.length - hp.z);
      }
      pos = v(hp.x * 0.75, 5.2, hp.z + 7.4);
      look = v(hp.x + fx * 0.3, 1.1, hp.z + Math.max(-6, fz * 0.5));
    }
    this.camPos.lerp(pos, 1 - Math.exp(-3.5 * dt));
    this.camLook.lerp(look, 1 - Math.exp(-5 * dt));
    this.camera.position.copy(this.camPos);
    if (this.shake > 0.001) {
      this.camera.position.add(v((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake));
      this.shake *= Math.exp(-10 * dt);
    }
    this.camera.lookAt(this.camLook);

    this.gl.render(this.scene, this.camera);
  }
}

const Y = new THREE.Vector3(0, 1, 0);
