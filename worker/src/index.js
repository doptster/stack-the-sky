// Stack the Sky — weekly leaderboard API (Cloudflare Worker + KV).
//   GET  /scores?week=2026-W49        -> { entries: [{ name, height }] }
//   POST /scores { week, name, height, player } -> { rank }
// One entry per player per week (their best). Top 100 kept.

const MAX_ENTRIES = 100;
const WEEK_RE = /^\d{4}-W\d{2}$/;

export default {
  async fetch(req, env) {
    const origin = env.ALLOWED_ORIGIN || '*';
    const cors = {
      'access-control-allow-origin': origin,
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-headers': 'content-type',
    };
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } });
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });

    const url = new URL(req.url);
    if (url.pathname !== '/scores') return json({ error: 'not found' }, 404);

    if (req.method === 'GET') {
      const week = url.searchParams.get('week') || '';
      if (!WEEK_RE.test(week)) return json({ error: 'bad week' }, 400);
      const entries = (await env.SCORES.get(`week:${week}`, 'json')) || [];
      return json({ entries: entries.map(({ name, height }) => ({ name, height })) }, 200);
    }

    if (req.method === 'POST') {
      let body;
      try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
      const week = String(body.week || '');
      const height = Math.round(Number(body.height) * 10) / 10;
      const player = String(body.player || '').slice(0, 64);
      const name = String(body.name || 'Anonymous Stacker').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16) || 'Anonymous Stacker';
      if (!WEEK_RE.test(week) || week !== currentWeek()) return json({ error: 'week closed' }, 400);
      if (!Number.isFinite(height) || height <= 0 || height > 500 || !player) return json({ error: 'bad score' }, 400);

      const key = `week:${week}`;
      const entries = (await env.SCORES.get(key, 'json')) || [];
      const mine = entries.find((e) => e.player === player);
      if (mine) { if (height > mine.height) { mine.height = height; mine.name = name; mine.ts = Date.now(); } else mine.name = name; }
      else entries.push({ player, name, height, ts: Date.now() });
      entries.sort((a, b) => b.height - a.height || a.ts - b.ts);
      const top = entries.slice(0, MAX_ENTRIES);
      await env.SCORES.put(key, JSON.stringify(top), { expirationTtl: 60 * 60 * 24 * 120 });
      const idx = top.findIndex((e) => e.player === player);
      return json({ rank: idx >= 0 ? idx + 1 : null });
    }
    return json({ error: 'method not allowed' }, 405);
  },
};

function currentWeek(d = new Date()) {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const year = t.getUTCFullYear();
  const week = Math.ceil(((t - new Date(Date.UTC(year, 0, 1))) / 86400000 + 1) / 7);
  return `${year}-W${String(week).padStart(2, '0')}`;
}
