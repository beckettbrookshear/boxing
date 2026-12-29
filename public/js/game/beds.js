// Sky Beds: four teams on floating islands high above the clouds, one bed
// each. While your bed stands, falling into the clouds (or losing all your
// health) just sends you back to your island a few seconds later. Once it's
// broken, the next fall is your last. Collect iron and gold from your
// island's generator and gems from the middle island, buy blocks and gear at
// your shop, build bridges across the sky, break the other beds, and be the
// last team flying. Pure game logic, drawn by render/beds.js (HUD: bedsui.js).
//
// You're the blue team (1 player, or 2 players together on a split screen)
// against three CPU teams (easy). On the menu all four teams are CPUs.
//
// Controls (1 player, or a player with their own controller):
//   left stick / WASD          walk          right stick / mouse / arrows   look
//   A / J / click              hit (people, beds, blocks you can break)
//   B / K / Space              jump          X / L / right-click            place a block
//   Y / I                      shop (on your island)      View / C          first / third person
// Walking never takes you off an edge: you only fall if you're knocked off
// or jump off. Jump and place a block to build straight up.
// 2 players on one keyboard: left = WASD, F hit, R place, G jump, T shop;
// right = arrows, J hit, L place, K jump, I shop (see input.js KEYMAPS).

// ------------------------------------------------------------------ the map
export const TEAMS = [
  { id: 'blue', name: 'Blue', color: 0x3c6ce0, css: '#5a8cff', dir: [0, 1] },
  { id: 'red', name: 'Red', color: 0xd8403a, css: '#ff6a60', dir: [1, 0] },
  { id: 'green', name: 'Green', color: 0x3aa848, css: '#5ad070', dir: [0, -1] },
  { id: 'yellow', name: 'Yellow', color: 0xe0b020, css: '#ffd23f', dir: [-1, 0] },
];
export const ISLAND_D = 32;          // how far each team's island is from the middle (cells)
export const ISLAND_R = 4.6, MIDDLE_R = 6.6;
export const VOID_Y = -24;           // fall below this and you're out
export const CLOUD_Y = -34;

// What you can buy at your island's shop
export const SHOP = [
  { id: 'blocks', icon: '🧱', name: '16 Blocks', desc: 'For bridges and walls', cost: { iron: 4 } },
  { id: 'stone', icon: '🗡️', name: 'Stone Sword', desc: 'Hits much harder than your fists', cost: { iron: 10 } },
  { id: 'iron', icon: '⚔️', name: 'Iron Sword', desc: 'The best sword: big hits and big knockback', cost: { gold: 5 } },
  { id: 'armor', icon: '🛡️', name: 'Armor', desc: 'Take less damage from every hit', cost: { gold: 6 } },
  { id: 'apple', icon: '🍎', name: 'Golden Apple', desc: 'Heals you all the way (eaten right away)', cost: { gold: 2 } },
  { id: 'pick', icon: '⛏️', name: 'Pickaxe', desc: 'Breaks blocks and beds twice as fast', cost: { gems: 1 } },
  { id: 'fireball', icon: '🔥', name: 'Fireball', desc: 'Y / I to throw: blasts blocks and knocks people flying', cost: { gems: 1, iron: 6 } },
];
export const SWORDS = { fists: { name: 'Fists', icon: '👊', dmg: 8, push: 6 }, stone: { name: 'Stone Sword', icon: '🗡️', dmg: 15, push: 7 }, iron: { name: 'Iron Sword', icon: '⚔️', dmg: 22, push: 8.5 } };
export const RES = { iron: { icon: '🟫', name: 'Iron' }, gold: { icon: '🟨', name: 'Gold' }, gems: { icon: '💎', name: 'Gems' } };

const GRAVITY = 26, JUMP = 8.6, WALK = 4.6, BOT_WALK = 3.9, R = 0.3, H = 1.8, EYE = 1.6;
const LOOK_YAW = 2.6, LOOK_PITCH = 1.6, MOUSE = 0.0024;
const HIT_CD = 0.33, BOT_HIT_CD = 0.8, REACH = 2.7, PLACE_CD = 0.16, BOT_PLACE_CD = 0.42;
const HP = 100, RESPAWN = 4, SAFE = 2, BED_HP = 6, BLOCK_HP = 3;
const GEN = { iron: [0.9, 48], gold: [5, 12], gems: [22, 4] };   // every n seconds, piles up to a cap
const BOT_START = 35;                // CPUs stay home this long before attacking
export const BED_ROT = 420;          // after 7 minutes every bed breaks (so a game always ends)
const FIREBALL = { speed: 18, r: 2.6, push: 11, dmg: 18 };

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
const key = (x, y, z) => ((x + 512) * 1024 + (y + 512)) * 1024 + (z + 512);
const cell = (v) => Math.floor(v);
// Facing: yaw 0 looks along +z; the forward vector is (sin yaw, cos yaw)
export const forward = (yaw) => ({ x: Math.sin(yaw), z: Math.cos(yaw) });
const cardinal = (yaw) => { const f = forward(yaw); return Math.abs(f.x) > Math.abs(f.z) ? [Math.sign(f.x), 0] : [0, Math.sign(f.z)]; };

