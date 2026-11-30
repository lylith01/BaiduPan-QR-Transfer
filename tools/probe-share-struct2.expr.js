(async () => {
  const SURL = "%SURL%";
  const PWD = "%PWD%";
  const enc = encodeURIComponent;

  await fetch(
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

  const res = await fetch('/s/' + SURL, { credentials: 'include' });
  const html = await res.text();

  // 从 "share_uk" 往前找能 JSON.parse 的外层对象
  function findJsonBlob(src, anchor) {
    const at = src.indexOf(anchor);
    if (at < 0) return null;
    const opens = [];
    for (let i = at; i >= 0 && opens.length < 60; i -= 1) if (src[i] === '{') opens.push(i);
    for (const start of opens) {
      let depth = 0,
        inStr = false,
        q = '',
        esc = false;
      for (let k = start; k < src.length; k += 1) {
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
            const slice = src.slice(start, k + 1);
            try {
              const obj = JSON.parse(slice);
              if (obj && (obj.share_uk || obj.shareid || obj.file_list)) {
                return { start, len: slice.length, obj };
              }
            } catch (e) {
              /* 不是合法 JSON，继续试更外层 */
            }
            break;
          }
        }
      }
    }
    return null;
  }

  const blob = findJsonBlob(html, '"share_uk"');
  const obj = blob ? blob.obj : null;

  // sekey 相关线索
  const sekeyHits = [];
  for (const key of ['currentSekey', '"sekey"', 'seckey']) {
    let from = 0,
      n = 0;
    while (n < 4) {
      const i = html.indexOf(key, from);
      if (i < 0) break;
      sekeyHits.push({ key, at: i, snippet: html.slice(Math.max(0, i - 80), i + 120).replace(/\s+/g, ' ') });
      from = i + key.length;
      n += 1;
    }
  }

  return JSON.stringify(
    {
      finalUrl: res.url,
      len: html.length,
      title: (html.split('<title>')[1] || '').split('</title>')[0] || '',
      blob: blob ? { at: blob.start, len: blob.len, keys: Object.keys(obj).slice(0, 30) } : null,
      pick: obj
        ? {
            shareid: obj.shareid,
            share_uk: obj.share_uk,
            uk: obj.uk,
            sekey: obj.sekey,
            currentSekey: obj.currentSekey,
            isdir: obj.isdir,
            title: obj.title || obj.server_filename,
            fileLen: (obj.file_list || []).length,
            firstFile: obj.file_list && obj.file_list[0] ? obj.file_list[0].server_filename : '',
          }
        : null,
      sekeyHits,
    },
    null,
    1
  );
})()
