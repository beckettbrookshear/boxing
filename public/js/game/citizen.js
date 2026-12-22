// Peacetime for Mega Mix (game/world.js): once the war is won, the Red Army's
// three camps become new cities, and businesses open in every town. Your new
// goal is to be a good citizen:
//
//  - HELP every business once (each owner has a ❗ until you do). A favor is one
//    of three kinds of task: DELIVER something to a business in another town,
//    COLLECT things scattered around the town, or GUARD the town from pests.
//  - Then get EMPLOYED there: talking to an owner you've helped starts a work
//    shift (the same kinds of task) that pays a wage. Work as many as you like.
//  - SPEND your money at the shops: meals, a gym membership, a rifle and ammo.
//
// Hooks in world.js: `world.citizen = new Citizen(world)` (main.js), a call to
// `this.citizen.update(dt)` in update(), `this.citizen.talk(n)` for owners in
// talk(), `this.citizen.use(h)` / `this.citizen.act(h, use)` for the shop
// counters in updateHero(), and `n.stay` keeps owners at their door.
// Drawn by render/citizen.js; the HUD line comes from `statusLine` / `taskLine`.

import { ISLANDS, groundAt, LAND_Y, ROOFS, CRAFT } from './world.js';

// The camps' new names once the war is over
export const NEW_CITIES = { farm: 'Liberty Harbor', pinehill: 'Cliffside City', shore: 'Peace City' };

// Every business: where it is, who runs it, the job you can get there, and the
// shop (if it sells anything). type: deliver / collect / guard. `thing`: what
// you carry (deliver) or pick up (collect); `pests`: what you chase off (guard).
export const BUSINESSES = [
  { id: 'bakery', town: 'oakvale', name: 'Oakvale Bakery', icon: '🥖', color: 0xe0a050, owner: 'Baker Rosa', job: 'Baker', type: 'deliver', thing: '🥖 fresh bread', pay: 25,
    help: 'Our oven works again now the war is over! Could you take this bread to someone who needs it?',
    shop: { kind: 'meal', label: 'Buy a hot meal: full health', price: 8 } },
  { id: 'farm', town: 'oakvale', name: 'Sunny Farm', icon: '🌽', color: 0x7ab040, owner: 'Farmer Ted', job: 'Farmhand', type: 'collect', thing: '🌽 corn', count: 6, pay: 20,
    help: 'Spiders got into my fields while everyone was away fighting. Please chase them off!', helpType: 'guard', pests: ['spider', 'spider', 'spider'] },
  { id: 'fish', town: 'seaside', name: 'Lakeside Fish Market', icon: '🐟', color: 0x3a8ac0, owner: 'Old Marlin', job: 'Fishmonger', type: 'collect', thing: '🐟 fish', count: 6, pay: 20,
    help: 'The war tangled all my nets on the shore. Could you gather them up for me?', helpThing: '🕸️ fishing net' },
  { id: 'post', town: 'seaside', name: 'Lakeside Post Office', icon: '📮', color: 0xc03a3a, owner: 'Postmaster Pip', job: 'Mail Carrier', type: 'deliver', thing: '✉️ a letter', pay: 25,
    help: 'No mail went out for the whole war! Please deliver this letter. It\'s been waiting so long.' },
  { id: 'gym', town: 'highfield', name: 'Highfield Gym', icon: '💪', color: 0x8a4ac0, owner: 'Coach Bolt', job: 'Gym Trainer', type: 'guard', pests: ['zombie', 'zombie', 'skeleton'], pay: 30,
    help: 'Some leftover monsters are scaring my members away. Show them what a real workout is!',
    shop: { kind: 'gym', label: 'Gym membership: +25 max health', price: 60 } },
  { id: 'clinic', town: 'highfield', name: 'Highfield Clinic', icon: '🏥', color: 0xf0f0f0, owner: 'Doctor Fern', job: 'Medic Runner', type: 'deliver', thing: '💊 medicine', pay: 30,
    help: 'Someone in another town is sick. Please rush this medicine to them!' },
  { id: 'docks', town: 'farm', name: 'Harbor Docks', icon: '⚓', color: 0x5a6a7a, owner: 'Captain Reed', job: 'Dock Worker', type: 'collect', thing: '📦 cargo crate', count: 5, pay: 25,
    help: 'The old camp left crates all over my new docks. Help me gather them!' },
  { id: 'diner', town: 'farm', name: 'Harbor Diner', icon: '🍔', color: 0xe05a3a, owner: 'Chef Lulu', job: 'Delivery Driver', type: 'deliver', thing: '🍔 a takeout order', pay: 25,
    help: 'My very first takeout order! Can you deliver it before it gets cold?',
    shop: { kind: 'meal', label: 'Buy a burger: full health', price: 8 } },
  { id: 'mine', town: 'pinehill', name: 'Cliffside Mine', icon: '⛏️', color: 0x8a7a6a, owner: 'Miner Grit', job: 'Miner', type: 'collect', thing: '🪨 ore', count: 6, pay: 25,
    help: 'Skeletons crawled out of the old mine shafts! Clear them out and we can dig again.', helpType: 'guard', pests: ['skeleton', 'skeleton', 'zombie'] },
  { id: 'gunsmith', town: 'pinehill', name: 'Cliffside Gunsmith', icon: '🔫', color: 0x3a3a40, owner: 'Gunsmith Ada', job: 'Security Guard', type: 'guard', pests: ['zombie', 'spider', 'skeleton', 'zombie'], pay: 35,
    help: 'Monsters keep sniffing around my shop at night. Keep the street safe!',
    shop: { kind: 'gun', label: 'Buy a rifle (or 20 ammo if you have one)', price: 120, ammoPrice: 15 } },
  { id: 'taxi', town: 'shore', name: 'Peace City Taxis', icon: '🚕', color: 0xf0c020, owner: 'Driver Dot', job: 'Taxi Driver', type: 'deliver', thing: '🧳 a passenger\'s suitcase', pay: 30,
    help: 'Our first customer left their suitcase behind! Please take it to them.' },
  { id: 'builders', town: 'shore', name: 'Peace Builders', icon: '🏗️', color: 0xe08a20, owner: 'Builder Bo', job: 'Builder', type: 'collect', thing: '🧱 bricks', count: 6, pay: 25,
    help: 'We\'re building homes where the army base was! Gather up the bricks for me.' },
];
const HELP_PAY = 50;
// City buildings you can walk into: each floor is FLOOR_H tall; the lobby is
// floor 0 and the roof is one above the top floor. What's on each floor:
export const FLOOR_H = 3.6;
const ROOM_KINDS = ['apartment', 'office', 'gym', 'cafe', 'apartment', 'office', 'arcade'];
export const ROOM_NAMES = { lobby: 'Lobby', apartment: 'Apartment', office: 'Office', gym: 'Gym', cafe: 'Café', arcade: 'Arcade', roof: 'Roof' };                 // a favor pays this (plus the job's wage)

