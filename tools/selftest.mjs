// 自检：两份 manifest + 文件完整性 + 解析/热键单元测试
// 用法: node tools/selftest.mjs
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const require = createRequire(import.meta.url);

let failures = 0;
const ok = (cond, label, extra = '') => {
  if (cond) console.log(`  PASS  ${label}`);
  else {
    failures += 1;
    console.log(`  FAIL  ${label}${extra ? ' -> ' + extra : ''}`);
  }
};

function checkManifest(file, expect) {
  console.log(`\n[manifest] ${file}`);
  let mf = null;
  try {
    mf = JSON.parse(readFileSync(resolve(root, file), 'utf8'));
    ok(true, 'JSON 可解析');
  } catch (e) {
    ok(false, 'JSON 可解析', e.message);
    return;
  }
  ok(mf.manifest_version === 3, 'manifest_version = 3');
  ok(!!mf.name && !!mf.version, 'name / version 存在');
  ok(Array.isArray(mf.permissions) && mf.permissions.includes('downloads'), '包含 downloads 权限');
  ok(Array.isArray(mf.permissions) && mf.permissions.includes('cookies'), '包含 cookies 权限');

  const hooks = {
    worker: mf.background?.service_worker,
    scripts: mf.background?.scripts || [],
  };
  if (expect.background === 'service_worker') {
    ok(!!hooks.worker, 'background.service_worker 存在');
  } else {
    ok(hooks.scripts.length >= 1, `background.scripts 有 ${hooks.scripts.length} 个文件`);
    ok(
      hooks.scripts.indexOf('src/lib/api.js') === 0,
      'Firefox: api.js 在 background.js 之前',
      JSON.stringify(hooks.scripts)
    );
  }

  const refs = [];
  if (hooks.worker) refs.push(hooks.worker);
  refs.push(...hooks.scripts);
  for (const cs of mf.content_scripts || []) refs.push(...(cs.js || []));
  for (const v of Object.values(mf.icons || {})) refs.push(v);
  if (mf.options_ui?.page) refs.push(mf.options_ui.page);

  const missing = refs.filter((p) => !existsSync(resolve(root, p)));
  ok(missing.length === 0, `引用的 ${refs.length} 个文件都存在`, missing.join(', '));

  const cmds = Object.keys(mf.commands || {});
  ok(cmds.length <= 4, `commands 数量 ${cmds.length}（浏览器上限 4）`);
  ok(
    ['shot-qr', 'shot-qr-transfer'].every((c) => cmds.includes(c)),
    '两个浏览器级命令都在',
    JSON.stringify(cmds)
  );

  const uiCs = (mf.content_scripts || []).find((c) => (c.js || []).some((f) => f.includes('src/content/ui.js')));
  const order = uiCs ? uiCs.js : [];
  ok(order.indexOf('vendor/jsQR.js') === 0, 'jsQR 最先加载');
  ok(
    order.indexOf('src/lib/api.js') < order.indexOf('src/content/ui.js'),
    'api.js 在 ui.js 之前',
    JSON.stringify(order)
  );
  ok(
    order.indexOf('src/content/overlay.js') < order.indexOf('src/content/ui.js') &&
      order.indexOf('src/content/popover.js') < order.indexOf('src/content/ui.js'),
    'overlay/popover 在 ui.js 之前'
  );
  ok(
    order.indexOf('src/lib/qr-decoder.js') >= 0 &&
      order.indexOf('src/lib/qr-decoder.js') < order.indexOf('src/content/overlay.js'),
    'qr-decoder.js 在 overlay.js 之前'
  );
  ok(
    order.indexOf('src/lib/themes.js') >= 0 &&
      order.indexOf('src/lib/themes.js') < order.indexOf('src/content/overlay.js'),
    'themes.js 在 overlay.js/popover.js/ui.js 之前'
  );
  const war = mf.web_accessible_resources || [];
  ok(
    war.some((r) => Array.isArray(r.resources) && r.resources.includes('assets/*')),
    'web_accessible_resources 暴露 assets/*'
  );

  const bridge = (mf.content_scripts || []).find((c) => (c.js || []).some((f) => f.includes('bridge.js')));
  ok(!!bridge, '网盘桥 content script 存在');
  ok(
    bridge ? (bridge.js || []).indexOf('src/lib/share-parse.js') < (bridge.js || []).indexOf('src/content/bridge.js') : false,
    'share-parse.js 在 bridge.js 之前'
  );

  if (expect.gecko) {
    ok(!!(mf.browser_specific_settings && mf.browser_specific_settings.gecko && mf.browser_specific_settings.gecko.id), 'Firefox 有 gecko.id');
  }
  if (expect.noServiceWorker) {
    ok(!hooks.worker, 'Firefox 未使用 service_worker');
  }

  // UTF-8 合法性（中文注释乱码会直接报语法错）
  const dec = new TextDecoder('utf-8', { fatal: true });
  const bad = [];
  for (const p of new Set(refs.filter((f) => f.endsWith('.js')))) {
    try {
      dec.decode(readFileSync(resolve(root, p)));
    } catch {
      bad.push(p);
    }
  }
  ok(bad.length === 0, '全部脚本为合法 UTF-8', bad.join(', '));
}

