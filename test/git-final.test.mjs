import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, unlinkSync } from 'node:fs';
import { fixture } from '../support/fixture.mjs';
import { report, codes } from '../support/assertions.mjs';

test('an index-only JSON dependency with no local Git object cannot pass', t => {
  const repo = fixture(t);
  repo.write('entry.ts', "import settings from './settings.json';");
  repo.stage('entry.ts');
  repo.write('settings.json', '{"key":"PRIVATE_LOCAL_VALUE"}');
  repo.git(['update-index', '--add', '--info-only', '--cacheinfo', '100644,' + '1'.repeat(40) + ',settings.json']);
  const before = readFileSync(repo.path('.git/index'));
  const result = report(repo, 2);
  assert.equal(result.error.code, 'unavailable-object');
  assert.equal(result.error.file, 'settings.json');
  assert.ok(!JSON.stringify(result).includes('PRIVATE_LOCAL_VALUE'));
  assert.deepEqual(readFileSync(repo.path('.git/index')), before);
});

test('unchanged imported sources still need an available object for a staged entry', t => {
  const repo = fixture(t);
  repo.write('lib.js', 'export default 31;');
  repo.stage('lib.js');
  repo.commit();
  const id = repo.git(['rev-parse', ':lib.js']).trim();
  repo.write('entry.js', "import value from './lib.js';");
  repo.stage('entry.js');
  // Delete only a loose object in the temporary test repository.
  unlinkSync(repo.path('.git/objects/' + id.slice(0, 2) + '/' + id.slice(2)));
  const result = report(repo, 2);
  assert.equal(result.error.code, 'unavailable-object');
  assert.equal(result.error.file, 'lib.js');
});

test('binary assets use metadata only, even for repeated references larger than the source limit', t => {
  const repo = fixture(t);
  repo.write('large.bin', Buffer.alloc(9 * 1024 * 1024));
  repo.write('entry.ts', "import './large.bin'; import './large.bin';");
  repo.stage('entry.ts', 'large.bin');
  unlinkSync(repo.path('large.bin'));
  assert.equal(report(repo).importsChecked, 2);
});

test('a missing explicit index returns a diagnostic without creating files or leaking the path', t => {
  const repo = fixture(t);
  repo.write('app.js', "import './missing.js'");
  repo.stage('app.js');
  const index = repo.path('PRIVATE_UNKNOWN_INDEX');
  const outcome = report(repo, 2, [], { env: { GIT_INDEX_FILE: index } });
  assert.equal(outcome.error.code, 'git-failed');
  assert.doesNotMatch(JSON.stringify(outcome), /PRIVATE_UNKNOWN_INDEX/);
  assert.equal(existsSync(index), false);
});

test('a stale personal diff order file cannot suppress staged checks', t => {
  const repo = fixture(t);
  repo.write('app.js', "import './missing.js';");
  repo.stage('app.js');
  repo.git(['config', 'diff.orderFile', 'old-order-file']);
  assert.deepEqual(codes(report(repo, 1)), ['missing']);
});
