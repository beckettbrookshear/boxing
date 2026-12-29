// Grocery stores and banks in every town (Mega Mix, game/world.js).
//
// 🛒 GROCERY STORE: walk in, grab food off the shelves (Y) into your cart,
// and pay at the counter (Y). Or don't pay... The shopkeeper behind the
// counter watches the store (their view shows as a cone on the floor), but
// now and then looks away: at their paperwork, or on the phone. Carry unpaid
// food where they can see you and they get suspicious (?); too long and
// they shout and run after you (!). Hold LT / Shift to sneak: slower, they
// only see you up close, and shelves hide you. Walk out the door with your
// cart and it's yours. If the shopkeeper catches you, they take it all back
// and you pay a fine. Escape and you got away with it.
//
// 🏦 BANK: the vault at the back is sealed: steel walls and a locked door.
// The only way in is from underneath: dig a tunnel (game/tunnels.js) under
// the vault and dig up into it. Grab the money bags (Y, up to 3: they're
// heavy). The silent alarm goes off a few seconds after you take the first
// one: the vault door swings open and the guards come for you. Get back down
// your hole with the bags and they're yours. Caught, and the bags go back
// (and there's a fine). The bank patches its floor and refills the vault
// the next day.
//
// Drawn by render/heist.js; world.js calls use / act / update / talk.

import { ISLANDS, groundAt } from './world.js';
import { GOODS } from './ranch.js';
import { SLEEP_COST } from './hunger.js';
import { hasPower } from './orbs.js';

export const STORE = { W: 14, D: 10, H: 3.4 };
export const BANK = { W: 16, D: 15, H: 4.2 };
export const POLICE = { W: 12, D: 9, H: 3.6 };
const COP_SPEED = 4.8, JAIL_T = 9;   // a night in jail takes this many seconds
const DOOR = 2.6;                 // door gap in the front wall
const WALL = 0.3;
const CART_MAX = 12, BAGS_MAX = 3;
const SEE = { range: 11, sneak: 5.5, half: 0.75 };   // the shopkeeper's view
const CHASE_SPEED = 4.9, GUARD_SPEED = 4.6, CATCH = 0.9;
const ALARM_DELAY = 10, CALM_AFTER = 30;
const FINE_STORE = 15, FINE_BANK = 60;
// What's on the shelves (game/ranch.js GOODS)
const STOCK = ['bread', 'milk', 'egg', 'cheese', 'apple', 'banana', 'cookie', 'chocolate', 'soup', 'carrot', 'butter', 'watermelon'];
const RESTOCK = 45;               // seconds for a shelf spot to get one back
const STAFF = {
  oakvale: { clerk: 'Gus the Grocer', teller: 'Penny Banks', bank: 'Oakvale Savings', store: 'Oakvale Grocery' },
  seaside: { clerk: 'Mabel', teller: 'Mr. Coins', bank: 'Lakeside Bank', store: 'Lakeside Market' },
  highfield: { clerk: 'Big Sal', teller: 'Ms. Vault', bank: 'Highfield Bank & Trust', store: 'Highfield Foods' },
};
const rand = (a, b) => a + Math.random() * (b - a);
const wrap = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

// ---------------------------------------------------------------- building geometry
// Every building is axis-aligned, turned a quarter at a time (rot 0..3) so its
// door (local +z) faces the town square. Local <-> world:
function frame(b) {
  const a = b.rot * Math.PI / 2, c = Math.round(Math.cos(a)), s = Math.round(Math.sin(a));
  b.toW = (lx, lz) => ({ x: b.x + lx * c - lz * s, z: b.z + lx * s + lz * c });
  b.toL = (x, z) => { const dx = x - b.x, dz = z - b.z; return { x: dx * c + dz * s, z: -dx * s + dz * c }; };
  b.dirW = (la) => Math.atan2(Math.sin(la) * c + Math.cos(la) * s, Math.cos(la) * c - Math.sin(la) * s);   // local angle (0 = local +x) -> world
  b.inside = (x, z, pad = 0) => { const p = b.toL(x, z); return Math.abs(p.x) < b.W / 2 - pad && Math.abs(p.z) < b.D / 2 - pad; };
}
// A solid box given in local coordinates
function box(w, b, lx, lz, bw, bd, tag) {
  const p = b.toW(lx, lz), odd = b.rot % 2 === 1;
  const s = { x: p.x, z: p.z, w: odd ? bd : bw, d: odd ? bw : bd, box: true, r: Math.hypot(bw, bd) / 2, heist: b.id, tag, lx, lz, lw: bw, ld: bd };
  w.solids.push(s);
  b.solids.push(s);
  return s;
}
function shell(w, b) {
  const { W, D } = b, side = (W - DOOR) / 2;
  box(w, b, 0, -D / 2, W, WALL, 'wall');
  box(w, b, -W / 2, 0, WALL, D, 'wall');
  box(w, b, W / 2, 0, WALL, D, 'wall');
  box(w, b, -W / 2 + side / 2, D / 2, side, WALL, 'wall');
  box(w, b, W / 2 - side / 2, D / 2, side, WALL, 'wall');
}

export class Heist {
  constructor(world) {
    this.w = world;
    this.stores = [];
    this.banks = [];
    this.stations = [];   // police stations with a jail cell
    this.version = 0;
    const towns = ISLANDS.filter((i) => i.town && STAFF[i.id]);
    let k = 900;
    for (const is of towns) {
      const st = STAFF[is.id];
      const s = this.place(is, 'store', 2.05, STORE);
      if (s) { Object.assign(s, { name: st.store }); this.setupStore(s, st, k++); this.stores.push(s); }
      const b = this.place(is, 'bank', 1.05, BANK);
      if (b) { Object.assign(b, { name: st.bank }); this.setupBank(b, st, k++); this.banks.push(b); }
      const p = this.place(is, 'police', Math.PI / 2, POLICE, 1.1) || this.place(is, 'police', -Math.PI / 2, POLICE, 0.95);
      if (p) { Object.assign(p, { name: `${is.name} Police` }); this.setupPolice(p, st, k++); this.stations.push(p); }
    }
    this.jailT = 0; this.jailD = 0;   // a night in jail: seconds left, and how far the clock has to go
  }

