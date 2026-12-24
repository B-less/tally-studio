// Instant replay. Up to four angles are kept all the time as compressed video (WebCodecs), with sound, so a long buffer in
// full quality takes tens of megabytes. A clip or event holds on to its own part of the recording: new pictures never
// overwrite it, however slowly it plays. Events are also written to the replays folder and stay with the project.
import { S, getInput, tally } from './state.js';
import { mk, clamp, changed, toast } from './util.js';
import { R, drawSource } from './render.js';
import { A, attach, detach, minusFor, dropMinus, pcmTap } from './audio.js';

export const MAX_BUFFER = 120, MAX_EVENT = 120, SIZES = [1080, 720, 540, 360];
const LOOK = 0.25, RATE = 48000, BLOCK = 1024; // seconds decoded ahead; samples in one block of sound
const secNow = () => performance.now() / 1000;
const M = { tracks: [], srcSig: '', encSig: '', gen: 0, busy: false, fail: '', kind: '', down: 0, soft: 0, errs: 0, sent: 0, late: 0, checkAt: 0, t0: 0, live: null, h: 0, pcm: [], tap: null, tapSig: '', out: null, playing: null };
export const replayInput = () => S.inputs.find(i => i.type === 'replay') || null;
export const replaySources = () => (S.replay.sources && S.replay.sources.length ? S.replay.sources : ['pgm']).slice(0, 4);
export const replayInfo = () => ({ fail: M.fail, kind: M.kind, height: M.h, seconds: replayBuffered(), bytes: M.tracks.reduce((a, t) => a + t.q.reduce((b, q) => b + q.chunk.byteLength, 0), 0) });
export function replayBuffered() { const q = M.tracks[0] && M.tracks[0].q; return q && q.length ? Math.min(S.replay.sec, q[q.length - 1].ts - q[0].ts) : 0; }

