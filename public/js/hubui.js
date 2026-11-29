// On-screen text for Block Street (game/hub.js): counters, the "press A" prompt,
// the dialog box, and a toast when you find something. Builds its own elements
// and styles, so it doesn't need anything in index.html or style.css.
import { esc } from './ui.js';

const CSS = `
#hub-hud { position: fixed; inset: 0; pointer-events: none; padding: var(--safe-y, 4vh) var(--safe-x, 5vw); font-weight: 800; }
#hub-hud .hub-title { font-size: clamp(18px, 2.4vw, 36px); font-style: italic; font-weight: 900; text-shadow: 0 3px 0 #000; }
#hub-hud .hub-count { font-size: clamp(14px, 1.6vw, 24px); text-shadow: 0 2px 0 #000; margin-top: 0.4vh; }
#hub-hud .hub-count b { color: var(--gold, #ffd23f); }
#hub-hud .hub-keys { position: absolute; right: var(--safe-x, 5vw); top: var(--safe-y, 4vh); font-size: clamp(12px, 1.3vw, 19px); opacity: 0.85; text-align: right; text-shadow: 0 2px 0 #000; line-height: 1.5; }
#hub-prompt { position: absolute; left: 50%; bottom: 16vh; transform: translateX(-50%); font-size: clamp(18px, 2.4vw, 36px);
  background: #000a; border: 3px solid #fff4; padding: 0.8vh 1.6vw; text-shadow: 0 2px 0 #000; white-space: nowrap; }
#hub-dialog { position: absolute; left: 50%; bottom: 8vh; transform: translateX(-50%); width: min(900px, 90vw); background: rgba(8,10,20,0.92);
  border: 3px solid var(--gold, #ffd23f); padding: 2vh 2vw; pointer-events: auto; }
#hub-dialog .who { color: var(--gold, #ffd23f); font-size: clamp(16px, 2vw, 30px); font-style: italic; }
#hub-dialog .sub { font-size: clamp(12px, 1.3vw, 18px); opacity: 0.75; margin-top: 0.2vh; }
#hub-dialog .text { font-weight: 600; font-size: clamp(15px, 1.8vw, 26px); line-height: 1.4; margin: 1vh 0 1.5vh; }
#hub-dialog .opts { display: flex; gap: 1.2vw; }
#hub-dialog .opt { font: inherit; font-weight: 800; font-size: clamp(14px, 1.7vw, 24px); padding: 0.6vh 1.4vw; color: #ccd; background: #ffffff12;
  border: 3px solid transparent; text-transform: uppercase; cursor: pointer; }
#hub-dialog .opt.sel { color: #000; background: var(--gold, #ffd23f); border-color: #fff; }
#hub-toast { position: absolute; left: 50%; top: 22vh; transform: translateX(-50%); text-align: center; opacity: 0; transition: opacity 0.3s; }
#hub-toast.show { opacity: 1; }
#hub-toast .big { font-size: clamp(28px, 5vw, 80px); font-style: italic; font-weight: 900; color: var(--gold, #ffd23f);
  -webkit-text-stroke: 2px #000; text-shadow: 0 6px 0 #000, 0 0 40px #ffd23f88; }
#hub-toast .small { font-size: clamp(14px, 1.8vw, 26px); text-shadow: 0 2px 0 #000; margin-top: 0.5vh; }
.hub-chip { display: inline-block; width: 0.9em; height: 0.9em; border: 2px solid #fff; vertical-align: -0.1em; margin: 0 0.2em; }
`;

export class HubUI {
  constructor() {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    this.el = document.createElement('div');
    this.el.id = 'hub-hud';
    this.el.className = 'hidden';
    this.el.innerHTML = `
      <div class="hub-title">BLOCK STREET</div>
      <div class="hub-count" id="hub-blocks"></div>
      <div class="hub-count" id="hub-beaten"></div>
      <div class="hub-keys">Move: Left stick / WASD<br>Talk / Fight: A / Enter<br>Leave: B / Esc</div>
      <div id="hub-prompt" class="hidden"></div>
      <div id="hub-dialog" class="hidden"></div>
      <div id="hub-toast"><div class="big"></div><div class="small"></div></div>`;
    // Above the 3D canvas, below the focus overlay
    document.body.insertBefore(this.el, document.getElementById('pad-status'));
    this.q = (sel) => this.el.querySelector(sel);
    this.lastDialog = null;
    this.toastTimer = null;
    this.onOption = null; // set by the owner: (index) => void, for mouse clicks
  }

  show(on) { this.el.classList.toggle('hidden', !on); if (!on) this.hideToast(); }

  update(hub) {
    this.q('#hub-blocks').innerHTML = `Golden Blocks: <b>${hub.found.length} / ${hub.blocksTotal}</b>`;
    this.q('#hub-beaten').innerHTML = `Fighters beaten: <b>${hub.beaten.length} / ${hub.npcs.length}</b>`;

    const prompt = this.q('#hub-prompt');
    prompt.classList.toggle('hidden', !hub.prompt || !!hub.dialog);
    if (hub.prompt) prompt.innerHTML = `<span class="btn a">A</span> ${esc(hub.prompt)}`;

    const box = this.q('#hub-dialog');
    const d = hub.dialog;
    box.classList.toggle('hidden', !d);
    const key = d ? `${d.speaker}|${d.text}|${d.index}` : null;
    if (d && key !== this.lastDialog) {
      box.innerHTML = `<div class="who">${esc(d.speaker)}</div>${d.sub ? `<div class="sub">${esc(d.sub)}</div>` : ''}
        <div class="text">${esc(d.text)}</div>
        <div class="opts">${d.options.map((o, i) => `<button class="opt${i === d.index ? ' sel' : ''}" data-i="${i}">${esc(o.label)}</button>`).join('')}</div>`;
      box.querySelectorAll('.opt').forEach((b) => b.addEventListener('click', () => this.onOption && this.onOption(Number(b.dataset.i))));
    }
    this.lastDialog = key;
  }

  toast(big, small, ms = 2600) {
    const t = this.q('#hub-toast');
    t.querySelector('.big').textContent = big;
    t.querySelector('.small').innerHTML = small;
    t.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.hideToast(), ms);
  }

  hideToast() { this.q('#hub-toast').classList.remove('show'); }
}
