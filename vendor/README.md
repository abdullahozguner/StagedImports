# Embedded parser

StagedImports uses [@babel/parser 7.29.7](https://github.com/babel/babel/tree/v7.29.7/packages/babel-parser) under its [MIT license](babel-parser.LICENSE). This directory contains only the standalone CommonJS parser and its notice. The CLI does not load Babel Core, Playwright, plugins from the project or user configuration.

## Provenance

The input was the installed `playwright@1.62.1` package. Its `lib/transform/babelBundle.js.LICENSE` identifies the bundled module as `@babel/parser@7.29.7`. The embedded file is the bundled module body, so the hash differs from the source distributed directly by Babel.

| Artifact | SHA-256 |
| --- | --- |
| Input `lib/transform/babelBundle.js` | `01511e45db7646e2a12890de8d7866caa0754c8799db6407a6345236f4bed0c4` |
| Input `lib/transform/babelBundle.js.LICENSE` | `6e396aded640f0bd2671d57442575ce8172aa1371b2dece6c5d4048f2f38f34c` |
| Parser body before the standalone wrapper | `be02b33525732903dc3736632bda6518b458103473fbfc77b79a30d3f33d74c5` |
| `babel-parser.cjs` | `c34ca091f1e241dd1c54edbf88d99e9d2c406d1389eeea01bece078b5324c3a2` |
| `babel-parser.LICENSE` | `2e97627cb278aa7556fb9e8817368302301a595b6c7582512b8d74c57b773652` |

To reproduce this copy from that exact bundle, take the bytes immediately after the line `  "node_modules/@babel/parser/lib/index.js"(exports2) {` through the semicolon in `    exports2.tokTypes = tokTypes;`. Preserve every space and internal LF. Prefix these three lines, each ending with LF, then append one LF after the extracted body.

```js
// @babel/parser 7.29.7 (MIT). See babel-parser.LICENSE and README.md.
"use strict";
const exports2 = exports;
```

The alias supplies the export object used by the bundle wrapper. The notice is the full license text between the separator lines in the `@babel/parser@7.29.7` section of the input notices, including its final LF. No parser behavior was patched.

## Updating

1. Obtain an audited, pinned version of the standalone parser from a trusted distribution. Verify its provenance and confirm that it runs without external imports, project configuration or runtime installation.
2. Copy the complete parser implementation and its corresponding license together. Record the new version, source, extraction steps, wrapper changes and hashes here.
3. Review changed syntax defaults, plugin names, import AST nodes, locations and diagnostics. Update the integrity checks in `test/vendor.test.mjs` after reviewing the diff.
4. Run `node --test`, `node demo.mjs` and `node bench.mjs` with the intended Node and Git versions. Recheck TypeScript, JSX, shadowed calls and invalid input before accepting the update.

The integrity checks catch accidental changes. A copy accompanied by its own hashes still needs independent source review.
