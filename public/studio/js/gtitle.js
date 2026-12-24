// Titles in the vMix formats: GT (.gtzip, animated) and the older XAML ones. The files are copied into the data folder
// of this computer and never leave it. Both are read into the same tree of shapes, texts and pictures and drawn here.
import { S, newInput } from './state.js';
import { cdLeft } from './render.js';
import { clamp, esc, pad } from './util.js';

export const titleUrl = (dir, file) => '/mytitles/' + (dir ? encodeURIComponent(dir) + '/' : '') + encodeURIComponent(file);
export const titleName = f => f.replace(/\.(gtzip|xaml)$/i, '').replace(/-\s+/, ' ').trim();
const num = (v, d = 0) => { const n = parseFloat(v); return Number.isFinite(n) ? n : d; };
const nums = s => String(s || '').split(',').map(x => num(x));

/* ---------- files ---------- */
export async function unzip(buf) {
  const v = new DataView(buf), u = new Uint8Array(buf), out = new Map(); let e = buf.byteLength - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('This title file is damaged.');
  let p = v.getUint32(e + 16, true);
  for (let n = v.getUint16(e + 10, true); n > 0; n--) {
    const m = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u.subarray(p + 46, p + 46 + nl)), from = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), raw = u.subarray(from, from + size);
    out.set(name, async () => (m === 0 ? raw : new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer())));
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return out;
}
const text = b => new TextDecoder(b[0] === 255 && b[1] === 254 ? 'utf-16le' : b[0] === 254 && b[1] === 255 ? 'utf-16be' : 'utf-8').decode(b).replace(/^\uFEFF/, '');
const xml = s => { const d = new DOMParser().parseFromString(s, 'text/xml'); if (d.querySelector('parsererror')) throw new Error('This title can\'t be read.'); return d.documentElement; };
const picture = async b => { try { return await createImageBitmap(b instanceof Blob ? b : new Blob([b])); } catch (e) { return null; } };

/* ---------- GT titles ---------- */
const sub = (e, n) => e && [...e.children].find(c => c.nodeName === `${e.nodeName}.${n}`);
function rgba(c, d) {
  const m = /^#([0-9a-f]{2})?([0-9a-f]{6})$/i.exec(c || ''); if (!m) return c && /^[a-z]+$/i.test(c) ? c.toLowerCase() : d;
  return `#${m[2]}${m[1] || 'ff'}`;
}
function brush(b) {
  if (!b) return null; const type = b.getAttribute('Type') || 'Solid';
  if (type === 'Transparent') return null;
  const o = { type, color: rgba(b.getAttribute('Color'), '#ffffffff') };
  if (/Gradient/.test(type)) {
    const l = sub(b, 'Stops');
    Object.assign(o, { from: nums(b.getAttribute('StartPoint') || '0,0'), to: nums(b.getAttribute('EndPoint') || '0,0'), stops: l ? [...l.children].map(s => [clamp(num(s.getAttribute('Position')), 0, 1), rgba(s.getAttribute('Color'), '')]).sort((q, r) => q[0] - r[0]) : [] });
    if (!o.stops.length) return null;
    o.stops.forEach((s, n) => { if (!s[1]) { const q = o.stops[n - 1] && o.stops[n - 1][1] ? o.stops[n - 1] : o.stops[n + 1]; s[1] = (q && q[1] ? q[1].slice(0, 7) : '#ffffff') + '00'; } }); // no colour: fades out
  }
  if (type === 'Bitmap') { const m = b.querySelector('Bitmap'); o.src = m && m.getAttribute('Source'); }
  return o;
}
const KIND = { Rectangle: 'rect', Ellipse: 'ellipse', Triangle: 'tri', RightTriangle: 'rtri', TextBlock: 'text', Ticker: 'ticker', Image: 'image', QRCode: 'qr', Layer: 'layer' };
function gtItem(e) {
  const a = n => e.getAttribute(n), kind = KIND[e.nodeName]; if (!kind) return null;
  const [w, h] = nums(a('Dimensions') || '400,100'), [x, y] = nums(a('Location') || '0,0'), first = n => { const q = sub(e, n); return q && q.children[0]; };
  const it = { kind, name: a('Name') || '', x, y, w, h: h || 0, o: num(a('Opacity'), 1), hide: /^false$/i.test(a('Visible') || ''), flags: a('DataFlags') || '', r: Math.abs(nums(a('Radius'))[0] || 0),
    sw: num(a('StrokeThickness')), fill: brush(first('Fill')), stroke: brush(first('Stroke')), rot: 0 };
  const tr = first('Transform'), cr = first('Crop'), mk = first('Mask'), bo = first('Bounding'), ge = first('Geometry'), fx = sub(e, 'Effects');
  if (tr) it.rot = nums(tr.getAttribute('Rotate'))[2] || 0;
  if (cr && cr.getAttribute('Range')) it.crop = nums(cr.getAttribute('Range'));
  if (mk) it.mask = mk.getAttribute('Object');
  if (bo && bo.getAttribute('Object')) it.bound = { to: bo.getAttribute('Object'), pad: nums(bo.getAttribute('Padding') || '0,0,0,0') };
  if (ge) it.cube = ge.getAttribute('Type') === 'Cube';
  if (fx) for (const f of fx.children) {
    const t = f.getAttribute('Type');
    if (t === 'Skew') it.skew = nums(f.getAttribute('Angle') || '30,0'); else if (t === 'FlipX') it.flip = true;
    else if (t === 'Shadow') it.shadow = { blur: num(f.getAttribute('BlurAmount'), 3), color: rgba(f.getAttribute('Color'), '#000000ff'), off: nums(f.getAttribute('Offset') || '0,0') };
  }
  if (kind === 'layer') { const c = first('Composition'); it.comp = c ? gtComp(c) : { w, h, items: [], boards: [] }; }
  if (kind === 'image') { const b = first('Bitmap'); it.src = b && b.getAttribute('Source'); it.fit = a('SizeMode') === 'Stretch' ? 'fill' : 'contain'; }
  if (kind === 'text' || kind === 'ticker' || kind === 'qr') {
    const T = kind === 'ticker' ? e.querySelector('TextBlock') : null, q = n => a(n) || (T && T.getAttribute(n));
    Object.assign(it, { text: ((T || e).getAttribute('Text') ?? 'Text'), font: q('FontFamily') || 'Arial', size: num(q('FontSize'), 32), bold: q('FontWeight') === 'Bold', italic: q('FontStyle') === 'Italic', cond: q('FontStretch') === 'Condensed',
      align: q('TextAlign') || 'Left', valign: q('VerticalAlign') || 'Top', nowrap: q('TextWordWrapping') === 'NoWrap', auto: q('AutoSize') || '', upper: q('TextEffect') === 'Uppercase', speed: num(a('Speed'), 2), up: a('Direction') === 'Top' });
  }
  return it;
}
function gtComp(e) {
  const c = { w: num(e.getAttribute('Width'), 1920), h: num(e.getAttribute('Height'), 1080), items: [], boards: [] };
  for (const k of e.children) {
    if (k.nodeName !== 'Storyboard') { const it = gtItem(k); if (it) c.items.push(it); continue; }
    const l = sub(k, 'Animations');
    c.boards.push({ type: k.getAttribute('Type') || 'TransitionIn', data: k.getAttribute('DataName') || '', anims: l ? [...l.children].map(a => ({ kind: a.nodeName, to: a.getAttribute('Object'), at: num(a.getAttribute('Delay')), dur: num(a.getAttribute('Duration'), a.nodeName === 'None' || a.nodeName === 'Hidden' ? 0 : 1),
      ease: a.getAttribute('Interpolation') || '', dir: a.getAttribute('Direction') || 'Left', axis: a.getAttribute('CenterAxis') || '', rev: a.getAttribute('Reverse') === 'True', speed: num(a.getAttribute('Speed'), 0.1) })) : [] });
  }
  return c;
}
async function readGt(buf) {
  const z = await unzip(buf); if (!z.has('document.xml')) throw new Error('This is not a vMix title.');
  const doc = gtComp(xml(text(await z.get('document.xml')()))), pics = new Map();
  if (z.has('resources.xml')) for (const r of xml(text(await z.get('resources.xml')())).querySelectorAll('resource')) {
    const s = r.querySelector('source'), g = s && z.get(s.getAttribute('guid')); if (g) pics.set(r.getAttribute('filename'), await picture(await g()));
  }
  return { doc, pics };
}

