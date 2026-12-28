import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  chmodSync, existsSync, readFileSync, readdirSync, renameSync, symlinkSync, unlinkSync,
} from 'node:fs';
import { join } from 'node:path';
import { fixture, sandbox } from '../support/fixture.mjs';
import { codes, report } from '../support/assertions.mjs';
import { MAX_SOURCE, repository } from '../lib/git.mjs';

const posixOnly = { skip: process.platform === 'win32' && 'POSIX filesystem feature' };
const writeBlob = (repo, input = '') => repo.git(['hash-object', '-w', '--stdin'], { input }).trim();

test('help and version work outside Git, invalid usage and repository errors have stable exit 2', t => {
  const repo = sandbox();
  t.after(repo.dispose);
  const help = repo.check(['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /--all/);
  const version = repo.check(['--version']);
  assert.equal(version.status, 0);
  assert.match(version.stdout, /^\d+\.\d+\.\d+/);
  const error = report(repo, 2);
  assert.equal(error.error.code, 'not-repository');
  assert.equal(error.version, version.stdout.trim());
  assert.equal(report(repo, 2, ['--unknown']).error.code, 'usage');
  assert.equal(report(repo, 2, ['--all', '--all']).error.code, 'usage');
  const usage = repo.check(['--secret=PRIVATE_INPUT']);
  assert.equal(usage.status, 2);
  assert.equal(usage.stdout, '');
  assert.doesNotMatch(usage.stderr, /PRIVATE_INPUT|at \w+ \(/);
});

test('Git is a checked dependency with a clear error when missing from PATH', t => {
  const repo = fixture(t);
  const result = report(repo, 2, [], { env: { PATH: repo.home } });
  assert.equal(result.error.code, 'git-unavailable');
});

test('a bare repository has no usable staging area', t => {
  const repo = sandbox();
  t.after(repo.dispose);
  repo.init('--bare');
  assert.equal(report(repo, 2).error.code, 'not-repository');
});

test('text findings use standard output, errors use standard error and neither includes source lines', t => {
  const repo = fixture(t);
  repo.write('entry.js', "const value = 'PRIVATE_INPUT'; import './missing.js?secret=PRIVATE_QUERY#part';");
  repo.stage('entry.js');
  const result = repo.check();
  assert.equal(result.status, 1);
  assert.equal(result.stderr, '');
  assert.match(result.stdout, /\[missing\]/);
  assert.doesNotMatch(result.stdout, /PRIVATE_|secret=|#part/);
  assert.doesNotMatch(JSON.stringify(report(repo, 1)), /PRIVATE_|secret=|#part/);
  repo.write('entry.js', 'const PRIVATE_INPUT = ;');
  repo.stage('entry.js');
  const failure = repo.check();
  assert.equal(failure.status, 2);
  assert.equal(failure.stdout, '');
  assert.match(failure.stderr, /parse-error/);
  assert.doesNotMatch(failure.stderr, /PRIVATE_INPUT|SyntaxError|file:\/\//);
});

test('Windows-friendly names, Unicode, a leading dash and shell metacharacters remain data', t => {
  const repo = fixture(t);
  const file = '-source ü & ().js';
  repo.write(file, "import './-found.js'; import './café ü & ().js'; import './-forgotten.js';");
  repo.write('-found.js');
  repo.write('café ü & ().js');
  repo.write('-forgotten.js');
  repo.stage(file, '-found.js', 'café ü & ().js');
  const result = report(repo, 1);
  assert.deepEqual(codes(result), ['untracked']);
  assert.equal(result.findings[0].file, file);
  assert.equal(result.findings[0].path, '-forgotten.js');
});

test('NUL delimiters protect tabs, line breaks, command-like names and leading Git pathspec magic', posixOnly, t => {
  const repo = fixture(t);
  const source = 'line\n\t\u001b[31m.js';
  const targets = [':(glob)weird.js', 'abc\nname.js', 'tab\tname.js', '$(touch SENTINEL).js'];
  repo.write(source, targets.map(name => 'import ' + JSON.stringify('./' + name) + ';').join('\n'));
  for (const item of targets) repo.write(item);
  repo.write('.gitignore', ':(glob)weird.js\n');
  repo.stage(source, targets[1], targets[2]);
  const result = report(repo, 1);
  assert.deepEqual(codes(result), ['ignored', 'untracked']);
  assert.equal(result.findings[0].file, source);
  const text = repo.check().stdout;
  assert.doesNotMatch(text, /\u001b|\t/);
  assert.match(text, /\\n\\t\\u001b/);
  assert.equal(existsSync(repo.path('SENTINEL')), false);
});

test('the root path can end in a newline or trailing spaces', posixOnly, t => {
  const repo = fixture(t);
  repo.write('app.js', "import './missing';");
  repo.stage('app.js');
  const unusual = join(repo.base, 'tree \n ');
  renameSync(repo.root, unusual);
  assert.deepEqual(codes(report(repo, 1, [], { cwd: unusual })), ['missing']);
});

test('invalid UTF-8 Git paths are rejected without lossy matching', posixOnly, t => {
  const repo = fixture(t);
  const oid = writeBlob(repo);
  const input = Buffer.concat([Buffer.from('100644 ' + oid + '\t'), Buffer.from([0xfe, 0xff]), Buffer.from('.js\0')]);
  repo.git(['update-index', '-z', '--index-info'], { input });
  assert.equal(report(repo, 2).error.code, 'invalid-filename');
});

test('unmerged entries fail closed before import parsing', t => {
  const repo = fixture(t);
  const oid = writeBlob(repo, 'invalid syntax ignored here');
  const input = [1, 2, 3].map(stage => '100644 ' + oid + ' ' + stage + '\tconflicted.js\n').join('');
  repo.git(['update-index', '--index-info'], { input });
  const result = report(repo, 2);
  assert.equal(result.error.code, 'unmerged-index');
  assert.equal(result.error.file, 'conflicted.js');
});

test('ambiguous case across sibling directories is an explicit index error', t => {
  const repo = fixture(t);
  const oid = writeBlob(repo);
  repo.git(['config', '--local', 'core.ignorecase', 'false']);
  const input = ['App/a.js', 'app/b.js'].map(file => '100644 ' + oid + '\t' + file + '\n').join('');
  repo.git(['update-index', '--index-info'], { input });
  const result = report(repo, 2);
  assert.equal(result.error.code, 'case-collision');
  assert.deepEqual(result.error.paths.sort(), ['App', 'app']);
});

test('bad syntax, binary data, invalid UTF-8 and oversized sources never produce a clean status', t => {
  const repo = fixture(t);
  for (const [content, code] of [
    ['import { PRIVATE_KEY =', 'parse-error'],
    [Buffer.from('abc\0def'), 'binary-source'],
    [Buffer.from([0xff, 0xfe, 0xff]), 'invalid-source-encoding'],
    [Buffer.alloc(MAX_SOURCE + 1, 32), 'source-too-large'],
  ]) {
    repo.write('entry.js', content);
    repo.stage('entry.js');
    const result = report(repo, 2);
    assert.equal(result.error.code, code);
    assert.equal(result.error.file, 'entry.js');
    assert.doesNotMatch(JSON.stringify(result), /PRIVATE_KEY/);
  }
});

test('the scanner neither executes project code nor loads Babel, TypeScript or package configuration', t => {
  const repo = fixture(t);
  const sideEffect = 'require("node:fs").writeFileSync("UNEXPECTED", "unsafe");';
  repo.write('entry.js', sideEffect + ' import "./module.js";');
  repo.write('module.js', sideEffect);
  repo.write('babel.config.js', sideEffect);
  repo.write('package.json', '{"scripts":{"pretest":"node module.js"}}');
  repo.write('tsconfig.json', '{ invalid');
  repo.write('.babelrc', '{ invalid');
  repo.stage('entry.js', 'module.js');
  const before = readdirSync(repo.root).sort();
  const index = readFileSync(repo.path('.git/index'));
  const config = readFileSync(repo.path('.git/config'));
  const result = report(repo, 0, ['--all']);
  assert.equal(result.importsChecked, 1);
  assert.deepEqual(readdirSync(repo.root).sort(), before);
  assert.deepEqual(readFileSync(repo.path('.git/index')), index);
  assert.deepEqual(readFileSync(repo.path('.git/config')), config);
  assert.equal(existsSync(repo.path('UNEXPECTED')), false);
});

test('configured filters, diff drivers, fsmonitor and Git tracing are not invoked', posixOnly, t => {
  const repo = fixture(t);
  repo.write('entry.js', 'import "./local.js";');
  repo.write('local.js');
  repo.write('.gitattributes', '*.js filter=suspect diff=suspect\n');
  repo.write('driver', '#!/bin/sh\nprintf x > UNEXPECTED\nexit 1\n', { mode: 0o700 });
  repo.stage('entry.js', '.gitattributes');
  for (const key of ['diff.suspect.command', 'diff.suspect.textconv', 'filter.suspect.clean',
    'filter.suspect.smudge', 'core.fsmonitor']) {
    repo.git(['config', '--local', key, './driver']);
  }
  const result = report(repo, 1, [], {
    env: { GIT_TRACE: repo.path('TRACE_OUTPUT'), GIT_EXTERNAL_DIFF: './driver' },
  });
  assert.deepEqual(codes(result), ['untracked']);
  assert.equal(existsSync(repo.path('UNEXPECTED')), false);
  assert.equal(existsSync(repo.path('TRACE_OUTPUT')), false);
});

test('metadata is enough to identify an unreadable ignored file', posixOnly, t => {
  const repo = fixture(t);
  repo.write('.gitignore', 'secret.js\n');
  repo.write('app.js', 'import "./secret.js";');
  repo.write('secret.js', 'PRIVATE_CONTENT');
  repo.stage('app.js');
  chmodSync(repo.path('secret.js'), 0);
  const result = report(repo, 1);
  assert.deepEqual(codes(result), ['ignored']);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_CONTENT/);
});

test('outside imports are reported without probing parent directories', t => {
  const repo = fixture(t);
  repo.write('entry.js', 'import "../home/file.js"; import "./%2e%2e/home/file.js";');
  repo.stage('entry.js');
  const result = report(repo, 1);
  assert.deepEqual(codes(result), ['outside-repository', 'outside-repository']);
  assert.ok(result.findings.every(item => item.path === null));
});

test('indexed symlinks, submodules and local directory symlinks are not followed', posixOnly, t => {
  const repo = fixture(t);
  repo.write('entry.js', 'import "./link/target.js";');
  repo.stage('entry.js');
  symlinkSync(repo.home, repo.path('link'), 'dir');
  assert.equal(report(repo, 2).error.code, 'unsupported-path');
  repo.stage('link');
  unlinkSync(repo.path('link'));
  assert.equal(report(repo, 2).error.code, 'unsupported-path');
  repo.git(['rm', '--quiet', '--cached', '--force', '--', 'link']);
  repo.commit();
  const oid = repo.git(['rev-parse', 'HEAD']).trim();
  repo.git(['update-index', '--add', '--cacheinfo', '160000,' + oid + ',link']);
  assert.equal(report(repo, 2, ['--all']).error.code, 'unsupported-path');
});

test('object replacements cannot disguise a staged source blob', t => {
  const repo = fixture(t);
  repo.write('entry.js', 'import "./missing.js";');
  repo.stage('entry.js');
  const original = repo.git(['rev-parse', ':entry.js']).trim();
  const replacement = writeBlob(repo, 'export {};');
  repo.git(['replace', original, replacement]);
  assert.deepEqual(codes(report(repo, 1)), ['missing']);
});

test('a locally absent Git blob fails without a false clean result', t => {
  const repo = fixture(t);
  const oid = '1'.repeat(40);
  repo.git(['update-index', '--add', '--info-only', '--cacheinfo', '100644,' + oid + ',absent.js']);
  const result = report(repo, 2);
  assert.equal(result.error.code, 'unavailable-object');
});

test('a concurrent staged change invalidates an in-progress snapshot', t => {
  const repo = fixture(t);
  repo.write('app.js', 'export const value = 1;');
  repo.stage('app.js');
  const snapshot = repository(repo.root, repo.env).snapshot();
  repo.write('app.js', 'export const value = 2;');
  repo.stage('app.js');
  assert.throws(snapshot.verify, error => error.diagnostic.code === 'repository-changed');
});
