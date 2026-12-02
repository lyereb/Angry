import { WORLD_WIDTH } from './constants.js';

const CENTER_HOOP_WIDTH = 130;
const EDGE_SPAWN_X = 74;

// 角度、横风、水平移动振幅与角速度在镜像到右侧时全部取反，保证 100% 左右对称。
function mirrorElement(left) {
  return [
    left,
    {
      ...left,
      x: WORLD_WIDTH - left.x,
      ...(left.angle ? { angle: -left.angle } : {}),
      ...(left.fx ? { fx: -left.fx } : {}),
      ...(left.dx ? { dx: -left.dx } : {}),
      ...(left.angularSpeed ? { angularSpeed: -left.angularSpeed } : {})
    }
  ];
}

function brick(x, y, w, h, angle = 0, style = 'brick') {
  return { type: 'block', x, y, w, h, angle, style };
}
function bank(x, y, w, h, angle, restitution = 0.96) {
  return { type: 'bouncy', x, y, w, h, angle, restitution };
}
function spring(x, y, w, angle, boost) {
  return { type: 'spring', x, y, w, h: 20, angle, boost, restitution: 0.94 };
}
function lift(x, y, w, h, dy, periodMs, angle = 0, style = 'bank') {
  return { type: 'moving_block', x, y, w, h, dx: 0, dy, periodMs, angle, style, restitution: style === 'bank' ? 0.95 : 0.8 };
}
function slide(x, y, w, h, dx, periodMs, angle = 0, style = 'brick') {
  return { type: 'moving_block', x, y, w, h, dx, dy: 0, periodMs, angle, style, restitution: style === 'bank' ? 0.95 : 0.86 };
}
function wind(x, y, w, h, fx, fy) {
  return { type: 'wind', x, y, w, h, fx, fy };
}
function magnet(x, y, radius, strength) {
  return { type: 'magnet', x, y, radius, strength };
}
function balloon(x, y, radius, hp) {
  return { type: 'balloon', x, y, radius, hp, hasCrate: false };
}
function spinner(x, y, length, angularSpeed, angle) {
  return { type: 'spinner', x, y, length, thickness: 18, angularSpeed, angle };
}
function starPole(x, y) {
  return { type: 'star_pole', x, y };
}
function hoopLift(dy, periodMs) {
  return { type: 'linear', dx: 0, dy, periodMs };
}

function court({ id, name, subtitle, theme, spawnY, hoopY, hoopMotion = null, sides, center = [] }) {
  return {
    id, name, subtitle, theme, sideWalls: true,
    difficulty: id <= 5 ? 1 : id <= 13 ? 2 : 3,
    spawns: {
      p1: { x: EDGE_SPAWN_X, y: spawnY },
      p2: { x: WORLD_WIDTH - EDGE_SPAWN_X, y: spawnY }
    },
    hoops: [{
      id: 'center',
      x: WORLD_WIDTH / 2,
      y: hoopY,
      width: CENTER_HOOP_WIDTH,
      ...(hoopMotion ? { motion: hoopMotion } : {})
    }],
    elements: [
      ...mirrorElement({ type: 'block', x: EDGE_SPAWN_X, y: spawnY + 23, w: 106, h: 30, style: 'platform' }),
      ...sides.flatMap(mirrorElement),
      ...center
    ]
  };
}

