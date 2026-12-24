// Audio engine: per-input channel strip (trim, delay, 3-band EQ, compressor, noise gate, pan, fader),
// master bus plus seven sub-mix buses A–G, mix-minus feeds for guests, listen (monitor) and meters.
import { S, programWeight } from './state.js';
import { clamp, dbToLin } from './util.js';

export const BUSES = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
export const A = {
  ctx: null, master: null, anL: null, anR: null, monitor: null, monIn: null, recDest: null,
  ch: new Map(), minus: new Map(), bus: new Map(), masterLv: [0, 0], lastMaster: -1, listenSrc: 'M'
};

export function ensureAudio() {
  if (!A.ctx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    const ac = new Ctx({ latencyHint: 'interactive', sampleRate: 48000 });
    A.ctx = ac;
    A.master = ac.createGain();
    const split = ac.createChannelSplitter(2);
    A.anL = ac.createAnalyser(); A.anR = ac.createAnalyser();
    A.anL.fftSize = A.anR.fftSize = 512;
    A.master.connect(split); split.connect(A.anL, 0); split.connect(A.anR, 1);
    A.monitor = ac.createGain(); A.monitor.gain.value = 0;
    A.monitor.connect(ac.destination);
    A.recDest = ac.createMediaStreamDestination();
    A.master.connect(A.recDest);
    for (const b of BUSES) {
      const gain = ac.createGain(), out = ac.createGain(), an = ac.createAnalyser(), dest = ac.createMediaStreamDestination();
      an.fftSize = 512;
      gain.connect(out); out.connect(an); out.connect(dest);
      A.bus.set(b, { gain, out, an, dest, lv: 0, last: -1 });
    }
    routeListen('M');
  }
  if (A.ctx.state === 'suspended') A.ctx.resume().catch(() => { });
  return A.ctx;
}
export const audioReady = () => !!A.ctx && A.ctx.state === 'running';

// the stream of a bus: 'M' (master) or A–G, for recording, streaming and MultiCorder
export function busStream(b) {
  ensureAudio();
  if (!A.ctx) return null;
  if (!b || b === 'M') return A.recDest.stream;
  const x = A.bus.get(b); return x ? x.dest.stream : A.recDest.stream;
}
// A bus as raw 16-bit sound for the video engine: f(when it was made, ArrayBuffer) about 47 times a second. Returns a function that stops it.
let pcmReady = null;
const PCM = `registerProcessor('tally-pcm', class extends AudioWorkletProcessor {
  constructor() { super(); this.b = new Int16Array(2048); this.n = 0; }
  process(inp) {
    const l = inp[0][0], r = inp[0][1] || l;
    for (let i = 0; i < 128; i++) {
      this.b[this.n++] = l ? Math.max(-1, Math.min(1, l[i])) * 32767 : 0; this.b[this.n++] = r ? Math.max(-1, Math.min(1, r[i])) * 32767 : 0;
      if (this.n === 2048) { this.port.postMessage([Date.now(), this.b.buffer], [this.b.buffer]); this.b = new Int16Array(2048); this.n = 0; }
    }
    return true;
  }
});`;
export function pcmTap(b, f) { // b: a bus, or any audio node
  let node = null, src = null, off = false; const ac = ensureAudio(); if (!ac || !ac.audioWorklet) return () => { };
  pcmReady = pcmReady || ac.audioWorklet.addModule(URL.createObjectURL(new Blob([PCM], { type: 'text/javascript' })));
  pcmReady.then(() => {
    if (off) return;
    src = b && b.connect ? b : !b || b === 'M' ? A.master : (A.bus.get(b) || { out: A.master }).out;
    node = new AudioWorkletNode(ac, 'tally-pcm', { channelCount: 2, channelCountMode: 'explicit' });
    node.port.onmessage = e => f(e.data[0], e.data[1]); src.connect(node); node.connect(ac.destination); // its own output is silent
  }).catch(e => console.error('Sound for the video engine:', e));
  return () => { off = true; if (node) { try { src.disconnect(node); node.disconnect(); } catch (e) { } node.port.onmessage = null; } };
}
function routeListen(src) {
  try { A.master.disconnect(A.monitor); } catch (e) { }
  for (const x of A.bus.values()) { try { x.out.disconnect(A.monitor); } catch (e) { } }
  const node = src === 'M' ? A.master : (A.bus.get(src) || {}).out;
  if (node) node.connect(A.monitor);
  A.listenSrc = src;
}

