// WhackGameSDK 双人抢 5 球实时对战接入层
// 核心机制：
// 1. 接入 WhackGameSDK 社群 PK（大厅报名/开局广播/3-2-1倒计时/成绩上报/双人结算）
// 2. 通过 SDK 的 WIM 聊天室通道（context.send / onMessage）实现「操作指令 + 低频纠偏」实时状态同步：
//    - 双方以 chatRoomId 为共同种子洗牌，确保 20 关顺序完全一致
//    - 1 号位（左/房主）= P1 粉章鱼（权威物理裁定端），2 号位（右）= P2 紫章鱼（本地 60Hz 预测 + 低频纠偏）
//    - 谁先进球谁得 1 分，双方同时弹出得分面板，固定 3 秒后一起切入下一关
//    - 率先达到 5 球获胜，双方各自按实际进球数（进几球=几分）调用 context.finish 上报 SDK 进入结算页
//    - 局内对手断线超 15 秒，按断线瞬间各自实际进球数上报 SDK
// 3. 本地联调支持：
//    - 双窗口真联调：?sdk_mock=1&slot=0 与 ?sdk_mock=1&slot=1（BroadcastChannel 模拟 WIM 聊天室）
//    - 单窗口快速试玩：?sdk_mock=1（内置陪练对手，且可按 L 键手动帮 P2 发球）
//    - 结算页预览：?settlement=waiting | finished | closed

import { FIXED_DT, MIN_INPUT_CHARGE, TARGET_WINS, TOTAL_LEVELS } from '../../shared/constants.js';
import { generateSeededLevelQueue, getLevelById } from '../../shared/levels.js';
import { PhysicsWorld } from '../../shared/physics.js';
import { GameRenderer } from './renderer.js';
import { audio } from './audio.js';
import {
  createGameSdkFromConfig,
  createAppBridge,
  RESULT_RULE_CODES
} from '../vendor/whack-game-sdk/index.js';

export const PK_SYNC_CONFIG = {
  targetWins: TARGET_WINS,        // 先赢 5 球获胜
  syncIntervalMs: 220,            // 低频纠偏间隔（约 4.5Hz，仅球飞行/状态变化时发）
  eventSyncMinGapMs: 80,          // 关键碰撞事件（互撞/破气球/弹簧）即时纠偏最小间隔
  localLaunchGraceMs: 380,        // P2 本地预测发射后防旧快照回拉保护窗口
  goalCelebrateMs: 1050,          // 进球烟花停顿后再弹出得分面板
  roundBreakMs: 3000,             // 得分面板固定展示时长，随后一起切下一关
  matchOverSubmitDelayMs: 1250,   // 5 球夺冠后短暂展示终局提示再提交 SDK 结算
  heartbeatIntervalMs: 3000,      // WIM 局内心跳间隔
  peerWarnMs: 8000,               // 8 秒无对手消息提示网络波动
  peerTimeoutMs: 15000            // 15 秒无对手消息判定断线，按当前实际进球数上报
};

/**
 * 按 SDK 房间 result_rules 构造提交的 scores 数组（SCORE：进几球就是几分）
 */
function buildSubmissionScores(resultRules, myGoals, elapsedMs = 0) {
  const safeGoals = Math.max(0, Math.round(myGoals || 0));
  const rules = Array.isArray(resultRules) && resultRules.length > 0
    ? resultRules
    : [{ rule_code: RESULT_RULE_CODES.SCORE }];

  const seen = new Set();
  const scores = [];
  for (const rule of rules) {
    const code = rule?.rule_code;
    if (!code || seen.has(code)) continue;
    seen.add(code);

    if (code === RESULT_RULE_CODES.TIME) {
      scores.push({ type: code, score: Math.max(0, Math.round(elapsedMs)) });
    } else if (code === RESULT_RULE_CODES.DISTANCE) {
      scores.push({ type: code, score: safeGoals * 100 });
    } else {
      scores.push({ type: code, score: safeGoals });
    }
  }
  return scores;
}

/**
 * 从 SDK 上下文推断当前玩家阵营（'p1' 左侧 / 'p2' 右侧）与双方显示信息
 */
function resolveMatchIdentity(payload, sdk) {
  const players = Array.isArray(payload?.players) ? payload.players : [null, null];
  let localSlot = payload?.localSlot;

  if (localSlot !== 0 && localSlot !== 1) {
    const myId = sdk?.getAppUser?.()?.id;
    const roomPlayers = payload?.roomInfo?.players;
    if (myId && Array.isArray(roomPlayers)) {
      const hit = roomPlayers.find((item) => String(item?.user?.user_id ?? '') === String(myId));
      if (hit && (hit.index === 1 || hit.index === 2)) {
        localSlot = hit.index - 1;
      }
    }
  }
  if (localSlot !== 0 && localSlot !== 1) {
    localSlot = 0;
  }

  const mySide = localSlot === 1 ? 'p2' : 'p1';
  const peerSide = mySide === 'p1' ? 'p2' : 'p1';

  const pickMeta = (slotIndex, fallbackName) => {
    const p = players[slotIndex];
    const roomP = payload?.roomInfo?.players?.find((item) => item?.index === slotIndex + 1)?.user;
    return {
      id: p?.id || (roomP?.user_id != null ? String(roomP.user_id) : ''),
      name: p?.name || roomP?.nick_name || roomP?.nickname || fallbackName,
      avatarUrl: p?.avatarUrl || roomP?.head_img || roomP?.avatar || ''
    };
  };

  return {
    localSlot,
    mySide,
    peerSide,
    isHost: mySide === 'p1',
    p1Meta: pickMeta(0, 'P1'),
    p2Meta: pickMeta(1, 'P2')
  };
}

/**
 * 双人抢 5 球实时对战舞台（挂载在 WhackGameSDK 提供的 container 内）
 */
