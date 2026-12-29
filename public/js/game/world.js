// Mega Mix: one big world at war that mixes all four games. Explore a sea of
// islands as a blocky hero: punch, sword and (later) shoot your way past
// monsters and the Red Army, fly your jet between islands (engines off to glide,
// land on any flat ground), and help the townspeople of Oakvale, Seaside and
// Highfield with their quests. Wandering challengers turn up now and then for a
// sword duel. Free the three Red Army camps to win the war. The four landmarks
// play the real games as missions; win each for its trophy.
// Pure game logic, drawn by render/world.js; worldui.js shows the HUD.
//
// Coordinates: y is up, the sea is at y = 0 and flat land at LAND_Y. A walker's
// `face` angle: 0 faces +x, PI/2 faces +z (toward the camera). The jet uses the
// Airplanes convention: yaw 0 = nose toward +z, pitch + = climbing.
//
// Controls:
//   On foot: stick / WASD move · A / J attack (hold to keep going) · X / L bow
//            B / K dodge roll · Y / I use (talk, get in the jet, enter a landmark)
//   Flying:  stick / WASD steer (up = climb) · A / J guns · LT RT / Space boost
//            X / L drop a bomb · B / K sniper scope (stick aims, A shoots, B closes)
//            RS / U missile (split keyboard: V / Enter)
//            Y / I engines off / on; once landed and stopped, Y / I gets out

import { setupTraders } from './trade.js';
import { Ranch, BUILDS as RANCH_BUILDS, deepOre, GOODS as RANCH_GOODS } from './ranch.js';
import { Mines } from './mine.js';
import { Tunnels, UNDER, SCOOP_T } from './tunnels.js';
import { Boats } from './boats.js';
import { Heist } from './heist.js';
import { updateHunger, regenMul, feed, PICKUP_FILL, SLEEP_COST, HUNGER_MAX } from './hunger.js';
import { takeOff, startGlide, updateGlide, CHEST_FIREWORKS } from './elytra.js';
import { rules, applyAddons } from './addons.js';
import { Smithy } from './smith.js';
import { Orbs, updatePowers, hasPower, POWERS, TIER_NAME, SPEED_MUL, STRENGTH_MUL, STRENGTH_PUSH } from './orbs.js';
import { MOBS as DUNGEON_MOBS, MELEE as DUNGEON_MELEE, RANGED as DUNGEON_RANGED } from './dungeon.js';
import { mapOf } from './maps.js';

export const LAND_Y = 2;
// The world is one big continent of solid ground (out to the coast at
// CONTINENT_R) with lakes on it and a couple of real islands. The named areas
// (towns, landmarks, camps) are far apart: the jet is the fast way around.
export const CONTINENT_R = 1450;
export const WORLD_R = 2000;          // fly past this and the jet turns back
// The coast wobbles a little so the continent isn't a perfect circle.
export const coastR = (x, z) => CONTINENT_R + Math.sin(Math.atan2(z, x) * 5) * 60 + Math.sin(Math.atan2(z, x) * 11 + 1) * 25;

// ------------------------------------------------------------------ the map
// Areas: named places on the land. Hills are solid. `island: true` areas are
// real islands (in a lake or the sea). Runways are kept clear of trees.
// (Called ISLANDS for history: the other files use that name.)
// The war zones' spots (keep in step with game/warzones.js ZONES_DEF); each
// one's Red Army camp sits CAMP_BACK meters behind it, on the far side from home.
const CAMP_SPOTS = [
  ['windmill', 'Windmill Ridge', 250, -350], ['muddy', 'Muddy Fields', -300, -150],
  ['bridge', 'Broken Bridge', 600, 400], ['crater', 'Crater Valley', -600, 650],
  ['farm', 'Old Farm', -950, -750], ['pinehill', 'Pine Hill', 1000, -700],
  ['road', 'Dusty Road', -400, 1000], ['shore', 'Lakeshore Line', 400, 1150],
];
const CAMP_BACK = 34, CAMP_R = 30;
const area = (id, name, x, z, r, extra = {}) => ({
  id, name, x, z, r, ...extra,
  hills: (extra.hills || []).map(([dx, dz, hr, hh]) => ({ x: x + dx, z: z + dz, r: hr, h: hh })),
  runway: extra.runway ? { x: x + extra.runway.dx, z: z + extra.runway.dz, yaw: extra.runway.yaw, len: extra.runway.len, w: 10 } : null,
});
export const ISLANDS = [
  area('home', 'Home Field', 0, 0, 75, { hills: [[-45, 48, 13, 16]], runway: { dx: 10, dz: -26, yaw: Math.PI / 2, len: 90 } }),
  area('arena', 'Champion Park', 820, -380, 48, { hills: [[28, -32, 10, 12]] }),
  area('castle', 'Castle Hill', -650, -820, 52, { hills: [[-34, -30, 13, 22]] }),
  area('fort', 'The Front Line', -150, -1150, 56),
  area('airbase', 'Sky Base', 900, 600, 56, { hills: [[30, 34, 10, 14]], runway: { dx: -8, dz: -14, yaw: 0.4, len: 80 } }),
  area('woods', 'Spider Woods', 250, 700, 50, { hills: [[10, 10, 9, 10]] }),
  area('beach', 'Bone Beach', -900, 300, 46, { island: true }),            // an island in Big Lake
  area('turtle', 'Turtle Isle', 700, 950, 30, { island: true }),           // an island in South Lake
  // Towns: houses, townspeople, and someone who needs your help
  area('oakvale', 'Oakvale', 520, 160, 46, { town: true }),
  area('seaside', 'Lakeside', -560, -460, 46, { town: true }),
  area('highfield', 'Highfield', 300, -760, 48, { town: true, hills: [[30, -32, 9, 12]] }),
  // Mines (game/mine.js): a rocky mountain with a tunnel into it, and a
  // quarry in front full of ore rocks. The farther from home, the better the
  // ore; `deep` is what's in the tunnel.
  ...[
    ['pebblepit', 'Pebble Pit Mine', 160, 160, ['coal', 'coal', 'iron'], 'iron'],
    ['ironstone', 'Ironstone Mine', -440, 100, ['iron', 'iron', 'coal', 'coal', 'gold'], 'gold'],
    ['goldrush', 'Goldrush Mine', 500, 740, ['gold', 'iron', 'iron', 'coal'], 'gem'],
    ['crystal', 'Crystal Caves', 840, -860, ['gem', 'gold', 'gold', 'iron'], 'gem'],
  ].map(([id, name, x, z, ores, deep]) => area(id, name, x, z, 40, { mine: { ores, deep }, hills: [[0, -24, 14, 20]] })),
  // The Red Army's camps: one behind the front line of every war zone
  // (game/warzones.js ZONES_DEF: same ids and spots). Go down into each camp's
  // dungeon and bring out what it guards; free them all to win the war.
  ...CAMP_SPOTS.map(([id, name, x, z]) => {
    const a = Math.atan2(z, x);                // the Red Army's side faces away from Home Field
    return area(id, `${name} Camp`, x + Math.cos(a) * CAMP_BACK, z + Math.sin(a) * CAMP_BACK, CAMP_R, { camp: true });
  }),
  // Offshore islands: out in the open sea past the coast (fly there)
  ...[
    ['cove', 'Pirate Cove', 192, 50, 150, { hills: [[-22, -18, 12, 14]] }],
    ['gull', 'Gull Rock', 302, 34, 130, { hills: [[6, -4, 14, 24]] }],
    ['palm', 'Palm Key', 28, 42, 160],
    ['wreck', 'Shipwreck Isle', 112, 44, 140, { hills: [[20, 18, 10, 10]] }],
    ['lonely', 'Lonely Isle', 248, 28, 190],
  ].map(([id, name, deg, r, gap, extra = {}]) => {
    const a = deg * Math.PI / 180, d = coastR(Math.cos(a), Math.sin(a)) + gap + r;
    return area(id, name, Math.round(Math.cos(a) * d), Math.round(Math.sin(a) * d), r, { island: true, offshore: true, ...extra });
  }),
];
// Lakes (water you can't walk on: fly over them, or land on their islands)
export const LAKES = [
  { name: 'Big Lake', x: -900, z: 300, r: 240 },
  { name: 'Mirror Lake', x: 450, z: -150, r: 110 },
  { name: 'Reed Lake', x: -250, z: 450, r: 150 },
  { name: 'South Lake', x: 700, z: 950, r: 160 },
  { name: 'Duck Pond', x: -350, z: -500, r: 90 },
];

// The Wildwoods: forests so thick you can't walk or drive in. Their treetops
// are CANOPY meters up (fly over them). Only the helicopter can come down into
// the clearing in the middle of each, where a treasure chest waits.
export const CANOPY = 11;
export const WILDWOODS = [
  { id: 'darkwood', name: 'Darkwood', x: -1120, z: -260, r: 95 },
  { id: 'thornwood', name: 'Thornwood', x: 1160, z: 120, r: 100 },
  { id: 'wolfwood', name: 'Wolfwood', x: -170, z: -790, r: 85 },
  { id: 'owlwood', name: 'Owlwood', x: 40, z: 1010, r: 85 },
  { id: 'bramblewood', name: 'Bramblewood', x: 690, z: -1060, r: 90 },
].map((f, i) => ({ ...f, clearing: 13, ph: i * 1.7 + 0.4 }));
// The forest's edge wobbles (not a perfect circle)
export const wildwoodEdge = (f, x, z) => { const a = Math.atan2(z - f.z, x - f.x); return f.r * (1 + 0.14 * Math.sin(3 * a + f.ph) + 0.07 * Math.sin(7 * a + f.ph * 2)); };
export const wildwoodAt = (x, z) => WILDWOODS.find((f) => Math.abs(x - f.x) < f.r * 1.25 && Math.abs(z - f.z) < f.r * 1.25 && Math.hypot(x - f.x, z - f.z) < wildwoodEdge(f, x, z)) || null;

// Rivers: water you can't walk or drive across except on a bridge. Each runs
// from a lake out to the sea. `bridges`: how far along (0..1) each one is.
const RIVER_DEF = [
  { id: 'silver', name: 'Silver River', w: 16, bridges: [0.2, 0.47, 0.8], pts: [[470, -170], [600, -140], [760, -120], [950, -160], [1150, -220], [1350, -200], [1600, -170]] },
  { id: 'reed', name: 'Reed River', w: 14, bridges: [0.2, 0.55, 0.85], pts: [[-260, 470], [-250, 640], [-215, 800], [-230, 960], [-195, 1150], [-170, 1350], [-160, 1600]] },
  { id: 'long', name: 'Long River', w: 18, bridges: [0.22, 0.6], pts: [[-960, 400], [-1020, 560], [-1060, 720], [-1010, 900], [-960, 1060], [-900, 1250]] },
  // Streams and rivers all over the countryside (each runs out to the sea)
  { id: 'willow', name: 'Willow River', w: 12, bridges: [0.07, 0.21, 0.36, 0.5, 0.64, 0.79, 0.93], pts: [[-708, 229], [-756, 274], [-807, 315], [-872, 325], [-936, 309], [-1000, 294], [-1062, 273], [-1127, 260], [-1191, 273], [-1256, 274], [-1320, 258], [-1384, 271], [-1449, 275], [-1513, 259]] },
  { id: 'fox', name: 'Fox River', w: 12, bridges: [0.05, 0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.95], pts: [[-317, 117], [-374, 150], [-431, 183], [-486, 219], [-541, 255], [-600, 284], [-665, 295], [-730, 297], [-795, 294], [-857, 316], [-915, 347], [-966, 388], [-1025, 417], [-1090, 413], [-1156, 409], [-1221, 416], [-1287, 420], [-1351, 433], [-1417, 441], [-1480, 460]] },
  { id: 'pebble', name: 'Pebble Brook', w: 10, bridges: [0.25, 0.75], pts: [[552, 977], [586, 1034], [630, 1082], [668, 1135], [704, 1191], [717, 1233]] },
  { id: 'swan', name: 'Swan River', w: 12, bridges: [0.08, 0.25, 0.42, 0.58, 0.75, 0.92], pts: [[323, 693], [331, 758], [338, 823], [350, 888], [364, 952], [403, 1005], [442, 1058], [477, 1112], [495, 1176], [498, 1242], [512, 1306], [518, 1371], [521, 1393]] },
  { id: 'east', name: 'East River', w: 12, bridges: [0.07, 0.21, 0.36, 0.5, 0.64, 0.79, 0.93], pts: [[468, -248], [533, -252], [598, -242], [663, -234], [729, -242], [793, -255], [857, -271], [918, -293], [971, -332], [1035, -346], [1100, -353], [1165, -363], [1229, -378], [1286, -411], [1336, -454]] },
  { id: 'otter', name: 'Otter Creek', w: 12, bridges: [0.1, 0.3, 0.5, 0.7, 0.9], pts: [[-400, 633], [-401, 699], [-418, 762], [-443, 823], [-471, 882], [-500, 941], [-509, 1006], [-522, 1071], [-529, 1136], [-552, 1197], [-578, 1258], [-605, 1292]] },
  { id: 'mill', name: 'Mill Stream', w: 10, bridges: [0.17, 0.5, 0.83], pts: [[615, 826], [670, 862], [727, 895], [777, 938], [820, 988], [841, 1050], [855, 1092]] },
  { id: 'cold', name: 'Cold River', w: 10, bridges: [0.12, 0.38, 0.62, 0.88], pts: [[-942, 74], [-1003, 51], [-1067, 35], [-1130, 17], [-1194, 2], [-1252, -27], [-1309, -60], [-1350, -112], [-1384, -169], [-1417, -197]] },
  { id: 'frog', name: 'Frog Creek', w: 10, bridges: [0.17, 0.5, 0.83], pts: [[-1058, 133], [-1120, 112], [-1180, 86], [-1240, 58], [-1300, 31], [-1363, 13], [-1427, 0], [-1449, -3]] },
  { id: 'dragon', name: 'Dragon River', w: 12, bridges: [0.06, 0.19, 0.31, 0.44, 0.56, 0.69, 0.81, 0.94], pts: [[-321, -425], [-367, -472], [-428, -498], [-486, -528], [-544, -559], [-601, -593], [-658, -626], [-718, -653], [-765, -698], [-802, -753], [-842, -805], [-885, -855], [-925, -907], [-960, -963], [-993, -1020], [-1044, -1061], [-1079, -1088]] },
  { id: 'honey', name: 'Honey River', w: 12, bridges: [0.1, 0.3, 0.5, 0.7, 0.9], pts: [[480, 546], [534, 584], [590, 619], [635, 666], [683, 711], [724, 762], [769, 810], [811, 861], [854, 910], [891, 965], [931, 1017], [964, 1046]] },
  { id: 'minnow', name: 'Minnow Brook', w: 10, bridges: [0.12, 0.38, 0.62, 0.88], pts: [[167, 1071], [143, 1132], [142, 1197], [168, 1257], [185, 1321], [213, 1380], [253, 1432], [288, 1487]] },
  { id: 'north', name: 'North River', w: 10, bridges: [0.17, 0.5, 0.83], pts: [[427, -1000], [452, -1061], [471, -1124], [490, -1187], [491, -1253], [495, -1319], [495, -1384], [497, -1406]] },
  { id: 'sunset', name: 'Sunset River', w: 10, bridges: [0.12, 0.38, 0.62, 0.88], pts: [[-1039, 282], [-1089, 324], [-1149, 352], [-1214, 352], [-1280, 347], [-1344, 361], [-1409, 358], [-1475, 355], [-1519, 357]] },
  { id: 'crow', name: 'Crow Creek', w: 12, bridges: [0.1, 0.3, 0.5, 0.7, 0.9], pts: [[-720, -520], [-781, -543], [-846, -557], [-911, -548], [-975, -539], [-1040, -552], [-1105, -561], [-1169, -578], [-1234, -585], [-1298, -597], [-1317, -607]] },
  { id: 'little', name: 'Little River', w: 10, bridges: [0.12, 0.38, 0.62, 0.88], pts: [[223, 932], [233, 997], [245, 1062], [275, 1121], [304, 1180], [309, 1245], [312, 1310], [322, 1375], [341, 1438], [344, 1460]] },
];
export const RIVERS = RIVER_DEF.map((rv, i) => {
  // One that starts in a lake flows out from where it leaves the lake (not across it)
  let from = 0;
  rv.pts.forEach(([x, z], k) => { if (LAKES.some((l) => Math.hypot(x - l.x, z - l.z) < l.r - 15)) from = k; });
  rv = { ...rv, pts: rv.pts.slice(from) };
  // Fill in points every ~15 m with a gentle wiggle, and stop at the coast
  const pts = [];
  let s = 0;
  for (let k = 0; k < rv.pts.length - 1; k++) {
    const [ax, az] = rv.pts[k], [bx, bz] = rv.pts[k + 1], len = Math.hypot(bx - ax, bz - az), n = Math.ceil(len / 15);
    const px = -(bz - az) / len, pz = (bx - ax) / len;
    for (let j = 0; j < n; j++) {
      const u = j / n, wig = Math.sin((s + u * len) * 0.018 + i * 2) * 9 * Math.min(1, s / 40 + u * len / 40);
      pts.push({ x: ax + (bx - ax) * u + px * wig, z: az + (bz - az) * u + pz * wig });
    }
    s += len;
  }
  const last = rv.pts[rv.pts.length - 1];
  pts.push({ x: last[0], z: last[1] });
  let cut = pts.findIndex((p) => Math.hypot(p.x, p.z) > coastR(p.x, p.z));
  if (cut > 0) {
    // Finish exactly on the coastline
    const a = pts[cut - 1], b = pts[cut];
    let lo = 0, hi = 1;
    for (let k = 0; k < 20; k++) { const m = (lo + hi) / 2, x = a.x + (b.x - a.x) * m, z = a.z + (b.z - a.z) * m; if (Math.hypot(x, z) > coastR(x, z)) hi = m; else lo = m; }
    pts.length = cut;
    pts.push({ x: a.x + (b.x - a.x) * lo, z: a.z + (b.z - a.z) * lo });
  }
  const segs = [];
  let total = 0;
  for (let k = 0; k < pts.length - 1; k++) {
    const a = pts[k], b = pts[k + 1], len = Math.hypot(b.x - a.x, b.z - a.z);
    segs.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, len, s: total });
    total += len;
  }
  const bridges = rv.bridges.map((t) => {
    const sg = segs.find((g) => g.s + g.len >= t * total) || segs[segs.length - 1], u = (t * total - sg.s) / sg.len;
    const tx = (sg.bx - sg.ax) / sg.len, tz = (sg.bz - sg.az) / sg.len;
    return { x: sg.ax + (sg.bx - sg.ax) * u, z: sg.az + (sg.bz - sg.az) * u, tx, tz, len: rv.w + 10, w: 6 };
  });
  const xs = pts.map((p) => p.x), zs = pts.map((p) => p.z), pad = rv.w;
  return { ...rv, pts, segs, length: total, bridges, box: [Math.min(...xs) - pad, Math.max(...xs) + pad, Math.min(...zs) - pad, Math.max(...zs) + pad] };
});
// The river under a point (within `pad` meters of its banks), or null
export function riverAt(x, z, pad = 0) {
  for (const rv of RIVERS) {
    const [x0, x1, z0, z1] = rv.box;
    if (x < x0 - pad || x > x1 + pad || z < z0 - pad || z > z1 + pad) continue;
    const lim = rv.w / 2 + pad;
    for (const g of rv.segs) {
      if (Math.abs(x - g.ax) > g.len + lim && Math.abs(z - g.az) > g.len + lim) continue;
      const dx = g.bx - g.ax, dz = g.bz - g.az, u = clamp(((x - g.ax) * dx + (z - g.az) * dz) / (g.len * g.len), 0, 1);
      if (Math.hypot(x - g.ax - dx * u, z - g.az - dz * u) < lim) return rv;
    }
  }
  return null;
}
// Maze forests: big stretches of thick forest with winding paths through
// them, laid out as a maze on a grid of MAZE_B-meter blocks. A block is a
// wall of trees and undergrowth ('forest', like a Wildwood: you can't walk
// in, only fly over) or a path ('land'). A few ways in on every side, and a
// treasure chest at the spot deepest in. Fixed layout (seeded).
export const MAZE_B = 10;
const MAZE_DEF = [
  ['tangle', 'The Tangle', 640, -680, 225], ['twistwood', 'Twistwood', 200, -1080, 220],
  ['lostwoods', 'The Lost Woods', -740, -180, 220], ['hollow', 'Hollow Woods', -460, -1080, 195],
  ['fernmaze', 'Fern Maze', 820, 200, 180], ['whisper', 'Whisper Woods', 20, -520, 180],
  ['puzzlepines', 'Puzzle Pines', 320, 420, 175], ['goblin', 'Goblin Grove', -680, 940, 170],
];
export const MAZES = MAZE_DEF.map(([id, name, cx, cz, r], mi) => {
  const rnd = seeded(7000 + mi * 131), B = MAZE_B, ph = mi * 2.3 + 0.7;
  const edge = (x, z) => { const a = Math.atan2(z - cz, x - cx); return r * (1 + 0.1 * Math.sin(3 * a + ph) + 0.05 * Math.sin(7 * a + ph * 2)); };
  const N = (Math.ceil(r * 1.2 / B) * 2) | 1, half = (N - 1) / 2, x0 = cx - half * B, z0 = cz - half * B;
  const at = (i, j) => i * N + j;
  const inside = (i, j) => i >= 0 && j >= 0 && i < N && j < N && Math.hypot(x0 + i * B - cx, z0 + j * B - cz) < edge(x0 + i * B, z0 + j * B);
  // cells: 0 = not part of the forest, 1 = wall, 2 = path
  const cells = new Uint8Array(N * N);
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) if (inside(i, j)) cells[at(i, j)] = 1;
  // Rooms sit on odd blocks with forest all round them
  const isRoom = (i, j) => (i & 1) && (j & 1) && [-1, 0, 1].every((a) => [-1, 0, 1].every((b) => inside(i + a, j + b)));
  const rooms = [];
  for (let i = 1; i < N; i += 2) for (let j = 1; j < N; j += 2) if (isRoom(i, j)) rooms.push([i, j]);
  // Carve a maze (depth first, from the middle)
  const start = rooms.reduce((b, p) => (Math.hypot(p[0] - half, p[1] - half) < Math.hypot(b[0] - half, b[1] - half) ? p : b));
  const seen = new Set([at(...start)]), stack = [start];
  cells[at(...start)] = 2;
  const DIRS = [[2, 0], [-2, 0], [0, 2], [0, -2]];
  while (stack.length) {
    const [i, j] = stack[stack.length - 1];
    const next = DIRS.map(([a, b]) => [i + a, j + b]).filter(([p, q]) => isRoom(p, q) && !seen.has(at(p, q)));
    if (!next.length) { stack.pop(); continue; }
    const [p, q] = next[Math.floor(rnd() * next.length)];
    cells[at((i + p) / 2, (j + q) / 2)] = 2; cells[at(p, q)] = 2;
    seen.add(at(p, q)); stack.push([p, q]);
  }
  // A few loops, so there's more than one way round
  for (const [i, j] of rooms) for (const [a, b] of [[2, 0], [0, 2]]) {
    if (isRoom(i + a, j + b) && cells[at(i + a / 2, j + b / 2)] === 1 && rnd() < 0.07) cells[at(i + a / 2, j + b / 2)] = 2;
  }
  // Ways in: from the room furthest out in each of six directions, straight out to the edge
  const doors = [];
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + rnd() * 0.5, dx = Math.cos(a), dz = Math.sin(a);
    const [ri, rj] = rooms.reduce((b, p) => ((p[0] - half) * dx + (p[1] - half) * dz > (b[0] - half) * dx + (b[1] - half) * dz ? p : b));
    const [si, sj] = Math.abs(dx) > Math.abs(dz) ? [Math.sign(dx), 0] : [0, Math.sign(dz)];
    let i = ri, j = rj;
    while (inside(i, j)) { cells[at(i, j)] = 2; i += si; j += sj; }
    doors.push([i - si, j - sj]);
  }
  // The treasure: in the room furthest (walking) from every way in
  const dist = new Int32Array(N * N).fill(-1), q = [];
  for (const d of doors) { dist[at(...d)] = 0; q.push(d); }
  for (let h = 0; h < q.length; h++) {
    const [i, j] = q[h];
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const p = i + a, s = j + b;
      if (p < 0 || s < 0 || p >= N || s >= N || cells[at(p, s)] !== 2 || dist[at(p, s)] >= 0) continue;
      dist[at(p, s)] = dist[at(i, j)] + 1; q.push([p, s]);
    }
  }
  const deep = rooms.reduce((b, p) => (dist[at(...p)] > dist[at(...b)] ? p : b));
  return { id, name, x: cx, z: cz, r, N, B, x0, z0, cells, edge, treasure: { x: x0 + deep[0] * B, z: z0 + deep[1] * B } };
});
// A maze forest's block at a point: { maze, path } (path false = a wall of trees), or null
export function mazeAt(x, z) {
  for (const m of MAZES) {
    if (Math.abs(x - m.x) > m.r * 1.2 || Math.abs(z - m.z) > m.r * 1.2) continue;
    const i = Math.round((x - m.x0) / m.B), j = Math.round((z - m.z0) / m.B);
    if (i < 0 || j < 0 || i >= m.N || j >= m.N) continue;
    const c = m.cells[i * m.N + j];
    if (c) return { maze: m, path: c === 2 };
  }
  return null;
}
// The bridge (on river rv) under a point, or null
const bridgeAt = (rv, x, z) => rv.bridges.find((b) => {
  const dx = x - b.x, dz = z - b.z;
  return Math.abs(dx * b.tx + dz * b.tz) < b.w / 2 && Math.abs(dx * -b.tz + dz * b.tx) < b.len / 2;
}) || null;
export const CAMP_IDS = ISLANDS.filter((i) => i.camp).map((i) => i.id);
// To beat a camp's army you must go down into the dungeon under it and take
// what they're guarding (game/dungeon.js LEVELS). Its door is on the camp's
// south side. Killing the soldiers isn't enough: they keep coming back.
export const CAMP_DUNGEONS = Object.fromEntries(CAMP_IDS.map((id, i) => [id, ['ice', 'lava', 'maze', 'crypt'][i % 4]]));
export const campDoor = (id) => { const is = ISLANDS.find((i) => i.id === id); return { x: is.x, z: is.z + is.r * 0.45 }; };

