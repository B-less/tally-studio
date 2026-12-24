// Tally Remote: control the studio from a phone, tablet or another computer.
import { connect } from '/shared/link.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDb = v => v <= -60 ? '-inf' : (v > 0 ? '+' : '') + Number(v).toFixed(1);
const pad = n => String(n).padStart(2, '0');
const fmtT = s => { s = Math.max(0, Math.floor(s)); return (s >= 3600 ? Math.floor(s / 3600) + ':' : '') + pad(Math.floor(s / 60) % 60) + ':' + pad(s % 60); };
const STYLES = { mix: 'Mix', dip: 'Dip', wipe: 'Wipe', push: 'Push', slide: 'Slide', vslide: 'V slide', zoom: 'Zoom', fly: 'Fly', crosszoom: 'Cross zoom', flyrotate: 'Fly rotate', cube: 'Cube', cubezoom: 'Cube zoom', merge: 'Merge', alphafade: 'Alpha fade', stinger: 'Stinger' };
const OVLS = 8;
let toastT = 0;
function toast(m) { const t = $('#toast'); t.textContent = m; clearTimeout(toastT); toastT = setTimeout(() => t.textContent = '', 3500); }

let st = null, tapMode = 'pvw', tallyInput = null;
const pinSaved = localStorage.getItem('tally-remote-pin') || '';
const link = connect(location.hash.startsWith('#tally') ? 'tally' : 'remote', {
  name: 'Remote', pin: pinSaved,
  onStatus: (s, m) => {
    const c = $('#conn');
    if (s === 'open') { c.textContent = m.info.studio ? 'Connected' : 'Studio closed'; c.className = 'chip ' + (m.info.studio ? 'ok' : 'bad'); }
    else if (s === 'denied') {
      c.textContent = 'PIN needed'; c.className = 'chip bad';
      if (m.reason === 'pin') { $('#pinDlg').showModal(); }
    } else { c.textContent = 'Reconnecting'; c.className = 'chip bad'; }
    $('#pwr').classList.toggle('on', s === 'open');
  },
  onMessage: m => {
    if (m.t === 'state') { st = m.state; render(); }
    else if (m.t === 'thumb') { const img = m.which === 'pgm' ? $('#imgPgm') : $('#imgPvw'); img.src = m.data; }
    else if (m.t === 'levels') levels(m);
    else if (m.t === 'studio-offline') { $('#conn').textContent = 'Studio closed'; $('#conn').className = 'chip bad'; }
    else if (m.t === 'studio-online') { $('#conn').textContent = 'Connected'; $('#conn').className = 'chip ok'; }
  }
});
$('#pinForm').addEventListener('submit', () => {
  const p = $('#pin').value.trim();
  localStorage.setItem('tally-remote-pin', p);
  link.pin = p; link.reconnect();
});
const cmd = (fn, args = {}) => link.send({ t: 'cmd', fn, args });
const throttled = (() => { const last = {}; const tm = {}; return (key, fn, args, ms = 60) => {
  const now = Date.now();
  clearTimeout(tm[key]);
  if (now - (last[key] || 0) >= ms) { last[key] = now; cmd(fn, args); }
  else tm[key] = setTimeout(() => { last[key] = Date.now(); cmd(fn, args); }, ms);
}; })();

/* ---------- tabs ---------- */
function showTab(name) {
  $$('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === name));
  $$('main section').forEach(s => { s.hidden = s.dataset.panel !== name; });
  localStorage.setItem('tally-remote-tab', name);
  render();
}
$$('.tabs button').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));

