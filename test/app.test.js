import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import { createApp } from '../src/server.js';
import {
  buildDashboardAnalytics,
  generateGroupsCsv,
} from '../src/services/analytics_service.js';
import { parseGitHubRepoUrl } from '../src/services/github_service.js';

describe('parseGitHubRepoUrl', () => {
  it('parses HTTPS, .git, tree paths, SSH, and owner/repo formats', () => {
    assert.deepEqual(
      parseGitHubRepoUrl('https://github.com/est1/proyecto-movil'),
      {
        owner: 'est1',
        repo: 'proyecto-movil',
        canonicalUrl: 'https://github.com/est1/proyecto-movil',
      },
    );
    assert.deepEqual(
      parseGitHubRepoUrl('https://github.com/est2/app.git'),
      {
        owner: 'est2',
        repo: 'app',
        canonicalUrl: 'https://github.com/est2/app',
      },
    );
    assert.deepEqual(
      parseGitHubRepoUrl('https://github.com/est3/web/tree/main/src'),
      {
        owner: 'est3',
        repo: 'web',
        canonicalUrl: 'https://github.com/est3/web',
      },
    );
    assert.deepEqual(parseGitHubRepoUrl('git@github.com:est4/api.git'), {
      owner: 'est4',
      repo: 'api',
      canonicalUrl: 'https://github.com/est4/api',
    });
    assert.deepEqual(parseGitHubRepoUrl('est5/iot-app'), {
      owner: 'est5',
      repo: 'iot-app',
      canonicalUrl: 'https://github.com/est5/iot-app',
    });
  });

  it('rejects non-GitHub URLs', () => {
    assert.throws(() => parseGitHubRepoUrl('https://gitlab.com/user/repo'));
    assert.throws(() => parseGitHubRepoUrl(''));
  });
});

