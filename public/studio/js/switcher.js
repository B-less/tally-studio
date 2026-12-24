// Switching logic ported from the Tally live switcher and extended:
// cut / auto / T-bar, next-transition (background + key), 4 overlays, fade to black,
// quick transitions, stinger transitions and instant-replay playback.
import { S, getInput, findInput, videoEl, tally } from './state.js';
import { clamp, changed, toast } from './util.js';
import { onTake, safePlay, stopOffAir } from './media.js';
import { ptzOnPreview } from './ptz.js';
import { replayMarkClip, replayClipFrom, replayIndex, replayAbs, replaySources, replayMaxSec } from './render.js';

/* ---------- tweens ---------- */
const tweens = [];
export function tween(obj, key, to, dur, done) {
  for (let i = tweens.length - 1; i >= 0; i--) if (tweens[i].obj === obj && tweens[i].key === key) tweens.splice(i, 1);
  if (dur <= 0) { obj[key] = to; done && done(); return; }
  tweens.push({ obj, key, from: obj[key], to, t0: performance.now(), dur: dur * 1000, done });
}
function stepTweens(now) {
  for (let i = tweens.length - 1; i >= 0; i--) {
    const t = tweens[i];
    const k = clamp((now - t.t0) / t.dur, 0, 1);
    const e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    t.obj[t.key] = t.from + (t.to - t.from) * e;
    if (k >= 1) { tweens.splice(i, 1); t.done && t.done(); }
  }
}

/* ---------- T-bar hook (set by the panel) ---------- */
let tbarUI = { set() { }, get() { return S.tbarBase; } };
export function bindTbar(api) { tbarUI = api; }

/* ---------- core switching ---------- */
function applyNext(alreadyStarted) {
  const o = S.ovl[0];
  if (S.next.key) {
    o.onAir = !o.onAir; o.alpha = o.onAir ? 1 : 0;
    if (o.onAir) onTake(o.input);
  }
  if (S.next.bkgd) {
    [S.pgm, S.pvw] = [S.pvw, S.pgm];
    if (!alreadyStarted) onTake(S.pgm);
  }
}
function finishTransition() {
  const tr = S.trans;
  S.trans = null; S.p = 0;
  if (tr && tr.stinger) { const v = videoEl(getInput(tr.stinger)); if (v) v.pause(); }
  applyNext(true);
  if (tr && tr.fromManual) snapTbar();
  changed();
}
function snapTbar() {
  S.tbarBase = tbarUI.get() >= 0.5 ? 1 : 0;
  tbarUI.set(S.tbarBase);
}
function startIncoming() {
  if (S.next.bkgd) onTake(S.pvw);
  if (S.next.key && !S.ovl[0].onAir) onTake(S.ovl[0].input);
}
function makeTrans(o, manual) {
  let style = (o && o.style) || S.style;
  const rate = o && o.rate != null ? +o.rate : S.rate;
  const wipe = (o && o.wipe) || S.wipe;
  let dur = Math.max(0.05, rate) * 1000, stinger = null;
  if (style === 'stinger') {
    const st = getInput(S.stinger), v = videoEl(st);
    if (!v || !v.duration || !isFinite(v.duration)) {
      toast('Pick a stinger video under transition settings. Using Mix instead.');
      style = 'mix';
    } else {
      dur = v.duration * 1000; stinger = st.id;
      v.loop = false; v.currentTime = 0;
      if (!manual) safePlay(v); else v.pause();
    }
  }
  return { manual, style, wipe, dur, stinger, cut: S.stingerCut, t0: performance.now() };
}
export function cut() {
  if (S.trans) { finishTransition(); return; }
  applyNext(false); changed();
}
export function auto(o) {
  if (S.trans) {
    if (!S.trans.manual) return;
    S.trans = Object.assign({}, S.trans, { manual: false, fromManual: true, t0: performance.now() - S.p * S.trans.dur });
    if (S.trans.stinger) safePlay(videoEl(getInput(S.trans.stinger)));
    changed(); return;
  }
  startIncoming();
  S.trans = makeTrans(o, false);
  S.p = 0;
  changed();
}
export function quick(i) { const q = S.quick[i]; if (q) auto(q); }
export function setPreview(id) { if (S.trans || !getInput(id)) return; const was = S.pvw; S.pvw = id; if (was !== id) ptzOnPreview(getInput(id)); changed(); }
export function setProgram(id) {
  if (!getInput(id)) return;
  if (S.trans) finishTransition();
  if (id === S.pgm) return;
  S.pgm = id; onTake(id); changed();
}
export function tbarInput(v) {
  if (S.trans && !S.trans.manual) return;
  const p = Math.abs(v - S.tbarBase);
  if (!S.trans) {
    if (p <= 0.001) return;
    startIncoming();
    S.trans = makeTrans(null, true);
    changed();
  }
  S.p = clamp(p, 0, 1);
  if (S.trans.stinger) { const sv = videoEl(getInput(S.trans.stinger)); if (sv && sv.duration) sv.currentTime = S.p * sv.duration; }
  if (p >= 0.995) {
    S.tbarBase = v >= 0.5 ? 1 : 0;
    tbarUI.set(S.tbarBase);
    const tr = S.trans;
    S.trans = null; S.p = 0;
    if (tr.stinger) { const sv = videoEl(getInput(tr.stinger)); if (sv) sv.pause(); }
    applyNext(true); changed();
  } else if (p <= 0.001) {
    S.trans = null; S.p = 0; changed();
  }
}
export function tbarTo(v) { tbarInput(clamp(v, 0, 1)); tbarUI.set(clamp(v, 0, 1)); }
export function toggleNext(which) {
  if (S.trans) return;
  const n = S.next;
  n[which] = !n[which];
  if (!n.bkgd && !n.key) n[which === 'bkgd' ? 'key' : 'bkgd'] = true;
  changed();
}

