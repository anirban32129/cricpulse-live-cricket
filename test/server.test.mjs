import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createCricketServer,
  computeAdaptivePollSec,
  getWindowState,
  classifyMatchPriority,
  sortMatchesByPriority,
  findBestDailyWindow,
} from '../server.mjs';
import { normalizeCricketDataMatch, normalizeHighlightlyMatch } from '../providers.mjs';
import { createDemoEngine } from '../demoEngine.mjs';

async function listen(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  return `http://127.0.0.1:${addr.port}`;
}

test('demo engine advances balls and maintains valid cricket state', () => {
  const engine = createDemoEngine();
  const before = engine.getAllMatches().find((m) => m.status === 'live');
  const initialBalls = before.innings[before.innings.length - 1].balls;

  for (let i = 0; i < 6; i++) engine.tick();

  const after = engine.getAllMatches().find((m) => m.id === before.id);
  const newBalls = after.innings[after.innings.length - 1].balls;
  assert.ok(newBalls >= initialBalls, 'balls should not decrease');
  assert.ok(after.commentary.length >= 1, 'commentary should be populated');
});

test('provider normalizers map CricketData and Highlightly payloads cleanly', () => {
  const cd = normalizeCricketDataMatch({
    id: 'cd-1',
    name: 'India vs Australia, 3rd T20I',
    matchType: 't20',
    status: 'India need 12 runs in 6 balls',
    venue: 'Bengaluru',
    matchStarted: true,
    matchEnded: false,
    teamInfo: [
      { name: 'India', shortname: 'IND' },
      { name: 'Australia', shortname: 'AUS' },
    ],
    score: [{ r: 175, w: 5, o: 19.0, inning: 'India Inning 1' }],
  });
  assert.equal(cd.status, 'live');
  assert.equal(cd.teams[0].code, 'IND');
  assert.equal(cd.innings[0].runs, 175);
  assert.equal(cd.innings[0].balls, 114);

  const hl = normalizeHighlightlyMatch({
    id: 'hl-9',
    homeTeam: { name: 'England', abbreviation: 'ENG' },
    awayTeam: { name: 'South Africa', abbreviation: 'SA' },
    league: { name: 'ODI Series', type: 'ODI' },
    state: { description: 'Finished', report: 'England won by 4 wickets' },
  });
  assert.equal(hl.status, 'completed');
  assert.equal(hl.teams[1].code, 'SA');
  assert.equal(hl.statusText, 'England won by 4 wickets');
});

test('server caches upstream calls and enforces daily quota limit', async () => {
  let upstreamCalls = 0;
  const { server } = await createCricketServer({
    provider: 'cricketdata',
    cricketDataKey: 'test-key-only',
    dailyLimit: 2,
    cacheTtlLiveSec: 600,
    persistCache: false,
    fetcher: async () => {
      upstreamCalls += 1;
      return {
        matches: [
          {
            id: 'm1',
            series: 'Test Cup',
            format: 'T20I',
            status: 'live',
            venue: 'Eden Gardens',
            teams: [
              { code: 'IND', name: 'India', color: '#2563eb' },
              { code: 'AUS', name: 'Australia', color: '#ca8a04' },
            ],
            innings: [],
            statusText: `Poll #${upstreamCalls}`,
          },
        ],
      };
    },
  });

  const base = await listen(server);
  try {
    const r1 = await (await fetch(`${base}/api/matches`)).json();
    assert.equal(r1.hitsToday, 1);
    assert.equal(r1.fromCache, false);
    assert.equal(r1.matches[0].statusText, 'Poll #1');

    // Second request must be served from cache without hitting upstream again
    const r2 = await (await fetch(`${base}/api/matches`)).json();
    assert.equal(upstreamCalls, 1);
    assert.equal(r2.fromCache, true);
    assert.equal(r2.hitsToday, 1);

    // Health and static index work
    const health = await (await fetch(`${base}/api/health`)).json();
    assert.equal(health.ok, true);

    const html = await (await fetch(`${base}/`)).text();
    assert.ok(html.includes('CricPulse'));

    // Path traversal blocked
    const trav = await fetch(`${base}/../server.mjs`);
    assert.ok(trav.status === 403 || trav.status === 404);
  } finally {
    server.close();
  }
});

test('server runs in zero-key demo mode and serves /api/matches', async () => {
  const { server } = await createCricketServer({
    provider: 'demo',
    demoTickSec: 1,
    persistCache: false,
  });
  const base = await listen(server);
  try {
    const res = await (await fetch(`${base}/api/matches`)).json();
    assert.equal(res.mode, 'demo');
    assert.equal(res.pollingState, 'india-priority');
    assert.equal(res.peakWindow?.hasIndiaPriority, true);
    assert.ok(res.matches.length >= 6);
    assert.ok(res.liveMatchCount >= 2);
  } finally {
    server.close();
  }
});

test('computeAdaptivePollSec concentrates 100 hits into peak match window', () => {
  assert.equal(
    computeAdaptivePollSec({ hitsRemaining: 100, windowRemainingSec: 3600 }),
    36
  );
  assert.equal(
    computeAdaptivePollSec({ hitsRemaining: 100, windowRemainingSec: 7200 }),
    72
  );
  assert.equal(
    computeAdaptivePollSec({ hitsRemaining: 100, windowRemainingSec: 3.5 * 3600 }),
    126
  );
  assert.equal(
    computeAdaptivePollSec({ hitsRemaining: 0, windowRemainingSec: 3600, maxPollSec: 1800 }),
    1800
  );
});

