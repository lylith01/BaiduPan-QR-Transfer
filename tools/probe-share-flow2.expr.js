(async () => {
  const SURL = "%SURL%";
  const PWD = "%PWD%";
  const enc = encodeURIComponent;
  const out = { variants: [], matrix: [] };

  const variants = [SURL];
  if (SURL.startsWith('1')) variants.push(SURL.slice(1));
  else variants.push('1' + SURL);
  out.variants = variants;

  async function verify(s) {
    const r = await fetch(
      '/share/verify?surl=' + enc(s) + '&t=' + Date.now() + '&channel=chunlei&web=1&app_id=250528&clienttype=0',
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
    const text = await r.text();
    let j = null;
    try {
      j = JSON.parse(text.trim());
    } catch (e) {
      j = { parseError: String(e && e.message), text: text.slice(0, 120) };
    }
    return j;
  }

  function grabYunData(src) {
    let from = 0;
    while (true) {
      const i = src.indexOf('yunData', from);
      if (i < 0) return null;
      from = i + 1;
      let j = i + 7;
      while (j < src.length && j < i + 80 && src[j] !== '{') j += 1;
      if (src[j] !== '{') continue;
      let depth = 0,
        inStr = false,
        q = '',
        esc = false;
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
              return { parseError: String(e && e.message) };
            }
          }
        }
      }
    }
  }

  for (const v of variants) {
    const vr = await verify(v);
    const row = { verifySurl: v, verifyErrno: vr && vr.errno };
    if (vr && (vr.errno === 0 || vr.errno === 12)) {
      row.cookie = document.cookie.indexOf('BDCLND') >= 0 ? 'BDCLND ok' : 'no BDCLND';
      // 校验通过后：不带 pwd 打开分享页（靠 cookie）
      for (const p of ['/s/' + v, '/s/' + (v.startsWith('1') ? v : '1' + v)]) {
        const res = await fetch(p, { credentials: 'include' });
        const html = await res.text();
        const yun = grabYunData(html);
        row['page_' + p] = {
          finalUrl: res.url,
          len: html.length,
          yun: !!yun,
          keys: yun ? Object.keys(yun).length : 0,
          shareid: yun && yun.shareid,
          share_uk: yun && yun.share_uk,
          sekey: yun && yun.sekey,
          isdir: yun && yun.isdir,
          fileLen: (yun && yun.file_list && yun.file_list.length) || 0,
          needPwd: html.indexOf('请输入提取码') >= 0,
          invalid: html.indexOf('链接不存在') >= 0,
        };
        if (yun && yun.shareid && (yun.share_uk || yun.uk)) {
          const uk = yun.share_uk || yun.uk;
          const lr = await fetch(
            '/share/list?uk=' + uk + '&shareid=' + yun.shareid +
              '&order=other&desc=1&showempty=0&web=1&page=1&num=100&dir=%2F&t=' + Date.now() +
              '&channel=chunlei&app_id=250528&clienttype=0',
            { credentials: 'include' }
          );
          const lt = await lr.text();
          let lj = null;
          try {
            lj = JSON.parse(lt);
          } catch (e) {
            lj = { raw: lt.slice(0, 120) };
          }
          row['list_' + p] = { errno: lj && lj.errno, count: (lj && lj.list && lj.list.length) || 0, first: lj && lj.list && lj.list[0] && lj.list[0].server_filename };
        }
      }
    }
    out.matrix.push(row);
  }
  return JSON.stringify(out, null, 1);
})()
