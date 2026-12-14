// 前后端 100% 同构、零依赖、确定性 2D 物理世界引擎（纯原生 ES Module）
// 支持蓄力调速和调角、双球互撞、弹板、定向弹簧、气球、风场、磁铁、升降平台、风车与双层进球判定。

import {
  WORLD_WIDTH,
  FIXED_DT,
  SUB_STEPS,
  GRAVITY,
  AIR_DRAG,
  MAX_BALL_SPEED,
  BALL_RADIUS,
  BALL_RESTITUTION,
  BALL_FRICTION,
  CHAR_WIDTH,
  CHARGE_DURATION,
  MIN_INPUT_CHARGE,
  MIN_SHOOT_SPEED,
  MAX_SHOOT_SPEED,
  getLaunchAngle,
  RESPAWN_DELAY,
  STUCK_SPEED_THRESHOLD,
  STUCK_TIMEOUT,
  MAX_FLIGHT_TIME,
  OUT_OF_BOUNDS_Y,
  HOOP_RIM_RADIUS,
  DEFAULT_HOOP_WIDTH
} from './constants.js';
import { getLevelById } from './levels.js';

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

export class PhysicsWorld {
  constructor(levelId = 1) {
    this.tick = 0;
    this.time = 0;
    this.roundEnded = false;
    this.winner = null; // 'p1' | 'p2' | null
    this.winningHoopId = null;
    this.events = [];   // 本帧产生的事件队列（供音效/特效/网络广播消费）
    this.loadLevel(levelId);
  }

  loadLevel(levelId) {
    this.level = getLevelById(levelId);
    this.tick = 0;
    this.time = 0;
    this.roundEnded = false;
    this.winner = null;
    this.winningHoopId = null;
    this.events = [];

    // 玩家与篮球状态
    this.players = {
      p1: this._createPlayerState('p1', this.level.spawns.p1),
      p2: this._createPlayerState('p2', this.level.spawns.p2)
    };

    // 篮筐动态状态
    this.hoops = this.level.hoops.map((h) => ({
      id: h.id,
      baseX: h.x,
      baseY: h.y,
      x: h.x,
      y: h.y,
      vx: 0,
      vy: 0,
      width: h.width || DEFAULT_HOOP_WIDTH,
      motion: h.motion || null,
      swishTimer: 0 // 刷网动画计时
    }));

    // 机关实例状态（深拷贝可变字段）
    this.elements = this.level.elements.map((el, idx) => {
      const inst = {
        uid: `e_${idx}`,
        ...el,
        baseX: el.x,
        baseY: el.y,
        angle: el.angle || 0,
        vx: 0,
        vy: 0,
        alive: true,
        hitAnim: 0 // 撞击回弹动画计时
      };
      if (el.type === 'balloon') {
        inst.hp = el.hp ?? 99;
        inst.maxHp = inst.hp;
        inst.crateY = el.hasCrate ? el.y + el.radius + 36 : null;
      }
      return inst;
    });
  }

  _createPlayerState(side, spawn) {
    const ballOffsetX = side === 'p1' ? 18 : -18;
    return {
      side,
      x: spawn.x,
      y: spawn.y,
      charging: false,
      charge: 0,
      shotsCount: 0,
      stretchAnim: 0, // 发射后弹跳回弹计时
      ball: {
        state: 'ready', // 'ready' | 'flying' | 'respawning'
        x: spawn.x + ballOffsetX,
        y: spawn.y - 84,
        vx: 0,
        vy: 0,
        angle: 0,
        omega: 0,
        flightTime: 0,
        stuckTime: 0,
        respawnTimer: 0,
        hoopTopArmed: {}, // { [hoopId]: timer } 顶部感应区武装，防底部穿出
        trail: []
      }
    };
  }

  _emit(type, payload = {}) {
    this.events.push({ type, tick: this.tick, ...payload });
  }

