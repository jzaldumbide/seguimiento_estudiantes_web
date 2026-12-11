(() => {
  const {
    el,
    clearChildren,
    setupDialogLightDismiss,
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
    barChart: null,
    lineChart: null,
  };

  const CHART_PALETTE = [
    '#3b82f6',
    '#10b981',
    '#f59e0b',
    '#ec4899',
    '#8b5cf6',
    '#06b6d4',
    '#f97316',
    '#84cc16',
  ];

  const dialog = document.getElementById('groupDetailDialog');
  setupDialogLightDismiss(dialog);

  const colorSchemeMedia = window.matchMedia('(prefers-color-scheme: dark)');
  colorSchemeMedia.addEventListener('change', () => {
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
    select.value = courses.includes(prev) ? prev : '';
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
    renderLeaderboard(groups);
    renderCharts(groups);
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
          el('td', { className: 'numeric', textContent: `+${g.commitsLast7d}` }),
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

  function renderCharts(groups) {
    if (typeof window.Chart === 'undefined') return;

    const isDark = colorSchemeMedia.matches;
    const textColor = isDark ? '#cbd5e1' : '#334155';
    const gridColor = isDark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(15, 23, 42, 0.08)';

    // 1. Bar chart: Total commits vs Last 7d commits per group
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
            backgroundColor: '#3b82f6',
            borderRadius: 6,
          },
          {
            label: 'Últimos 7 días',
            data: topGroups.map((g) => g.commitsLast7d),
            backgroundColor: '#10b981',
            borderRadius: 6,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { labels: { color: textColor } },
        },
        scales: {
          x: { ticks: { color: textColor }, grid: { color: gridColor } },
          y: { beginAtZero: true, ticks: { color: textColor }, grid: { color: gridColor } },
        },
      },
    });

    // 2. Weekly trend line chart across top 8 groups
    const lineCanvas = document.getElementById('weeklyLineChart');
    if (state.lineChart) state.lineChart.destroy();
    const lineGroups = groups.slice(0, 8);

    state.lineChart = new window.Chart(lineCanvas, {
      type: 'line',
      data: {
        labels: state.data?.weekLabels || [],
        datasets: lineGroups.map((g, i) => ({
          label: g.name,
          data: g.weeklyCounts || [],
          borderColor: CHART_PALETTE[i % CHART_PALETTE.length],
          backgroundColor: CHART_PALETTE[i % CHART_PALETTE.length],
          tension: 0.3,
          borderWidth: 2.2,
          pointRadius: 3,
        })),
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { labels: { color: textColor } },
        },
        scales: {
          x: { ticks: { color: textColor }, grid: { color: gridColor } },
          y: { beginAtZero: true, ticks: { color: textColor }, grid: { color: gridColor } },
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
    bodyEl.appendChild(el('p', { className: 'empty-state', textContent: 'Consultando commits y métricas...' }));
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

      // Summary mini stats
      bodyEl.appendChild(
        el('div', { className: 'detail-stats' }, [
          el('div', { className: 'mini-stat' }, [
            el('span', { textContent: 'Total commits' }),
            el('strong', { textContent: String(detail.totalCommits) }),
          ]),
          el('div', { className: 'mini-stat' }, [
            el('span', { textContent: 'Últimos 7 días' }),
            el('strong', { textContent: `+${detail.commitsLast7d}` }),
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
                className: 'pill pill-neutral',
                textContent: `${lang.name} ${lang.pct}%`,
              }),
            ),
          ),
        );
      }

      // Contributors breakdown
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

      // Recent commits list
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

  loadDashboard();
})();
