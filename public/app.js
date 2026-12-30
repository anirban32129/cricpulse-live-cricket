const state = {
  filter: 'live',
  matches: [],
  meta: null,
  activeMatchId: null,
  lastAnnouncedKey: '',
  pollTimer: null,
};

const els = {
  modeSubtitle: document.getElementById('modeSubtitle'),
  quotaChipText: document.getElementById('quotaChipText'),
  statusDot: document.getElementById('statusDot'),
  refreshBtn: document.getElementById('refreshBtn'),
  openSettingsBtn: document.getElementById('openSettingsBtn'),
  syncMeta: document.getElementById('syncMeta'),
  errorBanner: document.getElementById('errorBanner'),
  liveAnnouncer: document.getElementById('liveAnnouncer'),
  priorityBar: document.getElementById('priorityBar'),
  priorityBarTag: document.getElementById('priorityBarTag'),
  priorityBarReason: document.getElementById('priorityBarReason'),
  priorityBarTime: document.getElementById('priorityBarTime'),
  tabs: Array.from(document.querySelectorAll('[role="tab"]')),
  panels: Array.from(document.querySelectorAll('[role="tabpanel"]')),
  matchDialog: document.getElementById('matchDialog'),
  matchDialogSeries: document.getElementById('matchDialogSeries'),
  matchDialogTitle: document.getElementById('matchDialogTitle'),
  matchDialogVenue: document.getElementById('matchDialogVenue'),
  matchDialogBody: document.getElementById('matchDialogBody'),
  settingsDialog: document.getElementById('settingsDialog'),
  stProvider: document.getElementById('stProvider'),
  stWindowState: document.getElementById('stWindowState'),
  stUsage: document.getElementById('stUsage'),
  stMeter: document.getElementById('stMeter'),
  stTtl: document.getElementById('stTtl'),
  stNext: document.getElementById('stNext'),
  pollSlider: document.getElementById('pollSlider'),
  pollSecLabel: document.getElementById('pollSecLabel'),
  pollFitBadge: document.getElementById('pollFitBadge'),
  pollCalcOutput: document.getElementById('pollCalcOutput'),
};

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function ballClass(tag) {
  if (tag === '4') return 'ball-chip ball-4';
  if (tag === '6') return 'ball-chip ball-6';
  if (tag === 'W') return 'ball-chip ball-W';
  return 'ball-chip';
}

function formatClock(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function formatDuration(sec) {
  if (sec < 60) return `${sec}s`;
  const m = Math.round(sec / 60);
  return `${m} min`;
}

// Accessible light-dismiss fallback for browsers without <dialog closedby="any">
if (!('closedBy' in HTMLDialogElement.prototype)) {
  const outside = (e, dialog) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => { pressedOutside = outside(e, dialog); });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && outside(e, dialog)) dialog.close();
    });
  }
}

function selectTab(filter, { focusTab = false } = {}) {
  state.filter = filter;
  for (const tab of els.tabs) {
    const active = tab.dataset.filter === filter;
    tab.ariaSelected = String(active);
    tab.tabIndex = active ? 0 : -1;
    if (active) {
      tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      if (focusTab) tab.focus();
    }
  }
  for (const panel of els.panels) {
    const active = panel.id === `panel-${filter}`;
    if (active) {
      panel.removeAttribute('hidden');
    } else {
      panel.hidden = 'until-found';
    }
  }
}

for (const tab of els.tabs) {
  tab.addEventListener('click', () => selectTab(tab.dataset.filter));
  tab.addEventListener('keydown', (e) => {
    const idx = els.tabs.indexOf(tab);
    let nextIdx = -1;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % els.tabs.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + els.tabs.length) % els.tabs.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = els.tabs.length - 1;
    if (nextIdx >= 0) {
      e.preventDefault();
      selectTab(els.tabs[nextIdx].dataset.filter, { focusTab: true });
    }
  });
}

for (const panel of els.panels) {
  panel.addEventListener('beforematch', () => {
    const filter = panel.id.replace('panel-', '');
    selectTab(filter);
  });
}

