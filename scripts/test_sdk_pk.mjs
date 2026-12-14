// WhackGameSDK 纯静态发布包 + 双人抢 5 球 WIM 同步自动化验收脚本

import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT, 'dist');

assert.ok(fs.existsSync(path.join(DIST_DIR, 'index.html')), '请先运行 npm run build 或 打包游戏.cmd');

// 1. 确认 dist/ 为纯静态包，不含旧联机服务端或旧独立版残留文件
const forbidden = ['server.mjs', 'js/net.js', 'js/app.js', 'assets/octo_p1_squash.png', 'Dockerfile'];
for (const rel of forbidden) {
  assert.ok(!fs.existsSync(path.join(DIST_DIR, rel)), `发现不应存在的旧文件: dist/${rel}`);
}
console.log('[PASS] 1. dist/ 纯静态目录干净，无服务端与旧独立版残留');

// 2. 启动临时静态服务器验证所有资源返回 HTTP 200，且模块路径自包含
const requiredUrls = [
  '/index.html',
  '/sdk.config.json',
  '/css/style.css',
  '/js/whack-sdk-bridge.js',
  '/js/renderer.js',
  '/js/audio.js',
  '/shared/constants.js',
  '/shared/levels.js',
  '/shared/physics.js',
  '/vendor/whack-game-sdk/index.js',
  '/vendor/whack-game-sdk/styles.css',
  '/vendor/whack-game-sdk/community-wim.js',
  '/assets/game-icon.png',
  '/assets/octo_p1.png',
  '/assets/octo_p2.png',
  '/assets/octo_p1_idle.png',
  '/assets/octo_p2_idle.png',
  '/assets/ball_p1.png',
  '/assets/ball_p2.png'
];

const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, 'http://localhost').pathname).replace(/^\/+/, '');
  const full = path.resolve(DIST_DIR, rel);
  if (!full.startsWith(DIST_DIR) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200);
  fs.createReadStream(full).pipe(res);
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();

try {
  for (const u of requiredUrls) {
    const res = await fetch(`http://127.0.0.1:${port}${u}`);
    assert.equal(res.status, 200, `静态资源访问失败: ${u}`);
  }
  const bridgeCode = fs.readFileSync(path.join(DIST_DIR, 'js/whack-sdk-bridge.js'), 'utf8');
  assert.ok(!bridgeCode.includes('../../shared/'), 'dist/js/whack-sdk-bridge.js 仍有未改写的 ../../shared/ 路径');
  console.log(`[PASS] 2. 全部 ${requiredUrls.length} 个纯静态页面/SDK/物理/精灵资源返回 200 OK`);
} finally {
  server.close();
}

// 3. 验证同种子 40 关递进洗牌、40 关物理难度与对称红线、以及 P1/P2 权威同步预测逻辑
const { CHARGE_DURATION, FIXED_DT, MIN_INPUT_CHARGE, TOTAL_LEVELS } = await import('../dist/shared/constants.js');
const { generateSeededLevelQueue, getLevelById } = await import('../dist/shared/levels.js');
const { PhysicsWorld } = await import('../dist/shared/physics.js');

const q1 = generateSeededLevelQueue('G_ROOM_888', true);
const q2 = generateSeededLevelQueue('G_ROOM_888', true);
assert.deepEqual(q1, q2, '相同 roomId 应抽出完全一致的关卡队列');
assert.equal(q1.length, TOTAL_LEVELS, `关卡队列长度应为 ${TOTAL_LEVELS}`);
assert.equal(new Set(q1).size, TOTAL_LEVELS, `${TOTAL_LEVELS} 关队列不应重复`);
assert.equal(getLevelById(q1[0]).difficulty, 1, '第 1 局应从第一梯队抽取');
assert.equal(getLevelById(q1[1]).difficulty, 2, '第 2 局应从第二梯队抽取');
assert.equal(getLevelById(q1[2]).difficulty, 2, '第 3 局应从第二梯队抽取');

