// Free-form title designs: text, shapes, images and tickers placed anywhere on a 1280 x 720 page.
// Text can be linked to a title field (name, score, timer...), so the controller and the HTTP API still update it.
import { cdLeft, R } from './render.js';
import { clamp, mk, pad, uid } from './util.js';

export const DW = 1280, DH = 720;
export const FONTS = {
  cond: ['Barlow Condensed', '"Barlow Condensed","Arial Narrow",sans-serif'],
  sans: ['Barlow', '"Barlow",system-ui,sans-serif'],
  mono: ['Share Tech Mono', '"Share Tech Mono",ui-monospace,monospace'],
  arial: ['Arial', 'Arial,Helvetica,sans-serif'],
  impact: ['Impact', 'Impact,"Arial Black",sans-serif'],
  serif: ['Georgia', 'Georgia,"Times New Roman",serif'],
  hand: ['Segoe Print', '"Segoe Print","Comic Sans MS",cursive']
};
// fields that hold editable text, then values worked out while drawing
export const FIELDS = { name: 'Name', title: 'Title', headline: 'Headline', sub: 'Subtext', label: 'Label', text: 'Ticker text',
  teamA: 'Team A', teamB: 'Team B', scoreA: 'Score A', scoreB: 'Score B', period: 'Period', cdLabel: 'Timer label' };
export const AUTO = { timer: 'Countdown timer', periodtimer: 'Period, or timer while it runs', clock: 'Time of day', date: 'Date' };
export const ITEM_TYPES = { text: 'Text', rect: 'Box', ellipse: 'Circle', image: 'Image', ticker: 'Ticker' };

// Reserved places for pictures. They show a labelled frame while working and nothing on air until a picture is chosen.
export const PLACES = {
  logo: ['Logo', { x: 1080, y: 40, w: 160, h: 90 }],
  thumb: ['Thumbnail', { x: 400, y: 225, w: 480, h: 270, fitMode: 'cover', r: 10 }],
  photo: ['Photo', { x: 540, y: 240, w: 200, h: 200, fitMode: 'cover', r: 100 }],
  sponsor: ['Sponsor', { x: 520, y: 600, w: 240, h: 80 }],
  qr: ['QR code', { x: 1040, y: 480, w: 180, h: 180 }],
  banner: ['Banner', { x: 160, y: 580, w: 960, h: 110, fitMode: 'cover' }],
  product: ['Product', { x: 860, y: 180, w: 320, h: 320 }],
  back: ['Background', { x: 0, y: 0, w: DW, h: 720, fitMode: 'cover' }]
};
export const newPlace = (ph, p = {}) => newItem('image', { name: PLACES[ph][0], ph, ...PLACES[ph][1], ...p });
export const pictures = T => (T.template === 'canvas' ? T.items.filter(i => i.type === 'image') : []);

export function newItem(type, p = {}) {
  const base = { id: uid(), type, name: '', x: 440, y: 280, w: 400, h: 160, rot: 0, o: 1, hide: false, lock: false, showIf: '' };
  if (type === 'text' || type === 'ticker') Object.assign(base, { text: 'Text', bind: '', font: 'cond', size: 60, weight: 600, italic: false, upper: false, align: 'left', valign: 'middle', mode: 'wrap', color: '#ffffff', ls: 0, lh: 1.15, stroke: '', sw: 4, shadow: false, h: 76 });
  if (type === 'ticker') Object.assign(base, { font: 'sans', size: 30, weight: 500, speed: 120, x: 0, y: 612, w: DW, h: 62 });
  if (type === 'rect' || type === 'ellipse') Object.assign(base, { fill: '#0e1012', stroke: '', sw: 4, r: 0, shadow: false, prog: false, fit: null });
  if (type === 'ellipse') Object.assign(base, { x: 540, y: 260, w: 200, h: 200 });
  if (type === 'image') Object.assign(base, { url: '', srcName: '', fitMode: 'contain', r: 0, shadow: false });
  return Object.assign(base, p);
}