export class BedsGame {
  // input: the shared Input (state for 1 player, players[] for 2).
  // players: 1 or 2 humans on blue; demo: all four teams are CPUs.
  constructor({ input = null, players = 1, demo = false } = {}) {
    this.input = input;
    this.demo = demo;
    this.listeners = [];
    this.time = 0;
    this.phase = 'intro';       // intro -> play -> won / lost
    this.phaseT = 0;
    this.nextId = 1;
    this.blocks = new Map();    // key -> { x, y, z, kind, team?, hp?, map? }
    this.version = 0;           // goes up whenever a block changes (render/beds.js rebuilds)
    this.balls = [];            // fireballs in the air
    this.stats = { beds: 0, kills: 0, falls: 0, blocks: 0 };
    this.buildMap();
    const humans = demo ? 0 : players === 2 ? 2 : 1;
    this.people = [];
    for (let i = 0; i < humans; i++) this.people.push(this.makePerson(0, { human: true, index: i, slot: humans > 1 ? i : null }));
    for (let t = humans ? 1 : 0; t < 4; t++) this.people.push(this.makePerson(t, { bot: true }));
    this.humans = this.people.filter((p) => p.human);
  }

  on(fn) { this.listeners.push(fn); }
  emit(type, data = {}) { const e = { type, ...data }; for (const f of this.listeners) f(e, this); }
  get over() { return this.phase === 'won' || this.phase === 'lost'; }

  // ---------------------------------------------------------------- building the map
  set(x, y, z, kind, extra = {}) { this.blocks.set(key(x, y, z), { x, y, z, kind, ...extra }); this.version++; }
  get(x, y, z) { return this.blocks.get(key(x, y, z)); }
  solid(x, y, z) { return this.blocks.has(key(x, y, z)); }
  clear(x, y, z) { this.blocks.delete(key(x, y, z)); this.version++; }

  // A round floating island: grass on top, dirt, then stone tapering to a point
  island(cx, cz, r) {
    for (let x = Math.floor(-r); x <= Math.ceil(r); x++) for (let z = Math.floor(-r); z <= Math.ceil(r); z++) {
      const d = Math.hypot(x, z);
      if (d > r) continue;
      this.set(cx + x, -1, cz + z, 'grass', { map: true });
      const depth = Math.round((1 - d / (r + 0.6)) * (r * 0.9)) + 1;
      for (let y = 2; y <= depth + 1; y++) this.set(cx + x, -y, cz + z, y < 3 ? 'dirt' : 'stone', { map: true });
    }
  }

  tree(x, z) {
    for (let y = 0; y < 4; y++) this.set(x, y, z, 'wood', { map: true });
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (let y = 3; y <= 4; y++) {
      if ((dx || dz || y === 4) && !(y === 4 && dx && dz)) this.set(x + dx, y, z + dz, 'leaves', { map: true });
    }
  }

  buildMap() {
    this.island(0, 0, MIDDLE_R);
    this.tree(-4, -3); this.tree(4, 3);
    this.gens = [];
    this.gens.push({ kind: 'gems', x: 3.5, z: -2.5, t: GEN.gems[0] * 0.5, pile: 0 }, { kind: 'gems', x: -2.5, z: 3.5, t: GEN.gems[0] * 0.5, pile: 0 });
    this.bases = TEAMS.map((tm, t) => {
      const [dx, dz] = tm.dir, cx = dx * ISLAND_D, cz = dz * ISLAND_D;
      this.island(cx, cz, ISLAND_R);
      // Outward (away from the middle) is where the bed is; across is the generator and the shop
      const px = -dz, pz = dx;
      const bedA = { x: cx + dx * 3, z: cz + dz * 3 }, bedB = { x: bedA.x + px, z: bedA.z + pz };
      for (const kind of ['iron', 'gold']) this.gens.push({ kind, team: t, x: cx + px * 3 + 0.5, z: cz + pz * 3 + 0.5, t: 0, pile: 0 });
      return {
        team: t, cx, cz, dir: [dx, dz],
        center: { x: cx + 0.5, z: cz + 0.5 },
        spawn: { x: cx - dx * 1 + 0.5, z: cz - dz * 1 + 0.5, yaw: Math.atan2(-dx, -dz) },
        shop: { x: cx - px * 3 + 0.5, z: cz - pz * 3 + 0.5 },
        bed: { cells: [bedA, bedB], x: (bedA.x + bedB.x) / 2 + 0.5, z: (bedA.z + bedB.z) / 2 + 0.5, yaw: Math.atan2(px, pz), hp: BED_HP, alive: true, hitT: 0 },
      };
    });
  }

