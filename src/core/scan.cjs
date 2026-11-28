'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

function inside(parent, child) {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

// Sequential I/O deliberately limits pressure on HDDs. This runs in a worker.
// Counts logical bytes, not allocated blocks. Never opens file contents.
async function scan(root, options = {}) {
  const startedAt = new Date().toISOString();
  const result = {
    id: randomUUID(), root, startedAt, finishedAt: null, status: 'complete',
    bytes: 0, files: 0, directories: 0, skippedLinks: 0, duplicateHardlinks: 0,
    excluded: 0, errorCount: 0, errors: [], folders: [], volume: null,
    metric: 'logical-bytes', policy: JSON.stringify([...(options.excludeNames || [])].sort())
  };
  const errors = (target, code, message) => {
    result.errorCount++;
    result.status = 'partial';
    if (result.errors.length < 50) result.errors.push({ path: target, code, message });
  };
  try {
    const rootStat = await fs.lstat(root);
    if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) throw new Error('Choose a real directory, not a symlink.');
  } catch (error) {
    errors(root, error.code || 'ROOT_UNAVAILABLE', error.message);
    result.status = 'unavailable';
    result.finishedAt = new Date().toISOString();
    return result;
  }
  const stack = [{ absolute: root, relative: '.', parent: null, depth: 0, visited: false }];
  const totals = new Map();
  const hardlinks = new Set();
  const exclusions = new Set(options.excludeNames || []);
  const excludedPaths = options.excludePaths || [];
  const limit = options.maxDirectories || 10000;
  const cancelled = () => options.isCancelled?.() === true;
  let entriesSeen = 0;
  let lastProgress = 0;
  while (stack.length) {
    if (cancelled()) { result.status = 'cancelled'; break; }
    const item = stack.pop();
    if (item.visited) {
      const row = totals.get(item.relative);
      result.folders.push(row);
      if (item.parent !== null) {
        const parent = totals.get(item.parent);
        parent.bytes += row.bytes;
        parent.files += row.files;
        parent.errors += row.errors;
      }
      continue;
    }
    if (totals.size >= limit || item.depth > 256) {
      errors(item.absolute, 'SCAN_LIMIT', 'Tracking limit reached; narrow the monitored folder.');
      if (item.parent !== null) totals.get(item.parent).errors++;
      continue;
    }
    const row = { path: item.relative, parent: item.parent, bytes: 0, files: 0, errors: 0 };
    totals.set(item.relative, row);
    result.directories++;
    stack.push({ ...item, visited: true });
    try {
      const entries = await fs.readdir(item.absolute, { withFileTypes: true });
      const directories = [];
      for (const entry of entries) {
        if (cancelled()) break;
        entriesSeen++;
        if (entriesSeen > (options.maxEntries || 1000000)) {
          errors(root, 'ENTRY_LIMIT', 'Entry limit reached; scan a smaller folder.');
          result.finishedAt = new Date().toISOString();
          result.bytes = totals.get('.')?.bytes || 0;
          return result; // Partial totals are never used for growth comparisons.
        }
        const absolute = path.join(item.absolute, entry.name);
        if (exclusions.has(entry.name) || excludedPaths.some(p => inside(p, absolute))) {
          result.excluded++; continue;
        }
        try {
          const stat = await fs.lstat(absolute);
          if (stat.isSymbolicLink()) { result.skippedLinks++; continue; }
          if (stat.isDirectory()) {
            directories.push({ absolute, relative: path.relative(root, absolute), parent: item.relative, depth: item.depth + 1, visited: false });
          } else if (stat.isFile()) {
            if (stat.nlink > 1 && stat.ino !== 0) {
              const key = `${stat.dev}:${stat.ino}`;
              if (hardlinks.has(key)) { result.duplicateHardlinks++; continue; }
              hardlinks.add(key);
            }
            row.bytes += stat.size;
            row.files++;
            result.files++;
          }
        } catch (error) {
          row.errors++;
          errors(absolute, error.code || 'IO', error.message);
        }
        if (Date.now() - lastProgress > 300) {
          options.onProgress?.({ files: result.files, directories: result.directories, current: item.relative });
          lastProgress = Date.now();
        }
      }
      for (const directory of directories) stack.push(directory);
    } catch (error) {
      row.errors++;
      errors(item.absolute, error.code || 'IO', error.message);
    }
  }
  result.bytes = totals.get('.')?.bytes || 0;
  if (result.status !== 'cancelled') {
    try {
      const volume = await fs.statfs(root);
      result.volume = { total: volume.blocks * volume.bsize, available: volume.bavail * volume.bsize };
    } catch { /* Volume capacity is optional and independent of folder totals. */ }
  }
  result.finishedAt = new Date().toISOString();
  return result;
}

function compare(previous, current) {
  if (!previous || !current || previous.root !== current.root || previous.status !== 'complete' || current.status !== 'complete' || previous.policy !== current.policy) return null;
  const before = new Map(previous.folders.map(row => [row.path, row]));
  const after = new Map(current.folders.map(row => [row.path, row]));
  const changes = [...new Set([...before.keys(), ...after.keys()])].map(key => ({
    path: key,
    before: before.get(key)?.bytes || 0,
    after: after.get(key)?.bytes || 0,
    delta: (after.get(key)?.bytes || 0) - (before.get(key)?.bytes || 0),
    kind: !before.has(key) ? 'new' : !after.has(key) ? 'removed' : 'changed'
  })).filter(row => row.delta !== 0).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  return { delta: current.bytes - previous.bytes, changes };
}
module.exports = { scan, compare, inside };
