// Weekly "tallest tower" board. Uses a cloud API when VITE_LEADERBOARD_URL is set at build time,
// and always keeps a device-local board so the game works offline / without a backend.
const API = (import.meta.env.VITE_LEADERBOARD_URL || '').replace(/\/$/, '');
export const isGlobal = !!API;

const localKey = (week) => `sts:board:${week}`;

function readLocal(week) {
  try { return JSON.parse(localStorage.getItem(localKey(week)) || '[]'); } catch { return []; }
}

function writeLocal(week, entry) {
  const list = readLocal(week);
  list.push(entry);
  list.sort((a, b) => b.height - a.height);
  localStorage.setItem(localKey(week), JSON.stringify(list.slice(0, 10)));
}

export function personalBest(week) {
  return Number(localStorage.getItem(`sts:best:${week}`) || 0);
}

export async function fetchBoard(week) {
  if (API) {
    try {
      const r = await fetch(`${API}/scores?week=${encodeURIComponent(week)}`);
      if (r.ok) return { global: true, entries: (await r.json()).entries || [] };
    } catch {}
  }
  return { global: false, entries: readLocal(week) };
}

/** Returns { best: boolean, rank?: number } */
export async function submitScore(week, name, height) {
  const prev = personalBest(week);
  const best = height > prev;
  if (best) localStorage.setItem(`sts:best:${week}`, String(height));
  writeLocal(week, { name, height, ts: Date.now() });
  let rank;
  if (API && best) {
    try {
      const r = await fetch(`${API}/scores`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ week, name, height, player: playerId() }),
      });
      if (r.ok) rank = (await r.json()).rank;
    } catch {}
  }
  return { best, rank };
}

export function playerId() {
  let id = localStorage.getItem('sts:pid');
  if (!id) { id = crypto.randomUUID?.() || String(Math.random()).slice(2); localStorage.setItem('sts:pid', id); }
  return id;
}
