// PTZ camera control (VISCA over IP) through the server, plus the control pad window.
import { S, getInput, inputNum } from './state.js';
import { $, esc, toast, changed } from './util.js';

export function ptzDefaults(inp) {
  inp.ptz = Object.assign({ on: false, host: '', port: 0, proto: 'sony', speed: 0.5, previewPreset: 0 }, inp.ptz || {});
  return inp.ptz;
}
export async function ptz(inp, cmd, args = {}) {
  const p = inp && inp.ptz;
  if (!p || !p.on || !p.host) { toast(`${inp ? inp.name : 'That input'} has no PTZ camera set up. Edit the input to add its address.`); return false; }
  try {
    const r = await fetch('/api/ptz', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ host: p.host, port: p.port || undefined, proto: p.proto, speed: p.speed }, args, { cmd })) });
    const j = await r.json();
    if (!j.ok) { toast('PTZ: ' + (j.error || 'no answer')); return false; }
    return true;
  } catch (e) { toast('PTZ needs the Tally Studio server.'); return false; }
}
// called when an input goes to preview: recall its preset (a "PTZ virtual input")
export function ptzOnPreview(inp) {
  const p = inp && inp.ptz;
  if (p && p.on && p.host && p.previewPreset > 0) ptz(inp, 'recall', { preset: p.previewPreset - 1 });
}

let dlgEl = null;
export function ptzPad(inp) {
  if (!inp) return;
  ptzDefaults(inp);
  if (!dlgEl) { dlgEl = document.createElement('dialog'); $('#dialogs').append(dlgEl); }
  const d = dlgEl, p = inp.ptz;
  let store = false;
  const dirBtn = (dir, label) => `<button class="k ptzk" data-dir="${dir}" aria-label="${dir}">${label}</button>`;
  d.innerHTML = `<h2>PTZ: ${esc(inputNum(inp.id) + ' ' + inp.name)}</h2><div class="lcd">
    <div class="ptzwrap"><div class="ptzpad">
      ${dirBtn('upleft', '↖')}${dirBtn('up', '↑')}${dirBtn('upright', '↗')}
      ${dirBtn('left', '←')}<button class="k ptzk" data-home title="Home">⌂</button>${dirBtn('right', '→')}
      ${dirBtn('downleft', '↙')}${dirBtn('down', '↓')}${dirBtn('downright', '↘')}
    </div>
    <div class="ptzside"><button class="k" data-zoom="zoomin">Zoom +</button><button class="k" data-zoom="zoomout">Zoom −</button>
      <button class="k" data-focus="focusauto">Auto focus</button>
      <label class="lf" style="grid-template-columns:60px 1fr">Speed <input type="range" id="pzSpeed" min="0.05" max="1" step="0.05" value="${p.speed}"></label></div></div>
    <div class="lf">Presets <div class="keys c4" id="pzPre">${Array.from({ length: 8 }, (_, k) => `<button class="k" data-pre="${k}">${k + 1}</button>`).join('')}</div></div>
    <div class="lbtns"><button class="lbtn" id="pzStore">Store mode</button><span class="hint" id="pzHint">Press a preset to move the camera there.</span></div>
    <p class="hint">Hold a direction or zoom button to move; release to stop. Camera ${esc(p.host || 'not set')} (${esc(p.proto)}).</p>
  </div><div class="row-end"><button class="k" id="pzClose">Close</button></div>`;
  const hold = (el, start, stop) => {
    el.addEventListener('pointerdown', e => { el.setPointerCapture(e.pointerId); el.classList.add('amber'); start(); });
    const end = () => { if (!el.classList.contains('amber')) return; el.classList.remove('amber'); stop(); };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end); el.addEventListener('lostpointercapture', end);
  };
  d.querySelectorAll('[data-dir]').forEach(b => hold(b, () => ptz(inp, 'move', { dir: b.dataset.dir }), () => ptz(inp, 'stop')));
  d.querySelectorAll('[data-zoom]').forEach(b => hold(b, () => ptz(inp, b.dataset.zoom), () => ptz(inp, 'zoomstop')));
  d.querySelector('[data-home]').addEventListener('click', () => ptz(inp, 'home'));
  d.querySelector('[data-focus]').addEventListener('click', () => ptz(inp, 'focusauto'));
  $('#pzSpeed', d).addEventListener('input', e => { p.speed = +e.target.value; changed(); });
  $('#pzStore', d).addEventListener('click', e => { store = !store; e.target.classList.toggle('on', store); $('#pzHint', d).textContent = store ? 'Press a preset to save the current position into it.' : 'Press a preset to move the camera there.'; });
  d.querySelectorAll('[data-pre]').forEach(b => b.addEventListener('click', async () => {
    const k = +b.dataset.pre;
    if (await ptz(inp, store ? 'store' : 'recall', { preset: k }) && store) { toast(`Saved preset ${k + 1}`); store = false; $('#pzStore', d).classList.remove('on'); }
  }));
  $('#pzClose', d).addEventListener('click', () => d.close());
  d.showModal();
}
