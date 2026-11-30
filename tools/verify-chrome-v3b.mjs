// Chrome 端验证：安装即注入老标签页 / 默认热键触发 / iframe 内触发
import { writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ENDPOINT = process.argv[2] || 'http://127.0.0.1:9362';
const EXT_PATH = process.argv[3] || 'D:\\DSH_workspace\\pan-qr-transfer\\dist\\chrome';
const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function connect(wsUrl) {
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
  return { call, close: () => ws.close() };
}

const ver = await (await fetch(`${ENDPOINT}/json/version`)).json();
const browser = await connect(ver.webSocketDebuggerUrl);

// 1) 装扩展（不刷新任何页面）
const loaded = await browser.call('Extensions.loadUnpacked', { path: EXT_PATH });
console.log('loadUnpacked:', JSON.stringify(loaded.result || loaded.error));
await sleep(2500);

// 2) 老标签页是否被自动注入（关键：没有 reload）
async function pageProbe(match) {
  const ls = await (await fetch(`${ENDPOINT}/json/list`)).json();
  const t = ls.filter((x) => x.type === 'page').find((x) => x.url.includes(match));
  if (!t) return { err: 'no page ' + match };
  const c = await connect(t.webSocketDebuggerUrl);
  await c.call('Runtime.enable');
  const r = await c.call('Runtime.evaluate', {
    expression: `JSON.stringify({ url: location.pathname, host: !!document.getElementById('__panqr_ui_host__'),
      fab: (document.getElementById('__panqr_ui_host__')||{}).shadowRoot ? document.getElementById('__panqr_ui_host__').shadowRoot.querySelector('.fab').textContent : '' })`,
    returnByValue: true,
  });
  c.close();
  return JSON.parse(r.result?.result?.value || '{}');
}

console.log('老标签页(未刷新) test:', await pageProbe('/test'));
console.log('老标签页(未刷新) iframe:', await pageProbe('iframe'));

// 3) 默认热键 Ctrl+Alt+Z（页面内）
async function pressHotkey(match, mods) {
  const ls = await (await fetch(`${ENDPOINT}/json/list`)).json();
  const t = ls.filter((x) => x.type === 'page').find((x) => x.url.includes(match));
  const c = await connect(t.webSocketDebuggerUrl);
  await c.call('Runtime.enable');
  await c.call('Input.dispatchKeyEvent', { type: 'keyDown', modifiers: mods, key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90 });
  await c.call('Input.dispatchKeyEvent', { type: 'keyUp', modifiers: mods, key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90 });
  await sleep(1500);
  const r = await c.call('Runtime.evaluate', {
    expression: `JSON.stringify({ overlay: !!document.getElementById('__panqr_ov_host__') })`,
    returnByValue: true,
  });
  c.close();
  return JSON.parse(r.result?.result?.value || '{}');
}

const MOD = { alt: 1, ctrl: 2, meta: 4, shift: 8 };
console.log('test 页按 Ctrl+Alt+Z:', await pressHotkey('/test', MOD.ctrl | MOD.alt));

// 关掉框选层
const ls1 = await (await fetch(`${ENDPOINT}/json/list`)).json();
const tp = ls1.filter((x) => x.type === 'page').find((x) => x.url.includes('/test'));
const c1 = await connect(tp.webSocketDebuggerUrl);
await c1.call('Runtime.enable');
await c1.call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
await c1.call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
c1.close();
await sleep(400);

// 4) iframe 内触发：先点进 iframe，再按热键
const ls2 = await (await fetch(`${ENDPOINT}/json/list`)).json();
const fp = ls2.filter((x) => x.type === 'page').find((x) => x.url.includes('iframe'));
const c2 = await connect(fp.webSocketDebuggerUrl);
await c2.call('Runtime.enable');
await c2.call('Input.dispatchMouseEvent', { type: 'mousePressed', x: 300, y: 300, button: 'left', buttons: 1, clickCount: 1 });
await c2.call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 300, y: 300, button: 'left', buttons: 0, clickCount: 1 });
await sleep(300);
await c2.call('Input.dispatchKeyEvent', { type: 'keyDown', modifiers: MOD.ctrl | MOD.alt, key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90 });
await c2.call('Input.dispatchKeyEvent', { type: 'keyUp', modifiers: MOD.ctrl | MOD.alt, key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90 });
await sleep(1800);
const r4 = await c2.call('Runtime.evaluate', {
  expression: `JSON.stringify({ overlay: !!document.getElementById('__panqr_ov_host__'),
    frames: document.querySelectorAll('iframe').length })`,
  returnByValue: true,
});
console.log('iframe 页（焦点在子框架）按 Ctrl+Alt+Z:', r4.result?.result?.value);

const shot = await c2.call('Page.captureScreenshot', { format: 'png' });
if (shot.result?.data) {
  writeFileSync(resolve(here, 'v3b-iframe-hotkey.png'), Buffer.from(shot.result.data, 'base64'));
  console.log('截图: v3b-iframe-hotkey.png');
}
c2.close();
browser.close();
