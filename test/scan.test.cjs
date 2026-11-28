'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { Worker } = require('node:worker_threads');
const { scan, compare, inside } = require('../src/core/scan.cjs');

async function fixture(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'space-test-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  return directory;
}
test('recursive sizes include nested and Unicode files exactly once', async t => {
  const root = await fixture(t);
  await fs.mkdir(path.join(root, 'project', 'nested'), { recursive: true });
  await fs.writeFile(path.join(root, 'hello.txt'), 'abc');
  await fs.writeFile(path.join(root, 'project', 'nested', '日本語.txt'), '12345');
  const result = await scan(root);
  assert.equal(result.status, 'complete');
  assert.equal(result.bytes, 8);
  assert.equal(result.files, 2);
  assert.equal(result.folders.find(row => row.path === 'project').bytes, 5);
  assert.equal(result.folders.find(row => row.path === '.').bytes, 8);
  assert.ok(result.volume === null || result.volume.available >= 0);
});
test('empty directories remain in the snapshot', async t => {
  const root = await fixture(t);
  await fs.mkdir(path.join(root, 'empty'));
  const result = await scan(root);
  assert.equal(result.bytes, 0);
  assert.equal(result.directories, 2);
});
test('detects additions, shrinkage and removed folders', async t => {
  const root = await fixture(t);
  await fs.mkdir(path.join(root, 'removed'));
  await fs.writeFile(path.join(root, 'removed', 'a'), '1234');
  const previous = await scan(root);
  await fs.rm(path.join(root, 'removed'), { recursive: true });
  await fs.mkdir(path.join(root, 'new'));
  await fs.writeFile(path.join(root, 'new', 'b'), '1234567');
  const current = await scan(root);
  const diff = compare(previous, current);
  assert.equal(diff.delta, 3);
  assert.equal(diff.changes.find(row => row.path === 'removed').delta, -4);
  assert.equal(diff.changes.find(row => row.path === 'new').delta, 7);
});
test('exclusions change the comparison policy and exclude private state', async t => {
  const root = await fixture(t);
  await fs.mkdir(path.join(root, 'cache'));
  await fs.writeFile(path.join(root, 'cache', 'a'), '12345');
  await fs.writeFile(path.join(root, 'keep'), '12');
  const a = await scan(root);
  const b = await scan(root, { excludeNames: ['cache'] });
  const c = await scan(root, { excludePaths: [path.join(root, 'cache')] });
  assert.equal(b.bytes, 2);
  assert.equal(c.bytes, 2);
  assert.equal(b.excluded, 1);
  assert.equal(compare(a, b), null);
});
test('hardlinked file content is not counted twice within a root', async t => {
  const root = await fixture(t);
  await fs.writeFile(path.join(root, 'original'), '12345');
  try { await fs.link(path.join(root, 'original'), path.join(root, 'second')); }
  catch (error) { t.skip(`Hardlinks unavailable: ${error.code}`); return; }
  const result = await scan(root);
  assert.equal(result.bytes, 5);
  assert.equal(result.duplicateHardlinks, 1);
});
test('directory symlinks are skipped, including a loop to the root', async t => {
  const root = await fixture(t);
  await fs.writeFile(path.join(root, 'one'), 'abc');
  try { await fs.symlink(root, path.join(root, 'loop'), process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) { t.skip(`Links unavailable: ${error.code}`); return; }
  const result = await scan(root);
  assert.equal(result.status, 'complete');
  assert.equal(result.bytes, 3);
  assert.equal(result.skippedLinks, 1);
});
test('unavailable roots never masquerade as an empty complete scan', async t => {
  const root = path.join(await fixture(t), 'missing');
  const result = await scan(root);
  assert.equal(result.status, 'unavailable');
  assert.ok(result.errorCount > 0);
  assert.equal(compare({ ...result, status: 'complete' }, result), null);
});
test('tracking limits produce partial scans, never valid deltas', async t => {
  const root = await fixture(t);
  await fs.mkdir(path.join(root, 'sub'));
  const result = await scan(root, { maxDirectories: 1 });
  assert.equal(result.status, 'partial');
  assert.equal(result.errors[0].code, 'SCAN_LIMIT');
  assert.equal(compare({ ...result, status: 'complete' }, result), null);
});
test('cancellation is distinct from a completed zero-byte scan', async t => {
  const root = await fixture(t);
  const result = await scan(root, { isCancelled: () => true });
  assert.equal(result.status, 'cancelled');
});
test('path containment rejects prefix lookalikes and traversal', () => {
  const root = path.resolve('alpha');
  assert.equal(inside(root, path.join(root, 'child')), true);
  assert.equal(inside(root, root), true);
  assert.equal(inside(root, path.resolve('alphabet')), false);
  assert.equal(inside(root, path.resolve(root, '..', 'outside')), false);
});
test('worker performs real filesystem scans and reports results', async t => {
  const root = await fixture(t);
  await fs.writeFile(path.join(root, 'a'), '12345');
  const worker = new Worker(path.join(__dirname, '..', 'src', 'scan-worker.cjs'), { workerData: { root, options: {} } });
  t.after(() => worker.terminate());
  const result = await new Promise((resolve, reject) => {
    worker.on('message', message => { if (message.type === 'result') resolve(message.result); if (message.type === 'error') reject(new Error(message.error)); });
    worker.on('error', reject);
    worker.on('exit', code => { if (code !== 0) reject(new Error(`Worker exit ${code}`)); });
  });
  assert.equal(result.bytes, 5);
  assert.equal(result.status, 'complete');
});
