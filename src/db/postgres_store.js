import crypto from 'node:crypto';
import pg from 'pg';

const { Pool } = pg;

/**
 * PostgreSQL persistent store automatically activated when DATABASE_URL is set
 * (e.g. Render PostgreSQL via render.yaml, Neon, or Supabase).
 */
export class PostgresStore {
  constructor(databaseUrl) {
    const isLocal =
      databaseUrl.includes('localhost') || databaseUrl.includes('127.0.0.1');
    this.pool = new Pool({
      connectionString: databaseUrl,
      ssl: isLocal ? false : { rejectUnauthorized: false },
      max: 10,
    });
    this.driver = 'postgres';
  }

  async init() {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS groups (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        course TEXT NOT NULL DEFAULT '',
        owner TEXT NOT NULL,
        repo TEXT NOT NULL,
        repo_url TEXT NOT NULL,
        members_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        target_commits INTEGER NOT NULL DEFAULT 30,
        visible BOOLEAN NOT NULL DEFAULT TRUE,
        is_private BOOLEAN NOT NULL DEFAULT FALSE,
        default_branch TEXT NOT NULL DEFAULT 'main',
        description TEXT NOT NULL DEFAULT '',
        total_commit_count INTEGER NOT NULL DEFAULT 0,
        branches_count INTEGER NOT NULL DEFAULT 0,
        branches_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        open_prs INTEGER NOT NULL DEFAULT 0,
        merged_prs INTEGER NOT NULL DEFAULT 0,
        languages_json JSONB NOT NULL DEFAULT '{}'::jsonb,
        commits_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        last_synced_at TIMESTAMPTZ,
        sync_error TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (owner, repo)
      );
    `);
  }

  async close() {
    await this.pool.end();
  }

  _mapRow(row) {
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      course: row.course || '',
      owner: row.owner,
      repo: row.repo,
      repoUrl: row.repo_url,
      members: Array.isArray(row.members_json) ? row.members_json : [],
      targetCommits: row.target_commits ?? 30,
      visible: Boolean(row.visible),
      isPrivate: Boolean(row.is_private),
      defaultBranch: row.default_branch || 'main',
      description: row.description || '',
      totalCommitCount: row.total_commit_count ?? 0,
      branchesCount: row.branches_count ?? 0,
      branches: Array.isArray(row.branches_json) ? row.branches_json : [],
      openPrs: row.open_prs ?? 0,
      mergedPrs: row.merged_prs ?? 0,
      languages: row.languages_json || {},
      commits: Array.isArray(row.commits_json) ? row.commits_json : [],
      lastSyncedAt: row.last_synced_at
        ? new Date(row.last_synced_at).toISOString()
        : null,
      syncError: row.sync_error || null,
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  }

  async listGroups({ includeHidden = false } = {}) {
    const query = includeHidden
      ? 'SELECT * FROM groups ORDER BY created_at ASC'
      : 'SELECT * FROM groups WHERE visible = TRUE ORDER BY created_at ASC';
    const res = await this.pool.query(query);
    return res.rows.map((r) => this._mapRow(r));
  }

  async getGroupById(id) {
    const res = await this.pool.query('SELECT * FROM groups WHERE id = $1', [id]);
    return this._mapRow(res.rows[0]);
  }

  async findGroupByRepo(owner, repo) {
    const res = await this.pool.query(
      'SELECT * FROM groups WHERE LOWER(owner) = LOWER($1) AND LOWER(repo) = LOWER($2)',
      [owner, repo],
    );
    return this._mapRow(res.rows[0]);
  }

  async createGroup({
    name,
    course = '',
    owner,
    repo,
    repoUrl,
    members = [],
    targetCommits = 30,
    visible = true,
  }) {
    const existing = await this.findGroupByRepo(owner, repo);
    if (existing) {
      const err = new Error(`El repositorio ${owner}/${repo} ya está registrado.`);
      err.code = 'DUPLICATE_REPO';
      throw err;
    }

    const id = crypto.randomUUID();
    const res = await this.pool.query(
      `INSERT INTO groups (id, name, course, owner, repo, repo_url, members_json, target_commits, visible)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9)
       RETURNING *`,
      [
        id,
        name.trim(),
        course.trim(),
        owner.trim(),
        repo.trim(),
        repoUrl.trim(),
        JSON.stringify(Array.isArray(members) ? members : []),
        Math.max(1, Number(targetCommits) || 30),
        Boolean(visible),
      ],
    );
    return this._mapRow(res.rows[0]);
  }

  async updateGroup(id, patch) {
    const current = await this.getGroupById(id);
    if (!current) return null;

    const res = await this.pool.query(
      `UPDATE groups
       SET name = $2,
           course = $3,
           members_json = $4::jsonb,
           target_commits = $5,
           visible = $6,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        id,
        patch.name !== undefined ? String(patch.name).trim() : current.name,
        patch.course !== undefined ? String(patch.course).trim() : current.course,
        JSON.stringify(
          patch.members !== undefined ? patch.members : current.members,
        ),
        patch.targetCommits !== undefined
          ? Math.max(1, Number(patch.targetCommits) || 30)
          : current.targetCommits,
        patch.visible !== undefined ? Boolean(patch.visible) : current.visible,
      ],
    );
    return this._mapRow(res.rows[0]);
  }

  async saveSyncData(id, syncResult) {
    const res = await this.pool.query(
      `UPDATE groups
       SET is_private = $2,
           default_branch = $3,
           description = $4,
           total_commit_count = $5,
           branches_count = $6,
           branches_json = $7::jsonb,
           open_prs = $8,
           merged_prs = $9,
           languages_json = $10::jsonb,
           commits_json = $11::jsonb,
           last_synced_at = NOW(),
           sync_error = NULL,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        id,
        Boolean(syncResult.isPrivate),
        syncResult.defaultBranch || 'main',
        syncResult.description || '',
        Number(syncResult.totalCommitCount) || 0,
        Number(syncResult.branchesCount) || 0,
        JSON.stringify(Array.isArray(syncResult.branches) ? syncResult.branches : []),
        Number(syncResult.openPrs) || 0,
        Number(syncResult.mergedPrs) || 0,
        JSON.stringify(syncResult.languages || {}),
        JSON.stringify(Array.isArray(syncResult.commits) ? syncResult.commits : []),
      ],
    );
    return this._mapRow(res.rows[0]);
  }

  async saveSyncError(id, message) {
    const res = await this.pool.query(
      `UPDATE groups
       SET sync_error = $2, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id, String(message)],
    );
    return this._mapRow(res.rows[0]);
  }

  async deleteGroup(id) {
    const res = await this.pool.query('DELETE FROM groups WHERE id = $1', [id]);
    return res.rowCount > 0;
  }
}
