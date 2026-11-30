// 在指定页面目标里执行表达式（同源 fetch，可观察 cookie 行为）
const [endpoint, urlPart, exprArg] = process.argv.slice(2);
const { readFileSync } = await import('node:fs');
const expr = exprArg && exprArg.startsWith('@') ? readFileSync(exprArg.slice(1), 'utf8') : exprArg;
const list = await (await fetch(`${endpoint}/json/list`)).json();
const target = list.find((t) => t.type === 'page' && t.url.includes(urlPart));
if (!target) {
  console.error('page target not found:', urlPart);
  process.exit(2);
}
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
const call = (m, p = {}) => {
  const mid = ++id;
  ws.send(JSON.stringify({ id: mid, method: m, params: p }));
  return new Promise((r) => pending.set(mid, { res: r }));
};
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
await call('Runtime.enable');
const r = await call('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
if (r.result?.exceptionDetails) {
  console.log('EXCEPTION:', JSON.stringify(r.result.exceptionDetails).slice(0, 800));
} else {
  console.log('RESULT:', JSON.stringify(r.result?.result?.value ?? r.result).slice(0, 2500));
}
ws.close();
