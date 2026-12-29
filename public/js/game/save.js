// Mega Mix saves: what's worth keeping from a World (game/world.js), and
// putting it back. Pure data in and out; main.js decides where it's stored
// (a file on this computer in the Linux app, the browser's storage on the web).
//
// Kept: gold, gear and health, quests, opened chests, freed camps, war zones
// won, badges, the war (or peacetime and its jobs), your land (what you
// built, your animals and what you made), the time of day, your
// vehicles and where you and they were, and the tunnels you dug. Not kept: monsters and soldiers
// (they come back anyway), a fight that was underway, or a job in progress.
import { groundAt, CRAFT, MELEE, RANGED, insideHome, CRATERS } from './world.js';

export const SAVE_VERSION = 1;

const onFoot = (h) => h.alive && !h.inJet && !h.inRocket && !h.inBuilding && !h.tower && !h.under;

export function snapshot(w) {
  const war = w.war, cz = w.citizen;
  return {
    v: SAVE_VERSION,
    savedAt: Date.now(),
    players: w.locals.length,   // (friends playing online aren't saved)
    map: w.map,   // which ready-made world (game/maps.js); each one has its own save
    gold: w.gold,
    carrying: w.carrying,
    trophies: { ...w.trophies },
    allDone: w.allDone,
    liberated: { ...w.liberated },
    warWon: w.warWon,
    noHunger: !!w.noHunger,   // /hunger off (worldcmd.js)
    powers: w.orbs ? w.orbs.save() : null,   // powers won in the power dungeons (game/orbs.js)
    clock: w.clock,
    challengesWon: w.challengesWon,
    chests: w.chests.map((c) => (c.open ? 1 : 0)),
    quests: Object.fromEntries(w.quests.map((q) => [q.id, q.status])),
    crafts: [...w.crafts],
    heroes: w.locals.map((h, i) => {
      const j = w.jets[i];
      const p = h.glide ? h.glide.from : h;   // in the air on your elytra: back where you took off
      const g = onFoot(h) && groundAt(p.x, p.z);
      return {
        melee: h.melee, ranged: h.ranged, arrows: h.arrows, maxHp: h.maxHp, hp: h.alive ? h.hp : h.maxHp, hunger: Math.round(h.hunger ?? 100),
        elytra: !!h.elytra, fireworks: h.fireworks | 0,   // glider wings (game/elytra.js)
        at: g && g.kind === 'land' && !insideHome(p.x, p.z) ? { x: p.x, z: p.z, face: h.face } : null,
        // A vehicle sitting on the ground stays where you left it (one in the air goes home)
        jet: j && j.alive && j.landed && !j.roof && !j.under && groundAt(j.x, j.z).kind === 'land' ? { x: j.x, z: j.z, yaw: j.yaw } : null,
      };
    }),
    war: war ? { zones: war.zones.map((zn) => ({ id: zn.id, secured: zn.secured, tower: zn.tower ? zn.tower.kills : 0, crypt: !!(zn.crypt && zn.crypt.cleared), ring: !!(zn.ring && zn.ring.won) })) } : null,
    ranch: w.ranch ? w.ranch.save() : null,   // your land: what you built, your animals, your bag (game/ranch.js)
    smith: w.smith ? w.smith.save() : null,   // custom weapons you forged (game/smith.js)
    boats: w.boats ? w.boats.save() : [],
    craters: CRATERS.list.map((c) => (c.fills && c.fills.length ? [c.x, c.z, c.r, c.d, c.fills] : [c.x, c.z, c.r, c.d])),   // craters the Sundial blew (/rebuild fills them)
    heist: w.heist ? w.heist.save() : null,   // what's left in each bank vault (game/heist.js)
    tunnels: w.tunnels ? w.tunnels.save() : null,   // the tunnels you dug, and the shovel (game/tunnels.js)     // boats you bought, where you left them (game/boats.js)
    citizen: cz ? { helped: [...cz.helped], shifts: { ...cz.shifts }, earned: cz.earned, bought: JSON.parse(JSON.stringify(cz.bought || {})) } : null,
  };
}

