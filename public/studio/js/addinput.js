// The Add input window: kinds of input on the left, what can be added on the right (media files, title designs, colours, set-up).
import { S, TYPES, newInput, getInput, inputNum } from './state.js';
import { $, esc, clamp, toast, upload } from './util.js';
import { drawDesign, boxOf, fromTemplate } from './design.js';
import { GALLERY, GALLERY_CATS } from './gallery.js';
import { openCanvas } from './canvas.js';
import { R } from './render.js';
import { SETS } from './sets.js';
import { listSets, makeSet, setName, importFolder } from './vset.js';
import { titlePage } from './gtitle.js';
import { openLink, isStream } from './weblink.js';

const GROUPS = {
  Live: ['camera', 'screen', 'web', 'guest', 'netstream', 'delay'],
  Media: ['video', 'list', 'image', 'photos', 'audiofile', 'replay'],
  Graphics: ['title', 'vset', 'scene', 'color', 'clock', 'bars', 'black'],
  Sound: ['audio']
};
const ABOUT = {
  camera: ['Webcam, capture card or virtual camera.', 'webcam usb capture card ptz'], screen: ['A whole screen, one window or a browser tab, with its sound.', 'desktop share powerpoint slides window'],
  web: ['Any web page, live, with its sound: scores, maps, chat, donation alerts, web videos.', 'website internet page url link html youtube chrome alerts'],
  guest: ['Someone joins from a phone or laptop with a link. They hear the show without their own voice.', 'remote caller zoom interview'], netstream: ['SRT, RTSP, RTMP, HLS or UDP from a camera, an encoder or another PC.', 'ip camera srt rtsp rtmp hls'],
  delay: ['Shows program or another input up to 60 seconds late: a second look at a moment, or a safety delay.', 'late seconds instant'], video: ['One MP4, WebM or MOV file, from this computer or a web link.', 'clip movie mp4 stinger url link web internet online youtube'], list: ['Several videos played one after another.', 'vt clips movies'],
  image: ['PNG, JPG or WebP. Transparency is kept, so logos work as overlays.', 'logo picture png jpg'], photos: ['Many photos one after another, with a crossfade and a slow zoom.', 'slideshow pictures gallery images'], audiofile: ['MP3, WAV, AAC or OGG: music, jingles, sound effects.', 'music mp3 sound url link web'],
  replay: ['Keeps the last seconds of up to four angles, to play again slowed down.', 'slow motion sport'], title: ['Pick a design, then change any piece of it on the canvas.', 'lower third ticker score scoreboard countdown timer headline text name graphics'],
  vset: ['Ready-made studios to put behind a presenter, or to use as a background.', 'virtual set studio background green screen news desk talk show'],
  scene: ['Combines inputs: side by side, grid, picture in picture, or placed freely.', 'multi view split pip layers'], color: ['A plain colour.', 'colour solid background'], clock: ['A live clock on a plain background.', 'time'], bars: ['A test pattern for checking screens and streams.', 'test pattern'], black: ['A plain black picture.', 'blank'],
  audio: ['A microphone or an audio interface, with no picture.', 'mic microphone line in']
};
const NAMES = { ...TYPES, vset: 'Virtual studio' };
const PEOPLE = ['camera', 'guest', 'netstream', 'video', 'screen', 'web']; // inputs that can stand in front of a set
const SWATCHES = ['#0f5c6e', '#123a5a', '#1f5f43', '#7a3cc2', '#9c1f3f', '#c4552d', '#f0a000', '#33404a', '#f3f5f6', '#101418', '#00b140', '#0047bb'];
const MEDIA = { video: 'video', image: 'image', audiofile: 'audio' };
const DIRECT = ['bars', 'clock', 'black'];
let sel = 'camera', gcat = 'lower';

