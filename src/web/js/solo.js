import { FIXED_DT } from '../../shared/constants.js';
import { LEVELS } from '../../shared/levels.js';
import { PhysicsWorld } from '../../shared/physics.js';
import { audio } from './audio.js';
import { GameRenderer } from './renderer.js';

const GOAL_PAUSE = 1.65;
const SHOOT_KEYS = new Set(['Space', 'KeyA', 'KeyW', 'ArrowUp']);
const canvas = document.querySelector('#court');
const shoot = document.querySelector('#shoot');
const retry = document.querySelector('#retry');
const sound = document.querySelector('#sound');
const charge = document.querySelector('#charge');
const shotStatus = document.querySelector('#shot-status');
const levelCount = document.querySelector('#level-count');
const levelName = document.querySelector('#level-name');
const levelHint = document.querySelector('#level-hint');
const finish = document.querySelector('#finish');
const finishDetails = document.querySelector('#finish-details');
const replay = document.querySelector('#replay');

const world = new PhysicsWorld(LEVELS[0].id);
const renderer = new GameRenderer(canvas);
let levelIndex = 0;
let activeInput = null;
let goalTime = 0;
let lastTime = 0;
let accumulator = 0;

function loadLevel(index) {
  cancelInput();
  levelIndex = index;
  world.loadLevel(LEVELS[index].id);
  renderer.clearEffects();
  goalTime = 0;
  accumulator = 0;
  lastTime = performance.now();
  finish.hidden = true;
  retry.disabled = false;
  shoot.disabled = false;
  levelCount.textContent = `第 ${index + 1} / ${LEVELS.length} 关`;
  levelName.textContent = world.level.name;
  levelHint.textContent = world.level.subtitle;
  setShotStatus('按住调角，松手投篮');
}

function setShotStatus(text) {
  if (shotStatus.textContent !== text) shotStatus.textContent = text;
}

function beginInput(input) {
  if (activeInput !== null || !world.startCharge()) return false;
  activeInput = input;
  shoot.classList.add('charging');
  setShotStatus('松手投篮');
  audio.startCharge();
  return true;
}

function endInput(input) {
  if (input !== activeInput) return;
  activeInput = null;
  shoot.classList.remove('charging');
  audio.stopCharge();
  if (world.releaseShoot()) setShotStatus('球在飞行');
}

function cancelInput() {
  if (activeInput === null) return;
  activeInput = null;
  world.cancelCharge();
  shoot.classList.remove('charging');
  audio.stopCharge();
  setShotStatus('按住调角，松手投篮');
}

function handleEvents(events) {
  renderer.handleEvents(events);
  for (const event of events) {
    if (event.type === 'shoot') audio.playShoot(event.charge);
    if (event.type === 'bounce') audio.playBounce(event.kind, event.intensity);
    if (event.type === 'balloon_pop' || event.type === 'ball_destroy') audio.playPop();
    if (event.type === 'ball_ready' && !world.roundEnded) setShotStatus('按住调角，松手投篮');
    if (event.type === 'goal') {
      goalTime = world.time;
      retry.disabled = true;
      setShotStatus(levelIndex + 1 === LEVELS.length ? '最后一关通过' : '进球！即将进入下一关');
      audio.playGoal();
    }
  }
}

function frame(now) {
  const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
  lastTime = now;
  accumulator += dt;
  while (accumulator >= FIXED_DT) {
    world.step();
    handleEvents(world.consumeEvents());
    accumulator -= FIXED_DT;
  }

  if (world.roundEnded && world.time - goalTime >= GOAL_PAUSE) {
    if (levelIndex + 1 === LEVELS.length) {
      finishDetails.textContent = `已完成全部 ${LEVELS.length} 关`;
      finish.hidden = false;
      replay.focus();
      audio.playVictory();
      return;
    }
    loadLevel(levelIndex + 1);
  }

  const player = world.player;
  charge.style.width = `${Math.round(player.charge * 100)}%`;
  shoot.disabled = world.roundEnded || player.ball.state !== 'ready';
  renderer.render(world, dt);
  requestAnimationFrame(frame);
}

for (const target of [shoot, canvas]) {
  target.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    if (beginInput(event.pointerId)) target.setPointerCapture(event.pointerId);
  });
  target.addEventListener('pointerup', (event) => endInput(event.pointerId));
  for (const type of ['pointercancel', 'lostpointercapture']) {
    target.addEventListener(type, (event) => {
      if (event.pointerId === activeInput) cancelInput();
    });
  }
}

window.addEventListener('keydown', (event) => {
  if (!finish.hidden || !SHOOT_KEYS.has(event.code) || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.code === 'Space' && event.target instanceof HTMLButtonElement && event.target !== shoot) return;
  event.preventDefault();
  if (!event.repeat) beginInput(event.code);
});

window.addEventListener('keyup', (event) => {
  if (event.code !== activeInput) return;
  event.preventDefault();
  endInput(event.code);
});

window.addEventListener('blur', cancelInput);
window.addEventListener('resize', () => {
  renderer.resize();
  renderer.render(world, 0);
});

retry.addEventListener('click', () => {
  audio.playClick();
  loadLevel(levelIndex);
  shoot.focus();
});
sound.addEventListener('click', () => {
  audio.setEnabled(!audio.enabled);
  if (audio.enabled) audio.playClick();
  sound.textContent = audio.enabled ? '音效开' : '音效关';
  sound.setAttribute('aria-pressed', String(audio.enabled));
});
replay.addEventListener('click', () => {
  audio.playClick();
  loadLevel(0);
  shoot.focus();
  requestAnimationFrame(frame);
});

void renderer.loadAssets();
loadLevel(0);
renderer.resize();
requestAnimationFrame(frame);
