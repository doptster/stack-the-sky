import { TYPES } from './blocks.js';
import { PX_PER_M } from './game.js';
import { mulberry32, range } from './rng.js';


// Sky palette keyed by altitude (meters): [top, bottom]
const SKY = [
  [0, '#78c6ff', '#d9f2ff'],
  [35, '#5aa6f0', '#c4e6ff'],
  [70, '#3c74c4', '#90c0ee'],
  [110, '#1b2c66', '#4a68a8'],
  [160, '#070a22', '#1a2350'],
  [240, '#020208', '#0b0f2a'],
];

function lerpColor(a, b, t) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const r = ((pa >> 16) & 255) + ((((pb >> 16) & 255) - ((pa >> 16) & 255)) * t);
  const g = ((pa >> 8) & 255) + ((((pb >> 8) & 255) - ((pa >> 8) & 255)) * t);
  const bl = (pa & 255) + (((pb & 255) - (pa & 255)) * t);
  return `rgb(${r | 0},${g | 0},${bl | 0})`;
}

function skyAt(m) {
  for (let i = 0; i < SKY.length - 1; i++) {
    const [m0, t0, b0] = SKY[i], [m1, t1, b1] = SKY[i + 1];
    if (m <= m1) {
      const t = Math.max(0, (m - m0) / (m1 - m0));
      return [lerpColor(t0, t1, t), lerpColor(b0, b1, t)];
    }
  }
  const l = SKY[SKY.length - 1];
  return [l[1], l[2]];
}

// Static scenery, generated once.
const sceneRng = mulberry32(42);
const CLOUDS = [];
for (let i = 0; i < 70; i++) {
  const band = i < 40; // the thick "cloud layer" you build through
  const m = band ? range(sceneRng, 33, 52) : range(sceneRng, 6, 130);
  CLOUDS.push({
    x: range(sceneRng, -900, 900), y: -m * PX_PER_M, s: band ? range(sceneRng, 0.8, 1.8) : range(sceneRng, 0.4, 1.1),
    front: band && sceneRng() < 0.45, drift: range(sceneRng, 4, 14), puffs: Array.from({ length: 5 }, () => [range(sceneRng, -60, 60), range(sceneRng, -14, 10), range(sceneRng, 22, 42)]),
  });
}
const STARS = Array.from({ length: 160 }, () => [sceneRng(), sceneRng(), range(sceneRng, 0.5, 1.8), sceneRng()]);
const BIRDS = Array.from({ length: 9 }, () => ({ x: range(sceneRng, -700, 700), y: -range(sceneRng, 18, 32) * PX_PER_M, sp: range(sceneRng, 20, 45) * (sceneRng() < 0.5 ? -1 : 1), ph: sceneRng() * 6 }));

/**
 * Draws the whole scene. view = { w, h, scale, x, y } — w/h in CSS px, scale = px per world unit,
 * (x, y) = world point at screen center. opts.card = true hides crane/UI-ish bits.
 */
