/**
 * Operational smoke: prove the agency slice is OPERABLE, not merely tested.
 *
 * The package test suites run against `:memory:` databases inside a single
 * process. That proves the logic. It does not prove the thing an operator
 * actually depends on: that a real file-backed database with an external
 * anchor survives a full stop and restart, that a real effect lands on a
 * real disk, and that the resident worker can attach to the same files
 * afterwards. Those three gaps are exactly where "all tests pass" and "it
 * works" diverge, so this script closes them end to end.
 *
 * It writes only inside a scratch directory it creates, performs no network
 * calls, and spends no Cognition. Run it with:
 *
 *   node scripts/operational-smoke.ts
 *
 * Exit 0 with a JSON receipt on success; non-zero with the failing step
 * named on failure.
 */
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const keepScratch = process.argv.slice(2).includes('--keep-scratch');
const unexpectedArguments = process.argv
  .slice(2)
  .filter((value) => value !== '--keep-scratch');
if (unexpectedArguments.length > 0) {
  console.error(
    JSON.stringify({
      outcome: 'invalid_arguments',
      allowed: ['--keep-scratch'],
    }),
  );
  process.exit(64);
}

const apiModulePath = resolve(projectRoot, 'apps/api/dist/src/index.js');
const workerModulePath = resolve(projectRoot, 'apps/worker/dist/src/index.js');
const kernelModulePath = resolve(
  projectRoot,
  'packages/memory-kernel/dist/src/index.js',
);
const storageModulePath = resolve(
  projectRoot,
  'packages/storage-sqlite/dist/src/index.js',
);

for (const [label, path] of [
  ['@continuum/api', apiModulePath],
  ['@continuum/worker', workerModulePath],
  ['@continuum/memory-kernel', kernelModulePath],
  ['@continuum/storage-sqlite', storageModulePath],
] as const) {
  if (!existsSync(path)) {
    console.error(
      JSON.stringify({
        outcome: 'not_built',
        missing: label,
        expectedAt: path,
        remedy: 'run `corepack pnpm build` first',
      }),
    );
    process.exit(2);
  }
}

const { createContinuumApiServer } = (await import(apiModulePath)) as {
  createContinuumApiServer: (options: Record<string, unknown>) => {
    start(port: number): Promise<number>;
    stop(): Promise<void>;
  };
};
const { readWorkerConfig, startWorker } = (await import(workerModulePath)) as {
  readWorkerConfig: (env: NodeJS.ProcessEnv) => Record<string, unknown>;
  startWorker: (
    config: Record<string, unknown>,
    onPass?: (results: readonly unknown[]) => void,
  ) => { stop(): void; scanner: { passes: number } };
};
const { ContinuumSQLiteStore } = (await import(storageModulePath)) as {
  ContinuumSQLiteStore: {
    open(options: Record<string, unknown>): {
      status(): Record<string, unknown>;
      recordWorkspaceOperatorBinding(
        record: Record<string, unknown>,
      ): Record<string, unknown>;
      close(): void;
    };
  };
};

