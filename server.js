#!/usr/bin/env node
/*
  Tally Studio server: zero dependencies.
  - serves the studio, remote controller, guest and output pages
  - WebSocket hub that relays commands, state, tally and WebRTC signalling
  - HTTP function API:  /api/?Function=Cut   /api/?Function=Preview&Input=2
  - streams program to RTMP/SRT through FFmpeg, records program to disk
*/
'use strict';
const http = require('http');
const https = require('https');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const { spawn, spawnSync } = require('child_process');
const dgram = require('dgram');
const { Readable, Transform, pipeline } = require('stream');
const INSTANCE = crypto.randomBytes(5).toString('hex');

// Built as a single .exe (Node single executable): the web pages are packed inside it,
// and settings, recordings and projects live in the folder next to the .exe.
let SEA = null;
try { const s = require('node:sea'); if (s.isSea()) SEA = s; } catch { }
const ASSETS = SEA ? new Set(SEA.getAssetKeys()) : null;
const asset = key => (ASSETS && ASSETS.has(key) ? Buffer.from(SEA.getRawAsset(key)) : null);
function openBrowser(url) {
  try { spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); } catch { }
}
// Inside the desktop app (Electron), the app owns the window: no console, no browser, and errors go to the app.
const EMBED = process.env.TALLY_EMBED === '1';
const events = new (require('events'))();
function fatal(msg) {
  console.log(msg);
  if (EMBED) { events.emit('fatal', String(msg).trim()); return; }
  if (SEA && process.stdin.isTTY) { console.log('  Press Enter to close this window.'); process.stdin.resume(); process.stdin.once('data', () => process.exit(1)); }
  else process.exit(1);
}
const ROOT = SEA ? path.dirname(process.execPath) : __dirname;
// where settings, media, recordings and projects go: the desktop app passes C:\Users\<you>\Tally Studio
const DATA = process.env.TALLY_DATA || ROOT;
if (!EMBED) process.title = 'Tally Studio';
const DIRS = {
  pub: path.join(ROOT, 'public'),
  data: DATA,
  media: path.join(DATA, 'media'),
  rec: path.join(DATA, 'recordings'),
  proj: path.join(DATA, 'projects'),
  certs: path.join(DATA, 'certs'),
  replays: path.join(DATA, 'replays'),
  sets: path.join(DATA, 'sets'), titles: path.join(DATA, 'titles')
};
for (const k of ['media', 'rec', 'proj', 'certs', 'replays', 'sets', 'titles']) fs.mkdirSync(DIRS[k], { recursive: true });

function readJson(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } }
const CFG_DEFAULTS = {
  engine: true, name: '', port: 8088, httpsPort: 8443, host: '0.0.0.0', discoveryPort: 8089, pin: '',
  ffmpeg: 'ffmpeg', openssl: '', remux: true, iceServers: [], openBrowser: true
};
const cfgFile = path.join(DATA, 'config.json');
if ((SEA || EMBED) && !fs.existsSync(cfgFile)) { try { fs.writeFileSync(cfgFile, JSON.stringify(CFG_DEFAULTS, null, 2)); } catch { } }
const cfg = Object.assign({}, CFG_DEFAULTS, readJson(cfgFile) || {});

