// Link to the server: remote commands, state publishing, thumbnails, levels, tally, remote guests (WebRTC).
import { titleFields } from './gtitle.js';
import { titleParts, liveParts, tickerOn } from './design.js';
import { connect } from '/shared/link.js';
import { runningNames } from './automation.js';
import { S, getInput, inputNum, tally, newInput, videoEl } from './state.js';
import { bus, changed, toast, mk } from './util.js';
import { exec } from './commands.js';
import { setStream, teardown } from './media.js';
import { A, minusFor, dropMinus, hasAudio } from './audio.js';
import { R, cdLeft } from './render.js';
import { replayBuffered } from './replay.js';
import { setLink, onOutStatus, programStream, setEngineInfo, engineFailed, engineStats } from './outputs.js';

export let link = null;
export const NET = { status: 'connecting', info: null };
let addInputHook = null;
export function onAddInput(f) { addInputHook = f; }

export function startNet() {
  link = connect('studio', {
    name: 'Studio',
    onStatus: (st, m) => {
      NET.status = st;
      if (st === 'open') { NET.info = m.info; setEngineInfo(m.info.engine); }
      if (st === 'denied') toast(m.reason || 'The server refused this studio.', 10000);
      if (st === 'closed') { S.clients = { remote: 0, switcher: 0, guest: 0, tally: 0, output: 0 }; }
      changed();
      if (st === 'open') publish(true);
    },
    onMessage
  });
  setLink(link);
  bus.on('change', () => schedule());
  setInterval(() => publish(true), 1000);
  setInterval(sendLevels, 150);
  setInterval(sendThumbs, 450);
  return link;
}

function onMessage(m) {
  switch (m.t) {
    case 'cmd': {
      const r = exec(m.fn, m.args);
      if (!r.ok && m.from !== 'http') console.warn('Remote command failed:', m.fn, r.error);
      break;
    }
    case 'clients': S.clients = m.counts; changed(); break;
    case 'out-status': onOutStatus(m); break;
    case 'engine': if (NET.info) NET.info.engine = m.info; setEngineInfo(m.info); changed(); break;
    case 'engine-failed': engineFailed(m); break;
    case 'engine-stats': engineStats(m); break;
    case 'guest-join': guestJoin(m.id, m.name); break;
    case 'guest-leave': guestLeave(m.id); break;
    case 'guest-name': { const p = peers.get(m.id); const i = p && getInput(p.inputId); if (i && m.name) { i.name = m.name.slice(0, 24); changed(); } break; }
    case 'rtc': guestSignal(m.from, m.data); break;
  }
}

