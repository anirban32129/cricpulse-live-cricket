import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDemoEngine } from './demoEngine.mjs';
import { fetchFromCricketData, fetchFromHighlightly } from './providers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const CACHE_FILE = path.join(DATA_DIR, 'cache.json');

// Lightweight .env loader (no external dotenv dependency)
async function loadEnvFile() {
  try {
    const raw = await fs.readFile(path.join(__dirname, '.env'), 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
      if (!(key in process.env)) {
        process.env[key] = val;
      }
    }
  } catch {
    // .env is optional
  }
}

await loadEnvFile();

export function createConfig(overrides = {}) {
  const cricketDataKey = overrides.cricketDataKey ?? process.env.CRICKETDATA_API_KEY ?? '';
  const highlightlyKey = overrides.highlightlyKey ?? process.env.HIGHLIGHTLY_API_KEY ?? '';
  let provider = (overrides.provider ?? process.env.PROVIDER ?? '').toLowerCase();

  if (!provider) {
    if (cricketDataKey) provider = 'cricketdata';
    else if (highlightlyKey) provider = 'highlightly';
    else provider = 'demo';
  }
  if (provider === 'cricketdata' && !cricketDataKey) provider = 'demo';
  if (provider === 'highlightly' && !highlightlyKey) provider = 'demo';

  return {
    port: Number(overrides.port ?? process.env.PORT ?? 3000),
    provider,
    cricketDataKey,
    highlightlyKey,
    dailyLimit: Math.max(1, Number(overrides.dailyLimit ?? process.env.DAILY_LIMIT ?? 100)),
    cacheTtlLiveSec: Math.max(5, Number(overrides.cacheTtlLiveSec ?? process.env.CACHE_TTL_LIVE_SEC ?? 900)),
    cacheTtlIdleSec: Math.max(15, Number(overrides.cacheTtlIdleSec ?? process.env.CACHE_TTL_IDLE_SEC ?? 1800)),
    matchWindowHours: Math.max(0.5, Number(overrides.matchWindowHours ?? process.env.MATCH_WINDOW_HOURS ?? 8)),
    minLivePollSec: Math.max(10, Number(overrides.minLivePollSec ?? process.env.MIN_LIVE_POLL_SEC ?? 300)),
    preMatchWakeMin: Math.max(0, Number(overrides.preMatchWakeMin ?? process.env.PRE_MATCH_WAKE_MIN ?? 15)),
    smartWindow: (overrides.smartWindow ?? process.env.SMART_WINDOW ?? '1') !== '0',
    demoTickSec: Math.max(1, Number(overrides.demoTickSec ?? process.env.DEMO_TICK_SEC ?? 6)),
    cacheFile: overrides.cacheFile ?? CACHE_FILE,
    fetcher: overrides.fetcher ?? null,
    persistCache: overrides.persistCache ?? true,
  };
}

const INDIA_TEAM_RE = /\bindia\b/i;
const IPL_SERIES_RE = /\b(ipl|indian premier league)\b/i;

const FORMAT_DURATION_MS = {
  T20: 3.5 * 3600 * 1000,
  T20I: 3.5 * 3600 * 1000,
  ODI: 8 * 3600 * 1000,
  TEST: 7 * 3600 * 1000,
};

/**
 * Priority order requested:
 * 1) India national team match (score 100)
 * 2) IPL match (score 80)
 * 3) Everything else (score 0)
 */
export function classifyMatchPriority(match) {
  const teams = Array.isArray(match?.teams) ? match.teams : [];
  const hasIndiaTeam = teams.some((t) => {
    const code = String(t?.code || '').trim().toUpperCase();
    const name = String(t?.name || '').trim();
    return code === 'IND' || code === 'IND-W' || INDIA_TEAM_RE.test(name);
  });

  if (hasIndiaTeam) {
    return { score: 100, tag: 'india', label: 'India Priority' };
  }

  const series = String(match?.series || '');
  const venue = String(match?.venue || '');
  if (IPL_SERIES_RE.test(series) || IPL_SERIES_RE.test(venue)) {
    return { score: 80, tag: 'ipl', label: 'IPL Priority' };
  }

  return { score: 0, tag: null, label: null };
}

