// Battle Robots (game/ranch.js BUILDS.warbot): armored robots you build on
// your land that help you beat the Red Army. Each one follows a player
// everywhere (walking, or flying on its jetpack to keep up, even behind your
// jet), and fights anything hostile near it: Red Army soldiers, monsters and
// Red Army planes. It zaps with a laser cannon and fires a mini rocket now
// and then. Red soldiers shoot back (game/warzones.js counts it as one of the
// blue side); badly hurt, it flies home to your land for repairs, then comes
// back to you. Lives in ranch.animals; drawn by render/ranch.js.

import { BUILDS } from './ranch.js';
import { LAND_Y } from './world.js';

export const BOT_HP = 160;
const RANGE = 32, AIR_RANGE = 70;      // how far it shoots (at planes, from the air)
const ZAP_CD = 0.55, ZAP_DMG = 22;     // the laser cannon
const ROCKET_CD = 5, ROCKET_R = 3.5, ROCKET_DMG = 45;
const WALK = 6, FLY = 22;              // m/s (it keeps up with vehicles too)
const REPAIR_AT = 0.3, HEAL = 14;      // goes home below 30%; heals this much a second there
const rand = (a, b) => a + Math.random() * (b - a);

export const isWarbot = (a) => !!(BUILDS[a.type] && BUILDS[a.type].warbot);
// Your Battle Robots that are out fighting near a spot (for game/warzones.js)
export function botsNear(w, x, z, r) {
  if (!w.ranch) return [];
  return w.ranch.animals.filter((a) => isWarbot(a) && a.hp > 0 && !a.fixing && Math.hypot(a.x - x, a.z - z) < r);
}
// One got hit (by a Red Army soldier: game/warzones.js hurtAlly)
export function hurtBot(w, a, dmg) {
  if (a.fixing || a.hp <= 0) return;
  a.hp = Math.max(0, a.hp - dmg * 0.6);   // armor
  a.hurtT = 0.2;
  if (a.hp <= BOT_HP * REPAIR_AT) {
    a.fixing = true;
    w.emit('warbotHurt', { bot: a, hero: w.heroes[a.leader] || w.hero, down: a.hp <= 0 });
  }
}

export function updateWarbot(r, a, dt) {
  const w = r.w;
  if (a.hp == null) a.hp = BOT_HP;
  a.leader = a.leader ?? (r.animals.filter(isWarbot).indexOf(a) % Math.max(1, w.heroes.length));
  const h = w.heroes[a.leader] || w.hero;
  a.zapCD = (a.zapCD ?? rand(0, ZAP_CD)) - dt;
  a.rocketCD = (a.rocketCD ?? rand(1, ROCKET_CD)) - dt;
  a.hurtT = Math.max(0, (a.hurtT || 0) - dt);
  a.zapT = Math.max(0, (a.zapT || 0) - dt);
  a.alt = a.alt ?? 0;
  a.target = null;
  a.alive = !a.fixing;   // red soldiers aim at it while it's out fighting
  // Repairs: fly home, mend, then back out
  if (a.fixing) {
    const d = flyTo(a, a.home.x, a.home.z, dt, FLY * 0.6, 0);
    if (d < 1) {
      a.hp = Math.min(BOT_HP, a.hp + HEAL * dt);
      a.working = true;
      if (a.hp >= BOT_HP) { a.fixing = false; a.working = false; w.emit('warbotFixed', { bot: a, hero: h }); }
    }
    return;
  }
  a.working = false;
  // Where to be: beside your player (behind your vehicle, up in the air if
  // you're flying). Waits at home while you're in your tunnels or a building.
  const away = !h || !h.alive || h.under || h.inBuilding || h.inRocket;
  let gx, gz, galt = 0, fast = false;
  if (away) { gx = a.home.x; gz = a.home.z; }
  else if (h.inJet) {
    const j = w.jets[a.leader] || w.jet, side = a.id % 2 ? 1 : -1, k = (a.id % 3) + 1;
    gx = j.x - Math.sin(j.yaw) * 8 * k + Math.cos(j.yaw) * 5 * side;
    gz = j.z - Math.cos(j.yaw) * 8 * k - Math.sin(j.yaw) * 5 * side;
    galt = j.landed ? 0 : Math.max(0, Math.min(40, (j.agl ?? 10) - 2));
    fast = true;
  } else {
    const ang = (a.id * 2.4) % (Math.PI * 2), rr = 3 + (a.id % 3);
    gx = h.x + Math.cos(ang) * rr; gz = h.z + Math.sin(ang) * rr;
  }
  // Fight: the nearest enemy in range (soldiers and monsters; planes from the air)
  const enemy = !away && pickTarget(w, a);
  if (enemy) {
    a.target = enemy;
    a.face = Math.atan2(enemy.z - a.z, enemy.x - a.x);
    if (a.zapCD <= 0) zap(w, a, enemy, h);
    if (a.rocketCD <= 0) rocket(w, a, enemy, h);
    // Step up a little closer if it's far, but stay near your player
    if (!enemy.plane && Math.hypot(enemy.x - a.x, enemy.z - a.z) > RANGE * 0.7) { gx = (gx + enemy.x) / 2; gz = (gz + enemy.z) / 2; }
  }
  const d = Math.hypot(gx - a.x, gz - a.z);
  const fly = fast || d > 14 || galt > 1 || (enemy && enemy.plane);
  const speed = fast ? Math.max(FLY, Math.abs((w.jets[a.leader] || w.jet).speed) * 1.15 + 6) : fly ? FLY : WALK;
  if (d > 0.6) flyTo(a, gx, gz, dt, speed, fly ? Math.max(4, galt, enemy && enemy.plane ? 12 : 0) : 0, !enemy);
  else { a.moving = false; a.alt = Math.max(0, a.alt - 6 * dt); }
  // Way off (a long flight, a respawn): catch up at once
  if (d > 400) { a.x = gx; a.z = gz; }
}

