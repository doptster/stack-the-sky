import Matter from 'matter-js';
import { mulberry32, pick, range } from './rng.js';
import { TYPES, LOST_QUIPS, GUST_QUIPS, nextBlockSpec } from './blocks.js';

const { Engine, Bodies, Body, Composite, Events, Vector } = Matter;

export const PX_PER_M = 40; // world units per "meter"
const STEP_MS = 1000 / 60;
const SUBSTEPS = 3; // smaller physics steps keep tall stacks from jittering apart
const LOST_Y = 900;
const PLATFORM_W = 260;
const FIZZ_MIN = 0.7;

export const ZONES = [
  { m: 0, name: 'The Backyard' },
  { m: 8, name: 'Rooftops' },
  { m: 20, name: 'Bird Zone' },
  { m: 35, name: 'The Cloud Layer' },
  { m: 60, name: 'Jet Stream' },
  { m: 95, name: 'Stratosphere' },
  { m: 140, name: 'Space-ish' },
  { m: 200, name: 'Definitely Space' },
];

export function zoneAt(m) {
  let z = ZONES[0];
  for (const zz of ZONES) if (m >= zz.m) z = zz;
  return z;
}

const toLocal = (b, p) => Vector.rotate(Vector.sub(p, b.position), -b.angle);
const toWorld = (b, l) => Vector.add(b.position, Vector.rotate(l, b.angle));

// Pull two bodies' velocities toward each other (momentum-conserving), damping slide and spin between them.
function weld(a, b, k) {
  if (b.isStatic) {
    Body.setVelocity(a, Vector.mult(a.velocity, 1 - k));
    Body.setAngularVelocity(a, a.angularVelocity * (1 - k));
    return;
  }
  const ma = a.mass, mb = b.mass, sum = ma + mb;
  const dv = Vector.sub(a.velocity, b.velocity);
  Body.setVelocity(a, Vector.sub(a.velocity, Vector.mult(dv, (k * mb) / sum)));
  Body.setVelocity(b, Vector.add(b.velocity, Vector.mult(dv, (k * ma) / sum)));
  const dw = a.angularVelocity - b.angularVelocity;
  Body.setAngularVelocity(a, a.angularVelocity - (dw * k * mb) / sum);
  Body.setAngularVelocity(b, b.angularVelocity + (dw * k * ma) / sum);
}

// A frozen copy of a block, shaped like a Matter body as far as the renderer cares.
const snap = (b) => ({
  position: { ...b.position }, angle: b.angle, stk: { ...b.stk }, velocity: { x: 0, y: 0 }, speed: 0,
  bounds: { min: { ...b.bounds.min }, max: { ...b.bounds.max } },
});

export class Game {
  /** hooks: { sfx(name, opts), zone(zone), over(result), lifeLost(lives) } */
  constructor(hooks = {}) {
    this.hooks = hooks;
    this.state = 'idle';
  }

  start({ mode, seed, weekKey, specFn = nextBlockSpec }) {
    this.specFn = specFn;
    this.mode = mode;
    this.weekKey = weekKey;
    this.engine = Engine.create();
    this.engine.positionIterations = 10;
    this.engine.velocityIterations = 8;
    this.engine.gravity.y = 1;
    this.world = this.engine.world;

    this.rng = mulberry32(seed);
    this.windRng = mulberry32(seed ^ 0x9e3779b9);
    this.fxRng = mulberry32((seed * 31) ^ 0x1234567);

    this.platform = Bodies.rectangle(0, 1000, PLATFORM_W, 2000, {
      isStatic: true, friction: 1, frictionStatic: 1.5, label: 'platform',
    });
    Composite.add(this.world, this.platform);

    this.blocks = [];
    this.sticks = []; // soft welds: { a, b, la, lb, wa, wb }
    this.stuckPairs = new Set();
    this.pendingSticks = [];
    this.index = 0;
    this.queue = [specFn(this.rng, 0), specFn(this.rng, 1)];
    this.index = 2;
    this.lives = 3;
    this.dropped = 0;
    this.lostCount = 0;
    this.lostByType = {};
    this.lastLost = null;
    this.peak = 0;
    this.height = 0;
    this.top = 0;
    this.t = 0;
    this.slowmo = 1;
    this.collapseTimer = 0;
    this.overTimer = 0;
    this.zone = ZONES[0];
    this.hook = { x: 0, y: -320, phase: 0, vx: 0, ready: true, cooldown: 0, current: null };
    this.wind = { breeze: 0, gust: 0, gustDir: 1, warn: 0, active: 0, next: 9, strength: 0 };
    this.particles = [];
    this.quips = [];
    this.cam = { x: 0, y: -220, zoom: 1 };
    this.state = 'playing';
    this.result = null;
    this.snapshot = [];
    this.acc = 0;

    Events.on(this.engine, 'collisionStart', (e) => this.onCollide(e));
  }

