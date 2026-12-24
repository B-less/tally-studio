// Compositing: sources, titles, scenes, chroma key, transitions, overlays, replay buffer.
import { S, getInput, sceneRects, TYPES, videoEl } from './state.js';
import { mk, clamp, pad, hexToRgb } from './util.js';
import { level } from './audio.js';
import { drawDesign, tickerPx } from './design.js';
import { drawPhotos } from './photos.js';
import { delayFrame } from './delay.js';
import { drawStrokes } from './telestrator.js';

const COND = '"Barlow Condensed","Arial Narrow",sans-serif';
const SANS = '"Barlow",system-ui,sans-serif';
const MONO = '"Share Tech Mono",ui-monospace,monospace';

export const R = { frame: 0, ui: false, pgm: null, pctx: null, pvw: null, vctx: null, offA: null, offB: null, actx: null, bctx: null };

/* In the desktop app program is drawn straight into the hidden output window's canvas, where the video engine picks it up,
   and the monitor on screen gets a small copy. Otherwise the canvas on screen is the program picture itself. */
export function setup(pgmCv, pvwCv, outCv) { R.pgm = outCv || pgmCv; R.mon = outCv ? pgmCv : null; R.pvw = pvwCv; resize(); }
export function resize() {
  R.pgm.width = S.W; R.pgm.height = S.H;
  const k = Math.min(0.5, 960 / S.W); // the monitors on screen are never larger than this
  R.pvw.width = Math.round(S.W * k); R.pvw.height = Math.round(S.H * k);
  if (R.mon) { R.mon.width = R.pvw.width; R.mon.height = R.pvw.height; R.mctx = R.mon.getContext('2d', { alpha: false }); }
  R.pctx = R.pgm.getContext('2d', { alpha: false });
  R.vctx = R.pvw.getContext('2d', { alpha: false });
  R.offA = mk(S.W, S.H); R.offB = mk(S.W, S.H);
  R.actx = R.offA.getContext('2d', { alpha: false });
  R.bctx = R.offB.getContext('2d', { alpha: false });
  keyCache.clear();
}

/* ---------- colour bars ---------- */
const BARS = mk(640, 360);
(() => {
  const c = BARS.getContext('2d'), bw = 640 / 7;
  ['#c0c0c0', '#c0c000', '#00c0c0', '#00c000', '#c000c0', '#c00000', '#0000c0'].forEach((col, k) => { c.fillStyle = col; c.fillRect(Math.floor(k * bw), 0, Math.ceil(bw) + 1, 240); });
  ['#0000c0', '#131313', '#c000c0', '#131313', '#00c0c0', '#131313', '#c0c0c0'].forEach((col, k) => { c.fillStyle = col; c.fillRect(Math.floor(k * bw), 240, Math.ceil(bw) + 1, 30); });
  let x = 0;
  [['#00214c', bw * 1.25], ['#ffffff', bw * 1.25], ['#32006a', bw * 1.25], ['#131313', bw * 1.25], ['#090909', bw / 3], ['#131313', bw / 3], ['#1d1d1d', bw / 3], ['#131313', bw]]
    .forEach(([col, w]) => { c.fillStyle = col; c.fillRect(Math.floor(x), 270, Math.ceil(w) + 1, 90); x += w; });
})();

