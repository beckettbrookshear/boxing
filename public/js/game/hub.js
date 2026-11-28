// Block Street: a small area to walk around between fights.
// Pure game logic (no Three.js): the layout, walking and collisions, people to talk
// to, fighters to challenge, and hidden Golden Blocks that unlock extra colors.
// Drawn by render/hubscene.js; on-screen text by hubui.js.
import { Fighter } from './fighter.js';

export const HUB_HALF = 16;      // walkable area is -16..16 on x and z
const PLAYER_R = 0.35;           // body radius for collisions
const WALK_SPEED = 3.6;
const TALK_RANGE = 1.7;
const PICKUP_RANGE = 0.9;

// Solid boxes: x/z center, w (x size), d (z size), h (height), color, and what it is (for drawing).
// +z is south (where you start, nearest the camera), -z is north (the park).
export const BUILDINGS = [
  { x: -9, z: 8, w: 8, d: 6, h: 5, color: 0x8a4a3a, kind: 'building', name: 'APTS' },
  { x: -9, z: -1, w: 8, d: 8, h: 7, color: 0x5a6a7a, kind: 'building', name: 'DINER' },
  { x: 9, z: 6, w: 8, d: 10, h: 6, color: 0x3a4a8a, kind: 'gym', name: 'IRON BLOCK GYM' },
  { x: 9.5, z: -5, w: 7, d: 6, h: 9, color: 0x7a6a4a, kind: 'building', name: 'HOTEL' },
  { x: 0, z: -12, w: 3, d: 3, h: 1, color: 0x8a8f99, kind: 'fountain' },
  // Clutter in the alleys and backlots
  { x: -12.2, z: 4.1, w: 1.2, d: 1, h: 1.1, color: 0x2f6a3a, kind: 'dumpster' },
  { x: 8.2, z: -0.4, w: 1, d: 1, h: 1, color: 0x9a7040, kind: 'crate' },
  { x: 9.4, z: -0.6, w: 1, d: 1, h: 1, color: 0x9a7040, kind: 'crate' },
  { x: 8.8, z: -0.5, w: 0.9, d: 0.9, h: 0.9, color: 0x8a6438, kind: 'crate', y: 1 },
  { x: 14.6, z: 3, w: 1.6, d: 1, h: 1, color: 0x9a7040, kind: 'crate' },
  { x: -14.8, z: -6, w: 1.2, d: 2.2, h: 1.2, color: 0x2f6a3a, kind: 'dumpster' },
  { x: 4, z: 13.5, w: 2.4, d: 0.8, h: 2.2, color: 0x3a8acc, kind: 'busstop' },
];

// Trees in the park (round trunks, drawn as solid circles for collisions).
export const TREES = [[-6, -11], [-9, -14], [-4, -14.5], [6, -11.5], [9.5, -14], [4.5, -14.8], [-12, -11], [12.5, -10.5]]
  .map(([x, z]) => ({ x, z, r: 0.45 }));

// Golden Blocks: hidden collectibles. y lifts one onto a crate stack.
export const BLOCKS = [
  { id: 'street', x: 0, z: 4, hint: 'One sits right in the middle of the street. Can\'t miss it.' },
  { id: 'alley-w', x: -9, z: 4, hint: 'There\'s a gap between the apartments and the diner. Look down that alley.' },
  { id: 'backlot-w', x: -15, z: 10, hint: 'Behind the apartments there\'s a narrow backlot. Follow the wall.' },
  { id: 'park', x: 0, z: -14.8, hint: 'Somebody dropped one behind the fountain in the park.' },
  { id: 'backlot-e', x: 14.8, z: 9, hint: 'Squeeze around the back of the gym, way in the corner.' },
  { id: 'crates', x: 8.8, z: -0.5, y: 2.0, hint: 'Check on top of the crate stack in the alley by the hotel.' },
];

// What each Golden Block unlocks (in order found) in Create Fighter.
export const REWARDS = [
  { kind: 'kit', name: 'Neon Lime', color: 0x8aff2a },
  { kind: 'hair', name: 'Electric Blue', color: 0x2a6aff },
  { kind: 'kit', name: 'Chrome', color: 0xc8ccd4 },
  { kind: 'hair', name: 'Hot Pink', color: 0xff4aa8 },
  { kind: 'kit', name: 'Galaxy', color: 0x3a1a6a },
  { kind: 'kit', name: 'Golden', color: 0xffd23f },
];

// Where the roster fighters hang out (index into the roster), and what they say.
const NPC_SPOTS = [
  { x: 4.2, z: 4, yaw: -Math.PI / 2, line: 'This is my gym\'s doorstep. Nobody gets past The Wall.' },
  { x: -3.2, z: -9.5, yaw: Math.PI / 2, line: 'Nice day in the park. Shame you\'re about to get flattened.' },
  { x: 14.6, z: -6.5, yaw: -Math.PI / 2, line: 'You found my hiding spot. Fine. Let\'s see your moves.' },
];
const COACH = { x: -2.2, z: 12.5, yaw: Math.PI / 2 };
const START = { x: 0, z: 12 };

