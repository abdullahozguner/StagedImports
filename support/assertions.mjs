import assert from 'node:assert/strict';

export function report(repo, expected = 0, args = [], options) {
  const output = repo.check(['--json', ...args], options);
  assert.equal(output.stderr, '');
  assert.equal(output.status, expected, output.stdout);
  assert.equal(output.stdout.trim().split('\n').length, 1);
  const result = JSON.parse(output.stdout);
  assert.equal(result.schemaVersion, 1);
  assert.match(result.version, /^\d+\.\d+\.\d+/);
  assert.equal(result.mode, args.includes('--all') ? 'all' : 'staged');
  assert.equal(result.status, ['clean', 'findings', 'error'][expected]);
  assert.ok(Array.isArray(result.findings));
  if (expected === 2) {
    assert.equal(typeof result.error?.code, 'string');
    assert.equal(typeof result.error?.message, 'string');
    assert.deepEqual(result.findings, []);
  } else {
    assert.equal(result.error, undefined);
    assert.equal(result.findings.length > 0, expected === 1);
    assert.ok(Number.isInteger(result.filesChecked));
    assert.ok(Number.isInteger(result.importsChecked));
    for (const item of result.findings) {
      assert.equal(typeof item.code, 'string');
      assert.equal(typeof item.file, 'string');
      assert.equal(typeof item.specifier, 'string');
      assert.equal(typeof item.hint, 'string');
      assert.ok(item.path === null || typeof item.path === 'string');
      assert.ok(Number.isInteger(item.line) && item.line > 0);
      assert.ok(Number.isInteger(item.column) && item.column > 0);
    }
  }
  return result;
}

export const codes = result => result.findings.map(finding => finding.code);
