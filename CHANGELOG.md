# Changelog

## 0.1.2 · 2026-12-28

- Add public npm package metadata and link the package to its source, documentation and issue tracker. The CLI and report format are unchanged.

## 0.1.1 · 2026-12-28

- Run `stagedimports --demo` without cloning the repository. Help and invalid-option messages use the installed command.
- Explain empty staged checks and empty full scans separately. Keep the JSON v1 report and exit codes unchanged.
- Verify the packaged launcher and the demo on Windows, Linux and macOS with Node.js 22 and 24.

## 0.1.0 · 2026-12-28

First private distribution for local use. The archive contains the CLI, English documentation, an offline npm package, a self-contained demo and repeatable verification checks. No registry publication is required.

### Since 0.1.0-rc.1

- Detect a missing Git object even when the dependency is an unchanged source or a binary asset. A missing explicit index stops the scan.
- Ignore stale personal Git diff ordering rules when reading staged changes.
- Recognize direct `require()` calls in default arguments, computed keys and switch expressions. Distinguish ambient TypeScript declarations from runtime bindings.
- Exclude declaration-only files from runtime lookup. Explicit type-only imports retain declaration resolution.
- Validate path segments before normalization and reject unsupported Windows names on Windows.
- Add the `stagedimports` command for offline npm installs and `node verify.mjs` for one-step local checks.

The JSON report stays at schema version 1. Exit codes remain 0 for clean, 1 for findings and 2 for an incomplete check or invalid usage.

## 0.1.0-rc.1 · 2026-12-28

First local preview with staged and full-index scans, findings for missing or incorrectly staged imports, JSON reporting and a disposable Git demo.
