// Tally Studio desktop app: runs the studio server inside the app and shows the studio in its own window.
// Settings, media, recordings and projects are kept in C:\Users\<you>\Tally Studio.
'use strict';
const { app, BrowserWindow, Menu, dialog, shell, session, desktopCapturer, ipcMain, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

app.setAppUserModelId('app.tally.studio');
if (!app.requestSingleInstanceLock()) { app.quit(); return; }

// The studio mixes video in its page: keep it running at full speed when minimised or covered.
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// Settings, media, recordings and projects: C:\Users\<you>\Tally Studio. Not Documents: Windows' ransomware
// protection (Controlled folder access) blocks new apps from writing there. If the home folder can't be
// written either, the app's own AppData folder is used.
function writable(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const t = path.join(dir, '.write-test');
    fs.writeFileSync(t, 'ok');
    fs.unlinkSync(t);
    return true;
  } catch { return false; }
}
const DATA = [path.join(app.getPath('home'), 'Tally Studio'), app.getPath('userData')].find(writable) || app.getPath('userData');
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

/* ---------------- windows ---------------- */
const pageOptions = extra => Object.assign({
  backgroundColor: BG, icon: ICON,
  webPreferences: { contextIsolation: true, sandbox: true, backgroundThrottling: false, spellcheck: false }
}, extra);

function createWindow() {
  win = new BrowserWindow(pageOptions({ width: 1600, height: 960, minWidth: 1024, minHeight: 640, show: false, title: 'Tally Studio' }));
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  win.on('close', onClose);
  win.on('closed', () => { win = null; });
  win.loadFile(path.join(__dirname, 'loading.html'));
  if (info) showStudio();
}

function showStudio() {
  if (!win) return;
  win.loadURL(info.studio);
  if (!info.ffmpeg) ffmpegNotice();
}

function openPage(url, title, size = [1100, 760]) {
  const w = new BrowserWindow(pageOptions({ width: size[0], height: size[1], title, autoHideMenuBar: true }));
  w.setMenu(null);
  w.loadURL(url);
  return w;
}

// pop-ups from the studio (external output, multiview, vertical, replay...) open as app windows
app.on('web-contents-created', (_e, wc) => {
  wc.setWindowOpenHandler(({ url }) => {
    if (isLocal(url)) return { action: 'allow', overrideBrowserWindowOptions: pageOptions({ autoHideMenuBar: true, backgroundColor: '#000000' }) };
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  wc.on('did-create-window', w => w.setMenu(null));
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
async function onClose(e) {
  if (quitting) return;
  e.preventDefault();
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
  quitting = true;
  try { if (server) await server.shutdown(); } catch { }
  app.quit();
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

// lets phones on the local network reach this app through Windows Firewall (asks for administrator permission)
async function allowFirewall() {
  const r = await dialog.showMessageBox(win, {
    type: 'question', title: 'Allow phones through Windows Firewall', buttons: ['Continue', 'Cancel'], defaultId: 0, cancelId: 1, noLink: true,
    message: 'Let phones and tablets on your network reach Tally Studio?',
    detail: 'Windows will ask for administrator permission. This adds one firewall rule, "Tally Studio", that lets only this app through, and only for devices on your own network. You can remove it later in Windows Defender Firewall.'
  });
  if (r.response !== 0) return;
  const exe = process.execPath.replace(/'/g, "''");
  const args = `/c netsh advfirewall firewall delete rule name="Tally Studio" & netsh advfirewall firewall add rule name="Tally Studio" dir=in action=allow program="${exe}" enable=yes profile=any remoteip=localsubnet`;
  const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Start-Process -FilePath cmd.exe -Verb RunAs -WindowStyle Hidden -Wait -ArgumentList '${args}'`], { windowsHide: true });
  ps.on('exit', code => {
    dialog.showMessageBox(win, code === 0
      ? { type: 'info', title: 'Tally Studio', message: 'Phones on your network can now reach Tally Studio.', noLink: true }
      : { type: 'warning', title: 'Tally Studio', message: 'The firewall rule was not added.', detail: 'Windows did not get administrator permission.', noLink: true });
  });
}

function ffmpegNotice() {
  const flag = path.join(DATA, '.ffmpeg-notice');
  if (fs.existsSync(flag)) return;
  try { fs.writeFileSync(flag, new Date().toISOString()); } catch { }
  dialog.showMessageBox(win, {
    type: 'info', title: 'FFmpeg not found', noLink: true, buttons: ['OK', 'How to install'], defaultId: 0, cancelId: 0,
    message: 'Streaming and MP4 recording need FFmpeg.',
    detail: 'Everything else works. Recordings are saved as WebM until FFmpeg is installed. To install it, open PowerShell and run:\n\nwinget install Gyan.FFmpeg\n\nthen restart Tally Studio. You can also put the full path to ffmpeg.exe in config.json as "ffmpeg".'
  }).then(r => { if (r.response === 1) shell.openExternal('https://ffmpeg.org/download.html'); });
}

function about() {
  dialog.showMessageBox(win, {
    type: 'info', title: 'About Tally Studio', noLink: true,
    message: `Tally Studio ${app.getVersion()}`,
    detail: `Live production studio.\n\nData folder: ${DATA}\nFFmpeg: ${info && info.ffmpeg ? info.ffmpeg : 'not found'}\nElectron ${process.versions.electron}, Chromium ${process.versions.chrome}`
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
        { label: 'Allow Phones Through Windows Firewall…', click: allowFirewall },
        { label: 'Open Studio in Web Browser', click: () => shell.openExternal(`http://localhost:${port()}/studio/`) }
      ]
    },
    {
      label: '&Help', submenu: [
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
});

app.on('window-all-closed', () => app.quit());