export function sortMatchesByPriority(matches) {
  const statusRank = { live: 0, upcoming: 1, completed: 2 };
  return [...matches]
    .map((m) => ({
      ...m,
      priority: m.priority || classifyMatchPriority(m),
    }))
    .sort((a, b) => {
      const sDiff = (statusRank[a.status] ?? 3) - (statusRank[b.status] ?? 3);
      if (sDiff !== 0) return sDiff;
      const pDiff = (b.priority?.score ?? 0) - (a.priority?.score ?? 0);
      if (pDiff !== 0) return pDiff;
      const tA = a.startTime ? Date.parse(a.startTime) : Number.MAX_SAFE_INTEGER;
      const tB = b.startTime ? Date.parse(b.startTime) : Number.MAX_SAFE_INTEGER;
      return (Number.isFinite(tA) ? tA : Number.MAX_SAFE_INTEGER) - (Number.isFinite(tB) ? tB : Number.MAX_SAFE_INTEGER);
    });
}

function matchInterval(match, nowMs) {
  const startMs = match.startTime ? Date.parse(match.startTime) : NaN;
  const fmt = String(match.format || '').toUpperCase();
  const durMs = FORMAT_DURATION_MS[fmt] ?? 4 * 3600 * 1000;
  if (Number.isFinite(startMs)) {
    return { startMs, endMs: startMs + durMs };
  }
  if (match.status === 'live') {
    return { startMs: nowMs - 30 * 60 * 1000, endMs: nowMs + durMs };
  }
  return null;
}

/**
 * Picks the best match window (default 1 hour) for the day:
 * - India match active -> always highest priority
 * - IPL match active -> second priority
 * - Otherwise -> window where the maximum number of unique teams overlap
 */
export function findBestDailyWindow(
  matches,
  nowMs = Date.now(),
  { windowHours = 1 } = {}
) {
  const winMs = Math.max(0.5, windowHours) * 3600 * 1000;
  const horizonMs = nowMs + 24 * 3600 * 1000;

  const active = (matches || [])
    .filter((m) => m.status === 'live' || m.status === 'upcoming')
    .map((m) => {
      const interval = matchInterval(m, nowMs);
      if (!interval) return null;
      // Ignore matches ending in the past or starting >24h away
      if (interval.endMs <= nowMs || interval.startMs > horizonMs) return null;
      return {
        match: m,
        priority: m.priority || classifyMatchPriority(m),
        startMs: Math.max(interval.startMs, nowMs - 60 * 60 * 1000),
        endMs: interval.endMs,
      };
    })
    .filter(Boolean);

  if (active.length === 0) return null;

  const candidates = new Set();
  candidates.add(nowMs);
  for (const item of active) {
    if (item.startMs >= nowMs && item.startMs <= horizonMs) {
      candidates.add(item.startMs);
    }
    const startBlock = Math.max(nowMs, item.startMs);
    const endBlock = Math.min(item.endMs, horizonMs);
    for (let t = startBlock; t < endBlock; t += 30 * 60 * 1000) {
      candidates.add(t);
    }
  }

  let best = null;
  for (const candStart of candidates) {
    const candEnd = candStart + winMs;
    const overlapping = active.filter((it) => it.startMs < candEnd && it.endMs > candStart);
    if (overlapping.length === 0) continue;

    const teamSet = new Set();
    let hasIndia = false;
    let hasIpl = false;
    for (const it of overlapping) {
      if (it.priority.tag === 'india') hasIndia = true;
      if (it.priority.tag === 'ipl') hasIpl = true;
      for (const team of it.match.teams || []) {
        teamSet.add(String(team.code || team.name || '').toUpperCase());
      }
    }

    const teamCount = teamSet.size;
    const matchCount = overlapping.length;
    const rankScore = (hasIndia ? 10000 : 0) + (hasIpl ? 5000 : 0) + teamCount * 100 + matchCount * 10;

    if (
      !best ||
      rankScore > best.rankScore ||
      (rankScore === best.rankScore && candStart < best.startMs)
    ) {
      let reason = `Peak overlap: ${teamCount} teams playing (${matchCount} match${matchCount === 1 ? '' : 'es'})`;
      if (hasIndia) {
        reason = `India Priority · ${teamCount} teams (${matchCount} match${matchCount === 1 ? '' : 'es'})`;
      } else if (hasIpl) {
        reason = `IPL Priority · ${teamCount} teams (${matchCount} match${matchCount === 1 ? '' : 'es'})`;
      }

      best = {
        startMs: candStart,
        endMs: candEnd,
        start: new Date(candStart).toISOString(),
        end: new Date(candEnd).toISOString(),
        teamCount,
        matchCount,
        hasIndiaPriority: hasIndia,
        hasIplPriority: hasIpl,
        priorityTag: hasIndia ? 'india' : hasIpl ? 'ipl' : 'overlap',
        reason,
        isActiveNow: candStart <= nowMs && nowMs < candEnd,
        matchIds: overlapping.map((o) => o.match.id),
        rankScore,
      };
    }
  }

  if (!best) return null;
  const { rankScore, ...publicWindow } = best;
  return publicWindow;
}

