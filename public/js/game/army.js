// Army: you're the sniper in a tower behind your army of CPU soldiers. The
// red army attacks in waves (soldiers, heavies, then tanks); your blue soldiers
// march out and fight them on their own, and you pick enemies off from above.
// Beat every wave to win. If too many enemies reach your base, you lose.
// Your soldiers hold a line in front of the enemy fort; the battle is won by
// beating the whole enemy army, so the sniper matters.
// Nobody shoots at the sniper. Pure game logic, drawn by render/army.js.
//
// Controls (1 player):
//   left or right stick / WASD / mouse   aim          LT / right mouse / Space / Shift   scope (hold)
//   RT / A / J / left mouse              shoot        B / K                              scope on/off
//   X / L / R                            reload       LB RB / Q E / mouse wheel          switch gun

// dmg: per hit; head: headshot multiplier; zoom: scope magnification;
// cd: time between shots; mag: shots before reloading; tank: damage multiplier
// against tanks; auto: hold to keep firing; pierce: goes through soldiers;
// blast: explosion radius.
export const GUNS = {
  classic: { name: 'Classic Sniper', icon: '🎯', desc: 'Strong and steady: 1 hit takes down a soldier', dmg: 100, head: 2, zoom: 4, cd: 1.0, mag: 5, reload: 2.3, tank: 1, kick: 1 },
  rapid:   { name: 'Rapid Marksman', icon: '⚡', desc: 'Hold to keep firing: 2 body hits, or 1 to the head', dmg: 55, head: 2, zoom: 2.6, cd: 0.22, mag: 12, reload: 2.0, tank: 0.8, auto: true, kick: 0.35 },
  thunder: { name: 'Thunder .50', icon: '💥', desc: 'Huge damage, shoots through a whole line of soldiers', dmg: 260, head: 1.5, zoom: 6, cd: 1.8, mag: 3, reload: 3.2, tank: 1.6, pierce: true, kick: 2 },
  boom:    { name: 'Boom Rifle', icon: '🧨', desc: 'Exploding shots hit everyone nearby', dmg: 90, head: 1.3, zoom: 3, cd: 1.4, mag: 4, reload: 2.8, tank: 1.2, blast: 3.6, kick: 1.4 },
};
export const GUN_IDS = Object.keys(GUNS);

// range: how far they shoot from; cd: time between shots; acc: chance to hit;
// r: body radius; baseDmg: damage to the base if they reach it.
export const UNITS = {
  rifle: { name: 'Soldier', hp: 100, speed: 2.3, range: 15, cd: [1.1, 1.8], acc: 0.32, dmg: 34, r: 0.35, baseDmg: 10 },
  heavy: { name: 'Heavy', hp: 190, speed: 1.6, range: 13, cd: [0.9, 1.4], acc: 0.3, dmg: 40, r: 0.42, scale: 1.18, baseDmg: 15 },
  tank:  { name: 'Tank', hp: 900, speed: 1.1, range: 24, cd: [3.2, 4.2], dmg: 90, splash: 2.6, r: 1.7, tank: true, baseDmg: 30 },
};

// The field runs along z: your base line at youZ, theirs at foeZ. The sniper
// tower stands behind your base, looking toward -z.
export const FIELD = { half: 20, youZ: 12, foeZ: -64 };
export const SNIPER = { x: 0, y: 9, z: 20 };
export const WAVES = 5;
const MAX_ALLIES = 7, ALLY_EVERY = 3.2, START_ALLIES = 4;
const HOLD_Z = FIELD.foeZ + 12; // your soldiers hold this line in front of the enemy fort
const INTRO = 2.5, WAVE_GAP = 3;
const YAW_MAX = 1.1, PITCH_MIN = -1.0, PITCH_MAX = 0.25;

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };

// Which way the scope points for a given yaw (0 = straight down the field) and pitch.
export function aimDir(yaw, pitch) {
  return { x: Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) };
}