const rand = (a, b) => a + Math.random() * (b - a);

export class Citizen {
  constructor(world) {
    this.w = world;
    this.active = false;
    this.task = null;           // the job you're doing right now (shared by both players)
    this.helped = new Set();    // businesses you've helped
    this.shifts = {};           // shifts worked at each business
    this.earned = 0;
    this.bought = {};           // one-off purchases (gym membership) per hero
    this.buildings = [];        // business buildings and the new cities' houses (for render/citizen.js)
    this.nextTask = 1;
  }

  get total() { return BUSINESSES.length; }
  get helpedCount() { return this.helped.size; }
  get jobs() { return BUSINESSES.filter((b) => this.shifts[b.id]).map((b) => b.job); }
  biz(id) { return BUSINESSES.find((b) => b.id === id); }
  town(id) { return ISLANDS.find((i) => i.id === id); }

  // ---------------------------------------------------------------- peace begins
  update(dt) {
    const w = this.w;
    if (!this.active) {
      if (w.warWon) this.start();
      return;
    }
    // Owners' marks: ❗ a favor to ask, ❓ come back (task done, or a delivery is for them)
    const t = this.task;
    for (const n of w.npcs) {
      if (!n.biz) continue;
      const b = n.biz;
      n.mark = t
        ? ((t.type === 'deliver' && t.to === b.id) || (t.biz === b.id && this.ready(t)) ? '?' : null)
        : !this.helped.has(b.id) ? '!' : null;
    }
    if (t && t.type === 'guard' && !t.doneSaid && this.ready(t)) { t.doneSaid = true; this.say(t, 'All clear! Go back to ' + this.biz(t.biz).owner + ' to get paid.'); }
  }

