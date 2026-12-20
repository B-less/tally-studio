// Remote guest: sends camera + mic to the studio over WebRTC and receives program back (mix-minus).
import { connect } from '/shared/link.js';
const $ = s => document.querySelector(s);
let toastT = 0;
const toast = m => { const t = $('#toast'); t.textContent = m; clearTimeout(toastT); toastT = setTimeout(() => t.textContent = '', 4000); };
const friendly = e => {
  const n = e && e.name;
  if (n === 'NotAllowedError' || n === 'SecurityError') return 'Camera or microphone access was blocked. Allow it in your browser\'s site settings, then try again.';
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'No camera or microphone was found.';
  if (n === 'NotReadableError') return 'Your camera is busy in another app. Close it and try again.';
  return (e && e.message) || 'Something went wrong.';
};

if (!window.isSecureContext) {
  $('#insecure').classList.remove('hidden');
  if (location.protocol === 'http:' && location.hostname !== 'localhost') {
    const a = document.createElement('a');
    fetch('/api/info').then(r => r.json()).then(info => {
      if (info.httpsPort) { a.href = `https://${location.hostname}:${info.httpsPort}${location.pathname}`; a.textContent = ' Open the secure link'; a.style.color = '#fff'; $('#insecure').append(a); }
    }).catch(() => { });
  }
}

$('#name').value = localStorage.getItem('tally-guest-name') || '';
let local = null, pc = null, joined = false, studioUp = false, link = null;

async function getMedia() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('This browser can\'t use the camera here. Use the https:// link in Chrome, Edge, Safari or Firefox.');
  const cam = $('#cam').value, mic = $('#mic').value;
  if (local) local.getTracks().forEach(t => t.stop());
  local = await navigator.mediaDevices.getUserMedia({
    video: Object.assign({ width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }, cam ? { deviceId: { exact: cam } } : {}),
    audio: Object.assign({ echoCancellation: true, noiseSuppression: true, autoGainControl: true }, mic ? { deviceId: { exact: mic } } : {})
  });
  $('#pre').srcObject = local;
  fillDevices();
  return local;
}
async function fillDevices() {
  try {
    const d = await navigator.mediaDevices.enumerateDevices();
    for (const [sel, kind, word] of [[$('#cam'), 'videoinput', 'Camera'], [$('#mic'), 'audioinput', 'Microphone']]) {
      const keep = sel.value; sel.innerHTML = `<option value="">Default ${word.toLowerCase()}</option>`;
      d.filter(x => x.kind === kind && x.deviceId && x.deviceId !== 'default').forEach((x, k) => sel.append(new Option(x.label || `${word} ${k + 1}`, x.deviceId)));
      sel.value = keep; if (sel.selectedIndex < 0) sel.value = '';
    }
  } catch (e) { }
}
$('#test').addEventListener('click', async () => { $('#err').textContent = ''; try { await getMedia(); } catch (e) { $('#err').textContent = friendly(e); } });

$('#join').addEventListener('click', async () => {
  $('#err').textContent = '';
  const name = $('#name').value.trim();
  if (!name) { $('#err').textContent = 'Type your name so the producer knows who you are.'; $('#name').focus(); return; }
  localStorage.setItem('tally-guest-name', name);
  try { if (!local) await getMedia(); } catch (e) { $('#err').textContent = friendly(e); return; }
  joined = true;
  $('#setup').classList.add('hidden'); $('#live').classList.remove('hidden');
  $('#selfv').srcObject = local;
  link = connect('guest', {
    name,
    onStatus: (s, m) => {
      const c = $('#conn');
      if (s === 'open') { studioUp = !!m.info.studio; c.textContent = studioUp ? 'Connected' : 'Waiting for the studio'; c.className = 'chip' + (studioUp ? ' ok' : ''); if (studioUp) negotiate(); }
      else if (s === 'closed') { c.textContent = 'Reconnecting'; c.className = 'chip'; closePc(); }
      else if (s === 'denied') { c.textContent = 'Not allowed'; toast(m.reason === 'pin' ? 'The studio needs a PIN for guests.' : m.reason); }
    },
    onMessage
  });
});

function closePc() { if (pc) { try { pc.close(); } catch (e) { } pc = null; } }
async function negotiate() {
  closePc();
  pc = new RTCPeerConnection({ iceServers: (link.info && link.info.iceServers) || [] });
  local.getTracks().forEach(t => pc.addTrack(t, local));
  pc.ontrack = e => { const v = $('#ret'); if (v.srcObject !== e.streams[0]) { v.srcObject = e.streams[0]; v.play().catch(() => { $('#hearBtn').classList.add('amber'); toast('Tap Sound on to hear the show.'); }); } };
  pc.onicecandidate = e => { if (e.candidate) link.send({ t: 'rtc', data: { type: 'ice', c: e.candidate } }); };
  pc.onconnectionstatechange = () => {
    const s = pc && pc.connectionState;
    if (s === 'connected') { $('#conn').textContent = 'Live link'; $('#conn').className = 'chip ok'; }
    if (s === 'failed') { $('#conn').textContent = 'Connection failed'; $('#conn').className = 'chip'; toast('Could not connect. You and the studio may need to be on the same network.'); }
  };
  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  link.send({ t: 'rtc', data: { type: 'offer', sdp: pc.localDescription } });
}
async function onMessage(m) {
  if (m.t === 'rtc' && pc) {
    const d = m.data;
    if (d.type === 'answer') { try { await pc.setRemoteDescription(d.sdp); } catch (e) { console.warn(e); } }
    else if (d.type === 'ice' && d.c) { try { await pc.addIceCandidate(d.c); } catch (e) { } }
  } else if (m.t === 'studio-online') { studioUp = true; $('#conn').textContent = 'Connected'; $('#conn').className = 'chip ok'; setTimeout(negotiate, 500); }
  else if (m.t === 'studio-offline') { studioUp = false; closePc(); $('#conn').textContent = 'Waiting for the studio'; $('#conn').className = 'chip'; }
  else if (m.t === 'guest-tally') {
    const st = $('#stage');
    st.classList.toggle('pgm', m.state === 'pgm'); st.classList.toggle('pvw', m.state === 'pvw');
    $('#onair').textContent = m.state === 'pgm' ? 'On air' : m.state === 'pvw' ? 'Up next' : 'Off air';
  } else if (m.t === 'kicked') { toast('The producer ended your connection.'); leave(); }
}
$('#muteMic').addEventListener('click', e => {
  const t = local && local.getAudioTracks()[0]; if (!t) return;
  t.enabled = !t.enabled; e.target.textContent = t.enabled ? 'Mute mic' : 'Unmute mic'; e.target.classList.toggle('red', !t.enabled);
});
$('#muteCam').addEventListener('click', e => {
  const t = local && local.getVideoTracks()[0]; if (!t) return;
  t.enabled = !t.enabled; e.target.textContent = t.enabled ? 'Camera off' : 'Camera on'; e.target.classList.toggle('red', !t.enabled);
});
$('#hearBtn').addEventListener('click', e => { const v = $('#ret'); v.muted = false; v.play().catch(() => { }); e.target.classList.remove('amber'); });
function leave() {
  joined = false; closePc();
  if (link) link.close();
  if (local) { local.getTracks().forEach(t => t.stop()); local = null; }
  $('#live').classList.add('hidden'); $('#setup').classList.remove('hidden');
  $('#conn').textContent = 'Left'; $('#conn').className = 'chip';
}
$('#leave').addEventListener('click', leave);
fillDevices();
