// Knockdown, lying on the canvas, struggling during the count, and getting back up,
// as full-body keyframes shared by every graphics tier.
//
// Pose fields (radians / meters):
//   hipH, hipZ  where the hips are: height above the canvas, and forward offset from the feet
//   pitch       whole body tipping forward (+) / backward (-) around the hips
//   roll        whole body turning onto its side (around the spine)
//   tL,kL,tR,kR left/right hip (- = thigh forward) and knee (+ = bent)
//   lean, head, headY   torso and head angles relative to the body
//   L, R        glove positions in torso space (x right, y up, z forward)

// Falling: stagger, legs buckle, sit down hard, back hits the canvas, settle.
const FALL = [
  [0.00, { hipH: 0.84, hipZ: -0.06, pitch: -0.12, roll: 0, lean: -0.2, head: -0.5, headY: 0.2, tL: -0.3, kL: 0.55, tR: -0.2, kR: 0.45, L: [-0.3, 0.3, 0.25], R: [0.3, 0.32, 0.22] }],
  [0.30, { hipH: 0.72, hipZ: -0.1, pitch: 0.06, roll: 0.1, lean: 0.25, head: 0.45, headY: 0.3, tL: -0.95, kL: 1.55, tR: -0.75, kR: 1.35, L: [-0.3, 0.0, 0.15], R: [0.32, 0.02, 0.12] }],
  [0.55, { hipH: 0.17, hipZ: -0.32, pitch: -0.45, roll: 0.15, lean: 0.2, head: 0.3, headY: 0.2, tL: -1.45, kL: 0.9, tR: -1.2, kR: 0.36, L: [-0.42, 0.18, -0.02], R: [0.44, 0.22, 0] }],
  [0.85, { hipH: 0.16, hipZ: -0.42, pitch: -1.52, roll: 0.1, lean: 0, head: -0.3, headY: 0.3, tL: -0.68, kL: 1.6, tR: -0.18, kR: 0.47, L: [-0.66, 0.6, -0.06], R: [0.62, 0.5, -0.06] }],
  [1.30, { hipH: 0.16, hipZ: -0.44, pitch: -1.56, roll: 0.18, lean: 0.02, head: 0.05, headY: 0.55, tL: -0.75, kL: 1.7, tR: -0.12, kR: 0.35, L: [-0.62, 0.75, -0.06], R: [0.56, 0.3, -0.06] }],
];
const SETTLED = 1.3;

// Struggling during the count: propped up on both hands, knees up.
const SIT = { hipH: 0.17, hipZ: -0.42, pitch: -0.95, roll: 0, lean: 0.3, head: 0.3, headY: 0, tL: -1.4, kL: 1.9, tR: -0.85, kR: 0.6, L: [-0.3, -0.06, -0.45], R: [0.3, -0.06, -0.45] };

// Getting up from flat on the back: push up on the hands, sit forward, fold the rear
// leg under, one knee, rise into the stance.
// The last key is the tier's own standing stance (filled in at runtime).
const GETUP = [
  [0.00, FALL[FALL.length - 1][1]],
  [0.30, SIT],
  [0.65, { hipH: 0.26, hipZ: -0.34, pitch: -0.15, roll: -0.25, lean: 0.55, head: 0.25, headY: -0.2, tL: -2.25, kL: 2.35, tR: -1.05, kR: 2.75, L: [-0.28, 0.2, 0.38], R: [0.42, -0.12, 0.28] }],
  [1.05, { hipH: 0.5, hipZ: -0.22, pitch: 0.08, roll: -0.08, lean: 0.3, head: 0.2, headY: -0.1, tL: -1.65, kL: 1.57, tR: -0.08, kR: 1.5, L: [-0.16, 0.05, 0.42], R: [0.34, -0.1, 0.12] }],
  [1.45, { hipH: 0.84, hipZ: -0.08, pitch: 0.12, roll: 0, lean: 0.15, head: 0.1, headY: 0, tL: -0.9, kL: 1.1, tR: -0.35, kR: 0.75, L: [-0.24, 0.36, 0.3], R: [0.26, 0.32, 0.26] }],
];
export const GETUP_ANIM_TIME = 1.8;

const ease = (t) => t * t * (3 - 2 * t);
const clamp01 = (t) => Math.max(0, Math.min(1, t));

export function mix(a, b, k) {
  const o = {};
  for (const key in a) {
    const x = a[key], y = b[key];
    o[key] = Array.isArray(x) ? x.map((xi, i) => xi + (y[i] - xi) * k) : x + (y - x) * k;
  }
  return o;
}

function sample(keys, t) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [t1, p1] = keys[i];
    if (t <= t1) {
      const [t0, p0] = keys[i - 1];
      return mix(p0, p1, ease((t - t0) / (t1 - t0)));
    }
  }
  return keys[keys.length - 1][1];
}

// f: the fighter; effort: 0..1 how close they are to beating the count;
// stand: the tier's standing pose in the same format; time: for breathing/struggling.
export function downPose(f, effort, stand, time) {
  if (f.state === 'getup') {
    return sample([...GETUP, [GETUP_ANIM_TIME, stand]], f.stateT);
  }
  let p = sample(FALL, f.stateT);
  const settled = clamp01((f.stateT - SETTLED) / 0.4);
  if (settled > 0) {
    p = mix(p, p, 0);
    p.lean += Math.sin(time * 2.2) * 0.03 * settled; // heavy breathing
    if (f.state === 'down' && effort > 0) {
      const e = ease(clamp01(effort)) * settled;
      p = mix(p, SIT, e);
      // Struggling: wobble while pushing up
      const s = e * (1 - e) * 4;
      p.lean += Math.sin(time * 7) * 0.05 * s;
      p.roll += Math.sin(time * 3.1) * 0.12 * s;
      p.head += Math.sin(time * 4.3) * 0.08 * s;
    }
  }
  return p;
}