  get next() { return this.queue[0]; }

  drop() {
    if (this.state !== 'playing' || !this.hook.ready) return false;
    const spec = this.queue.shift();
    this.queue.push(this.specFn(this.rng, this.index++));
    const T = TYPES[spec.type];
    const b = Bodies.rectangle(this.hook.x, this.hook.y + spec.h / 2 + 14, spec.w, spec.h, {
      ...T.body,
      chamfer: { radius: Math.min(4, spec.h * 0.12) },
      frictionAir: 0.025,
      label: 'block',
    });
    b.stk = {
      ...spec, scale: 1, landed: false, landedAt: 0, stable: 0, lost: false, sticks: 0,
      id: this.dropped, born: this.t, blink: range(this.fxRng, 1, 4),
    };
    Body.setVelocity(b, { x: 0, y: 1.5 });
    Composite.add(this.world, b);
    this.blocks.push(b);
    this.dropped++;
    this.hook.ready = false;
    this.hook.cooldown = 0.55;
    this.hook.current = b;
    this.hooks.sfx?.('drop');
    return true;
  }

  onCollide(e) {
    for (const p of e.pairs) {
      const a = p.bodyA, b = p.bodyB;
      const rel = Vector.magnitude(Vector.sub(a.velocity, b.velocity));
      const sup = p.collision.supports?.[0] || Vector.mult(Vector.add(a.position, b.position), 0.5);
      for (const [x, other] of [[a, b], [b, a]]) {
        if (!x.stk || x.stk.lost) continue;
        if (!x.stk.landed) {
          x.stk.landed = true;
          x.stk.landedAt = this.t;
          if (this.fxRng() < 0.45) this.say(x, x.stk.quip, TYPES[x.stk.type].dark);
        }
        if (x.stk.type === 'gummy' && x.stk.sticks < 4 && (other.stk || other === this.platform)) {
          this.pendingSticks.push([x, other, { x: sup.x, y: sup.y }]);
        }
      }
      if (rel > 2.5) {
        const type = (a.stk || b.stk)?.type;
        this.puff(sup.x, sup.y, Math.min(14, 3 + rel * 1.5), type === 'gummy' ? '#8de58a' : '#ffffff');
        this.hooks.sfx?.(type === 'boing' && (a.stk?.type === 'boing' || b.stk?.type === 'boing') ? 'boing' : (type === 'gummy' ? 'splat' : (a.stk?.type === 'anvil' || b.stk?.type === 'anvil') ? 'clank' : 'thud'), { v: rel });
      }
    }
  }