/* ---------- recording ---------- */
function wantedHeight(n) {
  const q = +S.replay.size || 0;
  if (q) return Math.min(q, S.H);
  const list = SIZES.filter(h => h <= S.H && h <= (n > 1 ? 720 : 1080)); // automatic: smaller when this computer can't keep up
  return list[Math.min(M.down, list.length - 1)] || S.H;
}
async function pickCodec(w, h) {
  const base = { width: w, height: h, framerate: S.fps, bitrate: Math.round((h >= 1080 ? 14e6 : h >= 720 ? 8e6 : h >= 540 ? 5e6 : 3e6) * (S.fps > 30 ? 1.4 : 1)), latencyMode: 'realtime' };
  const list = [['avc1.64002a', 'prefer-hardware'], ['avc1.42002a', 'prefer-hardware'], ['avc1.42002a', 'no-preference'], ['vp8', 'no-preference']];
  for (const [codec, hardwareAcceleration] of list.slice(M.soft ? 3 : 0)) {
    const c = { ...base, codec, hardwareAcceleration, ...(codec !== 'vp8' ? { avc: { format: 'annexb' } } : {}) };
    try { if ((await VideoEncoder.isConfigSupported(c)).supported) return c; } catch (e) { }
  }
  return null;
}
const shut = c => { try { if (c && c.state !== 'closed') c.close(); } catch (e) { } };
async function startEncoders(sig, h) {
  M.busy = true; const gen = ++M.gen, w = Math.round(h * S.W / S.H / 2) * 2;
  const conf = typeof VideoEncoder === 'undefined' || typeof VideoDecoder === 'undefined' ? null : await pickCodec(w, h);
  M.busy = false; if (gen !== M.gen) return;
  M.encSig = sig; M.h = h; M.sent = M.late = 0; M.checkAt = secNow() + 4;
  if (!conf) { M.fail = 'Instant replay needs Chrome, Edge or the Tally Studio app'; return; }
  M.fail = ''; M.kind = `${conf.codec} ${conf.hardwareAcceleration}`;
  for (const t of M.tracks) {
    shut(t.enc); t.n = 0; t.cfg = null;
    t.cv = mk(w, h); t.x = t.cv.getContext('2d', { alpha: false });
    const enc = t.enc = new VideoEncoder({
      output: (chunk, meta) => {
        if (t.enc !== enc) return; // from before a change of size
        if (meta && meta.decoderConfig) { const c = meta.decoderConfig; t.cfg = { codec: c.codec, codedWidth: c.codedWidth, codedHeight: c.codedHeight }; }
        if (t.cfg) t.q.push({ chunk, ts: chunk.timestamp / 1e6, key: chunk.type === 'key', cfg: t.cfg });
      },
      error: e => { console.error('replay', e); if (t.enc === enc && ++M.errs > 2) M.soft = 1; M.encSig = ''; }
    });
    enc.configure(conf);
  }
}
function stopAll() {
  M.gen++; M.busy = false; for (const t of M.tracks) shut(t.enc);
  Object.assign(M, { tracks: [], srcSig: '', encSig: '', pcm: [], live: null });
  setTap(null, ''); dropViews(); silence();
  if (M.ri) { detach({ id: M.ri }); dropMinus(M.ri); M.ri = null; }
}
// once per frame, after program has been drawn
export function replayCapture(t) {
  const ri = replayInput(), r = S.replay;
  if (!ri) { if (M.tracks.length) stopAll(); return; }
  if (M.ri && M.ri !== ri.id) stopAll();
  M.ri = ri.id;
  const src = replaySources(), srcSig = src.join('|');
  if (srcSig !== M.srcSig) {
    for (const k of M.tracks) shut(k.enc);
    M.srcSig = srcSig; M.encSig = ''; M.down = 0; M.pcm = []; r.markIn = null; M.gen++; M.busy = false;
    M.tracks = src.map(s => ({ src: s, q: [], enc: null, cv: null, cfg: null, n: 0 }));
  }
  sound(ri, src);
  const h = wantedHeight(src.length), sig = `${S.W}x${S.H}@${S.fps}|${h}|${M.soft}`;
  if (sig !== M.encSig) { if (!M.busy && !M.fail) startEncoders(sig, h); if (!M.tracks[0].cv) return; }
  const now = secNow(), air = tally().pgm.has(ri.id);
  if (!air && !S.trans) M.live = S.pgm;
  const ui = R.ui; R.ui = false;
  for (const k of M.tracks) {
    if (!k.cv || !k.enc || k.enc.state !== 'configured') continue;
    const { width: w, height: hh } = k.cv;
    if (k.src === 'pgm' && !air) k.x.drawImage(R.pgm, 0, 0, w, hh);
    else { // while a replay is on air, "Program" is the input the show goes back to, so a replay never records itself
      const si = getInput(k.src === 'pgm' ? (S.pgm !== ri.id && S.pgm) || M.live : k.src);
      k.x.fillStyle = '#000'; k.x.fillRect(0, 0, w, hh);
      if (si && si.type !== 'replay') drawSource(k.x, si, 0, 0, w, hh, t);
    }
    M.sent++;
    if (k.enc.encodeQueueSize > 4) { M.late++; continue; }
    const f = new VideoFrame(k.cv, { timestamp: Math.round(now * 1e6) });
    k.enc.encode(f, { keyFrame: k.n++ % Math.max(1, Math.round(S.fps / 2)) === 0 }); f.close();
  }
  R.ui = ui;
  if (now > M.checkAt) { if (M.late > M.sent * 0.15 && M.down < 3) M.down++; M.sent = M.late = 0; M.checkAt = now + 4; }
  // forget what is older than the buffer, but not an event that is being marked
  const keep = Math.min(now - clamp(r.sec, 2, MAX_BUFFER), r.markIn != null ? Math.max(r.markIn, now - MAX_EVENT) : Infinity);
  for (const k of M.tracks) { let i = 0; for (let j = 1; j < k.q.length && k.q[j].ts <= keep; j++) if (k.q[j].key) i = j; if (i) k.q.splice(0, i); }
  while (M.pcm.length && M.pcm[0].ts < keep - 1) M.pcm.shift();
}

