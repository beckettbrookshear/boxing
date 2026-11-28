// "Smooth" graphics tier: rounded, low-poly-stylized look, still 100% built in code.
// It reuses the blocky renderer's camera, crowd motion, particles and animation,
// and only swaps the shapes and materials. The next tier up would load real
// .glb character models instead.
import * as THREE from '../../vendor/three.module.js';
import { BlockyRenderer, POSE, WAIST_Y, v } from './blocky.js';

const PI = Math.PI;

// Box with rounded edges and smooth normals (no addon needed).
export function roundedBox(w, h, d, r, seg = 5) {
  r = Math.min(r, w / 2, h / 2, d / 2);
  const g = new THREE.BoxGeometry(w, h, d, seg, seg, seg);
  const pos = g.attributes.position, nor = g.attributes.normal;
  const ix = w / 2 - r, iy = h / 2 - r, iz = d / 2 - r;
  const p = new THREE.Vector3(), c = new THREE.Vector3(), off = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    c.set(Math.max(-ix, Math.min(ix, p.x)), Math.max(-iy, Math.min(iy, p.y)), Math.max(-iz, Math.min(iz, p.z)));
    off.subVectors(p, c);
    if (off.lengthSq() < 1e-12) off.copy(p).normalize();
    off.normalize();
    pos.setXYZ(i, c.x + off.x * r, c.y + off.y * r, c.z + off.z * r);
    nor.setXYZ(i, off.x, off.y, off.z);
  }
  return g;
}

// Unit-length tapered limb pointing along +Z, centered (stretched by placeSeg).
const limb = (r1, r2) => new THREE.CylinderGeometry(r2, r1, 1, 14, 1).rotateX(PI / 2);

export class SmoothRenderer extends BlockyRenderer {
  constructor(canvas) {
    super(canvas);
    this.renderer.toneMappingExposure = 1.1;
  }

  crowdGeometry() {
    return {
      body: new THREE.CapsuleGeometry(0.2, 0.28, 3, 8),
      head: new THREE.SphereGeometry(0.14, 10, 8),
      flat: false,
    };
  }

  particleGeometry() { return new THREE.IcosahedronGeometry(0.04, 0); }

  buildLights() {
    super.buildLights();
    // Colored rim lights from the red and blue corners give the boxers shape.
    for (const [color, x, z] of [[0xff5544, -6, -6], [0x4477ff, 6, 6]]) {
      const rim = new THREE.SpotLight(color, 1.6, 0, 0.5, 0.8, 0);
      rim.position.set(x, 6, z);
      rim.target.position.set(0, 1.2, 0);
      this.scene.add(rim, rim.target);
    }
  }

