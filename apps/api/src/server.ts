import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';

import {
  PublicBazaarClient,
  type BazaarSearchItem,
} from '@continuum/bazaar-trust-lens';
import {
  OpaqueIdSchema,
  SealBundleSchema,
  verifySealBundle,
  type StoredSealVerification,
} from '@continuum/colophon-seal';

import {
  AgencyRecordSchema,
  CanonicalTimestampSchema,
  ColophonArtifactIdSchema,
  ColophonProjectIdSchema,
  ContributionAllowedTaskSchema,
  ContributionCapsuleIdSchema,
  ContributionRecallClaimSchema,
  ExcludedContributionContextSchema,
  ImpactNodeSchema,
  LineageDisputeIdSchema,
  MemoryScopePathSchema,
  MemoryTypeSchema,
  ObservedContributionIdSchema,
  ObservedContributionRoleSchema,
  RequestIdSchema,
  Sha256DigestSchema,
  WorkspaceIdSchema,
  type AgencyRecord,
  type MemoryRecord,
  type PersonalTrustLensContext,
  type PolicyDecision,
  type PrincipalBinding,
} from '@continuum/contracts';
import {
  ActionAdapterRegistry,
  AgencyDeskController,
  ATTENTION_PUSH_BUDGET,
  AttentionDeskController,
  CAPABILITY_MANIFEST_VERSION,
  CAPABILITY_REGISTRY,
  CaptureToMemoryController,
  ContinueWorkController,
  ColophonController,
  ColophonSealController,
  GatePersistenceUnavailableError,
  createContinuityBriefExporter,
  deriveCapabilityRiskLevel,
  ProposalGate,
  PersonalTrustLensController,
  PersonalTrustLensExecuteSchema,
  PersonalTrustLensRequestSchema,
  StubContinuationProvider,
  STUB_PRINCIPAL_SERVICE_ID,
  actionExecutionPresentation,
  actionRequestPresentation,
  agencyDeclarationPresentation,
  attentionActionPresentation,
  noteCapturePresentation,
  reviewPresentation,
  reviewPresentationSha256,
  simulationPromotionPresentation,
  type BazaarTrustLensPort,
  type ColophonMutationPlan,
  type ColophonSealImportPlan,
  type CompiledProposal,
  type PersonalTrustLensExplanationProvider,
} from '@continuum/controller';
import { sha256CanonicalJson } from '@continuum/memory-kernel';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';
import { z } from 'zod';

const CONTROLLER_SERVICE_ID = 'svc_00000000-0000-4000-8000-000000000101';
const MAX_BODY_BYTES = 1_048_576;
const BAZAAR_CACHE_MAX_ENTRIES = 128;
const BAZAAR_CACHE_TTL_MS = 5 * 60_000;
const BAZAAR_REQUEST_TIMEOUT_MS = 15_000;
const TRUST_LENS_CONFIRMATION_TTL_MS = 10 * 60_000;

/** Stable machine contract. Human-facing status prose must never be readiness. */
export const CONTINUUM_LOCAL_API_PROTOCOL =
  'continuum.local-api.status.v1' as const;

const BASE_RESPONSE_HEADERS = Object.freeze({
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'permissions-policy':
    'camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=()',
});

const HTML_CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "base-uri 'none'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "frame-src 'none'",
  "form-action 'none'",
  "connect-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  // The current single-file desk intentionally contains inline CSS, script,
  // and handlers. frame-ancestors/base-uri/form-action still close the
  // high-impact browser boundaries while those assets are progressively
  // externalised.
  "style-src 'unsafe-inline'",
  "script-src 'unsafe-inline'",
].join('; ');

const TrustLensSearchQuerySchema = z.object({
  kind: z.enum(['app', 'skill']),
  query: z.string().trim().min(1).max(200),
  max: z.coerce.number().int().min(1).max(50).default(20),
});
const TrustLensInspectQuerySchema = z.object({
  kind: z.enum(['app', 'skill']),
  id: z
    .string()
    .min(1)
    .max(256)
    .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/u),
});
const TrustLensPrepareBodySchema = PersonalTrustLensRequestSchema.omit({
  workspaceId: true,
});
const TrustLensExecuteBodySchema = PersonalTrustLensExecuteSchema.omit({
  workspaceId: true,
}).extend({
  confirmationToken: z.string().uuid(),
});

/**
 * The loopback binding alone is NOT a boundary against the operator's own
 * browser: any page they visit can post to 127.0.0.1, and a DNS-rebinding
 * page can make its own origin resolve here. Two request-level checks close
 * that gap, both required because either alone is insufficient:
 *
 * - Host must be a literal loopback authority. Rebinding attacks arrive with
 *   the attacker's hostname in Host, so an allowlist here defeats them even
 *   though the TCP connection is genuinely local.
 * - Cross-origin mutations are refused. A simple form/`text/plain` POST is
 *   CORS-safelisted and triggers no preflight, so the browser sends it
 *   without asking us; we must reject it ourselves on the Origin header.
 */
const hostIsLoopback = (host: string | undefined): boolean => {
  if (host === undefined || host.length === 0) return false;
  // Parse the whole authority instead of accepting a loopback-looking prefix
  // such as "[::1].attacker.example". A port, when present, is decimal and
  // within the TCP range.
  const match = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::([0-9]{1,5}))?$/iu.exec(
    host,
  );
  if (match === null) return false;
  const port = match[1];
  return port === undefined || Number(port) <= 65_535;
};

const originIsSameLoopbackOrigin = (
  origin: string | undefined,
  host: string | undefined,
): boolean => {
  if (origin === undefined || origin === 'null') return false;
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  // This server is plain HTTP. HTTPS with the same host/port is still a
  // different origin and must not authorize a state-changing request.
  if (parsed.protocol !== 'http:') return false;
  if (!hostIsLoopback(parsed.host)) return false;
  return host !== undefined && parsed.host.toLowerCase() === host.toLowerCase();
};

const ReviewBodySchema = z
  .object({
    memoryId: z.string(),
    expectedVersion: z.number().int().positive(),
    action: z.enum(['APPROVE', 'REJECT', 'RETRACT']),
    rationale: z.string().min(1).max(8_000).nullable().default(null),
    renderedContextSha256: Sha256DigestSchema,
  })
  .strict();

const ReviewPresentationBodySchema = ReviewBodySchema.omit({
  renderedContextSha256: true,
});

const AttentionPresentationBodySchema = z
  .object({
    action: z.enum(['viewed', 'dismissed', 'snoozed', 'acted']),
    snoozedUntil: CanonicalTimestampSchema.nullable().default(null),
  })
  .strict();

const AttentionActionBodySchema = AttentionPresentationBodySchema.extend({
  renderedContextSha256: Sha256DigestSchema,
}).strict();

const ContinueWorkBodySchema = z
  .object({
    brief: z.string().min(1).max(8_000),
    scopePath: MemoryScopePathSchema.default('/'),
  })
  .strict();

/**
 * Presentations for the agency layer. Same discipline as the review route:
 * the confirmation hash is computed from what the SERVER renders, and the
 * caller must echo it. A server that invents this hash on the caller's
 * behalf is certifying a screen nobody saw — which defeats the entire
 * CONFIRM_REQUIRED obligation.
 */
/** Refuse unless the caller echoes the hash of what the server rendered. */
const requireConfirmedPresentation = (
  supplied: string,
  presentation: Readonly<Record<string, unknown>>,
  what: string,
): string => {
  const expected = sha256CanonicalJson(presentation);
  if (supplied !== expected) {
    throw new HttpError(
      409,
      `${what} presentation is stale or does not match the request`,
    );
  }
  return expected;
};

const ActionRequestPresentationBodySchema = z
  .object({
    capabilityId: z.string().min(1).max(128),
    params: z.record(z.string().max(128), z.unknown()),
    goalId: z.string().min(1).max(128).nullable().default(null),
    taskId: z.string().min(1).max(128).nullable().default(null),
  })
  .strict();

const AgencyPresentationBodySchema = z
  .object({
    record: AgencyRecordSchema,
    kind: z.enum(['declared', 'updated']).default('declared'),
    changeSummary: z.string().min(1).max(256).nullable().default(null),
  })
  .strict()
  .superRefine((value, context) => {
    if ((value.kind === 'updated') !== (value.changeSummary !== null)) {
      context.addIssue({
        code: 'custom',
        message: 'exactly an update carries a change summary',
      });
    }
  });

const AgencyDeclarationBodySchema = z
  .object({
    record: AgencyRecordSchema,
    kind: z.enum(['declared', 'updated']),
    changeSummary: z.string().min(1).max(256).nullable(),
    renderedContextSha256: Sha256DigestSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if ((value.kind === 'updated') !== (value.changeSummary !== null)) {
      context.addIssue({
        code: 'custom',
        message: 'exactly an update carries a change summary',
      });
    }
  });

const ActionRequestBodySchema = z
  .object({
    capabilityId: z.string().min(1).max(128),
    params: z.record(z.string().max(128), z.unknown()),
    goalId: z.string().min(1).max(128).nullable().default(null),
    taskId: z.string().min(1).max(128).nullable().default(null),
    renderedContextSha256: Sha256DigestSchema,
  })
  .strict();

const ActionExecuteBodySchema = z
  .object({
    actionId: z.string().min(1).max(128),
    renderedContextSha256: Sha256DigestSchema,
  })
  .strict();

const ResolveBodySchema = z
  .object({
    recordId: z.string().min(1).max(256),
    status: z.enum(['resolved', 'rejected', 'accepted', 'dismissed']),
    note: z.string().min(1).max(256),
    renderedContextSha256: Sha256DigestSchema,
  })
  .strict();

const RepairBodySchema = z
  .object({
    correctedKind: ImpactNodeSchema.shape.kind,
    correctedId: z.string().min(1).max(256),
    correctionSummary: z.string().min(1).max(8_000),
  })
  .strict();

const PromotePresentationBodySchema = z
  .object({
    simulationId: z.string(),
    conceptIndex: z.number().int().min(0).max(2),
  })
  .strict();

const PromoteBodySchema = PromotePresentationBodySchema.extend({
  renderedContextSha256: Sha256DigestSchema,
}).strict();

/** What the owner typed. The confirmation covers this exact text. */
const NoteBodySchema = z
  .object({
    claim: z.string().trim().min(1).max(2_000),
    subject: z.string().trim().min(1).max(250),
    type: MemoryTypeSchema.exclude(['simulation']),
    scopePath: MemoryScopePathSchema.default('/'),
    note: z.string().trim().max(1_000).nullable().default(null),
  })
  .strict();

