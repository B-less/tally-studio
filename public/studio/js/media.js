// Runtime sources for inputs: cameras, screens, files, playlists, mics, guests.
import { loadSet } from './vset.js';
import { loadTitle, titleIn } from './gtitle.js';
import { S, getInput, videoEl } from './state.js';
import { A, ensureAudio, attach, detach, audioReady } from './audio.js';
import { changed, friendly, toast } from './util.js';
import { photosGo, photosNext } from './photos.js';
import { delayOff } from './delay.js';
import { isWeb } from './weblink.js';

const pendingPlays = new Set();
export function safePlay(v) {
  if (!v) return;
  const p = v.play();
  if (p && p.catch) p.catch(() => { pendingPlays.add(v); changed(); });
}
export function needsGesture() { return pendingPlays.size > 0 || (A.ctx && A.ctx.state === 'suspended'); }
export function onGesture() {
  ensureAudio();
  for (const v of pendingPlays) { pendingPlays.delete(v); v.play().catch(() => { }); }
  changed();
}

export function teardown(inp) {
  const rt = inp.rt;
  if (inp.type === 'delay') delayOff(inp);
  if (rt.stream && rt.ownStream) rt.stream.getTracks().forEach(t => t.stop());
  const v = videoEl(inp);
  if (v) { try { v.pause(); v.srcObject = null; v.removeAttribute('src'); v.load(); } catch (e) { } pendingPlays.delete(v); }
  if (rt.url) URL.revokeObjectURL(rt.url);
  detach(inp);
  if (rt.page) { pageCmd({ cmd: 'close', key: rt.page }); rt.page = null; }
  rt.turn = null;
  Object.assign(rt, { el: null, stream: null, ownStream: false, url: null, srcNode: null, status: '' });
}

function setStatus(inp, s) { inp.rt.status = s; changed(); }

export function setStream(inp, stream, own) {
  teardown(inp);
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.autoplay = true;
  v.srcObject = stream;
  Object.assign(inp.rt, { el: v, stream, ownStream: own, status: '' });
  safePlay(v);
  if (stream.getAudioTracks().length && ensureAudio()) attach(inp, A.ctx.createMediaStreamSource(stream));
  const vt = stream.getVideoTracks()[0];
  if (vt) vt.addEventListener('ended', () => {
    if (inp.rt.stream !== stream) return;
    teardown(inp);
    setStatus(inp, inp.type === 'screen' ? 'Sharing stopped. Edit the input to share again.' : 'Signal lost');
    toast(`${inp.name} stopped`);
  });
  changed();
}