  start() {
    const w = this.w;
    this.active = true;
    // The camps become cities
    for (const [id, name] of Object.entries(NEW_CITIES)) {
      const is = this.town(id);
      if (!is) continue;
      is.oldName = is.name;
      is.name = name;
      is.town = true;
      is.city = true;
    }
    // Lay out each town's businesses on a ring around its center, doors facing in
    const byTown = {};
    for (const b of BUSINESSES) (byTown[b.town] = byTown[b.town] || []).push(b);
    let k = 1000;
    for (const [townId, list] of Object.entries(byTown)) {
      const is = this.town(townId);
      if (!is) continue;
      // Old towns already have houses on a ring at 0.56 r (open to the south):
      // businesses go further out on the south side. New cities use a full ring.
      const ring = is.city ? is.r * 0.72 : is.r * 0.88;
      const angles = is.city ? list.map((_, i) => -0.4 + i * 1.6) : list.map((_, i) => Math.PI / 2 + (i - (list.length - 1) / 2) * 0.7);
      list.forEach((b, i) => {
        const a = angles[i];
        const x = is.x + Math.cos(a) * ring, z = is.z + Math.sin(a) * ring;
        const yaw = Math.atan2(is.x - x, is.z - z);       // faces the town center
        const fx = Math.sin(yaw), fz = Math.cos(yaw);       // toward the center
        const bw = 7, bd = 5.5, bh = 4.2;
        b.pos = { x, z, yaw, w: bw, d: bd, h: bh };
        b.door = { x: x + fx * (bd / 2 + 0.4), z: z + fz * (bd / 2 + 0.4) };
        b.ownerAt = { x: b.door.x + fx * 1.4 - fz * 1.2, z: b.door.z + fz * 1.4 + fx * 1.2 };
        if (b.shop) b.counter = { x: b.door.x + fx * 1.2 + fz * 2.4, z: b.door.z + fz * 1.2 - fx * 2.4 };
        this.buildings.push({ kind: 'business', biz: b, x, z, yaw, w: bw, d: bd, h: bh });
        w.solids.push({ x, z, w: Math.abs(Math.cos(yaw)) * bw + Math.abs(Math.sin(yaw)) * bd, d: Math.abs(Math.sin(yaw)) * bw + Math.abs(Math.cos(yaw)) * bd, box: true });
        const n = w.newNpc(b.ownerAt.x, b.ownerAt.z, townId, b.owner, false, k++);
        n.biz = b;
        n.stay = true;
        n.face = Math.atan2(is.z - n.z, is.x - n.x);
        n.look.shirt = b.color;
        w.npcs.push(n);
      });
      // A new city also gets homes and people
      if (is.city) {
        for (let i = 0; i < 6; i++) {
          const a = 0.4 + i * 1.05 + 0.5, d = is.r * 0.5;
          const x = is.x + Math.cos(a) * d, z = is.z + Math.sin(a) * d;
          if (groundAt(x, z).kind !== 'land') continue;
          const yaw = Math.atan2(is.x - x, is.z - z);
          this.buildings.push({ kind: 'house', x, z, yaw, w: 5, d: 4.4, h: 3.2, wall: [0xe8dcc0, 0xd8c8a8, 0xf0e8d8][i % 3], roof: [0x3a5a8a, 0x2a7a4a, 0xa83a2a][i % 3] });
          w.solids.push({ x, z, w: 5.2, d: 5.2, box: true });
        }
        for (let i = 0; i < 5; i++) {
          const a = Math.random() * Math.PI * 2, d = rand(4, is.r * 0.3);
          w.npcs.push(w.newNpc(is.x + Math.cos(a) * d, is.z + Math.sin(a) * d, townId, ['Ivy', 'Sam', 'Noor', 'Leo', 'Mia', 'Kai', 'Zoe'][(i + k) % 7], false, k++));
        }
      }
    }
    // Every town grows into a city: blocks of tall buildings, avenues, lights,
    // parked cars and more people (render/citizen.js draws them).
    this.city = { towers: [], roads: [], lights: [], cars: [] };
    for (const is of ISLANDS.filter((i) => i.town)) this.buildCity(is, k += 20);
    // Rooftops become places you can land (world.js groundAt asks ROOFS.at):
    // a grid of 16 m cells lists the buildings over each cell, so it's quick.
    this.roofGrid = new Map();
    const key = (cx, cz) => cx * 100003 + cz;
    for (const t of this.city.towers) {
      for (let cx = Math.floor((t.x - t.w / 2) / 16); cx <= Math.floor((t.x + t.w / 2) / 16); cx++) {
        for (let cz = Math.floor((t.z - t.d / 2) / 16); cz <= Math.floor((t.z + t.d / 2) / 16); cz++) {
          const k2 = key(cx, cz);
          if (!this.roofGrid.has(k2)) this.roofGrid.set(k2, []);
          this.roofGrid.get(k2).push(t);
        }
      }
    }
    ROOFS.at = (x, z) => this.roofAt(x, z);
    // Any Red Army left over goes home
    for (const m of w.mobs) if (m.alive && (m.kind === 'soldier' || m.zone)) m.gone = true;
    w.emit('peace');
    w.emit('citizenMsg', { big: true, title: '🕊️ PEACETIME', sub: `New cities and ${this.total} businesses have opened! Help them all, or get a job and earn a living.` });
  }