export function drawScene(ctx, g, view, opts = {}) {
  const { w, h, scale } = view;
  const altM = -view.y / PX_PER_M;
  const toSX = (x) => (x - view.x) * scale + w / 2;
  const toSY = (y) => (y - view.y) * scale + h / 2;
  const t = g.t || 0;

  // Sky
  const topAlt = altM + (h / 2 / scale) / PX_PER_M;
  const botAlt = altM - (h / 2 / scale) / PX_PER_M;
  const [cTop] = skyAt(topAlt);
  const [, cBot] = skyAt(Math.max(0, botAlt));
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, cTop);
  grad.addColorStop(1, cBot);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Stars fade in high up
  const starA = Math.max(0, Math.min(1, (topAlt - 90) / 60));
  if (starA > 0) {
    for (const [sx, sy, r, tw] of STARS) {
      const yy = ((sy * h * 1.4 + (view.y * scale) * 0.05) % (h * 1.4) + h * 1.4) % (h * 1.4) - h * 0.2;
      ctx.globalAlpha = starA * (0.5 + 0.5 * Math.sin(t * 2 + tw * 20));
      ctx.fillStyle = '#fff';
      ctx.fillRect(sx * w, yy, r, r);
    }
    ctx.globalAlpha = 1;
  }

  // Distant hills (parallax)
  const horizon = toSY(0);
  const hills = [
    { p: 0.25, c: '#9bd3a0', amp: 40, f: 0.006, off: 80 },
    { p: 0.5, c: '#7cc584', amp: 30, f: 0.01, off: 140 },
  ];
  for (const hl of hills) {
    const base = h / 2 + (horizon - h / 2) * hl.p + hl.off * Math.min(1, scale);
    if (base > h + 200) continue;
    ctx.fillStyle = hl.c;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w; x += 16) {
      const wx = (x - w / 2) / Math.max(scale, 0.3) + view.x * hl.p;
      ctx.lineTo(x, base - Math.sin(wx * hl.f) * hl.amp - Math.sin(wx * hl.f * 2.7 + 1) * hl.amp * 0.4);
    }
    ctx.lineTo(w, h);
    ctx.fill();
  }

  // ---- world space from here
  ctx.save();
  ctx.translate(w / 2 - view.x * scale, h / 2 - view.y * scale);
  ctx.scale(scale, scale);

  drawClouds(ctx, t, false);

  // Birds
  for (const b of BIRDS) {
    const bx = ((b.x + b.sp * t + 900) % 1800 + 1800) % 1800 - 900;
    const flap = Math.sin(t * 8 + b.ph) * 5;
    ctx.strokeStyle = '#2b3a55';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(bx - 10, b.y - flap);
    ctx.quadraticCurveTo(bx - 4, b.y - 4, bx, b.y);
    ctx.quadraticCurveTo(bx + 4, b.y - 4, bx + 10, b.y - flap);
    ctx.stroke();
  }

  // Valley floor far below + the pillar you build on
  ctx.fillStyle = '#5fae69';
  ctx.fillRect(-3000, 700, 6000, 3000);
  const pw = 260;
  const pg = ctx.createLinearGradient(-pw / 2, 0, pw / 2, 0);
  pg.addColorStop(0, '#8a6a52'); pg.addColorStop(0.5, '#a9856a'); pg.addColorStop(1, '#7a5c46');
  ctx.fillStyle = pg;
  ctx.fillRect(-pw / 2, 0, pw, 1200);
  ctx.fillStyle = 'rgba(0,0,0,0.08)';
  for (let y = 40; y < 1200; y += 46) ctx.fillRect(-pw / 2, y, pw, 4);
  ctx.fillStyle = '#58c25f';
  roundRect(ctx, -pw / 2 - 8, -4, pw + 16, 18, 8); ctx.fill();
  ctx.fillStyle = '#3f9a47';
  for (let x = -pw / 2; x < pw / 2; x += 14) { ctx.beginPath(); ctx.moveTo(x, 12); ctx.lineTo(x + 7, 22); ctx.lineTo(x + 14, 12); ctx.fill(); }

  // Glue blobs
  ctx.fillStyle = 'rgba(80,190,75,0.9)';
  for (const st of g.sticks || []) {
    const r = 5 + Math.min(4, Math.hypot(st.wa.x - st.wb.x, st.wa.y - st.wb.y) * 0.4);
    ctx.beginPath(); ctx.ellipse((st.wa.x + st.wb.x) / 2, (st.wa.y + st.wb.y) / 2, r * 1.8, r, st.a.angle, 0, 7); ctx.fill();
  }

  // Blocks
  const gusting = g.wind && (g.wind.warn > 0 || g.wind.active > 0);
  for (const b of g.blocks || []) {
    if (b.stk.lost) continue;
    drawBlock(ctx, b.position.x, b.position.y, b.angle, b.stk, mood(b, g, gusting), b.velocity, t);
  }

  // Crane + held block
  if (!opts.card && g.hook && (g.state === 'playing')) {
    const hk = g.hook;
    const topY = view.y - h / 2 / scale - 10;
    ctx.strokeStyle = '#3b3b48';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(hk.x * 0.15, topY); ctx.lineTo(hk.x, hk.y); ctx.stroke();
    ctx.fillStyle = '#ffb429';
    roundRect(ctx, hk.x - 16, hk.y - 6, 32, 12, 4); ctx.fill();
    ctx.fillStyle = '#3b3b48';
    ctx.fillRect(hk.x - 14, hk.y + 4, 4, 10); ctx.fillRect(hk.x + 10, hk.y + 4, 4, 10);
    if (hk.ready && g.next) {
      const sp = g.next;
      const sway = Math.cos(g.hook.phase) * 0.06;
      drawBlock(ctx, hk.x, hk.y + sp.h / 2 + 14, sway, { ...sp, scale: 1, blink: 2 }, 'held', { x: 0, y: 0 }, t);
      // Drop guide
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.setLineDash([6, 10]);
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(hk.x, hk.y + sp.h + 18); ctx.lineTo(hk.x, -g.height * PX_PER_M); ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // Particles
  for (const p of g.particles || []) {
    const a = 1 - p.t / p.life;
    ctx.globalAlpha = Math.max(0, a);
    ctx.fillStyle = p.color;
    if (p.kind === 'confetti') {
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); ctx.restore();
    } else if (p.kind === 'bubble') {
      ctx.strokeStyle = p.color; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, 7); ctx.stroke();
    } else {
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.6 + a * 0.6), 0, 7); ctx.fill();
    }
  }
  ctx.globalAlpha = 1;

  drawClouds(ctx, t, true);

  // Height marker
  if (g.peak > 0.5) {
    const y = -g.peak * PX_PER_M;
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.setLineDash([4, 6]);
    ctx.lineWidth = 1.5 / Math.max(scale, 0.3);
    ctx.beginPath(); ctx.moveTo(-pw, y); ctx.lineTo(pw, y); ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();

  // ---- screen space: wind streaks, quips
  const windK = g.windAt ? g.windAt(altM) : 0;
  if (Math.abs(windK) > 0.01) {
    const n = Math.min(40, Math.abs(windK) * 220);
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 2;
    const r = mulberry32(7);
    for (let i = 0; i < n; i++) {
      const yy = r() * h;
      const len = 40 + r() * 80;
      const sp = (300 + r() * 500) * Math.sign(windK);
      const xx = ((r() * w + t * sp) % (w + 200) + w + 200) % (w + 200) - 100;
      ctx.beginPath(); ctx.moveTo(xx, yy); ctx.lineTo(xx - len * Math.sign(windK), yy); ctx.stroke();
    }
  }

  if (!opts.card) {
    for (const q of g.quips || []) drawQuip(ctx, q, toSX(q.x), toSY(q.y) - 34, w, h);
  }
}

