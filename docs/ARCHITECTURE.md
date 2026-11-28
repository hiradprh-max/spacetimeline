# Architecture

```mermaid
flowchart TD
  UI[Sandboxed dashboard] --> Bridge[Narrow preload bridge]
  Bridge --> Main[Electron main process]
  Main --> Tray[Native tray and notifications]
  Main --> Worker[Filesystem scan worker]
  Worker --> FS[Selected folder metadata]
  Main --> Store[Atomic local history]
```

The renderer has no filesystem or network access. Main owns native dialogs and
validates IPC senders, folder IDs and canonical paths. Opening a recorded path
requires it still to be an actual directory inside its monitored root.

The worker observes one root at a time using sequential asynchronous I/O. Directory
totals are aggregated bottom-up. A stop message cancels the traversal cooperatively;
quitting also terminates a worker after a short grace period. Enumeration of a single
enormous or stalled remote directory can delay cooperative cancellation.

Snapshots identify their exclusion policy and result status. Only complete snapshots
with identical policies may be compared. The dashboard groups immediate children to
avoid displaying overlapping parent and descendant growth as additive totals.

The main process schedules due roots after startup, periodically and after resume.
An active scan prevents overlapping scan batches. Pausing cancels the active batch
and leaves future manual scans available. There is no automatic scan of unselected
directories. Worker requests exclude the application's own history directory.

`Store` serializes writes to same-directory temporary files and renames them into
place, preserving the prior file until replacement succeeds. This prevents partially
written JSON on ordinary interruption, but is not a filesystem transaction or a
power-loss durability guarantee. The preview retains up to 30 attempts per root.

The JSON store and full-state IPC intentionally keep this first version simple.
SQLite, per-snapshot loading and paginated IPC are necessary before raising scan
limits or supporting many large roots. Memory use and packaging size must be
measured before making any lightweight-app claims; Electron has a baseline runtime cost.
