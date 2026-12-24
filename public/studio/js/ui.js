// Studio user interface: top bar, monitors, inputs bin, audio mixer and all dialogs.
import { titleFields, setTitleText, titleIn } from './gtitle.js';
import { setLayers, goShot, shotName, shift, setShift } from './vset.js';
import { S, TYPES, TITLE_TEMPLATES, STYLES, WIPES, LAYOUTS, OVL_TRANS, getInput, inputNum, tally, videoEl, isVideoLike, newInput } from './state.js';
import { $, $$, esc, clamp, fmtDb, fmtTime, toast, changed, upload, friendly, download, stamp } from './util.js';
import { A, hasAudio, ensureAudio, BUSES } from './audio.js';
import { activate, teardown, webPage, togglePlay, seek, restart, nextItem, listDevices, needsGesture } from './media.js';
import * as sw from './switcher.js';
import * as out from './outputs.js';
import { renderThumb, pipRect, cdLeft, vertical, R } from './render.js';
import { replayBuffered, replayInfo, exportEvent, SIZES } from './replay.js';
import { exec, FUNCTIONS } from './commands.js';
import { NET, kickGuest } from './net.js';
import { serialize, load, demoProject, listProjects, saveProject, fetchProject, deleteProject, unsaved, finishClosing } from './project.js';
import { setupCanvas, openCanvas, canEdit } from './canvas.js';
import { titleParts, pictures, fromTemplate, liveParts, FIELDS, cdRun, cdReset, cdSet, parseTime, tickerRun, tickerOn } from './design.js';
import { buildControls, refreshControls, frameControls, showDrawer } from './controls.js';
import { icon, fillIcons } from './icons.js';
import { setupWorkspace, setupLock, setLock, locked, popMixer, popped, ws, setWs, useWs } from './workspace.js';
import { undo, redo, canUndo, canRedo } from './history.js';
import { KEYS, PRESETS, keyOf, setKey, usePreset, customised, exportKeys, importKeys, showKey, clashes } from './keys.js';
import { COMMANDS, lineFor } from './registry.js';
import { ptzPad } from './ptz.js';
import { openAdd } from './addinput.js';
import { isWeb, isStream, openLink } from './weblink.js';
import { MAX_DELAY } from './delay.js';
import { setupDrawing, refreshDrawing } from './telestrator.js';
import * as auto from './automation.js';

let H = {}; // hooks from main: addInput, removeInput, openClean, setResolution
const AV_TYPES = ['camera', 'screen', 'web', 'video', 'list', 'audio', 'audiofile', 'guest', 'netstream', 'delay', 'replay'];
const PIC_TYPES = ['camera', 'screen', 'web', 'video', 'list', 'image', 'guest', 'netstream', 'photos', 'delay'];

/* ====================================================================== */
export function buildUI(hooks) {
  // while an input is being replaced, the next one that is set up takes its place
  H = { ...hooks, addInput: inp => { const id = replacing; replacing = null; return id && getInput(id) ? hooks.replaceInput(id, inp) : hooks.addInput(inp); } };
  fillIcons();
  setupCanvas({ addInput: hooks.addInput });
  setupDrawing();
  $('#canvasBtn').addEventListener('click', () => openCanvas(S.pvw));
  $('#pvwEdit').addEventListener('click', () => openCanvas(S.pvw));
  buildControls($('#panel'), { overlaySettings, transSettings, changed, replayDialog, drawer: k => setWs({ drawer: k }) });
  // top bar
  $('#addBtn').addEventListener('click', () => addDialog());
  $('#projBtn').addEventListener('click', projectDialog);
  $('#recBtn').addEventListener('click', () => uiAction('record'));
  $('#recCfg').addEventListener('click', recDialog);
  $('#streamBtn').addEventListener('click', () => uiAction('stream'));
  $('#streamCfg').addEventListener('click', streamDialog);
  $('#aqBtn').addEventListener('click', () => out.setAutoQuality(!out.autoQuality()));
  $('#extBtn').addEventListener('click', () => out.openExternal('pgm'));
  $('#extCfg').addEventListener('click', outputsDialog);
  $('#snapBtn').addEventListener('click', out.snapshot);
  $('#scopesBtn').addEventListener('click', () => H.openScopes());
  $('#autoBtn').addEventListener('click', automationDialog);
  $('#cleanBtn').addEventListener('click', () => H.openClean());
  $('#connectBtn').addEventListener('click', connectDialog);
  $('#settingsBtn').addEventListener('click', settingsDialog);
  $('#helpBtn').addEventListener('click', helpDialog);
  $('#newBtn').addEventListener('click', newProject);
  $('#saveBtn').addEventListener('click', saveCurrent);
  document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') { e.preventDefault(); if (!document.querySelector('dialog[open]')) e.shiftKey ? saveAs() : saveCurrent(); } });
  $('#mcBtn').addEventListener('click', () => { if (!out.multiOn() && !(S.mc.inputs || []).some(id => getInput(id))) { toast('Choose which inputs MultiCorder should record.'); recDialog(); } else out.toggleMulti(); });
  $('#saveAsBtn').addEventListener('click', saveAs); $('#projTitle').addEventListener('click', projectDialog);
  $('#recentBtn').addEventListener('click', e => recentMenu(e.currentTarget));
  $('#undoBtn').addEventListener('click', undo); $('#redoBtn').addEventListener('click', redo);
  document.addEventListener('keydown', e => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || document.querySelector('dialog[open]') || /^(input|select|textarea)$/i.test(e.target.tagName)) return;
    const k = e.key.toLowerCase(); if (k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); } else if (k === 'y') { e.preventDefault(); redo(); }
  });
  $('#mvBtn').addEventListener('click', () => out.openExternal('multi'));
  $('#pvwSet').addEventListener('click', () => { const i = getInput(S.pvw); if (i) editInput(i, false); });
  $('#playTake').addEventListener('click', () => { if (S.pvw) exec('PlayIn', { Input: S.pvw }); });
  $('#rackOff').addEventListener('click', () => sw.ovlOffAll());
  $('#catBtn').addEventListener('click', categoryDialog);
  $('#chipFps').addEventListener('click', detailsDialog);
  // safe areas: 3.5% for action, 5% for text, as in EBU R 95
  const guide = on => { $('#guides').hidden = !on; $('#guideBtn').setAttribute('aria-pressed', on); localStorage.setItem('tally-guides', on ? '1' : ''); };
  $('#guideBtn').addEventListener('click', () => guide($('#guides').hidden)); guide(!!localStorage.getItem('tally-guides'));
  $('#pvwFull').addEventListener('click', () => $('#pvwScreen').requestFullscreen().catch(() => toast('This browser does not allow full screen here.')));
  document.addEventListener('fullscreenchange', () => { const big = document.fullscreenElement === $('#pvwScreen'); R.pvw.width = big ? 1280 : 640; R.pvw.height = big ? 720 : 360; });
  pollSys(); setInterval(pollSys, 2000);
  // monitor middle column
  const q = $('#quickBtns');
  for (let i = 0; i < 4; i++) {
    const b = document.createElement('button'); b.className = 'k qk'; b.title = `Quick transition ${i + 1} (F${i + 1}). Right-click to change it.`;
    b.addEventListener('click', () => sw.quick(i));
    b.addEventListener('contextmenu', e => { e.preventDefault(); transSettings(); });
    const more = document.createElement('button'); more.className = 'k'; more.innerHTML = '&#9662;'; more.title = 'Change the quick transitions'; more.setAttribute('aria-label', `Change quick transition ${i + 1}`);
    more.addEventListener('click', () => transSettings());
    const w = document.createElement('div'); w.className = 'qsplit'; w.append(b, more);
    q.append(w);
  }
  $('#ovq').innerHTML = S.ovl.map((_, i) => `<div class="oslot"><button class="k" data-o="${i}"><b>${i + 1}</b><span></span><em></em></button><button class="oset" data-os="${i}" title="Overlay ${i + 1} settings" aria-label="Overlay ${i + 1} settings">${icon('gear', 13)}</button></div>`).join('');
  $('#ovq').addEventListener('click', e => { const c = e.target.closest('[data-os]'); if (c) { overlaySettings(+c.dataset.os); return; } const b = e.target.closest('[data-o]'); if (b) sw.ovlToggle(+b.dataset.o, null, e.shiftKey); });
  $('#ovq').addEventListener('contextmenu', e => { const b = e.target.closest('[data-o]'); if (b) { e.preventDefault(); sw.ovlEmpty(+b.dataset.o); } });
  $('#midCut').addEventListener('click', () => sw.cut());
  $('#midAuto').addEventListener('click', () => sw.auto());
  $('#pvwScreen').addEventListener('dblclick', () => sw.auto());
  // cards
  const cards = $('#cards');
  cards.addEventListener('click', onCardClick);
  cards.addEventListener('dblclick', e => { const c = e.target.closest('.card'); if (c && e.target.closest('.thumb, .folded') && !e.target.closest('[data-a]')) editInput(getInput(c.dataset.id), false); });
  cards.addEventListener('contextmenu', e => { const c = e.target.closest('.card'); const inp = c && getInput(c.dataset.id); if (inp) { e.preventDefault(); inp.folded = !inp.folded; changed(); } });
  setupDrag(cards);
  buildFilters();
  buildMaster();
  setupWorkspace({ drawer: showDrawer, fit: fitScreens, kind: k => { kind = KINDS[k] ? k : 'all'; }, windows: () => { if (!popped()) popMixer(); if (!out.externalOpen('multi')) out.openExternal('multi'); } });
  setupLock();
}
/* what a button and its key both do */
const askStop = () => localStorage.getItem('tally-ask-stop') || 'stream'; // stream, both or none
export function uiAction(a) {
  if (a === 'record') { if (out.recording() && askStop() === 'both' && !confirm('Stop recording?')) return; if (!out.recording()) diskWarning(true); out.toggleRecord(); }
  else if (a === 'stream') { if (out.streaming()) { if (askStop() === 'none' || confirm('Stop streaming?')) out.stopStream(); } else if (out.startStream() === 'settings') streamDialog(); }
  else if (a === 'clean') H.openClean(); else if (a === 'external') out.openExternal('pgm');
  else if (a === 'add') addDialog(); else if (a === 'canvas') openCanvas(S.pvw); else if (a === 'help') helpDialog();
  else if (a === 'find') { $('#binFind').focus(); $('#binFind').select(); } else if (a === 'lock') setLock(!locked());
}
let replacing = null;
/* a menu under a button: items are [label, what to do, options] or null for a line */
function popMenu(btn, items) {
  const old = $('.popm'); if (old) { old.close(); if (old.from === btn) return; }
  const m = document.createElement('div'); m.className = 'popm'; m.from = btn; m.setAttribute('role', 'menu');
  for (const it of items) {
    if (!it) { m.append(document.createElement('hr')); continue; }
    const [label, run, o = {}] = it, b = document.createElement('button');
    b.setAttribute('role', o.on == null ? 'menuitem' : 'menuitemradio'); if (o.on != null) b.setAttribute('aria-checked', o.on);
    if (o.color) { const w = document.createElement('i'); w.className = 'sw'; w.style.setProperty('--t', o.color); b.append(w); }
    b.append(label); if (o.danger) b.className = 'danger'; b.disabled = !run; b.addEventListener('click', () => { m.close(); run(); }); m.append(b);
  }
  const away = e => { if (!m.contains(e.target) && !btn.contains(e.target)) m.close(); };
  const keys = e => {
    const l = [...m.querySelectorAll('button:enabled')], k = l.indexOf(document.activeElement);
    if (e.key === 'Escape') { m.close(); btn.focus(); } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') l[(k + (e.key === 'ArrowDown' ? 1 : -1) + l.length) % l.length].focus(); else if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Tab') return;
    e.stopPropagation(); if (e.key.startsWith('Arrow') || e.key === 'Escape') e.preventDefault();
  };
  m.close = () => { m.remove(); document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', keys, true); };
  document.body.append(m);
  const r = btn.getBoundingClientRect(), up = r.bottom + m.offsetHeight + 6 > innerHeight;
  m.style.left = Math.max(6, Math.min(innerWidth - m.offsetWidth - 6, r.left)) + 'px'; m.style.top = Math.max(6, up ? r.top - m.offsetHeight - 3 : r.bottom + 3) + 'px';
  document.addEventListener('pointerdown', away, true); document.addEventListener('keydown', keys, true);
  const f = m.querySelector('button:enabled'); if (f) f.focus();
}