  // ---------------------------------------------------------------- people
  makePerson(team, { human = false, bot = false, index = 0, slot = null } = {}) {
    const b = this.bases[team];
    const p = {
      id: this.nextId++, team, human, bot, index, slot,
      name: human ? (this.demo ? 'Blue' : slot == null ? 'You' : `P${index + 1}`) : `${TEAMS[team].name} CPU`,
      x: b.spawn.x + (human && slot != null ? (index ? 0.8 : -0.8) : 0), y: 0, z: b.spawn.z, vy: 0, kx: 0, kz: 0,
      yaw: b.spawn.yaw, pitch: -0.15, onGround: true, moving: false, walk: 0,
      hp: HP, alive: true, out: false, downT: 0, safeT: SAFE, hurtT: 0, hitCD: 0, placeCD: 0, swing: 0,
      sword: 'fists', armor: false, pick: false, fireballs: 0, inv: { iron: 0, gold: 0, gems: 0, blocks: 0 },
      cam: 'third', lastHit: null, lastHitT: 0,
      stats: { kills: 0, beds: 0, falls: 0, blocks: 0 },
      // (each CPU sets off at its own time, so they don't all meet in the middle at once)
      ai: bot ? { state: 'gather', t: 0, target: null, route: [], leg: 0, think: 0, stuck: 0, lastX: 0, lastZ: 0, start: BOT_START + rand(0, 45) } : null,
    };
    return p;
  }

  teamAlive(t) { return this.bases[t].bed.alive || this.people.some((p) => p.team === t && !p.out); }