test('getWindowState sleeps outside match hours and detects overlapping matches', () => {
  const now = Date.parse('2026-12-30T10:00:00Z');
  const sleeping = getWindowState(
    [{ status: 'upcoming', startTime: '2026-12-30T14:00:00Z' }],
    now,
    { preMatchWakeMin: 15 }
  );
  assert.equal(sleeping.mode, 'sleep');
  assert.equal(sleeping.shouldSleep, true);

  const waking = getWindowState(
    [{ status: 'upcoming', startTime: '2026-12-30T10:10:00Z' }],
    now,
    { preMatchWakeMin: 15 }
  );
  assert.equal(waking.mode, 'pre-match');
  assert.equal(waking.shouldSleep, false);

  const overlap = getWindowState(
    [{ status: 'live' }, { status: 'live' }],
    now
  );
  assert.equal(overlap.mode, 'overlap-live');
  assert.equal(overlap.liveCount, 2);
  assert.equal(overlap.shouldSleep, false);
});

test('classifyMatchPriority flags India national and IPL matches accurately', () => {
  assert.equal(
    classifyMatchPriority({
      series: 'Bilateral Series',
      teams: [{ code: 'IND', name: 'India' }, { code: 'AUS', name: 'Australia' }],
    }).tag,
    'india'
  );
  assert.equal(
    classifyMatchPriority({
      series: 'TATA IPL 2027 · Match 12',
      teams: [{ code: 'MI', name: 'Mumbai Indians' }, { code: 'CSK', name: 'Chennai Super Kings' }],
    }).tag,
    'ipl'
  );
  assert.equal(
    classifyMatchPriority({
      series: 'County Championship',
      teams: [{ code: 'INA', name: 'Indiana XI' }, { code: 'SUR', name: 'Surrey' }],
    }).tag,
    null
  );
});

test('sortMatchesByPriority orders India > IPL > regular matches', () => {
  const sorted = sortMatchesByPriority([
    { id: 'reg', status: 'live', series: 'BBL', teams: [{ code: 'SIX', name: 'Sixers' }, { code: 'STR', name: 'Stars' }] },
    { id: 'ipl', status: 'live', series: 'TATA IPL', teams: [{ code: 'MI', name: 'Mumbai Indians' }, { code: 'RCB', name: 'RCB' }] },
    { id: 'ind', status: 'live', series: 'T20I', teams: [{ code: 'IND', name: 'India' }, { code: 'ENG', name: 'England' }] },
  ]);
  assert.deepEqual(sorted.map((m) => m.id), ['ind', 'ipl', 'reg']);
});

test('findBestDailyWindow picks max-teams overlap unless India or IPL takes priority', () => {
  const now = Date.parse('2026-12-30T08:00:00Z');
  const maxOverlap = findBestDailyWindow(
    [
      { id: 'm1', status: 'upcoming', format: 'T20', startTime: '2026-12-30T09:00:00Z', teams: [{ code: 'A', name: 'A' }, { code: 'B', name: 'B' }] },
      { id: 'm2', status: 'upcoming', format: 'T20', startTime: '2026-12-30T14:00:00Z', teams: [{ code: 'C', name: 'C' }, { code: 'D', name: 'D' }] },
      { id: 'm3', status: 'upcoming', format: 'T20', startTime: '2026-12-30T14:30:00Z', teams: [{ code: 'E', name: 'E' }, { code: 'F', name: 'F' }] },
      { id: 'm4', status: 'upcoming', format: 'T20', startTime: '2026-12-30T14:45:00Z', teams: [{ code: 'G', name: 'G' }, { code: 'H', name: 'H' }] },
    ],
    now,
    { windowHours: 1 }
  );
  assert.equal(maxOverlap.priorityTag, 'overlap');
  assert.equal(maxOverlap.teamCount, 6);
  assert.equal(maxOverlap.matchCount, 3);

  const indiaWins = findBestDailyWindow(
    [
      { id: 'm1', status: 'upcoming', format: 'T20', startTime: '2026-12-30T10:00:00Z', teams: [{ code: 'IND', name: 'India' }, { code: 'AUS', name: 'Australia' }] },
      { id: 'm2', status: 'upcoming', format: 'T20', startTime: '2026-12-30T14:00:00Z', teams: [{ code: 'C', name: 'C' }, { code: 'D', name: 'D' }] },
      { id: 'm3', status: 'upcoming', format: 'T20', startTime: '2026-12-30T14:00:00Z', teams: [{ code: 'E', name: 'E' }, { code: 'F', name: 'F' }] },
      { id: 'm4', status: 'upcoming', format: 'T20', startTime: '2026-12-30T14:00:00Z', teams: [{ code: 'G', name: 'G' }, { code: 'H', name: 'H' }] },
    ],
    now,
    { windowHours: 1 }
  );
  assert.equal(indiaWins.priorityTag, 'india');
  assert.equal(indiaWins.hasIndiaPriority, true);
  assert.deepEqual(indiaWins.matchIds, ['m1']);

  const iplWins = findBestDailyWindow(
    [
      { id: 'ipl', status: 'upcoming', format: 'T20', series: 'TATA IPL', startTime: '2026-12-30T14:00:00Z', teams: [{ code: 'MI', name: 'Mumbai Indians' }, { code: 'CSK', name: 'CSK' }] },
      { id: 'o1', status: 'upcoming', format: 'T20', series: 'BBL', startTime: '2026-12-30T09:00:00Z', teams: [{ code: 'A', name: 'A' }, { code: 'B', name: 'B' }] },
      { id: 'o2', status: 'upcoming', format: 'T20', series: 'PSL', startTime: '2026-12-30T09:00:00Z', teams: [{ code: 'C', name: 'C' }, { code: 'D', name: 'D' }] },
    ],
    now,
    { windowHours: 1 }
  );
  assert.equal(iplWins.priorityTag, 'ipl');
  assert.equal(iplWins.hasIplPriority, true);
  assert.deepEqual(iplWins.matchIds, ['ipl']);
});
