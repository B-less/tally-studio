// WebSocket link to the Tally Studio server, with automatic reconnect.
export function connect(role, opts = {}) {
  let ws = null, closed = false, retry = 500;
  const api = {
    id: null, info: null, name: opts.name || '', pin: opts.pin || '',
    get open() { return !!ws && ws.readyState === 1; },
    send(m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); },
    sendBinary(b) { if (ws && ws.readyState === 1) ws.send(b); },
    buffered() { return ws ? ws.bufferedAmount : 0; },
    reconnect() { closed = false; if (ws) try { ws.close(); } catch (e) { } else open(); },
    close() { closed = true; if (ws) ws.close(); }
  };
  function open() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${location.host}/ws`);
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => {
      retry = 500;
      ws.send(JSON.stringify({ t: 'hello', role, name: api.name, pin: api.pin }));
    };
    ws.onmessage = e => {
      if (typeof e.data !== 'string') { opts.onBinary && opts.onBinary(e.data); return; }
      let m; try { m = JSON.parse(e.data); } catch (err) { return; }
      if (m.t === 'welcome') { api.id = m.id; api.info = m.info; opts.onStatus && opts.onStatus('open', m); }
      else if (m.t === 'denied') { closed = true; opts.onStatus && opts.onStatus('denied', m); }
      opts.onMessage && opts.onMessage(m);
    };
    ws.onclose = () => {
      ws = null;
      opts.onStatus && opts.onStatus('closed');
      if (!closed) setTimeout(open, retry = Math.min(retry * 2, 5000));
    };
    ws.onerror = () => { };
  }
  open();
  return api;
}
