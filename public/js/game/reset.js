// /reset (worldcmd.js): put everything inside a sphere back the way the
// world began. The sphere is centered on you (underground too: tunnels count
// by how deep they are). Inside it:
//   - dug tunnels and rooms are filled in, open pits and craters too; a
//     ladder shaft from the ground down to your tunnels is filled in if the
//     sphere touches any of it (the tunnel below stays unless it's inside)
//   - everything you built, your animals and robots, are gone (no refund)
//   - plots you bought are given back (cities and all); your home land
//     shrinks back to where it started if your house is inside
//   - chests close up again with their treasure back inside, mine rocks grow back
//   - monsters you spawned or that wandered in vanish, and monster nests
//     fill back up (war zone soldiers and quest enemies are left alone)
//   - parked vehicles go back to the runway
//   - the Sundial's craters are filled back in under the sphere (straight
//     down: the ground comes back, with everything that stood on it)
// resetPlan() counts what would change (for the "are you sure?" preview);
// resetApply() does it.

import { HOME, LAND_Y, CRATERS, CRATER_RIM, FILLS_MAX } from './world.js';
import { UNDER } from './tunnels.js';
import { landArea, LAND_R } from './ranch.js';

const CELL = 3.5;
const cc = (i) => (i + 0.5) * CELL;

// The middle of the sphere: where hero h is (height 0 = the ground up top)
export function centerOf(w, h) {
  const i = w.heroes.indexOf(h), j = w.jets[i];
  if (h.inJet && j) return { x: j.x, y: j.under ? UNDER : j.y - LAND_Y, z: j.z };
  if (h.under) return { x: h.x, y: UNDER - (w.tunnels.lowAt(h.x, h.z) || 0), z: h.z };
  return { x: h.x, y: h.elev || 0, z: h.z };
}

export function resetPlan(w, c, r) {
  const T = w.tunnels, R = w.ranch;
  const inside = (x, y, z) => Math.hypot(x - c.x, y - c.y, z - c.z) <= r;
  // A pit is a column from the ground down to its floor: inside if any of it is
  const column = (x, z, top, bottom) => inside(x, Math.max(bottom, Math.min(top, c.y)), z);
  const plan = { c, r };
  plan.cells = T ? [...T.cells.values()].filter((k) => inside(cc(k.i), UNDER - (k.low || 0), cc(k.j))) : [];
  // Ladder shafts: a column from the ground down to the tunnel
  plan.holes = T ? [...T.cells.values()].filter((k) => k.hole && !plan.cells.includes(k) && column(cc(k.i), cc(k.j), 0, UNDER)) : [];
  // Blocks you'd started digging into (cracks) under the sphere
  plan.cracks = T ? [...T.progress.keys()].filter((k) => { const [i, j] = k.replace(/^v/, '').split(',').map(Number); return column(cc(i), cc(j), 0, UNDER); }) : [];
  plan.pits = T ? [...T.pits.values()].filter((p) => column(cc(p.i), cc(p.j), 0, -p.d)) : [];
  const yOf = (t) => (t.under ? UNDER - (T ? T.lowAt(t.x, t.z) : 0) : -(T ? T.pitDepthAt(t.x, t.z) : 0));
  plan.things = R ? R.things.filter((t) => inside(t.x, yOf(t), t.z)) : [];
  plan.animals = R ? R.animals.filter((a) => inside(a.x, a.alt || 0, a.z)) : [];
  plan.plots = R ? R.plots.filter((L) => inside(L.x, 0, L.z)) : [];
  plan.home = !!(R && R.grown > 0 && inside(HOME.x, 0, HOME.z));
  // Craters: any the sphere reaches, seen from above (a whole crater inside is filled in completely)
  plan.craters = CRATERS.list.filter((k) => Math.hypot(k.x - c.x, k.z - c.z) < k.r * CRATER_RIM + r && hasHole(k, c, r));
  plan.chests = (w.chests || []).filter((k) => k.open && inside(k.x, 0, k.z));
  plan.rocks = w.mines ? w.mines.rocks.filter((k) => k.hp <= 0 && inside(k.x, 0, k.z)) : [];
  const quest = new Set((w.quests || []).flatMap((q) => q.mobs || []));
  plan.mobs = w.mobs.filter((m) => m.alive && !m.gone && !m.zone && !quest.has(m) && !m.boxer && inside(m.x, m.elev || 0, m.z));
  plan.nests = (w.nests || []).filter((n) => !(n.camp && w.liberated && w.liberated[n.island]) && n.mobs.some((m) => plan.mobs.includes(m) || !m.alive));
  plan.jets = w.jets.map((j, i) => ({ j, i })).filter(({ j, i }) => {
    const h = w.heroes[i];
    if (!j || (h && h.inJet)) return false;
    const start = w.newJet(i);
    return Math.hypot(j.x - start.x, j.z - start.z) > 3 && inside(j.x, j.under ? UNDER : j.y - LAND_Y, j.z);
  });
  return plan;
}

