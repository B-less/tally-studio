// Workspaces (how the panels share the screen, kept on this computer and never in the project), the mixer window and Control Lock.
import { $, $$, toast, changed, extraDocs, clamp } from './util.js';

export const WS = {
  standard: ['Standard', {}],
  compact: ['Compact', { dense: true, tile: 172, mix: false }],
  audio: ['Audio', { split: 0.27, tile: 160, dense: true, mixw: 640, wide: true }],
  sports: ['Sports replay', { drawer: 'rep', keepbin: true, dense: true, tile: 160, mix: false }],
  graphics: ['Graphics', { drawer: 'ovl', keepbin: true, dense: true, tile: 172, mix: false, kind: 'gfx' }],
  multi: ['Multi-monitor', { split: 0.24, dense: true, tile: 200, windows: true }],
  custom: ['Custom', {}]
};
const BASE = { split: 0, tile: 200, dense: false, mix: true, mixw: 0, narrow: false, wide: false, drawer: '', keepbin: false, kind: 'all', windows: false };
const STORE = 'tally-workspaces';
let all = {}, name = 'standard', hooks = {};
try { const s = JSON.parse(localStorage.getItem(STORE) || 'null'); if (s && WS[s.name]) { all = s.all || {}; name = s.name; } else { // what the version before this one remembered
  const o = {}; if (localStorage.getItem('tally-mixer') === '0') o.mix = false; const d = localStorage.getItem('tally-drawer'); if (d) o.drawer = d; if (Object.keys(o).length) all.standard = o; } } catch (e) { }
const keep = () => localStorage.setItem(STORE, JSON.stringify({ name, all }));
export const ws = () => ({ ...BASE, ...WS[name][1], ...all[name] });
export function setWs(change) { all[name] = { ...all[name], ...change }; keep(); show(); }
export function useWs(n) {
  if (!WS[n]) return;
  if (n === 'custom' && !all.custom) all.custom = { ...ws(), windows: false }; // starts from what is on the screen now
  name = n; keep(); show(true);
  if (ws().windows) hooks.windows();
}
export function resetWs() { delete all[name]; keep(); show(true); toast(`${WS[name][0]} workspace is back to how it started.`); }
// fresh: a workspace was just chosen. Only then does it pick which kind of input to show; resizing must not undo the operator's own choice.
function show(fresh) {
  const w = ws(), app = $('.app'), mx = $('#mixer');
  $('#wsSel').value = name;
  app.classList.toggle('dense', w.dense); app.classList.toggle('keepbin', w.keepbin); app.classList.toggle('audiows', w.wide);
  $('#cards').style.setProperty('--tile', w.tile + 'px'); $('#tileSize').value = w.tile;
  mx.style.setProperty('--mixw', w.mixw ? w.mixw + 'px' : 'auto'); mx.style.setProperty('--mixmax', w.wide || w.mixw ? '70vw' : '40vw');
  mx.classList.toggle('narrow', w.narrow); mx.classList.toggle('hidden', !w.mix && !popped());
  for (const [id, on] of [['#mixBtn', w.mix], ['#denseBtn', w.dense]]) $(id).setAttribute('aria-pressed', on);
  if (fresh) hooks.kind(w.kind); hooks.drawer(w.drawer); hooks.fit(); changed();
}
export function setupWorkspace(h) {
  hooks = h;
  const sel = $('#wsSel'); sel.innerHTML = Object.entries(WS).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join('');
  sel.addEventListener('change', () => { useWs(sel.value); sel.blur(); });
  $('#wsReset').addEventListener('click', resetWs);
  $('#mixBtn').addEventListener('click', () => { if (popped()) { popped().focus(); return; } setWs({ mix: !ws().mix }); });
  $('#denseBtn').addEventListener('click', () => setWs({ dense: !ws().dense }));
  $('#tileSize').addEventListener('input', e => setWs({ tile: +e.target.value }));
  grip($('#splitGrip'), (e, at) => { const top = $('.monitors').getBoundingClientRect().top; at.d ??= e.clientY - top - $('#pgm').offsetHeight; setWs({ split: clamp((e.clientY - top - at.d) / innerHeight, 0.15, 0.62) }); }, () => setWs({ split: 0 }));
  grip($('#mixGrip'), e => setWs({ mixw: Math.round(clamp(innerWidth - e.clientX, 190, innerWidth * 0.7)), mix: true }), () => setWs({ mixw: 0 }));
  show(true);
}
function grip(el, move, reset) {
  el.addEventListener('pointerdown', e => {
    e.preventDefault(); el.setPointerCapture(e.pointerId); el.classList.add('on'); const at = {}; move(e, at);
    const m = ev => move(ev, at), up = () => { el.classList.remove('on'); el.removeEventListener('pointermove', m); };
    el.addEventListener('pointermove', m); el.addEventListener('pointerup', up, { once: true }); el.addEventListener('pointercancel', up, { once: true });
  });
  el.addEventListener('dblclick', reset);
}

