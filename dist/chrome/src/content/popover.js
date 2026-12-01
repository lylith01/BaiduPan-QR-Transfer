'use strict';
/**
 * 页面内锚定小窗（贴二维码旁边显示）：链接校验 → 提取码 → 文件选择 → 保存路径 → 保存结果
 * 对外：__PANQR_POPOVER__.open({anchor, surl, pwd, mode}) / .close()
 */
(function (g) {
  const NS = (g.__PANQR_POPOVER__ = g.__PANQR_POPOVER__ || {});
  // 运行时再取，避免模块初始化时把引用固定住（也方便自测时替换）
  const bg = (type, payload) => g.__PANQR_API__.bg(type, payload);
  const { parseShare } = g.PanShareParse || {};

  let st = null;
  let openSeq = 0;
  let viewer = null;

  const CSS = `
  :host { all: initial; }
  * { box-sizing: border-box; }
  .card { position: fixed; z-index: 2147483647; width: 326px; background: #fff; color: #1b1f24;
    border-radius: 12px; border: 1px solid rgba(15,23,42,.1); box-shadow: 0 18px 44px rgba(15,23,42,.3);
    font: 12.5px/1.5 -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; overflow: hidden; }
  .card.embedded { position: static; width: 100%; border: none; border-radius: 0; box-shadow: none; }
  .hd { display: flex; align-items: center; justify-content: space-between; gap: 8px;
    padding: 9px 11px; background: linear-gradient(135deg,#2b6cff,#1a4fd8); color: #fff; }
  .hd-l { display: flex; align-items: center; gap: 6px; min-width: 0; }
  .hd-r { display: flex; align-items: center; gap: 5px; flex: none; }
  .hd b { font-size: 12.5px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .hd .backbtn { background: rgba(255,255,255,.18); border: 1px solid rgba(255,255,255,.28); color: #fff;
    border-radius: 6px; padding: 2px 7px; font-size: 11px; font-weight: 600; cursor: pointer; flex: none; }
  .hd .backbtn:hover { background: rgba(255,255,255,.28); }
  .hd .themebtn { background: rgba(255,255,255,.18); border: 1px solid rgba(255,255,255,.28); color: #fff;
    border-radius: 6px; padding: 2px 6px; font-size: 11px; font-weight: 600; cursor: pointer; flex: none; line-height: 1.3; }
  .hd .themebtn:hover { background: rgba(255,255,255,.3); }
  .hd .x { background: transparent; border: none; color: rgba(255,255,255,.9); font-size: 15px; cursor: pointer; line-height: 1; flex: none; }
  .pop-banner { width: 100%; overflow: hidden; line-height: 0; border-bottom: 1px solid rgba(15,23,42,.08); }
  .pop-banner img { width: 100%; height: 82px; object-fit: cover; object-position: center top; display: block; }
  .pop-banner.compact img { height: 58px; object-position: center center; }
  .bd { padding: 10px 11px 11px; max-height: 62vh; overflow: auto; }
  .crumbbar { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 6px; }
  .crumbbar .crumb { margin-bottom: 0; flex: 1; min-width: 0; }
  .list.dirlist { max-height: 186px; overflow: auto; }
  .curdir { display: flex; align-items: center; gap: 6px; padding: 6px 8px; margin-top: 8px;
    background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 7px; font-size: 11.5px; color: #475569; }
  .curdir b { color: #0f172a; font-weight: 600; word-break: break-all; }
  .notice { font-size: 11px; color: #b45309; background: #fffbeb; border: 1px solid #fde68a;
    border-radius: 7px; padding: 4px 8px; margin-bottom: 6px; }
  .row { display: flex; gap: 6px; align-items: center; margin-bottom: 8px; }
  .muted { color: #64748b; font-size: 11.5px; }
  .err { color: #b91c1c; font-size: 12px; }
  .ok { color: #15803d; }
  input[type=text], input[type=password] { flex: 1; min-width: 0; padding: 6px 8px; font-size: 12px;
    border: 1px solid #d7dde5; border-radius: 7px; outline: none; background: #fbfcfe; }
  input:focus { border-color: #2b6cff; background: #fff; }
  input.is-err { border-color: #dc2626 !important; background: #fef2f2; }
  .pwderr { font-size: 12px; color: #b91c1c; background: #fef2f2; border: 1px solid #fecaca;
    border-radius: 7px; padding: 5px 8px; margin-bottom: 7px; font-weight: 600; }
  button { border-radius: 7px; border: 1px solid transparent; cursor: pointer; font-size: 12px; font-weight: 600;
    padding: 6px 10px; }
  button.primary { background: #2b6cff; color: #fff; }
  button.primary:disabled { background: #b9c8e8; cursor: default; }
  button.ghost { background: #f1f5f9; color: #334155; border-color: #e2e8f0; }
  button.ghost:hover { background: #e9eef5; }
  button.mini { padding: 3px 7px; font-size: 11px; }
  .crumb { display: flex; flex-wrap: wrap; gap: 2px; align-items: center; font-size: 11.5px; color: #475569;
    margin-bottom: 6px; }
  .crumb span { cursor: pointer; color: #2b6cff; }
  .crumb i { color: #cbd5e1; font-style: normal; }
  .list { border: 1px solid #eef2f7; border-radius: 8px; overflow: hidden; }
  .item { display: flex; align-items: center; gap: 7px; padding: 5px 8px; border-bottom: 1px solid #f4f7fb;
    cursor: pointer; }
  .item:last-child { border-bottom: none; }
  .item:hover { background: #f8fbff; }
  .item .nm { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .item .sz { color: #94a3b8; font-size: 11px; flex: none; }
  .item .dir { color: #2b6cff; }
  .foot { display: flex; gap: 6px; margin-top: 9px; }
  .foot button { flex: 1; }
  .pwdrow { display: flex; gap: 6px; }
  .hint { font-size: 11px; color: #94a3b8; margin-top: 6px; }
  .empty { padding: 14px 8px; text-align: center; color: #94a3b8; font-size: 11.5px; }
  .pwdbanner { font-size: 11px; color: #1d4ed8; background: #eff5ff; border: 1px solid #dbe7ff;
    border-radius: 7px; padding: 5px 8px; margin-bottom: 7px; word-break: break-all; }
  .loginbanner { font-size: 11.5px; color: #9a3412; background: #fff7ed; border: 1px solid #fed7aa;
    border-radius: 7px; padding: 6px 8px; margin-bottom: 7px; }
  .recent { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; margin-bottom: 7px; }
  .recent .rlabel { font-size: 11px; color: #64748b; width: 100%; }
  .chip { display: inline-flex; align-items: center; gap: 4px; max-width: 100%; padding: 2px 7px;
    border-radius: 999px; background: #f1f5f9; border: 1px solid #e2e8f0; color: #334155;
    font-size: 11px; cursor: pointer; }
  .chip:hover { background: #e9eef5; border-color: #cbd5e1; }
  .chip.on { background: #eff5ff; border-color: #93c5fd; color: #1d4ed8; font-weight: 600; }
  .chip .ct { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 210px; }
  .chip .rm { color: #94a3b8; font-size: 12px; line-height: 1; padding: 0 1px; cursor: pointer; }
  .chip .rm:hover { color: #dc2626; }
  .link { color: #2b6cff; cursor: pointer; text-decoration: underline; }
  .pw { display: inline-block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .webthumb { border: 1px solid #e2e8f0; border-radius: 9px; overflow: hidden; margin-bottom: 8px; background: #f8fafc; }
  .webbar { display: flex; align-items: center; gap: 6px; padding: 5px 8px; background: #f1f5f9;
    border-bottom: 1px solid #e2e8f0; font-size: 11px; color: #475569; }
  .webbar img.fav { width: 14px; height: 14px; border-radius: 3px; flex: none; object-fit: contain; }
  .webbar .host { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
  .webbody { position: relative; width: 100%; height: 168px; overflow: hidden; background: #ffffff; }
  .webshot { width: 100%; height: 100%; object-fit: cover; display: block; background: #0f172a; }
  .webshot-cap { position: absolute; left: 0; right: 0; bottom: 0; padding: 18px 9px 7px;
    background: linear-gradient(transparent, rgba(15,23,42,.86)); color: #fff; font-size: 11.5px; font-weight: 600;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .webframe-wrap { position: relative; width: 302px; height: 168px; overflow: hidden; background: #fff; }
  .webframe { width: 960px; height: 534px; border: none; transform: scale(0.3146); transform-origin: 0 0; pointer-events: none; }
  .webframe-shield { position: absolute; inset: 0; }
  .webcard { padding: 11px 10px; height: 100%; display: flex; flex-direction: column; justify-content: space-between;
    background: linear-gradient(180deg,#ffffff,#f8fafc); }
  .webcard .wtitle { font-size: 13px; font-weight: 600; color: #0f172a; margin-bottom: 5px;
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .webcard .wdesc { font-size: 11.5px; color: #475569; line-height: 1.45;
    display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
  .webmeta { padding: 6px 8px; background: #fff; border-top: 1px solid #eef2f7; }
  .webmeta .wt { font-size: 12px; font-weight: 600; color: #0f172a; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .webmeta .wd { font-size: 11px; color: #64748b; margin-top: 2px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .urlpill { font-size: 11px; color: #64748b; background: #f6f8fb; border-radius: 7px; padding: 5px 8px;
    margin-bottom: 7px; word-break: break-all; max-height: 44px; overflow: auto; }
  .mediabox { border: 1px solid #e2e8f0; border-radius: 9px; overflow: hidden; margin-bottom: 8px;
    background: #0f172a; display: flex; align-items: center; justify-content: center; min-height: 120px; max-height: 204px; }
  .mthumb { max-width: 100%; max-height: 204px; object-fit: contain; display: block; }
  .mvideo { width: 100%; max-height: 204px; display: block; background: #000; }
  .audiobox { border: 1px solid #e2e8f0; border-radius: 9px; padding: 12px 10px; margin-bottom: 8px;
    background: linear-gradient(135deg,#f8fafc,#eef4ff); text-align: center; }
  .audiobox .aicon { font-size: 28px; margin-bottom: 6px; }
  .maudio { width: 100%; height: 34px; }
  .minfo { font-size: 11.5px; color: #475569; background: #f8fafc; border: 1px solid #eef2f7;
    border-radius: 7px; padding: 6px 8px; margin-bottom: 8px; word-break: break-all; }
  .minfo .fname { font-weight: 600; color: #0f172a; margin-bottom: 2px; }
  .dlcard { border: 1px solid #dbe7ff; background: #f8fbff; border-radius: 9px; padding: 10px; margin-bottom: 8px; }
  .dlcard .dlname { font-size: 12.5px; font-weight: 600; color: #0f172a; word-break: break-all; margin-bottom: 4px; }
  .dlcard .dlmeta { font-size: 11px; color: #64748b; }
  .rawbox { background: #f6f8fb; border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px 9px;
    font: 12px/1.5 ui-monospace, Consolas, monospace; color: #0f172a; max-height: 200px; overflow: auto;
    white-space: pre-wrap; word-break: break-all; user-select: text; margin-bottom: 8px; }
  `;

  const VIEWER_CSS = `
  :host { all: initial; }
  * { box-sizing: border-box; }
  .vwrap { position: fixed; inset: 0; z-index: 2147483647; background: rgba(9, 13, 24, .92);
    display: flex; flex-direction: column; color: #f8fafc;
    font: 13px/1.5 -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; }
  .vbar { display: flex; align-items: center; justify-content: space-between; gap: 10px;
    padding: 10px 16px; background: rgba(15, 23, 42, .85); border-bottom: 1px solid rgba(255,255,255,.1); }
  .vtitle { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
  .vmeta { color: #94a3b8; font-size: 12px; margin-left: 8px; font-weight: 400; }
  .vbtns { display: flex; align-items: center; gap: 8px; flex: none; }
  .vbtn { border: 1px solid rgba(255,255,255,.18); background: rgba(255,255,255,.08); color: #f8fafc;
    border-radius: 7px; padding: 5px 11px; font-size: 12px; font-weight: 600; cursor: pointer; }
  .vbtn:hover { background: rgba(255,255,255,.18); }
  .vbtn.primary { background: #2b6cff; border-color: #2b6cff; }
  .vbtn.primary:hover { background: #1d57db; }
  .vbtn.close { background: rgba(239,68,68,.2); border-color: rgba(239,68,68,.45); color: #fecaca; }
  .vbtn.close:hover { background: rgba(239,68,68,.4); }
  .vstage { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center;
    padding: 20px; overflow: auto; }
  .vimg { max-width: 94vw; max-height: 82vh; object-fit: contain; border-radius: 6px;
    box-shadow: 0 20px 50px rgba(0,0,0,.55); transition: transform .12s ease; cursor: zoom-in; }
  .vvideo { max-width: 94vw; max-height: 82vh; border-radius: 8px; background: #000;
    box-shadow: 0 20px 50px rgba(0,0,0,.55); }
  .vaudio { width: min(520px, 90vw); padding: 26px 24px; border-radius: 14px;
    background: rgba(30,41,59,.92); border: 1px solid rgba(255,255,255,.12); text-align: center; }
  .vaudio .ico { font-size: 46px; margin-bottom: 10px; }
  .vaudio .nm { font-size: 14px; font-weight: 600; margin-bottom: 14px; word-break: break-all; }
  .vaudio audio { width: 100%; }
  .vtoast { position: fixed; left: 50%; bottom: 26px; transform: translateX(-50%); background: rgba(15,23,42,.95);
    border: 1px solid rgba(255,255,255,.16); color: #f1f5f9; padding: 7px 14px; border-radius: 999px;
    font-size: 12px; display: none; }
  .vtoast.show { display: block; }
  `;

  function fmtSize(n) {
    if (!n) return '';
    if (n > 1024 ** 3) return (n / 1024 ** 3).toFixed(1) + 'G';
    if (n > 1024 ** 2) return (n / 1024 ** 2).toFixed(1) + 'M';
    if (n > 1024) return Math.round(n / 1024) + 'K';
    return n + 'B';
  }

  function fmtDur(sec) {
    const s = Math.floor(Number(sec) || 0);
    if (s <= 0) return '';
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${r < 10 ? '0' : ''}${r}`;
  }

  function closeViewer() {
    if (!viewer) return;
    document.removeEventListener('keydown', viewer.onKey, true);
    try {
      viewer.h.remove();
    } catch {
      /* ignore */
    }
    viewer = null;
  }

  function openViewer(media) {
    close();
    closeViewer();
    const h = document.createElement('div');
    h.id = '__panqr_viewer_host__';
    document.documentElement.appendChild(h);
    const sr = h.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = VIEWER_CSS;
    sr.appendChild(style);

    const mediaType = (media && media.mediaType) || 'image';
    const src = (media && (media.previewUrl || media.url)) || '';
    const rawUrl = (media && media.url) || src;
    const filename = (media && media.filename) || (mediaType === 'video' ? '视频' : mediaType === 'audio' ? '音频' : '图片');
    const metaParts = [];
    if (media && media.mime) metaParts.push(media.mime);
    if (media && media.size) metaParts.push(fmtSize(media.size));
    if (media && media.dims) metaParts.push(media.dims);
    if (media && media.duration) metaParts.push(media.duration);

    let stageHtml = '';
    if (mediaType === 'video') {
      stageHtml = `<video class="vvideo" src="${escapeAttr(rawUrl)}" controls autoplay playsinline></video>`;
    } else if (mediaType === 'audio') {
      stageHtml = `<div class="vaudio"><div class="ico">🎵</div><div class="nm">${escapeHtml(filename)}</div><audio src="${escapeAttr(rawUrl)}" controls autoplay></audio></div>`;
    } else {
      stageHtml = `<img class="vimg" src="${escapeAttr(src)}" alt="${escapeAttr(filename)}" />`;
    }

    const wrap = document.createElement('div');
    wrap.className = 'vwrap';
    wrap.innerHTML = `
      <div class="vbar">
        <div class="vtitle">${escapeHtml(filename)}${metaParts.length ? `<span class="vmeta">${escapeHtml(metaParts.join(' · '))}</span>` : ''}</div>
        <div class="vbtns">
          ${mediaType === 'image' ? '<button class="vbtn" data-vact="zout">−</button><button class="vbtn" data-vact="zreset">100%</button><button class="vbtn" data-vact="zin">+</button>' : ''}
          <button class="vbtn primary" data-vact="dl">下载/保存</button>
          <button class="vbtn close" data-vact="close">关闭 ×</button>
        </div>
      </div>
      <div class="vstage" data-vact="backdrop">${stageHtml}</div>
      <div class="vtoast"></div>`;
    sr.appendChild(wrap);

    let scale = 1;
    const imgEl = wrap.querySelector('.vimg');
    const resetBtn = wrap.querySelector('[data-vact=zreset]');
    const toastEl = wrap.querySelector('.vtoast');
    let toastTimer = null;

    const showToast = (msg) => {
      if (!toastEl) return;
      toastEl.textContent = msg;
      toastEl.classList.add('show');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
    };

    const setScale = (next) => {
      if (!imgEl) return;
      scale = Math.max(0.25, Math.min(5, Math.round(next * 100) / 100));
      imgEl.style.transform = `scale(${scale})`;
      imgEl.style.cursor = scale > 1 ? 'zoom-out' : 'zoom-in';
      if (resetBtn) resetBtn.textContent = `${Math.round(scale * 100)}%`;
    };

    if (imgEl) {
      imgEl.addEventListener('dblclick', () => setScale(scale > 1 ? 1 : 2));
      wrap.querySelector('.vstage').addEventListener(
        'wheel',
        (e) => {
          e.preventDefault();
          setScale(scale * (e.deltaY < 0 ? 1.15 : 0.87));
        },
        { passive: false }
      );
    }

    wrap.addEventListener('click', async (e) => {
      const act = e.target && e.target.getAttribute && e.target.getAttribute('data-vact');
      if (act === 'close' || (act === 'backdrop' && e.target.classList.contains('vstage'))) {
        closeViewer();
      } else if (act === 'zin') {
        setScale(scale * 1.25);
      } else if (act === 'zout') {
        setScale(scale * 0.8);
      } else if (act === 'zreset') {
        setScale(1);
      } else if (act === 'dl') {
        showToast('正在打开保存路径选择窗口…');
        const r = await bg('qr:download', { url: rawUrl, filename: media && media.filename });
        const d = (r && r.data) || {};
        if (r.ok && d.ok) showToast('已开始下载');
        else showToast((d && d.msg) || (r && r.error) || '下载失败');
      }
    });

    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeViewer();
      }
    };
    document.addEventListener('keydown', onKey, true);
    viewer = { h, onKey };
  }

  function close(silent) {
    openSeq += 1;
    if (!st) return;
    if (st.onOutside) document.removeEventListener('pointerdown', st.onOutside, true);
    if (st.onKey) document.removeEventListener('keydown', st.onKey, true);
    try {
      st.h.remove();
    } catch {
      /* ignore */
    }
    const cb = silent ? null : st.onClose;
    st = null;
    if (cb) cb();
  }

  function place() {
    if (!st || st.embedded) return;
    const card = st.card;
    const a = st.anchor || { x: 40, y: 80, w: 200, h: 200 };
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    card.style.visibility = 'hidden';
    card.style.left = '0px';
    card.style.top = '0px';
    const w = card.offsetWidth || 326;
    const h = card.offsetHeight || 320;
    let left = a.x + a.w + 12;
    if (left + w > vw - 8) left = a.x - w - 12;
    if (left < 8) left = Math.max(8, Math.min(vw - w - 8, a.x));
    let top = a.y + Math.min(24, a.h / 2);
    if (top + h > vh - 8) top = Math.max(8, vh - h - 8);
    card.style.left = Math.round(left) + 'px';
    card.style.top = Math.round(top) + 'px';
    card.style.visibility = 'visible';
  }

  function render() {
    if (!st) return;
    const sr = st.h.shadowRoot;
    sr.innerHTML = '';
    const style = document.createElement('style');
    style.textContent = CSS;
    sr.appendChild(style);
    const TH = g.__PANQR_THEMES__;
    if (TH && TH.buildSurfaceCss) {
      const tstyle = document.createElement('style');
      tstyle.className = 'theme-style';
      tstyle.textContent = TH.buildSurfaceCss(st.theme, st.customTheme);
      sr.appendChild(tstyle);
    }
    const card = document.createElement('div');
    card.className = st.embedded ? 'card embedded' : 'card';
    card.innerHTML = st.html();
    sr.appendChild(card);
    st.card = card;
    if (st.bind) st.bind(card);
    place();
  }

  /* ---------------- 数据 ---------------- */

  /* 第一步：探测——只在"要提取码 / 已失效 / 可以列文件"之间选一个 */
  async function probe(pwd) {
    const cur = st;
    if (!cur) return;
    const fromNeedPwd = cur.state === 'needpwd';
    if (pwd !== undefined) {
      const v = String(pwd || '').trim();
      if (v !== cur.pwd) cur.pwdFromQr = false;
      cur.pwd = v;
    }
    cur.verifyingPwd = fromNeedPwd && !!cur.pwd;
    cur.state = 'loading';
    cur.pwdErr = '';
    render();

    const r = await bg('share:probe', { surl: cur.surl, pwd: cur.pwd });
    if (st !== cur) return;
    cur.verifyingPwd = false;
    const d = (r && r.data) || {};

    if (!r.ok) {
      if (fromNeedPwd) {
        cur.state = 'needpwd';
        cur.pwdErr = r.error || '校验请求失败，请重试';
        render();
        return;
      }
      cur.state = 'listError';
      cur.msg = r.error || '请求失败';
      render();
      return;
    }
    if (!d.ok) {
      if (d.needPwd || d.errno === -9 || d.errno === -12) {
        cur.state = 'needpwd';
        cur.msg = d.msg || (fromNeedPwd ? '提取码错误，请重新输入' : '该链接需要提取码');
        cur.pwdErr = fromNeedPwd || /错误|无效|失效/.test(cur.msg) ? cur.msg : '';
        render();
        return;
      }
      if (d.needLogin) {
        cur.state = 'needlogin';
        cur.msg = d.msg || '需要登录百度网盘';
        render();
        return;
      }
      if (d.errno === -62) {
        if (fromNeedPwd) {
          cur.state = 'needpwd';
          cur.pwdErr = d.msg || '操作过于频繁，请稍后重试';
          render();
          return;
        }
        cur.state = 'listError';
        cur.msg = d.msg || '操作过于频繁，请稍后重试';
        render();
        return;
      }
      cur.state = 'invalid';
      cur.msg = d.msg || '链接无效';
      render();
      return;
    }

    // 探测通过：记下标题/权限，再去取列表
    cur.title = d.title || '';
    cur.canSave = d.canSave !== false;

    // 可选：二维码里带的提取码也要用户确认一次
    if (!cur.pwdConfirmed) {
      const opts = await g.__PANQR_API__.getOptions();
      if (st !== cur) return;
      if (opts.alwaysAskPwd && cur.pwd) {
        cur.state = 'needpwd';
        cur.msg = '二维码里带了提取码，确认后继续';
        cur.pwdErr = '';
        render();
        return;
      }
      cur.pwdConfirmed = true;
    }
    await loadList('/');
  }

  /* 第二步：列目录（只有探测通过后才会走到这里） */
  async function loadList(dir) {
    const cur = st;
    if (!cur) return;
    const prevDir = cur.dir || '/';
    const nextDir = dir || '/';
    if (prevDir !== nextDir && cur.selected) cur.selected.clear();
    cur.state = 'loading';
    cur.dir = nextDir;
    render();
    const r = await bg('share:list', { surl: cur.surl, pwd: cur.pwd, dir: cur.dir });
    if (st !== cur) return;
    const d = (r && r.data) || {};
    if (!r.ok) {
      cur.state = 'listError';
      cur.msg = r.error || '请求失败';
    } else if (!d.ok) {
      if (d.needPwd) {
        cur.state = 'needpwd';
        cur.msg = d.msg || '该链接需要提取码';
        cur.pwdErr = /错误|无效|失效/.test(cur.msg) ? cur.msg : '';
      } else if (d.needLogin) {
        cur.state = 'needlogin';
        cur.msg = d.msg || '需要登录百度网盘';
        cur.afterLogin = 'list';
      } else {
        cur.state = 'listError';
        cur.msg = d.msg || '读取文件列表失败';
      }
    } else {
      cur.state = 'files';
      cur.dir = d.dir || '/';
      cur.parent = d.parent;
      cur.isRoot = !!d.isRoot;
      cur.items = d.items || [];
      cur.title = d.title || cur.title || '';
      cur.canSave = d.canSave !== false;
      if (!cur.selected) cur.selected = new Set();
    }
    render();

    // mode=transfer：跳过手动选择，直接全选 + 默认目录保存
    if (cur.state === 'files' && cur.mode === 'transfer' && !cur.autoDone) {
      cur.autoDone = true;
      cur.items.forEach((i) => cur.selected.add(i.fs_id));
      doSave();
    }
  }

  async function loadDirs(dir, fellBack) {
    const cur = st;
    if (!cur) return;
    cur.state = 'savepathLoading';
    cur.saveDir = dir || cur.saveDir || '/';
    if (!fellBack) cur.saveNotice = '';
    render();
    const r = await bg('pan:dirs', { dir: cur.saveDir });
    if (st !== cur) return;
    const d = (r && r.data) || {};
    if (!r.ok || !d.ok) {
      if (d.needLogin) {
        cur.state = 'needlogin';
        cur.msg = '保存前需要登录';
        cur.afterLogin = 'dirs';
      } else if (!fellBack && cur.saveDir !== '/') {
        cur.saveNotice = `目录「${cur.saveDir}」不存在，已自动回到根目录`;
        await loadDirs('/', true);
        return;
      } else {
        cur.state = 'savepathError';
        cur.msg = (d && d.msg) || (r && r.error) || '读取目录失败';
      }
    } else {
      cur.state = 'savepath';
      cur.saveDir = d.dir || '/';
      cur.saveParent = d.parent;
      cur.dirs = d.dirs || [];
    }
    render();
  }

  async function checkLogin() {
    const r = await bg('pan:status');
    const d = (r && r.data) || {};
    return !!(r.ok && d.loggedIn);
  }

  async function doLogin() {
    const cur = st;
    if (!cur) return;
    cur.state = 'logging';
    render();
    const r = await bg('pan:login');
    if (st !== cur) return;
    const d = (r && r.data) || {};
    if (d.loggedIn) {
      if (!cur.surl) {
        cur.state = 'message';
        cur.title = '登录成功';
        cur.message = '已登录百度网盘，现在可以直接截图识码保存了。';
        cur.showLogin = false;
        render();
        return;
      }
      // 登录成功：回到登录前的步骤继续
      const next = cur.afterLogin;
      cur.afterLogin = '';
      if (next === 'save') await doSave();
      else if (next === 'dirs') await loadDirs(cur.saveDir);
      else await loadList(cur.dir);
    } else {
      cur.state = 'needlogin';
      cur.msg = d.msg || (r && r.error) || '登录未完成';
      render();
    }
  }

  async function doSave() {
    const cur = st;
    if (!cur) return;
    const fsids = Array.from(cur.selected || []);
    if (!fsids.length) return;
    const logged = await checkLogin();
    if (st !== cur) return;
    if (!logged) {
      cur.state = 'needlogin';
      cur.msg = '保存前需要登录百度网盘';
      cur.afterLogin = 'save';
      render();
      return;
    }
    cur.state = 'saving';
    render();
    const r = await bg('share:save', {
      surl: cur.surl,
      pwd: cur.pwd,
      fsids,
      dirPath: cur.saveDir || cur.defaultDir || '/',
    });
    if (st !== cur) return;
    const d = (r && r.data) || {};
    if (r.ok && d.ok) {
      cur.state = 'done';
      cur.result = d;
      if (d.target) {
        cur.saveDir = d.target;
        g.__PANQR_API__.recordRecentDir(d.target).then((list) => {
          if (st === cur) cur.recentDirs = list;
        });
      }
    } else if (d.needPwd) {
      cur.state = 'needpwd';
      cur.pwdErr = (d && d.msg) || '提取码校验失效，请重新输入';
      cur.msg = cur.pwdErr;
    } else if (d.needLogin) {
      cur.state = 'needlogin';
      cur.msg = '登录态失效，请重新登录';
      cur.afterLogin = 'save';
    } else {
      cur.state = 'saveFailed';
      cur.msg = (d && d.msg) || (r && r.error) || '保存失败';
    }
    render();
  }

  /* ---------------- 通用二维码探测与下载 ---------------- */

  async function inspectGenericQr(text) {
    const cur = st;
    if (!cur) return;
    cur.state = 'qrLoading';
    cur.copyText = text;
    render();

    const r = await bg('qr:inspect', { text });
    if (st !== cur) return;
    const d = (r && r.data) || {};
    if (!r.ok || !d.ok) {
      cur.state = 'qrText';
      cur.qr = { kind: 'text', raw: text };
      cur.copyText = text;
      render();
      return;
    }

    // 若短链接最终跳转到百度网盘分享页，自动无缝切回网盘分享流程
    if (d.kind === 'baidu_share' && d.surl) {
      cur.surl = d.surl;
      cur.pwd = d.pwd || '';
      cur.pwdFromQr = !!d.pwd;
      await probe(cur.pwd);
      return;
    }

    cur.qr = d;
    cur.copyText = d.url || d.raw || text;

    if (d.kind === 'webpage') {
      cur.state = 'qrWebpage';
      render();
      return;
    }
    if (d.kind === 'media') {
      cur.state = 'qrMedia';
      cur.dlStatus = '';
      render();
      return;
    }
    if (d.kind === 'download') {
      cur.state = 'qrDownload';
      cur.dlState = 'prompting';
      cur.dlStatus = '正在打开保存路径选择窗口…';
      render();
      await triggerQrDownload();
      return;
    }
    cur.state = 'qrText';
    cur.copyText = d.raw || text;
    render();
  }

  async function triggerQrDownload() {
    const cur = st;
    if (!cur || !cur.qr) return;
    const url = cur.qr.url || cur.text || '';
    const filename = cur.qr.filename || '';
    if (cur.state === 'qrDownload') {
      cur.dlState = 'prompting';
      cur.dlStatus = '正在打开保存路径选择窗口…';
    } else {
      cur.dlStatus = '正在打开保存路径选择窗口…';
    }
    render();
    const r = await bg('qr:download', { url, filename });
    if (st !== cur) return;
    const d = (r && r.data) || {};
    if (r.ok && d.ok) {
      cur.dlState = 'started';
      cur.dlStatus = '已开始下载';
    } else if (d.cancelled) {
      cur.dlState = 'cancelled';
      cur.dlStatus = d.msg || '已取消选择下载路径';
    } else {
      cur.dlState = 'error';
      cur.dlStatus = (d && d.msg) || (r && r.error) || '下载失败';
    }
    render();
  }

  /* ---------------- 各状态渲染 ---------------- */

  function head(title) {
    const backBtn = st && st.embedded ? '<button class="backbtn" data-act="panelBack">← 返回</button>' : '';
    const TH = g.__PANQR_THEMES__;
    const A = g.__PANQR_API__;
    const meta =
      TH && TH.getThemeMeta
        ? TH.getThemeMeta(st && st.theme, st && st.customTheme, A && A.assetUrl)
        : { id: 'DEFAULT', shortName: 'DEFAULT', displayName: 'DEFAULT', bannerImg: '' };
    const themeBtn = `<button class="themebtn" data-act="cycleTheme" title="当前风格：${escapeAttr(meta.displayName)}（点击一键切换）">🎨 ${escapeHtml(meta.shortName)}</button>`;
    const banner =
      !st || st.embedded || !meta.bannerImg
        ? ''
        : `<div class="pop-banner${meta.id === 'JIA_HAO' ? ' compact' : ''} theme-banner"><img src="${escapeAttr(meta.bannerImg)}" alt="" /></div>`;
    return `<div class="hd"><span class="hd-l">${backBtn}<b>${escapeHtml(title)}</b></span><span class="hd-r">${themeBtn}<button class="x" data-act="close">×</button></span></div>${banner}`;
  }

  function listHtml() {
    if (st.state === 'message') {
      return `${head(st.title || '提示')}<div class="bd">
        <div class="muted" style="margin-bottom:8px;white-space:pre-wrap">${escapeHtml(st.message || '')}</div>
        ${st.copyText ? `<div class="pw muted" style="background:#f6f8fb;border-radius:7px;padding:6px 8px;margin-bottom:8px">${escapeHtml(st.copyText)}</div>` : ''}
        <div class="foot">
          ${st.showLogin ? '<button class="primary" data-act="login">去扫码登录</button>' : ''}
          ${st.copyText ? '<button class="ghost" data-act="copy">复制内容</button>' : ''}
          <button class="ghost" data-act="close">关闭</button>
        </div></div>`;
    }
    if (st.state === 'loading') {
      const tip = st.verifyingPwd ? '正在验证提取码…' : st.title ? '正在校验分享…' : '正在检查链接…';
      return `${head('网盘转存')}<div class="bd"><div class="muted">${tip}</div></div>`;
    }
    if (st.state === 'invalid') {
      return `${head('链接无效')}<div class="bd">
        <div class="err">${escapeHtml(st.msg || '链接无效或已失效')}</div>
        <div class="foot"><button class="ghost" data-act="close">关闭</button></div></div>`;
    }
    if (st.state === 'needpwd') {
      return `${head('需要提取码')}<div class="bd">
        ${st.title ? `<div class="muted pw" style="margin-bottom:6px">分享：${escapeHtml(st.title)}</div>` : ''}
        ${
          st.pwdErr
            ? `<div class="pwderr">${escapeHtml(st.pwdErr)}</div>`
            : `<div class="muted" style="margin-bottom:6px">${escapeHtml(st.msg || '该链接需要提取码')}</div>`
        }
        <div class="pwdrow">
          <input type="text" data-el="pwd" class="${st.pwdErr ? 'is-err' : ''}" maxlength="8" placeholder="输入 4 位提取码" value="${escapeAttr(st.pwd || '')}" autocomplete="off" />
          <button class="primary" data-act="usepwd">确定</button>
        </div>
        <div class="foot" style="justify-content:flex-start"><button class="ghost mini" data-act="close">取消</button></div>
        <div class="hint">提取码在分享者的链接里（形如 <code>?pwd=abcd</code>），输入后会自动列出文件。</div>
      </div>`;
    }
    if (st.state === 'needlogin' || st.state === 'logging') {
      return `${head('需要登录')}<div class="bd">
        <div class="muted" style="margin-bottom:8px">${st.state === 'logging' ? '已打开登录窗口，扫码后会自动继续…' : escapeHtml(st.msg || '请先登录百度网盘')}</div>
        <div class="foot">
          ${st.state === 'logging' ? '<button class="ghost" data-act="close">后台进行</button>' : '<button class="primary" data-act="login">去登录</button><button class="ghost" data-act="close">取消</button>'}
        </div>
        <div class="hint">登录在独立小窗里完成，扫完自动关闭并回到这里。</div></div>`;
    }
    if (st.state === 'files') {
      const total = st.items.length;
      const sel = st.selected.size;
      const crumbs = [];
      if (!st.isRoot) {
        crumbs.push('<span data-act="up">分享根目录</span><i>/</i>');
        const seg = String(st.dir).split('/').filter(Boolean);
        seg.forEach((s, i) => {
          const p = '/' + seg.slice(0, i + 1).join('/');
          crumbs.push(`<span data-dir="${escapeAttr(p)}">${escapeHtml(s)}</span>${i < seg.length - 1 ? '<i>/</i>' : ''}`);
        });
      }
      const rows = st.items.length
        ? st.items
            .map((it) => {
              const checked = st.selected.has(it.fs_id) ? 'checked' : '';
              return `<label class="item">
                <input type="checkbox" data-fsid="${escapeAttr(it.fs_id)}" ${checked} />
                <span class="nm ${it.isdir ? 'dir' : ''}" ${it.isdir ? `data-dir="${escapeAttr(it.path)}"` : ''}>${it.isdir ? '📁 ' : ''}${escapeHtml(it.name)}</span>
                <span class="sz">${it.isdir ? '' : fmtSize(it.size)}</span>
              </label>`;
            })
            .join('')
        : '<div class="empty">这个目录是空的</div>';

      return `${head('选择要保存的文件')}<div class="bd">
        ${st.canSave === false ? '<div class="loginbanner">当前未登录百度网盘，保存前需要先登录 · <span class="link" data-act="login">立即去登录</span></div>' : ''}
        ${st.pwd ? `<div class="pwdbanner">已使用提取码 <b>${escapeHtml(st.pwd)}</b>${st.pwdFromQr ? '（来自二维码）' : ''} · <span class="link" data-act="editpwd">改提取码</span></div>` : ''}
        ${crumbs.length ? `<div class="crumb">${crumbs.join('')}</div>` : ''}
        <div class="list">${rows}</div>
        <div class="row" style="justify-content:space-between;margin:8px 0 0">
          <span class="muted">已选 ${sel} / ${total}</span>
          <span>
            <button class="ghost mini" data-act="all">全选</button>
            <button class="ghost mini" data-act="none">清空</button>
          </span>
        </div>
        <div class="foot">
          <button class="primary" data-act="next" ${sel ? '' : 'disabled'}>下一步：选保存位置</button>
        </div>
        ${st.canSave === false ? '<div class="hint">点「下一步」也会在选好位置后引导你扫码登录</div>' : ''}</div>`;
    }
    if (st.state === 'savepathLoading' || st.state === 'savepath' || st.state === 'savepathError') {
      const curDir = (g.__PANQR_API__.normalizeDirPath && g.__PANQR_API__.normalizeDirPath(st.saveDir || '/')) || st.saveDir || '/';
      const seg = String(curDir).split('/').filter(Boolean);
      const crumbs = [`<span data-savedir="/">我的网盘</span>`];
      seg.forEach((s, i) => {
        const p = '/' + seg.slice(0, i + 1).join('/');
        crumbs.push(`<i>/</i><span data-savedir="${escapeAttr(p)}">${escapeHtml(s)}</span>`);
      });
      const recentItems = Array.isArray(st.recentDirs) ? st.recentDirs : [];
      const recentHtml = recentItems.length
        ? `<div class="recent"><span class="rlabel">常用路径（点击直达）</span>${recentItems
            .map((it) => {
              const p = it.path || '/';
              const label = p === '/' ? '根目录 /' : p;
              const on = p === curDir ? ' on' : '';
              return `<span class="chip${on}" data-savedir="${escapeAttr(p)}" title="${escapeAttr(p)}（已用 ${it.count || 1} 次）"><span class="ct">${escapeHtml(label)}</span><span class="rm" data-rm-recent="${escapeAttr(p)}" title="从常用路径移除">×</span></span>`;
            })
            .join('')}</div>`
        : '';
      const dirs =
        st.state === 'savepath'
          ? (st.dirs || [])
              .map(
                (dv) =>
                  `<label class="item" data-savedir="${escapeAttr(dv.path)}"><span class="nm dir">📁 ${escapeHtml(dv.name)}</span></label>`
              )
              .join('')
          : '';
      return `${head('选择保存路径')}<div class="bd">
        ${recentHtml}
        ${st.saveNotice ? `<div class="notice">${escapeHtml(st.saveNotice)}</div>` : ''}
        <div class="crumbbar">
          <div class="crumb">${crumbs.join('')}</div>
          ${curDir !== '/' ? '<button class="ghost mini" data-act="saveUp">↑ 上一级</button>' : ''}
        </div>
        ${st.state === 'savepathLoading' ? '<div class="muted">读取目录…</div>' : ''}
        ${st.state === 'savepathError' ? `<div class="err">${escapeHtml(st.msg || '读取目录失败')}</div>` : ''}
        ${st.state === 'savepath' ? `<div class="list dirlist">${dirs || '<div class="empty">当前目录下没有子文件夹</div>'}</div>` : ''}
        <div class="curdir"><span>保存位置：</span><b>${escapeHtml(curDir === '/' ? '我的网盘（根目录 /）' : curDir)}</b></div>
        <div class="row" style="margin-top:8px">
          <input type="text" data-el="newdir" placeholder="在当前目录新建文件夹" />
          <button class="ghost mini" data-act="mkdir">新建</button>
        </div>
        ${st.mkdirErr ? `<div class="err" style="margin:-4px 0 6px">${escapeHtml(st.mkdirErr)}</div>` : ''}
        <div class="foot">
          <button class="primary" data-act="save">保存到这里</button>
          <button class="ghost" data-act="back">返回文件</button>
        </div></div>`;
    }
    if (st.state === 'saving') return `${head('正在保存')}<div class="bd"><div class="muted">正在转存…</div></div>`;
    if (st.state === 'done') {
      const r = st.result || {};
      return `${head('保存成功')}<div class="bd">
        <div class="ok" style="margin-bottom:6px">已保存 ${r.count || 0} 项到 ${escapeHtml(r.target || '/')}</div>
        ${(r.files || []).slice(0, 5).map((f) => `<div class="pw muted">· ${escapeHtml(f)}</div>`).join('')}
        <div class="foot">
          <button class="primary" data-act="openpan">打开网盘看看</button>
          ${st.embedded ? '<button class="ghost" data-act="panelBack">返回主页</button>' : ''}
          <button class="ghost" data-act="close">关闭</button>
        </div></div>`;
    }
    if (st.state === 'saveFailed') {
      return `${head('保存失败')}<div class="bd">
        <div class="err" style="margin-bottom:8px">${escapeHtml(st.msg || '未知错误')}</div>
        <div class="foot"><button class="ghost" data-act="back">返回</button><button class="ghost" data-act="close">关闭</button></div></div>`;
    }
    if (st.state === 'qrLoading') {
      return `${head('识别二维码')}<div class="bd"><div class="muted">正在分析二维码内容…</div></div>`;
    }
    if (st.state === 'qrWebpage') {
      const q = st.qr || {};
      const host = q.host || '';
      const title = q.title || host || q.url || '';
      const desc = q.description || q.excerpt || '';
      let previewBody = '';
      if (q.ogImage) {
        previewBody = `<div class="webbody">
          <img class="webshot" src="${escapeAttr(q.ogImage)}" alt="" />
          <div class="webshot-cap">${escapeHtml(title)}</div>
        </div>
        ${desc ? `<div class="webmeta"><div class="wd">${escapeHtml(desc)}</div></div>` : ''}`;
      } else if (q.frameable && q.url) {
        previewBody = `<div class="webframe-wrap">
          <iframe class="webframe" src="${escapeAttr(q.url)}" sandbox="allow-scripts allow-same-origin" referrerpolicy="no-referrer"></iframe>
          <div class="webframe-shield"></div>
        </div>
        <div class="webmeta">
          <div class="wt">${escapeHtml(title)}</div>
          ${desc ? `<div class="wd">${escapeHtml(desc)}</div>` : ''}
        </div>`;
      } else {
        previewBody = `<div class="webbody"><div class="webcard">
          <div>
            <div class="wtitle">${escapeHtml(title)}</div>
            <div class="wdesc">${escapeHtml(desc || (q.fetchError ? '无法获取网页预览，仍可直接打开查看。' : '网页未提供预览摘要，可点击下方按钮在新标签页打开。'))}</div>
          </div>
          <div class="muted pw">${escapeHtml(q.url || '')}</div>
        </div></div>`;
      }
      return `${head('网页链接')}<div class="bd">
        <div class="webthumb">
          <div class="webbar">
            ${q.favicon ? `<img class="fav" src="${escapeAttr(q.favicon)}" alt="" />` : '<span>🌐</span>'}
            <span class="host">${escapeHtml(host || '网页预览')}</span>
          </div>
          ${previewBody}
        </div>
        <div class="urlpill">${escapeHtml(q.url || st.text || '')}</div>
        <div class="muted" style="margin-bottom:4px">是否在新标签页内打开该网页？${st.copiedMsg ? ` <span class="ok">· ${escapeHtml(st.copiedMsg)}</span>` : ''}</div>
        <div class="foot">
          <button class="primary" data-act="qrOpenTab">新标签页打开</button>
          <button class="ghost" data-act="copyRaw">复制</button>
          <button class="ghost" data-act="close">取消</button>
        </div></div>`;
    }
    if (st.state === 'qrMedia') {
      const q = st.qr || {};
      const mtype = q.mediaType || 'image';
      const hdTitle = mtype === 'video' ? '视频内容' : mtype === 'audio' ? '音频内容' : '图片 / 动图';
      let previewHtml = '';
      if (mtype === 'video') {
        previewHtml = `<div class="mediabox"><video class="mvideo" data-el="mvideo" src="${escapeAttr(q.url || '')}" controls muted playsinline preload="metadata"></video></div>`;
      } else if (mtype === 'audio') {
        previewHtml = `<div class="audiobox"><div class="aicon">🎵</div><audio class="maudio" data-el="maudio" src="${escapeAttr(q.url || '')}" controls preload="metadata"></audio></div>`;
      } else {
        previewHtml = `<div class="mediabox"><img class="mthumb" data-el="mthumb" src="${escapeAttr(q.previewUrl || q.url || '')}" alt="" /></div>`;
      }
      const metaParts = [];
      if (q.mime) metaParts.push(q.mime);
      if (q.size) metaParts.push(fmtSize(q.size));
      if (q.dims) metaParts.push(q.dims);
      if (q.duration) metaParts.push(q.duration);
      const statusCls = st.dlState === 'started' ? 'ok' : st.dlState === 'error' ? 'err' : 'muted';
      return `${head(hdTitle)}<div class="bd">
        ${previewHtml}
        <div class="minfo">
          <div class="fname">${escapeHtml(q.filename || hdTitle)}</div>
          <div class="muted" data-el="mmeta">${escapeHtml(metaParts.join(' · ') || q.host || '多媒体文件')}</div>
        </div>
        ${st.dlStatus ? `<div class="${statusCls}" style="margin-bottom:6px">${escapeHtml(st.dlStatus)}</div>` : '<div class="muted" style="margin-bottom:4px">请选择下一步操作：</div>'}
        <div class="foot">
          <button class="primary" data-act="qrFullscreen">全屏显示</button>
          <button class="ghost" data-act="qrDownload">下载/保存</button>
          <button class="ghost" data-act="close">取消</button>
        </div></div>`;
    }
    if (st.state === 'qrDownload') {
      const q = st.qr || {};
      const metaParts = [];
      if (q.mime) metaParts.push(q.mime);
      if (q.size) metaParts.push(fmtSize(q.size));
      if (q.host) metaParts.push(q.host);
      const statusCls = st.dlState === 'started' ? 'ok' : st.dlState === 'error' ? 'err' : 'muted';
      return `${head('下载链接')}<div class="bd">
        <div class="dlcard">
          <div class="dlname">📦 ${escapeHtml(q.filename || '待下载文件')}</div>
          ${metaParts.length ? `<div class="dlmeta">${escapeHtml(metaParts.join(' · '))}</div>` : ''}
        </div>
        <div class="urlpill">${escapeHtml(q.url || st.text || '')}</div>
        <div class="${statusCls}" style="margin-bottom:6px">${escapeHtml(st.dlStatus || '请选择下载路径')}${st.copiedMsg ? ` · ${escapeHtml(st.copiedMsg)}` : ''}</div>
        <div class="foot">
          <button class="primary" data-act="qrDownload">${st.dlState === 'started' ? '再次下载' : '选择路径下载'}</button>
          <button class="ghost" data-act="copyRaw">复制</button>
          <button class="ghost" data-act="close">关闭</button>
        </div></div>`;
    }
    if (st.state === 'qrText') {
      const raw = (st.qr && st.qr.raw) || st.text || st.copyText || '';
      return `${head('二维码内容')}<div class="bd">
        <div class="muted" style="margin-bottom:6px">识别到的原文内容（可手动选中或一键复制）：</div>
        <div class="rawbox">${escapeHtml(raw)}</div>
        ${st.copiedMsg ? `<div class="ok" style="margin-bottom:6px">${escapeHtml(st.copiedMsg)}</div>` : ''}
        <div class="foot">
          <button class="primary" data-act="copyRaw">复制内容</button>
          <button class="ghost" data-act="close">关闭</button>
        </div></div>`;
    }
    if (st.state === 'listError') {
      return `${head('读取失败')}<div class="bd">
        <div class="err" style="margin-bottom:8px">${escapeHtml(st.msg || '读取文件列表失败')}</div>
        <div class="foot"><button class="primary" data-act="retry">重试</button><button class="ghost" data-act="close">关闭</button></div></div>`;
    }
    return `${head('网盘转存')}<div class="bd"><div class="muted">…</div></div>`;
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }
  function escapeAttr(s) {
    return escapeHtml(s).replace(/'/g, '&#39;');
  }

  /* ---------------- 事件绑定 ---------------- */

  function bind(card) {
    const q = (sel) => card.querySelector(sel);
    const pwdInput = q('[data-el=pwd]');
    const newDirInput = q('[data-el=newdir]');

    // 网页预览图 / favicon 加载失败时静默降级，避免出现破图图标
    const favImg = q('img.fav');
    if (favImg) favImg.addEventListener('error', () => favImg.remove(), { once: true });
    const webShot = q('img.webshot');
    if (webShot && st && st.qr) {
      webShot.addEventListener(
        'error',
        () => {
          if (!st || !st.qr) return;
          st.qr.ogImage = '';
          render();
        },
        { once: true }
      );
    }

    // 多媒体元素加载后补充尺寸 / 时长详细信息，并重新定位弹窗
    const mthumb = q('[data-el=mthumb]');
    if (mthumb && st && st.qr) {
      const updateImgMeta = () => {
        if (!st || !st.qr) return;
        if (mthumb.naturalWidth && mthumb.naturalHeight) {
          st.qr.dims = `${mthumb.naturalWidth}×${mthumb.naturalHeight}`;
          const mmeta = q('[data-el=mmeta]');
          if (mmeta) {
            const parts = [st.qr.mime, fmtSize(st.qr.size), st.qr.dims].filter(Boolean);
            mmeta.textContent = parts.join(' · ') || st.qr.host || '图片文件';
          }
          place();
        }
      };
      if (mthumb.complete) updateImgMeta();
      else mthumb.addEventListener('load', updateImgMeta, { once: true });
    }
    const mvideo = q('[data-el=mvideo]');
    if (mvideo && st && st.qr) {
      mvideo.addEventListener(
        'loadedmetadata',
        () => {
          if (!st || !st.qr) return;
          if (mvideo.videoWidth && mvideo.videoHeight) st.qr.dims = `${mvideo.videoWidth}×${mvideo.videoHeight}`;
          const dur = fmtDur(mvideo.duration);
          if (dur) st.qr.duration = dur;
          const mmeta = q('[data-el=mmeta]');
          if (mmeta) {
            const parts = [st.qr.mime, fmtSize(st.qr.size), st.qr.dims, st.qr.duration].filter(Boolean);
            mmeta.textContent = parts.join(' · ') || st.qr.host || '视频文件';
          }
          place();
        },
        { once: true }
      );
    }
    const maudio = q('[data-el=maudio]');
    if (maudio && st && st.qr) {
      maudio.addEventListener(
        'loadedmetadata',
        () => {
          if (!st || !st.qr) return;
          const dur = fmtDur(maudio.duration);
          if (dur) st.qr.duration = dur;
          const mmeta = q('[data-el=mmeta]');
          if (mmeta) {
            const parts = [st.qr.mime, fmtSize(st.qr.size), st.qr.duration].filter(Boolean);
            mmeta.textContent = parts.join(' · ') || st.qr.host || '音频文件';
          }
        },
        { once: true }
      );
    }

    if (pwdInput) {
      setTimeout(() => {
        try {
          pwdInput.focus();
          pwdInput.select();
        } catch {
          /* ignore */
        }
      }, 0);
    }

    async function handleMkdir() {
      const rawName = (newDirInput && newDirInput.value.trim()) || '';
      const chk =
        g.PanShareParse && g.PanShareParse.validateFolderName
          ? g.PanShareParse.validateFolderName(rawName)
          : { ok: !!rawName, name: rawName, msg: '请输入文件夹名称' };
      if (!chk.ok) {
        st.mkdirErr = chk.msg || '文件夹名不合法';
        render();
        return;
      }
      const base = st.saveDir || '/';
      st.mkdirErr = '';
      const path = `${base === '/' ? '' : base.replace(/\/+$/, '')}/${chk.name}`;
      const r = await bg('pan:mkdir', { path });
      if (!st) return;
      const d = (r && r.data) || {};
      if (!r.ok || !d.ok) {
        if (d.needLogin) {
          st.state = 'needlogin';
          st.msg = '新建目录前需要登录';
          st.afterLogin = 'dirs';
          render();
          return;
        }
        st.mkdirErr = (d && d.msg) || (r && r.error) || '新建目录失败';
        render();
        return;
      }
      await loadDirs(base);
    }

    card.addEventListener('click', async (e) => {
      const t = e.target;
      const act = t.getAttribute && t.getAttribute('data-act');

      // 删除常用路径
      const rmRecentEl = t.closest ? t.closest('[data-rm-recent]') : null;
      if (rmRecentEl) {
        e.preventDefault();
        e.stopPropagation();
        const cur = st;
        const p = rmRecentEl.getAttribute('data-rm-recent');
        const list = await g.__PANQR_API__.removeRecentDir(p);
        if (st !== cur) return;
        st.recentDirs = list;
        render();
        return;
      }

      // 进入分享内目录
      const dirEl = t.closest ? t.closest('[data-dir]') : null;
      if (dirEl) {
        e.preventDefault();
        await loadList(dirEl.getAttribute('data-dir'));
        return;
      }
      const saveDirEl = t.closest ? t.closest('[data-savedir]') : null;
      if (saveDirEl) {
        st.mkdirErr = '';
        await loadDirs(saveDirEl.getAttribute('data-savedir'));
        return;
      }
      if (!act) return;

      if (act === 'close') close();
      else if (act === 'cycleTheme') {
        const TH = g.__PANQR_THEMES__;
        if (TH && TH.nextThemeId) {
          const next = TH.nextThemeId(st.theme);
          st.theme = next;
          g.__PANQR_API__.setOptions({ theme: next });
          render();
        }
      } else if (act === 'panelBack') {
        const backCb = st && st.onBack;
        close(true);
        if (backCb) backCb();
      } else if (act === 'saveUp') {
        st.mkdirErr = '';
        await loadDirs(st.saveParent || '/');
      } else if (act === 'copy') {
        if (st.copyText) {
          navigator.clipboard.writeText(st.copyText).catch(() => {});
          st.message = '已复制到剪贴板';
          render();
        }
      } else if (act === 'copyRaw') {
        const txt = st.copyText || (st.qr && (st.qr.url || st.qr.raw)) || st.text || '';
        if (txt) {
          navigator.clipboard.writeText(txt).catch(() => {});
          st.copiedMsg = '已复制到剪贴板';
          render();
        }
      } else if (act === 'qrOpenTab') {
        const u = (st.qr && st.qr.url) || st.text || '';
        await bg('qr:openTab', { url: u });
        close();
      } else if (act === 'qrDownload') {
        await triggerQrDownload();
      } else if (act === 'qrFullscreen') {
        if (st.qr) openViewer(st.qr);
      } else if (act === 'usepwd') {
        const v = (pwdInput && pwdInput.value.trim()) || '';
        if (!v) {
          st.pwdErr = '请先输入提取码';
          render();
          return;
        }
        st.pwdConfirmed = true;
        await probe(v);
      } else if (act === 'retry') {
        await probe(st.pwd);
      } else if (act === 'editpwd') {
        st.state = 'needpwd';
        st.msg = '修改提取码';
        st.pwdErr = '';
        render();
      } else if (act === 'login') doLogin();
      else if (act === 'all') {
        st.items.forEach((i) => st.selected.add(i.fs_id));
        render();
      } else if (act === 'none') {
        st.selected.clear();
        render();
      } else if (act === 'up') {
        await loadList('/');
      } else if (act === 'next') {
        const cur = st;
        const opts = await g.__PANQR_API__.getOptions();
        if (st !== cur) return;
        st.defaultDir = opts.dirPath || '/';
        st.recentDirs = opts.recentDirs || [];
        st.state = 'savepathLoading';
        st.mkdirErr = '';
        st.saveDir = st.defaultDir || '/';
        render();
        await loadDirs(st.saveDir);
      } else if (act === 'back') {
        st.state = 'files';
        render();
      } else if (act === 'mkdir') {
        await handleMkdir();
      } else if (act === 'save') {
        await doSave();
      } else if (act === 'openpan') {
        bg('pan:reveal', { path: (st.result && st.result.target) || st.saveDir });
        close();
      }
    });

    card.addEventListener('change', (e) => {
      const cb = e.target;
      const fsid = cb.getAttribute && cb.getAttribute('data-fsid');
      if (!fsid) return;
      if (cb.checked) st.selected.add(fsid);
      else st.selected.delete(fsid);
      const selEl = card.querySelector('.row .muted');
      if (selEl) selEl.textContent = `已选 ${st.selected.size} / ${st.items.length}`;
      const nextBtn = card.querySelector('[data-act=next]');
      if (nextBtn) nextBtn.disabled = st.selected.size === 0;
    });

    card.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      if (pwdInput && e.target === pwdInput) {
        e.preventDefault();
        const v = pwdInput.value.trim();
        if (!v) {
          st.pwdErr = '请先输入提取码';
          render();
          return;
        }
        st.pwdConfirmed = true;
        probe(v);
      } else if (newDirInput && e.target === newDirInput) {
        e.preventDefault();
        handleMkdir();
      }
    });
  }

  /* ---------------- 对外 ---------------- */

  NS.open = async function open({
    anchor,
    surl,
    pwd,
    mode,
    text,
    kind,
    title,
    message,
    copyText,
    showLogin,
    embedded,
    mountEl,
    onBack,
    onClose,
  }) {
    close(true);
    closeViewer();
    const seq = ++openSeq;

    const opts = await g.__PANQR_API__.getOptions();
    if (seq !== openSeq) return;

    const h = document.createElement('div');
    h.id = embedded ? '__panqr_subpage_host__' : '__panqr_pop_host__';
    if (embedded && mountEl) {
      mountEl.innerHTML = '';
      mountEl.appendChild(h);
    } else {
      document.documentElement.appendChild(h);
    }
    h.attachShadow({ mode: 'open' });

    st = {
      h,
      embedded: !!(embedded && mountEl),
      anchor: anchor || null,
      surl: surl || '',
      pwd: pwd || '',
      pwdFromQr: !!pwd && !embedded,
      mode: mode || 'auto',
      text: text || '',
      title: title || '',
      message: message || '',
      copyText: copyText || '',
      showLogin: !!showLogin,
      dir: '/',
      selected: new Set(),
      defaultDir: opts.dirPath || '/',
      saveDir: opts.dirPath || '/',
      recentDirs: opts.recentDirs || [],
      theme: opts.theme || 'DEFAULT',
      customTheme: opts.customTheme || null,
      state: 'loading',
      onBack: onBack || null,
      onClose: onClose || null,
    };
    st.html = listHtml;
    st.bind = bind;

    if (!st.embedded) {
      // 悬浮小窗：点页面其它位置或按 Esc 关闭
      st.onOutside = (e) => {
        if (!st) return;
        const path = e.composedPath ? e.composedPath() : [];
        if (path.includes(h)) return;
        close();
      };
      st.onKey = (e) => {
        if (e.key === 'Escape') close();
      };
      setTimeout(() => {
        if (!st || st.embedded) return;
        document.addEventListener('pointerdown', st.onOutside, true);
        document.addEventListener('keydown', st.onKey, true);
      }, 0);
    }

    if (kind === 'message') {
      st.state = 'message';
      render();
      return;
    }

    if (kind === 'qr') {
      await inspectGenericQr(st.text);
      return;
    }

    render();

    if (!st.surl) {
      st.state = 'invalid';
      st.msg = '没有解析到分享链接';
      render();
      return;
    }

    // 严格按流程图：先探测"链接是否有效 / 是否要提取码"，通过了才列文件
    await probe(st.pwd || '');
  };

  NS.openInPanel = function openInPanel(opts) {
    return NS.open({ ...(opts || {}), embedded: true });
  };
  NS.close = close;
  NS.closeViewer = closeViewer;
  NS.isOpen = () => !!st;
  NS.isEmbeddedOpen = () => !!(st && st.embedded);
  NS.isViewerOpen = () => !!viewer;

  try {
    if (g.__PANQR_API__ && g.__PANQR_API__.api && g.__PANQR_API__.api.storage) {
      g.__PANQR_API__.api.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local' || !st) return;
        if (changes.theme || changes.customTheme) {
          const cur = st;
          g.__PANQR_API__.getOptions().then((opts) => {
            if (st !== cur) return;
            st.theme = opts.theme || 'DEFAULT';
            st.customTheme = opts.customTheme || null;
            render();
          });
        }
      });
    }
  } catch {
    /* ignore */
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
