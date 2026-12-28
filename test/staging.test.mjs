import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, readFileSync, renameSync, unlinkSync } from 'node:fs';
import { fixture } from '../support/fixture.mjs';
import { codes, report } from '../support/assertions.mjs';

test('an empty repository and a tracked baseline have distinct staged and full counts', t => {
  const repo = fixture(t);
  assert.equal(report(repo).filesChecked, 0);
  repo.write('entry.js', "import './missing.js';\n");
  repo.stage('entry.js');
  const fresh = report(repo, 1);
  assert.equal(fresh.filesChecked, 1);
  assert.equal(fresh.importsChecked, 1);
  repo.commit();
  assert.equal(report(repo).filesChecked, 0);
  assert.deepEqual(codes(report(repo, 1, ['--all'])), ['missing']);
});

test('the staged source wins even after local edits, and an index-only target still resolves', t => {
  const repo = fixture(t);
  repo.write('entry.js', "import './pending.js';");
  repo.stage('entry.js');
  repo.write('entry.js', "import './local-only.js';");
  repo.write('pending.js', 'export default 1;');
  let result = report(repo, 1);
  assert.deepEqual(codes(result), ['untracked']);
  assert.equal(result.findings[0].specifier, './pending.js');
  repo.stage('pending.js');
  unlinkSync(repo.path('pending.js'));
  const index = readFileSync(repo.path('.git/index'));
  result = report(repo);
  assert.equal(result.importsChecked, 1);
  assert.equal(result.filesChecked, 2);
  assert.deepEqual(readFileSync(repo.path('.git/index')), index);
  assert.equal(readFileSync(repo.path('entry.js'), 'utf8'), "import './local-only.js';");
});

test('staged contents stay authoritative when a working copy is invalid or missing', t => {
  const repo = fixture(t);
  repo.write('app.ts', "import { value } from './data.js';");
  repo.write('data.ts', 'export const value = 3;');
  repo.stage('app.ts', 'data.ts');
  repo.commit();
  repo.write('app.ts', "import { value } from './data.js'; export { value };");
  repo.stage('app.ts');
  repo.write('app.ts', 'export ?');
  unlinkSync(repo.path('data.ts'));
  assert.equal(report(repo).filesChecked, 1);
  unlinkSync(repo.path('app.ts'));
  assert.equal(report(repo, 0, ['--all']).filesChecked, 2);
});

test('current local Git ignore rules distinguish ignored files from absent and untracked files', t => {
  const repo = fixture(t);
  repo.write('entry.js', [
    "import './local.js';",
    "import './ignored.js';",
    "import './absent.js';",
    "import './nested/value';",
    "import './kept.js';",
  ].join('\n'));
  repo.write('local.js');
  repo.write('ignored.js', 'private ignored contents');
  repo.write('nested/.gitignore', '*.ts\n');
  repo.write('nested/value.ts');
  repo.write('kept.js');
  repo.write('.gitignore', 'absent.js\n');
  repo.stage('entry.js', 'kept.js', '.gitignore');
  repo.write('.gitignore', 'ignored.js\nabsent.js\nkept.js\n');
  const result = report(repo, 1);
  assert.deepEqual(codes(result), ['untracked', 'ignored', 'missing', 'ignored']);
  assert.equal(result.findings[3].path, 'nested/value.ts');
  assert.equal(result.importsChecked, 5);
  assert.doesNotMatch(JSON.stringify(result), /private ignored contents/);
});

test('index case covers directories and file names even with Git ignorecase enabled', t => {
  const repo = fixture(t);
  repo.write('src/index.tsx', [
    "import './views/Home';",
    "export * from './Views/home';",
    "import './Views/Home';",
    "import './Views/LOcal';",
  ].join('\n'));
  repo.write('src/Views/Home.tsx', 'export const Home = () => <main />;');
  repo.write('src/Views/local.js');
  repo.stage('src/Views/Home.tsx', 'src/index.tsx');
  repo.git(['config', '--local', 'core.ignorecase', 'true']);
  const result = report(repo, 1, [], { cwd: repo.path('src/Views') });
  assert.deepEqual(codes(result), ['case-mismatch', 'case-mismatch', 'untracked']);
  assert.equal(result.findings[0].path, 'src/Views/Home.tsx');
  assert.equal(result.findings[1].path, 'src/Views/Home.tsx');
  assert.equal(result.findings[2].caseMismatch, true);
  assert.equal(result.findings[2].path, 'src/Views/local.js');
});