function inningsScoreFor(match, teamCode) {
  const list = (match.innings || []).filter((i) => i.teamCode === teamCode);
  if (list.length === 0) return null;
  const score = list.map((i) => `${i.runs}/${i.wickets}${i.declared ? 'd' : ''}`).join(' & ');
  const last = list[list.length - 1];
  return { score, overs: last.overs ? `${last.overs} ov` : '' };
}

function renderCard(match) {
  const badgeClass =
    match.status === 'live' ? 'badge badge-live' :
    match.status === 'completed' ? 'badge badge-done' : 'badge badge-upcoming';
  const badgeLabel =
    match.status === 'live' ? 'Live' :
    match.status === 'completed' ? 'Result' : match.format;

  const teamRows = match.teams.map((t) => {
    const sc = inningsScoreFor(match, t.code);
    return `
      <div class="team-row">
        <div class="team-id">
          <span class="team-swatch" style="background:${escapeHtml(t.color)}">${escapeHtml(t.code.slice(0, 3))}</span>
          <span class="team-name">${escapeHtml(t.name)}</span>
        </div>
        <div class="team-score">
          ${sc ? `<span class="score-main">${escapeHtml(sc.score)}</span><span class="score-overs">${escapeHtml(sc.overs)}</span>` : `<span class="score-overs">Yet to bat</span>`}
        </div>
      </div>
    `;
  }).join('');

  const rates = [];
  if (match.crr) rates.push(`CRR ${escapeHtml(match.crr)}`);
  if (match.rrr) rates.push(`RRR ${escapeHtml(match.rrr)}`);

  const recentBalls = match.status === 'live' && match.recentBalls?.length
    ? `<div class="balls-strip" aria-label="Recent deliveries">${match.recentBalls.slice(-6).map((b) => `<span class="${ballClass(b)}">${escapeHtml(b)}</span>`).join('')}</div>`
    : '';

  const pri = match.priority || null;
  const priBadge = pri?.tag === 'india'
    ? `<span class="badge badge-india">★ India</span>`
    : pri?.tag === 'ipl'
    ? `<span class="badge badge-ipl">★ IPL</span>`
    : '';

  return `
    <button type="button" class="match-card ${pri?.score > 0 ? 'is-priority' : ''}" data-match-id="${escapeHtml(match.id)}">
      <div class="card-top">
        <span class="series-label">${escapeHtml(match.series)}</span>
        <div style="display:flex;align-items:center;gap:0.35rem;flex:none;">
          ${priBadge}
          <span class="${badgeClass}">${escapeHtml(badgeLabel)}</span>
        </div>
      </div>
      <div class="teams-list">${teamRows}</div>
      <div class="card-meta">
        <p class="status-line ${match.status === 'completed' ? 'is-result' : ''}">${escapeHtml(match.statusText)}</p>
        ${(rates.length || recentBalls) ? `<div class="rates-row"><span class="tabular">${rates.join(' · ')}</span>${recentBalls}</div>` : ''}
      </div>
    </button>
  `;
}

function renderLists() {
  const buckets = {
    live: state.matches.filter((m) => m.status === 'live'),
    completed: state.matches.filter((m) => m.status === 'completed'),
    upcoming: state.matches.filter((m) => m.status === 'upcoming'),
    all: state.matches,
  };

  for (const key of Object.keys(buckets)) {
    const countEl = document.getElementById(`count-${key}`);
    if (countEl) countEl.textContent = String(buckets[key].length);
    const gridEl = document.getElementById(`grid-${key}`);
    if (!gridEl) continue;
    if (buckets[key].length === 0) {
      gridEl.innerHTML = `<div class="empty-state">No ${key === 'all' ? '' : key + ' '}matches right now.</div>`;
    } else {
      gridEl.innerHTML = buckets[key].map(renderCard).join('');
    }
  }
}

document.addEventListener('click', (e) => {
  const card = e.target.closest('.match-card');
  if (card) {
    state.activeMatchId = card.dataset.matchId;
    renderMatchDialog();
    if (!els.matchDialog.open) els.matchDialog.showModal();
  }
});