/* ---------- sound ---------- */
function setTap(node, sig) {
  if (M.tapSig === sig) return;
  if (M.tap) M.tap(); M.tap = null; M.tapSig = sig; M.pcm = [];
  if (!node) return;
  let next = 0;
  M.tap = pcmTap(node, (at, buf) => {
    const start = (at - performance.timeOrigin) / 1000 - BLOCK / RATE;
    if (Math.abs(start - next) > 0.08) next = start; // follow the count of samples; the clock only when they part
    M.pcm.push({ ts: next, b: new Int16Array(buf) }); next += BLOCK / RATE;
  });
}
function sound(ri, src) {
  if (!A.ctx) return;
  const from = S.replay.sound === 'off' ? '' : S.replay.sound === 'pgm' || src[0] === 'pgm' ? 'pgm' : src[0];
  if (from === 'pgm') { minusFor(ri); setTap(A.minus.get(ri.id).gain, 'pgm'); } // program without the replay's own sound
  else { const ch = from && A.ch.get(from); if (!ch) setTap(null, ''); else { if (M.tapCh !== ch) { M.tapSig = '-'; M.tapCh = ch; } setTap(ch.pan, from); } }
  if (from) { if (!M.out) M.out = A.ctx.createGain(); if (!A.ch.has(ri.id)) { attach(ri, M.out); changed(); } } else if (A.ch.has(ri.id)) { detach(ri); changed(); }
}
function silence() { if (M.playing) { try { M.playing.node.stop(); M.playing.node.disconnect(); } catch (e) { } M.playing = null; } }
function buffer(clip) {
  if (clip.audio !== undefined) return clip.audio;
  if (!A.ctx || !clip.pcm || !clip.pcm.length) return clip.pcm && clip.pcm.length ? null : (clip.audio = null);
  const n = clip.pcm.length / 2, b = A.ctx.createBuffer(2, n, RATE), l = b.getChannelData(0), q = b.getChannelData(1);
  for (let i = 0; i < n; i++) { l[i] = clip.pcm[i * 2] / 32768; q[i] = clip.pcm[i * 2 + 1] / 32768; }
  return (clip.audio = b);
}
// keeps the sound in step with the picture: called every frame
function follow(on) {
  const r = S.replay, c = r.clip, p = M.playing, want = on && c && M.out && A.ctx && r.sound !== 'off' && (r.slowSound || Math.abs(r.speed - 1) < 0.01) ? buffer(c) : null;
  const at = p ? p.pos + (A.ctx.currentTime - p.t) * p.speed : 0;
  if (p && (!want || p.clip !== c || p.speed !== r.speed || Math.abs(at - r.pos) > 0.15)) silence();
  if (want && !M.playing && r.pos < want.duration - 0.05) {
    const node = A.ctx.createBufferSource(); node.buffer = want; node.playbackRate.value = r.speed; node.connect(M.out); node.start(0, r.pos);
    M.playing = { node, clip: c, speed: r.speed, pos: r.pos, t: A.ctx.currentTime };
  }
}

