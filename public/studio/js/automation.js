// Automation: scripts, input triggers, the GO button and custom shortcuts (keyboard and MIDI).
// A script is one function per line, like the HTTP API:  OverlayInput1In Input=4   |   Wait 2000   |   Cut
import { S, getInput, videoEl } from './state.js';
import { toast, changed } from './util.js';
import { cdLeft } from './render.js';
import { liveParts } from './design.js';

let execFn = null;
export function bindExec(f) { execFn = f; }

/* ---------- parsing ---------- */
export function parseLine(line) {
  line = String(line || '').trim();
  if (!line || line.startsWith('//') || line.startsWith('#') || line.startsWith("'")) return null;
  // also accept API style: Function=Cut&Input=2
  if (/^function=/i.test(line)) {
    const q = new URLSearchParams(line); const args = {}; let fn = '';
    for (const [k, v] of q) { if (k.toLowerCase() === 'function') fn = v; else args[k] = v; }
    return fn ? { fn, args } : null;
  }
  const m = /^(\S+)\s*(.*)$/.exec(line);
  const fn = m[1], rest = m[2], args = {};
  const re = /(\w+)=("([^"]*)"|'([^']*)'|(\S+))/g;
  let x, positional = rest;
  while ((x = re.exec(rest))) { args[x[1]] = x[3] ?? x[4] ?? x[5]; positional = positional.replace(x[0], ''); }
  positional = positional.trim();
  if (positional && !Object.keys(args).length) args.Value = positional; // "Wait 500", "ScriptStart Intro"
  return { fn, args };
}
const sub = (s, vars) => String(s).replace(/\{(\w+)\}/g, (all, k) => (k in vars ? vars[k] : all));

/* ---------- running ---------- */
const running = new Map(); // script name -> { stop }
export const isRunning = name => running.has(name);
export const runningNames = () => [...running.keys()];
export async function runLines(text, { name = '', vars = {} } = {}) {
  const lines = String(text || '').split(/\r?\n/);
  const job = { stop: false };
  if (name) { stopScript(name); running.set(name, job); changed(); }
  try {
    for (let k = 0; k < lines.length && !job.stop; k++) {
      const p = parseLine(sub(lines[k], vars)); if (!p) continue;
      const f = p.fn.toLowerCase();
      if (f === 'wait' || f === 'sleep') { await sleep(+p.args.Value || +p.args.value || 0, job); continue; }
      if (f === 'loop') { k = -1; await sleep(10, job); continue; }
      const r = execFn ? execFn(p.fn, p.args) : { ok: false, error: 'not ready' };
      if (!r.ok) toast(`${name ? 'Script ' + name : 'Action'}, line ${k + 1}: ${r.error}`, 6000);
    }
  } finally {
    if (name && running.get(name) === job) { running.delete(name); changed(); }
  }
}
function sleep(ms, job) {
  return new Promise(res => {
    const end = performance.now() + Math.min(Math.max(0, ms), 3600000);
    const tick = () => (job.stop || performance.now() >= end ? res() : setTimeout(tick, Math.min(50, end - performance.now())));
    tick();
  });
}
export function runScript(name) {
  const sc = S.scripts.find(s => s.name.toLowerCase() === String(name || '').toLowerCase());
  if (!sc) { toast('No script called ' + name); return false; }
  runLines(sc.text, { name: sc.name });
  return true;
}
export function stopScript(name) { const j = running.get(name); if (j) { j.stop = true; running.delete(name); changed(); } }
export function stopAll() { for (const n of [...running.keys()]) stopScript(n); }

/* ---------- GO button ---------- */
// empty = preview this input and run the main transition
export function go(inp) {
  if (!inp) return;
  if (inp.go && inp.go.trim()) runLines(inp.go, { vars: { input: inp.id } });
  else runLines(`PreviewInput Input=${inp.id}\nAuto`);
}

