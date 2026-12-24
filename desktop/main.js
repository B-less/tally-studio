// Tally Studio desktop app: runs the studio server inside the app and shows the studio in its own window.
// Settings, media, recordings and projects are kept in C:\Users\<you>\Tally Studio.
'use strict';
const { app, BrowserWindow, Menu, dialog, shell, session, desktopCapturer, ipcMain, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const Engine = require('./engine.js');
const WebPages = require('./webpages.js');
const Updates = require('./updates.js');

app.setAppUserModelId('app.tally.studio');
if (!app.requestSingleInstanceLock()) { app.quit(); return; }

// The studio mixes video in its page: keep it running at full speed when minimised or covered.
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// Settings, media, recordings and projects: C:\Users\<you>\Tally Studio. Not Documents: Windows' ransomware
// protection (Controlled folder access) blocks new apps from writing there. If the home folder can't be
// written either, the app's own AppData folder is used. Set TALLY_DATA to use another folder or disk.
function writable(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const t = path.join(dir, '.write-test');
    fs.writeFileSync(t, 'ok');
    fs.unlinkSync(t);
    return true;
  } catch { return false; }
}
const DATA = [process.env.TALLY_DATA, path.join(app.getPath('home'), 'Tally Studio'), app.getPath('userData')].filter(Boolean).find(writable) || app.getPath('userData');
process.env.TALLY_EMBED = '1';
process.env.TALLY_DATA = DATA;

const ICON = path.join(__dirname, 'icon.ico');
const BG = '#0D0F10';
let server = null, info = null, startError = '', win = null, quitting = false;

try {
  server = require('../server.js');
  server.events.once('ready', a => { info = a; if (win) showStudio(); });
  server.events.on('fatal', msg => { startError = msg; if (app.isReady()) failed(); });
} catch (e) {
  startError = String(e && e.stack || e);
}

function failed() {
  dialog.showErrorBox('Tally Studio could not start', startError +
    '\n\nIf Tally Studio (or TallyStudio.exe) is already running, close it first. Settings are in ' + path.join(DATA, 'config.json') + '.');
  quitting = true;
  app.exit(1);
}

const localPorts = () => server ? [String(server.cfg.port), String(server.cfg.httpsPort)] : [];
function isLocal(url) {
  try {
    const u = new URL(url);
    return (u.hostname === 'localhost' || u.hostname === '127.0.0.1') && localPorts().includes(u.port || (u.protocol === 'https:' ? '443' : '80'));
  } catch { return false; }
}

// pages of the Web browser input. The studio itself can't be one: two studios would fight over the show.
const pages = new WebPages({ icon: path.join(__dirname, 'icon.ico'), blocked: url => { try { return isLocal(url) && new URL(url).pathname.startsWith('/studio'); } catch { return true; } } });
if (server) server.setWebPages(o => (win ? pages.run(o, win.webContents) : { ok: false, error: 'The studio is closed.' }));

/* ---------------- updates ---------------- */
const updates = new Updates({
  app, fs, path,
  busy: () => { const b = server ? server.busy() : {}; return !!(b.record || b.stream || b.multi); },
  show: s => { if (win && isLocal(win.webContents.getURL())) win.webContents.executeJavaScript(`window.TallyStudio && TallyStudio.showUpdate && TallyStudio.showUpdate(${JSON.stringify(s)})`).catch(() => { }); },
  restart: install => tryClose(install)
});
if (server) server.setUpdates(async cmd => {
  if (cmd === 'install') { setImmediate(() => updates.install()); return updates.state; }
  if (cmd === 'page') { if (updates.page) shell.openExternal(updates.page); return updates.state; }
  return updates.state;
});
async function checkUpdates() {
  const s = await updates.check(true), v = `You have Tally Studio ${app.getVersion()}.`;
  const say = (message, detail, buttons = ['OK']) => dialog.showMessageBox(win, { type: 'info', title: 'Updates', noLink: true, message, detail, buttons, defaultId: 0, cancelId: buttons.length - 1 });
  if (s.state === 'off') return say('Updates are not set up in this version.', v);
  if (s.state === 'ready') { if ((await say(`Tally Studio ${s.version} is ready to install.`, 'The app closes and opens again. If you choose Later, it is installed when you close the app.', ['Restart now', 'Later'])).response === 0) updates.install(); return; }
  if (s.state === 'available') { if ((await say(`Tally Studio ${s.version} is available.`, 'The portable app can\'t update itself. Download the new one, or use the installer once to get updates by themselves.', ['Open the download page', 'Later'])).response === 0 && updates.page) shell.openExternal(updates.page); return; }
  if (s.state === 'downloading') return say(`Downloading Tally Studio ${s.version}.`, 'You can keep working. The bottom line of the studio shows when it is ready.');
  return say(s.note === 'latest' ? 'Tally Studio is up to date.' : 'No update was installed.', s.note === 'latest' ? v : s.note || v);
}