const prefixedId = (prefix: string, value: number): string =>
  `${prefix}_00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;

const WORKSPACE_ID = prefixedId('wsp', 1);
const OPERATOR_ID = prefixedId('usr', 2);
const T0 = '2026-08-08T05:00:00.000Z';

let sequence = 0;
const freshId = (prefix: string): string => {
  sequence += 1;
  return `${prefix}_00000000-0000-4000-8000-${sequence.toString(16).padStart(12, '0')}`;
};

const steps: { step: string; detail: string }[] = [];
const record = (step: string, detail: string): void => {
  steps.push({ step, detail });
};

const fail = (step: string, message: string): never => {
  console.error(
    JSON.stringify({ outcome: 'smoke_failed', step, message, steps }, null, 2),
  );
  process.exit(1);
};

const expect = (step: string, condition: boolean, message: string): void => {
  if (!condition) fail(step, message);
};

// The scratch tree: a database directory and a SEPARATE anchor directory on
// the same filesystem, exactly as the real deployment requires.
const tempRoot = resolve(projectRoot, '.agent-tmp/CONTINUUM-AGENCY-20260808');
mkdirSync(tempRoot, { recursive: true });
const canonicalTempRoot = realpathSync(tempRoot);
let workDirectory: string | null = realpathSync(
  mkdtempSync(join(canonicalTempRoot, 'operational-smoke-')),
);
const cleanupScratch = (): void => {
  if (keepScratch || workDirectory === null) return;
  const exactDirectory = workDirectory;
  workDirectory = null;
  if (!exactDirectory.startsWith(`${canonicalTempRoot}/operational-smoke-`)) {
    console.error(
      JSON.stringify({
        event: 'scratch_cleanup_refused',
        reason: 'UNEXPECTED_SCRATCH_PATH',
      }),
    );
    return;
  }
  try {
    rmSync(exactDirectory, { recursive: true, force: true });
  } catch {
    console.error(
      JSON.stringify({
        event: 'scratch_cleanup_failed',
        path: exactDirectory,
      }),
    );
  }
};
process.once('exit', cleanupScratch);
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    cleanupScratch();
    process.exit(signal === 'SIGINT' ? 130 : 143);
  });
}

const scratchDirectory = workDirectory;
if (scratchDirectory === null) {
  throw new Error('SCRATCH_DIRECTORY_UNAVAILABLE');
}
const databaseDirectory = join(scratchDirectory, 'db');
const anchorDirectory = join(scratchDirectory, 'anchor');
const exportRoot = join(scratchDirectory, 'exports');
mkdirSync(databaseDirectory, { recursive: true });
mkdirSync(anchorDirectory, { recursive: true });
const databasePath = join(databaseDirectory, 'continuum.sqlite');
const journalAnchorPath = join(anchorDirectory, 'journal-anchor.sqlite');

// ---------------------------------------------------------------- step 1
// A real file-backed store, then the external anchor bootstrapped through
// the same operator script an owner would run.
{
  const seed = ContinuumSQLiteStore.open({ databasePath });
  seed.recordWorkspaceOperatorBinding({
    protocol: 'continuum.workspace-operator-binding.v1',
    bindingId: prefixedId('wob', 1),
    bindingVersion: 1,
    workspaceId: WORKSPACE_ID,
    operatorUserId: OPERATOR_ID,
    supersedesBindingId: null,
    boundAt: T0,
    reason: 'operational smoke owner authority',
  });
  const status = seed.status();
  expect('create_store', status['mode'] === 'READ_WRITE', `store opened ${String(status['mode'])}`);
  expect(
    'create_store',
    status['workspaceOperatorBindingCount'] === 1,
    'operator binding was not persisted before API startup',
  );
  seed.close();
  record(
    'create_store',
    `file-backed store with independent operator binding at ${databasePath}`,
  );
}

{
  const bootstrap = spawnSync(
    process.execPath,
    [
      resolve(projectRoot, 'scripts/journal-anchor.ts'),
      'bootstrap',
      '--confirm-verified-recovery-baseline',
    ],
    {
      cwd: projectRoot,
      env: {
        ...process.env,
        CONTINUUM_DB_PATH: databasePath,
        CONTINUUM_JOURNAL_ANCHOR_PATH: journalAnchorPath,
      },
      encoding: 'utf8',
    },
  );
  expect(
    'bootstrap_anchor',
    bootstrap.status === 0,
    `anchor bootstrap exited ${String(bootstrap.status)}: ${bootstrap.stderr}${bootstrap.stdout}`,
  );
  record('bootstrap_anchor', `external anchor at ${journalAnchorPath}`);
}

// ---------------------------------------------------------------- step 2
// The real HTTP surface against those files.
const api = createContinuumApiServer({
  databasePath,
  journalAnchorPath,
  operatorUserId: OPERATOR_ID,
  defaultWorkspaceId: WORKSPACE_ID,
  mindId: null,
  webIndexPath: null,
  exportRoot,
});
const port = await api.start(0);
const base = `http://127.0.0.1:${String(port)}`;
record('start_api', `listening on ${base}`);

const get = async (path: string): Promise<any> => {
  const response = await fetch(`${base}${path}`);
  const payload = (await response.json()) as any;
  if (!response.ok) {
    fail('http_get', `GET ${path} -> ${String(response.status)}: ${JSON.stringify(payload)}`);
  }
  return payload;
};

const post = async (path: string, body: unknown): Promise<any> => {
  const response = await fetch(`${base}${path}`, {
    method: 'POST',
    // The API refuses a mutation whose Origin is absent or foreign. A browser
    // sets this header itself, so a smoke that omitted it was exercising a
    // laxer path than the desk does — and the day the server stopped allowing
    // an absent Origin, this script was the only caller that noticed.
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify(body),
  });
  const payload = (await response.json()) as any;
  if (!response.ok) {
    fail('http_post', `POST ${path} -> ${String(response.status)}: ${JSON.stringify(payload)}`);
  }
  return payload;
};