// Your home: a little house on Home Field. You start inside; walk out the door
// (south side). Its walls are solid boxes.
export const HOME = { x: -20, z: 12, w: 9, d: 7, h: 3.4, door: 2.2 };
const SPAWN = { x: HOME.x, z: HOME.z - 0.5 };
const HOME_WALLS = (() => {
  const { x, z, w, d, door } = HOME, t = 0.4, side = (w - door) / 2;
  return [
    { x, z: z - d / 2, w, d: t },                                 // back
    { x: x - w / 2, z, w: t, d },                                 // left
    { x: x + w / 2, z, w: t, d },                                 // right
    { x: x - door / 2 - side / 2, z: z + d / 2, w: side, d: t },  // front, left of the door
    { x: x + door / 2 + side / 2, z: z + d / 2, w: side, d: t },  // front, right of the door
  ];
})();
export const insideHome = (x, z) => Math.abs(x - HOME.x) < HOME.w / 2 && Math.abs(z - HOME.z) < HOME.d / 2;

// Town houses: a ring around the square (open on the south side, toward the
// camera, so you can see the quest giver by the well).
export const HOUSES = [];
for (const is of ISLANDS.filter((i) => i.town)) {
  const n = 8;
  for (let k = 0; k < n; k++) {
    const a = -Math.PI / 2 + (k - (n - 1) / 2) * (Math.PI * 1.45 / (n - 1));
    const d = is.r * 0.56;
    HOUSES.push({ x: is.x + Math.cos(a) * d, z: is.z + Math.sin(a) * d, yaw: Math.atan2(is.x - (is.x + Math.cos(a) * d), is.z - (is.z + Math.sin(a) * d)),
      w: 5, d: 4.4, h: 3.2, wall: [0xe8dcc0, 0xd8c8a8, 0xf0e8d8, 0xc8b898][k % 4], roof: [0xa83a2a, 0x6a4a3a, 0x3a5a8a, 0x8a6a2a][(k + Math.abs(is.x)) % 4 | 0], town: is.id });
  }
}
// The well in each town square; the quest giver stands just south of it.
export const WELLS = ISLANDS.filter((i) => i.town).map((i) => ({ x: i.x, z: i.z, town: i.id }));

// Landmarks: step up to the door (the south side, toward the camera) and press
// Y to play that game. `solid` is the radius you can't walk through.
const at = (id) => ISLANDS.find((i) => i.id === id);
// No stations: every game's action happens out in the war zones instead (see
// game/warzones.js). LANDMARKS stays (empty) for the code that still loops over it.
export const LANDMARKS = [];
// Badges: one for using each of the other games' skills in a war zone.
export const BADGES = [
  { kind: 'boxing', icon: '🥊', name: 'Brawler', goal: 'Beat a Red Army champion in a boxing ring (fists only!)' },
  { kind: 'air', icon: '✈️', name: 'Ace Pilot', goal: 'Shoot down the Red Army planes over a war zone' },
  { kind: 'dungeon', icon: '⚔️', name: 'Crypt Raider', goal: 'Clear the monsters out of a crypt in a war zone' },
  { kind: 'army', icon: '🎯', name: 'Sharpshooter', goal: 'Snipe 5 soldiers from a sniper tower' },
];
export const TROPHY_KINDS = BADGES.map((b) => b.kind);

// Chests: what you find out in the world
const CHESTS = [
  { x: 252, z: 686, gear: 'sword' },        // Spider Woods
  { x: -892, z: 316, gear: 'bow' },         // Bone Beach
  { x: -626, z: -795, gear: 'axe' },        // Castle Hill
  { x: -122, z: -1122, gear: 'crossbow' },  // The Front Line
  { x: 800, z: -358, gear: 'hammer' },      // Champion Park
  { x: 2, z: 18, gear: 'arrows' },          // just outside your home
  // Treasure in each Wildwood's clearing (helicopter only) and on the offshore islands
  ...WILDWOODS.map((f) => ({ x: f.x + 3, z: f.z + 4, gold: 80 })),
  ...MAZES.map((m) => ({ x: m.treasure.x, z: m.treasure.z, gold: 100 })),
  ...ISLANDS.filter((i) => i.offshore).map((i) => ({ x: i.x + 4, z: i.z + i.r * 0.35, gold: 50 })),
  // (new ones go at the end: saves remember chests by their place in this list)
  { x: 7, z: 21, gear: 'elytra' },          // glider wings, outside your home (game/elytra.js)
];

// Monsters and soldiers that live in each area (they come back a while
// after you leave).
const NESTS = [
  { island: 'woods', kinds: ['spider', 'spider', 'spider', 'zombie', 'zombie'] },
  { island: 'beach', kinds: ['skeleton', 'skeleton', 'zombie', 'zombie', 'spider'] },
  { island: 'castle', kinds: ['skeleton', 'skeleton', 'zombie', 'zombie'] },
  { island: 'fort', kinds: ['soldier', 'soldier', 'soldier', 'soldier', 'soldier'] },
  { island: 'arena', kinds: ['zombie', 'zombie', 'soldier'] },
  { island: 'airbase', kinds: ['soldier', 'soldier', 'spider'] },
  { island: 'turtle', kinds: ['skeleton', 'zombie'] },
  { island: 'cove', kinds: ['skeleton', 'skeleton', 'skeleton', 'duelist'] },
  { island: 'wreck', kinds: ['zombie', 'zombie', 'zombie', 'skeleton'] },
  // Red Army camp guards (they stay gone once the camp is freed)
  ...CAMP_SPOTS.map(([id], i) => ({ island: id, kinds: ['soldier', 'soldier', 'soldier', 'soldier', ...(i % 2 ? ['duelist'] : ['soldier'])], camp: true })),
];

// Monster stats come from the Dungeon game; soldiers are new here.
export const MOBS = {
  zombie: DUNGEON_MOBS.zombie,
  skeleton: DUNGEON_MOBS.skeleton,
  spider: DUNGEON_MOBS.spider,
  soldier: { name: 'Soldier', hp: 30, speed: 2.0, r: 0.4, dmg: 6, reach: 12, windup: 0.55, cd: 1.9, gems: 1, ranged: true },
  // Sword fighters: challengers, bandits and Red Army officers. They block.
  duelist: { name: 'Swordsman', hp: 90, speed: 3.0, r: 0.4, dmg: 9, reach: 1.7, windup: 0.45, cd: 1.0, gems: 3, duelist: true },
};
// The sniper rifle you start with, a pistol, bows from the Dungeon, plus the
// rifle you earn late in the war. `infinite`: never runs out of ammo.
// aim: how far away auto-aim picks targets (18 if not set).
export const RANGED = {
  sniper: { name: 'Sniper Rifle', icon: '🎯', dmg: 60, speed: 150, cd: 1.1, n: 1, spread: 0, pierce: false, infinite: true, aim: 60, desc: 'Your sniper rifle: hits hard from far away, unlimited ammo' },
  pistol: { name: 'Pistol', icon: '🔫', dmg: 12, speed: 60, cd: 0.4, n: 1, spread: 0, pierce: false, infinite: true, desc: 'Your trusty sidearm: unlimited ammo' },
  ...DUNGEON_RANGED,
  rifle: { name: 'Rifle', icon: '💥', dmg: 45, speed: 75, cd: 0.75, n: 1, spread: 0, pierce: true, desc: 'Long range, goes through enemies' },
};

// Quests from the townspeople. Each town's giver hands them out in order.
//   raid: beat the raiders attacking the town · fetch: find something somewhere
//   else and bring it back · duel: beat a named swordsman · liberate: free a camp
export const QUESTS = [
  { id: 'oak1', town: 'oakvale', giver: 'Mayor Bea', type: 'raid', count: 4,
    ask: 'Red soldiers are raiding our farms! Please drive them off.', done: 'You saved our farms! Take this sword. It was my father\'s.', reward: { gear: 'sword', gold: 20 } },
  { id: 'oak2', town: 'oakvale', type: 'fetch', where: 'beach', item: 'Lucky Lantern',
    ask: 'I dropped my Lucky Lantern on Bone Beach, the island in Big Lake far to the west. Can you fly there and find it?', done: 'My lantern! Here, take this gold, and a little extra courage.', reward: { gold: 40, maxHp: 20 } },
  { id: 'sea1', town: 'seaside', giver: 'Captain Finn', type: 'duel', foe: 'Blackblade',
    ask: 'A bandit called Blackblade won\'t let anyone near our docks. Beat him in a sword fight!', done: 'Blackblade is beaten! Take my bow. You\'ll need it.', reward: { gear: 'bow', gold: 30 } },
  { id: 'sea2', town: 'seaside', type: 'liberate', camp: 'muddy',
    ask: 'The Red Army camp behind Muddy Fields, east of here, keeps raiding our boats. Go down into its dungeon and free it!', done: 'Our boats are safe again! Thank you, hero.', reward: { gold: 60, maxHp: 30 } },
  { id: 'high1', town: 'highfield', giver: 'General Ada', type: 'raid', count: 6,
    ask: 'The Red Army is attacking Highfield! Help us hold the town!', done: 'We held the town! Take this axe, soldier.', reward: { gear: 'axe', gold: 40 } },
  { id: 'high2', town: 'highfield', type: 'liberate', camp: 'windmill',
    ask: 'Their big guns are at the camp behind Windmill Ridge, south of here. Free that camp and this rifle is yours.', done: 'Windmill Ridge is ours! Here\'s the rifle. You\'ve earned it.', reward: { gear: 'rifle', gold: 60 } },
  { id: 'high3', town: 'highfield', type: 'liberate', camp: 'shore',
    ask: 'Their biggest camp is behind the Lakeshore Line, far to the south. Every camp has a dungeon under it: free them all and the war is over!', done: 'The war is over! The whole world thanks you, hero!', reward: { gold: 150 } },
];
// What townspeople say when you talk to them
const CHATTER = [
  'The Red Army came from the south. Their base is past Spider Woods.',
  'If you see a swordsman walking toward you, get ready. They love a duel!',
  'Land gently on flat ground. Hills and lakes are no good for landing!',
  'They say the Bone King lives under Castle Hill.',
  'You can\'t beat a Red Army camp by fighting alone. Go down into the dungeon under it and take what they guard!',
  'It\'s a long walk anywhere. Take your jet, that\'s what it\'s for!',
  'Hold A to keep swinging. Roll with B to dodge!',
  'The champion at Champion Park has never lost a boxing match.',
  'Bone Beach is an island in Big Lake. You can\'t walk there!',
  'Nobody can walk into the Wildwoods, the trees are too thick. Only a helicopter can drop into the clearings. They say there\'s treasure there!',
  'Rivers are too deep to wade. Look for a bridge!',
  'I got lost in The Tangle for two whole days! There\'s treasure in the middle of every maze forest, if you can find it.',
  'Far out past the coast there are islands. Pirates used to hide their gold on them.',
];
const CHALLENGERS = ['Sir Rusty', 'Iron Kate', 'Slick Vito', 'Mad Maxine', 'Old Tom', 'Duke Dagger', 'Red Rosa', 'Grim Gus'];
const VILLAGER_NAMES = ['Ana', 'Bo', 'Cy', 'Dot', 'Eli', 'Fay', 'Gil', 'Hal', 'Ivy', 'Jo', 'Kit', 'Lu', 'Max', 'Nia', 'Oz'];
// Fists (boxing): every third punch is a big hook. Other weapons come from the Dungeon.
export const MELEE = {
  fists: { name: 'Fists', icon: '🥊', dmg: 8, reach: 1.45, arc: 1.8, cd: 0.26, push: 3, desc: 'Jab, cross, hook!' },
  ...DUNGEON_MELEE,
};
export const GEAR = { ...MELEE, ...RANGED };

const HERO_SPEED = 5.2, HERO_R = 0.38, HERO_HP = 100;
// First person: how fast the right stick / arrow keys turn (radians a second)
// and look up and down, and how far a pixel of mouse movement turns.
const LOOK_YAW = 2.8, LOOK_PITCH = 1.7, MOUSE_LOOK = 0.0024, PITCH_MAX = 1.25;
const ROLL_TIME = 0.35, ROLL_SPEED = 11, ROLL_CD = 0.8;
const REGEN_DELAY = 5, REGEN = 5;          // health back per second when out of a fight
const RESPAWN_TIME = 3, MOB_RESPAWN = 45;

// Day and night. `clock` runs 0..1 over DAY_LENGTH seconds: 0.25 sunrise,
// 0.5 noon, 0.75 sunset, 0 / 1 midnight. Monsters wander the open country
// around each player: a few by day, many more at night.
const DAY_LENGTH = 360;
const WAKE_CLOCK = 0.27;                     // sleeping through the night wakes you at 06:30
const REST_HEAL = 40;                        // a daytime rest in bed
// Beds: the one in your home (see HOME and render/world.js buildHome), and the
// rocket's lower-deck bunk (rocket cabin coordinates).
const HOME_BED = { x: HOME.x - HOME.w / 2 + 1.2, z: HOME.z - HOME.d / 2 + 1.6 };
const ROCKET_BUNK = { x: -1.35, z: -0.25 };
const START_CLOCK = 0.32;                    // a fresh game starts in the morning
const ROAM_CAP = { day: 3, night: 11 };      // wandering monsters near each player
const ROAM_DAY = ['spider', 'zombie'];
const ROAM_NIGHT = ['zombie', 'zombie', 'skeleton', 'skeleton', 'spider'];
const ROAM_NEAR = 34, ROAM_FAR = 70;        // they turn up this far from you (m)...
const ROAM_GONE = 150;                       // ...and wander off once you're this far away
const USE_R = 3.2;                          // how close to a door or the jet to use it

// What you fly (or drive). Each player has one vehicle at a time; the Vehicle
// Garage beside the home runway swaps it for the next kind.
//   jet: the Airplanes game's Fighter Jet. rocket: much faster, turns wide.
//   quad: the Quadcopter: slow, spins on the spot, the stick climbs and sinks
//         straight up and down, and it lands straight down on any flat ground.
//   heli: a Helicopter: flies like the quadcopter (hover), but faster.
//   car: drives on land only: stick up to go, down to brake / reverse.
//   digger: an Excavator: drives like a slow car on tracks; A swings its arm
//           and scoops a hole down into your tunnels (game/tunnels.js scoop).
//   mech: a Battle Mech: a giant robot you ride in. It walks on two legs
//         (turns on the spot, climbs hills and walks through forests), fires
//         cannons from both arms (A), heavy weapons (X), and RS / U fires its
//         jump jets: it leaps up and slams down, flattening anything near
//         where it lands (mechWalk).
export const CRAFT_IDS = ['jet', 'quad', 'rocket', 'heli', 'car', 'digger', 'mech', 'dragon'];
export const CRAFT = {
  jet: { label: 'Fighter Jet', cruise: 38, boost: 62, turn: 1.3, pitch: 1.1, bank: 0.85, gear: 1.0 },
  quad: { label: 'Quadcopter', cruise: 24, boost: 40, turn: 2.6, pitch: 2.2, bank: 0.35, gear: 0.75, hover: true, climb: 18 },
  rocket: { label: 'Rocket', cruise: 56, boost: 90, turn: 0.85, pitch: 0.8, bank: 0.5, gear: 1.0 },
  heli: { label: 'Helicopter', cruise: 34, boost: 52, turn: 2.0, pitch: 1.8, bank: 0.45, gear: 1.15, hover: true, climb: 16 },
  car: { label: 'Car', cruise: 18, boost: 30, turn: 2.2, gear: 0.55, ground: true },
  digger: { label: 'Excavator', cruise: 7, boost: 11, turn: 1.3, gear: 0.5, ground: true, digger: true },
  mech: { label: 'Battle Mech', cruise: 8, boost: 14, turn: 1.7, gear: 2.7, ground: true, mech: true },
  // A dragon you ride: takes off and lands anywhere like the helicopter,
  // A breathes fire (fireGun), X spits fireballs (ARTY.fireball)
  dragon: { label: 'Dragon', cruise: 30, boost: 52, turn: 2.2, pitch: 1.8, bank: 0.6, gear: 1.75, hover: true, climb: 18, dragon: true },
};
// Dragon fire breath: puffs of flame that spread out and burn whatever they touch
const BREATH_SPEED = 42, BREATH_CD = 0.035, BREATH_LIFE = 0.45, BREATH_DMG = 4, BREATH_R = 1.6;
// The mech's jump jets: how hard it leaps, the slam where it lands, and the wait between jumps
const MECH_JUMP = 15, MECH_SLAM_R = 8, MECH_SLAM_DMG = 75, MECH_JUMP_CD = 2.5;
// What "get in" says for each kind
const BOARD_VERB = { jet: 'Fly the jet', quad: 'Fly the quadcopter', rocket: 'Fly the rocket', heli: 'Fly the helicopter', car: 'Drive the car', digger: 'Drive the excavator', mech: 'Climb into the mech', dragon: '🐉 Ride the dragon' };
const ROCKET_DECK_HEIGHT = 2.2, ROCKET_ROOM_X = 1.75, ROCKET_ROOM_Z = 2.35;
const FLOOR = 8, CEILING = 160;
const SPOOL_UP = 0.6, SPOOL_DOWN = 1.6, GRAVITY = 9.8, LAND_MAX_SINK = 11;
const BULLET_SPEED = 160, GUN_CD = 0.09;
// Bombs: how many each vehicle carries (they reload on the ground), how fast
// they fall, and the blast. The scope's sniper shot.
const BOMBS = 8, BOMB_CD = 0.6, BOMB_G = 22, BOMB_R = 7, BOMB_DMG = 90;
const MISSILE_SPEED = 78, MISSILE_TURN = 1.9, MISSILE_LIFE = 6, MISSILE_CD = 5, MISSILE_DMG = 34;
const SNIPE_CD = 0.9, SNIPE_DMG = 90, SNIPE_RANGE = 420;
// Heavy weapons (artillery): View / C picks one, X fires it. ammo: how many
// it carries (reloads on the ground, every `reload` s); cd: time between
// shots; air: only from the air (dropped); r / dmg: the blast.
//   bomb:    the plain bomb, dropped straight down
//   rockets: a pod of unguided rockets, a salvo of 4 straight ahead
//   cannon:  an artillery shell on a long arc: huge blast, far away
//   cluster: a bomb that bursts open and rains bomblets over a wide area
//   mortar:  fires 3 shells high up that come down around where you aim
export const ARTY = {
  bomb:    { name: 'Bombs', icon: '💣', ammo: BOMBS, cd: BOMB_CD, reload: 1.2, air: true, r: BOMB_R, dmg: BOMB_DMG },
  rockets: { name: 'Rocket Pods', icon: '🎆', ammo: 24, cd: 0.7, reload: 0.4, r: 4.5, dmg: 55, salvo: 4, speed: 95 },
  cannon:  { name: 'Artillery Cannon', icon: '💥', ammo: 6, cd: 1.6, reload: 2, r: 10, dmg: 160, speed: 85, lift: 0.22 },
  cluster: { name: 'Cluster Bombs', icon: '☄️', ammo: 3, cd: 1.5, reload: 3, air: true, r: 4, dmg: 60, bits: 12 },
  mortar:  { name: 'Mortar', icon: '🎯', ammo: 9, cd: 2.2, reload: 1.5, r: 6, dmg: 90, salvo: 3, range: 70 },
  fireball: { name: 'Fireballs', icon: '🔥', ammo: 12, cd: 0.7, reload: 0.8, r: 7, dmg: 110, speed: 70, dragon: true },   // the dragon's only heavy weapon
};
export const ARTY_IDS = Object.keys(ARTY);
// What a vehicle can fire: ground vehicles can't drop bombs
export const artyFor = (craft) => ARTY_IDS.filter((k) => (craft === 'dragon') === !!ARTY[k].dragon && !(ARTY[k].air && CRAFT[craft] && CRAFT[craft].ground));

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
export const forwardOf = (yaw, pitch) => ({ x: Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: Math.cos(yaw) * Math.cos(pitch) });
const islandById = (id) => ISLANDS.find((i) => i.id === id);

