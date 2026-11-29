// Design Aircraft screen: build your own aircraft for the Airplanes game from a
// body, wings, stat points, colors and a name, with a live preview flying
// behind the menu. The design is saved on this device; game/air.js turns it
// into a craft (buildCraft). Builds its own screen elements.
import { Menu, esc } from './ui.js';
import {
  AirGame, CRAFTS, CRAFT_IDS, WINGS, WING_IDS, DESIGN_STAT_MIN, DESIGN_STAT_MAX, DESIGN_BUDGET,
  designPoints, cleanDesign, buildCraft,
} from './game/air.js';

const KEY = 'blockbrawl.aircraft';
const COLORS = [['Red', 0xe0402a], ['Blue', 0x2a6ae0], ['Green', 0x2aa04a], ['Yellow', 0xf0c020], ['Orange', 0xf07a20],
  ['Purple', 0x8a3ad0], ['Pink', 0xe04a9a], ['Teal', 0x10a0a0], ['White', 0xf2f2f2], ['Gray', 0x8a8f98], ['Black', 0x222428]];

const hex = (n) => '#' + n.toString(16).padStart(6, '0');
const cycle = (arr, cur, d) => arr[(arr.indexOf(cur) + d + arr.length) % arr.length];
const swatch = (c) => `<span class="swatch" style="background:${hex(c)}"></span>`;
const colorName = (c) => (COLORS.find((x) => x[1] === c) || ['Custom'])[0];