/* ====================================================================== */
/* inputs bin                                                              */
let cardSig = null;
const cardRefs = new Map();
function cardHtml(inp) {
  const vid = ['video', 'list', 'audiofile'].includes(inp.type);
  const t = inp.title || {};
  let extra = '';
  let live = '';
  if (inp.type === 'title' && titleParts(t).score) extra = `<div class="cextra"><button class="cb" data-a="sa+">${esc(t.teamA).slice(0, 4)} +1</button><button class="cb" data-a="sa-">−1</button><button class="cb" data-a="sb+">${esc(t.teamB).slice(0, 4)} +1</button><button class="cb" data-a="sb-">−1</button><button class="cb" data-a="cd">Clock</button></div>`;
  if (inp.type === 'title') {
    // the first countdown or ticker has its buttons beside Cut and GO; any others get a row each, with their name
    const all = liveParts(t).filter(p => !(titleParts(t).score && p.key === 'main'));
    all.forEach((p, n) => {
      const nm = esc(p.name), b = p.kind === 'timer' ? `<button class="cb" data-a="lv:${p.key}" title="${nm}: start or stop">Start</button><button class="cb" data-a="lr:${p.key}" title="${nm}: back to the full time">Reset</button>` : `<button class="cb" data-a="lv:${p.key}" title="${nm}: pause or run">Pause</button>`;
      if (!n) live = b; else extra += `<div class="cextra"><span class="lname">${nm}</span>${b}</div>`;
    });
  }
  if (inp.type === 'gt' && inp.rt.doc && titleFields(inp).time) live = '<button class="cb" data-a="gcd" title="Countdown: start or stop">Start</button><button class="cb" data-a="gcr" title="Countdown: back to the full time">Reset</button>';
  if (inp.type === 'vset' && inp.vs && inp.vs.shots.length > 1) extra = `<div class="cextra" role="group" aria-label="Camera shots">${inp.vs.shots.slice(0, 4).map((s, k) => `<button class="cb" data-a="sh:${k}" title="Move to: ${esc(s.name)}">${esc(shotName(s.name))}</button>`).join('')}</div>`;
  if (inp.type === 'list' || inp.type === 'photos') extra = `<div class="cextra">${inp.type === 'photos' ? `<button class="cb" data-a="play" title="Play or pause">${icon('play', 12)}</button>` : ''}<button class="cb" data-a="prev" title="Previous">${icon('prev', 12)}</button><button class="cb" data-a="next" title="Next">${icon('next', 12)}</button><span class="cb" style="flex:2;cursor:default" data-r="item"></span></div>`;
  const cb = (a, text, title) => `<button class="cb" data-a="${a}" title="${title}">${text}</button>`;
  return `<div class="thumb" title="Click: preview. Double-click: settings. Right-click: fold the tile."><canvas width="192" height="108"></canvas><span class="tstate"></span><span class="tsrc"></span>
    ${vid ? '<div class="prog" data-a="seek" title="Jump to this place"><i></i></div><span class="ptime" title="Time left"></span>' : ''}${AV_TYPES.includes(inp.type) ? '<div class="tmeter"><i></i></div>' : ''}</div>
    <div class="chead"><span class="num"></span><span class="ttype" title="${esc(inp.type === 'title' ? TITLE_TEMPLATES[t.template] : TYPES[inp.type])}">${icon(inp.type, 14)}</span><span class="cname"></span><button class="cg" data-a="edit" title="Input settings" aria-label="Input settings">${icon('gear', 14)}</button><button class="cg" data-a="more" title="Rename, duplicate, replace, category, remove" aria-label="More" aria-haspopup="menu">${icon('dots', 14)}</button></div>
    <div class="cbtns">${cb('cut', 'Cut', 'Cut straight to program')}${cb('go', 'Go', inp.go ? "Run this input's GO actions" : 'Preview this input and run the transition')}${AV_TYPES.includes(inp.type) ? cb('mute', 'Mute', 'Mute') : ''}${vid ? cb('play', icon('play', 12), 'Play or pause') + cb('restart', icon('restart', 12), 'Back to the start') + cb('loop', icon('loop', 13), 'Repeat') : ''}${inp.ptz && inp.ptz.on ? cb('ptz', 'PTZ', 'Camera movement') : ''}${live}</div>
    <div class="ovk" role="group" aria-label="Overlays">${S.ovl.map((_, i) => cb('o' + i, i + 1, `Overlay ${i + 1} on or off (Shift: no fade)`)).join('')}</div>${extra}`;
}
/* show one kind of input at a time */
const KINDS = {
  all: ['All', null],
  cam: ['Cameras', ['camera', 'screen', 'netstream']],
  media: ['Video', ['video', 'list', 'delay']],
  gfx: ['Graphics', ['title', 'gt', 'image', 'photos', 'web']],
  audio: ['Audio', ['audio', 'audiofile']],
  guest: ['Guests', ['guest']],
  vset: ['Sets', ['vset']],
  replay: ['Replay', ['replay']],
  other: ['Other', ['scene', 'color', 'bars', 'clock', 'black']]
};
let kind = 'all', tagSel = '', findText = '';
const cat = id => S.cats.find(c => c.id === id);
const shownInBin = inp => (!KINDS[kind][1] || KINDS[kind][1].includes(inp.type)) && (!tagSel || inp.tag === tagSel) && (!findText || `${inputNum(inp.id)} ${inp.name} ${TYPES[inp.type]}`.toLowerCase().includes(findText));
function inputMenu(inp, btn) {
  const air = tally().pgm.has(inp.id);
  popMenu(btn, [
    ['Input settings', () => editInput(inp, false)], canEdit(inp) ? ['Edit on the canvas', () => openCanvas(inp.id)] : ['Edit on the canvas', null],
    ['Rename', () => rename(inp)], ['Duplicate', () => duplicate(inp)], ['Replace with another source', () => { if (air && !confirm(`${inp.name} is on air. Replace it now?`)) return; addDialog(inp.id); }],
    [inp.folded ? 'Open the tile' : 'Fold the tile', () => { inp.folded = !inp.folded; changed(); }], null,
    ...S.cats.map(c => [c.name, () => { inp.tag = inp.tag === c.id ? '' : c.id; changed(); }, { color: c.color, on: inp.tag === c.id }]), ['No category', () => { inp.tag = ''; changed(); }, { on: !cat(inp.tag) }], ['Edit categories', categoryDialog], null,
    ['Remove', () => removeAsk(inp), { danger: true }]]);
}
function removeAsk(inp) {
  const n = inputNum(inp.id), air = tally().pgm.has(inp.id);
  if (confirm(air ? `Input ${n}, ${inp.name}, is ON AIR. Removing it changes what viewers see now. Remove it?` : `Remove input ${n}, ${inp.name}?`)) H.removeInput(inp);
}
function duplicate(inp) { return H.addInput(newInput(inp.type, JSON.parse(JSON.stringify(Object.assign({}, inp, { rt: undefined, id: undefined, name: (inp.name + ' copy').slice(0, 40) }))))); }
function rename(inp) {
  const r = cardRefs.get(inp.id); if (!r) return; if (inp.folded) { inp.folded = false; changed(); }
  const f = document.createElement('input'); f.type = 'text'; f.maxLength = 40; f.value = inp.name; f.setAttribute('aria-label', 'Name'); r.name.replaceChildren(f); r.editing = true; r.el.draggable = false; f.focus(); f.select();
  let done = false; const end = keep => { if (done) return; done = true; if (keep && f.value.trim()) inp.name = f.value.trim(); r.editing = false; r.el.draggable = true; changed(); };
  f.addEventListener('blur', () => end(true)); f.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') end(true); if (e.key === 'Escape') end(false); });
}
function categoryDialog() {
  const d = dlg('catDlg', 'wide');
  const draw = () => {
    d.innerHTML = `<h2>Categories</h2><div class="lcd"><p class="hint">Sort inputs into groups of your own. Choosing a group above the tiles only changes which tiles you see, never what is on air.</p>
      ${S.cats.map((c, k) => `<div class="catrow" data-k="${k}"><input type="color" value="${c.color}" aria-label="Colour of ${esc(c.name)}"><input type="text" maxlength="24" value="${esc(c.name)}" aria-label="Name"><span class="hint">${S.inputs.filter(i => i.tag === c.id).length} inputs</span><button class="lbtn" data-m="-1" ${k ? '' : 'disabled'} aria-label="Move ${esc(c.name)} up">Up</button><button class="lbtn" data-m="1" ${k < S.cats.length - 1 ? '' : 'disabled'} aria-label="Move ${esc(c.name)} down">Down</button><button class="lbtn danger" data-x aria-label="Remove ${esc(c.name)}">Remove</button></div>`).join('') || '<p class="hint">No categories.</p>'}
      <div class="lbtns"><button class="lbtn" id="ctAdd">New category</button></div></div><div class="row-end"><button class="k" id="ctClose">Close</button></div>`;
    d.querySelectorAll('.catrow').forEach(r => {
      const k = +r.dataset.k, c = S.cats[k], [col, name] = r.querySelectorAll('input');
      col.addEventListener('input', () => { c.color = col.value; changed(); }); name.addEventListener('input', () => { if (name.value.trim()) { c.name = name.value.trim(); changed(); } });
      r.querySelectorAll('[data-m]').forEach(b => b.addEventListener('click', () => { const to = k + +b.dataset.m; S.cats.splice(to, 0, S.cats.splice(k, 1)[0]); changed(); draw(); }));
      r.querySelector('[data-x]').addEventListener('click', () => { S.cats.splice(k, 1); for (const i of S.inputs) if (i.tag === c.id) i.tag = ''; changed(); draw(); });
    });
    $('#ctAdd', d).addEventListener('click', () => { S.cats.push({ id: 'c' + Date.now().toString(36), name: 'Category ' + (S.cats.length + 1), color: ['#4AA8FF', '#9B7BFF', '#F277C6', '#2CC9C0', '#D9C39A'][S.cats.length % 5] }); changed(); draw(); const l = d.querySelectorAll('.catrow input[type=text]'); l[l.length - 1].select(); });
    $('#ctClose', d).addEventListener('click', () => d.close());
  };
  draw(); if (!d.open) d.showModal();
}
// Preview and Program take all the height that one row of input tiles (down to their overlay buttons) doesn't need.
let tileNeed = 160;
function fitScreens() {
  const mon = $('.monitors'), app = $('.app');
  if (innerWidth <= 900) return mon.style.removeProperty('--mh');
  const h = q => $(q).offsetHeight, bin = h('.bin'), panel = $('#panel'), open = !panel.classList.contains('hidden'), w = ws();
  const one = bin && [...document.querySelectorAll('#cards .card:not(.folded):not(.hidden)')].map(c => c.querySelector(w.dense ? '.chead' : '.ovk')).find(b => b && b.offsetHeight);
  if (one) tileNeed = one.getBoundingClientRect().bottom - one.closest('.card').getBoundingClientRect().top + 10;
  let need = Math.max(tileNeed, w.mix && !popped() ? 176 : 0); // the mixer beside the tiles
  if (open) {
    const top = panel.getBoundingClientRect().top - panel.scrollTop, inner = Math.max(0, ...[...panel.children].map(c => c.getBoundingClientRect().bottom - top)) + 12;
    need = bin ? need + Math.min(inner, innerHeight * 0.34) : Math.max(need, inner);
  }
  const pg = $('.pgmmon'), extra = pg.offsetHeight - $('#pgm').offsetHeight + 4;
  const room = app.clientHeight - h('.topbar') - h('.rack') - 4 - h('.bin-head') - h('.dock') - extra;
  // the divider sets a share of the window; without it the screens get what one row of tiles leaves
  const most = Math.min((innerWidth - 160) / 2 * 9 / 16, room - (w.split ? 110 : need));
  mon.style.setProperty('--mh', Math.floor(Math.max(120, w.split ? Math.min(w.split * innerHeight, most) : most)) + 'px');
}
function watchScreens() {
  let q = 0; const later = () => { if (!q) q = requestAnimationFrame(() => { q = 0; fitScreens(); }); };
  const ro = new ResizeObserver(later); for (const s of ['.app', '.topbar', '.dock', '.rack', '#panel', '#cards']) ro.observe($(s));
  const mo = new MutationObserver(later); mo.observe($('#cards'), { childList: true }); mo.observe($('#panel'), { childList: true, attributes: true, attributeFilter: ['class', 'data-show'] });
  document.fonts.ready.then(later); later();
}
let seenTiles = null;
function buildFilters() {
  watchScreens();
  const f = $('#filters');
  f.innerHTML = Object.entries(KINDS).map(([k, v]) => `<button data-kind="${k}">${v[0]} <i></i></button>`).join('');
  f.addEventListener('click', e => { const b = e.target.closest('[data-kind]'); if (b) { kind = b.dataset.kind; changed(); } });
  $('#tagbar').addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (b) { tagSel = tagSel === b.dataset.t ? '' : b.dataset.t; changed(); } });
  const find = $('#binFind');
  find.addEventListener('input', () => { findText = find.value.trim().toLowerCase(); changed(); });
  find.addEventListener('keydown', e => {
    if (e.key === 'Escape') { find.value = findText = ''; find.blur(); changed(); }
    if (e.key === 'Enter') { const i = S.inputs.find(shownInBin); if (i) { sw.setPreview(i.id); find.blur(); } } // the first match goes to Preview
  });
  // tiles that are scrolled out of sight are not drawn
  seenTiles = new IntersectionObserver(l => { for (const e of l) { const r = cardRefs.get(e.target.dataset.id); if (r) r.seen = e.isIntersecting; } }, { root: $('#cards'), rootMargin: '60px' });
}
let tagSig = null;
function refreshFilters() {
  const used = S.cats.filter(c => S.inputs.some(i => i.tag === c.id));
  if (tagSel && !used.some(c => c.id === tagSel)) tagSel = '';
  const sig = JSON.stringify(used) + tagSel;
  if (sig !== tagSig) { tagSig = sig; $('#tagbar').innerHTML = used.map(c => `<button data-t="${esc(c.id)}" class="${c.id === tagSel ? 'on' : ''}" aria-pressed="${c.id === tagSel}" title="Show only ${esc(c.name)}" style="--t:${c.color}">${esc(c.name)}</button>`).join(''); }
  if (kind !== 'all' && !S.inputs.some(i => KINDS[kind][1].includes(i.type))) kind = 'all';
  $$('#filters [data-kind]').forEach(b => {
    const t = KINDS[b.dataset.kind][1], n = t ? S.inputs.filter(i => t.includes(i.type)).length : S.inputs.length;
    b.querySelector('i').textContent = n; b.classList.toggle('hidden', !n && !!t); b.classList.toggle('on', b.dataset.kind === kind); b.setAttribute('aria-pressed', b.dataset.kind === kind);
  });
}
function buildCards() {
  const cards = $('#cards');
  const sig = S.inputs.map(i => i.id + i.type + (i.ptz && i.ptz.on ? 'P' : '') + (i.go ? 'G' : '') + (i.type === 'gt' && i.rt.doc ? 'T' : '') + (i.type === 'title' ? i.title.template + i.title.teamA + i.title.teamB + JSON.stringify(titleParts(i.title)) : '')).join('|');
  if (sig === cardSig) return;
  cardSig = sig;
  cards.innerHTML = '';
  cardRefs.clear(); seenTiles.disconnect();
  for (const inp of S.inputs) {
    const c = document.createElement('div');
    c.className = 'card'; c.dataset.id = inp.id; c.draggable = true;
    c.innerHTML = cardHtml(inp);
    cards.append(c);
    cardRefs.set(inp.id, {
      el: c, ctx: c.querySelector('canvas').getContext('2d', { alpha: false }), name: c.querySelector('.cname'), num: c.querySelector('.num'),
      prog: c.querySelector('.prog i'), ptime: c.querySelector('.ptime'), state: c.querySelector('.tstate'), src: c.querySelector('.tsrc'), item: c.querySelector('[data-r=item]'), meter: c.querySelector('.tmeter i'),
      btn: k => c.querySelector(`[data-a="${k}"]`)
    });
  }
  for (const r of cardRefs.values()) seenTiles.observe(r.el);
  const none = document.createElement('p'); none.className = 'nofind hidden'; none.textContent = 'No input matches. Clear the search or choose All.'; cards.append(none);
  const add = document.createElement('button');
  add.className = 'addcard'; add.textContent = 'Add input';
  add.addEventListener('click', () => addDialog());
  cards.append(add);
}
function refreshCards(tl) {
  buildCards();
  refreshFilters();
  S.inputs.forEach((inp, k) => {
    const r = cardRefs.get(inp.id); if (!r) return;
    const onP = tl.pgm.has(inp.id), onV = tl.pvw.has(inp.id) && !onP;
    r.el.classList.toggle('pgm', onP); r.el.classList.toggle('pvw', onV);
    r.el.classList.toggle('hidden', !shownInBin(inp)); r.el.classList.toggle('folded', !!inp.folded);
    r.el.title = inp.folded ? `${inp.name}. Click: preview. Double-click: settings. Right-click: open the tile.` : '';
    r.el.style.setProperty('--t', cat(inp.tag) ? cat(inp.tag).color : 'transparent');
    r.state.textContent = onP ? 'PGM' : onV ? 'PVW' : ''; r.src.textContent = inp.rt.status || '';
    r.num.textContent = k + 1;
    if (!r.editing) { r.name.textContent = inp.name; r.name.title = inp.name; }
    S.ovl.forEach((o, i) => { const b = r.btn('o' + i); if (b) b.className = 'cb' + (o.input === inp.id && (o.onAir || o.alpha > 0) ? ' red' : ''); });
    const cutB = r.btn('cut'); if (cutB) cutB.className = 'cb' + (inp.id === S.pgm ? ' red' : ''); const lp = r.btn('loop'); if (lp) lp.className = 'cb' + (inp.loop ? ' white' : '');
    const mb = r.btn('mute'); if (mb) mb.className = 'cb' + (inp.audio.mute ? ' red' : '');
    const v = videoEl(inp), pb = r.btn('play');
    if (pb) { const on = inp.type === 'photos' ? inp.show.play : v && !v.paused; if (r.playing !== !!on) { r.playing = !!on; pb.innerHTML = icon(on ? 'pause' : 'play', 12); } pb.className = 'cb' + (on ? ' green' : ''); }
    if (inp.type === 'title') {
      const b = r.btn('cd'); if (b) { b.textContent = inp.title.cd.run ? 'Stop' : 'Clock'; b.className = 'cb' + (inp.title.cd.run ? ' green' : ''); }
      for (const p of liveParts(inp.title)) { const q = r.btn('lv:' + p.key); if (!q) continue; const on = p.kind === 'timer' ? p.cd.run : tickerOn(p.h); q.textContent = p.kind === 'timer' ? (on ? 'Stop' : 'Start') : on ? 'Pause' : 'Run'; q.className = 'cb' + (p.kind === 'timer' && on ? ' green' : p.kind === 'ticker' && !on ? ' amber' : ''); }
    }
    if (inp.type === 'gt') { const b = r.btn('gcd'); if (b) { b.textContent = inp.gt.cd.run ? 'Stop' : 'Start'; b.className = 'cb' + (inp.gt.cd.run ? ' green' : ''); } }
    if (inp.vs) inp.vs.shots.forEach((_, k) => { const b = r.btn('sh:' + k); if (b) b.className = 'cb' + (k === inp.vs.shot ? ' on' : ''); });
    if (r.item) { const L = inp.type === 'photos' ? inp.show : inp.list; r.item.textContent = L.items.length ? `${L.index + 1} / ${L.items.length}` : 'Empty'; }
  });
  $('.nofind').classList.toggle('hidden', !S.inputs.length || S.inputs.some(shownInBin));
}
const mediaPics = async () => { try { return (await (await fetch('/api/media')).json()).filter(f => f.kind === 'image'); } catch (e) { return []; } };
function onCardClick(e) {
  const c = e.target.closest('.card'); if (!c) return;
  const inp = getInput(c.dataset.id); if (!inp) return;
  const btn = e.target.closest('[data-a]');
  if (!btn) { if (e.target.closest('.thumb, .folded')) sw.setPreview(inp.id); return; }
  const a = btn.dataset.a;
  const T = inp.title;
  if (/^l[vr]:/.test(a)) {
    const p = liveParts(T).find(x => x.key === a.slice(3)); if (!p) return;
    if (a[1] === 'r') cdReset(p.cd); else if (p.kind === 'timer') cdRun(p.cd, !p.cd.run); else tickerRun(p.h, !tickerOn(p.h));
    changed(); e.stopPropagation(); return;
  }
  if (a === 'gcd') { inp.gt.count = true; cdRun(inp.gt.cd, !inp.gt.cd.run); changed(); return; }
  if (a === 'gcr') { inp.gt.count = true; cdReset(inp.gt.cd); changed(); return; }
  if (a.startsWith('sh:')) { goShot(inp, +a.slice(3), e.shiftKey); changed(); return; }
  switch (a) {
    case 'cut': sw.setProgram(inp.id); break;
    case 'o0': case 'o1': case 'o2': case 'o3': case 'o4': case 'o5': case 'o6': case 'o7': sw.ovlToggle(+a[1], inp.id, e.shiftKey); break;
    case 'mute': inp.audio.mute = !inp.audio.mute; changed(); break;
    case 'play': togglePlay(inp); break;
    case 'restart': restart(inp); break;
    case 'prev': nextItem(inp, -1); break;
    case 'next': nextItem(inp, 1); break;
    case 'edit': editInput(inp, false); break;
    case 'loop': exec('Loop', { Input: inp.id }); break;
    case 'more': inputMenu(inp, btn); break;
    case 'ptz': ptzPad(inp); break;
    case 'go': auto.go(inp); break;
    case 'seek': { const r = btn.getBoundingClientRect(); seek(inp, clamp((e.clientX - r.left) / r.width, 0, 1)); break; }
    case 'sa+': exec('ScoreAdd', { Input: inp.id, Team: 'A', Value: 1 }); break;
    case 'sa-': exec('ScoreAdd', { Input: inp.id, Team: 'A', Value: -1 }); break;
    case 'sb+': exec('ScoreAdd', { Input: inp.id, Team: 'B', Value: 1 }); break;
    case 'sb-': exec('ScoreAdd', { Input: inp.id, Team: 'B', Value: -1 }); break;
    case 'cd': exec('CountdownToggle', { Input: inp.id }); break;
    case 'cdr': exec('CountdownReset', { Input: inp.id }); break;
  }
  e.stopPropagation();
}
function setupDrag(cards) {
  let dragId = null;
  cards.addEventListener('dragstart', e => { const c = e.target.closest('.card'); if (!c) return; dragId = c.dataset.id; c.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId); });
  cards.addEventListener('dragend', () => { dragId = null; $$('.card', cards).forEach(c => c.classList.remove('drag', 'over')); });
  cards.addEventListener('dragover', e => { const c = e.target.closest('.card'); if (!c || !dragId) return; e.preventDefault(); $$('.card.over', cards).forEach(x => x !== c && x.classList.remove('over')); c.classList.add('over'); });
  cards.addEventListener('drop', e => {
    const c = e.target.closest('.card'); if (!c || !dragId) return;
    e.preventDefault();
    const from = S.inputs.findIndex(i => i.id === dragId), to = S.inputs.findIndex(i => i.id === c.dataset.id);
    if (from < 0 || to < 0 || from === to) return;
    const [m] = S.inputs.splice(from, 1); S.inputs.splice(to, 0, m);
    changed();
  });
}
export function renderThumbs(t) {
  for (const inp of S.inputs) { const r = cardRefs.get(inp.id); if (r && !inp.folded && r.seen !== false) renderThumb(r.ctx, inp, t); }
}

/* ====================================================================== */
/* audio mixer                                                             */
let stripSig = null;
const stripRefs = new Map();
const M = {};
const SCALE = `<div class="scale" aria-hidden="true">${[0, -12, -24, -36, -48].map(d => `<span style="top:${(-d / 60 * 100).toFixed(1)}%">${-d}</span>`).join('')}</div>`;
// peaks stay on the meter for 1.5 s; the level turns red after a clip until it is clicked
const holds = new Map();
function hold(key, lv, bar, db) {
  const now = performance.now(); let h = holds.get(key); if (!h) holds.set(key, h = { v: 0, t: 0, clip: false });
  if (lv >= h.v) { h.v = lv; h.t = now; } else if (now - h.t > 1500) h.v = Math.max(lv, h.v - 0.02);
  if (lv >= 0.998) h.clip = true;
  if (bar) { bar.style.bottom = (h.v * 100).toFixed(1) + '%'; bar.style.opacity = h.v > 0.01 ? 1 : 0; } if (db) db.classList.toggle('clip', h.clip);
}
function buildMaster() {
  const box = $('#masterBox');
  box.innerHTML = `<div class="sname">Master</div>
    <div class="vf">${SCALE}<div class="vmeter"><i id="mL"></i><u id="mPL"></u></div><div class="vmeter"><i id="mR"></i><u id="mPR"></u></div><input type="range" class="fader" id="mFader" min="-60" max="12" step="0.5" value="0" aria-label="Master level"></div>
    <button class="dbv" id="mDb" title="Master level. Red: the sound was too loud. Click to clear.">0.0</button>
    <div class="mtop"><button class="cb" id="mNarrow" title="Narrow or wide strips" aria-label="Narrow or wide strips">${icon('sliders', 13)}</button><button class="cb" id="mPop" title="Mixer in its own window, or back" aria-label="Mixer in its own window, or back">${icon('popout', 13)}</button></div>
    <button class="cb" id="mListen" title="Hear the chosen mix on this computer. Use headphones if a mic is live.">Listen</button>
    <select id="mListenSrc" aria-label="Mix to listen to">${['M', ...BUSES].map(b => `<option value="${b}">${b === 'M' ? 'Master' : 'Bus ' + b}</option>`).join('')}</select>
    <button class="cb" id="mFtbA" title="Fade the sound with fade to black">FTB audio</button>`;
  M.f = $('#mFader'); M.db = $('#mDb'); M.l = $('#mL'); M.r = $('#mR'); M.pl = $('#mPL'); M.pr = $('#mPR');
  M.f.addEventListener('input', () => { S.masterDb = +M.f.value; changed(); });
  M.f.addEventListener('dblclick', () => { S.masterDb = 0; changed(); });
  $('#mNarrow').addEventListener('click', () => setWs({ narrow: !ws().narrow })); $('#mPop').addEventListener('click', popMixer);
  $('#mDb').addEventListener('click', () => { for (const h of holds.values()) h.clip = false; });
  $('#mListen').addEventListener('click', () => { ensureAudio(); S.monitor = !S.monitor; changed(); if (S.monitor) toast('Listening to program audio. Use headphones to avoid feedback.'); });
  $('#mFtbA').addEventListener('click', () => { S.ftbAudio = !S.ftbAudio; changed(); });
  $('#mListenSrc').addEventListener('change', e => { S.listen = e.target.value; changed(); });
  const bs = $('#busStrips');
  bs.innerHTML = BUSES.map(b => `<div class="bstrip" data-b="${b}"><div class="sname">Bus ${b}</div><div class="vf"><div class="vmeter"><i></i><u></u></div><input type="range" class="fader" min="-60" max="12" step="0.5" aria-label="Bus ${b} level"></div><span class="dbv"></span><button class="cb" data-a="mute">Mute</button></div>`).join('');
  bs.addEventListener('input', e => { const s = e.target.closest('.bstrip'); if (s && e.target.classList.contains('fader')) { S.buses[s.dataset.b].db = +e.target.value; changed(); } });
  bs.addEventListener('dblclick', e => { const s = e.target.closest('.bstrip'); if (s && e.target.classList.contains('fader')) { S.buses[s.dataset.b].db = 0; changed(); } });
  bs.addEventListener('click', e => { const s = e.target.closest('.bstrip'), b = e.target.closest('[data-a=mute]'); if (s && b) { const x = S.buses[s.dataset.b]; x.mute = !x.mute; changed(); } });
  $('#strips').addEventListener('input', e => {
    const s = e.target.closest('.strip'); if (!s || !e.target.classList.contains('fader')) return;
    const inp = getInput(s.dataset.id); if (inp) { inp.audio.db = +e.target.value; changed(); }
  });
  $('#strips').addEventListener('dblclick', e => {
    const s = e.target.closest('.strip'); if (!s || !e.target.classList.contains('fader')) return;
    const inp = getInput(s.dataset.id); if (inp) { inp.audio.db = 0; changed(); }
  });
  $('#strips').addEventListener('click', e => {
    const s = e.target.closest('.strip'); if (!s) return;
    const inp = getInput(s.dataset.id); if (!inp) return;
    const rb = e.target.closest('[data-bus]');
    if (rb) { const k = rb.dataset.bus, a = inp.audio; a.buses = a.buses.includes(k) ? a.buses.split(k).join('') : a.buses + k; changed(); return; }
    const b = e.target.closest('[data-a]'); if (!b) return;
    if (b.dataset.a === 'clip') { const h = holds.get(inp.id); if (h) h.clip = false; return; }
    if (b.dataset.a === 'fx') { editInput(inp, false, 'audio'); return; }
    if (b.dataset.a === 'solo') inp.audio.solo = !inp.audio.solo;
    if (b.dataset.a === 'mute') inp.audio.mute = !inp.audio.mute;
    if (b.dataset.a === 'afv') inp.audio.afv = !inp.audio.afv;
    changed();
  });
}
function refreshMixer(tl) {
  const list = S.inputs.filter(hasAudio);
  const sig = list.map(i => i.id).join('|');
  const host = $('#strips');
  if (sig !== stripSig) {
    stripSig = sig;
    host.innerHTML = list.length ? '' : '<div class="empty">Inputs with sound appear here: cameras with a mic, videos, screen shares with audio, mics and guests.</div>';
    stripRefs.clear();
    for (const inp of list) {
      const s = document.createElement('div'); s.className = 'strip'; s.dataset.id = inp.id;
      s.innerHTML = `<div class="sname"><span class="sn"></span> <span class="st"></span></div>
        <div class="vf">${SCALE}<div class="vmeter"><i></i><u></u></div><input type="range" class="fader" min="-60" max="12" step="0.5" aria-label="${esc(inp.name)} level"></div>
        <button class="dbv" data-a="clip" title="Fader level. Red: the sound was too loud. Click to clear."></button>
        <span class="sbtns"><button class="cb" data-a="mute">Mute</button><button class="cb" data-a="solo" title="Solo: hear only soloed inputs">Solo</button><button class="cb" data-a="afv" title="Audio follows video: heard only while the input is on air">AFV</button><button class="cb" data-a="fx" title="Effects and bus routing: EQ, compressor, gate, delay">FX</button></span>
        <div class="routes">${['M', ...BUSES].map(b => `<button class="rb" data-bus="${b}" title="${b === 'M' ? 'Send to master' : 'Send to bus ' + b}">${b}</button>`).join('')}</div>`;
      host.append(s);
      stripRefs.set(inp.id, { el: s, n: s.querySelector('.sn'), name: s.querySelector('.st'), mute: s.querySelector('[data-a=mute]'), solo: s.querySelector('[data-a=solo]'), fx: s.querySelector('[data-a=fx]'), afv: s.querySelector('[data-a=afv]'), meter: s.querySelector('.vmeter'), cover: s.querySelector('.vmeter i'), peak: s.querySelector('.vmeter u'), fader: s.querySelector('.fader'), db: s.querySelector('.dbv'), routes: [...s.querySelectorAll('[data-bus]')] });
    }
  }
  for (const inp of list) {
    const r = stripRefs.get(inp.id); if (!r) continue;
    r.n.textContent = inputNum(inp.id);
    r.name.textContent = inp.name; r.el.title = inp.name;
    r.el.classList.toggle('pgm', tl.pgm.has(inp.id));
    r.mute.className = 'cb' + (inp.audio.mute ? ' red' : '');
    r.afv.className = 'cb' + (inp.audio.afv ? ' white' : '');
    r.solo.className = 'cb' + (inp.audio.solo ? ' blue' : '');
    const a = inp.audio; r.fx.className = 'cb' + (a.eq.on || a.comp.on || a.gate.on || a.delay ? ' white' : '');
    r.routes.forEach(b => b.classList.toggle('on', inp.audio.buses.includes(b.dataset.bus)));
    if (document.activeElement !== r.fader) r.fader.value = inp.audio.db;
    r.db.textContent = fmtDb(inp.audio.db);
  }
  if (document.activeElement !== M.f) M.f.value = S.masterDb;
  M.db.textContent = fmtDb(S.masterDb);
  const lb = $('#mListen'); lb.className = 'cb' + (S.monitor ? ' green' : '');
  const ls = $('#mListenSrc'); if (ls.value !== (S.listen || 'M')) ls.value = S.listen || 'M';
  const used = new Set(); S.inputs.forEach(i => { for (const ch of i.audio.buses) used.add(ch); });
  $$('#busStrips .bstrip').forEach(el => {
    const b = el.dataset.b, x = S.buses[b];
    el.classList.toggle('hidden', !used.has(b) && x.db === 0 && !x.mute && S.listen !== b);
    const f = el.querySelector('.fader'); if (document.activeElement !== f) f.value = x.db;
    el.querySelector('.dbv').textContent = fmtDb(x.db);
    el.querySelector('[data-a=mute]').className = 'cb' + (x.mute ? ' red' : '');
  });
  const fb = $('#mFtbA'); fb.className = 'cb' + (S.ftbAudio ? ' white' : '');
}
export function updateMeters() {
  for (const [id, r] of stripRefs) {
    const ch = A.ch.get(id); const inp = getInput(id);
    const lv = ch ? ch.lv : 0;
    r.cover.style.height = (100 - lv * 100).toFixed(1) + '%'; hold(id, lv, r.peak, r.db);
    r.meter.classList.toggle('dim', !!inp && (inp.audio.mute || (inp.audio.afv && !tallyCache.pgm.has(id))));
  }
  $$('#busStrips .bstrip').forEach(el => { const x = A.bus.get(el.dataset.b); el.querySelector('.vmeter i').style.height = (100 - (x ? x.lv : 0) * 100).toFixed(1) + '%'; });
  for (const [id, r] of cardRefs) if (r.meter) { const ch = A.ch.get(id); r.meter.style.height = (100 - (ch ? ch.lv : 0) * 100).toFixed(1) + '%'; }
  const pv = A.ch.get(S.pvw); $('#vmL').style.width = (100 - (pv ? pv.lv : 0) * 100).toFixed(1) + '%';
  $('#pmL').style.width = (100 - A.masterLv[0] * 100).toFixed(1) + '%'; $('#pmR').style.width = (100 - A.masterLv[1] * 100).toFixed(1) + '%';
  if (M.l) { M.l.style.height = (100 - A.masterLv[0] * 100).toFixed(1) + '%'; M.r.style.height = (100 - A.masterLv[1] * 100).toFixed(1) + '%'; hold('mL', A.masterLv[0], M.pl, null); hold('mR', A.masterLv[1], M.pr, null); M.db.classList.toggle('clip', holds.get('mL').clip || holds.get('mR').clip); }
}