  // Find open land for a building on the open (south) side of the town square
  place(is, kind, angle, size, dist = 0.6) {
    const w = this.w;
    for (let t = 0; t < 40; t++) {
      const a = angle + (t % 2 ? 1 : -1) * Math.ceil(t / 2) * 0.12, d = is.r * (dist + (t % 5) * 0.04);
      const x = Math.round(is.x + Math.cos(a) * d), z = Math.round(is.z + Math.sin(a) * d);
      // Door toward the square
      const rot = ((Math.round(Math.atan2(-(is.x - x), is.z - z) / (Math.PI / 2)) % 4) + 4) % 4;
      const b = { id: `${kind}:${is.id}`, kind, town: is.id, x, z, rot, W: size.W, D: size.D, H: size.H, solids: [] };
      frame(b);
      const hw = (rot % 2 ? b.D : b.W) / 2 + 1.5, hd = (rot % 2 ? b.W : b.D) / 2 + 1.5;
      let ok = true;
      for (let i = -2; i <= 2 && ok; i++) for (let j = -2; j <= 2 && ok; j++) if (groundAt(x + i * hw / 2, z + j * hd / 2).kind !== 'land') ok = false;
      if (!ok) continue;
      if (w.solids.some((s) => (s.box ? Math.abs(s.x - x) < s.w / 2 + hw && Math.abs(s.z - z) < s.d / 2 + hd : Math.abs(s.x - x) < s.r + hw && Math.abs(s.z - z) < s.r + hd))) continue;
      if (w.npcs.some((n) => n.giver && Math.abs(n.x - x) < hw + 2 && Math.abs(n.z - z) < hd + 2)) continue;
      // Nobody standing where the walls go
      for (const n of w.npcs) if (Math.abs(n.x - x) < hw && Math.abs(n.z - z) < hd) { n.x = n.home.x = x + hw + 2; n.z = n.home.z = z; }
      shell(w, b);
      return b;
    }
    return null;
  }

  staff(b, name, lx, lz, la, k, look) {
    const w = this.w, p = b.toW(lx, lz);
    const n = w.newNpc(p.x, p.z, b.town, name, false, k);
    Object.assign(n, { heist: b.id, stay: true, trade: null, post: { x: p.x, z: p.z, face: b.dirW(la) }, face: b.dirW(la) });
    if (look) Object.assign(n.look, look);
    w.npcs.push(n);
    return n;
  }

  setupStore(s, st, k) {
    const w = this.w;
    // The counter by the door (left), the shopkeeper behind it
    box(w, s, -4.6, 2.2, 0.9, 3.2, 'counter');
    s.payAt = { lx: -3.5, lz: 2.2 };
    s.clerk = this.staff(s, st.clerk, -6, 2.2, 0, k, { shirt: 0x2a8a4a });
    s.clerk.role = 'clerk';
    s.mood = { mode: 'watch', t: rand(4, 7), sus: 0, wary: 0, chase: null, sweep: 0 };
    // Three shelves across the store and one along the back wall
    s.spots = [];
    let g = 0;
    const add = (lx, lz) => { s.spots.push({ lx, lz, ...s.toW(lx, lz), good: STOCK[g++ % STOCK.length], stock: 3, max: 3, t: 0 }); };
    for (const sx of [-1, 2.2, 5.4]) {
      box(w, s, sx, -0.9, 0.8, 4.2, 'shelf');
      for (const sz of [-2.4, -0.9, 0.6]) { add(sx - 0.75, sz); add(sx + 0.75, sz); }
    }
    box(w, s, 0.5, -s.D / 2 + 0.45, 11, 0.6, 'shelf');
    for (const sx of [-4, -1.5, 1, 3.5]) add(sx, -s.D / 2 + 1.15);
    for (const sp of s.spots) if (sp.lx > 6.2) Object.assign(sp, { lx: 6.2 }, s.toW(6.2, sp.lz));
  }

  setupBank(b, st, k) {
    const w = this.w;
    // The vault: the back of the building, sealed by a steel door
    const vz = -1;   // the vault's front wall (deep enough that a tunnel block always fits under it)
    b.vault = { x0: -5, x1: 5, z0: -b.D / 2, z1: vz };
    box(w, b, -5, (vz - b.D / 2) / 2, 0.5, vz + b.D / 2, 'vaultwall');
    box(w, b, 5, (vz - b.D / 2) / 2, 0.5, vz + b.D / 2, 'vaultwall');
    box(w, b, -3.1, vz, 3.8, 0.5, 'vaultwall');
    box(w, b, 3.1, vz, 3.8, 0.5, 'vaultwall');
    b.door = box(w, b, 0, vz, 2.4, 0.5, 'vaultdoor');
    b.doorOpen = 0;
    // The counter, the teller behind it, and a guard by the front door
    box(w, b, -1.5, 1.8, 10, 0.8, 'counter');
    b.teller = this.staff(b, st.teller, -1.5, 0.5, Math.PI / 2, k, { shirt: 0x2a3a6a });
    b.teller.role = 'teller';
    b.guards = [this.staff(b, 'Guard', 4.5, b.D / 2 - 1.5, -Math.PI / 2, k + 40, { shirt: 0x1a2a5a, pants: 0x1a1a2a })];
    b.guards[0].role = 'guard';
    // Money bags
    b.bags = [[-3.6, -6.5], [-1.8, -6.5], [0, -6.5], [1.8, -6.5], [3.6, -6.5], [-3.9, -2.2], [3.9, -2.2]].map(([lx, lz]) => ({ lx, lz, ...b.toW(lx, lz), taken: false, value: 0 }));
    this.refill(b);
    b.alarm = { on: false, t: 0, calm: 0, breach: null };
  }
  setupPolice(p, st, k) {
    const w = this.w;
    // The jail cell in the back corner: bars, and a barred door that locks
    p.cell = { x0: -p.W / 2, x1: -1.5, z0: -p.D / 2, z1: -0.5, lx: -3.75, lz: -2.6 };
    box(w, p, -5.2, -0.5, 1.6, 0.2, 'bars');
    box(w, p, -2.25, -0.5, 1.5, 0.2, 'bars');
    box(w, p, -1.5, -2.5, 0.2, 4, 'bars');
    p.door = box(w, p, -3.7, -0.5, 1.4, 0.2, 'celldoor');
    p.locked = true;
    box(w, p, 2.6, -1.2, 2.6, 0.9, 'desk');
    p.cops = ['Officer Dale', 'Officer Ruiz'].map((name, i) => {
      const n = this.staff(p, name, i ? 1.8 : -1.8, p.D / 2 + 1.6, Math.PI / 2, k + 70 + i, { shirt: 0x1a3a8a, pants: 0x1a1a3a });
      n.role = 'cop';
      return n;
    });
  }
  // A door you can't walk through while it's shut (the vault door, a cell door)
  setSolid(o, on) {
    const i = this.w.solids.indexOf(o);
    if (on && i < 0) this.w.solids.push(o);
    else if (!on && i >= 0) this.w.solids.splice(i, 1);
  }
  inCell(p, x, z) { const q = p.toL(x, z), c = p.cell; return q.x > c.x0 && q.x < c.x1 && q.z > c.z0 && q.z < c.z1; }

