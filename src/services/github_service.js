/**
 * GitHub REST API v3 client for syncing student repositories (public & private collaborator repos).
 */

const GITHUB_API = 'https://api.github.com';

export function parseGitHubRepoUrl(input) {
  const raw = String(input || '').trim();
  if (!raw) {
    throw new Error('Debes ingresar una URL o identificador de repositorio GitHub.');
  }

  // SSH format: git@github.com:owner/repo.git
  const sshMatch = raw.match(/^git@github\.com:([^/]+)\/([^/#?]+?)(?:\.git)?$/i);
  if (sshMatch) {
    return _buildParsed(sshMatch[1], sshMatch[2]);
  }

  // Shorthand format: owner/repo
  if (!raw.includes('://') && /^[\w.-]+\/[\w.-]+$/.test(raw)) {
    const [owner, repo] = raw.split('/');
    return _buildParsed(owner, repo);
  }

  let parsedUrl;
  try {
    const withProtocol = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    parsedUrl = new URL(withProtocol);
  } catch {
    throw new Error(`URL de GitHub inválida: "${raw}"`);
  }

  const host = parsedUrl.hostname.toLowerCase();
  if (host !== 'github.com' && host !== 'www.github.com') {
    throw new Error('La URL debe pertenecer a github.com (ej. https://github.com/usuario/repo).');
  }

  const segments = parsedUrl.pathname
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length < 2) {
    throw new Error('La URL debe incluir propietario y repositorio (ej. https://github.com/usuario/repo).');
  }

  return _buildParsed(segments[0], segments[1]);
}

function _buildParsed(rawOwner, rawRepo) {
  const owner = rawOwner.trim();
  const repo = rawRepo.trim().replace(/\.git$/i, '');
  if (!/^[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(repo)) {
    throw new Error(`Nombre de repositorio inválido: ${owner}/${repo}`);
  }
  return {
    owner,
    repo,
    canonicalUrl: `https://github.com/${owner}/${repo}`,
  };
}

export function extractLastPageFromLinkHeader(linkHeader) {
  if (!linkHeader) return null;
  const match = linkHeader.match(/[?&]page=(\d+)[^>]*>;\s*rel="last"/i);
  return match ? Number.parseInt(match[1], 10) : null;
}

export class GitHubService {
  constructor({ token = '', fetchFn = fetch } = {}) {
    this.token = token;
    this.fetchFn = fetchFn;
  }

  _headers(overrideToken) {
    const activeToken = (overrideToken ?? this.token ?? '').trim();
    const headers = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'SeguimientoEstudiantesWeb/1.0',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    if (activeToken) {
      headers.Authorization = `Bearer ${activeToken}`;
    }
    return headers;
  }

  async _requestJson(endpoint, { token, allow409Empty = false } = {}) {
    const url = endpoint.startsWith('http') ? endpoint : `${GITHUB_API}${endpoint}`;
    const res = await this.fetchFn(url, { headers: this._headers(token) });

    if (allow409Empty && res.status === 409) {
      return { data: [], headers: res.headers, status: 409 };
    }

    if (!res.ok) {
      let msg = `GitHub API respondió HTTP ${res.status}`;
      try {
        const errJson = await res.json();
        if (errJson?.message) msg = errJson.message;
      } catch {
        // ignore JSON parse failure
      }
      if (res.status === 404) {
        msg =
          'Repositorio no encontrado o privado sin acceso. Si es privado, configura GITHUB_TOKEN en Render con una cuenta colaboradora.';
      } else if (res.status === 401) {
        msg = 'GITHUB_TOKEN inválido o expirado.';
      } else if (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0') {
        msg = 'Límite de peticiones de GitHub API alcanzado. Configura GITHUB_TOKEN para 5,000 req/hora.';
      }
      const error = new Error(msg);
      error.status = res.status;
      throw error;
    }

    const data = await res.json();
    return { data, headers: res.headers, status: res.status };
  }

  async syncRepository(owner, repo, { token } = {}) {
    const base = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

    const [repoRes, commitsRes, countRes, branchesRes, pullsRes, languagesRes] =
      await Promise.all([
        this._requestJson(base, { token }),
        this._requestJson(`${base}/commits?per_page=100`, {
          token,
          allow409Empty: true,
        }),
        this._requestJson(`${base}/commits?per_page=1`, {
          token,
          allow409Empty: true,
        }),
        this._requestJson(`${base}/branches?per_page=100`, { token }).catch(() => ({
          data: [],
        })),
        this._requestJson(`${base}/pulls?state=all&per_page=50`, { token }).catch(
          () => ({ data: [] }),
        ),
        this._requestJson(`${base}/languages`, { token }).catch(() => ({
          data: {},
        })),
      ]);

    const repoData = repoRes.data;
    const rawCommits = Array.isArray(commitsRes.data) ? commitsRes.data : [];

    const commits = rawCommits.map((c) => {
      const fullMessage = c.commit?.message || '';
      const firstLine = fullMessage.split('\n')[0].trim();
      return {
        sha: c.sha || '',
        shortSha: (c.sha || '').slice(0, 7),
        message: firstLine || '(sin mensaje)',
        authorName:
          c.commit?.author?.name || c.author?.login || 'Desconocido',
        authorLogin: c.author?.login || '',
        authorAvatar: c.author?.avatar_url || '',
        date:
          c.commit?.author?.date ||
          c.commit?.committer?.date ||
          new Date().toISOString(),
        url: c.html_url || `${repoData.html_url}/commit/${c.sha}`,
      };
    });

    const lastPageCount = extractLastPageFromLinkHeader(
      countRes.headers?.get?.('link'),
    );
    const totalCommitCount =
      lastPageCount ?? (Array.isArray(countRes.data) ? Math.max(commits.length, countRes.data.length) : commits.length);

    const branches = Array.isArray(branchesRes.data)
      ? branchesRes.data.map((b) => b.name).filter(Boolean)
      : [];

    const pulls = Array.isArray(pullsRes.data) ? pullsRes.data : [];
    const openPrs = pulls.filter((p) => p.state === 'open').length;
    const mergedPrs = pulls.filter((p) => Boolean(p.merged_at)).length;

    return {
      isPrivate: Boolean(repoData.private),
      defaultBranch: repoData.default_branch || 'main',
      description: repoData.description || '',
      totalCommitCount,
      branchesCount: branches.length,
      branches,
      openPrs,
      mergedPrs,
      languages: languagesRes.data || {},
      commits,
    };
  }

  async listCollaboratorRepos({ token } = {}) {
    const activeToken = (token ?? this.token ?? '').trim();
    if (!activeToken) {
      throw new Error(
        'Configura GITHUB_TOKEN en las variables de entorno para descubrir repositorios donde eres colaborador.',
      );
    }

    const res = await this._requestJson(
      '/user/repos?affiliation=collaborator,organization_member&sort=updated&per_page=100',
      { token: activeToken },
    );

    const list = Array.isArray(res.data) ? res.data : [];
    return list.map((r) => ({
      owner: r.owner?.login || '',
      repo: r.name || '',
      fullName: r.full_name || '',
      repoUrl: r.html_url || '',
      description: r.description || '',
      isPrivate: Boolean(r.private),
      updatedAt: r.pushed_at || r.updated_at || null,
    }));
  }

  async getTokenStatus({ token } = {}) {
    const activeToken = (token ?? this.token ?? '').trim();
    if (!activeToken) {
      const rate = await this._requestJson('/rate_limit').catch(() => null);
      return {
        configured: false,
        login: null,
        remaining: rate?.data?.resources?.core?.remaining ?? null,
        limit: rate?.data?.resources?.core?.limit ?? 60,
      };
    }

    const [userRes, rateRes] = await Promise.all([
      this._requestJson('/user', { token: activeToken }),
      this._requestJson('/rate_limit', { token: activeToken }).catch(() => null),
    ]);

    return {
      configured: true,
      login: userRes.data?.login || null,
      avatarUrl: userRes.data?.avatar_url || null,
      remaining: rateRes?.data?.resources?.core?.remaining ?? null,
      limit: rateRes?.data?.resources?.core?.limit ?? 5000,
    };
  }
}
