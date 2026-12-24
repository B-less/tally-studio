// Multiview: preview and program on top, every input below with tally borders, for a second screen.
import { S, tally, inputNum } from './state.js';
import { R, renderThumb } from './render.js';
import { mk, pad } from './util.js';

export const MV = { on: false, cv: null, x: null, thumbs: new Map(), last: 0 };
const COND = '"Barlow Condensed","Arial Narrow",sans-serif', MONO = '"Share Tech Mono",ui-monospace,monospace';

const PVW = '#FF8C00', PGM = '#0A8A0A'; // same tally colours as the studio window

export function multiviewStream() {
  MV.on = true;
  if (!MV.cv) { MV.cv = mk(1280, 720); MV.x = MV.cv.getContext('2d', { alpha: false }); }
  renderMultiview(Date.now());
  if (!MV.stream || MV.stream.getVideoTracks().every(t => t.readyState === 'ended')) MV.stream = MV.cv.captureStream(S.fps);
  return MV.stream;
}
function label(c, text, x, y, w, h, bg) {
  c.fillStyle = bg; c.fillRect(x, y, w, h);
  c.fillStyle = '#fff'; c.font = `600 ${Math.round(h * 0.72)}px ${COND}`; c.textBaseline = 'middle';
  c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip(); c.fillText(text, x + 6, y + h / 2 + 1); c.restore();
  c.textBaseline = 'alphabetic';
}
export function renderMultiview(t) {
  if (!MV.on || !MV.cv) return;
  const c = MV.x, W = 1280, H = 720, tl = tally();
  c.fillStyle = '#0b0c0d'; c.fillRect(0, 0, W, H);
  const pw = 628, ph = Math.round(pw * 9 / 16), py = 8;
  c.drawImage(R.pvw, 8, py, pw, ph); c.drawImage(R.mon || R.pgm, W - 8 - pw, py, pw, ph);
  c.lineWidth = 4;
  c.strokeStyle = PVW; c.strokeRect(8, py, pw, ph);
  c.strokeStyle = PGM; c.strokeRect(W - 8 - pw, py, pw, ph);
  const pg = S.inputs.find(i => i.id === S.pgm), pv = S.inputs.find(i => i.id === S.pvw);
  label(c, 'PREVIEW  ' + (pv ? pv.name : ''), 8, py + ph - 24, pw, 24, 'rgba(190,95,0,.95)');
  label(c, 'PROGRAM  ' + (pg ? pg.name : ''), W - 8 - pw, py + ph - 24, pw, 24, 'rgba(0,100,0,.95)');
  // status line
  const d = new Date(), y0 = py + ph + 8;
  c.fillStyle = '#E6EAED'; c.font = `400 22px ${MONO}`; c.textBaseline = 'middle';
  c.fillText(`${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`, 12, y0 + 13);
  let sx = 140;
  const badge = (txt, col) => { c.font = `700 15px ${COND}`; const w = c.measureText(txt).width + 16; c.fillStyle = col; c.fillRect(sx, y0 + 2, w, 22); c.fillStyle = '#fff'; c.fillText(txt, sx + 8, y0 + 14); sx += w + 8; };
  if (S.rec.state === 'live') badge('REC', '#E3281F');
  if (S.stream.state === 'live') badge('LIVE', '#B0150F');
  if (S.mc.state === 'live') badge('MULTICORDER', '#7a2a20');
  if (S.ftb.on) badge('FADE TO BLACK', '#333');
  S.ovl.forEach((o, i) => { if (o.onAir) badge('OVL ' + (i + 1), '#8a5a00'); });
  c.textBaseline = 'alphabetic';
  // inputs grid
  const list = S.inputs, n = list.length;
  const top = y0 + 32, avail = H - top - 6;
  const cols = n <= 8 ? 8 : n <= 16 ? 8 : 10;
  const rows = Math.max(1, Math.ceil(n / cols));
  const cw = (W - 8 * 2 - (cols - 1) * 6) / cols;
  const chh = Math.min(cw * 9 / 16, (avail - (rows - 1) * 6) / rows - 18);
  const cww = chh * 16 / 9;
  list.forEach((inp, k) => {
    const col = k % cols, row = Math.floor(k / cols);
    const x = 8 + col * (cw + 6) + (cw - cww) / 2, y = top + row * (chh + 18 + 6);
    let tc = MV.thumbs.get(inp.id);
    if (!tc) { tc = mk(256, 144); tc._x = tc.getContext('2d', { alpha: false }); MV.thumbs.set(inp.id, tc); }
    if (R.frame % 3 === k % 3) renderThumb(tc._x, inp, t);
    c.drawImage(tc, x, y, cww, chh);
    const onP = tl.pgm.has(inp.id), onV = tl.pvw.has(inp.id);
    c.lineWidth = 3; c.strokeStyle = onP ? PGM : onV ? PVW : '#2a2e33'; c.strokeRect(x, y, cww, chh);
    label(c, `${inputNum(inp.id)}  ${inp.name}`, x, y + chh, cww, 18, onP ? '#006400' : onV ? '#A85500' : '#1a1d20');
  });
  if (R.frame % 120 === 0) for (const id of MV.thumbs.keys()) if (!S.inputs.some(i => i.id === id)) MV.thumbs.delete(id);
}
