# Stack the Sky ☁️🧱

A physics stacking game where every block has a personality. Tap to drop a block from the swinging crane and build a tower up through the clouds before the wind knocks it down.

**Play:** https://doptster.github.io/stack-the-sky/

## The blocks

| Block | Personality |
| --- | --- |
| 🧱 **Bricky** | Dependable. Mostly. Sometimes shows up as a long plank. |
| 🟩 **Gummy** | Sticky: glues itself to whatever it settles on. Pull too hard and it tears. |
| 🩷 **Boing** | Extremely bouncy. Sorry in advance. |
| 🫧 **Fizz** | Shrinks after it lands, so the tower above it sinks. |
| ⚓ **Anvil** | Tiny, heavy, unbothered. |
| 🧈 **Butter** | Almost no friction. Pure chaos. |

Every block has a face that reacts: it panics while falling, gets nervous in gusts, dozes off when settled, and screams when it falls off.

## Rules

- Tap, click, or press **Space** to drop.
- You have 3 lives. A life is lost only when **the block you just dropped** falls off. Blocks knocked off by others don't cost a life; they just complain.
- If the tower collapses to under half its best height, the run ends.
- From 8 m, the wind picks up. Gusts are announced about 2 s before they hit, and they grow stronger the higher you build.
- Every 15 m you get one life back (up to 3).
- Height zones: Backyard → Rooftops → Bird Zone → Cloud Layer (35 m) → Jet Stream → Stratosphere → Space-ish.

## Hooks

- **Funny failures:** blocks quip as they land and fall, game-over headlines are randomized, and the caption blames the right culprit ("Cause of death: Butter. Obviously.").
- **Screenshots made for sharing:** each run makes a 1080×1350 card. After a collapse it's a **Before / After** split. **Share** uses the native share sheet on phones; on desktop it saves the image and copies the caption.
- **Weekly "tallest tower" competition:** the Weekly Sky uses a seed based on the ISO week, so everyone gets the same blocks and gusts until Monday 00:00 UTC. Scores go to a global board when one is configured (see below), and are always also kept on the device.

## Development

```bash
npm install
npm run dev        # local dev server
npm run build      # production build -> dist/
npm run sim        # headless balance check: a bot plays games and reports heights
```

`npm run sim -- <games> <aimNoise> [onlyType]` runs the physics in Node without a browser. Use it when tuning block properties in `src/blocks.js` or wind in `src/game.js`. Env vars: `NOWIND=1` turns wind off, and `AIMK=1` makes the bot aim straight at the top block.

### Layout

```
src/game.js         physics world, crane, wind, glue, shrink, scoring, collapse detection
src/blocks.js       block personalities, sizes, quips, weekly block mix
src/render.js       canvas renderer: sky by altitude, clouds, faces, quips
src/share.js        share-card generator and captions
src/leaderboard.js  weekly board: cloud API if configured, device board always
src/audio.js        procedural Web Audio sound effects (no asset files)
worker/             Cloudflare Worker + KV for the global weekly leaderboard
```

## Deploy (GitHub Pages)

Every push to `main` builds the game and deploys it with `.github/workflows/deploy.yml`.
One-time setup: **Settings → Pages → Build and deployment → Source: GitHub Actions**.

## Global leaderboard (optional, Cloudflare)

Without a backend the board is per-device. To make it global:

```bash
cd worker
npx wrangler login
npx wrangler kv namespace create SCORES     # paste the printed id into wrangler.toml
npx wrangler deploy                         # prints your worker URL
```

Then in GitHub, go to **Settings → Secrets and variables → Actions → Variables** and add `LEADERBOARD_URL` set to the worker URL. Re-run the deploy workflow.
For production, set `ALLOWED_ORIGIN` in `wrangler.toml` to your Pages origin.

The worker keeps each player's best score per week, top 100 entries, and accepts scores only for the current week. Scores are submitted by the client, so a determined cheater could post a fake height. Add server-side replay validation before offering real prizes.