/* ---------- clips ---------- */
// Takes a part of the recording out as a clip of its own; times are in seconds. null if there is nothing there yet.
export function takeClip(from, to) {
  const q0 = M.tracks[0] && M.tracks[0].q; if (!q0 || q0.length < 3) return null;
  const a = Math.max(from, q0[0].ts), b = Math.min(to, q0[q0.length - 1].ts); if (b - a < 0.1) return null;
  const tracks = M.tracks.map(t => { let s = 0; const items = []; t.q.forEach((q, i) => { if (q.key && q.ts <= a) s = i; }); for (let i = s; i < t.q.length && t.q[i].ts <= b; i++) items.push({ ...t.q[i], ts: t.q[i].ts - a }); return { items }; });
  const pcm = new Int16Array(Math.floor((b - a) * RATE) * 2); let heard = false;
  for (const p of M.pcm) { const o = Math.round((p.ts - a) * RATE) * 2; if (o + p.b.length <= 0 || o >= pcm.length) continue; const s = Math.max(0, -o); pcm.set(p.b.subarray(s, Math.min(p.b.length, pcm.length - o)), o + s); heard = true; }
  return { len: b - a, tracks, pcm: heard ? pcm : new Int16Array(0) };
}
/* file: "TREP", length of the header, header (JSON), pictures one after the other, sound */
function pack(clip) {
  const cfgs = [], parts = [], tracks = clip.tracks.map(t => t.items.map(i => {
    let c = cfgs.findIndex(x => x.codec === i.cfg.codec && x.codedWidth === i.cfg.codedWidth && x.codedHeight === i.cfg.codedHeight); if (c < 0) c = cfgs.push(i.cfg) - 1;
    const b = new Uint8Array(i.chunk.byteLength); i.chunk.copyTo(b); parts.push(b);
    return [Math.round((i.ts - t.items[0].ts) * 1e6), i.key ? 1 : 0, b.length, c];
  }));
  const head = new TextEncoder().encode(JSON.stringify({ v: 1, fps: S.fps, len: clip.len, lead: clip.tracks.map(t => (t.items.length ? -t.items[0].ts : 0)), cfgs, tracks, rate: RATE, sound: clip.pcm.length / 2 }));
  return new Blob(['TREP', new Uint32Array([head.length]), head, ...parts, clip.pcm]);
}
function unpack(buf) {
  if (new TextDecoder().decode(new Uint8Array(buf, 0, 4)) !== 'TREP') throw new Error('not a replay');
  const n = new DataView(buf).getUint32(4, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n))); let o = 8 + n;
  const tracks = h.tracks.map((t, k) => ({ items: t.map(([ts, key, size, c]) => { const chunk = new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp: ts, data: new Uint8Array(buf, o, size) }); o += size; return { chunk, ts: ts / 1e6 - h.lead[k], key: !!key, cfg: h.cfgs[c] }; }) }));
  return { len: h.len, tracks, pcm: new Int16Array(buf.slice(o, o + h.sound * 4)) };
}

/* ---------- events ---------- */
const CL = new Map(); // event id -> { clip, saved }: the ones in memory. Those on disk are read again when they are needed.
function tidy() { const l = [...CL].filter(([, c]) => c.saved); while (l.length > 4) CL.delete(l.shift()[0]); }
export function keepEvent(ev, clip) {
  CL.set(ev.id, { clip, saved: false });
  return (async () => {
    try {
      const x = await fetch('/api/replay-save', { method: 'PUT', body: pack(clip) }); if (!x.ok) throw new Error(await x.text());
      ev.file = (await x.json()).name; const c = CL.get(ev.id); if (c) c.saved = true; tidy();
      if (!S.replay.events.includes(ev)) dropEvent(ev); // deleted while it was being saved
    } catch (e) { console.error('replay save', e); ev.note = 'Not saved to disk: it is lost when the studio closes'; toast(`${ev.name} could not be saved to disk. It stays playable until the studio closes.`, 6000); }
    changed();
  })();
}
export async function eventClip(ev) {
  const c = CL.get(ev.id); if (c) { if (c.saved) { CL.delete(ev.id); CL.set(ev.id, c); } return c.clip; }
  if (!ev.file) return null;
  try {
    const x = await fetch('/replays/' + encodeURIComponent(ev.file)); if (!x.ok) throw new Error('missing');
    const clip = unpack(await x.arrayBuffer()); CL.set(ev.id, { clip, saved: true }); tidy(); return clip;
  } catch (e) { return null; }
}
export function dropEvent(ev) { CL.delete(ev.id); if (ev.file) fetch('/api/replay-delete?name=' + encodeURIComponent(ev.file), { method: 'POST' }).catch(() => { }); }
export const forgetClips = () => { CL.clear(); dropViews(); silence(); };
export async function exportEvent(ev) {
  if (!ev.file) throw new Error('The event is still being saved. Try again in a moment.');
  const x = await fetch(`/api/replay-video?name=${encodeURIComponent(ev.file)}&angle=${ev.angle || 0}&as=${encodeURIComponent(ev.name)}`, { method: 'POST' });
  if (!x.ok) throw new Error(await x.text()); return x.json();
}

