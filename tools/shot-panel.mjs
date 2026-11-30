// 打开面板并截图，用于交付说明
import { writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ENDPOINT = process.argv[2] || 'http://127.0.0.1:9343';
const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function connect(t) {
  const ws = new WebSocket(t.webSocketDebuggerUrl);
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

const list = await (await fetch(`${ENDPOINT}/json/list`)).json();
const pageT = list.find((t) => t.type === 'page' && t.url.includes('8899'));
const swT = list.find((t) => t.type === 'service_worker' && t.url.includes('src/background.js'));
const page = await connect(pageT);
const sw = await connect(swT);
await page.call('Runtime.enable');
await page.call('Page.enable');
await sw.call('Runtime.enable');

await sw.call('Runtime.evaluate', {
  expression: `(async () => {
    const tabs = await chrome.tabs.query({ url: 'http://127.0.0.1:8899/*' });
    await chrome.tabs.sendMessage(tabs[0].id, { type: 'ui:toggle' });
    return 'ok';
  })()`,
  awaitPromise: true,
  returnByValue: true,
});
await sleep(900);

const info = await page.call('Runtime.evaluate', {
  expression: `(() => {
    const sr = document.getElementById('__pan_qr_transfer_host__').shadowRoot;
    const p = sr.querySelector('.panel');
    return JSON.stringify({ open: p.classList.contains('open'), status: sr.querySelector('.stxt').textContent,
      hint: sr.querySelector('.hintline').textContent });
  })()`,
  returnByValue: true,
});
console.log('面板:', info.result?.result?.value);

const shot = await page.call('Page.captureScreenshot', { format: 'png' });
const data = shot.result?.data;
if (data) {
  const out = resolve(here, 'panel.png');
  writeFileSync(out, Buffer.from(data, 'base64'));
  console.log('saved', out);
}
page.close();
sw.close();
