import './style.css';
import { Game, PX_PER_M, zoneAt } from './game.js';
import { drawScene, drawBlock } from './render.js';
import { TYPES } from './blocks.js';
import { hashStr, isoWeek, weekEndsAt } from './rng.js';
import { sfx, unlock, isMuted, setMuted } from './audio.js';
import { makeCard, shareCard, shareText, headline, download } from './share.js';
import { fetchBoard, submitScore, isGlobal, personalBest } from './leaderboard.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d');
let W = 0, H = 0, DPR = 1;

function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
}
window.addEventListener('resize', resize);
resize();

const week = isoWeek();
let lastMode = 'weekly';
let lastCard = null;
let lastResult = null;

const game = new Game({
  sfx,
  zone: (z) => showToast('Now entering', z.name),
  lifeLost: (n) => renderLives(n),
  bonus: (n) => { renderLives(n); showToast('Bonus', '+1 block life'); },
  over: (r) => onGameOver(r),
});

// Idle scene behind the menu.
const idle = { blocks: [], sticks: [], particles: [], quips: [], t: 0, peak: 0, height: 0, state: 'idle' };
let scale = 1;

function baseScale() { return Math.min(W / 440, H / 720); }

// ---------- Main loop
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const g = game.state === 'idle' ? idle : game;
  if (g === idle) idle.t += dt; else game.update(dt);

  let target = baseScale();
  if (g.cam?.zoomTarget) target = Math.min(target, (H * 0.72) / g.cam.zoomTarget);
  scale += (target - scale) * Math.min(1, dt * 2);

  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const view = g === idle ? { w: W, h: H, scale, x: 0, y: -260 + Math.sin(idle.t * 0.2) * 30 } : { w: W, h: H, scale, x: g.cam.x, y: g.cam.y };
  drawScene(ctx, g, view);
  if (g !== idle) updateHud();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---------- HUD
let shownHeight = -1, shownBest = -1, nextKey = '';
let gustShown = false;
function updateHud() {
  const h = Math.round(game.height * 10) / 10;
  if (h !== shownHeight) { $('h-now').textContent = h.toFixed(1); shownHeight = h; }
  const best = Math.round(game.peak * 10) / 10;
  if (best !== shownBest) { $('h-best').textContent = best.toFixed(1); $('h-zone').textContent = zoneAt(game.peak).name; shownBest = best; }
  const n = game.next;
  const k = n ? n.type + n.w : '';
  if (k !== nextKey) {
    nextKey = k;
    $('next-chip').style.background = TYPES[n.type].color;
    $('next-name').textContent = TYPES[n.type].name;
  }
  const W8 = game.wind;
  const warn = game.state === 'playing' && W8.warn > 0;
  if (warn !== gustShown) {
    gustShown = warn;
    $('gust').classList.toggle('hidden', !warn);
    if (warn) { $('gust').textContent = W8.gustDir > 0 ? 'GUST INCOMING 💨 →' : '← 💨 GUST INCOMING'; sfx('warn'); }
  }
}

function renderLives(n) {
  $('lives').innerHTML = [0, 1, 2].map((i) => `<i class="${i >= n ? 'gone' : ''}"></i>`).join('');
}

let toastTimer;
function showToast(small, big) {
  const t = $('toast');
  t.innerHTML = `<small>${small}</small><b>${big}</b>`;
  t.classList.remove('hidden');
  t.style.animation = 'none'; void t.offsetWidth; t.style.animation = '';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), 2600);
}

// ---------- Input
function tryDrop(e) {
  if (game.state !== 'playing') return;
  if (e && e.target.closest && e.target.closest('button, input, .screen')) return;
  unlock();
  if (game.drop()) $('hint').style.opacity = 0;
}
window.addEventListener('pointerdown', tryDrop);
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' || e.code === 'Enter') {
    if (game.state === 'playing') { e.preventDefault(); tryDrop(); }
    else if (game.state === 'over' && !$('over').classList.contains('hidden')) { e.preventDefault(); start(lastMode); }
  }
});

// ---------- Screens
function show(id) {
  for (const s of ['menu', 'over']) $(s).classList.toggle('hidden', s !== id);
  $('hud').classList.toggle('hidden', id !== 'hud');
}