  // ---------------------------------------------------------------- the loop
  update(dt) {
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.05);
    this.time += dt;
    this.phaseT += dt;
    if (this.phase === 'intro' && this.phaseT > (this.demo ? 0.3 : 2.2)) { this.phase = 'play'; this.phaseT = 0; }
    const playing = this.phase === 'play';
    if (playing) this.updateGens(dt);
    for (const p of this.people) {
      if (!p.alive) { this.updateDown(p, dt); continue; }
      const c = !playing && !this.over ? null : p.human ? this.readControls(p) : this.botControls(p, dt);
      this.updatePerson(p, c, dt);
    }
    this.updateBalls(dt);
    for (const b of this.bases) b.bed.hitT = Math.max(0, b.bed.hitT - dt);
    if (playing && this.time > BED_ROT && this.bases.some((b) => b.bed.alive)) {
      for (const b of this.bases) if (b.bed.alive) { b.bed.alive = false; b.bed.hp = 0; }
      this.emit('bedRot');
    }
    if (playing) this.checkEnd();
  }

  checkEnd() {
    const alive = TEAMS.map((_, t) => this.teamAlive(t));
    if (this.demo) { if (alive.filter(Boolean).length <= 1) this.end(alive.indexOf(true) === 0); return; }
    if (!alive[0]) this.end(false);
    else if (alive.filter(Boolean).length === 1) this.end(true);
  }

  end(won) {
    this.phase = won ? 'won' : 'lost';
    this.phaseT = 0;
    this.emit(won ? 'won' : 'lost');
  }

  updateGens(dt) {
    for (const g of this.gens) {
      if (g.team != null && !this.teamAlive(g.team)) continue;
      const [every, cap] = GEN[g.kind];
      g.t += dt;
      if (g.t >= every) { g.t -= every; g.pile = Math.min(cap, g.pile + 1); }
      if (!g.pile) continue;
      // Anyone standing on it picks the pile up
      for (const p of this.people) {
        if (!p.alive || Math.hypot(p.x - g.x, p.z - g.z) > 1.4 || Math.abs(p.y) > 1.5) continue;
        p.inv[g.kind] += g.pile;
        this.emit('pickup', { person: p, kind: g.kind, n: g.pile });
        g.pile = 0;
        break;
      }
    }
  }

  // ---------------------------------------------------------------- controls
  readControls(p) {
    const inp = this.input;
    const c = { moveX: 0, moveY: 0, lookX: 0, lookY: 0, mdx: 0, mdy: 0, hit: false, place: false, placeHeld: false, jump: false, shop: false, cam: false };
    if (!inp) return c;
    const s = p.slot == null ? inp.state : inp.players[p.slot];
    if (!s) return c;
    c.moveX = s.moveX; c.moveY = s.moveY;
    c.lookX = s.lookX; c.lookY = s.lookY;
    c.mdx = s.mouseDX || 0; c.mdy = s.mouseDY || 0;
    c.hit = s.jab;
    c.place = s.hook;
    c.jump = s.cross || s.block;
    c.shop = s.upper;
    c.cam = s.camToggle;
    return c;
  }

  // ---------------------------------------------------------------- moving
  // Is any block inside a person's box if they stood at (x, y, z)?
  boxHits(x, y, z) {
    const x0 = cell(x - R), x1 = cell(x + R), z0 = cell(z - R), z1 = cell(z + R), y0 = cell(y + 0.02), y1 = cell(y + H - 0.02);
    for (let bx = x0; bx <= x1; bx++) for (let bz = z0; bz <= z1; bz++) for (let by = y0; by <= y1; by++) if (this.solid(bx, by, bz)) return true;
    return false;
  }

  // The top of the highest block under a person's feet (from `y` down), or -Infinity over the void
  groundUnder(x, y, z) {
    let top = -Infinity;
    const x0 = cell(x - R + 0.01), x1 = cell(x + R - 0.01), z0 = cell(z - R + 0.01), z1 = cell(z + R - 0.01);
    for (let bx = x0; bx <= x1; bx++) for (let bz = z0; bz <= z1; bz++) {
      for (let by = cell(y + 0.05) - 1; by >= -40 && by + 1 > top; by--) if (this.solid(bx, by, bz)) { top = Math.max(top, by + 1); break; }
    }
    return top;
  }

  // Walk one axis: blocked by blocks (stepping up onto a single one), and
  // (unless knocked or jumping) never off an edge
  moveAxis(p, dx, dz, careful) {
    const nx = p.x + dx, nz = p.z + dz;
    if (this.boxHits(nx, p.y, nz)) {
      // A step up: one block high, with room above
      if (p.onGround && !this.boxHits(nx, p.y + 1.01, nz) && this.groundUnder(nx, p.y + 1.01, nz) > p.y + 0.5) { p.y = this.groundUnder(nx, p.y + 1.01, nz); p.x = nx; p.z = nz; return true; }
      return false;
    }
    if (careful && p.onGround && this.groundUnder(nx, p.y, nz) < p.y - 0.6) return false;
    p.x = nx; p.z = nz;
    return true;
  }

  updatePerson(p, c, dt) {
    p.safeT = Math.max(0, p.safeT - dt);
    p.hurtT = Math.max(0, p.hurtT - dt);
    p.hitCD = Math.max(0, p.hitCD - dt);
    p.placeCD = Math.max(0, p.placeCD - dt);
    p.swing = Math.max(0, p.swing - dt * 3.5);
    let mx = 0, mz = 0;
    if (c) {
      // Looking
      if (c.cam) p.cam = p.cam === 'third' ? 'first' : 'third';
      p.yaw = wrap(p.yaw - c.lookX * LOOK_YAW * dt - c.mdx * MOUSE);
      p.pitch = clamp(p.pitch + c.lookY * LOOK_PITCH * dt - c.mdy * MOUSE, -1.35, 1.2);
      // Walking, relative to where you look
      const f = forward(p.yaw), rx = -f.z, rz = f.x;
      const mag = Math.min(1, Math.hypot(c.moveX, c.moveY));
      const sp = (p.bot ? BOT_WALK : WALK) * (mag > 0.05 ? 1 : 0);
      if (mag > 0.05) {
        const k = 1 / Math.max(1, Math.hypot(c.moveX, c.moveY));
        mx = (f.x * c.moveY + rx * c.moveX) * k * sp;
        mz = (f.z * c.moveY + rz * c.moveX) * k * sp;
      }
      if (c.jump && p.onGround) { p.vy = JUMP; p.onGround = false; }
      if (c.hit && p.hitCD <= 0) this.hit(p);
      if (c.place && p.placeCD <= 0) this.place(p);
      if (c.shop) {
        if (p.fireballs > 0 && !this.nearShop(p)) this.throwBall(p);
        else if (this.nearShop(p) && p.human) this.emit('shopOpen', { person: p });
      }
    }
    p.moving = Math.hypot(mx, mz) > 0.1;
    if (p.moving) p.walk += dt * 9;
    // Knockback slides you and fades
    const knocked = Math.hypot(p.kx, p.kz) > 0.6;
    const careful = !knocked && p.onGround;
    const sx = (mx + p.kx) * dt, sz = (mz + p.kz) * dt;
    const steps = Math.max(1, Math.ceil(Math.hypot(sx, sz) / 0.2));
    for (let i = 0; i < steps; i++) { this.moveAxis(p, sx / steps, 0, careful); this.moveAxis(p, 0, sz / steps, careful); }
    const fade = Math.exp(-(p.onGround ? 7 : 1.2) * dt);
    p.kx *= fade; p.kz *= fade;
    // Falling
    p.vy -= GRAVITY * dt;
    const ny = p.y + p.vy * dt;
    const ground = this.groundUnder(p.x, p.y, p.z);
    if (p.vy <= 0 && ny <= ground) { p.y = ground; p.vy = 0; p.onGround = true; }
    else {
      // Bump your head on a block above
      if (p.vy > 0 && this.boxHits(p.x, ny, p.z)) p.vy = 0;
      else p.y = ny;
      p.onGround = false;
    }
    if (p.y < VOID_Y) this.fall(p);
  }

  // ---------------------------------------------------------------- hitting
  hit(p) {
    p.hitCD = p.bot ? BOT_HIT_CD : HIT_CD;
    p.swing = 1;
    const f = forward(p.yaw), sw = SWORDS[p.sword];
    this.emit('swing', { person: p });
    // Someone in front of you (not on your team)
    let best = null, bestD = REACH;
    for (const q of this.people) {
      if (q === p || !q.alive || q.team === p.team) continue;
      const dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz);
      if (d > bestD || Math.abs(q.y - p.y) > 2) continue;
      if ((dx * f.x + dz * f.z) / (d || 1) < 0.45) continue;
      best = q; bestD = d;
    }
    if (best) { this.hurt(best, sw.dmg, p, f.x * sw.push, f.z * sw.push); return; }
    // An enemy bed
    for (const b of this.bases) {
      const bed = b.bed;
      if (!bed.alive || b.team === p.team) continue;
      const dx = bed.x - p.x, dz = bed.z - p.z, d = Math.hypot(dx, dz);
      if (d > REACH + 0.6 || Math.abs(p.y) > 1.6 || (dx * f.x + dz * f.z) / (d || 1) < 0.3) continue;
      bed.hp -= p.pick ? 2 : 1;
      bed.hitT = 0.25;
      this.emit('bedHit', { team: b.team, by: p });
      if (bed.hp <= 0) this.breakBed(b, p);
      return;
    }
    // A block someone placed
    const t = this.blockAhead(p);
    if (t) {
      t.hp -= (p.pick ? 2 : 1) * (p.sword === 'fists' ? 1 : 1.5);
      this.emit('blockHit', { at: t, by: p });
      if (t.hp <= 0) { this.clear(t.x, t.y, t.z); this.emit('blockBreak', { at: t, by: p }); }
    }
  }

  // The nearest breakable block in front of you: at your feet, head, or the ground just ahead
  blockAhead(p) {
    const [dx, dz] = cardinal(p.yaw), fy = cell(p.y + 0.01);
    const lookDown = p.pitch < -0.5;
    for (const d of [0.6, 1.4, 2.2]) {
      const bx = cell(p.x + dx * d), bz = cell(p.z + dz * d);
      for (const y of lookDown ? [fy - 1, fy, fy + 1] : [fy, fy + 1, fy - 1]) {
        const b = this.get(bx, y, bz);
        if (b && !b.map) return b;
      }
    }
    return null;
  }

  hurt(q, dmg, by, kx = 0, kz = 0) {
    if (!q.alive || q.safeT > 0) return;
    if (q.armor) dmg *= 0.6;
    q.hp -= dmg;
    q.hurtT = 0.35;
    q.kx += kx; q.kz += kz;
    if (q.onGround) { q.vy = 5.2; q.onGround = false; }
    if (by) { q.lastHit = by; q.lastHitT = this.time; }
    this.emit('hurt', { person: q, by, dmg });
    if (q.hp <= 0) this.die(q, by, false);
  }

  breakBed(b, by) {
    b.bed.alive = false;
    b.bed.hp = 0;
    if (by) { by.stats.beds++; if (by.human) this.stats.beds++; }
    this.emit('bedBroken', { team: b.team, by });
  }

  fall(p) {
    const by = p.lastHit && this.time - p.lastHitT < 8 ? p.lastHit : null;
    p.stats.falls++;
    if (p.human) this.stats.falls++;
    this.die(p, by, true);
  }

  die(p, by, fell) {
    if (!p.alive) return;
    p.alive = false;
    p.hp = 0;
    p.vy = 0; p.kx = p.kz = 0;
    if (by && by !== p) { by.stats.kills++; if (by.human) this.stats.kills++;
      // The winner takes what you were carrying
      for (const k of ['iron', 'gold', 'gems']) { by.inv[k] += p.inv[k]; }
    }
    for (const k of ['iron', 'gold', 'gems']) p.inv[k] = 0;
    const last = !this.bases[p.team].bed.alive;
    if (last) p.out = true;
    p.downT = RESPAWN;
    this.emit('died', { person: p, by, fell, out: last });
  }

  updateDown(p, dt) {
    if (p.out) return;
    p.downT -= dt;
    if (p.downT > 0) return;
    const b = this.bases[p.team];
    Object.assign(p, { x: b.spawn.x, y: 0, z: b.spawn.z, vy: 0, kx: 0, kz: 0, yaw: b.spawn.yaw, pitch: -0.15, hp: HP, alive: true, safeT: SAFE, onGround: true });
    if (p.ai) { p.ai.state = 'gather'; p.ai.t = 0; }
    this.emit('respawn', { person: p });
  }

  // ---------------------------------------------------------------- blocks
  // Where a block would go: the next empty spot ahead of you at ground level
  // (a bridge), else a wall in front of you; while jumping, right under you.
  placeTarget(p) {
    if (!p.alive || p.inv.blocks <= 0) return null;
    const fy = cell(p.y + 0.01);
    if (!p.onGround) {
      // Mid-jump: the spot right under your feet (you land on it)
      const bx = cell(p.x), bz = cell(p.z), by = cell(p.y) - 1;
      if (!this.solid(bx, by, bz) && this.touching(bx, by, bz) && !this.someoneIn(bx, by, bz)) return { x: bx, y: by, z: bz, up: true };
    }
    const [dx, dz] = cardinal(p.yaw);
    for (const d of [0.45, 1.3, 2.2]) {
      const bx = cell(p.x + dx * d), bz = cell(p.z + dz * d), by = fy - 1;
      if (this.solid(bx, by, bz)) continue;
      if (this.touching(bx, by, bz)) return { x: bx, y: by, z: bz };
      break;
    }
    // A wall: in front of you at your feet, then on top of that
    const wx = cell(p.x + dx * 1.1), wz = cell(p.z + dz * 1.1);
    for (const by of [fy, fy + 1]) {
      if (this.solid(wx, by, wz)) continue;
      if (this.touching(wx, by, wz) && !this.someoneIn(wx, by, wz)) return { x: wx, y: by, z: wz };
      break;
    }
    return null;
  }

  touching(x, y, z) {
    return this.solid(x + 1, y, z) || this.solid(x - 1, y, z) || this.solid(x, y + 1, z) || this.solid(x, y - 1, z) || this.solid(x, y, z + 1) || this.solid(x, y, z - 1);
  }

  someoneIn(x, y, z) {
    return this.people.some((q) => q.alive && q.x + R > x && q.x - R < x + 1 && q.z + R > z && q.z - R < z + 1 && q.y < y + 1 && q.y + H > y);
  }

  place(p) {
    const t = this.placeTarget(p);
    if (!t || this.someoneIn(t.x, t.y, t.z)) return false;
    this.set(t.x, t.y, t.z, 'wool', { team: p.team, hp: BLOCK_HP });
    p.inv.blocks--;
    p.placeCD = p.bot ? BOT_PLACE_CD : PLACE_CD;
    p.stats.blocks++;
    if (p.human) this.stats.blocks++;
    this.emit('place', { at: t, by: p });
    return true;
  }

  // ---------------------------------------------------------------- the shop
  nearShop(p) {
    const s = this.bases[p.team].shop;
    return p.alive && Math.hypot(p.x - s.x, p.z - s.z) < 2.6 && Math.abs(p.y) < 1.5;
  }

  canAfford(p, item) { return Object.entries(item.cost).every(([k, n]) => p.inv[k] >= n); }

  owned(p, item) {
    return (item.id === 'stone' && (p.sword === 'stone' || p.sword === 'iron')) || (item.id === 'iron' && p.sword === 'iron')
      || (item.id === 'armor' && p.armor) || (item.id === 'pick' && p.pick) || (item.id === 'apple' && p.hp >= HP);
  }

  buy(p, id) {
    const item = SHOP.find((s) => s.id === id);
    if (!item || !this.canAfford(p, item) || this.owned(p, item)) return false;
    for (const [k, n] of Object.entries(item.cost)) p.inv[k] -= n;
    if (id === 'blocks') p.inv.blocks += 16;
    else if (id === 'stone' || id === 'iron') p.sword = id;
    else if (id === 'armor') p.armor = true;
    else if (id === 'apple') p.hp = HP;
    else if (id === 'pick') p.pick = true;
    else if (id === 'fireball') p.fireballs++;
    this.emit('bought', { person: p, item });
    return true;
  }

  // ---------------------------------------------------------------- fireballs
  throwBall(p) {
    p.fireballs--;
    p.hitCD = 0.5;
    const f = forward(p.yaw), cp = Math.cos(p.pitch);
    this.balls.push({ id: this.nextId++, by: p, x: p.x + f.x * 0.8, y: p.y + EYE - 0.2, z: p.z + f.z * 0.8, vx: f.x * cp * FIREBALL.speed, vy: Math.sin(p.pitch) * FIREBALL.speed, vz: f.z * cp * FIREBALL.speed, t: 0 });
    this.emit('throw', { person: p });
  }

  updateBalls(dt) {
    for (const b of this.balls) {
      b.t += dt;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      const hitPerson = this.people.find((q) => q.alive && q.team !== b.by.team && Math.hypot(q.x - b.x, q.z - b.z) < 0.8 && b.y > q.y - 0.2 && b.y < q.y + H);
      if (hitPerson || this.solid(cell(b.x), cell(b.y), cell(b.z)) || b.t > 4) { b.done = true; if (b.t <= 4) this.boom(b); }
    }
    this.balls = this.balls.filter((b) => !b.done);
  }

  // A fireball bursts: breaks placed blocks nearby and throws people back
  boom(b) {
    const r = FIREBALL.r;
    for (let x = cell(b.x - r); x <= cell(b.x + r); x++) for (let y = cell(b.y - r); y <= cell(b.y + r); y++) for (let z = cell(b.z - r); z <= cell(b.z + r); z++) {
      const k = this.get(x, y, z);
      if (k && !k.map && Math.hypot(x + 0.5 - b.x, y + 0.5 - b.y, z + 0.5 - b.z) < r) this.clear(x, y, z);
    }
    for (const q of this.people) {
      if (!q.alive) continue;
      const dx = q.x - b.x, dz = q.z - b.z, d = Math.hypot(dx, q.y + 1 - b.y, dz);
      if (d > r + 1) continue;
      const k = (1 - d / (r + 1)) * FIREBALL.push, n = Math.hypot(dx, dz) || 1;
      if (q.team === b.by.team) { q.kx += (dx / n) * k * 0.6; q.kz += (dz / n) * k * 0.6; q.vy = Math.max(q.vy, 6); q.onGround = false; }
      else this.hurt(q, FIREBALL.dmg * (1 - d / (r + 1)), b.by, (dx / n) * k, (dz / n) * k);
    }
    this.emit('boom', { at: { x: b.x, y: b.y, z: b.z } });
  }

  // ---------------------------------------------------------------- CPU teams
  // Easy CPUs: collect iron at home, buy blocks (and a sword when they can),
  // then bridge to the middle and on to another team's island to break its
  // bed. They fight anyone who comes close, and go home for more blocks
  // when they run out.
  botControls(p, dt) {
    const c = { moveX: 0, moveY: 0, lookX: 0, lookY: 0, mdx: 0, mdy: 0, hit: false, place: false, jump: false, shop: false, cam: false };
    const ai = p.ai, home = this.bases[p.team];
    ai.t += dt;
    ai.think -= dt;
    const goTo = (x, z, near = 0.35) => {
      const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz);
      if (d < near) return true;
      p.yaw = Math.atan2(dx, dz);
      c.moveY = 1;
      return false;
    };
    // Someone to fight nearby?
    const foe = this.people.filter((q) => q.alive && q.team !== p.team && Math.abs(q.y - p.y) < 2.2)
      .map((q) => ({ q, d: Math.hypot(q.x - p.x, q.z - p.z) })).filter((o) => o.d < (ai.state === 'gather' ? 9 : ai.state === 'attack' && ai.leg >= ai.route.length ? 6 : !this.bases[o.q.team].bed.alive ? 5 : 2.6)).sort((a, b) => a.d - b.d)[0];
    if (foe && this.time > 6) {
      const q = foe.q;
      const ok = this.groundUnder(p.x + Math.sign(q.x - p.x) * 0.5, p.y, p.z + Math.sign(q.z - p.z) * 0.5) > p.y - 0.6;
      p.yaw = Math.atan2(q.x - p.x, q.z - p.z) + rand(-0.15, 0.15);
      if (foe.d > 1.6 && ok) c.moveY = 1;
      if (foe.d < REACH - 0.2 && Math.random() < 0.7) c.hit = true;
      p.pitch = -0.1;
      return c;
    }
    const base = (t) => this.bases[t];
    const bedSpot = (b) => ({ x: b.bed.x - b.dir[0] * 1.6, z: b.bed.z - b.dir[1] * 1.6 });
    if (ai.state === 'gather') {
      const gen = this.gens.find((g) => g.team === p.team && g.kind === 'iron');
      const ready = (p.inv.iron >= 16 || (p.inv.iron >= 8 && ai.t > 30)) && (this.time > ai.start || (this.demo && this.time > ai.start - BOT_START + 12));
      if (!ready) { goTo(gen.x, gen.z, 0.5); return c; }
      if (goTo(home.shop.x, home.shop.z, 1.6)) {
        while (p.inv.iron >= 4 && p.inv.blocks < 64) this.buy(p, 'blocks');
        if (p.sword === 'fists' && p.inv.iron >= 10) this.buy(p, 'stone');
        if (p.inv.gold >= 5 && p.sword !== 'iron') this.buy(p, 'iron');
        else if (p.inv.gold >= 6 && !p.armor) this.buy(p, 'armor');
        // Pick a team to go after (one whose bed still stands, if any)
        const others = this.bases.filter((b) => b.team !== p.team && this.teamAlive(b.team));
        const withBed = others.filter((b) => b.bed.alive);
        const tgt = (withBed.length ? withBed : others)[Math.floor(Math.random() * (withBed.length || others.length))];
        if (!tgt) return c;
        ai.target = tgt.team;
        ai.route = [{ x: home.center.x + home.dir[0] * -ISLAND_R, z: home.center.z + home.dir[1] * -ISLAND_R }, { x: 0.5, z: 0.5 }, { x: tgt.center.x - tgt.dir[0] * ISLAND_R, z: tgt.center.z - tgt.dir[1] * ISLAND_R }, tgt.center];
        // Start along the line out of your island toward the middle
        ai.route.unshift({ x: home.center.x, z: home.center.z });
        ai.leg = 0;
        ai.state = 'attack';
        ai.t = 0;
      }
      return c;
    }
    if (ai.state === 'home') {
      const pt = ai.route[ai.leg];
      if (!pt) { ai.state = 'gather'; ai.t = 0; return c; }
      if (goTo(pt.x, pt.z, 0.6)) ai.leg--;
      if (ai.leg < 0) { ai.state = 'gather'; ai.t = 0; }
      this.botStep(p, c);
      return c;
    }
    // Attacking
    const tgt = base(ai.target);
    if (!this.teamAlive(ai.target)) { if (ai.leg >= ai.route.length) this.botRetarget(p); else { ai.state = 'home'; ai.leg = Math.min(ai.leg, ai.route.length - 1); } return c; }
    if (ai.leg >= ai.route.length) {
      // On their island: break the bed, or hunt whoever's left
      if (tgt.bed.alive) {
        const s = bedSpot(tgt);
        if (goTo(s.x, s.z, 0.9)) { p.yaw = Math.atan2(tgt.bed.x - p.x, tgt.bed.z - p.z); if (Math.random() < 0.6) c.hit = true; }
      } else {
        // Their bed's gone: anyone of theirs still on the island? Otherwise on to another team
        const q = this.people.find((o) => o.alive && o.team === ai.target && Math.hypot(o.x - tgt.center.x, o.z - tgt.center.z) < ISLAND_R + 1.5);
        if (q) goTo(q.x, q.z, 1);
        else this.botRetarget(p);
      }
      return c;
    }
    const pt = ai.route[ai.leg];
    if (goTo(pt.x, pt.z, 0.45)) { ai.leg++; return c; }
    this.botStep(p, c);
    return c;
  }

  // Head from the island you're on (a team's, by its number) to another team's, through the middle
  botRetarget(p) {
    const ai = p.ai, from = this.bases[ai.target];
    const others = this.bases.filter((b) => b.team !== p.team && b.team !== ai.target && this.teamAlive(b.team));
    if (!others.length) { ai.state = 'home'; ai.leg = ai.route.length - 1; return; }
    const withBed = others.filter((b) => b.bed.alive), pool = withBed.length ? withBed : others;
    const tgt = pool[Math.floor(Math.random() * pool.length)];
    ai.target = tgt.team;
    ai.route = [from.center, { x: from.center.x - from.dir[0] * ISLAND_R, z: from.center.z - from.dir[1] * ISLAND_R }, { x: 0.5, z: 0.5 },
      { x: tgt.center.x - tgt.dir[0] * ISLAND_R, z: tgt.center.z - tgt.dir[1] * ISLAND_R }, tgt.center];
    ai.leg = 0;
  }

  // Bridging and getting unstuck while a CPU walks its route
  botStep(p, c) {
    const ai = p.ai;
    if (!c.moveY) return;
    // Snap to the bridge line (routes run straight along x or z)
    const [dx, dz] = cardinal(p.yaw);
    const ahead = this.groundUnder(p.x + dx * 0.55, p.y, p.z + dz * 0.55);
    if (ahead < p.y - 0.6) {
      if (p.inv.blocks > 0) { c.moveY = 0; c.place = true; p.pitch = -0.6; }
      else if (ai.state === 'attack') { ai.state = 'home'; ai.leg = Math.max(0, ai.leg - 1); }
    }
    // Stuck against something: jump
    if (Math.hypot(p.x - ai.lastX, p.z - ai.lastZ) < 0.01 && c.moveY) { ai.stuck += 1 / 60; if (ai.stuck > 0.4) { c.jump = true; ai.stuck = 0; } }
    else ai.stuck = 0;
    ai.lastX = p.x; ai.lastZ = p.z;
  }
}