/* ====================================================================== */
/* refresh + per frame                                                     */
let tallyCache = { pgm: new Set(), pvw: new Set() };
export function refreshUI() {
  refreshDrawing();
  const tl = tally(); tallyCache = tl;
  refreshCards(tl);
  refreshMixer(tl);
  refreshControls();
  const pg = getInput(S.pgm), pv = getInput(S.pvw);
  $('#pgmName').textContent = pg ? pg.name : ''; $('#pgmNum').textContent = pg ? inputNum(pg.id) : '';
  const shown = S.next.bkgd ? pv : pg; $('#pvwNum').textContent = shown ? inputNum(shown.id) : '';
  $('#pvwName').textContent = S.next.bkgd ? (pv ? pv.name : '') : (pg ? pg.name + ' (overlay only)' : '');
  $('#osdTrans').textContent = `${STYLES[S.style]} ${S.rate.toFixed(2)}`;
  const oa = S.ovl.map((o, i) => (o.onAir ? i + 1 : 0)).filter(Boolean), ob = $('#osdOvl'); ob.hidden = !oa.length; ob.textContent = 'Overlay ' + oa.join(' ');
  $('#projName').textContent = S.project && S.project !== 'autosave' ? S.project : 'Untitled';
  $('#undoBtn').disabled = !canUndo(); $('#redoBtn').disabled = !canRedo(); $('#mvBtn').classList.toggle('on', !!out.externalOpen('multi'));
  $$('#quickBtns .qk').forEach((b, i) => { const q = S.quick[i]; b.textContent = STYLES[q.style]; b.title = `${STYLES[q.style]}, ${(+q.rate).toFixed(2)} s (F${i + 1}). Right-click to change it.`; });
  const lit = (el, cls, on) => { el.className = el.className.replace(/\s(red|green|amber|white|blue|blink)\b/g, '') + (on ? ' ' + cls : ''); };
  lit($('#midAuto'), 'blue', !!S.trans);
  lit($('#recBtn'), 'red', S.rec.state === 'live');
  lit($('#mcBtn'), 'red', out.multiOn());
  $('#saveBtn').title = S.project && S.project !== 'autosave' ? `Save "${S.project}" (Ctrl+S)` : 'Save this project (Ctrl+S)';
  lit($('#streamBtn'), S.stream.state === 'live' ? 'red' : 'amber', S.stream.state === 'live' || S.stream.state === 'starting');
  const aq = out.autoQuality(), aqb = $('#aqBtn'); lit(aqb, 'green', aq); aqb.setAttribute('aria-pressed', aq); aqb.title = aq ? 'Auto quality is on: the stream lowers its quality when the connection is slow. Click to keep the quality you chose.' : 'Auto quality is off: the stream keeps the quality you chose. Click to let it adapt to the connection.';
  lit($('#extBtn'), 'white', out.externalOpen('pgm') || out.externalOpen('multi') || out.externalOpen('vertical'));
  $('#osdRec').classList.toggle('hidden', S.rec.state !== 'live');
  $('#osdLive').classList.toggle('hidden', S.stream.state !== 'live');
  const srv = $('#chipServer');
  srv.textContent = NET.status === 'open' ? 'Server online' : NET.status === 'denied' ? 'Server refused' : 'Server offline';
  srv.className = 'chip ' + (NET.status === 'open' ? 'ok' : 'bad');
  $('#pwr').classList.toggle('on', NET.status === 'open');
  $('#chipRemote').textContent = `Remotes ${(S.clients.remote || 0) + (S.clients.tally || 0)}`;
  const swn = S.clients.switcher || 0, swc = $('#chipSwitcher');
  swc.textContent = swn ? `Switcher ${swn > 1 ? swn : 'linked'}` : 'No switcher';
  swc.className = 'chip ' + (swn ? 'ok' : '');
  $('#chipGuest').textContent = `Guests ${S.clients.guest || 0}`;
  $('#gesture').classList.toggle('hidden', !needsGesture());
  if (openRefresh) openRefresh();
}
let lastClock = '', fcount = 0;
let sys = null, warnedAt = 0;
async function pollSys() {
  try { const r = await fetch('/api/sys'); sys = r.ok ? await r.json() : null; } catch (e) { sys = null; }
  $('#projDirty').hidden = !unsaved(); sourceRate();
  if (out.recording()) diskWarning(false);
}
function diskWarning(starting) {
  if (!sys || sys.free == null || sys.free > (starting ? 5 : 2) || (!starting && Date.now() - warnedAt < 60000)) return;
  warnedAt = Date.now(); toast(starting ? `Only ${sys.free} GB is free for recordings. That may fill up during a long show.` : `The disk is almost full: ${sys.free} GB left. Stop the recording or free some space.`, 9000);
}
/* what the Preview source really delivers; the frame rate of a playing file is measured */
let measured = { id: null, n: 0, t: 0, fps: 0 };
function sourceRate() {
  const i = getInput(S.pvw), v = videoEl(i), now = performance.now(), n = v && v.getVideoPlaybackQuality ? v.getVideoPlaybackQuality().totalVideoFrames : 0;
  measured = { id: S.pvw, n, t: now, fps: v && !v.paused && measured.id === S.pvw && n > measured.n ? Math.round((n - measured.n) * 1000 / (now - measured.t)) : 0 };
  const info = $('#pvwInfo'); if (!i) { info.textContent = 'Nothing in Preview'; return; }
  const el = i.rt.el, w = el && (el.videoWidth || el.naturalWidth || el.width), h = el && (el.videoHeight || el.naturalHeight || el.height), live = ['camera', 'screen', 'guest', 'netstream', 'web'].includes(i.type);
  const st = i.rt.status ? `<span class="bad">${esc(i.rt.status)}</span>` : live ? (el ? '<span class="good">Connected</span>' : 'Not connected') : v ? (v.paused ? 'Paused' : 'Playing') : 'Ready';
  info.innerHTML = [TYPES[i.type], w && h ? `${w} × ${h}` : i.type.startsWith('audio') ? 'No picture' : `Drawn at ${S.W} × ${S.H}`, measured.fps ? measured.fps + ' fps' : '', st].filter(Boolean).join(' &nbsp; ');
}
const NA = 'N/A', gb = n => (n == null ? NA : (n >= 10 ? Math.round(n) : n.toFixed(1)) + ' GB');
let perf = { fps: 0, ms: 0 };
const outBusy = () => out.recording() || out.streaming() || S.stream.state === 'starting';
const lost = () => (out.ENG.users && Date.now() - out.ENG.at < 5000 ? out.ENG.lost : null);
const encoder = () => (!outBusy() ? 'Idle' : out.ENG.users ? 'Graphics chip' : 'Browser');
const rate = () => { const k = S.stream.state === 'live' && S.stream.stats && parseFloat(S.stream.stats.bitrate); return k ? (k / 1000).toFixed(1) + ' Mbps' : NA; };
/* [name, value, short name for the status line, state] */
function readings() {
  const y = sys || {}, g = y.gpu || {}, late = perf.fps && perf.fps < S.fps * 0.85, l = lost();
  return [
    ['Output', `${S.W} × ${S.H}, ${S.fps} fps`, '', ''], ['Frame rate', `${perf.fps} of ${S.fps} fps`, 'FPS', late ? 'warn' : ''], ['Render time', perf.ms.toFixed(1) + ' ms', 'Render', perf.ms > 1000 / S.fps ? 'warn' : ''],
    ['Pictures repeated or skipped', l == null ? NA : String(l), 'Dropped', l > S.fps * 2 ? 'warn' : ''], ['CPU, whole computer', y.cpu == null ? NA : y.cpu + '%', 'CPU', y.cpu > 90 ? 'warn' : ''], ['Graphics chip', g.use == null ? NA : g.use + '%', 'GPU', g.use > 92 ? 'warn' : ''],
    ['Graphics memory in use', gb(g.mem), 'GPU mem', ''], ['Memory in use', y.ram ? `${y.ram.used.toFixed(1)} of ${y.ram.total.toFixed(1)} GB` : NA, 'RAM', y.ram && y.ram.used / y.ram.total > 0.93 ? 'warn' : ''],
    ['Encoder', encoder(), 'Encoder', ''], ['Stream', rate(), 'Stream', ''], ['Disk writing', g.disk == null ? NA : g.disk.toFixed(1) + ' MB/s', '', ''], ['Free for recordings', gb(y.free), 'Free', y.free != null && y.free < 5 ? 'warn' : ''],
    ['Sound', A.ctx ? (A.ctx.state === 'running' ? 'Running' : 'Paused') + `, ${A.ctx.sampleRate / 1000} kHz` : NA, '', A.ctx && A.ctx.state !== 'running' ? 'warn' : ''], ['Sound buffer', A.ctx ? Math.round(((A.ctx.baseLatency || 0) + (A.ctx.outputLatency || 0)) * 1000) + ' ms' : NA, '', ''],
    ['Video engine', out.ENG.info && out.ENG.info.ok ? (out.ENG.bad ? 'Stopped' : 'Connected') : NA, 'Engine', out.ENG.bad ? 'bad' : ''], ['Server', NET.status === 'open' ? 'Connected' : 'Offline', '', NET.status === 'open' ? '' : 'bad']
  ];
}
function detailsDialog() {
  const d = dlg('perfDlg', 'wide'), y = () => sys || {};
  d.innerHTML = `<h2>Performance</h2><div class="lcd"><div class="dgrid" id="dgRows"></div>
    <p class="hint">N/A means this computer or this moment gives no reading. Pictures repeated or skipped are counted while the C++ engine records or streams.</p>
    <label class="lf">Pictures on this screen <select id="dgMode">${Object.entries(out.MODES).map(([k, v]) => opt(k, v[0], k === out.screenMode())).join('')}</select></label>
    <p class="hint">Performance refreshes the tiles and monitors less often, which helps slower computers. What viewers get doesn't change.</p></div><div class="row-end"><button class="k" id="dgClose">Close</button></div>`;
  $('#dgMode', d).addEventListener('change', e => out.setScreenMode(e.target.value)); $('#dgClose', d).addEventListener('click', () => d.close());
  let last = ''; openRefresh = () => {
    const g = y().gpu || {}, more = [['Processor', y().cpuName || NA], ['Graphics', (out.ENG.info && out.ENG.info.gpu) || g.name || NA], ['Encodes up to', out.ENG.info && out.ENG.info.ok ? (out.ENG.info.max === 2160 ? '4K' : out.ENG.info.max + ' lines') : NA], ['FFmpeg', NET.info && NET.info.ffmpeg ? 'Found' : NA]];
    const h = [...readings(), ...more].map(r => `<div class="${r[3] || ''}"><span>${esc(r[0])}</span><b>${esc(r[1])}</b></div>`).join(''); if (h !== last) { last = h; $('#dgRows', d).innerHTML = h; }
  };
  openRefresh(); d.showModal();
}
export function frameUI(fps, ms = 0) {
  frameControls(replayBuffered());
  if (++fcount % 4) return;
  const d = new Date();
  const c = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
  $('#pgmTc').textContent = `${c}:${String(Math.floor(d.getMilliseconds() * S.fps / 1000)).padStart(2, '0')}`;
  if (c !== lastClock) {
    lastClock = c; $('#clock').textContent = c; perf = { fps, ms };
    $('#chipFps').innerHTML = `<span><b>${S.H}p${S.fps}</b></span>` + readings().filter(r => r[2] && r[1] !== NA && !(r[2] === 'Encoder' && !outBusy())).map(r => `<span class="${r[3]}">${r[2]} <b>${esc(r[2] === 'FPS' ? String(fps) : r[2] === 'RAM' ? Math.round(sys.ram.used / sys.ram.total * 100) + '%' : r[1])}</b></span>`).join('');
    if (S.rec.state === 'live') { const s = fmtTime((Date.now() - S.rec.t0) / 1000, true); $('#osdRec').textContent = 'REC ' + s; $('#recBtn').textContent = 'Rec ' + s; }
    else $('#recBtn').textContent = 'Record';
    if (S.stream.state === 'live' || S.stream.state === 'starting') { const s = fmtTime((Date.now() - S.stream.t0) / 1000, true); $('#osdLive').textContent = 'LIVE ' + s; $('#streamBtn').textContent = (S.stream.state === 'live' ? 'Live ' : 'Connecting ') + s; }
    else $('#streamBtn').textContent = S.stream.state === 'error' ? 'Stream failed' : 'Stream';
  }
  for (const inp of S.inputs) {
    const r = cardRefs.get(inp.id); if (!r || !r.prog) continue;
    const v = videoEl(inp);
    const f = v && v.duration && isFinite(v.duration) ? v.currentTime / v.duration : 0;
    r.prog.style.width = (f * 100).toFixed(1) + '%';
    if (r.ptime) r.ptime.textContent = v && v.duration && isFinite(v.duration) ? '-' + fmtTime(v.duration - v.currentTime) : '';
  }
}

/* ====================================================================== */
/* dialogs                                                                 */
let openRefresh = null;
function dlg(id, cls = '') {
  let d = document.getElementById(id);
  if (!d) {
    d = document.createElement('dialog'); d.id = id;
    d.addEventListener('close', () => { if (d._onClose) d._onClose(); openRefresh = null; });
    $('#dialogs').append(d);
  }
  d.className = cls;
  d._onClose = null;
  return d;
}
const busOpts = cur => ['M', 'A', 'B', 'C', 'D', 'E', 'F', 'G'].map(b => `<option value="${b}"${(cur || 'M') === b ? ' selected' : ''}>${b === 'M' ? 'Master mix' : 'Bus ' + b}</option>`).join('');
const opt = (v, label, sel) => `<option value="${esc(v)}"${sel ? ' selected' : ''}>${esc(label)}</option>`;
const opts = (obj, cur) => Object.entries(obj).map(([k, v]) => opt(k, typeof v === 'string' ? v : v.label, k === cur)).join('');
const inputOpts = (cur, filter = () => true, none = 'None') => opt('', none, !cur) + S.inputs.filter(filter).map(i => opt(i.id, `${inputNum(i.id)}: ${i.name}`, i.id === cur)).join('');
async function mediaLibrary() { try { const r = await fetch('/api/media'); return r.ok ? r.json() : []; } catch (e) { return []; } }

/* ---------- add input ---------- */
export function addDialog(id = null) { replacing = id; const d = dlg('addDlg', 'xwide'); openAdd(d, H, editInput); if (id && getInput(id)) $('h2', d).textContent = `Replace input ${inputNum(id)}, ${getInput(id).name}`; }