checkManifest('manifest.chrome.json', { background: 'service_worker' });
checkManifest('manifest.firefox.json', { background: 'scripts', gecko: true, noServiceWorker: true });

/* ------------------------- 解析 ------------------------- */
console.log('\n[share-parse]');
const P = require(resolve(root, 'src/lib/share-parse.js'));
const cases = [
  ['https://pan.baidu.com/s/1AbCdEfGh?pwd=7x2k', '1AbCdEfGh', '7x2k'],
  ['https://pan.baidu.com/s/1AbCdEfGh', '1AbCdEfGh', ''],
  ['链接: https://pan.baidu.com/s/1AbCdEfGh 提取码: 7x2k', '1AbCdEfGh', '7x2k'],
  ['1AbCdEfGh', '1AbCdEfGh', ''],
];
for (const [input, surl, pwd] of cases) {
  const r = P.parseShare(input);
  ok(r.surl === surl && r.pwd === pwd, `parseShare(${JSON.stringify(input.slice(0, 28))})`, JSON.stringify(r));
}
const htmlA = `<script>window.yunData = {"shareid":"987654","share_uk":"123456","sekey":"AbC%2BdE%3D","file_list":[{"fs_id":111}]};</script>`;
const A = P.extractYunData(htmlA);
ok(!!A && A.shareid === '987654' && A.sekey === 'AbC%2BdE%3D', 'yunData 解析 + sekey 原样');

console.log('\n[share-parse] surlVariants（分享码前导 1 的处理）');
const sv = P.surlVariants('1YugcDEn7LMR6w1oJyA0pjw');
ok(sv[0] === 'YugcDEn7LMR6w1oJyA0pjw', '优先去前导 1（verify 只认这种）', JSON.stringify(sv));
ok(sv.includes('1YugcDEn7LMR6w1oJyA0pjw'), '保留带 1 的兜底形式');
const sv2 = P.surlVariants('YugcDEn7LMR6w1oJyA0pjw');
ok(sv2[0] === 'YugcDEn7LMR6w1oJyA0pjw' && sv2.includes('1YugcDEn7LMR6w1oJyA0pjw'), '无前导 1 时也给出两种');
ok(P.surlVariants('').length === 0, '空值返回空数组');
const sv3 = P.surlVariants('12-3P3uaeFHOK4zzpIATV1A');
ok(sv3[0] === '2-3P3uaeFHOK4zzpIATV1A' && sv3[1] === '12-3P3uaeFHOK4zzpIATV1A', '带连字符的 surl 正确处理');

console.log('\n[share-parse] 增强解析与辅助函数');
const initCase = P.parseShare('https://pan.baidu.com/share/init?surl=RPkQcLDVP030poJvEW4bwA');
ok(initCase.surl === 'RPkQcLDVP030poJvEW4bwA' && initCase.pwd === '', 'parseShare 识别 /share/init?surl=');
const wapInitCase = P.parseShare('https://yun.baidu.com/wap/init?surl=RPkQcLDVP030poJvEW4bwA&pwd=8mgf');
ok(wapInitCase.surl === 'RPkQcLDVP030poJvEW4bwA' && wapInitCase.pwd === '8mgf', 'parseShare 识别 /wap/init?surl=&pwd=');
const nonBaidu = P.parseShare('https://example.com/s/abcdefg?pwd=1234', { strictUrl: true });
ok(nonBaidu.surl === '' && nonBaidu.pwd === '', 'strictUrl 拒绝非百度网盘 /s/ 链接');
const bareStrict = P.parseShare('1AbCdEfGh', { strictUrl: true });
ok(bareStrict.surl === '', 'strictUrl 拒绝裸字符串');
const longCode = P.parseShare('https://pan.baidu.com/s/1AbCdEfGh?code=12345678');
ok(longCode.surl === '1AbCdEfGh' && longCode.pwd === '', '超长 code 参数不误截取前 4 位');

