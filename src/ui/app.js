'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const api = window.timeline;
  let state, rootId, baselineId, view = 'overview';
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const icon = name => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
  function bytes(value, signed = false) {
    if (!Number.isFinite(value)) return '—';
    const magnitude = Math.abs(value);
    const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
    const index = magnitude > 0 ? Math.min(4, Math.floor(Math.log(magnitude) / Math.log(1024))) : 0;
    return `${signed && value > 0 ? '+' : value < 0 ? '−' : ''}${(magnitude / 1024 ** index).toLocaleString(undefined, { maximumFractionDigits: index ? 1 : 0 })} ${units[index]}`;
  }
  const date = value => new Date(value).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const number = value => Number(value || 0).toLocaleString();
  function showError(error) { $('message').textContent = error.message || String(error); $('message').hidden = false; }
  async function action(callback) { try { $('message').hidden = true; return await callback(); } catch (error) { showError(error); } }
  function setView(next) {
    view = next;
    document.querySelectorAll('.view').forEach(section => section.hidden = section.id !== `view-${view}`);
    document.querySelectorAll('[data-view]').forEach(button => button.classList.toggle('active', button.dataset.view === view));
    $('breadcrumb').textContent = { overview: 'Overview', folders: 'Monitored folders', history: 'Scan history', settings: 'Settings' }[view];
  }
  function selected() {
    const root = state.roots.find(item => item.id === rootId);
    const history = state.history.filter(item => item.rootId === rootId);
    return { root, history, current: history.at(-1), baseline: history.find(item => item.id === baselineId) };
  }
  function comparable(a, b) { return a && b && a.status === 'complete' && b.status === 'complete' && a.policy === b.policy && a.id !== b.id; }
  function render(next) {
    state = next;
    if (!state.roots.some(root => root.id === rootId)) { rootId = state.roots[0]?.id; baselineId = undefined; }
    const { history, current } = selected();
    if (!history.some(item => item.id === baselineId && item.id !== current?.id)) baselineId = history.at(-2)?.id;
    $('folder-count').textContent = state.roots.length;
    $('root-select').innerHTML = state.roots.map(root => `<option value="${escape(root.id)}">${escape(root.name)}</option>`).join('') || '<option>No monitored folders</option>';
    $('root-select').value = rootId || '';
    $('empty-state').hidden = state.roots.length > 0;
    $('overview-data').hidden = state.roots.length === 0;
    $('scan-main').disabled = !state.roots.length;
    $('scan-main').querySelector('span').textContent = state.activity.running ? 'Cancel scan' : 'Scan now';
    $('scan-main').classList.toggle('secondary', state.activity.running);
    $('activity-dot').className = `status-dot ${state.activity.running ? 'scanning' : state.settings.paused ? 'paused' : ''}`;
    const activeRoot = state.roots.find(root => root.id === state.activity.rootId);
    $('activity-label').textContent = state.activity.running ? `Scanning ${activeRoot?.name || 'folders'} · ${number(state.activity.progress?.files)} files` : state.settings.paused ? 'Scheduled scans paused' : `Automatic scans every ${state.settings.intervalMinutes} min`;
    $('footer-state').textContent = current ? `Last scan ${date(current.finishedAt)} · ${current.status}` : 'Waiting for your first scan';
    if (state.activity.error) showError(state.activity.error);
    renderOverview(); renderFolders(); renderHistory();
    if (view !== 'settings') fillSettings();
  }
  function renderOverview() {
    const { current, baseline, history, root } = selected();
    const compatible = comparable(baseline, current);
    $('metric-size').textContent = current ? bytes(current.bytes) : '—';
    $('metric-files').textContent = current ? `${number(current.files)} files · ${number(current.directories)} folders${current.status !== 'complete' ? ' · incomplete' : ''}` : 'Waiting for a scan';
    const delta = compatible ? current.bytes - baseline.bytes : null;
    $('metric-delta').textContent = bytes(delta, true);
    $('metric-delta').className = `metric-value ${delta > 0 ? 'positive' : delta < 0 ? 'negative' : ''}`;
    $('metric-baseline').textContent = compatible ? `Compared with ${date(baseline.finishedAt)}` : 'Two complete scans with the same exclusions required';
    $('metric-free').textContent = bytes(current?.volume?.available);
    $('metric-capacity').textContent = current?.volume ? `Of ${bytes(current.volume.total)} on this volume · at scan time` : 'Volume information unavailable';
    $('baseline-select').innerHTML = history.filter(item => item.id !== current?.id).map(item => `<option value="${escape(item.id)}">${escape(date(item.finishedAt))} · ${escape(item.status)}</option>`).join('') || '<option>No earlier scan</option>';
    $('baseline-select').value = baselineId || '';
    renderChart(history.filter(item => item.status === 'complete'));
    if (!current) { $('growth-table').innerHTML = '<div class="empty-inline">Your first scan is on its way. Large folders may take a while.</div>'; return; }
    if (current.status !== 'complete') {
      $('growth-table').innerHTML = `<div class="notice">This scan is ${escape(current.status)}. Totals may be incomplete. Growth comparisons are withheld to avoid misleading results.</div>${errorsHTML(current)}`;
      return;
    }
    const direct = snapshot => {
      const children = snapshot?.folders.filter(item => item.parent === '.') || [];
      const rows = new Map(children.map(item => [item.path, item.bytes]));
      if (snapshot) rows.set('.', Math.max(0, snapshot.bytes - children.reduce((sum, item) => sum + item.bytes, 0)));
      return rows;
    };
    const after = direct(current), before = compatible ? direct(baseline) : new Map();
    const rows = [...new Set([...after.keys(), ...before.keys()])].map(key => ({ path: key, size: after.get(key) || 0, delta: compatible ? (after.get(key) || 0) - (before.get(key) || 0) : null, removed: !after.has(key) }));
    rows.sort((a, b) => compatible ? Math.abs(b.delta) - Math.abs(a.delta) || b.size - a.size : b.size - a.size);
    const countNote = rows.length > 100 ? `<div class="panel-note">Showing the first 100 of ${number(rows.length)} entries. Export history for the full record.</div>` : '';
    $('growth-table').innerHTML = `${!compatible ? '<div class="notice">Baseline view: current sizes only. Run another complete scan to see growth.</div>' : ''}<table><thead><tr><th>FOLDER</th><th class="numeric">CURRENT SIZE</th><th class="numeric">CHANGE</th></tr></thead><tbody>${rows.slice(0, 100).map(row => `<tr><td><div class="folder-cell"><span class="folder-icon">${icon('folder')}</span><div><button class="path-button" data-open="${escape(row.path)}" ${row.removed ? 'disabled' : ''}>${escape(row.path === '.' ? 'Files in root' : row.path)}</button><small>${row.removed ? 'Removed since baseline' : row.path === '.' ? 'Files directly inside this monitored folder' : escape(root?.name)}</small></div></div></td><td class="numeric">${bytes(row.size)}</td><td class="numeric"><span class="delta-pill ${row.delta < 0 ? 'negative' : row.delta > 0 ? '' : 'neutral'}">${bytes(row.delta, true)}</span></td></tr>`).join('')}</tbody></table>${countNote}<div class="panel-note">${number(current.skippedLinks)} symlinks skipped · ${number(current.duplicateHardlinks)} repeated hardlinks skipped · ${number(current.excluded)} excluded entries</div>`;
    $('growth-table').querySelectorAll('[data-open]').forEach(button => button.addEventListener('click', () => action(() => api.openFolder(rootId, button.dataset.open))));
  }
  function renderChart(history) {
    if (!history.length) { $('chart').innerHTML = '<div class="empty-inline">Complete a scan to start your storage timeline.</div>'; $('history-range').textContent = 'No complete scans yet'; return; }
    const width = 820, height = 175, left = 58, right = 15, top = 15, bottom = 27;
    const values = history.map(item => item.bytes);
    const low = Math.max(0, Math.min(...values) * .92);
    const high = Math.max(low + 1, Math.max(...values) * 1.05);
    const start = Date.parse(history[0].finishedAt), end = Date.parse(history.at(-1).finishedAt);
    const point = (item, index) => ({ x: history.length === 1 ? (left + width - right) / 2 : left + (end === start ? index / (history.length - 1) : (Date.parse(item.finishedAt) - start) / (end - start)) * (width - left - right), y: top + (high - item.bytes) / (high - low) * (height - top - bottom) });
    const points = history.map(point);
    const line = points.map((p, index) => `${index ? 'L' : 'M'}${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');
    const ticks = [0, .5, 1].map(ratio => { const y = top + ratio * (height - top - bottom); return `<line class="grid" x1="${left}" x2="${width - right}" y1="${y}" y2="${y}"/><text x="0" y="${y + 3}">${escape(bytes(high - ratio * (high - low)))}</text>`; }).join('');
    const tickDates = [...new Set([0, Math.floor((history.length - 1) / 2), history.length - 1])].map(index => `<text text-anchor="middle" x="${points[index].x}" y="${height - 4}">${escape(new Date(history[index].finishedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }))}</text>`).join('');
    $('chart').innerHTML = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${escape(`Folder size from ${bytes(values[0])} to ${bytes(values.at(-1))}`)}"><defs><linearGradient id="chart-gradient" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#b4a1fa" stop-opacity=".20"/><stop offset="100%" stop-color="#b4a1fa" stop-opacity="0"/></linearGradient></defs>${ticks}<path class="area" d="${line} L${points.at(-1).x},${height - bottom} L${points[0].x},${height - bottom} Z"/><path class="line" d="${line}"/>${points.map((p, i) => `<circle class="point" cx="${p.x}" cy="${p.y}" r="3.5"><title>${escape(`${date(history[i].finishedAt)} · ${bytes(history[i].bytes)}`)}</title></circle>`).join('')}${tickDates}</svg>`;
    $('history-range').textContent = `${history.length} complete ${history.length === 1 ? 'scan' : 'scans'} · last 30 retained`;
  }
  function errorsHTML(item) {
    return item.errorCount ? `<details><summary>${number(item.errorCount)} scan issues${item.errors.length < item.errorCount ? ' (first 50 recorded)' : ''}</summary>${item.errors.map(error => `<p><strong>${escape(error.code)}</strong> · ${escape(error.path)}<br>${escape(error.message)}</p>`).join('')}</details>` : '';
  }
  function renderFolders() {
    $('folder-list').innerHTML = state.roots.map(root => {
      const item = state.history.filter(snap => snap.rootId === root.id).at(-1);
      return `<article class="panel"><div class="folder-card"><div class="folder-cell"><span class="folder-icon">${icon('folder')}</span><div><strong>${escape(root.name)}</strong><small title="${escape(root.path)}">${escape(root.path)}</small><small>${item ? `${bytes(item.bytes)} · ${number(item.files)} files · ${escape(date(item.finishedAt))}` : 'Waiting for first scan'}</small></div></div><div class="folder-actions"><span class="badge ${escape(item?.status)}">${escape(item?.status || 'pending')}</span><button class="small-button" data-view-root="${escape(root.id)}">View timeline</button><button class="small-button" data-root-open="${escape(root.id)}">Open</button><button class="small-button danger" data-remove="${escape(root.id)}" ${state.activity.running ? 'disabled' : ''}>Remove</button></div></div>${item ? errorsHTML(item) : ''}</article>`;
    }).join('') || '<div class="empty"><h2>No monitored folders yet.</h2><p>Add a folder to begin.</p></div>';
    $('folder-list').querySelectorAll('[data-view-root]').forEach(button => button.onclick = () => { rootId = button.dataset.viewRoot; baselineId = undefined; render(state); setView('overview'); });
    $('folder-list').querySelectorAll('[data-root-open]').forEach(button => button.onclick = () => action(() => api.openFolder(button.dataset.rootOpen)));
    $('folder-list').querySelectorAll('[data-remove]').forEach(button => button.onclick = () => action(() => api.removeFolder(button.dataset.remove)));
  }
  function renderHistory() {
    $('export').disabled = !rootId;
    $('history-list').innerHTML = [...state.history].reverse().map(item => {
      const root = state.roots.find(root => root.id === item.rootId);
      return `<div class="history-group"><div class="history-line"><div><strong>${escape(root?.name || item.root)}</strong><p><small>${escape(date(item.finishedAt))} · ${number(item.files)} files · ${number(item.directories)} folders</small></p></div><div><span>${bytes(item.bytes)}</span><span class="badge ${escape(item.status)}">${escape(item.status)}</span></div></div>${errorsHTML(item)}</div>`;
    }).join('') || '<div class="empty-inline">No scans recorded. Your history will appear here.</div>';
  }
  function fillSettings() {
    $('interval').value = String(state.settings.intervalMinutes);
    $('paused').checked = state.settings.paused;
    $('notifications').checked = state.settings.notifications;
    $('growth').value = state.settings.growthGiB;
    $('low-space').value = state.settings.lowSpaceGiB;
    $('exclusions').value = state.settings.excludeNames.join('\n');
    $('login').checked = state.login === true;
    $('login').disabled = state.login === null || state.demo;
    $('login-note').textContent = state.platform === 'linux' ? 'Configure Startup Applications in your desktop environment. Tray support varies by desktop.' : 'Available in packaged builds. The dashboard opens at sign-in.';
    $('close-note').textContent = state.platform === 'linux' ? 'On Linux, closing the dashboard quits the app so it cannot become hidden on desktops without a tray.' : 'Closing the window keeps monitoring in the system tray. Choose Quit SpaceTimeline from its menu to exit.';
  }
  document.querySelectorAll('[data-view]').forEach(button => button.onclick = () => { if (state && button.dataset.view === 'settings') fillSettings(); setView(button.dataset.view); });
  $('scan-main').onclick = () => action(() => state.activity.running ? api.cancel() : api.scan());
  $('add-folder').onclick = $('add-first').onclick = () => action(() => api.addFolder());
  $('root-select').onchange = event => { rootId = event.target.value; baselineId = undefined; render(state); };
  $('baseline-select').onchange = event => { baselineId = event.target.value; renderOverview(); };
  $('export').onclick = () => action(() => api.exportReport(rootId));
  $('settings-form').onsubmit = event => {
    event.preventDefault();
    action(async () => {
      await api.settings({ intervalMinutes: Number($('interval').value), paused: $('paused').checked, notifications: $('notifications').checked, growthGiB: Number($('growth').value), lowSpaceGiB: Number($('low-space').value), excludeNames: $('exclusions').value.split('\n').map(value => value.trim()).filter(Boolean) });
      $('settings-feedback').textContent = 'Preferences saved.';
    });
  };
  $('login').onchange = () => action(async () => { try { await api.login($('login').checked); } finally { render(await api.state()); fillSettings(); } });
  api.onUpdate(render);
  action(async () => { render(await api.state()); if (state.demo) $('demo-badge').hidden = false; });
})();