  // One town's city: four avenues out from the old center, and city blocks of
  // tall buildings on a grid between them (taller toward the middle). Nothing
  // goes on water, hills, runways, other places, the old war zones, or on top
  // of anything already standing.
  buildCity(is, k) {
    const w = this.w, C = this.city;
    let seed = Math.round(is.x * 7 + is.z * 13) | 1;
    const rnd = () => { seed = (seed * 16807) % 2147483647; if (seed <= 0) seed += 2147483646; return seed / 2147483647; };
    const R = Math.max(is.r, 46);                          // the new cities (old camps) grow as big as the old towns
    const inner = R * 1.12, outer = R * 2.3, CELL = 16;
    const clear = (x, z, pad) => {
      if (groundAt(x, z).kind !== 'land') return false;
      if (w.blocked(x, z, pad)) return false;
      for (const o of ISLANDS) {
        if (o === is) continue;
        if (Math.hypot(o.x - x, o.z - z) < o.r + 12 + pad) return false;
        if (o.runway && Math.hypot(o.runway.x - x, o.runway.z - z) < o.runway.len / 2 + 12) return false;
      }
      for (const o of ISLANDS) for (const h of o.hills) if (Math.hypot(h.x - x, h.z - z) < h.r + pad + 2) return false;
      if (w.war && w.war.zones.some((zn) => Math.hypot(zn.x - x, zn.z - z) < 38)) return false;
      if (w.orbs && w.orbs.vaults.some((v) => Math.hypot(v.x - x, v.z - 2 - z) < 16 + pad)) return false;   // room round a power dungeon's gate (game/orbs.js)
      return Math.hypot(x, z) > 170;                       // not on Home Field
    };
    // Avenues: north, south, east and west from the edge of the old town
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      for (let d = inner - 6; d < outer + 8; d += 8) {
        const x = is.x + dx * d, z = is.z + dz * d;
        if (groundAt(x, z).kind !== 'land') break;
        C.roads.push({ x, z, along: dx ? 'x' : 'z' });
        if (Math.round(d / 8) % 2 === 0) for (const side of [-1, 1]) C.lights.push({ x: x + dz * side * 5, z: z + dx * side * 5 });
        if (rnd() < 0.22) C.cars.push({ x: x + dz * 2.4 * (rnd() < 0.5 ? -1 : 1), z: z + dx * 2.4 * (rnd() < 0.5 ? -1 : 1), yaw: dx ? Math.PI / 2 : 0, color: [0xd03020, 0x2a6ae0, 0xf0f0f0, 0x222428, 0xf0c020, 0x30a050][Math.floor(rnd() * 6)] });
      }
    }
    // City blocks
    const n = Math.ceil(outer / CELL);
    for (let gx = -n; gx <= n; gx++) for (let gz = -n; gz <= n; gz++) {
      if (gx === 0 || gz === 0) continue;                  // the avenues
      const x = is.x + gx * CELL + (rnd() - 0.5) * 3, z = is.z + gz * CELL + (rnd() - 0.5) * 3;
      const d = Math.hypot(x - is.x, z - is.z);
      if (d < inner + 6 || d > outer || rnd() < 0.18) continue;   // some plazas and gaps
      const bw = 8 + rnd() * 4, bd = 8 + rnd() * 4;
      if (!clear(x, z, Math.max(bw, bd) / 2 + 1)) continue;
      const near = 1 - (d - inner) / (outer - inner);      // 1 next to the old town, 0 at the edge
      const h = 9 + rnd() * 10 + near * near * (18 + rnd() * 26);
      // The front door faces the old town center (on whichever side is closer)
      const ddx = is.x - x, ddz = is.z - z, side = Math.abs(ddx) > Math.abs(ddz) ? { dx: Math.sign(ddx), dz: 0 } : { dx: 0, dz: Math.sign(ddz) };
      const half = side.dx ? bw / 2 : bd / 2;
      C.towers.push({ x, z, w: bw, d: bd, h, town: is.id, id: C.towers.length,
        floors: Math.max(2, Math.floor((h - 1) / FLOOR_H)),
        side, door: { x: x + side.dx * (half + 0.9), z: z + side.dz * (half + 0.9) },
        color: [0xb8bcc4, 0xd8d0c0, 0x8a9aa8, 0xc8b8a0, 0x9aa0a8, 0xe0d8d0, 0x6a7a8a][Math.floor(rnd() * 7)], roof: rnd() < 0.4 });
      w.solids.push({ x, z, w: bw, d: bd, box: true });
    }
    // More people out on the streets
    for (let i = 0; i < 8; i++) {
      const a = rnd() * Math.PI * 2, d = inner + rnd() * (outer - inner) * 0.6;
      const x = is.x + Math.cos(a) * d, z = is.z + Math.sin(a) * d;
      if (groundAt(x, z).kind !== 'land' || w.blocked(x, z, 1)) continue;
      w.npcs.push(w.newNpc(x, z, is.id, ['Ava', 'Ben', 'Cleo', 'Dev', 'Eli', 'Fay', 'Gus', 'Hana', 'Ira', 'Jo'][(i + k) % 10], false, k + i));
    }
  }

  // ---------------------------------------------------------------- talking to owners
  say(t, text) {
    const b = this.biz(t ? t.biz : null);
    this.w.emit('talk', { name: b ? b.owner : 'Citizen', text });
  }

  talk(n) {
    const b = n.biz, t = this.task, w = this.w;
    const speak = (text) => w.emit('talk', { name: b.owner, text });
    // A delivery for this business
    if (t && t.type === 'deliver' && t.to === b.id) { speak(`${t.thing}? For me? Thank you so much!`); this.finish(); return; }
    if (t && t.biz === b.id) {
      if (this.ready(t)) { this.finish(); return; }
      speak(t.type === 'collect' ? `Keep going! ${t.left()} more ${t.thing} to find around ${this.town(b.town).name}.` : `There are still ${t.left()} pests out there!`);
      return;
    }
    if (t) { speak(`You're busy with ${this.biz(t.biz).owner}'s job. Finish that first, then come see me!`); return; }
    const help = !this.helped.has(b.id);
    this.begin(b, help);
    speak(help ? b.help : `Ready for a shift as our ${b.job}? It pays 🪙 ${b.pay}.`);
  }

  // A favor (help) or a work shift at business b
  begin(b, help) {
    const w = this.w, is = this.town(b.town);
    const type = help && b.helpType ? b.helpType : b.type;
    const t = { id: this.nextTask++, biz: b.id, help, type, pay: b.pay + (help ? HELP_PAY : 0), thing: (help && b.helpThing) || b.thing };
    if (type === 'deliver') {
      // To a business in another town (somewhere new each time, if possible)
      const others = BUSINESSES.filter((o) => o.town !== b.town && o.door);
      const to = others[Math.floor(Math.random() * others.length)];
      t.to = to.id;
      const dist = Math.hypot(to.door.x - b.door.x, to.door.z - b.door.z);
      t.pay += Math.round(dist / 60);                  // farther pays more
      t.left = () => 1;
    } else if (type === 'collect') {
      t.items = [];
      const n = b.count || 5;
      for (let i = 0; i < n; i++) {
        let x = 0, z = 0;
        for (let tries = 0; tries < 20; tries++) {
          const a = Math.random() * Math.PI * 2, d = rand(is.r * 0.35, is.r * 1.1);
          x = is.x + Math.cos(a) * d; z = is.z + Math.sin(a) * d;
          if (groundAt(x, z).kind === 'land' && !w.blocked(x, z, 1)) break;
        }
        const it = { id: w.nextId++, type: 'job', task: t.id, icon: t.thing.split(' ')[0], name: t.thing, x, z, t: 0, keep: true };
        w.items.push(it);
        t.items.push(it.id);
      }
      t.left = () => w.items.filter((it) => it.task === t.id).length;
    } else {
      // Guard: pests turn up around the town
      t.mobs = (help ? b.pests : b.pests || ['zombie', 'spider', 'zombie']).map((kind, i, arr) => {
        const a = (i / arr.length) * Math.PI * 2 + rand(-0.3, 0.3), d = is.r * rand(0.8, 1.1);
        let x = is.x + Math.cos(a) * d, z = is.z + Math.sin(a) * d;
        if (groundAt(x, z).kind !== 'land' || w.blocked(x, z, 1)) { x = is.x + Math.cos(a) * is.r * 0.6; z = is.z + Math.sin(a) * is.r * 0.6; }
        const m = w.spawnMob(kind, x, z, null);
        m.state = 'chase'; m.leash = 70; m.jobTask = t.id;
        return m;
      });
      t.left = () => t.mobs.filter((m) => m.alive && !m.gone).length;
    }
    this.task = t;
    w.emit('citizenMsg', { title: help ? `🤝 HELPING ${b.name.toUpperCase()}` : `💼 SHIFT: ${b.job.toUpperCase()}`, sub: this.taskLine });
  }

  ready(t) { return t.type !== 'deliver' && t.left() === 0; }

  finish() {
    const t = this.task, w = this.w;
    if (!t) return;
    const b = this.biz(t.biz);
    this.task = null;
    w.gold += t.pay;
    this.earned += t.pay;
    let sub = `+🪙 ${t.pay}`;
    if (t.help) {
      this.helped.add(b.id);
      sub += ` · ${b.owner} will hire you now (talk to them again)`;
    } else {
      this.shifts[b.id] = (this.shifts[b.id] || 0) + 1;
      if (this.shifts[b.id] === 1) sub += ` · You're now employed as a ${b.job}!`;
    }
    w.emit('citizenMsg', { title: t.help ? `🤝 ${b.name.toUpperCase()} HELPED` : '💰 PAYDAY', sub });
    if (t.help && this.helped.size === this.total) {
      w.emit('citizenMsg', { big: true, title: '🏙️ HERO OF PEACE', sub: `You helped all ${this.total} businesses! Keep working your jobs to earn more.` });
    }
  }

  // ---------------------------------------------------------------- shops
  use(h) {
    if (!this.active || h.inJet) return;
    // A city building's front door
    if (this.city && !h.inBuilding) {
      for (const t of this.city.towers) {
        if (Math.abs(t.door.x - h.x) > 2.2 || Math.abs(t.door.z - h.z) > 2.2 || Math.hypot(t.door.x - h.x, t.door.z - h.z) > 1.9) continue;
        h.use = { kind: 'citizen', act: 'enter', tower: t, x: t.door.x, z: t.door.z, label: `🏢 Go inside (${t.floors} floors and a roof)` };
      }
    }
    for (const b of BUSINESSES) {
      if (!b.counter || Math.hypot(b.counter.x - h.x, b.counter.z - h.z) > 1.6) continue;
      const s = b.shop;
      const gun = s.kind === 'gun', owned = gun && h.ranged === 'rifle';
      const price = owned ? s.ammoPrice : s.price;
      const label = s.kind === 'gym' && this.bought[`gym${h.index}`] ? '💪 Gym membership: already a member' : `🛒 ${owned ? 'Buy 20 rifle ammo' : s.label} (🪙 ${price})`;
      h.use = { kind: 'citizen', act: 'buy', biz: b, price, x: b.counter.x, z: b.counter.z, label };
    }
  }

  act(h, use) {
    if (use.act === 'enter') { this.enter(h, use.tower); return; }
    const w = this.w, b = use.biz, s = b.shop;
    if (s.kind === 'gym' && this.bought[`gym${h.index}`]) return;
    if (w.gold < use.price) { w.emit('citizenMsg', { title: '🪙 NOT ENOUGH GOLD', sub: `You need 🪙 ${use.price}. Work a shift to earn more!`, hero: h }); return; }
    w.gold -= use.price;
    if (s.kind === 'meal') h.hp = h.maxHp;
    else if (s.kind === 'gym') { this.bought[`gym${h.index}`] = true; h.maxHp += 25; h.hp = h.maxHp; }
    else if (s.kind === 'gun') { if (h.ranged === 'rifle') h.arrows += 20; else { h.ranged = 'rifle'; h.arrows += 20; } }
    w.emit('citizenMsg', { title: `🛒 ${b.name.toUpperCase()}`, sub: s.kind === 'meal' ? 'Delicious! Full health.' : s.kind === 'gym' ? 'Membership card: +25 max health!' : 'Locked and loaded!', hero: h });
  }

  // The roof of a city building at (x, z), if there is one
  roofAt(x, z) {
    const list = this.roofGrid && this.roofGrid.get(Math.floor(x / 16) * 100003 + Math.floor(z / 16));
    if (!list) return null;
    for (const t of list) {
      if (Math.abs(x - t.x) <= t.w / 2 && Math.abs(z - t.z) <= t.d / 2) {
        return { h: LAND_Y + t.h + 0.5, kind: 'roof', island: this.town(t.town), tower: t };
      }
    }
    return null;
  }

  // Getting out of a vehicle parked on a rooftop: you step out onto the roof
  // of that building (the elevator takes you down from there).
  roofLanding(h, j) {
    const t = j.roof;
    if (!t) return false;
    const lx = Math.max(-t.w / 2 + 0.8, Math.min(t.w / 2 - 0.8, j.x - t.x + 2.2));
    const lz = Math.max(-t.d / 2 + 0.8, Math.min(t.d / 2 - 0.8, j.z - t.z + 1.2));
    h.inJet = false;
    h.inBuilding = { tower: t, floor: t.floors + 1, lx, lz };
    j.engineOn = false;
    j.scope = null;
    this.placeInside(h);
    this.w.emit('citizenMsg', { title: '🚁 ON THE ROOF', sub: 'Take the 🛗 elevator down, or climb back in to fly off.', hero: h });
    return true;
  }

  // ---------------------------------------------------------------- inside a building
  floorKind(t, f) {
    if (f === 0) return 'lobby';
    if (f > t.floors) return 'roof';
    return ROOM_KINDS[(f + t.id * 3) % ROOM_KINDS.length];
  }

  // Spots inside (local coordinates from the building's center; the door side
  // is t.side): the elevator in the back corner, the exit by the door, and a
  // bed in apartments.
  spots(t) {
    const hx = t.w / 2 - 1.2, hz = t.d / 2 - 1.2, s = t.side;
    // "Back" is away from the door
    const back = { x: -s.dx * hx, z: -s.dz * hz }, across = { x: s.dz ? hx : 0, z: s.dx ? hz : 0 };
    return {
      elevator: { x: back.x + across.x * 0.85, z: back.z + across.z * 0.85 },
      exit: { x: s.dx * hx, z: s.dz * hz },
      bed: { x: back.x - across.x * 0.6, z: back.z - across.z * 0.6 },
    };
  }

  enter(h, t) {
    const sp = this.spots(t);
    h.inBuilding = { tower: t, floor: 0, lx: sp.exit.x * 0.75, lz: sp.exit.z * 0.75 };
    h.scope = null; h.tower = null;
    this.placeInside(h);
    h.face = Math.atan2(-t.side.dz, -t.side.dx);
    this.w.emit('citizenMsg', { title: '🏢 LOBBY', sub: `The 🛗 elevator in the back goes up ${t.floors} floors to the roof.`, hero: h });
  }

  placeInside(h) {
    const b = h.inBuilding, t = b.tower;
    h.x = t.x + b.lx; h.z = t.z + b.lz;
    h.elev = b.floor > t.floors ? t.h + 0.5 : b.floor * FLOOR_H;     // the roof is on top of the building
  }

  leave(h) {
    const t = h.inBuilding.tower;
    h.inBuilding = null;
    h.elev = 0;
    h.x = t.door.x + t.side.dx * 0.8; h.z = t.door.z + t.side.dz * 0.8;
    h.face = Math.atan2(t.side.dz, t.side.dx);
    h.use = null;
  }

  // Walking around inside: the stick moves you (kept inside the walls), Y uses
  // what's next to you: the elevator (next floor up; from the roof, back down
  // to the lobby), the door out (lobby), or a bed (apartments).
  updateInterior(h, s, dt) {
    const b = h.inBuilding, t = b.tower, w = this.w;
    h.safeT = Math.max(h.safeT, 0.2);                    // nobody can hurt you indoors
    h.calmT = (h.calmT || 0) + dt;
    w.lookAround(h, s, dt);                              // first person
    const { x: mx, z: mz } = w.walkDir(h, s), mag = Math.hypot(mx, mz);
    const ox = b.lx, oz = b.lz;
    if (mag > 0.15) {
      const k = 4.2 * dt;
      b.lx = Math.max(-t.w / 2 + 0.7, Math.min(t.w / 2 - 0.7, b.lx + mx * k));
      b.lz = Math.max(-t.d / 2 + 0.7, Math.min(t.d / 2 - 0.7, b.lz + mz * k));
    }
    const moved = Math.hypot(b.lx - ox, b.lz - oz);
    h.moving = moved > 0.002;
    h.walk = (h.walk || 0) + moved * 2.2;
    this.placeInside(h);
    const sp = this.spots(t), kind = this.floorKind(t, b.floor), near = (p, r = 1.3) => Math.hypot(b.lx - p.x, b.lz - p.z) < r;
    h.use = null;
    const next = b.floor > t.floors ? 0 : b.floor + 1;
    const nextName = next === 0 ? 'the Lobby' : next > t.floors ? 'the Roof' : `Floor ${next}: ${ROOM_NAMES[this.floorKind(t, next)]}`;
    const j = w.jets[h.index];
    const parked = kind === 'roof' && j && j.alive && j.landed && j.roof === t && Math.hypot(t.x + b.lx - j.x, t.z + b.lz - j.z) < 3.2;
    if (near(sp.elevator)) h.use = { kind: 'inside', act: 'elevator', x: h.x, z: h.z, label: `🛗 Elevator → ${nextName}` };
    else if (parked) h.use = { kind: 'inside', act: 'board', x: j.x, z: j.z, label: `🚁 Climb in: ${CRAFT[j.craft] ? CRAFT[j.craft].label : 'your vehicle'}` };
    else if (b.floor === 0 && near(sp.exit, 1.6)) h.use = { kind: 'inside', act: 'exit', x: h.x, z: h.z, label: '🚪 Go back outside' };
    else if (kind === 'apartment' && near(sp.bed, 1.6)) h.use = { kind: 'inside', act: 'sleep', x: h.x, z: h.z, label: w.isNight || w.sunHeight < 0.12 ? '🛏️ Sleep until morning' : '🛏️ Rest in bed' };
    if (!s.upper || !h.use) return;
    if (h.use.act === 'exit') { this.leave(h); return; }
    if (h.use.act === 'board') { h.inBuilding = null; h.elev = 0; w.board(); return; }
    if (h.use.act === 'sleep') { w.sleep(h); return; }
    if (h.use.act === 'elevator') {
      b.floor = next;
      this.placeInside(h);
      const k2 = this.floorKind(t, next);
      w.emit('citizenMsg', { title: next === 0 ? '🛗 LOBBY' : k2 === 'roof' ? '🛗 THE ROOF' : `🛗 FLOOR ${next}`, sub: k2 === 'roof' ? 'What a view of the city!' : ROOM_NAMES[k2], hero: h });
    }
  }

  // ---------------------------------------------------------------- HUD
  get statusLine() {
    if (!this.active) return '';
    const jobs = this.jobs;
    return `🤝 Helped ${this.helpedCount} / ${this.total} · 💼 ${jobs.length ? jobs.join(', ') : 'No job yet'}`;
  }

  // What to do now, with a direction and distance from player 1
  get taskLine() {
    const t = this.task;
    if (!this.active) return '';
    if (!t) return this.helped.size < this.total ? 'Find a business owner with ❗ and talk to them' : 'Talk to any business owner to work a shift';
    const b = this.biz(t.biz);
    const where = (x, z) => {
      const h = this.w.heroes[0], j = this.w.jets[0];
      const px = h.inJet ? j.x : h.x, pz = h.inJet ? j.z : h.z;
      const dx = x - px, dz = z - pz, d = Math.hypot(dx, dz);
      if (d < 25) return 'right here';
      const dirs = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
      const a = Math.atan2(dx, -dz);                        // north is -z
      return `${Math.round(d)} m ${dirs[(Math.round(a / (Math.PI / 4)) + 8) % 8]}`;
    };
    if (t.type === 'deliver') {
      const to = this.biz(t.to);
      return `Take ${t.thing} to ${to.owner} at ${to.name}, ${this.town(to.town).name} (${where(to.door.x, to.door.z)})`;
    }
    const is = this.town(b.town);
    if (this.ready(t)) return `Done! Go back to ${b.owner} at ${b.name} (${where(b.door.x, b.door.z)})`;
    return t.type === 'collect' ? `Collect ${t.left()} ${t.thing} around ${is.name} (${where(is.x, is.z)})`
      : `Chase off ${t.left()} pests around ${is.name} (${where(is.x, is.z)})`;
  }
}