/* ---------- switch tab ---------- */
$$('#tapMode button').forEach(b => b.addEventListener('click', () => { tapMode = b.dataset.m; $$('#tapMode button').forEach(x => x.classList.toggle('on', x === b)); }));
$('#cut').addEventListener('click', () => cmd('Cut'));
$('#auto').addEventListener('click', () => cmd('Auto'));
$('#nBkgd').addEventListener('click', () => cmd('NextBkgd'));
$('#nKey').addEventListener('click', () => cmd('NextKey'));
$('#ftb').addEventListener('click', () => cmd('FTB'));
let tbarActive = false, tbarDone = false; // done: the transition is finished, but the finger is still on the bar
const tb = $('#tbar');
tb.addEventListener('pointerdown', () => { tbarActive = true; tbarDone = false; });
tb.addEventListener('input', () => {
  if (tbarDone) { tb.value = 0; return; }
  throttled('tbar', 'TBar', { Value: tb.value, Spring: 1 }, 40);
  if (tb.value >= 0.995) { tbarDone = tbarActive; tb.value = 0; }
});
const tbEnd = () => { tbarActive = false; tbarDone = false; };
tb.addEventListener('pointerup', tbEnd); tb.addEventListener('change', tbEnd);
for (let i = 0; i < 4; i++) {
  const b = document.createElement('button'); b.className = 'k'; b.dataset.q = i;
  b.addEventListener('click', () => cmd('QuickPlay', { Value: i + 1 }));
  $('#quick').append(b);
}
for (const [k, v] of Object.entries(STYLES)) {
  const b = document.createElement('button'); b.className = 'k'; b.dataset.style = k; b.textContent = v;
  b.addEventListener('click', () => cmd('SetStyle', { Value: k }));
  $('#styles').append(b);
}
for (let i = 0; i < OVLS; i++) {
  const b = document.createElement('button'); b.className = 'k'; b.dataset.o = i;
  let hold = 0, held = false;
  b.addEventListener('pointerdown', () => { held = false; hold = setTimeout(() => { held = true; if (st && st.pvw) { cmd('OverlayAssign', { Channel: i + 1, Input: st.pvw }); toast(`Overlay ${i + 1}: loaded the preview input`); } }, 600); });
  const clear = () => clearTimeout(hold);
  b.addEventListener('pointerup', clear); b.addEventListener('pointerleave', clear); b.addEventListener('pointercancel', clear);
  b.addEventListener('click', () => { if (!held) cmd('Overlay', { Channel: i + 1 }); });
  b.addEventListener('contextmenu', e => e.preventDefault());
  $('#ovls').append(b);
}
$('#inGrid').addEventListener('click', e => {
  const b = e.target.closest('.ib'); if (!b) return;
  cmd(tapMode === 'pgm' ? 'Program' : 'Preview', { Input: b.dataset.n });
});
$('#inGrid').addEventListener('dblclick', e => { const b = e.target.closest('.ib'); if (b) cmd('Program', { Input: b.dataset.n }); });

/* ---------- audio tab ---------- */
$('#mFader').addEventListener('input', e => { $('#mDb').textContent = fmtDb(+e.target.value); throttled('master', 'SetMasterVolume', { Value: e.target.value }); });
$('#mListen').addEventListener('click', () => cmd('Monitor'));
$('#aList').addEventListener('input', e => {
  const r = e.target.closest('[data-n]'); if (!r || !e.target.classList.contains('afader')) return;
  r.querySelector('.ameta span').textContent = fmtDb(+e.target.value);
  throttled('vol' + r.dataset.n, 'SetVolume', { Input: r.dataset.n, Value: e.target.value });
});
$('#aList').addEventListener('click', e => {
  const r = e.target.closest('[data-n]'), b = e.target.closest('[data-a]'); if (!r || !b) return;
  if (b.dataset.a === 'mute') cmd('ToggleMute', { Input: r.dataset.n });
  if (b.dataset.a === 'afv') cmd('AudioFollowVideo', { Input: r.dataset.n });
});

/* ---------- titles tab ---------- */
const FIELDS = {
  lower: [['name', 'Name'], ['title', 'Title']],
  ticker: [['label', 'Label'], ['text', 'Text']],
  score: [['teamA', 'Team A'], ['teamB', 'Team B'], ['period', 'Period']],
  countdown: [['cdLabel', 'Label']],
  headline: [['headline', 'Headline'], ['sub', 'Subtext']]
};
$('#tList').addEventListener('click', e => {
  const c = e.target.closest('[data-n]'), b = e.target.closest('[data-a]'); if (!c || !b) return;
  const n = c.dataset.n, a = b.dataset.a;
  if (a === 'update') {
    c.querySelectorAll('[data-f]').forEach(inp => { if (inp.dataset.dirty) { cmd('SetText', { Input: n, Field: inp.dataset.f, Value: inp.value }); delete inp.dataset.dirty; } });
    toast('Title updated');
  } else if (a.startsWith('ovl')) cmd('Overlay', { Channel: +a.slice(3), Input: n });
  else if (a === 'sa+') cmd('ScoreAdd', { Input: n, Team: 'A', Value: 1 });
  else if (a === 'sa-') cmd('ScoreAdd', { Input: n, Team: 'A', Value: -1 });
  else if (a === 'sb+') cmd('ScoreAdd', { Input: n, Team: 'B', Value: 1 });
  else if (a === 'sb-') cmd('ScoreAdd', { Input: n, Team: 'B', Value: -1 });
  else if (a === 'sreset') cmd('ScoreReset', { Input: n });
  else if (a === 'cd') cmd('CountdownToggle', { Input: n, Part: b.dataset.p });
  else if (a === 'cdr') cmd('CountdownReset', { Input: n, Part: b.dataset.p });
  else if (a === 'tk') cmd('Ticker', { Input: n, Part: b.dataset.p });
  else if (a === 'pvw') cmd('Preview', { Input: n });
});
$('#tList').addEventListener('input', e => { if (e.target.dataset.f) e.target.dataset.dirty = '1'; });