async function openCamera(inp) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('Cameras need the studio to be opened at http://localhost.');
  const [cw, ch] = String(inp.camRes || '').split('x').map(Number);
  const video = { width: { ideal: cw || S.W }, height: { ideal: ch || S.H }, frameRate: { ideal: inp.camFps || S.fps } };
  const audio = inp.withMic ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false } : false;
  if (inp.device) video.deviceId = { exact: inp.device };
  if (audio && inp.micDevice) audio.deviceId = { exact: inp.micDevice };
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ video, audio }); }
  catch (e) {
    if (e.name !== 'OverconstrainedError' && e.name !== 'NotFoundError') throw e;
    delete video.deviceId; if (audio) delete audio.deviceId;
    stream = await navigator.mediaDevices.getUserMedia({ video, audio });
  }
  setStream(inp, stream, true);
}
async function openScreen(inp) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) throw new Error('Screen sharing is not available in this browser.');
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: S.fps }, audio: true });
  setStream(inp, stream, true);
}
// web pages: the desktop app opens the page in a hidden window, and its picture and sound are captured here
const pageCmd = o => fetch('/api/page', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(o) }).then(r => r.json()).catch(() => ({ ok: false, error: 'The studio server did not answer.' }));
export const webPage = (inp, cmd, more = {}) => (inp.rt.page ? pageCmd({ cmd, key: inp.rt.page, ...more }) : Promise.resolve({ ok: false, error: 'The page is not open.' }));
let pageNo = 0;
async function openPage(inp) {
  teardown(inp);
  if (!inp.url) { inp.rt.status = 'Edit this input and type the address'; return; }
  const key = inp.id + '-' + (++pageNo), [w, h] = String(inp.webSize).split('x').map(Number);
  inp.rt.turn = key; inp.rt.status = 'Opening the page'; changed();
  const r = await pageCmd({ cmd: 'open', key, url: inp.url, w, h, zoom: inp.webZoom });
  const stale = () => inp.rt.turn !== key;
  if (!r.ok) throw new Error(r.error);
  let stream;
  try {
    const tab = more => ({ mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: r.source, ...more } });
    stream = await navigator.mediaDevices.getUserMedia({ audio: tab(), video: tab({ minWidth: w, minHeight: h, maxWidth: w, maxHeight: h, maxFrameRate: Math.min(60, S.fps) }) });
  } catch (e) { pageCmd({ cmd: 'close', key }); throw new Error('The page opened, but its picture could not be captured.'); }
  if (stale()) { stream.getTracks().forEach(t => t.stop()); pageCmd({ cmd: 'close', key }); return; }
  setStream(inp, stream, true);
  inp.rt.page = key;
}
async function openMic(inp) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('Microphones are not available here.');
  const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
  if (inp.micDevice) audio.deviceId = { exact: inp.micDevice };
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio }); }
  catch (e) { if (e.name !== 'OverconstrainedError' && e.name !== 'NotFoundError') throw e; delete audio.deviceId; stream = await navigator.mediaDevices.getUserMedia({ audio }); }
  teardown(inp);
  Object.assign(inp.rt, { stream, ownStream: true });
  if (ensureAudio()) attach(inp, A.ctx.createMediaStreamSource(stream));
  changed();
}
function makeVideo(inp, url, loop, timeout = 20000) {
  const v = document.createElement('video');
  v.src = url; v.loop = loop; v.playsInline = true; v.preload = 'auto';
  inp.rt.el = v;
  if (ensureAudio()) { inp.rt.srcNode = A.ctx.createMediaElementSource(v); attach(inp, inp.rt.srcNode); v.muted = false; }
  else v.muted = true;
  v.addEventListener('play', changed); v.addEventListener('pause', changed);
  return new Promise((res, rej) => {
    const to = timeout ? setTimeout(() => rej(new Error(inp.type === 'netstream' ? 'No picture from the stream yet.' : 'The video took too long to load.')), timeout) : 0;
    v.addEventListener('loadeddata', () => { clearTimeout(to); res(v); }, { once: true });
    v.addEventListener('error', () => { clearTimeout(to); rej(new Error('That video can\'t be played in this browser. Try MP4 (H.264) or WebM.')); }, { once: true });
  });
}
async function loadVideo(inp) {
  teardown(inp);
  const src = inp.src, v = await makeVideo(inp, src, inp.loop);
  changed();
  // a web video that loses its connection picks up again where it was
  if (isWeb(src)) v.addEventListener('error', () => {
    const at = v.currentTime, on = !v.paused; setStatus(inp, 'Link lost, trying again');
    setTimeout(() => {
      if (inp.rt.el !== v || inp.src !== src) return;
      v.addEventListener('loadeddata', () => { v.currentTime = at; if (on) safePlay(v); setStatus(inp, ''); }, { once: true });
      v.src = src;
    }, 3000);
  });
}
// network streams: the server pulls the stream with FFmpeg and serves it as live WebM
async function loadNet(inp) {
  teardown(inp);
  clearTimeout(inp.rt.retry);
  if (!inp.url) { inp.rt.status = 'Edit this input and type the stream address'; return; }
  const listener = /mode=listener/i.test(inp.url);
  const url = inp.url;
  inp.rt.status = listener ? 'Waiting for the sender to connect' : 'Connecting';
  changed();
  try { await makeVideo(inp, `/api/netin?id=${encodeURIComponent(inp.id)}&url=${encodeURIComponent(url)}&t=${Date.now()}`, false, listener ? 0 : 25000); }
  catch (e) {
    let why = '';
    try { why = (await (await fetch('/api/netin-error?id=' + encodeURIComponent(inp.id))).json()).error; } catch (e2) { }
    teardown(inp);
    retryNet(inp, url);
    throw new Error(why ? 'Stream: ' + why.slice(0, 160) : 'The stream could not be opened. Check the address and that the sender is running.');
  }
  inp.rt.status = '';
  changed();
  const v = videoEl(inp);
  const lost = () => { if (inp.rt.el === v) { teardown(inp); inp.rt.status = 'Stream lost, reconnecting'; changed(); retryNet(inp, url); } };
  v.addEventListener('ended', lost); v.addEventListener('error', lost);
  safePlay(v);
}
function retryNet(inp, url) {
  clearTimeout(inp.rt.retry);
  inp.rt.retry = setTimeout(() => {
    if (getInput(inp.id) === inp && inp.type === 'netstream' && inp.url === url && !inp.rt.el) activate(inp).catch(() => { });
  }, 4000);
}
// keep live streams close to real time
setInterval(() => {
  for (const inp of S.inputs) {
    if (inp.type !== 'netstream') continue;
    const v = videoEl(inp); if (!v || !v.buffered.length) continue;
    const end = v.buffered.end(v.buffered.length - 1);
    if (end - v.currentTime > 1.2) v.currentTime = end - 0.25;
    if (v.paused && !v.ended) safePlay(v);
  }
}, 1000);
async function loadImage(inp) {
  teardown(inp);
  const img = new Image();
  img.src = inp.src;
  try { await img.decode(); } catch (e) { throw new Error('That image couldn\'t be opened. Try PNG, JPG or WebP.'); }
  inp.rt.el = img;
  changed();
}
async function loadListItem(inp, index, play, tries = 0) {
  const items = inp.list.items;
  if (!items.length) { teardown(inp); setStatus(inp, 'Playlist is empty'); return; }
  inp.list.index = ((index % items.length) + items.length) % items.length;
  const item = items[inp.list.index];
  let v = videoEl(inp);
  if (!v) {
    teardown(inp);
    v = await makeVideo(inp, item.url, false);
    v.addEventListener('ended', () => {
      const last = inp.list.index === inp.list.items.length - 1;
      if (last && !inp.list.loop) { changed(); return; }
      loadListItem(inp, inp.list.index + 1, true);
    });
  } else {
    const ok = await new Promise(r => { v.addEventListener('loadeddata', () => r(true), { once: true }); v.addEventListener('error', () => r(false), { once: true }); v.src = item.url; });
    if (inp.rt.el !== v) return;
    // a file or link that has gone does not stop the rest of the playlist
    if (!ok) { toast(`${inp.name}: ${item.name} could not be played`); if (tries + 1 < items.length) return loadListItem(inp, inp.list.index + 1, play, tries + 1); setStatus(inp, 'None of these videos can be played'); return; }
  }
  inp.rt.status = '';
  if (play) safePlay(v);
  changed();
}