/* ---------- overlays ---------- */
// An overlay stinger plays a video over everything and swaps the overlay at its cut point.
function ovlSting(o, on) {
  const st = getInput(o.stinger), v = videoEl(st);
  if (!v || !v.duration || !isFinite(v.duration)) return false;
  v.loop = false; v.currentTime = 0; safePlay(v);
  o.sting = { id: st.id, t0: performance.now(), dur: v.duration * 1000, cut: o.stCut || 0.5, to: on ? 1 : 0, swapped: false };
  o.moving = true;
  return true;
}
function ovlMove(o, on, cutIt) {
  o.onAir = on;
  if (!cutIt && o.trans === 'stinger' && ovlSting(o, on)) { changed(); return; }
  const dur = cutIt || o.trans === 'cut' ? 0 : o.dur;
  o.moving = dur > 0;
  tween(o, 'alpha', on ? 1 : 0, dur, () => { o.moving = false; changed(); });
  changed();
}
export function ovlIn(i, id, cutIt = false) {
  const o = S.ovl[i]; if (!o) return;
  if (id) o.input = id;
  if (!o.input) o.input = S.pvw;
  if (!getInput(o.input)) return;
  if (o.onAir && !o.moving) return;
  onTake(o.input);
  ovlMove(o, true, cutIt);
}
export function ovlOut(i, cutIt = false) {
  const o = S.ovl[i]; if (!o || (!o.onAir && o.alpha === 0)) return;
  ovlMove(o, false, cutIt);
}
function stepOverlayStingers(now) {
  for (const o of S.ovl) {
    const s = o.sting; if (!s) continue;
    const k = (now - s.t0) / s.dur;
    if (!s.swapped && k >= s.cut) { s.swapped = true; o.alpha = s.to; }
    if (k >= 1) {
      o.sting = null; o.moving = false; o.alpha = s.to;
      const v = videoEl(getInput(s.id)); if (v) v.pause();
      changed();
    }
  }
}
export function ovlToggle(i, id, cutIt = false) {
  const o = S.ovl[i]; if (!o) return;
  if (id && o.onAir && o.input !== id) { o.input = id; onTake(id); changed(); return; }
  if (o.onAir) ovlOut(i, cutIt); else ovlIn(i, id, cutIt);
}
export function ovlAssign(i, id) { const o = S.ovl[i]; if (!o) return; o.input = id || null; if (!id) { o.onAir = false; o.alpha = 0; } changed(); }
export function ovlOffAll() { S.ovl.forEach((o, i) => ovlOut(i)); }

/* ---------- fade to black ---------- */
export function toggleFtb() {
  const f = S.ftb; f.on = !f.on; f.moving = true; changed();
  tween(f, 'alpha', f.on ? 1 : 0, S.rate, () => { f.moving = false; changed(); });
}

