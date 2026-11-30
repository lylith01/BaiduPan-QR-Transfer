// 端到端验证：SW 取二维码 -> 页面用 jsQR 解码 -> 打印二维码里的真实内容
const ENDPOINT = process.argv[2] || 'http://127.0.0.1:9336';
const PAGE = process.argv[3] || 'http://127.0.0.1:8899/decode-test';

async function connect(target) {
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
  return { call, close: () => ws.close() };
}

async function evalIn(cdp, expression) {
  const r = await cdp.call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 500));
  return r.result?.result?.value;
}

// 1) 打开/复用解码测试页
let list = await (await fetch(`${ENDPOINT}/json/list`)).json();
let page = list.find((t) => t.type === 'page' && t.url.includes('decode-test'));
if (!page) {
  await fetch(`${ENDPOINT}/json/new?${encodeURIComponent(PAGE)}`, { method: 'PUT' });
  await new Promise((r) => setTimeout(r, 2500));
  list = await (await fetch(`${ENDPOINT}/json/list`)).json();
  page = list.find((t) => t.type === 'page' && t.url.includes('decode-test'));
}
if (!page) throw new Error('decode page not found');

// 2) SW 取二维码
const sw = list.find((t) => t.type === 'service_worker' && t.url.includes('src/background.js'));
if (!sw) throw new Error('extension sw not found (先唤醒扩展：打开 http://127.0.0.1:8899/test)');
const swc = await connect(sw);
const qrJson = await evalIn(swc, 'qrStart().then(q=>JSON.stringify({sign:q.sign,gid:q.gid,img:q.imgData}))');
swc.close();
const { sign, gid, img } = JSON.parse(qrJson);
console.log('qr sign:', sign, '\ngid:', gid, '\nimg bytes:', img.length);

// 3) 页面解码
const pc = await connect(page);
const text = await evalIn(pc, `window.__decodeQR(${JSON.stringify(img)})`);
pc.close();
console.log('\nQR 内容:', text);
