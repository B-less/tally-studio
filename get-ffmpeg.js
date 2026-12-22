#!/usr/bin/env node
// Puts FFmpeg in vendor/ffmpeg so it is packed into the Windows app. electron-builder runs this before packing.
// It copies FFmpeg from this PC when it is exactly the pinned build, and downloads that build otherwise.
// Either way the program must match EXE_SHA, so every build ships the same file.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { pipeline } = require('stream/promises');

const NAME = 'ffmpeg-9.0.2-full_build';
const ZIP_URL = `https://github.com/GyanD/codexffmpeg/releases/download/9.0.2/${NAME}.zip`;
const ZIP_SHA = '759d0a9831c436a0eb331ad36f236c06cb04aaa0005da46571f0e9d3d9206f6b';
const EXE_SHA = '589e50b766d251afdf181dd664d40bd94407e200b019989fd7468c7d118a28d0';
const OUT = path.join(__dirname, 'vendor', 'ffmpeg');
const FILES = { 'bin/ffmpeg.exe': 'ffmpeg.exe', LICENSE: 'LICENSE.txt', 'README.txt': 'README.txt' };

async function sha(file) {
  const h = crypto.createHash('sha256');
  await pipeline(fs.createReadStream(file), h);
  return h.digest('hex');
}
const isPinned = async f => fs.existsSync(f) && await sha(f) === EXE_SHA;

// an FFmpeg installed with winget is a link into the unpacked build folder
function installed() {
  const r = spawnSync('where', ['ffmpeg'], { encoding: 'utf8', windowsHide: true });
  for (const line of (r.stdout || '').split(/\r?\n/).filter(Boolean)) {
    try { const dir = path.dirname(path.dirname(fs.realpathSync(line.trim()))); if (Object.keys(FILES).every(f => fs.existsSync(path.join(dir, f)))) return dir; } catch { }
  }
  return '';
}
function take(dir) {
  fs.mkdirSync(OUT, { recursive: true });
  for (const [from, to] of Object.entries(FILES)) fs.copyFileSync(path.join(dir, from), path.join(OUT, to));
}
async function download() {
  const tmp = path.join(__dirname, 'vendor', 'download'), zip = path.join(tmp, NAME + '.zip');
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  try {
    console.log(`  FFmpeg: downloading ${ZIP_URL}`);
    const res = await fetch(ZIP_URL);
    if (!res.ok) throw new Error(`FFmpeg download failed: HTTP ${res.status}`);
    await pipeline(res.body, fs.createWriteStream(zip));
    if (await sha(zip) !== ZIP_SHA) throw new Error('The FFmpeg download does not match its checksum.');
    // Windows' own tar reads zip files; Git's tar does not
    const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
    const r = spawnSync(tar, ['-xf', zip, '-C', tmp, ...Object.keys(FILES).map(f => `${NAME}/${f}`)], { stdio: 'inherit', windowsHide: true });
    if (r.status !== 0) throw new Error('The FFmpeg download could not be unpacked.');
    take(path.join(tmp, NAME));
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
module.exports = async function getFfmpeg() {
  const exe = path.join(OUT, 'ffmpeg.exe');
  if (await isPinned(exe) && Object.values(FILES).every(f => fs.existsSync(path.join(OUT, f)))) { console.log('  FFmpeg: ready in vendor/ffmpeg'); return; }
  const dir = process.env.TALLY_FFMPEG_DOWNLOAD ? '' : installed();
  if (dir && await isPinned(path.join(dir, 'bin', 'ffmpeg.exe'))) { take(dir); console.log(`  FFmpeg: copied from ${dir}`); } else await download();
  if (!await isPinned(exe)) throw new Error('vendor/ffmpeg/ffmpeg.exe is not the expected FFmpeg build.');
};
if (require.main === module) module.exports().catch(e => { console.error(e.message); process.exit(1); });
