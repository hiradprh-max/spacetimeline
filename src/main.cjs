'use strict';
const { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, dialog, Notification, shell, powerMonitor } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const os = require('node:os');
const { Worker } = require('node:worker_threads');
const { Store } = require('./core/store.cjs');
const { compare, inside } = require('./core/scan.cjs');

const smoke = process.argv.includes('--smoke');
let window, tray, store, timer, worker, activeRun;
let quitting = false, exitReady = false, stopRequested = false;
let activity = { running: false, rootId: null, progress: null, error: null };
const attempts = new Map();
const lowSpaceNotified = new Set();
if (process.platform === 'win32') app.setAppUserModelId('org.spacetimeline.desktop');
app.setName('SpaceTimeline');
const primaryInstance = smoke || app.requestSingleInstanceLock();
if (!primaryInstance) app.quit();
app.on('second-instance', () => show());
const gib = value => `${(value / 1024 ** 3).toFixed(1)} GiB`;

function getState() {
  return {
    ...store.data, activity, platform: process.platform,
    login: process.platform === 'linux' ? null : app.getLoginItemSettings().openAtLogin,
    notificationsSupported: Notification.isSupported()
  };
}
function publish() {
  if (window && !window.isDestroyed()) window.webContents.send('timeline:update', getState());
  updateTray();
}
function latest(rootId) { return store.data.history.filter(item => item.rootId === rootId).at(-1); }
function updateTray() {
  if (!tray || tray.isDestroyed()) return;
  const folders = store.data.roots;
  tray.setToolTip(`SpaceTimeline — ${activity.running ? 'Scanning' : store.data.settings.paused ? 'Paused' : `${folders.length} monitored folders`}`);
  const menu = [
    { label: 'SpaceTimeline', enabled: false },
    { label: activity.running ? 'Scanning folders…' : store.data.settings.paused ? 'Scheduled scans paused' : 'Storage timeline is ready', enabled: false },
    { type: 'separator' },
    ...folders.slice(0, 6).map(root => {
      const snap = latest(root.id);
      return { label: `${root.name}: ${snap ? `${gib(snap.bytes)}${snap.status !== 'complete' ? ' (incomplete)' : ''}` : 'not scanned'}`, click: () => show() };
    }),
    { type: 'separator' },
    { label: 'Open dashboard', click: () => show() },
    { label: 'Scan now', enabled: !activity.running && folders.length > 0, click: () => runScans().catch(reportError) },
    { label: 'Cancel scan', visible: activity.running, click: cancelScan },
    { label: 'Pause scheduled scans', type: 'checkbox', checked: store.data.settings.paused,
      click: item => store.updateSettings({ paused: item.checked }).then(() => { if (item.checked) cancelScan(); publish(); }).catch(reportError) },
    { label: 'Quit SpaceTimeline', click: () => app.quit() }
  ];
  tray.setContextMenu(Menu.buildFromTemplate(menu));
}
function reportError(error) {
  activity = { ...activity, error: error.message || String(error) };
  publish();
}
function notify(title, body) {
  if (!smoke && store.data.settings.notifications && Notification.isSupported()) new Notification({ title, body }).show();
}
function show() {
  if (!window || window.isDestroyed()) return;
  if (window.isMinimized()) window.restore();
  window.show(); window.focus();
}
function cancelScan() { stopRequested = true; worker?.postMessage('cancel'); }
function scanWorker(root) {
  return new Promise((resolve, reject) => {
    const task = new Worker(path.join(__dirname, 'scan-worker.cjs'), {
      workerData: { root: root.path, options: { excludeNames: store.data.settings.excludeNames, excludePaths: [app.getPath('userData')] } }
    });
    worker = task;
    let settled = false;
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      if (worker === task) worker = null;
      if (error) reject(error); else resolve(result);
    };
    task.on('message', message => {
      if (message.type === 'progress') { activity.progress = message.progress; publish(); }
      if (message.type === 'result') finish(null, message.result);
      if (message.type === 'error') finish(new Error(message.error));
    });
    task.on('error', error => finish(error));
    task.on('exit', code => { if (!settled) finish(new Error(`Scan worker exited before producing a result (${code}).`)); });
  });
}
async function runScans(ids) {
  if (activity.running || quitting) return;
  const roots = store.data.roots.filter(root => !ids || ids.includes(root.id));
  if (!roots.length) return;
  stopRequested = false;
  activity = { running: true, rootId: null, progress: null, error: null };
  publish();
  activeRun = (async () => {
    try {
      for (const root of roots) {
        if (stopRequested || quitting) break;
        activity.rootId = root.id;
        activity.progress = { files: 0, directories: 0, current: '.' };
        attempts.set(root.id, Date.now());
        publish();
        const previous = latest(root.id);
        const snapshot = await scanWorker(root);
        if (snapshot.status === 'cancelled' || stopRequested) break;
        await store.record(root.id, snapshot);
        const diff = compare(previous, snapshot);
        if (diff && diff.delta >= store.data.settings.growthGiB * 1024 ** 3) notify('A folder is growing', `${root.name} grew by ${gib(diff.delta)} since its previous complete scan.`);
        if (snapshot.volume && snapshot.volume.available < store.data.settings.lowSpaceGiB * 1024 ** 3) {
          if (!lowSpaceNotified.has(root.id)) notify('Disk space is getting low', `${gib(snapshot.volume.available)} available on the volume containing ${root.name}.`);
          lowSpaceNotified.add(root.id);
        } else lowSpaceNotified.delete(root.id);
        publish();
      }
    } catch (error) { reportError(error); }
    finally { activity = { ...activity, running: false, rootId: null, progress: null }; publish(); }
  })();
  await activeRun;
}
function registerIPC() {
  const handle = (channel, handler) => ipcMain.handle(`timeline:${channel}`, async (event, ...args) => {
    if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) throw new Error('Untrusted request.');
    try { return await handler(...args); }
    catch (error) { reportError(error); throw error; }
  });
  handle('state', () => getState());
  handle('add-folder', async () => {
    const selection = await dialog.showOpenDialog(window, { title: 'Choose a folder to monitor', properties: ['openDirectory'] });
    if (selection.canceled) return null;
    const selected = await fs.realpath(selection.filePaths[0]);
    const dataPath = await fs.realpath(app.getPath('userData'));
    if (inside(dataPath, selected)) throw new Error('The history folder cannot monitor itself. Choose another folder.');
    const root = await store.addRoot(selected);
    publish();
    runScans([root.id]).catch(reportError);
    return root;
  });
  handle('remove-folder', async id => {
    if (activity.running) throw new Error('Wait for the scan to finish or cancel it first.');
    const root = store.data.roots.find(item => item.id === id);
    if (!root) throw new Error('Unknown folder.');
    const answer = await dialog.showMessageBox(window, {
      type: 'question', buttons: ['Keep monitoring', 'Remove history'], defaultId: 0, cancelId: 0,
      message: `Stop monitoring ${root.name}?`, detail: 'Its recorded history will be removed. Your actual files will not be changed.'
    });
    if (answer.response === 1) { await store.removeRoot(id); publish(); }
  });
  handle('scan', async id => {
    if (id !== undefined && (typeof id !== 'string' || !store.data.roots.some(root => root.id === id))) throw new Error('Unknown folder.');
    runScans(id ? [id] : undefined).catch(reportError);
  });
  handle('cancel', () => cancelScan());
  handle('settings', async input => {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid settings.');
    if (activity.running && 'excludeNames' in input) throw new Error('Cancel the scan before changing exclusions.');
    await store.updateSettings(input);
    if (input.paused === true) cancelScan();
    publish();
  });
  handle('login', async enabled => {
    if (process.platform === 'linux') throw new Error('Use your desktop environment’s Startup Applications settings on Linux.');
    if (!app.isPackaged) throw new Error('Start at login is available in packaged builds.');
    if (typeof enabled !== 'boolean') throw new Error('Invalid login setting.');
    app.setLoginItemSettings({ openAtLogin: enabled });
    publish();
  });
  handle('open-folder', async (id, relative = '.') => {
    const root = store.data.roots.find(item => item.id === id);
    if (!root || typeof relative !== 'string') throw new Error('Unknown folder.');
    const target = path.resolve(root.path, relative);
    if (!inside(root.path, target)) throw new Error('Folder is outside the monitored root.');
    const canonical = await fs.realpath(target);
    if (!inside(root.path, canonical)) throw new Error('Folder now points outside the monitored root.');
    if (!(await fs.stat(canonical)).isDirectory()) throw new Error('This folder no longer exists.');
    const error = await shell.openPath(canonical);
    if (error) throw new Error(error);
  });
  handle('export', async rootId => {
    const root = store.data.roots.find(item => item.id === rootId);
    if (!root) throw new Error('Choose a monitored folder first.');
    const snapshots = store.data.history.filter(item => item.rootId === rootId);
    const selected = await dialog.showSaveDialog(window, { title: 'Export local history (contains folder paths)', defaultPath: 'spacetimeline-report.json', filters: [{ name: 'JSON report', extensions: ['json'] }] });
    if (!selected.canceled) await fs.writeFile(selected.filePath, JSON.stringify({ exportedAt: new Date().toISOString(), root, snapshots }, null, 2));
  });
}
async function start() {
  store = new Store(app.getPath('userData'));
  try { await store.load(); }
  catch (error) { dialog.showErrorBox('SpaceTimeline cannot load its history', `${error.message}\nYour existing history was not overwritten. Data folder: ${app.getPath('userData')}`); app.quit(); return; }
  window = new BrowserWindow({
    width: 1260, height: 840, minWidth: 900, minHeight: 640, backgroundColor: '#0c1018',
    title: 'SpaceTimeline', show: false, autoHideMenuBar: true,
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true }
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  window.on('close', event => {
    // Some GNOME desktops provide no visible tray. Never hide the only window there.
    if (!quitting && tray && process.platform !== 'linux' && !smoke) { event.preventDefault(); window.hide(); }
    else if (!quitting && process.platform === 'linux') app.quit();
  });
  registerIPC();
  if (!smoke) {
    try {
      const image = nativeImage.createFromPath(path.join(__dirname, '..', 'assets', process.platform === 'darwin' ? 'trayTemplate.png' : 'tray.png'));
      if (process.platform === 'darwin') image.setTemplateImage(true);
      tray = new Tray(image);
      tray.on('click', () => show());
      updateTray();
    } catch (error) { activity.error = `System tray unavailable: ${error.message}`; }
  }
  await window.loadFile(path.join(__dirname, 'ui', 'index.html'));
  if (smoke) { await smokeTest(); return; }
  window.show();
  const dueScans = () => {
    if (store.data.settings.paused || activity.running || quitting) return;
    const cutoff = Date.now() - store.data.settings.intervalMinutes * 60000;
    const due = store.data.roots.filter(root => (attempts.get(root.id) || Date.parse(latest(root.id)?.finishedAt || 0) || 0) <= cutoff).map(root => root.id);
    if (due.length) runScans(due).catch(reportError);
  };
  timer = setInterval(dueScans, 30000);
  powerMonitor.on('resume', dueScans);
  dueScans();
}
async function smokeTest() {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'spacetimeline-fixture-'));
  try {
    const fixture = path.join(directory, 'sample');
    await fs.mkdir(fixture);
    await fs.writeFile(path.join(fixture, 'one.txt'), 'abc');
    const root = await store.addRoot(fixture);
    await runScans([root.id]);
    await fs.writeFile(path.join(fixture, 'two.txt'), '12345');
    await runScans([root.id]);
    const history = store.data.history;
    const delta = compare(history.at(-2), history.at(-1))?.delta;
    await new Promise(resolve => setTimeout(resolve, 100));
    const rendered = await window.webContents.executeJavaScript('({ title: document.title, size: document.getElementById("metric-size").textContent, error: document.getElementById("message").hidden ? null : document.getElementById("message").textContent })');
    const result = { ok: delta === 5 && rendered.title === 'SpaceTimeline' && rendered.size === '8 B' && !rendered.error, delta, rendered, scans: history.length };
    await fs.writeFile(path.resolve('smoke-result.json'), JSON.stringify(result));
    await fs.rm(directory, { recursive: true, force: true });
    app.exit(result.ok ? 0 : 1);
  } catch (error) {
    await fs.writeFile(path.resolve('smoke-result.json'), JSON.stringify({ ok: false, error: error.stack }));
    app.exit(1);
  } finally { await fs.rm(directory, { recursive: true, force: true }); }
}
if (primaryInstance) app.whenReady().then(async () => {
  if (smoke) {
    const data = await fs.mkdtemp(path.join(os.tmpdir(), 'spacetimeline-smoke-'));
    app.setPath('userData', data);
  }
  await start();
}).catch(error => { dialog.showErrorBox('SpaceTimeline could not start', error.stack || error.message); app.exit(1); });
app.on('activate', () => show());
app.on('window-all-closed', () => { if (!tray || process.platform === 'linux' || smoke) app.quit(); });
app.on('before-quit', event => {
  if (exitReady) return;
  event.preventDefault();
  if (quitting) return;
  quitting = true;
  clearInterval(timer);
  cancelScan();
  const force = setTimeout(() => worker?.terminate(), 2000);
  Promise.resolve(activeRun).then(() => store?.queue).finally(() => { clearTimeout(force); exitReady = true; tray?.destroy(); app.quit(); });
});