  // Glue sets only once the two blocks have settled against each other; welding mid-impact yanks towers apart.
  makeSticks() {
    const keep = [];
    for (const c of this.pendingSticks) {
      if (Array.isArray(c)) { // fresh contact: remember the touch point in both bodies' local frames
        const [g, other, s] = c;
        const key = [g.id, other.id].sort().join(':');
        if (this.stuckPairs.has(key) || keep.some((k) => k.key === key)) continue;
        keep.push({ g, other, key, t0: this.t, la: toLocal(g, s), lb: toLocal(other, s) });
        continue;
      }
      const { g, other, key } = c;
      if (g.stk.lost || other.stk?.lost || this.stuckPairs.has(key) || g.stk.sticks >= 4) continue;
      const wa = toWorld(g, c.la), wb = toWorld(other, c.lb);
      if (Vector.magnitude(Vector.sub(wa, wb)) > 6 || this.t - c.t0 > 3) continue; // slid apart: no glue
      const rel = Vector.magnitude(Vector.sub(g.velocity, other.velocity));
      if (this.t - c.t0 < 0.25 || rel > 0.5) { keep.push(c); continue; }
      this.stuckPairs.add(key);
      g.stk.sticks++;
      const mid = Vector.mult(Vector.add(wa, wb), 0.5);
      this.sticks.push({ a: g, b: other, key, la: toLocal(g, mid), lb: toLocal(other, mid), wa: mid, wb: mid });
    }
    this.pendingSticks = keep;
  }

  removeStick(s, rip) {
    this.stuckPairs.delete(s.key);
    if (s.a.stk) s.a.stk.sticks = Math.max(0, s.a.stk.sticks - 1);
    if (rip) {
      const p = s.wa;
      this.puff(p.x, p.y, 8, '#8de58a');
      this.hooks.sfx?.('rip');
      if (this.fxRng() < 0.6) this.say(s.a, pick(this.fxRng, ['*rip*', 'it\'s not you, it\'s physics', 'unstuck!']), '#3a9636');
    }
  }

  say(body, text, color = '#333') {
    if (this.quips.length > 3) this.quips.shift();
    this.quips.push({ body, text, color, t: 0, life: 2.4, x: body.position.x, y: body.position.y });
  }

