const E = process.argv[2];
const ls = await (await fetch(E + "/json/list")).json();
const t = ls.filter(x => x.type === "page").find(x => x.url.includes("iframe-test"));
if (!t) { console.log("找不到 iframe 测试页"); process.exit(1); }
const ws = new WebSocket(t.webSocketDebuggerUrl);
let id = 0; const pend = new Map();
ws.addEventListener("message", ev => { const m = JSON.parse(ev.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
const call = (method, params={}) => { const i = ++id; ws.send(JSON.stringify({id:i,method,params})); return new Promise(r=>pend.set(i,r)); };
await new Promise(r => ws.addEventListener("open", r, {once:true}));
await call("Runtime.enable"); await call("Page.enable");
await call("Page.navigate", { url: "http://127.0.0.1:8899/iframe-test" });
await new Promise(r=>setTimeout(r,2500));
const info = await call("Runtime.evaluate", { expression: `JSON.stringify({url: location.href, iframes: document.querySelectorAll('iframe').length, host: !!document.getElementById('__panqr_ui_host__')})`, returnByValue:true });
console.log("页面:", info.result?.result?.value);
// 点进 iframe 内部
await call("Input.dispatchMouseEvent", { type:"mousePressed", x:300, y:320, button:"left", buttons:1, clickCount:1 });
await call("Input.dispatchMouseEvent", { type:"mouseReleased", x:300, y:320, button:"left", buttons:0, clickCount:1 });
await new Promise(r=>setTimeout(r,300));
// 在子框架里按 Ctrl+Alt+Z
await call("Input.dispatchKeyEvent", { type:"keyDown", modifiers: 1|2, key:"z", code:"KeyZ", windowsVirtualKeyCode:90 });
await call("Input.dispatchKeyEvent", { type:"keyUp", modifiers: 1|2, key:"z", code:"KeyZ", windowsVirtualKeyCode:90 });
await new Promise(r=>setTimeout(r,1800));
const after = await call("Runtime.evaluate", { expression: `JSON.stringify({overlay: !!document.getElementById('__panqr_ov_host__'), ovInIframe: !!document.querySelector('iframe').contentWindow.document })`, returnByValue:true });
console.log("子框架内按热键后(顶层):", after.result?.result?.value);
const shot = await call("Page.captureScreenshot", { format:"png" });
if (shot.result?.data) { (await import("node:fs")).writeFileSync("tools/v3b-iframe-hotkey.png", Buffer.from(shot.result.data, "base64")); console.log("截图: tools/v3b-iframe-hotkey.png"); }
ws.close();