// ------------------------------------------------------------------ progress
const SAVE_KEY = 'blockbrawl.hub';
function loadProgress() {
  try {
    const p = JSON.parse(localStorage.getItem(SAVE_KEY) || '{}') || {};
    return { found: Array.isArray(p.found) ? p.found : [], beaten: Array.isArray(p.beaten) ? p.beaten : [] };
  } catch { return { found: [], beaten: [] }; }
}
function saveProgress(p) { localStorage.setItem(SAVE_KEY, JSON.stringify(p)); }

// Extra colors unlocked so far: [[name, color], ...] for 'kit' or 'hair'.
export function hubUnlocks(kind) {
  const n = loadProgress().found.length;
  return REWARDS.slice(0, n).filter((r) => r.kind === kind).map((r) => [r.name, r.color]);
}

export function markBeaten(index) {
  const p = loadProgress();
  if (!p.beaten.includes(index)) { p.beaten.push(index); saveProgress(p); }
}

// ------------------------------------------------------------------ world
export class Hub {
  // playerDef / roster: fighter definitions (same shape as Fighter's constructor takes)
  constructor({ playerDef, roster, spawn }) {
    this.progress = loadProgress();
    this.player = new Fighter(playerDef);
    const at = spawn || START;
    this.player.pos = { x: at.x, z: at.z };
    this.player.yaw = Math.PI; // facing north, up the street
    this.npcs = roster.slice(0, NPC_SPOTS.length).map((def, i) => {
      const f = new Fighter(def);
      const s = NPC_SPOTS[i];
      f.pos = { x: s.x, z: s.z };
      f.yaw = s.yaw;
      return { fighter: f, index: i, spot: s, kind: 'fighter' };
    });
    this.coach = {
      fighter: new Fighter({ name: 'Coach Cube', colors: { skin: 0xc68642, trunks: 0x444444, gloves: 0xd02020, shoes: 0x111111, hair: 0x9a9a9a } }),
      kind: 'coach', spot: COACH,
    };
    this.coach.fighter.pos = { x: COACH.x, z: COACH.z };
    this.coach.fighter.yaw = COACH.yaw;
    this.people = [...this.npcs, this.coach];
    this.dialog = null;   // { speaker, text, options: [{ label, value }], index }
    this.prompt = null;   // e.g. "Talk to Coach Cube"
    this.near = null;
    this.time = 0;
  }

  get blocksTotal() { return BLOCKS.length; }
  get found() { return this.progress.found; }
  get beaten() { return this.progress.beaten; }
  isFound(id) { return this.progress.found.includes(id); }

  // s: merged input state (moveX/moveY/confirm/back/navUp/navDown).
  // Returns an event or null: { type: 'challenge', index } | { type: 'collect', ... } | { type: 'leave' }
  update(dt, s) {
    this.time += dt;
    const p = this.player;
    p.time += dt;
    for (const n of this.people) {
      n.fighter.time += dt;
      n.fighter.speed = 0;
    }
    if (this.dialog) { p.speed = 0; return this.updateDialog(s); }
    if (s.back) return { type: 'leave' };

    // Walk: the camera looks north from the south, so stick up = north (-z).
    let vx = s.moveX * WALK_SPEED, vz = -s.moveY * WALK_SPEED;
    p.pos.x += vx * dt;
    p.pos.z += vz * dt;
    this.collide(p.pos);
    p.speed = Math.hypot(vx, vz) * 0.6; // drives the walk cycle
    if (p.speed > 0.05) {
      const target = Math.atan2(vx, vz);
      let diff = target - p.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      p.yaw += diff * Math.min(1, dt * 12);
    }

    // People turn to look at you when you're close.
    for (const n of this.people) {
      const f = n.fighter, dx = p.pos.x - f.pos.x, dz = p.pos.z - f.pos.z;
      const want = Math.hypot(dx, dz) < 4 ? Math.atan2(dx, dz) : n.spot.yaw;
      let diff = want - f.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      f.yaw += diff * Math.min(1, dt * 5);
    }

    // Golden Blocks: walk into one to pick it up.
    for (const b of BLOCKS) {
      if (this.isFound(b.id)) continue;
      if (Math.hypot(p.pos.x - b.x, p.pos.z - b.z) < PICKUP_RANGE + (b.y ? 0.6 : 0)) {
        this.progress.found.push(b.id);
        saveProgress(this.progress);
        const count = this.progress.found.length;
        return { type: 'collect', block: b, reward: REWARDS[count - 1], count, total: BLOCKS.length };
      }
    }

    // Talk / challenge prompt for whoever is nearest.
    this.near = null;
    let best = TALK_RANGE;
    for (const n of this.people) {
      const d = Math.hypot(p.pos.x - n.fighter.pos.x, p.pos.z - n.fighter.pos.z);
      if (d < best) { best = d; this.near = n; }
    }
    this.prompt = !this.near ? null
      : this.near.kind === 'coach' ? `Talk to ${this.near.fighter.name}`
        : `Challenge ${this.near.fighter.name}`;
    if (this.near && s.confirm) this.openDialog(this.near);
    return null;
  }

