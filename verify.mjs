import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const { version } = JSON.parse(readFileSync(new URL('package.json', import.meta.url), 'utf8'));
const args = process.argv.slice(2);
const json = args.includes('--json');
const summary = {
  version, platform: process.platform, architecture: process.arch, node: process.version,
  git: null, tests: null, demo: false, mixed: false, status: 'failed',
};
const env = { ...process.env };
for (const key of Object.keys(env)) {
  if (/^(GIT_|NODE_OPTIONS$|NODE_PATH$|NODE_TEST_CONTEXT$|FORCE_COLOR$)/i.test(key)) delete env[key];
}
env.NO_COLOR = '1';
function log(line) {
  if (!json) console.log(line);
}
function run(program, options, failure) {
  const result = spawnSync(program, options, {
    cwd: root, env, encoding: 'utf8', windowsHide: true, timeout: 300000,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) throw new Error(failure);
  return result.stdout;
}
function count(tap, name) {
  const match = new RegExp('^# ' + name + ' (\\d+)\\s*$', 'm').exec(tap);
  if (!match) throw new Error('Unexpected test runner output. Run node --test directly.');
  return Number(match[1]);
}
try {
  if (args.length > 1 || (args.length && !json)) throw new Error('Usage: node verify.mjs [--json]');
  if (Number(process.versions.node.split('.')[0]) < 22) throw new Error('Use Node.js 22 or newer.');
  const git = run('git', ['--version'], 'Install Git and add it to PATH.');
  summary.git = git.match(/^git version ([\d.]+(?:windows\.\d+)?)/)?.[1] ?? 'unknown';
  log(`StagedImports ${version}  |  ${summary.platform} ${summary.architecture}  |  Node ${summary.node}  |  Git ${summary.git}`);
  log('1/3  Running tests in temporary repositories…');
  const suites = readdirSync(new URL('test/', import.meta.url)).filter(name => name.endsWith('.test.mjs')).sort();
  if (!suites.length) throw new Error('Missing test files. Extract the complete package.');
  const tap = run(process.execPath, ['--test', '--test-reporter=tap', ...suites.map(name => 'test/' + name)],
    'Test suite failed. Run node --test in the tool directory for details.');
  const fields = ['tests', 'pass', 'fail', 'cancelled', 'skipped', 'todo'];
  summary.tests = Object.fromEntries(fields.map(key => [key, count(tap, key)]));
  const { pass, fail, cancelled, skipped, todo, tests } = summary.tests;
  if (!pass || fail || cancelled || todo || pass + skipped !== tests) throw new Error('Test counts did not match.');
  log(`     ${pass} passed, ${skipped} skipped, ${fail} failed.`);
  log('2/3  Checking the demo…');
  const demo = run(process.execPath, ['demo.mjs'], 'Demo failed. Run node demo.mjs for details.');
  if (!/Findings 3\s/.test(demo) || !/Findings 0\s*$/.test(demo)) throw new Error('Unexpected demo results.');
  summary.demo = true;
  log('3/3  Checking 700 imports in both scan modes…');
  const mixed = run(process.execPath, ['scripts/check-mixed.mjs'], 'Mixed check failed. Run node scripts/check-mixed.mjs for details.');
  if (!mixed.includes('PASS  staged') || !mixed.includes('PASS  all')) throw new Error('Incomplete mixed check.');
  summary.mixed = true;
  summary.status = 'passed';
  log('PASS  All applicable checks passed.');
} catch (error) {
  summary.message = error.code ? 'Verify that the complete tool directory is readable.' : error.message;
  if (!json) console.error('FAIL  ' + summary.message);
  process.exitCode = 1;
}
if (json) console.log(JSON.stringify(summary));