ok(P.canonicalPathSurl('RPkQcLDVP030poJvEW4bwA') === '1RPkQcLDVP030poJvEW4bwA', 'canonicalPathSurl 补前导 1');
ok(P.canonicalPathSurl('1RPkQcLDVP030poJvEW4bwA') === '1RPkQcLDVP030poJvEW4bwA', 'canonicalPathSurl 保留前导 1');
ok(P.canonicalPathSurl('') === '', 'canonicalPathSurl 空值');

ok(P.normalizeSekey('AbC%2BdE%3D') === 'AbC+dE=', 'normalizeSekey 解码一次已编码 randsk');
ok(P.normalizeSekey('AbC+dE=') === 'AbC+dE=', 'normalizeSekey 保持未编码值不变');
ok(P.normalizeSekey('') === '', 'normalizeSekey 空值');

const cleaned = P.stripScriptsAndStyles('<div>可见</div><script>var x="已失效";</script><style>.a{}</style><p>请输入提取码</p>');
ok(!cleaned.includes('已失效') && cleaned.includes('请输入提取码'), 'stripScriptsAndStyles 过滤 script/style 防止误判');

const fsidJson = P.buildFsidListJson(['9007199254740993123', '12345']);
ok(fsidJson === '[9007199254740993123,12345]', 'buildFsidListJson 保留超大 64 位整数不失真', fsidJson);

console.log('\n[share-parse] 默认根目录与常用路径记忆');
ok(P.normalizeDir('') === '/', 'normalizeDir 空值默认网盘根目录 /');
ok(P.normalizeDir('/电影/') === '/电影', 'normalizeDir 去掉尾斜杠');
ok(P.normalizeDir('学习资料//PDF') === '/学习资料/PDF', 'normalizeDir 补前导斜杠并去重斜杠');
let rdirs = P.updateRecentDirs([], '/电影', 1000);
rdirs = P.updateRecentDirs(rdirs, '/学习', 2000);
rdirs = P.updateRecentDirs(rdirs, '/电影/', 3000);
rdirs = P.updateRecentDirs(rdirs, '/', 4000);
ok(rdirs.length === 3 && rdirs[0].path === '/电影' && rdirs[0].count === 2, '常用路径按频次降序排第一', JSON.stringify(rdirs));
ok(rdirs[1].path === '/' && rdirs[2].path === '/学习', '同频路径按最近使用时间降序', JSON.stringify(rdirs));
const removed = P.removeFromRecentDirs(rdirs, '/学习');
ok(removed.length === 2 && !removed.some((x) => x.path === '/学习'), 'removeFromRecentDirs 正确移除指定路径');
let capped = [];
for (let i = 1; i <= 10; i += 1) capped = P.updateRecentDirs(capped, `/dir${i}`, i * 100, 8);
ok(capped.length === 8, '常用路径最多保留 8 条', String(capped.length));

console.log('\n[share-parse] 多链接提取与文件夹名校验');
const multi = P.extractShareLinks([
  { url: 'https://pan.baidu.com/s/1FirstLinkAA', text: '资源A https://pan.baidu.com/s/1FirstLinkAA 提取码：abcd', label: '资源A' },
  { url: 'https://pan.baidu.com/share/init?surl=FirstLinkAA', label: '重复项' },
  { text: '第二个链接 https://pan.baidu.com/s/1SecondLinkBB?pwd=7x2k 和第三个 https://yun.baidu.com/s/1ThirdLinkCC 提取码: qwer' },
]);
ok(multi.length === 3, '多链接提取并按 surl 去重', JSON.stringify(multi));
ok(multi[0].pwd === 'abcd' && multi[0].label === '资源A', '保留首个链接邻近提取码与标签', JSON.stringify(multi[0]));
ok(multi[1].pwd === '7x2k' && multi[2].pwd === 'qwer', '纯文本中多链接各自匹配正确提取码', JSON.stringify(multi.slice(1)));
ok(P.validateFolderName('电影合集').ok === true, '合法文件夹名通过校验');
ok(P.validateFolderName('a/b').ok === false && P.validateFolderName('..').ok === false && P.validateFolderName('').ok === false, '非法文件夹名被拦截');

/* ------------------------- 热键 ------------------------- */
console.log('\n[hotkeys]');
const HK = require(resolve(root, 'src/lib/hotkeys.js'));
const v = (c, ctx) => HK.validate(c, ctx || {}).level;

