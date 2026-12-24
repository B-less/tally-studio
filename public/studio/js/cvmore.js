// What the canvas needs to edit vMix titles and layered virtual sets: the things in them, where they are, and their settings.
import { S, TYPES, getInput, inputNum, tally } from './state.js';
import { changed, clamp, fmtTime } from './util.js';
import { applyEdits, itemBox, setItemBox, wholeBox, textOf, isTime, picKey } from './gtitle.js';
import { layerBox, setLayerBox, layerHit, goShot, shotName, loadSet } from './vset.js';
import { cdRun, cdReset, cdSet, parseTime } from './design.js';

const W = 1280, H = 720, KINDS = { rect: 'Box', ellipse: 'Circle', tri: 'Triangle', rtri: 'Triangle', text: 'Text', ticker: 'Ticker', image: 'Picture', qr: 'QR code', layer: 'Group' };
const clone = o => JSON.parse(JSON.stringify(o));

/* ---------- vMix titles: inp.gt.ed holds what was changed, by place in the title; the file itself is never touched ---------- */
export const gtItem = (inp, key) => (inp.rt.doc ? inp.rt.doc.all.find(i => i.key === key) : null);
export function gtEdit(inp, key, p) { inp.gt.ed[key] = Object.assign(inp.gt.ed[key] || {}, p); applyEdits(inp); }
const label = (inp, i) => i.name || (i.kind === 'text' ? textOf(inp, i).slice(0, 24) : '') || KINDS[i.kind];
export function gtObjects(inp) {
  if (!inp.rt.doc) return [];
  const list = inp.rt.doc.all.filter(i => !i.gone).map(i => {
    const key = i.key, cur = () => gtItem(inp, key) || i;
    return { id: 'G' + key, gt: key, name: label(inp, i), sub: KINDS[i.kind] + (isTime(i) ? ' · clock or countdown' : ''), kind: i.kind, rot: true, size: 'free', hide: i.hide, lock: i.lock, late: i.bound ? 1 : 0, ratio: i.kind === 'image' || i.kind === 'qr',
      flag: n => gtEdit(inp, key, { [n]: !cur()[n] }), box: () => itemBox(inp, cur()), set: b => setItemBox(inp, cur(), b),
      fs: i.kind === 'text' || i.kind === 'ticker' ? { get: () => cur().size, set: v => gtEdit(inp, key, { size: v }) } : null,
      pic: i.kind === 'image' || i.kind === 'qr' || i.fill && i.fill.type === 'Bitmap' ? x => { if (x.url) inp.gt.img[picKey(i)] = x.url; else delete inp.gt.img[picKey(i)]; applyEdits(inp); } : null };
  });
  // everything at once: chosen in the list, as it lies over all the rest
  return list.concat({ id: 'ALL', name: 'Whole title', sub: 'Move or resize it as one', whole: true, size: 'aspect', box: () => { const b = wholeBox(inp), a = inp.gt.all; return { x: a.x * W + b.x * a.k, y: a.y * H + b.y * a.k, w: b.w * a.k, h: b.h * a.k, rot: 0 }; },
    set: q => { const b = wholeBox(inp), k = clamp(q.w / b.w, 0.05, 6); inp.gt.all = { k, x: (q.x - b.x * k) / W, y: (q.y - b.y * k) / H }; applyEdits(inp); } });
}
const within = key => key.replace(/[^.]*$/, ''), siblings = (inp, key) => inp.rt.doc.all.filter(i => within(i.key) === within(key)).map(i => i.key);
export function gtRemove(inp, keys) {
  for (const k of keys) {
    if (!/~\d+$/.test(k)) { inp.gt.ed[k] = Object.assign(inp.gt.ed[k] || {}, { gone: true, hide: true }); continue; }
    inp.gt.order[within(k)] = siblings(inp, k).filter(q => q !== k); // a copy goes altogether
    for (const m of [inp.gt.ed, inp.gt.order]) for (const q of Object.keys(m)) if (q === k || q.startsWith(k + '.')) delete m[q];
    applyEdits(inp);
  }
  applyEdits(inp);
}
export function gtCopy(inp, key) {
  const g = inp.gt, i = gtItem(inp, key), b = itemBox(inp, i), sib = siblings(inp, key), root = key.replace(/~\d+$/, ''); let n = 1; while (sib.includes(root + '~' + n)) n++;
  const to = root + '~' + n, used = new Set(inp.rt.doc.all.map(q => q.name)); let name = i.name; for (let k = 2; name && used.has(name); k++) name = `${i.name} ${k}`;
  sib.splice(sib.indexOf(key) + 1, 0, to); g.order[within(key)] = sib;
  for (const m of [g.ed, g.order]) for (const q of Object.keys(m)) if (q.startsWith(key + '.')) m[to + q.slice(key.length)] = clone(m[q]);
  g.ed[to] = { ...clone(g.ed[key] || {}), name };
  if (name && g.text[i.name] != null) g.text[name] = g.text[i.name];
  const im = g.img[picKey(i)]; if (im) g.img[picKey({ name, key: to })] = im;
  applyEdits(inp); setItemBox(inp, gtItem(inp, to), { ...b, x: b.x + 20, y: b.y + 20 }); return to;
}
export function gtOrder(inp, key, by) {
  const l = siblings(inp, key), gone = k => (gtItem(inp, k) || {}).gone, n = l.indexOf(key); let m = n + by; while (l[m] && gone(l[m])) m += by; if (!l[m]) return;
  l.splice(n, 1); l.splice(m, 0, key); inp.gt.order[within(key)] = l; applyEdits(inp);
}

