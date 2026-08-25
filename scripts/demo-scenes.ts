/**
 * Runnable demo scenes (R3 §7 W5a): a repo reviewer runs exactly what the
 * video shows. `pnpm demo:scene1|2|3 -- [args]`.
 *
 *   1  continuity story on a dev instance (deterministic engine, disclosed):
 *      seed → airlock → confirm → settle → dependent card opens itself →
 *      correction → full stop → restart → card still ready → confirm →
 *      result + egress receipt → credits → one-command ancestry.
 *      Delegates to `scripts/creator-demo-dry-run.ts` (zero Minds-side cost).
 *   2  autonomy with confirm + refusal (R3 §7 W4): the same dry run in
 *      scene-2 mode — standing authorization → dependency settles → the
 *      follow-up preparer fires at the derived due time and prepares from
 *      CURRENT authority (a correction recorded after the authorization is
 *      in the manifest) → the human confirms the agent's manifest → the
 *      newsletter follow-up is refused by a declared constraint → restart
 *      keeps every state (all derived). Scene 2 stays removable at the cut
 *      checkpoint.
 *   3  one-command ancestry of an output — delegates to `scripts/ancestry.ts`
 *      with the remaining arguments.
 *
 * Exit codes are passed through from the delegated script.
 */
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('..', import.meta.url)).replace(
  /\/+$/u,
  '',
);
const [scene, ...rest] = process.argv.slice(2);

const delegate = (script: string, args: readonly string[]): never => {
  const result = spawnSync(process.execPath, [join(projectRoot, script), ...args], {
    cwd: projectRoot,
    stdio: 'inherit',
  });
  process.exit(result.status ?? 1);
};

switch (scene) {
  case '1':
    delegate('scripts/creator-demo-dry-run.ts', rest);
    break;
  case '2':
    // Autonomy with confirm + refusal: the dry run in scene-2 mode seeds the
    // standing authorizations, the grant and the forbidding constraint; the
    // follow-up preparer fires at the derived due time; the human confirms
    // the agent's manifest; the newsletter follow-up is refused; a restart
    // proves every state is derived. Deterministic engine, disclosed.
    delegate('scripts/creator-demo-dry-run.ts', ['--scene', '2', ...rest]);
    break;
  case '3':
    delegate('scripts/ancestry.ts', rest);
    break;
  default:
    console.error('usage: node scripts/demo-scenes.ts <1|2|3> [args…]');
    process.exit(1);
}
