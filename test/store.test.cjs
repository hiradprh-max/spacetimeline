'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { Store } = require('../src/core/store.cjs');
async function fixture(t) {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'space-store-'));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  const store = new Store(path.join(temp, 'state'));
  await store.load();
  const folder = path.join(temp, 'folder');
  await fs.mkdir(folder);
  return { store, folder, temp };
}
test('rejects duplicate, nested and parent monitored roots', async t => {
  const { store, folder, temp } = await fixture(t);
  await fs.mkdir(path.join(folder, 'child'));
  await store.addRoot(folder);
  await assert.rejects(store.addRoot(folder), /overlaps/);
  await assert.rejects(store.addRoot(path.join(folder, 'child')), /overlaps/);
  await assert.rejects(store.addRoot(temp), /overlaps/);
});
test('history and preferences survive reload, with bounded retention', async t => {
  const { store, folder } = await fixture(t);
  const root = await store.addRoot(folder);
  for (let i = 0; i < 33; i++) await store.record(root.id, { id: `s${i}`, status: 'complete', bytes: i, folders: [] });
  await store.updateSettings({ intervalMinutes: 180, excludeNames: ['.git'], paused: true });
  const restored = new Store(store.directory);
  await restored.load();
  assert.equal(restored.data.history.length, 30);
  assert.equal(restored.data.history[0].id, 's3');
  assert.equal(restored.data.settings.intervalMinutes, 180);
  assert.equal(restored.data.settings.paused, true);
  assert.deepEqual(restored.data.settings.excludeNames, ['.git']);
});
test('cancelled scans do not replace the previous snapshot', async t => {
  const { store, folder } = await fixture(t);
  const root = await store.addRoot(folder);
  await store.record(root.id, { id: 'first', status: 'complete', bytes: 100 });
  await store.record(root.id, { id: 'cancelled', status: 'cancelled', bytes: 0 });
  assert.equal(store.data.history.length, 1);
  assert.equal(store.data.history[0].bytes, 100);
});
test('invalid settings are rejected before changing preferences', async t => {
  const { store } = await fixture(t);
  await assert.rejects(store.updateSettings({ paused: true, intervalMinutes: -2 }), /Invalid/);
  assert.equal(store.data.settings.paused, false);
  await assert.rejects(store.updateSettings({ excludeNames: ['../private'] }), /Exclusions/);
  await assert.rejects(store.updateSettings({ notifications: 'yes' }), /Invalid/);
});
test('removing monitoring removes history but never deletes actual files', async t => {
  const { store, folder } = await fixture(t);
  await fs.writeFile(path.join(folder, 'keep'), 'important');
  const root = await store.addRoot(folder);
  await store.record(root.id, { id: 'first', status: 'complete' });
  await store.removeRoot(root.id);
  assert.equal(store.data.roots.length, 0);
  assert.equal(store.data.history.length, 0);
  assert.equal(await fs.readFile(path.join(folder, 'keep'), 'utf8'), 'important');
});
test('damaged history is not silently replaced', async t => {
  const { store } = await fixture(t);
  await fs.writeFile(store.file, '{broken');
  await assert.rejects(new Store(store.directory).load());
  assert.equal(await fs.readFile(store.file, 'utf8'), '{broken');
});
test('queued saves leave the newest valid document and no temporary files', async t => {
  const { store } = await fixture(t);
  store.data.settings.paused = true;
  const first = store.save();
  store.data.settings.paused = false;
  const second = store.save();
  await Promise.all([first, second]);
  assert.equal(JSON.parse(await fs.readFile(store.file, 'utf8')).settings.paused, false);
  assert.deepEqual(await fs.readdir(store.directory), ['timeline.json']);
});
