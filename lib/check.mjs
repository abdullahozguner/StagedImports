import { repository } from './git.mjs';
import { imports, isSource } from './imports.mjs';
import { candidates, indexLookup, worktreeProbe } from './resolve.mjs';

const HINTS = {
  'missing': 'Check the relative path or restore the missing file.',
  'untracked': 'Review the local file and stage it if it belongs in the commit.',
  'ignored': 'Review the ignore rule or remove this dependency. Keep secrets out of Git.',
  'intent-to-add': 'Only an intent-to-add entry exists. Review and stage the file contents.',
  'staged-deletion': 'Update this import or restore the path in the index.',
  'case-mismatch': 'Match the exact spelling of the Git path, including directories.',
  'outside-repository': 'This path leaves the repository. Use a dependency available to a fresh checkout.',
};

export function check(cwd, all) {
  const repo = repository(cwd);
  const { files, changed, removed, intent, verify } = repo.snapshot();
  const lookup = indexLookup(files);
  const probe = worktreeProbe(repo.root);
  const entries = [];
  for (const [file, entry] of files) {
    if (!isSource(file) || (!all && !changed.has(file) && !removed.size)) continue;
    lookup.regular(file);
    entries.push({ file, oid: entry.oid });
  }

  let importsChecked = 0;
  const findings = [];
  const local = new Set();
  const sourceIds = new Set(entries.map(entry => entry.oid));
  const referenced = new Map();
  for (const { file, source } of repo.sources(entries)) {
    const direct = all || changed.has(file);
    for (const ref of imports(source, file)) {
      const paths = candidates(file, ref);
      // Only consider a pre-existing importer in staged mode if a removal
      // or type change could have invalidated one of its candidate paths.
      if (!direct && !paths.some(path => removed.has(path))) continue;
      importsChecked++;
      const { line, column, kind, specifier } = ref;
      const add = (code, path, extra) => {
        findings.push({ code, file, line, column, kind, specifier, path, ...extra });
      };
      if (!paths.length) {
        add('outside-repository', null);
        continue;
      }
      const indexed = lookup.match(paths);
      if (indexed?.exact) {
        const { oid } = files.get(indexed.path);
        if (!sourceIds.has(oid) && !referenced.has(oid)) {
          referenced.set(oid, { file: indexed.path, oid });
        }
        continue;
      }
      if (indexed) {
        add('case-mismatch', indexed.path);
        continue;
      }
      const deleted = paths.find(path => removed.has(path));
      if (deleted) {
        add('staged-deletion', deleted);
        continue;
      }
      const placeholder = paths.find(path => intent.has(path));
      if (placeholder) {
        add('intent-to-add', placeholder);
        continue;
      }
      const worktree = probe(paths);
      if (worktree) {
        local.add(worktree.path);
        add('untracked', worktree.path, worktree.exact ? {} : { caseMismatch: true });
      } else {
        add('missing', paths[0]);
      }
    }
  }
  repo.inspectBlobs([...referenced.values()]);
  const ignored = repo.ignored(local);
  for (const finding of findings) {
    if (finding.code === 'untracked' && ignored.has(finding.path)) finding.code = 'ignored';
    finding.hint = HINTS[finding.code];
    if (finding.caseMismatch) finding.hint += ' Also correct the path spelling.';
  }
  verify();
  return { filesChecked: entries.length, importsChecked, findings };
}