test('deleting a dependency checks old importers without resurfacing unrelated missing imports', t => {
  const repo = fixture(t);
  repo.write('src/app.js', "import './old';\nimport './already-broken.js';");
  repo.write('src/old/index.ts');
  repo.write('unrelated.js', "import './another-missing';");
  repo.stage('src', 'unrelated.js');
  repo.commit();
  repo.git(['rm', '--quiet', '--cached', '--', 'src/old/index.ts']);
  const result = report(repo, 1);
  assert.deepEqual(codes(result), ['staged-deletion']);
  assert.equal(result.findings[0].path, 'src/old/index.ts');
  assert.equal(result.filesChecked, 2);
  assert.equal(result.importsChecked, 1);
  assert.deepEqual(codes(report(repo, 1, ['--all'])), ['staged-deletion', 'missing', 'missing']);
  repo.write('src/old.ts', 'export {};');
  repo.stage('src/old.ts');
  assert.equal(report(repo).importsChecked, 1);
});

test('renames are treated as remove plus add and the staged fix clears the finding', t => {
  const repo = fixture(t);
  repo.write('entry.js', "export { value } from './before.js';");
  repo.write('before.js', 'export const value = 42;');
  repo.stage('entry.js', 'before.js');
  repo.commit();
  repo.git(['mv', '--', 'before.js', 'after.js']);
  repo.write('entry.js', "export { value } from './after.js';");
  const result = report(repo, 1);
  assert.deepEqual(codes(result), ['staged-deletion']);
  assert.equal(result.findings[0].kind, 'export');
  repo.stage('entry.js');
  assert.equal(report(repo).importsChecked, 1);
});

test('case-only renames expose stale imports in otherwise unchanged sources', t => {
  const repo = fixture(t);
  repo.write('entry.js', "import './icon';");
  repo.write('icon.js');
  repo.stage('entry.js', 'icon.js');
  repo.commit();
  repo.git(['mv', 'icon.js', 'intermediate.js']);
  repo.git(['mv', 'intermediate.js', 'Icon.js']);
  const result = report(repo, 1);
  assert.deepEqual(codes(result), ['case-mismatch']);
  assert.equal(result.findings[0].path, 'Icon.js');
});

test('intent-to-add is distinct from a genuinely staged empty blob', t => {
  const repo = fixture(t);
  repo.write('entry.js', "import './empty.js'; import './intent.js';");
  repo.write('empty.js');
  repo.write('intent.js', 'export {};');
  repo.stage('entry.js', 'empty.js');
  repo.git(['add', '--intent-to-add', '--', 'intent.js']);
  const result = report(repo, 1, ['--all']);
  assert.deepEqual(codes(result), ['intent-to-add']);
  assert.equal(result.findings[0].path, 'intent.js');
  assert.equal(result.filesChecked, 2);
  repo.stage('intent.js');
  assert.equal(report(repo).filesChecked, 3);
});

test('an alternate relative Git index from a subdirectory is respected and unchanged', t => {
  const repo = fixture(t);
  repo.write('src/test.js', "import './forgotten';");
  repo.stage('src/test.js');
  const alternate = repo.path('.git/alternate');
  copyFileSync(repo.path('.git/index'), alternate);
  repo.write('src/forgotten.js');
  repo.stage('src/forgotten.js');
  assert.equal(report(repo).filesChecked, 2);
  const before = readFileSync(alternate);
  const result = report(repo, 1, [], {
    cwd: repo.path('src'),
    env: { GIT_INDEX_FILE: '../.git/alternate' },
  });
  assert.deepEqual(codes(result), ['untracked']);
  assert.deepEqual(readFileSync(alternate), before);
});