ok(HK.fromEvent({ ctrlKey: false, altKey: true, shiftKey: true, metaKey: false, key: 'Q' }) === 'Alt+Shift+Q', 'fromEvent 规范化');
ok(HK.fromEvent({ ctrlKey: true, altKey: false, shiftKey: false, metaKey: false, key: 'F5' }) === 'Ctrl+F5', 'fromEvent F5');
ok(HK.fromEvent({ ctrlKey: true, altKey: false, shiftKey: false, metaKey: false, key: 'Shift' }) === '', 'fromEvent 只按修饰键返回空');
ok(HK.fromEvent({ ctrlKey: false, altKey: true, shiftKey: false, metaKey: false, key: 'Ω', code: 'KeyZ' }) === 'Alt+Z', 'fromEvent 优先用 e.code 还原字母键');

ok(v('Alt+Shift+Q') === 'ok', 'Alt+Shift+Q 可用');
ok(v('Ctrl+Alt+K') === 'ok', 'Ctrl+Alt+K 可用');
ok(v('Ctrl+F2') === 'ok', 'Ctrl+F2 带修饰键可用');
ok(v('Ctrl+W') === 'error', 'Ctrl+W 判定浏览器保留');
ok(v('Alt+Tab') === 'error', 'Alt+Tab 判定系统占用');
ok(v('F5') === 'error', 'F5 判定保留');
ok(v('F2') === 'error' && HK.validate('F2').code === 'bare-fn', '裸 F2 判定 bare-fn');
ok(v('Ctrl+F5') === 'error', 'Ctrl+F5 判定浏览器保留');
ok(v('Escape') === 'error', 'Esc 判定保留');
ok(v('A') === 'error', '裸字母被拒');
ok(v('Shift+A') === 'error', '仅 Shift 被拒');
ok(v('') === 'error', '空值被拒');
ok(v('Ctrl+Space') === 'warn', 'Ctrl+Space 给风险提醒');
ok(v('Ctrl+Alt+K', { others: ['ctrl+alt+k'] }) === 'error', '与另一动作重复被拒');
ok(v('Alt+Shift+Q', { browserShortcuts: ['Alt+Shift+Q'] }) === 'warn', '与浏览器级快捷键重复给提醒');

ok(HK.match({ ctrlKey: false, altKey: true, shiftKey: true, metaKey: false, key: 'q' }, 'Alt+Shift+Q') === true, 'match 命中');
ok(HK.match({ ctrlKey: true, altKey: true, shiftKey: true, metaKey: false, key: 'q' }, 'Alt+Shift+Q') === false, 'match 多余的 Ctrl 不命中');
ok(HK.match({ ctrlKey: false, altKey: true, shiftKey: false, metaKey: false, key: 'Ω', code: 'KeyZ' }, 'Alt+Z') === true, 'match 支持 e.code');

/* ------------------------- 静态回归检查 ------------------------- */
console.log('\n[static checks]');
const bridgeSrc = readFileSync(resolve(root, 'src/content/bridge.js'), 'utf8');
ok(bridgeSrc.includes('if (isFirefox) return run;'), 'bridge.js 支持 Firefox Promise 消息返回');
ok(bridgeSrc.includes('globalThis.__PANQR_BRIDGE__'), 'bridge.js 具备防重复注入守卫');
ok(bridgeSrc.includes('clearBdclnd'), 'bridge.js 无码探测前清理 BDCLND');
ok(bridgeSrc.includes('normalizeSekey'), 'bridge.js 对 sekey/randsk 做反二次编码处理');
ok(bridgeSrc.includes('rtype=0'), 'bridge.js mkdir 使用 rtype=0 避免生成时间戳副本目录');
ok(bridgeSrc.includes('dirExists'), 'bridge.js 转存前检查目录是否已存在');

const apiSrc = readFileSync(resolve(root, 'src/lib/api.js'), 'utf8');
ok(apiSrc.includes("dirPath: '/'"), 'api.js 默认保存路径为网盘根目录 /');
ok(apiSrc.includes('recordRecentDir'), 'api.js 提供常用路径记忆 API');

const overlaySrc = readFileSync(resolve(root, 'src/content/overlay.js'), 'utf8');
ok(overlaySrc.includes('NS.isOpen = () => !!state;'), 'overlay.js 导出 isOpen');
ok(overlaySrc.includes('buildOverlayCss'), 'overlay.js 接入主题样式');

