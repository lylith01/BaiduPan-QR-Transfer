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
  const lower = html.toLowerCase();
  const hits = [];
  let from = 0;
  while (hits.length < 14) {
    const i = lower.indexOf('sekey', from);
    if (i < 0) break;
    hits.push({ at: i, snippet: html.slice(Math.max(0, i - 100), i + 120).replace(/\s+/g, ' ') });
    from = i + 5;
  }

  // 找所有含 "shareid" 的 JSON 候选，打印其键，便于发现第二个 blob
  const blobs = [];
  let pos = 0;
  while (blobs.length < 4) {
    const i = html.indexOf('"shareid"', pos);
    if (i < 0) break;
    pos = i + 1;
    const opens = [];
    for (let k = i; k >= 0 && opens.length < 30; k -= 1) if (html[k] === '{') opens.push(k);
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
              if (o && (o.shareid || o.share_uk)) {
                blobs.push({ at: start, len: k - start + 1, keys: Object.keys(o).slice(0, 25), hasSekey: !!(o.sekey || o.currentSekey) });
              }
            } catch (e) {}
            break;
          }
        }
      }
      if (blobs.length && blobs[blobs.length - 1].at === start) break;
    }
  }

  return JSON.stringify({ len: html.length, sekeyHits: hits, blobs }, null, 1);
})()
