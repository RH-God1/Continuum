import {
  AgencyDeskController,
  AttentionDeskController,
  type CaptureToMemoryController,
  type ProposalGate,
} from '@continuum/controller';
import type { PrincipalBinding } from '@continuum/contracts';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';

export const MAX_SCANNER_INTERVAL_MS = 2_147_483_647;

/**
 * The resident scanner. Its purpose is narrow on purpose: detect changes,
 * surface what needs attention, and report what is unresolved. It does not
 * let a Mind run on its own, and it originates no effects — every write it
 * causes still travels the same gate a human button press does.
 *
 * Two design rules earn their keep here:
 *
 *   1. Stopping LATCHES. Once stopped, a scanner never runs again, even if
 *      a timer was already in flight — a teardown that can still publish is
 *      how a "stopped" process keeps changing state after it was stopped.
 *   2. Every pass is bounded and reports what it did NOT do. A scan that
 *      silently drops work reads as "nothing needed doing".
 */

export interface ScannerOptions {
  readonly store: ContinuumSQLiteStore;
  readonly gate: ProposalGate;
  readonly memoryController: CaptureToMemoryController;
  readonly workspaceIds: readonly string[];
  readonly operatorPrincipal: PrincipalBinding;
  /** Injected so tests and replays are deterministic. */
  readonly clock: () => string;
  /** Hard bound on passes per run; null means run until stopped. */
  readonly maxPasses?: number | null;
}

export interface ScanPassResult {
  readonly workspaceId: string;
  /** False means the configured identity has no append-only authority yet. */
  readonly workspaceKnown: boolean;
  readonly at: string;
  readonly emitted: number;
  readonly expired: readonly string[];
  /** Approved time-bounded memories transitioned to expired this pass. */
  readonly expiredMemories: readonly string[];
  readonly retired: readonly string[];
  readonly resurfaced: readonly string[];
  readonly skippedByEmissionCap: number;
  /** Actions whose real-world state is unresolved; reported, never guessed. */
  readonly unsettledActions: readonly {
    readonly actionId: string;
    readonly capabilityId: string;
    readonly state: string;
  }[];
  /** Capabilities a plan needs that are absent or unreachable. */
  readonly capabilityGaps: readonly {
    readonly capabilityId: string;
    readonly availability: string;
    readonly taskId: string;
  }[];
  readonly blockedTaskIds: readonly string[];
  readonly errors: readonly string[];
}

export class ContinuumScanner {
  readonly #store: ContinuumSQLiteStore;
  readonly #attention: AttentionDeskController;
  readonly #memoryController: CaptureToMemoryController;
  readonly #agency: AgencyDeskController;
  readonly #workspaceIds: readonly string[];
  readonly #operator: PrincipalBinding;
  readonly #clock: () => string;
  readonly #maxPasses: number | null;
  #stopped = false;
  #passes = 0;