const popoverSrc = readFileSync(resolve(root, 'src/content/popover.js'), 'utf8');
ok(/act === 'up'[\s\S]{0,60}loadList\('\/'\)/.test(popoverSrc), 'popover.js 分享根目录面包屑调用 loadList');
ok(popoverSrc.includes('openViewer') && popoverSrc.includes('qrWebpage') && popoverSrc.includes('qrMedia') && popoverSrc.includes('qrDownload') && popoverSrc.includes('qrText'), 'popover.js 包含通用二维码全部分支与全屏预览器');
ok(!popoverSrc.includes('data-el="dirinput"') && popoverSrc.includes('openInPanel') && popoverSrc.includes('data-act="saveUp"'), 'popover.js 使用传统目录树选择并支持面板次级页');
ok(popoverSrc.includes('buildSurfaceCss') && popoverSrc.includes("act === 'cycleTheme'"), 'popover.js 支持主题渲染与一键切换');

const uiSrc = readFileSync(resolve(root, 'src/content/ui.js'), 'utf8');
ok(uiSrc.includes("fab.classList.toggle('hide', opened)"), 'ui.js 打开面板时隐藏气泡、关闭时恢复');
ok(uiSrc.includes('setLoginBtnVisible(false)') && !uiSrc.includes('in-dir'), 'ui.js 登录后隐藏登录按钮且移除顶层保存到栏');
ok(uiSrc.includes('获取文件') && uiSrc.includes('获取本页度盘链接') && uiSrc.includes('sel-link') && uiSrc.includes('PO.openInPanel'), 'ui.js 支持获取文件次级页与多链接选择栏');
ok(uiSrc.includes('themebtn') && uiSrc.includes('cycleTheme') && uiSrc.includes('buildSurfaceCss'), 'ui.js 包含一键切换美术风格按钮与实时渲染');

const optHtml = readFileSync(resolve(root, 'src/options/options.html'), 'utf8');
ok(optHtml.includes('id="accLogout"') && optHtml.includes('id="dirPicker"') && !optHtml.includes('id="dirPath"'), 'options.html 包含账号退出与传统目录选择器');
ok(
  optHtml.includes('data-theme="DEFAULT"') &&
    optHtml.includes('data-theme="JIA_HAO"') &&
    optHtml.includes('data-theme="AI_CHAN_WAIFUS"') &&
    optHtml.includes('data-theme="CUSTOM"') &&
    optHtml.includes('id="ctApply"'),
  'options.html 包含 4 套主题卡片与自定义编辑器'
);

const bgSrc = readFileSync(resolve(root, 'src/background.js'), 'utf8');
ok(bgSrc.includes("'qr:inspect'") && bgSrc.includes("'qr:openTab'") && bgSrc.includes("'qr:download'") && bgSrc.includes("'pan:logout'"), 'background.js 注册通用二维码与退出登录路由');
ok(bgSrc.includes("'src/lib/themes.js'"), 'background.js 动态补注入列表包含 themes.js');

/* ------------------------- 主题引擎 ------------------------- */
console.log('\n[themes]');
const TH = require(resolve(root, 'src/lib/themes.js'));
ok(
  TH.nextThemeId('DEFAULT') === 'JIA_HAO' &&
    TH.nextThemeId('JIA_HAO') === 'AI_CHAN_WAIFUS' &&
    TH.nextThemeId('AI_CHAN_WAIFUS') === 'CUSTOM' &&
    TH.nextThemeId('CUSTOM') === 'DEFAULT',
  '主题一键循环顺序正确 (DEFAULT -> JIA_HAO -> AI_CHAN_WAIFUS -> CUSTOM -> DEFAULT)'
);
const safeCustom = TH.normalizeCustomTheme({
  primary: 'not-a-color',
  radius: 999,
  font: 'invalid',
  bannerUrl: 'javascript:alert(1)',
});
ok(
  safeCustom.primary === TH.DEFAULT_CUSTOM.primary &&
    safeCustom.radius === 20 &&
    safeCustom.font === 'default' &&
    safeCustom.bannerUrl === '',
  'normalizeCustomTheme 拦截非法色值/超界圆角与危险 javascript: 横幅链接',
  JSON.stringify(safeCustom)
);
const validBanner = TH.normalizeCustomTheme({ bannerUrl: 'data:image/jpeg;base64,/9j/4AAQ' });
ok(validBanner.bannerUrl.startsWith('data:image/jpeg;base64,'), 'normalizeCustomTheme 允许合法 data:image 与 https 横幅');

