import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from '../support/fixture.mjs';

test('global CLI guidance works from the target repository', t => {
  const f = fixture(t);
  const help = f.check(['--help']);
  assert.match(help.stdout, /stagedimports --all/);
  assert.match(help.stdout, /Source checkout/);
  assert.match(f.check(['--invalid']).stderr, /stagedimports --help/);
});

test('distinguish no selected files from no indexed sources without changing JSON', t => {
  const f = fixture(t);
  f.write('entry.ts', 'import "./absent.js";');
  f.write('note.md', 'report');
  f.stage('note.md');
  const empty = f.check();
  assert.equal(empty.status, 0);
  assert.match(empty.stdout, /No source files.*stagedimports --all/);
  assert.match(f.check(['--all']).stdout, /No supported source files/);
  const json = f.check(['--json']);
  assert.equal(json.stdout.trim().split('\n').length, 1);
  assert.equal(json.stderr, '');
  const report = JSON.parse(json.stdout);
  assert.equal(report.status, 'clean');
  assert.equal(report.filesChecked, 0);
  assert.equal('hint' in report, false);
  f.stage('entry.ts');
  f.commit();
  assert.match(f.check().stdout, /stagedimports --all/);
  const all = f.check(['--all']);
  assert.equal(all.status, 1);
  assert.doesNotMatch(all.stdout, /No source files/);
});

test('demo uses a disposable index even with staged work', t => {
  const f = fixture(t);
  f.write('entry.js', 'import "./absent.js";');
  f.stage('entry.js');
  const before = f.check(['--json']).stdout;
  const demo = f.check(['--demo']);
  assert.equal(demo.status, 0, demo.stderr);
  assert.match(demo.stdout, /Findings 3[\s\S]*Findings 0/);
  assert.equal(f.check(['--json']).stdout, before);
  assert.equal(f.check(['--demo','--json']).status, 2);
});
