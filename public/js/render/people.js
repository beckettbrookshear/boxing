// Realistic people for Mega Mix: skinned, textured 3D characters (Mixamo
// models in public/models/people, see CREDITS.txt there) instead of the round
// cartoon folks. Their clothes have real folds, seams and shading from the
// models' color and normal maps. They walk, run and stand with real motion-
// captured animations; aiming a rifle and swinging a sword bend their arms
// with code on top of that.
//
// Loaded in the background: until a model is ready, render/world.js keeps the
// cartoon figure and swaps it out when it is (fig.placeholder).
//
// To add a person: put its .glb here (a Mixamo character, so it has the
// standard "mixamorig" skeleton) and list it in PEOPLE; then add its name to
// the roles in ROLES that should use it. Models without their own Idle /
// Walk / Run animations borrow the soldier's.
import * as THREE from '../../vendor/three.module.js';

export const PEOPLE = {
  // turn: which way the model faces (0: +z, PI: -z)
  soldier:  { file: 'soldier.glb', height: 1.8, turn: Math.PI },
  michelle: { file: 'michelle.glb', height: 1.68, turn: 0 },
  // outfit: its clothes are separate parts, each recolored per person
  man:      { file: 'man.glb', height: 1.8, turn: 0, outfit: true },
};
// Who looks like whom: one of the list, picked by the person's id
export const ROLES = {
  villager: ['man', 'michelle'],
  soldier:  ['soldier'],
  duelist:  ['soldier'],
};
const FAR = 170;             // people farther than this from every player aren't drawn or animated
const RUN = 3.2;             // m/s: faster than this, they run
const WALK_SPEED = 1.5, RUN_SPEED = 5;   // how fast the clips move, at normal playback

const models = { files: new Map(), clone: null, started: false, shared: null };

export function loadPeople() {
  if (models.started) return;
  models.started = true;
  Promise.all([import('../../vendor/addons/loaders/GLTFLoader.js'), import('../../vendor/addons/utils/SkeletonUtils.js')])
    .then(([{ GLTFLoader }, { clone }]) => {
      models.clone = clone;
      const loader = new GLTFLoader();
      for (const [name, spec] of Object.entries(PEOPLE)) {
        loader.load(new URL(`../../models/people/${spec.file}`, import.meta.url).href, (g) => {
          g.scene.updateMatrixWorld(true);
          const box = new THREE.Box3().setFromObject(g.scene);
          g.scene.traverse((o) => {
            if (!o.isMesh) return;
            o.geometry.userData.keep = true;   // shared by every copy: never freed with one person
            for (const m of [].concat(o.material)) for (const k of ['map', 'normalMap', 'roughnessMap']) if (m[k]) m[k].anisotropy = 4;
          });
          const clips = {};
          for (const [key, word] of [['idle', 'idle'], ['walk', 'walk'], ['run', 'run']]) {
            const c = g.animations.find((a) => a.name.toLowerCase().includes(word));
            if (c) clips[key] = c;
          }
          const tpose = g.animations.find((a) => /t-?pose/i.test(a.name)) || null;
          models.files.set(name, { name, scene: g.scene, clips, tpose, size: box.getSize(new THREE.Vector3()), minY: box.min.y });
          // The soldier's animations, for people who have none of their own
          if (clips.idle && clips.walk && clips.run && !models.shared) models.shared = { name, clips, tpose, scene: g.scene };
        }, undefined, (err) => console.warn(`Couldn't load ${spec.file}; keeping cartoon people`, err));
      }
    })
    .catch((err) => console.warn('3D people unavailable; keeping cartoon people', err));
}