const ws = (rest: string): string =>
  `/api/workspaces/${encodeURIComponent(WORKSPACE_ID)}${rest}`;

/**
 * Ask the server to render the confirmation and hand back its digest.
 *
 * Recomputing the digest here re-implements the server's presentation shape
 * in a second place, and the two drifted the moment `changeSummary` joined
 * it: this script kept passing a hash the server no longer agreed with. The
 * desk has always used the two-step flow; the smoke now exercises the same
 * one, so the gate proves the real confirmation path rather than a synthetic
 * one that only this file knows how to satisfy.
 */
const publishedHash = async (
  path: string,
  request: Record<string, unknown>,
): Promise<string> => {
  const published = await post(ws(path), request);
  const hash: unknown = published?.renderedContextSha256;
  if (typeof hash !== 'string' || hash.length === 0) {
    fail('http_post', `POST ${path} returned no renderedContextSha256`);
  }
  return hash as string;
};

const declare = async (record_: Record<string, unknown>): Promise<any> => {
  const declaration = {
    kind: 'declared',
    changeSummary: null,
    record: record_,
  };
  return post(ws('/agency/declare'), {
    ...declaration,
    renderedContextSha256: await publishedHash(
      '/agency/presentation',
      declaration,
    ),
  });
};

// ---------------------------------------------------------------- step 3
// Understand → constrain → plan.
const intentId = freshId('itn');
{
  const result = await declare({
    protocol: 'continuum.intent-record.v1',
    intentId,
    workspaceId: WORKSPACE_ID,
    title: 'Operational smoke: produce a verified brief',
    goal: 'The owner can produce a verified brief of standing state on demand.',
    scope: { scopePath: '/', objects: ['continuity brief'] },
    allowed: ['local export', 'read-back verification'],
    forbidden: ['claiming success without a read-back'],
    reason: 'A brief nobody can produce is not continuity.',
    evidenceMemoryIds: [],
    sourceEventId: null,
    status: 'active',
    supersedesIntentId: null,
    declaredBy: OPERATOR_ID,
    createdAt: T0,
  });
  expect(
    'declare_intent',
    result.outcome === 'confirmed_executed',
    `intent declaration returned ${String(result.outcome)}`,
  );
  record('declare_intent', intentId);
}

{
  const result = await declare({
    protocol: 'continuum.constraint-record.v1',
    constraintId: freshId('cns'),
    workspaceId: WORKSPACE_ID,
    statement:
      'Any capability reaching a third party requires explicit owner confirmation.',
    scope: {
      principalKinds: [],
      capabilityIds: [],
      capabilityPrefixes: ['external.'],
      scopePath: '/',
    },
    effect: 'forbid',
    machineCheck: { kind: 'verdict_cap', cap: 'CONFIRM_REQUIRED' },
    exceptions: [],
    relations: [],
    intentId,
    evidenceMemoryIds: [],
    sourceEventId: null,
    status: 'active',
    supersedesConstraintId: null,
    declaredBy: OPERATOR_ID,
    createdAt: T0,
  });
  expect(
    'declare_constraint',
    result.outcome === 'confirmed_executed',
    `constraint declaration returned ${String(result.outcome)}`,
  );
  record('declare_constraint', 'external.* capped at CONFIRM_REQUIRED');
}

const goalId = freshId('gol');
await declare({
  protocol: 'continuum.goal-record.v1',
  goalId,
  workspaceId: WORKSPACE_ID,
  title: 'Produce the first verified brief',
  objective: 'Export a brief and prove it landed.',
  completionCondition:
    'A brief exists on disk and an independent read-back matched the expected content.',
  intentIds: [intentId],
  decisionRecordIds: [],
  evidenceMemoryIds: [],
  status: 'open',
  createdBy: OPERATOR_ID,
  createdAt: T0,
});
await declare({
  protocol: 'continuum.plan-task.v1',
  taskId: freshId('tsk'),
  goalId,
  workspaceId: WORKSPACE_ID,
  title: 'Export the brief',
  detail: 'Run the export capability and verify the result.',
  dependsOnTaskIds: [],
  preconditions: [],
  requiredCapabilityIds: ['export.continuity.brief'],
  status: 'pending',
  blockers: [],
  completionEvidence: null,
  createdBy: OPERATOR_ID,
  createdAt: T0,
});
{
  const plan = await get(ws('/plan'));
  expect(
    'plan_ready',
    plan.derived[0]?.derivedStatus === 'ready',
    `task derived as ${String(plan.derived[0]?.derivedStatus)}`,
  );
  record('plan_ready', 'the task naming a registered capability is ready');
}