// Put a saved game back into a freshly made World (before anything listens to
// it, so nothing pops up as if it just happened).
export function restore(w, s) {
  if (!s || s.v !== SAVE_VERSION) return false;
  w.clock = typeof s.clock === 'number' ? s.clock % 1 : w.clock;
  w.challengesWon = s.challengesWon | 0;
  (s.chests || []).forEach((o, i) => { if (o && w.chests[i]) w.chests[i].open = true; });
  // Camps: freeing one also wins its war zone and sends its guards home
  for (const id of Object.keys(s.liberated || {})) if (s.liberated[id]) w.liberateCamp(id);
  if (w.war && s.war) {
    for (const z of s.war.zones || []) {
      const zn = w.war.zones.find((x) => x.id === z.id);
      if (!zn) continue;
      if (z.secured) { zn.secured = true; zn.redLeft = 0; }
      if (zn.tower) zn.tower.kills = z.tower | 0;
      if (zn.crypt && z.crypt) zn.crypt.cleared = true;
      if (zn.ring && z.ring) zn.ring.won = true;
    }
  }
  if (s.warWon) w.winWar();
  w.noHunger = !!s.noHunger;
  // Quests: one you were in the middle of picks up again where it makes sense
  for (const q of w.quests) {
    const st = (s.quests || {})[q.id];
    if (st === 'done') q.status = 'done';
    else if (st === 'active' && q.type === 'liberate') { q.status = 'active'; q.mobs = []; }
    else if (st === 'active' && q.type === 'fetch') {
      q.status = 'active'; q.mobs = [];
      if (s.carrying === q.id) w.carrying = q.id;
      else w.startQuest(q, null);   // puts the lost item back where it was
    }
  }
  if (w.ranch && s.ranch) w.ranch.load(s.ranch);
  if (w.boats && s.boats) w.boats.load(s.boats);
  if (w.tunnels && s.tunnels) w.tunnels.load(s.tunnels);
  if (w.heist && s.heist) w.heist.load(s.heist);
  CRATERS.list = (s.craters || []).filter((c) => Array.isArray(c) && c.slice(0, 4).every(Number.isFinite)).slice(-4).map(([x, z, r, d, fills]) => ({ x, z, r, d, ...(Array.isArray(fills) ? { fills: fills.filter((f) => Array.isArray(f) && f.length === 3 && f.every(Number.isFinite)).slice(0, 16) } : {}) }));
  if (w.citizen && s.citizen) {
    const cz = w.citizen;
    cz.helped = new Set(s.citizen.helped || []);
    cz.shifts = { ...(s.citizen.shifts || {}) };
    cz.earned = s.citizen.earned | 0;
    cz.bought = s.citizen.bought || {};
  }
  if (w.smith) w.smith.load(s.smith);   // (before the heroes: they may be holding one)
  w.heroes.forEach((h, i) => {
    const d = (s.heroes || [])[i];
    if (!d) return;
    if (MELEE[d.melee]) h.melee = d.melee;
    if (RANGED[d.ranged]) h.ranged = d.ranged;
    h.arrows = Math.max(0, d.arrows | 0);
    h.elytra = !!d.elytra; h.fireworks = Math.max(0, d.fireworks | 0);
    h.maxHp = Math.max(h.maxHp, d.maxHp | 0);
    if (Number.isFinite(d.hunger)) h.hunger = Math.max(20, Math.min(100, d.hunger));   // never back to a starving game
    h.hp = Math.min(h.maxHp, Math.max(1, d.hp | 0));
    if (d.at && groundAt(d.at.x, d.at.z).kind === 'land') { h.x = d.at.x; h.z = d.at.z; h.face = d.at.face || 0; }
    const craft = (s.crafts || [])[i];
    if (CRAFT[craft] && craft !== w.crafts[i]) { w.crafts[i] = craft; w.jets[i] = w.newJet(i); }
    if (d.jet && groundAt(d.jet.x, d.jet.z).kind === 'land') Object.assign(w.jets[i], { x: d.jet.x, z: d.jet.z, yaw: d.jet.yaw || 0 });
  });
  if (w.orbs) w.orbs.load(s.powers);   // powers you've won (game/orbs.js)
  // Last, so the rewards for freeing camps above aren't paid twice
  w.gold = s.gold | 0;
  w.trophies = { ...(s.trophies || {}) };
  w.allDone = !!s.allDone;
  w.hero = w.heroes[0];
  w.jet = w.jets[0];
  return true;
}

// A one-line summary for the menu
export function describe(s) {
  if (!s) return '';
  const camps = Object.values(s.liberated || {}).filter(Boolean).length;
  return `🪙 ${s.gold | 0} · 🚩 ${camps} camps freed${s.warWon ? ' · 🎉 war won' : ''}`;
}