function start(mode) {
  unlock();
  sfx('click');
  lastMode = mode;
  const seed = mode === 'weekly' ? hashStr('stack-the-sky:' + week.key) : (Math.random() * 2 ** 32) >>> 0;
  game.start({ mode, seed, weekKey: week.key });
  scale = baseScale();
  shownHeight = shownBest = -1; nextKey = ''; gustShown = false;
  $('gust').classList.add('hidden');
  $('hint').style.opacity = 1;
  renderLives(3);
  show('hud');
  if (mode === 'weekly') showToast('Weekly Sky', week.key);
}

async function onGameOver(r) {
  lastResult = r;
  const title = headline(r);
  $('over-title').textContent = title;
  lastCard = makeCard(game, r, title);
  $('card').src = lastCard.toDataURL('image/png');
  $('over-rank').textContent = '';
  show('over');
  if (r.mode === 'weekly') {
    const name = playerName();
    const { best, rank } = await submitScore(week.key, name, r.height);
    $('over-rank').textContent = rank ? `🏆 #${rank} worldwide this week!` : best ? `🎉 New weekly best: ${r.height.toFixed(1)}m` : `Your best this week: ${personalBest(week.key).toFixed(1)}m`;
  } else {
    $('over-rank').textContent = 'Free play — try the Weekly Sky to compete!';
  }
}

function playerName() {
  return ($('name').value || '').trim().slice(0, 16) || 'Anonymous Stacker';
}

$('play-weekly').onclick = () => start('weekly');
$('play-free').onclick = () => start('free');
$('again').onclick = () => start(lastMode);
$('to-menu').onclick = () => { sfx('click'); game.state = 'idle'; openMenu(); };
$('share').onclick = async () => {
  if (!lastCard) return;
  const url = location.origin + location.pathname;
  const res = await shareCard(lastCard, shareText(lastResult, url));
  if (res === 'downloaded') $('over-rank').textContent = 'Image saved & caption copied — go brag!';
};
$('save').onclick = () => lastCard?.toBlob((b) => download(b), 'image/png');
$('mute').onclick = () => { setMuted(!isMuted()); $('mute').textContent = isMuted() ? '🔇' : '🔊'; };
$('mute').textContent = isMuted() ? '🔇' : '🔊';

const nameInput = $('name');
nameInput.value = localStorage.getItem('sts:name') || '';
nameInput.addEventListener('input', () => localStorage.setItem('sts:name', nameInput.value.trim()));

async function openMenu() {
  show('menu');
  $('week-key').textContent = week.key;
  const ms = weekEndsAt() - Date.now();
  const d = Math.floor(ms / 86400000), hr = Math.floor((ms % 86400000) / 3600000);
  $('week-ends').textContent = `ends in ${d}d ${hr}h`;
  $('board-scope').textContent = isGlobal ? 'global' : 'on this device';
  const { entries, global } = await fetchBoard(week.key);
  $('board-scope').textContent = global ? 'global' : 'on this device';
  const me = playerName();
  $('board').innerHTML = entries.length
    ? entries.slice(0, 10).map((e) => `<li class="${e.name === me ? 'me' : ''}"><span>${escapeHtml(e.name)}</span><b>${Number(e.height).toFixed(1)}m</b></li>`).join('')
    : '<li class="empty">No towers yet. Be the first!</li>';
}

function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

// "Meet the blocks" cards, drawn with the real renderer.
function buildCast() {
  const el = $('cast');
  for (const [type, T] of Object.entries(TYPES)) {
    const d = document.createElement('div');
    d.className = 'who';
    const c = document.createElement('canvas');
    c.width = 120; c.height = 80; c.style.width = '60px'; c.style.height = '40px';
    const cx = c.getContext('2d');
    cx.scale(2, 2);
    drawBlock(cx, 30, 20, -0.08, { type, w: 50, h: 32, scale: 1, blink: 1 }, 'calm', { x: 0, y: 0 }, 0);
    d.appendChild(c);
    const txt = document.createElement('div');
    txt.innerHTML = `<b>${T.name}</b>${T.trait}`;
    d.appendChild(txt);
    el.appendChild(d);
  }
}
buildCast();
openMenu();

// Expose for debugging / automated checks.
window.__sts = { game, PX_PER_M };