for (const tid of ['DEFAULT', 'JIA_HAO', 'AI_CHAN_WAIFUS', 'CUSTOM']) {
  const meta = TH.getThemeMeta(tid, null, (rel) => `ext://${rel}`, 1);
  ok(meta.id === tid && !!meta.title && !!meta.fabText, `getThemeMeta(${tid}) 字段完整`);
}
ok(TH.buildSurfaceCss('DEFAULT') === '', 'DEFAULT 保持原版样式零侵入');
ok(TH.buildSurfaceCss('JIA_HAO').includes('#00ff41'), 'JIA_HAO 生成黑客帝国荧光绿样式');
ok(TH.buildSurfaceCss('AI_CHAN_WAIFUS').includes('#ff6ba9'), 'AI_CHAN_WAIFUS 生成像素二次元样式');
ok(TH.buildOverlayCss('JIA_HAO').includes('#00ff41') && TH.buildOverlayCss('AI_CHAN_WAIFUS').includes('#ff6ba9'), 'overlay 主题样式生效');
ok(TH.buildOptionsCss('JIA_HAO').includes('#00ff41') && TH.buildOptionsCss('AI_CHAN_WAIFUS').includes('#f472b6'), 'options 主题样式生效');
for (const asset of ['assets/jiahao-banner.jpg', 'assets/waifu-banner.jpg', 'assets/waifu-fab.jpg']) {
  ok(existsSync(resolve(root, asset)), `主题美术素材存在: ${asset}`);
}

/* ------------------------- 通用二维码工具 ------------------------- */
console.log('\n[qr-utils]');
const QU = require(resolve(root, 'src/lib/qr-utils.js'));
ok(QU.classifyQrContent('https://example.com/article/123').kind === 'webpage', '普通网页 URL 判为 webpage');
const imgRes = QU.classifyQrContent('https://cdn.example.com/pic/demo.gif?v=1');
ok(imgRes.kind === 'media' && imgRes.mediaType === 'image' && imgRes.filename === 'demo.gif', '动图链接判为 media(image)');
const vidRes = QU.classifyQrContent('https://cdn.example.com/v/clip.mp4');
ok(vidRes.kind === 'media' && vidRes.mediaType === 'video', '视频链接判为 media(video)');
const audRes = QU.classifyQrContent('https://cdn.example.com/a/song.mp3');
ok(audRes.kind === 'media' && audRes.mediaType === 'audio', '音频链接判为 media(audio)');
const dlRes = QU.classifyQrContent('https://dl.example.com/release/app-v1.apk');
ok(dlRes.kind === 'download' && dlRes.filename === 'app-v1.apk', '安装包链接判为 download');
const dataImg = QU.classifyQrContent('data:image/png;base64,iVBORw0KGgo=');
ok(dataImg.kind === 'media' && dataImg.mediaType === 'image', 'data:image 判为 media(image)');
ok(QU.classifyQrContent('WIFI:T:WPA;S:MyWifi;P:123456;;').kind === 'text', '非 HTTP 文本判为 text');
ok(QU.classifyQrContent('javascript:alert(1)').kind === 'text', '危险 javascript: 协议按纯文本处理');

const hdrDl = QU.classifyByHeaders({
  url: 'https://cdn.example.com/get?id=99',
  contentType: 'application/octet-stream',
  contentDisposition: "attachment; filename*=UTF-8''%E6%B5%8B%E8%AF%95%E5%8C%85.zip",
});
ok(hdrDl.kind === 'download' && hdrDl.filename === '测试包.zip', '响应头 attachment + RFC5987 文件名解析', JSON.stringify(hdrDl));
const hdrImg = QU.classifyByHeaders({
  url: 'https://cdn.example.com/image?id=1',
  contentType: 'image/webp; charset=binary',
  contentDisposition: '',
});
ok(hdrImg.kind === 'media' && hdrImg.mediaType === 'image', '无后缀图片靠 Content-Type 判为 media(image)');
const hdrHtml = QU.classifyByHeaders({
  url: 'https://example.com/',
  contentType: 'text/html; charset=utf-8',
  contentDisposition: '',
});
ok(hdrHtml.kind === 'webpage', 'text/html 判为 webpage');

ok(QU.sanitizeFilename('..\\..\\evil:file*name?.zip') === 'evil_file_name_.zip', 'sanitizeFilename 清理路径遍历与非法字符');

const meta = QU.extractPageMeta(
  '<html><head><title>示例页</title><meta property="og:description" content="网页简介 &amp; 预览"><meta property="og:image" content="/cover.png"><link rel="icon" href="/fav.ico"></head><body><h1>正文内容</h1><script>var bad=1;</script></body></html>',
  'https://example.com/posts/1'
);
ok(
  meta.title === '示例页' &&
    meta.description === '网页简介 & 预览' &&
    meta.ogImage === 'https://example.com/cover.png' &&
    meta.favicon === 'https://example.com/fav.ico' &&
    meta.excerpt.includes('正文内容') &&
    !meta.excerpt.includes('var bad'),
  'extractPageMeta 解析标题/简介/OG图/图标/摘要',
  JSON.stringify(meta)
);