/* ---------- triggers ---------- */
export const TRIGGERS = {
  in: 'Goes on air (program)', out: 'Leaves program', ovlin: 'Goes on air in an overlay', ovlout: 'Leaves an overlay',
  end: 'Video or audio file ends', cdend: 'Countdown reaches zero', cdleft: 'Countdown has N seconds left'
};
const prev = { pgm: undefined, ovl: [], cd: new Map(), ended: new Map() };
function fire(inp, on, test) {
  if (!inp || !inp.triggers || !inp.triggers.length) return;
  for (const t of inp.triggers) if (t.on === on && (!test || test(t)) && t.action) runLines(t.action, { vars: { input: inp.id } });
}
export function checkTriggers() {
  if (prev.pgm === undefined) { prev.pgm = S.pgm; prev.ovl = S.ovl.map(o => o.onAir ? o.input : null); }
  if (S.pgm !== prev.pgm) { const was = prev.pgm; prev.pgm = S.pgm; fire(getInput(was), 'out'); fire(getInput(S.pgm), 'in'); }
  S.ovl.forEach((o, i) => {
    const now = o.onAir ? o.input : null;
    if (now !== prev.ovl[i]) { const was = prev.ovl[i]; prev.ovl[i] = now; if (was) fire(getInput(was), 'ovlout'); if (now) fire(getInput(now), 'ovlin'); }
  });
  for (const inp of S.inputs) {
    if (!inp.triggers || !inp.triggers.length) continue;
    if (inp.type === 'title') for (const p of liveParts(inp.title)) {
      if (p.kind !== 'timer') continue;
      const id = inp.id + p.key, left = Math.ceil(cdLeft(p)), was = prev.cd.get(id);
      if (was != null && left !== was && p.cd.run) {
        if (left <= 0 && was > 0) fire(inp, 'cdend');
        fire(inp, 'cdleft', t => +t.value === left);
      }
      prev.cd.set(id, left);
    }
    const v = videoEl(inp);
    if (v) { const e = v.ended; if (e && !prev.ended.get(inp.id)) fire(inp, 'end'); prev.ended.set(inp.id, e); }
  }
}

/* ---------- shortcuts: keyboard and MIDI ---------- */
export function keyName(e) {
  const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Meta'].filter(Boolean);
  return [...mods, e.code].join('+');
}
export function shortcutForKey(e) { const k = keyName(e); return S.shortcuts.find(s => s.key && s.key === k) || null; }
export function runShortcut(sc, vars = {}) { if (sc && sc.action) runLines(sc.action, { vars }); }
export function runShortcutById(id) {
  const sc = S.shortcuts.find(s => String(s.id) === String(id) || (s.label && s.label.toLowerCase() === String(id).toLowerCase()));
  if (!sc) { toast('No shortcut ' + id); return false; }
  runShortcut(sc); return true;
}
let midi = null, learn = null;
export const midiState = () => (midi ? `${[...midi.inputs.values()].length} MIDI device(s) connected` : 'MIDI is off');
export async function enableMidi() {
  if (midi) return true;
  if (!navigator.requestMIDIAccess) { toast('This browser has no Web MIDI. Use Chrome or Edge.'); return false; }
  try { midi = await navigator.requestMIDIAccess({ sysex: false }); }
  catch (e) { toast('MIDI was not allowed: ' + e.message); return false; }
  const hook = () => { for (const i of midi.inputs.values()) i.onmidimessage = onMidi; changed(); };
  midi.onstatechange = hook; hook();
  S.midiOn = true;
  return true;
}
export function learnNext(cb) { learn = cb; }
function onMidi(e) {
  const [st, d1, d2] = e.data; const type = st & 0xF0, chn = (st & 0x0F) + 1;
  let id = null, val = d2 || 0;
  if (type === 0x90 && d2 > 0) id = `note:${chn}:${d1}`;
  else if (type === 0xB0) id = `cc:${chn}:${d1}`;
  else if (type === 0xE0) { id = `pitch:${chn}`; val = ((d2 << 7) | d1) / 128; }
  if (!id) return;
  if (learn) { const cb = learn; learn = null; cb({ midi: id }); return; }
  const vars = { value: val, value01: (val / 127).toFixed(3), pct: Math.round(val / 127 * 100), db: (val / 127 * 72 - 60).toFixed(1) };
  for (const sc of S.shortcuts) if (sc.midi === id) runShortcut(sc, vars);
}
export function learnKey(e) {
  if (!learn) return false;
  if (['ControlLeft', 'ControlRight', 'ShiftLeft', 'ShiftRight', 'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight'].includes(e.code)) return true;
  const cb = learn; learn = null; e.preventDefault(); cb({ key: keyName(e) }); return true;
}
