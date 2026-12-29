// Powers for Mega Mix (game/world.js). They're rare: each one is the prize
// at the end of its own POWER DUNGEON, somewhere out in the countryside (a
// stone gate glowing in the power's color, its orb floating over it). Fight
// down through the dungeon (game/dungeon.js, levels made here) and grab the
// orb on the last room's pedestal: the power is yours FOREVER (shared by both
// players, kept in your save).
//
// Open your powers with U on the keyboard, or click the right stick on a
// controller (worldui.js openPowers):
//   lasting powers switch ON and OFF, and stay on as long as you like:
//     👻 Ghost           walk through walls, trees, houses, stores, even bank vaults
//     ⚡ Super Speed     run twice as fast
//     🫥 Invisible       monsters, soldiers and guards can't see you
//     🛡️ Shield          nothing can hurt you
//     💪 Super Strength  your hits do 3x damage and knock enemies flying
//     🧲 Magnet          pulls in food and ammo from far away
//   blast powers go off at once, then need a while to charge up again:
//     🌀 Teleport        pick any spot on the big map and zap there (worldui.js openTeleportMap)
//     ❄️ Freeze Blast    every enemy near you frozen solid for 10 seconds
//     💥 Shockwave       a blast that knocks out enemies around you
//     💚 Mega Heal       full health and a full belly
// The rarer the power, the harder its dungeon (`tier`: more rooms, bigger
// waves, and the Bone King himself guards the hardest ones). If you switch
// Ghost off while you're inside a wall, it stays on until you step out.
// Testing: /power, /give ghost, /give powers, /power reset, /spawn orb,
// /tp ghost dungeon (worldcmd.js).

import { groundAt, HOME, insideHome, ISLANDS, LAKES } from './world.js';
import { LEVELS } from './dungeon.js';

export const POWERS = {
  ghost:     { name: 'Ghost',          icon: '👻', color: 0xa8f0ff, tier: 2, desc: 'Walk through walls, trees and buildings',
    dungeon: 'The Haunted Crypt', layout: 'crypt', mobs: ['zombie', 'skeleton', 'zombie', 'skeleton', 'spider'] },
  teleport:  { name: 'Teleport',       icon: '🌀', color: 0xc070ff, tier: 2, instant: true, map: true, cd: 8, desc: 'Pick any spot on the map and zap straight there',
    dungeon: 'The Warp Maze', layout: 'maze', mobs: ['spider', 'blastbug', 'skeleton', 'spider'] },
  speed:     { name: 'Super Speed',    icon: '⚡', color: 0xffe040, tier: 1, desc: 'Run twice as fast',
    dungeon: 'The Lightning Run', layout: 'lava', mobs: ['spider', 'spider', 'zombie', 'blastbug'] },
  invisible: { name: 'Invisible',      icon: '🫥', color: 0xd8d8ff, tier: 3, desc: 'Monsters, soldiers and guards can\'t see you',
    dungeon: 'The Vanishing Halls', layout: 'maze', mobs: ['skeleton', 'spider', 'skeleton', 'blastbug', 'slime'] },
  shield:    { name: 'Shield',         icon: '🛡️', color: 0x40b8ff, tier: 3, desc: 'Nothing can hurt you',
    dungeon: 'The Iron Bastion', layout: 'crypt', mobs: ['slime', 'skeleton', 'zombie', 'skeleton', 'slime'] },
  strength:  { name: 'Super Strength', icon: '💪', color: 0xff5030, tier: 2, desc: 'Your hits do 3× damage and knock enemies flying',
    dungeon: 'The Giant\'s Forge', layout: 'lava', mobs: ['zombie', 'slime', 'zombie', 'blastbug'] },
  magnet:    { name: 'Magnet',         icon: '🧲', color: 0xff4fa0, tier: 1, desc: 'Pulls in food and ammo from far away',
    dungeon: 'The Magnet Mines', layout: 'ice', mobs: ['zombie', 'skeleton', 'slime'] },
  freeze:    { name: 'Freeze Blast',   icon: '❄️', color: 0x9ae8ff, tier: 3, instant: true, cd: 45, desc: 'Freezes every enemy near you solid for 10 seconds',
    dungeon: 'The Frozen Depths', layout: 'ice', mobs: ['skeleton', 'spider', 'slime', 'skeleton'] },
  shockwave: { name: 'Shockwave',      icon: '💥', color: 0xffa020, tier: 3, instant: true, cd: 30, desc: 'A huge blast that knocks out enemies around you',
    dungeon: 'The Thunder Pit', layout: 'lava', mobs: ['blastbug', 'zombie', 'blastbug', 'slime', 'spider'] },
  heal:      { name: 'Mega Heal',      icon: '💚', color: 0x40ff80, tier: 1, instant: true, cd: 60, desc: 'Full health and a full belly',
    dungeon: 'The Healing Spring', layout: 'ice', mobs: ['zombie', 'slime', 'zombie'] },
};
export const POWER_IDS = Object.keys(POWERS);
export const hex = (c) => '#' + c.toString(16).padStart(6, '0');
export const TIER_NAME = { 1: 'Easy', 2: 'Hard', 3: 'Very hard' };