export const LEVELS = [
  court({
    id: 1, name: '穹顶折返', theme: 'sunset',
    subtitle: '借高空顶盖与中场斜板把球折进篮筐',
    spawnY: 915,
    hoopY: 660,
    sides: [
      bank(197, 526, 128, 22, -0.25, 0.96),
      bank(201, 331, 108, 22, 0.42, 0.95),
      brick(281, 1015, 102, 24, -0.19)
    ],
    center: [
      bank(360, 270, 150, 24, 0, 0.96),
      brick(360, 912, 127, 26, 0)
    ]
  }),
  court({
    id: 2, name: '弹簧天桥', theme: 'mint',
    subtitle: '中场弹簧与高空斜板接力，把球送入高篮',
    spawnY: 920,
    hoopY: 515,
    sides: [
      spring(230, 655, 104, 0.33, 345),
      bank(235, 395, 122, 22, 0.9, 0.96),
      brick(275, 1035, 104, 24, 0.13)
    ],
    center: [
      bank(360, 278, 142, 22, 0, 0.95),
      spring(360, 939, 137, 0, 350)
    ]
  }),
  court({
    id: 3, name: '升降篮筐', theme: 'coral',
    subtitle: '中央篮筐会上下移动，算准节奏反弹入筐',
    spawnY: 920,
    hoopY: 675,
    hoopMotion: hoopLift(65, 3600),
    sides: [
      bank(178, 434, 126, 22, 0.12, 0.96),
      brick(183, 361, 104, 24, 0.44),
      bank(266, 1070, 106, 22, -0.39, 0.95)
    ],
    center: [
      bank(360, 275, 142, 22, 0, 0.95),
      brick(360, 956, 117, 26, 0)
    ]
  }),
  court({
    id: 4, name: '逆风回旋', theme: 'mint',
    subtitle: '利用双侧上升气流与斜板托球入筐',
    spawnY: 925,
    hoopY: 695,
    sides: [
      wind(202, 561, 104, 210, 0, -620),
      bank(188, 402, 126, 22, 0.47, 0.96),
      brick(237, 1044, 100, 24, -0.26)
    ],
    center: [
      bank(360, 258, 142, 22, 0, 0.95),
      brick(360, 950, 127, 26, 0)
    ]
  }),
  court({
    id: 5, name: '电梯挡板', theme: 'sunset',
    subtitle: '把握两侧升降翼板的高度完成高抛折返',
    spawnY: 935,
    hoopY: 840,
    sides: [
      lift(224, 487, 112, 22, 52, 3000, 0.22, 'bank'),
      bank(217, 347, 118, 22, 0.26, 0.95),
      brick(248, 1070, 98, 24, 0.11)
    ],
    center: [
      bank(360, 280, 142, 22, 0, 0.95),
      bank(360, 635, 112, 22, 0, 0.94)
    ]
  }),
  court({
    id: 6, name: '横移铁门', theme: 'coral',
    subtitle: '趁横移闸门错开的空档把球折射进筐',
    spawnY: 920,
    hoopY: 645,
    sides: [
      slide(254, 510, 92, 22, 36, 2800, -0.16, 'brick'),
      bank(209, 350, 122, 22, 0.17, 0.96),
      bank(270, 1034, 106, 22, -0.18, 0.95)
    ],
    center: [
      bank(360, 260, 144, 22, 0, 0.95),
      brick(360, 932, 109, 26, 0)
    ]
  }),
  court({
    id: 7, name: '阶梯弹射', theme: 'mint',
    subtitle: '借高位斜板与中场弹簧打出多段连弹',
    spawnY: 945,
    hoopY: 865,
    sides: [
      bank(162, 471, 124, 22, 0.84, 0.96),
      spring(205, 626, 102, 0.82, 291),
      brick(199, 312, 106, 24, 0.55)
    ],
    center: [
      bank(360, 270, 146, 22, 0, 0.95),
      starPole(360, 1031)
    ]
  }),
  court({
    id: 8, name: '磁力漩涡', theme: 'coral',
    subtitle: '磁铁会弯折球路，瞄准上下移动的篮筐',
    spawnY: 920,
    hoopY: 545,
    hoopMotion: hoopLift(58, 3400),
    sides: [
      magnet(283, 411, 148, 1060),
      bank(208, 644, 114, 22, -0.27, 0.96),
      spring(241, 1052, 102, -0.13, 327)
    ],
    center: [
      bank(360, 256, 170, 22, 0, 0.95),
      brick(360, 908, 130, 26, 0)
    ]
  }),
  court({
    id: 9, name: '疾风折板', theme: 'sunset',
    subtitle: '顺着横风穿过升降挡板再回弹入篮',
    spawnY: 920,
    hoopY: 690,
    sides: [
      wind(227, 506, 120, 160, 520, 0),
      lift(258, 391, 110, 22, 44, 2900, 0.16, 'bank'),
      bank(266, 1014, 108, 22, -0.16, 0.95)
    ],
    center: [
      bank(360, 266, 124, 22, 0, 0.95),
      brick(360, 953, 124, 26, 0)
    ]
  }),
  court({
    id: 10, name: '旋转风车', theme: 'mint',
    subtitle: '看准风车叶片角度，把球拨向高空篮筐',
    spawnY: 925,
    hoopY: 530,
    sides: [
      spinner(194, 490, 92, 1.05, 0.35),
      bank(196, 290, 124, 22, 0.45, 0.96),
      spring(249, 996, 102, -0.22, 321)
    ],
    center: [
      bank(360, 245, 160, 22, 0, 0.95),
      bank(360, 828, 129, 22, 0, 0.96)
    ]
  }),
  court({
    id: 11, name: '气球阵地', theme: 'sunset',
    subtitle: '借耐久气球高弹折向，追击移动篮筐',
    spawnY: 925,
    hoopY: 635,
    hoopMotion: hoopLift(60, 3500),
    sides: [
      balloon(222, 530, 40, 99),
      bank(189, 345, 118, 22, 0.21, 0.96),
      spring(270, 1030, 100, -0.4, 315)
    ],
    center: [
      bank(360, 257, 148, 22, 0, 0.95),
      brick(360, 920, 114, 26, 0)
    ]
  }),
  court({
    id: 12, name: '巡逻双闸', theme: 'coral',
    subtitle: '上下与左右双移动闸门交错守卫中篮',
    spawnY: 925,
    hoopY: 715,
    sides: [
      lift(209, 494, 108, 22, 50, 2800, 0.02, 'bank'),
      slide(256, 376, 94, 22, 34, 3200, 0.17, 'brick'),
      bank(284, 1041, 106, 22, -0.56, 0.95)
    ],
    center: [
      bank(360, 255, 142, 22, 0, 0.95),
      brick(360, 945, 116, 26, 0)
    ]
  }),
  court({
    id: 13, name: '冲天双簧', theme: 'mint',
    subtitle: '利用高空折板与底部弹簧接力攻克高篮',
    spawnY: 925,
    hoopY: 495,
    sides: [
      spring(281, 661, 104, 0.26, 341),
      bank(161, 296, 122, 22, 0.28, 0.96),
      brick(261, 1070, 102, 24, -0.56)
    ],
    center: [
      bank(360, 221, 117, 22, 0, 0.95),
      starPole(360, 968)
    ]
  }),
  court({
    id: 14, name: '升降风车', theme: 'sunset',
    subtitle: '旋转风车配合上下移动的篮筐双重考验',
    spawnY: 925,
    hoopY: 675,
    hoopMotion: hoopLift(68, 3400),
    sides: [
      spinner(223, 534, 104, 1.2, 0.3),
      bank(224, 408, 118, 22, 0.58, 0.96),
      spring(289, 1010, 100, -0.21, 344)
    ],
    center: [
      bank(360, 255, 138, 22, 0, 0.95),
      brick(360, 905, 171, 26, 0)
    ]
  }),
  court({
    id: 15, name: '双风车阵', theme: 'coral',
    subtitle: '穿过高低双层风车阵精准砸入低篮',
    spawnY: 935,
    hoopY: 825,
    sides: [
      spinner(249, 528, 100, 1.1, 0.2),
      spinner(230, 659, 92, -1.25, 0.9),
      bank(198, 336, 114, 22, 0.29, 0.96)
    ],
    center: [
      bank(360, 252, 146, 22, 0, 0.95),
      brick(360, 996, 116, 26, 0)
    ]
  }),
  court({
    id: 16, name: '天地弹簧', theme: 'mint',
    subtitle: '高空倒扣弹簧与升降翼板联动折射',
    spawnY: 925,
    hoopY: 540,
    sides: [
      spring(168, 344, 104, 2.95, 330),
      lift(150, 460, 106, 22, 48, 2800, 0.55, 'bank'),
      spring(240, 1005, 100, -0.22, 345)
    ],
    center: [
      bank(360, 279, 138, 22, 0, 0.95),
      brick(360, 920, 109, 26, 0)
    ]
  }),
  court({
    id: 17, name: '磁轨电梯', theme: 'coral',
    subtitle: '在磁场偏转与升降挡板之间捕捉移动篮筐',
    spawnY: 925,
    hoopY: 660,
    hoopMotion: hoopLift(64, 3400),
    sides: [
      magnet(249, 462, 136, 880),
      lift(219, 621, 104, 22, 44, 2900, 0.1, 'bank'),
      bank(167, 320, 116, 22, 0.31, 0.96)
    ],
    center: [
      bank(360, 255, 140, 22, 0, 0.95),
      brick(360, 952, 111, 26, 0)
    ]
  }),
  court({
    id: 18, name: '爆破气球', theme: 'sunset',
    subtitle: '既可绕打斜板，也能击爆气球开辟新航道',
    spawnY: 940,
    hoopY: 845,
    sides: [
      balloon(248, 601, 38, 1),
      bank(235, 460, 124, 22, 0.5, 0.96),
      spring(270, 1070, 96, -0.58, 284)
    ],
    center: [
      bank(360, 275, 145, 22, 0, 0.95),
      brick(360, 685, 150, 26, 0)
    ]
  }),
  court({
    id: 19, name: '交错滑门', theme: 'mint',
    subtitle: '高空横移滑门与中场升降翼板节奏共舞',
    spawnY: 925,
    hoopY: 700,
    sides: [
      slide(271, 371, 96, 22, 38, 2600, -0.12, 'brick'),
      lift(220, 605, 104, 22, 46, 3100, 0.29, 'bank'),
      bank(240, 1039, 106, 22, 0, 0.95)
    ],
    center: [
      bank(360, 223, 101, 22, 0, 0.95),
      brick(360, 906, 131, 26, 0)
    ]
  }),
  court({
    id: 20, name: '终极海湾', theme: 'coral',
    subtitle: '上升风场、风车与上下移动篮筐的终极对决',
    spawnY: 925,
    hoopY: 560,
    hoopMotion: hoopLift(68, 3500),
    sides: [
      wind(302, 572, 104, 195, 0, -660),
      spinner(223, 584, 98, 1.2, 0.35),
      bank(179, 332, 120, 22, -0.08, 0.96)
    ],
    center: [
      bank(360, 270, 138, 22, 0, 0.95),
      spring(360, 908, 128, 0, 330)
    ]
  })
];