  refill(b) {
    for (const g of b.bags) { g.taken = false; g.value = Math.round(rand(60, 140) / 5) * 5; }
    b.day = this.w.dayCount || 0;
    this.version++;
  }
  inVault(b, x, z) { const p = b.toL(x, z), v = b.vault; return p.x > v.x0 + 0.3 && p.x < v.x1 - 0.3 && p.z > v.z0 + 0.3 && p.z < v.z1 - 0.3; }
  get all() { return [...this.stores, ...this.banks, ...this.stations]; }
  buildingAt(x, z, pad = 0) { return this.all.find((b) => b.inside(x, z, pad)) || null; }

  // ---------------------------------------------------------------- Y: what you can do here
  use(h) {
    if (h.inJet || h.under || !h.alive) return null;
    const b = this.buildingAt(h.x, h.z);
    if (!b) return null;
    const near = (p, r) => Math.hypot(p.x - h.x, p.z - h.z) < r;
    if (b.kind === 'police') return null;
    if (b.kind === 'store') {
      const cart = this.cartOf(h, b);
      const pay = b.toW(b.payAt.lx, b.payAt.lz);
      if (near(pay, 1.6) && cart.n && !b.mood.chase) {
        const cost = this.cost(cart);
        return { kind: 'heist', act: 'pay', b, x: pay.x, z: pay.z, label: w_gold(this.w) >= cost ? `🛒 Pay for your cart: ${cost} 🪙` : `🛒 Pay: ${cost} 🪙 (you only have ${w_gold(this.w)})` };
      }
      let best = null, bd = 1.35;
      for (const sp of b.spots) { const d = Math.hypot(sp.x - h.x, sp.z - h.z); if (sp.stock > 0 && d < bd) { bd = d; best = sp; } }
      if (best) {
        const G = GOODS[best.good];
        return { kind: 'heist', act: 'grab', b, spot: best, x: best.x, z: best.z, label: cart.n >= CART_MAX ? '🛒 Your cart is full' : `${G.icon} Take a ${G.one} (${G.price} 🪙) · ${best.stock} left` };
      }
    } else {
      if (!this.inVault(b, h.x, h.z)) return null;
      let best = null, bd = 1.4;
      for (const g of b.bags) { const d = Math.hypot(g.x - h.x, g.z - h.z); if (!g.taken && d < bd) { bd = d; best = g; } }
      if (best) return { kind: 'heist', act: 'bag', b, bag: best, x: best.x, z: best.z, label: (h.loot && h.loot.bags.length >= BAGS_MAX) ? '💰 You can\'t carry any more bags!' : `💰 Grab a money bag (${best.value} 🪙)` };
    }
    return null;
  }

  act(h, u) {
    const w = this.w, b = u.b;
    if (u.act === 'grab') {
      const cart = this.cartOf(h, b);
      if (cart.n >= CART_MAX) { w.emit('nope', { why: 'build', text: 'Your cart is full', hero: h }); return; }
      u.spot.stock--;
      cart.items[u.spot.good] = (cart.items[u.spot.good] || 0) + 1;
      cart.n++;
      w.emit('grab', { hero: h, good: u.spot.good, b });
    } else if (u.act === 'pay') {
      const cart = this.cartOf(h, b), cost = this.cost(cart);
      if (w.gold < cost) { w.emit('nope', { why: 'build', text: `Not enough gold: you need ${cost} 🪙`, hero: h }); return; }
      w.gold -= cost;
      for (const [k, n] of Object.entries(cart.items)) w.ranch.bag[k] = (w.ranch.bag[k] || 0) + n;
      w.emit('paid', { hero: h, cost, n: cart.n, b });
      h.cart = null;
      b.mood.sus = 0;
    } else if (u.act === 'bag') {
      h.loot = h.loot || { bank: b.id, bags: [] };
      if (h.loot.bags.length >= BAGS_MAX) { w.emit('nope', { why: 'build', text: 'Too heavy! Take these ones home first', hero: h }); return; }
      u.bag.taken = true;
      h.loot.bags.push(u.bag);
      this.version++;
      if (!b.alarm.on && b.alarm.t <= 0) b.alarm.t = ALARM_DELAY;   // the silent alarm
      w.emit('bagGrab', { hero: h, value: u.bag.value, total: h.loot.bags.reduce((a, g) => a + g.value, 0), alarmIn: b.alarm.on ? 0 : Math.ceil(b.alarm.t) });
    }
  }

