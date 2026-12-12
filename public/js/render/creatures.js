// A realistic giant spider for Mega Mix (render/world.js swaps it in for the
// Dungeon's block spider): a round furry abdomen with markings, a smaller
// head-and-body, eight jointed legs that taper to thin feet, fangs and a
// cluster of glossy eyes. Same parts as the block spider ({ root, body, legs,
// head, mats, spider }), so the Dungeon's walk and attack poses move it.
import * as THREE from '../../vendor/three.module.js';

let furTex = null, furNormal = null;
// Short dark hairs on brown-black, drawn once
function fur() {
  if (furTex) return { map: furTex, normal: furNormal };
  const N = 256, c = document.createElement('canvas'), n = document.createElement('canvas');
  c.width = c.height = n.width = n.height = N;
  const x = c.getContext('2d'), y = n.getContext('2d');
  x.fillStyle = '#2a211c'; x.fillRect(0, 0, N, N);
  y.fillStyle = 'rgb(128,128,255)'; y.fillRect(0, 0, N, N);
  let s = 77;
  const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < 5000; i++) {
    const px = r() * N, py = r() * N, a = Math.PI / 2 + (r() - 0.5) * 0.9, l = 3 + r() * 7, v = 20 + r() * 70;
    x.strokeStyle = `rgba(${v + 25 | 0},${v + 12 | 0},${v | 0},0.8)`;
    x.lineWidth = 0.8 + r();
    const ex = Math.cos(a) * l, ey = Math.sin(a) * l;
    for (const [ox, oy] of [[0, 0], [N, 0], [-N, 0], [0, N], [0, -N]]) {
      x.beginPath(); x.moveTo(px + ox, py + oy); x.lineTo(px + ox + ex, py + oy + ey); x.stroke();
      // The hair's slope in the normal map
      y.strokeStyle = `rgb(${128 + Math.cos(a) * 90 | 0},${128 + Math.sin(a) * 90 | 0},220)`;
      y.lineWidth = 1;
      y.beginPath(); y.moveTo(px + ox, py + oy); y.lineTo(px + ox + ex, py + oy + ey); y.stroke();
    }
  }
  furTex = new THREE.CanvasTexture(c);
  furTex.colorSpace = THREE.SRGBColorSpace;
  furTex.wrapS = furTex.wrapT = THREE.RepeatWrapping;
  furNormal = new THREE.CanvasTexture(n);
  furNormal.wrapS = furNormal.wrapT = THREE.RepeatWrapping;
  return { map: furTex, normal: furNormal };
}

// The pattern on the abdomen: light chevrons down the back
let backTex = null;
function back() {
  if (backTex) return backTex;
  const N = 256, c = document.createElement('canvas');
  c.width = c.height = N;
  const x = c.getContext('2d');
  x.drawImage(fur().map.image, 0, 0);
  x.fillStyle = 'rgba(190,150,100,0.55)';
  for (let i = 0; i < 5; i++) {
    const v = 40 + i * 38, w = 70 - i * 10;
    x.beginPath(); x.moveTo(N / 2, v); x.lineTo(N / 2 - w / 2, v - 16); x.lineTo(N / 2 - w / 2 + 8, v - 26); x.lineTo(N / 2, v - 12);
    x.lineTo(N / 2 + w / 2 - 8, v - 26); x.lineTo(N / 2 + w / 2, v - 16); x.closePath(); x.fill();
  }
  backTex = new THREE.CanvasTexture(c);
  backTex.colorSpace = THREE.SRGBColorSpace;
  return backTex;
}

