import { randomUUID } from 'node:crypto';
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import type { Stats } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';

import { WorkspaceIdSchema } from '@continuum/contracts';
import { sha256Utf8 } from '@continuum/memory-kernel';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';

/**
 * sha256Utf8 returns a bare hex digest; every stored contract expects the
 * prefixed form. Converting here (once) keeps adapters from each inventing
 * their own convention.
 */
const digestOf = (text: string): string => `sha256:${sha256Utf8(text)}`;

/**
 * The execution adapter contract. `execute` produces the real effect;
 * `verify` reads the target system back through an INDEPENDENT path and
 * reports what is actually there. The two must not share a return value:
 * an adapter that verifies by returning what it just wrote proves nothing,
 * which is the failure this split exists to prevent.
 *
 * Idea provenance: video_inspired (formal business actions behind one
 * surface), extended with Continuum's verification requirement.
 */
export interface ActionAdapter {
  readonly adapterId: string;
  readonly capabilityId: string;
  /** Deterministic effect identity for this parameter set. */
  effectKey(input: ActionAdapterInput): string;
  /**
   * The scope the effect operates in, derived from its own parameters, for
   * grant containment and constraint overlap. Optional: an adapter that
   * declares none leaves the caller's scope (default '/') in force. The
   * gate consults it only when the request carries no explicit scope — an
   * HTTP `action.request` never does, and an authorization evaluated at '/'
   * can never be contained by a scoped grant (2026-08-26, scene-2 dry run).
   */
  scopePath?(input: ActionAdapterInput): string;
  /** Content hash the verifier must find; computed before the effect runs. */
  expectedOutcome(input: ActionAdapterInput): {
    readonly sha256: string;
    readonly summary: string;
  };
  execute(input: ActionAdapterInput): Promise<ActionEffectResult>;
  verify(input: ActionAdapterInput): Promise<ActionVerifyResult>;
  /**
   * What this effect reads and what it writes, computed from the same
   * state `expectedOutcome` sees. Declared on the adapter because only the
   * adapter knows; recorded by the gate because only the gate can prove it
   * happened.
   */
  provenance(input: ActionAdapterInput): ActionProvenance;
  /** Best-effort reversal for a compensable effect; never automatic. */
  compensate?(input: ActionAdapterInput): Promise<ActionEffectResult>;
}

export interface ActionAdapterInput {
  readonly store: ContinuumSQLiteStore;
  readonly workspaceId: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly now: string;
  /** Aborted when the gate's wall-clock bound expires. Adapters must honor it. */
  readonly signal?: AbortSignal;
}

/**
 * What an effect consumed and produced, so correction propagation can
 * reach it. Without this the impact graph stops at the plan and reports
 * "no already-executed effects were found" while a stale artifact built
 * from the corrected fact sits on disk.
 */
export interface ActionProvenance {
  /** Memory ids whose content went INTO the effect. */
  readonly consumedMemoryIds: readonly string[];
  /** Stable identity of the thing outside Continuum that was written. */
  readonly producedObjectId: string;
}

export interface ActionEffectResult {
  /**
   * 'unknown' is a first-class outcome, not an error: a timeout or an
   * interrupted write means the effect may already exist, and calling that
   * a failure is how systems double-send.
   */
  readonly disposition: 'applied' | 'unknown';
  readonly detail: string;
}

export interface ActionVerifyResult {
  readonly observedSha256: string;
  readonly observedSummary: string;
  readonly detail: string | null;
}

const requireString = (
  params: Readonly<Record<string, unknown>>,
  key: string,
): string => {
  const value = params[key];
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`action parameter ${key} must be a non-empty string`);
  }
  return value;
};

/** Absolute, non-traversing destination inside an operator-chosen root. */
const resolveExportPath = (
  exportRoot: string,
  workspaceId: string,
  fileName: string,
): string => {
  if (!isAbsolute(exportRoot)) {
    throw new Error('the export root must be an absolute path');
  }
  const workspace = WorkspaceIdSchema.parse(workspaceId);
  if (!/^[a-z0-9][a-z0-9._-]{0,127}\.md$/u.test(fileName)) {
    throw new Error(
      'the export file name must be a simple lowercase .md name with no path separators',
    );
  }
  const target = resolve(exportRoot, workspace, fileName);
  if (!target.startsWith(`${resolve(exportRoot)}/`)) {
    throw new Error('the export target escaped its configured root');
  }
  return target;
};

const pathState = (path: string): Stats | null => {
  try {
    return lstatSync(path);
  } catch (error) {
    if (
      error !== null &&
      typeof error === 'object' &&
      (error as { code?: unknown }).code === 'ENOENT'
    ) {
      return null;
    }
    throw error;
  }
};

