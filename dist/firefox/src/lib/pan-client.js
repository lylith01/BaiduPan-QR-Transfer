'use strict';
/**
 * 后台静默百度网盘客户端（无需打开任何 pan.baidu.com 标签页）
 * 原理：在扩展后台（Service Worker / Event Page）通过 cookies API 读取百度网盘 Cookie，
 * 配合 declarativeNetRequest 会话规则（仅作用于 tabIds: [-1] 的后台自身请求）注入
 * Cookie / Referer / Origin 请求头，全程零标签页静默完成状态检查、提取码校验、列目录与转存。
 */
(function (g) {
  if (g.__PANQR_CLIENT__) return;

  const { api } = g.__PANQR_API__;
  const {
    parseShare,
    extractYunData,
    extractShareJson,
    isInvalidShareHtml,
    reField,
    normalizeDir,
    surlVariants,
    canonicalPathSurl,
    normalizeSekey,
    stripScriptsAndStyles,
    buildFsidListJson,
  } = g.PanShareParse;

  const PAN = 'https://pan.baidu.com';
  const PAN_REFERER = 'https://pan.baidu.com/disk/main';
  const APP_ID = '250528';
  const enc = encodeURIComponent;
  const TIMEOUT = 25000;
  const META_CACHE_TTL = 5 * 60 * 1000;
  const META_CACHE_MAX = 30;
  const DNR_RULE_PAN = 25051;
  const DNR_RULE_YUN = 25052;

  const metaCache = new Map();
  let bdclndMemory = '';
  let suppressBdclnd = false;
  let reqQueue = Promise.resolve();

  function absUrl(u) {
    return /^https?:/i.test(u) ? u : new URL(u, PAN).toString();
  }

  /** 读取当前浏览器内适用于指定百度网盘 URL 的全部 Cookie，合并内存态 BDCLND */
  async function buildCookieHeader(targetUrl) {
    const map = new Map();
    if (api.cookies && api.cookies.getAll) {
      try {
        const list = await api.cookies.getAll({ url: targetUrl });
        for (const c of list || []) {
          if (!c || !c.name) continue;
          if (c.name === 'BDCLND' && suppressBdclnd) continue;
          // 同名 cookie 保留首个（getAll 默认按路径更长优先排序）
          if (!map.has(c.name)) map.set(c.name, c.value || '');
        }
      } catch {
        /* ignore */
      }
    }
    if (!suppressBdclnd && bdclndMemory) {
      map.set('BDCLND', bdclndMemory);
    }
    if (suppressBdclnd) {
      map.delete('BDCLND');
    }
    const pairs = [];
    for (const [k, v] of map.entries()) {
      pairs.push(`${k}=${v}`);
    }
    return pairs.join('; ');
  }

  function hasDnr() {
    return !!(api.declarativeNetRequest && api.declarativeNetRequest.updateSessionRules);
  }

  async function applyDnrHeaders(cookieStr, refererUrl) {
    if (!hasDnr()) return false;
    const requestHeaders = [
      { header: 'Referer', operation: 'set', value: refererUrl || PAN_REFERER },
      { header: 'Origin', operation: 'set', value: PAN },
    ];
    if (cookieStr) {
      requestHeaders.push({ header: 'Cookie', operation: 'set', value: cookieStr });
    } else {
      requestHeaders.push({ header: 'Cookie', operation: 'remove' });
    }
    const resourceTypes = ['xmlhttprequest', 'other'];
    await api.declarativeNetRequest.updateSessionRules({
      removeRuleIds: [DNR_RULE_PAN, DNR_RULE_YUN],
      addRules: [
        {
          id: DNR_RULE_PAN,
          priority: 10,
          action: { type: 'modifyHeaders', requestHeaders },
          condition: { urlFilter: '||pan.baidu.com/', tabIds: [-1], resourceTypes },
        },
        {
          id: DNR_RULE_YUN,
          priority: 10,
          action: { type: 'modifyHeaders', requestHeaders },
          condition: { urlFilter: '||yun.baidu.com/', tabIds: [-1], resourceTypes },
        },
      ],
    });
    return true;
  }

  /** 串行化网盘后台请求，确保每次请求的动态 Cookie / BDCLND 会话头互不干扰 */
  function enqueue(fn) {
    const next = reqQueue.then(fn, fn);
    reqQueue = next.catch(() => {});
    return next;
  }

  async function req(url, { method = 'GET', body = null, form = false, timeout = TIMEOUT, referer = '' } = {}) {
    const fullUrl = absUrl(url);
    return enqueue(async () => {
      const cookieHeader = await buildCookieHeader(fullUrl);
      const dnrActive = await applyDnrHeaders(cookieHeader, referer || PAN_REFERER).catch(() => false);

      const headers = {
        Accept: 'application/json, text/plain, */*',
        'X-Requested-With': 'XMLHttpRequest',
      };
      if (form) headers['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8';

      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeout);
      try {
        const res = await fetch(fullUrl, {
          method,
          body,
          headers,
          // DNR 已精确注入 Cookie，使用 omit 可避免浏览器跨站凭据策略干扰
          credentials: dnrActive ? 'omit' : 'include',
          cache: 'no-store',
          redirect: 'follow',
          signal: ctrl.signal,
        });
        const text = await res.text();
        let json = null;
        try {
          json = JSON.parse(text);
        } catch {
          json = null;
        }
        return { json, text, finalUrl: res.url || fullUrl, status: res.status };
      } finally {
        clearTimeout(timer);
      }
    });
  }

  const ERRNO_TEXT = {
    0: '成功',
    2: '参数错误',
    4: '目标目录不存在',
    '-6': '登录态或 sekey 失效，请重新登录',
    '-7': '文件名或路径不合法',
    12: '部分文件已存在',
    '-9': '提取码错误',
    '-12': '提取码不能为空或已失效',
    '-62': '操作过于频繁，稍后再试',
    '-33': '一次转存的文件过多',
    '-34': '网盘空间不足',
    105: '分享链接已失效',
    111: '当前账号无权限（可能是违规文件或需要会员）',
    115: '该分享不支持当前操作',
    120: '转存数量超过限制',
    121: '分享文件数量过多，无法转存',
    200025: '提取码校验已失效，请重新输入提取码',
    '-8': '同名目录已存在',
  };

  function errnoText(j, fallback) {
    if (!j) return fallback || '接口返回非 JSON（可能被风控拦截，稍后再试）';
    const known = ERRNO_TEXT[j.errno];
    if (known) return known;
    return `操作失败（errno=${j.errno}${j.show_msg ? '：' + j.show_msg : ''}）`;
  }

  /* ---------------- Cookie: BDCLND 管理 ---------------- */

  async function saveBdclnd(rawRandsk) {
    const val = String(rawRandsk || '').trim();
    suppressBdclnd = false;
    bdclndMemory = val;
    if (val && api.cookies && api.cookies.set) {
      try {
        await api.cookies.set({
          url: 'https://pan.baidu.com/',
          domain: 'pan.baidu.com',
          path: '/',
          name: 'BDCLND',
          value: val,
        });
      } catch {
        /* ignore */
      }
    }
  }

  async function clearBdclnd() {
    bdclndMemory = '';
    suppressBdclnd = true;
    if (api.cookies && api.cookies.getAll && api.cookies.remove) {
      try {
        const list = await api.cookies.getAll({ name: 'BDCLND' });
        for (const c of list || []) {
          const host = String(c.domain || '').replace(/^\./, '');
          if (!host || !/baidu\.com$/i.test(host)) continue;
          const url = `${c.secure ? 'https' : 'http'}://${host}${c.path || '/'}`;
          const details = { url, name: 'BDCLND' };
          if (c.storeId) details.storeId = c.storeId;
          await api.cookies.remove(details).catch(() => {});
        }
      } catch {
        /* ignore */
      }
    }
  }

  /* ---------------- 登录态 ---------------- */

  async function getBdstoken() {
    const r = await req(
      `${PAN}/api/gettemplatevariable?clienttype=0&app_id=${APP_ID}&web=1&fields=${enc('["bdstoken"]')}&t=${Date.now()}`
    );
    if (r.json && r.json.errno === 0 && r.json.result) return r.json.result.bdstoken || '';
    return '';
  }

  async function status() {
    const out = { ok: true, loggedIn: false, uk: 0, bdstoken: '', username: '' };
    const r = await req(`${PAN}/api/loginStatus?clienttype=0&app_id=${APP_ID}&web=1&t=${Date.now()}`);
    if (r.json && r.json.errno === 0) {
      out.uk = Number(r.json.uk || 0);
      out.bdstoken = r.json.bdstoken || '';
      out.username = (r.json.myhome && r.json.myhome.username) || r.json.username || '';
      out.loggedIn = out.uk > 0 || r.json.isLogin === true;
    }
    if (!out.bdstoken) out.bdstoken = await getBdstoken();
    if (!out.loggedIn && out.bdstoken) out.loggedIn = true;
    return out;
  }

  /* ---------------- 分享：解析 / 校验 / 列表 ---------------- */

  function metaCacheKey(surl, pwd) {
    return `${canonicalPathSurl(surl)}|${String(pwd || '').trim()}`;
  }

  function getCachedMeta(surl, pwd) {
    const key = metaCacheKey(surl, pwd);
    const hit = metaCache.get(key);
    if (!hit) return null;
    if (Date.now() - hit.at > META_CACHE_TTL) {
      metaCache.delete(key);
      return null;
    }
    return hit.meta;
  }

  function setCachedMeta(surl, pwd, meta) {
    const key = metaCacheKey(surl, pwd);
    if (metaCache.size >= META_CACHE_MAX) {
      const oldest = metaCache.keys().next().value;
      if (oldest !== undefined) metaCache.delete(oldest);
    }
    metaCache.set(key, { at: Date.now(), meta });
  }

  function dropCachedMeta(surl, pwd) {
    metaCache.delete(metaCacheKey(surl, pwd));
  }

  async function verifyOne(surl, pwd) {
    const r = await req(
      `${PAN}/share/verify?surl=${enc(surl)}&t=${Date.now()}&channel=chunlei&web=1&app_id=${APP_ID}&clienttype=0`,
      {
        method: 'POST',
        form: true,
        body: `pwd=${enc(pwd)}&vcode=&vcode_str=`,
        referer: `${PAN}/share/init?surl=${enc(surl)}`,
      }
    );
    return r.json || {};
  }

  /** 逐个 surl 变体试校验；命中成功或明确的提取码错误(-9/-12)/限流(-62)立即返回，避免被后续前导1变体的 105 覆盖 */
  async function verifyPwd(surl, pwd) {
    let last = null;
    for (const s of surlVariants(surl)) {
      const j = await verifyOne(s, pwd);
      if (j.errno === 0 || j.errno === 12) {
        if (j.randsk) await saveBdclnd(j.randsk);
        return j;
      }
      if (j.errno === -9 || j.errno === -12 || j.errno === -62) return j;
      last = j;
    }
    return last || { errno: -1 };
  }

  function findJsonBlob(html, anchor) {
    const at = html.indexOf(anchor);
    if (at < 0) return null;
    const opens = [];
    for (let i = at; i >= 0 && opens.length < 80; i -= 1) if (html[i] === '{') opens.push(i);
    for (const start of opens) {
      let depth = 0;
      let inStr = false;
      let q = '';
      let esc = false;
      for (let k = start; k < html.length; k += 1) {
        const c = html[k];
        if (inStr) {
          if (esc) esc = false;
          else if (c === '\\') esc = true;
          else if (c === q) inStr = false;
          continue;
        }
        if (c === '"' || c === "'") {
          inStr = true;
          q = c;
          continue;
        }
        if (c === '{') depth += 1;
        else if (c === '}') {
          depth -= 1;
          if (depth === 0) {
            try {
              const o = JSON.parse(html.slice(start, k + 1));
              if (o && (o.share_uk || o.shareid)) return o;
            } catch {
              /* try outer */
            }
            break;
          }
        }
      }
    }
    return null;
  }

  function extractShareData(html) {
    const blob =
      (extractShareJson && extractShareJson(html)) ||
      findJsonBlob(html, '"share_uk":') ||
      findJsonBlob(html, '"shareid":') ||
      extractYunData(html);
    const obj = blob || {};
    const shareid = String(obj.shareid || reField(html, 'shareid') || '');
    const shareUk = String(
      obj.share_uk || obj.shareUk || reField(html, 'share_uk') || obj.uk || reField(html, 'uk') || ''
    );
    let sekey = String(obj.sekey || obj.currentSekey || obj.seckey || '');
    if (!sekey) {
      const m = html.match(/currentSekey\s*=\s*['"]([^'"]{4,})['"]/);
      if (m) sekey = m[1];
    }
    const fileList = Array.isArray(obj.file_list) ? obj.file_list : [];
    const isPublic = obj.public === undefined || obj.public === null ? null : Number(obj.public);
    const firstFileName = fileList.length && fileList[0] ? fileList[0].server_filename || '' : '';
    return {
      shareid,
      shareUk,
      sekey: normalizeSekey(sekey),
      fileList,
      isPublic: Number.isNaN(isPublic) ? null : isPublic,
      isdir: obj.isdir === 1 || obj.isdir === true,
      title: obj.title || obj.server_filename || firstFileName || '',
    };
  }

  function isInvalidResponse(res, parsedData) {
    if (!res) return true;
    const data = parsedData || extractShareData(res.text || '');
    if (isInvalidShareHtml) {
      return isInvalidShareHtml(res.text || '', res.finalUrl || '', res.status, data);
    }
    if (res.status >= 400) return true;
    if (/\/share\/error/i.test(res.finalUrl || '')) return true;
    return false;
  }

  function isInitResponse(res) {
    if (!res) return false;
    const html = res.text || '';
    const visible = stripScriptsAndStyles(html);
    const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '';
    return (
      /\/share\/init|\/wap\/init/i.test(res.finalUrl || '') ||
      /请输入提取码|输入提取码/.test(visible) ||
      /请输入提取码/.test(title)
    );
  }

  async function fetchSharePage(surl, pwd, timeout) {
    const pathSurl = canonicalPathSurl(surl);
    const primary = [];
    if (pwd) {
      primary.push(`/s/${pathSurl}`);
      primary.push(`/s/${pathSurl}?pwd=${enc(pwd)}`);
    } else {
      primary.push(`/s/${pathSurl}`);
    }

    let last = null;
    let sawInit = null;
    for (const u of primary) {
      const r = await req(u, { timeout: timeout || TIMEOUT });
      last = r;
      if (isInitResponse(r)) {
        sawInit = r;
        if (!pwd) return r;
        continue;
      }
      const d = extractShareData(r.text || '');
      if (!isInvalidResponse(r, d) && (d.fileList.length > 0 || d.isdir === true)) {
        return r;
      }
    }

    if (!sawInit && surl && surl !== pathSurl && isInvalidResponse(last)) {
      const fallbacks = pwd ? [`/s/${surl}`, `/s/${surl}?pwd=${enc(pwd)}`] : [`/s/${surl}`];
      for (const u of fallbacks) {
        const r = await req(u, { timeout: timeout || TIMEOUT });
        last = r;
        if (isInitResponse(r)) {
          sawInit = r;
          if (!pwd) return r;
          continue;
        }
        if (!isInvalidResponse(r)) return r;
      }
    }

    return sawInit || last;
  }

  async function shareMeta(surl, pwd, opts) {
    const pwdStr = String(pwd || '').trim();
    if (opts && opts.useCache) {
      const cached = getCachedMeta(surl, pwdStr);
      if (cached) return cached;
    }

    let randsk = '';
    let verifyErr = null;
    if (pwdStr) {
      suppressBdclnd = false;
      const v = await verifyPwd(surl, pwdStr);
      if (v.errno === 0 || v.errno === 12) {
        randsk = normalizeSekey(v.randsk || '');
      } else if (v.errno === -9 || v.errno === -12) {
        return { errno: -9, needPwd: true, msg: '提取码错误，请重新输入' };
      } else if (v.errno === -62) {
        return { errno: -62, msg: '操作过于频繁，稍后再试' };
      } else {
        verifyErr = v;
        await clearBdclnd();
      }
    } else {
      await clearBdclnd();
    }

    const page = await fetchSharePage(surl, pwdStr && !verifyErr ? pwdStr : '');
    const html = (page && page.text) || '';
    const visible = stripScriptsAndStyles(html);
    const pageTitle = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '';
    const data = extractShareData(html);
    const invalidText = isInvalidResponse(page, data);
    const stillInit =
      /\/share\/init|\/wap\/init/i.test((page && page.finalUrl) || '') ||
      /请输入提取码|输入提取码/.test(visible) ||
      /请输入提取码/.test(pageTitle);

    if (invalidText) return { errno: 105, msg: '分享链接已失效' };

    const hasContent = data.fileList.length > 0 || data.isdir === true;
    if (stillInit || !hasContent) {
      return {
        errno: -9,
        needPwd: true,
        msg: verifyErr || pwdStr ? '提取码错误，请重新输入' : '该链接需要提取码',
      };
    }
    if (verifyErr) {
      return { errno: -9, needPwd: true, msg: '提取码错误，请重新输入' };
    }
    if (!data.shareid || !data.shareUk) {
      return { errno: 105, msg: '无法解析分享信息（链接可能已失效）' };
    }
    if (!data.sekey && randsk) data.sekey = randsk;

    if (!pwdStr && data.isPublic === 0 && !data.sekey) {
      return { errno: -9, needPwd: true, msg: '该链接需要提取码' };
    }

    const out = { errno: 0, ...data, pwd: pwdStr };
    setCachedMeta(surl, pwdStr, out);
    return out;
  }

  function mapItems(list, dir) {
    return (list || []).map((it) => {
      const path = String(it.path || `${dir === '/' ? '' : dir}/${it.server_filename}`);
      return {
        fs_id: String(it.fs_id),
        name: String(it.server_filename || ''),
        isdir: it.isdir === 1 || it.isdir === '1' || it.isdir === true,
        size: Number(it.size || 0),
        path,
      };
    });
  }

  async function probe({ surl, pwd }) {
    const meta = await shareMeta(surl, pwd || '', { useCache: false });
    if (meta.errno !== 0) return { ok: false, ...meta };
    const st = await status();
    return {
      ok: true,
      needPwd: false,
      title: meta.title || '',
      shareid: meta.shareid,
      shareUk: meta.shareUk,
      rootIsDir:
        meta.isdir ||
        (meta.fileList.length === 1 && mapItems(meta.fileList, '/')[0] && mapItems(meta.fileList, '/')[0].isdir),
      count: meta.fileList.length,
      canSave: !!st.loggedIn,
    };
  }

  async function shareList({ surl, pwd, dir }) {
    const pwdStr = String(pwd || '').trim();
    const meta = await shareMeta(surl, pwdStr, { useCache: true });
    if (meta.errno !== 0) return { ok: false, ...meta };

    const targetDir = dir || '/';
    const st = await status();

    if (targetDir === '/' && meta.fileList.length) {
      return {
        ok: true,
        shareid: meta.shareid,
        shareUk: meta.shareUk,
        sekey: meta.sekey,
        title: meta.title,
        dir: '/',
        parent: null,
        isRoot: true,
        fromPage: true,
        canSave: !!st.loggedIn,
        items: mapItems(meta.fileList, '/'),
      };
    }

    suppressBdclnd = false;
    const bdstokenParam = st.bdstoken ? `&bdstoken=${enc(st.bdstoken)}` : '';
    const r = await req(
      `${PAN}/share/list?uk=${meta.shareUk}&shareid=${meta.shareid}&order=other&desc=1&showempty=0` +
        `&web=1&page=1&num=1000&dir=${enc(targetDir)}&root=${targetDir === '/' ? 1 : 0}&t=${Date.now()}` +
        `&channel=chunlei&app_id=${APP_ID}${bdstokenParam}&clienttype=0` +
        `&sekey=${enc(meta.sekey || '')}`,
      { referer: `${PAN}/s/${canonicalPathSurl(surl)}` }
    );
    if (!r.json || r.json.errno !== 0) {
      const errno = r.json ? r.json.errno : -1;
      if (!st.loggedIn || errno === -6) {
        return {
          ok: false,
          needLogin: true,
          errno,
          msg: '浏览分享里的子目录需要先登录百度网盘',
        };
      }
      if (errno === -9 || errno === 200025) {
        dropCachedMeta(surl, pwdStr);
        return {
          ok: false,
          needPwd: true,
          errno,
          msg: '提取码校验已失效，请重新输入提取码',
        };
      }
      return { ok: false, errno, msg: errnoText(r.json, '读取分享目录失败') };
    }
    const parent = targetDir === '/' ? null : targetDir.replace(/\/[^/]+$/, '') || '/';
    return {
      ok: true,
      shareid: meta.shareid,
      shareUk: meta.shareUk,
      sekey: meta.sekey,
      title: meta.title,
      dir: targetDir,
      parent,
      isRoot: targetDir === '/',
      canSave: !!st.loggedIn,
      items: mapItems(r.json.list, targetDir),
    };
  }

  async function myDirs({ dir }) {
    const target = normalizeDir(dir || '/');
    const st = await status();
    if (!st.loggedIn) return { ok: false, needLogin: true, msg: '未登录' };
    const r = await req(
      `${PAN}/api/list?order=name&desc=0&showempty=0&web=1&page=1&num=1000&dir=${enc(target)}` +
        `&channel=chunlei&app_id=${APP_ID}&bdstoken=${enc(st.bdstoken)}&clienttype=0&_=${Date.now()}`
    );
    if (!r.json || r.json.errno !== 0) {
      return { ok: false, errno: r.json ? r.json.errno : -1, msg: errnoText(r.json, '读取目录失败') };
    }
    const dirs = mapItems(r.json.list, target).filter((i) => i.isdir);
    return {
      ok: true,
      dir: target,
      parent: target === '/' ? null : target.replace(/\/[^/]+$/, '') || '/',
      dirs,
    };
  }

  async function dirExists(path, bdstoken) {
    const target = normalizeDir(path || '/', '/');
    if (target === '/') return true;
    const r = await req(
      `${PAN}/api/list?order=name&desc=0&showempty=0&web=1&page=1&num=1&dir=${enc(target)}` +
        `&channel=chunlei&app_id=${APP_ID}&bdstoken=${enc(bdstoken || '')}&clienttype=0&_=${Date.now()}`
    );
    return !!(r.json && r.json.errno === 0);
  }

  async function mkdir({ path }) {
    const target = normalizeDir(path || '/', '/');
    if (target === '/') return { ok: true, path: '/' };
    const st = await status();
    if (!st.loggedIn) return { ok: false, needLogin: true, msg: '未登录' };
    const r = await req(
      `${PAN}/api/create?a=commit&channel=chunlei&web=1&app_id=${APP_ID}` +
        `&bdstoken=${enc(st.bdstoken)}&clienttype=0&t=${Date.now()}`,
      { method: 'POST', form: true, body: `path=${enc(target)}&isdir=1&rtype=0&block_list=${enc('[]')}&async=1` }
    );
    const errno = r.json ? r.json.errno : -1;
    if (errno === 0 || errno === -8 || errno === 12) return { ok: true, path: target };
    return { ok: false, errno, msg: errnoText(r.json, '新建目录失败') };
  }

  async function transfer(p) {
    const fromLink = p.surl ? { surl: p.surl, pwd: '' } : parseShare(p.link || '');
    const surl = fromLink.surl;
    if (!surl) return { ok: false, msg: '未识别到分享链接' };

    const pwd = String(p.pwd || fromLink.pwd || '').trim();
    const meta = await shareMeta(surl, pwd, { useCache: true });
    if (meta.errno !== 0) return { ok: false, needPwd: !!meta.needPwd, errno: meta.errno, msg: meta.msg };

    const st = await status();
    if (!st.loggedIn) return { ok: false, needLogin: true, msg: '未登录百度网盘' };

    let fsids = (p.fsids || []).map(String).filter(Boolean);
    if (!fsids.length && meta.fileList.length) {
      fsids = meta.fileList.map((i) => String(i.fs_id)).filter(Boolean);
    }
    if (!fsids.length) {
      const listing = await shareList({ surl, pwd, dir: '/' });
      if (!listing.ok) {
        return {
          ok: false,
          needLogin: !!listing.needLogin,
          needPwd: !!listing.needPwd,
          msg: listing.msg || '读取文件列表失败',
        };
      }
      fsids = listing.items.map((i) => i.fs_id);
    }
    if (!fsids.length) return { ok: false, msg: '没有可保存的文件' };

    const target = normalizeDir(p.dirPath || '/', '/');
    if (target !== '/') {
      const exists = await dirExists(target, st.bdstoken).catch(() => false);
      if (!exists) await mkdir({ path: target }).catch(() => null);
    }

    suppressBdclnd = false;
    const body = `fsidlist=${enc(buildFsidListJson(fsids))}&path=${enc(target)}`;
    const r = await req(
      `${PAN}/share/transfer?shareid=${meta.shareid}&from=${meta.shareUk}` +
        `&sekey=${enc(meta.sekey || '')}&ondup=newcopy&async=1&channel=chunlei&web=1` +
        `&app_id=${APP_ID}&bdstoken=${enc(st.bdstoken)}&clienttype=0&t=${Date.now()}`,
      {
        method: 'POST',
        form: true,
        body,
        referer: `${PAN}/s/${canonicalPathSurl(surl)}`,
      }
    );
    const j = r.json;
    if (j && (j.errno === 0 || j.errno === 12)) {
      const saved = (j.extra && Array.isArray(j.extra.list) ? j.extra.list : [])
        .map((x) => x.to || x.path || '')
        .filter(Boolean);
      return { ok: true, partial: j.errno === 12, count: fsids.length, target, files: saved };
    }
    if (j && j.errno === -6) {
      dropCachedMeta(surl, pwd);
      return { ok: false, needLogin: true, errno: -6, msg: errnoText(j) };
    }
    if (j && (j.errno === -9 || j.errno === 200025)) {
      dropCachedMeta(surl, pwd);
      return { ok: false, needPwd: true, errno: j.errno, msg: errnoText(j, '提取码校验已失效，请重新输入提取码') };
    }
    return { ok: false, errno: j ? j.errno : undefined, msg: errnoText(j, '转存失败') };
  }

  async function logout() {
    metaCache.clear();
    await clearBdclnd();
    try {
      await req(`${PAN}/api/logout`, { timeout: 8000 });
    } catch {
      /* ignore */
    }
    return { ok: true };
  }

  g.__PANQR_CLIENT__ = {
    status,
    logout,
    probe,
    shareList,
    myDirs,
    mkdir,
    transfer,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