export function getLevelById(id) {
  return LEVELS.find((l) => l.id === id) || LEVELS[0];
}

/**
 * 基于字符串种子生成确定性伪随机数（Mulberry32 + FNV-1a 哈希），
 * 用于社群 PK 双方使用同一 chatRoomId 抽出完全一致的关卡序列。
 */
function createSeededRandom(seed) {
  const text = String(seed ?? 'default');
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let state = h >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleInPlace(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * 抢 5 胜递进节奏洗牌器（20 关不重复）：
 * - 第 1 局：必从第一梯队（difficulty === 1, 01~05）随机抽取
 * - 第 2~3 局：优先从第二梯队（difficulty === 2, 06~13）随机抽取
 * - 第 4 局起：剩余全部关卡（含第三梯队 14~20 大师关）等概率混合洗牌
 */
export function generateRandomLevelQueue(pacedCurve = true, rng = Math.random) {
  if (!pacedCurve) {
    return shuffleInPlace(LEVELS.map((l) => l.id), rng);
  }

  const tier1 = shuffleInPlace(LEVELS.filter((l) => l.difficulty === 1).map((l) => l.id), rng);
  const tier2 = shuffleInPlace(LEVELS.filter((l) => l.difficulty === 2).map((l) => l.id), rng);
  const tier3 = shuffleInPlace(LEVELS.filter((l) => l.difficulty === 3).map((l) => l.id), rng);

  const head = [
    tier1.shift(),
    tier2.shift(),
    tier2.shift()
  ].filter((id) => id !== undefined);

  const rest = shuffleInPlace([...tier1, ...tier2, ...tier3], rng);
  return [...head, ...rest];
}

export function generateSeededLevelQueue(seed, pacedCurve = true) {
  return generateRandomLevelQueue(pacedCurve, createSeededRandom(seed));
}
