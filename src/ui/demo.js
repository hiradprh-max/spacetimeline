'use strict';
// Browser-only preview. Never substitutes sample data inside the desktop app.
if (!window.timeline) {
  const GiB = 1024 ** 3;
  const root = { id: 'demo-root', path: '/Users/alex/Workspace', name: 'Workspace' };
  const history = Array.from({ length: 10 }, (_, index) => {
    const size = [38, 39.1, 38.8, 40.5, 43.2, 42.9, 44.1, 46.8, 47.6, 52.4][index] * GiB;
    return {
      id: `demo-${index}`, rootId: root.id, root: root.path, status: 'complete', policy: '[]',
      startedAt: new Date(Date.UTC(2026, 10, 19 + index, 10)).toISOString(),
      finishedAt: new Date(Date.UTC(2026, 10, 19 + index, 10, 1)).toISOString(),
      bytes: size, files: 18420 + index * 120, directories: 1400, errorCount: 0, errors: [], skippedLinks: 12, excluded: 0, duplicateHardlinks: 3,
      volume: { total: 256 * GiB, available: (82 - size / GiB) * GiB },
      folders: [
        { path: '.', parent: null, bytes: size, files: 19500 },
        { path: 'Projects', parent: '.', bytes: size * .46 },
        { path: 'Downloads', parent: '.', bytes: size * .29 },
        { path: 'Audio', parent: '.', bytes: size * .20 },
        { path: 'Documents', parent: '.', bytes: size * .04 }
      ]
    };
  });
  let value = { demo: true, platform: 'preview', login: null, notificationsSupported: false, roots: [root], history, activity: { running: false, error: null }, settings: { intervalMinutes: 60, paused: false, notifications: true, growthGiB: 2, lowSpaceGiB: 20, excludeNames: [] } };
  const listeners = [];
  const unavailable = async () => { throw new Error('This is an interface preview with synthetic data. Start the desktop app to scan real folders.'); };
  window.timeline = {
    state: async () => value, onUpdate: callback => { listeners.push(callback); return () => {}; },
    addFolder: unavailable, removeFolder: unavailable, scan: unavailable, cancel: unavailable,
    openFolder: unavailable, exportReport: unavailable, login: unavailable,
    settings: async input => { value = { ...value, settings: { ...value.settings, ...input } }; listeners.forEach(callback => callback(value)); }
  };
}
