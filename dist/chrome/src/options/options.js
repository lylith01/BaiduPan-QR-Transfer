'use strict';
(function () {
  const A = globalThis.__PANQR_API__;
  const TH = globalThis.__PANQR_THEMES__;
  const HK = globalThis.__PANQR_HOTKEYS__;
  const SP = globalThis.PanShareParse;
  const { api, isFirefox } = A;

  const $ = (id) => document.getElementById(id);
  const state = {
    hotkeyShot: '',
    hotkeyShotTransfer: '',
    dirPath: '/',
    recentDirs: [],
    theme: 'DEFAULT',
    customTheme: TH ? { ...TH.DEFAULT_CUSTOM } : null,
    customOpen: false,
    browserKeys: {},
    recording: null,
    pickerDir: '/',
    pickerParent: null,
    pickerDirs: [],
  };

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }
  function escapeAttr(s) {
    return escapeHtml(s).replace(/'/g, '&#39;');
  }

  function paintDirDisplay() {
    const el = $('dirDisplay');
    if (!el) return;
    const p = state.dirPath || '/';
    el.textContent = p === '/' ? '/（网盘根目录）' : p;
  }

  function updateBannerPreview(url) {
    const box = $('ctBannerPrev');
    const img = $('ctBannerPrevImg');
    if (!box || !img) return;
    const clean = TH ? TH.normalizeCustomTheme({ bannerUrl: url }).bannerUrl : '';
    if (clean) {
      img.src = clean;
      box.classList.add('show');
    } else {
      img.removeAttribute('src');
      box.classList.remove('show');
    }
  }

  function fillCustomForm(raw) {
    if (!TH) return;
    const c = TH.normalizeCustomTheme(raw);
    if ($('ctPrimary')) $('ctPrimary').value = c.primary;
    if ($('ctPrimaryDark')) $('ctPrimaryDark').value = c.primaryDark;
    if ($('ctBg')) $('ctBg').value = c.bg;
    if ($('ctSurface')) $('ctSurface').value = c.surface;
    if ($('ctText')) $('ctText').value = c.text;
    if ($('ctMuted')) $('ctMuted').value = c.muted;
    if ($('ctBorder')) $('ctBorder').value = c.border;
    if ($('ctRadius')) $('ctRadius').value = String(c.radius);
    if ($('ctRadiusVal')) $('ctRadiusVal').textContent = String(c.radius);
    if ($('ctFont')) $('ctFont').value = c.font;
    if ($('ctName')) $('ctName').value = c.name;
    if ($('ctTitle')) $('ctTitle').value = c.title;
    if ($('ctFabText')) $('ctFabText').value = c.fabText;
    if ($('ctBannerUrl')) $('ctBannerUrl').value = c.bannerUrl;
    updateBannerPreview(c.bannerUrl);
  }

  function readCustomForm() {
    if (!TH) return null;
    return TH.normalizeCustomTheme({
      name: $('ctName') ? $('ctName').value : '',
      primary: $('ctPrimary') ? $('ctPrimary').value : '',
      primaryDark: $('ctPrimaryDark') ? $('ctPrimaryDark').value : '',
      bg: $('ctBg') ? $('ctBg').value : '',
      surface: $('ctSurface') ? $('ctSurface').value : '',
      text: $('ctText') ? $('ctText').value : '',
      muted: $('ctMuted') ? $('ctMuted').value : '',
      border: $('ctBorder') ? $('ctBorder').value : '',
      radius: $('ctRadius') ? Number($('ctRadius').value) : 12,
      font: $('ctFont') ? $('ctFont').value : 'default',
      title: $('ctTitle') ? $('ctTitle').value : '',
      fabText: $('ctFabText') ? $('ctFabText').value : '',
      bannerUrl: $('ctBannerUrl') ? $('ctBannerUrl').value : '',
    });
  }

  function applyOptionsTheme() {
    if (!TH) return;
    state.theme = TH.normalizeThemeId(state.theme);
    state.customTheme = TH.normalizeCustomTheme(state.customTheme);
    const styleEl = $('panqrThemeStyle');
    if (styleEl) styleEl.textContent = TH.buildOptionsCss(state.theme, state.customTheme);
    const grid = $('themeGrid');
    if (grid) {
      grid.querySelectorAll('.tcard[data-theme]').forEach((card) => {
        card.classList.toggle('on', card.getAttribute('data-theme') === state.theme);
      });
    }
    const panel = $('customPanel');
    const toggleBtn = $('toggleCustomBtn');
    const showCustom = state.customOpen || state.theme === 'CUSTOM';
    if (panel) panel.classList.toggle('show', showCustom);
    if (toggleBtn) toggleBtn.textContent = showCustom ? '收起自定义编辑器' : '展开自定义编辑器';
  }

  function showThemeMsg(text) {
    const el = $('themeMsg');
    if (!el) return;
    el.textContent = text;
    if (text) setTimeout(() => { if (el.textContent === text) el.textContent = ''; }, 2400);
  }

  function compressBannerFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('读取图片失败'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('无法解析该图片'));
        img.onload = () => {
          const maxW = 660;
          const scale = img.naturalWidth > maxW ? maxW / img.naturalWidth : 1;
          const w = Math.max(1, Math.round(img.naturalWidth * scale));
          const h = Math.max(1, Math.round(img.naturalHeight * scale));
          const c = document.createElement('canvas');
          c.width = w;
          c.height = h;
          const ctx = c.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          try {
            resolve(c.toDataURL('image/jpeg', 0.85));
          } catch (e) {
            reject(e);
          }
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  async function refreshAccount() {
    const dot = $('accDot');
    const txt = $('accText');
    const btnIn = $('accLogin');
    const btnOut = $('accLogout');
    const msg = $('accMsg');
    if (!txt) return;
    txt.textContent = '正在检查登录状态…';
    if (dot) dot.className = 'dot';
    const r = await A.bg('pan:status');
    const d = (r && r.data) || {};
    if (r.ok && d.loggedIn) {
      if (dot) dot.className = 'dot on';
      txt.textContent = `已登录百度网盘${d.username ? '：' + d.username : ''}`;
      if (btnIn) btnIn.style.display = 'none';
      if (btnOut) btnOut.style.display = '';
      if (msg) msg.textContent = '';
    } else {
      if (dot) dot.className = 'dot warn';
      txt.textContent = r.ok ? '未登录百度网盘' : '网盘后台页连接失败';
      if (btnIn) btnIn.style.display = '';
      if (btnOut) btnOut.style.display = 'none';
    }
  }

  async function loadPickerDirs(dir, fellBack) {
    const listEl = $('dpList');
    const crumbEl = $('dpCrumb');
    const upBtn = $('dpUp');
    const errEl = $('dpErr');
    const tipEl = $('dpCurTip');
    if (!listEl) return;
    state.pickerDir = A.normalizeDirPath(dir || '/');
    if (errEl && !fellBack) errEl.textContent = '';
    listEl.innerHTML = '<div class="dp-empty">读取网盘目录中…</div>';

    const r = await A.bg('pan:dirs', { dir: state.pickerDir });
    const d = (r && r.data) || {};
    if (!r.ok || !d.ok) {
      if (d.needLogin) {
        listEl.innerHTML = '<div class="dp-empty">请先在上方登录百度网盘后再选择目录</div>';
        return;
      }
      if (!fellBack && state.pickerDir !== '/') {
        if (errEl) errEl.textContent = `原目录「${state.pickerDir}」不存在，已自动回到根目录`;
        await loadPickerDirs('/', true);
        return;
      }
      listEl.innerHTML = `<div class="dp-empty">${escapeHtml((d && d.msg) || (r && r.error) || '读取目录失败')}</div>`;
      return;
    }

    state.pickerDir = d.dir || '/';
    state.pickerParent = d.parent;
    state.pickerDirs = d.dirs || [];

    const seg = state.pickerDir.split('/').filter(Boolean);
    const crumbs = [`<span data-dpdir="/">我的网盘</span>`];
    seg.forEach((s, i) => {
      const p = '/' + seg.slice(0, i + 1).join('/');
      crumbs.push(`<i>/</i><span data-dpdir="${escapeAttr(p)}">${escapeHtml(s)}</span>`);
    });
    if (crumbEl) crumbEl.innerHTML = crumbs.join('');
    if (upBtn) upBtn.style.display = state.pickerDir !== '/' ? '' : 'none';
    if (tipEl) tipEl.textContent = `当前目录：${state.pickerDir}`;

    listEl.innerHTML = state.pickerDirs.length
      ? state.pickerDirs
          .map((dv) => `<div class="dp-item" data-dpdir="${escapeAttr(dv.path)}">📁 ${escapeHtml(dv.name)}</div>`)
          .join('')
      : '<div class="dp-empty">当前目录下没有子文件夹</div>';
  }

  function renderRecentDirs() {
    const box = $('recentDirsBox');
    const clearBtn = $('clearRecentDirs');
    if (!box) return;
    const list = Array.isArray(state.recentDirs) ? state.recentDirs : [];
    if (clearBtn) clearBtn.disabled = list.length === 0;
    if (!list.length) {
      box.innerHTML = '<span class="muted">暂无记录，保存过文件后会自动记住常用路径。</span>';
      return;
    }
    box.innerHTML = list
      .map((it) => {
        const p = it.path || '/';
        const label = p === '/' ? '根目录 /' : p;
        return `<span class="rchip">
          <span title="${escapeAttr(p)}">${escapeHtml(label)}</span>
          <span class="cnt">${it.count || 1}次</span>
          <span class="act" data-set-default="${escapeAttr(p)}">设为默认</span>
          <span class="rm" data-rm-recent="${escapeAttr(p)}" title="删除">×</span>
        </span>`;
      })
      .join('');
  }

  function verdict(el, res) {
    el.className = 'verdict ' + (res.level === 'ok' ? 'ok' : res.level);
    el.textContent = res.reason;
  }

  function paintChord(el, chord) {
    el.textContent = chord || '点击后按键';
    el.classList.toggle('empty', !chord);
  }

  function validateAll() {
    let bad = 0;
    const others2 = [state.hotkeyShot];
    const others1 = [state.hotkeyShotTransfer];
    const bs = Object.values(state.browserKeys).filter(Boolean);

    const r1 = HK.validate(state.hotkeyShot, { others: others1, browserShortcuts: bs });
    const r2 = state.hotkeyShotTransfer
      ? HK.validate(state.hotkeyShotTransfer, { others: others2, browserShortcuts: bs })
      : { level: 'ok', reason: '已留空（可选）' };
    verdict($('v1'), r1);
    verdict($('v2'), r2);
    if (r1.level === 'error') bad += 1;
    if (state.hotkeyShotTransfer && r2.level === 'error') bad += 1;
    // 两个动作互相重复也算错
    if (
      state.hotkeyShot &&
      state.hotkeyShotTransfer &&
      state.hotkeyShot.toLowerCase() === state.hotkeyShotTransfer.toLowerCase()
    ) {
      verdict($('v2'), { level: 'error', reason: '和「截图识码」重复了' });
      bad += 1;
    }
    $('save').disabled = bad > 0;
    return bad;
  }

  function startRecord(which) {
    if (state.recording) state.recording.el.classList.remove('recording');
    state.recording = { which, el: which === 1 ? $('chord1') : $('chord2') };
    state.recording.el.classList.add('recording');
    state.recording.el.textContent = '请按下组合键…';
    state.recording.el.focus();
  }

  function stopRecord() {
    if (!state.recording) return;
    state.recording.el.classList.remove('recording');
    state.recording = null;
    paintChord($('chord1'), state.hotkeyShot);
    paintChord($('chord2'), state.hotkeyShotTransfer);
  }

  function onKeyDown(e) {
    // 录制期间吞掉所有按键，避免触发浏览器行为
    if (!state.recording) return;
    e.preventDefault();
    e.stopPropagation();

    if (e.key === 'Escape') {
      stopRecord();
      return;
    }
    if (e.key === 'Backspace' || e.key === 'Delete') {
      if (state.recording.which === 1) state.hotkeyShot = '';
      else state.hotkeyShotTransfer = '';
      stopRecord();
      validateAll();
      return;
    }
    const chord = HK.fromEvent(e);
    if (!chord) return; // 只按了修饰键，继续等
    if (state.recording.which === 1) state.hotkeyShot = chord;
    else state.hotkeyShotTransfer = chord;
    stopRecord();
    validateAll();
  }

  async function load() {
    const opts = await A.getOptions();
    state.hotkeyShot = opts.hotkeyShot || '';
    state.hotkeyShotTransfer = opts.hotkeyShotTransfer || '';
    state.dirPath = opts.dirPath || '/';
    state.recentDirs = opts.recentDirs || [];
    state.theme = TH ? TH.normalizeThemeId(opts.theme) : 'DEFAULT';
    state.customTheme = TH ? TH.normalizeCustomTheme(opts.customTheme) : null;
    if (state.theme === 'CUSTOM') state.customOpen = true;
    fillCustomForm(state.customTheme);
    applyOptionsTheme();
    paintChord($('chord1'), state.hotkeyShot);
    paintChord($('chord2'), state.hotkeyShotTransfer);
    paintDirDisplay();
    $('alwaysAskPwd').checked = !!opts.alwaysAskPwd;
    renderRecentDirs();
    refreshAccount();

    // 浏览器级快捷键
    try {
      const cmds = await api.commands.getAll();
      const map = {};
      (cmds || []).forEach((c) => {
        if (c.name && c.name !== '_execute_action') map[c.name] = c.shortcut || '';
      });
      state.browserKeys = map;
      const tbody = $('browserKeys').querySelector('tbody');
      tbody.innerHTML = Object.entries(map)
        .map(([k, v]) => `<tr><td>${k}</td><td>${v || '<span class="muted">未绑定</span>'}</td></tr>`)
        .join('');
      $('browserHint').textContent = isFirefox
        ? 'Firefox：about:addons → 齿轮 → 管理扩展快捷键'
        : 'Chrome/Edge：chrome://extensions/shortcuts';
    } catch (e) {
      $('browserHint').textContent = '读取失败：' + (e.message || e);
    }

    // 保留键速查表
    $('reservedTable').innerHTML = HK.RESERVED.slice(0, 22)
      .map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`)
      .join('');

    // Firefox 权限
    if (isFirefox && api.permissions) {
      try {
        const has = await api.permissions.contains({ origins: ['<all_urls>'] });
        if (!has) $('permWarn').style.display = 'block';
      } catch {
        /* ignore */
      }
    }

    validateAll();
  }

  $('chord1').addEventListener('click', () => startRecord(1));
  $('chord1').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') startRecord(1);
  });
  $('chord2').addEventListener('click', () => startRecord(2));
  $('chord2').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') startRecord(2);
  });
  window.addEventListener('keydown', onKeyDown, true);

  $('clear2').addEventListener('click', () => {
    state.hotkeyShotTransfer = '';
    paintChord($('chord2'), '');
    validateAll();
  });

  $('reset').addEventListener('click', () => {
    state.hotkeyShot = A.DEFAULTS.hotkeyShot;
    state.hotkeyShotTransfer = A.DEFAULTS.hotkeyShotTransfer;
    paintChord($('chord1'), state.hotkeyShot);
    paintChord($('chord2'), state.hotkeyShotTransfer);
    validateAll();
  });

  $('save').addEventListener('click', async () => {
    if (validateAll() > 0) return;
    const dirPath = A.normalizeDirPath(state.dirPath || '/');
    state.dirPath = dirPath;
    paintDirDisplay();
    await A.setOptions({
      hotkeyShot: state.hotkeyShot,
      hotkeyShotTransfer: state.hotkeyShotTransfer,
      dirPath,
      alwaysAskPwd: !!$('alwaysAskPwd').checked,
    });
    $('savedMsg').textContent = '已保存，回到网页按一下试试';
    setTimeout(() => ($('savedMsg').textContent = ''), 2600);
  });

  if ($('alwaysAskPwd')) {
    $('alwaysAskPwd').addEventListener('change', async () => {
      await A.setOptions({ alwaysAskPwd: !!$('alwaysAskPwd').checked });
    });
  }

  if ($('accLogin')) {
    $('accLogin').addEventListener('click', async () => {
      if ($('accMsg')) $('accMsg').textContent = '正在打开百度网盘登录窗口…';
      const r = await A.bg('pan:login');
      const d = (r && r.data) || {};
      if ($('accMsg')) $('accMsg').textContent = d.loggedIn ? '登录成功' : d.msg || (r && r.error) || '登录未完成';
      await refreshAccount();
    });
  }

  if ($('accLogout')) {
    $('accLogout').addEventListener('click', async () => {
      $('accLogout').disabled = true;
      if ($('accMsg')) $('accMsg').textContent = '正在退出登录…';
      const r = await A.bg('pan:logout');
      const d = (r && r.data) || {};
      $('accLogout').disabled = false;
      if ($('accMsg')) $('accMsg').textContent = (d && d.msg) || (r && r.error) || '已退出登录';
      await refreshAccount();
    });
  }

  if ($('accRefresh')) {
    $('accRefresh').addEventListener('click', () => refreshAccount());
  }

  // ---- UI 美术风格切换与自定义编辑器 ----
  if ($('themeGrid') && TH) {
    $('themeGrid').addEventListener('click', async (e) => {
      const card = e.target.closest ? e.target.closest('.tcard[data-theme]') : null;
      if (!card) return;
      const next = TH.normalizeThemeId(card.getAttribute('data-theme'));
      state.theme = next;
      if (next === 'CUSTOM') state.customOpen = true;
      applyOptionsTheme();
      await A.setOptions({ theme: next });
      showThemeMsg(`已切换为 ${next}`);
    });
  }

  if ($('cycleThemeBtn') && TH) {
    $('cycleThemeBtn').addEventListener('click', async () => {
      const next = TH.nextThemeId(state.theme);
      state.theme = next;
      if (next === 'CUSTOM') state.customOpen = true;
      applyOptionsTheme();
      await A.setOptions({ theme: next });
      showThemeMsg(`已切换为 ${next}`);
    });
  }

  if ($('toggleCustomBtn')) {
    $('toggleCustomBtn').addEventListener('click', () => {
      state.customOpen = !state.customOpen;
      if (!state.customOpen && state.theme === 'CUSTOM') {
        // 允许在 CUSTOM 模式下手动收起编辑区
        const panel = $('customPanel');
        if (panel) panel.classList.remove('show');
        $('toggleCustomBtn').textContent = '展开自定义编辑器';
        return;
      }
      applyOptionsTheme();
    });
  }

  if ($('ctRadius')) {
    $('ctRadius').addEventListener('input', () => {
      if ($('ctRadiusVal')) $('ctRadiusVal').textContent = $('ctRadius').value;
    });
  }

  if ($('ctBannerUrl')) {
    $('ctBannerUrl').addEventListener('input', () => updateBannerPreview($('ctBannerUrl').value));
  }

  if ($('ctBannerClear')) {
    $('ctBannerClear').addEventListener('click', () => {
      if ($('ctBannerUrl')) $('ctBannerUrl').value = '';
      if ($('ctBannerFile')) $('ctBannerFile').value = '';
      updateBannerPreview('');
    });
  }

  if ($('ctBannerFile')) {
    $('ctBannerFile').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const dataUrl = await compressBannerFile(file);
        if ($('ctBannerUrl')) $('ctBannerUrl').value = dataUrl;
        updateBannerPreview(dataUrl);
        showThemeMsg('图片已压缩载入，点击「保存并应用」生效');
      } catch (err) {
        showThemeMsg('图片处理失败：' + ((err && err.message) || '未知错误'));
      }
    });
  }

  if ($('customPanel') && TH) {
    $('customPanel').addEventListener('click', (e) => {
      const btn = e.target.closest ? e.target.closest('[data-import-preset]') : null;
      if (!btn) return;
      const key = btn.getAttribute('data-import-preset');
      const preset = TH.CUSTOM_PRESETS[key];
      if (!preset) return;
      const curBanner = $('ctBannerUrl') ? $('ctBannerUrl').value : '';
      fillCustomForm({ ...preset, bannerUrl: curBanner });
      showThemeMsg(`已载入「${preset.name}」参数，点击保存应用`);
    });
  }

  if ($('ctApply') && TH) {
    $('ctApply').addEventListener('click', async () => {
      const custom = readCustomForm();
      state.customTheme = custom;
      state.theme = 'CUSTOM';
      state.customOpen = true;
      fillCustomForm(custom);
      applyOptionsTheme();
      await A.setOptions({ theme: 'CUSTOM', customTheme: custom });
      showThemeMsg('自定义风格已保存并同步到所有页面！');
    });
  }

  if ($('ctReset') && TH) {
    $('ctReset').addEventListener('click', async () => {
      const def = { ...TH.DEFAULT_CUSTOM };
      state.customTheme = def;
      fillCustomForm(def);
      if (state.theme === 'CUSTOM') applyOptionsTheme();
      await A.setOptions({ customTheme: def });
      showThemeMsg('已恢复自定义默认配置');
    });
  }

  if ($('pickDirBtn')) {
    $('pickDirBtn').addEventListener('click', async () => {
      const box = $('dirPicker');
      if (!box) return;
      box.classList.add('show');
      await loadPickerDirs(state.dirPath || '/');
    });
  }

  if ($('dpClose')) {
    $('dpClose').addEventListener('click', () => {
      if ($('dirPicker')) $('dirPicker').classList.remove('show');
    });
  }

  if ($('dpUp')) {
    $('dpUp').addEventListener('click', () => loadPickerDirs(state.pickerParent || '/'));
  }

  if ($('dpConfirm')) {
    $('dpConfirm').addEventListener('click', async () => {
      state.dirPath = A.normalizeDirPath(state.pickerDir || '/');
      paintDirDisplay();
      await A.setOptions({ dirPath: state.dirPath });
      if ($('dirPicker')) $('dirPicker').classList.remove('show');
      $('savedMsg').textContent = `默认路径已设为 ${state.dirPath}`;
      setTimeout(() => ($('savedMsg').textContent = ''), 2400);
    });
  }

  const onPickerClick = (e) => {
    const el = e.target.closest ? e.target.closest('[data-dpdir]') : null;
    if (el) loadPickerDirs(el.getAttribute('data-dpdir'));
  };
  if ($('dpList')) $('dpList').addEventListener('click', onPickerClick);
  if ($('dpCrumb')) $('dpCrumb').addEventListener('click', onPickerClick);

  async function handlePickerMkdir() {
    const inp = $('dpNewName');
    const errEl = $('dpErr');
    const raw = (inp && inp.value.trim()) || '';
    const chk = SP && SP.validateFolderName ? SP.validateFolderName(raw) : { ok: !!raw, name: raw, msg: '请输入文件夹名称' };
    if (!chk.ok) {
      if (errEl) errEl.textContent = chk.msg || '文件夹名不合法';
      return;
    }
    if (errEl) errEl.textContent = '';
    const base = state.pickerDir || '/';
    const path = `${base === '/' ? '' : base.replace(/\/+$/, '')}/${chk.name}`;
    const r = await A.bg('pan:mkdir', { path });
    const d = (r && r.data) || {};
    if (!r.ok || !d.ok) {
      if (errEl) errEl.textContent = (d && d.msg) || (r && r.error) || '新建目录失败';
      return;
    }
    if (inp) inp.value = '';
    await loadPickerDirs(base);
  }
  if ($('dpMkdir')) $('dpMkdir').addEventListener('click', handlePickerMkdir);
  if ($('dpNewName')) {
    $('dpNewName').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handlePickerMkdir();
      }
    });
  }

  if ($('resetDir')) {
    $('resetDir').addEventListener('click', async () => {
      state.dirPath = '/';
      paintDirDisplay();
      await A.setOptions({ dirPath: '/' });
      $('savedMsg').textContent = '默认路径已设为网盘根目录 /';
      setTimeout(() => ($('savedMsg').textContent = ''), 2200);
    });
  }

  if ($('clearRecentDirs')) {
    $('clearRecentDirs').addEventListener('click', async () => {
      state.recentDirs = await A.clearRecentDirs();
      renderRecentDirs();
    });
  }

  if ($('recentDirsBox')) {
    $('recentDirsBox').addEventListener('click', async (e) => {
      const setBtn = e.target.closest ? e.target.closest('[data-set-default]') : null;
      if (setBtn) {
        const p = A.normalizeDirPath(setBtn.getAttribute('data-set-default') || '/');
        state.dirPath = p;
        paintDirDisplay();
        await A.setOptions({ dirPath: p });
        $('savedMsg').textContent = `默认路径已设为 ${p}`;
        setTimeout(() => ($('savedMsg').textContent = ''), 2200);
        return;
      }
      const rmBtn = e.target.closest ? e.target.closest('[data-rm-recent]') : null;
      if (rmBtn) {
        state.recentDirs = await A.removeRecentDir(rmBtn.getAttribute('data-rm-recent'));
        renderRecentDirs();
      }
    });
  }

  $('openShortcuts').addEventListener('click', () => {
    A.bg('ui:openShortcuts');
  });

  const req = $('reqPerm');
  if (req) {
    req.addEventListener('click', async () => {
      try {
        const ok = await api.permissions.request({ origins: ['<all_urls>'] });
        $('permWarn').style.display = ok ? 'none' : 'block';
      } catch {
        /* ignore */
      }
    });
  }

  // ---- 按键测试 ----
  const testBox = $('testBox');
  if (testBox) {
    testBox.addEventListener('click', () => {
      testBox.classList.add('recording');
      testBox.textContent = '按下组合键…';
      testBox.focus();
    });
    testBox.addEventListener('keydown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        testBox.classList.remove('recording');
        paintChord(testBox, '');
        return;
      }
      const chord = HK.fromEvent(e);
      if (!chord) return;
      testBox.classList.remove('recording');
      testBox.textContent = chord;
      testBox.classList.remove('empty');

      const v = $('testVerdict');
      const res = HK.validate(chord, { others: [], browserShortcuts: [] });
      let msg = '';
      let level = 'ok';
      if (chord.toLowerCase() === String(state.hotkeyShot || '').toLowerCase()) {
        msg = `命中「截图识码」（${state.hotkeyShot}）`;
      } else if (state.hotkeyShotTransfer && chord.toLowerCase() === state.hotkeyShotTransfer.toLowerCase()) {
        msg = `命中「截图识码并直接转存」（${state.hotkeyShotTransfer}）`;
      } else {
        msg = `和已保存的热键不一致（当前：${state.hotkeyShot || '未设置'}）`;
        level = 'warn';
      }
      if (res.level === 'error') {
        msg += `；但该组合不可用：${res.reason}`;
        level = 'error';
      }
      v.className = 'verdict ' + level;
      v.textContent = msg;
    });
  }

  try {
    api.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes.recentDirs || changes.dirPath) {
        A.getOptions().then((opts) => {
          state.dirPath = opts.dirPath || '/';
          state.recentDirs = opts.recentDirs || [];
          paintDirDisplay();
          renderRecentDirs();
        });
      }
      if (changes.theme || changes.customTheme) {
        A.getOptions().then((opts) => {
          if (!TH) return;
          state.theme = TH.normalizeThemeId(opts.theme);
          state.customTheme = TH.normalizeCustomTheme(opts.customTheme);
          fillCustomForm(state.customTheme);
          applyOptionsTheme();
        });
      }
      if (changes.authUpdatedAt) refreshAccount();
    });
  } catch {
    /* ignore */
  }

  load();
})();
