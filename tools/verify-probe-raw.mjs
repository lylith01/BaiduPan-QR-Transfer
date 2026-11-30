// 直接问后台要 probe 的原始结果（每次先清 cookie，避免上一步的 BDCLND 污染）
const ENDPOINT = process.argv[2] || 'http://127.0.0.1:9369';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ls = await (await fetch(`${ENDPOINT}/json/list`)).json();
const pageT = ls.find((t) => t.type === 'page' && t.url.includes('8899'));
const ws = new WebSocket(pageT.webSocketDebuggerUrl);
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
await call('Runtime.enable');
await call('Network.enable');
await sleep(400);

const ext = [...ctxs.values()].find((c) => String(c.origin).startsWith('chrome-extension://'));
const CID = ext && ext.id;
const ev = async (expr) => {
  const r = await call('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, contextId: CID });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 240));
  return r.result?.result?.value;
};

const CASES = [
  { name: 'noPwd', surl: '1RPkQcLDVP030poJvEW4bwA', pwd: '' },
  { name: 'goodPwd', surl: '1RPkQcLDVP030poJvEW4bwA', pwd: '8mgf' },
  { name: 'wrongPwd', surl: '1RPkQcLDVP030poJvEW4bwA', pwd: '0000' },
  { name: 'expired', surl: '1kqqyOIQg9Bm_-0nRMb0otw', pwd: '96j2' },
  { name: 'expiredNoPwd', surl: '1kqqyOIQg9Bm_-0nRMb0otw', pwd: '' },
];

const out = {};
for (const c of CASES) {
  await call('Network.clearBrowserCookies');
  await sleep(200);
  const r = await ev(
    `__PANQR_API__.bg('share:probe', { surl: ${JSON.stringify(c.surl)}, pwd: ${JSON.stringify(c.pwd)} }).then(r => JSON.stringify(r))`
  );
  out[c.name] = JSON.parse(r);
}
console.log(JSON.stringify(out, null, 1));
ws.close();