// Repeatable random numbers, so trees are always in the same places.
function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function onRunway(rw, x, z, pad = 0) {
  const dx = x - rw.x, dz = z - rw.z;
  const along = dx * Math.sin(rw.yaw) + dz * Math.cos(rw.yaw), across = dx * Math.cos(rw.yaw) - dz * Math.sin(rw.yaw);
  return Math.abs(along) < rw.len / 2 + pad && Math.abs(across) < rw.w / 2 + pad;
}

const inLake = (x, z) => LAKES.some((l) => Math.hypot(x - l.x, z - l.z) < l.r);
const areaAt = (x, z) => ISLANDS.find((is) => Math.abs(x - is.x) < is.r && Math.abs(z - is.z) < is.r && Math.hypot(x - is.x, z - is.z) < is.r) || null;

// What's under a point: { h, kind: 'sea' | 'land' | 'hill' | 'forest', island:
// the named area you're in (or null out in the countryside) }. Lakes and
// rivers count as 'sea' (with `river` set); a bridge is 'land' with `bridge`.
// 'forest' is a Wildwood's treetops (h is the top); its clearing is 'land'
// with `clearing: true`. Both carry `forest`.
// Rooftops you can land on (city buildings in peacetime, game/citizen.js sets
// `at`). Returns { h, kind: 'roof', island, tower } over a building, or null.
export const ROOFS = { at: null };
// Open pits the excavator dug (game/tunnels.js): the ground is lower there
export const PITS = { at: null };

// Craters the Sundial blew (game: startDoom). Inside, the ground drops away
// into a bowl CRATER_D deep, steep at the edge; just outside is a raised rim
// of thrown-up earth. Everything that stood inside is gone (render/world.js
// makes it vanish; blocked() lets you through). Saved with the game; /rebuild
// (worldcmd.js) fills them in again.
export const CRATER_R = 1000, CRATER_D = 100, CRATER_RIM = 1.1, CRATER_LIP = 8;
export const CRATERS = { list: [] };   // { x, z, r, d, fills: [[x, z, r], ...] } (fills: patches /sphere filled back in)
export const FILLS_MAX = 16;          // filled-in patches, all craters together (render/world.js has room for this many)
const inFill = (c, x, z) => !!c.fills && c.fills.some((f) => (x - f[0]) ** 2 + (z - f[1]) ** 2 < f[2] * f[2]);
// How far the ground is below normal at (x, z): + down in a crater, - up on its rim
export function craterDepth(x, z) {
  let best = 0;
  for (const c of CRATERS.list) {
    const dx = x - c.x, dz = z - c.z, R = c.r * CRATER_RIM;
    if (Math.abs(dx) > R || Math.abs(dz) > R || inFill(c, x, z)) continue;
    const d = Math.hypot(dx, dz);
    if (d < c.r) { const k = (d / c.r) ** 2; best = Math.max(best, c.d * Math.sqrt(1 - k * k)); }
    else if (d < R && best <= 0) best = Math.min(best, -CRATER_LIP * (1 - Math.abs(d - c.r * 1.04) / (c.r * 0.08)) ** 2);
  }
  return best;
}

export function groundAt(x, z) {
  if (CRATERS.list.length) {
    const cd = craterDepth(x, z);
    if (cd > 0.2) { const p = PITS.at && PITS.at(x, z); return { h: Math.min(LAND_Y - cd, p ? p.h : LAND_Y), kind: 'land', island: null, crater: true }; }
    if (cd < 0) return { h: LAND_Y - cd, kind: 'land', island: areaAt(x, z), rim: true };
  }
  if (ROOFS.at) { const r = ROOFS.at(x, z); if (r) return r; }
  if (PITS.at) { const p = PITS.at(x, z); if (p) return p; }
  const is = areaAt(x, z);
  if (is) {
    for (const h of is.hills) {
      const d = Math.hypot(x - h.x, z - h.z);
      if (d < h.r) return { h: LAND_Y + h.h * (1 - d / h.r), kind: 'hill', island: is };
    }
    if (is.island) return { h: LAND_Y, kind: 'land', island: is };
  }
  if (Math.hypot(x, z) > coastR(x, z) || inLake(x, z)) return { h: 0, kind: 'sea', island: null };
  const rv = riverAt(x, z);
  if (rv) {
    const b = bridgeAt(rv, x, z);
    return b ? { h: LAND_Y, kind: 'land', island: is, bridge: b, river: rv } : { h: 0, kind: 'sea', island: null, river: rv };
  }
  const mz = mazeAt(x, z);
  if (mz) return mz.path ? { h: LAND_Y, kind: 'land', island: is, maze: mz.maze } : { h: LAND_Y + CANOPY, kind: 'forest', island: null, maze: mz.maze };
  const f = wildwoodAt(x, z);
  if (f) return Math.hypot(x - f.x, z - f.z) < f.clearing ? { h: LAND_Y, kind: 'land', island: is, forest: f, clearing: true } : { h: LAND_Y + CANOPY, kind: 'forest', island: null, forest: f };
  return { h: LAND_Y, kind: 'land', island: is };
}

// Trees: forests and lone trees all over the countryside, away from runways,
// landmarks, towns, camps, chests, lakes and your home.
export const TREES = (() => {
  const rnd = seeded(99), list = [];
  const ok = (x, z) => {
    if (groundAt(x, z).kind !== 'land') return false;
    if (Math.hypot(x, z) > coastR(x, z) - 20 && !(areaAt(x, z) || {}).offshore) return false;
    if (LAKES.some((l) => Math.hypot(x - l.x, z - l.z) < l.r + 6)) return false;
    if (riverAt(x, z, 4) || wildwoodAt(x, z) || mazeAt(x, z)) return false;
    for (const is of ISLANDS) {
      const d = Math.hypot(x - is.x, z - is.z);
      if (is.runway && onRunway(is.runway, x, z, 10)) return false;
      if ((is.town || is.camp) && d < is.r * 0.85) return false;
      if (is.mine && d < is.r) return false;
      if (is.hills.some((h) => Math.hypot(h.x - x, h.z - z) < h.r + 1)) return false;
    }
    if (LANDMARKS.some((l) => Math.hypot(l.x - x, l.z - z) < l.solid + 8)) return false;
    if (CHESTS.some((c) => Math.hypot(c.x - x, c.z - z) < 4)) return false;
    if (Math.abs(x - HOME.x) < HOME.w / 2 + 6 && Math.abs(z - HOME.z) < HOME.d / 2 + 12) return false;
    return true;
  };
  // Forests: clusters of trees
  for (let f = 0; f < 70; f++) {
    const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * (CONTINENT_R - 80);
    const fx = Math.cos(a) * d, fz = Math.sin(a) * d, fr = 25 + rnd() * 45;
    if (Math.hypot(fx, fz) < 60) continue;   // keep Home Field open
    const n = Math.round(fr * 0.5);
    for (let i = 0; i < n; i++) {
      const b = rnd() * Math.PI * 2, e = Math.sqrt(rnd()) * fr, x = fx + Math.cos(b) * e, z = fz + Math.sin(b) * e;
      if (ok(x, z)) list.push({ x, z, r: 0.6, h: 3 + rnd() * 3, kind: rnd() < 0.45 ? 'pine' : 'oak' });
    }
  }
  // Lone trees everywhere, and a few in each area (islands too)
  for (let i = 0; i < 500; i++) {
    const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * CONTINENT_R, x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (ok(x, z)) list.push({ x, z, r: 0.6, h: 3 + rnd() * 2.5, kind: rnd() < 0.3 ? 'pine' : 'oak' });
  }
  for (const is of ISLANDS) {
    for (let i = 0; i < is.r * 0.25; i++) {
      const a = rnd() * Math.PI * 2, d = is.r * (0.55 + rnd() * 0.4), x = is.x + Math.cos(a) * d, z = is.z + Math.sin(a) * d;
      if (ok(x, z) && groundAt(x, z).island === is) list.push({ x, z, r: 0.6, h: 3 + rnd() * 2.5, kind: is.offshore && rnd() < 0.5 ? 'pine' : rnd() < 0.3 ? 'pine' : 'oak' });
    }
  }
  // The Wildwoods: big trees packed tight. (`wild`: not walls of their own,
  // the whole forest is closed; they never die in the war.)
  for (const f of WILDWOODS) {
    for (let gx = -f.r * 1.3; gx <= f.r * 1.3; gx += 6) {
      for (let gz = -f.r * 1.3; gz <= f.r * 1.3; gz += 6) {
        const x = f.x + gx + (rnd() - 0.5) * 4, z = f.z + gz + (rnd() - 0.5) * 4, d = Math.hypot(x - f.x, z - f.z);
        if (d < f.clearing + 3 || d > wildwoodEdge(f, x, z) - 1.5 || groundAt(x, z).kind !== 'forest') continue;
        list.push({ x, z, r: 0.6, h: 7 + rnd() * 4, s: 1.4 + rnd() * 0.5, kind: rnd() < 0.5 ? 'pine' : 'oak', wild: true });
      }
    }
  }
  // The maze forests: one big tree in every wall block
  for (const m of MAZES) {
    for (let i = 0; i < m.N; i++) for (let j = 0; j < m.N; j++) {
      if (m.cells[i * m.N + j] !== 1) continue;
      const x = m.x0 + i * m.B + (rnd() - 0.5) * 3, z = m.z0 + j * m.B + (rnd() - 0.5) * 3;
      list.push({ x, z, r: 0.6, h: 7 + rnd() * 4, s: 1.5 + rnd() * 0.5, kind: rnd() < 0.5 ? 'pine' : 'oak', wild: true });
    }
  }
  return list;
})();

export class World {
  // players: 1, or 2 (split screen: each hero has their own controls and jet).
  // crafts: what each player starts with, 'jet' or 'quad'.
  // map: which ready-made world (game/maps.js); only the look differs.
  constructor({ input = null, demo = false, players = 1, crafts = ['jet', 'jet'], map = 'classic' } = {}) {
    this.map = mapOf(map);
    // A new game starts at war: undo the last game's peacetime (game/citizen.js
    // turns some camps into cities by renaming them in the shared ISLANDS list).
    for (const is of ISLANDS) if (is.city) { is.name = is.oldName || is.name; is.town = false; is.city = false; }
    ROOFS.at = null;
    this.crafts = crafts.map((c) => (CRAFT[c] ? c : 'jet'));
    this.input = input;
    this.demo = demo;
    this.listeners = [];
    this.time = 0;
    this.clock = START_CLOCK;
    this.roamT = 2;
    this.nextId = 1;
    this.trophies = {};
    this.allDone = false;
    this.mobs = [];
    this.shots = [];
    this.bullets = [];
    this.bombs = [];
    this.sundials = [];     // sundial time bombs (/bomb in worldcmd.js; updateSundials)
    this.doom = null;       // the Sundial's shockwave going round the world (updateDoom)
    if (!demo) CRATERS.list = [];   // a new world: no craters (save.js puts saved ones back)
    this.missiles = [];
    this.war = null;        // the war zones (game/warzones.js), added by whoever starts the game
    this.citizen = null;    // peacetime businesses and jobs (game/citizen.js), added the same way
    this.items = [];
    this.blasts = [];       // (unused here; the dungeon renderer's warning circles)
    this.chests = CHESTS.map((c) => ({ ...c, id: this.nextId++, open: false }));
    // Walls you can't walk through: trees, landmarks, hills
    this.solids = [
      ...TREES.filter((t) => !t.wild).map((t) => ({ x: t.x, z: t.z, r: t.r })),
      ...LANDMARKS.map((l) => ({ x: l.x, z: l.z, r: l.solid })),
      ...ISLANDS.flatMap((is) => is.hills.map((h) => ({ x: h.x, z: h.z, r: h.r * 0.92 }))),
      ...HOUSES.map((h) => ({ x: h.x, z: h.z, r: 2.7 })),
      ...WELLS.map((w) => ({ x: w.x, z: w.z, r: 1.3 })),
      ...HOME_WALLS.map((b) => ({ ...b, box: true, r: Math.hypot(b.w, b.d) / 2 })),
    ];
    // Your land around your home: what you build and the animals you buy (game/ranch.js)
    this.ranch = new Ranch(this);
    this.boats = new Boats(this);   // boats you bought (game/boats.js)
    // Mines: ore rocks to break (game/mine.js)
    this.mines = new Mines(this);
    // Tunnels you dig with the shovel (game/tunnels.js)
    this.tunnels = new Tunnels(this);
    // The war: which camps are free, the quests, and the people in the towns
    this.liberated = {};
    this.quests = QUESTS.map((q) => ({ ...q, status: 'available' }));
    this.npcs = [];
    this.buildTownsfolk();
    this.heist = new Heist(this);   // grocery stores and banks in town (game/heist.js)
    this.challengeT = rand(60, 90);
    this.challengesWon = 0;
    this.warWon = false;
    this.nests = NESTS.map((n) => ({ ...n, mobs: [], deadT: 0 }));
    for (const n of this.nests) this.fillNest(n);

    // Shared by everyone: gold, and a quest item you're carrying
    this.gold = 0;
    this.carrying = null;
    const n = demo ? 1 : players;
    this.heroes = [];
    this.jets = [];
    for (let i = 0; i < n; i++) {
      this.heroes.push(this.newHero(i, n));
      this.jets.push(this.newJet(i));
    }
    // "The current player": per-player code runs with these pointing at that
    // player's hero and jet (see update).
    this.hero = this.heroes[0];
    this.jet = this.jets[0];
    this.garage = this.findGarage();
    this.smith = new Smithy(this);   // smelt ore and forge custom weapons (game/smith.js)
    this.orbs = new Orbs(this);   // powers, won in the power dungeons (game/orbs.js)
  }

  // The Vehicle Garage: a pad beside the home runway's parking spots.
  findGarage() {
    const rw = ISLANDS[0].runway;
    const px = rw.x - rw.len / 2 + 10, pz = rw.z;
    const side = rw.yaw + Math.PI / 2;
    for (const d of [12, -12, 16, -16, 20, -20, 8, -8]) {
      const x = px + Math.sin(side) * d, z = pz + Math.cos(side) * d;
      if (groundAt(x, z).kind === 'land' && !this.blocked(x, z, 2)) return { x, z };
    }
    return { x: px - Math.sin(rw.yaw) * 8, z: pz - Math.cos(rw.yaw) * 8 };
  }

  // Swap player i's vehicle for the next kind; the new one waits on the runway.
  swapCraft(i) {
    const cur = this.crafts[i] || 'jet';
    const next = CRAFT_IDS[(CRAFT_IDS.indexOf(cur) + 1) % CRAFT_IDS.length];
    this.crafts[i] = next;
    this.jets[i] = this.newJet(i);
    if (i === this.jets.indexOf(this.jet) || this.jet === undefined) this.jet = this.jets[i];
    this.emit('swapCraft', { hero: this.heroes[i], craft: next, label: CRAFT[next].label });
  }

  // The hero a monster goes for: the nearest one on foot (and not invisible:
  // game/orbs.js).
  nearestHero(x, z) {
    let best = this.heroes[0], bd = Infinity;
    for (const h of this.heroes) {
      if (!h.alive || h.inJet || h.under || h.glide || hasPower(h, 'invisible')) continue;
      const d = Math.hypot(h.x - x, h.z - z);
      if (d < bd) { bd = d; best = h; }
    }
    return best;
  }

  on(fn) { this.listeners.push(fn); }
  // e.actor: the player whose turn it was when this happened (online play
  // sends a friend's events to their own screen: net.js)
  emit(type, data = {}) { const e = { type, ...data }; if (this.acting && !e.actor) e.actor = this.acting; for (const fn of this.listeners) fn(e, this); }

  // A new player: by the home, with fists and a sniper rifle. n: how many on this screen.
  newHero(i, n) {
    return {
      id: this.nextId++, kind: 'hero', slot: n > 1 ? i : null, index: i, name: n > 1 ? `P${i + 1}` : 'YOU', color: [0x2f7de0, 0x30b050][i],
      x: SPAWN.x + i * 2, z: SPAWN.z + i, y: LAND_Y, r: HERO_R, face: -Math.PI / 2,
      hp: HERO_HP, maxHp: HERO_HP, alive: true, deadT: 0,
      melee: 'fists', ranged: 'sniper', arrows: 0,
      attackCD: 0, swingT: 0, combo: 0, shootCD: 0, shootT: 0,
      rollT: 0, rollCD: 0, rollDir: 0, hurtT: 0, safeT: 0, calmT: 99, hunger: HUNGER_MAX,
      moving: false, walk: 0, kills: 0, dmgDealt: 0, inJet: false, inRocket: false, cameraMode: 'first', pitch: 0, aim: 0, rocketDeck: 0, rocketX: 0, rocketZ: 0, use: null,
    };
  }

  // ---------------------------------------------------------------- online play (net.js)
  // The players on this screen. Friends playing online (h.remote) come after them.
  get locals() { return this.heroes.filter((h) => !h.remote); }
  // A friend joins over the network: a new hero by the home, with their own vehicle.
  // Their controls come from the network (h.netIn, set by net.js).
  addRemoteHero(nid, name, color) {
    const i = this.heroes.length;
    const h = Object.assign(this.newHero(i, 1), {
      slot: null, name, color, remote: true, nid, netIn: {}, safeT: 3,
      x: SPAWN.x + (i % 4) * 1.6 - 2, z: SPAWN.z + 1 + Math.floor(i / 4),
    });
    this.heroes.push(h);
    this.crafts[i] = 'jet';
    this.jets.push(this.newJet(i));
    return h;
  }
  // A friend left: take their hero and vehicle out (everyone after them moves up one)
  removeRemoteHero(h) {
    const i = this.heroes.indexOf(h);
    if (i < 0 || !h.remote) return;
    this.heroes.splice(i, 1);
    this.jets.splice(i, 1);
    this.crafts.splice(i, 1);
    this.heroes.forEach((x, k) => { x.index = k; this.jets[k].index = k; });
    this.hero = this.heroes[0];
    this.jet = this.jets[0];
  }

  // ---------------------------------------------------------------- setup
  // Each player's jet parks on Home Island's runway (P2's a little further along).
  newJet(i = 0) {
    const rw = ISLANDS[0].runway;
    return {
      index: i, craft: (this.crafts || [])[i] || 'jet', x: rw.x - rw.len / 2 + 10 + i * 16, z: rw.z, y: LAND_Y + 1, yaw: rw.yaw, pitch: 0, roll: 0,
      speed: 0, spool: 0, engineOn: false, landed: true, sink: 0, agl: 0, boost: 1, boosting: false,
      gunCD: 0, missileCD: 2, alive: true, deadT: 0, vel: { x: 0, y: 0, z: 0 }, warn: null, status: null, hp: 100,
    };
  }

  // Red Army planes shoot at vehicles: enough hits and you go down.
  damageJet(j, dmg, hero) {
    if (!j.alive || j.landed || (hero && hero.god)) return;
    j.hp -= dmg;
    this.emit('jetHit', { hero, dmg });
    if (j.hp <= 0) { const keep = [this.hero, this.jet]; this.hero = hero; this.jet = j; this.crashJet('shot'); [this.hero, this.jet] = keep; }
  }

  // A badge for using one of the other games' skills (once each).
  award(kind) {
    const first = !this.trophies[kind];
    this.trophies[kind] = true;
    if (first) this.gold += 40;
    this.emit('trophy', { kind, first, count: this.trophyCount });
    if (!this.allDone && this.trophyCount === TROPHY_KINDS.length) { this.allDone = true; this.emit('allTrophies'); }
  }

  fillNest(n) {
    const is = islandById(n.island);
    n.mobs = n.kinds.map((kind) => {
      let x, z, tries = 0;
      do {
        const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * (is.r - 6);
        x = is.x + Math.cos(a) * d; z = is.z + Math.sin(a) * d; tries++;
      } while (tries < 40 && (groundAt(x, z).kind !== 'land' || this.blocked(x, z, 1) || LANDMARKS.some((l) => Math.hypot(l.door.x - x, l.door.z - z) < 8)));
      return this.spawnMob(kind, x, z, n);
    });
  }

  spawnMob(kind, x, z, nest) {
    const def = MOBS[kind];
    const m = {
      id: this.nextId++, kind, def, x, z, y: LAND_Y, r: def.r, face: Math.random() * 6.28,
      hp: def.hp, maxHp: def.hp, alive: true, deadT: 0, home: { x, z }, nest,
      state: 'idle', stateT: rand(0, 2), cd: rand(0.5, 1.5), hurtT: 0, vx: 0, vz: 0,
      walk: 0, moving: false, wanderT: rand(1, 4), wanderA: Math.random() * 6.28,
    };
    if (CRATERS.list.length && craterDepth(x, z) > 0) { m.alive = false; m.gone = true; }   // nothing lives in a crater
    this.mobs.push(m);
    return m;
  }

  // How far below normal the ground is where you stand: a pit the excavator
  // dug, or a crater (negative up on a crater's rim)
  dipAt(x, z) {
    const p = this.tunnels.pitDepthAt(x, z);
    if (!CRATERS.list.length) return p;
    const c = craterDepth(x, z);
    return p > 0 ? Math.max(p, c) : c;
  }