export const SPEED_MUL = 2, STRENGTH_MUL = 3, STRENGTH_PUSH = 8;
const TP_LAND_R = 600;                     // picked the sea: you land on the nearest shore within this
const FREEZE_R = 30, FREEZE_T = 10;
const SHOCK_R = 12, SHOCK_DMG = 90, SHOCK_PUSH = 16;
const MAGNET_R = 30, MAGNET_SPEED = 16;
const PICK_R = 1.4;                        // how close to walk to an orb to take it (/spawn orb)
const ON = Infinity;                       // a lasting power that's switched on

export const hasPower = (h, k) => !!(h && h.powers && h.powers[k] > 0);
export const levelOf = (k) => `orb_${k}`;

// Turn a typed name into a kind: "ghost", "tp", "invis", "Super Speed"...
export function findKind(s) {
  const t = String(s || '').toLowerCase().replace(/\b(power|powers|orb|orbs|dungeon)\b/g, '').replace(/[^a-z]/g, '');
  if (!t) return null;
  const alias = { tp: 'teleport', walls: 'ghost', wall: 'ghost', noclip: 'ghost', fast: 'speed', run: 'speed', invis: 'invisible', hide: 'invisible',
    strong: 'strength', punch: 'strength', ice: 'freeze', blast: 'shockwave', boom: 'shockwave', health: 'heal', hp: 'heal' };
  if (alias[t]) return alias[t];
  const plain = (x) => x.toLowerCase().replace(/[^a-z]/g, '');
  return POWER_IDS.find((k) => k === t || plain(POWERS[k].name) === t || plain(POWERS[k].dungeon) === t || plain(POWERS[k].dungeon).replace(/^the/, '') === t)
    || POWER_IDS.find((k) => k.startsWith(t) || plain(POWERS[k].name).startsWith(t) || plain(POWERS[k].dungeon).replace(/^the/, '').startsWith(t)) || null;
}

// ---------------------------------------------------------------- the dungeons
// Each power's dungeon is built on the floor plan of one of the army's
// dungeons (`layout`), with its own name, colors, monsters and the power's
// orb as the prize. Harder tiers: more waves, bigger ones, and a boss.
function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const BUDGET = { 1: 24, 2: 44, 3: 66 };   // monsters in a dungeon, by tier (plus the Bone King at tier 3)
const ROOM_NAMES = ['Gate Hall', 'Long Hall', 'Echo Room', 'Glowing Cave', 'Crossroads', 'Dark Gallery', 'Old Armory', 'Guard Room', 'Deep Hall'];
function powerLevel(k, n) {
  const p = POWERS[k], base = LEVELS[p.layout], rnd = seeded(1000 + n * 77);
  const c = [(p.color >> 16) & 255, (p.color >> 8) & 255, p.color & 255].map((v) => v / 255);
  const mix = (a, b, f) => a.map((v, i) => +(v * f + b[i] * (1 - f)).toFixed(3));
  const pick = () => p.mobs[Math.floor(rnd() * p.mobs.length)];
  // About this many monsters in all (BUDGET), shared out over the rooms'
  // waves, the last room's a little bigger
  const fights = base.rooms.filter((r) => !r.start).length;
  const perRoom = p.tier === 1 || fights > 5 ? 1 : 2;
  const size = Math.max(3, Math.round(BUDGET[p.tier] / (fights * perRoom + 1)));
  const rooms = base.rooms.map((r, i) => {
    const last = i === base.rooms.length - 1;
    const room = { ...r, relic: last, name: last ? `The ${p.name} Orb` : i === 0 ? `${p.dungeon.replace(/^The /, '')} Gate` : ROOM_NAMES[(i + n) % ROOM_NAMES.length] };
    delete room.boss;
    if (r.start) return { ...room, waves: [] };
    const waves = [], count = perRoom + (last ? 1 : 0);
    for (let w = 0; w < count; w++) waves.push(Array.from({ length: size + (last ? 1 : 0) }, pick));
    if (last && p.tier >= 3) waves.push(['boneking', pick(), pick()]);   // the hardest ones: the Bone King guards the orb
    return { ...room, waves };
  });
  return {
    name: p.dungeon,
    relic: { id: 'orb', power: k, name: `${p.name} Orb`, icon: p.icon, color: p.color },
    rooms, corridors: base.corridors, loot: base.loot || [],
    theme: {
      floor: mix(c, [0.9, 0.9, 0.95], 0.35), corridor: mix(c, [0.55, 0.55, 0.6], 0.3), wall: mix(c, [0.55, 0.52, 0.6], 0.45),
      bg: ((Math.round(c[0] * 22) << 16) | (Math.round(c[1] * 22) << 8) | Math.round(c[2] * 26)), light: p.color, hero: 0xfff0d8,
    },
  };
}
POWER_IDS.forEach((k, n) => { LEVELS[levelOf(k)] = powerLevel(k, n); });