export function realSpider() {
  const root = new THREE.Group(), body = new THREE.Group();
  root.add(body);
  const F = fur();
  const hairy = new THREE.MeshStandardMaterial({ map: F.map, normalMap: F.normal, normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.85, color: 0xffffff });
  const marked = new THREE.MeshStandardMaterial({ map: back(), normalMap: F.normal, normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.8 });
  const shell = new THREE.MeshStandardMaterial({ color: 0x241a16, roughness: 0.35, metalness: 0.1 });
  const eye = new THREE.MeshStandardMaterial({ color: 0x080606, roughness: 0.05, metalness: 0.4, emissive: 0x300000 });
  const fang = new THREE.MeshStandardMaterial({ color: 0x1a120e, roughness: 0.3 });
  // Abdomen: big and round, tilted up a little at the back
  const abd = new THREE.Mesh(new THREE.SphereGeometry(0.42, 24, 16).scale(1, 0.82, 1.2), marked);
  abd.position.set(0, 0.55, -0.48);
  abd.rotation.x = -0.25;
  // The pattern faces up: turn the sphere's seam underneath
  abd.geometry.rotateX(-Math.PI / 2);
  const waist = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.16, 10).rotateX(Math.PI / 2), shell);
  waist.position.set(0, 0.47, -0.08);
  const thorax = new THREE.Mesh(new THREE.SphereGeometry(0.26, 20, 14).scale(1, 0.62, 1.15), hairy);
  thorax.position.set(0, 0.45, 0.14);
  const head = new THREE.Group();
  head.position.set(0, 0.47, 0.38);
  head.add(new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12).scale(1, 0.75, 0.9), hairy));
  // Eight eyes: two big ones in front, the rest in a row above
  for (const [x, y, z, r] of [[-0.05, 0.03, 0.12, 0.035], [0.05, 0.03, 0.12, 0.035], [-0.1, 0.07, 0.08, 0.022], [0.1, 0.07, 0.08, 0.022], [-0.03, 0.08, 0.11, 0.018], [0.03, 0.08, 0.11, 0.018], [-0.12, 0.02, 0.06, 0.016], [0.12, 0.02, 0.06, 0.016]]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), eye);
    e.position.set(x, y, z);
    head.add(e);
  }
  // Fangs, curving down and in
  for (const s of [-1, 1]) {
    const f = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.14, 8), fang);
    f.position.set(s * 0.04, -0.09, 0.1);
    f.rotation.set(Math.PI + 0.3, 0, s * 0.2);
    head.add(f);
  }
  body.add(abd, waist, thorax, head);
  // Legs: hip, a thick upper leg rising to a knee, then down to a thin foot.
  // Each leg is a group turned out from the body; the poses swing it (rotation.x).
  const legs = [];
  const seg = (len, r0, r1, mat) => new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, len, 8).translate(0, len / 2, 0), mat);
  for (let i = 0; i < 8; i++) {
    const s = i < 4 ? -1 : 1, k = i % 4;
    const p = new THREE.Group();
    p.position.set(s * 0.16, 0.44, 0.26 - k * 0.1);
    p.rotation.y = s * (0.75 - k * 0.42) + (s < 0 ? Math.PI : 0);
    // Along local +x (out from the body)
    const len = 0.95 - Math.abs(k - 1.5) * 0.08;
    const femur = seg(len * 0.45, 0.04, 0.032, hairy);
    femur.rotation.z = -1.05;                         // up and out to the knee
    p.add(femur);
    const knee = new THREE.Group();
    knee.position.set(Math.sin(1.05) * len * 0.45, Math.cos(1.05) * len * 0.45, 0);
    knee.add(new THREE.Mesh(new THREE.SphereGeometry(0.036, 8, 6), hairy));
    const shin = seg(len * 0.5, 0.032, 0.022, hairy);
    shin.rotation.z = -2.6;                           // down toward the ground
    knee.add(shin);
    const ankle = new THREE.Group();
    ankle.position.set(Math.sin(2.6) * len * 0.5, Math.cos(2.6) * len * 0.5, 0);
    const foot = seg(len * 0.25, 0.02, 0.008, shell);
    foot.rotation.z = -2.95;
    ankle.add(foot);
    knee.add(ankle);
    p.add(knee);
    body.add(p);
    legs.push(p);
  }
  root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { root, body, legs, arms: [], head, mats: [hairy, marked, shell], spider: true };
}
