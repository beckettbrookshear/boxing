// Cheat commands for Mega Mix: press Command + Control, / (or Enter) in the world to open the
// command box, type a command, Enter runs it. Up / Down: earlier commands,
// Tab: finish the word, Esc: close. /help lists them all.
//
// Everything works on player 1 (add "p2" anywhere to do it to player 2).

import { CRATERS, ISLANDS, MAZES, WILDWOODS, HOME, MOBS, MELEE, RANGED, CRAFT, CRAFT_IDS, ARTY, ARTY_IDS, CAMP_IDS, groundAt } from './game/world.js';
import { GOODS, BUILDS } from './game/ranch.js';
import { esc } from './ui.js';
import { HUNGER_MAX } from './game/hunger.js';
import { POWERS, POWER_IDS, findKind } from './game/orbs.js';
import { allAddons, findAddon, setAddon, isOn } from './game/addons.js';
import { centerOf, resetPlan, describePlan, losesStuff, resetApply } from './game/reset.js';

const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const CELL = 3.5;   // game/tunnels.js

// Find the best match for what was typed in a list of { key, names: [...] }
function find(list, typed) {
  const t = norm(typed);
  if (!t) return null;
  return list.find((o) => o.names.some((n) => norm(n) === t))
    || list.find((o) => o.names.some((n) => norm(n).startsWith(t)))
    || list.find((o) => o.names.some((n) => norm(n).includes(t))) || null;
}

const COMMANDS = {
  help:    { args: '[command]', desc: 'List the commands (or explain one)' },
  give:    { args: '<thing> [how many]', desc: 'elytra, fireworks, gold, any goods (wheat, diamond, steel...), weapons (sword, bow, rifle...), arrows, or a power to keep forever without beating its dungeon (ghost, teleport, speed, invisible, shield, strength, magnet, freeze, shockwave, heal, or powers for all of them)', ex: '/give gold 1000 · /give diamond 50 · /give sword · /give ghost · /give powers' },
  tp:      { args: '<place | x z>', desc: 'Teleport: home, a town, a war zone, a forest, a maze, your mine, plot 2, p2, or map coordinates', ex: '/tp home · /tp windmill · /tp 100 -250' },
  time:    { args: '<day | night | sunrise | sunset | 0-24>', desc: 'Set the time of day', ex: '/time night · /time 18' },
  day:     { args: '', desc: 'Same as /time day' },
  night:   { args: '', desc: 'Same as /time night' },
  heal:    { args: '', desc: 'Full health (and your vehicle fixed)' },
  feed:    { args: '', desc: 'Fill up your food meter' },
  hunger:  { args: '<on | off>', desc: 'Turn hunger on or off', ex: '/hunger off' },
  god:     { args: '', desc: 'Nothing can hurt you (type it again to turn it off)' },
  power:   { args: '<power | all | off | charge | reset>', desc: 'Test a power right now, even one you haven\'t won: ghost, teleport, speed, invisible, shield, strength, magnet, freeze, shockwave, heal. all: every lasting one on. off: all off. charge: blast powers charged at once. reset: lose every power you\'ve won (to test the dungeons again)', ex: '/power ghost · /power freeze · /power all · /power off · /power reset' },
  speed:   { args: '<0.5-5>', desc: 'How fast you walk (1 is normal)', ex: '/speed 3' },
  spawn:   { args: '<monster | orb [kind]> [how many]', desc: 'zombie, skeleton, spider, soldier, swordsman: in front of you. Or a power orb: walk into it and its power is yours (like winning its dungeon)', ex: '/spawn zombie 5 · /spawn orb shield' },
  kill:    { args: '[all]', desc: 'Knock out every monster and soldier near you (all: everywhere)' },
  summon:  { args: '<robot | animal> [how many]', desc: 'Free Battle Robots, Work Robots, Farm Robots, or animals for your land', ex: '/summon battle robot 3 · /summon cow 2' },
  vehicle: { args: '<jet | quad | rocket | heli | car | digger | mech | dragon>', desc: 'Your vehicle, parked right next to you', ex: '/vehicle heli · /vehicle dragon' },
  bomb:    { args: '[seconds] [big]', desc: 'A sundial time bomb in front of you: its shadow goes round the dial, then BOOM (only hurts enemies)', ex: '/bomb · /bomb 5 · /bomb 20 big' },
  sundial: { args: '[seconds]', desc: 'THE SUNDIAL: the world-ending bomb. Leaves a giant crater (everything in it destroyed) and its shockwave knocks out everyone on the map. Hide in your tunnels!', ex: '/sundial · /sundial 30' },
  rebuild: { args: '', desc: 'Fill in the Sundial\'s craters: everything it destroyed comes back', ex: '/rebuild' },
  addon:   { args: '[name] [on | off]', desc: 'Switch an add-on on or off (no name: list them all)', ex: '/addon giant monsters · /addon moon off' },
  ammo:    { args: '', desc: 'Refill bombs, artillery, missiles and arrows' },
  peace:   { args: '', desc: 'Win the war at once: every camp freed (can\'t be undone!)' },
  sphere:  { args: '<size> [confirm]', desc: 'Put everything in a sphere around you (its size: how many meters out from you it goes) back the way the world began: tunnels, pits, buildings, chests, monsters... Shows what will change first', ex: '/sphere 20 · then /sphere confirm' },
  where:   { args: '', desc: 'Where you are (map coordinates)' },
  clear:   { args: '', desc: 'Clear the messages' },
};
const ALIASES = { addons: 'addon', pack: 'addon', powers: 'power', timebomb: 'bomb', tnt: 'bomb', doom: 'sundial', nuke: 'sundial', teleport: 'tp', goto: 'tp', go: 'tp', gm: 'god', health: 'heal', pos: 'where', coords: 'where', car: 'vehicle', ride: 'vehicle', '?': 'help', killall: 'kill', reset: 'sphere' };

