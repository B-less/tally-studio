import { uid } from './util.js';

export const TYPES = {
  camera: 'Camera', screen: 'Screen share', video: 'Video file', list: 'Video playlist', image: 'Image',
  title: 'Title', scene: 'Multi-layer scene', color: 'Colour', bars: 'Colour bars', clock: 'Clock',
  audio: 'Audio input (mic)', audiofile: 'Audio file', netstream: 'Network stream', guest: 'Remote guest', replay: 'Instant replay', black: 'Black',
  photos: 'Photo slideshow', delay: 'Video delay', web: 'Web browser', vset: 'Virtual set', gt: 'vMix title'
};
export const TITLE_TEMPLATES = {
  lower: 'Lower third', ticker: 'News ticker', score: 'Scoreboard', countdown: 'Countdown timer', headline: 'Headline card', canvas: 'Free design'
};
export const STYLES = { mix: 'Mix', dip: 'Dip', wipe: 'Wipe', push: 'Push', slide: 'Slide', vslide: 'V slide', zoom: 'Zoom', fly: 'Fly',
  crosszoom: 'CrossZoom', flyrotate: 'Fly rotate', cube: 'Cube', cubezoom: 'Cube zoom', merge: 'Merge', alphafade: 'Alpha fade', stinger: 'Stinger' };
export const OVL_COUNT = 8;
export const OVL_TRANS = { fade: 'Fade', cut: 'Cut', zoom: 'Zoom', slideL: 'Slide from left', slideR: 'Slide from right', slideU: 'Slide from top', slideD: 'Slide from bottom', stinger: 'Stinger' };
export const WIPES = { lr: 'Left to right', rl: 'Right to left', tb: 'Top to bottom', bt: 'Bottom to top', iris: 'Circle', diamond: 'Diamond', box: 'Box', clock: 'Clock sweep', barn: 'Barn doors' };
export const LAYOUTS = {
  side: { label: 'Side by side', rects: [[.01, .26, .48, .48], [.51, .26, .48, .48]] },
  grid: { label: '2 x 2 grid', rects: [[0, 0, .5, .5], [.5, 0, .5, .5], [0, .5, .5, .5], [.5, .5, .5, .5]] },
  pip: { label: 'Picture in picture', rects: [[0, 0, 1, 1], [.655, .625, .31, .31]] },
  three: { label: 'One big, two small', rects: [[.02, .18, .64, .64], [.68, .18, .3, .3], [.68, .52, .3, .3]] },
  full: { label: 'Stacked full frame', rects: [[0, 0, 1, 1], [0, 0, 1, 1], [0, 0, 1, 1], [0, 0, 1, 1]] }
};
LAYOUTS.custom = { label: 'Custom (canvas)', rects: [] };
export const MAX_LAYERS = 10;
// where each layer of a scene goes: [x, y, w, h, opacity] as fractions of the frame
export function sceneRects(inp) {
  if (inp.layout !== 'custom') return (LAYOUTS[inp.layout] || LAYOUTS.side).rects;
  return inp.layers.map((_, k) => inp.rects[k] || [0.25, 0.25, 0.5, 0.5, 1]);
}
export const BANK = 8;
// categories to sort inputs into; the operator can rename, recolour, reorder, add and remove them
export const CATS = [['sky', 'Blue', '#4AA8FF'], ['violet', 'Violet', '#9B7BFF'], ['pink', 'Pink', '#F277C6'], ['teal', 'Teal', '#2CC9C0'], ['sand', 'Sand', '#D9C39A'], ['slate', 'Grey', '#9FB0C0']].map(([id, name, color]) => ({ id, name, color }));

