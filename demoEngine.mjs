// Realistic live cricket match engine for zero-key demo mode.
// Uses standard cricket rules (6 legal balls per over, strike rotation,
// innings transition, required run rate, commentary, and worm history).

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function formatOvers(balls) {
  const o = Math.floor(balls / 6);
  const b = balls % 6;
  return `${o}.${b}`;
}

function calcRate(runs, balls) {
  if (balls <= 0) return '0.00';
  return ((runs * 6) / balls).toFixed(2);
}

const OUTCOME_WEIGHTS = [
  { outcome: '0', weight: 32 },
  { outcome: '1', weight: 30 },
  { outcome: '2', weight: 10 },
  { outcome: '3', weight: 1 },
  { outcome: '4', weight: 13 },
  { outcome: '6', weight: 6 },
  { outcome: 'W', weight: 4 },
  { outcome: 'WD', weight: 3 },
  { outcome: 'NB', weight: 1 },
];

function pickOutcome(rng) {
  const total = OUTCOME_WEIGHTS.reduce((s, o) => s + o.weight, 0);
  let r = rng() * total;
  for (const item of OUTCOME_WEIGHTS) {
    r -= item.weight;
    if (r <= 0) return item.outcome;
  }
  return '0';
}

const DISMISSAL_TYPES = [
  'c deep mid-wicket',
  'b yorker middle stump',
  'lbw pitched in line',
  'c behind keeper',
  'c long-on boundary',
  'run out (direct hit)',
];

function commentaryFor(outcome, striker, bowler, overLabel, rng) {
  switch (outcome) {
    case '0':
      return `Dot ball. ${bowler} hits a tight length outside off; ${striker} defends cleanly.`;
    case '1':
      return `${striker} works it past square leg for a comfortable single.`;
    case '2':
      return `Crisp push into the gap at cover! ${striker} hustles back for two.`;
    case '3':
      return `Timed through extra cover, outfielder cuts it off near the rope — three runs.`;
    case '4':
      return `FOUR! ${striker} leans forward and threads the gap through extra cover.`;
    case '6':
      return `SIX! Clean strike by ${striker} — launched way back over mid-wicket!`;
    case 'WD':
      return `Wide ball. ${bowler} drifts down the leg side, extra run added.`;
    case 'NB':
      return `No ball! Overstepped by ${bowler}. Extra run and free hit coming up.`;
    case 'W': {
      const how = DISMISSAL_TYPES[Math.floor(rng() * DISMISSAL_TYPES.length)];
      return `WICKET! ${striker} is gone (${how}) off ${bowler}! Huge moment at ${overLabel}.`;
    }
    default:
      return `${bowler} to ${striker}.`;
  }
}