class WhackDuelFirstToFiveStage {
  constructor(container, context, { sdk, soloBot = false, previewLevel = null }) {
    this.container = container;
    this.context = context;
    this.sdk = sdk;
    this.soloBot = soloBot;

    const identity = resolveMatchIdentity(context.payload, sdk);
    this.localSlot = identity.localSlot;
    this.mySide = identity.mySide;
    this.peerSide = identity.peerSide;
    this.isHost = identity.isHost;
    this.p1Meta = identity.p1Meta;
    this.p2Meta = identity.p2Meta;

    // 双方以 chatRoomId（房间 ID）作为共同种子抽取完全一致的 20 关序列
    const seed = context.payload?.chatRoomId || context.roundId || 'angry-octo-room';
    this.levelQueue = generateSeededLevelQueue(seed, true);
    if (previewLevel !== null) {
      this.levelQueue = [previewLevel, ...this.levelQueue.filter((id) => id !== previewLevel)];
    }

    this.roundIndex = 0;
    this.scores = { p1: 0, p2: 0 };
    this.roundLocked = false;
    this.lastEndedRound = -1;
    this.matchOver = false;
    this.submitted = false;
    this.running = false;
    this.startedAt = 0;

    this.world = new PhysicsWorld(this.levelQueue[0]);
    this.rafId = null;
    this.lastFrameTime = 0;
    this.accumulator = 0;

    // 同步与心跳计时
    this.lastSyncSentAt = 0;
    this.lastLocalShootAt = 0;
    this.lastPeerSeenAt = 0;
    this.heartbeatTimer = null;
    this.peerCheckTimer = null;
    this.celebrateTimer = null;
    this.nextRoundTimer = null;
    this.countdownTickTimer = null;
    this.submitTimer = null;
    this.botTimer = null;

    this.activePointers = new Set();
    this.cleanupFns = [];

    this._mountDom();
    this.renderer = new GameRenderer(this.els.canvas);
  }

  _mountDom() {
    this.container.replaceChildren();
    const isP1 = this.mySide === 'p1';
    const p1Label = isP1 ? `你 · ${this.p1Meta.name}` : this.p1Meta.name;
    const p2Label = !isP1 ? `你 · ${this.p2Meta.name}` : this.p2Meta.name;

    const stage = document.createElement('div');
    stage.className = 'whack-pk-stage';
    stage.innerHTML = `
      <div class="whack-pk-viewport">
        <canvas class="whack-pk-canvas"></canvas>

        <!-- 顶部抢 5 球双人 HUD（沿用原版在线匹配风格） -->
        <div class="whack-duel-hud">
          <div class="hud-row">
            <div class="hud-player-box p1">
              <div class="avatar-ring hud-avatar">
                <div class="avatar-ring-inner">
                  <img data-pk-avatar="p1" src="./assets/octo_p1_idle.png" alt="P1" />
                </div>
              </div>
              <div class="hud-score-col">
                <div class="hud-name-tag ${isP1 ? 'you' : ''}" data-pk-name="p1"></div>
                <div class="trophy-strip" data-pk-cups="p1">
                  <span class="trophy-dot"></span><span class="trophy-dot"></span><span class="trophy-dot"></span><span class="trophy-dot"></span><span class="trophy-dot"></span>
                </div>
              </div>
            </div>

            <div class="hud-center-info">
              <div class="level-pill" data-pk-level>第 1 局</div>
              <div class="whack-pk-target-pill">先赢 ${PK_SYNC_CONFIG.targetWins} 球获胜</div>
            </div>

            <div class="hud-player-box p2">
              <div class="avatar-ring p2 hud-avatar">
                <div class="avatar-ring-inner">
                  <img data-pk-avatar="p2" src="./assets/octo_p2_idle.png" alt="P2" />
                </div>
              </div>
              <div class="hud-score-col">
                <div class="hud-name-tag ${!isP1 ? 'you' : ''}" data-pk-name="p2"></div>
                <div class="trophy-strip" data-pk-cups="p2">
                  <span class="trophy-dot"></span><span class="trophy-dot"></span><span class="trophy-dot"></span><span class="trophy-dot"></span><span class="trophy-dot"></span>
                </div>
              </div>
            </div>
          </div>
          <div class="whack-pk-level-hint" data-pk-level-hint></div>

          <div class="whack-duel-subbar">
            <div class="whack-pk-peer-banner" data-pk-peer-banner hidden></div>
            <button type="button" class="icon-btn whack-pk-sound-btn" data-pk-sound aria-label="音效">
              <svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02z"/></svg>
            </button>
          </div>
        </div>

        <!-- 底部己方单键蓄力触控条 -->
        <div class="whack-pk-controls">
          <div class="shoot-pad ${this.mySide} whack-pk-pad" data-pk-pad>
            <div class="pad-header">
              <span class="pad-badge">按得越久，投得越高</span>
              <span class="pad-hint">长按屏幕 / 空格键</span>
            </div>
            <div class="charge-bar">
              <div class="charge-fill" data-pk-charge-fill></div>
              <div class="charge-ticks"><i></i><i></i><i></i></div>
              <span class="charge-max-tag" data-pk-charge-max>MAX</span>
            </div>
          </div>
        </div>

        <!-- 单小局同步得分面板（双方同时弹出，固定时间后自动一起进下一关） -->
        <div class="overlay whack-pk-round-overlay" data-pk-round-overlay>
          <div class="octo-card">
            <div class="card-peeker">
              <img class="card-peeker-ball" data-rr-ball src="./assets/ball_p1.png" alt="ball" />
              <img data-rr-octo src="./assets/octo_p1_idle.png" alt="winner" />
            </div>
            <div class="card-title-big" data-rr-title>本局得分！</div>
            <div class="card-subtitle" data-rr-subtitle>第 1 局</div>
            <div class="match-scoreboard">
              <div class="score-row">
                <span class="score-row-label" style="color:var(--pink);">P1</span>
                <div class="score-cups" data-rr-cups="p1"></div>
              </div>
              <div class="score-row">
                <span class="score-row-label" style="color:var(--purple);">P2</span>
                <div class="score-cups" data-rr-cups="p2"></div>
              </div>
            </div>
            <div class="stat-pills">
              <div class="stat-pill" data-rr-shots>🏀 投掷 1</div>
              <div class="stat-pill" data-rr-time>⏱ 用时 0.0s</div>
            </div>
            <div class="whack-pk-next-pill" data-rr-countdown>3 秒后同步进入下一关...</div>
          </div>
        </div>

        <!-- 终局过渡横幅（抢满 5 球后展示 1.2s 自动跳转 SDK 结算页） -->
        <div class="overlay whack-pk-finish-overlay" data-pk-finish-overlay>
          <div class="octo-card">
            <div class="card-peeker">
              <img data-fin-octo src="./assets/octo_p1_idle.png" alt="champion" />
            </div>
            <div class="card-title-big" data-fin-title>你获胜了！</div>
            <div class="card-subtitle" data-fin-score>最终比分 5 : 2</div>
            <div class="whack-pk-next-pill" data-fin-status>正在上报成绩进入结算...</div>
          </div>
        </div>
      </div>
    `;
    this.container.append(stage);

    this.els = {
      stage,
      canvas: stage.querySelector('.whack-pk-canvas'),
      p1Name: stage.querySelector('[data-pk-name="p1"]'),
      p2Name: stage.querySelector('[data-pk-name="p2"]'),
      p1Avatar: stage.querySelector('[data-pk-avatar="p1"]'),
      p2Avatar: stage.querySelector('[data-pk-avatar="p2"]'),
      p1Cups: stage.querySelector('[data-pk-cups="p1"]'),
      p2Cups: stage.querySelector('[data-pk-cups="p2"]'),
      level: stage.querySelector('[data-pk-level]'),
      levelHint: stage.querySelector('[data-pk-level-hint]'),
      peerBanner: stage.querySelector('[data-pk-peer-banner]'),
      soundBtn: stage.querySelector('[data-pk-sound]'),
      pad: stage.querySelector('[data-pk-pad]'),
      chargeFill: stage.querySelector('[data-pk-charge-fill]'),
      chargeMax: stage.querySelector('[data-pk-charge-max]'),
      roundOverlay: stage.querySelector('[data-pk-round-overlay]'),
      rrBall: stage.querySelector('[data-rr-ball]'),
      rrOcto: stage.querySelector('[data-rr-octo]'),
      rrTitle: stage.querySelector('[data-rr-title]'),
      rrSubtitle: stage.querySelector('[data-rr-subtitle]'),
      rrCupsP1: stage.querySelector('[data-rr-cups="p1"]'),
      rrCupsP2: stage.querySelector('[data-rr-cups="p2"]'),
      rrShots: stage.querySelector('[data-rr-shots]'),
      rrTime: stage.querySelector('[data-rr-time]'),
      rrCountdown: stage.querySelector('[data-rr-countdown]'),
      finishOverlay: stage.querySelector('[data-pk-finish-overlay]'),
      finOcto: stage.querySelector('[data-fin-octo]'),
      finTitle: stage.querySelector('[data-fin-title]'),
      finScore: stage.querySelector('[data-fin-score]'),
      finStatus: stage.querySelector('[data-fin-status]')
    };

    this.els.p1Name.textContent = p1Label;
    this.els.p2Name.textContent = p2Label;
    this._applyAvatar(this.els.p1Avatar, this.p1Meta.avatarUrl, './assets/octo_p1_idle.png');
    this._applyAvatar(this.els.p2Avatar, this.p2Meta.avatarUrl, './assets/octo_p2_idle.png');
    this.els.soundBtn.classList.toggle('muted', !audio.enabled);
  }