  blocked(x, z, r) {
    if (CRATERS.list.length && craterDepth(x, z) > 1) return false;   // nothing stands in a crater
    return this.solids.some((s) => (s.box ? Math.abs(x - s.x) < s.w / 2 + r && Math.abs(z - s.z) < s.d / 2 + r : Math.hypot(s.x - x, s.z - z) < s.r + r));
  }

  // ---------------------------------------------------------------- towns and quests
  buildTownsfolk() {
    let k = 0;
    for (const is of ISLANDS.filter((i) => i.town)) {
      const giverName = QUESTS.find((q) => q.town === is.id && q.giver).giver;
      this.npcs.push(this.newNpc(is.x, is.z + 3, is.id, giverName, true, k++));
      for (let i = 0; i < 5; i++) {
        const a = Math.random() * Math.PI * 2, d = rand(5, is.r * 0.4);
        this.npcs.push(this.newNpc(is.x + Math.cos(a) * d, is.z + Math.sin(a) * d, is.id, VILLAGER_NAMES[(k + i * 3) % VILLAGER_NAMES.length], false, k++));
      }
    }
    setupTraders(this.npcs);   // everyone but the quest givers trades (game/trade.js)
  }

  newNpc(x, z, town, name, giver, k) {
    const shirts = [0x3a7a4a, 0x8a5a2a, 0x4a5aa8, 0xa84a6a, 0x6a6a6a, 0xc8a040, 0x2a8a8a];
    return {
      id: this.nextId++, kind: 'villager', name, town, giver, x, z, y: LAND_Y, r: 0.38, home: { x, z },
      face: Math.PI / 2, alive: true, hp: 1, maxHp: 1, hurtT: 0, deadT: 0, moving: false, walk: 0, state: 'idle', stateT: 0,
      wanderT: rand(1, 4), wanderGo: false, wanderA: 0,
      look: { skin: [0xffdbac, 0xe0ac69, 0xc68642, 0x8d5524][k % 4], shirt: giver ? 0xd8a020 : shirts[k % shirts.length], pants: 0x3a3048, hair: [0x3a2210, 0x111111, 0xd8b040, 0x9a9a9a][(k * 3) % 4] },
    };
  }

  updateNpcs(dt) {
    for (const n of this.npcs) {
      if (n.heist) continue;   // shopkeepers, tellers and guards (game/heist.js)
      const h = this.nearestHero(n.x, n.z);
      n.wanderT -= dt;
      let move = 0, dir = n.wanderA;
      const near = !h.inJet && h.alive && Math.hypot(h.x - n.x, h.z - n.z) < 4;
      if (near) n.face = Math.atan2(h.z - n.z, h.x - n.x);                 // look at you
      else if (!n.giver && !n.stay) {
        if (n.wanderT <= 0) { n.wanderT = rand(2, 5); n.wanderA = Math.random() * 6.28; n.wanderGo = Math.random() < 0.6; }
        if (n.wanderGo) { move = 1.1; if (Math.hypot(n.x - n.home.x, n.z - n.home.z) > 7) dir = Math.atan2(n.home.z - n.z, n.home.x - n.x); n.face = dir; }
      } else if (n.giver) n.face = Math.PI / 2;
      const ox = n.x, oz = n.z;
      if (move) this.walkTo(n, n.x + Math.cos(dir) * move * dt, n.z + Math.sin(dir) * move * dt);
      n.moving = Math.hypot(n.x - ox, n.z - oz) > 0.002;
      n.walk += Math.hypot(n.x - ox, n.z - oz) * 2.2;
      // A marker for the HUD/scene: ! = a quest to give, ? = come back to finish
      if (n.giver) {
        const q = this.townQuest(n.town);
        n.mark = !q ? null : q.status === 'available' ? '!' : q.type === 'fetch' && this.carrying === q.id ? '?' : null;
      }
    }
  }

  townQuest(town) { return this.quests.find((q) => q.town === town && q.status !== 'done') || null; }
  get activeQuests() { return this.quests.filter((q) => q.status === 'active'); }

  talk(n) {
    if (n.biz && this.citizen) { this.citizen.talk(n); return; }   // a business owner (peacetime)
    if (n.heist && this.heist) { this.heist.talk(n); return; }     // shopkeeper, bank teller or guard
    // Townspeople trade: open the trade window (main.js pauses the world for it)
    if (n.trade && !n.giver) { n.face = Math.atan2(this.hero.z - n.z, this.hero.x - n.x); this.emit('tradeOpen', { npc: n, hero: this.hero }); return; }
    const say = (text) => this.emit('talk', { name: n.name, text, giver: n.giver });
    if (!n.giver) {
      const town = ISLANDS.find((i) => i.id === n.town);
      const q = this.townQuest(n.town);
      say(q && q.status === 'available' ? `Please, go and talk to ${this.giverName(n.town)} by the well. ${town.name} needs help!` : CHATTER[Math.floor(Math.random() * CHATTER.length)]);
      return;
    }
    const q = this.townQuest(n.town);
    if (!q) { say(this.warWon ? 'You won the war! Everyone is talking about you.' : 'Thank you, hero! Our town is safe. Other towns still need you.'); return; }
    if (q.status === 'available') { say(q.ask); this.startQuest(q, n); return; }
    if (q.type === 'fetch' && this.carrying === q.id) { this.carrying = null; this.completeQuest(q); return; }
    say(q.type === 'fetch' ? `Have you found my ${q.item}? Look on ${ISLANDS.find((i) => i.id === q.where).name}.` : `Hurry! ${q.ask}`);
  }

  giverName(town) { const g = this.npcs.find((n) => n.giver && n.town === town); return g ? g.name : 'the mayor'; }

  startQuest(q, giver) {
    q.status = 'active';
    q.mobs = [];
    const is = ISLANDS.find((i) => i.id === q.town);
    if (q.type === 'raid') {
      for (let i = 0; i < q.count; i++) {
        const a = -Math.PI / 2 + (i / q.count) * Math.PI * 2, d = is.r * 0.75;
        let x = is.x + Math.cos(a) * d, z = is.z + Math.sin(a) * d;
        if (this.blocked(x, z, 1)) { x = is.x + Math.cos(a) * d * 0.9; z = is.z + Math.sin(a) * d * 0.9; }
        const m = this.spawnMob('soldier', x, z, null);
        m.state = 'chase'; m.quest = q.id; m.leash = 60;
        q.mobs.push(m);
      }
    } else if (q.type === 'duel') {
      const m = this.spawnMob('duelist', giver.x + 7, giver.z + 4, null);
      Object.assign(m, { name: q.foe, hp: 140, maxHp: 140, quest: q.id, state: 'chase', leash: 60, boss: true });
      q.mobs.push(m);
      this.emit('challenge', { name: q.foe, mob: m });
    } else if (q.type === 'fetch') {
      const w = ISLANDS.find((i) => i.id === q.where);
      this.items.push({ id: this.nextId++, type: 'parcel', quest: q.id, name: q.item, x: w.x + w.r * 0.35, z: w.z + w.r * 0.2, t: 0, keep: true });
    } else if (q.type === 'liberate' && this.liberated[q.camp]) {
      this.completeQuest(q);
      return;
    }
    this.emit('questStart', { quest: q });
  }

  completeQuest(q) {
    if (q.status === 'done') return;
    q.status = 'done';
    const r = q.reward || {};
    if (r.gold) this.gold += r.gold;
    // Everyone on the team gets the reward
    for (const h of this.heroes) {
      if (r.maxHp) { h.maxHp += r.maxHp; h.hp = h.maxHp; }
      if (r.gear) this.giveGear(h, r.gear);
    }
    const giver = this.npcs.find((n) => n.giver && n.town === q.town);
    this.emit('questDone', { quest: q, name: giver ? giver.name : '', text: q.done, reward: r });
    if (CAMP_IDS.every((c) => this.liberated[c])) this.winWar();
  }

  winWar() {
    if (this.warWon) return;
    this.warWon = true;
    this.emit('warWon');
  }

  updateQuests() {
    for (const q of this.quests) {
      if (q.status !== 'active') continue;
      if ((q.type === 'raid' || q.type === 'duel') && q.mobs.every((m) => !m.alive)) this.completeQuest(q);
      if (q.type === 'liberate' && this.liberated[q.camp]) this.completeQuest(q);
    }
  }

  // Now and then a wandering swordsman walks up and challenges you.
  updateChallengers(dt) {
    const h = this.heroes.find((x) => x.alive && !x.inJet);
    if (this.demo || !h) return;
    const g = groundAt(h.x, h.z);
    // Not at home or in a town; anywhere else on land is fair game
    if (g.kind !== 'land' || Math.hypot(h.x, h.z) < 150 || (g.island && g.island.town) || this.mobs.some((m) => m.alive && m.challenger)) return;
    this.challengeT -= dt;
    if (this.challengeT > 0) return;
    this.challengeT = rand(80, 130);
    for (let tries = 0; tries < 20; tries++) {
      const a = Math.random() * Math.PI * 2;
      const x = h.x + Math.cos(a) * 13, z = h.z + Math.sin(a) * 13;
      if (groundAt(x, z).kind !== 'land' || this.blocked(x, z, 1)) continue;
      const n = this.challengesWon;
      const m = this.spawnMob('duelist', x, z, null);
      Object.assign(m, { name: CHALLENGERS[n % CHALLENGERS.length], hp: 80 + n * 20, maxHp: 80 + n * 20, challenger: true, state: 'chase', leash: 50 });
      this.emit('challenge', { name: m.name, mob: m });
      return;
    }
  }

  // Keep a walker on land and out of trees, hills and buildings. A long move
  // (a roll, a fast hero) goes in short steps so it can't jump into a wall.
  walkTo(e, nx, nz) {
    const dx = nx - e.x, dz = nz - e.z, n = Math.ceil(Math.hypot(dx, dz) / 0.2);
    if (n <= 1) { this.walkStep(e, nx, nz); return; }
    for (let i = 0; i < n; i++) this.walkStep(e, e.x + dx / n, e.z + dz / n);
  }
  walkStep(e, nx, nz) {
    const ok = (x, z) => groundAt(x, z).kind === 'land';
    const ox = e.x, oz = e.z;
    if (ok(nx, nz)) { e.x = nx; e.z = nz; } else if (ok(nx, e.z)) e.x = nx; else if (ok(e.x, nz)) e.z = nz;
    // The Ghost power (game/orbs.js): walls don't stop you (water still does)
    const ghost = e.kind === 'hero' && hasPower(e, 'ghost') && !e.under && !e.inBuilding;
    if (!ghost) for (const s of this.solids) {
      if (s.box) {
        // A wall: push back out the side you came from (so a thin wall can't
        // push you through to the far side), else the shorter way
        const px = s.w / 2 + e.r - Math.abs(e.x - s.x), pz = s.d / 2 + e.r - Math.abs(e.z - s.z);
        if (px > 0 && pz > 0) {
          const outX = Math.abs(ox - s.x) >= s.w / 2 + e.r - 0.01, outZ = Math.abs(oz - s.z) >= s.d / 2 + e.r - 0.01;
          const alongX = outX !== outZ ? outX : px < pz;
          if (alongX) e.x = s.x + Math.sign((outX ? ox : e.x) - s.x || 1) * (s.w / 2 + e.r);
          else e.z = s.z + Math.sign((outZ ? oz : e.z) - s.z || 1) * (s.d / 2 + e.r);
        }
        continue;
      }
      if (Math.abs(s.x - e.x) > s.r + e.r || Math.abs(s.z - e.z) > s.r + e.r) continue;
      const dx = e.x - s.x, dz = e.z - s.z, d = Math.hypot(dx, dz), min = s.r + e.r;
      if (d < min && d > 1e-6) { e.x = s.x + (dx / d) * min; e.z = s.z + (dz / d) * min; }
    }
    if (!ok(e.x, e.z)) { e.x = ox; e.z = oz; }   // pushed toward the water: stay put
  }

  // ---------------------------------------------------------------- update
  update(dt) {
    if (dt <= 0) return;
    dt = Math.min(dt, 0.05);
    this.time += dt;
    if (this.testMode) this.topUp();
    if (!this.demo) applyAddons(this);   // add-ons that are on (game/addons.js)
    // Each player in turn, with this.hero / this.jet pointing at theirs
    this.heroes.forEach((hero, i) => {
      if (hero.away) { hero.safeT = Math.max(hero.safeT, 0.5); return; }   // online: the host is off in a mini-game
      this.hero = hero;
      this.jet = this.jets[i];
      this.acting = hero;
      const s = this.demo ? {} : this.controls(hero);
      if (!this.demo) updateHunger(this, hero, s, dt);   // the food meter (game/hunger.js)
      if (!this.demo) updatePowers(this, hero, dt);       // power-orb timers (game/orbs.js)
      if (hero.inBuilding && this.citizen) this.citizen.updateInterior(hero, s, dt);   // inside a city building (game/citizen.js)
      else if (hero.under) this.tunnels.updateUnder(hero, s, dt);   // in your tunnels (game/tunnels.js)
      else if (hero.inRocket) this.updateRocketInterior(s, dt);
      else if (hero.inJet) this.flyJet(s, dt);
      else if (hero.inBoat) this.boats.sail(hero, s, dt);
      else if (hero.glide && hero.alive) updateGlide(this, hero, s, dt);   // flying on your elytra (game/elytra.js)
      else this.updateHero(s, dt);
      if (!hero.inJet && !hero.inRocket && this.jet.alive) this.parkedJet(dt);
      if (!this.jet.alive) {
        this.jet.deadT += dt;
        if (this.jet.deadT > RESPAWN_TIME) { this.jets[i] = this.jet = this.newJet(i); this.emit('jetBack', { hero }); }
      }
      this.acting = null;
    });
    this.hero = this.heroes[0];
    this.jet = this.jets[0];
    for (const m of this.mobs) this.updateMob(m, dt);
    this.updateDayNight(dt);
    this.mobs = this.mobs.filter((m) => !m.gone && (m.alive || m.deadT < 1.2));
    this.updateNests(dt);
    this.updateNpcs(dt);
    if (this.citizen) this.citizen.update(dt);   // peacetime: businesses and jobs (game/citizen.js)
    if (this.heist) this.heist.update(dt);   // grocery stores and banks (game/heist.js)
    this.updateQuests();
    this.updateChallengers(dt);
    this.updateShots(dt);
    this.updateBullets(dt);
    this.updateItems(dt);
    this.orbs.update(dt);   // collect power orbs, and keep a few near you (game/orbs.js)
    this.updateBombs(dt);
    this.updateSundials(dt);
    this.updateDoom(dt);
    this.updateMissiles(dt);
    if (this.war) this.war.update(dt);
    this.ranch.update(dt);
    this.mines.update(dt);
    if (!this.demo) this.smith.update(dt);
  }

  // First person: the right stick, arrow keys or mouse turn you and tilt your
  // view up and down. (2-player keyboard halves have no spare keys: their
  // left / right keys turn instead, like a tank.)
  lookAround(h, s, dt) {
    let lx = s.lookX || 0;
    if (s.tank) lx += s.moveX || 0;
    h.face = wrap(h.face + lx * LOOK_YAW * dt + (s.mouseDX || 0) * MOUSE_LOOK);
    h.pitch = clamp((h.pitch || 0) + (s.lookY || 0) * LOOK_PITCH * dt - (s.mouseDY || 0) * MOUSE_LOOK, -PITCH_MAX, PITCH_MAX);
  }

  // The left stick / WASD walk relative to where you're looking: up is
  // forward, sideways strafes. Returns a world-space { x, z } (length <= 1).
  walkDir(h, s) {
    const fwd = s.moveY || 0, side = s.tank ? 0 : (s.moveX || 0);
    const c = Math.cos(h.face), sn = Math.sin(h.face);
    let x = c * fwd - sn * side, z = sn * fwd + c * side;
    const m = Math.hypot(x, z);
    if (m > 1) { x /= m; z /= m; }
    return { x, z };
  }

  // Test mode (main.js, only on the computer the game runs on): never run out
  // of anything. Gold, arrows and ammo, health, bombs and missiles, boost,
  // and the jet's armor are all kept full.
  topUp() {
    this.gold = Math.max(this.gold, 99999);
    for (const h of this.heroes) {
      h.arrows = Math.max(h.arrows, 999);
      h.elytra = true; h.fireworks = Math.max(h.fireworks || 0, 64);
      if (h.alive) { h.hp = h.maxHp; h.hunger = HUNGER_MAX; h.safeT = Math.max(h.safeT, 0.2); }   // nothing can hurt you (or make you hungry)
    }
    for (const j of this.jets) {
      if (!j || !j.alive) continue;
      j.bombs = Math.max(j.bombs ?? 0, 8);
      if (j.ammo) for (const k of ARTY_IDS) j.ammo[k] = Math.max(j.ammo[k] ?? 0, ARTY[k].ammo);
      j.missileCD = Math.min(j.missileCD, 0.3);
      j.boost = 1;
      j.hp = 100;
    }
  }

  controls(h) {
    if (h.remote) return h.netIn || {};   // a friend playing online (net.js)
    if (h.idle) return {};               // online host in a menu: the world keeps going without you
    if (!this.input) return {};
    return h.slot == null ? this.input.state : this.input.players[h.slot] || {};
  }

