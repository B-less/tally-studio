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
    <div class="legend">Transition <button class="lbtn lx" id="transCfg">Settings</button></div>
    <div class="keys styles" id="styles"></div>
    <div class="crow">
      <label class="lf mini"><span>Duration</span><input type="number" id="rateIn" min="0.05" max="10" step="0.05"> <small>s</small></label>
      <div class="keys c2 nexts"><button class="k" id="nextBkgd" title="Include the background in the next transition">Bkgd</button><button class="k" id="nextKey" title="Include overlay 1 in the next transition (T)">Ovl 1</button></div>
    </div>
    <div class="hbar"><span>A</span><input type="range" id="tbar" min="0" max="1000" step="1" value="0" aria-label="T-bar manual transition"><span>B</span></div>
  </div>
  <div class="zone cov">
    <div class="legend">Overlays <button class="lbtn lx" id="ovlOff" title="Take every overlay off">All off</button></div>
    <div id="ovlRows" class="ovlgrid"></div>
  </div>
  <div class="zone cftb">
    <div class="legend">Fade to black</div>
    <button class="k big" id="ftbBtn" title="B">FTB</button>
  </div>
  <div class="zone crep">
    <div class="legend">Instant replay</div>
    <div class="rlcd"><span id="repState">Live</span><b id="repBuf">0.0 s</b></div>
    <div class="keys c4"><button class="k" data-mark="4">Last 4 s</button><button class="k" data-mark="8">Last 8 s</button><button class="k" id="repIn" title="Start an event">In</button><button class="k" id="repOut" title="End the event and save it">Out</button></div>
    <div class="keys c4"><button class="k" data-speed="1">100%</button><button class="k" data-speed="0.5">50%</button><button class="k" data-speed="0.25">25%</button><button class="k" id="repPause">Pause</button></div>
    <div class="keys c4"><span class="angles" id="repAngles"></span><button class="k" id="repEvents">Events</button><button class="k" id="repLive">Live</button></div>
  </div>`;

  const st = $('#styles', host);
  for (const [k, label] of Object.entries(STYLES)) {
    const b = document.createElement('button'); b.className = 'k'; b.dataset.style = k; b.textContent = label;
    b.addEventListener('click', () => { S.style = k; hooks.changed(); });
    st.append(b);
  }
  $('#transCfg', host).addEventListener('click', () => hooks.transSettings());
  P.rate = $('#rateIn', host);
  P.rate.addEventListener('change', () => { const v = parseFloat(P.rate.value); if (v > 0) { S.rate = Math.min(10, Math.max(0.05, v)); hooks.changed(); } });
  $('#nextBkgd', host).addEventListener('click', () => sw.toggleNext('bkgd'));
  $('#nextKey', host).addEventListener('click', () => sw.toggleNext('key'));

  // horizontal T-bar: drag from either end, it snaps to the end it finishes at
  const tb = P.tbar = $('#tbar', host);
  tb.addEventListener('input', () => sw.tbarInput(tb.value / 1000));
  tb.addEventListener('change', () => { if (!S.trans) tb.value = S.tbarBase * 1000; });
  sw.bindTbar({ set: v => { tb.value = Math.round(v * 1000); }, get: () => tb.value / 1000 });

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
  $('#ftbBtn', host).addEventListener('click', sw.toggleFtb);
  $('#ovlOff', host).addEventListener('click', sw.ovlOffAll);
  $$('[data-mark]', host).forEach(b => b.addEventListener('click', () => sw.replayMark(+b.dataset.mark)));
  $$('[data-speed]', host).forEach(b => b.addEventListener('click', () => sw.replayPlay(+b.dataset.speed)));
  $('#repPause', host).addEventListener('click', sw.replayPause);
  $('#repLive', host).addEventListener('click', sw.replayLive);
  $('#repIn', host).addEventListener('click', sw.replayMarkIn);
  $('#repOut', host).addEventListener('click', sw.replayMarkOut);
  $('#repEvents', host).addEventListener('click', () => hooks.replayDialog());
  P.host = host;
}

export function refreshControls() {
  const host = P.host; if (!host) return;
  $$('#styles .k', host).forEach(b => lit(b, 'amber', b.dataset.style === S.style));
  if (document.activeElement !== P.rate) P.rate.value = S.rate.toFixed(2);
  if (!S.trans && document.activeElement !== P.tbar) P.tbar.value = S.tbarBase * 1000;
  lit($('#nextBkgd', host), 'white', S.next.bkgd);
  lit($('#nextKey', host), 'white', S.next.key);
  S.ovl.forEach((o, i) => {
    const inp = getInput(o.input);
    P.ovl[i].lcd.textContent = inp ? inp.name : 'Empty: click to load preview';
    lit(P.ovl[i].cutB, 'red', o.onAir && !o.moving);
    lit(P.ovl[i].autoB, 'red', o.moving);
  });
  const f = S.ftb, ftbB = $('#ftbBtn', host);
  lit(ftbB, 'red', f.on || f.moving);
  if (f.on || f.moving) ftbB.classList.add('blink');
  const r = S.replay;
  $('#repState', host).textContent = { rec: 'Live, buffering', cued: 'Clip cued', play: `Playing ${Math.round(r.speed * 100)}%`, hold: 'Clip ended' }[r.state] || r.state;
  $$('[data-speed]', host).forEach(b => lit(b, 'red', r.state === 'play' && Math.abs(+b.dataset.speed - r.speed) < 0.01));
  lit($('#repLive', host), 'green', r.state === 'rec');
  lit($('#repIn', host), 'amber', r.markIn != null);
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
    const v = Math.round(Math.abs(S.tbarBase - S.p) * 1000);
    if (+P.tbar.value !== v) P.tbar.value = v;
  }
  const rb = $('#repBuf', P.host);
  const txt = S.replay.clip ? `${(S.replay.pos / S.fps).toFixed(1)} / ${(S.replay.clip.len / S.fps).toFixed(1)} s` : `${bufSec.toFixed(1)} s`;
  if (rb.textContent !== txt) rb.textContent = txt;
}
export { esc };