  cartOf(h, b) {
    if (!h.cart || h.cart.store !== b.id) h.cart = { store: b.id, items: {}, n: 0 };
    return h.cart;
  }
  cost(cart) { return Object.entries(cart.items).reduce((a, [k, n]) => a + GOODS[k].price * n, 0); }

  talk(n) {
    const w = this.w, b = this.all.find((x) => x.id === n.heist);
    const lines = n.role === 'clerk' ? (b.mood.wary > 0 ? ['I\'ve got my eye on you...', 'Don\'t try anything funny.'] : ['Welcome! Grab a cart. Everything\'s fresh today.', 'Pay at the counter, please!', 'The cheese is very good this week.'])
      : n.role === 'teller' ? ['Welcome to ' + b.name + '! Your money is safe with us. Our vault is solid steel, all the way round.', 'Nobody has ever broken into our vault. Nobody!', 'Steel walls, steel door... and the floor? Well, who\'d dig a tunnel?']
        : n.role === 'cop' ? ['Stay out of trouble, now.', 'Shoplifting is a crime! We lock thieves up overnight.', 'Our jail cell is very comfy. You don\'t want to find out, though.', 'If you hear an alarm, that\'s us coming.']
          : ['Move along, citizen.', 'Nothing to see here.', 'I\'m watching this bank. All day, every day.'];
    w.emit('talk', { name: n.name, text: lines[Math.floor(Math.random() * lines.length)] });
  }

  // ---------------------------------------------------------------- every frame
  update(dt) {
    const w = this.w;
    for (const s of this.stores) this.updateStore(s, dt);
    for (const b of this.banks) this.updateBank(b, dt);
    for (const p of this.stations) this.updatePolice(p, dt);
    this.updateJail(dt);
    // Speed: sneaking (LT / Shift) and heavy money bags
    for (const h of w.heroes) {
      // Knocked out: whatever you were carrying goes back
      if (!h.alive && (h.loot || h.cart)) {
        if (h.loot) { for (const g of h.loot.bags) g.taken = false; h.loot = null; this.version++; }
        h.cart = null;
      }
      const s = w.controls(h) || {};
      h.sneak = !!s.block && !h.inJet && !h.under && !!this.buildingAt(h.x, h.z, -3);
      h.slowMul = (h.sneak ? 0.55 : 1) * (h.loot ? 1 - 0.08 * h.loot.bags.length : 1);
      // A cart you walked out of the store with: yours now
      if (h.cart && h.cart.n) {
        const s2 = this.stores.find((x) => x.id === h.cart.store);
        if (s2 && !s2.inside(h.x, h.z, -0.4)) this.walkOut(h, s2);
      }
      // Money bags: home free once you're down your tunnel (or well away)
      if (h.loot && h.loot.bags.length) {
        const b = this.banks.find((x) => x.id === h.loot.bank);
        const away = !h.under && !h.inJet && Math.hypot(h.x - b.x, h.z - b.z) > 45;
        if (h.under || away || h.inJet) this.escape(h, b);
      }
    }
  }

  // Can the shopkeeper see hero h? (in their view, not hidden behind a shelf)
  sees(s, n, h) {
    if (hasPower(h, 'invisible') || n.frozenT > 0) return false;   // power orbs (game/orbs.js)
    const dx = h.x - n.x, dz = h.z - n.z, d = Math.hypot(dx, dz);
    const range = (h.sneak ? SEE.sneak : SEE.range) * (s.mood.wary > 0 ? 1.4 : 1);
    if (d > range) return false;
    if (d > 1.5 && Math.abs(wrap(Math.atan2(dz, dx) - n.face)) > SEE.half) return false;
    // Shelves and the counter hide you if you're sneaking (crouched down)
    if (h.sneak) for (const o of s.solids) if (o.tag === 'shelf' && segBox(n.x, n.z, h.x, h.z, o)) return false;
    return true;
  }

  updateStore(s, dt) {
    const w = this.w, n = s.clerk, m = s.mood;
    m.wary = Math.max(0, m.wary - dt);
    for (const sp of s.spots) if (sp.stock < sp.max) { sp.t += dt; if (sp.t > RESTOCK) { sp.t = 0; sp.stock++; } }
    if (m.chase) { this.chase(s, n, dt); return; }
    // Back at the counter: watch the store, look away now and then
    walkTo(w, n, n.post.x, n.post.z, 2.5, dt, s);
    m.t -= dt;
    if (m.t <= 0) {
      const next = m.mode === 'watch' ? (Math.random() < 0.5 ? 'paper' : 'phone') : 'watch';
      m.mode = next;
      m.t = next === 'watch' ? rand(5, 9) * (m.wary > 0 ? 1.6 : 1) : rand(3, 6) * (m.wary > 0 ? 0.5 : 1);
      w.emit('clerkMode', { b: s, mode: next });
    }
    m.sweep += dt;
    const base = s.dirW(0);
    n.face = m.mode === 'watch' ? base + Math.sin(m.sweep * 0.7) * 0.55 : m.mode === 'paper' ? s.dirW(Math.PI) : s.dirW(Math.PI / 2);
    // Anyone with unpaid food in their cart, where the shopkeeper can see them
    let seen = null;
    for (const h of w.heroes) if (h.alive && h.cart && h.cart.store === s.id && h.cart.n && s.inside(h.x, h.z) && m.mode === 'watch' && this.sees(s, n, h)) seen = h;
    if (seen) {
      const d = Math.hypot(seen.x - n.x, seen.z - n.z);
      m.sus = Math.min(1, m.sus + dt * (d < 4 ? 1.2 : 0.55) * (m.wary > 0 ? 2 : 1));
      if (m.sus >= 1) this.startChase(s, seen, 'HEY! PAY FOR THAT!');
    } else m.sus = Math.max(0, m.sus - dt * 0.25);
    n.mark = m.sus > 0.08 ? '?' : null;
  }