  // ---------------------------------------------------------------- on foot
  updateHero(s, dt) {
    const h = this.hero;
    h.hurtT = Math.max(0, h.hurtT - dt);
    h.safeT = Math.max(0, h.safeT - dt);
    // Space / LT: take off with your elytra (game/elytra.js)
    const wing = !!s.block && !h.wingWas;
    h.wingWas = !!s.block;
    if (!h.alive) {
      if (h.glide) { h.glide = null; h.elev = -this.dipAt(h.x, h.z); }   // knocked out in the air: down you go
      h.deadT += dt;
      if (h.deadT > RESPAWN_TIME) this.respawnHero();
      return;
    }
    h.calmT += dt;
    if (h.calmT > REGEN_DELAY && h.hp < h.maxHp) h.hp = Math.min(h.maxHp, h.hp + REGEN * regenMul(this, h) * dt);   // not when you're hungry
    // Up a sniper tower: the scope is open, the stick aims, A shoots, Y / B climbs down
    if (h.tower) {
      h.snipeCD = (h.snipeCD || 0) - dt;
      h.scope.yaw = wrap(h.scope.yaw - ((s.moveX || 0) + (s.lookX || 0)) * 0.8 * dt - (s.mouseDX || 0) * MOUSE_LOOK * 0.3);
      h.scope.pitch = clamp(h.scope.pitch + ((s.moveY || 0) + (s.lookY || 0)) * 0.6 * dt - (s.mouseDY || 0) * MOUSE_LOOK * 0.3, -1.2, 0.3);
      h.moving = false;
      if ((s.jab || s.fireHeld) && h.snipeCD <= 0) {
        h.snipeCD = SNIPE_CD;
        const r = this.snipeFrom({ x: h.x, y: LAND_Y + h.elev + 1.5, z: h.z }, h.scope, h);
        if (r.kill && r.kill.zone && this.war) this.war.towerKill(h.tower);
      }
      if (wing && h.elytra) {   // jump off the tower and glide
        h.tower = null; h.face = Math.PI / 2 - h.scope.yaw; h.pitch = 0;
        startGlide(this, h, 0.3);
        return;
      }
      if (s.upper || s.cross) this.climbDown(h);
      return;
    }
    // Riding the deep drill's lift (game/ranch.js bigdrill)
    if (h.lift) { this.updateLift(h, s, dt); return; }
    // Down into (and back up out of) a pit the excavator dug
    if (!h.under && !h.inRocket && !h.inBoat) { const e = h.elev || 0; h.elev = e + (-this.dipAt(h.x, h.z) - e) * Math.min(1, 10 * dt); }
    h.attackCD -= dt; h.shootCD -= dt; h.rollCD -= dt;
    h.swingT = Math.max(0, h.swingT - dt);
    h.shootT = Math.max(0, h.shootT - dt);

    this.lookAround(h, s, dt);
    const wd = this.walkDir(h, s);
    let mx = wd.x, mz = wd.z;
    const mag = Math.hypot(mx, mz);
    // Building on your land: A places, B stops (instead of attacking and rolling)
    const building = this.ranch.handle(h, s);
    // RS / U: your powers (game/orbs.js, worldui.js openPowers)
    if (s.power && !building) this.emit('powersOpen', { hero: h });
    if (wing && !building && takeOff(this, h)) return;
    if (!building && s.cross && h.rollCD <= 0 && h.rollT <= 0) {
      // Dodge roll the way you're walking (forward if you're standing still)
      h.rollT = ROLL_TIME; h.rollCD = ROLL_CD;
      h.rollDir = mag > 0.15 ? Math.atan2(mz, mx) : h.face;
      this.emit('roll', { hero: h });
    }
    let speed = HERO_SPEED * rules.heroSpeed * (h.speedMul || 1) * (h.slowMul || 1);   // /speed (worldcmd.js); sneaking, heavy money bags (game/heist.js)
    if (hasPower(h, 'speed')) speed *= SPEED_MUL;   // Super Speed (game/orbs.js)
    if (h.swingT > 0) speed *= 0.5;
    if (h.rollT > 0) { h.rollT -= dt; mx = Math.cos(h.rollDir); mz = Math.sin(h.rollDir); speed = ROLL_SPEED; } else if (mag > 1) { mx /= mag; mz /= mag; }
    const ox = h.x, oz = h.z;
    this.walkTo(h, h.x + mx * speed * dt, h.z + mz * speed * dt);
    const moved = Math.hypot(h.x - ox, h.z - oz);
    h.moving = moved > 0.01;
    h.walk += moved * 2.2;

    if (h.rollT <= 0 && !building) {
      if ((s.fireHeld || s.jab) && h.attackCD <= 0) this.swing(h);
      // X by a tunnel hole warps (game/tunnels.js) instead of shooting
      if (s.hook && h.use && h.use.warp) this.tunnels.chooseWarp(h, h.use.warp.from);   // pick where to (worldui.js openWarp)
      else if (s.hook && h.shootCD <= 0) this.shoot(h);
    }

    // What Y would do here: get in the jet, or enter a landmark
    // Lowest priority: the shovel by your door, and digging down (game/tunnels.js)
    h.use = this.tunnels.surfaceUse(h);
    const j = this.jet;
    const verb = BOARD_VERB[j.craft] || 'Fly the jet';
    if (j.alive && j.landed && !j.under && Math.abs(j.speed) < 3 && Math.hypot(j.x - h.x, j.z - h.z) < USE_R + 1.5) {
      const parkedRocket = j.craft === 'rocket' && Math.abs(j.speed) < 0.75;
      h.use = { kind: parkedRocket ? 'rocketInterior' : 'jet', x: j.x, z: j.z,
        label: parkedRocket ? 'Explore the two-deck rocket' : this.heroes.length > 1 ? `${verb} (${h.name})` : verb };
    }
    // The Vehicle Garage: swap your vehicle for the next kind
    const gi = this.heroes.indexOf(h);
    if (this.garage && Math.hypot(this.garage.x - h.x, this.garage.z - h.z) < USE_R + 0.8) {
      const next = CRAFT_IDS[(CRAFT_IDS.indexOf(this.crafts[gi] || 'jet') + 1) % CRAFT_IDS.length];
      h.use = { kind: 'garage', x: this.garage.x, z: this.garage.z, label: `🔧 Vehicle Garage: swap your ${CRAFT[this.crafts[gi] || 'jet'].label} for a ${CRAFT[next].label}` };
    }
    for (const l of LANDMARKS) {
      if (Math.hypot(l.door.x - h.x, l.door.z - h.z) < USE_R) h.use = { kind: 'mission', landmark: l, x: l.door.x, z: l.door.z, label: `${l.icon} ${l.name}: ${l.goal}` };
    }
    let nearest = null, nd = 2.6;
    for (const n of this.npcs) { const d = Math.hypot(n.x - h.x, n.z - h.z); if (d < nd) { nd = d; nearest = n; } }
    if (nearest) h.use = { kind: 'talk', npc: nearest, x: nearest.x, z: nearest.z, label: nearest.trade && !nearest.giver ? `🤝 Trade with ${nearest.name}` : `Talk to ${nearest.name}` };
    // War-zone sniper towers
    if (this.war) {
      const t = this.war.towerNear(h.x, h.z);
      if (t) h.use = { kind: 'tower', tower: t, x: t.x, z: t.z, label: '🎯 Climb the sniper tower' };
    }
    // Your bed at home
    // (or one you built: game/ranch.js)
    const builtBed = this.ranch.things.find((t) => !t.under && t.type === 'bed' && Math.max(0, Math.abs(h.x - t.x) - t.w / 2) + Math.max(0, Math.abs(h.z - t.z) - t.d / 2) < 1.1);
    if (Math.hypot(HOME_BED.x - h.x, HOME_BED.z - h.z) < 1.7 || builtBed) {
      const b = builtBed || HOME_BED;
      h.use = { kind: 'sleep', x: b.x, z: b.z, label: this.isNight || this.sunHeight < 0.12 ? '🛏️ Sleep until morning' : '🛏️ Rest in bed' };
    }
    // Peacetime shop counters (game/citizen.js)
    if (this.citizen) this.citizen.use(h);
    const boat = this.boats.useNear(h);
    if (boat) h.use = boat;
    const smithUse = this.smith.useNear(h);
    if (smithUse) h.use = smithUse;
    // The deep drill's lift: down the shaft it bored
    const rig = this.ranch.things.find((t) => RANCH_BUILDS[t.type].deep && !t.under && (t.depth || 0) > 4 && Math.max(Math.abs(h.x - t.x), Math.abs(h.z - t.z)) < t.w / 2 + 1.4);
    if (rig) h.use = { kind: 'lift', rig, x: rig.x, z: rig.z, label: `🛗 Ride the lift down the shaft (${Math.round(rig.depth)} m deep)` };
    // The dungeon under each Red Army camp
    for (const id of CAMP_IDS) {
      const d = campDoor(id);
      if (this.liberated[id] || Math.hypot(d.x - h.x, d.z - h.z) > USE_R) continue;
      h.use = { kind: 'campDungeon', camp: id, level: CAMP_DUNGEONS[id], x: d.x, z: d.z, label: '💀 Go down into the dungeon: take what this army guards to defeat it' };
    }
    // The power dungeons: win the orb at the end, keep its power forever (game/orbs.js)
    for (const v of this.orbs.vaults) {
      if (Math.hypot(v.x - h.x, v.z - h.z) > USE_R) continue;
      const p = POWERS[v.kind], have = this.orbs.owned[v.kind];
      h.use = { kind: 'powerDungeon', vault: v, x: v.x, z: v.z,
        label: have ? `${p.icon} ${p.dungeon}: you have ${p.name} forever! Go in again for gems` : `${p.icon} Go into ${p.dungeon} (${TIER_NAME[p.tier].toLowerCase()}): beat it to get ${p.name} forever` };
    }
    // Grocery shelves, the checkout, and money bags in a bank vault (game/heist.js)
    const heistUse = this.heist && this.heist.use(h);
    // (by your tunnel's hole in a vault: whichever is closer, the bag or the ladder)
    if (heistUse && !(h.use && h.use.kind === 'tunnelDown' && Math.hypot(h.use.x - h.x, h.use.z - h.z) < Math.hypot(heistUse.x - h.x, heistUse.z - h.z))) h.use = heistUse;
    if (s.upper && h.use) {
      if (h.use.kind === 'sleep') this.sleep(h);
      else if (h.use.kind === 'citizen') this.citizen.act(h, h.use);
      else if (h.use.kind === 'heist') this.heist.act(h, h.use);
      else if (h.use.kind === 'campDungeon') this.emit('mission', { kind: 'dungeon', level: h.use.level, camp: h.use.camp });
      else if (h.use.kind === 'powerDungeon') this.emit('mission', { kind: 'dungeon', level: h.use.vault.level, power: h.use.vault.kind });
      else if (h.use.kind === 'smith') this.emit('smithOpen', { hero: h });
      else if (h.use.kind === 'tower') this.climbUp(h, h.use.tower);
      else if (h.use.kind === 'lift') this.rideLift(h, h.use.rig);
      else if (h.use.kind === 'talk') this.talk(h.use.npc);
      else if (h.use.kind === 'rocketInterior') this.enterRocketInterior();
      else if (h.use.kind === 'jet') this.board();
      else if (h.use.kind === 'boat') this.boats.board(h, h.use.boat);
      else if (h.use.kind === 'garage') this.swapCraft(gi);
      else if (h.use.kind === 'digDown' || h.use.kind === 'tunnelDown') this.tunnels.act(h, h.use);
      else this.emit('mission', { kind: h.use.landmark.kind, landmark: h.use.landmark });
    }

    // Chests open when you walk up to them
    for (const c of this.chests) {
      if (c.open || Math.hypot(c.x - h.x, c.z - h.z) > 1.5) continue;
      c.open = true;
      if (c.gear) this.giveGear(h, c.gear);
      const gold = c.gold ? Math.round(c.gold * rules.gold) : c.gold;
      if (gold) this.gold += gold;
      this.emit('chest', { chest: c, hero: h, gear: c.gear, gold });
    }
  }

  giveGear(h, gear) {
    if (gear === 'arrows') { h.arrows += 20; if (!h.ranged) h.ranged = 'bow'; return; }
    if (gear === 'elytra') { h.elytra = true; h.fireworks = (h.fireworks || 0) + CHEST_FIREWORKS; return; }
    if (RANGED[gear]) { h.ranged = gear; h.arrows += 15; } else h.melee = gear;
  }

  respawnHero() {
    const h = this.hero;
    if (h.inBoat) h.inBoat.rider = null;
    Object.assign(h, { under: false, glide: null, inBoat: null, tower: null, lift: null, scope: null, placing: null, elev: 0, x: SPAWN.x + h.index * 2, z: SPAWN.z + h.index, alive: true, hp: h.maxHp, hunger: Math.max(h.hunger ?? HUNGER_MAX, 50), deadT: 0, safeT: 2, rollT: 0, inJet: false, inRocket: false });
    this.emit('respawn', { hero: h });
  }

  autoAim(h, range, cone) {
    let best = null, bd = Infinity;
    for (const m of this.mobs) {
      if (!m.alive) continue;
      const dx = m.x - h.x, dz = m.z - h.z, d = Math.hypot(dx, dz);
      if (d > range) continue;
      const off = Math.abs(wrap(Math.atan2(dz, dx) - h.face));
      if (off > cone) continue;
      if (d + off * 3 < bd) { bd = d + off * 3; best = m; }
    }
    // First person: the hit goes toward the target, but your view stays put
    h.aim = best ? Math.atan2(best.z - h.z, best.x - h.x) : h.face;
    return best;
  }

  swing(h) {
    // Squaring up to a boxing champion: you put your weapon away and punch
    h.fistMode = this.mobs.some((m) => m.alive && m.boxer && Math.hypot(m.x - h.x, m.z - h.z) < 4);
    const w = MELEE[h.fistMode ? 'fists' : h.melee];
    h.combo = (h.combo + 1) % 3;
    const big = h.combo === 0;
    h.attackCD = w.cd * (big ? 1.3 : 1);
    h.swingT = Math.min(0.3, w.cd * 0.85);
    this.autoAim(h, w.reach + 1.5, 1.2);
    const strong = hasPower(h, 'strength');   // Super Strength (game/orbs.js)
    const dmg = w.dmg * (big ? 1.8 : 1) * (strong ? STRENGTH_MUL : 1);
    let hit = 0;
    for (const m of this.mobs) {
      if (!m.alive) continue;
      const dx = m.x - h.x, dz = m.z - h.z, d = Math.hypot(dx, dz) - m.r;
      if (d > w.reach) continue;
      if (w.arc < Math.PI * 2 && Math.abs(wrap(Math.atan2(dz, dx) - h.aim)) > w.arc / 2 + 0.2) continue;
      this.hurtMob(m, dmg, h, w.push * (big ? 1.5 : 1) * (strong ? STRENGTH_MUL : 1) + (strong ? STRENGTH_PUSH : 0));
      this.smith.onHit(h, m, dmg);   // a custom weapon's magic
      hit++;
    }
    hit += this.mines.swing(h, w.reach, big, h.fistMode ? 'fists' : h.melee);   // ore rocks (game/mine.js)
    this.emit('swing', { hero: h, weapon: h.fistMode ? 'fists' : h.melee, big, hit, strong });
  }

  shoot(h) {
    if (!h.ranged) { h.shootCD = 0.4; this.emit('nope', { why: 'bow' }); return; }
    const w = RANGED[h.ranged];
    // Out of arrows / rifle ammo: back to your sniper rifle (it never runs out).
    if (!w.infinite && h.arrows <= 0) { h.shootCD = 0.3; h.ranged = 'sniper'; this.emit('nope', { why: 'arrows' }); return; }
    if (!w.infinite) h.arrows--;
    h.shootCD = w.cd;
    h.shootT = 0.25;
    this.autoAim(h, w.aim || 18, 0.5);
    for (let i = 0; i < w.n; i++) {
      const a = h.aim + (w.n > 1 ? (i / (w.n - 1) - 0.5) * w.spread * 2 : 0);
      this.shots.push({ id: this.nextId++, kind: h.ranged === 'crossbow' ? 'bolt' : ['rifle', 'pistol', 'sniper'].includes(h.ranged) ? 'bullet' : 'arrow', from: 'hero', owner: h,
        x: h.x + Math.cos(a) * 0.5, z: h.z + Math.sin(a) * 0.5, vx: Math.cos(a) * w.speed, vz: Math.sin(a) * w.speed,
        dmg: w.dmg, pierce: w.pierce, hitIds: new Set(), life: 1.4 });
    }
    this.emit('shoot', { hero: h });
  }

  hurtMob(m, dmg, by, push = 0) {
    if (!m.alive) return;
    // A boxing champion only counts punches (fists), like the Boxing game
    if (m.boxer && !(by && by.kind === 'hero' && (by.melee === 'fists' || by.fistMode) && by.swingT > 0)) {
      if (!m.fistsT || this.time - m.fistsT > 2) { m.fistsT = this.time; this.emit('fistsOnly', { mob: m, hero: by && by.kind === 'hero' ? by : null }); }
      return;
    }
    // A swordsman on guard blocks most of a hit from the front
    if (m.def.duelist && m.state === 'guard' && by && Math.abs(wrap(Math.atan2(by.z - m.z, by.x - m.x) - m.face)) < 1.3) {
      dmg *= 0.25;
      this.emit('blocked', { mob: m, at: { x: m.x, z: m.z } });
    }
    if (by && by.kind === 'hero') dmg *= rules.heroDamage;
    dmg = Math.round(dmg);
    m.hp -= dmg;
    m.hurtT = 0.18;
    m.state = m.state === 'idle' ? 'chase' : m.state;   // you woke it up
    if (by) {
      if (by.dmgDealt != null) by.dmgDealt += dmg;
      const a = Math.atan2(m.z - by.z, m.x - by.x);
      m.vx += Math.cos(a) * push; m.vz += Math.sin(a) * push;
    }
    this.emit('hit', { target: m, dmg, by, at: { x: m.x, z: m.z } });
    if (m.hp <= 0) {
      m.alive = false; m.deadT = 0;
      if (by && by.kind === 'hero') by.kills++;
      const gold = Math.round((m.challenger ? 15 + this.challengesWon * 5 : m.kind === 'duelist' ? 10 : m.kind === 'soldier' ? 2 : 1) * rules.gold);
      this.gold += gold;
      if (m.challenger) { this.challengesWon++; this.emit('challengeWon', { name: m.name, gold }); }
      if (Math.random() < 0.3) this.items.push({ id: this.nextId++, type: 'food', x: m.x, z: m.z, t: 0 });
      else if (this.heroes.some((h) => h.ranged) && Math.random() < (m.kind === 'soldier' ? 0.6 : 0.35)) this.items.push({ id: this.nextId++, type: 'arrows', n: 6, x: m.x, z: m.z, t: 0 });
      this.emit('kill', { mob: m, by });
    }
  }

  hurtHero(dmg, from, h = this.hero) {
    if (!h.alive || h.inJet || h.rollT > 0 || h.safeT > 0 || h.god) return false;   // h.god: /god (worldcmd.js)
    if (from) {
      if (h.glide) return false;                  // up in the air on your elytra: nothing reaches you
      dmg = Math.round(dmg * rules.monsterDamage);   // add-ons (game/addons.js)
      if (dmg <= 0) return false;
    }
    if (hasPower(h, 'shield')) {   // the Shield power (game/orbs.js)
      if (!h.shieldT || this.time - h.shieldT > 0.3) { h.shieldT = this.time; this.emit('shieldHit', { hero: h, at: { x: h.x, z: h.z } }); }
      return false;
    }
    h.hp -= dmg; h.hurtT = 0.3; h.safeT = 0.45; h.calmT = 0;
    if (from) { const a = Math.atan2(h.z - from.z, h.x - from.x); this.walkTo(h, h.x + Math.cos(a) * 0.35, h.z + Math.sin(a) * 0.35); }
    this.emit('heroHit', { hero: h, dmg, at: { x: h.x, z: h.z } });
    if (h.hp <= 0) { h.hp = 0; h.alive = false; h.deadT = 0; this.emit('heroDown', { hero: h }); }
    return true;
  }

  // ---------------------------------------------------------------- monsters
  updateMob(m, dt) {
    if (m.zone) return;            // Red Army soldiers in a war zone: warzones.js runs them
    if (!m.alive) { m.deadT += dt; return; }
    if (m.frozenT > 0) { m.moving = false; return; }   // Freeze Blast (game/orbs.js)
    const def = m.def, h = this.nearestHero(m.x, m.z);
    m.hurtT = Math.max(0, m.hurtT - dt);
    m.stateT += dt; m.cd -= dt;
    // Knockback
    if (m.vx || m.vz) { this.walkTo(m, m.x + m.vx * dt, m.z + m.vz * dt); const fr = Math.exp(-8 * dt); m.vx *= fr; m.vz *= fr; if (Math.abs(m.vx) + Math.abs(m.vz) < 0.05) m.vx = m.vz = 0; }
    // (The land is all joined up now: anyone on foot nearby counts.)
    const sameIsland = !h.inJet && !h.glide && h.alive && !hasPower(h, 'invisible') && groundAt(h.x, h.z).kind === 'land';
    const d = Math.hypot(h.x - m.x, h.z - m.z);
    const toward = Math.atan2(h.z - m.z, h.x - m.x);
    let move = 0, dir = toward;
    // Asleep / wandering until you come close; give up if you run far off
    if (m.state === 'idle') {
      m.wanderT -= dt;
      if (m.wanderT <= 0) { m.wanderT = rand(2, 5); m.wanderA = Math.random() * 6.28; m.wanderGo = Math.random() < 0.6; }
      if (m.wanderGo) { move = 0.35; dir = m.wanderA; if (Math.hypot(m.x - m.home.x, m.z - m.home.z) > 8) dir = Math.atan2(m.home.z - m.z, m.home.x - m.x); }
      m.face = dir;
      if (sameIsland && d < 13) m.state = 'chase';
    } else if (!sameIsland || d > (m.leash || 26)) {
      m.state = 'idle';
    } else if (m.def.duelist) {
      ({ move, dir } = this.duelAI(m, d, toward, dt, h));
    } else {
      switch (m.state) {
        case 'chase':
          m.face = toward;
          if (def.ranged) {
            if (d < 3) { move = 0.55; dir = toward + Math.PI; } else if (d > def.reach) move = 1;
            else if (m.cd <= 0) { m.state = 'windup'; m.stateT = 0; } else { move = 0.4; dir = toward + Math.PI / 2 * (m.id % 2 ? 1 : -1); }
          } else if (d - h.r - m.r < (def.lunge ? def.reach : def.reach - 0.3) && m.cd <= 0) {
            m.state = 'windup'; m.stateT = 0;
          } else move = 1;
          break;
        case 'windup':
          m.face = toward;
          if (m.stateT >= def.windup) {
            if (def.ranged) {
              this.shots.push({ id: this.nextId++, kind: m.kind === 'soldier' ? 'bullet' : 'arrow', from: 'mob', owner: m, x: m.x, z: m.z,
                vx: Math.cos(m.face) * (m.kind === 'soldier' ? 20 : 13), vz: Math.sin(m.face) * (m.kind === 'soldier' ? 20 : 13), dmg: def.dmg, life: 1.2, hitIds: new Set() });
              this.emit('mobShoot', { mob: m });
              m.cd = def.cd; m.state = 'chase'; m.stateT = 0;
            } else if (def.lunge) {
              m.state = 'lunge'; m.stateT = 0; m.lungeHit = false;
            } else {
              if (h.alive && d - h.r - m.r < def.reach && Math.abs(wrap(toward - m.face)) < 1.1) this.hurtHero(def.dmg, m);
              this.emit('mobSwing', { mob: m });
              m.cd = def.cd; m.state = 'recover'; m.stateT = 0;
            }
          }
          break;
        case 'lunge':
          this.walkTo(m, m.x + Math.cos(m.face) * 10 * dt, m.z + Math.sin(m.face) * 10 * dt);
          if (!m.lungeHit && Math.hypot(h.x - m.x, h.z - m.z) < h.r + m.r + 0.15 && this.hurtHero(def.dmg, m)) m.lungeHit = true;
          if (m.stateT > 0.35) { m.cd = def.cd; m.state = 'recover'; m.stateT = 0; }
          break;
        case 'recover':
          if (m.stateT > 0.45) { m.state = 'chase'; m.stateT = 0; }
          break;
        default: m.state = 'chase';
      }
    }
    if (move > 0) {
      const sp = def.speed * rules.monsterSpeed * move * (m.hurtT > 0 ? 0.4 : 1);
      const ox = m.x, oz = m.z;
      this.walkTo(m, m.x + Math.cos(dir) * sp * dt, m.z + Math.sin(dir) * sp * dt);
      m.walk += Math.hypot(m.x - ox, m.z - oz) * 2.2;
    }
    m.moving = move > 0;
    // Bump into the hero instead of standing inside them
    if (h.alive && !h.inJet && !h.glide && d < h.r + m.r && d > 1e-6) { m.x = h.x - Math.cos(toward) * (h.r + m.r); m.z = h.z - Math.sin(toward) * (h.r + m.r); }
  }

  // Sword fighters close in, strike after a short wind-up, and raise their guard
  // when you swing at them.
  duelAI(m, d, toward, dt, h) {
    const def = m.def;
    let move = 0, dir = toward;
    m.face = toward;
    m.guardCD = (m.guardCD || 0) - dt;
    switch (m.state) {
      case 'chase':
        if (h.swingT > 0 && d < 2.6 && m.guardCD <= 0 && Math.random() < 0.45) { m.state = 'guard'; m.stateT = 0; m.guardCD = 2.2; break; }
        if (d < def.reach + h.r && m.cd <= 0) { m.state = 'windup'; m.stateT = 0; this.emit('duelWindup', { mob: m }); } else if (d > 1.3) move = 1; else { move = 0.5; dir = toward + Math.PI / 2 * (m.id % 2 ? 1 : -1); }
        break;
      case 'guard':
        move = 0.35; dir = toward + Math.PI;     // step back behind the guard
        if (m.stateT > 0.8) { m.state = 'chase'; m.stateT = 0; m.cd = Math.min(m.cd, 0.2); }
        break;
      case 'windup':
        if (m.stateT >= def.windup) {
          if (h.alive && d < def.reach + h.r + 0.3) this.hurtHero(def.dmg + (m.boss ? 3 : 0), m, h);
          this.emit('mobSwing', { mob: m });
          m.cd = def.cd * (0.8 + Math.random() * 0.5); m.state = 'recover'; m.stateT = 0;
        }
        break;
      case 'recover':
        if (m.stateT > 0.4) { m.state = 'chase'; m.stateT = 0; }
        break;
      default: m.state = 'chase';
    }
    return { move, dir };
  }

  // A nest's monsters come back once they're all gone and you're elsewhere.
  // A camp's soldiers don't: beat them all and the camp is free.
  // ---------------------------------------------------------------- day and night
  // How high the sun is: 1 at noon, 0 at sunrise / sunset, -1 at midnight.
  get sunHeight() { return Math.sin(2 * Math.PI * (this.clock - 0.25)); }
  // 0 (dark night) .. 1 (full day), with a short dusk and dawn.
  get daylight() { return clamp((this.sunHeight + 0.15) / 0.45, 0, 1); }
  get isNight() { return this.sunHeight < -0.05; }

