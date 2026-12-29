<p align="center">
  <img src="docs/logo.svg" width="76" height="76" alt="">
</p>
<h1 align="center">StagedImports</h1>
<p align="center"><strong>Catch broken relative imports before you commit JavaScript or TypeScript.</strong></p>

<p align="center">
  <a href="https://github.com/abdullahozguner/StagedImports/actions/workflows/ci.yml"><img src="https://github.com/abdullahozguner/StagedImports/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI on main"></a>
  <a href="https://github.com/abdullahozguner/StagedImports/releases/tag/v0.1.2"><img src="https://img.shields.io/badge/release-v0.1.2-2765ce" alt="Release v0.1.2"></a>
  <a href="package.json"><img src="https://img.shields.io/badge/Node.js-22%2B-37465c" alt="Node.js 22 or newer"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-37465c" alt="MIT license"></a>
</p>

<p align="center">
  <a href="#try-it-locally">Try the demo</a> · <a href="#check-your-project">Check your project</a> · <a href="#optional-pre-commit-use">Git hook</a> · <a href="#act-on-a-finding">Fix a finding</a> · <a href="docs/README.md">Reference</a>
</p>

You staged `App.tsx` but forgot `Title.ts`. Your app runs locally. The next checkout breaks. StagedImports checks the **Git staging area** without executing your project or modifying files.

<p align="center">
  <img src="docs/demo.gif" width="680" alt="The demo catches a casing typo, an untracked dependency and an ignored file. Fixing the staging area clears all three findings.">
</p>

## Try it locally

With **Node.js 22+, npm and Git**, run this from a trusted folder. It downloads the tagged source from GitHub to the npm cache and runs the demo without a global install. Use `npx.cmd` in Windows PowerShell if needed.

```sh
npx --ignore-scripts https://github.com/abdullahozguner/StagedImports/archive/refs/tags/v0.1.2.tar.gz --demo
```

Expect **3 findings → 0 findings**. The demo fixes a temporary sample project and removes it when finished.

<details>
<summary>What the demo catches</summary>

| Import | Finding | Fix in the demo |
| --- | --- | --- |
| `./components/Button` | `case-mismatch` | Match the capital C in `Components`. |
| `./Title.js` | `untracked` | Stage the TypeScript implementation, `Title.ts`. |
| `./.env.local.js` | `ignored` | Remove the local-only dependency. Keep secrets out of Git. |

The corrected example ends with two relative imports checked and zero findings.

</details>

<details>
<summary>Run from a source checkout without npm</summary>

```sh
git clone --branch v0.1.2 --depth 1 https://github.com/abdullahozguner/StagedImports.git
cd StagedImports
node demo.mjs
```

After cloning, this example works offline. If you already have the repository, run just the last command from its root.

</details>

### Try it in your repository

From your Git project, **check the next commit** without a global install. The check reads staged code, so a fix you only saved on disk will still be reported.

```sh
npx --ignore-scripts https://github.com/abdullahozguner/StagedImports/archive/refs/tags/v0.1.2.tar.gz
```

## Install

For regular use, install the [tagged release](https://github.com/abdullahozguner/StagedImports/releases/tag/v0.1.2) directly from GitHub. This adds the `stagedimports` command to your global npm tools. On Windows, use `npm.cmd` if PowerShell blocks npm scripts.

```sh
npm install -g --ignore-scripts https://github.com/abdullahozguner/StagedImports/archive/refs/tags/v0.1.2.tar.gz
```

Check the installation with `stagedimports --version` (expected `0.1.2`). To remove it, run `npm uninstall -g stagedimports`. To skip global installation, substitute `node "/path/to/StagedImports/cli.mjs"` for `stagedimports` in the examples below.

## Check your project

Run these from the Git repository you want to check. **Zero files checked?** Run `git diff --cached --name-only` to see what you staged. Use `stagedimports --all` to check every indexed source. A new file must be staged before its own imports can be checked.

| Command | What gets checked |
| --- | --- |
| `stagedimports` | Staged JS/TS edits and existing importers affected by staged removals or renames. |
| `stagedimports --all` | Every supported source in the index, including older problems. Useful in CI. |
| `stagedimports --json` | The default check with a [JSON report](docs/README.md#automation-contract). Combine with `--all` for a full report. |

Exit **0** means clean, **1** means findings, and **2** means the check could not finish or the arguments were invalid.

## Act on a finding

```text
"src/App.tsx":2:23 [untracked] import "./Title.js" -> "src/Title.ts"
  Review the local file and stage it if it belongs in the commit.
```

If `Title.ts` belongs in the change, review it, run `git add src/Title.ts` and check again. For `case-mismatch`, copy the spelling Git tracks. For `ignored`, check whether the dependency belongs in a shared build. Keep local secrets out of Git.

[All seven diagnostics and fixes](docs/README.md#act-on-a-finding) · [JSON schema](docs/report.schema.json)

### Optional pre-commit use

If you already maintain a POSIX shell hook and the command is on its PATH, add this line. StagedImports installs no hooks.

```sh
stagedimports || exit "$?"
```

## What a clean check means

The relative paths resolved against the index. The check covers literal relative imports, re-exports and supported `require()` calls. It skips package names, aliases and computed paths. It does not verify exports, types or your bundler configuration. Keep your build and tests.

- [Resolution rules](docs/README.md#what-resolves) · [Privacy and limits](docs/README.md#read-only-behavior-and-limits) · [Offline installation](docs/README.md#optional-local-npm-command)
- [Verification and benchmarks](docs/verification.md) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md)
- [MIT license](LICENSE) · [Embedded parser and license](vendor/README.md) · [Security](SECURITY.md)

## Feedback

[Report a missed import or false alarm](https://github.com/abdullahozguner/StagedImports/issues/new?template=import-report.md) or [share first-run feedback](https://github.com/abdullahozguner/StagedImports/issues/new?template=feedback.md). Use a small fictional example showing what you staged and what stayed on disk. See [Contributing](CONTRIBUTING.md) and [Security and privacy](SECURITY.md) before sharing details.
