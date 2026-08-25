/**
 * Where a dev instance may keep its authority pair.
 *
 * Learned at cost on 2026-08-26: `dev-instance-main --data ""` resolved the
 * empty string to the current directory — the canonical repository root —
 * and created `db/` and `anchor/` there. The live-path refusal list did its
 * job (nothing under `data/live` or the external anchor directory was
 * touched), but "not the live pair" is too weak a rule for a process that
 * creates SQLite files. A dev data root must be explicitly dev-scoped:
 * inside `.agent-tmp/`, inside `data/dev/`, or inside the OS temp directory.
 * Anything else — the repository root above all — fails closed.
 *
 * Pure: no filesystem access, so it is unit-tested without a built tree.
 */
import { isAbsolute, resolve, sep } from 'node:path';

export type DevDataRootVerdict =
  | { readonly ok: true; readonly dataRoot: string }
  | {
      readonly ok: false;
      readonly reason:
        | 'empty'
        | 'project_root'
        | 'not_dev_scoped'
        | 'canonical_live_path';
      readonly dataRoot: string;
    };

export const FORBIDDEN_DEV_DATA_ROOT_FRAGMENTS: readonly string[] = [
  `${sep}data${sep}live`,
  `${sep}Backups${sep}Continuum${sep}journal-anchors`,
];

const within = (root: string, candidate: string): boolean =>
  candidate === root || candidate.startsWith(`${root}${sep}`);

export const classifyDevDataRoot = (input: {
  readonly rawDataRoot: string | null | undefined;
  readonly projectRoot: string;
  readonly osTempRoot: string;
  readonly cwd: string;
}): DevDataRootVerdict => {
  const raw = (input.rawDataRoot ?? '').trim();
  if (raw.length === 0) return { ok: false, reason: 'empty', dataRoot: '' };
  const dataRoot = isAbsolute(raw) ? resolve(raw) : resolve(input.cwd, raw);
  for (const fragment of FORBIDDEN_DEV_DATA_ROOT_FRAGMENTS) {
    if (dataRoot.includes(fragment)) {
      return { ok: false, reason: 'canonical_live_path', dataRoot };
    }
  }
  if (dataRoot === resolve(input.projectRoot)) {
    return { ok: false, reason: 'project_root', dataRoot };
  }
  const projectRoot = resolve(input.projectRoot);
  const allowed =
    within(resolve(projectRoot, '.agent-tmp'), dataRoot) ||
    within(resolve(projectRoot, 'data', 'dev'), dataRoot) ||
    within(resolve(input.osTempRoot), dataRoot) ||
    // A linked worktree keeps its own `.agent-tmp`; any path whose segments
    // include `.agent-tmp` is a task-temporary location by convention.
    dataRoot.split(sep).includes('.agent-tmp');
  return allowed
    ? { ok: true, dataRoot }
    : { ok: false, reason: 'not_dev_scoped', dataRoot };
};