  _applyAvatar(imgEl, url, fallback) {
    if (!url) {
      imgEl.src = fallback;
      return;
    }
    imgEl.onerror = () => {
      imgEl.onerror = null;
      imgEl.src = fallback;
    };
    imgEl.src = url;
  }

  async prepare(signal) {
    await this.renderer.loadAssets();
    if (signal?.aborted) return;

    this._loadRound(0, this.levelQueue[0]);
    this.renderer.resize();
    this.renderer.render(this.world, 0, { mySide: this.mySide });

    const onResize = () => {
      this.renderer.resize();
      if (!this.running) {
        this.renderer.render(this.world, 0, { mySide: this.mySide });
      }
    };
    window.addEventListener('resize', onResize);
    this.cleanupFns.push(() => window.removeEventListener('resize', onResize));
  }

  _loadRound(roundIndex, levelId) {
    clearTimeout(this.celebrateTimer);
    clearTimeout(this.nextRoundTimer);
    clearInterval(this.countdownTickTimer);

    this.roundIndex = roundIndex;
    const resolvedId = levelId ?? this.levelQueue[roundIndex % this.levelQueue.length];
    this.world.loadLevel(resolvedId);
    this.renderer.clearEffects();
    this.roundLocked = false;
    this.activePointers.clear();
    this.els.pad.classList.remove('active');
    this.els.roundOverlay.classList.remove('active');

    const lvl = getLevelById(resolvedId);
    this.els.level.textContent = `第 ${roundIndex + 1} 局 · ${lvl.name}`;
    this.els.levelHint.textContent = lvl.subtitle;
    this._updateScoreHud();
  }

  _updateScoreHud() {
    const paint = (el, count, isP2) => {
      const dots = el.children;
      for (let i = 0; i < dots.length; i++) {
        dots[i].classList.toggle('won', i < count);
        dots[i].classList.toggle('p2-dot', isP2);
      }
    };
    paint(this.els.p1Cups, this.scores.p1, false);
    paint(this.els.p2Cups, this.scores.p2, true);
  }

  _updateChargeBarHud() {
    const p = this.world.players[this.mySide];
    const pct = Math.round((p.charging ? p.charge : 0) * 100);
    this.els.chargeFill.style.width = `${pct}%`;
    this.els.chargeMax.classList.toggle('show', pct >= 96);
    this.els.pad.classList.toggle('disabled', this.roundLocked || p.ball.state !== 'ready');
  }

  _safeSend(type, data = {}) {
    if (!this.sendCallback || this.submitted) return;
    try {
      this.sendCallback(type, { f: this.mySide, ...data });
    } catch {
      // WIM 短暂波动时不中断本地物理循环，由心跳与后续纠偏自动恢复
    }
  }

