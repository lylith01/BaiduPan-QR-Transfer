// 构建：把共享源码分别打成 Chrome / Firefox 两个可加载目录
// 用法: node build.mjs
import { cpSync, mkdirSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const dist = resolve(root, 'dist');

const TARGETS = [
  { name: 'chrome', manifest: 'manifest.chrome.json' },
  { name: 'firefox', manifest: 'manifest.firefox.json' },
];

rmSync(dist, { recursive: true, force: true });

for (const t of TARGETS) {
  const out = resolve(dist, t.name);
  mkdirSync(out, { recursive: true });
  for (const dir of ['src', 'vendor', 'icons', 'assets']) {
    cpSync(resolve(root, dir), resolve(out, dir), { recursive: true });
  }
  const mf = JSON.parse(readFileSync(resolve(root, t.manifest), 'utf8'));
  writeFileSync(resolve(out, 'manifest.json'), JSON.stringify(mf, null, 2) + '\n');

  // 复制说明文件，方便单目录分发
  const readme = resolve(root, 'README.md');
  if (existsSync(readme)) cpSync(readme, resolve(out, 'README.md'));

  console.log(`built dist/${t.name} (manifest: ${t.manifest})`);
}

console.log('\n下一步可打包：');
console.log('  Compress-Archive -Path dist\\chrome\\*  -DestinationPath pan-qr-transfer-chrome.zip');
console.log('  Compress-Archive -Path dist\\firefox\\* -DestinationPath pan-qr-transfer-firefox.zip');