ok(QU.isFrameAllowed('', '') === true, '无限制头允许 iframe 缩略图');
ok(QU.isFrameAllowed('SAMEORIGIN', '') === false, 'X-Frame-Options: SAMEORIGIN 禁止 iframe');
ok(QU.isFrameAllowed('', "default-src 'self'; frame-ancestors 'none'") === false, 'CSP frame-ancestors 禁止 iframe');
ok(QU.isFrameAllowed('', 'frame-ancestors *') === true, 'CSP frame-ancestors * 允许 iframe');

/* ------------------------- 异形二维码解码 ------------------------- */
console.log('\n[qr-decoder] 异形/美化二维码增强识别');
const jsQR = require(resolve(root, 'vendor/jsQR.js'));
const QD = require(resolve(root, 'src/lib/qr-decoder.js'));

function readSamplePng(p) {
  const buf = readFileSync(p);
  let pos = 8, w = 0, h = 0, bitDepth = 0, colorType = 0, plte = null;
  const idats = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    pos += 12 + len;
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); bitDepth = data[8]; colorType = data[9]; }
    else if (type === 'PLTE') plte = data;
    else if (type === 'IDAT') idats.push(data);
    else if (type === 'IEND') break;
  }
  const raw = inflateSync(Buffer.concat(idats));
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : 1;
  const stride = Math.ceil((w * bitDepth * (colorType === 6 ? 4 : colorType === 2 ? 3 : 1)) / 8);
  const recon = new Uint8Array(h * stride);
  const paeth = (a, b, c) => {
    const p0 = a + b - c;
    const pa = Math.abs(p0 - a), pb = Math.abs(p0 - b), pc = Math.abs(p0 - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };
  let s = 0;
  for (let y = 0; y < h; y += 1) {
    const flt = raw[s++];
    const rowOff = y * stride;
    for (let x = 0; x < stride; x += 1) {
      const v = raw[s++];
      const a = x >= bpp ? recon[rowOff + x - bpp] : 0;
      const b = y > 0 ? recon[rowOff - stride + x] : 0;
      const c = x >= bpp && y > 0 ? recon[rowOff - stride + x - bpp] : 0;
      recon[rowOff + x] = (flt === 1 ? v + a : flt === 2 ? v + b : flt === 3 ? v + ((a + b) >> 1) : flt === 4 ? v + paeth(a, b, c) : v) & 255;
    }
  }
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      if (colorType === 3 && plte) {
        const iv = bitDepth === 1 ? (recon[y * stride + (x >> 3)] >> (7 - (x & 7))) & 1 : recon[y * stride + x];
        rgba[i * 4] = plte[iv * 3]; rgba[i * 4 + 1] = plte[iv * 3 + 1]; rgba[i * 4 + 2] = plte[iv * 3 + 2]; rgba[i * 4 + 3] = 255;
      } else {
        const val = colorType === 0 ? (bitDepth === 1 ? ((recon[y * stride + (x >> 3)] >> (7 - (x & 7))) & 1) * 255 : recon[y * stride + x]) : recon[i * bpp];
        rgba[i * 4] = val; rgba[i * 4 + 1] = colorType >= 2 ? recon[i * bpp + 1] : val; rgba[i * 4 + 2] = colorType >= 2 ? recon[i * bpp + 2] : val; rgba[i * 4 + 3] = 255;
      }
    }
  }
  return { width: w, height: h, data: rgba };
}

const samplePng = readSamplePng(resolve(root, 'tools/qr-sample.png'));
const baseDec = jsQR(samplePng.data, samplePng.width, samplePng.height);
const qrN = baseDec ? 17 + baseDec.version * 4 : 0;
ok(!!baseDec && qrN > 0, '基准二维码样本解码成功');