// Where each dungeon's gate is: spread round the land, the easy ones nearer
// home. Always the same spots (seeded).
function placeVaults(w) {
  const rnd = seeded(4242), out = [];
  const ok = (x, z) => {
    const g = groundAt(x, z);
    if (g.kind !== 'land' || g.crater) return false;
    // Not in a town (nor where its city grows after the war: game/citizen.js), a camp, a mine or by a runway
    if (ISLANDS.some((is) => (is.town || is.camp ? Math.hypot(is.x - x, is.z - z) < Math.max(is.r, 46) * 2.3 + 20 : (is.mine || is.runway) && Math.hypot(is.x - x, is.z - z) < is.r + 14))) return false;
    if (LAKES.some((l) => Math.hypot(l.x - x, l.z - z) < l.r + 8)) return false;
    if (out.some((v) => Math.hypot(v.x - x, v.z - z) < 120)) return false;
    // Room for the gate building and to walk up to it
    for (const [dx, dz] of [[0, 0], [0, -4], [-3.5, -4], [3.5, -4], [0, 2.5], [0, 6], [-3, 4], [3, 4]]) if (groundAt(x + dx, z + dz).kind !== 'land' || w.blocked(x + dx, z + dz, 1.5)) return false;
    return true;
  };
  POWER_IDS.forEach((k, i) => {
    const p = POWERS[k];
    const a0 = (i / POWER_IDS.length) * Math.PI * 2 + rnd() * 0.4, d0 = [0, 220, 480, 760][p.tier] + rnd() * 120;
    for (let tries = 0; tries < 400; tries++) {
      const a = a0 + (rnd() - 0.5) * 0.5 * Math.min(1, tries / 40), d = d0 + (rnd() - 0.5) * Math.min(400, tries * 4);
      const x = HOME.x + Math.cos(a) * d, z = HOME.z + Math.sin(a) * d;
      if (!ok(x, z)) continue;
      out.push({ kind: k, x, z, level: levelOf(k) });
      return;
    }
  });
  return out;
}

export class Orbs {
  constructor(w) {
    this.w = w;
    this.list = [];       // loose orbs to walk into (only /spawn orb makes these)
    this.owned = {};      // the powers you've won: kind -> true (saved)
    this.vaults = [];     // the power dungeons' gates
    if (w.demo) return;
    this.vaults = placeVaults(w);
    // The gate buildings are solid
    for (const v of this.vaults) { v.solid = { x: v.x, z: v.z - 4, w: 6.8, d: 5, box: true, r: 4.2 }; w.solids.push(v.solid); }
  }

  vaultOf(kind) { return this.vaults.find((v) => v.kind === kind) || null; }

  add(kind, x, z) {
    const o = { id: this.w.nextId++, kind, x, z, t: 0 };
    this.list.push(o);
    return o;
  }