// What a plan would do, as a list of short phrases
export function describePlan(p) {
  const n = (k, one, many) => (k ? `${k} ${k === 1 ? one : many}` : null);
  const out = [
    n(p.cells.length, 'tunnel block filled in', 'tunnel blocks filled in'),
    n(p.holes.length, 'hole in the ground filled in', 'holes in the ground filled in'),
    n(p.pits.length, 'pit filled in', 'pit blocks filled in'),
    n(p.things.length, 'thing you built removed', 'things you built removed'),
    n(p.animals.length, 'animal / robot removed', 'animals / robots removed'),
    n(p.plots.length, 'plot of land given back', 'plots of land given back'),
    p.home ? 'your home land shrunk back' : null,
    n(p.craters.length, 'crater filled in under the sphere', 'craters filled in under the sphere'),
    n(p.chests.length, 'chest refilled', 'chests refilled'),
    n(p.rocks.length, 'mine rock grown back', 'mine rocks grown back'),
    n(p.mobs.length, 'monster cleared', 'monsters cleared'),
    n(p.nests.length, 'monster nest refilled', 'monster nests refilled'),
    n(p.jets.length, 'vehicle back on the runway', 'vehicles back on the runway'),
  ];
  return out.filter(Boolean);
}
// Things that are yours and don't come back (the preview warns about these)
export const losesStuff = (p) => p.things.length + p.animals.length + p.plots.length + (p.home ? 1 : 0) > 0;

export function resetApply(w, p) {
  const T = w.tunnels, R = w.ranch;
  // Anyone standing in a tunnel that's about to be filled in climbs out first
  if (T && p.cells.length) {
    const gone = new Set(p.cells);
    for (const h of w.heroes) if (h.under && !h.inJet && gone.has(T.cellAt(h.x, h.z))) T.leave(h);
    for (const c of p.cells) { T.cells.delete(c.i + ',' + c.j); T.progress.delete(c.i + ',' + c.j); }
  }
  if (T && p.pits.length) for (const q of p.pits) T.pits.delete(q.i + ',' + q.j);
  if (T) for (const c of p.holes) c.hole = false;
  if (T) for (const k of p.cracks) T.progress.delete(k);
  if (T && (p.cells.length || p.pits.length || p.holes.length || p.cracks.length)) T.version++;
  // No way up any more: anyone down in the tunnels comes back up where they are
  if (T && !T.holes.length) for (const h of w.heroes) if (h.under && !h.inJet) T.leave(h);
  // Your things: gone, no refund
  if (R) {
    for (const t of p.things) {
      const k = R.things.indexOf(t);
      if (k < 0) continue;
      R.things.splice(k, 1);
      if (t.solid) { const s = w.solids.indexOf(t.solid); if (s >= 0) w.solids.splice(s, 1); }
      for (const b of t.walls || []) { const s = w.solids.indexOf(b); if (s >= 0) w.solids.splice(s, 1); }
    }
    for (const a of p.animals) { const k = R.animals.indexOf(a); if (k >= 0) R.animals.splice(k, 1); }
    for (const L of p.plots) {
      const k = R.plots.indexOf(L);
      if (k >= 0) R.plots.splice(k, 1);
      // The people who'd moved into its city leave too
      if (L.city && L.city.people) w.npcs = w.npcs.filter((n) => !L.city.people.includes(n));
    }
    if (p.home) { R.grown = 0; landArea().r = LAND_R; }
    R.netDirty = true;
  }
  // Craters: a filled-in patch the size of the sphere (or the whole crater)
  for (const k of p.craters) {
    if (Math.hypot(k.x - p.c.x, k.z - p.c.z) + k.r * CRATER_RIM <= p.r) { CRATERS.list.splice(CRATERS.list.indexOf(k), 1); continue; }
    (k.fills = k.fills || []).push([Math.round(p.c.x), Math.round(p.c.z), Math.round(p.r)]);
  }
  squeezeFills();
  for (const k of p.chests) k.open = false;
  for (const k of p.rocks) k.regrowT = 0;
  for (const m of p.mobs) { m.alive = false; m.gone = true; }
  for (const n of p.nests) { for (const m of n.mobs) m.gone = true; n.deadT = 0; w.fillNest(n); }
  for (const { i } of p.jets) {
    w.jets[i] = w.newJet(i);
    if (w.heroes[i] === w.hero) w.jet = w.jets[i];
  }
  w.emit('resetSphere', { at: { x: p.c.x, y: p.c.y, z: p.c.z }, r: p.r });
}

// Is any of crater k still a hole under the sphere? (Checks a few spots.)
function hasHole(k, c, r) {
  const keep = k.fills;
  for (let i = 0; i <= 24; i++) {
    const a = i * 2.4, d = i ? r * Math.sqrt(i / 24) : 0, x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d;
    if (Math.hypot(x - k.x, z - k.z) > k.r * CRATER_RIM) continue;
    if (!keep || !keep.some((f) => (x - f[0]) ** 2 + (z - f[1]) ** 2 < f[2] * f[2])) return true;
  }
  return false;
}
// Too many patches to draw: join the two closest into one circle round both
function squeezeFills() {
  const all = () => CRATERS.list.flatMap((k) => (k.fills || []).map((f) => ({ k, f })));
  let list = all();
  while (list.length > FILLS_MAX) {
    let best = null, bd = Infinity;
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      if (list[i].k !== list[j].k) continue;
      const a = list[i].f, b = list[j].f, d = Math.hypot(a[0] - b[0], a[1] - b[1]) + a[2] + b[2];
      if (d < bd) { bd = d; best = [list[i], list[j]]; }
    }
    if (!best) { const o = list[0]; o.k.fills.splice(o.k.fills.indexOf(o.f), 1); list = all(); continue; }
    const [A, B] = best, a = A.f, b = B.f, d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    const R = Math.max(a[2], b[2], (d + a[2] + b[2]) / 2);
    const t = d > 0 ? (R - a[2]) / d : 0;
    const m = [Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t), Math.ceil(R)];
    const k = A.k; k.fills = k.fills.filter((f) => f !== a && f !== b); k.fills.push(m);
    list = all();
  }
}
