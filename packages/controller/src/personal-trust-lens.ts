import {
  CanonicalTimestampSchema,
  MemoryIdSchema,
  PersonalTrustLensContextSchema,
  PersonalTrustLensExplanationRecordSchema,
  PersonalTrustLensExplanationSchema,
  RequestIdSchema,
  Sha256DigestSchema,
  WorkspaceIdSchema,
  type PersonalTrustLensContext,
  type PersonalTrustLensExplanation,
  type AnyPersonalTrustLensRecord,
  type PersonalTrustLensExplanationRecord,
} from '@continuum/contracts';
import {
  analyzeBazaarCandidate,
  type BazaarCandidate,
  type BazaarItemKind,
  type BazaarSearchItem,
  type BazaarSearchPage,
  type CandidateCapabilityReport,
} from '@continuum/bazaar-trust-lens';
import {
  canonicalJson,
  cloneAndFreezeJson,
  sha256CanonicalJson,
  sha256Utf8,
  type JsonValue,
} from '@continuum/memory-kernel';
import {
  MindsAuditRecordSchema,
  MindsInvocationReceiptSchema,
  type MindsAdapter,
  type MindsAuditRecord,
  type MindsCallAuthorization,
} from '@continuum/minds-adapter';
import {
  ContinuumSQLiteStore,
  type StoredPersonalTrustLensExplanation,
} from '@continuum/storage-sqlite';
import { z } from 'zod';

import { deterministicId } from './ids.js';

const fail = (message: string): never => {
  throw new Error(message);
};

/** The closed legacy flow may only ever touch v1 records it itself wrote. */
const legacyV1Record = (
  record: AnyPersonalTrustLensRecord,
): PersonalTrustLensExplanationRecord => {
  if (record.protocol !== 'continuum.personal-trust-lens-record.v1') {
    throw new Error(
      'Personal Trust Lens request was settled by the durable task path',
    );
  }
  return record;
};

const MAX_CONTEXT_BYTES = 900_000;
const BazaarKindSchema = z.enum(['app', 'skill']);
const BazaarIdSchema = z
  .string()
  .min(1)
  .max(256)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/u);

const uniqueMemoryIds = z
  .array(MemoryIdSchema)
  .max(32)
  .superRefine((values, context) => {
    if (new Set(values).size !== values.length) {
      context.addIssue({ code: 'custom', message: 'memory IDs must be unique' });
    }
  });

export const PersonalTrustLensRequestSchema = z
  .object({
    requestId: RequestIdSchema,
    workspaceId: WorkspaceIdSchema,
    kind: BazaarKindSchema,
    candidateId: BazaarIdSchema,
    question: z.string().trim().min(1).max(8_000),
    selectedMemoryIds: uniqueMemoryIds.default([]),
    operatorContext: z.array(z.string().trim().min(1).max(8_000)).max(16).default([]),
    askedAt: CanonicalTimestampSchema,
  })
  .strict();

export const PersonalTrustLensExecuteSchema = PersonalTrustLensRequestSchema.extend({
  payloadSha256: Sha256DigestSchema,
  renderedContextSha256: Sha256DigestSchema,
}).strict();

export type PersonalTrustLensRequest = z.infer<
  typeof PersonalTrustLensRequestSchema
>;
export type PersonalTrustLensExecute = z.infer<
  typeof PersonalTrustLensExecuteSchema
>;

export interface BazaarTrustLensPort {
  searchApps(options: {
    readonly query: string;
    readonly max?: number;
    readonly signal?: AbortSignal;
  }): Promise<BazaarSearchPage>;
  searchSkills(options: {
    readonly query: string;
    readonly max?: number;
    readonly signal?: AbortSignal;
  }): Promise<BazaarSearchPage>;
  inspectApp(
    id: string,
    options?: { readonly summary?: BazaarSearchItem; readonly signal?: AbortSignal },
  ): Promise<BazaarCandidate>;
  inspectSkill(
    id: string,
    options?: { readonly summary?: BazaarSearchItem; readonly signal?: AbortSignal },
  ): Promise<BazaarCandidate>;
}

export interface PersonalTrustLensProviderResult {
  readonly value: unknown;
  readonly receipt: unknown;
  readonly completedAudit: unknown;
}

export interface PersonalTrustLensExplanationProvider {
  explain(context: PersonalTrustLensContext): Promise<PersonalTrustLensProviderResult>;
}

