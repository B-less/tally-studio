// Switching logic ported from the Tally live switcher and extended:
// cut / auto / T-bar, next-transition (background + key), 4 overlays, fade to black,
// quick transitions, stinger transitions and instant-replay playback.
import { titleOut } from './gtitle.js';
import { S, getInput, findInput, videoEl, tally } from './state.js';
import { clamp, changed, toast } from './util.js';
import { onTake, safePlay, stopOffAir } from './media.js';
import { ptzOnPreview } from './ptz.js';
import { replayInput, replaySources, replayView, replayAngles, replayFail, replayLiveInput, takeClip, keepEvent, eventClip, dropEvent, MAX_EVENT } from './replay.js';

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
let tbarUI = { set() { }, held: () => false };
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
  if (tr && tr.fromManual) panel = panelAt >= 0.5 ? 1 : 0;
  barHeld = tbarUI.held(); tbarUI.set(0);
  changed();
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
// The on-screen bar goes back to its start after every transition. Someone still holding it then moves nothing until they let go.
let barHeld = false;
export function tbarInput(v) {
  if (barHeld) { tbarUI.set(0); return; }
  manual(v);
}
export function tbarRelease() { barHeld = false; if (!S.trans) tbarUI.set(0); }
// how far a hand-made transition is, 0 to 1
function manual(p) {
  if (S.trans && !S.trans.manual) return;
  if (!S.trans) {
    if (p <= 0.001) return;
    startIncoming();
    S.trans = makeTrans(null, true);
    changed();
  }
  S.p = clamp(p, 0, 1);
  if (S.trans.stinger) { const sv = videoEl(getInput(S.trans.stinger)); if (sv && sv.duration) sv.currentTime = S.p * sv.duration; }
  if (p >= 0.995) finishTransition();
  else if (p <= 0.001) { S.trans = null; S.p = 0; changed(); }
}
// A T-bar on a real panel stays where it is left, so the next transition starts from that end. spring: one that goes back by itself (the phone).
let panel = 0, panelAt = 0;
export function tbarTo(v, spring) {
  v = clamp(v, 0, 1);
  const p = spring ? v : Math.abs(v - panel);
  if (!spring) panelAt = v;
  tbarUI.set(p); manual(p);
  if (!spring && p >= 0.995) panel = v >= 0.5 ? 1 : 0;
}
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
  // titles with their own entrance and exit use those in place of the overlay's
  const own = getInput(o.input), gt = !cutIt && own && own.type === 'gt' && own.rt.doc;
  if (gt && on && own.rt.move) { o.moving = false; tween(o, 'alpha', 1, 0); changed(); return; }
  if (gt && !on) { const sec = titleOut(own); if (sec) { o.moving = true; tween(o, 'alpha', 1, sec, () => { o.alpha = 0; o.moving = false; changed(); }); changed(); return; } }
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
// off with its own transition first, then nothing is loaded any more
export function ovlEmpty(i) {
  const o = S.ovl[i]; if (!o || !o.input) return;
  if (!o.onAir && !o.moving) { ovlAssign(i, null); return; }
  const id = o.input; if (o.onAir) ovlOut(i);
  const wait = () => { if (o.onAir || o.input !== id) return; if (o.moving) setTimeout(wait, 50); else ovlAssign(i, null); }; wait();
}
export function ovlOffAll() { S.ovl.forEach((o, i) => ovlOut(i)); }

/* ---------- fade to black ---------- */
export function toggleFtb() {
  const f = S.ftb; f.on = !f.on; f.moving = true; changed();
  tween(f, 'alpha', f.on ? 1 : 0, S.rate, () => { f.moving = false; changed(); });
}