  beginPlay({ payload, finish, send }) {
    if (this.submitted) return;
    this.playPayload = payload;
    this.finishCallback = finish;
    this.sendCallback = send;
    this.running = true;
    this.startedAt = performance.now();
    this.lastPeerSeenAt = this.startedAt;
    this.lastSyncSentAt = 0;

    this._bindInputs();
    this.renderer.resize();
    this._updateScoreHud();

    // 双方开局立刻发一次心跳握手表态
    this._safeSend('ao:ping', { r: this.roundIndex, sc: this.scores });

    this.heartbeatTimer = setInterval(() => {
      if (!this.running || this.submitted) return;
      this._safeSend('ao:ping', { r: this.roundIndex, sc: this.scores });
    }, PK_SYNC_CONFIG.heartbeatIntervalMs);

    if (!this.soloBot) {
      this.peerCheckTimer = setInterval(() => this._checkPeerHealth(), 1000);
    } else {
      this._startSoloPracticeBot();
    }

    this.lastFrameTime = performance.now();
    this.accumulator = 0;

    const frame = (now) => {
      if (!this.running || this.submitted) return;
      this.rafId = requestAnimationFrame(frame);

      const rawDt = Math.min(0.05, Math.max(0, (now - this.lastFrameTime) / 1000));
      this.lastFrameTime = now;

      if (!this.roundLocked) {
        this.accumulator += rawDt;
        while (this.accumulator >= FIXED_DT) {
          // 仅 P1（权威房主端）做进球裁定，P2 本地流畅运行 60Hz 物理碰撞与预测
          this.world.step(FIXED_DT, { detectGoals: this.isHost });
          const evs = this.world.consumeEvents();
          this._processEvents(evs, now);
          this.accumulator -= FIXED_DT;
          if (this.roundLocked) break;
        }

        // P1 低频纠偏快照（仅球处于飞行或重生时按 ~4.5Hz 发送，静止零开销）
        if (this.isHost && !this.soloBot) {
          const p1s = this.world.players.p1.ball.state;
          const p2s = this.world.players.p2.ball.state;
          const active = p1s !== 'ready' || p2s !== 'ready';
          if (active && now - this.lastSyncSentAt >= PK_SYNC_CONFIG.syncIntervalMs) {
            this._broadcastSync(now);
          }
        }
      }

      this._updateChargeBarHud();
      this.renderer.render(this.world, rawDt, { mySide: this.mySide });
    };

    this.rafId = requestAnimationFrame(frame);
  }

  _broadcastSync(now = performance.now()) {
    if (!this.isHost || this.submitted) return;
    this.lastSyncSentAt = now;
    this._safeSend('ao:sync', {
      r: this.roundIndex,
      sc: this.scores,
      s: this.world.getSnapshot()
    });
  }

  _bindInputs() {
    const press = (pointerId = null) => {
      if (!this.running || this.roundLocked || this.submitted) return;
      audio.unlock();
      if (pointerId !== null) this.activePointers.add(pointerId);
      if (this.world.startCharge(this.mySide)) {
        audio.startCharge(this.mySide);
        this.els.pad.classList.add('active');
        this._safeSend('ao:charge', { r: this.roundIndex });
      }
    };

    const release = () => {
      if (!this.running || this.submitted) return;
      audio.stopCharge(this.mySide);
      this.els.pad.classList.remove('active');
      const p = this.world.players[this.mySide];
      if (!p.charging) return;
      const finalCharge = Math.max(MIN_INPUT_CHARGE, Math.min(1, p.charge));
      if (this.world.releaseShoot(this.mySide, finalCharge)) {
        audio.playShoot(finalCharge);
        this.lastLocalShootAt = performance.now();
        this._safeSend('ao:shoot', {
          r: this.roundIndex,
          c: Number(finalCharge.toFixed(3))
        });
        if (this.isHost && !this.soloBot) {
          this._broadcastSync(this.lastLocalShootAt);
        }
      }
    };

    const onPadDown = (e) => {
      e.preventDefault();
      press(e.pointerId);
    };
    const onCanvasDown = (e) => {
      e.preventDefault();
      press(e.pointerId);
    };
    const onPointerUp = (e) => {
      if (this.activePointers.has(e.pointerId)) {
        this.activePointers.delete(e.pointerId);
        release();
      }
    };
    const onKeyDown = (e) => {
      if (e.repeat) return;
      if (e.code === 'Space' || e.code === 'KeyA' || e.code === 'KeyW' || e.code === 'ArrowUp') {
        e.preventDefault();
        press();
      } else if (this.soloBot && e.code === 'KeyL' && !this.roundLocked) {
        // 单窗口模拟调试时，按 L 键可手动控制对手 P2 蓄力投篮
        e.preventDefault();
        this.world.startCharge('p2');
      }
    };
    const onKeyUp = (e) => {
      if (e.code === 'Space' || e.code === 'KeyA' || e.code === 'KeyW' || e.code === 'ArrowUp') {
        release();
      } else if (this.soloBot && e.code === 'KeyL' && !this.roundLocked) {
        const ch = Math.max(0.1, this.world.players.p2.charge);
        if (this.world.releaseShoot('p2', ch)) {
          audio.playShoot(ch);
        }
      }
    };
    const onSoundClick = (e) => {
      e.stopPropagation();
      audio.setEnabled(!audio.enabled);
      this.els.soundBtn.classList.toggle('muted', !audio.enabled);
      if (audio.enabled) audio.playClick();
    };

    this.els.pad.addEventListener('pointerdown', onPadDown);
    this.els.canvas.addEventListener('pointerdown', onCanvasDown);
    this.els.soundBtn.addEventListener('click', onSoundClick);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    this.cleanupFns.push(() => {
      this.els.pad.removeEventListener('pointerdown', onPadDown);
      this.els.canvas.removeEventListener('pointerdown', onCanvasDown);
      this.els.soundBtn.removeEventListener('click', onSoundClick);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    });
  }