const assertSafeExportPaths = (
  exportRoot: string,
  workspaceId: string,
  target: string,
): void => {
  const rootState = pathState(exportRoot);
  if (
    rootState !== null &&
    (!rootState.isDirectory() || rootState.isSymbolicLink())
  ) {
    throw new Error('the export root must be a real directory, not a symbolic link');
  }
  const workspaceDirectory = resolve(exportRoot, WorkspaceIdSchema.parse(workspaceId));
  const workspaceState = pathState(workspaceDirectory);
  if (
    workspaceState !== null &&
    (!workspaceState.isDirectory() || workspaceState.isSymbolicLink())
  ) {
    throw new Error(
      'the Workspace export directory must be a real directory, not a symbolic link',
    );
  }
  const targetState = pathState(target);
  if (
    targetState !== null &&
    (!targetState.isFile() || targetState.isSymbolicLink())
  ) {
    throw new Error('the export target must be a regular file, not a link or device');
  }
};

const prepareExportTarget = (
  exportRoot: string,
  workspaceId: string,
  fileName: string,
): string => {
  const target = resolveExportPath(exportRoot, workspaceId, fileName);
  assertSafeExportPaths(exportRoot, workspaceId, target);
  mkdirSync(exportRoot, { recursive: true, mode: 0o700 });
  const workspaceDirectory = dirname(target);
  if (pathState(workspaceDirectory) === null) {
    mkdirSync(workspaceDirectory, { recursive: false, mode: 0o700 });
  }
  assertSafeExportPaths(exportRoot, workspaceId, target);
  return target;
};

const writeAtomicPrivateFile = (target: string, contents: string): void => {
  const staging = resolve(
    dirname(target),
    `.${target.slice(target.lastIndexOf('/') + 1)}.${randomUUID()}.partial`,
  );
  try {
    writeFileSync(staging, contents, {
      encoding: 'utf8',
      flag: 'wx',
      mode: 0o600,
    });
    renameSync(staging, target);
    chmodSync(target, 0o600);
  } catch (error) {
    // The staging file belongs to this exact attempt and is fully
    // regenerable. If rename already consumed it, ENOENT is a safe no-op.
    try {
      unlinkSync(staging);
    } catch {
      // Cleanup must not overwrite the original filesystem failure or make
      // a claim about whether the final target landed.
    }
    throw error;
  }
};

/**
 * Render the brief from authority. Deterministic for a given database
 * state and title, so `expectedOutcome` can be computed before the write
 * and compared against the independent read-back afterwards.
 */
const renderContinuityBrief = (
  input: ActionAdapterInput,
): { body: string; summary: string } => {
  const title = requireString(input.params, 'title');
  const memories = input.store
    .listMemories(input.workspaceId)
    .filter((memory) => memory.status === 'active');
  const intents = input.store.listAgencyRecords(input.workspaceId, {
    kinds: ['intent'],
    statuses: ['active'],
  });
  const constraints = input.store.listAgencyRecords(input.workspaceId, {
    kinds: ['constraint'],
    statuses: ['active'],
  });
  const decisions = input.store.listAgencyRecords(input.workspaceId, {
    kinds: ['decision'],
    statuses: ['active'],
  });

  const lines: string[] = [
    `# ${title}`,
    '',
    'Generated by Continuum from authority records. Every line below is a',
    'projection of stored, approved state; nothing here is model-authored.',
    '',
    `## Active memories (${String(memories.length)})`,
    '',
  ];
  for (const memory of memories) {
    lines.push(`- [${memory.scopePath}] ${memory.canonicalClaim}`);
  }
  lines.push('', `## Active intents (${String(intents.length)})`, '');
  for (const entry of intents) {
    if (entry.record.protocol !== 'continuum.intent-record.v1') continue;
    lines.push(`- ${entry.record.title}: ${entry.record.goal}`);
  }
  lines.push('', `## Active constraints (${String(constraints.length)})`, '');
  for (const entry of constraints) {
    if (entry.record.protocol !== 'continuum.constraint-record.v1') continue;
    lines.push(`- ${entry.record.statement}`);
  }
  lines.push('', `## Standing decisions (${String(decisions.length)})`, '');
  for (const entry of decisions) {
    if (entry.record.protocol !== 'continuum.decision-record.v1') continue;
    lines.push(`- ${entry.record.question} → ${entry.record.selectedKey}`);
  }
  lines.push('');
  return {
    body: lines.join('\n'),
    summary: `continuity brief "${title}": ${String(memories.length)} memories, ${String(intents.length)} intents, ${String(constraints.length)} constraints, ${String(decisions.length)} decisions`,
  };
};

/**
 * The first real action on the plane: a local file export. Local by
 * deliberate choice — it exercises every honest-execution mechanism
 * (idempotent effect key, pre-computed expectation, atomic write,
 * independent read-back, compensation) with a zero-cost, zero-third-party
 * effect. Remote adapters are a registry entry away, not an architecture
 * change.
 */