/* ---------- state for remotes ---------- */
let timer = 0, lastSig = '';
function schedule() { if (!timer) timer = setTimeout(() => { timer = 0; publish(false); }, 60); }
export function snapshotState() {
  const tl = tally();
  const n = id => (id ? inputNum(id) || null : null);
  return {
    inputs: S.inputs.map((i, k) => {
      const v = videoEl(i);
      const o = { n: k + 1, id: i.id, name: i.name, type: i.type, status: i.rt.status || '' };
      if (hasAudio(i)) o.audio = { db: i.audio.db, mute: i.audio.mute, afv: i.audio.afv };
      if (v && ['video', 'list', 'audiofile'].includes(i.type)) o.media = { playing: !v.paused, pos: v.currentTime || 0, dur: isFinite(v.duration) ? v.duration : 0, loop: i.loop, item: i.type === 'list' ? i.list.index + 1 : 0, items: i.type === 'list' ? i.list.items.length : 0 };
      if (i.type === 'photos') o.media = { playing: i.show.play, pos: 0, dur: 0, loop: i.show.loop, item: i.show.items.length ? i.show.index + 1 : 0, items: i.show.items.length };
      if (i.type === 'title') {
        const T = i.title;
        o.title = { template: T.template, name: T.name, title: T.title, text: T.text, label: T.label, headline: T.headline, sub: T.sub,
          teamA: T.teamA, teamB: T.teamB, scoreA: T.scoreA, scoreB: T.scoreB, period: T.period, cdLabel: T.cdLabel,
          parts: titleParts(T), live: Object.fromEntries(liveParts(T).map(p => [p.key, p.kind === 'timer' ? { run: p.cd.run, dur: p.cd.dur, left: Math.ceil(cdLeft(p)) } : { run: tickerOn(p.h) }])),
          ...(T.template === 'canvas' ? Object.fromEntries(T.items.filter(q => q.type === 'ticker' && !q.bind).map(q => [q.id, q.text])) : {}), cd: { dur: T.cd.dur, run: T.cd.run, left: Math.ceil(cdLeft(T)) } };
      }
      if (i.type === 'gt' && i.rt.doc) {
        const f = titleFields(i), c = i.gt.cd; // the same form as other titles, so the phone page can show it
        o.title = { template: 'vMix title', parts: { fields: f.texts.map((x, k) => ['#' + k, x.name, x.long]), timers: f.time ? [['main', 'Timer']] : [], tickers: [] }, live: { main: { run: c.run, dur: c.dur, left: Math.ceil(cdLeft(i.gt)) } }, ...Object.fromEntries(f.texts.map((x, k) => ['#' + k, x.value])) };
      }
      if (i.type === 'guest') o.guest = !!i.rt.guestId;
      return o;
    }),
    pgm: n(S.pgm), pvw: n(S.pvw),
    style: S.style, wipe: S.wipe, rate: S.rate, quick: S.quick,
    trans: !!S.trans, manual: !!(S.trans && S.trans.manual), p: S.trans ? S.p : 0, next: S.next, tbarBase: S.tbarBase,
    ovl: S.ovl.map(o => ({ input: n(o.input), onAir: o.onAir, moving: o.moving })),
    ftb: S.ftb.on, masterDb: S.masterDb, monitor: S.monitor, bank: S.bank,
    rec: { state: S.rec.state, t0: S.rec.t0 }, stream: { state: S.stream.state, t0: S.stream.t0, msg: S.stream.msg },
    replay: { state: S.replay.state, speed: S.replay.speed, buf: Math.round(replayBuffered() * 2) / 2, has: S.inputs.some(i => i.type === 'replay'), markIn: S.replay.markIn != null, events: S.replay.events.length, angles: (S.replay.sources || []).length, angle: S.replay.angle || 0, quad: !!S.replay.quad },
    mc: S.mc.state,
    buttons: S.shortcuts.filter(s => s.remote && s.action).map(s => ({ id: s.id, label: s.label || s.action.split('\n')[0].slice(0, 18) })),
    scripts: S.scripts.map(s => s.name), running: runningNames(),
    tally: { program: [...tl.pgm].map(n).filter(Boolean), preview: [...tl.pvw].map(n).filter(Boolean) }
  };
}
function publish(force) {
  if (!link || !link.open) return;
  const st = snapshotState();
  const sig = JSON.stringify(st);
  if (!force && sig === lastSig) return;
  if (force && sig === lastSig && Math.random() > 0.34) return;
  lastSig = sig;
  link.send({ t: 'state', state: st });
  updateGuestTally(st);
}
function sendLevels() {
  if (!link || !link.open || !(S.clients.remote || S.clients.switcher)) return;
  const v = S.inputs.map(i => { const ch = A.ch.get(i.id); return ch ? Math.round(ch.lv * 100) / 100 : -1; });
  link.send({ t: 'levels', v, m: A.masterLv.map(x => Math.round(x * 100) / 100) });
}
const thumb = mk(384, 216), tctx = thumb.getContext('2d');
let flip = 0;
function sendThumbs() {
  if (!link || !link.open || !(S.clients.remote || S.clients.switcher) || !R.pgm) return;
  flip ^= 1;
  const src = flip ? R.mon || R.pgm : R.pvw;
  tctx.drawImage(src, 0, 0, thumb.width, thumb.height);
  link.send({ t: 'thumb', which: flip ? 'pgm' : 'pvw', data: thumb.toDataURL('image/jpeg', 0.6) });
}