  openDialog(n) {
    const f = n.fighter;
    this.prompt = null;
    if (n.kind === 'coach') {
      this.dialog = { speaker: f.name, text: this.coachLine(), options: [{ label: 'Thanks, Coach', value: 'close' }], index: 0 };
      return;
    }
    const beat = this.beaten.includes(n.index);
    const text = beat ? `Back for more? I've been training since last time.` : n.spot.line;
    const move = f.powerMove.name;
    this.dialog = {
      speaker: `${f.name} "${f.nickname}"`, sub: `Power move: ${move}`, text,
      options: [{ label: 'Fight!', value: { type: 'challenge', index: n.index } }, { label: 'Not now', value: 'close' }],
      index: 0,
    };
  }

  coachLine() {
    const missing = BLOCKS.filter((b) => !this.isFound(b.id));
    const unbeaten = this.npcs.filter((n) => !this.beaten.includes(n.index));
    if (this.found.length === 0) {
      return 'Welcome to Block Street, kid. Walk with the stick, press A to talk or pick a fight. Golden Blocks are hidden all over the neighborhood, and each one unlocks a new color for your fighter. ' + BLOCKS[0].hint;
    }
    if (missing.length) {
      const tip = unbeaten.length && Math.random() < 0.35
        ? `${unbeaten[0].fighter.name} is still out there waiting for you.`
        : missing[0].hint;
      return `${this.found.length} of ${BLOCKS.length} Golden Blocks found. ${tip}`;
    }
    if (unbeaten.length) return `Every Golden Block found! Now go show ${unbeaten.map((n) => n.fighter.name).join(' and ')} what you've got.`;
    return 'Every block found and every fighter beaten. You run this street now, champ.';
  }

  updateDialog(s) {
    const d = this.dialog;
    if (s.navUp || s.navLeft) d.index = (d.index + d.options.length - 1) % d.options.length;
    if (s.navDown || s.navRight) d.index = (d.index + 1) % d.options.length;
    if (s.back) { this.dialog = null; return null; }
    if (s.confirm) return this.choose(d.index);
    return null;
  }

  // Pick dialog option i (also used for mouse clicks). Returns an event or null.
  choose(i) {
    const d = this.dialog;
    if (!d || !d.options[i]) return null;
    const v = d.options[i].value;
    this.dialog = null;
    return v && v.type ? v : null;
  }

  // Push a point (with the player's radius) out of walls, trees and people.
  collide(pos) {
    const r = PLAYER_R;
    for (const b of BUILDINGS) {
      if (b.y) continue; // stacked on something else
      const hx = b.w / 2, hz = b.d / 2;
      const cx = Math.max(b.x - hx, Math.min(b.x + hx, pos.x));
      const cz = Math.max(b.z - hz, Math.min(b.z + hz, pos.z));
      const dx = pos.x - cx, dz = pos.z - cz, d = Math.hypot(dx, dz);
      if (d < r) {
        if (d > 1e-6) { pos.x = cx + dx / d * r; pos.z = cz + dz / d * r; }
        else {
          // Center is inside the box: push out the shortest way.
          const ox = hx + r - Math.abs(pos.x - b.x), oz = hz + r - Math.abs(pos.z - b.z);
          if (ox < oz) pos.x += Math.sign(pos.x - b.x || 1) * ox; else pos.z += Math.sign(pos.z - b.z || 1) * oz;
        }
      }
    }
    const circles = [...TREES, ...this.people.map((n) => ({ x: n.fighter.pos.x, z: n.fighter.pos.z, r: 0.35 }))];
    for (const c of circles) {
      const dx = pos.x - c.x, dz = pos.z - c.z, d = Math.hypot(dx, dz), min = r + c.r;
      if (d < min && d > 1e-6) { pos.x = c.x + dx / d * min; pos.z = c.z + dz / d * min; }
    }
    pos.x = Math.max(-HUB_HALF + r, Math.min(HUB_HALF - r, pos.x));
    pos.z = Math.max(-HUB_HALF + r, Math.min(HUB_HALF - r, pos.z));
  }

  // Where to stand when coming back from a fight with roster fighter i.
  returnSpot(i) {
    const s = NPC_SPOTS[i];
    if (!s) return START;
    // In front of them, inside talking range so a rematch is one button away.
    const pos = { x: s.x + Math.sin(s.yaw) * 1.3, z: s.z + Math.cos(s.yaw) * 1.3 };
    this.collide(pos);
    return pos;
  }
}

export { NPC_SPOTS, COACH, START };
