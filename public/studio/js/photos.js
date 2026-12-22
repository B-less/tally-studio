// Photo slideshow inputs: pictures one after another, with a crossfade and an optional slow zoom.
import { S } from './state.js';
import { changed, clamp } from './util.js';

const cache = new Map(); // url -> image
function img(url) {
  let i = cache.get(url);
  if (!i) { i = new Image(); i.src = url; i.onload = () => changed(); i.onerror = () => { i._bad = true; changed(); }; cache.set(url, i); if (cache.size > 40) for (const k of cache.keys()) { if (!used().has(k)) { cache.delete(k); break; } } }
  return i;
}
const used = () => new Set(S.inputs.filter(i => i.type === 'photos').flatMap(i => { const L = i.show.items, n = L.length; return n ? [L[i.show.index % n], L[(i.show.index + 1) % n]].filter(Boolean).map(x => x.url) : []; }));
const ok = i => i && i.complete && i.naturalWidth;

export function photosGo(inp, index) {
  const s = inp.show, n = s.items.length; if (!n) return;
  const rt = inp.rt; rt.prevShow = ok(rt.el) ? { el: rt.el, from: rt.showT || 0 } : null;
  s.index = ((index % n) + n) % n; rt.showT = performance.now(); rt.hold = 0; changed();
}
export const photosNext = (inp, d = 1) => photosGo(inp, inp.show.index + d);
export function photosTick() {
  for (const inp of S.inputs) {
    if (inp.type !== 'photos') continue;
    const s = inp.show, rt = inp.rt, n = s.items.length, now = performance.now();
    if (!n) { rt.el = null; if (rt.status !== 'No photos yet') { rt.status = 'No photos yet'; changed(); } continue; }
    if (s.index >= n) s.index = 0;
    const el = img(s.items[s.index].url); if (n > 1) img(s.items[(s.index + 1) % n].url);
    const st = el._bad ? 'This photo could not be opened' : ''; if (st !== rt.status) { rt.status = st; changed(); }
    if (ok(el) && rt.el !== el) { rt.el = el; rt.showT = now; }
    if (!rt.showT) rt.showT = now;
    if (!s.play) { rt.showT += now - (rt.lastTick || now); if (rt.prevShow) rt.prevShow = null; }
    rt.lastTick = now;
    const last = s.index === n - 1 && !s.loop;
    if (n > 1 && s.play && !last && (ok(el) || el._bad) && now - rt.showT >= clamp(s.every, 1, 600) * 1000) photosGo(inp, s.index + 1);
  }
}
// draws with drawMedia, passed in by the renderer
export function drawPhotos(ctx, inp, x, y, w, h, drawMedia) {
  const s = inp.show, rt = inp.rt, el = rt.el; if (!ok(el)) return false;
  const now = performance.now(), fade = clamp(s.fade, 0, 5) * 1000, k = rt.prevShow && fade ? clamp((now - rt.showT) / fade, 0, 1) : 1;
  if (k >= 1) rt.prevShow = null;
  const one = (im, a, age, alt) => {
    ctx.save(); ctx.globalAlpha *= a; ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    if (s.motion) { const p = clamp(age / (s.every * 1000 + fade), 0, 1), z = 1 + 0.09 * (alt ? 1 - p : p); ctx.translate(x + w / 2, y + h / 2); ctx.scale(z, z); ctx.translate(-x - w / 2, -y - h / 2); }
    drawMedia(ctx, im, im.naturalWidth, im.naturalHeight, x, y, w, h, s.fit, inp); ctx.restore();
  };
  ctx.fillStyle = inp.bg || '#000'; ctx.fillRect(x, y, w, h);
  if (rt.prevShow) one(rt.prevShow.el, s.fit === 'cover' ? 1 : 1 - k, now - rt.prevShow.from, (s.index + 1) % 2);
  one(el, k, now - rt.showT, s.index % 2);
  return true;
}
