// Firefox 只支持 BiDi（ws://host:port/session + session.new）
const BASE = process.argv[2] || "http://127.0.0.1:9360";
const ws = new WebSocket(BASE.replace("http", "ws") + "/session");
let id = 0;
const pending = new Map();
ws.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const { res } = pending.get(m.id); pending.delete(m.id); res(m); }
});
const call = (method, params = {}) => { const mid = ++id; ws.send(JSON.stringify({ id: mid, method, params }));
  return new Promise((r) => pending.set(mid, { res: r })); };
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
const s = await call("session.new", { capabilities: { alwaysMatch: {} } });
console.log("session.new:", JSON.stringify(s.result || s.error).slice(0, 300));
const tree = await call("browsingContext.getTree", {});
const ctxs = tree.result?.contexts || [];
console.log("上下文:", ctxs.length, ctxs.map((c) => c.url).slice(0, 5));
const t = ctxs.find((c) => String(c.url).includes("8899")) || ctxs[0];
const EXPR = `JSON.stringify({ host: !!document.getElementById('__panqr_ui_host__'),
  fab: (document.getElementById('__panqr_ui_host__')||{}).shadowRoot ? document.getElementById('__panqr_ui_host__').shadowRoot.querySelector('.fab').textContent : '',
  url: location.href, ua: navigator.userAgent.slice(0, 50) })`;
const r = await call("script.evaluate", { expression: EXPR, target: { context: t.context }, awaitPromise: false });
console.log("页面内探测:", JSON.stringify(r.result || r.error).slice(0, 700));
ws.close();
