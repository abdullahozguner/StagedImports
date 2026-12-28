import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { CheckError, decode, requireFormat } from './errors.mjs';

export const MAX_SOURCE = 8 * 1024 * 1024;
const BATCH_SIZE = 16 * 1024 * 1024;
const MAX_OUTPUT = 128 * 1024 * 1024;
const GIT_OPTIONS = [
  '--no-pager', '--no-optional-locks', '--no-replace-objects',
  '-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false',
  '-c', 'maintenance.auto=false', '-c', 'gc.auto=0', '-c', 'color.ui=false',
];
const DIFF = [
  'diff', '--cached', '--no-ext-diff', '--no-textconv', '--no-renames',
  // Reset a user-supplied diff.orderFile even if its path is no longer valid.
  '--no-relative', '--ignore-submodules=none', '-O/dev/null', '-z',
];
const STAGE = ['ls-files', '--stage', '--full-name', '-z', '--'];
const CHANGES = [...DIFF, '--ita-invisible-in-index', '--raw', '--no-abbrev', '--'];
const VISIBLE_ADDS = [...DIFF, '--ita-visible-in-index', '--name-only', '--diff-filter=A', '--'];
const OID = '(?:[0-9a-f]{40}|[0-9a-f]{64})';
const STAGE_ROW = new RegExp('^([0-7]{6}) (' + OID + ') ([0-3])$');
const DIFF_ROW = new RegExp('^:[0-7]{6} [0-7]{6} ' + OID + ' (' + OID + ') ([ADMT])$');

function gitEnvironment(cwd, environment) {
  const env = { ...environment };
  // Honor the caller's actual index, even when invoked from a subdirectory.
  for (const name of ['GIT_DIR', 'GIT_COMMON_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY']) {
    if (env[name]) env[name] = path.resolve(cwd, env[name]);
  }
  for (const name of Object.keys(env)) {
    if (/^GIT_(?:TRACE|DIFF_OPTS|EXTERNAL_DIFF|(?:NO)?GLOB_PATHSPECS|LITERAL_PATHSPECS|ICASE_PATHSPECS)/i.test(name)) {
      delete env[name];
    }
  }
  return {
    ...env,
    GIT_TERMINAL_PROMPT: '0',
    GIT_NO_LAZY_FETCH: '1',
    GIT_ALLOW_PROTOCOL: '',
    LC_ALL: 'C',
  };
}

function records(bytes) {
  if (!bytes.length) return [];
  requireFormat(bytes.at(-1) === 0);
  return decode(bytes.subarray(0, -1)).split('\0');
}

function changedDuringScan() {
  throw new CheckError('repository-changed', 'The Git snapshot changed during the check. Run it again.');
}