/* ---------------- windows ---------------- */
const pageOptions = extra => Object.assign({
  backgroundColor: BG, icon: ICON,
  webPreferences: { contextIsolation: true, sandbox: true, backgroundThrottling: false, spellcheck: false }
}, extra);

/* The C++ video engine reads program from a hidden window's shared graphics texture. That hidden window opens the studio
   window (not the other way round: a hidden child window gets no shared texture), so the two share one process and the
   studio can draw into it directly. Without the engine the studio opens on its own and records with the browser's encoder. */
const ENGINE_EXE = [path.join(process.resourcesPath || '', 'engine', 'tally-engine.exe'), path.join(__dirname, '..', 'vendor', 'engine', 'tally-engine.exe')].find(f => fs.existsSync(f));
let engine = null, output = null, splash = null;
const MAIN = { width: 1600, height: 960, minWidth: 1024, minHeight: 640, show: false, title: 'Tally Studio' };
function openWithEngine() {
  splash = new BrowserWindow({ width: 420, height: 300, frame: false, resizable: false, show: false, backgroundColor: BG, icon: ICON, title: 'Tally Studio' });
  splash.once('ready-to-show', () => splash && splash.show());
  splash.loadFile(path.join(__dirname, 'loading.html'));
  const go = async () => {
    try {
      engine = new Engine(ENGINE_EXE); server.setEngine(engine);
      output = new BrowserWindow({ width: 1280, height: 720, show: false, frame: false, skipTaskbar: true, enableLargerThanScreen: true, title: 'Tally output',
        webPreferences: Object.assign(pageOptions().webPreferences, { offscreen: { useSharedTexture: true, deviceScaleFactor: 1 } }) });
      engine.attach(output);
      output.webContents.setWindowOpenHandler(() => ({ action: 'allow', createWindow: o => {
        win = new BrowserWindow(Object.assign({}, o, pageOptions(MAIN), { x: undefined, y: undefined, webPreferences: Object.assign({}, o.webPreferences, pageOptions().webPreferences, { offscreen: false }) }));
        prepare(); return win.webContents;
      } }));
      const base = `http://localhost:${server.cfg.port}`;
      await output.loadURL(base + '/engine/output.html');
      if (!await output.webContents.executeJavaScript(`!!window.open(${JSON.stringify(info.studio)}, 'tally-studio')`, true) || !win) throw new Error('no window');
      afterOpen();
    } catch (e) { // anything wrong here must not keep the studio from opening
      console.error('Video engine:', e.message);
      if (!win) { win = new BrowserWindow(pageOptions(MAIN)); prepare(); showStudio(); }
    }
  };
  if (info) go(); else server.events.once('ready', () => setImmediate(go));
}
function prepare() {
  win.once('ready-to-show', () => { win.maximize(); win.show(); if (splash) { splash.destroy(); splash = null; } });
  win.on('close', onClose);
  win.webContents.on('did-finish-load', () => setTimeout(() => updates.show(updates.state), 1500));
  win.on('query-session-end', () => { quitting = true; updates.hold(); }); // Windows is shutting down: the autosave has the setup
  win.webContents.on('did-start-navigation', e => { if (e.isMainFrame && !e.isSameDocument) pages.closeAll(); }); // a reloaded studio opens them again
  win.on('closed', () => { win = null; pages.closeAll(); if (engine) engine.close(); if (output && !output.isDestroyed()) output.destroy(); });
}
function createWindow() {
  if (ENGINE_EXE && server.cfg.engine !== false) return openWithEngine();
  win = new BrowserWindow(pageOptions(MAIN));
  prepare();
  win.loadFile(path.join(__dirname, 'loading.html'));
  if (info) showStudio();
}

