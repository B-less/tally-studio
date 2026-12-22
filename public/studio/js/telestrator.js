// Drawing on program: pen, highlighter, line, arrow, circle and box, straight onto the live picture.
// Strokes are stored as 0-1 positions, so they fit any output size and are part of recordings, streams and output windows.
import { S } from './state.js';
import { $, changed, clamp } from './util.js';

export const DRAW_TOOLS = { pen: 'Pen', marker: 'Highlighter', line: 'Line', arrow: 'Arrow', circle: 'Circle', box: 'Box' };
const COLORS = { Yellow: '#ffd400', Red: '#ff3b30', Blue: '#2f9bff', Green: '#34c759', White: '#ffffff', Black: '#101214' };
export const D = { on: false, tool: 'pen', color: '#ffd400', size: 2, fade: 0, clearOnCut: false, strokes: [], cur: null };
let lastPgm = null;
try { const o = JSON.parse(localStorage.getItem('tally-draw') || 'null'); if (o) for (const k of ['tool', 'color', 'size', 'fade', 'clearOnCut']) if (o[k] != null) D[k] = o[k]; } catch (e) { }
if (!DRAW_TOOLS[D.tool]) D.tool = 'pen';
const save = () => { try { localStorage.setItem('tally-draw', JSON.stringify({ tool: D.tool, color: D.color, size: D.size, fade: D.fade, clearOnCut: D.clearOnCut })); } catch (e) { } };

export function drawStrokes(c, w, h) {
  if (lastPgm !== S.pgm) { if (lastPgm && D.clearOnCut) { D.strokes = []; D.cur = null; } lastPgm = S.pgm; }
  if (!D.strokes.length && !D.cur) return;
  const now = performance.now();
  if (D.fade) D.strokes = D.strokes.filter(s => now - s.end < D.fade * 1000 + 600);
  c.save(); c.lineCap = c.lineJoin = 'round';
  for (const s of D.cur ? [...D.strokes, D.cur] : D.strokes) {
    const p = s.pts, lw = s.size * h * 0.0042 * (s.tool === 'marker' ? 5 : 1), a = p[0], b = p[p.length - 1];
    const fade = D.fade && s.end ? clamp(1 - (now - s.end - D.fade * 1000) / 600, 0, 1) : 1;
    c.globalAlpha = fade * (s.tool === 'marker' ? 0.42 : 1); c.strokeStyle = c.fillStyle = s.color; c.lineWidth = lw;
    c.beginPath();
    if (s.tool === 'pen' || s.tool === 'marker') {
      c.moveTo(a[0] * w, a[1] * h);
      if (p.length < 3) c.lineTo(b[0] * w + 0.01, b[1] * h);
      else { for (let i = 1; i < p.length - 1; i++) c.quadraticCurveTo(p[i][0] * w, p[i][1] * h, (p[i][0] + p[i + 1][0]) / 2 * w, (p[i][1] + p[i + 1][1]) / 2 * h); c.lineTo(b[0] * w, b[1] * h); }
      c.stroke();
    } else if (s.tool === 'circle') { c.ellipse((a[0] + b[0]) / 2 * w, (a[1] + b[1]) / 2 * h, Math.abs(b[0] - a[0]) / 2 * w, Math.abs(b[1] - a[1]) / 2 * h, 0, 0, Math.PI * 2); c.stroke(); }
    else if (s.tool === 'box') { c.rect(Math.min(a[0], b[0]) * w, Math.min(a[1], b[1]) * h, Math.abs(b[0] - a[0]) * w, Math.abs(b[1] - a[1]) * h); c.stroke(); }
    else {
      const x1 = a[0] * w, y1 = a[1] * h, x2 = b[0] * w, y2 = b[1] * h, len = Math.hypot(x2 - x1, y2 - y1), hd = Math.min(len, lw * 4.5 + h * 0.012), an = Math.atan2(y2 - y1, x2 - x1);
      const arrow = s.tool === 'arrow' && len > 1;
      c.moveTo(x1, y1); c.lineTo(arrow ? x2 - Math.cos(an) * hd * 0.7 : x2, arrow ? y2 - Math.sin(an) * hd * 0.7 : y2); c.stroke();
      if (arrow) { c.beginPath(); c.moveTo(x2, y2); for (const q of [-0.45, 0.45]) c.lineTo(x2 - Math.cos(an + q) * hd, y2 - Math.sin(an + q) * hd); c.closePath(); c.fill(); }
    }
  }
  c.restore();
}
export const drawUndo = () => { D.strokes.pop(); changed(); };
export const drawClear = () => { D.strokes = []; D.cur = null; changed(); };
export function drawMode(on = !D.on) { D.on = on; if (!on) finish(); changed(); }
function finish() { if (D.cur) { D.cur.end = performance.now(); D.strokes.push(D.cur); D.cur = null; if (D.strokes.length > 200) D.strokes.shift(); changed(); } }

