// Trading with the townspeople in Mega Mix. Every villager who isn't their
// town's quest giver has a trade: Blacksmith (weapons), Fletcher (bows,
// arrows and a rifle), Cook (food that heals or makes you tougher) or
// Peddler (a bit of everything). Each sells a few things at their own prices
// and buys your gear back. Buying a weapon trades in the one you're holding
// for part of the price. Help a town (finish its quests) and its people give
// you a friend's discount. Gold is shared by the team (world.gold).
//
// Pure game logic: worldui.js shows the window, main.js pauses the world
// while it's open.
import { MELEE, RANGED } from './world.js';
import { GOODS } from './ranch.js';
import { BOATS } from './boats.js';
import { PACK_FIREWORKS } from './elytra.js';
import { feed, WARE_FILL } from './hunger.js';

// What things cost (buying). Traders sell for these, give or take a little,
// and buy things back for about 40%.
export const WARES = {
  sword:    { price: 30 },  axe: { price: 45 }, spear: { price: 40 }, daggers: { price: 25 }, hammer: { price: 70 },
  bow:      { price: 30 },  crossbow: { price: 60 }, triple: { price: 75 }, rifle: { price: 120 },
  arrows:   { price: 10, name: '20 Arrows', icon: '➶', desc: 'For bows, crossbows and the rifle' },
  pie:      { price: 6,  name: 'Berry Pie', icon: '🥧', desc: 'Eat it now: full health' },
  stew:     { price: 45, name: 'Hearty Stew', icon: '🍲', desc: 'Eat it now: +10 max health for good' },
  apple:    { price: 2,  name: 'Apple', icon: '🍎', desc: 'Eat it now: +25 health' },
  // More food: `heal` health now, `maxHp` more max health for good
  juice:    { price: 1,  name: 'Orange Juice', icon: '🧃', desc: 'Drink it now: +15 health', heal: 15 },
  sandwich: { price: 4,  name: 'Sandwich', icon: '🥪', desc: 'Eat it now: +50 health', heal: 50 },
  fish:     { price: 5,  name: 'Grilled Fish', icon: '🐟', desc: 'Eat it now: +60 health', heal: 60 },
  pizza:    { price: 8,  name: 'Pizza', icon: '🍕', desc: 'Eat it now: full health', heal: 999 },
  burger:   { price: 7,  name: 'Burger', icon: '🍔', desc: 'Eat it now: +80 health', heal: 80 },
  cake:     { price: 30, name: 'Birthday Cake', icon: '🎂', desc: 'Eat it now: full health and +5 max health for good', heal: 999, maxHp: 5 },
  // Glider wings (game/elytra.js)
  elytra:   { price: 120, name: 'Elytra', icon: '🪽', desc: 'Glider wings! Space / LT to take off, then look where you want to fly' },
  fireworks: { price: 8, name: `${PACK_FIREWORKS} Fireworks`, icon: '🎆', desc: 'Each one takes you off or gives you a big push on your elytra' },
  // Boats (game/boats.js): bought ones wait at the nearest water
  ...Object.fromEntries(Object.entries(BOATS).map(([id, b]) => [id, { price: b.price, name: b.name, icon: b.icon, desc: `${b.desc}. It'll be waiting at the nearest water`, boat: true }])),
};
export const TRADES = {
  smith:    { title: 'Blacksmith', icon: '⚒️', stock: ['sword', 'axe', 'spear', 'daggers', 'hammer'], hello: 'Fresh off the anvil! Want to trade?' },
  fletcher: { title: 'Fletcher', icon: '🏹', stock: ['bow', 'crossbow', 'triple', 'arrows', 'rifle'], hello: 'Straight arrows, true bows. Take a look!' },
  cook:     { title: 'Cook', icon: '🍳', stock: ['pie', 'apple', 'stew', 'sandwich', 'pizza', 'burger', 'cake', 'juice', 'fish'], hello: 'Hungry, hero? It\'s still warm!' },
  peddler:  { title: 'Peddler', icon: '🎒', stock: ['apple', 'arrows', 'daggers', 'bow', 'pie', 'spear', 'juice', 'sandwich'], hello: 'I\'ve got a little of everything. Let\'s haggle!' },
  // One in every town (setupTraders), selling every boat and a snack for the trip
  boatwright: { title: 'Boatwright', icon: '⛵', stock: ['rowboat', 'sailboat', 'speedboat', 'fish', 'elytra', 'fireworks'], all: true, hello: 'Boats for the water, wings for the sky. I\'ll get you anywhere!' },
};
const KINDS = Object.keys(TRADES).filter((k) => k !== 'boatwright');
const SELL_SHARE = 0.4, FRIEND_DISCOUNT = 0.8, DEAL_DISCOUNT = 0.6, LIKE_BONUS = 1.4;
// Who pays extra for what you make: cooks for food, blacksmiths for metal,
// fletchers for wool (bowstrings) and tools, peddlers for crafts
function goodLiked(kind, g, id) {
  return kind === 'cook' ? !!g.food : kind === 'smith' ? !!g.metal : kind === 'fletcher' ? id === 'wool' || id === 'tools' : !!g.craft || id === 'wool';
}

