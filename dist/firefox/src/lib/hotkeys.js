/**
 * 快捷键：录制值解析 / 冲突校验 / 页面内匹配
 * 供 设置页（录制+校验）与 内容脚本（触发）共用。
 */
(function (g) {
  'use strict';

  const MOD_KEYS = new Set(['Control', 'Alt', 'Shift', 'Meta', 'OS']);
  const KEY_ALIAS = {
    ' ': 'Space',
    Escape: 'Esc',
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    Delete: 'Del',
    Insert: 'Ins',
  };

  function eventKey(e) {
    const code = e && typeof e.code === 'string' ? e.code : '';
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    if (/^Digit\d$/.test(code)) return code.slice(5);
    return (e && e.key) || '';
  }

  /** 键盘事件 -> "Ctrl+Alt+Key" 规范化字符串；只有修饰键时返回 '' */
  function fromEvent(e) {
    const rawKey = e && e.key;
    if (!rawKey || MOD_KEYS.has(rawKey)) return '';
    const key = eventKey(e);
    if (!key || key === 'Dead' || key === 'Unidentified') return '';
    const parts = [];
    if (e.ctrlKey) parts.push('Ctrl');
    if (e.altKey) parts.push('Alt');
    if (e.shiftKey) parts.push('Shift');
    if (e.metaKey) parts.push('Meta');

    let k = KEY_ALIAS[key] || key;
    if (k.length === 1) k = k.toUpperCase();
    else if (/^F\d{1,2}$/.test(k)) k = k.toUpperCase();
    else k = k[0].toUpperCase() + k.slice(1);
    parts.push(k);
    return parts.join('+');
  }

  function parse(chord) {
    const parts = String(chord || '')
      .split('+')
      .map((s) => s.trim())
      .filter(Boolean);
    const out = { ctrl: false, alt: false, shift: false, meta: false, key: '' };
    for (const p of parts) {
      const low = p.toLowerCase();
      if (low === 'ctrl' || low === 'control') out.ctrl = true;
      else if (low === 'alt' || low === 'option') out.alt = true;
      else if (low === 'shift') out.shift = true;
      else if (low === 'meta' || low === 'cmd' || low === 'command') out.meta = true;
      else out.key = p.length === 1 ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1);
    }
    return out;
  }

  /** 事件是否匹配配置的 chord */
  function match(e, chord) {
    if (!chord) return false;
    const p = parse(chord);
    if (!p.key) return false;
    if (!!e.ctrlKey !== p.ctrl) return false;
    if (!!e.altKey !== p.alt) return false;
    if (!!e.shiftKey !== p.shift) return false;
    if (!!e.metaKey !== p.meta) return false;
    const raw = eventKey(e);
    const key = KEY_ALIAS[raw] || raw;
    const k = key.length === 1 ? key.toUpperCase() : key;
    return k.toLowerCase() === p.key.toLowerCase();
  }

  function pretty(chord) {
    return parse(chord).key
      ? chord.replace(/Meta/g, navigator.platform && /Mac/i.test(navigator.platform) ? 'Cmd' : 'Meta')
      : '';
  }

  /* ---------------- 冲突表 ---------------- */
  // 浏览器/系统保留：命中即"无法生效"
  const RESERVED = [
    ['Ctrl+T', '新建标签页'],
    ['Ctrl+W', '关闭标签页'],
    ['Ctrl+N', '新建窗口'],
    ['Ctrl+Shift+T', '恢复关闭的标签页'],
    ['Ctrl+Shift+N', '新建无痕窗口'],
    ['Ctrl+Shift+W', '关闭窗口'],
    ['Ctrl+Tab', '切换标签页'],
    ['Ctrl+Shift+Tab', '反向切换标签页'],
    ['Ctrl+PageUp', '切换标签页'],
    ['Ctrl+PageDown', '切换标签页'],
    ['Ctrl+1', '跳到第 1 个标签页'],
    ['Ctrl+9', '跳到最后一个标签页'],
    ['Ctrl+L', '聚焦地址栏'],
    ['Ctrl+K', '聚焦搜索栏'],
    ['Ctrl+R', '刷新'],
    ['Ctrl+F5', '强制刷新'],
    ['F5', '刷新'],
    ['F11', '全屏'],
    ['F12', '开发者工具'],
    ['Ctrl+Shift+I', '开发者工具'],
    ['Ctrl+Shift+J', '控制台'],
    ['Ctrl+Shift+C', '检查元素'],
    ['Ctrl+Shift+M', '设备模拟'],
    ['Ctrl+P', '打印'],
    ['Ctrl+S', '另存为'],
    ['Ctrl+O', '打开文件'],
    ['Ctrl+D', '加书签'],
    ['Ctrl+H', '历史记录'],
    ['Ctrl+J', '下载'],
    ['Ctrl+U', '查看源码'],
    ['Ctrl+E', '地址栏搜索'],
    ['Ctrl+G', '查找下一个'],
    ['Ctrl+Shift+Esc', '任务管理器'],
    ['Ctrl+Shift+Delete', '清除浏览数据'],
    ['Ctrl+Shift+Q', '部分浏览器为退出'],
    ['Esc', '取消/退出'],
    ['Shift+Esc', '浏览器任务管理器（Chromium）'],
    ['Alt+Left', '后退'],
    ['Alt+Right', '前进'],
    ['Alt+Home', '主页'],
    ['Alt+F4', '关闭窗口（系统）'],
    ['Alt+Tab', '切换窗口（系统）'],
    ['Alt+Space', '窗口菜单（系统）'],
    ['Alt+D', '聚焦地址栏'],
    ['Alt+E', '打开菜单（Edge）'],
    ['Alt+F', '打开菜单'],
    ['Meta+L', '锁屏/系统'],
    ['Meta+D', '显示桌面（系统）'],
    ['Meta+E', '资源管理器（系统）'],
    ['Meta+R', '运行（系统）'],
    ['Meta+Tab', '任务视图（系统）'],
  ];

  // 重灾区：能生效但常被系统/输入法抢，建议换
  const RISKY = [
    ['Alt+Shift', 'Windows 输入法/键盘布局切换常占用 Alt+Shift 组合'],
    ['Ctrl+Space', '常被输入法占用'],
    ['Ctrl+Shift+Space', '常被输入法/浏览器占用'],
    ['Ctrl+Alt+Delete', '系统安全组合键'],
    ['Alt+Shift+F', '部分输入法占用'],
    ['Ctrl+Alt+Q', '部分显卡/录屏软件占用'],
  ];

  const RESERVED_MAP = new Map(RESERVED.map(([k, v]) => [k.toLowerCase(), v]));
  const RISKY_MAP = new Map(RISKY.map(([k, v]) => [k.toLowerCase(), v]));

  /**
   * 校验一个热键值。
   * @param {string} chord
   * @param {{others?: string[], browserShortcuts?: string[]}} ctx
   * @returns {{level:'ok'|'warn'|'error', reason:string, code:string}}
   */
  function validate(chord, ctx) {
    const c = String(chord || '').trim();
    if (!c) return { level: 'error', code: 'empty', reason: '还没有录制快捷键' };

    const p = parse(c);
    if (!p.key) return { level: 'error', code: 'modifier-only', reason: '只按了修饰键，需要一个普通键（字母/数字/F1-F12 等）' };

    const modCount = [p.ctrl, p.alt, p.shift, p.meta].filter(Boolean).length;
    if (/^F\d{1,2}$/.test(p.key) && modCount === 0) {
      return { level: 'error', code: 'bare-fn', reason: '单个功能键会被系统/浏览器优先处理，请加 Ctrl 或 Alt' };
    }
    if (!p.ctrl && !p.alt && !p.meta) {
      return {
        level: 'error',
        code: 'no-strong-modifier',
        reason: '必须包含 Ctrl / Alt / Meta（⌘）之一，否则会挡住正常打字（Shift+字母 也算打字）',
      };
    }
    if (modCount === 1 && p.shift && !p.ctrl && !p.alt && !p.meta) {
      return { level: 'error', code: 'shift-only', reason: '只有 Shift 的组合会与输入冲突' };
    }

    const inReserved = RESERVED_MAP.get(c.toLowerCase());
    if (inReserved) {
      return { level: 'error', code: 'browser-reserved', reason: `浏览器保留：${inReserved}，按下去不会到网页，插件收不到` };
    }

    const risky = RISKY_MAP.get(c.toLowerCase());
    if (risky) return { level: 'warn', code: 'risky', reason: `有冲突风险：${risky}` };

    const others = (ctx && ctx.others) || [];
    if (others.some((o) => o && o.toLowerCase() === c.toLowerCase())) {
      return { level: 'error', code: 'duplicate', reason: '和本扩展另一个动作的快捷键重复了' };
    }

    const bs = (ctx && ctx.browserShortcuts) || [];
    if (bs.some((o) => o && o.toLowerCase() === c.toLowerCase())) {
      return {
        level: 'warn',
        code: 'browser-command-duplicate',
        reason: '这个组合已被本扩展的「浏览器级快捷键」占用，可能重复触发；建议换一个或清掉那个',
      };
    }

    return { level: 'ok', code: 'ok', reason: '可用（页面内生效；浏览器 chrome:// 页面除外）' };
  }

  const api = { fromEvent, parse, match, pretty, validate, RESERVED, RISKY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.__PANQR_HOTKEYS__ = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
