// Work Robots and the cities they build, for your land in Mega Mix
// (game/ranch.js). A Work Robot flies about doing whatever needs doing most:
//
//   1. FIX worn-out machines (machines wear out as they work; worn out, they
//      run at half speed. You can fix one yourself by walking up to it.)
//   2. BUILD your city: on a plot you bought, robots put up the buildings one
//      by one (each is paid for as it's started). Finished buildings pay rent.
//   3. SELL: when your bag has plenty to spare, one robot flies it all off to
//      the nearest town and sells it to the traders there (they pay more for
//      what they like), then flies home with the gold.
//   4. COLLECT from anything that's made something, on your land, at your
//      mine, anywhere (not down in your tunnels).
//
// Pure game logic: render/ranch.js draws the robots and cities.
import { BUILDS, GOODS, kindOf } from './ranch.js';
import { ISLANDS, HOME, groundAt } from './world.js';

export const WEAR = 600;            // a machine wears right out after this long working (s)
export const FIX_AT = 0.6;          // robots fix machines worn below this
const WORKER_SPEED = 5, TRIP_SPEED = 16;
const TRIP_MIN = 12, TRIP_MAX = 40; // a sales trip: goes once there's this much to spare; carries this much at most
export const CITY_BOTS = 1, CITY_PRICE = 250;   // to found a city: this many Work Robots, and this much gold (roads and plans)
const PLOT_R_ = 16;   // (game/ranch.js PLOT_R)
const RENT_EVERY = 60;
const CITY_NAMES = ['Robo City', 'New Haven', 'Sunrise City', 'Gearton', 'Brightwater', 'Maple Heights', 'Starport', 'Ironbridge'];

// ---------------------------------------------------------------- machines wearing out
export const wears = (def) => !!def.makes && !def.crop && !def.animal;
export const speedOf = (t) => ((t.cond ?? 1) <= 0 ? 0.5 : 1);

// ---------------------------------------------------------------- cities
// The plan for a city on a plot L: avenues across the middle (4 m wide) and
// buildings in the blocks between: a tall tower in each corner block and
// little shops along the avenues. Spots blocked by trees or what you built
// are left out.
export function cityPlan(r, L) {
  let seed = (Math.round(L.x * 7 + L.z * 13) >>> 0) | 1;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const spots = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    spots.push({ kind: 'tower', x: sx * 6.5, z: sz * 6.5, w: 7, d: 7, h: 14 + Math.round(rnd() * 16) });
    spots.push({ kind: 'shop', x: sx * 12, z: sz * 4.2, w: 4, d: 4, h: 4.5 + Math.round(rnd() * 3) });
    spots.push({ kind: 'shop', x: sx * 4.2, z: sz * 12, w: 4, d: 4, h: 4.5 + Math.round(rnd() * 3) });
  }
  const colors = [0xb8bcc4, 0xd8d0c0, 0x8a9aa8, 0xc8b8a0, 0x9aa0a8, 0xe0d8d0, 0x6a7a8a, 0xd8b8a0];
  const out = [];
  for (const s of spots) {
    const x = L.x + s.x, z = L.z + s.z;
    const hit = (o) => (o.box ? Math.abs(x - o.x) < (o.w + s.w) / 2 && Math.abs(z - o.z) < (o.d + s.d) / 2 : Math.hypot(o.x - x, o.z - z) < o.r + s.w / 2);
    if (r.w.solids.some((o) => !o.ranch && hit(o))) continue;
    if (r.things.some((t) => !t.under && Math.abs(x - t.x) < (t.w + s.w) / 2 && Math.abs(z - t.z) < (t.d + s.d) / 2)) continue;
    if ([[-1, -1], [1, -1], [-1, 1], [1, 1]].some(([a, b]) => groundAt(x + a * s.w / 2, z + b * s.d / 2).kind === 'sea')) continue;
    const tower = s.kind === 'tower';
    out.push({ ...s, x, z, color: colors[Math.floor(rnd() * colors.length)], price: tower ? 180 : 70, time: tower ? 60 : 24, rent: tower ? 18 : 6, prog: 0, paid: false });
  }
  return out;
}