// The yaw / pitch that points at a spot, and how far away it is.
function anglesTo(x, y, z) {
  const dx = x - SNIPER.x, dy = y - SNIPER.y, dz = z - SNIPER.z;
  const flat = Math.hypot(dx, dz);
  return { yaw: Math.atan2(dx, -dz), pitch: Math.atan2(dy, flat), dist: Math.hypot(flat, dy) };
}

// Wave n (1..WAVES): more soldiers each time, heavies from wave 2, tanks from wave 3.
function waveList(n) {
  const list = [];
  for (let i = 0; i < 2 + n * 2; i++) list.push('rifle');
  for (let i = 0; i < n - 1; i++) list.splice(Math.floor(Math.random() * list.length), 0, 'heavy');
  if (n >= 3) list.splice(Math.floor(list.length / 2), 0, 'tank');
  if (n >= 5) list.push('tank');
  return list;
}

// Where a unit is aimed at (chest height).
const chestY = (u) => (u.def.tank ? 0.9 : 1.05 * (u.def.scale || 1));

export class ArmyGame {
  // input: the shared Input. mouse: { dx, dy, left, right, pressed, wheel }
  // (filled by armyui.js), or null. gun: the starting gun. demo: a CPU sniper
  // plays by itself (the menu background).
  constructor({ input = null, mouse = null, gun = 'classic', demo = false } = {}) {
    this.input = input;
    this.mouse = mouse;
    this.demo = demo;
    this.listeners = [];
    this.nextId = 1;
    this.units = [];
    this.time = 0;
    this.phase = 'intro';   // intro -> play -> won / lost
    this.phaseT = 0;
    // [your base's health, how much of the whole enemy army is left], in %
    this.base = [100, 100];
    this.foesTotal = 0;
    for (let n = 1; n <= WAVES; n++) this.foesTotal += waveList(n).length;
    this.foesBeaten = 0;
    this.wave = 0;
    this.waves = WAVES;
    this.queue = [];
    this.spawnT = 0;
    this.allyT = ALLY_EVERY;
    this.gapT = 0;
    this.result = null;
    if (!GUNS[gun]) gun = 'classic';
    this.sniper = {
      yaw: 0, pitch: -0.2, zoom: 1, zoomK: 0, gun, toggled: false, wasScoped: false,
      ammo: Object.fromEntries(GUN_IDS.map((g) => [g, GUNS[g].mag])), cd: 0, reloadT: 0, kick: 0,
    };
    this.stats = { shots: 0, hits: 0, kills: 0, heads: 0, tanks: 0, longest: 0 };
    this.prevRT = false;
    for (let i = 0; i < START_ALLIES; i++) {
      const u = this.spawn(0, 'rifle');
      u.z = FIELD.youZ - rand(2, 8);
    }
  }

  on(fn) { this.listeners.push(fn); }
  emit(type, data = {}) { const e = { type, ...data }; for (const f of this.listeners) f(e, this); }

  get gun() { return GUNS[this.sniper.gun]; }
  get playing() { return this.phase === 'play'; }
  get over() { return this.phase === 'won' || this.phase === 'lost'; }
  // Enemies still to beat this wave (on the field + still coming).
  get foesLeft() { return this.queue.length + this.units.filter((u) => u.team === 1 && u.alive).length; }

  update(dt) {
    if (!(dt > 0)) return;
    this.time += dt;
    this.phaseT += dt;
    if (this.phase === 'intro' && this.phaseT >= (this.demo ? 0.5 : INTRO)) { this.phase = 'play'; this.phaseT = 0; this.nextWave(); }
    this.updateSniper(dt);
    if (this.phase === 'play') this.updateSpawns(dt);
    for (const u of this.units) this.updateUnit(u, dt);
    this.separate();
    this.units = this.units.filter((u) => !u.gone && (u.alive || u.deadT < 4));
    if (this.phase === 'play') this.checkEnd();
  }