/* ---------- helpers ---------- */
function fitRect(sw, sh, x, y, w, h, mode) {
  const sr = sw / sh, r = w / h;
  let dw, dh;
  if ((mode === 'cover') === (sr > r)) { dh = h; dw = h * sr; } else { dw = w; dh = w / sr; }
  return [x + (w - dw) / 2, y + (h - dh) / 2, dw, dh];
}
// colour correction as a canvas filter: brightness, contrast, saturation, hue and warm/cool
export function ccFilter(inp) {
  const c = inp.cc;
  if (!c || !c.on) return '';
  const key = `${c.bright}|${c.contrast}|${c.sat}|${c.hue}|${c.temp}`;
  if (c._k === key) return c._f;
  const parts = [];
  if (c.bright) parts.push(`brightness(${(1 + c.bright).toFixed(3)})`);
  if (c.contrast) parts.push(`contrast(${(1 + c.contrast).toFixed(3)})`);
  if (c.sat) parts.push(`saturate(${(1 + c.sat).toFixed(3)})`);
  if (c.temp > 0) parts.push(`sepia(${(c.temp * 0.45).toFixed(3)})`);
  if (c.hue || c.temp < 0) parts.push(`hue-rotate(${Math.round(c.hue * 180 + (c.temp < 0 ? c.temp * -40 : 0))}deg)`);
  Object.defineProperty(c, '_k', { value: key, writable: true, enumerable: false, configurable: true });
  Object.defineProperty(c, '_f', { value: parts.join(' '), writable: true, enumerable: false, configurable: true });
  return c._f;
}
function drawMedia(ctx, el, sw, sh, x, y, w, h, mode, inp) {
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  const cr = inp.crop || {};
  const cl = clamp(cr.l || 0, 0, 0.45), crr = clamp(cr.r || 0, 0, 0.45), ct = clamp(cr.t || 0, 0, 0.45), cb = clamp(cr.b || 0, 0, 0.45);
  const sx = sw * cl, sy = sh * ct, cw = Math.max(1, sw * (1 - cl - crr)), ch = Math.max(1, sh * (1 - ct - cb));
  const rot = (((inp.rot || 0) % 360) + 360) % 360, side = rot === 90 || rot === 270;
  let [dx, dy, dw, dh] = fitRect(side ? ch : cw, side ? cw : ch, x, y, w, h, mode);
  const z = inp.zoom || 1;
  if (z !== 1 || inp.panX || inp.panY) {
    const cx = dx + dw / 2 + (inp.panX || 0) * w / 2, cy = dy + dh / 2 + (inp.panY || 0) * h / 2;
    dw *= z; dh *= z; dx = cx - dw / 2; dy = cy - dh / 2;
  }
  const f = ccFilter(inp);
  if (f) ctx.filter = f;
  if (!rot && !inp.flipH && !inp.flipV) ctx.drawImage(el, sx, sy, cw, ch, dx, dy, dw, dh);
  else {
    ctx.translate(dx + dw / 2, dy + dh / 2);
    if (rot) ctx.rotate(rot * Math.PI / 180);
    if (inp.flipH || inp.flipV) ctx.scale(inp.flipH ? -1 : 1, inp.flipV ? -1 : 1);
    const ow = side ? dh : dw, oh = side ? dw : dh;
    ctx.drawImage(el, sx, sy, cw, ch, -ow / 2, -oh / 2, ow, oh);
  }
  ctx.restore();
}
function placeholder(ctx, inp, x, y, w, h) {
  if (!R.ui) return;
  ctx.fillStyle = '#0b0e10'; ctx.fillRect(x, y, w, h);
  const u = h / 100;
  ctx.fillStyle = '#5d6872'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `600 ${Math.max(10, u * 11)}px ${COND}`;
  ctx.fillText(TYPES[inp.type] || inp.type, x + w / 2, y + h * 0.42);
  if (inp.rt.status) {
    ctx.font = `500 ${Math.max(9, u * 7.5)}px ${SANS}`; ctx.fillStyle = '#8a96a0';
    const s = inp.rt.status.length > 46 ? inp.rt.status.slice(0, 44) + '…' : inp.rt.status;
    ctx.fillText(s, x + w / 2, y + h * 0.62);
  }
  ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
}
function drawClock(ctx, inp, x, y, w, h, t) {
  ctx.fillStyle = inp.color; ctx.fillRect(x, y, w, h);
  const d = new Date(t), u = h / 100;
  const cx = x + w / 2, cy = y + h * 0.46, rad = h * 0.3;
  ctx.lineWidth = Math.max(1, u * 1.2);
  ctx.strokeStyle = 'rgba(255,255,255,.2)';
  ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.stroke();
  const frac = (d.getSeconds() * 1000 + d.getMilliseconds()) / 60000;
  ctx.strokeStyle = '#fff';
  ctx.beginPath(); ctx.arc(cx, cy, rad, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `600 ${u * 17}px ${COND}`;
  ctx.fillText(`${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`, cx, cy);
  ctx.font = `500 ${u * 5.5}px ${COND}`; ctx.fillStyle = 'rgba(255,255,255,.78)';
  ctx.fillText(inp.name, cx, y + h * 0.88);
  ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
}

/* ---------- titles (transparent background unless a colour is set) ---------- */
export function cdLeft(T) { const c = T.cd; return c.run ? Math.max(0, c.left - (Date.now() - c.t0) / 1000) : c.left; }
function fmtCd(sec) { sec = Math.ceil(sec); const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60; return (h ? h + ':' + pad(m) : String(m).padStart(2, '0')) + ':' + pad(s); }
function drawTitle(ctx, inp, x, y, w, h, t) {
  const T = inp.title, s = h / 720;
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.translate(x, y);
  if (T.bg) { ctx.fillStyle = T.bg; ctx.fillRect(0, 0, w, h); }
  ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'start';
  switch (T.template) {
    case 'canvas': drawDesign(ctx, T, w, h, t); break;
    case 'lower': {
      const lx = 72 * s, ly = h - 200 * s;
      ctx.font = `600 ${46 * s}px ${COND}`; const nw = ctx.measureText(T.name).width;
      ctx.font = `500 ${28 * s}px ${SANS}`; const tw = T.title ? ctx.measureText(T.title).width : 0;
      const bw = Math.max(nw, tw) + 76 * s, bh = (T.title ? 118 : 76) * s;
      ctx.fillStyle = 'rgba(14,16,18,.88)'; ctx.fillRect(lx, ly, bw, bh);
      ctx.fillStyle = T.accent; ctx.fillRect(lx, ly, 12 * s, bh);
      ctx.fillStyle = '#fff'; ctx.font = `600 ${46 * s}px ${COND}`; ctx.fillText(T.name, lx + 38 * s, ly + 56 * s);
      if (T.title) { ctx.fillStyle = '#d2d6da'; ctx.font = `500 ${28 * s}px ${SANS}`; ctx.fillText(T.title, lx + 38 * s, ly + 97 * s); }
      break;
    }
    case 'ticker': {
      const bh = 62 * s, by = h - bh - 46 * s;
      ctx.fillStyle = 'rgba(10,12,14,.92)'; ctx.fillRect(0, by, w, bh);
      ctx.font = `700 ${30 * s}px ${COND}`;
      const lw = (T.label ? ctx.measureText(T.label).width + 44 * s : 0);
      if (T.label) { ctx.fillStyle = T.accent; ctx.fillRect(0, by, lw, bh); ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(T.label, 22 * s, by + bh / 2); }
      ctx.save(); ctx.beginPath(); ctx.rect(lw, by, w - lw, bh); ctx.clip();
      ctx.font = `500 ${30 * s}px ${SANS}`; ctx.fillStyle = '#f2f4f6'; ctx.textBaseline = 'middle';
      const txt = (T.text || ' ') + '        •        ';
      const tw = Math.max(1, ctx.measureText(txt).width);
      const off = (tickerPx(T, t) * s) % tw;
      for (let xx = lw + 20 * s - off; xx < w; xx += tw) ctx.fillText(txt, xx, by + bh / 2 + 1);
      ctx.restore();
      break;
    }
    case 'score': {
      const bx = 48 * s, by = 40 * s, rh = 52 * s, nameW = 150 * s, scW = 66 * s;
      ctx.fillStyle = 'rgba(12,14,16,.92)';
      ctx.fillRect(bx, by, (10 + nameW / s + scW / s) * s * 2 + 110 * s, rh);
      let xx = bx;
      const team = (name, score, col) => {
        ctx.fillStyle = col; ctx.fillRect(xx, by, 10 * s, rh); xx += 10 * s;
        ctx.fillStyle = '#fff'; ctx.font = `600 ${32 * s}px ${COND}`; ctx.textBaseline = 'middle';
        ctx.fillText(String(name).slice(0, 12), xx + 14 * s, by + rh / 2 + 1); xx += nameW;
        ctx.fillStyle = 'rgba(255,255,255,.1)'; ctx.fillRect(xx, by, scW, rh);
        ctx.fillStyle = '#fff'; ctx.font = `700 ${36 * s}px ${MONO}`; ctx.textAlign = 'center';
        ctx.fillText(String(score), xx + scW / 2, by + rh / 2 + 2); ctx.textAlign = 'start'; xx += scW;
      };
      team(T.teamA, T.scoreA, T.colorA);
      team(T.teamB, T.scoreB, T.colorB);
      ctx.fillStyle = T.accent; ctx.fillRect(xx, by, 110 * s, rh);
      ctx.fillStyle = '#fff'; ctx.font = `700 ${28 * s}px ${COND}`; ctx.textAlign = 'center';
      const per = T.cd.run || T.cd.left !== T.cd.dur ? fmtCd(cdLeft(T)) : T.period;
      ctx.fillText(per, xx + 55 * s, by + rh / 2 + 1); ctx.textAlign = 'start';
      if (T.cd.run || T.cd.left !== T.cd.dur) {
        ctx.fillStyle = 'rgba(12,14,16,.92)'; ctx.fillRect(xx, by + rh, 110 * s, 30 * s);
        ctx.fillStyle = '#d2d6da'; ctx.font = `600 ${20 * s}px ${COND}`; ctx.textAlign = 'center';
        ctx.fillText(T.period, xx + 55 * s, by + rh + 15 * s); ctx.textAlign = 'start';
      }
      break;
    }
    case 'countdown': {
      const left = cdLeft(T);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (!T.bg) { ctx.fillStyle = 'rgba(10,12,14,.78)'; ctx.fillRect(w / 2 - 330 * s, h / 2 - 150 * s, 660 * s, 300 * s); }
      ctx.fillStyle = '#d2d6da'; ctx.font = `600 ${40 * s}px ${COND}`;
      ctx.fillText(String(T.cdLabel || '').toUpperCase(), w / 2, h / 2 - 82 * s);
      ctx.fillStyle = left <= 10 && T.cd.run && Math.floor(t / 500) % 2 ? T.accent : '#fff';
      ctx.font = `400 ${150 * s}px ${MONO}`;
      ctx.fillText(fmtCd(left), w / 2, h / 2 + 30 * s);
      ctx.fillStyle = T.accent; ctx.fillRect(w / 2 - 330 * s, h / 2 + 140 * s, 660 * s * (T.cd.dur ? left / T.cd.dur : 0), 10 * s);
      break;
    }
    case 'headline': {
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `700 ${86 * s}px ${COND}`; const hw = ctx.measureText(T.headline).width;
      ctx.font = `500 ${34 * s}px ${SANS}`; const sw = ctx.measureText(T.sub).width;
      const pw = Math.min(w - 80 * s, Math.max(hw, sw) + 120 * s), ph = (T.sub ? 230 : 160) * s;
      if (!T.bg) { ctx.fillStyle = 'rgba(10,12,14,.82)'; ctx.fillRect((w - pw) / 2, (h - ph) / 2, pw, ph); }
      ctx.fillStyle = T.accent; ctx.fillRect((w - pw) / 2, (h - ph) / 2, pw, 8 * s);
      ctx.fillStyle = '#fff'; ctx.font = `700 ${86 * s}px ${COND}`;
      ctx.fillText(T.headline, w / 2, h / 2 - (T.sub ? 30 : 0) * s);
      if (T.sub) { ctx.fillStyle = '#d2d6da'; ctx.font = `500 ${34 * s}px ${SANS}`; ctx.fillText(T.sub, w / 2, h / 2 + 62 * s); }
      break;
    }
  }
  ctx.restore();
}

/* ---------- scenes (multi-layer) ---------- */
function drawSceneInput(ctx, inp, x, y, w, h, t, depth) {
  ctx.fillStyle = inp.bg || '#000'; ctx.fillRect(x, y, w, h);
  const rects = sceneRects(inp);
  inp.layers.forEach((id, k) => {
    const r = rects[k]; if (!r || id === inp.id) return;
    const li = getInput(id); if (!li) return;
    const o = r[4] == null ? 1 : r[4];
    if (o < 1) { ctx.save(); ctx.globalAlpha *= o; }
    drawSource(ctx, li, x + r[0] * w, y + r[1] * h, r[2] * w, r[3] * h, t, depth + 1);
    if (o < 1) ctx.restore();
  });
}

/* ---------- replay buffer: up to 4 camera angles in memory ---------- */
export const RP = { angles: [], n: 0, head: 0, count: 0, abs: 0, w: 640, h: 360, sig: '' };
export const replaySources = () => (S.replay.sources && S.replay.sources.length ? S.replay.sources : [S.replay.source || 'pgm']).slice(0, 4);
export const replayMaxSec = k => [30, 30, 20, 12, 12][k] || 12;
export function replayCapture(t) {
  const r = S.replay;
  if (r.state !== 'rec' && r.state !== 'play' && r.state !== 'cued' && r.state !== 'hold') return;
  if (!S.inputs.some(i => i.type === 'replay')) return;
  const src = replaySources(), k = src.length;
  const [w, h] = k === 1 ? [640, 360] : k === 2 ? [480, 270] : [384, 216];
  const n = Math.max(2, Math.round(clamp(r.sec, 2, replayMaxSec(k)) * S.fps));
  const sig = `${k}|${n}|${w}`;
  if (RP.sig !== sig) { RP.sig = sig; RP.n = n; RP.w = w; RP.h = h; RP.head = 0; RP.count = 0; RP.angles = src.map(() => []); }
  // keep recording while a clip plays, so nothing is lost (clips near the end of the buffer may expire)
  for (let a = 0; a < k; a++) {
    let c = RP.angles[a][RP.head];
    if (!c) { c = mk(w, h); c._x = c.getContext('2d', { alpha: false }); RP.angles[a][RP.head] = c; }
    const sId = src[a];
    if (sId === 'pgm') c._x.drawImage(R.mon || R.pgm, 0, 0, w, h); // the small copy is plenty, and far quicker to read at 4K
    else {
      const si = getInput(sId);
      c._x.fillStyle = '#000'; c._x.fillRect(0, 0, w, h);
      if (si && si.type !== 'replay') drawSource(c._x, si, 0, 0, w, h, t);
    }
  }
  RP.head = (RP.head + 1) % n;
  RP.count = Math.min(RP.count + 1, n);
  RP.abs++;
}
// ring index of an absolute frame number, or -1 if it has been overwritten
export function replayIndex(abs) {
  const back = RP.abs - 1 - abs;
  if (back < 0 || back >= RP.count) return -1;
  return (RP.head - 1 - back + RP.n * 2) % RP.n;
}
export function replayMarkClip(sec) {
  const len = Math.min(RP.count, Math.round(sec * S.fps));
  if (len < 2) return false;
  S.replay.clip = { startAbs: RP.abs - len, len };
  S.replay.pos = 0;
  S.replay.state = 'cued';
  return true;
}
export function replayClipFrom(inAbs, outAbs) {
  if (replayIndex(inAbs) < 0) return false;
  const len = Math.max(2, Math.min(outAbs, RP.abs) - inAbs);
  S.replay.clip = { startAbs: inAbs, len };
  S.replay.pos = 0; S.replay.state = 'cued';
  return true;
}
export const replayBuffered = () => RP.count / S.fps;
export const replayAbs = () => RP.abs;
function replayFrame(angle) {
  const r = S.replay, ring = RP.angles[angle] || RP.angles[0];
  if (!ring) return null;
  if (r.clip) { const idx = replayIndex(r.clip.startAbs + Math.floor(r.pos)); return idx < 0 ? null : ring[idx]; }
  return ring[(RP.head - 1 + RP.n) % RP.n];
}
function replayBadge(ctx, x, y, h) {
  const r = S.replay, s = h / 720;
  ctx.fillStyle = 'rgba(227,40,31,.92)'; ctx.fillRect(x + 40 * s, y + 36 * s, 190 * s, 50 * s);
  ctx.fillStyle = '#fff'; ctx.font = `700 ${32 * s}px ${COND}`; ctx.textBaseline = 'middle';
  ctx.fillText('REPLAY', x + 58 * s, y + 62 * s);
  ctx.font = `400 ${22 * s}px ${MONO}`;
  ctx.fillText(Math.round(r.speed * 100) + '%', x + 160 * s, y + 62 * s);
  ctx.textBaseline = 'alphabetic';
}
function drawReplay(ctx, inp, x, y, w, h) {
  const r = S.replay;
  if (!RP.count) { placeholder(ctx, Object.assign({}, inp, { rt: { status: 'Buffering' } }), x, y, w, h); return; }
  if (r.quad && RP.angles.length > 1) {
    ctx.fillStyle = '#000'; ctx.fillRect(x, y, w, h);
    const src = replaySources();
    for (let a = 0; a < 4; a++) {
      const fx = x + (a % 2) * w / 2, fy = y + Math.floor(a / 2) * h / 2;
      const f = a < RP.angles.length ? replayFrame(a) : null;
      if (f) ctx.drawImage(f, fx + 1, fy + 1, w / 2 - 2, h / 2 - 2);
      if (a < src.length) {
        const si = src[a] === 'pgm' ? null : getInput(src[a]);
        ctx.fillStyle = a === r.angle ? 'rgba(227,40,31,.9)' : 'rgba(0,0,0,.7)';
        ctx.fillRect(fx + 6, fy + 6, Math.max(60, h * 0.2), h * 0.05);
        ctx.fillStyle = '#fff'; ctx.font = `600 ${h * 0.032}px ${COND}`; ctx.textBaseline = 'middle';
        ctx.fillText(`${'ABCD'[a]}  ${si ? si.name : 'Program'}`.slice(0, 22), fx + 12, fy + 6 + h * 0.025);
        ctx.textBaseline = 'alphabetic';
      }
    }
    if (r.clip) replayBadge(ctx, x, y, h);
    return;
  }
  const f = replayFrame(clamp(r.angle || 0, 0, RP.angles.length - 1));
  if (f) ctx.drawImage(f, x, y, w, h);
  if (r.clip) replayBadge(ctx, x, y, h);
}

/* ---------- chroma key (WebGL, CPU fallback) ---------- */
const keyCache = new Map();
let GL = null;
function glSetup() {
  if (GL !== null) return GL;
  const cv = mk(16, 16);
  const g = cv.getContext('webgl', { premultipliedAlpha: false, alpha: true, antialias: false, preserveDrawingBuffer: true });
  if (!g) { GL = false; return GL; }
  const sh = (type, src) => { const s = g.createShader(type); g.shaderSource(s, src); g.compileShader(s); return s; };
  const vs = sh(g.VERTEX_SHADER, 'attribute vec2 p;varying vec2 v;void main(){v=vec2((p.x+1.)*.5,1.-(p.y+1.)*.5);gl_Position=vec4(p,0.,1.);}');
  const fs = sh(g.FRAGMENT_SHADER, `precision mediump float;varying vec2 v;uniform sampler2D tex;uniform vec3 key;uniform float sim,soft,spill,dom;
vec2 cc(vec3 c){return vec2(-0.169*c.r-0.331*c.g+0.5*c.b,0.5*c.r-0.419*c.g-0.081*c.b);}
void main(){vec4 c=texture2D(tex,v);float d=distance(cc(c.rgb),cc(key));float lo=sim*0.43;float hi=lo+soft*0.43+0.002;
float a=smoothstep(lo,hi,d)*c.a;vec3 col=c.rgb;
if(spill>0.0){if(dom<0.5){float m=(col.g+col.b)*.5;if(col.r>m)col.r-=(col.r-m)*spill;}else if(dom<1.5){float m=(col.r+col.b)*.5;if(col.g>m)col.g-=(col.g-m)*spill;}else{float m=(col.r+col.g)*.5;if(col.b>m)col.b-=(col.b-m)*spill;}}
gl_FragColor=vec4(col,a);}`);
  const pr = g.createProgram(); g.attachShader(pr, vs); g.attachShader(pr, fs); g.linkProgram(pr);
  if (!g.getProgramParameter(pr, g.LINK_STATUS)) { GL = false; return GL; }
  g.useProgram(pr);
  const b = g.createBuffer(); g.bindBuffer(g.ARRAY_BUFFER, b);
  g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), g.STATIC_DRAW);
  const loc = g.getAttribLocation(pr, 'p'); g.enableVertexAttribArray(loc); g.vertexAttribPointer(loc, 2, g.FLOAT, false, 0, 0);
  const tex = g.createTexture(); g.bindTexture(g.TEXTURE_2D, tex);
  for (const [k, v] of [[g.TEXTURE_MIN_FILTER, g.LINEAR], [g.TEXTURE_MAG_FILTER, g.LINEAR], [g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE]]) g.texParameteri(g.TEXTURE_2D, k, v);
  const u = n => g.getUniformLocation(pr, n);
  GL = { cv, g, key: u('key'), sim: u('sim'), soft: u('soft'), spill: u('spill'), dom: u('dom') };
  return GL;
}
function keyGL(src, ck) {
  const G = glSetup(); if (!G) return null;
  const { cv, g } = G;
  if (cv.width !== src.width || cv.height !== src.height) { cv.width = src.width; cv.height = src.height; }
  g.viewport(0, 0, cv.width, cv.height);
  g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, src);
  const [r, gg, b] = hexToRgb(ck.key);
  g.uniform3f(G.key, r / 255, gg / 255, b / 255);
  g.uniform1f(G.sim, ck.sim); g.uniform1f(G.soft, ck.soft); g.uniform1f(G.spill, ck.spill);
  g.uniform1f(G.dom, (gg >= r && gg >= b) ? 1 : (b >= r ? 2 : 0));
  g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT);
  g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
  return cv;
}
function keyCPU(cx, w, h, ck) {
  const img = cx.getImageData(0, 0, w, h), d = img.data;
  const [kr, kg, kb] = hexToRgb(ck.key);
  const kcb = -0.169 * kr - 0.331 * kg + 0.5 * kb, kcr = 0.5 * kr - 0.419 * kg - 0.081 * kb;
  const lo = ck.sim * 110, hi = lo + ck.soft * 110 + 1, span = hi - lo, lo2 = lo * lo, hi2 = hi * hi;
  for (let p = 0; p < d.length; p += 4) {
    const dcb = (-0.169 * d[p] - 0.331 * d[p + 1] + 0.5 * d[p + 2]) - kcb;
    const dcr = (0.5 * d[p] - 0.419 * d[p + 1] - 0.081 * d[p + 2]) - kcr;
    const q = dcb * dcb + dcr * dcr;
    const a = q <= lo2 ? 0 : q >= hi2 ? 1 : (Math.sqrt(q) - lo) / span;
    d[p + 3] *= a;
    if (ck.spill > 0 && a > 0 && kg >= kr && kg >= kb) { const m = (d[p] + d[p + 2]) / 2; if (d[p + 1] > m) d[p + 1] -= (d[p + 1] - m) * ck.spill; }
  }
  cx.putImageData(img, 0, 0);
}
function keyed(inp, t, depth) {
  const kw = Math.min(S.W, 1280), kh = Math.round(kw * S.H / S.W);
  let c = keyCache.get(inp.id);
  if (!c || c.cv.width !== kw) {
    c = { cv: mk(kw, kh), src: mk(kw, kh), frame: -1 };
    c.x = c.cv.getContext('2d'); c.sx = c.src.getContext('2d', { willReadFrequently: !glSetup() });
    keyCache.set(inp.id, c);
  }
  if (c.frame === R.frame) return c.cv;
  c.frame = R.frame;
  c.sx.clearRect(0, 0, kw, kh);
  const ui = R.ui; R.ui = false;
  drawSource(c.sx, inp, 0, 0, kw, kh, t, depth, true);
  R.ui = ui;
  c.x.clearRect(0, 0, kw, kh);
  const out = keyGL(c.src, inp.chroma);
  if (out) c.x.drawImage(out, 0, 0);
  else { keyCPU(c.sx, kw, kh, inp.chroma); c.x.drawImage(c.src, 0, 0); }
  return c.cv;
}

