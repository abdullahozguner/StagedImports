// Optional, reproducible integration check. Only the disposable fixture is written.
import assert from 'node:assert/strict';
import { readFileSync, statSync, unlinkSync } from 'node:fs';
import { sandbox } from '../support/fixture.mjs';
import { report } from '../support/assertions.mjs';

const repo = sandbox();
const groups = ['clean', 'case-mismatch', 'missing', 'ignored', 'untracked', 'staged-deletion', 'intent-to-add'];
const forms = [
  path => `import '${path}';`,
  path => `export * from '${path}';`,
  path => `const load = () => import('${path}');`,
  path => `const load = () => require('${path}');`,
];
const rows = Array.from({ length: 700 }, (_, i) => {
  const code = groups[i % groups.length];
  const folder = code === 'ignored' ? 'private' : 'api';
  const target = `lib/${folder}/X_${i}.mjs`;
  const specifier = '../' + (code === 'case-mismatch' ? target.toLowerCase() : target);
  return { code, target, importer: `src/f${i}.mjs`, source: forms[i % forms.length](specifier) + '\n' };
});
const moduleSource = 'export const x = 1;\n';

try {
  repo.init();
  repo.write('.gitignore', '/lib/private/\n');
  for (const row of rows) {
    if (row.code !== 'staged-deletion') continue;
    repo.write(row.target, moduleSource);
    repo.write(row.importer, row.source);
  }
  repo.stage('.');
  repo.commit();

  for (const row of rows) {
    if (row.code === 'staged-deletion') {
      unlinkSync(repo.path(row.target));
      continue;
    }
    repo.write(row.importer, row.source);
    if (row.code === 'clean' || row.code === 'case-mismatch') repo.write(row.target, moduleSource);
  }
  repo.git(['add', '--all']);
  for (const row of rows) {
    if (['untracked', 'ignored', 'intent-to-add'].includes(row.code)) repo.write(row.target, moduleSource);
    // Erase every local reference to force a visible failure if the CLI reads
    // the working copy instead of Git's staged blob.
    repo.write(row.importer, '// local draft\n');
  }
  const placeholders = rows.filter(row => row.code === 'intent-to-add').map(row => row.target);
  repo.git(['add', '-N', '--', ...placeholders]);

  const index = repo.path('.git/index');
  const bytes = readFileSync(index);
  const modified = statSync(index, { bigint: true }).mtimeNs;
  const expected = new Map(rows.filter(row => row.code !== 'clean').map(row => [row.importer, row.code]));
  for (const flags of [[], ['--all']]) {
    const result = report(repo, 1, flags);
    const actual = new Map(result.findings.map(item => [item.file, item.code]));
    assert.equal(result.importsChecked, rows.length);
    assert.equal(result.findings.length, expected.size);
    assert.deepEqual(actual, expected);
    assert.ok(bytes.equals(readFileSync(index)), 'Git index contents changed');
    assert.equal(statSync(index, { bigint: true }).mtimeNs, modified, 'Git index timestamp changed');
    console.log(`PASS  ${result.mode}  |  700 imports  |  600 expected findings  |  100 clean  |  index unchanged`);
  }
} finally {
  repo.dispose();
}
