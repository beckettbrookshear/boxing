// Hunger for Mega Mix (game/world.js). Each player has a food meter
// (h.hunger, 0..100) that slowly empties: full to empty in about 16
// minutes, a bit faster while you fight. Eat to fill it back up.
//   well fed (70+): your health comes back faster
//   hungry (under 25): your health doesn't come back on its own
//   starving (0): you slowly lose health (down to 10, never knocked out)
// Eating: LB / RB (Q / E) on foot eats the best food in your bag (eggs, milk,
// carrots, bread... from your farm, or anything a cook sells you). Food a
// trader sells you is eaten on the spot (game/trade.js), and the food
// monsters drop fills you a little too. Sleeping through the night makes
// you hungry. /feed fills you up, /hunger off turns it all off (worldcmd.js).

import { GOODS } from './ranch.js';

export const HUNGER_MAX = 100;
const DRAIN = HUNGER_MAX / (16 * 60);   // per second
const FIGHT = 1.6;                      // faster while fighting
export const HUNGRY = 25, WELL_FED = 70;
const STARVE_EVERY = 4, STARVE_FLOOR = 10;
export const SLEEP_COST = 20;           // a night's sleep

// How much each food fills you (goods in your bag: game/ranch.js GOODS)
export const FILL = { egg: 10, milk: 12, wheat: 4, carrot: 10, truffle: 18, butter: 12, bread: 35, apple: 12, banana: 12, cheese: 20, cookie: 10, chocolate: 14, soup: 30, watermelon: 40 };
// Food bought from traders (game/trade.js WARES), eaten on the spot
export const WARE_FILL = { apple: 15, juice: 8, pie: 30, sandwich: 35, fish: 40, burger: 50, pizza: 60, stew: 60, cake: 70 };
export const PICKUP_FILL = 15;          // food a monster dropped

const on = (w) => !w.demo && !w.noHunger;

// How fast health comes back (world.js multiplies its regen by this)
export function regenMul(w, h) {
  if (!on(w)) return 1;
  const f = h.hunger ?? HUNGER_MAX;
  return f <= 0 || f < HUNGRY ? 0 : f >= WELL_FED ? 1.6 : 1;
}

export function feed(w, h, n, what = null) {
  const before = h.hunger ?? HUNGER_MAX;
  h.hunger = Math.min(HUNGER_MAX, before + n);
  if (what) w.emit('ate', { hero: h, what, n: Math.round(h.hunger - before), full: h.hunger >= HUNGER_MAX - 0.5 });
}

// The best thing in the bag to eat now: the biggest that doesn't go to waste,
// leaving what your workshops need for last
export function pickFood(w, h) {
  const r = w.ranch;
  if (!r) return null;
  const gap = HUNGER_MAX - (h.hunger ?? HUNGER_MAX);
  const keep = r.keepMap ? r.keepMap() : {};
  const have = Object.keys(FILL).filter((k) => (r.bag[k] || 0) > 0);
  if (!have.length) return null;
  const spare = have.filter((k) => (r.bag[k] || 0) > (keep[k] || 0));
  const list = spare.length ? spare : have;
  const fits = list.filter((k) => FILL[k] <= gap + 3).sort((a, b) => FILL[b] - FILL[a]);
  return fits[0] || list.sort((a, b) => FILL[a] - FILL[b])[0];
}

export function eat(w, h) {
  if ((h.hunger ?? HUNGER_MAX) >= HUNGER_MAX - 2) { w.emit('nope', { why: 'full', hero: h }); return false; }
  const k = pickFood(w, h);
  if (!k) { w.emit('nope', { why: 'noFood', hero: h }); return false; }
  w.ranch.bag[k]--;
  h.eatT = 0.6;
  feed(w, h, FILL[k], k);
  return true;
}

// Every frame, for each player (wherever they are)
export function updateHunger(w, h, s, dt) {
  if (h.hunger == null) h.hunger = HUNGER_MAX;
  h.eatT = Math.max(0, (h.eatT || 0) - dt);
  if (!on(w) || !h.alive) return;
  // LB / RB (Q / E) on foot: eat (not while placing something: they turn it)
  if ((s.slipL || s.slipR) && !h.inJet && !h.inRocket && !h.placing && !h.tower && !h.lift) eat(w, h);
  const fighting = (h.calmT ?? 99) < 5;
  const was = h.hunger;
  h.hunger = Math.max(0, h.hunger - DRAIN * (fighting ? FIGHT : 1) * dt);
  if (was >= HUNGRY && h.hunger < HUNGRY) w.emit('hungry', { hero: h });
  if (was > 0 && h.hunger <= 0) w.emit('hungry', { hero: h, starving: true });
  // Starving: a little health at a time, but never knocked out by it
  if (h.hunger <= 0 && !h.god) {
    h.starveT = (h.starveT || 0) + dt;
    if (h.starveT >= STARVE_EVERY) {
      h.starveT = 0;
      if (h.hp > STARVE_FLOOR) { h.hp = Math.max(STARVE_FLOOR, h.hp - 1); w.emit('starve', { hero: h }); }
    }
  } else h.starveT = 0;
}

// What a meter reading means, for the HUD
export function hungerLabel(f) {
  return f <= 0 ? 'Starving!' : f < HUNGRY ? 'Hungry' : f >= WELL_FED ? 'Well fed' : 'Fed';
}
export const foodName = (k) => (GOODS[k] ? GOODS[k].one : k);
