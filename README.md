# SpaceTimeline

**See where your disk space went.**

A local-first desktop storage timeline for Windows, macOS and Linux. Monitor
selected folders, compare snapshots and see which folders grew, without uploading
your files or reading their contents.

**Status: 0.1.0 development preview.** Native installers and full platform acceptance
tests are pending. This source is an implementation, not a claim of production readiness.

Open [the browser interface preview](src/ui/index.html) after downloading the source.

## What it does

- Native system tray / macOS menu bar, with scan, cancel, pause and quit controls.
- English dashboard, monitored folders, selectable baseline, chart and scan history.
- Background worker scans, optional scheduled scans, cancellation and progress.
- Growth and low-space desktop notifications, configurable thresholds.
- Atomic local JSON history, retaining the latest 30 attempts per root (cancelled
  scans are discarded). Partial/unavailable scans remain visible, not valid baselines.
- Folder exclusions, overlap prevention, symlink skipping and hardlink deduplication
  within each root. Monitoring the app's history does not create feedback growth.
- Export the selected folder's history to JSON through a native save dialog.
- Start-at-login control in packaged Windows/macOS builds.

No deletion, cleanup, account, telemetry, API key or cloud backend.

## Run

Install Node.js 24 and npm, then:

```sh
npm install
npm start
```

Open `src/ui/index.html` directly in a browser for a **labelled synthetic interface
preview**. Folder selection, real scans and native tray require the desktop app.
The preview never scans your computer.

```sh
npm test           # real filesystem tests; uses Node built-ins, no npm install required
npm run check      # syntax checks
npm run smoke      # Electron UI + worker + persistence + two-scan integration check
npm run pack       # unpacked app for the current OS
npm run dist       # unsigned installers for the current OS
```

The workflow builds each OS on a native runner. It creates CI artifacts, not public
GitHub Releases. No code-signing identity or publication token is included. First
dependency installation generates `package-lock.json`; commit it after a successful
install and switch CI to `npm ci` for fully locked transitive dependencies.

## First use

1. Add a folder, such as Downloads or a project directory.
2. Wait for its baseline scan. Large directories can take time.
3. Add files normally, then scan again or wait for the next scheduled scan.
4. Select an earlier complete scan to compare with the latest scan.

Immediate subfolders are displayed separately; root-level files have a separate
row. Parent and descendant totals are never added together in this table. Changing
exclusions requires a matching-policy complete baseline before showing a delta.

## Platform behavior

| Platform | Tray and lifecycle | Start at login |
| --- | --- | --- |
| Windows | Close hides to tray; Quit exits | Packaged build |
| macOS | Close hides to menu bar; Quit exits | Packaged build |
| Linux | Tray availability depends on desktop; closing the window quits so the app cannot become inaccessible | Use desktop Startup Applications |

Desktop notification delivery also depends on OS settings. The dashboard opens at
startup. There is no hidden automatic scan of your entire home directory or disk.

## What the numbers mean

This preview measures **logical bytes**, not physical disk allocation. Sparse
files, compressed files, APFS clones/snapshots, storage services and filesystem
metadata can make physical usage different. Volume free space is reported separately
at scan time, not attributed to monitored folders or summed across roots.

Scans observe a changing filesystem, not an atomic snapshot. They cannot identify
which process wrote a file. Symlinks/junctions are skipped; hardlinks are deduplicated
within a root, not across separate roots. Cloud placeholder metadata may be counted
as logical size; content is not opened. Mount points below a selected directory may
be traversed; select specific folders on large/multi-volume trees.

Unreadable paths, disappearing files and tracking limits produce partial results.
No growth estimate is shown unless both selected snapshots are complete with the
same exclusion policy. Root paths are canonicalized when added. Cancellation leaves
the last saved snapshot intact.

Limits: 10 monitored roots; 10,000 directory records, 1,000,000 entries and depth 256 per scan; first 50
issues saved. Narrow the monitored root when a limit is reached. History is JSON,
so very large retained histories are a known memory/storage limitation. A database
and paginated IPC are prerequisites for large enterprise-scale monitoring.

## Privacy and security

- File contents are never read; metadata (paths, names, sizes, counts) is stored locally.
- Exports **contain folder paths**. Review them before sharing.
- No network requests from the application UI. Browser preview uses no remote assets.
- Sandboxed, isolated renderer; no Node integration; narrow preload API; IPC sender
  checks; external navigation and permission requests denied.
- The app needs only the current user's permissions. Do not run as administrator
  to make an incomplete scan look complete.
- Removing a monitored folder removes its recorded history, never its actual files.

History location: Electron's per-user `userData` directory, file `timeline.json`
(typically `%APPDATA%/SpaceTimeline`, `~/Library/Application Support/SpaceTimeline`,
or `$XDG_CONFIG_HOME/SpaceTimeline`; development paths may use the package name).
Damaged history causes startup to stop without overwriting it.

## Contribute

See [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/ROADMAP.md](docs/ROADMAP.md).
Especially useful: real Windows/macOS/Linux acceptance reports, filesystem edge cases,
accessibility improvements and scan performance measurements. Avoid adding cleanup
rules without platform-specific evidence and user-controlled recovery.

MIT licensed.
