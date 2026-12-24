// Save, load and autosave projects (inputs, overlays, transitions, settings).
import { S, newInput, CATS } from './state.js';
import { activate, teardown } from './media.js';
import { ensureBusValid } from './switcher.js';
import { bus, changed, toast } from './util.js';
import { cdLeft } from './render.js';
import { forgetClips } from './replay.js';

export const KEEP = ['id', 'name', 'type', 'tag', 'folded', 'color', 'src', 'srcName', 'url', 'webSize', 'webZoom', 'ptz', 'go', 'triggers', 'loop', 'autoplay', 'restart', 'stopOff', 'device', 'micDevice', 'withMic', 'camRes', 'camFps', 'show', 'delay',
  'layout', 'layers', 'rects', 'vs', 'gt', 'bg', 'list', 'zoom', 'panX', 'panY', 'rot', 'flipH', 'flipV', 'cc', 'crop', 'chroma', 'audio', 'title'];
let resolutionHook = () => { };
export function onResolution(f) { resolutionHook = f; }

export function serialize() {
  return {
    app: 'tally-studio', version: 1, saved: new Date().toISOString(), project: S.project,
    settings: {
      W: S.W, H: S.H, fps: S.fps, style: S.style, wipe: S.wipe, dip: S.dip, rate: S.rate,
      stinger: S.stinger, stingerCut: S.stingerCut, quick: S.quick, ftbAudio: S.ftbAudio, masterDb: S.masterDb,
      ovl: S.ovl.map(o => ({ input: o.input, layout: o.layout, pos: o.pos, x: o.x, y: o.y, size: o.size, dur: o.dur, border: o.border, trans: o.trans, stinger: o.stinger, stCut: o.stCut })),
      replay: { sec: S.replay.sec, source: S.replay.source, sources: S.replay.sources, quad: S.replay.quad, autoTake: S.replay.autoTake, autoReturn: S.replay.autoReturn, speed: S.replay.speed,
        size: S.replay.size, sound: S.replay.sound, slowSound: S.replay.slowSound, badge: S.replay.badge, events: S.replay.events.filter(e => e.file).map(({ id, name, tags, angle, at, sec, angles, file }) => ({ id, name, tags, angle, at, sec, angles, file })) },
      scripts: S.scripts, shortcuts: S.shortcuts, midiOn: S.midiOn, cats: S.cats,
      recMode: S.rec.mode, recVideo: S.rec.video, recAudio: S.rec.audio, recOpts: S.rec.opts, mc: { inputs: S.mc.inputs, withRecord: S.mc.withRecord }, bank: S.bank, buses: S.buses, listen: S.listen
    },
    pgm: S.pgm, pvw: S.pvw,
    inputs: S.inputs.map(i => {
      const o = {};
      for (const k of KEEP) o[k] = i[k] === undefined ? null : JSON.parse(JSON.stringify(i[k]));
      if (o.src && String(o.src).startsWith('blob:')) { o.src = null; }
      if (o.show) o.show.items = (o.show.items || []).filter(it => !String(it.url).startsWith('blob:'));
      if (o.list) o.list.items = (o.list.items || []).filter(it => !String(it.url).startsWith('blob:'));
      if (o.title && o.title.cd) { o.title.cd.left = Math.ceil(cdLeft(i.title)); o.title.cd.run = false; }
      if (o.title) (o.title.items || []).forEach((q, k) => { if (q.cd) { q.cd.left = Math.ceil(cdLeft(i.title.items[k])); q.cd.run = false; } });
      return o;
    })
  };
}

