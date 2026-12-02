// 用实际物理规则验收关卡、近身净空、障碍物丰富度、动态机关/上下移动篮筐、两边对称与操作窗口。
import {
  BALL_RADIUS, CHARGE_DURATION, FIXED_DT, MAX_FLIGHT_TIME, MIN_INPUT_CHARGE, RESPAWN_DELAY, WORLD_WIDTH
} from '../src/shared/constants.js';
import { LEVELS } from '../src/shared/levels.js';
import { PhysicsWorld } from '../src/shared/physics.js';

const STRICT = process.argv.includes('--strict');
const SIDES = ['p1', 'p2'];
const TRIALS = 200;
const MAX_ATTEMPTS = 100;
const MAX_SHOT_STEPS = Math.ceil((MAX_FLIGHT_TIME + RESPAWN_DELAY) / FIXED_DT) + 2;
const CHARGE_STEPS = Math.round(CHARGE_DURATION / FIXED_DT);
const MIN_CHARGE_PCT = Math.round(MIN_INPUT_CHARGE * 100);
const OPENING_RELEASES = Array.from({ length: 101 - MIN_CHARGE_PCT }, (_, i) => ({
  charge: (MIN_CHARGE_PCT + i) / 100,
  steps: Math.round((MIN_CHARGE_PCT + i) / 100 * CHARGE_STEPS)
}));
const FIRST_FULL_STEP = Math.ceil(MIN_INPUT_CHARGE * CHARGE_STEPS);
const REAL_RELEASES = [
  { steps: 0 },
  ...Array.from({ length: CHARGE_STEPS - FIRST_FULL_STEP + 1 }, (_, i) => ({ steps: FIRST_FULL_STEP + i }))
];

// 玩家近身净空红线：绝不在 P1/P2 面前或贴头放任何障碍物
const SPAWN_BALL_CLEARANCE = 160;   // 实体障碍外包络到出手球心的最小距离
const FRONT_ZONE_X = 175;           // 玩家身前贴脸净空宽度（P1: x < 175, P2: x > 545）
const FRONT_ZONE_TOP_OFFSET = 220;  // 玩家身前贴脸净空高度（spawnY - 220 以下）
const MIN_NON_PLATFORM_ELEMENTS = 6; // 每关至少 6 个非平台场景元素，保证构图饱满

const SOLID_TYPES = new Set([
  'block', 'bouncy', 'moving_block', 'spring', 'spinner', 'balloon', 'spike', 'star_pole'
]);

function hoopBand(y) {
  if (y >= 460 && y <= 565) return 'high';
  if (y >= 610 && y <= 730) return 'mid';
  if (y >= 780 && y <= 905) return 'low';
  return null;
}

function elementSweptBounds(el) {
  const dx = Math.abs(el.dx || 0);
  const dy = Math.abs(el.dy || 0);
  let halfW = 0;
  let halfH = 0;
  if (el.type === 'balloon') {
    return {
      minX: el.x - dx - Math.max(el.radius, el.hasCrate ? 24 : 0),
      maxX: el.x + dx + Math.max(el.radius, el.hasCrate ? 24 : 0),
      minY: el.y - dy - el.radius,
      maxY: el.y + dy + (el.hasCrate ? el.radius + 57 : el.radius)
    };
  } else if (el.type === 'spinner') {
    const r = el.length * 0.5;
    halfW = r;
    halfH = r;
  } else if (el.type === 'magnet') {
    halfW = 34;
    halfH = 34;
  } else if (el.type === 'star_pole') {
    return {
      minX: el.x - 28,
      maxX: el.x + 28,
      minY: el.y - 28,
      maxY: 1200
    };
  } else {
    const hw = (el.w || 40) * 0.5;
    const hh = (el.h || 20) * 0.5;
    const c = Math.abs(Math.cos(el.angle || 0));
    const s = Math.abs(Math.sin(el.angle || 0));
    halfW = hw * c + hh * s;
    halfH = hw * s + hh * c;
  }
  return {
    minX: el.x - dx - halfW,
    maxX: el.x + dx + halfW,
    minY: el.y - dy - halfH,
    maxY: el.y + dy + halfH
  };
}

