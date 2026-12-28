# StagedImports

**Catch broken relative imports before you commit JavaScript or TypeScript.**

Your app runs because `Title.ts` exists on your laptop. You staged the component that imports it and forgot to stage `Title.ts`. StagedImports checks the files in Git’s staging area, so it can catch the missing dependency while the app still works locally.

[Run the demo](#try-it-locally) · [Check a project](#check-your-project) · [Use a Git hook](#optional-pre-commit-use) · [Read the JSON schema](docs/report.schema.json)

![The demo finds the wrong directory case, an untracked TypeScript dependency and an ignored local file. After fixing the staged app, it reports zero findings.](docs/demo.gif)

## Try it locally

With Node.js 22+ and Git on your PATH, run the following from a directory outside your projects. The demo needs no package installation. Once you have the source, it runs offline.

```sh
git clone https://github.com/abdullahozguner/StagedImports.git
cd StagedImports
node demo.mjs
```

Already have the source? Run `node demo.mjs` in the directory containing `cli.mjs`. The demo creates a temporary repository, shows three findings, fixes its own sample and removes the repository.

<details>
<summary>What the demo catches</summary>

| Import | Finding | Fix in the demo |
| --- | --- | --- |
| `./components/Button` | `case-mismatch` | Match the capital C in `Components`. |
| `./Title.js` | `untracked` | Stage the TypeScript implementation, `Title.ts`. |
| `./.env.local.js` | `ignored` | Remove the local-only dependency. Keep secrets out of Git. |

The corrected example ends with two relative imports checked and zero findings.

</details>

## Check your project

Run the CLI from the project you want to check. Replace the path below with the path to your copy of StagedImports. The check leaves the index and working files untouched.

```sh
node "/path/to/StagedImports/cli.mjs"
node "/path/to/StagedImports/cli.mjs" --all
node "/path/to/StagedImports/cli.mjs" --json
```

A PowerShell invocation looks like this.

```powershell
node 'C:\Tools\StagedImports\cli.mjs' --all --json
$LASTEXITCODE
```

The current directory selects the repository. Running inside a subdirectory still checks the entire index. The CLI respects an alternate `GIT_INDEX_FILE`, including the temporary index Git may supply during a commit.

### Optional local npm command

To build an offline archive from a Git checkout, run this in the StagedImports directory. The archive is written to the current directory. GitHub’s automatic source ZIP contains the source needed to build it.

```sh
npm pack --offline --ignore-scripts
```

If you already have a release archive with a `.tgz` file, you can use that file directly. Run the next command inside the project where you want the executable. This opt-in installation changes the project’s development dependencies and can update its lockfile.

```sh
npm install --save-dev --offline --ignore-scripts --no-audit --no-fund "/path/to/StagedImports/stagedimports-0.1.0.tgz"
```

Use `stagedimports` inside an npm script or invoke `./node_modules/.bin/stagedimports` directly. In PowerShell the local launcher is `.\node_modules\.bin\stagedimports.cmd`. The npm archive has no external package dependencies. Offline installation in an existing project requires its other dependencies to be available locally. For a team, use a shared, project-relative archive path if you intend to commit the dependency.

## Choose the check

| Command | Scope |
| --- | --- |
| `node cli.mjs` | Check all relative references in staged additions and edits. Also check older importers affected by a staged removal, rename or file type change. |
| `node cli.mjs --all` | Check every supported source in the index, including existing problems. Use this for a baseline or a freshly checked-out CI job. |
| `node cli.mjs --json` | Send one machine-readable report to standard output. Combine with `--all` in either order. |
| `node cli.mjs --help` or `--version` | Show usage or print the version without opening a repository. |

A staged removal triggers a scan of the remaining indexed sources. For unchanged importers, only references whose candidate paths include a removed path count in the default mode. This catches a deleted dependency without reporting every old missing import. A parse error in a source needed for this scan still stops the check. A clean baseline with no staged changes can report zero files checked.

### Optional pre-commit use

The tool installs no hooks. If you already maintain a POSIX shell pre-commit hook, this line can run the check before the rest of your checks. Replace the example path with the location of your reviewed copy.

```sh
node "/path/to/StagedImports/cli.mjs" || exit "$?"
```

For manual use, run that same Node command after staging and before committing. The hook example only runs a check. It never stages a file or amends a commit.

## Act on a finding

```text
"src/App.tsx":1:24 [case-mismatch] import "./components/Button" -> "src/Components/Button.tsx"
  Match the exact spelling of the Git path, including directories.
```

Locations are one-based. The column points to the opening quote or backtick of the import literal, counted in UTF-16 code units. Paths use repository-relative forward slashes.

| Code | What to review |
| --- | --- |
| `untracked` | A matching local file is absent from the index. Review it before staging. |
| `ignored` | A local file is excluded by the current Git ignore rules. Check whether the import belongs in a shared build. Keep local secrets out of Git. |
| `missing` | No indexed or local candidate was found. Check the path, extension and any generation step. |
| `case-mismatch` | An indexed file matches after Unicode normalization and lowercasing. Copy its exact spelling, including directories. |
| `intent-to-add` | `git add -N` recorded a placeholder. Stage the intended contents or change the import. |
| `staged-deletion` | The old dependency leaves the index. Update the importer or restore the staged path. |
| `outside-repository` | The reference escapes the repository. StagedImports does not inspect the external path. |

An exact indexed candidate takes precedence over any case-insensitive match. A tracked file still resolves if it is missing locally. A case-only rename can produce `case-mismatch`. A staged deletion takes precedence over a leftover worktree copy. A local-only file with different spelling carries an extra `caseMismatch: true` in JSON.

## Automation contract

| Exit | JSON status | Meaning |
| --- | --- | --- |
| `0` | `clean` | The requested check completed with no findings. Help and version also exit successfully. |
| `1` | `findings` | The check completed and found at least one problem. |
| `2` | `error` | Invalid arguments or an incomplete check. Treat this as a failed check. |

Text findings and summaries go to stdout. Text errors go to stderr. With `--json`, reports and errors go to stdout as one JSON line. The [version 1 JSON Schema](docs/report.schema.json) describes all three outcomes.

```json
{
  "schemaVersion": 1,
  "version": "0.1.0",
  "mode": "staged",
  "status": "findings",
  "filesChecked": 1,
  "importsChecked": 1,
  "findings": [
    {
      "code": "untracked",
      "file": "entry.js",
      "line": 1,
      "column": 8,
      "kind": "import",
      "specifier": "./helper.js",
      "path": "helper.js",
      "hint": "Review the local file and stage it if it belongs in the commit."
    }
  ]
}
```

Use `schemaVersion`, `status` and diagnostic `code` for branching. Message wording may change. `filesChecked` counts parsed sources. `importsChecked` counts in-scope literal relative references, including repeated uses. For a missing file, `path` shows the first candidate. An external path has `path: null`. An error report contains an `error` object and empty `findings`, with no completion counts.

## What resolves

- Sources include `.js`, `.jsx`, `.mjs`, `.cjs`, `.ts`, `.tsx`, `.mts` and `.cts`. [The embedded Babel parser](vendor/README.md) handles ESM imports, re-exports, TypeScript type references, import-equals, literal `import()` and direct unshadowed `require()` calls. A template literal without substitutions counts as a literal.
- Only `./`, `../`, `.` and `..` references are checked. Conditional code is scanned even in an unreachable branch. Computed paths, aliases, package names, absolute URLs, `require.resolve` and variable data flow are outside the check. Ordinary lexical shadowing of `require` is recognized.
- Resolution prefers an exact file, subject to the declaration-file rule below. For extensionless paths or names with an unrecognized suffix, it also tries the source extensions above, `.json` and `.node`. Directory candidates use `index` with those extensions. A trailing slash requests a directory.
- TypeScript importers can map `.js` to `.ts` or `.tsx`, `.jsx` to `.tsx`, `.mjs` to `.mts` and `.cjs` to `.cts`. Explicit type-only references and imports in declaration files also consider `.d.ts`, `.d.mts` and `.d.cts`. Runtime lookup skips declaration files, even for stems such as `./item.d` or `./item.d.js`. A direct runtime reference to a declaration file stops the check with `unsupported-path` and exit 2.
- Query and fragment suffixes are omitted from lookup and reporting. ESM-style paths decode URL escapes once, after removing suffixes. For example, `./logo%23small.svg` points to `logo#small.svg`. Encoded separators, invalid escapes and backslashes are unsupported. Each component is checked before resolving `..`. Use forward slashes on Windows and avoid device names, illegal characters and trailing spaces or dots.

**A clean report checks file presence only.** The extension and directory rules resemble common bundlers. Strict Node ESM can reject an extensionless path or directory import that passes here. The CLI does not resolve package entry points, compile TypeScript, inspect exported names, load aliases or model individual bundler settings. Keep your build, type checks and tests.

## Read-only behavior and limits

The CLI compares NUL-delimited Git paths and reads raw staged blobs by object ID in batches. It checks the index and staged changes again before reporting. It uses Git without a shell, optional index locks, replacement objects, filesystem monitor helpers, external diffs or text conversion. Git transport and lazy fetching are disabled for the scan. There is no telemetry, network service, package installation, Git configuration change or automatic fix.

For an unresolved target, the CLI inspects local directory names and file metadata. It uses `git check-ignore` with the current working tree's ignore rules, which can differ from the staged rules. It does not open the local dependency for its contents. Git still reads its own repository, configuration and ignore metadata. Project source, Babel config and build scripts are never executed. Reports omit source lines, raw parser exceptions and Git stderr. They include filenames and relative import paths, which can themselves be sensitive.

For exact matches, Git must have the referenced object locally. The scanner checks object metadata for assets and unchanged dependencies without reading their contents. If you set `GIT_INDEX_FILE`, it must point to an existing index. An empty repository with no explicit index remains supported.

The CLI stops with exit `2` for an unmerged index, ambiguous case or Unicode-normalization collisions anywhere in the index, an unavailable object, unsupported source syntax, or a selected source or lookup crossing a symlink or submodule. Git paths and source must be UTF-8. Sources with NUL bytes or over 8 MiB are rejected. Each Git process has a 60-second timeout and a 128 MiB output cap. Use a trusted local Node and Git installation and a stable checkout. No lock is held during a scan.

## Verify this copy

Run this from the extracted directory on Linux, macOS or Windows. It runs the suite, demo and mixed check with your current Node version in temporary repositories. It prints the runtime versions, pass count and skips. Add `--json` for one machine-readable summary.

```sh
node verify.mjs
```

To run the checks separately or time a synthetic project, use the following commands.

```sh
node --test
node scripts/check-mixed.mjs
node bench.mjs
```

All three commands work in disposable local repositories. The optional mixed test checks 700 staged imports after removing every reference from the working files. Both scan modes must identify all 600 expected problems and leave the 100 valid references alone.

The benchmark creates 1,000 small TypeScript importers plus one shared dependency. It times five fresh CLI processes per scenario, checks the counts and prints JSON with raw samples and medians. `node bench.mjs 200 3` runs a smaller fixture. See [verification notes](docs/verification.md) for measured results, scope and platform limitations.

## License and distribution

StagedImports uses the [MIT license](LICENSE). The manifest keeps public npm publishing disabled. The [embedded parser](vendor/README.md) includes its [own MIT notice](vendor/babel-parser.LICENSE). See the [changelog](CHANGELOG.md) for release details.


## Feedback

Did a check miss a broken import or flag one that works? A tiny example showing what you staged and what stayed on disk is especially useful. See [Contributing](CONTRIBUTING.md) and [Security and privacy](SECURITY.md) before sharing details.