export async function load(data, { quiet = false } = {}) {
  if (!data || !Array.isArray(data.inputs)) throw new Error('That is not a Tally Studio project file.');
  for (const i of S.inputs) teardown(i);
  const st = data.settings || {};
  if (st.W && st.H && (st.W !== S.W || st.H !== S.H || (st.fps && st.fps !== S.fps))) resolutionHook(st.W, st.H, st.fps || S.fps);
  Object.assign(S, {
    style: st.style || 'mix', wipe: st.wipe || 'lr', dip: st.dip || '#ffffff', rate: st.rate || 1,
    stinger: st.stinger || null, stingerCut: st.stingerCut || 0.5,
    quick: Array.isArray(st.quick) && st.quick.length === 4 ? st.quick : S.quick,
    ftbAudio: st.ftbAudio !== false, masterDb: st.masterDb || 0, bank: st.bank || 0
  });
  if (Array.isArray(st.ovl)) st.ovl.forEach((o, k) => { if (S.ovl[k]) Object.assign(S.ovl[k], o, { onAir: false, alpha: 0, moving: false, sting: null }); });
  forgetClips();
  Object.assign(S.replay, { size: 0, sound: 'angle', slowSound: false, badge: true }, st.replay, { state: 'rec', clip: null, pos: 0, events: ((st.replay || {}).events || []).filter(e => e && e.file), queue: [], playing: null, markIn: null, angle: 0, returnTo: null, back: false, take: false, loading: false });
  if (!Array.isArray(S.replay.sources) || !S.replay.sources.length) S.replay.sources = [S.replay.source || 'pgm'];
  if (st.recMode) S.rec.mode = st.recMode;
  S.scripts = Array.isArray(st.scripts) ? st.scripts : []; S.shortcuts = Array.isArray(st.shortcuts) ? st.shortcuts : []; S.midiOn = !!st.midiOn;
  S.cats = Array.isArray(st.cats) ? st.cats.filter(c => c && c.id && c.name).map(c => ({ id: String(c.id), name: String(c.name).slice(0, 24), color: /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : '#9FB0C0' })) : CATS.map(c => ({ ...c }));
  S.rec.video = st.recVideo || 'pgm'; S.rec.audio = st.recAudio || 'M';
  if (st.recOpts) Object.assign(S.rec.opts, st.recOpts, { second: Object.assign({}, S.rec.opts.second, st.recOpts.second || {}) });
  if (st.mc) Object.assign(S.mc, { inputs: st.mc.inputs || [], withRecord: !!st.mc.withRecord });
  if (st.buses) for (const b of Object.keys(S.buses)) if (st.buses[b]) Object.assign(S.buses[b], st.buses[b]);
  S.listen = st.listen || 'M';
  S.ftb = { on: false, alpha: 0, moving: false };
  S.trans = null; S.p = 0;
  S.inputs = data.inputs.map(o => newInput(o.type, o));
  S.pgm = data.pgm; S.pvw = data.pvw;
  ensureBusValid();
  changed();
  const fails = [];
  await Promise.all(S.inputs.map(i => activate(i).catch(() => fails.push(i.name))));
  if (fails.length && !quiet) toast('Some inputs need attention: ' + fails.join(', '), 7000);
  const now = serialize();
  lastSaved = JSON.stringify(now.inputs) + JSON.stringify(now.settings);
  markClean(now);
  bus.emit('loaded');
  changed();
}

export function demoProject() {
  const mkIn = (t, p) => newInput(t, p);
  const inputs = [
    mkIn('bars', { name: 'Bars' }),
    mkIn('clock', { name: 'Clock', color: '#0f5c6e' }),
    mkIn('color', { name: 'Colour', color: '#6b2d5c' }),
    mkIn('title', { name: 'Lower third', title: { template: 'lower' } }),
    mkIn('title', { name: 'Ticker', title: { template: 'ticker' } }),
    mkIn('title', { name: 'Scoreboard', title: { template: 'score' } }),
    mkIn('title', { name: 'Countdown', title: { template: 'countdown', bg: '#0c1216' } }),
    mkIn('replay', { name: 'Replay' })
  ];
  return {
    settings: { W: S.W, H: S.H, fps: S.fps },
    pgm: inputs[0].id, pvw: inputs[1].id,
    inputs: inputs.map(i => { const o = {}; for (const k of KEEP) o[k] = JSON.parse(JSON.stringify(i[k])); return o; })
  };
}

