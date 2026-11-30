const E = process.argv[2];
const SURLS = ["1YugcDEn7LMR6w1oJyA0pjw", "1kqqyOIQg9Bm_-0nRMb0otw"];
const ls = await (await fetch(E + "/json/list")).json();
const t = ls.filter(x => x.type === "page").find(x => x.url.includes("pan.baidu.com"));
if (!t) { console.log("no pan page"); process.exit(1); }
const ws = new WebSocket(t.webSocketDebuggerUrl);
let id = 0; const pend = new Map();
ws.addEventListener("message", ev => { const m = JSON.parse(ev.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
const call = (m, p = {}) => { const i = ++id; ws.send(JSON.stringify({ id: i, method: m, params: p })); return new Promise(r => pend.set(i, r)); };
await new Promise(r => ws.addEventListener("open", r, { once: true }));
await call("Runtime.enable");
const EXPR = `(async () => {
  const out = [];
  for (const surl of ${JSON.stringify(SURLS)}) {
    for (const path of ["/s/" + surl, "/p/s/" + surl]) {
      try {
        const r = await fetch(path + "?pwd=", { credentials: "include" });
        const html = await r.text();
        out.push({
          path, status: r.status, finalUrl: r.url, len: html.length,
          hasYunData: html.includes("yunData"),
          hasShareid: /"shareid"\\s*:\\s*"?\\d+/.test(html),
          hasSeckey: /"sekey"/.test(html),
          needPwd: html.includes("请输入提取码") || html.includes("输入提取码"),
          invalid: html.includes("链接不存在") || html.includes("已失效") || html.includes("你来晚了"),
          title: (html.match(/<title>([^<]*)<\\/title>/) || [])[1] || "",
          head: html.slice(0, 200).replace(/\\s+/g, " ")
        });
      } catch (e) { out.push({ path, err: e.message }); }
    }
  }
  return JSON.stringify(out, null, 1);
})()`;
const r = await call("Runtime.evaluate", { expression: EXPR, awaitPromise: true, returnByValue: true });
console.log(r.result?.result?.value || JSON.stringify(r).slice(0, 800));
ws.close();
