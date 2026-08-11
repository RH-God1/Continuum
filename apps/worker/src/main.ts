import { existsSync } from 'node:fs';
import { isAbsolute } from 'node:path';

import {
  UserIdSchema,
  WorkspaceIdSchema,
  type PrincipalBinding,
} from '@continuum/contracts';
import {
  ActionAdapterRegistry,
  CaptureToMemoryController,
  ProposalGate,
  createContinuityBriefExporter,
} from '@continuum/controller';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';

import {
  MAX_SCANNER_INTERVAL_MS,
  ContinuumScanner,
  runScannerLoop,
} from './scanner.js';

/**
 * The resident scanner process. It is deliberately the smallest thing that
 * can honestly be called a Worker: it opens the same authority the API
 * opens, runs bounded deterministic passes, and writes only through the
 * same gate a human button press uses.
 *
 * What it is NOT, by design: a place where a Mind runs on its own. The
 * scanner originates no proposals of its own beyond registered attention
 * rules, and every card it emits must be derivable from those rules — the
 * gate re-derives and refuses anything else.
 *
 * Configuration is environment-only and non-secret. This process never
 * reads an API key and has no network path.
 */

const CONTROLLER_SERVICE_ID = 'svc_00000000-0000-4000-8000-000000000101';

const fail = (message: string): never => {
  console.error(
    JSON.stringify({ outcome: 'worker_not_configured', error: message }, null, 2),
  );
  process.exit(2);
};

const requireAbsolute = (name: string, value: string | undefined): string => {
  if (value === undefined || value.length === 0) {
    return fail(`${name} is required`);
  }
  if (!isAbsolute(value)) return fail(`${name} must be an absolute path`);
  return value;
};

export interface WorkerConfig {
  readonly databasePath: string;
  readonly journalAnchorPath: string;
  readonly workspaceIds: readonly string[];
  readonly operatorUserId: string;
  readonly exportRoot: string | null;
  readonly intervalMs: number;
  readonly maxPasses: number | null;
}

