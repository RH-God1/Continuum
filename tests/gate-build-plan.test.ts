import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { deriveGateBuildPlan } from '../scripts/lib/gate-build-plan.ts';

const scratchRoots: string[] = [];
const scratch = (name: string): string => {
  const root = mkdtempSync(join(tmpdir(), `continuum-gate-plan-${name}-`));
  scratchRoots.push(root);
  return root;
};
test.after(() => {
  for (const root of scratchRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a linked worktree (.git file) skips desktop build evidence loudly', () => {
  const root = scratch('worktree');
  writeFileSync(join(root, '.git'), 'gitdir: /somewhere/else/.git/worktrees/x\n');
  const plan = deriveGateBuildPlan(root);
  assert.equal(plan.desktopBuildEvidence, 'skipped_linked_worktree');
  const flattened = plan.buildSteps.map(([cmd, args]) => [cmd, ...args].join(' '));
  assert.ok(
    !flattened.some((step) => step.includes('build-desktop-app')),
    'no direct desktop-build step in a linked worktree',
  );
  assert.ok(
    !flattened.includes('pnpm run build'),
    'the aggregate build script (which chains the desktop builder) must not run',
  );
  assert.deepEqual(flattened, [
    'pnpm -r --workspace-concurrency=1 build',
    'node scripts/build-secret-broker.ts',
  ]);
});

test('a repository owning its .git directory executes the full build', () => {
  const root = scratch('canonical');
  mkdirSync(join(root, '.git'));
  const plan = deriveGateBuildPlan(root);
  assert.equal(plan.desktopBuildEvidence, 'executed');
  assert.deepEqual(
    plan.buildSteps.map(([cmd, args]) => [cmd, ...args].join(' ')),
    ['pnpm run build'],
  );
});

test('a missing .git entry is treated as executed, never as a silent skip', () => {
  // A tarball export has no .git at all; the builder itself will then fail
  // closed on its own git validation rather than the gate quietly reducing
  // scope.
  const root = scratch('exported');
  const plan = deriveGateBuildPlan(root);
  assert.equal(plan.desktopBuildEvidence, 'executed');
});
