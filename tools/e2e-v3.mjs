// v3 端到端：快捷键 -> 截图 -> 框选 -> 解码 -> 锚定小窗；并驱动小窗的各个状态截图
import { writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ENDPOINT = process.argv[2] || 'http://127.0.0.1:9350';
const TEST_URL = 'http://127.0.0.1:8899/test';
const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function connect(t) {
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  const ctxs = new Map();
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { res } = pending.get(m.id);
      pending.delete(m.id);
      res(m);
      return;
    }
    if (m.method === 'Runtime.executionContextCreated') {
      const c = m.params.context;
      ctxs.set(c.id, c);
    }
  });
  const call = (method, params = {}) => {
    const mid = ++id;
    ws.send(JSON.stringify({ id: mid, method, params }));
    return new Promise((r) => pending.set(mid, { res: r }));
  };
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  return { call, close: () => ws.close(), ctxs };
}

async function ev(c, expression, contextId) {
  const params = { expression, awaitPromise: true, returnByValue: true };
  if (contextId) params.contextId = contextId;
  const r = await c.call('Runtime.evaluate', params);
  if (r.result?.exceptionDetails) {
    throw new Error('eval: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 300));
  }
  return r.result?.result?.value;
}

async function shot(page, name) {
  const r = await page.call('Page.captureScreenshot', { format: 'png' });
  const data = r.result?.data;
  if (!data) return;
  const out = resolve(here, name);
  writeFileSync(out, Buffer.from(data, 'base64'));
  console.log('截图:', out);
}

const list = async () => (await fetch(`${ENDPOINT}/json/list`)).json();

let ls = await list();
let swT = ls.find((t) => t.type === 'service_worker' && t.url.includes('src/background.js'));
if (!swT) {
  await fetch(`${ENDPOINT}/json/new?${encodeURIComponent(TEST_URL)}`, { method: 'PUT' });
  await sleep(3500);
  ls = await list();
  swT = ls.find((t) => t.type === 'service_worker' && t.url.includes('src/background.js'));
}
if (!swT) throw new Error('扩展 SW 没起来');

const sw = await connect(swT);
await sw.call('Runtime.enable');
const tabId = await ev(
  sw,
  `(async () => {
     const all = await chrome.tabs.query({ url: 'http://127.0.0.1:8899/*' });
     for (const t of all) { try { await chrome.tabs.remove(t.id); } catch {} }
     const nt = await chrome.tabs.create({ url: '${TEST_URL}', active: true });
     return String(nt.id);
   })()`
);
console.log('tabId:', tabId);
await sleep(2600);

ls = await list();
const pageT = ls.find((t) => t.type === 'page' && t.url.includes('127.0.0.1:8899/test'));
const page = await connect(pageT);
await page.call('Runtime.enable');
await page.call('Page.enable');
await sleep(400);

const ctxs = [...page.ctxs.values()];
console.log('上下文:', ctxs.map((c) => `${c.id}:${c.origin}:${c.name || ''}`).slice(0, 8).join(' | '));
const extCtx = ctxs.find((c) => String(c.origin).startsWith('chrome-extension://') || String(c.name).includes('__panqr'));
const extCtxId = extCtx ? extCtx.id : null;
console.log('扩展隔离世界 contextId:', extCtxId);

/* ---------- 1) 用真实快捷键触发（Alt+Shift+Q） ---------- */
const MOD = { alt: 1, ctrl: 2, meta: 4, shift: 8 };
const mods = MOD.alt | MOD.shift;
await page.call('Input.dispatchKeyEvent', {
  type: 'keyDown', modifiers: mods, key: 'Q', code: 'KeyQ', windowsVirtualKeyCode: 81, nativeVirtualKeyCode: 81,
});
await page.call('Input.dispatchKeyEvent', { type: 'keyUp', modifiers: mods, key: 'Q', code: 'KeyQ', windowsVirtualKeyCode: 81 });
await sleep(1200);

const ovState = await ev(
  page,
  `(() => { const h = document.getElementById('__panqr_ov_host__');
    const sr = h && h.shadowRoot;
    return JSON.stringify({ overlay: !!(sr && sr.querySelector('.ov')),
      img: sr ? (sr.querySelector('img.shot') || {}).naturalWidth || 0 : 0 }); })()`
);
console.log('热键后框选层:', ovState);

/* ---------- 2) 拖拽框选二维码 ---------- */
const rect = JSON.parse(
  await ev(page, `(() => { const r = document.getElementById('qr').getBoundingClientRect();
    return JSON.stringify({x:r.x,y:r.y,w:r.width,h:r.height}); })()`)
);
const x0 = Math.round(rect.x - 6), y0 = Math.round(rect.y - 6);
const x1 = Math.round(rect.x + rect.w + 6), y1 = Math.round(rect.y + rect.h + 6);
await page.call('Input.dispatchMouseEvent', { type: 'mousePressed', x: x0, y: y0, button: 'left', buttons: 1, clickCount: 1 });
await sleep(60);
await page.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x1, y: y1, button: 'left', buttons: 1 });
await sleep(60);
await page.call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x1, y: y1, button: 'left', buttons: 0, clickCount: 1 });
await sleep(2200);

const popState = await ev(
  page,
  `(() => { const h = document.getElementById('__panqr_pop_host__');
    const sr = h && h.shadowRoot; const card = sr && sr.querySelector('.card');
    if (!card) return JSON.stringify({ open: false });
    return JSON.stringify({ open: true, title: (card.querySelector('.hd b')||{}).textContent,
      body: (card.querySelector('.bd')||{}).textContent.replace(/\\s+/g,' ').slice(0,220),
      left: card.style.left, top: card.style.top }); })()`
);
console.log('小窗状态:', popState);
await shot(page, 'v3-login-qr.png');