  updateDayNight(dt) {
    const wasNight = this.lastNight ?? this.isNight;
    this.clock += dt / DAY_LENGTH;
    if (this.clock >= 1) { this.clock -= 1; this.dayCount = (this.dayCount || 0) + 1; }   // a new day (traders' deals change)
    if (this.isNight !== wasNight) this.emit(this.isNight ? 'nightfall' : 'daybreak');
    this.lastNight = this.isNight;
    if (this.demo) return;
    this.roamT -= dt;
    if (this.roamT > 0) return;
    this.roamT = (this.isNight ? rand(1.2, 2.5) : rand(3, 6)) / Math.max(1, rules.monsterCount);
    const cap = Math.round((this.isNight ? ROAM_CAP.night : ROAM_CAP.day) * rules.monsterCount);
    const pos = (h) => (h.inJet ? this.jets[h.index] : h);
    const people = this.heroes.filter((h) => h.alive);
    // Wander off: far from everyone, or a night monster still out after
    // daybreak that isn't chasing anyone.
    for (const m of this.mobs) {
      if (!m.roamer || !m.alive) continue;
      const d = Math.min(...people.map((h) => Math.hypot(pos(h).x - m.x, pos(h).z - m.z)), Infinity);
      if (!rules.monsterCount || d > ROAM_GONE || (!this.isNight && m.night && d > 30 && m.state === 'idle')) m.gone = true;
    }
    // New ones turn up around whoever is on foot (not while flying, and not
    // in towns or at home).
    for (const h of people) {
      if (h.inJet || h.glide) continue;
      const near = this.mobs.filter((m) => m.roamer && m.alive && !m.gone && Math.hypot(m.x - h.x, m.z - h.z) < ROAM_FAR + 20).length;
      if (near >= cap) continue;
      for (let tries = 0; tries < 12; tries++) {
        const a = Math.random() * Math.PI * 2, d = rand(ROAM_NEAR, ROAM_FAR);
        const x = h.x + Math.cos(a) * d, z = h.z + Math.sin(a) * d;
        const g = groundAt(x, z);
        if (g.kind !== 'land' || (g.island && g.island.town) || this.blocked(x, z, 1)) continue;
        if (Math.hypot(x - HOME.x, z - HOME.z) < 45) continue;
        if (this.heroes.some((o) => o.alive && Math.hypot(o.x - x, o.z - z) < ROAM_NEAR - 4)) continue;
        const kinds = this.isNight ? ROAM_NIGHT : ROAM_DAY;
        const m = this.spawnMob(kinds[Math.floor(Math.random() * kinds.length)], x, z, null);
        m.roamer = true;
        m.night = this.isNight;
        break;
      }
    }
  }

  // Lie down in a bed. At night (or in the evening) you sleep until morning:
  // everyone wakes up healed and the night monsters have wandered off. By day
  // you just rest a little. Not while monsters are after you.
  sleep(h) {
    const danger = !h.under && this.mobs.some((m) => m.alive && m.state !== 'idle' && Math.hypot(m.x - h.x, m.z - h.z) < 14);
    if (danger) { this.emit('nope', { why: 'sleepDanger', hero: h }); return; }
    if (this.isNight || this.sunHeight < 0.12) {
      if (this.clock > WAKE_CLOCK) this.dayCount = (this.dayCount || 0) + 1;   // slept past midnight
      this.clock = WAKE_CLOCK;
      this.lastNight = false;
      for (const x of this.heroes) if (x.alive) { x.hp = x.maxHp; if (!this.noHunger) x.hunger = Math.max(5, (x.hunger ?? HUNGER_MAX) - SLEEP_COST); }   // you wake up hungry
      for (const m of this.mobs) if (m.roamer && m.night) m.gone = true;
      this.roamT = 4;
      this.emit('slept', { hero: h, night: true });
    } else {
      h.hp = Math.min(h.maxHp, h.hp + REST_HEAL);
      this.emit('slept', { hero: h, night: false });
    }
  }

  updateNests(dt) {
    for (const n of this.nests) {
      if (n.mobs.some((m) => m.alive)) { n.deadT = 0; continue; }
      // A freed camp stays empty; an unbeaten one refills like any nest
      if (n.camp && this.liberated[n.island]) continue;
      n.deadT += dt;
      const watched = this.heroes.some((h) => !h.inJet && (groundAt(h.x, h.z).island || {}).id === n.island);
      if (n.deadT > MOB_RESPAWN && !watched) { n.deadT = 0; this.fillNest(n); }
    }
  }

  updateShots(dt) {
    for (const s of this.shots) {
      s.life -= dt;
      for (let k = 0; k < 3 && s.life > 0; k++) {
        s.x += s.vx * dt / 3; s.z += s.vz * dt / 3;
        if (this.solids.some((o) => Math.hypot(o.x - s.x, o.z - s.z) < o.r)) { s.life = 0; this.emit('shotWall', { shot: s }); break; }
        if (s.from === 'hero') {
          for (const m of this.mobs) {
            if (!m.alive || s.hitIds.has(m.id) || Math.hypot(m.x - s.x, m.z - s.z) > m.r + 0.25) continue;
            s.hitIds.add(m.id);
            this.hurtMob(m, s.dmg, s.owner, 2);
            if (!s.pierce) { s.life = 0; break; }
          }
        } else {
          for (const h of this.heroes) {
            if (!h.alive || h.inJet || s.hitIds.has(h.id) || Math.hypot(h.x - s.x, h.z - s.z) > h.r + 0.2) continue;
            s.hitIds.add(h.id);
            if (this.hurtHero(s.dmg, s, h)) { s.life = 0; break; }
          }
        }
      }
    }
    this.shots = this.shots.filter((s) => s.life > 0);
  }

  updateItems(dt) {
    for (const it of this.items) {
      it.t += dt;
      if (it.t > 30 && !it.keep) it.taken = true;
      const h = this.nearestHero(it.x, it.z);
      if (!h.alive || h.inJet || h.glide || it.t < 0.4 || Math.hypot(it.x - h.x, it.z - h.z) > 0.9) continue;
      if (it.type === 'food') { if (h.hp >= h.maxHp && (h.hunger ?? HUNGER_MAX) > HUNGER_MAX - 5) continue; h.hp = Math.min(h.maxHp, h.hp + 25); feed(this, h, PICKUP_FILL); }
      if (it.type === 'arrows') h.arrows += it.n;
      if (it.type === 'parcel') this.carrying = it.quest;
      it.taken = true;
      this.emit('collect', { item: it, hero: h });
    }
    this.items = this.items.filter((it) => !it.taken);
  }

  // ---------------------------------------------------------------- the jet
  board() {
    const h = this.hero, j = this.jet;
    h.placing = null;
    h.inRocket = false;
    h.inJet = true;
    h.x = j.x; h.z = j.z;
    j.engineOn = true;
    this.emit('board');
  }

  enterRocketInterior() {
    const h = this.hero, j = this.jet;
    h.inRocket = true;
    h.inJet = true;
    h.rocketDeck = 0;
    h.rocketX = 0;
    h.rocketZ = -1.45;
    h.elev = 0;
    h.face = Math.atan2(Math.cos(j.yaw), Math.sin(j.yaw));   // toward the nose
    h.pitch = 0;
    h.scope = null;
    h.tower = null;
    h.moving = false;
    // Parked: the engines stop. Hovering in the air: they keep it there (the
    // rocket isn't moved while you're in the cabin) and it's still hovering
    // when you take the pilot seat again.
    h.rocketAir = !j.landed;
    if (j.landed) { j.engineOn = false; j.spool = 0; }
    else { h.rocketDeck = 1; h.rocketX = 0; h.rocketZ = 1.2; j.hold = true; }
    this.placeRocketHero(h, j);
    this.emit('rocketEnter', { hero: h, air: h.rocketAir });
  }

  placeRocketHero(h, j) {
    const c = Math.cos(j.yaw), s = Math.sin(j.yaw);
    h.x = j.x + c * h.rocketX + s * h.rocketZ;
    h.z = j.z - s * h.rocketX + c * h.rocketZ;
    // Height above the ground: the rocket's own height (it may be hovering
    // high up) plus the deck you're on.
    const base = Math.max(0, j.y - LAND_Y - CRAFT[j.craft].gear);
    h.elev = base + h.rocketDeck * ROCKET_DECK_HEIGHT;
  }

  updateRocketInterior(s, dt) {
    const h = this.hero, j = this.jet;
    this.lookAround(h, s, dt);
    const wd = this.walkDir(h, s);
    const ox = h.rocketX, oz = h.rocketZ;
    if (Math.hypot(wd.x, wd.z) > 0.15) {
      // World direction -> the rocket's own frame (see placeRocketHero)
      const c = Math.cos(j.yaw), sn = Math.sin(j.yaw);
      const lx = c * wd.x - sn * wd.z, lz = sn * wd.x + c * wd.z;
      h.rocketX = clamp(h.rocketX + lx * 3.5 * dt, -ROCKET_ROOM_X, ROCKET_ROOM_X);
      h.rocketZ = clamp(h.rocketZ + lz * 3.5 * dt, -ROCKET_ROOM_Z, ROCKET_ROOM_Z);
    }
    const moved = Math.hypot(h.rocketX - ox, h.rocketZ - oz);
    h.moving = moved > 0.01;
    h.walk += moved * 2.2;
    this.placeRocketHero(h, j);

    h.use = null;
    if (Math.hypot(h.rocketX - 1.55, h.rocketZ) < 0.85) {
      h.use = { kind: 'rocketLadder', x: h.x, z: h.z,
        label: h.rocketDeck ? 'Climb down to the lower deck' : 'Climb up to the upper deck' };
    } else if (h.rocketDeck === 0 && Math.hypot(h.rocketX - ROCKET_BUNK.x, h.rocketZ - ROCKET_BUNK.z) < 0.9) {
      h.use = { kind: 'sleep', x: h.x, z: h.z, label: this.isNight || this.sunHeight < 0.12 ? '🛏️ Sleep in the bunk until morning' : '🛏️ Rest in the bunk' };
    } else if (h.rocketDeck === 0 && h.rocketZ < -1.9 && Math.abs(h.rocketX) < 1.1) {
      h.use = j.landed ? { kind: 'rocketExit', x: h.x, z: h.z, label: 'Exit through the lower hatch' }
        : { kind: 'hatchShut', x: h.x, z: h.z, label: '🔒 The hatch stays shut in the air: land first' };
    } else if (h.rocketDeck === 1 && h.rocketZ > 1.8 && Math.abs(h.rocketX) < 1.1) {
      h.use = { kind: 'rocketCockpit', x: h.x, z: h.z, label: 'Take the pilot seat' };
    }
    if (!s.upper || !h.use) return;
    if (h.use.kind === 'rocketLadder') h.rocketDeck = 1 - h.rocketDeck;
    else if (h.use.kind === 'sleep') this.sleep(h);
    else if (h.use.kind === 'hatchShut') this.emit('nope', { why: 'hatch', hero: h });
    else if (h.use.kind === 'rocketExit') {
      const c = Math.cos(j.yaw), sn = Math.sin(j.yaw);
      h.x = j.x - c * 3.2;
      h.z = j.z + sn * 3.2;
      h.inRocket = false;
      h.inJet = false;
      h.elev = 0;
      h.use = null;
      h.face = Math.atan2(sn, -c);   // looking away from the rocket
      h.pitch = 0;
      this.emit('rocketExit', { hero: h });
    } else if (h.use.kind === 'rocketCockpit') this.board();
  }

  getOut() {
    const h = this.hero, j = this.jet;
    if (j.roof && this.citizen && this.citizen.roofLanding(h, j)) return;   // parked on a rooftop
    if (j.under) { this.tunnels.exitExcavator(h, j); return; }              // the excavator, down in the tunnels
    // Step out beside the left wing (or wherever there's ground)
    const side = j.yaw + Math.PI / 2;
    const spots = [[Math.sin(side) * 3.5, Math.cos(side) * 3.5], [-Math.sin(side) * 3.5, -Math.cos(side) * 3.5], [-Math.sin(j.yaw) * 5, -Math.cos(j.yaw) * 5], [0, 0]];
    const [dx, dz] = spots.find(([a, b]) => groundAt(j.x + a, j.z + b).kind === 'land' && !this.blocked(j.x + a, j.z + b, h.r)) || [0, 0];
    h.x = j.x + dx; h.z = j.z + dz;
    h.inRocket = false;
    h.inJet = false;
    j.scope = null;
    h.face = Math.atan2(dz, dx);
    h.pitch = 0;
    j.engineOn = false;
    this.emit('getOut');
  }

  parkedJet(dt) {
    const j = this.jet;
    j.spool = Math.max(0, j.spool - SPOOL_DOWN * dt);
    j.speed = Math.max(0, j.speed - 10 * dt);
    j.boost = Math.min(1, j.boost + 0.2 * dt);
  }

  flyJet(s, dt) {
    const j = this.jet, h = this.hero;
    if (!j.alive) return;
    h.x = j.x; h.z = j.z;
    j.gunCD -= dt;
    j.breathT = Math.max(0, (j.breathT || 0) - dt);
    if (s.upper) {
      if (j.landed && Math.abs(j.speed) < 4) { this.getOut(); return; }
      // Hovering in the rocket (LB / RB): leave the pilot seat and walk around the cabin
      if (!j.landed && j.craft === 'rocket' && j.hold && Math.abs(j.speed) < 3) { this.enterRocketInterior(); return; }
      j.engineOn = !j.engineOn;
      this.emit('engine', { on: j.engineOn });
    }
    // Pulling back on the ground starts the engines by themselves
    if (j.landed && (s.moveY || 0) > 0.2 && !j.engineOn) { j.engineOn = true; this.emit('engine', { on: true }); }
    j.spool = clamp(j.spool + (j.engineOn ? SPOOL_UP : -SPOOL_DOWN) * dt, 0, 1);
    const C = CRAFT[j.craft];
    // LB / RB (Q / E): stop. In the air every vehicle hovers in place (even
    // jets and rockets), on the ground it brakes. Press again to go on.
    if (s.slipL || s.slipR) {
      j.hold = !j.hold;
      if (!j.hold) j.graceT = 3;          // time to speed back up before a stall
      this.emit('hold', { on: j.hold, hero: h, air: !j.landed });
    }
    j.graceT = Math.max(0, (j.graceT || 0) - dt);
    if (j.hold && j.landed) s = { ...s, moveY: C.hover ? s.moveY : 0, block: false };
    j.bombCD = (j.bombCD || 0) - dt;
    j.missileCD = Math.max(0, j.missileCD - dt);
    j.snipeCD = (j.snipeCD || 0) - dt;
    // The excavator's arm: the bucket bites into the ground partway through a scoop
    if (j.scoopT > 0) {
      j.scoopT = Math.max(0, j.scoopT - dt);
      if (j.scoopDue && j.scoopT <= SCOOP_T / 2) { j.scoopDue = false; this.tunnels.scoopHit(h, j); }
    }
    if (j.bombs == null) j.bombs = BOMBS;
    // Bombs reload while you're on the ground
    if (j.landed && j.bombs < BOMBS) { j.reloadT = (j.reloadT || 0) + dt; if (j.reloadT > 1.2) { j.reloadT = 0; j.bombs++; } }
    // Artillery: the rest reload on the ground too
    if (!j.ammo) j.ammo = Object.fromEntries(ARTY_IDS.map((k) => [k, ARTY[k].ammo]));
    j.ammo.bomb = j.bombs;
    if (j.landed) for (const k of ARTY_IDS) {
      if (k === 'bomb' || j.ammo[k] >= ARTY[k].ammo) continue;
      j.artyT = j.artyT || {};
      j.artyT[k] = (j.artyT[k] || 0) + dt;
      if (j.artyT[k] > ARTY[k].reload) { j.artyT[k] = 0; j.ammo[k]++; }
    }
    const kit = artyFor(j.craft);
    if (!kit.includes(j.arty)) j.arty = kit.includes('bomb') ? 'bomb' : kit[0];
    // View / C: the next heavy weapon
    if (s.camToggle && !C.digger) {
      j.arty = kit[(kit.indexOf(j.arty) + 1) % kit.length];
      this.emit('artyPick', { hero: h, arty: j.arty });
    }
    // Sniper scope: B opens and closes it. While it's open the vehicle holds
    // steady (hovering ones stop, jets fly level), the stick aims, A shoots.
    if (s.cross) {
      j.scope = j.scope ? null : { yaw: j.yaw, pitch: j.landed ? -0.05 : -0.45 };
      this.emit('scope', { on: !!j.scope, hero: h });
    }
    if (j.scope) {
      j.scope.yaw = wrap(j.scope.yaw - (s.moveX || 0) * 0.8 * dt);
      j.scope.pitch = clamp(j.scope.pitch + (s.moveY || 0) * 0.6 * dt, -1.35, 0.35);
      if ((s.jab || s.fireHeld) && j.snipeCD <= 0) this.snipe();
      const steady = { moveX: 0, moveY: 0, block: false };
      if (C.hover && !j.landed) j.speed = Math.max(0, j.speed - 30 * dt);
      if (j.landed) this.jetGround(steady, dt); else this.jetAir(steady, dt, true);
      return;
    }
    if (s.hook && !C.digger && j.bombCD <= 0 && (!j.landed || !ARTY[j.arty].air)) this.fireArty();
    if (s.power && !j.landed && !C.ground && j.missileCD <= 0) this.fireMissile();
    if (s.power && C.mech && !(j.jumpY > 0) && !(j.jumpCD > 0)) this.mechJump(j);
    if (C.digger) {
      if (s.fireHeld || s.jab) this.tunnels.scoop(h, j);
      if (s.hook && Math.abs(j.speed) < 3 && !(j.scoopT > 0)) this.tunnels.excavatorDownUp(h, j);   // X / L: down into the tunnels, or back up
      if (s.power && Math.abs(j.speed) < 3 && !(j.scoopT > 0)) this.tunnels.chooseWarp(h, this.tunnels.excavatorSpot(j));   // RS / U: warp to a tunnel exit
    }
    else if (s.fireHeld && j.gunCD <= 0 && (!j.landed || C.ground || C.dragon)) this.fireGun();   // (a dragon breathes fire on the ground too)
    if (j.landed) this.jetGround(s, dt); else this.jetAir(s, dt);
  }

  // ---------------------------------------------------------------- bombs and the scope
  missileTarget(j) {
    const f = forwardOf(j.yaw, j.pitch);
    let best = null, bestScore = Infinity;
    for (const plane of this.war?.planes || []) {
      if (!plane.alive) continue;
      const dx = plane.x - j.x, dy = plane.y - j.y, dz = plane.z - j.z;
      const distance = Math.hypot(dx, dy, dz);
      if (distance < 1 || distance > 260) continue;
      const angle = Math.acos(clamp((dx * f.x + dy * f.y + dz * f.z) / distance, -1, 1));
      if (angle > 0.55) continue;
      const score = angle * 3 + distance / 260;
      if (score < bestScore) { bestScore = score; best = plane; }
    }
    return best;
  }

  fireMissile() {
    const j = this.jet, f = forwardOf(j.yaw, j.pitch), target = this.missileTarget(j);
    j.missileCD = MISSILE_CD;
    this.missiles.push({ id: this.nextId++, owner: this.hero, target, life: MISSILE_LIFE,
      pos: { x: j.x + f.x * 3, y: j.y - 0.8, z: j.z + f.z * 3 },
      dir: { ...f }, speed: Math.max(j.speed + 10, 50) });
    this.emit('missile', { hero: this.hero, target });
  }

  updateMissiles(dt) {
    const keep = [];
    for (const missile of this.missiles) {
      missile.life -= dt;
      const target = missile.target;
      if (target && target.alive && this.war?.planes.includes(target)) {
        const dx = target.x - missile.pos.x, dy = target.y - missile.pos.y, dz = target.z - missile.pos.z;
        const distance = Math.hypot(dx, dy, dz) || 1;
        const want = { x: dx / distance, y: dy / distance, z: dz / distance };
        const angle = Math.acos(clamp(want.x * missile.dir.x + want.y * missile.dir.y + want.z * missile.dir.z, -1, 1));
        const turn = angle > 0.0001 ? Math.min(1, MISSILE_TURN * dt / angle) : 1;
        missile.dir.x += (want.x - missile.dir.x) * turn;
        missile.dir.y += (want.y - missile.dir.y) * turn;
        missile.dir.z += (want.z - missile.dir.z) * turn;
        const length = Math.hypot(missile.dir.x, missile.dir.y, missile.dir.z) || 1;
        missile.dir.x /= length; missile.dir.y /= length; missile.dir.z /= length;
      } else missile.target = null;
      missile.speed = Math.min(MISSILE_SPEED, missile.speed + 40 * dt);
      const old = { ...missile.pos };
      missile.pos.x += missile.dir.x * missile.speed * dt;
      missile.pos.y += missile.dir.y * missile.speed * dt;
      missile.pos.z += missile.dir.z * missile.speed * dt;
      let hit = null;
      for (const plane of this.war?.planes || []) {
        if (!plane.alive) continue;
        const dx = missile.pos.x - old.x, dy = missile.pos.y - old.y, dz = missile.pos.z - old.z;
        const length2 = dx * dx + dy * dy + dz * dz;
        const t = length2 ? clamp(((plane.x - old.x) * dx + (plane.y - old.y) * dy + (plane.z - old.z) * dz) / length2, 0, 1) : 0;
        if (Math.hypot(plane.x - old.x - dx * t, plane.y - old.y - dy * t, plane.z - old.z - dz * t) < 5) { hit = plane; break; }
      }
      if (hit) this.war.hurtPlane(hit, MISSILE_DMG, missile.owner);
      if (hit || missile.life <= 0 || missile.pos.y <= groundAt(missile.pos.x, missile.pos.z).h) {
        this.emit('missileBoom', { at: { ...missile.pos }, hero: missile.owner, hit: !!hit });
      } else keep.push(missile);
    }
    this.missiles = keep;
  }

  dropBomb() {
    const j = this.jet;
    if (j.bombs <= 0) { j.bombCD = 0.4; this.emit('nope', { why: 'bombs', hero: this.hero }); return; }
    j.bombs--;
    j.bombCD = BOMB_CD;
    this.bombs.push({ id: this.nextId++, x: j.x, y: j.y - 1.2, z: j.z, vx: j.vel.x, vy: Math.min(0, j.vel.y), vz: j.vel.z, owner: this.hero, t: 0 });
    this.emit('bombDrop', { hero: this.hero });
  }

