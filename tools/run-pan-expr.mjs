import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const [E, SURL, PWD, EXPRFILE] = process.argv.slice(2);
const here = dirname(fileURLToPath(import.meta.url));
const ls = await (await fetch(E + "/json/list")).json();
const t = ls.filter(x => x.type === "page").find(x => x.url.includes("pan.baidu.com"));
if (!t) { console.log("no pan page"); process.exit(1); }
const ws = new WebSocket(t.webSocketDebuggerUrl);
let id = 0; const pend = new Map();
ws.addEventListener("message", ev => { const m = JSON.parse(ev.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
const call = (m, p = {}) => { const i = ++id; ws.send(JSON.stringify({ id: i, method: m, params: p })); return new Promise(r => pend.set(i, r)); };
await new Promise(r => ws.addEventListener("open", r, { once: true }));
await call("Runtime.enable");
const expr = readFileSync(resolve(here, EXPRFILE || "probe-share-flow2.expr.js"), "utf8").replace("%SURL%", SURL).replace("%PWD%", PWD);
const r = await call("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
if (r.result?.exceptionDetails) console.log("EXCEPTION:", JSON.stringify(r.result.exceptionDetails).slice(0, 500));
else console.log(r.result?.result?.value || JSON.stringify(r).slice(0, 600));
ws.close();
