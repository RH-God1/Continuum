/**
 * Gate build-plan derivation (owner-approved 2026-08-25, RC1-W2.3).
 *
 * The desktop builder binds its bundle to an authoritative root that must
 * own its `.git` DIRECTORY (anti-tamper boundary in
 * `scripts/lib/product-identity.ts`). A linked git worktree has a `.git`
 * regular file pointing at the canonical repository, so desktop build
 * evidence is structurally non-producible there — by design, not by defect.
 *
 * This helper decides, from the filesystem alone (no environment variable,
 * so a canonical checkout can never be talked into skipping), whether the
 * gate's build step produces desktop build evidence:
 *
 * - `.git` is a directory  → full `pnpm run build` (workspace + secret
 *   broker + desktop bundle); `desktopBuildEvidence: 'executed'`.
 * - `.git` is a regular file → workspace + secret broker builds only;
 *   `desktopBuildEvidence: 'skipped_linked_worktree'`, reported loudly and
 *   machine-readably by the gate. Builder coverage in this mode comes from
 *   the git-initialized fixture repositories in
 *   `tests/desktop-launcher.test.ts`, which own real `.git` directories.
 *
 * The canonical RC gate (W4.3) must observe `desktopBuildEvidence:
 * 'executed'`; the dev worktree gate observes the skip record instead.
 */
import { lstatSync } from 'node:fs';
import { join } from 'node:path';

export type DesktopBuildEvidence = 'executed' | 'skipped_linked_worktree';

export interface GateBuildPlan {
  readonly desktopBuildEvidence: DesktopBuildEvidence;
  readonly buildSteps: readonly (readonly [string, readonly string[]])[];
}

export const deriveGateBuildPlan = (projectRoot: string): GateBuildPlan => {
  const gitState = lstatSync(join(projectRoot, '.git'), {
    throwIfNoEntry: false,
  });
  if (gitState !== undefined && gitState.isFile()) {
    return Object.freeze({
      desktopBuildEvidence: 'skipped_linked_worktree',
      buildSteps: Object.freeze([
        Object.freeze([
          'pnpm',
          Object.freeze(['-r', '--workspace-concurrency=1', 'build']),
        ] as const),
        Object.freeze(['node', Object.freeze(['scripts/build-secret-broker.ts'])] as const),
      ]),
    });
  }
  return Object.freeze({
    desktopBuildEvidence: 'executed',
    buildSteps: Object.freeze([
      Object.freeze(['pnpm', Object.freeze(['run', 'build'])] as const),
    ]),
  });
};