export const S = {
  W: 1280, H: 720, fps: 30,
  inputs: [],
  pgm: null, pvw: null,
  style: 'mix', wipe: 'lr', dip: '#ffffff', rate: 1, stinger: null, stingerCut: 0.5,
  quick: [
    { style: 'mix', rate: 0.5, wipe: 'lr' }, { style: 'wipe', rate: 1, wipe: 'iris' },
    { style: 'push', rate: 0.8, wipe: 'lr' }, { style: 'dip', rate: 1.5, wipe: 'lr' }
  ],
  trans: null, p: 0, tbarBase: 0,
  next: { bkgd: true, key: false },
  ovl: Array.from({ length: 8 }, (_, i) => ({ input: null, onAir: false, alpha: 0, moving: false, layout: i === 1 ? 'pip' : 'full', pos: i === 1 ? 'br' : 'tl', size: 0.33, dur: 0.5, border: true, trans: 'fade', stinger: null, stCut: 0.5, sting: null })),
  ftb: { on: false, alpha: 0, moving: false }, ftbAudio: true,
  bank: 0, masterDb: 0, monitor: false, listen: 'M',
  buses: Object.fromEntries(['A', 'B', 'C', 'D', 'E', 'F', 'G'].map(b => [b, { db: 0, mute: false }])),
  replay: { sec: 30, size: 0, sound: 'angle', slowSound: false, badge: true, source: 'pgm', sources: ['pgm'], angle: 0, quad: false, state: 'rec', clip: null, pos: 0, speed: 1, autoTake: true, autoReturn: true, returnTo: null, lastMark: 5, markIn: null, events: [], queue: [], playing: null, back: false, take: false, loading: false },
  rec: { state: 'off', msg: '', t0: 0, mode: 'server', video: 'pgm', audio: 'M',
    opts: { name: 'tally', mbps: 0, abit: 192, split: 0, wav: false, second: { on: false, video: 'vertical', audio: 'M', mbps: 0 } } },
  mc: { inputs: [], withRecord: false, state: 'off', t0: 0, msg: '' },
  scripts: [], shortcuts: [], midiOn: false, cats: CATS.map(c => ({ ...c })),
  stream: { state: 'off', msg: '', t0: 0, stats: null },
  clients: { remote: 0, guest: 0, tally: 0, output: 0 },
  project: 'autosave',
  multiview: true
};

function defaultName(type) {
  const n = S.inputs.filter(i => i.type === type).length + 1;
  const base = { camera: 'Camera', screen: 'Screen', video: 'Video', list: 'Playlist', image: 'Image', title: 'Title',
    scene: 'Scene', color: 'Colour', bars: 'Bars', clock: 'Clock', audio: 'Mic', audiofile: 'Audio', netstream: 'Stream', guest: 'Guest', replay: 'Replay', black: 'Black', photos: 'Photos', delay: 'Delay', web: 'Web page', vset: 'Virtual set', gt: 'Title' }[type] || 'Input';
  return n > 1 ? `${base} ${n}` : base;
}
export function newInput(type, props = {}) {
  const t = props.title || {};
  const inp = {
    id: uid(), name: '', type, tag: '', folded: false, color: '#0f5c6e', src: null, srcName: '', url: '', ptz: null, go: '', triggers: [],
    loop: true, autoplay: true, restart: true, stopOff: true,
    vs: null, device: '', micDevice: '', withMic: true, camRes: '', camFps: 0, webSize: '1280x720', webZoom: 1,
    layout: 'side', layers: [], bg: '#101418',
    list: { items: [], index: 0, loop: true },
    zoom: 1, panX: 0, panY: 0, rot: 0, flipH: false, flipV: false,
    chroma: { on: false, key: '#00b140', sim: 0.38, soft: 0.12, spill: 0.6 },
    ...props
  };
  inp.title = Object.assign({
    template: 'lower', name: 'Guest name', title: 'Role or topic', accent: '#e3281f',
    text: 'Add your ticker text here  •  Updates can be typed from the remote controller', label: 'LIVE', speed: 120,
    teamA: 'HOME', teamB: 'AWAY', scoreA: 0, scoreB: 0, period: '1ST', colorA: '#e3281f', colorB: '#2563eb',
    headline: 'Headline', sub: 'Supporting line', bg: '', cdLabel: 'Starting soon'
  }, t);
  inp.title.items = Array.isArray(t.items) ? t.items.slice() : [];
  inp.title.cd = Object.assign({ dur: 300, left: 300, run: false, t0: 0 }, t.cd || {});
  inp.chroma = Object.assign({ on: false, key: '#00b140', sim: 0.38, soft: 0.12, spill: 0.6 }, props.chroma || {});
  inp.cc = Object.assign({ on: false, bright: 0, contrast: 0, sat: 0, hue: 0, temp: 0 }, props.cc || {});
  inp.crop = Object.assign({ l: 0, r: 0, t: 0, b: 0 }, props.crop || {});
  const pa = props.audio || {};
  inp.audio = Object.assign({ db: 0, mute: false, afv: !['audio', 'guest', 'audiofile'].includes(type), bal: 0, buses: 'M', delay: 0, solo: false }, pa);
  inp.audio.eq = Object.assign({ on: false, low: 0, mid: 0, high: 0 }, pa.eq || {});
  inp.audio.comp = Object.assign({ on: false, threshold: -24, ratio: 4 }, pa.comp || {});
  inp.audio.gate = Object.assign({ on: false, threshold: -50 }, pa.gate || {});
  inp.list = Object.assign({ items: [], index: 0, loop: true }, props.list || {});
  inp.show = Object.assign({ items: [], index: 0, every: 5, fade: 1, fit: 'cover', motion: true, loop: true, play: true, fromStart: false }, props.show || {});
  inp.delay = Object.assign({ source: 'pgm', sec: 5, sound: true }, props.delay || {});
  inp.vs = props.vs ? JSON.parse(JSON.stringify(props.vs)) : null; // its own copy, also when duplicated
  const g = props.gt; inp.gt = g ? { dir: g.dir || '', file: g.file || '', text: { ...g.text }, img: { ...g.img }, count: !!g.count, cd: Object.assign({ dur: 300, left: 300, run: false, t0: 0 }, g.cd || {}),
    ed: JSON.parse(JSON.stringify(g.ed || {})), order: JSON.parse(JSON.stringify(g.order || {})), all: { x: 0, y: 0, k: 1, ...g.all } } : null; // ed, order, all: changes made on the canvas
  inp.layers = Array.isArray(props.layers) ? props.layers.slice() : [];
  inp.rects = Array.isArray(props.rects) ? props.rects.slice() : [];
  inp.ptz = Object.assign({ on: false, host: '', port: 0, proto: 'sony', speed: 0.5, previewPreset: 0 }, props.ptz || {});
  inp.rt = { el: null, stream: null, ownStream: false, url: null, srcNode: null, status: '', guestId: null };
  if (!inp.name) inp.name = defaultName(type);
  return inp;
}
export const getInput = id => (id == null ? null : S.inputs.find(i => i.id === id) || null);
export const inputNum = id => S.inputs.findIndex(i => i.id === id) + 1;
export function findInput(ref) {
  if (ref == null || ref === '') return null;
  if (typeof ref === 'object') return ref;
  const s = String(ref).trim();
  if (/^\d+$/.test(s)) return S.inputs[+s - 1] || null;
  const low = s.toLowerCase();
  return S.inputs.find(i => i.id === s) || S.inputs.find(i => i.name.toLowerCase() === low) || null;
}
export const isVideoLike = inp => inp && ['camera', 'screen', 'video', 'list', 'guest', 'netstream', 'web'].includes(inp.type);
export const videoEl = inp => (inp && inp.rt.el && inp.rt.el.tagName === 'VIDEO') ? inp.rt.el : null;

