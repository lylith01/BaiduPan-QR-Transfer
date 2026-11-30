// 抓 passport 登录页自己的网络请求，确认它当前用的取码/轮询接口
const ENDPOINT = process.argv[2] || 'http://127.0.0.1:9335';
const list = await (await fetch(`${ENDPOINT}/json/list`)).json();
const target = list.find((t) => t.type === 'page' && t.url.includes('passport.baidu.com'));
if (!target) {
  console.error('no passport page');
  process.exit(2);
}
console.log('page:', target.url);

const ws = new WebSocket(target.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const urls = [];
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
    if (/channel|qrcode|passport|login|check/i.test(u) && !/\.(js|css|png|gif|jpg|svg|woff2?)($|\?)/i.test(u)) {
      urls.push(u);
    }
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
await new Promise((r) => setTimeout(r, 8000));

console.log('\n--- 相关请求 ---');
for (const u of [...new Set(urls)]) console.log(u);

ws.close();
