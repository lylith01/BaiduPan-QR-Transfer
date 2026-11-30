// 打开 chrome://extensions，读出扩展列表与错误信息（用于诊断加载失败）
const ENDPOINT = process.argv[2] || 'http://127.0.0.1:9351';

const ls = await (await fetch(`${ENDPOINT}/json/list`)).json();
const pageT = ls.find((t) => t.type === 'page');
if (!pageT) throw new Error('没有 page 目标');

const ws = new WebSocket(pageT.webSocketDebuggerUrl);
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
await call('Page.enable');
await call('Page.navigate', { url: 'chrome://extensions/' });
await new Promise((r) => setTimeout(r, 2500));

const EXPR = `(() => {
  const mgr = document.querySelector('extensions-manager');
  if (!mgr) return JSON.stringify({ err: 'no extensions-manager' });
  const list = mgr.shadowRoot.querySelector('extensions-item-list');
  if (!list) return JSON.stringify({ err: 'no item-list' });
  const items = [...(list.shadowRoot.querySelectorAll('extensions-item') || [])];
  const out = items.map((it) => {
    const sr = it.shadowRoot;
    const name = (sr.querySelector('#name') || {}).textContent || '';
    const errBtn = sr.querySelector('#errors-button');
    const em = sr.querySelector('extensions-error-list') || (mgr.shadowRoot.querySelector('extensions-error-list'));
    return {
      name: name.trim(),
      id: it.getAttribute('id'),
      hasErrors: !!errBtn,
      errors: em ? (em.shadowRoot ? em.shadowRoot.textContent.replace(/\\s+/g, ' ').slice(0, 400) : '') : '',
    };
  });
  return JSON.stringify({ count: out.length, out });
})()`;

const r = await call('Runtime.evaluate', { expression: EXPR, returnByValue: true });
console.log('扩展列表:', r.result?.result?.value || JSON.stringify(r).slice(0, 600));
ws.close();
