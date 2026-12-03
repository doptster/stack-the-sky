import { drawScene, roundRect } from './render.js';
import { PX_PER_M } from './game.js';
import { TYPES } from './blocks.js';

const pickOne = (arr) => arr[Math.floor(Math.random() * arr.length)];

export function headline(r) {
  if (r.height < 3) return pickOne(['Well, that happened.', 'Bold strategy.', 'A humble beginning.']);
  if (r.cause === 'collapse') return pickOne(['TIMBERRR!', 'Structural Failure!', 'It was fine until it wasn\'t.', 'Gravity wins again.']);
  return pickOne(['Out of blocks!', 'They all jumped.', 'Mass evacuation!', 'Too many casualties.']);
}

export function caption(r) {
  const culprit = r.lastLost ? TYPES[r.lastLost].name : null;
  const worst = Object.entries(r.lostByType).sort((a, b) => b[1] - a[1])[0];
  const lines = [];
  if (r.cause === 'collapse' && r.gusting) lines.push(`A gust shoved my ${r.height}m tower over in ${r.zone}.`);
  else if (r.cause === 'collapse') lines.push(`My ${r.height}m tower folded like a lawn chair in ${r.zone}.`);
  else lines.push(`Built ${r.height}m into ${r.zone} before three blocks bailed.`);
  if (worst && worst[0] === 'butter') lines.push('Cause of death: Butter. Obviously.');
  else if (worst && worst[0] === 'boing') lines.push(`${worst[1]} Boing${worst[1] > 1 ? 's' : ''} bounced into the void.`);
  else if (worst && worst[0] === 'fizz') lines.push('Fizz shrank. The tower did not appreciate it.');
  else if (worst && worst[0] === 'gummy') lines.push('Even Gummy couldn\'t hold it together.');
  else if (worst && worst[0] === 'anvil') lines.push('An anvil fell off. Somewhere below, a cartoon coyote is sad.');
  else if (culprit) lines.push(`${culprit} was last seen screaming.`);
  else lines.push(`${r.dropped} blocks, zero regrets.`);
  return lines.join(' ');
}

export function shareText(r, url) {
  const tag = r.mode === 'weekly' ? ` in Weekly Sky ${r.weekKey}` : '';
  return `I stacked ${r.height}m${tag} on Stack the Sky ☁️🧱 ${caption(r)} Beat me: ${url}`;
}

/** Renders a 1080x1350 shareable card (portrait, good for socials). */
export function makeCard(g, r, title) {
  const W = 1080, H = 1350;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');

  // Frame the tower at its peak: from a bit below the platform to above the top.
  const sceneH = 1060;
  let minY = -Math.max(r.height + 2, 6) * PX_PER_M, maxY = 80;
  for (const b of g.snapshot || []) minY = Math.min(minY, b.bounds.min.y - 30);
  const span = maxY - minY;
  const split = r.cause === 'collapse' && (g.snapshot || []).length > 2;
  const paneW = split ? W / 2 : W;
  const head = 250; // room for the title badge and BEFORE/AFTER labels
  const scale = Math.min((sceneH - head) / span, paneW / 380, 2.2);
  const view = { w: paneW, h: sceneH, scale, x: 0, y: maxY - (sceneH / 2) / scale };
  const pane = (x, game, label) => {
    ctx.save();
    ctx.beginPath(); ctx.rect(x, 0, paneW, sceneH); ctx.clip();
    ctx.translate(x, 0);
    drawScene(ctx, game, view, { card: true });
    if (label) {
      ctx.font = '800 44px "Baloo 2", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(30,35,71,0.75)';
      roundRect(ctx, paneW / 2 - 110, 160, 220, 64, 32); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.fillText(label, paneW / 2, 207);
    }
    ctx.restore();
  };
  if (split) {
    pane(0, { ...frozen(g, 'card'), blocks: g.snapshot, sticks: [] }, 'BEFORE');
    pane(W / 2, frozen(g, 'over'), 'AFTER');
    ctx.fillStyle = '#fffaf0';
    ctx.fillRect(W / 2 - 4, 0, 8, sceneH);
  } else {
    pane(0, frozen(g, 'over'), null);
  }

  // Bottom panel
  ctx.fillStyle = '#fffaf0';
  roundRect(ctx, 0, sceneH - 40, W, H - sceneH + 80, 48);
  ctx.fill();
  ctx.fillStyle = '#1e2347';
  ctx.textAlign = 'left';
  ctx.font = '800 96px "Baloo 2", system-ui, sans-serif';
  ctx.fillText(`${r.height.toFixed(1)} m`, 64, sceneH + 62);
  ctx.font = '700 44px "Baloo 2", system-ui, sans-serif';
  ctx.fillStyle = '#ef5f3c';
  ctx.fillText(title, 64, sceneH + 122);
  ctx.font = '500 32px "Baloo 2", system-ui, sans-serif';
  ctx.fillStyle = '#3c4270';
  wrap(ctx, caption(r), 64, sceneH + 172, W - 128, 40, 2);
  ctx.font = '700 30px "Baloo 2", system-ui, sans-serif';
  ctx.fillStyle = '#7a80a8';
  ctx.textAlign = 'right';
  ctx.fillText(r.mode === 'weekly' ? `Weekly Sky ${r.weekKey}` : 'Free Play', W - 64, sceneH + 40);

  // Title badge on top
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  roundRect(ctx, 40, 40, 430, 92, 46); ctx.fill();
  ctx.fillStyle = '#1e2347';
  ctx.font = '800 54px "Baloo 2", system-ui, sans-serif';
  ctx.fillText('Stack the Sky', 72, 104);
  return c;
}

function wrap(ctx, text, x, y, maxW, lh, maxLines) {
  const words = text.split(' ');
  let line = '', n = 0;
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (ctx.measureText(test).width > maxW && line) {
      ctx.fillText(line, x, y); y += lh; line = w; n++;
      if (n >= maxLines) return;
    } else line = test;
  }
  if (line) ctx.fillText(line, x, y);
}

export async function shareCard(canvas, text) {
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
  const file = new File([blob], 'stack-the-sky.png', { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], text, title: 'Stack the Sky' }); return 'shared'; }
    catch (e) { if (e.name === 'AbortError') return 'cancelled'; }
  }
  try { await navigator.clipboard.writeText(text); } catch {}
  download(blob);
  return 'downloaded';
}

export function download(blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'stack-the-sky.png';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// The scene with motion stripped (no particles, quips or wind streaks) so the card reads cleanly.
function frozen(g, state) {
  return { blocks: g.blocks, sticks: g.sticks, particles: [], quips: [], t: g.t, peak: g.peak, height: g.height, state, wind: null };
}
