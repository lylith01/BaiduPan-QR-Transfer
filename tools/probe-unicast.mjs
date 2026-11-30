// 一次性诊断：在 passport 登录页里找出它自己用的二维码轮询接口
const ENDPOINT = process.argv[2] || 'http://127.0.0.1:9335';
const list = await (await fetch(`${ENDPOINT}/json/list`)).json();
const target = list.find((t) => t.type === 'page' && t.url.includes('passport.baidu.com'));
if (!target) {
  console.error('no passport page');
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
  const out = { scripts: [], hits: [] };
  const html = await (await fetch(location.href, { credentials: 'include' })).text();
  out.page_len = html.length;
  const srcs = [];
  const re = /<script[^>]+src=["']([^"']+)["']/g;
  let m;
  while ((m = re.exec(html)) !== null) srcs.push(m[1]);
  out.scripts = srcs.slice(0, 14);
  for (const s of srcs.slice(0, 14)) {
    try {
      const u = new URL(s, location.href).href;
      const js = await (await fetch(u, { credentials: 'include' })).text();
      const i = js.indexOf('unicast');
      if (i >= 0) out.hits.push({ url: u, kind: 'unicast', ctx: js.slice(Math.max(0, i - 260), i + 160) });
      const j = js.indexOf('getqrcode');
      if (j >= 0) out.hits.push({ url: u, kind: 'getqrcode', ctx: js.slice(Math.max(0, j - 200), j + 140) });
    } catch (e) {
      out.hits.push({ url: s, err: e.message });
    }
  }
  return JSON.stringify(out);
})()`;

const r = await call('Runtime.evaluate', { expression: EXPR, awaitPromise: true, returnByValue: true });
if (r.result?.exceptionDetails) {
  console.log('EXCEPTION:', JSON.stringify(r.result.exceptionDetails).slice(0, 900));
} else {
  const v = r.result?.result?.value;
  try {
    const o = JSON.parse(v);
    console.log('page_len:', o.page_len);
    console.log('scripts:', o.scripts);
    for (const h of o.hits) {
      console.log('\n===', h.kind || 'ERR', h.url);
      console.log((h.ctx || h.err || '').replace(/\s+/g, ' ').slice(0, 700));
    }
  } catch {
    console.log(v);
  }
}
ws.close();
