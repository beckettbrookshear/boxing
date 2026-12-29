// Elytra for Mega Mix: glider wings, like Minecraft's. There's a pair in the
// chest outside your home, and every town's Boatwright sells them (and the
// firework rockets that push you along).
//
//   Space (LT / RT on a controller) on the ground: take off, using a firework
//   In the air: look where you want to go. Down is fast, up is slow (pull up
//   too long and you stall). Space again: another firework, for a big push
//   View / C: first person or from behind
//   Come down on open land to land. A hard landing, or flying into a tree or
//   a wall, hurts. Roofs, hills and treetops bounce you off, water washes you
//   back to the shore.
//
// The flying is Minecraft's own sums: 20 steps a second, speeds in meters a
// step. While you're flying h.glide is set, and h.elev is how high you are.
import { groundAt, HOME, insideHome, LAND_Y, WORLD_R } from './world.js';
import { hasPower } from './orbs.js';
import { rules } from './addons.js';

const TICK = 0.05, G = 0.08;
const BOOST_T = 1.3;                        // how long one firework pushes
const TURN = 1.8, TILT = 1.4;               // left stick / WASD steering (radians a second)
const PITCH_MAX = 1.25, MOUSE = 0.0024, LOOK_YAW = 2.8, LOOK_PITCH = 1.7;
const CEILING = 260;
export const CHEST_FIREWORKS = 20, PACK_FIREWORKS = 10;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const endless = (w) => rules.endlessFireworks || w.testMode;

// What you'd touch flying down at (x, z): the ground, or the top of whatever stands there
function surface(w, h, x, z) {
  const g = groundAt(x, z);
  let top = g.h, kind = g.kind;
  if (g.crater) return { top, kind };
  if (insideHome(x, z)) return { top: LAND_Y + HOME.h + 1.6, kind: 'top' };
  if (w.heist && w.heist.buildingAt(x, z)) return { top: LAND_Y + 5, kind: 'top' };
  if (kind === 'land' && !hasPower(h, 'ghost') && w.blocked(x, z, 0)) {
    // Trees and poles are thin and tall, houses and rocks wide, walls low
    for (const s of w.solids) {
      if (s.box ? Math.abs(x - s.x) > s.w / 2 || Math.abs(z - s.z) > s.d / 2 : Math.hypot(s.x - x, s.z - z) > s.r) continue;
      const t = LAND_Y + (s.box ? 4.5 : s.r < 1.4 ? 6.5 : 8);
      if (t > top) { top = t; kind = 'top'; }
    }
  }
  return { top, kind };
}

function nearestLand(w, x, z, r) {
  for (let d = 0; d <= 900; d += d < 20 ? 1 : 4) {
    const n = d ? Math.max(8, Math.round(d * 0.8)) : 1;
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
      if (groundAt(px, pz).kind === 'land' && surface(w, {}, px, pz).kind === 'land' && !w.blocked(px, pz, r + 0.1)) return { x: px, z: pz };
    }
  }
  return null;
}

// Space on foot. True if you took off.
export function takeOff(w, h) {
  if (!h.elytra || h.glide || h.placing || h.rollT > 0 || h.jail) return false;
  if (insideHome(h.x, h.z) || (w.heist && w.heist.buildingAt(h.x, h.z, 0.3)) || w.mines.list.some((m) => w.mines.inTunnel(m, h.x, h.z))) return false;   // not under a roof
  if (!(h.fireworks > 0) && !endless(w)) { w.emit('nope', { why: 'fireworks', hero: h }); return false; }
  startGlide(w, h, 0.5);
  h.pitch = 1;
  firework(w, h);
  return true;
}

// Open your wings where you are (vy: a push upward). Also for jumping off a sniper tower
export function startGlide(w, h, vy = 0) {
  h.glide = { vx: Math.cos(h.face) * 0.4, vy, vz: Math.sin(h.face) * 0.4, acc: 0, t: 0, boostT: 0, auto: true, bonkT: 0, agl: 0, speed: 0, roll: 0, from: { x: h.x, z: h.z } };
  h.use = null; h.moving = false; h.rollT = 0; h.scope = null;
  w.emit('glideStart', { hero: h });
}

export function firework(w, h) {
  const g = h.glide;
  if (!g || g.boostT > BOOST_T - 0.3) return false;
  if (!endless(w)) {
    if (!(h.fireworks > 0)) { w.emit('nope', { why: 'fireworks', hero: h }); return false; }
    h.fireworks--;
  }
  g.boostT = BOOST_T;
  w.emit('firework', { hero: h, left: h.fireworks });
  return true;
}

// One Minecraft step: how the wings change your speed
function step(h, g) {
  const cp = Math.cos(h.pitch), sp = Math.sin(h.pitch), lx = Math.cos(h.face) * cp, lz = Math.sin(h.face) * cp;
  const hv = Math.hypot(g.vx, g.vz), c2 = cp * cp;
  g.vy += G * rules.gravity * (-1 + c2 * 0.75);
  if (g.vy < 0) { const d = g.vy * -0.1 * c2; g.vx += lx * d / cp; g.vy += d; g.vz += lz * d / cp; }        // falling turns into going forward
  if (sp > 0) { const d = hv * sp * 0.04; g.vx -= lx * d / cp; g.vy += d * 3.2; g.vz -= lz * d / cp; }       // pulling up trades speed for height
  g.vx += (lx / cp * hv - g.vx) * 0.1; g.vz += (lz / cp * hv - g.vz) * 0.1;                                // your path swings round to where you look
  g.vx *= 0.99; g.vy *= 0.98; g.vz *= 0.99;
  if (g.boostT > 0) {
    const m = 1.5 * rules.glideSpeed;
    g.vx += lx * 0.1 + (lx * m - g.vx) * 0.5; g.vy += sp * 0.1 + (sp * m - g.vy) * 0.5; g.vz += lz * 0.1 + (lz * m - g.vz) * 0.5;
  }
}

