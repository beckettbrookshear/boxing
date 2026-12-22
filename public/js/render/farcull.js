// Skips whole buildings, camps and props that are lost in the fog.
//
// Mega Mix's world has ~600 top-level groups (14,000 objects), and three.js
// works through every one of them every frame, even those hidden by fog.
// FarCull looks at each top-level group's bounds (refreshed a few groups per
// frame, so all of them about once a second) and, while all of it is past
// the fog's far edge for every player's camera, tells three.js to skip it:
// no drawing, no shadow, no matrix updates. Nothing past fog.far can be seen
// (it is drawn fully in the fog's color), so the picture doesn't change.
//
// The rest of the renderer keeps setting .visible as usual: FarCull wraps
// the property, so what the game asks for is kept and comes back when the
// group is in sight again.
import * as THREE from '../../vendor/three.module.js';

const MARGIN = 40;            // things move between bounds refreshes; stay safe
const HUGE = 350;             // ground, sea, sky: always drawn

const _box = new THREE.Box3(), _sphere = new THREE.Sphere();

export class FarCull {
  constructor(scene) {
    this.scene = scene;
    this.state = new WeakMap();   // object -> { center, radius, far, skip }
    this.next = 0;
    this.culled = 0;
  }

  // Whether a top-level object may be culled at all: only plain groups and
  // meshes whose bounds can be trusted.
  static cullable(o) {
    if (!(o.isGroup || o.isMesh) || o.frustumCulled === false) return false;
    let ok = true;
    o.traverse((c) => {
      // Instances, points and anything drawn regardless of the camera keep
      // their own rules; skinned figures change shape as they animate.
      if (c.isInstancedMesh || c.isPoints || c.isSkinnedMesh || c.isLight || c.isCamera || (c !== o && c.frustumCulled === false)) ok = false;
    });
    return ok;
  }

  track(o) {
    let s = this.state.get(o);
    if (s) return s;
    s = { center: new THREE.Vector3(), radius: Infinity, far: false, skip: !FarCull.cullable(o) };
    this.state.set(o, s);
    if (s.skip) return s;
    // Keep what the game asks for; report invisible only while far away.
    let want = o.visible;
    Object.defineProperty(o, 'visible', {
      configurable: true,
      get() { return want && !s.far; },
      set(v) { want = v; },
    });
    // A far group's matrices aren't needed; they're brought up to date the
    // frame it comes back (three.js updates the whole tree every render).
    const update = o.updateMatrixWorld;
    o.updateMatrixWorld = function (force) { if (!s.far) update.call(this, force); };
    this.measure(o, s);
    return s;
  }

  measure(o, s) {
    const far = s.far;
    s.far = false;                     // measure the real thing
    _box.makeEmpty();
    _box.setFromObject(o);
    s.far = far;
    if (_box.isEmpty()) { s.radius = Infinity; return; }
    _box.getBoundingSphere(_sphere);
    s.center.copy(_sphere.center);
    s.radius = _sphere.radius;
    if (s.radius > HUGE) s.skip = true, s.far = false;
  }

  // cameras: every player's camera this frame. fogFar: the fog's far edge.
  update(cameras, fogFar) {
    const kids = this.scene.children;
    if (!kids.length) return;
    // Refresh some bounds every frame, so moving things are re-measured
    const per = Math.max(6, Math.ceil(kids.length / 60));
    for (let n = 0; n < per; n++) {
      this.next = (this.next + 1) % kids.length;
      const o = kids[this.next], s = this.track(o);
      if (!s.skip) this.measure(o, s);
    }
    let culled = 0;
    for (const o of kids) {
      const s = this.track(o);
      if (s.skip) continue;
      let near = Infinity;
      for (const cam of cameras) near = Math.min(near, cam.position.distanceTo(s.center));
      s.far = near - s.radius > fogFar + MARGIN;
      if (s.far) culled++;
    }
    this.culled = culled;
  }
}