  consumeEvents() {
    const out = this.events;
    this.events = [];
    return out;
  }

  // ==================== 玩家输入接口 ====================
  startCharge(side) {
    if (this.roundEnded) return false;
    const p = this.players[side];
    if (!p || p.ball.state !== 'ready') return false;
    if (!p.charging) {
      p.charging = true;
      p.charge = 0;
      this._emit('charge_start', { side });
    }
    return true;
  }

  /**
   * 松手投篮；online 模式下客户端可传入精确 charge，服务端做 [0,1] 钳制防作弊
   */
  releaseShoot(side, overrideCharge = null) {
    if (this.roundEnded) return false;
    const p = this.players[side];
    if (!p || p.ball.state !== 'ready') return false;
    if (!p.charging && overrideCharge === null) return false;

    const finalCharge = clamp(
      overrideCharge !== null ? overrideCharge : p.charge,
      MIN_INPUT_CHARGE,
      1.0
    );
    p.charging = false;
    p.charge = 0;
    p.shotsCount += 1;
    p.stretchAnim = 0.22;

    const angleRad = getLaunchAngle(side, finalCharge);
    const strength = (finalCharge - MIN_INPUT_CHARGE) / (1 - MIN_INPUT_CHARGE);
    const speed = MIN_SHOOT_SPEED + (MAX_SHOOT_SPEED - MIN_SHOOT_SPEED) * strength;

    const b = p.ball;
    b.state = 'flying';
    b.x = p.x + (side === 'p1' ? 18 : -18);
    b.y = p.y - 84;
    b.vx = Math.cos(angleRad) * speed;
    b.vy = -Math.sin(angleRad) * speed;
    b.omega = (b.vx >= 0 ? 1 : -1) * (6 + finalCharge * 10);
    b.flightTime = 0;
    b.stuckTime = 0;
    b.hoopTopArmed = {};
    b.trail = [{ x: b.x, y: b.y }];

    this._emit('shoot', { side, charge: finalCharge, x: b.x, y: b.y });
    return true;
  }

  // ==================== 固定步长主推进 ====================
  step(dt = FIXED_DT, opts = null) {
    const detectGoals = opts?.detectGoals !== false;
    this.tick += 1;
    this.time += dt;

    // 1. 更新蓄力与待机状态
    for (const side of ['p1', 'p2']) {
      const p = this.players[side];
      if (p.stretchAnim > 0) p.stretchAnim = Math.max(0, p.stretchAnim - dt);

      const b = p.ball;
      if (b.state === 'ready') {
        if (p.charging && !this.roundEnded) {
          p.charge = Math.min(1, p.charge + dt / CHARGE_DURATION);
        }
        b.x = p.x + (side === 'p1' ? 18 : -18);
        b.y = p.y - 84;
        b.vx = 0;
        b.vy = 0;
      } else if (b.state === 'respawning') {
        b.respawnTimer -= dt;
        if (b.respawnTimer <= 0) {
          this._resetBallReady(p);
        }
      }
    }

    // 2. 更新动态机关与移动篮筐
    this._updateDynamicBodies(dt);

    // 3. 子步进物理积分与碰撞（防穿墙隧道效应）
    const subDt = dt / SUB_STEPS;
    for (let s = 0; s < SUB_STEPS; s++) {
      this._physicsSubStep(subDt, detectGoals);
    }

    // 4. 更新拖尾历史、卡死检测、越界检测
    for (const side of ['p1', 'p2']) {
      const p = this.players[side];
      const b = p.ball;
      if (b.state !== 'flying') continue;

      b.flightTime += dt;

      // 武装计时衰减
      for (const hid of Object.keys(b.hoopTopArmed)) {
        b.hoopTopArmed[hid] -= dt;
        if (b.hoopTopArmed[hid] <= 0) delete b.hoopTopArmed[hid];
      }

      // 拖尾采样
      b.trail.push({ x: b.x, y: b.y });
      if (b.trail.length > 14) b.trail.shift();

      // 越界判定
      const outBottom = b.y > OUT_OF_BOUNDS_Y;
      const outSide = !this.level.sideWalls && (b.x < -55 || b.x > WORLD_WIDTH + 55);
      if (outBottom || outSide) {
        this._destroyBall(p, 'out');
        continue;
      }

      // 卡死/超长滞空保护
      const speed = Math.hypot(b.vx, b.vy);
      if (speed < STUCK_SPEED_THRESHOLD) {
        b.stuckTime += dt;
      } else {
        b.stuckTime = Math.max(0, b.stuckTime - dt * 2);
      }
      if (b.stuckTime >= STUCK_TIMEOUT || b.flightTime >= MAX_FLIGHT_TIME) {
        this._destroyBall(p, 'timeout');
      }
    }
  }