function drawClouds(ctx, t, front) {
  for (const c of CLOUDS) {
    if (c.front !== front) continue;
    const x = ((c.x + c.drift * t + 1000) % 2000 + 2000) % 2000 - 1000;
    ctx.fillStyle = front ? 'rgba(255,255,255,0.62)' : 'rgba(255,255,255,0.9)';
    ctx.beginPath();
    for (const [px, py, r] of c.puffs) { ctx.moveTo(x + px * c.s + r * c.s, c.y + py * c.s); ctx.arc(x + px * c.s, c.y + py * c.s, r * c.s, 0, 7); }
    ctx.fill();
  }
}

function mood(b, g, gusting) {
  const s = b.stk;
  if (g.state === 'ending' || g.state === 'over') return b.speed > 1.5 ? 'scared' : 'dazed';
  if (b.speed > 4.5) return 'scared';
  if (!s.landed) return 'falling';
  if (gusting && -b.position.y / PX_PER_M > 4) return 'nervous';
  if (s.type === 'fizz' && s.scale < 0.95 && s.scale > 0.56) return 'worried';
  if (s.stable > 600) return 'sleepy';
  return 'calm';
}

export function drawBlock(ctx, x, y, angle, s, md, vel, t) {
  const T = TYPES[s.type];
  const bw = s.w * s.scale, bh = s.h * s.scale;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  // body
  ctx.fillStyle = T.color;
  ctx.strokeStyle = T.dark;
  ctx.lineWidth = 3;
  const r = Math.min(8, bh * 0.25);
  roundRect(ctx, -bw / 2, -bh / 2, bw, bh, r);
  ctx.fill();
  ctx.stroke();
  // shine
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  roundRect(ctx, -bw / 2 + 4, -bh / 2 + 3, bw - 8, Math.max(3, bh * 0.22), r * 0.6);
  ctx.fill();
  // personality details
  if (s.type === 'brick' && bw > 60) {
    ctx.strokeStyle = 'rgba(0,0,0,0.12)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-bw / 2 + 6, bh * 0.15); ctx.lineTo(bw / 2 - 6, bh * 0.15); ctx.stroke();
  } else if (s.type === 'gummy') {
    ctx.fillStyle = T.color;
    const drip = 4 + Math.sin(t * 2 + s.blink) * 2;
    ctx.beginPath(); ctx.ellipse(-bw * 0.25, bh / 2 + drip * 0.5, 4, drip, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(bw * 0.3, bh / 2 + 2, 3, 4, 0, 0, 7); ctx.fill();
  } else if (s.type === 'boing') {
    ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 2;
    for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.arc(i * bw * 0.25, bh * 0.32, 3, 0, 7); ctx.stroke(); }
  } else if (s.type === 'anvil') {
    ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.font = `bold ${Math.round(bh * 0.32)}px sans-serif`; ctx.textAlign = 'center';
    ctx.fillText('1T', 0, bh * 0.42);
  } else if (s.type === 'butter') {
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath(); ctx.ellipse(bw * 0.28, -bh * 0.05, 6, 3, -0.3, 0, 7); ctx.fill();
  }
  drawFace(ctx, bw, bh, md, vel, angle, t + s.blink, s.type);
  ctx.restore();
}