export type PersonalTrustLensAuthorizationProvider = (
  context: PersonalTrustLensContext,
) => Promise<MindsCallAuthorization>;

export class MindsBackedPersonalTrustLensExplainer
  implements PersonalTrustLensExplanationProvider
{
  readonly #adapter: MindsAdapter;
  readonly #authorizationProvider: PersonalTrustLensAuthorizationProvider;

  constructor(
    adapter: MindsAdapter,
    authorizationProvider: PersonalTrustLensAuthorizationProvider,
  ) {
    this.#adapter = adapter;
    this.#authorizationProvider = authorizationProvider;
  }

  async explain(
    context: PersonalTrustLensContext,
  ): Promise<PersonalTrustLensProviderResult> {
    const authorization = await this.#authorizationProvider(context);
    const result = await this.#adapter.explainBazaarCandidate(
      context,
      authorization,
    );
    return Object.freeze({
      value: result.value,
      receipt: result.receipt,
      completedAudit: result.completedAudit,
    });
  }
}

export interface PersonalTrustLensPresentation {
  readonly protocol: 'continuum.personal-trust-lens-presentation.v1';
  readonly requestId: string;
  readonly workspaceId: string;
  readonly candidateKind: BazaarItemKind;
  readonly candidateId: string;
  readonly candidateFingerprint: string;
  readonly reportSha256: string;
  readonly payloadSha256: string;
  readonly questionSha256: string;
  readonly approvedContext: readonly {
    readonly contextId: string;
    readonly sourceKind: 'active_memory' | 'operator_statement';
    readonly sourceId: string | null;
    readonly sourceDigest: string | null;
  }[];
  readonly effect: 'one_minds_explanation_call';
  readonly authority: 'non_authoritative_explanation_only';
}

export interface PersonalTrustLensEgressManifest {
  readonly protocol: 'continuum.personal-trust-lens-egress-manifest.v1';
  readonly task: 'explanation';
  readonly payloadSha256: string;
  readonly candidateFingerprint: string;
  readonly includesPublicCatalogEvidence: true;
  readonly activeMemoryIds: readonly string[];
  readonly operatorContextIds: readonly string[];
  readonly sentFields: readonly [
    'candidate',
    'deterministic_findings',
    'approved_context',
    'question',
  ];
  readonly cognitionSpend: true;
}

export interface PreparedPersonalTrustLens {
  readonly disposition: 'prepared';
  readonly report: CandidateCapabilityReport;
  readonly context: PersonalTrustLensContext;
  readonly egressManifest: PersonalTrustLensEgressManifest;
  readonly presentation: PersonalTrustLensPresentation;
  readonly renderedContextSha256: string;
}

export interface PersonalTrustLensExplanationResult {
  readonly disposition: 'explained' | 'replayed';
  readonly report: CandidateCapabilityReport | null;
  readonly record: PersonalTrustLensExplanationRecord;
  readonly staleMemoryIds: readonly string[];
}

export interface PersonalTrustLensControllerOptions {
  readonly store: ContinuumSQLiteStore;
  readonly bazaar: BazaarTrustLensPort;
  readonly provider: PersonalTrustLensExplanationProvider;
  readonly maxContextBytes?: number;
}

interface BuiltCandidateContext {
  readonly report: CandidateCapabilityReport;
  readonly context: PersonalTrustLensContext;
  readonly egressManifest: PersonalTrustLensEgressManifest;
  readonly presentation: PersonalTrustLensPresentation;
  readonly renderedContextSha256: string;
}

/** Stable digest of the deterministic report, excluding observation metadata. */
export const stableCandidateReportDigest = (
  report: CandidateCapabilityReport,
): `sha256:${string}` => {
  const { observedAt: _observedAt, sourceEndpoint: _sourceEndpoint, ...candidate } =
    report.candidate;
  return sha256CanonicalJson({ ...report, candidate });
};

export class PersonalTrustLensController {
  readonly #store: ContinuumSQLiteStore;
  readonly #bazaar: BazaarTrustLensPort;
  readonly #provider: PersonalTrustLensExplanationProvider;
  readonly #maxContextBytes: number;