function showStudio() {
  if (!win) return;
  win.loadURL(info.studio);
  afterOpen();
}
function afterOpen() {
  Promise.resolve(info.ffmpeg ? null : ffmpegNotice()).then(() => setTimeout(firewallCheckAtStart, 2500));
}

function openPage(url, title, size = [1100, 760]) {
  const w = new BrowserWindow(pageOptions({ width: size[0], height: size[1], title, autoHideMenuBar: true }));
  w.setMenu(null);
  w.loadURL(url);
  return w;
}

// pop-ups from the studio (external output, multiview, vertical, replay...) open as app windows
app.on('web-contents-created', (_e, wc) => {
  if (pages.making) return; // these have their own rules
  wc.setWindowOpenHandler(({ url }) => {
    if (isLocal(url)) return { action: 'allow', overrideBrowserWindowOptions: pageOptions({ autoHideMenuBar: true, backgroundColor: '#000000' }) };
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  wc.on('did-create-window', w => { if (w !== win) w.setMenu(null); });
  wc.on('will-navigate', (e, url) => {
    if (isLocal(url) || url.startsWith('file:')) return;
    e.preventDefault();
    if (/^https?:/i.test(url)) shell.openExternal(url);
  });
});

/* ---------------- camera, microphone, screen share, MIDI ---------------- */
const ALLOWED = new Set(['media', 'midi', 'midiSysex', 'fullscreen', 'notifications', 'clipboard-read', 'clipboard-sanitized-write',
  'display-capture', 'window-management', 'pointerLock', 'speaker-selection', 'keyboardLock', 'idle-detection']);

function setupSession() {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((wc, perm, cb, details) => cb(ALLOWED.has(perm) && isLocal(details.requestingUrl || wc.getURL())));
  ses.setPermissionCheckHandler((_wc, perm, origin) => ALLOWED.has(perm) && isLocal(origin));
  ses.setDisplayMediaRequestHandler(async (req, callback) => {
    try {
      const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 180 }, fetchWindowIcons: true });
      const pick = await choose(sources);
      if (!pick) return callback({});
      const out = { video: pick };
      if (req.audioRequested && pick.id.startsWith('screen:')) out.audio = 'loopback';
      callback(out);
    } catch (e) {
      callback({});
    }
  });
}

// our own screen/window picker, like the browser's
let picking = null;
function choose(sources) {
  if (picking) return Promise.resolve(null);
  return new Promise(resolve => {
    const list = sources.map(s => ({
      id: s.id, name: s.name, screen: s.id.startsWith('screen:'),
      thumb: s.thumbnail && !s.thumbnail.isEmpty() ? s.thumbnail.toDataURL() : '',
      icon: s.appIcon && !s.appIcon.isEmpty() ? s.appIcon.toDataURL() : ''
    }));
    const pw = new BrowserWindow({
      parent: win || undefined, modal: !!win, width: 860, height: 620, minWidth: 520, minHeight: 360, show: false,
      title: 'Share a screen or window', backgroundColor: '#14171A', icon: ICON, minimizable: false, maximizable: false,
      webPreferences: { preload: path.join(__dirname, 'picker-preload.js'), contextIsolation: true, sandbox: true }
    });
    pw.setMenu(null);
    picking = pw;
    let done = false;
    const finish = id => {
      if (done) return;
      done = true;
      picking = null;
      ipcMain.removeHandler('picker:list');
      ipcMain.removeAllListeners('picker:choose');
      resolve(sources.find(s => s.id === id) || null);
      if (!pw.isDestroyed()) pw.close();
    };
    ipcMain.handle('picker:list', e => (e.sender === pw.webContents ? list : []));
    ipcMain.on('picker:choose', (e, id) => { if (e.sender === pw.webContents) finish(id); });
    pw.on('closed', () => finish(null));
    pw.once('ready-to-show', () => pw.show());
    pw.loadFile(path.join(__dirname, 'picker.html'));
  });
}

