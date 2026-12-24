// Videos and sounds from a web address: played through this computer's own server, or saved to the media folder first.
// (Straight from another site, the browser would block recording and streaming the picture.)
export const isWeb = src => /^\/api\/web\?/.test(src || '');
export const webSrc = url => '/api/web?url=' + encodeURIComponent(url);
export const isStream = url => /\.(m3u8|mpd)(\?|#|$)/i.test(url) || /^(srt|rtsps?|rtmps?|udp|rtp):/i.test(url);

// -> { url, name } to use as a source. copy: save it to the media folder first.
export async function openLink(text, { copy = false, onProgress } = {}) {
  let url = String(text || '').trim();
  if (url && !/^[a-z]+:\/\//i.test(url)) url = 'https://' + url;
  if (!/^https?:\/\/[^/]+\.?[^/]*\/./i.test(url)) throw new Error('Paste the full address of a video, such as https://example.com/clip.mp4');
  const q = 'url=' + encodeURIComponent(url);
  if (!copy) {
    const r = await (await fetch('/api/web-check?' + q)).json();
    if (!r.ok) throw new Error(r.error);
    return { url: webSrc(url), name: r.name };
  }
  const res = await fetch('/api/web-copy?' + q, { method: 'POST' });
  const rd = res.body.getReader(), dec = new TextDecoder(); let buf = '', last = {};
  for (;;) {
    const { value, done } = await rd.read(); if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split('\n'); buf = lines.pop();
    for (const l of lines) if (l) { last = JSON.parse(l); if (last.got && onProgress) onProgress(last.size ? `Downloading ${Math.round(last.got / last.size * 100)}%` : `Downloading ${Math.round(last.got / 1e6)} MB`); }
  }
  if (!last.url) throw new Error(last.error || 'The download stopped before it was finished.');
  return { url: last.url, name: last.name };
}
