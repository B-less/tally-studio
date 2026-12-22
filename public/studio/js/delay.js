// Video delay inputs: show program or another input some seconds late. Frames are kept as compressed video
// (WebCodecs), so a 60 second delay needs tens of megabytes instead of gigabytes.
import { S, getInput } from './state.js';
import { mk, clamp, changed } from './util.js';
import { R, drawSource } from './render.js';
import { A, ensureAudio, attach, detach } from './audio.js';

export const MAX_DELAY = 60;
const LOOK = 250;          // decode this many ms ahead of the picture that is shown
const D = new Map();       // input id -> runtime

function drop(rt) {
  for (const f of rt.frames) f.close(); rt.frames = [];
  if (rt.cur) { rt.cur.close(); rt.cur = null; }
}
function stopCodec(rt) {
  for (const c of [rt.enc, rt.dec]) { try { if (c && c.state !== 'closed') c.close(); } catch (e) { } }
  rt.enc = rt.dec = null; rt.q = []; rt.cfg = null; drop(rt);
}
export function delayOff(inp) {
  const rt = D.get(inp.id); if (!rt) return;
  D.delete(inp.id); rt.gone = true; stopCodec(rt); unwire(rt);
  try { if (rt.dn) rt.dn.disconnect(); } catch (e) { }
}
function unwire(rt) { if (rt.from) { try { rt.from.pan.disconnect(rt.dn); } catch (e) { } rt.from = null; } }

async function pickCodec(w, h, fps) {
  const base = { width: w, height: h, framerate: fps, bitrate: w >= 1920 ? 12e6 : 7e6, latencyMode: 'realtime' };
  // the graphics chip's encoder first: it keeps the processor free for the show
  for (const [codec, hardwareAcceleration] of [['avc1.640028', 'prefer-hardware'], ['avc1.42002a', 'prefer-hardware'], ['avc1.42002a', 'no-preference'], ['vp8', 'no-preference']]) {
    try { const c = { ...base, codec, hardwareAcceleration }; if ((await VideoEncoder.isConfigSupported(c)).supported) return c; } catch (e) { }
  }
  return null;
}
async function start(inp, rt) {
  const w = S.W, h = S.H; rt.sig = `${w}x${h}@${S.fps}|${inp.delay.source}`; rt.starting = true;
  stopCodec(rt); rt.fail = ''; rt.t0 = 0; rt.n = 0;
  if (typeof VideoEncoder === 'undefined' || typeof VideoDecoder === 'undefined') { rt.fail = 'Video delay needs Chrome, Edge or the Tally Studio app'; rt.starting = false; return; }
  const conf = await pickCodec(w, h, S.fps);
  if (rt.gone) return;
  rt.starting = false;
  if (!conf) { rt.fail = 'This computer has no video encoder for the delay'; return; }
  rt.cv = mk(w, h); rt.x = rt.cv.getContext('2d', { alpha: false });
  const broke = e => { console.error('delay', e); if (!rt.gone) { rt.sig = ''; } };   // start again on the next frame
  rt.dec = new VideoDecoder({ output: f => { if (rt.gone) f.close(); else rt.frames.push(f); }, error: broke });
  rt.enc = new VideoEncoder({
    output: (chunk, meta) => {
      if (meta && meta.decoderConfig) rt.cfg = meta.decoderConfig;
      rt.q.push({ chunk, ts: chunk.timestamp / 1000, key: chunk.type === 'key' });
    }, error: broke
  });
  rt.enc.configure(conf); rt.kind = `${conf.codec} ${conf.hardwareAcceleration}`;
}
export const delayInfo = inp => {
  const rt = D.get(inp.id), sec = clamp(inp.delay.sec, 0.5, MAX_DELAY);
  if (!rt) return { fail: '', filled: 0, sec };
  return { fail: rt.fail, kind: rt.kind, filled: rt.t0 ? Math.min(sec, (performance.now() - rt.t0) / 1000) : 0, sec, bytes: rt.q.reduce((a, c) => a + c.chunk.byteLength, 0) };
};