export function repository(cwd, environment = process.env) {
  const env = gitEnvironment(cwd, environment);
  let root = cwd;
  function git(args, { input, accepted = [0], discovery = false } = {}) {
    const result = spawnSync('git', [...GIT_OPTIONS, ...args], {
      cwd: root, env, input, shell: false, windowsHide: true,
      maxBuffer: MAX_OUTPUT, timeout: 60000,
    });
    if (result.error?.code === 'ENOENT') {
      throw new CheckError('git-unavailable', 'Git was not found. Install Git and check PATH.');
    }
    if (result.error?.code === 'ENOBUFS') {
      throw new CheckError('git-output-limit', 'Git metadata exceeded the 128 MiB response limit.');
    }
    if (result.error || !accepted.includes(result.status)) {
      if (discovery) {
        throw new CheckError('not-repository', 'Run inside an accessible Git working tree.');
      }
      throw new CheckError('git-failed', 'Git could not read the repository. Check permissions, local objects and Git version.');
    }
    return result.stdout;
  }

  const top = git(['rev-parse', '--show-toplevel'], { discovery: true });
  requireFormat(top.at(-1) === 10);
  root = decode(top.subarray(0, -1));
  requireFormat(path.isAbsolute(root));

  function snapshot() {
    if (env.GIT_INDEX_FILE && !existsSync(env.GIT_INDEX_FILE)) {
      throw new CheckError('git-failed', 'The selected GIT_INDEX_FILE is unavailable. Check the index path and retry.');
    }
    const staged = git(STAGE);
    const files = new Map();
    for (const row of records(staged)) {
      const split = row.indexOf('\t');
      const header = STAGE_ROW.exec(row.slice(0, split));
      const file = row.slice(split + 1);
      requireFormat(header && split > 0 && file.length);
      const [, mode, oid, stage] = header;
      if (stage !== '0') {
        throw new CheckError('unmerged-index', 'Resolve merge conflicts before checking imports.', { file });
      }
      files.set(file, { mode, oid });
    }
    const raw = git(CHANGES);
    const changes = records(raw);
    const changed = new Set();
    const removed = new Set();
    const added = new Set();
    const intent = new Set();
    requireFormat(changes.length % 2 === 0);
    for (let i = 0; i < changes.length; i += 2) {
      const header = DIFF_ROW.exec(changes[i]);
      const file = changes[i + 1];
      requireFormat(header && file.length);
      const [, oid, status] = header;
      if (status === 'D') {
        removed.add(file);
        // A path removed from HEAD can remain as an intent-to-add entry.
        if (files.has(file)) {
          intent.add(file);
          files.delete(file);
        }
      } else {
        if (files.get(file)?.oid !== oid) changedDuringScan();
        if (status === 'A') added.add(file);
        if (status === 'T') removed.add(file);
        changed.add(file);
      }
    }
    // ls-files gives intent-to-add entries the same object ID as an empty file.
    // Compare Git's two views of additions instead of guessing from the hash.
    const visible = git(VISIBLE_ADDS);
    for (const file of records(visible)) {
      if (added.has(file)) continue;
      if (!files.has(file)) changedDuringScan();
      intent.add(file);
      files.delete(file);
    }
    function verify() {
      if (!staged.equals(git(STAGE)) || !raw.equals(git(CHANGES)) || !visible.equals(git(VISIBLE_ADDS))) {
        changedDuringScan();
      }
    }
    return { files, changed, removed, intent, verify };
  }

  function ignored(paths) {
    if (paths.size === 0) return new Set();
    // A leading ./ neutralizes Git pathspec magic, including a leading colon.
    const input = Array.from(paths, name => './' + name + '\0').join('');
    const matches = git(['check-ignore', '--no-index', '--stdin', '-z'], { input, accepted: [0, 1] });
    return new Set(records(matches).map(name => {
      requireFormat(name.startsWith('./') && paths.has(name.slice(2)));
      return name.slice(2);
    }));
  }

  // Ask only for type and size. Never fetch absent objects or open an asset
  // from the working tree to compensate for a missing staged dependency.
  function inspectBlobs(entries) {
    if (!entries.length) return [];
    const input = entries.map(({ oid }) => oid).join('\n') + '\n';
    const response = git(['cat-file', '--batch-check'], { input });
    const headers = response.toString('ascii').split('\n');
    requireFormat(headers.length === entries.length + 1);
    return entries.map((entry, i) => {
      const [oid, type, sizeText] = headers[i].split(' ');
      if (type !== 'blob' || oid !== entry.oid) {
        throw new CheckError('unavailable-object', 'An indexed file is unavailable locally. Restore the Git object before checking.', { file: entry.file });
      }
      const size = Number(sizeText);
      requireFormat(Number.isSafeInteger(size) && size >= 0);
      return { ...entry, header: headers[i], size };
    });
  }

  // Read raw source by object ID, without filters or text conversion.
  function* sources(entries) {
    let pending = [];
    let bytes = 0;
    for (const entry of inspectBlobs(entries)) {
      const { size } = entry;
      if (size > MAX_SOURCE) {
        throw new CheckError('source-too-large', 'Staged source exceeds the 8 MiB per-file limit.', { file: entry.file });
      }
      if (pending.length && bytes + size > BATCH_SIZE) {
        yield* batch(pending);
        pending = [];
        bytes = 0;
      }
      pending.push(entry);
      bytes += size;
    }
    if (pending.length) yield* batch(pending);
  }

  function* batch(entries) {
    const input = entries.map(({ oid }) => oid + '\n').join('');
    const data = git(['cat-file', '--batch'], { input });
    let start = 0;
    for (const { file, size, header } of entries) {
      const end = data.indexOf(10, start);
      requireFormat(end >= 0 && data.toString('ascii', start, end) === header);
      start = end + 1;
      const blob = data.subarray(start, start + size);
      requireFormat(data[start + size] === 10);
      start += size + 1;
      if (blob.includes(0)) {
        throw new CheckError('binary-source', 'A staged source contains NUL bytes.', { file });
      }
      yield { file, source: decode(blob, 'invalid-source-encoding', file) };
    }
    requireFormat(start === data.length);
  }

  return { root, snapshot, sources, inspectBlobs, ignored };
}