test('no source edits means no baseline scan, while --all checks every supported source', t => {
  const repo = fixture(t);
  repo.write('bad.js', 'export {');
  repo.write('legacy.js', "import './missing';");
  repo.stage('bad.js', 'legacy.js');
  repo.commit();
  repo.write('only.md', 'Updated notes');
  repo.write('new.js', "import './legacy.js';");
  repo.stage('only.md', 'new.js');
  assert.equal(report(repo).filesChecked, 1);
  assert.equal(report(repo, 2, ['--all']).error.code, 'parse-error');
  renameSync(repo.path('bad.js'), repo.path('bad.txt'));
  repo.git(['add', '-A', '--', 'bad.js', 'bad.txt']);
  assert.equal(report(repo).importsChecked, 1);
});

test('TS declaration files satisfy explicit type-only imports, never implicit runtime imports', t => {
  const repo = fixture(t);
  repo.write('entry.ts', [
    'import type { A } from "./types";',
    'export type { B } from "./types.js";',
    'import { type C } from "./types";',
    'type X = import("./types").X;',
    'import "./types";',
    'import "./types.js";',
  ].join('\n'));
  repo.write('types.d.ts', 'export type A = number; export type B = string; export type C = A; export type X = B;');
  repo.stage('entry.ts', 'types.d.ts');
  const result = report(repo, 1);
  assert.equal(result.importsChecked, 6);
  assert.deepEqual(codes(result), ['missing', 'missing']);
  assert.deepEqual(result.findings.map(item => item.line), [5, 6]);
});

test('mixed TS/JS, directory indexes, explicit assets, literal require and dynamic import resolve in the index', t => {
  const repo = fixture(t);
  repo.write('src/app.mts', [
    'import "./data.json" with {type:"json"};',
    'import "./screen.js";',
    'import "./lib/";',
    'export * from "./module.mjs";',
    'const a = import("./lazy.cjs");',
    'const b = require("./legacy");',
    'import "./styles.css?inline";',
    'import "./a%20file.js#section";',
    'import "pkg";',
    'import "@alias/file";',
  ].join('\n'));
  for (const file of ['data.json', 'screen.tsx', 'lib/index.jsx', 'module.mts', 'lazy.cts', 'legacy.js',
    'styles.css', 'a file.js']) repo.write('src/' + file);
  repo.stage('src');
  assert.equal(report(repo).importsChecked, 8);
});

test('SHA-256 object formats are supported', t => {
  const repo = fixture(t, '--object-format=sha256');
  repo.write('app.js', "import './untracked.ts';");
  repo.write('untracked.ts', 'export {};');
  repo.stage('app.js');
  assert.deepEqual(codes(report(repo, 1)), ['untracked']);
  repo.stage('untracked.ts');
  assert.equal(report(repo).filesChecked, 2);
});

test('ordinary imports in declaration files resolve declaration-only neighbors', t => {
  const repo = fixture(t);
  repo.write('entry.d.ts', 'import { Value } from "./types"; export declare const x: Value;');
  repo.write('types.d.ts', 'export type Value = number;');
  repo.stage('entry.d.ts', 'types.d.ts');
  assert.equal(report(repo).importsChecked, 1);
});

test('a UTF-8 signature and a shebang can precede a CommonJS import', t => {
  const repo = fixture(t);
  repo.write('run.cjs', '\ufeff#!/usr/bin/env node\nrequire("./absent.cjs");');
  repo.stage('run.cjs');
  const result = report(repo, 1);
  assert.deepEqual(codes(result), ['missing']);
  assert.equal(result.findings[0].line, 2);
});

test('conditional literal imports are checked without evaluating their conditions', t => {
  const repo = fixture(t);
  repo.write('entry.js', 'if (false) require("./optional.js"); if (flag) import("./lazy.js");');
  repo.stage('entry.js');
  const result = report(repo, 1);
  assert.deepEqual(result.findings.map(item => item.kind), ['require', 'dynamic-import']);
});

test('a linked worktree checks its own index, independently of the primary checkout', t => {
  const repo = fixture(t);
  repo.write('entry.js', 'export {};');
  repo.stage('entry.js');
  repo.commit();
  const other = repo.path('other-tree');
  repo.git(['worktree', 'add', '--quiet', '--detach', '--', other]);
  repo.write('other-tree/entry.js', 'import "./missing.js";');
  repo.git(['add', '--', 'entry.js'], { cwd: other });
  assert.deepEqual(codes(report(repo, 1, [], { cwd: other })), ['missing']);
  assert.equal(report(repo).filesChecked, 0);
});
