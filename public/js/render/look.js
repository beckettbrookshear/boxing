// Mega Mix's finishing look: the world is drawn into an off-screen picture,
// then put on the screen through a "photo filter" that makes it brighter
// and more colorful: richer colors, warm sunshine, shadows that are soft and
// a little blue (never black), a soft glow around bright things (the sun,
// lamps, fire, explosions), a gentle S-curve for punch, and softly darker
// corners. Used by render/world.js (begin / view / end around its views).
import * as THREE from '../../vendor/three.module.js';

// How strong each part is
export const LOOK = {
  exposure: 1.14,    // overall brightness
  saturation: 1.55,  // how colorful (1 = as drawn)
  vibrance: 0.45,    // extra color for dull colors only (keeps bright ones from glaring)
  warmth: 0.035,     // sunny warm tint
  fresh: 0.3,        // yellowy greens toward fresh green
  lift: 0.08,        // soft blue fill in the shadows
  glow: 0.36,        // the glow around bright things
  glowFrom: 0.7,     // how bright something must be to glow
  punch: 0.26,       // S-curve contrast after tone mapping
  vignette: 0.2,     // darker corners
  ink: 0.5,          // soft storybook outlines around things (0 = none)
  inkFar: 220,       // outlines fade out by this far away (meters)
  paint: 0.55,       // smooths busy photo detail into painted color (0 = none)
};

