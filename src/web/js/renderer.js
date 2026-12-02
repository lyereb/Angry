// 《愤怒的章鱼 ANGRY OCTO》高保真 Canvas 2D 渲染与粒子特效引擎
// 100% 复刻参考图视觉：日落沙滩点阵天空、椰树波浪、青/橘/奶油拼砖、海星木柱、青框白网动态篮筐、官方 6 帧压扁章鱼、蓝/绿高光篮球与「进了！」烟花庆祝帧

import { WORLD_WIDTH, WORLD_HEIGHT, BALL_RADIUS, getLaunchAngle } from '../../shared/constants.js';

const INK = '#3A1F14';
const CREAM = '#FFF9EE';
const TEAL = '#2FD0C8';
const CORAL = '#F26C42';

const THEMES = {
  sunset: {
    top: '#F7A564',
    mid: '#FBC76A',
    bot: '#FBE07B',
    dot: 'rgba(176, 102, 46, 0.26)',
    sun: 'rgba(255, 241, 168, 0.72)',
    palm: '#D96643',
    sea: '#59C7C3'
  },
  coral: {
    top: '#F5926B',
    mid: '#FBB870',
    bot: '#FCD982',
    dot: 'rgba(170, 82, 54, 0.24)',
    sun: 'rgba(255, 236, 175, 0.7)',
    palm: '#C8553D',
    sea: '#4BC0C8'
  },
  mint: {
    top: '#F6B16A',
    mid: '#FBD674',
    bot: '#F9E892',
    dot: 'rgba(168, 114, 48, 0.23)',
    sun: 'rgba(255, 247, 188, 0.78)',
    palm: '#D67146',
    sea: '#4DD0C1'
  }
};

