// Video scopes: luma waveform and vectorscope of program or preview, in a small floating window.
import { R } from './render.js';
import { mk } from './util.js';

const SW = 240, SH = 135;
const src = mk(SW, SH), sx = src.getContext('2d', { willReadFrequently: true });
let box = null, timer = 0, which = 'pgm';

export function openScopes() {
  if (!box) build();
  box.classList.remove('hidden');
  clearInterval(timer); timer = setInterval(draw, 200); draw();
}
function closeScopes() { box.classList.add('hidden'); clearInterval(timer); timer = 0; }
export const toggleScopes = () => (box && !box.classList.contains('hidden') ? closeScopes() : openScopes());

function build() {
  box = document.createElement('div');
  box.className = 'scopes chassis';
  box.innerHTML = `<div class="schead"><b>Scopes</b><span class="lbtns"><button class="lbtn on" data-w="pgm">Program</button><button class="lbtn" data-w="pvw">Preview</button></span><button class="lbtn" data-x aria-label="Close scopes">Close</button></div>
    <div class="scbody"><figure><canvas width="256" height="160" id="scWave"></canvas><figcaption>Waveform (luma 0–100)</figcaption></figure>
    <figure><canvas width="160" height="160" id="scVec"></canvas><figcaption>Vectorscope</figcaption></figure></div>`;
  document.body.append(box);
  box.querySelectorAll('[data-w]').forEach(b => b.addEventListener('click', () => {
    which = b.dataset.w; box.querySelectorAll('[data-w]').forEach(x => x.classList.toggle('on', x === b)); draw();
  }));
  box.querySelector('[data-x]').addEventListener('click', closeScopes);
  // drag by the header
  const head = box.querySelector('.schead');
  let dx = 0, dy = 0, drag = false;
  head.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; drag = true; const r = box.getBoundingClientRect(); dx = e.clientX - r.left; dy = e.clientY - r.top; head.setPointerCapture(e.pointerId); });
  head.addEventListener('pointermove', e => { if (!drag) return; box.style.left = Math.max(0, e.clientX - dx) + 'px'; box.style.top = Math.max(0, e.clientY - dy) + 'px'; box.style.right = 'auto'; box.style.bottom = 'auto'; });
  head.addEventListener('pointerup', () => { drag = false; });
}

const wave = new Uint16Array(256 * 160), vec = new Uint16Array(160 * 160);
function draw() {
  const cv = which === 'pgm' ? R.mon || R.pgm : R.pvw;
  if (!cv || !box) return;
  sx.drawImage(cv, 0, 0, SW, SH);
  const d = sx.getImageData(0, 0, SW, SH).data;
  wave.fill(0); vec.fill(0);
  for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) {
    const p = (y * SW + x) * 4, r = d[p], g = d[p + 1], b = d[p + 2];
    const Y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const wx = Math.floor(x * 256 / SW), wy = 159 - Math.round(Y / 255 * 159);
    wave[wy * 256 + wx]++;
    const cb = -0.1146 * r - 0.3854 * g + 0.5 * b, cr = 0.5 * r - 0.4542 * g - 0.0458 * b;
    const vx = Math.round(80 + cb / 128 * 76), vy = Math.round(80 - cr / 128 * 76);
    if (vx >= 0 && vx < 160 && vy >= 0 && vy < 160) vec[vy * 160 + vx]++;
  }
  paint(box.querySelector('#scWave'), wave, 256, 160, 3, [120, 255, 140], ctx => {
    ctx.strokeStyle = 'rgba(255,255,255,.18)'; ctx.fillStyle = 'rgba(255,255,255,.4)'; ctx.font = '9px monospace';
    for (const v of [0, 25, 50, 75, 100]) { const y = 159 - v / 100 * 159; ctx.beginPath(); ctx.moveTo(0, y + .5); ctx.lineTo(256, y + .5); ctx.stroke(); ctx.fillText(v, 2, Math.max(9, y - 2)); }
  });
  paint(box.querySelector('#scVec'), vec, 160, 160, 2, [255, 230, 120], ctx => {
    ctx.strokeStyle = 'rgba(255,255,255,.18)';
    ctx.beginPath(); ctx.arc(80, 80, 76, 0, Math.PI * 2); ctx.moveTo(80, 4); ctx.lineTo(80, 156); ctx.moveTo(4, 80); ctx.lineTo(156, 80); ctx.stroke();
    // colour targets (75% bars): R, Mg, B, Cy, G, Yl
    const targets = [['R', 191, 0, 0], ['Mg', 191, 0, 191], ['B', 0, 0, 191], ['Cy', 0, 191, 191], ['G', 0, 191, 0], ['Yl', 191, 191, 0]];
    ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.font = '9px monospace';
    for (const [n, r, g, b] of targets) {
      const cb = -0.1146 * r - 0.3854 * g + 0.5 * b, cr = 0.5 * r - 0.4542 * g - 0.0458 * b;
      const x = 80 + cb / 128 * 76, y = 80 - cr / 128 * 76;
      ctx.strokeRect(x - 4, y - 4, 8, 8); ctx.fillText(n, x + 6, y + 3);
    }
  });
}
function paint(cv, bins, w, h, gain, col, overlay) {
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(w, h), o = img.data;
  for (let i = 0; i < bins.length; i++) {
    const v = Math.min(1, bins[i] * gain / 12), p = i * 4;
    o[p] = col[0] * v; o[p + 1] = col[1] * v; o[p + 2] = col[2] * v; o[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  overlay(ctx);
}
