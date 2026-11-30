'use strict';
/**
 * 内容脚本入口：悬浮球/面板（首页 + 文件/路径次级页）+ 自定义热键 + 截图识码编排
 * 依赖（按 manifest 顺序加载）：jsQR、api.js、hotkeys.js、share-parse.js、qr-utils.js、qr-decoder.js、overlay.js、popover.js
 */
(function (g) {
  if (g.__PANQR_UI__) return;

  const A = g.__PANQR_API__;
  const HK = g.__PANQR_HOTKEYS__;
  const OV = g.__PANQR_OVERLAY__;
  const PO = g.__PANQR_POPOVER__;
  const SP = g.PanShareParse;
  const TH = g.__PANQR_THEMES__;

  const HOST_ID = '__panqr_ui_host__';
  const INJECTED_AT = new Date();
  let root = null;
  let themeStyleEl = null;
  let panel = null;
  let fab = null;
  let opened = false;
  let inSubpage = false;
  let opts = { ...A.DEFAULTS };
  let toastTimer = null;
  let lastKeySeen = '';
  let pageLinks = [];
  let tickerSeed = Math.floor(Math.random() * 100);
  let lastAuth = { state: 'checking', username: '' };

  const $ = (s) => root && root.querySelector(s);

  const CSS = `
  :host { all: initial; }
  * { box-sizing: border-box; }
  .wrap { position: fixed; right: 14px; bottom: 14px; z-index: 2147483645;
    font: 12.5px/1.5 -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; color: #1b1f24; }
  .fab { display: flex; align-items: center; gap: 6px; padding: 8px 13px; border-radius: 999px; border: none;
    cursor: pointer; background: linear-gradient(135deg,#2b6cff,#1a4fd8); color: #fff; font-size: 12.5px;
    font-weight: 600; box-shadow: 0 6px 18px rgba(26,79,216,.35); }
  .fab:hover { filter: brightness(1.07); }
  .fab.hide { display: none; }
  .panel { display: none; width: 326px; background: #fff; border-radius: 12px; overflow: hidden;
    box-shadow: 0 16px 40px rgba(15,23,42,.26); border: 1px solid rgba(15,23,42,.08); }
  .panel.open { display: block; }
  .main-view.hide { display: none; }
  .sub-view { display: none; }
  .sub-view.show { display: block; }
  .hd { display: flex; align-items: center; justify-content: space-between; padding: 9px 11px;
    background: linear-gradient(135deg,#2b6cff,#1a4fd8); color: #fff; }
  .hd b { font-size: 12.5px; font-weight: 600; }
  .hd-r { display: flex; align-items: center; gap: 8px; }
  .hd .setbtn, .hd .themebtn { background: rgba(255,255,255,.16); border: 1px solid rgba(255,255,255,.26); color: #fff;
    font-size: 11px; padding: 2px 7px; border-radius: 6px; cursor: pointer; white-space: nowrap; }
  .hd .setbtn:hover, .hd .themebtn:hover { background: rgba(255,255,255,.28); }
  .hd .x { background: transparent; border: none; color: rgba(255,255,255,.9); font-size: 15px; cursor: pointer; line-height: 1; }
  .theme-banner { display: none; width: 100%; overflow: hidden; line-height: 0; }
  .theme-banner.show { display: block; }
  .theme-banner img { width: 100%; height: 156px; object-fit: cover; object-position: center top; display: block; }
  .theme-banner.compact img { height: 108px; object-position: center center; }
  .theme-ticker { display: none; padding: 5px 10px; font-size: 10.5px; line-height: 1.4; word-break: break-word; }
  .theme-ticker.show { display: block; }
  .bd { padding: 10px 11px 11px; }
  .status { display: flex; align-items: center; gap: 6px; font-size: 11.5px; color: #475569; margin-bottom: 9px; }
  .status .stxt { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .dot { width: 7px; height: 7px; border-radius: 50%; background: #cbd5e1; flex: none; }
  .dot.on { background: #16a34a; } .dot.warn { background: #f59e0b; }
  .btns { display: flex; gap: 7px; }
  button.act { flex: 1; padding: 7px 9px; font-size: 12px; font-weight: 600; border-radius: 8px;
    border: 1px solid transparent; cursor: pointer; }
  button.act.hide { display: none; }
  button.primary { background: #2b6cff; color: #fff; }
  button.primary:disabled { background: #b9c8e8; cursor: default; }
  button.ghost { background: #f1f5f9; color: #334155; border-color: #e2e8f0; }
  button.ghost:hover { background: #e9eef5; }
  .row { margin-bottom: 7px; }
  .row label { display: block; font-size: 10.5px; color: #64748b; margin-bottom: 2px; }
  input[type=text], select.sel-link { width: 100%; padding: 6px 8px; font-size: 12px; border: 1px solid #d7dde5;
    border-radius: 7px; outline: none; background: #fbfcfe; color: #1b1f24; }
  input[type=text]:focus, select.sel-link:focus { border-color: #2b6cff; background: #fff; }
  .link-picker { display: none; margin-bottom: 8px; padding: 6px 8px; background: #f8fbff;
    border: 1px solid #dbe7ff; border-radius: 8px; }
  .link-picker.show { display: block; }
  .link-picker .lp-hd { font-size: 11px; color: #1d4ed8; font-weight: 600; margin-bottom: 4px; }
  .hint { font-size: 10.5px; color: #94a3b8; margin: 6px 0 9px; }
  .hint .link, .link { color: #2b6cff; cursor: pointer; text-decoration: underline; }
  .diag { display: flex; justify-content: space-between; align-items: center; gap: 6px;
    font-size: 10.5px; color: #94a3b8; margin: -2px 0 9px; padding-bottom: 7px; border-bottom: 1px dashed #eef2f7; }
  .log { margin-top: 8px; font-size: 11px; color: #475569; background: #f8fafc; border-radius: 7px;
    padding: 7px 8px; max-height: 110px; overflow: auto; display: none; white-space: pre-wrap; word-break: break-all; }
  .log.show { display: block; }
  .err { color: #dc2626; } .ok { color: #15803d; }
  .toast { position: fixed; right: 14px; bottom: 64px; z-index: 2147483647; max-width: 300px;
    background: rgba(15,23,42,.94); color: #f1f5f9; font-size: 12px; padding: 8px 11px; border-radius: 8px;
    display: none; }
  .toast.on { display: block; }
  `;

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  function send(type, payload) {
    return A.bg(type, payload);
  }

  function setStatus(text, kind) {
    const st = $('.stxt');
    if (st) st.textContent = text;
    const d = $('.dot');
    if (d) d.className = 'dot' + (kind ? ' ' + kind : '');
  }

  function setLoginBtnVisible(show) {
    const btn = $('.login');
    if (btn) btn.classList.toggle('hide', !show);
  }

  function log(html, isErr) {
    const el = $('.log');
    if (!el) return;
    el.classList.add('show');
    el.innerHTML = `<span class="${isErr ? 'err' : ''}">${html}</span>`;
  }

  function clearLog() {
    const el = $('.log');
    if (!el) return;
    el.classList.remove('show');
    el.innerHTML = '';
  }

  function toast(t) {
    const el = $('.toast');
    if (!el) return;
    el.textContent = t;
    el.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('on'), 3600);
  }

  function renderHotkeys() {
    const el = $('.hint');
    if (!el) return;
    const a = escapeHtml(opts.hotkeyShot || '未设置');
    const b = escapeHtml(opts.hotkeyShotTransfer || '未设置');
    el.innerHTML = `截图识码 <b>${a}</b> · 直接转存 <b>${b}</b> · <span class="link" data-act="options">改快捷键</span>`;
    const link = el.querySelector('[data-act=options]');
    if (link) link.addEventListener('click', () => send('ui:options'));
  }

  function exitSubpage() {
    if (!inSubpage) return;
    inSubpage = false;
    if (PO && PO.isEmbeddedOpen && PO.isEmbeddedOpen()) PO.close(true);
    const mv = $('.main-view');
    const sv = $('.sub-view');
    if (mv) mv.classList.remove('hide');
    if (sv) {
      sv.classList.remove('show');
      sv.innerHTML = '';
    }
    if (opened) refreshStatus(false);
  }

  function enterSubpage(surl, pwd, rawLink) {
    const mv = $('.main-view');
    const sv = $('.sub-view');
    if (!mv || !sv || !PO || !PO.openInPanel) return;
    inSubpage = true;
    clearLog();
    mv.classList.add('hide');
    sv.classList.add('show');
    PO.openInPanel({
      mountEl: sv,
      surl,
      pwd,
      text: rawLink,
      mode: 'auto',
      onBack: () => exitSubpage(),
      onClose: () => toggle(false),
    });
  }

  function build() {
    const host = document.createElement('div');
    host.id = HOST_ID;
    document.documentElement.appendChild(host);
    root = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = CSS;
    root.appendChild(style);
    themeStyleEl = document.createElement('style');
    themeStyleEl.className = 'theme-style';
    root.appendChild(themeStyleEl);

    const wrap = document.createElement('div');
    wrap.className = 'wrap';
    wrap.innerHTML = `
      <div class="panel">
        <div class="main-view">
          <div class="hd">
            <b class="hd-title">网盘扫码转存</b>
            <span class="hd-r">
              <button class="themebtn" title="一键切换美术风格（可在设置页自定义）">🎨</button>
              <button class="setbtn" data-act="options" title="打开设置（主题自定义 / 快捷键 / 账号退出 / 默认目录）">设置</button>
              <button class="x">×</button>
            </span>
          </div>
          <div class="theme-banner"></div>
          <div class="theme-ticker"></div>
          <div class="bd">
            <div class="status"><span class="dot"></span><span class="stxt">检查登录状态…</span></div>
            <div class="btns">
              <button class="act primary shot">截图识码</button>
              <button class="act ghost login hide">登录百度网盘</button>
            </div>
            <div class="hint"></div>
            <div class="diag"><span class="diagtxt">页面脚本已就绪</span><span class="link" data-act="reinject">热键没反应？修复本页</span></div>
            <div class="row"><label>分享链接</label><input type="text" class="in-link" placeholder="https://pan.baidu.com/s/1xxxxxx?pwd=abcd" /></div>
            <div class="link-picker">
              <div class="lp-hd"></div>
              <select class="sel-link"></select>
            </div>
            <div class="row"><label>提取码（链接里已带可留空）</label><input type="text" class="in-pwd" maxlength="8" placeholder="4 位提取码" /></div>
            <div class="btns">
              <button class="act primary go">获取文件</button>
              <button class="act ghost grab">获取本页度盘链接</button>
            </div>
            <div class="log"></div>
          </div>
        </div>
        <div class="sub-view"></div>
      </div>
      <button class="fab">📥 网盘转存</button>
      <div class="toast"></div>`;
    root.appendChild(wrap);
    panel = $('.panel');
    fab = $('.fab');

    fab.addEventListener('click', () => toggle(true));
    $('.x').addEventListener('click', () => toggle(false));
    $('.setbtn').addEventListener('click', () => send('ui:options'));
    $('.themebtn').addEventListener('click', cycleTheme);
    $('.shot').addEventListener('click', () => startShot('auto'));
    $('.login').addEventListener('click', doLogin);
    $('.go').addEventListener('click', openLinkFiles);
    $('.grab').addEventListener('click', () => grabLink(false));

    const sel = $('.sel-link');
    if (sel) {
      sel.addEventListener('change', () => {
        const idx = Number(sel.value);
        const item = pageLinks[idx];
        if (!item) return;
        applyPickedLink(item);
      });
    }

    const onEnterOpen = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        openLinkFiles();
      }
    };
    if ($('.in-link')) $('.in-link').addEventListener('keydown', onEnterOpen);
    if ($('.in-pwd')) $('.in-pwd').addEventListener('keydown', onEnterOpen);

    const reinj = root.querySelector('[data-act=reinject]');
    if (reinj) {
      reinj.addEventListener('click', async () => {
        const r = await send('ui:reinject');
        toast(r.ok ? '已重新注入，试一下热键' : `修复失败：${r.error || ''}`);
      });
    }
    renderHotkeys();
    renderDiag();
    applyTheme();
  }

  function currentThemeMeta() {
    if (!TH) return null;
    return TH.getThemeMeta(opts.theme, opts.customTheme, A.assetUrl, tickerSeed);
  }

  function renderAuthText() {
    const meta = currentThemeMeta();
    if (lastAuth.state === 'on') {
      setStatus(meta ? meta.statusOn(lastAuth.username) : `已登录${lastAuth.username ? '：' + lastAuth.username : ''}`, 'on');
    } else if (lastAuth.state === 'off') {
      setStatus(meta ? meta.statusOff : '未登录百度网盘', 'warn');
    } else if (lastAuth.state === 'err') {
      setStatus(meta ? meta.statusErr : '网盘后台页连接失败', 'warn');
    }
  }

  function applyTheme() {
    if (!TH || !root) return;
    const meta = currentThemeMeta();
    if (themeStyleEl) {
      themeStyleEl.textContent = TH.buildSurfaceCss(meta.id, opts.customTheme);
    }
    const titleEl = $('.hd-title');
    if (titleEl) titleEl.textContent = meta.title;
    const tBtn = $('.themebtn');
    if (tBtn) {
      tBtn.textContent = `🎨 ${meta.shortName}`;
      tBtn.title = `当前风格：${meta.displayName}（点击一键切换，设置页可自定义）`;
    }
    if (fab) {
      if (meta.fabImg) {
        fab.innerHTML = `<img class="fab-ico" src="${escapeHtml(meta.fabImg)}" alt="" /><span>${escapeHtml(meta.fabText)}</span>`;
      } else {
        fab.textContent = meta.fabText;
      }
    }
    const banner = $('.theme-banner');
    if (banner) {
      if (meta.bannerImg) {
        banner.classList.add('show');
        banner.classList.toggle('compact', meta.id === 'JIA_HAO');
        banner.innerHTML = `<img src="${escapeHtml(meta.bannerImg)}" alt="" />`;
      } else {
        banner.classList.remove('show', 'compact');
        banner.innerHTML = '';
      }
    }
    const ticker = $('.theme-ticker');
    if (ticker) {
      if (meta.ticker) {
        ticker.classList.add('show');
        ticker.textContent = meta.ticker;
      } else {
        ticker.classList.remove('show');
        ticker.textContent = '';
      }
    }
    if ($('.shot')) $('.shot').textContent = meta.btnShot;
    if ($('.login')) $('.login').textContent = meta.btnLogin;
    if ($('.go')) $('.go').textContent = meta.btnFetch;
    if ($('.grab')) $('.grab').textContent = meta.btnGrab;
    renderAuthText();
  }

  async function cycleTheme() {
    if (!TH) return;
    const next = TH.nextThemeId(opts.theme);
    tickerSeed += 1;
    opts.theme = next;
    applyTheme();
    await A.setOptions({ theme: next });
    const meta = currentThemeMeta();
    if (meta) toast(`已切换风格：${meta.displayName}`);
  }

  function renderDiag() {
    const el = $('.diagtxt');
    if (!el) return;
    const t = INJECTED_AT.toTimeString().slice(0, 8);
    const hk = opts.hotkeyShot ? opts.hotkeyShot : '未设置';
    let ver = '';
    try {
      ver = (A.api.runtime.getManifest && A.api.runtime.getManifest().version) || '';
    } catch {
      ver = '';
    }
    el.textContent = `${ver ? 'v' + ver + ' · ' : ''}${t} 就绪 · 热键 ${hk}${lastKeySeen ? ' · 最近按键 ' + lastKeySeen : ''}`;
  }

  async function refreshOptions() {
    opts = await A.getOptions();
    renderHotkeys();
    renderDiag();
    applyTheme();
  }

  async function refreshStatus(verbose) {
    const r = await send('pan:status');
    const d = (r && r.data) || {};
    if (r.ok && d.loggedIn) {
      lastAuth = { state: 'on', username: d.username || '' };
      renderAuthText();
      setLoginBtnVisible(false);
      return true;
    }
    if (!r.ok) {
      lastAuth = { state: 'err', username: '' };
      renderAuthText();
      setLoginBtnVisible(true);
      if (verbose) log(escapeHtml(r.error || ''), true);
      return false;
    }
    lastAuth = { state: 'off', username: '' };
    renderAuthText();
    setLoginBtnVisible(true);
    return false;
  }

  function toggle(next) {
    opened = typeof next === 'boolean' ? next : !opened;
    if (!panel) return;
    if (!opened) exitSubpage();
    panel.classList.toggle('open', opened);
    if (fab) fab.classList.toggle('hide', opened);
    if (opened) {
      tickerSeed += 1;
      refreshOptions();
      refreshStatus(false);
      const link = $('.in-link');
      if (link && !link.value && opts.lastLink) link.value = opts.lastLink;
    }
  }

  async function doLogin() {
    const r = await send('pan:login');
    const d = (r && r.data) || {};
    if (d.loggedIn) {
      setStatus('已登录（扫码成功）', 'on');
      setLoginBtnVisible(false);
      log('<span class="ok">登录成功</span>');
      toast('登录成功');
    } else {
      log(`登录未完成：${escapeHtml(d.msg || r.error || '')}`, true);
      toast('登录未完成');
    }
    refreshStatus(false);
  }

  function applyPickedLink(item) {
    const linkEl = $('.in-link');
    const pwdEl = $('.in-pwd');
    if (linkEl) linkEl.value = item.url || '';
    if (pwdEl) pwdEl.value = item.pwd || '';
  }

  function renderLinkPicker(list) {
    const box = $('.link-picker');
    const hd = $('.lp-hd');
    const sel = $('.sel-link');
    if (!box || !hd || !sel) return;
    if (!list || list.length <= 1) {
      box.classList.remove('show');
      sel.innerHTML = '';
      return;
    }
    box.classList.add('show');
    hd.textContent = `本页共发现 ${list.length} 个度盘链接，请选择：`;
    sel.innerHTML = list
      .map((it, idx) => {
        const shortSurl = it.surl.length > 14 ? `${it.surl.slice(0, 14)}…` : it.surl;
        const mainText = it.label && !/^https?:\/\//i.test(it.label) ? `${it.label} (${shortSurl})` : shortSurl;
        const pwdTag = it.pwd ? ` · 码:${it.pwd}` : '';
        return `<option value="${idx}">${escapeHtml(`${idx + 1}. ${mainText}${pwdTag}`)}</option>`;
      })
      .join('');
    sel.value = '0';
  }

  function grabLink(silent) {
    const entries = [];
    entries.push({ url: location.href, label: document.title || '' });

    const selText = window.getSelection ? String(window.getSelection()) : '';
    if (selText) entries.push({ text: selText, label: '选中内容' });

    document
      .querySelectorAll(
        'a[href*="pan.baidu.com/s/"], a[href*="yun.baidu.com/s/"], a[href*="pan.baidu.com/share/init"], a[href*="yun.baidu.com/share/init"], a[href*="pan.baidu.com/wap/init"]'
      )
      .forEach((a, i) => {
        if (i >= 400) return;
        const label = (a.textContent || a.title || '').replace(/\s+/g, ' ').trim();
        const near = (a.parentElement && a.parentElement.textContent ? a.parentElement.textContent : '').slice(0, 180);
        entries.push({ url: a.href, text: near, label });
      });

    // 兜底扫页面纯文本里的度盘链接（如帖子/评论里直接贴出的「链接: ... 提取码: ...」）
    try {
      const bodyText = (document.body && document.body.innerText) || '';
      if (bodyText && /pan\.baidu\.com|yun\.baidu\.com/i.test(bodyText)) {
        entries.push({ text: bodyText.slice(0, 200000) });
      }
    } catch {
      /* ignore */
    }

    const list = SP && SP.extractShareLinks ? SP.extractShareLinks(entries) : [];
    pageLinks = list;

    if (!list.length) {
      renderLinkPicker([]);
      if (!silent) log('本页没有找到百度网盘分享链接，请手动粘贴。', true);
      return;
    }

    applyPickedLink(list[0]);
    renderLinkPicker(list);

    if (!silent) {
      if (list.length === 1) {
        log(`已获取本页度盘链接${list[0].pwd ? `（含提取码 ${escapeHtml(list[0].pwd)}）` : ''}，点「获取文件」进入目录。`);
      } else {
        log(`已发现 ${list.length} 个度盘链接，可在上方选择栏切换后点「获取文件」。`);
      }
    }
  }

  async function openLinkFiles() {
    const link = (($('.in-link') || {}).value || '').trim();
    const pwd = (($('.in-pwd') || {}).value || '').trim();
    if (!link) return log('请先填写或获取百度网盘分享链接。', true);
    const parsed = SP ? SP.parseShare(link) : { surl: '', pwd: '' };
    if (!parsed.surl) return log('这个链接看起来不是百度网盘分享链接。', true);

    await A.setOptions({ lastLink: link });
    enterSubpage(parsed.surl, pwd || parsed.pwd, link);
  }

  /* ---------------- 截图 -> 解码 -> 小窗 ---------------- */

  async function startShot(mode) {
    if (OV && OV.isOpen && OV.isOpen()) return;
    // 若面板正开着，截屏前先收起，避免面板本身挡住网页里的二维码
    if (opened) {
      toggle(false);
      await new Promise((r) => setTimeout(r, 60));
    }
    const r = await send('shot:request', { mode: mode || 'auto' });
    const innerErr = r && r.data && r.data.ok === false ? r.data.error : '';
    if (!r.ok || innerErr) {
      const msg = innerErr || r.error || '截图失败';
      toast(msg);
      log(`截图失败：${escapeHtml(msg)}`, true);
    }
  }

  function onShot(msg) {
    if (!OV) return;
    OV.open(msg.dataUrl, async (res) => {
      if (!res || res.cancelled) return;
      const text = String(res.text || '').trim();
      const parsed = SP ? SP.parseShare(text, { strictUrl: true }) : { surl: '', pwd: '' };
      const anchor = res.rect;

      if (parsed.surl) {
        PO.open({ anchor, surl: parsed.surl, pwd: parsed.pwd, mode: msg.mode || 'auto', text });
        return;
      }
      const isLoginQr = /wappass\.baidu\.com\/wp\/|qrlogin|passport\.baidu\.com\/v2\/api\/qrcode/i.test(text);
      if (isLoginQr) {
        PO.open({
          anchor,
          kind: 'message',
          title: '这是百度登录二维码',
          message:
            '登录二维码只能由百度官方页面完成（它的扫码通道绑定了页面自己的签名会话，第三方接不上）。\n点下面按钮会在独立小窗里打开官方登录，扫完自动关闭并回到这里。',
          showLogin: true,
          copyText: text,
        });
        return;
      }
      PO.open({ anchor, kind: 'qr', text, mode: msg.mode || 'auto' });
    });
  }

  /* ---------------- 自定义热键 ---------------- */

  function typingInField(e) {
    const t = (e.composedPath && e.composedPath()[0]) || e.target;
    if (!t) return false;
    const tag = (t.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
    if (t.isContentEditable) return true;
    return false;
  }

  function onKeyDown(e) {
    if (typingInField(e)) return;
    if (OV && OV.isOpen && OV.isOpen()) return;
    if (PO && PO.isViewerOpen && PO.isViewerOpen()) return;
    if (e.repeat || e.isComposing) return;

    // 面板开着时记录最近一次按键，方便用户自查"按键到底有没有到页面"
    if (opened && !inSubpage) {
      const seen = HK.fromEvent(e);
      if (seen) {
        lastKeySeen = seen;
        renderDiag();
      }
    }

    if (opts.hotkeyShot && HK.match(e, opts.hotkeyShot)) {
      e.preventDefault();
      e.stopPropagation();
      startShot('auto');
      return;
    }
    if (opts.hotkeyShotTransfer && HK.match(e, opts.hotkeyShotTransfer)) {
      e.preventDefault();
      e.stopPropagation();
      startShot('transfer');
    }
  }

  function installHotkeys() {
    window.addEventListener('keydown', onKeyDown, true);
    try {
      A.api.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local') return;
        if (changes.hotkeyShot || changes.hotkeyShotTransfer || changes.dirPath || changes.recentDirs || changes.theme || changes.customTheme) {
          refreshOptions();
        }
        if (changes.authUpdatedAt && opened) refreshStatus(false);
      });
    } catch {
      /* ignore */
    }
  }

  /* ---------------- 启动 ---------------- */

  function init() {
    if (!document.documentElement) {
      document.addEventListener('DOMContentLoaded', init, { once: true });
      return;
    }
    try {
      build();
    } catch (e) {
      console.error('[panqr] build failed', e);
    }
    refreshOptions();
    installHotkeys();

    A.api.runtime.onMessage.addListener((msg, _s, sendResponse) => {
      if (!msg) return false;
      if (msg.type === 'ui:shot') {
        onShot(msg);
        sendResponse({ ok: true });
        return false;
      }
      if (msg.type === 'ui:toggle') {
        toggle();
        sendResponse({ ok: true, open: opened });
        return false;
      }
      if (msg.type === 'ui:notify') {
        toast(msg.text || '');
        sendResponse({ ok: true });
        return false;
      }
      return false;
    });

    // 放到最后：只有真正装好监听/UI 才标记，这样"修复本页"重新注入时还有救
    g.__PANQR_UI__ = true;
  }

  init();
})(typeof globalThis !== 'undefined' ? globalThis : this);