export function loadDesign() {
  let d = {};
  try { d = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { d = {}; }
  return cleanDesign(d);
}
const saveDesign = (d) => localStorage.setItem(KEY, JSON.stringify(d));

const CSS = `
#air-design { justify-content: flex-start; }
#air-design .panel { min-width: min(520px, 92vw); max-width: 600px; max-height: 96vh; overflow-y: auto; }
#air-design .menu { gap: 0.5vh; margin: 1vh 0; }
#air-design .menu-item { font-size: clamp(14px, 1.6vw, 24px); padding: 0.55vh 1.2vw; }
#air-design .info { font-size: clamp(12px, 1.3vw, 19px); line-height: 1.5; opacity: 0.92; }
#air-design .info b { color: var(--gold); }
#air-design .meter { display: inline-block; width: 7em; height: 0.7em; border: 2px solid #fff; vertical-align: middle; margin: 0 0.5em; position: relative; }
#air-design .meter i { position: absolute; inset: 0; right: auto; background: linear-gradient(#a8f0ff, #20a0e0); }
#air-design .name-edit { margin: 1vh 0; display: flex; flex-direction: column; gap: 0.5vh; align-items: center; }
#air-design .name-edit input { font: inherit; font-size: clamp(16px, 2vw, 28px); text-align: center; padding: 0.4vh 1vw; text-transform: uppercase; }
`;

export class AirDesigner {
  // setPreview(game): show this AirGame behind the menu (null to clear).
  // onDone(design): saved and leaving the screen.
  constructor({ setPreview, onDone }) {
    this.setPreview = setPreview;
    this.onDone = onDone;
    this.design = loadDesign();
    this.editing = false;

    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    this.el = document.createElement('div');
    this.el.id = 'air-design';
    this.el.className = 'screen hidden';
    this.el.innerHTML = `
      <div class="panel">
        <h2>DESIGN AIRCRAFT</h2>
        <div class="menu"></div>
        <div class="info"></div>
        <div class="name-edit hidden"><label>Aircraft name</label><input maxlength="12" autocomplete="off" spellcheck="false"><small>Press Enter to save</small></div>
        <div class="hint"><span class="btn a">A</span> Select &nbsp; ◀▶ Change &nbsp; <span class="btn b">B</span> Save &amp; back</div>
      </div>`;
    document.body.appendChild(this.el);
    this.infoEl = this.el.querySelector('.info');
    this.editEl = this.el.querySelector('.name-edit');
    this.input = this.el.querySelector('input');

    const d = () => this.design;
    const stat = (label, key, what) => ({
      label: () => `${label}: <span class="pips">${'●'.repeat(d()[key])}${'○'.repeat(DESIGN_STAT_MAX - d()[key])}</span> <small>${what}</small>`,
      left: () => { if (d()[key] > DESIGN_STAT_MIN) { d()[key]--; this.changed(); } },
      right: () => { if (d()[key] < DESIGN_STAT_MAX && designPoints(d()) < DESIGN_BUDGET) { d()[key]++; this.changed(); } },
    });
    const color = (label, key) => ({
      label: () => `${label}: ${colorName(d()[key])}${swatch(d()[key])}`,
      left: () => { d()[key] = cycle(COLORS.map((c) => c[1]), d()[key], -1); this.changed(true); },
      right: () => { d()[key] = cycle(COLORS.map((c) => c[1]), d()[key], 1); this.changed(true); },
    });
    this.items = [
      { label: () => `Name: ${esc(d().name)}`, action: () => this.editName() },
      { label: () => `Body: ${CRAFTS[d().frame].label}`,
        left: () => { d().frame = cycle(CRAFT_IDS, d().frame, -1); this.changed(true); },
        right: () => { d().frame = cycle(CRAFT_IDS, d().frame, 1); this.changed(true); } },
      { show: () => d().frame !== 'quad',
        label: () => `${d().frame === 'rocket' ? 'Fins' : 'Wings'}: ${WINGS[d().wings].label} <small>${WINGS[d().wings].desc}</small>`,
        left: () => { d().wings = cycle(WING_IDS, d().wings, -1); this.changed(true); },
        right: () => { d().wings = cycle(WING_IDS, d().wings, 1); this.changed(true); } },
      stat('Engine', 'engine', 'speed & boost'),
      stat('Armor', 'armor', 'health'),
      stat('Handling', 'handling', 'turning'),
      color('Paint', 'color'),
      color('Trim', 'trim'),
      { label: 'Save & Back', action: () => this.done() },
    ];
    this.menu = new Menu(this.el.querySelector('.menu'), [], { onBack: () => this.done() });
  }

  open() {
    this.design = loadDesign();
    this.menu.index = 0;
    this.syncItems();
    this.preview();
  }

  show(on) { this.el.classList.toggle('hidden', !on); }

  syncItems() {
    const cur = this.menu.items[this.menu.index];
    this.menu.items = this.items.filter((it) => !it.show || it.show());
    this.menu.index = Math.max(0, this.menu.items.indexOf(cur));
    this.menu.render();
    this.renderInfo();
  }

  // look: the model changed, so rebuild the preview.
  changed(look = false) {
    this.design = cleanDesign(this.design);
    saveDesign(this.design);
    this.syncItems();
    if (look) this.preview();
    else if (this.game) {
      // Stats only: swap the craft in place so the preview keeps flying.
      const p = this.game.planes[0];
      p.craft = buildCraft(this.design);
      p.maxHp = p.craft.hp;
      p.hp = Math.min(p.hp, p.maxHp);
    }
  }

  // Your aircraft (CPU-flown, so the camera follows it) and a target to chase.
  preview() {
    const craft = buildCraft(this.design);
    const game = new AirGame({
      pilots: [
        { team: 0, name: this.design.name, kind: 'cpu', craft },
        { team: 1, name: 'TARGET', kind: 'cpu', craft: 'plane' },
      ],
      killsToWin: 999, timeLimit: 99999, demo: true,
    });
    game.start();
    this.game = game;
    this.setPreview(game);
  }

  renderInfo() {
    const c = buildCraft(this.design);
    // Bars are relative to the best stock craft in each stat.
    const best = (k) => Math.max(...CRAFT_IDS.map((id) => CRAFTS[id][k])) * 1.25;
    const bar = (label, val, max, text) => `${label}<span class="meter"><i style="width:${Math.min(100, (val / max) * 100)}%"></i></span>${text}<br>`;
    const left = DESIGN_BUDGET - designPoints(this.design);
    this.infoEl.innerHTML =
      bar('Speed', c.speed, best('speed'), Math.round(c.speed)) +
      bar('Turning', c.turn, best('turn'), c.turn.toFixed(2)) +
      bar('Health', c.hp, best('hp'), c.hp) +
      bar('Target size', c.hitR, 3, c.hitR < 2 ? 'small' : c.hitR < 2.6 ? 'medium' : 'big') +
      `<b>${left} point${left === 1 ? '' : 's'} left</b>`;
  }

  // Text entry uses a real text box, so the Xbox and phones show their on-screen keyboard.
  editName() {
    this.editing = true;
    this.editEl.classList.remove('hidden');
    this.input.value = this.design.name;
    const finish = (save) => {
      if (!this.editing) return;
      this.editing = false;
      this.editEl.classList.add('hidden');
      if (save) { this.design.name = this.input.value; this.changed(true); }
      this.input.blur();
    };
    this.finishEdit = finish;
    this.input.onkeydown = (e) => {
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    };
    this.input.onblur = () => finish(true);
    setTimeout(() => { this.input.focus(); this.input.select(); }, 0);
  }

  // s: the input state for this frame.
  handle(s) {
    if (this.editing) {
      // A controller's Menu or View button finishes typing.
      if ((s.pause || s.camToggle) && this.finishEdit) this.finishEdit(true);
      return;
    }
    this.menu.handle(s);
  }

  done() {
    if (this.editing && this.finishEdit) this.finishEdit(true);
    saveDesign(this.design);
    this.game = null;
    this.onDone(this.design);
  }
}