export function openAdd(d, H, editInput) {
  d.innerHTML = `<h2>Add input</h2><div class="addwin">
    <div class="addnav"><input type="search" id="adFind" placeholder="Search" aria-label="Search inputs and title designs" autocomplete="off"><div id="adNav"></div></div>
    <div class="addpane" id="adPane"></div></div>
    <div class="row-end"><button class="k" id="addCancel">Close</button></div>`;
  const find = $('#adFind', d), pane = $('#adPane', d), nav = $('#adNav', d);
  let thumbs = [], timer = 0;
  const add = (inp, then) => { d.close(); Promise.resolve(H.addInput(inp)).then(() => then && then(inp)); };
  const setup = t => { if (t === 'replay' && S.inputs.some(i => i.type === 'replay')) { toast('There is already a replay input.'); return; } d.close(); editInput(newInput(t), true); };
  const named = (t, f) => newInput(t, { src: f.url, srcName: f.name, name: f.name.replace(/\.[^.]+$/, '').slice(0, 24) });
  const titles = list => `<div class="gal">${list.map(g => `<div class="gitem"><canvas width="352" height="198" data-g="${g.id}" aria-hidden="true"></canvas><b>${esc(g.name)}</b><span class="lbtns"><button class="lbtn" data-gadd="${g.id}" aria-label="Add ${esc(g.name)}">Add</button><button class="lbtn" data-gedit="${g.id}" aria-label="Add ${esc(g.name)} and edit it">Add and edit</button></span></div>`).join('')}</div>`;
  const bindTitles = () => {
    thumbs = [...pane.querySelectorAll('canvas[data-g]')].map(cv => ({ x: cv.getContext('2d'), inp: newInput('title', { title: GALLERY.find(g => g.id === cv.dataset.g).make() }) }));
    pane.querySelectorAll('[data-gadd],[data-gedit]').forEach(b => b.addEventListener('click', () => {
      const g = GALLERY.find(q => q.id === (b.dataset.gadd || b.dataset.gedit)), inp = newInput('title', { title: g.make(), name: g.name.slice(0, 24) });
      add(inp, b.dataset.gedit || g.edit ? i => openCanvas(i.id) : null);
    }));
    paint();
  };
  // zoomed in on the design, so small titles can be read
  const paint = () => {
    const t = Date.now();
    for (const { x, inp } of thumbs) {
      const T = inp.title; if (T.template !== 'canvas') { T.items = fromTemplate(T); T.template = 'canvas'; }
      const b = T.items.map(i => boxOf(i, T)), W = x.canvas.width, H = x.canvas.height;
      const x0 = Math.max(0, Math.min(1280, ...b.map(q => q.x))), x1 = Math.min(1280, Math.max(0, ...b.map(q => q.x + q.w))), y0 = Math.max(0, Math.min(720, ...b.map(q => q.y))), y1 = Math.min(720, Math.max(0, ...b.map(q => q.y + q.h)));
      const w = b.length ? clamp(Math.max(x1 - x0, (y1 - y0) * 16 / 9) * 1.12, 480, 1280) : 1280, h = w * 9 / 16, k = W / w;
      const vx = clamp((x0 + x1 - w) / 2, 0, 1280 - w), vy = clamp((y0 + y1 - h) / 2, 0, 720 - h);
      x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = '#4b555d'; x.fillRect(0, 0, W, H); x.fillStyle = '#535e67';
      for (let yy = 0; yy < H; yy += 18) for (let xx = (yy / 18) % 2 ? 18 : 0; xx < W; xx += 36) x.fillRect(xx, yy, 18, 18);
      x.setTransform(k, 0, 0, k, -vx * k, -vy * k); R.ui = true; try { drawDesign(x, T, 1280, 720, t); } finally { R.ui = false; }
    }
  };
  const head = t => `<div class="adhead"><h3>${esc(NAMES[t])}</h3><p>${esc(ABOUT[t][0])}</p></div>`;
  let seq = 0;
  const show = async () => {
    const my = ++seq, t = sel; thumbs = [];
    if (t === 'title') {
      pane.innerHTML = head(t) + `<div class="lbtns" role="group" aria-label="Title designs">${[...Object.entries(GALLERY_CATS), ['vmix', 'vMix titles']].map(([k, l]) => `<button class="lbtn${k === gcat ? ' on' : ''}" aria-pressed="${k === gcat}" data-gc="${k}">${l}</button>`).join('')}</div>` + (gcat === 'vmix' ? '<div id="gtPage"></div>' : titles(GALLERY.filter(g => g.cat === gcat)));
      pane.querySelectorAll('[data-gc]').forEach(b => b.addEventListener('click', () => { gcat = b.dataset.gc; show(); const n = pane.querySelector(`[data-gc="${gcat}"]`); if (n) n.focus({ preventScroll: true }); }));
      if (gcat === 'vmix') titlePage($('#gtPage', pane), i => add(i, x => x.rt.status || editInput(x, false, 'src')), () => my === seq); else bindTitles(); return;
    }
    if (t === 'vset') {
      const who = S.inputs.filter(i => PEOPLE.includes(i.type)), first = who.find(i => i.type === 'camera' || i.type === 'guest');
      pane.innerHTML = head(t) + `<label class="lf">Who is in front <select id="vsWho"><option value="">Nobody, only the set</option>${who.map(i => `<option value="${i.id}"${i === first ? ' selected' : ''}>${inputNum(i.id)}: ${esc(i.name)}</option>`).join('')}</select></label>
        <label class="lchk" id="vsKeyRow"><input type="checkbox" id="vsKey"> They have a green screen behind them: remove it</label>
        <p class="hint" id="vsHint"></p>
        <p class="sectitle">Layered sets on this computer</p><p class="hint">Sets in the vMix format: people sit behind the desk, videos play on the studio's screens, and the camera can move to a close-up. They stay on this computer. Check that your licence for them allows use outside vMix.</p>
        <div class="lbtns"><button class="lbtn on hidden" id="vsVmix"></button><label class="lbtn filebtn">Import a folder<input type="file" id="vsDir" webkitdirectory multiple></label><span class="hint" id="vsMsg" role="status"></span></div><div id="vsMine"></div>
        <p class="sectitle">Photo sets</p><div class="gal">${SETS.map(q => `<button class="gitem file" data-vs="${q.id}"><img src="${q.thumb}" alt="" loading="lazy"><b>${q.name}</b></button>`).join('')}</div>`;
      const sel2 = $('#vsWho', pane), key = $('#vsKey', pane);
      const sync = fresh => {
        const p = getInput(sel2.value); $('#vsKeyRow', pane).classList.toggle('hidden', !p); if (fresh) key.checked = !!(p && p.chroma.on);
        $('#vsHint', pane).textContent = !p ? 'Adds only the set. Add a camera first to put someone in it.' : key.checked ? 'They stand in the set. Fine-tune the key in the camera\'s Chroma key tab.' : 'They appear in a window on the set.';
      };
      sel2.addEventListener('change', () => sync(true)); key.addEventListener('change', () => sync()); sync(true);
      const mine = async () => {
        let r; try { r = await listSets(); } catch (e) { return; } if (my !== seq) return;
        const vb = $('#vsVmix', pane), box = $('#vsMine', pane); vb.classList.toggle('hidden', !r.vmix); vb.textContent = `Import from vMix on this computer (${r.vmix})`;
        box.innerHTML = r.sets.length ? `<div class="gal">${r.sets.map((q, k) => `<div class="gitem"><button class="gitem file" data-ms="${k}">${q.files.some(f => /^thumbnail\.jpg$/i.test(f)) ? `<img src="/mysets/${encodeURIComponent(q.dir)}/thumbnail.jpg" alt="" loading="lazy">` : ''}<b>${esc(setName(q.dir))}</b></button><span class="lbtns"><button class="lbtn" data-msdel="${k}" aria-label="Remove ${esc(setName(q.dir))} from this computer's sets">Remove</button></span></div>`).join('')}</div>` : '';
        box.querySelectorAll('[data-ms]').forEach(b => b.addEventListener('click', async () => {
          const p = getInput(sel2.value);
          try { const inp = await makeSet(r.sets[+b.dataset.ms], p, key.checked); d.close(); await H.addInput(inp); editInput(inp, false, 'src'); } catch (e) { $('#vsMsg', pane).textContent = e.message; }
        }));
        box.querySelectorAll('[data-msdel]').forEach(b => b.addEventListener('click', async () => {
          const q = r.sets[+b.dataset.msdel]; if (!confirm(`Remove ${setName(q.dir)} from Tally? Projects that use it will miss its pictures. The original is not touched.`)) return;
          await fetch('/api/set-delete?dir=' + encodeURIComponent(q.dir), { method: 'POST' }); mine();
        }));
      };
      const bring = async f => { const m = $('#vsMsg', pane); try { m.textContent = 'Copying the sets'; const n = await f(x => { m.textContent = x; }); m.textContent = `${n} set${n === 1 ? '' : 's'} imported.`; } catch (e) { m.textContent = e.message || 'The import did not work.'; } mine(); };
      $('#vsVmix', pane).addEventListener('click', () => bring(async () => { const r = await fetch('/api/set-vmix', { method: 'POST' }); if (!r.ok) throw new Error(await r.text()); return (await r.json()).count; }));
      $('#vsDir', pane).addEventListener('change', e => { const l = [...e.target.files]; e.target.value = ''; if (l.length) bring(p => importFolder(l, p)); });
      mine();
      pane.querySelectorAll('[data-vs]').forEach(b => b.addEventListener('click', async () => {
        const q = SETS.find(x => x.id === b.dataset.vs), p = getInput(sel2.value), keyed = key.checked;
        d.close();
        let bg = S.inputs.find(i => i.type === 'image' && i.src === q.url);
        if (!bg || !p) { bg = newInput('image', { src: q.url, srcName: q.name, name: q.name }); await H.addInput(bg); }
        if (!p) return;
        if (keyed) p.chroma.on = true;
        // both keep 16:9; a keyed person stands on the bottom edge
        await H.addInput(newInput('scene', { name: `${q.name} + ${p.name}`.slice(0, 24), layout: 'custom', layers: [bg.id, p.id], rects: [[0, 0, 1, 1, 1], keyed ? [0.1, 0.2, 0.8, 0.8, 1] : [0.52, 0.2, 0.42, 0.42, 1]] }));
        toast(`${q.name} is ready. Drag the person into place with Canvas.`);
      })); return;
    }
    if (MEDIA[t]) {
      pane.innerHTML = head(t) + `<div class="lbtns"><label class="lbtn on filebtn">Upload a file<input type="file" id="adUp" accept="${MEDIA[t]}/*"></label><button class="lbtn" id="adSet">More settings</button><span class="hint" id="adMsg" role="status"></span></div>${t === 'image' ? '' : `<p class="sectitle">From the web</p><div class="webrow"><input type="text" id="adWeb" inputmode="url" placeholder="https://example.com/${t === 'video' ? 'clip.mp4' : 'song.mp3'}" autocomplete="off" spellcheck="false" aria-label="Web address"><button class="lbtn" id="adWebGo">Add link</button><button class="lbtn" id="adWebCopy">Download and add</button></div><p class="hint" id="adWebMsg" role="status">Add link plays it over the internet. Download and add saves it to your media folder first, which is safer for a live show.</p>`}<p class="sectitle">In your media folder</p><div id="adFiles"><span class="hint">Loading…</span></div>`;
      $('#adSet', pane).addEventListener('click', () => setup(t));
      $('#adUp', pane).addEventListener('change', async e => {
        const f = e.target.files[0], msg = $('#adMsg', pane); if (!f) return;
        try { const r = await upload(f, { onProgress: p => { msg.textContent = `Uploading ${Math.round(p * 100)}%`; } }); if (d.open) add(named(t, r)); else toast(r.name + ' is in the media folder.'); }
        catch (e2) { msg.textContent = 'The upload did not work: ' + e2.message; }
      });
      const aw = $('#adWeb', pane);
      if (aw) {
        const msg = $('#adWebMsg', pane), go = async copy => {
          const link = aw.value.trim();
          if (isStream(link)) { add(newInput('netstream', { url: link, name: 'Web stream' })); return; }
          const btns = [$('#adWebGo', pane), $('#adWebCopy', pane)]; btns.forEach(b => { b.disabled = true; }); msg.classList.remove('err'); msg.textContent = 'Checking the link';
          try { const r = await openLink(link, { copy, onProgress: x => { msg.textContent = x; } }); if (d.open && msg.isConnected) add(named(t, r)); else if (copy) toast(r.name + ' is in the media folder.'); }
          catch (e2) { msg.classList.add('err'); msg.textContent = e2.message; }
          finally { btns.forEach(b => { b.disabled = false; }); }
        };
        $('#adWebGo', pane).addEventListener('click', () => go(false)); $('#adWebCopy', pane).addEventListener('click', () => go(true));
        aw.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(false); } });
      }
      let files = []; try { files = (await (await fetch('/api/media')).json()).filter(f => f.kind === MEDIA[t]).sort((a, b) => b.mtime - a.mtime); } catch (e) { }
      if (my !== seq) return;
      $('#adFiles', pane).innerHTML = files.length ? `<div class="gal">${files.slice(0, 60).map((f, k) => `<button class="gitem file" data-f="${k}" title="${esc(f.name)}">${t === 'image' ? `<img src="${esc(f.url)}" alt="" loading="lazy">` : t === 'video' && k < 16 ? `<video src="${esc(f.url)}#t=1" preload="metadata" muted></video>` : ''}<b>${esc(f.name)}</b></button>`).join('')}</div>` : '<p class="hint">Nothing here yet. Upload a file to start.</p>';
      pane.querySelectorAll('[data-f]').forEach(b => b.addEventListener('click', () => add(named(t, files[+b.dataset.f])))); return;
    }
    if (t === 'color') {
      pane.innerHTML = head(t) + `<div class="swgrid">${SWATCHES.map(c => `<button data-c="${c}" style="--c:${c}" title="${c}" aria-label="Add colour ${c}"></button>`).join('')}</div><label class="lf">Another colour <input type="color" id="adCol" value="#0f5c6e"></label><div class="lbtns"><button class="lbtn on" id="adColGo">Add this colour</button></div>`;
      pane.querySelectorAll('[data-c]').forEach(b => b.addEventListener('click', () => add(newInput(t, { color: b.dataset.c }))));
      $('#adColGo', pane).addEventListener('click', () => add(newInput(t, { color: $('#adCol', pane).value }))); return;
    }
    if (t === 'delay') {
      const quick = [['pgm', 'Program'], ...[S.pvw, S.pgm].filter((id, k, a) => id && a.indexOf(id) === k && (getInput(id) || {}).type !== 'delay').map(id => [id, `${inputNum(id)}: ${getInput(id).name}`])];
      pane.innerHTML = head(t) + quick.map(([id, l]) => `<div class="lf">${esc(l)} <div class="lbtns">${[3, 5, 10, 20, 30].map(s => `<button class="lbtn" data-src="${esc(id)}" data-s="${s}">${s} s</button>`).join('')}</div></div>`).join('') + '<div class="lbtns"><button class="lbtn on" id="adSet">Choose another input or time</button></div>';
      pane.querySelectorAll('[data-src]').forEach(b => b.addEventListener('click', () => add(newInput(t, { delay: { source: b.dataset.src, sec: +b.dataset.s, sound: true }, name: `Delay ${b.dataset.s} s` }))));
      $('#adSet', pane).addEventListener('click', () => setup(t)); return;
    }
    const direct = DIRECT.includes(t);
    pane.innerHTML = head(t) + `<div class="lbtns"><button class="k amber" id="adSet">${direct ? 'Add ' + esc(TYPES[t].toLowerCase()) : 'Set up'}</button></div>`;
    $('#adSet', pane).addEventListener('click', () => { if (direct) add(newInput(t)); else setup(t); });
  };
  const drawNav = () => {
    const q = find.value.trim().toLowerCase(), hit = t => !q || (NAMES[t] + ' ' + ABOUT[t].join(' ')).toLowerCase().includes(q);
    nav.innerHTML = Object.entries(GROUPS).map(([g, ts]) => { const l = ts.filter(hit); return l.length ? `<p class="sectitle">${g}</p>${l.map(t => `<button data-t="${t}" aria-current="${t === sel}">${esc(NAMES[t])}</button>`).join('')}` : ''; }).join('') || '<p class="hint">No kind of input matches.</p>';
    nav.querySelectorAll('[data-t]').forEach(b => { b.addEventListener('click', () => { sel = b.dataset.t; drawNav(); show(); nav.querySelector('[aria-current=true]').focus({ preventScroll: true }); }); b.addEventListener('dblclick', () => { if (!MEDIA[sel] && !['title', 'vset', 'color', 'delay'].includes(sel)) $('#adSet', pane).click(); }); });
  };
  find.addEventListener('input', () => {
    drawNav(); const q = find.value.trim().toLowerCase(), g = q ? GALLERY.filter(x => (x.name + ' ' + GALLERY_CATS[x.cat]).toLowerCase().includes(q)) : [];
    const first = nav.querySelector('[data-t]');
    if (g.length) { seq++; pane.innerHTML = `<div class="adhead"><h3>Title designs</h3><p>${g.length} match${g.length === 1 ? 'es' : ''} “${esc(q)}”.</p></div>` + titles(g); bindTitles(); }
    else { if (q && first && !nav.querySelector(`[data-t="${sel}"]`)) { sel = first.dataset.t; drawNav(); } show(); }
  });
  $('#addCancel', d).addEventListener('click', () => d.close());
  timer = setInterval(paint, 100);
  d._onClose = () => { clearInterval(timer); thumbs = []; pane.innerHTML = ''; };
  drawNav(); show(); d.showModal(); (nav.querySelector('[aria-current=true]') || find).focus({ preventScroll: true });
}