export const createContinuityBriefExporter = (
  exportRoot: string,
): ActionAdapter => ({
  adapterId: 'continuity-brief-exporter',
  capabilityId: 'export.continuity.brief',

  effectKey(input) {
    const fileName = requireString(input.params, 'fileName');
    // Validate the destination here, at request time: an unusable target
    // must be refused before an attempt is recorded, not after.
    const target = resolveExportPath(exportRoot, input.workspaceId, fileName);
    assertSafeExportPaths(exportRoot, input.workspaceId, target);
    return `export.continuity.brief:${input.workspaceId}:${fileName}`;
  },

  expectedOutcome(input) {
    const rendered = renderContinuityBrief(input);
    return { sha256: digestOf(rendered.body), summary: rendered.summary };
  },

  provenance(input) {
    const fileName = requireString(input.params, 'fileName');
    const target = resolveExportPath(exportRoot, input.workspaceId, fileName);
    return {
      // Exactly the memories the rendered brief asserts, so correcting one
      // reaches this export and the file it wrote.
      consumedMemoryIds: input.store
        .listMemories(input.workspaceId)
        .filter((memory) => memory.status === 'active')
        .map((memory) => memory.memoryId),
      // Absolute paths are host-private and unbounded. Commit the exact
      // target into a stable, bounded identity instead of copying the path
      // into an authority node that caps IDs at 256 characters.
      producedObjectId: `file:${digestOf(target)}`,
    };
  },

  async execute(input) {
    const fileName = requireString(input.params, 'fileName');
    const target = prepareExportTarget(exportRoot, input.workspaceId, fileName);
    const rendered = renderContinuityBrief(input);
    if (input.signal?.aborted === true) {
      return { disposition: 'unknown', detail: 'export was aborted before writing' };
    }
    // Write-then-rename: a reader never observes a partial brief, and an
    // interrupted export leaves either the old file or the new one.
    try {
      writeAtomicPrivateFile(target, rendered.body);
    } catch (error) {
      // The rename may or may not have landed; say so rather than guessing.
      return {
        disposition: 'unknown',
        detail: `export interrupted: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
    return {
      disposition: 'applied',
      detail: `wrote ${String(Buffer.byteLength(rendered.body, 'utf8'))} bytes`,
    };
  },

  async verify(input) {
    const fileName = requireString(input.params, 'fileName');
    const target = resolveExportPath(exportRoot, input.workspaceId, fileName);
    assertSafeExportPaths(exportRoot, input.workspaceId, target);
    // Independent read: the file on disk, not the buffer we just wrote.
    let contents: string;
    try {
      contents = readFileSync(target, 'utf8');
    } catch (error) {
      return {
        observedSha256: digestOf(''),
        observedSummary: 'no exported file is present at the target path',
        detail: error instanceof Error ? error.message : String(error),
      };
    }
    const stats = statSync(target);
    return {
      observedSha256: digestOf(contents),
      observedSummary: `read back ${String(stats.size)} bytes from the exported brief`,
      detail: null,
    };
  },

  async compensate(input) {
    const fileName = requireString(input.params, 'fileName');
    const target = prepareExportTarget(exportRoot, input.workspaceId, fileName);
    // Compensation supersedes rather than deletes: project data is never
    // removed by an agent, so the reversal is a withdrawal marker.
    try {
      if (input.signal?.aborted === true) {
        return {
          disposition: 'unknown',
          detail: 'withdrawal was aborted before writing',
        };
      }
      writeAtomicPrivateFile(
        target,
        `# Withdrawn\n\nThis export was withdrawn at ${input.now} because the facts it was built from were corrected.\n`,
      );
    } catch (error) {
      return {
        disposition: 'unknown',
        detail: `withdrawal marker could not be written: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
    return { disposition: 'applied', detail: 'withdrawal marker written' };
  },
});

/**
 * The adapter registry. A capability with no adapter is honestly
 * unavailable — the plane refuses rather than improvising, which is what
 * turns a missing tool into a CapabilityGap instead of a fabricated result.
 */
export class ActionAdapterRegistry {
  readonly #byCapability: Map<string, ActionAdapter>;

  constructor(adapters: readonly ActionAdapter[]) {
    this.#byCapability = new Map();
    for (const adapter of adapters) {
      if (this.#byCapability.has(adapter.capabilityId)) {
        throw new Error(
          `two adapters claim capability ${adapter.capabilityId}`,
        );
      }
      this.#byCapability.set(adapter.capabilityId, adapter);
    }
  }

  find(capabilityId: string): ActionAdapter | null {
    return this.#byCapability.get(capabilityId) ?? null;
  }

  capabilityIds(): readonly string[] {
    return [...this.#byCapability.keys()].sort();
  }
}