function buildWormSvg(match) {
  const data = match.worm || [];
  if (data.length < 2) return '';
  const w = 640;
  const h = 190;
  const pad = { top: 16, right: 16, bottom: 26, left: 38 };
  const maxOver = Math.max(...data.map((d) => d.over), match.maxOvers || 20);
  const maxRuns = Math.max(
    ...data.flatMap((d) => [d.first ?? 0, d.second ?? 0]),
    match.target || 0,
    60
  );
  const x = (over) => pad.left + (over / maxOver) * (w - pad.left - pad.right);
  const y = (runs) => h - pad.bottom - (runs / maxRuns) * (h - pad.top - pad.bottom);

  const linePath = (key) => {
    const pts = data.filter((d) => typeof d[key] === 'number');
    if (pts.length < 2) return '';
    return pts.map((d, i) => `${i === 0 ? 'M' : 'L'} ${x(d.over).toFixed(1)} ${y(d[key]).toFixed(1)}`).join(' ');
  };

  const p1 = linePath('first');
  const p2 = linePath('second');
  const c1 = match.teams[0]?.color || '#ca8a04';
  const c2 = match.teams[1]?.color || '#2563eb';

  return `
    <div class="worm-card">
      <h3 class="section-heading">Run Progression (Worm)</h3>
      <svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Run progression chart">
        ${[0, 0.5, 1].map((t) => {
          const val = Math.round(maxRuns * t);
          const py = y(val).toFixed(1);
          return `<line x1="${pad.left}" y1="${py}" x2="${w - pad.right}" y2="${py}" stroke="currentColor" opacity="0.14" />
                  <text x="${pad.left - 6}" y="${Number(py) + 4}" text-anchor="end" font-size="11" fill="currentColor" opacity="0.65">${val}</text>`;
        }).join('')}
        ${p1 ? `<path d="${p1}" fill="none" stroke="${escapeHtml(c1)}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" />` : ''}
        ${p2 ? `<path d="${p2}" fill="none" stroke="${escapeHtml(c2)}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" />` : ''}
        <text x="${w / 2}" y="${h - 6}" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.65">Overs (0 – ${maxOver})</text>
      </svg>
      <div class="worm-legend">
        <span class="legend-item"><span class="legend-line" style="background:${escapeHtml(c1)}"></span>${escapeHtml(match.teams[0]?.name || 'Team 1')}</span>
        ${p2 ? `<span class="legend-item"><span class="legend-line" style="background:${escapeHtml(c2)}"></span>${escapeHtml(match.teams[1]?.name || 'Team 2')}</span>` : ''}
      </div>
    </div>
  `;
}

function renderMatchDialog() {
  const match = state.matches.find((m) => m.id === state.activeMatchId);
  if (!match) return;

  els.matchDialogSeries.textContent = match.series;
  els.matchDialogTitle.textContent = match.teams.map((t) => t.name).join(' vs ');
  els.matchDialogVenue.textContent = match.venue + (match.toss ? ` · ${match.toss}` : '');

  const parts = [`<div class="detail-status">${escapeHtml(match.statusText)}</div>`];

  if (match.playerOfMatch) {
    parts.push(`<p class="calc-note"><strong>Player of the Match:</strong> ${escapeHtml(match.playerOfMatch)}</p>`);
  }

  if (match.batters?.length || match.dismissed?.length) {
    const rows = [
      ...(match.batters || []).map((b) => `
        <tr>
          <th scope="row">${escapeHtml(b.name)}${b.onStrike ? ' *' : ''}<span class="dismissal-note">batting</span></th>
          <td><strong>${b.runs}</strong></td>
          <td>${b.balls}</td>
          <td>${b.fours}</td>
          <td>${b.sixes}</td>
          <td>${b.balls > 0 ? ((b.runs * 100) / b.balls).toFixed(1) : '0.0'}</td>
        </tr>
      `),
      ...(match.dismissed || []).map((b) => `
        <tr>
          <th scope="row">${escapeHtml(b.name)}<span class="dismissal-note">${escapeHtml(b.dismissal)}</span></th>
          <td>${b.runs}</td>
          <td>${b.balls}</td>
          <td>${b.fours}</td>
          <td>${b.sixes}</td>
          <td>${b.balls > 0 ? ((b.runs * 100) / b.balls).toFixed(1) : '0.0'}</td>
        </tr>
      `),
    ].join('');

    parts.push(`
      <div class="table-wrapper" tabindex="0" role="region" aria-label="Batting scorecard">
        <table class="stats-table">
          <caption>Batting</caption>
          <thead><tr><th>Batter</th><th>R</th><th>B</th><th>4s</th><th>6s</th><th>SR</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `);
  }

  if (match.bowlers?.length) {
    const rows = match.bowlers.map((b) => `
      <tr>
        <th scope="row">${escapeHtml(b.name)}</th>
        <td>${escapeHtml(b.overs)}</td>
        <td>${b.maidens}</td>
        <td>${b.runs}</td>
        <td><strong>${b.wickets}</strong></td>
        <td>${escapeHtml(b.econ)}</td>
      </tr>
    `).join('');

    parts.push(`
      <div class="table-wrapper" tabindex="0" role="region" aria-label="Bowling scorecard">
        <table class="stats-table">
          <caption>Bowling</caption>
          <thead><tr><th>Bowler</th><th>O</th><th>M</th><th>R</th><th>W</th><th>ECON</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `);
  }

  const worm = buildWormSvg(match);
  if (worm) parts.push(worm);

  if (match.commentary?.length) {
    parts.push(`
      <section>
        <h3 class="section-heading">Recent Balls &amp; Commentary</h3>
        <ul class="comm-list">
          ${match.commentary.map((c) => `
            <li class="comm-item">
              <span class="comm-over tabular">${escapeHtml(c.over)}</span>
              <span class="${ballClass(c.tag)}">${escapeHtml(c.tag)}</span>
              <span>${escapeHtml(c.text)}</span>
            </li>
          `).join('')}
        </ul>
      </section>
    `);
  }

  if (parts.length === 1) {
    parts.push(`<p class="calc-note">Detailed scorecard and commentary appear once play starts or when provided by your API tier.</p>`);
  }

  els.matchDialogBody.innerHTML = parts.join('');
}