describe('analytics_service', () => {
  it('ranks groups comparatively and neutralizes CSV formula injection', () => {
    const now = new Date('2026-12-11T12:00:00Z');
    const groups = [
      {
        id: 'g1',
        name: '=HYPERLINK("bad")',
        course: '2026b',
        owner: 'est1',
        repo: 'repo1',
        repoUrl: 'https://github.com/est1/repo1',
        targetCommits: 20,
        totalCommitCount: 4,
        commits: [
          {
            sha: '111',
            shortSha: '111',
            message: 'init',
            authorName: 'Ana',
            authorLogin: 'ana',
            date: '2026-11-20T12:00:00Z',
          },
        ],
      },
      {
        id: 'g2',
        name: 'Grupo Lider',
        course: '2026B',
        owner: 'est2',
        repo: 'repo2',
        repoUrl: 'https://github.com/est2/repo2',
        targetCommits: 20,
        totalCommitCount: 18,
        commits: [
          {
            sha: '222',
            shortSha: '222',
            message: 'feat: auth',
            authorName: 'Luis',
            authorLogin: 'luis',
            date: '2026-12-10T10:00:00Z',
          },
          {
            sha: '333',
            shortSha: '333',
            message: 'feat: dashboard',
            authorName: 'Maria',
            authorLogin: 'maria',
            date: '2026-12-11T08:00:00Z',
          },
        ],
      },
    ];

    const analytics = buildDashboardAnalytics(groups, now);
    assert.equal(analytics.groups[0].name, 'Grupo Lider');
    assert.equal(analytics.groups[0].rank, 1);
    assert.equal(analytics.groups[0].status, 'active');
    assert.equal(analytics.groups[0].commitsLast7d, 2);
    assert.equal(analytics.groups[1].rank, 2);
    assert.equal(analytics.groups[1].status, 'inactive');
    assert.deepEqual(analytics.courses, ['2026B']);
    assert.equal(analytics.dayLabels.length, 14);
    assert.equal(analytics.groups[0].dailyCounts.length, 14);

    const csv = generateGroupsCsv(groups);
    assert.match(csv, /'=HYPERLINK/);
  });
});

describe('End-to-end HTTP API & Admin Auth', () => {
  it('protects admin routes, syncs mocked GitHub repos, and serves comparative dashboard', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'seguimiento-test-'));
    const dbPath = path.join(tmpDir, 'db.json');

    const nowIso = new Date().toISOString();
    const oldIso = new Date(Date.now() - 12 * 24 * 60 * 60 * 1000).toISOString();

    const mockFetch = async (url) => {
      const u = String(url);
      const jsonResponse = (body, extraHeaders = {}) => ({
        ok: true,
        status: 200,
        headers: new Headers(extraHeaders),
        async json() {
          return body;
        },
      });

      if (u.endsWith('/user')) {
        return jsonResponse({ login: 'jzaldumbide', avatar_url: '' });
      }
      if (u.endsWith('/rate_limit')) {
        return jsonResponse({
          resources: { core: { remaining: 4990, limit: 5000 } },
        });
      }
      if (u.includes('/user/repos?affiliation=collaborator')) {
        return jsonResponse([
          {
            owner: { login: 'estA' },
            name: 'app-alfa',
            full_name: 'estA/app-alfa',
            html_url: 'https://github.com/estA/app-alfa',
            description: 'Proyecto Alfa',
            private: true,
            pushed_at: nowIso,
          },
        ]);
      }
      if (u.includes('/repos/estA/app-alfa/commits?per_page=100')) {
        return jsonResponse([
          {
            sha: 'aaaaaaa1111111',
            html_url: 'https://github.com/estA/app-alfa/commit/aaaaaaa1111111',
            commit: {
              message: 'feat: pantalla principal',
              author: { name: 'Ana', date: nowIso },
            },
            author: { login: 'ana-dev', avatar_url: '' },
          },
          {
            sha: 'bbbbbbb2222222',
            html_url: 'https://github.com/estA/app-alfa/commit/bbbbbbb2222222',
            commit: {
              message: 'feat: API usuarios',
              author: { name: 'Pedro', date: nowIso },
            },
            author: { login: 'pedro-dev', avatar_url: '' },
          },
        ]);
      }
      if (u.includes('/repos/estA/app-alfa/commits?per_page=1')) {
        return jsonResponse([{}], {
          link: '<https://api.github.com/repos/estA/app-alfa/commits?per_page=1&page=15>; rel="last"',
        });
      }
      if (u.includes('/repos/estA/app-alfa/branches')) {
        return jsonResponse([{ name: 'main' }, { name: 'develop' }]);
      }
      if (u.includes('/repos/estA/app-alfa/pulls')) {
        return jsonResponse([{ state: 'closed', merged_at: nowIso }]);
      }
      if (u.includes('/repos/estA/app-alfa/languages')) {
        return jsonResponse({ Dart: 8000, JavaScript: 2000 });
      }
      if (u.endsWith('/repos/estA/app-alfa')) {
        return jsonResponse({
          private: true,
          default_branch: 'main',
          description: 'App móvil estudiantil',
          html_url: 'https://github.com/estA/app-alfa',
        });
      }

      if (u.includes('/repos/estB/app-beta/commits?per_page=100')) {
        return jsonResponse([
          {
            sha: 'ccccccc3333333',
            html_url: 'https://github.com/estB/app-beta/commit/ccccccc3333333',
            commit: {
              message: 'initial commit',
              author: { name: 'Carlos', date: oldIso },
            },
            author: { login: 'carlos', avatar_url: '' },
          },
        ]);
      }
      if (u.includes('/repos/estB/app-beta/commits?per_page=1')) {
        return jsonResponse([{}]);
      }
      if (u.includes('/repos/estB/app-beta/branches')) {
        return jsonResponse([{ name: 'main' }]);
      }
      if (u.includes('/repos/estB/app-beta/pulls')) {
        return jsonResponse([]);
      }
      if (u.includes('/repos/estB/app-beta/languages')) {
        return jsonResponse({ JavaScript: 5000 });
      }
      if (u.endsWith('/repos/estB/app-beta')) {
        return jsonResponse({
          private: false,
          default_branch: 'main',
          description: 'App Beta',
          html_url: 'https://github.com/estB/app-beta',
        });
      }

      return {
        ok: false,
        status: 404,
        headers: new Headers(),
        async json() {
          return { message: 'Not Found' };
        },
      };
    };

    const instance = await createApp({
      configOverrides: {
        NODE_ENV: 'test',
        DATA_FILE_PATH: dbPath,
        DATABASE_URL: '',
        ADMIN_EMAIL: 'docente@uni.edu',
        ADMIN_PASSWORD: 'super-secret-password',
        SESSION_SECRET: 'test-session-secret-with-enough-entropy-1234',
        GITHUB_TOKEN: 'ghp_mock_token',
        AUTO_SYNC_MINUTES: '0',
      },
      fetchFn: mockFetch,
    });

    const server = await new Promise((resolve) => {
      const s = instance.app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    try {
      // 1. HTML security headers & CSP nonce
      const homeRes = await fetch(`${baseUrl}/`);
      assert.equal(homeRes.status, 200);
      assert.equal(homeRes.headers.get('x-frame-options'), 'DENY');
      assert.equal(homeRes.headers.get('x-content-type-options'), 'nosniff');
      assert.match(homeRes.headers.get('content-security-policy'), /script-src 'nonce-/);

      // 2. Unauthenticated admin access must be denied
      const unauthRes = await fetch(`${baseUrl}/api/admin/groups`);
      assert.equal(unauthRes.status, 401);

      // 3. Login as professor
      const loginRes = await fetch(`${baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'docente@uni.edu',
          password: 'super-secret-password',
        }),
      });
      assert.equal(loginRes.status, 200);
      const setCookie = loginRes.headers.get('set-cookie');
      assert.ok(setCookie && setCookie.includes('HttpOnly'));
      const cookiePair = setCookie.split(';')[0];

      // 4. Add two student repositories via admin endpoint
      const addA = await fetch(`${baseUrl}/api/admin/groups`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookiePair,
        },
        body: JSON.stringify({
          name: 'Grupo Alfa',
          course: 'Móviles 2026',
          repoUrl: 'https://github.com/estA/app-alfa',
          targetCommits: 20,
        }),
      });
      assert.equal(addA.status, 201);
      const addedAData = await addA.json();
      assert.equal(addedAData.group.totalCommitCount, 15);
      assert.equal(addedAData.group.isPrivate, true);

      const addB = await fetch(`${baseUrl}/api/admin/groups`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookiePair,
        },
        body: JSON.stringify({
          name: 'Grupo Beta',
          course: 'Móviles 2026',
          repoUrl: 'https://github.com/estB/app-beta',
          targetCommits: 20,
        }),
      });
      assert.equal(addB.status, 201);

      // 5. Public comparative dashboard ranks Grupo Alfa #1 over Grupo Beta #2
      const dashRes = await fetch(`${baseUrl}/api/dashboard`);
      assert.equal(dashRes.status, 200);
      const dash = await dashRes.json();
      assert.equal(dash.summary.totalGroups, 2);
      assert.equal(dash.groups[0].name, 'Grupo Alfa');
      assert.equal(dash.groups[0].rank, 1);
      assert.equal(dash.groups[1].name, 'Grupo Beta');
      assert.equal(dash.groups[1].rank, 2);

      // 6. Public group detail returns commits and contributors
      const detailRes = await fetch(`${baseUrl}/api/groups/${addedAData.group.id}`);
      assert.equal(detailRes.status, 200);
      const detail = await detailRes.json();
      assert.equal(detail.commits.length, 2);
      assert.equal(detail.contributors.length, 2);

      // 7. Collaborator repos discovery marks alreadyTracked correctly
      const discRes = await fetch(`${baseUrl}/api/admin/github/collaborator-repos`, {
        headers: { Cookie: cookiePair },
      });
      assert.equal(discRes.status, 200);
      const disc = await discRes.json();
      assert.equal(disc.repos[0].alreadyTracked, true);

      // 8. Export CSV
      const csvRes = await fetch(`${baseUrl}/api/admin/export.csv`, {
        headers: { Cookie: cookiePair },
      });
      assert.equal(csvRes.status, 200);
      const csvText = await csvRes.text();
      assert.match(csvText, /Grupo Alfa/);

      // 9. Logout clears session with Clear-Site-Data
      const logoutRes = await fetch(`${baseUrl}/api/admin/logout`, {
        method: 'POST',
        headers: { Cookie: cookiePair },
      });
      assert.equal(logoutRes.status, 200);
      assert.match(logoutRes.headers.get('clear-site-data'), /cookies/);
    } finally {
      server.close();
      await instance.shutdown();
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