  // Every frame: the magnet, frozen enemies thawing, and any loose orbs
  update(dt) {
    const w = this.w;
    if (w.demo) return;
    const out = w.heroes.filter((h) => h.alive && !h.inJet && !h.inRocket && !h.under && !h.inBuilding && !h.inBoat && !h.glide);
    for (const h of out) {
      if (!hasPower(h, 'magnet')) continue;
      const pull = (it) => {
        const dx = h.x - it.x, dz = h.z - it.z, d = Math.hypot(dx, dz);
        if (d > MAGNET_R || d < 0.05) return;
        const step = Math.min(d, MAGNET_SPEED * dt);
        it.x += dx / d * step; it.z += dz / d * step;
      };
      for (const it of w.items) if (it.type !== 'job') pull(it);
      for (const o of this.list) pull(o);
    }
    for (const o of this.list) {
      o.t += dt;
      const h = out.find((x) => Math.hypot(o.x - x.x, o.z - x.z) < PICK_R);
      if (h) { this.unlock(o.kind, h); o.taken = true; }
    }
    this.list = this.list.filter((o) => !o.taken);
    for (const m of w.mobs) if (m.frozenT > 0) m.frozenT = Math.max(0, m.frozenT - dt);
    for (const n of w.npcs) if (n.frozenT > 0) n.frozenT = Math.max(0, n.frozenT - dt);
  }

  // Yours forever. A lasting power switches on for whoever won it.
  unlock(kind, h = null, quiet = false) {
    const first = !this.owned[kind];
    this.owned[kind] = true;
    if (h && first && !POWERS[kind].instant) { h.powers = h.powers || {}; h.powers[kind] = ON; }
    if (!quiet) this.w.emit('powerUnlocked', { hero: h || this.w.heroes[0], kind, power: POWERS[kind], first, count: this.ownedCount });
    return first;
  }
  get ownedCount() { return POWER_IDS.filter((k) => this.owned[k]).length; }

  // Switch a lasting power on or off (from the powers menu)
  toggle(h, kind) {
    const p = POWERS[kind];
    if (!this.owned[kind] || p.instant) return false;
    h.powers = h.powers || {};
    if (hasPower(h, kind)) {
      // Ghost inside a wall: stays on until you're out (updatePowers)
      h.powers[kind] = kind === 'ghost' && !h.under && !h.inBuilding && this.w.blocked(h.x, h.z, h.r) ? 0.01 : 0;
      if (!h.powers[kind]) this.w.emit('powerEnd', { hero: h, kind, power: p });
      return true;
    }
    h.powers[kind] = ON;
    this.w.emit('power', { hero: h, kind, power: p, text: 'ON' });
    return true;
  }

  // Set off a blast power you own (if it's charged)
  use(h, kind) {
    const p = POWERS[kind];
    if (!this.owned[kind]) { this.w.emit('nope', { why: 'noPower', hero: h, power: p }); return false; }
    if (!p.instant) return this.toggle(h, kind);
    h.powerCD = h.powerCD || {};
    if (h.powerCD[kind] > 0) { this.w.emit('nope', { why: 'powerCharging', hero: h, power: p, left: Math.ceil(h.powerCD[kind]) }); return false; }
    // Teleport: open the big map to pick where (it charges up once you go: teleportTo)
    if (p.map) { this.w.emit('teleportMapOpen', { hero: h }); return true; }
    this.activate(h, kind);
    h.powerCD[kind] = p.cd;
    return true;
  }

  // A power, right now (the menu, or /power to test: no need to own it)
  activate(h, kind) {
    const w = this.w, p = POWERS[kind];
    if (p.instant) {
      if (p.map) w.emit('teleportMapOpen', { hero: h });
      else if (kind === 'heal') {
        h.hp = h.maxHp;
        if (h.hunger != null) h.hunger = 100;
        w.emit('power', { hero: h, kind, power: p, text: `❤️ ${h.maxHp} · 🍗 FULL` });
      } else if (kind === 'freeze') {
        let n = 0;
        for (const m of w.mobs) if (m.alive && Math.hypot(m.x - h.x, m.z - h.z) < FREEZE_R) { m.frozenT = FREEZE_T; n++; }
        for (const c of w.npcs) if (c.heist && Math.hypot(c.x - h.x, c.z - h.z) < FREEZE_R) { c.frozenT = FREEZE_T; n++; }
        w.emit('power', { hero: h, kind, power: p, text: n ? `${n} FROZEN!` : 'NOBODY NEAR TO FREEZE', at: { x: h.x, z: h.z }, r: FREEZE_R });
      } else if (kind === 'shockwave') {
        let n = 0;
        for (const m of w.mobs) {
          if (!m.alive || m.boxer || Math.hypot(m.x - h.x, m.z - h.z) > SHOCK_R) continue;
          w.hurtMob(m, SHOCK_DMG, h, SHOCK_PUSH);
          n++;
        }
        w.emit('power', { hero: h, kind, power: p, text: n ? `${n} HIT!` : 'BOOM!', at: { x: h.x, z: h.z }, r: SHOCK_R });
      }
      return true;
    }
    h.powers = h.powers || {};
    h.powers[kind] = ON;
    w.emit('power', { hero: h, kind, power: p, text: 'ON' });
    return true;
  }

