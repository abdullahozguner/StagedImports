#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { CheckError } from './lib/errors.mjs';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const help = [
  'StagedImports ' + version + '  |  Check relative imports against the Git index.',
  '',
  '  node cli.mjs [--all] [--json]',
  '  node cli.mjs --help | --version',
  '',
  '  Default     Check staged JS/TS sources and imports affected by removals.',
  '  --all       Check every supported source in the index.',
  '  --json      Emit one versioned JSON report on stdout.',
  '',
  'Exit 0 clean, 1 findings, 2 incomplete scan or invalid usage.',
  'Run from anywhere in a Git working tree. No project code is executed.',
].join('\n');

function quote(value) {
  return JSON.stringify(value).replace(/[\u007f-\u009f\u2028-\u202e\u2066-\u2069]/g,
    character => '\\u' + character.charCodeAt(0).toString(16).padStart(4, '0'));
}

function location(item) {
  if (!item.file) return '';
  return quote(item.file) + (item.line ? ':' + item.line + ':' + item.column : '') + ' ';
}

function text(report) {
  if (report.error) {
    const { error } = report;
    const paths = error.paths ? ' ' + error.paths.map(quote).join(' / ') : '';
    return 'StagedImports [' + error.code + '] ' + location(error) + error.message + paths;
  }
  const lines = [];
  for (const item of report.findings) {
    const target = item.path === null ? '' : ' -> ' + quote(item.path);
    lines.push(location(item) + '[' + item.code + '] ' + item.kind + ' ' + quote(item.specifier) + target);
    lines.push('  ' + item.hint);
  }
  if (lines.length) lines.push('');
  lines.push('StagedImports (' + report.mode + ')  |  Files checked ' + report.filesChecked
    + '  |  Relative imports checked ' + report.importsChecked + '  |  Findings ' + report.findings.length);
  return lines.join('\n');
}

async function run(args) {
  const json = args.includes('--json');
  const all = args.includes('--all');
  const base = { schemaVersion: 1, version, mode: all ? 'all' : 'staged' };
  if (args.length === 1 && ['-h', '--help'].includes(args[0])) {
    console.log(help);
    return;
  }
  if (args.length === 1 && ['-v', '--version'].includes(args[0])) {
    console.log(version);
    return;
  }
  let report;
  try {
    if (args.some(arg => !['--json', '--all'].includes(arg)) || new Set(args).size !== args.length) {
      throw new CheckError('usage', 'Invalid options. Run node cli.mjs --help for usage.');
    }
    if (Number(process.versions.node.split('.')[0]) < 22) {
      throw new CheckError('node-version', 'StagedImports requires Node.js 22 or newer.');
    }
    const { check } = await import('./lib/check.mjs');
    const result = check(process.cwd(), all);
    report = { ...base, status: result.findings.length ? 'findings' : 'clean', ...result };
    process.exitCode = result.findings.length ? 1 : 0;
  } catch (error) {
    const diagnostic = error instanceof CheckError
      ? error.diagnostic
      : { code: 'internal-error', message: 'Check failed unexpectedly. Verify the installation and repository.' };
    report = { ...base, status: 'error', findings: [], error: diagnostic };
    process.exitCode = 2;
  }
  if (json) console.log(quote(report));
  else if (report.error) console.error(text(report));
  else console.log(text(report));
}

await run(process.argv.slice(2));