/* ---------- instant replay ---------- */
export { replayInput };
const secNow = () => performance.now() / 1000;
let playNo = 0; // a newer request to play makes an event that is still being read from disk give way
function noReplay() {
  if (!replayInput()) toast('Add an Instant replay input first.'); else if (replayFail()) toast(replayFail()); else return false;
  return true;
}
function setClip(clip, id = null) { Object.assign(S.replay, { clip, pos: 0, state: 'cued', playing: id, back: false, take: false }); }
// Marking while a replay is on air keeps what it has to go back to.
export function replayMark(sec) {
  const r = S.replay; if (noReplay()) return false;
  sec = clamp(+sec || r.lastMark || 5, 1, r.sec); r.lastMark = sec;
  const now = secNow(), clip = takeClip(now - sec, now);
  if (!clip) { toast('The replay buffer is still filling.'); return false; }
  playNo++; r.queue = []; setClip(clip);
  changed(); return true;
}
function go(id) { if (S.next.bkgd) { S.pvw = id; auto(); } else setProgram(id); }
function startPlayback() { const r = S.replay; r.state = 'play'; r.back = false; r.take = true; }
export function replayPlay(speed) {
  const r = S.replay; if (noReplay()) return;
  if (speed) r.speed = clamp(+speed, 0.1, 2);
  if (r.state === 'rec' && !replayMark(r.lastMark)) return;
  if (r.state === 'play') { changed(); return; } // only the speed changes
  if (r.state === 'hold') r.pos = 0;
  startPlayback(); changed();
}
export function replayPause() { if (S.replay.state === 'play') { S.replay.state = 'cued'; changed(); } }
// Live: on air it goes back to the show first, and the clip is let go once it is off air
export function replayLive() {
  const r = S.replay, ri = replayInput(); playNo++; r.queue = [];
  if (r.clip && ri && r.autoReturn && S.pgm === ri.id && backTo()) { r.state = 'hold'; r.take = false; r.back = true; } else toLive();
  changed();
}
function toLive() { Object.assign(S.replay, { state: 'rec', clip: null, pos: 0, returnTo: null, queue: [], playing: null, back: false, take: false }); }
const backTo = () => { const r = S.replay, ri = replayInput(); return [r.returnTo, replayLiveInput()].find(id => id && getInput(id) && !(ri && id === ri.id)) || null; };
// events: Mark In, Mark Out, then play any event or all of them as highlights
export function replayMarkIn() {
  if (noReplay()) return;
  S.replay.markIn = secNow(); toast('Replay: mark in'); changed();
}
export function replayMarkOut() {
  const r = S.replay; if (noReplay()) return;
  if (r.markIn == null) { toast('Press Mark In first.'); return; }
  const now = secNow(), clip = now - r.markIn < 0.2 ? null : takeClip(r.markIn, now);
  if (!clip) { toast('That event is too short.'); return; }
  const id = Math.max(0, ...r.events.map(e => e.id)) + 1;
  const ev = { id, name: `Event ${id}`, angle: Math.min(r.angle || 0, clip.tracks.length - 1), tags: '', at: Date.now(), sec: clip.len, angles: clip.tracks.length, file: '' };
  const cutShort = now - r.markIn > MAX_EVENT + 1;
  r.events.unshift(ev); r.markIn = null; keepEvent(ev, clip);
  toast(`Replay: ${ev.name} saved (${ev.sec.toFixed(1)} s)${cutShort ? `. An event keeps its last ${MAX_EVENT} seconds.` : ''}`); changed();
  return ev;
}
export function replayEvents() { return S.replay.events; }
async function loadEvent(ev, no) {
  const clip = await eventClip(ev);
  if (no !== playNo) return false;
  if (!clip) { toast(`${ev.name}: its file is missing from the replays folder.`); return false; }
  setClip(clip, ev.id); S.replay.angle = ev.angle; return true;
}
async function playList(list) {
  const r = S.replay, no = ++playNo; r.queue = list.map(e => e.id);
  await nextEvent(no);
}
async function nextEvent(no) {
  const r = S.replay; r.loading = true;
  try {
    while (r.queue.length && no === playNo) {
      const id = r.queue.shift(), ev = r.events.find(e => e.id === id);
      if (!ev || !await loadEvent(ev, no)) continue;
      startPlayback(); changed();
      const nx = r.events.find(e => e.id === r.queue[0]); if (nx) eventClip(nx); // read ahead, so the next one follows at once
      return true;
    }
  } finally { r.loading = false; }
  return false;
}
export function replayPlayEvent(ref, speed) {
  const r = S.replay; if (noReplay()) return;
  const ev = typeof ref === 'object' ? ref : r.events.find(e => e.id === +ref) || r.events[(+ref || 1) - 1];
  if (!ev) { toast('No such replay event.'); return; }
  if (speed) r.speed = clamp(+speed, 0.1, 2);
  return playList([ev]);
}
export function replayPlayAll(speed) {
  const r = S.replay; if (noReplay()) return;
  if (!r.events.length) { toast('No replay events to play. Use Mark In and Mark Out.'); return; }
  if (speed) r.speed = clamp(+speed, 0.1, 2);
  return playList([...r.events].sort((a, b) => a.at - b.at || a.id - b.id));
}
export function replayDeleteEvent(id) { const ev = S.replay.events.find(e => e.id === +id); if (!ev) return; S.replay.events = S.replay.events.filter(e => e !== ev); dropEvent(ev); changed(); }
export function replayAngle(a) { S.replay.angle = clamp(Math.round(+a || 0), 0, Math.max(replaySources().length, replayAngles()) - 1); changed(); }
export function replayQuad(on) { S.replay.quad = on == null ? !S.replay.quad : !!on; changed(); }
let lastStep = 0;
function stepReplay(now) {
  const r = S.replay, ri = replayInput(), dt = Math.min(0.25, (now - lastStep) / 1000); lastStep = now;
  if (!ri) { if (r.clip) toLive(); replayView(false); return; }
  const ready = replayView(r.state === 'play' && !r.take && !r.loading);
  if (r.state === 'play' && r.clip && ready && !r.loading) {
    if (r.take) { // waits for a transition that is still running, so the replay is never missed
      if (!r.autoTake || S.pgm === ri.id && !S.trans) r.take = false;
      else if (!S.trans) { r.returnTo = S.pgm; go(ri.id); r.take = false; }
      return;
    }
    r.pos = Math.min(r.clip.len, r.pos + r.speed * dt);
    if (r.pos >= r.clip.len) {
      if (r.queue.length) { const no = playNo; nextEvent(no).then(ok => { if (!ok && no === playNo) ended(); }); } else ended();
    }
  } else if (r.state === 'hold') {
    if (r.back && !S.trans) { const to = backTo(); r.back = false; if (S.pgm === ri.id && to) { go(to); return; } }
    if (!r.back && S.pgm !== ri.id && !S.trans && !S.ovl.some(o => o.input === ri.id && o.alpha > 0)) { toLive(); changed(); }
  }
}
function ended() { const r = S.replay; r.state = 'hold'; r.playing = null; r.back = r.autoReturn; changed(); }

