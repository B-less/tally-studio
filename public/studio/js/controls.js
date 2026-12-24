// The studio's own on-screen controls: transition, T-bar, overlays, fade to black and replay.
// The hardware-style Tally Switcher is a separate app that connects over Wi-Fi.
import { S, STYLES, getInput } from './state.js';
import { $, $$, esc } from './util.js';
import * as sw from './switcher.js';

function lit(el, cls, on) {
  el.className = el.className.replace(/\s(red|green|amber|white|blue|blink)\b/g, '') + (on ? ' ' + cls : '');
  el.setAttribute('aria-pressed', !!on);
}

const P = {};
let hooks = {};
export function buildControls(host, h) {
  hooks = h;
  host.innerHTML = `
  <div class="zone ctr">
    <div class="legend">Transition for Auto and the T-bar <button class="lbtn lx" id="transCfg">Settings</button></div>
    <div class="keys styles" id="styles"></div>
    <div class="crow">
      <span class="hint">Next transition moves:</span>
      <div class="keys c2 nexts"><button class="k" id="nextBkgd" title="Include the background in the next transition">Background</button><button class="k" id="nextKey" title="Include overlay 1 in the next transition (T)">Overlay 1</button></div>
    </div>
  </div>
  <div class="zone cov">
    <div class="legend">Overlays <button class="lbtn lx" id="ovlOff" title="Take every overlay off">All off</button></div>
    <div id="ovlRows" class="ovlgrid"></div>
  </div>
  <div class="zone crep">
    <div class="legend">Instant replay</div>
    <div class="rlcd"><span id="repState">Live</span><b id="repBuf">0.0 s</b></div>
    <div class="keys c4"><button class="k" id="repIn" title="Start an event">Mark in</button><button class="k" id="repOut" title="End the event and save it">Mark out</button><button class="k" id="repPause">Pause</button><button class="k" id="repLive">Live</button></div>
    <div class="keys" style="grid-template-columns:repeat(5,minmax(0,1fr))" role="group" aria-label="Keep the last seconds">${[4, 5, 8, 10, 20].map(n => `<button class="k" data-mark="${n}" title="Keep the last ${n} seconds">Last ${n} s</button>`).join('')}</div>
    <div class="keys c4"><button class="k" data-speed="1">100%</button><button class="k" data-speed="0.5">50%</button><button class="k" data-speed="0.25">25%</button><button class="k" id="repEvents">Events</button></div>
    <div class="keys c4"><span class="angles" id="repAngles" style="grid-column:1/-1"></span></div>
  </div>`;

  const st = $('#styles', host);
  for (const [k, label] of Object.entries(STYLES)) {
    const b = document.createElement('button'); b.className = 'k'; b.dataset.style = k; b.textContent = label;
    b.addEventListener('click', () => { S.style = k; hooks.changed(); });
    st.append(b);
  }
  const sel = P.style = $('#styleSel');
  sel.innerHTML = Object.entries(STYLES).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('');
  sel.addEventListener('change', () => { S.style = sel.value; sel.blur(); hooks.changed(); });
  $('#transCfg', host).addEventListener('click', () => hooks.transSettings());
  P.rate = $('#rateIn');
  P.rate.addEventListener('change', () => { const v = parseFloat(P.rate.value); if (v > 0) { S.rate = Math.min(10, Math.max(0.05, v / 1000)); hooks.changed(); } });
  $('#nextBkgd', host).addEventListener('click', () => sw.toggleNext('bkgd'));
  $('#nextKey', host).addEventListener('click', () => sw.toggleNext('key'));

  // T-bar: it goes back to its start when the transition is done
  let down = false;
  const tb = P.tbar = $('#tbar');
  const fill = () => tb.style.setProperty('--p', tb.value / 10 + '%'); P.fill = fill;
  tb.addEventListener('input', () => { fill(); sw.tbarInput(tb.value / 1000); });
  tb.addEventListener('pointerdown', () => { down = true; });
  for (const e of ['pointerup', 'pointercancel']) addEventListener(e, () => { if (down) { down = false; setTimeout(sw.tbarRelease); } });
  sw.bindTbar({ set: v => { tb.value = Math.round(v * 1000); fill(); }, held: () => down });

  P.ovl = S.ovl.map((_, i) => {
    const row = document.createElement('div'); row.className = 'orow';
    row.innerHTML = `<div class="olcd" title="Click to put the preview input in this overlay"><b>${i + 1}</b><span></span></div><button class="k">Cut</button><button class="k">Auto</button><button class="k cog" aria-label="Overlay ${i + 1} settings">&#9881;</button>`;
    const [lcd, cutB, autoB, cog] = row.children;
    lcd.addEventListener('click', () => sw.ovlAssign(i, S.pvw));
    cutB.addEventListener('click', () => sw.ovlToggle(i, null, true));
    autoB.addEventListener('click', () => sw.ovlToggle(i, null, false));
    cog.addEventListener('click', () => hooks.overlaySettings(i));
    $('#ovlRows', host).append(row);
    return { lcd: lcd.querySelector('span'), cutB, autoB };
  });
  $('#ftbBtn').addEventListener('click', sw.toggleFtb);
  $('#ovlOff', host).addEventListener('click', sw.ovlOffAll);
  $$('[data-mark]', host).forEach(b => b.addEventListener('click', () => sw.replayMark(+b.dataset.mark)));
  $$('[data-speed]', host).forEach(b => b.addEventListener('click', () => sw.replayPlay(+b.dataset.speed)));
  $('#repPause', host).addEventListener('click', sw.replayPause);
  $('#repLive', host).addEventListener('click', sw.replayLive);
  $('#repIn', host).addEventListener('click', sw.replayMarkIn);
  $('#repOut', host).addEventListener('click', sw.replayMarkOut);
  $('#repEvents', host).addEventListener('click', () => hooks.replayDialog());
  P.host = host;
  // drawers above the bottom bar: one open at a time. The workspace remembers which.
  $$('#drawers [data-drawer]').forEach(b => b.addEventListener('click', () => hooks.drawer(drawer === b.dataset.drawer ? '' : b.dataset.drawer)));
}