  // Fire the heavy weapon you picked (View / C)
  fireArty() {
    const j = this.jet, k = j.arty, A = ARTY[k];
    if (k === 'bomb') { this.dropBomb(); return; }
    if ((j.ammo[k] || 0) <= 0) { j.bombCD = 0.4; this.emit('nope', { why: 'arty', arty: k, hero: this.hero }); return; }
    const shots = Math.min(A.salvo || 1, k === 'rockets' ? j.ammo[k] : A.salvo || 1);   // rockets count one by one
    j.ammo[k] -= k === 'rockets' ? shots : 1;
    j.bombCD = A.cd;
    const f = forwardOf(j.yaw, j.landed ? 0 : j.pitch), base = { owner: this.hero, t: 0, kind: k, r: A.r, dmg: A.dmg };
    const add = (o) => this.bombs.push({ id: this.nextId++, ...base, ...o });
    const top = j.y + (j.landed ? 1.6 : -0.6);
    if (k === 'fireball') {
      // The dragon spits a big ball of fire straight ahead, out of its mouth
      const sp = A.speed + Math.max(0, j.speed), dy = j.landed ? -0.05 : f.y;   // (on the ground: lands a way ahead)
      add({ x: j.x + f.x * 5.5, y: j.y + 1.3 + dy * 5.5, z: j.z + f.z * 5.5, vx: f.x * sp, vy: dy * sp, vz: f.z * sp, g: 2, life: 6, fast: true });
    } else if (k === 'rockets') {
      // A salvo, one after another from the left and right pods
      for (let i = 0; i < shots; i++) {
        const side = (i % 2 ? 1 : -1) * 1.3, sp = A.speed + Math.max(0, j.speed);
        const dy = j.landed ? 0.04 : f.y;
        const ox = f.x * 2 + Math.cos(j.yaw) * side, oz = f.z * 2 - Math.sin(j.yaw) * side;
        add({ x: j.x + ox, y: top, z: j.z + oz, from: j, ox, oy: top - j.y, oz,
          vx: f.x * sp + rand(-1.5, 1.5), vy: dy * sp + rand(-1, 1), vz: f.z * sp + rand(-1.5, 1.5), g: 3, wait: i * 0.1, life: 5, fast: true });
      }
    } else if (k === 'cannon') {
      // Up on an arc: falls a long way ahead
      const up = (j.landed ? A.lift : Math.max(-0.6, j.pitch + A.lift * 0.5)), c = Math.cos(up);
      add({ x: j.x + f.x * 3.5, y: top + 0.4, z: j.z + f.z * 3.5,
        vx: Math.sin(j.yaw) * c * A.speed + j.vel.x * 0.5, vy: Math.sin(up) * A.speed, vz: Math.cos(j.yaw) * c * A.speed + j.vel.z * 0.5, g: BOMB_G, life: 20 });
    } else if (k === 'cluster') {
      add({ x: j.x, y: j.y - 1.2, z: j.z, vx: j.vel.x, vy: Math.min(0, j.vel.y), vz: j.vel.z, g: BOMB_G, split: 0.9, life: 20 });
    } else if (k === 'mortar') {
      // Lobbed high, landing round a spot ahead of you
      const to = this.mortarSpot(j);
      for (let i = 0; i < A.salvo; i++) {
        const tx = to.x + rand(-5, 5), tz = to.z + rand(-5, 5), T = 3.2;
        add({ x: j.x, y: top + 0.5, z: j.z, from: j, ox: 0, oy: top + 0.5 - j.y, oz: 0, vx: (tx - j.x) / T, vy: (groundAt(tx, tz).h - top - 0.5 + 0.5 * BOMB_G * T * T) / T, vz: (tz - j.z) / T, g: BOMB_G, wait: i * 0.25, life: 20 });
      }
    }
    this.emit('artyFire', { hero: this.hero, arty: k, at: { x: j.x, y: top, z: j.z } });
  }
  // Where the mortar aims: straight ahead, a bit farther the faster you go
  mortarSpot(j) {
    const d = ARTY.mortar.range + Math.max(0, j.speed) * 1.5;
    return { x: j.x + Math.sin(j.yaw) * d, z: j.z + Math.cos(j.yaw) * d };
  }
  // Where the artillery you've picked would land (for the aiming marker)
  artyLanding(j) {
    const k = j.arty || 'bomb';
    if (k === 'mortar') return this.mortarSpot(j);
    if (k === 'bomb' || k === 'cluster') return this.bombLanding(j);
    const A = ARTY[k], f = forwardOf(j.yaw, j.landed ? 0 : j.pitch), top = j.y + (j.landed ? 1.6 : -0.6);
    let x = j.x, y = top, z = j.z, vx, vy, vz, g;
    if (k === 'cannon') { const up = j.landed ? A.lift : Math.max(-0.6, j.pitch + A.lift * 0.5); vx = Math.sin(j.yaw) * Math.cos(up) * A.speed + j.vel.x * 0.5; vy = Math.sin(up) * A.speed; vz = Math.cos(j.yaw) * Math.cos(up) * A.speed + j.vel.z * 0.5; g = BOMB_G; }
    else { const sp = A.speed + Math.max(0, j.speed); vx = f.x * sp; vy = (j.landed ? (k === 'fireball' ? -0.05 : 0.04) : f.y) * sp; vz = f.z * sp; g = k === 'fireball' ? 2 : 3; }
    for (let i = 0; i < 400; i++) {
      const dt = 0.05;
      vy -= g * dt; x += vx * dt; y += vy * dt; z += vz * dt;
      if (y <= groundAt(x, z).h) return { x, z };
    }
    return null;
  }

  // Where a bomb dropped right now would land (for the aiming marker)
  bombLanding(j) {
    let x = j.x, y = j.y - 1.2, z = j.z, vx = j.vel.x, vy = Math.min(0, j.vel.y), vz = j.vel.z;
    for (let i = 0; i < 400; i++) {
      const dt = 0.05;
      vy -= BOMB_G * dt; x += vx * dt; y += vy * dt; z += vz * dt;
      if (y <= groundAt(x, z).h) return { x, z };
    }
    return { x, z };
  }

  // Sundial bombs: a stone sundial set down on the ground. Its shadow sweeps
  // once round the dial like a clock hand (render/world.js drawSundials), it
  // ticks faster near the end, and when the shadow is back at the top: BOOM.
  // The blast hurts monsters and enemy soldiers, never you. `secs` is the
  // fuse; `big` makes a much bigger blast.
  // `doom`: the Sundial, the world-ending bomb (/sundial): see updateDoom.
  placeSundial(h, x, z, secs = 10, big = false, doom = false) {
    const s = { id: this.nextId++, x, z, t: 0, secs, big: big || doom, doom, owner: h, tick: 0 };
    this.sundials.push(s);
    this.emit('sundialSet', { hero: h, at: { x, y: LAND_Y, z }, secs, big, doom });
    return s;
  }

  // The Sundial goes off: a flash seen everywhere, a fireball, and a shockwave
  // racing out across the whole map. Everyone it passes is knocked out:
  // monsters, soldiers, players (vehicles too). Only your tunnels are deep
  // enough to hide in. Nothing is broken for good: players come back at home
  // as usual. render/world.js draws the fireball, cloud, ring and dark sky.
  startDoom(s) {
    this.doom = { x: s.x, z: s.z, t: 0, r: 0, owner: s.owner, hit: new Set() };
    // The crater (render/world.js shows it once the fireball has bloomed)
    CRATERS.list.push({ x: Math.round(s.x), z: Math.round(s.z), r: CRATER_R, d: CRATER_D });
    if (CRATERS.list.length > 4) CRATERS.list.shift();
    this.emit('doom', { at: { x: s.x, y: groundAt(s.x, s.z).h, z: s.z } });
  }
  updateDoom(dt) {
    const D = this.doom;
    if (!D) return;
    D.t += dt;
    const last = D.r;
    D.r = Math.min(CONTINENT_R * 2.2, D.t * 140);   // the shockwave: 140 m a second
    const hitNow = (x, z) => { const d = Math.hypot(x - D.x, z - D.z); return d <= D.r; };
    for (const m of this.mobs) if (m.alive && !D.hit.has(m) && hitNow(m.x, m.z)) { D.hit.add(m); this.hurtMob(m, 1e6, D.owner, 0); }
    if (this.war) {
      for (const a of this.war.allies || []) if (a.alive && !D.hit.has(a) && hitNow(a.x, a.z)) { D.hit.add(a); this.war.hurtAlly(a, 1e6); }
      for (const p of this.war.planes || []) if (p.alive && !D.hit.has(p) && hitNow(p.x, p.z)) { D.hit.add(p); this.war.hurtPlane(p, 1e6, D.owner); }
    }
    this.heroes.forEach((h, i) => {
      if (!h.alive || h.under || h.god || D.hit.has(h) || !hitNow(h.x, h.z)) return;
      D.hit.add(h);
      const j = this.jets[i];
      if (h.inJet && j) {
        j.alive = false; j.deadT = 0; j.landed = false;
        this.emit('jetCrash', { how: 'doom', at: { x: j.x, y: j.y, z: j.z }, roll: j.roll, pitch: j.pitch, vy: j.vel ? j.vel.y : 0, kind: groundAt(j.x, j.z).kind });
        h.inJet = false; h.inRocket = false;
      }
      if (h.inBoat) { h.inBoat.rider = null; h.inBoat = null; }
      h.inBuilding = false; h.tower = null; h.lift = null; h.scope = null; h.glide = null; h.elev = 0;
      h.hp = 0; h.alive = false; h.deadT = 0;
      this.emit('heroDown', { hero: h, doom: true });
    });
    if (last < D.r && D.r >= CONTINENT_R * 2.2) this.emit('doomOver', {});
    if (D.t > 40) this.doom = null;   // the sky has cleared
  }
  updateSundials(dt) {
    for (const s of this.sundials) {
      s.t += dt;
      // A tick each second (each half second near the end)
      const left = s.secs - s.t, step = left < 3 ? 0.5 : 1;
      s.tick -= dt;
      if (s.tick <= 0 && left > 0) { s.tick = step; this.emit('sundialTick', { at: { x: s.x, y: LAND_Y, z: s.z }, left, doom: s.doom }); }
      if (left > 0) continue;
      s.done = true;
      if (s.doom) { this.startDoom(s); continue; }
      const at = { x: s.x, z: s.z }, R = s.big ? 30 : 14, D = s.big ? 400 : 160;
      if (this.war) this.war.explode(at, R, D, false, s.owner);
      else {
        this.emit('warBoom', { at: { x: at.x, y: LAND_Y, z: at.z }, radius: R, bomb: true });
        for (const m of this.mobs) { const d = Math.hypot(m.x - at.x, m.z - at.z); if (m.alive && d < R) this.hurtMob(m, D * (1 - d / R * 0.5), s.owner, 6); }
      }
      this.emit('bigBoom', { at: { x: at.x, y: groundAt(at.x, at.z).h, z: at.z }, r: R });
      if (s.big) this.emit('bigBoom', { at: { x: at.x + 6, y: groundAt(at.x, at.z).h, z: at.z - 4 }, r: R });
    }
    if (this.sundials.some((s) => s.done)) this.sundials = this.sundials.filter((s) => !s.done);
  }

  updateBombs(dt) {
    const born = [];
    for (const b of this.bombs) {
      if (b.wait > 0) {   // still waiting its turn in a salvo: rides along with the vehicle
        b.wait -= dt;
        if (b.from) { b.x = b.from.x + b.ox; b.y = b.from.y + b.oy; b.z = b.from.z + b.oz; }
        if (b.wait <= 0) this.emit('artyFire', { hero: b.owner, arty: b.kind, at: { x: b.x, y: b.y, z: b.z }, more: true });
        continue;
      }
      b.t += dt;
      b.vy -= (b.g ?? BOMB_G) * dt;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      // A cluster bomb bursts open into bomblets
      if (b.split && b.t >= b.split) {
        b.done = true;
        const n = ARTY.cluster.bits;
        for (let i = 0; i < n; i++) {
          const a = i / n * Math.PI * 2 + rand(-0.2, 0.2), sp = rand(6, 13);
          born.push({ id: this.nextId++, kind: 'bomblet', owner: b.owner, t: 0, x: b.x, y: b.y, z: b.z, vx: b.vx * 0.6 + Math.cos(a) * sp, vy: b.vy * 0.5 + rand(-2, 3), vz: b.vz * 0.6 + Math.sin(a) * sp, r: b.r, dmg: b.dmg });
        }
        this.emit('clusterOpen', { at: { x: b.x, y: b.y, z: b.z } });
        continue;
      }
      // Fast rockets (and shells) can hit planes in the air on the way
      let plane = null;
      if (b.kind && this.war) for (const p of this.war.planes || []) if (p.alive && Math.hypot(p.x - b.x, p.y - b.y, p.z - b.z) < 4.5) { plane = p; break; }
      if (plane) { this.war.hurtPlane(plane, b.dmg * 0.6, b.owner); this.emit('missileBoom', { at: { x: b.x, y: b.y, z: b.z }, hero: b.owner, hit: true }); b.done = true; continue; }
      // The dragon's fireball bursts on anyone it flies into, or at the end of its flight
      const boomNow = b.kind === 'fireball' && (b.t > b.life || this.mobs.some((m) => m.alive && Math.hypot(m.x - b.x, m.z - b.z) < m.r + 1.2 && Math.abs(b.y - groundAt(m.x, m.z).h - 1) < 2));
      if (!boomNow && b.life != null && b.t > b.life) { b.done = true; continue; }
      const g = groundAt(b.x, b.z);
      if (b.y > g.h && !boomNow) continue;
      b.done = true;
      if (g.kind === 'sea') { this.emit('bombSplash', { at: { x: b.x, y: g.h, z: b.z } }); continue; }
      const at = { x: b.x, z: b.z }, R = b.r ?? BOMB_R, D = b.dmg ?? BOMB_DMG;
      if (this.war) this.war.explode(at, R, D, false, b.owner);
      else {
        this.emit('warBoom', { at: { x: at.x, y: LAND_Y, z: at.z }, radius: R, bomb: true });
        for (const m of this.mobs) { const d = Math.hypot(m.x - at.x, m.z - at.z); if (m.alive && d < R) this.hurtMob(m, D * (1 - d / R * 0.5), b.owner, 6); }
      }
      if (b.kind === 'cannon') this.emit('bigBoom', { at: { x: at.x, y: g.h, z: at.z }, r: R });
    }
    this.bombs = this.bombs.filter((b) => !b.done).concat(born);
  }

  // One sniper shot along the scope: the first enemy close to the line of fire
  // is hit hard; otherwise it hits the ground.
  snipe() {
    const j = this.jet;
    j.snipeCD = SNIPE_CD;
    this.snipeFrom({ x: j.x, y: j.y - 0.5, z: j.z }, j.scope, this.hero);
  }

  climbUp(h, t) {
    h.tower = t;
    h.towerFrom = { x: h.x, z: h.z };
    h.x = t.x; h.z = t.z; h.elev = t.h;
    h.scope = { yaw: Math.atan2(t.look.x, t.look.z), pitch: -0.18 };
    this.emit('towerClimb', { hero: h });
  }

  // ---------------------------------------------------------------- the deep drill's lift
  // A cage on a cable down the middle of the derrick (render/ranch.js): stick
  // up / down to ride it (hold block to go fast), A picks ore out of the
  // shaft wall, Y at the top gets out (anywhere else, Y sends it back up).
  rideLift(h, rig) {
    if (h.placing) this.ranch.stopPlacing(h);
    h.lift = { rig: rig.id, d: 0, auto: false, mark: 0, mineCD: 0 };
    h.liftFrom = { x: h.x, z: h.z };
    h.x = rig.x; h.z = rig.z; h.moving = false;
    this.emit('liftIn', { hero: h, depth: rig.depth });
  }

  updateLift(h, s, dt) {
    const L = h.lift, rig = this.ranch.things.find((t) => t.id === L.rig);
    h.safeT = Math.max(h.safeT, 0.2);            // nothing reaches you down the shaft
    h.calmT += dt;
    if (h.hp < h.maxHp) h.hp = Math.min(h.maxHp, h.hp + 5 * dt);
    if (!rig) { this.leaveLift(h, null); return; }
    this.lookAround(h, s, dt);
    h.x = rig.x; h.z = rig.z; h.moving = false;
    h.swingT = Math.max(0, h.swingT - dt);
    const top = -this.tunnels.pitDepthAt(rig.x, rig.z), bottom = Math.max(0, (rig.depth || 0) - 2);
    const go = clamp(s.moveY || 0, -1, 1);
    if (Math.abs(go) > 0.2) L.auto = false;
    const speed = L.auto ? 220 : go * (s.block ? 160 : 30);      // m/s, up is +
    L.d = clamp(L.d - speed * dt, 0, bottom);
    if (L.auto && L.d <= 0) L.auto = false;
    h.elev = top - L.d;
    // Every 100 m passed on the way down: how deep you are
    const mark = Math.floor(L.d / 100) * 100;
    if (mark !== L.mark) { if (mark > L.mark) this.emit('liftDepth', { hero: h, depth: mark }); L.mark = mark; }
    // A: chip ore out of the shaft wall (what you find depends on the depth)
    L.mineCD -= dt;
    if ((s.jab || s.fireHeld) && L.mineCD <= 0) {
      L.mineCD = 0.6;
      h.swingT = 0.25;
      if (L.d > 6 && Math.random() < 0.8) {
        const kind = deepOre(L.d), bag = this.ranch.bag;
        bag[kind] = (bag[kind] || 0) + 1;
        this.emit('harvest', { hero: h, n: 1, good: RANCH_GOODS[kind], kind, mined: true });
      }
      this.emit('mineHit', { hero: h, broke: false });
    }
    // Y: out at the top, or back up the shaft from anywhere below
    if (s.upper) {
      if (L.d < 0.5) this.leaveLift(h, rig);
      else { L.auto = true; this.emit('liftUp', { hero: h }); }
    }
  }

  leaveLift(h, rig) {
    h.lift = null;
    // Step off beside the derrick, the side you came from
    const from = h.liftFrom || { x: h.x + 3, z: h.z };
    if (rig) {
      const a = Math.atan2(from.z - rig.z, from.x - rig.x), r = rig.w / 2 + 0.9;
      h.x = rig.x + Math.cos(a) * r; h.z = rig.z + Math.sin(a) * r;
      if (this.blocked(h.x, h.z, 0.4)) { h.x = from.x; h.z = from.z; }
    } else { h.x = from.x; h.z = from.z; }
    h.elev = -this.dipAt(h.x, h.z);
    this.emit('liftOut', { hero: h });
  }

  climbDown(h) {
    h.tower = null; h.scope = null; h.elev = 0;
    h.x = h.towerFrom.x; h.z = h.towerFrom.z;
    this.emit('towerDown', { hero: h });
  }

  // A sniper shot from `o` along scope `sc`: the first enemy near the line of
  // fire is hit hard; otherwise it hits the ground. Returns what it hit.
  snipeFrom(o, sc, h) {
    const d = forwardOf(sc.yaw, sc.pitch);
    let best = null, bt = SNIPE_RANGE;
    for (const m of this.mobs) {
      if (!m.alive) continue;
      const cx = m.x - o.x, cy = LAND_Y + 1 - o.y, cz = m.z - o.z;
      const t = cx * d.x + cy * d.y + cz * d.z;
      if (t < 2 || t > bt) continue;
      const px = cx - d.x * t, py = cy - d.y * t, pz = cz - d.z * t;
      if (Math.hypot(px, py, pz) < m.r + 0.55) { bt = t; best = m; }
    }
    let to, kill = null;
    if (best) {
      to = { x: best.x, y: LAND_Y + 1, z: best.z };
      this.hurtMob(best, SNIPE_DMG, h, 3);
      if (!best.alive) kill = best;
    } else {
      const t = d.y < -0.01 ? Math.min(SNIPE_RANGE, (o.y - LAND_Y) / -d.y) : SNIPE_RANGE;
      to = { x: o.x + d.x * t, y: o.y + d.y * t, z: o.z + d.z * t };
    }
    // Planes over a war zone can be sniped too
    if (!best && this.war) { const p = this.war.planeOnLine(o, d); if (p) { to = { x: p.x, y: p.y, z: p.z }; this.war.hurtPlane(p, SNIPE_DMG * 0.5, h); } }
    this.emit('snipe', { hero: h, from: o, to, hit: !!best });
    return { hit: best, kill };
  }

