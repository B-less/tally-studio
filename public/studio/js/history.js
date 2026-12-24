// Undo and redo for the setup: inputs, titles, scenes, sound settings, overlays and transitions.
// Switching is never undone: what is on Program and Preview, and which overlays are on air, stay as they are.
import { S, newInput, getInput, tally } from './state.js';
import { activate, teardown } from './media.js';
import { dropMinus } from './audio.js';
import { serialize, signature, KEEP } from './project.js';
import { changed, toast, bus } from './util.js';

const MAX = 60;
let past = [], future = [], cur = null, curSig = '', timer = 0, busy = false;
const copy = o => JSON.parse(JSON.stringify(o));
export const canUndo = () => past.length > 0, canRedo = () => future.length > 0;

export function startHistory() {
  const reset = () => { past = []; future = []; cur = serialize(); curSig = signature(cur); changed(); };
  bus.on('loaded', reset); reset();
  // look after anything the operator does here; what moves by itself (clocks, playlists) isn't in the signature
  for (const e of ['pointerup', 'keyup', 'change']) addEventListener(e, () => { clearTimeout(timer); timer = setTimeout(note, 350); }, true);
}
export function note() {
  if (busy || !cur) return;
  const now = serialize(), sig = signature(now);
  if (sig === curSig) return;
  past.push(cur); if (past.length > MAX) past.shift();
  future = []; cur = now; curSig = sig; changed();
}
async function go(from, to, word) {
  clearTimeout(timer); note();
  if (busy) return;
  if (!from.length) { toast(`Nothing to ${word}.`); return; }
  busy = true;
  try {
    const target = from.pop(); to.push(cur);
    const left = await apply(target);
    cur = serialize(); curSig = signature(cur);
    if (left.length) toast(left.join(' '), 6000);
  } finally { busy = false; changed(); }
}
export const undo = () => go(past, future, 'undo');
export const redo = () => go(future, past, 'redo');

const SOURCE = ['src', 'url', 'device', 'micDevice', 'withMic', 'camRes', 'camFps', 'webSize'];
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
async function apply(t) {
  const left = [], restart = [], st = t.settings, air = tally().pgm;
  for (const i of S.inputs.filter(i => !t.inputs.some(o => o.id === i.id))) {
    if (air.has(i.id)) { left.push(`${i.name} stays because it is on air.`); continue; }
    teardown(i); dropMinus(i.id); S.inputs = S.inputs.filter(x => x !== i);
  }
  const order = [];
  for (const o of t.inputs) {
    let i = getInput(o.id);
    if (!i || i.type !== o.type) { i = newInput(o.type, copy(o)); restart.push(i); order.push(i); continue; }
    const reopen = SOURCE.some(k => !same(i[k], o[k])) || (o.type === 'list' && !same(i.list.items, o.list.items)) || (o.gt && i.gt && (i.gt.file !== o.gt.file || i.gt.dir !== o.gt.dir));
    for (const k of KEEP) {
      if (k === 'id' || k === 'type' || same(i[k], o[k])) continue;
      const n = copy(o[k]);
      if (k === 'title') { keepClock(i.title, n); for (const q of n.items || []) { const was = (i.title.items || []).find(x => x.id === q.id); if (was) keepClock(was, q); } }
      if (k === 'gt' && n) keepClock(i.gt, n);
      if (k === 'list' && same(n.items, i.list.items)) n.index = i.list.index;
      if (k === 'show' && same(n.items, i.show.items)) { n.index = i.show.index; n.play = i.show.play; }
      i[k] = n;
    }
    if (reopen && !['screen', 'guest'].includes(i.type)) restart.push(i);
    order.push(i);
  }
  S.inputs = [...order, ...S.inputs.filter(i => !order.includes(i))];
  for (const k of ['style', 'wipe', 'dip', 'rate', 'stinger', 'stingerCut', 'ftbAudio', 'masterDb', 'listen']) S[k] = st[k];
  for (const k of ['quick', 'scripts', 'shortcuts', 'cats']) if (st[k]) S[k] = copy(st[k]);
  for (const b of Object.keys(S.buses)) if (st.buses[b]) Object.assign(S.buses[b], st.buses[b]);
  st.ovl.forEach((o, n) => { const v = S.ovl[n]; if (!v) return; const { input, ...rest } = o; if (!v.onAir && !v.moving) v.input = input; Object.assign(v, rest); });
  await Promise.all(restart.map(i => activate(i).catch(() => left.push(`${i.name}: ${i.rt.status}`))));
  return left;
}
function keepClock(was, now) { if (was && was.cd && now.cd && was.cd.dur === now.cd.dur) now.cd = was.cd; if (was && was.tk) now.tk = was.tk; }