const DEF = { delay: 0, eq: { on: false, low: 0, mid: 0, high: 0 }, comp: { on: false, threshold: -24, ratio: 4 }, gate: { on: false, threshold: -50 } };
// fills gaps in place: the settings window holds on to eq, comp and gate while the mixer keeps calling this
export function audioDefaults(a) {
  a.buses = typeof a.buses === 'string' ? a.buses : 'M';
  a.delay = +a.delay || 0;
  a.eq = Object.assign(a.eq || {}, { ...DEF.eq, ...a.eq });
  a.comp = Object.assign(a.comp || {}, { ...DEF.comp, ...a.comp });
  a.gate = Object.assign(a.gate || {}, { ...DEF.gate, ...a.gate });
  a.solo = !!a.solo;
  return a;
}

export function attach(inp, node) {
  detach(inp);
  const ac = A.ctx;
  const ch = {
    node, trim: ac.createGain(), delay: ac.createDelay(1), low: ac.createBiquadFilter(), mid: ac.createBiquadFilter(), high: ac.createBiquadFilter(),
    comp: ac.createDynamicsCompressor(), gate: ac.createGain(), gateAn: ac.createAnalyser(),
    pan: ac.createStereoPanner(), fader: ac.createGain(), an: ac.createAnalyser(),
    last: -1, lv: 0, fxSig: '', routeSig: '', gateOpen: 1, gateHold: 0
  };
  ch.low.type = 'lowshelf'; ch.low.frequency.value = 120;
  ch.mid.type = 'peaking'; ch.mid.frequency.value = 1200; ch.mid.Q.value = 0.8;
  ch.high.type = 'highshelf'; ch.high.frequency.value = 7000;
  ch.an.fftSize = 512; ch.gateAn.fftSize = 512;
  ch.fader.gain.value = 0;
  node.connect(ch.trim);
  ch.trim.connect(ch.delay);
  ch.gate.connect(ch.an);
  ch.gate.connect(ch.pan); ch.pan.connect(ch.fader);
  A.ch.set(inp.id, ch);
  wireFx(inp, ch);
  wireRoute(inp, ch);
}
// delay -> (EQ) -> (compressor) -> gate; rebuilt when an effect is switched on or off
function wireFx(inp, ch) {
  const a = audioDefaults(inp.audio);
  const sig = `${a.eq.on}|${a.comp.on}`;
  if (sig === ch.fxSig) return;
  ch.fxSig = sig;
  for (const n of [ch.delay, ch.low, ch.mid, ch.high, ch.comp]) { try { n.disconnect(); } catch (e) { } }
  let tail = ch.delay;
  if (a.eq.on) { tail.connect(ch.low); ch.low.connect(ch.mid); ch.mid.connect(ch.high); tail = ch.high; }
  if (a.comp.on) { tail.connect(ch.comp); tail = ch.comp; }
  tail.connect(ch.gate); tail.connect(ch.gateAn);
}
// fader -> master and/or buses A–G, plus every guest's mix-minus
function wireRoute(inp, ch) {
  const a = inp.audio;
  const sig = a.buses + '|' + [...A.minus.keys()].join(',');
  if (sig === ch.routeSig) return;
  ch.routeSig = sig;
  try { ch.fader.disconnect(); } catch (e) { }
  if (a.buses.includes('M')) ch.fader.connect(A.master);
  for (const b of BUSES) if (a.buses.includes(b)) ch.fader.connect(A.bus.get(b).gain);
  for (const [gid, mb] of A.minus) if (gid !== inp.id && a.buses.includes('M')) ch.fader.connect(mb.gain);
}
export function detach(inp) {
  const ch = A.ch.get(inp.id);
  if (!ch) return;
  try { ch.node.disconnect(); } catch (e) { }
  try { ch.fader.disconnect(); } catch (e) { }
  A.ch.delete(inp.id);
}
export const hasAudio = inp => A.ch.has(inp.id);

// mix-minus: everything on master except the guest's own voice, sent back to that guest
export function minusFor(inp) {
  ensureAudio();
  let mb = A.minus.get(inp.id);
  if (mb) return mb.dest.stream;
  const gain = A.ctx.createGain(), dest = A.ctx.createMediaStreamDestination();
  gain.connect(dest);
  mb = { gain, dest };
  A.minus.set(inp.id, mb);
  for (const ch of A.ch.values()) ch.routeSig = '';
  return dest.stream;
}
export function dropMinus(id) {
  const mb = A.minus.get(id);
  if (!mb) return;
  A.minus.delete(id);
  for (const ch of A.ch.values()) ch.routeSig = '';
  try { mb.gain.disconnect(); } catch (e) { }
}