  constructor(options: PersonalTrustLensControllerOptions) {
    this.#store = options.store;
    this.#bazaar = options.bazaar;
    this.#provider = options.provider;
    this.#maxContextBytes = options.maxContextBytes ?? MAX_CONTEXT_BYTES;
    if (
      !Number.isSafeInteger(this.#maxContextBytes) ||
      this.#maxContextBytes < 10_000 ||
      this.#maxContextBytes > 1_048_576
    ) {
      throw new Error('Personal Trust Lens context budget must be 10000..1048576 bytes');
    }
  }

  async search(
    kind: BazaarItemKind,
    query: string,
    maximum = 20,
    signal?: AbortSignal,
  ): Promise<BazaarSearchPage> {
    const parsedKind = BazaarKindSchema.parse(kind);
    return parsedKind === 'app'
      ? this.#bazaar.searchApps({ query, max: maximum, ...(signal ? { signal } : {}) })
      : this.#bazaar.searchSkills({ query, max: maximum, ...(signal ? { signal } : {}) });
  }

  async inspect(
    kind: BazaarItemKind,
    candidateId: string,
    summary?: BazaarSearchItem,
    signal?: AbortSignal,
  ): Promise<CandidateCapabilityReport> {
    const parsedKind = BazaarKindSchema.parse(kind);
    const id = BazaarIdSchema.parse(candidateId);
    const options = {
      ...(summary === undefined ? {} : { summary }),
      ...(signal === undefined ? {} : { signal }),
    };
    const candidate =
      parsedKind === 'app'
        ? await this.#bazaar.inspectApp(id, options)
        : await this.#bazaar.inspectSkill(id, options);
    return cloneAndFreezeJson(
      analyzeBazaarCandidate(candidate),
    ) as CandidateCapabilityReport;
  }

  async prepare(
    rawInput: PersonalTrustLensRequest,
    summary?: BazaarSearchItem,
  ): Promise<PreparedPersonalTrustLens | PersonalTrustLensExplanationResult> {
    const input = PersonalTrustLensRequestSchema.parse(rawInput);
    const existing = this.#store.getPersonalTrustLensExplanationByRequestId(
      input.workspaceId,
      input.requestId,
    );
    if (existing !== null) return this.#replay(existing, input);
    const built = await this.#build(input, summary);
    return cloneAndFreezeJson({
      disposition: 'prepared' as const,
      ...built,
    }) as PreparedPersonalTrustLens;
  }

  async explain(
    rawInput: PersonalTrustLensExecute,
    summary?: BazaarSearchItem,
  ): Promise<PersonalTrustLensExplanationResult> {
    const input = PersonalTrustLensExecuteSchema.parse(rawInput);
    const existing = this.#store.getPersonalTrustLensExplanationByRequestId(
      input.workspaceId,
      input.requestId,
    );
    if (existing !== null) return this.#replay(existing, input);

