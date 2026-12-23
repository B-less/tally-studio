// Compiles the C++ video engine (engine/tally-engine.cpp) to vendor/engine/tally-engine.exe.
// Needs Microsoft's C++ Build Tools and the Windows SDK, both free. Run: node build-engine.js
// It is skipped when the program is already newer than its source. The app also works without the engine:
// it then records and streams with the browser's encoder, which is too slow for 4K.
'use strict';
const fs = require('fs'), path = require('path'), { execFileSync, spawnSync } = require('child_process');
const SRC = path.join(__dirname, 'engine', 'tally-engine.cpp'), OUT = path.join(__dirname, 'vendor', 'engine'), EXE = path.join(OUT, 'tally-engine.exe');

function build(force) {
  if (process.platform !== 'win32') throw new Error('The video engine can only be built on Windows.');
  if (!force && fs.existsSync(EXE) && fs.statSync(EXE).mtimeMs > fs.statSync(SRC).mtimeMs) return EXE;
  const vswhere = path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
  if (!fs.existsSync(vswhere)) throw new Error("Microsoft's C++ Build Tools were not found. Install \"Build Tools for Visual Studio\" with \"Desktop development with C++\".");
  const vs = execFileSync(vswhere, ['-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath'], { encoding: 'utf8' }).trim();
  const vars = vs && path.join(vs, 'VC', 'Auxiliary', 'Build', 'vcvars64.bat');
  if (!vars || !fs.existsSync(vars)) throw new Error('The C++ compiler is not installed with Visual Studio Build Tools.');
  fs.mkdirSync(OUT, { recursive: true });
  const obj = path.join(OUT, 'obj'); fs.mkdirSync(obj, { recursive: true });
  // /MT: the C++ runtime goes into the program, so nothing else has to be installed
  const bat = path.join(obj, 'build.bat');
  fs.writeFileSync(bat, `@echo off\r\ncall "${vars}" >nul || exit /b 1\r\ncl /nologo /std:c++20 /O2 /EHsc /MT /W3 /utf-8 "${SRC}" /Fo"${obj}\\\\" /Fe"${EXE}" /link /SUBSYSTEM:CONSOLE\r\n`);
  const r = spawnSync('cmd.exe', ['/d', '/c', bat], { encoding: 'utf8', windowsHide: true });
  fs.rmSync(obj, { recursive: true, force: true });
  if (r.status !== 0) throw new Error('The video engine did not compile:\n' + (r.stdout || '') + (r.stderr || ''));
  return EXE;
}
module.exports = build;
if (require.main === module) {
  try { console.log('Built ' + build(process.argv.includes('--force'))); }
  catch (e) { console.error(e.message); process.exit(1); }
}
