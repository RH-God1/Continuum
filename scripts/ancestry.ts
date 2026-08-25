/**
 * `pnpm demo:scene3 -- --workspace <wsp_…> --action <acn_…>` (or `--latest`)
 *
 * The one-command ancestry inspection (R3 §7 W5a scene 3): read-only GETs
 * against a running Continuum API, printed as one deterministic report.
 * No writes, no Broker, no SQLite. `--json` prints the model instead.
 *
 * Defaults: `--base http://127.0.0.1:8787`; workspace from `--workspace` or
 * `CONTINUUM_WORKSPACE_ID`. Exit 0 on success, 2 on usage error, 1 on any
 * read failure (the failure is printed, never masked).
 */
import process from 'node:process';

import {
  buildAncestry,
  fetchAncestryViews,
  findLatestSettledActionId,
  renderAncestry,
} from './lib/ancestry.ts';

const usage = (): never => {
  console.error(
    'usage: node scripts/ancestry.ts [--base http://127.0.0.1:8787] --workspace wsp_… (--action acn_… | --latest) [--json]',
  );
  process.exit(2);
};

const args = process.argv.slice(2);
const option = (name: string): string | null => {
  const index = args.indexOf(name);
  if (index === -1) return null;
  const value = args[index + 1];
  return value === undefined || value.startsWith('--') ? null : value;
};
const flag = (name: string): boolean => args.includes(name);

const base = option('--base') ?? 'http://127.0.0.1:8787';
const workspaceId = option('--workspace') ?? process.env['CONTINUUM_WORKSPACE_ID'] ?? null;
const explicitAction = option('--action');
if (workspaceId === null || !/^wsp_[0-9a-f-]{36}$/u.test(workspaceId)) usage();
if (explicitAction === null && !flag('--latest')) usage();
if (explicitAction !== null && !/^acn_[0-9a-f-]{36}$/u.test(explicitAction)) usage();

const main = async (): Promise<void> => {
  const actionId =
    explicitAction ?? (await findLatestSettledActionId(base, workspaceId as string));
  if (actionId === null) {
    console.error(
      JSON.stringify({ outcome: 'ancestry_no_settled_output', workspaceId }),
    );
    process.exit(1);
  }
  const model = buildAncestry(
    await fetchAncestryViews(base, workspaceId as string, actionId),
  );
  if (flag('--json')) {
    console.log(JSON.stringify({ outcome: 'ancestry', model }, null, 2));
  } else {
    process.stdout.write(renderAncestry(model));
  }
};

main().catch((error: unknown) => {
  console.error(
    JSON.stringify({
      outcome: 'ancestry_failed',
      error: error instanceof Error ? error.message : String(error),
    }),
  );
  process.exit(1);
});