export function updateGains() {
  if (!A.ctx) return;
  const now = A.ctx.currentTime;
  const soloOn = S.inputs.some(i => i.audio.solo && A.ch.has(i.id));
  for (const inp of S.inputs) {
    const ch = A.ch.get(inp.id);
    if (!ch) continue;
    const a = audioDefaults(inp.audio);
    wireFx(inp, ch); wireRoute(inp, ch);
    const f = a.afv ? programWeight(inp.id) : 1;
    const v = a.mute || (soloOn && !a.solo) ? 0 : dbToLin(a.db) * f;
    if (Math.abs(v - ch.last) > 0.0005) { ch.fader.gain.setTargetAtTime(v, now, 0.02); ch.last = v; }
    if (ch.pan.pan.value !== a.bal) ch.pan.pan.setTargetAtTime(clamp(a.bal, -1, 1), now, 0.02);
    const dl = clamp(a.delay, 0, 1000) / 1000;
    if (Math.abs(ch.delay.delayTime.value - dl) > 0.0005) ch.delay.delayTime.setTargetAtTime(dl, now, 0.01);
    if (a.eq.on) {
      if (ch.low.gain.value !== a.eq.low) ch.low.gain.setTargetAtTime(a.eq.low, now, 0.02);
      if (ch.mid.gain.value !== a.eq.mid) ch.mid.gain.setTargetAtTime(a.eq.mid, now, 0.02);
      if (ch.high.gain.value !== a.eq.high) ch.high.gain.setTargetAtTime(a.eq.high, now, 0.02);
    }
    if (a.comp.on) {
      if (ch.comp.threshold.value !== a.comp.threshold) ch.comp.threshold.setTargetAtTime(clamp(a.comp.threshold, -60, 0), now, 0.02);
      if (ch.comp.ratio.value !== a.comp.ratio) ch.comp.ratio.setTargetAtTime(clamp(a.comp.ratio, 1, 20), now, 0.02);
    }
  }
  for (const b of BUSES) {
    const x = A.bus.get(b), cfg = S.buses[b];
    const v = cfg.mute ? 0 : dbToLin(cfg.db);
    if (Math.abs(v - x.last) > 0.0005) { x.out.gain.setTargetAtTime(v, now, 0.02); x.last = v; }
  }
  const mv = dbToLin(S.masterDb) * (S.ftbAudio ? 1 - S.ftb.alpha : 1);
  if (Math.abs(mv - A.lastMaster) > 0.0005) { A.master.gain.setTargetAtTime(mv, now, 0.02); A.lastMaster = mv; }
  if ((S.listen || 'M') !== A.listenSrc) routeListen(S.listen || 'M');
  const mon = S.monitor ? 1 : 0;
  if (A.monitor.gain.value !== mon) A.monitor.gain.setTargetAtTime(mon, now, 0.02);
}

const buf = new Float32Array(512);
function peakDb(an) {
  an.getFloatTimeDomainData(buf);
  let pk = 0;
  for (let i = 0; i < buf.length; i++) { const a = Math.abs(buf[i]); if (a > pk) pk = a; }
  return 20 * Math.log10(pk || 1e-6);
}
const toLv = db => clamp((db + 60) / 60, 0, 1);
export function updateLevels() {
  const now = A.ctx ? A.ctx.currentTime : 0;
  for (const [id, ch] of A.ch) {
    ch.lv = Math.max(toLv(peakDb(ch.an)), ch.lv - 0.035);
    // noise gate: closes when the signal stays under the threshold
    const inp = S.inputs.find(i => i.id === id), g = inp && inp.audio.gate;
    let want = 1;
    if (g && g.on) {
      const db = peakDb(ch.gateAn);
      if (db > g.threshold) ch.gateHold = performance.now() + 220;
      want = performance.now() < ch.gateHold ? 1 : 0;
    }
    if (want !== ch.gateOpen) { ch.gateOpen = want; ch.gate.gain.setTargetAtTime(want ? 1 : 0.0005, now, want ? 0.004 : 0.06); }
  }
  for (const x of A.bus.values()) x.lv = Math.max(toLv(peakDb(x.an)), x.lv - 0.035);
  if (A.anL) {
    A.masterLv[0] = Math.max(toLv(peakDb(A.anL)), A.masterLv[0] - 0.035);
    A.masterLv[1] = Math.max(toLv(peakDb(A.anR)), A.masterLv[1] - 0.035);
  }
}
export const level = inp => { const ch = A.ch.get(inp.id); return ch ? ch.lv : -1; };
// a pre-fader tap of one input, for MultiCorder
export function inputTap(inp) {
  const ch = A.ch.get(inp.id); if (!ch) return null;
  if (!ch.tap) { ch.tap = A.ctx.createMediaStreamDestination(); ch.pan.connect(ch.tap); }
  return ch.tap.stream;
}