// (re)create the runtime for an input from its saved settings
export async function activate(inp, { gesture = false } = {}) {
  try {
    inp.rt.status = 'Connecting';
    switch (inp.type) {
      case 'camera': await openCamera(inp); break;
      case 'screen': if (gesture) await openScreen(inp); else { teardown(inp); inp.rt.status = 'Edit this input to pick a screen'; } break;
      case 'video': if (inp.src) await loadVideo(inp); else { teardown(inp); inp.rt.status = 'No file'; } break;
      case 'image': if (inp.src) await loadImage(inp); else { teardown(inp); inp.rt.status = 'No image'; } break;
      case 'list': teardown(inp); await loadListItem(inp, inp.list.index || 0, false); break;
      case 'audio': await openMic(inp); break;
      case 'audiofile': if (inp.src) await loadVideo(inp); else { teardown(inp); inp.rt.status = 'No file'; } break;
      case 'netstream': await loadNet(inp); break;
      case 'web': await openPage(inp); break;
      case 'guest': if (!inp.rt.guestId) { teardown(inp); inp.rt.status = 'Waiting for a guest'; } break;
      case 'gt': teardown(inp); await loadTitle(inp); break;
      case 'vset': teardown(inp); await loadSet(inp); break;
      default: teardown(inp);
    }
    if (inp.rt.status === 'Connecting') inp.rt.status = '';
  } catch (e) {
    inp.rt.status = friendly(e);
    changed();
    throw e;
  }
  changed();
}

