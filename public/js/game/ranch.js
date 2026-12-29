// Your land around your home in Mega Mix: build whatever you like. Fences,
// fields, animals and workshops (a forge, an oven, a loom...) all make
// things, and you sell what you make to the townspeople (game/trade.js).
// There's no "kind" of place to pick: build a ranch, a farm, a blacksmith's,
// or all of them at once; whatever you build decides what you make.
//
//   View button / C on your land: the build menu (worldui.js), then
//   A place · LB / RB (Q / E) turn · B stop · View / C back to the menu.
//   Walk up to an animal, a ripe field or a workshop to collect what it made.
//   Workshops that need something (the oven needs wheat and an egg) take it
//   from your bag when they start.
//
// Pure game logic; render/ranch.js draws it.
import { HOME, insideHome, groundAt, onRunway, ISLANDS } from './world.js';
import { updateWarbot } from './warbots.js';
import { updateWorker, updateCities, wears, speedOf, WEAR, FIX_AT, inTransit, restoreCities } from './workers.js';

// Your land: a circle around the house (the yard and the field south of it).
// Made on first use: game/world.js imports this file before HOME exists.
let land = null;
export const landArea = () => land || (land = { x: HOME.x, z: HOME.z + 10, r: 23 });
// Buying more land (the build menu, worldui.js): grow your home land, or buy
// a plot anywhere out in the countryside. Each one costs more than the last.
export const LAND_R = 23, GROW_R = 10, GROW_MAX = 2, PLOT_R = 16, PLOT_MAX = 16;
// Bartering for land: landowners count your goods at this much over their
// sale price, and you can haggle the asking price down (but not below HAGGLE_MIN)
export const BARTER_BONUS = 1.25, HAGGLE_MIN = 0.6;
export const growPrice = (n) => 200 * 2 ** n;
export const plotPrice = (n) => Math.round(150 * 1.6 ** n / 10) * 10;
// The Factory Hub: with one built, everything your land makes is carried to
// your bag on its conveyor belts every HUB_EVERY seconds, and every machine
// works HUB_SPEED times as fast. KEEP: how many of each thing your workshops
// use the auto-sellers leave in your bag (they sell only the rest).
export const HUB_EVERY = 2, HUB_SPEED = 1.25, KEEP = 10, HUB_REACH = 90;

// What you make, and what it sells for (traders who like it pay more)
export const GOODS = {
  egg:       { name: 'Eggs', one: 'Egg', icon: '🥚', price: 3, food: true },
  milk:      { name: 'Milk', one: 'Milk', icon: '🥛', price: 5, food: true },
  wool:      { name: 'Wool', one: 'Wool', icon: '🐑', price: 6 },
  truffle:   { name: 'Truffles', one: 'Truffle', icon: '🍄', price: 12, food: true },
  wheat:     { name: 'Wheat', one: 'Wheat', icon: '🌾', price: 2, food: true },
  carrot:    { name: 'Carrots', one: 'Carrot', icon: '🥕', price: 3, food: true },
  tools:     { name: 'Iron Tools', one: 'Iron Tool', icon: '🔧', price: 9, metal: true },
  sword:     { name: 'Iron Swords', one: 'Iron Sword', icon: '🗡️', price: 22, metal: true },
  bread:     { name: 'Bread', one: 'Bread', icon: '🍞', price: 16, food: true },
  butter:    { name: 'Butter', one: 'Butter', icon: '🧈', price: 12, food: true },
  cloth:     { name: 'Cloth', one: 'Cloth', icon: '🧵', price: 15, craft: true },
  chair:     { name: 'Chairs', one: 'Chair', icon: '🪑', price: 14, craft: true },
  // Ore from the mines (game/mine.js)
  coal:      { name: 'Coal', one: 'Coal', icon: '⚫', price: 2 },
  iron:      { name: 'Iron Ore', one: 'Iron Ore', icon: '🪨', price: 4, metal: true },
  gold:      { name: 'Gold Nuggets', one: 'Gold Nugget', icon: '🟡', price: 15, metal: true },
  gem:       { name: 'Gems', one: 'Gem', icon: '💎', price: 30, craft: true },
  // Deeper in your own open-pit mine (game/tunnels.js digPit)
  copper:    { name: 'Copper Ore', one: 'Copper Ore', icon: '🟠', price: 5, metal: true },
  silver:    { name: 'Silver', one: 'Silver', icon: '🥈', price: 11, metal: true },
  diamond:   { name: 'Diamonds', one: 'Diamond', icon: '💠', price: 70, craft: true },
  // Made in your industrial works
  oil:       { name: 'Crude Oil', one: 'Barrel of Oil', icon: '🛢️', price: 24 },
  steel:     { name: 'Steel Beams', one: 'Steel Beam', icon: '🔩', price: 30, metal: true },
  goldbar:   { name: 'Gold Bars', one: 'Gold Bar', icon: '🥇', price: 65, metal: true },
  wire:      { name: 'Copper Wire', one: 'Copper Wire', icon: '➰', price: 16, metal: true },
  // Bars you smelt yourself at the Smithy (game/smith.js)
  copperbar: { name: 'Copper Bars', one: 'Copper Bar', icon: '🟧', price: 12, metal: true },
  ironbar:   { name: 'Iron Bars', one: 'Iron Bar', icon: '⬜', price: 11, metal: true },
  silverbar: { name: 'Silver Bars', one: 'Silver Bar', icon: '⚪', price: 24, metal: true },
  // Groceries (the grocery stores in town: game/heist.js)
  apple:      { name: 'Apples', one: 'Apple', icon: '🍎', price: 3, food: true, shop: true },
  banana:     { name: 'Bananas', one: 'Banana', icon: '🍌', price: 3, food: true, shop: true },
  cheese:     { name: 'Cheese', one: 'Cheese', icon: '🧀', price: 8, food: true, shop: true },
  cookie:     { name: 'Cookies', one: 'Cookie', icon: '🍪', price: 4, food: true, shop: true },
  chocolate:  { name: 'Chocolate', one: 'Chocolate Bar', icon: '🍫', price: 6, food: true, shop: true },
  soup:       { name: 'Soup', one: 'Can of Soup', icon: '🥫', price: 7, food: true, shop: true },
  watermelon: { name: 'Watermelons', one: 'Watermelon', icon: '🍉', price: 10, food: true, shop: true },
};

