(async () => {
  const CASES = %CASES%;
  const enc = encodeURIComponent;
  const out = [];

  function blobOf(html) {
    const at = html.indexOf('"share_uk"');
    if (at < 0) return null;
    const opens = [];
    for (let i = at; i >= 0 && opens.length < 80; i -= 1) if (html[i] === '{') opens.push(i);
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

  function markers(html) {
    const test = (k) => html.indexOf(k) >= 0;
    return {
      t_needPwd: test('请输入提取码') || test('输入提取码'),
      t_needPwd2: test('提取码'),
      t_invalid: test('链接不存在') || test('已失效'),
      hasPwdInput: /name=["']pwd["']|id=["']accessCode["']|id=["']pwd["']/.test(html),
      hasShareBtn: test('保存到网盘') || test('添加到我的网盘'),
      title: (html.split('<title>')[1] || '').split('</title>')[0] || '',
    };
  }

  for (const c of CASES) {
    // 每个用例都从干净 cookie 开始
    await fetch('/api/logout', { credentials: 'include' }).catch(() => {});
    document.cookie.split(';').forEach((kv) => {
      const k = kv.split('=')[0].trim();
      if (k) document.cookie = k + '=; Max-Age=0; path=/';
    });

    const row = { name: c.name, surl: c.surl, pwd: c.pwd, steps: [] };

    // A) 不带任何提取码、不带 cookie
    const r1 = await fetch('/s/' + c.surl, { credentials: 'include' });
    const h1 = await r1.text();
    const b1 = blobOf(h1);
    row.steps.push({
      step: 'plain',
      finalUrl: r1.url.replace('https://pan.baidu.com', ''),
      len: h1.length,
      ...markers(h1),
      blob: b1 ? { keys: Object.keys(b1).length, files: (b1.file_list || []).length, isdir: b1.isdir, shareid: b1.shareid } : null,
    });

    // B) verify 后用 cookie 打开
    if (c.pwd) {
      const vr = await fetch(
        '/share/verify?surl=' + enc(c.surl.replace(/^1/, '')) + '&t=' + Date.now() + '&channel=chunlei&web=1&app_id=250528&clienttype=0',
        {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: 'pwd=' + enc(c.pwd) + '&vcode=&vcode_str=',
        }
      );
      let vj = {};
      try {
        vj = JSON.parse((await vr.text()).trim());
      } catch (e) {}
      const r2 = await fetch('/s/' + c.surl, { credentials: 'include' });
      const h2 = await r2.text();
      const b2 = blobOf(h2);
      row.steps.push({
        step: 'afterVerify(' + c.pwd + ')',
        verifyErrno: vj.errno,
        finalUrl: r2.url.replace('https://pan.baidu.com', ''),
        len: h2.length,
        ...markers(h2),
        blob: b2 ? { keys: Object.keys(b2).length, files: (b2.file_list || []).length, isdir: b2.isdir, shareid: b2.shareid } : null,
      });
    }
    out.push(row);
  }
  return JSON.stringify(out, null, 1);
})()