function distPointToBox(px, py, box) {
  const cx = Math.max(box.minX, Math.min(px, box.maxX));
  const cy = Math.max(box.minY, Math.min(py, box.maxY));
  return Math.hypot(px - cx, py - cy);
}

function boxesOverlap(a, b, pad = 0) {
  return !(
    a.maxX + pad <= b.minX ||
    b.maxX + pad <= a.minX ||
    a.maxY + pad <= b.minY ||
    b.maxY + pad <= a.minY
  );
}

function motionPhases(level) {
  const periods = [
    ...level.hoops.map((h) => h.motion?.periodMs ?? 0),
    ...level.elements.map((el) =>
      el.periodMs ?? (el.type === 'spinner' ? Math.PI * 1000 / Math.abs(el.angularSpeed) : 0)
    )
  ];
  const maxPeriod = Math.max(0, ...periods);
  const frames = Math.round(maxPeriod / 1000 / FIXED_DT);
  return frames ? Array.from({ length: 12 }, (_, i) => Math.floor(i * frames / 12)) : [0];
}

function shoot(world, side, { steps, charge }, track = false) {
  const player = world.players[side];
  world.startCharge(side);
  for (let i = 0; i < steps; i++) world.step();
  world.releaseShoot(side, charge ?? Math.max(MIN_INPUT_CHARGE, player.charge));
  const actions = new Set();
  const contacts = new Set();
  for (let i = 0; i < MAX_SHOT_STEPS; i++) {
    world.step();
    if (track) {
      for (const event of world.consumeEvents()) {
        if (event.side !== side) continue;
        if (event.type === 'balloon_pop') {
          actions.add(event.type);
          contacts.add(event.elementId);
        }
        if (event.type === 'bounce' && event.kind !== 'rim') {
          if (event.kind === 'spring') actions.add('spring');
          if (event.elementType && event.elementType !== 'spring') actions.add(event.elementType);
          if (event.elementId && world.elements.find((el) => el.uid === event.elementId)?.style !== 'platform') {
            contacts.add(event.elementId);
          }
        }
      }
      const b = player.ball;
      if (b.state === 'flying') {
        for (const el of world.elements) {
          const wind = el.type === 'wind' && Math.abs(b.x - el.x) < el.w / 2 && Math.abs(b.y - el.y) < el.h / 2;
          const magnet = el.type === 'magnet' && Math.hypot(b.x - el.x, b.y - el.y) < el.radius;
          if (wind || magnet) actions.add(el.type);
        }
      }
    }
    if (world.roundEnded) return { goal: world.winningHoopId, actions, contacts };
    if (player.ball.state === 'ready') return { goal: null, actions, contacts };
  }
  throw new Error('第 ' + world.level.id + ' 关投球后未及时回球');
}

function scan(level, side, phases, releases, track = true, preparation = null) {
  const batches = phases.map((phase) => releases.map((release) => {
    const world = new PhysicsWorld(level.id);
    if (preparation) shoot(world, side, preparation);
    for (let i = 0; i < phase; i++) world.step();
    return { ...shoot(world, side, release, track), release };
  }));
  const entries = batches.flat();
  const hits = entries.filter((shot) => shot.goal);
  const longestRuns = batches.map((batch) => {
    let longest = 0;
    let length = 0;
    for (const shot of batch) {
      length = shot.goal ? length + 1 : 0;
      longest = Math.max(longest, length);
    }
    return longest;
  });
  const openings = entries.filter((shot) => !shot.goal && shot.actions.has('balloon_pop'));
  return {
    hits,
    openings,
    longestRuns,
    attempts: hits.length ? entries.length / hits.length : Infinity
  };
}

