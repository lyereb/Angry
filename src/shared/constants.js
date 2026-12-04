// 投篮物理与画面常量（纯原生 ES Module）

export const WORLD_WIDTH = 720;
export const WORLD_HEIGHT = 1280;

// 物理模拟参数（固定 60Hz 步进，内部 5 次子步进彻底防高速穿墙）
export const FIXED_DT = 1 / 60;
export const SUB_STEPS = 5;
export const GRAVITY = 1520;           // 像素/秒²
export const AIR_DRAG = 0.9985;        // 每帧微小空气阻力
export const MAX_BALL_SPEED = 2500;    // 最大速度上限，适配高力度投篮与弹簧加速防失控

// 篮球与角色参数
export const BALL_RADIUS = 25;
export const BALL_RESTITUTION = 0.78;
export const BALL_FRICTION = 0.985;

// 单键蓄力参数
export const CHARGE_DURATION = 0.75;   // 从 0 到 100% 蓄满耗时（秒）
export const MIN_INPUT_CHARGE = 0.05;  // 点按也会发出最低力度
export const SHOOT_SPEED = 1815;      // 固定出手初速度（较初始 1210 提升 50%），蓄力只改变角度

export function getLaunchAngle(charge) {
  const strength = Math.max(MIN_INPUT_CHARGE, Math.min(charge, 1));
  return (24 + 60 * strength) * Math.PI / 180;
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
