// Power moves: each fighter's signature special, fired when their power meter is full.
// Pure game data and logic. A power move is described by a small "definition"
// (name, style, element, and stat points), which is turned into a move with the
// same shape as the regular punches in fighter.js, so gameplay treats it the same way.

export const METER_MAX = 100;

// Stat points: each stat runs 1-5 and all three together may not exceed the budget.
export const STAT_MIN = 1;
export const STAT_MAX = 5;
export const STAT_BUDGET = 10;

// Animation styles. Each one has its own pose in the renderer and its own timing here.
//   hits: how many times it strikes   dash: forward speed while striking
//   hitAt: when a single hit connects (fraction of the active window)
export const STYLES = {
  haymaker: {
    label: 'Haymaker', desc: 'Huge overhand bomb. Slow, but hits like a truck.',
    windup: 0.42, active: 0.12, recovery: 0.55, damage: 34, reach: 1.8, stun: 0.9, push: 1.0, blockMult: 0.5, hand: 'R', hits: 1, dash: 1.8,
  },
  rocket: {
    label: 'Rocket Uppercut', desc: 'Crouch, then launch skyward. Smashes through a guard.',
    windup: 0.36, active: 0.16, recovery: 0.6, damage: 30, reach: 1.45, stun: 1.0, push: 0.8, blockMult: 0.85, hand: 'R', hits: 1, dash: 1.2,
  },
  rush: {
    label: 'Blitz Rush', desc: 'Charge in with a six-punch flurry.',
    windup: 0.24, active: 0.72, recovery: 0.45, damage: 33, reach: 1.6, stun: 0.24, push: 0.2, blockMult: 0.35, hand: 'L', hits: 6, dash: 2.2,
  },
  tornado: {
    label: 'Tornado Hook', desc: 'Full spin into a wide hook. Longest reach, big knockback.',
    windup: 0.48, active: 0.14, recovery: 0.5, damage: 30, reach: 2.1, stun: 0.8, push: 1.4, blockMult: 0.55, hand: 'L', hits: 1, dash: 1.0,
  },
  comet: {
    label: 'Comet Dash', desc: 'Rocket across the arena into a straight right.',
    windup: 0.28, active: 0.3, recovery: 0.55, damage: 28, reach: 1.9, stun: 0.75, push: 1.2, blockMult: 0.45, hand: 'R', hits: 1, dash: 7, hitAt: 0.7,
  },
};

// Elements: the move's color, plus a small gameplay twist when it lands.
export const ELEMENTS = {
  fire:      { label: 'Fire',      color: 0xff5a1f, desc: '+15% damage' },
  ice:       { label: 'Ice',       color: 0x6fd8ff, desc: 'Freezes: longer stun' },
  lightning: { label: 'Lightning', color: 0xffe94a, desc: 'Drains their stamina' },
  wind:      { label: 'Wind',      color: 0x8dffb0, desc: 'Blasts them back' },
  shadow:    { label: 'Shadow',    color: 0xb25cff, desc: 'Pierces their guard' },
};

export const DEFAULT_POWER = { name: 'Knockout Comet', style: 'comet', element: 'fire', power: 3, speed: 4, reach: 3 };

export const pointsUsed = (d) => d.power + d.speed + d.reach;

// Fill in anything missing or invalid (e.g. an old or hand-edited save).
export function cleanPower(def = {}) {
  const d = { ...DEFAULT_POWER, ...def };
  if (!STYLES[d.style]) d.style = DEFAULT_POWER.style;
  if (!ELEMENTS[d.element]) d.element = DEFAULT_POWER.element;
  d.name = String(d.name || '').trim().slice(0, 20) || STYLES[d.style].label;
  for (const k of ['power', 'speed', 'reach']) {
    d[k] = Math.max(STAT_MIN, Math.min(STAT_MAX, Math.round(Number(d[k]) || 3)));
  }
  while (pointsUsed(d) > STAT_BUDGET) {
    const k = ['power', 'speed', 'reach'].sort((a, b) => d[b] - d[a])[0];
    d[k]--;
  }
  return d;
}

// Turn a definition into a playable move (same fields as MOVES in fighter.js).
export function buildPowerMove(def) {
  const d = cleanPower(def);
  const s = STYLES[d.style];
  const dmg = 0.55 + 0.15 * d.power;   // 3 points = 1.0x
  const time = 1.3 - 0.1 * d.speed;    // 3 points = 1.0x, more speed = shorter windup/recovery
  return {
    ...s,
    windup: s.windup * time,
    recovery: s.recovery * time,
    damage: s.damage * dmg,
    reach: s.reach + (d.reach - 3) * 0.15,
    stamina: 0,
    isPower: true,
    name: d.name,
    style: d.style,
    element: d.element,
    color: ELEMENTS[d.element].color,
  };
}