  // ---------------------------------------------------------------- waves
  nextWave() {
    this.wave++;
    this.queue = waveList(this.wave);
    this.spawnT = 1;
    this.gapT = 0;
    this.emit('wave', { wave: this.wave, waves: this.waves, tanks: this.queue.filter((k) => k === 'tank').length });
  }

  updateSpawns(dt) {
    this.spawnT -= dt;
    if (this.queue.length && this.spawnT <= 0) {
      const kind = this.queue.shift();
      this.spawn(1, kind);
      if (kind === 'tank') this.emit('tankComing');
      this.spawnT = kind === 'tank' ? 3 : rand(1, 1.8);
    }
    if (!this.queue.length && !this.units.some((u) => u.team === 1 && u.alive) && this.wave < this.waves) {
      this.gapT += dt;
      if (this.gapT >= WAVE_GAP) this.nextWave();
    }
    // Reinforcements for your side
    this.allyT -= dt;
    const allies = this.units.filter((u) => u.team === 0 && u.alive).length;
    if (this.allyT <= 0 && allies < MAX_ALLIES) {
      this.spawn(0, this.wave >= 3 && Math.random() < 0.25 ? 'heavy' : 'rifle');
      this.allyT = ALLY_EVERY;
    }
  }

  checkEnd() {
    if (this.base[0] <= 0) return this.end(false);
    const cleared = this.wave >= this.waves && !this.queue.length && !this.units.some((u) => u.team === 1 && u.alive);
    if (cleared) this.end(true);
  }

  end(won) {
    if (this.demo) { this.phase = won ? 'won' : 'lost'; return; }
    this.phase = won ? 'won' : 'lost';
    this.phaseT = 0;
    this.result = { won, time: this.time, wave: this.wave, ...this.stats, base: this.base[0] };
    this.emit(won ? 'win' : 'lose');
  }

  // ---------------------------------------------------------------- units
  spawn(team, kind) {
    const def = UNITS[kind];
    const x = rand(-14, 14);
    const u = {
      id: this.nextId++, team, kind, def, x, lane: x,
      z: team === 1 ? FIELD.foeZ - rand(0, 3) : FIELD.youZ + rand(0, 2),
      hp: def.hp, maxHp: def.hp, alive: true, gone: false,
      cd: rand(...def.cd), rot: team === 1 ? 0 : Math.PI,
      walk: Math.random() * 6, moving: false, hurtT: 0, deadT: 0, fireT: 0, target: null,
    };
    this.units.push(u);
    return u;
  }