/* ---------- live parts: countdowns and tickers, in ready-made templates and in free designs ---------- */
// A countdown uses the title's own time (T.cd) unless the piece has its own (it.cd). A ticker that shows the title's
// ticker text shares its speed and pause (T.tk); one with fixed text has its own (it.tk).
export const cdOf = (it, T) => (it && it.cd) || T.cd;
const isTimer = i => i.bind === 'timer' || i.bind === 'periodtimer';
const tickHolder = (it, T) => (it.bind === 'text' ? T : it);
export function tickerPx(h, t = Date.now()) { const v = h.speed || 120, k = h.tk; return !k ? t / 1000 * v : k.px + (k.run ? (t - k.t0) / 1000 * v : 0); }
export const tickerOn = h => !h.tk || h.tk.run;
export function tickerRun(h, on) { const t = Date.now(); h.tk = { run: on, px: tickerPx(h, t), t0: t }; }
export function liveParts(T) {
  const out = [];
  if (T.template === 'countdown' || T.template === 'score') out.push({ kind: 'timer', key: 'main', name: 'Countdown', cd: T.cd });
  else if (T.template === 'ticker') out.push({ kind: 'ticker', key: 'ticker', name: 'Ticker', h: T });
  else if (T.template === 'canvas') for (const it of T.items) {
    if (it.hide) continue;
    if (it.type === 'text' && isTimer(it)) { const key = it.cd ? it.id : 'main'; if (!out.some(p => p.key === key)) out.push({ kind: 'timer', key, name: it.name || 'Timer', cd: cdOf(it, T) }); }
    if (it.type === 'ticker') { const h = tickHolder(it, T), key = h === T ? 'ticker' : it.id; if (!out.some(p => p.key === key)) out.push({ kind: 'ticker', key, name: it.name || 'Ticker', h }); }
  }
  return out;
}
export function cdRun(c, on) {
  const left = cdLeft({ cd: c });
  if (on === c.run && (!on || left > 0)) return;
  c.left = on && left <= 0 ? c.dur : left; c.run = on; c.t0 = Date.now(); // starting again after zero starts from the full time
}
export function cdReset(c) { c.run = false; c.left = c.dur; }
export function cdSet(c, sec) { c.dur = Math.max(1, sec); if (!c.run) c.left = c.dur; }
// "5:00", "1:30:00" or "90" as seconds; 0 if it is not a time
export function parseTime(s) { const p = String(s).trim().split(':'); return p.length <= 3 && p.every(x => /^\d+$/.test(x)) ? p.reduce((a, b) => a * 60 + +b, 0) : 0; }

const timerUsed = T => T.cd.run || T.cd.left !== T.cd.dur;
function fmtCd(sec) { sec = Math.ceil(sec); const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60; return (h ? h + ':' + pad(m) : pad(m)) + ':' + pad(s); }
export function itemText(it, T, t = Date.now()) {
  let s;
  switch (it.bind) {
    case '': case undefined: case null: s = it.text; break;
    case 'timer': s = fmtCd(cdLeft({ cd: cdOf(it, T) })); break;
    case 'periodtimer': { const o = { cd: cdOf(it, T) }; s = timerUsed(o) ? fmtCd(cdLeft(o)) : T.period; break; }
    case 'clock': { const d = new Date(t), h12 = it.fmt === '12'; s = `${h12 ? d.getHours() % 12 || 12 : pad(d.getHours())}:${pad(d.getMinutes())}${it.fmt === 'hms' || !it.fmt ? ':' + pad(d.getSeconds()) : ''}${h12 ? (d.getHours() < 12 ? ' AM' : ' PM') : ''}`; break; }
    case 'date': s = new Date(t).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }); break;
    default: s = T[it.bind];
  }
  s = String(s ?? '');
  return it.upper ? s.toUpperCase() : s;
}
// "$accent" means the title's own accent colour, so changing that still changes the design
export const colorOf = (c, T) => (c && c[0] === '$' ? T[c.slice(1)] || '#ffffff' : c);

