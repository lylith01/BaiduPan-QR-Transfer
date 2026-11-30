// 打开 alwaysAskPwd 后：二维码带码也应先弹输入框
const E = process.argv[2];
const ls = await (await fetch(E + "/json/list")).json();
const t = ls.filter(x => x.type === "page").find(x => x.url.includes("8899"));
const ws = new WebSocket(t.webSocketDebuggerUrl);
let id = 0; const pend = new Map(); const ctxs = new Map();
ws.addEventListener("message", ev => { const m = JSON.parse(ev.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
  if (m.method === "Runtime.executionContextCreated") ctxs.set(m.params.context.id, m.params.context); });
const call = (m, p = {}) => { const i = ++id; ws.send(JSON.stringify({ id: i, method: m, params: p })); return new Promise(r => pend.set(i, r)); };
await new Promise(r => ws.addEventListener("open", r, { once: true }));
await call("Runtime.enable");
await new Promise(r => setTimeout(r, 400));
const ext = [...ctxs.values()].find(c => String(c.origin).startsWith("chrome-extension://"));
const CID = ext && ext.id;
const ev = async (expr) => { const r = await call("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, contextId: CID });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0,200)); return r.result?.result?.value; };

await ev("chrome.storage.local.set({ alwaysAskPwd: true }).then(()=>1)");
await call("Network.enable");
await call("Network.clearBrowserCookies");
await ev(`(()=>{ try{__PANQR_POPOVER__.close();}catch(e){} __PANQR_POPOVER__.open({anchor:{x:24,y:160,w:220,h:220},surl:'1RPkQcLDVP030poJvEW4bwA',pwd:'8mgf',mode:'auto'}); return 1;})()`);
await new Promise(r => setTimeout(r, 2600));
const READ = `(()=>{const h=document.getElementById('__panqr_pop_host__');const sr=h&&h.shadowRoot;const c=sr&&sr.querySelector('.card');
  if(!c) return '{"open":false}';
  const inp=c.querySelector('[data-el=pwd]');
  return JSON.stringify({title:c.querySelector('.hd b').textContent.trim(),text:(c.querySelector('.bd').textContent||'').replace(/\\s+/g,' ').trim().slice(0,160),hasInput:!!inp,pwd:inp?inp.value:null});})()`;
console.log("alwaysAskPwd=true, 打开带码分享:", await ev(READ));
// 点确定 -> 应进入列表
await ev(`(()=>{const sr=document.getElementById('__panqr_pop_host__').shadowRoot;const c=sr.querySelector('.card');
  const i=c.querySelector('[data-el=pwd]'); if(!i) return 'no-input'; i.value='8mgf'; c.querySelector('[data-act=usepwd]').click(); return 1;})()`);
await new Promise(r => setTimeout(r, 2600));
console.log("确认后:", await ev(READ));
await ev("chrome.storage.local.set({ alwaysAskPwd: false }).then(()=>1)");
ws.close();
