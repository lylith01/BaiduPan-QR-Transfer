'use strict';
/**
 * pan.baidu.com 页面内的桥：所有网盘接口都在这里用「页面同源 fetch」执行。
 * 原因：BDUSS / STOKEN / BDCLND 是 SameSite=Lax，扩展 SW 直接请求会被浏览器扣掉 cookie。
 */
(function () {
  if (globalThis.__PANQR_BRIDGE__) return;
  globalThis.__PANQR_BRIDGE__ = true;

  const { api, isFirefox } = globalThis.__PANQR_API__;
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
  } = globalThis.PanShareParse;

  const PAN = 'https://pan.baidu.com';
  const APP_ID = '250528';
  const enc = encodeURIComponent;
  const TIMEOUT = 25000;
  const META_CACHE_TTL = 5 * 60 * 1000;
  const META_CACHE_MAX = 30;
  const metaCache = new Map();

  function absUrl(u) {
    return /^https?:/i.test(u) ? u : new URL(u, PAN).toString();
  }

  async function req(url, { method = 'GET', body = null, form = false, timeout = TIMEOUT } = {}) {
    const headers = { Accept: 'application/json, text/plain, */*', 'X-Requested-With': 'XMLHttpRequest' };
    if (form) headers['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8';
    const res = await fetch(absUrl(url), {
      method,
      body,
      headers,
      credentials: 'include',
      cache: 'no-store',
      redirect: 'follow',
      signal: AbortSignal.timeout(timeout),
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { json, text, finalUrl: res.url, status: res.status };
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

  /** 无提取码探测前清理旧 BDCLND，避免历史 cookie 跳过提取码校验并导致 sekey 为空 */
  function clearBdclnd() {
    const suffixes = [
      'path=/',
      'path=/; domain=pan.baidu.com',
      'path=/; domain=.baidu.com',
      'path=/; domain=yun.baidu.com',
    ];
    for (const suf of suffixes) {
      try {
        document.cookie = `BDCLND=; Max-Age=0; ${suf}`;
      } catch {
        /* ignore */
      }
    }
  }

  async function verifyOne(surl, pwd) {
    const r = await req(
      `${PAN}/share/verify?surl=${enc(surl)}&t=${Date.now()}&channel=chunlei&web=1&app_id=${APP_ID}&clienttype=0`,
      { method: 'POST', form: true, body: `pwd=${enc(pwd)}&vcode=&vcode_str=` }
    );
    return r.json || {};
  }

  /** 逐个 surl 变体试校验；命中成功或明确的提取码错误(-9/-12)/限流(-62)立即返回，避免被后续前导1变体的 105 覆盖 */
  async function verifyPwd(surl, pwd) {
    let last = null;
    for (const s of surlVariants(surl)) {
      const j = await verifyOne(s, pwd);
      if (j.errno === 0 || j.errno === 12) return j;
      if (j.errno === -9 || j.errno === -12 || j.errno === -62) return j;
      last = j;
    }
    return last || { errno: -1 };
  }

  /** 从 "share_uk" 往前找能 JSON.parse 的外层对象（新版分享页的数据块） */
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
              /* 不是合法 JSON，试更外层 */
            }
            break;
          }
        }
      }
    }
    return null;
  }

  /** 兼容：locals.mset / 新版 JSON 数据块 → 老版 yunData(JSON) → 正则兜底 */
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

  /** 打开分享页：统一将 /s/ 规范化为前导 1；带提取码优先走 verify 写好的 BDCLND cookie */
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

    // 仅当规范化 /s/1xxx 返回 404/失效（非 init）且原 surl 与之不同时，兜底尝试原样 /s/${surl}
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

  /** 解析分享页，拿到 shareid/share_uk/sekey；失败给出可读原因 */
  async function shareMeta(surl, pwd, opts) {
    const pwdStr = String(pwd || '').trim();
    if (opts && opts.useCache) {
      const cached = getCachedMeta(surl, pwdStr);
      if (cached) return cached;
    }

    let randsk = '';
    let verifyErr = null;
    if (pwdStr) {
      const v = await verifyPwd(surl, pwdStr);
      if (v.errno === 0 || v.errno === 12) {
        randsk = normalizeSekey(v.randsk || '');
      } else if (v.errno === -9 || v.errno === -12) {
        return { errno: -9, needPwd: true, msg: '提取码错误，请重新输入' };
      } else if (v.errno === -62) {
        return { errno: -62, msg: '操作过于频繁，稍后再试' };
      } else {
        // 实测：提取码错误时 verify 也可能返回 105；先清理旧 BDCLND，再靠页面内容二次判定链接是否真实有效
        verifyErr = v;
        clearBdclnd();
      }
    } else {
      clearBdclnd();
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

    // 强判据：只有"拿到分享页且确实有内容"才算通过。
    // 实测未校验提取码的 init 页也有 shareid，但 file_list 恒为 0 且无 isdir。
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
    // 新版分享页不再内嵌 sekey，带提取码的分享用 verify 返回的 randsk 当 sekey
    if (!data.sekey && randsk) data.sekey = randsk;

    // 纵深防御：私有分享（public === 0）且无提取码/无 sekey 时强制要求输入提取码
    if (!pwdStr && data.isPublic === 0 && !data.sekey) {
      return { errno: -9, needPwd: true, msg: '该链接需要提取码' };
    }

    const out = { errno: 0, ...data, pwd: pwdStr };
    setCachedMeta(surl, pwdStr, out);
    return out;
  }

  /**
   * 只做"这条分享是什么、要不要提取码"的探测，不出列表。
   * 对应流程图里的「检查链接是否有效 → 是否需要手动输入提取码」两步。
   */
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
      rootIsDir: meta.isdir || (meta.fileList.length === 1 && mapItems(meta.fileList, '/')[0] && mapItems(meta.fileList, '/')[0].isdir),
      count: meta.fileList.length,
      canSave: !!st.loggedIn,
    };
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

  /** 列出分享里某个目录的内容 */
  async function shareList({ surl, pwd, dir }) {
    const pwdStr = String(pwd || '').trim();
    const meta = await shareMeta(surl, pwdStr, { useCache: true });
    if (meta.errno !== 0) return { ok: false, ...meta };

    const targetDir = dir || '/';
    const st = await status();

    // 根目录优先用分享页自带的 file_list：单文件分享 / 无 sekey 分享都能直接出列表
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

    const bdstokenParam = st.bdstoken ? `&bdstoken=${enc(st.bdstoken)}` : '';
    const r = await req(
      `${PAN}/share/list?uk=${meta.shareUk}&shareid=${meta.shareid}&order=other&desc=1&showempty=0` +
        `&web=1&page=1&num=1000&dir=${enc(targetDir)}&root=${targetDir === '/' ? 1 : 0}&t=${Date.now()}` +
        `&channel=chunlei&app_id=${APP_ID}${bdstokenParam}&clienttype=0` +
        `&sekey=${enc(meta.sekey || '')}`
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

  /* ---------------- 我的网盘目录 ---------------- */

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
    // rtype=0：若目录已存在则返回 errno=-8，避免百度网盘自动新建“目录名+时间戳”副本
    const r = await req(
      `${PAN}/api/create?a=commit&channel=chunlei&web=1&app_id=${APP_ID}` +
        `&bdstoken=${enc(st.bdstoken)}&clienttype=0&t=${Date.now()}`,
      { method: 'POST', form: true, body: `path=${enc(target)}&isdir=1&rtype=0&block_list=${enc('[]')}&async=1` }
    );
    const errno = r.json ? r.json.errno : -1;
    if (errno === 0 || errno === -8 || errno === 12) return { ok: true, path: target };
    return { ok: false, errno, msg: errnoText(r.json, '新建目录失败') };
  }

  /* ---------------- 转存 ---------------- */

  /**
   * @param {{surl?:string, link?:string, pwd?:string, fsids?:string[], dirPath?:string}} p
   */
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
      // 分享页自带列表（单文件分享）直接用它，不必再打接口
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

    const body = `fsidlist=${enc(buildFsidListJson(fsids))}&path=${enc(target)}`;
    const r = await req(
      `${PAN}/share/transfer?shareid=${meta.shareid}&from=${meta.shareUk}` +
        `&sekey=${enc(meta.sekey || '')}&ondup=newcopy&async=1&channel=chunlei&web=1` +
        `&app_id=${APP_ID}&bdstoken=${enc(st.bdstoken)}&clienttype=0&t=${Date.now()}`,
      { method: 'POST', form: true, body }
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
    clearBdclnd();
    try {
      await req(`${PAN}/api/logout`, { timeout: 8000 });
    } catch {
      /* ignore */
    }
    return { ok: true };
  }

  /* ---------------- 消息 ---------------- */

  const handlers = {
    ping: () => ({ ok: true, pong: true, href: location.href }),
    status: () => status(),
    logout: () => logout(),
    probe: (m) => probe(m),
    shareList: (m) => shareList(m),
    myDirs: (m) => myDirs(m),
    mkdir: (m) => mkdir(m),
    transfer: (m) => transfer(m),
  };

  api.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    const fn = msg && handlers[msg.type];
    if (!fn) return false;
    const run = Promise.resolve()
      .then(() => fn(msg))
      .then((data) => ({ ok: true, ...data }))
      .catch((e) => ({ ok: false, msg: String((e && e.message) || e) }));
    if (isFirefox) return run;
    run.then(sendResponse);
    return true;
  });
})();
