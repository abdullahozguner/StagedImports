// Only these messages and explicitly selected fields can cross the CLI boundary.
// Raw syntax errors and Git diagnostics can contain source lines, URLs or paths.
export class CheckError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.diagnostic = { code, message, ...details };
  }
}

export function decode(bytes, code = 'invalid-filename', file) {
  try {
    // Preserve a BOM in a path. Strip the optional UTF-8 signature from source.
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: !file }).decode(bytes);
  } catch {
    throw new CheckError(code, file ? 'Expected UTF-8 source.' : 'Expected UTF-8 Git paths.',
      file ? { file } : {});
  }
}

export function requireFormat(condition) {
  if (!condition) {
    throw new CheckError('git-output', 'Unexpected Git output. Check the Git version and repository.');
  }
}
