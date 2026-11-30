// 最小 CDP 探针：重载页面，收集控制台/异常，并检查扩展是否注入 DOM
const ENDPOINT = process.argv[2] || 'http://127.0.0.1:9333';
const WAIT_MS = Number(process.argv[3] || 4000);

const list = await (await fetch(`${ENDPOINT}/json/list`)).json();
const page = list.find((t) => t.type === 'page' && /^https?:/.test(t.url));
if (!page) {
  console.error('no page target');
  process.exit(2);
}
console.log('page:', page.url);

const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const events = [];

function call(method, params = {}) {
  const msgId = ++id;
  ws.send(JSON.stringify({ id: msgId, method, params }));
  return new Promise((res, rej) => pending.set(msgId, { res, rej }));
}

ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { res, rej } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? rej(new Error(JSON.stringify(msg.error))) : res(msg.result);
    return;
  }
  if (msg.method === 'Runtime.exceptionThrown') {
    const d = msg.params.exceptionDetails;
    events.push(`EXCEPTION ${d.text} ${d.exception?.description || ''} @${d.url || ''}:${d.lineNumber}`);
  }
  if (msg.method === 'Runtime.consoleAPICalled') {
    const txt = (msg.params.args || []).map((a) => a.value ?? a.description ?? a.type).join(' ');
    events.push(`CONSOLE[${msg.params.type}] ${txt}`);
  }
  if (msg.method === 'Log.entryAdded') {
    const e = msg.params.entry;
    events.push(`LOG[${e.level}] ${e.text} ${e.url || ''}`);
  }
});

await new Promise((r) => ws.addEventListener('open', r, { once: true }));

await call('Runtime.enable');
await call('Log.enable');
await call('Page.enable');
await call('Page.reload', { ignoreCache: true });
await new Promise((r) => setTimeout(r, WAIT_MS));

const expr = `(() => {
  const host = document.getElementById('__pan_qr_transfer_host__');
  return JSON.stringify({
    hostPresent: !!host,
    hostChildren: host ? host.children.length : 0,
    shadowOpen: host && host.shadowRoot ? !!host.shadowRoot : false,
    fabText: host && host.shadowRoot ? (host.shadowRoot.querySelector('.fab')?.textContent || '') : '',
    htmlChildren: [...document.documentElement.children].map(e => e.id || e.tagName).slice(0, 8),
    storedCheck: typeof chrome
  });
})()`;

const r = await call('Runtime.evaluate', { expression: expr, returnByValue: true });
console.log('\nDOM probe:', r.result?.value || JSON.stringify(r));

console.log('\nevents:');
for (const e of events) console.log(' ', e);
if (!events.length) console.log('  (none)');
ws.close();