const nameOf = (id) => (WARES[id] && WARES[id].name) || (MELEE[id] || RANGED[id] || {}).name || id;
const iconOf = (id) => (WARES[id] && WARES[id].icon) || (MELEE[id] || RANGED[id] || {}).icon || '';
// A steady number from a name (so a trader's stock and prices never change)
function hash(s) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }

// Give each townsperson (not the quest givers) a trade and their own stock:
// 3-4 things from their trade's list, each a little cheaper or dearer.
export function setupTraders(npcs) {
  let k = 0;
  const boatTowns = new Set();
  for (const n of npcs) {
    if (n.giver || n.biz) continue;
    const h = hash(n.name + n.town);
    // The first trader in each town builds boats; the rest take turns at the other trades
    const kind = boatTowns.has(n.town) ? KINDS[k++ % KINDS.length] : 'boatwright';
    boatTowns.add(n.town);
    const pool = TRADES[kind].stock.slice();
    const count = TRADES[kind].all ? pool.length : Math.min(pool.length, 3 + (h % 2));
    const items = [];
    for (let i = 0; i < count; i++) items.push(pool.splice((h >>> (i * 3)) % pool.length, 1)[0]);
    const prices = {};
    items.forEach((id, i) => { prices[id] = Math.max(1, Math.round(WARES[id].price * (0.85 + ((h >>> (i * 5)) % 31) / 100))); });
    n.trade = { kind, items, prices, deal: null, dealDay: -1 };
  }
}

// A friend of the town: you've finished its first quest
const friendOf = (w, town) => w.quests.some((q) => q.town === town && q.status === 'done');

// Today's deal: one thing at 40% off, a different one each day
function dealOf(w, n) {
  const t = n.trade, day = w.dayCount || 0;
  if (t.dealDay !== day) { t.dealDay = day; t.deal = t.items[(hash(n.name) + day) % t.items.length]; }
  return t.deal;
}

// What you'd get for a weapon (0 for the sniper rifle and pistol: those are yours to keep)
const tradeIn = (id) => (id && WARES[id] ? Math.round(WARES[id].price * SELL_SHARE) : 0);

// The trade window's rows for hero h with trader n. Each row:
// { id, act: 'buy' | 'sell', label, desc, cost (gold you pay; negative = you get), ok, why }
export function offers(w, h, n) {
  const t = n.trade, gold = w.gold, friend = friendOf(w, n.town), deal = dealOf(w, n);
  const rows = [];
  for (const id of t.items) {
    let price = t.prices[id];
    if (friend) price = Math.round(price * FRIEND_DISCOUNT);
    if (id === deal) price = Math.round(price * DEAL_DISCOUNT);
    price = Math.max(1, price);
    const melee = !!MELEE[id], ranged = !!RANGED[id];
    let cost = price, why = '', extra = '';
    if ((melee && h.melee === id) || (ranged && h.ranged === id)) why = 'You already have one';
    if (id === 'elytra' && h.elytra) why = 'You already have one';
    // Trading in the weapon you're holding for part of the price
    const old = melee ? h.melee : ranged ? h.ranged : null, back = tradeIn(old);
    if (!why && back > 0) { cost = Math.max(0, price - back); extra = ` (trade in your ${nameOf(old)})`; }
    if (!why && cost > gold) why = `Need ${cost - gold} more 🪙`;
    if (!why && (id === 'pie' || id === 'apple' || (WARES[id].heal && !WARES[id].maxHp)) && h.hp >= h.maxHp && (h.hunger ?? 100) >= 95) why = 'You\'re not hungry';
    if (!why && WARES[id].boat && w.boats && w.boats.list.length >= 8) why = 'You have enough boats';
    rows.push({ id, act: 'buy', cost, ok: !why, why, deal: id === deal,
      label: `${iconOf(id)} ${nameOf(id)}${extra}`, desc: (WARES[id].desc || (MELEE[id] || RANGED[id]).desc || '') });
  }
  // Selling: what you hold (not your sniper rifle / pistol, not your fists)
  if (h.melee && h.melee !== 'fists' && WARES[h.melee]) rows.push({ id: h.melee, act: 'sell', cost: -tradeIn(h.melee), ok: true, label: `Sell your ${iconOf(h.melee)} ${nameOf(h.melee)}`, desc: 'You\'ll fight with your fists' });
  if (h.ranged && WARES[h.ranged]) rows.push({ id: h.ranged, act: 'sell', cost: -tradeIn(h.ranged), ok: true, label: `Sell your ${iconOf(h.ranged)} ${nameOf(h.ranged)}`, desc: 'You\'ll keep your sniper rifle' });
  if (h.arrows >= 20) rows.push({ id: 'arrows', act: 'sell', cost: -4, ok: true, label: 'Sell 20 arrows', desc: `You have ${h.arrows}` });
  // Selling what you made on your land (game/ranch.js): all of each kind at once
  const bag = w.ranch ? w.ranch.bag : {};
  for (const [k, n] of Object.entries(bag)) {
    if (!n) continue;
    const g = GOODS[k], likes = goodLiked(t.kind, g, k);
    const each = Math.max(1, Math.round(g.price * (likes ? LIKE_BONUS : 1)));
    rows.push({ id: k, act: 'sellGood', n, cost: -each * n, ok: true, label: `Sell ${n} ${g.icon} ${n === 1 ? g.one : g.name}`,
      desc: likes ? `${each} 🪙 each: ${TRADES[t.kind].title.toLowerCase()}s love these!` : `${each} 🪙 each` });
  }
  return rows;
}

