// 端到端：真截图 -> 页面框选层 -> 拖拽选区 -> jsQR 解码 -> 后台路由 -> 读结果
// 用法: node tools/e2e-shot.mjs http://127.0.0.1:9343
import { writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ENDPOINT = process.argv[2] || 'http://127.0.0.1:9343';
const TEST_URL = 'http://127.0.0.1:8899/test';
const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
  return { call, close: () => ws.close() };
}

async function evalIn(c, expression) {
  const r = await c.call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) {
    throw new Error('eval: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 400));
  }
  return r.result?.result?.value;
}

async function targets() {
  return (await fetch(`${ENDPOINT}/json/list`)).json();
}

let list = await targets();
let swT = list.find((t) => t.type === 'service_worker' && t.url.includes('src/background.js'));

// SW 空闲会被回收：先开一个测试页把扩展唤醒
if (!swT) {
  await fetch(`${ENDPOINT}/json/new?${encodeURIComponent(TEST_URL)}`, { method: 'PUT' });
  await sleep(3500);
  list = await targets();
  swT = list.find((t) => t.type === 'service_worker' && t.url.includes('src/background.js'));
}
if (!swT) throw new Error('扩展 service worker 起不来');

const sw = await connect(swT);
await sw.call('Runtime.enable');

// 只保留一个干净的测试标签页，记下它的 tabId
const tabId = await evalIn(
  sw,
  `(async () => {
     const all = await chrome.tabs.query({ url: 'http://127.0.0.1:8899/*' });
     for (const t of all) { try { await chrome.tabs.remove(t.id); } catch {} }
     const nt = await chrome.tabs.create({ url: '${TEST_URL}', active: true });
     return String(nt.id);
   })()`
);
console.log('测试标签页 tabId:', tabId);
await sleep(2600);

list = await targets();
const pageT = list.find((t) => t.type === 'page' && t.url.includes('127.0.0.1:8899/test'));
if (!pageT) throw new Error('测试页没打开');
const page = await connect(pageT);
await page.call('Runtime.enable');
await page.call('Page.enable');

const rect = JSON.parse(
  await evalIn(page, `(() => { const r = document.getElementById('qr').getBoundingClientRect();
    return JSON.stringify({x:r.x,y:r.y,w:r.width,h:r.height}); })()`)
);
console.log('QR 位置(CSS px):', rect);

const shot = await evalIn(
  sw,
  `(async () => {
     const tab = await chrome.tabs.get(${tabId});
     const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
     const r = await chrome.tabs.sendMessage(${tabId}, { type: 'ui:shot', dataUrl, mode: 'auto' });
     return JSON.stringify({ bytes: dataUrl.length, resp: r });
   })()`
);
console.log('截图:', shot);
await sleep(700);

const ov = await evalIn(
  page,
  `(() => { const h = document.getElementById('__pan_qr_transfer_host__');
    const sr = h && h.shadowRoot; const el = sr && sr.querySelector('.ov');
    const img = el && el.querySelector('img.shot');
    return JSON.stringify({ hasHost: !!h, hasOverlay: !!el, imgW: img ? img.naturalWidth : 0,
      imgH: img ? img.naturalHeight : 0, viewport: [innerWidth, innerHeight] }); })()`
);
console.log('框选层:', ov);

// 模拟鼠标拖拽框选（比二维码略大一圈）
const x0 = Math.round(rect.x - 6);
const y0 = Math.round(rect.y - 6);
const x1 = Math.round(rect.x + rect.w + 6);
const y1 = Math.round(rect.y + rect.h + 6);
await page.call('Input.dispatchMouseEvent', { type: 'mousePressed', x: x0, y: y0, button: 'left', buttons: 1, clickCount: 1 });
await sleep(80);
await page.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: (x0 + x1) / 2, y: (y0 + y1) / 2, button: 'left', buttons: 1 });
await sleep(80);
await page.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x1, y: y1, button: 'left', buttons: 1 });
await sleep(80);
await page.call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x1, y: y1, button: 'left', buttons: 0, clickCount: 1 });

let result = '';
for (let i = 0; i < 22; i += 1) {
  result = await evalIn(
    page,
    `(() => { const h = document.getElementById('__pan_qr_transfer_host__');
      const sr = h && h.shadowRoot; const r = sr && sr.querySelector('.ov .result');
      if (!r || !r.classList.contains('on')) return JSON.stringify({ open: false });
      return JSON.stringify({
        open: true,
        title: r.querySelector('.r-title').textContent,
        text: (r.querySelector('.txt').textContent || '').slice(0, 160),
        msg: r.querySelector('.msg').textContent,
        mainBtn: r.querySelector('.r-main').style.display === 'none' ? '' : r.querySelector('.r-main').textContent,
      }); })()`
  );
  if (!result.includes('正在处理')) break;
  await sleep(700);
}
console.log('\n识别结果:', result);

try {
  const shot2 = await page.call('Page.captureScreenshot', { format: 'png' });
  if (shot2.result?.data) {
    const out = resolve(here, 'e2e-overlay.png');
    writeFileSync(out, Buffer.from(shot2.result.data, 'base64'));
    console.log('截图已保存:', out);
  }
} catch (e) {
  console.log('capScreenshot err:', e.message);
}

page.close();
sw.close();
