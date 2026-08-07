import { describe, expect, it } from 'vitest';

import type { PrincipalBinding } from '@continuum/contracts';
import {
  CaptureToMemoryController,
  ProposalGate,
} from '@continuum/controller';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';

import { ContinuumScanner, runScannerLoop } from '../src/index.js';

const prefixedId = (prefix: string, value: number): string =>
  `${prefix}_00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;

const WORKSPACE_ID = prefixedId('wsp', 1);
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
      workspaceIds: [WORKSPACE_ID],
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
    expect(pass?.errors).toEqual([]);
    // An empty workspace has nothing to emit and nothing unresolved — and
    // says so explicitly rather than returning nothing at all.
    expect(pass?.emitted).toBe(0);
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
