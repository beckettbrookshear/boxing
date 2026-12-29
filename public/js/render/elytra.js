// Drawing the elytra (game/elytra.js): a pair of wings on a hero's back,
// folded while they walk and spread wide while they fly, and the body lying
// flat along the way they're flying.
import * as THREE from 'three';

// One wing, hinged at the shoulder (0, 0), reaching out along +x and down the back
const EDGE = [[0, 0.06], [0.45, 0.2], [1.0, 0.18], [1.5, -0.06], [1.62, -0.42], [1.3, -0.56], [1.12, -0.86], [0.8, -0.86], [0.56, -1.16], [0.3, -1.0], [0.04, -1.08]];
const RIBS = [[1.5, -0.08], [1.24, -0.6], [0.78, -0.9], [0.3, -1.0]];

function wing(side, skin, bone) {
  const g = new THREE.Group();
  const shape = new THREE.Shape(EDGE.map(([x, y]) => new THREE.Vector2(x * side, y)));
  const m = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.03, bevelEnabled: false }), skin);
  m.castShadow = true;
  g.add(m);
  for (const [x, y] of RIBS) {
    const len = Math.hypot(x, y), rib = new THREE.Mesh(new THREE.BoxGeometry(len, 0.035, 0.05), bone);
    rib.position.set(x * side / 2, y / 2, 0.015);
    rib.rotation.z = Math.atan2(y, x * side);
    g.add(rib);
  }
  g.position.set(0.07 * side, 1.12, -0.2);
  return g;
}

export function poseElytra(fig, h, t, dt) {
  if (!fig.elytra) {
    if (!h.elytra) return;
    const skin = new THREE.MeshStandardMaterial({ color: 0x9c93bd, emissive: 0x3a3450, emissiveIntensity: 0.5, roughness: 0.6, side: THREE.DoubleSide });
    const bone = new THREE.MeshStandardMaterial({ color: 0x4d4468, roughness: 0.7 });
    fig.elytra = { wings: [wing(-1, skin, bone), wing(1, skin, bone)], open: 0, flying: false };
    fig.body.add(...fig.elytra.wings);
  }
  const E = fig.elytra, g = h.alive ? h.glide : null;
  E.open += ((g ? 1 : 0) - E.open) * Math.min(1, 9 * dt);
  if (fig.cape) fig.cape.visible = !h.elytra;
  E.wings.forEach((w, i) => {
    const side = i ? 1 : -1, o = E.open;
    w.visible = !!h.elytra;
    w.scale.set(0.3 + 0.7 * o, 0.8 + 0.2 * o, 1);
    // Folded down the back; spread, they flex a little in the wind
    w.rotation.set(0, side * (0.5 * (1 - o) + (g ? Math.sin(t * 9 + i) * 0.03 + 0.1 : 0)), -side * 0.25 * (1 - o));
  });
  if (g) {
    // Flat out along the flight path, banking into turns, arms back and legs together
    fig.body.rotation.set(Math.PI / 2 - (h.pitch || 0) - 0.12, g.roll * 1.6, 0);
    fig.body.position.y = 0.3;
    for (const [i, a] of fig.arms.entries()) { a.rotation.set(0.35, 0, (i ? 1 : -1) * 0.35); a.position.z = 0; }
    for (const [i, l] of fig.legs.entries()) l.rotation.x = 0.12 + Math.sin(t * 5 + i * 3) * 0.05;
    E.flying = true;
  } else if (E.flying) { E.flying = false; fig.body.rotation.set(0, 0, 0); fig.body.position.y = 0; }
}