const QUAD_VERT = /* glsl */`
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// Keep only the bright parts (for the glow), a little smaller
const BRIGHT_FRAG = /* glsl */`
  uniform sampler2D tSrc;
  uniform float uFrom;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tSrc, vUv).rgb;
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    gl_FragColor = vec4(c * smoothstep(uFrom, uFrom + 0.6, l), 1.0);
  }`;

// A soft blur one way (run twice: across, then down)
const BLUR_FRAG = /* glsl */`
  uniform sampler2D tSrc;
  uniform vec2 uDir;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tSrc, vUv).rgb * 0.227;
    c += texture2D(tSrc, vUv + uDir * 1.385).rgb * 0.316;
    c += texture2D(tSrc, vUv - uDir * 1.385).rgb * 0.316;
    c += texture2D(tSrc, vUv + uDir * 3.231).rgb * 0.07;
    c += texture2D(tSrc, vUv - uDir * 3.231).rgb * 0.07;
    gl_FragColor = vec4(c, 1.0);
  }`;

// Painted look: an edge-keeping smoothing (a small Kuwahara filter) that
// turns busy photo texture into clean patches of color, plus soft outlines
// where the distance jumps (the edges of things), like a storybook.
const PAINT_FRAG = /* glsl */`
  uniform sampler2D tSrc, tDepth;
  uniform vec2 uTexel;
  uniform float uPaint, uInk, uInkFar, uNear, uFar;
  varying vec2 vUv;
  float lin(vec2 uv) {
    float z = texture2D(tDepth, uv).x;
    return uNear * uFar / (uFar - z * (uFar - uNear));
  }
  void quad(vec2 o, inout vec3 best, inout float bestV) {
    vec3 m = vec3(0.0), m2 = vec3(0.0);
    for (int j = 0; j < 3; j++) for (int i = 0; i < 3; i++) {
      vec3 c = texture2D(tSrc, vUv + (o * vec2(float(i), float(j))) * uTexel).rgb;
      c = c / (1.0 + c);          // squash very bright values so the sun stays round
      m += c; m2 += c * c;
    }
    m /= 9.0;
    vec3 v = m2 / 9.0 - m * m;
    float vs = v.r + v.g + v.b;
    if (vs < bestV) { bestV = vs; best = m; }
  }
  void main() {
    vec3 src = texture2D(tSrc, vUv).rgb;
    vec3 c = src;
    if (uPaint > 0.0) {
      vec3 best = vec3(0.0); float bestV = 1e9;
      quad(vec2(-1.0, -1.0), best, bestV);
      quad(vec2( 1.0, -1.0), best, bestV);
      quad(vec2(-1.0,  1.0), best, bestV);
      quad(vec2( 1.0,  1.0), best, bestV);
      best = best / max(vec3(1e-4), 1.0 - best);
      c = mix(src, best, uPaint);
    }
    if (uInk > 0.0) {
      float d = lin(vUv);
      float dx1 = lin(vUv + vec2(uTexel.x, 0.0)), dx2 = lin(vUv - vec2(uTexel.x, 0.0));
      float dy1 = lin(vUv + vec2(0.0, uTexel.y)), dy2 = lin(vUv - vec2(0.0, uTexel.y));
      // Only where something is in front of something farther (a silhouette)
      float jump = max(max(dx1, dx2), max(dy1, dy2)) - d;
      float e = smoothstep(0.06, 0.22, jump / max(d, 0.3));
      e *= 1.0 - smoothstep(uInkFar * 0.4, uInkFar, d);
      // A darker, richer shade of the thing itself, not black
      c *= 1.0 - uInk * e;
      c = mix(c, c * vec3(0.85, 0.9, 1.15), e * uInk);
    }
    gl_FragColor = vec4(c, 1.0);
  }`;

// The filter itself (in linear light, before tone mapping; three.js adds the
// renderer's tone mapping and the screen's color space at the end)
const GRADE_FRAG = /* glsl */`
  uniform sampler2D tScene, tGlow;
  uniform float uVib;
  uniform float uExposure, uSat, uWarm, uFresh, uLift, uGlow, uPunch, uVig, uAspect;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tScene, vUv).rgb * uExposure;
    c += texture2D(tGlow, vUv).rgb * uGlow;
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = max(vec3(0.0), mix(vec3(l), c, uSat));
    // Vibrance: dull colors get more color than already-bright ones
    float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
    float satNow = (mx - mn) / max(mx, 1e-4);
    float l2 = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = max(vec3(0.0), mix(vec3(l2), c, 1.0 + uVib * (1.0 - satNow)));
    // Greens: less yellow, more fresh (only where green is clearly the main color)
    float gr = clamp((c.g - max(c.r, c.b)) / max(c.g, 1e-4) * 3.0, 0.0, 1.0);
    c.r *= 1.0 - uFresh * gr;
    c.b *= 1.0 + uFresh * 0.5 * gr;
    c *= vec3(1.0 + uWarm, 1.0 + uWarm * 0.25, 1.0 - uWarm * 0.6);
    c += uLift * vec3(0.35, 0.55, 1.0) * pow(1.0 - clamp(l, 0.0, 1.0), 3.0);
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    vec3 s = clamp(gl_FragColor.rgb, 0.0, 1.0);
    s = mix(s, s * s * (3.0 - 2.0 * s), uPunch);
    vec2 d = (vUv - 0.5) * vec2(uAspect, 1.0);
    s *= 1.0 - uVig * smoothstep(0.35, 0.95, length(d) * 1.25);
    gl_FragColor = vec4(s, 1.0);
  }`;

export class Look {
  constructor(gl) {
    this.gl = gl;
    this.size = new THREE.Vector2();
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const geo = new THREE.PlaneGeometry(2, 2);
    const mk = (frag, uniforms, toneMapped = false) => new THREE.ShaderMaterial({ vertexShader: QUAD_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, toneMapped });
    this.brightMat = mk(BRIGHT_FRAG, { tSrc: { value: null }, uFrom: { value: LOOK.glowFrom } });
    this.paintMat = mk(PAINT_FRAG, {
      tSrc: { value: null }, tDepth: { value: null }, uTexel: { value: new THREE.Vector2() },
      uPaint: { value: LOOK.paint }, uInk: { value: LOOK.ink }, uInkFar: { value: LOOK.inkFar },
      uNear: { value: 0.1 }, uFar: { value: 1000 },
    });
    this.blurMat = mk(BLUR_FRAG, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } });
    this.gradeMat = mk(GRADE_FRAG, {
      tScene: { value: null }, tGlow: { value: null },
      uExposure: { value: LOOK.exposure }, uSat: { value: LOOK.saturation }, uWarm: { value: LOOK.warmth }, uVib: { value: LOOK.vibrance }, uFresh: { value: LOOK.fresh }, uLift: { value: LOOK.lift },
      uGlow: { value: LOOK.glow }, uPunch: { value: LOOK.punch }, uVig: { value: LOOK.vignette }, uAspect: { value: 1 },
    }, true);
    this.quad = new THREE.Mesh(geo, this.gradeMat);
    this.quad.frustumCulled = false;
    this.quadScene = new THREE.Scene();
    this.quadScene.add(this.quad);
    this.ok = true;
  }

  // Off-screen pictures the size of the screen (and a quarter size for the glow)
  fit() {
    const s = this.gl.getDrawingBufferSize(new THREE.Vector2());
    if (this.rt && s.equals(this.size)) return;
    this.size.copy(s);
    this.dispose();
    const opts = { type: THREE.HalfFloatType, depthBuffer: true };
    const depthTexture = new THREE.DepthTexture(s.x, s.y);
    depthTexture.type = THREE.UnsignedIntType;
    this.rt = new THREE.WebGLRenderTarget(s.x, s.y, { ...opts, samples: 4, depthTexture });
    this.paintRT = new THREE.WebGLRenderTarget(s.x, s.y, { type: THREE.HalfFloatType, depthBuffer: false });
    const gw = Math.max(1, Math.round(s.x / 4)), gh = Math.max(1, Math.round(s.y / 4));
    this.glowA = new THREE.WebGLRenderTarget(gw, gh, { type: THREE.HalfFloatType, depthBuffer: false });
    this.glowB = this.glowA.clone();
  }

  // Before drawing the views: draw into the off-screen picture
  begin() {
    if (!this.ok) return false;
    this.fit();
    this.gl.setRenderTarget(this.rt);
    return true;
  }
  // One view's rectangle (in CSS pixels from the top left, like the screen)
  view(r, H, split, camera) {
    if (camera) { this.near = camera.near; this.far = camera.far; }
    const pr = this.gl.getPixelRatio(), rt = this.rt;
    const x = r.x * pr, y = (H - r.y - r.h) * pr, w = r.w * pr, h = r.h * pr;
    rt.viewport.set(x, y, w, h);
    rt.scissor.set(x, y, w, h);
    rt.scissorTest = split;
    this.gl.setRenderTarget(rt);   // picks up the new rectangle
  }
  // After the views: the glow, then the filtered picture onto the screen
  end() {
    const gl = this.gl, rt = this.rt;
    rt.viewport.set(0, 0, this.size.x, this.size.y);
    rt.scissorTest = false;
    const pass = (mat, target) => { this.quad.material = mat; gl.setRenderTarget(target); gl.render(this.quadScene, this.cam); };
    // The painted look (when on), into its own picture
    let scene = rt.texture;
    if (LOOK.paint > 0 || LOOK.ink > 0) {
      const p = this.paintMat.uniforms;
      p.tSrc.value = rt.texture; p.tDepth.value = rt.depthTexture;
      p.uTexel.value.set(1 / this.size.x, 1 / this.size.y);
      p.uPaint.value = LOOK.paint; p.uInk.value = LOOK.ink; p.uInkFar.value = LOOK.inkFar;
      p.uNear.value = this.near || 0.1; p.uFar.value = this.far || 1000;
      pass(this.paintMat, this.paintRT);
      scene = this.paintRT.texture;
    }
    this.brightMat.uniforms.tSrc.value = scene;
    pass(this.brightMat, this.glowA);
    const b = this.blurMat.uniforms;
    for (let k = 0; k < 2; k++) {
      b.tSrc.value = this.glowA.texture; b.uDir.value.set((1 + k) / this.glowA.width, 0); pass(this.blurMat, this.glowB);
      b.tSrc.value = this.glowB.texture; b.uDir.value.set(0, (1 + k) / this.glowA.height); pass(this.blurMat, this.glowA);
    }
    const g = this.gradeMat.uniforms;
    g.tScene.value = scene;
    g.tGlow.value = this.glowA.texture;
    g.uAspect.value = this.size.x / Math.max(1, this.size.y);
    gl.setRenderTarget(null);
    gl.setViewport(0, 0, window.innerWidth, window.innerHeight);
    pass(this.gradeMat, null);
  }

  dispose() {
    if (this.rt && this.rt.depthTexture) this.rt.depthTexture.dispose();
    for (const t of [this.rt, this.paintRT, this.glowA, this.glowB]) if (t) t.dispose();
    this.rt = this.paintRT = this.glowA = this.glowB = null;
  }
}