/* ---------- media tab ---------- */
$('#vList').addEventListener('click', e => {
  const c = e.target.closest('[data-n]'), b = e.target.closest('[data-a]'); if (!c || !b) return;
  const n = c.dataset.n;
  const map = { play: 'PlayPause', restart: 'Restart', next: 'NextItem', prev: 'PreviousItem', loop: 'Loop', pvw: 'Preview', cut: 'Program' };
  if (map[b.dataset.a]) cmd(map[b.dataset.a], { Input: n });
});

/* ---------- outputs tab ---------- */
$('#oRec').addEventListener('click', () => cmd('ToggleRecording'));
$('#oStream').addEventListener('click', () => { if (st && (st.stream.state === 'live' || st.stream.state === 'starting')) { if (confirm('Stop streaming?')) cmd('StopStreaming'); } else cmd('StartStreaming'); });
$('#oSnap').addEventListener('click', () => { cmd('Snapshot'); toast('Snapshot saved on the studio computer'); });
$('#oOff').addEventListener('click', () => cmd('OverlayOffAll'));
$$('[data-mark]').forEach(b => b.addEventListener('click', () => cmd('ReplayMark', { Value: b.dataset.mark })));
$$('[data-speed]').forEach(b => b.addEventListener('click', () => cmd('ReplayPlay', { Value: b.dataset.speed })));
$('#rPause').addEventListener('click', () => cmd('ReplayPause'));
$('#rLive').addEventListener('click', () => cmd('ReplayLive'));
$('#rIn').addEventListener('click', () => cmd('ReplayMarkIn'));
$('#rOut').addEventListener('click', () => cmd('ReplayMarkOut'));
$('#rAll').addEventListener('click', () => cmd('ReplayPlayAllEvents'));
$('#rAng').addEventListener('click', () => { if (st) cmd('ReplayAngle', { Value: ((st.replay.angle + 1) % Math.max(1, st.replay.angles)) + 1 }); });
$('#rQuad').addEventListener('click', () => cmd('ReplayQuadView'));
$('#ovlOff').addEventListener('click', () => cmd('OverlayOffAll'));
$('#btnGrid').addEventListener('click', e => { const b = e.target.closest('[data-sc]'); if (b) cmd('Shortcut', { Value: b.dataset.sc }); });
$('#scrGrid').addEventListener('click', e => { const b = e.target.closest('[data-scr]'); if (!b) return; const name = b.dataset.scr; cmd(st && st.running.includes(name) ? 'ScriptStop' : 'ScriptStart', { Value: name }); });
let bSig = '';

/* ---------- tally ---------- */
$('#tGrid').addEventListener('click', e => { const b = e.target.closest('.ib'); if (b) openTally(+b.dataset.n); });
let wake = null;
async function openTally(n) {
  tallyInput = n;
  location.hash = 'tally=' + n;
  $('#tallyFull').classList.remove('hidden');
  try { if (navigator.wakeLock) wake = await navigator.wakeLock.request('screen'); } catch (e) { }
  if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => { });
  renderTally();
}
$('#tExit').addEventListener('click', () => {
  tallyInput = null; $('#tallyFull').classList.add('hidden'); history.replaceState(null, '', location.pathname + '#tally');
  if (wake) { wake.release().catch(() => { }); wake = null; }
  if (document.fullscreenElement) document.exitFullscreen().catch(() => { });
});
function renderTally() {
  if (!tallyInput) return;
  const el = $('#tallyFull');
  const inp = st && st.inputs.find(i => i.n === tallyInput);
  const onP = st && st.tally.program.includes(tallyInput), onV = st && st.tally.preview.includes(tallyInput);
  el.className = 'tallyfull' + (onP ? ' pgm' : onV ? ' pvw' : '');
  $('#tNum').textContent = tallyInput;
  $('#tName').textContent = inp ? inp.name : 'No such input';
  $('#tState').textContent = onP ? 'On air' : onV ? 'Preview' : '';
}

