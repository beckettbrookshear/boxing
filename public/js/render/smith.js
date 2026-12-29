// Drawing the Smithy (game/smith.js): a brick furnace with a glowing mouth and
// a smoking chimney, an anvil on a stump, a trough and a sign; and the sparks
// from custom weapons' magic.
import * as THREE from 'three';
import { EFFECTS } from '../game/forged.js';

const LAND_Y = 2;

export class SmithScene {
  constructor(ws) {
    this.ws = ws;
    ws.w.on((e) => {
      if (ws.disposed) return;
      if (e.type === 'forgeFx') ws.dg.burst({ x: e.at.x, y: LAND_Y + 1, z: e.at.z }, EFFECTS[e.effect].color, 12, { speed: 2.5, up: 2.5, size: 0.1, life: 0.6 });
      if ((e.type === 'smelted' || e.type === 'forged') && this.group) ws.dg.burst({ x: this.group.position.x, y: LAND_Y + 1.2, z: this.group.position.z + 0.8 }, 0xffa030, 40, { speed: 3.5, up: 4, size: 0.1, life: 0.9 });
    });
  }

  build(at) {
    const g = new THREE.Group();
    const M = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...o });
    const B = (w, h, d, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; g.add(m); return m; };
    const brick = M(0x9a4a36), dark = M(0x5a2c22), stone = M(0x77777d), iron = M(0x3a3d45, { metalness: 0.6, roughness: 0.4 }), wood = M(0x7a4e2a);
    this.fire = new THREE.MeshBasicMaterial({ color: 0xff8a20 });
    // The furnace, its mouth and its chimney
    B(3, 0.15, 2, stone, 0, 0.07, -0.2);
    B(1.5, 1.5, 1.3, brick, -0.6, 0.85, -0.3); B(1.7, 0.18, 1.5, dark, -0.6, 1.65, -0.3); B(0.6, 1.5, 0.6, brick, -0.6, 2.4, -0.5); B(0.75, 0.15, 0.75, dark, -0.6, 3.15, -0.5);
    B(0.85, 0.7, 0.1, dark, -0.6, 0.65, 0.33); B(0.62, 0.48, 0.08, this.fire, -0.6, 0.62, 0.37);
    // The anvil on its stump, with a hammer
    B(0.5, 0.5, 0.45, wood, 0.85, 0.35, 0.15); B(0.3, 0.2, 0.28, iron, 0.85, 0.7, 0.15); B(0.85, 0.18, 0.36, iron, 0.85, 0.88, 0.15);
    B(0.05, 0.05, 0.5, wood, 0.95, 1.0, 0.2); B(0.24, 0.13, 0.13, iron, 0.95, 1.02, 0.42);
    // Sign
    const c = document.createElement('canvas'); c.width = 256; c.height = 64;
    const x = c.getContext('2d'); x.fillStyle = '#4a2c16'; x.fillRect(0, 0, 256, 64); x.fillStyle = '#ffd98a'; x.font = 'bold 36px system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('⚒️ SMITHY', 128, 34);
    const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
    B(0.08, 1.9, 0.08, wood, 0.5, 1, -0.75); B(0.08, 1.9, 0.08, wood, 1.4, 1, -0.75);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.4), new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide })); sign.position.set(0.95, 1.9, -0.7); g.add(sign);
    g.position.set(at.x, LAND_Y, at.z);
    this.ws.scene.add(g);
    this.group = g;
  }

  update(t, dt) {
    const s = this.ws.w.smith;
    if (!s || !s.spot) return;
    if (!this.group) this.build(s.spot);
    this.fire.color.setRGB(1, 0.42 + Math.sin(t * 9) * 0.08 + Math.sin(t * 23) * 0.05, 0.08);
    const cam = this.ws.views[0].camera.position, p = this.group.position;
    if (dt > 0 && Math.random() < dt * 5 && Math.hypot(cam.x - p.x, cam.z - p.z) < 70) this.ws.dg.burst({ x: p.x - 0.6, y: LAND_Y + 3.3, z: p.z - 0.5 }, 0x8a8a90, 1, { speed: 0.3, up: 1.2, size: 0.28, life: 2, grav: -0.3 });
  }
}
