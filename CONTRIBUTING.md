# Contributing

Start with Node.js 24. Run `npm test` and `npm run check` before a pull request.
Desktop changes also require `npm run smoke` and manual acceptance on the affected OS.

Keep filesystem work in the worker. Never read file contents for size accounting,
follow symlinks silently, scan unselected roots or send metadata to a remote service.
Do not turn a failed scan into a zero-byte baseline. Measurements must identify
whether they describe logical size, physical allocation or volume free space.

Please include the OS, filesystem, steps and expected/observed result in a bug report.
Use a temporary test folder to reproduce problems. Do not upload private folder
paths or full history exports. Share a redacted minimal reproduction instead.

No generated dependency folders or signing credentials in pull requests. Do not
claim platform support based only on successful compilation.