  _updateDynamicBodies(dt) {
    for (const h of this.hoops) {
      if (h.swishTimer > 0) h.swishTimer = Math.max(0, h.swishTimer - dt);
      if (h.motion && h.motion.type === 'linear') {
        const prevX = h.x;
        const prevY = h.y;
        const phase = (this.time * 1000 * Math.PI * 2) / h.motion.periodMs;
        h.x = h.baseX + Math.sin(phase) * (h.motion.dx || 0);
        h.y = h.baseY + Math.sin(phase) * (h.motion.dy || 0);
        h.vx = (h.x - prevX) / dt;
        h.vy = (h.y - prevY) / dt;
      }
    }

    for (const el of this.elements) {
      if (el.hitAnim > 0) el.hitAnim = Math.max(0, el.hitAnim - dt);
      if (!el.alive) continue;

      if (el.type === 'moving_block') {
        const prevX = el.x;
        const prevY = el.y;
        const phase = (this.time * 1000 * Math.PI * 2) / el.periodMs;
        el.x = el.baseX + Math.sin(phase) * (el.dx || 0);
        el.y = el.baseY + Math.sin(phase) * (el.dy || 0);
        el.vx = (el.x - prevX) / dt;
        el.vy = (el.y - prevY) / dt;
      } else if (el.type === 'spinner') {
        el.angle += (el.angularSpeed || 1.8) * dt;
      }
    }
  }

