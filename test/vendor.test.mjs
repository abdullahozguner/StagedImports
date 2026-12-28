import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

test('the embedded parser, standalone wrapper and MIT notice match their reviewed copies', () => {
  const parser = readFileSync(new URL('../vendor/babel-parser.cjs', import.meta.url));
  const notice = readFileSync(new URL('../vendor/babel-parser.LICENSE', import.meta.url));
  const body = parser.toString('utf8').split('\n').slice(3, -1).join('\n');
  assert.equal(sha256(parser), 'c34ca091f1e241dd1c54edbf88d99e9d2c406d1389eeea01bece078b5324c3a2');
  assert.equal(sha256(body), 'be02b33525732903dc3736632bda6518b458103473fbfc77b79a30d3f33d74c5');
  assert.equal(sha256(notice), '2e97627cb278aa7556fb9e8817368302301a595b6c7582512b8d74c57b773652');
});
