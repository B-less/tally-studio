// Virtual sets in layers (background, screens, presenter, desk) with camera shots, read from the vMix virtual set format:
// a folder with config.xml and pictures. The folders are copied into the data folder of this computer and never leave it.
import { S, newInput, getInput } from './state.js';
import { clamp } from './util.js';

const SHOT_MS = 900;
const ease = k => k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
const clean = n => n.split(/[\\/]/).pop().replace(/[^\w.\- ()]/g, '_').replace(/^\.+/, '').slice(0, 120); // as the server names files
export const setName = dir => dir.replace(/^\d+ /, '').replace(/^virtualstudiosets\.com[ _]*/i, 'Studio ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim();
export const shotName = n => ({ 'close up': 'Close-up', 'medium shot': 'Medium' }[n.toLowerCase()] || n);

/* ---------- reading a set ---------- */
// layers meant for a camera or a video. Other changeable layers (a skyline, a backdrop, a desk) keep their own picture until one is chosen
const HOLDER = /talent|spare|overlay|^layer|^box|^camera|^screens?$|^screen ?\w{1,2}$|^(top|bottom)?(left|right)$|^(front|back)$/i;
export async function listSets() { const r = await fetch('/api/sets'); if (!r.ok) throw new Error('The sets could not be read.'); return r.json(); }
export async function readSet({ dir, files }) {
  const url = n => { const f = n && files.find(x => x.toLowerCase() === clean(n).toLowerCase()); return f ? `/mysets/${encodeURIComponent(dir)}/${encodeURIComponent(f)}` : ''; };
  const r = await fetch(url('config.xml')); if (!r.ok) throw new Error('This set has no config.xml.');
  const x = new DOMParser().parseFromString((await r.text()).replace(/^\uFEFF/, ''), 'text/xml');
  if (x.querySelector('parsererror') || !x.querySelector('virtualSet')) throw new Error('This set\'s config.xml can\'t be read.');
  const num = (e, k, d) => { const v = parseFloat(e.getAttribute(k)); return Number.isFinite(v) ? v : d; };
  const place = e => { const z = num(e, 'zoom', 1); return { x: num(e, 'x', 0), y: num(e, 'y', 0), zx: num(e, 'zoomX', z), zy: num(e, 'zoomY', z) }; };
  const layers = [...x.querySelectorAll('virtualSet > input')].slice(0, 20).map(e => {
    const name = (e.getAttribute('name') || 'Layer').replace(/^\(?\s*\d+\.\s*/, '').replace(/^[-(\s]+|[-)\s]+$/g, ''), dyn = /^true$/i.test(e.getAttribute('dynamic') || ''), c = (e.getAttribute('cropping') || '').split(',').map(Number);
    const p = place(e);
    return { name: name.slice(0, 24), src: url(e.textContent.trim()), uv: url(e.getAttribute('uvmap')), dyn, holder: dyn && HOLDER.test(name), input: null, ...p, o: p, crop: c.length === 4 && c.every(Number.isFinite) ? c : null };
  });
  const shots = [...x.querySelectorAll('virtualSet > zoom')].slice(0, 8).map((e, k) => ({ name: (e.getAttribute('name') || `Shot ${k + 1}`).slice(0, 24), ...place(e) }));
  if (!layers.length) throw new Error('This set has no layers.');
  if (!shots.length) shots.push({ name: 'Full', x: 0, y: 0, zx: 1, zy: 1 });
  return { dir, layers, shots, shot: Math.max(0, shots.findIndex(s => s.zx === 1 && s.zy === 1 && !s.x && !s.y)) };
}
export async function makeSet(set, person, keyed) {
  const vs = await readSet(set), who = vs.layers.find(l => /talent/i.test(l.name)) || vs.layers.find(l => l.holder && !/overlay|spare/i.test(l.name)) || vs.layers.find(l => l.holder);
  if (person && who) { who.input = person.id; if (keyed) person.chroma.on = true; }
  return newInput('vset', { vs, name: setName(set.dir).slice(0, 24) });
}
export const setLayers = inp => (inp.vs && Array.isArray(inp.vs.layers) ? inp.vs.layers : []);

/* ---------- pictures ---------- */
const pics = new Map(); // url -> { im, wait }
function load(url, map) {
  let p = pics.get(url);
  if (!p) {
    pics.set(url, p = { im: null, wait: null });
    p.wait = fetch(url).then(r => { if (!r.ok) throw new Error(url); return r.blob(); })
      .then(b => createImageBitmap(b, map ? { premultiplyAlpha: 'none', colorSpaceConversion: 'none' } : {})).then(im => { if (pics.get(url) === p) p.im = im; else im.close(); });
  }
  return p;
}
export async function loadSet(inp) {
  if (!setLayers(inp).length) throw new Error('No set chosen');
  inp.rt.runs = null;
  const used = new Set(S.inputs.concat(inp).flatMap(i => setLayers(i).flatMap(l => [l.src, l.uv])));
  for (const [u, p] of pics) if (!used.has(u)) { pics.delete(u); if (p.im) p.im.close(); if (p.tex) gl.deleteTexture(p.tex); }
  const want = setLayers(inp).flatMap(l => [l.src && load(l.src).wait, l.uv && load(l.uv, true).wait]).filter(Boolean);
  if ((await Promise.allSettled(want)).some(r => r.status === 'rejected')) { for (const [u, p] of pics) if (!p.im) pics.delete(u); throw new Error('Pictures of this set are missing. Import it again.'); }
}

/* ---------- camera shots ---------- */
export function goShot(inp, k, cut) {
  const v = inp.vs; if (!v || !v.shots[k]) return;
  inp.rt.shot = cut ? null : { from: shotNow(inp), t0: performance.now() };
  v.shot = k;
}
function shotNow(inp) {
  const v = inp.vs, to = v.shots[v.shot] || v.shots[0], m = inp.rt.shot;
  if (!m) return to;
  const k = (performance.now() - m.t0) / SHOT_MS; if (k >= 1) { inp.rt.shot = null; return to; }
  const e = ease(k), mix = f => m.from[f] + (to[f] - m.from[f]) * e;
  return { x: mix('x'), y: mix('y'), zx: mix('zx'), zy: mix('zy') };
}

/* ---------- shaped screens: a map picture says which point of the video goes to each pixel ---------- */
let gl = null, cv = null, prog = null, smooth = null, srcTex = null, fbo = null, dead = false;
const VS = 'attribute vec2 p;uniform vec4 box;varying vec2 q;void main(){q=p;vec2 a=box.xy+p*box.zw;gl_Position=vec4(a.x*2.-1.,1.-a.y*2.,0.,1.);}';
function program(fs) {
  const pr = gl.createProgram();
  for (const [t, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, 'precision highp float;varying vec2 q;' + fs]]) { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(pr, s); }
  gl.bindAttribLocation(pr, 0, 'p'); gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
  return { pr, u: n => gl.getUniformLocation(pr, n) };
}
function texture(filter) {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter === gl.NEAREST ? gl.NEAREST : gl.LINEAR);
  return t;
}
function initGl() {
  if (gl || dead) return gl;
  try {
    cv = document.createElement('canvas'); gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false }); if (!gl) throw new Error('no WebGL');
    cv.addEventListener('webglcontextlost', e => { e.preventDefault(); gl = null; for (const p of pics.values()) p.tex = null; });
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    prog = program('uniform sampler2D map,src;void main(){vec4 m=texture2D(map,q);if(m.a<.004)discard;vec4 c=texture2D(src,m.xy/m.a);gl_FragColor=c*m.a;}');
    // The map has 256 steps, which would show as blocks on a big screen: average each point with its neighbours on the same screen
    smooth = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float') ? program('uniform sampler2D map;uniform vec2 px;void main(){vec4 c=texture2D(map,q);vec3 s=vec3(0.);for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){vec4 a=texture2D(map,q+vec2(x,y)*px),b=texture2D(map,q-vec2(x,y)*px);if(a.a>.98&&b.a>.98&&distance(a.xy,c.xy)<.06&&distance(b.xy,c.xy)<.06)s+=vec3(a.xy,1.);}vec2 v=s.z>0.?s.xy/s.z:c.xy;gl_FragColor=vec4(v*c.a,0.,c.a);}') : null;
    srcTex = texture(gl.LINEAR_MIPMAP_LINEAR); fbo = gl.createFramebuffer();
  } catch (e) { console.error('Virtual set screens:', e.message); gl = null; dead = true; }
  return gl;
}
function mapTexture(p) {
  if (p.tex) return p.tex;
  // done once, at no more than 1920 wide, so adding a set never holds up the show
  const k = Math.min(1, 1920 / p.im.width), w = Math.round(p.im.width * k), h = Math.round(p.im.height * k), raw = texture(gl.NEAREST);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, p.im);
  const out = texture(gl.LINEAR), pr = smooth;
  if (!pr) { // no float textures: use it as it is
    gl.deleteTexture(out); gl.bindTexture(gl.TEXTURE_2D, raw); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, p.im); return (p.tex = raw);
  }
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, out, 0);
  gl.viewport(0, 0, w, h); gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST); gl.useProgram(pr.pr);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, raw); gl.uniform1i(pr.u('map'), 0); gl.uniform2f(pr.u('px'), 2 / w, 2 / h);
  gl.uniform4f(pr.u('box'), 0, 1, 1, -1); // keeps the top row first
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteTexture(raw);
  return (p.tex = out);
}
// draws pic onto the shaped screen; box is where the map lies in the frame, 0 to 1
function warp(ctx, pic, map, box, x, y, w, h) {
  if (!initGl()) return false;
  const W = Math.max(2, Math.round(w)), H = Math.max(2, Math.round(h));
  if (cv.width < W || cv.height < H) { cv.width = Math.max(cv.width, W); cv.height = Math.max(cv.height, H); }
  const tex = mapTexture(map);
  gl.viewport(0, cv.height - H, W, H); gl.enable(gl.SCISSOR_TEST); gl.scissor(0, cv.height - H, W, H); gl.disable(gl.BLEND); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.useProgram(prog.pr);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, srcTex); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.BROWSER_DEFAULT_WEBGL);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pic); gl.generateMipmap(gl.TEXTURE_2D); gl.uniform1i(prog.u('src'), 1);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(prog.u('map'), 0);
  gl.uniform4f(prog.u('box'), ...box); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  ctx.drawImage(cv, 0, 0, W, H, x, y, w, h);
  return true;
}
const scratch = []; // one per depth: a set can show another set on its screen