let drawer = '';
export function showDrawer(k) {
  drawer = ['trans', 'ovl', 'rep'].includes(k) ? k : ''; P.host.classList.toggle('hidden', !drawer); P.host.dataset.show = drawer;
  $$('#drawers [data-drawer]').forEach(b => { lit(b, 'white', b.dataset.drawer === drawer); b.removeAttribute('aria-pressed'); b.setAttribute('aria-expanded', b.dataset.drawer === drawer); });
}
export function refreshControls() {
  const host = P.host; if (!host) return;
  $$('#styles .k', host).forEach(b => lit(b, 'blue', b.dataset.style === S.style));
  if (document.activeElement !== P.style && P.style.value !== S.style) P.style.value = S.style;
  if (document.activeElement !== P.rate) P.rate.value = Math.round(S.rate * 1000);
  if (!S.trans && document.activeElement !== P.tbar) { P.tbar.value = 0; P.fill(); }
  lit($('#nextBkgd', host), 'white', S.next.bkgd);
  lit($('#nextKey', host), 'white', S.next.key);
  S.ovl.forEach((o, i) => {
    const inp = getInput(o.input);
    P.ovl[i].lcd.textContent = inp ? inp.name : 'Empty';
    lit(P.ovl[i].cutB, 'red', o.onAir && !o.moving);
    const qb = $(`#ovq [data-o="${i}"]`); lit(qb, 'red', !!inp && (o.onAir || o.moving)); qb.children[1].textContent = inp ? inp.name : 'Empty'; qb.children[2].textContent = inp && (o.onAir || o.moving) ? 'ON' : ''; qb.classList.toggle('has', !!inp && !o.onAir && !o.moving); qb.setAttribute('aria-pressed', !!o.onAir);
    qb.title = !inp ? `Overlay ${i + 1}: empty. Click to show the preview input in it.` : `Overlay ${i + 1}: ${inp.name}, ${o.onAir ? 'on air. Click to turn it off' : 'off. Click to show it'} (Shift: cut). Right-click to empty it.`;
    lit(P.ovl[i].autoB, 'red', o.moving);
  });
  const onAir = S.ovl.filter(o => o.onAir).length, oc = $('#ovlCount');
  oc.textContent = onAir || ''; oc.title = onAir ? `${onAir} on air` : '';
  const f = S.ftb, ftbB = $('#ftbBtn');
  lit(ftbB, 'red', f.on || f.moving);
  if (f.on || f.moving) ftbB.classList.add('blink');
  const r = S.replay;
  $('#repState', host).textContent = { rec: 'Live, buffering', cued: 'Clip cued', play: `Playing ${Math.round(r.speed * 100)}%`, hold: 'Clip ended' }[r.state] || r.state;
  $$('[data-speed]', host).forEach(b => lit(b, 'red', r.state === 'play' && Math.abs(+b.dataset.speed - r.speed) < 0.01));
  lit($('#repLive', host), 'green', r.state === 'rec');
  lit($('#repIn', host), 'blue', r.markIn != null);
  const ab = $('#repAngles', host), src = r.sources || ['pgm'];
  const want = src.length + (src.length > 1 ? 1 : 0);
  if (ab.childElementCount !== want) {
    ab.innerHTML = src.map((x, a) => `<button class="k" data-ang="${a}" title="Angle ${'ABCD'[a]}">${'ABCD'[a]}</button>`).join('') + (src.length > 1 ? '<button class="k" data-quad title="Show all angles">Quad</button>' : '');
    ab.querySelectorAll('[data-ang]').forEach(b => b.addEventListener('click', () => sw.replayAngle(+b.dataset.ang)));
    const q = ab.querySelector('[data-quad]'); if (q) q.addEventListener('click', () => sw.replayQuad());
  }
  ab.querySelectorAll('[data-ang]').forEach(b => lit(b, 'white', +b.dataset.ang === (r.angle || 0)));
  const q = ab.querySelector('[data-quad]'); if (q) lit(q, 'white', !!r.quad);
}

export function frameControls(bufSec) {
  if (!P.host) return;
  // keep the bar in step with transitions started elsewhere (Auto, the remote, the Tally Switcher)
  if (S.trans && !S.trans.manual) {
    const v = Math.round(S.p * 1000);
    if (+P.tbar.value !== v) { P.tbar.value = v; P.fill(); }
  }
  const rb = $('#repBuf', P.host);
  const txt = S.replay.clip ? `${S.replay.pos.toFixed(1)} / ${S.replay.clip.len.toFixed(1)} s` : `${bufSec.toFixed(1)} s`;
  if (rb.textContent !== txt) rb.textContent = txt;
}
export { esc };
