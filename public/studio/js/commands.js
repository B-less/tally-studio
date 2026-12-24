// One command dispatcher for keyboard, panel, remote controller and the HTTP function API.
import { goShot, shotName } from './vset.js';
import { setTitleText, titleFields } from './gtitle.js';
import { S, findInput, STYLES, WIPES, BANK, OVL_COUNT } from './state.js';
import { clamp, changed } from './util.js';
import * as sw from './switcher.js';
import * as media from './media.js';
import * as out from './outputs.js';
import { liveParts, cdRun, cdReset, cdSet, tickerRun, tickerOn } from './design.js';
import { ptz } from './ptz.js';
import * as auto from './automation.js';
import { photosGo } from './photos.js';
import { D as DRAW, DRAW_TOOLS, drawMode, drawUndo, drawClear } from './telestrator.js';

const num = (v, d = 0) => { const n = parseFloat(v); return Number.isFinite(n) ? n : d; };
function inp(a, fallbackPreview = false) {
  const i = findInput(a.input);
  if (i) return i;
  if (fallbackPreview) return findInput(String(S.inputs.findIndex(x => x.id === S.pvw) + 1));
  throw new Error('Input not found: ' + (a.input ?? '(none)'));
}
const busName = v => { const b = String(v ?? 'A').trim().toUpperCase().replace(/^BUS/, ''); return b === 'M' || b === 'MASTER' ? 'M' : (S.buses[b] ? b : 'A'); };
const chan = a => clamp(Math.round(num(a.channel ?? a.value, 1)), 1, OVL_COUNT) - 1;
const onOff = (v, cur) => { const s = String(v ?? '').toLowerCase(); if (s === 'on' || s === 'true' || s === '1') return true; if (s === 'off' || s === 'false' || s === '0') return false; return !cur; };
function transOpts(a) {
  const o = {};
  if (a.style && STYLES[String(a.style).toLowerCase()]) o.style = String(a.style).toLowerCase();
  if (a.wipe && WIPES[String(a.wipe).toLowerCase()]) o.wipe = String(a.wipe).toLowerCase();
  if (a.duration != null) o.rate = num(a.duration, 1000) / 1000;
  if (a.rate != null) o.rate = num(a.rate, 1);
  return Object.keys(o).length ? o : null;
}
function setTitleField(i, field, value) {
  if (i.type === 'gt') { setTitleText(i, field, value); return; }
  const T = i.title, f = String(field || '').toLowerCase();
  const map = { name: 'name', title: 'title', text: 'text', label: 'label', headline: 'headline', sub: 'sub', teama: 'teamA', teamb: 'teamB',
    scorea: 'scoreA', scoreb: 'scoreB', period: 'period', accent: 'accent', cdlabel: 'cdLabel', speed: 'speed', bg: 'bg' };
  const key = map[f];
  // a ticker or fixed text placed on the canvas: by the name it has there
  const it = !key && T.template === 'canvas' && T.items.find(q => !q.bind && 'text' in q && (q.id === field || (q.name || '').toLowerCase() === f));
  if (it) { it.text = String(value ?? ''); return; }
  if (!key) throw new Error('Unknown title field ' + field);
  T[key] = key.startsWith('score') || key === 'speed' ? num(value, 0) : String(value ?? '');
}

// a countdown or ticker in a title: Part = its name on the canvas, its place (1, 2...) or nothing for the first one
function part(a, kind) {
  const i = inp(a);
  if (i.type === 'gt') { if (kind !== 'timer' || !titleFields(i).time) throw new Error('That title has no ' + (kind === 'timer' ? 'countdown' : 'ticker to pause')); i.gt.count = true; return i.gt.cd; }
  const l = liveParts(i.title).filter(p => p.kind === kind), q = String(a.part ?? '').trim();
  const p = q ? l.find(x => x.key === q) || l.find(x => x.name.toLowerCase() === q.toLowerCase()) || l[parseInt(q, 10) - 1] : l[0];
  if (!p) throw new Error(q ? `No ${kind === 'timer' ? 'countdown' : 'ticker'} called ${q} in that input` : `That input has no ${kind === 'timer' ? 'countdown' : 'ticker'}`);
  return kind === 'timer' ? p.cd : p.h;
}

