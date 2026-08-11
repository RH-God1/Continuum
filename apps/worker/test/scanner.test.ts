import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { PrincipalBinding } from '@continuum/contracts';
import {
  AgencyDeskController,
  CaptureToMemoryController,
  ProposalGate,
} from '@continuum/controller';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';

import {
  ContinuumScanner,
  readWorkerConfig,
  runScannerLoop,
  startWorker,
} from '../src/index.js';

const directories: string[] = [];
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

const prefixedId = (prefix: string, value: number): string =>
  `${prefix}_00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;

const WORKSPACE_ID = prefixedId('wsp', 1);
const SECOND_WORKSPACE_ID = prefixedId('wsp', 2);
const OPERATOR_ID = prefixedId('usr', 1);
const CONTROLLER_ID = prefixedId('svc', 1);

const operator: PrincipalBinding = {
  protocol: 'continuum.principal-binding.v1',
  principalId: OPERATOR_ID,
  kind: 'human',
  displayName: 'operator',
  workspaceId: WORKSPACE_ID,
  mindId: null,
  ruleId: null,
  ruleVersion: null,
};

const harness = (
  clock: () => string,
  maxPasses: number | null = null,
  workspaceIds: readonly string[] = [WORKSPACE_ID],
): { scanner: ContinuumScanner; store: ContinuumSQLiteStore } => {
  const store = ContinuumSQLiteStore.open({
    databasePath: ':memory:',
    allowInMemory: true,
  });
  const controller = new CaptureToMemoryController({
    store,
    extractor: {
      extract: async () => {
        throw new Error('the worker never captures');
      },
    },
    controllerServiceId: CONTROLLER_ID,
  });
  const gate = new ProposalGate({ store, controller });
  return {
    store,
    scanner: new ContinuumScanner({
      store,
      gate,
      memoryController: controller,
      workspaceIds,
      operatorPrincipal: operator,
      clock,
      maxPasses,
    }),
  };
};

let tick = 0;
const steppingClock = (): string => {
  tick += 1;
  return new Date(Date.UTC(2026, 7, 8, 6, 0, tick)).toISOString();
};

describe('the bounded scanner', () => {
  it('runs a deterministic pass and reports what it found', () => {
    const { scanner } = harness(steppingClock);
    const [pass] = scanner.scanOnce();
    expect(pass?.workspaceId).toBe(WORKSPACE_ID);
    expect(pass?.workspaceKnown).toBe(false);
    expect(pass?.errors).toEqual([]);
    // An empty workspace has nothing to emit and nothing unresolved — and
    // says so explicitly rather than returning nothing at all.
    expect(pass?.emitted).toBe(0);
    expect(pass?.expiredMemories).toEqual([]);
    expect(pass?.unsettledActions).toEqual([]);
    expect(pass?.capabilityGaps).toEqual([]);
  });

  it('latches on stop so an in-flight loop cannot publish afterwards', () => {
    const { scanner } = harness(steppingClock);
    scanner.scanOnce();
    expect(scanner.passes).toBe(1);
    scanner.stop();
    expect(scanner.scanOnce()).toEqual([]);
    expect(scanner.scanOnce()).toEqual([]);
    // A stop is permanent: there is no restart that silently resumes.
    expect(scanner.stopped).toBe(true);
    expect(scanner.passes).toBe(1);
  });

  it('honours a hard pass bound', () => {
    const { scanner } = harness(steppingClock, 2);
    expect(scanner.scanOnce()).toHaveLength(1);
    expect(scanner.scanOnce()).toHaveLength(1);
    expect(scanner.stopped).toBe(true);
    expect(scanner.scanOnce()).toEqual([]);
    expect(scanner.passes).toBe(2);
  });

  it('refuses an interval that would busy-spin', () => {
    const { scanner } = harness(steppingClock);
    expect(() => runScannerLoop(scanner, 10, () => {})).toThrow(
      /at least 1000ms/u,
    );
    expect(() => runScannerLoop(scanner, 1.5 as number, () => {})).toThrow(
      /at least 1000ms/u,
    );
    expect(() =>
      runScannerLoop(scanner, 2_147_483_648, () => {}),
    ).toThrow(/safe integer.*2147483647/u);
    expect(() =>
      runScannerLoop(scanner, Number.MAX_SAFE_INTEGER + 1, () => {}),
    ).toThrow(/safe integer.*2147483647/u);
    const stop = runScannerLoop(scanner, 2_147_483_647, () => {});
    stop();
  });

  it('clears the resident loop as soon as the final bounded pass completes', async () => {
    vi.useFakeTimers();
    const { scanner } = harness(steppingClock, 2);
    expect(scanner.scanOnce()).toHaveLength(1);
    const passes: number[] = [];
    const stop = runScannerLoop(
      scanner,
      1_000,
      (results) => {
        passes.push(results.length);
      },
      { keepProcessAlive: true },
    );

    await vi.advanceTimersByTimeAsync(1_000);
    expect(passes).toEqual([1]);
    expect(scanner.stopped).toBe(true);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(passes).toEqual([1]);
    stop();
  });

  it('binds the operator principal to each workspace being scanned', () => {
    const observed: Array<{ workspaceId: string; principalWorkspaceId: string }> = [];
    vi.spyOn(AgencyDeskController.prototype, 'planState').mockImplementation(
      (workspaceId, principal) => {
        observed.push({
          workspaceId,
          principalWorkspaceId: principal.workspaceId,
        });
        return { tasks: [], cycles: [], gapSeeds: [] };
      },
    );
    const { scanner } = harness(steppingClock, null, [
      WORKSPACE_ID,
      SECOND_WORKSPACE_ID,
      WORKSPACE_ID,
    ]);

    expect(scanner.scanOnce()).toHaveLength(2);
    expect(observed).toEqual([
      { workspaceId: WORKSPACE_ID, principalWorkspaceId: WORKSPACE_ID },
      {
        workspaceId: SECOND_WORKSPACE_ID,
        principalWorkspaceId: SECOND_WORKSPACE_ID,
      },
    ]);
  });

  it('does not hold the host process open when embedded', () => {
    // The default must stay unref'd: an embedded scanner that keeps its
    // host alive is a bug. The worker PROCESS opts in explicitly.
    const { scanner } = harness(steppingClock);
    const stop = runScannerLoop(scanner, 1_000, () => {});
    stop();
    const held = runScannerLoop(scanner, 1_000, () => {}, {
      keepProcessAlive: true,
    });
    held();
    expect(scanner.stopped).toBe(true);
  });

  it('stops the loop when the scanner is stopped', async () => {
    const { scanner } = harness(steppingClock);
    const passes: number[] = [];
    const stop = runScannerLoop(scanner, 1_000, (results) => {
      passes.push(results.length);
    });
    stop();
    expect(scanner.stopped).toBe(true);
    // Nothing ran after the stop, and no timer is left holding the process.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(passes).toEqual([]);
  });

  it('survives a closed store by reporting errors instead of throwing', () => {
    const { scanner, store } = harness(steppingClock);
    store.close();
    const [pass] = scanner.scanOnce();
    expect(pass?.errors.length).toBeGreaterThan(0);
    // A scanner that throws takes the resident process down with it; one
    // that reports keeps the failure visible and the loop alive.
    expect(pass?.emitted).toBe(0);
  });
});

describe('the worker process shape', () => {
  const TEMP = fileURLToPath(new URL('../../../.agent-tmp/', import.meta.url));

  /**
   * The anchor lives beside the database directory, not inside it — the same
   * arrangement the API and the launcher use.
   */
  const anchors = new Map<string, string>();

  const freshDatabase = (label: string): string => {
    const directory = mkdtempSync(join(TEMP, `worker-main-${label}-`));
    directories.push(directory);
    const databasePath = join(directory, 'db', 'continuum.sqlite');
    mkdirSync(join(directory, 'db'), { recursive: true });
    const journalAnchorPath = join(directory, 'anchor.sqlite');
    const seed = ContinuumSQLiteStore.open({
      databasePath,
      journalAnchorPath,
      allowJournalAnchorBootstrap: true,
    });
    seed.recordWorkspaceOperatorBinding({
      protocol: 'continuum.workspace-operator-binding.v1',
      bindingId: `wob_${randomUUID()}`,
      bindingVersion: 1,
      workspaceId: WORKSPACE_ID,
      operatorUserId: OPERATOR_ID,
      supersedesBindingId: null,
      boundAt: new Date().toISOString(),
      reason: 'worker integration fixture operator',
    });
    seed.close();
    anchors.set(databasePath, journalAnchorPath);
    return databasePath;
  };

  const baseEnv = (databasePath: string): NodeJS.ProcessEnv => ({
    CONTINUUM_DB_PATH: databasePath,
    CONTINUUM_JOURNAL_ANCHOR_PATH: anchors.get(databasePath) ?? '',
    CONTINUUM_WORKSPACE_ID: WORKSPACE_ID,
    CONTINUUM_OPERATOR_USER_ID: OPERATOR_ID,
    CONTINUUM_WORKER_INTERVAL_MS: '1000',
    CONTINUUM_WORKER_MAX_PASSES: '1',
  });

  it('reads a complete configuration from the environment', () => {
    const databasePath = freshDatabase('config');
    const config = readWorkerConfig(baseEnv(databasePath));
    expect(config.databasePath).toBe(databasePath);
    expect(config.workspaceIds).toEqual([WORKSPACE_ID]);
    expect(config.intervalMs).toBe(1_000);
    expect(config.maxPasses).toBe(1);
    expect(config.journalAnchorPath).toBe(anchors.get(databasePath));
    expect(
      readWorkerConfig({
        ...baseEnv(databasePath),
        CONTINUUM_WORKER_INTERVAL_MS: '2147483647',
      }).intervalMs,
    ).toBe(2_147_483_647);
  });

  it('parses several workspaces from one variable', () => {
    const databasePath = freshDatabase('multi');
    const config = readWorkerConfig({
      ...baseEnv(databasePath),
      CONTINUUM_WORKSPACE_ID: `${WORKSPACE_ID}, ${SECOND_WORKSPACE_ID}, ${WORKSPACE_ID}, ${SECOND_WORKSPACE_ID} `,
    });
    expect(config.workspaceIds).toEqual([WORKSPACE_ID, SECOND_WORKSPACE_ID]);
  });

  it('refuses interval values that Node would overflow or clamp', () => {
    const databasePath = freshDatabase('bad-interval');
    expect(() =>
      readWorkerConfig({
        ...baseEnv(databasePath),
        CONTINUUM_WORKER_INTERVAL_MS: '2147483648',
      }),
    ).toThrow();
    expect(() =>
      readWorkerConfig({
        ...baseEnv(databasePath),
        CONTINUUM_WORKER_INTERVAL_MS: '9007199254740992',
      }),
    ).toThrow();
  });

  it('starts against a real database, runs a pass, and stops cleanly', () => {
    const databasePath = freshDatabase('start');
    const passes: unknown[] = [];
    const worker = startWorker(readWorkerConfig(baseEnv(databasePath)), (r) => {
      passes.push(r);
    });
    // Starting does something observable rather than sitting silent for a
    // full interval.
    expect(passes).toHaveLength(1);
    expect(worker.scanner.passes).toBe(1);
    worker.stop();
    expect(worker.scanner.stopped).toBe(true);
    // Stopping twice must not throw — shutdown is not a place for surprises.
    worker.stop();
    // The database really was released.
    const reopened = ContinuumSQLiteStore.open({
      databasePath,
      journalAnchorPath: anchors.get(databasePath)!,
    });
    const reopenedStatus = reopened.status();
    expect(
      reopenedStatus.mode,
      JSON.stringify(reopenedStatus.issues, null, 2),
    ).toBe('READ_WRITE');
    reopened.close();
  });

  it('refuses to run against a store that did not open READ_WRITE', () => {
    const databasePath = freshDatabase('corrupt');
    const raw = new DatabaseSync(databasePath);
    // A gap in an authority sequence is exactly what fails a store closed.
    raw.exec(
      `INSERT INTO agency_events (agency_sequence, agency_event_id, workspace_id,
         record_kind, record_id, event_kind, proposal_id, event_json,
         event_digest, created_at)
       VALUES (7, 'agy_00000000-0000-4000-8000-0000000000ff', '${WORKSPACE_ID}',
         'intent', 'itn_x', 'declared', 'prp_x', '{}', 'sha256:${'0'.repeat(64)}',
         '2026-08-08T00:00:00.000Z')`,
    );
    raw.close();
    expect(() =>
      startWorker(readWorkerConfig(baseEnv(databasePath))),
    ).toThrow(/refusing to run/u);
  });

  /**
   * The scanner writes. A write made with no anchor attached advances the
   * journal head without advancing the anchor, and the owner's next anchored
   * open is then READ_ONLY_INTEGRITY_FAILURE — a bricked desk produced by
   * starting a worker with one variable missing. The config must refuse
   * first. Spawned, because refusing means exiting the process.
   */
  it('refuses to start without a journal anchor rather than unanchoring the store', async () => {
    const databasePath = freshDatabase('no-anchor');
    const binPath = fileURLToPath(new URL('../dist/src/bin.js', import.meta.url));
    const env = { ...process.env, ...baseEnv(databasePath) };
    delete env['CONTINUUM_JOURNAL_ANCHOR_PATH'];
    const child = spawn(process.execPath, [binPath], {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const stderr: string[] = [];
    child.stderr.on('data', (chunk: Buffer) => {
      stderr.push(chunk.toString('utf8'));
    });
    const code = await new Promise<number | null>((resolve) => {
      child.on('exit', resolve);
    });
    expect(code).toBe(2);
    expect(stderr.join('')).toContain('worker_not_configured');
    expect(stderr.join('')).toContain('CONTINUUM_JOURNAL_ANCHOR_PATH');

    // And the database it declined to open is still writable.
    const reopened = ContinuumSQLiteStore.open({
      databasePath,
      journalAnchorPath: anchors.get(databasePath) as string,
    });
    expect(reopened.status().mode).toBe('READ_WRITE');
    reopened.close();
  });

  it('refuses a workspace id that is not a wsp_ identity', async () => {
    const databasePath = freshDatabase('bad-ws');
    const binPath = fileURLToPath(new URL('../dist/src/bin.js', import.meta.url));
    const child = spawn(process.execPath, [binPath], {
      env: {
        ...process.env,
        ...baseEnv(databasePath),
        CONTINUUM_WORKSPACE_ID: 'ws_00000000-0000-4000-8000-000000000001',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const stderr: string[] = [];
    child.stderr.on('data', (chunk: Buffer) => {
      stderr.push(chunk.toString('utf8'));
    });
    const code = await new Promise<number | null>((resolve) => {
      child.on('exit', resolve);
    });
    expect(code).toBe(2);
    expect(stderr.join('')).toContain('must be wsp_ identities');
  });

  it('exits cleanly when the configured maximum pass count is reached', async () => {
    const databasePath = freshDatabase('max-passes');
    const binPath = fileURLToPath(new URL('../dist/src/bin.js', import.meta.url));
    if (!existsSync(binPath)) {
      throw new Error(
        `the worker bin is not built at ${binPath}; run the package build first`,
      );
    }
    const child = spawn(process.execPath, [binPath], {
      env: {
        ...process.env,
        ...baseEnv(databasePath),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const lines: string[] = [];
    child.stdout.on('data', (chunk: Buffer) => {
      lines.push(chunk.toString('utf8'));
    });
    const stderr: string[] = [];
    child.stderr.on('data', (chunk: Buffer) => {
      stderr.push(chunk.toString('utf8'));
    });

    const exited = new Promise<number | null>((resolve) => {
      child.on('exit', (code) => {
        resolve(code);
      });
    });
    const code = await Promise.race([
      exited,
      new Promise<never>((_resolve, reject) => {
        setTimeout(() => reject(new Error('bounded worker did not exit')), 5_000);
      }),
    ]);
    expect(code).toBe(0);
    expect(stderr.join('')).toBe('');
    expect(lines.join('')).toContain('"outcome":"scan_pass"');
    expect(lines.join('')).toContain('"outcome":"worker_started"');
    expect(lines.join('')).toContain('"outcome":"worker_completed"');
  }, 20_000);

  it('runs as a resident process and shuts down on SIGTERM', async () => {
    const databasePath = freshDatabase('spawn');
    const binPath = fileURLToPath(new URL('../dist/src/bin.js', import.meta.url));
    if (!existsSync(binPath)) {
      throw new Error(
        `the worker bin is not built at ${binPath}; run the package build first`,
      );
    }
    const env = { ...process.env, ...baseEnv(databasePath) };
    delete env['CONTINUUM_WORKER_MAX_PASSES'];
    const child = spawn(process.execPath, [binPath], {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const lines: string[] = [];
    child.stdout.on('data', (chunk: Buffer) => {
      lines.push(chunk.toString('utf8'));
    });
    const stderr: string[] = [];
    child.stderr.on('data', (chunk: Buffer) => {
      stderr.push(chunk.toString('utf8'));
    });

    const exited = new Promise<number | null>((resolve) => {
      child.on('exit', (code) => {
        resolve(code);
      });
    });

    await new Promise((resolve) => setTimeout(resolve, 1_500));
    const output = lines.join('');
    expect(stderr.join('')).toBe('');
    expect(output).toContain('"outcome":"worker_started"');
    expect(output).toContain('"outcome":"scan_pass"');

    child.kill('SIGTERM');
    expect(await exited).toBe(0);
    expect(lines.join('')).toContain('"outcome":"worker_stopping"');
  }, 20_000);
});