// Everything you can build. size: [w, d] in meters (before turning); solid:
// you (and animals) can't walk through it. makes / every: what it makes and
// how often (seconds). needs: what it takes from your bag each time. max:
// how many can pile up before you collect them.
export const BUILDS = {
  fence:    { name: 'Fence', icon: '🪵', price: 3, size: [2, 0.25], solid: true, desc: 'Keep your animals in (leave a gap to walk through)' },
  wheat:    { name: 'Wheat Field', icon: '🌾', price: 12, size: [3, 3], makes: 'wheat', every: 70, max: 3, crop: true, desc: 'Grows 3 wheat. Walk onto it when it\'s golden' },
  carrots:  { name: 'Carrot Patch', icon: '🥕', price: 15, size: [3, 3], makes: 'carrot', every: 55, max: 3, crop: true, desc: 'Grows 3 carrots' },
  chicken:  { name: 'Chicken', icon: '🐔', price: 15, animal: true, makes: 'egg', every: 35, max: 3, desc: 'Lays eggs' },
  cow:      { name: 'Cow', icon: '🐄', price: 60, animal: true, makes: 'milk', every: 55, max: 3, desc: 'Gives milk' },
  sheep:    { name: 'Sheep', icon: '🐑', price: 40, animal: true, makes: 'wool', every: 60, max: 3, desc: 'Grows wool' },
  pig:      { name: 'Pig', icon: '🐖', price: 35, animal: true, makes: 'truffle', every: 80, max: 2, desc: 'Sniffs out truffles' },
  forge:    { name: 'Forge & Anvil', icon: '🔥', price: 90, size: [2.6, 1.4], solid: true, makes: 'tools', every: 40, max: 5, needs: { iron: 1, coal: 1 }, desc: 'Hammers out iron tools (dig up the ore in a mine ⛏️)' },
  smithy:   { name: 'Grindstone', icon: '🗡️', price: 70, size: [1.8, 0.8], solid: true, makes: 'sword', every: 45, max: 4, needs: { tools: 2 }, desc: 'Sharpens swords' },
  oven:     { name: 'Bread Oven', icon: '🍞', price: 70, size: [1.8, 1.8], solid: true, makes: 'bread', every: 20, max: 5, needs: { wheat: 1, egg: 1 }, desc: 'Bakes bread' },
  churn:    { name: 'Butter Churn', icon: '🧈', price: 40, size: [0.9, 0.9], solid: true, makes: 'butter', every: 18, max: 5, needs: { milk: 1 }, desc: 'Churns butter' },
  loom:     { name: 'Loom', icon: '🧵', price: 60, size: [1.8, 1.2], solid: true, makes: 'cloth', every: 25, max: 5, needs: { wool: 1 }, desc: 'Weaves cloth' },
  bench:    { name: 'Workbench', icon: '🪚', price: 45, size: [1.8, 0.9], solid: true, makes: 'chair', every: 50, max: 4, desc: 'Builds chairs' },
  // A big shed you can walk into (door on its front). With one on your land,
  // everything your animals, fields and workshops make is carried in for you
  // every STORE_EVERY seconds, so you don't have to walk round collecting.
  // Automation: machines that work for you while you're off adventuring
  drill:    { name: 'Auto-Miner', icon: '⚙️', price: 120, size: [1.6, 1.6], solid: true, makes: 'coal', ores: { coal: 50, iron: 30, gold: 14, gem: 6 }, every: 30, max: 5, desc: 'A drill that digs up coal, iron, gold and gems by itself' },
  stall:    { name: 'Auto-Sell Stall', icon: '🏪', price: 100, size: [2.4, 1.4], solid: true, desc: 'Sells what\'s in your bag for gold every few seconds (keeps what your workshops need)' },
  worker:   { name: 'Work Robot', icon: '🦾', price: 250, animal: true, worker: true, desc: 'Keeps everything running: fixes worn machines, collects from everywhere, flies your spare goods to town to sell, and builds cities on your plots' },
  warbot:   { name: 'Battle Robot', icon: '⚔️', price: 400, animal: true, warbot: true, desc: 'An armored robot with a laser cannon and a rocket pod: follows you everywhere (it flies to keep up with your vehicles) and helps you fight the Red Army and monsters. Badly hurt, it flies home for repairs' },
  robot:    { name: 'Farm Robot', icon: '🤖', price: 110, animal: true, helper: true, desc: 'Flies round your land collecting from fields, animals and machines, and waters your crops' },
  // Industrial (their own page of the build menu, worldui.js openBuild).
  // `surface`: needs the open sky (not in your tunnels); `mine`: can also go
  // in or right by your open-pit mine, wherever it is
  blast:    { name: 'Blasting Charge', icon: '💣', price: 25, size: [0.9, 0.9], industrial: true, surface: true, mine: true, tunnel: true, desc: 'Blows a huge crater (or makes your mine much deeper, or a big round room in your tunnels) in 5 seconds, and throws up ore. Stand back!' },
  nuke:     { name: 'Mining Nuke', icon: '☢️', price: 400, size: [1.4, 1.4], industrial: true, surface: true, mine: true, mineOnly: true, desc: 'Only in your mine. 10 seconds after you set it, it blows a giant crater 60 m deep (more than twice the excavator) and throws up loads of the best ore. RUN!' },
  parlor:   { name: 'Milking Parlor', icon: '🐄', price: 180, size: [5, 3.6], solid: true, industrial: true, surface: true, desc: 'Milking machines: your cows give milk twice as fast, piped straight into your bag' },
  silo:     { name: 'Grain Silo', icon: '🌾', price: 160, size: [3, 3], solid: true, industrial: true, surface: true, desc: 'A combine harvests your fields the moment they\'re ripe, and they give twice as much' },
  depot:    { name: 'Freight Depot', icon: '🚛', price: 220, size: [6.5, 4], solid: true, industrial: true, surface: true, desc: 'A freight truck takes big loads from your bag to the city and sells them for 1.5x the price' },
  flood:    { name: 'Floodlight Tower', icon: '🔦', price: 60, size: [1.2, 1.2], solid: true, industrial: true, surface: true, mine: true, desc: 'A tall mast of bright lamps that light up your land (or your mine) after dark. It shines the way it faces' },
  // The deep drill: an oil derrick that bores a shaft straight down, deeper
  // and deeper (to BORE_MAX: 50x as deep as the excavator's mine). Ride its
  // lift down the shaft (world.js updateLift). The deeper it is, the better
  // what it brings up (deepOre), and oil from 300 m down.
  bigdrill: { name: 'Deep Drill Derrick', icon: '🛢️', price: 300, size: [4, 4], solid: true, industrial: true, surface: true, mine: true, deep: true, makes: 'iron', ores: { coal: 1, copper: 1, iron: 1, silver: 1, gold: 1, oil: 1, gem: 1, diamond: 1 }, every: 14, max: 8, desc: 'An oil derrick that bores a shaft down to 1,200 m (50x deeper than the excavator digs). Ride its lift down (Y). The deeper, the better: oil, gold, diamonds' },
  smelter:  { name: 'Smelter', icon: '🔥', price: 200, size: [2.4, 2.4], solid: true, industrial: true, makes: 'steel', every: 25, max: 5, needs: { iron: 2, coal: 1 }, desc: 'Melts iron ore with coal into steel beams' },
  refinery: { name: 'Gold Refinery', icon: '🥇', price: 260, size: [3, 2.4], solid: true, industrial: true, makes: 'goldbar', every: 30, max: 4, needs: { gold: 3 }, desc: 'Melts gold nuggets down into gold bars' },
  // Tubes: lay them between machines (or just put machines right next to each
  // other) and they work together: what one makes goes down the tubes to
  // whatever needs it, and the rest on to an auto-sell stall, freight depot,
  // warehouse or hub. A turns on laying: tubes go down behind you as you walk.
  tube:     { name: 'Tube', icon: '🧪', price: 2, size: [1, 1], both: true, mine: true, desc: 'Links machines together (A: lay tubes as you walk). Miner → forge → stall: they pass things along by themselves' },
  hub:      { name: 'Factory Hub', icon: '🏭', price: 250, size: [3, 3], solid: true, industrial: true, surface: true, desc: 'Links everything on your land with conveyor belts, like tubes do: what one machine makes goes to the workshops that need it, the rest to your stall or freight truck. Animals go to your bag, and everything runs faster' },
  wiremill: { name: 'Wire Mill', icon: '➰', price: 150, size: [2.4, 1.6], solid: true, industrial: true, makes: 'wire', every: 18, max: 6, needs: { copper: 2 }, desc: 'Draws copper ore out into copper wire' },
  warehouse: { name: 'Warehouse', icon: '🏭', price: 150, size: [8, 6], walls: true, desc: 'Walk-in storage: collects everything your land makes for you' },
  // Furniture: only inside your house. `fromBag`: use one you made instead of paying
  sofa:     { name: 'Sofa', icon: '🛋️', price: 30, size: [2, 0.9], solid: true, indoor: true, desc: 'A comfy sofa' },
  armchair: { name: 'Armchair', icon: '💺', price: 18, size: [0.9, 0.9], solid: true, indoor: true, desc: 'A big soft chair' },
  dtable:   { name: 'Table', icon: '🍽️', price: 20, size: [1.4, 0.9], solid: true, indoor: true, desc: 'A table for meals' },
  chair:    { name: 'Chair', icon: '🪑', price: 8, size: [0.6, 0.6], indoor: true, fromBag: 'chair', desc: 'Free if you have a chair from your workbench' },
  shelf:    { name: 'Bookshelf', icon: '📚', price: 25, size: [1.4, 0.45], solid: true, indoor: true, desc: 'Full of books' },
  tv:       { name: 'TV', icon: '📺', price: 40, size: [1.2, 0.5], solid: true, indoor: true, desc: 'A big TV on a stand' },
  lamp:     { name: 'Lamp', icon: '💡', price: 10, size: [0.45, 0.45], indoor: true, desc: 'A tall lamp that glows' },
  plant:    { name: 'Plant', icon: '🪴', price: 6, size: [0.5, 0.5], indoor: true, desc: 'A potted plant' },
  bed:      { name: 'Bed', icon: '🛏️', price: 25, size: [1.2, 2.1], solid: true, indoor: true, bed: true, desc: 'Sleep in it (Y): through the night, or a rest by day' },
  rug2:     { name: 'Rug', icon: '🟦', price: 12, size: [2, 1.4], flat: true, indoor: true, desc: 'A blue rug (you can walk on it)' },
  remove:   { name: 'Pick something up', icon: '🧹', price: 0, tool: true, desc: 'Take back something you built (half the gold back)' },
};
// Inside the house: the furniture that's always there (render/world.js
// buildHome), relative to the house's middle, [x, z, w, d]. Nothing goes on
// top of these, and the way from the door to the bed stays clear.
const HOME_FIXED = [[-3.3, -1.9, 1.4, 2.4], [3.1, -2.3, 1.4, 1], [2.1, -2.3, 0.5, 0.5], [0, -3, 1.6, 0.6]];
const STORE_EVERY = 8;
const NET_EVERY = 1;       // tubes pass things along this often (s)
const INBOX = 3;           // a workshop on tubes holds this many loads of what it needs
// What tubes connect: machines that make, use, sell or store things
const LINKS = { stall: 'sell', depot: 'ship', warehouse: 'bag', hub: 'bag' };
const linkable = (t) => t.type === 'tube' || !!(BUILDS[t.type].makes || BUILDS[t.type].needs || LINKS[t.type]) && !BUILDS[t.type].animal;
const SELL_EVERY = 12;     // the auto-sell stall sells your bag this often
const ROBOT_SPEED = 2.6;
export const BORE_MAX = 1200, BORE_SPEED = 3;   // the deep drill's shaft: how deep it can go (m), how fast it bores (m/s)
export const BORE_R = 1.6;                        // the shaft's radius (m)
// What comes up from a depth (m) of the deep drill's shaft
export function deepOre(depth) {
  const bands = [
    [100, [['coal', 0.4], ['copper', 0.3], ['iron', 0.3]]],
    [300, [['coal', 0.15], ['copper', 0.15], ['iron', 0.3], ['silver', 0.3], ['gold', 0.1]]],
    [600, [['silver', 0.25], ['gold', 0.3], ['oil', 0.3], ['gem', 0.15]]],
    [900, [['gold', 0.25], ['gem', 0.25], ['oil', 0.35], ['diamond', 0.15]]],
    [1e9, [['gem', 0.25], ['oil', 0.35], ['diamond', 0.4]]],
  ];
  const list = bands.find(([to]) => depth < to)[1];
  let r = Math.random();
  for (const [k, p] of list) { if (r < p) return k; r -= p; }
  return list[0][0];
}
const FUSE = 5;
export const NUKE_FUSE = 10;   // a mining nuke goes off this long after it's set (s)            // a blasting charge goes off this long after it's placed (s)
export const FREIGHT_LOAD = 12, FREIGHT_TRIP = 30, FREIGHT_MIN = 5;   // the freight truck: loads, drives off, comes back paid
// What a built thing (or animal) has ready: drills dig a different ore each load
export const kindOf = (t) => t.kind || BUILDS[t.type].makes;
// Roll the ore a drill digs next (rarer ores less often)
function rollOre(def) {
  const all = Object.entries(def.ores), total = all.reduce((a, [, n]) => a + n, 0);
  let r = Math.random() * total;
  for (const [k, n] of all) if ((r -= n) < 0) return k;
  return all[0][0];
}
export const BUILD_IDS = Object.keys(BUILDS);
// A saved { good: count } list, cleaned up (null if there's nothing in it)
function goodsOnly(o) {
  if (!o || typeof o !== 'object') return null;
  const out = {};
  for (const [k, n] of Object.entries(o)) if (GOODS[k] && n > 0) out[k] = n | 0;
  return Object.keys(out).length ? out : null;
}
// Your tunnels (game/tunnels.js) are like your house: furniture and beds go
// down there, and workshops and machines too. Not animals or fields (they
// need the sun), and not the warehouse (too big). Built things underground
// have `under` set; they aren't in world.solids (tunnels.js keeps you out of them).
export const underOk = (def) => !!(def.tool || def.tunnel || def.indoor || (!def.animal && !def.crop && !def.walls && !def.surface));

