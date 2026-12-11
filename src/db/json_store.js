import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Zero-dependency atomic JSON file store used for local development and tests
 * when DATABASE_URL is not configured.
 */
export class JsonStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.driver = 'json';
    this._state = { groups: [] };
    this._writeQueue = Promise.resolve();
  }

  async init() {
    const dir = path.dirname(this.filePath);
    await fs.mkdir(dir, { recursive: true });
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.groups)) {
        this._state = parsed;
      }
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
      await this._persist();
    }
  }

  async close() {
    await this._writeQueue;
  }

  async _persist() {
    const payload = JSON.stringify(this._state, null, 2);
    const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    this._writeQueue = this._writeQueue.then(async () => {
      await fs.writeFile(tmpPath, payload, 'utf8');
      await fs.rename(tmpPath, this.filePath);
    });
    return this._writeQueue;
  }

  async listGroups({ includeHidden = false } = {}) {
    return this._state.groups
      .filter((g) => includeHidden || g.visible !== false)
      .map((g) => structuredClone(g));
  }

  async getGroupById(id) {
    const found = this._state.groups.find((g) => g.id === id);
    return found ? structuredClone(found) : null;
  }

  async findGroupByRepo(owner, repo) {
    const o = owner.toLowerCase();
    const r = repo.toLowerCase();
    const found = this._state.groups.find(
      (g) => g.owner.toLowerCase() === o && g.repo.toLowerCase() === r,
    );
    return found ? structuredClone(found) : null;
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

    const now = new Date().toISOString();
    const group = {
      id: crypto.randomUUID(),
      name: name.trim(),
      course: course.trim(),
      owner: owner.trim(),
      repo: repo.trim(),
      repoUrl: repoUrl.trim(),
      members: Array.isArray(members) ? members : [],
      targetCommits: Number(targetCommits) > 0 ? Number(targetCommits) : 30,
      visible: Boolean(visible),
      isPrivate: false,
      defaultBranch: 'main',
      description: '',
      totalCommitCount: 0,
      branchesCount: 0,
      branches: [],
      openPrs: 0,
      mergedPrs: 0,
      languages: {},
      commits: [],
      lastSyncedAt: null,
      syncError: null,
      createdAt: now,
      updatedAt: now,
    };

    this._state.groups.push(group);
    await this._persist();
    return structuredClone(group);
  }

  async updateGroup(id, patch) {
    const idx = this._state.groups.findIndex((g) => g.id === id);
    if (idx === -1) return null;

    const current = this._state.groups[idx];
    const updated = {
      ...current,
      ...(patch.name !== undefined ? { name: String(patch.name).trim() } : {}),
      ...(patch.course !== undefined ? { course: String(patch.course).trim() } : {}),
      ...(patch.members !== undefined ? { members: patch.members } : {}),
      ...(patch.targetCommits !== undefined
        ? { targetCommits: Math.max(1, Number(patch.targetCommits) || 30) }
        : {}),
      ...(patch.visible !== undefined ? { visible: Boolean(patch.visible) } : {}),
      updatedAt: new Date().toISOString(),
    };

    this._state.groups[idx] = updated;
    await this._persist();
    return structuredClone(updated);
  }

  async saveSyncData(id, syncResult) {
    const idx = this._state.groups.findIndex((g) => g.id === id);
    if (idx === -1) return null;

    const now = new Date().toISOString();
    const current = this._state.groups[idx];
    const updated = {
      ...current,
      isPrivate: Boolean(syncResult.isPrivate),
      defaultBranch: syncResult.defaultBranch || current.defaultBranch,
      description: syncResult.description ?? current.description,
      totalCommitCount: Number(syncResult.totalCommitCount) || 0,
      branchesCount: Number(syncResult.branchesCount) || 0,
      branches: Array.isArray(syncResult.branches) ? syncResult.branches : [],
      openPrs: Number(syncResult.openPrs) || 0,
      mergedPrs: Number(syncResult.mergedPrs) || 0,
      languages: syncResult.languages || {},
      commits: Array.isArray(syncResult.commits) ? syncResult.commits : [],
      lastSyncedAt: now,
      syncError: null,
      updatedAt: now,
    };

    this._state.groups[idx] = updated;
    await this._persist();
    return structuredClone(updated);
  }

  async saveSyncError(id, message) {
    const idx = this._state.groups.findIndex((g) => g.id === id);
    if (idx === -1) return null;

    const updated = {
      ...this._state.groups[idx],
      syncError: String(message),
      updatedAt: new Date().toISOString(),
    };
    this._state.groups[idx] = updated;
    await this._persist();
    return structuredClone(updated);
  }

  async deleteGroup(id) {
    const before = this._state.groups.length;
    this._state.groups = this._state.groups.filter((g) => g.id !== id);
    if (this._state.groups.length === before) return false;
    await this._persist();
    return true;
  }
}