/* ---------- input editor ---------- */
let editTab = 'src'; // the tab that was open last, so going from input to input stays on it
const sec = name => `<h3 class="ist">${name}</h3>`;
const tog = (id, on, label, hint = '') => `<label class="tg"><span>${label}${hint ? `<small>${hint}</small>` : ''}</span><input type="checkbox" role="switch" id="${id}" ${on ? 'checked' : ''}></label>`;
// slider with a number box. def: the neutral value (null: none), m: shown value = value * m
const rng = (label, attrs, def, unit, m) => `<div class="lf rng" data-def="${def ?? ''}" data-m="${m}"><span>${label}</span><input type="range" ${attrs} aria-label="${label}"><span class="unit"><input type="number" class="rv" aria-label="${label} value"><i>${unit}</i></span></div>`;
export async function editInput(inp, isNew, tab) {
  if (!inp) return;
  const d = dlg('inputDlg');
  const T = inp.title, t = inp.type;
  const [lib, devs] = await Promise.all([
    ['video', 'list', 'image', 'audiofile', 'photos'].includes(t) ? mediaLibrary() : [],
    ['camera', 'audio'].includes(t) ? listDevices() : { cams: [], mics: [] }
  ]);
  const libFor = kind => lib.filter(f => f.kind === kind);
  let typeHtml = '';
  const webRow = `<div class="lf">${t === 'list' ? 'Add from the web' : 'Or from the web'} <div class="webrow"><input type="text" id="fWeb" inputmode="url" placeholder="https://example.com/${t === 'audiofile' ? 'song.mp3' : 'clip.mp4'}" autocomplete="off" spellcheck="false" aria-label="Web address"><button type="button" class="lbtn" id="fWebGo">Use link</button><button type="button" class="lbtn" id="fWebCopy">Download</button></div></div>
        <p class="hint" id="fWebMsg" role="status">Use link plays it over the internet. Download saves it to the media folder first, which is safer for a live show.</p>`;
  switch (t) {
    case 'camera':
      typeHtml = `<label class="lf">Camera <select id="fCam">${opt('', 'Default camera', !inp.device)}${devs.cams.map(c => opt(c.id, c.label, c.id === inp.device)).join('')}</select></label>
        ${tog('fWithMic', inp.withMic, 'Include a microphone with this camera')}
        <label class="lf">Microphone <select id="fMic">${opt('', 'Default microphone', !inp.micDevice)}${devs.mics.map(c => opt(c.id, c.label, c.id === inp.micDevice)).join('')}</select></label>
        <div class="cols2"><label class="lf">Camera size <select id="fCamRes">${[['', 'Same as the output'], ['640x480', '640 x 480'], ['1280x720', '1280 x 720'], ['1920x1080', '1920 x 1080'], ['2560x1440', '2560 x 1440'], ['3840x2160', '3840 x 2160']].map(([v, l]) => opt(v, l, v === inp.camRes)).join('')}</select></label>
        <label class="lf">Camera rate <select id="fCamFps">${[[0, 'Same as the output'], [25, '25 fps'], [30, '30 fps'], [50, '50 fps'], [60, '60 fps']].map(([v, l]) => opt(v, l, v === inp.camFps)).join('')}</select></label></div>
        <p class="hint">The camera gives the closest size and rate it has. Device names appear after the browser has been given camera permission once.</p>`;
      break;
    case 'audio':
      typeHtml = `<label class="lf">Microphone <select id="fMic">${opt('', 'Default microphone', !inp.micDevice)}${devs.mics.map(c => opt(c.id, c.label, c.id === inp.micDevice)).join('')}</select></label>`;
      break;
    case 'screen':
      typeHtml = `<p class="hint">When you press ${isNew ? 'Add input' : 'Share again'}, the browser asks which screen, window or tab to share. Turn on its audio option to bring the sound into the mixer.</p>${isNew ? '' : '' + tog('fReshare', false, 'Share again', 'Pick a new screen or window when you press Apply.') + ''}`;
      break;
    case 'video':
      typeHtml = `<label class="lf">From media folder <select id="fLib">${opt('', inp.src ? '(keep current: ' + (inp.srcName || 'file') + ')' : 'Choose a video', true)}${libFor('video').map(f => opt(f.url, f.name)).join('')}</select></label>
        <label class="lf">Or upload <input type="file" id="fFile" accept="video/*"></label><p class="hint" id="fUp">Files you upload are copied into the TallyStudio/media folder so the project can reopen them.</p>
        ${webRow}
        ${sec('Playback')}${tog('fLoop', inp.loop, 'Loop')}${tog('fAuto', inp.autoplay, 'Play when it goes on air')}${tog('fRestart', inp.restart, 'Start from the beginning each time', 'Off: carries on from where it stopped.')}${tog('fStopOff', inp.stopOff, 'Stop when it leaves Program', 'Turn off to keep it running off air, for a looping background.')}`;
      break;
    case 'list': {
      const sel = new Set(inp.list.items.map(i => i.url));
      typeHtml = `<div class="lf">Videos <div class="libsel" id="fList">${libFor('video').map(f => `<label><input type="checkbox" value="${esc(f.url)}" data-name="${esc(f.name)}" ${sel.has(f.url) ? 'checked' : ''}> ${esc(f.name)}</label>`).join('') + inp.list.items.filter(i => isWeb(i.url)).map(i => `<label><input type="checkbox" value="${esc(i.url)}" data-name="${esc(i.name)}" checked> ${esc(i.name)} (web)</label>`).join('') || '<span class="hint">No videos in the media folder yet. Upload some below.</span>'}</div></div>
        <label class="lf">Upload more <input type="file" id="fFiles" accept="video/*" multiple></label><p class="hint" id="fUp">Videos play in the order shown (alphabetical). Uploads go into the media folder.</p>
        ${webRow}
        ${sec('Playback')}${tog('fLoopList', inp.list.loop, 'Loop the playlist')}${tog('fAuto', inp.autoplay, 'Play when it goes on air')}${tog('fStopOff', inp.stopOff, 'Stop when it leaves Program', 'Turn off to keep it running off air, for a looping background.')}`;
      break;
    }
    case 'web':
      typeHtml = `<label class="lf">Address <input type="text" id="fPage" inputmode="url" value="${esc(inp.url)}" placeholder="https://example.com" autocomplete="off" spellcheck="false"></label>
        <label class="lf">Page size <select id="fPageSize">${[['1280x720', '1280 x 720'], ['1920x1080', '1920 x 1080'], ['960x540', '960 x 540 (bigger text)'], ['1080x1920', '1080 x 1920 (upright)'], ['1080x1080', '1080 x 1080 (square)']].map(([v, l]) => opt(v, l, v === inp.webSize)).join('')}</select></label>
        <label class="lf">Zoom <select id="fPageZoom">${[0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3].map(v => opt(v, Math.round(v * 100) + '%', v === inp.webZoom)).join('')}</select></label>
        ${isNew ? '' : '<div class="lbtns"><button type="button" class="lbtn on" id="fPageUse">Click and type in the page</button><button type="button" class="lbtn" id="fPageBack">Back</button><button type="button" class="lbtn" id="fPageRe">Reload</button></div><p class="hint" id="fPageMsg" role="status">Opens the page in its own window, to sign in, press play or scroll. Viewers see what you do there if this input is on air. Close that window when you are done: the page keeps running.</p>'}
        <p class="hint">The page's sound goes to the mixer. Sign-ins are remembered on this computer. Only show pages and videos you have the right to broadcast.</p>`;
      break;
    case 'netstream':
      typeHtml = `<label class="lf">Stream address <input type="text" id="fUrl" value="${esc(inp.url)}" placeholder="srt://192.168.1.50:9000" autocomplete="off"></label>
        <div class="lf">Examples <div class="hint" style="font:400 12.5px/1.6 var(--mono)">srt://192.168.1.50:9000 (connect to a sender)<br>srt://0.0.0.0:9000?mode=listener (a sender connects to this computer)<br>rtsp://user:pass@192.168.1.60:554/stream1 (IP or PTZ camera)<br>rtmp://server/app/key · https://site/live.m3u8 · udp://0.0.0.0:5000</div></div>
        <p class="hint">FFmpeg on this computer opens the stream and passes it to the studio, with about a second of delay. It reconnects by itself if the stream drops. Each network input uses some CPU for decoding.</p>`;
      break;
    case 'audiofile':
      typeHtml = `<label class="lf">From media folder <select id="fLib">${opt('', inp.src ? '(keep current: ' + (inp.srcName || 'file') + ')' : 'Choose an audio file', true)}${libFor('audio').map(f => opt(f.url, f.name)).join('')}</select></label>
        <label class="lf">Or upload <input type="file" id="fFile" accept="audio/*"></label><p class="hint" id="fUp">MP3, WAV, AAC or OGG. Uploads go into the media folder.</p>
        ${webRow}
        ${sec('Playback')}${tog('fLoop', inp.loop, 'Loop')}${tog('fAuto', inp.autoplay, 'Play when it goes on air')}${tog('fStopOff', inp.stopOff, 'Stop when it leaves Program', 'Turn off to keep it running off air, for a looping background.')}`;
      break;
    case 'image':
      typeHtml = `<label class="lf">From media folder <select id="fLib">${opt('', inp.src ? '(keep current: ' + (inp.srcName || 'image') + ')' : 'Choose an image', true)}${libFor('image').map(f => opt(f.url, f.name)).join('')}</select></label>
        <label class="lf">Or upload <input type="file" id="fFile" accept="image/*"></label><p class="hint" id="fUp">PNG and WebP keep transparency, so logos work as overlays.</p>`;
      break;
    case 'photos': {
      const s = inp.show;
      typeHtml = `<div class="lf top">Photos <div class="plist" id="fShots"></div></div>
        <div class="lbtns"><label class="lbtn on filebtn">Upload photos<input type="file" id="fShotUp" accept="image/*" multiple></label><button type="button" class="lbtn" id="fShotMix">Shuffle the order</button><button type="button" class="lbtn" id="fShotNone">Remove all</button></div>
        <p class="hint" id="fUp" role="status">Uploads are copied into the media folder, so the project can open them again.</p>
        <label class="lf">Add from media folder <select id="fShotLib">${opt('', 'Choose a photo', true)}${libFor('image').map(f => opt(f.url, f.name)).join('')}</select></label>
        <div class="cols2"><label class="lf">Seconds each <input type="number" id="fEvery" min="1" max="600" step="1" value="${s.every}"></label>
        <label class="lf">Crossfade <select id="fFade">${[[0, 'None (cut)'], [0.5, '0.5 s'], [1, '1 s'], [2, '2 s'], [3, '3 s']].map(([v, l]) => opt(v, l, v === s.fade)).join('')}</select></label>
        <label class="lf">Fit <select id="fFit">${opt('cover', 'Fill the frame', s.fit === 'cover')}${opt('contain', 'Show the whole photo', s.fit !== 'cover')}</select></label>
        <label class="lf">Background <input type="color" id="fBg" value="${esc(inp.bg)}"></label></div>
        <div class="cols2">${tog('fMotion', s.motion, 'Slow zoom')}${tog('fShowLoop', s.loop, 'Start again after the last photo')}
        ${tog('fFromStart', s.fromStart, 'Start from the first photo when taken on air')}${tog('fStopOff', inp.stopOff, 'Stop when it leaves Program', 'Turn off to keep it running off air, for a looping background.')}</div>`;
      break;
    }
    case 'delay': {
      const v = inp.delay;
      typeHtml = `<label class="lf">Show <select id="fDSrc">${opt('pgm', 'Program', v.source === 'pgm')}${S.inputs.filter(i => i.id !== inp.id && !['delay', 'audio', 'audiofile'].includes(i.type)).map(i => opt(i.id, `${inputNum(i.id)}: ${i.name}`, i.id === v.source)).join('')}</select></label>
        <label class="lf">Delay (seconds) <input type="number" id="fDSec" min="0.5" max="${MAX_DELAY}" step="0.5" value="${v.sec}"></label>
        ${tog('fDSnd', v.sound, 'Delay the input\'s sound too')}
        <p class="hint">The picture appears once the delay has filled. Program is delayed without sound, because its own sound would come back into the mix. Changing the source or the output size starts the delay again.</p>`;
      break;
    }
    case 'color': case 'clock':
      typeHtml = `<label class="lf">Colour <input type="color" id="fColor" value="${esc(inp.color)}"></label>`;
      break;
    case 'scene': {
      typeHtml = `<label class="lf">Layout <select id="fLayout">${opts(LAYOUTS, inp.layout)}</select></label>
        ${Array.from({ length: Math.max(4, inp.layers.length) }, (_, k) => k).map(k => `<label class="lf">Layer ${k + 1} <select data-layer="${k}">${inputOpts(inp.layers[k], i => i.id !== inp.id)}</select></label>`).join('')}
        <label class="lf">Background <input type="color" id="fBg" value="${esc(inp.bg)}"></label>
        <p class="hint">Layer 1 is at the back. "Stacked full frame" layers inputs on top of each other, for example a camera with a title over it.</p>`;
      break;
    }
    case 'gt': {
      const f = titleFields(inp), pics = f.pics.length ? await mediaPics() : [];
      typeHtml = `<p class="hint">${inp.gt.dir ? esc(inp.gt.dir) + ', ' : ''}${esc(inp.gt.file)}</p>${sec('Texts')}${f.texts.map((x, k) => `<label class="lf">${esc(x.name)} ${x.long ? `<textarea data-gt="${k}" rows="2">${esc(x.value)}</textarea>` : `<input type="text" data-gt="${k}" value="${esc(x.value)}">`}</label>`).join('') || '<p class="hint">This title has no texts to change.</p>'}
        ${f.time ? `${sec('Time')}<label class="lf">Shows <select id="fGtCount">${opt('', 'The time of day', !inp.gt.count)}${opt('1', 'A countdown', inp.gt.count)}</select></label><label class="lf">Countdown from <input type="text" id="fGtDur" value="${Math.floor(inp.gt.cd.dur / 60)}:${String(inp.gt.cd.dur % 60).padStart(2, '0')}" placeholder="5:00"></label>` : ''}
        ${f.pics.length ? `${sec('Pictures')}${f.pics.map((x, k) => `<label class="lf">${esc(x.name)} <select data-gi="${k}">${opt('', 'The title\'s own picture', !x.url)}${pics.concat(x.url && !pics.some(p => p.url === x.url) ? [{ url: x.url, name: x.url.split('/').pop() }] : []).map(p => opt(p.url, p.name, p.url === x.url)).join('')}</select></label>`).join('')}<p class="hint">To use a new picture, add it with Add input, Image first. The title's own picture can be an example such as "Your image", so choose yours before it goes on air.</p>` : ''}
        ${sec('Animation')}<div class="lbtns"><button type="button" class="lbtn" id="fGtPlay">Play the entrance again</button></div><p class="hint">Put the title in an overlay to use its own entrance and exit. You see them on program only. Previews always show it in place.</p>`;
      break;
    }
    case 'vset': {
      const ls = setLayers(inp).map((l, k) => [l, k]).filter(([l]) => l.dyn).sort((a, b) => b[0].holder - a[0].holder), v = inp.vs;
      typeHtml = `${sec('Camera shot')}<div class="lbtns" id="fSets" role="group" aria-label="Camera shot">${v.shots.map((s, k) => `<button type="button" class="lbtn" data-shot="${k}">${esc(shotName(s.name))}</button>`).join('')}</div>
        ${rng('Zoom', 'id="fShZ" min="0.5" max="6" step="0.01"', 1, '%', 100)}${rng('Left and right', 'id="fShX" min="-3" max="3" step="0.005"', 0, '', 100)}${rng('Up and down', 'id="fShY" min="-3" max="3" step="0.005"', 0, '', 100)}
        ${sec('What goes where')}<p class="hint">The set's own pictures of people and numbers only show you the places. They never go on air.</p>
        ${ls.map(([l, k]) => `<label class="lf">${esc(l.name)} <select data-vl="${k}">${inputOpts(l.input, i => i.id !== inp.id, l.holder ? 'Empty' : 'The set\'s own picture')}</select></label>`).join('')}
        ${sec('Fine-tune a place')}<label class="lf">Place <select id="fPl">${ls.map(([l, k]) => opt(k, l.name, /talent/i.test(l.name))).join('')}</select></label>
        ${rng('Size', 'id="fPlS" min="0.2" max="3" step="0.01"', 1, '%', 100)}${rng('Left and right', 'id="fPlX" min="-1" max="1" step="0.002"', 0, '', 100)}${rng('Up and down', 'id="fPlY" min="-1" max="1" step="0.002"', 0, '', 100)}
        <p class="hint">To cut a person out of a green screen, open the settings of their camera and turn on Chroma key.</p>`;
      break;
    }
    case 'guest': {
      const ip = (NET.info && NET.info.ips[0]) || 'this-computer-ip';
      const url = NET.info && NET.info.httpsPort ? `https://${ip}:${NET.info.httpsPort}/guest/` : `http://localhost:${location.port}/guest/`;
      typeHtml = `<p class="hint">Send the guest this link. They join with their camera and microphone, and hear program audio without their own voice (mix-minus).</p>
        <div class="urlrow"><code>${esc(url)}</code><button type="button" class="lbtn" data-copy="${esc(url)}">Copy</button></div>
        <p class="hint">${inp.rt.guestId ? 'A guest is connected to this input.' : 'No guest connected yet. The first guest to join fills a free guest input.'}</p>
        ${inp.rt.guestId ? '<div class="lbtns"><button type="button" class="lbtn danger" id="fKick">Disconnect guest</button></div>' : ''}`;
      break;
    }
    case 'replay': {
      const r = S.replay;
      typeHtml = `<label class="lf">Buffer length <select id="fRSec">${[...new Set([10, 15, 30, 60, 120, r.sec])].sort((a, b) => a - b).map(s => opt(s, s + ' seconds', s === r.sec)).join('')}</select></label>
        ${[0, 1, 2, 3].map(a => `<label class="lf">Angle ${'ABCD'[a]} <select data-angle="${a}">${a ? opt('', 'Off', !r.sources[a]) : ''}${opt('pgm', 'Program output', r.sources[a] === 'pgm')}${S.inputs.filter(i => i.type !== 'replay').map(i => opt(i.id, `${inputNum(i.id)}: ${i.name}`, i.id === r.sources[a])).join('')}</select></label>`).join('')}
        <p class="hint">Records up to four angles at once. Pick your cameras rather than Program to be able to choose the best angle afterwards.</p>
        <label class="lf">Picture <select id="fRSize">${opt(0, 'Automatic', !r.size)}${SIZES.map(h => opt(h, h + 'p', h === r.size)).join('')}</select></label>
        <p class="hint" id="fRNow"></p>
        <label class="lf">Sound <select id="fRSound">${opt('angle', 'From angle A', r.sound === 'angle')}${opt('pgm', 'Program sound', r.sound === 'pgm')}${opt('off', 'No sound', r.sound === 'off')}</select></label>
        ${tog('fRSlow', r.slowSound, 'Keep the sound in slow motion', 'It is slowed down too, so it sounds lower.')}
        ${tog('fRSign', r.badge !== false, 'Show the REPLAY sign on the picture')}
        ${tog('fRTake', r.autoTake, 'Take the replay to program when it plays')}
        ${tog('fRRet', r.autoReturn, 'Go back to the previous input when the clip ends')}
        <p class="hint">Use Mark then a speed in the Instant replay block (or on the Tally Switcher). In and Out save an event, which stays with the project. More angles and a larger picture ask more of the computer.</p>`;
      break;
    }
    case 'title':
      typeHtml = `<label class="lf">Template <select id="fTpl">${opts(TITLE_TEMPLATES, T.template)}</select></label>
        <div data-tpl="lower"><label class="lf">Name <input type="text" data-t="name" maxlength="60"></label><label class="lf">Title <input type="text" data-t="title" maxlength="80"></label></div>
        <div data-tpl="ticker"><label class="lf">Label <input type="text" data-t="label" maxlength="20"></label><label class="lf">Text <textarea data-t="text" maxlength="600"></textarea></label><label class="lf">Speed <input type="range" data-t="speed" data-num min="30" max="400" step="10"></label></div>
        <div data-tpl="score"><div class="cols2"><label class="lf">Team A <input type="text" data-t="teamA" maxlength="12"></label><label class="lf">Team B <input type="text" data-t="teamB" maxlength="12"></label>
          <label class="lf">Score A <input type="number" data-t="scoreA" data-num min="0"></label><label class="lf">Score B <input type="number" data-t="scoreB" data-num min="0"></label>
          <label class="lf">Colour A <input type="color" data-t="colorA"></label><label class="lf">Colour B <input type="color" data-t="colorB"></label></div>
          <label class="lf">Period <input type="text" data-t="period" maxlength="10"></label></div>
        <div data-tpl="countdown"><label class="lf">Label <input type="text" data-t="cdLabel" maxlength="40"></label></div>
        <p class="hint" data-tpl="score">On the scoreboard the timer shows in place of the period while it runs.</p>
        <div data-tpl="canvas"><p class="hint">A free design: place text, boxes, pictures, clocks and timers anywhere on the canvas.</p></div>
        <div id="fPics"></div>
        <div id="fLive"></div>
        <div data-tpl="headline"><label class="lf">Headline <input type="text" data-t="headline" maxlength="60"></label><label class="lf">Subtext <input type="text" data-t="sub" maxlength="90"></label></div>
        <label class="lf">Accent <input type="color" data-t="accent"></label>
        ${tog('fBgOn', T.bg, 'Solid background (off = transparent, for overlays)')}
        <label class="lf" id="fBgRow">Background <input type="color" id="fTBg" value="${esc(T.bg || '#0c1216')}"></label>`;
      break;
  }
  const pic = PIC_TYPES.includes(t) ? `${sec('Position')}
      ${rng('Zoom', `id="fZoom" min="0.1" max="5" step="0.01" value="${inp.zoom}"`, 1, '%', 100)}
      ${rng('Left / right', `id="fPanX" min="-1.5" max="1.5" step="0.01" value="${inp.panX}"`, 0, '%', 100)}
      ${rng('Up / down', `id="fPanY" min="-1.5" max="1.5" step="0.01" value="${inp.panY}"`, 0, '%', 100)}
      ${sec('Crop')}
      ${[['l', 'Left'], ['r', 'Right'], ['t', 'Top'], ['b', 'Bottom']].map(([k, l]) => rng(l, `data-crop="${k}" min="0" max="0.45" step="0.005" value="${inp.crop[k]}"`, 0, '%', 100)).join('')}
      ${sec('Orientation')}
      <div class="lf">Rotate <div class="seg" id="fRot">${[0, 90, 180, 270].map(v => `<button type="button" data-rot="${v}">${v}°</button>`).join('')}</div></div>
      ${tog('fFlipH', inp.flipH, 'Mirror', 'Swaps left and right.')}${tog('fFlipV', inp.flipV, 'Flip', 'Turns the picture upside down.')}
      <div class="lbtns"><button type="button" class="lbtn" id="fPicReset">Reset picture</button></div>` : '';
  const cc = PIC_TYPES.includes(t) ? `${tog('fCc', inp.cc.on, 'Colour correction', 'Match cameras to each other, or fix a dull or tinted picture.')}
      <div id="fCcBox" class="fxbox">${[['bright', 'Brightness'], ['contrast', 'Contrast'], ['sat', 'Saturation'], ['hue', 'Hue'], ['temp', 'Cool / warm']].map(([k, l]) => rng(l, `data-cc="${k}" min="-1" max="1" step="0.01" value="${inp.cc[k]}"`, 0, '', 100)).join('')}
      <div class="lbtns"><button type="button" class="lbtn" id="fCcReset">Reset colour</button><button type="button" class="lbtn" id="fScopes" title="Closes this window and shows the waveform and vectorscope">Open scopes</button></div></div>` : '';
  const pz = inp.ptz;
  const ptzSec = ['camera', 'netstream'].includes(t) ? `${tog('fPtz', pz.on, 'Control this camera', 'For PTZ cameras that use VISCA over IP.')}
      <div id="fPtzBox" class="fxbox"><label class="lf">Camera IP <input type="text" id="fPtzHost" value="${esc(pz.host)}" placeholder="192.168.1.80"></label>
      <label class="lf">Protocol <select id="fPtzProto">${opt('sony', 'VISCA over IP (Sony, UDP 52381)', pz.proto === 'sony')}${opt('udp', 'VISCA UDP (PTZOptics, 1259)', pz.proto === 'udp')}${opt('tcp', 'VISCA TCP (PTZOptics, 5678)', pz.proto === 'tcp')}</select></label>
      <label class="lf">Port <input type="number" id="fPtzPort" value="${pz.port || ''}" placeholder="default"></label>
      <label class="lf">Preset on preview <select id="fPtzPre">${opt(0, 'None', !pz.previewPreset)}${Array.from({ length: 8 }, (_, k) => opt(k + 1, 'Preset ' + (k + 1), pz.previewPreset === k + 1)).join('')}</select></label>
      <p class="hint">The camera moves to this preset when the input goes to preview, so you can duplicate the input once per shot.</p>
      <div class="lbtns"><button type="button" class="lbtn" id="fPtzPad">Open PTZ controls</button></div></div>` : '';
  const ck = inp.chroma;
  const chroma = PIC_TYPES.includes(t) || t === 'scene' ? `${tog('fCk', ck.on, 'Chroma key', 'Makes a green or blue screen see-through.')}
      <div id="fCkBox" class="fxbox"><div class="lf">Key colour <div class="lbtns"><input type="color" id="fCkColor" value="${esc(ck.key)}" aria-label="Key colour"><button type="button" class="lbtn" data-ck="#00b140">Green screen</button><button type="button" class="lbtn" data-ck="#0047bb">Blue screen</button></div></div>
      ${rng('Similarity', `id="fCkSim" min="0" max="1" step="0.01" value="${ck.sim}"`, 0.38, '%', 100)}
      ${rng('Softness', `id="fCkSoft" min="0" max="1" step="0.01" value="${ck.soft}"`, 0.12, '%', 100)}
      ${rng('Spill removal', `id="fCkSpill" min="0" max="1" step="0.01" value="${ck.spill}"`, 0.6, '%', 100)}
      <p class="hint">Raise Similarity until the screen is gone, then add Softness to clean up the edges. Spill removal takes green or blue off skin and hair.</p></div>` : '';
  const au = inp.audio;
  const audio = AV_TYPES.includes(t) ? `${sec('Level')}
      ${rng('Volume', `id="fDb" min="-60" max="12" step="0.5" value="${au.db}"`, 0, 'dB', 1)}
      ${rng('Balance', `id="fBal" min="-1" max="1" step="0.05" value="${au.bal}"`, 0, '', 100)}
      ${tog('fMute', au.mute, 'Mute')}${tog('fAfv', au.afv, 'Audio follows video', 'Heard only while this input is on air.')}
      ${sec('Routing')}
      <div class="lf">Send to <div class="seg">${['M', ...BUSES].map(b => `<button type="button" class="${au.buses.includes(b) ? 'on' : ''}" aria-pressed="${au.buses.includes(b)}" data-bus="${b}" title="${b === 'M' ? 'Master' : 'Bus ' + b}">${b === 'M' ? 'Master' : b}</button>`).join('')}</div></div>
      <label class="lf">Delay <span class="unit"><input type="number" id="fDelay" min="0" max="1000" step="10" value="${au.delay}"> ms</span></label>
      <p class="hint">A to G are separate mixes you can listen to, record or stream. Use Delay when the sound is ahead of the picture.</p>
      ${sec('Processing')}
      ${tog('fEq', au.eq.on, 'Equaliser')}
      <div id="fEqBox" class="fxbox">${[['low', 'Low, 120 Hz'], ['mid', 'Mid, 1.2 kHz'], ['high', 'High, 7 kHz']].map(([k, l]) => rng(l, `data-eq="${k}" min="-15" max="15" step="0.5" value="${au.eq[k]}"`, 0, 'dB', 1)).join('')}</div>
      ${tog('fComp', au.comp.on, 'Compressor', 'Evens out loud and quiet speech.')}
      <div id="fCompBox" class="fxbox">${rng('Threshold', `id="fCompT" min="-60" max="0" step="1" value="${au.comp.threshold}"`, null, 'dB', 1)}${rng('Ratio', `id="fCompR" min="1" max="20" step="0.5" value="${au.comp.ratio}"`, null, ': 1', 1)}</div>
      ${tog('fGate', au.gate.on, 'Noise gate', 'Silences the input when nobody is speaking.')}
      <div id="fGateBox" class="fxbox">${rng('Threshold', `id="fGateT" min="-80" max="-10" step="1" value="${au.gate.threshold}"`, null, 'dB', 1)}</div>` : '';
  const autoSec = `${sec('GO button')}
      <p class="hint">What GO on this tile does. Leave it empty to preview this input and run the transition.</p>
      <textarea id="fGo" class="code" rows="4" placeholder="OverlayInput1In Input=4&#10;Wait 2000&#10;OverlayInput1Out" aria-label="GO actions" spellcheck="false">${esc(inp.go || '')}</textarea>
      ${sec('Triggers')}
      <p class="hint">Run actions by themselves when something happens to this input.</p>
      <div id="fTrig"></div>
      <div class="lbtns"><button type="button" class="lbtn" id="fTrigAdd">Add trigger</button></div>
      <p class="hint">One function per line, as in the HTTP API. {input} means this input. Help lists every function.</p>`;

  // tabs: [key, name, content, is it in use]
  const SRC = { title: 'Title', scene: 'Layers', vset: 'Set', gt: 'Title', photos: 'Photos', delay: 'Delay', replay: 'Replay', guest: 'Guest', color: 'Colour', clock: 'Clock', list: 'Playlist' };
  const moved = () => inp.zoom !== 1 || inp.panX || inp.panY || inp.rot || inp.flipH || inp.flipV || inp.crop.l || inp.crop.r || inp.crop.t || inp.crop.b;
  const tabs = [
    ['src', SRC[t] || 'Source', typeHtml, null], ['pic', 'Picture', pic, moved], ['cc', 'Colour correction', cc, () => inp.cc.on], ['key', 'Chroma key', chroma, () => inp.chroma.on],
    ['audio', 'Audio', audio, () => inp.audio.eq.on || inp.audio.comp.on || inp.audio.gate.on || inp.audio.delay > 0], ['ptz', 'PTZ camera', ptzSec, () => inp.ptz.on], ['auto', 'Automation', autoSec, () => inp.go || (inp.triggers || []).length]
  ].filter(x => x[2]);
  const media = ['video', 'list', 'audiofile'].includes(t), loads = ['camera', 'audio', 'video', 'list', 'image', 'audiofile', 'netstream', 'screen', 'web'].includes(t);

  d.innerHTML = `<form method="dialog" novalidate>
    <header class="ih">${isNew ? '' : `<span class="mnum">${inputNum(inp.id)}</span>`}<h2>${isNew ? 'Add ' : ''}${esc(TYPES[t])}</h2>
      <input type="text" id="fName" maxlength="24" value="${esc(inp.name)}" aria-label="Input name" title="Input name"><span class="iair" id="fAir" role="status"></span>
      <button type="button" class="ix" id="fX" aria-label="Close">✕</button></header>
    <nav class="inav" role="tablist" aria-label="Settings" aria-orientation="vertical">${tabs.map(x => `<button type="button" role="tab" id="tab-${x[0]}" aria-controls="pane-${x[0]}" data-tab="${x[0]}">${x[1]}<i title="In use"></i></button>`).join('')}</nav>
    <div class="ipanes">${tabs.map(x => `<section class="ipane" role="tabpanel" id="pane-${x[0]}" aria-labelledby="tab-${x[0]}">${x[2]}</section>`).join('')}</div>
    <aside class="iview" aria-label="This input">
      <canvas id="fView" width="640" height="360"></canvas>
      ${media ? `<div class="itrans"><button type="button" id="fvPlay" aria-label="Play or pause"></button><button type="button" id="fvRe" title="Back to the start" aria-label="Back to the start">&#8634;</button><input type="range" id="fvPos" min="0" max="1000" value="0" aria-label="Position"><output id="fvTime"></output></div>` : ''}
      ${AV_TYPES.includes(t) ? '<div class="imeter" title="Sound level"><i></i></div>' : ''}
      <dl id="fInfo"></dl>
      ${!isNew && canEdit(inp) ? '<button type="button" class="lbtn" id="fCanvas">Edit on the canvas</button>' : ''}
    </aside>
    <footer class="ifoot">
      ${isNew ? '' : '<button type="button" class="k" id="fDel">Delete</button><button type="button" class="k" id="fDup">Duplicate</button>'}
      <p class="err" id="fErr" role="alert"></p><p class="hint">${isNew ? '' : loads ? 'Changes show straight away. A new source loads when you press Apply.' : 'Changes show straight away.'}</p>
      <button type="button" class="k" id="fCancel">${isNew ? 'Cancel' : 'Close'}</button>
      <button type="submit" class="k green" id="fApply">${isNew ? 'Add input' : 'Apply'}</button>
    </footer></form>`;
  // tabs
  const showTab = (k, focus) => {
    if (!tabs.some(x => x[0] === k)) k = tabs[0][0];
    editTab = k;
    d.querySelectorAll('[data-tab]').forEach(b => { const on = b.dataset.tab === k; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; if (on && focus) b.focus(); });
    d.querySelectorAll('.ipane').forEach(p => p.classList.toggle('hidden', p.id !== 'pane-' + k));
  };
  $('.inav', d).addEventListener('click', e2 => { const b = e2.target.closest('[data-tab]'); if (b) showTab(b.dataset.tab); });
  $('.inav', d).addEventListener('keydown', e2 => { const n = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e2.key]; if (!n) return; e2.preventDefault(); showTab(tabs[(tabs.findIndex(x => x[0] === editTab) + n + tabs.length) % tabs.length][0], true); });
  showTab(isNew ? 'src' : tab || editTab);
  $('#fX', d).addEventListener('click', () => d.close());
  // a slider and its number box drive each other; the slider's own handler does the work
  const ranges = [...d.querySelectorAll('.rng')].map(row => {
    const el = $('input[type=range]', row), num = $('.rv', row), m = +row.dataset.m, def = row.dataset.def;
    const dec = Math.max(0, Math.ceil(-Math.log10(+el.step * m) - 1e-9));
    num.min = +(el.min * m).toFixed(dec); num.max = +(el.max * m).toFixed(dec); num.step = +(el.step * m).toFixed(dec);
    num.addEventListener('change', () => { if (num.value !== '') el.value = num.value / m; el.dispatchEvent(new Event('input', { bubbles: true })); num.value = (el.value * m).toFixed(dec); });
    num.addEventListener('keydown', e2 => { if (e2.key === 'Enter') { e2.preventDefault(); num.blur(); } });
    if (def !== '') { row.title = 'Double-click the slider to reset it'; el.addEventListener('dblclick', () => { el.value = def; el.dispatchEvent(new Event('input', { bubbles: true })); }); }
    let last = null;
    return () => {
      if (el.value === last) return; last = el.value;
      if (document.activeElement !== num) num.value = (el.value * m).toFixed(dec);
      const pc = v => (v - el.min) / (el.max - el.min) * 100, a = pc(el.value), b = def === '' ? 0 : pc(def);
      el.style.setProperty('--a', Math.min(a, b) + '%'); el.style.setProperty('--b', Math.max(a, b) + '%');
    };
  });
  // the picture, transport and state on the right, while the window is open
  const view = $('#fView', d), vx = view.getContext('2d', { alpha: false }), pos = $('#fvPos', d);
  let dragPos = false, next = 0;
  if (media) {
    $('#fvPlay', d).addEventListener('click', () => togglePlay(inp)); $('#fvRe', d).addEventListener('click', () => restart(inp));
    pos.addEventListener('input', () => { dragPos = true; seek(inp, pos.value / 1000); }); pos.addEventListener('change', () => { dragPos = false; });
  }
  const frame = now => {
    if (!d.open || !view.isConnected) return;
    requestAnimationFrame(frame);
    if (now < next) return;
    try { renderThumb(vx, inp, Date.now()); } catch (e2) { }
    const cost = performance.now() - now; next = now + clamp(cost * 8, 40, 1000); // never more than a small share of the time: the show comes first
    ranges.forEach(f => f());
    d.querySelectorAll('[data-rot]').forEach(b => { const on = +b.dataset.rot === (inp.rot || 0); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    tabs.forEach(x => $('#tab-' + x[0], d).classList.toggle('used', !!(x[3] && x[3]())));
    const v = videoEl(inp), dur = v && isFinite(v.duration) ? v.duration || 0 : 0;
    if (media) {
      const pb = $('#fvPlay', d), on = !!v && !v.paused; if (pb.dataset.on !== String(on)) { pb.dataset.on = on; pb.innerHTML = on ? '&#10073;&#10073;' : '&#9654;'; pb.classList.toggle('on', on); }
      if (!dragPos) pos.value = dur ? v.currentTime / dur * 1000 : 0;
      $('#fvTime', d).textContent = `${fmtTime(v ? v.currentTime : 0)} / ${fmtTime(dur)}`;
    }
    const mt = $('.imeter i', d); if (mt) { const ch = A.ch.get(inp.id); mt.style.width = (100 - (ch ? ch.lv : 0) * 100).toFixed(1) + '%'; }
    const air = isNew ? '' : tallyCache.pgm.has(inp.id) ? 'pgm' : tallyCache.pvw.has(inp.id) ? 'pvw' : 'off', at = $('#fAir', d);
    if (at.dataset.s !== air) { at.dataset.s = air; at.textContent = { pgm: 'On air: viewers see your changes', pvw: 'In Preview', off: 'Off air' }[air] || ''; d.dataset.air = air; }
    const m2 = inp.rt.el, w = m2 && (m2.videoWidth || m2.naturalWidth), h = m2 && (m2.videoHeight || m2.naturalHeight);
    const info = [inp.srcName && ['File', inp.srcName], w && ['Size', `${w} × ${h}`], inp.rt.status && ['Status', inp.rt.status]].filter(Boolean).map(([k, x]) => `<dt>${k}</dt><dd>${esc(x)}</dd>`).join(''), dl = $('#fInfo', d);
    if (dl._h !== info) { dl._h = info; dl.innerHTML = info; }
  };

  const up = $('#fUp', d), err = $('#fErr', d), applyBtn = $('#fApply', d);
  const live = (sel, fn, ev = 'input') => { const el = $(sel, d); if (el) el.addEventListener(ev, () => { fn(el); changed(); }); return el; };
  live('#fName', el => { inp.name = el.value.trim().slice(0, 24) || inp.name; });
  live('#fColor', el => { inp.color = el.value; });
  live('#fBg', el => { inp.bg = el.value; });
  live('#fLayout', el => {
    if (el.value === 'custom' && inp.layout !== 'custom') inp.rects = inp.layers.map((_, k) => { const r = LAYOUTS[inp.layout].rects[k]; return r ? [...r, 1] : [0.25, 0.25, 0.5, 0.5, 1]; });
    inp.layout = el.value;
  }, 'change');
  live('#fCanvas', () => { d.close(); openCanvas(inp.id); }, 'click');
  d.querySelectorAll('[data-layer]').forEach(s => s.addEventListener('change', () => {
    const arr = [...d.querySelectorAll('[data-layer]')].map(x => x.value || null);
    // a custom layout keeps each layer's own place when another one is removed
    if (inp.layout === 'custom') inp.rects = arr.map((v, k) => (v ? inp.rects[k] || [0.25, 0.25, 0.5, 0.5, 1] : null)).filter(Boolean);
    inp.layers = arr.filter(Boolean); changed();
  }));
  // vMix title
  if (t === 'gt') {
    const f = titleFields(inp);
    d.querySelectorAll('[data-gt]').forEach(el => el.addEventListener('change', () => { setTitleText(inp, '#' + el.dataset.gt, el.value); changed(); }));
    d.querySelectorAll('[data-gi]').forEach(el => el.addEventListener('change', () => { const n = f.pics[el.dataset.gi].name; if (el.value) inp.gt.img[n] = el.value; else delete inp.gt.img[n]; changed(); }));
    const c = $('#fGtCount', d), u = $('#fGtDur', d);
    if (c) { c.addEventListener('change', () => { inp.gt.count = !!c.value; changed(); }); u.addEventListener('change', () => { const s = parseTime(u.value); if (s) { cdSet(inp.gt.cd, s); inp.gt.count = true; c.value = '1'; changed(); } else toast('Type a time such as 5:00.'); }); }
    $('#fGtPlay', d).addEventListener('click', () => { if (!titleIn(inp)) toast('This title has no entrance of its own.'); });
  }
  // virtual set
  if (t === 'vset') {
    const v = inp.vs, sh = () => v.shots[v.shot], place = () => v.layers[$('#fPl', d).value] || null, put = (sel, x) => { const el = $(sel, d); if (el) el.value = x; };
    const sync = () => {
      d.querySelectorAll('[data-shot]').forEach(b => { const on = +b.dataset.shot === v.shot; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
      put('#fShZ', sh().zx); put('#fShX', sh().x); put('#fShY', sh().y);
      const l = place(); if (l) { const q = shift(l); put('#fPlS', q.size); put('#fPlX', q.dx); put('#fPlY', q.dy); }
    };
    $('#fSets', d).addEventListener('click', e2 => { const b = e2.target.closest('[data-shot]'); if (b) { goShot(inp, +b.dataset.shot); sync(); changed(); } });
    live('#fShZ', el => { const s = sh(), k = s.zy / s.zx || 1; s.zx = +el.value; s.zy = s.zx * k; }); live('#fShX', el => { sh().x = +el.value; }); live('#fShY', el => { sh().y = +el.value; });
    d.querySelectorAll('[data-vl]').forEach(s => s.addEventListener('change', () => { v.layers[s.dataset.vl].input = s.value || null; changed(); }));
    $('#fPl', d).addEventListener('change', sync);
    for (const [sel, k] of [['#fPlS', 'size'], ['#fPlX', 'dx'], ['#fPlY', 'dy']]) live(sel, el => { const l = place(); if (l) setShift(l, { ...shift(l), [k]: +el.value }); });
    sync();
  }
  // video options
  live('#fLoop', el => { inp.loop = el.checked; const v = videoEl(inp); if (v && (t === 'video' || t === 'audiofile')) v.loop = el.checked; }, 'change');
  live('#fAuto', el => { inp.autoplay = el.checked; }, 'change');
  live('#fStopOff', el => { inp.stopOff = el.checked; }, 'change');
  live('#fRestart', el => { inp.restart = el.checked; }, 'change');
  live('#fLoopList', el => { inp.list.loop = el.checked; }, 'change');
  // photos
  if (t === 'photos') {
    const s = inp.show, box = $('#fShots', d);
    const fill = () => {
      box.innerHTML = s.items.map((p, k) => `<div data-k="${k}"><img src="${esc(p.url)}" alt=""><span>${k + 1}. ${esc(p.name)}</span><button type="button" class="lbtn" data-mv="-1" aria-label="Move up" ${k ? '' : 'disabled'}>&#8593;</button><button type="button" class="lbtn" data-mv="1" aria-label="Move down" ${k < s.items.length - 1 ? '' : 'disabled'}>&#8595;</button><button type="button" class="lbtn danger" data-rm aria-label="Remove">✕</button></div>`).join('') || '<span class="hint">No photos yet.</span>';
      changed();
    };
    box.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return; const k = +b.closest('[data-k]').dataset.k;
      if (b.hasAttribute('data-rm')) s.items.splice(k, 1); else { const [q] = s.items.splice(k, 1); s.items.splice(k + +b.dataset.mv, 0, q); }
      fill();
    });
    $('#fShotUp', d).addEventListener('change', async e => { const fs = [...e.target.files]; for (const f of fs) { s.items.push(await doUpload(f)); fill(); } $('#fUp', d).textContent = `Added ${fs.length} photo${fs.length === 1 ? '' : 's'}.`; e.target.value = ''; });
    $('#fShotLib', d).addEventListener('change', e => { const o = e.target.selectedOptions[0]; if (o.value) { s.items.push({ url: o.value, name: o.textContent }); fill(); } e.target.value = ''; });
    $('#fShotMix', d).addEventListener('click', () => { for (let i = s.items.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [s.items[i], s.items[j]] = [s.items[j], s.items[i]]; } fill(); });
    $('#fShotNone', d).addEventListener('click', () => { s.items = []; s.index = 0; fill(); });
    live('#fEvery', el => { s.every = clamp(+el.value || 5, 1, 600); });
    live('#fFade', el => { s.fade = +el.value; }, 'change'); live('#fFit', el => { s.fit = el.value; }, 'change');
    live('#fMotion', el => { s.motion = el.checked; }, 'change'); live('#fShowLoop', el => { s.loop = el.checked; }, 'change'); live('#fFromStart', el => { s.fromStart = el.checked; }, 'change');
    fill();
  }
  // delay
  live('#fDSrc', el => { inp.delay.source = el.value; }, 'change');
  live('#fDSec', el => { inp.delay.sec = clamp(+el.value || 5, 0.5, MAX_DELAY); }, 'change');
  live('#fDSnd', el => { inp.delay.sound = el.checked; }, 'change');
  // replay
  live('#fRSec', el => { S.replay.sec = +el.value; }, 'change');
  d.querySelectorAll('[data-angle]').forEach(sel => sel.addEventListener('change', () => {
    const list = [0, 1, 2, 3].map(a => d.querySelector(`[data-angle="${a}"]`).value).filter(Boolean);
    S.replay.sources = list.length ? list : ['pgm']; S.replay.source = S.replay.sources[0]; S.replay.angle = 0; changed();
  }));
  live('#fRSize', el => { S.replay.size = +el.value; }, 'change');
  live('#fRSound', el => { S.replay.sound = el.value; }, 'change');
  live('#fRSlow', el => { S.replay.slowSound = el.checked; }, 'change');
  live('#fRSign', el => { S.replay.badge = el.checked; }, 'change');
  if (t === 'replay') {
    const show = () => { const n = replayInfo(), el = $('#fRNow', d); if (el) el.textContent = n.fail || (n.height ? `Recording at ${n.height}p. ${n.seconds.toFixed(0)} s in the buffer, ${Math.round(n.bytes / 1e6)} MB.` : 'Recording starts when the input has been added.'); };
    show(); const iv = setInterval(() => { if (d.open && $('#fRNow', d)) show(); else clearInterval(iv); }, 1000);
  }
  live('#fRTake', el => { S.replay.autoTake = el.checked; }, 'change');
  live('#fRRet', el => { S.replay.autoReturn = el.checked; }, 'change');
  // titles
  if (t === 'title') {
    const showTpl = () => d.querySelectorAll('[data-tpl]').forEach(g => g.classList.toggle('hidden', !g.dataset.tpl.split(' ').includes(T.template)));
    d.querySelectorAll('[data-t]').forEach(el => {
      const k = el.dataset.t;
      el.value = T[k] ?? '';
      el.addEventListener('input', () => { T[k] = el.hasAttribute('data-num') ? +el.value || 0 : el.value; changed(); });
    });
    live('#fTpl', el => { if (el.value === 'canvas' && !T.items.length) T.items = fromTemplate(T); T.template = el.value; showTpl(); liveForm(); picForm(); }, 'change');
    // countdowns, tickers and linked text, whatever design they are in
    const box = $('#fLive', d);
    const liveForm = () => {
      const P = titleParts(T), parts = liveParts(T), val = k => (FIELDS[k] ? T[k] : (T.items.find(q => q.id === k) || {}).text);
      box.innerHTML = (P.fields || []).concat(T.template === 'canvas' && P.score ? [['scoreA', 'Score A'], ['scoreB', 'Score B']] : []).map(([k, l, a]) => `<label class="lf">${esc(l)} ${a || k === 'text' ? `<textarea data-lf="${k}" maxlength="600">${esc(val(k))}</textarea>` : `<input type="${/^score/.test(k) ? 'number' : 'text'}" data-lf="${k}" value="${esc(val(k))}">`}</label>`).join('')
        + parts.map(p => `<div class="liverow" data-p="${p.key}"><b>${esc(p.name)}</b>${p.kind === 'timer' ? `<output></output><label>Time <input type="text" data-dur value="${fmtTime(p.cd.dur)}" placeholder="mm:ss" aria-label="${esc(p.name)} time"></label><button type="button" class="lbtn" data-go></button><button type="button" class="lbtn" data-rs>Reset</button>` : `${T.template === 'canvas' ? `<label>Speed <input type="range" data-sp min="30" max="400" step="10" value="${p.h.speed || 120}" aria-label="${esc(p.name)} speed"></label>` : ''}<button type="button" class="lbtn" data-go></button>`}</div>`).join('');
      tick();
    };
    const partOf = el => liveParts(T).find(p => p.key === el.closest('[data-p]').dataset.p);
    const tick = () => box.querySelectorAll('[data-p]').forEach(r => { const p = partOf(r); if (!p) return; const on = p.kind === 'timer' ? p.cd.run : tickerOn(p.h); $('[data-go]', r).textContent = p.kind === 'timer' ? (on ? 'Stop' : 'Start') : on ? 'Pause' : 'Run'; const o = $('output', r); if (o) o.textContent = fmtTime(Math.ceil(cdLeft(p))); });
    box.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const p = partOf(b); if (!p) return; if (b.hasAttribute('data-rs')) cdReset(p.cd); else if (p.kind === 'timer') cdRun(p.cd, !p.cd.run); else tickerRun(p.h, !tickerOn(p.h)); changed(); tick(); });
    box.addEventListener('input', e => {
      const el = e.target, k = el.dataset.lf;
      if (k) { if (FIELDS[k]) T[k] = /^score/.test(k) ? Math.max(0, +el.value || 0) : el.value; else { const q = T.items.find(x => x.id === k); if (q) q.text = el.value; } }
      else { const p = partOf(el); if (!p) return; if (el.hasAttribute('data-dur')) { const sec = parseTime(el.value); if (sec) cdSet(p.cd, sec); } else p.h.speed = +el.value; }
      changed(); tick();
    });
    // pictures and picture placeholders of a free design
    const pics = $('#fPics', d);
    const picForm = () => {
      const list = pictures(T);
      pics.innerHTML = list.length ? sec('Pictures') + list.map(i => `<div class="liverow picrow" data-pic="${i.id}">${i.url ? `<img src="${esc(i.url)}" alt="">` : '<i class="nopic"></i>'}<b>${esc(i.name || 'Picture')}</b><span class="hint" role="status">${i.url ? esc(i.srcName || '') : 'Empty, not shown on air'}</span><label class="lbtn">${i.url ? 'Change' : 'Choose picture'}<input type="file" accept="image/*" aria-label="Picture for ${esc(i.name || 'Picture')}"></label>${i.url ? '<button type="button" class="lbtn" data-nopic>Remove</button>' : ''}</div>`).join('') : '';
    };
    const picOf = el => { const r = el.closest('[data-pic]'); return [T.items.find(q => q.id === r.dataset.pic), $('[role=status]', r)]; };
    pics.addEventListener('change', async e => {
      const f = e.target.files && e.target.files[0]; if (!f) return; const [it, msg] = picOf(e.target); if (!it) return;
      if (!/^image\//.test(f.type)) { msg.textContent = 'Choose a picture file.'; return; }
      msg.textContent = 'Uploading';
      try { const r = await upload(f); it.url = r.url; it.srcName = r.name; changed(); picForm(); } catch (e2) { msg.textContent = e2.message; }
    });
    pics.addEventListener('click', e => { if (!e.target.closest('[data-nopic]')) return; const [it] = picOf(e.target); it.url = ''; it.srcName = ''; changed(); picForm(); });
    picForm();
    liveForm();
    const iv = setInterval(() => { if (!d.open || !box.isConnected) clearInterval(iv); else tick(); }, 250);
    const bgRow = $('#fBgRow', d);
    const syncBg = () => { bgRow.classList.toggle('hidden', !$('#fBgOn', d).checked); };
    live('#fBgOn', el => { T.bg = el.checked ? $('#fTBg', d).value : ''; syncBg(); }, 'change');
    live('#fTBg', el => { if ($('#fBgOn', d).checked) T.bg = el.value; });
    showTpl(); syncBg();
  }
  // picture
  live('#fZoom', el => { inp.zoom = +el.value; });
  live('#fPanX', el => { inp.panX = +el.value; });
  live('#fPanY', el => { inp.panY = +el.value; });
  live('#fPicReset', () => {
    Object.assign(inp, { zoom: 1, panX: 0, panY: 0, rot: 0, flipH: false, flipV: false }); inp.crop = { l: 0, r: 0, t: 0, b: 0 };
    $('#fZoom', d).value = 1; $('#fPanX', d).value = 0; $('#fPanY', d).value = 0; $('#fFlipH', d).checked = $('#fFlipV', d).checked = false;
    d.querySelectorAll('[data-crop]').forEach(el => { el.value = 0; });
  }, 'click');
  d.querySelectorAll('[data-crop]').forEach(el => { el.addEventListener('input', () => { inp.crop[el.dataset.crop] = +el.value; changed(); }); });
  d.querySelectorAll('[data-rot]').forEach(b => b.addEventListener('click', () => { inp.rot = +b.dataset.rot; changed(); }));
  live('#fFlipH', el => { inp.flipH = el.checked; }, 'change');
  live('#fFlipV', el => { inp.flipV = el.checked; }, 'change');
  const ccBox = $('#fCcBox', d);
  const syncCc = () => ccBox && ccBox.classList.toggle('hidden', !inp.cc.on);
  live('#fCc', el => { inp.cc.on = el.checked; syncCc(); }, 'change');
  d.querySelectorAll('[data-cc]').forEach(el => { el.addEventListener('input', () => { inp.cc[el.dataset.cc] = +el.value; changed(); }); });
  live('#fCcReset', () => { for (const k of ['bright', 'contrast', 'sat', 'hue', 'temp']) inp.cc[k] = 0; d.querySelectorAll('[data-cc]').forEach(el => { el.value = 0; }); }, 'click');
  live('#fScopes', () => { d.close(); H.openScopes(); }, 'click');
  syncCc();
  // chroma
  const ckBox = $('#fCkBox', d);
  const syncCk = () => ckBox && ckBox.classList.toggle('hidden', !inp.chroma.on);
  live('#fCk', el => { inp.chroma.on = el.checked; syncCk(); }, 'change');
  live('#fCkColor', el => { inp.chroma.key = el.value; });
  live('#fCkSim', el => { inp.chroma.sim = +el.value; });
  live('#fCkSoft', el => { inp.chroma.soft = +el.value; });
  live('#fCkSpill', el => { inp.chroma.spill = +el.value; });
  d.querySelectorAll('[data-ck]').forEach(b => b.addEventListener('click', () => { inp.chroma.key = b.dataset.ck; $('#fCkColor', d).value = b.dataset.ck; changed(); }));
  syncCk();
  // audio
  live('#fDb', el => { inp.audio.db = +el.value; });
  live('#fMute', el => { inp.audio.mute = el.checked; }, 'change');
  live('#fAfv', el => { inp.audio.afv = el.checked; }, 'change');
  live('#fBal', el => { inp.audio.bal = +el.value; });
  d.querySelectorAll('[data-bus]').forEach(b => b.addEventListener('click', () => {
    const k = b.dataset.bus, a = inp.audio;
    a.buses = a.buses.includes(k) ? a.buses.split(k).join('') : a.buses + k;
    b.classList.toggle('on', a.buses.includes(k)); b.setAttribute('aria-pressed', a.buses.includes(k)); changed();
  }));
  live('#fDelay', el => { inp.audio.delay = clamp(+el.value || 0, 0, 1000); });
  const fxBox = (cb, box, obj) => { const c = $(cb, d), bx = $(box, d); if (!c) return; const sync = () => bx.classList.toggle('hidden', !c.checked); c.addEventListener('change', () => { obj.on = c.checked; sync(); changed(); }); sync(); };
  if (AV_TYPES.includes(t)) {
    fxBox('#fEq', '#fEqBox', inp.audio.eq); fxBox('#fComp', '#fCompBox', inp.audio.comp); fxBox('#fGate', '#fGateBox', inp.audio.gate);
    d.querySelectorAll('[data-eq]').forEach(el => { el.addEventListener('input', () => { inp.audio.eq[el.dataset.eq] = +el.value; changed(); }); });
    live('#fCompT', el => { inp.audio.comp.threshold = +el.value; });
    live('#fCompR', el => { inp.audio.comp.ratio = +el.value; });
    live('#fGateT', el => { inp.audio.gate.threshold = +el.value; });
  }
  // GO and triggers
  live('#fGo', el => { inp.go = el.value; });
  const trigBox = $('#fTrig', d);
  const drawTrig = () => {
    trigBox.innerHTML = inp.triggers.map((tr, k) => `<div class="trig" data-k="${k}">
      <select data-f="on" aria-label="When">${Object.entries(auto.TRIGGERS).map(([v, l]) => opt(v, l, tr.on === v)).join('')}</select>
      <input type="number" data-f="value" value="${esc(tr.value ?? 10)}" min="1" max="3600" aria-label="Seconds left" class="${tr.on === 'cdleft' ? '' : 'hidden'}" style="width:70px">
      <textarea data-f="action" rows="2" spellcheck="false" placeholder="OverlayInput2Out" aria-label="Actions">${esc(tr.action || '')}</textarea>
      <button type="button" class="lbtn danger" data-del aria-label="Remove trigger">✕</button></div>`).join('');
    trigBox.querySelectorAll('.trig').forEach(row => {
      const tr = inp.triggers[+row.dataset.k];
      row.querySelectorAll('[data-f]').forEach(el => el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', () => {
        tr[el.dataset.f] = el.dataset.f === 'value' ? +el.value : el.value; changed();
        if (el.dataset.f === 'on') drawTrig();
      }));
      row.querySelector('[data-del]').addEventListener('click', () => { inp.triggers.splice(+row.dataset.k, 1); drawTrig(); changed(); });
    });
  };
  if (!Array.isArray(inp.triggers)) inp.triggers = [];
  drawTrig();
  $('#fTrigAdd', d).addEventListener('click', () => { inp.triggers.push({ on: 'in', action: '', value: 10 }); drawTrig(); changed(); });
  // PTZ
  const pzBox = $('#fPtzBox', d);
  const syncPz = () => pzBox && pzBox.classList.toggle('hidden', !inp.ptz.on);
  live('#fPtz', el => { inp.ptz.on = el.checked; syncPz(); }, 'change');
  live('#fPtzHost', el => { inp.ptz.host = el.value.trim(); });
  live('#fPtzProto', el => { inp.ptz.proto = el.value; }, 'change');
  live('#fPtzPort', el => { inp.ptz.port = +el.value || 0; });
  live('#fPtzPre', el => { inp.ptz.previewPreset = +el.value; }, 'change');
  live('#fPtzPad', () => ptzPad(inp), 'click');
  syncPz();
  // guest
  d.querySelectorAll('[data-copy]').forEach(b => b.addEventListener('click', () => copy(b.dataset.copy)));
  live('#fKick', () => { kickGuest(inp); d.close(); }, 'click');
  // web page
  live('#fPageZoom', el => { inp.webZoom = +el.value; webPage(inp, 'zoom', { zoom: inp.webZoom }); }, 'change');
  for (const [id, cmd] of [['#fPageUse', 'show'], ['#fPageBack', 'back'], ['#fPageRe', 'reload']]) live(id, async () => { const r = await webPage(inp, cmd); if (!r.ok) $('#fPageMsg', d).textContent = r.error; }, 'click');
  // camera mic toggle
  const wm = $('#fWithMic', d); if (wm) { const sync = () => { $('#fMic', d).disabled = !wm.checked; }; wm.addEventListener('change', sync); sync(); }

  // uploads
  let pendingSrc = null;
  const doUpload = async file => {
    applyBtn.disabled = true;
    try {
      const r = await upload(file, { onProgress: f => { up.textContent = `Uploading ${file.name}: ${Math.round(f * 100)}%`; } });
      up.textContent = `Uploaded ${r.name}`;
      return { url: r.url, name: r.name };
    } catch (e) {
      up.textContent = 'Upload failed, using the file directly (it will not reopen with the project).';
      return { url: URL.createObjectURL(file), name: file.name };
    } finally { applyBtn.disabled = false; }
  };
  const ff = $('#fFile', d);
  if (ff) ff.addEventListener('change', async () => { const f = ff.files[0]; if (f) pendingSrc = await doUpload(f); });
  const fw = $('#fWeb', d);
  if (fw) {
    const msg = $('#fWebMsg', d), go = async copy => {
      const btns = [$('#fWebGo', d), $('#fWebCopy', d), applyBtn]; btns.forEach(b => { b.disabled = true; }); msg.classList.remove('err'); msg.textContent = 'Checking the link';
      try {
        if (isStream(fw.value.trim())) throw new Error('That is a live stream: add it as a Network stream.');
        const r = await openLink(fw.value, { copy, onProgress: x => { msg.textContent = x; } });
        if (t === 'list') { const box = $('#fList', d); if (box.querySelector('.hint')) box.innerHTML = ''; box.insertAdjacentHTML('beforeend', `<label><input type="checkbox" value="${esc(r.url)}" data-name="${esc(r.name)}" checked> ${esc(r.name)}${copy ? '' : ' (web)'}</label>`); fw.value = ''; }
        else { pendingSrc = r; $('#fLib', d).value = ''; }
        msg.textContent = `${r.name} is ready. Press ${isNew ? 'Add input' : 'Apply'} to use it.`;
        return true;
      } catch (e) { msg.classList.add('err'); msg.textContent = e.message; return false; }
      finally { btns.forEach(b => { b.disabled = false; }); }
    };
    $('#fWebGo', d).addEventListener('click', () => go(false)); $('#fWebCopy', d).addEventListener('click', () => go(true));
    fw.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(false); } });
  }
  const fl = $('#fLib', d); if (fl) fl.addEventListener('change', () => { pendingSrc = null; });
  const ffs = $('#fFiles', d);
  if (ffs) ffs.addEventListener('change', async () => {
    const box = $('#fList', d);
    for (const f of ffs.files) {
      const r = await doUpload(f);
      if (box.querySelector('.hint')) box.innerHTML = '';
      box.insertAdjacentHTML('beforeend', `<label><input type="checkbox" value="${esc(r.url)}" data-name="${esc(r.name)}" checked> ${esc(r.name)}</label>`);
    }
  });

  $('#fCancel', d).addEventListener('click', () => d.close());
  if (!isNew) {
    $('#fDel', d).addEventListener('click', () => {
      const n = S.inputs.length; removeAsk(inp); if (S.inputs.length < n) d.close();
    });
    $('#fDup', d).addEventListener('click', () => {
      d.close(); duplicate(inp);
    });
  }
  d.querySelector('form').addEventListener('submit', async e => {
    e.preventDefault();
    err.textContent = '';
    const fail = msg => { err.textContent = msg; showTab('src'); };
    let need = isNew;
    if (t === 'camera') {
      const cam = $('#fCam', d).value, mic = $('#fMic', d).value, wmic = $('#fWithMic', d).checked;
      const camRes = $('#fCamRes', d).value, camFps = +$('#fCamFps', d).value;
      if (cam !== inp.device || mic !== inp.micDevice || wmic !== inp.withMic || camRes !== inp.camRes || camFps !== inp.camFps || !inp.rt.stream) need = true;
      Object.assign(inp, { device: cam, micDevice: mic, withMic: wmic, camRes, camFps });
    }
    if (t === 'audio') { const mic = $('#fMic', d).value; if (mic !== inp.micDevice || !inp.rt.stream) need = true; inp.micDevice = mic; }
    if (t === 'screen' && ($('#fReshare', d) || {}).checked) need = true;
    if (t === 'web') {
      let u = $('#fPage', d).value.trim(); if (u && !/^[a-z][a-z0-9+.-]*:/i.test(u) || /^[\w.-]+:\d+(\/|$)/.test(u)) u = (/^(localhost|[\d.]+)([:/]|$)/.test(u) ? 'http://' : 'https://') + u;
      let host = ''; try { host = /^https?:/i.test(u) ? new URL(u).hostname : ''; } catch (e2) { }
      if (!host) { fail('Type the address of a web page, such as https://example.com'); return; }
      const size = $('#fPageSize', d).value;
      if (u !== inp.url || size !== inp.webSize || !inp.rt.el) need = true;
      if (isNew && inp.name === newInput(t).name) inp.name = host.replace(/^www\./, '').slice(0, 24);
      inp.url = u; inp.webSize = size;
    }
    if (t === 'netstream') {
      const u = $('#fUrl', d).value.trim();
      if (!/^(srt|rtsps?|rtmps?|udp|rtp|https?|tcp):\/\//i.test(u)) { fail('Type an address that starts with srt://, rtsp://, rtmp://, udp:// or https://'); return; }
      if (u !== inp.url || !inp.rt.el) need = true;
      inp.url = u;
    }
    if (t === 'video' || t === 'image' || t === 'audiofile') {
      const libv = $('#fLib', d).value;
      const src = pendingSrc || (libv ? { url: libv, name: decodeURIComponent(libv.split('/').pop()) } : null);
      if (src) { inp.src = src.url; inp.srcName = src.name; need = true; }
      if (!inp.src) { fail(t === 'image' ? 'Choose or upload an image.' : t === 'audiofile' ? 'Choose or upload an audio file.' : 'Choose or upload a video.'); return; }
      if (isNew && inp.name === newInput(t).name.replace(/\s\d+$/, '') && inp.srcName) inp.name = inp.srcName.replace(/\.[^.]+$/, '').slice(0, 24);
    }
    if (t === 'photos' && isNew && !inp.show.items.length) { fail('Add at least one photo.'); return; }
    if (t === 'list') {
      const items = [...d.querySelectorAll('#fList input:checked')].map(c => ({ url: c.value, name: c.dataset.name }));
      const before = JSON.stringify(inp.list.items);
      inp.list.items = items;
      if (JSON.stringify(items) !== before) { inp.list.index = 0; need = true; }
    }
    if (isNew) {
      applyBtn.disabled = true; applyBtn.textContent = 'Connecting';
      try { await activate(inp, { gesture: true }); }
      catch (e2) {
        applyBtn.disabled = false; applyBtn.textContent = 'Add input';
        err.textContent = friendly(e2);
        if (t !== 'screen' && t !== 'camera' && t !== 'audio' && t !== 'netstream' && t !== 'web') return;
        if (!confirm(friendly(e2) + '\n\nAdd the input anyway? You can fix it later.')) return;
      }
      d.close(); H.addInput(inp, { activated: true });
      return;
    }
    if (need) {
      applyBtn.disabled = true; applyBtn.textContent = 'Connecting';
      try { await activate(inp, { gesture: true }); }
      catch (e2) { err.textContent = friendly(e2); applyBtn.disabled = false; applyBtn.textContent = 'Apply'; return; }
    }
    d.close(); changed();
  });
  d.showModal();
  requestAnimationFrame(frame);
  const first = isNew ? $('#fName', d) : $('#tab-' + editTab, d); first.focus(); if (isNew) first.select();
}