execSync(`${JSON.stringify(process.execPath)} ${JSON.stringify(path.join(ROOT, 'scripts', 'verify_levels.mjs'))} --strict`, {
  stdio: 'inherit'
});

const host = new PhysicsWorld(q1[0]);
const peer = new PhysicsWorld(q2[0]);
peer.startCharge('p2');
peer.releaseShoot('p2', 0.62);
peer.applySnapshot(host.getSnapshot(), 'p2', { preserveLocalFlight: true });
assert.equal(peer.players.p2.ball.state, 'flying', 'preserveLocalFlight 应防止刚预测发射的球被旧快照拉回');
host.releaseShoot('p2', 0.62);
for (let i = 0; i < 60; i++) {
  host.step();
  peer.step(undefined, { detectGoals: false });
}
assert.equal(peer.roundEnded, false, 'P2 预测端不应私自触发进球裁定');
console.log('[PASS] 3. 同种子抽关 & P1/P2 低频纠偏/预测防回拉逻辑验证通过');

for (const side of ['p1', 'p2']) {
  const court = new PhysicsWorld(3);
  assert.equal(court.hoops.length, 1, '双方共用一只篮筐');
  const [hoop] = court.hoops;
  assert.equal(hoop.x, 360, '篮筐应在场地中线');
  court.releaseShoot(side, 0.6);
  const ball = court.players[side].ball;
  Object.assign(ball, { x: hoop.x, y: hoop.y - 30, vx: 0, vy: 220 });
  for (let i = 0; i < 30 && !court.roundEnded; i++) court.step();
  assert.equal(court.winner, side, '由实际进球的玩家得分');
  assert.equal(court.winningHoopId, hoop.id, '左右玩家都打同一只篮筐');
}
console.log('[PASS] 3b. 左右玩家共用中线的唯一篮筐');

for (const side of ['p1', 'p2']) {
  let lastAngle = 0;
  let lastApex = Infinity;
  let lastSpeed = 0;
  for (const charge of [0, 0.3, 0.65, 1]) {
    const court = new PhysicsWorld(1);
    if (charge > 0) {
      court.elements = [];
      court.hoops = [];
    }
    court.startCharge(side);
    for (let frame = 0; frame < Math.round(charge * CHARGE_DURATION / FIXED_DT); frame++) court.step();
    const effectiveCharge = Math.max(MIN_INPUT_CHARGE, court.players[side].charge);
    assert.equal(court.releaseShoot(side), true, '松手应发球');
    const ball = court.players[side].ball;
    assert.ok(side === 'p1' ? ball.vx > 0 : ball.vx < 0, '两边都应朝中线投球');
    const angle = Math.atan2(-ball.vy, Math.abs(ball.vx));
    assert.ok(angle > lastAngle && angle < Math.PI / 2, '蓄力增加时发射角应变陡');
    const shotSpeed = Math.hypot(ball.vx, ball.vy);
    assert.ok(shotSpeed > lastSpeed, '蓄力越久，出手初速度越大');
    const expectedSpeed = 50 + (1815 - 50) * (effectiveCharge - MIN_INPUT_CHARGE) / (1 - MIN_INPUT_CHARGE);
    assert.ok(Math.abs(shotSpeed - expectedSpeed) < 1e-8, '有效蓄力每增加相同比例，初速度应增加相同数值');
    if (charge === 0) {
      assert.ok(shotSpeed <= 60, '轻点时球应从出手点附近落下');
    }
    if (charge === 1) {
      assert.ok(Math.abs(shotSpeed - 1815) < 1e-8, '满蓄出手初速度应为 1815 像素/秒');
      assert.ok(Math.abs(angle - 75 * Math.PI / 180) < 1e-8, '满蓄出手仰角应为 75°');
    }
    let apex = ball.y;
    for (let step = 0; step < 120 && ball.vy < 0; step++) {
      court.step();
      apex = Math.min(apex, ball.y);
    }
    assert.ok(ball.vy >= 0, '测试球应在观察时间内到达最高点');
    if (charge === 0) {
      const startX = ball.x;
      const startY = ball.y;
      for (let frame = 0; frame < 10; frame++) court.step();
      assert.ok(ball.y > startY && Math.abs(ball.x - startX) < 10, '轻点出手后球应迅速在手边下落');
      for (let frame = 0; frame < 30 && ball.state !== 'ready'; frame++) court.step();
      assert.equal(ball.state, 'ready', '轻点落回脚下平台后应迅速回球');
    }
    assert.ok(apex < lastApex, '更大的角度应达到更高位置');
    lastAngle = angle;
    lastApex = apex;
    lastSpeed = shotSpeed;
  }
}
console.log('[PASS] 3c. 双方轻点近身落球，蓄力越久出手越快且越陡，满蓄 1815 像素/秒、75°');