/* playback */
export function play(inp) { if (inp.type === 'photos') { inp.show.play = true; inp.show.held = false; changed(); return; } const v = videoEl(inp); if (v && inp.type !== 'camera' && inp.type !== 'screen' && inp.type !== 'web' && inp.type !== 'guest') safePlay(v); }
export function pause(inp) { if (inp.type === 'photos') { inp.show.play = false; inp.show.held = false; changed(); return; } const v = videoEl(inp); if (v && ['video', 'list', 'audiofile'].includes(inp.type)) { pendingPlays.delete(v); v.pause(); } }
export function togglePlay(inp) { if (inp.type === 'photos') { inp.show.play = !inp.show.play; inp.show.held = false; changed(); return; } const v = videoEl(inp); if (!v) return; v.paused ? play(inp) : pause(inp); }
export function restart(inp) { if (inp.type === 'photos') { photosGo(inp, 0); return; } const v = videoEl(inp); if (v && ['video', 'list', 'audiofile'].includes(inp.type)) { v.currentTime = 0; } }
export function seek(inp, frac) { const v = videoEl(inp); if (v && v.duration) v.currentTime = frac * v.duration; }
export function nextItem(inp, d = 1) { if (inp.type === 'photos') { photosNext(inp, d); return; } if (inp.type === 'list') loadListItem(inp, inp.list.index + d, !videoEl(inp) || !videoEl(inp).paused); }
export function setLoop(inp, on) { if (inp.type === 'photos') { inp.show.loop = on; return; } inp.loop = on; const v = videoEl(inp); if (v && (inp.type === 'video' || inp.type === 'audiofile')) v.loop = on; }

// Media stops once it is no longer on air anywhere: not on program, in an overlay, in a scene that is on air, or behind a delay that is.
// Checked every frame, so it covers every way of switching, and during a transition the outgoing input still counts as on air.
const aired = new Set();
export function stopOffAir(onAir) {
  const live = new Set(onAir);
  for (const id of onAir) { const i = getInput(id); if (i && i.type === 'delay') live.add(i.delay.source === 'pgm' ? S.pgm : i.delay.source); }
  for (const id of aired) {
    if (live.has(id)) continue;
    aired.delete(id);
    const inp = getInput(id);
    if (!inp || !inp.stopOff) continue;
    if (inp.type === 'photos') { if (inp.show.play) { pause(inp); inp.show.held = true; } } // held: plays again when taken
    else pause(inp);
  }
  for (const id of live) aired.add(id);
}

// called when an input goes on air (program or overlay); videos auto-play
export function onTake(id, { restartIt = true } = {}) {
  const inp = getInput(id);
  if (!inp) return;
  if (inp.type === 'scene') { inp.layers.forEach(l => l !== id && onTake(l, { restartIt })); return; }
  if (inp.type === 'vset') { if (inp.vs) inp.vs.layers.forEach(l => l.input && l.input !== id && onTake(l.input, { restartIt })); return; }
  aired.add(id);
  if (inp.type === 'gt') { if (restartIt) titleIn(inp); return; }
  if (inp.type === 'photos') { if (inp.show.held) { inp.show.held = false; inp.show.play = true; changed(); } if (restartIt && inp.show.fromStart) photosGo(inp, 0); return; }
  if (!['video', 'list', 'audiofile'].includes(inp.type) || !inp.autoplay) return;
  const v = videoEl(inp);
  if (!v) return;
  if (restartIt && inp.restart && v.paused) v.currentTime = 0;
  safePlay(v);
}

export async function listDevices() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return { cams: [], mics: [] };
  try {
    const d = await navigator.mediaDevices.enumerateDevices();
    return {
      cams: d.filter(x => x.kind === 'videoinput' && x.deviceId).map((x, k) => ({ id: x.deviceId, label: x.label || `Camera ${k + 1}` })),
      mics: d.filter(x => x.kind === 'audioinput' && x.deviceId && x.deviceId !== 'default' && x.deviceId !== 'communications').map((x, k) => ({ id: x.deviceId, label: x.label || `Microphone ${k + 1}` }))
    };
  } catch (e) { return { cams: [], mics: [] }; }
}
export { audioReady };