/* ---------- replay events ---------- */
export function replayDialog() {
  const d = dlg('replayDlg', 'wide');
  d.innerHTML = `<h2>Instant replay</h2><div class="lcd">
    <div class="lbtns"><button class="lbtn" id="rpIn">Mark In</button><button class="lbtn" id="rpOut">Mark Out</button><button class="lbtn" id="rpAll">Play all as highlights</button><button class="lbtn" id="rpQuad">Quad view</button><button class="lbtn" id="rpLive">Live</button></div>
    <div class="lf">Angle <div class="lbtns" id="rpAngles"></div></div>
    <div class="lf">Speed <div class="lbtns">${[1, 0.75, 0.5, 0.33, 0.25].map(v => `<button class="lbtn" data-sp="${v}">${Math.round(v * 100)}%</button>`).join('')}</div></div>
    <div class="sec"><p class="sectitle">Events</p><div class="plist" id="rpList"></div>
    <p class="hint">Mark In and Mark Out save an event while the buffer keeps recording. Events are saved to disk and stay with the project. Save video turns one into an MP4 in the media folder, for a playlist or to share.</p></div>
  </div><div class="row-end"><button class="k" id="rpClose">Close</button></div>`;
  $('#rpIn', d).addEventListener('click', () => sw.replayMarkIn());
  $('#rpOut', d).addEventListener('click', () => { sw.replayMarkOut(); fill(); });
  $('#rpAll', d).addEventListener('click', () => sw.replayPlayAll());
  $('#rpQuad', d).addEventListener('click', () => sw.replayQuad());
  $('#rpLive', d).addEventListener('click', () => sw.replayLive());
  d.querySelectorAll('[data-sp]').forEach(b => b.addEventListener('click', () => { S.replay.speed = +b.dataset.sp; changed(); }));
  $('#rpClose', d).addEventListener('click', () => d.close());
  let sig = '';
  const fill = () => {
    const evs = sw.replayEvents();
    const s2 = JSON.stringify(evs.map(e => [e.id, e.name, e.tags, e.angle, e.file, e.note, S.replay.playing]));
    if (s2 === sig) return; sig = s2;
    $('#rpList', d).innerHTML = evs.map(e => `<div data-ev="${e.id}"><span style="flex:0 0 auto;font:400 12px var(--mono);color:var(--amber-hot)">${e.sec.toFixed(1)} s</span>
      <input type="text" data-k="name" value="${esc(e.name)}" maxlength="40" aria-label="Event name" style="flex:1;min-width:0;background:#111820;border:1px solid var(--lcd-line);border-radius:3px;color:var(--lcd-ink);min-height:28px;padding:0 6px">
      <input type="text" data-k="tags" value="${esc(e.tags)}" placeholder="tags" maxlength="40" aria-label="Event tags" style="width:110px;background:#111820;border:1px solid var(--lcd-line);border-radius:3px;color:var(--lcd-ink);min-height:28px;padding:0 6px">
      <select data-k="angle" aria-label="Event angle" style="background:#111820;border:1px solid var(--lcd-line);border-radius:3px;color:var(--lcd-ink);min-height:28px">${Array.from({ length: e.angles || 1 }, (_, a) => opt(a, 'ABCD'[a], a === e.angle)).join('')}</select>
      <button class="lbtn${S.replay.playing === e.id ? ' on' : ''}" data-play>Play</button><button class="lbtn" data-mp4 ${e.file ? '' : `disabled title="${esc(e.note || 'Being saved')}"`}>Save video</button><button class="lbtn danger" data-del aria-label="Delete event">✕</button></div>`).join('') || '<span class="hint">No events yet.</span>';
    d.querySelectorAll('[data-ev]').forEach(row => {
      const id = +row.dataset.ev, ev = S.replay.events.find(x => x.id === id);
      row.querySelector('[data-play]').addEventListener('click', () => sw.replayPlayEvent(id));
      row.querySelector('[data-mp4]').addEventListener('click', async e => {
        const b = e.currentTarget; b.disabled = true; b.textContent = 'Saving';
        try { const x = await exportEvent(ev); toast(`Saved ${x.name} in the media folder.`); } catch (e2) { toast(e2.message, 6000); }
        b.disabled = false; b.textContent = 'Save video';
      });
      row.querySelector('[data-del]').addEventListener('click', () => { sw.replayDeleteEvent(id); });
      row.querySelectorAll('[data-k]').forEach(el => el.addEventListener('change', () => { if (!ev) return; ev[el.dataset.k] = el.dataset.k === 'angle' ? +el.value : el.value; changed(); }));
    });
  };
  openRefresh = () => {
    const src = S.replay.sources, box = $('#rpAngles', d);
    if (box.childElementCount !== src.length) box.innerHTML = src.map((x, a) => `<button class="lbtn" data-ang="${a}">${'ABCD'[a]}: ${esc(x === 'pgm' ? 'Program' : (getInput(x) || { name: '?' }).name)}</button>`).join('');
    box.querySelectorAll('[data-ang]').forEach(b => { b.classList.toggle('on', +b.dataset.ang === (S.replay.angle || 0)); b.onclick = () => sw.replayAngle(+b.dataset.ang); });
    $('#rpQuad', d).classList.toggle('on', !!S.replay.quad);
    $('#rpIn', d).classList.toggle('on', S.replay.markIn != null);
    $('#rpLive', d).classList.toggle('on', S.replay.state === 'rec');
    d.querySelectorAll('[data-sp]').forEach(b => b.classList.toggle('on', Math.abs(+b.dataset.sp - S.replay.speed) < 0.01));
    if (!d.contains(document.activeElement) || !document.activeElement.matches('input,select')) fill();
  };
  openRefresh();
  d.showModal();
}