    const built = await this.#build(input, summary);
    if (
      input.payloadSha256 !== built.egressManifest.payloadSha256 ||
      input.renderedContextSha256 !== built.renderedContextSha256
    ) {
      fail(
        'Personal Trust Lens confirmation is stale or does not match the exact outbound context',
      );
    }
    const parsed = this.#parseProviderResult(
      await this.#provider.explain(built.context),
      built.context,
    );
    const explanationId = deterministicId(
      'tle',
      'continuum.personal-trust-lens.explanation.v1',
      [input.workspaceId, input.requestId],
    );
    const contextSha256 = sha256CanonicalJson(
      cloneAndFreezeJson(built.context) as JsonValue,
    );
    const explanationSha256 = sha256CanonicalJson(
      cloneAndFreezeJson(parsed.explanation) as JsonValue,
    );
    const record = PersonalTrustLensExplanationRecordSchema.parse({
      protocol: 'continuum.personal-trust-lens-record.v1',
      context: built.context,
      explanation: parsed.explanation,
      invocationReceipt: parsed.receipt,
      receipt: {
        protocol: 'continuum.personal-trust-lens-receipt.v1',
        explanationId,
        requestId: input.requestId,
        workspaceId: input.workspaceId,
        candidateKind: built.context.candidate.kind,
        candidateId: built.context.candidate.id,
        candidateFingerprint:
          built.context.candidate.observableSurfaceFingerprint,
        reportSha256: built.context.reportSha256,
        contextSha256,
        explanationSha256,
        interactionId: parsed.receipt.interactionId,
        replyFingerprint: parsed.receipt.replyFingerprint,
        createdAt: parsed.receipt.completedAt,
      },
    });
    const committed = this.#store.commitPersonalTrustLensExplanation({
      audit: {
        interactionId: parsed.completedAudit.interactionId,
        phase: 'COMPLETED',
        task: 'explanation',
        workspaceId: parsed.completedAudit.workspaceId,
        replyFingerprint: parsed.completedAudit.replyFingerprint,
        createdAt: parsed.completedAudit.occurredAt,
        record: parsed.completedAudit as unknown as JsonValue,
      },
      record,
    });
    // A durable-task (v2) settlement already owns this request ID; the
    // closed legacy flow must never adopt or reinterpret it.
    const storedRecord = legacyV1Record(committed.stored.record);
    return cloneAndFreezeJson({
      disposition:
        committed.disposition === 'committed' ? 'explained' : 'replayed',
      report: built.report,
      record: storedRecord,
      staleMemoryIds:
        committed.disposition === 'committed'
          ? []
          : this.#staleMemoryIds(storedRecord.context),
    }) as PersonalTrustLensExplanationResult;
  }

  async #build(
    input: PersonalTrustLensRequest,
    summary?: BazaarSearchItem,
  ): Promise<BuiltCandidateContext> {
    const status = this.#store.status();
    if (status.mode !== 'READ_WRITE' || status.authorityIntegrity !== 'verified') {
      fail('Personal Trust Lens explanation requires a verified writable authority store');
    }
    const report = await this.inspect(input.kind, input.candidateId, summary);
    const approvedContext = [
      ...input.selectedMemoryIds.map((memoryId) => {
        const memory = this.#store.getMemory(memoryId);
        if (
          memory === null ||
          memory.workspaceId !== input.workspaceId ||
          memory.status !== 'active' ||
          memory.epistemicMode !== 'human_approved'
        ) {
          return fail(
            `selected Trust Lens memory ${memoryId} is absent, cross-workspace, or not active human-approved memory`,
          );
        }
        return {
          contextId: `ctx.memory.${memory.memoryId}`,
          sourceKind: 'active_memory' as const,
          sourceId: memory.memoryId,
          statement: `${memory.subject}: ${memory.canonicalClaim}`,
          sourceDigest: sha256CanonicalJson(memory),
        };
      }),
      ...input.operatorContext.map((statement, index) => ({
        contextId: `ctx.operator.${String(index + 1).padStart(3, '0')}`,
        sourceKind: 'operator_statement' as const,
        sourceId: null,
        statement,
        sourceDigest: null,
      })),
    ];
    const reportSha256 = stableCandidateReportDigest(report);
    const context = PersonalTrustLensContextSchema.parse({
      protocol: 'continuum.personal-trust-lens-context.v1',
      requestId: input.requestId,
      workspaceId: input.workspaceId,
      question: input.question,
      reportSha256,
      candidate: {
        kind: report.candidate.kind,
        id: report.candidate.id,
        name: report.candidate.name,
        provider: report.candidate.provider,
        version: report.candidate.version,
        observableSurfaceFingerprint: report.observableSurfaceFingerprint,
      },
      evidenceCompleteness: report.evidenceCompleteness,
      assessment: report.assessment,
      capabilityExposure: report.capabilityExposure.map((entry) => ({
        dimension: entry.dimension,
        level: entry.level,
        basis: entry.basis,
        summary: entry.summary,
        evidenceIds: entry.evidenceIds,
      })),
      blastRadius: report.blastRadius,
      signals: report.signals,
      evidence: report.evidence,
      approvedContext,
      preparedAt: input.askedAt,
    });
    const contextBytes = new TextEncoder().encode(canonicalJson(context)).byteLength;
    if (contextBytes > this.#maxContextBytes) {
      fail(
        `Personal Trust Lens context is ${String(contextBytes)} bytes and exceeds the configured ${String(this.#maxContextBytes)}-byte Minds egress budget; the deterministic report remains available`,
      );
    }
    const payloadSha256 = sha256CanonicalJson(
      cloneAndFreezeJson(context) as JsonValue,
    );
    const presentation: PersonalTrustLensPresentation = {
      protocol: 'continuum.personal-trust-lens-presentation.v1',
      requestId: input.requestId,
      workspaceId: input.workspaceId,
      candidateKind: input.kind,
      candidateId: input.candidateId,
      candidateFingerprint: report.observableSurfaceFingerprint,
      reportSha256,
      payloadSha256,
      questionSha256: `sha256:${sha256Utf8(input.question)}`,
      approvedContext: approvedContext.map((entry) => ({
        contextId: entry.contextId,
        sourceKind: entry.sourceKind,
        sourceId: entry.sourceId,
        sourceDigest: entry.sourceDigest,
      })),
      effect: 'one_minds_explanation_call',
      authority: 'non_authoritative_explanation_only',
    };
    const egressManifest: PersonalTrustLensEgressManifest = {
      protocol: 'continuum.personal-trust-lens-egress-manifest.v1',
      task: 'explanation',
      payloadSha256,
      candidateFingerprint: report.observableSurfaceFingerprint,
      includesPublicCatalogEvidence: true,
      activeMemoryIds: approvedContext.flatMap((entry) =>
        entry.sourceKind === 'active_memory' && entry.sourceId !== null
          ? [entry.sourceId]
          : [],
      ),
      operatorContextIds: approvedContext.flatMap((entry) =>
        entry.sourceKind === 'operator_statement' ? [entry.contextId] : [],
      ),
      sentFields: [
        'candidate',
        'deterministic_findings',
        'approved_context',
        'question',
      ],
      cognitionSpend: true,
    };
    return cloneAndFreezeJson({
      disposition: 'prepared' as const,
      report,
      context,
      egressManifest,
      presentation,
      renderedContextSha256: sha256CanonicalJson(presentation),
    }) as BuiltCandidateContext;
  }

  #parseProviderResult(
    raw: PersonalTrustLensProviderResult,
    context: PersonalTrustLensContext,
  ): {
    readonly explanation: PersonalTrustLensExplanation;
    readonly receipt: z.infer<typeof MindsInvocationReceiptSchema>;
    readonly completedAudit: MindsAuditRecord;
  } {
    const explanation = PersonalTrustLensExplanationSchema.parse(raw.value);
    const receipt = MindsInvocationReceiptSchema.parse(raw.receipt);
    const completedAudit = MindsAuditRecordSchema.parse(raw.completedAudit);
    if (
      receipt.task !== 'explanation' ||
      completedAudit.phase !== 'COMPLETED' ||
      completedAudit.task !== 'explanation' ||
      completedAudit.workspaceId !== context.workspaceId ||
      completedAudit.interactionId !== receipt.interactionId ||
      completedAudit.alias !== receipt.alias ||
      completedAudit.requestSha256 !== receipt.requestSha256 ||
      completedAudit.replySha256 !== receipt.replySha256 ||
      completedAudit.replyFingerprint !== receipt.replyFingerprint ||
      completedAudit.deliveryPath !== receipt.deliveryPath ||
      completedAudit.occurredAt !== receipt.completedAt ||
      explanation.candidateId !== context.candidate.id ||
      explanation.candidateFingerprint !==
        context.candidate.observableSurfaceFingerprint
    ) {
      fail('Personal Trust Lens provider result is not bound to its context and audit');
    }
    return Object.freeze({ explanation, receipt, completedAudit });
  }

  #replay(
    stored: StoredPersonalTrustLensExplanation,
    input: PersonalTrustLensRequest,
  ): PersonalTrustLensExplanationResult {
    const context = legacyV1Record(stored.record).context;
    const storedMemoryIds = context.approvedContext.flatMap((entry) =>
      entry.sourceKind === 'active_memory' && entry.sourceId !== null
        ? [entry.sourceId]
        : [],
    );
    const storedOperatorContext = context.approvedContext.flatMap((entry) =>
      entry.sourceKind === 'operator_statement' ? [entry.statement] : [],
    );
    if (
      context.workspaceId !== input.workspaceId ||
      context.candidate.kind !== input.kind ||
      context.candidate.id !== input.candidateId ||
      context.question !== input.question ||
      canonicalJson(storedMemoryIds) !== canonicalJson(input.selectedMemoryIds) ||
      canonicalJson(storedOperatorContext) !== canonicalJson(input.operatorContext)
    ) {
      fail(
        'Personal Trust Lens request identity drift: request ID was already used with different candidate, question, or approved context',
      );
    }
    return cloneAndFreezeJson({
      disposition: 'replayed' as const,
      report: null,
      record: stored.record,
      staleMemoryIds: this.#staleMemoryIds(context),
    }) as PersonalTrustLensExplanationResult;
  }

  #staleMemoryIds(context: PersonalTrustLensContext): readonly string[] {
    return context.approvedContext.flatMap((entry) => {
      if (entry.sourceKind !== 'active_memory' || entry.sourceId === null) return [];
      const current = this.#store.getMemory(entry.sourceId);
      return current === null ||
        current.status !== 'active' ||
        sha256CanonicalJson(current) !== entry.sourceDigest
        ? [entry.sourceId]
        : [];
    });
  }
}
