// The canvas: select, move, resize and edit anything on the picture. It edits titles (any piece of them), scene layers,
// the framing of cameras, videos and images, and where overlays sit. Changes are live and can be undone.
import { S, TYPES, LAYOUTS, MAX_LAYERS, sceneRects, getInput, inputNum, videoEl, newInput, tally } from './state.js';
import { $, esc, clamp, changed, upload, fmtTime } from './util.js';
import { R, drawSource, drawOverlay, pipRect } from './render.js';
import { newItem, newPlace, PLACES, fromTemplate, boxOf, colorOf, itemText, FONTS, FIELDS, AUTO, ITEM_TYPES, cdOf, cdRun, cdReset, cdSet, parseTime, tickerRun, tickerOn } from './design.js';
import { ovlAssign } from './switcher.js';
import { delayFrame } from './delay.js';
import { gtObjects, gtFields, gtRemove, gtCopy, gtOrder, vsObjects, vsFields, vsAdd, vsPut } from './cvmore.js';
import { applyEdits, titleIn, titleTime } from './gtitle.js';

const W = 1280, H = 720, MX = 70, MY = 50; // page size, and the margin shown around it
const PIC = ['camera', 'screen', 'web', 'video', 'list', 'image', 'guest', 'netstream', 'photos', 'delay'];
const clone = o => JSON.parse(JSON.stringify(o));
const rad = a => a * Math.PI / 180;
const rot2 = (x, y, a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
let hooks = {}, d = null, cv, ctx, k = 1, dpr = 1;
let tid = null, sel = new Set(), back = [], undo = [], redo = [], lastTag = '', lastT = 0;
let drag = null, guides = [], snap = true, safe = false, raf = 0, propSync = [], listSig = '', cache = null, lib = [];

export function setupCanvas(h) { hooks = h; }
export const canEdit = inp => !!inp && !['audio', 'audiofile', 'black'].includes(inp.type);

/* ---------- what is being edited ---------- */
const target = () => (tid === 'ovl' ? null : getInput(tid));
const kindOf = () => { const i = target(); return tid === 'ovl' ? 'ovl' : !i ? 'none' : ['title', 'scene', 'gt', 'vset'].includes(i.type) ? i.type : PIC.includes(i.type) ? 'pic' : 'plain'; };
// a ready-made template is shown as its pieces; the title only becomes a free design at the first edit
function items(inp) {
  const T = inp.title;
  if (T.template === 'canvas') return T.items;
  if (inp.type === 'gt') return []; // only what was added to it
  const sig = inp.id + JSON.stringify([T.template, T.bg, !!T.title, !!T.sub, !!T.label]);
  if (!cache || cache.sig !== sig) cache = { sig, items: fromTemplate(T) };
  return cache.items;
}
const drawT = inp => (inp.title.template === 'canvas' ? inp.title : Object.assign(Object.create(inp.title), { items: items(inp) }));

function picGeom(inp) {
  const el = ['image', 'photos'].includes(inp.type) ? inp.rt.el : inp.type === 'delay' ? delayFrame(inp) : videoEl(inp);
  const sw = el ? el.naturalWidth || el.videoWidth || el.displayWidth || 0 : 0, sh = el ? el.naturalHeight || el.videoHeight || el.displayHeight || 0 : 0;
  if (!sw || !sh) return null;
  const c = inp.crop, r = ((inp.rot || 0) % 360 + 360) % 360, side = r === 90 || r === 270;
  const cw = sw * (1 - c.l - c.r), ch = sh * (1 - c.t - c.b), a = side ? ch / cw : cw / ch;
  const cover = inp.type === 'camera' || inp.type === 'guest' || (inp.type === 'photos' && inp.show.fit === 'cover');
  let bw, bh; if (cover === (a > W / H)) { bh = H; bw = H * a; } else { bw = W; bh = W / a; }
  return { bw, bh };
}
function own(inp) {
  const T = drawT(inp);
  return items(inp).map(it => ({ id: it.id, name: it.name || (it.type === 'text' ? itemText(it, T).slice(0, 24) : '') || ITEM_TYPES[it.type], sub: ITEM_TYPES[it.type], it, box: () => boxOf(it, drawT(inp)), rot: true, size: 'free', hide: it.hide, lock: it.lock, flag: n => { it[n] = !it[n]; }, ratio: it.type === 'image', fs: it.type === 'text' ? { get: () => it.size, set: v => { it.size = v; } } : null, pic: it.type === 'image' ? x => { it.url = x.url; it.srcName = x.name; } : null,
      set: b => { if (it.fit && (Math.abs(b.w - boxOf(it, drawT(inp)).w) > 0.5)) it.fit = null; if (it.fit && !it.fit.center) { it.x = b.x; it.y = b.y; it.h = b.h; } else if (it.fit) { it.x = b.x + b.w / 2 - it.w / 2; it.y = b.y; it.h = b.h; } else Object.assign(it, { x: b.x, y: b.y, w: b.w, h: b.h }); if (b.rot != null) it.rot = b.rot; } }));
}
function objects() {
  const inp = target();
  switch (kindOf()) {
    case 'gt': return gtObjects(inp).concat(own(inp));
    case 'vset': return vsObjects(inp);
    case 'title': return own(inp);
    case 'scene': return inp.layers.map((id, n) => {
      const li = getInput(id), r = () => sceneRects(inp)[n];
      return { id: 'L' + n, n, name: li ? li.name : 'Missing input', sub: `Layer ${n + 1}`, input: id, size: 'free', gone: !r(),
        box: () => { const q = r() || [0, 0, 0, 0]; return { x: q[0] * W, y: q[1] * H, w: q[2] * W, h: q[3] * H, rot: 0 }; },
        set: b => { const q = inp.rects[n]; inp.rects[n] = [b.x / W, b.y / H, b.w / W, b.h / H, q && q[4] != null ? q[4] : 1]; } };
    }).filter(o => !o.gone);
    case 'pic': return picGeom(inp) ? [{ id: 'pic', name: 'Picture', sub: TYPES[inp.type], size: 'aspect', crop: !(inp.rot || inp.flipH || inp.flipV),
      box: () => { const g = picGeom(inp) || { bw: W, bh: H }, w = g.bw * inp.zoom, h = g.bh * inp.zoom; return { x: W / 2 + inp.panX * W / 2 - w / 2, y: H / 2 + inp.panY * H / 2 - h / 2, w, h, rot: 0 }; },
      set: b => { const g = picGeom(inp); if (!g) return; inp.zoom = clamp(b.w / g.bw, 0.05, 10); inp.panX = clamp((b.x + b.w / 2 - W / 2) / (W / 2), -3, 3); inp.panY = clamp((b.y + b.h / 2 - H / 2) / (H / 2), -3, 3); } }] : [];
    case 'ovl': return S.ovl.map((o, n) => { const i = getInput(o.input), pip = o.layout === 'pip'; return { id: 'O' + n, n, name: `Overlay ${n + 1}`, sub: i ? i.name + (o.onAir ? ' · on air' : '') : 'Empty', input: o.input, empty: !i, size: 'aspect', fixed: !pip,
      box: () => { const r = pip ? pipRect(o, W, H) : { x: 0, y: 0, w: W, h: H }; return { ...r, rot: 0 }; },
      set: b => { o.pos = 'free'; o.size = clamp(b.w / W, 0.05, 1.5); o.x = b.x / W; o.y = b.y / H; } }; });
  }
  return [];
}
const DESIGN = ['title', 'gt']; // both can hold texts, boxes and pictures of your own
const chosen = () => objects().filter(o => sel.has(o.id));

/* ---------- undo ---------- */
function grab() {
  const i = target();
  switch (kindOf()) {
    case 'title': { const T = clone(i.title); delete T.cd; delete T.tk; delete T.scoreA; delete T.scoreB; return { id: tid, title: T }; } // live scores and clocks are never rolled back
    case 'gt': { const g = clone({ text: i.gt.text, img: i.gt.img, ed: i.gt.ed, order: i.gt.order, all: i.gt.all }); return { id: tid, gt: g, extra: clone(i.title.template === 'canvas' ? i.title.items : []) }; }
    case 'vset': return { id: tid, vs: clone(i.vs) };
    case 'scene': return { id: tid, scene: clone({ layout: i.layout, layers: i.layers, rects: i.rects, bg: i.bg }) };
    case 'ovl': return { id: tid, ovl: S.ovl.map(o => ({ layout: o.layout, pos: o.pos, x: o.x, y: o.y, size: o.size, border: o.border })) };
    default: return i ? { id: tid, pic: clone({ name: i.name, color: i.color, zoom: i.zoom, panX: i.panX, panY: i.panY, rot: i.rot, flipH: i.flipH, flipV: i.flipV, crop: i.crop, cc: i.cc }) } : null;
  }
}
function put(s) {
  if (s.id !== tid) { tid = s.id; sel.clear(); fillTargets(); }
  const i = target();
  if (s.ovl) s.ovl.forEach((o, n) => Object.assign(S.ovl[n], o));
  else if (s.vs) vsPut(i, clone(s.vs));
  else if (s.gt) { Object.assign(i.gt, clone(s.gt)); i.rt.shown = { ...i.gt.text }; i.title.template = 'canvas'; i.title.items = s.extra; applyEdits(i); }
  else if (i) {
    const now = new Map((s.title && i.title.items || []).map(q => [q.id, q]));
    if (s.title) for (const q of s.title.items || []) { const n = now.get(q.id); if (n && n.cd && q.cd) q.cd = n.cd; if (n && n.tk) q.tk = n.tk; }
    Object.assign(i, s.pic || s.scene || {}); if (s.title) Object.assign(i.title, s.title);
  }
  cache = null; structural();
}
// call before every change; repeated changes to the same thing within a second are one undo step
function begin(tag = '') {
  const now = performance.now(), i = target();
  if (!(tag && tag === lastTag && now - lastT < 1000)) { const g = grab(); if (g) { undo.push(g); if (undo.length > 80) undo.shift(); redo.length = 0; } }
  lastTag = tag; lastT = now;
  if (kindOf() === 'title' && i.title.template !== 'canvas') { i.title.items = items(i); i.title.template = 'canvas'; }
  if (kindOf() === 'gt' && i.title.template !== 'canvas') { i.title.items = []; i.title.template = 'canvas'; }
  if (kindOf() === 'scene' && i.layout !== 'custom') { const r = sceneRects(i); i.layers = i.layers.slice(0, r.length); i.rects = r.slice(0, i.layers.length).map(q => [q[0], q[1], q[2], q[3], 1]); i.layout = 'custom'; }
  buttons();
}
function step(from, to) {
  const s = from.pop(); if (!s) return;
  if (s.id !== 'ovl' && !getInput(s.id)) return step(from, to);
  const was = tid; tid = s.id; const g = grab(); tid = was; if (g) to.push(g);
  put(s); lastTag = '';
}
function structural() { listSig = ''; const ids = new Set(objects().map(o => o.id)); sel = new Set([...sel].filter(i => ids.has(i))); props(); buttons(); changed(); }
function select(ids) { sel = new Set(ids); listSig = ''; props(); buttons(); }

/* ---------- actions ---------- */
const freeName = n => { const used = new Set(items(target()).map(q => q.name)); let k = 1, s = n; while (used.has(s)) s = `${n} ${++k}`; return s; };
// the first timer uses the title's own time; the next ones each get their own
const newTimer = () => ({ name: freeName('Timer'), ...(items(target()).some(q => /timer/.test(q.bind || '')) ? { cd: { dur: 300, left: 300, run: false, t0: 0 } } : {}) });
function add(type, p = {}) {
  const i = target(); if (!DESIGN.includes(kindOf())) return;
  begin();
  const it = newItem(type, p); i.title.items.push(it); sel = new Set([it.id]); structural();
}
function remove() {
  const list = chosen().filter(o => !o.lock && !o.whole); if (!list.length || !['title', 'scene', 'gt', 'vset'].includes(kindOf())) return;
  const i = target(); begin();
  if (kindOf() === 'gt') gtRemove(i, list.filter(o => o.gt).map(o => o.gt));
  if (kindOf() === 'vset') i.vs.layers = i.vs.layers.filter(l => !list.some(o => o.vs === l));
  else if (DESIGN.includes(kindOf())) { const ids = new Set(list.map(o => o.id)); i.title.items = i.title.items.filter(x => !ids.has(x.id)); }
  else { const ns = new Set(list.map(o => o.n)); i.layers = i.layers.filter((_, n) => !ns.has(n)); i.rects = i.rects.filter((_, n) => !ns.has(n)); }
  sel.clear(); structural();
}
function duplicate() {
  const list = chosen().filter(o => !o.whole), i = target(); if (!list.length) return;
  if (kindOf() === 'vset') {
    if (i.vs.layers.length + list.length > 20) { say('A set can have up to 20 layers.'); return; }
    begin(); const from = i.vs.layers.length; for (const o of list) { const l = clone(o.vs); l.x += .04; l.y -= .05; l.o = { x: l.x, y: l.y, zx: l.zx, zy: l.zy }; l.lock = false; i.vs.layers.push(l); }
    sel = new Set(list.map((_, n) => 'V' + (from + n))); structural();
  } else if (DESIGN.includes(kindOf())) {
    begin(); const copies = list.filter(o => o.gt).map(o => 'G' + gtCopy(i, o.gt)), made = list.filter(o => o.it).map(o => Object.assign(newItem(o.it.type), clone(o.it), { id: newItem('rect').id, x: o.it.x + 20, y: o.it.y + 20 }));
    i.title.items.push(...made); sel = new Set(copies.concat(made.map(m => m.id))); structural();
  } else if (kindOf() === 'scene') {
    if (i.layers.length + list.length > MAX_LAYERS) { say(`A scene can have up to ${MAX_LAYERS} layers.`); return; }
    begin(); const from = i.layers.length;
    for (const o of list) { const r = i.rects[o.n].slice(); r[0] += .02; r[1] += .03; i.layers.push(i.layers[o.n]); i.rects.push(r); }
    sel = new Set(list.map((_, n) => 'L' + (from + n))); structural();
  }
}
function reorder(by) { // +1 forward, -1 backward
  const o = chosen()[0], i = target(); if (!o || o.whole || !['title', 'scene', 'gt', 'vset'].includes(kindOf())) return;
  if (o.gt) { begin('order'); gtOrder(i, o.gt, by); structural(); return; }
  if (o.vs) { const l = i.vs.layers, m = o.n + by; if (!l[m]) return; begin('order'); [l[o.n], l[m]] = [l[m], l[o.n]]; sel = new Set(['V' + m]); structural(); return; }
  const n = o.it ? items(i).indexOf(o.it) : o.n, m = n + by, len = o.it ? items(i).length : i.layers.length;
  if (m < 0 || m >= len) return;
  begin('order');
  const swap = a => { [a[n], a[m]] = [a[m], a[n]]; };
  if (o.it) swap(i.title.items); else { swap(i.layers); swap(i.rects); sel = new Set(['L' + m]); }
  structural();
}
function align(how) {
  const list = chosen().filter(o => !o.fixed && !o.lock && !o.empty); if (!list.length) return;
  begin();
  // one object lines up with the page; several line up with each other
  const bs = list.map(o => o.box());
  const f = list.length === 1 ? { x: 0, y: 0, r: W, b: H } : { x: Math.min(...bs.map(b => b.x)), y: Math.min(...bs.map(b => b.y)), r: Math.max(...bs.map(b => b.x + b.w)), b: Math.max(...bs.map(b => b.y + b.h)) };
  setAll(list.map((o, n) => {
    const b = bs[n];
    if (how === 'l') b.x = f.x; if (how === 'r') b.x = f.r - b.w; if (how === 'c') b.x = (f.x + f.r - b.w) / 2;
    if (how === 't') b.y = f.y; if (how === 'b') b.y = f.b - b.h; if (how === 'm') b.y = (f.y + f.b - b.h) / 2;
    return [o, b];
  }));
  changed();
}
// boxes that follow a text are placed after it
const setAll = l => l.sort((p, q) => (p[0].late || 0) - (q[0].late || 0)).forEach(([o, b]) => o.set(b));
function open(id, remember = true) {
  if (id !== 'ovl' && !canEdit(getInput(id))) return;
  if (remember && tid && tid !== id) back.push(tid);
  tid = id; sel.clear(); cache = null; lastTag = ''; fillTargets(); structural();
}

/* ---------- drawing ---------- */
function frame() {
  if (!d.open) { raf = 0; return; }
  raf = requestAnimationFrame(frame);
  if (tid !== 'ovl' && !target()) { const n = S.inputs.find(canEdit); open(n ? n.id : 'ovl', false); }
  const t = Date.now(), inp = target(), kind = kindOf();
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#0b0d0e'; ctx.fillRect(0, 0, cv.width, cv.height);
  const z = k * dpr; ctx.setTransform(z, 0, 0, z, MX * z, MY * z);
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
  ctx.fillStyle = '#15191c'; ctx.fillRect(0, 0, W, H); ctx.fillStyle = '#1e2428';
  for (let y = 0; y < H; y += 20) for (let x = (y / 20) % 2 ? 20 : 0; x < W; x += 40) ctx.fillRect(x, y, 20, 20);
  R.ui = !(performance.now() < playing);
  try {
    if (kind === 'ovl') {
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); drawSource(ctx, getInput(S.pgm), 0, 0, W, H, t);
      S.ovl.forEach((o, i) => { if (o.input) drawOverlay(ctx, i, o.onAir ? 1 : sel.has('O' + i) ? 0.85 : 0.4, W, H, t); });
    } else if (inp) drawSource(ctx, inp, 0, 0, W, H, t);
  } catch (e) { console.error(e); }
  R.ui = false;
  ctx.restore();
  const line = (c, w, dash = []) => { ctx.strokeStyle = c; ctx.lineWidth = w / k; ctx.setLineDash(dash.map(n => n / k)); };
  line('#59626a', 1); ctx.strokeRect(0, 0, W, H);
  if (safe) { line('rgba(255,255,255,.4)', 1, [5, 5]); ctx.strokeRect(W * .05, H * .05, W * .9, H * .9); ctx.strokeRect(W * .1, H * .1, W * .8, H * .8); }
  for (const g of guides) { line('#4AA8FF', 1); ctx.beginPath(); if (g.x != null) { ctx.moveTo(g.x, -MY); ctx.lineTo(g.x, H + MY); } else { ctx.moveTo(-MX, g.y); ctx.lineTo(W + MX, g.y); } ctx.stroke(); }
  const list = chosen();
  for (const o of list) {
    if (o.empty) continue;
    const b = o.box();
    ctx.save(); ctx.translate(b.x + b.w / 2, b.y + b.h / 2); ctx.rotate(rad(b.rot));
    line('#000', 3.5); ctx.strokeRect(-b.w / 2, -b.h / 2, b.w, b.h); line('#FFB000', 1.75, o.lock || o.fixed ? [6, 4] : []); ctx.strokeRect(-b.w / 2, -b.h / 2, b.w, b.h);
    ctx.setLineDash([]);
    if (list.length === 1 && !o.lock && !o.fixed) for (const h of handles(o, b)) {
      const q = (h.crop ? 4 : 5.5) / k; ctx.fillStyle = h.crop ? '#4AA8FF' : '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.25 / k;
      if (h.turn) { ctx.beginPath(); ctx.moveTo(0, -b.h / 2); ctx.lineTo(h.x, h.y); ctx.strokeStyle = '#FFB000'; ctx.stroke(); ctx.strokeStyle = '#000'; ctx.beginPath(); ctx.arc(h.x, h.y, q, 0, 7); ctx.fill(); ctx.stroke(); } else { const wq = h.crop && !h.hx ? q * 2.6 : q, hq = h.crop && !h.hy ? q * 2.6 : q; ctx.fillRect(h.x - wq, h.y - hq, wq * 2, hq * 2); ctx.strokeRect(h.x - wq, h.y - hq, wq * 2, hq * 2); }
    }
    ctx.restore();
  }
  if (drag && drag.band) { const b = drag.band; line('#FFB000', 1, [4, 3]); ctx.strokeRect(b.x, b.y, b.w, b.h); }
  ctx.setLineDash([]);
  if (R.frame % 5 === 0) sync();
}
function handles(o, b) {
  const out = [];
  for (const hy of [-1, 0, 1]) for (const hx of [-1, 0, 1]) {
    if (!hx && !hy) continue;
    const side = !hx || !hy;
    if (side && o.size === 'aspect' && !o.crop) continue;
    out.push({ hx, hy, x: hx * b.w / 2, y: hy * b.h / 2, crop: side && !!o.crop });
  }
  if (o.rot) out.push({ turn: true, x: 0, y: -b.h / 2 - 26 / k });
  return out;
}