export const FUNCTIONS = {
  // switching
  cut: () => sw.cut(),
  auto: a => sw.auto(transOpts(a)),
  fade: a => sw.auto(Object.assign({ style: 'mix' }, transOpts(a) || {})),
  transition: a => sw.auto(transOpts(a)),
  quickplay: a => sw.quick(clamp(Math.round(num(a.value, 1)), 1, 4) - 1),
  transition1: () => sw.quick(0), transition2: () => sw.quick(1), transition3: () => sw.quick(2), transition4: () => sw.quick(3),
  preview: a => sw.setPreview(inp(a).id),
  previewinput: a => sw.setPreview(inp(a).id),
  program: a => sw.setProgram(inp(a).id),
  cutdirect: a => sw.setProgram(inp(a).id),
  previewnext: () => { const k = S.inputs.findIndex(i => i.id === S.pvw); const n = S.inputs[(k + 1) % S.inputs.length]; n && sw.setPreview(n.id); },
  previewprevious: () => { const k = S.inputs.findIndex(i => i.id === S.pvw); const n = S.inputs[(k - 1 + S.inputs.length) % S.inputs.length]; n && sw.setPreview(n.id); },
  setstyle: a => { const s = String(a.value || '').toLowerCase(); if (STYLES[s]) S.style = s; },
  setwipe: a => { const s = String(a.value || '').toLowerCase(); if (WIPES[s]) S.wipe = s; },
  setrate: a => { S.rate = clamp(num(a.value, 1), 0.05, 10); },
  tbar: a => sw.tbarTo(num(a.value, 0) > 1 ? num(a.value) / 255 : num(a.value, 0), num(a.spring) === 1),
  nextbkgd: () => sw.toggleNext('bkgd'),
  nextkey: () => sw.toggleNext('key'),
  ftb: () => sw.toggleFtb(),
  fadetoblack: () => sw.toggleFtb(),
  bank: a => { const max = Math.max(0, Math.ceil(S.inputs.length / BANK) - 1); S.bank = clamp(Math.round(num(a.value, 1)) - 1, 0, max); },
  playin: a => { const i = inp(a, true); if (S.trans) return; sw.setPreview(i.id); media.restart(i); media.play(i); sw.auto(transOpts(a)); },
  // overlays
  overlayin: a => sw.ovlIn(chan(a), a.input ? inp(a).id : null),
  overlayout: a => sw.ovlOut(chan(a)),
  overlay: a => sw.ovlToggle(chan(a), a.input ? inp(a).id : null),
  overlaytoggle: a => sw.ovlToggle(chan(a), a.input ? inp(a).id : null),
  overlaycut: a => sw.ovlToggle(chan(a), a.input ? inp(a).id : null, true),
  overlayassign: a => sw.ovlAssign(chan(a), a.input ? inp(a).id : null),
  overlayoffall: () => sw.ovlOffAll(),
  activeinput: a => sw.setProgram(inp(a).id),
  fadetoblackon: () => { if (!S.ftb.on) sw.toggleFtb(); },
  fadetoblackoff: () => { if (S.ftb.on) sw.toggleFtb(); },
  // audio
  mute: a => { inp(a).audio.mute = true; },
  unmute: a => { inp(a).audio.mute = false; },
  togglemute: a => { const i = inp(a); i.audio.mute = !i.audio.mute; },
  setvolume: a => { inp(a).audio.db = clamp(num(a.value, 0), -60, 12); },
  volumestep: a => { const i = inp(a); i.audio.db = clamp(i.audio.db + num(a.value, 1), -60, 12); },
  setbalance: a => { inp(a).audio.bal = clamp(num(a.value, 0), -1, 1); },
  audiofollowvideo: a => { const i = inp(a); i.audio.afv = onOff(a.value, i.audio.afv); },
  setmastervolume: a => { S.masterDb = clamp(num(a.value, 0), -60, 12); },
  audiobuson: a => { const i = inp(a), b = busName(a.value); if (!i.audio.buses.includes(b)) i.audio.buses += b; },
  audiobusoff: a => { const i = inp(a), b = busName(a.value); i.audio.buses = i.audio.buses.split(b).join(''); },
  audiobustoggle: a => { const i = inp(a), b = busName(a.value); i.audio.buses = i.audio.buses.includes(b) ? i.audio.buses.split(b).join('') : i.audio.buses + b; },
  setbusvolume: a => { const b = busName(a.bus); if (b !== 'M') S.buses[b].db = clamp(num(a.value, 0), -60, 12); else S.masterDb = clamp(num(a.value, 0), -60, 12); },
  busmute: a => { const b = busName(a.value); if (b !== 'M') S.buses[b].mute = onOff(a.mute, S.buses[b].mute); },
  solo: a => { const i = inp(a); i.audio.solo = onOff(a.value, i.audio.solo); },
  soloalloff: () => S.inputs.forEach(i => { i.audio.solo = false; }),
  setdelay: a => { inp(a).audio.delay = clamp(num(a.value, 0), 0, 1000); },
  eq: a => { const e = inp(a).audio.eq; e.on = onOff(a.value, e.on); },
  compressor: a => { const c = inp(a).audio.comp; c.on = onOff(a.value, c.on); },
  noisegate: a => { const g = inp(a).audio.gate; g.on = onOff(a.value, g.on); },
  listen: a => { const b = String(a.value || 'M').toUpperCase(); S.listen = b === 'M' || S.buses[b] ? b : 'M'; S.monitor = true; },
  masterstep: a => { S.masterDb = clamp(S.masterDb + num(a.value, 1), -60, 12); },
  monitor: a => { S.monitor = onOff(a.value, S.monitor); },
  // playback
  play: a => media.play(inp(a)),
  pause: a => media.pause(inp(a)),
  playpause: a => media.togglePlay(inp(a)),
  restart: a => { const i = inp(a); media.restart(i); },
  loop: a => { const i = inp(a); media.setLoop(i, onOff(a.value, i.loop)); },
  nextitem: a => media.nextItem(inp(a), 1),
  previousitem: a => media.nextItem(inp(a), -1),
  seek: a => media.seek(inp(a), clamp(num(a.value, 0), 0, 1)),
  selectitem: a => { const i = inp(a), n = Math.max(0, Math.round(num(a.value, 1)) - 1); if (i.type === 'photos') photosGo(i, n); else if (i.type === 'list') media.nextItem(i, n - i.list.index); },
  setdelayseconds: a => { const i = inp(a); if (i.type !== 'delay') throw new Error('That input is not a video delay'); i.delay.sec = clamp(num(a.value, 5), 0.5, 60); },
  // drawing on program
  draw: a => drawMode(onOff(a.value, DRAW.on)), drawclear: () => drawClear(), drawundo: () => drawUndo(),
  drawtool: a => { const k = String(a.value || '').toLowerCase(); if (!DRAW_TOOLS[k]) throw new Error('Unknown drawing tool'); DRAW.tool = k; },
  // titles
  settext: a => setTitleField(inp(a), a.field || a.selectedname || 'name', a.value),
  scoreadd: a => { const i = inp(a), T = i.title, team = String(a.team || 'A').toUpperCase() === 'B' ? 'scoreB' : 'scoreA'; T[team] = Math.max(0, T[team] + num(a.value, 1)); },
  scoreset: a => { const i = inp(a), team = String(a.team || 'A').toUpperCase() === 'B' ? 'scoreB' : 'scoreA'; i.title[team] = Math.max(0, num(a.value, 0)); },
  scorereset: a => { const T = inp(a).title; T.scoreA = 0; T.scoreB = 0; },
  setshot: a => {
    const i = inp(a), v = String(a.value ?? '').trim(); if (!i.vs) throw new Error('That input is not a virtual set');
    const k = /^\d+$/.test(v) ? v - 1 : i.vs.shots.findIndex(s => [s.name, shotName(s.name)].some(n => n.toLowerCase() === v.toLowerCase()));
    if (!i.vs.shots[k]) throw new Error('No shot ' + v + ' in that set'); goShot(i, k);
  },
  countdownstart: a => cdRun(part(a, 'timer'), true),
  countdownstop: a => cdRun(part(a, 'timer'), false),
  countdowntoggle: a => { const c = part(a, 'timer'); cdRun(c, !c.run); },
  countdownreset: a => cdReset(part(a, 'timer')),
  countdownset: a => { const c = part(a, 'timer'); c.run = false; cdSet(c, num(a.value, 300)); },
  ticker: a => { const h = part(a, 'ticker'); tickerRun(h, onOff(a.value, tickerOn(h))); },
  // automation
  scriptstart: a => { if (!auto.runScript(a.value ?? a.name)) throw new Error('No script called ' + (a.value ?? a.name)); },
  scriptstop: a => auto.stopScript(String(a.value ?? a.name ?? '')),
  scriptstopall: () => auto.stopAll(),
  scriptstartdynamic: a => auto.runLines(String(a.value || '').replace(/\\n|;/g, '\n')),
  go: a => auto.go(inp(a, true)),
  shortcut: a => { if (!auto.runShortcutById(a.value ?? a.name)) throw new Error('No shortcut ' + (a.value ?? a.name)); },
  // PTZ cameras (Input = the camera input)
  ptzmove: a => ptz(inp(a), 'move', { dir: a.dir || a.direction || 'stop', speed: a.value != null ? clamp(num(a.value, 0.5) > 1 ? num(a.value) / 100 : num(a.value), 0.05, 1) : undefined }),
  ptzmoveup: a => ptz(inp(a), 'move', { dir: 'up' }), ptzmovedown: a => ptz(inp(a), 'move', { dir: 'down' }),
  ptzmoveleft: a => ptz(inp(a), 'move', { dir: 'left' }), ptzmoveright: a => ptz(inp(a), 'move', { dir: 'right' }),
  ptzmovestop: a => ptz(inp(a), 'stop'),
  ptzzoomin: a => ptz(inp(a), 'zoomin'), ptzzoomout: a => ptz(inp(a), 'zoomout'), ptzzoomstop: a => ptz(inp(a), 'zoomstop'),
  ptzfocusauto: a => ptz(inp(a), 'focusauto'), ptzhome: a => ptz(inp(a), 'home'),
  ptzpreset: a => ptz(inp(a), 'recall', { preset: Math.max(0, num(a.value, 1) - 1) }),
  ptzstorepreset: a => ptz(inp(a), 'store', { preset: Math.max(0, num(a.value, 1) - 1) }),
  // outputs
  startrecording: () => out.startRecord(),
  stoprecording: () => out.stopRecord(),
  togglerecording: () => out.toggleRecord(),
  startstreaming: () => out.startStream(),
  stopstreaming: () => out.stopStream(),
  togglestreaming: () => out.toggleStream(),
  autoquality: a => out.setAutoQuality(a.value == null || a.value === '' ? !out.autoQuality() : !/^(0|off|false|no)$/i.test(a.value)),
  snapshot: () => out.snapshot(),
  // replay
  replaymark: a => sw.replayMark(num(a.value, S.replay.lastMark)),
  replayplay: a => sw.replayPlay(a.value != null ? num(a.value, 1) > 2 ? num(a.value) / 100 : num(a.value, 1) : null),
  replaypause: () => sw.replayPause(),
  replaylive: () => sw.replayLive(),
  replaymarkin: () => sw.replayMarkIn(),
  replaymarkout: () => sw.replayMarkOut(),
  replayplayevent: a => sw.replayPlayEvent(a.value ?? 1, a.speed != null ? num(a.speed) > 2 ? num(a.speed) / 100 : num(a.speed) : null),
  replayplayallevents: a => sw.replayPlayAll(a.value != null ? num(a.value) > 2 ? num(a.value) / 100 : num(a.value) : null),
  replayplayalleventstooutput: a => sw.replayPlayAll(a.value != null ? num(a.value) > 2 ? num(a.value) / 100 : num(a.value) : null),
  replaydeleteevent: a => sw.replayDeleteEvent(a.value),
  replayangle: a => sw.replayAngle(num(a.value, 1) - 1),
  replayquadview: a => sw.replayQuad(a.value == null ? null : onOff(a.value, S.replay.quad)),
  replayspeed: a => { S.replay.speed = clamp(num(a.value, 1) > 2 ? num(a.value) / 100 : num(a.value, 1), 0.1, 2); }
};