  // Out the door with a full cart
  walkOut(h, s) {
    const w = this.w, cart = h.cart, m = s.mood;
    h.cart = null;
    for (const [k, c] of Object.entries(cart.items)) w.ranch.bag[k] = (w.ranch.bag[k] || 0) + c;
    h.stolen = { store: s.id, items: cart.items, n: cart.n };
    // Seen leaving? (or already being chased)
    if (m.chase || (m.mode === 'watch' && this.sees(s, s.clerk, h)) || m.sus > 0.5) { this.startChase(s, h, 'THIEF! STOP RIGHT THERE!'); return; }
    w.emit('shoplift', { hero: h, n: cart.n, items: cart.items, clean: true });
    h.stolen = null;
    m.sus = 0;
  }

  startChase(s, h, shout) {
    const m = s.mood;
    if (m.chase) return;
    m.chase = { h, t: 0 };
    m.sus = 1;
    s.clerk.mark = '!';
    this.w.emit('caught', { hero: h, b: s, shout, name: s.clerk.name });
  }

  chase(s, n, dt) {
    const w = this.w, m = s.mood, c = m.chase, h = c.h;
    c.t += dt;
    n.mark = '!';
    const d = Math.hypot(h.x - n.x, h.z - n.z);
    // Caught!
    if (d < CATCH && h.alive && !h.under && !h.inJet && !h.glide && !(n.frozenT > 0)) {
      const items = h.cart && h.cart.store === s.id ? h.cart.items : h.stolen && h.stolen.store === s.id ? h.stolen.items : {};
      if (h.stolen && h.stolen.store === s.id) for (const [k, q] of Object.entries(h.stolen.items)) w.ranch.bag[k] = Math.max(0, (w.ranch.bag[k] || 0) - q);
      for (const [k, q] of Object.entries(items)) { const sp = s.spots.find((x) => x.good === k && x.stock < x.max); if (sp) sp.stock = Math.min(sp.max, sp.stock + q); }
      const fine = Math.min(w.gold, FINE_STORE);
      w.gold -= fine;
      h.cart = null; h.stolen = null;
      this.endChase(s);
      m.wary = 120;
      w.emit('busted', { hero: h, fine, who: n.name, store: true, jail: true });
      this.jail(h, s.town);
      return;
    }
    // Lost you: you're too far, out of sight underground, or flew off
    const fromStore = Math.hypot(n.x - s.x, n.z - s.z);
    if (h.under || h.inJet || !h.alive || d > 24 || fromStore > 45 || c.t > 20) {
      const got = h.stolen && h.stolen.store === s.id;
      if (got) w.emit('shoplift', { hero: h, n: h.stolen.n, items: h.stolen.items, clean: false });
      h.stolen = null;
      this.endChase(s);
      m.wary = 120;
      return;
    }
    walkTo(w, n, h.x, h.z, CHASE_SPEED, dt, s);
  }
  endChase(s) {
    const n = s.clerk;
    s.mood.chase = null; s.mood.sus = 0; s.mood.mode = 'watch'; s.mood.t = rand(5, 8);
    n.mark = null;
    n.goHome = true;
  }

  updateBank(b, dt) {
    const w = this.w, A = b.alarm;
    if ((w.dayCount || 0) !== b.day && !A.on && b.bags.some((g) => g.taken)) this.refill(b);
    // The silent alarm counts down, then rings
    if (!A.on && A.t > 0) { A.t -= dt; if (A.t <= 0) this.ring(b); }
    b.doorOpen += ((A.on ? 1 : 0) - b.doorOpen) * Math.min(1, dt * 1.5);
    this.setSolid(b.door, b.doorOpen < 0.3);
    b.teller.face = b.dirW(A.on ? -Math.PI / 2 : Math.PI / 2);
    b.teller.mark = A.on ? '!' : null;
    if (!A.on) {
      for (const g of b.guards) if (g.role === 'guard') { walkTo(w, g, g.post.x, g.post.z, 2.5, dt, b); if (!g.moving) g.face = g.post.face; }
      return;
    }
    // Guards go for whoever has the money
    const thief = w.heroes.find((h) => h.loot && h.loot.bank === b.id && h.loot.bags.length && h.alive && !h.under && !h.inJet);
    if (thief) {
      A.calm = 0;
      for (const g of b.guards) {
        g.mark = '!';
        walkTo(w, g, thief.x, thief.z, GUARD_SPEED, dt, b);
        if (Math.hypot(g.x - thief.x, g.z - thief.z) < CATCH && !(g.frozenT > 0)) { this.bust(thief, b, g); break; }
      }
    } else {
      A.calm += dt;
      for (const g of b.guards) { g.mark = null; walkTo(w, g, g.post.x, g.post.z, 3, dt, b); }
      if (A.calm > CALM_AFTER) this.calm(b);
    }
  }
  ring(b) {
    const w = this.w, A = b.alarm;
    A.on = true; A.calm = 0;
    // Two more guards come running in the front door
    for (let k = 0; k < 2; k++) {
      const g = this.staff(b, 'Guard', -1 + k * 2, b.D / 2 + 3, -Math.PI / 2, 60 + k, { shirt: 0x1a2a5a, pants: 0x1a1a2a });
      g.role = 'guard'; g.extra = true;
      b.guards.push(g);
    }
    w.emit('alarm', { b, at: { x: b.x, z: b.z } });
  }
  calm(b) {
    const w = this.w, A = b.alarm;
    A.on = false; A.t = 0; A.calm = 0;
    // The extra guards go home; the bank patches the hole in its vault floor
    const extra = new Set(b.guards.filter((g) => g.extra));
    w.npcs = w.npcs.filter((n) => !extra.has(n));
    b.guards = b.guards.filter((g) => !g.extra);
    const T = w.tunnels;
    if (T) {
      let n = 0;
      for (const c of T.cells.values()) if (c.hole && this.inVault(b, (c.i + 0.5) * 3.5, (c.j + 0.5) * 3.5)) { c.hole = false; n++; }
      if (n) T.version++;
    }
    w.emit('alarmOff', { b });
  }
  bust(h, b, g) {
    const w = this.w;
    for (const bag of h.loot.bags) bag.taken = false;   // back in the vault
    h.loot = null;
    const fine = Math.min(w.gold, FINE_BANK);
    w.gold -= fine;
    this.version++;
    w.emit('busted', { hero: h, fine, who: g.name, bank: true, jail: true });
    this.jail(h, b.town);
  }
  escape(h, b) {
    const w = this.w, total = h.loot.bags.reduce((a, g) => a + g.value, 0);
    w.gold += total;
    w.emit('heistDone', { hero: h, gold: total, bags: h.loot.bags.length, bank: b.name });
    h.loot = null;
  }

