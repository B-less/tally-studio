// Tally Studio entry point: render loop, keyboard, startup.
import { S, getInput, newInput, BANK } from './state.js';
import { $, bus, changed, toast } from './util.js';
import { setup, resize, renderProgram, renderPreview, showProgram, renderVertical, R } from './render.js';
import { step, ensureBusValid } from './switcher.js';
import { updateGains, updateLevels, ensureAudio, dropMinus } from './audio.js';
import { activate, teardown, onGesture } from './media.js';
import { buildUI, refreshUI, frameUI, renderThumbs, updateMeters, uiAction, askBeforeClose } from './ui.js';
import { startNet, onAddInput, kickGuest } from './net.js';
import { programStream, resetProgramStream, frameMulti, frameRecord, outputCanvas, onScreen, videoTracks, warmEncoder } from './outputs.js';
import { load, demoProject, fetchProject, startAutosave, onResolution, cleanBeforeReload, restoreClean } from './project.js';
import { exec } from './commands.js';
import { openScopes, toggleScopes } from './scopes.js';
import { renderMultiview, multiviewStream } from './multiview.js';
import { bindExec, checkTriggers, shortcutForKey, runShortcut, learnKey, enableMidi } from './automation.js';
import { keyFor } from './keys.js';
import { startHistory } from './history.js';
import { vertical } from './render.js';
import { photosTick } from './photos.js';
import { delayTick } from './delay.js';
import { replayCapture } from './replay.js';

/* ---------- inputs ---------- */
async function addInput(inp, { activated = false } = {}) {
  S.inputs.push(inp);
  if (!S.pgm) S.pgm = inp.id; else if (!S.pvw || S.pvw === S.pgm) S.pvw = inp.id;
  changed();
  if (!activated) { try { await activate(inp, { gesture: true }); } catch (e) { toast(`${inp.name}: ${inp.rt.status}`); } }
  S.bank = Math.floor((S.inputs.length - 1) / BANK);
  changed();
}
function removeInput(inp) {
  if (inp.type === 'guest') kickGuest(inp);
  teardown(inp);
  dropMinus(inp.id);
  S.inputs = S.inputs.filter(i => i.id !== inp.id);
  ensureBusValid();
  changed();
}
// another source in the place of an input: its number, category, sound settings, overlays and automation stay
async function replaceInput(id, inp) {
  const k = S.inputs.findIndex(i => i.id === id), old = S.inputs[k]; if (!old) return addInput(inp);
  if (old.type === 'guest') kickGuest(old);
  teardown(old); dropMinus(old.id);
  Object.assign(inp, { id: old.id, tag: old.tag, folded: old.folded, go: old.go, triggers: old.triggers, audio: old.audio });
  S.inputs[k] = inp; changed();
  try { await activate(inp, { gesture: true }); } catch (e) { toast(`${inp.name}: ${inp.rt.status}`); }
  changed();
}
function setResolution(w, h, fps) {
  S.W = w; S.H = h; S.fps = fps || S.fps;
  resize(); resetProgramStream();
  $('#cleanCv').width = w; $('#cleanCv').height = h;
  timer.postMessage(1000 / S.fps);
  changed();
}

/* ---------- full-screen clean output ---------- */
const cleanEl = $('#clean'), cleanCv = $('#cleanCv'), cctx = cleanCv.getContext('2d', { alpha: false });
let cleanOn = false;
function openClean() {
  cleanOn = true; cleanEl.classList.remove('hidden');
  if (cleanEl.requestFullscreen) cleanEl.requestFullscreen().catch(() => { });
  $('#cleanExit').focus({ preventScroll: true });
}
function closeClean() {
  cleanOn = false; cleanEl.classList.add('hidden');
  if (document.fullscreenElement) document.exitFullscreen().catch(() => { });
}
$('#cleanExit').addEventListener('click', closeClean);
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && cleanOn) closeClean(); });

/* ---------- build ---------- */
setup($('#pgm'), $('#pvw'), outputCanvas());
buildUI({ addInput, replaceInput, removeInput, openClean: () => (cleanOn ? closeClean() : openClean()), setResolution, openScopes });
onAddInput(inp => addInput(inp, { activated: true }));
onResolution(setResolution);
bus.on('change', refreshUI);
// the desktop app reports new versions here; it downloads them by itself
function showUpdate(u) {
  const b = $('#updBtn'), text = { downloading: `Downloading update${u.percent ? ` ${u.percent}%` : ''}`, ready: `Update ${u.version} ready: restart`, available: `Update ${u.version} available` }[u.state];
  b.hidden = !text; if (!text) return;
  if (b.textContent !== text) b.textContent = text;
  b.disabled = u.state === 'downloading'; b.classList.toggle('on', u.state === 'ready');
  b.title = u.state === 'ready' ? 'Closes and opens the app with the new version. Otherwise it is installed when you close the app.' : u.state === 'available' ? 'Opens the download page' : 'You can keep working';
  b.onclick = () => fetch('/api/update?do=' + (u.state === 'ready' ? 'install' : 'page'), { method: 'POST' });
}
window.TallyStudio = {
  programStream, exec, S, askBeforeClose, showUpdate,
  // video for an output window: 'pgm', 'multi' or 'vertical'
  outputStream(view) {
    if (view === 'multi') return multiviewStream();
    if (view === 'vertical') return new MediaStream(videoTracks('vertical'));
    return programStream();
  }
};

