// 验证"解码→判断是否要提取码→输入→列表"这条流程（在扩展隔离世界里直接驱动小窗）
import { writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ENDPOINT = process.argv[2] || 'http://127.0.0.1:9369';
const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function connect(t) {
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  let id = 0;
  const pend = new Map();
  const ctxs = new Map();
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pend.has(m.id)) {
      pend.get(m.id)(m);
      pend.delete(m.id);
      return;
    }
    if (m.method === 'Runtime.executionContextCreated') ctxs.set(m.params.context.id, m.params.context);
  });
  const call = (method, params = {}) => {
    const i = ++id;
    ws.send(JSON.stringify({ id: i, method, params }));
    return new Promise((r) => pend.set(i, r));
  };
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  return { call, close: () => ws.close(), ctxs };
}

async function ev(c, expr, contextId) {
  const params = { expression: expr, awaitPromise: true, returnByValue: true };
  if (contextId) params.contextId = contextId;
  const r = await c.call('Runtime.evaluate', params);
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300));
  return r.result?.result?.value;
}

const ls = await (await fetch(`${ENDPOINT}/json/list`)).json();
const pageT = ls.find((t) => t.type === 'page' && t.url.includes('8899'));
const page = await connect(pageT);
await page.call('Runtime.enable');
await page.call('Page.enable');
await sleep(500);

const extCtx = [...page.ctxs.values()].find((c) => String(c.origin).startsWith('chrome-extension://'));
if (!extCtx) throw new Error('找不到扩展隔离世界');
const CID = extCtx.id;
console.log('扩展世界 contextId:', CID);

const READ = `(() => {
  const h = document.getElementById('__panqr_pop_host__');
  const sr = h && h.shadowRoot; const card = sr && sr.querySelector('.card');
  if (!card) return JSON.stringify({ open: false });
  const input = card.querySelector('[data-el=pwd]');
  return JSON.stringify({
    open: true,
    title: card.querySelector('.hd b').textContent.trim(),
    text: (card.querySelector('.bd').textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 220),
    hasPwdInput: !!input,
    pwdValue: input ? input.value : null,
    items: [...card.querySelectorAll('.item')].map((i) => i.textContent.trim().replace(/\\s+/g, ' ')),
  });
})()`;

async function openPopover(surl, pwd) {
  try { await page.call('Network.enable'); await page.call('Network.clearBrowserCookies'); } catch (e) {}
  await sleep(150);
  await ev(
    page,
    `(() => { try { __PANQR_POPOVER__.close(); } catch (e) {}
      __PANQR_POPOVER__.open({ anchor: { x: 24, y: 160, w: 220, h: 220 }, surl: ${JSON.stringify(surl)}, pwd: ${JSON.stringify(pwd)}, mode: 'auto' });
      return 1; })()`,
    CID
  );
  let out = '';
  for (let i = 0; i < 16; i += 1) {
    await sleep(700);
    out = await ev(page, READ);
    const j = JSON.parse(out);
    if (j.open && !/正在检查|正在校验/.test(j.text) && j.title) break;
  }
  return JSON.parse(out);
}

const results = {};

// A) 码里带正确提取码（test5，根是文件夹）
results.A_withPwd = await openPopover('1RPkQcLDVP030poJvEW4bwA', '8mgf');

// B) 码里没有提取码 → 应停在「需要提取码」并给输入框
const b = await openPopover('1RPkQcLDVP030poJvEW4bwA', '');
results.B_noPwd = b;
const shot1 = await page.call('Page.captureScreenshot', { format: 'png' });
if (shot1.result?.data) writeFileSync(resolve(here, 'flow-needpwd.png'), Buffer.from(shot1.result.data, 'base64'));

// B2) 在输入框里填码并点确定 → 应进入文件列表
if (b.hasPwdInput) {
  await ev(
    page,
    `(() => { const sr = document.getElementById('__panqr_pop_host__').shadowRoot;
      const card = sr.querySelector('.card');
      const inp = card.querySelector('[data-el=pwd]');
      inp.value = '8mgf';
      card.querySelector('[data-act=usepwd]').click();
      return 1; })()`,
    CID
  );
  let out = '';
  for (let i = 0; i < 14; i += 1) {
    await sleep(700);
    out = await ev(page, READ);
    if (!/正在检查|正在校验/.test(JSON.parse(out).text)) break;
  }
  results.B2_afterPwd = JSON.parse(out);
  const shot2 = await page.call('Page.captureScreenshot', { format: 'png' });
  if (shot2.result?.data) writeFileSync(resolve(here, 'flow-after-pwd.png'), Buffer.from(shot2.result.data, 'base64'));
}

// C) 错的提取码 → 仍是「需要提取码」+ 红字，但要保留输入框
results.C_wrongPwd = await openPopover('1RPkQcLDVP030poJvEW4bwA', '0000');

// D) 真失效的码
results.D_expired = await openPopover('1kqqyOIQg9Bm_-0nRMb0otw', '96j2');

console.log(JSON.stringify(results, null, 1));
page.close();