  nearestFoe(u, range) {
    let best = null, bd = range * range;
    for (const o of this.units) {
      if (o.team === u.team || !o.alive) continue;
      const d = (o.x - u.x) ** 2 + (o.z - u.z) ** 2;
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  }

  updateUnit(u, dt) {
    u.hurtT = Math.max(0, u.hurtT - dt);
    u.fireT = Math.max(0, u.fireT - dt);
    if (!u.alive) { u.deadT += dt; return; }
    u.moving = false;
    if (this.phase === 'intro') return;
    if (this.over) {
      // The battle's over: the winners cheer (the renderer hops them), the rest stand still.
      u.target = null;
      return;
    }
    const d = u.def;
    const target = this.nearestFoe(u, d.range);
    u.target = target;
    if (target) {
      u.rot = Math.atan2(target.x - u.x, target.z - u.z);
      u.cd -= dt;
      if (u.cd <= 0) { u.cd = rand(...d.cd); this.unitFire(u, target); }
    } else if (u.team === 0 && u.z <= HOLD_Z) {
      // Reached the line in front of the enemy fort: hold it and wait for them.
      u.rot = Math.PI;
      u.cd = Math.min(u.cd, rand(0.3, 0.9));
    } else {
      // March toward the other base, drifting back to their lane.
      const vx = (u.lane - u.x) * 0.3, vz = (u.team === 0 ? -1 : 1) * d.speed;
      u.x += vx * dt;
      u.z += vz * dt;
      u.rot = Math.atan2(vx, vz);
      u.moving = true;
      u.walk += d.speed * dt * 2.4;
      u.cd = Math.min(u.cd, rand(0.3, 0.9)); // ready to shoot soon after spotting someone
    }
    // Reached the other side's base
    // An enemy got through to your base
    if (u.team === 1 && u.z > FIELD.youZ + 2) {
      u.gone = true;
      u.alive = false;
      this.base[0] = Math.max(0, this.base[0] - u.def.baseDmg);
      this.foeGone();
      this.emit('baseHit', { team: 0, hp: this.base[0], unit: u });
    }
  }

  // One fewer enemy in the whole army (beaten, or through to your base).
  foeGone() {
    this.foesBeaten++;
    this.base[1] = Math.max(0, Math.round(100 * (1 - this.foesBeaten / this.foesTotal)));
  }

  unitFire(u, t) {
    const d = u.def;
    u.fireT = 0.1;
    const s = d.scale || 1;
    const from = { x: u.x + Math.sin(u.rot) * (d.tank ? 2.4 : 0.6 * s), y: d.tank ? 1.35 : 1.2 * s, z: u.z + Math.cos(u.rot) * (d.tank ? 2.4 : 0.6 * s) };
    if (d.tank) {
      const at = { x: t.x + rand(-1.2, 1.2), y: 0, z: t.z + rand(-1.2, 1.2) };
      this.emit('tankFire', { unit: u, from, at });
      this.blast(at, d.splash, d.dmg, u.team, u);
      return;
    }
    const hit = Math.random() < d.acc;
    const to = hit ? { x: t.x, y: chestY(t), z: t.z } : { x: t.x + rand(-1.6, 1.6), y: rand(0, 1.8), z: t.z + rand(-1.6, 1.6) };
    this.emit('tracer', { from, to, team: u.team });
    if (hit) this.damage(t, d.dmg * (t.def.tank ? 0.15 : 1), u, false, to);
  }

  // Returns the damage done.
  damage(u, dmg, by, head, at) {
    if (!u.alive) return 0;
    dmg = Math.max(1, Math.round(dmg));
    u.hp -= dmg;
    u.hurtT = 0.15;
    const byYou = by === 'you';
    this.emit('hit', { target: u, dmg, head, byYou, at: at || { x: u.x, y: chestY(u), z: u.z } });
    if (u.hp <= 0) {
      u.hp = 0;
      u.alive = false;
      u.deadT = 0;
      if (u.team === 1) this.foeGone();
      if (byYou) {
        this.stats.kills++;
        if (head) this.stats.heads++;
        if (u.def.tank) this.stats.tanks++;
      }
      this.emit('kill', { target: u, head, byYou });
    }
    return dmg;
  }

  // An explosion: hurts everyone on the other team nearby (less at the edge).
  // skip: a unit already hit directly. Returns how many it hit.
  blast(at, r, dmg, team, by, skip = null) {
    let n = 0;
    for (const u of this.units) {
      if (!u.alive || u.team === team || u === skip) continue;
      const d = Math.hypot(u.x - at.x, u.z - at.z) - (u.def.tank ? 1 : 0);
      if (d > r) continue;
      const mult = u.def.tank && by === 'you' ? GUNS.boom.tank : u.def.tank ? 0.3 : 1;
      this.damage(u, dmg * (1 - 0.5 * Math.max(0, d) / r) * mult, by, false);
      n++;
    }
    this.emit('explode', { at, r, by });
    return n;
  }

  // Keep units from standing inside each other.
  separate() {
    const list = this.units.filter((u) => u.alive);
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        const min = a.def.r + b.def.r + 0.15;
        const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
        if (d >= min || d < 1e-4) continue;
        const push = (min - d) / 2, nx = dx / d, nz = dz / d;
        // Tanks don't get shoved by soldiers
        const ka = a.def.tank && !b.def.tank ? 0 : b.def.tank && !a.def.tank ? 2 : 1;
        const kb = 2 - ka;
        a.x -= nx * push * ka; a.z -= nz * push * ka;
        b.x += nx * push * kb; b.z += nz * push * kb;
      }
    }
    for (const u of list) u.x = clamp(u.x, -FIELD.half, FIELD.half);
  }

  // ---------------------------------------------------------------- sniper
  readControls() {
    const inp = this.input, sn = this.sniper;
    const c = { aimX: 0, aimY: 0, mdx: 0, mdy: 0, mouse: false, fire: false, fireHeld: false, zoomHeld: false, zoomToggle: false, reload: false, swap: 0 };
    if (!inp) return c;
    const s = inp.state;
    let lt = false, rt = false, rx = 0, ry = 0;
    for (const p of inp.pads) {
      const b = p.buttons;
      lt = lt || !!(b[6] && (b[6].pressed || b[6].value > 0.35));
      rt = rt || !!(b[7] && (b[7].pressed || b[7].value > 0.35));
      const x = p.axes[2] || 0, y = p.axes[3] || 0;
      const mag = Math.hypot(x, y);
      if (mag > 0.2) { const k = Math.min(1, (mag - 0.2) / 0.8) / mag; rx += x * k; ry += y * k; }
    }
    const key = (code) => inp.keys.has(code);
    const rtEdge = rt && !this.prevRT;
    this.prevRT = rt;
    c.aimX = clamp(s.moveX + rx, -1, 1);
    c.aimY = clamp(s.moveY - ry, -1, 1);
    const m = this.mouse;
    if (m) {
      c.mdx = m.dx * 0.0022 / sn.zoom;
      c.mdy = -m.dy * 0.0022 / sn.zoom;
      c.mouse = m.dx !== 0 || m.dy !== 0;
      c.fire = m.pressed;
      c.fireHeld = m.left;
      c.zoomHeld = m.right;
      c.swap = Math.sign(m.wheel);
      m.dx = m.dy = m.wheel = 0;
      m.pressed = false;
    }
    c.fire = c.fire || rtEdge || s.jab;
    c.fireHeld = c.fireHeld || rt || s.fireHeld;
    c.zoomHeld = c.zoomHeld || lt || key('Space') || key('ShiftLeft') || key('ShiftRight');
    c.zoomToggle = s.cross;
    c.reload = s.hook || key('KeyR');
    if (s.slipL) c.swap = -1;
    if (s.slipR) c.swap = 1;
    return c;
  }

  // The menu's CPU sniper: picks the enemy closest to your base, lines up and fires.
  cpuControls(dt) {
    const sn = this.sniper;
    const c = { aimX: 0, aimY: 0, mdx: 0, mdy: 0, mouse: true, fire: false, fireHeld: false, zoomHeld: false, zoomToggle: false, reload: false, swap: 0 };
    this.cpuT = (this.cpuT ?? 2) - dt;
    let t = this.cpuTarget;
    if (!t || !t.alive) {
      t = null;
      for (const u of this.units) if (u.team === 1 && u.alive && (!t || u.z > t.z)) t = u;
      this.cpuTarget = t;
      this.cpuT = Math.max(this.cpuT, rand(1.2, 2.2));
    }
    if (!t) return c;
    const a = anglesTo(t.x, chestY(t), t.z);
    const ey = angDiff(a.yaw, sn.yaw), ep = a.pitch - sn.pitch;
    const k = Math.min(1, dt * 3.5);
    c.mdx = ey * k;
    c.mdy = ep * k;
    c.zoomHeld = this.cpuT < 1;
    if (this.cpuT <= 0 && Math.hypot(ey, ep) < 0.006) { c.fire = true; this.cpuT = rand(1.4, 2.6); }
    return c;
  }

  // The enemy nearest the crosshair, within `cone` (scaled by how big they
  // look). Returns { u, ey, ep } (the turn needed to point at them) or null.
  nearCrosshair(cone) {
    const sn = this.sniper;
    let best = null, bo = Infinity;
    for (const u of this.units) {
      if (u.team !== 1 || !u.alive) continue;
      const a = anglesTo(u.x, chestY(u), u.z);
      const ey = angDiff(a.yaw, sn.yaw), ep = a.pitch - sn.pitch;
      const off = Math.hypot(ey, ep) / (cone + u.def.r / a.dist);
      if (off < 1 && off < bo) { bo = off; best = { u, ey, ep }; }
    }
    return best;
  }

  updateSniper(dt) {
    const sn = this.sniper;
    const c = this.demo ? this.cpuControls(dt) : this.readControls();
    const canShoot = this.phase === 'play';

    if (c.swap && !this.over) {
      sn.gun = GUN_IDS[(GUN_IDS.indexOf(sn.gun) + c.swap + GUN_IDS.length) % GUN_IDS.length];
      sn.reloadT = 0;
      sn.cd = 0.35;
      this.emit('swap', { gun: sn.gun });
    }
    const g = GUNS[sn.gun];

    // Scope
    if (c.zoomToggle) sn.toggled = !sn.toggled;
    const scoped = c.zoomHeld || sn.toggled;
    // Scoping in with a stick snaps onto the nearest enemy (a little help).
    if (scoped && !sn.wasScoped && !c.mouse && !this.demo) {
      const near = this.nearCrosshair(0.12);
      if (near) { sn.yaw += near.ey; sn.pitch += near.ep; }
    }
    sn.wasScoped = scoped;
    sn.zoomK += ((scoped ? 1 : 0) - sn.zoomK) * Math.min(1, dt * 12);
    sn.zoom = 1 + (g.zoom - 1) * sn.zoomK;

    // Aim: sticks / keys turn at a speed (finer when zoomed), the mouse moves directly.
    const curve = (v) => Math.sign(v) * Math.abs(v) ** 1.7;
    let speed = 1.5 / sn.zoom;
    const sticking = Math.hypot(c.aimX, c.aimY) > 0.05;
    if (sticking && !this.demo) {
      // Aim assist: slow down over an enemy and drift onto them.
      const near = this.nearCrosshair(0.02 / sn.zoom);
      if (near) {
        speed *= 0.5;
        const k = Math.min(1, dt * 2.5);
        sn.yaw += near.ey * k;
        sn.pitch += near.ep * k;
      }
    }
    sn.yaw += curve(c.aimX) * speed * dt + c.mdx;
    sn.pitch += curve(c.aimY) * speed * 0.75 * dt + c.mdy;
    sn.yaw = clamp(sn.yaw, -YAW_MAX, YAW_MAX);
    sn.pitch = clamp(sn.pitch, PITCH_MIN, PITCH_MAX);

    sn.cd -= dt;
    sn.kick = Math.max(0, sn.kick - dt * 5);
    if (sn.reloadT > 0) {
      sn.reloadT -= dt;
      if (sn.reloadT <= 0) { sn.reloadT = 0; sn.ammo[sn.gun] = g.mag; this.emit('reloaded', { gun: sn.gun }); }
    }
    if (c.reload && sn.reloadT <= 0 && sn.ammo[sn.gun] < g.mag) this.startReload();

    const wantFire = g.auto ? c.fireHeld || c.fire : c.fire;
    if (canShoot && wantFire && sn.cd <= 0 && sn.reloadT <= 0) {
      if (sn.ammo[sn.gun] <= 0) this.startReload();
      else this.fire();
    }
    // Reload by itself once the gun is empty
    if (sn.ammo[sn.gun] <= 0 && sn.reloadT <= 0 && sn.cd <= 0) this.startReload();
  }

  startReload() {
    const sn = this.sniper;
    sn.reloadT = GUNS[sn.gun].reload;
    this.emit('reload', { gun: sn.gun });
  }

  // Everything an aimed shot passes through, nearest first: [{ u, t, head }].
  // Only enemies count: shots pass harmlessly by your own soldiers.
  raycast(o, d) {
    const hits = [];
    const sphere = (cx, cy, cz, r) => {
      const ox = o.x - cx, oy = o.y - cy, oz = o.z - cz;
      const b = ox * d.x + oy * d.y + oz * d.z;
      const disc = b * b - (ox * ox + oy * oy + oz * oz - r * r);
      if (disc < 0) return Infinity;
      const t = -b - Math.sqrt(disc);
      return t > 0 ? t : Infinity;
    };
    const box = (cx, cy, cz, hx, hy, hz) => {
      let t0 = 0, t1 = Infinity;
      for (const [oo, dd, c, h] of [[o.x, d.x, cx, hx], [o.y, d.y, cy, hy], [o.z, d.z, cz, hz]]) {
        if (Math.abs(dd) < 1e-9) { if (oo < c - h || oo > c + h) return Infinity; continue; }
        let a = (c - h - oo) / dd, b = (c + h - oo) / dd;
        if (a > b) [a, b] = [b, a];
        t0 = Math.max(t0, a); t1 = Math.min(t1, b);
        if (t0 > t1) return Infinity;
      }
      return t0;
    };
    for (const u of this.units) {
      if (u.team !== 1 || !u.alive) continue;
      if (u.def.tank) {
        // Tanks face roughly along the field, so an upright box fits them well enough.
        const t = box(u.x, 0.85, u.z, 1.3, 0.85, 1.8);
        if (t < Infinity) hits.push({ u, t, head: false });
        continue;
      }
      const s = u.def.scale || 1;
      const head = sphere(u.x, 1.6 * s, u.z, 0.21 * s);
      let body = Infinity;
      for (const y of [0.3, 0.75, 1.15]) body = Math.min(body, sphere(u.x, y * s, u.z, 0.3 * s));
      if (head < Infinity || body < Infinity) hits.push({ u, t: Math.min(head, body), head: head <= body });
    }
    return hits.sort((a, b) => a.t - b.t);
  }

  fire() {
    const sn = this.sniper, g = GUNS[sn.gun];
    sn.ammo[sn.gun]--;
    sn.cd = g.cd;
    sn.kick = 1;
    this.stats.shots++;
    const o = SNIPER, d = aimDir(sn.yaw, sn.pitch);
    const at = (t) => ({ x: o.x + d.x * t, y: o.y + d.y * t, z: o.z + d.z * t });
    const ground = d.y < 0 ? -o.y / d.y : Infinity;
    const far = Math.min(ground, 300);
    const hits = this.raycast(o, d).filter((h) => h.t < far);
    const dmgFor = (h) => g.dmg * (h.head ? g.head : 1) * (h.u.def.tank ? g.tank : 1);
    let end = at(far), hit = false, dist = 0;
    if (g.blast) {
      const first = hits[0];
      const t = first ? first.t : ground < 300 ? ground : null;
      if (first) { this.damage(first.u, dmgFor(first), 'you', first.head, at(first.t)); hit = true; dist = first.t; }
      if (t != null) {
        end = at(t);
        const p = { x: end.x, y: 0, z: end.z };
        if (this.blast(p, g.blast, g.dmg * 0.8, 0, 'you', first && first.u) > 0) { hit = true; dist = dist || t; }
      }
    } else {
      for (const h of hits) {
        this.damage(h.u, dmgFor(h), 'you', h.head, at(h.t));
        hit = true;
        dist = Math.max(dist, h.t);
        if (!g.pierce || h.u.def.tank) { end = at(h.t); break; }
      }
    }
    if (hit) {
      this.stats.hits++;
      this.stats.longest = Math.max(this.stats.longest, Math.round(dist));
    }
    // Recoil
    sn.pitch = clamp(sn.pitch + 0.012 * g.kick / sn.zoom, PITCH_MIN, PITCH_MAX);
    this.emit('fire', { gun: sn.gun, to: end, hit, ground: !hit && ground < 300 });
  }
}
