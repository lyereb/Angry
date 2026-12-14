// 前后端共享全局常量（纯原生 ES Module）

export const WORLD_WIDTH = 720;
export const WORLD_HEIGHT = 1280;

// 物理模拟参数（固定 60Hz 步进，内部 4 次子步进彻底防高速穿墙）
export const FIXED_DT = 1 / 60;
export const SUB_STEPS = 5;
export const GRAVITY = 1520;           // 像素/秒²
export const AIR_DRAG = 0.9985;        // 每帧微小空气阻力
export const MAX_BALL_SPEED = 2500;    // 最大速度上限，适配高力度投篮与弹簧加速防失控

// 篮球与角色参数
export const BALL_RADIUS = 25;
export const BALL_RESTITUTION = 0.78;
export const BALL_FRICTION = 0.985;
export const CHAR_WIDTH = 86;
export const CHAR_HEIGHT = 78;

// 单键蓄力参数
export const CHARGE_DURATION = 0.75;   // 从 0 到 100% 蓄满耗时（秒）
export const MIN_INPUT_CHARGE = 0.05;  // 轻点时使用的最低蓄力值
export const MIN_SHOOT_SPEED = 50;     // 轻点出手初速度（像素/秒）
export const MAX_SHOOT_SPEED = 1815;   // 满蓄出手初速度（像素/秒）

export function getLaunchAngle(side, charge) {
  const strength = (Math.max(MIN_INPUT_CHARGE, Math.min(charge, 1)) - MIN_INPUT_CHARGE) / (1 - MIN_INPUT_CHARGE);
  const angle = (27 + 48 * strength) * Math.PI / 180;
  return side === 'p1' ? angle : Math.PI - angle;
}

// 回球与防卡死保护
export const RESPAWN_DELAY = 0.16;     // 球销毁后回到头顶延迟（秒）
export const STUCK_SPEED_THRESHOLD = 28;
export const STUCK_TIMEOUT = 1.6;      // 低速卡死自动回收秒数
export const MAX_FLIGHT_TIME = 11.0;   // 单次飞行最长存活秒数
export const OUT_OF_BOUNDS_Y = 1175;   // 落入海面即回收

// 篮筐尺寸
export const HOOP_RIM_RADIUS = 8;
export const DEFAULT_HOOP_WIDTH = 90;  // 两篮沿中心距（内净宽约 74px ≈ 1.48x 球径）

// 赛制规则
export const TARGET_WINS = 5;          // 抢 5 胜制（BO9）
export const TOTAL_LEVELS = 40;        // 共 40 关随机抽题

// 网络同步参数
export const SERVER_SNAPSHOT_HZ = 20;  // 服务端 20Hz 快照广播
export const RECONNECT_GRACE_MS = 15000;
