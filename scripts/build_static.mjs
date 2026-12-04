import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const WEB_ROOT = path.join(ROOT, 'src', 'web');
const DIST_DIR = path.join(ROOT, 'dist');

await rm(DIST_DIR, { recursive: true, force: true });
await mkdir(DIST_DIR, { recursive: true });

const html = await readFile(path.join(WEB_ROOT, 'index.html'), 'utf8');
// 使用普通脚本，使浏览器可以直接打开解压后的本地 HTML。
const entry = '<script type="module" src="./js/solo.js"></script>';
const offlineEntry = '<script defer src="./js/solo.js"></script>';
if (!html.includes(entry)) throw new Error('找不到单人版的 HTML 脚本入口。');

await Promise.all([
  writeFile(path.join(DIST_DIR, 'index.html'), html.replace(entry, offlineEntry)),
  cp(path.join(WEB_ROOT, 'assets'), path.join(DIST_DIR, 'assets'), { recursive: true }),
  cp(path.join(WEB_ROOT, 'css'), path.join(DIST_DIR, 'css'), { recursive: true }),
  build({
    entryPoints: [path.join(WEB_ROOT, 'js', 'solo.js')],
    outfile: path.join(DIST_DIR, 'js', 'solo.js'),
    bundle: true,
    format: 'iife',
    target: 'es2020'
  })
]);
console.log(`单人离线构建完成，浏览器入口为 ${path.join(DIST_DIR, 'index.html')}`);