/* ---------- pointer ---------- */
const at = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / k - MX, (e.clientY - r.top) / k - MY]; };
const local = (b, x, y) => rot2(x - b.x - b.w / 2, y - b.y - b.h / 2, -rad(b.rot || 0));
let playing = 0; // shows the title's entrance until then
function play() {
  const i = target(), ms = titleTime(i); if (!ms) { say('This title has no entrance of its own.'); return; }
  if (tally().pgm.has(tid) || S.ovl.some(o => o.onAir && o.input === tid)) { say('It is on air now, so the entrance is not played.'); return; }
  select([]); titleIn(i); playing = performance.now() + ms + 300;
}
function hit(x, y) {
  const list = objects().filter(o => !o.hide && !o.lock && !o.empty);
  // full-frame overlays cover everything, so only positioned ones are picked by clicking
  if (sel.has('ALL')) { const o = list.find(q => q.whole), b = o && o.box(); if (b && x >= b.x && y >= b.y && x <= b.x + b.w && y <= b.y + b.h) return o; }
  for (const o of list.reverse()) { if (o.fixed || o.whole || o.solid && !o.solid(x, y)) continue; const b = o.box(), [lx, ly] = local(b, x, y), p = 3 / k; if (Math.abs(lx) <= b.w / 2 + p && Math.abs(ly) <= b.h / 2 + p) return o; }
  return null;
}
function handleAt(x, y, touch) {
  const l = chosen(); if (l.length !== 1 || l[0].lock || l[0].fixed || l[0].empty) return null;
  const b = l[0].box(), [lx, ly] = local(b, x, y), r = (touch ? 20 : 11) / k;
  const best = handles(l[0], b).map(h => [Math.hypot(h.x - lx, h.y - ly), h]).sort((p, q) => p[0] - q[0])[0];
  return best && best[0] <= r ? { o: l[0], h: best[1], b } : null;
}
const CURS = ['nwse-resize', 'ns-resize', 'nesw-resize', 'ew-resize'];
function cursor(h, b) { if (h.turn) return 'grab'; const a = Math.round(((Math.atan2(h.hy, h.hx) * 180 / Math.PI + (b.rot || 0)) % 180 + 180) % 180 / 45) % 4; return CURS[[3, 0, 1, 2][a]]; }
function down(e) {
  if (e.button) return;
  playing = 0;
  cv.focus({ preventScroll: true }); cv.setPointerCapture(e.pointerId);
  const [x, y] = at(e), h = handleAt(x, y, e.pointerType === 'touch');
  if (h) { drag = { kind: h.h.turn ? 'turn' : h.h.crop ? 'crop' : 'size', ...h, x, y, b0: h.b, fs0: h.o.fs && h.o.fs.get(), crop0: h.o.crop && { ...target().crop } }; return; }
  const o = hit(x, y);
  if (!o) { if (!e.shiftKey) select([]); drag = { kind: 'band', x, y }; return; }
  if (e.shiftKey) { const s = new Set(sel); s.has(o.id) ? s.delete(o.id) : s.add(o.id); select(s); } else if (!sel.has(o.id)) select([o.id]);
  drag = { kind: 'move', x, y, objs: chosen().filter(q => !q.lock && !q.fixed && !q.empty).map(q => ({ o: q, b: q.box() })) };
}
function snapLines(skip) {
  const xs = [0, W / 2, W, W * .05, W * .95], ys = [0, H / 2, H, H * .05, H * .95];
  for (const o of objects()) { if (skip.has(o.id) || skip.has('ALL') || o.whole || o.hide || o.empty || o.fixed) continue; const b = o.box(); if (b.rot) continue; xs.push(b.x, b.x + b.w / 2, b.x + b.w); ys.push(b.y, b.y + b.h / 2, b.y + b.h); }
  return { xs, ys };
}
function nearest(vals, lines) { let best = null; for (const v of vals) for (const l of lines) { const dd = l - v; if (Math.abs(dd) < 7 / k && (!best || Math.abs(dd) < Math.abs(best.dd))) best = { dd, l }; } return best; }
function move(e) {
  const [x, y] = at(e);
  if (!drag) { const h = handleAt(x, y); cv.style.cursor = h ? cursor(h.h, h.b) : hit(x, y) ? 'move' : 'default'; return; }
  const dx = x - drag.x, dy = y - drag.y;
  if (!drag.on) { if (Math.hypot(dx, dy) < 3 / k) return; drag.on = true; if (drag.kind !== 'band') { begin(); drag.lines = snapLines(sel); } }
  guides = [];
  const free = !snap || e.ctrlKey || e.metaKey;
  if (drag.kind === 'band') {
    const b = drag.band = { x: Math.min(x, drag.x), y: Math.min(y, drag.y), w: Math.abs(dx), h: Math.abs(dy) };
    const ids = objects().filter(o => !o.whole && !o.hide && !o.lock && !o.empty && !o.fixed).filter(o => { const q = o.box(); return q.x >= b.x && q.y >= b.y && q.x + q.w <= b.x + b.w && q.y + q.h <= b.y + b.h; }).map(o => o.id);
    if (ids.join() !== [...sel].join()) select(ids);
    return;
  }
  if (drag.kind === 'move') {
    let mx = dx, my = dy;
    if (e.shiftKey) Math.abs(dx) > Math.abs(dy) ? my = 0 : mx = 0;
    if (!drag.objs.length) return;
    const bs = drag.objs.map(q => q.b), l = Math.min(...bs.map(b => b.x)) + mx, r = Math.max(...bs.map(b => b.x + b.w)) + mx, tp = Math.min(...bs.map(b => b.y)) + my, bt = Math.max(...bs.map(b => b.y + b.h)) + my;
    if (!free) {
      const gx = nearest([l, (l + r) / 2, r], drag.lines.xs), gy = nearest([tp, (tp + bt) / 2, bt], drag.lines.ys);
      if (gx) { mx += gx.dd; guides.push({ x: gx.l }); } if (gy) { my += gy.dd; guides.push({ y: gy.l }); }
    }
    setAll(drag.objs.map(q => [q.o, { ...q.b, x: q.b.x + mx, y: q.b.y + my }]));
  } else if (drag.kind === 'turn') {
    const b = drag.b0; let a = Math.atan2(y - b.y - b.h / 2, x - b.x - b.w / 2) * 180 / Math.PI + 90;
    a = e.shiftKey || !free ? (Math.abs(a / 45 - Math.round(a / 45)) < 0.07 || e.shiftKey ? Math.round(a / 15) * 15 : a) : a;
    drag.o.set({ ...b, rot: Math.round(((a + 540) % 360 - 180) * 10) / 10 });
  } else if (drag.kind === 'crop') cropTo(x, y);
  else resizeTo(x, y, e, free);
  changed();
}
function resizeTo(x, y, e, free) {
  const { h, b0, o, fs0 } = drag, a = rad(b0.rot || 0);
  if (!free && !b0.rot) {
    const gx = h.hx && nearest([x], drag.lines.xs), gy = h.hy && nearest([y], drag.lines.ys);
    if (gx) { x = gx.l; guides.push({ x }); } if (gy) { y = gy.l; guides.push({ y }); }
  }
  const [lx, ly] = local(b0, x, y), min = 8;
  let w = h.hx ? Math.max(min, b0.w / 2 + h.hx * lx) : b0.w, ht = h.hy ? Math.max(min, b0.h / 2 + h.hy * ly) : b0.h;
  const text = !!fs0, corner = h.hx && h.hy;
  if (corner && (o.size === 'aspect' || text || e.shiftKey || o.ratio)) { const f = Math.max(w / b0.w, ht / b0.h); w = b0.w * f; ht = b0.h * f; if (text) o.fs.set(Math.round(clamp(fs0 * f, 6, 900))); }
  // the opposite edge stays where it is, also when the object is turned
  const [cx, cy] = rot2(h.hx * (w - b0.w) / 2, h.hy * (ht - b0.h) / 2, a);
  o.set({ x: b0.x + b0.w / 2 + cx - w / 2, y: b0.y + b0.h / 2 + cy - ht / 2, w, h: ht });
}
function cropTo(x, y) {
  const { h, b0, o, crop0 } = drag, i = target(), c = { ...crop0 };
  const key = h.hx < 0 ? 'l' : h.hx > 0 ? 'r' : h.hy < 0 ? 't' : 'b', size = h.hx ? b0.w : b0.h, left = 1 - (h.hx ? crop0.l + crop0.r : crop0.t + crop0.b);
  const inward = h.hx ? (h.hx < 0 ? x - b0.x : b0.x + b0.w - x) : (h.hy < 0 ? y - b0.y : b0.y + b0.h - y);
  c[key] = clamp(crop0[key] + inward / size * left, 0, 0.45);
  const cut = (c[key] - crop0[key]) / left * size;
  i.crop = c;
  o.set({ x: b0.x + (key === 'l' ? cut : 0), y: b0.y + (key === 't' ? cut : 0), w: b0.w - (h.hx ? cut : 0), h: b0.h - (h.hy ? cut : 0) });
}
function up() { if (drag && drag.on && drag.kind !== 'band') { lastTag = ''; changed(); } drag = null; guides = []; sync(); }
// kept apart from the properties, which are drawn again on every selection
const picker = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', hidden: true });
async function fillPicture(file, set) {
  const at0 = tid;
  if (!/^image\//.test(file.type)) { say('Choose a picture file.'); return; }
  say(`Uploading ${file.name}`);
  try { const r = await upload(file); lib.push({ url: r.url, name: r.name, kind: 'image' }); if (tid === at0) begin(); set({ url: r.url, name: r.name }); say(`Added ${r.name}`); structural(); } catch (e) { say(e.message); }
}
function dbl(e) {
  const o = hit(...at(e)); if (!o) return;
  if (o.input && canEdit(getInput(o.input))) { open(o.input); return; }
  if (o.pic && (o.it ? target().title.template === 'canvas' : true)) { picker.onchange = () => { const file = picker.files[0]; picker.value = ''; if (file) fillPicture(file, o.pic); }; picker.click(); return; }
  const f = $('.cvprops [data-main]', d); if (f) { f.focus(); if (f.select) f.select(); }
}

/* ---------- keyboard ---------- */
function key(e) {
  e.stopPropagation();
  const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && !['checkbox', 'range', 'color'].includes(e.target.type), c = e.ctrlKey || e.metaKey, K = e.key.toLowerCase();
  if (e.key === 'Escape') { e.preventDefault(); if (typing) cv.focus(); else if (sel.size) select([]); else d.close(); return; }
  if (typing) return;
  const did = () => e.preventDefault();
  if (c && K === 'z') { did(); e.shiftKey ? step(redo, undo) : step(undo, redo); return; }
  if (c && K === 'y') { did(); step(redo, undo); return; }
  if (c && K === 'd') { did(); duplicate(); return; }
  if (c && K === 'a') { did(); select(objects().filter(o => !o.whole && !o.hide && !o.lock && !o.empty && !o.fixed).map(o => o.id)); return; }
  if (c || e.altKey || e.target.type === 'range') return;
  if (K === '+' || K === '=') zoomTo(view * 1.4); else if (K === '-') zoomTo(view / 1.4); else if (K === '0') zoomTo(1);
  if (K === 'delete' || K === 'backspace') { did(); remove(); } else if (K === ']') reorder(1); else if (K === '[') reorder(-1);
  else if (K.startsWith('arrow')) {
    const l = chosen().filter(o => !o.lock && !o.fixed && !o.empty); if (!l.length) return; did();
    const n = e.shiftKey ? 10 : 1, mx = K === 'arrowleft' ? -n : K === 'arrowright' ? n : 0, my = K === 'arrowup' ? -n : K === 'arrowdown' ? n : 0;
    const bs = l.map(o => o.box()); begin('nudge'); setAll(l.map((o, i) => [o, { ...bs[i], x: bs[i].x + mx, y: bs[i].y + my }])); changed(); sync();
  }
}

/* ---------- properties ---------- */
const F = (type, label, get, set, o = {}) => ({ type, label, get, set, ...o });
const num = (label, get, set, o) => F('number', label, () => Math.round(get() * 10) / 10, set, o);
function boxFields(o) {
  const g = p => () => o.box()[p], s = p => v => { const b = o.box(); const q = { ...b, [p]: v }; if (o.size === 'aspect') { if (p === 'w') q.h = b.h * v / b.w; if (p === 'h') q.w = b.w * v / b.h; } o.set(q); };
  return [F('head', 'Position and size'), F('row', '', null, null, { items: [num('X', g('x'), s('x')), num('Y', g('y'), s('y')), num('Width', g('w'), v => s('w')(Math.max(4, v)), { min: 4 }), num('Height', g('h'), v => s('h')(Math.max(4, v)), { min: 4 })] })];
}
function titleFields(o, T) {
  const it = o.it, v = (n, def) => [() => it[n] ?? def, x => { it[n] = x; }], col = n => [() => colorOf(it[n], T) || '#000000', x => { it[n] = x; }], f = [];
  f.push(F('text', 'Name', () => it.name, x => { it.name = x; }, { max: 30, ph: o.sub }));
  if (it.type === 'text' || it.type === 'ticker') {
    f.push(F('head', 'Text'), F('select', 'Shows', ...v('bind', ''), { opts: { '': 'Fixed text', ...(kindOf() === 'gt' ? {} : FIELDS), ...(it.type === 'text' ? AUTO : {}) }, rebuild: true }));
    if (!it.bind) f.push(F('area', 'Text', ...v('text', ''), { main: true }));
    else if (FIELDS[it.bind]) f.push(F(it.bind.startsWith('score') ? 'number' : 'area', FIELDS[it.bind], () => T[it.bind], x => { T[it.bind] = x; }, { main: true, note: 'Can also be changed from the controller and the API.' }));
    if (/timer/.test(it.bind)) {
      const c = () => cdOf(it, T);
      f.push(F('text', 'Countdown time', () => fmtTime(c().dur), x => { const s = parseTime(x); if (s) cdSet(c(), s); }, { ph: 'mm:ss' }),
        F('row', '', null, null, { items: [F('btn', 'Start', null, () => { cdRun(c(), !c().run); changed(); sync(); }, { text: () => (c().run ? 'Stop' : 'Start') }), F('btn', 'Reset', null, () => { cdReset(c()); changed(); sync(); })] }),
        F('check', 'Runs on its own, apart from other timers', () => !!it.cd, x => { if (x) it.cd = { dur: T.cd.dur, left: T.cd.dur, run: false, t0: 0 }; else delete it.cd; }, { rebuild: true }),
        ...(kindOf() === 'gt' ? [] : [F('note', 'Start and Reset are also on the input tile, in its settings and on the controller.')]));
    }
    if (it.type === 'ticker') { const h = () => (it.bind === 'text' ? T : it); f.push(F('btn', 'Pause', null, () => { tickerRun(h(), !tickerOn(h())); changed(); sync(); }, { text: () => (tickerOn(h()) ? 'Pause ticker' : 'Run ticker') })); }
    if (it.bind === 'clock') f.push(F('select', 'Format', ...v('fmt', 'hms'), { opts: { hms: '24-hour with seconds', hm: '24-hour', 12: '12-hour' } }));
    f.push(F('select', 'Font', ...v('font', 'cond'), { opts: Object.fromEntries(Object.entries(FONTS).map(([n, a]) => [n, a[0]])) }),
      F('row', '', null, null, { items: [num('Size', ...v('size', 40), { min: 6, max: 600 }), F('select', 'Weight', () => String(it.weight || 500), x => { it.weight = +x; }, { opts: { 400: 'Regular', 500: 'Medium', 600: 'Semibold', 700: 'Bold' } })] }), F('color', 'Colour', ...col('color')));
    if (it.type === 'text') f.push(F('seg', 'Align', ...v('align', 'left'), { opts: { left: 'Left', center: 'Centre', right: 'Right' } }), F('seg', 'Vertical', ...v('valign', 'middle'), { opts: { top: 'Top', middle: 'Middle', bottom: 'Bottom' } }),
      F('select', 'Long text', ...v('mode', 'wrap'), { opts: { wrap: 'Wrap onto more lines', shrink: 'Shrink to fit', line: 'One line, can run over' } }));
    else if (it.bind === 'text') f.push(F('range', 'Speed', () => T.speed, x => { T.speed = x; }, { min: 30, max: 400, step: 10 })); else f.push(F('range', 'Speed', ...v('speed', 120), { min: 30, max: 400, step: 10 }));
    f.push(F('row', '', null, null, { items: [num('Letter gap', ...v('ls', 0), { min: -10, max: 60 }), F('range', 'Line gap', ...v('lh', 1.15), { min: .8, max: 2, step: .05 })] }), F('check', 'Italic', ...v('italic', false)), F('check', 'All capitals', ...v('upper', false)));
  }
  if (it.type === 'image') f.push(F('head', 'Image'), F('image', 'Image', () => it.url, x => { it.url = x.url; it.srcName = x.name; }), F('select', 'Fit', ...v('fitMode', 'contain'), { opts: { contain: 'Show all of it', cover: 'Fill the box', stretch: 'Stretch' } }), F('range', 'Corners', ...v('r', 0), { min: 0, max: 200, step: 1 }));
  if (it.type === 'rect' || it.type === 'ellipse') {
    f.push(F('head', 'Shape'), F('check', 'Filled', () => !!it.fill, x => { it.fill = x ? '#0e1012' : ''; }, { rebuild: true })); if (it.fill) f.push(F('color', 'Fill', ...col('fill')));
    if (it.type === 'rect') f.push(F('range', 'Corners', ...v('r', 0), { min: 0, max: 200, step: 1 }));
    f.push(F('check', 'Shrinks as the timer runs', ...v('prog', false)));
    if (it.fit) f.push(F('note', 'The width follows the text in front of it. Drag a side to set it yourself.'));
  }
  if (it.type !== 'image' && it.type !== 'ticker') { f.push(F('check', 'Outline', () => !!it.stroke, x => { it.stroke = x ? '#000000' : ''; }, { rebuild: true })); if (it.stroke) f.push(F('row', '', null, null, { items: [F('color', 'Outline', ...col('stroke')), num('Thickness', ...v('sw', 4), { min: 1, max: 60 })] })); }
  if (it.type !== 'ticker') f.push(F('check', 'Shadow', ...v('shadow', false)));
  f.push(F('range', 'Opacity', ...v('o', 1), { min: 0, max: 1, step: .01 }), F('select', 'Show', ...v('showIf', ''), { opts: { '': 'Always', timer: 'Only once the timer has started' } }));
  return f.concat(boxFields(o), num('Turn (°)', () => it.rot || 0, x => { it.rot = x; }, { min: -180, max: 180 }));
}
function fields() {
  const i = target(), kind = kindOf(), l = chosen(), o = l[0], inputs = (none, no) => ({ '': none, ...Object.fromEntries(S.inputs.filter(x => x.id !== no && canEdit(x)).map(x => [x.id, `${inputNum(x.id)}: ${x.name}`])) });
  if (l.length > 1) return [F('note', `${l.length} things selected. Drag to move them together, or line them up with the buttons above.`)];
  if (kind === 'ovl') {
    if (!o) return [F('note', 'This shows Program with its overlays. Overlays that are not on air look faded. Choose one on the left to place it.')];
    const q = S.ovl[o.n];
    const f = [F('select', 'Input', () => q.input || '', x => ovlAssign(o.n, x || null), { opts: inputs('Empty'), rebuild: true, noUndo: true })];
    if (q.input) { f.push(F('seg', 'Layout', () => q.layout, x => { q.layout = x; }, { opts: { full: 'Full frame', pip: 'Placed' }, rebuild: true })); if (q.layout === 'pip') f.push(F('check', 'White border', () => q.border, x => { q.border = x; }), ...boxFields(o)); else f.push(F('note', 'Choose Placed to move and resize it.')); f.push(F('btn', 'Edit what is in it', null, () => open(q.input))); }
    return f;
  }
  if (!i) return [];
  const U = { F, num, boxFields, begin, structural, say, select, open, canEdit, play };
  if (kind === 'gt' && !(o && o.it)) return gtFields(i, o, U);
  if (kind === 'vset' && i.vs) return vsFields(i, o, U);
  const name = F('text', 'Input name', () => i.name, x => { if (x.trim()) i.name = x.trim().slice(0, 24); }, { max: 24 });
  if (DESIGN.includes(kind)) {
    if (o) return titleFields(o, i.title);
    const T = i.title;
    return [name, F('color', 'Accent', () => T.accent, x => { T.accent = x; }), F('check', 'Solid background', () => !!T.bg, x => { T.bg = x ? '#0c1216' : ''; }, { rebuild: true }), ...(T.bg ? [F('color', 'Background', () => T.bg, x => { T.bg = x; })] : []), F('note', 'Click anything on the picture to edit it, or add something from the left.')];
  }
  if (kind === 'scene') {
    if (o) return [F('select', 'Input', () => i.layers[o.n], x => { if (x) i.layers[o.n] = x; }, { opts: (() => { const q = inputs('', i.id); delete q['']; return q; })(), rebuild: true }), F('range', 'Opacity', () => sceneRects(i)[o.n][4] ?? 1, x => { i.rects[o.n][4] = x; }, { min: 0, max: 1, step: .01 }), ...boxFields(o), F('btn', 'Fill the frame', null, () => { begin(); o.set({ x: 0, y: 0, w: W, h: H }); structural(); }), F('btn', 'Make it 16:9', null, () => { begin(); const b = o.box(); o.set({ ...b, h: b.w * 9 / 16 }); structural(); }), F('btn', 'Edit this input', null, () => open(i.layers[o.n]))];
    return [name, F('color', 'Background', () => i.bg, x => { i.bg = x; }), F('note', i.layout === 'custom' ? 'Click a layer to move or resize it.' : `Layout: ${LAYOUTS[i.layout].label}. Moving a layer turns it into your own layout.`)];
  }
  if (kind === 'pic') {
    const cc = (n, l) => F('range', l, () => i.cc[n], x => { i.cc[n] = x; i.cc.on = true; }, { min: -1, max: 1, step: .01 }), cr = (n, l) => F('range', l, () => i.crop[n], x => { i.crop = { ...i.crop, [n]: x }; }, { min: 0, max: .45, step: .005 });
    return [name, F('head', 'Framing'), F('range', 'Zoom', () => i.zoom, x => { i.zoom = x; }, { min: .1, max: 5, step: .01 }), F('range', 'Left / right', () => i.panX, x => { i.panX = x; }, { min: -1.5, max: 1.5, step: .01 }), F('range', 'Up / down', () => i.panY, x => { i.panY = x; }, { min: -1.5, max: 1.5, step: .01 }),
      F('select', 'Turn', () => String(i.rot || 0), x => { i.rot = +x; }, { opts: { 0: 'None', 90: '90°', 180: '180°', 270: '270°' } }), F('check', 'Mirror', () => i.flipH, x => { i.flipH = x; }), F('check', 'Flip', () => i.flipV, x => { i.flipV = x; }),
      F('head', 'Crop'), cr('l', 'Left'), cr('r', 'Right'), cr('t', 'Top'), cr('b', 'Bottom'), F('head', 'Colour'), F('check', 'Correct colour', () => i.cc.on, x => { i.cc.on = x; }), cc('bright', 'Brightness'), cc('contrast', 'Contrast'), cc('sat', 'Saturation'), cc('hue', 'Hue'), cc('temp', 'Cool / warm'),
      F('btn', 'Reset framing and crop', null, () => { begin(); Object.assign(i, { zoom: 1, panX: 0, panY: 0, rot: 0, flipH: false, flipV: false, crop: { l: 0, r: 0, t: 0, b: 0 } }); structural(); }), ...(picGeom(i) ? [] : [F('note', 'No picture yet. Connect or start this input to drag it on the canvas.')])];
  }
  return [name, ...(['color', 'clock'].includes(i.type) ? [F('color', 'Colour', () => i.color, x => { i.color = x; })] : [F('note', 'This input has nothing to place. Put it in a scene or an overlay to move it.')])];
}
function props() {
  if (!d) return;
  const box = $('.cvprops', d), all = []; propSync = [];
  const html = f => {
    if (f.type === 'row') return `<div class="cvrow">${f.items.map(html).join('')}</div>`;
    if (f.type === 'head') return `<p class="sectitle">${esc(f.label)}</p>`;
    if (f.type === 'note') return `<p class="hint">${esc(f.label)}</p>`;
    const n = all.push(f) - 1, a = `data-n="${n}"${f.main ? ' data-main' : ''}`;
    if (f.type === 'btn') return `<button type="button" class="lbtn" ${a}>${esc(f.label)}</button>`;
    if (f.type === 'check') return `<label class="lchk"><input type="checkbox" ${a}> ${esc(f.label)}</label>`;
    if (f.type === 'seg') return `<div class="cvf"><span>${esc(f.label)}</span><div class="cvseg" role="group" aria-label="${esc(f.label)}">${Object.entries(f.opts).map(([v, l]) => `<button type="button" class="lbtn" ${a} data-v="${v}">${l}</button>`).join('')}</div></div>`;
    let el;
    if (f.type === 'select') el = `<select ${a}>${Object.entries(f.opts).sort((p, q) => (p[0] === '' ? -1 : q[0] === '' ? 1 : 0)).map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('')}</select>`;
    else if (f.type === 'area') el = `<textarea rows="2" maxlength="600" ${a}></textarea>`;
    else if (f.type === 'image') el = `<select ${a}><option value="">${f.none || 'Choose from the media folder'}</option>${lib.map(m => `<option value="${esc(m.url)}">${esc(m.name)}</option>`).join('')}</select><input type="file" accept="image/*" data-up="${n}" aria-label="Upload an image">`;
    else el = `<input type="${f.type}" ${a} ${f.min != null ? `min="${f.min}"` : ''} ${f.max != null ? (f.type === 'text' ? `maxlength="${f.max}"` : `max="${f.max}"`) : ''} ${f.type === 'number' ? 'step="any"' : f.step ? `step="${f.step}"` : ''} ${f.ph ? `placeholder="${esc(f.ph)}"` : ''}>`;
    return `<label class="cvf"><span>${esc(f.label)}</span>${el}</label>${f.note ? `<p class="hint">${esc(f.note)}</p>` : ''}`;
  };
  const l = chosen(), i = target();
  box.innerHTML = `<h3>${esc(l.length > 1 ? 'Selection' : l.length ? l[0].name : tid === 'ovl' ? 'Overlays' : i ? i.name : '')}</h3>` + fields().map(html).join('');
  const tag = f => [...sel].join() + f.label;
  box.querySelectorAll('[data-n]').forEach(el => {
    const f = all[+el.dataset.n];
    if (f.type === 'btn') { el.addEventListener('click', () => f.set()); if (f.text) propSync.push({ el, f }); return; }
    const apply = v => { if (!f.noUndo) begin(tag(f)); f.set(v); if (f.rebuild) { const lb = f.label; structural(); const again = [...box.querySelectorAll('[data-n]')].find(x => x.closest('label,.cvf') && x.closest('label,.cvf').textContent.trim().startsWith(lb)); if (again) again.focus(); } else { changed(); listSig = ''; } };
    if (f.type === 'seg') el.addEventListener('click', () => { apply(el.dataset.v); sync(); });
    else if (f.type === 'image') el.addEventListener('change', () => { const m = el.value ? lib.find(q => q.url === el.value) : { url: '', name: '' }; if (m) apply(m); });
    else el.addEventListener(['select', 'check'].includes(f.type) ? 'change' : 'input', () => {
      let v = f.type === 'check' ? el.checked : el.value;
      if (f.type === 'number' || f.type === 'range') { if (el.value === '' || !isFinite(+el.value)) return; v = +el.value; if (f.min != null && v < f.min) return; if (f.max != null) v = Math.min(f.max, v); }
      apply(v);
    });
    propSync.push({ el, f });
  });
  box.querySelectorAll('[data-up]').forEach(el => el.addEventListener('change', async () => {
    if (el.files[0]) fillPicture(el.files[0], all[+el.dataset.up].set);
  }));
  sync();
}
function sync() {
  for (const { el, f } of propSync) {
    if (f.type === 'btn') { if (el.textContent !== f.text()) el.textContent = f.text(); continue; }
    if (f.type === 'seg') { const on = f.get() === el.dataset.v; el.classList.toggle('on', on); el.setAttribute('aria-pressed', on); continue; }
    if (el === document.activeElement && f.type !== 'check') continue;
    let v; try { v = f.get(); } catch (e) { continue; }
    if (f.type === 'check') el.checked = !!v; else if (el.value !== String(v ?? '')) el.value = v ?? '';
  }
  // list of things, front first
  const kind = kindOf(), objs = objects(), sig = tid + JSON.stringify(objs.map(o => [o.id, o.name, o.sub, o.hide, o.lock, sel.has(o.id)]));
  const air = tid === 'ovl' ? S.ovl.some(o => o.onAir) : tally().pgm.has(tid);
  $('.cvair', d).classList.toggle('hidden', !air);
  if (sig === listSig) return; listSig = sig;
  const order = kind === 'ovl' ? objs : objs.slice().reverse();
  $('.cvlist', d).innerHTML = order.map(o => `<div class="cvit${sel.has(o.id) ? ' on' : ''}" data-id="${o.id}"><button type="button" class="cvname" data-a="sel" aria-pressed="${sel.has(o.id)}"><b>${esc(o.name)}</b><small>${esc(o.sub)}</small></button>${o.flag ? `<button type="button" class="cvi" data-a="hide" aria-pressed="${!!o.hide}" title="${o.hide ? 'Hidden. Click to show' : 'Hide'}">${o.hide ? 'Show' : 'Hide'}</button><button type="button" class="cvi" data-a="lock" aria-pressed="${!!o.lock}" title="${o.lock ? 'Locked. Click to unlock' : 'Lock in place'}">${o.lock ? 'Unlock' : 'Lock'}</button>` : ''}</div>`).join('') || '<p class="hint">Nothing here yet.</p>';
}
function buttons() {
  if (!d) return;
  const kind = kindOf(), l = chosen(), ed = ['title', 'scene', 'gt', 'vset'].includes(kind) && !l.some(o => o.whole);
  const dis = (q, v) => { $(q, d).disabled = v; };
  dis('#cvUndo', !undo.length); dis('#cvRedo', !redo.length); dis('#cvBack', !back.length);
  dis('#cvDup', !ed || !l.length); dis('#cvDel', !ed || !l.length); dis('#cvFwd', !ed || l.length !== 1); dis('#cvBwd', !ed || l.length !== 1);
  d.querySelectorAll('[data-al]').forEach(b => { b.disabled = !l.some(o => !o.fixed && !o.lock && !o.empty); });
  $('.cvadd', d).classList.toggle('hidden', !DESIGN.includes(kind)); $('.cvaddl', d).classList.toggle('hidden', kind !== 'scene' && kind !== 'vset');
  if (kind === 'scene' || kind === 'vset') $('#cvLayer', d).innerHTML = '<option value="">Add an input</option>' + S.inputs.filter(i => i.id !== tid && canEdit(i)).map(i => `<option value="${i.id}">${inputNum(i.id)}: ${esc(i.name)}</option>`).join('');
}
function fillTargets() {
  $('#cvTarget', d).innerHTML = `<option value="ovl">Overlays on Program</option><optgroup label="Inputs">${S.inputs.filter(canEdit).map(i => `<option value="${i.id}">${inputNum(i.id)}: ${esc(i.name)} (${esc(TYPES[i.type])})</option>`).join('')}</optgroup><optgroup label="New"><option value="+title">New free design title</option><option value="+scene">New scene</option></optgroup>`;
  $('#cvTarget', d).value = tid;
}
let sayT = 0, view = 1;
function zoomTo(z, e) { // keeps the point under the pointer, or the middle, where it is
  const b = $('.cvstage', d), r = b.getBoundingClientRect(), px = e ? e.clientX : r.left + r.width / 2, py = e ? e.clientY : r.top + r.height / 2, [x, y] = at({ clientX: px, clientY: py });
  view = clamp(z, 1, 4); fit(); const q = cv.getBoundingClientRect(); b.scrollLeft += q.left + (x + MX) * k - px; b.scrollTop += q.top + (y + MY) * k - py; $('#cvZoom', d).textContent = Math.round(view * 100) + '%';
}
function say(m) { const el = $('.cvsay', d); el.textContent = m; clearTimeout(sayT); sayT = setTimeout(() => { el.textContent = ''; }, 6000); }
function fit() {
  const b = $('.cvstage', d); k = Math.max(0.1, Math.min((b.offsetWidth - 8) / (W + 2 * MX), (b.offsetHeight - 8) / (H + 2 * MY))) * view; dpr = Math.min(2, window.devicePixelRatio || 1, 3200 / ((W + 2 * MX) * k));
  const w = (W + 2 * MX) * k, h = (H + 2 * MY) * k; cv.style.width = w + 'px'; cv.style.height = h + 'px'; cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
}
function build() {
  d = document.createElement('dialog'); d.id = 'canvasDlg'; d.setAttribute('aria-label', 'Canvas');
  d.innerHTML = `<header class="cvtop"><b class="cvt">Canvas</b><button type="button" class="lbtn" id="cvBack" title="Back to what you were editing before">Back</button><select id="cvTarget" aria-label="What to edit"></select><span class="cvair hidden" role="status">On air: changes show at once</span>
    <span class="cvsp"></span><button type="button" class="lbtn" id="cvUndo" title="Undo (Ctrl+Z)">Undo</button><button type="button" class="lbtn" id="cvRedo" title="Redo (Ctrl+Y)">Redo</button>
    <label class="lchk"><input type="checkbox" id="cvSnap" checked> Snap</label><label class="lchk"><input type="checkbox" id="cvSafe"> Safe area</label><button type="button" class="k green" id="cvDone">Done</button></header>
  <aside class="cvleft"><div class="cvadd"><p class="sectitle">Add</p><div class="cvgrid">${[['text', 'Text'], ['rect', 'Box'], ['ellipse', 'Circle'], ['image', 'Image'], ['clock', 'Clock'], ['timer', 'Timer'], ['ticker', 'Ticker']].map(([a, l]) => `<button type="button" class="lbtn" data-add="${a}">${l}</button>`).join('')}</div>
    <p class="sectitle" title="Reserved places for pictures. Empty ones are not shown on air.">Picture placeholders</p><div class="cvgrid">${Object.entries(PLACES).map(([a, [l]]) => `<button type="button" class="lbtn" data-place="${a}">${l}</button>`).join('')}</div></div>
    <div class="cvaddl hidden"><p class="sectitle">Add</p><select id="cvLayer" aria-label="Add an input as a layer"></select></div>
    <p class="sectitle">On the canvas</p><div class="cvlist"></div></aside>
  <main class="cvmain"><div class="cvtools" role="toolbar" aria-label="Arrange">${[['l', 'Left'], ['c', 'Centre'], ['r', 'Right'], ['t', 'Top'], ['m', 'Middle'], ['b', 'Bottom']].map(([a, l]) => `<button type="button" class="lbtn" data-al="${a}" title="Line up: ${l.toLowerCase()}">${l}</button>`).join('')}<i class="msep"></i><button type="button" class="lbtn" id="cvFwd" title="Bring forward ( ] )">Forward</button><button type="button" class="lbtn" id="cvBwd" title="Send backward ( [ )">Backward</button><i class="msep"></i><button type="button" class="lbtn" id="cvDup" title="Duplicate (Ctrl+D)">Duplicate</button><button type="button" class="lbtn danger" id="cvDel" title="Delete (Del)">Delete</button><i class="msep"></i><button type="button" class="lbtn" id="cvOut" title="Zoom the view out ( - )" aria-label="Zoom the view out">&minus;</button><button type="button" class="lbtn" id="cvZoom" title="Show the whole picture ( 0 )">100%</button><button type="button" class="lbtn" id="cvIn" title="Zoom the view in ( + ). Or hold Ctrl and turn the mouse wheel">+</button></div>
    <div class="cvstage"><canvas tabindex="0" aria-label="Picture. Use the list to select things and the arrow keys to move them."></canvas></div>
    <p class="cvhelp"><span class="cvsay" role="status"></span><span>Arrow keys nudge, Shift for 10. Shift-click selects more. Hold Ctrl to turn off snapping. Double-click to edit text, choose a picture or open an input.</span></p></main>
  <aside class="cvprops" aria-label="Properties"></aside>`;
  d.append(picker); document.body.append(d);
  cv = $('.cvstage canvas', d); ctx = cv.getContext('2d', { alpha: false });
  cv.addEventListener('pointerdown', down); cv.addEventListener('pointermove', move); cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up); cv.addEventListener('dblclick', dbl);
  d.addEventListener('keydown', key); d.addEventListener('cancel', e => e.preventDefault());
  d.addEventListener('close', () => { cancelAnimationFrame(raf); raf = 0; drag = null; back = []; undo = []; redo = []; changed(); });
  new ResizeObserver(() => { if (d.open) fit(); }).observe($('.cvstage', d));
  const on = (q, f) => $(q, d).addEventListener('click', f);
  on('#cvOut', () => zoomTo(view / 1.4)); on('#cvIn', () => zoomTo(view * 1.4)); on('#cvZoom', () => zoomTo(1));
  $('.cvstage', d).addEventListener('wheel', e => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); zoomTo(view * (e.deltaY < 0 ? 1.2 : 1 / 1.2), e); }, { passive: false });
  on('#cvDone', () => d.close()); on('#cvUndo', () => step(undo, redo)); on('#cvRedo', () => step(redo, undo)); on('#cvDup', duplicate); on('#cvDel', remove); on('#cvFwd', () => reorder(1)); on('#cvBwd', () => reorder(-1));
  on('#cvBack', () => { let b; while ((b = back.pop())) if (b === 'ovl' || getInput(b)) { open(b, false); return; } buttons(); });
  $('#cvSnap', d).addEventListener('change', e => { snap = e.target.checked; }); $('#cvSafe', d).addEventListener('change', e => { safe = e.target.checked; });
  d.querySelectorAll('[data-al]').forEach(b => b.addEventListener('click', () => align(b.dataset.al)));
  d.querySelectorAll('[data-add]').forEach(b => b.addEventListener('click', () => { const a = b.dataset.add; a === 'clock' ? add('text', { name: 'Clock', bind: 'clock', font: 'mono', weight: 400, align: 'center', mode: 'line' }) : a === 'timer' ? add('text', { ...newTimer(), bind: 'timer', font: 'mono', weight: 400, size: 110, h: 130, align: 'center', mode: 'line' }) : a === 'image' ? add('image', { w: 400, h: 225, y: 247 }) : a === 'ticker' ? add('ticker', { name: freeName('Ticker'), text: 'Type your ticker text here' }) : add(a); if (a === 'text' || a === 'ticker') { const f = $('.cvprops [data-main]', d); if (f) { f.focus(); f.select(); } } }));
  d.querySelectorAll('[data-place]').forEach(b => b.addEventListener('click', () => {
    const ph = b.dataset.place, name = freeName(PLACES[ph][0]); add('image', { ...newPlace(ph), name });
    if (ph === 'back') { const i = target(), it = i.title.items.pop(); i.title.items.unshift(it); structural(); } // behind everything
    say(`Added ${name}. Double-click it or drop a picture on it to fill it. It stays off air while it is empty.`);
  }));
  // a picture file dropped on a picture or placeholder fills it
  cv.addEventListener('dragover', e => { if (DESIGN.includes(kindOf()) && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  cv.addEventListener('drop', e => {
    e.preventDefault(); const f = e.dataTransfer.files[0], o = hit(...at(e));
    if (!f) return; if (!o || !o.pic) { say('Drop the picture on a picture or a placeholder.'); return; }
    if (o.it) begin(); sel = new Set([o.id]); structural(); fillPicture(f, o.pic);
  });
  $('#cvLayer', d).addEventListener('change', e => { const id = e.target.value, i = target(); e.target.value = ''; if (!id) return;
    if (kindOf() === 'vset') { if (i.vs.layers.length >= 20) { say('A set can have up to 20 layers.'); return; } begin(); vsAdd(i, id); sel = new Set(['V' + (i.vs.layers.length - 1)]); structural(); return; }
    if (i.layers.length >= MAX_LAYERS) { say(`A scene can have up to ${MAX_LAYERS} layers.`); return; } begin(); i.layers.push(id); i.rects.push([.3, .3, .4, .4, 1]); sel = new Set(['L' + (i.layers.length - 1)]); structural(); });
  $('#cvTarget', d).addEventListener('change', async e => {
    const v = e.target.value; if (v[0] !== '+') { open(v); return; }
    const i = v === '+title' ? newInput('title', { title: { template: 'canvas' } }) : newInput('scene', { layout: 'custom' });
    await hooks.addInput(i); open(i.id);
  });
  $('.cvlist', d).addEventListener('click', e => {
    const b = e.target.closest('[data-a]'); if (!b) return; const id = b.closest('[data-id]').dataset.id;
    if (b.dataset.a === 'sel') { if (e.shiftKey) { const s = new Set(sel); s.has(id) ? s.delete(id) : s.add(id); select(s); } else select([id]); sync(); return; }
    begin(); const o = objects().find(q => q.id === id); o.flag(b.dataset.a); structural();
  });
}
export async function openCanvas(id) {
  if (!d) build();
  if (id !== 'ovl' && !canEdit(getInput(id))) id = [S.pvw, S.pgm].find(q => canEdit(getInput(q))) || 'ovl';
  tid = null; open(id, false);
  if (!d.open) d.showModal();
  fit(); cv.focus({ preventScroll: true });
  if (!raf) raf = requestAnimationFrame(frame);
  try { const r = await fetch('/api/media'); lib = r.ok ? (await r.json()).filter(f => f.kind === 'image') : []; if (chosen().some(o => o.it && o.it.type === 'image')) props(); } catch (e) { }
}