/* ---------- per-frame step ---------- */
export function step(now) {
  stepTweens(now);
  stepOverlayStingers(now);
  if (S.trans && !S.trans.manual) {
    S.p = clamp((now - S.trans.t0) / S.trans.dur, 0, 1);
    if (S.p >= 1) finishTransition();
  }
  stepReplay(now);
  stopOffAir(tally().pgm);
}

/* ---------- inputs bookkeeping ---------- */
export function ensureBusValid() {
  if (!getInput(S.pgm)) S.pgm = S.inputs[0] ? S.inputs[0].id : null;
  if (!getInput(S.pvw)) S.pvw = (S.inputs[1] || S.inputs[0] || {}).id || null;
  S.ovl.forEach(o => { if (o.input && !getInput(o.input)) { o.input = null; o.onAir = false; o.alpha = 0; } if (o.stinger && !getInput(o.stinger)) o.stinger = null; });
  if (S.stinger && !getInput(S.stinger)) S.stinger = null;
  S.inputs.forEach(i => { if (i.vs) i.vs.layers.forEach(l => { if (l.input && (!getInput(l.input) || l.input === i.id)) l.input = null; }); });
  S.inputs.forEach(i => { if (i.type === 'scene') i.layers = i.layers.filter(l => getInput(l) && l !== i.id); });
}
export { findInput };
