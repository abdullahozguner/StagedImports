// Shared by the demo, benchmark and tests only. Only --demo imports this module
// from the CLI. All Git mutations are limited to a disposable working tree.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../cli.mjs', import.meta.url));

export function sandbox() {
  const base = mkdtempSync(join(tmpdir(), 'stagedimports-'));
  const root = join(base, 'repo');
  const home = join(base, 'home');
  const template = join(base, 'empty-template');
  const dispose = () => rmSync(base, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^(GIT_|NODE_OPTIONS$|NODE_PATH$|NODE_TEST_CONTEXT$)/i.test(key)) delete env[key];
  }
  Object.assign(env, {
    HOME: home,
    USERPROFILE: home,
    XDG_CONFIG_HOME: home,
    GIT_CONFIG_GLOBAL: join(home, 'no-user-config'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_ATTR_NOSYSTEM: '1',
    GIT_TEMPLATE_DIR: template,
    GIT_ALLOW_PROTOCOL: '',
    GIT_TERMINAL_PROMPT: '0',
    GIT_AUTHOR_NAME: 'Test Fixture',
    GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
    GIT_COMMITTER_NAME: 'Test Fixture',
    GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
    LC_ALL: 'C',
  });
  try {
    for (const directory of [root, home, template]) mkdirSync(directory);
  } catch (error) {
    dispose();
    throw error;
  }

  function path(name) {
    const destination = resolve(root, name);
    const child = relative(root, destination);
    if (!child || child === '..' || child.startsWith('..' + sep) || isAbsolute(child)) {
      throw new Error('Fixture path must be inside the temporary repository.');
    }
    return destination;
  }
  function write(name, content = '', options) {
    const destination = path(name);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, content, options);
  }
  function run(program, args, options = {}) {
    const child = spawnSync(program, args, {
      cwd: options.cwd ?? root,
      env: { ...env, ...options.env },
      input: options.input,
      encoding: 'utf8',
      windowsHide: true,
      shell: false,
      timeout: 60000,
      maxBuffer: 32 * 1024 * 1024,
    });
    if (child.error) throw child.error;
    if (child.signal) throw new Error('Child process terminated with ' + child.signal);
    return child;
  }
  function git(args, options) {
    const child = run('git', args, options);
    if (child.status !== 0) throw new Error('Fixture Git command failed (' + args[0] + '). ' + child.stderr);
    return child.stdout;
  }
  function init(...extra) {
    git(['init', '--quiet', '--initial-branch=trunk', ...extra]);
  }
  function stage(...names) {
    git(['--literal-pathspecs', 'add', '--', ...names]);
  }
  function commit() {
    git(['commit', '--quiet', '--no-verify', '-m', 'Synthetic baseline']);
  }
  function check(args = [], options) {
    return run(process.execPath, [cli, ...args], options);
  }
  return { base, root, home, env, path, write, git, init, stage, commit, check, dispose };
}

export function fixture(t, ...extra) {
  const repo = sandbox();
  t.after(repo.dispose);
  repo.init(...extra);
  return repo;
}
