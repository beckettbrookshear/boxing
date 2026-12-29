// Mega Mix online: play with friends anywhere, over a private network
// (Tailscale) or the home Wi-Fi.
//
// The host's computer runs the real game. Each friend who joins gets a hero
// (and vehicle) in the host's world (World.addRemoteHero). Their browser sends
// its controls to the host about 30 times a second; the host sends each friend
// what's around them about 15 times a second: the players and their vehicles,
// the monsters and townsfolk nearby, arrows and bullets, the time of day, the
// gold and trophies, and what just happened (events: sounds and popups).
//
// A friend's screen has its own World, only for drawing (it never runs the
// game). Their own hero comes first in it, so the usual scene and HUD work
// as they do for one player. Things only the host can do for now: trade,
// build on your land, the mini-games, the war zones' battles, boats and tunnels.
//
// The server (server.py /net) just passes messages along.

const SEND_EVERY = 1 / 15;      // host -> friends
const INPUT_EVERY = 1 / 30;     // friend -> host
const NEAR = 260;               // monsters, townsfolk and shots this close to a friend are sent to them
const COLORS = [0xe0402f, 0xf0a020, 0x9a50e0, 0x20b8c8, 0xe050a8, 0x80c030, 0xffffff];
// Held controls are copied as they are; button presses are kept until the host's next frame
const HELD = ['moveX', 'moveY', 'lookX', 'lookY', 'tank', 'block', 'fireHeld'];
const PRESS = ['jab', 'cross', 'hook', 'upper', 'power', 'slipL', 'slipR', 'camToggle'];
// The scene's effects (render/world.js effect) worth showing for someone else's doing
const FX = new Set(['artyFire', 'bigBoom', 'blast', 'bombSplash', 'botZap', 'bulletGround', 'chest', 'clusterOpen', 'dig', 'firework',
  'heroHit', 'hit', 'jetCrash', 'kill', 'landed', 'mechJump', 'mechSlam', 'mechStep', 'missileBoom', 'nuke', 'orbGot', 'power',
  'powerTeleport', 'resetSphere', 'respawn', 'shieldHit', 'shotWall', 'snipe', 'swing', 'takeoff', 'warp', 'explode', 'boom']);
// The war zones' battles (game/warzones.js) aren't on a friend's screen yet: don't tell them about them
const WAR_ONLY = new Set(['allyDown', 'champBeaten', 'cryptCleared', 'cryptWave', 'planeDown', 'planeHit', 'skyCleared', 'towerKill',
  'warBoom', 'warShot', 'warbotFixed', 'warbotHurt', 'zoneWake']);
// Menus only the host can open for now
const HOST_ONLY = new Set(['tradeOpen', 'buildOpen', 'warpOpen', 'powersOpen', 'teleportMapOpen', 'mission']);
// Moved smoothly between updates (angles turn the short way round)
const SMOOTH = ['x', 'y', 'z', 'elev', 'face', 'pitch', 'yaw', 'roll', 'aim'];
const ANGLES = new Set(['face', 'yaw', 'roll', 'aim']);

