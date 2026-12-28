import { test } from 'node:test';
import assert from 'node:assert/strict';
import { imports, isSource } from '../lib/imports.mjs';
import { candidates, indexLookup } from '../lib/resolve.mjs';

test('supported JS/TS extensions are explicit', () => {
  for (const suffix of ['js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'mts', 'cts', 'd.ts', 'JS']) {
    assert.ok(isSource('a.' + suffix), suffix);
  }
  for (const suffix of ['vue', 'css', 'json', 'map', 'jss', 'js.txt', 'mdx']) {
    assert.ok(!isSource('a.' + suffix), suffix);
  }
});

test('static import forms, export-from forms and escaped strings carry literal locations', () => {
  const refs = imports([
    'import "./first.js";',
    'import Foo, { x as renamed }',
    '  from /* gap */ "./foo\\u002ejs";',
    'export * from "../../nested.js";',
    'export * as helper from "./helpers";',
    'export { next as now } from "../other";',
    'import data from "./data.json" with { type: "json" };',
    'import oldData from "./old.json" assert {type:"json"};',
    'import "node:fs";',
    'import "external";',
    'export { renamed };',
  ].join('\r\n'), 'a.js');
  assert.deepEqual(refs.map(ref => ref.kind), ['import', 'import', 'export', 'export', 'export', 'import', 'import']);
  assert.deepEqual(refs.map(ref => ref.specifier), [
    './first.js', './foo.js', '../../nested.js', './helpers', '../other', './data.json', './old.json',
  ]);
  assert.deepEqual(refs.map(ref => ref.line), [1, 3, 4, 5, 6, 7, 8]);
  assert.equal(refs[0].column, 8);
  assert.equal(refs[1].column, 18);
});

test('comments, regexes, JSX text, arbitrary strings, property calls and computed paths are ignored', () => {
  const refs = imports([
    '/* import "./a"; */',
    '// import("./b")',
    'const str = \'export * from "./c";\';',
    'const pattern = /require\\(".\\/d"\\)/;',
    'const tpl = \x60import "./e" \x24{import("./real")}\x60;',
    'obj.require("./f");',
    'require("./" + name);',
    'import(\x60./\x24{name}.js\x60);',
    'const element = <div title="require(\'./g\')">import "./h"</div>;',
    'import "https://example.invalid/a.js";',
    'import "@/alias";',
    'import "/absolute";',
    'import "#scope";',
    'import ".package";',
  ].join('\n'), 'ui.jsx');
  assert.deepEqual(refs.map(ref => ref.specifier), ['./real']);
});

test('literal dynamic imports and unshadowed direct requires support static templates', () => {
  const refs = imports([
    "require('./a');",
    'import(\x60./b.js\x60);',
    'const m = require(\x60./c\x60);',
    'import("./d.json", { with: { type:"json" } });',
    'require?.("./e");',
    'require.resolve("./ignored");',
  ].join('\n'), 'entry.cjs');
  assert.deepEqual(refs.map(ref => ref.kind), ['require', 'dynamic-import', 'require', 'dynamic-import', 'require']);
  assert.deepEqual(refs.map(ref => ref.specifier), ['./a', './b.js', './c', './d.json', './e']);
});

test('lexical require bindings mask direct calls in their own scopes, including hoisting', () => {
  const refs = imports([
    'require("./a");',
    'function local(require) { require("./ignore"); }',
    'function another() { require("./ignore"); if (yes) { var require = mock; } }',
    'const localArrow = ({ require }) => require("./ignore");',
    '{ require("./ignore"); const require = value; }',
    'try {} catch (require) { require("./ignore"); }',
    'const f = function require() { require("./ignore"); };',
    'function normal() { require("./b"); }',
    'require("./c");',
  ].join('\n'), 'main.js');
  assert.deepEqual(refs.map(ref => ref.specifier), ['./a', './b', './c']);
  assert.deepEqual(imports('import require from "loader"; require("./ignore");', 'a.js'), []);
});

test('TypeScript types, namespace exports, decorators, TSX and import-equals parse as syntax', () => {
  const refs = imports([
    'import type { Foo } from "./foo";',
    'import { type User } from "./user";',
    'export type { Foo } from "./foo";',
    'type T = import("./types").T;',
    'import X = require("./x");',
    '@sealed class Widget {}',
    'const view = <div>{import("./view")}</div>;',
  ].join('\n'), 'app.tsx');
  assert.deepEqual(refs.map(ref => ref.types), [true, true, true, true, false, false]);
  assert.deepEqual(refs.map(ref => ref.kind), ['import', 'import', 'export', 'type-import', 'import-require', 'dynamic-import']);
  assert.equal(imports('const x = <number>v; import "./a";', 'a.ts').length, 1);
  assert.equal(imports('declare module "x" { export type { X } from "./a"; }', 'a.d.ts').length, 1);
});

test('invalid syntax returns only a stable diagnostic and a location', () => {
  assert.throws(() => imports('const token = PRIVATE_VALUE; export {', 'a.js'), error => {
    assert.equal(error.diagnostic.code, 'parse-error');
    assert.equal(error.diagnostic.file, 'a.js');
    assert.equal(error.diagnostic.line, 1);
    assert.doesNotMatch(error.message, /PRIVATE_VALUE/);
    return true;
  });
});

test('candidate generation preserves root-relative paths and directory-only intent', () => {
  const resolve = (specifier, kind = 'import') => candidates('dir/main.ts', { specifier, kind });
  assert.ok(resolve('./lib').includes('dir/lib/index.ts'));
  assert.ok(resolve('./lib').includes('dir/lib.tsx'));
  assert.ok(!resolve('./lib/').includes('dir/lib.ts'));
  assert.ok(resolve('.').includes('dir/index.ts'));
  assert.ok(resolve('../').includes('index.js'));
  assert.ok(resolve('../root.mjs').includes('root.mts'));
  assert.ok(resolve('../root.cjs').includes('root.cts'));
  assert.ok(resolve('../root.js').includes('root.tsx'));
  assert.ok(resolve('./utils.spec').includes('dir/utils.spec.ts'));
  assert.equal(resolve('./a%20file.js')[0], 'dir/a file.js');
  assert.equal(resolve('./a%20file.js', 'require')[0], 'dir/a%20file.js');
  assert.deepEqual(resolve('../../exit.js'), []);
  assert.deepEqual(resolve('./%2e%2e/%2e%2e/exit.js'), []);
  assert.ok(candidates('main.ts', { specifier: './x.js', types: true }).includes('x.d.ts'));
  assert.ok(!candidates('main.ts', { specifier: './x.js' }).includes('x.d.ts'));
});

test('unsupported encoded separators, invalid paths and metadata paths fail closed', () => {
  for (const specifier of ['./.git/config', './.GiT/HEAD', './a\\b', './a%2Fb', './a%5cb', './a%00', './x%ZZ', './\uD800']) {
    assert.throws(() => candidates('entry.js', { specifier, kind: 'import' }),
      error => error.diagnostic.code === 'unsupported-path', specifier);
  }
});

test('exact resolution takes priority over a different extension with wrong case', () => {
  const files = new Map([['View.js', { mode: '100644' }], ['view.ts', { mode: '100755' }]]);
  const lookup = indexLookup(files);
  assert.deepEqual(lookup.match(['view.js', 'view.ts']), { exact: true, path: 'view.ts' });
  assert.deepEqual(lookup.match(['view.js']), { exact: false, path: 'View.js' });
  assert.equal(lookup.match(['unknown.js']), null);
});

test('collisions include composed/decomposed Unicode and parent components', () => {
  for (const pair of [['Readme', 'README'], ['ui/a.ts', 'UI/b.ts'], ['café/a', 'cafe\u0301/b']]) {
    assert.throws(() => indexLookup(new Map(pair.map(file => [file, {}]))),
      error => error.diagnostic.code === 'case-collision');
  }
});
