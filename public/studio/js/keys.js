// The keys that work without setting anything up. Each can be changed, on this computer; a project's own shortcuts win over them.
import { exec } from './commands.js';
import { keyName } from './automation.js';
import { S, inputNum } from './state.js';

const seq = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1));
const T = [
  ...seq(9, n => ({ id: 'pvw' + n, group: 'Switching', label: `Input ${n} to Preview`, key: 'Digit' + n, run: () => S.inputs[n - 1] && exec('Preview', { Input: n }) })),
  ...seq(9, n => ({ id: 'pgm' + n, group: 'Switching', label: `Cut input ${n} to Program`, key: 'Shift+Digit' + n, run: () => S.inputs[n - 1] && exec('Program', { Input: n }) })),
  { id: 'cut', group: 'Switching', label: 'Cut', key: 'Space', run: () => exec('Cut') },
  { id: 'auto', group: 'Switching', label: 'Auto', key: 'Enter', run: () => exec('Auto') },
  ...seq(4, n => ({ id: 'quick' + n, group: 'Switching', label: `Quick transition ${n}`, key: 'F' + n, run: () => exec('Transition' + n) })),
  { id: 'playin', group: 'Switching', label: 'Play in: restart the preview video and run the transition', key: '', run: () => S.pvw && exec('PlayIn', { Input: inputNum(S.pvw) }) },
  { id: 'ftb', group: 'Switching', label: 'Fade to black', key: 'KeyB', run: () => exec('Ftb') },
  { id: 'nextkey', group: 'Switching', label: 'Overlay 1 in the next transition', key: 'KeyT', run: () => exec('NextKey') },
  ...seq(8, n => ({ id: 'ovl' + n, group: 'Overlays', label: `Overlay ${n} on or off`, key: ['KeyQ', 'KeyW', 'KeyE', 'KeyY'][n - 1] || '', run: () => exec('Overlay', { Channel: n }) })),
  ...seq(8, n => ({ id: 'ovlcut' + n, group: 'Overlays', label: `Overlay ${n} on or off, no transition`, key: ['Shift+KeyQ', 'Shift+KeyW', 'Shift+KeyE', 'Shift+KeyY'][n - 1] || '', run: () => exec('OverlayCut', { Channel: n }) })),
  { id: 'ovloff', group: 'Overlays', label: 'Every overlay off', key: '', run: () => exec('OverlayOffAll') },
  { id: 'rec', group: 'Outputs', label: 'Start or stop recording', key: 'KeyR', ui: 'record' },
  { id: 'stream', group: 'Outputs', label: 'Start or stop streaming', key: '', ui: 'stream' },
  { id: 'snap', group: 'Outputs', label: 'Snapshot', key: '', run: () => exec('Snapshot') },
  { id: 'clean', group: 'Outputs', label: 'Full-screen program', key: 'KeyF', ui: 'clean' },
  { id: 'ext', group: 'Outputs', label: 'External output window', key: 'KeyX', ui: 'external' },
  { id: 'mark', group: 'Replay', label: 'Mark the last seconds', key: 'KeyM', run: () => exec('ReplayMark') },
  { id: 'rplay', group: 'Replay', label: 'Play the clip at full speed', key: 'KeyP', run: () => exec('ReplayPlay', { Value: 100 }) },
  { id: 'rlive', group: 'Replay', label: 'Back to live', key: 'KeyL', run: () => exec('ReplayLive') },
  { id: 'rin', group: 'Replay', label: 'Mark in', key: '', run: () => exec('ReplayMarkIn') },
  { id: 'rout', group: 'Replay', label: 'Mark out', key: '', run: () => exec('ReplayMarkOut') },
  { id: 'add', group: 'Studio', label: 'Add an input', key: 'KeyA', ui: 'add' },
  { id: 'canvas', group: 'Studio', label: 'Canvas', key: 'KeyC', ui: 'canvas' },
  { id: 'draw', group: 'Studio', label: 'Draw on Program', key: 'KeyD', run: () => exec('Draw') },
  { id: 'find', group: 'Studio', label: 'Find an input', key: '', ui: 'find' },
  { id: 'lock', group: 'Studio', label: 'Control Lock', key: '', ui: 'lock' },
  { id: 'help', group: 'Studio', label: 'Help', key: 'Shift+Slash', ui: 'help' }
];
export const KEYS = T;
// a set for people who think in overlay channels: Ctrl + number for each overlay, and the replay on the block above the arrows
export const PRESETS = {
  tally: ['Tally keys', {}],
  live: ['Live mixer keys', { ...Object.fromEntries(seq(8, n => ['ovl' + n, 'Ctrl+Digit' + n])), ...Object.fromEntries(seq(8, n => ['ovlcut' + n, 'Ctrl+Shift+Digit' + n])), ovloff: 'Ctrl+Digit0', playin: 'Shift+Enter', rin: 'Home', rout: 'End', mark: 'Insert', rplay: 'PageUp', rlive: 'PageDown', find: 'Ctrl+KeyF' }]
};
const STORE = 'tally-keys';
let mine = {}; try { mine = JSON.parse(localStorage.getItem(STORE) || '{}') || {}; } catch (e) { }
const keep = () => localStorage.setItem(STORE, JSON.stringify(mine));
export const keyOf = k => (k.id in mine ? mine[k.id] : k.key);
export function setKey(id, key) { const k = T.find(x => x.id === id); if (!k) return; if (key === k.key) delete mine[id]; else mine[id] = key; keep(); }
export function usePreset(name) { mine = { ...PRESETS[name][1] }; keep(); }
export const customised = () => Object.keys(mine).length;
export const exportKeys = () => ({ app: 'tally-keys', keys: Object.fromEntries(T.map(k => [k.id, keyOf(k)])), shortcuts: S.shortcuts });
export function importKeys(d) {
  if (!d || d.app !== 'tally-keys' || typeof d.keys !== 'object') throw new Error('That is not a Tally keys file.');
  for (const k of T) if (typeof d.keys[k.id] === 'string') setKey(k.id, d.keys[k.id]);
  let n = 0; // your own shortcuts are added to the ones in this project, never over them
  for (const s of Array.isArray(d.shortcuts) ? d.shortcuts : []) if (s && s.action && !S.shortcuts.some(x => x.action === s.action && x.key === s.key && x.midi === s.midi)) { S.shortcuts.push({ id: Date.now().toString(36) + n++, label: String(s.label || ''), key: String(s.key || ''), midi: String(s.midi || ''), action: String(s.action), remote: !!s.remote }); }
  return n;
}
export const showKey = k => String(k || '').replace(/Key(?=[A-Z]$)|Digit(?=\d$)/, '').replace('Slash', '/').replace(/\+/g, ' + ');
// everything else that uses the same key
export function clashes(key, id) {
  if (!key) return [];
  return [...T.filter(k => k.id !== id && keyOf(k) === key).map(k => k.label), ...S.shortcuts.filter(s => s.id !== id && s.key === key).map(s => s.label || s.action.split('\n')[0])];
}
export function keyFor(e) {
  const mods = keyName(e).split('+').slice(0, -1);
  // letters follow the keyboard layout (A is where A is printed), everything else its place on the keyboard
  const code = /^[a-z]$/i.test(e.key) ? 'Key' + e.key.toUpperCase() : e.key === '?' ? 'Slash' : e.code === 'NumpadEnter' ? 'Enter' : e.code;
  const name = [...mods, code].join('+');
  return T.find(k => keyOf(k) === name) || null;
}
