(async () => {
  const SURL = "%SURL%";
  const PWD = "%PWD%";
  const enc = encodeURIComponent;
  const out = {};

  // 1) 校验拿 randsk
  const vr = await fetch(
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
  const vt = (await vr.text()).trim();
  let vj = {};
  try {
    vj = JSON.parse(vt);
  } catch (e) {
    vj = { raw: vt.slice(0, 120) };
  }
  out.verify = vj;
  const randsk = vj.randsk || '';

  // 2) 解析页面拿 shareid / share_uk / fs_id
  const pres = await fetch('/s/' + SURL, { credentials: 'include' });
  const html = await pres.text();
  let blob = null;
  const at = html.indexOf('"share_uk"');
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
              if (o && o.shareid && o.share_uk) blob = o;
            } catch (e) {}
            break;
          }
        }
      }
      if (blob) break;
    }
  }
  out.meta = blob ? { shareid: blob.shareid, share_uk: blob.share_uk } : null;
  const fsid = blob && blob.file_list && blob.file_list[0] && blob.file_list[0].fs_id;
  out.fsid = fsid;

  // 3) 两种 sekey 传法各试一次转存（未登录时只看 errno 是否从"参数错误"变成"未登录"）
  async function tryTransfer(sekey, label) {
    const r = await fetch(
      '/share/transfer?shareid=' + blob.shareid + '&from=' + blob.share_uk +
        '&sekey=' + enc(sekey) + '&ondup=newcopy&async=1&channel=chunlei&web=1' +
        '&app_id=250528&clienttype=0&t=' + Date.now(),
      {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: 'fsidlist=' + enc(JSON.stringify([Number(fsid)])) + '&path=' + enc('/__panqr_test__'),
      }
    );
    const t = await r.text();
    let j = null;
    try {
      j = JSON.parse(t);
    } catch (e) {
      j = { raw: t.slice(0, 200) };
    }
    out[label] = { errno: j.errno, show_msg: j.show_msg, raw: j.errno === undefined ? j.raw : undefined };
  }

  if (blob && fsid) {
    await tryTransfer('', 'transferNoSekey');
    await tryTransfer(randsk, 'transferRandsk');
  }

  out.login = await (async () => {
    try {
      const r = await fetch('/api/loginStatus?clienttype=0&app_id=250528&web=1', { credentials: 'include' });
      const j = await r.json();
      return { errno: j.errno, uk: j.uk, msg: j.show_msg };
    } catch (e) {
      return { err: String(e) };
    }
  })();

  return JSON.stringify(out, null, 1);
})()