/**
 * Spread remaining free-tier daily quota evenly across the active match window.
 * Overlapping live matches share the same single API call per tick.
 */
export function computeAdaptivePollSec({
  hitsRemaining,
  windowRemainingSec,
  minPollSec = 36,
  maxPollSec = 1800,
}) {
  if (hitsRemaining <= 0) return maxPollSec;
  const safeWindow = Math.max(60, windowRemainingSec);
  const raw = Math.ceil(safeWindow / hitsRemaining);
  return Math.max(minPollSec, Math.min(maxPollSec, raw));
}

export function getWindowState(matches, nowMs = Date.now(), { preMatchWakeMin = 15, windowHours = 1 } = {}) {
  const liveMatches = matches.filter((m) => m.status === 'live');
  const peakWindow = findBestDailyWindow(matches, nowMs, { windowHours });
  const upcomingStarts = matches
    .filter((m) => m.status === 'upcoming' && m.startTime)
    .map((m) => Date.parse(m.startTime))
    .filter((t) => Number.isFinite(t) && t > nowMs)
    .sort((a, b) => a - b);

  const nextMatchStartMs = upcomingStarts[0] ?? null;
  const preWakeMs = preMatchWakeMin * 60 * 1000;
  const targetStartMs = peakWindow?.startMs ?? nextMatchStartMs;
  const wakesSoon = targetStartMs !== null && targetStartMs - nowMs <= preWakeMs;

  if (liveMatches.length > 0) {
    const hasIndiaLive = liveMatches.some((m) => (m.priority || classifyMatchPriority(m)).tag === 'india');
    const hasIplLive = liveMatches.some((m) => (m.priority || classifyMatchPriority(m)).tag === 'ipl');
    const mode = hasIndiaLive
      ? 'india-priority'
      : hasIplLive
      ? 'ipl-priority'
      : liveMatches.length >= 2
      ? 'overlap-live'
      : 'live-window';

    return {
      mode,
      liveCount: liveMatches.length,
      wakesSoon,
      nextMatchStartMs,
      peakWindow,
      shouldSleep: false,
    };
  }

  if (wakesSoon) {
    return {
      mode: 'pre-match',
      liveCount: 0,
      wakesSoon: true,
      nextMatchStartMs,
      peakWindow,
      shouldSleep: false,
    };
  }

  return {
    mode: matches.length > 0 ? 'sleep' : 'live-window',
    liveCount: 0,
    wakesSoon: false,
    nextMatchStartMs,
    peakWindow,
    // Never sleep before the very first fetch fills matches[]
    shouldSleep: matches.length > 0,
  };
}

function todayUTC() {
  return new Date().toISOString().slice(0, 10);
}

function nextMidnightUTC() {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 1);
  d.setUTCHours(0, 0, 0, 0);
  return d.toISOString();
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

