import { test } from 'node:test';
import assert from 'node:assert/strict';
import { imports } from '../lib/imports.mjs';
import { candidates, indexLookup } from '../lib/resolve.mjs';
import { fixture } from '../support/fixture.mjs';
import { codes, report } from '../support/assertions.mjs';

const specifiers = source => imports(source, 'entry.ts').map(ref => ref.specifier);
const unsupported = error => error.diagnostic?.code === 'unsupported-path';
const lookup = names => indexLookup(new Map(names.map(name => [name, { mode: '100644' }])));

test('function-body var bindings do not hide imports in parameter initializers or closures', () => {
  const source = [
    'function load(x = require("./default")) { var require = stub; require("./stub"); }',
    'const f = (cb = () => require("./closure")) => { if (ok) { var require = mock; } }',
    'class Service { fetch({ x = require("./destructured") } = {}) { var require = stub; } }',
    'function body(x = require("./visible")) { const require = mock; require("./hidden"); }',
    'function local(require, x = require("./shadowed")) { require("./also-shadowed"); }',
    'function inherited(require) { return (dep = require("./outer-shadow")) => dep; }',
    'require("./top");',
  ].join('\n');
  assert.deepEqual(specifiers(source), ['./default', './closure', './destructured', './visible', './top']);
});

test('computed keys and switch discriminants use the surrounding lexical environment', () => {
  assert.deepEqual(specifiers([
    'const obj = { [require("./method-key")](require) { require("./inside"); } };',
    'class Example { [require("./class-key")](require) { require("./inside"); } }',
    'switch (require("./switch")) { case 0: let require = stub; require("./inside"); }',
    'function masked(require) { return { [require("./masked")](x) { return x; } }; }',
  ].join('\n')), ['./method-key', './class-key', './switch']);
});

test('type-only and ambient TypeScript declarations do not create runtime require bindings', () => {
  assert.deepEqual(specifiers('declare const require: NodeRequire; require("./live");'), ['./live']);
  assert.deepEqual(specifiers('import type require = require("./alias"); require("./live");'), ['./alias', './live']);
  assert.deepEqual(specifiers('import require = require("./alias"); require("./mock");'), ['./alias']);
  assert.deepEqual(specifiers('const { load: require = mock } = api; require("./mock");'), []);
  assert.deepEqual(specifiers('const { require: other } = api; require("./live");'), ['./live']);
});

test('declaration files cannot satisfy implicit runtime candidates with a .d stem', t => {
  const repo = fixture(t);
  repo.write('app.ts', [
    'import "./item.d";',
    'import "./item.d.js";',
    'import "./lib.d.mjs";',
    'import "./legacy.d.cjs";',
    'import type { T } from "./item.d.js";',
    'export type { T } from "./lib.d.mts";',
    'type Q = import("./legacy.d.cts").T;',
  ].join('\n'));
  for (const file of ['item.d.ts', 'lib.d.mts', 'legacy.d.cts']) repo.write(file, 'export type T = string;');
  repo.stage('.');
  const result = report(repo, 1);
  assert.deepEqual(codes(result), ['missing', 'missing', 'missing', 'missing']);
  assert.deepEqual(result.findings.map(item => item.line), [1, 2, 3, 4]);
  assert.equal(result.importsChecked, 7);
});

test('explicit runtime references to declarations fail closed while type references remain valid', () => {
  for (const suffix of ['.d.ts', '.d.mts', '.d.cts', '.D.TS']) {
    const specifier = './thing' + suffix;
    assert.throws(() => candidates('src/a.ts', { specifier, line: 3, column: 9 }), error =>
      unsupported(error) && error.diagnostic.line === 3 && error.diagnostic.column === 9);
    assert.equal(candidates('src/a.ts', { specifier, types: true })[0], 'src/thing' + suffix);
  }
  assert.ok(candidates('a.ts', { specifier: './real.d.ts/' }).includes('real.d.ts/index.js'));
  assert.ok(candidates('a.ts', { specifier: './actual.d.js' }).includes('actual.d.tsx'));
});

test('a runtime declaration import returns the versioned path error, without the query suffix', t => {
  const repo = fixture(t);
  repo.write('app.js', 'import "./only.d.ts?PRIVATE_QUERY";');
  repo.write('only.d.ts', 'export type T = string;');
  repo.stage('.');
  const result = report(repo, 2);
  assert.equal(result.error.code, 'unsupported-path');
  assert.equal(result.error.file, 'app.js');
  assert.equal(result.error.line, 1);
  assert.equal(result.error.column, 8);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_QUERY/);
});

