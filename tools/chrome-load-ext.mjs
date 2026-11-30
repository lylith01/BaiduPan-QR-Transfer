// 在真实 Chrome 里通过 CDP Extensions.loadUnpacked 安装未打包扩展，并检查注入状态
// 需要 Chrome 以 --enable-unsafe-extension-debugging 启动
const ENDPOINT = process.argv[2] || 'http://127.0.0.1:9361';
const EXT_PATH = process.argv[3] || 'D:\\DSH_workspace\\pan-qr-transfer\\dist\\chrome';

async function browserWs() {
  const v = await (await fetch(`${ENDPOINT}/json/version`)).json();
  return v.webSocketDebuggerUrl;
}

const wsUrl = await browserWs();
console.log('browser ws:', wsUrl);
const ws = new WebSocket(wsUrl);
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

const load = await call('Extensions.loadUnpacked', { path: EXT_PATH });
console.log('loadUnpacked:', JSON.stringify(load.result || load.error).slice(0, 500));
ws.close();