const cc = document.createElement('canvas').getContext('2d');
const hex = c => { if (/^#[0-9a-f]{6}/i.test(c || '')) return c.slice(0, 7).toLowerCase(); cc.fillStyle = '#ffffff'; cc.fillStyle = c || '#ffffff'; return /^#/.test(cc.fillStyle) ? cc.fillStyle : '#ffffff'; };
const recolour = (old, c) => c + (/^#[0-9a-f]{8}$/i.test(old || '') && !/00$/.test(old) ? old.slice(7) : 'ff');
const fades = c => /^#[0-9a-f]{6}00$/i.test(c || '');
function paints(i) { // every colour of a part: how to read and how to set it
  const out = [];
  for (const p of ['fill', 'stroke']) {
    const b = i[p]; if (!b || b.type === 'Bitmap' || p === 'stroke' && !i.sw) continue;
    if (b.stops) b.stops.forEach((s, n) => { if (!fades(s[1])) out.push({ p, get: q => (q[p] && q[p].stops && q[p].stops[n] ? q[p].stops[n][1] : ''), put: (q, c) => ({ [p]: { ...q[p], stops: q[p].stops.map((z, m) => (m === n || fades(z[1]) && hex(z[1]) === hex(q[p].stops[n][1]) ? [z[0], m === n ? recolour(z[1], c) : c + '00'] : z)) } }) }); });
    else out.push({ p, get: q => (q[p] ? q[p].color : ''), put: (q, c) => ({ [p]: { ...q[p], color: recolour(q[p].color, c) } }) });
  }
  return out;
}
const SYS = ['Arial', 'Arial Black', 'Barlow', 'Barlow Condensed', 'Bebas Neue', 'Calibri', 'Century Gothic', 'Georgia', 'Impact', 'Segoe UI', 'Share Tech Mono', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana'];

export function gtFields(inp, o, U) {
  const { F, num, boxFields, begin, structural, say } = U, g = inp.gt;
  const name = F('text', 'Input name', () => inp.name, x => { if (x.trim()) inp.name = x.trim().slice(0, 24); }, { max: 24 });
  if (!o) {
    const spots = new Map();
    for (const i of inp.rt.doc ? inp.rt.doc.all : []) if (!i.hide && !i.gone && i.o) for (const q of paints(i)) { const h = hex(q.get(i)); if (!spots.has(h)) spots.set(h, []); spots.get(h).push([i.key, q, label(inp, i)]); }
    const cols = [...spots].sort((a, b) => b[1].length - a[1].length).slice(0, 8).map(([h, l]) => { let c = h; const n = [...new Set(l.map(q => q[2]))]; return F('color', n.slice(0, 2).join(', ').slice(0, 30) + (n.length > 2 ? ` +${n.length - 2}` : ''), () => c, x => { c = x; for (const [key, q] of l) { const i = gtItem(inp, key); if (i && q.get(i)) g.ed[key] = Object.assign(g.ed[key] || {}, q.put(i, x)); } applyEdits(inp); }); });
    const dirty = Object.keys(g.ed).length || Object.keys(g.order).length || g.all.k !== 1 || g.all.x || g.all.y;
    return [name, F('note', 'Click any part of the title to edit it. To move or resize everything together, choose Whole title in the list on the left.'),
      F('btn', 'Choose the whole title', null, () => U.select(['ALL'])), F('btn', 'Play the entrance', null, U.play),
      ...(cols.length ? [F('head', 'Colours of the title'), F('note', 'Changing one changes it everywhere it is used.'), ...cols] : []),
      ...(dirty ? [F('head', 'Start again'), F('btn', 'Put the design back as it came', null, () => { begin(); g.ed = {}; g.order = {}; g.all = { x: 0, y: 0, k: 1 }; applyEdits(inp); structural(); say('The design is back as it came. Your texts, pictures and added parts stay.'); })] : [])];
  }
  if (o.whole) return [F('note', 'Drag it, or drag a corner to resize. Its entrance and exit still work from the new place.'), F('range', 'Size', () => g.all.k, x => { const b = o.box(); o.set({ x: b.x + b.w / 2 - b.w * x / g.all.k / 2, y: b.y + b.h / 2 - b.h * x / g.all.k / 2, w: b.w * x / g.all.k }); }, { min: .2, max: 3, step: .01 }), ...boxFields(o),
    F('btn', 'Back to the original place', null, () => { begin(); g.all = { x: 0, y: 0, k: 1 }; applyEdits(inp); structural(); })];
  const key = o.gt, cur = () => gtItem(inp, key) || {}, put = p => gtEdit(inp, key, p), v = (n, d) => [() => cur()[n] ?? d, x => put({ [n]: x })], i = cur(), f = [], words = i.kind === 'text' || i.kind === 'ticker';
  if (words) {
    f.push(F('head', 'Text'));
    if (isTime(i)) f.push(F('select', 'Shows', () => (g.count ? '1' : 'c'), x => { g.count = x === '1'; }, { opts: { c: 'The time of day', 1: 'A countdown' }, rebuild: true }), ...(g.count ? [F('text', 'Countdown time', () => fmtTime(g.cd.dur), x => { const s = parseTime(x); if (s) cdSet(g.cd, s); }, { ph: 'mm:ss' }),
      F('row', '', null, null, { items: [F('btn', 'Start', null, () => { cdRun(g.cd, !g.cd.run); changed(); }, { text: () => (g.cd.run ? 'Stop' : 'Start') }), F('btn', 'Reset', null, () => { cdReset(g.cd); changed(); })] })] : []));
    else f.push(F('area', 'Text', () => textOf(inp, cur()), x => { if (i.name) { g.text[i.name] = x; inp.rt.shown = { ...g.text }; applyEdits(inp); } else put({ text: x }); }, { main: true, note: i.name ? 'Can also be changed from the phone and the API.' : '' }));
    f.push(F('select', 'Font', ...v('font', 'Arial'), { opts: Object.fromEntries([...new Set([i.font, ...SYS])].sort().map(n => [n, n])) }), num('Size', ...v('size', 40), { min: 6, max: 900 }), F('check', 'Bold', ...v('bold', false)), F('check', 'Italic', ...v('italic', false)), F('check', 'All capitals', ...v('upper', false)));
    if (i.kind === 'text') f.push(F('seg', 'Align', ...v('align', 'Left'), { opts: { Left: 'Left', Center: 'Centre', Right: 'Right' } }), F('seg', 'Vertical', ...v('valign', 'Top'), { opts: { Top: 'Top', Center: 'Middle', Bottom: 'Bottom' } }),
      F('select', 'Long text', () => (cur().auto === 'Shrink' ? 'shrink' : cur().nowrap ? 'line' : 'wrap'), x => put(x === 'shrink' ? { auto: 'Shrink' } : { auto: '', nowrap: x === 'line' }), { opts: { shrink: 'Shrink to fit', wrap: 'Wrap onto more lines', line: 'One line, can run over' } }));
    else f.push(F('range', 'Speed', ...v('speed', 2), { min: 0, max: 12, step: .1 }));
  }
  if (o.pic) f.push(F('head', 'Picture'), F('image', 'Picture', () => g.img[picKey(cur())] || '', o.pic, { none: 'The title\'s own picture' }));
  if (i.kind === 'image' || i.kind === 'qr') f.push(F('select', 'Fit', ...v('fit', 'contain'), { opts: { contain: 'Show all of it', fill: 'Stretch' } }));
  else if (i.kind !== 'layer') {
    f.push(F('head', 'Colour'));
    const ps = paints(i), pick = (p, l) => { const q = ps.filter(z => z.p === p); return q.map((z, n) => F('color', q.length > 1 ? `${l} ${n + 1}` : l, () => hex(z.get(cur())), x => put(z.put(cur(), x)))); };
    if (!words && !(i.fill && i.fill.type === 'Bitmap')) f.push(F('check', 'Filled', () => !!cur().fill, x => put({ fill: x ? { type: 'Solid', color: '#0e1012ff' } : null }), { rebuild: true }));
    f.push(...pick('fill', 'Colour'));
    if (i.fill && i.fill.stops) f.push(F('btn', 'Use one plain colour', null, () => { begin(); put({ fill: { type: 'Solid', color: hex(cur().fill.stops[0][1]) + 'ff' } }); structural(); }));
    if (i.kind !== 'ticker') { f.push(F('check', 'Outline', () => !!(cur().stroke && cur().sw), x => put(x ? { stroke: { type: 'Solid', color: '#000000ff' }, sw: 4 } : { sw: 0 }), { rebuild: true })); if (i.stroke && i.sw) f.push(...pick('stroke', 'Outline colour'), num('Thickness', ...v('sw', 4), { min: 1, max: 80 })); }
    if (i.kind === 'rect') f.push(F('range', 'Corners', ...v('r', 0), { min: 0, max: 300, step: 1 }), F('range', 'Slant', () => (cur().skew ? cur().skew[0] : 0), x => put({ skew: x ? [x, cur().skew ? cur().skew[1] || 0 : 0] : null }), { min: -60, max: 60, step: 1 }));
  }
  if (i.kind !== 'layer') f.push(F('check', 'Shadow', () => !!cur().shadow, x => put({ shadow: x ? { blur: 5, color: '#000000b0', off: [3, 3] } : null })));
  f.push(F('range', 'Opacity', ...v('o', 1), { min: 0, max: 1, step: .01 }));
  if (i.bound) f.push(F('check', `Grows with "${i.bound.to}"`, () => !!cur().bound, () => { const b = o.box(); put({ bound: null }); o.set(b); }, { rebuild: true }), F('note', 'Its size follows that text and it moves along with it. Untick to size it yourself.'));
  if (i.kind === 'layer') f.push(F('note', 'This moves everything in the group. Click a part of it on the picture to edit only that part.'));
  f.push(...boxFields(o), num('Turn (°)', () => o.box().rot, x => o.set({ ...o.box(), rot: x }), { min: -180, max: 180 }));
  if (g.ed[key]) f.push(F('btn', 'Put this part back as it came', null, () => { begin(); const n = g.ed[key].name; g.ed[key] = /~\d+$/.test(key) ? { name: n } : {}; if (!Object.keys(g.ed[key]).length) delete g.ed[key]; applyEdits(inp); structural(); }));
  return f;
}

/* ---------- layered virtual sets ---------- */
export function vsObjects(inp) {
  return (inp.vs ? inp.vs.layers : []).map((l, n) => {
    const i = getInput(l.input), back = n === 0 && !l.dyn; // the backdrop stays put until it is unlocked
    return { id: 'V' + n, n, vs: l, name: l.name, sub: i ? i.name : l.holder ? 'Empty' : 'Part of the set', input: l.input, size: 'free', ratio: true, hide: l.hide, lock: l.lock ?? back,
      flag: q => { l[q] = q === 'lock' ? !(l.lock ?? back) : !l[q]; }, box: () => layerBox(inp, l), set: b => setLayerBox(inp, l, b), solid: (x, y) => layerHit(inp, l, x / W, y / H) };
  });
}
export function vsAdd(inp, id) {
  const l = { name: (getInput(id) || {}).name || 'Layer', src: '', uv: '', dyn: true, holder: true, input: id, x: 0, y: 0, zx: 1, zy: 1, crop: null };
  setLayerBox(inp, l, { x: W * .3, y: H * .3, w: W * .4, h: H * .4 }); l.o = { x: l.x, y: l.y, zx: l.zx, zy: l.zy }; inp.vs.layers.push(l);
}
export const vsPut = (inp, vs) => { inp.vs = vs; inp.rt.shot = null; loadSet(inp).catch(() => { }); };
export function vsFields(inp, o, U) {
  const { F, boxFields, begin, structural, open, canEdit } = U, v = inp.vs, sh = () => v.shots[v.shot];
  if (o) {
    const l = o.vs, li = getInput(l.input), crop = (n, t) => F('range', t, () => { const c = l.crop || [0, 0, 1, 1]; return n < 2 ? c[n] : 1 - c[n]; }, x => { const c = (l.crop || [0, 0, 1, 1]).slice(); c[n] = n < 2 ? Math.min(x, c[n + 2] - .02) : Math.max(1 - x, c[n - 2] + .02); l.crop = c; }, { min: 0, max: .95, step: .005 });
    return [F('text', 'Name', () => l.name, x => { l.name = x.slice(0, 24); }, { max: 24 }), F('select', 'Shows', () => l.input || '', x => { l.input = x || null; }, { opts: { '': l.holder ? 'Empty' : 'The set\'s own picture', ...Object.fromEntries(S.inputs.filter(x => x.id !== inp.id && !['audio', 'audiofile'].includes(x.type)).map(x => [x.id, `${inputNum(x.id)}: ${x.name}`])) }, rebuild: true }),
      ...(li && canEdit(li) ? [F('btn', 'Edit what is in it', null, () => open(l.input))] : []), ...(l.holder && !li ? [F('note', l.src ? 'The person or picture shown here only marks the place. It never goes on air.' : 'Nothing is shown here until you choose an input.')] : []),
      F('range', 'Opacity', () => l.op ?? 1, x => { l.op = x; }, { min: 0, max: 1, step: .01 }), ...(l.uv ? [F('note', 'This is a shaped screen: what you put on it follows its angle.')] : [F('check', 'Mirror', () => !!l.flip, x => { l.flip = x; }), F('head', 'Crop'), crop(0, 'Left'), crop(2, 'Right'), crop(1, 'Top'), crop(3, 'Bottom')]),
      ...boxFields(o), ...(l.o ? [F('btn', 'Put it back where it was', null, () => { begin(); Object.assign(l, l.o); structural(); })] : [])];
  }
  const ends = { min: -3, max: 3, step: .005 };
  return [F('text', 'Input name', () => inp.name, x => { if (x.trim()) inp.name = x.trim().slice(0, 24); }, { max: 24 }), F('note', 'Click a person, a screen or the desk to edit it. The backdrop is locked so it is not moved by accident; unlock it in the list.'),
    F('head', 'Camera shots'), F('select', 'Shot', () => String(v.shot), x => goShot(inp, +x), { opts: Object.fromEntries(v.shots.map((s, k) => [k, shotName(s.name)])), rebuild: true, noUndo: true }), F('text', 'Its name', () => shotName(sh().name), x => { if (x.trim()) sh().name = x.trim().slice(0, 24); }, { max: 24 }),
    F('range', 'Zoom', () => sh().zx, x => { const s = sh(), k = s.zy / s.zx || 1; s.zx = x; s.zy = x * k; }, { min: .5, max: 6, step: .01 }), F('range', 'Left / right', () => sh().x, x => { sh().x = x; }, ends), F('range', 'Up / down', () => sh().y, x => { sh().y = x; }, ends),
    F('row', '', null, null, { items: [F('btn', 'New shot from this', null, () => { if (v.shots.length >= 8) { U.say('A set can have up to 8 shots.'); return; } begin(); v.shots.push({ ...sh(), name: `Shot ${v.shots.length + 1}` }); v.shot = v.shots.length - 1; structural(); }), F('btn', 'Delete shot', null, () => { if (v.shots.length < 2) { U.say('A set needs at least one shot.'); return; } begin(); v.shots.splice(v.shot, 1); v.shot = 0; inp.rt.shot = null; structural(); })] }),
    F('btn', 'Put every part back where it was', null, () => { begin(); v.layers.forEach(l => l.o && Object.assign(l, l.o)); structural(); })];
}
