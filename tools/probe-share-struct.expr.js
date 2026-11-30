(async () => {
  const SURL = "%SURL%";
  const PWD = "%PWD%";
  const enc = encodeURIComponent;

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
  const vj = await (async () => {
    const t = await vr.text();
    try {
      return JSON.parse(t.trim());
    } catch (e) {
      return { raw: t.slice(0, 120) };
    }
  })();

  const res = await fetch('/s/' + SURL, { credentials: 'include' });
  const html = await res.text();

  const ctx = [];
  for (const key of ['yunData', 'shareid', 'share_uk', 'sekey', '__INITIAL_STATE__', 'locals.set', 'file_list']) {
    let from = 0;
    let n = 0;
    while (n < 3) {
      const i = html.indexOf(key, from);
      if (i < 0) break;
      ctx.push({ key, at: i, snippet: html.slice(Math.max(0, i - 60), i + 160).replace(/\s+/g, ' ') });
      from = i + key.length;
      n += 1;
    }
  }

  return JSON.stringify(
    {
      verify: vj,
      finalUrl: res.url,
      len: html.length,
      title: (html.split('<title>')[1] || '').split('</title>')[0] || '',
      ctx,
    },
    null,
    1
  );
})()
