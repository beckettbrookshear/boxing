// Mega Mix add-ons, like Minecraft's: packs you switch on and off that change
// the rules of the world or how it looks. Turn them on from the Mega Mix menu,
// the pause menu, or with /addon. They work on every map, right away.
//
// You can make your own: an add-on is a small .json file (Mega Mix menu >
// Add-ons > "Get an example" to start from one, then "Add your own"):
//   { "name": "Moon Monsters", "icon": "👾", "description": "Big and slow",
//     "rules": { "monsterSize": 2, "monsterSpeed": 0.5, "gravity": 0.3 },
//     "look":  { "color": 1.5, "tint": 40 } }
// It's only numbers and switches (RULES and LOOK below), never code, so an
// add-on from a friend can't do anything else.
//
// With several on, their numbers multiply; for `time` the last one wins.

// Every rule: what it is normally, and how far an add-on can push it
export const RULES = {
  heroSpeed:     { def: 1, min: 0.3, max: 4 },     // how fast you walk
  heroDamage:    { def: 1, min: 0.1, max: 10 },    // how hard you hit
  monsterSpeed:  { def: 1, min: 0.1, max: 3 },
  monsterHealth: { def: 1, min: 0.1, max: 10 },
  monsterDamage: { def: 1, min: 0, max: 5 },
  monsterSize:   { def: 1, min: 0.3, max: 4 },
  monsterCount:  { def: 1, min: 0, max: 4 },       // how many wander about
  gold:          { def: 1, min: 0, max: 10 },      // from monsters and chests
  gravity:       { def: 1, min: 0.1, max: 2 },     // flying with an elytra
  glideSpeed:    { def: 1, min: 0.5, max: 3 },     // how hard fireworks push
  elytra:            { def: false },               // everyone has an elytra
  endlessFireworks:  { def: false },
  time:          { def: null, pick: ['day', 'night'] },   // the clock stops here
};
export const LOOK = {
  color:      { def: 1, min: 0, max: 3 },          // 0 is black and white
  brightness: { def: 1, min: 0.5, max: 1.6 },
  contrast:   { def: 1, min: 0.5, max: 2 },
  oldPhoto:   { def: 0, min: 0, max: 1, add: true },
  tint:       { def: 0, min: -180, max: 180, add: true },   // turns every color round the color wheel
};

export const BUILT_IN = [
  { id: 'wings', name: 'Elytra Pack', icon: '🪽', description: 'Everyone gets an elytra, and fireworks never run out', rules: { elytra: true, endlessFireworks: true } },
  { id: 'rocketwings', name: 'Rocket Wings', icon: '🚀', description: 'Fireworks push you twice as fast', rules: { glideSpeed: 2 } },
  { id: 'moon', name: 'Moon Gravity', icon: '🌕', description: 'Float for ages on your elytra', rules: { gravity: 0.35 } },
  { id: 'giants', name: 'Giant Monsters', icon: '👹', description: 'Monsters are huge and tough, and drop 3× gold', rules: { monsterSize: 2.2, monsterHealth: 2.5, monsterSpeed: 0.8, gold: 3 } },
  { id: 'tiny', name: 'Tiny Monsters', icon: '🐜', description: 'Little, quick and easy to squash', rules: { monsterSize: 0.45, monsterHealth: 0.4, monsterDamage: 0.5, monsterSpeed: 1.4 } },
  { id: 'horde', name: 'Monster Horde', icon: '🧟', description: 'Three times as many monsters wandering about', rules: { monsterCount: 3 } },
  { id: 'peaceful', name: 'Peaceful', icon: '🕊️', description: 'No wandering monsters, and the rest can\'t hurt you', rules: { monsterCount: 0, monsterDamage: 0 } },
  { id: 'hardcore', name: 'Hardcore', icon: '💀', description: 'Everything hits twice as hard, for twice the gold', rules: { monsterDamage: 2, gold: 2 } },
  { id: 'hero', name: 'Super Hero', icon: '🦸', description: 'You run faster and hit 3× harder', rules: { heroSpeed: 1.6, heroDamage: 3 } },
  { id: 'goldrush', name: 'Gold Rush', icon: '🪙', description: '5× gold from monsters and chests', rules: { gold: 5 } },
  { id: 'day', name: 'Always Day', icon: '☀️', description: 'The sun never sets', rules: { time: 'day' } },
  { id: 'night', name: 'Endless Night', icon: '🌙', description: 'The sun never comes up. Night monsters!', rules: { time: 'night' } },
  { id: 'bright', name: 'Rainbow Bright', icon: '🎨', description: 'Texture pack: super bright colors', look: { color: 1.8, contrast: 1.08 } },
  { id: 'oldmovie', name: 'Old Movie', icon: '🎞️', description: 'Texture pack: an old brown film', look: { color: 0.4, oldPhoto: 0.75, contrast: 1.15 } },
  { id: 'alien', name: 'Alien Planet', icon: '👽', description: 'Texture pack: all the colors swapped round', look: { tint: 110, color: 1.3 } },
];

export const EXAMPLE = {
  name: 'My Add-on', icon: '⭐', description: 'Write what it does here',
  rules: { heroSpeed: 1.5, monsterSize: 1.5, gold: 2, gravity: 0.5, time: 'day' },
  look: { color: 1.3, brightness: 1, contrast: 1, oldPhoto: 0, tint: 0 },
};
export const CUSTOM_MAX = 20;