/* ---------- drawing ---------- */
// Only cameras and videos change from frame to frame. The layers between them are drawn once per size and shot, and kept.
export function drawSet(ctx, inp, x, y, w, h, t, depth, drawSource, ui) {
  ctx.fillStyle = '#000'; ctx.fillRect(x, y, w, h);
  if (!inp.vs) return;
  const s = shotNow(inp), still = !inp.rt.shot, kept = inp.rt.runs || (inp.rt.runs = new Map()), W = Math.round(w), H = Math.round(h);
  let run = [];
  const flush = () => {
    if (!run.length) return;
    if (!still) { for (const [l, pic] of run) drawLayer(ctx, l, pic, s, x, y, w, h); run = []; return; }
    const key = JSON.stringify([W, H, s.x, s.y, s.zx, s.zy, run.map(([l]) => [l.src, l.x, l.y, l.zx, l.zy, l.op, l.flip, l.crop])]);
    let c = kept.get(key);
    if (c) kept.delete(key); // used last: kept longest
    else {
      if (kept.size >= 12) { const [k0, c0] = kept.entries().next().value; kept.delete(k0); c = c0; } else c = document.createElement('canvas');
      c.width = W; c.height = H; const cx = c.getContext('2d'); cx.imageSmoothingQuality = 'high';
      for (const [l, pic] of run) drawLayer(cx, l, pic, s, 0, 0, W, H);
    }
    kept.set(key, c); ctx.drawImage(c, x, y, w, h); run = [];
  };
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  setLayers(inp).forEach(l => {
    if (l.hide) return;
    const li = l.input && l.input !== inp.id ? getInput(l.input) : null;
    if (!li) { const pic = l.src && (!l.holder || ui) ? (pics.get(l.src) || {}).im : null; if (pic) run.push([l, pic]); return; } // stand-in pictures never go on air
    flush();
    drawLayer(ctx, l, null, s, x, y, w, h, (c, X, Y, BW, BH) => drawSource(c, li, X, Y, BW, BH, t, depth + 1), depth);
  });
  flush();
  ctx.restore();
}
function drawLayer(ctx, l, pic, s, x, y, w, h, live, depth) {
  const bw = l.zx * s.zx, bh = l.zy * s.zy, bx = 0.5 + (l.x * s.zx + s.x) / 2 - bw / 2, by = 0.5 - (l.y * s.zy + s.y) / 2 - bh / 2;
  if (bx >= 1 || by >= 1 || bx + bw <= 0 || by + bh <= 0) return;
  const X = x + bx * w, Y = y + by * h, BW = bw * w, BH = bh * h;
  if (l.uv) {
    const map = pics.get(l.uv); if (!map || !map.im) return;
    if (live) {
      const c = scratch[depth] || (scratch[depth] = document.createElement('canvas')), cw = Math.min(1280, Math.max(320, Math.round(w))), ch = Math.round(cw * S.H / S.W);
      if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }
      const cx = c.getContext('2d'); cx.clearRect(0, 0, cw, ch); live(cx, 0, 0, cw, ch); pic = c;
    }
    ctx.save(); ctx.globalAlpha *= l.op ?? 1; warp(ctx, pic, map, [bx, by, bw, bh], x, y, w, h); ctx.restore(); return;
  }
  ctx.save(); ctx.globalAlpha *= l.op ?? 1;
  if (l.crop) { const [a, b, c, e] = l.crop; ctx.beginPath(); ctx.rect(X + a * BW, Y + b * BH, (c - a) * BW, (e - b) * BH); ctx.clip(); }
  if (l.flip) { ctx.translate(2 * X + BW, 0); ctx.scale(-1, 1); }
  if (live) live(ctx, X, Y, BW, BH); else ctx.drawImage(pic, X, Y, BW, BH);
  ctx.restore();
}
/* ---------- for the canvas: where a layer is seen in the chosen shot, on a page of 1280 x 720 ---------- */
function solidPart(url) { // where a picture is not see-through: outline and a small map of it
  const p = pics.get(url); if (!p || !p.im) return null; if (p.part) return p.part;
  const w = 256, h = 144, c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(p.im, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data, on = new Uint8Array(w * h); let l = w, t = h, r = 0, b = 0;
  for (let n = 0; n < on.length; n++) if (d[n * 4 + 3] > 24) { on[n] = 1; const u = n % w, v = n / w | 0; l = Math.min(l, u); r = Math.max(r, u + 1); t = Math.min(t, v); b = Math.max(b, v + 1); }
  return (p.part = r > l ? { q: [l / w, t / h, r / w, b / h], at: (u, v) => { for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const X = Math.floor(u * w) + i, Y = Math.floor(v * h) + j; if (X >= 0 && Y >= 0 && X < w && Y < h && on[Y * w + X]) return true; } return false; } } : { q: [0, 0, 1, 1], at: () => true });
}
const shape = l => solidPart(l.uv || (l.input && getInput(l.input) ? '' : l.src));
function inner(l) { // the part of the layer that shows, 0 to 1
  const p = shape(l), a = p ? p.q : [0, 0, 1, 1], c = !l.uv && l.crop;
  const m = l.flip && !l.uv ? [1 - a[2], a[1], 1 - a[0], a[3]] : a, q = c ? [Math.max(m[0], c[0]), Math.max(m[1], c[1]), Math.min(m[2], c[2]), Math.min(m[3], c[3])] : m; return q[2] - q[0] > .01 && q[3] - q[1] > .01 ? q : [0, 0, 1, 1];
}
function frameOf(inp, l) { const s = inp.vs.shots[inp.vs.shot] || inp.vs.shots[0], w = l.zx * s.zx, h = l.zy * s.zy; return { s, w, h, x: .5 + (l.x * s.zx + s.x) / 2 - w / 2, y: .5 - (l.y * s.zy + s.y) / 2 - h / 2 }; }
export function layerBox(inp, l) { const f = frameOf(inp, l), q = inner(l); return { x: (f.x + q[0] * f.w) * 1280, y: (f.y + q[1] * f.h) * 720, w: (q[2] - q[0]) * f.w * 1280, h: (q[3] - q[1]) * f.h * 720, rot: 0 }; }
export function setLayerBox(inp, l, b) {
  const { s } = frameOf(inp, l), q = inner(l), w = b.w / 1280 / (q[2] - q[0]), h = b.h / 720 / (q[3] - q[1]), x = b.x / 1280 - q[0] * w, y = b.y / 720 - q[1] * h;
  l.zx = w / s.zx; l.zy = h / s.zy; l.x = ((x + w / 2 - .5) * 2 - s.x) / s.zx; l.y = ((.5 - y - h / 2) * 2 - s.y) / s.zy;
}
export function layerHit(inp, l, fx, fy) { const f = frameOf(inp, l), p = shape(l), u = (fx - f.x) / f.w, v = (fy - f.y) / f.h; return !p || p.at(l.flip && !l.uv ? 1 - u : u, v); }
// moves or resizes a layer from where the set's maker put it: dx, dy in frame widths and heights, size as a factor
export function shift(l) { const o = l.o || l; return { dx: (l.x - o.x) / 2, dy: (l.y - o.y) / 2, size: o.zx ? l.zx / o.zx : 1 }; }
export function setShift(l, { dx, dy, size }) { const o = l.o || (l.o = { x: l.x, y: l.y, zx: l.zx, zy: l.zy }); size = clamp(size, 0.1, 5); l.x = o.x + dx * 2; l.y = o.y + dy * 2; l.zx = o.zx * size; l.zy = o.zy * size; }

/* ---------- importing ---------- */
export async function importFolder(fileList, onProgress) {
  const all = [...fileList].filter(f => f.webkitRelativePath && /\.(xml|png|jpe?g|webp)$/i.test(f.name)), parent = f => f.webkitRelativePath.split('/').slice(0, -1).join('/');
  const dirs = new Set(all.filter(f => f.name.toLowerCase() === 'config.xml').map(parent)); let n = 0;
  if (!dirs.size) throw new Error('No virtual sets were found there. Choose the folder that holds the sets; each set is a folder with a config.xml file.');
  for (const dir of dirs) {
    onProgress(`Copying ${++n} of ${dirs.size}: ${dir.split('/').pop()}`);
    for (const f of all.filter(q => parent(q) === dir)) {
      const r = await fetch(`/api/set-file?dir=${encodeURIComponent(dir.split('/').pop())}&name=${encodeURIComponent(f.name)}`, { method: 'PUT', body: f });
      if (!r.ok) throw new Error(await r.text());
    }
  }
  return dirs.size;
}
