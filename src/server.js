import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import cookieParser from 'cookie-parser';
import express from 'express';

import { loadConfig } from './config.js';
import { createStore } from './db/store.js';
import { createAdminRoutes } from './routes/admin_routes.js';
import { createPublicRoutes } from './routes/public_routes.js';
import { AuthService } from './services/auth_service.js';
import { GitHubService } from './services/github_service.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const CHART_JS_DIST = path.join(ROOT_DIR, 'node_modules', 'chart.js', 'dist');

export async function createApp({
  configOverrides = {},
  fetchFn = fetch,
  storeOverride = null,
} = {}) {
  const config = loadConfig(configOverrides);
  const store = storeOverride || (await createStore(config));
  const auth = new AuthService(config);
  const github = new GitHubService({ token: config.githubToken, fetchFn });

  async function syncGroupById(id) {
    const group = await store.getGroupById(id);
    if (!group) return null;
    try {
      const syncData = await github.syncRepository(group.owner, group.repo);
      return await store.saveSyncData(id, syncData);
    } catch (err) {
      return await store.saveSyncError(id, err.message);
    }
  }

  async function syncAllGroups() {
    const groups = await store.listGroups({ includeHidden: true });
    let synced = 0;
    let failed = 0;
    for (const group of groups) {
      const result = await syncGroupById(group.id);
      if (result?.syncError) {
        failed += 1;
      } else {
        synced += 1;
      }
    }
    return { total: groups.length, synced, failed };
  }

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(express.json({ limit: '512kb' }));
  app.use(cookieParser());

  // Security headers + per-request cryptographic CSP nonce
  app.use((req, res, next) => {
    const nonce = crypto.randomBytes(16).toString('base64');
    res.locals.cspNonce = nonce;

    const csp = [
      "default-src 'self'",
      `script-src 'nonce-${nonce}' 'strict-dynamic' 'report-sample'`,
      "style-src 'self'",
      "img-src 'self' https://avatars.githubusercontent.com data:",
      "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'none'",
      "frame-ancestors 'none'",
      "form-action 'self'",
    ].join('; ');

    res.setHeader('Content-Security-Policy', csp);
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), geolocation=(), microphone=()',
    );
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    if (config.isProduction) {
      res.setHeader(
        'Strict-Transport-Security',
        'max-age=31536000; includeSubDomains',
      );
    }
    next();
  });

  // Self-hosted Chart.js bundle (avoids third-party CDN risk)
  app.use(
    '/vendor/chart.js',
    express.static(CHART_JS_DIST, { maxAge: '7d', immutable: true }),
  );

  // Static assets (CSS, JS)
  app.use(
    '/css',
    express.static(path.join(PUBLIC_DIR, 'css'), { maxAge: '1h' }),
  );
  app.use('/js', express.static(path.join(PUBLIC_DIR, 'js'), { maxAge: '1h' }));

  // API routes
  app.use('/api', createPublicRoutes({ store, config }));
  app.use(
    '/api/admin',
    createAdminRoutes({ store, auth, github, syncGroupById, syncAllGroups }),
  );

  async function renderHtmlPage(filename, res, next) {
    try {
      const template = await fs.readFile(path.join(PUBLIC_DIR, filename), 'utf8');
      const html = template.replaceAll('{{CSP_NONCE}}', res.locals.cspNonce);
      res.type('text/html; charset=utf-8').send(html);
    } catch (err) {
      next(err);
    }
  }

  app.get('/', (req, res, next) => renderHtmlPage('index.html', res, next));
  app.get('/admin', (req, res, next) => renderHtmlPage('admin.html', res, next));

  // Fallback error handler
  app.use((err, _req, res, _next) => {
    const status = err.status || 500;
    res.status(status).json({
      error: err.message || 'Error interno del servidor.',
    });
  });

  let syncIntervalHandle = null;
  if (config.autoSyncMinutes > 0 && !storeOverride) {
    syncIntervalHandle = setInterval(() => {
      syncAllGroups().catch((err) => {
        console.error('[AutoSync] Error:', err.message);
      });
    }, config.autoSyncMinutes * 60 * 1000);
    syncIntervalHandle.unref();
  }

  return {
    app,
    store,
    config,
    auth,
    github,
    syncGroupById,
    syncAllGroups,
    async shutdown() {
      if (syncIntervalHandle) clearInterval(syncIntervalHandle);
      await store.close();
    },
  };
}

// Start server only when executed directly (not imported by tests)
const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === __filename;

if (isMainModule) {
  createApp()
    .then(({ app, config, store }) => {
      app.listen(config.port, () => {
        console.log(
          `[Seguimiento Estudiantes] Servidor activo en http://localhost:${config.port} (DB: ${store.driver})`,
        );
        if (!config.githubToken) {
          console.warn(
            '[Aviso] GITHUB_TOKEN no configurado: solo se podrán consultar repositorios públicos (límite 60 req/h).',
          );
        }
        if (!config.adminPassword) {
          console.warn(
            '[Aviso] ADMIN_PASSWORD no configurada: el módulo /admin permanecerá bloqueado hasta configurarla.',
          );
        }
      });
    })
    .catch((err) => {
      console.error('Error al iniciar el servidor:', err);
      process.exit(1);
    });
}