  _physicsSubStep(subDt, detectGoals = true) {
    const balls = [this.players.p1, this.players.p2]
      .filter((p) => p.ball.state === 'flying')
      .map((p) => ({ player: p, ball: p.ball }));

    // A. 外力积分（重力 + 风场 + 磁铁）
    for (const { ball } of balls) {
      let ax = 0;
      let ay = GRAVITY;

      for (const el of this.elements) {
        if (!el.alive) continue;
        if (el.type === 'wind') {
          if (
            ball.x > el.x - el.w / 2 &&
            ball.x < el.x + el.w / 2 &&
            ball.y > el.y - el.h / 2 &&
            ball.y < el.y + el.h / 2
          ) {
            ax += el.fx || 0;
            ay += el.fy || 0;
          }
        } else if (el.type === 'magnet') {
          const dx = el.x - ball.x;
          const dy = el.y - ball.y;
          const dist = Math.hypot(dx, dy);
          if (dist > 18 && dist < el.radius) {
            const factor = (1 - dist / el.radius) * 0.75 + 0.25;
            const force = (el.strength || 1200) * factor;
            ax += (dx / dist) * force;
            ay += (dy / dist) * force;
            // 磁力轻微阻尼，模拟被吸住偏转的手感
            ball.vx *= 0.996;
            ball.vy *= 0.996;
          }
        }
      }

      ball.vx += ax * subDt;
      ball.vy += ay * subDt;
      ball.vx *= Math.pow(AIR_DRAG, 1 / SUB_STEPS);
      ball.vy *= Math.pow(AIR_DRAG, 1 / SUB_STEPS);

      // 限速防失控
      const spd = Math.hypot(ball.vx, ball.vy);
      if (spd > MAX_BALL_SPEED) {
        const s = MAX_BALL_SPEED / spd;
        ball.vx *= s;
        ball.vy *= s;
      }

      ball.x += ball.vx * subDt;
      ball.y += ball.vy * subDt;
      ball.angle += ball.omega * subDt;
    }

    // B. 双球互撞（PK 核心乐趣：空中截胡与篮口抢位！）
    if (balls.length === 2) {
      const b1 = balls[0].ball;
      const b2 = balls[1].ball;
      const dx = b2.x - b1.x;
      const dy = b2.y - b1.y;
      const dist = Math.hypot(dx, dy);
      const minDist = BALL_RADIUS * 2;
      if (dist > 0.0001 && dist < minDist) {
        const nx = dx / dist;
        const ny = dy / dist;
        const overlap = minDist - dist;
        b1.x -= nx * (overlap * 0.5);
        b1.y -= ny * (overlap * 0.5);
        b2.x += nx * (overlap * 0.5);
        b2.y += ny * (overlap * 0.5);

        const rvx = b2.vx - b1.vx;
        const rvy = b2.vy - b1.vy;
        const velAlongNormal = rvx * nx + rvy * ny;
        if (velAlongNormal < 0) {
          const e = 0.92; // 双球碰撞高弹性更刺激
          const j = -(1 + e) * velAlongNormal * 0.5;
          b1.vx -= j * nx;
          b1.vy -= j * ny;
          b2.vx += j * nx;
          b2.vy += j * ny;
          this._emit('ball_clash', {
            x: (b1.x + b2.x) * 0.5,
            y: (b1.y + b2.y) * 0.5,
            intensity: clamp(Math.abs(velAlongNormal) / 700, 0.2, 1)
          });
        }
      }
    }

    // C. 球与边界、机关、篮筐碰撞
    for (const { player, ball } of balls) {
      if (ball.state !== 'flying') continue;

      // 左右屏幕弹性边界（若开启）
      if (this.level.sideWalls) {
        if (ball.x - BALL_RADIUS < 0) {
          ball.x = BALL_RADIUS;
          if (ball.vx < 0) {
            ball.vx = -ball.vx * 0.88;
            this._emit('bounce', { side: player.side, x: 4, y: ball.y, kind: 'wall', intensity: clamp(Math.abs(ball.vx) / 800, 0.2, 1) });
          }
        } else if (ball.x + BALL_RADIUS > WORLD_WIDTH) {
          ball.x = WORLD_WIDTH - BALL_RADIUS;
          if (ball.vx > 0) {
            ball.vx = -ball.vx * 0.88;
            this._emit('bounce', { side: player.side, x: WORLD_WIDTH - 4, y: ball.y, kind: 'wall', intensity: clamp(Math.abs(ball.vx) / 800, 0.2, 1) });
          }
        }
      }

      // 顶部软上限，避免飞太高消失太久
      if (ball.y < -180 && ball.vy < 0) {
        ball.vy *= 0.85;
      }

      // 机关碰撞
      for (const el of this.elements) {
        if (!el.alive || ball.state !== 'flying') continue;

        if (el.type === 'block' || el.type === 'bouncy' || el.type === 'moving_block' || el.type === 'spring') {
          const rest = el.restitution ?? (el.type === 'bouncy' ? 1.12 : BALL_RESTITUTION);
          const hit = this._collideCircleOBB(ball, el.x, el.y, el.w, el.h, el.angle || 0, rest, el.vx || 0, el.vy || 0);
          if (hit) {
            // 刚抛出便落回脚下的平台时，收球供玩家立即再投。
            if (el.style === 'platform' && el.x === player.x && hit.ny < -0.5
              && Math.abs(ball.x - player.x) <= CHAR_WIDTH / 2 && ball.flightTime < 0.5) {
              this._destroyBall(player, 'short_drop');
              break;
            }
            let boosted = false;
            if (el.type === 'spring') {
              const nx = Math.sin(el.angle);
              const ny = -Math.cos(el.angle);
              // 只从标记的迎球面补充弹力，擦到背面和侧边时按普通碰撞处理。
              if (hit.nx * nx + hit.ny * ny > 0.75 && hit.impact >= 40) {
                ball.vx += nx * el.boost;
                ball.vy += ny * el.boost;
                boosted = true;
              }
            }
            el.hitAnim = boosted || el.type === 'bouncy' ? 0.18 : 0.08;
            this._emit('bounce', {
              side: player.side,
              x: hit.cx,
              y: hit.cy,
              kind: boosted ? 'spring' : el.type === 'bouncy' ? 'bouncy' : 'block',
              elementType: el.type,
              elementId: el.uid,
              intensity: clamp(hit.impact / 800, 0.2, 1)
            });
          }
        } else if (el.type === 'spinner') {
          const hit = this._collideCircleOBB(ball, el.x, el.y, el.length, el.thickness, el.angle, 0.96, 0, 0);
          if (hit) {
            // 附加旋转切向推动力
            const rx = hit.cx - el.x;
            const ry = hit.cy - el.y;
            const tangVx = -el.angularSpeed * ry;
            const tangVy = el.angularSpeed * rx;
            ball.vx += tangVx * 0.65;
            ball.vy += tangVy * 0.65;
            el.hitAnim = 0.12;
            this._emit('bounce', {
              side: player.side, x: hit.cx, y: hit.cy, kind: 'bouncy', intensity: 0.7,
              elementType: el.type, elementId: el.uid
            });
          }
        } else if (el.type === 'balloon') {
          // 气球主体圆形碰撞
          const hit = this._collideCircleStaticCircle(ball, el.x, el.y, el.radius, 1.02);
          if (hit) {
            el.hitAnim = 0.22;
            if (el.hp < 50) {
              el.hp -= 1;
              if (el.hp <= 0) {
                el.alive = false;
                this._emit('balloon_pop', { side: player.side, x: el.x, y: el.y, radius: el.radius, elementId: el.uid });
              } else {
                this._emit('bounce', {
                  side: player.side, x: hit.cx, y: hit.cy, kind: 'balloon', intensity: 0.85,
                  elementType: el.type, elementId: el.uid
                });
              }
            } else {
              this._emit('bounce', {
                side: player.side, x: hit.cx, y: hit.cy, kind: 'balloon', intensity: 0.75,
                elementType: el.type, elementId: el.uid
              });
            }
          }
          // 气球下方吊箱碰撞
          if (el.alive && el.hasCrate) {
            const crateHit = this._collideCircleOBB(ball, el.x, el.y + el.radius + 36, 48, 42, 0, 0.72, 0, 0);
            if (crateHit) {
              this._emit('bounce', { side: player.side, x: crateHit.cx, y: crateHit.cy, kind: 'block', intensity: 0.5 });
            }
          }
        } else if (el.type === 'spike') {
          if (this._overlapCircleRect(ball, el.x, el.y, el.w, el.h)) {
            this._destroyBall(player, 'spike');
            break;
          }
        } else if (el.type === 'star_pole') {
          // 顶部青色八角海星（可高弹弹跳或碰柱体反弹，保留趣味！）
          const starHit = this._collideCircleStaticCircle(ball, el.x, el.y, 26, 1.06);
          if (starHit) {
            el.hitAnim = 0.2;
            this._emit('bounce', { side: player.side, x: starHit.cx, y: starHit.cy, kind: 'bouncy', intensity: 0.8 });
          } else {
            // 细长棕柱碰撞
            const poleH = 1280 - el.y;
            const poleHit = this._collideCircleOBB(ball, el.x, el.y + poleH / 2 + 20, 14, poleH, 0, 0.7, 0, 0);
            if (poleHit) {
              this._emit('bounce', { side: player.side, x: poleHit.cx, y: poleHit.cy, kind: 'block', intensity: 0.4 });
            }
          }
        }
      }

      if (ball.state !== 'flying') continue;

      // D. 篮筐左右框沿刚体碰撞 + 双层进球传感器判定
      for (const hoop of this.hoops) {
        const halfW = hoop.width * 0.5;
        const leftRimX = hoop.x - halfW;
        const rightRimX = hoop.x + halfW;
        const rimY = hoop.y;

        const hitL = this._collideCircleStaticCircle(ball, leftRimX, rimY, HOOP_RIM_RADIUS, 0.68, hoop.vx, hoop.vy);
        const hitR = this._collideCircleStaticCircle(ball, rightRimX, rimY, HOOP_RIM_RADIUS, 0.68, hoop.vx, hoop.vy);
        if (hitL || hitR) {
          const hit = hitL || hitR;
          this._emit('bounce', {
            side: player.side,
            x: hit.cx,
            y: hit.cy,
            kind: 'rim',
            intensity: clamp(hit.impact / 700, 0.25, 1)
          });
        }

        // 双层传感器：必须先在篮筐上方内侧往下运动（武装），再穿过篮网下方（得分）
        const innerHalf = halfW - HOOP_RIM_RADIUS - 4;
        const insideX = Math.abs(ball.x - hoop.x) < innerHalf;
        if (insideX && ball.y > rimY - 24 && ball.y < rimY + 12 && ball.vy > 30) {
          ball.hoopTopArmed[hoop.id] = 0.45;
        }
        if (
          detectGoals &&
          !this.roundEnded &&
          ball.hoopTopArmed[hoop.id] > 0 &&
          insideX &&
          ball.y >= rimY + 18 &&
          ball.y <= rimY + 62 &&
          ball.vy > 20
        ) {
          // 有效进球！
          this.roundEnded = true;
          this.winner = player.side;
          this.winningHoopId = hoop.id;
          hoop.swishTimer = 0.65;
          // 刷网缓冲效果
          ball.vx *= 0.35;
          ball.vy = Math.min(ball.vy, 320);
          this._emit('goal', {
            winner: player.side,
            hoopId: hoop.id,
            x: hoop.x,
            y: hoop.y,
            shotsCount: player.shotsCount,
            roundTime: Number(this.time.toFixed(1))
          });
        }
      }
    }
  }

