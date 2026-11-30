// 生成扩展图标（纯 Node，无依赖）：蓝色圆角底 + 白色下载托盘箭头
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

function crc32(buf) {
  let c;
  const table = crc32.table || (crc32.table = (() => {
    const t = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c;
    }
    return t;
  })());
  let crc = -1;
  for (let i = 0; i < buf.length; i++) crc = (crc >>> 8) ^ table[(crc ^ buf[i]) & 0xff];
  return (crc ^ -1) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}

function png(size) {
  const px = Buffer.alloc(size * size * 4);
  const set = (x, y, r, g, b, a = 255) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const i = (y * size + x) * 4;
    // 简单 alpha 混合
    const sa = a / 255;
    px[i] = Math.round(px[i] * (1 - sa) + r * sa);
    px[i + 1] = Math.round(px[i + 1] * (1 - sa) + g * sa);
    px[i + 2] = Math.round(px[i + 2] * (1 - sa) + b * sa);
    px[i + 3] = Math.min(255, px[i + 3] + a);
  };

  const r = size * 0.22;
  // 渐变圆角方块
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = Math.max(r - x, 0, x - (size - 1 - r));
      const dy = Math.max(r - y, 0, y - (size - 1 - r));
      if (Math.hypot(dx, dy) > r) continue;
      const t = (x + y) / (2 * size);
      const cr = Math.round(43 + (26 - 43) * t);
      const cg = Math.round(108 + (79 - 108) * t);
      const cb = Math.round(255 + (216 - 255) * t);
      set(x, y, cr, cg, cb, 255);
    }
  }

  const s = size / 128; // 以 128 为设计基准
  const cx = size / 2;
  // 箭头竖杆
  const stemW = Math.max(2, Math.round(14 * s));
  const stemTop = Math.round(30 * s);
  const stemBot = Math.round(66 * s);
  for (let y = stemTop; y < stemBot; y++) {
    for (let x = cx - stemW / 2; x < cx + stemW / 2; x++) set(Math.round(x), y, 255, 255, 255, 255);
  }
  // 箭头三角
  const triTop = Math.round(58 * s);
  const triBot = Math.round(88 * s);
  const halfW = Math.round(26 * s);
  for (let y = triTop; y < triBot; y++) {
    const k = (y - triTop) / Math.max(1, triBot - triTop);
    const w = Math.round(halfW * (1 - k));
    for (let x = cx - w; x <= cx + w; x++) set(Math.round(x), y, 255, 255, 255, 255);
  }
  // 托盘（U 形）
  const trayY = Math.round(92 * s);
  const trayH = Math.max(2, Math.round(9 * s));
  const trayL = Math.round(30 * s);
  const trayR = Math.round(98 * s);
  const trayBot = Math.round(106 * s);
  for (let y = trayY; y < trayBot; y++) {
    for (let x = trayL; x < trayR; x++) {
      const edge = y >= trayBot - trayH || x < trayL + trayH || x > trayR - trayH;
      if (edge) set(x, y, 255, 255, 255, 255);
    }
  }

  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const outDir = resolve(process.argv[2] || './icons');
mkdirSync(outDir, { recursive: true });
for (const size of [16, 48, 128]) {
  const p = resolve(outDir, `icon${size}.png`);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, png(size));
  console.log('wrote', p);
}
