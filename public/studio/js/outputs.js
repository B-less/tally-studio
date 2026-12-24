// Program outputs: record (server or browser), stream (server FFmpeg), snapshot, external output window.
import { S, getInput } from './state.js';
import { A, ensureAudio, busStream, inputTap, pcmTap } from './audio.js';
import { R, drawSource, vertical, renderVertical } from './render.js';
import { changed, toast, download, stamp, upload } from './util.js';

let link = null;
export function setLink(l) { link = l; }
let pgmStream = null;
export function programStream() {
  if (!pgmStream || pgmStream.getVideoTracks().every(t => t.readyState === 'ended')) {
    pgmStream = R.pgm.captureStream(S.fps);
    ensureAudio();
    if (A.recDest) A.recDest.stream.getAudioTracks().forEach(t => pgmStream.addTrack(t));
  }
  return pgmStream;
}
export function resetProgramStream() { pgmStream = null; }

/* ---------- the C++ video engine (desktop app only) ----------
   Program is drawn in the hidden output window that opened the studio (see setup in render.js); the engine takes it from
   there on the graphics chip. The studio itself only sends the sound. Vertical video still uses the browser's encoder. */
export const ENG = { info: null, bad: '', users: 0, save: 0, calm: 0, real: 0, poor: 0, told: false, lost: 0, at: 0 };
const ENG_KEY = 'tally-engine';
export const engineWanted = () => localStorage.getItem(ENG_KEY) !== 'off';
export function setEngineWanted(on) { localStorage.setItem(ENG_KEY, on ? 'on' : 'off'); if (on) ENG.bad = ''; }
export function setEngineInfo(i) { ENG.info = i || null; }
export function outputCanvas() { try { return window.opener && window.opener.tallyOut || null; } catch (e) { return null; } }
export const engineOn = (video, h = S.H) => !!(ENG.info && ENG.info.ok && !ENG.bad && engineWanted() && outputCanvas() && video !== 'vertical' && h <= ENG.info.max && S.H <= 2160);
const engineSize = h => { h = h && h < S.H ? h : S.H; return { srcW: S.W, srcH: S.H, w: Math.round(h * S.W / S.H / 2) * 2, h: h - h % 2, fps: S.fps }; };
/* Putting pictures on screen takes the same graphics chip as the output. When the engine has to repeat pictures because
   new ones come too late, the monitors and tiles are refreshed less often (ENG.save 0-3), so viewers get the smooth picture. */
const seen = new Map();
export function engineStats(m) {
  const p = seen.get(m.id); seen.set(m.id, m); if (!p || m.encoded <= p.encoded) return;
  const rep = (m.repeated - p.repeated + m.dropped - p.dropped) / S.fps;
  ENG.lost += m.repeated - p.repeated + m.dropped - p.dropped; ENG.at = Date.now();
  ENG.real = Math.max(0, m.encoded - p.encoded - (m.repeated - p.repeated)); // different pictures in the last second
  ENG.poor = ENG.save === 3 && ENG.real < S.fps * 0.8 ? ENG.poor + 1 : 0;
  if (ENG.poor === 8 && !ENG.told) {
    ENG.told = true; const lower = S.H > 1440 ? '1440p or 1080p' : S.H > 1080 ? '1080p' : S.H > 720 ? '720p' : 'a lower frame rate';
    toast(`This computer manages about ${ENG.real} of ${S.fps} pictures a second at ${S.H === 2160 ? '4K' : S.H + 'p'}, so movement will not look smooth. Choose ${lower} in Settings for a smooth picture.`, 12000);
  }
  if (rep > 0.1) { ENG.save = Math.min(3, ENG.save + 1); ENG.calm = 0; }
  else if (rep < 0.04 && ENG.save && ++ENG.calm > 60) { ENG.save--; ENG.calm = 0; }
}
// is it this frame's turn? what: 'mon' (preview and program monitors) or 'tile'
// The operator chooses how much of the computer the pictures on this screen may take. Outputs are never affected.
export const MODES = { high: ['High quality', [1, 2, 3, 4], [1, 4, 8, 15]], balanced: ['Balanced', [1, 2, 3, 4], [2, 4, 8, 15]], performance: ['Performance', [2, 3, 4, 4], [8, 10, 15, 15]] };
let mode = localStorage.getItem('tally-screen-mode'); if (!MODES[mode]) mode = 'balanced';
export const screenMode = () => mode;
export function setScreenMode(m) { if (MODES[m]) { mode = m; localStorage.setItem('tally-screen-mode', m); } }
export const onScreen = (what, frame) => { const n = ENG.users ? ENG.save : 0; return frame % MODES[mode][what === 'mon' ? 1 : 2][n] === 0; };
// stands in for a MediaRecorder: sends the sound on channel ch until it is stopped
function engineRecorder(ch, audio) {
  ENG.users++;
  const off = pcmTap(audio, (at, buf) => { const u = new Uint8Array(buf.byteLength + 9); u[0] = ch; new DataView(u.buffer).setFloat64(1, at, true); u.set(new Uint8Array(buf), 9); if (link) link.sendBinary(u); });
  return { state: 'recording', onstop: null, stop() { if (this.state === 'inactive') return; this.state = 'inactive'; if (--ENG.users === 0) { Object.assign(ENG, { save: 0, calm: 0, real: 0, poor: 0, told: false, lost: 0, at: 0 }); seen.clear(); } off(); if (this.onstop) this.onstop(); } };
}
// the engine broke: carry on with the browser's encoder
export function engineFailed(m) {
  if (ENG.bad) return;
  ENG.bad = m.msg || 'It stopped'; console.error('Video engine:', ENG.bad);
  toast(`The video engine stopped (${ENG.bad.replace(/\.$/, '')}). Carrying on with the browser's encoder.`, 9000);
  if (strRT.mr && strRT.mr.engine) restartStream();
  if (REC.on && REC.segs.some(s => s.mr.engine)) { stopRecord(); setTimeout(startRecord, 800); }
}

