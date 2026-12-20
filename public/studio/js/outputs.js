// Program outputs: record (server or browser), stream (server FFmpeg), snapshot, external output window.
import { S, getInput } from './state.js';
import { A, ensureAudio, busStream, inputTap } from './audio.js';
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
function sendChunk(ch) {
  return async blob => {
    const ab = await blob.arrayBuffer();
    const u = new Uint8Array(ab.byteLength + 1);
    u[0] = ch; u.set(new Uint8Array(ab), 1);
    if (link) link.sendBinary(u);
  };
}

/* ---------- recording ---------- */
const recRT = { mr: null, chunks: null, mime: '' };
export function startRecord() {
  if (recRT.mr) return;
  if (typeof MediaRecorder === 'undefined') { toast('Recording is not supported in this browser.'); return; }
  const toServer = S.rec.mode === 'server' && link && link.open;
  const mime = pick(['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1,opus', 'video/mp4', 'video/webm;codecs=h264,opus', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']);
  const vbits = S.W >= 1920 ? 12e6 : 8e6;
  try {
    const src = { video: S.rec.video || 'pgm', audio: S.rec.audio || 'M' };
    if (toServer) {
      recRT.mr = recorder(2, mime, vbits, sendChunk(2), src);
      link.send({ t: 'record-start', opts: { ext: mime.includes('mp4') ? 'mp4' : 'webm' } });
    } else {
      recRT.chunks = [];
      recRT.mr = recorder(2, mime, vbits, async b => { recRT.chunks.push(b); }, src);
      S.rec = Object.assign(S.rec, { state: 'live', t0: Date.now(), msg: 'Recording in the browser' });
    }
  } catch (e) { recRT.mr = null; toast('Recording could not start: ' + e.message); return; }
  recRT.mime = recRT.mr.mimeType || mime;
  recRT.mr.onstop = () => {
    if (toServer) setTimeout(() => link && link.send({ t: 'record-stop' }), 400);
    else {
      const type = recRT.mime || 'video/webm';
      const blob = new Blob(recRT.chunks, { type });
      recRT.chunks = null;
      download(blob, `tally-${stamp()}.${type.includes('mp4') ? 'mp4' : 'webm'}`);
      S.rec = Object.assign(S.rec, { state: 'off', msg: 'Recording downloaded' });
      changed();
    }
    recRT.mr = null;
  };
  recRT.mr.start(1000);
  if (S.mc.withRecord && toServer) startMulti();
  if (!toServer) changed();
}
export function stopRecord() { if (recRT.mr && recRT.mr.state !== 'inactive') recRT.mr.stop(); if (S.mc.withRecord) stopMulti(); }
export function toggleRecord() { recRT.mr ? stopRecord() : startRecord(); }
export const recording = () => !!recRT.mr;

/* ---------- streaming ---------- */
const strRT = { mr: null };
const DEST_KEY = 'tally-stream-settings';
export const STREAM_DESTS = 5;
export function streamSettings() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(DEST_KEY) || 'null'); } catch (e) { }
  const o = Object.assign({ dests: [], vbit: 4500, abit: 160, preset: 'veryfast', encode: 'x264', remember: true, video: 'pgm', audio: 'M' }, s || {});
  while (o.dests.length < STREAM_DESTS) o.dests.push({ url: '', key: '' });
  o.dests = o.dests.slice(0, STREAM_DESTS);
  return o;
}
export function saveStreamSettings(s) {
  if (s.remember) localStorage.setItem(DEST_KEY, JSON.stringify(s));
  else localStorage.setItem(DEST_KEY, JSON.stringify(Object.assign({}, s, { dests: s.dests.map(d => ({ url: d.url, key: '' })) })));
}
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
export function startStream(settings) {
  if (strRT.mr) return;
  if (!link || !link.open) { toast('Streaming needs the Tally Studio server. Start it with start.bat.'); return; }
  if (link.info && !link.info.ffmpeg) { toast('FFmpeg was not found on this computer, so streaming is off. Install FFmpeg and restart the server.'); return; }
  const s = settings || streamSettings();
  const dests = s.dests.map(d => ({ url: joinUrl(d) })).filter(d => d.url);
  if (!dests.length) { toast('Add a stream destination first (Stream settings).'); return 'settings'; }
  const bad = streamProblems(s);
  if (bad.length) { S.stream = Object.assign(S.stream, { state: 'error', msg: bad.join(' ') }); changed(); toast(bad[0]); return 'settings'; }
  const h264 = pick(['video/webm;codecs=h264,opus', 'video/x-matroska;codecs=avc1,opus']);
  const mime = h264 || pick(['video/webm;codecs=vp8,opus', 'video/webm']);
  try { strRT.mr = recorder(1, mime, Math.max(8e6, s.vbit * 2000), sendChunk(1), { video: s.video, audio: s.audio }); }
  catch (e) { toast('Streaming could not start: ' + e.message); return; }
  link.send({ t: 'stream-start', opts: { dests, vbit: s.vbit, abit: s.abit, fps: S.fps, preset: s.preset, encode: s.encode, codec: h264 ? 'h264' : 'vp8' } });
  strRT.mr.onstop = () => { strRT.mr = null; setTimeout(() => link && link.send({ t: 'stream-stop' }), 300); };
  strRT.mr.start(250);
  S.stream = Object.assign(S.stream, { state: 'starting', msg: 'Connecting', t0: Date.now() });
  changed();
}
export function stopStream() { if (strRT.mr && strRT.mr.state !== 'inactive') strRT.mr.stop(); else if (link) link.send({ t: 'stream-stop' }); }
export function toggleStream() { strRT.mr ? stopStream() : startStream(); }
export const streaming = () => !!strRT.mr;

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
    S.stream = Object.assign(S.stream, { state: m.state, msg: m.msg || '', stats: m.stats || S.stream.stats, t0: m.t0 || S.stream.t0 });
    if ((m.state === 'error' || m.state === 'stopped') && strRT.mr) { const mr = strRT.mr; strRT.mr = null; mr.onstop = null; try { mr.stop(); } catch (e) { } }
    if (m.state === 'error') toast(m.msg, 9000);
  } else if (m.kind === 'record') {
    S.rec = Object.assign(S.rec, { state: m.state === 'saving' || m.state === 'saved' ? (recRT.mr ? 'live' : 'off') : m.state, msg: m.msg || '', t0: m.t0 || S.rec.t0, file: m.file || S.rec.file });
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