/* ---------- older XAML titles ---------- */
function readXaml(src, url) {
  const root = xml(src), pics = new Map(), wait = [], items = [], W = num(root.getAttribute('Width'), 1920), H = num(root.getAttribute('Height'), 1080);
  const moves = new Set([...root.querySelectorAll('DoubleAnimation')].filter(e => /TranslateTransform\.X/.test(e.getAttribute('Storyboard.TargetProperty') || '')).map(e => e.getAttribute('Storyboard.TargetName')));
  const br = e => { const g = e && e.querySelector('GradientStop') && e; if (!g) return null; const b = e.children[0]; return { type: 'LinearGradient', from: nums(b.getAttribute('StartPoint') || '0,0'), to: nums(b.getAttribute('EndPoint') || '1,1'), stops: [...b.querySelectorAll('GradientStop')].map(s => [clamp(num(s.getAttribute('Offset')), 0, 1), rgba(s.getAttribute('Color'), '#000000')]) }; };
  const solid = c => (c && !/^transparent$|^\{/i.test(c) ? { type: 'Solid', color: rgba(c, '#ffffff') } : null);
  const walk = (e, bx, by, bw, bh, inCanvas, op) => {
    const tag = e.localName, a = n => e.getAttribute(n); if (e.nodeName.includes('.')) return;
    if (a('Visibility') && a('Visibility') !== 'Visible') return;
    const m = nums(a('Margin') || '0'), M = m.length === 4 ? m : m.length === 2 ? [m[0], m[1], m[0], m[1]] : [m[0], m[0], m[0], m[0]], ha = a('HorizontalAlignment') || 'Stretch', va = a('VerticalAlignment') || 'Stretch';
    let w = num(a('Width'), NaN), h = num(a('Height'), NaN), x, y;
    if (inCanvas) { x = bx + num(a('Canvas.Left')) + M[0]; y = by + num(a('Canvas.Top')) + M[1]; if (!Number.isFinite(w)) w = bw - (x - bx); if (!Number.isFinite(h)) h = bh - (y - by); } else {
      const aw = bw - M[0] - M[2], ah = bh - M[1] - M[3]; if (!Number.isFinite(w)) w = Math.max(0, aw); if (!Number.isFinite(h)) h = Math.max(0, ah);
      x = bx + M[0] + (ha === 'Left' ? 0 : ha === 'Right' ? aw - w : (aw - w) / 2); y = by + M[1] + (va === 'Top' ? 0 : va === 'Bottom' ? ah - h : (ah - h) / 2);
    }
    const o = op * num(a('Opacity'), 1), base = { name: e.getAttribute('Name') || e.getAttribute('x:Name') || '', x, y, w, h, o, hide: false, flags: '', r: 0, sw: 0, fill: null, stroke: null, rot: 0 };
    if (tag === 'Rectangle' || tag === 'Border' || tag === 'Ellipse') items.push({ ...base, kind: tag === 'Ellipse' ? 'ellipse' : 'rect', r: num(a('RadiusX') || a('CornerRadius')), sw: num(a('StrokeThickness') || a('BorderThickness')), fill: br([...e.children].find(c => /\.(Fill|Background)$/.test(c.nodeName))) || solid(a('Fill') || a('Background')), stroke: solid(a('Stroke') || a('BorderBrush')) });
    if (tag === 'Image') {
      const s = (a('Source') || '').split(/[\\/]/).pop();
      if (s) { items.push({ ...base, kind: 'image', src: s, fit: a('Stretch') === 'Fill' ? 'fill' : 'contain', flags: /\.xaml\.png$/i.test(s) || !base.name ? 'None' : '' }); if (!pics.has(s)) { pics.set(s, null); wait.push(fetch(url(s)).then(r => (r.ok ? r.blob() : null)).then(async b => { if (b) pics.set(s, await picture(b)); })); } }
    }
    if (tag === 'TextBlock' && moves.has(base.name)) items.push({ ...base, x: bx, w: bw, kind: 'ticker', text: a('Text') || e.textContent.trim(), font: a('FontFamily') || 'Segoe UI', size: num(a('FontSize'), 32), bold: /bold/i.test(a('FontWeight') || ''), speed: 2, fill: solid(a('Foreground')) || { type: 'Solid', color: '#000000' } });
    else if (tag === 'TextBlockDesign' || tag === 'TextBlock') {
      const size = num(a('FontSize'), 32), al = a('TextAlignment') || 'Left', k = Math.max(0, size * 1.25 - h);
      items.push({ ...base, y: y - k / 2, h: h + k, kind: 'text', text: (a('Text') ?? e.textContent.trim()).replace(/^\{\}/, ''), font: a('FontFamily') || 'Segoe UI', size, bold: /bold/i.test(a('FontWeight') || ''), italic: a('FontStyle') === 'Italic', align: al, valign: va === 'Center' || va === 'Bottom' ? va : 'Top',
        nowrap: a('TextWrapping') !== 'Wrap', auto: 'Shrink', fill: solid(a('Fill') || a('Foreground')) || { type: 'Solid', color: '#000000' }, stroke: solid(a('Stroke')), sw: num(a('StrokeThickness')) });
    }
    if (!/^(TextBlock|TextBlockDesign|Image|Rectangle|Ellipse)$/.test(tag)) for (const c of e.children) walk(c, x, y, w, h, tag === 'Canvas', o);
  };
  for (const c of root.children) walk(c, 0, 0, W, H, false, 1);
  if (!items.length) throw new Error('This title has nothing Tally can show.');
  return Promise.all(wait).then(() => ({ doc: { w: W, h: H, items, boards: [] }, pics }));
}

/* ---------- a title input: inp.gt = { dir, file, text: {name: value}, img: {name: url}, count, cd } ---------- */
const docs = new Map(), own = new Map(); // url -> title that was read; url -> picture chosen by the user
const list = o => { o.all = []; const go = (c, x, y) => c.items.forEach(i => { i.top = y + i.y; i.left = x + i.x; o.all.push(i); if (i.comp) go(i.comp, i.left, i.top); }); go(o.doc, 0, 0); };
export async function readTitle(dir, file) {
  const u = titleUrl(dir, file); let d = docs.get(u);
  if (!d) {
    d = (async () => {
      const r = await fetch(u); if (!r.ok) throw new Error('This title is missing. Import it again.');
      const o = /\.xaml$/i.test(file) ? await readXaml(text(new Uint8Array(await r.arrayBuffer())), n => titleUrl(dir, n)) : await readGt(await r.arrayBuffer());
      list(o);
      o.boards = []; const bl = c => { o.boards.push(...c.boards); c.items.forEach(i => i.comp && bl(i.comp)); }; bl(o.doc);
      o.live = o.boards.some(b => b.type === 'Continuous') || o.all.some(i => i.kind === 'ticker');
      await Promise.allSettled([...new Set(o.all.filter(i => i.font).map(i => cssFont(i, 40)))].map(f => document.fonts.load(f)));
      return o;
    })();
    docs.set(u, d); d.catch(() => docs.delete(u));
  }
  return d;
}
export async function loadTitle(inp) {
  const g = inp.gt; if (!g || !g.file) throw new Error('No title chosen');
  inp.rt.base = await readTitle(g.dir, g.file); applyEdits(inp); inp.rt.shown = { ...g.text }; inp.rt.move = inp.rt.change = null;
  Object.values(g.img).forEach(ownPic);
}
// a part the design itself crops at the edge of its group stays cropped until its middle is outside; others come free as soon as they stick out
const sticks = (i, c) => i.x < -1 || i.y < -1 || i.x + i.w > c.w + 1 || i.y + i.h > c.h + 1;
const leaves = (i, s, c) => (sticks(s, c) ? i.x + i.w / 2 < 0 || i.y + i.h / 2 < 0 || i.x + i.w / 2 > c.w || i.y + i.h / 2 > c.h : sticks(i, c)) && Math.abs(i.x - s.x) + Math.abs(i.y - s.y) + Math.abs(i.w - s.w) + Math.abs(i.h - s.h) > 1;
// the title as this input shows it: the file, with the changes made on the canvas. Parts are known by their place in the file; "3~1" is a copy of part 3
export function applyEdits(inp) {
  const b = inp.rt.base, g = inp.gt; if (!b) return;
  const comp = (c, at) => {
    const src = new Map(c.items.map((i, n) => [at + n, i])), order = (g.order[at] || []).filter(k => src.has(k.replace(/~\d+$/, ''))); for (const k of src.keys()) if (!order.includes(k)) order.push(k);
    const items = order.map(k => { const s = src.get(k.replace(/~\d+$/, '')), i = { ...s, ...g.ed[k], key: k, anim: s.name }; if (s.comp) i.comp = comp(s.comp, k + '.');
      // moved out of its group: the group must not cut it off any more
      const e = g.ed[k]; i.loose = !!at && !!e && (e.bound ? e.bound.pad.some((v, n) => v > s.bound.pad[n] + 1) : e.x != null && leaves(i, s, c)) || !!i.comp && i.comp.items.some(q => q.loose); return i;
    });
    for (let n = 0; at && n < 3; n++) for (const i of items) if (i.bound && items.some(q => q.name === i.bound.to && q.loose)) i.loose = true;
    return { ...c, items };
  };
  const o = { ...b, doc: comp(b.doc, '') }; list(o); inp.rt.doc = o; inp.rt.kept = new Map();
  for (const i of o.all) if (g.ed[i.key] && i.font) { const f = cssFont(i, 40); if (!document.fonts.check(f)) document.fonts.load(f).then(() => { inp.rt.kept = new Map(); }).catch(() => { }); }
}
export const picKey = i => i.name || '@' + i.key; // which picture of the user goes in a part
export const textOf = (inp, i) => String(inp.gt.text[i.name] ?? i.text);
export const isTime = i => i.kind === 'text' && /^\{0:/.test(i.text);
export function titleFields(inp) {
  const o = inp.rt.doc, seen = new Set(); if (!o) return { texts: [], pics: [], time: false };
  const uniq = i => i.name && !seen.has(i.name) && seen.add(i.name), all = o.all.slice().sort((a, b) => (Math.abs(a.top - b.top) > 8 ? a.top - b.top : a.left - b.left)); // listed as they are seen, from the top
  return { texts: all.filter(i => (i.kind === 'text' || i.kind === 'ticker') && !i.gone && !isTime(i) && !/Hidden|None/.test(i.flags) && uniq(i)).map(i => ({ name: i.name, value: inp.gt.text[i.name] ?? i.text, long: i.kind === 'ticker' || !i.nowrap && i.h > i.size * 2.6 })),
    pics: all.filter(i => (i.kind === 'image' || i.kind === 'qr' || i.fill && i.fill.type === 'Bitmap') && !i.gone && !/Hidden|None/.test(i.flags) && uniq(i)).map(i => ({ name: i.name, url: inp.gt.img[i.name] || '' })), time: o.all.some(isTime) };
}
export function setTitleText(inp, field, value) {
  const f = titleFields(inp).texts, q = String(field || '').replace(/\.Text$/i, '').toLowerCase(), t = (q[0] === '#' ? f[+q.slice(1)] : null) || f.find(x => x.name.toLowerCase() === q) || (q ? null : f[0]);
  if (!t) throw new Error(`There is no text called ${field} in that title`);
  value = String(value ?? ''); if (t.value === value) return;
  inp.gt.text[t.name] = value;
  const o = inp.rt.doc, pick = type => { const l = o.boards.filter(b => b.type === type); return l.filter(b => b.data === t.name + '.Text').concat(l.filter(b => !b.data)); };
  const out = pick('DataChangeOut'), into = pick('DataChangeIn');
  if (!inp.rt.onAir || !onAirNow(inp) || !(length(out) + length(into))) { inp.rt.shown = { ...inp.gt.text }; return; }
  if (!inp.rt.change) inp.rt.change = { out, into, t0: performance.now(), swapped: false }; else if (inp.rt.change.swapped) inp.rt.shown = { ...inp.gt.text };
}
const onAirNow = inp => inp.id === S.pgm || S.ovl.some(o => o.input === inp.id && o.onAir) || inp.rt.onAir > performance.now() - 500;
function ownPic(url) {
  if (!url) return null; let p = own.get(url);
  if (!p) { own.set(url, p = { im: null }); fetch(url).then(r => (r.ok ? r.blob() : null)).then(b => b && picture(b)).then(im => { p.im = im || null; }).catch(() => { }); }
  return p.im;
}

/* ---------- animation ---------- */
const length = boards => Math.max(0, ...boards.flatMap(b => b.anims.map(a => a.at + a.dur))) * 1000;
const kindOf = (o, t) => o.boards.filter(b => b.type === t);
// starts the title's own entrance; true if it has one
export function titleIn(inp) { const o = inp.rt.doc; if (!o) return false; inp.rt.move = length(kindOf(o, 'TransitionIn')) ? { boards: kindOf(o, 'TransitionIn'), t0: performance.now(), out: false } : null; inp.rt.shown = { ...inp.gt.text }; inp.rt.change = null; return !!inp.rt.move; }
// starts its exit and says how long that takes, in seconds
export function titleOut(inp) { const o = inp.rt.doc, l = o ? kindOf(o, 'TransitionOut') : [], ms = length(l); inp.rt.move = ms ? { boards: l, t0: performance.now(), out: true } : null; return ms / 1000; }
const curve = (k, e) => (/InOut/.test(e) ? (k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2) : /Out/.test(e) ? k * k * k : /In/.test(e) ? 1 - Math.pow(1 - k, 3) : k);
const bounce = k => { const n = 7.5625, d = 2.75; return k < 1 / d ? n * k * k : k < 2 / d ? n * (k -= 1.5 / d) * k + .75 : k < 2.5 / d ? n * (k -= 2.25 / d) * k + .9375 : n * (k -= 2.625 / d) * k + .984375; };
function pose(P, boards, sec, out) { // P: object name -> how it is moved right now
  for (const b of boards) for (const a of b.anims) {
    if (!a.to || a.kind === 'None') continue;
    let k = a.dur > 0 ? clamp((sec - a.at) / a.dur, 0, 1) : sec >= a.at ? 1 : 0;
    if (a.kind === 'Hidden') { if (out ? sec >= a.at : sec >= a.at && sec < a.at + a.dur) get(P, a.to).a = 0; continue; }
    if (out) k = 1 - k; if (a.rev) k = 1 - k; // k: 0 is away, 1 is in place
    if (k >= 1) continue;
    const p = get(P, a.to), v = a.kind === 'Bounce' ? bounce(k) : curve(k, a.ease), u = 1 - v, L = /Left/.test(a.dir), R = /Right/.test(a.dir), T = /Top/.test(a.dir), B = /Bottom/.test(a.dir);
    switch (a.kind) {
      case 'Fade': p.a *= v; break;
      case 'Fly': case 'Bounce': case 'Scroll': p.fx += L ? -u : R ? u : 0; p.fy += T ? -u : B ? u : 0; break;
      case 'Zoom': case 'ZoomFade': p.sx *= v; p.sy *= v; if (a.kind === 'ZoomFade') p.a *= v; break;
      case 'Expand': if (!T && !B || L || R) { p.sx *= v; p.ox = L ? 0 : R ? 1 : .5; } if (!L && !R) { p.sy *= v; p.oy = T ? 0 : B ? 1 : .5; } else if (T || B) { p.sy *= v; p.oy = T ? 0 : 1; } break;
      case 'Reveal': { const c = p.c; if (L || R || a.dir === 'Center' && a.axis !== 'Y') { if (L) c[2] = Math.min(c[2], v); else if (R) c[0] = Math.max(c[0], u); else { c[0] = Math.max(c[0], u / 2); c[2] = Math.min(c[2], 1 - u / 2); } }
        if (T) c[3] = Math.min(c[3], v); else if (B) c[1] = Math.max(c[1], u); else if (a.dir === 'Center' && a.axis !== 'X') { c[1] = Math.max(c[1], u / 2); c[3] = Math.min(c[3], 1 - u / 2); } break; }
      case 'Rotate': if (a.dir === 'Center') p.rot += u * Math.PI * 2; else if (T || B) p.sy *= Math.cos(u * Math.PI / 2); else p.sx *= Math.cos(u * Math.PI / 2); break;
    }
  }
}
const get = (P, n) => { let p = P.get(n); if (!p) P.set(n, p = { a: 1, fx: 0, fy: 0, sx: 1, sy: 1, ox: .5, oy: .5, rot: 0, c: [0, 0, 1, 1], turn: null, off: null }); return p; };

/* ---------- drawing ---------- */
const FALL = { 'bebas neue': '"Bebas Neue","Barlow Condensed"', bebas: '"Bebas Neue","Barlow Condensed"', 'century gothic': '"Century Gothic",Futura,"Barlow"', 'gill sans mt': '"Gill Sans MT","Gill Sans","Barlow"', 'arial rounded mt': '"Arial Rounded MT Bold","Barlow"', 'segoe ui emoji': '"Segoe UI","Segoe UI Emoji"', 'segoe print': '"Segoe Print","Comic Sans MS",cursive' };
const cssFont = (i, size) => `${i.italic ? 'italic ' : ''}${i.bold ? 'bold ' : ''}${size}px ${FALL[i.font.toLowerCase()] || `"${i.font.replace(/["\\]/g, '')}"`},Arial,sans-serif`;
function timeText(i, g, t) {
  const f = i.text.slice(3, -1).split('|').pop(), z = pad;
  if (g.count) { const s = Math.ceil(cdLeft(g)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h || /^h/i.test(f) && !/tt/.test(f) && /s/.test(f) ? h + ':' : '') + z(m) + ':' + z(s % 60); }
  const d = new Date(t), h = d.getHours(), h12 = h % 12 || 12, m = { HH: z(h), H: h, hh: z(h12), h: h12, mm: z(d.getMinutes()), m: d.getMinutes(), ss: z(d.getSeconds()), s: d.getSeconds(), tt: h < 12 ? 'AM' : 'PM' };
  return f.replace(/HH?|hh?|mm?|ss?|tt/g, k => m[k]);
}
const words = (i, X) => { const s = isTime(i) ? timeText(i, X.g, X.t) : String(X.shown[i.name] ?? i.text); return i.upper ? s.toUpperCase() : s; };
const mc = document.createElement('canvas').getContext('2d');
function lay(i, s, w, h) { // lines and font size that fit the box
  const at = size => {
    mc.font = cssFont(i, size); const m = mc.measureText('Hg'), lh = m.fontBoundingBoxAscent + m.fontBoundingBoxDescent, lines = [];
    for (const para of s.split(/\r?\n/)) { if (i.nowrap) { lines.push(para); continue; } let line = ''; for (const q of para.split(' ')) { const n = line ? line + ' ' + q : q; if (line && mc.measureText(n).width > w) { lines.push(line); line = q; } else line = n; } lines.push(line); }
    return { size, lines, lh, asc: m.fontBoundingBoxAscent, w: Math.max(...lines.map(l => mc.measureText(l).width)), h: lh * lines.length };
  };
  let q = at(i.size); if (i.auto !== 'Shrink') return q;
  if (i.nowrap || q.lines.length === 1) { const k = Math.min(1, w / (q.w || 1), h / (q.h || 1)); return k < 1 ? at(Math.max(4, i.size * k * .995)) : q; }
  for (let n = 0; n < 40 && q.size > 6 && (q.h > h || q.w > w); n++) q = at(q.size * .95);
  return q;
}
function box(i, X, depth = 0) { // where an item is; some follow the size of another one
  const b = { x: i.x, y: i.y, w: i.w, h: i.h }; if (!i.bound || depth > 4) return b;
  const o = X.o.all.find(q => q.name === i.bound.to && q !== i); if (!o) return b;
  let c = box(o, X, depth + 1); const [l, t, r, m] = i.bound.pad;
  if (o.kind === 'text') { const q = lay(o, words(o, X), c.w, c.h); c = { x: c.x + (o.align === 'Center' ? (c.w - q.w) / 2 : o.align === 'Right' ? c.w - q.w : 0), y: c.y + (o.valign === 'Center' ? (c.h - q.h) / 2 : o.valign === 'Bottom' ? c.h - q.h : 0), w: q.w, h: q.h }; }
  const n = { x: c.x - l, y: c.y - t, w: c.w + l + r, h: c.h + t + m }; return n.w > 1 && n.h > 1 ? n : b;
}
function paint(c, f, b, off, X, name) {
  if (f.type === 'Bitmap') {
    const im = ownPic(X.g.img[name]) || X.o.pics.get(f.src); if (!im) return 'rgba(0,0,0,0)';
    const p = c.createPattern(im, 'repeat'), k = Math.max(b.w / im.width, b.h / im.height); p.setTransform(new DOMMatrix([k, 0, 0, k, b.x + (b.w - im.width * k) / 2 + (off ? off[0] * b.w : 0), b.y + (b.h - im.height * k) / 2 + (off ? off[1] * b.h : 0)])); return p;
  }
  if (!f.stops) return f.color;
  let x0 = b.x + f.from[0] * b.w, y0 = b.y + f.from[1] * b.h, x1 = b.x + f.to[0] * b.w, y1 = b.y + f.to[1] * b.h, stops = f.stops;
  if (f.type === 'RadialGradient') { const g = c.createRadialGradient(b.x + b.w / 2, b.y + b.h / 2, 0, b.x + b.w / 2, b.y + b.h / 2, Math.hypot(b.w, b.h) / 2); stops.forEach(s => g.addColorStop(s[0], s[1])); return g; }
  if (off) { // moving gradient: the same colours three times over, shifted
    const dx = x1 - x0, dy = y1 - y0, s = off[0] || off[1], k = ((s % 1) + 1) % 1; x0 += dx * (k - 2); y0 += dy * (k - 2); x1 = x0 + dx * 4; y1 = y0 + dy * 4;
    stops = [0, 1, 2, 3].flatMap(n => f.stops.map(q => [(q[0] + n) / 4, q[1]]));
  }
  const g = c.createLinearGradient(x0, y0, x1, y1); stops.forEach(s => g.addColorStop(s[0], s[1])); return g;
}
const pool = [];
function apart(c, X, draw, use) { // draws a part on its own, to fade or mask it as one piece
  const n = X.deep++, k = pool[n] || (pool[n] = document.createElement('canvas')), W = c.canvas.width, H = c.canvas.height;
  if (k.width !== W || k.height !== H) { k.width = W; k.height = H; } const x = k.getContext('2d'); x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, W, H); x.setTransform(c.getTransform());
  draw(x); x.restore(); c.save(); c.setTransform(1, 0, 0, 1, 0, 0); use(c, k); c.restore(); X.deep--;
}
function drawItem(c, i, comp, X) {
  let p = X.P.get(i.anim ?? i.name); if (p && i.loose && comp !== X.o.doc && (p.fx || p.fy)) p = { ...p, a: p.a * clamp(1 - Math.hypot(p.fx, p.fy), 0, 1), fx: 0, fy: 0 }; // nothing hides it on its way in, so it fades
  const a = i.o * (p ? p.a : 1); if (i.hide || a <= .002) return;
  const b = box(i, X), im = i.kind === 'image' || i.kind === 'qr' ? ownPic(X.g.img[picKey(i)]) || (i.src && X.o.pics.get(i.src)) : null;
  if (i.mask) { const m = X.o.all.find(q => q.name === i.mask); if (m) { apart(c, X, x => { drawItem(x, { ...i, mask: null }, comp, X); x.globalCompositeOperation = 'destination-in'; apart(x, X, y => drawItem(y, { ...m, hide: false, mask: null, shadow: null }, comp, X), (y, k) => y.drawImage(k, 0, 0)); }, (y, k) => y.drawImage(k, 0, 0)); return; } }
  c.save();
  if (p) {
    const E = comp === X.o.doc ? X.edge : [0, 0, comp.w, comp.h]; // flies to the edge of the picture, also when the title was moved or made smaller
    if (p.fx) c.translate(p.fx < 0 ? p.fx * (b.x + b.w + 40 - E[0]) : p.fx * (E[2] - b.x + 40), 0);
    if (p.fy) c.translate(0, p.fy < 0 ? p.fy * (b.y + b.h + 40 - E[1]) : p.fy * (E[3] - b.y + 40));
    if (p.sx !== 1 || p.sy !== 1) { const ox = b.x + b.w * p.ox, oy = b.y + b.h * p.oy; c.translate(ox, oy); c.scale(p.sx || 1e-4, p.sy || 1e-4); c.translate(-ox, -oy); }
  }
  const rot = i.rot + (p ? p.rot : 0), mx = b.x + b.w / 2, my = b.y + b.h / 2;
  if (rot) { c.translate(mx, my); c.rotate(-rot); c.translate(-mx, -my); }
  const sk = i.skew && i.skew.map(q => Math.tan(q * Math.PI / 180)), sx = sk ? Math.abs(sk[0]) * b.h / 2 : 0, sy = sk ? Math.abs(sk[1] || 0) * b.w / 2 : 0, f = { x: b.x - sx, y: b.y - sy, w: b.w + 2 * sx, h: b.h + 2 * sy }; // cropping counts from the outside of a slanted shape
  const cr = i.crop, rc = p && p.c, k0 = [0, 1, 2, 3].map(n => { const u = cr ? cr[n] : n < 2 ? 0 : 1, v = rc ? rc[n] : n < 2 ? 0 : 1; return n < 2 ? Math.max(u, v) : Math.min(u, v); });
  if (k0[0] > 0 || k0[1] > 0 || k0[2] < 1 || k0[3] < 1) { const e = i.sw || (i.shadow ? 20 : 0), l = k0[0] > 0 ? 0 : e, t = k0[1] > 0 ? 0 : e, r = k0[2] < 1 ? 0 : e, d = k0[3] < 1 ? 0 : e; c.beginPath(); c.rect(f.x + k0[0] * f.w - l, f.y + k0[1] * f.h - t, Math.max(0, k0[2] - k0[0]) * f.w + l + r, Math.max(0, k0[3] - k0[1]) * f.h + t + d); c.clip(); }
  if (sk || i.flip) { c.translate(mx, my); if (i.flip) c.scale(-1, 1); if (sk) c.transform(1, sk[1] || 0, -sk[0], 1, 0, 0); c.translate(-mx, -my); }
  if (i.kind === 'layer') {
    const draw = x => { x.save(); x.translate(b.x, b.y); x.scale(b.w / i.comp.w, b.h / i.comp.h); i.comp.items.forEach(q => { if (q.loose) { drawItem(x, q, i.comp, X); return; } x.save(); x.beginPath(); x.rect(0, 0, i.comp.w, i.comp.h); x.clip(); drawItem(x, q, i.comp, X); x.restore(); }); x.restore(); };
    if (a < .998) apart(c, X, draw, (y, k) => { y.globalAlpha = a; y.drawImage(k, 0, 0); }); else draw(c);
    c.restore(); return;
  }
  c.globalAlpha *= a;
  if (i.shadow) { const k = Math.hypot(c.getTransform().a, c.getTransform().b); c.shadowColor = i.shadow.color; c.shadowBlur = i.shadow.blur * 2 * k; c.shadowOffsetX = i.shadow.off[0] * k; c.shadowOffsetY = i.shadow.off[1] * k; }
  const off = p && p.off, fill = i.fill && paint(c, i.fill, b, off, X, picKey(i)), line = i.sw > 0 && i.stroke ? paint(c, i.stroke, b, off, X, picKey(i)) : null;
  if (i.kind === 'text') {
    const q = lay(i, words(i, X), b.w, b.h); c.font = cssFont(i, q.size); c.textAlign = i.align === 'Center' ? 'center' : i.align === 'Right' ? 'right' : 'left'; c.textBaseline = 'alphabetic';
    const tx = i.align === 'Center' ? b.x + b.w / 2 : i.align === 'Right' ? b.x + b.w : b.x, ty = b.y + (i.valign === 'Center' ? (b.h - q.h) / 2 : i.valign === 'Bottom' ? b.h - q.h : 0) + q.asc;
    q.lines.forEach((l, n) => { const y = ty + n * q.lh; if (line) { c.lineWidth = i.sw * 2; c.lineJoin = 'round'; c.strokeStyle = line; c.strokeText(l, tx, y); c.shadowColor = 'transparent'; } if (fill) { c.fillStyle = fill; c.fillText(l, tx, y); } });
  } else if (i.kind === 'ticker') {
    c.beginPath(); c.rect(b.x, b.y, b.w, b.h); c.clip(); c.fillStyle = fill || '#fff'; c.textAlign = 'left'; c.textBaseline = 'alphabetic';
    const px = X.t / 1000 * i.speed * 60 * (X.o.doc.w / 1920);
    if (i.up) { const q = lay({ ...i, nowrap: false, auto: '' }, words(i, X), b.w, b.h), span = q.h + b.h; c.font = cssFont(i, q.size); q.lines.forEach((l, n) => c.fillText(l, b.x, b.y + b.h - px % span + n * q.lh + q.asc)); } else {
      const s = words(i, X).replace(/\s*\r?\n\s*/g, '     ') + '     ', q = lay({ ...i, nowrap: true, auto: '' }, s, b.w, b.h), y = b.y + (b.h - q.lh) / 2 + q.asc; c.font = cssFont(i, q.size);
      if (q.w > 1) for (let x = b.x - px % q.w; x < b.x + b.w; x += q.w) c.fillText(s, x, y);
    }
  } else if (i.kind === 'image' || i.kind === 'qr') {
    if (im) {
      const k = i.fit === 'fill' ? 0 : Math.min(b.w / im.width, b.h / im.height), w = k ? im.width * k : b.w, h = k ? im.height * k : b.h, turn = p && p.turn;
      if (turn != null && i.cube) { const q = (turn % .25) * Math.PI * 2, w1 = Math.cos(q) * w, w2 = Math.sin(q) * w, x = mx - (w1 + w2) / 2; c.drawImage(im, x, my - h / 2, w1, h); if (w2 > .5) c.drawImage(im, x + w1, my - h / 2, w2, h); } // two sides of a turning cube
      else { if (turn != null) { c.translate(mx, 0); c.scale(Math.cos(turn * Math.PI * 2) || 1e-4, 1); c.translate(-mx, 0); } c.drawImage(im, mx - w / 2, my - h / 2, w, h); }
    }
  } else {
    const e = line ? Math.min(i.sw, b.w, b.h) / 2 : 0, n = { x: b.x + e, y: b.y + e, w: b.w - 2 * e, h: b.h - 2 * e }; // outlines are inside the shape
    c.beginPath();
    if (i.kind === 'ellipse') c.ellipse(mx, my, n.w / 2, n.h / 2, 0, 0, Math.PI * 2);
    else if (i.kind === 'tri') { c.moveTo(mx, b.y); c.lineTo(b.x + b.w, b.y + b.h); c.lineTo(b.x, b.y + b.h); c.closePath(); } else if (i.kind === 'rtri') { c.moveTo(b.x, b.y); c.lineTo(b.x + b.w, b.y + b.h); c.lineTo(b.x, b.y + b.h); c.closePath(); }
    else if (i.r) c.roundRect(n.x, n.y, n.w, n.h, Math.min(i.r, n.w / 2, n.h / 2)); else c.rect(n.x, n.y, n.w, n.h);
    if (fill) { c.fillStyle = fill; c.fill(); if (line) c.shadowColor = 'transparent'; } if (line) { c.lineWidth = i.sw; c.strokeStyle = line; c.stroke(); }
  }
  c.restore();
}
// Drawn once and kept while nothing in it moves. In previews and thumbnails the title is always shown in place.
export function drawVmixTitle(ctx, inp, x, y, w, h, t, ui) {
  const o = inp.rt.doc, g = inp.gt; if (!o) return;
  const now = performance.now(), W = Math.max(2, Math.round(w)), H = Math.max(2, Math.round(h)), P = new Map(), rt = inp.rt; let moving = o.live;
  if (!ui) rt.onAir = now;
  const ch = rt.change;
  if (ch) { // a text is changing on air: the old one leaves, the new one comes in
    const a = length(ch.out), n = now - ch.t0; if (n >= a && !ch.swapped) { ch.swapped = true; rt.shown = { ...g.text }; }
    if (n >= a + length(ch.into)) rt.change = null; else if (!ui) { pose(P, n < a ? ch.out : ch.into, (n < a ? n : n - a) / 1000, n < a); moving = true; }
  }
  const m = rt.move;
  if (m && !ui) { const sec = (now - m.t0) / 1000, end = length(m.boards) / 1000; if (sec < end || m.out) { pose(P, m.boards, sec, m.out); moving = true; } if (sec >= end) { if (m.out) { if (sec < end + .5) return; rt.move = null; } else rt.move = null; } }
  for (const b of o.boards) if (b.type === 'Continuous') for (const a of b.anims) {
    const s = t / 1000 % 3600 * a.speed; if (a.kind === 'RotateContinuous') { const p = get(P, a.to); if (a.dir === 'Center') p.rot += s * Math.PI * 2; else p.turn = s % 1; }
    if (a.kind === 'FillOffset' || a.kind === 'StrokeOffset') get(P, a.to).off = [/Left/.test(a.dir) ? -s : /Right/.test(a.dir) ? s : 0, /Top/.test(a.dir) ? -s : /Bottom/.test(a.dir) ? s : 0];
  }
  const A = g.all, dw = o.doc.w, dh = o.doc.h, X = { edge: [-A.x * dw / A.k, -A.y * dh / A.k, (1 - A.x) * dw / A.k, (1 - A.y) * dh / A.k], g, t, o, P, shown: ui ? g.text : rt.shown || g.text, deep: 0 };
  const slot = `${W}x${H}${ui ? 'u' : ''}`, key = moving ? '' : JSON.stringify([X.shown, Object.entries(g.img).map(([n, u]) => [n, u, !!ownPic(u)]), o.all.filter(isTime).map(i => timeText(i, g, t))]), kept = rt.kept || (rt.kept = new Map());
  let k = kept.get(slot); if (!k) { if (kept.size > 6) kept.clear(); kept.set(slot, k = { cv: document.createElement('canvas'), key: null }); k.cv.width = W; k.cv.height = H; }
  if (moving || k.key !== key) { const c = k.cv.getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, W, H); c.setTransform(W / dw * A.k, 0, 0, H / dh * A.k, A.x * W, A.y * H); o.doc.items.forEach(i => drawItem(c, i, o.doc, X)); k.key = moving ? null : key; }
  ctx.drawImage(k.cv, x, y, w, h);
}