/* ---------- server storage ---------- */
export async function listProjects() {
  try { const r = await fetch('/api/projects'); return r.ok ? r.json() : []; } catch (e) { return []; }
}
export async function saveProject(name) {
  const data = Object.assign(serialize(), { project: name }), body = JSON.stringify(data, null, 1);
  localStorage.setItem('tally-project-' + name, body);
  const r = await fetch('/api/project?name=' + encodeURIComponent(name), { method: 'POST', body, headers: { 'Content-Type': 'application/json' } });
  if (!r.ok) throw new Error(await r.text());
  S.project = name;
  markClean(data);
  await writeAutosave(data);
  return true;
}
export async function fetchProject(name) {
  try {
    const r = await fetch('/api/project?name=' + encodeURIComponent(name));
    if (r.ok) return r.json();
  } catch (e) { }
  const local = localStorage.getItem('tally-project-' + name);
  return local ? JSON.parse(local) : null;
}
export async function deleteProject(name) { await fetch('/api/project?name=' + encodeURIComponent(name), { method: 'DELETE' }); localStorage.removeItem('tally-project-' + name); }

/* ---------- unsaved changes ----------
   "Clean" is the setup as it was opened or last saved. Things that move by themselves during a show do not count
   as changes: running clocks and tickers, the position in a playlist or slideshow, and the page of the switcher. */
let clean = null, cleanSig = '';
const CLEAN_KEY = 'tally-clean';
export function signature(d) {
  const c = JSON.parse(JSON.stringify({ i: d.inputs, s: d.settings }));
  delete c.s.bank;
  for (const i of c.i) {
    if (i.list) delete i.list.index;
    if (i.show) { delete i.show.index; i.show.play = i.show.play || !!i.show.held; delete i.show.held; } // a show stopped by leaving program isn't a change
    for (const t of i.title ? [i.title, ...(i.title.items || [])] : []) { delete t.tk; if (t.cd) { delete t.cd.left; delete t.cd.t0; } }
  }
  return JSON.stringify(c);
}
function markClean(d) {
  clean = d; cleanSig = signature(d);
  try { sessionStorage.setItem(CLEAN_KEY, JSON.stringify(d)); } catch (e) { sessionStorage.removeItem(CLEAN_KEY); }
}
// after "Reload Studio" the changes made before it are still unsaved
export const cleanBeforeReload = () => { try { return JSON.parse(sessionStorage.getItem(CLEAN_KEY) || 'null'); } catch (e) { return null; } };
export function restoreClean(d) { if (d && Array.isArray(d.inputs) && d.settings) markClean(d); }
export const unsaved = () => !!clean && signature(serialize()) !== cleanSig;
async function writeAutosave(d) {
  const body = JSON.stringify(d);
  localStorage.setItem('tally-project-autosave', body);
  await fetch('/api/project?name=autosave', { method: 'POST', body, headers: { 'Content-Type': 'application/json' } });
}
/* The last thing before the app closes: what the next start opens. keep = the setup as it is now, otherwise the clean one. */
export async function finishClosing(keep) {
  closing = true; clearTimeout(saveTimer);
  await writeAutosave(keep || !clean ? serialize() : Object.assign({}, clean, { project: S.project }));
}

/* ---------- autosave ---------- */
let lastSaved = '', saveTimer = 0, closing = false;
export function startAutosave() {
  bus.on('change', () => {
    // the studio reports changes all the time (meters, clocks), so wait at most 1.5 s instead of for a quiet moment
    if (saveTimer || closing) return;
    saveTimer = setTimeout(async () => {
      saveTimer = 0; if (closing) return;
      const ser = serialize();
      const sig = JSON.stringify(ser.inputs) + JSON.stringify(ser.settings);
      if (sig === lastSaved) return;
      lastSaved = sig;
      try { await writeAutosave(ser); } catch (e) { }
    }, 1500);
  });
}