export class Commands {
  constructor({ getWorld, onOpen, onClose }) {
    this.getWorld = getWorld;
    this.onOpen = onOpen || (() => {});
    this.onClose = onClose || (() => {});
    this.history = [];
    this.hi = -1;
    this.isOpen = false;
    const st = document.createElement('style');
    st.textContent = `
#cmdbox { position: fixed; left: 2vw; bottom: 25vh; width: min(720px, 70vw); z-index: 50; font-family: system-ui, sans-serif; pointer-events: none; }
#cmdbox .log { display: flex; flex-direction: column; gap: 3px; margin-bottom: 6px; }
#cmdbox .log div { background: #000a; color: #fff; padding: 4px 10px; border-radius: 6px; font-size: clamp(13px, 1.2vw, 18px); width: fit-content; max-width: 100%; transition: opacity 0.6s; }
#cmdbox .log div.err { color: #ff9a8a; }
#cmdbox .log div.ok { color: #9affa0; }
#cmdbox .log div.me { color: #c8d8ff; }
#cmdbox .log div.old { opacity: 0; }
#cmdbox.open .log div.old { opacity: 1; }
#cmdbox input { display: none; width: 100%; box-sizing: border-box; font: inherit; font-size: clamp(15px, 1.4vw, 22px); padding: 8px 12px; border-radius: 8px; border: 2px solid #ffd23f; background: #000c; color: #fff; outline: none; pointer-events: auto; }
#cmdbox.open input { display: block; }
#cmdbox .hint { display: none; color: #ffd23f; font-size: clamp(12px, 1vw, 15px); margin-top: 4px; text-shadow: 0 1px 2px #000; }
#cmdbox.open .hint { display: block; }`;
    document.head.appendChild(st);
    this.el = document.createElement('div');
    this.el.id = 'cmdbox';
    this.el.innerHTML = '<div class="log"></div><input type="text" spellcheck="false" autocomplete="off" maxlength="120"><div class="hint"></div>';
    document.body.appendChild(this.el);
    this.log = this.el.querySelector('.log');
    this.input = this.el.querySelector('input');
    this.hint = this.el.querySelector('.hint');
    this.input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); const v = this.input.value; this.close(); this.run(v); }
      else if (e.key === 'Escape') { e.preventDefault(); this.close(); }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        if (!this.history.length) return;
        this.hi = Math.max(-1, Math.min(this.history.length - 1, this.hi + (e.key === 'ArrowUp' ? 1 : -1)));
        this.input.value = this.hi < 0 ? '/' : this.history[this.hi];
      } else if (e.key === 'Tab') { e.preventDefault(); this.complete(); }
    });
    this.input.addEventListener('input', () => this.showHint());
    this.input.addEventListener('blur', () => { if (this.isOpen) setTimeout(() => this.isOpen && this.input.focus(), 0); });
  }

  open(start = '/') {
    if (this.isOpen) return;
    this.isOpen = true;
    this.hi = -1;
    this.el.classList.add('open');
    this.input.value = start;
    if (document.pointerLockElement) document.exitPointerLock();
    setTimeout(() => { this.input.focus(); this.input.setSelectionRange(start.length, start.length); }, 0);
    this.showHint();
    this.onOpen();
  }
  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.el.classList.remove('open');
    this.input.blur();
    this.onClose();
  }

  // A line in the message list (fades after a while, shown again while the box is open)
  say(text, cls = '') {
    const d = document.createElement('div');
    d.className = cls;
    d.innerHTML = text;
    this.log.appendChild(d);
    while (this.log.children.length > 40) this.log.firstChild.remove();
    setTimeout(() => d.classList.add('old'), 9000);
  }

  showHint() {
    const v = this.input.value.replace(/^\//, ''), word = v.split(/\s+/)[0].toLowerCase();
    const name = COMMANDS[word] ? word : ALIASES[word];
    if (name) { const c = COMMANDS[name]; this.hint.textContent = `/${name} ${c.args} · ${c.desc}${c.ex ? ` · e.g. ${c.ex}` : ''}`; return; }
    const some = Object.keys(COMMANDS).filter((k) => k.startsWith(word));
    this.hint.textContent = (some.length ? some : Object.keys(COMMANDS)).map((k) => '/' + k).join('  ') + '   ·   Tab finishes · ↑ last command · Esc closes';
  }
  complete() {
    const v = this.input.value.replace(/^\//, '');
    if (v.includes(' ')) return;
    const some = Object.keys(COMMANDS).filter((k) => k.startsWith(v.toLowerCase()));
    if (some.length === 1) this.input.value = '/' + some[0] + ' ';
    else if (some.length > 1) {
      let p = some[0];
      for (const s of some) while (!s.startsWith(p)) p = p.slice(0, -1);
      this.input.value = '/' + p;
    }
    this.showHint();
  }

  run(line) {
    line = line.trim();
    if (!line || line === '/') return;
    this.history.unshift(line);
    if (this.history.length > 30) this.history.pop();
    this.say(esc(line), 'me');
    const w = this.getWorld();
    if (!w) { this.say('Commands only work in the world', 'err'); return; }
    let parts = line.replace(/^\//, '').split(/\s+/);
    // "p2" anywhere: do it to player 2
    let h = w.heroes[0];
    const p2 = parts.findIndex((x) => /^p(layer)?2$/i.test(x));
    if (p2 > 0 && parts[0].toLowerCase() !== 'tp') { h = w.heroes[1] || h; parts.splice(p2, 1); }
    const word = parts[0].toLowerCase(), name = COMMANDS[word] ? word : ALIASES[word];
    if (!name) { this.say(`Unknown command /${esc(word)} · type <b>/help</b>`, 'err'); return; }
    try {
      const out = this[name](w, h, parts.slice(1));
      if (out) this.say(out, 'ok');
    } catch (err) {
      console.error(err);
      this.say(`That didn't work: ${esc(err.message || String(err))}`, 'err');
    }
  }

  // A number at the end ("/give gold 500"), and the words before it
  static split(args, def = 1) {
    const last = args[args.length - 1];
    if (args.length > 1 && /^-?\d+(\.\d+)?$/.test(last)) return { what: args.slice(0, -1).join(' '), n: +last };
    return { what: args.join(' '), n: def };
  }
  fail(msg) { throw new Error(msg); }

  // ---------------------------------------------------------------- the commands
  help(w, h, args) {
    const one = args[0] && (COMMANDS[args[0].replace(/^\//, '')] ? args[0].replace(/^\//, '') : ALIASES[args[0]]);
    if (one) { const c = COMMANDS[one]; return `<b>/${one} ${esc(c.args)}</b> · ${esc(c.desc)}${c.ex ? `<br>e.g. ${esc(c.ex)}` : ''}`; }
    for (const [k, c] of Object.entries(COMMANDS)) this.say(`<b>/${k}</b> ${esc(c.args)} · ${esc(c.desc)}`);
    return '';
  }

  give(w, h, args) {
    const { what, n } = Commands.split(args);
    const k = Math.max(1, Math.min(1e7, Math.floor(n)));
    if (!what) this.fail('Give what? e.g. /give gold 500');
    if (/^(gold|coins?|money|cash)$/i.test(what)) { w.gold += k; return `+${k} 🪙 gold (you have ${w.gold})`; }
    if (/^arrows?$/i.test(what)) { h.arrows += k; if (!h.ranged) h.ranged = 'bow'; return `+${k} arrows`; }
    // Glider wings (game/elytra.js)
    if (/^(elytras?|wings?|glider)$/i.test(what)) { h.elytra = true; h.fireworks = Math.max(h.fireworks || 0, 20); return '🪽 You\'ve got an elytra! Space / LT to take off'; }
    if (/^(fireworks?|rockets?|firework rockets?)$/i.test(what)) { h.fireworks = (h.fireworks || 0) + (args.length > 1 && isFinite(+args[args.length - 1]) ? k : 20); return `🎆 You have ${h.fireworks} fireworks`; }
    // Powers, yours forever (game/orbs.js): as if you'd beaten their dungeons
    if (/^(all )?(powers?|orbs?|power orbs?)$/i.test(what)) {
      for (const o of POWER_IDS) w.orbs.unlock(o, null, true);
      return `✨ Every power is yours: ${POWER_IDS.map((o) => POWERS[o].icon).join(' ')} (U / RS: your powers)`;
    }
    const orbWord = /\b(orbs?|power)\b/i.test(what), orb = findKind(what);
    if (orb && (orbWord || this.exactOrb(what))) {
      const first = w.orbs.unlock(orb, h, true);
      return first ? `✨ ${POWERS[orb].icon} ${POWERS[orb].name} is yours forever${POWERS[orb].instant ? '' : ' (and on)'} · U / RS: your powers` : `✨ You already have ${POWERS[orb].icon} ${POWERS[orb].name}`;
    }
    const gear = find([...Object.entries(MELEE), ...Object.entries(RANGED)].map(([id, g]) => ({ key: id, names: [id, g.name], g })), what);
    const good = find(Object.entries(GOODS).map(([id, g]) => ({ key: id, names: [id, g.name, g.one], g })), what);
    // A weapon if it matches one by name exactly, else goods first
    if (gear && (!good || norm(gear.g.name) === norm(what) || gear.key === norm(what))) { w.giveGear(h, gear.key); return `${gear.g.icon} You've got the ${gear.g.name}`; }
    if (good) { w.ranch.bag[good.key] = (w.ranch.bag[good.key] || 0) + k; return `+${k} ${good.g.icon} ${k === 1 ? good.g.one : good.g.name} in your bag`; }
    this.fail(`There's no "${what}". Try gold, wheat, diamond, steel, sword, bow, rifle, arrows`);
  }

  // Add-ons (game/addons.js)
  addon(w, h, args) {
    let want;
    if (args.length > 1 && /^(on|off)$/i.test(args[args.length - 1])) want = args.pop().toLowerCase() === 'on';
    if (!args.length) { for (const a of allAddons()) this.say(`${isOn(a.id) ? '🟢' : '⚪'} ${esc(a.icon)} <b>${esc(a.name)}</b> · ${esc(a.description)}`); return ''; }
    const a = findAddon(args.join(' '));
    if (!a) this.fail(`There's no add-on called "${args.join(' ')}". Type /addon to see them all`);
    return `🧩 ${esc(a.icon)} ${esc(a.name)} is ${setAddon(a.id, want) ? 'ON' : 'OFF'}`;
  }

  // A power orb typed out in full ("ghost", "super speed", "tp"), not just the start of one
  exactOrb(what) {
    const t = norm(what), k = findKind(what);
    return !!k && (t === k || t === norm(POWERS[k].name) || ['tp', 'invis', 'noclip', 'ice', 'boom'].includes(t));
  }

  places(w) {
    const list = [{ names: ['home', 'house'], x: HOME.x, z: HOME.z + HOME.d / 2 + 2 }];
    for (const is of ISLANDS) if (is.name) list.push({ names: [is.name, is.id || ''], x: is.x, z: is.z });
    for (const zn of (w.war && w.war.zones) || []) list.push({ names: [zn.name, zn.id], x: zn.x - zn.dir.x * 30, z: zn.z - zn.dir.z * 30 });
    for (const f of WILDWOODS) list.push({ names: [f.name, f.id], x: f.x, z: f.z, forest: true });
    // The power dungeons' gates (game/orbs.js): /tp ghost dungeon, /tp haunted crypt
    for (const v of (w.orbs && w.orbs.vaults) || []) { const p = POWERS[v.kind]; list.push({ names: [p.dungeon, `${v.kind} dungeon`, `${p.name} dungeon`], x: v.x, z: v.z + 4 }); }
    for (const m of MAZES) if (m.name) list.push({ names: [m.name, m.id || ''], x: m.x ?? m.cx, z: m.z ?? m.cz });
    const T = w.tunnels;
    if (T && T.pits && T.pits.size) { const p = [...T.pits.values()][0]; list.push({ names: ['mine', 'pit'], x: (p.i + 0.5) * CELL, z: (p.j + 0.5) * CELL + 12 }); }
    (w.ranch ? w.ranch.plots : []).forEach((L, i) => list.push({ names: [`plot ${i + 1}`, `plot${i + 1}`], x: L.x, z: L.z }));
    return list.filter((p) => isFinite(p.x) && isFinite(p.z));
  }
  tp(w, h, args) {
    const what = args.join(' ');
    if (!what) this.fail('Teleport where? e.g. /tp home, /tp seaside, /tp 100 -250');
    let to = null;
    const nums = what.split(/[\s,]+/).map(Number);
    if (nums.length === 2 && nums.every(isFinite)) to = { x: nums[0], z: nums[1], label: `${nums[0]}, ${nums[1]}` };
    else if (/^p(layer)?2$/i.test(what) && w.heroes[1]) to = { x: w.heroes[1].x + 2, z: w.heroes[1].z, label: 'player 2' };
    else if (/^(p(layer)?1|me)$/i.test(what) && w.heroes[1]) { h = w.heroes[1]; const a = w.heroes[0]; to = { x: a.x + 2, z: a.z, label: 'player 1' }; }
    else if (/^(jet|vehicle|plane|car)$/i.test(what)) { const j = w.jets[w.heroes.indexOf(h)]; to = { x: j.x + 4, z: j.z + 4, label: 'your vehicle' }; }
    else { const p = find(this.places(w), what); if (p) to = { x: p.x, z: p.z, label: p.names[0], forest: p.forest }; }
    if (!to) this.fail(`No place called "${what}" (try home, a town or war zone name, mine, plot 1, or x z)`);
    if (h.under) this.fail('Climb out of your tunnels first');
    if (h.inBuilding || h.inRocket) this.fail('Go outside first');
    const i = w.heroes.indexOf(h), j = w.jets[i];
    if (h.inJet) {
      // In a vehicle: it comes too (up in the air, hovering, if it can fly)
      j.x = to.x; j.z = to.z;
      if (!CRAFT[j.craft].ground) { j.landed = false; j.y = Math.max(groundAt(to.x, to.z).h + 40, j.y); j.hold = true; j.speed = 0; }
      else { const s = this.landNear(w, to.x, to.z); j.x = s.x; j.z = s.z; }
      h.x = j.x; h.z = j.z;
      return `🌀 Teleported to ${esc(to.label)} (in your ${CRAFT[j.craft].label})`;
    }
    if (h.inBoat) { h.inBoat.rider = null; h.inBoat = null; }
    const s = this.landNear(w, to.x, to.z);
    if (!s) this.fail('Couldn\'t find dry land there');
    h.x = s.x; h.z = s.z; h.elev = 0; h.glide = null; h.tower = null; h.lift = null; h.scope = null; h.placing = null; h.safeT = Math.max(h.safeT || 0, 2);
    w.emit('teleport', { hero: h, at: { x: s.x, z: s.z } });
    return `🌀 Teleported to ${esc(to.label)}${to.forest ? ' (the forest edge: only a helicopter gets into the clearing)' : ''}`;
  }
  // The nearest open land to a spot (spiraling out)
  landNear(w, x, z) {
    for (let r = 0; r < 160; r += 2) {
      const n = Math.max(1, Math.round(r * 1.5));
      for (let k = 0; k < n; k++) {
        const a = k / n * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        if (groundAt(px, pz).kind === 'land' && !w.blocked(px, pz, 0.6)) return { x: px, z: pz };
      }
    }
    return null;
  }

  time(w, h, args) {
    const v = (args[0] || '').toLowerCase();
    const named = { day: 0.5, noon: 0.5, midday: 0.5, night: 0, midnight: 0, sunrise: 0.27, morning: 0.3, dawn: 0.25, sunset: 0.74, evening: 0.78, dusk: 0.76 };
    let c = named[v];
    if (c == null && /^\d+(\.\d+)?$/.test(v) && +v <= 24) c = (+v % 24) / 24;
    if (c == null) this.fail('/time day, night, sunrise, sunset, or an hour 0-24');
    w.clock = c;
    const hr = Math.floor(c * 24), mn = Math.round((c * 24 - hr) * 60);
    return `${w.isNight ? '🌙' : '☀️'} It's ${String(hr).padStart(2, '0')}:${String(mn).padStart(2, '0')}`;
  }
  day(w, h) { return this.time(w, h, ['day']); }
  night(w, h) { return this.time(w, h, ['night']); }

  heal(w, h) {
    h.hp = h.maxHp;
    if (!h.alive) { h.alive = true; h.deadT = 0; }
    const j = w.jets[w.heroes.indexOf(h)];
    if (j && j.alive) j.hp = 100;
    return '❤️ Full health';
  }
  feed(w, h) { h.hunger = HUNGER_MAX; return '🍗 Full up!'; }
  // Power orbs (game/orbs.js)
  power(w, h, args) {
    const v = args.join(' ').toLowerCase() || 'all';
    if (/^(off|none|stop|clear)$/.test(v)) { h.powers = {}; h.ghostStuck = false; return '✨ All your powers are off'; }
    if (/^(charge|recharge|ready)$/.test(v)) { h.powerCD = {}; return '✨ Your blast powers are charged'; }
    if (/^(reset|lock|forget)( all)?$/.test(v)) {
      w.orbs.owned = {};
      for (const x of w.heroes) { x.powers = {}; x.powerCD = {}; x.ghostStuck = false; }
      return '🔒 You\'ve lost every power: win them back in the power dungeons (/tp ghost dungeon)';
    }
    const kinds = v === 'all' ? POWER_IDS.filter((k) => !POWERS[k].instant) : [findKind(v)].filter(Boolean);
    if (!kinds.length) this.fail(`No power called "${v}": ${POWER_IDS.join(', ')}, all or off`);
    for (const k of kinds) w.orbs.activate(h, k);
    return kinds.map((k) => `${POWERS[k].icon} ${POWERS[k].name}`).join(' · ') + ' on!';
  }
  hunger(w, h, args) {
    const v = (args[0] || '').toLowerCase();
    w.noHunger = v === 'off' ? true : v === 'on' ? false : !w.noHunger;
    if (!w.noHunger) for (const x of w.heroes) x.hunger = Math.max(x.hunger ?? HUNGER_MAX, 50);
    return w.noHunger ? '🍗 Hunger is off: you never get hungry' : '🍗 Hunger is on: keep your food meter up (LB / Q eats)';
  }
  god(w, h) {
    h.god = !h.god;
    return h.god ? '🛡️ God mode ON: nothing can hurt you' : '🛡️ God mode off';
  }
  speed(w, h, args) {
    const v = +args[0];
    if (!(v > 0)) this.fail('/speed 2 (0.5 to 5, 1 is normal)');
    h.speedMul = Math.max(0.5, Math.min(5, v));
    return `👟 Walking speed ×${h.speedMul}`;
  }

  spawn(w, h, args) {
    const { what, n } = Commands.split(args);
    // Power orbs (game/orbs.js), in a row in front of you
    if (/^(power )?orbs?\b/i.test(what || '')) {
      const rest = what.replace(/^(power )?orbs?\s*/i, ''), kind = rest ? findKind(rest) : null;
      if (rest && !kind) this.fail(`No power orb called "${rest}": ${POWER_IDS.join(', ')}`);
      const pool = POWER_IDS.filter((o) => !w.orbs.owned[o]);
      if (h.under || h.inBuilding) this.fail('Go outside first');
      const k = Math.max(1, Math.min(30, Math.floor(n)));
      let made = 0;
      for (let i = 0; i < k; i++) {
        const a = h.face + (i - (k - 1) / 2) * 0.3, d = 5 + (i % 3) * 1.5;
        const s = this.landNear(w, h.x + Math.cos(a) * d, h.z + Math.sin(a) * d);
        if (s) { w.orbs.add(kind || pool[i % pool.length] || POWER_IDS[i % POWER_IDS.length], s.x, s.z); made++; }
      }
      return `✨ ${made} ${kind ? POWERS[kind].icon + ' ' + POWERS[kind].name + ' ' : ''}power orb${made === 1 ? '' : 's'} in front of you`;
    }
    const list = Object.entries(MOBS).map(([id, m]) => ({ key: id, names: [id, m.name, ...(id === 'duelist' ? ['swordsman', 'bandit'] : []), ...(id === 'soldier' ? ['red soldier', 'army'] : [])] }));
    const m = find(list, what || 'zombie');
    if (!m) this.fail(`No monster called "${what}": ${Object.keys(MOBS).join(', ')}`);
    if (h.under || h.inBuilding) this.fail('Go outside first');
    const k = Math.max(1, Math.min(30, Math.floor(n)));
    let made = 0;
    for (let i = 0; i < k; i++) {
      const a = h.face + (i - (k - 1) / 2) * 0.35, d = 8 + (i % 3) * 2;
      const s = this.landNear(w, h.x + Math.cos(a) * d, h.z + Math.sin(a) * d);
      if (s && w.spawnMob(m.key, s.x, s.z, null)) made++;
    }
    return `👾 ${made} ${MOBS[m.key].name}${made === 1 ? '' : 's'} appeared!`;
  }
  kill(w, h, args) {
    const all = /all|every/i.test(args.join(' '));
    let n = 0;
    for (const m of w.mobs) {
      if (!m.alive || m.boxer || (!all && Math.hypot(m.x - h.x, m.z - h.z) > 60)) continue;
      w.hurtMob(m, 1e6, h, 0);
      if (!m.alive) n++;
    }
    return n ? `💀 Knocked out ${n} ${n === 1 ? 'enemy' : 'enemies'}${all ? ' (everywhere)' : ' nearby'}` : 'Nobody to knock out';
  }

  summon(w, h, args) {
    const { what, n } = Commands.split(args);
    const r = w.ranch;
    const list = Object.entries(BUILDS).filter(([, d]) => d.animal).map(([id, d]) => ({ key: id, names: [d.name, id, ...(id === 'warbot' ? ['battle bot', 'war robot', 'robot'] : [])] }));
    const b = find(list, what || 'warbot');
    if (!b) this.fail(`Summon what? ${list.map((o) => o.names[0]).join(', ')}`);
    const def = BUILDS[b.key], k = Math.max(1, Math.min(12, Math.floor(n)));
    const free = 24 - r.animals.length;
    if (free <= 0) this.fail('Your land is full of animals (24 at most)');
    // Robots appear right by you; animals on your land (that's where they live)
    const L = r.lands()[0], robot = def.warbot || def.worker, made = Math.min(k, free);
    for (let i = 0; i < made; i++) {
      const a = (i / made) * Math.PI * 2;
      const hx = L.x + Math.cos(a) * 6, hz = L.z + 4 + Math.sin(a) * 6;
      const o = r.build(b.key, hx, hz);
      if (robot && !h.under) { o.x = h.x + Math.cos(a) * 3; o.z = h.z + Math.sin(a) * 3; }
    }
    return `${def.icon} ${made} ${def.name}${made === 1 ? '' : 's'} ${robot ? 'here' : 'on your land'}!${made < k ? ' (your land is full)' : ''}`;
  }

  vehicle(w, h, args) {
    const v = norm(args.join(''));
    const list = CRAFT_IDS.map((id) => ({ key: id, names: [id, CRAFT[id].label, ...(id === 'digger' ? ['excavator'] : []), ...(id === 'heli' ? ['helicopter', 'chopper'] : []), ...(id === 'quad' ? ['drone', 'quadcopter'] : []), ...(id === 'jet' ? ['plane', 'fighter'] : []), ...(id === 'dragon' ? ['dragons', 'drake', 'wyvern'] : [])] }));
    const c = find(list, v || 'jet');
    if (!c) this.fail(`/vehicle ${CRAFT_IDS.join(' | ')}`);
    if (h.inJet) this.fail('Get out of your vehicle first');
    if (h.under || h.inBuilding) this.fail('Go outside first');
    const i = w.heroes.indexOf(h);
    w.crafts[i] = c.key;
    const j = w.jets[i] = w.newJet(i);
    const s = this.landNear(w, h.x + Math.cos(h.face) * 7, h.z + Math.sin(h.face) * 7) || { x: h.x + 7, z: h.z };
    j.x = s.x; j.z = s.z; j.y = groundAt(s.x, s.z).h + CRAFT[c.key].gear; j.yaw = Math.atan2(Math.cos(h.face), Math.sin(h.face));
    if (w.jet === undefined || w.heroes.indexOf(w.hero) === i) w.jet = j;
    w.emit('swapCraft', { hero: h, craft: c.key, label: CRAFT[c.key].label });
    return `🚀 Your ${CRAFT[c.key].label} is right next to you (Y / I to get in)`;
  }

  bomb(w, h, args) {
    const big = args.some((a) => /^(big|huge|mega)$/i.test(a));
    const n = args.map(Number).find((x) => isFinite(x) && x > 0);
    const secs = Math.max(3, Math.min(60, n || 10));
    if (h.under || h.inBuilding || h.inRocket) this.fail('Go outside first');
    const j = w.jets[w.heroes.indexOf(h)];
    const from = h.inJet && j ? { x: j.x, z: j.z } : h;
    const d = big ? 5 : 3, s = this.landNear(w, from.x + Math.cos(h.face) * d, from.z + Math.sin(h.face) * d);
    if (!s) this.fail('No dry land here for the sundial');
    w.placeSundial(h, s.x, s.z, secs, big);
    return `☀️💣 ${big ? 'BIG s' : 'S'}undial bomb set: BOOM in ${secs} seconds!`;
  }

  sundial(w, h, args) {
    if (w.doom || w.sundials.some((s) => s.doom)) this.fail('The Sundial is already going!');
    const n = args.map(Number).find((x) => isFinite(x) && x > 0);
    const secs = Math.max(5, Math.min(120, n || 15));
    if (h.under || h.inBuilding || h.inRocket) this.fail('Go outside first');
    const j = w.jets[w.heroes.indexOf(h)];
    const from = h.inJet && j ? { x: j.x, z: j.z } : h;
    const s = this.landNear(w, from.x + Math.cos(h.face) * 6, from.z + Math.sin(h.face) * 6);
    if (!s) this.fail('No dry land here for the Sundial');
    w.placeSundial(h, s.x, s.z, secs, true, true);
    return `☢️ THE SUNDIAL is set: the world ends in ${secs} seconds! Hide in your tunnels to survive (/rebuild undoes the crater)`;
  }

  rebuild(w) {
    if (!CRATERS.list.length) return 'There are no craters to fill in';
    const n = CRATERS.list.length;
    CRATERS.list = [];
    for (const h of w.heroes) if (!h.under && !h.inJet) h.safeT = Math.max(h.safeT || 0, 1);
    return `🏗️ ${n === 1 ? 'The crater is' : `All ${n} craters are`} filled in, and everything is back`;
  }

  ammo(w, h) {
    const j = w.jets[w.heroes.indexOf(h)];
    if (j) { j.bombs = 8; j.missileCD = 0; j.boost = 1; if (j.ammo) for (const k of ARTY_IDS) j.ammo[k] = ARTY[k].ammo; }
    h.arrows = Math.max(h.arrows || 0, 99);
    return '🎆 Bombs, artillery, missiles and arrows refilled';
  }

  peace(w) {
    if (w.warWon) return '🕊️ The war is already over';
    for (const id of CAMP_IDS) w.liberateCamp(id);
    w.winWar();
    return '🕊️ Every camp is free: the war is over!';
  }

  sphere(w, h, args) {
    const sure = args.some((a) => /^(confirm|yes|go|do it)$/i.test(a));
    const num = args.find((a) => /^\d+(\.\d+)?$/.test(a));
    let r = num ? +num : null, c;
    const pend = this.pending && Date.now() - this.pending.t < 60000 ? this.pending : null;
    if (sure && !r && pend) { r = pend.r; c = pend.c; }
    if (!r) this.fail(sure ? 'Nothing to confirm: type /sphere 20 first (20 = how many meters out from you)' : '/sphere <size in meters>, e.g. /sphere 20');
    if (r < 1 || r > 500) this.fail('The sphere has to be 1 to 500 meters');
    const i = w.heroes.indexOf(h), j = w.jets[i];
    if (h.inJet && j && j.under) this.fail('Drive the excavator out of your tunnels first');
    c = c || centerOf(w, h);
    if (sure && pend && pend.r === r && Math.hypot(pend.c.x - c.x, pend.c.z - c.z) < 4) c = pend.c;
    const plan = resetPlan(w, c, r), what = describePlan(plan);
    if (!what.length) { this.pending = null; return `✨ Everything within ${r} m is already the way it began`; }
    if (!sure) {
      this.pending = { r, c, t: Date.now() };
      const warn = losesStuff(plan) ? '<br>⚠️ <b>Things you built or bought in there are gone for good (no refund).</b>' : '';
      return `🔄 Reset everything within <b>${r} m</b> of you? That's ${esc(what.join(', '))}.${warn}<br>Type <b>/sphere confirm</b> to do it.`;
    }
    this.pending = null;
    resetApply(w, plan);
    return `🔄 Reset! Everything within ${r} m is back the way it began: ${esc(what.join(', '))}`;
  }

  where(w, h) {
    const g = groundAt(h.x, h.z);
    return `📍 x ${Math.round(h.x)}, z ${Math.round(h.z)}${g.island && g.island.name ? ` · ${esc(g.island.name)}` : ''}${h.under ? ' · in your tunnels' : ''}`;
  }

  clear() { this.log.innerHTML = ''; return ''; }
}