// The shared animations made to fit another skeleton. Each bone copies how
// far the soldier's bone has turned (in the world) from where it rests in a
// T-pose, starting from its own T-pose: so skeletons whose bones point or
// rest differently still move the same way. Only turning, no moving bones
// about (skeletons differ a little in size). Worked out once, 30 frames a second.
function retarget(file) {
  if (file.retargeted) return file.retargeted;
  const S = models.shared, src = models.clone(S.scene), dst = models.clone(file.scene);
  // Bones by name, without Mixamo's "mixamorig" in front (other skeletons use the same names without it)
  const bare = (n) => n.replace(/^mixamorig:?/, '');
  const bonesOf = (root) => { const m = {}; root.traverse((o) => { if (o.isBone) m[bare(o.name)] = o; }); return m; };
  const sb = bonesOf(src), order = [];
  dst.traverse((o) => { if (o.isBone && sb[bare(o.name)]) order.push(o); });
  // Rest: the T-pose (the TPose clip if there is one, else as loaded)
  const restOf = (root, scene, tpose, turn) => {
    if (tpose) { const m = new THREE.AnimationMixer(root); m.clipAction(tpose).play(); m.update(0); }
    else {
      // No T-pose clip: put the arms straight out to the sides (some models
      // rest with their arms down)
      root.updateMatrixWorld(true);
      const B = bonesOf(root), out = new THREE.Vector3();
      for (const [side, s] of [['Left', 1], ['Right', -1]]) {
        out.set(s * Math.cos(turn), 0, -s * Math.sin(turn));
        for (const b of ['Arm', 'ForeArm', 'Hand']) pointBone(B[side + b], out);
      }
    }
    root.updateMatrixWorld(true);
    const q = {};
    root.traverse((o) => { if (o.isBone) q[bare(o.name)] = o.getWorldQuaternion(new THREE.Quaternion()); });
    return q;
  };
  const Qs0 = restOf(src, S.scene, S.tpose, PEOPLE[S.name].turn || 0), Qt0 = restOf(dst, file.scene, file.tpose, PEOPLE[file.name].turn || 0);
  // Turn the motion around if the two models face different ways
  const F = new THREE.Quaternion().setFromAxisAngle(Y, (PEOPLE[file.name].turn || 0) - (PEOPLE[S.name].turn || 0)), Fi = F.clone().invert();
  const out = {}, d = new THREE.Quaternion(), pw = new THREE.Quaternion();
  for (const [key, clip] of Object.entries(S.clips)) {
    const mixer = new THREE.AnimationMixer(src), action = mixer.clipAction(clip).play();
    const n = Math.max(2, Math.ceil(clip.duration * 30) + 1), times = new Float32Array(n);
    const values = order.map(() => new Float32Array(n * 4));
    for (let f = 0; f < n; f++) {
      const t = Math.min(clip.duration, (f / (n - 1)) * clip.duration);
      times[f] = t;
      action.time = t;
      mixer.update(0);
      src.updateMatrixWorld(true);
      order.forEach((b, i) => {
        const n = bare(b.name);
        sb[n].getWorldQuaternion(d);
        d.multiply(Qs0[n].clone().invert());          // how far it's turned from its T-pose
        d.premultiply(F).multiply(Fi);
        d.multiply(Qt0[n]);                            // from the target's own T-pose
        b.parent.getWorldQuaternion(pw);
        b.quaternion.copy(pw.invert().multiply(d));
        b.updateMatrixWorld(true);
        b.quaternion.toArray(values[i], f * 4);
      });
    }
    out[key] = new THREE.AnimationClip(clip.name, clip.duration, order.map((b, i) => new THREE.QuaternionKeyframeTrack(`${b.name}.quaternion`, times, values[i])));
    mixer.stopAllAction();
    mixer.uncacheRoot(src);
  }
  file.retargeted = out;
  return out;
}

// Which model a person of this role gets, or null if there's none for it
export function modelFor(role, id = 0) {
  const list = ROLES[role];
  return list ? list[Math.abs(id) % list.length] : null;
}

// Loaded (with animations to play)?
export function peopleReady(role, id = 0) {
  const name = modelFor(role, id);
  const f = name && models.files.get(name);
  return !!(f && models.clone && (f.clips.idle || models.shared));
}

const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), tmpQ2 = new THREE.Quaternion();
const Y = new THREE.Vector3(0, 1, 0);