/* ---------- overlay settings ---------- */
function overlaySettings(i) {
  const o = S.ovl[i], d = dlg('ovlDlg');
  d.innerHTML = `<h2>Overlay ${i + 1}</h2><div class="lcd">
    <label class="lf">Input <select id="oIn">${inputOpts(o.input, () => true, 'Empty')}</select></label>
    <label class="lf">Layout <select id="oLay">${opt('full', 'Full frame', o.layout === 'full')}${opt('pip', 'Picture in picture', o.layout === 'pip')}</select></label>
    <div id="oPip"><label class="lf">Position <select id="oPos">${opts({ tl: 'Top left', tr: 'Top right', c: 'Centre', bl: 'Bottom left', br: 'Bottom right', free: 'Placed on the canvas' }, o.pos)}</select></label>
    <label class="lf">Size <input type="range" id="oSize" min="0.05" max="1" step="0.01" value="${o.size}"></label>
    <label class="lchk"><input type="checkbox" id="oBorder" ${o.border ? 'checked' : ''}> White border</label></div>
    <label class="lf">Transition <select id="oTr">${opts(OVL_TRANS, o.trans || 'fade')}</select></label>
    <label class="lf" id="oDurRow">Duration <select id="oDur">${[0.25, 0.5, 0.75, 1, 1.5, 2, 3].map(v => opt(v, v + ' s', v === o.dur)).join('')}</select></label>
    <div id="oStRow"><label class="lf">Stinger video <select id="oSt">${inputOpts(o.stinger, x => ['video', 'list'].includes(x.type), 'None')}</select></label>
    <label class="lf">Cut point <input type="range" id="oStCut" min="0.1" max="0.9" step="0.05" value="${o.stCut || 0.5}"></label>
    <p class="hint">The stinger plays over everything and the overlay appears (or goes) at the cut point.</p></div>
    <p class="hint">Titles with a transparent background work best as full-frame overlays. Overlay 1 can also be taken in or out with the main transition: press Ovl 1 under Next transition.</p>
  </div><div class="row-end"><button class="k sp" id="oCanvas">Place on the canvas</button><button class="k" id="oClose">Close</button></div>`;
  const sync = () => {
    $('#oPip', d).classList.toggle('hidden', o.layout !== 'pip');
    $('#oStRow', d).classList.toggle('hidden', o.trans !== 'stinger');
    $('#oDurRow', d).classList.toggle('hidden', o.trans === 'stinger' || o.trans === 'cut');
  };
  $('#oTr', d).addEventListener('change', e => { o.trans = e.target.value; sync(); changed(); });
  $('#oSt', d).addEventListener('change', e => { o.stinger = e.target.value || null; changed(); });
  $('#oStCut', d).addEventListener('input', e => { o.stCut = +e.target.value; });
  $('#oIn', d).addEventListener('change', e => { sw.ovlAssign(i, e.target.value || null); });
  $('#oLay', d).addEventListener('change', e => { o.layout = e.target.value; sync(); changed(); });
  $('#oPos', d).addEventListener('change', e => { if (e.target.value === 'free' && o.pos !== 'free') { const r = pipRect(o, 1, 9 / 16); o.x = r.x; o.y = r.y / (9 / 16); } o.pos = e.target.value; changed(); });
  $('#oCanvas', d).addEventListener('click', () => { d.close(); openCanvas('ovl'); });
  $('#oSize', d).addEventListener('input', e => { o.size = +e.target.value; changed(); });
  $('#oBorder', d).addEventListener('change', e => { o.border = e.target.checked; changed(); });
  $('#oDur', d).addEventListener('change', e => { o.dur = +e.target.value; changed(); });
  $('#oClose', d).addEventListener('click', () => d.close());
  sync(); d.showModal();
}

/* ---------- transition settings ---------- */
function transSettings() {
  const d = dlg('transDlg', 'wide');
  const vids = i => ['video', 'list'].includes(i.type);
  d.innerHTML = `<h2>Transitions</h2><div class="lcd">
    <p class="sectitle">Main transition (Auto and T-bar)</p>
    <div class="cols2"><label class="lf">Style <select id="tStyle">${opts(STYLES, S.style)}</select></label>
    <label class="lf">Rate (s) <input type="number" id="tRate" min="0.05" max="10" step="0.05" value="${S.rate}"></label>
    <label class="lf">Wipe pattern <select id="tWipe">${opts(WIPES, S.wipe)}</select></label>
    <label class="lf">Dip colour <input type="color" id="tDip" value="${esc(S.dip)}"></label></div>
    <div class="sec"><p class="sectitle">Stinger</p>
    <label class="lf">Stinger video <select id="tSting">${inputOpts(S.stinger, vids, 'None')}</select></label>
    <label class="lf">Cut point <input type="range" id="tCut" min="0.1" max="0.9" step="0.05" value="${S.stingerCut}"></label>
    <p class="hint">Add a video input (WebM with transparency works best), then pick it here. The cut to the new shot happens at the cut point, usually when the stinger covers the screen.</p></div>
    <div class="sec"><p class="sectitle">Quick transition buttons (F1 to F4)</p>
    ${S.quick.map((q, i) => `<div class="cols2" style="grid-template-columns:40px 1fr 1fr 110px"><b style="align-self:center;font:700 14px var(--cond)">T${i + 1}</b>
      <select data-q="${i}" data-k="style">${opts(STYLES, q.style)}</select><select data-q="${i}" data-k="wipe">${opts(WIPES, q.wipe)}</select>
      <input type="number" data-q="${i}" data-k="rate" min="0.05" max="10" step="0.05" value="${q.rate}" aria-label="T${i + 1} rate"></div>`).join('')}</div>
    <label class="lchk"><input type="checkbox" id="tFtbA" ${S.ftbAudio ? 'checked' : ''}> Fade audio with fade to black</label>
  </div><div class="row-end"><button class="k" id="tClose">Close</button></div>`;
  d.querySelectorAll('[data-q] , select[data-q], input[data-q]').forEach(el => {
    el.style.cssText = 'background:#111820;border:1px solid var(--lcd-line);border-radius:3px;min-height:34px;padding:0 8px;color:var(--lcd-ink);min-width:0';
    el.addEventListener('input', () => { const q = S.quick[+el.dataset.q]; q[el.dataset.k] = el.dataset.k === 'rate' ? clamp(+el.value || 1, 0.05, 10) : el.value; changed(); });
  });
  $('#tStyle', d).addEventListener('change', e => { S.style = e.target.value; changed(); });
  $('#tRate', d).addEventListener('input', e => { S.rate = clamp(+e.target.value || 1, 0.05, 10); changed(); });
  $('#tWipe', d).addEventListener('change', e => { S.wipe = e.target.value; changed(); });
  $('#tDip', d).addEventListener('input', e => { S.dip = e.target.value; });
  $('#tSting', d).addEventListener('change', e => { S.stinger = e.target.value || null; changed(); });
  $('#tCut', d).addEventListener('input', e => { S.stingerCut = +e.target.value; });
  $('#tFtbA', d).addEventListener('change', e => { S.ftbAudio = e.target.checked; changed(); });
  $('#tClose', d).addEventListener('click', () => d.close());
  d.showModal();
}