/* ---------- the mixer in its own window: the same panel moves there and back, so nothing about the sound changes ---------- */
let mixWin = null;
export const popped = () => (mixWin && !mixWin.closed ? mixWin : null);
export function popMixer() {
  if (popped()) { mixWin.close(); return; }
  const w = window.open('/studio/mixer.html', 'tally-mixer', 'popup,width=980,height=520');
  if (!w) { toast('The mixer window was blocked. Allow pop-ups for this page.'); return; }
  const mx = $('#mixer'), next = mx.nextSibling, home = mx.parentNode;
  const arrive = () => {
    if (mixWin === w || w.location.pathname !== '/studio/mixer.html') return;
    mixWin = w; w.document.body.append(mx); extraDocs.add(w.document); guard(w); show();
    w.addEventListener('keydown', e => { if (!/^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(e.target.tagName)) document.dispatchEvent(new KeyboardEvent('keydown', e)); });
    w.addEventListener('pagehide', () => { extraDocs.delete(w.document); home.insertBefore(mx, next); mixWin = null; show(); });
  };
  w.addEventListener('load', arrive); if (w.document.readyState === 'complete') arrive();
}
addEventListener('pagehide', () => { if (popped()) mixWin.close(); });

/* ---------- Control Lock: this screen stops answering clicks and keys. Controllers, the switcher app and scripts keep working. ---------- */
let on = false, held = 0;
export const locked = () => on;
export function setLock(v) {
  on = v; for (const d of [document, ...extraDocs]) d.documentElement.classList.toggle('locked', v);
  const b = $('#lockBtn'); b.querySelector('span').textContent = v ? 'Hold to unlock' : 'Lock'; b.setAttribute('aria-pressed', v); b.style.setProperty('--h', '0%');
  toast(v ? 'This screen is locked. Hold the button for a second to unlock.' : 'Unlocked.');
}
function guard(w) {
  const stop = e => {
    if (!on) return;
    const t = e.target, mineToo = t && t.closest && t.closest('#lockBtn');
    if (mineToo || (e.type === 'keydown' && e.key === 'Tab')) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.type === 'pointerdown' || e.type === 'keydown' && !e.repeat) toast('This screen is locked. Hold the button at the bottom right to unlock.');
  };
  for (const n of ['pointerdown', 'mousedown', 'click', 'dblclick', 'contextmenu', 'keydown', 'dragstart', 'wheel', 'beforeinput']) w.addEventListener(n, stop, { capture: true, passive: false });
}
export function setupLock() {
  guard(window);
  const b = $('#lockBtn'), end = () => { cancelAnimationFrame(held); held = 0; b.style.setProperty('--h', '0%'); };
  const begin = () => {
    if (!on || held) return; const t0 = performance.now();
    const f = () => { const p = (performance.now() - t0) / 1000; if (p >= 1) { end(); skip = true; setLock(false); return; } b.style.setProperty('--h', (p * 100).toFixed(0) + '%'); held = requestAnimationFrame(f); };
    held = requestAnimationFrame(f);
  };
  let skip = false; // the click at the end of the hold must not lock it again
  b.addEventListener('pointerdown', begin); for (const n of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) b.addEventListener(n, end);
  b.addEventListener('keydown', e => { if (on && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); if (!e.repeat) begin(); } }); b.addEventListener('keyup', end);
  b.addEventListener('click', () => { if (skip) { skip = false; return; } if (!on) setLock(true); });
}
export { $$ };