/* ---------- any input ---------- */
export function drawSource(ctx, inp, x, y, w, h, t, depth = 0, raw = false) {
  if (!inp || depth > 3) return;
  if (!raw && inp.chroma.on && inp.type !== 'audio' && inp.type !== 'black') { ctx.drawImage(keyed(inp, t, depth), x, y, w, h); return; }
  switch (inp.type) {
    case 'camera': case 'screen': case 'video': case 'list': case 'guest': case 'netstream': case 'web': {
      const v = videoEl(inp);
      if (!v || v.readyState < 2 || !v.videoWidth) { placeholder(ctx, inp, x, y, w, h); return; }
      drawMedia(ctx, v, v.videoWidth, v.videoHeight, x, y, w, h, inp.type === 'camera' || inp.type === 'guest' ? 'cover' : 'contain', inp);
      return;
    }
    case 'image': {
      const im = inp.rt.el;
      if (im && im.naturalWidth) drawMedia(ctx, im, im.naturalWidth, im.naturalHeight, x, y, w, h, 'contain', inp);
      else placeholder(ctx, inp, x, y, w, h);
      return;
    }
    case 'photos': if (!drawPhotos(ctx, inp, x, y, w, h, drawMedia)) placeholder(ctx, inp, x, y, w, h); return;
    case 'delay': {
      const f = delayFrame(inp);
      if (f) drawMedia(ctx, f, f.displayWidth, f.displayHeight, x, y, w, h, 'contain', inp); else placeholder(ctx, inp, x, y, w, h);
      return;
    }
    case 'color': ctx.fillStyle = inp.color; ctx.fillRect(x, y, w, h); return;
    case 'bars': ctx.drawImage(BARS, x, y, w, h); return;
    case 'clock': drawClock(ctx, inp, x, y, w, h, t); return;
    case 'title': drawTitle(ctx, inp, x, y, w, h, t); return;
    case 'scene': drawSceneInput(ctx, inp, x, y, w, h, t, depth); return;
    case 'replay': drawReplay(ctx, inp, x, y, w, h); return;
    case 'black': ctx.fillStyle = '#000'; ctx.fillRect(x, y, w, h); return;
    case 'audio': case 'audiofile': {
      if (!R.ui) return;
      ctx.fillStyle = '#0b0e10'; ctx.fillRect(x, y, w, h);
      const lv = Math.max(0, level(inp));
      ctx.fillStyle = '#1d262e'; ctx.fillRect(x + w * 0.1, y + h * 0.62, w * 0.8, h * 0.1);
      ctx.fillStyle = lv > 0.9 ? '#EF4444' : lv > 0.7 ? '#FACC15' : '#22C55E';
      ctx.fillRect(x + w * 0.1, y + h * 0.62, w * 0.8 * lv, h * 0.1);
      ctx.fillStyle = '#8a96a0'; ctx.textAlign = 'center'; ctx.font = `600 ${h * 0.13}px ${COND}`;
      ctx.fillText(inp.rt.status || (inp.type === 'audiofile' ? inp.srcName || 'Audio file' : 'Audio'), x + w / 2, y + h * 0.42); ctx.textAlign = 'start';
      return;
    }
  }
}

