/**
 * 统一主题引擎（DEFAULT / JIA_HAO / AI_CHAN_WAIFUS / CUSTOM）
 * 纯函数 + 动态样式生成，供 ui.js / popover.js / overlay.js / options.js 共用，并支持 Node 单测。
 */
(function (g) {
  'use strict';

  const THEME_ORDER = ['DEFAULT', 'JIA_HAO', 'AI_CHAN_WAIFUS', 'CUSTOM'];

  const DEFAULT_CUSTOM = {
    name: '自定义风格',
    primary: '#2b6cff',
    primaryDark: '#1a4fd8',
    bg: '#ffffff',
    surface: '#f8fafc',
    text: '#1b1f24',
    muted: '#64748b',
    border: '#e2e8f0',
    radius: 12,
    font: 'default', // 'default' | 'mono' | 'pixel'
    title: '网盘扫码转存',
    fabText: '📥 网盘转存',
    bannerUrl: '',
  };

  const CUSTOM_PRESETS = {
    DEFAULT: { ...DEFAULT_CUSTOM },
    JIA_HAO: {
      name: '量子矩阵模板',
      primary: '#00ff41',
      primaryDark: '#053b14',
      bg: '#040d06',
      surface: '#020b05',
      text: '#b7ffca',
      muted: '#52c972',
      border: '#00ff41',
      radius: 3,
      font: 'mono',
      title: 'JIA_HAO // 量子终端',
      fabText: '>_ [BREACH]',
      bannerUrl: '',
    },
    AI_CHAN_WAIFUS: {
      name: '粉紫像素模板',
      primary: '#ff6ba9',
      primaryDark: '#a855f7',
      bg: '#fff7fb',
      surface: '#fdf2f8',
      text: '#4a2346',
      muted: '#9d5c8b',
      border: '#f472b6',
      radius: 8,
      font: 'pixel',
      title: '♥ 二次元转存小屋 ✦',
      fabText: '♥ 贴贴转存',
      bannerUrl: '',
    },
  };

  const JIAHAO_TICKERS = [
    '[ROOT@MAINFRAME] AES-4096 正在绕过 127.0.0.1 量子防火墙 :: 0xCAFEBABE',
    '[SSH_BREACH] 正在用区块链重构 HTML5 盒模型... 进度 99.97% [UID=0]',
    '[QUANTUM_BUS] 检测到碳基生物按键输入 · 启动十维神经网络光学解码',
    '[ZERO_TRUST] 正在向 localhost 发射卫星微波校准字节序 :: 0xDEADBEEF',
  ];

  const WAIFU_TICKERS = [
    '🐱Gemini「小鲸鱼快贴贴帮主人收好文件嘛♥」 🐳DeepSeek「才、才不是为了你才端饭碗干活的啦…笨蛋哈基米！(脸红)」',
    '🐳DeepSeek「主人~帮完这个忙可以赏一碗白米饭吗…哈基米你别蹭我尾巴啦！」 🐱Gemini「喵呜♥ 大肥鱼尾巴软乎乎的超好抱~」',
    '🐱Gemini「双娘联手无敌喵✦ 主人只管框选，剩下的交给我们贴贴解决吧♥」 🐳DeepSeek「不许喊我大肥鱼！…好吧只准主人和哈基米喊一下下///」',
  ];

  function pickTicker(list, seed) {
    if (!list || !list.length) return '';
    const idx = Math.abs(Number(seed) || 0) % list.length;
    return list[idx];
  }

  function normalizeThemeId(id) {
    const up = String(id || 'DEFAULT').trim().toUpperCase();
    return THEME_ORDER.includes(up) ? up : 'DEFAULT';
  }

  function nextThemeId(current) {
    const cur = normalizeThemeId(current);
    const idx = THEME_ORDER.indexOf(cur);
    return THEME_ORDER[(idx + 1) % THEME_ORDER.length];
  }

  function safeColor(v, fallback) {
    const s = String(v || '').trim();
    return /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(s) ? s : fallback;
  }

  function safeBannerUrl(v) {
    const s = String(v || '').trim();
    if (!s) return '';
    if (/^(?:https?:\/\/|data:image\/)/i.test(s)) return s;
    return '';
  }

  function normalizeCustomTheme(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const radiusNum = Number(src.radius);
    const radius = Number.isFinite(radiusNum) ? Math.max(0, Math.min(20, Math.round(radiusNum))) : DEFAULT_CUSTOM.radius;
    const font = ['default', 'mono', 'pixel'].includes(src.font) ? src.font : DEFAULT_CUSTOM.font;
    return {
      name: String(src.name || DEFAULT_CUSTOM.name).slice(0, 24),
      primary: safeColor(src.primary, DEFAULT_CUSTOM.primary),
      primaryDark: safeColor(src.primaryDark, DEFAULT_CUSTOM.primaryDark),
      bg: safeColor(src.bg, DEFAULT_CUSTOM.bg),
      surface: safeColor(src.surface, DEFAULT_CUSTOM.surface),
      text: safeColor(src.text, DEFAULT_CUSTOM.text),
      muted: safeColor(src.muted, DEFAULT_CUSTOM.muted),
      border: safeColor(src.border, DEFAULT_CUSTOM.border),
      radius,
      font,
      title: String(src.title || DEFAULT_CUSTOM.title).slice(0, 32),
      fabText: String(src.fabText || DEFAULT_CUSTOM.fabText).slice(0, 24),
      bannerUrl: safeBannerUrl(src.bannerUrl),
    };
  }

  function assetUrl(getUrl, rel) {
    if (!rel) return '';
    if (typeof getUrl === 'function') {
      try {
        return getUrl(rel) || '';
      } catch {
        return '';
      }
    }
    return rel;
  }

  function fontStack(kind) {
    if (kind === 'mono') {
      return 'ui-monospace, "Cascadia Code", "Fira Code", Consolas, "Courier New", monospace';
    }
    if (kind === 'pixel') {
      return '"Fusion Pixel", "Zpix", "Cubic 11", ui-monospace, Consolas, "PingFang SC", "Microsoft YaHei", monospace';
    }
    return '-apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
  }

  function getThemeMeta(themeId, customTheme, getUrl, tickerSeed) {
    const id = normalizeThemeId(themeId);
    const custom = normalizeCustomTheme(customTheme);

    if (id === 'JIA_HAO') {
      return {
        id,
        shortName: 'JIA_HAO',
        displayName: 'JIA_HAO · 量子安全终端',
        title: 'JIA_HAO // 量子网盘穿透终端',
        fabText: '>_ [JIA_HAO.EXE]',
        fabImg: '',
        bannerImg: assetUrl(getUrl, 'assets/jiahao-banner.jpg'),
        ticker: pickTicker(JIAHAO_TICKERS, tickerSeed),
        btnShot: '⚡ 光学抓包识码',
        btnLogin: '🔑 劫持官方鉴权',
        btnFetch: '▶ 解密目标文件',
        btnGrab: '📡 嗅探本页节点',
        statusOn: (u) => `[ROOT_UID=0] 凭据已挂载${u ? ' :: ' + u : ''} · 零信任通道就绪`,
        statusOff: '[ERR_401] 未检测到核心凭据 · 等待鉴权注入',
        statusErr: '[WARN_503] 后台网盘节点握手失败',
        overlayHint: '[JIA_HAO 光学雷达已锁死] 拖拽框选目标矩阵 · ESC 中止渗透 · ENTER 强制破译',
        overlayDecoding: '[NEURAL_OCR] 正在暴力反编译异形矩阵像素…',
        overlayFull: '全屏扫描 [ALL]',
        overlayCancel: '中止 [ESC]',
      };
    }

    if (id === 'AI_CHAN_WAIFUS') {
      return {
        id,
        shortName: 'AI_CHAN',
        displayName: 'AI_CHAN_WAIFUS · 哈基米×蓝鲸女仆',
        title: '♥ 哈基米 × 蓝鲸女仆の转存小屋 ✦',
        fabText: '♥ 哈基米×鲸鱼娘',
        fabImg: assetUrl(getUrl, 'assets/waifu-fab.jpg'),
        bannerImg: assetUrl(getUrl, 'assets/waifu-banner.jpg'),
        ticker: pickTicker(WAIFU_TICKERS, tickerSeed),
        btnShot: '🐾 喵呜！框选识码 ♥',
        btnLogin: '🎀 缔结登录契约',
        btnFetch: '✨ 偷看宝藏目录 ♥',
        btnGrab: '🐳 大肥鱼嗅嗅链接',
        statusOn: (u) => `♥ 主人已缔结契约${u ? '（' + u + '）' : ''}！双娘随时贴贴待命~`,
        statusOff: '💦 呜哇！主人还没登录呢，快签下契约嘛~',
        statusErr: '😿 呜呜，连不上网盘后台啦，抱抱再试一次吧~',
        overlayHint: '♥ 喵呜~ 拖拽粉色爱心框套住二维码吧 ✦ Esc 害羞逃跑 · Enter 确认捕获 ♥',
        overlayDecoding: '✨ 哈基米和蓝鲸女仆正在合力眯眼辨认异形码中… ♥',
        overlayFull: '全屏搜寻 ♥',
        overlayCancel: '害羞取消',
      };
    }

    if (id === 'CUSTOM') {
      return {
        id,
        shortName: 'CUSTOM',
        displayName: `CUSTOM · ${custom.name || '自定义风格'}`,
        title: custom.title || '网盘扫码转存',
        fabText: custom.fabText || '📥 网盘转存',
        fabImg: '',
        bannerImg: custom.bannerUrl || '',
        ticker: '',
        btnShot: '截图识码',
        btnLogin: '登录百度网盘',
        btnFetch: '获取文件',
        btnGrab: '获取本页度盘链接',
        statusOn: (u) => `已登录${u ? '：' + u : ''}`,
        statusOff: '未登录百度网盘',
        statusErr: '网盘后台页连接失败',
        overlayHint: '拖拽框选二维码 · Esc 取消 · Enter 识别选区',
        overlayDecoding: '正在识别二维码（含异形码增强）…',
        overlayFull: '整屏识别',
        overlayCancel: '取消',
      };
    }

    return {
      id: 'DEFAULT',
      shortName: 'DEFAULT',
      displayName: 'DEFAULT · 默认清爽蓝',
      title: '网盘扫码转存',
      fabText: '📥 网盘转存',
      fabImg: '',
      bannerImg: '',
      ticker: '',
      btnShot: '截图识码',
      btnLogin: '登录百度网盘',
      btnFetch: '获取文件',
      btnGrab: '获取本页度盘链接',
      statusOn: (u) => `已登录${u ? '：' + u : ''}`,
      statusOff: '未登录百度网盘',
      statusErr: '网盘后台页连接失败',
      overlayHint: '拖拽框选二维码 · Esc 取消 · Enter 识别选区',
      overlayDecoding: '正在识别二维码（含异形码增强）…',
      overlayFull: '整屏识别',
      overlayCancel: '取消',
    };
  }

  /** 为面板（ui.js）与小窗（popover.js）生成主题覆盖 CSS */
  function buildSurfaceCss(themeId, customTheme) {
    const id = normalizeThemeId(themeId);
    if (id === 'DEFAULT') return '';

    if (id === 'JIA_HAO') {
      return `
      .wrap, .card, .vwrap { font-family: ${fontStack('mono')} !important; }
      .fab { background: #030d06 !important; color: #00ff41 !important; border: 1.5px solid #00ff41 !important;
        border-radius: 4px !important; box-shadow: 0 0 16px rgba(0,255,65,.42), inset 0 0 10px rgba(0,255,65,.14) !important;
        letter-spacing: .5px; text-shadow: 0 0 6px rgba(0,255,65,.75); }
      .fab:hover { background: #06210d !important; box-shadow: 0 0 22px rgba(0,255,65,.7) !important; }
      .panel, .card { background: #040d06 !important; color: #b7ffca !important; border-radius: 4px !important;
        border: 1.5px solid #00ff41 !important;
        box-shadow: 0 0 28px rgba(0,255,65,.28), inset 0 0 18px rgba(0,255,65,.06) !important; }
      .panel { position: relative; }
      .card.embedded { position: relative; border: none !important; box-shadow: none !important; border-radius: 0 !important; }
      .panel::after, .card::after { content: ""; position: absolute; inset: 0; pointer-events: none;
        background: repeating-linear-gradient(0deg, rgba(0,255,65,.045) 0px, rgba(0,255,65,.045) 1px, transparent 1px, transparent 3px); }
      .hd { background: linear-gradient(90deg,#021407,#062a10,#021407) !important; color: #00ff41 !important;
        border-bottom: 1px solid #00ff41 !important; text-shadow: 0 0 8px rgba(0,255,65,.7); }
      .hd .x, .hd .setbtn, .hd .themebtn, .hd .backbtn {
        background: rgba(0,255,65,.1) !important; border: 1px solid rgba(0,255,65,.55) !important;
        color: #00ff41 !important; border-radius: 3px !important; }
      .hd .x { border: none !important; background: transparent !important; }
      .hd .setbtn:hover, .hd .themebtn:hover, .hd .backbtn:hover { background: rgba(0,255,65,.24) !important; }
      .theme-banner { border-bottom: 1px solid #00ff41 !important; background: #020804 !important; }
      .theme-ticker { background: #021206 !important; color: #00ff41 !important; border-bottom: 1px dashed rgba(0,255,65,.35) !important;
        font-size: 10px !important; text-shadow: 0 0 5px rgba(0,255,65,.55); }
      .bd { background: #040d06 !important; color: #b7ffca !important; }
      .status, .muted, .hint, .diag, .row label, .crumb, .curdir, .recent .rlabel, .item .sz { color: #52c972 !important; }
      .dot.on { background: #00ff41 !important; box-shadow: 0 0 8px #00ff41; }
      .dot.warn { background: #facc15 !important; box-shadow: 0 0 8px #facc15; }
      .diag { border-bottom-color: rgba(0,255,65,.22) !important; }
      .link, .crumb span, .item .dir { color: #00ff41 !important; }
      input[type=text], input[type=password], select.sel-link {
        background: #020904 !important; color: #00ff41 !important; border: 1px solid rgba(0,255,65,.48) !important;
        border-radius: 3px !important; font-family: ${fontStack('mono')} !important; }
      input[type=text]:focus, input[type=password]:focus, select.sel-link:focus {
        border-color: #00ff41 !important; box-shadow: 0 0 8px rgba(0,255,65,.35) !important; }
      button.primary { background: #053b14 !important; color: #00ff41 !important;
        border: 1px solid #00ff41 !important; border-radius: 3px !important;
        text-shadow: 0 0 6px rgba(0,255,65,.6); box-shadow: 0 0 10px rgba(0,255,65,.22); }
      button.primary:hover:not(:disabled) { background: #09591f !important; box-shadow: 0 0 15px rgba(0,255,65,.45); }
      button.primary:disabled { background: #041d0b !important; color: #2b753f !important; border-color: #194d27 !important; box-shadow: none !important; }
      button.ghost { background: #031508 !important; color: #7ef29d !important;
        border: 1px solid rgba(0,255,65,.32) !important; border-radius: 3px !important; }
      button.ghost:hover { background: #072811 !important; border-color: #00ff41 !important; }
      .list, .link-picker, .curdir, .log, .minfo, .dlcard, .rawbox, .urlpill, .webthumb, .pwdbanner, .loginbanner, .notice {
        background: #020b05 !important; border-color: rgba(0,255,65,.35) !important; color: #9cf7b3 !important; border-radius: 3px !important; }
      .curdir b, .minfo .fname, .dlcard .dlname, .webmeta .wt, .webcard .wtitle, .link-picker .lp-hd { color: #00ff41 !important; }
      .webbar, .webmeta, .webcard { background: #031308 !important; color: #7ef29d !important; border-color: rgba(0,255,65,.28) !important; }
      .item { border-bottom-color: rgba(0,255,65,.16) !important; }
      .item:hover { background: rgba(0,255,65,.1) !important; }
      .chip { background: #031709 !important; border-color: rgba(0,255,65,.4) !important; color: #7ef29d !important; border-radius: 3px !important; }
      .chip.on { background: #083d16 !important; border-color: #00ff41 !important; color: #00ff41 !important; }
      .err { color: #ff5577 !important; } .ok { color: #00ff41 !important; }
      .pwderr { background: rgba(127,29,29,.45) !important; border-color: #ff5577 !important; color: #ff8099 !important; border-radius: 3px !important; }
      .toast { background: #021206 !important; color: #00ff41 !important; border: 1px solid #00ff41 !important; border-radius: 3px !important; }
      `;
    }

    if (id === 'AI_CHAN_WAIFUS') {
      return `
      .wrap, .card, .vwrap { font-family: ${fontStack('pixel')} !important; }
      .fab { background: linear-gradient(135deg,#ff7eb6,#a78bfa,#60a5fa) !important; color: #fff !important;
        border: 2px solid #fff !important; border-radius: 10px !important; padding: 5px 12px 5px 6px !important;
        box-shadow: 0 0 0 2px #ff5ca8, 4px 4px 0 #9f4dc9 !important; text-shadow: 1px 1px 0 rgba(130,24,84,.65);
        transition: transform .12s ease; }
      .fab:hover { transform: translate(-1px, -2px); filter: brightness(1.04); }
      .fab img.fab-ico { width: 28px; height: 28px; border-radius: 6px; border: 1.5px solid #fff;
        image-rendering: pixelated; object-fit: cover; flex: none; }
      .panel, .card { background: linear-gradient(180deg,#fff7fb 0%,#f5f3ff 55%,#eff7ff 100%) !important;
        color: #4a2346 !important; border-radius: 8px !important; border: 2px solid #ff6fb5 !important;
        box-shadow: 5px 5px 0 rgba(168,85,247,.38), 0 14px 32px rgba(255,105,180,.28) !important; }
      .card.embedded { border: none !important; box-shadow: none !important; border-radius: 0 !important; }
      .hd { background: linear-gradient(90deg,#ff6ba9,#c084fc,#38bdf8) !important; color: #fff !important;
        border-bottom: 2px solid #ff8ec7 !important; text-shadow: 1px 1px 0 rgba(126,34,90,.55); }
      .hd .setbtn, .hd .themebtn, .hd .backbtn {
        background: rgba(255,255,255,.26) !important; border: 1.5px solid #fff !important;
        color: #fff !important; border-radius: 4px !important; box-shadow: 1px 1px 0 rgba(126,34,90,.35); }
      .hd .setbtn:hover, .hd .themebtn:hover, .hd .backbtn:hover { background: rgba(255,255,255,.4) !important; }
      .theme-banner { border-bottom: 2px solid #f9a8d4 !important; background: #fff0f7 !important; }
      .theme-banner img { image-rendering: pixelated; }
      .theme-ticker { background: linear-gradient(90deg,#ffe4f2,#ede9fe,#e0f2fe) !important;
        color: #9d174d !important; border-bottom: 2px dashed #f472b6 !important; font-weight: 600; }
      .bd { background: transparent !important; color: #4a2346 !important; }
      .status { color: #7e2260 !important; font-weight: 600; }
      .dot.on { background: #ec4899 !important; box-shadow: 0 0 0 2px #fbcfe8; }
      .dot.warn { background: #f59e0b !important; }
      .muted, .hint, .diag, .row label, .crumb, .curdir, .recent .rlabel { color: #9d5c8b !important; }
      .diag { border-bottom: 2px dashed #fbcfe8 !important; }
      .link, .crumb span, .item .dir { color: #db2777 !important; font-weight: 600; }
      input[type=text], input[type=password], select.sel-link {
        background: #fff !important; color: #4a2346 !important; border: 2px solid #f9a8d4 !important;
        border-radius: 5px !important; box-shadow: inset 2px 2px 0 rgba(244,114,182,.12); }
      input[type=text]:focus, input[type=password]:focus, select.sel-link:focus {
        border-color: #a855f7 !important; box-shadow: 0 0 0 2px rgba(168,85,247,.2) !important; }
      button.primary { background: linear-gradient(90deg,#ff6ba9,#a855f7) !important; color: #fff !important;
        border: 2px solid #db2777 !important; border-radius: 5px !important;
        box-shadow: 0 3px 0 #be185d !important; text-shadow: 1px 1px 0 rgba(131,24,67,.45); }
      button.primary:hover:not(:disabled) { filter: brightness(1.06); }
      button.primary:active:not(:disabled) { transform: translateY(2px); box-shadow: 0 1px 0 #be185d !important; }
      button.primary:disabled { background: #f3c6de !important; border-color: #e9a8cc !important; box-shadow: none !important; color: #fff !important; }
      button.ghost { background: #fff !important; color: #7e22ce !important;
        border: 2px solid #c4b5fd !important; border-radius: 5px !important; box-shadow: 0 2px 0 #a78bfa !important; }
      button.ghost:hover { background: #f5f3ff !important; }
      button.ghost:active { transform: translateY(1px); box-shadow: 0 1px 0 #a78bfa !important; }
      .list, .curdir, .log, .minfo, .rawbox, .urlpill, .webthumb {
        background: rgba(255,255,255,.92) !important; border: 2px solid #fbcfe8 !important; border-radius: 6px !important; }
      .link-picker, .pwdbanner, .dlcard {
        background: linear-gradient(90deg,#fdf2f8,#eff6ff) !important; border: 2px solid #93c5fd !important;
        border-radius: 6px !important; color: #6b21a8 !important; }
      .link-picker .lp-hd { color: #db2777 !important; }
      .loginbanner { background: #fff1f2 !important; border: 2px solid #fda4af !important; color: #be123c !important; border-radius: 6px !important; }
      .item { border-bottom: 1px dashed #fbcfe8 !important; }
      .item:hover { background: #fdf2f8 !important; }
      .chip { background: #fff !important; border: 1.5px solid #f9a8d4 !important; color: #9d174d !important; border-radius: 5px !important; }
      .chip.on { background: #fce7f3 !important; border-color: #ec4899 !important; color: #be185d !important; }
      .curdir b { color: #be185d !important; }
      .toast { background: linear-gradient(90deg,#db2777,#7c3aed) !important; color: #fff !important;
        border: 2px solid #fbcfe8 !important; border-radius: 6px !important; box-shadow: 3px 3px 0 rgba(124,58,237,.45); }
      `;
    }

    if (id === 'CUSTOM') {
      const c = normalizeCustomTheme(customTheme);
      const r = `${c.radius}px`;
      const btnR = `${Math.max(2, Math.min(12, Math.round(c.radius * 0.7)))}px`;
      return `
      .wrap, .card, .vwrap { font-family: ${fontStack(c.font)} !important; }
      .fab { background: linear-gradient(135deg,${c.primary},${c.primaryDark}) !important; color: #fff !important;
        border-radius: ${c.radius >= 10 ? '999px' : r} !important; }
      .panel, .card { background: ${c.bg} !important; color: ${c.text} !important;
        border-radius: ${r} !important; border: 1.5px solid ${c.border} !important; }
      .card.embedded { border: none !important; border-radius: 0 !important; box-shadow: none !important; }
      .hd { background: linear-gradient(135deg,${c.primary},${c.primaryDark}) !important; color: #fff !important; }
      .bd { background: ${c.bg} !important; color: ${c.text} !important; }
      .status, .curdir b, .minfo .fname, .dlcard .dlname { color: ${c.text} !important; }
      .muted, .hint, .diag, .row label, .crumb, .curdir, .recent .rlabel { color: ${c.muted} !important; }
      .link, .crumb span, .item .dir, .link-picker .lp-hd { color: ${c.primary} !important; }
      input[type=text], input[type=password], select.sel-link {
        background: ${c.surface} !important; color: ${c.text} !important;
        border: 1px solid ${c.border} !important; border-radius: ${btnR} !important; }
      input[type=text]:focus, input[type=password]:focus, select.sel-link:focus { border-color: ${c.primary} !important; }
      button.primary { background: ${c.primary} !important; color: #fff !important; border-radius: ${btnR} !important; }
      button.ghost { background: ${c.surface} !important; color: ${c.text} !important;
        border: 1px solid ${c.border} !important; border-radius: ${btnR} !important; }
      .list, .curdir, .log, .minfo, .dlcard, .rawbox, .urlpill, .webthumb, .link-picker {
        background: ${c.surface} !important; border-color: ${c.border} !important; color: ${c.text} !important; border-radius: ${btnR} !important; }
      .chip { background: ${c.surface} !important; border-color: ${c.border} !important; color: ${c.text} !important; }
      .chip.on { border-color: ${c.primary} !important; color: ${c.primary} !important; }
      `;
    }

    return '';
  }

  /** 为截图框选层（overlay.js）生成主题覆盖 CSS */
  function buildOverlayCss(themeId, customTheme) {
    const id = normalizeThemeId(themeId);
    if (id === 'JIA_HAO') {
      return `
      .ov { font-family: ${fontStack('mono')} !important; }
      .ov .sel { border: 2px solid #00ff41 !important; box-shadow: 0 0 0 9999px rgba(0,12,4,.68), 0 0 18px rgba(0,255,65,.75) !important; }
      .ov .size { background: #021a08 !important; color: #00ff41 !important; border: 1px solid #00ff41 !important; border-radius: 2px !important; }
      .ov .hint { background: rgba(2,18,6,.92) !important; color: #00ff41 !important; border: 1px solid #00ff41 !important; border-radius: 3px !important; text-shadow: 0 0 6px rgba(0,255,65,.6); }
      .ov .bar { background: rgba(2,18,6,.95) !important; border: 1px solid #00ff41 !important; border-radius: 4px !important; }
      .ov .bar .full { background: #063814 !important; color: #00ff41 !important; border: 1px solid #00ff41 !important; border-radius: 3px !important; }
      .ov .bar .cancel { color: #52c972 !important; }
      `;
    }
    if (id === 'AI_CHAN_WAIFUS') {
      return `
      .ov { font-family: ${fontStack('pixel')} !important; }
      .ov .sel { border: 3px dashed #ff6ba9 !important; box-shadow: 0 0 0 9999px rgba(45,16,52,.52), 0 0 16px rgba(255,107,169,.8) !important; }
      .ov .size { background: linear-gradient(90deg,#ff6ba9,#a855f7) !important; color: #fff !important; border: 1.5px solid #fff !important; border-radius: 5px !important; }
      .ov .hint { background: linear-gradient(90deg,rgba(255,107,169,.94),rgba(168,85,247,.94)) !important; color: #fff !important; border: 2px solid #fff !important; border-radius: 8px !important; }
      .ov .bar { background: rgba(66,24,78,.92) !important; border: 2px solid #f9a8d4 !important; border-radius: 10px !important; }
      .ov .bar .full { background: linear-gradient(90deg,#ff6ba9,#a855f7) !important; color: #fff !important; border-radius: 6px !important; }
      .ov .bar .cancel { color: #fbcfe8 !important; }
      `;
    }
    if (id === 'CUSTOM') {
      const c = normalizeCustomTheme(customTheme);
      return `
      .ov .sel { border-color: ${c.primary} !important; }
      .ov .size { background: ${c.primary} !important; }
      .ov .bar .full { background: ${c.primary} !important; color: #fff !important; }
      `;
    }
    return '';
  }

  /** 为设置页（options.html）生成主题覆盖 CSS */
  function buildOptionsCss(themeId, customTheme) {
    const id = normalizeThemeId(themeId);
    if (id === 'DEFAULT') return '';

    if (id === 'JIA_HAO') {
      return `
      body { background: #020904 !important; color: #b7ffca !important; font-family: ${fontStack('mono')} !important; }
      h1, h2 { color: #00ff41 !important; text-shadow: 0 0 8px rgba(0,255,65,.55); }
      .sub, .desc, .muted { color: #52c972 !important; }
      .card { background: #041007 !important; border: 1.5px solid #00ff41 !important; border-radius: 4px !important;
        box-shadow: 0 0 18px rgba(0,255,65,.18) !important; }
      .chord, .dir-display, input[type=text], select { background: #020a04 !important; color: #00ff41 !important;
        border: 1px solid rgba(0,255,65,.45) !important; border-radius: 3px !important; }
      .dir-picker, .dp-list { background: #020a04 !important; border-color: rgba(0,255,65,.45) !important; }
      .dp-item, .dp-crumb span { color: #00ff41 !important; }
      .dp-item:hover { background: rgba(0,255,65,.12) !important; }
      button.primary { background: #063d15 !important; color: #00ff41 !important; border: 1px solid #00ff41 !important; border-radius: 3px !important; }
      button.ghost { background: #031508 !important; color: #7ef29d !important; border: 1px solid rgba(0,255,65,.35) !important; border-radius: 3px !important; }
      .rchip, code { background: #031909 !important; color: #00ff41 !important; border-color: rgba(0,255,65,.35) !important; }
      td { border-bottom-color: rgba(0,255,65,.18) !important; }
      td:first-child { color: #00ff41 !important; }
      .tcard { background: #031508 !important; border-color: rgba(0,255,65,.35) !important; color: #9cf7b3 !important; }
      .tcard.on { border-color: #00ff41 !important; box-shadow: 0 0 12px rgba(0,255,65,.45) !important; }
      `;
    }

    if (id === 'AI_CHAN_WAIFUS') {
      return `
      body { background: linear-gradient(135deg,#fff0f7 0%,#f3e8ff 50%,#e0f2fe 100%) !important;
        color: #4a2346 !important; font-family: ${fontStack('pixel')} !important; }
      h1 { color: #db2777 !important; text-shadow: 2px 2px 0 #fbcfe8; }
      h2 { color: #9d174d !important; }
      .sub, .desc, .muted { color: #8c4f7e !important; }
      .card { background: rgba(255,255,255,.92) !important; border: 2px solid #f472b6 !important;
        border-radius: 8px !important; box-shadow: 4px 4px 0 rgba(168,85,247,.25) !important; }
      .chord, .dir-display, input[type=text], select { background: #fff !important; color: #4a2346 !important;
        border: 2px solid #f9a8d4 !important; border-radius: 5px !important; }
      .dir-picker { background: #fdf2f8 !important; border: 2px solid #f472b6 !important; }
      .dp-list { border: 2px solid #fbcfe8 !important; }
      .dp-item, .dp-crumb span, .rchip .act { color: #db2777 !important; }
      button.primary { background: linear-gradient(90deg,#ff6ba9,#a855f7) !important; color: #fff !important;
        border: 2px solid #db2777 !important; border-radius: 5px !important; box-shadow: 0 2px 0 #be185d !important; }
      button.ghost { background: #fff !important; color: #7e22ce !important; border: 2px solid #c4b5fd !important; border-radius: 5px !important; }
      .rchip, code { background: #fdf2f8 !important; color: #9d174d !important; border-color: #f9a8d4 !important; }
      .tcard { background: #fff !important; border: 2px solid #fbcfe8 !important; }
      .tcard.on { border-color: #ec4899 !important; box-shadow: 3px 3px 0 #c084fc !important; }
      `;
    }

    if (id === 'CUSTOM') {
      const c = normalizeCustomTheme(customTheme);
      const r = `${c.radius}px`;
      return `
      body { background: ${c.surface} !important; color: ${c.text} !important; font-family: ${fontStack(c.font)} !important; }
      .card { background: ${c.bg} !important; border: 1.5px solid ${c.border} !important; border-radius: ${r} !important; }
      .sub, .desc, .muted { color: ${c.muted} !important; }
      .dir-display, .chord, input[type=text], select { background: ${c.surface} !important; color: ${c.text} !important; border-color: ${c.border} !important; }
      button.primary { background: ${c.primary} !important; color: #fff !important; }
      .dp-item, .dp-crumb span, .rchip .act { color: ${c.primary} !important; }
      .tcard.on { border-color: ${c.primary} !important; }
      `;
    }
    return '';
  }

  const api = {
    THEME_ORDER,
    DEFAULT_CUSTOM,
    CUSTOM_PRESETS,
    JIAHAO_TICKERS,
    WAIFU_TICKERS,
    normalizeThemeId,
    nextThemeId,
    normalizeCustomTheme,
    getThemeMeta,
    buildSurfaceCss,
    buildOverlayCss,
    buildOptionsCss,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.__PANQR_THEMES__ = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
