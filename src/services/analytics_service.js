/**
 * Computes comparative student group metrics, progress scores, weekly timelines,
 * inactive alerts, and safe CSV exports.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKS_WINDOW = 8;
const DAYS_WINDOW = 14;

function getWeekStartUtc(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay(); // 0=Sun..6=Sat
  const diff = (day + 6) % 7; // Monday start
  d.setUTCDate(d.getUTCDate() - diff);
  return d;
}

function buildWeekBuckets(now = new Date()) {
  const currentMonday = getWeekStartUtc(now);
  const buckets = [];
  for (let i = WEEKS_WINDOW - 1; i >= 0; i--) {
    const start = new Date(currentMonday.getTime() - i * 7 * DAY_MS);
    const label = `${String(start.getUTCDate()).padStart(2, '0')}/${String(start.getUTCMonth() + 1).padStart(2, '0')}`;
    buckets.push({
      key: start.toISOString().slice(0, 10),
      label,
      startMs: start.getTime(),
      endMs: start.getTime() + 7 * DAY_MS,
    });
  }
  return buckets;
}

function buildDayBuckets(now = new Date()) {
  const todayUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  const buckets = [];
  for (let i = DAYS_WINDOW - 1; i >= 0; i--) {
    const start = new Date(todayUtc.getTime() - i * DAY_MS);
    const label = `${String(start.getUTCDate()).padStart(2, '0')}/${String(start.getUTCMonth() + 1).padStart(2, '0')}`;
    buckets.push({
      key: start.toISOString().slice(0, 10),
      label,
      startMs: start.getTime(),
      endMs: start.getTime() + DAY_MS,
    });
  }
  return buckets;
}

export function normalizeCourseList(groups) {
  const map = new Map();
  for (const g of groups) {
    const raw = (g.course || 'General').trim() || 'General';
    const key = raw.toLowerCase();
    if (!map.has(key)) {
      map.set(key, raw);
    } else if (raw === raw.toUpperCase() && map.get(key) !== raw) {
      // Prefer uppercase canonical form like "2026B" over "2026b"
      map.set(key, raw);
    }
  }
  return [...map.values()].sort((a, b) => a.localeCompare(b, 'es'));
}

export function computeGroupMetrics(group, now = new Date()) {
  const nowMs = now.getTime();
  const commits = Array.isArray(group.commits) ? group.commits : [];
  const totalCommits = Math.max(Number(group.totalCommitCount) || 0, commits.length);
  const targetCommits = Math.max(1, Number(group.targetCommits) || 30);

  let commitsLast7d = 0;
  let commitsLast30d = 0;
  const activeDaySet = new Set();
  const contributorMap = new Map();
  const weekBuckets = buildWeekBuckets(now);
  const weeklyCounts = new Array(weekBuckets.length).fill(0);
  const dayBuckets = buildDayBuckets(now);
  const dailyCounts = new Array(dayBuckets.length).fill(0);

  let latestCommitMs = null;

  for (const commit of commits) {
    const ts = Date.parse(commit.date);
    if (!Number.isFinite(ts)) continue;

    if (latestCommitMs === null || ts > latestCommitMs) {
      latestCommitMs = ts;
    }

    const ageMs = nowMs - ts;
    if (ageMs <= 7 * DAY_MS && ageMs >= -DAY_MS) {
      commitsLast7d += 1;
    }
    if (ageMs <= 30 * DAY_MS && ageMs >= -DAY_MS) {
      commitsLast30d += 1;
      activeDaySet.add(new Date(ts).toISOString().slice(0, 10));
    }

    for (let i = 0; i < weekBuckets.length; i++) {
      if (ts >= weekBuckets[i].startMs && ts < weekBuckets[i].endMs) {
        weeklyCounts[i] += 1;
        break;
      }
    }

    for (let i = 0; i < dayBuckets.length; i++) {
      if (ts >= dayBuckets[i].startMs && ts < dayBuckets[i].endMs) {
        dailyCounts[i] += 1;
        break;
      }
    }

    const key = (commit.authorLogin || commit.authorName || 'Desconocido').toLowerCase();
    const prev = contributorMap.get(key) || {
      name: commit.authorName || commit.authorLogin || 'Desconocido',
      login: commit.authorLogin || '',
      avatar: commit.authorAvatar || '',
      commits: 0,
      lastCommitAt: commit.date,
    };
    prev.commits += 1;
    if (!prev.avatar && commit.authorAvatar) prev.avatar = commit.authorAvatar;
    if (Date.parse(commit.date) > Date.parse(prev.lastCommitAt)) {
      prev.lastCommitAt = commit.date;
    }
    contributorMap.set(key, prev);
  }

  const contributors = [...contributorMap.values()]
    .sort((a, b) => b.commits - a.commits)
    .map((c) => ({
      ...c,
      sharePct: commits.length > 0 ? Math.round((c.commits / commits.length) * 100) : 0,
    }));

  const daysSinceLastCommit =
    latestCommitMs === null ? null : Math.max(0, Math.floor((nowMs - latestCommitMs) / DAY_MS));

  let status = 'inactive';
  let statusLabel = 'Sin actividad';
  if (daysSinceLastCommit !== null && daysSinceLastCommit <= 3) {
    status = 'active';
    statusLabel = 'Activo';
  } else if (daysSinceLastCommit !== null && daysSinceLastCommit <= 7) {
    status = 'moderate';
    statusLabel = 'Ritmo moderado';
  } else if (totalCommits > 0) {
    status = 'inactive';
    statusLabel = `Inactivo (${daysSinceLastCommit}d)`;
  }

  const goalProgressPct = Math.min(100, Math.round((totalCommits / targetCommits) * 100));

  // Normalize languages to top 4 percentages
  const langEntries = Object.entries(group.languages || {}).filter(([, v]) => Number(v) > 0);
  const totalLangBytes = langEntries.reduce((acc, [, v]) => acc + Number(v), 0);
  const topLanguages = langEntries
    .sort((a, b) => Number(b[1]) - Number(a[1]))
    .slice(0, 4)
    .map(([name, bytes]) => ({
      name,
      pct: totalLangBytes > 0 ? Math.round((Number(bytes) / totalLangBytes) * 100) : 0,
    }));

  return {
    id: group.id,
    name: group.name,
    course: group.course || 'General',
    owner: group.owner,
    repo: group.repo,
    repoUrl: group.repoUrl,
    members: group.members || [],
    targetCommits,
    visible: group.visible !== false,
    isPrivate: Boolean(group.isPrivate),
    defaultBranch: group.defaultBranch || 'main',
    description: group.description || '',
    totalCommits,
    recentCommitsCount: commits.length,
    commitsLast7d,
    commitsLast30d,
    activeDays30d: activeDaySet.size,
    contributorsCount: contributors.length,
    contributors,
    branchesCount: Number(group.branchesCount) || 0,
    openPrs: Number(group.openPrs) || 0,
    mergedPrs: Number(group.mergedPrs) || 0,
    goalProgressPct,
    status,
    statusLabel,
    lastCommitAt: latestCommitMs ? new Date(latestCommitMs).toISOString() : null,
    daysSinceLastCommit,
    topLanguages,
    weeklyCounts,
    dailyCounts,
    lastSyncedAt: group.lastSyncedAt || null,
    syncError: group.syncError || null,
  };
}

export function buildDashboardAnalytics(groups, now = new Date()) {
  const weekBuckets = buildWeekBuckets(now);
  const dayBuckets = buildDayBuckets(now);
  const enriched = groups.map((g) => computeGroupMetrics(g, now));

  const maxCommits = Math.max(1, ...enriched.map((g) => g.totalCommits));
  const max7d = Math.max(1, ...enriched.map((g) => g.commitsLast7d));
  const maxActiveDays = Math.max(1, ...enriched.map((g) => g.activeDays30d));

  for (const g of enriched) {
    // Weighted comparative score (0..100):
    // 45% milestone progress + 25% relative volume + 20% 7-day momentum + 10% consistency
    const relVolume = (g.totalCommits / maxCommits) * 100;
    const relMomentum = g.commitsLast7d > 0 ? (g.commitsLast7d / max7d) * 100 : 0;
    const relConsistency = g.activeDays30d > 0 ? (g.activeDays30d / maxActiveDays) * 100 : 0;

    g.comparativeScore = Math.round(
      g.goalProgressPct * 0.45 +
        relVolume * 0.25 +
        relMomentum * 0.2 +
        relConsistency * 0.1,
    );
  }

  enriched.sort((a, b) => {
    if (b.comparativeScore !== a.comparativeScore) {
      return b.comparativeScore - a.comparativeScore;
    }
    if (b.totalCommits !== a.totalCommits) {
      return b.totalCommits - a.totalCommits;
    }
    return b.commitsLast7d - a.commitsLast7d;
  });

  enriched.forEach((g, index) => {
    g.rank = index + 1;
  });

  const totalGroups = enriched.length;
  const totalCommitsAll = enriched.reduce((sum, g) => sum + g.totalCommits, 0);
  const commits7dAll = enriched.reduce((sum, g) => sum + g.commitsLast7d, 0);
  const activeGroups = enriched.filter((g) => g.status === 'active').length;
  const inactiveGroups = enriched.filter((g) => g.status === 'inactive').length;
  const avgCommits = totalGroups > 0 ? Math.round(totalCommitsAll / totalGroups) : 0;
  const avgProgressPct =
    totalGroups > 0
      ? Math.round(
          enriched.reduce((sum, g) => sum + g.goalProgressPct, 0) / totalGroups,
        )
      : 0;

  const courses = normalizeCourseList(enriched);

  return {
    generatedAt: now.toISOString(),
    summary: {
      totalGroups,
      totalCommits: totalCommitsAll,
      commitsLast7d: commits7dAll,
      averageCommits: avgCommits,
      averageProgressPct: avgProgressPct,
      activeGroups,
      inactiveGroups,
    },
    courses,
    weekLabels: weekBuckets.map((b) => b.label),
    dayLabels: dayBuckets.map((b) => b.label),
    groups: enriched,
  };
}

function escapeCsvCell(value) {
  const str = String(value ?? '');
  // Neutralize CSV formula injection in Excel/Sheets
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function generateGroupsCsv(groups) {
  const analytics = buildDashboardAnalytics(groups);
  const header = [
    'Ranking',
    'Grupo',
    'Curso',
    'Repositorio',
    'Estado',
    'Indice Comparativo',
    'Meta Commits',
    'Avance Meta (%)',
    'Total Commits',
    'Commits 7 dias',
    'Dias Activos (30d)',
    'Autores',
    'Ramas',
    'PRs Abiertos',
    'PRs Fusionados',
    'Ultimo Commit',
  ];

  const rows = analytics.groups.map((g) => [
    g.rank,
    g.name,
    g.course,
    g.repoUrl,
    g.statusLabel,
    g.comparativeScore,
    g.targetCommits,
    g.goalProgressPct,
    g.totalCommits,
    g.commitsLast7d,
    g.activeDays30d,
    g.contributorsCount,
    g.branchesCount,
    g.openPrs,
    g.mergedPrs,
    g.lastCommitAt || 'Sin commits',
  ]);

  return [header, ...rows]
    .map((row) => row.map(escapeCsvCell).join(','))
    .join('\n');
}
