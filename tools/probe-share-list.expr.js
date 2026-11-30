(async () => {
  const SURL = "%SURL%";
  const PWD = "%PWD%";
  const enc = encodeURIComponent;
  const out = {};

  // 校验（surl 去掉前导 1）
  const v = await fetch(
    '/share/verify?surl=' + enc(SURL.replace(/^1/, '')) + '&t=' + Date.now() + '&channel=chunlei&web=1&app_id=250528&clienttype=0',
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
  const vt = await v.text();
  try {
    out.verify = JSON.parse(vt.trim());
  } catch (e) {
    out.verify = { raw: vt.slice(0, 120) };
  }

  const res = await fetch('/s/' + SURL, { credentials: 'include' });
  const html = await res.text();
  const at = html.indexOf('"share_uk"');
  let obj = null;
  if (at > 0) {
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
              if (o && o.shareid && o.share_uk) {
                obj = o;
              }
            } catch (e) {}
            break;
          }
        }
      }
      if (obj) break;
    }
  }
  out.blob = obj ? { shareid: obj.shareid, share_uk: obj.share_uk, fileLen: (obj.file_list || []).length } : null;

  if (obj) {
    const uk = obj.share_uk;
    const lr = await fetch(
      '/share/list?uk=' + uk + '&shareid=' + obj.shareid +
        '&order=other&desc=1&showempty=0&web=1&page=1&num=100&dir=%2F&t=' + Date.now() +
        '&channel=chunlei&app_id=250528&clienttype=0',
      { credentials: 'include' }
    );
    const lt = await lr.text();
    let lj = null;
    try {
      lj = JSON.parse(lt);
    } catch (e) {
      lj = { raw: lt.slice(0, 200) };
    }
    out.list = {
      errno: lj && lj.errno,
      count: (lj && lj.list && lj.list.length) || 0,
      first: lj && lj.list && lj.list[0] && {
        name: lj.list[0].server_filename,
        fs_id: lj.list[0].fs_id,
        isdir: lj.list[0].isdir,
        size: lj.list[0].size,
      },
      raw: lj && lj.errno !== 0 ? JSON.stringify(lj).slice(0, 200) : undefined,
    };
  }

  out.loginStatus = await (async () => {
    try {
      const r = await fetch('/api/loginStatus?clienttype=0&app_id=250528&web=1', { credentials: 'include' });
      return JSON.parse(await r.text());
    } catch (e) {
      return { err: String(e) };
    }
  })();

  return JSON.stringify(out, null, 1);
})()
