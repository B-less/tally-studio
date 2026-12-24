export const extraDocs = new Set(); // windows that hold a part of the studio, such as the mixer
export const $ = (s, r) => { if (r) return r.querySelector(s); let e = document.querySelector(s); if (!e) for (const d of extraDocs) if ((e = d.querySelector(s))) break; return e; };
export const $$ = (s, r) => (r ? [...r.querySelectorAll(s)] : [document, ...extraDocs].flatMap(d => [...d.querySelectorAll(s)]));
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const pad = n => String(n).padStart(2, '0');
export const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
export const uid = () => Math.random().toString(36).slice(2, 9);
export const dbToLin = db => db <= -60 ? 0 : Math.pow(10, db / 20);
export const fmtDb = v => v <= -60 ? '-inf' : (v > 0 ? '+' : '') + Number(v).toFixed(1);
export const hexToRgb = h => [1, 3, 5].map(k => parseInt(String(h).slice(k, k + 2), 16) || 0);
export const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function stamp() {
  const d = new Date();
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}
export function fmtTime(sec, forceH = false) {
  sec = Math.max(0, Math.floor(sec));
  const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60;
  return (h || forceH ? pad(h) + ':' : '') + pad(m) + ':' + pad(s);
}
let toastTimer = 0;
export function toast(msg, ms = 4200) {
  const t = document.getElementById('toast');
  if (!t) return;
  t.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.textContent = ''; }, ms);
}
export const bus = {
  h: {},
  on(e, f) { (this.h[e] || (this.h[e] = [])).push(f); },
  emit(e, ...a) { (this.h[e] || []).forEach(f => { try { f(...a); } catch (err) { console.error(err); } }); }
};
// coalesced change notification
let pending = false;
export function changed() {
  if (pending) return;
  pending = true;
  queueMicrotask(() => { pending = false; bus.emit('change'); });
}
export function friendly(e) {
  const n = e && e.name;
  if (n === 'NotAllowedError' || n === 'SecurityError') return 'Access was blocked. Allow the camera, microphone or screen in the browser\'s site settings and try again.';
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'No matching device was found. Check it\'s plugged in, then choose it again.';
  if (n === 'NotReadableError') return 'The device is busy. Close other apps using it and try again.';
  if (n === 'AbortError') return 'The request was cancelled. Try again.';
  return (e && e.message) || 'Something went wrong. Try again.';
}
export function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 15000);
}
// upload a file to the server's media (or recordings) folder; resolves to {url,name}
export function upload(file, { dir = 'media', name, onProgress } = {}) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('PUT', `/api/upload?dir=${dir}&name=${encodeURIComponent(name || file.name || 'file')}`);
    x.upload.onprogress = e => { if (onProgress && e.lengthComputable) onProgress(e.loaded / e.total); };
    x.onload = () => {
      if (x.status >= 200 && x.status < 300) { try { resolve(JSON.parse(x.responseText)); } catch (e) { reject(new Error('Upload failed')); } }
      else reject(new Error(x.responseText || 'Upload failed'));
    };
    x.onerror = () => reject(new Error('Upload failed. Is the Tally Studio server running?'));
    x.send(file);
  });
}
