'use strict';
/**
 * 截图框选层：全屏截图 + 拖拽框选 + jsQR 解码
 * 对外：__PANQR_OVERLAY__.open(dataUrl, cb)  cb({cancelled, text, rect})
 */
(function (g) {
  const NS = (g.__PANQR_OVERLAY__ = g.__PANQR_OVERLAY__ || {});
  let state = null;

  const CSS = `
  .ov { position: fixed; inset: 0; z-index: 2147483646; cursor: crosshair; background: #0b1220;
    user-select: none; font: 12px/1.5 -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; }
  .ov .shot { position: absolute; left: 0; top: 0; width: 100vw; height: 100vh; object-fit: fill;
    pointer-events: none; }
  .ov .sel { position: absolute; border: 2px solid #2b6cff; box-shadow: 0 0 0 9999px rgba(8,12,20,.55);
    display: none; pointer-events: none; }
  .ov .size { position: absolute; color: #fff; font: 11px/1 ui-monospace, Consolas, monospace;
    background: rgba(43,108,255,.92); padding: 2px 5px; border-radius: 4px; display: none; pointer-events: none; }
  .ov .hint { position: absolute; left: 50%; transform: translateX(-50%); top: 16px; color: #e2e8f0;
    background: rgba(15,23,42,.8); padding: 6px 12px; border-radius: 999px; white-space: nowrap; }
  .ov .bar { position: absolute; left: 50%; transform: translateX(-50%); bottom: 20px; display: flex;
    gap: 8px; align-items: center; padding: 8px 12px; border-radius: 999px; background: rgba(15,23,42,.94);
    color: #e2e8f0; box-shadow: 0 10px 30px rgba(0,0,0,.45); }
  .ov .bar button { border: none; border-radius: 999px; padding: 6px 12px; font-size: 12px; font-weight: 600; cursor: pointer; }
  .ov .bar .full { background: #334155; color: #e2e8f0; }
  .ov .bar .cancel { background: transparent; color: #94a3b8; }
  .ov .err { position: absolute; left: 50%; top: 56px; transform: translateX(-50%); color: #fecaca;
    background: rgba(127,29,29,.92); padding: 6px 12px; border-radius: 8px; display: none; }
  `;

  function ensureHost() {
    let host = document.getElementById('__panqr_ov_host__');
    if (!host) {
      host = document.createElement('div');
      host.id = '__panqr_ov_host__';
      document.documentElement.appendChild(host);
      host.attachShadow({ mode: 'open' });
    }
    return host.shadowRoot;
  }

  function close() {
    if (!state) return;
    document.removeEventListener('keydown', state.onKey, true);
    try {
      state.el.remove();
      state.host.remove();
    } catch {
      /* ignore */
    }
    state = null;
  }

  function finish(out) {
    const cb = state && state.cb;
    close();
    if (cb) cb(out);
  }

  function setRect(r) {
    if (!state) return;
    state.rect = r;
    const sel = state.sel;
    const size = state.size;
    sel.style.display = 'block';
    sel.style.left = r.x + 'px';
    sel.style.top = r.y + 'px';
    sel.style.width = r.w + 'px';
    sel.style.height = r.h + 'px';
    size.style.display = 'block';
    size.textContent = `${Math.round(r.w)}×${Math.round(r.h)}`;
    size.style.left = r.x + Math.min(r.w, 200) + 6 + 'px';
    size.style.top = Math.max(0, r.y - 20) + 'px';
  }

  function tryDecodeCanvas(lib, base, w, h, smooth) {
    if (w < 8 || h < 8 || w > 2600 || h > 2600) return '';
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = smooth;
    ctx.drawImage(base, 0, 0, w, h);
    let data;
    try {
      data = ctx.getImageData(0, 0, w, h);
    } catch {
      return '';
    }
    const r = lib(data.data, w, h, { inversionAttempts: 'attemptBoth' });
    return r && r.data ? r.data : '';
  }

  async function decodeQr(img, rect) {
    const lib = window.jsQR || (typeof jsQR !== 'undefined' ? jsQR : null);
    const QD = g.__PANQR_DECODER__;
    if (!lib || !img.naturalWidth) return '';
    const viewW = Math.max(1, (state && state.el && state.el.clientWidth) || window.innerWidth);
    const viewH = Math.max(1, (state && state.el && state.el.clientHeight) || window.innerHeight);
    const dprX = img.naturalWidth / viewW;
    const dprY = img.naturalHeight / viewH;
    const padX = Math.max(4, rect.w * 0.08);
    const padY = Math.max(4, rect.h * 0.08);
    const sx = Math.max(0, Math.round((rect.x - padX) * dprX));
    const sy = Math.max(0, Math.round((rect.y - padY) * dprY));
    const sw = Math.min(img.naturalWidth - sx, Math.round((rect.w + padX * 2) * dprX));
    const sh = Math.min(img.naturalHeight - sy, Math.round((rect.h + padY * 2) * dprY));
    if (sw < 8 || sh < 8) return '';

    const base = document.createElement('canvas');
    base.width = sw;
    base.height = sh;
    base.getContext('2d', { willReadFrequently: true }).drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);

    // 1) 若浏览器支持原生 BarcodeDetector（Chrome/Edge 部分平台），优先瞬时识别
    if (QD && QD.tryNativeBarcodeDetector) {
      const nativeHit = await QD.tryNativeBarcodeDetector(base);
      if (nativeHit) return nativeHit;
    }

    // 2) 极速标准路径（4K 缩放 + 原尺寸 + 小图放大）
    if (sw > 2600 || sh > 2600) {
      const fit = 2400 / Math.max(sw, sh);
      const hit = tryDecodeCanvas(lib, base, Math.round(sw * fit), Math.round(sh * fit), true);
      if (hit) return hit;
    }

    for (const scale of [1, 2, 3]) {
      const w = Math.round(sw * scale);
      const h = Math.round(sh * scale);
      if (w > 2200 || h > 2200) break;
      const hit = tryDecodeCanvas(lib, base, w, h, scale > 1);
      if (hit) return hit;
    }

    if (sw > 800 || sh > 800) {
      const hit = tryDecodeCanvas(lib, base, Math.round(sw * 0.5), Math.round(sh * 0.5), true);
      if (hit) return hit;
    }

    // 3) 异形 / 美化二维码增强管线（圆点、Chrome 小恐龙、彩色渐变、反色、不均匀背景、紧裁切、倾斜等）
    if (QD && QD.decodeFromRgba) {
      let srcCanvas = base;
      if (sw > 900 || sh > 900) {
        const ratio = 900 / Math.max(sw, sh);
        const c = document.createElement('canvas');
        c.width = Math.max(48, Math.round(sw * ratio));
        c.height = Math.max(48, Math.round(sh * ratio));
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(base, 0, 0, c.width, c.height);
        srcCanvas = c;
      }
      try {
        const imgData = srcCanvas
          .getContext('2d', { willReadFrequently: true })
          .getImageData(0, 0, srcCanvas.width, srcCanvas.height);
        const hit = QD.decodeFromRgba(imgData.data, srcCanvas.width, srcCanvas.height, lib, { maxMs: 1800 });
        if (hit) return hit;
      } catch {
        /* ignore */
      }
    }

    return '';
  }

  async function tryRect(rect) {
    const cur = state;
    if (!cur || cur.decoding) return false;
    cur.decoding = true;
    cur.err.style.display = 'none';
    const prevHint = cur.hint ? cur.hint.textContent : '';
    if (cur.hint) cur.hint.textContent = (cur.themeMeta && cur.themeMeta.overlayDecoding) || '正在识别二维码（含异形码增强）…';
    // 让出一帧确保提示文字渲染
    await new Promise((r) => setTimeout(r, 16));
    if (state !== cur) return false;

    let text = '';
    try {
      text = await decodeQr(cur.img, rect);
    } finally {
      if (state === cur) {
        cur.decoding = false;
        if (cur.hint && prevHint) cur.hint.textContent = prevHint;
      }
    }
    if (state !== cur) return false;
    if (text) {
      finish({ cancelled: false, text, rect });
      return true;
    }
    cur.err.textContent = '没识别到二维码：请框紧二维码区域（尽量含白边），或放大页面后再试（Esc 取消）';
    cur.err.style.display = 'block';
    return false;
  }

  NS.open = function open(dataUrl, cb) {
    close();
    const host = document.createElement('div');
    host.id = '__panqr_ov_host__';
    document.documentElement.appendChild(host);
    const sr = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = CSS;
    sr.appendChild(style);
    const themeStyle = document.createElement('style');
    themeStyle.className = 'theme-style';
    sr.appendChild(themeStyle);

    const el = document.createElement('div');
    el.className = 'ov';
    el.innerHTML = `
      <img class="shot" alt="" />
      <div class="sel"></div><div class="size"></div>
      <div class="hint">拖拽框选二维码 · Esc 取消 · Enter 识别选区</div>
      <div class="err"></div>
      <div class="bar">
        <button class="full">整屏识别</button>
        <button class="cancel">取消</button>
      </div>`;
    sr.appendChild(el);

    const img = el.querySelector('img.shot');
    img.src = dataUrl;

    const cur = {
      host,
      el,
      img,
      cb,
      rect: null,
      drag: null,
      sel: el.querySelector('.sel'),
      size: el.querySelector('.size'),
      hint: el.querySelector('.hint'),
      err: el.querySelector('.err'),
      decoding: false,
      themeMeta: null,
      onKey: null,
    };
    state = cur;

    const TH = g.__PANQR_THEMES__;
    const A = g.__PANQR_API__;
    if (TH && A && A.getOptions) {
      A.getOptions().then((opts) => {
        if (state !== cur) return;
        const meta = TH.getThemeMeta(opts.theme, opts.customTheme, A.assetUrl);
        cur.themeMeta = meta;
        themeStyle.textContent = TH.buildOverlayCss(opts.theme, opts.customTheme);
        if (!cur.decoding && cur.hint && meta.overlayHint) cur.hint.textContent = meta.overlayHint;
        const fullBtn = el.querySelector('.full');
        const cancelBtn = el.querySelector('.cancel');
        if (fullBtn && meta.overlayFull) fullBtn.textContent = meta.overlayFull;
        if (cancelBtn && meta.overlayCancel) cancelBtn.textContent = meta.overlayCancel;
      });
    }

    el.querySelector('.cancel').addEventListener('click', () => finish({ cancelled: true }));
    el.querySelector('.full').addEventListener('click', () => {
      const r = { x: 0, y: 0, w: window.innerWidth, h: window.innerHeight };
      setRect(r);
      const go = () => tryRect(r);
      if (img.complete && img.naturalWidth) go();
      else img.addEventListener('load', go, { once: true });
    });

    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('.bar')) return;
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      state.drag = { x0: e.clientX, y0: e.clientY };
      setRect({ x: e.clientX, y: e.clientY, w: 0, h: 0 });
      state.err.style.display = 'none';
    });
    el.addEventListener('pointermove', (e) => {
      if (!state || !state.drag) return;
      const { x0, y0 } = state.drag;
      setRect({
        x: Math.min(x0, e.clientX),
        y: Math.min(y0, e.clientY),
        w: Math.abs(e.clientX - x0),
        h: Math.abs(e.clientY - y0),
      });
    });
    el.addEventListener('pointerup', (e) => {
      if (!state || !state.drag) return;
      try {
        if (el.hasPointerCapture && el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      state.drag = null;
      const r = state.rect;
      if (!r || r.w < 8 || r.h < 8) {
        state.sel.style.display = 'none';
        state.size.style.display = 'none';
        state.rect = null;
        return;
      }
      const go = () => {
        if (state && state.rect === r) tryRect(r);
      };
      if (img.complete && img.naturalWidth) go();
      else img.addEventListener('load', go, { once: true });
    });
    el.addEventListener('pointercancel', () => {
      if (state) state.drag = null;
    });
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      finish({ cancelled: true });
    });

    state.onKey = (e) => {
      if (!state) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finish({ cancelled: true });
      } else if (e.key === 'Enter' && state.rect) {
        e.preventDefault();
        e.stopPropagation();
        tryRect(state.rect);
      }
    };
    document.addEventListener('keydown', state.onKey, true);
  };

  NS.close = close;
  NS.isOpen = () => !!state;
})(typeof globalThis !== 'undefined' ? globalThis : this);