// A person: { root, body, model, mixer, actions, bones, mats, ... } with the
// same fields the cartoon figures have (arms, legs, hand: harmless stand-ins
// here), so code that pokes at those still works.
//   tint: a color mixed into their clothes (soldiers' team colors)
//   weapon: a mesh to hold in the right hand (rifle, sword)
export function realFigure(role, e, { tint = null, tintAmount = 0.45, weapon = null } = {}) {
  const name = modelFor(role, e.id);
  const src = models.files.get(name), spec = PEOPLE[name];
  const obj = models.clone(src.scene);
  // A little different in height from one person to the next
  const vary = 0.94 + ((e.id * 7919) % 13) / 100;
  const k = (spec.height * vary) / src.size.y;
  obj.scale.multiplyScalar(k);
  obj.position.y = -src.minY * k;
  const mats = [];
  const tintColor = tint != null ? new THREE.Color(0xffffff).lerp(new THREE.Color(tint), tintAmount) : null;
  // Townspeople: each a slightly different shade, so a crowd isn't all one copy
  const shade = role === 'villager' ? 0.86 + ((e.id * 104729) % 15) / 100 : 1;
  // Separate clothes: each person their own colors (shirt, trousers, shoes)
  const pick = (list, salt) => new THREE.Color(list[Math.abs(e.id * 2654435761 + salt) % list.length]);
  const outfit = spec.outfit ? {
    top: pick([0xffffff, 0xc84a3a, 0x3a6ac8, 0x4a9a5a, 0xe8c050, 0x8a5ac8, 0xe08a40, 0x50b8c0, 0xd06a9a], 1),
    bottom: pick([0xffffff, 0x3a4a6a, 0x5a4a3a, 0x2a2a2a, 0x8a7a5a, 0x4a5a3a], 7),
    shoes: pick([0xffffff, 0x3a2a1a, 0x2a2a2a, 0x8a5a3a], 13),
  } : null;
  obj.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    const own = [].concat(o.material).map((m) => {
      const c = m.clone();
      if (tintColor && !/visor/i.test(c.name)) c.color.multiply(tintColor);
      if (outfit) {
        if (/outfit_top/i.test(c.name)) c.color.copy(outfit.top);
        else if (/outfit_bottom/i.test(c.name)) c.color.copy(outfit.bottom);
        else if (/footwear/i.test(c.name)) c.color.copy(outfit.shoes);
      }
      if (!/eye|teeth/i.test(c.name)) c.color.multiplyScalar(shade);
      mats.push(c);
      return c;
    });
    o.material = own.length === 1 ? own[0] : own;
  });
  const root = new THREE.Group(), body = new THREE.Group();
  obj.rotation.y = -(spec.turn || 0);   // people here face +z before turning
  body.add(obj);
  root.add(body);
  root.rotation.order = 'YXZ';
  const bones = {};
  obj.traverse((o) => { if (o.isBone) bones[o.name.replace(/^mixamorig:?/, '')] = o; });

  const mixer = new THREE.AnimationMixer(obj);
  const clips = src.clips.idle ? src.clips : retarget(src);
  const actions = {};
  for (const key of ['idle', 'walk', 'run']) if (clips[key]) actions[key] = mixer.clipAction(clips[key]);
  // Not everyone in step: start each one somewhere in its loop
  mixer.setTime(((e.id * 0.37) % 1) * 2);

  if (weapon && bones.RightHand) {
    // The hand bone counts in centimeters; the weapon was made in meters
    const holder = new THREE.Group();
    holder.add(weapon);
    root.updateMatrixWorld(true);
    holder.scale.setScalar(1 / (bones.RightHand.getWorldScale(tmpV).y || 1));
    holder.rotation.x = Math.PI;      // the weapon points along the fingers
    holder.position.y = 8;            // into the palm (centimeters, along the hand)
    bones.RightHand.add(holder);
    weapon.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  }
  const stand = () => new THREE.Object3D();
  return {
    root, body, model: obj, mixer, actions, bones, mats, real: true, smooth: true, cur: null,
    arms: [stand(), stand()], legs: [stand(), stand()], hand: stand(), offHand: stand(), head: stand(),
    last: null, speed: 0, kind: e.kind,
  };
}

function play(fig, key, rate) {
  const a = fig.actions[key] || fig.actions.idle;
  if (!a) return;
  a.timeScale = rate;
  if (fig.cur === a) return;
  a.reset().play();
  if (fig.cur) a.crossFadeFrom(fig.cur, 0.25, false);
  fig.cur = a;
}

// Turn a bone so it points (its own +y, the way bones run) along a world
// direction, keeping the twist it has from the animation. Its parents must
// have up-to-date world matrices.
function pointBone(bone, dir, amount = 1) {
  if (!bone) return;
  bone.updateWorldMatrix(true, false);
  bone.getWorldQuaternion(tmpQ);
  const now = tmpV2.copy(Y).applyQuaternion(tmpQ).normalize();
  tmpQ2.setFromUnitVectors(now, dir);
  if (amount < 1) tmpQ2.slerp(new THREE.Quaternion(), 1 - amount);
  tmpQ.premultiply(tmpQ2);                     // the new world rotation
  bone.parent.getWorldQuaternion(tmpQ2).invert();
  bone.quaternion.copy(tmpQ2.multiply(tmpQ));
  bone.updateWorldMatrix(false, false);
}