function stop(w, h, type, info = {}) {
  h.glide = null;
  h.pitch = 0;
  h.elev = groundAt(h.x, h.z).h - LAND_Y;
  w.emit(type, { hero: h, at: { x: h.x, z: h.z }, ...info });
}

// Every frame while you're flying (instead of updateHero)
export function updateGlide(w, h, s, dt) {
  const g = h.glide;
  g.t += dt;
  h.calmT += dt;
  for (const k of ['hurtT', 'safeT', 'swingT', 'shootT', 'attackCD', 'shootCD', 'rollCD']) h[k] = Math.max(0, h[k] - dt);
  g.bonkT = Math.max(0, g.bonkT - dt);
  h.use = null; h.moving = false;
  const press = !!s.block && !h.wingWas;
  h.wingWas = !!s.block;
  if (s.camToggle) h.glideEyes = !h.glideEyes;
  if (s.power) w.emit('powersOpen', { hero: h });

  // Steering: look (mouse, right stick, arrows), or the left stick / WASD
  const turn = (s.lookX || 0) * LOOK_YAW + (s.moveX || 0) * TURN;
  const yaw = turn * dt + (s.mouseDX || 0) * MOUSE;
  const tilt = ((s.lookY || 0) * LOOK_PITCH + (s.moveY || 0) * TILT) * dt - (s.mouseDY || 0) * MOUSE;
  if (tilt) g.auto = false;
  h.face = wrap(h.face + yaw);
  h.pitch = clamp((h.pitch || 0) + tilt, -PITCH_MAX, PITCH_MAX);
  // After taking off, level out by yourself until you steer up or down
  if (g.auto && g.boostT < 0.35) h.pitch += (0 - h.pitch) * Math.min(1, 3 * dt);
  g.roll += (clamp(dt > 0 ? yaw / dt : 0, -2, 2) * 0.35 - g.roll) * Math.min(1, 6 * dt);
  if (press) firework(w, h);
  g.boostT = Math.max(0, g.boostT - dt);

  for (g.acc += dt; g.acc >= TICK; g.acc -= TICK) step(h, g);

  // The edge of the world, and as high as you can go: turned back
  if (Math.hypot(h.x, h.z) > WORLD_R * 0.97 && g.vx * h.x + g.vz * h.z > 0) { h.face = Math.atan2(-h.z, -h.x); const v = Math.hypot(g.vx, g.vz); g.vx = Math.cos(h.face) * v; g.vz = Math.sin(h.face) * v; }
  if (h.elev > CEILING) g.vy = Math.min(g.vy, 0);

  for (let i = 0; i < 3; i++) {
    const k = dt / TICK / 3, nx = h.x + g.vx * k, nz = h.z + g.vz * k, y = LAND_Y + h.elev;
    const to = surface(w, h, nx, nz);
    if (to.top > y + 1) {
      // Into the side of something: knocked back, and it hurts if you were fast
      const v = Math.hypot(g.vx, g.vz);
      g.vx *= -0.35; g.vz *= -0.35; g.boostT = 0;
      if (g.bonkT <= 0) {
        g.bonkT = 0.6;
        w.emit('glideBonk', { hero: h, at: { x: h.x, z: h.z }, y });
        if (v > 0.5) w.hurtHero(Math.round((v - 0.4) * 22), null, h);
        if (!h.alive) return;
      }
      continue;
    }
    h.x = nx; h.z = nz; h.elev += g.vy * k;
    if (LAND_Y + h.elev > to.top || (g.vy > 0 && to.kind === 'land')) continue;
    if (to.kind === 'land') {
      const fall = -g.vy * 20;     // meters a second
      stop(w, h, 'glideLand', { hard: fall > 14 });
      if (fall > 14) { h.safeT = 0; w.hurtHero(Math.round((fall - 12) * 2.5), null, h); }
      return;
    }
    if (to.kind === 'sea') {
      const p = nearestLand(w, h.x, h.z, h.r) || g.from, splash = { x: h.x, z: h.z };
      h.x = p.x; h.z = p.z;
      stop(w, h, 'glideSplash', { splash });
      return;
    }
    // A roof, a hill or the treetops: bounce off and keep going
    h.elev = to.top - LAND_Y + 0.05;
    const v = Math.max(0.45, Math.hypot(g.vx, g.vz) * 0.8);
    g.vx = Math.cos(h.face) * v; g.vz = Math.sin(h.face) * v; g.vy = 0.35;
    w.emit('glideBounce', { hero: h, at: { x: h.x, z: h.z }, y: to.top });
  }
  g.speed = Math.hypot(g.vx, g.vy, g.vz) * 20;
  g.agl = Math.max(0, LAND_Y + h.elev - groundAt(h.x, h.z).h);
}