  // ---------------------------------------------------------------- the police
  // Who the police in this town are after: a shoplifter being chased, or
  // whoever has the bank's money once the alarm rings
  wanted(town) {
    const s = this.stores.find((x) => x.town === town && x.mood.chase);
    if (s && s.mood.chase.h.alive && !s.mood.chase.h.jail) return { h: s.mood.chase.h, store: s };
    const b = this.banks.find((x) => x.town === town && x.alarm.on);
    const h = b && this.w.heroes.find((x) => x.loot && x.loot.bank === b.id && x.loot.bags.length && x.alive && !x.under && !x.inJet);
    return h ? { h, bank: b } : null;
  }
  updatePolice(p, dt) {
    const w = this.w, want = this.wanted(p.town);
    for (const c of p.cops) {
      if (want) {
        const h = want.h, bld = this.buildingAt(c.x, c.z, 0.2) || this.buildingAt(h.x, h.z, 0.2) || p;
        c.mark = '!';
        walkTo(w, c, h.x, h.z, COP_SPEED, dt, bld);
        if (Math.hypot(c.x - h.x, c.z - h.z) < CATCH && !h.under && !h.inJet && !h.glide && !(c.frozenT > 0)) { this.copCatch(h, want, c); break; }
      } else {
        c.mark = null;
        walkTo(w, c, c.post.x, c.post.z, 3, dt, this.buildingAt(c.x, c.z, 0.2) || p);
        if (!c.moving) c.face = c.post.face;
      }
    }
  }
  copCatch(h, want, c) {
    if (want.store) {   // the shopkeeper gets it all back
      const s = want.store, items = h.cart && h.cart.store === s.id ? h.cart.items : h.stolen && h.stolen.store === s.id ? h.stolen.items : {};
      if (h.stolen && h.stolen.store === s.id) for (const [k, q] of Object.entries(h.stolen.items)) this.w.ranch.bag[k] = Math.max(0, (this.w.ranch.bag[k] || 0) - q);
      for (const [k, q] of Object.entries(items)) { const sp = s.spots.find((x) => x.good === k && x.stock < x.max); if (sp) sp.stock = Math.min(sp.max, sp.stock + q); }
      h.cart = null; h.stolen = null;
      this.endChase(s);
      s.mood.wary = 120;
      const fine = Math.min(this.w.gold, FINE_STORE);
      this.w.gold -= fine;
      this.w.emit('busted', { hero: h, fine, who: c.name, store: true, jail: true });
      this.jail(h, s.town);
    } else this.bust(h, want.bank, c);
  }

  // Locked in the cell overnight: the night goes by fast, and in the morning
  // the door opens. (Or dig your way out, if you've got a shovel...)
  jail(h, town) {
    const w = this.w, p = this.stations.find((x) => x.town === town) || this.stations[0];
    if (!p) return;
    for (const s of this.stores) if (s.mood.chase && s.mood.chase.h === h) this.endChase(s);
    const at = p.toW(p.cell.lx, p.cell.lz);
    Object.assign(h, { x: at.x, z: at.z, cart: null, loot: null, stolen: null, jail: p.id, safeT: 3, rollT: 0, moving: false });
    h.face = p.dirW(Math.PI / 2);
    p.locked = true;
    this.setSolid(p.door, true);
    if (this.jailT <= 0) {
      const WAKE = 0.27, d = ((WAKE - w.clock) % 1 + 1) % 1;
      this.jailD = d < 0.15 ? d + 1 : d;   // always a whole night
      this.jailT = JAIL_T;
    }
    w.emit('jailed', { hero: h, station: p.name });
  }
  updateJail(dt) {
    const w = this.w, inmates = w.heroes.filter((h) => h.jail);
    for (const p of this.stations) if (!inmates.some((h) => h.jail === p.id) && p.locked) { p.locked = false; this.setSolid(p.door, false); }
    if (!inmates.length) { this.jailT = 0; return; }
    // Out through a tunnel: a jailbreak!
    for (const h of inmates) if (h.under || h.inJet || !h.alive) { h.jail = null; if (h.under) w.emit('jailbreak', { hero: h }); }
    if (!w.heroes.some((h) => h.jail)) { this.jailT = 0; return; }
    const step = Math.min(dt, this.jailT);
    w.clock += this.jailD * step / JAIL_T;   // (world.js updateDayNight starts a new day past midnight)
    this.jailT -= step;
    for (const h of w.heroes) if (h.jail) h.safeT = Math.max(h.safeT, 0.5);
    if (this.jailT <= 0) {
      for (const h of w.heroes.filter((x) => x.jail)) {
        h.jail = null;
        h.hp = h.maxHp;
        if (!w.noHunger) h.hunger = Math.max(5, (h.hunger ?? 100) - SLEEP_COST);
        w.emit('released', { hero: h });
      }
    }
  }

