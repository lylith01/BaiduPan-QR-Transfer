/**
 * 通用二维码内容分类、网页元信息解析与下载文件名规整（纯函数，无浏览器 API 依赖）
 * 供 background.js / popover.js / ui.js 共用，同时支持 Node 单元测试。
 */
(function (g) {
  'use strict';

  const IMAGE_EXTS = new Set([
    'jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg', 'avif', 'ico', 'apng', 'jfif',
  ]);
  const VIDEO_EXTS = new Set([
    'mp4', 'webm', 'mov', 'm4v', 'ogv', 'mkv', 'avi', 'flv', 'wmv', '3gp',
  ]);
  const AUDIO_EXTS = new Set([
    'mp3', 'wav', 'ogg', 'oga', 'm4a', 'flac', 'aac', 'opus', 'wma',
  ]);
  const DOWNLOAD_EXTS = new Set([
    'zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'xz', 'zst',
    'exe', 'msi', 'dmg', 'pkg', 'apk', 'ipa', 'deb', 'rpm', 'appimage',
    'iso', 'img', 'bin', 'crx', 'xpi',
    'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'epub', 'mobi',
    'torrent', 'csv', 'rtf', 'wps', 'ofd',
  ]);

  const DOWNLOAD_MIMES = [
    'application/octet-stream',
    'application/zip',
    'application/x-zip-compressed',
    'application/x-rar-compressed',
    'application/vnd.rar',
    'application/x-7z-compressed',
    'application/gzip',
    'application/x-gzip',
    'application/x-tar',
    'application/x-bzip2',
    'application/x-xz',
    'application/vnd.android.package-archive',
    'application/x-msdownload',
    'application/x-msdos-program',
    'application/x-apple-diskimage',
    'application/pdf',
    'application/msword',
    'application/vnd.ms-excel',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.',
    'application/epub+zip',
    'application/x-bittorrent',
    'application/x-iso9660-image',
    'application/force-download',
  ];

  function isHttpUrl(raw) {
    const s = String(raw || '').trim();
    if (!/^https?:\/\/\S+$/i.test(s)) return false;
    try {
      const u = new URL(s);
      return (u.protocol === 'http:' || u.protocol === 'https:') && !!u.hostname;
    } catch {
      return false;
    }
  }

  function extractExtFromUrl(urlStr) {
    try {
      const u = new URL(urlStr);
      const seg = decodeURIComponent(u.pathname || '').split('/').pop() || '';
      const m = seg.match(/\.([A-Za-z0-9]{1,10})$/);
      return m ? m[1].toLowerCase() : '';
    } catch {
      return '';
    }
  }

  function sanitizeFilename(name) {
    let s = String(name || '').trim();
    if (!s) return '';
    // 去掉路径前缀，仅保留最后一段文件名
    s = s.replace(/\\/g, '/').split('/').pop() || '';
    // 去掉 Windows / POSIX 非法字符与控制字符
    s = s.replace(/[\u0000-\u001f<>:"/\\|?*]+/g, '_').replace(/\s+/g, ' ').trim();
    // 去掉前导点号与尾部点/空格
    s = s.replace(/^\.+/, '').replace(/[. ]+$/, '');
    if (!s || s === '.' || s === '..') return '';
    if (s.length > 160) {
      const dot = s.lastIndexOf('.');
      if (dot > 0 && s.length - dot <= 12) {
        const ext = s.slice(dot);
        s = s.slice(0, 160 - ext.length) + ext;
      } else {
        s = s.slice(0, 160);
      }
    }
    return s;
  }

  function parseContentDispositionFilename(header) {
    const h = String(header || '');
    if (!h) return '';
    // 优先 RFC 5987 filename*=UTF-8''...
    const mStar = h.match(/filename\*\s*=\s*(?:UTF-8|utf-8)?''([^;\r\n]+)/i);
    if (mStar) {
      try {
        return sanitizeFilename(decodeURIComponent(mStar[1].trim().replace(/^["']|["']$/g, '')));
      } catch {
        return sanitizeFilename(mStar[1].trim().replace(/^["']|["']$/g, ''));
      }
    }
    const mQuoted = h.match(/filename\s*=\s*"([^"\r\n]+)"/i);
    if (mQuoted) return sanitizeFilename(mQuoted[1]);
    const mPlain = h.match(/filename\s*=\s*([^;\r\n]+)/i);
    if (mPlain) return sanitizeFilename(mPlain[1].trim().replace(/^['"]|['"]$/g, ''));
    return '';
  }

  function inferFilenameFromUrl(urlStr, fallback) {
    try {
      const u = new URL(urlStr);
      const raw = decodeURIComponent(u.pathname || '').split('/').filter(Boolean).pop() || '';
      const clean = sanitizeFilename(raw);
      if (clean && clean.includes('.')) return clean;
      // 某些下载链接把文件名放在 query 里
      for (const k of ['filename', 'file', 'name', 'attname']) {
        const qv = u.searchParams.get(k);
        const qClean = sanitizeFilename(qv || '');
        if (qClean && qClean.includes('.')) return qClean;
      }
      if (clean) return clean;
    } catch {
      /* ignore */
    }
    return sanitizeFilename(fallback || '');
  }

  /** 按文本/URL 形态做本地快速分类（无需网络） */
  function classifyQrContent(raw) {
    const text = String(raw || '').trim();
    if (!text) return { kind: 'text', mediaType: '', url: '', filename: '', ext: '' };

    // data: 多媒体 URI
    const dm = text.match(/^data:(image|video|audio)\/([a-z0-9.+-]+)[;,]/i);
    if (dm) {
      const mediaType = dm[1].toLowerCase();
      const sub = dm[2].toLowerCase().replace(/^svg\+xml$/, 'svg').replace(/^jpeg$/, 'jpg');
      return {
        kind: 'media',
        mediaType,
        url: text,
        filename: `${mediaType}.${sub}`,
        ext: sub,
      };
    }

    if (!isHttpUrl(text)) {
      return { kind: 'text', mediaType: '', url: '', filename: '', ext: '' };
    }

    const ext = extractExtFromUrl(text);
    const filename = inferFilenameFromUrl(text);

    if (IMAGE_EXTS.has(ext)) {
      return { kind: 'media', mediaType: 'image', url: text, filename, ext };
    }
    if (VIDEO_EXTS.has(ext)) {
      return { kind: 'media', mediaType: 'video', url: text, filename, ext };
    }
    if (AUDIO_EXTS.has(ext)) {
      return { kind: 'media', mediaType: 'audio', url: text, filename, ext };
    }
    if (DOWNLOAD_EXTS.has(ext)) {
      return { kind: 'download', mediaType: '', url: text, filename, ext };
    }

    return { kind: 'webpage', mediaType: '', url: text, filename, ext };
  }

  /** 结合远端响应头（Content-Type / Content-Disposition / 最终 URL）做精确分类 */
  function classifyByHeaders({ url, contentType, contentDisposition }) {
    const ct = String(contentType || '').split(';')[0].trim().toLowerCase();
    const cd = String(contentDisposition || '');
    const isAttachment = /\battachment\b/i.test(cd);
    const cdName = parseContentDispositionFilename(cd);
    const local = classifyQrContent(url);
    const filename = cdName || local.filename || '';

    // 显式 attachment 一律视为下载链接
    if (isAttachment) {
      return { kind: 'download', mediaType: '', url, filename, mime: ct };
    }
    if (ct.startsWith('image/')) {
      const ext = ct.split('/')[1].replace(/^svg\+xml$/, 'svg').replace(/^jpeg$/, 'jpg');
      return { kind: 'media', mediaType: 'image', url, filename: filename || `image.${ext}`, mime: ct };
    }
    if (ct.startsWith('video/')) {
      const ext = ct.split('/')[1] || 'mp4';
      return { kind: 'media', mediaType: 'video', url, filename: filename || `video.${ext}`, mime: ct };
    }
    if (ct.startsWith('audio/')) {
      const ext = ct.split('/')[1] || 'mp3';
      return { kind: 'media', mediaType: 'audio', url, filename: filename || `audio.${ext}`, mime: ct };
    }
    if (ct && DOWNLOAD_MIMES.some((m) => (m.endsWith('.') ? ct.startsWith(m) : ct === m))) {
      return { kind: 'download', mediaType: '', url, filename, mime: ct };
    }
    if (ct === 'text/html' || ct === 'application/xhtml+xml') {
      return { kind: 'webpage', mediaType: '', url, filename: '', mime: ct };
    }
    // 响应头缺失或不明确时回退到本地扩展名分类
    return { kind: local.kind, mediaType: local.mediaType, url, filename, mime: ct };
  }

  function decodeHtmlEntities(s) {
    return String(s || '')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&#(\d+);/g, (_m, n) => {
        const code = Number(n);
        return Number.isFinite(code) ? String.fromCodePoint(code) : '';
      })
      .replace(/&#x([0-9a-f]+);/gi, (_m, h) => {
        const code = parseInt(h, 16);
        return Number.isFinite(code) ? String.fromCodePoint(code) : '';
      });
  }

  function resolveAbs(href, baseUrl) {
    const raw = String(href || '').trim();
    if (!raw || /^(?:javascript|data):/i.test(raw)) return '';
    try {
      const u = new URL(raw, baseUrl);
      return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : '';
    } catch {
      return '';
    }
  }

  function findMetaContent(html, attrName, attrVal) {
    const reTag = /<meta\b[^>]*>/gi;
    let m;
    while ((m = reTag.exec(html)) !== null) {
      const tag = m[0];
      const attrRe = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
      const am = tag.match(attrRe);
      const val = am ? (am[1] || am[2] || am[3] || '').trim().toLowerCase() : '';
      if (val !== attrVal.toLowerCase()) continue;
      const cm = tag.match(/\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
      if (cm) return decodeHtmlEntities((cm[1] || cm[2] || cm[3] || '').trim());
    }
    return '';
  }

  function findIconHref(html, baseUrl) {
    const reLink = /<link\b[^>]*>/gi;
    let m;
    while ((m = reLink.exec(html)) !== null) {
      const tag = m[0];
      const rm = tag.match(/\brel\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
      const rel = rm ? (rm[1] || rm[2] || rm[3] || '').toLowerCase() : '';
      if (!/\bicon\b/.test(rel)) continue;
      const hm = tag.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
      if (hm) {
        const abs = resolveAbs(decodeHtmlEntities(hm[1] || hm[2] || hm[3] || ''), baseUrl);
        if (abs) return abs;
      }
    }
    try {
      const u = new URL(baseUrl);
      return `${u.origin}/favicon.ico`;
    } catch {
      return '';
    }
  }

  /** 从 HTML 片段提取标题、简介、OG 预览图、图标与正文摘要 */
  function extractPageMeta(html, baseUrl) {
    const src = String(html || '');
    const titleMatch = src.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const rawTitle = titleMatch ? decodeHtmlEntities(titleMatch[1].replace(/\s+/g, ' ').trim()) : '';
    const ogTitle = findMetaContent(src, 'property', 'og:title') || findMetaContent(src, 'name', 'twitter:title');
    const title = ogTitle || rawTitle;

    const description =
      findMetaContent(src, 'property', 'og:description') ||
      findMetaContent(src, 'name', 'description') ||
      findMetaContent(src, 'name', 'twitter:description') ||
      '';

    const rawImg =
      findMetaContent(src, 'property', 'og:image') ||
      findMetaContent(src, 'name', 'twitter:image') ||
      findMetaContent(src, 'property', 'og:image:url') ||
      '';
    const ogImage = resolveAbs(rawImg, baseUrl);
    const favicon = findIconHref(src, baseUrl);

    // 正文摘要（当没有 og:image 且无法 iframe 嵌入时用于网页预览卡）
    const bodyMatch = src.match(/<body\b[^>]*>([\s\S]*)/i);
    const bodySrc = bodyMatch ? bodyMatch[1] : src;
    const excerpt = decodeHtmlEntities(
      bodySrc
        .replace(/<(?:script|style|noscript|svg|template)\b[^>]*>[\s\S]*?<\/(?:script|style|noscript|svg|template)>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    ).slice(0, 220);

    return { title, description, ogImage, favicon, excerpt };
  }

  /** 判断响应头是否允许被 iframe 缩略图嵌入 */
  function isFrameAllowed(xFrameOptions, csp) {
    const xfo = String(xFrameOptions || '').trim().toLowerCase();
    if (xfo && (xfo.includes('deny') || xfo.includes('sameorigin') || xfo.includes('allow-from'))) {
      return false;
    }
    const c = String(csp || '');
    const m = c.match(/frame-ancestors\s+([^;]+)/i);
    if (m) {
      const val = m[1].trim().toLowerCase();
      if (val !== '*') return false;
    }
    return true;
  }

  const api = {
    isHttpUrl,
    extractExtFromUrl,
    sanitizeFilename,
    parseContentDispositionFilename,
    inferFilenameFromUrl,
    classifyQrContent,
    classifyByHeaders,
    extractPageMeta,
    isFrameAllowed,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.__PANQR_UTILS__ = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