// Where a city would go from where you're standing, what it costs, and
// everything that's stopping you (all of it, so you know what to get):
// on a plot you bought, right there; anywhere else on your land, on a new
// plot next door (bought for you, the one with the most room).
export function cityPlanFrom(r, x, z) {
  const here = r.landAt(x, z, -6);
  if (!here) return { why: 'Stand on your land' };
  let L = r.plots.includes(here) && !here.city ? here : null, buy = false;
  if (!L) {
    let best = 0;
    for (let dir = 0; dir < 4; dir++) {
      const p = r.plotSpot(x, z, dir);
      if (r.plotWhy(p.x, p.z, true)) continue;
      const n = cityPlan(r, { x: p.x, z: p.z, r: PLOT_R_ }).length;
      if (n > best) { best = n; L = { x: p.x, z: p.z, r: PLOT_R_ }; buy = true; }
    }
    if (!L) return { why: 'No free land next to here for a city: try from another plot' };
  }
  const cost = CITY_PRICE + (buy ? r.plotPriceNow() : 0);
  const bots = r.animals.filter((a) => BUILDS[a.type].worker).length, miss = [];
  if (bots < CITY_BOTS) miss.push(`a 🦾 Work Robot (build one first)`);
  if (r.w.gold < cost) miss.push(`${cost} 🪙 for the city (you have ${r.w.gold})`);
  if (!buy && !cityPlan(r, L).length) miss.push('room: clear this plot first');
  return { L, buy, cost, why: miss.length ? 'You need ' + miss.join(' and ') : '' };
}
export const cityWhy = (r, x, z) => cityPlanFrom(r, x, z).why;
export function foundCity(r, x, z) {
  const c = cityPlanFrom(r, x, z);
  if (c.why) return false;
  let L = c.L;
  if (c.buy) { if (!r.buyPlot(L.x, L.z)) return false; L = r.plots[r.plots.length - 1]; }
  r.w.gold -= CITY_PRICE;
  L.city = { name: CITY_NAMES[r.plots.filter((p) => p.city).length % CITY_NAMES.length], bldgs: cityPlan(r, L) };
  r.w.emit('cityFounded', { name: L.city.name, n: L.city.bldgs.length });
  return true;
}
// A building that's started is solid (you and your animals walk round it)
function makeSolid(r, b) {
  if (b.solid) return;
  b.solid = { x: b.x, z: b.z, w: b.w, d: b.d, box: true, r: Math.hypot(b.w, b.d) / 2, city: true };
  r.w.solids.push(b.solid);
}
export const cities = (r) => r.plots.filter((L) => L.city).map((L) => L.city);
export const cityDone = (c) => c.bldgs.filter((b) => b.prog >= 1).length;
export const rentOf = (r) => cities(r).reduce((a, c) => a + c.bldgs.reduce((s, b) => s + (b.prog >= 1 ? b.rent : 0), 0), 0);

// Rent comes in every minute; people move in as buildings go up
export function updateCities(r, dt) {
  const list = r.plots.filter((L) => L.city);
  if (!list.length) return;
  if ((r.rentT = (r.rentT ?? RENT_EVERY) - dt) <= 0) {
    r.rentT = RENT_EVERY;
    const rent = rentOf(r);
    if (rent) { r.w.gold += rent; r.sales = (r.sales || 0) + rent; r.w.emit('rent', { gold: rent }); }
  }
  for (const L of list) peopleFor(r, L);
}
const NAMES = ['Ada', 'Bo', 'Cy', 'Dee', 'Eve', 'Finn', 'Gil', 'Hal', 'Isa', 'Jay', 'Kit', 'Lu', 'Max', 'Nia', 'Oz', 'Pia'];
function peopleFor(r, L) {
  const c = L.city, w = r.w, want = Math.min(10, Math.floor(cityDone(c) * 0.8));
  c.people = (c.people || []).filter((n) => w.npcs.includes(n));
  while (c.people.length < want && w.newNpc) {
    const k = c.people.length, a = k * 1.7, x = L.x + Math.cos(a) * (2 + (k % 3) * 4), z = L.z + Math.sin(a) * (2 + (k % 3) * 4);
    const n = w.newNpc(x, z, 'home', NAMES[(k + Math.round(L.x)) & 15], false, k + 7);
    n.home = { x: L.x, z: L.z };
    n.cityOf = c.name;
    w.npcs.push(n);
    c.people.push(n);
  }
}