  // HUD hint for hero h (worldui.js), or ''
  hint(h) {
    if (h.jail) return `🔒 <b>In jail overnight...</b> out at sunrise (${Math.ceil(this.jailT)}s)${this.w.tunnels && (this.w.tunnels.hasShovel || this.w.tunnels.hasJack) ? ' · or dig your way out 🪏' : ''}`;
    if (h.under) return this.underHint(h);
    if (h.loot && h.loot.bags.length) {
      const b = this.banks.find((x) => x.id === h.loot.bank), total = h.loot.bags.reduce((a, g) => a + g.value, 0);
      const A = b.alarm;
      return `💰 ${h.loot.bags.length} bag${h.loot.bags.length > 1 ? 's' : ''} (${total} 🪙) · ${A.on ? '🚨 <b>ALARM! Get back down your tunnel!</b>' : `⏰ alarm in ${Math.ceil(A.t)}s · Y another bag · back down your hole to escape`}`;
    }
    const s = this.stores.find((x) => x.mood.chase && x.mood.chase.h === h);
    if (s) return '🏃 <b>RUN! The shopkeeper is after you!</b> (lose them, or hide down a tunnel)';
    const cop = this.stations.find((p) => p.cops.some((c) => c.mark === '!' && this.wanted(p.town) && this.wanted(p.town).h === h));
    if (cop && !this.buildingAt(h.x, h.z)) return '🚓 <b>THE POLICE ARE AFTER YOU!</b> Get away, or hide down a tunnel';
    const b = this.buildingAt(h.x, h.z);
    if (!b) return '';
    if (b.kind === 'police') return `🚓 ${esc2(b.name)} · get caught stealing and you'll spend the night in that cell`;
    if (b.kind === 'store') {
      const cart = h.cart && h.cart.store === b.id && h.cart.n ? h.cart : null;
      const m = b.mood, eye = m.mode === 'watch' ? (m.sus > 0.08 ? '👀 <b>They\'re getting suspicious...</b>' : '👀 watching') : m.mode === 'phone' ? '📞 on the phone' : '📄 busy with paperwork';
      return `🛒 ${esc2(b.name)} · ${esc2(b.clerk.name)}: ${eye}${cart ? ` · Cart: ${Object.entries(cart.items).map(([k, n]) => `${GOODS[k].icon}${n}`).join(' ')} (${this.cost(cart)} 🪙 unpaid)` : ''}${h.sneak ? ' · 🤫 sneaking' : ' · hold LT / Shift to sneak'}`;
    }
    if (this.inVault(b, h.x, h.z)) return `🏦 <b>Inside the vault!</b> ${b.bags.filter((g) => !g.taken).length} money bags left · Y grabs one`;
    return `🏦 ${esc2(b.name)} · the vault is sealed tight... from the front, anyway`;
  }

  // Underground: how to break into a bank's vault from below
  underHint(h) {
    const T = this.w.tunnels, b = this.banks.find((x) => x.inside(h.x, h.z, -14));
    if (!T || !b) return '';
    const c = T.cellAt(h.x, h.z);
    if (c && !c.hole && this.vaultCell(b, c.i, c.j) && T.canOpenUp(c.i, c.j)) return `🏦 <b>You're right under the vault of ${esc2(b.name)}!</b> Y: dig up into it`;
    // Which way to the middle of the vault?
    const v = b.toW((b.vault.x0 + b.vault.x1) / 2, (b.vault.z0 + b.vault.z1) / 2), dx = v.x - h.x, dz = v.z - h.z;
    const dir = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 'east ➡️' : 'west ⬅️') : (dz > 0 ? 'south ⬇️' : 'north ⬆️');
    return `🏦 Under ${esc2(b.name)} · the vault is ${Math.round(Math.hypot(dx, dz))} m ${dir} · dig under it, then Y to dig up`;
  }
  // Is tunnel block (i, j) one you can dig up into the vault from? (its middle is in the vault)
  vaultCell(b, i, j) { const C = 3.5; return this.inVault(b, (i + 0.5) * C, (j + 0.5) * C); }
  vaultAt(x, z) { return this.banks.some((b) => this.inVault(b, x, z)); }

  save() { return { banks: this.banks.map((b) => [b.id, b.day, b.bags.map((g) => (g.taken ? 0 : g.value))]) }; }
  load(d) {
    for (const [id, day, vals] of (d && d.banks) || []) {
      const b = this.banks.find((x) => x.id === id);
      if (!b || !Array.isArray(vals)) continue;
      b.day = day | 0;
      vals.forEach((v, i) => { if (b.bags[i]) { b.bags[i].taken = !v; if (v) b.bags[i].value = v | 0; } });
    }
    this.version++;
  }
}

const w_gold = (w) => w.gold;
const esc2 = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

// Does the line (x1, z1)-(x2, z2) pass through box o?
function segBox(x1, z1, x2, z2, o) {
  const minX = o.x - o.w / 2, maxX = o.x + o.w / 2, minZ = o.z - o.d / 2, maxZ = o.z + o.d / 2;
  let t0 = 0, t1 = 1;
  const dx = x2 - x1, dz = z2 - z1;
  for (const [p, q] of [[-dx, x1 - minX], [dx, maxX - x1], [-dz, z1 - minZ], [dz, maxZ - z1]]) {
    if (p === 0) { if (q < 0) return false; continue; }
    const r = q / p;
    if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
  }
  return t0 <= t1;
}