  // steady: the scope is open (hovering craft hold still instead of cruising)
  jetAir(s, dt, steady = false) {
    const j = this.jet, C = CRAFT[j.craft];
    let turn = clamp(s.moveX || 0, -1, 1), pitchIn = clamp(s.moveY || 0, -1, 1);
    j.warn = null;
    if (Math.hypot(j.x, j.z) > WORLD_R) { turn = clamp(-wrap(Math.atan2(-j.x, -j.z) - j.yaw) * 2, -1, 1); j.warn = 'TURN BACK'; }
    const below = groundAt(j.x, j.z);
    j.agl = j.y - below.h;
    const powered = j.spool > 0.5;
    if (j.agl < FLOOR && below.kind !== 'land' && below.kind !== 'roof' && powered) { pitchIn = Math.max(pitchIn, (FLOOR - j.agl) / 4); j.warn = 'PULL UP'; }
    // A Wildwood's clearing is too tight for anything but the helicopter
    if (below.forest && j.craft !== 'heli' && powered && j.y < LAND_Y + CANOPY + 8) { pitchIn = Math.max(pitchIn, 0.6); j.warn = 'TOO MANY TREES · only the helicopter fits'; }
    if (j.y > CEILING) pitchIn = Math.min(pitchIn, -(j.y - CEILING) / 10);
    j.yaw = wrap(j.yaw - turn * C.turn * dt);
    // Holding still (LB / RB, or the scope): hover in place, nose level, the
    // stick turns and climbs or sinks slowly.
    const hold = (j.hold || steady) && j.spool > 0.5;
    const stall = C.hover || hold || j.graceT > 0 ? 0 : clamp(1 - j.speed / (C.cruise * 0.55), 0, 1);
    if (hold) {
      j.pitch += (0 - j.pitch) * Math.min(1, 3 * dt);
    } else if (C.hover) {
      // Quadcopter: the stick climbs and sinks; the nose just tips toward it.
      j.pitch += (pitchIn * 0.3 - j.pitch) * (1 - Math.exp(-C.pitch * 2 * dt));
    } else {
      j.pitch = clamp(j.pitch + pitchIn * C.pitch * dt, -1, 1);
      if (Math.abs(pitchIn) < 0.1) j.pitch *= 1 - 0.6 * dt;
      if (stall > 0) j.pitch = Math.max(-0.9, j.pitch - stall * 0.9 * dt);
    }
    j.boosting = !!s.block && j.boost > 0.02 && j.spool > 0.9;
    j.boost = clamp(j.boost + (j.boosting ? -0.4 : 0.18) * dt, 0, 1);
    const f = forwardOf(j.yaw, j.pitch);
    const target = hold ? 0 : j.boosting ? C.boost : C.cruise;
    const glide = C.hover ? -j.speed * 0.5 : -GRAVITY * f.y * 1.2 - 0.04 * j.speed;
    j.speed = clamp(j.speed + ((target - j.speed) * 2 * j.spool + glide * (1 - j.spool)) * dt, 0, C.boost * 1.1);
    j.sink += ((1 - j.spool) * (C.hover ? 18 : 2.5 + 9 * stall) - j.sink) * (1 - Math.exp(-(C.hover ? 1.2 : 2) * dt));
    if (hold) { j.speed = Math.max(0, j.speed - (C.hover ? 30 : 20) * dt); j.sink *= 1 - Math.min(1, 4 * dt); }
    j.roll += ((hold ? turn * 0.2 : turn * C.bank) - j.roll) * (1 - Math.exp(-5 * dt));
    j.vel = hold
      ? { x: Math.sin(j.yaw) * j.speed, y: pitchIn * (steady ? 0 : 6) - j.sink, z: Math.cos(j.yaw) * j.speed }
      : C.hover
        ? { x: Math.sin(j.yaw) * j.speed, y: pitchIn * C.climb * j.spool - j.sink, z: Math.cos(j.yaw) * j.speed }
        : { x: f.x * j.speed, y: f.y * j.speed - j.sink, z: f.z * j.speed };
    // Over flat land with power: ease the descent so a low, gentle approach lands
    if ((below.kind === 'land' || below.kind === 'roof') && j.agl < 14 && powered) j.vel.y = Math.max(j.vel.y, -(2.5 + j.agl * 0.6));
    const prevBottom = j.y - C.gear;
    j.x += j.vel.x * dt; j.y += j.vel.y * dt; j.z += j.vel.z * dt;
    let g = groundAt(j.x, j.z);
    // The helicopter down in a clearing bumps into the trees around it instead of crashing
    if (g.kind === 'forest' && j.craft === 'heli' && j.y - C.gear <= g.h && prevBottom <= g.h) {
      j.x -= j.vel.x * dt; j.z -= j.vel.z * dt; j.speed = 0; j.warn = 'TREES! · climb out';
      g = groundAt(j.x, j.z);
    }
    if (j.y - C.gear <= g.h) {
      // A rooftop only counts if you came down onto it (not into its side)
      const ontoRoof = g.kind === 'roof' && prevBottom > g.h - 0.6;
      // (forgiving: a bank or a nose a little down still counts as a landing)
      if ((g.kind === 'land' || ontoRoof) && j.vel.y > -LAND_MAX_SINK && Math.abs(j.roll) < 1.0 && j.pitch > -0.6) {
        Object.assign(j, { landed: true, y: g.h + C.gear, pitch: 0, roll: 0, sink: 0, boosting: false, roof: g.kind === 'roof' ? g.tower : null });
        if (C.hover) j.speed = 0;
        this.emit('landed');
      } else this.crashJet(g.kind === 'sea' ? 'splash' : 'crash');
    }
    j.status = j.spool < 0.05 ? (C.hover ? 'ROTORS OFF · falling! (Y / I to restart)' : 'ENGINE OFF · gliding (Y / I to restart)') : j.spool < 1 && j.engineOn ? 'ENGINE STARTING'
      : j.hold ? (j.craft === 'rocket' && Math.abs(j.speed) < 3 ? 'HOVERING · Y / I: walk around the cabin · LB / RB (Q / E) to fly on' : 'HOVERING · stick turns / climbs · LB / RB (Q / E) to fly on') : null;
    if (j.spool < 0.05 && stall > 0.3) j.warn = 'STALL';
  }

  jetGround(s, dt) {
    const j = this.jet, C = CRAFT[j.craft];
    if (C.mech) { this.mechWalk(s, dt, C); return; }
    if (C.ground) { this.drive(s, dt, C); return; }
    j.warn = null;
    j.boosting = false;
    const pitchIn = clamp(s.moveY || 0, -1, 1);
    j.yaw = wrap(j.yaw - clamp(s.moveX || 0, -1, 1) * C.turn * 0.7 * dt);
    if (C.hover) {
      // A quadcopter sits still and lifts straight off
      j.speed = 0;
      j.status = 'LANDED · Y / I to get out, stick up to lift off';
      if (j.spool > 0.9 && pitchIn > 0.2) { j.landed = false; j.roof = null; j.y += 0.3; this.emit('takeoff'); }
      else if (j.spool <= 0.9 && pitchIn > 0.2 && !j.engineOn) { j.engineOn = true; }
      return;
    }
    const rolling = j.spool > 0.5 && (pitchIn > 0.2 || s.block) && !j.hold;
    if (rolling) {
      j.speed += (C.cruise - j.speed) * 0.9 * dt;
      if (j.speed > C.cruise * 0.6 && pitchIn > 0.2) {
        j.landed = false; j.roof = null; j.pitch = 0.25; j.y += 0.3;
        this.emit('takeoff');
        return;
      }
    } else j.speed = Math.max(0, j.speed - (8 + j.speed * 0.4) * dt);
    j.x += Math.sin(j.yaw) * j.speed * dt;
    j.z += Math.cos(j.yaw) * j.speed * dt;
    j.pitch *= 1 - Math.min(1, 6 * dt);
    j.roll *= 1 - Math.min(1, 6 * dt);
    j.vel = { x: Math.sin(j.yaw) * j.speed, y: 0, z: Math.cos(j.yaw) * j.speed };
    const g = groundAt(j.x, j.z);
    j.agl = 0;
    // Rolled off the edge of a rooftop: you're flying (or falling) again
    if (j.roof && (g.kind !== 'roof' || g.tower !== j.roof)) { j.landed = false; j.roof = null; if (j.speed < C.cruise * 0.45) j.sink = 6; this.emit('takeoff'); return; }
    if (g.kind === 'hill' || (!j.roof && j.speed > 6 && this.blocked(j.x, j.z, 0.5) && this.solids.some((o) => (o.box || o.r > 1) && (o.box ? Math.abs(j.x - o.x) < o.w / 2 && Math.abs(j.z - o.z) < o.d / 2 : Math.hypot(o.x - j.x, o.z - j.z) < o.r)))) { this.crashJet('crash'); return; }
    if (g.kind === 'sea') { j.landed = false; if (j.speed < C.cruise * 0.45) j.sink = 6; this.emit('takeoff'); return; }
    j.status = j.hold ? 'STOPPED · LB / RB (Q / E) to go · Y / I to get out' : rolling ? 'TAKING OFF · keep pulling back' : j.speed < 4 ? 'LANDED · Y / I to get out, pull back to take off' : 'LANDED · braking';
  }

  // The car: drives on land only. Stick up = go, down = brake, then reverse;
  // left / right steers (more the faster you go). Boost (LT / RT / Space) for
  // a burst of speed. Water, hills, walls and trees stop it.
  drive(s, dt, C) {
    const j = this.jet;
    j.warn = null;
    const go = clamp(s.moveY || 0, -1, 1);
    const steer = clamp(s.moveX || 0, -1, 1);
    const running = j.spool > 0.3;
    j.boosting = !!s.block && j.boost > 0.02 && go > 0.1 && running;
    j.boost = clamp(j.boost + (j.boosting ? -0.4 : 0.2) * dt, 0, 1);
    if (j.hold) j.speed *= 1 - Math.min(1, 4 * dt);                                           // stopped (LB / RB)
    else if (running && go > 0.1) j.speed += ((j.boosting ? C.boost : C.cruise) * go - j.speed) * 1.6 * dt;
    else if (go < -0.1 && j.speed > 0.5) j.speed = Math.max(0, j.speed - 20 * dt);              // brake
    else if (running && go < -0.1) j.speed = Math.max(-6, j.speed - 8 * dt);                     // reverse
    else j.speed *= 1 - Math.min(1, 1.5 * dt);                                                 // coast
    const grip = clamp(Math.abs(j.speed) / 5, 0, 1) * Math.sign(j.speed || 1);
    j.yaw = wrap(j.yaw - steer * C.turn * grip * dt);
    const nx = j.x + Math.sin(j.yaw) * j.speed * dt, nz = j.z + Math.cos(j.yaw) * j.speed * dt;
    if (j.under) {
      // The excavator down in the tunnels: only where it's been dug out
      if (this.tunnels.roomFor(nx, nz)) { j.x = nx; j.z = nz; } else j.speed = 0;
      const gy = LAND_Y + UNDER - this.tunnels.lowAt(j.x, j.z) + C.gear;   // down the steps into deeper rooms
      j.y = Math.abs(gy - j.y) > 8 ? gy : j.y + (gy - j.y) * Math.min(1, 7 * dt);
    } else {
      const g = groundAt(nx, nz);
      if (g.kind !== 'land' || this.blocked(nx, nz, 1.1)) {
        if (Math.abs(j.speed) > 10) this.emit('bump', { hero: this.hero });
        j.speed *= -0.25;                       // bump off and stop
      } else { j.x = nx; j.z = nz; }
      // Rolls down into pits (and climbs out) rather than jumping
      const gy = groundAt(j.x, j.z).h + C.gear;
      j.y = Math.abs(gy - j.y) > 6 ? gy : j.y + (gy - j.y) * Math.min(1, 7 * dt);
    }
    j.pitch = 0;
    j.roll += (steer * grip * 0.08 - j.roll) * Math.min(1, 6 * dt);   // leans a little in turns
    j.vel = { x: Math.sin(j.yaw) * j.speed, y: 0, z: Math.cos(j.yaw) * j.speed };
    j.agl = 0;
    j.landed = true;
    const name = C.label.toUpperCase(), scoop = !C.digger ? '' : (j.under ? ' · A / J dig ahead (again to dig deeper) · X / L drive up out' : ' · A / J dig your mine · X / L drive down into a tunnel') + ' · RS / U warp';
    j.status = j.hold ? `STOPPED · LB / RB (Q / E) to drive on${scoop} · Y / I to get out` : !running ? `${name} · stick up to start and drive${scoop} · Y / I to get out`
      : Math.abs(j.speed) < 1 ? `${name} · stick up to drive, down to reverse${scoop} · Y / I to get out` : null;
  }

  // The Battle Mech: stick up / down walks forward / back, left / right turns
  // on the spot (it has legs: no need to be moving to turn). Boost runs. It
  // walks over land, hills and forests (not into the sea, walls or trees),
  // up and down with the ground. Its jump (mechJump) arcs it through the air.
  mechWalk(s, dt, C) {
    const j = this.jet;
    j.warn = null;
    const go = clamp(s.moveY || 0, -1, 1), steer = clamp(s.moveX || 0, -1, 1);
    const running = j.spool > 0.3;
    j.boosting = !!s.block && j.boost > 0.02 && go > 0.1 && running;
    j.boost = clamp(j.boost + (j.boosting ? -0.3 : 0.2) * dt, 0, 1);
    const want = j.hold || !running ? 0 : go > 0.1 ? (j.boosting ? C.boost : C.cruise) * go : go < -0.1 ? -C.cruise * 0.5 * -go : 0;
    j.speed += (want - j.speed) * Math.min(1, 3 * dt);
    j.jumpCD = Math.max(0, (j.jumpCD || 0) - dt);
    if (running) j.yaw = wrap(j.yaw - steer * C.turn * dt);
    const nx = j.x + Math.sin(j.yaw) * j.speed * dt, nz = j.z + Math.cos(j.yaw) * j.speed * dt;
    const g = groundAt(nx, nz), airborne = j.jumpY > 0;
    if (g.kind === 'sea' || g.kind === 'roof' || (!airborne && this.blocked(nx, nz, 1.3))) {
      if (Math.abs(j.speed) > 6) this.emit('bump', { hero: this.hero });
      j.speed *= -0.2;
    } else { j.x = nx; j.z = nz; }
    // Each step it takes (for the legs, render/world.js, and the stomps you hear)
    const before = j.stride || 0;
    j.stride = before + Math.abs(j.speed) * dt * 0.55;
    if (!airborne && Math.floor(j.stride / Math.PI) !== Math.floor(before / Math.PI)) this.emit('mechStep', { hero: this.hero, at: { x: j.x, y: groundAt(j.x, j.z).h, z: j.z } });
    // Up in a jump: rise and fall; landing slams the ground
    if (airborne || j.jumpV) {
      j.jumpV -= GRAVITY * 2 * dt;
      j.jumpY = Math.max(0, (j.jumpY || 0) + j.jumpV * dt);
      if (j.jumpY <= 0 && j.jumpV < 0) { j.jumpV = 0; this.mechSlam(j); }
    }
    const gy = groundAt(j.x, j.z).h + C.gear;
    j.groundY = Math.abs(gy - (j.groundY ?? gy)) > 6 ? gy : (j.groundY ?? gy) + (gy - (j.groundY ?? gy)) * Math.min(1, 6 * dt);
    j.y = j.groundY + (j.jumpY || 0);
    j.pitch = 0;
    j.roll += (steer * 0.05 - j.roll) * Math.min(1, 4 * dt);
    j.vel = { x: Math.sin(j.yaw) * j.speed, y: j.jumpV || 0, z: Math.cos(j.yaw) * j.speed };
    j.agl = j.jumpY || 0;
    j.landed = true;
    const help = 'A / J cannons · X / L heavy weapon · RS / U jump & stomp';
    j.status = j.hold ? `STOPPED · LB / RB (Q / E) to walk on · ${help} · Y / I to get out` : !running ? 'BATTLE MECH · stick up to power up and walk · Y / I to get out'
      : Math.abs(j.speed) < 1 && !airborne ? `BATTLE MECH · stick walks and turns · ${help} · Y / I to get out` : null;
  }

  // RS / U in the mech: fire the jump jets
  mechJump(j) {
    if (j.spool < 0.3) return;
    j.jumpV = MECH_JUMP;
    j.jumpY = 0.01;
    j.jumpCD = MECH_JUMP_CD;
    this.emit('mechJump', { hero: this.hero, at: { x: j.x, y: j.y - 2.5, z: j.z } });
  }

  // Coming down from a jump: everything near where it lands gets flattened
  mechSlam(j) {
    const at = { x: j.x, y: groundAt(j.x, j.z).h, z: j.z };
    let hit = 0;
    for (const m of this.mobs) {
      const d = Math.hypot(m.x - at.x, m.z - at.z);
      if (m.alive && d < MECH_SLAM_R) { this.hurtMob(m, MECH_SLAM_DMG * (1 - d / MECH_SLAM_R * 0.5), this.hero, 8); hit++; }
    }
    this.emit('mechSlam', { hero: this.hero, at, r: MECH_SLAM_R, hit });
  }

  fireGun() {
    const j = this.jet;
    j.gunCD = GUN_CD;
    const f = forwardOf(j.yaw, j.pitch);
    if (CRAFT[j.craft].dragon) {
      // Dragon fire: a stream of flame from its mouth that spreads as it goes
      j.gunCD = BREATH_CD;
      j.breathT = 0.25;   // its jaw stays open a moment (render/world.js)
      const mouth = { x: j.x + f.x * 5.2, y: j.y + 1.3 + f.y * 5.2, z: j.z + f.z * 5.2 };
      const down = j.landed ? -0.12 : 0;   // on the ground: aimed down at people
      const a = j.yaw + rand(-0.12, 0.12), up = Math.asin(clamp(f.y + down, -1, 1)) + rand(-0.1, 0.1);
      const sp = BREATH_SPEED * rand(0.85, 1.1);
      this.bullets.push({ id: this.nextId++, ...mouth, fire: true, hitIds: new Set(),
        vx: Math.sin(a) * Math.cos(up) * sp + j.vel.x, vy: Math.sin(up) * sp + j.vel.y * 0.5, vz: Math.cos(a) * Math.cos(up) * sp + j.vel.z, life: BREATH_LIFE });
      this.emit('gun', { fire: true, hero: this.hero });
      return;
    }
    if (CRAFT[j.craft].mech) {
      // The mech's arm cannons, left and right in turn
      j.gunSide = -(j.gunSide || 1);
      const sx = Math.cos(j.yaw) * 1.55 * j.gunSide, sz = -Math.sin(j.yaw) * 1.55 * j.gunSide;
      this.bullets.push({ id: this.nextId++, x: j.x + f.x * 2.6 + sx, y: j.y - 0.1, z: j.z + f.z * 2.6 + sz,   // (from the arm cannons, angled down a little to hit people)
        vx: f.x * BULLET_SPEED + j.vel.x * 0.5, vy: -3, vz: f.z * BULLET_SPEED + j.vel.z * 0.5, life: 1.2 });
      this.emit('gun', { mech: true });
      return;
    }
    this.bullets.push({ id: this.nextId++, x: j.x + f.x * 3, y: j.y + f.y * 3 - 0.3, z: j.z + f.z * 3,
      vx: f.x * BULLET_SPEED + j.vel.x * 0.5, vy: f.y * BULLET_SPEED + j.vel.y * 0.5, vz: f.z * BULLET_SPEED + j.vel.z * 0.5, life: 1.2 });
    this.emit('gun');
  }

  updateBullets(dt) {
    for (const b of this.bullets) {
      b.life -= dt;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      if (b.fire) {
        // Dragon fire: slows and spreads, burns everyone it passes through
        // (once each), and licks along the ground where it lands
        const g = groundAt(b.x, b.z).h;
        if (b.y < g + 0.3) { b.y = g + 0.3; b.vy = Math.abs(b.vy) * 0.1; b.vx *= 0.6; b.vz *= 0.6; if (!b.grounded) { b.grounded = true; this.emit('bulletGround', { at: { x: b.x, y: g, z: b.z }, fire: true }); } }
        const drag = Math.exp(-2.2 * dt); b.vx *= drag; b.vy *= drag; b.vz *= drag;
        if (this.war && this.war.bulletHitsPlane(b)) { b.life = 0; continue; }
        for (const m of this.mobs) {
          if (!m.alive || b.hitIds.has(m.id) || Math.abs(b.y - (groundAt(m.x, m.z).h + 1)) > 2.5 || Math.hypot(m.x - b.x, m.z - b.z) > m.r + BREATH_R) continue;
          b.hitIds.add(m.id);
          this.hurtMob(m, BREATH_DMG, null, 0.6);
        }
        continue;
      }
      if (b.y < groundAt(b.x, b.z).h) { b.life = 0; this.emit('bulletGround', { at: { x: b.x, y: b.y, z: b.z } }); continue; }
      if (this.war && this.war.bulletHitsPlane(b)) { b.life = 0; continue; }
      for (const m of this.mobs) {
        if (m.alive && b.y < LAND_Y + 2.5 && Math.hypot(m.x - b.x, m.z - b.z) < m.r + 1) { this.hurtMob(m, 12, null, 2); b.life = 0; break; }
      }
    }
    this.bullets = this.bullets.filter((b) => b.life > 0);
  }

  crashJet(how) {
    const j = this.jet, h = this.hero;
    j.alive = false; j.deadT = 0; j.landed = false;
    this.emit('jetCrash', { how, at: { x: j.x, y: j.y, z: j.z }, roll: j.roll, pitch: j.pitch, vy: j.vel.y, kind: groundAt(j.x, j.z).kind });
    // The pilot is fine: back home in a moment
    h.inJet = false; h.alive = false; h.deadT = 0; h.hp = 0;
  }

  // ---------------------------------------------------------------- missions
  // Called when a landmark's game ends. Win: a trophy. Either way you're back
  // at the landmark's door.
  // A camp's army is beaten: its soldiers give up and the camp is free.
  liberateCamp(id, relic) {
    if (this.liberated[id]) return;
    this.liberated[id] = true;
    for (const n of this.nests) if (n.island === id) for (const m of n.mobs) if (m.alive) { m.alive = false; m.deadT = 0; m.surrender = true; }
    this.emit('liberated', { island: ISLANDS.find((i) => i.id === id), relic, count: CAMP_IDS.filter((c) => this.liberated[c]).length });
    if (this.war && this.war.campFreed) this.war.campFreed(id);   // its war zone is won too
    for (const n of this.nests) if (n.camp && n.island === id) for (const m of n.mobs) if (m.alive) m.gone = true;
    if (CAMP_IDS.every((c) => this.liberated[c])) this.winWar();
  }

  missionDone(kind, won, info = {}) {
    // Back from a dungeon with everything you had down there: the weapons you
    // ended up holding, your ammo, and the gems you found (as gold).
    if (info.loadout) {
      this.locals.forEach((h, i) => {
        const l = info.loadout[i];
        if (!l) return;
        if (MELEE[l.melee]) h.melee = l.melee;
        if (RANGED[l.ranged]) h.ranged = l.ranged;
        if (l.arrows != null) h.arrows = Math.max(0, l.arrows);
      });
    }
    if (info.gems) this.gold += info.gems;
    // Back from a power dungeon: out by its gate, with the power if you won it
    if (info.power) {
      const v = this.orbs.vaultOf(info.power) || { x: SPAWN.x, z: SPAWN.z };
      this.locals.forEach((h, i) => { h.x = v.x + i * 1.5; h.z = v.z + 2.5; h.face = Math.PI / 2; h.alive = true; h.hp = h.maxHp; h.safeT = 3; h.inJet = false; });
      if (won) this.orbs.unlock(info.power, this.heroes[0]);
      else this.emit('missionLost', { kind, power: info.power });
      return;
    }
    // Back from the dungeon under a camp: bring out its object and the army is beaten
    if (info.camp) {
      const d = campDoor(info.camp);
      this.locals.forEach((h, i) => { h.x = d.x + i * 1.5; h.z = d.z + 2; h.face = Math.PI / 2; h.alive = true; h.hp = h.maxHp; h.safeT = 3; h.inJet = false; });
      if (won) this.liberateCamp(info.camp, info.relic);
      else this.emit('missionLost', { kind, camp: info.camp });
      return;
    }
    const l = LANDMARKS.find((x) => x.kind === kind);
    this.locals.forEach((h, i) => {
      if (l) { h.x = l.door.x + i * 1.5; h.z = l.door.z + 1; h.face = Math.PI / 2; }
      h.alive = true; h.hp = h.maxHp; h.safeT = 2; h.inJet = false;
    });
    if (!won) { this.emit('missionLost', { kind }); return; }
    const first = !this.trophies[kind];
    this.trophies[kind] = true;
    this.emit('trophy', { kind, first, count: this.trophyCount });
    if (!this.allDone && this.trophyCount === TROPHY_KINDS.length) { this.allDone = true; this.emit('allTrophies'); }
  }

  get trophyCount() { return TROPHY_KINDS.filter((k) => this.trophies[k]).length; }
  islandOf(x, z) { return groundAt(x, z).island; }
}