  // Teleport to a spot picked on the map: the nearest open land to it (if
  // you picked the sea, the nearest shore). False if there's no land near.
  teleportTo(h, x, z) {
    const w = this.w, ghost = hasPower(h, 'ghost');
    if (!h.alive || h.inJet || h.inRocket || h.under || h.inBuilding || h.inBoat || h.tower || h.lift) { w.emit('nope', { why: 'teleport', hero: h }); return false; }
    const ok = (px, pz) => groundAt(px, pz).kind === 'land' && !insideHome(px, pz) && (ghost || !w.blocked(px, pz, h.r + 0.1));
    let to = null;
    for (let r = 0; r <= TP_LAND_R && !to; r += r < 20 ? 1 : 4) {
      const n = r ? Math.max(8, Math.round(r * 0.8)) : 1;
      for (let i = 0; i < n; i++) {
        const a = i / n * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        if (ok(px, pz)) { to = { x: px, z: pz }; break; }
      }
    }
    if (!to) { w.emit('nope', { why: 'teleport', hero: h }); return false; }
    const from = { x: h.x, z: h.z };
    h.x = to.x; h.z = to.z; h.elev = 0; h.glide = null; h.rollT = 0; h.safeT = Math.max(h.safeT || 0, 1.5);
    h.powerCD = h.powerCD || {};
    h.powerCD.teleport = POWERS.teleport.cd;
    w.emit('powerTeleport', { hero: h, from, to, dist: Math.round(Math.hypot(to.x - from.x, to.z - from.z)) });
    return true;
  }

  // For the save (game/save.js): what you own, and what each player has on
  save() {
    return { owned: POWER_IDS.filter((k) => this.owned[k]), on: this.w.heroes.map((h) => POWER_IDS.filter((k) => !POWERS[k].instant && hasPower(h, k))) };
  }
  load(s) {
    if (!s) return;
    for (const k of s.owned || []) if (POWERS[k]) this.owned[k] = true;
    (s.on || []).forEach((list, i) => {
      const h = this.w.heroes[i];
      if (!h) return;
      h.powers = {};
      for (const k of list || []) if (this.owned[k] && POWERS[k] && !POWERS[k].instant) h.powers[k] = ON;
    });
  }
}

// Every frame, for each player: blast powers charging up, and Ghost waiting
// for you to step out of a wall before it switches off
export function updatePowers(w, h, dt) {
  if (h.powerCD) for (const k of Object.keys(h.powerCD)) {
    if (!(h.powerCD[k] > 0)) continue;
    h.powerCD[k] = Math.max(0, h.powerCD[k] - dt);
    if (h.powerCD[k] === 0) w.emit('powerReady', { hero: h, kind: k, power: POWERS[k] });
  }
  if (!h.powers) return;
  for (const k of POWER_IDS) {
    const t = h.powers[k] || 0;
    if (t <= 0 || t === ON) continue;
    let left = t - dt;
    if (k === 'ghost' && !h.under && !h.inBuilding && w.blocked(h.x, h.z, h.r)) {
      left = 0.01;
      if (!h.ghostStuck) { h.ghostStuck = true; w.emit('powerStuck', { hero: h }); }
    } else if (k === 'ghost') h.ghostStuck = false;
    h.powers[k] = Math.max(0, left);
    if (h.powers[k] <= 0) w.emit('powerEnd', { hero: h, kind: k, power: POWERS[k] });
  }
}

// What a player has going, for the HUD: lasting powers on, blasts charging
export function activePowers(h) {
  const out = [];
  if (h.powers) for (const k of POWER_IDS) if (h.powers[k] > 0) out.push({ kind: k, power: POWERS[k], on: true, stuck: h.powers[k] !== ON });
  if (h.powerCD) for (const k of POWER_IDS) if (h.powerCD[k] > 0) out.push({ kind: k, power: POWERS[k], charging: h.powerCD[k], frac: 1 - h.powerCD[k] / POWERS[k].cd });
  return out;
}
