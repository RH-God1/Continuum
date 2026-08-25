import assert from 'node:assert/strict';
import test from 'node:test';
import { sep } from 'node:path';

import { classifyDevDataRoot } from '../scripts/lib/dev-data-root.ts';

/**
 * Regression for the 2026-08-26 stray instance: an empty `--data` must never
 * again resolve to the repository root, and a dev data root must be
 * explicitly dev-scoped. Pure function, no filesystem, no built tree needed.
 */

const projectRoot = `${sep}repo${sep}continuum`;
const osTempRoot = `${sep}var${sep}folders${sep}tmp`;
const cwd = projectRoot;

test('an empty or blank --data fails closed as "empty" (never the cwd)', () => {
  for (const raw of ['', '   ', null, undefined]) {
    const verdict = classifyDevDataRoot({ rawDataRoot: raw, projectRoot, osTempRoot, cwd });
    assert.equal(verdict.ok, false);
    assert.equal(verdict.ok === false && verdict.reason, 'empty');
  }
});

test('the repository root itself is refused', () => {
  for (const raw of ['.', projectRoot, `${projectRoot}${sep}`]) {
    const verdict = classifyDevDataRoot({ rawDataRoot: raw, projectRoot, osTempRoot, cwd });
    assert.equal(verdict.ok, false, raw);
    assert.equal(verdict.ok === false && verdict.reason, 'project_root', raw);
  }
});

test('non-dev-scoped locations inside the repository are refused', () => {
  for (const raw of ['docs', `${projectRoot}${sep}apps${sep}api`, 'data', `${projectRoot}${sep}data${sep}prod`]) {
    const verdict = classifyDevDataRoot({ rawDataRoot: raw, projectRoot, osTempRoot, cwd });
    assert.equal(verdict.ok, false, raw);
    assert.equal(verdict.ok === false && verdict.reason, 'not_dev_scoped', raw);
  }
});

test('canonical live paths are refused before anything else', () => {
  const live = `${projectRoot}${sep}data${sep}live`;
  const anchors = `${sep}Users${sep}x${sep}Backups${sep}Continuum${sep}journal-anchors${sep}pair`;
  for (const raw of [live, anchors]) {
    const verdict = classifyDevDataRoot({ rawDataRoot: raw, projectRoot, osTempRoot, cwd });
    assert.equal(verdict.ok === false && verdict.reason, 'canonical_live_path', raw);
  }
});

test('.agent-tmp, data/dev and the OS temp directory are accepted, relative or absolute', () => {
  const accepted = [
    `.agent-tmp${sep}RC1-W3.6${sep}dry-run-x`,
    `${projectRoot}${sep}.agent-tmp${sep}x`,
    `data${sep}dev`,
    `${projectRoot}${sep}data${sep}dev${sep}instance`,
    `${osTempRoot}${sep}continuum-minds-smoke-abc`,
    `${sep}elsewhere${sep}worktree${sep}.agent-tmp${sep}run`,
  ];
  for (const raw of accepted) {
    const verdict = classifyDevDataRoot({ rawDataRoot: raw, projectRoot, osTempRoot, cwd });
    assert.equal(verdict.ok, true, raw);
  }
});
