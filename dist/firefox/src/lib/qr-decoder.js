/**
 * 异形 / 美化二维码增强解码器（纯 JS，零外部依赖，兼容 Chrome / Edge / Firefox）
 *
 * 针对以下常见异形二维码做多阶段视觉预处理后再送入 jsQR（浏览器支持时优先尝试原生 BarcodeDetector）：
 * 1. 圆点/菱形/液态点阵码（如 Chrome 小恐龙二维码）：方形核暗膨胀(min) + 闭运算 + 模糊多偏置阈值，将圆点融合为标准方块
 * 2. 中心 Logo / 小恐龙遮挡：中心区域纯白掩膜重试，避免 Logo 纹理被误判为定位/对齐图案
 * 3. 彩色/渐变/低对比度码（如黄底白字、彩虹渐变）：背景色距离通道 + RGB 最小值通道提取
 * 4. 深色模式反色点阵码：暗背景自动反相后再做点阵融合
 * 5. 不均匀光照/海报渐变背景：Bradley-Roth 积分图局部自适应二值化 + 点阵融合
 * 6. 紧裁切无静区：自动补白静区边框
 * 7. 倾斜/旋转二维码：多角度旋转兜底
 */
(function (g) {
  'use strict';

  let cachedDetector = undefined;

  async function tryNativeBarcodeDetector(source) {
    if (cachedDetector === false) return '';
    try {
      if (cachedDetector === undefined) {
        if (typeof g.BarcodeDetector !== 'function') {
          cachedDetector = false;
          return '';
        }
        if (typeof g.BarcodeDetector.getSupportedFormats === 'function') {
          const fmts = await g.BarcodeDetector.getSupportedFormats();
          if (!Array.isArray(fmts) || !fmts.includes('qr_code')) {
            cachedDetector = false;
            return '';
          }
        }
        cachedDetector = new g.BarcodeDetector({ formats: ['qr_code'] });
      }
      const list = await cachedDetector.detect(source);
      if (Array.isArray(list)) {
        for (const item of list) {
          if (item && item.rawValue) return String(item.rawValue);
        }
      }
    } catch {
      /* 不支持或当前帧未检出，静默回退到纯 JS 增强管线 */
    }
    return '';
  }

  function runJsQR(jsQR, rgba, w, h, dontInvert) {
    if (!jsQR || w < 12 || h < 12) return '';
    try {
      const r = jsQR(rgba, w, h, { inversionAttempts: dontInvert ? 'dontInvert' : 'attemptBoth' });
      return r && r.data ? String(r.data) : '';
    } catch {
      return '';
    }
  }

  /** 估算四周边缘背景色（中位数 RGB 与亮度） */
  function estimateBorderColor(rgba, w, h) {
    const rs = [];
    const gs = [];
    const bs = [];
    const stepX = Math.max(1, Math.floor(w / 40));
    const stepY = Math.max(1, Math.floor(h / 40));
    const pushPx = (x, y) => {
      const i = (y * w + x) * 4;
      rs.push(rgba[i]);
      gs.push(rgba[i + 1]);
      bs.push(rgba[i + 2]);
    };
    for (let x = 0; x < w; x += stepX) {
      pushPx(x, 0);
      pushPx(x, h - 1);
      if (h > 4) {
        pushPx(x, 1);
        pushPx(x, h - 2);
      }
    }
    for (let y = 0; y < h; y += stepY) {
      pushPx(0, y);
      pushPx(w - 1, y);
    }
    let brightCnt = 0;
    let darkCnt = 0;
    for (let i = 0; i < rs.length; i += 1) {
      const y = 0.299 * rs[i] + 0.587 * gs[i] + 0.114 * bs[i];
      if (y > 180) brightCnt += 1;
      else if (y < 80) darkCnt += 1;
    }
    const pick = (arr, pct) => {
      if (!arr.length) return 255;
      arr.sort((a, b) => a - b);
      return arr[Math.min(arr.length - 1, Math.floor(arr.length * pct))];
    };
    // 若边框同时包含大量明暗像素，说明是紧裁切（无静区），优先取偏亮背景色作为静区填充
    const isTight = rs.length > 0 && brightCnt / rs.length >= 0.2 && darkCnt / rs.length >= 0.2;
    const pct = isTight && brightCnt >= darkCnt * 0.7 ? 0.85 : 0.5;
    const r = pick(rs, pct);
    const gr = pick(gs, pct);
    const b = pick(bs, pct);
    const luma = Math.round(0.299 * r + 0.587 * gr + 0.114 * b);
    return { r, g: gr, b, luma };
  }

  /** 四周补静区边框 */
  function padRgba(rgba, w, h, pad, bg) {
    const p = Math.max(0, Math.round(pad));
    if (!p) return { data: rgba, width: w, height: h };
    const nw = w + p * 2;
    const nh = h + p * 2;
    const out = new Uint8ClampedArray(nw * nh * 4);
    const br = bg ? bg.r : 255;
    const bgc = bg ? bg.g : 255;
    const bb = bg ? bg.b : 255;
    for (let i = 0; i < nw * nh; i += 1) {
      const o = i * 4;
      out[o] = br;
      out[o + 1] = bgc;
      out[o + 2] = bb;
      out[o + 3] = 255;
    }
    for (let y = 0; y < h; y += 1) {
      const srcOff = y * w * 4;
      const dstOff = ((y + p) * nw + p) * 4;
      out.set(rgba.subarray(srcOff, srcOff + w * 4), dstOff);
    }
    return { data: out, width: nw, height: nh };
  }

  /** 双线性缩放 RGBA */
  function resizeRgba(rgba, sw, sh, dw, dh) {
    if (sw === dw && sh === dh) return { data: rgba, width: sw, height: sh };
    const out = new Uint8ClampedArray(dw * dh * 4);
    const xRatio = sw / dw;
    const yRatio = sh / dh;
    for (let y = 0; y < dh; y += 1) {
      const sy = Math.min(sh - 1, Math.max(0, (y + 0.5) * yRatio - 0.5));
      const y0 = Math.floor(sy);
      const y1 = Math.min(sh - 1, y0 + 1);
      const fy = sy - y0;
      const fy1 = 1 - fy;
      for (let x = 0; x < dw; x += 1) {
        const sx = Math.min(sw - 1, Math.max(0, (x + 0.5) * xRatio - 0.5));
        const x0 = Math.floor(sx);
        const x1 = Math.min(sw - 1, x0 + 1);
        const fx = sx - x0;
        const fx1 = 1 - fx;
        const w00 = fx1 * fy1;
        const w10 = fx * fy1;
        const w01 = fx1 * fy;
        const w11 = fx * fy;
        const i00 = (y0 * sw + x0) * 4;
        const i10 = (y0 * sw + x1) * 4;
        const i01 = (y1 * sw + x0) * 4;
        const i11 = (y1 * sw + x1) * 4;
        const o = (y * dw + x) * 4;
        out[o] = rgba[i00] * w00 + rgba[i10] * w10 + rgba[i01] * w01 + rgba[i11] * w11;
        out[o + 1] = rgba[i00 + 1] * w00 + rgba[i10 + 1] * w10 + rgba[i01 + 1] * w01 + rgba[i11 + 1] * w11;
        out[o + 2] = rgba[i00 + 2] * w00 + rgba[i10 + 2] * w10 + rgba[i01 + 2] * w01 + rgba[i11 + 2] * w11;
        out[o + 3] = 255;
      }
    }
    return { data: out, width: dw, height: dh };
  }

  /** 灰度图转 RGBA */
  function grayToRgba(gray, w, h) {
    const out = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i += 1) {
      const v = gray[i];
      const o = i * 4;
      out[o] = v;
      out[o + 1] = v;
      out[o + 2] = v;
      out[o + 3] = 255;
    }
    return out;
  }

  /** 提取多通道灰度图：标准亮度（暗背景自动反相）、背景色距离、RGB 最小值 */
  function extractChannels(rgba, w, h, bg) {
    const n = w * h;
    const luma = new Uint8Array(n);
    const bgDist = new Uint8Array(n);
    const minRgb = new Uint8Array(n);
    let maxDist = 1;
    let colorSpreadSum = 0;
    const rawDist = new Uint16Array(n);
    const invertDark = bg.luma < 120;

    for (let i = 0; i < n; i += 1) {
      const o = i * 4;
      const r = rgba[o];
      const gr = rgba[o + 1];
      const b = rgba[o + 2];
      const y = (77 * r + 150 * gr + 29 * b) >> 8;
      luma[i] = invertDark ? 255 - y : y;

      const mn = r < gr ? (r < b ? r : b) : (gr < b ? gr : b);
      const mx = r > gr ? (r > b ? r : b) : (gr > b ? gr : b);
      minRgb[i] = invertDark ? 255 - mx : mn;
      colorSpreadSum += mx - mn;

      const d = Math.abs(r - bg.r) + Math.abs(gr - bg.g) + Math.abs(b - bg.b);
      rawDist[i] = d;
      if (d > maxDist) maxDist = d;
    }

    const scale = 255 / maxDist;
    for (let i = 0; i < n; i += 1) {
      const v = Math.round(rawDist[i] * scale);
      bgDist[i] = 255 - (v > 255 ? 255 : v);
    }

    const isColorful = colorSpreadSum / n > 10;
    return { luma, bgDist, minRgb, isColorful, invertDark };
  }

  /** Otsu 大津法自动阈值 */
  function otsuThreshold(gray) {
    const hist = new Uint32Array(256);
    const n = gray.length;
    for (let i = 0; i < n; i += 1) hist[gray[i]] += 1;
    let sum = 0;
    for (let i = 0; i < 256; i += 1) sum += i * hist[i];
    let sumB = 0;
    let wB = 0;
    let maxVar = -1;
    let thresh = 128;
    for (let t = 0; t < 256; t += 1) {
      wB += hist[t];
      if (!wB) continue;
      const wF = n - wB;
      if (!wF) break;
      sumB += t * hist[t];
      const mB = sumB / wB;
      const mF = (sum - sumB) / wF;
      const diff = mB - mF;
      const between = wB * wF * diff * diff;
      if (between > maxVar) {
        maxVar = between;
        thresh = t;
      }
    }
    return thresh;
  }

  /** 按给定阈值二值化（< thresh 为黑 0，否则白 255） */
  function binarize(gray, thresh) {
    const t = Math.max(1, Math.min(254, Math.round(thresh)));
    const out = new Uint8Array(gray.length);
    for (let i = 0; i < gray.length; i += 1) {
      out[i] = gray[i] < t ? 0 : 255;
    }
    return out;
  }

  /** 可分离盒式模糊 */
  function boxBlur(gray, w, h, radius) {
    const r = Math.max(1, Math.round(radius));
    const tmp = new Uint8Array(w * h);
    const out = new Uint8Array(w * h);

    for (let y = 0; y < h; y += 1) {
      const row = y * w;
      let acc = 0;
      let cnt = 0;
      for (let x = 0; x <= r && x < w; x += 1) {
        acc += gray[row + x];
        cnt += 1;
      }
      for (let x = 0; x < w; x += 1) {
        tmp[row + x] = Math.round(acc / cnt);
        const addX = x + r + 1;
        if (addX < w) {
          acc += gray[row + addX];
          cnt += 1;
        }
        const remX = x - r;
        if (remX >= 0) {
          acc -= gray[row + remX];
          cnt -= 1;
        }
      }
    }

    for (let x = 0; x < w; x += 1) {
      let acc = 0;
      let cnt = 0;
      for (let y = 0; y <= r && y < h; y += 1) {
        acc += tmp[y * w + x];
        cnt += 1;
      }
      for (let y = 0; y < h; y += 1) {
        out[y * w + x] = Math.round(acc / cnt);
        const addY = y + r + 1;
        if (addY < h) {
          acc += tmp[addY * w + x];
          cnt += 1;
        }
        const remY = y - r;
        if (remY >= 0) {
          acc -= tmp[remY * w + x];
          cnt -= 1;
        }
      }
    }
    return out;
  }

  /** 可分离方形核暗膨胀（min 滤波：将圆点/菱形扩展并融合成实心方块） */
  function morphMin(gray, w, h, radius) {
    const r = Math.max(1, Math.round(radius));
    const tmp = new Uint8Array(w * h);
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y += 1) {
      const row = y * w;
      for (let x = 0; x < w; x += 1) {
        const x0 = x - r > 0 ? x - r : 0;
        const x1 = x + r < w - 1 ? x + r : w - 1;
        let m = 255;
        for (let k = x0; k <= x1; k += 1) {
          const v = gray[row + k];
          if (v < m) m = v;
        }
        tmp[row + x] = m;
      }
    }
    for (let y = 0; y < h; y += 1) {
      const y0 = y - r > 0 ? y - r : 0;
      const y1 = y + r < h - 1 ? y + r : h - 1;
      for (let x = 0; x < w; x += 1) {
        let m = 255;
        for (let k = y0; k <= y1; k += 1) {
          const v = tmp[k * w + x];
          if (v < m) m = v;
        }
        out[y * w + x] = m;
      }
    }
    return out;
  }

  /** 可分离方形核暗腐蚀（max 滤波） */
  function morphMax(gray, w, h, radius) {
    const r = Math.max(1, Math.round(radius));
    const tmp = new Uint8Array(w * h);
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y += 1) {
      const row = y * w;
      for (let x = 0; x < w; x += 1) {
        const x0 = x - r > 0 ? x - r : 0;
        const x1 = x + r < w - 1 ? x + r : w - 1;
        let m = 0;
        for (let k = x0; k <= x1; k += 1) {
          const v = gray[row + k];
          if (v > m) m = v;
        }
        tmp[row + x] = m;
      }
    }
    for (let y = 0; y < h; y += 1) {
      const y0 = y - r > 0 ? y - r : 0;
      const y1 = y + r < h - 1 ? y + r : h - 1;
      for (let x = 0; x < w; x += 1) {
        let m = 0;
        for (let k = y0; k <= y1; k += 1) {
          const v = tmp[k * w + x];
          if (v > m) m = v;
        }
        out[y * w + x] = m;
      }
    }
    return out;
  }

  /** 形态学闭运算（先暗膨胀再暗腐蚀，填补相邻圆点间缝隙且尽量保持模块尺寸） */
  function morphClose(gray, w, h, radius) {
    return morphMax(morphMin(gray, w, h, radius), w, h, radius);
  }

  /** Bradley-Roth 积分图局部自适应二值化（抗渐变背景、阴影与反光） */
  function adaptiveThreshold(gray, w, h, winRadius, tRatio) {
    const integral = new Float64Array((w + 1) * (h + 1));
    const stride = w + 1;
    for (let y = 0; y < h; y += 1) {
      let rowSum = 0;
      const gRow = y * w;
      const iCur = (y + 1) * stride;
      const iPrev = y * stride;
      for (let x = 0; x < w; x += 1) {
        rowSum += gray[gRow + x];
        integral[iCur + x + 1] = integral[iPrev + x + 1] + rowSum;
      }
    }
    const out = new Uint8Array(w * h);
    const factor = 1 - tRatio;
    const r = Math.max(4, Math.round(winRadius));
    for (let y = 0; y < h; y += 1) {
      const y0 = y - r > 0 ? y - r : 0;
      const y1 = y + r < h - 1 ? y + r : h - 1;
      const rowOff = y * w;
      for (let x = 0; x < w; x += 1) {
        const x0 = x - r > 0 ? x - r : 0;
        const x1 = x + r < w - 1 ? x + r : w - 1;
        const count = (x1 - x0 + 1) * (y1 - y0 + 1);
        const sum =
          integral[(y1 + 1) * stride + (x1 + 1)] -
          integral[y0 * stride + (x1 + 1)] -
          integral[(y1 + 1) * stride + x0] +
          integral[y0 * stride + x0];
        out[rowOff + x] = gray[rowOff + x] * count < sum * factor ? 0 : 255;
      }
    }
    return out;
  }

  /** 遮蔽中心 Logo / 小恐龙区域为纯白，避免干扰定位图案匹配 */
  function maskCenter(gray, w, h, frac) {
    const out = new Uint8Array(gray);
    const mw = Math.round(w * frac);
    const mh = Math.round(h * frac);
    const x0 = Math.round((w - mw) / 2);
    const y0 = Math.round((h - mh) / 2);
    for (let y = y0; y < y0 + mh; y += 1) {
      const row = y * w;
      for (let x = x0; x < x0 + mw; x += 1) out[row + x] = 255;
    }
    return out;
  }

  /** 旋转灰度图（用于倾斜海报二维码兜底） */
  function rotateGray(gray, w, h, deg) {
    const rad = (deg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const out = new Uint8Array(w * h);
    out.fill(255);
    const cx = w / 2;
    const cy = h / 2;
    for (let y = 0; y < h; y += 1) {
      const dy = y - cy;
      const row = y * w;
      for (let x = 0; x < w; x += 1) {
        const dx = x - cx;
        const sx = Math.round(dx * cos + dy * sin + cx);
        const sy = Math.round(-dx * sin + dy * cos + cy);
        if (sx >= 0 && sy >= 0 && sx < w && sy < h) {
          out[row + x] = gray[sy * w + sx];
        }
      }
    }
    return out;
  }

  /** 对单个已归一化（黑字白底）灰度通道尝试：点阵暗膨胀、模糊融合、闭运算、Otsu 与中心 Logo 遮蔽 */
  function tryChannelPipeline(jsQR, gray, w, h, deadline) {
    const expired = () => deadline && Date.now() > deadline;
    // 归一化通道已是黑码白底，使用 dontInvert 可提速 ~2 倍
    const tryBin = (bin) => runJsQR(jsQR, grayToRgba(bin, w, h), w, h, true);

    // 1) 高命中率优先：方形核暗膨胀（圆点/菱形/点阵定位眼 -> 实心方块）
    const d1 = morphMin(gray, w, h, 1);
    const td1 = otsuThreshold(d1);
    let hit = tryBin(binarize(d1, td1));
    if (hit || expired()) return hit;

    const d2 = morphMin(gray, w, h, 2);
    const td2 = otsuThreshold(d2);
    hit = tryBin(binarize(d2, td2));
    if (hit || expired()) return hit;

    // 2) 模糊 + 偏置阈值（平滑融合圆点、圆环定位眼与细稀疏点阵）
    const b1 = boxBlur(gray, w, h, 1);
    const tb1 = otsuThreshold(b1);
    for (const bias of [24, 48, 0]) {
      hit = tryBin(binarize(b1, tb1 + bias));
      if (hit || expired()) return hit;
    }

    // 3) 原始 Otsu 与闭运算（常规低对比度 / 彩色码 / 粗圆点）
    const t0 = otsuThreshold(gray);
    for (const bias of [0, 28, -24]) {
      hit = tryBin(binarize(gray, t0 + bias));
      if (hit || expired()) return hit;
    }

    const c1 = morphClose(gray, w, h, 1);
    hit = tryBin(binarize(c1, otsuThreshold(c1)));
    if (hit || expired()) return hit;

    // 4) 更大核膨胀与模糊（极细稀疏圆点 r≈0.30~0.35 / 点阵化定位眼）
    const d3 = morphMin(gray, w, h, 3);
    hit = tryBin(binarize(d3, otsuThreshold(d3)));
    if (hit || expired()) return hit;

    const b2 = boxBlur(gray, w, h, 2);
    const tb2 = otsuThreshold(b2);
    for (const bias of [32, 58, 0]) {
      hit = tryBin(binarize(b2, tb2 + bias));
      if (hit || expired()) return hit;
    }

    // 5) 中心 Logo / 小恐龙遮蔽重试
    for (const src of [d1, d2, b1]) {
      const ts = otsuThreshold(src);
      hit = tryBin(maskCenter(binarize(src, ts), w, h, 0.25));
      if (hit || expired()) return hit;
    }

    return '';
  }

  /** 对指定工作尺寸跑完整增强管线 */
  function runAtSize(jsQR, rgba, w, h, targetMax, includeAdaptive, deadline) {
    const expired = () => deadline && Date.now() > deadline;
    const maxSide = Math.max(w, h);
    let work = { data: rgba, width: w, height: h };
    if (targetMax && Math.abs(maxSide - targetMax) > 28) {
      const ratio = targetMax / maxSide;
      work = resizeRgba(rgba, w, h, Math.max(48, Math.round(w * ratio)), Math.max(48, Math.round(h * ratio)));
    }
    const bg = estimateBorderColor(work.data, work.width, work.height);
    const pad = Math.max(12, Math.round(Math.min(work.width, work.height) * 0.1));
    const padded = padRgba(work.data, work.width, work.height, pad, bg);
    const pw = padded.width;
    const ph = padded.height;

    const ch = extractChannels(padded.data, pw, ph, bg);
    const channels = [ch.luma, ch.bgDist];
    if (ch.isColorful) channels.push(ch.minRgb);

    for (const gCh of channels) {
      const hit = tryChannelPipeline(jsQR, gCh, pw, ph, deadline);
      if (hit || expired()) return hit;
    }

    if (includeAdaptive && !expired()) {
      const winR = Math.max(10, Math.round(Math.min(pw, ph) / 9));
      for (const gCh of [ch.luma, ch.bgDist]) {
        for (const tRatio of [0.1, 0.18]) {
          if (expired()) return '';
          const adap = adaptiveThreshold(gCh, pw, ph, winR, tRatio);
          let hit = runJsQR(jsQR, grayToRgba(adap, pw, ph), pw, ph, true);
          if (hit) return hit;
          const adapDil = morphMin(adap, pw, ph, 1);
          hit = runJsQR(jsQR, grayToRgba(adapDil, pw, ph), pw, ph, true);
          if (hit) return hit;
          const adapDil2 = morphMin(adap, pw, ph, 2);
          hit = runJsQR(jsQR, grayToRgba(adapDil2, pw, ph), pw, ph, true);
          if (hit) return hit;
        }
      }
    }

    return '';
  }

  /**
   * 同步纯 JS 解码入口（适用于 Canvas ImageData 与 Node 单测）
   * @param {Uint8ClampedArray} rgba
   * @param {number} width
   * @param {number} height
   * @param {Function} jsQR
   * @param {{maxMs?: number}} [opts]
   * @returns {string}
   */
  function decodeFromRgba(rgba, width, height, jsQR, opts) {
    if (!rgba || !jsQR || width < 12 || height < 12) return '';
    const maxMs = (opts && opts.maxMs) || 1800;
    const deadline = Date.now() + maxMs;

    // 阶段 1：极速路径（标准二维码 < 15ms 直接命中）
    let hit = runJsQR(jsQR, rgba, width, height, false);
    if (hit) return hit;

    const bg = estimateBorderColor(rgba, width, height);
    const pad = Math.max(12, Math.round(Math.min(width, height) * 0.1));
    const paddedOrig = padRgba(rgba, width, height, pad, bg);
    hit = runJsQR(jsQR, paddedOrig.data, paddedOrig.width, paddedOrig.height, false);
    if (hit) return hit;

    // 阶段 2：优先 280px 快速工作尺寸（像素少 2.2 倍，单次耗时极低且最利于小核点阵融合）
    hit = runAtSize(jsQR, rgba, width, height, 280, true, deadline);
    if (hit || Date.now() > deadline) return hit;

    // 阶段 3：高细节工作尺寸（420px，适配高版本密集二维码）
    hit = runAtSize(jsQR, rgba, width, height, 420, true, deadline);
    if (hit || Date.now() > deadline) return hit;

    if (Math.max(width, height) < 220) {
      hit = runAtSize(jsQR, rgba, width, height, 560, false, deadline);
      if (hit || Date.now() > deadline) return hit;
    }

    // 阶段 4：倾斜二维码旋转兜底（±15° / ±30° / 45°）
    const rotTarget = 260;
    const ratio = rotTarget / Math.max(width, height);
    const small = resizeRgba(rgba, width, height, Math.max(48, Math.round(width * ratio)), Math.max(48, Math.round(height * ratio)));
    const sBg = estimateBorderColor(small.data, small.width, small.height);
    const sPad = padRgba(small.data, small.width, small.height, Math.round(rotTarget * 0.14), sBg);
    const sCh = extractChannels(sPad.data, sPad.width, sPad.height, sBg);
    const fused = morphMin(sCh.luma, sPad.width, sPad.height, 1);
    const fusedBin = binarize(fused, otsuThreshold(fused));
    for (const deg of [15, -15, 30, -30, 45]) {
      if (Date.now() > deadline) break;
      const rot = rotateGray(fusedBin, sPad.width, sPad.height, deg);
      hit = runJsQR(jsQR, grayToRgba(rot, sPad.width, sPad.height), sPad.width, sPad.height, true);
      if (hit) return hit;
    }

    return '';
  }

  /** 浏览器异步入口：优先原生 BarcodeDetector，未命中则走纯 JS 异形码增强管线 */
  async function decodeCanvasAsync(canvas, jsQR) {
    if (!canvas || !canvas.width || !canvas.height) return '';
    const nativeHit = await tryNativeBarcodeDetector(canvas);
    if (nativeHit) return nativeHit;
    let imgData;
    try {
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    } catch {
      return '';
    }
    return decodeFromRgba(imgData.data, canvas.width, canvas.height, jsQR);
  }

  const api = {
    decodeFromRgba,
    decodeCanvasAsync,
    tryNativeBarcodeDetector,
    estimateBorderColor,
    extractChannels,
    otsuThreshold,
    morphMin,
    morphClose,
    boxBlur,
    adaptiveThreshold,
    maskCenter,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.__PANQR_DECODER__ = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
