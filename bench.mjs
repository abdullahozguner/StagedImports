import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { sandbox } from './support/fixture.mjs';

const [countArg = '1000', runsArg = '5', ...other] = process.argv.slice(2);
const count = Number(countArg);
const runs = Number(runsArg);
if (!Number.isSafeInteger(count) || count < 1 || count > 10000
    || !Number.isSafeInteger(runs) || runs < 1 || runs > 15 || other.length) {
  console.error('Usage: node bench.mjs [importers 1..10000] [runs 1..15]');
  process.exit(2);
}

const repo = sandbox();
try {
  repo.init();
  const shared = 'src/shared.ts';
  repo.write(shared, 'export const value = 1;\n');
  function source(i) {
    return "import { value } from './shared.js';\nexport const result = value + " + i + ';\n';
  }
  for (let i = 0; i < count; i++) repo.write('src/module-' + i + '.ts', source(i));
  repo.stage('src');
  repo.commit();
  repo.write('src/module-0.ts', source(count));
  repo.stage('src/module-0.ts');

  function measure(label, args, expected) {
    const samples = [];
    for (let i = 0; i < runs; i++) {
      const start = performance.now();
      const result = repo.check(['--json', ...args]);
      samples.push(Math.round(performance.now() - start));
      assert.equal(result.status, expected.findings ? 1 : 0, 'Unexpected CLI status for ' + label);
      const report = JSON.parse(result.stdout);
      assert.equal(report.filesChecked, expected.files);
      assert.equal(report.importsChecked, expected.imports);
      assert.equal(report.findings.length, expected.findings);
      assert.ok(report.findings.every(item => item.code === 'staged-deletion'));
    }
    const sorted = samples.toSorted((a, b) => a - b);
    const median = (sorted[Math.floor((runs - 1) / 2)] + sorted[Math.floor(runs / 2)]) / 2;
    return { scenario: label, ...expected, medianMs: median, samplesMs: samples };
  }

  const results = [
    measure('one staged edit', [], { files: 1, imports: 1, findings: 0 }),
    measure('all indexed sources', ['--all'], { files: count + 1, imports: count, findings: 0 }),
  ];
  repo.git(['rm', '--quiet', '--cached', '--', shared]);
  results.push(measure('shared dependency removed', [], { files: count, imports: count, findings: count }));
  console.log(JSON.stringify({
    node: process.version,
    git: repo.git(['--version']).trim(),
    platform: process.platform,
    architecture: process.arch,
    importers: count,
    runs,
    results,
  }, null, 2));
} finally {
  repo.dispose();
}