// which inputs are visible on program / preview (for tally lights and audio-follow-video)
function addTree(set, id, depth = 0) {
  const inp = getInput(id);
  if (!inp || depth > 3 || set.has(id)) return;
  set.add(id);
  if (inp.type === 'scene') inp.layers.forEach(l => addTree(set, l, depth + 1));
  if (inp.type === 'vset' && inp.vs) inp.vs.layers.forEach(l => l.input && addTree(set, l.input, depth + 1));
}
export function tally() {
  const pgm = new Set(), pvw = new Set();
  addTree(pgm, S.pgm);
  if (S.trans && S.next.bkgd) addTree(pgm, S.pvw);
  if (S.trans && S.trans.stinger) addTree(pgm, S.trans.stinger);
  S.ovl.forEach((o, i) => {
    if (o.input && (o.alpha > 0.001 || o.onAir || (i === 0 && S.trans && S.next.key))) addTree(pgm, o.input);
    if (o.sting) addTree(pgm, o.sting.id);
  });
  if (S.next.bkgd) addTree(pvw, S.pvw);
  if (S.next.key && S.ovl[0].input && !S.ovl[0].onAir) addTree(pvw, S.ovl[0].input);
  return { pgm, pvw };
}
export function programWeight(id) {
  // 0..1 how much of an input is heard/seen on program (for audio-follow-video)
  const tree = rootId => { const s = new Set(); addTree(s, rootId); return s.has(id); };
  let w = 0;
  const moving = S.trans && S.next.bkgd;
  if (tree(S.pgm)) w = Math.max(w, moving ? 1 - S.p : 1);
  if (moving && tree(S.pvw)) w = Math.max(w, S.p);
  S.ovl.forEach(o => { if (o.input && tree(o.input)) w = Math.max(w, o.alpha); if (o.sting && o.sting.id === id) w = 1; });
  if (S.trans && S.trans.stinger === id) w = 1;
  return Math.min(1, w);
}