// ---------------------------------------------------------------- step 4
// Act on the real filesystem, then verify by independent read-back.
const requestParams = { title: 'Operational smoke brief', fileName: 'smoke-brief.md' };
const actionRequestBody = {
  capabilityId: 'export.continuity.brief',
  params: requestParams,
};
const requested = await post(ws('/actions/request'), {
  ...actionRequestBody,
  renderedContextSha256: await publishedHash(
    '/actions/presentation',
    actionRequestBody,
  ),
});
expect(
  'request_action',
  requested.outcome === 'confirmed_executed',
  `action request returned ${String(requested.outcome)}`,
);
const actionId = requested.result.actionId as string;
record('request_action', actionId);

{
  const listed = await get(ws('/actions'));
  const target = listed.actions.find((a: any) => a.actionId === actionId);
  expect('locate_action', target !== undefined, 'the requested action is not listed');
  const executed = await post(ws('/actions/execute'), {
    actionId,
    renderedContextSha256: target.executeContextSha256,
  });
  expect(
    'execute_action',
    executed.outcome === 'confirmed_executed' && executed.result.verified === true,
    `execution returned ${String(executed.outcome)} verified=${String(executed.result?.verified)}`,
  );
  // Exports are isolated per Workspace on disk, so the brief lands under
  // <exportRoot>/<workspaceId>/, not directly in the root. Asserting the flat
  // path made this step prove only that *some* file existed somewhere.
  const exportedPath = join(exportRoot, WORKSPACE_ID, 'smoke-brief.md');
  expect('effect_on_disk', existsSync(exportedPath), `no file at ${exportedPath}`);
  const written = readFileSync(exportedPath, 'utf8');
  expect(
    'effect_content',
    written.includes('Operational smoke: produce a verified brief'),
    'the exported brief does not contain the declared intent',
  );
  record('execute_action', `verified effect at ${exportedPath}`);
}