  _collideCircleOBB(ball, bx, by, bw, bh, angle, restitution, bodyVx, bodyVy) {
    const cos = Math.cos(-angle);
    const sin = Math.sin(-angle);
    const dx = ball.x - bx;
    const dy = ball.y - by;
    const localX = dx * cos - dy * sin;
    const localY = dx * sin + dy * cos;

    const hw = bw * 0.5;
    const hh = bh * 0.5;
    const closestX = clamp(localX, -hw, hw);
    const closestY = clamp(localY, -hh, hh);

    let distX = localX - closestX;
    let distY = localY - closestY;
    let distSq = distX * distX + distY * distY;

    if (distSq >= BALL_RADIUS * BALL_RADIUS) return null;

    let nxLocal, nyLocal, overlap;
    if (distSq < 0.00001) {
      // 球心深入矩形内部，按最近边推出
      const penX = hw - Math.abs(localX);
      const penY = hh - Math.abs(localY);
      if (penX < penY) {
        nxLocal = localX >= 0 ? 1 : -1;
        nyLocal = 0;
        overlap = penX + BALL_RADIUS;
      } else {
        nxLocal = 0;
        nyLocal = localY >= 0 ? 1 : -1;
        overlap = penY + BALL_RADIUS;
      }
    } else {
      const dist = Math.sqrt(distSq);
      nxLocal = distX / dist;
      nyLocal = distY / dist;
      overlap = BALL_RADIUS - dist;
    }

    // 转回世界法线
    const cosW = Math.cos(angle);
    const sinW = Math.sin(angle);
    const nx = nxLocal * cosW - nyLocal * sinW;
    const ny = nxLocal * sinW + nyLocal * cosW;

    ball.x += nx * overlap;
    ball.y += ny * overlap;

    const rvx = ball.vx - bodyVx;
    const rvy = ball.vy - bodyVy;
    const vn = rvx * nx + rvy * ny;
    if (vn >= 0) return null;

    const impulse = -(1 + restitution) * vn;
    ball.vx += impulse * nx;
    ball.vy += impulse * ny;

    // 切向摩擦与旋转
    const tx = -ny;
    const ty = nx;
    const vt = rvx * tx + rvy * ty;
    ball.vx -= vt * (1 - BALL_FRICTION) * tx;
    ball.vy -= vt * (1 - BALL_FRICTION) * ty;
    ball.omega = clamp(vt / BALL_RADIUS, -18, 18);

    const cx = bx + closestX * cosW - closestY * sinW;
    const cy = by + closestX * sinW + closestY * cosW;
    return { cx, cy, nx, ny, impact: Math.abs(vn) };
  }