if (baseDec && qrN > 0) {
  const tl = baseDec.location.topLeftCorner, tr = baseDec.location.topRightCorner, bl = baseDec.location.bottomLeftCorner;
  const mat = Array.from({ length: qrN }, (_, r) =>
    Array.from({ length: qrN }, (_, c) => {
      const u = (c + 0.5) / qrN, v = (r + 0.5) / qrN;
      const px = Math.round(tl.x + (tr.x - tl.x) * u + (bl.x - tl.x) * v);
      const py = Math.round(tl.y + (tr.y - tl.y) * u + (bl.y - tl.y) * v);
      const idx = (py * samplePng.width + px) * 4;
      return (0.299 * samplePng.data[idx] + 0.587 * samplePng.data[idx + 1] + 0.114 * samplePng.data[idx + 2]) < 128 ? 1 : 0;
    })
  );
  const synthQr = ({ dotRatio = 0.4, finderStyle = 'circle', logoFrac = 0, fg = [0, 0, 0], bg = [255, 255, 255] }) => {
    const m = 8, qz = 4, W = (qrN + qz * 2) * m;
    const data = new Uint8ClampedArray(W * W * 4);
    for (let i = 0; i < W * W; i += 1) { data[i * 4] = bg[0]; data[i * 4 + 1] = bg[1]; data[i * 4 + 2] = bg[2]; data[i * 4 + 3] = 255; }
    const setPx = (x, y, col) => { if (x >= 0 && y >= 0 && x < W && y < W) { const o = (y * W + x) * 4; data[o] = col[0]; data[o + 1] = col[1]; data[o + 2] = col[2]; } };
    const isF = (r, c) => (r < 7 && c < 7) || (r < 7 && c >= qrN - 7) || (r >= qrN - 7 && c < 7);
    const rad = dotRatio * m;
    for (let r = 0; r < qrN; r += 1) {
      for (let c = 0; c < qrN; c += 1) {
        if (!mat[r][c] || (finderStyle && isF(r, c))) continue;
        const cx = (qz + c + 0.5) * m, cy = (qz + r + 0.5) * m;
        for (let py = Math.floor((qz + r) * m); py < Math.floor((qz + r + 1) * m); py += 1) {
          for (let px = Math.floor((qz + c) * m); px < Math.floor((qz + c + 1) * m); px += 1) {
            if ((px + 0.5 - cx) ** 2 + (py + 0.5 - cy) ** 2 <= rad * rad) setPx(px, py, fg);
          }
        }
      }
    }
    if (finderStyle) {
      for (const [fcx, fcy] of [[qz + 3.5, qz + 3.5], [qz + qrN - 3.5, qz + 3.5], [qz + 3.5, qz + qrN - 3.5]]) {
        const cx = fcx * m, cy = fcy * m;
        for (let py = Math.floor(cy - 3.6 * m); py <= Math.ceil(cy + 3.6 * m); py += 1) {
          for (let px = Math.floor(cx - 3.6 * m); px <= Math.ceil(cx + 3.6 * m); px += 1) {
            const d = Math.hypot((px + 0.5 - cx) / m, (py + 0.5 - cy) / m);
            if ((d >= 2.5 && d <= 3.5) || d <= 1.5) setPx(px, py, fg);
          }
        }
      }
    }
    if (logoFrac) {
      const lw = Math.round(qrN * m * logoFrac), x0 = Math.round((W - lw) / 2);
      for (let y = x0; y < x0 + lw; y += 1) for (let x = x0; x < x0 + lw; x += 1) setPx(x, y, bg);
      const pad = Math.round(lw * 0.2);
      for (let y = x0 + pad; y < x0 + lw - pad; y += 1) for (let x = x0 + pad; x < x0 + lw - pad; x += 1) setPx(x, y, fg);
    }
    return { data, width: W, height: W };
  };

  const dinoQr = synthQr({ dotRatio: 0.39, finderStyle: 'circle', logoFrac: 0.21 });
  ok(QD.decodeFromRgba(dinoQr.data, dinoQr.width, dinoQr.height, jsQR) === baseDec.data, '兼容 Chrome 小恐龙风格（圆点+圆环定位眼+中心Logo）');

  const yellowQr = synthQr({ dotRatio: 0.42, finderStyle: 'circle', fg: [245, 200, 15] });
  ok(QD.decodeFromRgba(yellowQr.data, yellowQr.width, yellowQr.height, jsQR) === baseDec.data, '兼容低对比度黄码白底圆点二维码');

  const darkQr = synthQr({ dotRatio: 0.4, finderStyle: 'circle', bg: [15, 23, 42], fg: [240, 248, 255], logoFrac: 0.18 });
  ok(QD.decodeFromRgba(darkQr.data, darkQr.width, darkQr.height, jsQR) === baseDec.data, '兼容深色模式反色圆点+Logo二维码');

  const dottedEyesQr = synthQr({ dotRatio: 0.4, finderStyle: '', logoFrac: 0.18 });
  ok(QD.decodeFromRgba(dottedEyesQr.data, dottedEyesQr.width, dottedEyesQr.height, jsQR) === baseDec.data, '兼容全点阵化定位眼+Logo二维码');
}

console.log(failures === 0 ? '\nALL PASS\n' : `\n${failures} FAILURE(S)\n`);
process.exit(failures === 0 ? 0 : 1);
