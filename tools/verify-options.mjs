// 设置页验证：截图 + 录热键（保留键应判红 / 可用组合应判绿）+ 保存
import { writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ENDPOINT = process.argv[2] || 'http://127.0.0.1:9353';
const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ls = await (await fetch(`${ENDPOINT}/json/list`)).json();
const swT = ls.find((t) => t.type === 'service_worker' && t.url.includes('src/background.js'));
if (!swT) throw new Error('找不到扩展 SW');
const extId = new URL(swT.url).host;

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

const ev = async (c, expression) => {
  const r = await c.call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300));
  return r.result?.result?.value;
};

// 开设置页
await fetch(`${ENDPOINT}/json/new?${encodeURIComponent(`chrome-extension://${extId}/src/options/options.html`)}`, { method: 'PUT' });
await sleep(2200);
const ls2 = await (await fetch(`${ENDPOINT}/json/list`)).json();
const pageT = ls2.find((t) => t.type === 'page' && t.url.includes('options.html'));
if (!pageT) throw new Error('设置页没打开');
const page = await connect(pageT);
await page.call('Runtime.enable');
await page.call('Page.enable');
await sleep(600);

console.log('初始状态:', await ev(page, `JSON.stringify({
  b1: document.getElementById('chord1').textContent,
  b2: document.getElementById('chord2').textContent,
  v1: document.getElementById('v1').textContent,
  v2: document.getElementById('v2').textContent,
  saveDisabled: document.getElementById('save').disabled })`));

const shot1 = await page.call('Page.captureScreenshot', { format: 'png' });
if (shot1.result?.data) {
  writeFileSync(resolve(here, 'v3-options.png'), Buffer.from(shot1.result.data, 'base64'));
  console.log('截图: v3-options.png');
}

// 1) 点第一个热键框，按 Ctrl+W（浏览器保留）→ 应判红
await ev(page, `document.getElementById('chord1').click(); 1`);
await sleep(150);
const MOD = { alt: 1, ctrl: 2, meta: 4, shift: 8 };
await page.call('Input.dispatchKeyEvent', { type: 'keyDown', modifiers: MOD.ctrl, key: 'w', code: 'KeyW', windowsVirtualKeyCode: 87 });
await page.call('Input.dispatchKeyEvent', { type: 'keyUp', modifiers: MOD.ctrl, key: 'w', code: 'KeyW', windowsVirtualKeyCode: 87 });
await sleep(250);
console.log('按 Ctrl+W 后:', await ev(page, `JSON.stringify({
  chord: document.getElementById('chord1').textContent,
  verdict: document.getElementById('v1').textContent,
  cls: document.getElementById('v1').className,
  saveDisabled: document.getElementById('save').disabled })`));

// 2) 改成 Ctrl+Alt+K（应绿），第二个保持 Alt+Shift+E
await ev(page, `document.getElementById('chord1').click(); 1`);
await sleep(120);
await page.call('Input.dispatchKeyEvent', { type: 'keyDown', modifiers: MOD.ctrl | MOD.alt, key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75 });
await page.call('Input.dispatchKeyEvent', { type: 'keyUp', modifiers: MOD.ctrl | MOD.alt, key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75 });
await sleep(250);
console.log('按 Ctrl+Alt+K 后:', await ev(page, `JSON.stringify({
  chord: document.getElementById('chord1').textContent,
  verdict: document.getElementById('v1').textContent,
  cls: document.getElementById('v1').className,
  saveDisabled: document.getElementById('save').disabled })`));

// 3) 保存并确认写入 storage
await ev(page, `document.getElementById('save').click(); 1`);
await sleep(700);
const saved = await ev(page, `chrome.storage.local.get(['hotkeyShot','hotkeyShotTransfer']).then(v=>JSON.stringify(v))`);
console.log('已保存:', saved);

const shot2 = await page.call('Page.captureScreenshot', { format: 'png' });
if (shot2.result?.data) {
  writeFileSync(resolve(here, 'v3-options-saved.png'), Buffer.from(shot2.result.data, 'base64'));
  console.log('截图: v3-options-saved.png');
}

page.close();