// ---------------------------------------------------------------- the robots
// Where a robot can sell: the nearest town (by your house), and the trader there
function market(r) {
  let best = null, bd = Infinity;
  for (const is of ISLANDS) {
    if (!is.town) continue;
    const d = Math.hypot(is.x - HOME.x, is.z - HOME.z);
    if (d < bd) { bd = d; best = is; }
  }
  if (!best) return null;
  const traders = r.w.npcs.filter((n) => n.trade && n.town === best.id);
  const at = traders[0] || best;
  return { town: best, x: at.x, z: at.z, kinds: new Set(traders.map((n) => n.trade.kind)) };
}
// What the town's traders pay for a good: 1.4x if one of them loves it
function townPrice(m, k) {
  const g = GOODS[k], K = m.kinds;
  const likes = (K.has('cook') && g.food) || (K.has('smith') && g.metal) || (K.has('fletcher') && (k === 'wool' || k === 'tools')) || (K.has('peddler') && (g.craft || k === 'wool'));
  return Math.round(g.price * (likes ? 1.4 : 1));
}

// Pick the next job for robot a
function nextJob(r, a) {
  const w = r.w, bots = r.animals.filter((o) => o !== a && BUILDS[o.type].worker);
  const taken = (ref) => bots.some((o) => o.job && o.job.ref === ref);
  const near = (list) => { let best = null, bd = Infinity; for (const t of list) { const d = Math.hypot(t.x - a.x, t.z - a.z); if (d < bd) { bd = d; best = t; } } return best; };
  // 1. Fix a worn machine
  const worn = near(r.things.filter((t) => !t.under && wears(BUILDS[t.type]) && (t.cond ?? 1) < FIX_AT && !taken(t)));
  if (worn) return { kind: 'fix', ref: worn, x: worn.x, z: worn.z, reach: Math.max(worn.w, worn.d) / 2 + 0.8 };
  // 2. Build: the city building that's going up (up to 3 robots on each), or start the next one
  for (const c of cities(r)) {
    let b = c.bldgs.find((q) => q.paid && q.prog < 1 && bots.filter((o) => o.job && o.job.ref === q).length < 3);
    if (!b) {
      b = c.bldgs.find((q) => !q.paid && !r.things.some((t) => !t.under && Math.abs(q.x - t.x) < (t.w + q.w) / 2 && Math.abs(q.z - t.z) < (t.d + q.d) / 2));   // (not where you've built since)
      if (b && w.gold >= b.price) { w.gold -= b.price; b.paid = true; makeSolid(r, b); w.emit('cityStart', { name: c.name, kind: b.kind, price: b.price }); } else b = null;
    }
    if (b) return { kind: 'build', ref: b, city: c, x: b.x, z: b.z, reach: Math.max(b.w, b.d) / 2 + 1.2 };
  }
  // 3. A sales trip to town (one robot at a time)
  if (!bots.some((o) => o.trip)) {
    const spare = r.spare(), n = Object.values(spare).reduce((s, c) => s + c, 0);
    if (n >= TRIP_MIN) {
      const m = market(r);
      if (m) return { kind: 'trip', market: m, x: a.x, z: a.z, reach: 99 };
    }
  }
  // 4. Collect from whatever has something ready (anywhere but your tunnels)
  const ready = near([...r.things, ...r.animals].filter((t) => t.stock && !t.under && t !== a && !BUILDS[t.type].worker && !taken(t)));
  if (ready) return { kind: 'collect', ref: ready, x: ready.x, z: ready.z, reach: ready.w ? Math.max(ready.w, ready.d) / 2 + 0.5 : 0.8 };
  return null;
}