function unlockedRoutes(level, side, openings) {
  const seen = new Set();
  const paths = [];
  for (const { release } of openings) {
    const world = new PhysicsWorld(level.id);
    shoot(world, side, release);
    const broken = world.elements.filter((el) => !el.alive).map((el) => el.uid).join(',');
    if (!broken || seen.has(broken)) continue;
    seen.add(broken);
    paths.push(...scan(level, side, [0], REAL_RELEASES, true, release).hits);
  }
  return paths;
}

function trials(levelId, side, releases) {
  let seed = 1729 + levelId;
  let attempts = 0;
  let unfinished = 0;
  for (let i = 0; i < TRIALS; i++) {
    const world = new PhysicsWorld(levelId);
    const player = world.players[side];
    while (!world.roundEnded && player.shotsCount < MAX_ATTEMPTS) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      shoot(world, side, releases[Math.floor(seed / 2 ** 32 * releases.length)]);
      world.consumeEvents();
    }
    attempts += player.shotsCount;
    if (!world.roundEnded) unfinished++;
  }
  return { attempts: attempts / TRIALS, unfinished };
}

function verifyGeometry(level, failures) {
  const [hoop] = level.hoops;
  if (level.hoops.length !== 1 || hoop.x !== WORLD_WIDTH / 2) {
    failures.push('#' + level.id + ' 必须使用一个位于中线的唯一篮筐');
  }
  if (hoop?.motion) {
    if (hoop.motion.type !== 'linear' || (hoop.motion.dx || 0) !== 0 || !hoop.motion.dy) {
      failures.push('#' + level.id + ' 移动篮筐只允许沿中线上下移动（dx 必须为 0）');
    }
    const minY = hoop.y - Math.abs(hoop.motion.dy || 0);
    const maxY = hoop.y + Math.abs(hoop.motion.dy || 0);
    if (minY < 370 || maxY > 960) {
      failures.push('#' + level.id + ' 上下移动篮筐超出安全视口范围');
    }
  }
  if (hoop && hoop.width !== LEVELS[0].hoops[0]?.width) {
    failures.push('#' + level.id + ' 的篮筐宽度需与其他关相同');
  }
  if (level.spawns.p1.x > 100 || level.spawns.p2.x < WORLD_WIDTH - 100) {
    failures.push('#' + level.id + ' 的玩家应站在场地外侧');
  }
  if (level.elements.some((el) => el.type === 'portal')) {
    failures.push('#' + level.id + ' 仍有传送门');
  }

  const nonPlatforms = level.elements.filter((el) => el.style !== 'platform');
  if (nonPlatforms.length < MIN_NON_PLATFORM_ELEMENTS) {
    failures.push(`#${level.id} 障碍物数量偏少（当前 ${nonPlatforms.length} < ${MIN_NON_PLATFORM_ELEMENTS}）`);
  }

  // 检查 P1 / P2 近身净空（球出手点 + 角色前方扇区绝对不准贴脸放障碍）
  const p1Ball = { x: level.spawns.p1.x + 18, y: level.spawns.p1.y - 84 };
  const p2Ball = { x: level.spawns.p2.x - 18, y: level.spawns.p2.y - 84 };
  const hoopDy = Math.abs(hoop?.motion?.dy || 0);
  const hoopBox = hoop
    ? {
        minX: hoop.x - hoop.width * 0.5 - 12,
        maxX: hoop.x + hoop.width * 0.5 + 12,
        minY: hoop.y - hoopDy - 42,
        maxY: hoop.y + hoopDy + 68
      }
    : null;

  const solidBoxes = [];
  for (const el of nonPlatforms) {
    const box = elementSweptBounds(el);
    if (SOLID_TYPES.has(el.type)) {
      const d1 = distPointToBox(p1Ball.x, p1Ball.y, box);
      const d2 = distPointToBox(p2Ball.x, p2Ball.y, box);
      if (d1 < SPAWN_BALL_CLEARANCE || d2 < SPAWN_BALL_CLEARANCE) {
        failures.push(
          `#${level.id} 障碍物(${el.type}@${Math.round(el.x)},${Math.round(el.y)}) 距玩家出手点过近 (${Math.round(Math.min(d1, d2))}px < ${SPAWN_BALL_CLEARANCE}px)`
        );
      }
      const inP1Front = box.minX < FRONT_ZONE_X && box.maxY > level.spawns.p1.y - FRONT_ZONE_TOP_OFFSET;
      const inP2Front = box.maxX > WORLD_WIDTH - FRONT_ZONE_X && box.maxY > level.spawns.p2.y - FRONT_ZONE_TOP_OFFSET;
      if (inP1Front || inP2Front) {
        failures.push(
          `#${level.id} 障碍物(${el.type}@${Math.round(el.x)},${Math.round(el.y)}) 挡在玩家近身面前`
        );
      }
      if (hoopBox && boxesOverlap(box, hoopBox, 4)) {
        failures.push(
          `#${level.id} 障碍物(${el.type}@${Math.round(el.x)},${Math.round(el.y)}) 与篮筐净空区重叠`
        );
      }
      solidBoxes.push({ el, box });
    } else if (el.type === 'wind') {
      if (distPointToBox(p1Ball.x, p1Ball.y, box) < BALL_RADIUS + 20 || distPointToBox(p2Ball.x, p2Ball.y, box) < BALL_RADIUS + 20) {
        failures.push(`#${level.id} 风场覆盖到了玩家出手位置`);
      }
    }
  }

  // 检查实体障碍物之间是否重叠穿模
  for (let i = 0; i < solidBoxes.length; i++) {
    for (let j = i + 1; j < solidBoxes.length; j++) {
      if (boxesOverlap(solidBoxes[i].box, solidBoxes[j].box, -2)) {
        failures.push(
          `#${level.id} 实体障碍物重叠: (${solidBoxes[i].el.type}@${Math.round(solidBoxes[i].el.x)},${Math.round(solidBoxes[i].el.y)}) 与 (${solidBoxes[j].el.type}@${Math.round(solidBoxes[j].el.x)},${Math.round(solidBoxes[j].el.y)})`
        );
      }
    }
  }

  const band = hoop && hoopBand(hoop.y);
  if (!band) failures.push('#' + level.id + ' 的篮筐超出设计高度');
  return {
    band,
    nonPlatformCount: nonPlatforms.length,
    hasMovingObstacle: nonPlatforms.some((el) => el.type === 'moving_block' || el.type === 'spinner'),
    hasMovingHoop: Boolean(hoop?.motion?.dy)
  };
}