function lanIps() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) {
    if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  }
  return out;
}
const pad = n => String(n).padStart(2, '0');
function stamp() { const d = new Date(); return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`; }
const clampInt = (v, a, b, d) => { v = parseInt(v, 10); return Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : d; };

/* ---------------- FFmpeg ---------------- */
// The desktop app brings its own FFmpeg. A path set in config.json comes first, then the bundled one, then PATH.
const FF = (() => {
  const own = cfg.ffmpeg && cfg.ffmpeg !== 'ffmpeg' ? cfg.ffmpeg : '';
  const bundled = [process.resourcesPath && path.join(process.resourcesPath, 'ffmpeg', 'ffmpeg.exe'), path.join(ROOT, 'vendor', 'ffmpeg', 'ffmpeg.exe')].filter(f => f && fs.existsSync(f));
  for (const bin of [own, ...bundled, 'ffmpeg'].filter(Boolean)) {
    try {
      const r = spawnSync(bin, ['-hide_banner', '-version'], { encoding: 'utf8', timeout: 20000, windowsHide: true });
      if (r.status === 0) return { ok: true, bin, bundled: bundled.includes(bin), version: (r.stdout.split('\n')[0] || '').trim() };
    } catch { /* try the next one */ }
  }
  return { ok: false, bin: 'ffmpeg', bundled: false, version: '' };
})();

/* ---------------- HTTPS certificate (needed for guest cameras on other devices) ---------------- */
function ensureCert() {
  const key = path.join(DIRS.certs, 'key.pem'), crt = path.join(DIRS.certs, 'cert.pem');
  if (fs.existsSync(key) && fs.existsSync(crt)) return { key: fs.readFileSync(key), cert: fs.readFileSync(crt) };
  const bins = [cfg.openssl, 'openssl', 'C:\\Program Files\\Git\\mingw64\\bin\\openssl.exe', 'C:\\Program Files\\Git\\usr\\bin\\openssl.exe'].filter(Boolean);
  const san = ['DNS:localhost', 'IP:127.0.0.1', ...lanIps().map(ip => 'IP:' + ip)].join(',');
  for (const bin of bins) {
    try {
      const r = spawnSync(bin, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '825',
        '-keyout', key, '-out', crt, '-subj', '/CN=Tally Studio', '-addext', 'subjectAltName=' + san],
      { encoding: 'utf8', timeout: 60000, windowsHide: true });
      if (r.status === 0 && fs.existsSync(crt)) return { key: fs.readFileSync(key), cert: fs.readFileSync(crt) };
    } catch { /* try next */ }
  }
  return null;
}

/* ---------------- static files ---------------- */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.bmp': 'image/bmp',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.mkv': 'video/x-matroska',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac'
};
function safeJoin(base, rel) {
  const p = path.normalize(path.join(base, rel));
  if (p !== base && !p.startsWith(base + path.sep)) return null;
  return p;
}
function send(res, code, body, type = 'text/plain; charset=utf-8', extra = {}) {
  res.writeHead(code, Object.assign({ 'Content-Type': type, 'Cache-Control': 'no-store' }, extra));
  res.end(body);
}
const sendJson = (res, obj, code = 200) => send(res, code, JSON.stringify(obj), 'application/json; charset=utf-8', { 'Access-Control-Allow-Origin': '*' });
async function sendFile(req, res, file) {
  let st;
  try { st = await fsp.stat(file); } catch { return send(res, 404, 'Not found'); }
  if (st.isDirectory()) return sendFile(req, res, path.join(file, 'index.html'));
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const size = st.size;
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' };
  const range = req.headers.range;
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    if (m) {
      let s, e;
      if (m[1] === '') { s = Math.max(0, size - Number(m[2])); e = size - 1; }
      else { s = Number(m[1]); e = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1); }
      if (!(s <= e) || s >= size) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
      res.writeHead(206, Object.assign(headers, { 'Content-Range': `bytes ${s}-${e}/${size}`, 'Content-Length': e - s + 1 }));
      if (req.method === 'HEAD') return res.end();
      return fs.createReadStream(file, { start: s, end: e }).pipe(res);
    }
  }
  res.writeHead(200, Object.assign(headers, { 'Content-Length': size }));
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}
function readBody(req, limit = 5 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0;
    req.on('data', c => { n += c.length; if (n > limit) { reject(new Error('Too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
function cleanName(name, fallback = 'file') {
  const base = path.basename(String(name || '')).replace(/[^\w.\- ()]/g, '_').replace(/^\.+/, '').slice(0, 120);
  return base || fallback;
}
function uniqueFile(dir, name) {
  const ext = path.extname(name), stem = name.slice(0, name.length - ext.length);
  let f = name, k = 1;
  while (fs.existsSync(path.join(dir, f))) f = `${stem}-${k++}${ext}`;
  return f;
}
async function listDir(dir, urlBase) {
  const out = [];
  for (const name of await fsp.readdir(dir)) {
    try {
      const st = await fsp.stat(path.join(dir, name));
      if (!st.isFile()) continue;
      const ext = path.extname(name).toLowerCase();
      const type = MIME[ext] || '';
      out.push({ name, size: st.size, mtime: st.mtimeMs, url: urlBase + encodeURIComponent(name),
        kind: type.startsWith('video') ? 'video' : type.startsWith('image') ? 'image' : type.startsWith('audio') ? 'audio' : 'other' });
    } catch { /* skip */ }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/* ---------------- WebSocket (RFC 6455, minimal) ---------------- */
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
function wsAccept(req, socket, onClient) {
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.setNoDelay(true);
  let buf = Buffer.alloc(0), frag = null, fragOp = 0, closed = false;
  const c = {
    socket, alive: true, role: null, onText: null, onBinary: null, onClose: null,
    addr: req.socket.remoteAddress || '',
    send(data) {
      if (closed) return;
      if (typeof data === 'string') frame(1, Buffer.from(data));
      else if (Buffer.isBuffer(data)) frame(2, data);
      else frame(1, Buffer.from(JSON.stringify(data)));
    },
    ping() { frame(9, Buffer.alloc(0)); },
    close() { if (closed) return; try { frame(8, Buffer.alloc(0)); } catch { } closed = true; socket.end(); finish(); }
  };
  function frame(op, data) {
    if (closed || socket.destroyed) return;
    const len = data.length;
    let hdr;
    if (len < 126) { hdr = Buffer.from([0x80 | op, len]); }
    else if (len < 65536) { hdr = Buffer.alloc(4); hdr[0] = 0x80 | op; hdr[1] = 126; hdr.writeUInt16BE(len, 2); }
    else { hdr = Buffer.alloc(10); hdr[0] = 0x80 | op; hdr[1] = 127; hdr.writeBigUInt64BE(BigInt(len), 2); }
    socket.write(Buffer.concat([hdr, data]));
  }
  let finished = false;
  function finish() { if (finished) return; finished = true; c.onClose && c.onClose(); }
  function deliver(op, payload) {
    if (op === 1) c.onText && c.onText(payload.toString('utf8'));
    else if (op === 2) c.onBinary && c.onBinary(payload);
  }
  function parse() {
    while (buf.length >= 2) {
      const b0 = buf[0], b1 = buf[1], fin = b0 & 0x80, op = b0 & 0x0f, masked = b1 & 0x80;
      let len = b1 & 0x7f, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      if (len > 256 * 1024 * 1024) { socket.destroy(); return; }
      const mOff = off; if (masked) off += 4;
      if (buf.length < off + len) return;
      let payload = Buffer.from(buf.subarray(off, off + len));
      if (masked) { const m = buf.subarray(mOff, mOff + 4); for (let i = 0; i < payload.length; i++) payload[i] ^= m[i & 3]; }
      buf = buf.subarray(off + len);
      if (op === 8) { c.close(); return; }
      if (op === 9) { frame(10, payload); continue; }
      if (op === 10) { c.alive = true; continue; }
      if (op === 0) { if (!frag) continue; frag.push(payload); if (fin) { const all = Buffer.concat(frag); frag = null; deliver(fragOp, all); } continue; }
      if (!fin) { frag = [payload]; fragOp = op; continue; }
      deliver(op, payload);
    }
  }
  socket.on('data', d => { buf = buf.length ? Buffer.concat([buf, d]) : d; parse(); });
  socket.on('close', () => { closed = true; finish(); });
  socket.on('error', () => { closed = true; finish(); });
  onClient(c);
}

/* ---------------- hub ---------------- */
const hub = { clients: new Map(), nextId: 1, state: null, tally: null };
const ROLES = ['studio', 'remote', 'switcher', 'guest', 'tally', 'output'];
const isLocal = a => a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
function each(filter, fn) { for (const c of hub.clients.values()) if (c.role && filter(c)) fn(c); }
function toStudio(msg) { const s = JSON.stringify(msg); let n = 0; each(c => c.role === 'studio', c => { c.send(s); n++; }); return n; }
function toRole(roles, msg) { const s = typeof msg === 'string' ? msg : JSON.stringify(msg); each(c => roles.includes(c.role), c => c.send(s)); }
function counts() { const n = { studio: 0, remote: 0, switcher: 0, guest: 0, tally: 0, output: 0 }; each(() => true, c => n[c.role]++); return n; }
function pushCounts() { toStudio({ t: 'clients', counts: counts() }); }
// load of this computer, for the studio's status line: CPU since the last call, and free space for recordings
let cpuLast = null;
async function sysLoad() {
  let idle = 0, total = 0;
  for (const c of os.cpus()) for (const [k, v] of Object.entries(c.times)) { total += v; if (k === 'idle') idle += v; }
  const p = cpuLast; cpuLast = { idle, total };
  const cpu = p && total > p.total ? Math.round(100 * (1 - (idle - p.idle) / (total - p.total))) : 0;
  let free = null;
  try { const f = await fsp.statfs(DIRS.rec); free = Math.round(f.bavail * f.bsize / 1e8) / 10; } catch { }
  const total2 = os.totalmem(), gauges = gaugeRead();
  return { cpu, free, ram: { used: (total2 - os.freemem()) / 1e9, total: total2 / 1e9 }, cpuName: (os.cpus()[0] || {}).model || '', gpu: gauges };
}
/* Graphics chip and disk readings come from "tally-engine --gauges", which prints one line of JSON every two seconds.
   It runs only while a studio asks for them; without it these readings are left out. */
let gauge = null, gaugeAsked = 0, gaugeFails = 0;
const GAUGE_EXE = [process.resourcesPath && path.join(process.resourcesPath, 'engine', 'tally-engine.exe'), path.join(__dirname, 'vendor', 'engine', 'tally-engine.exe')].find(f => f && fs.existsSync(f));
function gaugeRead() {
  gaugeAsked = Date.now();
  if (!gauge && GAUGE_EXE && process.platform === 'win32' && gaugeFails < 3) {
    const g = gauge = { proc: spawn(GAUGE_EXE, ['--gauges'], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }), last: null, at: 0, buf: '' };
    g.proc.stdout.on('data', d => { g.buf += d; const l = g.buf.split('\n'); g.buf = l.pop(); for (const x of l) try { g.last = JSON.parse(x); g.at = Date.now(); gaugeFails = 0; } catch { } });
    const stop = () => { clearInterval(g.watch); if (gauge === g) { gauge = null; if (!g.at) gaugeFails++; } };
    g.proc.stdin.on('error', () => { }); g.proc.on('error', stop); g.proc.on('exit', stop);
    g.watch = setInterval(() => { if (Date.now() - gaugeAsked > 15000) g.proc.stdin.end(); }, 5000); g.watch.unref();
  }
  return gauge && gauge.last && Date.now() - gauge.at < 8000 ? gauge.last : null;
}
function info() {
  return {
    name: cfg.name || os.hostname(), app: 'tally-studio', id: INSTANCE, ips: lanIps(), port: cfg.port, httpsPort: httpsUp ? cfg.httpsPort : null,
    ffmpeg: FF.ok, ffmpegVersion: FF.version, pin: !!cfg.pin, studio: counts().studio > 0, iceServers: cfg.iceServers || [],
    engine: engine ? engine.info : null
  };
}

function onClient(c) {
  c.id = 'c' + (hub.nextId++);
  hub.clients.set(c.id, c);
  c.onText = text => {
    let m; try { m = JSON.parse(text); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'hello') return hello(c, m);
    if (!c.role) return;
    if (c.role === 'studio') return studioMsg(c, m);
    if ((c.role === 'remote' || c.role === 'switcher' || c.role === 'tally') && m.t === 'cmd') {
      toStudio({ t: 'cmd', fn: String(m.fn || ''), args: m.args && typeof m.args === 'object' ? m.args : {}, from: c.id });
      return;
    }
    if (c.role === 'guest') {
      if (m.t === 'rtc') toStudio({ t: 'rtc', from: c.id, data: m.data });
      else if (m.t === 'guest-name') { c.name = String(m.name || '').slice(0, 40); toStudio({ t: 'guest-name', id: c.id, name: c.name }); }
    }
  };
  c.onBinary = buf => {
    if (c.role !== 'studio' || !buf.length) return;
    const ch = buf[0], data = buf.subarray(1);
    if (ch === 1 && outs.stream) { const st = outs.stream; if (st.eng) st.eng.audio(data); else feedStream(st, data); } // with the engine the studio only sends sound
    else if (ch >= 41 && outs.record && outs.record.files.has(ch)) { const r = outs.record.files.get(ch); if (r.eng) r.eng.audio(data); else { r.ws.write(data); r.bytes += data.length; } }
    else if (ch >= 10 && outs.mc && outs.mc.has(ch)) { const r = outs.mc.get(ch); r.ws.write(data); r.bytes += data.length; }
  };
  c.onClose = () => {
    hub.clients.delete(c.id);
    if (c.role === 'guest') toStudio({ t: 'guest-leave', id: c.id });
    if (c.role === 'studio' && counts().studio === 0) {
      if (outs.stream) stopStream('Studio closed');
      if (outs.record) stopRecord();
      if (outs.mc) stopMulti();
      toRole(['remote', 'switcher', 'tally', 'guest'], { t: 'studio-offline' });
    }
    pushCounts();
  };
}
function hello(c, m) {
  if (!ROLES.includes(m.role)) return c.close();
  if (m.role === 'studio' && !isLocal(c.addr)) {
    c.send({ t: 'denied', reason: 'The studio page must be opened on this computer (localhost).' });
    return c.close();
  }
  if (cfg.pin && m.role !== 'studio' && m.role !== 'output' && String(m.pin || '') !== String(cfg.pin)) {
    c.send({ t: 'denied', reason: 'pin' });
    return c.close();
  }
  c.role = m.role;
  c.name = String(m.name || '').slice(0, 40);
  c.send({ t: 'welcome', id: c.id, info: info() });
  if (c.role !== 'studio' && hub.state) c.send({ t: 'state', state: hub.state });
  if (c.role === 'guest') toStudio({ t: 'guest-join', id: c.id, name: c.name });
  if (c.role === 'studio') {
    each(x => x.role === 'guest', g => c.send({ t: 'guest-join', id: g.id, name: g.name }));
    toRole(['guest', 'remote', 'switcher', 'tally'], { t: 'studio-online' });
    for (const k of ['stream', 'record']) if (outs[k]) c.send(outs[k].lastStatus || { t: 'out-status', kind: k, state: 'live' });
  }
  pushCounts();
}
function studioMsg(c, m) {
  switch (m.t) {
    case 'state':
      hub.state = m.state; hub.tally = m.state && m.state.tally;
      toRole(['remote', 'switcher', 'tally'], { t: 'state', state: m.state });
      break;
    case 'levels': case 'thumb':
      toRole(['remote', 'switcher'], m);
      break;
    case 'relay': {
      const to = hub.clients.get(String(m.to || ''));
      if (to) to.send(m.msg || {});
      break;
    }
    case 'rtc': {
      const to = hub.clients.get(String(m.to || ''));
      if (to && to.role === 'guest') to.send({ t: 'rtc', data: m.data });
      break;
    }
    case 'guest-kick': {
      const to = hub.clients.get(String(m.id || ''));
      if (to && to.role === 'guest') { to.send({ t: 'kicked' }); to.close(); }
      break;
    }
    case 'stream-start': startStream(m.opts || {}); break;
    case 'stream-stop': stopStream(); break;
    case 'record-start': startRecord(m.opts || {}); break;
    case 'record-stop': stopRecord(m.ch == null ? null : +m.ch); break;
    case 'mc-start': startMulti(m.tracks || []); break;
    case 'mc-stop': stopMulti(); break;
  }
}
setInterval(() => {
  for (const c of hub.clients.values()) {
    if (!c.alive) { try { c.socket.destroy(); } catch { } continue; }
    c.alive = false; c.ping();
  }
}, 20000).unref();

/* ---------------- outputs: streaming + recording ---------------- */
const outs = { stream: null, record: null, mc: null };
// The C++ video engine, when the desktop app has one: it encodes on the graphics chip, fast enough for 4K.
let engine = null;
function setEngine(e) { engine = e; const tell = () => toStudio({ t: 'engine', info: e.info }); e.on('info', tell); e.on('stats', (s, id) => toStudio({ t: 'engine-stats', id, ...s })); tell(); }
// Web browser inputs need the desktop app, which opens the pages.
let webPages = null;
function setWebPages(f) { webPages = f; }
// Updates of the desktop app (desktop/updates.js).
let updates = null;
function setUpdates(f) { updates = f; }
const engineJob = (o, kbit, cbr) => ({ srcW: clampInt(o.srcW, 16, 4096, 1280), srcH: clampInt(o.srcH, 16, 4096, 720), w: clampInt(o.w, 16, 4096, 1280), h: clampInt(o.h, 16, 4096, 720), fps: clampInt(o.fps, 10, 60, 30), kbit, cbr });
function outStatus(kind, state, msg = '', extra = {}) {
  const m = Object.assign({ t: 'out-status', kind, state, msg }, extra);
  if (outs[kind]) outs[kind].lastStatus = m;
  toStudio(m);
}
function redactor(urls) {
  return s => {
    let out = String(s);
    for (const u of urls) {
      const masked = u.replace(/([^/]{4})[^/]*$/, '$1••••');
      out = out.split(u).join(masked);
      const tail = u.split('/').pop();
      if (tail && tail.length > 6) out = out.split(tail).join(tail.slice(0, 4) + '••••');
    }
    return out;
  };
}
function startStream(o) {
  // A restart (automatic quality change or reconnect) replaces the running FFmpeg at once: its backlog is dropped
  // and the platform sees one short break instead of two connections on the same stream key.
  const old = outs.stream;
  if (old && !o.restart) retireStream(old);
  if (!FF.ok) return outStatus('stream', 'error', 'FFmpeg was not found. Reinstall Tally Studio, install FFmpeg, or put its full path in config.json as "ffmpeg".');
  const dests = (Array.isArray(o.dests) ? o.dests : []).map(d => String((d && d.url) || '').trim())
    .filter(u => /^(rtmps?|srt|udp|rtp):\/\//i.test(u));
  if (!dests.length) return outStatus('stream', 'error', 'Add at least one destination that starts with rtmp://, rtmps:// or srt://');
  const nested = dests.find(u => /:\/\/./.test(u.replace(/^[a-z]+:\/\//i, '')));
  if (nested) return outStatus('stream', 'error', 'A destination has a web address where the stream key should be. Copy the stream key from your platform (on YouTube it looks like abcd-efgh-ijkl-mnop-qrst), not a URL.');
  const vb = clampInt(o.vbit, 300, 60000, 4500), ab = clampInt(o.abit, 64, 320, 160), fps = clampInt(o.fps, 10, 60, 30);
  const maxh = clampInt(o.maxh, 0, 4320, 0);
  const preset = ['ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 'medium'].includes(o.preset) ? o.preset : 'veryfast';
  const eng = o.engine && engine && engine.info.ok ? engineJob(o.engine, vb, true) : null;
  const args = ['-hide_banner', '-loglevel', 'info', '-stats', '-fflags', '+genpts', '-thread_queue_size', '2048', ...(eng ? ['-f', 'matroska', '-analyzeduration', '500000'] : []), '-i', 'pipe:0'];
  if (eng) args.push('-c:v', 'copy', '-af', 'aresample=async=1000');
  else if (o.encode === 'copy' && o.codec === 'h264') args.push('-c:v', 'copy');
  else {
    if (maxh) args.push('-vf', `scale=w=-2:h='min(${maxh},ih)'`);
    args.push('-c:v', 'libx264', '-preset', preset, '-tune', 'zerolatency', '-pix_fmt', 'yuv420p', '-r', String(fps),
      '-g', String(fps * 2), '-keyint_min', String(fps * 2), '-sc_threshold', '0',
      '-b:v', vb + 'k', '-maxrate', vb + 'k', '-bufsize', vb + 'k');
  }
  args.push('-c:a', 'aac', '-b:a', ab + 'k', '-ar', '48000', '-ac', '2', '-map', '0:v:0', '-map', '0:a:0?');
  const fmt = u => /^rtmps?:/i.test(u) ? 'flv' : 'mpegts';
  // Keep viewers close to live: at most about 2.5 s may wait for the connection. When that is full it is thrown
  // away and the stream jumps to the newest picture, instead of falling further and further behind.
  const waiting = String(Math.round((fps + 47) * 2.5)); // packets: one per picture, 47 a second of AAC sound
  args.push('-flags', '+global_header');
  if (dests.length === 1) args.push('-f', 'fifo', '-fifo_format', fmt(dests[0]), '-queue_size', waiting, '-drop_pkts_on_overflow', '1', '-restart_with_keyframe', '1', dests[0]);
  else args.push('-use_fifo', '1', '-fifo_options', `queue_size=${waiting}:drop_pkts_on_overflow=1:restart_with_keyframe=1`, '-f', 'tee',
    dests.map(u => `[f=${fmt(u)}:onfail=ignore]${u.replace(/([[\]|\\])/g, '\\$1')}`).join('|'));
  const redact = redactor(dests);
  const s = { proc: null, pending: [], tail: [], user: false, replaced: false, t0: o.restart && old ? old.t0 : Date.now(), tSpawn: 0, outSec: 0, stat: null, drops: 0, tDrop: 0, live: false, timer: null, dests: dests.length, eng: null };
  outs.stream = s;
  if (eng) s.eng = engine.start(eng, d => feedStream(s, d), msg => { if (outs.stream === s) toStudio({ t: 'engine-failed', kind: 'stream', msg }); });
  if (old && o.restart) {
    old.replaced = true; old.user = true;
    clearInterval(old.timer); if (old.eng) old.eng.stop();
    if (old.proc && old.proc.exitCode === null) {
      let went = false; const go = () => { if (!went) { went = true; spawnStream(s, args, redact); } };
      old.proc.once('exit', go); setTimeout(go, 1500).unref();
      try { old.proc.kill(); } catch { }
    } else spawnStream(s, args, redact);
  } else spawnStream(s, args, redact);
  outStatus('stream', 'starting', `Connecting to ${dests.length} destination${dests.length > 1 ? 's' : ''}`, { t0: s.t0 });
}
function feedStream(s, data) {
  if (s.proc) { try { s.proc.stdin.write(data); } catch { } } else if (s.pending.length < 400) s.pending.push(Buffer.from(data));
}
function spawnStream(s, args, redact) {
  if (outs.stream !== s) return;
  let proc;
  try { proc = spawn(FF.bin, args, { windowsHide: true }); }
  catch (e) { outs.stream = null; return outStatus('stream', 'error', 'FFmpeg could not start: ' + e.message); }
  s.proc = proc; s.tSpawn = Date.now();
  proc.stdin.on('error', () => { });
  for (const b of s.pending.splice(0)) { try { proc.stdin.write(b); } catch { } }
  let line = '';
  proc.stderr.on('data', d => {
    line += d.toString();
    const parts = line.split(/[\r\n]+/); line = parts.pop();
    for (const p of parts) {
      if (!p.trim()) continue;
      const st = /frame=\s*(\d+).*?fps=\s*([\d.]+).*?time=\s*(-?)(\d+):(\d+):([\d.]+).*?bitrate=\s*(\S+).*?speed=\s*([\d.]+)x/.exec(p);
      if (st) {
        s.outSec = st[3] ? 0 : (+st[4]) * 3600 + (+st[5]) * 60 + (+st[6]);
        s.stat = { frames: +st[1], fps: +st[2], bitrate: /\d/.test(st[7]) ? st[7] : '', speed: +st[8] };
      } else if (/FIFO queue full/.test(p)) { s.drops++; s.tDrop = Date.now(); }
      else if (!/FIFO queue flushed|^\[(libx264|aac) @/.test(p)) { // the encoders' closing statistics would push the real reason out
        s.tail.push(redact(p.trim()));
        if (s.tail.length > 12) s.tail.shift();
      }
    }
  });
  // Report every second. drops = how often the connection was too slow and the stream skipped ahead.
  // lag = how far the encoder is behind real time; when it grows, this computer is too slow.
  s.timer = setInterval(() => {
    if (outs.stream !== s || !s.stat) return;
    // the browser's timestamps need not start at zero, so this is only meaningful as a change over time
    const lag = (Date.now() - s.tSpawn) / 1000 - s.outSec;
    // FFmpeg encodes before the platform has answered, so wait for a few seconds without trouble before saying "live"
    if (!s.live) { const up = Date.now() - s.tSpawn; if (up < 12000 && (s.outSec < 3 || Date.now() - s.tDrop < 4000)) return; s.live = true; }
    outStatus('stream', 'live', '', { stats: Object.assign({}, s.stat, { lag: Math.round(lag * 10) / 10, drops: s.drops, queue: proc.stdin.writableLength }), t0: s.t0 });
  }, 1000);
  proc.on('error', e => { if (!s.replaced) outStatus('stream', 'error', 'FFmpeg error: ' + e.message); });
  proc.on('exit', code => {
    clearInterval(s.timer); if (s.eng) s.eng.stop();
    if (outs.stream === s) outs.stream = null;
    if (s.replaced) return;
    if (s.user) outStatus('stream', 'stopped', 'Stream stopped');
    else {
      const reason = s.tail.filter(l => /error|failed|refused|invalid|denied|not found|could not|unable/i.test(l)).slice(-3).join(' · ') || s.tail.slice(-2).join(' · ');
      const hint = /Error opening output|I\/O error|Input\/output|Connection refused|Broken pipe|End of file|Connection reset|Server returned 4|Error opening (rtmps?|srt)|Connection to \S+ failed|Error number -\d+/i.test(reason)
        ? ' The platform did not accept the stream: check the server URL and stream key, and that the live stream is ready on the platform.' : '';
      outStatus('stream', 'error', `Stream ended (code ${code}).${hint} Details: ${reason}`, { wasLive: s.live, liveFor: s.live ? Math.round((Date.now() - s.tSpawn) / 1000) : 0 });
    }
  });
}
function stopStream(msg) {
  const s = outs.stream; if (!s) return;
  // stopped means stopped: report it now, not when FFmpeg has finished sending what it still holds
  retireStream(s);
  outStatus('stream', 'stopped', msg || 'Stream stopped');
}
// lets a stream finish sending quietly (killed after 4 s); it reports nothing more
function retireStream(s) {
  s.user = true; s.replaced = true; clearInterval(s.timer);
  if (outs.stream === s) outs.stream = null;
  if (s.eng) s.eng.stop();
  if (s.proc) {
    try { s.proc.stdin.end(); } catch { }
    setTimeout(() => { try { s.proc.kill(); } catch { } }, 4000).unref();
  }
}
// Each file has its own channel (41-72), so a second recording can run alongside the main one.
function startRecord(o) {
  const eng = o.engine && engine && engine.info.ok ? engineJob(o.engine, clampInt(o.engine.kbit, 500, 200000, 12000), false) : null;
  const ch = clampInt(o.ch, 41, 72, 41), ext = eng ? 'mkv' : o.ext === 'mp4' ? 'mp4' : 'webm';
  const rec = outs.record || (outs.record = { files: new Map(), t0: Date.now(), saved: [] });
  let base = cleanName(o.name || 'tally-' + stamp(), 'tally').replace(/\.[^.]*$/, ''), k = 1; const first = base;
  while (['.mp4', '.webm', '.mkv', '.src.mp4', '.src.webm', '.src.mkv'].some(x => fs.existsSync(path.join(DIRS.rec, base + x)))) base = `${first}-${k++}`;
  const file = path.join(DIRS.rec, base + '.src.' + ext), ws = fs.createWriteStream(file);
  ws.on('error', e => outStatus('record', 'error', 'Could not write the recording: ' + e.message));
  const r = { file, ws, base, ext, bytes: 0, abit: clampInt(o.abit, 64, 320, 192), wav: !!o.wav, split: Math.min(600, Math.max(0, +o.split || 0)), copyWebm: true, eng: null };
  rec.files.set(ch, r);
  if (eng) r.eng = engine.start(eng, d => { ws.write(d); r.bytes += d.length; }, msg => toStudio({ t: 'engine-failed', kind: 'record', msg }));
  outStatus('record', 'live', 'Recording to ' + path.basename(DIRS.rec) + '/' + base, { t0: rec.t0 });
}
// one file, or all of them when no channel is given
async function stopRecord(ch) {
  const rec = outs.record; if (!rec) return;
  const list = ch == null ? [...rec.files.values()] : [rec.files.get(ch)].filter(Boolean);
  if (ch == null) rec.files.clear(); else rec.files.delete(ch);
  if (!list.length) return;
  const last = !rec.files.size;
  if (last) { outs.record = null; outStatus('record', 'saving', 'Finishing the file'); }
  rec.pending = (rec.pending || []).concat(list.map(async r => { if (r.eng) await r.eng.stop(); rec.saved.push(...await finishFile(r, true)); }));
  await Promise.all(rec.pending);
  if (last) { const n = rec.saved; outStatus('record', 'saved', n.length === 1 ? 'Saved ' + n[0] : `Saved ${n.length} files`, { file: '/recordings/' + encodeURIComponent(n[0]), files: n }); }
  else if (outs.record) outStatus('record', 'live', 'Saved ' + rec.saved[rec.saved.length - 1] + ', still recording', { t0: rec.t0 });
}

/* ---------------- MultiCorder: one file per input ---------------- */
function startMulti(tracks) {
  if (outs.mc) stopMulti();
  const base = 'tally-' + stamp();
  const map = new Map();
  for (const t of tracks.slice(0, 16)) {
    const ch = clampInt(t.ch, 10, 40, 10);
    const ext = t.ext === 'mp4' ? 'mp4' : 'webm';
    const nm = cleanName(String(t.name || 'input'), 'input').replace(/\.[^.]*$/, '').slice(0, 40);
    const b = `${base}-${ch - 9}-${nm}`;
    const file = path.join(DIRS.rec, b + (ext === 'mp4' ? '.src.mp4' : '.src.webm'));
    const ws = fs.createWriteStream(file);
    ws.on('error', e => outStatus('mc', 'error', 'MultiCorder could not write a file: ' + e.message));
    map.set(ch, { file, ws, base: b, ext, bytes: 0, audioOnly: !!t.audioOnly });
  }
  outs.mc = map;
  outStatus('mc', 'live', `MultiCorder recording ${map.size} input${map.size === 1 ? '' : 's'}`);
}
// resolves to the file name (or, with `all`, every file made: the video and its WAV)
function finishFile(r, all) {
  const ab = (r.abit || 192) + 'k';
  return new Promise(done0 => r.ws.end(() => {
    const done = async name => {
      if (!all) return done0(name);
      const names = [name];
      if (r.split && FF.ok && name.endsWith('.mp4')) {
        const ok = await run(['-hide_banner', '-loglevel', 'error', '-y', '-i', path.join(DIRS.rec, name), '-map', '0', '-c', 'copy', '-f', 'segment', '-segment_time', String(r.split * 60),
          '-reset_timestamps', '1', '-segment_start_number', '1', '-segment_format_options', 'movflags=+faststart', path.join(DIRS.rec, r.base.replace(/%/g, '_') + '-part%02d.mp4')]);
        const parts = fs.readdirSync(DIRS.rec).filter(f => f.startsWith(r.base + '-part') && f.endsWith('.mp4')).sort();
        if (ok && parts.length > 1) names.splice(0, 1, ...parts);
        else for (const f of parts) try { fs.unlinkSync(path.join(DIRS.rec, f)); } catch { }
      }
      if (r.wav && FF.ok && await run(['-hide_banner', '-loglevel', 'error', '-y', '-i', path.join(DIRS.rec, name), '-vn', '-c:a', 'pcm_s16le', path.join(DIRS.rec, r.base + '.wav')])) names.push(r.base + '.wav');
      if (names[0] !== name) try { fs.unlinkSync(path.join(DIRS.rec, name)); } catch { }
      done0(names);
    };
    const out = path.join(DIRS.rec, r.base + (r.audioOnly ? '.m4a' : '.mp4'));
    if (!FF.ok || cfg.remux === false) {
      const raw = path.join(DIRS.rec, r.base + '.' + r.ext);
      try { fs.renameSync(r.file, raw); } catch { }
      return done(path.basename(raw));
    }
    const tmp = out.replace(/(\.\w+)$/, '.tmp$1');
    const args = ['-hide_banner', '-loglevel', 'error', '-y', '-fflags', '+genpts', '-i', r.file];
    if (r.audioOnly) args.push('-vn', '-c:a', 'aac', '-b:a', '192k', tmp);
    else if (r.ext === 'mp4' || r.copyWebm) args.push('-c:v', 'copy', ...(r.eng ? ['-af', 'aresample=async=1000'] : []), '-c:a', 'aac', '-b:a', ab, '-movflags', '+faststart', tmp);
    else args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', tmp);
    const p = spawn(FF.bin, args, { windowsHide: true });
    p.on('error', () => { });
    p.on('exit', code => {
      if (code === 0) { try { fs.renameSync(tmp, out); fs.unlinkSync(r.file); } catch { } return done(path.basename(out)); }
      try { fs.unlinkSync(tmp); } catch { }
      const raw = path.join(DIRS.rec, r.base + '.' + r.ext);
      try { fs.renameSync(r.file, raw); } catch { }
      done(path.basename(raw));
    });
  }));
}
const run = args => new Promise(ok => { const p = spawn(FF.bin, args, { windowsHide: true }); p.on('error', () => ok(false)); p.on('exit', c => ok(c === 0)); });
async function stopMulti() {
  const map = outs.mc; if (!map) return;
  outs.mc = null;
  outStatus('mc', 'saving', 'MultiCorder: finishing files');
  const names = await Promise.all([...map.values()].map(finishFile));
  outStatus('mc', 'saved', `MultiCorder saved ${names.length} file${names.length === 1 ? '' : 's'} in the recordings folder`, { files: names });
}

/* ---------------- network stream inputs (SRT, RTSP, RTMP, HLS, UDP) through FFmpeg ---------------- */
// FFmpeg pulls the stream and re-encodes it to low-latency WebM, which the studio page plays like a video.
const netins = new Map(); // input id -> { proc, err }
const NET_OK = /^(srt|rtsp|rtsps|rtmp|rtmps|udp|rtp|https?|tcp):\/\//i;
function netIn(req, res, q) {
  if (!isLocal(req.socket.remoteAddress || '')) return send(res, 403, 'Only the studio can open network inputs');
  const id = String(q.get('id') || '').slice(0, 40), url = String(q.get('url') || '').trim();
  if (!FF.ok) return send(res, 503, 'FFmpeg was not found, so network inputs are off.');
  if (!NET_OK.test(url)) return send(res, 400, 'Use an address that starts with srt://, rtsp://, rtmp://, udp://, http:// or https://');
  const old = netins.get(id); if (old && old.proc) { try { old.proc.kill('SIGKILL'); } catch { } }
  const args = ['-hide_banner', '-loglevel', 'error', '-fflags', '+nobuffer+genpts', '-flags', 'low_delay'];
  if (/^rtsps?:/i.test(url)) args.push('-rtsp_transport', 'tcp');
  if (/^(rtsp|rtmp|https?):/i.test(url)) args.push('-rw_timeout', '15000000');
  args.push('-i', url, '-map', '0:v:0?', '-map', '0:a:0?',
    '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '5M', '-crf', '10', '-g', '60', '-auto-alt-ref', '0', '-lag-in-frames', '0',
    '-vf', "scale='min(1920,iw)':-2", '-c:a', 'libopus', '-b:a', '128k', '-ar', '48000', '-ac', '2',
    '-f', 'webm', '-live', '1', '-cluster_time_limit', '400', 'pipe:1');
  let proc;
  try { proc = spawn(FF.bin, args, { windowsHide: true }); }
  catch (e) { return send(res, 500, 'FFmpeg could not start: ' + e.message); }
  const st = { proc, err: '' };
  netins.set(id, st);
  let started = false;
  proc.stderr.on('data', d => { st.err = (st.err + d.toString()).slice(-600); });
  proc.stdout.on('data', chunk => {
    if (!started) { started = true; res.writeHead(200, { 'Content-Type': 'video/webm', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' }); }
    res.write(chunk);
  });
  proc.on('error', e => { st.err = e.message; });
  proc.on('exit', () => {
    if (!started) send(res, 502, (st.err || 'The stream could not be opened.').trim().split('\n').slice(-2).join(' '));
    else res.end();
    if (netins.get(id) === st) st.proc = null;
  });
  req.on('close', () => { try { proc.kill('SIGKILL'); } catch { } });
}

/* ---------------- videos and sounds from a web address ---------------- */
// Passed through this server, because a picture taken straight from another site can't be recorded or streamed by the page.
const PAGES = [[/(^|\.)(youtube\.com|youtu\.be)$/, 'YouTube'], [/(^|\.)vimeo\.com$/, 'Vimeo'], [/(^|\.)(facebook\.com|fb\.watch)$/, 'Facebook'], [/(^|\.)tiktok\.com$/, 'TikTok'], [/(^|\.)instagram\.com$/, 'Instagram'], [/(^|\.)(twitter|x)\.com$/, 'X'], [/(^|\.)twitch\.tv$/, 'Twitch']];
function directLink(text) {
  let u; try { u = new URL(String(text || '').trim()); } catch { throw new Error('That is not a full web address.'); }
  if (!/^https?:$/.test(u.protocol)) throw new Error('Use an address that starts with https:// or http://');
  const site = PAGES.find(p => p[0].test(u.hostname));
  if (site) throw new Error(`${site[1]} links open a web page, not a video file. Add it as a Web browser input, or download your own video there and add the file.`);
  if (/(^|\.)dropbox\.com$/.test(u.hostname)) { u.searchParams.delete('dl'); u.searchParams.set('raw', '1'); }
  if (u.hostname === 'drive.google.com') {
    const id = (/\/file\/d\/([\w-]+)/.exec(u.pathname) || [])[1] || u.searchParams.get('id');
    if (id) u = new URL(`https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`);
  }
  return u;
}
async function openWeb(text, range, signal) {
  const u = directLink(text), headers = { 'User-Agent': 'TallyStudio', 'Accept-Encoding': 'identity' };
  if (range) headers.Range = range;
  const ac = new AbortController(), stop = () => ac.abort(), to = setTimeout(stop, 15000);
  if (signal) signal.addEventListener('abort', stop, { once: true });
  let r;
  try { r = await fetch(u, { headers, signal: ac.signal }); }
  catch (e) { throw new Error(ac.signal.aborted ? 'The website did not answer.' : `Could not reach ${u.hostname}. Check the address and the internet connection.`); }
  finally { clearTimeout(to); }
  const drop = msg => { ac.abort(); throw new Error(msg); };
  if (r.status === 401 || r.status === 403) drop('The website refused: the video is private, or it can only be opened on that site.');
  if (r.status === 404 || r.status === 410) drop('There is no video at that address.');
  if (!r.ok && r.status !== 416) drop(`The website answered with an error (${r.status}).`);
  const said = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  let name = ''; try { name = decodeURIComponent((/filename\*=UTF-8''([^;]+)/i.exec(r.headers.get('content-disposition') || '') || [])[1] || ''); } catch { }
  name = name || (/filename="?([^";]+)/i.exec(r.headers.get('content-disposition') || '') || [])[1] || '';
  if (!name) { try { name = decodeURIComponent(u.pathname.split('/').pop()); } catch { } }
  name = cleanName(name, 'web video');
  const byExt = MIME[path.extname(name).toLowerCase()] || '';
  // only ever video or sound, so a web page can never run as part of the studio
  const type = /^(video|audio)\//.test(said) ? said : /^(application\/octet-stream|binary\/octet-stream|application\/mp4|application\/ogg|)$/.test(said) ? (/^(video|audio)\//.test(byExt) ? byExt : 'video/mp4') : '';
  if (r.status !== 416 && (!type || /mpegurl|dash/.test(type))) drop(/mpegurl|dash/.test(said) ? 'That is a live stream: add it as a Network stream.' : 'That address opens a web page, not a video file. Copy the address of the video itself, usually ending in .mp4 or .webm.');
  if (!path.extname(name)) name += { 'video/webm': '.webm', 'video/quicktime': '.mov', 'audio/mpeg': '.mp3', 'audio/wav': '.wav', 'audio/ogg': '.ogg', 'audio/mp4': '.m4a' }[type] || '.mp4';
  return { r, type: type || 'video/mp4', name, stop };
}
// other websites open in a browser on this computer must not be able to use these
const ownPage = req => isLocal(req.socket.remoteAddress || '') && !/^(cross-site|same-site)$/.test(req.headers['sec-fetch-site'] || '');
/* ---------- layered virtual sets: folders with config.xml and pictures, copied from vMix or chosen by the user ---------- */
const SET_FILE = /\.(xml|png|jpe?g|webp)$/i;
const VMIX_SETS = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles].filter(Boolean).map(d => path.join(d, 'vMix', 'VirtualSets'));
async function setDirs(base) {
  const out = [];
  for (const e of await fsp.readdir(base, { withFileTypes: true }).catch(() => [])) {
    if (!e.isDirectory()) continue;
    const files = (await fsp.readdir(path.join(base, e.name), { withFileTypes: true }).catch(() => [])).filter(f => f.isFile() && SET_FILE.test(f.name)).map(f => f.name);
    if (files.some(f => f.toLowerCase() === 'config.xml')) out.push({ dir: e.name, files });
  }
  return out;
}
async function sets(req, res, q, route) {
  if (!ownPage(req)) return send(res, 403, 'Only the studio can use the sets');
  if (route === 'sets') { let vmix = 0; for (const d of VMIX_SETS) vmix = vmix || (await setDirs(d)).length; return sendJson(res, { vmix, sets: await setDirs(DIRS.sets) }); }
  if (!['PUT', 'POST'].includes(req.method)) return send(res, 405, 'Use POST');
  if (route === 'set-vmix') {
    let count = 0;
    try {
      for (const base of VMIX_SETS) { const l = await setDirs(base); for (const s of l) { const to = path.join(DIRS.sets, cleanName(s.dir)); await fsp.mkdir(to, { recursive: true }); for (const f of s.files) await fsp.copyFile(path.join(base, s.dir, f), path.join(to, cleanName(f))); count++; } if (count) break; }
    } catch (e) { return send(res, 500, e.code === 'ENOSPC' ? 'The disk is full' : 'The sets could not be copied'); }
    return count ? sendJson(res, { count }) : send(res, 404, 'vMix was not found on this computer');
  }
  const dir = cleanName(q.get('dir'), ''), to = path.join(DIRS.sets, dir);
  if (!dir || path.dirname(to) !== DIRS.sets) return send(res, 400, 'Which set?');
  if (route === 'set-delete') { await fsp.rm(to, { recursive: true, force: true }); return sendJson(res, { ok: true }); }
  const name = cleanName(q.get('name'), '');
  if (route !== 'set-file' || !SET_FILE.test(name)) return send(res, 400, 'Not a file of a virtual set');
  if (+req.headers['content-length'] > 100e6) return send(res, 413, 'That picture is too big');
  await fsp.mkdir(to, { recursive: true });
  try { await require('stream/promises').pipeline(req, fs.createWriteStream(path.join(to, name))); return sendJson(res, { ok: true }); }
  catch (e) { if (!res.writableEnded) send(res, 500, e.code === 'ENOSPC' ? 'The disk is full' : 'The file could not be written'); }
}
/* ---------- titles in the vMix formats: one folder per kind, copied from vMix or chosen by the user ---------- */
const TITLE_FILE = /\.(gtzip|xaml|png|jpe?g)$/i;
const VMIX_TITLES = VMIX_SETS.map(d => path.join(path.dirname(d), 'titles'));
async function titleDirs(base) {
  const out = [], names = [''].concat((await fsp.readdir(base, { withFileTypes: true }).catch(() => [])).filter(e => e.isDirectory()).map(e => e.name));
  for (const dir of names) { const all = (await fsp.readdir(path.join(base, dir), { withFileTypes: true }).catch(() => [])).filter(f => f.isFile() && TITLE_FILE.test(f.name)).map(f => f.name), files = all.filter(f => /\.(gtzip|xaml)$/i.test(f)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })); if (files.length) out.push({ dir, files, all }); }
  return out;
}
async function titles(req, res, q, route) {
  if (!ownPage(req)) return send(res, 403, 'Only the studio can use the titles');
  const count = l => l.reduce((n, d) => n + d.files.length, 0);
  if (route === 'titles') { let vmix = 0; for (const d of VMIX_TITLES) vmix = vmix || count(await titleDirs(d)); return sendJson(res, { vmix, titles: (await titleDirs(DIRS.titles)).map(d => ({ dir: d.dir, files: d.files })) }); }
  if (!['PUT', 'POST'].includes(req.method)) return send(res, 405, 'Use POST');
  if (route === 'title-vmix') {
    try { for (const base of VMIX_TITLES) { const l = await titleDirs(base); if (!l.length) continue; for (const d of l) { const to = path.join(DIRS.titles, d.dir ? cleanName(d.dir) : ''); await fsp.mkdir(to, { recursive: true }); for (const f of d.all) await fsp.copyFile(path.join(base, d.dir, f), path.join(to, cleanName(f))); } return sendJson(res, { count: count(l) }); } }
    catch (e) { return send(res, 500, e.code === 'ENOSPC' ? 'The disk is full' : 'The titles could not be copied'); }
    return send(res, 404, 'vMix was not found on this computer');
  }
  const dir = q.get('dir') ? cleanName(q.get('dir'), '') : '', name = cleanName(q.get('name'), ''), to = path.join(DIRS.titles, dir);
  if (route !== 'title-file' || !TITLE_FILE.test(name) || (to !== DIRS.titles && path.dirname(to) !== DIRS.titles)) return send(res, 400, 'Not a file of a title');
  if (+req.headers['content-length'] > 50e6) return send(res, 413, 'That file is too big');
  await fsp.mkdir(to, { recursive: true });
  try { await require('stream/promises').pipeline(req, fs.createWriteStream(path.join(to, name))); return sendJson(res, { ok: true }); }
  catch (e) { if (!res.writableEnded) send(res, 500, e.code === 'ENOSPC' ? 'The disk is full' : 'The file could not be written'); }
}
/* ---------- instant replay events: saved by the studio in its own format (see replay.js), and made into MP4 on request ---------- */
async function replays(req, res, q, route) {
  if (!ownPage(req) || !['PUT', 'POST'].includes(req.method)) return send(res, 403, 'Only the studio can change replays');
  if (route === 'replay-save') {
    const name = uniqueFile(DIRS.replays, `replay-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.trep`), file = path.join(DIRS.replays, name), part = path.join(DIRS.replays, `.${crypto.randomBytes(6).toString('hex')}.part`);
    try { await require('stream/promises').pipeline(req, fs.createWriteStream(part)); await fsp.rename(part, file); return sendJson(res, { name }); }
    catch (e) { await fsp.rm(part, { force: true }).catch(() => { }); if (!res.writableEnded) send(res, 500, e.code === 'ENOSPC' ? 'The disk is full' : 'The replay could not be written'); return; }
  }
  const name = cleanName(q.get('name'), ''), file = path.join(DIRS.replays, name);
  if (!name.endsWith('.trep')) return send(res, 400, 'Not a replay');
  if (route === 'replay-delete') { await fsp.rm(file, { force: true }); return sendJson(res, { ok: true }); }
  if (route !== 'replay-video') return send(res, 404, 'Unknown');
  if (!FF.ok) return send(res, 501, 'Saving a video needs FFmpeg, which was not found on this computer.');
  let b, h; try { b = await fsp.readFile(file); h = JSON.parse(b.subarray(8, 8 + b.readUInt32LE(4)).toString('utf8')); } catch { return send(res, 404, 'The replay file is missing'); }
  const a = Math.min(h.tracks.length - 1, Math.max(0, parseInt(q.get('angle')) || 0)); let o = 8 + b.readUInt32LE(4);
  for (let i = 0; i < a; i++) for (const t of h.tracks[i]) o += t[2];
  const items = h.tracks[a], end = h.tracks.slice(a).flat().reduce((x, t) => x + t[2], o), tmp = path.join(DIRS.replays, '.' + crypto.randomBytes(6).toString('hex'));
  // the pictures as IVF, a plain container that keeps the time of each one (in milliseconds)
  const c = h.cfgs[items[0][3]], start = Number(items[0][0]), head = Buffer.alloc(32), out = [head];
  head.write('DKIF'); head.writeUInt16LE(32, 6); head.write(/^avc/.test(c.codec) ? 'H264' : 'VP80', 8); head.writeUInt16LE(c.codedWidth, 12); head.writeUInt16LE(c.codedHeight, 14); head.writeUInt32LE(1000, 16); head.writeUInt32LE(1, 20); head.writeUInt32LE(items.length, 24);
  for (const [ts, , size] of items) { const f = Buffer.alloc(12); f.writeUInt32LE(size, 0); f.writeUInt32LE(Math.round((ts - start) / 1000), 4); out.push(f, b.subarray(o, o + size)); o += size; }
  const as = uniqueFile(DIRS.media, cleanName(q.get('as'), 'Replay') + '.mp4'), pcm = b.subarray(end, end + h.sound * 4), lead = Math.max(0, h.lead ? h.lead[a] : 0);
  try {
    await fsp.writeFile(tmp + '.ivf', Buffer.concat(out)); if (pcm.length) await fsp.writeFile(tmp + '.pcm', pcm);
    const ok = await run(['-hide_banner', '-loglevel', 'error', '-y', '-ss', lead.toFixed(3), '-i', tmp + '.ivf', ...(pcm.length ? ['-f', 's16le', '-ar', String(h.rate), '-ac', '2', '-i', tmp + '.pcm'] : []), '-map', '0:v', ...(pcm.length ? ['-map', '1:a', '-c:a', 'aac', '-b:a', '192k'] : []),
      '-vf', `scale=${c.codedWidth}:${c.codedHeight}`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', String(Math.min(60, Math.max(10, +h.fps || 30))), '-t', h.len.toFixed(3), '-movflags', '+faststart', tmp + '.mp4']);
    if (!ok) return send(res, 500, 'The video could not be made');
    await fsp.rename(tmp + '.mp4', path.join(DIRS.media, as)); sendJson(res, { name: as, url: '/media/' + encodeURIComponent(as) });
  } catch { send(res, 500, 'The video could not be written'); }
  finally { for (const x of ['.ivf', '.pcm', '.mp4']) fsp.rm(tmp + x, { force: true }).catch(() => { }); }
}
async function web(req, res, q, route) {
  if (!ownPage(req)) return send(res, 403, 'Only the studio can open web videos');
  const url = q.get('url');
  if (route === 'web-check') {
    try { const w = await openWeb(url, 'bytes=0-1'); w.stop(); return sendJson(res, { ok: true, name: w.name, type: w.type }); }
    catch (e) { return sendJson(res, { ok: false, error: e.message }); }
  }
  const ac = new AbortController(); res.on('close', () => ac.abort());
  let w;
  if (route === 'web') {
    try { w = await openWeb(url, req.headers.range, ac.signal); } catch (e) { return res.destroyed ? null : send(res, 502, e.message); }
    const h = { 'Content-Type': w.type, 'Cache-Control': 'no-store' };
    for (const k of ['content-length', 'content-range', 'accept-ranges']) if (w.r.headers.get(k)) h[k] = w.r.headers.get(k);
    res.writeHead(w.r.status, h);
    if (!w.r.body || req.method === 'HEAD') { w.stop(); return res.end(); }
    return pipeline(Readable.fromWeb(w.r.body), res, () => w.stop());
  }
  // web-copy: one line of JSON per step, the last one with the finished file
  if (req.method !== 'POST') return send(res, 405, 'POST only');
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' });
  const line = o => { if (!res.destroyed) res.write(JSON.stringify(o) + '\n'); };
  let part = '';
  try {
    w = await openWeb(url, null, ac.signal);
    const size = Number(w.r.headers.get('content-length')) || 0;
    const { free } = await sysLoad(); if (free != null && size / 1e9 > free - 1) throw new Error('There is not enough free disk space for this video.');
    part = path.join(DIRS.media, `.${crypto.randomBytes(6).toString('hex')}.part`);
    let got = 0, last = 0;
    const count = new Transform({ transform(c, _, cb) { got += c.length; const t = Date.now(); if (t - last > 250) { last = t; line({ got, size }); } cb(null, c); } });
    await new Promise((ok, no) => pipeline(Readable.fromWeb(w.r.body), count, fs.createWriteStream(part), e => (e ? no(new Error(e.code === 'ENOSPC' ? 'The disk is full.' : 'The download stopped before it was finished.')) : ok())));
    if (size && got !== size) throw new Error('The download stopped before it was finished.');
    const name = uniqueFile(DIRS.media, w.name); await fsp.rename(part, path.join(DIRS.media, name)); part = '';
    line({ name, url: '/media/' + encodeURIComponent(name) });
  } catch (e) { line({ error: e.message }); }
  finally { if (w) w.stop(); if (part) fsp.unlink(part).catch(() => { }); }
  res.end();
}

/* ---------------- PTZ cameras: VISCA over IP ---------------- */
// proto 'sony' = VISCA over IP with the 8-byte header (UDP 52381); 'udp' / 'tcp' = raw VISCA (PTZOptics and similar, UDP 1259 / TCP 5678)
const viscaSeq = new Map();
const hex = b => Buffer.from(b);
function viscaCmd(cmd, a) {
  const sp = (v, max) => Math.max(1, Math.min(max, Math.round(Number(v) || 0)));
  const ps = sp(a.speed != null ? a.speed * 0x18 : 10, 0x18), ts = sp(a.speed != null ? a.speed * 0x14 : 10, 0x14);
  const zs = Math.max(0, Math.min(7, Math.round((a.speed != null ? a.speed : 0.5) * 7)));
  const dirs = { up: [3, 1], down: [3, 2], left: [1, 3], right: [2, 3], upleft: [1, 1], upright: [2, 1], downleft: [1, 2], downright: [2, 2], stop: [3, 3] };
  const p = Math.max(0, Math.min(254, Math.round(Number(a.preset) || 0)));
  switch (cmd) {
    case 'move': { const d = dirs[String(a.dir || 'stop').toLowerCase()] || dirs.stop; return [0x81, 0x01, 0x06, 0x01, ps, ts, d[0], d[1], 0xFF]; }
    case 'stop': return [0x81, 0x01, 0x06, 0x01, 1, 1, 3, 3, 0xFF];
    case 'zoomin': return [0x81, 0x01, 0x04, 0x07, 0x20 | zs, 0xFF];
    case 'zoomout': return [0x81, 0x01, 0x04, 0x07, 0x30 | zs, 0xFF];
    case 'zoomstop': return [0x81, 0x01, 0x04, 0x07, 0x00, 0xFF];
    case 'focusauto': return [0x81, 0x01, 0x04, 0x38, 0x02, 0xFF];
    case 'focusnear': return [0x81, 0x01, 0x04, 0x08, 0x03, 0xFF];
    case 'focusfar': return [0x81, 0x01, 0x04, 0x08, 0x02, 0xFF];
    case 'focusstop': return [0x81, 0x01, 0x04, 0x08, 0x00, 0xFF];
    case 'home': return [0x81, 0x01, 0x06, 0x04, 0xFF];
    case 'recall': return [0x81, 0x01, 0x04, 0x3F, 0x02, p, 0xFF];
    case 'store': return [0x81, 0x01, 0x04, 0x3F, 0x01, p, 0xFF];
    case 'power': return [0x81, 0x01, 0x04, 0x00, a.on === false || a.on === 'off' ? 0x03 : 0x02, 0xFF];
  }
  return null;
}
function ptzSend(o) {
  return new Promise(resolve => {
    const host = String(o.host || '').trim();
    if (!/^[\w.-]+$/.test(host)) return resolve({ ok: false, error: 'Camera address is missing or not valid' });
    const body = viscaCmd(String(o.cmd || '').toLowerCase(), o);
    if (!body) return resolve({ ok: false, error: 'Unknown PTZ command' });
    const proto = ['sony', 'udp', 'tcp'].includes(o.proto) ? o.proto : 'sony';
    const port = clampInt(o.port, 1, 65535, proto === 'sony' ? 52381 : proto === 'udp' ? 1259 : 5678);
    let pkt = hex(body);
    if (proto === 'sony') {
      const key = host + ':' + port, seq = ((viscaSeq.get(key) || 0) + 1) >>> 0; viscaSeq.set(key, seq);
      const h = Buffer.alloc(8); h.writeUInt16BE(0x0100, 0); h.writeUInt16BE(body.length, 2); h.writeUInt32BE(seq, 4);
      pkt = Buffer.concat([h, pkt]);
    }
    if (proto === 'tcp') {
      const s = require('net').connect({ host, port, timeout: 1500 }, () => { s.end(pkt); resolve({ ok: true }); });
      s.on('error', e => resolve({ ok: false, error: e.message })); s.on('timeout', () => { s.destroy(); resolve({ ok: false, error: 'Camera did not answer' }); });
      return;
    }
    const u = dgram.createSocket('udp4');
    u.send(pkt, port, host, err => { u.close(); resolve(err ? { ok: false, error: err.message } : { ok: true }); });
  });
}

/* ---------------- HTTP API ---------------- */
async function api(req, res, u, route) {
  const q = u.searchParams;
  if (route === 'info') return sendJson(res, info());
  if (route === 'sys') return sendJson(res, await sysLoad());
  if (route === 'web' || route === 'web-check' || route === 'web-copy') return web(req, res, q, route);
  if (route === 'page' && req.method === 'POST') {
    if (!ownPage(req)) return send(res, 403, 'Only the studio can open pages');
    if (!webPages) return sendJson(res, { ok: false, error: 'Web pages need the Tally Studio desktop app. In a web browser, use Screen share and choose a tab.' });
    let o; try { o = JSON.parse((await readBody(req, 8192)).toString('utf8')); } catch { return send(res, 400, 'Not JSON'); }
    return sendJson(res, await webPages(o));
  }
  if (route === 'titles' || route.startsWith('title-')) return titles(req, res, q, route);
  if (route === 'sets' || route.startsWith('set-')) return sets(req, res, q, route);
  if (route === 'update' && req.method === 'POST') {
    if (!ownPage(req)) return send(res, 403, 'Only the studio can do that');
    return sendJson(res, updates ? await updates(q.get('do')) : { state: 'off' });
  }
  if (route === 'netin') return netIn(req, res, q);
  if (route === 'netin-error') { const st = netins.get(String(q.get('id') || '')); return sendJson(res, { error: st ? st.err.trim().split('\n').slice(-2).join(' ') : '' }); }
  if (route === 'ptz' && req.method === 'POST') {
    if (!isLocal(req.socket.remoteAddress || '')) return send(res, 403, 'PTZ control is only allowed from the studio');
    let o; try { o = JSON.parse((await readBody(req, 4096)).toString('utf8')); } catch { return send(res, 400, 'Not JSON'); }
    return sendJson(res, await ptzSend(o));
  }
  if (route === 'state') return sendJson(res, hub.state || {});
  if (route === 'tally') return sendJson(res, hub.tally || { program: [], preview: [] });
  if (route === 'media' && req.method === 'GET') return sendJson(res, await listDir(DIRS.media, '/media/'));
  if (route === 'recordings' && req.method === 'GET') return sendJson(res, await listDir(DIRS.rec, '/recordings/'));
  if (route === 'upload' && (req.method === 'PUT' || req.method === 'POST')) {
    if (!isLocal(req.socket.remoteAddress || '')) return send(res, 403, 'Uploads are only allowed from this computer');
    const dir = q.get('dir') === 'rec' ? DIRS.rec : DIRS.media;
    const name = uniqueFile(dir, cleanName(q.get('name'), 'upload.bin'));
    const file = path.join(dir, name);
    const ws = fs.createWriteStream(file);
    req.pipe(ws);
    ws.on('finish', () => sendJson(res, { name, url: (dir === DIRS.rec ? '/recordings/' : '/media/') + encodeURIComponent(name) }));
    ws.on('error', e => send(res, 500, e.message));
    return;
  }
  if (route.startsWith('replay-')) return replays(req, res, q, route);
  if (route === 'projects') {
    const list = (await fsp.readdir(DIRS.proj)).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)).sort();
    return sendJson(res, list);
  }
  if (route === 'project') {
    const name = cleanName(q.get('name') || 'autosave', 'autosave').replace(/\.json$/i, '');
    const file = path.join(DIRS.proj, name + '.json');
    if (req.method === 'GET') {
      try { return send(res, 200, await fsp.readFile(file), 'application/json; charset=utf-8'); }
      catch { return send(res, 404, 'No such project'); }
    }
    if (req.method === 'POST' || req.method === 'PUT') {
      if (!isLocal(req.socket.remoteAddress || '')) return send(res, 403, 'Projects can only be saved from this computer');
      const body = await readBody(req);
      try { JSON.parse(body.toString('utf8')); } catch { return send(res, 400, 'Not JSON'); }
      await fsp.writeFile(file, body);
      return sendJson(res, { ok: true, name });
    }
    if (req.method === 'DELETE') {
      if (!isLocal(req.socket.remoteAddress || '')) return send(res, 403, 'Not allowed');
      try { await fsp.unlink(file); } catch { }
      return sendJson(res, { ok: true });
    }
  }
  return send(res, 404, 'Unknown API route');
}
// function API: /api/?Function=Cut&Input=3&Value=...
function apiFunction(req, res, u) {
  const args = {};
  let fn = '', pin = '';
  for (const [k, v] of u.searchParams) {
    const lk = k.toLowerCase();
    if (lk === 'function' || lk === 'fn') fn = v;
    else if (lk === 'pin') pin = v;
    else args[k] = v;
  }
  if (!fn) return sendJson(res, { name: 'Tally Studio', state: hub.state || {}, hint: 'Call /api/?Function=Cut or see /studio/ Help for all functions' });
  if (cfg.pin && pin !== String(cfg.pin) && !isLocal(req.socket.remoteAddress || '')) return send(res, 403, 'Wrong or missing Pin');
  const n = toStudio({ t: 'cmd', fn, args, from: 'http' });
  if (!n) return send(res, 503, 'The studio is not open');
  send(res, 200, 'Function completed successfully.', 'text/plain; charset=utf-8', { 'Access-Control-Allow-Origin': '*' });
}

async function handle(req, res) {
  try {
    const u = new URL(req.url, 'http://local');
    const p = decodeURIComponent(u.pathname);
    if (p === '/api' || p === '/api/') return apiFunction(req, res, u);
    if (p.startsWith('/api/')) return await api(req, res, u, p.slice(5).replace(/\/$/, ''));
    if (p.startsWith('/media/')) { const f = safeJoin(DIRS.media, p.slice(7)); return f ? sendFile(req, res, f) : send(res, 404, 'Not found'); }
    if (p.startsWith('/mytitles/')) { const f = safeJoin(DIRS.titles, p.slice(10)); return f && TITLE_FILE.test(f) ? sendFile(req, res, f) : send(res, 404, 'Not found'); }
    if (p.startsWith('/mysets/')) { const f = safeJoin(DIRS.sets, p.slice(8)); return f && SET_FILE.test(f) ? sendFile(req, res, f) : send(res, 404, 'Not found'); }
    if (p.startsWith('/replays/')) { const f = safeJoin(DIRS.replays, p.slice(9)); return f ? sendFile(req, res, f) : send(res, 404, 'Not found'); }
    if (p.startsWith('/recordings/')) { const f = safeJoin(DIRS.rec, p.slice(12)); return f ? sendFile(req, res, f) : send(res, 404, 'Not found'); }
    if (SEA) {
      // pages packed inside the .exe
      const key = 'public' + (p.endsWith('/') ? p + 'index.html' : p);
      const data = asset(key);
      if (data) return send(res, 200, data, MIME[path.extname(key).toLowerCase()] || 'application/octet-stream', { 'Cache-Control': 'no-cache' });
      if (ASSETS.has('public' + p + '/index.html')) { res.writeHead(302, { Location: p + '/' + u.search }); return res.end(); }
      return send(res, 404, 'Not found');
    }
    const f = safeJoin(DIRS.pub, p);
    if (!f) return send(res, 404, 'Not found');
    let st = null; try { st = await fsp.stat(f); } catch { }
    if (st && st.isDirectory() && !p.endsWith('/')) { res.writeHead(302, { Location: p + '/' + u.search }); return res.end(); }
    return sendFile(req, res, f);
  } catch (e) {
    try { send(res, 500, String((e && e.message) || e)); } catch { }
  }
}
function onUpgrade(req, socket) {
  if (!req.url.startsWith('/ws')) { socket.destroy(); return; }
  wsAccept(req, socket, onClient);
}


/* ---------------- Wi-Fi discovery: announce this studio so Tally Switcher can find it ---------------- */
function broadcastAddrs() {
  const out = new Set(['255.255.255.255']);
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) {
    if (a.family !== 'IPv4' || a.internal || !a.netmask) continue;
    const ip = a.address.split('.').map(Number), mask = a.netmask.split('.').map(Number);
    out.add(ip.map((b, i) => (b & mask[i]) | (~mask[i] & 255)).join('.'));
  }
  return [...out];
}
function startBeacon() {
  if (!cfg.discoveryPort) return;
  const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  sock.on('error', () => { });
  sock.bind(0, () => {
    try { sock.setBroadcast(true); } catch { }
    const tick = () => {
      const msg = Buffer.from(JSON.stringify({ app: 'tally-studio', id: INSTANCE, ips: lanIps(), name: cfg.name || os.hostname(), port: cfg.port, pin: !!cfg.pin, studio: counts().studio > 0 }));
      for (const addr of broadcastAddrs()) sock.send(msg, cfg.discoveryPort, addr, () => { });
    };
    tick();
    setInterval(tick, 2000).unref();
  });
}

/* ---------------- start ---------------- */
let httpsUp = false;
const httpServer = http.createServer(handle);
httpServer.on('upgrade', onUpgrade);
httpServer.on('error', e => {
  fatal(e.code === 'EADDRINUSE' ? `\n  Port ${cfg.port} is already in use. Is Tally Studio already running? Or change "port" in config.json.\n` : String(e && e.stack || e));
});
httpServer.listen(cfg.port, cfg.host, () => {
  startBeacon();
  const cert = ensureCert();
  const ips = lanIps();
  const banner = () => {
    console.log('\n  TALLY STUDIO is running\n');
    console.log(`  Studio (open on this computer):  http://localhost:${cfg.port}/studio/`);
    for (const ip of ips) {
      console.log(`  Remote control (phone/tablet):   http://${ip}:${cfg.port}/remote/`);
      console.log(`  Tally Switcher connects to:      ${ip}:${cfg.port}`);
      if (httpsUp) console.log(`  Remote guest camera:             https://${ip}:${cfg.httpsPort}/guest/`);
    }
    console.log(`  HTTP API:                        http://localhost:${cfg.port}/api/?Function=Cut`);
    console.log(`  FFmpeg: ${FF.ok ? FF.version : 'not found (streaming disabled, recording saves WebM)'}`);
    if (!httpsUp) console.log('  HTTPS: off (guests on other devices need it for their camera)');
    if (cfg.pin) console.log('  Remote PIN is set in config.json');
    console.log(SEA ? '\n  Close this window to stop Tally Studio.\n' : '\n  Press Ctrl+C to stop.\n');
    if (SEA && !EMBED && cfg.openBrowser !== false && !banner.opened) { banner.opened = true; openBrowser(`http://localhost:${cfg.port}/studio/`); }
    if (!banner.ready) { banner.ready = true; events.emit('ready', addresses()); }
  };
  if (cert) {
    const s = https.createServer(cert, handle);
    s.on('upgrade', onUpgrade);
    s.on('error', e => { console.error('HTTPS server:', e.message); banner(); });
    s.listen(cfg.httpsPort, cfg.host, () => { httpsUp = true; banner(); });
  } else banner();
});
function shutdown() {
  if (outs.stream) stopStream();
  if (outs.record) stopRecord();
  if (outs.mc && outs.mc.size) stopMulti();
  if (EMBED) return new Promise(r => setTimeout(r, 1500));
  setTimeout(() => process.exit(0), 1500);
}
if (!EMBED) {
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

/* ---------------- for the desktop app ---------------- */
function addresses() {
  const ips = lanIps();
  return {
    port: cfg.port, httpsPort: httpsUp ? cfg.httpsPort : 0, ips, pin: !!cfg.pin, ffmpeg: FF.ok ? FF.version : '', ffmpegPath: FF.ok ? FF.bin : '', ffmpegBundled: FF.bundled,
    studio: `http://localhost:${cfg.port}/studio/`,
    remote: ips.map(ip => `http://${ip}:${cfg.port}/remote/`),
    switcher: ips.map(ip => `${ip}:${cfg.port}`),
    guest: httpsUp ? ips.map(ip => `https://${ip}:${cfg.httpsPort}/guest/`) : []
  };
}
module.exports = {
  events, cfg, DIRS, cfgFile, addresses, shutdown, setEngine, setWebPages, setUpdates,
  busy: () => ({ stream: !!outs.stream, record: !!outs.record, multi: outs.mc ? outs.mc.size : 0 })
};