  /**
   * 处理通过 SDK onMessage 收到的对手 WIM 同步指令
   */
  handleRemoteMessage(msg) {
    if (!msg || typeof msg.type !== 'string' || !msg.type.startsWith('ao:')) return;
    const data = msg.payload;
    if (!data || typeof data !== 'object') return;

    // 过滤 WIM 聊天室回显给自己发出的消息
    if (data.f === this.mySide) return;

    this.lastPeerSeenAt = performance.now();
    this.els.peerBanner.hidden = true;

    if (this.submitted) return;

    if (msg.type === 'ao:charge') {
      if (data.r === this.roundIndex && !this.roundLocked) {
        this.world.startCharge(this.peerSide);
      }
      return;
    }

    if (msg.type === 'ao:shoot') {
      if (data.r !== this.roundIndex || this.roundLocked) return;
      const charge = typeof data.c === 'number' ? data.c : 0.55;
      const peerPlayer = this.world.players[this.peerSide];
      if (peerPlayer && peerPlayer.ball.state === 'respawning') {
        peerPlayer.ball.state = 'ready';
        peerPlayer.ball.respawnTimer = 0;
      }
      if (this.world.releaseShoot(this.peerSide, charge)) {
        audio.playShoot(charge);
      }
      if (this.isHost) {
        this._broadcastSync(performance.now());
      }
      return;
    }

    if (msg.type === 'ao:sync' && !this.isHost) {
      if (typeof data.r === 'number' && data.r > this.roundIndex) {
        // 丢了切关通知时自动追齐到权威端最新小局
        if (data.sc) this.scores = { p1: data.sc.p1 ?? this.scores.p1, p2: data.sc.p2 ?? this.scores.p2 };
        this._loadRound(data.r);
      }
      if (data.r === this.roundIndex && !this.roundLocked && data.s) {
        const preserveLocalFlight = performance.now() - this.lastLocalShootAt < PK_SYNC_CONFIG.localLaunchGraceMs;
        this.world.applySnapshot(data.s, this.mySide, { preserveLocalFlight });
      }
      return;
    }

    if (msg.type === 'ao:round_end' && !this.isHost) {
      this._onRoundScored({
        roundIndex: data.r,
        winner: data.w,
        scores: data.sc,
        shotsCount: data.shots ?? 1,
        roundTime: data.rt ?? 0,
        levelName: data.lvl || this.world.level.name,
        matchOver: Boolean(data.over),
        x: data.x ?? 360,
        y: data.y ?? 640
      });
      return;
    }

    if (msg.type === 'ao:round_start' && !this.isHost) {
      if (typeof data.r !== 'number') return;
      if (data.r <= this.roundIndex && !this.roundLocked) return;
      if (data.sc) this.scores = { p1: data.sc.p1 ?? this.scores.p1, p2: data.sc.p2 ?? this.scores.p2 };
      this._loadRound(data.r, data.lid);
      return;
    }

    if (msg.type === 'ao:ping' && this.isHost) {
      // 若 P2 停留在旧局（如刚重连/丢了切关消息），P1 自动补发同步
      if (this.matchOver && this.lastRoundEndPayload) {
        this._safeSend('ao:round_end', this.lastRoundEndPayload);
      } else if (typeof data.r === 'number' && data.r < this.roundIndex) {
        this._safeSend('ao:round_start', {
          r: this.roundIndex,
          lid: this.world.level.id,
          sc: this.scores
        });
        this._broadcastSync(performance.now());
      }
    }
  }

  _processEvents(events, now) {
    if (!events || !events.length) return;
    this.renderer.handleEvents(events);

    let needsImmediateSync = false;
    for (const ev of events) {
      if (ev.type === 'bounce') {
        audio.playBounce(ev.kind, ev.intensity);
        if (ev.kind === 'spring') needsImmediateSync = true;
      } else if (ev.type === 'ball_clash') {
        audio.playClash();
        needsImmediateSync = true;
      } else if (ev.type === 'balloon_pop') {
        audio.playPop();
        needsImmediateSync = true;
      } else if (ev.type === 'goal' && this.isHost && !this.roundLocked) {
        this._handleHostGoal(ev);
        return;
      }
    }

    if (this.isHost && !this.soloBot && needsImmediateSync && now - this.lastSyncSentAt >= PK_SYNC_CONFIG.eventSyncMinGapMs) {
      this._broadcastSync(now);
    }
  }

  _handleHostGoal(goalEv) {
    const nextScores = {
      p1: this.scores.p1 + (goalEv.winner === 'p1' ? 1 : 0),
      p2: this.scores.p2 + (goalEv.winner === 'p2' ? 1 : 0)
    };
    const matchOver = nextScores[goalEv.winner] >= PK_SYNC_CONFIG.targetWins;
    const payload = {
      r: this.roundIndex,
      w: goalEv.winner,
      sc: nextScores,
      shots: goalEv.shotsCount,
      rt: goalEv.roundTime,
      lvl: this.world.level.name,
      over: matchOver,
      x: Math.round(goalEv.x),
      y: Math.round(goalEv.y)
    };
    this.lastRoundEndPayload = payload;
    this._safeSend('ao:round_end', payload);

    this._onRoundScored({
      roundIndex: payload.r,
      winner: payload.w,
      scores: payload.sc,
      shotsCount: payload.shots,
      roundTime: payload.rt,
      levelName: payload.lvl,
      matchOver: payload.over,
      x: payload.x,
      y: payload.y
    });
  }

  _onRoundScored({ roundIndex, winner, scores, shotsCount, roundTime, levelName, matchOver, x, y }) {
    if (roundIndex <= this.lastEndedRound) return;
    this.lastEndedRound = roundIndex;
    this.roundLocked = true;
    this.scores = { p1: scores.p1, p2: scores.p2 };
    this.matchOver = matchOver;

    audio.stopCharge('p1');
    audio.stopCharge('p2');
    audio.playGoal();
    this.els.pad.classList.remove('active');
    this._updateScoreHud();

    // P2 端同步触发进球烟花庆祝演出
    if (!this.isHost) {
      this.renderer.handleEvents([{ type: 'goal', winner, x, y }]);
    }

    clearTimeout(this.celebrateTimer);
    this.celebrateTimer = setTimeout(() => {
      if (!this.running || this.submitted) return;
      if (matchOver) {
        this._showMatchFinishAndSubmit(winner);
      } else {
        this._showRoundScorePanel({ roundIndex, winner, shotsCount, roundTime, levelName });
      }
    }, PK_SYNC_CONFIG.goalCelebrateMs);
  }