const mctx = mk(2, 2).getContext('2d');
const fontOf = (it, size = it.size) => `${it.italic ? 'italic ' : ''}${it.weight || 500} ${size}px ${(FONTS[it.font] || FONTS.sans)[1]}`;
export function textWidth(it, T, size = it.size) { mctx.font = fontOf(it, size); mctx.letterSpacing = (it.ls || 0) + 'px'; return mctx.measureText(itemText(it, T)).width; }
function textLines(it, txt) {
  mctx.font = fontOf(it); mctx.letterSpacing = (it.ls || 0) + 'px';
  if (it.mode !== 'wrap') return txt.split('\n');
  const out = [];
  for (const para of txt.split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      const next = line ? line + ' ' + word : word;
      if (line && mctx.measureText(next).width > it.w + 0.5) { out.push(line); line = word; } else line = next;
    }
    out.push(line);
  }
  return out;
}
// where an item really is: panels can stretch to fit the text they sit behind
export function boxOf(it, T) {
  const b = { x: it.x, y: it.y, w: it.w, h: it.h, rot: it.rot || 0 };
  if (it.fit && T.items) {
    const tw = Math.max(0, ...it.fit.ids.map(id => { const q = T.items.find(i => i.id === id); return q && !q.hide ? textWidth(q, T) : 0; }));
    b.w = Math.min(it.fit.max || DW, tw + it.fit.pad);
    if (it.fit.center) b.x = it.x + it.w / 2 - b.w / 2;
  }
  return b;
}

/* ---------- images ---------- */
const imgs = new Map();
function image(url) {
  let im = imgs.get(url);
  if (!im) { im = new Image(); im.src = url; imgs.set(url, im); }
  return im.complete && im.naturalWidth ? im : null;
}

