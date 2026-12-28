# Contributing to StagedImports

A short, reproducible example is the most useful contribution. Use a temporary repository and invented file names. Never attach your real Git index, environment files or a private project.

## Reproduce an import problem

1. Show the source file, import string and intended target. A two-file example is ideal.
2. Say which files you staged and what you changed afterward. If a file was ignored, include only the relevant synthetic ignore rule.
3. Run the CLI against that temporary repository. Report the command, expected result, actual [diagnostic code](docs/README.md#act-on-a-finding) and exit code.
4. Include the OS, filesystem case sensitivity if known, Node version and Git version. If this involves resolution, mention the runtime or bundler.

For a possible security problem, see [SECURITY.md](SECURITY.md).

## Make a change

Use Node.js 22 or 24 and a recent Git. No dependency installation is required.

- Add a regression test first. Use the disposable fixture in `support/fixture.mjs` and register cleanup with the test runner.
- Check both staged and full-index behavior. Include a working copy that differs from its staged blob when the distinction matters.
- Keep checks read-only and offline. Never execute code from the scanned project or print its source lines.
- Preserve the [JSON contract](docs/report.schema.json) and exit codes, or document a migration.
- Keep parser updates separate from behavior changes. Follow the [vendor update guide](vendor/README.md).

Run `node verify.mjs` from the repository root. Use `node --test` for detailed failures. For performance changes, include the scenario, number of samples and timings from `node bench.mjs`. Report any platforms you could not test.

## Continuous integration

[GitHub Actions](https://github.com/abdullahozguner/StagedImports/actions/workflows/ci.yml) runs on pushes and pull requests to `main` and on published releases. Each job runs the tests and demo on Ubuntu, Windows or macOS with Node.js 22 or 24, then packs and installs a local archive offline in an empty directory and checks the CLI launcher. On pushes and published releases, the Node.js 24 jobs run the demo via npx and install the GitHub archive into a temporary prefix. Pull requests use the offline package only.

The workflow has read-only repository access. It does not publish packages or use external AI accounts. Report platform-specific skips and investigate new ones. Keep credentials and personal projects out of test fixtures.