/* ---------- streaming ---------- */
const SERVICES = {
  custom: { label: 'Custom RTMP / SRT', url: '' },
  youtube: { label: 'YouTube', url: 'rtmp://a.rtmp.youtube.com/live2' },
  facebook: { label: 'Facebook', url: 'rtmps://live-api-s.facebook.com:443/rtmp' },
  twitch: { label: 'Twitch', url: 'rtmp://live.twitch.tv/app' },
  kick: { label: 'Kick', url: '' }
};
function streamDialog(loaded = '') {
  const d = dlg('streamDlg', 'wide');
  d._prof = typeof loaded === 'string' ? loaded : '';
  const s = out.streamSettings();
  const svcOf = url => (Object.entries(SERVICES).find(([k, v]) => v.url && v.url === url) || ['custom'])[0];
  d.innerHTML = `<h2>Stream</h2><div class="lcd">
    <p class="hint">Sends program to up to five destinations at once through FFmpeg on this computer. Paste the server URL and the stream key from your platform's live dashboard.</p>
    <div class="urlrow prof"><select id="sProf" aria-label="Saved profile"></select><button class="lbtn" id="sPLoad">Load</button><button class="lbtn danger" id="sPDel">Delete</button><input type="text" id="sPName" maxlength="40" placeholder="Profile name" aria-label="Profile name"><button class="lbtn on" id="sPSave">Save as profile</button><span class="hint" id="sPMsg" role="status"></span></div>
    ${s.dests.map((x, i) => `<div class="dest"><select data-svc="${i}" aria-label="Destination ${i + 1} service">${Object.entries(SERVICES).map(([k, v]) => opt(k, v.label, k === svcOf(x.url))).join('')}</select>
      <input type="text" data-url="${i}" placeholder="rtmp://server/app" value="${esc(x.url)}" aria-label="Destination ${i + 1} URL"><input type="password" data-key="${i}" placeholder="Stream key" value="${esc(x.key)}" aria-label="Destination ${i + 1} stream key" autocomplete="off"></div>`).join('')}
    <div class="sec cols2">
      <label class="lf">Quality <select id="sQ">${[[2500, '720p low (2.5 Mbps)'], [4500, '720p / 1080p (4.5 Mbps)'], [6000, '1080p (6 Mbps)'], [9000, '1080p high (9 Mbps)'], [14000, '1440p (14 Mbps)'], [20000, '4K (20 Mbps)'], [30000, '4K high (30 Mbps)']].map(([v, l]) => opt(v, l, v === s.vbit)).join('')}${[2500, 4500, 6000, 9000, 14000, 20000, 30000].includes(s.vbit) ? '' : opt(s.vbit, s.vbit + ' kbps', true)}</select></label>
      <label class="lf">Audio <select id="sA">${[96, 128, 160, 192, 256].map(v => opt(v, v + ' kbps', v === s.abit)).join('')}</select></label>
      <label class="lf">Encoder speed <select id="sP">${['ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 'medium'].map(v => opt(v, v, v === s.preset)).join('')}</select></label>
      <label class="lf">Picture <select id="sV">${opt('pgm', 'Program (16:9)', s.video !== 'vertical')}${opt('vertical', 'Vertical 9:16 (crop of program)', s.video === 'vertical')}</select></label>
      <label class="lf">Sound <select id="sAu">${busOpts(s.audio)}</select></label>
      <label class="lf">Size <select id="sS">${[[0, 'Same as program'], [1440, '1440 lines'], [1080, '1080 lines'], [720, '720 lines'], [480, '480 lines']].map(([v, l]) => opt(v, l, v === (+s.size || 0))).join('')}</select></label>
      <label class="lf">Video <select id="sE">${opt('gpu', 'Graphics chip (C++)', s.encode === 'gpu')}${opt('x264', 'Processor (x264)', s.encode === 'x264')}${opt('copy', 'Pass through browser H.264 (less CPU)', s.encode === 'copy')}</select></label>
    </div>
    <label class="lchk"><input type="checkbox" id="sAuto" ${s.auto !== false ? 'checked' : ''}> Auto quality: lower the quality when the connection is slow and raise it again when it recovers</label>
    <p class="hint"><b>Less delay on YouTube:</b> most of the delay is added by YouTube. In YouTube Studio open your stream's settings and set <b>Stream latency</b> to <b>Ultra low-latency</b> before you go live.</p>
    <label class="lchk"><input type="checkbox" id="sRem" ${s.remember ? 'checked' : ''}> Remember stream keys on this computer</label>
    <div class="sec"><p class="sectitle">Status</p><div class="sstat" id="sStat"></div></div>
  </div><div class="row-end"><button class="k sp" id="sSave">Save</button><button class="k" id="sClose">Close</button><button class="k red" id="sGo">Start streaming</button></div>`;
  const read = () => ({
    dests: s.dests.map((_, i) => ({ url: d.querySelector(`[data-url="${i}"]`).value.trim(), key: d.querySelector(`[data-key="${i}"]`).value.trim() })),
    video: $('#sV', d).value, audio: $('#sAu', d).value,
    vbit: +$('#sQ', d).value, abit: +$('#sA', d).value, preset: $('#sP', d).value, encode: $('#sE', d).value, size: +$('#sS', d).value, v: 2, remember: $('#sRem', d).checked, auto: $('#sAuto', d).checked
  });
  d.querySelectorAll('[data-svc]').forEach(sel => sel.addEventListener('change', () => { const u = SERVICES[sel.value].url; if (u) d.querySelector(`[data-url="${sel.dataset.svc}"]`).value = u; }));
  const fillProf = cur => { const L = Object.keys(out.streamProfiles()).sort((a, b) => a.localeCompare(b)); $('#sProf', d).innerHTML = L.length ? L.map(n => opt(n, n, n === cur)).join('') : opt('', 'No saved profiles', true); $('#sPLoad', d).disabled = $('#sPDel', d).disabled = !L.length; };
  const say = m => { $('#sPMsg', d).textContent = m; };
  fillProf(d._prof); if (d._prof) { $('#sPName', d).value = d._prof; say(`Loaded ${d._prof}`); } d._prof = '';
  $('#sPSave', d).addEventListener('click', () => {
    const n = $('#sPName', d).value.trim(), st = read(); if (!n) { say('Type a profile name first.'); return; }
    if (out.streamProfiles()[n] && !confirm(`Replace the profile "${n}"?`)) return;
    out.saveStreamProfile(n, st); fillProf(n); say(st.remember ? `Saved ${n}` : `Saved ${n} without its stream keys`);
  });
  $('#sPLoad', d).addEventListener('click', () => {
    const n = $('#sProf', d).value, p = out.streamProfiles()[n]; if (!p) return;
    if (out.streaming()) { say('Stop streaming before loading another profile.'); return; }
    out.saveStreamSettings(p); d.close(); streamDialog(n);
  });
  $('#sPDel', d).addEventListener('click', () => { const n = $('#sProf', d).value; if (n && confirm(`Delete the profile "${n}"?`)) { out.deleteStreamProfile(n); fillProf(); say(`Deleted ${n}`); } });
  $('#sSave', d).addEventListener('click', () => { out.saveStreamSettings(read()); toast('Stream settings saved'); });
  $('#sClose', d).addEventListener('click', () => d.close());
  $('#sGo', d).addEventListener('click', () => {
    if (out.streaming()) { out.stopStream(); return; }
    const st = read(); out.saveStreamSettings(st); out.startStream(st);
  });
  openRefresh = () => {
    const st = S.stream, ff = NET.info ? (NET.info.ffmpeg ? 'FFmpeg ready' : 'FFmpeg not found: install it and restart the server') : 'Server offline';
    const stats = st.stats ? `\n${st.stats.fps} fps${st.stats.bitrate ? ' · ' + st.stats.bitrate : ''}${st.stats.drops ? ` · skipped ahead ${st.stats.drops} time${st.stats.drops === 1 ? '' : 's'} to stay live` : ''}` : '';
    const auto = st.auto && (st.state === 'live' || st.state === 'starting') ? `\nAutomatic quality: ${st.auto.label}${st.auto.lowered ? ` (lowered from ${st.auto.target} because the connection is slow)` : ''}` : '';
    $('#sStat', d).textContent = `${{ off: 'Not streaming', starting: 'Connecting…', live: 'LIVE', error: 'Error', stopped: 'Stopped' }[st.state] || st.state}${st.msg ? ': ' + st.msg : ''}${st.state === 'live' ? stats : ''}${auto}\n${ff}`;
    const go = $('#sGo', d); go.textContent = out.streaming() ? 'Stop streaming' : 'Start streaming';
  };
  openRefresh();
  d.showModal();
}

/* ---------- automation: scripts and shortcuts ---------- */
/* ---------- every command, with a search; adds one as a shortcut ---------- */
const finder = () => `<div class="keytools"><input type="search" id="cfFind" placeholder="Find a command, for example overlay or record" aria-label="Find a command"><select id="cfFn" aria-label="Command"></select><select id="cfIn" aria-label="Input">${S.inputs.map((i, k) => opt(k + 1, `${k + 1}: ${i.name}`)).join('')}</select><input type="text" id="cfVal" placeholder="Value" aria-label="Value" style="flex:0 1 90px"><button class="lbtn on" id="cfAdd">Add as shortcut</button></div>`;
function bindFinder(d, draw) {
  const q = $('#cfFind', d), sel = $('#cfFn', d), i = $('#cfIn', d), v = $('#cfVal', d);
  const cur = () => COMMANDS.find(c => c.fn === sel.value), need = () => { const c = cur(); i.hidden = !c || !c.needs.includes('I'); v.hidden = !c || !/[VC]/.test(c.needs); v.placeholder = c && c.needs.includes('C') ? 'Overlay 1-8' : 'Value'; $('#cfAdd', d).disabled = !c; };
  const list = () => {
    const w = q.value.trim().toLowerCase().split(/\s+/), f = COMMANDS.filter(c => w.every(x => `${c.fn} ${c.label} ${c.group}`.toLowerCase().includes(x)));
    sel.innerHTML = [...new Set(f.map(c => c.group))].map(g => `<optgroup label="${g}">${f.filter(c => c.group === g).map(c => opt(c.fn, c.label)).join('')}</optgroup>`).join('') || '<option value="">Nothing found</option>'; need();
  };
  q.addEventListener('input', list); sel.addEventListener('change', need); list();
  $('#cfAdd', d).addEventListener('click', () => {
    const c = cur(), over = c.needs.includes('C');
    S.shortcuts.push({ id: Date.now().toString(36), label: c.label.slice(0, 24), key: '', midi: '', action: lineFor(c, { input: over ? '' : i.value, value: over ? '' : v.value.trim(), channel: over ? parseInt(v.value, 10) || 1 : '' }), remote: false });
    changed(); draw(); const l = d.querySelector('.alist'); l.lastElementChild.scrollIntoView({ block: 'nearest' }); l.lastElementChild.querySelector('[data-learn=key]').focus();
  });
}
/* ---------- the built-in keys ---------- */
let keyFind = '';
const stdKeys = () => `<p class="hint">These keys work in every project on this computer. Click a key to change it. A shortcut of yours with the same key runs instead.</p>
  <div class="keytools"><input type="search" id="kFind" placeholder="Find an action" aria-label="Find an action" value="${esc(keyFind)}"><select id="kSet" aria-label="Use a set of keys"><option value="">Use a set of keys</option>${Object.entries(PRESETS).map(([k, p]) => opt(k, p[0])).join('')}</select><button class="lbtn" id="kExp">Export</button><label class="lbtn" style="display:inline-flex;align-items:center">Import<input type="file" id="kImp" accept=".json" hidden></label></div>
  <div class="keylist">${KEYS.map(k => { const now = keyOf(k), c = clashes(now, k.id); return `<div data-id="${k.id}" data-q="${esc((k.label + ' ' + k.group + ' ' + showKey(now)).toLowerCase())}"><span>${esc(k.label)}${c.length ? `<small>Also: ${esc(c.join(', '))}</small>` : ''}</span><button class="lbtn${c.length ? ' bad' : ''}" data-key>${esc(showKey(now) || 'No key')}</button><button class="lbtn" data-test>Test</button><button class="lbtn" data-def ${now === k.key ? 'disabled' : ''}>Default</button></div>`; }).join('')}</div>
  <p class="hint" id="aLearn">Always the same: Ctrl + S saves, Ctrl + Shift + S saves under a new name, Ctrl + Z and Ctrl + Y undo and redo.</p>`;
function bindStd(d, draw) {
  const show = () => { keyFind = $('#kFind', d).value; const w = keyFind.trim().toLowerCase(); d.querySelectorAll('.keylist>div').forEach(r => r.classList.toggle('hidden', !r.dataset.q.includes(w))); };
  const again = () => { const y = $('.keylist', d).scrollTop; draw(); $('.keylist', d).scrollTop = y; };
  $('#kFind', d).addEventListener('input', show); show();
  $('#kSet', d).addEventListener('change', e => { const p = e.target.value; if (p && (!customised() || confirm('Use this set? The studio keys you changed go back to the set. Your own shortcuts stay as they are.'))) usePreset(p); again(); });
  $('#kExp', d).addEventListener('click', () => download(new Blob([JSON.stringify(exportKeys(), null, 1)], { type: 'application/json' }), 'tally-keys.json'));
  $('#kImp', d).addEventListener('change', async e => { try { const n = importKeys(JSON.parse(await e.target.files[0].text())); changed(); toast(`Keys imported${n ? `, with ${n} of your own shortcuts` : ''}.`); } catch (x) { toast('Could not import: ' + x.message); } again(); });
  d.querySelectorAll('.keylist>div').forEach(r => {
    const k = KEYS.find(x => x.id === r.dataset.id);
    r.querySelector('[data-key]').addEventListener('click', e => { e.target.textContent = 'Press a key…'; $('#aLearn', d).textContent = 'Esc keeps the key as it is. Delete leaves the action without a key.'; auto.learnNext(x => { if (x.key === 'Delete') setKey(k.id, ''); else if (x.key && x.key !== 'Escape') setKey(k.id, x.key); again(); }); });
    r.querySelector('[data-test]').addEventListener('click', () => { if (k.ui) { d.close(); uiAction(k.ui); } else k.run(); });
    r.querySelector('[data-def]').addEventListener('click', () => { setKey(k.id, k.key); again(); });
  });
}
function automationDialog() {
  const d = dlg('autoDlg', 'wide');
  let tab = d._tab || 'scripts';
  const draw = () => {
    d._tab = tab;
    const scripts = S.scripts.map((s, k) => `<div class="arow" data-k="${k}">
      <div class="arow-h"><input type="text" data-f="name" value="${esc(s.name)}" maxlength="40" aria-label="Script name">
      <button class="lbtn${auto.isRunning(s.name) ? ' on' : ''}" data-run>${auto.isRunning(s.name) ? 'Stop' : 'Run'}</button><button class="lbtn danger" data-del aria-label="Delete script">✕</button></div>
      <textarea data-f="text" rows="5" spellcheck="false" aria-label="Script">${esc(s.text)}</textarea></div>`).join('') || '<p class="hint">No scripts yet.</p>';
    const keys = S.shortcuts.map((s, k) => `<div class="arow" data-k="${k}">
      <div class="arow-h"><input type="text" data-f="label" value="${esc(s.label || '')}" placeholder="Button label" maxlength="24" aria-label="Label">
      <button class="lbtn" data-learn="key" title="Press, then press a key">${esc(s.key ? showKey(s.key) : 'Key…')}</button>
      <button class="lbtn" data-learn="midi" title="Press, then move a MIDI control">${esc(s.midi || 'MIDI…')}</button>
      <label class="lchk" title="Show on the phone controller"><input type="checkbox" data-f="remote" ${s.remote ? 'checked' : ''}> Remote</label>
      <button class="lbtn" data-run title="Test: runs it now">Test</button><button class="lbtn danger" data-del aria-label="Delete shortcut">✕</button></div>
      <textarea data-f="action" rows="2" spellcheck="false" placeholder="Cut" aria-label="Actions">${esc(s.action || '')}</textarea>${s.key && clashes(s.key, s.id).length ? `<p class="hint warnline">The same key: ${esc(clashes(s.key, s.id).join(', '))}. This shortcut runs instead.</p>` : ''}</div>`).join('') || '<p class="hint">No shortcuts yet.</p>';
    d.innerHTML = `<h2>Automation</h2><div class="lcd">
      <div class="lbtns"><button class="lbtn${tab === 'scripts' ? ' on' : ''}" data-tab="scripts">Scripts</button><button class="lbtn${tab === 'keys' ? ' on' : ''}" data-tab="keys">Your shortcuts and MIDI</button><button class="lbtn${tab === 'std' ? ' on' : ''}" data-tab="std">Studio keys</button></div>
      ${tab === 'std' ? stdKeys() : tab === 'scripts' ? `<p class="hint">A script runs functions in order, one per line, the same names as the HTTP API. <code>Wait 1000</code> pauses for a second, <code>Loop</code> starts again from the top. Start one with ScriptStart Value=name from a trigger, a shortcut, the remote or the API.</p>
        <div class="alist">${scripts}</div><div class="lbtns"><button class="lbtn" id="aAdd">New script</button><button class="lbtn" id="aStopAll">Stop all</button></div>`
      : `<p class="hint">Give any key, key combination or MIDI note, fader or knob its own actions. With MIDI, {value} is 0–127, {value01} is 0–1 and {db} maps a fader to −60…+12 dB, for example <code>SetVolume Input=1 Value={db}</code>. Shortcuts marked Remote show up as buttons on the phone controller.</p>
        ${finder()}
        <div class="alist">${keys}</div><div class="lbtns"><button class="lbtn" id="aAdd">New shortcut</button><button class="lbtn${S.midiOn ? ' on' : ''}" id="aMidi">${S.midiOn ? auto.midiState() : 'Turn on MIDI'}</button><span class="hint" id="aLearn"></span></div>`}
    </div><div class="row-end"><button class="k" id="aClose">Close</button></div>`;
    d.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { tab = b.dataset.tab; draw(); }));
    $('#aClose', d).addEventListener('click', () => d.close());
    if (tab === 'std') { bindStd(d, draw); return; }
    if (tab === 'keys') bindFinder(d, draw);
    const list = tab === 'scripts' ? S.scripts : S.shortcuts;
    $('#aAdd', d).addEventListener('click', () => {
      if (tab === 'scripts') { let n = S.scripts.length + 1; while (S.scripts.some(s => s.name === 'Script ' + n)) n++; S.scripts.push({ name: 'Script ' + n, text: 'Cut\nWait 2000\nCut' }); }
      else S.shortcuts.push({ id: Date.now().toString(36), label: '', key: '', midi: '', action: '', remote: false });
      changed(); draw();
    });
    if ($('#aStopAll', d)) $('#aStopAll', d).addEventListener('click', () => { auto.stopAll(); draw(); });
    if ($('#aMidi', d)) $('#aMidi', d).addEventListener('click', async () => { if (await auto.enableMidi()) { changed(); draw(); } });
    d.querySelectorAll('.arow').forEach(row => {
      const it = list[+row.dataset.k];
      row.querySelectorAll('[data-f]').forEach(el => el.addEventListener(el.type === 'checkbox' ? 'change' : 'input', () => {
        if (el.dataset.f === 'name') { const old = it.name; auto.stopScript(old); }
        it[el.dataset.f] = el.type === 'checkbox' ? el.checked : el.value; changed();
      }));
      row.querySelector('[data-del]').addEventListener('click', () => { if (tab === 'scripts') auto.stopScript(it.name); list.splice(+row.dataset.k, 1); changed(); draw(); });
      row.querySelector('[data-run]').addEventListener('click', () => {
        if (tab === 'scripts') { auto.isRunning(it.name) ? auto.stopScript(it.name) : auto.runScript(it.name); setTimeout(draw, 50); }
        else auto.runShortcut(it);
      });
      row.querySelectorAll('[data-learn]').forEach(b => b.addEventListener('click', async () => {
        const kind = b.dataset.learn;
        if (kind === 'midi' && !(await auto.enableMidi())) return;
        b.textContent = kind === 'key' ? 'Press a key…' : 'Move a control…';
        $('#aLearn', d).textContent = 'Esc clears it.';
        auto.learnNext(r => {
          if (r.key === 'Escape') { it.key = ''; } else if (r.key) it.key = r.key;
          if (r.midi) it.midi = r.midi;
          if (kind === 'midi' && r.key === 'Escape') it.midi = '';
          changed(); draw();
        });
      }));
    });
  };
  draw();
  if (!d.open) d.showModal();
}

/* ---------- output windows ---------- */
function outputsDialog() {
  const d = dlg('outDlg');
  d.innerHTML = `<h2>Output windows</h2><div class="lcd">
    <p class="hint">Open a window, drag it to a projector, TV or second monitor, then double-click it for full screen. To use one as a webcam in Zoom or Teams, capture the window with OBS and its virtual camera.</p>
    <div class="lbtns"><button class="lbtn" data-v="pgm">Program</button><button class="lbtn" data-v="multi">Multiview</button><button class="lbtn" data-v="vertical">Vertical 9:16</button></div>
    <div class="sec"><p class="sectitle">Vertical 9:16</p>
    <label class="lf">Crop position <input type="range" id="vOff" min="-1" max="1" step="0.01" value="${vertical.offset}"></label>
    <p class="hint">A portrait crop of program for Reels, Shorts and TikTok. You can also record or stream it: pick Vertical under Picture in the Record or Stream settings.</p></div>
  </div><div class="row-end"><button class="k" id="vClose">Close</button></div>`;
  d.querySelectorAll('[data-v]').forEach(b => b.addEventListener('click', () => out.openExternal(b.dataset.v)));
  $('#vOff', d).addEventListener('input', e => { vertical.offset = +e.target.value; vertical.on = true; });
  $('#vOff', d).addEventListener('dblclick', e => { vertical.offset = 0; e.target.value = 0; });
  $('#vClose', d).addEventListener('click', () => d.close());
  openRefresh = () => d.querySelectorAll('[data-v]').forEach(b => b.classList.toggle('on', out.externalOpen(b.dataset.v)));
  openRefresh();
  d.showModal();
}

