import { lstatSync, readdirSync } from 'node:fs';
import { join, posix } from 'node:path';
import { CheckError } from './errors.mjs';
import { isDeclaration, isTypeScript } from './imports.mjs';

const EXTENSIONS = ['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.mts', '.cts', '.json', '.node'];
const REPLACEMENTS = new Map([
  ['.js', ['.ts', '.tsx']], ['.jsx', ['.tsx']], ['.cjs', ['.cts']], ['.mjs', ['.mts']],
]);
const TYPE_EXTENSIONS = ['.d.ts', '.d.mts', '.d.cts'];
const fold = name => name.normalize('NFC').toLowerCase();

function unsupported(file, message, extra = {}) {
  throw new CheckError('unsupported-path', message, { file, ...extra });
}

function invalidWindowsName(part) {
  if (part === '.' || part === '..') return false;
  return /[<>:"|?*\x00-\x1f]|[. ]$/.test(part)
    || /^(?:con|prn|aux|nul|(?:com|lpt)[1-9¹²³])(?:\.|$)/i.test(part);
}

export function candidates(file, { specifier, kind, types, line, column }, platform = process.platform) {
  let relative = specifier;
  if (kind !== 'require' && kind !== 'import-require' && specifier.includes('%')) {
    try {
      if (/%(?:2f|5c)/i.test(specifier)) throw new URIError();
      relative = decodeURIComponent(specifier);
    } catch {
      unsupported(file, 'Invalid URL escape or encoded path separator in a relative import.', { line, column });
    }
  }
  // Validate before normalizing. A later ".." must not hide a bad component.
  const raw = posix.dirname(file) + '/' + relative;
  if (raw.includes('\\') || raw.includes('\0') || !raw.isWellFormed()
      || raw.split('/').some(part => fold(part) === '.git' || (platform === 'win32' && invalidWindowsName(part)))) {
    unsupported(file, 'Use a portable relative path with forward slashes inside the working tree.', { line, column });
  }
  const target = posix.normalize(raw).replace(/\/$/, '');
  if (target === '..' || target.startsWith('../')) return [];
  const directory = relative.endsWith('/') || /(?:^|\/)\.\.?$/.test(relative);
  const extensions = types ? [...EXTENSIONS, ...TYPE_EXTENSIONS] : EXTENSIONS;
  const options = [];
  if (!directory) {
    if (!types && isDeclaration(target)) {
      unsupported(file, 'A runtime import cannot load a TypeScript declaration. Reference the implementation or use a type-only import.', { line, column });
    }
    options.push(target);
    const extension = posix.extname(target);
    if ((isTypeScript(file) || types) && REPLACEMENTS.has(extension)) {
      const stem = target.slice(0, -extension.length);
      for (const replacement of REPLACEMENTS.get(extension)) options.push(stem + replacement);
      if (types) options.push(stem + (extension === '.jsx' ? '.d.ts' : '.d' + extension.replace('js', 'ts')));
    }
    if (!EXTENSIONS.includes(extension.toLowerCase())) {
      for (const suffix of extensions) options.push(target + suffix);
    }
  }
  const index = target === '.' ? 'index' : target + '/index';
  for (const suffix of extensions) options.push(index + suffix);
  // A stem such as "helper.d" also creates declaration names indirectly
  // through suffix expansion or a TypeScript ".js" replacement.
  return types ? options : options.filter(path => !isDeclaration(path));
}

export function indexLookup(files) {
  const names = new Map();
  // Check every component. src/UI/a.js and src/ui/b.js collide on a
  // case-insensitive checkout even though neither leaf name is ambiguous.
  for (const file of files.keys()) {
    let prefix = '';
    for (const component of file.split('/')) {
      prefix = prefix ? prefix + '/' + component : component;
      const folded = fold(prefix);
      const known = names.get(folded);
      if (known && known !== prefix) {
        throw new CheckError('case-collision', 'Git paths collide by case or Unicode normalization. Rename one path.', {
          paths: [known, prefix],
        });
      }
      names.set(folded, prefix);
    }
  }
  function regular(file) {
    const mode = files.get(file).mode;
    if (mode !== '100644' && mode !== '100755') {
      unsupported(file, 'Cannot verify imports through a Git symlink, submodule or special entry.');
    }
  }
  function match(paths) {
    for (const path of paths) {
      if (files.has(path)) {
        regular(path);
        return { path, exact: true };
      }
    }
    for (const path of paths) {
      const actual = names.get(fold(path));
      if (actual && files.has(actual)) {
        regular(actual);
        return { path: actual, exact: false };
      }
    }
    // Do not descend into an indexed symlink or submodule, even if the
    // checkout has replaced it with a real directory.
    let ancestor = '';
    for (const component of paths[0].split('/').slice(0, -1)) {
      ancestor = ancestor ? ancestor + '/' + component : component;
      const actual = names.get(fold(ancestor));
      if (actual && files.has(actual)) regular(actual);
    }
    return null;
  }
  return { match, regular };
}

// Probe only names and metadata for references already absent from the index.
// Walking one component at a time preserves real spelling on Windows and
// prevents a symlink to another directory from becoming a lookup root.
export function worktreeProbe(root) {
  const directories = new Map();
  const stats = new Map();
  function names(directory) {
    if (!directories.has(directory)) {
      const result = new Map();
      for (const bytes of readdirSync(directory, { encoding: 'buffer' })) {
        const name = bytes.toString('utf8');
        if (!Buffer.from(name).equals(bytes)) continue;
        const key = fold(name);
        if (!result.has(key)) result.set(key, []);
        result.get(key).push(name);
      }
      directories.set(directory, result);
    }
    return directories.get(directory);
  }
  function probe(path) {
    const components = path.split('/');
    const actual = [];
    let directory = root;
    for (const [i, part] of components.entries()) {
      const matches = names(directory).get(fold(part));
      if (!matches) return null;
      if (matches.length > 1 && !matches.includes(part)) {
        unsupported(path, 'Multiple local paths match this spelling when case is ignored.');
      }
      const name = matches.includes(part) ? part : matches[0];
      actual.push(name);
      directory = join(directory, name);
      if (!stats.has(directory)) stats.set(directory, lstatSync(directory));
      const stat = stats.get(directory);
      if (stat.isSymbolicLink()) unsupported(path, 'Cannot verify a working-tree symlink.');
      if (i === components.length - 1) return stat.isFile() ? actual.join('/') : null;
      if (!stat.isDirectory()) return null;
    }
    return null;
  }
  return paths => {
    let fallback = null;
    try {
      for (const path of paths) {
        const actual = probe(path);
        if (actual === path) return { path, exact: true };
        if (actual && !fallback) fallback = { path: actual, exact: false };
      }
    } catch (error) {
      if (error instanceof CheckError) throw error;
      throw new CheckError('worktree-unavailable', 'Cannot inspect local directory entries. Check permissions and retry.');
    }
    return fallback;
  };
}