  _collideCircleStaticCircle(ball, cx, cy, cr, restitution, bodyVx = 0, bodyVy = 0) {
    const dx = ball.x - cx;
    const dy = ball.y - cy;
    const dist = Math.hypot(dx, dy);
    const minDist = BALL_RADIUS + cr;
    if (dist >= minDist || dist < 0.0001) return null;

    const nx = dx / dist;
    const ny = dy / dist;
    const overlap = minDist - dist;
    ball.x += nx * overlap;
    ball.y += ny * overlap;

    const rvx = ball.vx - bodyVx;
    const rvy = ball.vy - bodyVy;
    const vn = rvx * nx + rvy * ny;
    if (vn >= 0) return null;

    const impulse = -(1 + restitution) * vn;
    ball.vx += impulse * nx;
    ball.vy += impulse * ny;
    ball.omega = clamp(((rvx * -ny + rvy * nx) / BALL_RADIUS) * 0.8, -18, 18);
    return { cx: cx + nx * cr, cy: cy + ny * cr, impact: Math.abs(vn) };
  }

  _overlapCircleRect(ball, rx, ry, rw, rh) {
    const closestX = clamp(ball.x, rx - rw * 0.5, rx + rw * 0.5);
    const closestY = clamp(ball.y, ry - rh * 0.5, ry + rh * 0.5);
    const dx = ball.x - closestX;
    const dy = ball.y - closestY;
    return dx * dx + dy * dy < (BALL_RADIUS - 3) * (BALL_RADIUS - 3);
  }