function drawFace(ctx, bw, bh, md, vel, angle, t, type) {
  const es = Math.max(2.5, Math.min(bh * 0.17, bw * 0.12, 7.5));
  const ex = Math.min(bw * 0.2, 18), ey = -bh * 0.08;
  // pupils look along velocity (in body space)
  const ca = Math.cos(-angle), sa = Math.sin(-angle);
  let lx = (vel.x * ca - vel.y * sa), ly = (vel.x * sa + vel.y * ca);
  const lm = Math.hypot(lx, ly) || 1;
  const look = Math.min(1, lm / 3);
  lx = (lx / lm) * look * es * 0.45; ly = (ly / lm) * look * es * 0.45;
  const blink = (t % 3.7) < 0.12;

  ctx.fillStyle = '#fff';
  ctx.strokeStyle = 'rgba(0,0,0,0.75)';
  ctx.lineWidth = 1.6;
  const eye = (cx) => {
    if (md === 'sleepy' || blink) {
      ctx.beginPath(); ctx.moveTo(cx - es, ey); ctx.quadraticCurveTo(cx, ey + es * 0.6, cx + es, ey); ctx.stroke(); return;
    }
    if (md === 'held') {
      ctx.beginPath(); ctx.moveTo(cx - es, ey + es * 0.3); ctx.quadraticCurveTo(cx, ey - es, cx + es, ey + es * 0.3); ctx.stroke(); return;
    }
    if (md === 'dazed') {
      ctx.beginPath(); ctx.moveTo(cx - es * 0.7, ey - es * 0.7); ctx.lineTo(cx + es * 0.7, ey + es * 0.7);
      ctx.moveTo(cx + es * 0.7, ey - es * 0.7); ctx.lineTo(cx - es * 0.7, ey + es * 0.7); ctx.stroke(); return;
    }
    const big = md === 'scared' || md === 'falling' ? 1.3 : md === 'nervous' || md === 'worried' ? 1.12 : 1;
    ctx.beginPath(); ctx.arc(cx, ey, es * big, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#1d1d26';
    const pr = md === 'scared' ? es * 0.35 : es * 0.5;
    ctx.beginPath(); ctx.arc(cx + lx, ey + ly, pr, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff';
  };
  eye(-ex); eye(ex);

  // mouth
  const my = bh * 0.2, mw = Math.min(bw * 0.14, 10);
  ctx.strokeStyle = 'rgba(0,0,0,0.75)';
  ctx.fillStyle = '#5a1f2a';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  if (md === 'scared' || md === 'falling') { ctx.ellipse(0, my, mw * 0.5, mw * 0.6, 0, 0, 7); ctx.fill(); }
  else if (md === 'nervous' || md === 'worried') { ctx.moveTo(-mw, my); for (let i = 1; i <= 4; i++) ctx.lineTo(-mw + (i * mw) / 2, my + (i % 2 ? -2 : 2)); ctx.stroke(); }
  else if (md === 'dazed') { ctx.moveTo(-mw, my + 2); ctx.quadraticCurveTo(0, my - 4, mw, my + 2); ctx.stroke(); }
  else if (md === 'sleepy') { ctx.arc(0, my, mw * 0.25, 0, 7); ctx.stroke(); }
  else { ctx.moveTo(-mw, my - 1); ctx.quadraticCurveTo(0, my + (md === 'held' ? 7 : 4), mw, my - 1); ctx.stroke(); }
  if (type === 'boing' && md !== 'scared') { // blush
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath(); ctx.arc(-ex - es, my - 2, es * 0.5, 0, 7); ctx.arc(ex + es, my - 2, es * 0.5, 0, 7); ctx.fill();
  }
}

function drawQuip(ctx, q, x, y, w, h) {
  const a = Math.min(1, q.t * 6, (q.life - q.t) * 3);
  if (a <= 0) return;
  x = Math.max(70, Math.min(w - 70, x));
  y = Math.max(60, Math.min(h - 40, y - q.t * 8));
  ctx.save();
  ctx.globalAlpha = a;
  ctx.font = '600 15px "Baloo 2", system-ui, sans-serif';
  const tw = ctx.measureText(q.text).width;
  const pw = tw + 22, ph = 30;
  const pop = 1 + Math.max(0, 0.25 - q.t) * 1.6;
  ctx.translate(x, y);
  ctx.scale(pop, pop);
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = q.color;
  ctx.lineWidth = 2.5;
  roundRect(ctx, -pw / 2, -ph / 2, pw, ph, 14);
  ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-6, ph / 2 - 1); ctx.lineTo(0, ph / 2 + 9); ctx.lineTo(6, ph / 2 - 1); ctx.fill();
  ctx.fillStyle = q.color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(q.text, 0, 1);
  ctx.restore();
}

export function roundRect(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