export function createDemoEngine() {
  let seed = 42137;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };

  const nowIso = (offsetHours) => new Date(Date.now() + offsetHours * 3600 * 1000).toISOString();

  const liveMatches = [
    {
      id: 'demo-ind-aus-t20',
      series: 'Bilateral T20I Series · 3rd T20I',
      format: 'T20I',
      status: 'live',
      venue: 'M. Chinnaswamy Stadium, Bengaluru',
      startTime: nowIso(-1.5),
      maxOvers: 20,
      target: 189,
      teams: [
        { code: 'AUS', name: 'Australia', color: '#ca8a04' },
        { code: 'IND', name: 'India', color: '#2563eb' },
      ],
      innings: [
        { teamCode: 'AUS', runs: 188, wickets: 6, balls: 120, completed: true },
        { teamCode: 'IND', runs: 142, wickets: 3, balls: 92, completed: false },
      ],
      activeInningsIndex: 1,
      batters: [
        { name: 'S. Yadav', runs: 54, balls: 31, fours: 6, sixes: 3, onStrike: true, out: false },
        { name: 'H. Pandya', runs: 22, balls: 14, fours: 2, sixes: 1, onStrike: false, out: false },
      ],
      benchBatters: ['R. Singh', 'A. Patel', 'W. Sundar', 'A. Singh', 'J. Bumrah', 'M. Siraj'],
      dismissed: [
        { name: 'Y. Jaiswal', runs: 31, balls: 19, fours: 4, sixes: 1, dismissal: 'c mid-off b Hazlewood' },
        { name: 'S. Gill', runs: 18, balls: 15, fours: 2, sixes: 0, dismissal: 'b Starc' },
        { name: 'R. Pant', runs: 12, balls: 13, fours: 1, sixes: 0, dismissal: 'lbw b Zampa' },
      ],
      bowlers: [
        { name: 'M. Starc', balls: 18, maidens: 0, runs: 31, wickets: 1 },
        { name: 'J. Hazlewood', balls: 20, maidens: 0, runs: 26, wickets: 1 },
        { name: 'A. Zampa', balls: 24, maidens: 0, runs: 34, wickets: 1 },
        { name: 'P. Cummins', balls: 18, maidens: 0, runs: 29, wickets: 0 },
        { name: 'G. Maxwell', balls: 12, maidens: 0, runs: 22, wickets: 0 },
      ],
      currentBowlerIndex: 1,
      recentBalls: ['1', '4', '0', '6', '1', '2'],
      commentary: [
        { over: '15.2', text: 'Crisp push into the gap at cover! S. Yadav hustles back for two.', tag: '2' },
        { over: '15.1', text: 'S. Yadav works it past square leg for a comfortable single.', tag: '1' },
        { over: '14.6', text: 'SIX! Clean strike by H. Pandya — launched way back over mid-wicket!', tag: '6' },
        { over: '14.5', text: 'Dot ball. A. Zampa hits a tight length outside off.', tag: '0' },
      ],
      worm: [
        { over: 1, first: 8, second: 9 },
        { over: 3, first: 28, second: 31 },
        { over: 6, first: 56, second: 58 },
        { over: 9, first: 82, second: 86 },
        { over: 12, first: 112, second: 115 },
        { over: 15, first: 139, second: 139 },
      ],
      statusText: 'India need 47 runs in 28 balls',
      toss: 'India won the toss and opted to bowl',
      lastEvent: null,
    },
    {
      id: 'demo-eng-sa-odi',
      series: 'ODI Series · 2nd ODI',
      format: 'ODI',
      status: 'live',
      venue: 'Newlands, Cape Town',
      startTime: nowIso(-3.5),
      maxOvers: 50,
      target: null,
      teams: [
        { code: 'ENG', name: 'England', color: '#dc2626' },
        { code: 'SA', name: 'South Africa', color: '#16a34a' },
      ],
      innings: [
        { teamCode: 'ENG', runs: 214, wickets: 4, balls: 218, completed: false },
      ],
      activeInningsIndex: 0,
      batters: [
        { name: 'J. Root', runs: 68, balls: 74, fours: 6, sixes: 0, onStrike: true, out: false },
        { name: 'J. Buttler', runs: 39, balls: 33, fours: 4, sixes: 1, onStrike: false, out: false },
      ],
      benchBatters: ['L. Livingstone', 'S. Curran', 'A. Rashid', 'M. Wood', 'J. Archer'],
      dismissed: [
        { name: 'P. Salt', runs: 28, balls: 24, fours: 4, sixes: 1, dismissal: 'c keeper b Rabada' },
        { name: 'B. Duckett', runs: 41, balls: 45, fours: 5, sixes: 0, dismissal: 'lbw b Maharaj' },
        { name: 'H. Brook', runs: 22, balls: 26, fours: 2, sixes: 0, dismissal: 'c slip b Nortje' },
        { name: 'B. Stokes', runs: 11, balls: 16, fours: 1, sixes: 0, dismissal: 'b Rabada' },
      ],
      bowlers: [
        { name: 'K. Rabada', balls: 42, maidens: 1, runs: 41, wickets: 2 },
        { name: 'A. Nortje', balls: 40, maidens: 0, runs: 46, wickets: 1 },
        { name: 'K. Maharaj', balls: 48, maidens: 1, runs: 44, wickets: 1 },
        { name: 'M. Jansen', balls: 48, maidens: 0, runs: 49, wickets: 0 },
        { name: 'L. Ngidi', balls: 40, maidens: 0, runs: 34, wickets: 0 },
      ],
      currentBowlerIndex: 1,
      recentBalls: ['0', '1', '0', '4', '1', '0'],
      commentary: [
        { over: '36.2', text: 'Dot ball. Tight line on fourth stump from A. Nortje.', tag: '0' },
        { over: '36.1', text: 'J. Root tucks it behind square for a single.', tag: '1' },
        { over: '35.6', text: 'FOUR! J. Buttler drives gracefully through mid-off.', tag: '4' },
      ],
      worm: [
        { over: 5, first: 29, second: null },
        { over: 10, first: 61, second: null },
        { over: 15, first: 89, second: null },
        { over: 20, first: 118, second: null },
        { over: 25, first: 147, second: null },
        { over: 30, first: 179, second: null },
        { over: 35, first: 207, second: null },
      ],
      statusText: '1st Innings · England batting steadily',
      toss: 'England won the toss and opted to bat',
      lastEvent: null,
    },
    {
      id: 'demo-bbl-derby',
      series: 'T20 League · Match 19',
      format: 'T20',
      status: 'live',
      venue: 'MCG, Melbourne',
      startTime: nowIso(-1.2),
      maxOvers: 20,
      target: 164,
      teams: [
        { code: 'SIX', name: 'Sydney Sixers', color: '#db2777' },
        { code: 'STR', name: 'Melbourne Stars', color: '#059669' },
      ],
      innings: [
        { teamCode: 'SIX', runs: 163, wickets: 8, balls: 120, completed: true },
        { teamCode: 'STR', runs: 118, wickets: 5, balls: 86, completed: false },
      ],
      activeInningsIndex: 1,
      batters: [
        { name: 'M. Stoinis', runs: 44, balls: 29, fours: 3, sixes: 2, onStrike: true, out: false },
        { name: 'H. Cartwright', runs: 17, balls: 13, fours: 2, sixes: 0, onStrike: false, out: false },
      ],
      benchBatters: ['B. Webster', 'T. Rogers', 'A. Zampa', 'H. Rauf'],
      dismissed: [
        { name: 'T. Fraser', runs: 16, balls: 11, fours: 3, sixes: 0, dismissal: 'b Abbott' },
        { name: 'S. Harper', runs: 9, balls: 10, fours: 1, sixes: 0, dismissal: 'c deep square b Dwarshuis' },
        { name: 'G. Maxwell', runs: 19, balls: 12, fours: 1, sixes: 2, dismissal: 'c long-on b Murphy' },
        { name: 'N. Larkin', runs: 5, balls: 7, fours: 0, sixes: 0, dismissal: 'lbw b Murphy' },
        { name: 'J. Burns', runs: 4, balls: 4, fours: 0, sixes: 0, dismissal: 'b Kerr' },
      ],
      bowlers: [
        { name: 'S. Abbott', balls: 18, maidens: 0, runs: 27, wickets: 1 },
        { name: 'B. Dwarshuis', balls: 18, maidens: 0, runs: 24, wickets: 1 },
        { name: 'T. Murphy', balls: 20, maidens: 0, runs: 23, wickets: 2 },
        { name: 'H. Kerr', balls: 18, maidens: 0, runs: 26, wickets: 1 },
        { name: 'M. Henriques', balls: 12, maidens: 0, runs: 18, wickets: 0 },
      ],
      currentBowlerIndex: 2,
      recentBalls: ['W', '0', '1', '4', '0', '1'],
      commentary: [
        { over: '14.2', text: 'M. Stoinis pushes to long-on for a single.', tag: '1' },
        { over: '14.1', text: 'Dot ball. Sharp turn from T. Murphy beats the outside edge.', tag: '0' },
        { over: '13.6', text: 'FOUR! H. Cartwright cuts hard behind point.', tag: '4' },
      ],
      worm: [
        { over: 3, first: 24, second: 22 },
        { over: 6, first: 49, second: 46 },
        { over: 9, first: 74, second: 68 },
        { over: 12, first: 101, second: 94 },
        { over: 14, first: 118, second: 116 },
      ],
      statusText: 'Melbourne Stars need 46 runs in 34 balls',
      toss: 'Sydney Sixers won the toss and opted to bat',
      lastEvent: null,
    },
  ];

  const completedMatches = [
    {
      id: 'demo-nz-pak-test',
      series: 'Test Series · 1st Test',
      format: 'TEST',
      status: 'completed',
      venue: 'Basin Reserve, Wellington',
      startTime: '2026-12-25T22:00:00Z',
      teams: [
        { code: 'NZ', name: 'New Zealand', color: '#334155' },
        { code: 'PAK', name: 'Pakistan', color: '#15803d' },
      ],
      innings: [
        { teamCode: 'NZ', runs: 382, wickets: 10, balls: 618, completed: true },
        { teamCode: 'PAK', runs: 294, wickets: 10, balls: 512, completed: true },
        { teamCode: 'NZ', runs: 241, wickets: 6, balls: 390, completed: true, declared: true },
        { teamCode: 'PAK', runs: 218, wickets: 10, balls: 422, completed: true },
      ],
      statusText: 'New Zealand won by 111 runs',
      toss: 'Pakistan won the toss and opted to bowl',
      playerOfMatch: 'K. Williamson (114 & 62*)',
    },
    {
      id: 'demo-ind-aus-t20-2',
      series: 'Bilateral T20I Series · 2nd T20I',
      format: 'T20I',
      status: 'completed',
      venue: 'Wankhede Stadium, Mumbai',
      startTime: '2026-12-28T13:30:00Z',
      teams: [
        { code: 'IND', name: 'India', color: '#2563eb' },
        { code: 'AUS', name: 'Australia', color: '#ca8a04' },
      ],
      innings: [
        { teamCode: 'IND', runs: 201, wickets: 5, balls: 120, completed: true },
        { teamCode: 'AUS', runs: 192, wickets: 8, balls: 120, completed: true },
      ],
      statusText: 'India won by 9 runs',
      toss: 'Australia won the toss and opted to bowl',
      playerOfMatch: 'J. Bumrah (3/22)',
    },
    {
      id: 'demo-sl-wi-odi',
      series: 'ODI Series · 3rd ODI',
      format: 'ODI',
      status: 'completed',
      venue: 'R. Premadasa Stadium, Colombo',
      startTime: '2026-12-27T09:00:00Z',
      teams: [
        { code: 'WI', name: 'West Indies', color: '#7c2d12' },
        { code: 'SL', name: 'Sri Lanka', color: '#1d4ed8' },
      ],
      innings: [
        { teamCode: 'WI', runs: 247, wickets: 10, balls: 291, completed: true },
        { teamCode: 'SL', runs: 248, wickets: 4, balls: 274, completed: true },
      ],
      statusText: 'Sri Lanka won by 6 wickets',
      toss: 'West Indies won the toss and opted to bat',
      playerOfMatch: 'C. Asalanka (89*)',
    },
  ];

  const upcomingMatches = [
    {
      id: 'demo-ipl-mi-csk',
      series: 'TATA IPL · Match 24',
      format: 'T20',
      status: 'upcoming',
      venue: 'Wankhede Stadium, Mumbai',
      startTime: nowIso(3.0),
      teams: [
        { code: 'MI', name: 'Mumbai Indians', color: '#1d4ed8' },
        { code: 'CSK', name: 'Chennai Super Kings', color: '#ca8a04' },
      ],
      innings: [],
      statusText: 'IPL · Starts in ~3 hrs',
    },
    {
      id: 'demo-ind-aus-t20-4',
      series: 'Bilateral T20I Series · 4th T20I',
      format: 'T20I',
      status: 'upcoming',
      venue: 'Narendra Modi Stadium, Ahmedabad',
      startTime: nowIso(26),
      teams: [
        { code: 'IND', name: 'India', color: '#2563eb' },
        { code: 'AUS', name: 'Australia', color: '#ca8a04' },
      ],
      innings: [],
      statusText: 'Tomorrow · 7:00 PM IST',
    },
    {
      id: 'demo-eng-sa-odi-3',
      series: 'ODI Series · 3rd ODI',
      format: 'ODI',
      status: 'upcoming',
      venue: 'Wanderers Stadium, Johannesburg',
      startTime: nowIso(50),
      teams: [
        { code: 'SA', name: 'South Africa', color: '#16a34a' },
        { code: 'ENG', name: 'England', color: '#dc2626' },
      ],
      innings: [],
      statusText: 'Starts Jan 3 · 4:30 PM IST',
    },
    {
      id: 'demo-ban-zim-test',
      series: 'Test Series · 1st Test',
      format: 'TEST',
      status: 'upcoming',
      venue: 'Shere Bangla Stadium, Dhaka',
      startTime: nowIso(96),
      teams: [
        { code: 'BAN', name: 'Bangladesh', color: '#047857' },
        { code: 'ZIM', name: 'Zimbabwe', color: '#b91c1c' },
      ],
      innings: [],
      statusText: 'Starts Jan 5 · 9:00 AM IST',
    },
  ];

  function advanceMatch(m) {
    if (m.status !== 'live') return;
    const inn = m.innings[m.activeInningsIndex];
    const bowler = m.bowlers[m.currentBowlerIndex];
    const strikerIdx = m.batters.findIndex((b) => b.onStrike);
    const striker = m.batters[strikerIdx >= 0 ? strikerIdx : 0];
    const outcome = pickOutcome(rng);

    const isExtra = outcome === 'WD' || outcome === 'NB';
    let runsAdded = 0;
    let isWicket = false;

    if (isExtra) {
      runsAdded = 1;
      inn.runs += 1;
      bowler.runs += 1;
      m.recentBalls.push(outcome);
    } else {
      inn.balls += 1;
      bowler.balls += 1;
      striker.balls += 1;

      if (outcome === 'W') {
        isWicket = true;
        inn.wickets += 1;
        bowler.wickets += 1;
        const how = DISMISSAL_TYPES[Math.floor(rng() * DISMISSAL_TYPES.length)];
        m.dismissed.push({
          name: striker.name,
          runs: striker.runs,
          balls: striker.balls,
          fours: striker.fours,
          sixes: striker.sixes,
          dismissal: `${how} b ${bowler.name}`,
        });
        const nextName = m.benchBatters.shift();
        if (nextName && inn.wickets < 10) {
          m.batters[strikerIdx] = {
            name: nextName,
            runs: 0,
            balls: 0,
            fours: 0,
            sixes: 0,
            onStrike: true,
            out: false,
          };
        }
      } else {
        runsAdded = Number(outcome);
        inn.runs += runsAdded;
        bowler.runs += runsAdded;
        striker.runs += runsAdded;
        if (runsAdded === 4) striker.fours += 1;
        if (runsAdded === 6) striker.sixes += 1;
        if (runsAdded % 2 === 1) {
          m.batters.forEach((b) => { b.onStrike = !b.onStrike; });
        }
      }
      m.recentBalls.push(outcome);
    }

    if (m.recentBalls.length > 10) {
      m.recentBalls = m.recentBalls.slice(-10);
    }

    const overLabel = formatOvers(inn.balls);
    const commText = commentaryFor(outcome, striker.name, bowler.name, overLabel, rng);
    m.commentary.unshift({ over: overLabel, text: commText, tag: outcome });
    if (m.commentary.length > 18) m.commentary.length = 18;

    m.lastEvent = {
      type: isWicket ? 'wicket' : outcome === '4' || outcome === '6' ? 'boundary' : 'ball',
      tag: outcome,
      over: overLabel,
      text: commText,
      timestamp: new Date().toISOString(),
    };

    // Update worm at completed overs
    if (!isExtra && inn.balls % 6 === 0) {
      const overNum = inn.balls / 6;
      const existing = m.worm.find((w) => w.over === overNum);
      if (m.activeInningsIndex === 0) {
        if (existing) existing.first = inn.runs;
        else m.worm.push({ over: overNum, first: inn.runs, second: null });
      } else {
        if (existing) existing.second = inn.runs;
        else {
          const prevFirst = m.worm[m.worm.length - 1]?.first ?? inn.runs;
          m.worm.push({
            over: overNum,
            first: clamp(prevFirst + Math.round(7 + rng() * 6), inn.runs - 15, m.target || 200),
            second: inn.runs,
          });
        }
      }
      // Rotate strike & bowler at end of over
      m.batters.forEach((b) => { b.onStrike = !b.onStrike; });
      m.currentBowlerIndex = (m.currentBowlerIndex + 1) % m.bowlers.length;
    }

    // Check match status / target chase
    const maxBalls = m.maxOvers * 6;
    if (m.target != null) {
      const needed = m.target - inn.runs;
      const left = maxBalls - inn.balls;
      const battingTeam = m.teams.find((t) => t.code === inn.teamCode)?.name || inn.teamCode;
      const bowlingTeam = m.teams.find((t) => t.code !== inn.teamCode)?.name || 'Opposition';

      if (needed <= 0) {
        m.status = 'completed';
        inn.completed = true;
        m.statusText = `${battingTeam} won by ${10 - inn.wickets} wickets`;
      } else if (inn.wickets >= 10 || left <= 0) {
        m.status = 'completed';
        inn.completed = true;
        if (needed === 1) {
          m.statusText = 'Match Tied';
        } else {
          m.statusText = `${bowlingTeam} won by ${needed - 1} runs`;
        }
      } else {
        m.statusText = `${battingTeam} need ${needed} runs in ${left} balls`;
      }
    } else if (inn.wickets >= 10 || inn.balls >= maxBalls) {
      inn.completed = true;
      m.statusText = 'Innings Break';
    } else {
      const battingTeam = m.teams.find((t) => t.code === inn.teamCode)?.name || inn.teamCode;
      m.statusText = `1st Innings · ${battingTeam} CRR ${calcRate(inn.runs, inn.balls)}`;
    }
  }

  function serializeMatch(m) {
    const activeInn = m.status === 'live' ? m.innings[m.activeInningsIndex] : null;
    const crr = activeInn ? calcRate(activeInn.runs, activeInn.balls) : null;
    let rrr = null;
    if (activeInn && m.target != null && m.maxOvers) {
      const ballsLeft = m.maxOvers * 6 - activeInn.balls;
      const runsLeft = m.target - activeInn.runs;
      rrr = ballsLeft > 0 && runsLeft > 0 ? ((runsLeft * 6) / ballsLeft).toFixed(2) : '0.00';
    }

    return {
      id: m.id,
      series: m.series,
      format: m.format,
      status: m.status,
      venue: m.venue,
      startTime: m.startTime,
      toss: m.toss || null,
      playerOfMatch: m.playerOfMatch || null,
      target: m.target ?? null,
      maxOvers: m.maxOvers ?? null,
      crr,
      rrr,
      statusText: m.statusText,
      teams: m.teams,
      innings: m.innings.map((inn) => ({
        teamCode: inn.teamCode,
        runs: inn.runs,
        wickets: inn.wickets,
        overs: formatOvers(inn.balls),
        balls: inn.balls,
        completed: !!inn.completed,
        declared: !!inn.declared,
      })),
      batters: m.batters ? m.batters.map((b) => ({ ...b })) : [],
      dismissed: m.dismissed ? m.dismissed.map((d) => ({ ...d })) : [],
      bowlers: m.bowlers
        ? m.bowlers.map((b) => ({
            ...b,
            overs: formatOvers(b.balls),
            econ: calcRate(b.runs, b.balls),
          }))
        : [],
      recentBalls: m.recentBalls ? [...m.recentBalls] : [],
      commentary: m.commentary ? m.commentary.slice(0, 12) : [],
      worm: m.worm ? m.worm.map((w) => ({ ...w })) : [],
      lastEvent: m.lastEvent || null,
    };
  }

  return {
    tick() {
      liveMatches.forEach((m) => advanceMatch(m));
    },
    getAllMatches() {
      return [
        ...liveMatches.map(serializeMatch),
        ...completedMatches.map(serializeMatch),
        ...upcomingMatches.map(serializeMatch),
      ];
    },
  };
}