  _showRoundScorePanel({ roundIndex, winner, shotsCount, roundTime, levelName }) {
    audio.playTrophyDing();
    const isP1Win = winner === 'p1';
    this.els.rrOcto.src = isP1Win ? './assets/octo_p1_idle.png' : './assets/octo_p2_idle.png';
    this.els.rrBall.src = isP1Win ? './assets/ball_p1.png' : './assets/ball_p2.png';
    this.els.rrTitle.textContent = winner === this.mySide ? '本局你得分！' : '对手本局得分！';
    this.els.rrSubtitle.textContent = `第 ${roundIndex + 1} 局 · ${levelName}`;
    this.els.rrShots.textContent = `🏀 投掷 ${shotsCount}`;
    this.els.rrTime.textContent = `⏱ 用时 ${roundTime}s`;

    const fillCups = (el, count, isNewWinner) => {
      el.innerHTML = '';
      for (let i = 0; i < PK_SYNC_CONFIG.targetWins; i++) {
        const div = document.createElement('div');
        div.className = 'cup-slot' + (i < count ? ' lit' : '') + (isNewWinner && i === count - 1 ? ' just-won' : '');
        div.textContent = i < count ? '🏆' : '☆';
        el.appendChild(div);
      }
    };
    fillCups(this.els.rrCupsP1, this.scores.p1, winner === 'p1');
    fillCups(this.els.rrCupsP2, this.scores.p2, winner === 'p2');

    let leftSec = Math.ceil(PK_SYNC_CONFIG.roundBreakMs / 1000);
    this.els.rrCountdown.textContent = `${leftSec} 秒后同步进入下一关...`;
    clearInterval(this.countdownTickTimer);
    this.countdownTickTimer = setInterval(() => {
      leftSec = Math.max(1, leftSec - 1);
      this.els.rrCountdown.textContent = `${leftSec} 秒后同步进入下一关...`;
    }, 1000);

    this.els.roundOverlay.classList.add('active');

    clearTimeout(this.nextRoundTimer);
    if (this.isHost) {
      this.nextRoundTimer = setTimeout(() => {
        if (!this.running || this.submitted || this.matchOver) return;
        const nextIdx = roundIndex + 1;
        const nextLvlId = this.levelQueue[nextIdx % this.levelQueue.length];
        this._safeSend('ao:round_start', { r: nextIdx, lid: nextLvlId, sc: this.scores });
        this._loadRound(nextIdx, nextLvlId);
      }, PK_SYNC_CONFIG.roundBreakMs);
    } else {
      // P2 防丢包兜底：若超过约定时间 +800ms 仍未收到 P1 的 ao:round_start，主动切入下一关并请求校验
      this.nextRoundTimer = setTimeout(() => {
        if (!this.running || this.submitted || this.matchOver) return;
        if (this.roundIndex === roundIndex && this.roundLocked) {
          const nextIdx = roundIndex + 1;
          this._loadRound(nextIdx, this.levelQueue[nextIdx % this.levelQueue.length]);
          this._safeSend('ao:ping', { r: nextIdx, sc: this.scores });
        }
      }, PK_SYNC_CONFIG.roundBreakMs + 850);
    }
  }

  _showMatchFinishAndSubmit(winner) {
    audio.playVictory();
    const isP1Win = winner === 'p1';
    this.els.finOcto.src = isP1Win ? './assets/octo_p1_idle.png' : './assets/octo_p2_idle.png';
    this.els.finTitle.textContent = winner === this.mySide ? '你率先抢满 5 球获胜！' : '对手率先抢满 5 球';
    this.els.finScore.textContent = `最终比分 ${this.scores.p1} : ${this.scores.p2}（我的得分：${this.scores[this.mySide]} 分）`;
    this.els.finStatus.textContent = '正在上报成绩进入结算页...';
    this.els.finishOverlay.classList.add('active');

    clearTimeout(this.submitTimer);
    this.submitTimer = setTimeout(() => {
      this._submitToSdk('match_over');
    }, PK_SYNC_CONFIG.matchOverSubmitDelayMs);
  }

  _checkPeerHealth() {
    if (!this.running || this.submitted || this.matchOver) return;
    const silentMs = performance.now() - this.lastPeerSeenAt;
    if (silentMs >= PK_SYNC_CONFIG.peerTimeoutMs) {
      // 按断线瞬间各自实际进球数上报
      this.els.peerBanner.hidden = false;
      this.els.peerBanner.textContent = '对手连接超时，按当前比分结算...';
      this._submitToSdk('peer_timeout');
    } else if (silentMs >= PK_SYNC_CONFIG.peerWarnMs) {
      const remain = Math.max(1, Math.ceil((PK_SYNC_CONFIG.peerTimeoutMs - silentMs) / 1000));
      this.els.peerBanner.hidden = false;
      this.els.peerBanner.textContent = `对手网络波动，等待重连 (${remain}s)...`;
    } else {
      this.els.peerBanner.hidden = true;
    }
  }

  _submitToSdk(reason) {
    if (this.submitted) return;
    this.submitted = true;
    this.running = false;
    audio.stopCharge('p1');
    audio.stopCharge('p2');

    const myScore = this.scores[this.mySide];
    const elapsedMs = Math.max(0, Math.round(performance.now() - this.startedAt));
    const scores = buildSubmissionScores(this.playPayload?.resultRules, myScore, elapsedMs);

    try {
      this.finishCallback?.({
        scores,
        summary: {
          reason,
          mySide: this.mySide,
          myScore,
          scores: { ...this.scores },
          roundsPlayed: this.roundIndex + 1,
          elapsedMs
        }
      });
    } catch (err) {
      console.error('[WhackSDK] finish failed:', err);
    }
  }