/* ---------- for the canvas: where parts are, on a page of 1280 x 720 ---------- */
const PW = 1280, PH = 720, still = inp => ({ g: inp.gt, t: Date.now(), o: inp.rt.doc, shown: inp.gt.text });
function matrix(inp, key, whole = true) { // from a part's own space to the page
  const d = inp.rt.doc.doc, A = inp.gt.all, X = still(inp), k = whole ? A.k : 1; let m = new DOMMatrix([PW / d.w * k, 0, 0, PH / d.h * k, whole ? A.x * PW : 0, whole ? A.y * PH : 0]);
  const up = key.split('.').slice(0, -1);
  up.forEach((_, n) => { const l = inp.rt.doc.all.find(i => i.key === up.slice(0, n + 1).join('.')); if (!l) return; const b = box(l, X), cx = b.x + b.w / 2, cy = b.y + b.h / 2; m = m.translate(cx, cy).rotate(-l.rot * 180 / Math.PI).translate(b.x - cx, b.y - cy).scale(b.w / l.comp.w, b.h / l.comp.h); });
  return m;
}
const turn = a => ((a + 180) % 360 + 360) % 360 - 180;
export function itemBox(inp, i, whole) {
  const m = matrix(inp, i.key, whole), b = box(i, still(inp)), c = m.transformPoint({ x: b.x + b.w / 2, y: b.y + b.h / 2 }), w = b.w * Math.hypot(m.a, m.b), h = b.h * Math.hypot(m.c, m.d);
  return { x: c.x - w / 2, y: c.y - h / 2, w, h, rot: Math.round(turn((Math.atan2(m.b, m.a) - i.rot) * 180 / Math.PI) * 10) / 10 };
}
export function setItemBox(inp, i, q) {
  const m = matrix(inp, i.key), c = m.inverse().transformPoint({ x: q.x + q.w / 2, y: q.y + q.h / 2 }), w = q.w / Math.hypot(m.a, m.b), h = q.h / Math.hypot(m.c, m.d), x = c.x - w / 2, y = c.y - h / 2, e = { rot: Math.atan2(m.b, m.a) - (q.rot || 0) * Math.PI / 180 };
  if (i.bound) { // keeps following its text: only the room around it changes
    const b = box(i, still(inp)), [l, t, r, d] = i.bound.pad;
    e.bound = { to: i.bound.to, pad: [b.x + l - x, b.y + t - y, x + w - (b.x + b.w - r), y + h - (b.y + b.h - d)] };
  } else Object.assign(e, { x, y, w, h });
  inp.gt.ed[i.key] = Object.assign(inp.gt.ed[i.key] || {}, e); applyEdits(inp);
}
export function wholeBox(inp) { // around everything that shows, before the whole title is moved
  let l = PW, t = PH, r = 0, b = 0;
  for (const i of inp.rt.doc.doc.items) { if (i.hide || !i.o) continue; const q = itemBox(inp, i, false); l = Math.min(l, q.x); t = Math.min(t, q.y); r = Math.max(r, q.x + q.w); b = Math.max(b, q.y + q.h); }
  l = clamp(l, 0, PW); t = clamp(t, 0, PH); r = clamp(r, 0, PW); b = clamp(b, 0, PH); return r - l > 4 && b - t > 4 ? { x: l, y: t, w: r - l, h: b - t } : { x: 0, y: 0, w: PW, h: PH };
}
export const titleTime = inp => (inp.rt.doc ? length(kindOf(inp.rt.doc, 'TransitionIn')) : 0); // how long the entrance takes, in ms
// how much the parts added on the canvas show: they fade with the title's entrance and exit
export function titleShow(inp) {
  const m = inp.rt.move; if (!m) return 1; const n = performance.now() - m.t0, end = length(m.boards), d = Math.min(400, end || 1);
  return m.out ? clamp((end - n) / d, 0, 1) : clamp(n / d, 0, 1);
}

