(() => {
  const {
    el,
    clearChildren,
    initThemeToggle,
    setupDialogLightDismiss,
    closeDialogAnimated,
    showToast,
    formatRelativeTime,
    statusPillClass,
    safeExternalUrl,
    apiJson,
  } = window.AppCommon;

  initThemeToggle();

  const loginSection = document.getElementById('loginSection');
  const adminSection = document.getElementById('adminSection');
  const logoutBtn = document.getElementById('logoutBtn');
  const loginError = document.getElementById('loginError');
  const identityLabel = document.getElementById('adminIdentityLabel');

  const bulkDialog = document.getElementById('bulkDialog');
  const discoverDialog = document.getElementById('discoverDialog');
  const editDialog = document.getElementById('editGroupDialog');
  setupDialogLightDismiss(bulkDialog);
  setupDialogLightDismiss(discoverDialog);
  setupDialogLightDismiss(editDialog);

  document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.getAttribute('data-close-dialog'));
      closeDialogAnimated(target);
    });
  });

  let cachedGroups = [];
  let cachedDiscoveredRepos = [];

  async function checkSession() {
    try {
      const me = await apiJson('/api/admin/me');
      if (me.authenticated) {
        showAdminPanel(me.email);
      } else {
        showLoginPanel();
        if (!me.configured) {
          loginError.textContent =
            'ADMIN_PASSWORD no está configurada en el servidor. Configúrala en Render o en .env.';
          loginError.classList.remove('hidden');
        }
      }
    } catch {
      showLoginPanel();
    }
  }

  function showLoginPanel() {
    loginSection.classList.remove('hidden');
    adminSection.classList.add('hidden');
    logoutBtn.classList.add('hidden');
    identityLabel.textContent = 'Acceso restringido al profesor';
  }

  async function showAdminPanel(email) {
    loginSection.classList.add('hidden');
    adminSection.classList.remove('hidden');
    logoutBtn.classList.remove('hidden');
    identityLabel.textContent = `Sesión docente: ${email}`;
    await Promise.all([loadGitHubStatus(), loadAdminGroups()]);
  }

  async function loadGitHubStatus() {
    const banner = document.getElementById('githubStatusBanner');
    try {
      const status = await apiJson('/api/admin/github/status');
      banner.classList.remove('hidden', 'alert-error', 'alert-success');
      if (status.configured && status.login) {
        banner.classList.add('alert-success');
        banner.textContent =
          `GitHub conectado como @${status.login} • Cuota disponible: ${status.remaining ?? '?'}/${status.limit ?? 5000} req/h (acceso a repos privados de colaborador habilitado).`;
      } else if (status.error) {
        banner.classList.add('alert-error');
        banner.textContent = `Error en GITHUB_TOKEN: ${status.error}`;
      } else {
        banner.textContent =
          `GITHUB_TOKEN no configurado (límite público: ${status.remaining ?? '?'}/${status.limit ?? 60} req/h). Configura GITHUB_TOKEN en Render para leer repos privados donde eres colaborador.`;
      }
    } catch {
      banner.classList.add('hidden');
    }
  }

  async function loadAdminGroups() {
    const tbody = document.getElementById('adminGroupsBody');
    try {
      const data = await apiJson('/api/admin/groups');
      cachedGroups = data.groups || [];
      renderInactiveAlerts(cachedGroups);
      renderAdminTable(cachedGroups);
    } catch (err) {
      clearChildren(tbody);
      tbody.appendChild(
        el('tr', {}, [
          el('td', {
            colspan: '7',
            className: 'empty-state',
            textContent: `Error al cargar grupos: ${err.message}`,
          }),
        ]),
      );
    }
  }

  function renderInactiveAlerts(groups) {
    const banner = document.getElementById('inactiveAlertBanner');
    const inactive = groups.filter((g) => g.status === 'inactive');
    const errored = groups.filter((g) => Boolean(g.syncError));

    if (inactive.length === 0 && errored.length === 0) {
      banner.classList.add('hidden');
      return;
    }

    const parts = [];
    if (inactive.length > 0) {
      parts.push(
        `Grupos con >7 días sin commits (${inactive.length}): ${inactive.map((g) => g.name).join(', ')}`,
      );
    }
    if (errored.length > 0) {
      parts.push(
        `Errores de sincronización (${errored.length}): ${errored.map((g) => g.name).join(', ')}`,
      );
    }
    banner.textContent = parts.join(' • ');
    banner.classList.remove('hidden');
  }

  function renderAdminTable(groups) {
    const tbody = document.getElementById('adminGroupsBody');
    clearChildren(tbody);

    if (groups.length === 0) {
      tbody.appendChild(
        el('tr', {}, [
          el('td', {
            colspan: '7',
            className: 'empty-state',
            textContent:
              'Todavía no has agregado repositorios. Usa el formulario superior, Carga Masiva o Descubrir repos de colaborador.',
          }),
        ]),
      );
      return;
    }

    for (const g of groups) {
      const statusChildren = [
        el('span', {
          className: statusPillClass(g.status),
          textContent: g.statusLabel,
        }),
      ];
      if (g.syncError) {
        statusChildren.push(
          el('div', {
            className: 'group-sub',
            textContent: `Error: ${g.syncError}`,
          }),
        );
      } else if (g.lastSyncedAt) {
        statusChildren.push(
          el('div', {
            className: 'group-sub',
            textContent: `Sync: ${formatRelativeTime(g.lastSyncedAt)}`,
          }),
        );
      }

      const row = el('tr', {}, [
        el('th', { scope: 'row' }, [
          el('div', { className: 'group-name-cell' }, [
            el('strong', { textContent: g.name }),
            el('span', {
              className: 'group-sub',
              textContent: `Meta: ${g.targetCommits} commits (${g.goalProgressPct}%)`,
            }),
          ]),
        ]),
        el('td', {}, [
          el('a', {
            href: safeExternalUrl(g.repoUrl),
            target: '_blank',
            rel: 'noopener noreferrer',
            textContent: `${g.owner}/${g.repo}`,
          }),
          g.isPrivate
            ? el('span', { className: 'pill pill-neutral', textContent: ' Privado' })
            : null,
        ]),
        el('td', { textContent: g.course }),
        el('td', {
          className: 'numeric',
          textContent: `+${g.commitsLast7d} / ${g.totalCommits}`,
        }),
        el('td', {}, statusChildren),
        el('td', {}, [
          el('span', {
            className: g.visible ? 'pill pill-active' : 'pill pill-neutral',
            textContent: g.visible ? 'Visible' : 'Oculto',
          }),
        ]),
        el('td', {}, [
          el('div', { className: 'actions-inline' }, [
            el('button', {
              type: 'button',
              className: 'btn-sm',
              textContent: 'Sincronizar',
              onClick: () => syncSingleGroup(g.id, g.name),
            }),
            el('button', {
              type: 'button',
              className: 'btn-sm',
              textContent: 'Editar',
              onClick: () => openEditDialog(g),
            }),
            el('button', {
              type: 'button',
              className: 'btn-sm btn-danger',
              textContent: 'Eliminar',
              onClick: () => deleteGroup(g),
            }),
          ]),
        ]),
      ]);

      tbody.appendChild(row);
    }
  }

  async function syncSingleGroup(id, name) {
    showToast(`Sincronizando ${name}...`);
    try {
      const res = await apiJson(`/api/admin/groups/${encodeURIComponent(id)}/sync`, {
        method: 'POST',
      });
      if (res.group?.syncError) {
        showToast(`Error al sincronizar ${name}: ${res.group.syncError}`);
      } else {
        showToast(`${name} actualizado correctamente.`);
      }
      await loadAdminGroups();
    } catch (err) {
      showToast(`Error: ${err.message}`);
    }
  }

  function openEditDialog(group) {
    document.getElementById('editGroupId').value = group.id;
    document.getElementById('editGroupName').value = group.name;
    document.getElementById('editGroupCourse').value =
      group.course === 'General' ? '' : group.course;
    document.getElementById('editGroupTarget').value = String(group.targetCommits);
    document.getElementById('editGroupMembers').value = (group.members || []).join(', ');
    document.getElementById('editGroupVisible').checked = Boolean(group.visible);
    editDialog.showModal();
  }

  async function deleteGroup(group) {
    const confirmed = window.confirm(
      `¿Eliminar "${group.name}" (${group.owner}/${group.repo}) del seguimiento?`,
    );
    if (!confirmed) return;
    try {
      await apiJson(`/api/admin/groups/${encodeURIComponent(group.id)}`, {
        method: 'DELETE',
      });
      showToast(`Grupo "${group.name}" eliminado.`);
      await loadAdminGroups();
    } catch (err) {
      showToast(`Error al eliminar: ${err.message}`);
    }
  }

  function renderDiscoverList() {
    const container = document.getElementById('discoverContainer');
    const filter = document
      .getElementById('discoverFilterInput')
      .value.trim()
      .toLowerCase();
    clearChildren(container);

    const list = cachedDiscoveredRepos.filter((r) =>
      `${r.fullName} ${r.description}`.toLowerCase().includes(filter),
    );

    if (list.length === 0) {
      container.appendChild(
        el('p', {
          className: 'empty-state',
          textContent: 'No se encontraron repositorios de colaborador con ese filtro.',
        }),
      );
      return;
    }

    for (const repo of list) {
      container.appendChild(
        el('div', { className: 'discover-row' }, [
          el('div', {}, [
            el('strong', { textContent: repo.fullName }),
            repo.isPrivate
              ? el('span', { className: 'pill pill-neutral', textContent: ' Privado' })
              : null,
            el('div', {
              className: 'group-sub',
              textContent: repo.description || 'Sin descripción',
            }),
          ]),
          repo.alreadyTracked
            ? el('span', { className: 'pill pill-active', textContent: 'En seguimiento' })
            : el('button', {
                type: 'button',
                className: 'btn-sm btn-primary',
                textContent: 'Seguir',
                onClick: async (e) => {
                  const btn = e.currentTarget;
                  btn.disabled = true;
                  btn.textContent = 'Agregando...';
                  try {
                    const course = document.getElementById('discoverCourseInput').value.trim();
                    await apiJson('/api/admin/groups', {
                      method: 'POST',
                      body: JSON.stringify({
                        name: repo.repo,
                        course,
                        repoUrl: repo.repoUrl,
                        targetCommits: 30,
                        visible: true,
                      }),
                    });
                    repo.alreadyTracked = true;
                    renderDiscoverList();
                    await loadAdminGroups();
                    showToast(`Agregado ${repo.fullName}`);
                  } catch (err) {
                    btn.disabled = false;
                    btn.textContent = 'Seguir';
                    showToast(`Error: ${err.message}`);
                  }
                },
              }),
        ]),
      );
    }
  }

  // Event Listeners
  document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    loginError.classList.add('hidden');
    const submitBtn = document.getElementById('loginSubmitBtn');
    submitBtn.disabled = true;

    try {
      const res = await apiJson('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify({
          email: document.getElementById('loginEmail').value,
          password: document.getElementById('loginPassword').value,
        }),
      });
      document.getElementById('loginPassword').value = '';
      await showAdminPanel(res.email);
      showToast('Sesión docente iniciada.');
    } catch (err) {
      loginError.textContent = err.message;
      loginError.classList.remove('hidden');
    } finally {
      submitBtn.disabled = false;
    }
  });

  logoutBtn.addEventListener('click', async () => {
    try {
      await apiJson('/api/admin/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    showLoginPanel();
    showToast('Sesión cerrada.');
  });

  document.getElementById('addGroupForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('addGroupBtn');
    btn.disabled = true;
    btn.textContent = 'Agregando y sincronizando...';

    try {
      const res = await apiJson('/api/admin/groups', {
        method: 'POST',
        body: JSON.stringify({
          repoUrl: document.getElementById('repoUrlInput').value,
          name: document.getElementById('groupNameInput').value,
          course: document.getElementById('courseInput').value,
          targetCommits: Number(document.getElementById('targetCommitsInput').value) || 30,
          members: document.getElementById('membersInput').value,
          visible: document.getElementById('visibleCheckbox').checked,
          syncNow: true,
        }),
      });

      e.target.reset();
      document.getElementById('targetCommitsInput').value = '30';
      document.getElementById('visibleCheckbox').checked = true;

      if (res.group?.syncError) {
        showToast(`Grupo agregado, pero falló la sincronización: ${res.group.syncError}`);
      } else {
        showToast(`Grupo "${res.group.name}" agregado y sincronizado.`);
      }
      await loadAdminGroups();
    } catch (err) {
      showToast(`Error: ${err.message}`);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Agregar y sincronizar repositorio';
    }
  });

  document.getElementById('syncAllBtn').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Sincronizando...';
    try {
      const res = await apiJson('/api/admin/sync-all', { method: 'POST' });
      showToast(
        `Sincronización completa: ${res.synced}/${res.total} ok${res.failed ? `, ${res.failed} con error` : ''}.`,
      );
      await loadAdminGroups();
      await loadGitHubStatus();
    } catch (err) {
      showToast(`Error al sincronizar: ${err.message}`);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Sincronizar todos';
    }
  });

  document.getElementById('openBulkBtn').addEventListener('click', () => {
    bulkDialog.showModal();
  });

  document.getElementById('bulkImportForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('bulkSubmitBtn');
    btn.disabled = true;
    btn.textContent = 'Importando...';
    try {
      const res = await apiJson('/api/admin/groups/bulk', {
        method: 'POST',
        body: JSON.stringify({
          lines: document.getElementById('bulkLinesInput').value,
          course: document.getElementById('bulkCourseInput').value,
          targetCommits: Number(document.getElementById('bulkTargetInput').value) || 30,
        }),
      });
      await closeDialogAnimated(bulkDialog);
      e.target.reset();
      document.getElementById('bulkTargetInput').value = '30';
      showToast(
        `Importados ${res.added.length} repositorios${res.skipped.length ? ` (${res.skipped.length} omitidos)` : ''}.`,
      );
      await loadAdminGroups();
    } catch (err) {
      showToast(`Error en carga masiva: ${err.message}`);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Importar y sincronizar';
    }
  });

  document.getElementById('openDiscoverBtn').addEventListener('click', async () => {
    const container = document.getElementById('discoverContainer');
    clearChildren(container);
    container.appendChild(
      el('p', {
        className: 'empty-state',
        textContent: 'Consultando repositorios de colaborador en GitHub...',
      }),
    );
    discoverDialog.showModal();

    try {
      const res = await apiJson('/api/admin/github/collaborator-repos');
      cachedDiscoveredRepos = res.repos || [];
      renderDiscoverList();
    } catch (err) {
      clearChildren(container);
      container.appendChild(
        el('div', {
          className: 'alert-banner alert-error',
          textContent: err.message,
        }),
      );
    }
  });

  document
    .getElementById('discoverFilterInput')
    .addEventListener('input', renderDiscoverList);

  document.getElementById('editGroupForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('editGroupId').value;
    try {
      await apiJson(`/api/admin/groups/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: document.getElementById('editGroupName').value,
          course: document.getElementById('editGroupCourse').value,
          targetCommits: Number(document.getElementById('editGroupTarget').value) || 30,
          members: document.getElementById('editGroupMembers').value,
          visible: document.getElementById('editGroupVisible').checked,
        }),
      });
      await closeDialogAnimated(editDialog);
      showToast('Cambios guardados.');
      await loadAdminGroups();
    } catch (err) {
      showToast(`Error al editar: ${err.message}`);
    }
  });

  checkSession();
})();
