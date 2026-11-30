'use strict';
/**
 * 后台：截图调度 + 网盘桥路由 + 登录小窗
 * Chrome/Edge 用 service_worker；Firefox 用 event page（同一份脚本）。
 */
// Chromium 的 service_worker 只加载这一个文件，需要手动带上共享层；
// Firefox 由 manifest 的 background.scripts 顺序加载，这里不会重复执行。
if (typeof importScripts === 'function') {
  const libs = [
    ['__PANQR_API__', '/src/lib/api.js'],
    ['PanShareParse', '/src/lib/share-parse.js'],
    ['__PANQR_UTILS__', '/src/lib/qr-utils.js'],
  ];
  for (const [key, path] of libs) {
    if (typeof globalThis[key] === 'undefined') {
      try {
        importScripts(path);
      } catch (e) {
        console.error(`[panqr] importScripts ${path} failed`, e);
      }
    }
  }
}

(function () {
  const A = globalThis.__PANQR_API__;
  const SP = globalThis.PanShareParse;
  const QU = globalThis.__PANQR_UTILS__;
  const { api, isFirefox, bg: _bg, toTab, activeTab, capture, getOptions, errText } = A;

  const PAN_DISK = 'https://pan.baidu.com/disk/main';
  const PAN_HOME = 'https://pan.baidu.com/';
  const BRIDGE_FILES = ['src/lib/api.js', 'src/lib/share-parse.js', 'src/content/bridge.js'];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let bridgePromise = null;
  let loginPromise = null;

  /* ---------------- pan.baidu.com 桥 ---------------- */

  async function pingBridge(tabId) {
    const r = await toTab(tabId, { type: 'ping' });
    return !!(r && r.ok && r.pong);
  }

  async function injectBridge(tabId) {
    try {
      await api.scripting.executeScript({ target: { tabId }, files: BRIDGE_FILES });
      return true;
    } catch {
      return false;
    }
  }

  async function findBridgeTab() {
    let tabs = [];
    try {
      tabs = await api.tabs.query({ url: ['*://pan.baidu.com/*', '*://yun.baidu.com/*'] });
    } catch {
      tabs = [];
    }
    for (const t of tabs) {
      if (t.id != null && t.status === 'complete' && (await pingBridge(t.id))) return t.id;
    }
    return tabs.length && tabs[0].id != null ? tabs[0].id : null;
  }

  async function ensureBridgeInner() {
    const existing = await findBridgeTab();
    if (existing != null) {
      if (await pingBridge(existing)) return existing;
      // 优先向用户已打开的网盘页补注入桥脚本，而不是强行跳转覆盖其当前页面
      if (await injectBridge(existing)) {
        await sleep(150);
        if (await pingBridge(existing)) return existing;
      }
      for (let i = 0; i < 15; i += 1) {
        await sleep(300);
        if (await pingBridge(existing)) return existing;
      }
    }

    const tab = await api.tabs.create({ url: PAN_DISK, active: false });
    const tabId = tab.id;
    for (let i = 0; i < 60; i += 1) {
      await sleep(300);
      if (await pingBridge(tabId)) return tabId;
    }
    throw new Error('网盘后台页未能就绪（请确认能正常打开 pan.baidu.com）');
  }

  async function ensureBridge() {
    if (bridgePromise) return bridgePromise;
    bridgePromise = ensureBridgeInner().finally(() => {
      bridgePromise = null;
    });
    return bridgePromise;
  }

  async function bridge(type, payload, timeoutMs = 45000) {
    const tabId = await ensureBridge();
    const res = await Promise.race([
      toTab(tabId, { type, ...(payload || {}) }),
      sleep(timeoutMs).then(() => ({ ok: false, error: '网盘接口超时' })),
    ]);
    if (res && res.ok === false && !res.msg && res.error) return { ok: false, msg: res.error };
    return res || { ok: false, msg: '空响应' };
  }

  async function panStatus() {
    try {
      const r = await bridge('status', {}, 20000);
      return { ok: true, ...r };
    } catch (e) {
      return { ok: false, msg: errText(e) };
    }
  }

  /* ---------------- 登录小窗 ---------------- */

  async function loginWindowInner(originTab) {
    let win = null;
    try {
      win = await api.windows.create({
        url: PAN_HOME,
        type: 'popup',
        width: 460,
        height: 680,
        focused: true,
      });
    } catch (e) {
      return { ok: false, msg: `无法打开登录窗口：${errText(e)}` };
    }

    const deadline = Date.now() + 180000;
    let loggedIn = false;
    let closedByUser = false;

    while (Date.now() < deadline) {
      await sleep(1200);
      let alive = null;
      try {
        alive = await api.windows.get(win.id);
      } catch {
        alive = null;
      }
      if (!alive) {
        closedByUser = true;
        break;
      }
      const st = await panStatus();
      if (st && st.loggedIn) {
        loggedIn = true;
        break;
      }
    }

    try {
      await api.windows.remove(win.id);
    } catch {
      /* 用户可能已经手动关掉 */
    }
    if (loggedIn) {
      api.storage.local.set({ authUpdatedAt: Date.now() }).catch(() => {});
    }
    if (loggedIn && originTab) {
      try {
        if (originTab.windowId != null) await api.windows.update(originTab.windowId, { focused: true });
      } catch {
        /* ignore */
      }
      try {
        if (originTab.id != null) await api.tabs.update(originTab.id, { active: true });
      } catch {
        /* ignore */
      }
    }
    return loggedIn
      ? { ok: true, loggedIn: true }
      : { ok: false, loggedIn: false, msg: closedByUser ? '登录窗口被关闭，未检测到登录' : '等待扫码超时' };
  }

  function loginWindow(originTab) {
    if (loginPromise) return loginPromise;
    loginPromise = loginWindowInner(originTab).finally(() => {
      loginPromise = null;
    });
    return loginPromise;
  }

  async function logoutPan() {
    const AUTH_COOKIES = new Set([
      'BDUSS',
      'BDUSS_BFESS',
      'STOKEN',
      'PTOKEN',
      'PANPSC',
      'BDCLND',
      'SBOXTKN',
      'PASSID',
      'NDUT_FMT',
      'XFCS',
    ]);
    try {
      const existing = await findBridgeTab();
      if (existing != null && (await pingBridge(existing))) {
        await toTab(existing, { type: 'logout' });
      }
    } catch {
      /* ignore */
    }
    let removed = 0;
    if (api.cookies && api.cookies.getAll && api.cookies.remove) {
      try {
        const list = await api.cookies.getAll({ domain: 'baidu.com' });
        for (const c of list || []) {
          if (!AUTH_COOKIES.has(c.name)) continue;
          const host = String(c.domain || '').replace(/^\./, '');
          if (!host) continue;
          const url = `${c.secure ? 'https' : 'http'}://${host}${c.path || '/'}`;
          const details = { url, name: c.name };
          if (c.storeId) details.storeId = c.storeId;
          try {
            await api.cookies.remove(details);
            removed += 1;
          } catch {
            /* ignore */
          }
        }
      } catch {
        /* ignore */
      }
    }
    try {
      await api.storage.local.set({ authUpdatedAt: Date.now() });
    } catch {
      /* ignore */
    }
    const st = await panStatus().catch(() => ({ ok: true, loggedIn: false }));
    return {
      ok: !st.loggedIn,
      loggedIn: !!st.loggedIn,
      removed,
      msg: st.loggedIn ? '未能完全清除登录态，请在 pan.baidu.com 页面手动退出' : '已退出百度网盘登录',
    };
  }

  /* ---------------- 注入 / 修复 ---------------- */

  const UI_FILES = [
    'vendor/jsQR.js',
    'src/lib/api.js',
    'src/lib/themes.js',
    'src/lib/hotkeys.js',
    'src/lib/share-parse.js',
    'src/lib/qr-utils.js',
    'src/lib/qr-decoder.js',
    'src/content/overlay.js',
    'src/content/popover.js',
    'src/content/ui.js',
  ];
  const KEY_FILES = ['src/lib/api.js', 'src/lib/hotkeys.js', 'src/content/keys.js'];

  async function injectInto(tabId) {
    let ok = false;
    try {
      await api.scripting.executeScript({ target: { tabId }, files: UI_FILES });
      ok = true;
    } catch (e) {
      /* 内部页/无权限会失败，忽略 */
    }
    try {
      // iframe 里只装热键监听
      await api.scripting.executeScript({ target: { tabId, allFrames: true }, files: KEY_FILES });
    } catch {
      /* ignore */
    }
    return ok;
  }

  // 装好/更新后，把已经打开的网页也补注入一次（否则必须手动刷新才生效）
  if (api.runtime.onInstalled) {
    api.runtime.onInstalled.addListener(async () => {
      try {
        const tabs = await api.tabs.query({});
        for (const t of tabs) {
          if (t.id != null && /^https?:/i.test(t.url || '')) {
            await injectInto(t.id);
            if (/^https?:\/\/(?:pan|yun)\.baidu\.com\//i.test(t.url || '')) {
              await injectBridge(t.id);
            }
          }
        }
      } catch {
        /* ignore */
      }
    });
  }

  /* ---------------- 截图 ---------------- */

  async function requestShot(mode, tabArg) {
    const tab = tabArg || (await activeTab());
    if (!tab || tab.id == null) return { ok: false, error: '找不到当前标签页' };
    let dataUrl = '';
    try {
      dataUrl = await capture(tab);
    } catch (e) {
      return { ok: false, error: `截屏失败：${errText(e)}` };
    }
    const r = await toTab(tab.id, { type: 'ui:shot', dataUrl, mode: mode || 'auto' });
    // 内容脚本还没注入（例如刚装好扩展、老标签页没刷新）时补注入一次
    if (!r || r.ok === false) {
      await injectInto(tab.id);
      await sleep(300);
      return await toTab(tab.id, { type: 'ui:shot', dataUrl, mode: mode || 'auto' });
    }
    return { ok: true, data: r };
  }

  /* ---------------- 设置 / 快捷键 ---------------- */

  async function shortcuts() {
    try {
      const cmds = await api.commands.getAll();
      const map = {};
      (cmds || []).forEach((c) => {
        map[c.name] = c.shortcut || '';
      });
      return map;
    } catch {
      return {};
    }
  }

  async function openShortcutsPage() {
    // Firefox 打开 about:addons 的快捷键管理
    const url = isFirefox ? 'about:addons' : 'chrome://extensions/shortcuts';
    try {
      await api.tabs.create({ url });
    } catch {
      /* ignore */
    }
    return { ok: true };
  }

  async function openOptions() {
    try {
      if (api.runtime.openOptionsPage) await api.runtime.openOptionsPage();
      else await api.tabs.create({ url: api.runtime.getURL('src/options/options.html') });
      return { ok: true };
    } catch (e) {
      return { ok: false, msg: errText(e) };
    }
  }

  /* ---------------- 通用二维码：探测 / 打开 / 下载 ---------------- */

  function bytesToBase64(bytes) {
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  async function readBoundedBytes(res, maxBytes) {
    if (!res.body || !res.body.getReader) {
      const buf = new Uint8Array(await res.arrayBuffer());
      if (buf.length > maxBytes) return { bytes: buf.subarray(0, maxBytes), truncated: true };
      return { bytes: buf, truncated: false };
    }
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    let truncated = false;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.byteLength) {
          if (total + value.byteLength > maxBytes) {
            const remain = maxBytes - total;
            if (remain > 0) chunks.push(value.subarray(0, remain));
            total = maxBytes;
            truncated = true;
            await reader.cancel().catch(() => {});
            break;
          }
          chunks.push(value);
          total += value.byteLength;
        }
      }
    } finally {
      try {
        reader.releaseLock();
      } catch {
        /* ignore */
      }
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      out.set(c, offset);
      offset += c.byteLength;
    }
    return { bytes: out, truncated };
  }

  function decodeHtmlBytes(bytes, contentType) {
    const ct = String(contentType || '');
    let charset = (ct.match(/charset=([^\s;]+)/i) || [])[1] || '';
    if (!charset) {
      const head = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, 2048)));
      const m = head.match(/<meta[^>]+charset=["']?([a-z0-9_-]+)/i);
      if (m) charset = m[1];
    }
    try {
      return new TextDecoder(charset || 'utf-8', { fatal: false }).decode(bytes);
    } catch {
      return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    }
  }

  async function fetchImageDataUrl(url, maxBytes, timeoutMs) {
    if (!url || !/^https?:\/\//i.test(url)) return '';
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs || 4000);
    try {
      const res = await fetch(url, {
        method: 'GET',
        redirect: 'follow',
        credentials: 'omit',
        cache: 'force-cache',
        signal: ctrl.signal,
      });
      if (!res.ok) {
        if (res.body) res.body.cancel().catch(() => {});
        return '';
      }
      const ct = String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!ct.startsWith('image/')) {
        if (res.body) res.body.cancel().catch(() => {});
        return '';
      }
      const cl = Number(res.headers.get('content-length') || 0) || 0;
      if (cl > maxBytes) {
        if (res.body) res.body.cancel().catch(() => {});
        return '';
      }
      const { bytes, truncated } = await readBoundedBytes(res, maxBytes);
      if (truncated || !bytes.length) return '';
      return `data:${ct};base64,${bytesToBase64(bytes)}`;
    } catch {
      return '';
    } finally {
      clearTimeout(timer);
    }
  }

  async function inspectQrUrl(rawText) {
    const text = String(rawText || '').trim();
    const local = QU ? QU.classifyQrContent(text) : { kind: 'text', mediaType: '', url: '', filename: '' };

    if (local.kind === 'text') {
      return { ok: true, kind: 'text', raw: text };
    }
    if (local.kind === 'media' && /^data:/i.test(text)) {
      return {
        ok: true,
        kind: 'media',
        mediaType: local.mediaType,
        url: text,
        previewUrl: text,
        filename: local.filename,
        mime: (text.match(/^data:([^;,]+)/i) || [])[1] || '',
        size: text.length,
        raw: text,
      };
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetch(text, {
        method: 'GET',
        redirect: 'follow',
        credentials: 'omit',
        cache: 'no-store',
        signal: ctrl.signal,
      });
      const finalUrl = res.url || text;
      const host = (() => {
        try {
          return new URL(finalUrl).hostname;
        } catch {
          return '';
        }
      })();

      // 短链接重定向到百度网盘分享页时，直接交回网盘流程
      if (SP) {
        const parsedPan = SP.parseShare(finalUrl, { strictUrl: true });
        if (parsedPan && parsedPan.surl) {
          if (res.body) res.body.cancel().catch(() => {});
          return { ok: true, kind: 'baidu_share', surl: parsedPan.surl, pwd: parsedPan.pwd, finalUrl, raw: text };
        }
      }

      const contentType = res.headers.get('content-type') || '';
      const contentDisposition = res.headers.get('content-disposition') || '';
      const contentLength = Number(res.headers.get('content-length') || 0) || 0;
      const classified = QU
        ? QU.classifyByHeaders({ url: finalUrl, contentType, contentDisposition })
        : { kind: local.kind, mediaType: local.mediaType, url: finalUrl, filename: local.filename, mime: contentType };

      if (classified.kind === 'download') {
        if (res.body) res.body.cancel().catch(() => {});
        return {
          ok: true,
          kind: 'download',
          url: finalUrl,
          host,
          filename: classified.filename || QU.inferFilenameFromUrl(finalUrl, 'download'),
          mime: classified.mime || '',
          size: contentLength,
          raw: text,
        };
      }

      if (classified.kind === 'media') {
        let previewUrl = finalUrl;
        let size = contentLength;
        if (classified.mediaType === 'image' && (contentLength === 0 || contentLength <= 8 * 1024 * 1024)) {
          const { bytes, truncated } = await readBoundedBytes(res, 8 * 1024 * 1024);
          if (!truncated && bytes.length) {
            const mime = classified.mime && classified.mime.startsWith('image/') ? classified.mime : 'image/png';
            previewUrl = `data:${mime};base64,${bytesToBase64(bytes)}`;
            if (!size) size = bytes.length;
          }
        } else if (res.body) {
          res.body.cancel().catch(() => {});
        }
        return {
          ok: true,
          kind: 'media',
          mediaType: classified.mediaType,
          url: finalUrl,
          previewUrl,
          host,
          filename: classified.filename || QU.inferFilenameFromUrl(finalUrl, classified.mediaType),
          mime: classified.mime || '',
          size,
          raw: text,
        };
      }

      // 网页链接：读前 96KB HTML 提取标题/简介/OG 图/图标与是否允许 iframe 缩略图
      const frameable = QU
        ? QU.isFrameAllowed(res.headers.get('x-frame-options'), res.headers.get('content-security-policy'))
        : false;
      const { bytes } = await readBoundedBytes(res, 96 * 1024);
      const html = decodeHtmlBytes(bytes, contentType);
      const meta = QU ? QU.extractPageMeta(html, finalUrl) : { title: '', description: '', ogImage: '', favicon: '', excerpt: '' };

      const [ogData, favData] = await Promise.all([
        meta.ogImage ? fetchImageDataUrl(meta.ogImage, 3 * 1024 * 1024, 4000) : Promise.resolve(''),
        meta.favicon ? fetchImageDataUrl(meta.favicon, 128 * 1024, 2500) : Promise.resolve(''),
      ]);

      return {
        ok: true,
        kind: 'webpage',
        url: finalUrl,
        host,
        status: res.status,
        title: meta.title || host || finalUrl,
        description: meta.description || '',
        excerpt: meta.excerpt || '',
        frameable,
        ogImage: ogData || meta.ogImage || '',
        favicon: favData || meta.favicon || '',
        raw: text,
      };
    } catch (e) {
      const host = (() => {
        try {
          return new URL(text).hostname;
        } catch {
          return '';
        }
      })();
      return {
        ok: true,
        kind: local.kind,
        mediaType: local.mediaType,
        url: text,
        previewUrl: text,
        host,
        title: host || text,
        filename: local.filename || '',
        frameable: false,
        fetchError: errText(e),
        raw: text,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async function openTabUrl({ url }) {
    const u = String(url || '').trim();
    if (!/^https?:\/\//i.test(u)) return { ok: false, msg: '仅支持打开 http/https 网页链接' };
    try {
      await api.tabs.create({ url: u, active: true });
      return { ok: true };
    } catch (e) {
      return { ok: false, msg: `打开网页失败：${errText(e)}` };
    }
  }

  async function downloadUrl({ url, filename }) {
    const u = String(url || '').trim();
    if (!u || !/^(?:https?:\/\/|data:(?:image|video|audio)\/)/i.test(u)) {
      return { ok: false, msg: '不支持下载该链接' };
    }
    if (!api.downloads || !api.downloads.download) {
      return { ok: false, msg: '浏览器未授予下载权限（请重新加载扩展）' };
    }
    let dlUrl = u;
    let revokeUrl = '';
    if (isFirefox && /^data:/i.test(u)) {
      try {
        const blob = await (await fetch(u)).blob();
        dlUrl = URL.createObjectURL(blob);
        revokeUrl = dlUrl;
      } catch (e) {
        return { ok: false, msg: `准备下载数据失败：${errText(e)}` };
      }
    }
    const cleanName = QU ? QU.sanitizeFilename(filename || '') : '';
    const opts = { url: dlUrl, saveAs: true };
    if (cleanName) opts.filename = cleanName;
    try {
      const id = await api.downloads.download(opts);
      return { ok: true, downloadId: id, filename: cleanName };
    } catch (e) {
      const msg = errText(e);
      const cancelled = /cancel/i.test(msg);
      return { ok: false, cancelled, msg: cancelled ? '已取消选择下载路径' : `下载失败：${msg}` };
    } finally {
      if (revokeUrl) setTimeout(() => URL.revokeObjectURL(revokeUrl), 30000);
    }
  }

  /* ---------------- 路由 ---------------- */

  const handlers = {
    'pan:status': () => panStatus(),
    'pan:login': (_m, sender) => loginWindow(sender && sender.tab),
    'pan:logout': () => logoutPan(),
    'pan:dirs': (m) => bridge('myDirs', { dir: m.dir }),
    'pan:mkdir': (m) => bridge('mkdir', { path: m.path }),
    'share:list': (m) => bridge('shareList', { surl: m.surl, pwd: m.pwd, dir: m.dir }, 60000),
    'share:probe': (m) => bridge('probe', { surl: m.surl, pwd: m.pwd }, 60000),
    'share:save': (m) => bridge('transfer', { surl: m.surl, pwd: m.pwd, fsids: m.fsids, dirPath: m.dirPath }, 90000),
    'transfer:link': (m) => bridge('transfer', { link: m.link, pwd: m.pwd, dirPath: m.dirPath }, 90000),
    'qr:inspect': (m) => inspectQrUrl(m.text),
    'qr:openTab': (m) => openTabUrl(m),
    'qr:download': (m) => downloadUrl(m),
    'pan:reveal': async (m) => {
      if (m.path) {
        await api.tabs.create({
          url: `https://pan.baidu.com/disk/main#/index?category=all&path=${encodeURIComponent(m.path)}`,
          active: true,
        });
      }
      return { ok: true };
    },
    'shot:request': async (m, sender) => requestShot(m.mode, sender && sender.tab),
    'ui:reinject': async (m, sender) => {
      const tabId = (sender && sender.tab && sender.tab.id) || m.tabId;
      if (tabId == null) return { ok: false, msg: '找不到标签页' };
      const ok = await injectInto(tabId);
      return { ok: true, injected: ok };
    },
    'ui:diag': async () => {
      const opts = await getOptions();
      return {
        ok: true,
        hotkeyShot: opts.hotkeyShot,
        hotkeyShotTransfer: opts.hotkeyShotTransfer,
        browserShortcuts: await shortcuts(),
        platform: isFirefox ? 'firefox' : 'chromium',
      };
    },
    'ui:shortcuts': () => shortcuts(),
    'ui:openShortcuts': () => openShortcutsPage(),
    'ui:options': () => openOptions(),
    'ui:optionsData': async () => {
      const opts = await getOptions();
      return { ...opts, ...(await shortcuts()) };
    },
    'ui:saveOptions': async (m) => {
      const patch = {};
      if (typeof m.hotkeyShot === 'string') patch.hotkeyShot = m.hotkeyShot;
      if (typeof m.hotkeyShotTransfer === 'string') patch.hotkeyShotTransfer = m.hotkeyShotTransfer;
      if (typeof m.dirPath === 'string') patch.dirPath = m.dirPath;
      if (typeof m.alwaysAskPwd === 'boolean') patch.alwaysAskPwd = m.alwaysAskPwd;
      await A.setOptions(patch);
      return { ok: true };
    },
  };

  // Firefox：直接返回 Promise；Chromium：sendResponse + return true
  api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    const fn = msg && handlers[msg.type];
    if (!fn) return false;
    const run = Promise.resolve()
      .then(() => fn(msg, sender))
      .then((data) => ({ ok: true, data: data || {} }))
      .catch((e) => ({ ok: false, error: errText(e) }));

    if (isFirefox) return run;
    run.then(sendResponse);
    return true;
  });

  /* ---------------- 浏览器级快捷键 ---------------- */

  api.commands.onCommand.addListener(async (command) => {
    const mode = command === 'shot-qr-transfer' ? 'transfer' : 'auto';
    if (command !== 'shot-qr' && command !== 'shot-qr-transfer') return;
    const r = await requestShot(mode).catch((e) => ({ ok: false, error: errText(e) }));
    if (!r.ok) {
      const tab = await activeTab();
      if (tab && tab.id != null) toTab(tab.id, { type: 'ui:notify', text: r.error || '截图失败' });
    }
  });

  if (api.action && api.action.onClicked) {
    api.action.onClicked.addListener(async (tab) => {
      if (!tab || tab.id == null) return;
      const r = await toTab(tab.id, { type: 'ui:toggle' });
      if (!r || r.ok === false) {
        await injectInto(tab.id);
        await sleep(250);
        await toTab(tab.id, { type: 'ui:toggle' });
      }
    });
  }
})();