  constructor(options: ScannerOptions) {
    this.#store = options.store;
    this.#attention = new AttentionDeskController({
      store: options.store,
      gate: options.gate,
    });
    this.#memoryController = options.memoryController;
    this.#agency = new AgencyDeskController({
      store: options.store,
      gate: options.gate,
    });
    // Config already de-duplicates, but the scanner is also a public package
    // boundary and must not double-scan when embedded callers bypass main.ts.
    this.#workspaceIds = [...new Set(options.workspaceIds)];
    this.#operator = options.operatorPrincipal;
    this.#clock = options.clock;
    this.#maxPasses = options.maxPasses ?? null;
  }

  get stopped(): boolean {
    return this.#stopped;
  }

  get passes(): number {
    return this.#passes;
  }

  /**
   * Latching stop. Checked before every side effect, so a pass already in
   * flight cannot publish after the stop was requested.
   */
  stop(): void {
    this.#stopped = true;
  }

  /** One deterministic pass over every configured workspace. */
  scanOnce(): readonly ScanPassResult[] {
    if (this.#stopped) return [];
    if (this.#maxPasses !== null && this.#passes >= this.#maxPasses) {
      this.#stopped = true;
      return [];
    }
    this.#passes += 1;
    const at = this.#clock();
    const results: ScanPassResult[] = [];
    for (const workspaceId of this.#workspaceIds) {
      if (this.#stopped) break;
      results.push(this.#scanWorkspace(workspaceId, at));
    }
    if (this.#maxPasses !== null && this.#passes >= this.#maxPasses) {
      this.#stopped = true;
    }
    return Object.freeze(results);
  }

  #scanWorkspace(workspaceId: string, at: string): ScanPassResult {
    const errors: string[] = [];
    let workspaceKnown = false;
    try {
      workspaceKnown = this.#store.workspaceHasAuthority(workspaceId);
    } catch (error) {
      errors.push(
        `workspace identity scan failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    let emitted = 0;
    let expired: readonly string[] = [];
    let retired: readonly string[] = [];
    let resurfaced: readonly string[] = [];
    let skippedByEmissionCap = 0;
    let expiredMemories: readonly string[] = [];

    if (!this.#stopped) {
      try {
        expiredMemories = this.#memoryController
          .expireMemories(workspaceId, at)
          .map((memory) => memory.memoryId);
      } catch (error) {
        errors.push(
          `memory expiry scan failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    // Attention derivation writes exclusively through the gate under a
    // registered rule. The preceding expiry pass is the one other writer:
    // a deterministic controller transition driven by an explicit validity
    // boundary already stored on a human-approved memory.
    if (!this.#stopped) {
      try {
        const sweep = this.#attention.sweep(workspaceId, at);
        emitted = sweep.emitted.length;
        expired = sweep.expiredCardIds;
        retired = sweep.retiredCardIds;
        resurfaced = sweep.resurfacedCardIds;
        skippedByEmissionCap = sweep.skippedByEmissionCap;
      } catch (error) {
        errors.push(
          `attention sweep failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    let unsettledActions: ScanPassResult['unsettledActions'] = [];
    try {
      unsettledActions = this.#store
        .listUnsettledActions(workspaceId)
        .map((state) => ({
          actionId: state.actionId,
          capabilityId: state.capabilityId,
          state: state.state,
        }));
    } catch (error) {
      errors.push(
        `unsettled action scan failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    let capabilityGaps: ScanPassResult['capabilityGaps'] = [];
    let blockedTaskIds: readonly string[] = [];
    try {
      const workspaceOperator: PrincipalBinding = {
        ...this.#operator,
        workspaceId: workspaceId as PrincipalBinding['workspaceId'],
      };
      const plan = this.#agency.planState(workspaceId, workspaceOperator, at);
      capabilityGaps = plan.gapSeeds.map((seed) => ({
        capabilityId: seed.requiredCapabilityId,
        availability: seed.availability,
        taskId: seed.taskId,
      }));
      blockedTaskIds = plan.tasks
        .filter((task) => task.derivedStatus === 'blocked')
        .map((task) => task.taskId);
    } catch (error) {
      errors.push(
        `plan scan failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    return {
      workspaceId,
      workspaceKnown,
      at,
      emitted,
      expired,
      expiredMemories,
      retired,
      resurfaced,
      skippedByEmissionCap,
      unsettledActions,
      capabilityGaps,
      blockedTaskIds,
      errors,
    };
  }
}

export interface ScannerLoopOptions {
  /**
   * Whether the interval timer should hold the process open.
   *
   * The default is false, and that default is load-bearing: when the
   * scanner is EMBEDDED in another process (the API, a test), a loop that
   * outlives its owner is a bug. But a dedicated worker process is exactly
   * the case where the timer must hold the event loop — otherwise the
   * "resident" worker runs one pass and exits, which is what happened
   * before this option existed.
   */
  readonly keepProcessAlive?: boolean;
}

/** Run the scanner on an interval until stopped. */
export const runScannerLoop = (
  scanner: ContinuumScanner,
  intervalMs: number,
  onPass: (results: readonly ScanPassResult[]) => void,
  options: ScannerLoopOptions = {},
): (() => void) => {
  if (
    !Number.isSafeInteger(intervalMs) ||
    intervalMs < 1_000 ||
    intervalMs > MAX_SCANNER_INTERVAL_MS
  ) {
    throw new Error(
      `the scanner interval must be a safe integer of at least 1000ms and at most ${String(MAX_SCANNER_INTERVAL_MS)}ms`,
    );
  }
  if (scanner.stopped) return () => {};
  const timer = setInterval(() => {
    if (scanner.stopped) {
      clearInterval(timer);
      return;
    }
    const results = scanner.scanOnce();
    onPass(results);
    if (scanner.stopped) clearInterval(timer);
  }, intervalMs);
  if (options.keepProcessAlive !== true) timer.unref?.();
  return () => {
    scanner.stop();
    clearInterval(timer);
  };
};