  /**
   * 仅用于单窗口 ?sdk_mock=1 快速演示时的陪练对手（双窗口和真实社群 PK 不会启用）
   */
  _startSoloPracticeBot() {
    this.botTimer = setInterval(() => {
      if (!this.running || this.roundLocked || this.submitted) return;
      const p2 = this.world.players.p2;
      if (p2.ball.state === 'ready' && !p2.charging) {
        const charge = 0.32 + Math.random() * 0.56;
        if (this.world.releaseShoot('p2', charge)) {
          audio.playShoot(charge);
        }
      }
    }, 2600);
  }

  destroy() {
    this.running = false;
    this.submitted = true;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    clearInterval(this.heartbeatTimer);
    clearInterval(this.peerCheckTimer);
    clearInterval(this.countdownTickTimer);
    clearInterval(this.botTimer);
    clearTimeout(this.celebrateTimer);
    clearTimeout(this.nextRoundTimer);
    clearTimeout(this.submitTimer);
    audio.stopCharge('p1');
    audio.stopCharge('p2');
    this.activePointers.clear();
    while (this.cleanupFns.length) {
      const fn = this.cleanupFns.pop();
      try { fn(); } catch {}
    }
    this.container.replaceChildren();
  }
}

/**
 * 本地模拟联调层：
 * - ?sdk_mock=1&slot=0 与 ?sdk_mock=1&slot=1：通过 BroadcastChannel 模拟同一间 WIM 聊天室，支持双标签页实时互撞抢 5 球！
 * - ?sdk_mock=1（不带 slot）：单窗口快速试玩大厅/倒计时/抢 5 球/结算全流程
 */
function createMockDuelHarness({ explicitSlot, roomSeed }) {
  const isDualTab = explicitSlot === 0 || explicitSlot === 1;
  const localSlot = isDualTab ? explicitSlot : 0;
  const channel = isDualTab && typeof BroadcastChannel !== 'undefined'
    ? new BroadcastChannel(`whack-angry-octo-mock-${roomSeed}`)
    : null;

  const presets = [
    { id: '10001', name: '粉章鱼(P1)' },
    { id: '10002', name: '紫章鱼(P2)' }
  ];
  const players = [null, null];
  const readyFlags = [false, false];
  let client;
  let gameId = 'angry-octo';
  let active = null;
  let nextRound = 1;
  let pendingTimer = null;
  const reportedScores = [undefined, undefined];
  let sdkRef = null;

  const broadcastMock = (kind, data = {}) => {
    channel?.postMessage({ kind, fromSlot: localSlot, ...data });
  };

  const pushToSdk = (type, roundId, payload) => {
    client?.onMessage({ type, gameId, roundId, payload });
  };

  const updateLobby = () => {
    const bothSeated = Boolean(players[0] && players[1]);
    const bothReady = bothSeated && readyFlags[0] && readyFlags[1];
    sdkRef?.updateLobby({
      players: players.map((p, idx) => (p ? { ...p, ready: readyFlags[idx], isHost: idx === 0 } : null)),
      localSlot,
      isHost: localSlot === 0,
      canReady: Boolean(players[localSlot]),
      ready: readyFlags[localSlot],
      canStart: bothReady && localSlot === 0
    });
  };

  const settle = (status, override = {}) => {
    if (!active) return;
    const id = active.id;
    clearTimeout(pendingTimer);
    active = null;
    const s0 = reportedScores[0] ?? 0;
    const s1 = reportedScores[1] ?? (isDualTab ? 0 : Math.min(4, Math.max(0, s0 - 1)));
    const scores = [s0, s1];
    const winnerSlot = s0 === s1 ? null : (s0 > s1 ? 0 : 1);
    pushToSdk(
      'round.result',
      id,
      status === 'closed' ? { status } : { status, scores, winnerSlot, ...override }
    );
  };

  const startRound = (roundId) => {
    const id = roundId || `${roomSeed}-${nextRound++}`;
    active = { id };
    reportedScores[0] = undefined;
    reportedScores[1] = undefined;
    readyFlags[0] = false;
    readyFlags[1] = false;
    pushToSdk('round.start', id, {
      chatRoomId: id,
      localSlot,
      players: players.map((p) => (p ? { ...p } : null)),
      resultRules: [{ rule_code: RESULT_RULE_CODES.SCORE, priority_weight: 1, result_direction: 2 }]
    });
  };

  if (channel) {
    channel.onmessage = (evt) => {
      const msg = evt.data;
      if (!msg || msg.fromSlot === localSlot) return;
      if (msg.kind === 'lobby_sync') {
        players[msg.fromSlot] = msg.player;
        readyFlags[msg.fromSlot] = Boolean(msg.ready);
        updateLobby();
      } else if (msg.kind === 'lobby_probe') {
        broadcastMock('lobby_sync', { player: players[localSlot], ready: readyFlags[localSlot] });
      } else if (msg.kind === 'start_round') {
        startRound(msg.roundId);
      } else if (msg.kind === 'wim_event') {
        pushToSdk(msg.type, msg.roundId, msg.payload);
      } else if (msg.kind === 'score_submit') {
        reportedScores[msg.fromSlot] = msg.score;
        if (active && reportedScores[0] !== undefined && reportedScores[1] !== undefined) {
          settle('finished');
        }
      }
    };
  }

  const transport = {
    connect(callbacks) {
      client = callbacks;
      callbacks.onStatus('open');
      if (channel) {
        players[localSlot] = presets[localSlot];
        readyFlags[localSlot] = localSlot === 0;
        setTimeout(() => {
          updateLobby();
          broadcastMock('lobby_sync', { player: players[localSlot], ready: readyFlags[localSlot] });
          broadcastMock('lobby_probe');
        }, 60);
      }
    },
    send(message) {
      if (message.type === 'game.join') {
        gameId = message.gameId;
        return;
      }
      if (!active || message.roundId !== active.id) return;
      if (message.type === 'round.finish') {
        const myScore = message.payload?.data?.scores?.[0]?.score ?? 0;
        reportedScores[localSlot] = myScore;
        pushToSdk('round.result', active.id, { status: 'waiting', score: myScore });
        if (channel) {
          broadcastMock('score_submit', { score: myScore });
          if (reportedScores[0] !== undefined && reportedScores[1] !== undefined) {
            pendingTimer = setTimeout(() => settle('finished'), 500);
          }
        } else {
          const botScore = message.payload?.data?.summary?.scores?.p2 ?? 0;
          reportedScores[1] = botScore;
          pendingTimer = setTimeout(() => settle('finished'), 1800);
        }
        return;
      }
      if (channel) {
        broadcastMock('wim_event', {
          type: message.type,
          roundId: message.roundId,
          payload: message.payload
        });
      }
    },
    disconnect() {
      clearTimeout(pendingTimer);
      client = undefined;
    }
  };

  return {
    isSoloBot: !isDualTab,
    transport,
    lobby: {
      onAction({ type, slot }) {
        if (type === 'join') {
          if (isDualTab) {
            if (slot !== localSlot) return;
            players[localSlot] = presets[localSlot];
            readyFlags[localSlot] = true;
            broadcastMock('lobby_sync', { player: players[localSlot], ready: readyFlags[localSlot] });
          } else {
            players[slot] = presets[slot];
            readyFlags[slot] = true;
          }
        } else if (type === 'ready') {
          if (isDualTab) {
            readyFlags[localSlot] = !readyFlags[localSlot];
            broadcastMock('lobby_sync', { player: players[localSlot], ready: readyFlags[localSlot] });
          } else {
            const next = !readyFlags[0];
            readyFlags[0] = next;
            readyFlags[1] = next;
          }
        } else if (type === 'start') {
          const rid = `${roomSeed}-${nextRound++}`;
          broadcastMock('start_round', { roundId: rid });
          startRound(rid);
        }
        updateLobby();
      }
    },
    settlement: {
      onExit() {
        clearTimeout(pendingTimer);
        active = null;
      }
    },
    bindSdk(sdk, settlementPreview) {
      sdkRef = sdk;
      if (['waiting', 'finished', 'closed'].includes(settlementPreview)) {
        players[0] = presets[0];
        players[1] = presets[1];
        readyFlags[0] = true;
        readyFlags[1] = true;
        updateLobby();
        startRound(`${roomSeed}-preview`);
        if (settlementPreview === 'waiting') {
          pushToSdk('round.forceEnd', active.id);
          pushToSdk('round.result', active.id, { status: 'waiting', score: 5 });
        } else {
          reportedScores[0] = 5;
          reportedScores[1] = 2;
          settle(settlementPreview, { scores: [5, 2], winnerSlot: 0 });
        }
      }
    },
    cleanup() {
      clearTimeout(pendingTimer);
      try { channel?.close(); } catch {}
    }
  };
}