function pick(types) { return types.find(t => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || ''; }
// video: 'pgm' (program) or 'vertical' (9:16); audio: 'M' (master) or a bus A–G
let vertStream = null;
export function videoTracks(src) {
  if (src === 'vertical') {
    if (!vertStream || vertStream.getVideoTracks().every(t => t.readyState === 'ended')) { vertical.on = true; renderVertical(); vertStream = vertical.cv.captureStream(S.fps); }
    return vertStream.getVideoTracks();
  }
  return programStream().getVideoTracks();
}
function recorder(ch, mime, vbits, onChunk, src = {}) {
  const au = busStream(src.audio || 'M');
  const tracks = [...videoTracks(src.video), ...(au ? au.getAudioTracks() : [])];
  const mr = new MediaRecorder(new MediaStream(tracks), { mimeType: mime, videoBitsPerSecond: vbits, audioBitsPerSecond: 192000 });
  let chain = Promise.resolve();
  mr.ondataavailable = e => {
    if (!e.data || !e.data.size) return;
    const blob = e.data;
    chain = chain.then(() => onChunk(blob)).catch(() => { });
  };
  return mr;
}
function sendChunk(ch, ok = () => true) {
  return async blob => {
    if (!ok()) return;
    const ab = await blob.arrayBuffer();
    if (!ok()) return;
    const u = new Uint8Array(ab.byteLength + 1);
    u[0] = ch; u.set(new Uint8Array(ab), 1);
    if (link) link.sendBinary(u);
  };
}

/* ---------- recording ---------- */
// One or two files at once (main and second), each with its own recorder and data channel. The server cuts them into parts
// afterwards if asked: starting another encoder during a show would freeze the picture for a moment.
const REC = { on: false, server: false, segs: [], base: '', ch: 41, open: 0 };
export const recMbps = o => { const h = +o.size || S.H; return +o.mbps || (h >= 2160 ? 40 : h >= 1440 ? 24 : h >= 1080 ? 12 : h >= 720 ? 8 : 4); };
const cleanBase = n => String(n || '').replace(/[^\w\- ]/g, '_').trim().slice(0, 40) || 'tally';
// a smaller or larger copy of program or vertical, redrawn every frame
function sizedTracks(video, size) {
  if (video === 'vertical') videoTracks('vertical');
  const src = video === 'vertical' ? vertical.cv : R.pgm;
  if (!size || size === src.height) return { tracks: videoTracks(video) };
  const cv = document.createElement('canvas'); cv.height = size; cv.width = Math.round(size * src.width / src.height / 2) * 2;
  cv._x = cv.getContext('2d', { alpha: false }); cv._src = () => (video === 'vertical' ? vertical.cv : R.pgm); cv._x.drawImage(src, 0, 0, cv.width, cv.height);
  return { cv, tracks: cv.captureStream(S.fps).getVideoTracks() };
}
export function frameRecord() { for (const s of REC.segs) if (s.cv) s.cv._x.drawImage(s.cv._src(), 0, 0, s.cv.width, s.cv.height); }
const REC_TYPES = ['video/mp4;codecs=avc1.640033,mp4a.40.2', 'video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1,opus', 'video/mp4', 'video/webm;codecs=h264,opus', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
// The first use of the video encoder after the app opens drops most frames for a few seconds while it loads.
// Run it once on the same picture and sound a recording uses and throw the result away, so the first real recording is smooth from the start.
export function warmEncoder() {
  if (REC.on || engineOn('pgm') || typeof MediaRecorder === 'undefined' || !['off', 'error', undefined].includes(S.stream.state)) return;
  try {
    const au = busStream('M'), mr = new MediaRecorder(new MediaStream([...videoTracks('pgm'), ...(au ? au.getAudioTracks() : [])]), { mimeType: pick(REC_TYPES), videoBitsPerSecond: recMbps(S.rec.opts) * 1e6, videoKeyFrameIntervalDuration: 2000 });
    mr.start(1000); setTimeout(() => { if (mr.state !== 'inactive') mr.stop(); }, 5000);
  } catch (e) { }
}
function openSeg(second) {
  const o = S.rec.opts, q = second ? o.second : o, server = REC.server, pic = second ? q.video : S.rec.video || 'pgm';
  if (server && engineOn(pic, +q.size || S.H)) {
    const ch = REC.ch; REC.ch = REC.ch >= 72 ? 41 : REC.ch + 1;
    link.send({ t: 'record-start', opts: { ch, engine: { ...engineSize(+q.size), kbit: recMbps(q) * 1000 }, name: REC.base + (second ? '-second' : ''), abit: o.abit || 192, wav: !!o.wav && !second, split: +o.split || 0 } });
    const mr = engineRecorder(ch, (second ? q.audio : S.rec.audio) || 'M'); mr.engine = true;
    mr.onstop = () => { if (link) link.send({ t: 'record-stop', ch }); REC.open--; };
    REC.open++; REC.segs.push({ mr, second, chunks: [] }); return;
  }
  const mime = pick(REC_TYPES);
  const v = sizedTracks(second ? q.video : S.rec.video || 'pgm', +q.size || 0), au = busStream((second ? q.audio : S.rec.audio) || 'M');
  const mr = new MediaRecorder(new MediaStream([...v.tracks, ...(au ? au.getAudioTracks() : [])]), { mimeType: mime, videoBitsPerSecond: recMbps(q) * 1e6, audioBitsPerSecond: (o.abit || 192) * 1000, videoKeyFrameIntervalDuration: 2000 });
  const type = mr.mimeType || mime, ext = type.includes('mp4') ? 'mp4' : 'webm', ch = REC.ch; REC.ch = REC.ch >= 72 ? 41 : REC.ch + 1;
  const name = REC.base + (second ? '-second' : '');
  const seg = { mr, cv: v.cv, second, chunks: [] }, send = sendChunk(ch); let chain = Promise.resolve();
  if (server) link.send({ t: 'record-start', opts: { ch, ext, name, abit: o.abit || 192, wav: !!o.wav && !second, split: +o.split || 0 } });
  mr.ondataavailable = e => { if (!e.data || !e.data.size) return; if (server) { const b = e.data; chain = chain.then(() => send(b)).catch(() => { }); } else seg.chunks.push(e.data); };
  mr.onstop = async () => {
    if (v.cv) v.tracks.forEach(t => t.stop());
    if (server) { await chain; if (link) link.send({ t: 'record-stop', ch }); }
    else { download(new Blob(seg.chunks, { type }), `${name}.${ext}`); seg.chunks = []; }
    if (--REC.open === 0 && !REC.on && !server) { S.rec.state = 'off'; S.rec.msg = 'Recording downloaded'; changed(); }
  };
  mr.start(1000); REC.open++; REC.segs.push(seg);
}
export function startRecord() {
  if (REC.on) return;
  if (typeof MediaRecorder === 'undefined') { toast('Recording is not supported in this browser.'); return; }
  REC.server = !!(S.rec.mode === 'server' && link && link.open);
  REC.base = `${cleanBase(S.rec.opts.name)}-${stamp()}`; REC.segs = []; REC.on = true;
  S.rec = Object.assign(S.rec, { t0: Date.now(), msg: REC.server ? 'Starting' : 'Recording in the browser' }); if (!REC.server) S.rec.state = 'live';
  try { openSeg(false); if (S.rec.opts.second.on) openSeg(true); }
  catch (e) { stopRecord(); S.rec.state = 'off'; toast('Recording could not start: ' + e.message); return; }
  if (S.mc.withRecord && REC.server) startMulti();
  changed();
}
export function stopRecord() {
  if (!REC.on) return;
  REC.on = false;
  for (const s of REC.segs) if (s.mr.state !== 'inactive') s.mr.stop();
  REC.segs = [];
  if (S.mc.withRecord) stopMulti();
  changed();
}
export function toggleRecord() { REC.on ? stopRecord() : startRecord(); }
export const recording = () => REC.on;

/* ---------- streaming ---------- */
const strRT = { mr: null, gen: 0 };
const DEST_KEY = 'tally-stream-settings';
export const STREAM_DESTS = 5;
export function streamSettings() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(DEST_KEY) || 'null'); } catch (e) { }
  const o = Object.assign({ dests: [], vbit: 4500, abit: 160, preset: 'veryfast', encode: 'gpu', size: 0, remember: true, auto: true, video: 'pgm', audio: 'M', v: 2 }, s || {});
  if (s && !s.v && o.encode === 'x264') o.encode = 'gpu'; // it was simply the default before there was a choice
  while (o.dests.length < STREAM_DESTS) o.dests.push({ url: '', key: '' });
  o.dests = o.dests.slice(0, STREAM_DESTS);
  return o;
}
export function saveStreamSettings(s) {
  if (s.remember) localStorage.setItem(DEST_KEY, JSON.stringify(s));
  else localStorage.setItem(DEST_KEY, JSON.stringify(Object.assign({}, s, { dests: s.dests.map(d => ({ url: d.url, key: '' })) })));
}
/* named stream set-ups; keys are left out when "Remember stream keys" is off */
const PROF_KEY = 'tally-stream-profiles';
export function streamProfiles() { try { const o = JSON.parse(localStorage.getItem(PROF_KEY) || '{}'); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } }
export function saveStreamProfile(name, s) { const o = streamProfiles(); o[name] = s.remember ? s : Object.assign({}, s, { dests: s.dests.map(d => ({ url: d.url, key: '' })) }); localStorage.setItem(PROF_KEY, JSON.stringify(o)); }
export function deleteStreamProfile(name) { const o = streamProfiles(); delete o[name]; localStorage.setItem(PROF_KEY, JSON.stringify(o)); }
export function joinUrl(d) {
  const url = String(d.url || '').trim(), key = String(d.key || '').trim();
  if (!url) return '';
  if (!key) return url;
  if (/^srt:/i.test(url)) return url;
  return url.replace(/\/+$/, '') + '/' + key;
}
/* Catch the usual paste mistakes before FFmpeg turns them into "I/O error". */
export function destProblem(d, i) {
  const url = String(d.url || '').trim(), key = String(d.key || '').trim(), n = `Destination ${i + 1}`;
  if (!url && !key) return '';
  if (!url) return `${n}: add the server URL (YouTube: rtmp://a.rtmp.youtube.com/live2).`;
  if (/^https?:\/\//i.test(url)) return `${n}: the server URL is a web address. Use the stream server URL from your platform; it starts with rtmp://, rtmps:// or srt://.`;
  if (!/^(rtmps?|srt|udp|rtp):\/\//i.test(url)) return `${n}: the server URL must start with rtmp://, rtmps:// or srt://.`;
  if (/:\/\/./.test(url.replace(/^[a-z]+:\/\//i, ''))) return `${n}: the server URL has a second address inside it. Put only the server URL here and the stream key in its own box.`;
  if (/^[a-z]+:\/\//i.test(key) || /^www\./i.test(key)) {
    const cc = /youtube\.com\/closedcaption|upload\.youtube\.com/i.test(key) ? " That's YouTube's closed-captions address, not the key." : '';
    return `${n}: the stream key box has a web address in it.${cc} Copy the Stream key instead; on YouTube it looks like abcd-efgh-ijkl-mnop-qrst.`;
  }
  if (/\s/.test(key)) return `${n}: the stream key has a space in it. Copy it again.`;
  return '';
}
export function streamProblems(s) { return s.dests.map(destProblem).filter(Boolean); }
/* ---- automatic quality ----
   The server lets at most ~2.5 s wait for the connection, then skips ahead to live and counts a "drop". Repeated
   drops mean the upload is too slow; a growing "lag" means this computer cannot encode fast enough. With automatic
   quality on, either one restarts the stream a step down a ladder of bitrates (and picture sizes), which takes a
   second or two. After a steady spell it tries one step back up; if that fails it waits twice as long before trying
   again. With it off the quality stays as chosen. Either way a dropped connection is reconnected. */
const AQ = { settings: null, on: false, ladder: [], rung: 0, base: null, drops: 0, dropAt: [], told: 0, bad: 0, good: 0, since: 0, liveAt: 0, everLive: false,
  upWait: 90, triedUpAt: 0, retries: 0, retryTimer: null };
const MAX_RETRIES = 8, RETRY_WAIT = [3, 5, 10, 15, 20, 30, 30, 30];
export function ladderFor(vbit) {
  const out = [];
  for (const f of [1, 0.7, 0.5, 0.35, 0.25, 0.17]) {
    const v = Math.max(500, Math.round(vbit * f / 100) * 100);
    if (!out.length || v < out[out.length - 1]) out.push(v);
  }
  return out;
}
export const heightFor = vbit => vbit >= 13000 ? 0 : vbit >= 8000 ? 1440 : vbit >= 2500 ? 1080 : vbit >= 1500 ? 720 : vbit >= 900 ? 480 : 360;
const mbps = v => (v / 1000).toFixed(1).replace(/\.0$/, '') + ' Mbps';
function qualityLabel() {
  const v = AQ.ladder[AQ.rung], h = AQ.settings && AQ.settings.encode !== 'copy' ? streamHeight(AQ.settings, v) : 0;
  return mbps(v) + (h && h < S.H ? `, ${h}p` : '');
}
// lines to send: the size you chose, less when the bitrate is too low for it; 0 = same as program
const streamHeight = (s, vbit) => { const a = [+s.size || 0, heightFor(vbit)].filter(Boolean); return a.length ? Math.min(...a) : 0; };
function showAuto() {
  S.stream.auto = AQ.settings && AQ.on ? { label: qualityLabel(), lowered: AQ.rung > 0, target: mbps(AQ.ladder[0]) } : null;
}
function dropRecorder() {
  strRT.gen++;
  if (strRT.mr) { const mr = strRT.mr; strRT.mr = null; mr.onstop = null; try { mr.stop(); } catch (e) { } }
}
function beginStream(restart) {
  const s = AQ.settings;
  if (!s || !link || !link.open) return false;
  const vbit = AQ.ladder[AQ.rung];
  const dests = s.dests.map(d => ({ url: joinUrl(d) })).filter(d => d.url);
  const high = streamHeight(s, vbit), abit = vbit < 1000 ? Math.min(s.abit, 96) : s.abit;
  if (s.encode === 'gpu' && engineOn(s.video)) {
    link.send({ t: 'stream-start', opts: { dests, vbit, abit, fps: S.fps, engine: engineSize(high), restart: !!restart } });
    const gen = ++strRT.gen, mr = engineRecorder(1, s.audio); mr.engine = true; strRT.mr = mr;
    mr.onstop = () => { if (gen !== strRT.gen) return; strRT.mr = null; endAuto(); if (link) link.send({ t: 'stream-stop' }); };
    Object.assign(AQ, { base: null, drops: 0, dropAt: [], bad: 0, good: 0, since: Date.now(), liveAt: 0 }); S.stream.behind = null;
    showAuto();
    return true;
  }
  const h264 = pick(['video/webm;codecs=h264,opus', 'video/x-matroska;codecs=avc1,opus']);
  const mime = h264 || pick(['video/webm;codecs=vp8,opus', 'video/webm']);
  const copy = s.encode === 'copy' && !!h264;
  const gen = ++strRT.gen;
  // passing the browser's H.264 straight through: the browser encoder is what sets the bitrate
  const bits = copy ? vbit * 1000 : Math.max(8e6, s.vbit * 2000);
  let mr;
  try { mr = recorder(1, mime, bits, sendChunk(1, () => gen === strRT.gen), { video: s.video, audio: s.audio }); }
  catch (e) { toast('Streaming could not start: ' + e.message); return false; }
  strRT.mr = mr;
  link.send({ t: 'stream-start', opts: { dests, vbit, abit, fps: S.fps, preset: s.preset,
    encode: s.encode, codec: h264 ? 'h264' : 'vp8', maxh: copy ? 0 : high, restart: !!restart } });
  mr.onstop = () => { if (gen !== strRT.gen) return; strRT.mr = null; endAuto(); setTimeout(() => link && link.send({ t: 'stream-stop' }), 300); };
  mr.start(100);
  Object.assign(AQ, { base: null, drops: 0, dropAt: [], bad: 0, good: 0, since: Date.now(), liveAt: 0 }); S.stream.behind = null;
  showAuto();
  return true;
}
function endAuto() {
  clearTimeout(AQ.retryTimer); AQ.retryTimer = null; AQ.settings = null;
  S.stream.auto = null;
}
function restartStream() { dropRecorder(); beginStream(true); changed(); }
function autoTick(st) {
  if (!AQ.settings || !st || typeof st.lag !== 'number') return;
  const now = Date.now();
  if (!AQ.liveAt) AQ.liveAt = now;
  if (now - AQ.liveAt > 20000) AQ.everLive = true;
  if (now - AQ.liveAt > 60000) AQ.retries = 0;
  if (now - AQ.since < 1500) return; // may still be a report about the stream before a restart
  const dropped = (st.drops || 0) > AQ.drops; AQ.drops = st.drops || 0;
  if (dropped) AQ.dropAt.push(now);
  AQ.dropAt = AQ.dropAt.filter(t => now - t < 45000);
  if (now - AQ.since < 6000) return; // let it settle after a (re)start
  // connecting can cost one drop, so a single one says nothing: two close together, or three in 45 s, do
  const d = AQ.dropAt, slowNet = d.length >= 3 || (d.length === 2 && d[1] - d[0] < 12000);
  AQ.base = AQ.base === null ? st.lag : Math.min(AQ.base, st.lag);
  const behind = st.lag - AQ.base;
  S.stream.behind = Math.max(0, behind);
  if (behind > 2.5) { AQ.bad++; AQ.good = 0; } else { AQ.bad = 0; AQ.good = behind < 0.8 && !dropped ? AQ.good + 1 : 0; }
  const slowPc = AQ.bad >= 3 || behind > 6;
  if (slowNet || slowPc) {
    if (AQ.on && AQ.rung < AQ.ladder.length - 1) {
      if (AQ.triedUpAt && now - AQ.triedUpAt < 60000) AQ.upWait = Math.min(AQ.upWait * 2, 600); // the step up did not hold
      AQ.triedUpAt = 0; AQ.rung++;
      restartStream();
      toast(`${slowNet ? 'The connection' : 'This computer'} is too slow for this quality. Stream lowered to ${qualityLabel()}.`, 7000);
      return;
    }
    const say = now - AQ.told > 120000; if (say) AQ.told = now;
    const tip = AQ.on ? 'It is already at its lowest quality.' : 'Turn on Auto quality or choose a lower quality.';
    if (slowPc && now - AQ.since > 30000) { restartStream(); toast(`This computer cannot keep up, so the stream was restarted to catch up with live. ${tip}`, 8000); }
    else if (slowNet && say) toast(`The connection is slow, so the stream is skipping to stay live. ${tip}`, 8000);
    return;
  }
  if (AQ.on && AQ.rung > 0 && AQ.good >= AQ.upWait) {
    AQ.rung--; AQ.triedUpAt = now;
    restartStream();
    toast(`The connection looks better. Trying ${qualityLabel()}.`, 5000);
  }
}
// true when an error was handled by reconnecting
function autoReconnect(m) {
  if (!AQ.settings || !AQ.everLive || AQ.retries >= MAX_RETRIES) return false;
  dropRecorder();
  const wait = RETRY_WAIT[AQ.retries++];
  if (AQ.retries >= 2 && AQ.rung < AQ.ladder.length - 1) AQ.rung++;
  S.stream = Object.assign(S.stream, { state: 'starting', stats: null,
    msg: `Connection lost. Reconnecting in ${wait} s (try ${AQ.retries} of ${MAX_RETRIES})` });
  showAuto();
  toast(`The stream connection dropped. Reconnecting in ${wait} seconds.`, 6000);
  clearTimeout(AQ.retryTimer);
  AQ.retryTimer = setTimeout(() => {
    AQ.retryTimer = null;
    if (!AQ.settings) return;
    S.stream = Object.assign(S.stream, { msg: 'Reconnecting' });
    if (!beginStream(false)) { endAuto(); S.stream.state = 'error'; S.stream.msg = 'Could not reconnect: the Tally Studio server is not reachable.'; }
    changed();
  }, wait * 1000);
  return true;
}
export const autoQuality = () => AQ.settings ? AQ.on : streamSettings().auto !== false;
/* The Auto quality button. It works during a stream; turning it off goes back to the quality you chose. */
export function setAutoQuality(on) {
  saveStreamSettings(Object.assign(streamSettings(), { auto: !!on }));
  if (AQ.settings && AQ.on !== !!on) {
    const lowered = AQ.rung > 0;
    Object.assign(AQ, { on: !!on, ladder: on ? ladderFor(AQ.settings.vbit) : [AQ.settings.vbit], rung: 0, dropAt: [], good: 0, bad: 0, upWait: 90, triedUpAt: 0, told: 0 });
    showAuto();
    if (lowered && strRT.mr) restartStream();
  }
  toast(on ? 'Auto quality on: the stream lowers its quality when the connection is slow.' : `Auto quality off: the stream stays at ${mbps((AQ.settings || streamSettings()).vbit)}.`);
  changed();
}
export function startStream(settings) {
  if (strRT.mr || AQ.retryTimer) return;
  if (!link || !link.open) { toast('Streaming needs the Tally Studio server. Start it with start.bat.'); return; }
  if (link.info && !link.info.ffmpeg) { toast('FFmpeg was not found on this computer, so streaming is off. Install FFmpeg and restart the server.'); return; }
  const s = settings || streamSettings();
  const dests = s.dests.map(d => ({ url: joinUrl(d) })).filter(d => d.url);
  if (!dests.length) { toast('Add a stream destination first (Stream settings).'); return 'settings'; }
  const bad = streamProblems(s);
  if (bad.length) { S.stream = Object.assign(S.stream, { state: 'error', msg: bad.join(' ') }); changed(); toast(bad[0]); return 'settings'; }
  Object.assign(AQ, { settings: s, on: s.auto !== false, ladder: s.auto !== false ? ladderFor(s.vbit) : [s.vbit], rung: 0,
    everLive: false, told: 0, upWait: 90, triedUpAt: 0, retries: 0 });
  if (!beginStream(false)) { endAuto(); return; }
  S.stream = Object.assign(S.stream, { state: 'starting', msg: 'Connecting', t0: Date.now() });
  changed();
}
export function stopStream() {
  const waiting = !!AQ.retryTimer;
  endAuto();
  if (strRT.mr && strRT.mr.state !== 'inactive') strRT.mr.stop();
  else {
    if (link) link.send({ t: 'stream-stop' });
    if (waiting) { S.stream = Object.assign(S.stream, { state: 'stopped', msg: 'Stream stopped' }); changed(); }
  }
}
export function toggleStream() { streaming() ? stopStream() : startStream(); }
export const streaming = () => !!strRT.mr || !!AQ.retryTimer;

/* ---------- MultiCorder: every chosen input to its own file ---------- */
const mcRT = { list: [] };
export const multiOn = () => mcRT.list.length > 0;
export function startMulti() {
  if (mcRT.list.length) return;
  if (!link || !link.open) { toast('MultiCorder needs the Tally Studio server.'); return; }
  const ids = (S.mc.inputs || []).filter(id => getInput(id));
  if (!ids.length) { toast('Pick the inputs for MultiCorder under Record settings.'); return; }
  const mime = pick(['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4', 'video/webm;codecs=h264,opus', 'video/webm;codecs=vp8,opus', 'video/webm']);
  const tracks = [];
  ids.slice(0, 16).forEach((id, k) => {
    const inp = getInput(id), ch = 10 + k;
    let video, cv = null;
    const raw = inp.rt.stream && inp.rt.stream.getVideoTracks().length;
    if (raw) video = inp.rt.stream.getVideoTracks();
    else if (!['audio', 'audiofile'].includes(inp.type)) { cv = document.createElement('canvas'); cv.width = S.W; cv.height = S.H; cv._x = cv.getContext('2d', { alpha: false }); video = cv.captureStream(S.fps).getVideoTracks(); }
    else video = [];
    const tap = inputTap(inp), audio = tap ? tap.getAudioTracks() : [];
    if (!video.length && !audio.length) return;
    let mr;
    try { mr = new MediaRecorder(new MediaStream([...video, ...audio]), { mimeType: video.length ? mime : 'audio/webm', videoBitsPerSecond: 6e6, audioBitsPerSecond: 192000 }); }
    catch (e) { toast(`MultiCorder could not record ${inp.name}: ${e.message}`); return; }
    let chain = Promise.resolve();
    const send = sendChunk(ch);
    mr.ondataavailable = e => { if (e.data && e.data.size) { const b = e.data; chain = chain.then(() => send(b)).catch(() => { }); } };
    mcRT.list.push({ id, ch, mr, cv });
    tracks.push({ ch, name: inp.name, ext: !video.length ? 'webm' : (mr.mimeType || mime).includes('mp4') ? 'mp4' : 'webm', audioOnly: !video.length });
  });
  if (!tracks.length) { toast('None of the chosen inputs has a picture or sound right now.'); return; }
  link.send({ t: 'mc-start', tracks });
  mcRT.list.forEach(r => r.mr.start(1000));
  S.mc.state = 'live'; S.mc.t0 = Date.now(); changed();
}
export function stopMulti() {
  if (!mcRT.list.length) return;
  const list = mcRT.list; mcRT.list = [];
  let left = list.length;
  for (const r of list) { r.mr.onstop = () => { if (--left === 0) setTimeout(() => link && link.send({ t: 'mc-stop' }), 400); }; try { r.mr.stop(); } catch (e) { left--; } }
  S.mc.state = 'off'; changed();
}
export const toggleMulti = () => (mcRT.list.length ? stopMulti() : startMulti());
// inputs without a camera stream are drawn into their own canvas every frame
export function frameMulti(t) { for (const r of mcRT.list) if (r.cv) { const inp = getInput(r.id); r.cv._x.fillStyle = '#000'; r.cv._x.fillRect(0, 0, S.W, S.H); if (inp) drawSource(r.cv._x, inp, 0, 0, S.W, S.H, t); } }

export function onOutStatus(m) {
  if (m.kind === 'mc') {
    S.mc.msg = m.msg || '';
    if (m.state === 'saved') toast(m.msg, 6000);
    if (m.state === 'error') { toast(m.msg, 8000); stopMulti(); }
    changed(); return;
  }
  if (m.kind === 'stream') {
    if (m.state === 'error' && autoReconnect(m)) { changed(); return; }
    if (AQ.retryTimer && m.state === 'stopped') return; // the old stream ending while we wait to reconnect
    S.stream = Object.assign(S.stream, { state: m.state, msg: m.msg || '', stats: m.stats || S.stream.stats, t0: m.t0 || S.stream.t0 });
    if (m.state === 'live') autoTick(m.stats);
    if ((m.state === 'error' || m.state === 'stopped') && (strRT.mr || AQ.settings)) { dropRecorder(); endAuto(); }
    if (m.state === 'error') toast(m.msg, 9000);
  } else if (m.kind === 'record') {
    S.rec = Object.assign(S.rec, { state: m.state === 'saving' || m.state === 'saved' ? (REC.on ? 'live' : 'off') : m.state, msg: m.msg || '', t0: m.t0 || S.rec.t0, file: m.file || S.rec.file });
    if (m.state === 'saved') toast(m.msg + ' in the recordings folder.', 6000);
    if (m.state === 'error') { toast(m.msg, 8000); stopRecord(); }
  }
  changed();
}

/* ---------- snapshot ---------- */
export function snapshot() {
  R.pgm.toBlob(async b => {
    if (!b) return;
    const name = `tally-still-${stamp()}.png`;
    if (link && link.open) {
      try { await upload(b, { dir: 'rec', name }); toast('Saved ' + name + ' in the recordings folder'); return; } catch (e) { }
    }
    download(b, name); toast('Downloading ' + name);
  }, 'image/png');
}

/* ---------- external output window ---------- */
const wins = {};
export function openExternal(view = 'pgm') {
  const w = wins[view];
  if (w && !w.closed) { w.focus(); return; }
  const size = view === 'vertical' ? 'width=480,height=860' : 'width=1280,height=760';
  wins[view] = window.open('/output/?view=' + view, 'tally-output-' + view, 'popup,' + size);
  if (!wins[view]) toast('The browser blocked the output window. Allow pop-ups for this page.');
  changed();
}
export const externalOpen = (view = 'pgm') => !!wins[view] && !wins[view].closed;