/* ---------- remote guests ---------- */
const peers = new Map(); // guest client id -> { pc, inputId, ready, pending, stream }
export const guestPeers = peers;
function guestJoin(id, name) {
  if (peers.has(id)) return;
  let inp = S.inputs.find(i => i.type === 'guest' && !i.rt.guestId);
  if (!inp) { inp = newInput('guest', { name: name || 'Guest' }); addInputHook && addInputHook(inp); }
  else if (name) inp.name = name.slice(0, 24);
  inp.rt.guestId = id; inp.rt.status = 'Connecting';
  peers.set(id, { pc: null, inputId: inp.id, ready: false, pending: [], stream: null });
  toast(`${inp.name} is joining`);
  changed();
}
function guestLeave(id) {
  const p = peers.get(id);
  if (!p) return;
  peers.delete(id);
  try { p.pc && p.pc.close(); } catch (e) { }
  const inp = getInput(p.inputId);
  if (inp) { teardown(inp); inp.rt.guestId = null; inp.rt.status = 'Waiting for a guest'; dropMinus(inp.id); toast(`${inp.name} left`); }
  changed();
}
export function kickGuest(inp) { if (inp.rt.guestId && link) link.send({ t: 'guest-kick', id: inp.rt.guestId }); }
async function guestSignal(id, data) {
  if (!data) return;
  let p = peers.get(id);
  if (!p) { guestJoin(id, ''); p = peers.get(id); }
  if (data.type === 'offer') {
    try { p.pc && p.pc.close(); } catch (e) { }
    const pc = new RTCPeerConnection({ iceServers: (link.info && link.info.iceServers) || [] });
    p.pc = pc; p.ready = false;
    pc.ontrack = e => {
      const inp = getInput(p.inputId); if (!inp) return;
      const stream = e.streams[0] || new MediaStream([e.track]);
      if (p.stream === stream) return;
      p.stream = stream;
      setTimeout(() => { setStream(inp, stream, false); inp.rt.guestId = id; }, 60);
    };
    pc.onicecandidate = e => { if (e.candidate) link.send({ t: 'rtc', to: id, data: { type: 'ice', c: e.candidate } }); };
    pc.onconnectionstatechange = () => {
      const inp = getInput(p.inputId); if (!inp) return;
      const s = pc.connectionState;
      if (s === 'connected') inp.rt.status = '';
      else if (s === 'failed') inp.rt.status = 'Connection failed. Is the guest on the same network?';
      else if (s === 'connecting') inp.rt.status = 'Connecting';
      changed();
    };
    try {
      await pc.setRemoteDescription(data.sdp);
      p.ready = true;
      for (const c of p.pending.splice(0)) { try { await pc.addIceCandidate(c); } catch (e) { } }
      const inp = getInput(p.inputId);
      const ret = new MediaStream();
      const vt = programStream().getVideoTracks()[0];
      if (vt) { ret.addTrack(vt); pc.addTrack(vt, ret); }
      if (inp) { const at = minusFor(inp).getAudioTracks()[0]; if (at) { ret.addTrack(at); pc.addTrack(at, ret); } }
      const ans = await pc.createAnswer();
      await pc.setLocalDescription(ans);
      link.send({ t: 'rtc', to: id, data: { type: 'answer', sdp: pc.localDescription } });
    } catch (e) { console.warn('Guest negotiation failed', e); }
  } else if (data.type === 'ice' && data.c) {
    if (p.pc && p.ready) { try { await p.pc.addIceCandidate(data.c); } catch (e) { } }
    else p.pending.push(data.c);
  }
}
let lastGuestTally = '';
function updateGuestTally(st) {
  if (!peers.size) return;
  const sig = JSON.stringify(st.tally);
  if (sig === lastGuestTally) return;
  lastGuestTally = sig;
  for (const [id, p] of peers) {
    const n = inputNum(p.inputId);
    const state = st.tally.program.includes(n) ? 'pgm' : st.tally.preview.includes(n) ? 'pvw' : 'off';
    link.send({ t: 'relay', to: id, msg: { t: 'guest-tally', state } });
  }
}
