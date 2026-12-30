// Normalizers and upstream fetchers for free-tier cricket APIs.
// Supports CricketData.org (CricAPI) and Highlightly Cricket API.

const TEAM_COLORS = [
  '#2563eb', '#16a34a', '#dc2626', '#ca8a04',
  '#0891b2', '#db2777', '#047857', '#475569',
];

function colorForTeam(name = '') {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return TEAM_COLORS[hash % TEAM_COLORS.length];
}

function shortCode(name = '') {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words.slice(0, 3).map((w) => w[0]).join('').toUpperCase();
}

export function normalizeCricketDataMatch(item) {
  const teamInfo = Array.isArray(item.teamInfo) ? item.teamInfo : [];
  const rawTeams = Array.isArray(item.teams) ? item.teams : [];
  const teams = [0, 1].map((idx) => {
    const info = teamInfo[idx];
    const name = info?.name || rawTeams[idx] || `Team ${idx + 1}`;
    const code = info?.shortname || shortCode(name);
    return { code, name, color: colorForTeam(name) };
  });

  const scoreArr = Array.isArray(item.score) ? item.score : [];
  const innings = scoreArr.map((s) => {
    const label = String(s.inning || '').toLowerCase();
    const matchedTeam = teams.find((t) => label.includes(t.name.toLowerCase()));
    const oversVal = Number(s.o ?? 0);
    const whole = Math.floor(oversVal);
    const rem = Math.round((oversVal - whole) * 10);
    const balls = whole * 6 + rem;
    return {
      teamCode: matchedTeam ? matchedTeam.code : shortCode(s.inning || 'TM'),
      runs: Number(s.r ?? 0),
      wickets: Number(s.w ?? 0),
      overs: String(s.o ?? '0.0'),
      balls,
      completed: !!item.matchEnded,
      declared: false,
    };
  });

  let status = 'upcoming';
  if (item.matchEnded) status = 'completed';
  else if (item.matchStarted) status = 'live';

  return {
    id: String(item.id || `${teams[0].code}-${teams[1].code}-${item.date || ''}`),
    series: item.name || 'Cricket Match',
    format: String(item.matchType || 'MATCH').toUpperCase(),
    status,
    venue: item.venue || 'Venue TBA',
    startTime: item.dateTimeGMT || item.date || null,
    toss: null,
    playerOfMatch: null,
    target: null,
    maxOvers: item.matchType === 't20' ? 20 : item.matchType === 'odi' ? 50 : null,
    crr: null,
    rrr: null,
    statusText: item.status || (status === 'live' ? 'Live' : status === 'completed' ? 'Completed' : 'Upcoming'),
    teams,
    innings,
    batters: [],
    dismissed: [],
    bowlers: [],
    recentBalls: [],
    commentary: [],
    worm: [],
    lastEvent: null,
  };
}

export function normalizeHighlightlyMatch(item) {
  const home = item.homeTeam || {};
  const away = item.awayTeam || {};
  const teams = [
    {
      code: home.abbreviation || shortCode(home.name || 'H'),
      name: home.name || 'Home Team',
      color: colorForTeam(home.name || 'Home'),
    },
    {
      code: away.abbreviation || shortCode(away.name || 'A'),
      name: away.name || 'Away Team',
      color: colorForTeam(away.name || 'Away'),
    },
  ];

  const stateDesc = String(item.state?.description || '').toLowerCase();
  let status = 'upcoming';
  if (stateDesc.includes('finish') || stateDesc.includes('end') || stateDesc.includes('complete')) {
    status = 'completed';
  } else if (stateDesc.includes('live') || stateDesc.includes('progress') || stateDesc.includes('inning')) {
    status = 'live';
  }

  const innings = [];
  const rawScore = item.state?.score || {};
  if (Array.isArray(rawScore.innings)) {
    for (const s of rawScore.innings) {
      innings.push({
        teamCode: shortCode(s.team || ''),
        runs: Number(s.runs ?? 0),
        wickets: Number(s.wickets ?? 0),
        overs: String(s.overs ?? '0.0'),
        balls: 0,
        completed: status === 'completed',
        declared: false,
      });
    }
  } else if (typeof rawScore.current === 'string' && rawScore.current.trim()) {
    innings.push({
      teamCode: teams[0].code,
      runs: 0,
      wickets: 0,
      overs: rawScore.current,
      balls: 0,
      completed: status === 'completed',
      declared: false,
    });
  }

  return {
    id: String(item.id || `${teams[0].code}-${teams[1].code}-${item.date || ''}`),
    series: item.league?.name || item.round || 'Cricket Match',
    format: String(item.matchType || item.league?.type || 'CRICKET').toUpperCase(),
    status,
    venue: item.venue?.name || 'Venue TBA',
    startTime: item.date || null,
    toss: null,
    playerOfMatch: null,
    target: null,
    maxOvers: null,
    crr: null,
    rrr: null,
    statusText: item.state?.report || item.state?.description || status,
    teams,
    innings,
    batters: [],
    dismissed: [],
    bowlers: [],
    recentBalls: [],
    commentary: [],
    worm: [],
    lastEvent: null,
  };
}

export async function fetchFromCricketData(apiKey) {
  const url = `https://api.cricapi.com/v1/currentMatches?apikey=${encodeURIComponent(apiKey)}&offset=0`;
  const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) {
    throw new Error(`CricketData HTTP ${res.status}`);
  }
  const payload = await res.json();
  if (payload.status !== 'success') {
    throw new Error(payload.reason || 'CricketData returned non-success status');
  }
  const data = Array.isArray(payload.data) ? payload.data : [];
  return {
    matches: data.map(normalizeCricketDataMatch),
    upstreamHitsToday: typeof payload.info?.hitsToday === 'number' ? payload.info.hitsToday : null,
    upstreamHitsLimit: typeof payload.info?.hitsLimit === 'number' ? payload.info.hitsLimit : null,
  };
}

export async function fetchFromHighlightly(apiKey) {
  const today = new Date().toISOString().slice(0, 10);
  const url = `https://cricket.highlightly.net/matches?date=${encodeURIComponent(today)}&limit=40`;
  const res = await fetch(url, {
    headers: { 'x-rapidapi-key': apiKey },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    throw new Error(`Highlightly HTTP ${res.status}`);
  }
  const payload = await res.json();
  const data = Array.isArray(payload.data) ? payload.data : [];
  return {
    matches: data.map(normalizeHighlightlyMatch),
    upstreamHitsToday: null,
    upstreamHitsLimit: null,
  };
}