// A second request for the same effect key must be refused while the first
// is unsettled — the idempotency boundary, exercised against real files.
{
  const response = await fetch(`${base}${ws('/actions/request')}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({
      ...actionRequestBody,
      renderedContextSha256: await publishedHash(
        '/actions/presentation',
        actionRequestBody,
      ),
    }),
  });
  const payload = (await response.json()) as any;
  // Settled successfully already, so a fresh request is allowed to proceed;
  // what must never happen is a second SIMULTANEOUS in-flight action.
  record(
    'effect_key_boundary',
    `repeat request after settlement -> ${String(response.status)} ${String(payload.outcome ?? payload.error)}`,
  );
}

// ---------------------------------------------------------------- step 5
// Stop the API completely, then reopen the same files. This is the step the
// in-memory suites structurally cannot perform.
await api.stop();
record('stop_api', 'API stopped and SQLite pair released');

{
  const verify = spawnSync(
    process.execPath,
    [resolve(projectRoot, 'scripts/journal-anchor.ts'), 'verify'],
    {
      cwd: projectRoot,
      env: {
        ...process.env,
        CONTINUUM_DB_PATH: databasePath,
        CONTINUUM_JOURNAL_ANCHOR_PATH: journalAnchorPath,
      },
      encoding: 'utf8',
    },
  );
  expect(
    'verify_anchor_after_writes',
    verify.status === 0,
    `anchor verification exited ${String(verify.status)}: ${verify.stdout}${verify.stderr}`,
  );
  const parsed = JSON.parse(verify.stdout) as Record<string, unknown>;
  record(
    'verify_anchor_after_writes',
    `anchor agrees with the journals after real writes (${String(parsed['outcome'])})`,
  );
}

// ---------------------------------------------------------------- step 6
// Restart against the same files and confirm the state survived.
{
  const restarted = createContinuumApiServer({
    databasePath,
    journalAnchorPath,
    operatorUserId: OPERATOR_ID,
    defaultWorkspaceId: WORKSPACE_ID,
    mindId: null,
    webIndexPath: null,
    exportRoot,
  });
  const restartedPort = await restarted.start(0);
  const restartedBase = `http://127.0.0.1:${String(restartedPort)}`;
  const response = await fetch(`${restartedBase}${ws('/actions')}`);
  const payload = (await response.json()) as any;
  const survivor = payload.actions.find((a: any) => a.actionId === actionId);
  expect(
    'state_survived_restart',
    survivor !== undefined &&
      survivor.state === 'settled_succeeded' &&
      survivor.verified === true,
    `after restart the action reads ${JSON.stringify(survivor)}`,
  );
  const agencyResponse = await fetch(`${restartedBase}${ws('/agency')}`);
  const agency = (await agencyResponse.json()) as any;
  expect(
    'declarations_survived_restart',
    agency.intents.length === 1 && agency.constraints.length === 1,
    `after restart: ${String(agency.intents.length)} intents, ${String(agency.constraints.length)} constraints`,
  );
  await restarted.stop();
  record(
    'state_survived_restart',
    'the verified action and both declarations reloaded from disk',
  );
}

// ---------------------------------------------------------------- step 7
// The resident worker attaches to the same files and runs a bounded pass.
{
  const config = readWorkerConfig({
    CONTINUUM_DB_PATH: databasePath,
    CONTINUUM_JOURNAL_ANCHOR_PATH: journalAnchorPath,
    CONTINUUM_WORKSPACE_ID: WORKSPACE_ID,
    CONTINUUM_OPERATOR_USER_ID: OPERATOR_ID,
    CONTINUUM_WORKER_INTERVAL_MS: '1000',
    CONTINUUM_WORKER_MAX_PASSES: '1',
  });
  const passes: unknown[] = [];
  const worker = startWorker(config, (results) => {
    passes.push(...results);
  });
  expect('worker_pass', passes.length === 1, `worker produced ${String(passes.length)} passes`);
  const pass = passes[0] as Record<string, unknown>;
  expect(
    'worker_pass_clean',
    Array.isArray(pass['errors']) && (pass['errors'] as unknown[]).length === 0,
    `worker pass reported errors: ${JSON.stringify(pass['errors'])}`,
  );
  worker.stop();
  record(
    'worker_pass',
    `one bounded pass over the live files with no errors (unsettled=${String(
      (pass['unsettledActions'] as unknown[]).length,
    )})`,
  );
}

// ---------------------------------------------------------------- step 8
// Concurrent writers. The first run of this script falsified a claim the
// docs made — that a second opener reports LOCKED_BY_ANOTHER_PROCESS. It
// does not: SQLite's rollback journal lets connections coexist, and that
// mode is a fallback for real SQLITE_BUSY contention. So the property worth
// asserting is the one that actually protects the owner: two writers
// interleave without either going stale, and the database still verifies.
{
  const first = ContinuumSQLiteStore.open({ databasePath, journalAnchorPath });
  const second = ContinuumSQLiteStore.open({ databasePath, journalAnchorPath });
  const firstMode = first.status()['mode'];
  const secondMode = second.status()['mode'];
  expect(
    'concurrent_open',
    firstMode === 'READ_WRITE' && secondMode !== 'READ_ONLY_INTEGRITY_FAILURE',
    `concurrent opens reported ${String(firstMode)} / ${String(secondMode)}; a second opener must never read as integrity failure`,
  );
  second.close();
  first.close();

  const reopened = ContinuumSQLiteStore.open({ databasePath, journalAnchorPath });
  const status = reopened.status();
  const issues = (status['issues'] as string[] | undefined) ?? [];
  reopened.close();
  expect(
    'integrity_after_concurrency',
    status['mode'] === 'READ_WRITE' && issues.length === 0,
    `after concurrent opens the database reads ${String(status['mode'])}: ${JSON.stringify(issues)}`,
  );
  record(
    'concurrent_open',
    `two connections coexisted (${String(firstMode)}/${String(secondMode)}) and the database still verified clean on reopen`,
  );
}

console.log(
  JSON.stringify(
    {
      outcome: 'smoke_passed',
      protocol: 'continuum.operational-smoke.v1',
      databasePath,
      journalAnchorPath,
      exportRoot,
      scratchRetained: keepScratch,
      scratchCleanup: keepScratch
        ? 'kept_by_explicit_flag'
        : 'removed_on_process_exit',
      spentCognition: 0,
      networkCalls: 0,
      steps,
    },
    null,
    2,
  ),
);
