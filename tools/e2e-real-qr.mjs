// 拿用户给的 4 张真实二维码，跑完整插件链路（热键 -> 截图 -> 框选 -> 小窗）
import { writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ENDPOINT = process.argv[2] || 'http://127.0.0.1:9365';
const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CASES = process.argv.slice(3).length ? process.argv.slice(3) : ['test1', 'test2', 'test3', 'test_disable_1'];

async function connect(t) {
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  let id = 0;
  const pend = new Map();
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pend.has(m.id)) {
      pend.get(m.id)(m);
      pend.delete(m.id);
    }
  });
  const call = (method, params = {}) => {
    const i = ++id;
    ws.send(JSON.stringify({ id: i, method, params }));
    return new Promise((r) => pend.set(i, r));
  };
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  return { call, close: () => ws.close() };
}

const evOnce = async (c, expression) => {
  const r = await c.call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 200));
  return r.result?.result?.value;
};
const ev = async (c, expression) => {
  let last = null;
  for (let i = 0; i < 4; i += 1) {
    try {
      return await evOnce(c, expression);
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw last;
};

const ls = await (await fetch(`${ENDPOINT}/json/list`)).json();
const pageT = ls.find((t) => t.type === 'page' && t.url.includes('8899'));
if (!pageT) throw new Error('没有测试页目标');
const page = await connect(pageT);
await page.call('Runtime.enable');
await page.call('Page.enable');

const MOD = { alt: 1, ctrl: 2, meta: 4, shift: 8 };
const results = [];

for (const name of CASES) {
  await page.call('Page.navigate', { url: `http://127.0.0.1:8899/qrview?n=${name}` });
  await sleep(2200);

  // 热键
  await page.call('Input.dispatchKeyEvent', { type: 'keyDown', modifiers: MOD.ctrl | MOD.alt, key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90 });
  await page.call('Input.dispatchKeyEvent', { type: 'keyUp', modifiers: MOD.ctrl | MOD.alt, key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90 });
  await sleep(1200);

  const ov = await ev(page, `JSON.stringify({overlay: !!document.getElementById('__panqr_ov_host__')})`);
  if (!JSON.parse(ov).overlay) {
    results.push({ name, error: '框选层没出现' });
    continue;
  }

  const rect = JSON.parse(
    await ev(page, `(() => { const r = document.getElementById('qr').getBoundingClientRect();
      return JSON.stringify({x:r.x,y:r.y,w:r.width,h:r.height}); })()`)
  );
  const x0 = Math.round(rect.x - 8), y0 = Math.round(rect.y - 8);
  const x1 = Math.round(rect.x + rect.w + 8), y1 = Math.round(rect.y + rect.h + 8);
  await page.call('Input.dispatchMouseEvent', { type: 'mousePressed', x: x0, y: y0, button: 'left', buttons: 1, clickCount: 1 });
  await sleep(60);
  await page.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x1, y: y1, button: 'left', buttons: 1 });
  await sleep(60);
  await page.call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x1, y: y1, button: 'left', buttons: 0, clickCount: 1 });

  // 等小窗出结果
  let state = '';
  for (let i = 0; i < 30; i += 1) {
    await sleep(700);
    state = await ev(
      page,
      `(() => { const h = document.getElementById('__panqr_pop_host__');
        const sr = h && h.shadowRoot; const card = sr && sr.querySelector('.card');
        if (!card) return JSON.stringify({ open: false });
        return JSON.stringify({
          open: true,
          title: (card.querySelector('.hd b')||{}).textContent,
          body: (card.querySelector('.bd')||{}).textContent.replace(/\\s+/g,' ').trim().slice(0,200),
          items: [...card.querySelectorAll('.item')].map(i=>i.textContent.trim().replace(/\\s+/g,' ')),
          nextDisabled: (card.querySelector('[data-act=next]')||{}).disabled,
        }); })()`
    );
    const st = JSON.parse(state);
    if (st.open && st.title && !/正在读取分享/.test(st.body || '')) break;
  }
  results.push({ name, state: JSON.parse(state) });

  // 截图 + 关掉小窗
  if (name === 'test1' || name === 'test_disable_1') {
    const shot = await page.call('Page.captureScreenshot', { format: 'png' });
    if (shot.result?.data) {
      writeFileSync(resolve(here, `qr-${name}.png`), Buffer.from(shot.result.data, 'base64'));
    }
  }
  await ev(page, `try { __PANQR_POPOVER__.close(); } catch(e) {} ; 1`);
  await sleep(300);
}

console.log(JSON.stringify(results, null, 1));
page.close();