for (const angle of [0, Math.PI / 2, -Math.PI / 2, Math.PI, Math.PI / 4]) {
  for (const front of [1, -1]) {
    const court = new PhysicsWorld(1);
    court.hoops = [];
    court.elements = [{ type: 'spring', uid: 'test-spring', x: 360, y: 650, w: 100, h: 20,
      angle, boost: 300, restitution: 0.94, alive: true }];
    const nx = Math.sin(angle) * front;
    const ny = -Math.cos(angle) * front;
    court.releaseShoot('p1', 0.5);
    const ball = court.players.p1.ball;
    Object.assign(ball, { x: 360 + nx * 41, y: 650 + ny * 41, vx: -nx * 300, vy: -ny * 300 });
    court.consumeEvents();
    court.step();
    court.step();
    const contact = court.consumeEvents().find((event) => event.type === 'bounce');
    assert.equal(contact?.kind, front === 1 ? 'spring' : 'block');
    const outgoing = ball.vx * nx + ball.vy * ny;
    assert.ok(front === 1 ? outgoing > 500 : outgoing > 0 && outgoing < 360, '只有迎球面沿标记方向加速');
  }
}
console.log('[PASS] 3d. 地面、墙面、顶面和斜向弹簧正确推球');

// 4. 若已执行统一打包，校验 release/Game-test.zip 与 release/Game.zip
const testZip = path.join(ROOT, 'release', 'Game-test.zip');
const prodZip = path.join(ROOT, 'release', 'Game.zip');
if (fs.existsSync(testZip) && fs.existsSync(prodZip)) {
  const checkCmd = `powershell -NoProfile -Command "Add-Type -AssemblyName System.IO.Compression.FileSystem; foreach ($item in @(@{p='${testZip}';api='https://api-test.whackgroup.com';dbg=$true}, @{p='${prodZip}';api='https://api.whackgroup.com';dbg=$false})) { $z = [IO.Compression.ZipFile]::OpenRead($item.p); if ($z.GetEntry('server.mjs') -or $z.GetEntry('js/net.js') -or $z.GetEntry('js/app.js')) { throw 'Legacy file found in ' + $item.p }; $cfg = ([IO.StreamReader]::new($z.GetEntry('sdk.config.json').Open())).ReadToEnd() | ConvertFrom-Json; $wim = ([IO.StreamReader]::new($z.GetEntry('vendor/whack-game-sdk/community-wim.js').Open())).ReadToEnd(); if ($cfg.roomApiBaseUrl -ne $item.api -or $cfg.debugEnabled -ne $item.dbg) { throw 'Config mismatch in ' + $item.p }; if ($wim -notmatch 'message\\.send') { throw 'Missing message.send in ' + $item.p }; $z.Dispose() }"`;
  execSync(checkCmd, { stdio: 'inherit' });
  console.log('[PASS] 4. release/Game-test.zip 与 release/Game.zip 纯静态发布包校验通过');
}

console.log('\n=== ALL WHACK SDK STATIC PK TESTS PASSED ===');