export function updateWorker(r, a, dt) {
  const w = r.w;
  a.alt = a.alt ?? 0.3;
  if (a.carry) { a.carry.t -= dt; if (a.carry.t <= 0) a.carry = null; }
  if (a.trip) { flyTrip(r, a, dt); return; }
  a.lookT = (a.lookT || 0) - dt;
  if (a.lookT <= 0 || (a.job && a.job.done)) {
    a.lookT = 0.8;
    if (!a.job || a.job.done || a.job.kind === 'collect') a.job = nextJob(r, a);
  }
  const job = a.job;
  if (job && job.kind === 'trip') { startTrip(r, a, job.market); a.job = null; return; }
  let tx = a.home.x, tz = a.home.z;
  if (job) { tx = job.ref ? job.ref.x : job.x; tz = job.ref ? job.ref.z : job.z; }
  else if (Math.hypot(a.tx - a.x, a.tz - a.z) < 0.3 || a.tx == null) {
    const ang = Math.random() * Math.PI * 2, d = Math.random() * 3;
    a.tx = a.home.x + Math.cos(ang) * d; a.tz = a.home.z + Math.sin(ang) * d;
  }
  if (!job) { tx = a.tx; tz = a.tz; }
  const dx = tx - a.x, dz = tz - a.z, d = Math.hypot(dx, dz);
  const reach = job ? job.reach : 0.3;
  let alt = d > 6 ? 5 : 0.3;            // up over things on the way, down to work
  a.working = false;
  if (job && d < reach + 0.3) {
    a.working = true;
    a.face = Math.atan2(dz, dx);
    if (job.kind === 'fix') {
      a.workT = (a.workT || 0) + dt;
      if (a.workT > 2) { a.workT = 0; job.ref.cond = 1; job.done = true; w.emit('botFixed', { what: job.ref.type, def: BUILDS[job.ref.type], x: job.ref.x, z: job.ref.z }); }
    } else if (job.kind === 'build') {
      const b = job.ref;
      b.prog = Math.min(1, b.prog + dt / b.time);
      alt = Math.max(0.3, b.h * b.prog - 0.5);   // working up the side as it rises
      if (b.prog >= 1) {
        job.done = true;
        if (!b.said) { b.said = true; w.emit('cityBuilt', { name: job.city.name, kind: b.kind, done: cityDone(job.city), n: job.city.bldgs.length }); }
      }
    } else if (job.kind === 'collect') {
      const t = job.ref;
      if (t.stock) {
        const kind = kindOf(t), n = t.stock;
        r.bag[kind] = (r.bag[kind] || 0) + n;
        t.stock = 0;
        if (BUILDS[t.type].crop) t.t = 0;
        a.carry = { kind, n, t: 1.2 };
        w.emit('helped', { kind, n, good: GOODS[kind], x: a.x, z: a.z, worker: true });
      }
      job.done = true;
    }
  }
  a.alt += (alt - a.alt) * Math.min(1, dt * 2);
  a.moving = !a.working && d > (job ? reach : 0.3);
  if (a.moving) {
    a.face = Math.atan2(dz, dx);
    const step = Math.min(d, WORKER_SPEED * (job ? 1 : 0.4) * dt);
    a.x += (dx / d) * step; a.z += (dz / d) * step;
  }
  a.walk += dt * (a.working ? 6 : 2);
}

// Take what's spare (the most valuable first) and fly off to sell it
function startTrip(r, a, m) {
  const spare = r.spare(), cargo = {};
  let room = TRIP_MAX;
  for (const k of Object.keys(spare).sort((p, q) => GOODS[q].price - GOODS[p].price)) {
    const n = Math.min(room, spare[k]);
    if (n <= 0) break;
    cargo[k] = n; r.bag[k] -= n; room -= n;
  }
  a.trip = { out: true, cargo, to: { x: m.x, z: m.z }, town: m.town.name, gold: Object.entries(cargo).reduce((s, [k, n]) => s + townPrice(m, k) * n, 0) };
  r.w.emit('botTrip', { town: m.town.name, text: Object.entries(cargo).map(([k, n]) => `${GOODS[k].icon}${n}`).join(' ') });
}
function flyTrip(r, a, dt) {
  const tr = a.trip, to = tr.out ? tr.to : a.home;
  const dx = to.x - a.x, dz = to.z - a.z, d = Math.hypot(dx, dz);
  a.working = false;
  a.alt += ((d > 10 ? 14 : 1) - a.alt) * Math.min(1, dt * 1.5);
  a.moving = d > 0.5;
  if (a.moving) {
    a.face = Math.atan2(dz, dx);
    const step = Math.min(d, TRIP_SPEED * dt);
    a.x += (dx / d) * step; a.z += (dz / d) * step;
  } else if (tr.out) {
    tr.out = false;   // sold! now home with the gold
    r.w.gold += tr.gold;
    r.sales = (r.sales || 0) + tr.gold;
    r.w.emit('botSold', { gold: tr.gold, town: tr.town, text: Object.entries(tr.cargo).map(([k, n]) => `${GOODS[k].icon}${n}`).join(' ') });
    tr.cargo = {};
  } else a.trip = null;
  a.walk += dt * 2;
}
// What robots are carrying to town (so saving mid-trip doesn't lose it)
export function inTransit(r) {
  const out = {};
  for (const a of r.animals) if (a.trip && a.trip.out) for (const [k, n] of Object.entries(a.trip.cargo)) out[k] = (out[k] || 0) + n;
  return out;
}
// After loading: the city buildings that were started are solid again
export function restoreCities(r) {
  for (const c of cities(r)) for (const b of c.bldgs) if (b.paid) { b.solid = null; makeSolid(r, b); }
}