/* ---------- drawing ---------- */
function shapePath(ctx, it, b) {
  ctx.beginPath();
  if (it.type === 'ellipse') ctx.ellipse(b.x + b.w / 2, b.y + b.h / 2, Math.abs(b.w / 2), Math.abs(b.h / 2), 0, 0, Math.PI * 2);
  else if (it.r) ctx.roundRect(b.x, b.y, b.w, b.h, Math.min(it.r, b.w / 2, b.h / 2));
  else ctx.rect(b.x, b.y, b.w, b.h);
}
function shadow(ctx, on) {
  if (!on) { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0; return; }
  const k = ctx.getTransform().a; // shadows ignore the canvas scale
  ctx.shadowColor = 'rgba(0,0,0,.65)'; ctx.shadowBlur = 14 * k; ctx.shadowOffsetY = 4 * k;
}
function drawText(ctx, it, T, t) {
  const txt = itemText(it, T, t);
  if (!txt) return;
  let size = it.size;
  const lines = textLines(it, txt);
  if (it.mode === 'shrink') { mctx.font = fontOf(it); const mw = Math.max(1, ...lines.map(l => mctx.measureText(l).width)); size = Math.max(6, Math.min(size, size * it.w / mw)); }
  const lh = size * (it.lh || 1.15), total = lh * lines.length;
  let y = it.y + lh / 2 + (it.valign === 'top' ? 0 : it.valign === 'bottom' ? it.h - total : (it.h - total) / 2);
  ctx.font = fontOf(it, size); ctx.letterSpacing = (it.ls || 0) + 'px';
  ctx.textBaseline = 'middle'; ctx.textAlign = it.align || 'left';
  const x = it.align === 'center' ? it.x + it.w / 2 : it.align === 'right' ? it.x + it.w : it.x;
  let col = colorOf(it.color, T);
  if (it.flash && cdOf(it, T).run && cdLeft({ cd: cdOf(it, T) }) <= 10 && Math.floor(t / 500) % 2) col = colorOf(it.flash, T);
  for (const l of lines) {
    shadow(ctx, it.shadow);
    if (it.stroke) { ctx.strokeStyle = colorOf(it.stroke, T); ctx.lineWidth = (it.sw || 4) * 2; ctx.lineJoin = 'round'; ctx.strokeText(l, x, y); shadow(ctx, false); }
    ctx.fillStyle = col; ctx.fillText(l, x, y);
    y += lh;
  }
  ctx.letterSpacing = '0px';
}
function drawTicker(ctx, it, T, t) {
  const txt = (itemText(it, T, t) || ' ') + '        •        ';
  ctx.beginPath(); ctx.rect(it.x, it.y, it.w, it.h); ctx.clip();
  ctx.font = fontOf(it); ctx.letterSpacing = (it.ls || 0) + 'px'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  ctx.fillStyle = colorOf(it.color, T);
  const tw = Math.max(1, ctx.measureText(txt).width), off = tickerPx(tickHolder(it, T), t) % tw;
  for (let x = it.x + 20 - off; x < it.x + it.w; x += tw) ctx.fillText(txt, x, it.y + it.h / 2 + 1);
  ctx.letterSpacing = '0px';
}
function drawPlace(ctx, it) {
  const { x, y, w, h } = it, cx = x + w / 2, label = it.url ? 'Loading' : it.name || 'Picture', m = Math.min(w, h);
  ctx.save();
  shapePath(ctx, { type: 'rect', r: it.r }, it); ctx.fillStyle = 'rgba(38,48,57,.88)'; ctx.fill(); ctx.clip();
  ctx.strokeStyle = '#8fa1b0'; ctx.lineWidth = 4; ctx.setLineDash([12, 8]); shapePath(ctx, { type: 'rect', r: it.r }, it); ctx.stroke(); ctx.setLineDash([]);
  // icon and name, stacked, or side by side in a wide frame
  let fs = clamp(m * .17, 13, 34); ctx.font = `600 ${fs}px ${FONTS.cond[1]}`;
  const wide = w > h * 3, room = wide ? w - h * .9 : w * (it.r > m * .4 ? .72 : .88), tw = ctx.measureText(label).width;
  if (tw > room) { fs *= room / tw; ctx.font = `600 ${fs}px ${FONTS.cond[1]}`; }
  const s = Math.min(m * (wide ? .5 : .36), 110), lw = Math.min(tw, room), gap = s * .22;
  if (it.ph === 'back') { // named in its corner, clear of what is in front of it
    ctx.font = `600 24px ${FONTS.cond[1]}`; ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillStyle = '#e6ebef'; ctx.fillText(label, x + 24, y + 22); ctx.restore(); return;
  }
  const ix = wide ? cx - (s + gap + lw) / 2 : cx - s / 2, iy = wide ? y + h / 2 - s / 2 : y + h / 2 - (s + gap + fs) / 2;
  ctx.fillStyle = '#e6ebef'; ctx.textBaseline = 'middle'; ctx.textAlign = wide ? 'left' : 'center';
  ctx.fillText(label, wide ? ix + s + gap : cx, wide ? y + h / 2 + 1 : iy + s + gap + fs / 2);
  ctx.translate(ix, iy); ctx.scale(s / 24, s / 24); ctx.lineWidth = 1.8; ctx.lineJoin = ctx.lineCap = 'round'; ctx.strokeStyle = '#ffb454';
  ctx.stroke(ICONS[it.ph] || ICONS.back);
  ctx.restore();
}
const ICONS = Object.fromEntries(Object.entries({
  logo: 'M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1L3.200 9.400l6.1-.8z',
  thumb: 'M3 5h18v14H3zM10 9l5 3-5 3z',
  photo: 'M12 4a4 4 0 1 0 .01 0M4 21c0-4.500 3.500-7 8-7s8 2.500 8 7',
  sponsor: 'M4 4h9l7 8-8 8-8-8zM8 8h.01',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2M20 14v2h-2M14 20h2M18 20h2',
  banner: 'M2 7h20v10H2zM6 12h12',
  product: 'M12 3l8 4.500v9L12 21l-8-4.500v-9zM4 7.500l8 4.500 8-4.500M12 12v9',
  back: 'M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 5M16 9h.01'
}).map(([k, v]) => [k, new Path2D(v)]));
function drawImageItem(ctx, it) {
  const im = it.url && image(it.url);
  if (!im) {
    if (!R.ui) return;
    drawPlace(ctx, it); return;
  }
  const r = im.naturalWidth / im.naturalHeight, q = it.w / it.h;
  let dw = it.w, dh = it.h;
  if (it.fitMode !== 'stretch') { if ((it.fitMode === 'cover') === (r > q)) dw = it.h * r; else dh = it.w / r; }
  if (it.fitMode === 'cover' || it.r) { shapePath(ctx, { type: 'rect', r: it.r }, it); ctx.clip(); }
  shadow(ctx, it.shadow);
  ctx.drawImage(im, it.x + (it.w - dw) / 2, it.y + (it.h - dh) / 2, dw, dh);
}
function drawItem(ctx, it, T, t) {
  const b = boxOf(it, T);
  ctx.save();
  ctx.globalAlpha *= it.o == null ? 1 : it.o;
  if (b.rot) { ctx.translate(b.x + b.w / 2, b.y + b.h / 2); ctx.rotate(b.rot * Math.PI / 180); ctx.translate(-b.x - b.w / 2, -b.y - b.h / 2); }
  if (it.type === 'text') drawText(ctx, it, T, t);
  else if (it.type === 'ticker') drawTicker(ctx, it, T, t);
  else if (it.type === 'image') drawImageItem(ctx, it);
  else {
    if (it.prog) { const cd = cdOf(T.items.find(i => !i.hide && isTimer(i)), T); b.w *= cd.dur ? Math.min(1, cdLeft({ cd }) / cd.dur) : 0; }
    shapePath(ctx, it, b);
    if (it.fill) { shadow(ctx, it.shadow); ctx.fillStyle = colorOf(it.fill, T); ctx.fill(); shadow(ctx, false); }
    if (it.stroke) { ctx.strokeStyle = colorOf(it.stroke, T); ctx.lineWidth = it.sw || 4; ctx.stroke(); }
  }
  ctx.restore();
}
export function drawDesign(ctx, T, w, h, t) {
  const s = Math.min(w / DW, h / DH);
  ctx.save(); ctx.translate((w - DW * s) / 2, (h - DH * s) / 2); ctx.scale(s, s);
  for (const it of T.items) if (!it.hide && !(it.showIf === 'timer' && !timerUsed(T))) drawItem(ctx, it, T, t);
  ctx.restore();
}

