// 从扩展 SW 取一张真实百度登录二维码 PNG，存成测试用的 tools/qr-sample.png
import { writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ENDPOINT = process.argv[2] || 'http://127.0.0.1:9339';
const here = dirname(fileURLToPath(import.meta.url));

const list = await (await fetch(`${ENDPOINT}/json/list`)).json();
const sw = list.find((t) => t.type === 'service_worker' && t.url.includes('src/background.js'));
if (!sw) {
  console.error('no extension sw — 先让扩展起来（打开测试页）');
  process.exit(2);
}
const ws = new WebSocket(sw.webSocketDebuggerUrl);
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
const r = await call('Runtime.evaluate', {
  expression: 'qrStart().then(q=>q.imgData)',
  awaitPromise: true,
  returnByValue: true,
});
const dataUrl = r.result?.result?.value || '';
if (!dataUrl.startsWith('data:image/png;base64,')) {
  console.error('qrStart 没返回图片:', JSON.stringify(r).slice(0, 400));
  process.exit(3);
}
const buf = Buffer.from(dataUrl.split(',')[1], 'base64');
const out = resolve(here, 'qr-sample.png');
writeFileSync(out, buf);
console.log('wrote', out, buf.length, 'bytes');
ws.close();
