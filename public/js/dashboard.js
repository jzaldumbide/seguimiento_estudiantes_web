(() => {
  const {
    el,
    clearChildren,
    initThemeToggle,
    getResolvedTheme,
    setupDialogLightDismiss,
    closeDialogAnimated,
    showToast,
    formatRelativeTime,
    formatFullDate,
    statusPillClass,
    safeExternalUrl,
    apiJson,
  } = window.AppCommon;

  const state = {
    data: null,
    selectedCourse: '',
    searchQuery: '',
    trendRange: '14d', // '14d' | '8w'
    barChart: null,
    lineChart: null,
  };

  const CHART_PALETTE = [
    '#6366f1',
    '#10b981',
    '#f59e0b',
    '#ec4899',
    '#0ea5e9',
    '#8b5cf6',
    '#f97316',
    '#14b8a6',
  ];

  initThemeToggle();

  const dialog = document.getElementById('groupDetailDialog');
  setupDialogLightDismiss(dialog);
  document
    .getElementById('closeGroupDialogBtn')
    .addEventListener('click', () => closeDialogAnimated(dialog));

  window.addEventListener('app:themechange', () => {
    if (state.data) renderCharts(getFilteredGroups());
  });

  function getFilteredGroups() {
    if (!state.data) return [];
    const q = state.searchQuery.trim().toLowerCase();
    return state.data.groups.filter((g) => {
      if (!q) return true;
      const haystack = [
        g.name,
        g.course,
        g.owner,
        g.repo,
        ...(g.members || []),
        ...(g.contributors || []).map((c) => c.name),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }

  async function loadDashboard() {
    const refreshBtn = document.getElementById('refreshBtn');
    refreshBtn.disabled = true;
    try {
      const qs = state.selectedCourse
        ? `?course=${encodeURIComponent(state.selectedCourse)}`
        : '';
      const data = await apiJson(`/api/dashboard${qs}`);
      state.data = data;

      document.getElementById('siteTitle').textContent = data.siteTitle;
      document.title = data.siteTitle;
      document.getElementById('lastUpdatedLabel').textContent =
        `Actualizado: ${formatFullDate(data.generatedAt)}`;

      renderCourseOptions(data.courses || []);
      renderKpis(data.summary);
      renderFilteredView();
    } catch (err) {
      showToast(`Error al cargar el dashboard: ${err.message}`);
    } finally {
      refreshBtn.disabled = false;
    }
  }

  function renderCourseOptions(courses) {
    const select = document.getElementById('courseFilter');
    const prev = state.selectedCourse;
    clearChildren(select);
    select.appendChild(el('option', { value: '', textContent: 'Todos los cursos' }));
    for (const course of courses) {
      select.appendChild(el('option', { value: course, textContent: course }));
    }
    const matching = courses.find((c) => c.toLowerCase() === prev.toLowerCase());
    select.value = matching || '';
  }

  function renderKpis(summary) {
    document.getElementById('kpiGroups').textContent = String(summary.totalGroups);
    document.getElementById('kpiActiveSub').textContent =
      `${summary.activeGroups} activos en los últimos 3 días`;
    document.getElementById('kpiTotalCommits').textContent = String(summary.totalCommits);
    document.getElementById('kpiAvgCommits').textContent =
      `Promedio: ${summary.averageCommits} commits/grupo`;
    document.getElementById('kpiWeekCommits').textContent = String(summary.commitsLast7d);
    document.getElementById('kpiAvgProgress').textContent = `${summary.averageProgressPct}%`;
    document.getElementById('kpiInactiveSub').textContent =
      `${summary.inactiveGroups} grupos con >7 días sin commits`;
  }

  function renderFilteredView() {
    const groups = getFilteredGroups();
    renderPodium(groups);
    renderLeaderboard(groups);
    renderCharts(groups);
  }

  function renderPodium(groups) {
    const section = document.getElementById('podiumSection');
    const grid = document.getElementById('podiumGrid');
    clearChildren(grid);

    if (groups.length === 0) {
      section.classList.add('hidden');
      return;
    }

    section.classList.remove('hidden');
    const top3 = groups.slice(0, 3);
    const rankLabels = ['1.° Lugar', '2.° Lugar', '3.° Lugar'];

    top3.forEach((g, idx) => {
      const pos = idx + 1;
      const card = el(
        'article',
        {
          className: `podium-card podium-${pos}`,
          tabindex: '0',
          role: 'button',
          'aria-label': `Ver detalle de ${g.name}`,
          onClick: () => openGroupDetail(g.id),
          onKeydown: (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              openGroupDetail(g.id);
            }
          },
        },
        [
          el('div', { className: 'podium-head' }, [
            el('div', { className: 'podium-title-wrap' }, [
              el('span', { className: 'podium-name', textContent: g.name }),
              el('span', {
                className: 'podium-repo',
                textContent: `${g.owner}/${g.repo}`,
              }),
            ]),
            el('span', {
              className: `rank-badge rank-${pos}`,
              textContent: rankLabels[idx],
            }),
          ]),
          el('div', { className: 'podium-metrics' }, [
            el('div', { className: 'podium-metric' }, [
              el('span', { textContent: 'Commits' }),
              el('strong', { textContent: String(g.totalCommits) }),
            ]),
            el('div', { className: 'podium-metric' }, [
              el('span', { textContent: 'Últimos 7d' }),
              el('strong', {
                className: g.commitsLast7d > 0 ? 'velocity-positive' : '',
                textContent: `+${g.commitsLast7d}`,
              }),
            ]),
            el('div', { className: 'podium-metric' }, [
              el('span', { textContent: 'Índice' }),
              el('strong', { textContent: `${g.comparativeScore}` }),
            ]),
          ]),
          el('div', { className: 'progress-meta' }, [
            el('span', { textContent: `${g.goalProgressPct}% de meta (${g.totalCommits}/${g.targetCommits})` }),
            el('span', { className: 'group-sub', textContent: formatRelativeTime(g.lastCommitAt) }),
          ]),
          el('progress', {
            className: 'progress-bar',
            max: '100',
            value: String(g.goalProgressPct),
            'aria-label': `Avance de ${g.name}: ${g.goalProgressPct}%`,
          }),
        ],
      );
      grid.appendChild(card);
    });
  }

  function renderLeaderboard(groups) {
    const tbody = document.getElementById('leaderboardBody');
    clearChildren(tbody);

    if (groups.length === 0) {
      tbody.appendChild(
        el('tr', {}, [
          el('td', {
            colspan: '8',
            className: 'empty-state',
            textContent:
              'Aún no hay grupos registrados o que coincidan con el filtro. El docente puede agregar repositorios desde el Panel Docente.',
          }),
        ]),
      );
      return;
    }

    for (const g of groups) {
      const rankClass =
        g.rank <= 3 ? `rank-badge rank-${g.rank}` : 'rank-badge';

      const progressWrap = el('div', { className: 'progress-wrap' }, [
        el('div', { className: 'progress-meta' }, [
          el('span', { textContent: `${g.goalProgressPct}% meta` }),
          el('span', { textContent: `Índice ${g.comparativeScore}` }),
        ]),
        el('progress', {
          className: 'progress-bar',
          max: '100',
          value: String(g.goalProgressPct),
          'aria-label': `Avance de ${g.name}: ${g.goalProgressPct}%`,
        }),
      ]);

      const row = el(
        'tr',
        {
          className: 'clickable',
          tabindex: '0',
          onClick: () => openGroupDetail(g.id),
          onKeydown: (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              openGroupDetail(g.id);
            }
          },
        },
        [
          el('th', { scope: 'row' }, [
            el('span', { className: rankClass, textContent: `#${g.rank}` }),
          ]),
          el('td', {}, [
            el('div', { className: 'group-name-cell' }, [
              el('strong', { textContent: g.name }),
              el('span', {
                className: 'group-sub',
                textContent: `${g.owner}/${g.repo} • ${g.course}`,
              }),
            ]),
          ]),
          el('td', {}, [progressWrap]),
          el('td', { className: 'numeric', textContent: `${g.totalCommits} / ${g.targetCommits}` }),
          el('td', {
            className: g.commitsLast7d > 0 ? 'numeric velocity-positive' : 'numeric',
            textContent: `+${g.commitsLast7d}`,
          }),
          el('td', { className: 'numeric', textContent: String(g.contributorsCount) }),
          el('td', {}, [
            el('span', {
              className: statusPillClass(g.status),
              textContent: g.statusLabel,
            }),
          ]),
          el('td', { textContent: formatRelativeTime(g.lastCommitAt) }),
        ],
      );

      tbody.appendChild(row);
    }
  }

  function hexToRgba(hex, alpha) {
    const clean = hex.replace('#', '');
    const r = Number.parseInt(clean.slice(0, 2), 16);
    const g = Number.parseInt(clean.slice(2, 4), 16);
    const b = Number.parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function renderCharts(groups) {
    if (typeof window.Chart === 'undefined') return;

    const isDark = getResolvedTheme() === 'dark';
    const textColor = isDark ? '#cbd5e1' : '#475569';
    const gridColor = isDark
      ? 'rgba(148, 163, 184, 0.14)'
      : 'rgba(15, 23, 42, 0.07)';
    const tooltipBg = isDark ? '#0f172a' : '#0f172a';

    // 1. Refined Bar Chart
    const barCanvas = document.getElementById('commitsBarChart');
    if (state.barChart) state.barChart.destroy();
    const topGroups = groups.slice(0, 12);

    state.barChart = new window.Chart(barCanvas, {
      type: 'bar',
      data: {
        labels: topGroups.map((g) => g.name),
        datasets: [
          {
            label: 'Total commits',
            data: topGroups.map((g) => g.totalCommits),
            backgroundColor: isDark ? '#818cf8' : '#4f46e5',
            borderRadius: 8,
            maxBarThickness: 30,
            barPercentage: 0.72,
            categoryPercentage: 0.62,
          },
          {
            label: 'Últimos 7 días',
            data: topGroups.map((g) => g.commitsLast7d),
            backgroundColor: isDark ? '#34d399' : '#10b981',
            borderRadius: 8,
            maxBarThickness: 30,
            barPercentage: 0.72,
            categoryPercentage: 0.62,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            position: 'top',
            align: 'end',
            labels: {
              color: textColor,
              usePointStyle: true,
              pointStyle: 'circle',
              boxWidth: 8,
              padding: 14,
            },
          },
          tooltip: {
            backgroundColor: tooltipBg,
            padding: 10,
            cornerRadius: 10,
          },
        },
        scales: {
          x: {
            ticks: { color: textColor },
            grid: { display: false },
          },
          y: {
            beginAtZero: true,
            ticks: { color: textColor, precision: 0 },
            grid: { color: gridColor },
            border: { display: false },
          },
        },
      },
    });

    // 2. Switchable Trend Chart (14 days daily vs 8 weeks weekly)
    const lineCanvas = document.getElementById('weeklyLineChart');
    if (state.lineChart) state.lineChart.destroy();
    const lineGroups = groups.slice(0, 8);
    const isDaily = state.trendRange === '14d';

    document.getElementById('trendChartTitle').textContent = isDaily
      ? 'Evolución diaria (últimos 14 días)'
      : 'Evolución semanal (últimas 8 semanas)';

    const labels = isDaily
      ? state.data?.dayLabels || []
      : state.data?.weekLabels || [];

    state.lineChart = new window.Chart(lineCanvas, {
      type: 'line',
      data: {
        labels,
        datasets: lineGroups.map((g, i) => {
          const color = CHART_PALETTE[i % CHART_PALETTE.length];
          return {
            label: g.name,
            data: isDaily ? g.dailyCounts || [] : g.weeklyCounts || [],
            borderColor: color,
            backgroundColor: hexToRgba(color, isDark ? 0.14 : 0.09),
            fill: true,
            tension: 0.35,
            borderWidth: 2.3,
            pointRadius: 3,
            pointHoverRadius: 6,
          };
        }),
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            position: 'top',
            align: 'end',
            labels: {
              color: textColor,
              usePointStyle: true,
              pointStyle: 'circle',
              boxWidth: 8,
              padding: 12,
            },
          },
          tooltip: {
            backgroundColor: tooltipBg,
            padding: 10,
            cornerRadius: 10,
          },
        },
        scales: {
          x: {
            ticks: { color: textColor, maxRotation: 0, autoSkipPadding: 10 },
            grid: { display: false },
          },
          y: {
            beginAtZero: true,
            ticks: { color: textColor, precision: 0 },
            grid: { color: gridColor },
            border: { display: false },
          },
        },
      },
    });
  }

  async function openGroupDetail(groupId) {
    const titleEl = document.getElementById('dialogGroupTitle');
    const repoEl = document.getElementById('dialogGroupRepo');
    const bodyEl = document.getElementById('dialogGroupBody');

    titleEl.textContent = 'Cargando grupo...';
    repoEl.textContent = '';
    clearChildren(bodyEl);
    bodyEl.appendChild(
      el('p', {
        className: 'empty-state',
        textContent: 'Consultando commits y métricas...',
      }),
    );
    dialog.showModal();

    try {
      const detail = await apiJson(`/api/groups/${encodeURIComponent(groupId)}`);
      titleEl.textContent = detail.name;
      clearChildren(repoEl);
      repoEl.appendChild(
        el('a', {
          href: safeExternalUrl(detail.repoUrl),
          target: '_blank',
          rel: 'noopener noreferrer',
          textContent: `${detail.owner}/${detail.repo}`,
        }),
      );
      repoEl.appendChild(
        document.createTextNode(
          ` • ${detail.course} • Rama ${detail.defaultBranch}`,
        ),
      );

      clearChildren(bodyEl);

      bodyEl.appendChild(
        el('div', { className: 'detail-stats' }, [
          el('div', { className: 'mini-stat' }, [
            el('span', { textContent: 'Total commits' }),
            el('strong', { textContent: String(detail.totalCommits) }),
          ]),
          el('div', { className: 'mini-stat' }, [
            el('span', { textContent: 'Últimos 7 días' }),
            el('strong', {
              className: detail.commitsLast7d > 0 ? 'velocity-positive' : '',
              textContent: `+${detail.commitsLast7d}`,
            }),
          ]),
          el('div', { className: 'mini-stat' }, [
            el('span', { textContent: 'Días activos (30d)' }),
            el('strong', { textContent: String(detail.activeDays30d) }),
          ]),
          el('div', { className: 'mini-stat' }, [
            el('span', { textContent: 'Ramas / PRs' }),
            el('strong', {
              textContent: `${detail.branchesCount} / ${detail.mergedPrs} merged`,
            }),
          ]),
        ]),
      );

      if (detail.description) {
        bodyEl.appendChild(
          el('p', { className: 'group-sub', textContent: detail.description }),
        );
      }

      if (detail.topLanguages?.length) {
        bodyEl.appendChild(
          el(
            'div',
            { className: 'lang-chips' },
            detail.topLanguages.map((lang) =>
              el('span', {
                className: 'pill pill-brand',
                textContent: `${lang.name} ${lang.pct}%`,
              }),
            ),
          ),
        );
      }

      bodyEl.appendChild(
        el('h3', {
          className: 'section-gap',
          textContent: `Participación por autor (${detail.contributors.length})`,
        }),
      );

      if (detail.contributors.length === 0) {
        bodyEl.appendChild(
          el('p', {
            className: 'group-sub',
            textContent: 'Sin commits sincronizados todavía.',
          }),
        );
      } else {
        const contribList = el('div', { className: 'contributors-list' });
        for (const c of detail.contributors) {
          contribList.appendChild(
            el('div', { className: 'contributor-row' }, [
              el('div', { className: 'actions-inline' }, [
                c.avatar
                  ? el('img', {
                      className: 'avatar',
                      src: safeExternalUrl(c.avatar),
                      alt: c.name,
                      loading: 'lazy',
                    })
                  : null,
                el('div', {}, [
                  el('strong', { textContent: c.name }),
                  c.login
                    ? el('span', {
                        className: 'group-sub',
                        textContent: ` @${c.login}`,
                      })
                    : null,
                ]),
              ]),
              el('span', {
                className: 'pill pill-neutral numeric',
                textContent: `${c.commits} commits (${c.sharePct}%)`,
              }),
            ]),
          );
        }
        bodyEl.appendChild(contribList);
      }

      bodyEl.appendChild(
        el('h3', {
          className: 'section-gap',
          textContent: `Últimos commits (${detail.commits.length})`,
        }),
      );

      if (detail.commits.length === 0) {
        bodyEl.appendChild(
          el('p', {
            className: 'group-sub',
            textContent: 'No se encontraron commits en este repositorio.',
          }),
        );
      } else {
        const commitsList = el('div', { className: 'commits-list' });
        for (const c of detail.commits) {
          commitsList.appendChild(
            el('div', { className: 'commit-row' }, [
              c.authorAvatar
                ? el('img', {
                    className: 'avatar',
                    src: safeExternalUrl(c.authorAvatar),
                    alt: c.authorName,
                    loading: 'lazy',
                  })
                : null,
              el('div', { className: 'commit-main' }, [
                el('div', { className: 'commit-msg', textContent: c.message }),
                el('div', {
                  className: 'commit-meta',
                  textContent: `${c.authorName} • ${formatRelativeTime(c.date)} (${formatFullDate(c.date)})`,
                }),
              ]),
              el('a', {
                className: 'sha-link',
                href: safeExternalUrl(c.url),
                target: '_blank',
                rel: 'noopener noreferrer',
                textContent: c.shortSha,
              }),
            ]),
          );
        }
        bodyEl.appendChild(commitsList);
      }
    } catch (err) {
      clearChildren(bodyEl);
      bodyEl.appendChild(
        el('div', {
          className: 'alert-banner alert-error',
          textContent: `No se pudo cargar el detalle: ${err.message}`,
        }),
      );
    }
  }

  document.getElementById('refreshBtn').addEventListener('click', loadDashboard);
  document.getElementById('courseFilter').addEventListener('change', (e) => {
    state.selectedCourse = e.target.value;
    loadDashboard();
  });
  document.getElementById('searchInput').addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderFilteredView();
  });

  const range14dBtn = document.getElementById('range14dBtn');
  const range8wBtn = document.getElementById('range8wBtn');
  range14dBtn.addEventListener('click', () => {
    state.trendRange = '14d';
    range14dBtn.classList.add('active');
    range8wBtn.classList.remove('active');
    if (state.data) renderCharts(getFilteredGroups());
  });
  range8wBtn.addEventListener('click', () => {
    state.trendRange = '8w';
    range8wBtn.classList.add('active');
    range14dBtn.classList.remove('active');
    if (state.data) renderCharts(getFilteredGroups());
  });

  loadDashboard();
})();
