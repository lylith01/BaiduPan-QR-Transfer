(async () => {
  const SURL = "%SURL%";
  const PWD = "%PWD%";
  const enc = encodeURIComponent;
  const out = {};

  async function verify(surl, pwd) {
    const r = await fetch(
      '/share/verify?surl=' + enc(surl) + '&t=' + Date.now() + '&channel=chunlei&web=1&app_id=250528&clienttype=0',
      {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: 'pwd=' + enc(pwd) + '&vcode=&vcode_str=',
      }
    );
    const t = (await r.text()).trim();
    try {
      return JSON.parse(t);
    } catch (e) {
      return { raw: t.slice(0, 120) };
    }
  }

  function blobOf(html) {
    const at = html.indexOf('"share_uk"');
    if (at < 0) return null;
    const opens = [];
    for (let i = at; i >= 0 && opens.length < 60; i -= 1) if (html[i] === '{') opens.push(i);
    for (const start of opens) {
      let depth = 0,
        inStr = false,
        q = '',
        esc = false;
      for (let k = start; k < html.length; k += 1) {
        const c = html[k];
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
          if (!depth) {
            try {
              const o = JSON.parse(html.slice(start, k + 1));
              if (o && (o.share_uk || o.shareid)) return o;
            } catch (e) {}
            break;
          }
        }
      }
    }
    return null;
  }

  out.verifyNoOne = (await verify(SURL.replace(/^1/, ''), PWD)).errno;
  out.verifyWithOne = (await verify(SURL, PWD)).errno;
  out.verifyEmptyPwd = (await verify(SURL.replace(/^1/, ''), '')).errno;

  const r1 = await fetch('/s/' + SURL, { credentials: 'include' });
  const h1 = await r1.text();
  const b1 = blobOf(h1);
  out.pageNoPwdParam = {
    finalUrl: r1.url.replace('https://pan.baidu.com', ''),
    title: (h1.split('<title>')[1] || '').split('</title>')[0] || '',
    needPwdText: h1.indexOf('请输入提取码') >= 0,
    invalidText: h1.indexOf('链接不存在') >= 0,
    blob: b1 ? { shareid: b1.shareid, uk: b1.share_uk, files: (b1.file_list || []).length, isdir: b1.isdir } : null,
  };

  const r2 = await fetch('/s/' + SURL + '?pwd=' + enc(PWD), { credentials: 'include' });
  const h2 = await r2.text();
  const b2 = blobOf(h2);
  out.pageWithPwdParam = {
    finalUrl: r2.url.replace('https://pan.baidu.com', ''),
    title: (h2.split('<title>')[1] || '').split('</title>')[0] || '',
    needPwdText: h2.indexOf('请输入提取码') >= 0,
    blob: b2 ? { shareid: b2.shareid, uk: b2.share_uk, files: (b2.file_list || []).length } : null,
  };

  return JSON.stringify(out, null, 1);
})()
