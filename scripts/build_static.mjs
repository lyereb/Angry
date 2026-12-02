// 纯静态 H5 发布构建脚本（仅面向 WhackGameSDK 静态部署，无任何服务端产物）
// 输出：dist/（可直接作为静态站点部署，或由 打包游戏.cmd 封装为 release/Game-test.zip 与 release/Game.zip）

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT, 'dist');
const SHARED_DEST = path.join(DIST_DIR, 'shared');

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function dirSize(dir) {
  let total = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    total += e.isDirectory() ? dirSize(p) : fs.statSync(p).size;
  }
  return total;
}

console.log('1. 清理旧 dist/ 构建目录...');
fs.rmSync(DIST_DIR, { recursive: true, force: true });
fs.mkdirSync(DIST_DIR, { recursive: true });

console.log('2. 复制纯静态 H5 前端、WhackGameSDK 与物理/关卡模块...');
copyDir(path.join(ROOT, 'src', 'web'), DIST_DIR);
copyDir(path.join(ROOT, 'src', 'shared'), SHARED_DEST);

// 将前端 JS 对 ../../shared/ 的相对路径改写为自包含的 ../shared/
const jsDir = path.join(DIST_DIR, 'js');
for (const file of fs.readdirSync(jsDir)) {
  if (!file.endsWith('.js')) continue;
  const full = path.join(jsDir, file);
  const src = fs.readFileSync(full, 'utf8');
  fs.writeFileSync(full, src.replaceAll('../../shared/', '../shared/'), 'utf8');
}

const kb = (dirSize(DIST_DIR) / 1024).toFixed(1);
console.log(`纯静态构建完成！输出目录: ${DIST_DIR} (${kb} KB)`);