/* ---------- user gesture (browsers need one before audio and unmuted video) ---------- */
const gesture = () => { onGesture(); };
document.addEventListener('pointerdown', gesture, true);
document.addEventListener('keydown', gesture, true);
$('#gestureBtn').addEventListener('click', () => { onGesture(); $('#gesture').classList.add('hidden'); });
// key presses on buttons shouldn't steal focus from Space = Cut
document.addEventListener('mousedown', e => { if (e.target.closest('.k, .lbtn, .cb, .scribble button')) e.preventDefault(); });

/* ---------- keyboard ---------- */
document.addEventListener('keydown', e => {
  if (learnKey(e)) return;
  if (document.querySelector('dialog[open]')) return;
  const tag = (e.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
  if (cleanOn && e.key === 'Escape') { closeClean(); return; }
  const sc = shortcutForKey(e);
  if (sc) { e.preventDefault(); if (!e.repeat) runShortcut(sc); return; }
  const k = keyFor(e); if (!k) return;
  if ((e.code === 'Space' || e.code === 'Enter') && !e.ctrlKey && !e.shiftKey && (tag === 'button' || e.target.getAttribute('role') === 'slider')) return;
  e.preventDefault(); if (e.repeat && !/^(pvw|pgm)/.test(k.id)) return;
  if (k.ui) uiAction(k.ui); else k.run();
});

/* ---------- sound ----------
   Opening the sound device for the first time after the computer starts can hold everything up for seconds. In the desktop
   app that happens here, while the studio opens, and not at the first press of Record or Stream. Listing the devices first
   starts Windows' side of it in the background. (A browser needs a click before it allows sound.) */
if (/Electron\//.test(navigator.userAgent)) (async () => {
  const t0 = performance.now(); try { await navigator.mediaDevices.enumerateDevices(); } catch (e) { }
  const t1 = performance.now(); ensureAudio(); window._sound = [Math.round(t1 - t0), Math.round(performance.now() - t1)];
})();

/* ---------- render loop (a worker timer keeps running when the tab is in the background) ---------- */
const timer = new Worker(URL.createObjectURL(new Blob(['let iv;onmessage=e=>{clearInterval(iv);iv=setInterval(()=>postMessage(0),e.data)}'], { type: 'text/javascript' })));
let renderMs = 0, frames = 0, fps = 0, fpsT = performance.now(), busy = false;
function tick() {
  if (busy) return;
  busy = true;
  try {
    const now = performance.now();
    R.frame++;
    step(now);
    const t = Date.now();
    photosTick();
    renderProgram(t);
    if (onScreen('mon', R.frame)) showProgram();
    delayTick(t);
    renderVertical();
    replayCapture(t);
    frameMulti(t); frameRecord();
    renderMultiview(t);
    if (R.frame % 2 === 0) checkTriggers();
    if (onScreen('mon', R.frame)) renderPreview(t);
    if (onScreen('tile', R.frame)) renderThumbs(t);
    if (cleanOn) cctx.drawImage(R.pgm, 0, 0, cleanCv.width, cleanCv.height);
    updateGains();
    if (R.frame % 2 === 0) { updateLevels(); updateMeters(); }
    if (S.trans || R.frame % 15 === 0) changed();
    frames++;
    if (now - fpsT >= 1000) { fps = Math.round(frames * 1000 / (now - fpsT)); frames = 0; fpsT = now; }
    renderMs += (performance.now() - now - renderMs) * 0.05;
    frameUI(fps, renderMs);
  } catch (e) { console.error(e); }
  busy = false;
}
timer.onmessage = tick;

/* ---------- start ---------- */
(async () => {
  startNet();
  const before = cleanBeforeReload();
  let data = null;
  try { data = await fetchProject('autosave'); } catch (e) { }
  if (data && data.project) S.project = data.project;
  try { await load(data && Array.isArray(data.inputs) ? data : demoProject(), { quiet: false }); }
  catch (e) { console.error(e); await load(demoProject()); }
  restoreClean(before);
  startAutosave(); startHistory();
  bindExec(exec);
  if (S.midiOn) enableMidi();
  timer.postMessage(1000 / S.fps);
  changed();
  // a browser only allows sound after a click, so there it waits for the first one
  if (/Electron/.test(navigator.userAgent)) setTimeout(warmEncoder, 2000);
  else addEventListener('pointerdown', () => setTimeout(warmEncoder, 1000), { once: true });
})();