/* ---------------- closing ---------------- */
let asking = false;
// Asks in the studio page whether to save. A page that has crashed or hangs must not keep the app open.
async function mayClose() {
  const wc = win && win.webContents;
  if (!wc || wc.isCrashed() || !isLocal(wc.getURL())) return true;
  const answer = wc.executeJavaScript('!!(window.TallyStudio && TallyStudio.askBeforeClose)').catch(() => false);
  for (;;) {
    const alive = await Promise.race([answer, new Promise(r => setTimeout(r, 8000, 'busy'))]);
    if (alive === true) break;
    if (alive === false) return true; // the studio never got as far as opening a project
    const r = await dialog.showMessageBox(win, {
      type: 'warning', title: 'Tally Studio', buttons: ['Wait', 'Close without saving'], defaultId: 0, cancelId: 0, noLink: true,
      message: 'Tally Studio is not responding.', detail: 'Wait for it if you have changes to save.'
    });
    if (r.response === 1) return true;
  }
  if (win.isMinimized()) win.restore();
  win.focus();
  const gone = new Promise(r => wc.once('render-process-gone', () => r(true)));
  return Promise.race([wc.executeJavaScript('TallyStudio.askBeforeClose()').catch(() => true), gone]);
}
async function onClose(e) {
  if (quitting) return;
  e.preventDefault();
  tryClose();
}
async function tryClose(then) {
  if (asking) { win.focus(); return; }
  asking = true;
  try { await closeApp(then); } finally { asking = false; }
}
async function closeApp(then) {
  const b = server ? server.busy() : {};
  const doing = [b.record && 'recording', b.stream && 'streaming', b.multi && 'recording inputs (MultiCorder)'].filter(Boolean);
  if (doing.length) {
    const r = await dialog.showMessageBox(win, {
      type: 'warning', title: 'Tally Studio', buttons: ['Stop and exit', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true,
      message: `Tally Studio is ${doing.join(' and ')}.`,
      detail: 'Exiting stops it. What was recorded so far is kept in the recordings folder.'
    });
    if (r.response !== 0) return;
  }
  if (!(await mayClose())) return;
  quitting = true;
  try { if (server) await server.shutdown(); } catch { }
  if (then) { if (engine) engine.close(); then(); } else app.quit();
}

/* ---------------- menu ---------------- */
const openDir = dir => { fs.mkdirSync(dir, { recursive: true }); shell.openPath(dir); };

async function reload(force) {
  if (!win) return;
  const b = server ? server.busy() : {};
  if (b.record || b.stream || b.multi) {
    const r = await dialog.showMessageBox(win, {
      type: 'warning', title: 'Reload the studio', buttons: ['Reload', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true,
      message: 'Reloading stops recording and streaming.', detail: 'Program output pauses while the studio reloads.'
    });
    if (r.response !== 0) return;
  }
  if (force) win.webContents.reloadIgnoringCache(); else win.webContents.reload();
}

function showConnect() {
  if (!info) return;
  const lines = [];
  if (!info.ips.length) lines.push('This computer is not on a network.');
  for (let i = 0; i < info.ips.length; i++) {
    lines.push(`Controller (phone, tablet, iPad):  ${info.remote[i]}`);
    lines.push(`Tally Switcher connects to:  ${info.switcher[i]}`);
    if (info.guest[i]) lines.push(`Remote guest camera:  ${info.guest[i]}`);
    lines.push('');
  }
  lines.push('The Tally Remote Android app finds this studio on the Wi-Fi by itself. On iPad or iPhone, open the controller address in Safari, then Share > Add to Home Screen.');
  if (info.pin) lines.push('\nA PIN is set in config.json: remotes and switchers ask for it.');
  dialog.showMessageBox(win, {
    type: 'info', title: 'Connect phones, tablets and switchers', noLink: true,
    message: 'On the same Wi-Fi as this computer, open:',
    detail: lines.join('\n'),
    buttons: info.remote.length ? ['Copy controller address', 'Close'] : ['Close'], defaultId: 0, cancelId: info.remote.length ? 1 : 0
  }).then(r => { if (info.remote.length && r.response === 0) clipboard.writeText(info.remote[0]); });
}

/* ---- Windows Firewall: let phones on the local network in ----
   The rule is by port, not by program: the portable app runs from a new temporary folder on every launch,
   so a rule for the program's path would stop matching the next time it starts. */
const FW_RULE = 'Tally Studio (phones on Wi-Fi)';
const fwPorts = () => [...new Set([server.cfg.port, server.cfg.httpsPort].map(Number).filter(Boolean))];
function runPs(script) {
  return new Promise(resolve => {
    let out = '';
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { windowsHide: true });
    ps.stdout.on('data', d => { out += d; });
    ps.on('error', () => resolve({ code: -1, out }));
    ps.on('exit', code => resolve({ code, out }));
  });
}
// true when an enabled allow rule of ours covers every port, null when it cannot be checked
async function firewallOk() {
  if (process.platform !== 'win32') return true;
  const r = await runPs(`$r = Get-NetFirewallRule -DisplayName '${FW_RULE}' -ErrorAction SilentlyContinue | Where-Object { $_.Enabled -eq 'True' -and $_.Action -eq 'Allow' -and $_.Direction -eq 'Inbound' }; if ($r) { ($r | Get-NetFirewallPortFilter).LocalPort -join ',' } else { 'none' }`);
  if (r.code !== 0) return null;
  const have = r.out.trim().split(/[,\s]+/);
  return fwPorts().every(p => have.includes(String(p)));
}
async function addFirewallRule() {
  const ports = fwPorts().join(',');
  const args = `/c netsh advfirewall firewall delete rule name="${FW_RULE}" & netsh advfirewall firewall add rule name="${FW_RULE}" dir=in action=allow protocol=TCP localport=${ports} enable=yes profile=any remoteip=localsubnet`;
  await runPs(`Start-Process -FilePath cmd.exe -Verb RunAs -WindowStyle Hidden -Wait -ArgumentList '${args}'`);
  return (await firewallOk()) === true;
}
async function allowFirewall(fromStartup) {
  const ports = fwPorts().join(' and ');
  if (!fromStartup) {
    if ((await firewallOk()) === true) {
      return dialog.showMessageBox(win, { type: 'info', title: 'Tally Studio', noLink: true, message: 'Windows Firewall already lets phones reach Tally Studio.',
        detail: `The rule "${FW_RULE}" allows devices on your own network to ports ${ports}. If a phone still cannot connect, check that it is on the same Wi-Fi, and that the Wi-Fi does not keep devices apart (guest networks often do).` });
    }
  }
  const r = await dialog.showMessageBox(win, {
    type: fromStartup ? 'warning' : 'question', title: 'Allow phones through Windows Firewall', noLink: true,
    buttons: ['Allow phones', fromStartup ? 'Not now' : 'Cancel'], defaultId: 0, cancelId: 1,
    checkboxLabel: fromStartup ? "Don't ask again" : undefined,
    message: fromStartup ? 'Phones and tablets cannot reach Tally Studio yet.' : 'Let phones and tablets on your network reach Tally Studio?',
    detail: `Windows Firewall is blocking the Tally Remote and Tally Switcher apps${fromStartup ? ' (your Wi-Fi is probably set to Public)' : ''}. Allowing them adds one rule, "${FW_RULE}", for ports ${ports}, only for devices on your own network. Windows asks for administrator permission. You can remove the rule later in Windows Defender Firewall.`
  });
  if (fromStartup && r.checkboxChecked) { try { fs.writeFileSync(path.join(DATA, '.firewall-dontask'), new Date().toISOString()); } catch { } }
  if (r.response !== 0) return;
  const ok = await addFirewallRule();
  dialog.showMessageBox(win, ok
    ? { type: 'info', title: 'Tally Studio', noLink: true, message: 'Phones on your network can now reach Tally Studio.', detail: 'Open Tally Remote or Tally Switcher on the phone again. It finds the studio by itself.' }
    : { type: 'warning', title: 'Tally Studio', noLink: true, message: 'The firewall rule was not added.', detail: 'Windows did not get administrator permission. You can try again from Connect > Allow Phones Through Windows Firewall.' });
}
async function firewallCheckAtStart() {
  if (process.platform !== 'win32' || !info || !info.ips.length) return;
  if (fs.existsSync(path.join(DATA, '.firewall-dontask'))) return;
  if ((await firewallOk()) === false) allowFirewall(true);
}

function ffmpegNotice() {
  const flag = path.join(DATA, '.ffmpeg-notice');
  if (fs.existsSync(flag)) return;
  try { fs.writeFileSync(flag, new Date().toISOString()); } catch { }
  return dialog.showMessageBox(win, {
    type: 'info', title: 'FFmpeg not found', noLink: true, buttons: ['OK', 'How to install'], defaultId: 0, cancelId: 0,
    message: 'FFmpeg, which comes with Tally Studio, is missing or could not start.',
    detail: 'Streaming, MP4 recording and network inputs need it; everything else works. Your antivirus may have removed it. Install Tally Studio again to put it back. You can also put the full path to ffmpeg.exe in config.json as "ffmpeg".'
  }).then(r => { if (r.response === 1) shell.openExternal('https://ffmpeg.org/download.html'); });
}

function about() {
  dialog.showMessageBox(win, {
    type: 'info', title: 'About Tally Studio', noLink: true,
    message: `Tally Studio ${app.getVersion()}`,
    detail: `Live production studio.\n\nData folder: ${DATA}\nFFmpeg: ${info && info.ffmpeg ? info.ffmpeg + (info.ffmpegBundled ? '\nFFmpeg comes with this app. It is a separate program under the GNU GPL v3; its licence and source link are in the app folder, resources\\ffmpeg.' : '') : 'not found'}\nElectron ${process.versions.electron}, Chromium ${process.versions.chrome}`
  });
}

function buildMenu() {
  const port = () => (server ? server.cfg.port : 8088);
  return Menu.buildFromTemplate([
    {
      label: '&File', submenu: [
        { label: 'Open Recordings Folder', click: () => openDir(server.DIRS.rec) },
        { label: 'Open Media Folder', click: () => openDir(server.DIRS.media) },
        { label: 'Open Projects Folder', click: () => openDir(server.DIRS.proj) },
        { type: 'separator' },
        { label: 'Edit Settings (config.json)', click: () => shell.openPath(server.cfgFile) },
        { label: 'Open Data Folder', click: () => openDir(DATA) },
        { type: 'separator' },
        { label: 'Exit', accelerator: 'Alt+F4', click: () => win ? win.close() : app.quit() }
      ]
    },
    {
      label: '&View', submenu: [
        { label: 'Reload Studio', click: () => reload(false) },
        { label: 'Reload Studio (clear cache)', click: () => reload(true) },
        { type: 'separator' },
        { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        { type: 'separator' },
        { role: 'toggleDevTools' }
      ]
    },
    {
      label: '&Connect', submenu: [
        { label: 'Phones, Tablets and Switchers…', click: showConnect },
        { label: 'Open Controller on This PC', click: () => openPage(`http://localhost:${port()}/remote/`, 'Tally Remote', [520, 900]) },
        { type: 'separator' },
        { label: 'Allow Phones Through Windows Firewall…', click: () => allowFirewall(false) },
        { label: 'Open Studio in Web Browser', click: () => shell.openExternal(`http://localhost:${port()}/studio/`) }
      ]
    },
    {
      label: '&Help', submenu: [
        { label: 'Check for Updates…', click: checkUpdates },
        { type: 'separator' },
        { label: 'Read Me', click: () => shell.openPath(path.join(app.getAppPath(), 'README.md')) },
        { label: 'About Tally Studio', click: about }
      ]
    }
  ]);
}

/* ---------------- start ---------------- */
app.on('second-instance', () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});

app.whenReady().then(() => {
  if (startError) return failed();
  setupSession();
  Menu.setApplicationMenu(buildMenu());
  createWindow();
  updates.start();
});

app.on('window-all-closed', () => app.quit());
