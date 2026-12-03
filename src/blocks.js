import { range, pick } from './rng.js';

export const TYPES = {
  brick: {
    name: 'Bricky', color: '#ef7d4f', dark: '#b4532c', emoji: '🧱',
    trait: 'Dependable. Mostly.',
    body: { friction: 0.8, frictionStatic: 1.2, restitution: 0.04, density: 0.0015 },
    size: (r) => (r() < 0.18 ? [range(r, 130, 160), range(r, 20, 24)] : [range(r, 64, 100), range(r, 30, 42)]),
    land: ['oof.', 'nailed it', 'hold me', 'I am load-bearing now', 'just a brick, doing brick things'],
  },
  gummy: {
    name: 'Gummy', color: '#6fd36a', dark: '#3a9636', emoji: '🟩',
    trait: 'Sticks to whatever it touches.',
    body: { friction: 1, frictionStatic: 1.5, restitution: 0, density: 0.0012 },
    size: (r) => [range(r, 52, 82), range(r, 34, 46)],
    land: ['*squelch*', "we're attached now", 'clingy? me?', 'never letting go', 'sorry, I\'m sticky'],
  },
  boing: {
    name: 'Boing', color: '#ff6fb5', dark: '#c23f84', emoji: '🩷',
    trait: 'Extremely bouncy. Sorry in advance.',
    body: { friction: 0.5, frictionStatic: 0.6, restitution: 0.82, density: 0.0009 },
    size: (r) => { const s = range(r, 44, 60); return [s * range(r, 1, 1.3), s]; },
    land: ['BOING!', 'wheee', "can't stop won't stop", 'boing boing boing', 'is this a trampoline?'],
  },
  fizz: {
    name: 'Fizz', color: '#55b8ff', dark: '#2a7fc4', emoji: '🫧',
    trait: 'Shrinks after it lands. Plan ahead.',
    body: { friction: 0.85, frictionStatic: 1, restitution: 0.04, density: 0.0013 },
    size: (r) => [range(r, 80, 110), range(r, 34, 44)],
    land: ["I'm shrinking!", 'honey, I shrunk me', 'this is fine', 'fizzzzz', 'less is more?'],
  },
  anvil: {
    name: 'Anvil', color: '#8f98ab', dark: '#5a6273', emoji: '⚓',
    trait: 'Tiny. Heavy. Unbothered.',
    body: { friction: 0.95, frictionStatic: 1.3, restitution: 0, density: 0.0045 },
    size: (r) => [range(r, 48, 60), range(r, 30, 36)],
    land: ['THUD.', 'gravity is my friend', 'I weigh a lot. emotionally too.', 'unmovable', 'clank'],
  },
  butter: {
    name: 'Butter', color: '#ffd84a', dark: '#c9a015', emoji: '🧈',
    trait: 'Zero friction. Pure chaos.',
    body: { friction: 0.04, frictionStatic: 0.06, restitution: 0.04, density: 0.0012 },
    size: (r) => [range(r, 74, 112), range(r, 26, 34)],
    land: ['slippery when existing', 'I regret nothing', 'whoops', 'spreading out', 'butter luck next time'],
  },
};

export const LOST_QUIPS = [
  'AAAAaaaa…', 'tell my mortar I loved her', 'see you at the bottom', 'I was the foundation!',
  'not like this', 'I can see my house!', 'worth it', 'gravity: 1, me: 0', 'bye bye', 'ctrl+z! CTRL+Z!',
];

export const GUST_QUIPS = ['hold on!', 'WINDY', 'my hat!', 'brace!', 'nope nope nope'];

// Mix depends on block index (not on your height) so the weekly sequence is identical for everyone.
export function nextBlockSpec(rng, index) {
  if (index < 2) return makeSpec(rng, 'brick');
  const k = Math.min(index / 40, 1);
  const weights = [
    ['brick', 34 - 12 * k], ['gummy', 14], ['boing', 9 + 3 * k], ['fizz', 8 + 7 * k],
    ['anvil', 10], ['butter', 7 + 8 * k],
  ];
  const total = weights.reduce((s, [, w]) => s + w, 0);
  let x = rng() * total;
  for (const [t, w] of weights) { x -= w; if (x <= 0) return makeSpec(rng, t); }
  return makeSpec(rng, 'brick');
}

function makeSpec(rng, type) {
  const [w, h] = TYPES[type].size(rng);
  return { type, w: Math.round(w), h: Math.round(h), quip: pick(rng, TYPES[type].land) };
}
