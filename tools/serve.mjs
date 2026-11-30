// 静态服务器：把扩展目录挂到 http，便于页面加载 /vendor/jsQR.js 等
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, dirname, normalize, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(here, '..');
const port = Number(process.argv[2] || 8899);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.css': 'text/css; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://127.0.0.1:${port}`);
    let p = decodeURIComponent(url.pathname);
    if (p === '/' || p === '/test') p = '/tools/testpage.html';
    if (p === '/iframe-test') p = '/tools/testpage-iframe.html';
    if (p === '/decode-test') p = '/tools/decode-test.html';
    if (p === '/qrview') p = '/tools/qrview.html';
    const abs = normalize(join(rootDir, p));
    if (!abs.startsWith(rootDir)) {
      res.writeHead(403).end('forbidden');
      return;
    }
    const buf = await readFile(abs);
    const ext = abs.slice(abs.lastIndexOf('.'));
    res.writeHead(200, { 'Content-Type': TYPES[ext] || 'application/octet-stream' });
    res.end(buf);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('not found');
  }
}).listen(port, '127.0.0.1', () => console.log(`serving ${rootDir} on http://127.0.0.1:${port}`));
