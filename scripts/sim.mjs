// Headless balance check: a simple bot plays N games and reports peak heights.
// Usage: node scripts/sim.mjs [games] [aimNoise] [onlyType]
import { Game } from '../src/game.js';
import { nextBlockSpec, TYPES } from '../src/blocks.js';

const games = Number(process.argv[2] || 12);
const noise = Number(process.argv[3] || 6);
const only = process.argv[4];
const specFn = only
  ? (rng) => { const [w, h] = TYPES[only].size(rng); return { type: only, w: Math.round(w), h: Math.round(h), quip: '' }; }
  : nextBlockSpec;

const results = [];
for (let s = 0; s < games; s++) {
  const g = new Game({});
  g.start({ mode: 'sim', seed: 1000 + s, weekKey: 'sim', specFn });
  if (process.env.NOWIND) g.windAt = () => 0;
  let aim = null, steps = 0;
  while (g.state !== 'over' && steps < 60 * 60 * 10) {
    if (g.state === 'playing' && g.hook.ready) {
      if (aim === null) { const top = g.topBlock(); aim = (top ? top.position.x * Number(process.env.AIMK || 0.7) : 0) + (Math.random() - 0.5) * 2 * noise; }
      if (Math.abs(g.hook.x - aim) < 3) { g.drop(); aim = null; }
    }
    g.update(1 / 60);
    steps++;
  }
  results.push({ h: g.peak.toFixed(1), drops: g.dropped, cause: g.result?.cause || 'timeout' });
}
const hs = results.map((r) => Number(r.h)).sort((a, b) => a - b);
console.log(results.map((r) => `${r.h}m/${r.drops}/${r.cause}`).join('  '));
console.log('median', hs[hs.length >> 1], 'max', hs[hs.length - 1]);
