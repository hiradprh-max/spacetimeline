# Validation record

## Implemented verification

The source contains 18 Node test cases exercising real filesystem scans, nested
totals, Unicode names, hardlinks, symlinks, exclusions, cancellation, unavailable
roots, scan limits, workers, overlap rejection, persistence, retention, settings
validation, history removal and corrupt-state handling.

`npm run smoke` launches Electron with isolated temporary history, creates a test
folder, scans twice after adding a five-byte file, and checks the growth delta and
rendered size. It does not validate system tray visibility or notification delivery.

CI is configured to execute these checks on Windows, macOS and Linux and package
unpacked app artifacts. The workflow has not been run in this authoring session.

## Authoring-environment limitations

- No usable Node.js/npm runtime was exposed to this session.
- Direct runtime download failed DNS resolution; managed runtime discovery also failed.
- A headless Chrome preview attempt failed before producing a DOM or screenshot.
- Consequently Node tests, Electron smoke tests, dependency installation, UI visual
  acceptance and native packaging were **not executed here**.
- No installer or native-platform acceptance result is claimed.

The deliverable is source code for a development preview. The first external run
must install dependencies, generate/commit its lockfile, pass the checks and complete
the manual gate below before a public binary release.

## Manual acceptance per OS

- [ ] Add a temporary directory and verify its baseline bytes against known files.
- [ ] Add, shrink and remove files; compare two complete snapshots.
- [ ] Cancel a large scan; confirm the prior saved snapshot is preserved.
- [ ] Disconnect a removable root; confirm unavailable, not zero-byte growth.
- [ ] Change exclusion names; confirm comparisons require matching-policy snapshots.
- [ ] Pause; confirm automatic scans stop and manual scans still work.
- [ ] Verify native tray context menu, open, cancel, pause and quit.
- [ ] Close and reopen the dashboard; confirm documented platform behavior.
- [ ] Verify notification thresholds with small configurable limits.
- [ ] Restart; confirm monitored roots, settings and history persist.
- [ ] Verify keyboard navigation, readable errors and long/Unicode paths.
- [ ] Measure idle CPU/RAM and scan impact; record hardware and filesystem.
- [ ] Export a report and verify privacy text, selected root and complete history.
- [ ] Test start-at-login in a packaged Windows/macOS build.
