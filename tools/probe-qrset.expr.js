(async () => {
  const LIST = %LIST%;
  const out = [];
  const enc = encodeURIComponent;

  function strip(surl) {
    return surl.replace(/^1/, '');
  }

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
      return { raw: t.slice(0, 100) };
    }
  }

  function findBlob(html) {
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

  for (const item of LIST) {
    const row = { name: item.name, surl: item.surl, pwd: item.pwd };
    // 1) 带前导 1 的 surl（旧逻辑）
    row.verifyWithOne = (await verify(item.surl, item.pwd)).errno;
    // 2) 去掉前导 1（新逻辑）
    row.verifyStripped = (await verify(strip(item.surl), item.pwd)).errno;
    // 3) 打开分享页
    const res = await fetch('/s/' + item.surl, { credentials: 'include' });
    const html = await res.text();
    const blob = findBlob(html);
    row.page = {
      finalUrl: res.url.replace('https://pan.baidu.com', ''),
      len: html.length,
      title: (html.split('<title>')[1] || '').split('</title>')[0] || '',
      invalidText: html.indexOf('链接不存在') >= 0 || html.indexOf('已失效') >= 0,
      needPwdText: html.indexOf('请输入提取码') >= 0,
      blob: blob
        ? { shareid: blob.shareid, share_uk: blob.share_uk, files: (blob.file_list || []).length, sekey: blob.sekey || '', isdir: blob.isdir }
        : null,
    };
    out.push(row);
  }
  return JSON.stringify(out, null, 1);
})()
