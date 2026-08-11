import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import {
  chmodSync,
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  findExecutableOnPath,
  resolveNestedPnpm,
} from '../scripts/lib/nested-pnpm.ts';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const scratchRoot = resolve(projectRoot, '.agent-tmp');
mkdirSync(scratchRoot, { recursive: true });
const scratch = mkdtempSync(join(scratchRoot, 'nested-pnpm-'));
const fakeNode = '/fake/bin/node';

after(() => {
  rmSync(scratch, { recursive: true, force: true });
});

test('npm_execpath naming a pnpm JS CLI re-enters it through Node', () => {
  const cli = join(scratch, 'pnpm.cjs');
  writeFileSync(cli, '// stand-in pnpm CLI\n');
  const resolved = resolveNestedPnpm({ npm_execpath: cli, PATH: '' }, fakeNode);
  assert.equal(resolved.source, 'npm_execpath');
  assert.equal(resolved.command, fakeNode);
  assert.deepEqual([...resolved.leadingArgs], [cli]);
});

test('npm_execpath naming a native pnpm binary is spawned directly', () => {
  const binDir = join(scratch, 'native');
  mkdirSync(binDir, { recursive: true });
  const cli = join(binDir, 'pnpm');
  writeFileSync(cli, '#!/bin/sh\n');
  chmodSync(cli, 0o755);
  const resolved = resolveNestedPnpm({ npm_execpath: cli, PATH: '' }, fakeNode);
  assert.equal(resolved.source, 'npm_execpath');
  assert.equal(resolved.command, cli);
  assert.deepEqual([...resolved.leadingArgs], []);
});

test('a non-pnpm npm_execpath is ignored in favor of corepack on PATH', () => {
  const npmCli = join(scratch, 'npm-cli.js');
  writeFileSync(npmCli, '// npm, not pnpm\n');
  const pathDir = join(scratch, 'path-with-corepack');
  mkdirSync(pathDir, { recursive: true });
  const corepack = join(pathDir, 'corepack');
  writeFileSync(corepack, '#!/bin/sh\n');
  chmodSync(corepack, 0o755);
  const resolved = resolveNestedPnpm(
    { npm_execpath: npmCli, PATH: pathDir },
    fakeNode,
  );
  assert.equal(resolved.source, 'corepack');
  assert.equal(resolved.command, corepack);
  assert.deepEqual([...resolved.leadingArgs], ['pnpm']);
});

test('a dangling pnpm npm_execpath falls through instead of spawning a ghost', () => {
  const missing = join(scratch, 'gone', 'pnpm.cjs');
  const resolved = resolveNestedPnpm({ npm_execpath: missing, PATH: '' }, fakeNode);
  assert.notEqual(resolved.source, 'npm_execpath');
});

test('with no npm_execpath and no corepack the original bare fallback survives', () => {
  const resolved = resolveNestedPnpm({ PATH: join(scratch, 'empty-path') }, fakeNode);
  assert.equal(resolved.source, 'path_pnpm');
  assert.equal(resolved.command, 'pnpm');
});

test('findExecutableOnPath refuses non-executable files', () => {
  const pathDir = join(scratch, 'path-with-plain-file');
  mkdirSync(pathDir, { recursive: true });
  const plain = join(pathDir, 'corepack');
  writeFileSync(plain, 'not executable\n');
  chmodSync(plain, 0o644);
  assert.equal(findExecutableOnPath({ PATH: pathDir }, 'corepack'), null);
});