// vMix-style names: OverlayInput1In, OverlayInput3Out, OverlayInput2 (toggle), OverlayInput4Off, and one function per transition style
for (let n = 1; n <= OVL_COUNT; n++) {
  FUNCTIONS['overlayinput' + n] = a => sw.ovlToggle(n - 1, a.input ? inp(a).id : null);
  FUNCTIONS['overlayinput' + n + 'in'] = a => sw.ovlIn(n - 1, a.input ? inp(a).id : null);
  FUNCTIONS['overlayinput' + n + 'out'] = () => sw.ovlOut(n - 1);
  FUNCTIONS['overlayinput' + n + 'off'] = () => sw.ovlOut(n - 1, true);
}
for (const k of Object.keys(STYLES)) if (!FUNCTIONS[k]) FUNCTIONS[k] = a => sw.auto(Object.assign({ style: k }, transOpts(a) || {}));

export function exec(fn, args = {}) {
  const f = FUNCTIONS[String(fn || '').toLowerCase()];
  if (!f) return { ok: false, error: 'Unknown function ' + fn };
  const a = {};
  for (const [k, v] of Object.entries(args || {})) a[k.toLowerCase()] = v;
  try { f(a); changed(); return { ok: true }; }
  catch (e) { return { ok: false, error: e.message }; }
}