/* ---------- importing and choosing ---------- */
const OK = /\.(gtzip|xaml|png|jpe?g)$/i;
async function importFiles(list, onProgress) {
  const l = [...list].filter(f => OK.test(f.name)), names = l.filter(f => /\.(gtzip|xaml)$/i.test(f.name)); let n = 0;
  if (!names.length) throw new Error('No vMix titles were found there. They are files ending in .gtzip or .xaml. Unpack a .7z or .zip file first.');
  const next = async () => { while (l.length) {
    const f = l.shift(), d = (f.webkitRelativePath || '').split('/').slice(0, -1).pop() || (f.webkitRelativePath ? '' : 'My titles'); if (!(n++ % 20)) onProgress(`Copying ${n}`);
    const r = await fetch(`/api/title-file?dir=${encodeURIComponent(d)}&name=${encodeURIComponent(f.name)}`, { method: 'PUT', body: f }); if (!r.ok) throw new Error(await r.text());
  } };
  await Promise.all([next(), next(), next(), next()]); return names.length;
}
let folder = null, find = '';
// the "vMix titles" page of the Add input window
export async function titlePage(el, add, still) {
  const say = m => { const q = el.querySelector('#gtMsg'); if (q) q.textContent = m; };
  let r; try { r = await (await fetch('/api/titles')).json(); } catch (e) { el.textContent = 'The titles could not be read.'; return; } if (!still()) return;
  const dirs = r.titles.map(d => d.dir), label = d => (/^titles$/i.test(d) || !d ? 'Classic' : /^GT /.test(d) ? d.slice(3) : d === 'Social' ? 'Classic social' : d); if (!dirs.includes(folder)) folder = dirs.includes('GT Title') ? 'GT Title' : dirs[0] || '';
  el.innerHTML = `<p class="hint">Titles in the vMix formats, with their own animations. They stay on this computer. Check that your licence for them allows use outside vMix.</p>
    <div class="lbtns">${r.vmix ? `<button class="lbtn on" id="gtVmix">Import from vMix on this computer (${r.vmix})</button>` : ''}<label class="lbtn filebtn">Import a folder<input type="file" id="gtDir" webkitdirectory multiple></label><label class="lbtn filebtn">Import files<input type="file" id="gtFile" accept=".gtzip" multiple></label><span class="hint" id="gtMsg" role="status"></span></div>
    ${dirs.length ? `<div class="lbtns" role="group" aria-label="Kinds of vMix titles">${r.titles.map((d, k) => `<button class="lbtn${d.dir === folder ? ' on' : ''}" aria-pressed="${d.dir === folder}" data-gd="${k}">${esc(label(d.dir))} (${d.files.length})</button>`).join('')}</div><input type="search" id="gtFind" placeholder="Search all of them, for example blue" aria-label="Search vMix titles" value="${esc(find)}"><div class="gal" id="gtGal"></div>` : ''}`;
  const again = () => titlePage(el, add, still), bring = async f => { try { say('Copying the titles'); const n = await f(); await again(); say(`${n} titles imported.`); } catch (e) { say(e.message || 'The import did not work.'); } };
  const on = (q, ev, f) => { const b = el.querySelector(q); if (b) b.addEventListener(ev, f); };
  on('#gtVmix', 'click', () => bring(async () => { const q = await fetch('/api/title-vmix', { method: 'POST' }); if (!q.ok) throw new Error(await q.text()); return (await q.json()).count; }));
  for (const q of ['#gtDir', '#gtFile']) on(q, 'change', e => { const l = [...e.target.files]; e.target.value = ''; if (l.length) bring(() => importFiles(l, say)); });
  el.querySelectorAll('[data-gd]').forEach(b => b.addEventListener('click', () => { folder = dirs[b.dataset.gd]; find = ''; again(); }));
  const gal = el.querySelector('#gtGal'); if (!gal) return;
  const see = new IntersectionObserver(l => l.forEach(async e => {
    if (!e.isIntersecting) return; see.unobserve(e.target); const im = e.target, f = im.dataset.f, dir = im.dataset.d;
    if (/\.xaml$/i.test(f)) { im.src = titleUrl(dir, f + '.jpg'); return; }
    try { const z = await unzip(await (await fetch(titleUrl(dir, f))).arrayBuffer()), g = z.get('thumbnail.png'); if (g) { const u = URL.createObjectURL(new Blob([await g()], { type: 'image/png' })); im.onload = () => URL.revokeObjectURL(u); im.src = u; } } catch (err) { }
  }), { root: null, rootMargin: '200px' });
  const list = () => {
    see.disconnect(); const q = find.trim().toLowerCase(), l = r.titles.filter(d => q || d.dir === folder).flatMap(d => d.files.filter(f => !q || f.toLowerCase().includes(q)).map(f => [d.dir, f]));
    gal.innerHTML = l.map(([dir, f]) => `<button class="gitem file gt" data-d="${esc(dir)}" data-t="${esc(f)}"><img data-d="${esc(dir)}" data-f="${esc(f)}" alt=""><b>${esc(titleName(f))}</b>${q ? `<small>${esc(label(dir))}</small>` : ''}</button>`).join('') || '<p class="hint">None match.</p>';
    gal.querySelectorAll('img').forEach(i => see.observe(i));
  };
  on('#gtFind', 'input', e => { find = e.target.value; list(); });
  gal.addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (b) add(newInput('gt', { gt: { dir: b.dataset.d, file: b.dataset.t }, name: titleName(b.dataset.t).slice(0, 24) })); });
  list();
}