// Do one trade. Returns what the trader says back.
export function trade(w, h, n, row) {
  if (!row.ok) return row.why;
  w.gold -= row.cost;
  if (row.act === 'sellGood') {
    w.ranch.bag[row.id] = 0;
    w.emit('trade', { hero: h, npc: n, row });
    return ['Oh, these are lovely!', 'Fresh from your own land? Wonderful!', 'I\'ll take every one!'][hash(row.id + n.name) % 3];
  }
  if (row.act === 'sell') {
    if (row.id === 'arrows') h.arrows -= 20;
    else if (MELEE[row.id]) h.melee = 'fists';
    else h.ranged = 'sniper';
    w.emit('trade', { hero: h, npc: n, row });
    return ['Pleasure doing business!', 'I\'ll put that to good use.', 'Deal! Here\'s your gold.'][hash(row.id) % 3];
  }
  const id = row.id;
  if (WARES[id].boat) {
    const b = w.boats.buy(id, n);
    if (!b) { w.gold += row.cost; return 'Hmm, there\'s no water near here to put a boat in.'; }
    w.emit('trade', { hero: h, npc: n, row });
    const dist = Math.round(Math.hypot(b.x - n.x, b.z - n.z));
    return dist < 40 ? 'She\'s all yours! She\'s tied up at the water, just over there.' : `She's all yours! She's waiting at the nearest water, about ${dist} meters away. Look for the ${BOATS[id].icon} on your map.`;
  }
  if (WARE_FILL[id]) feed(w, h, WARE_FILL[id]);   // it fills you up too (game/hunger.js)
  if (WARES[id].heal || WARES[id].maxHp) { h.maxHp += WARES[id].maxHp || 0; h.hp = Math.min(h.maxHp, h.hp + (WARES[id].heal || 0)); }
  else if (id === 'arrows') h.arrows += 20;
  else if (id === 'elytra') h.elytra = true;
  else if (id === 'fireworks') h.fireworks = (h.fireworks || 0) + PACK_FIREWORKS;
  else if (id === 'pie') h.hp = h.maxHp;
  else if (id === 'apple') h.hp = Math.min(h.maxHp, h.hp + 25);
  else if (id === 'stew') { h.maxHp += 10; h.hp = h.maxHp; }
  else if (MELEE[id]) h.melee = id;
  else if (RANGED[id]) { h.ranged = id; if (!RANGED[id].infinite) h.arrows = Math.max(h.arrows, 15); }
  w.emit('trade', { hero: h, npc: n, row });
  return ['Enjoy it!', 'A fine choice.', 'Come back any time!', 'Ha! You drive a hard bargain.'][hash(id + n.name) % 4];
}

export function traderTitle(n) { const t = TRADES[n.trade.kind]; return `${t.icon} ${n.name} the ${t.title}`; }
export function traderHello(w, n) {
  const t = TRADES[n.trade.kind];
  return friendOf(w, n.town) ? `Our town's hero! Friends get 20% off. ${t.hello}` : t.hello;
}
export const isFriend = friendOf;
export { dealOf };
