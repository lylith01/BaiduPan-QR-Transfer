// 在扩展 SW 上下文里抓取 passport 前端 bundle，定位当前二维码轮询接口
const ENDPOINT = process.argv[2] || 'http://127.0.0.1:9335';
const list = await (await fetch(`${ENDPOINT}/json/list`)).json();
const target = list.find((t) => t.type === 'service_worker' && t.url.includes('src/background.js'));
if (!target) {
  console.error('no extension sw');
  process.exit(2);
}

const ws = new WebSocket(target.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    const { res } = pending.get(m.id);
    pending.delete(m.id);
    res(m);
  }
});
const call = (method, params = {}) => {
  const mid = ++id;
  ws.send(JSON.stringify({ id: mid, method, params }));
  return new Promise((r) => pending.set(mid, { res: r }));
};
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
await call('Runtime.enable');

const EXPR = String.raw`(async () => {
  const urls = [
    'https://passport.baidu.com/passApi/js/qrcode_897829c.js',
    'https://passport.baidu.com/passApi/js/qrcode_tangram_807a355.js'
  ];
  const tokens = ['unicast', 'getqrcode', 'channel_id', 'channel/', 'qrcode?'];
  const hits = [];
  for (const u of urls) {
    try {
      const r = await fetch(u, { credentials: 'omit' });
      const t = await r.text();
      const found = {};
      for (const tok of tokens) {
        const i = t.indexOf(tok);
        if (i >= 0) found[tok] = t.slice(Math.max(0, i - 200), i + 200).replace(/\s+/g, ' ');
      }
      hits.push({ u, status: r.status, len: t.length, found });
    } catch (e) {
      hits.push({ u, err: e.message });
    }
  }
  return JSON.stringify(hits);
})()`;

const r = await call('Runtime.evaluate', { expression: EXPR, awaitPromise: true, returnByValue: true });
if (r.result?.exceptionDetails) {
  console.log('EXCEPTION:', JSON.stringify(r.result.exceptionDetails).slice(0, 900));
} else {
  const v = r.result?.result?.value;
  try {
    for (const h of JSON.parse(v)) {
      console.log('\n===', h.u, 'status=', h.status, 'len=', h.len, h.err || '');
      for (const [k, ctx] of Object.entries(h.found || {})) console.log(`  [${k}] ${ctx.slice(0, 420)}`);
    }
  } catch {
    console.log(v);
  }
}
ws.close();