  _destroyBall(player, reason) {
    const b = player.ball;
    if (b.state !== 'flying') return;
    this._emit('ball_destroy', { side: player.side, x: b.x, y: b.y, reason });
    b.state = 'respawning';
    b.respawnTimer = RESPAWN_DELAY;
    b.vx = 0;
    b.vy = 0;
    b.trail = [];
  }

  _resetBallReady(player) {
    const b = player.ball;
    b.state = 'ready';
    b.x = player.x + (player.side === 'p1' ? 18 : -18);
    b.y = player.y - 84;
    b.vx = 0;
    b.vy = 0;
    b.angle = 0;
    b.omega = 0;
    b.trail = [];
    this._emit('ball_ready', { side: player.side, x: b.x, y: b.y });
  }

  // ==================== 快照序列化与同步（在线权威模式） ====================
  getSnapshot() {
    return {
      t: this.tick,
      tm: Number(this.time.toFixed(3)),
      re: this.roundEnded ? 1 : 0,
      w: this.winner,
      p: {
        p1: this._packPlayer(this.players.p1),
        p2: this._packPlayer(this.players.p2)
      },
      h: this.hoops.map((h) => [Math.round(h.x * 10) / 10, Math.round(h.y * 10) / 10, Number(h.swishTimer.toFixed(2))]),
      e: this.elements.map((el) => [
        el.alive ? 1 : 0,
        Math.round(el.x * 10) / 10,
        Math.round(el.y * 10) / 10,
        Math.round((el.angle || 0) * 1000) / 1000,
        Number((el.hitAnim || 0).toFixed(2)),
        el.hp ?? 0
      ])
    };
  }

