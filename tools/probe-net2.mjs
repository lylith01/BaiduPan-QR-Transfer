// 鎶撳畼鏂归〉闈㈣嚜宸辩殑 channel/unicast 鍝嶅簲浣擄紝鍒ゆ柇 errno 鏄惁涓?0
const ENDPOINT = process.argv[2] || 'http://127.0.0.1:9336';
const list = await (await fetch(`${ENDPOINT}/json/list`)).json();
const target = list.find((t) => t.type === 'page' && t.url.includes('passport.baidu.com'));
if (!target) {
  console.error('no passport page');
  process.exit(2);
}

const ws = new WebSocket(target.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const reqs = new Map();
const bodies = [];
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    const { res } = pending.get(m.id);
    pending.delete(m.id);
    res(m);
    return;
  }
  if (m.method === 'Network.requestWillBeSent') {
    const u = m.params.request.url;
    if (/channel\/unicast|api\/getqrcode|api\/qrcode\?/.test(u)) {
      reqs.set(m.params.requestId, { url: u, headers: m.params.request.headers });
    }
  }
  if (m.method === 'Network.loadingFinished' && reqs.has(m.params.requestId)) {
    bodies.push(m.params.requestId);
  }
});
const call = (method, params = {}) => {
  const mid = ++id;
  ws.send(JSON.stringify({ id: mid, method, params }));
  return new Promise((r) => pending.set(mid, { res: r }));
};
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
await call('Network.enable');
await call('Page.enable');
await call('Page.reload', { ignoreCache: true });
await new Promise((r) => setTimeout(r, 16000));

for (const rid of bodies) {
  const info = reqs.get(rid);
  let body = '';
  try {
    const r = await call('Network.getResponseBody', { requestId: rid });
    body = r.result?.body || '';
  } catch (e) {
    body = 'ERR ' + e.message;
  }
  console.log('\n===', info.url.slice(0, 200));
  console.log('req headers:', JSON.stringify({
    referer: info.headers.Referer || info.headers.referer,
    cookie: (info.headers.Cookie || '').slice(0, 80),
    ua: (info.headers['User-Agent'] || '').slice(0, 60),
  }));
  console.log('resp:', body.slice(0, 300));
}
ws.close();