const failures = [];
const only = process.argv.filter((arg) => /^\d+$/.test(arg)).map(Number);
const levels = only.length ? LEVELS.filter((level) => only.includes(level.id)) : LEVELS;
let ricochetLevels = 0;
let chainLevels = 0;
let movingObstacleLevels = 0;
let movingHoopLevels = 0;
const heights = { high: 0, mid: 0, low: 0 };
let total = 0;

for (const level of levels) {
  const geom = verifyGeometry(level, failures);
  if (geom.band) heights[geom.band]++;
  if (geom.hasMovingObstacle) movingObstacleLevels++;
  if (geom.hasMovingHoop) movingHoopLevels++;

  const phases = motionPhases(level);
  const destructible = level.elements.some((el) => el.type === 'balloon' && (el.hp ?? 99) < 50);
  const stateful = phases.length > 1 || destructible;
  let sidesWithRebounds = 0;
  let sidesWithChains = 0;
  const summaries = [];
  const sideHits = {};

  for (const side of SIDES) {
    const label = '#' + level.id + ' ' + side.toUpperCase();
    const opening = scan(level, side, phases, OPENING_RELEASES, false);
    const real = scan(level, side, phases, REAL_RELEASES);
    sideHits[side] = real.hits.length;
    const sampled = destructible ? trials(level.id, side, REAL_RELEASES) : real;
    const nominal = destructible ? trials(level.id, side, OPENING_RELEASES) : opening;

    // 更友好但仍有挑战性的命中窗：期望 4.0 ~ 8.5 球，连续可进窗 >= 4 帧（≥67ms），动态关任意相位 >= 2 帧
    for (const [name, result] of [['96 档', nominal], ['实际档', sampled]]) {
      if (result.attempts < 4.0 || result.attempts > 8.5 || result.unfinished) {
        failures.push(label + ' ' + name + ' 未达 4.0–8.5 球（' + result.attempts.toFixed(2) + '）');
      }
    }
    const maxRun = Math.max(...real.longestRuns);
    const minRun = Math.min(...real.longestRuns);
    if (maxRun < 4 || minRun < 2) {
      failures.push(`${label} 连续出手窗口不足（min=${minRun}, max=${maxRun}，要求 min>=2 且 max>=4）`);
    }

    if (destructible) {
      const unlocked = unlockedRoutes(level, side, real.openings);
      if (!real.hits.length && !unlocked.length) {
        failures.push(label + ' 缺少开局或破气球后的进球路线');
      }
    }

    if (real.hits.length && real.hits.filter((hit) => hit.contacts.size > 0).length >= real.hits.length / 2) {
      sidesWithRebounds++;
    }
    if (real.hits.some((hit) => hit.contacts.size > 1)) sidesWithChains++;
    total += sampled.attempts;
    summaries.push(
      `${side.toUpperCase()} ${nominal.attempts.toFixed(2)}/${sampled.attempts.toFixed(2)} 串${minRun}–${maxRun}`
    );
  }

  if (sideHits.p1 !== sideHits.p2) {
    failures.push(`#${level.id} 左右不对称（P1 hits=${sideHits.p1}, P2 hits=${sideHits.p2}）`);
  }
  if (sidesWithRebounds === SIDES.length) ricochetLevels++;
  if (sidesWithChains === SIDES.length) chainLevels++;

  const tags = [
    `障${geom.nonPlatformCount}`,
    geom.hasMovingObstacle ? '动障' : null,
    geom.hasMovingHoop ? '动篮' : null
  ].filter(Boolean).join(',');

  console.log(
    `${String(level.id).padStart(2, '0')} ${level.name.padEnd(5, '　')} [${tags.padEnd(9, ' ')}] | ${summaries.join(' | ')}`
  );
}