const NoteCaptureBodySchema = NoteBodySchema.extend({
  renderedContextSha256: Sha256DigestSchema,
}).strict();

const ColophonContextDraftSchema = z
  .object({
    contextId: z
      .string()
      .min(1)
      .max(128)
      .regex(/^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/u),
    origin: z.enum(['creator_context', 'prior_artifact']),
    sensitivity: z.enum(['public', 'project_private', 'creator_private']),
    category: z.enum([
      'project_fact',
      'creative_constraint',
      'style_instruction',
      'delivery_requirement',
    ]),
    text: z.string().min(1).max(2_000),
  })
  .strict();

const ColophonCapsulePreviewBodySchema = z
  .object({
    projectId: ColophonProjectIdSchema,
    recipientMindId: z.string().uuid(),
    recipientAlias: z.string().min(1).max(250),
    purpose: z.string().min(1).max(2_000),
    sourceArtifactId: ColophonArtifactIdSchema,
    allowedTask: ContributionAllowedTaskSchema,
    minimalContext: z.array(ColophonContextDraftSchema).max(64),
    excludedContext: z.array(ExcludedContributionContextSchema).max(128),
    parentCapsuleId: ContributionCapsuleIdSchema.nullable().default(null),
    leaseMinutes: z.number().int().min(1).max(1_440).default(60),
  })
  .strict();

const ColophonPrepareBodySchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('create_project'),
      title: z.string().min(1).max(250),
      brief: z.string().min(1).max(8_000),
      artifactTitle: z.string().min(1).max(250),
      mediaType: z.enum(['text/plain', 'text/markdown', 'application/json']),
      content: z.string().min(1).max(500_000),
    })
    .strict(),
  z
    .object({
      action: z.literal('attest_capsule_disclosure'),
      capsuleId: ContributionCapsuleIdSchema,
      disclosurePayloadSha256: Sha256DigestSchema,
    })
    .strict(),
  z
    .object({
      action: z.literal('record_contribution'),
      projectId: ColophonProjectIdSchema,
      capsuleId: ContributionCapsuleIdSchema,
      role: ObservedContributionRoleSchema,
      outputTitle: z.string().min(1).max(250),
      outputMediaType: z.enum([
        'text/plain',
        'text/markdown',
        'application/json',
      ]),
      outputContent: z.string().min(1).max(500_000),
    })
    .strict(),
  z
    .object({
      action: z.literal('approve_artifact'),
      projectId: ColophonProjectIdSchema,
      artifactId: ColophonArtifactIdSchema,
      note: z.string().min(1).max(2_000).nullable().default(null),
    })
    .strict(),
  z
    .object({
      action: z.literal('dispute_contribution'),
      projectId: ColophonProjectIdSchema,
      contributionId: ObservedContributionIdSchema,
      reason: z.string().min(1).max(8_000),
    })
    .strict(),
  z
    .object({
      action: z.literal('resolve_dispute'),
      projectId: ColophonProjectIdSchema,
      disputeId: LineageDisputeIdSchema,
      resolution: z.string().min(1).max(8_000),
    })
    .strict(),
  z
    .object({
      action: z.literal('record_publication'),
      projectId: ColophonProjectIdSchema,
      artifactId: ColophonArtifactIdSchema,
      publicationReference: z.string().min(1).max(2_000),
    })
    .strict(),
  z
    .object({
      action: z.literal('record_boundary_change'),
      projectId: ColophonProjectIdSchema,
      affectedMindIds: z.array(z.string().uuid()).min(1).max(64),
      reason: z.string().min(1).max(8_000),
    })
    .strict(),
  z
    .object({
      action: z.literal('resolve_boundary_review'),
      projectId: ColophonProjectIdSchema,
      note: z.string().min(1).max(8_000),
    })
    .strict(),
  z
    .object({
      action: z.literal('reconcile_recall'),
      projectId: ColophonProjectIdSchema,
      mindId: z.string().uuid(),
      alias: z.string().min(1).max(250),
      prompt: z.string().min(1).max(8_000),
      observedText: z.string().min(1).max(8_000),
      abstained: z.boolean(),
      claimedContributions: z.array(ContributionRecallClaimSchema).max(256),
    })
    .strict(),
]);

const ColophonExecuteBodySchema = z
  .object({
    requestId: RequestIdSchema,
    renderedContextSha256: Sha256DigestSchema,
  })
  .strict();

const ColophonSealVerifyBodySchema = z
  .object({
    projectId: ColophonProjectIdSchema,
    bundle: z.unknown(),
    trustStore: z.unknown(),
    expectedAudience: z.string().min(1).max(256),
    expectedPurpose: z.string().min(1).max(512),
    expectedNonce: OpaqueIdSchema,
    nonEquivocationInput: z.unknown().optional(),
  })
  .strict();

const colophonSealSummary = (
  verification: StoredSealVerification,
): Readonly<Record<string, unknown>> =>
  Object.freeze({
    verificationId: verification.verification_id,
    authorityEventId: verification.authority_event_id,
    proposalId: verification.proposal_id,
    bundleId: verification.bundle.payload.bundle_id,
    bundleDigest: verification.bundle_digest,
    selectedClaimDigest:
      verification.bundle.payload.selected_claim_digest,
    trustStoreId: verification.trust_store_id,
    trustStoreDigest: verification.trust_store_digest,
    verificationContext: verification.verification_context,
    overallResult: verification.report.overall_result,
    requiredAssurance: verification.report.required_assurance,
    achievedAssurance: verification.report.achieved_assurance,
    evidenceLevel: verification.report.evidence_level,
    nonEquivocation: verification.report.non_equivocation,
    defectAssurance: verification.report.defect_assurance,
    trustIndependence: verification.report.trust_independence,
    productionGates: verification.report.production_gates,
    productionStatus: verification.report.production_status,
    productionSecurityApproval:
      verification.report.production_security_approval,
    checks: verification.report.checks,
    securityProperties: verification.report.security_properties,
    identityQualifiers: verification.report.identity_qualifiers,
    nonClaims: verification.report.non_claims,
    warnings: verification.report.warnings,
    profileStatus: verification.report.profile_status,
    independentCryptoReview:
      verification.report.independent_crypto_review,
    importedBy: verification.imported_by,
    preparedAt: verification.prepared_at,
  });

export interface TrustLensConfirmedExecutionGuard {
  /**
   * Proves the provider is running inside the one exact, consumed API
   * confirmation window. A production provider must call this immediately
   * before minting an egress approval.
   */
  assertConfirmed(context: PersonalTrustLensContext): void;
}

export interface ContinuumApiOptions {
  readonly databasePath: string;
  /** Pre-bootstrapped external authority-head anchor; required by main.ts. */
  readonly journalAnchorPath?: string;
  readonly operatorUserId: string;
  readonly defaultWorkspaceId: string | null;
  /** Absolute path of the static demo page; null serves API only. */
  readonly webIndexPath: string | null;
  /** Platform Mind bound to the mind-seat principal for stub runs. */
  readonly mindId: string | null;
  /** Where verified exports land. Omit to keep file-effect capabilities disabled. */
  readonly exportRoot?: string;
  readonly allowInMemory?: boolean;
  /** Opaque process-ownership token supplied by the desktop launcher. */
  readonly desktopInstanceToken?: string;
  /** Receives post-listen server errors without exposing their message to HTTP. */
  readonly onRuntimeError?: (error: Error) => void;
  /** Public Bazaar transport; injectable so API tests never touch the network. */
  readonly bazaarClient?: BazaarTrustLensPort;
  /**
   * Builds the live explanation provider against this server's exact Store.
   * Omit it to keep search/inspect/prepare available while Minds explanation reports
   * that Minds credentials are not configured.
   */
  readonly trustLensProviderFactory?: (
    store: ContinuumSQLiteStore,
    confirmation: TrustLensConfirmedExecutionGuard,
  ) => PersonalTrustLensExplanationProvider;
}

export interface ContinuumApiServer {
  readonly server: Server;
  start(port: number): Promise<number>;
  stop(): Promise<void>;
}

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const decodePathSegment = (raw: string): string => {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new HttpError(400, 'path_segment_invalid_percent_encoding');
  }
};

const readBody = async (request: IncomingMessage): Promise<unknown> => {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of request) {
    const buffer = chunk as Buffer;
    total += buffer.byteLength;
    if (total > MAX_BODY_BYTES) {
      throw new HttpError(413, 'request body exceeds 1 MiB');
    }
    chunks.push(buffer);
  }
  if (total === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } catch {
    throw new HttpError(400, 'request body is not valid JSON');
  }
};

/**
 * Localhost-only HTTP surface for the demo (Step 12). Binding is forced to
 * 127.0.0.1 and every request must also pass the Host/Origin/media-type
 * boundary above; multi-writer or remote deployment is explicitly outside
 * this surface. Every mutation travels the same proposal gate as the CLI,
 * Personal Trust Lens is the one live Minds path reachable here, and only
 * after a two-step exact-payload confirmation. Other spending entry points
 * remain behind the CLI consent flags.
 */
