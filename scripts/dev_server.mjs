// 本地开发纯静态预览服务（仅用于开发调试，不会被打包进发布包）

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const WEB_ROOT = path.join(ROOT, 'src', 'web');
const SHARED_ROOT = path.join(ROOT, 'src', 'shared');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

function resolveFile(reqUrl) {
  const pathname = decodeURIComponent(new URL(reqUrl, 'http://localhost').pathname);
  const rel = pathname === '/' ? '/index.html' : pathname;
  let base = WEB_ROOT;
  let sub = rel.replace(/^\/+/, '');
  if (sub.startsWith('shared/')) {
    base = SHARED_ROOT;
    sub = sub.slice('shared/'.length);
  }
  const full = path.resolve(base, sub);
  if (!full.startsWith(base)) return null;
  return full;
}

const server = http.createServer((req, res) => {
  const full = resolveFile(req.url || '/');
  if (!full || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not Found');
    return;
  }
  const ext = path.extname(full).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': 'no-cache'
  });
  fs.createReadStream(full).pipe(res);
});

server.listen(PORT, HOST, () => {
  const base = `http://${HOST}:${PORT}`;
  console.log(`[ANGRY OCTO · WhackGameSDK 本地静态预览] ${base}`);
  console.log(`  双窗口联调 P1: ${base}/?sdk_mock=1&slot=0`);
  console.log(`  双窗口联调 P2: ${base}/?sdk_mock=1&slot=1`);
  console.log(`  单窗口快测   : ${base}/?sdk_mock=1`);
  console.log(`  结算页预览   : ${base}/?settlement=finished`);
});
