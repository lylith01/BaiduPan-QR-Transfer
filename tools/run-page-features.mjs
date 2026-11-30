import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const E = process.argv[2];
const here = dirname(fileURLToPath(import.meta.url));
const CASES = [
  { name: "test1_pwd", surl: "1YugcDEn7LMR6w1oJyA0pjw", pwd: "6t63" },
  { name: "test5_pwd_folder", surl: "1RPkQcLDVP030poJvEW4bwA", pwd: "8mgf" },
];
const ls = await (await fetch(E + "/json/list")).json();
const t = ls.filter(x => x.type === "page").find(x => x.url.includes("pan.baidu.com"));
const ws = new WebSocket(t.webSocketDebuggerUrl);
let id = 0; const pend = new Map();
ws.addEventListener("message", ev => { const m = JSON.parse(ev.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
const call = (m, p = {}) => { const i = ++id; ws.send(JSON.stringify({ id: i, method: m, params: p })); return new Promise(r => pend.set(i, r)); };
await new Promise(r => ws.addEventListener("open", r, { once: true }));
await call("Runtime.enable");
const expr = readFileSync(resolve(here, "probe-page-features.expr.js"), "utf8").replace("%CASES%", JSON.stringify(CASES));
const r = await call("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
if (r.result?.exceptionDetails) console.log("EXC:", JSON.stringify(r.result.exceptionDetails).slice(0, 400));
else console.log(r.result?.result?.value);
ws.close();
