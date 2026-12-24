// Web browser inputs: each one is a page in a hidden window, which the studio captures with its sound.
'use strict';
const { BrowserWindow, session, screen } = require('electron');

const LOAD_WAIT = 12000;
class WebPages {
  constructor({ icon, blocked }) { this.icon = icon; this.blocked = blocked; this.pages = new Map(); this.making = false; this.ready = false; }
  setup() {
    if (this.ready) return; this.ready = true;
    // their own cookies and sign-ins, kept between shows and apart from the studio; no camera, microphone, screen or downloads
    const ses = session.fromPartition('persist:web');
    // The studio capturing a page is asked as if the page wanted it, so it is allowed once, straight after opening, and never
    // for a page whose own scripts have tried it. If a script gets in first, the studio is refused and closes the page.
    ses.setPermissionRequestHandler((wc, perm, cb) => {
      const p = [...this.pages.values()].find(q => !q.win.isDestroyed() && q.win.webContents === wc);
      if (perm !== 'display-capture' || !p) return cb(false);
      const ok = Date.now() < p.capture;
      p.capture = -1;
      cb(ok);
    });
    ses.webRequest.onHeadersReceived((d, cb) => {
      const h = Object.fromEntries(Object.entries(d.responseHeaders || {}).filter(([k]) => k.toLowerCase() !== 'permissions-policy'));
      cb({ responseHeaders: { ...h, 'Permissions-Policy': ['camera=(), microphone=(), geolocation=()'] } });
    });
    ses.setPermissionCheckHandler(() => false);
    ses.on('will-download', e => e.preventDefault());
    ses.setUserAgent(ses.getUserAgent().replace(/\s(Electron|tally-studio|Tally Studio)\/\S+/gi, '')); // some sites turn unknown apps away
  }
  allowed(url) { return /^https?:\/\//i.test(url) && !this.blocked(url); }
  async run(o, studio) {
    const key = String(o.key || '').slice(0, 60), p = this.pages.get(key);
    if (o.cmd === 'open') return this.open(key, o, studio);
    if (o.cmd === 'close') { this.close(key); return { ok: true }; }
    if (!p) return { ok: false, error: 'This page is not open.' };
    const wc = p.win.webContents;
    if (o.cmd === 'reload') wc.reloadIgnoringCache();
    else if (o.cmd === 'back') { if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack(); }
    else if (o.cmd === 'zoom') { p.zoom = this.zoom(o.zoom); this.fit(p); }
    else if (o.cmd === 'show') { p.shown = true; this.fit(p); p.win.center(); p.win.show(); p.win.focus(); }
    else return { ok: false, error: 'Unknown command' };
    return { ok: true, url: wc.getURL() };
  }
  zoom(z) { return Math.min(4, Math.max(0.25, Number(z) || 1)); }
  async open(key, o, studio) {
    if (!this.allowed(o.url)) return { ok: false, error: 'That page can\'t be opened here. Use an address that starts with https://' };
    this.setup(); this.close(key);
    const size = (v, d) => Math.min(3840, Math.max(160, Math.round(Number(v) || d)));
    const p = { w: size(o.w, 1280), h: size(o.h, 720), zoom: this.zoom(o.zoom), shown: false, win: null, capture: 0 };
    this.making = true;
    try {
      p.win = new BrowserWindow({
        show: false, width: p.w, height: p.h, useContentSize: true, enableLargerThanScreen: true, maximizable: false, fullscreenable: false, autoHideMenuBar: true,
        title: 'Web page', icon: this.icon, backgroundColor: '#ffffff',
        webPreferences: { partition: 'persist:web', contextIsolation: true, sandbox: true, backgroundThrottling: false }
      });
    } finally { this.making = false; }
    this.pages.set(key, p);
    const wc = p.win.webContents;
    p.win.setMenu(null);
    wc.setAudioMuted(true); // heard through the studio's mixer, not twice
    // closing the window after using the page only hides it again
    p.win.on('close', e => { e.preventDefault(); p.shown = false; p.win.hide(); this.fit(p); });
    wc.setWindowOpenHandler(({ url }) => { if (this.allowed(url)) wc.loadURL(url).catch(() => { }); return { action: 'deny' }; });
    const guard = (e, url) => { if (!this.allowed(url || e.url)) e.preventDefault(); };
    wc.on('will-navigate', guard); wc.on('will-redirect', guard);
    wc.on('did-navigate', () => this.fit(p));
    wc.on('render-process-gone', () => setTimeout(() => { if (this.pages.get(key) === p) wc.reload(); }, 1000));
    // a slow page may finish loading later; one that can't be reached is reported
    const problem = await Promise.race([wc.loadURL(o.url).then(() => '', e => e.code || e.message), new Promise(r => setTimeout(r, LOAD_WAIT, ''))]);
    if (this.pages.get(key) !== p) return { ok: false, error: 'Closed' };
    if (problem && problem !== 'ERR_ABORTED') {
      this.close(key);
      return { ok: false, error: /NAME_NOT|INTERNET|CONNECTION|TIMED|ADDRESS/.test(problem) ? 'The page could not be reached. Check the address and the internet connection.' : `The page could not be opened (${problem}).` };
    }
    this.fit(p); if (p.capture === 0) p.capture = Date.now() + 5000;
    return { ok: true, source: wc.getMediaSourceId(studio) };
  }
  // off screen a page has its full size; shown for clicking, it is scaled to fit the monitor with the same layout
  fit(p) {
    if (p.win.isDestroyed()) return;
    let k = 1;
    if (p.shown) { const a = screen.getDisplayMatching(p.win.getBounds()).workAreaSize; k = Math.min(1, a.width * 0.92 / p.w, (a.height - 40) * 0.92 / p.h); }
    p.win.setContentSize(Math.round(p.w * k), Math.round(p.h * k));
    p.win.webContents.setZoomFactor(Math.max(0.1, p.zoom * k));
  }
  close(key) { const p = this.pages.get(key); if (!p) return; this.pages.delete(key); if (!p.win.isDestroyed()) p.win.destroy(); }
  closeAll() { for (const k of [...this.pages.keys()]) this.close(k); }
}
module.exports = WebPages;