/** Read config from the environment, failing closed on anything missing. */
export const readWorkerConfig = (
  env: NodeJS.ProcessEnv = process.env,
): WorkerConfig => {
  const databasePath = requireAbsolute(
    'CONTINUUM_DB_PATH',
    env['CONTINUUM_DB_PATH'],
  );
  if (!existsSync(databasePath)) {
    fail(`CONTINUUM_DB_PATH does not exist: ${databasePath}`);
  }
  /**
   * Required, not optional. The scanner writes (every attention emission is
   * a gated authority write), and a write made with no anchor attached
   * advances the journal head without advancing the anchor. The next
   * anchored open — the owner's desk — then sees a head the anchor does not
   * cover, opens READ_ONLY_INTEGRITY_FAILURE, and tells the owner to restore
   * from backup. A writer that cannot prove its writes are anchored must not
   * write. Verified by `refuses to start without a journal anchor` and by
   * the probe in `worker-anchor.test.ts`.
   */
  const anchor = requireAbsolute(
    'CONTINUUM_JOURNAL_ANCHOR_PATH',
    env['CONTINUUM_JOURNAL_ANCHOR_PATH'],
  );
  const configuredWorkspaceIds = (env['CONTINUUM_WORKSPACE_ID'] ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  if (configuredWorkspaceIds.length === 0) {
    fail('CONTINUUM_WORKSPACE_ID is required (comma-separated for several)');
  }
  const malformed = configuredWorkspaceIds.filter(
    (entry) => !WorkspaceIdSchema.safeParse(entry).success,
  );
  if (malformed.length > 0) {
    fail(`CONTINUUM_WORKSPACE_ID must be wsp_ identities: ${malformed.join(', ')}`);
  }
  const workspaceIds = [...new Set(configuredWorkspaceIds)];
  const operatorUserId = env['CONTINUUM_OPERATOR_USER_ID'] ?? '';
  if (!UserIdSchema.safeParse(operatorUserId).success) {
    fail('CONTINUUM_OPERATOR_USER_ID must be a usr_ identity');
  }
  const exportRoot = env['CONTINUUM_EXPORT_ROOT'] ?? null;
  if (exportRoot !== null && !isAbsolute(exportRoot)) {
    fail('CONTINUUM_EXPORT_ROOT must be absolute when configured');
  }
  const rawInterval = env['CONTINUUM_WORKER_INTERVAL_MS'];
  const intervalMs = rawInterval === undefined ? 300_000 : Number(rawInterval);
  if (
    !Number.isSafeInteger(intervalMs) ||
    intervalMs < 1_000 ||
    intervalMs > MAX_SCANNER_INTERVAL_MS
  ) {
    fail(
      `CONTINUUM_WORKER_INTERVAL_MS must be a safe integer between 1000 and ${String(MAX_SCANNER_INTERVAL_MS)}`,
    );
  }
  const rawMax = env['CONTINUUM_WORKER_MAX_PASSES'];
  const maxPasses = rawMax === undefined ? null : Number(rawMax);
  if (maxPasses !== null && (!Number.isInteger(maxPasses) || maxPasses < 1)) {
    fail('CONTINUUM_WORKER_MAX_PASSES must be a positive integer when set');
  }
  return {
    databasePath,
    journalAnchorPath: anchor,
    workspaceIds,
    operatorUserId,
    exportRoot,
    intervalMs,
    maxPasses,
  };
};

export interface RunningWorker {
  readonly scanner: ContinuumScanner;
  /** Resolves after the timer is cleared and the Store is closed. */
  readonly done: Promise<void>;
  stop(): void;
}

/**
 * Start the scanner against a real database. Exported so a test can drive
 * the whole process shape without spawning one — a start path that only
 * exists inside `main` is a start path nothing verifies.
 */
export const startWorker = (
  config: WorkerConfig,
  onPass: (results: unknown) => void = () => {},
): RunningWorker => {
  const store = ContinuumSQLiteStore.open({
    databasePath: config.databasePath,
    journalAnchorPath: config.journalAnchorPath,
  });
  const status = store.status();
  if (status.mode !== 'READ_WRITE') {
    store.close();
    throw new Error(
      `refusing to run: the store opened ${status.mode} with ${String(status.issues.length)} integrity issue(s)`,
    );
  }
  for (const workspaceId of config.workspaceIds) {
    const binding = store.getActiveWorkspaceOperatorBinding(workspaceId);
    if (
      binding === null ||
      binding.operatorUserId !== config.operatorUserId
    ) {
      store.close();
      throw new Error(
        binding === null
          ? `refusing to run: Workspace ${workspaceId} has no independent operator binding`
          : `refusing to run: configured operator does not match Workspace ${workspaceId}`,
      );
    }
  }
  const controller = new CaptureToMemoryController({
    store,
    extractor: {
      async extract(): Promise<never> {
        throw new Error('the worker never captures');
      },
    },
    controllerServiceId: CONTROLLER_SERVICE_ID,
  });
  const gate = new ProposalGate({
    store,
    controller,
    // The worker holds the same adapter registry as the API so that a
    // reconciliation pass can verify an unsettled effect. It still cannot
    // originate one: every real effect needs an owner confirmation.
    ...(config.exportRoot === null
      ? {}
      : {
          adapters: new ActionAdapterRegistry([
            createContinuityBriefExporter(config.exportRoot),
          ]),
        }),
  });
  const operatorPrincipal: PrincipalBinding = {
    protocol: 'continuum.principal-binding.v1',
    principalId: config.operatorUserId as PrincipalBinding['principalId'],
    kind: 'human',
    displayName: 'operator (worker view)',
    workspaceId: config.workspaceIds[0] as PrincipalBinding['workspaceId'],
    mindId: null,
    ruleId: null,
    ruleVersion: null,
  };
  const scanner = new ContinuumScanner({
    store,
    gate,
    memoryController: controller,
    workspaceIds: config.workspaceIds,
    operatorPrincipal,
    clock: () => new Date().toISOString(),
    maxPasses: config.maxPasses,
  });

  let resourcesClosed = false;
  let resolveDone: (() => void) | null = null;
  const done = new Promise<void>((resolve) => {
    resolveDone = resolve;
  });
  const finish = (): void => {
    if (resourcesClosed) return;
    resourcesClosed = true;
    try {
      store.close();
    } catch {
      // Already closed; completion and shutdown remain idempotent.
    }
    resolveDone?.();
  };
  const reportPass = (results: unknown): void => {
    onPass(results);
    if (scanner.stopped) finish();
  };

  // First pass immediately, so starting the worker does something
  // observable rather than sitting silent for a full interval.
  reportPass(scanner.scanOnce());
  // A dedicated worker process must stay alive between passes.
  const stopLoop = scanner.stopped
    ? () => {}
    : runScannerLoop(scanner, config.intervalMs, reportPass, {
        keepProcessAlive: true,
      });

  let stopped = false;
  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    stopLoop();
    finish();
  };
  return { scanner, done, stop };
};

/** Process entry: start, log each pass as one JSON line, stop on signal. */
export const main = (): void => {
  const config = readWorkerConfig();
  const worker = startWorker(config, (results) => {
    console.log(JSON.stringify({ outcome: 'scan_pass', results }));
  });
  const shutdown = (signal: string): void => {
    console.log(
      JSON.stringify({
        outcome: 'worker_stopping',
        signal,
        passes: worker.scanner.passes,
      }),
    );
    worker.stop();
    process.exit(0);
  };
  process.on('SIGTERM', () => {
    shutdown('SIGTERM');
  });
  process.on('SIGINT', () => {
    shutdown('SIGINT');
  });
  console.log(
    JSON.stringify({
      outcome: 'worker_started',
      workspaces: config.workspaceIds.length,
      intervalMs: config.intervalMs,
      maxPasses: config.maxPasses,
      adapters: config.exportRoot === null ? 'none' : 'continuity-brief',
    }),
  );
  void worker.done.then(() => {
    if (
      config.maxPasses !== null &&
      worker.scanner.passes >= config.maxPasses
    ) {
      console.log(
        JSON.stringify({
          outcome: 'worker_completed',
          reason: 'max_passes_reached',
          passes: worker.scanner.passes,
        }),
      );
      process.exit(0);
    }
  });
};
