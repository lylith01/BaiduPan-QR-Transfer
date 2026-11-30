// 检查各 service_worker 目标：确认我们的扩展是否真的加载、manifest 内容是什么
const ENDPOINT = process.argv[2] || 'http://127.0.0.1:9333';
const list = await (await fetch(`${ENDPOINT}/json/list`)).json();
const workers = list.filter((t) => t.type === 'service_worker');

async function probe(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { res } = pending.get(m.id);
      pending.delete(m.id);
      res(m.result);
    }
  });
  const call = (method, params = {}) => {
    const mid = ++id;
    ws.send(JSON.stringify({ id: mid, method, params }));
    return new Promise((r) => pending.set(mid, { res: r }));
  };
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  await call('Runtime.enable');
  const r = await call('Runtime.evaluate', {
    expression: `(() => { try { const m = chrome.runtime.getManifest(); return JSON.stringify({name:m.name, ver:m.version, cs:m.content_scripts?.length||0, perms:m.permissions, hosts:m.host_permissions}); } catch(e) { return 'ERR '+e.message } })()`,
    returnByValue: true,
  });
  ws.close();
  return r?.result?.value;
}

for (const w of workers) {
  console.log('\n---', w.url);
  console.log(await probe(w));
}