if (!only.length) {
  const n = levels.length;
  const minRicochet = Math.ceil(n * 0.75);
  const minChain = Math.ceil(n * 0.5);
  const minBand = Math.ceil(n * 0.2);
  const minMovingObs = Math.ceil(n * 0.45);
  const minMovingHoop = Math.ceil(n * 0.25);
  if (ricochetLevels < minRicochet || chainLevels < minChain || Object.values(heights).some((count) => count < minBand)) {
    failures.push('关卡池的反弹、连续碰撞或篮筐高度分布不合要求');
  }
  if (movingObstacleLevels < minMovingObs) {
    failures.push(`包含移动障碍物的关卡不足（${movingObstacleLevels} < ${minMovingObs}）`);
  }
  if (movingHoopLevels < minMovingHoop) {
    failures.push(`包含上下移动篮筐的关卡不足（${movingHoopLevels} < ${minMovingHoop}）`);
  }
}

console.log(
  `汇总 | 实际档平均 ${(total / (levels.length * SIDES.length)).toFixed(2)} 球 | 反弹关 ${ricochetLevels}/${levels.length} | 多机关连弹 ${chainLevels}/${levels.length} | 移动障碍 ${movingObstacleLevels}/${levels.length} | 上下移动篮筐 ${movingHoopLevels}/${levels.length} | 高/中/低篮 ${[heights.high, heights.mid, heights.low].join('/')}`
);
for (const failure of failures) console.log('! ' + failure);
if (failures.length && STRICT) process.exitCode = 1;
