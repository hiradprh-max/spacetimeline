'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { inside } = require('./scan.cjs');
const defaults = () => ({
  schemaVersion: 1,
  settings: { intervalMinutes: 60, paused: false, notifications: true, growthGiB: 2, lowSpaceGiB: 20, excludeNames: [] },
  roots: [], history: []
});
class Store {
  constructor(directory) { this.directory = directory; this.file = path.join(directory, 'timeline.json'); this.data = defaults(); this.queue = Promise.resolve(); }
  async load() {
    await fs.mkdir(this.directory, { recursive: true });
    try {
      const value = JSON.parse(await fs.readFile(this.file, 'utf8'));
      if (value.schemaVersion !== 1 || !Array.isArray(value.roots) || !Array.isArray(value.history)) throw new Error('Unsupported or damaged history file.');
      this.data = { ...value, settings: { ...defaults().settings, ...value.settings } };
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    return this.data;
  }
  save() {
    const payload = JSON.stringify(this.data);
    this.queue = this.queue.catch(() => {}).then(async () => {
      const temporary = `${this.file}.${randomUUID()}.tmp`;
      try {
        await fs.writeFile(temporary, payload, { mode: 0o600 });
        await fs.rename(temporary, this.file);
      } finally { await fs.rm(temporary, { force: true }).catch(() => {}); }
    });
    return this.queue;
  }
  async addRoot(input) {
    if (this.data.roots.length >= 10) throw new Error('This preview supports up to 10 monitored folders.');
    const canonical = await fs.realpath(input);
    if (!(await fs.stat(canonical)).isDirectory()) throw new Error('Select a directory.');
    if (this.data.roots.some(root => inside(root.path, canonical) || inside(canonical, root.path))) throw new Error('This folder overlaps an existing monitored folder. Choose separate folders to avoid counting twice.');
    const root = { id: randomUUID(), path: canonical, name: path.basename(canonical) || canonical, addedAt: new Date().toISOString() };
    this.data.roots.push(root);
    await this.save();
    return root;
  }
  async removeRoot(id) {
    this.data.roots = this.data.roots.filter(root => root.id !== id);
    this.data.history = this.data.history.filter(snapshot => snapshot.rootId !== id);
    await this.save();
  }
  async record(rootId, snapshot) {
    if (snapshot.status === 'cancelled' || !this.data.roots.some(root => root.id === rootId)) return;
    this.data.history.push({ ...snapshot, rootId });
    const ids = new Set(this.data.roots.flatMap(root => this.data.history.filter(item => item.rootId === root.id).slice(-30).map(item => item.id)));
    this.data.history = this.data.history.filter(item => ids.has(item.id));
    await this.save();
  }
  async updateSettings(input) {
    const next = { ...this.data.settings };
    for (const key of ['paused', 'notifications']) if (key in input) {
      if (typeof input[key] !== 'boolean') throw new Error(`Invalid ${key}`);
      next[key] = input[key];
    }
    for (const [key, min, max] of [['intervalMinutes', 5, 1440], ['growthGiB', 0.1, 10000], ['lowSpaceGiB', 0, 10000]]) if (key in input) {
      if (!Number.isFinite(input[key]) || input[key] < min || input[key] > max) throw new Error(`Invalid ${key}`);
      next[key] = input[key];
    }
    if ('excludeNames' in input) {
      if (!Array.isArray(input.excludeNames) || input.excludeNames.length > 100 || input.excludeNames.some(name => typeof name !== 'string' || !name.trim() || name.length > 255 || /[\\/]/.test(name))) throw new Error('Exclusions must be folder/file names, not paths.');
      next.excludeNames = [...new Set(input.excludeNames)];
    }
    this.data.settings = next;
    await this.save();
  }
}
module.exports = { Store, defaults };