export class GameRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.scale = 1;
    this.offsetX = 0;
    this.offsetY = 0;

    // 视觉动效状态
    this.shakeTimer = 0;
    this.shakeAmp = 0;
    this.flashAlpha = 0;
    this.goalAnimTimer = 0;
    this.goalPos = { x: 360, y: 640 };
    this.goalWinner = null;
    this.particles = [];
    this.bgTime = 0;

    // 官方透明精灵资产
    this.sprites = {};
    this.loaded = false;
  }

  async loadAssets(onProgress) {
    const manifest = {
      octoP1: './assets/octo_p1.png',
      octoP2: './assets/octo_p2.png',
      ballP1: './assets/ball_p1.png',
      ballP2: './assets/ball_p2.png'
    };
    const entries = Object.entries(manifest);
    let done = 0;
    await Promise.all(
      entries.map(
        ([key, src]) =>
          new Promise((resolve) => {
            const img = new Image();
            img.onload = () => {
              this.sprites[key] = img;
              done += 1;
              if (onProgress) onProgress(done / entries.length);
              resolve();
            };
            img.onerror = () => {
              done += 1;
              if (onProgress) onProgress(done / entries.length);
              resolve();
            };
            img.src = src;
          })
      )
    );
    this.loaded = true;
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, Math.floor(rect.width));
    const h = Math.max(1, Math.floor(rect.height));
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = w * this.dpr;
    this.canvas.height = h * this.dpr;

    // 保持 720x1280 逻辑世界完整居中可见，背景自动延展填满全屏
    const scaleX = w / WORLD_WIDTH;
    const scaleY = h / WORLD_HEIGHT;
    this.scale = Math.min(scaleX, scaleY);
    this.offsetX = (w - WORLD_WIDTH * this.scale) * 0.5;
    this.offsetY = (h - WORLD_HEIGHT * this.scale) * 0.5;
  }

  clearEffects() {
    this.particles = [];
    this.shakeTimer = 0;
    this.flashAlpha = 0;
    this.goalAnimTimer = 0;
    this.goalWinner = null;
  }

  // 根据物理世界事件触发粒子与视觉反馈
  handleEvents(events) {
    for (const ev of events) {
      if (ev.type === 'bounce') {
        const spring = ev.kind === 'spring';
        this._spawnSparks(ev.x, ev.y, spring ? '#FFD45A' : ev.kind === 'bouncy' ? TEAL : CREAM, spring ? 10 : 6);
        if (ev.kind === 'bouncy') this._shake(0.08, 4);
      } else if (ev.type === 'ball_clash') {
        this._spawnSparks(ev.x, ev.y, '#FFE55C', 12);
        this._shake(0.11, 6);
      } else if (ev.type === 'balloon_pop') {
        this._spawnBurst(ev.x, ev.y, ['#FF7A3D', '#FFB84D', '#FFF9EE', TEAL], 22);
        this._shake(0.14, 7);
      } else if (ev.type === 'ball_destroy') {
        const col = ev.side === 'p1' ? '#3B9EFF' : '#35E27C';
        this._spawnBurst(ev.x, ev.y, [col, CREAM, CORAL], 12);
      } else if (ev.type === 'goal') {
        this.goalAnimTimer = 1.6;
        this.goalPos = { x: ev.x, y: ev.y };
        this.goalWinner = ev.winner;
        this.flashAlpha = 0.55;
        this._shake(0.22, 10);
        // 满屏彩色纸屑礼花 + 三颗冲天星星
        this._spawnConfetti(ev.x, ev.y - 30, 56);
      }
    }
  }

  _shake(dur, amp) {
    this.shakeTimer = Math.max(this.shakeTimer, dur);
    this.shakeAmp = Math.max(this.shakeAmp, amp);
  }

  _spawnSparks(x, y, color, count) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 90 + Math.random() * 210;
      this.particles.push({
        kind: 'dot',
        x, y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        size: 4 + Math.random() * 5,
        color,
        life: 0.25 + Math.random() * 0.18,
        maxLife: 0.43
      });
    }
  }

  _spawnBurst(x, y, colors, count) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 120 + Math.random() * 320;
      this.particles.push({
        kind: 'square',
        x, y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 60,
        size: 7 + Math.random() * 7,
        rot: Math.random() * Math.PI,
        vrot: (Math.random() - 0.5) * 12,
        color: colors[i % colors.length],
        life: 0.45 + Math.random() * 0.35,
        maxLife: 0.8
      });
    }
  }

  _spawnConfetti(x, y, count) {
    const colors = [TEAL, CORAL, '#FFE05C', '#FF5C8D', '#9B5CFF', CREAM];
    for (let i = 0; i < count; i++) {
      const a = -Math.PI * 0.9 + Math.random() * Math.PI * 0.8;
      const spd = 220 + Math.random() * 560;
      this.particles.push({
        kind: 'confetti',
        x: x + (Math.random() - 0.5) * 80,
        y: y + (Math.random() - 0.5) * 30,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 140,
        size: 9 + Math.random() * 8,
        rot: Math.random() * Math.PI,
        vrot: (Math.random() - 0.5) * 14,
        color: colors[i % colors.length],
        life: 1.0 + Math.random() * 0.8,
        maxLife: 1.8
      });
    }
  }

  render(world, dt, opts = {}) {
    this.bgTime += dt;
    if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    if (this.flashAlpha > 0) this.flashAlpha = Math.max(0, this.flashAlpha - dt * 1.9);
    if (this.goalAnimTimer > 0) this.goalAnimTimer = Math.max(0, this.goalAnimTimer - dt);

    // 更新粒子
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += (pt.kind === 'confetti' ? 680 : 420) * dt;
      pt.vx *= 0.985;
      if (pt.vrot) pt.rot += pt.vrot * dt;
    }

    const ctx = this.ctx;
    const cw = this.canvas.width / this.dpr;
    const ch = this.canvas.height / this.dpr;
    const theme = THEMES[world.level.theme] || THEMES.sunset;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 1. 全屏日落沙滩背景（铺满各种长宽比屏幕）
    this._drawFullScreenBackground(ctx, cw, ch, theme);

    // 2. 进入 720x1280 逻辑坐标系
    let sx = 0, sy = 0;
    if (this.shakeTimer > 0) {
      const k = this.shakeTimer * 4;
      sx = (Math.random() - 0.5) * this.shakeAmp * Math.min(1, k) * 2;
      sy = (Math.random() - 0.5) * this.shakeAmp * Math.min(1, k) * 2;
    }
    ctx.translate(this.offsetX + sx, this.offsetY + sy);
    ctx.scale(this.scale, this.scale);

    // 两侧弹性墙提示光条（当关卡启用 sideWalls）
    if (world.level.sideWalls) {
      this._drawSideWallGuides(ctx);
    }

    // 3. 绘制背景层机关（移动轨道、风场、磁铁引力圈、海星柱）
    for (const hoop of world.hoops) {
      if (hoop.motion && hoop.motion.type === 'linear') {
        this._drawMotionTrack(ctx, hoop.baseX, hoop.baseY, hoop.motion.dx || 0, hoop.motion.dy || 0, true);
      }
    }
    for (const el of world.elements) {
      if (!el.alive) continue;
      if (el.type === 'moving_block' && (el.dx || el.dy)) {
        this._drawMotionTrack(ctx, el.baseX, el.baseY, el.dx || 0, el.dy || 0, false);
      }
    }
    for (const el of world.elements) {
      if (!el.alive) continue;
      if (el.type === 'wind') this._drawWind(ctx, el);
      else if (el.type === 'magnet') this._drawMagnet(ctx, el);
      else if (el.type === 'star_pole') this._drawStarPole(ctx, el);
    }

    // 4. 绘制实体障碍物（拼砖、高弹力块、移动块、旋转风车、气球、尖刺）
    for (const el of world.elements) {
      if (!el.alive) continue;
      if (el.type === 'spring') this._drawSpring(ctx, el);
      else if (el.type === 'bouncy' || el.style === 'bank') this._drawBouncyBlock(ctx, el);
      else if (el.type === 'block' || el.type === 'moving_block') this._drawBrickBlock(ctx, el);
      else if (el.type === 'spinner') this._drawSpinner(ctx, el);
      else if (el.type === 'balloon') this._drawBalloon(ctx, el);
      else if (el.type === 'spike') this._drawSpike(ctx, el);
    }

    // 5. 绘制篮筐后层 + 顶部跳动倒三角箭头
    for (const hoop of world.hoops) {
      this._drawHoopBack(ctx, hoop);
    }

    // 6. 绘制角色（官方 6 帧压扁精灵）与头顶提示
    const activeSides = opts.soloSide ? [opts.soloSide] : ['p1', 'p2'];
    for (const side of activeSides) {
      this._drawCharacter(ctx, world.players[side], opts.mySide === side);
    }

    // 7. 绘制篮球与动态光晕拖尾
    for (const side of activeSides) {
      this._drawBall(ctx, world.players[side]);
    }

    // 8. 绘制篮筐前层白网（遮挡球体穿过篮网，立体刷网感！）
    for (const hoop of world.hoops) {
      this._drawHoopFront(ctx, hoop);
    }

    // 9. 绘制粒子特效
    this._drawParticles(ctx);

    // 10. 进球瞬间「进了！」庆祝帧演出（100% 复刻单关通关·进球庆祝帧）
    if (this.goalAnimTimer > 0) {
      this._drawGoalCelebration(ctx);
    }

    // 全屏闪光
    if (this.flashAlpha > 0) {
      ctx.fillStyle = `rgba(255, 252, 238, ${this.flashAlpha})`;
      ctx.fillRect(-200, -200, WORLD_WIDTH + 400, WORLD_HEIGHT + 400);
    }

    ctx.restore();
  }

  _drawFullScreenBackground(ctx, cw, ch, theme) {
    const grad = ctx.createLinearGradient(0, 0, 0, ch);
    grad.addColorStop(0, theme.top);
    grad.addColorStop(0.56, theme.mid);
    grad.addColorStop(1, theme.bot);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, cw, ch);

    // 暖褐圆点矩阵
    ctx.fillStyle = theme.dot;
    const step = 26 * this.scale;
    const r = Math.max(1.4, 2.2 * this.scale);
    for (let y = (this.offsetY % step); y < ch; y += step) {
      for (let x = (this.offsetX % step); x < cw; x += step) {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 中央夕阳大圆盘 + 飘动薄云
    const sunX = this.offsetX + WORLD_WIDTH * 0.5 * this.scale;
    const sunY = this.offsetY + 620 * this.scale;
    const sunR = 175 * this.scale;
    ctx.fillStyle = theme.sun;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 249, 224, 0.55)';
    const c1 = Math.sin(this.bgTime * 0.4) * 18 * this.scale;
    this._roundRectFill(ctx, sunX - sunR * 1.15 + c1, sunY - sunR * 0.25, sunR * 0.9, 18 * this.scale, 9 * this.scale);
    this._roundRectFill(ctx, sunX + sunR * 0.35 - c1, sunY + sunR * 0.15, sunR * 0.85, 16 * this.scale, 8 * this.scale);

    // 左右珊瑚红椰子树剪影
    this._drawPalmTree(ctx, this.offsetX + 26 * this.scale, ch - 42 * this.scale, this.scale, 1, theme.palm);
    this._drawPalmTree(ctx, this.offsetX + (WORLD_WIDTH - 26) * this.scale, ch - 42 * this.scale, this.scale, -1, theme.palm);

    // 底部碧青色动态波浪海面
    const seaY = ch - Math.max(58, 92 * this.scale);
    ctx.beginPath();
    ctx.moveTo(0, ch);
    ctx.lineTo(0, seaY);
    for (let x = 0; x <= cw + 20; x += 24) {
      const wy = seaY + Math.sin(x * 0.025 + this.bgTime * 2.1) * 7 * this.scale;
      ctx.lineTo(x, wy);
    }
    ctx.lineTo(cw, ch);
    ctx.closePath();
    ctx.fillStyle = theme.sea;
    ctx.fill();

    // 白色浪花边
    ctx.beginPath();
    for (let x = 0; x <= cw + 20; x += 24) {
      const wy = seaY + Math.sin(x * 0.025 + this.bgTime * 2.1) * 7 * this.scale;
      if (x === 0) ctx.moveTo(x, wy);
      else ctx.lineTo(x, wy);
    }
    ctx.strokeStyle = '#EEF8F6';
    ctx.lineWidth = Math.max(4, 7 * this.scale);
    ctx.stroke();
  }

  _drawPalmTree(ctx, bx, by, s, dir, color) {
    ctx.save();
    ctx.translate(bx, by);
    ctx.scale(dir * s, s);
    ctx.fillStyle = color;
    // 树干
    ctx.beginPath();
    ctx.moveTo(-18, 20);
    ctx.quadraticCurveTo(6, -65, 28, -145);
    ctx.lineTo(44, -140);
    ctx.quadraticCurveTo(26, -60, 8, 20);
    ctx.closePath();
    ctx.fill();
    // 5 片舒展椰叶
    const angles = [-2.5, -1.9, -1.1, -0.35, 0.35];
    for (const a of angles) {
      ctx.save();
      ctx.translate(34, -142);
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(42, -26, 86, 10);
      ctx.quadraticCurveTo(42, -2, 0, 10);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    // 3 颗椰子
    ctx.strokeStyle = '#FCE196';
    ctx.lineWidth = 2;
    [[26, -132], [40, -132], [33, -121]].forEach(([cx, cy]) => {
      ctx.beginPath();
      ctx.arc(cx, cy, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });
    ctx.restore();
  }

  _drawSideWallGuides(ctx) {
    ctx.save();
    ctx.fillStyle = 'rgba(47, 208, 200, 0.25)';
    ctx.fillRect(0, 150, 8, 960);
    ctx.fillRect(WORLD_WIDTH - 8, 150, 8, 960);
    ctx.restore();
  }

  _drawMotionTrack(ctx, bx, by, dx, dy, isHoop) {
    ctx.save();
    const x1 = bx - dx;
    const y1 = by - dy;
    const x2 = bx + dx;
    const y2 = by + dy;
    ctx.strokeStyle = isHoop ? 'rgba(58, 31, 20, 0.34)' : 'rgba(58, 31, 20, 0.28)';
    ctx.lineWidth = isHoop ? 6 : 5;
    ctx.lineCap = 'round';
    ctx.setLineDash([10, 10]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = isHoop ? TEAL : CREAM;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    for (const [px, py] of [[x1, y1], [x2, y2]]) {
      ctx.beginPath();
      ctx.arc(px, py, isHoop ? 7 : 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  // ==================== 官方日落沙滩拼砖风格 ====================
  _drawBrickBlock(ctx, el) {
    ctx.save();
    ctx.translate(el.x, el.y);
    if (el.angle) ctx.rotate(el.angle);
    if (el.hitAnim > 0) {
      const k = 1 + el.hitAnim * 0.45;
      ctx.scale(k, 1 / k);
    }

    const hw = el.w * 0.5;
    const hh = el.h * 0.5;

    // 底部柔和阴影
    ctx.fillStyle = 'rgba(58, 31, 20, 0.16)';
    this._roundRectFill(ctx, -hw + 3, -hh + 6, el.w, el.h, 9);

    // 外层奶油白保护框（参考图标志性设计）
    ctx.fillStyle = CREAM;
    this._roundRectFill(ctx, -hw - 4, -hh - 4, el.w + 8, el.h + 8, 10);

    // 内部彩色方格拼砖
    const cell = 34;
    const cols = Math.max(1, Math.round(el.w / cell));
    const rows = Math.max(1, Math.round(el.h / cell));
    const cw = el.w / cols;
    const ch = el.h / rows;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        let fill = CORAL;
        if (r === 0) {
          fill = TEAL; // 顶排标志性青色高亮砖
        } else if (rows >= 3 && r === rows - 1) {
          fill = '#FFF3CC'; // 底排奶油砖
        } else if (el.style === 'tower' && (c === 0 && cols > 1)) {
          fill = '#FFF3CC';
        }
        ctx.fillStyle = fill;
        ctx.fillRect(-hw + c * cw, -hh + r * ch, cw, ch);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3.2;
        ctx.strokeRect(-hw + c * cw, -hh + r * ch, cw, ch);
      }
    }

    // 移动块轨道双向小标识
    if (el.type === 'moving_block') {
      ctx.fillStyle = CREAM;
      ctx.beginPath();
      ctx.arc(0, 0, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    // 外粗深咖描边
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    this._roundRectStroke(ctx, -hw, -hh, el.w, el.h, 5);
    ctx.restore();
  }

  _drawBouncyBlock(ctx, el) {
    ctx.save();
    ctx.translate(el.x, el.y);
    if (el.angle) ctx.rotate(el.angle);
    if (el.hitAnim > 0) {
      const k = 1 + Math.sin(el.hitAnim * 30) * 0.16;
      ctx.scale(k, k);
    }

    const hw = el.w * 0.5;
    const hh = el.h * 0.5;
    // 外层亮绿弹力框
    ctx.fillStyle = CREAM;
    this._roundRectFill(ctx, -hw - 4, -hh - 4, el.w + 8, el.h + 8, 10);

    const pulse = 0.5 + 0.5 * Math.sin(this.bgTime * 5);
    ctx.fillStyle = pulse > 0.5 ? '#35E88D' : '#26D6A2';
    this._roundRectFill(ctx, -hw, -hh, el.w, el.h, 6);

    // 内部弹力网格条纹
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-hw + 8, -hh + 7);
    ctx.lineTo(hw - 8, -hh + 7);
    ctx.stroke();

    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    this._roundRectStroke(ctx, -hw, -hh, el.w, el.h, 6);

    if (el.type === 'moving_block') {
      ctx.fillStyle = CREAM;
      ctx.beginPath();
      ctx.arc(0, 0, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawSpinner(ctx, el) {
    ctx.save();
    ctx.translate(el.x, el.y);
    ctx.rotate(el.angle);
    const hw = el.length * 0.5;
    const hh = el.thickness * 0.5;

    ctx.fillStyle = CORAL;
    this._roundRectFill(ctx, -hw, -hh, el.length, el.thickness, hh);
    ctx.fillStyle = TEAL;
    this._roundRectFill(ctx, -hw + 4, -hh + 3, el.length * 0.25, el.thickness - 6, hh * 0.6);
    ctx.fillStyle = TEAL;
    this._roundRectFill(ctx, hw - el.length * 0.25 - 4, -hh + 3, el.length * 0.25, el.thickness - 6, hh * 0.6);

    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    this._roundRectStroke(ctx, -hw, -hh, el.length, el.thickness, hh);

    // 中心轴承圆钉
    ctx.fillStyle = CREAM;
    ctx.beginPath();
    ctx.arc(0, 0, hh * 0.72, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  _drawBalloon(ctx, el) {
    ctx.save();
    const bob = Math.sin(this.bgTime * 2.4 + el.x * 0.02) * 3;
    ctx.translate(el.x, el.y + bob);
    if (el.hitAnim > 0) {
      const s = 1 + Math.sin(el.hitAnim * 35) * 0.14;
      ctx.scale(s, 2 - s);
    }

    // 吊绳与吊箱
    if (el.hasCrate) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, el.radius - 2);
      ctx.lineTo(0, el.radius + 16);
      ctx.stroke();

      const cy = el.radius + 36;
      ctx.fillStyle = '#E8B372';
      this._roundRectFill(ctx, -24, cy - 21, 48, 42, 6);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3.5;
      this._roundRectStroke(ctx, -24, cy - 21, 48, 42, 6);
      ctx.beginPath();
      ctx.moveTo(-22, cy - 7); ctx.lineTo(22, cy - 7);
      ctx.moveTo(-22, cy + 7); ctx.lineTo(22, cy + 7);
      ctx.stroke();
    }

    // 气球主体（永久气球偏金橘，易爆气球偏亮珊瑚红+裂缝纹理提示）
    const isFragile = el.hp < 50;
    const grad = ctx.createRadialGradient(-el.radius * 0.3, -el.radius * 0.35, 6, 0, 0, el.radius);
    if (isFragile) {
      grad.addColorStop(0, '#FFA366');
      grad.addColorStop(0.65, '#F25A38');
      grad.addColorStop(1, '#CC3A1B');
    } else {
      grad.addColorStop(0, '#FFE27A');
      grad.addColorStop(0.65, '#FF9636');
      grad.addColorStop(1, '#E06919');
    }

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, el.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.stroke();

    // 高光
    ctx.fillStyle = 'rgba(255,255,255,0.48)';
    ctx.beginPath();
    ctx.ellipse(-el.radius * 0.32, -el.radius * 0.34, el.radius * 0.24, el.radius * 0.13, -0.6, 0, Math.PI * 2);
    ctx.fill();

    // 多血量易碎气球护盾标识（hp >= 2 显示护盾数字，hp === 1 显示裂纹提示一击即破）
    if (isFragile) {
      if (el.hp >= 2) {
        ctx.fillStyle = CREAM;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 4, 15, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = INK;
        ctx.font = '900 18px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(el.hp), 0, 5);
      } else {
        ctx.strokeStyle = 'rgba(255,249,238,0.85)';
        ctx.lineWidth = 2.8;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-10, -6);
        ctx.lineTo(2, 2);
        ctx.lineTo(-4, 12);
        ctx.lineTo(10, 18);
        ctx.stroke();
      }
    }

    // 底部气嘴
    ctx.fillStyle = isFragile ? '#CC3A1B' : '#E06919';
    ctx.beginPath();
    ctx.moveTo(-7, el.radius - 1);
    ctx.lineTo(7, el.radius - 1);
    ctx.lineTo(4, el.radius + 9);
    ctx.lineTo(-4, el.radius + 9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  _drawSpike(ctx, el) {
    ctx.save();
    ctx.translate(el.x, el.y);
    const hw = el.w * 0.5;
    const hh = el.h * 0.5;
    ctx.fillStyle = '#FF4757';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;

    if (el.dir === 'up' || el.dir === 'down') {
      const count = Math.max(2, Math.round(el.w / 22));
      const sw = el.w / count;
      for (let i = 0; i < count; i++) {
        const sx = -hw + i * sw;
        ctx.beginPath();
        if (el.dir === 'up') {
          ctx.moveTo(sx, hh);
          ctx.lineTo(sx + sw * 0.5, -hh);
          ctx.lineTo(sx + sw, hh);
        } else {
          ctx.moveTo(sx, -hh);
          ctx.lineTo(sx + sw * 0.5, hh);
          ctx.lineTo(sx + sw, -hh);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    } else {
      // 四面星刺块
      const drawRow = (count, len, offset, rot) => {
        ctx.save();
        ctx.rotate(rot);
        const sw = len / count;
        for (let i = 0; i < count; i++) {
          const sx = -len * 0.5 + i * sw;
          ctx.beginPath();
          ctx.moveTo(sx, -offset);
          ctx.lineTo(sx + sw * 0.5, -offset - 16);
          ctx.lineTo(sx + sw, -offset);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      };
      drawRow(2, el.w - 18, hh - 10, 0);
      drawRow(2, el.w - 18, hh - 10, Math.PI);
      drawRow(4, el.h - 22, hw - 10, Math.PI * 0.5);
      drawRow(4, el.h - 22, hw - 10, -Math.PI * 0.5);
    }
    ctx.restore();
  }

  // 参考图标志性日落沙滩海星木柱
  _drawStarPole(ctx, el) {
    ctx.save();
    // 细长深棕木柱直插海面
    ctx.fillStyle = '#6B3820';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.5;
    ctx.fillRect(el.x - 6, el.y + 8, 12, WORLD_HEIGHT - el.y);
    ctx.strokeRect(el.x - 6, el.y + 8, 12, WORLD_HEIGHT - el.y);

    // 顶部青色八角星（被撞时弹性缩放）
    ctx.translate(el.x, el.y);
    if (el.hitAnim > 0) {
      const s = 1 + Math.sin(el.hitAnim * 32) * 0.25;
      ctx.scale(s, s);
    }
    ctx.rotate(Math.sin(this.bgTime * 1.6 + el.x * 0.01) * 0.08);
    this._drawStarShape(ctx, 0, 0, 8, 28, 15, '#35E5DC', INK, 3.8);
    ctx.restore();
  }

  _drawWind(ctx, el) {
    ctx.save();
    ctx.translate(el.x, el.y);
    const hw = el.w * 0.5;
    const hh = el.h * 0.5;
    ctx.fillStyle = 'rgba(47, 208, 200, 0.14)';
    this._roundRectFill(ctx, -hw, -hh, el.w, el.h, 16);

    // 箭头跟随实际风向，横风和上升气流使用同一种标记。
    ctx.strokeStyle = 'rgba(255, 102, 148, 0.72)';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const spacing = 46;
    const angle = Math.atan2(el.fy || 0, el.fx || 0);
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const reach = Math.abs(dx) * hw + Math.abs(dy) * hh - 14;
    const offset = (this.bgTime * 110) % spacing;
    for (let n = -reach + offset; n < reach; n += spacing) {
      ctx.save();
      ctx.translate(dx * n, dy * n);
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(-9, -16);
      ctx.lineTo(8, 0);
      ctx.lineTo(-9, 16);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  _drawMagnet(ctx, el) {
    ctx.save();
    ctx.translate(el.x, el.y);
    // 引力扩散波纹
    for (let i = 0; i < 3; i++) {
      const p = ((this.bgTime * 0.9 + i / 3) % 1);
      const r = el.radius * (1 - p);
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.42 * p})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(12, r), 0, Math.PI * 2);
      ctx.stroke();
    }

    // U 型卡通磁铁
    ctx.lineWidth = 4;
    ctx.strokeStyle = INK;
    ctx.fillStyle = '#FF5252';
    ctx.beginPath();
    ctx.arc(0, 4, 30, 0, Math.PI, false);
    ctx.lineTo(-30, -24);
    ctx.lineTo(-14, -24);
    ctx.lineTo(-14, 4);
    ctx.arc(0, 4, 14, Math.PI, 0, true);
    ctx.lineTo(14, -24);
    ctx.lineTo(30, -24);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 银白磁极帽
    ctx.fillStyle = CREAM;
    ctx.fillRect(-30, -26, 16, 13);
    ctx.strokeRect(-30, -26, 16, 13);
    ctx.fillRect(14, -26, 16, 13);
    ctx.strokeRect(14, -26, 16, 13);
    ctx.restore();
  }

  _drawSpring(ctx, el) {
    ctx.save();
    ctx.translate(el.x, el.y);
    ctx.rotate(el.angle);
    const halfW = el.w / 2;
    const halfH = el.h / 2;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.fillStyle = '#AE5543';
    this._roundRectFill(ctx, -halfW, -halfH, el.w, el.h, 5);
    this._roundRectStroke(ctx, -halfW, -halfH, el.w, el.h, 5);
    ctx.fillStyle = el.hitAnim > 0.11 ? '#FFF6B5' : '#FFD45A';
    this._roundRectFill(ctx, -halfW + 1, -halfH, el.w - 2, 8, 4);
    this._roundRectStroke(ctx, -halfW + 1, -halfH, el.w - 2, 8, 4);
    ctx.strokeStyle = CREAM;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const x of [-el.w * 0.28, 0, el.w * 0.28]) {
      ctx.moveTo(x - 7, -halfH - 5);
      ctx.lineTo(x, -halfH - 12);
      ctx.lineTo(x + 7, -halfH - 5);
    }
    ctx.stroke();
    ctx.restore();
  }

  // ==================== 官方篮筐（青框+白交叉网+上方深咖倒三角） ====================
  _drawHoopBack(ctx, hoop) {
    ctx.save();
    ctx.translate(hoop.x, hoop.y);
    // 上方上下跳动的深咖倒三角指示箭头
    const arrowBob = Math.sin(this.bgTime * 5.2) * 5;
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.moveTo(-14, -44 + arrowBob);
    ctx.lineTo(14, -44 + arrowBob);
    ctx.lineTo(0, -26 + arrowBob);
    ctx.closePath();
    ctx.fill();

    // 篮筐后半弧
    const hw = hoop.width * 0.5;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 13;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-hw, 0);
    ctx.lineTo(hw, 0);
    ctx.stroke();

    ctx.strokeStyle = '#24B3AC';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(-hw, 0);
    ctx.lineTo(hw, 0);
    ctx.stroke();
    ctx.restore();
  }

  _drawHoopFront(ctx, hoop) {
    ctx.save();
    ctx.translate(hoop.x, hoop.y);
    const hw = hoop.width * 0.5;
    const swish = hoop.swishTimer > 0 ? Math.sin(hoop.swishTimer * 24) * 14 * hoop.swishTimer : 0;
    const netH = 66 + Math.abs(swish) * 0.5;
    const botW = hw * 0.62 + Math.abs(swish) * 0.45;

    // 白色交叉粗描边篮网（先画深咖底描边再画白线，还原官方厚涂感）
    const drawNet = (strokeStyle, lineWidth) => {
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = lineWidth;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      // 两侧斜边
      ctx.beginPath();
      ctx.moveTo(-hw + 6, 4);
      ctx.quadraticCurveTo(-hw * 0.78 - swish * 0.4, netH * 0.55, -botW, netH);
      ctx.moveTo(hw - 6, 4);
      ctx.quadraticCurveTo(hw * 0.78 + swish * 0.4, netH * 0.55, botW, netH);
      // 经典 W 交叉网纹
      const cols = 4;
      for (let i = 0; i < cols; i++) {
        const tx1 = -hw + 8 + ((hw * 2 - 16) * i) / cols;
        const tx2 = -hw + 8 + ((hw * 2 - 16) * (i + 1)) / cols;
        const bx1 = -botW + ((botW * 2) * i) / cols;
        const bx2 = -botW + ((botW * 2) * (i + 1)) / cols;
        ctx.moveTo(tx1, 6);
        ctx.lineTo(bx2, netH);
        ctx.moveTo(tx2, 6);
        ctx.lineTo(bx1, netH);
      }
      ctx.stroke();
    };

    drawNet(INK, 9.5);
    drawNet(CREAM, 4.2);

    // 篮筐前框（青碧胶囊粗描边 + 白色左上高光）
    ctx.fillStyle = '#38E5DC';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    this._roundRectFill(ctx, -hw - 7, -8, hoop.width + 14, 16, 8);
    this._roundRectStroke(ctx, -hw - 7, -8, hoop.width + 14, 16, 8);

    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    this._roundRectFill(ctx, -hw + 4, -5, hoop.width * 0.32, 4, 2);
    ctx.restore();
  }

  // ==================== 官方 6 帧压扁独眼章鱼角色 ====================
  _drawCharacter(ctx, p, isYou) {
    ctx.save();
    ctx.translate(p.x, p.y);

    // 脚底接触椭圆阴影
    ctx.fillStyle = 'rgba(58, 31, 20, 0.22)';
    ctx.beginPath();
    ctx.ellipse(0, -2, 38 + p.charge * 12, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    // 根据蓄力值 0..1 映射到官方 6 帧压扁序列 (frame 0..5)
    let frame = 0;
    if (p.charging) {
      frame = Math.min(5, Math.floor(p.charge * 5.99));
    }

    // 发射回弹拉伸 + 进球激动跳起
    let scaleX = 1;
    let scaleY = 1;
    let jumpY = 0;
    if (p.stretchAnim > 0) {
      const k = Math.sin((p.stretchAnim / 0.22) * Math.PI);
      scaleX = 1 - k * 0.16;
      scaleY = 1 + k * 0.22;
      jumpY = -k * 10;
    }
    if (this.goalAnimTimer > 0 && this.goalWinner === p.side) {
      jumpY = -Math.abs(Math.sin(this.goalAnimTimer * 12)) * 28;
    }

    const shootAngle = getLaunchAngle(p.side, p.charge);
    const facing = p.side === 'p1' ? 1 : -1;
    ctx.translate(0, jumpY);
    ctx.scale(facing * scaleX, scaleY);

    const sprite = p.side === 'p1' ? this.sprites.octoP1 : this.sprites.octoP2;
    const drawSize = 112;
    if (sprite) {
      const fw = sprite.width / 6;
      const fh = sprite.height;
      ctx.drawImage(
        sprite,
        frame * fw, 0, fw, fh,
        -drawSize * 0.5, -drawSize + 8, drawSize, drawSize
      );
    } else {
      // 兜底矢量角色
      ctx.fillStyle = p.side === 'p1' ? '#FF5C8D' : '#9B5CFF';
      ctx.beginPath();
      ctx.arc(0, -36, 36, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 4;
      ctx.stroke();
    }
    ctx.restore();

    // 角色上方简洁标识（P1/P2 或 YOU）+ 蓄力时的弧形力度光环
    ctx.save();
    ctx.translate(p.x, p.y - 122);
    const label = isYou ? 'YOU' : p.side.toUpperCase();
    ctx.font = '900 18px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 5;
    ctx.strokeStyle = INK;
    ctx.strokeText(label, 0, 0);
    ctx.fillStyle = isYou ? '#FFDA47' : CREAM;
    ctx.fillText(label, 0, 0);
    ctx.restore();

    // 首次出手前和蓄力期间标出方向。
    if (p.ball.state === 'ready' && (p.charging || p.shotsCount === 0)) {
      const len = 66;
      const sx = p.ball.x;
      const sy = p.ball.y;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(-shootAngle);
      ctx.strokeStyle = p.charge > 0.82 ? CORAL : TEAL;
      ctx.lineWidth = 5;
      ctx.setLineDash([7, 7]);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(27, 0);
      ctx.lineTo(len, 0);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(len - 9, -7);
      ctx.lineTo(len, 0);
      ctx.lineTo(len - 9, 7);
      ctx.stroke();
      ctx.restore();
    }
  }

  // ==================== 官方高清透明篮球 + 动态发光拖尾 ====================
  _drawBall(ctx, p) {
    const b = p.ball;
    if (b.state === 'respawning') return;

    // 飞行动态拖尾（还原官方蓝色/绿色叠影光尾）
    if (b.state === 'flying' && b.trail.length > 1) {
      const trailColor = p.side === 'p1' ? '59, 158, 255' : '46, 224, 122';
      for (let i = 0; i < b.trail.length; i++) {
        const t = i / b.trail.length;
        const pt = b.trail[i];
        ctx.fillStyle = `rgba(${trailColor}, ${t * 0.38})`;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, BALL_RADIUS * (0.42 + t * 0.52), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.save();
    ctx.translate(b.x, b.y);
    // 蓄力满格轻微抖动
    if (p.charging && p.charge > 0.78) {
      ctx.translate((Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4);
    }
    ctx.rotate(b.angle);

    const sprite = p.side === 'p1' ? this.sprites.ballP1 : this.sprites.ballP2;
    const d = BALL_RADIUS * 2.08;
    if (sprite) {
      ctx.drawImage(sprite, -d * 0.5, -d * 0.5, d, d);
    } else {
      ctx.fillStyle = p.side === 'p1' ? '#3B9EFF' : '#2EE07A';
      ctx.beginPath();
      ctx.arc(0, 0, BALL_RADIUS, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 4;
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawParticles(ctx) {
    for (const pt of this.particles) {
      const alpha = Math.max(0, pt.life / pt.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(pt.x, pt.y);
      if (pt.rot) ctx.rotate(pt.rot);
      ctx.fillStyle = pt.color;
      if (pt.kind === 'dot') {
        ctx.beginPath();
        ctx.arc(0, 0, pt.size, 0, Math.PI * 2);
        ctx.fill();
      } else if (pt.kind === 'confetti') {
        ctx.fillRect(-pt.size * 0.6, -pt.size * 0.35, pt.size * 1.2, pt.size * 0.7);
      } else {
        ctx.fillRect(-pt.size * 0.5, -pt.size * 0.5, pt.size, pt.size);
      }
      ctx.restore();
    }
  }

  // 100% 复刻 `单关通关·进球庆祝帧.png`：三颗青星冲天 + 巨大「进了！」粗描边橘字
  _drawGoalCelebration(ctx) {
    const t = 1 - this.goalAnimTimer / 1.6;
    const pop = t < 0.18 ? (t / 0.18) * 1.15 : 1 + Math.sin(t * 14) * 0.03;

    // 篮筐冲出三颗青色星星烟花
    const starOffsets = [
      { dx: -68, dy: -165, r: 22 },
      { dx: 0, dy: -225, r: 32 },
      { dx: 68, dy: -165, r: 22 }
    ];
    const rise = Math.min(1, t * 2.8);
    for (const st of starOffsets) {
      const sx = this.goalPos.x + st.dx * rise;
      const sy = this.goalPos.y + st.dy * rise;
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 229, 220, 0.75)';
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(this.goalPos.x + st.dx * 0.2, this.goalPos.y - 12);
      ctx.lineTo(sx, sy);
      ctx.stroke();
      this._drawStarShape(ctx, sx, sy, 5, st.r, st.r * 0.48, '#38E5DC', INK, 4);
      ctx.restore();
    }

    // 巨大粗描边艺术字「进了！」
    ctx.save();
    ctx.translate(WORLD_WIDTH * 0.5, 430);
    ctx.rotate(-0.06);
    ctx.scale(pop, pop);
    ctx.font = '900 112px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // 深咖厚投影
    ctx.lineJoin = 'round';
    ctx.lineWidth = 26;
    ctx.strokeStyle = INK;
    ctx.strokeText('进了！', 0, 8);
    // 奶油中描边
    ctx.lineWidth = 15;
    ctx.strokeStyle = CREAM;
    ctx.strokeText('进了！', 0, 0);
    // 珊瑚橘填充
    ctx.fillStyle = CORAL;
    ctx.fillText('进了！', 0, 0);
    ctx.restore();
  }

  _drawStarShape(ctx, cx, cy, spikes, outerR, innerR, fill, stroke, lineWidth) {
    let rot = (Math.PI / 2) * 3;
    const step = Math.PI / spikes;
    ctx.beginPath();
    ctx.moveTo(cx, cy - outerR);
    for (let i = 0; i < spikes; i++) {
      ctx.lineTo(cx + Math.cos(rot) * outerR, cy + Math.sin(rot) * outerR);
      rot += step;
      ctx.lineTo(cx + Math.cos(rot) * innerR, cy + Math.sin(rot) * innerR);
      rot += step;
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
  }

  _roundRectFill(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
  }

  _roundRectStroke(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.stroke();
  }
}