  _packPlayer(p) {
    const b = p.ball;
    return {
      c: p.charging ? 1 : 0,
      ch: Math.round(p.charge * 1000) / 1000,
      sc: p.shotsCount,
      sa: Number(p.stretchAnim.toFixed(2)),
      bs: b.state,
      bx: Math.round(b.x * 10) / 10,
      by: Math.round(b.y * 10) / 10,
      vx: Math.round(b.vx * 10) / 10,
      vy: Math.round(b.vy * 10) / 10,
      ba: Math.round(b.angle * 100) / 100
    };
  }

  /**
   * 客户端应用来自权威端的快照（带平滑插值目标，支持本地预测发射防回弹保护）
   */
  applySnapshot(snap, mySide = null, opts = null) {
    this.tick = snap.t;
    this.time = snap.tm;
    this.roundEnded = !!snap.re;
    this.winner = snap.w;

    for (const side of ['p1', 'p2']) {
      const p = this.players[side];
      const sp = snap.p[side];
      if (!p || !sp) continue;

      const b = p.ball;
      // 刚本地预测发射但权威端尚未收到 ao:shoot 的短暂窗口内，不把己方飞行球拉回 ready
      const preserveLocalLaunch =
        side === mySide &&
        opts?.preserveLocalFlight &&
        b.state === 'flying' &&
        sp.bs === 'ready';

      if (preserveLocalLaunch) {
        continue;
      }

      // 对己方蓄力保持本地零延迟响应；其他全听权威端
      if (side !== mySide || sp.bs !== 'ready') {
        p.charging = !!sp.c;
        p.charge = sp.ch;
      }
      p.shotsCount = sp.sc;
      p.stretchAnim = sp.sa;

      const prevState = b.state;
      b.state = sp.bs;
      if (sp.bs === 'flying') {
        if (prevState !== 'flying') {
          b.x = sp.bx;
          b.y = sp.by;
          b.trail = [{ x: b.x, y: b.y }];
        } else {
          // 轻微平滑纠正避免瞬移跳变
          const dist = Math.hypot(sp.bx - b.x, sp.by - b.y);
          if (dist > 140) {
            b.x = sp.bx;
            b.y = sp.by;
          } else {
            b.x += (sp.bx - b.x) * 0.55;
            b.y += (sp.by - b.y) * 0.55;
          }
        }
        b.vx = sp.vx;
        b.vy = sp.vy;
        b.angle = sp.ba;
        b.trail.push({ x: b.x, y: b.y });
        if (b.trail.length > 14) b.trail.shift();
      } else {
        b.x = sp.bx;
        b.y = sp.by;
        b.vx = 0;
        b.vy = 0;
        b.angle = sp.ba;
        b.trail = [];
      }
    }

    if (snap.h) {
      snap.h.forEach((sh, i) => {
        if (this.hoops[i]) {
          this.hoops[i].x = sh[0];
          this.hoops[i].y = sh[1];
          this.hoops[i].swishTimer = sh[2];
        }
      });
    }
    if (snap.e) {
      snap.e.forEach((se, i) => {
        if (this.elements[i]) {
          this.elements[i].alive = !!se[0];
          this.elements[i].x = se[1];
          this.elements[i].y = se[2];
          this.elements[i].angle = se[3];
          this.elements[i].hitAnim = se[4];
          if (se.length > 5 && this.elements[i].type === 'balloon') {
            this.elements[i].hp = se[5];
          }
        }
      });
    }
  }
}
