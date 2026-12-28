# Verification

## 0.1.1

[Automated checks](https://github.com/abdullahozguner/StagedImports/actions/runs/52347738768) cover the packaged demo and empty-selection hints in addition to the checks below. Use `node verify.mjs --json` in the source checkout to reproduce the current suite, demo and mixed check. See the job logs for platform-specific pass and skip counts.

## 0.1.0 baseline

We tested StagedImports 0.1.0 at [f81715c](https://github.com/abdullahozguner/StagedImports/commit/f81715c249523ffbbdea28c51eef5131a754b5dd) on 28 December 2026. Run `node verify.mjs` from the tool directory to repeat the tests, demo and mixed import check with your current Node version. Use `--json` for a machine-readable summary.

| Platform | Node.js | Git | Passed | Failed | Skipped | Demo | Mixed check |
| --- | --- | --- | ---: | ---: | ---: | --- | --- |
| Linux x64 | 24.24.0 | 2.56.1 | 66 | 0 | 0 | Pass | Pass |
| Windows x64 | 22.16.0 | 2.55.0.windows.3 | 60 | 0 | 6 | Pass | Pass |
| Windows x64 | 24.22.1 | 2.55.0.windows.3 | 60 | 0 | 6 | Pass | Pass |

Both Windows runs used a fresh native checkout and returned exit code 0. The six [POSIX-only tests](../test/safety.test.mjs) cover unusual file names and encodings, Git helper programs, permissions and symbolic links. These tests ran on Linux. Repeating the Windows checks separately produced the same results. The checkout and its Git index remained unchanged. The original verification did not cover native macOS or Linux with Node.js 22. See the [current CI runs](https://github.com/abdullahozguner/StagedImports/actions/workflows/ci.yml) for the latest platform matrix.

## Functional checks

- The suite covers staged versus working copies, partial staging, intent-to-add, deletions, renames, linked worktrees, alternate indexes, SHA-256 repositories, type-only references and JSX.
- Safety checks cover ignored unreadable files, project configuration side effects, Git filters and tracing, unusual filenames, malformed sources, conflicting index entries, changed snapshots, symlinks, submodules and unavailable blobs.
- `node demo.mjs` reported three findings and then zero after the fixture correction. The sample JSON in the [CLI reference](README.md#automation-contract) matched an actual CLI response and validated against the [schema](report.schema.json).
- A temporary copy of the tool staged with `core.autocrlf=true` retained the parser and license bytes. Scanning that copy with `--all` checked 19 sources and 27 relative imports, returned no findings and left the index bytes unchanged. This exercises Git line-ending rules on Linux.
- An isolated offline npm installation exposed the local `stagedimports` command. A missing target, a working-tree copy and a staged copy produced the expected sequence of `missing`, `untracked` and `clean`.

## Independent checks

- Across two additional groups of 33 and 35 command-line scenarios, every exit code matched the expected result. Every JSON response validated against the included schema. The external test harnesses run separately from the 66 built-in tests.
- Run `node scripts/check-mixed.mjs` for a repeatable integration check. It stages 700 importers, then replaces their working copies with drafts containing no imports. Each mode must report 100 instances each of missing, ignored, untracked, case mismatch, staged deletion and intent-to-add. It also verifies 100 clean imports, the original index bytes and its modification time.
- A temporary POSIX pre-commit hook in a disposable repository blocked two incomplete commits. The same commits succeeded when the target was included. One pair used explicit paths, so Git supplied a temporary index.
- A local copy of [HandoffLatch](https://github.com/abdullahozguner/HandoffLatch/tree/106e06932cbb7483c2a41849e438bd3e67b90f85) returned zero findings across 24 sources and 30 imports. Removing `snapshot.mjs` from a separate temporary index left the file on disk. The tool reported the two affected imports in `cli.mjs` and `mcp.mjs`. Restoring the index cleared both findings. The original index remained unchanged.

## Linux performance smoke test

`node bench.mjs` created a temporary repository with 1,000 small TypeScript modules importing the same staged dependency. Each sample includes starting Node, running the Git subprocesses, checking imports and collecting CLI JSON. Repository setup and validation of the recorded counts are outside the timer.

| Scenario | Files parsed | Imports checked | Findings | Median | Five samples in ms |
| --- | ---: | ---: | ---: | ---: | --- |
| One staged edit | 1 | 1 | 0 | 240 ms | 240, 271, 215, 255, 235 |
| Full index | 1,001 | 1,000 | 0 | 648 ms | 874, 648, 524, 443, 738 |
| Shared dependency removed from the index | 1,000 | 1,000 | 1,000 | 464 ms | 437, 464, 851, 557, 406 |

These wall-clock measurements reflect one shared environment and a small synthetic module shape. Filesystem caches, concurrent work, module complexity and process startup costs vary. Use the script on your own system to estimate local performance.