export const createContinuumApiServer = (
  options: ContinuumApiOptions,
): ContinuumApiServer => {
  const store = ContinuumSQLiteStore.open({
    databasePath: options.databasePath,
    ...(options.allowInMemory === true ? { allowInMemory: true } : {}),
    ...(options.journalAnchorPath === undefined
      ? {}
      : { journalAnchorPath: options.journalAnchorPath }),
  });
  let operatorBinding =
    options.defaultWorkspaceId === null
      ? null
      : store.getActiveWorkspaceOperatorBinding(options.defaultWorkspaceId);
  if (
    operatorBinding === null &&
    options.allowInMemory === true &&
    options.defaultWorkspaceId !== null
  ) {
    operatorBinding = store.recordWorkspaceOperatorBinding({
      protocol: 'continuum.workspace-operator-binding.v1',
      bindingId: `wob_${randomUUID()}`,
      bindingVersion: 1,
      workspaceId: options.defaultWorkspaceId,
      operatorUserId: options.operatorUserId,
      supersedesBindingId: null,
      boundAt: new Date().toISOString(),
      reason: 'ephemeral in-memory test server bootstrap',
    });
  }
  if (
    options.defaultWorkspaceId !== null &&
    (operatorBinding === null ||
      operatorBinding.operatorUserId !== options.operatorUserId)
  ) {
    store.close();
    throw new Error(
      operatorBinding === null
        ? 'the configured Workspace has no independent operator binding; run workspace-operator bind before starting the API'
        : 'CONTINUUM_OPERATOR_USER_ID does not match the active Workspace operator binding',
    );
  }
  const controller = new CaptureToMemoryController({
    store,
    extractor: {
      async extract(): Promise<never> {
        throw new Error('the API surface never extracts');
      },
    },
    controllerServiceId: CONTROLLER_SERVICE_ID,
  });
  const actionAdapters =
    options.exportRoot === undefined
      ? []
      : [createContinuityBriefExporter(options.exportRoot)];
  const gate = new ProposalGate({
    store,
    controller,
    adapters: new ActionAdapterRegistry(actionAdapters),
  });
  const colophon = new ColophonController(store);
  const colophonSeal = new ColophonSealController(store);
  const desk = new AttentionDeskController({ store, gate });
  const agencyDesk = new AgencyDeskController({ store, gate });
  const continueWork = new ContinueWorkController({
    store,
    gate,
    provider: new StubContinuationProvider(),
  });
  const trustLensLiveAvailable = options.trustLensProviderFactory !== undefined;
  let activeTrustLensPayloadSha256: string | null = null;
  const trustLensConfirmation: TrustLensConfirmedExecutionGuard = {
    assertConfirmed(context): void {
      if (
        activeTrustLensPayloadSha256 === null ||
        sha256CanonicalJson(context as never) !== activeTrustLensPayloadSha256
      ) {
        throw new HttpError(
          409,
          'Minds explanation provider is outside the exact consumed confirmation window',
        );
      }
    },
  };
  const unavailableTrustLensProvider: PersonalTrustLensExplanationProvider = {
    async explain(): Promise<never> {
      throw new HttpError(
        503,
        'Minds explanation is not configured; public Bazaar search and deterministic inspection remain available',
      );
    },
  };
  const trustLens = new PersonalTrustLensController({
    store,
    bazaar: options.bazaarClient ?? new PublicBazaarClient(),
    provider:
      options.trustLensProviderFactory?.(store, trustLensConfirmation) ??
      unavailableTrustLensProvider,
  });
  const bazaarSummaryCache = new Map<
    string,
    { readonly item: BazaarSearchItem; readonly expiresAtMs: number }
  >();
  const summaryKey = (kind: string, id: string): string => `${kind}:${id}`;
  const cacheBazaarSummary = (item: BazaarSearchItem): void => {
    const key = summaryKey(item.kind, item.id);
    bazaarSummaryCache.delete(key);
    bazaarSummaryCache.set(key, {
      item,
      expiresAtMs: Date.now() + BAZAAR_CACHE_TTL_MS,
    });
    while (bazaarSummaryCache.size > BAZAAR_CACHE_MAX_ENTRIES) {
      const oldest = bazaarSummaryCache.keys().next().value as
        | string
        | undefined;
      if (oldest === undefined) break;
      bazaarSummaryCache.delete(oldest);
    }
  };
  const getBazaarSummary = (
    kind: string,
    id: string,
  ): BazaarSearchItem | undefined => {
    const key = summaryKey(kind, id);
    const cached = bazaarSummaryCache.get(key);
    if (cached === undefined) return undefined;
    if (cached.expiresAtMs < Date.now()) {
      bazaarSummaryCache.delete(key);
      return undefined;
    }
    // Refresh LRU order without extending the evidence freshness window.
    bazaarSummaryCache.delete(key);
    bazaarSummaryCache.set(key, cached);
    return cached.item;
  };
  let trustLensSpendInFlight = false;
  const humanPrincipal = (workspaceId: string): PrincipalBinding => ({
    protocol: 'continuum.principal-binding.v1',
    principalId: options.operatorUserId as PrincipalBinding['principalId'],
    kind: 'human',
    displayName: 'operator',
    workspaceId: workspaceId as PrincipalBinding['workspaceId'],
    mindId: null,
    ruleId: null,
    ruleVersion: null,
  });

  const mindSeatPrincipal = (workspaceId: string): PrincipalBinding => {
    if (options.mindId === null) {
      // A nil-shaped placeholder would validate and then sit forever inside
      // append-only simulation_records and gate_receipts as a Mind identity
      // that does not exist. Refuse the route instead of fabricating one.
      throw new HttpError(
        503,
        'CONTINUUM_MIND_ID is not configured; the mind-seat principal cannot be bound and continuations are unavailable',
      );
    }
    return {
      protocol: 'continuum.principal-binding.v1',
      principalId: STUB_PRINCIPAL_SERVICE_ID as PrincipalBinding['principalId'],
      kind: 'mind',
      displayName: '常驻 Mind（stub 演练）',
      workspaceId: workspaceId as PrincipalBinding['workspaceId'],
      mindId: options.mindId,
      ruleId: null,
      ruleVersion: null,
    };
  };

  const nowIso = (): string => new Date().toISOString();
  const freshRequestId = (): string => `req_${randomUUID()}`;
  const preparedColophon = new Map<
    string,
    {
      readonly plan: ColophonMutationPlan;
      readonly compiled: CompiledProposal;
      readonly decision: PolicyDecision;
      readonly expiresAtMs: number;
    }
  >();
  const preparedColophonSeals = new Map<
    string,
    {
      readonly plan: ColophonSealImportPlan;
      readonly compiled: CompiledProposal;
      readonly decision: PolicyDecision;
      readonly expiresAtMs: number;
    }
  >();
  const preparedTrustLens = new Map<
    string,
    {
      readonly workspaceId: string;
      readonly requestId: string;
      readonly inputSha256: string;
      readonly payloadSha256: string;
      readonly renderedContextSha256: string;
      readonly expiresAtMs: number;
    }
  >();
  const capsulePreviews = new Map<
    string,
    {
      readonly workspaceId: string;
      readonly preview: ReturnType<
        ColophonController['previewContributionCapsule']
      >;
      readonly expiresAtMs: number;
    }
  >();
  const pruneColophonEphemera = (): void => {
    const now = Date.now();
    for (const [key, value] of preparedColophon) {
      if (value.expiresAtMs < now) preparedColophon.delete(key);
    }
    for (const [key, value] of preparedColophonSeals) {
      if (value.expiresAtMs < now) preparedColophonSeals.delete(key);
    }
    for (const [key, value] of capsulePreviews) {
      if (value.expiresAtMs < now) capsulePreviews.delete(key);
    }
    for (const [key, value] of preparedTrustLens) {
      if (value.expiresAtMs < now) preparedTrustLens.delete(key);
    }
    for (const map of [
      preparedColophon,
      preparedColophonSeals,
      capsulePreviews,
      preparedTrustLens,
    ] as const) {
      while (map.size > 128) {
        const oldest = map.keys().next().value as string | undefined;
        if (oldest === undefined) break;
        map.delete(oldest);
      }
    }
  };

  /** Deduplicated evidence source references for a memory card. */
  const withEvidence = (memory: MemoryRecord): Record<string, unknown> => ({
    ...memory,
    evidenceSourceIds: [
      ...new Set(
        store
          .getEvidenceBindings(memory.memoryId)
          .map((binding) => binding.sourceEventId),
      ),
    ],
  });

  const handle = async (
    method: string,
    pathname: string,
    searchParams: URLSearchParams,
    body: () => Promise<unknown>,
  ): Promise<{ status: number; payload: unknown } | null> => {
    if (method === 'GET' && pathname === '/api/bazaar/search') {
      const parsed = TrustLensSearchQuerySchema.parse({
        kind: searchParams.get('kind'),
        query: searchParams.get('q'),
        max: searchParams.get('max') ?? undefined,
      });
      const page = await trustLens.search(
        parsed.kind,
        parsed.query,
        parsed.max,
        AbortSignal.timeout(BAZAAR_REQUEST_TIMEOUT_MS),
      );
      for (const item of page.items) {
        cacheBazaarSummary(item);
      }
      return { status: 200, payload: { page } };
    }
    if (method === 'GET' && pathname === '/api/bazaar/inspect') {
      const parsed = TrustLensInspectQuerySchema.parse({
        kind: searchParams.get('kind'),
        id: searchParams.get('id'),
      });
      const summary = getBazaarSummary(parsed.kind, parsed.id);
      const report = await trustLens.inspect(
        parsed.kind,
        parsed.id,
        summary,
        AbortSignal.timeout(BAZAAR_REQUEST_TIMEOUT_MS),
      );
      return { status: 200, payload: { report } };
    }
    if (method === 'GET' && pathname === '/api/capabilities') {
      // The ERP principle made concrete: the human UI reads the SAME
      // capability catalogue that constrains the Mind seat, and both invoke
      // the same gate. Buttons describe themselves from here; the formal
      // risk level is derived by the controller, never caller-supplied.
      return {
        status: 200,
        payload: {
          manifestVersion: CAPABILITY_MANIFEST_VERSION,
          note: '人类界面与 Mind 座席读取同一份能力目录并走同一道 Proposal Gate；正式风险等级由注册表推导，调用方 riskHint 不进入决策。',
          capabilities: CAPABILITY_REGISTRY.map((entry) => ({
            capabilityId: entry.capabilityId,
            title: entry.title,
            summary: entry.summary,
            riskLevel: deriveCapabilityRiskLevel(entry),
            effectDomain: entry.effectDomain,
            reversibility: entry.reversibility,
            requiresHumanConfirmation:
              entry.requiredApprover === 'owner_human' ||
              entry.obligations.requireRenderedContextHash,
            mindMayRequest: entry.allowedPrincipals.includes('mind'),
            allowedPrincipals: entry.allowedPrincipals,
            prerequisiteState: entry.prerequisiteState,
            expectedEvents: entry.expectedEvents,
            inputContract: entry.inputContract,
            outputContract: entry.outputContract,
            idempotencyRule: entry.idempotencyRule,
            failureRecovery: entry.failureRecovery,
            rateLimitPerDay: entry.obligations.rateLimitPerDay,
            dispatch: entry.dispatch,
          })),
        },
      };
    }
    if (method === 'GET' && pathname === '/api/status') {
      // databasePath, journalAnchorPath and raw integrity strings are
      // host-filesystem detail; the page needs the health verdict, not the
      // operator's paths (ARCHITECTURE §6).
      const {
        databasePath: _path,
        journalAnchorPath: _anchorPath,
        issues,
        ...storeStatus
      } = store.status();
      return {
        status: 200,
        payload: {
          service: {
            protocol: CONTINUUM_LOCAL_API_PROTOCOL,
            id: 'continuum-local-api',
            ready: true,
            loopbackOnly: true,
            webAvailable: webIndex !== null,
            desktopInstanceToken: options.desktopInstanceToken ?? null,
          },
          store: { ...storeStatus, issueCount: issues.length },
          defaultWorkspaceId: options.defaultWorkspaceId,
          // The desk needs the declaring identity to build a record; it is
          // a non-secret local operator id, and every write still travels
          // the gate with a server-rendered confirmation.
          operatorUserId: options.operatorUserId,
          operatorBinding:
            options.defaultWorkspaceId === null
              ? null
              : store.getActiveWorkspaceOperatorBinding(
                  options.defaultWorkspaceId,
                ),
          pushBudget: ATTENTION_PUSH_BUDGET,
          liveCallsFromApi: trustLensLiveAvailable
            ? 'Personal Trust Lens Ask Mind only; all other Cognition-spending entry points remain CLI-only'
            : 'none; Minds explanation requires configured server-side credentials; all other Cognition-spending entry points remain CLI-only',
          trustLens: {
            publicBazaar: 'available',
            mindsExplanation: trustLensLiveAvailable ? 'configured' : 'not_configured',
            liveCallsFromApi: trustLensLiveAvailable
              ? 'Ask Mind only; two-step exact egress confirmation required'
              : 'none',
          },
        },
      };
    }
    const workspaceMatch = /^\/api\/workspaces\/([^/]+)(\/.*)?$/u.exec(
      pathname,
    );
    if (workspaceMatch === null) return null;
    const workspaceId = WorkspaceIdSchema.parse(
      decodePathSegment(workspaceMatch[1] ?? ''),
    );
    const rest = workspaceMatch[2] ?? '';

    if (method === 'GET') {
      if (rest === '/colophon') {
        return {
          status: 200,
          payload: {
            projects: store.listColophonProjects(workspaceId),
            claimStandard:
              'Machine-verifiable Observed Contribution Lineage',
            legalAuthorshipCertified: false,
            liveMindsCalls: 'none',
          },
        };
      }
      const colophonSealMatch = /^\/colophon\/([^/]+)\/seals$/u.exec(rest);
      if (colophonSealMatch !== null) {
        const projectId = ColophonProjectIdSchema.parse(
          decodePathSegment(colophonSealMatch[1] ?? ''),
        );
        if (store.getColophonProject(workspaceId, projectId) === null) {
          throw new HttpError(404, 'Colophon project not found');
        }
        return {
          status: 200,
          payload: {
            verifications: store
              .listColophonSealVerifications(workspaceId, projectId)
              .map(colophonSealSummary),
            storedBundleIncludedInListing: false,
            trustStoreKeysStored: false,
            independentTrustStoreRequiredToReverify: true,
            projectTruthUpgraded: false,
          },
        };
      }
      const colophonProjectMatch =
        /^\/colophon\/([^/]+)(\/events)?$/u.exec(rest);
      if (colophonProjectMatch !== null) {
        const projectId = ColophonProjectIdSchema.parse(
          decodePathSegment(colophonProjectMatch[1] ?? ''),
        );
        const project = store.getColophonProject(workspaceId, projectId);
        if (project === null) throw new HttpError(404, 'Colophon project not found');
        return colophonProjectMatch[2] === '/events'
          ? {
              status: 200,
              payload: {
                events: store.readColophonLineageEvents(
                  workspaceId,
                  projectId,
                ),
              },
            }
          : { status: 200, payload: { project } };
      }
      switch (rest) {
        case '/memories':
          return {
            status: 200,
            payload: {
              memories: store.listMemories(workspaceId).map((memory) =>
                memory.status === 'active'
                  ? {
                      ...withEvidence(memory),
                      reviewContextSha256: {
                        RETRACT: reviewPresentationSha256(
                          memory,
                          'RETRACT',
                          null,
                        ),
                      },
                      reviewPresentation: {
                        RETRACT: reviewPresentation(memory, 'RETRACT', null),
                      },
                    }
                  : withEvidence(memory),
              ),
            },
          };
        case '/binding': {
          const bindings = store.listMindsPrincipalBindings(workspaceId);
          const binding =
            options.mindId === null
              ? (bindings.at(-1) ?? null)
              : store.getActiveMindsPrincipalBinding(
                  workspaceId,
                  options.mindId,
                );
          return {
            status: 200,
            payload: { binding, bindingCount: bindings.length },
          };
        }
        case '/operator': {
          const bindings = store.listWorkspaceOperatorBindings(workspaceId);
          return {
            status: 200,
            payload: {
              binding: bindings.at(-1) ?? null,
              bindingCount: bindings.length,
              independentOfMindsSeat: true,
            },
          };
        }
        case '/pending':
          return {
            status: 200,
            payload: {
              pending: store
                .listMemories(workspaceId)
                .filter(
                  (memory) =>
                    memory.status === 'pending_review' ||
                    memory.status === 'conflicted',
                )
                .map((memory) => ({
                  ...withEvidence(memory),
                  reviewContextSha256: {
                    APPROVE: reviewPresentationSha256(memory, 'APPROVE', null),
                    REJECT: reviewPresentationSha256(memory, 'REJECT', null),
                  },
                  reviewPresentation: {
                    APPROVE: reviewPresentation(memory, 'APPROVE', null),
                    REJECT: reviewPresentation(memory, 'REJECT', null),
                  },
                })),
            },
          };
        case '/conflicts':
          return { status: 200, payload: { conflicts: store.listConflicts(workspaceId) } };
        case '/simulations':
          return {
            status: 200,
            payload: { simulations: store.listSimulationRecords(workspaceId) },
          };
        case '/receipts':
          return { status: 200, payload: { receipts: store.listGateReceipts(workspaceId) } };
        case '/trust-lens/explanations':
          return {
            status: 200,
            payload: {
              explanations: store.listPersonalTrustLensExplanations(workspaceId),
            },
          };
        case '/agency':
          return {
            status: 200,
            payload: {
              intents: agencyDesk.intents(workspaceId),
              constraints: agencyDesk.constraints(workspaceId),
              decisions: agencyDesk.decisions(workspaceId),
              goals: agencyDesk.goals(workspaceId),
              grants: agencyDesk.grants(workspaceId),
              gaps: agencyDesk.gaps(workspaceId),
            },
          };
        case '/plan': {
          const plan = agencyDesk.planState(
            workspaceId,
            humanPrincipal(workspaceId),
            nowIso(),
          );
          return {
            status: 200,
            payload: {
              tasks: agencyDesk.tasks(workspaceId),
              derived: plan.tasks,
              cycles: plan.cycles,
              gapSeeds: plan.gapSeeds,
            },
          };
        }
        case '/actions':
          return {
            status: 200,
            payload: {
              actions: store.listActionStates(workspaceId).map((state) => ({
                ...state,
                // The hash the client must echo to confirm executing this
                // action; it moves whenever the action's state moves.
                executeContextSha256: sha256CanonicalJson(
                  actionExecutionPresentation(state, 'execute'),
                ),
                executePresentation: actionExecutionPresentation(state, 'execute'),
                reconcileContextSha256: sha256CanonicalJson(
                  actionExecutionPresentation(state, 'reconcile'),
                ),
                reconcilePresentation: actionExecutionPresentation(
                  state,
                  'reconcile',
                ),
                compensateContextSha256: sha256CanonicalJson(
                  actionExecutionPresentation(state, 'compensate'),
                ),
                compensatePresentation: actionExecutionPresentation(
                  state,
                  'compensate',
                ),
                cancelContextSha256: sha256CanonicalJson(
                  actionExecutionPresentation(state, 'cancel'),
                ),
                cancelPresentation: actionExecutionPresentation(state, 'cancel'),
              })),
              unsettled: agencyDesk.unsettledActions(workspaceId),
            },
          };
        case '/repairs':
          return {
            status: 200,
            payload: { repairs: agencyDesk.repairs(workspaceId) },
          };
        case '/reliability':
          return {
            status: 200,
            payload: { capabilities: agencyDesk.reliability(workspaceId, nowIso()) },
          };
        case '/impact':
          return {
            status: 200,
            payload: { edges: store.listImpactEdges(workspaceId) },
          };
        case '/context': {
          // The exact verified world-slice a reasoning seat would receive.
          // Exposed read-only so the owner can see what a Mind would see —
          // including what was withheld and why.
          const context = agencyDesk.compileContext({
            workspaceId,
            purpose: 'operator inspection of the compiled context slice',
            scopePath: '/',
            goalId: null,
            principal:
              options.mindId === null
                ? humanPrincipal(workspaceId)
                : mindSeatPrincipal(workspaceId),
            now: nowIso(),
          });
          return { status: 200, payload: { context } };
        }
        case '/attention': {
          const ranked = desk.ranked(workspaceId, nowIso());
          return {
            status: 200,
            payload: {
              pushed: ranked.filter((entry) => entry.pushed),
              queryable: ranked.filter((entry) => !entry.pushed),
            },
          };
        }
        default:
          return null;
      }
    }

    if (method !== 'POST') return null;
    switch (true) {
      case rest === '/colophon/seals/verify': {
        const parsed = ColophonSealVerifyBodySchema.parse(await body());
        if (
          store.getColophonProject(workspaceId, parsed.projectId) === null
        ) {
          throw new HttpError(404, 'Colophon project not found');
        }
        const verifiedAt = nowIso();
        const report = verifySealBundle(parsed.bundle, parsed.trustStore, {
          expectedAudience: parsed.expectedAudience,
          expectedPurpose: parsed.expectedPurpose,
          expectedNonce: parsed.expectedNonce,
          verifiedAt,
          ...(parsed.nonEquivocationInput === undefined
            ? {}
            : { nonEquivocationInput: parsed.nonEquivocationInput }),
        });
        if (report.bundle_id !== null) {
          const bundle = SealBundleSchema.parse(parsed.bundle);
          const selected = bundle.payload.claims.find(
            (claim) =>
              claim.claim_digest === bundle.payload.selected_claim_digest,
          )!;
          if (
            selected.claim.workspace_id !== workspaceId ||
            selected.claim.project_id !== parsed.projectId
          ) {
            throw new HttpError(
              409,
              'selected Seal claim does not belong to this Workspace and project',
            );
          }
        }
        return {
          status: 200,
          payload: {
            report,
            verifiedAt,
            authorityEventsWritten: 0,
            trustStoreKeysStored: false,
            projectTruthUpgraded: false,
            liveMindsCalls: 0,
            externalEffectsPerformed: 0,
          },
        };
      }
      case rest === '/colophon/seals/prepare': {
        const parsed = ColophonSealVerifyBodySchema.parse(await body());
        pruneColophonEphemera();
        const requestId = freshRequestId();
        const at = nowIso();
        let plan: ColophonSealImportPlan;
        try {
          plan = colophonSeal.prepareImport({
            requestId,
            workspaceId,
            projectId: parsed.projectId,
            actorUserId: options.operatorUserId,
            at,
            bundle: parsed.bundle,
            trustStore: parsed.trustStore,
            verificationContext: {
              expectedAudience: parsed.expectedAudience,
              expectedPurpose: parsed.expectedPurpose,
              expectedNonce: parsed.expectedNonce,
              verifiedAt: at,
              ...(parsed.nonEquivocationInput === undefined
                ? {}
                : { nonEquivocationInput: parsed.nonEquivocationInput }),
            },
          });
        } catch (error) {
          throw new HttpError(
            409,
            error instanceof Error
              ? error.message
              : 'Colophon Seal verification could not be prepared',
          );
        }
        const compiled = gate.compileColophonSealImport(
          plan,
          humanPrincipal(workspaceId),
        );
        const decision = gate.decide(compiled, at);
        if (decision.verdict !== 'CONFIRM_REQUIRED') {
          throw new HttpError(
            500,
            `Colophon Seal policy invariant failed: expected CONFIRM_REQUIRED, received ${decision.verdict}`,
          );
        }
        preparedColophonSeals.set(requestId, {
          plan,
          compiled,
          decision,
          expiresAtMs: Date.parse(decision.expiresAt),
        });
        pruneColophonEphemera();
        return {
          status: 200,
          payload: {
            requestId,
            projectId: plan.projectId,
            capabilityId: plan.capabilityId,
            verdict: decision.verdict,
            expiresAt: decision.expiresAt,
            presentation: plan.presentation,
            renderedContextSha256: plan.presentationSha256,
            verificationStatus: 'prepared_not_imported',
            trustStoreKeysRetainedInPreparedPlan: false,
            authorityEventsWritten: 0,
            liveMindsCalls: 0,
            externalEffectsPerformed: 0,
          },
        };
      }
      case rest === '/colophon/seals/execute': {
        const parsed = ColophonExecuteBodySchema.parse(await body());
        pruneColophonEphemera();
        const prepared = preparedColophonSeals.get(parsed.requestId);
        if (
          prepared === undefined ||
          prepared.plan.workspaceId !== workspaceId
        ) {
          throw new HttpError(
            410,
            'Colophon Seal confirmation is absent, expired, already used, belongs to another Workspace, or was lost on restart; prepare again',
          );
        }
        if (
          parsed.renderedContextSha256 !== prepared.plan.presentationSha256
        ) {
          throw new HttpError(
            409,
            'Colophon Seal confirmation does not match the exact server-rendered verification report',
          );
        }
        const at = nowIso();
        const execution = gate.execute(
          prepared.compiled,
          prepared.decision,
          {
            now: at,
            confirmation: {
              confirmedBy: options.operatorUserId as `usr_${string}`,
              confirmedAt: at,
              renderedContextSha256: prepared.plan.presentationSha256,
            },
          },
        );
        preparedColophonSeals.delete(parsed.requestId);
        const stored = store
          .listColophonSealVerifications(
            workspaceId,
            prepared.plan.projectId,
          )
          .find(
            (entry) =>
              entry.verification_id ===
              prepared.plan.verification.verification_id,
          );
        return {
          status: 200,
          payload: {
            outcome: execution.receipt.outcome,
            verdict: prepared.decision.verdict,
            receipt: execution.receipt,
            verification: stored === undefined ? null : colophonSealSummary(stored),
            projectTruthUpgraded: false,
            trustStoreKeysStored: false,
            liveMindsCalls: 0,
            externalEffectsPerformed: 0,
          },
        };
      }
      case rest === '/colophon/capsules/preview': {
        const parsed = ColophonCapsulePreviewBodySchema.parse(await body());
        pruneColophonEphemera();
        let preview: ReturnType<
          ColophonController['previewContributionCapsule']
        >;
        try {
          preview = colophon.previewContributionCapsule({
            requestId: freshRequestId(),
            workspaceId,
            actorUserId: options.operatorUserId,
            at: nowIso(),
            ...parsed,
          });
        } catch (error) {
          throw new HttpError(
            409,
            error instanceof Error
              ? error.message
              : 'Contribution Capsule preview failed',
          );
        }
        capsulePreviews.set(preview.capsule.capsuleId, {
          workspaceId,
          preview,
          expiresAtMs: Date.parse(preview.capsule.leaseExpiresAt),
        });
        pruneColophonEphemera();
        return {
          status: 200,
          payload: {
            preview,
            nextStep:
              'Copy the exact Capsule to the named Mind. Only after the handoff actually occurred, prepare attest_capsule_disclosure.',
            authorityEventsWritten: 0,
            liveMindsCalls: 0,
          },
        };
      }
      case rest === '/colophon/prepare': {
        const parsed = ColophonPrepareBodySchema.parse(await body());
        pruneColophonEphemera();
        const requestId = freshRequestId();
        const at = nowIso();
        const base = {
          requestId,
          workspaceId,
          actorUserId: options.operatorUserId,
          at,
        };
        let plan: ColophonMutationPlan;
        try {
          switch (parsed.action) {
            case 'create_project':
              plan = colophon.prepareCreateProject({
                ...base,
                title: parsed.title,
                brief: parsed.brief,
                artifactTitle: parsed.artifactTitle,
                mediaType: parsed.mediaType,
                content: parsed.content,
              });
              break;
            case 'attest_capsule_disclosure': {
              const cached = capsulePreviews.get(parsed.capsuleId);
              if (
                cached === undefined ||
                cached.workspaceId !== workspaceId
              ) {
                throw new HttpError(
                  410,
                  'Contribution Capsule preview is absent or expired; generate and manually hand off a fresh exact Capsule',
                );
              }
              if (
                cached.preview.disclosurePayloadSha256 !==
                parsed.disclosurePayloadSha256
              ) {
                throw new HttpError(
                  409,
                  'disclosure attestation does not bind the exact previewed Capsule',
                );
              }
              plan = colophon.prepareCapsuleDisclosure({
                ...base,
                capsule: cached.preview.capsule,
              });
              break;
            }
            case 'record_contribution':
              plan = colophon.prepareContribution({
                ...base,
                projectId: parsed.projectId,
                capsuleId: parsed.capsuleId,
                role: parsed.role,
                outputTitle: parsed.outputTitle,
                outputMediaType: parsed.outputMediaType,
                outputContent: parsed.outputContent,
              });
              break;
            case 'approve_artifact':
              plan = colophon.prepareApproval({
                ...base,
                projectId: parsed.projectId,
                artifactId: parsed.artifactId,
                note: parsed.note,
              });
              break;
            case 'dispute_contribution':
              plan = colophon.prepareDispute({
                ...base,
                projectId: parsed.projectId,
                contributionId: parsed.contributionId,
                reason: parsed.reason,
              });
              break;
            case 'resolve_dispute':
              plan = colophon.prepareDisputeResolution({
                ...base,
                projectId: parsed.projectId,
                disputeId: parsed.disputeId,
                resolution: parsed.resolution,
              });
              break;
            case 'record_publication':
              plan = colophon.preparePublicationRecord({
                ...base,
                projectId: parsed.projectId,
                artifactId: parsed.artifactId,
                publicationReference: parsed.publicationReference,
              });
              break;
            case 'record_boundary_change':
              plan = colophon.prepareBoundaryChange({
                ...base,
                projectId: parsed.projectId,
                affectedMindIds: parsed.affectedMindIds,
                reason: parsed.reason,
              });
              break;
            case 'resolve_boundary_review':
              plan = colophon.prepareBoundaryResolution({
                ...base,
                projectId: parsed.projectId,
                note: parsed.note,
              });
              break;
            case 'reconcile_recall':
              plan = colophon.prepareRecallReconciliation({
                ...base,
                projectId: parsed.projectId,
                mindId: parsed.mindId,
                alias: parsed.alias,
                prompt: parsed.prompt,
                observedText: parsed.observedText,
                abstained: parsed.abstained,
                claimedContributions: parsed.claimedContributions,
              });
              break;
          }
        } catch (error) {
          if (error instanceof HttpError) throw error;
          throw new HttpError(
            409,
            error instanceof Error
              ? error.message
              : 'Colophon mutation could not be prepared',
          );
        }
        const compiled = gate.compileColophonMutation(
          plan,
          humanPrincipal(workspaceId),
        );
        const decision = gate.decide(compiled, at);
        if (decision.verdict !== 'CONFIRM_REQUIRED') {
          throw new HttpError(
            500,
            `Colophon policy invariant failed: expected CONFIRM_REQUIRED, received ${decision.verdict}`,
          );
        }
        preparedColophon.set(requestId, {
          plan,
          compiled,
          decision,
          expiresAtMs: Date.parse(decision.expiresAt),
        });
        pruneColophonEphemera();
        return {
          status: 200,
          payload: {
            requestId,
            projectId: plan.projectId,
            capabilityId: plan.capabilityId,
            verdict: decision.verdict,
            expiresAt: decision.expiresAt,
            presentation: plan.presentation,
            renderedContextSha256: plan.presentationSha256,
            eventKinds: plan.events.map((event) => event.body.kind),
            mutationStatus: 'prepared_not_executed',
            liveMindsCalls: 0,
            externalEffectsPerformed: 0,
          },
        };
      }
      case rest === '/colophon/execute': {
        const parsed = ColophonExecuteBodySchema.parse(await body());
        pruneColophonEphemera();
        const prepared = preparedColophon.get(parsed.requestId);
        if (
          prepared === undefined ||
          prepared.plan.workspaceId !== workspaceId
        ) {
          throw new HttpError(
            410,
            'Colophon confirmation is absent, expired, already used, belongs to another Workspace, or was lost on restart; prepare again',
          );
        }
        if (
          parsed.renderedContextSha256 !== prepared.plan.presentationSha256
        ) {
          throw new HttpError(
            409,
            'Colophon confirmation does not match the exact server-rendered presentation',
          );
        }
        const at = nowIso();
        const execution = gate.execute(
          prepared.compiled,
          prepared.decision,
          {
            now: at,
            confirmation: {
              confirmedBy: options.operatorUserId as `usr_${string}`,
              confirmedAt: at,
              renderedContextSha256: prepared.plan.presentationSha256,
            },
          },
        );
        preparedColophon.delete(parsed.requestId);
        if (execution.receipt.outcome === 'confirmed_executed') {
          const capsuleEvent = prepared.plan.events.find(
            (event) => event.body.kind === 'capsule_approved',
          );
          if (capsuleEvent?.body.kind === 'capsule_approved') {
            capsulePreviews.delete(capsuleEvent.body.capsule.capsuleId);
          }
        }
        return {
          status: 200,
          payload: {
            outcome: execution.receipt.outcome,
            verdict: prepared.decision.verdict,
            receipt: execution.receipt,
            result: execution.result,
            project: store.getColophonProject(
              workspaceId,
              prepared.plan.projectId,
            ),
            liveMindsCalls: 0,
            externalEffectsPerformed: 0,
          },
        };
      }
      case rest === '/trust-lens/prepare': {
        const parsed = TrustLensPrepareBodySchema.parse(await body());
        const summary = getBazaarSummary(parsed.kind, parsed.candidateId);
        const prepared = await trustLens.prepare(
          { ...parsed, workspaceId },
          summary,
        );
        if (prepared.disposition !== 'prepared') {
          return {
            status: 200,
            payload: {
              ...prepared,
              mindsExplanation: trustLensLiveAvailable
                ? 'configured'
                : 'not_configured',
            },
          };
        }
        pruneColophonEphemera();
        const confirmationToken = randomUUID();
        const expiresAtMs = Date.now() + TRUST_LENS_CONFIRMATION_TTL_MS;
        preparedTrustLens.set(confirmationToken, {
          workspaceId,
          requestId: parsed.requestId,
          inputSha256: sha256CanonicalJson(parsed as never),
          payloadSha256: prepared.egressManifest.payloadSha256,
          renderedContextSha256: prepared.renderedContextSha256,
          expiresAtMs,
        });
        pruneColophonEphemera();
        return {
          status: 200,
          payload: {
            ...prepared,
            confirmationToken,
            confirmationExpiresAt: new Date(expiresAtMs).toISOString(),
            mindsExplanation: trustLensLiveAvailable ? 'configured' : 'not_configured',
          },
        };
      }
      case rest === '/trust-lens/explain': {
        if (!trustLensLiveAvailable) {
          throw new HttpError(
            503,
            'Minds explanation is not configured; configure the native Broker and live identity settings, then restart Continuum',
          );
        }
        const parsed = TrustLensExecuteBodySchema.parse(await body());
        const { confirmationToken, ...executionInput } = parsed;
        const {
          payloadSha256: _payloadSha256,
          renderedContextSha256: _renderedContextSha256,
          ...requestInput
        } = executionInput;
        pruneColophonEphemera();
        const prepared = preparedTrustLens.get(confirmationToken);
        if (
          prepared === undefined ||
          prepared.workspaceId !== workspaceId ||
          prepared.requestId !== executionInput.requestId
        ) {
          throw new HttpError(
            410,
            'Trust Lens confirmation is absent, expired, already used, belongs to another Workspace, or was lost on restart; prepare again',
          );
        }
        if (
          prepared.inputSha256 !==
            sha256CanonicalJson(
              PersonalTrustLensRequestSchema.omit({ workspaceId: true }).parse(
                requestInput,
              ) as never,
            ) ||
          prepared.payloadSha256 !== executionInput.payloadSha256 ||
          prepared.renderedContextSha256 !==
            executionInput.renderedContextSha256
        ) {
          throw new HttpError(
            409,
            'Trust Lens confirmation does not match the exact prepared request and outbound context',
          );
        }
        const summary = getBazaarSummary(
          executionInput.kind,
          executionInput.candidateId,
        );
        // The check and set must share one synchronous block after body
        // parsing. Checking before `await body()` let multiple slow-body
        // requests all observe false and enter the paid provider together.
        if (trustLensSpendInFlight) {
          throw new HttpError(
            429,
            'another Ask Mind invocation is in flight; wait for its receipt before spending again',
          );
        }
        // Consume before any provider interaction. A timeout or disconnect is
        // an unknown remote outcome and must never make the same consent plan
        // replayable for another paid attempt.
        preparedTrustLens.delete(confirmationToken);
        trustLensSpendInFlight = true;
        activeTrustLensPayloadSha256 = executionInput.payloadSha256;
        try {
          const result = await trustLens.explain(
            { ...executionInput, workspaceId },
            summary,
          );
          return { status: 200, payload: result };
        } finally {
          activeTrustLensPayloadSha256 = null;
          trustLensSpendInFlight = false;
        }
      }
      case rest === '/attention/sweep': {
        const sweep = desk.sweep(workspaceId, nowIso());
        return { status: 200, payload: { sweep } };
      }
      case rest === '/review/presentation': {
        const parsed = ReviewPresentationBodySchema.parse(await body());
        const rendered = store.getMemory(parsed.memoryId);
        if (rendered === null || rendered.workspaceId !== workspaceId) {
          throw new HttpError(404, 'memory not found');
        }
        if (rendered.version !== parsed.expectedVersion) {
          throw new HttpError(409, 'memory review version is stale');
        }
        const presentation = reviewPresentation(
          rendered,
          parsed.action,
          parsed.rationale,
        );
        return {
          status: 200,
          payload: {
            presentation,
            renderedContextSha256: sha256CanonicalJson(presentation),
          },
        };
      }
      case rest === '/review': {
        const parsed = ReviewBodySchema.parse(await body());
        const at = nowIso();
        // "What was on screen when the human approved" (INVARIANTS 25) must be
        // answerable from the receipt, so the hash covers the record THIS
        // server read and served — never a caller-supplied blob, which would
        // let any client (including our own page, which used to send a
        // placeholder) certify a screen that was never rendered.
        const rendered = store.getMemory(parsed.memoryId);
        if (rendered === null || rendered.workspaceId !== workspaceId) {
          throw new HttpError(404, 'memory not found');
        }
        const expectedRenderedContextSha256 = reviewPresentationSha256(
          rendered,
          parsed.action,
          parsed.rationale,
        );
        if (parsed.renderedContextSha256 !== expectedRenderedContextSha256) {
          throw new HttpError(
            409,
            'review presentation is stale or does not match the selected action',
          );
        }
        const compiled = gate.compileReview({
          requestId: freshRequestId() as `req_${string}`,
          workspaceId,
          memoryId: parsed.memoryId as `mem_${string}`,
          expectedVersion: parsed.expectedVersion,
          action: parsed.action,
          rationale: parsed.rationale,
          principal: humanPrincipal(workspaceId),
          at,
        });
        const decision = gate.decide(compiled, at);
        const execution = gate.execute(compiled, decision, {
          now: at,
          confirmation: {
            confirmedBy: options.operatorUserId as `usr_${string}`,
            confirmedAt: at,
            renderedContextSha256: expectedRenderedContextSha256,
          },
        });
        return {
          status: 200,
          payload: {
            outcome: execution.receipt.outcome,
            verdict: decision.verdict,
            evidenceTaint: decision.evidenceTaint,
            receipt: execution.receipt,
            memory: store.getMemory(parsed.memoryId),
          },
        };
      }
      case /^\/attention\/atc_[0-9a-f-]+\/presentation$/u.test(rest): {
        const cardId = rest.slice(
          '/attention/'.length,
          -'/presentation'.length,
        );
        const parsed = AttentionPresentationBodySchema.parse(await body());
        const item = store.getAttentionItem(cardId);
        if (item === null || item.card.workspaceId !== workspaceId) {
          throw new HttpError(404, 'card not found');
        }
        const presentation = attentionActionPresentation(item.card, parsed);
        return {
          status: 200,
          payload: {
            presentation,
            renderedContextSha256: sha256CanonicalJson(presentation),
          },
        };
      }
      case /^\/attention\/atc_[0-9a-f-]+$/u.test(rest): {
        const cardId = rest.slice('/attention/'.length);
        const parsed = AttentionActionBodySchema.parse(await body());
        const item = store.getAttentionItem(cardId);
        if (item === null || item.card.workspaceId !== workspaceId) {
          throw new HttpError(404, 'card not found');
        }
        const confirmedHash = requireConfirmedPresentation(
          parsed.renderedContextSha256,
          attentionActionPresentation(item.card, parsed),
          'attention action',
        );
        const at = nowIso();
        const result = desk.act({
          requestId: freshRequestId(),
          workspaceId,
          cardId,
          action: parsed.action,
          snoozedUntil: parsed.snoozedUntil,
          principal: humanPrincipal(workspaceId),
          at,
          confirmation: {
            confirmedBy: options.operatorUserId as `usr_${string}`,
            confirmedAt: at,
            renderedContextSha256: confirmedHash,
          },
        });
        return {
          status: 200,
          payload: { outcome: result.receipt.outcome, receipt: result.receipt },
        };
      }
      case rest === '/continue-work': {
        const parsed = ContinueWorkBodySchema.parse(await body());
        const result = await continueWork.continueWork({
          requestId: freshRequestId() as `req_${string}`,
          workspaceId,
          brief: parsed.brief,
          scopePath: parsed.scopePath,
          principal: mindSeatPrincipal(workspaceId),
          at: nowIso(),
        });
        return {
          status: 200,
          payload: {
            outcome: result.receipt.outcome,
            replayed: result.replayed,
            verdict: result.decision?.verdict ?? null,
            record: result.record,
            note: 'API continuations always run the zero-spend stub provider',
          },
        };
      }
      case rest === '/promote': {
        const parsed = PromoteBodySchema.parse(await body());
        const at = nowIso();
        const rendered = store
          .listSimulationRecords(workspaceId)
          .find((record) => record.simulationId === parsed.simulationId);
        if (rendered === undefined) {
          throw new HttpError(404, 'simulation not found');
        }
        requireConfirmedPresentation(
          parsed.renderedContextSha256,
          simulationPromotionPresentation(rendered, parsed.conceptIndex),
          'simulation promotion',
        );
        const compiled = gate.compileSimulationPromotion({
          requestId: freshRequestId() as `req_${string}`,
          workspaceId,
          simulationId: parsed.simulationId as `sim_${string}`,
          conceptIndex: parsed.conceptIndex,
          principal: humanPrincipal(workspaceId),
          at,
        });
        const decision = gate.decide(compiled, at);
        const execution = gate.execute(compiled, decision, {
          now: at,
          confirmation: {
            confirmedBy: options.operatorUserId as `usr_${string}`,
            confirmedAt: at,
            renderedContextSha256: sha256CanonicalJson(
              simulationPromotionPresentation(rendered, parsed.conceptIndex),
            ),
          },
        });
        return {
          status: 200,
          payload: {
            outcome: execution.receipt.outcome,
            verdict: decision.verdict,
            receipt: execution.receipt,
            ...(execution.result as Record<string, unknown> | null),
          },
        };
      }
      case rest === '/agency/presentation': {
        // Two-step confirm: the client sends the record it intends to
        // declare, the server renders it and returns the hash, and the
        // declare call must echo that hash. The server never invents it.
        const parsed = AgencyPresentationBodySchema.parse(await body());
        return {
          status: 200,
          payload: {
            presentation: agencyDeclarationPresentation(
              parsed.record,
              parsed.kind,
              parsed.changeSummary,
            ),
            renderedContextSha256: sha256CanonicalJson(
              agencyDeclarationPresentation(
                parsed.record,
                parsed.kind,
                parsed.changeSummary,
              ),
            ),
            record: parsed.record,
            kind: parsed.kind,
            changeSummary: parsed.changeSummary,
          },
        };
      }
      case rest === '/promote/presentation': {
        // Adoption needs the same two-step confirm as everything else, and
        // without this route the desk had no way to obtain the hash
        // `/promote` demands — the 「采纳方向」 button 400'd on every click.
        const parsed = PromotePresentationBodySchema.parse(await body());
        const record = store
          .listSimulationRecords(workspaceId)
          .find((entry) => entry.simulationId === parsed.simulationId);
        if (record === undefined) {
          throw new HttpError(404, 'simulation not found');
        }
        if (record.concepts[parsed.conceptIndex] === undefined) {
          throw new HttpError(404, 'concept index not found');
        }
        return {
          status: 200,
          payload: {
            presentation: simulationPromotionPresentation(
              record,
              parsed.conceptIndex,
            ),
            renderedContextSha256: sha256CanonicalJson(
              simulationPromotionPresentation(record, parsed.conceptIndex),
            ),
          },
        };
      }
      case rest === '/notes/presentation': {
        const parsed = NoteBodySchema.parse(await body());
        return {
          status: 200,
          payload: {
            presentation: noteCapturePresentation(parsed),
            renderedContextSha256: sha256CanonicalJson(
              noteCapturePresentation(parsed),
            ),
          },
        };
      }
      case rest === '/notes': {
        // The owner writing something down: local, zero Cognition, and it
        // lands in pending_review like every other candidate. Writing it
        // down is not the same as believing it.
        const parsed = NoteCaptureBodySchema.parse(await body());
        const at = nowIso();
        requireConfirmedPresentation(
          parsed.renderedContextSha256,
          noteCapturePresentation(parsed),
          'note capture',
        );
        const compiled = gate.compileNoteCapture({
          requestId: freshRequestId() as `req_${string}`,
          workspaceId,
          note: {
            claim: parsed.claim,
            subject: parsed.subject,
            type: parsed.type,
            scopePath: parsed.scopePath,
            note: parsed.note,
          },
          principal: humanPrincipal(workspaceId),
          at,
        });
        const decision = gate.decide(compiled, at);
        const execution = gate.execute(compiled, decision, {
          now: at,
          confirmation: {
            confirmedBy: options.operatorUserId as `usr_${string}`,
            confirmedAt: at,
            renderedContextSha256: sha256CanonicalJson(
              noteCapturePresentation(parsed),
            ),
          },
        });
        return {
          status: 200,
          payload: {
            outcome: execution.receipt.outcome,
            verdict: decision.verdict,
            receipt: execution.receipt,
            ...(execution.result as Record<string, unknown> | null),
          },
        };
      }
      case rest === '/actions/presentation': {
        // Same two-step confirm as declarations. The canonicaliser sorts by
        // UTF-16 code unit, which no client can reproduce with jq and
        // shasum, so the server publishes the hash rather than expecting
        // the caller to compute it.
        const parsed = ActionRequestPresentationBodySchema.parse(await body());
        return {
          status: 200,
          payload: {
            presentation: actionRequestPresentation(
              parsed.capabilityId,
              parsed.params,
              parsed.goalId,
              parsed.taskId,
            ),
            renderedContextSha256: sha256CanonicalJson(
              actionRequestPresentation(
                parsed.capabilityId,
                parsed.params,
                parsed.goalId,
                parsed.taskId,
              ),
            ),
          },
        };
      }
      case rest === '/agency/declare': {
        // Declaring an intent, constraint, decision, plan item, or grant.
        // The confirmation hash covers the exact record text that will
        // govern later behaviour — not a summary of it.
        const parsed = AgencyDeclarationBodySchema.parse(await body());
        const at = nowIso();
        const confirmedHash = requireConfirmedPresentation(
          parsed.renderedContextSha256,
          agencyDeclarationPresentation(
            parsed.record,
            parsed.kind,
            parsed.changeSummary,
          ),
          'agency declaration',
        );
        const compiled = gate.compileAgencyDeclaration({
          requestId: freshRequestId() as `req_${string}`,
          workspaceId,
          record: parsed.record as never,
          kind: parsed.kind,
          changeSummary: parsed.changeSummary,
          principal: humanPrincipal(workspaceId),
          at,
        });
        const decision = gate.decide(compiled, at);
        const execution = gate.execute(compiled, decision, {
          now: at,
          confirmation: {
            confirmedBy: options.operatorUserId as `usr_${string}`,
            confirmedAt: at,
            renderedContextSha256: confirmedHash,
          },
        });
        return {
          status: 200,
          payload: {
            outcome: execution.receipt.outcome,
            verdict: decision.verdict,
            receipt: execution.receipt,
            result: execution.result,
          },
        };
      }
      case rest === '/actions/request': {
        const parsed = ActionRequestBodySchema.parse(await body());
        const at = nowIso();
        const confirmedHash = requireConfirmedPresentation(
          parsed.renderedContextSha256,
          actionRequestPresentation(
            parsed.capabilityId,
            parsed.params,
            parsed.goalId,
            parsed.taskId,
          ),
          'action request',
        );
        const compiled = gate.compileActionRequest({
          requestId: freshRequestId() as `req_${string}`,
          workspaceId,
          capabilityId: parsed.capabilityId,
          params: parsed.params,
          goalId: parsed.goalId,
          taskId: parsed.taskId,
          principal: humanPrincipal(workspaceId),
          at,
        });
        const decision = gate.decide(compiled, at);
        const execution = gate.execute(compiled, decision, {
          now: at,
          confirmation: {
            confirmedBy: options.operatorUserId as `usr_${string}`,
            confirmedAt: at,
            renderedContextSha256: confirmedHash,
          },
        });
        return {
          status: 200,
          payload: {
            outcome: execution.receipt.outcome,
            verdict: decision.verdict,
            receipt: execution.receipt,
            result: execution.result,
          },
        };
      }
      case rest === '/actions/execute': {
        // The one route that produces a real effect. It runs the async
        // plane: attempt recorded, effect, independent read-back, then a
        // settlement that can only claim success if the read-back agreed.
        const parsed = ActionExecuteBodySchema.parse(await body());
        const at = nowIso();
        const state = store.getActionState(parsed.actionId);
        if (state === null || state.workspaceId !== workspaceId) {
          throw new HttpError(404, 'action not found');
        }
        const confirmedHash = requireConfirmedPresentation(
          parsed.renderedContextSha256,
          actionExecutionPresentation(state, 'execute'),
          'action execution',
        );
        const compiled = gate.compileActionExecution({
          requestId: freshRequestId() as `req_${string}`,
          workspaceId,
          actionId: parsed.actionId,
          principal: humanPrincipal(workspaceId),
          at,
        });
        const decision = gate.decide(compiled, at);
        const execution = await gate.executeAction(compiled, decision, {
          now: at,
          confirmation: {
            confirmedBy: options.operatorUserId as `usr_${string}`,
            confirmedAt: at,
            renderedContextSha256: confirmedHash,
          },
          settledAt: nowIso(),
        });
        return {
          status: 200,
          payload: {
            outcome: execution.receipt.outcome,
            verdict: decision.verdict,
            receipt: execution.receipt,
            result: execution.result,
            action: store.getActionState(parsed.actionId),
          },
        };
      }
      case rest === '/actions/cancel': {
        const parsed = ActionExecuteBodySchema.parse(await body());
        const at = nowIso();
        const state = store.getActionState(parsed.actionId);
        if (state === null || state.workspaceId !== workspaceId) {
          throw new HttpError(404, 'action not found');
        }
        const confirmedHash = requireConfirmedPresentation(
          parsed.renderedContextSha256,
          actionExecutionPresentation(state, 'cancel'),
          'action cancellation',
        );
        const compiled = gate.compileActionCancellation({
          requestId: freshRequestId() as `req_${string}`,
          workspaceId,
          actionId: parsed.actionId,
          principal: humanPrincipal(workspaceId),
          at,
        });
        const decision = gate.decide(compiled, at);
        const execution = gate.execute(compiled, decision, {
          now: at,
          confirmation: {
            confirmedBy: options.operatorUserId as `usr_${string}`,
            confirmedAt: at,
            renderedContextSha256: confirmedHash,
          },
        });
        return {
          status: 200,
          payload: {
            outcome: execution.receipt.outcome,
            verdict: decision.verdict,
            receipt: execution.receipt,
            result: execution.result,
            action: store.getActionState(parsed.actionId),
          },
        };
      }
      case rest === '/actions/reconcile':
      case rest === '/actions/compensate': {
        // Recovery paths must be as reachable as the effect they recover
        // from. Both run the async plane and both re-verify independently.
        const parsed = ActionExecuteBodySchema.parse(await body());
        const at = nowIso();
        const state = store.getActionState(parsed.actionId);
        if (state === null || state.workspaceId !== workspaceId) {
          throw new HttpError(404, 'action not found');
        }
        const confirmedHash = requireConfirmedPresentation(
          parsed.renderedContextSha256,
          actionExecutionPresentation(
            state,
            rest === '/actions/reconcile' ? 'reconcile' : 'compensate',
          ),
          rest === '/actions/reconcile' ? 'action reconciliation' : 'action compensation',
        );
        const compiled =
          rest === '/actions/reconcile'
            ? gate.compileActionReconciliation({
                requestId: freshRequestId() as `req_${string}`,
                workspaceId,
                actionId: parsed.actionId,
                principal: humanPrincipal(workspaceId),
                at,
              })
            : gate.compileActionCompensation({
                requestId: freshRequestId() as `req_${string}`,
                workspaceId,
                actionId: parsed.actionId,
                principal: humanPrincipal(workspaceId),
                at,
              });
        const decision = gate.decide(compiled, at);
        const confirmation = {
          confirmedBy: options.operatorUserId as `usr_${string}`,
          confirmedAt: at,
          renderedContextSha256: confirmedHash,
        };
        const execution =
          rest === '/actions/reconcile'
            ? await gate.reconcileAction(compiled, decision, {
                now: at,
                confirmation,
                settledAt: nowIso(),
              })
            : await gate.compensateAction(compiled, decision, {
                now: at,
                confirmation,
                settledAt: nowIso(),
              });
        return {
          status: 200,
          payload: {
            outcome: execution.receipt.outcome,
            verdict: decision.verdict,
            receipt: execution.receipt,
            result: execution.result,
            action: store.getActionState(parsed.actionId),
          },
        };
      }
      case rest === '/agency/gaps/detect': {
        // Turn derived blockers into durable, gate-born gap records so
        // "this capability is absent" is auditable rather than a transient
        // computation nobody can point at later.
        const at = nowIso();
        const seeds = agencyDesk.buildCapabilityGaps({
          workspaceId,
          principal: humanPrincipal(workspaceId),
          createdBy: options.operatorUserId,
          at,
        });
        const declared: unknown[] = [];
        for (const gap of seeds) {
          const compiled = gate.compileAgencyDeclaration({
            requestId: freshRequestId() as `req_${string}`,
            workspaceId,
            record: gap as never,
            kind: 'declared',
            changeSummary: null,
            principal: humanPrincipal(workspaceId),
            at,
          });
          const decision = gate.decide(compiled, at);
          const execution = gate.execute(compiled, decision, {
            now: at,
            // The gap record is derived from stored state, not from a
            // screen. The confirmation binds exactly that derived record.
            confirmation: {
              confirmedBy: options.operatorUserId as `usr_${string}`,
              confirmedAt: at,
              renderedContextSha256: sha256CanonicalJson(
                agencyDeclarationPresentation(gap, 'declared', null),
              ),
            },
          });
          declared.push({
            gapId: gap.gapId,
            requiredCapabilityId: gap.requiredCapabilityId,
            availability: gap.availability,
            outcome: execution.receipt.outcome,
          });
        }
        return {
          status: 200,
          payload: { detected: seeds.length, declared },
        };
      }
      case rest === '/agency/resolve': {
        // Gaps and repair proposals could be opened but never closed, so
        // the desk accumulated items with no way to say "handled".
        const parsed = ResolveBodySchema.parse(await body());
        const at = nowIso();
        const stored = store.getAgencyRecord(workspaceId, parsed.recordId);
        if (stored === null) {
          throw new HttpError(404, 'record not found');
        }
        if (
          stored.record.protocol !== 'continuum.capability-gap.v1' &&
          stored.record.protocol !== 'continuum.repair-proposal.v1'
        ) {
          throw new HttpError(
            409,
            'only a capability gap or a repair proposal is resolved this way',
          );
        }
        let updated: AgencyRecord;
        if (stored.record.protocol === 'continuum.capability-gap.v1') {
          if (parsed.status !== 'resolved' && parsed.status !== 'rejected') {
            throw new HttpError(
              400,
              'a capability gap resolves only to resolved or rejected',
            );
          }
          updated = { ...stored.record, status: parsed.status };
        } else {
          if (parsed.status !== 'accepted' && parsed.status !== 'dismissed') {
            throw new HttpError(
              400,
              'a repair proposal resolves only to accepted or dismissed',
            );
          }
          updated = { ...stored.record, status: parsed.status };
        }
        const published = agencyDeclarationPresentation(
          updated,
          'updated',
          parsed.note,
        );
        requireConfirmedPresentation(
          parsed.renderedContextSha256,
          published,
          'record resolution',
        );
        const compiled = gate.compileAgencyDeclaration({
          requestId: freshRequestId() as `req_${string}`,
          workspaceId,
          record: updated,
          kind: 'updated',
          changeSummary: parsed.note,
          principal: humanPrincipal(workspaceId),
          at,
        });
        const decision = gate.decide(compiled, at);
        const execution = gate.execute(compiled, decision, {
          now: at,
          confirmation: {
            confirmedBy: options.operatorUserId as `usr_${string}`,
            confirmedAt: at,
            renderedContextSha256: sha256CanonicalJson(published),
          },
        });
        return {
          status: 200,
          payload: {
            outcome: execution.receipt.outcome,
            verdict: decision.verdict,
            receipt: execution.receipt,
            record: store.getAgencyRecord(workspaceId, parsed.recordId),
          },
        };
      }
      case rest === '/agency/repair': {
        const parsed = RepairBodySchema.parse(await body());
        const at = nowIso();
        const proposal = agencyDesk.buildRepairProposal({
          workspaceId,
          correctedRef: { kind: parsed.correctedKind, id: parsed.correctedId },
          correctionSummary: parsed.correctionSummary,
          createdBy: options.operatorUserId,
          at,
        });
        const compiled = gate.compileAgencyDeclaration({
          requestId: freshRequestId() as `req_${string}`,
          workspaceId,
          record: proposal as never,
          kind: 'declared',
          changeSummary: null,
          principal: humanPrincipal(workspaceId),
          at,
        });
        const decision = gate.decide(compiled, at);
        const execution = gate.execute(compiled, decision, {
          now: at,
          confirmation: {
            confirmedBy: options.operatorUserId as `usr_${string}`,
            confirmedAt: at,
            renderedContextSha256: sha256CanonicalJson(
              agencyDeclarationPresentation(proposal, 'declared', null),
            ),
          },
        });
        return {
          status: 200,
          payload: {
            outcome: execution.receipt.outcome,
            verdict: decision.verdict,
            receipt: execution.receipt,
            proposal,
          },
        };
      }
      default:
        return null;
    }
  };

  const webIndex =
    options.webIndexPath === null
      ? null
      : readFileSync(options.webIndexPath, 'utf8');

  const server = createServer((request, response) => {
    void route(request, response);
  });
  // The API is loopback-only, but another local process can still consume
  // unbounded sockets or hold a partial request open. These are operational
  // ceilings, not an internet-security claim.
  server.maxConnections = 256;
  server.requestTimeout = 15_000;
  server.headersTimeout = 5_000;
  server.keepAliveTimeout = 5_000;
  server.maxRequestsPerSocket = 100;

  const route = async (
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    const send = (status: number, payload: unknown): void => {
      const encoded = JSON.stringify(payload, null, 2);
      response.writeHead(status, {
        ...BASE_RESPONSE_HEADERS,
        'content-type': 'application/json; charset=utf-8',
      });
      response.end(encoded);
    };
    try {
      const method = request.method ?? 'GET';
      const host = request.headers.host;
      if (!hostIsLoopback(host)) {
        // A non-loopback Host on a loopback socket is the signature of DNS
        // rebinding: refuse before any handler reads state.
        send(421, {
          error: 'host_not_loopback',
          detail:
            'Continuum only answers requests addressed to a loopback host authority',
        });
        return;
      }
      const origin = request.headers.origin;
      if (request.headers['sec-fetch-site'] === 'cross-site') {
        send(403, {
          error: 'cross_site_request_refused',
          detail: 'cross-site browser requests are refused',
        });
        return;
      }
      if (
        origin !== undefined &&
        !originIsSameLoopbackOrigin(origin, host)
      ) {
        send(403, {
          error: 'cross_origin_refused',
          detail: 'requests carrying a foreign Origin are refused',
        });
        return;
      }
      if (method !== 'GET' && method !== 'HEAD') {
        if (!originIsSameLoopbackOrigin(origin, host)) {
          send(403, {
            error: 'same_origin_required',
            detail:
              'mutations require an explicit Origin matching the loopback Host',
          });
          return;
        }
        const contentType = request.headers['content-type'] ?? '';
        // Only application/json is accepted for mutations. The CORS-safelisted
        // types (text/plain, form-urlencoded, multipart) are exactly what a
        // cross-site form can send without a preflight.
        const mediaType = contentType.split(';', 1)[0]?.trim().toLowerCase();
        if (mediaType !== 'application/json') {
          send(415, {
            error: 'unsupported_media_type',
            detail: 'mutations must be sent as application/json',
          });
          return;
        }
      }
      if (
        webIndex !== null &&
        request.method === 'GET' &&
        (url.pathname === '/' || url.pathname === '/index.html')
      ) {
        response.writeHead(200, {
          ...BASE_RESPONSE_HEADERS,
          'content-type': 'text/html; charset=utf-8',
          'content-security-policy': HTML_CONTENT_SECURITY_POLICY,
          'x-frame-options': 'DENY',
        });
        response.end(webIndex);
        return;
      }
      const result = await handle(
        method,
        url.pathname,
        url.searchParams,
        () => readBody(request),
      );
      if (result === null) {
        send(404, { error: 'not_found', path: url.pathname });
        return;
      }
      send(result.status, result.payload);
    } catch (error) {
      if (error instanceof HttpError) {
        send(error.status, { error: error.message });
        return;
      }
      if (error instanceof GatePersistenceUnavailableError) {
        send(503, {
          error: 'gate_persistence_unavailable',
          proposalId: error.proposalId,
          capabilityId: error.capabilityId,
          actionId: error.actionId,
          effectStatus: error.effectStatus,
          recovery: error.recovery,
        });
        return;
      }
      if (error instanceof z.ZodError) {
        send(400, { error: 'invalid_request', issues: error.issues });
        return;
      }
      send(500, {
        error: 'internal_error',
        errorId: `err_${randomUUID()}`,
      });
    }
  };

  return {
    server,
    start: (port: number) =>
      new Promise<number>((resolve, reject) => {
        const startupError = (error: Error): void => reject(error);
        server.once('error', startupError);
        // 127.0.0.1 is deliberate and non-configurable: the loopback
        // binding is this surface's entire trust boundary.
        server.listen(port, '127.0.0.1', () => {
          server.off('error', startupError);
          server.on('error', (error) => {
            if (options.onRuntimeError !== undefined) {
              options.onRuntimeError(error);
              return;
            }
            console.error(
              JSON.stringify({
                outcome: 'runtime_server_error',
                code: (error as NodeJS.ErrnoException).code ?? 'UNKNOWN',
              }),
            );
          });
          resolve((server.address() as AddressInfo).port);
        });
      }),
    stop: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => {
          store.close();
          if (error) reject(error);
          else resolve();
        });
        // Idle keep-alive sockets from the operator's browser must not hold
        // the close callback (and therefore the Store) open indefinitely.
        server.closeIdleConnections();
      }),
  };
};