// Walk a staff member toward a spot: out through the front door first if the
// spot is outside the building (and back in the same way)
function walkTo(w, n, tx, tz, speed, dt, b) {
  if (n.frozenT > 0) { n.moving = false; return; }   // Freeze Blast (game/orbs.js)
  const inN = b.inside(n.x, n.z, 0.2), inT = b.inside(tx, tz, 0.2);
  if (inN !== inT) {
    const doorIn = b.toW(0, b.D / 2 - 1), doorOut = b.toW(0, b.D / 2 + 1.2), p = b.toL(n.x, n.z);
    const lined = Math.abs(p.x) < 0.9;
    ({ x: tx, z: tz } = inN ? (lined ? doorOut : doorIn) : (lined ? doorIn : doorOut));
  }
  if (!inN && w.heist) {
    // Outside: walk round any of these buildings in the way (to its corner)
    const wp = around(w.heist.all, n.x, n.z, tx, tz);
    if (wp) ({ x: tx, z: tz } = wp);
  }
  if (inN) {
    // Find the way round counters and shelves (and stay out of a shut vault)
    n.pathT = (n.pathT || 0) - dt;
    if (n.pathT <= 0 || !n.path || n.pathB !== b || Math.hypot(n.pathTo.x - tx, n.pathTo.z - tz) > 0.6) { n.path = findPath(w, b, n.x, n.z, tx, tz); n.pathTo = { x: tx, z: tz }; n.pathB = b; n.pathT = 0.3; }
    const P = n.path;
    while (P && P.length > 1 && Math.hypot(P[0].x - n.x, P[0].z - n.z) < 0.35) P.shift();
    if (P && P.length > 1) ({ x: tx, z: tz } = P[0]);
  }
  const dx = tx - n.x, dz = tz - n.z, d = Math.hypot(dx, dz);
  const ox = n.x, oz = n.z;
  if (d > 0.15) {
    const step = Math.min(d, speed * dt);
    w.walkTo(n, n.x + dx / d * step, n.z + dz / d * step);
    n.face = Math.atan2(dz, dx);
  }
  n.moving = Math.hypot(n.x - ox, n.z - oz) > 0.002;
  n.walk += Math.hypot(n.x - ox, n.z - oz) * 2.2;
  if (n.goHome && Math.hypot(n.x - n.post.x, n.z - n.post.z) < 0.3) n.goHome = false;
}

// A path across the inside of building b on a half-meter grid, avoiding its
// counters, shelves and walls (breadth-first: the buildings are small)
const GRID = 0.5;
function findPath(w, b, x0, z0, x1, z1) {
  const nx = Math.ceil(b.W / GRID), nz = Math.ceil(b.D / GRID);
  const at = (lx, lz) => [Math.max(0, Math.min(nx - 1, Math.floor((lx + b.W / 2) / GRID))), Math.max(0, Math.min(nz - 1, Math.floor((lz + b.D / 2) / GRID)))];
  const mid = (i, j) => ({ x: -b.W / 2 + (i + 0.5) * GRID, z: -b.D / 2 + (j + 0.5) * GRID });
  const R = 0.42, live = b.solids.filter((o) => (o.tag !== 'vaultdoor' && o.tag !== 'celldoor') || w.solids.includes(o));
  const free = new Uint8Array(nx * nz);
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const m = mid(i, j);
    free[i + j * nx] = live.some((o) => Math.abs(m.x - o.lx) < o.lw / 2 + R && Math.abs(m.z - o.lz) < o.ld / 2 + R) ? 0 : 1;
  }
  const a = b.toL(x0, z0), t = b.toL(x1, z1), [ai, aj] = at(a.x, a.z), [ti, tj] = at(t.x, t.z);
  const goal = ti + tj * nx, start = ai + aj * nx;
  free[goal] = 1; free[start] = 1;
  const from = new Int32Array(nx * nz).fill(-1);
  from[start] = start;
  const q = [start];
  for (let k = 0; k < q.length && from[goal] < 0; k++) {
    const c = q[k], ci = c % nx, cj = (c - ci) / nx;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const i = ci + di, j = cj + dj, n = i + j * nx;
      if (i < 0 || j < 0 || i >= nx || j >= nz || from[n] >= 0 || !free[n]) continue;
      if (di && dj && (!free[ci + di + cj * nx] || !free[ci + (cj + dj) * nx])) continue;   // no cutting corners
      from[n] = c;
      q.push(n);
    }
  }
  if (from[goal] < 0) return null;
  const out = [];
  for (let c = goal; c !== start; c = from[c]) { const m = mid(c % nx, Math.floor(c / nx)); out.push(b.toW(m.x, m.z)); }
  out.reverse();
  out.push({ x: x1, z: z1 });
  return out;
}

// The corner to head for to get round whichever building is in the way of a
// walk from (x, z) to (tx, tz) outside, or null if nothing's in the way: the
// shortest way round its four corners
function around(list, x, z, tx, tz) {
  let b = null, bd = Infinity;
  for (const o of list) {
    const d = Math.hypot(o.x - x, o.z - z);
    if (d < bd && segBox(x, z, tx, tz, foot(o, 0.3))) { bd = d; b = o; }
  }
  if (!b) return null;
  const F = foot(b, 0.3), hw = F.w / 2 + 1, hd = F.d / 2 + 1;
  const nodes = [{ x, z }, ...[[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([sx, sz]) => ({ x: b.x + sx * hw, z: b.z + sz * hd })), { x: tx, z: tz }];
  const clear = (a, c) => !segBox(a.x, a.z, c.x, c.z, F);
  const dist = nodes.map(() => Infinity), prev = nodes.map(() => -1), done = nodes.map(() => false);
  dist[0] = 0;
  for (;;) {
    let u = -1;
    for (let k = 0; k < nodes.length; k++) if (!done[k] && dist[k] < Infinity && (u < 0 || dist[k] < dist[u])) u = k;
    if (u < 0 || u === nodes.length - 1) break;
    done[u] = true;
    for (let k = 0; k < nodes.length; k++) {
      if (done[k] || !clear(nodes[u], nodes[k])) continue;
      const d = dist[u] + Math.hypot(nodes[k].x - nodes[u].x, nodes[k].z - nodes[u].z);
      if (d < dist[k]) { dist[k] = d; prev[k] = u; }
    }
  }
  let k = nodes.length - 1;
  if (prev[k] < 0) return null;
  while (prev[k] !== 0) k = prev[k];
  return k === nodes.length - 1 ? null : nodes[k];
}
const foot = (b, pad) => ({ x: b.x, z: b.z, w: (b.rot % 2 ? b.D : b.W) + pad * 2, d: (b.rot % 2 ? b.W : b.D) + pad * 2 });
