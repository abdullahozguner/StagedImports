# Local verification

Checked on 28 December 2026 with Node.js 24.24.0 and Git 2.56.1 on Linux x64. Node.js 22, macOS and native Windows were not available for direct execution. The test suite skips POSIX-only cases on Windows.

Use `node verify.mjs` from the tool directory to reproduce the core checks with your current runtime. Repeat with each Node version available to you. The Windows filename tests pass a platform argument to the resolver on Linux. They do not exercise Windows processes or NTFS.

## Functional checks

- `node --test` passed 66 of 66 tests, with no failures or skips. Coverage includes staged versus working copies, partial staging, intent-to-add, deletions, renames, linked worktrees, alternate indexes, SHA-256 repositories, type-only references and JSX.
- Safety checks cover ignored unreadable files, project configuration side effects, Git filters and tracing, unusual filenames, malformed sources, conflicting index entries, changed snapshots, symlinks, submodules and unavailable blobs.
- `node demo.mjs` reported three findings and then zero after the fixture correction. The sample JSON in the [README](../README.md) matched an actual CLI response and validated against the [schema](report.schema.json).
- A temporary copy of the tool staged with `core.autocrlf=true` retained the parser and license bytes. Scanning that copy with `--all` checked 19 sources and 27 relative imports, returned no findings and left the index bytes unchanged. This exercises Git line-ending rules on Linux.
- An isolated offline npm installation exposed the local `stagedimports` command. A missing target, a working-tree copy and a staged copy produced the expected sequence of `missing`, `untracked` and `clean`.

## Independent checks

- Across two additional groups of 33 and 35 command-line scenarios, every exit code matched the expected result. Every JSON response validated against the included schema. The external test harnesses run separately from the 66 built-in tests.
- Run `node scripts/check-mixed.mjs` for a repeatable integration check. It stages 700 importers, then replaces their working copies with drafts containing no imports. Each mode must report 100 instances each of missing, ignored, untracked, case mismatch, staged deletion and intent-to-add. It also verifies 100 clean imports, the original index bytes and its modification time.
- A temporary POSIX pre-commit hook in a disposable repository blocked two incomplete commits. The same commits succeeded when the target was included. One pair used explicit paths, so Git supplied a temporary index.
- A local copy of [HandoffLatch](https://github.com/abdullahozguner/HandoffLatch/tree/106e06932cbb7483c2a41849e438bd3e67b90f85) returned zero findings across 24 sources and 30 imports. Removing `snapshot.mjs` from a separate temporary index left the file on disk. The tool reported the two affected imports in `cli.mjs` and `mcp.mjs`. Restoring the index cleared both findings. The original index remained unchanged.

## Performance smoke test

`node bench.mjs` created a temporary repository with 1,000 small TypeScript modules importing the same staged dependency. Each sample includes starting Node, running the Git subprocesses, checking imports and collecting CLI JSON. Repository setup and validation of the recorded counts are outside the timer.

| Scenario | Files parsed | Imports checked | Findings | Median | Five samples in ms |
| --- | ---: | ---: | ---: | ---: | --- |
| One staged edit | 1 | 1 | 0 | 240 ms | 240, 271, 215, 255, 235 |
| Full index | 1,001 | 1,000 | 0 | 648 ms | 874, 648, 524, 443, 738 |
| Shared dependency removed from the index | 1,000 | 1,000 | 1,000 | 464 ms | 437, 464, 851, 557, 406 |

These wall-clock measurements reflect one shared environment and a small synthetic module shape. Filesystem caches, concurrent work, module complexity and process startup costs vary. Use the script on your own system to estimate local performance.
