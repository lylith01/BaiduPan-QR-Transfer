'use strict';
/**
 * iframe 内的热键监听（all_frames: true）
 * 顶层框架由 ui.js 负责，这里只管子框架，避免同一按键触发两次。
 */
(function (g) {
  if (g.__PANQR_KEYS__) return;
  g.__PANQR_KEYS__ = true;
  if (g.top === g.self) return; // 顶层交给 ui.js

  const A = g.__PANQR_API__;
  const HK = g.__PANQR_HOTKEYS__;
  if (!A || !HK) return;

  let opts = { ...A.DEFAULTS };
  A.getOptions().then((o) => {
    opts = o;
  });

  try {
    A.api.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes.hotkeyShot || changes.hotkeyShotTransfer) A.getOptions().then((o) => (opts = o));
    });
  } catch {
    /* ignore */
  }

  function typingInField(e) {
    const t = e.target;
    if (!t) return false;
    const tag = (t.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
    return !!t.isContentEditable;
  }

  window.addEventListener(
    'keydown',
    (e) => {
      if (e.repeat || e.isComposing || typingInField(e)) return;
      if (opts.hotkeyShot && HK.match(e, opts.hotkeyShot)) {
        e.preventDefault();
        e.stopPropagation();
        A.bg('shot:request', { mode: 'auto' });
        return;
      }
      if (opts.hotkeyShotTransfer && HK.match(e, opts.hotkeyShotTransfer)) {
        e.preventDefault();
        e.stopPropagation();
        A.bg('shot:request', { mode: 'transfer' });
      }
    },
    true
  );
})(typeof globalThis !== 'undefined' ? globalThis : this);
