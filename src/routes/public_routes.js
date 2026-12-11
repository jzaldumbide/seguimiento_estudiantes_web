import express from 'express';
import {
  buildDashboardAnalytics,
  computeGroupMetrics,
} from '../services/analytics_service.js';

export function createPublicRoutes({ store, config }) {
  const router = express.Router();

  router.get('/health', async (_req, res) => {
    const groups = await store.listGroups({ includeHidden: true });
    res.json({
      status: 'ok',
      driver: store.driver,
      trackedGroups: groups.length,
      timestamp: new Date().toISOString(),
    });
  });

  router.get('/dashboard', async (req, res, next) => {
    try {
      const courseFilter = String(req.query.course || '').trim();
      const allVisible = await store.listGroups({ includeHidden: false });
      const filtered = courseFilter
        ? allVisible.filter(
            (g) =>
              (g.course || 'General').toLowerCase() ===
              courseFilter.toLowerCase(),
          )
        : allVisible;

      const analytics = buildDashboardAnalytics(filtered);
      const allCourses = [
        ...new Set(allVisible.map((g) => g.course || 'General')),
      ].sort();

      res.json({
        siteTitle: config.siteTitle,
        ...analytics,
        courses: allCourses,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/groups/:id', async (req, res, next) => {
    try {
      const group = await store.getGroupById(req.params.id);
      if (!group || group.visible === false) {
        return res.status(404).json({ error: 'Grupo no encontrado.' });
      }

      const metrics = computeGroupMetrics(group);
      const commits = (group.commits || []).slice(0, 60);

      res.json({
        ...metrics,
        branches: group.branches || [],
        commits,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
