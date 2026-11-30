// 在指定的 service_worker 目标里执行表达式（awaitPromise），用于端到端验证后台逻辑
const [endpoint, matchPath, expr] = process.argv.slice(2);

const list = await (await fetch(`${endpoint}/json/list`)).json();
const target = list.find((t) => t.type === 'service_worker' && t.url.includes(matchPath));
if (!target) {
  console.error('target not found:', matchPath);
  process.exit(2);
}
console.log('target:', target.url);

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

const r = await call('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
if (r.result?.exceptionDetails) {
  console.log('EXCEPTION:', JSON.stringify(r.result.exceptionDetails, null, 2).slice(0, 1200));
} else {
  console.log('RESULT:', JSON.stringify(r.result?.result?.value ?? r.result, null, 2).slice(0, 2000));
}
ws.close();
