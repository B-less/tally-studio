// See update-test.yml. Runs on Windows with out-9.0.1 and out-9.0.2 built.
'use strict';
const { spawnSync, spawn } = require('child_process'), http = require('http'), fs = require('fs'), path = require('path');
const wait = ms => new Promise(r => setTimeout(r, ms));
const home = path.join(process.env.RUNNER_TEMP || process.env.TEMP, 'tally-test'), data = path.join(require('os').homedir(), 'Tally Studio'), dir = path.join(home, 'app'), exe = path.join(dir, 'Tally Studio.exe');
const version = () => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'resources', 'app', 'package.json'), 'utf8')).version; } catch { return ''; } };
const api = (q, o) => fetch('http://127.0.0.1:18088/api/' + q, o).then(r => r.json());
const until = async (what, f, sec) => { const t = Date.now(); let last; while (Date.now() - t < sec * 1000) { try { last = await f(); if (last) { console.log(`ok   ${what} (${((Date.now() - t) / 1000).toFixed(0)} s)`); return last; } } catch (e) { last = e.message; } await wait(500); } throw new Error(`${what}: not within ${sec} s (${last})`); };
let bytes = 0, asked = [];
(async () => {
  fs.mkdirSync(data, { recursive: true });
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ port: 18088, httpsPort: 0, discoveryPort: 0, engine: false }));
  fs.writeFileSync(path.join(data, '.firewall-dontask'), ''); fs.writeFileSync(path.join(data, '.ffmpeg-notice'), '');
  http.createServer((q, r) => { // with byte ranges, like GitHub
    const f = ['out-9.0.2', 'out-9.0.1'].map(d => path.join(d, path.basename(decodeURIComponent(q.url.split('?')[0])))).find(x => fs.existsSync(x)); asked.push(q.url.split('?')[0]);
    if (!f) return r.writeHead(404).end();
    const b = fs.readFileSync(f), rs = q.headers.range && q.headers.range.replace('bytes=', '').split(',').map(x => x.trim().split('-').map(Number));
    if (!rs) { bytes += b.length; return r.writeHead(200, { 'Content-Length': b.length, 'Accept-Ranges': 'bytes' }).end(b); }
    const part = ([s, e]) => b.subarray(s, (e || b.length - 1) + 1);
    if (rs.length === 1) { const p = part(rs[0]); bytes += p.length; return r.writeHead(206, { 'Content-Range': `bytes ${rs[0][0]}-${rs[0][0] + p.length - 1}/${b.length}`, 'Content-Length': p.length }).end(p); }
    r.writeHead(206, { 'Content-Type': 'multipart/byteranges; boundary=xx' });
    for (const x of rs) { const p = part(x); bytes += p.length; r.write(`\r\n--xx\r\nContent-Type: application/octet-stream\r\nContent-Range: bytes ${x[0]}-${x[0] + p.length - 1}/${b.length}\r\n\r\n`); r.write(p); } r.end('\r\n--xx--\r\n');
  }).listen(18090, '127.0.0.1');
  const setup = path.resolve('out-9.0.1', 'TallyStudio-Setup-9.0.1.exe');
  const i = spawnSync(setup, ['/S', '/D=' + dir], { windowsVerbatimArguments: true }); console.log('installer exit', i.status);
  await until('version 9.0.1 installed', () => version() === '9.0.1', 90);
  spawn(exe, [], { detached: true, stdio: 'ignore', env: { ...process.env, TALLY_UPDATE_TEST: 'http://127.0.0.1:18090/' } }).unref();
  await until('studio running', () => api('info'), 90);
  const s = await until('update downloaded and ready', async () => { const u = await api('update', { method: 'POST' }); return u.state === 'ready' && u; }, 180);
  if (s.version !== '9.0.2' || version() !== '9.0.1') throw new Error('wrong version ' + JSON.stringify(s));
  const full = fs.statSync('out-9.0.2/TallyStudio-Setup-9.0.2.exe').size; console.log(`     downloaded ${(bytes / 1e6).toFixed(1)} MB of a ${(full / 1e6).toFixed(1)} MB installer`);
  await wait(3000); if (version() !== '9.0.1') throw new Error('installed without being asked');
  console.log('ok   nothing installed until asked');
  await api('update?do=install', { method: 'POST' });
  await until('version 9.0.2 installed', () => version() === '9.0.2', 120);
  await until('app open again with the new version', async () => (await api('update', { method: 'POST' })).current === '9.0.2', 120);
  if (JSON.parse(fs.readFileSync(path.join(data, 'config.json'))).port !== 18088) throw new Error('settings changed');
  console.log('ok   settings kept'); process.exit(0);
})().catch(e => { console.error('FAIL', e.message, '\nasked for:', [...new Set(asked)].join(' ')); try { console.error(fs.readdirSync(dir).join(' ')); } catch { } process.exit(1); });