/* ---------- playing ---------- */
const V = new Map(); // angle -> decoder for the clip in use
function drop(v) { for (const f of v.frames) f.close(); v.frames = []; if (v.cur) v.cur.close(); v.cur = null; }
function dropViews() { for (const v of V.values()) { drop(v); v.gone = true; shut(v.dec); } V.clear(); }
function view(clip, a) {
  let v = V.get(a); if (v) return v;
  v = { items: clip.tracks[a].items, i: -1, frames: [], cur: null, cfg: null, dec: null, last: -1, flushed: false, gone: false, bad: 0 }; V.set(a, v);
  return v;
}
function run(v, pos) {
  if (!v.items.length || v.bad > 3) return;
  if (!v.dec || v.dec.state === 'closed') { v.dec = new VideoDecoder({ output: f => { if (v.gone) f.close(); else v.frames.push(f); }, error: e => { console.error('replay', e); v.bad++; v.i = -1; } }); v.i = -1; }
  if (v.i < 0 || pos < v.last - 0.001) { // start, or a jump back: from the key frame before the wanted moment
    let k = 0; for (let i = 0; i < v.items.length && v.items[i].ts <= pos; i++) if (v.items[i].key) k = i;
    if (v.dec.state === 'configured') v.dec.reset(); for (const f of v.frames) f.close(); v.frames = []; v.i = k; v.cfg = null; v.flushed = false;
  }
  v.last = pos;
  while (v.i < v.items.length && (v.items[v.i].ts <= pos + LOOK || v.i < 3) && v.dec.decodeQueueSize + v.frames.length < 20) {
    const it = v.items[v.i]; if (it.cfg !== v.cfg) { if (!it.key) { v.i++; continue; } v.cfg = it.cfg; v.dec.configure({ ...it.cfg, optimizeForLatency: true }); }
    v.dec.decode(it.chunk); v.i++;
  }
  if (v.i >= v.items.length && !v.flushed && v.dec.state === 'configured') { v.flushed = true; v.dec.flush().catch(() => { }); }
  // frames are stamped with the time they were recorded: match them by order through the clip
  const first = v.items[0].chunk.timestamp / 1e6 - v.items[0].ts;
  while (v.frames.length && (v.frames[0].timestamp / 1e6 - first <= pos + 0.002 || (!v.cur && v.flushed))) { if (v.cur) v.cur.close(); v.cur = v.frames.shift(); }
}
const anglesShown = clip => (S.replay.quad && clip.tracks.length > 1 ? clip.tracks.map((_, a) => a) : [clamp(S.replay.angle || 0, 0, clip.tracks.length - 1)]);
let shown = null;
// Every frame, before drawing. True when the picture for the current place is ready.
export function replayView(moving) {
  const r = S.replay, clip = r.clip;
  if (clip !== shown) { dropViews(); shown = clip; }
  if (!clip) { follow(false); return false; }
  const want = anglesShown(clip); let ready = true;
  for (const a of want) { const v = view(clip, a); run(v, r.pos); if (!v.cur && v.items.length && v.bad <= 3) ready = false; }
  for (const [a, v] of V) if (!want.includes(a) && ready) { drop(v); v.gone = true; shut(v.dec); V.delete(a); }
  follow(moving && ready); return ready;
}
export function replayPicture(a) {
  const clip = S.replay.clip;
  if (!clip) { const t = M.tracks[Math.min(a, M.tracks.length - 1)]; return t && t.cv; }
  a = Math.min(a, clip.tracks.length - 1); const v = V.get(a) || V.values().next().value; return v ? v.cur : null;
}
export const replayAngles = () => (S.replay.clip ? S.replay.clip.tracks.length : M.tracks.length);
export const replayFail = () => M.fail;
export const replayLiveInput = () => (getInput(M.live) ? M.live : null);
