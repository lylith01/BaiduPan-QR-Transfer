// 构建并自动打包带版本号的 Release ZIP（Chrome / Firefox 双端）
// 用法: node build.mjs
import {
  cpSync,
  mkdirSync,
  rmSync,
  writeFileSync,
  readFileSync,
  existsSync,
  readdirSync,
  statSync,
} from 'node:fs';
import { resolve, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';

const root = dirname(fileURLToPath(import.meta.url));
const dist = resolve(root, 'dist');
const PKG_PREFIX = 'pan-qr-transfer';

const TARGETS = [
  { name: 'chrome', manifest: 'manifest.chrome.json' },
  { name: 'firefox', manifest: 'manifest.firefox.json' },
];

/* ---------------- 标准 PKZIP 打包（POSIX / 路径，兼容 Chrome & Firefox AMO） ---------------- */

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i += 1) {
  let c = i;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date) {
  const y = Math.max(1980, date.getFullYear());
  const dosDate = ((y - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  return { dosDate, dosTime };
}

function collectFiles(dir, out = []) {
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const ent of entries) {
    const full = resolve(dir, ent.name);
    if (ent.isDirectory()) collectFiles(full, out);
    else if (ent.isFile()) out.push(full);
  }
  return out;
}

function createZipFromDir(sourceDir, zipPath) {
  const files = collectFiles(sourceDir);
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const full of files) {
    const relPosix = relative(sourceDir, full).replace(/\\/g, '/');
    const nameBuf = Buffer.from(relPosix, 'utf8');
    const raw = readFileSync(full);
    const compressed = deflateRawSync(raw, { level: 9 });
    const crc = crc32(raw);
    const { dosDate, dosTime } = dosDateTime(statSync(full).mtime);

    const localHdr = Buffer.alloc(30);
    localHdr.writeUInt32LE(0x04034b50, 0);
    localHdr.writeUInt16LE(20, 4);
    localHdr.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHdr.writeUInt16LE(8, 8); // deflate
    localHdr.writeUInt16LE(dosTime, 10);
    localHdr.writeUInt16LE(dosDate, 12);
    localHdr.writeUInt32LE(crc >>> 0, 14);
    localHdr.writeUInt32LE(compressed.length >>> 0, 18);
    localHdr.writeUInt32LE(raw.length >>> 0, 22);
    localHdr.writeUInt16LE(nameBuf.length, 26);
    localHdr.writeUInt16LE(0, 28);

    const centralHdr = Buffer.alloc(46);
    centralHdr.writeUInt32LE(0x02014b50, 0);
    centralHdr.writeUInt16LE(20, 4);
    centralHdr.writeUInt16LE(20, 6);
    centralHdr.writeUInt16LE(0x0800, 8);
    centralHdr.writeUInt16LE(8, 10);
    centralHdr.writeUInt16LE(dosTime, 12);
    centralHdr.writeUInt16LE(dosDate, 14);
    centralHdr.writeUInt32LE(crc >>> 0, 16);
    centralHdr.writeUInt32LE(compressed.length >>> 0, 20);
    centralHdr.writeUInt32LE(raw.length >>> 0, 24);
    centralHdr.writeUInt16LE(nameBuf.length, 28);
    centralHdr.writeUInt16LE(0, 30);
    centralHdr.writeUInt16LE(0, 32);
    centralHdr.writeUInt16LE(0, 34);
    centralHdr.writeUInt16LE(0, 36);
    centralHdr.writeUInt32LE(0, 38);
    centralHdr.writeUInt32LE(offset >>> 0, 42);

    localParts.push(localHdr, nameBuf, compressed);
    centralParts.push(centralHdr, nameBuf);
    offset += localHdr.length + nameBuf.length + compressed.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length >>> 0, 12);
  eocd.writeUInt32LE(offset >>> 0, 16);
  eocd.writeUInt16LE(0, 20);

  const zipBuf = Buffer.concat([...localParts, centralBuf, eocd]);
  writeFileSync(zipPath, zipBuf);
  return zipBuf.length;
}

/* ---------------- 执行构建与版本号打包 ---------------- */

rmSync(dist, { recursive: true, force: true });

// 清理根目录旧版或无版本号 zip，防止发布时误传旧包
for (const name of readdirSync(root)) {
  if (name.startsWith(`${PKG_PREFIX}-`) && name.endsWith('.zip')) {
    rmSync(resolve(root, name), { force: true });
  }
}

for (const t of TARGETS) {
  const out = resolve(dist, t.name);
  mkdirSync(out, { recursive: true });
  for (const dir of ['src', 'vendor', 'icons', 'assets']) {
    cpSync(resolve(root, dir), resolve(out, dir), { recursive: true });
  }
  const mf = JSON.parse(readFileSync(resolve(root, t.manifest), 'utf8'));
  writeFileSync(resolve(out, 'manifest.json'), JSON.stringify(mf, null, 2) + '\n');

  const readme = resolve(root, 'README.md');
  if (existsSync(readme)) cpSync(readme, resolve(out, 'README.md'));

  const zipName = `${PKG_PREFIX}-v${mf.version}-${t.name}.zip`;
  const zipBytes = createZipFromDir(out, resolve(root, zipName));
  console.log(`built dist/${t.name} -> ${zipName} (${zipBytes} bytes)`);
}
