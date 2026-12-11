import express from 'express';
import {
  buildDashboardAnalytics,
  generateGroupsCsv,
} from '../services/analytics_service.js';
import { parseGitHubRepoUrl } from '../services/github_service.js';

export function createAdminRoutes({ store, auth, github, syncGroupById, syncAllGroups }) {
  const router = express.Router();
  const requireAdmin = auth.requireAdminMiddleware();

  // Fetch Metadata CSRF protection on all admin API requests
  router.use((req, res, next) => {
    res.setHeader('Vary', 'Sec-Fetch-Dest, Sec-Fetch-Mode, Sec-Fetch-Site');
    const site = req.get('Sec-Fetch-Site');
    if (site && !['same-origin', 'none'].includes(site)) {
      return res.status(403).json({ error: 'Solicitud cross-site bloqueada.' });
    }
    return next();
  });

  router.post('/login', (req, res) => {
    const { email, password } = req.body || {};
    if (!auth.isConfigured()) {
      return res.status(503).json({
        error:
          'ADMIN_PASSWORD no está configurada en el servidor. Configúrala en las variables de entorno.',
      });
    }

    if (!auth.verifyCredentials(email, password)) {
      return res.status(401).json({
        error: 'Credenciales inválidas. Verifica tu correo y contraseña de docente.',
      });
    }

    const token = auth.createSessionToken(auth.adminEmail);
    res.cookie(auth.cookieName, token, auth.cookieOptions());
    return res.json({
      authenticated: true,
      email: auth.adminEmail,
    });
  });

  router.post('/logout', (_req, res) => {
    res.setHeader('Clear-Site-Data', '"cookies", "storage", "cache"');
    res.clearCookie(auth.cookieName, {
      httpOnly: true,
      sameSite: 'lax',
      secure: auth.isProduction,
      path: '/',
    });
    return res.json({ authenticated: false });
  });

  router.get('/me', (req, res) => {
    const session = auth.getSessionFromRequest(req);
    if (!session) {
      return res.json({
        authenticated: false,
        configured: auth.isConfigured(),
      });
    }
    return res.json({
      authenticated: true,
      email: session.email,
      configured: auth.isConfigured(),
    });
  });

  // All routes below require authenticated admin session
  router.use(requireAdmin);

  router.get('/github/status', async (_req, res) => {
    try {
      const status = await github.getTokenStatus();
      res.json(status);
    } catch (err) {
      res.json({
        configured: Boolean(github.token),
        login: null,
        remaining: null,
        limit: null,
        error: err.message,
      });
    }
  });

  router.get('/github/collaborator-repos', async (_req, res) => {
    try {
      const repos = await github.listCollaboratorRepos();
      const existing = await store.listGroups({ includeHidden: true });
      const trackedSet = new Set(
        existing.map((g) => `${g.owner.toLowerCase()}/${g.repo.toLowerCase()}`),
      );

      res.json({
        repos: repos.map((r) => ({
          ...r,
          alreadyTracked: trackedSet.has(
            `${r.owner.toLowerCase()}/${r.repo.toLowerCase()}`,
          ),
        })),
      });
    } catch (err) {
      res.status(err.status || 400).json({ error: err.message });
    }
  });

  router.get('/groups', async (_req, res, next) => {
    try {
      const groups = await store.listGroups({ includeHidden: true });
      const analytics = buildDashboardAnalytics(groups);
      res.json(analytics);
    } catch (err) {
      next(err);
    }
  });

  router.post('/groups', async (req, res) => {
    try {
      const {
        name,
        course = '',
        repoUrl,
        members = '',
        targetCommits = 30,
        visible = true,
        syncNow = true,
      } = req.body || {};

      const parsed = parseGitHubRepoUrl(repoUrl);
      const groupName = String(name || '').trim() || parsed.repo;
      const memberList = Array.isArray(members)
        ? members.map((m) => String(m).trim()).filter(Boolean)
        : String(members || '')
            .split(',')
            .map((m) => m.trim())
            .filter(Boolean);

      let created = await store.createGroup({
        name: groupName,
        course: String(course || ''),
        owner: parsed.owner,
        repo: parsed.repo,
        repoUrl: parsed.canonicalUrl,
        members: memberList,
        targetCommits: Number(targetCommits) || 30,
        visible: Boolean(visible),
      });

      if (syncNow) {
        created = await syncGroupById(created.id);
      }

      return res.status(201).json({ group: created });
    } catch (err) {
      const status = err.code === 'DUPLICATE_REPO' ? 409 : 400;
      return res.status(status).json({ error: err.message });
    }
  });

  router.post('/groups/bulk', async (req, res) => {
    try {
      const { lines = '', course = '', targetCommits = 30 } = req.body || {};
      const rawLines = String(lines || '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);

      if (rawLines.length === 0) {
        return res.status(400).json({
          error: 'Ingresa al menos una URL de GitHub (una por línea).',
        });
      }

      const added = [];
      const skipped = [];

      for (const line of rawLines.slice(0, 50)) {
        // Supports either "Nombre del Grupo | https://github.com/owner/repo" or just "https://github.com/owner/repo"
        const parts = line.split('|').map((p) => p.trim());
        const hasCustomName = parts.length >= 2;
        const urlPart = hasCustomName ? parts[1] : parts[0];

        try {
          const parsed = parseGitHubRepoUrl(urlPart);
          const groupName = hasCustomName && parts[0] ? parts[0] : parsed.repo;
          const created = await store.createGroup({
            name: groupName,
            course: String(course || ''),
            owner: parsed.owner,
            repo: parsed.repo,
            repoUrl: parsed.canonicalUrl,
            targetCommits: Number(targetCommits) || 30,
            visible: true,
          });
          const synced = await syncGroupById(created.id);
          added.push(synced);
        } catch (err) {
          skipped.push({ line, reason: err.message });
        }
      }

      return res.status(201).json({ added, skipped });
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
  });

  router.patch('/groups/:id', async (req, res, next) => {
    try {
      const body = req.body || {};
      const patch = {};
      if (body.name !== undefined) patch.name = body.name;
      if (body.course !== undefined) patch.course = body.course;
      if (body.targetCommits !== undefined) {
        patch.targetCommits = body.targetCommits;
      }
      if (body.visible !== undefined) patch.visible = body.visible;
      if (body.members !== undefined) {
        patch.members = Array.isArray(body.members)
          ? body.members.map((m) => String(m).trim()).filter(Boolean)
          : String(body.members)
              .split(',')
              .map((m) => m.trim())
              .filter(Boolean);
      }

      const updated = await store.updateGroup(req.params.id, patch);
      if (!updated) {
        return res.status(404).json({ error: 'Grupo no encontrado.' });
      }
      return res.json({ group: updated });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/groups/:id', async (req, res, next) => {
    try {
      const deleted = await store.deleteGroup(req.params.id);
      if (!deleted) {
        return res.status(404).json({ error: 'Grupo no encontrado.' });
      }
      return res.json({ deleted: true });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/groups/:id/sync', async (req, res) => {
    try {
      const group = await syncGroupById(req.params.id);
      if (!group) {
        return res.status(404).json({ error: 'Grupo no encontrado.' });
      }
      return res.json({ group });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  });

  router.post('/sync-all', async (_req, res) => {
    try {
      const summary = await syncAllGroups();
      return res.json(summary);
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  });

  router.get('/export.csv', async (_req, res, next) => {
    try {
      const groups = await store.listGroups({ includeHidden: true });
      const csv = generateGroupsCsv(groups);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="seguimiento_grupos.csv"',
      );
      res.send(`\uFEFF${csv}`);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
