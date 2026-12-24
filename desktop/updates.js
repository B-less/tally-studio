// Updates of the installed app. New versions are fetched in the background from this repository's GitHub releases
// (package.json, build.publish), only the parts that changed. Nothing is ever installed while the studio is in use:
// it happens when the user presses Restart, or the next time the app is closed.
'use strict';
const FIRST = 15e3, EVERY = 4 * 3600e3, LOOK = 5e3;

class Updates {
  // busy(): recording or streaming now. show(state): tell the studio page. restart(install): close properly, then install()
  constructor({ app, busy, show, restart, fs, path }) {
    Object.assign(this, { app, busy, show, restart, timer: null, token: null, next: 0 });
    this.portable = !!process.env.PORTABLE_EXECUTABLE_DIR;
    this.state = { state: 'idle', version: '', current: app.getVersion(), note: '' };
    const conf = path.join(process.resourcesPath || '', 'app-update.yml');
    this.on = app.isPackaged && process.platform === 'win32' && fs.existsSync(conf);
    if (this.on) {
      const m = /owner:\s*(\S+)[\s\S]*?repo:\s*(\S+)|repo:\s*(\S+)[\s\S]*?owner:\s*(\S+)/.exec(fs.readFileSync(conf, 'utf8'));
      this.page = m ? `https://github.com/${m[1] || m[4]}/${m[2] || m[3]}/releases/latest` : '';
    }
  }
  set(state, more = {}) { this.state = { ...this.state, note: '', percent: undefined, ...more, state, portable: this.portable }; this.show(this.state); }
  start() {
    if (!this.on) return;
    const { autoUpdater, CancellationToken } = require('electron-updater');
    this.up = autoUpdater; this.Token = CancellationToken;
    // only for the update test on this computer (see .github/workflows/update-test.yml)
    const test = process.env.TALLY_UPDATE_TEST; if (test && /^http:\/\/127\.0\.0\.1:\d+\/?$/.test(test)) this.up.setFeedURL({ provider: 'generic', url: test });
    Object.assign(this.up, { autoDownload: false, autoInstallOnAppQuit: true, autoRunAppAfterInstall: true, allowDowngrade: false, logger: null });
    this.up.on('download-progress', p => { if (this.token) this.set('downloading', { percent: Math.round(p.percent) }); });
    this.up.on('error', () => { }); // each call reports its own
    this.next = Date.now() + (test ? 1000 : FIRST);
    this.timer = setInterval(() => this.tick(), test ? 500 : LOOK); if (this.timer.unref) this.timer.unref();
  }
  // The internet connection belongs to the show: no checks or downloads while streaming or recording.
  tick() {
    if (this.busy()) { if (this.token) { this.token.cancel(); this.token = null; this.set('waiting'); this.next = Date.now() + 60e3; } return; }
    if (Date.now() >= this.next && !this.working) this.check(false);
  }
  async check(asked) {
    if (!this.on) return { ...this.state, state: 'off' };
    if (this.working || this.state.state === 'ready') return this.state;
    if (asked && this.busy()) return { ...this.state, note: 'Updates wait until recording and streaming have stopped.' };
    this.working = true; this.next = Date.now() + EVERY;
    try {
      if (asked) this.set('checking');
      const r = await this.up.checkForUpdates();
      if (!r || !r.isUpdateAvailable) { this.set('idle', { version: '' }); return { ...this.state, note: 'latest' }; }
      const version = r.updateInfo.version;
      if (this.portable) { this.set('available', { version }); return this.state; } // the portable app can't replace itself
      this.fetch(version); return this.state;
    } catch (e) {
      console.error('Update check:', e.message); this.next = Date.now() + 1800e3; this.set('idle');
      return { ...this.state, note: 'The update service could not be reached. Check the internet connection and try again.' };
    } finally { this.working = false; }
  }
  async fetch(version) {
    const token = this.token = new this.Token(); this.set('downloading', { version, percent: 0 });
    try { await this.up.downloadUpdate(token); if (this.token === token) this.set('ready', { version }); }
    catch (e) { if (this.token === token) { console.error('Update download:', e.message); this.next = Date.now() + 1800e3; this.set('idle'); } }
    finally { if (this.token === token) this.token = null; }
  }
  // Windows is shutting down: an installer started now could be stopped halfway
  hold() { if (this.up) this.up.autoInstallOnAppQuit = false; }
  // asks about unsaved work and running recordings like closing does; silent install, then the app opens again
  install() { if (this.state.state === 'ready') return this.restart(() => this.up.quitAndInstall(true, true)); }
}
module.exports = Updates;
