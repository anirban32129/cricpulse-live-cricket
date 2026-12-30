# CricPulse — Free Live Cricket Scoreboard

A zero-dependency Node.js web app built specifically to get the most out of **free-tier cricket APIs** (100 requests/day) without burning quota per user.

## How It Works

```
Cricket API (CricketData.org / Highlightly)
        │  (server polls once per TTL & enforces daily cap)
        ▼
  server.mjs (shared cache in data/cache.json)
        │  (unlimited concurrent users read cached JSON)
        ▼
  Browser UI (public/)
```

- **Zero-key Demo Mode:** Starts immediately with simulated live ball-by-ball cricket matches (scores, wickets, CRR/RRR, scorecards, worm chart, commentary, results, fixtures).
- **Smart 5-Min Match-Window Polling:** Refreshes every **5 minutes (`300s`)** during live play (`100 free hits × 5 min ≈ 8.3 hrs/day` — covers a full T20, IPL double-header, Test day, or ODI) and sleeps at `0 req/hr` outside match hours.
- **Priority Order:** **India national team** > **IPL** > **Peak overlap window** (most unique teams playing simultaneously). All overlapping live matches share **1 API request per tick**.
- **Drop-in Free API Keys:** Add a free key from [CricketData.org](https://cricketdata.org/pricing/) or [Highlightly](https://highlightly.net/cricket-api/) to `.env` — the server auto-detects it and protects your 100/day limit.
- **Persistent Quota Guard:** Tracks `hitsToday` / `dailyLimit` in `data/cache.json`, backs off on errors, and respects a 15s cooldown on manual refreshes.

## Quick Start

```bash
cd live-cricket-app
npm start
```

Open `http://localhost:3000`.

### Connect a Free Live API Key

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Add **one** free key:
   ```env
   CRICKETDATA_API_KEY=your_free_key_here
   # or:
   HIGHLIGHTLY_API_KEY=your_free_key_here
   ```
3. Restart `npm start`.

## Tests

```bash
npm test
```

## Free Hosting Options

- **Render / Railway / Fly.io** — deploy this folder directly using `npm start` (or the included `Dockerfile`).
- **Google Cloud Run** — deploy from source using the included `Dockerfile`.

Set `CRICKETDATA_API_KEY` or `HIGHLIGHTLY_API_KEY` in your host's environment variables (never commit `.env`).
