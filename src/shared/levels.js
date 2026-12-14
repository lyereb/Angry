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
function balloon(x, y, radius, hp, hasCrate = false) {
  return { type: 'balloon', x, y, radius, hp, hasCrate };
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

function court({ id, name, subtitle, theme, difficulty, spawnY, hoopY, hoopMotion = null, sides, center = [] }) {
  const tier = difficulty ?? (((id - 1) % 20) + 1 <= 5 ? 1 : ((id - 1) % 20) + 1 <= 13 ? 2 : 3);
  return {
    id, name, subtitle, theme, sideWalls: true,
    difficulty: tier,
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
    hoopY: 670,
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
      spring(308, 681, 104, 0.33, 345),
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
    spawnY: 899,
    hoopY: 700,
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
    hoopY: 705,
    sides: [
      wind(202, 561, 104, 210, 0, -620),
      bank(188, 447, 126, 22, 0.47, 0.96),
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
    spawnY: 940,
    hoopY: 850,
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
    hoopY: 875,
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
    spawnY: 905,
    hoopY: 545,
    hoopMotion: hoopLift(48, 3400),
    sides: [
      magnet(328, 411, 148, 1060),
      bank(108, 601, 114, 22, -0.27, 0.96),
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
    spawnY: 914,
    hoopY: 545,
    sides: [
      spinner(194, 490, 92, 0.84, 0.35),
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
    spawnY: 920,
    hoopY: 688,
    hoopMotion: hoopLift(39, 3500),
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
    spawnY: 920,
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
    spawnY: 920,
    hoopY: 470,
    sides: [
      spring(281, 706, 104, 0.26, 341),
      bank(161, 296, 122, 22, 0.28, 0.96),
      brick(261, 1070, 102, 24, -0.56)
    ],
    center: [
      bank(360, 266, 117, 22, 0, 0.95),
      starPole(360, 968)
    ]
  }),
  court({
    id: 14, name: '升降风车', theme: 'sunset',
    subtitle: '旋转风车配合上下移动的篮筐双重考验',
    spawnY: 916,
    hoopY: 680,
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
    spawnY: 945,
    hoopY: 841,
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
    spawnY: 920,
    hoopY: 545,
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
    spawnY: 840,
    hoopY: 715,
    hoopMotion: hoopLift(21, 3400),
    sides: [
      magnet(249, 462, 136, 880),
      lift(241, 528, 104, 22, 35.2, 2900, 0.1, 'bank'),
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
    spawnY: 935,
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
    spawnY: 884,
    hoopY: 720,
    sides: [
      slide(271, 371, 96, 22, 38, 2600, -0.12, 'brick'),
      lift(220, 593, 104, 22, 46, 3100, 0.01, 'bank'),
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
    spawnY: 860,
    hoopY: 705,
    hoopMotion: hoopLift(44, 3500),
    sides: [
      wind(302, 572, 104, 195, 0, -660),
      spinner(256, 552, 98, 1.2, 0.6),
      bank(179, 332, 120, 22, -0.08, 0.96)
    ],
    center: [
      bank(360, 270, 138, 22, 0, 0.95),
      spring(360, 908, 128, 0, 330)
    ]
  }),
  court({
    id: 21, name: '折翼高台', theme: 'sunset',
    subtitle: '双翼大斜板与高空顶盖构成宽阔折返走廊',
    spawnY: 885,
    hoopY: 625,
    sides: [
      bank(217, 460, 132, 22, 0.55, 0.96),
      brick(214, 310, 110, 24, 0.34),
      bank(295, 1001, 108, 22, -0.52, 0.95)
    ],
    center: [
      bank(360, 245, 156, 22, 0, 0.96),
      brick(360, 925, 124, 26, 0)
    ]
  }),
  court({
    id: 22, name: '弹簧走廊', theme: 'mint',
    subtitle: '借双侧迎球弹簧打出二段冲天折返',
    spawnY: 893,
    hoopY: 520,
    sides: [
      spring(259, 632, 106, 0.45, 340),
      bank(229, 362, 124, 22, -0.12, 0.96),
      spring(269, 1045, 100, -0.44, 345)
    ],
    center: [
      bank(360, 233, 156, 22, 0, 0.95),
      bank(360, 906, 131, 22, 0, 0.96)
    ]
  }),
  court({
    id: 23, name: '浮动海湾', theme: 'coral',
    subtitle: '大振幅升降篮筐配海星双柱，把握高抛落点',
    spawnY: 909,
    hoopY: 655,
    hoopMotion: hoopLift(70, 3600),
    sides: [
      bank(205, 450, 126, 22, -0.14, 0.96),
      bank(233, 314, 112, 22, 0.41, 0.95),
      starPole(268, 1020)
    ],
    center: [
      bank(360, 250, 148, 22, 0, 0.96),
      brick(360, 940, 112, 26, 0)
    ]
  }),
  court({
    id: 24, name: '顺风扬帆', theme: 'mint',
    subtitle: '双侧横风推着高球掠过顶盖再砸入低篮',
    spawnY: 930,
    hoopY: 871,
    sides: [
      wind(220, 508, 118, 175, 540, 0),
      bank(200, 319, 126, 22, 0.4, 0.96),
      brick(255, 1045, 106, 24, -0.24)
    ],
    center: [
      bank(360, 265, 152, 22, 0, 0.95),
      bank(360, 679, 100, 22, 0, 0.94)
    ]
  }),
  court({
    id: 25, name: '潮汐翼桥', theme: 'sunset',
    subtitle: '随两侧升降翼板的起伏抓准反弹入筐时机',
    spawnY: 910,
    hoopY: 700,
    sides: [
      lift(180, 538, 110, 22, 52, 3000, -0.37, 'bank'),
      brick(236, 356, 114, 24, 0.27),
      bank(268, 1065, 106, 22, -0.08, 0.95)
    ],
    center: [
      bank(360, 249, 140, 22, 0, 0.95),
      bank(360, 930, 123, 22, 0, 0.95)
    ]
  }),
  court({
    id: 26, name: '吊箱气球', theme: 'coral',
    subtitle: '气球高弹、吊箱稳挡，找准空档把球折向高篮',
    spawnY: 863,
    hoopY: 560,
    sides: [
      balloon(233, 526, 38, 99, true),
      bank(212, 411, 124, 22, 0.64, 0.96),
      spring(283, 1048, 102, -0.29, 345)
    ],
    center: [
      bank(360, 259, 130, 22, 0, 0.95),
      brick(360, 863, 119, 26, 0)
    ]
  }),
  court({
    id: 27, name: '滑门星塔', theme: 'mint',
    subtitle: '穿过左右横移闸门，借高台与海星柱攻克低篮',
    spawnY: 930,
    hoopY: 855,
    sides: [
      slide(243, 540, 94, 22, 38, 2800, 0.33, 'brick'),
      bank(162, 345, 122, 22, -0.24, 0.96),
      bank(256, 1065, 106, 22, -0.54, 0.95)
    ],
    center: [
      bank(360, 247, 154, 22, 0, 0.95),
      starPole(360, 1017)
    ]
  }),
  court({
    id: 28, name: '磁流升降', theme: 'sunset',
    subtitle: '上升气流与双磁铁联手画出奇幻弧线追击动篮',
    spawnY: 815,
    hoopY: 715,
    hoopMotion: hoopLift(62, 3400),
    sides: [
      wind(191, 558, 102, 195, 0, -620),
      magnet(220, 418, 142, 980),
      bank(265, 1017, 108, 22, -0.26, 0.95)
    ],
    center: [
      bank(360, 240, 134, 22, 0, 0.95),
      brick(360, 920, 118, 26, 0)
    ]
  }),
  court({
    id: 29, name: '双簧峡谷', theme: 'coral',
    subtitle: '高位倒扣弹簧下压配合升降翼板精准落低篮',
    spawnY: 940,
    hoopY: 825,
    sides: [
      spring(215, 365, 104, 2.55, 300),
      lift(225, 575, 108, 22, 48, 2900, 0.28, 'bank'),
      brick(259, 1046, 104, 24, -0.09)
    ],
    center: [
      bank(360, 260, 146, 22, 0, 0.95),
      bank(360, 635, 114, 22, 0, 0.94)
    ]
  }),
  court({
    id: 30, name: '风车云顶', theme: 'mint',
    subtitle: '高位风车配底部弹簧，把球挑上高空篮筐',
    spawnY: 940,
    hoopY: 520,
    sides: [
      spinner(220, 475, 96, 0.88, 0.35),
      bank(209, 376, 118, 22, 0.01, 0.96),
      spring(268, 994, 104, 0.15, 322)
    ],
    center: [
      bank(360, 227, 138, 22, 0, 0.95),
      bank(360, 880, 128, 22, 0, 0.96)
    ]
  }),
  court({
    id: 31, name: '护盾双球', theme: 'sunset',
    subtitle: '2 点耐久护盾气球可绕打也可连砸破盾，追击升降低篮',
    spawnY: 930,
    hoopY: 831,
    hoopMotion: hoopLift(42, 3500),
    sides: [
      balloon(224, 595, 38, 2),
      bank(215, 415, 118, 22, 0.32, 0.96),
      brick(268, 1045, 102, 24, -0.32)
    ],
    center: [
      bank(360, 255, 146, 22, 0, 0.95),
      brick(360, 655, 154, 26, 0)
    ]
  }),
  court({
    id: 32, name: '逆风风车', theme: 'coral',
    subtitle: '横风把球送向旋转风车，借桨叶劲道直切中篮',
    spawnY: 894,
    hoopY: 730,
    sides: [
      wind(194, 641, 116, 165, 520, 0),
      spinner(258, 483, 96, 1.15, 0.25),
      bank(265, 1030, 108, 22, -0.28, 0.95)
    ],
    center: [
      bank(360, 260, 148, 22, 0, 0.95),
      brick(360, 950, 118, 26, 0)
    ]
  }),
  court({
    id: 33, name: '星柱弹网', theme: 'mint',
    subtitle: '两侧横移弹力板配双海星木柱，连弹冲上高篮',
    spawnY: 852,
    hoopY: 485,
    sides: [
      slide(262, 609, 96, 22, 36, 2800, 0.08, 'bank'),
      bank(184, 317, 122, 22, -0.16, 0.96),
      starPole(271, 1031)
    ],
    center: [
      bank(360, 262, 180, 22, 0, 0.95),
      spring(360, 896, 140, 0, 350)
    ]
  }),
  court({
    id: 34, name: '双闸动篮', theme: 'sunset',
    subtitle: '横移铁门与上下移动篮筐节奏交织的双重预判',
    spawnY: 894,
    hoopY: 675,
    hoopMotion: hoopLift(68, 3300),
    sides: [
      slide(232, 480, 94, 22, 38, 2700, 0.1, 'brick'),
      bank(182, 245, 120, 22, 0.53, 0.96),
      spring(256, 1065, 100, -0.58, 340)
    ],
    center: [
      bank(360, 237, 128, 22, 0, 0.95),
      brick(360, 975, 156, 26, 0)
    ]
  }),
  court({
    id: 35, name: '磁铁风车', theme: 'coral',
    subtitle: '磁场拉弯轨迹再经风车抽打，划出华丽高空折线',
    spawnY: 915,
    hoopY: 560,
    sides: [
      magnet(221, 382, 146, 1100),
      spinner(196, 560, 94, 1.1, 0.35),
      spring(268, 1015, 102, -0.3, 340)
    ],
    center: [
      bank(360, 239, 166, 22, 0, 0.95),
      bank(360, 880, 118, 22, 0, 0.96)
    ]
  }),
  court({
    id: 36, name: '三簧共振', theme: 'mint',
    subtitle: '顶部、两侧与中底三重弹簧配合升降板连环爆弹',
    spawnY: 935,
    hoopY: 855,
    sides: [
      spring(257, 349, 102, 2.3, 280),
      lift(225, 534, 104, 22, 48, 2900, 0.29, 'bank'),
      spring(269, 1050, 98, -0.14, 315)
    ],
    center: [
      bank(360, 288, 154, 22, 0, 0.95),
      spring(360, 660, 101, 0, 280)
    ]
  }),
  court({
    id: 37, name: '气球电梯', theme: 'sunset',
    subtitle: '耐久气球、升降翼板与上下动篮的三重弹跳协奏',
    spawnY: 960,
    hoopY: 721,
    hoopMotion: hoopLift(66, 3400),
    sides: [
      balloon(230, 430, 38, 99),
      lift(107, 528, 104, 22, 26.4, 2900, 0.53, 'bank'),
      bank(237, 1049, 106, 22, -0.13, 0.95)
    ],
    center: [
      bank(360, 255, 146, 22, 0, 0.95),
      brick(360, 950, 118, 26, 0)
    ]
  }),
  court({
    id: 38, name: '双滑星廊', theme: 'coral',
    subtitle: '高低两层错频横移闸门守卫低篮与海星柱',
    spawnY: 940,
    hoopY: 790,
    sides: [
      slide(243, 389, 94, 22, 38, 2600, 0.58, 'brick'),
      slide(241, 569, 94, 22, 36, 3200, -0.29, 'bank'),
      bank(267, 1041, 106, 22, -0.9, 0.95)
    ],
    center: [
      bank(360, 260, 148, 22, 0, 0.95),
      starPole(360, 957)
    ]
  }),
  court({
    id: 39, name: '飓风动篮', theme: 'mint',
    subtitle: '强上升气流配倒扣弹簧与升降板，驾驭高空动篮',
    spawnY: 845,
    hoopY: 480,
    hoopMotion: hoopLift(24, 3500),
    sides: [
      wind(222, 565, 104, 205, 0, -700),
      spring(256, 334, 102, 2.83, 289),
      lift(283, 1002, 104, 22, 42, 3000, -0.05, 'bank')
    ],
    center: [
      bank(360, 245, 146, 22, 0, 0.95),
      brick(360, 912, 116, 26, 0)
    ]
  }),
  court({
    id: 40, name: '黄金终章', theme: 'coral',
    subtitle: '风车、横移门与大振幅升降篮筐的压轴巅峰对决',
    spawnY: 930,
    hoopY: 670,
    hoopMotion: hoopLift(74, 3400),
    sides: [
      spinner(222, 555, 96, 0.69, 0.35),
      slide(208, 360, 94, 22, 21.6, 2800, 0.77, 'bank'),
      bank(300, 1048, 106, 22, -0.64, 0.95)
    ],
    center: [
      bank(360, 267, 160, 22, 0, 0.95),
      spring(360, 898, 131, 0, 345)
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