/* ---------- recording ---------- */
async function recDialog() {
  const d = dlg('recDlg', 'wide');
  const O = S.rec.opts, O2 = O.second;
  const mb = cur => [[0, 'Automatic'], [3, '3 Mbps (small files)'], [6, '6 Mbps'], [10, '10 Mbps'], [16, '16 Mbps'], [25, '25 Mbps'], [40, '40 Mbps (4K)'], [60, '60 Mbps (4K, very large files)']].map(([v, l]) => opt(v, l, v === cur)).join('');
  const hs = cur => [[0, 'Same as program'], [1440, '1440 lines'], [1080, '1080 lines'], [720, '720 lines'], [540, '540 lines'], [360, '360 lines']].map(([v, l]) => opt(v, l, v === (cur || 0))).join('');
  const pics = cur => opt('pgm', 'Program (16:9)', cur !== 'vertical') + opt('vertical', 'Vertical 9:16', cur === 'vertical');
  d.innerHTML = `<h2>Record</h2><div class="lcd">
    <label class="lchk"><input type="radio" name="rmode" value="server" ${S.rec.mode === 'server' ? 'checked' : ''}> Save to the TallyStudio/recordings folder (MP4 with FFmpeg)</label>
    <label class="lchk"><input type="radio" name="rmode" value="browser" ${S.rec.mode === 'browser' ? 'checked' : ''}> Download from the browser when recording stops</label>
    <div class="cols2"><label class="lf">Picture <select id="rV">${opt('pgm', 'Program (16:9)', S.rec.video !== 'vertical')}${opt('vertical', 'Vertical 9:16', S.rec.video === 'vertical')}</select></label>
    <label class="lf">Sound <select id="rAu">${busOpts(S.rec.audio)}</select></label>
    <label class="lf">Quality <select data-o="mbps">${mb(O.mbps)}</select></label><label class="lf">Size <select data-o="size">${hs(O.size)}</select></label>
    <label class="lf">Sound quality <select data-o="abit">${[128, 192, 256, 320].map(v => opt(v, v + ' kbps', v === O.abit)).join('')}</select></label>
    <label class="lf">Cut into files of <select data-o="split">${[[0, 'Any length (one file)'], [5, '5 minutes'], [10, '10 minutes'], [15, '15 minutes'], [30, '30 minutes'], [60, '1 hour']].map(([v, l]) => opt(v, l, v === O.split)).join('')}</select></label>
    <label class="lf">File name <input type="text" id="rName" maxlength="40" value="${esc(O.name)}" placeholder="tally"></label></div>
    <label class="lchk"><input type="checkbox" data-o="wav" ${O.wav ? 'checked' : ''}> Also save the sound as a WAV file for editing</label>
    <p class="hint" id="rSize"></p>
    <div class="sec"><label class="lchk"><input type="checkbox" data-o2="on" ${O2.on ? 'checked' : ''}> Record a second file at the same time</label>
      <div class="cols2" id="r2Box"><label class="lf">Picture <select data-o2="video">${pics(O2.video)}</select></label><label class="lf">Sound <select data-o2="audio">${busOpts(O2.audio)}</select></label>
      <label class="lf">Quality <select data-o2="mbps">${mb(O2.mbps)}</select></label><label class="lf">Size <select data-o2="size">${hs(O2.size)}</select></label></div></div>
    <div class="sec"><p class="sectitle">Status</p><div class="sstat" id="rStat"></div></div>
    <div class="sec"><p class="sectitle">MultiCorder</p>
      <p class="hint">Records each chosen input to its own file at the same time (cameras record their own feed, other inputs as drawn), for editing later. Files go to the recordings folder.</p>
      <div class="libsel" id="mcList">${S.inputs.filter(i => i.type !== 'replay').map(i => `<label><input type="checkbox" value="${esc(i.id)}" ${S.mc.inputs.includes(i.id) ? 'checked' : ''}> ${inputNum(i.id)}: ${esc(i.name)}</label>`).join('') || '<span class="hint">No inputs yet.</span>'}</div>
      <label class="lchk"><input type="checkbox" id="mcWith" ${S.mc.withRecord ? 'checked' : ''}> Start and stop together with Record</label>
      <div class="lbtns"><button class="lbtn" id="mcGo">Start MultiCorder</button><span class="hint" id="mcStat"></span></div></div>
    <div class="sec"><p class="sectitle">Recent recordings</p><div class="plist" id="rList"><span class="hint">Loading…</span></div></div>
  </div><div class="row-end"><button class="k" id="rClose">Close</button><button class="k red" id="rGo">Start recording</button></div>`;
  d.querySelectorAll('[name=rmode]').forEach(r => r.addEventListener('change', () => { if (!out.recording()) { S.rec.mode = r.value; changed(); } else toast('Stop recording before changing where it saves.'); }));
  $('#rClose', d).addEventListener('click', () => d.close());
  $('#rGo', d).addEventListener('click', () => out.toggleRecord());
  $('#rV', d).addEventListener('change', e => { S.rec.video = e.target.value; changed(); });
  $('#rAu', d).addEventListener('change', e => { S.rec.audio = e.target.value; changed(); });
  $('#rName', d).addEventListener('input', e => { O.name = e.target.value.trim(); changed(); sizes(); });
  const val = el => (el.type === 'checkbox' ? el.checked : /^\d+$/.test(el.value) ? +el.value : el.value);
  d.querySelectorAll('[data-o]').forEach(el => el.addEventListener('change', () => { O[el.dataset.o] = val(el); changed(); sizes(); }));
  d.querySelectorAll('[data-o2]').forEach(el => el.addEventListener('change', () => { O2[el.dataset.o2] = val(el); changed(); sizes(); }));
  const sizes = () => {
    $('#r2Box', d).classList.toggle('hidden', !O2.on);
    const m = out.recMbps(O) + (O2.on ? out.recMbps(O2) : 0), gb = (m + O.abit / 1000) * 3600 / 8000, free = sys && sys.free ? +sys.free : 0;
    $('#rSize', d).textContent = `About ${gb.toFixed(1)} GB an hour${free ? `; ${free.toFixed(1)} GB is free, enough for about ${free / gb < 1 ? Math.round(free / gb * 60) + ' minutes' : (free / gb).toFixed(1) + ' hours'}` : ''}. Changes apply to the next recording.${O.split && S.rec.mode === 'server' ? ' It is recorded in one go and cut into files when you stop, so nothing is missing between them.' : ''}`;
  };
  sizes();
  d.querySelectorAll('#mcList input').forEach(c => c.addEventListener('change', () => { S.mc.inputs = [...d.querySelectorAll('#mcList input:checked')].map(x => x.value); changed(); }));
  $('#mcWith', d).addEventListener('change', e => { S.mc.withRecord = e.target.checked; changed(); });
  $('#mcGo', d).addEventListener('click', () => out.toggleMulti());
  openRefresh = () => {
    $('#rStat', d).textContent = (out.recording() ? 'Recording ' + fmtTime((Date.now() - S.rec.t0) / 1000, true) : 'Not recording') + (S.rec.msg ? '\n' + S.rec.msg : '');
    $('#rGo', d).textContent = out.recording() ? 'Stop recording' : 'Start recording';
    $('#mcGo', d).textContent = out.multiOn() ? 'Stop MultiCorder' : 'Start MultiCorder';
    $('#mcGo', d).className = 'lbtn' + (out.multiOn() ? ' danger' : '');
    $('#mcStat', d).textContent = out.multiOn() ? 'Recording ' + fmtTime((Date.now() - S.mc.t0) / 1000, true) : (S.mc.msg || '');
  };
  openRefresh();
  d.showModal();
  try {
    const list = await (await fetch('/api/recordings')).json();
    $('#rList', d).innerHTML = list.sort((a, b) => b.mtime - a.mtime).slice(0, 12).map(f => `<div><span>${esc(f.name)}</span><a class="lbtn" href="${esc(f.url)}" target="_blank" rel="noopener">Open</a></div>`).join('') || '<span class="hint">Nothing recorded yet.</span>';
  } catch (e) { $('#rList', d).innerHTML = '<span class="hint">The server is offline.</span>'; }
}

/* ---------- settings ---------- */
function settingsDialog() {
  const d = dlg('settingsDlg');
  const res = [[960, 540], [1280, 720], [1920, 1080], [2560, 1440], [3840, 2160]], E = out.ENG;
  const sizeNote = h => h === 2160 ? ' (4K)' : h === 1440 ? ' (1440p)' : h === 1080 ? ' (Full HD)' : '';
  d.innerHTML = `<h2>Settings</h2><div class="lcd">
    <label class="lf">Output size <select id="xRes">${res.map(([w, h]) => opt(w + 'x' + h, `${w} x ${h}${sizeNote(h)}`, w === S.W)).join('')}</select></label>
    <label class="lf">Frame rate <select id="xFps">${[25, 30, 50, 60].map(f => opt(f, f + ' fps', f === S.fps)).join('')}</select></label>
    <p class="hint">Stop streaming and recording before changing the output size or frame rate. 4K needs a computer with a recent graphics chip and a fast disk; an hour of 4K recording takes about 18 GB.</p>
    <label class="lf">Video engine <select id="xEng">${opt('on', 'Graphics chip (C++ engine)', out.engineWanted())}${opt('off', "Browser encoder", !out.engineWanted())}</select></label>
    <p class="hint" id="xEngS">${E.info && E.info.ok ? `${esc(E.info.gpu)}: up to ${E.info.max === 2160 ? '4K' : E.info.max + ' lines'}.${E.bad ? ' It stopped earlier: ' + esc(E.bad) + ' Choose it again to retry.' : ''}` : NET.info && NET.info.engine ? 'Not available on this computer: ' + esc(NET.info.engine.why || '') : 'The C++ engine comes with the Tally Studio desktop app.'}</p>
    <label class="lf">Pictures on this screen <select id="xMode">${Object.entries(out.MODES).map(([k, v]) => opt(k, v[0], k === out.screenMode())).join('')}</select></label>
    <label class="lf">Ask before stopping <select id="xAsk">${opts({ stream: 'A stream', both: 'A stream or a recording', none: 'Never' }, askStop())}</select></label>
    <div class="sec"><p class="sectitle">Server</p><div class="sstat">${NET.info ? `FFmpeg: ${NET.info.ffmpeg ? 'found' : 'not found'}\nHTTPS for guests: ${NET.info.httpsPort ? 'port ' + NET.info.httpsPort : 'off'}\nRemote PIN: ${NET.info.pin ? 'on' : 'off (set "pin" in config.json)'}` : 'Offline. Start the server with start.bat.'}</div></div>
  </div><div class="row-end"><button class="k" id="xClose">Close</button><button class="k green" id="xApply">Apply</button></div>`;
  $('#xClose', d).addEventListener('click', () => d.close());
  $('#xApply', d).addEventListener('click', () => {
    const [w, h] = $('#xRes', d).value.split('x').map(Number), f = +$('#xFps', d).value;
    if ((w !== S.W || h !== S.H || f !== S.fps) && (out.recording() || out.streaming())) { toast('Stop streaming and recording first.'); return; }
    out.setEngineWanted($('#xEng', d).value === 'on'); out.setScreenMode($('#xMode', d).value); localStorage.setItem('tally-ask-stop', $('#xAsk', d).value); H.setResolution(w, h, f); d.close();
  });
  d.showModal();
}

/* ---------- projects ---------- */
async function newProject() {
  if (out.recording() || out.streaming()) { toast('Stop recording and streaming first.'); return; }
  if (!confirm('Start an empty project? The current setup is replaced. Save it first if you want to keep it.')) return;
  await load({ inputs: [], settings: { W: S.W, H: S.H, fps: S.fps } }); S.project = 'autosave'; changed();
}
async function openProject(name) {
  if (out.recording() || out.streaming()) { toast('Stop recording and streaming first.'); return false; }
  if (!confirm(unsaved() ? `Open "${name}"? This project has changes that are not saved. They will be lost.` : `Open "${name}"? It replaces the current setup.`)) return false;
  const data = await fetchProject(name); if (!data) throw new Error('Could not read that project.');
  await load(data); S.project = name; changed(); toast('Opened ' + name); return true;
}
async function recentMenu(btn) {
  const l = (await listProjects()).filter(n => n !== 'autosave').slice(0, 10);
  popMenu(btn, l.length ? l.map(n => [n, n === S.project ? null : () => openProject(n).catch(e => toast(e.message))]) : [['No saved projects yet', null]]);
}
async function saveAs() { await projectDialog(); const n = $('#pName'); n.focus(); n.select(); }
async function saveCurrent() {
  if (!S.project || S.project === 'autosave') { projectDialog(); return; }
  try { await saveProject(S.project); toast('Saved ' + S.project); } catch (e) { toast('Could not save: ' + (e.message || e)); }
}
/* The desktop app calls this when its window is being closed. Resolves to true when it may close. */
export async function askBeforeClose() {
  if (!unsaved()) { try { await finishClosing(true); } catch (e) { } return true; }
  const named = S.project && S.project !== 'autosave', taken = (await listProjects()).map(n => n.toLowerCase());
  const day = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  let name = `Show ${day}`; for (let k = 2; taken.includes(name.toLowerCase()); k++) name = `Show ${day} (${k})`;
  const d = dlg('closeDlg');
  d.innerHTML = `<h2>Save before closing?</h2><div class="lcd">
    <p>${named ? `You changed <b>${esc(S.project)}</b> since it was last saved.` : 'This project has changes that are not saved.'}</p>
    ${named ? '' : `<label class="lf">Name <input type="text" id="qName" maxlength="60" value="${esc(name)}"></label>`}
    <p class="hint">Don't save goes back to the ${named ? 'last saved version' : 'setup you started with'}. Recordings and media files are always kept.</p>
    <p class="hint warnline" id="qMsg" role="alert"></p>
  </div><div class="row-end"><button class="k sp" id="qCancel">Cancel</button><button class="k" id="qNo">Don't save</button><button class="k green" id="qYes">Save</button></div>`;
  return new Promise(res => {
    let sure = '';
    const say = m => { $('#qMsg', d).textContent = m; }, end = ok => { d._onClose = null; if (d.open) d.close(); res(ok); };
    const hold = on => d.querySelectorAll('button').forEach(b => { b.disabled = on; });
    const save = async () => {
      const n = named ? S.project : $('#qName', d).value.trim().replace(/[^\w.\- ()]/g, '_');
      if (!n || /^\.+$/.test(n) || n.toLowerCase() === 'autosave') { say('Type a name for this project.'); $('#qName', d).focus(); return; }
      if (!named && taken.includes(n.toLowerCase()) && sure !== n) { sure = n; say(`There is already a project called "${n}". Press Save again to replace it.`); return; }
      hold(true);
      try { await saveProject(n); await finishClosing(true); end(true); } catch (e) { hold(false); say('Could not save: ' + (e.message || e)); }
    };
    $('#qYes', d).addEventListener('click', save);
    $('#qNo', d).addEventListener('click', async () => { hold(true); try { await finishClosing(false); } catch (e) { } end(true); });
    $('#qCancel', d).addEventListener('click', () => end(false));
    if (!named) $('#qName', d).addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
    d._onClose = () => end(false); // Escape
    d.showModal();
    if (named) $('#qYes', d).focus(); else $('#qName', d).select();
  });
}
async function projectDialog() {
  const d = dlg('projDlg', 'wide');
  d.innerHTML = `<h2>Project</h2><div class="lcd">
    <p class="hint">Your work is saved automatically. Save a named copy to keep a setup for a show.</p>
    <div class="urlrow"><input type="text" id="pName" maxlength="60" value="${esc(S.project === 'autosave' ? '' : S.project)}" placeholder="Show name" style="flex:1;background:#111820;border:1px solid var(--lcd-line);border-radius:3px;min-height:34px;padding:0 8px;color:var(--lcd-ink)"><button class="lbtn on" id="pSave">Save</button></div>
    <div class="sec"><p class="sectitle">Saved projects</p><div class="plist" id="pList"><span class="hint">Loading…</span></div></div>
    <div class="sec lbtns"><button class="lbtn" id="pDemo">New demo project</button><button class="lbtn" id="pEmpty">New empty project</button><button class="lbtn" id="pExport">Export file</button><label class="lbtn" style="display:inline-flex;align-items:center">Import file<input type="file" id="pImport" accept=".json,application/json" hidden></label></div>
  </div><div class="row-end"><button class="k" id="pClose">Close</button></div>`;
  const busy = async (fn) => { try { await fn(); } catch (e) { toast(e.message || String(e)); } };
  const fill = async () => {
    const list = (await listProjects()).filter(n => n !== 'autosave');
    $('#pList', d).innerHTML = list.map(n => `<div><span>${esc(n)}</span><button class="lbtn" data-load="${esc(n)}">Load</button><button class="lbtn danger" data-del="${esc(n)}">Delete</button></div>`).join('') || '<span class="hint">No saved projects yet.</span>';
    d.querySelectorAll('[data-load]').forEach(b => b.addEventListener('click', () => busy(async () => {
      if (await openProject(b.dataset.load)) d.close();
    })));
    d.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => busy(async () => {
      if (!confirm(`Delete the saved project "${b.dataset.del}"? This can't be undone.`)) return;
      await deleteProject(b.dataset.del); fill();
    })));
  };
  $('#pSave', d).addEventListener('click', () => busy(async () => {
    const n = $('#pName', d).value.trim(); if (!n) { toast('Type a name first.'); return; }
    if (n !== S.project && (await listProjects()).some(x => x.toLowerCase() === n.toLowerCase()) && !confirm(`Replace the saved project "${n}"?`)) return;
    await saveProject(n); changed(); toast('Saved ' + n); fill();
  }));
  $('#pDemo', d).addEventListener('click', () => busy(async () => { if (!confirm('Start a new demo project? The current setup is replaced.')) return; d.close(); await load(demoProject()); S.project = 'autosave'; }));
  $('#pEmpty', d).addEventListener('click', () => busy(async () => { if (!confirm('Start an empty project? The current setup is replaced.')) return; d.close(); await load({ inputs: [], settings: { W: S.W, H: S.H, fps: S.fps } }); S.project = 'autosave'; }));
  $('#pExport', d).addEventListener('click', () => download(new Blob([JSON.stringify(serialize(), null, 1)], { type: 'application/json' }), `tally-project-${stamp()}.json`));
  $('#pImport', d).addEventListener('change', e => busy(async () => {
    const f = e.target.files[0]; if (!f) return;
    const data = JSON.parse(await f.text());
    d.close(); await load(data); toast('Imported ' + f.name);
  }));
  $('#pClose', d).addEventListener('click', () => d.close());
  d.showModal();
  fill();
}

/* ---------- connect ---------- */
function copy(text) {
  if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => toast('Copied'), () => toast(text));
  else toast(text);
}
function connectDialog() {
  const d = dlg('connectDlg', 'wide');
  const inf = NET.info;
  const ips = inf && inf.ips.length ? inf.ips : ['localhost'];
  const port = (inf && inf.port) || location.port;
  const row = (label, url) => `<div class="lf">${label}<div class="urlrow"><code>${esc(url)}</code><button class="lbtn" data-copy="${esc(url)}">Copy</button><a class="lbtn" href="${esc(url)}" target="_blank" rel="noopener">Open</a></div></div>`;
  d.innerHTML = `<h2>Connect devices</h2><div class="lcd">
    <p class="hint">Phones, tablets and other computers on the same Wi-Fi or network can use these links.</p>
    <p class="hint"><b>Tally Switcher:</b> start the Tally Switcher app on any computer on this Wi-Fi. It finds this studio by itself, or type <code>${esc(ips[0])}:${esc(port)}</code> into it.${S.clients.switcher ? ` ${S.clients.switcher} switcher${S.clients.switcher > 1 ? 's' : ''} connected now.` : ''}</p>
    ${ips.map(ip => row('Remote controller', `http://${ip}:${port}/remote/`)).join('')}
    ${ips.map(ip => row('Tally light', `http://${ip}:${port}/remote/#tally`)).join('')}
    ${inf && inf.httpsPort ? ips.map(ip => row('Remote guest', `https://${ip}:${inf.httpsPort}/guest/`)).join('') : '<p class="hint">Remote guests need HTTPS. The server makes a certificate automatically when OpenSSL is available.</p>'}
    ${row('HTTP API', `http://${ips[0]}:${port}/api/?Function=Cut`)}
    <p class="hint">Guests see a certificate warning the first time because the certificate is made on this computer. They can continue past it. ${inf && inf.pin ? 'A PIN is required for remotes.' : 'Anyone on your network can open the controller. Set "pin" in config.json to require a PIN.'}</p>
    <p class="hint">Bitfocus Companion, Stream Deck and other tools can send HTTP GET requests to the API, for example <code>/api/?Function=OverlayIn&amp;Channel=1&amp;Input=4</code>. Every function is listed under Help.</p>
  </div><div class="row-end"><button class="k" id="cClose">Close</button></div>`;
  d.querySelectorAll('[data-copy]').forEach(b => b.addEventListener('click', () => copy(b.dataset.copy)));
  $('#cClose', d).addEventListener('click', () => d.close());
  d.showModal();
}

/* ---------- help ---------- */
function helpDialog() {
  const d = dlg('helpDlg', 'wide');
  const fns = Object.keys(FUNCTIONS).sort();
  d.innerHTML = `<h2>Shortcuts</h2>
  <table class="kb">${KEYS.filter(k => keyOf(k)).map(k => `<tr><td><kbd>${esc(showKey(keyOf(k)))}</kbd></td><td>${esc(k.label)}</td></tr>`).join('')}
    <tr><td><kbd>Ctrl + Z</kbd> <kbd>Ctrl + Y</kbd></td><td>Undo and redo changes to the setup. Switching is never undone.</td></tr><tr><td><kbd>Ctrl + S</kbd></td><td>Save</td></tr>
  </table>
  <p>Change any key under Automate, Studio keys. Click an input to put it in Preview; double-click it for its settings.</p>
  <p>Drag the T-bar and faders, or focus them and use the arrow keys. Double-click a fader to reset it to 0 dB. Right-click an input to fold it to a thin strip, and again to open it; its cog opens the settings. Shift-click an overlay number on an input to cut it on without a fade.</p>
  <h2>HTTP function API</h2>
  <p>Call <code>http://this-computer:${location.port}/api/?Function=Name&amp;Input=3&amp;Value=…</code>. Inputs can be a number, a name or an id. <code>/api/state</code> returns the full state as JSON and <code>/api/tally</code> returns which inputs are on program and preview, which suits DIY tally lights.</p>
  <ul class="fnlist">${fns.map(f => `<li>${esc(f)}</li>`).join('')}</ul>
  <p>Parameters: <code>Input</code>, <code>Value</code>, <code>Channel</code> (overlay 1–4), <code>Field</code> (title field: name, title, text, label, headline, sub, teamA, teamB, period), <code>Team</code> (A or B), <code>Style</code>, <code>Duration</code> (ms).</p>
  <h2>Going live</h2>
  <p>Stream sends program through FFmpeg to RTMP or SRT servers such as YouTube, Facebook and Twitch. Record saves MP4 files in the recordings folder. External opens a clean program window for a projector or a second monitor; for a virtual webcam, capture that window in OBS and use its virtual camera.</p>
  <div class="row-end"><button class="k" id="hClose">Close</button></div>`;
  $('#hClose', d).addEventListener('click', () => d.close());
  d.showModal();
}
