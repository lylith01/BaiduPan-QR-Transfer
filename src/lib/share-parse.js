/**
 * 分享链接 / yunData 解析（纯函数，无 chrome API 依赖）
 * 供 bridge.js 使用，同时可被 Node 直接加载做单元测试。
 */
(function (g) {
  'use strict';

  /** 从各种形式的网盘分享文本里取出 surl 与提取码 */
  function parseShare(raw, opts) {
    const s = String(raw || '').trim();
    if (!s) return { surl: '', pwd: '', raw: s };
    const strictUrl = !!(opts && opts.strictUrl);

    let surl = '';
    const baiduUrlRe = /https?:\/\/(?:pan|yun)\.baidu\.com\/(?:(?:p|wap)\/)?s\/([A-Za-z0-9_-]{4,})/i;
    const baiduInitRe = /https?:\/\/(?:pan|yun)\.baidu\.com\/(?:share|wap)\/init\?(?:[^#\s]*&)?surl=([A-Za-z0-9_-]{4,})/i;
    const hostlessBaiduRe = /(?:pan|yun)\.baidu\.com\/(?:(?:(?:p|wap)\/)?s\/([A-Za-z0-9_-]{4,})|(?:share|wap)\/init\?(?:[^#\s]*&)?surl=([A-Za-z0-9_-]{4,}))/i;

    const mUrl = s.match(baiduUrlRe);
    const mInit = s.match(baiduInitRe);
    const mHostless = s.match(hostlessBaiduRe);

    if (mUrl) surl = mUrl[1];
    else if (mInit) surl = mInit[1];
    else if (mHostless) surl = mHostless[1] || mHostless[2] || '';
    else if (!/https?:\/\//i.test(s) && !strictUrl) {
      const m1 = s.match(/\/s\/([A-Za-z0-9_-]{4,})/);
      const m2 = s.match(/[?&]surl=([A-Za-z0-9_-]{4,})/);
      if (m1) surl = m1[1];
      else if (m2) surl = m2[1];
      else if (/^[A-Za-z0-9_-]{4,}$/.test(s)) surl = s;
    }

    let pwd = '';
    if (surl) {
      const p1 = s.match(/[?&#](?:pwd|password|code)=([A-Za-z0-9]{4})(?:$|[^A-Za-z0-9])/i);
      const p2 = s.match(/(?:提取码|密码|访问码)\s*[:：]?\s*([A-Za-z0-9]{4})(?:$|[^A-Za-z0-9])/);
      if (p1) pwd = p1[1];
      else if (p2) pwd = p2[1];
    }

    return { surl, pwd, raw: s };
  }

  /** 从 start（必须是 '{'）开始找配对的 '}'，跳过字符串内容 */
  function findJsonEnd(text, start) {
    let depth = 0;
    let inStr = false;
    let quote = '';
    let esc = false;
    for (let i = start; i < text.length; i += 1) {
      const c = text[i];
      if (inStr) {
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === quote) inStr = false;
        continue;
      }
      if (c === '"' || c === "'") {
        inStr = true;
        quote = c;
        continue;
      }
      if (c === '{') depth += 1;
      else if (c === '}') {
        depth -= 1;
        if (depth === 0) return i;
      }
    }
    return -1;
  }

  /** 抓分享页里的 yunData / locals.mset（优先返回带 shareid/share_uk/file_list 的合法 JSON） */
  function extractYunData(html) {
    const src = String(html || '');
    const marker = /(?:(?:window\.)?yunData\s*(?:=|\.setData\s*\()|(?:window\.)?locals\.mset\s*\()\s*/g;
    let best = null;
    let m;
    while ((m = marker.exec(src)) !== null) {
      const start = m.index + m[0].length;
      if (src[start] !== '{') continue;
      const end = findJsonEnd(src, start);
      if (end < 0) continue;
      try {
        const obj = JSON.parse(src.slice(start, end + 1));
        if (!obj || typeof obj !== 'object') continue;
        if (Array.isArray(obj.file_list) && obj.file_list.length > 0 && (obj.shareid || obj.share_uk)) {
          return obj;
        }
        if (!best || ((obj.shareid || obj.share_uk) && !(best.shareid || best.share_uk))) {
          best = obj;
        }
      } catch {
        /* 候选不是合法 JSON，继续找下一个 */
      }
    }
    return best;
  }

  /**
   * 稳健提取分享页 JSON 数据块：
   * 1) 优先匹配 locals.mset({...}) / yunData = {...}；
   * 2) 兜底遍历所有 "share_uk": / "shareid": 键名（带冒号，避开插件配置数组里的 ["share_uk","shareid"]）。
   */
  function extractShareJson(html) {
    const src = String(html || '');
    const direct = extractYunData(src);
    if (direct && (direct.share_uk || direct.shareid)) {
      if (Array.isArray(direct.file_list) && direct.file_list.length > 0) return direct;
    }

    let best = direct && (direct.share_uk || direct.shareid) ? direct : null;
    const anchors = ['"share_uk":', '"shareid":'];
    for (const anchor of anchors) {
      let from = 0;
      let tries = 0;
      while ((from = src.indexOf(anchor, from)) >= 0 && tries < 20) {
        tries += 1;
        const opens = [];
        for (let i = from; i >= 0 && opens.length < 80; i -= 1) {
          if (src[i] === '{') opens.push(i);
        }
        for (const start of opens) {
          const end = findJsonEnd(src, start);
          if (end < from) continue;
          try {
            const o = JSON.parse(src.slice(start, end + 1));
            if (o && (o.share_uk || o.shareid)) {
              if (Array.isArray(o.file_list) && o.file_list.length > 0) return o;
              if (!best) best = o;
              break;
            }
          } catch {
            /* 试更外层 */
          }
        }
        from += anchor.length;
      }
    }
    return best;
  }

  /** 判断分享页是否真正失效（有效分享数据优先，过滤企业认证徽章等隐藏模板文案） */
  function isInvalidShareHtml(html, finalUrl, status, parsedData) {
    if (status && status >= 400) return true;
    if (/\/share\/error/i.test(String(finalUrl || ''))) return true;
    const raw = String(html || '');
    const title = (raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '';
    if (/链接不存在|已失效|你来晚了|分享已取消|分享已过期|链接已过期|页面不存在/.test(title)) return true;

    const hasValidData = !!(
      parsedData &&
      (parsedData.shareid || parsedData.shareUk) &&
      ((Array.isArray(parsedData.fileList) && parsedData.fileList.length > 0) || parsedData.isdir === true)
    );
    if (hasValidData) return false;

    // 过滤百度新版分享页自带的企业认证状态模板块（含静态“已失效”字样）
    const cleaned = stripScriptsAndStyles(raw).replace(
      /<div[^>]*class=["'][^"']*cert-user-share-bind-info[^"']*["'][^>]*>[\s\S]*?<\/div>/gi,
      ' '
    );
    return /链接不存在|已失效|你来晚了|分享已取消|分享的文件已经被取消|涉及侵权|分享已过期|链接已过期|已被删除|文件已删除/.test(
      cleaned + ' ' + title
    );
  }

  /** 正则兜底取字段 */
  function reField(html, name) {
    const re = new RegExp('"' + name + '"\\s*:\\s*"?([^",}\\]\\s]+)"?');
    const m = html.match(re);
    return m ? m[1] : '';
  }

  /** 规整目标目录：保证以 / 开头、无重复斜杠、无尾斜杠；默认网盘根目录 / */
  function normalizeDir(p, fallback) {
    let dir = String(p || '').trim();
    if (!dir) dir = fallback || '/';
    if (!dir.startsWith('/')) dir = '/' + dir;
    dir = dir.replace(/\/{2,}/g, '/');
    if (dir.length > 1) dir = dir.replace(/\/+$/, '');
    return dir;
  }

  /** 规整常用路径列表（兼容字符串数组或对象数组） */
  function normalizeRecentDirs(list) {
    if (!Array.isArray(list)) return [];
    const map = new Map();
    for (const item of list) {
      const rawPath = typeof item === 'string' ? item : item && item.path;
      if (!rawPath || !String(rawPath).trim()) continue;
      const path = normalizeDir(rawPath, '/');
      const count = Math.max(1, Number((item && item.count) || 1) || 1);
      const lastUsed = Number((item && item.lastUsed) || 0) || 0;
      const prev = map.get(path);
      if (!prev) {
        map.set(path, { path, count, lastUsed });
      } else {
        prev.count += count;
        prev.lastUsed = Math.max(prev.lastUsed, lastUsed);
      }
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count || b.lastUsed - a.lastUsed);
  }

  /** 记录一次保存路径：按使用频次降序、同频按最近使用时间降序，最多保留 maxCount 条 */
  function updateRecentDirs(list, targetPath, now, maxCount = 8) {
    const path = normalizeDir(targetPath, '/');
    const ts = typeof now === 'number' && !Number.isNaN(now) ? now : Date.now();
    const cur = normalizeRecentDirs(list);
    const hit = cur.find((x) => x.path === path);
    if (hit) {
      hit.count += 1;
      hit.lastUsed = ts;
    } else {
      cur.push({ path, count: 1, lastUsed: ts });
    }
    cur.sort((a, b) => b.count - a.count || b.lastUsed - a.lastUsed);
    return cur.slice(0, Math.max(1, maxCount));
  }

  /** 从常用路径列表中移除指定路径 */
  function removeFromRecentDirs(list, targetPath) {
    const path = normalizeDir(targetPath, '/');
    return normalizeRecentDirs(list).filter((x) => x.path !== path);
  }

  /**
   * 分享码有两种写法：路径里带前导 1（/s/1xxx），而 share/verify 的 surl 参数不带。
   * 返回去重后的候选列表，优先"去掉前导 1"的形式（实测带 1 会返回 errno 105）。
   */
  function surlVariants(surl) {
    const s = String(surl || '').trim();
    const out = [];
    const push = (v) => {
      if (v && !out.includes(v)) out.push(v);
    };
    if (!s) return out;
    if (/^1/.test(s)) {
      push(s.slice(1));
      push(s);
    } else {
      push(s);
      push('1' + s);
    }
    return out;
  }

  /** 确保 /s/ 路径形式的 surl 带前导 1 */
  function canonicalPathSurl(surl) {
    const s = String(surl || '').trim();
    if (!s) return '';
    return /^1/.test(s) ? s : '1' + s;
  }

  /** 将已百分号编码的 randsk/sekey 反编码一次，避免后续 encodeURIComponent 二次编码 */
  function normalizeSekey(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    if (/%[0-9A-Fa-f]{2}/.test(s)) {
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    }
    return s;
  }

  /** 移除 <script>/<style> 块，便于对页面可见文案做安全正则匹配 */
  function stripScriptsAndStyles(html) {
    return String(html || '')
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ');
  }

  /** 构造 fsidlist JSON 字符串，避免大整数 fs_id 经过 Number() 时丢失精度 */
  function buildFsidListJson(fsids) {
    const parts = (fsids || [])
      .map((id) => String(id || '').trim())
      .filter(Boolean)
      .map((id) => (/^\d+$/.test(id) ? id : JSON.stringify(id)));
    return '[' + parts.join(',') + ']';
  }

  /**
   * 从多段文本/链接条目里提取并去重所有百度网盘分享链接（支持附带邻近提取码与展示标签）
   * @param {Array<{url?:string, text?:string, label?:string}>} entries
   * @returns {Array<{url:string, surl:string, pwd:string, label:string}>}
   */
  function extractShareLinks(entries) {
    const urlRe = /https?:\/\/(?:pan|yun)\.baidu\.com\/(?:(?:p|wap)\/)?(?:s\/[A-Za-z0-9_-]{4,}|(?:share|wap)\/init\?[^\s"'<>]+)(?:[?#][^\s"'<>]*)?/gi;
    const pwdNearRe = /(?:提取码|密码|访问码|pwd|code)\s*[:：=]?\s*([A-Za-z0-9]{4})(?:$|[^A-Za-z0-9])/i;
    const map = new Map();

    const addCandidate = (rawUrl, extraText, label) => {
      const cleanUrl = String(rawUrl || '').trim().replace(/[),.;，。；！!》】\]]+$/, '');
      if (!cleanUrl) return;
      const parsed = parseShare(cleanUrl, { strictUrl: true });
      if (!parsed.surl) return;
      let pwd = parsed.pwd || '';
      if (!pwd && extraText) {
        const pm = String(extraText).match(pwdNearRe);
        if (pm) pwd = pm[1];
      }
      const key = canonicalPathSurl(parsed.surl);
      const cleanLabel = String(label || '').replace(/\s+/g, ' ').trim().slice(0, 48);
      const prev = map.get(key);
      if (!prev) {
        map.set(key, { url: cleanUrl, surl: parsed.surl, pwd, label: cleanLabel });
      } else {
        if (!prev.pwd && pwd) prev.pwd = pwd;
        if (!prev.label && cleanLabel) prev.label = cleanLabel;
        if (cleanUrl.length > prev.url.length && /pwd=/i.test(cleanUrl)) prev.url = cleanUrl;
      }
    };

    for (const item of entries || []) {
      if (!item) continue;
      if (item.url) addCandidate(item.url, item.text || '', item.label || '');
      if (item.text) {
        const txt = String(item.text);
        urlRe.lastIndex = 0;
        let m;
        while ((m = urlRe.exec(txt)) !== null) {
          const after = txt.slice(m.index + m[0].length, m.index + m[0].length + 48);
          addCandidate(m[0], after, item.label || '');
        }
      }
    }
    return Array.from(map.values());
  }

  /** 校验新建文件夹名称是否合法 */
  function validateFolderName(name) {
    const s = String(name || '').trim();
    if (!s) return { ok: false, msg: '请输入文件夹名称' };
    if (s === '.' || s === '..') return { ok: false, msg: '文件夹名不能为 . 或 ..' };
    if (/[\\/:*?"<>|]/.test(s)) return { ok: false, msg: '文件夹名不能包含 / \\ : * ? " < > |' };
    if (s.length > 100) return { ok: false, msg: '文件夹名过长（最多 100 字）' };
    return { ok: true, name: s };
  }

  const api = {
    parseShare,
    findJsonEnd,
    extractYunData,
    extractShareJson,
    isInvalidShareHtml,
    reField,
    normalizeDir,
    normalizeRecentDirs,
    updateRecentDirs,
    removeFromRecentDirs,
    surlVariants,
    canonicalPathSurl,
    normalizeSekey,
    stripScriptsAndStyles,
    buildFsidListJson,
    extractShareLinks,
    validateFolderName,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.PanShareParse = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
