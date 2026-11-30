/**
 * 跨浏览器 API 适配（Chrome / Edge / Firefox）
 * - Firefox 用 browser.*（原生 Promise），Chromium 用 chrome.*（MV3 也返回 Promise）
 * - 内容脚本/后台/设置页共用同一份
 */
(function (g) {
  'use strict';

  const isFirefox = !!(g.browser && g.browser.runtime && g.browser.runtime.id);
  const api = isFirefox ? g.browser : g.chrome;

  const DEFAULTS = {
    // 默认避开 Alt+Shift（中文输入法常抢占）与 Ctrl+Space（输入法）
    hotkeyShot: 'Ctrl+Alt+Z',
    hotkeyShotTransfer: 'Ctrl+Alt+X',
    dirPath: '/',
    recentDirs: [],
    dirDefaultMigrated: false,
    // UI 主题：DEFAULT | JIA_HAO | AI_CHAN_WAIFUS | CUSTOM
    theme: 'DEFAULT',
    customTheme: null,
    // 开了以后：即使二维码里带了提取码，也先弹提取码确认框
    alwaysAskPwd: false,
    rememberLink: true,
    lastLink: '',
  };

  const MAX_RECENT_DIRS = 8;

  function normalizeDirPath(p) {
    let dir = String(p || '').trim();
    if (!dir) dir = '/';
    if (!dir.startsWith('/')) dir = '/' + dir;
    dir = dir.replace(/\/{2,}/g, '/');
    if (dir.length > 1) dir = dir.replace(/\/+$/, '');
    return dir;
  }

  function normalizeRecentList(list) {
    if (g.PanShareParse && g.PanShareParse.normalizeRecentDirs) {
      return g.PanShareParse.normalizeRecentDirs(list);
    }
    if (!Array.isArray(list)) return [];
    const map = new Map();
    for (const item of list) {
      const rawPath = typeof item === 'string' ? item : item && item.path;
      if (!rawPath || !String(rawPath).trim()) continue;
      const path = normalizeDirPath(rawPath);
      const count = Math.max(1, Number((item && item.count) || 1) || 1);
      const lastUsed = Number((item && item.lastUsed) || 0) || 0;
      const prev = map.get(path);
      if (!prev) map.set(path, { path, count, lastUsed });
      else {
        prev.count += count;
        prev.lastUsed = Math.max(prev.lastUsed, lastUsed);
      }
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count || b.lastUsed - a.lastUsed);
  }

  function errText(e) {
    return String((e && e.message) || e || '未知错误');
  }

  async function getOptions() {
    try {
      const v = await api.storage.local.get(Object.keys(DEFAULTS));
      const merged = { ...DEFAULTS, ...v };
      // 兼容升级：旧版本默认路径为 /来自网页，首次读取时自动迁回网盘根目录 /
      if (!merged.dirDefaultMigrated) {
        const patch = { dirDefaultMigrated: true };
        if (merged.dirPath === '/来自网页') {
          merged.dirPath = '/';
          patch.dirPath = '/';
        }
        api.storage.local.set(patch).catch(() => {});
        merged.dirDefaultMigrated = true;
      }
      merged.dirPath = normalizeDirPath(merged.dirPath);
      merged.recentDirs = normalizeRecentList(merged.recentDirs);
      return merged;
    } catch {
      return { ...DEFAULTS };
    }
  }

  async function setOptions(patch) {
    try {
      const next = { ...(patch || {}) };
      if (typeof next.dirPath === 'string') {
        next.dirPath = normalizeDirPath(next.dirPath);
        next.dirDefaultMigrated = true;
      }
      await api.storage.local.set(next);
      return true;
    } catch {
      return false;
    }
  }

  async function recordRecentDir(targetPath) {
    try {
      const opts = await getOptions();
      const path = normalizeDirPath(targetPath);
      const now = Date.now();
      const list =
        g.PanShareParse && g.PanShareParse.updateRecentDirs
          ? g.PanShareParse.updateRecentDirs(opts.recentDirs, path, now, MAX_RECENT_DIRS)
          : (() => {
              const cur = normalizeRecentList(opts.recentDirs);
              const hit = cur.find((x) => x.path === path);
              if (hit) {
                hit.count += 1;
                hit.lastUsed = now;
              } else {
                cur.push({ path, count: 1, lastUsed: now });
              }
              cur.sort((a, b) => b.count - a.count || b.lastUsed - a.lastUsed);
              return cur.slice(0, MAX_RECENT_DIRS);
            })();
      await api.storage.local.set({ recentDirs: list });
      return list;
    } catch {
      return [];
    }
  }

  async function removeRecentDir(targetPath) {
    try {
      const opts = await getOptions();
      const path = normalizeDirPath(targetPath);
      const list = normalizeRecentList(opts.recentDirs).filter((x) => x.path !== path);
      await api.storage.local.set({ recentDirs: list });
      return list;
    } catch {
      return [];
    }
  }

  async function clearRecentDirs() {
    try {
      await api.storage.local.set({ recentDirs: [] });
      return [];
    } catch {
      return [];
    }
  }

  /** 内容脚本/设置页 -> 后台；失败统一返回 {ok:false,error} */
  async function bg(type, payload) {
    const msg = { type, ...(payload || {}) };
    try {
      const res = await api.runtime.sendMessage(msg);
      if (!res) return { ok: false, error: '后台无响应' };
      return res;
    } catch (e) {
      return { ok: false, error: errText(e) };
    }
  }

  /** 后台 -> 标签页 */
  async function toTab(tabId, msg) {
    try {
      const res = await api.tabs.sendMessage(tabId, msg);
      return res || { ok: true };
    } catch (e) {
      return { ok: false, error: errText(e) };
    }
  }

  async function activeTab() {
    try {
      const tabs = await api.tabs.query({ active: true, lastFocusedWindow: true });
      return (tabs && tabs[0]) || null;
    } catch {
      return null;
    }
  }

  /** 截图：返回 dataURL 或抛错 */
  async function capture(tab) {
    if (!tab || tab.windowId == null) throw new Error('找不到当前标签页');
    if (!/^https?:/i.test(tab.url || '')) {
      throw new Error('这个页面不支持截图（浏览器内部页面 / 扩展商店）');
    }
    return api.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
  }

  function assetUrl(rel) {
    try {
      return api && api.runtime && api.runtime.getURL ? api.runtime.getURL(rel) : rel;
    } catch {
      return rel;
    }
  }

  g.__PANQR_API__ = {
    api,
    isFirefox,
    DEFAULTS,
    normalizeDirPath,
    assetUrl,
    getOptions,
    setOptions,
    recordRecentDir,
    removeRecentDir,
    clearRecentDirs,
    bg,
    toTab,
    activeTab,
    capture,
    errText,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