// Move toward a spot at a height; returns how far it still has to go
function flyTo(a, x, z, dt, speed, alt, face = true) {
  const dx = x - a.x, dz = z - a.z, d = Math.hypot(dx, dz);
  a.alt += Math.max(-8 * dt, Math.min(10 * dt, alt - a.alt));
  if (d < 0.3) { a.moving = false; return d; }
  const step = Math.min(d, speed * dt);
  a.x += dx / d * step; a.z += dz / d * step;
  if (face) a.face = Math.atan2(dz, dx);
  a.moving = true;
  a.walk = (a.walk || 0) + step * 3;
  return d;
}

function pickTarget(w, a) {
  let best = null, bd = RANGE;
  for (const m of w.mobs) {
    if (!m.alive || m.boxer || m.gone || m.friendly) continue;
    const d = Math.hypot(m.x - a.x, m.z - a.z);
    if (d < bd) { bd = d; best = m; }
  }
  if (best) return best;
  // Red Army planes overhead
  let pd = AIR_RANGE;
  for (const p of (w.war && w.war.planes) || []) {
    if (!p.alive) continue;
    const d = Math.hypot(p.x - a.x, p.z - a.z, (p.y || 0) - LAND_Y - a.alt);
    if (d < pd) { pd = d; best = { plane: p, x: p.x, z: p.z, y: p.y }; }
  }
  return best;
}

function zap(w, a, e, h) {
  a.zapCD = ZAP_CD;
  a.zapT = 0.12;
  const from = { x: a.x + Math.cos(a.face) * 0.6, y: LAND_Y + a.alt + 1.3, z: a.z + Math.sin(a.face) * 0.6 };
  if (e.plane) {
    const hit = Math.random() < 0.5;
    if (hit) w.war.hurtPlane(e.plane, 8, h);
    w.emit('botZap', { from, to: { x: e.plane.x, y: e.plane.y, z: e.plane.z }, hit, bot: a });
    return;
  }
  w.hurtMob(e, ZAP_DMG, h, 0.4);
  w.emit('botZap', { from, to: { x: e.x, y: LAND_Y + (e.elev || 0) + 1.1, z: e.z }, hit: true, bot: a });
}

// A mini rocket from its shoulder pod (it flies like your vehicles' rockets: game/world.js updateBombs)
function rocket(w, a, e, h) {
  a.rocketCD = ROCKET_CD + rand(-1, 1);
  const y0 = LAND_Y + a.alt + 2.2, tx = e.plane ? e.plane.x : e.x, tz = e.plane ? e.plane.z : e.z, ty = e.plane ? e.plane.y : LAND_Y;
  const dx = tx - a.x, dz = tz - a.z, dy = ty - y0, d = Math.hypot(dx, dy, dz) || 1, sp = 55;
  w.bombs.push({ id: w.nextId++, kind: 'rockets', owner: h, t: 0, x: a.x, y: y0, z: a.z, vx: dx / d * sp, vy: dy / d * sp + 0.5, vz: dz / d * sp, g: 1, life: 3, r: ROCKET_R, dmg: ROCKET_DMG });
  w.emit('artyFire', { hero: h, arty: 'rockets', at: { x: a.x, y: y0, z: a.z }, bot: true });
}