// What all the add-ons that are on add up to. The game reads this every frame.
export const rules = {};
export const look = {};
let custom = [], on = new Set(), changed = () => {};

export const allAddons = () => [...BUILT_IN, ...custom];
export const isOn = (id) => on.has(id);
export const onCount = () => allAddons().filter((a) => on.has(a.id)).length;
export const customCount = () => custom.length;

// Only known rules, inside their limits. Throws (in plain words) if there's nothing usable.
export function cleanAddon(o, id) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('That file isn\'t an add-on');
  const pick = (from, defs) => {
    const out = {};
    for (const [k, d] of Object.entries(defs)) {
      const v = from && Object.hasOwn(from, k) ? from[k] : undefined;
      if (d.pick) { if (d.pick.includes(v)) out[k] = v; }
      else if (typeof d.def === 'boolean') { if (v === true) out[k] = true; }
      else if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.max(d.min, Math.min(d.max, v));
    }
    return out;
  };
  const a = {
    id, custom: true,
    name: String(o.name || 'My Add-on').trim().slice(0, 28) || 'My Add-on',
    icon: [...String(o.icon || '🧩').trim()].slice(0, 4).join('') || '🧩',
    description: String(o.description || '').trim().slice(0, 90),
    rules: pick(o.rules, RULES), look: pick(o.look, LOOK),
  };
  if (!Object.keys(a.rules).length && !Object.keys(a.look).length) throw new Error('That add-on has no rules or look in it');
  return a;
}

function rebuild() {
  for (const [part, defs, out] of [['rules', RULES, rules], ['look', LOOK, look]]) {
    for (const [k, d] of Object.entries(defs)) {
      out[k] = d.def;
      for (const a of allAddons()) {
        const v = on.has(a.id) ? (a[part] || {})[k] : undefined;
        if (v === undefined) continue;
        if (typeof d.def === 'number') out[k] = Math.max(d.min, Math.min(d.max, d.add ? out[k] + v : out[k] * v));
        else out[k] = v;
      }
    }
  }
}
const same = (defs, now) => Object.keys(defs).every((k) => now[k] === defs[k].def);

// How it looks, as a CSS filter for the game's canvas ('' for normal)
export function lookFilter() {
  if (same(LOOK, look)) return '';
  return `saturate(${look.color}) brightness(${look.brightness}) contrast(${look.contrast}) sepia(${look.oldPhoto}) hue-rotate(${look.tint}deg)`;
}

const store = () => { rebuild(); changed({ on: [...on], custom: custom.map(({ id, name, icon, description, rules: r, look: l }) => ({ id, name, icon, description, rules: r, look: l })) }); };

// saved: what onChange was last given (main.js keeps it with the settings)
export function loadAddons(saved, onChange) {
  custom = [];
  for (const c of (saved && Array.isArray(saved.custom) ? saved.custom : []).slice(0, CUSTOM_MAX)) {
    try { custom.push(cleanAddon(c, /^my-\d+$/.test(c.id) ? c.id : `my-${custom.length + 1}`)); } catch { /* a broken one: leave it out */ }
  }
  on = new Set((saved && Array.isArray(saved.on) ? saved.on : []).filter((id) => allAddons().some((a) => a.id === id)));
  rebuild();
  changed = onChange || changed;
}
export function setAddon(id, want = !on.has(id)) {
  if (want) on.add(id); else on.delete(id);
  // Always Day and Endless Night can't both be on
  if (want && (id === 'day' || id === 'night')) on.delete(id === 'day' ? 'night' : 'day');
  store();
  return want;
}
// Add one from the text of a .json file, and switch it on
export function importAddon(text) {
  if (custom.length >= CUSTOM_MAX) throw new Error(`You can have ${CUSTOM_MAX} add-ons of your own`);
  let o;
  try { o = JSON.parse(text); } catch { throw new Error('That file isn\'t proper .json: check the commas and quotes'); }
  const n = 1 + Math.max(0, ...custom.map((c) => +c.id.slice(3) || 0));
  const a = cleanAddon(o, `my-${n}`);
  custom.push(a);
  on.add(a.id);
  store();
  return a;
}
export function removeCustom() {
  for (const c of custom) on.delete(c.id);
  custom = [];
  store();
}
export function findAddon(s) {
  const t = String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
  const plain = (a) => a.name.toLowerCase().replace(/[^a-z0-9]/g, '');
  const list = allAddons();
  return !t ? null : list.find((a) => a.id === t || plain(a) === t) || list.find((a) => plain(a).startsWith(t)) || list.find((a) => plain(a).includes(t)) || null;
}

// Every frame (world.js): monsters grow or shrink, and everyone gets what the
// add-ons hand out. Remembers what each monster has had, so switching an
// add-on off puts it back.
export function applyAddons(w) {
  for (const m of w.mobs) {
    const hp = m.addHp || 1, size = m.addSize || 1;
    if (hp !== rules.monsterHealth) { const k = rules.monsterHealth / hp; m.maxHp *= k; m.hp *= k; m.addHp = rules.monsterHealth; }
    if (size !== rules.monsterSize) { const wide = (s) => Math.min(s, 1.8); m.r *= wide(rules.monsterSize) / wide(size); m.addSize = rules.monsterSize; }
  }
  if (rules.elytra) for (const h of w.heroes) h.elytra = true;
  if (rules.time) w.clock = rules.time === 'day' ? 0.5 : 0;
}

rebuild();
