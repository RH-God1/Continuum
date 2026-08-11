/**
 * Explicit local bootstrap/correction for Workspace confirmation authority.
 * Zero network, zero credential access. The operator is independent of any
 * Minds seat and every correction appends a version instead of rewriting.
 */
import { randomUUID } from 'node:crypto';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const contractsModule = await import(
  resolve(projectRoot, 'packages/contracts/dist/src/index.js')
);
const storageModule = await import(
  resolve(projectRoot, 'packages/storage-sqlite/dist/src/index.js')
);
const { UserIdSchema, WorkspaceIdSchema } = contractsModule;
const { ContinuumSQLiteStore } = storageModule;

const fail = (message: string): never => {
  process.stderr.write(`${JSON.stringify({ outcome: 'failed', error: message })}\n`);
  process.exit(2);
};

const options = new Map<string, string>();
const flags = new Set<string>();
for (let index = 3; index < process.argv.length; index += 1) {
  const token = process.argv[index];
  if (token === undefined || !token.startsWith('--')) {
    fail('arguments must use named --flags');
  }
  const name = token ?? fail('argument name is missing');
  if (name === '--confirm-workspace-operator-binding') {
    flags.add(name);
    continue;
  }
  const value = process.argv[index + 1];
  const optionValue = value ?? fail(`missing value for ${name}`);
  if (optionValue.startsWith('--') || options.has(name)) {
    fail(`missing or duplicate value for ${name}`);
  }
  options.set(name, optionValue);
  index += 1;
}

const command = process.argv[2] ?? 'show';
const databasePath = process.env['CONTINUUM_DB_PATH'];
const journalAnchorPath = process.env['CONTINUUM_JOURNAL_ANCHOR_PATH'];
if (
  databasePath === undefined ||
  journalAnchorPath === undefined ||
  !isAbsolute(databasePath) ||
  !isAbsolute(journalAnchorPath)
) {
  fail(
    'CONTINUUM_DB_PATH and CONTINUUM_JOURNAL_ANCHOR_PATH must be configured absolute paths',
  );
}
const workspaceId = WorkspaceIdSchema.parse(options.get('--workspace'));
const store = ContinuumSQLiteStore.open({ databasePath, journalAnchorPath });
try {
  if (store.status().mode !== 'READ_WRITE') {
    fail('the Continuum authority pair did not open READ_WRITE');
  }
  const current = store.getActiveWorkspaceOperatorBinding(workspaceId);
  if (command === 'show') {
    process.stdout.write(
      `${JSON.stringify({
        outcome: 'shown',
        workspaceId,
        binding: current,
        bindingCount: store.listWorkspaceOperatorBindings(workspaceId).length,
        independentOfMindsSeat: true,
        networkCalls: 0,
      }, null, 2)}\n`,
    );
    process.exitCode = current === null ? 3 : 0;
  } else if (command === 'bind') {
    if (!flags.has('--confirm-workspace-operator-binding')) {
      fail('bind requires --confirm-workspace-operator-binding');
    }
    const operatorUserId = UserIdSchema.parse(options.get('--operator'));
    const reason = options.get('--reason') ?? 'operator-confirmed local binding';
    const supersedes = options.get('--supersedes') ?? null;
    if (current !== null && current.operatorUserId === operatorUserId) {
      process.stdout.write(
        `${JSON.stringify({
          outcome: 'already_bound',
          binding: current,
          appended: false,
          networkCalls: 0,
        }, null, 2)}\n`,
      );
    } else {
      if ((current?.bindingId ?? null) !== supersedes) {
        fail(
          current === null
            ? 'the first binding must omit --supersedes'
            : `a correction must pass --supersedes ${current.bindingId}`,
        );
      }
      const binding = store.recordWorkspaceOperatorBinding({
        protocol: 'continuum.workspace-operator-binding.v1',
        bindingId: `wob_${randomUUID()}`,
        bindingVersion: (current?.bindingVersion ?? 0) + 1,
        workspaceId,
        operatorUserId,
        supersedesBindingId: current?.bindingId ?? null,
        boundAt: new Date().toISOString(),
        reason,
      });
      process.stdout.write(
        `${JSON.stringify({
          outcome: 'bound',
          binding,
          appended: true,
          networkCalls: 0,
        }, null, 2)}\n`,
      );
    }
  } else {
    fail('usage: workspace-operator <show|bind> --workspace <wsp_...> [bind flags]');
  }
} finally {
  store.close();
}
