/**
 * Runnable demo scenes (R3 §7 W5a): a repo reviewer runs exactly what the
 * video shows. `pnpm demo:scene1|2|3 -- [args]`.
 *
 *   1  continuity story on a dev instance (deterministic engine, disclosed):
 *      seed → airlock → confirm → settle → dependent card opens itself →
 *      correction → full stop → restart → card still ready → confirm →
 *      result + egress receipt → credits → one-command ancestry.
 *      Delegates to `scripts/creator-demo-dry-run.ts` (zero Minds-side cost).
 *   2  autonomy-with-confirm + refusal beat — PENDING W4 (R3 §7): until the
 *      clock-fired autonomous prepare lands, this exits 2 with a
 *      machine-readable `scene_pending` record. Scene 2 is removable at the
 *      cut checkpoint; nothing here pretends otherwise (E4).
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
    console.log(
      JSON.stringify(
        {
          outcome: 'scene_pending',
          scene: 2,
          workstream: 'W4',
          reason:
            'clock-fired autonomous prepare, the human confirmation beat and the refusal beat are not built yet (R3 §7 W4); scene 2 is removable at the cut checkpoint',
          disclosure: 'E4',
        },
        null,
        2,
      ),
    );
    process.exit(2);
    break;
  case '3':
    delegate('scripts/ancestry.ts', rest);
    break;
  default:
    console.error('usage: node scripts/demo-scenes.ts <1|2|3> [args…]');
    process.exit(1);
}
