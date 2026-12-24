// Runs the C++ video engine (engine/tally-engine.cpp) and passes it pictures from the hidden output window.
// The messages are described at the top of tally-engine.cpp.
'use strict';
const { spawn } = require('child_process'), fs = require('fs'), EventEmitter = require('events');
const u32 = (...v) => { const b = Buffer.alloc(4 * v.length); v.forEach((n, i) => b.writeUInt32LE(n >>> 0, i * 4)); return b; };

class Engine extends EventEmitter {
  constructor(exe) {
    super();
    this.exe = exe; this.info = { ok: false, why: 'Starting' }; this.proc = null; this.jobs = new Map(); this.next = 0;
    this.held = new Map(); this.seq = 0; this.src = null; this.win = null; this.crashes = 0; this.lastPaint = 0; this.paints = 0; this.full = 0;
    this.run();
  }
  run() {
    if (!fs.existsSync(this.exe)) { this.info = { ok: false, why: 'The video engine is missing from the app folder.' }; return; }
    const p = this.proc = spawn(this.exe, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    let parts = [], have = 0, need = 4, len = 0;
    p.stdout.on('data', d => {
      parts.push(d); have += d.length;
      while (have >= need) {
        const all = parts.length === 1 ? parts[0] : Buffer.concat(parts), msg = all.subarray(0, need), rest = all.subarray(need);
        parts = rest.length ? [rest] : []; have = rest.length;
        if (!len) { len = need = msg.readUInt32LE(0); } else { len = 0; need = 4; this.message(String.fromCharCode(msg[0]), msg.subarray(1)); }
      }
    });
    p.stdin.on('error', () => { });
    p.on('error', e => { this.info = { ok: false, why: e.message }; this.gone(p, e.message); });
    p.on('exit', () => this.gone(p, 'The video engine stopped unexpectedly.'));
  }
  gone(p, why) {
    if (this.proc !== p) return;
    this.proc = null;
    for (const t of this.held.values()) try { t.release(); } catch { }
    this.held.clear();
    for (const [id, j] of [...this.jobs]) this.finish(id, j, false, why);
    if (this.closed) return;
    if (++this.crashes <= 3) setTimeout(() => { if (!this.closed && !this.proc) this.run(); }, 500);
    else { this.info = { ok: false, why }; this.emit('info', this.info); }
  }
  message(type, b) {
    if (type === 'R') { const s = b.readUInt32LE(0), t = this.held.get(s); if (t) { this.held.delete(s); try { t.release(); } catch { } } }
    else if (type === 'D') { const j = this.jobs.get(b[0]); if (j) j.data(b.subarray(1)); }
    else if (type === 'T') { const j = this.jobs.get(b[0]); if (j) j.stats = { encoded: b.readUInt32LE(1), repeated: b.readUInt32LE(5), dropped: b.readUInt32LE(9) }; if (j && this.jobs.size) this.emit('stats', j.stats, b[0]); }
    else if (type === 'E') { const j = this.jobs.get(b[0]); if (j) this.finish(b[0], j, !!b[1], b.subarray(2).toString('utf8')); }
    else if (type === 'L') console.log('Video engine: ' + b.toString('utf8'));
    else if (type === 'H') { try { this.info = JSON.parse(b.toString('utf8')); } catch { } this.emit('info', this.info); }
  }
  finish(id, j, ok, msg) {
    this.jobs.delete(id); clearInterval(j.watch);
    if (!this.jobs.size) { this.src = null; if (this.win && !this.win.isDestroyed()) this.win.webContents.stopPainting(); }
    if (j.stats) console.log(`Video engine: ${j.stats.encoded} pictures, ${j.stats.repeated} repeated, ${j.stats.dropped} skipped; ${this.paints} drawn, ${this.full} while busy`); this.paints = this.full = 0;
    j.ended = true; j.waiters.splice(0).forEach(f => f());
    if (!ok && !j.asked) j.fail(msg || 'The video engine stopped.');
  }
  send(type, ...bufs) {
    if (!this.proc) return;
    const n = bufs.reduce((a, b) => a + b.length, 1), h = Buffer.alloc(5); h.writeUInt32LE(n, 0); h[4] = type.charCodeAt(0);
    this.proc.stdin.write(Buffer.concat([h, ...bufs]));
  }
  // the hidden window whose picture is encoded
  attach(win) {
    this.win = win; const wc = win.webContents;
    wc.on('paint', e => {
      const t = e.texture; if (!t) return;
      const { codedSize: s, handle } = t.textureInfo, src = this.src;
      // skip pictures from before the window reached its new size, and do not fall behind when the chip is busy
      if (src) this.paints++; if (src && this.held.size >= 5) this.full++;
      if (!src || !this.proc || this.held.size >= 5 || s.width < src.w || s.height < src.h) return t.release();
      this.lastPaint = Date.now(); const seq = ++this.seq >>> 0; this.held.set(seq, t);
      this.send('F', u32(seq, process.pid), handle.ntHandle, u32(src.w, src.h));
    });
    wc.setFrameRate(60); wc.stopPainting();
  }
  // o: srcW, srcH (program), w, h, fps, kbit, cbr. data(buffer) gets the Matroska stream; fail(text) is called if it breaks.
  start(o, data, fail) {
    if (!this.proc || !this.info.ok) { setImmediate(() => fail(this.info.why || 'The video engine is not running.')); return null; }
    let id; do id = this.next = (this.next % 200) + 1; while (this.jobs.has(id));
    const j = { data, fail, stats: null, waiters: [], asked: false, ended: false, watch: null }, t0 = Date.now(); this.jobs.set(id, j);
    if (this.win && !this.win.isDestroyed()) {
      if (!this.src || this.src.w !== o.srcW || this.src.h !== o.srcH) { this.src = { w: o.srcW, h: o.srcH }; this.win.setContentSize(o.srcW, o.srcH); }
      if (!this.win.webContents.isPainting()) this.win.webContents.startPainting();
    }
    const flags = Buffer.from([o.cbr ? 1 : 0, 1]);
    this.send('S', Buffer.from([id]), u32(o.w, o.h, o.fps, o.kbit), flags);
    // a second output that starts while the window is still changing size can leave it without new pictures: wake it up
    let woke = t0;
    j.watch = setInterval(() => { const now = Date.now(); if (now - Math.max(this.lastPaint, woke) > 900) { woke = now; this.wake(); }
      if (now - Math.max(this.lastPaint, t0) > 6000) { this.send('X', Buffer.from([id])); this.finish(id, j, false, 'No picture reached the video engine.'); } }, 300);
    return {
      audio: b => { if (!j.ended) this.send('A', Buffer.from([id]), b); },
      stats: () => j.stats,
      stop: () => new Promise(done => {
        if (j.ended) return done();
        j.asked = true; j.waiters.push(done); this.send('X', Buffer.from([id]));
        setTimeout(() => { if (!j.ended) this.finish(id, j, false, ''); }, 6000).unref();
      })
    };
  }
  wake() {
    if (!this.win || this.win.isDestroyed() || !this.src) return;
    const wc = this.win.webContents, { w, h } = this.src; console.log('Video engine: no new pictures, waking the output window');
    wc.stopPainting(); this.win.setContentSize(w, h); wc.startPainting(); wc.invalidate();
  }
  close() { this.closed = true; if (this.proc) try { this.proc.stdin.end(); } catch { } }
}
module.exports = Engine;