test('URL punctuation is decoded once, after removing actual queries and fragments', () => {
  const source = [
    'import "./named%3Fquery%23fragment%25.js?private=data#extra";',
    'export * from "./folder%252Ffile.js#private";',
    'import("./\\u0025E2%9C%93%23.js");',
    'require("./literal%23%25.js");',
    'import Lib = require("./literal%3F.js");',
  ].join('\n');
  const refs = imports(source, 'index.ts');
  assert.deepEqual(refs.map(ref => candidates('index.ts', ref, 'linux')[0]), [
    'named?query#fragment%.js', 'folder%2Ffile.js', '✓#.js', 'literal%23%25.js', 'literal%3F.js',
  ]);
  assert.doesNotMatch(JSON.stringify(refs), /private|extra/);
});

test('Git resolves percent-escaped indexed names and reports the encoded spelling for local files', t => {
  const repo = fixture(t);
  repo.write('entry.mjs', [
    'import "./a%23b%25.js?private=data";',
    'import("./literal%252Ffile.js#private");',
    'export * from "./a%23local.js?private=data";',
  ].join('\n'));
  repo.write('a#b%.js');
  repo.write('literal%2Ffile.js');
  repo.write('a#local.js');
  repo.stage('entry.mjs', 'a#b%.js', 'literal%2Ffile.js');
  const result = report(repo, 1);
  assert.deepEqual(codes(result), ['untracked']);
  assert.equal(result.findings[0].specifier, './a%23local.js');
  assert.equal(result.findings[0].path, 'a#local.js');
  assert.doesNotMatch(JSON.stringify(result), /private/);
});

test('malformed segments stay unsupported even when a later parent segment cancels them', () => {
  for (const specifier of ['./bad\\path/../ok', './bad%00/../ok', './bad\u0000/../ok', './\ud800/../ok',
    './bad%2F/../ok', './bad%5C/../ok', './bad%/../ok', './.git/../ok']) {
    assert.throws(() => candidates('entry.js', { specifier }), unsupported, specifier);
  }
});

test('Windows device names, illegal characters and trailing punctuation remain legal POSIX spellings', () => {
  for (const part of ['CON.js', 'aux', 'COM1.ts', 'lPt9', 'nul.txt', 'folder.', 'name ',
    'a:b.js', 'a%3Fb.js', 'a*b.js', 'a|b.js', 'a<b.js', 'a>b.js', 'a"b.js', 'tab\tname.js']) {
    const specifier = './' + part;
    assert.throws(() => candidates('entry.js', { specifier }, 'win32'), unsupported, specifier);
    assert.equal(candidates('entry.js', { specifier }, 'linux')[0], decodeURIComponent(part));
  }
  for (const specifier of ['../src/main.js', './COM10.ts', './constructor.js', './auxiliary', './a%23b%25.js']) {
    assert.doesNotThrow(() => candidates('src/entry.js', { specifier }, 'win32'));
  }
});

test('directory-only imports never fall back to a same-named sibling file', () => {
  const index = lookup(['dir.js', 'index.ts', 'src/index.js']);
  for (const specifier of ['./dir/', './dir/.', './dir/%2e', './dir//']) {
    const paths = candidates('app.js', { specifier });
    assert.ok(paths.every(name => name.startsWith('dir/index.')));
    assert.equal(index.match(paths), null);
  }
  for (const [file, specifier, path] of [
    ['entry.js', '.', 'index.ts'], ['src/a.js', '..', 'index.ts'], ['src/a.js', '../', 'index.ts'],
    ['src/deep/a.ts', '../..', 'index.ts'], ['src/deep/a.ts', './%2e%2e', 'src/index.js'],
    ['src/a.js', './child/..', 'src/index.js'],
  ]) {
    assert.deepEqual(index.match(candidates(file, { specifier })), { exact: true, path });
  }
  for (const specifier of ['..', '../', './%2e%2e', './.././']) {
    assert.deepEqual(candidates('entry.js', { specifier }), []);
  }
});

test('directory indexes and TS replacement candidates preserve case throughout the path', () => {
  const index = lookup(['src/Components/Button/index.tsx', 'src/Views/Panel.ts', 'src/Other.ts']);
  for (const [specifier, path] of [
    ['./components/Button/', 'src/Components/Button/index.tsx'],
    ['./Components/button', 'src/Components/Button/index.tsx'],
    ['./Views/panel.js', 'src/Views/Panel.ts'],
    ['./views/Panel.js', 'src/Views/Panel.ts'],
  ]) {
    assert.deepEqual(index.match(candidates('src/main.ts', { specifier })), { exact: false, path });
  }
  assert.deepEqual(index.match(candidates('src/main.ts', { specifier: './Other.js' })),
    { exact: true, path: 'src/Other.ts' });
});