/**
 * 启动 WhackGameSDK
 */
export async function bootWhackGameSdk() {
  const root = document.getElementById('whack-sdk-root');
  if (!root) {
    throw new Error('Missing #whack-sdk-root mount element');
  }

  const params = new URLSearchParams(location.search);
  const settlementPreview = params.get('settlement');
  const isMockMode = params.get('sdk_mock') === '1' || ['waiting', 'finished', 'closed'].includes(settlementPreview);
  const slotParam = params.get('slot');
  const explicitSlot = slotParam === '0' ? 0 : slotParam === '1' ? 1 : null;
  const mockRoomSeed = params.get('room') || 'mock-room-1';
  const requestedLevel = Number(params.get('level'));
  const previewLevel = isMockMode && explicitSlot === null &&
    Number.isInteger(requestedLevel) && requestedLevel >= 1 && requestedLevel <= TOTAL_LEVELS
    ? requestedLevel : null;

  let sdk = null;
  let activeStage = null;
  let mockHarness = null;

  const game = {
    async prepare(context) {
      activeStage?.destroy();
      const stage = new WhackDuelFirstToFiveStage(context.container, context, {
        sdk,
        soloBot: Boolean(mockHarness?.isSoloBot),
        previewLevel
      });
      activeStage = stage;
      await stage.prepare(context.signal);
      if (context.signal.aborted && activeStage === stage) {
        stage.destroy();
        activeStage = null;
      }
    },
    start(context) {
      if (!activeStage) {
        activeStage = new WhackDuelFirstToFiveStage(context.container, context, {
          sdk,
          soloBot: Boolean(mockHarness?.isSoloBot),
          previewLevel
        });
        activeStage.renderer.resize();
      }
      activeStage.beginPlay(context);
    },
    stop() {
      activeStage?.destroy();
      activeStage = null;
    }
  };

  const handleMessage = (message) => {
    activeStage?.handleRemoteMessage(message);
  };

  const appBridge = createAppBridge();

  if (isMockMode) {
    mockHarness = createMockDuelHarness({ explicitSlot, roomSeed: mockRoomSeed });
    sdk = await createGameSdkFromConfig({
      root,
      configUrl: './sdk.config.json',
      game,
      transport: mockHarness.transport,
      lobby: mockHarness.lobby,
      settlement: mockHarness.settlement,
      appBridge,
      onMessage: handleMessage,
      onError(error, operation) {
        console.error(`[WhackSDK mock:${operation}]`, error);
      }
    });
    sdk.start();
    mockHarness.bindSdk(sdk, settlementPreview);
  } else {
    sdk = await createGameSdkFromConfig({
      root,
      configUrl: './sdk.config.json',
      requireCommunityRoom: true,
      game,
      appBridge,
      onMessage: handleMessage,
      onAppUser(profile) {
        console.info('[WhackSDK] App user loaded:', profile.id, profile.nickname);
      },
      onGuestRequired({ gameId }) {
        console.info('[WhackSDK] Guest mode detected for game:', gameId);
      },
      onError(error, operation) {
        console.error(`[WhackSDK ${operation}]`, error);
      }
    });
    sdk.start();
  }

  let destroyed = false;
  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    activeStage?.destroy();
    activeStage = null;
    mockHarness?.cleanup();
    try { sdk?.destroy(); } catch {}
    try { appBridge?.destroy(); } catch {}
  };

  window.addEventListener('pagehide', destroy);
  window.addEventListener('beforeunload', destroy);

  window.__whackSdk = sdk;
  return { sdk, appBridge, destroy };
}

window.addEventListener('DOMContentLoaded', () => {
  bootWhackGameSdk().catch((err) => {
    console.error('[WhackSDK] Boot failed:', err);
  });
});
