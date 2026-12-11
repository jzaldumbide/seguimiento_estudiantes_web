import crypto from 'node:crypto';
import path from 'node:path';
import 'dotenv/config';

export function loadConfig(overrides = {}) {
  const env = { ...process.env, ...overrides };
  const isProduction = env.NODE_ENV === 'production';

  const rawSessionSecret = (env.SESSION_SECRET || '').trim();
  const sessionSecret =
    rawSessionSecret.length >= 16
      ? rawSessionSecret
      : crypto.randomBytes(32).toString('hex');

  const autoSyncRaw = Number.parseInt(env.AUTO_SYNC_MINUTES ?? '30', 10);

  return {
    port: Number.parseInt(env.PORT || '3000', 10),
    isProduction,
    databaseUrl: (env.DATABASE_URL || '').trim(),
    dataFilePath:
      env.DATA_FILE_PATH || path.resolve(process.cwd(), 'data', 'db.json'),
    adminEmail: (env.ADMIN_EMAIL || 'profesor@universidad.edu').trim().toLowerCase(),
    adminPassword: (env.ADMIN_PASSWORD || (isProduction ? '' : 'admin1234')).trim(),
    sessionSecret,
    githubToken: (env.GITHUB_TOKEN || '').trim(),
    autoSyncMinutes: Number.isFinite(autoSyncRaw) && autoSyncRaw >= 0 ? autoSyncRaw : 30,
    siteTitle: (env.SITE_TITLE || 'Seguimiento de Proyectos Estudiantiles').trim(),
  };
}