export function setupDrawing() {
  const bar = document.createElement('div'); bar.id = 'drawbar'; bar.className = 'drawbar hidden'; bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', 'Draw on program');
  bar.innerHTML = `<b>Draw on program</b>
    <div class="lbtns" role="group" aria-label="Tool">${Object.entries(DRAW_TOOLS).map(([k, l]) => `<button class="lbtn" data-tool="${k}">${l}</button>`).join('')}</div>
    <div class="lbtns" role="group" aria-label="Colour">${Object.entries(COLORS).map(([n, c]) => `<button class="swatch" data-color="${c}" style="--c:${c}" title="${n}" aria-label="${n}"></button>`).join('')}</div>
    <div class="lbtns" role="group" aria-label="Thickness">${[[1, 'Thin'], [2, 'Medium'], [4, 'Thick']].map(([v, l]) => `<button class="lbtn" data-size="${v}">${l}</button>`).join('')}</div>
    <label>Fade <select id="drFade" aria-label="Fade drawings away">${[[0, 'Never'], [3, 'After 3 s'], [5, 'After 5 s'], [10, 'After 10 s']].map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
    <label class="lchk"><input type="checkbox" id="drCut"> Clear on a new input</label>
    <div class="lbtns end"><button class="lbtn" id="drUndo" title="Ctrl+Z">Undo</button><button class="lbtn" id="drClear" title="Delete">Clear</button><button class="lbtn on" id="drDone" title="Esc">Done</button></div>`;
  document.body.append(bar);
  bar.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.tool) D.tool = b.dataset.tool; else if (b.dataset.color) D.color = b.dataset.color; else if (b.dataset.size) D.size = +b.dataset.size;
    else if (b.id === 'drUndo') drawUndo(); else if (b.id === 'drClear') drawClear(); else if (b.id === 'drDone') drawMode(false);
    save(); changed();
  });
  $('#drFade', bar).value = D.fade; $('#drFade', bar).addEventListener('change', e => { D.fade = +e.target.value; const n = performance.now(); D.strokes.forEach(s => { s.end = n; }); save(); });
  $('#drCut', bar).checked = D.clearOnCut; $('#drCut', bar).addEventListener('change', e => { D.clearOnCut = e.target.checked; save(); });
  $('#drawBtn').addEventListener('click', () => drawMode());
  for (const cv of [$('#pgm'), $('#cleanCv')]) {
    // the full-screen canvas is letterboxed inside its element
    const at = e => { const r = cv.getBoundingClientRect(), k = Math.min(r.width / cv.width, r.height / cv.height), w = cv.width * k, h = cv.height * k; return [clamp((e.clientX - r.left - (r.width - w) / 2) / w, 0, 1), clamp((e.clientY - r.top - (r.height - h) / 2) / h, 0, 1)]; };
    cv.addEventListener('pointerdown', e => {
      if (!D.on || e.button) return;
      e.preventDefault(); finish(); try { cv.setPointerCapture(e.pointerId); } catch (e2) { }
      const p = at(e); D.cur = { tool: D.tool, color: D.color, size: D.size, pts: [p, p], pid: e.pointerId, end: 0 };
    });
    cv.addEventListener('pointermove', e => {
      if (!D.cur || D.cur.pid !== e.pointerId) return;
      const list = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
      for (const q of list.length ? list : [e]) { const p = at(q); if (D.cur.tool === 'pen' || D.cur.tool === 'marker') D.cur.pts.push(p); else D.cur.pts[1] = p; }
    });
    cv.addEventListener('pointerup', finish); cv.addEventListener('pointercancel', finish);
  }
  document.addEventListener('keydown', e => {
    if (!D.on || document.querySelector('dialog[open]') || /^(input|select|textarea)$/i.test(e.target.tagName)) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') drawUndo(); else if (e.key === 'Delete') drawClear(); else if (e.key === 'Escape' && $('#clean').classList.contains('hidden')) drawMode(false); else return;
    e.preventDefault(); e.stopPropagation();
  }, true);
}
export function refreshDrawing() {
  const bar = $('#drawbar'); if (!bar) return;
  bar.classList.toggle('hidden', !D.on); document.body.classList.toggle('drawing', D.on);
  const b = $('#drawBtn'); b.classList.toggle('amber', D.on); b.setAttribute('aria-pressed', D.on);
  if (!D.on) return;
  for (const [k, v] of [['tool', D.tool], ['color', D.color], ['size', String(D.size)]]) bar.querySelectorAll(`[data-${k}]`).forEach(x => { const on = x.dataset[k] === v; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
  $('#drUndo', bar).disabled = $('#drClear', bar).disabled = !D.strokes.length;
}