const REACH = 2.2;         // how close you walk to collect
const AHEAD = 3.2;         // the piece you're placing floats this far in front of you
const ANIMAL_SPEED = 0.9;

export class Ranch {
  constructor(world) {
    this.w = world;
    this.things = [];      // built pieces: { id, type, x, z, rot, w, d, t, stock, busy, solid }
    this.animals = [];     // { id, type, x, z, face, home, t, stock, goT, tx, tz, moving, walk }
    this.bag = {};         // what you've made and collected (shared by the team): { egg: 3, ... }
    this.grown = 0;        // times you've grown your home land
    this.plots = [];       // land you've bought: { x, z, r }
    landArea().r = LAND_R;
  }

  // All your land: the circle round your house, then the plots you bought
  lands() { return [landArea(), ...this.plots]; }
  landAt(x, z, pad = 0) { return this.lands().find((L) => Math.hypot(x - L.x, z - L.z) <= L.r - pad) || null; }
  inLand(x, z, pad = 0) { return !!this.landAt(x, z, pad); }

  // ---------------------------------------------------------------- buying land
  // Why you can't grow your home land ('' if you can)
  growWhy() {
    if (this.grown >= GROW_MAX) return 'Your home land is as big as it gets';
    if (this.w.gold < growPrice(this.grown)) return `Need ${growPrice(this.grown) - this.w.gold} more 🪙`;
    return '';
  }
  grow() {
    if (this.growWhy()) return false;
    this.w.gold -= growPrice(this.grown);
    this.grown++;
    landArea().r = LAND_R + this.grown * GROW_R;
    this.netDirty = true;
    this.w.emit('landBought', { grow: true, r: landArea().r });
    return true;
  }
  // ---------------------------------------------------------------- farmland
  // Plant a whole patch of land with fields in one go: every free 3 x 3 m
  // spot on the land you're standing on, in neat rows ('mixed': wheat and
  // carrots in turn, row by row). Returns the spots that fit.
  farmSpots(x, z, crop) {
    const L = this.landAt(x, z, -6);
    if (!L) return [];
    const S = 3, out = [], n = Math.floor(L.r / S);
    const ox = Math.round(L.x * 2) / 2, oz = Math.round(L.z * 2) / 2;
    for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
      const fx = ox + i * S, fz = oz + j * S;
      if (Math.hypot(fx - L.x, fz - L.z) > L.r - 2.2) continue;
      const type = crop === 'mixed' ? (j & 1 ? 'carrots' : 'wheat') : crop;
      if (!this.fits(type, fx, fz, 0)) out.push({ type, x: fx, z: fz });
    }
    return out;
  }
  // Plant them (as many as you can pay for). Returns how many.
  farmAll(x, z, crop) {
    let n = 0;
    for (const f of this.farmSpots(x, z, crop)) {
      const price = BUILDS[f.type].price;
      if (this.w.gold < price || this.fits(f.type, f.x, f.z, 0)) continue;
      this.w.gold -= price;
      this.build(f.type, f.x, f.z, 0);
      n++;
    }
    if (n) this.w.emit('farmed', { n, crop });
    return n;
  }
  // Dig up every field on the land you're standing on (half the gold back)
  fieldsHere(x, z) { const L = this.landAt(x, z, -6); return L ? this.things.filter((t) => BUILDS[t.type].crop && this.landAt(t.x, t.z) === L) : []; }
  clearFields(x, z) {
    const list = this.fieldsHere(x, z);
    let back = 0;
    for (const t of list) {
      this.things.splice(this.things.indexOf(t), 1);
      back += Math.floor(BUILDS[t.type].price / 2);
    }
    if (list.length) { this.netDirty = true; this.w.gold += back; this.w.emit('unbuild', { what: 'wheat', def: BUILDS.wheat, gold: back }); }
    return list.length;
  }

  // Where the plot next to the land you're on would go: dir 0 east, 1 south, 2 west, 3 north
  plotSpot(x, z, dir) {
    const L = this.landAt(x, z, -6) || landArea(), a = dir * Math.PI / 2, d = L.r + PLOT_R - 4;
    return { x: Math.round(L.x + Math.cos(a) * d), z: Math.round(L.z + Math.sin(a) * d) };
  }
  // Why you can't buy a plot centered here ('' if you can)
  plotWhy(x, z, anyGold = false) {
    if (this.plots.length >= PLOT_MAX) return 'You own all the land you can';
    if (this.inLand(x, z)) return 'You already own that land';
    const g = groundAt(x, z);
    if (g.kind !== 'land') return 'Stand on open, flat ground';
    if (g.island && (g.island.town || g.island.city || g.island.camp)) return 'That belongs to the town';
    if (ISLANDS.some((is) => is.runway && onRunway(is.runway, x, z, 8))) return 'Not on the runway';
    if (!anyGold && this.w.gold < plotPrice(this.plots.length)) return `Need ${plotPrice(this.plots.length) - this.w.gold} more 🪙`;
    return '';
  }
  plotPriceNow() { return plotPrice(this.plots.length); }
  buyPlot(x, z) {
    if (this.plotWhy(x, z)) return false;
    this.w.gold -= plotPrice(this.plots.length);
    return this.addPlot(x, z);
  }
  addPlot(x, z, extra = {}) {
    const L = { x: Math.round(x), z: Math.round(z), r: PLOT_R };
    this.plots.push(L);
    this.netDirty = true;
    this.w.emit('landBought', { plot: L, n: this.plots.length, ...extra });
    return true;
  }

  // ---------------------------------------------------------------- bartering for land
  // Could you barter for the land this hero is standing on? (anything but
  // the reason you already own it / it's in a town / it's not land)
  barterSpot(h) {
    if (h.under || h.inJet || !h.alive || this.plots.length >= PLOT_MAX || this.atMine(h.x, h.z)) return false;
    const why = this.plotWhy(h.x, h.z, true);
    return !why;
  }
  // Anywhere out in the world: trade the landowner goods (and gold) for a
  // plot centered where you stand. What goods you'd hand over to make up
  // `value` gold: your spare goods (not what your workshops keep), the
  // biggest piles first. Returns { goods: { k: n }, worth }.
  barterGoods(value) {
    const spare = Object.entries(this.spare()).sort((a, b) => b[1] * GOODS[b[0]].price - a[1] * GOODS[a[0]].price);
    const goods = {};
    let worth = 0;
    for (const [k, have] of spare) {
      if (worth >= value) break;
      const each = GOODS[k].price * BARTER_BONUS;
      const n = Math.min(have, Math.ceil((value - worth) / each));
      if (n > 0) { goods[k] = n; worth += n * each; }
    }
    return { goods, worth: Math.floor(worth) };
  }
  // What all your spare goods are worth to a landowner
  barterWorth() { return Math.floor(Object.entries(this.spare()).reduce((a, [k, n]) => a + n * GOODS[k].price * BARTER_BONUS, 0)); }
  // Pay `ask` for the plot here: 'gold', 'goods', or 'mix' (goods, then gold
  // for the rest). Why not ('' if you can).
  barterWhy(x, z, ask, pay) {
    const why = this.plotWhy(x, z, true);
    if (why) return why;
    const worth = this.barterWorth();
    if (pay === 'gold' && this.w.gold < ask) return `Need ${ask - this.w.gold} more 🪙`;
    if (pay === 'goods' && worth < ask) return worth ? `Your spare goods are worth ${worth} 🪙 to them: they want ${ask}` : 'You have no spare goods to trade (make or dig some!)';
    if (pay === 'mix' && (!worth || worth + this.w.gold < ask)) return !worth ? 'You have no spare goods to trade' : `Need ${ask - worth - this.w.gold} more 🪙 worth`;
    return '';
  }
  barterPlot(x, z, ask, pay) {
    if (this.barterWhy(x, z, ask, pay)) return false;
    let gold = 0, goods = {};
    if (pay === 'gold') gold = ask;
    else {
      const b = this.barterGoods(ask);
      goods = b.goods;
      gold = pay === 'mix' ? Math.max(0, ask - b.worth) : 0;
    }
    this.w.gold -= gold;
    for (const [k, n] of Object.entries(goods)) this.bag[k] -= n;
    return this.addPlot(x, z, { barter: true, gold, goods });
  }

  // ---------------------------------------------------------------- placing
  // From the build menu: start placing a piece (or the pick-up tool)
  startPlacing(h, type) {
    // Start turned across your path (a fence goes across, not away from you)
    const across = Math.abs(Math.cos(h.face)) > Math.abs(Math.sin(h.face)) ? 1 : 0;
    h.placing = { type, rot: h.placing && h.placing.type === type ? h.placing.rot : across, ok: false, x: h.x, z: h.z, why: '', under: !!h.under };
    this.aim(h);
  }
  stopPlacing(h) { h.placing = null; }

  // Where the piece would go: in front of you, snapped to a half-meter grid
  // (fences to whole meters, so they line up end to end), and whether it fits.
  aim(h) {
    const p = h.placing, def = BUILDS[p.type];
    // Indoors: closer in front of you, on a finer grid (rooms are small)
    const inside = insideHome(h.x, h.z) || p.under;
    if (p.type === 'tube') p.rot = 0;
    const snap = p.type === 'fence' ? 1 : inside ? 0.25 : 0.5, ahead = p.under ? 2 : inside ? 1.6 : AHEAD;
    p.x = Math.round((h.x + Math.cos(h.face) * ahead) / snap) * snap;
    p.z = Math.round((h.z + Math.sin(h.face) * ahead) / snap) * snap;
    p.target = null;
    if (def.tool) {
      p.target = this.pick(p.x, p.z, p.under);
      p.ok = !!p.target;
      p.why = p.ok ? '' : 'Aim at something you built';
      return;
    }
    p.why = this.fits(p.type, p.x, p.z, p.rot, p.under);
    p.ok = !p.why && (this.w.gold >= def.price || this.hasBag(def));
    if (!p.why && !p.ok) p.why = `Need ${def.price - this.w.gold} more 🪙`;
  }
  hasBag(def) { return !!def.fromBag && (this.bag[def.fromBag] || 0) > 0; }

  // The walls of a walk-in building (the warehouse), as boxes in the world:
  // thin walls all round, with a doorway in the middle of its front (+x before turning)
  wallBoxes(type, x, z, rot) {
    const [W, D] = BUILDS[type].size, t = 0.3, door = 2.4, side = (D - door) / 2;
    const local = [
      [-W / 2 + t / 2, 0, t, D],                                  // back
      [0, -D / 2 + t / 2, W, t], [0, D / 2 - t / 2, W, t],        // sides
      [W / 2 - t / 2, -D / 2 + side / 2, t, side], [W / 2 - t / 2, D / 2 - side / 2, t, side],   // front, either side of the door
      // The shelves inside (render/ranch.js): along the back and both sides
      [-W / 2 + 0.75, 0, 0.9, D - 0.6], [0.15, -D / 2 + 0.65, 5.1, 0.9], [0.15, D / 2 - 0.65, 5.1, 0.9],
    ];
    const c = Math.round(Math.cos(rot * Math.PI / 2)), s = Math.round(Math.sin(rot * Math.PI / 2));
    return local.map(([lx, lz, bw, bd]) => {
      const odd = rot % 2;
      return { x: x + lx * c + lz * s, z: z - lx * s + lz * c, w: odd ? bd : bw, d: odd ? bw : bd, box: true, r: Math.hypot(bw, bd) / 2 };
    });
  }

  // Indoors: is there still a way (for someone 0.4 m wide) from the door to
  // the bed, with an extra box in the room? Boxes are [x, z, w, d] in the
  // house's own space.
  homeOpen(extra) {
    const boxes = [...HOME_FIXED, ...this.things.filter((t) => !t.under && BUILDS[t.type].indoor && BUILDS[t.type].solid).map((t) => [t.x - HOME.x, t.z - HOME.z, t.w, t.d])];
    if (extra) boxes.push(extra);
    const S = 0.25, R = 0.4, X = HOME.w / 2 - 0.2, Z = HOME.d / 2 - 0.2;
    const nx = Math.floor((2 * X) / S) + 1, nz = Math.floor((2 * Z) / S) + 1;
    const free = (i, j) => {
      const x = -X + i * S, z = -Z + j * S;
      if (Math.abs(x) > X - R || (Math.abs(z) > Z - R && !(z > 0 && Math.abs(x) < HOME.door / 2 - R))) return false;
      return !boxes.some(([bx, bz, bw, bd]) => Math.abs(x - bx) < bw / 2 + R && Math.abs(z - bz) < bd / 2 + R);
    };
    const start = [Math.round(X / S), nz - 1], seen = new Uint8Array(nx * nz), q = [start];
    if (!free(...start)) return false;
    seen[start[0] * nz + start[1]] = 1;
    for (let k = 0; k < q.length; k++) {
      const [i, j] = q[k], x = -X + i * S, z = -Z + j * S;
      if (x > -2.6 && x < -1.7 && z > -3.1 && z < -0.7) return true;   // beside the bed
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const p = i + a, r = j + b;
        if (p < 0 || r < 0 || p >= nx || r >= nz || seen[p * nz + r] || !free(p, r)) continue;
        seen[p * nz + r] = 1; q.push([p, r]);
      }
    }
    return false;
  }

  // Why a piece can't go here ('' if it can)
  fits(type, x, z, rot, under = false) {
    const def = BUILDS[type], w = this.w;
    const [bw, bd] = def.size ? (rot % 2 ? [def.size[1], def.size[0]] : def.size) : [0.8, 0.8];
    if (under) return this.fitsUnder(def, x, z, bw, bd);
    // Furniture: inside the house, off the furniture that's already there,
    // and never blocking the way from the door to the bed
    if (def.indoor) {
      const lx = x - HOME.x, lz = z - HOME.z;
      if (Math.abs(lx) + bw / 2 > HOME.w / 2 - 0.2 || Math.abs(lz) + bd / 2 > HOME.d / 2 - 0.2) return 'Furniture goes inside your house';
      if (!def.flat && HOME_FIXED.some(([fx, fz, fw, fd]) => Math.abs(lx - fx) < (fw + bw) / 2 && Math.abs(lz - fz) < (fd + bd) / 2)) return 'Something is in the way';
      for (const t of this.things) {
        if (t.under || def.flat || BUILDS[t.type].flat) continue;   // rugs go under things
        if (Math.abs(x - t.x) < (t.w + bw) / 2 - 0.02 && Math.abs(z - t.z) < (t.d + bd) / 2 - 0.02) return 'Something is in the way';
      }
      if (def.solid && !this.homeOpen([lx, lz, bw, bd])) return 'That would block the way to your bed';
      if (def.solid) for (const x2 of w.heroes) if (Math.abs(x2.x - x) < bw / 2 + 0.4 && Math.abs(x2.z - z) < bd / 2 + 0.4) return 'You\'re standing there';
      return '';
    }
    const mine = def.mine && this.atMine(x, z);
    if (def.mineOnly && !this.atMine(x, z)) return 'Only in your mine (dig one first with the excavator or a blasting charge)';
    if (!this.inLand(x, z, Math.max(bw, bd) / 2) && !mine) return def.mine ? 'On your land or in your mine' : 'Only on your land';
    if (!mine && [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]].some(([a, b]) => groundAt(x + a * bw / 2, z + b * bd / 2).kind === 'sea')) return 'Not in the water';
    // Not in the house, and not right in front of its door
    if (Math.abs(x - HOME.x) < HOME.w / 2 + bw / 2 + 0.3 && Math.abs(z - HOME.z) < HOME.d / 2 + bd / 2 + 0.3) return 'Too close to the house';
    if (Math.abs(x - HOME.x) < 1.8 + bw / 2 && z > HOME.z && z - bd / 2 < HOME.z + HOME.d / 2 + 2.6) return 'Keep the door clear';
    // Not on top of trees, hills or anything already built
    if (w.solids.some((s) => !s.ranch && (s.box ? Math.abs(x - s.x) < s.w / 2 + bw / 2 && Math.abs(z - s.z) < s.d / 2 + bd / 2 : Math.hypot(s.x - x, s.z - z) < s.r + Math.min(bw, bd) / 2))) return 'Something is in the way';
    for (const t of this.things) {
      if (t.under) continue;
      if (Math.abs(x - t.x) < (t.w + bw) / 2 - 0.05 && Math.abs(z - t.z) < (t.d + bd) / 2 - 0.05) return 'Something is in the way';
    }
    if (def.animal && this.animals.length >= 24) return 'Your land is full of animals!';
    // Not on top of you or your friend (you'd be stuck inside it)
    if (def.solid) for (const x2 of w.heroes) if (Math.abs(x2.x - x) < bw / 2 + 0.45 && Math.abs(x2.z - z) < bd / 2 + 0.45) return 'You\'re standing there';
    if (def.walls) for (const b of this.wallBoxes(type, x, z, rot)) for (const x2 of w.heroes) if (Math.abs(x2.x - b.x) < b.w / 2 + 0.45 && Math.abs(x2.z - b.z) < b.d / 2 + 0.45) return 'You\'re standing there';
    return '';
  }

  // Underground: inside the dug-out tunnel, clear of the ladders, off
  // everything else down there, and not on top of anyone
  fitsUnder(def, x, z, bw, bd) {
    const T = this.w.tunnels;
    if (!underOk(def)) return 'That can\'t go underground (it needs the sun)';
    const hx = bw / 2 - 0.05, hz = bd / 2 - 0.05;
    const spots = [[0, 0], [-hx, -hz], [hx, -hz], [-hx, hz], [hx, hz], [-hx, 0], [hx, 0], [0, -hz], [0, hz]];
    if (!spots.every(([a, b]) => T.cellAt(x + a, z + b))) return 'It has to fit inside your tunnel';
    if (!spots.every(([a, b]) => T.lowAt(x + a, z + b) === T.lowAt(x, z))) return 'Put it on one level, not across a step';
    if (!def.flat && T.holes.some((c) => Math.abs(x - T.center(c.i)) < bw / 2 + 0.6 && Math.abs(z - (T.center(c.j) - 0.3)) < bd / 2 + 0.6)) return 'Keep the ladder clear';
    for (const t of this.things) {
      if (!t.under || def.flat || BUILDS[t.type].flat) continue;
      if (Math.abs(x - t.x) < (t.w + bw) / 2 - 0.02 && Math.abs(z - t.z) < (t.d + bd) / 2 - 0.02) return 'Something is in the way';
    }
    if (def.solid) for (const h of this.w.heroes) if (h.under && Math.abs(h.x - x) < bw / 2 + 0.4 && Math.abs(h.z - z) < bd / 2 + 0.4) return 'You\'re standing there';
    return '';
  }

  pick(x, z, under = false) {
    let best = null, bd = 1.6;
    for (const t of this.things) { if (!!t.under !== under) continue; const d = Math.max(0, Math.abs(x - t.x) - t.w / 2) + Math.max(0, Math.abs(z - t.z) - t.d / 2); if (d < bd) { bd = d; best = t; } }
    if (!under) for (const a of this.animals) { const d = Math.hypot(a.x - x, a.z - z) - 0.5; if (d < bd) { bd = d; best = a; } }
    return best;
  }

  place(h) {
    const p = h.placing, def = BUILDS[p.type], w = this.w;
    this.aim(h);
    if (!p.ok) { w.emit('nope', { why: 'build', text: p.why, hero: h }); return; }
    if (def.tool) { this.removeThing(p.target); return; }
    if (this.hasBag(def)) this.bag[def.fromBag]--;   // one you made yourself
    else w.gold -= def.price;
    this.build(p.type, p.x, p.z, p.rot, h.face + Math.PI, p.under ? { under: true } : {});
    w.emit('build', { hero: h, what: p.type, def });
    this.aim(h);   // keep placing more of the same (handy for fences)
  }

  // Put a piece down (no checks, no gold): placing, loading a save, tests
  build(type, x, z, rot = 0, face = 0, extra = {}) {
    const def = BUILDS[type], w = this.w;
    if (def.animal) {
      const a = { id: w.nextId++, type, x, z, face, home: { x, z }, t: 0, stock: 0, goT: 2, tx: x, tz: z, moving: false, walk: 0, ...extra };
      this.animals.push(a);
      return a;
    }
    const [bw, bd] = rot % 2 ? [def.size[1], def.size[0]] : def.size;
    const t = { id: w.nextId++, type, x, z, rot, w: bw, d: bd, t: 0, stock: 0, busy: !def.needs, ...extra };
    if (def.ores && !t.kind) t.kind = def.deep ? deepOre(t.depth || 0) : rollOre(def);
    this.things.push(t);
    this.netDirty = true;
    if (def.solid) { t.solid = { x: t.x, z: t.z, w: bw, d: bd, box: true, r: Math.hypot(bw, bd) / 2, ranch: t.id }; if (!t.under) w.solids.push(t.solid); }
    if (def.walls) { t.walls = this.wallBoxes(type, x, z, rot).map((b) => ({ ...b, ranch: t.id })); w.solids.push(...t.walls); }
    return t;
  }

  removeThing(t) {
    const w = this.w, def = BUILDS[t.type];
    if (this.things.includes(t)) {
      this.things.splice(this.things.indexOf(t), 1);
      this.netDirty = true;
      if (t.solid && w.solids.includes(t.solid)) w.solids.splice(w.solids.indexOf(t.solid), 1);
      for (const b of t.walls || []) w.solids.splice(w.solids.indexOf(b), 1);
    } else this.animals.splice(this.animals.indexOf(t), 1);
    const back = Math.floor(def.price / 2);
    w.gold += back;
    w.emit('unbuild', { what: t.type, def, gold: back });
  }

  // On foot, every frame. Returns true while you're placing (so A / B place
  // and stop instead of attacking and rolling).
  handle(h, s) {
    if (s.camToggle && !h.inBuilding) {
      if (h.under || this.inLand(h.x, h.z, -6) || this.atMine(h.x, h.z)) { this.w.emit('buildOpen', { hero: h, mine: !h.under && !this.inLand(h.x, h.z, -6) }); return true; }
      if (h.placing) { this.stopPlacing(h); return true; }
      // Anywhere else out in the world: barter for the land you're on
      if (!h.inBuilding && this.barterSpot(h)) { this.w.emit('buildOpen', { hero: h, barter: true }); return true; }
    }
    const p = h.placing;
    if (!p) return false;
    if (p.under ? !h.under : (h.under || (!this.inLand(h.x, h.z, -10) && !(BUILDS[p.type].mine && this.atMine(h.x, h.z, 4))))) { this.stopPlacing(h); return false; }   // walked away (or climbed in or out)
    if (s.slipL) p.rot = (p.rot + 3) % 4;
    if (s.slipR) p.rot = (p.rot + 1) % 4;
    this.aim(h);
    if (p.type === 'tube') {
      if (s.jab) { p.laying = !p.laying; p.last = null; }
      if (p.laying) this.layTubes(h);
    } else if (s.jab) this.place(h);
    if (s.cross || s.pause) this.stopPlacing(h);
    return true;
  }

  // Laying tubes: from the last tube you laid toward where you're aiming, a
  // meter at a time (straight lines and corners, never diagonal gaps)
  layTubes(h) {
    const p = h.placing, w = this.w, under = !!p.under;
    if (!p.last) {
      const old = this.things.find((t) => t.type === 'tube' && !!t.under === under && Math.abs(t.x - p.x) < 0.6 && Math.abs(t.z - p.z) < 0.6);
      if (old) { p.last = { x: old.x, z: old.z }; return; }
      if (!this.layOne(h, p.x, p.z, true)) { if (p.why) { w.emit('nope', { why: 'build', text: p.why, hero: h }); p.laying = false; } return; }
      p.last = { x: p.x, z: p.z };
      return;
    }
    for (let k = 0; k < 4; k++) {
      const dx = p.x - p.last.x, dz = p.z - p.last.z;
      if (Math.max(Math.abs(dx), Math.abs(dz)) < 1) return;
      const n = Math.abs(dx) >= Math.abs(dz) ? { x: p.last.x + Math.sign(dx), z: p.last.z } : { x: p.last.x, z: p.last.z + Math.sign(dz) };
      const old = this.things.find((t) => t.type === 'tube' && !!t.under === under && Math.abs(t.x - n.x) < 0.6 && Math.abs(t.z - n.z) < 0.6);
      if (old) { p.last = { x: old.x, z: old.z }; continue; }
      const why = this.fits('tube', n.x, n.z, 0, under);
      if (why) return;   // something's in the way (a machine, say): the tube stops at it
      if (w.gold < BUILDS.tube.price) { p.laying = false; w.emit('nope', { why: 'build', text: 'Out of gold for tubes', hero: h }); return; }
      this.layOne(h, n.x, n.z, false);
      p.last = n;
    }
  }
  layOne(h, x, z, first) {
    const under = !!h.placing.under;
    if (this.fits('tube', x, z, 0, under) || this.w.gold < BUILDS.tube.price) return false;
    this.w.gold -= BUILDS.tube.price;
    this.build('tube', x, z, 0, 0, under ? { under: true } : {});
    this.w.emit(first ? 'build' : 'tubeLaid', { hero: h, what: 'tube', def: BUILDS.tube });
    return true;
  }

  // ---------------------------------------------------------------- making things
  update(dt) {
    const w = this.w, hub = this.has('hub');
    for (const t of this.things) {
      const def = BUILDS[t.type];
      if (def.deep) t.depth = Math.min(BORE_MAX, (t.depth || 0) + BORE_SPEED * dt);   // the deep drill bores on down
      if (!def.makes || t.stock >= def.max) continue;
      // Workshops that need something take it from your bag to start
      if (!t.busy) {
        const box = t.inbox || {};   // what the tubes brought it, then your bag
        if (!Object.entries(def.needs || {}).every(([k, n]) => (box[k] || 0) + Math.max(0, this.bag[k] || 0) >= n)) continue;
        for (const [k, n] of Object.entries(def.needs || {})) { const a = Math.min(n, box[k] || 0); if (a) box[k] -= a; if (n > a) this.bag[k] -= n - a; }
        t.busy = true;
      }
      if (wears(def)) { const c = t.cond ?? 1; t.cond = Math.max(0, c - dt / WEAR); if (c > 0 && t.cond === 0) w.emit('worn', { what: t.type, def }); }   // machines wear out as they work
      t.t += dt * (def.crop && this.watered ? 1.5 : 1) * (hub ? HUB_SPEED : 1) * speedOf(t);   // farm robots water the fields; the hub speeds everything up
      if (t.t >= def.every) {
        t.t = 0;
        if (def.ores && !t.stock) t.kind = def.deep ? deepOre(t.depth || 0) : rollOre(def);   // an empty drill starts on a new seam
        t.stock += def.crop ? def.max * (this.has('silo') ? 2 : 1) : 1;      // a field ripens all at once (twice as much with a silo)
        t.busy = !def.needs;
      }
    }
    this.watered = this.animals.some((a) => BUILDS[a.type].helper);
    for (const a of this.animals) this.updateAnimal(a, dt);
    this.updateTubes(dt);
    updateCities(this, dt);
    this.autoSell(dt);
    this.updateIndustry(dt);
    // A warehouse on your land: everything that's ready gets carried in
    if (this.things.some((t) => t.type === 'warehouse') && (this.storeT = (this.storeT ?? STORE_EVERY) - dt) <= 0) {
      this.storeT = STORE_EVERY;
      const got = {};
      for (const t of [...this.things, ...this.animals]) {
        if (!t.stock) continue;
        const kind = kindOf(t);
        got[kind] = (got[kind] || 0) + t.stock;
        this.bag[kind] = (this.bag[kind] || 0) + t.stock;
        t.stock = 0;
        if (BUILDS[t.type].crop) t.t = 0;
      }
      if (Object.keys(got).length) w.emit('stored', { got, text: Object.entries(got).map(([k, n]) => `${GOODS[k].icon}${n}`).join(' ') });
    }
    // Collect: walk up to anything that has made something
    for (const h of w.heroes) {
      if (!h.alive || h.inJet || h.inBuilding || (!h.under && !this.inLand(h.x, h.z, -3) && !this.atMine(h.x, h.z, 2))) continue;
      for (const t of [...this.things, ...this.animals]) {
        if ((!t.stock && !((t.cond ?? 1) < FIX_AT)) || !!t.under !== !!h.under) continue;   // in your tunnels: only what's down there
        const near = t.w ? Math.max(0, Math.abs(h.x - t.x) - t.w / 2) + Math.max(0, Math.abs(h.z - t.z) - t.d / 2) < REACH - 1 : Math.hypot(h.x - t.x, h.z - t.z) < REACH;
        if (!near) continue;
        if ((t.cond ?? 1) < FIX_AT) { t.cond = 1; w.emit('botFixed', { what: t.type, def: BUILDS[t.type], hero: h }); }   // you fix it yourself
        if (!t.stock) continue;
        const kind = kindOf(t), n = t.stock;
        this.bag[kind] = (this.bag[kind] || 0) + n;
        t.stock = 0;
        if (BUILDS[t.type].crop) t.t = 0;       // replanted
        w.emit('harvest', { hero: h, kind, n, good: GOODS[kind], x: t.x, z: t.z });
      }
    }
  }

  // ---------------------------------------------------------------- tubes
  // Which machines are linked: tubes and machines whose sides touch (or
  // nearly: machines sit on a half-meter grid) join up. Worked out again only
  // when something's built or picked up. Each tube also gets its `arms`:
  // [dir (0 east, 1 south, 2 west, 3 north), length] to draw (render/ranch.js).
  nets() {
    if (!this.netDirty && this.netList) return this.netList;
    this.netDirty = false;
    const nodes = this.things.filter(linkable), n = nodes.length, adj = nodes.map(() => []);
    for (const t of nodes) { t.net = null; if (t.type === 'tube') t.arms = []; }
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const a = nodes[i], b = nodes[j];
      if (!!a.under !== !!b.under) continue;
      const gx = Math.abs(a.x - b.x) - (a.w + b.w) / 2, gz = Math.abs(a.z - b.z) - (a.d + b.d) / 2;
      const tol = a.type === 'tube' && b.type === 'tube' ? 0.05 : 0.55;
      const side = gx <= tol && gx > -0.3 && gz <= -0.2 ? 'x' : gz <= tol && gz > -0.3 && gx <= -0.2 ? 'z' : null;
      if (!side) continue;
      adj[i].push(j); adj[j].push(i);
      for (const [t, o, g] of [[a, b, side === 'x' ? gx : gz], [b, a, side === 'x' ? gx : gz]]) {
        if (t.type !== 'tube') continue;
        const dir = side === 'x' ? (o.x > t.x ? 0 : 2) : (o.z > t.z ? 1 : 3);
        t.arms.push([dir, 0.5 + Math.max(0, g)]);
      }
    }
    // A factory hub links every machine its conveyor belts reach, just as if
    // they were all on tubes (and joins up the tube networks they're on)
    const hubs = nodes.filter((t) => t.type === 'hub' && !t.under);
    if (hubs.length) for (let j = 0; j < n; j++) {
      const t = nodes[j], hub = t.type !== 'hub' && t.type !== 'tube' && this.hubFor(t, hubs);
      if (hub) { const i = nodes.indexOf(hub); adj[i].push(j); adj[j].push(i); }
    }
    const seen = new Uint8Array(n), list = [];
    for (let i = 0; i < n; i++) {
      if (seen[i]) continue;
      const q = [i], members = [];
      seen[i] = 1;
      for (let k = 0; k < q.length; k++) { const t = nodes[q[k]]; if (t.type !== 'tube') members.push(t); for (const j of adj[q[k]]) if (!seen[j]) { seen[j] = 1; q.push(j); } }
      if (members.length < 2) continue;
      const net = { members, size: q.length };
      for (const k of q) nodes[k].net = net;
      list.push(net);
    }
    this.netVersion = (this.netVersion || 0) + 1;
    return (this.netList = list);
  }

  // The hub whose conveyor belts reach this thing (render/ranch.js draws them):
  // on the surface of your land, not down in your mine, within HUB_REACH m
  hubFor(t, hubs = this.things.filter((o) => o.type === 'hub' && !o.under)) {
    const T = this.w.tunnels;
    if (t.under || !this.inLand(t.x, t.z) || (T && T.pitDepthAt(t.x, t.z))) return null;
    let hub = null, bd = HUB_REACH;
    for (const h of hubs) { const d = Math.hypot(h.x - t.x, h.z - t.z); if (d <= bd) { bd = d; hub = h; } }
    return hub;
  }

  // Every NET_EVERY seconds, along each network: what's made goes first to
  // the workshops that need it (up to INBOX loads each), then on to a
  // seller (sold at once), the freight depot (on the next truck) or a
  // warehouse / hub (your bag). With nowhere to go it waits to be collected.
  updateTubes(dt) {
    if ((this.netT = (this.netT ?? NET_EVERY) - dt) > 0) return;
    this.netT = NET_EVERY;
    const sold = this.tubeSold || (this.tubeSold = {});
    for (const net of this.nets()) {
      const outs = net.members.filter((t) => LINKS[t.type]);
      for (const src of net.members) {
        if (!src.stock || !BUILDS[src.type].makes) continue;
        const k = kindOf(src);
        for (const dst of net.members) {
          const need = dst !== src && (BUILDS[dst.type].needs || {})[k];
          if (!need || !src.stock) continue;
          const box = dst.inbox || (dst.inbox = {}), move = Math.min(src.stock, need * INBOX - (box[k] || 0));
          if (move > 0) { box[k] = (box[k] || 0) + move; src.stock -= move; }
        }
        if (!src.stock || !outs.length) { if (BUILDS[src.type].crop && !src.stock) src.t = 0; continue; }
        const out = outs.find((o) => o.type === 'stall') || outs[0], n = src.stock;
        src.stock = 0;
        if (BUILDS[src.type].crop) src.t = 0;
        if (out.type === 'stall') { sold[k] = (sold[k] || 0) + n; this.w.gold += GOODS[k].price * n; this.sales = (this.sales || 0) + GOODS[k].price * n; }
        else if (out.type === 'depot') { const L = out.load || (out.load = {}); L[k] = (L[k] || 0) + n; }
        else this.bag[k] = (this.bag[k] || 0) + n;
      }
    }
    // Tell you what the tubes sold, now and then (not every second)
    if ((this.tubeSayT = (this.tubeSayT ?? 8) - NET_EVERY) <= 0) {
      this.tubeSayT = 8;
      if (Object.keys(sold).length) {
        const gold = Object.entries(sold).reduce((a, [k, n]) => a + GOODS[k].price * n, 0);
        this.w.emit('autoSold', { gold, sold: { ...sold }, tubes: true, text: Object.entries(sold).map(([k, n]) => `${GOODS[k].icon}${n}`).join(' ') });
      }
      this.tubeSold = {};
    }
  }

  // The auto-sell stall: every SELL_EVERY seconds it sells everything in
  // your bag at the normal price, except what your workshops use (so the oven
  // still gets its wheat and eggs) and chairs (for your house).
  autoSell(dt) {
    if (!this.things.some((t) => t.type === 'stall')) return;
    if ((this.sellT = (this.sellT ?? SELL_EVERY) - dt) > 0) return;
    this.sellT = SELL_EVERY;
    let gold = 0;
    const sold = {};
    for (const [k, n] of Object.entries(this.spare())) {
      gold += GOODS[k].price * n;
      sold[k] = n;
      this.bag[k] -= n;
    }
    if (!gold) return;
    this.w.gold += gold;
    this.sales = (this.sales || 0) + gold;
    this.w.emit('autoSold', { gold, sold, text: Object.entries(sold).map(([k, n]) => `${GOODS[k].icon}${n}`).join(' ') });
  }

  // In or right next to your open-pit mine (game/tunnels.js pits), within `pad` blocks
  atMine(x, z, pad = 1) {
    const T = this.w.tunnels;
    if (!T || !T.pits.size) return false;
    const i = Math.floor(x / 3.5), j = Math.floor(z / 3.5);
    for (let a = -pad; a <= pad; a++) for (let b = -pad; b <= pad; b++) if (T.pits.has((i + a) + ',' + (j + b))) return true;
    return false;
  }
  has(type) { return this.things.some((t) => t.type === type); }
  // What selling machines leave in your bag: chairs (for your house), and a
  // stock of what your workshops use: KEEP of each, or what they all take at
  // once if that's more (so the smelter always has iron and coal waiting)
  keepMap() {
    const keep = { chair: Infinity };
    const use = {};
    for (const t of this.things) for (const [k, n] of Object.entries(BUILDS[t.type].needs || {})) use[k] = (use[k] || 0) + n;
    for (const [k, n] of Object.entries(use)) keep[k] = Math.max(KEEP, n * 2);
    return keep;
  }
  // What the sellers can sell: everything over what they keep
  spare() {
    const keep = this.keepMap(), out = {};
    for (const [k, n] of Object.entries(this.bag)) {
      const c = n - (keep[k] || 0);
      if (c > 0 && GOODS[k]) out[k] = c;
    }
    return out;
  }

  // ---------------------------------------------------------------- industrial
  updateIndustry(dt) {
    const w = this.w;
    for (const t of [...this.things]) {
      // 💣 Blasting charges: the fuse burns down, then boom
      if (t.type === 'blast') {
        t.t += dt;
        if (t.t >= FUSE) {
          this.things.splice(this.things.indexOf(t), 1);
          this.netDirty = true;
          if (w.tunnels) { if (t.under) w.tunnels.blastUnder(t.x, t.z, w.hero); else w.tunnels.blast(t.x, t.z, w.hero); }
        }
      }
      // ☢️ The mining nuke: counts down (out loud for the last 5), then goes off
      if (t.type === 'nuke') {
        const before = Math.ceil(NUKE_FUSE - t.t);
        t.t += dt;
        const left = Math.ceil(NUKE_FUSE - t.t);
        if (left < before && left > 0 && left <= 5) w.emit('nukeCount', { left });
        if (t.t >= NUKE_FUSE) {
          this.things.splice(this.things.indexOf(t), 1);
          if (t.solid && w.solids.includes(t.solid)) w.solids.splice(w.solids.indexOf(t.solid), 1);
          this.netDirty = true;
          if (w.tunnels) w.tunnels.nuke(t.x, t.z, w.hero);
        }
      }
      // 🚛 The freight truck: loads up at the depot, drives off to the city,
      // comes back with 1.5x what it'd sell for here
      if (t.type === 'depot') {
        const tr = t.trip || (t.trip = { away: false, t: 0, cargo: null, gold: 0 });
        tr.t += dt;
        if (!tr.away && tr.t >= FREIGHT_LOAD) {
          const spare = this.spare(), load = t.load || {}, cargo = {};
          let n = 0, gold = 0;
          for (const c of [...Object.values(spare), ...Object.values(load)]) n += c;
          if (n >= FREIGHT_MIN) {
            for (const [k, c] of Object.entries(spare)) { cargo[k] = c; gold += GOODS[k].price * c; this.bag[k] -= c; }
            for (const [k, c] of Object.entries(load)) { if (!(c > 0) || !GOODS[k]) continue; cargo[k] = (cargo[k] || 0) + c; gold += GOODS[k].price * c; }   // what came down the tubes
            t.load = {};
            Object.assign(tr, { away: true, t: 0, cargo, gold: Math.round(gold * 1.5) });
            w.emit('freightOut', { text: Object.entries(cargo).map(([k, c]) => `${GOODS[k].icon}${c}`).join(' ') });
          } else tr.t = FREIGHT_LOAD * 0.5;   // not enough to send yet: wait a bit more
        } else if (tr.away && tr.t >= FREIGHT_TRIP) {
          w.gold += tr.gold;
          this.sales = (this.sales || 0) + tr.gold;
          w.emit('freightBack', { gold: tr.gold });
          Object.assign(tr, { away: false, t: 0, cargo: null, gold: 0 });
        }
      }
    }
    // 🐄 Milking parlor: cows milked by machine, straight into your bag
    // 🌾 Grain silo: ripe fields harvested by the combine, straight in too
    // 🏭 Factory hub: the conveyor belts bring in everything, every HUB_EVERY seconds
    const parlor = this.has('parlor'), silo = this.has('silo'), hub = this.has('hub');
    const belts = hub && (this.hubT = (this.hubT ?? HUB_EVERY) - dt) <= 0;
    if (belts) this.hubT = HUB_EVERY;
    if (parlor || silo || hub) {
      const got = this.autoGot || (this.autoGot = {});
      for (const t of [...this.animals, ...this.things]) {
        if (!t.stock || !(belts || (parlor && t.type === 'cow') || (silo && BUILDS[t.type].crop))) continue;
        if (t.net && !(parlor && t.type === 'cow') && !(silo && BUILDS[t.type].crop)) continue;   // on tubes: they take care of it
        const k = kindOf(t);
        got[k] = (got[k] || 0) + t.stock;
        this.bag[k] = (this.bag[k] || 0) + t.stock;
        t.stock = 0;
        if (BUILDS[t.type].crop) t.t = 0;
      }
      if ((this.autoT = (this.autoT ?? 10) - dt) <= 0) {
        this.autoT = 10;
        if (Object.keys(got).length) w.emit('industry', { text: Object.entries(got).map(([k, n]) => `${GOODS[k].icon}${n}`).join(' ') });
        this.autoGot = {};
      }
    }
  }

  // A farm robot: hovers (over fences) to whatever has something ready,
  // picks it up into your bag, then floats back near where it was put.
  updateHelper(a, dt) {
    if (a.carry) { a.carry.t -= dt; if (a.carry.t <= 0) a.carry = null; }
    a.lookT = (a.lookT || 0) - dt;
    if (a.lookT <= 0) {
      a.lookT = 0.5;
      let best = null, bd = Infinity;
      for (const t of [...this.things, ...this.animals]) {
        if (!t.stock || t === a) continue;
        if (this.animals.some((o) => o !== a && o.job === t.id)) continue;   // another robot's on it
        if (t.under || !this.inLand(t.x, t.z) || this.landAt(t.x, t.z) !== this.landAt(a.home.x, a.home.z)) continue;   // only on its own patch of land
        const d = Math.hypot(t.x - a.x, t.z - a.z);
        if (d < bd) { bd = d; best = t; }
      }
      a.job = best ? best.id : null;
      if (!best && Math.hypot(a.tx - a.x, a.tz - a.z) < 0.3) {   // nothing to do: drift about home
        const ang = Math.random() * Math.PI * 2, d = Math.random() * 3;
        a.tx = a.home.x + Math.cos(ang) * d; a.tz = a.home.z + Math.sin(ang) * d;
      }
    }
    const job = a.job && [...this.things, ...this.animals].find((t) => t.id === a.job);
    if (job) { a.tx = job.x; a.tz = job.z; }
    const dx = a.tx - a.x, dz = a.tz - a.z, d = Math.hypot(dx, dz);
    const reach = job && job.w ? Math.max(job.w, job.d) / 2 + 0.4 : 0.6;
    if (job && d < reach && job.stock) {
      const kind = kindOf(job), n = job.stock;
      this.bag[kind] = (this.bag[kind] || 0) + n;
      job.stock = 0;
      if (BUILDS[job.type].crop) job.t = 0;
      a.carry = { kind, n, t: 1.2 };
      a.job = null; a.lookT = 0;
      this.w.emit('helped', { kind, n, good: GOODS[kind], x: a.x, z: a.z });
    }
    a.moving = d > (job ? reach * 0.8 : 0.3);
    if (!a.moving) return;
    a.face = Math.atan2(dz, dx);
    const step = Math.min(d, ROBOT_SPEED * (job ? 1 : 0.4) * dt);
    a.x += (dx / d) * step; a.z += (dz / d) * step;
    if (!this.inLand(a.x, a.z, 0.5)) {   // stay on your land (the nearest bit of it)
      let L = null, bd = Infinity;
      for (const c of this.lands()) { const e = Math.hypot(a.x - c.x, a.z - c.z) - c.r; if (e < bd) { bd = e; L = c; } }
      const k = (L.r - 0.5) / Math.hypot(a.x - L.x, a.z - L.z); a.x = L.x + (a.x - L.x) * k; a.z = L.z + (a.z - L.z) * k;
    }
    a.walk += step * 3;
  }

  updateAnimal(a, dt) {
    const def = BUILDS[a.type], w = this.w;
    if (def.helper) { this.updateHelper(a, dt); return; }
    if (def.worker) { updateWorker(this, a, dt); return; }
    if (def.warbot) { updateWarbot(this, a, dt); return; }
    if (a.stock < def.max) { a.t += dt * (a.type === 'cow' && this.has('parlor') ? 2 : 1) * (this.has('hub') ? HUB_SPEED : 1); if (a.t >= def.every) { a.t = 0; a.stock++; } }
    // Wander around where it was put (fences keep it in)
    a.goT -= dt;
    if (a.goT <= 0) {
      a.goT = 2 + Math.random() * 5;
      const ang = Math.random() * Math.PI * 2, d = Math.random() * 5;
      a.tx = a.home.x + Math.cos(ang) * d; a.tz = a.home.z + Math.sin(ang) * d;
      a.moving = Math.random() < 0.6;
    }
    a.moving = a.moving && Math.hypot(a.tx - a.x, a.tz - a.z) > 0.3;
    if (!a.moving) return;
    const dir = Math.atan2(a.tz - a.z, a.tx - a.x);
    a.face = dir;
    const sp = ANIMAL_SPEED * (a.type === 'chicken' ? 1.3 : a.type === 'cow' ? 0.7 : 1);
    const nx = a.x + Math.cos(dir) * sp * dt, nz = a.z + Math.sin(dir) * sp * dt;
    const r = a.type === 'cow' ? 0.6 : a.type === 'chicken' ? 0.2 : 0.4;
    if (!this.inLand(nx, nz, 1) || w.blocked(nx, nz, r)) { a.moving = false; a.goT = 0.5; return; }
    a.x = nx; a.z = nz;
    a.walk += sp * dt * 3;
  }

  // ---------------------------------------------------------------- saving (game/save.js)
  save() {
    return {
      things: this.things.map((t) => ({ type: t.type, x: t.x, z: t.z, rot: t.rot, t: Math.round(t.t), stock: t.stock, busy: t.busy, ...(t.kind ? { kind: t.kind } : {}), ...(t.under ? { under: 1 } : {}), ...(t.trip ? { trip: t.trip } : {}), ...(t.depth ? { depth: Math.round(t.depth) } : {}), ...(t.inbox ? { inbox: t.inbox } : {}), ...(t.load ? { load: t.load } : {}), ...(t.cond != null && t.cond < 1 ? { cond: +t.cond.toFixed(3) } : {}) })),
      animals: this.animals.map((a) => ({ type: a.type, x: a.x, z: a.z, hx: a.home.x, hz: a.home.z, t: Math.round(a.t), stock: a.stock })),
      bag: Object.entries(inTransit(this)).reduce((b, [k, n]) => ({ ...b, [k]: (b[k] || 0) + n }), { ...this.bag }),   // (and what robots are taking to town)
      ...(this.grown ? { grown: this.grown } : {}),
      ...(this.plots.length ? { plots: this.plots.map((L) => ({ x: L.x, z: L.z, r: L.r, ...(L.city ? { city: { name: L.city.name, bldgs: L.city.bldgs.map(({ solid, said, ...b }) => ({ ...b, prog: +b.prog.toFixed(3) })) } } : {}) })) } : {}),
    };
  }
  load(d) {
    this.grown = Math.min(GROW_MAX, Math.max(0, d.grown | 0));
    landArea().r = LAND_R + this.grown * GROW_R;
    this.plots = (Array.isArray(d.plots) ? d.plots : []).filter((L) => L && isFinite(L.x) && isFinite(L.z)).slice(0, PLOT_MAX).map((L) => ({ x: +L.x, z: +L.z, r: PLOT_R, ...(L.city && Array.isArray(L.city.bldgs) ? { city: { name: String(L.city.name || 'Robo City'), bldgs: L.city.bldgs.filter((b) => b && isFinite(b.x) && isFinite(b.z) && b.w > 0 && b.d > 0 && b.h > 0).map((b) => ({ kind: b.kind === 'tower' ? 'tower' : 'shop', x: +b.x, z: +b.z, w: +b.w, d: +b.d, h: +b.h, color: b.color | 0, price: b.price | 0, time: +b.time || 30, rent: b.rent | 0, prog: Math.min(1, Math.max(0, +b.prog || 0)), paid: !!b.paid, said: +b.prog >= 1 })) } } : {}) }));
    for (const s of d.things || []) {
      const def = BUILDS[s.type];
      if (!def || !def.size) continue;
      this.build(s.type, s.x, s.z, s.rot | 0, 0, { t: s.t || 0, stock: s.stock | 0, busy: s.busy ?? !def.needs, ...(def.ores && GOODS[s.kind] ? { kind: s.kind } : {}), ...(s.under ? { under: true } : {}), ...(s.trip && typeof s.trip === 'object' ? { trip: s.trip } : {}), ...(def.deep && s.depth > 0 ? { depth: Math.min(BORE_MAX, +s.depth) } : {}), ...(goodsOnly(s.inbox) ? { inbox: goodsOnly(s.inbox) } : {}), ...(goodsOnly(s.load) ? { load: goodsOnly(s.load) } : {}), ...(s.cond >= 0 && s.cond < 1 ? { cond: +s.cond } : {}) });
    }
    for (const s of d.animals || []) {
      if (!BUILDS[s.type] || !BUILDS[s.type].animal) continue;
      this.build(s.type, s.x, s.z, 0, 0, { home: { x: s.hx ?? s.x, z: s.hz ?? s.z }, t: s.t || 0, stock: s.stock | 0 });
    }
    for (const [k, n] of Object.entries(d.bag || {})) if (GOODS[k]) this.bag[k] = n | 0;
    restoreCities(this);
  }

  // What's in your bag, for the HUD: "🥚3 🥛1"
  bagText() { return Object.entries(this.bag).filter(([, n]) => n > 0).map(([k, n]) => `${GOODS[k].icon}${n}`).join(' '); }
}
