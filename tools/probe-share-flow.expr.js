(async () => {
  const SURL = "%SURL%";
  const PWD = "%PWD%";
  const enc = encodeURIComponent;
  const out = { steps: [] };

  // 1) 提取码校验
  const vres = await fetch(
    '/share/verify?surl=' + enc(SURL) + '&t=' + Date.now() + '&channel=chunlei&web=1&app_id=250528&clienttype=0',
    {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: 'pwd=' + enc(PWD) + '&vcode=&vcode_str=',
    }
  );
  const vtext = await vres.text();
  out.steps.push({ step: 'verify', status: vres.status, body: vtext.slice(0, 300) });

  // 2) 带 pwd 打开分享页
  const pres = await fetch('/s/' + SURL + '?pwd=' + enc(PWD), { credentials: 'include' });
  const html = await pres.text();

  function grabYunData(src) {
    const key = 'yunData';
    let from = 0;
    while (true) {
      const i = src.indexOf(key, from);
      if (i < 0) return null;
      from = i + 1;
      let j = i + key.length;
      // 跳过 = 或 .setData( 之类
      while (j < src.length && j < i + 80 && src[j] !== '{') j += 1;
      if (src[j] !== '{') continue;
      let depth = 0;
      let inStr = false;
      let q = '';
      let esc = false;
      for (let k = j; k < src.length; k += 1) {
        const c = src[k];
        if (inStr) {
          if (esc) esc = false;
          else if (c === '\\') esc = true;
          else if (c === q) inStr = false;
          continue;
        }
        if (c === '"' || c === "'") {
          inStr = true;
          q = c;
          continue;
        }
        if (c === '{') depth += 1;
        else if (c === '}') {
          depth -= 1;
          if (depth === 0) {
            try {
              return JSON.parse(src.slice(j, k + 1));
            } catch (e) {
              return { parseError: String(e && e.message), slice: src.slice(j, j + 200) };
            }
          }
        }
      }
    }
  }

  const yun = grabYunData(html);
  out.steps.push({
    step: 'sharePage',
    finalUrl: pres.url,
    len: html.length,
    title: (html.split('<title>')[1] || '').split('</title>')[0] || '',
    yunFound: !!yun,
    yunKeys: yun ? Object.keys(yun).slice(0, 40) : null,
    pick: yun
      ? {
          shareid: yun.shareid,
          share_uk: yun.share_uk,
          uk: yun.uk,
          sekey: yun.sekey,
          isdir: yun.isdir,
          title: yun.title || yun.server_filename,
          fileLen: (yun.file_list || []).length,
        }
      : null,
    needPwdText: html.indexOf('请输入提取码') >= 0,
    invalidText:
      html.indexOf('链接不存在') >= 0 || html.indexOf('已失效') >= 0 || html.indexOf('你来晚了') >= 0,
    cookieHasBdclnd: document.cookie.indexOf('BDCLND') >= 0,
  });

  // 3) share/list
  if (yun && yun.shareid && (yun.share_uk || yun.uk)) {
    const uk = yun.share_uk || yun.uk;
    const lres = await fetch(
      '/share/list?uk=' + uk + '&shareid=' + yun.shareid +
        '&order=other&desc=1&showempty=0&web=1&page=1&num=100&dir=%2F&t=' + Date.now() +
        '&channel=chunlei&app_id=250528&clienttype=0',
      { credentials: 'include' }
    );
    const ltext = await lres.text();
    out.steps.push({ step: 'share/list', status: lres.status, body: ltext.slice(0, 400) });
  }

  return JSON.stringify(out, null, 1);
})()
