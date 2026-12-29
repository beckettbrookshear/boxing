// Custom weapons for Mega Mix: what you can make one out of (game/smith.js
// forges them, render/dungeon.js weaponMesh draws them, smithui.js is the menu).
//   blade: the metal's color · dmg, cd: against a plain weapon of that type (cd lower = faster)
export const METALS = {
  copper:  { name: 'Copper',  good: 'copperbar', blade: 0xe08a50, dmg: 1.0,  cd: 0.95 },
  iron:    { name: 'Iron',    good: 'ironbar',   blade: 0xc4cad4, dmg: 1.2,  cd: 1 },
  silver:  { name: 'Silver',  good: 'silverbar', blade: 0xf0f4ff, dmg: 1.25, cd: 0.85 },
  gold:    { name: 'Gold',    good: 'goldbar',   blade: 0xffc830, dmg: 1.3,  cd: 0.72 },
  steel:   { name: 'Steel',   good: 'steel',     blade: 0x8fa0b8, dmg: 1.65, cd: 1 },
  diamond: { name: 'Diamond', good: 'diamond',   blade: 0x60f0f0, dmg: 2.1,  cd: 0.95 },
};
export const EFFECTS = {
  none:      { name: 'No magic',  icon: '▫️', color: null, desc: 'Just good metal' },
  fire:      { name: 'Fire',      icon: '🔥', color: 0xff6a20, desc: 'Sets enemies on fire' },
  ice:       { name: 'Ice',       icon: '❄️', color: 0x90e8ff, desc: 'Sometimes freezes them solid' },
  lightning: { name: 'Lightning', icon: '⚡', color: 0xffe94a, desc: 'Zaps the enemies next to them too' },
  life:      { name: 'Life',      icon: '💚', color: 0x50ff80, desc: 'Hits give you health back' },
};
export const HANDLES = {
  brown: 0x7a4a22, red: 0xc83030, orange: 0xf08020, yellow: 0xf0d030, green: 0x30a050, blue: 0x3070e0,
  purple: 0x9040d0, pink: 0xff70b0, black: 0x282830, white: 0xf0f0f0,
};
export const BARS = { daggers: 1, sword: 2, spear: 2, axe: 3, hammer: 4 };   // how many bars each type takes
export const EFFECT_GEMS = 1;
export const NAMES = ['Dragon Tooth', 'Thunder Fang', 'Star Smasher', 'Night Cutter', 'Old Reliable', 'Moon Splitter', 'The Tickler', 'Storm Biter', 'Big Bonk', 'Shadow Song', 'Sun Slicer', 'Zombie Zapper'];

// Your weapons by id ('my-1'...), for whatever needs to draw one
export const FORGED = {};
