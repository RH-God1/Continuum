import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  realpathSync,
  readFileSync,
  writeFileSync
} from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function argument(name: string): string {
  const index = process.argv.indexOf(name);
  const value = index < 0 ? undefined : process.argv[index + 1];
  if (value === undefined || value.startsWith('--')) {
    throw new Error(`Missing required ${name} value.`);
  }
  return value;
}

function git(source: string, args: readonly string[], encoding: 'utf8'): string;
function git(source: string, args: readonly string[], encoding: 'buffer'): Buffer;
function git(
  source: string,
  args: readonly string[],
  encoding: 'utf8' | 'buffer'
): string | Buffer {
  const result = spawnSync('git', args, {
    cwd: source,
    encoding: encoding === 'utf8' ? 'utf8' : null,
    maxBuffer: 1024 * 1024 * 1024
  });
  if (result.status !== 0) {
    throw new Error(
      `git ${args.join(' ')} failed: ${String(result.stderr).trim()}`
    );
  }
  return result.stdout;
}

const source = realpathSync(resolve(argument('--source')));
const expectedCommit = argument('--expected-commit');
const output = resolve(argument('--output'));
const sourceRelativeToTemp = relative(resolve(projectRoot, '.agent-tmp'), source);
if (
  sourceRelativeToTemp.startsWith('..') ||
  resolve(projectRoot, '.agent-tmp') === source
) {
  throw new Error('Baseline source must be an isolated clone below .agent-tmp/.');
}
const outputRelative = relative(resolve(projectRoot, 'docs/diel-baseline'), output);
if (outputRelative.startsWith('..')) {
  throw new Error('Baseline evidence output must stay below docs/diel-baseline/.');
}

const commit = git(source, ['rev-parse', 'HEAD'], 'utf8').trim();
if (commit !== expectedCommit) {
  throw new Error(`Source commit ${commit} does not match ${expectedCommit}.`);
}
const status = git(
  source,
  ['status', '--porcelain=v1', '--untracked-files=no'],
  'utf8'
).trim();
if (status !== '') {
  throw new Error('Tracked source files changed after checkout; baseline refused.');
}

const tree = git(source, ['rev-parse', 'HEAD^{tree}'], 'utf8').trim();
const archive = git(source, ['archive', '--format=tar', 'HEAD'], 'buffer');
const archiveSha256 = createHash('sha256').update(archive).digest('hex');
const entries = git(
  source,
  ['ls-tree', '-r', '-z', '--full-tree', 'HEAD'],
  'utf8'
)
  .split('\0')
  .filter((entry) => entry.length > 0)
  .map((entry) => {
    const tab = entry.indexOf('\t');
    if (tab < 0) throw new Error(`Malformed git ls-tree entry: ${entry}`);
    const [mode, type, object] = entry.slice(0, tab).split(' ');
    const path = entry.slice(tab + 1);
    if (mode === undefined || type !== 'blob' || object === undefined) {
      throw new Error(`Unsupported git ls-tree entry: ${entry}`);
    }
    const bytes = git(source, ['cat-file', 'blob', object], 'buffer');
    return {
      path,
      mode,
      git_blob_sha1: object,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      bytes: bytes.length
    };
  });

const document = `${JSON.stringify(
  {
    schema_version: 'continuum-diel-source-hashes.v1',
    source_commit: commit,
    source_tree: tree,
    source_archive_sha256: archiveSha256,
    hash_algorithm: 'sha256',
    tracked_file_count: entries.length,
    files: entries
  },
  null,
  2
)}\n`;

if (existsSync(output)) {
  if (readFileSync(output, 'utf8') !== document) {
    throw new Error('Existing baseline evidence differs; replacement is refused.');
  }
} else {
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, document, { encoding: 'utf8', flag: 'wx' });
}

console.log(
  JSON.stringify(
    {
      outcome: 'captured',
      source_commit: commit,
      source_tree: tree,
      source_archive_sha256: archiveSha256,
      tracked_file_count: entries.length,
      output
    },
    null,
    2
  )
);