function updateHeaderAndSettings() {
  const m = state.meta;
  if (!m) return;

  const isDemo = m.mode === 'demo';
  const providerLabel =
    m.provider === 'cricketdata' ? 'CricketData.org' :
    m.provider === 'highlightly' ? 'Highlightly API' : 'Demo Live Engine';

  els.modeSubtitle.textContent = isDemo
    ? 'Live Demo · Zero API Key Needed'
    : `${providerLabel} · Shared Backend Cache`;

  els.statusDot.classList.toggle('is-live', m.liveMatchCount > 0);
  els.quotaChipText.textContent = isDemo
    ? `Demo · ${m.liveMatchCount} Live`
    : `${m.hitsToday}/${m.dailyLimit} hits`;

  els.syncMeta.textContent = isDemo
    ? `Last tick ${formatClock(m.lastFetchAt)} · every ${m.demoTickSec}s`
    : `Synced ${formatClock(m.lastFetchAt)} · cached`;

  if (m.lastError) {
    els.errorBanner.textContent = m.lastError;
    els.errorBanner.hidden = false;
  } else {
    els.errorBanner.hidden = true;
  }

  const windowLabels = {
    'india-priority': `★ India Priority Live (${m.liveMatchCount} live · 1 req/tick)`,
    'ipl-priority': `★ IPL Priority Live (${m.liveMatchCount} live · 1 req/tick)`,
    'overlap-live': `Overlap Live (${m.liveMatchCount} matches · 1 req/tick)`,
    'live-window': `Live Match (${m.liveMatchCount} active)`,
    'pre-match': 'Waking Soon (pre-match)',
    'sleep': 'Sleeping (0 req/hr)',
  };

  if (els.priorityBar) {
    if (m.peakWindow) {
      const pw = m.peakWindow;
      const fmtIst = (iso) => new Date(iso).toLocaleTimeString('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      });
      els.priorityBar.hidden = false;
      els.priorityBarTag.textContent =
        pw.priorityTag === 'india' ? '★ India Priority' :
        pw.priorityTag === 'ipl' ? '★ IPL Priority' : 'Peak Overlap';
      els.priorityBarTag.className =
        pw.priorityTag === 'india' ? 'badge badge-india' :
        pw.priorityTag === 'ipl' ? 'badge badge-ipl' : 'badge badge-priority';
      els.priorityBarReason.textContent = pw.reason;
      els.priorityBarTime.textContent = `${fmtIst(pw.start)} – ${fmtIst(pw.end)} IST · ~${m.adaptivePollSec}s poll`;
    } else {
      els.priorityBar.hidden = true;
    }
  }

  els.stProvider.textContent = providerLabel;
  if (els.stWindowState) {
    els.stWindowState.textContent = windowLabels[m.pollingState] || m.pollingState || 'Live';
  }
  els.stUsage.textContent = isDemo ? '0 / ∞ (demo)' : `${m.hitsToday} / ${m.dailyLimit}`;
  const pct = isDemo ? 0 : Math.min(100, Math.round((m.hitsToday / Math.max(1, m.dailyLimit)) * 100));
  els.stMeter.style.width = `${pct}%`;
  els.stTtl.textContent = isDemo
    ? `${m.demoTickSec}s tick (live API ~${m.adaptivePollSec}s)`
    : `${m.adaptivePollSec}s adaptive`;
  els.stNext.textContent = formatClock(m.nextFetchAt);
}

function announceHighlights() {
  const live = state.matches.find((m) => m.status === 'live' && m.lastEvent && (m.lastEvent.type === 'wicket' || m.lastEvent.type === 'boundary'));
  if (!live) return;
  const key = `${live.id}-${live.lastEvent.over}-${live.lastEvent.tag}`;
  if (key !== state.lastAnnouncedKey) {
    state.lastAnnouncedKey = key;
    els.liveAnnouncer.textContent = `${live.series}: ${live.lastEvent.text}`;
  }
}

async function fetchMatches({ force = false } = {}) {
  els.refreshBtn.classList.add('is-spinning');
  try {
    const res = await fetch(`/api/matches${force ? '?force=1' : ''}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`Server returned HTTP ${res.status}`);
    const data = await res.json();
    state.matches = Array.isArray(data.matches) ? data.matches : [];
    state.meta = data;
    renderLists();
    updateHeaderAndSettings();
    announceHighlights();
    if (els.matchDialog.open && state.activeMatchId) {
      renderMatchDialog();
    }
    scheduleNextPoll();
  } catch (err) {
    els.errorBanner.textContent = `Could not reach backend: ${err.message}`;
    els.errorBanner.hidden = false;
  } finally {
    els.refreshBtn.classList.remove('is-spinning');
  }
}

function scheduleNextPoll() {
  clearTimeout(state.pollTimer);
  const ms = state.meta?.mode === 'demo'
    ? Math.max(4, state.meta.demoTickSec || 6) * 1000
    : 30_000;
  state.pollTimer = setTimeout(() => fetchMatches({ force: false }), ms);
}

function updatePollCalculator() {
  const sec = Number(els.pollSlider.value);
  els.pollSecLabel.textContent = formatDuration(sec);
  const hrsCovered = ((100 * sec) / 3600).toFixed(1);
  const perDay = Math.ceil(86400 / sec);
  els.pollCalcOutput.textContent = `100 free hits cover ${hrsCovered} hrs of live play (0 req/hr when idle) · ${perDay.toLocaleString()} req if run 24h`;

  if (perDay <= 100) {
    els.pollFitBadge.textContent = '24h Free';
    els.pollFitBadge.className = 'badge badge-ok';
  } else if (sec >= 36) {
    els.pollFitBadge.textContent = `Free ${hrsCovered}h Window`;
    els.pollFitBadge.className = 'badge badge-ok';
  } else if (perDay <= 7500) {
    els.pollFitBadge.textContent = 'Fits $9.49/mo Plan';
    els.pollFitBadge.className = 'badge badge-upcoming';
  } else {
    els.pollFitBadge.textContent = 'Needs Higher Plan';
    els.pollFitBadge.className = 'badge badge-warn';
  }
}

document.querySelectorAll('.preset-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    els.pollSlider.value = btn.dataset.sec;
    updatePollCalculator();
  });
});

els.refreshBtn.addEventListener('click', () => fetchMatches({ force: true }));
els.openSettingsBtn.addEventListener('click', () => {
  updatePollCalculator();
  els.settingsDialog.showModal();
});
els.pollSlider.addEventListener('input', updatePollCalculator);

fetchMatches();
