# Roadmap

## 0.1 acceptance gate

- [ ] Install dependencies, retain the generated lockfile, use npm ci in CI.
- [ ] Pass filesystem tests and Electron smoke tests on all three OSes.
- [ ] Manually verify tray visibility, notifications, cancel and pause on each OS.
- [ ] Measure idle CPU/RAM and scan impact on SSD, HDD and a large project tree.
- [ ] Check Unicode, removable drives, locked folders, sparse files and cloud placeholders.
- [ ] Build unsigned preview installers; verify them on clean machines.
- [ ] Add signed release artifacts when signing credentials are available.

## 0.2: scale and trust

- SQLite snapshots, migrations, retention by age/storage budget and paginated IPC.
- Native volume identity; mount-boundary handling and removable-device identity.
- Configurable physical allocation measurements with clear platform limitations.
- Snapshot drill-down beyond immediate subfolders, exports and change filters.
- Complete native Linux tray/autostart integration with visible fallback behavior.

## Later, after user validation

- Opt-in recognizers for developer caches, local AI models and creative workspaces.
- Growth anomalies with explainable evidence and enough history, not invented causes.
- CLI and documented plugin interface.
- Only then: cleanup previews, recovery and platform-tested cleanup rules.

Avoid expanding into an antivirus, full backup tool, process tracer or automatic
system cleaner. Those are separate products with different correctness requirements.