export async function createCricketServer(configOverrides = {}) {
  const cfg = createConfig(configOverrides);
  const demo = createDemoEngine();

  let state = {
    dateUTC: todayUTC(),
    hitsToday: 0,
    matches: [],
    lastFetchAt: 0,
    nextFetchAt: 0,
    upstreamHitsToday: null,
    upstreamHitsLimit: null,
    lastError: null,
  };

  let lastDemoTick = Date.now();
  let inflightFetch = null;

  if (cfg.persistCache && cfg.provider !== 'demo') {
    try {
      const raw = await fs.readFile(cfg.cacheFile, 'utf8');
      const saved = JSON.parse(raw);
      if (saved && typeof saved === 'object') {
        state = { ...state, ...saved };
      }
    } catch {
      // No cache yet
    }
  }

  function resetQuotaIfNewDay() {
    const today = todayUTC();
    if (state.dateUTC !== today) {
      state.dateUTC = today;
      state.hitsToday = 0;
      state.upstreamHitsToday = null;
      state.lastError = null;
    }
  }

  async function saveCache() {
    if (!cfg.persistCache || cfg.provider === 'demo') return;
    try {
      await fs.mkdir(path.dirname(cfg.cacheFile), { recursive: true });
      await fs.writeFile(cfg.cacheFile, JSON.stringify(state, null, 2), 'utf8');
    } catch {
      // Non-fatal
    }
  }

  async function refreshMatches({ force = false } = {}) {
    resetQuotaIfNewDay();
    const now = Date.now();

    if (cfg.provider === 'demo') {
      if (force || now - lastDemoTick >= cfg.demoTickSec * 1000) {
        demo.tick();
        lastDemoTick = now;
      }
      state.matches = sortMatchesByPriority(demo.getAllMatches());
      state.lastFetchAt = now;
      state.nextFetchAt = now + cfg.demoTickSec * 1000;
      state.lastError = null;
      return { fromCache: false };
    }

    const cacheFresh = state.matches.length > 0 && now < state.nextFetchAt;
    if (cacheFresh && !force) {
      return { fromCache: true };
    }

    // Even forced refreshes respect daily quota guard & a 15-second cooldown
    const cooldownMs = 15_000;
    if (force && state.lastFetchAt > 0 && now - state.lastFetchAt < cooldownMs) {
      return { fromCache: true };
    }

    const effectiveLimit = state.upstreamHitsLimit ?? cfg.dailyLimit;
    const effectiveUsed = Math.max(state.hitsToday, state.upstreamHitsToday ?? 0);
    if (effectiveUsed >= effectiveLimit) {
      state.lastError = `Daily free-tier quota reached (${effectiveUsed}/${effectiveLimit}). Serving cached data until UTC midnight.`;
      return { fromCache: true, quotaExhausted: true };
    }

    if (inflightFetch) {
      await inflightFetch;
      return { fromCache: true };
    }

    inflightFetch = (async () => {
      try {
        let result;
        if (cfg.fetcher) {
          result = await cfg.fetcher(cfg.provider);
        } else if (cfg.provider === 'cricketdata') {
          result = await fetchFromCricketData(cfg.cricketDataKey);
        } else {
          result = await fetchFromHighlightly(cfg.highlightlyKey);
        }

        state.hitsToday += 1;
        state.matches = sortMatchesByPriority(Array.isArray(result.matches) ? result.matches : []);
        state.lastFetchAt = Date.now();
        if (typeof result.upstreamHitsToday === 'number') {
          state.upstreamHitsToday = result.upstreamHitsToday;
        }
        if (typeof result.upstreamHitsLimit === 'number') {
          state.upstreamHitsLimit = result.upstreamHitsLimit;
        }
        const win = getWindowState(state.matches, state.lastFetchAt, {
          preMatchWakeMin: cfg.preMatchWakeMin,
          windowHours: cfg.matchWindowHours,
        });
        const remainingHits = Math.max(
          0,
          (state.upstreamHitsLimit ?? cfg.dailyLimit) - Math.max(state.hitsToday, state.upstreamHitsToday ?? 0)
        );

        let nextDelaySec;
        const wakeTargetMs = win.peakWindow?.startMs ?? win.nextMatchStartMs;
        if (cfg.smartWindow && win.shouldSleep && wakeTargetMs) {
          // Sleep until 15 min before the chosen priority/overlap window (0 API hits when idle)
          const wakeAtMs = wakeTargetMs - cfg.preMatchWakeMin * 60 * 1000;
          nextDelaySec = Math.max(cfg.cacheTtlIdleSec, Math.floor((wakeAtMs - state.lastFetchAt) / 1000));
        } else if (cfg.smartWindow && !win.shouldSleep) {
          // Concentrate remaining daily requests across the active priority/peak window
          nextDelaySec = computeAdaptivePollSec({
            hitsRemaining: remainingHits,
            windowRemainingSec: cfg.matchWindowHours * 3600,
            minPollSec: cfg.minLivePollSec,
            maxPollSec: cfg.cacheTtlIdleSec,
          });
        } else {
          nextDelaySec = win.liveCount > 0 ? cfg.cacheTtlLiveSec : cfg.cacheTtlIdleSec;
        }

        state.nextFetchAt = state.lastFetchAt + nextDelaySec * 1000;
        state.lastError = null;
        await saveCache();
      } catch (err) {
        state.lastError = err?.message || 'Failed to fetch live data';
        // Back off briefly to avoid burning quota on repeated failures
        state.nextFetchAt = Date.now() + 60_000;
      } finally {
        inflightFetch = null;
      }
    })();

    await inflightFetch;
    return { fromCache: false };
  }

  function buildStatus() {
    resetQuotaIfNewDay();
    const limit = state.upstreamHitsLimit ?? cfg.dailyLimit;
    const used = cfg.provider === 'demo' ? 0 : Math.max(state.hitsToday, state.upstreamHitsToday ?? 0);
    const remaining = Math.max(0, limit - used);
    const win = getWindowState(state.matches, Date.now(), {
      preMatchWakeMin: cfg.preMatchWakeMin,
      windowHours: cfg.matchWindowHours,
    });
    const adaptivePollSec = cfg.smartWindow
      ? computeAdaptivePollSec({
          hitsRemaining: cfg.provider === 'demo' ? limit : remaining,
          windowRemainingSec: cfg.matchWindowHours * 3600,
          minPollSec: cfg.minLivePollSec,
          maxPollSec: cfg.cacheTtlIdleSec,
        })
      : cfg.cacheTtlLiveSec;

    return {
      provider: cfg.provider,
      mode: cfg.provider === 'demo' ? 'demo' : 'live-api',
      smartWindow: cfg.smartWindow,
      pollingState: win.mode,
      peakWindow: win.peakWindow,
      adaptivePollSec,
      matchWindowHours: cfg.matchWindowHours,
      nextMatchStart: win.nextMatchStartMs ? new Date(win.nextMatchStartMs).toISOString() : null,
      hitsToday: used,
      dailyLimit: limit,
      hitsRemaining: remaining,
      quotaResetsAt: nextMidnightUTC(),
      cacheTtlLiveSec: cfg.cacheTtlLiveSec,
      cacheTtlIdleSec: cfg.cacheTtlIdleSec,
      demoTickSec: cfg.demoTickSec,
      liveMatchCount: win.liveCount,
      totalMatches: state.matches.length,
      lastFetchAt: state.lastFetchAt ? new Date(state.lastFetchAt).toISOString() : null,
      nextFetchAt: state.nextFetchAt ? new Date(state.nextFetchAt).toISOString() : null,
      lastError: state.lastError,
    };
  }

  function sendJson(res, statusCode, body) {
    const json = JSON.stringify(body);
    res.writeHead(statusCode, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(json);
  }

  async function serveStatic(reqPath, res) {
    let cleanPath = reqPath === '/' ? '/index.html' : reqPath;
    try {
      cleanPath = decodeURIComponent(cleanPath);
    } catch {
      res.writeHead(400);
      res.end('Bad Request');
      return;
    }

    const resolved = path.resolve(PUBLIC_DIR, `.${cleanPath}`);
    if (!resolved.startsWith(PUBLIC_DIR + path.sep) && resolved !== PUBLIC_DIR) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    try {
      const stat = await fs.stat(resolved);
      const target = stat.isDirectory() ? path.join(resolved, 'index.html') : resolved;
      const content = await fs.readFile(target);
      const ext = path.extname(target).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(content);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
    }
  }

  // Prime initial demo matches
  if (cfg.provider === 'demo') {
    state.matches = sortMatchesByPriority(demo.getAllMatches());
    state.lastFetchAt = Date.now();
    state.nextFetchAt = Date.now() + cfg.demoTickSec * 1000;
  }

  const server = http.createServer(async (req, res) => {
    const method = req.method || 'GET';
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(res, 405, { error: 'Method Not Allowed' });
      return;
    }

    if (url.pathname === '/api/health') {
      sendJson(res, 200, { ok: true, provider: cfg.provider });
      return;
    }

    if (url.pathname === '/api/status') {
      sendJson(res, 200, buildStatus());
      return;
    }

    if (url.pathname === '/api/matches') {
      const force = url.searchParams.get('force') === '1';
      const meta = await refreshMatches({ force });
      sendJson(res, 200, {
        ...buildStatus(),
        fromCache: meta.fromCache,
        matches: state.matches,
      });
      return;
    }

    if (url.pathname.startsWith('/api/matches/')) {
      const id = decodeURIComponent(url.pathname.slice('/api/matches/'.length));
      await refreshMatches({ force: false });
      const match = state.matches.find((m) => m.id === id);
      if (!match) {
        sendJson(res, 404, { error: 'Match not found' });
        return;
      }
      sendJson(res, 200, { ...buildStatus(), match });
      return;
    }

    await serveStatic(url.pathname, res);
  });

  return { server, config: cfg, refreshMatches, getStatus: buildStatus };
}

// Start directly when executed as main script
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { server, config } = await createCricketServer();
  server.listen(config.port, () => {
    console.log(
      `[CricPulse] Listening on http://localhost:${config.port} | provider=${config.provider} | limit=${config.dailyLimit}/day | liveTTL=${config.cacheTtlLiveSec}s`
    );
  });
}