/* ---------- 3) 用桩数据驱动「文件列表 / 保存路径 / 成功」三态 ---------- */
if (extCtxId) {
  await ev(page, '__PANQR_POPOVER__.close(); 1', extCtxId);
  await sleep(200);
  await ev(
    page,
    `(() => {
      const A = __PANQR_API__;
      A.bg = async (type, p) => {
        if (type === 'pan:status') return { ok: true, data: { ok: true, loggedIn: true, username: '测试账号' } };
        if (type === 'share:list') {
          const dir = p.dir || '/';
          if (dir === '/') return { ok: true, data: { ok: true, dir: '/', parent: null, isRoot: true, items: [
            { fs_id: '11', name: '电影合集', isdir: true, size: 0, path: '/电影合集' },
            { fs_id: '12', name: '第01集.mp4', isdir: false, size: 734003200, path: '/第01集.mp4' },
            { fs_id: '13', name: '第02集.mp4', isdir: false, size: 812000000, path: '/第02集.mp4' },
            { fs_id: '14', name: '字幕.ass', isdir: false, size: 51200, path: '/字幕.ass' }]}};
          return { ok: true, data: { ok: true, dir, parent: '/', isRoot: false, items: [
            { fs_id: '21', name: 'vol1.mkv', isdir: false, size: 1500000000, path: dir + '/vol1.mkv' }]}};
        }
        if (type === 'pan:dirs') return { ok: true, data: { ok: true, dir: p.dir || '/', parent: p.dir === '/' ? null : '/', dirs: [
          { name: '我的资源', path: '/我的资源' }, { name: '电影', path: '/电影' }, { name: '来自网页', path: '/来自网页' }]}};
        if (type === 'share:save') return { ok: true, data: { ok: true, count: p.fsids.length, target: p.dirPath, files: ['/来自网页/第01集.mp4', '/来自网页/第02集.mp4'] } };
        return { ok: true, data: { ok: true } };
      };
      return 1;
    })()`,
    extCtxId
  );
  await ev(page, `__PANQR_POPOVER__.open({ anchor: { x: 24, y: 160, w: 222, h: 222 }, surl: '1AbCdEfGh', pwd: '', mode: 'auto' }); 1`, extCtxId);
  await sleep(900);
  const filesState = await ev(
    page,
    `(() => { const sr = document.getElementById('__panqr_pop_host__').shadowRoot;
      const card = sr.querySelector('.card');
      return JSON.stringify({ title: card.querySelector('.hd b').textContent,
        items: [...card.querySelectorAll('.item')].map(i => i.textContent.trim().replace(/\\s+/g,' ')),
        sel: (card.querySelector('.row .muted')||{}).textContent }); })()`
  );
  console.log('\n[文件列表态]', filesState);
  await shot(page, 'v3-files.png');

  // 全选 -> 下一步
  await ev(page, `(() => { const sr = document.getElementById('__panqr_pop_host__').shadowRoot;
    sr.querySelector('[data-act=all]').click(); return 1; })()`, null);
  await sleep(300);
  await ev(page, `(() => { const sr = document.getElementById('__panqr_pop_host__').shadowRoot;
    sr.querySelector('[data-act=next]').click(); return 1; })()`);
  await sleep(1200);
  const pathState = await ev(
    page,
    `(() => { const sr = document.getElementById('__panqr_pop_host__').shadowRoot;
      const card = sr.querySelector('.card');
      return JSON.stringify({ title: card.querySelector('.hd b').textContent,
        crumb: (card.querySelector('.crumb')||{}).textContent,
        dirs: [...card.querySelectorAll('[data-savedir]')].map(d => d.textContent.trim()),
        input: (card.querySelector('[data-el=dirinput]')||{}).value }); })()`
  );
  console.log('[保存路径态]', pathState);
  await shot(page, 'v3-savepath.png');

  await ev(page, `(() => { const sr = document.getElementById('__panqr_pop_host__').shadowRoot;
    sr.querySelector('[data-act=save]').click(); return 1; })()`);
  await sleep(1200);
  const doneState = await ev(
    page,
    `(() => { const sr = document.getElementById('__panqr_pop_host__').shadowRoot;
      const card = sr.querySelector('.card');
      return JSON.stringify({ title: card.querySelector('.hd b').textContent,
        body: (card.querySelector('.bd')||{}).textContent.replace(/\\s+/g,' ').slice(0,160) }); })()`
  );
  console.log('[完成态]', doneState);
  await shot(page, 'v3-done.png');

  // 关闭方式：点页面其它位置 / Esc
  await page.call('Input.dispatchMouseEvent', { type: 'mousePressed', x: 760, y: 640, button: 'left', buttons: 1, clickCount: 1 });
  await page.call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 760, y: 640, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(400);
  const afterOutside = await ev(
    page,
    `(() => { const h = document.getElementById('__panqr_pop_host__'); return h ? 'still-open' : 'closed'; })()`
  );
  console.log('点页面其它位置后:', afterOutside);

  await ev(page, `__PANQR_POPOVER__.open({ anchor:{x:24,y:160,w:220,h:220}, surl:'1AbCdEfGh', pwd:'', mode:'auto' }); 1`, extCtxId);
  await sleep(800);
  await page.call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await page.call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(400);
  const afterEsc = await ev(
    page,
    `(() => { const h = document.getElementById('__panqr_pop_host__'); return h ? 'still-open' : 'closed'; })()`
  );
  console.log('按 Esc 后:', afterEsc);
}

page.close();
sw.close();