// Where a person stands and what they're doing, each frame. views: the
// players' heroes (people far from all of them aren't animated).
//   pose: null, 'aim' (rifle up, toward where they face), 'windup' (sword
//   raised), 'strike' (sword swung down), 'guard'
export function poseReal(fig, e, dt, heroes, pose = null) {
  const near = heroes.some((h) => Math.abs(h.x - e.x) < FAR && Math.abs(h.z - e.z) < FAR);
  fig.root.visible = near;
  if (fig.shadow) fig.shadow.visible = near;
  if (!near) { fig.last = null; return; }
  fig.root.position.set(e.x, 0, e.z);
  if (fig.shadow) fig.shadow.position.set(e.x, 0.015, e.z);
  let d = Math.PI / 2 - e.face - fig.root.rotation.y;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  fig.root.rotation.y += d * Math.min(1, dt * 10);
  fig.root.rotation.x = 0;
  const flash = e.hurtT > 0 ? 0.5 : 0;
  for (const m of fig.mats) if (m.emissive) m.emissive.setRGB(flash, flash * 0.25, flash * 0.25);

  // How fast they're really going (smoothed), to pick walk or run
  if (fig.last && dt > 0) fig.speed += (Math.hypot(e.x - fig.last.x, e.z - fig.last.z) / dt - fig.speed) * Math.min(1, dt * 8);
  fig.last = { x: e.x, z: e.z };

  if (e.alive === false) {
    // Fall over backwards and sink away
    const k = Math.min(1, (e.deadT || 0) / 0.5);
    fig.root.rotation.x = -k * Math.PI / 2;
    fig.root.position.y = -Math.max(0, (e.deadT || 0) - 0.7) * 1.2;
    if (fig.shadow) fig.shadow.visible = (e.deadT || 0) < 0.8;
    play(fig, 'idle', 0);
    fig.mixer.update(dt);
    return;
  }
  const moving = e.moving !== false && fig.speed > 0.4;
  if (!moving) play(fig, 'idle', 1);
  else if (fig.speed > RUN) play(fig, 'run', Math.min(1.6, Math.max(0.7, fig.speed / RUN_SPEED)));
  else play(fig, 'walk', Math.min(1.8, Math.max(0.6, fig.speed / WALK_SPEED)));
  fig.mixer.update(dt);

  if (!pose) return;
  // Arms on top of the animation
  fig.root.updateMatrixWorld(true);
  const yaw = fig.root.rotation.y;
  const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  const right = new THREE.Vector3(-Math.cos(yaw), 0, Math.sin(yaw));
  const B = fig.bones;
  if (pose === 'aim') {
    // Rifle up to the shoulder: right arm forward, left hand under the barrel
    pointBone(B.RightArm, tmpV.copy(fwd).addScaledVector(right, -0.15).setY(-0.05).normalize());
    pointBone(B.RightForeArm, fwd);
    pointBone(B.LeftArm, tmpV.copy(fwd).addScaledVector(right, 0.55).setY(-0.15).normalize());
    pointBone(B.LeftForeArm, tmpV.copy(fwd).addScaledVector(right, 0.15).normalize());
  } else if (pose === 'windup') {
    pointBone(B.RightArm, tmpV.copy(fwd).multiplyScalar(-0.2).setY(1).normalize());
    pointBone(B.RightForeArm, tmpV.copy(fwd).multiplyScalar(-0.6).setY(0.8).normalize());
  } else if (pose === 'strike') {
    pointBone(B.RightArm, tmpV.copy(fwd).setY(-0.35).normalize());
    pointBone(B.RightForeArm, tmpV.copy(fwd).setY(-0.5).normalize());
  } else if (pose === 'guard') {
    pointBone(B.RightArm, tmpV.copy(fwd).addScaledVector(right, -0.6).setY(-0.2).normalize());
    pointBone(B.RightForeArm, tmpV.copy(right).multiplyScalar(-1).add(fwd).setY(0.5).normalize());
  } else if (pose === 'ready') {
    // Sword held out in front, a little low
    pointBone(B.RightArm, tmpV.copy(fwd).multiplyScalar(0.5).addScaledVector(right, 0.1).setY(-0.85).normalize());
    pointBone(B.RightForeArm, tmpV.copy(fwd).setY(-0.1).normalize());
  }
}