const wsUrl = (q) => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${location.pathname.replace(/[^/]*$/, '')}net?${q}`;
const R3 = (v) => Math.round(v * 1000) / 1000;
const wrap = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

// Game objects -> plain JSON. Other people and monsters inside become
// references ({ $ref: id, ... }); `full` keeps their simple fields too (for events).
function pack(v, depth, max, full) {
  if (v === null || v === undefined) return v;
  const t = typeof v;
  if (t === 'number') return Number.isFinite(v) ? R3(v) : null;
  if (t === 'string' || t === 'boolean') return v;
  if (t !== 'object' || v instanceof Set || v instanceof Map || v.isObject3D || v.nodeType) return undefined;
  if (depth > 0 && typeof v.id === 'number' && typeof v.x === 'number') {
    const r = { $ref: v.id, x: R3(v.x), z: R3(v.z) };
    if (full) for (const k in v) { const x = v[k]; if (k !== 'id' && (typeof x === 'string' || typeof x === 'boolean' || (typeof x === 'number' && Number.isFinite(x)))) r[k] = typeof x === 'number' ? R3(x) : x; }
    return r;
  }
  if (depth >= max) return undefined;
  if (Array.isArray(v)) return v.length > 256 ? undefined : v.map((x) => { const p = pack(x, depth + 1, max, full); return p === undefined ? null : p; });
  const o = {};
  for (const k in v) {
    if (k === 'netIn' || k === 'netLook' || k.charCodeAt(0) === 95) continue;   // (and _private things)
    const p = pack(v[k], depth + 1, max, full);
    if (p !== undefined) o[k] = p;
  }
  return o;
}

// ================================================================== host
export class NetHost {
  // world: the host's World. onChange(): someone joined or left (for the HUD).
  constructor(world, { onChange = () => {}, onEvent = () => {} } = {}) {
    this.w = world;
    this.friends = new Map();   // their number on the server -> { nid, hero, name, events, press, mouseX, mouseY }
    this.onChange = onChange;
    this.onEvent = onEvent;
    this.sendT = 0;
    this.status = 'connecting';
    this.busy = false;          // the host is off in a mini-game or a menu
    world.online = true;
    world.on((e) => this.event(e));
    this.connect();
  }

  connect() {
    this.ws = new WebSocket(wsUrl('role=host'));
    this.ws.onopen = () => { this.status = 'open'; this.onChange(); };
    this.ws.onclose = () => {
      this.status = 'closed';
      if (this.closed) return;
      // Lost the server (or another window took over hosting): everyone leaves
      for (const f of [...this.friends.values()]) this.leave(f.nid);
      this.onChange();
    };
    this.ws.onmessage = (m) => {
      const s = String(m.data), bar = s.indexOf('|');
      const nid = +s.slice(0, bar);
      let msg;
      try { msg = JSON.parse(s.slice(bar + 1)); } catch { return; }
      if (msg.t === 'join') this.join(nid, msg.name);
      else if (msg.t === 'leave') this.leave(nid);
      else if (msg.t === 'in') this.input(nid, msg);
    };
  }

  join(nid, name) {
    if (this.friends.has(nid)) return;
    const used = new Set([...this.friends.values()].map((f) => f.hero.color));
    const color = COLORS.find((c) => !used.has(c)) ?? COLORS[nid % COLORS.length];
    const hero = this.w.addRemoteHero(nid, name || 'Friend', color);
    const f = { nid, hero, name: hero.name, events: [], press: {}, mouseX: 0, mouseY: 0 };
    this.friends.set(nid, f);
    this.sendTo(nid, { t: 'welcome', map: this.w.map, me: hero.id, name: hero.name });
    this.onChange({ joined: hero });
  }

  leave(nid) {
    const f = this.friends.get(nid);
    if (!f) return;
    this.friends.delete(nid);
    this.w.removeRemoteHero(f.hero);
    this.onChange({ left: f.hero });
  }

  // A friend's controls: held ones as they are now, presses saved up for the next frame
  input(nid, msg) {
    const f = this.friends.get(nid);
    if (!f) return;
    const held = {};
    for (const k of HELD) held[k] = typeof msg[k] === 'number' ? Math.max(-1, Math.min(1, msg[k])) : !!msg[k];
    f.held = held;
    for (const k of PRESS) if (msg[k]) f.press[k] = true;
    f.mouseX += +msg.mouseDX || 0;
    f.mouseY += +msg.mouseDY || 0;
    f.look = msg.look && Number.isFinite(msg.look.face) && Number.isFinite(msg.look.pitch) ? msg.look : null;
  }

  // Before the world's update: hand each friend's controls to their hero
  beforeUpdate() {
    for (const f of this.friends.values()) {
      const h = f.hero, s = { ...(f.held || {}), ...f.press, mouseDX: f.mouseX, mouseDY: f.mouseY };
      f.press = {}; f.mouseX = f.mouseY = 0;
      // On foot in first person their own screen turns them (so looking around
      // never lags): take where they're facing as it is
      if (f.look && onFootFirst(h)) {
        h.face = wrap(f.look.face); h.pitch = Math.max(-1.25, Math.min(1.25, f.look.pitch));
        s.lookX = s.lookY = s.mouseDX = s.mouseDY = 0;
      }
      h.netIn = s;
    }
  }

  // Something happened in the world: a friend's own goes to them, the rest to
  // everyone as effects. Returns true if it was a friend's (not for the host's screen).
  event(e) {
    if (!this.friends.size) return false;
    const who = whoseEvent(e);
    const mine = who && who.remote ? this.friends.get(who.nid) : null;
    let packed = null;
    for (const f of this.friends.values()) {
      const own = f === mine;
      if (!own && ((who && !FX.has(e.type)) || WAR_ONLY.has(e.type))) continue;
      if (f.events.length > 80) continue;
      packed = packed || pack(e, 0, 4, true);
      f.events.push(own ? { ...packed, mine: 1 } : packed);
    }
    return !!mine;
  }

  update(dt) {
    if (this.status !== 'open' || !this.friends.size) return;
    this.sendT -= dt;
    if (this.sendT > 0) return;
    this.sendT = SEND_EVERY;
    const w = this.w;
    const shared = {
      t: 's', time: R3(w.time), clock: R3(w.clock), dayCount: w.dayCount || 0, gold: Math.floor(w.gold), carrying: pack(w.carrying, 0, 3),
      trophies: w.trophies, liberated: w.liberated, warWon: !!w.warWon, allDone: !!w.allDone, challengesWon: w.challengesWon,
      chests: w.chests.map((c) => (c.open ? 1 : 0)).join(''), quests: Object.fromEntries(w.quests.map((q) => [q.id, q.status])),
      busy: this.busy, host: w.heroes[0] ? w.heroes[0].name : '',
      heroes: w.heroes.map((h) => pack(h, 0, 3)), jets: w.jets.map((j) => pack(j, 0, 3)),
    };
    for (const f of this.friends.values()) {
      const h = f.hero, j = w.jets[h.index], p = h.inJet && j ? j : h;
      const near = (e) => Math.abs(e.x - p.x) < NEAR && Math.abs(e.z - p.z) < NEAR;
      const nearPos = (e) => near(e.pos || e);
      const msg = {
        ...shared, me: h.id,
        mobs: w.mobs.filter(near).map((m) => pack(m, 0, 2)),
        npcs: w.npcs.filter(near).map((n) => pack(n, 0, 2)),
        items: w.items.filter(near).map((i) => pack(i, 0, 2)),
        shots: w.shots.filter(near).map((s) => pack(s, 0, 2)),
        bullets: w.bullets.filter(near).map((b) => pack(b, 0, 2)),
        bombs: w.bombs.filter(near).map((b) => pack(b, 0, 2)),
        missiles: w.missiles.filter(nearPos).map((m) => pack(m, 0, 2)),
        ev: f.events,
      };
      f.events = [];
      this.sendTo(f.nid, msg);
    }
  }

  sendTo(nid, msg) { if (this.ws.readyState === 1) this.ws.send(`${nid}|${JSON.stringify(msg)}`); }

  get count() { return this.friends.size; }
  get isHost() { return true; }
  get isClient() { return false; }

  close() {
    this.closed = true;
    try { this.ws.close(); } catch { /* ignore */ }
    for (const f of [...this.friends.values()]) this.leave(f.nid);
    this.w.online = false;
  }
}

// On foot (not in a vehicle, a boat, the tunnels or a building) and looking
// through your own eyes: the only time a friend's screen turns them itself.
const onFootFirst = (h) => h.alive && h.cameraMode === 'first' && !h.inJet && !h.inRocket && !h.inBoat && !h.under && !h.inBuilding && !h.glide;

// ================================================================== friend
// The friend's side. makeWorld(map): a new World (for drawing) once the host
// says which map it is. onEvent(e, mine): something happened (mine: to me).
export class NetClient {
  constructor(name, { makeWorld, onWelcome = () => {}, onEvent = () => {}, onFx = () => {}, onStatus = () => {} }) {
    this.name = name;
    this.makeWorld = makeWorld;
    this.onWelcome = onWelcome;
    this.onEvent = onEvent;
    this.onFx = onFx;
    this.onStatus = onStatus;
    this.w = null;
    this.status = 'connecting';
    this.byId = new Map();      // id -> object on this screen (players, monsters, townsfolk, ...)
    this.jetOf = new Map();     // player id -> their vehicle
    this.sendT = 0;
    this.press = {};
    this.mouseX = this.mouseY = 0;
    this.lastSnap = 0;
    this.ws = new WebSocket(wsUrl(`role=join&name=${encodeURIComponent(name)}`));
    this.ws.onopen = () => this.setStatus('waiting');
    this.ws.onclose = () => { if (!this.closed) this.setStatus(this.status === 'nohost' ? 'nohost' : 'closed'); };
    this.ws.onmessage = (m) => {
      let msg;
      try { msg = JSON.parse(m.data); } catch { return; }
      if (msg.t === 'nohost') this.setStatus('nohost');
      else if (msg.t === 'hostgone') this.setStatus('hostgone');
      else if (msg.t === 'welcome') this.welcome(msg);
      else if (msg.t === 's' && this.w) this.apply(msg);
    };
  }

  setStatus(s) { this.status = s; this.onStatus(s); }

  welcome(msg) {
    this.me = msg.me;
    this.name = msg.name;
    this.w = this.makeWorld(msg.map);
    this.w.online = true;
    this.w.netClient = this;
    this.w.noSave = true;
    const h = this.w.heroes[0];
    h.name = msg.name;
    this.setStatus('playing');
    this.onWelcome(this.w);
  }

  // A snapshot from the host: update everything on this screen to match
  apply(s) {
    const w = this.w;
    this.lastSnap = performance.now();
    this.busy = s.busy;
    this.hostName = s.host;
    if (Math.abs(w.time - s.time) > 1) w.time = s.time;
    w.clock = s.clock; w.dayCount = s.dayCount;
    w.gold = s.gold; w.carrying = s.carrying;
    w.trophies = s.trophies; w.liberated = s.liberated; w.warWon = s.warWon; w.allDone = s.allDone; w.challengesWon = s.challengesWon;
    [...s.chests].forEach((c, i) => { if (w.chests[i]) w.chests[i].open = c === '1'; });
    for (const q of w.quests) if (s.quests[q.id]) q.status = s.quests[q.id];

    // The players: me first, then everyone else in the host's order
    const order = [...s.heroes.filter((h) => h.id === this.me), ...s.heroes.filter((h) => h.id !== this.me)];
    const jets = new Map(s.heroes.map((h, i) => [h.id, s.jets[i]]));
    const mine = w.heroes[0];
    const heroes = [], newJets = [];
    order.forEach((p, i) => {
      const own = p.id === this.me;
      let h = own ? mine : this.byId.get(p.id);
      if (!h || (h.kind !== 'hero')) h = {};
      const keep = own && this.predicting ? { face: h.face, pitch: h.pitch } : null;
      this.fill(h, p, true);
      if (keep && onFootFirst(h)) Object.assign(h, keep);
      h.index = i;
      h.remote = !own;
      h.slot = null;
      heroes.push(h);
      this.byId.set(p.id, h);
      let j = this.jetOf.get(p.id);
      const pj = jets.get(p.id);
      if (!j) { j = own ? w.jets[0] : {}; this.jetOf.set(p.id, j); }
      if (pj) this.fill(j, pj, true);
      j.index = i;
      newJets.push(j);
    });
    const ids = new Set(order.map((p) => p.id));
    for (const id of [...this.jetOf.keys()]) if (!ids.has(id)) this.jetOf.delete(id);
    w.heroes = heroes; w.jets = newJets;
    w.crafts = newJets.map((j) => j.craft || 'jet');
    w.hero = heroes[0]; w.jet = newJets[0];

    w.mobs = this.list(s.mobs);
    w.npcs = this.list(s.npcs);
    w.items = this.list(s.items);
    w.shots = this.list(s.shots);
    w.bullets = this.list(s.bullets);
    w.bombs = this.list(s.bombs);
    w.missiles = this.list(s.missiles);
    // Forget anything that's gone
    const live = new Set([...heroes, ...w.mobs, ...w.npcs, ...w.items, ...w.shots, ...w.bullets, ...w.bombs, ...w.missiles].map((e) => e.id));
    for (const id of [...this.byId.keys()]) if (!live.has(id)) this.byId.delete(id);
    // References to people and monsters ({ $ref }) -> the real thing on this screen
    for (const e of [...heroes, ...w.mobs, ...w.npcs, ...w.shots, ...w.missiles, ...w.bombs]) this.link(e, 0);

    for (const e of s.ev || []) {
      const ev = this.link({ ...e }, 0);
      const mine = !!ev.mine;
      delete ev.mine;
      this.onEvent(ev, mine);
    }
  }

  // Update one object in place (so the scene keeps its model and things move smoothly)
  fill(o, p, smooth) {
    const fresh = o.id === undefined;
    o.__t = o.__t || {};
    for (const k in o) if (!(k in p) && k !== '__t' && k !== 'index' && k !== 'remote' && k !== 'slot' && k.charCodeAt(0) !== 95) delete o[k];
    for (const k in p) {
      const v = p[k];
      if (smooth && !fresh && typeof v === 'number' && typeof o[k] === 'number' && SMOOTH.includes(k)) o.__t[k] = v;
      else { o[k] = v; delete o.__t[k]; }
    }
    // Moved a long way (respawned, warped): jump there
    if (o.__t.x !== undefined && (Math.abs(o.__t.x - o.x) > 25 || Math.abs((o.__t.z ?? o.z) - o.z) > 25)) {
      for (const k in o.__t) o[k] = o.__t[k];
      o.__t = {};
    }
    return o;
  }

  list(arr) {
    return (arr || []).map((p) => {
      let o = this.byId.get(p.id);
      if (!o || o.kind === 'hero') o = {};
      this.fill(o, p, true);
      this.byId.set(p.id, o);
      return o;
    });
  }

  link(o, depth) {
    if (!o || typeof o !== 'object' || depth > 4) return o;
    for (const k in o) {
      const v = o[k];
      if (v && typeof v === 'object') {
        if (v.$ref !== undefined) o[k] = this.byId.get(v.$ref) || v;
        else if (k !== '__t') this.link(v, depth + 1);
      }
    }
    return o;
  }

  // Each frame on a friend's screen: send my controls, turn myself, move
  // everyone smoothly toward where the host last said they were.
  frame(s, dt) {
    const w = this.w;
    if (!w) return;
    for (const k of PRESS) if (s[k]) this.press[k] = true;
    this.mouseX += s.mouseDX || 0; this.mouseY += s.mouseDY || 0;
    const h = w.heroes[0];
    // Looking around happens here at once (the host takes where I'm facing)
    this.predicting = onFootFirst(h) && !this.busyMenu;
    if (this.predicting) w.lookAround(h, s, dt);
    this.sendT -= dt;
    if (this.sendT <= 0 && this.ws.readyState === 1) {
      this.sendT = INPUT_EVERY;
      const m = { t: 'in', mouseDX: this.mouseX, mouseDY: this.mouseY };
      for (const k of HELD) m[k] = typeof s[k] === 'number' ? R3(s[k]) : !!s[k];
      Object.assign(m, this.press);
      if (this.predicting) m.look = { face: R3(h.face), pitch: R3(h.pitch || 0) };
      this.press = {}; this.mouseX = this.mouseY = 0;
      this.ws.send(JSON.stringify(m));
    }
    w.time += dt;
    const k = 1 - Math.exp(-dt * 14);
    const ease = (o) => {
      const t = o.__t;
      if (!t) return;
      for (const key in t) {
        if (o === h && this.predicting && (key === 'face' || key === 'pitch')) { delete t[key]; continue; }
        const d = ANGLES.has(key) ? wrap(t[key] - o[key]) : t[key] - o[key];
        o[key] = Math.abs(d) < 1e-4 ? t[key] : o[key] + d * k;
        if (ANGLES.has(key)) o[key] = wrap(o[key]);
      }
    };
    for (const e of w.heroes) ease(e);
    for (const e of w.jets) ease(e);
    for (const e of w.mobs) ease(e);
    for (const e of w.npcs) ease(e);
    // Arrows and bullets fly on by themselves between updates
    for (const b of [...w.shots, ...w.bullets]) {
      if (b.vx !== undefined) { b.x += b.vx * dt; b.z += (b.vz || 0) * dt; if (b.vy !== undefined && b.y !== undefined) b.y += b.vy * dt; }
    }
  }

  get isHost() { return false; }
  get isClient() { return true; }

  // No word from the host for a while
  get stale() { return this.lastSnap && performance.now() - this.lastSnap > 3000; }

  close() {
    this.closed = true;
    try { this.ws.close(); } catch { /* ignore */ }
  }
}

export { HOST_ONLY, FX };

// Whose doing an event was: the player it happened to, or whose turn it was
export const whoseEvent = (e) => (e.hero && e.hero.kind === 'hero' ? e.hero : e.actor && e.actor.kind === 'hero' ? e.actor : null);