  buildArena() {
    const s = this.scene;
    const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...extra });
    const add = (geo, mat, x, y, z, shadow = true) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = shadow;
      m.receiveShadow = true;
      s.add(m);
      return m;
    };

    // Polished arena floor
    add(new THREE.BoxGeometry(60, 0.2, 60), std(0x101115, { roughness: 0.35, metalness: 0.2 }), 0, -0.9, 0, false);

    // Ring apron with printed skirt
    const skirt = std(0xffffff, { map: this.skirtTexture(), roughness: 0.6 });
    // Top sits just under the mat (y = -0.03) so the two surfaces don't z-fight.
    add(roundedBox(9.4, 0.8, 9.4, 0.06, 3), [skirt, skirt, std(0x1b2a6b), std(0x1b2a6b), skirt, skirt], 0, -0.43, 0, false);
    add(roundedBox(9.1, 0.08, 9.1, 0.035, 3), new THREE.MeshStandardMaterial({ map: this.matTexture(), roughness: 0.85 }), 0, -0.04, 0, false);

    // Posts with padded turnbuckle covers
    const postColors = [0xd02020, 0xf2f2f2, 0x2040d0, 0xf2f2f2];
    const corners = [[-4.2, -4.2], [4.2, -4.2], [4.2, 4.2], [-4.2, 4.2]];
    const steel = std(0xb0b4bc, { metalness: 0.8, roughness: 0.3 });
    corners.forEach(([x, z], i) => {
      add(new THREE.CylinderGeometry(0.09, 0.1, 1.75, 16), steel, x, 0.87, z);
      add(new THREE.SphereGeometry(0.1, 16, 8), steel, x, 1.75, z);
      add(roundedBox(0.36, 1.05, 0.36, 0.1), std(postColors[i], { roughness: 0.4 }), x, 0.95, z);
    });

    // Round ropes, slightly sagging between posts
    const ropeColors = [0xdd2222, 0xf2f2f2, 0x2244dd];
    [0.55, 0.95, 1.35].forEach((y, ri) => {
      const m = std(ropeColors[ri], { roughness: 0.45 });
      for (let i = 0; i < 4; i++) {
        const [x1, z1] = corners[i], [x2, z2] = corners[(i + 1) % 4];
        const curve = new THREE.QuadraticBezierCurve3(v(x1, y, z1), v((x1 + x2) / 2, y - 0.06, (z1 + z2) / 2), v(x2, y, z2));
        add(new THREE.TubeGeometry(curve, 24, 0.04, 8), m, 0, 0, 0);
      }
    });

    // Ringside: steps, announcer table with monitors, stools
    for (const [x, z, color] of [[-4.6, -4.6, 0xd02020], [4.6, 4.6, 0x2040d0]]) {
      add(new THREE.CylinderGeometry(0.22, 0.25, 0.5, 16), std(0x222226), x * 1.12, -0.55, z * 1.12);
      add(new THREE.CylinderGeometry(0.26, 0.26, 0.06, 16), std(color), x * 1.12, -0.28, z * 1.12);
    }
    add(roundedBox(4, 0.08, 1.0, 0.03), std(0x1a1a1f, { roughness: 0.3 }), 0, -0.1, 5.7);
    add(roundedBox(3.9, 0.7, 0.9, 0.05), std(0x222228), 0, -0.5, 5.7, false);
    for (const x of [-1.2, 0, 1.2]) {
      const mon = add(roundedBox(0.5, 0.32, 0.04, 0.02), std(0x111111), x, 0.12, 5.55);
      mon.rotation.x = -0.25;
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.26), new THREE.MeshBasicMaterial({ color: 0x3355aa }));
      scr.position.set(0, 0, -0.025);
      scr.rotation.y = PI;
      mon.add(scr);
    }

    // Lighting rig: round can-lights on a truss
    const truss = new THREE.Group();
    const trussMat = std(0x2a2a2e, { metalness: 0.8, roughness: 0.35 });
    for (const [len, x, z, rot] of [[8, 0, -4, 0], [8, 0, 4, 0], [8, -4, 0, 1], [8, 4, 0, 1]]) {
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, len, 10).rotateZ(PI / 2), trussMat);
      bar.position.set(x, 0, z);
      if (rot) bar.rotation.y = PI / 2;
      truss.add(bar);
    }
    const lampBody = std(0x111111, { metalness: 0.6, roughness: 0.4 });
    const lampGlow = new THREE.MeshBasicMaterial({ color: 0xfff3d6 });
    for (let i = -3; i <= 3; i += 1.5) {
      for (const z of [-4, 4]) {
        const can = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.14, 0.32, 14), lampBody);
        can.position.set(i, -0.2, z);
        truss.add(can);
        const glow = new THREE.Mesh(new THREE.CircleGeometry(0.13, 14), lampGlow);
        glow.rotation.x = PI / 2;
        glow.position.set(i, -0.37, z);
        truss.add(glow);
      }
    }
    truss.position.y = 8;
    s.add(truss);

    // Big screens
    for (let i = 0; i < 4; i++) {
      const a = (i * PI) / 2;
      const scr = new THREE.Mesh(roundedBox(6, 2.5, 0.25, 0.1, 2), [std(0x111111), std(0x111111), std(0x111111), std(0x111111),
        new THREE.MeshBasicMaterial({ map: this.screenTexture() }), std(0x111111)]);
      scr.position.set(Math.sin(a) * 17, 6, Math.cos(a) * 17);
      scr.rotation.y = a + PI;
      s.add(scr);
    }
  }

  textTexture(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  skirtTexture() {
    return this.textTexture(1024, 96, (g, w, h) => {
      const grd = g.createLinearGradient(0, 0, 0, h);
      grd.addColorStop(0, '#22337a'); grd.addColorStop(1, '#101a48');
      g.fillStyle = grd; g.fillRect(0, 0, w, h);
      g.fillStyle = '#ffd23f'; g.fillRect(0, 0, w, 6);
      g.font = 'italic 900 54px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = '#ffffff'; g.fillText('BLOCK BRAWL  ★  BOXING', w / 2, h / 2 + 4);
    });
  }

  screenTexture() {
    return this.textTexture(512, 214, (g, w, h) => {
      const grd = g.createLinearGradient(0, 0, w, h);
      grd.addColorStop(0, '#1b2a6b'); grd.addColorStop(1, '#6b1b1b');
      g.fillStyle = grd; g.fillRect(0, 0, w, h);
      g.font = 'italic 900 64px sans-serif'; g.textAlign = 'center';
      g.fillStyle = '#fff'; g.fillText('FIGHT', w / 2, 100);
      g.fillStyle = '#ffd23f'; g.font = 'italic 900 40px sans-serif'; g.fillText('NIGHT', w / 2, 160);
    });
  }

  // ---------------------------------------------------------------- fighter
  buildFighter(f) {
    const c = f.colors;
    const mats = [];
    const track = (m) => { mats.push(m); return m; };
    const skin = track(new THREE.MeshStandardMaterial({ color: c.skin, roughness: 0.5 }));
    const trunks = track(new THREE.MeshPhysicalMaterial({ color: c.trunks, roughness: 0.35, sheen: 1, sheenColor: new THREE.Color(c.trunks).lerp(new THREE.Color(0xffffff), 0.5), sheenRoughness: 0.4 }));
    const glove = track(new THREE.MeshPhysicalMaterial({ color: c.gloves, roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.2 }));
    const trim = track(new THREE.MeshStandardMaterial({ color: c.gloves === 0xeeeeee ? c.trunks : 0xffffff, roughness: 0.5 }));
    const white = track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }));
    const shoe = track(new THREE.MeshStandardMaterial({ color: c.shoes || 0x111111, roughness: 0.4 }));
    const hairM = c.hair != null ? track(new THREE.MeshStandardMaterial({ color: c.hair, roughness: 0.85 })) : null;
    const dark = track(new THREE.MeshStandardMaterial({ color: 0x15100c, roughness: 0.3 }));
    const eyeW = track(new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.2 }));
    const guard = track(new THREE.MeshPhysicalMaterial({ color: c.mouthguard || 0xffffff, roughness: 0.2, clearcoat: 1 }));

    const part = (geo, mat, parent, x = 0, y = 0, z = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };

    const root = new THREE.Group();
    root.rotation.order = 'YXZ';
    const body = new THREE.Group();
    root.add(body);

    // Legs (each swings from the hip)
    const legs = [-1, 1].map((side) => {
      const hip = new THREE.Group();
      hip.position.set(side * 0.14, 0.92, 0);
      body.add(hip);
      part(new THREE.CylinderGeometry(0.135, 0.125, 0.24, 16), trunks, hip, 0, -0.1, 0).scale.z = 0.95; // trunk leg
      part(new THREE.CapsuleGeometry(0.1, 0.26, 4, 12), skin, hip, 0, -0.3, 0);                          // thigh
      part(new THREE.SphereGeometry(0.085, 12, 10), skin, hip, 0, -0.5, 0.01);                            // knee
      part(new THREE.CapsuleGeometry(0.08, 0.2, 4, 12), skin, hip, 0, -0.63, -0.01).scale.z = 1.1;      // calf
      part(new THREE.CylinderGeometry(0.083, 0.08, 0.12, 14), white, hip, 0, -0.76, 0);                  // sock
      part(roundedBox(0.18, 0.12, 0.32, 0.055), shoe, hip, 0, -0.86, 0.04);                              // shoe
      part(roundedBox(0.185, 0.03, 0.325, 0.015), white, hip, 0, -0.915, 0.04);                          // sole
      return hip;
    });

    // Trunks + waistband
    const tr = part(new THREE.CylinderGeometry(0.27, 0.25, 0.3, 24), trunks, body, 0, 0.94, 0);
    tr.scale.z = 0.68;
    const band = part(new THREE.CylinderGeometry(0.275, 0.272, 0.09, 24), white, body, 0, 1.08, 0);
    band.scale.z = 0.7;

    // Torso: abs, chest, pecs, traps, shoulders
    const torso = new THREE.Group();
    torso.position.y = WAIST_Y;
    body.add(torso);
    part(roundedBox(0.42, 0.3, 0.25, 0.11), skin, torso, 0, 0.15, 0);
    part(roundedBox(0.58, 0.3, 0.3, 0.14), skin, torso, 0, 0.42, 0);
    for (const sx of [-1, 1]) {
      part(new THREE.SphereGeometry(0.12, 16, 12), skin, torso, sx * 0.12, 0.43, 0.1).scale.set(1.1, 0.75, 0.5);
      part(new THREE.SphereGeometry(0.11, 16, 12), skin, torso, sx * 0.34, 0.52, 0); // deltoid
      part(new THREE.SphereGeometry(0.1, 12, 10), skin, torso, sx * 0.2, 0.25, 0.05).scale.set(0.9, 1.3, 0.6); // lats
    }
    part(roundedBox(0.34, 0.1, 0.2, 0.05), skin, torso, 0, 0.59, -0.02);

    // Head
    const head = new THREE.Group();
    head.position.y = 0.72;
    torso.add(head);
    part(new THREE.CylinderGeometry(0.075, 0.09, 0.18, 14), skin, head, 0, -0.08, 0);
    part(new THREE.SphereGeometry(0.16, 24, 18), skin, head, 0, 0.13, 0).scale.set(0.95, 1.08, 1.05);
    part(roundedBox(0.22, 0.13, 0.2, 0.06), skin, head, 0, 0.03, 0.05);             // jaw
    part(roundedBox(0.045, 0.07, 0.05, 0.02), skin, head, 0, 0.1, 0.175);          // nose
    for (const sx of [-1, 1]) {
      part(new THREE.SphereGeometry(0.04, 10, 8), skin, head, sx * 0.155, 0.11, 0).scale.set(0.5, 1, 0.8); // ear
      part(new THREE.SphereGeometry(0.026, 12, 10), eyeW, head, sx * 0.058, 0.15, 0.142);
      part(new THREE.SphereGeometry(0.014, 8, 6), dark, head, sx * 0.058, 0.15, 0.164);
      const brow = part(roundedBox(0.075, 0.02, 0.025, 0.009), hairM || dark, head, sx * 0.06, 0.19, 0.155);
      brow.rotation.z = sx * -0.15;
    }
    part(roundedBox(0.11, 0.03, 0.03, 0.013), guard, head, 0, 0.035, 0.152);
    if (hairM) {
      const hair = part(new THREE.SphereGeometry(0.168, 24, 12, 0, PI * 2, 0, PI * 0.42), hairM, head, 0, 0.14, -0.01);
      hair.scale.set(0.97, 1.1, 1.08);
      hair.rotation.x = -0.25;
    }

    // Arms + gloves (positions driven every frame by poseFighter)
    const seg = (geo) => { const m = new THREE.Mesh(geo, skin); m.castShadow = true; torso.add(m); return m; };
    const arms = ['L', 'R'].map((hand) => {
      const inner = hand === 'L' ? 1 : -1;
      const g = new THREE.Group();
      torso.add(g);
      part(new THREE.SphereGeometry(0.13, 20, 16), glove, g, 0, 0, 0.03).scale.set(0.95, 1, 1.18);
      const thumb = part(new THREE.CapsuleGeometry(0.042, 0.09, 4, 10), glove, g, inner * 0.1, 0.03, 0.05);
      thumb.rotation.x = PI / 2.4;
      part(new THREE.CylinderGeometry(0.1, 0.085, 0.13, 18).rotateX(PI / 2), glove, g, 0, 0, -0.12);
      part(new THREE.CylinderGeometry(0.102, 0.102, 0.035, 18).rotateX(PI / 2), trim, g, 0, 0, -0.15);
      return {
        hand,
        upper: seg(limb(0.085, 0.07)),
        fore: seg(limb(0.07, 0.058)),
        elbow: seg(new THREE.SphereGeometry(0.07, 12, 10)),
        glove: g,
        cur: (hand === 'L' ? POSE.guardL : POSE.guardR).clone(),
      };
    });

    return {
      root, body, torso, head, legs, arms, mats, hitMats: [skin, trunks],
      walk: 0, fallen: 0, lean: 0, twist: 0, headX: 0, headY: 0, slip: 0, dip: 0,
      dispose() { root.traverse((o) => o.geometry && o.geometry.dispose()); mats.forEach((m) => m.dispose()); },
    };
  }
}