// once per frame, after program has been drawn
export function delayTick(t) {
  for (const id of D.keys()) { const i = getInput(id); if (!i || i.type !== 'delay') { const rt = D.get(id); delayOff({ id }); if (rt && i) detach(i); } }
  for (const inp of S.inputs) {
    if (inp.type !== 'delay') continue;
    let rt = D.get(inp.id);
    if (!rt) { rt = { q: [], frames: [], cur: null, sig: '', fail: '', n: 0, t0: 0 }; D.set(inp.id, rt); }
    if (!rt.starting && rt.sig !== `${S.W}x${S.H}@${S.fps}|${inp.delay.source}`) { start(inp, rt); continue; }
    sound(inp, rt);
    const now = performance.now(), delay = clamp(inp.delay.sec, 0.5, MAX_DELAY) * 1000;
    if (rt.enc && rt.enc.state === 'configured' && rt.enc.encodeQueueSize < 5) {
      if (!rt.t0) rt.t0 = now;
      const src = inp.delay.source;
      if (src === 'pgm') rt.x.drawImage(R.pgm, 0, 0);
      else { rt.x.fillStyle = '#000'; rt.x.fillRect(0, 0, S.W, S.H); const si = getInput(src); const ui = R.ui; R.ui = false; if (si && si !== inp) drawSource(rt.x, si, 0, 0, S.W, S.H, t); R.ui = ui; }
      const f = new VideoFrame(rt.cv, { timestamp: Math.round(now * 1000) });
      rt.enc.encode(f, { keyFrame: rt.n++ % Math.round(S.fps) === 0 }); f.close();
    }
    const want = now - delay;
    // a shorter delay jumps forward: skip straight to the last key frame before the wanted moment
    let k = -1; for (let i = 0; i < rt.q.length && rt.q[i].ts <= want; i++) if (rt.q[i].key) k = i;
    if (k > S.fps * 1.5) { rt.q.splice(0, k); drop1(rt); if (rt.dec && rt.dec.state === 'configured') rt.dec.reset(); }
    while (rt.q.length && rt.q[0].ts <= want + LOOK && rt.dec && rt.dec.decodeQueueSize < 12) {
      if (rt.dec.state !== 'configured') {
        if (!rt.q[0].key) { rt.q.shift(); continue; }
        if (rt.dec.state === 'closed' || !rt.cfg) break;
        rt.dec.configure({ ...rt.cfg, optimizeForLatency: true });
      }
      rt.dec.decode(rt.q.shift().chunk);
    }
    while (rt.frames.length && rt.frames[0].timestamp / 1000 <= want) { if (rt.cur) rt.cur.close(); rt.cur = rt.frames.shift(); }
    const fill = rt.fail || (rt.cur ? '' : `Filling: ${Math.max(0, Math.ceil((delay - (now - rt.t0)) / 1000))} s left`);
    if (fill !== inp.rt.status) { inp.rt.status = fill; changed(); }
  }
}
function drop1(rt) { for (const f of rt.frames) f.close(); rt.frames = []; }
// the picture to show now (a VideoFrame), or null while the delay fills
export const delayFrame = inp => { const rt = D.get(inp.id); return rt ? rt.cur : null; };

// Sound follows the picture when the source is an input. Delaying program sound would feed back into program.
function sound(inp, rt) {
  const src = inp.delay.sound && inp.delay.source !== 'pgm' ? getInput(inp.delay.source) : null;
  const ch = src && A.ctx ? A.ch.get(src.id) || null : null;
  if (ch !== (rt.from || null)) {
    unwire(rt);
    if (ch && ensureAudio()) { if (!rt.dn) rt.dn = A.ctx.createDelay(MAX_DELAY + 1); ch.pan.connect(rt.dn); rt.from = ch; if (!A.ch.has(inp.id)) attach(inp, rt.dn); }
    else if (A.ch.has(inp.id)) detach(inp);
    changed();
  }
  if (rt.dn) { const s = clamp(inp.delay.sec, 0.5, MAX_DELAY); if (Math.abs(rt.dn.delayTime.value - s) > 0.001) rt.dn.delayTime.value = s; }
}