/* ---------- transitions and output ---------- */
const ease = k => k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
function wipePath(c, p, pat, W, H) {
  c.beginPath();
  switch (pat) {
    case 'rl': c.rect(W - p * W, 0, p * W, H); break;
    case 'tb': c.rect(0, 0, W, p * H); break;
    case 'bt': c.rect(0, H - p * H, W, p * H); break;
    case 'iris': c.arc(W / 2, H / 2, p * Math.hypot(W / 2, H / 2) + 1, 0, Math.PI * 2); break;
    case 'diamond': { const r = p * (W / 2 + H / 2) + 1; c.moveTo(W / 2, H / 2 - r); c.lineTo(W / 2 + r, H / 2); c.lineTo(W / 2, H / 2 + r); c.lineTo(W / 2 - r, H / 2); c.closePath(); break; }
    case 'box': c.rect(W / 2 - p * W / 2, H / 2 - p * H / 2, p * W, p * H); break;
    case 'clock': { const R2 = Math.hypot(W, H); c.moveTo(W / 2, H / 2); c.arc(W / 2, H / 2, R2, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2); c.closePath(); break; }
    case 'barn': c.rect(W / 2 - p * W / 2, 0, p * W, H); break;
    default: c.rect(0, 0, p * W, H);
  }
}
// draw an image centred at cx,cy with scale, rotation and alpha
function drawAt(c, img, cx, cy, sx, sy, rot = 0, alpha = 1) {
  if (alpha <= 0.001 || sx <= 0.001 || sy <= 0.001) return;
  c.save(); c.globalAlpha = Math.min(1, alpha);
  c.translate(cx, cy); if (rot) c.rotate(rot); c.scale(sx, sy);
  c.drawImage(img, -img.width / 2, -img.height / 2);
  c.restore();
}
function shade(c, x, y, w, h, a) { if (a <= 0.001) return; c.fillStyle = `rgba(0,0,0,${Math.min(1, a).toFixed(3)})`; c.fillRect(x, y, w, h); }
const canFilter = (() => { try { return 'filter' in mk(2, 2).getContext('2d'); } catch (e) { return false; } })();
function cubeFaces(c, A, B, e, W, H, zoom) {
  c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
  const s = zoom ? 1 - 0.28 * Math.sin(Math.PI * e) : 1;
  c.save(); c.translate(W / 2, H / 2); c.scale(s, s); c.translate(-W / 2, -H / 2);
  const wa = W * (1 - e), wb = W * e, sq = 1 - 0.1 * Math.sin(Math.PI * e);
  if (wa > 0.5) { c.drawImage(A, 0, H * (1 - sq) / 2 * (e), wa, H * (1 - (1 - sq) * e)); shade(c, 0, 0, wa, H, e * 0.55); }
  if (wb > 0.5) { c.drawImage(B, wa, H * (1 - sq) / 2 * (1 - e), wb, H * (1 - (1 - sq) * (1 - e))); shade(c, wa, 0, wb, H, (1 - e) * 0.55); }
  c.restore();
}
function combine(c, p, tr, t) {
  const W = S.W, H = S.H, A = R.offA, B = R.offB;
  const e = tr.style === 'stinger' ? p : ease(p);
  switch (tr.style) {
    case 'vslide': c.drawImage(A, 0, 0); c.drawImage(B, 0, (1 - e) * H); break;
    case 'fly':
      c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
      drawAt(c, A, W / 2, H / 2, 1 - 0.18 * e, 1 - 0.18 * e); shade(c, 0, 0, W, H, e * 0.6);
      drawAt(c, B, W * (1.35 - 0.85 * e), H * (0.5 + 0.12 * Math.sin(Math.PI * e)), 0.2 + 0.8 * e, 0.2 + 0.8 * e);
      break;
    case 'flyrotate':
      c.drawImage(A, 0, 0); shade(c, 0, 0, W, H, e * 0.5);
      drawAt(c, B, W / 2, H / 2, 0.05 + 0.95 * e, 0.05 + 0.95 * e, (1 - e) * -Math.PI * 1.5, Math.min(1, e * 2));
      break;
    case 'crosszoom': {
      const blur = canFilter ? 10 * Math.sin(Math.PI * p) * (W / 1280) : 0;
      if (blur > 0.3) c.filter = `blur(${blur.toFixed(1)}px)`;
      c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
      const ka = ease(Math.min(1, p / 0.6)), kb = ease(Math.max(0, (p - 0.4) / 0.6));
      drawAt(c, A, W / 2, H / 2, 1 + 2 * ka, 1 + 2 * ka, 0, 1 - clamp((p - 0.4) / 0.2, 0, 1));
      drawAt(c, B, W / 2, H / 2, 3 - 2 * kb, 3 - 2 * kb, 0, clamp((p - 0.4) / 0.2, 0, 1));
      c.filter = 'none';
      break;
    }
    case 'merge': {
      const blur = canFilter ? 9 * Math.sin(Math.PI * p) * (W / 1280) : 0;
      if (blur > 0.3) c.filter = `blur(${blur.toFixed(1)}px)`;
      drawAt(c, A, W / 2, H / 2, 1 + 0.08 * e, 1 + 0.08 * e);
      drawAt(c, B, W / 2, H / 2, 1.08 - 0.08 * e, 1.08 - 0.08 * e, 0, e);
      c.filter = 'none';
      break;
    }
    case 'cube': cubeFaces(c, A, B, e, W, H, false); break;
    case 'cubezoom': cubeFaces(c, A, B, e, W, H, true); break;
    case 'alphafade':
      c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
      if (p < 0.5) { c.globalAlpha = 1 - p * 2; c.drawImage(A, 0, 0); } else { c.globalAlpha = p * 2 - 1; c.drawImage(B, 0, 0); }
      c.globalAlpha = 1; break;
    case 'dip':
      c.drawImage(p < 0.5 ? A : B, 0, 0);
      c.globalAlpha = p < 0.5 ? p * 2 : (1 - p) * 2;
      c.fillStyle = S.dip; c.fillRect(0, 0, W, H); c.globalAlpha = 1; break;
    case 'push': c.drawImage(A, -e * W, 0); c.drawImage(B, (1 - e) * W, 0); break;
    case 'slide': c.drawImage(A, 0, 0); c.drawImage(B, (1 - e) * W, 0); break;
    case 'zoom': {
      c.drawImage(A, 0, 0);
      const z = 0.15 + 0.85 * e;
      c.globalAlpha = Math.min(1, e * 1.5);
      c.drawImage(B, W * (1 - z) / 2, H * (1 - z) / 2, W * z, H * z);
      c.globalAlpha = 1; break;
    }
    case 'wipe':
      c.drawImage(A, 0, 0);
      c.save(); wipePath(c, e, tr.wipe, W, H); c.clip(); c.drawImage(B, 0, 0); c.restore(); break;
    case 'stinger': {
      c.drawImage(p < (tr.cut || 0.5) ? A : B, 0, 0);
      const st = getInput(tr.stinger);
      if (st) drawSource(c, st, 0, 0, W, H, t);
      break;
    }
    default:
      c.drawImage(A, 0, 0); c.globalAlpha = p; c.drawImage(B, 0, 0); c.globalAlpha = 1;
  }
}
export function pipRect(o, w, h) {
  const pw = w * o.size, ph = pw * 9 / 16, m = w * 0.04;
  if (o.pos === 'free') return { x: (o.x || 0) * w, y: (o.y || 0) * h, w: pw, h: ph };
  let x = o.pos.includes('l') ? m : w - m - pw;
  let y = o.pos.includes('t') ? m : h - m - ph;
  if (o.pos === 'c') { x = (w - pw) / 2; y = (h - ph) / 2; }
  return { x, y, w: pw, h: ph };
}
export function drawOverlay(ctx, i, a, w, h, t) {
  const o = S.ovl[i], inp = getInput(o.input);
  if (!inp || a <= 0.002) return;
  ctx.save();
  // overlay motion: alpha is the progress of the move
  const mv = o.trans;
  if (mv === 'zoom' && a < 0.999) { const z = 0.3 + 0.7 * a; ctx.translate(w / 2 * (1 - z), h / 2 * (1 - z)); ctx.scale(z, z); ctx.globalAlpha = Math.min(1, a * 1.4); }
  else if (mv && mv.startsWith('slide') && a < 0.999) {
    const k = 1 - a;
    ctx.translate(mv === 'slideL' ? -k * w : mv === 'slideR' ? k * w : 0, mv === 'slideU' ? -k * h : mv === 'slideD' ? k * h : 0);
  } else ctx.globalAlpha = Math.min(1, a);
  if (o.layout === 'pip') {
    const r = pipRect(o, w, h);
    if (o.border) { const b = Math.max(1.5, w * 0.0028); ctx.fillStyle = '#fff'; ctx.fillRect(r.x - b, r.y - b, r.w + 2 * b, r.h + 2 * b); }
    if (!['title', 'image'].includes(inp.type)) { ctx.fillStyle = '#000'; ctx.fillRect(r.x, r.y, r.w, r.h); }
    drawSource(ctx, inp, r.x, r.y, r.w, r.h, t);
  } else drawSource(ctx, inp, 0, 0, w, h, t);
  ctx.restore();
}
function keyAlphas() {
  const o = S.ovl[0];
  if (S.next.key) return [o.onAir ? 1 : 0, o.onAir ? 0 : 1];
  return [o.alpha, o.alpha];
}
function drawBase(ctx, id, k, w, h, t) {
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
  drawSource(ctx, getInput(id), 0, 0, w, h, t);
  if (k > 0.002) drawOverlay(ctx, 0, k, w, h, t);
}
export function renderProgram(t) {
  R.ui = false;
  const [kA, kB] = keyAlphas();
  const c = R.pctx, W = S.W, H = S.H;
  if (S.trans) {
    drawBase(R.actx, S.pgm, kA, W, H, t);
    drawBase(R.bctx, S.next.bkgd ? S.pvw : S.pgm, kB, W, H, t);
    combine(c, S.p, S.trans, t);
  } else drawBase(c, S.pgm, kA, W, H, t);
  for (let i = 1; i < S.ovl.length; i++) drawOverlay(c, i, S.ovl[i].alpha, W, H, t);
  drawStingers(c, W, H, t);
  drawStrokes(c, W, H);
  if (S.ftb.alpha > 0.002) { c.globalAlpha = S.ftb.alpha; c.fillStyle = '#000'; c.fillRect(0, 0, W, H); c.globalAlpha = 1; }
}
export function showProgram() { if (R.mon) R.mctx.drawImage(R.pgm, 0, 0, R.mon.width, R.mon.height); }
// vertical 9:16 output: a centre crop of program that can be moved left or right
export const vertical = { on: false, cv: null, x: null, offset: 0 };
export function renderVertical() {
  if (!vertical.on) return;
  const h = S.H, w = Math.round(h * 9 / 16);
  if (!vertical.cv || vertical.cv.width !== w || vertical.cv.height !== h) { vertical.cv = vertical.cv || mk(w, h); vertical.cv.width = w; vertical.cv.height = h; vertical.x = vertical.cv.getContext('2d', { alpha: false }); }
  const sx = clamp((S.W - w) / 2 + vertical.offset * (S.W - w) / 2, 0, S.W - w);
  vertical.x.drawImage(R.pgm, sx, 0, w, h, 0, 0, w, h);
}
export function renderPreview(t) {
  R.ui = true;
  const [, kB] = keyAlphas();
  const c = R.vctx, w = R.pvw.width, h = R.pvw.height;
  drawBase(c, S.next.bkgd ? S.pvw : S.pgm, kB, w, h, t);
  for (let i = 1; i < S.ovl.length; i++) drawOverlay(c, i, S.ovl[i].alpha, w, h, t);
  drawStingers(c, w, h, t);
  R.ui = false;
}
function drawStingers(c, w, h, t) {
  for (const o of S.ovl) if (o.sting) { const st = getInput(o.sting.id); if (st) drawSource(c, st, 0, 0, w, h, t); }
}
export function renderThumb(ctx, inp, t) {
  R.ui = true;
  const w = ctx.canvas.width, h = ctx.canvas.height;
  if (inp.type === 'title' || inp.chroma.on) {
    // checkerboard so transparent graphics are visible
    ctx.fillStyle = '#15191c'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1c2125';
    for (let yy = 0; yy < h; yy += 12) for (let xx = (yy / 12) % 2 ? 12 : 0; xx < w; xx += 24) ctx.fillRect(xx, yy, 12, 12);
  } else { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h); }
  drawSource(ctx, inp, 0, 0, w, h, t);
  R.ui = false;
}
