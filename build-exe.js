#!/usr/bin/env node
// Builds dist/TallyStudio.exe: one file with the server and every page in public/ packed inside.
// Needs Node.js 25.5 or newer (node --build-sea). Run: node build-exe.js
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const APP = 'TallyStudio';
const ROOT = __dirname;
const DIST = path.join(ROOT, 'dist');
fs.mkdirSync(DIST, { recursive: true });

const assets = {};
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full);
    else assets[path.relative(ROOT, full).split(path.sep).join('/')] = full;
  }
})(path.join(ROOT, 'public'));

const out = path.join(DIST, APP + '.exe');
const cfgPath = path.join(DIST, 'sea-config.json');
fs.writeFileSync(cfgPath, JSON.stringify({
  main: path.join(ROOT, 'server.js'),
  output: out,
  disableExperimentalSEAWarning: true,
  useCodeCache: false,
  useSnapshot: false,
  assets
}, null, 2));
console.log(`Packing ${Object.keys(assets).length} files into ${path.relative(ROOT, out)} ...`);
const r = spawnSync(process.execPath, ['--build-sea', cfgPath], { stdio: 'inherit' });
fs.unlinkSync(cfgPath);
if (r.status !== 0) { console.error('Build failed.'); process.exit(r.status || 1); }
for (const f of ['README.md', 'allow-wifi.bat']) fs.copyFileSync(path.join(ROOT, f), path.join(DIST, f));
console.log(`Done: ${out} (${(fs.statSync(out).size / 1048576).toFixed(1)} MB)`);