/* ---------- what a title contains, for tiles and the controller ---------- */
export function titleParts(T) {
  const live = k => liveParts(T).filter(p => p.kind === k).map(p => [p.key, p.name]), timers = live('timer'), tickers = live('ticker');
  if (T.template !== 'canvas') return { score: T.template === 'score', timers, tickers, fields: null };
  const used = new Set(T.items.filter(i => !i.hide).map(i => i.bind).filter(Boolean));
  if (used.has('periodtimer')) used.add('period');
  return {
    score: used.has('scoreA') || used.has('scoreB'), timers, tickers,
    fields: Object.keys(FIELDS).filter(k => used.has(k) && !k.startsWith('score')).map(k => [k, FIELDS[k]])
      .concat(T.items.filter(i => i.type === 'ticker' && !i.bind && !i.hide).map(i => [i.id, i.name || 'Ticker', 'area']))
  };
}

/* ---------- ready-made templates as editable pieces ---------- */
export function fromTemplate(T) {
  const tx = (name, p) => newItem('text', Object.assign({ name, mode: 'line' }, p));
  const bx = (name, p) => newItem('rect', Object.assign({ name }, p));
  switch (T.template) {
    case 'lower': {
      const n = tx('Name', { bind: 'name', x: 110, y: 533, w: 520, h: 54, size: 46 });
      const s = tx('Title', { bind: 'title', x: 110, y: 590, w: 520, h: 36, size: 28, font: 'sans', weight: 500, color: '#d2d6da' });
      const h = T.title ? 118 : 76;
      return [bx('Panel', { x: 72, y: 520, w: 480, h, o: .88, fit: { ids: [n.id, s.id], pad: 76 } }), bx('Accent bar', { x: 72, y: 520, w: 12, h, fill: '$accent' }), n, s];
    }
    case 'ticker': {
      const y = DH - 62 - 46, l = tx('Label', { bind: 'label', x: 22, y, w: 160, h: 62, size: 30, weight: 700 });
      const out = [bx('Panel', { x: 0, y, w: DW, h: 62, fill: '#0a0c0e', o: .92 }), newItem('ticker', { name: 'Ticker', bind: 'text', y, color: '#f2f4f6' })];
      if (T.label) out.push(bx('Label box', { x: 0, y, w: 100, h: 62, fill: '$accent', fit: { ids: [l.id], pad: 44 } }), l);
      return out;
    }
    case 'score': {
      const y = 40, h = 52, out = [bx('Panel', { x: 48, y, w: 562, h, fill: '#0c0e10', o: .92 })];
      let x = 48;
      for (const k of ['A', 'B']) {
        out.push(bx('Colour ' + k, { x, y, w: 10, h, fill: '$color' + k }),
          tx('Team ' + k, { bind: 'team' + k, x: x + 24, y, w: 130, h, size: 32, mode: 'shrink' }),
          bx('Score box ' + k, { x: x + 160, y, w: 66, h, fill: '#ffffff', o: .1 }),
          tx('Score ' + k, { bind: 'score' + k, x: x + 160, y, w: 66, h, size: 36, font: 'mono', weight: 400, align: 'center' }));
        x += 226;
      }
      out.push(bx('Period box', { x, y, w: 110, h, fill: '$accent' }), tx('Period / timer', { bind: 'periodtimer', x, y, w: 110, h, size: 28, weight: 700, align: 'center' }),
        bx('Small box', { x, y: y + h, w: 110, h: 30, fill: '#0c0e10', o: .92, showIf: 'timer' }), tx('Period below', { bind: 'period', x, y: y + h, w: 110, h: 30, size: 20, align: 'center', color: '#d2d6da', showIf: 'timer' }));
      return out;
    }
    case 'countdown': {
      const out = T.bg ? [] : [bx('Panel', { x: 310, y: 210, w: 660, h: 300, fill: '#0a0c0e', o: .78 })];
      out.push(tx('Label', { bind: 'cdLabel', x: 310, y: 252, w: 660, h: 52, size: 40, align: 'center', upper: true, color: '#d2d6da' }),
        tx('Timer', { bind: 'timer', x: 310, y: 305, w: 660, h: 170, size: 150, font: 'mono', weight: 400, align: 'center', flash: '$accent' }),
        bx('Progress bar', { x: 310, y: 500, w: 660, h: 10, fill: '$accent', prog: true }));
      return out;
    }
    case 'headline': {
      const h = T.sub ? 230 : 160, y = (DH - h) / 2;
      const a = tx('Headline', { bind: 'headline', x: 100, y: 360 - (T.sub ? 30 : 0) - 50, w: 1080, h: 100, size: 86, weight: 700, align: 'center' });
      const b = tx('Subtext', { bind: 'sub', x: 100, y: 400, w: 1080, h: 44, size: 34, font: 'sans', weight: 500, align: 'center', color: '#d2d6da' });
      const fit = () => ({ ids: [a.id, b.id], pad: 120, center: true, max: 1200 });
      const out = T.bg ? [] : [bx('Panel', { x: 240, y, w: 800, h, fill: '#0a0c0e', o: .82, fit: fit() })];
      return out.concat([bx('Accent bar', { x: 240, y, w: 800, h: 8, fill: '$accent', fit: fit() }), a, b]);
    }
  }
  return [];
}