/* ---------- render ---------- */
let gridSig = '', aSig = '', tSig = '', vSig = '';
function lit(el, cls, on) { el.className = el.className.replace(/\s(red|green|amber|white|blue|blink)\b/g, '') + (on ? ' ' + cls : ''); }
function render() {
  if (!st) return;
  const tab = (document.querySelector('.tabs button.on') || {}).dataset?.tab || 'switch';
  const byN = n => st.inputs.find(i => i.n === n);
  $('#pgmName').textContent = byN(st.pgm) ? byN(st.pgm).name : '';
  $('#pvwName').textContent = byN(st.pvw) ? byN(st.pvw).name : '';
  $('#bRec').classList.toggle('hidden', st.rec.state !== 'live');
  $('#bLive').classList.toggle('hidden', st.stream.state !== 'live');
  // input grids
  const sig = st.inputs.map(i => i.n + i.name).join('|');
  if (sig !== gridSig) {
    gridSig = sig;
    const html = st.inputs.map(i => `<button class="ib" data-n="${i.n}"><b>${i.n}</b><span>${esc(i.name)}</span></button>`).join('');
    $('#inGrid').innerHTML = html; $('#tGrid').innerHTML = html;
  }
  const ovlInputs = new Set(st.ovl.filter(o => o.onAir).map(o => o.input));
  $$('#inGrid .ib, #tGrid .ib').forEach(b => {
    const n = +b.dataset.n;
    b.classList.toggle('pgm', st.tally.program.includes(n) && !ovlInputs.has(n) || n === st.pgm);
    b.classList.toggle('pvw', n === st.pvw && n !== st.pgm);
    b.classList.toggle('ovl', ovlInputs.has(n));
  });
  // transitions
  lit($('#auto'), 'red', st.trans);
  $$('#quick .k').forEach((b, i) => { const q = st.quick[i]; b.innerHTML = `T${i + 1} ${esc(STYLES[q.style])}<br><small style="font:400 11px var(--mono)">${(+q.rate).toFixed(2)} s</small>`; });
  $$('#styles .k').forEach(b => lit(b, 'amber', b.dataset.style === st.style));
  lit($('#nBkgd'), 'white', st.next.bkgd); lit($('#nKey'), 'white', st.next.key); lit($('#ftb'), 'red', st.ftb);
  if (!tbarActive) tb.value = st.trans ? st.p : 0;
  $$('#ovls .k').forEach((b, i) => {
    const o = st.ovl[i], inp = byN(o.input);
    b.innerHTML = `Ovl ${i + 1}<br><small style="font:500 11px var(--sans);text-transform:none;letter-spacing:0">${esc(inp ? inp.name : 'empty')}</small>`;
    lit(b, 'red', o.onAir);
  });
  // audio
  const aud = st.inputs.filter(i => i.audio);
  const as = aud.map(i => i.n + i.name).join('|');
  if (as !== aSig) {
    aSig = as;
    $('#aList').innerHTML = aud.length ? aud.map(i => `<div class="arow" data-n="${i.n}"><div class="ameta"><b>${i.n}. ${esc(i.name)}</b><span></span></div><div class="ameter"><i></i></div>
      <input type="range" class="afader" min="-60" max="12" step="0.5" aria-label="${esc(i.name)} level"><div class="abtns"><button class="k sm" data-a="mute">Mute</button><button class="k sm" data-a="afv">AFV</button></div></div>`).join('')
      : '<p class="hint">No inputs with sound yet.</p>';
  }
  aud.forEach(i => {
    const r = $(`#aList [data-n="${i.n}"]`); if (!r) return;
    const f = r.querySelector('.afader');
    if (document.activeElement !== f) { f.value = i.audio.db; r.querySelector('.ameta span').textContent = fmtDb(i.audio.db); }
    lit(r.querySelector('[data-a=mute]'), 'red', i.audio.mute);
    lit(r.querySelector('[data-a=afv]'), 'amber', i.audio.afv);
  });
  if (document.activeElement !== $('#mFader')) { $('#mFader').value = st.masterDb; $('#mDb').textContent = fmtDb(st.masterDb); }
  lit($('#mListen'), 'green', st.monitor);
  // titles
  if (tab === 'titles') {
    const titles = st.inputs.filter(i => i.title);
    const ts = titles.map(i => i.n + i.title.template + i.name + (i.title.parts ? JSON.stringify(i.title.parts) : '')).join('|');
    if (ts !== tSig) {
      tSig = ts;
      $('#tList').innerHTML = titles.length ? titles.map(i => {
        const T = i.title;
        const fields = ((T.parts && T.parts.fields) || FIELDS[T.template] || []).map(([f, l, area]) => `<label class="lf">${esc(l)} ${area || f === 'text' ? `<textarea data-f="${f}"></textarea>` : `<input type="text" data-f="${f}">`}</label>`).join('');
        const score = T.template === 'score' || (T.parts && T.parts.score) ? `<div class="score"><div><b data-r="teamA"></b><span class="big2" data-r="scoreA"></span><div class="keys c2"><button class="k" data-a="sa+">+1</button><button class="k" data-a="sa-">−1</button></div></div>
          <div><b data-r="teamB"></b><span class="big2" data-r="scoreB"></span><div class="keys c2"><button class="k" data-a="sb+">+1</button><button class="k" data-a="sb-">−1</button></div></div></div>` : '';
        const P = T.parts || {}, tm = P.timers || [], tk = P.tickers || [];
        const cd = tm.map(([k, nm], x) => `${tm.length > 1 ? `<small>${esc(nm)}</small>` : ''}<div class="big2" data-lt="${k}"></div><div class="keys c3"><button class="k" data-a="cd" data-p="${k}">Start</button><button class="k" data-a="cdr" data-p="${k}">Reset</button>${score && !x ? '<button class="k" data-a="sreset">Reset score</button>' : '<span></span>'}</div>`).join('')
          + tk.map(([k, nm]) => `<div class="keys c2"><button class="k" data-a="tk" data-p="${k}" data-nm="${esc(tk.length > 1 ? nm : 'ticker')}"></button><span></span></div>`).join('');
        return `<div class="tcard" data-n="${i.n}"><h3>${i.n}. ${esc(i.name)} <small>${esc(T.template === 'canvas' ? 'free design' : T.template)}</small></h3>${score}${cd}
          ${fields ? `<div class="lcd">${fields}</div><div class="keys c2"><button class="k green" data-a="update">Update text</button><button class="k" data-a="pvw">Preview</button></div>` : ''}
          <div class="keys c4">${[1, 2, 3, 4].map(c => `<button class="k" data-a="ovl${c}">Ovl ${c}</button>`).join('')}</div></div>`;
      }).join('') : '<div class="tcard"><p class="hint">No title inputs. Add one in the studio with Add input, Title.</p></div>';
    }
    titles.forEach(i => {
      const c = $(`#tList [data-n="${i.n}"]`); if (!c) return;
      c.querySelectorAll('[data-f]').forEach(inp => { if (!inp.dataset.dirty && document.activeElement !== inp) inp.value = i.title[inp.dataset.f] ?? ''; });
      c.querySelectorAll('[data-r]').forEach(el => { const k = el.dataset.r; el.textContent = i.title[k]; });
      const L = i.title.live || {};
      c.querySelectorAll('[data-lt]').forEach(el => { const q = L[el.dataset.lt]; if (q) el.textContent = fmtT(q.left); });
      c.querySelectorAll('[data-a=cd]').forEach(b => { const on = !!(L[b.dataset.p] || {}).run; b.textContent = on ? 'Stop' : 'Start'; lit(b, 'green', on); });
      c.querySelectorAll('[data-a=tk]').forEach(b => { const on = (L[b.dataset.p] || {}).run !== false; b.textContent = (on ? 'Pause ' : 'Run ') + b.dataset.nm; lit(b, 'amber', !on); });
      c.querySelectorAll('[data-a^=ovl]').forEach(btn => { const ch = +btn.dataset.a.slice(3) - 1; lit(btn, 'red', st.ovl[ch].onAir && st.ovl[ch].input === i.n); });
    });
  }
  // media
  if (tab === 'media') {
    const vids = st.inputs.filter(i => i.media);
    const vs = vids.map(i => i.n + i.name).join('|');
    if (vs !== vSig) {
      vSig = vs;
      $('#vList').innerHTML = vids.length ? vids.map(i => `<div class="tcard" data-n="${i.n}"><h3>${i.n}. ${esc(i.name)} <small data-r="time"></small></h3><div class="prog"><i></i></div>
        <div class="keys c4"><button class="k" data-a="play">Play</button><button class="k" data-a="restart">Restart</button><button class="k" data-a="loop">Loop</button>${['list', 'photos'].includes(i.type) ? '<button class="k" data-a="next">Next</button>' : '<span></span>'}</div>
        <div class="keys c2"><button class="k" data-a="pvw">Preview</button><button class="k" data-a="cut">Cut to program</button></div></div>`).join('') : '<div class="tcard"><p class="hint">No video or playlist inputs.</p></div>';
    }
    vids.forEach(i => {
      const c = $(`#vList [data-n="${i.n}"]`); if (!c) return;
      const m = i.media;
      c.querySelector('.prog i').style.width = (m.dur ? m.pos / m.dur * 100 : 0).toFixed(1) + '%';
      c.querySelector('[data-r=time]').textContent = m.dur ? `${fmtT(m.pos)} / ${fmtT(m.dur)}${m.items ? ` · ${m.item}/${m.items}` : ''}` : m.items ? `${m.item} / ${m.items}` : '';
      const pb = c.querySelector('[data-a=play]'); pb.textContent = m.playing ? 'Pause' : 'Play'; lit(pb, 'green', m.playing);
      lit(c.querySelector('[data-a=loop]'), 'amber', m.loop);
    });
  }
  // outputs
  lit($('#oRec'), 'red', st.rec.state === 'live');
  $('#oRec').textContent = st.rec.state === 'live' ? 'Stop rec ' + fmtT((Date.now() - st.rec.t0) / 1000) : 'Record';
  const live = st.stream.state === 'live' || st.stream.state === 'starting';
  lit($('#oStream'), 'red', live);
  $('#oStream').textContent = st.stream.state === 'live' ? 'Stop stream' : st.stream.state === 'starting' ? 'Connecting' : 'Stream';
  $('#oMsg').textContent = st.stream.msg && st.stream.state === 'error' ? st.stream.msg : '';
  const bs = JSON.stringify([st.buttons, st.scripts]);
  if (bs !== bSig) {
    bSig = bs;
    $('#btnGrid').innerHTML = (st.buttons || []).map(b => `<button class="k" data-sc="${esc(b.id)}">${esc(b.label)}</button>`).join('');
    $('#scrGrid').innerHTML = (st.scripts || []).map(n => `<button class="k" data-scr="${esc(n)}">${esc(n)}</button>`).join('');
    $('#btnZone').hidden = !(st.buttons || []).length && !(st.scripts || []).length;
  }
  document.querySelectorAll('#scrGrid [data-scr]').forEach(b => lit(b, 'red', (st.running || []).includes(b.dataset.scr)));
  lit($('#rIn'), 'amber', st.replay.markIn);
  $('#rAng').textContent = 'Angle ' + 'ABCD'[st.replay.angle || 0];
  $('#rAng').hidden = $('#rQuad').hidden = (st.replay.angles || 1) < 2;
  lit($('#rQuad'), 'white', st.replay.quad);
  $('#rState').textContent = st.replay.has ? ({ rec: 'Live', cued: 'Cued', play: 'Playing ' + Math.round(st.replay.speed * 100) + '%', hold: 'Ended' }[st.replay.state] || '') : 'Add a replay input in the studio';
  renderTally();
}
function levels(m) {
  if (!st) return;
  st.inputs.forEach((i, k) => {
    const r = $(`#aList [data-n="${i.n}"] .ameter i`);
    if (r) r.style.width = (100 - Math.max(0, m.v[k]) * 100).toFixed(1) + '%';
  });
  $('#mL').style.width = (100 - m.m[0] * 100).toFixed(1) + '%';
  $('#mR').style.width = (100 - m.m[1] * 100).toFixed(1) + '%';
}

/* ---------- start ---------- */
const h = location.hash;
if (h.startsWith('#tally')) { showTab('tally'); const n = +(h.split('=')[1] || 0); if (n) openTally(n); }
else showTab(localStorage.getItem('tally-remote-tab') || 'switch');
setInterval(() => { if (st && st.rec.state === 'live') render(); }, 1000);
