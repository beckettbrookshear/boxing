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

import { ISLANDS, groundAt, LAND_Y } from './world.js';

// The camps' new names once the war is over
export const NEW_CITIES = { redpoint: 'Liberty Harbor', ironcliff: 'Cliffside City', redbase: 'Peace City' };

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
  { id: 'docks', town: 'redpoint', name: 'Harbor Docks', icon: '⚓', color: 0x5a6a7a, owner: 'Captain Reed', job: 'Dock Worker', type: 'collect', thing: '📦 cargo crate', count: 5, pay: 25,
    help: 'The old camp left crates all over my new docks. Help me gather them!' },
  { id: 'diner', town: 'redpoint', name: 'Harbor Diner', icon: '🍔', color: 0xe05a3a, owner: 'Chef Lulu', job: 'Delivery Driver', type: 'deliver', thing: '🍔 a takeout order', pay: 25,
    help: 'My very first takeout order! Can you deliver it before it gets cold?',
    shop: { kind: 'meal', label: 'Buy a burger: full health', price: 8 } },
  { id: 'mine', town: 'ironcliff', name: 'Cliffside Mine', icon: '⛏️', color: 0x8a7a6a, owner: 'Miner Grit', job: 'Miner', type: 'collect', thing: '🪨 ore', count: 6, pay: 25,
    help: 'Skeletons crawled out of the old mine shafts! Clear them out and we can dig again.', helpType: 'guard', pests: ['skeleton', 'skeleton', 'zombie'] },
  { id: 'gunsmith', town: 'ironcliff', name: 'Cliffside Gunsmith', icon: '🔫', color: 0x3a3a40, owner: 'Gunsmith Ada', job: 'Security Guard', type: 'guard', pests: ['zombie', 'spider', 'skeleton', 'zombie'], pay: 35,
    help: 'Monsters keep sniffing around my shop at night. Keep the street safe!',
    shop: { kind: 'gun', label: 'Buy a rifle (or 20 ammo if you have one)', price: 120, ammoPrice: 15 } },
  { id: 'taxi', town: 'redbase', name: 'Peace City Taxis', icon: '🚕', color: 0xf0c020, owner: 'Driver Dot', job: 'Taxi Driver', type: 'deliver', thing: '🧳 a passenger\'s suitcase', pay: 30,
    help: 'Our first customer left their suitcase behind! Please take it to them.' },
  { id: 'builders', town: 'redbase', name: 'Peace Builders', icon: '🏗️', color: 0xe08a20, owner: 'Builder Bo', job: 'Builder', type: 'collect', thing: '🧱 bricks', count: 6, pay: 25,
    help: 'We\'re building homes where the army base was! Gather up the bricks for me.' },
];
const HELP_PAY = 50;                 // a favor pays this (plus the job's wage)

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
    // Any Red Army left over goes home
    for (const m of w.mobs) if (m.alive && (m.kind === 'soldier' || m.zone)) m.gone = true;
    w.emit('peace');
    w.emit('citizenMsg', { big: true, title: '🕊️ PEACETIME', sub: `New cities and ${this.total} businesses have opened! Help them all, or get a job and earn a living.` });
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
    const w = this.w, b = use.biz, s = b.shop;
    if (s.kind === 'gym' && this.bought[`gym${h.index}`]) return;
    if (w.gold < use.price) { w.emit('citizenMsg', { title: '🪙 NOT ENOUGH GOLD', sub: `You need 🪙 ${use.price}. Work a shift to earn more!`, hero: h }); return; }
    w.gold -= use.price;
    if (s.kind === 'meal') h.hp = h.maxHp;
    else if (s.kind === 'gym') { this.bought[`gym${h.index}`] = true; h.maxHp += 25; h.hp = h.maxHp; }
    else if (s.kind === 'gun') { if (h.ranged === 'rifle') h.arrows += 20; else { h.ranged = 'rifle'; h.arrows += 20; } }
    w.emit('citizenMsg', { title: `🛒 ${b.name.toUpperCase()}`, sub: s.kind === 'meal' ? 'Delicious! Full health.' : s.kind === 'gym' ? 'Membership card: +25 max health!' : 'Locked and loaded!', hero: h });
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