  puff(x, y, n, color) {
    for (let i = 0; i < n; i++) {
      const a = this.fxRng() * Math.PI * 2, s = range(this.fxRng, 0.5, 2.6);
      this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 0.6, life: range(this.fxRng, 0.4, 0.9), t: 0, size: range(this.fxRng, 3, 8), color, kind: 'puff' });
    }
  }

  confetti(x, y) {
    const cols = ['#ff6fb5', '#ffd84a', '#55b8ff', '#6fd36a', '#ef7d4f', '#ffffff'];
    for (let i = 0; i < 60; i++) {
      const a = -Math.PI / 2 + (this.fxRng() - 0.5) * 2.2, s = range(this.fxRng, 3, 9);
      this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: range(this.fxRng, 1.2, 2.2), t: 0, size: range(this.fxRng, 4, 8), color: pick(this.fxRng, cols), kind: 'confetti', rot: this.fxRng() * 6 });
    }
  }

  update(dtSec) {
    if (this.state === 'idle') return;
    this.acc += Math.min(dtSec, 0.1) * this.slowmo;
    let steps = 0;
    while (this.acc >= STEP_MS / 1000 && steps < 6) {
      this.step(STEP_MS / 1000);
      this.acc -= STEP_MS / 1000;
      steps++;
    }
    this.updateCamera(dtSec);
  }

  windAt(altM) {
    const f = Math.min(1, Math.max(0, (altM - 2) / 16));
    return (this.wind.breeze + this.wind.gust * this.wind.gustDir) * f;
  }

  step(dt) {
    this.t += dt;
    const h = this.hook, W = this.wind;

    // --- Crane swing: faster the higher you go.
    const speed = 1.5 + Math.min(this.peak / 45, 1.7);
    const amp = 135;
    h.phase += speed * dt;
    h.x = Math.sin(h.phase) * amp;
    h.vx = Math.cos(h.phase) * amp * speed;
    const targetY = -Math.max(this.height, this.top - 0.5) * PX_PER_M - 240;
    h.y += (targetY - h.y) * Math.min(1, dt * 2.5);
    if (!h.ready && this.state === 'playing') {
      h.cooldown -= dt;
      const c = h.current;
      const settled = !c || c.stk.lost || c.stk.landed;
      if ((settled && h.cooldown <= 0) || h.cooldown < -2.2) { h.ready = true; h.current = null; }
    }

    // --- Wind: a breeze that grows with height, plus telegraphed gusts.
    const hm = this.peak;
    const breezeTarget = hm < 15 ? 0 : Math.min(0.045, (hm - 15) * 0.001) * Math.sin(this.t * 0.17 + 1.3);
    W.breeze += (breezeTarget - W.breeze) * dt * 0.5;
    if (hm > 8 && this.state === 'playing') {
      if (W.active > 0) {
        W.active -= dt;
        const k = Math.sin(Math.PI * Math.max(0, 1 - W.active / 1.8));
        W.gust = W.strength * k;
        if (W.active <= 0) { W.gust = 0; W.next = range(this.windRng, 7, 12) - Math.min(4, hm / 30); }
      } else if (W.warn > 0) {
        W.warn -= dt;
        if (W.warn <= 0) {
          W.active = 1.8;
          this.hooks.sfx?.('wind');
          const top = this.topBlock();
          if (top && this.fxRng() < 0.5) this.say(top, pick(this.fxRng, GUST_QUIPS), '#2a5aa0');
        }
      } else {
        W.next -= dt;
        if (W.next <= 0) {
          W.warn = 1.8;
          W.gustDir = this.windRng() < 0.5 ? -1 : 1;
          W.strength = Math.min(0.18, 0.03 + (hm - 8) * 0.0013);
        }
      }
    }

    for (let i = 0; i < SUBSTEPS; i++) {
      for (const b of this.blocks) {
        if (b.stk.lost) continue;
        const k = this.windAt(-b.position.y / PX_PER_M);
        if (k) Body.applyForce(b, b.position, { x: b.area * 1e-6 * k, y: 0 });
      }
      Engine.update(this.engine, STEP_MS / SUBSTEPS);
    }
    this.makeSticks();

    // --- Glue: a soft weld that bleeds off relative motion (never adds energy), and tears if pulled apart.
    for (let i = this.sticks.length - 1; i >= 0; i--) {
      const s = this.sticks[i];
      if (s.a.stk.lost || (s.b.stk && s.b.stk.lost)) { this.removeStick(s, false); this.sticks.splice(i, 1); continue; }
      s.wa = toWorld(s.a, s.la); s.wb = toWorld(s.b, s.lb);
      if (Vector.magnitude(Vector.sub(s.wa, s.wb)) > 14) { this.removeStick(s, true); this.sticks.splice(i, 1); continue; }
      weld(s.a, s.b, 0.25);
    }

    // --- Per-block personality and bookkeeping.
    let stableTop = 0, liveTop = 0;
    for (const b of this.blocks) {
      const s = b.stk;
      if (s.lost) continue;
      if (b.position.y > LOST_Y || Math.abs(b.position.x) > 1600) { this.lose(b); continue; }
      if (s.type === 'fizz' && s.landed && this.t - s.landedAt > 1.2 && s.scale > FIZZ_MIN) {
        const f = 0.9991;
        Body.scale(b, f, f);
        s.scale *= f;
        if (this.fxRng() < 0.012) this.particles.push({ x: b.position.x + (this.fxRng() - 0.5) * s.w * s.scale, y: b.position.y, vx: 0, vy: -0.6, life: 1, t: 0, size: 3, color: '#bfe6ff', kind: 'bubble' });
      }
      const still = b.speed < 0.22 && Math.abs(b.angularVelocity) < 0.012;
      s.stable = still && s.landed ? s.stable + 1 : 0;
      const topM = -b.bounds.min.y / PX_PER_M;
      if (s.landed && b !== this.hook.current) liveTop = Math.max(liveTop, topM);
      if (s.stable > 24) stableTop = Math.max(stableTop, topM);
    }
    this.top = liveTop;
    this.height = Math.max(0, stableTop);
    if (this.state === 'playing' && this.height > this.peak) {
      const before = this.peak;
      this.peak = this.height;
      this.snapshot = this.blocks.filter((b) => !b.stk.lost && b.stk.landed).map(snap);
      const z = zoneAt(this.peak);
      if (z !== this.zone && z.m > this.zone.m) {
        this.zone = z;
        this.confetti(0, -this.peak * PX_PER_M);
        this.hooks.zone?.(z);
        this.hooks.sfx?.('zone');
      }
      if (Math.floor(this.peak / 10) > Math.floor(before / 10)) this.hooks.sfx?.('ding');
      if (Math.floor(this.peak / 15) > Math.floor(before / 15) && this.lives < 3) {
        this.lives++;
        this.hooks.bonus?.(this.lives);
      }
    }

    // --- Collapse detection: the tower is far below its peak for a while.
    if (this.state === 'playing') {
      if (this.peak > 5 && this.top < this.peak * 0.5) this.collapseTimer += dt;
      else this.collapseTimer = 0;
      if (this.collapseTimer > 1.8) this.end('collapse');
    } else if (this.state === 'ending') {
      this.overTimer += dt;
      if (this.overTimer > 1.6) {
        this.state = 'over';
        this.slowmo = 1;
        this.hooks.over?.(this.result);
      }
    }

    // --- Particles and quips.
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.t += dt;
      p.x += p.vx; p.y += p.vy;
      if (p.kind === 'confetti') { p.vy += 0.18; p.vx *= 0.98; p.rot += 0.2; }
      else if (p.kind === 'bubble') { p.vy -= 0.01; }
      else { p.vx *= 0.92; p.vy *= 0.92; }
      if (p.t > p.life) this.particles.splice(i, 1);
    }
    for (let i = this.quips.length - 1; i >= 0; i--) {
      const q = this.quips[i];
      q.t += dt;
      if (!q.body.stk?.lost || q.body.position.y < LOST_Y) { q.x = q.body.position.x; q.y = q.body.position.y; }
      if (q.t > q.life) this.quips.splice(i, 1);
    }
  }

  topBlock() {
    let best = null;
    for (const b of this.blocks) if (!b.stk.lost && b.stk.landed && (!best || b.bounds.min.y < best.bounds.min.y)) best = b;
    return best;
  }

  lose(b) {
    b.stk.lost = true;
    Composite.remove(this.world, b);
    this.lostCount++;
    this.lostByType[b.stk.type] = (this.lostByType[b.stk.type] || 0) + 1;
    this.lastLost = b.stk.type;
    this.hooks.sfx?.('fall');
    // Quip pinned near where it vanished, so you see it scream.
    const x = Math.max(-150, Math.min(150, b.position.x));
    const busy = this.quips.filter((q) => q.body.stk?.lost && q.t < q.life).length;
    const q = { body: b, text: pick(this.fxRng, LOST_QUIPS), color: '#c0392b', t: 0, life: 2.6, x, y: Math.min(this.cam.y + 160, -this.height * PX_PER_M) + busy * 44 };
    if (this.quips.length > 3) this.quips.shift();
    this.quips.push(q);
    // Only a miss costs a life: the block you just dropped falling off. Collateral losses are just funny.
    const miss = !b.stk.landed || b.stk.id === this.dropped - 1;
    if (this.state === 'playing' && miss) {
      this.lives--;
      this.hooks.lifeLost?.(this.lives);
      if (this.lives <= 0) this.end('lives');
    }
  }

  end(cause) {
    if (this.state !== 'playing') return;
    this.state = 'ending';
    this.slowmo = 0.4;
    this.overTimer = 0;
    this.hooks.sfx?.('over');
    this.result = {
      cause, mode: this.mode, weekKey: this.weekKey,
      height: Math.round(this.peak * 10) / 10,
      dropped: this.dropped, lost: this.lostCount,
      lostByType: { ...this.lostByType }, lastLost: this.lastLost,
      zone: zoneAt(this.peak).name,
      gusting: this.wind.active > 0,
    };
  }

  updateCamera(dt) {
    const c = this.cam;
    if (this.state === 'over' || this.state === 'ending') {
      // Pull back to admire the wreckage.
      const span = Math.max(9, this.peak + 3) * PX_PER_M;
      const ty = -span / 2 + 40;
      c.y += (ty - c.y) * Math.min(1, dt * 1.5);
      c.zoomTarget = span;
    } else {
      const ty = this.hook.y + 250;
      c.y += (ty - c.y) * Math.min(1, dt * 2.2);
      c.zoomTarget = 0;
    }
  }
}