/* ---------- instant replay ---------- */
export const replayInput = () => S.inputs.find(i => i.type === 'replay') || null;
export function replayMark(sec) {
  if (!replayInput()) { toast('Add an Instant replay input first.'); return false; }
  const max = replayMaxSec(replaySources().length);
  sec = clamp(+sec || S.replay.lastMark || 5, 1, Math.min(S.replay.sec, max));
  S.replay.lastMark = sec;
  if (S.replay.state !== 'rec') replayLive();
  if (!replayMarkClip(sec)) { toast('The replay buffer is still filling.'); return false; }
  S.replay.playing = null; S.replay.queue = [];
  changed(); return true;
}
function startPlayback() {
  const r = S.replay, ri = replayInput();
  r.state = 'play';
  if (r.autoTake && S.pgm !== ri.id && !S.trans) { r.returnTo = S.pgm; S.pvw = ri.id; auto(); }
}
export function replayPlay(speed) {
  const r = S.replay, ri = replayInput();
  if (!ri) { toast('Add an Instant replay input first.'); return; }
  if (speed) r.speed = clamp(+speed, 0.1, 2);
  if (r.state === 'rec' && !replayMark(r.lastMark)) return;
  if (r.state === 'hold') r.pos = 0;
  startPlayback();
  changed();
}
export function replayPause() { if (S.replay.state === 'play') { S.replay.state = 'cued'; changed(); } }
export function replayLive() { const r = S.replay; r.state = 'rec'; r.clip = null; r.pos = 0; r.returnTo = null; r.queue = []; r.playing = null; changed(); }
// events: Mark In, Mark Out, then play any event or all of them as highlights
let evId = 1;
export function replayMarkIn() {
  if (!replayInput()) { toast('Add an Instant replay input first.'); return; }
  S.replay.markIn = replayAbs(); toast('Replay: mark in'); changed();
}
export function replayMarkOut() {
  const r = S.replay;
  if (!replayInput()) { toast('Add an Instant replay input first.'); return; }
  if (r.markIn == null) { toast('Press Mark In first.'); return; }
  const out = replayAbs();
  if (out - r.markIn < 3) { toast('That event is too short.'); return; }
  const ev = { id: evId++, name: `Event ${evId - 1}`, inAbs: r.markIn, outAbs: out, angle: r.angle || 0, tags: '', at: Date.now() };
  r.events.unshift(ev); r.events = r.events.slice(0, 60);
  r.markIn = null; toast(`Replay: ${ev.name} saved (${((out - ev.inAbs) / S.fps).toFixed(1)} s)`); changed();
  return ev;
}
const evAlive = ev => replayIndex(ev.inAbs) >= 0;
export function replayEvents() { return S.replay.events.map(ev => Object.assign({}, ev, { alive: evAlive(ev), sec: (ev.outAbs - ev.inAbs) / S.fps })); }
function loadEvent(ev) {
  if (!ev || !evAlive(ev)) return false;
  if (!replayClipFrom(ev.inAbs, ev.outAbs)) return false;
  S.replay.angle = ev.angle; S.replay.playing = ev.id;
  return true;
}
export function replayPlayEvent(ref, speed) {
  const r = S.replay;
  if (!replayInput()) { toast('Add an Instant replay input first.'); return; }
  const ev = typeof ref === 'object' ? ref : r.events.find(e => e.id === +ref) || r.events[(+ref || 1) - 1];
  if (!ev) { toast('No such replay event.'); return; }
  if (!loadEvent(ev)) { toast('That event has left the replay buffer. Use a longer buffer.'); return; }
  if (speed) r.speed = clamp(+speed, 0.1, 2);
  r.queue = [];
  startPlayback(); changed();
}
export function replayPlayAll(speed) {
  const r = S.replay;
  const list = r.events.filter(evAlive).reverse();
  if (!list.length) { toast('No replay events to play. Use Mark In and Mark Out.'); return; }
  if (speed) r.speed = clamp(+speed, 0.1, 2);
  loadEvent(list[0]); r.queue = list.slice(1).map(e => e.id);
  startPlayback(); changed();
}
export function replayDeleteEvent(id) { S.replay.events = S.replay.events.filter(e => e.id !== +id); changed(); }
export function replayAngle(a) { S.replay.angle = clamp(Math.round(+a || 0), 0, replaySources().length - 1); changed(); }
export function replayQuad(on) { S.replay.quad = on == null ? !S.replay.quad : !!on; changed(); }
function stepReplay() {
  const r = S.replay;
  if (r.state === 'play' && r.clip) {
    r.pos += r.speed;
    if (replayIndex(r.clip.startAbs + Math.floor(r.pos)) < 0 && r.pos < r.clip.len) r.pos = r.clip.len; // overwritten
    if (r.pos >= r.clip.len - 1) {
      // highlights: go on to the next event
      while (r.queue.length) { const ev = r.events.find(e => e.id === r.queue.shift()); if (loadEvent(ev)) { r.state = 'play'; changed(); return; } }
      r.pos = r.clip.len - 1; r.state = 'hold'; r.playing = null;
      const ri = replayInput();
      if (r.autoReturn && r.returnTo && ri && S.pgm === ri.id && getInput(r.returnTo) && !S.trans) { S.pvw = r.returnTo; auto(); }
      r.returnTo = null;
      changed();
    }
  } else if (r.state === 'hold') {
    const ri = replayInput();
    if (!ri || (S.pgm !== ri.id && !S.trans && !S.ovl.some(o => o.input === ri.id && o.alpha > 0))) replayLive();
  }
}

/* ---------- per-frame step ---------- */
export function step(now) {
  stepTweens(now);
  stepOverlayStingers(now);
  if (S.trans && !S.trans.manual) {
    S.p = clamp((now - S.trans.t0) / S.trans.dur, 0, 1);
    if (S.p >= 1) finishTransition();
  }
  stepReplay();
  stopOffAir(tally().pgm);
}

/* ---------- inputs bookkeeping ---------- */
export function ensureBusValid() {
  if (!getInput(S.pgm)) S.pgm = S.inputs[0] ? S.inputs[0].id : null;
  if (!getInput(S.pvw)) S.pvw = (S.inputs[1] || S.inputs[0] || {}).id || null;
  S.ovl.forEach(o => { if (o.input && !getInput(o.input)) { o.input = null; o.onAir = false; o.alpha = 0; } if (o.stinger && !getInput(o.stinger)) o.stinger = null; });
  if (S.stinger && !getInput(S.stinger)) S.stinger = null;
  S.inputs.forEach(i => { if (i.type === 'scene') i.layers = i.layers.filter(l => getInput(l) && l !== i.id); });
}
export { findInput };
