import { randomUUID } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, isAbsolute, join, relative, sep } from 'node:path';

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
  ConflictResolutionActionSchema,
  ExcludedContributionContextSchema,
  ImpactNodeSchema,
  LineageDisputeIdSchema,
  MemoryIdSchema,
  MemoryScopePathSchema,
  MemoryTypeSchema,
  ObservedContributionIdSchema,
  ObservedContributionRoleSchema,
  RequestIdSchema,
  Sha256DigestSchema,
  WorkspaceIdSchema,
  type ConfirmedMindsTaskPreparation,
  type AgencyRecord,
  type MemoryRecord,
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
  CONTINUUM_API_CONTROLLER_SERVICE_ID,
  CONTINUUM_FOLLOWUP_PREPARER_SERVICE_ID,
  GatePersistenceUnavailableError,
  createActionAdapters,
  deriveFollowUps,
  nextFollowUpDueAt,
  runFollowUpPass,
  SOURCE_EXCERPT_MEMORY_SUBJECT,
  deriveCapabilityRiskLevel,
  ProposalGate,
  PersonalTrustLensController,
  PersonalTrustLensRequestSchema,
  StubContinuationProvider,
  DEFAULT_MINDS_TASK_SAFETY_POLICY,
  deriveCreatorCards,
  MindsEgressSelectionError,
  MindsTaskCoordinator,
  MindsTaskRecovery,
  MindsTaskRunner,
  mindsTaskRunnerAuthorityFromStore,
  prepareMindsTask,
  selectMindsEgressContext,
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
  type CreatorCard,
  type FollowUpConfirmationPort,
  type FollowUpContext,
  type FollowUpMemoryBinding,
  type PersonalTrustLensExplanationProvider,
} from '@continuum/controller';
import { sha256CanonicalJson } from '@continuum/memory-kernel';
import type { MindsInvocationScopedClientPort } from '@continuum/minds-adapter';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';

import { ConfirmationChallengeJournal } from './challenge-journal.js';
import { ContinuityRoutes, HttpRefusal as ContinuityRefusal } from './continuity/routes.js';
import {
  attentionItems as continuityAttentionItems,
  ensureOutcomes as continuityEnsureOutcomes,
  expireStaleProposals,
  proposePending as continuityProposePending,
  settleExecutedProposals,
  type ContinuityPorts,
} from './continuity/pass.js';
import { resolveConstraints, type ResolvableRecord } from './continuity/resolver.js';
import { ContinuityStore } from './continuity/store.js';
import {
  TASK_PROJECTION_PAGE_LIMIT,
  collectAllTaskProjections,
} from './task-projection-paging.js';
import { z } from 'zod';

import {
  MindsTaskApiError,
  MindsTaskApiService,
  MindsTaskRouteHandler,
  type MindsTaskPreparationHttpPreview,
} from './minds-task-routes.js';

const CONTROLLER_SERVICE_ID = CONTINUUM_API_CONTROLLER_SERVICE_ID;
/** Default grace after a dependency settles before its follow-up is due. */
const DEFAULT_FOLLOWUP_GRACE_MS = 120_000;
/** Default poll interval while a creator task runs or a follow-up is due. */
const DEFAULT_FOLLOWUP_POLL_MS = 2_000;
const MAX_FOLLOWUP_TIMER_MS = 2_147_483_647;
const MAX_BODY_BYTES = 1_048_576;
const BAZAAR_CACHE_MAX_ENTRIES = 128;
const BAZAAR_CACHE_TTL_MS = 5 * 60_000;
const BAZAAR_REQUEST_TIMEOUT_MS = 15_000;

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

const STUDIO_CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "base-uri 'none'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "frame-src 'none'",
  "form-action 'none'",
  "connect-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "style-src 'self'",
  "script-src 'self'",
].join('; ');

const STUDIO_MEDIA_TYPES: Readonly<Record<string, string>> = Object.freeze({
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
});

interface StudioAsset {
  readonly body: Buffer;
  readonly contentType: string;
  readonly html: boolean;
}

const loadStudioAssets = (
  rootPath: string | null | undefined,
): ReadonlyMap<string, StudioAsset> => {
  if (rootPath === null || rootPath === undefined) return new Map();
  if (!isAbsolute(rootPath)) {
    throw new Error('Studio root must be an absolute path');
  }
  const rootState = lstatSync(rootPath);
  if (!rootState.isDirectory() || rootState.isSymbolicLink()) {
    throw new Error('Studio root must be a regular, non-symbolic-link directory');
  }
  const assets = new Map<string, StudioAsset>();
  const pending: readonly [string, string][] = [[rootPath, '']];
  const queue = [...pending];
  while (queue.length > 0) {
    const current = queue.pop();
    if (current === undefined) break;
    const [directory, relativeDirectory] = current;
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const absolute = join(directory, entry.name);
      const relativePath = join(relativeDirectory, entry.name);
      const state = lstatSync(absolute);
      if (state.isSymbolicLink()) {
        throw new Error(`Studio asset may not be a symbolic link: ${relativePath}`);
      }
      if (entry.isDirectory()) {
        queue.push([absolute, relativePath]);
        continue;
      }
      if (!entry.isFile()) continue;
      // Type declarations and directory maps exist only for maintainers.
      // They are not runtime assets and must never be published or treated
      // as unknown media types. Every other extension remains fail-closed.
      if (entry.name.endsWith('.d.ts') || entry.name === 'README.md') continue;
      const contentType = STUDIO_MEDIA_TYPES[extname(entry.name).toLowerCase()];
      if (contentType === undefined) {
        throw new Error(`Studio asset type is not allowlisted: ${relativePath}`);
      }
      const urlPath = `/studio/${relative(rootPath, absolute).split(sep).join('/')}`;
      assets.set(urlPath, {
        body: readFileSync(absolute),
        contentType,
        html: contentType.startsWith('text/html'),
      });
    }
  }
  const index = assets.get('/studio/index.html');
  if (index === undefined) throw new Error('Studio index.html is missing');
  assets.set('/studio', index);
  assets.set('/studio/', index);
  return assets;
};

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

const CONFLICT_RESOLUTION_ACTIONS = Object.freeze([
  'KEEP_EXISTING',
  'SUPERSEDE_EXISTING',
  'MERGE_INTO_NEW',
  'SPLIT_SCOPE',
] as const);

const ConflictCorrectionBodySchema = z
  .object({
    statement: z.string().min(1).max(8_000),
    scopePath: MemoryScopePathSchema.optional(),
  })
  .strict();

const ConflictResolutionDraftShape = {
  memoryId: MemoryIdSchema,
  expectedVersion: z.number().int().positive(),
  action: ConflictResolutionActionSchema,
  rationale: z.string().min(1).max(8_000).nullable().default(null),
  correction: ConflictCorrectionBodySchema.optional(),
} as const;

const validateConflictResolutionCorrection = (
  value: {
    readonly action: z.infer<typeof ConflictResolutionActionSchema>;
    readonly correction?:
      | z.infer<typeof ConflictCorrectionBodySchema>
      | undefined;
  },
  context: z.RefinementCtx,
): void => {
    const needsCorrection =
      value.action === 'MERGE_INTO_NEW' || value.action === 'SPLIT_SCOPE';
    if (needsCorrection !== (value.correction !== undefined)) {
      context.addIssue({
        code: 'custom',
        path: ['correction'],
        message:
          'a human correction is required exactly for MERGE_INTO_NEW and SPLIT_SCOPE',
      });
    }
    if (
      value.action === 'SPLIT_SCOPE' &&
      value.correction?.scopePath === undefined
    ) {
      context.addIssue({
        code: 'custom',
        path: ['correction', 'scopePath'],
        message: 'SPLIT_SCOPE requires an explicit narrower scopePath',
      });
    }
};

const ConflictResolutionDraftBodySchema = z
  .object(ConflictResolutionDraftShape)
  .strict()
  .superRefine(validateConflictResolutionCorrection);

const ConflictResolutionBodySchema = z
  .object({
    ...ConflictResolutionDraftShape,
    renderedContextSha256: Sha256DigestSchema,
  })
  .strict()
  .superRefine(validateConflictResolutionCorrection);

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

export interface ContinuumApiOptions {
  readonly databasePath: string;
  /** Pre-bootstrapped external authority-head anchor; required by main.ts. */
  readonly journalAnchorPath?: string;
  readonly operatorUserId: string;
  readonly defaultWorkspaceId: string | null;
  /** Absolute path of the static demo page; null serves API only. */
  readonly webIndexPath: string | null;
  /** Absolute root of the additive native-module Studio; omitted disables it. */
  readonly studioRootPath?: string | null;
  /** Explicit truth-strip mode; stub lanes must declare demo. */
  readonly studioMode?: 'demo' | 'live';
  /** Platform Mind bound to the mind-seat principal for stub runs. */
  readonly mindId: string | null;
  /** Where verified exports land. Omit to keep file-effect capabilities disabled. */
  readonly exportRoot?: string;
  readonly allowInMemory?: boolean;
  /** Opaque process-ownership token supplied by the desktop launcher. */
  readonly desktopInstanceToken?: string;
  /** Receives post-listen server errors without exposing their message to HTTP. */
  readonly onRuntimeError?: (error: Error) => void;
  /**
   * W4.1: non-secret build/runtime identity composed by the process entry
   * (main.ts reads the build-evidence record and hashes its own entrypoint).
   * The server never computes or verifies it — verification is the install
   * and restart procedures' job — and never includes filesystem paths.
   */
  readonly identity?: {
    readonly build: unknown;
    readonly runtime: unknown;
  };
  /** Public Bazaar transport; injectable so API tests never touch the network. */
  readonly bazaarClient?: BazaarTrustLensPort;
  /** Trusted local rollout value; HTTP/Web/CLI input can never override it. */
  readonly mindsTaskPaidAttemptCap?: number;
  /** Optional scheduler wake; it must not perform Provider work inline. */
  readonly wakeMindsTaskRunner?: () => void;
  /** Optional abort seam for a paused task's in-flight GET-only recovery. */
  readonly abortMindsTaskRecovery?: (actionId: string) => void;
  /**
   * Keychain-Broker-backed Minds transport. When present on a Schema-14
   * store, the server owns a durable MindsTaskRunner: startup scan, wake
   * after each authorizing HTTP response, and a clean stop before the Store
   * closes. Absent transport means no dispatch and no recovery — tasks stay
   * durably authorized/unknown until a runner-equipped process opens them.
   */
  readonly mindsTaskRunnerTransport?: MindsInvocationScopedClientPort;
  /** Injected clock (ISO-8601) for timestamps and the follow-up pass; tests inject. */
  readonly now?: () => string;
  /** Grace after a dependency settles before its follow-up is due (ms). */
  readonly followUpGraceMs?: number;
  /** Poll interval while a creator task runs or a follow-up is due (ms). */
  readonly followUpPollMs?: number;
  /**
   * E1.3.2 feature flag. `default_workspace` (default) keeps today's
   * behaviour: the follow-up pass derives only the default workspace.
   * `all_bound_workspaces` additionally derives every workspace that holds
   * an operator binding, one pass per workspace, same gate, same grants.
   */
  readonly followUpScanScope?: 'default_workspace' | 'all_bound_workspaces';
  /**
   * E2.3: absolute path of the durable, append-only confirmation-challenge
   * journal (its own SQLite file, created 0600, next to the authority
   * database by convention). Omitted or null keeps challenges in-process
   * only, exactly as before.
   */
  readonly confirmationChallengeJournalPath?: string | null;
  /**
   * Phase G2: the continuity store (Constraint metadata, Proposal,
   * Authorization, Outcome, Abstention) — its own append-only SQLite file.
   * Omitted or null disables the continuity layer (no proposals, no
   * outcome pass, no /continuity routes).
   */
  readonly continuityStorePath?: string | null;
  /** Human-facing label for the default workspace (e.g. "Sample"). */
  readonly workspaceLabel?: string | null;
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
  // The follow-up preparer's ports are bound after the confirmation service
  // exists (it is built from the gate, which needs the adapters first); the
  // adapter only ever calls them at execute/verify time, long after startup.
  let followUpConfirmations: FollowUpConfirmationPort | null = null;
  const requireFollowUpConfirmations = (): FollowUpConfirmationPort => {
    if (followUpConfirmations === null) {
      throw new Error('follow-up confirmation port is not bound yet');
    }
    return followUpConfirmations;
  };
  const actionAdapters = createActionAdapters({
    ...(options.exportRoot === undefined ? {} : { exportRoot: options.exportRoot }),
    followUp: {
      resolver: {
        resolve: (workspaceId, scopePath, now) =>
          resolveFollowUpContext(workspaceId, scopePath, now),
      },
      confirmations: {
        prepare: (workspaceId, request) =>
          requireFollowUpConfirmations().prepare(workspaceId, request),
        findLive: (workspaceId, requestId) =>
          requireFollowUpConfirmations().findLive(workspaceId, requestId),
        discard: (workspaceId, requestId) =>
          requireFollowUpConfirmations().discard(workspaceId, requestId),
      },
    },
  });
  const actionAdapterRegistry = new ActionAdapterRegistry(actionAdapters);
  const gate = new ProposalGate({
    store,
    controller,
    adapters: actionAdapterRegistry,
  });
  const mindsTaskSafetyPolicy = {
    ...DEFAULT_MINDS_TASK_SAFETY_POLICY,
    maxAttemptedSendsPerWindow: options.mindsTaskPaidAttemptCap ?? 0,
  } as const;
  const mindsTaskCoordinator = new MindsTaskCoordinator({
    store,
    gate,
    safetyPolicy: mindsTaskSafetyPolicy,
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
  // The synchronous paid explanation provider is permanently closed. Public
  // Bazaar search, deterministic inspection, and the zero-authority prepare
  // preview stay local; the paid path exists only as a durable Minds task.
  const closedTrustLensProvider: PersonalTrustLensExplanationProvider = {
    async explain(): Promise<never> {
      throw new HttpError(
        410,
        'the synchronous Minds explanation path is closed; prepare and confirm an explanation.personal_trust_lens Minds task instead',
      );
    },
  };
  const trustLens = new PersonalTrustLensController({
    store,
    bazaar: options.bazaarClient ?? new PublicBazaarClient(),
    provider: closedTrustLensProvider,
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

  const findConfirmedMindsTaskByRequest = (
    workspaceId: string,
    requestId: string,
  ): {
    readonly preparation: ConfirmedMindsTaskPreparation;
    readonly summary: {
      readonly actionId: string;
      readonly taskId: string;
      readonly state: 'authorized';
      readonly disposition: 'already_committed';
    };
  } | null => {
    // On a v13 store no task authority can exist by construction, and the
    // Store method fails closed rather than answering; absent-by-design is
    // the truthful null here, and Confirm then reports the challenge gone.
    if (
      store.status().schemaCapabilities.mindsTaskAuthority !==
      'available_schema_14'
    ) {
      return null;
    }
    const preparation = store.findConfirmedMindsTaskByRequest(
      workspaceId,
      requestId,
    );
    if (preparation === null) return null;
    const projection = store.getMindsTaskProjection(
      workspaceId,
      preparation.actionId,
    );
    if (projection === null) {
      throw new Error('confirmed Minds task has no projection');
    }
    return {
      preparation,
      summary: {
        actionId: preparation.actionId,
        taskId: preparation.actionId,
        state: 'authorized',
        disposition: 'already_committed',
      },
    };
  };

  // E2.3: pending confirmations survive a restart when a journal path is
  // configured; the journal is opened before the service that writes it and
  // closed after the service is cleared on stop.
  const challengeJournal =
    options.confirmationChallengeJournalPath === undefined ||
    options.confirmationChallengeJournalPath === null
      ? null
      : ConfirmationChallengeJournal.open(options.confirmationChallengeJournalPath, {
          nowIso: () => nowIso(),
        });
  const continuity =
    options.continuityStorePath === undefined || options.continuityStorePath === null
      ? null
      : ContinuityStore.open(options.continuityStorePath, { nowIso: () => nowIso() });
  const mindsTaskApi = new MindsTaskApiService({
    safetyPolicy: mindsTaskSafetyPolicy,
    challengeJournal,
    // One clock: challenge TTLs follow the same injectable time source as
    // the store and the follow-up pass (production default: wall clock).
    nowMs: () => Date.parse(nowIso()),
    assertAvailable: () => {
      const status = store.status();
      if (
        status.schemaCapabilities.mindsTaskAuthority !==
        'available_schema_14'
      ) {
        throw new MindsTaskApiError(503, 'MINDS_TASK_MIGRATION_REQUIRED');
      }
      if ((options.mindsTaskPaidAttemptCap ?? 0) <= 0) {
        throw new MindsTaskApiError(503, 'PAID_MINDS_DISABLED');
      }
      if (
        mindsTaskRunner === null &&
        options.wakeMindsTaskRunner === undefined
      ) {
        throw new MindsTaskApiError(503, 'MINDS_TASK_RUNNER_UNAVAILABLE');
      }
      if (options.mindId === null) {
        throw new MindsTaskApiError(503, 'MINDS_TASK_MIND_UNAVAILABLE');
      }
    },
    getAuthorityHead: (workspaceId) =>
      store.getWorkspaceJournalHead(workspaceId),
    prepare: async ({ workspaceId, request, responseNonce, evaluatedAt }) => {
      if (options.mindId === null) {
        throw new MindsTaskApiError(503, 'MINDS_TASK_MIND_UNAVAILABLE');
      }
      const snapshot = store.readGroundedSnapshot(workspaceId);
      // Phase G2 · D2: the governing constraint set is resolved at prepare
      // AND at confirm-time re-prepare, and persisted with the request so the
      // Outcome can explain which constraints shaped the output.
      const prepareScope =
        typeof request === 'object' && request !== null
          ? (request as { readonly scopePath?: unknown; readonly requestId?: unknown })
          : {};
      if (continuity !== null && typeof prepareScope.scopePath === 'string' && typeof prepareScope.requestId === 'string') {
        continuity.recordResolution(
          workspaceId,
          prepareScope.requestId,
          resolveConstraints({
            workspaceId,
            scopePath: prepareScope.scopePath,
            now: evaluatedAt,
            records: snapshot.memories as unknown as readonly ResolvableRecord[],
            meta: continuity.listConstraintMeta(workspaceId),
          }),
        );
      }
      const taskVariant =
        typeof request === 'object' && request !== null
          ? (request as { readonly taskVariant?: unknown }).taskVariant
          : undefined;
      let conflictContext = null;
      let publicEvidence = null;
      if (taskVariant === 'explanation.memory_conflict') {
        const conflictId = (request as { readonly conflictId: string })
          .conflictId;
        const conflict = snapshot.unresolvedConflicts.find(
          (candidate) => candidate.conflictId === conflictId,
        );
        if (conflict === undefined) {
          throw new MindsTaskApiError(
            409,
            'PREPARATION_CONFLICT_BINDING_INVALID',
          );
        }
        const existingMemory = snapshot.memories.find(
          (memory) => memory.memoryId === conflict.existingMemoryId,
        );
        const proposedMemory = snapshot.memories.find(
          (memory) => memory.memoryId === conflict.proposedMemoryId,
        );
        if (existingMemory === undefined || proposedMemory === undefined) {
          throw new MindsTaskApiError(
            409,
            'PREPARATION_CONFLICT_BINDING_INVALID',
          );
        }
        conflictContext = { conflictId, existingMemory, proposedMemory };
      } else if (taskVariant === 'explanation.personal_trust_lens') {
        const candidate = request as {
          readonly candidateKind: 'app' | 'skill';
          readonly candidateId: string;
          readonly candidateFingerprint: string;
        };
        const summary = getBazaarSummary(
          candidate.candidateKind,
          candidate.candidateId,
        );
        const report = await trustLens.inspect(
          candidate.candidateKind,
          candidate.candidateId,
          summary,
          AbortSignal.timeout(BAZAAR_REQUEST_TIMEOUT_MS),
        );
        if (
          report.observableSurfaceFingerprint !==
          candidate.candidateFingerprint
        ) {
          throw new MindsTaskApiError(
            409,
            'PREPARATION_PUBLIC_EVIDENCE_CHANGED',
          );
        }
        publicEvidence = report as never;
      }
      return prepareMindsTask({
        workspaceId,
        mindId: options.mindId,
        request,
        responseNonce,
        evaluatedAt,
        authorityHead: snapshot.head,
        snapshot,
        conflictContext,
        publicEvidence,
      });
    },
    confirm: ({
      current,
      confirmationToken,
      renderedContextSha256,
      overrideForActionId,
    }) =>
      mindsTaskCoordinator.confirm({
        current,
        confirmationToken,
        renderedContextSha256,
        overrideForActionId,
        principal: humanPrincipal(current.workspaceId),
      }),
    findCommitted: findConfirmedMindsTaskByRequest,
  });
  // Bind the follow-up preparer's confirmation port to the real service:
  // the same prepare a human airlock runs, the same live-challenge table.
  const toFollowUpChallenge = (
    preview: MindsTaskPreparationHttpPreview,
  ): {
    readonly requestId: string;
    readonly strictRequestSha256: string;
    readonly renderedManifestSha256: string;
    readonly payloadSha256: string;
    readonly confirmationExpiresAt: string;
  } => ({
    requestId: preview.requestId,
    strictRequestSha256: preview.prepareRequestSha256,
    renderedManifestSha256: preview.renderedManifestSha256,
    payloadSha256: preview.payloadSha256,
    confirmationExpiresAt: preview.confirmationExpiresAt,
  });
  followUpConfirmations = {
    prepare: async (workspaceId, request) =>
      toFollowUpChallenge(await mindsTaskApi.prepare(workspaceId, request)),
    findLive: (workspaceId, requestId) => {
      const live = mindsTaskApi.findLive(workspaceId, requestId);
      return live === null ? null : toFollowUpChallenge(live);
    },
    discard: (workspaceId, requestId) => mindsTaskApi.discard(workspaceId, requestId),
  };

  /** Everything eligible at a scope, nothing selected yet (the airlock's list). */
  const egressSelectionFor = (
    workspaceId: string,
    scopePath: string,
    evaluatedAt: string,
  ): ReturnType<typeof selectMindsEgressContext> => {
    const snapshot = store.readGroundedSnapshot(workspaceId);
    try {
      return selectMindsEgressContext({
        workspaceId,
        snapshot,
        requestedScopePath: scopePath,
        evaluatedAt,
        // Empty selections: everything eligible surfaces as a candidate
        // (with its full binding), nothing is selected yet.
        selectedExactBindings: [],
        selectedParentBindings: [],
      });
    } catch (error) {
      if (error instanceof MindsEgressSelectionError) {
        throw new HttpError(409, error.code);
      }
      throw error;
    }
  };

  /**
   * W3.3/W3.4: purely DERIVED creator task cards — active open-task
   * commitment memories + durable Minds task settlement state in, card
   * states (including the autonomous ready-flip) out. No new storage, no
   * writes, no Provider traffic; recomputation is idempotent and
   * restart-proof because both inputs are authority.
   */
  const creatorCards = (workspaceId: string): readonly CreatorCard[] => {
    const schemaCapabilities = store.status().schemaCapabilities;
    const tasks =
      schemaCapabilities.mindsTaskAuthority === 'available_schema_14'
        ? // E1.3.1: walk every page — a workspace beyond 100 durable tasks
          // must not lose its oldest settlements from the derivation.
          collectAllTaskProjections((before) =>
            store.listMindsTaskProjections(workspaceId, {
              view: 'all',
              limit: TASK_PROJECTION_PAGE_LIMIT,
              before,
            }),
          ).tasks.map((task) => {
              const privateInput = task.preparation.canonicalProviderRequest
                .privateInput as Record<string, unknown>;
              return {
                actionId: task.preparation.actionId,
                taskVariant: task.preparation.taskVariant,
                actionState: task.actionState,
                scopePath:
                  typeof privateInput['scopePath'] === 'string'
                    ? privateInput['scopePath']
                    : '',
                resultRef: task.resultRef,
              };
            })
        : [];
    // Phase G2 · INV-5: a task whose Outcome is blocked by a hard constraint
    // never opens its dependent lane.
    const blockedResultIds = new Set(
      continuity === null
        ? []
        : tasks
            .filter((task) => continuity.getOutcomeByAction(workspaceId, task.actionId)?.status === 'blocked')
            .map((task) => task.resultRef?.id ?? ''),
    );
    const usableTasks =
      continuity === null
        ? tasks
        : tasks.filter((task) => continuity.getOutcomeByAction(workspaceId, task.actionId)?.status !== 'blocked');
    return deriveCreatorCards({
      openTaskMemories: store
        .listMemories(workspaceId)
        .filter((memory) => memory.status === 'active'),
      tasks: usableTasks,
      simulations: store.listSimulationRecords(workspaceId).filter((record) => !blockedResultIds.has(record.simulationId)).map((record) => ({
        simulationId: record.simulationId,
        scopePath: record.scopePath,
        provider: record.provider,
        requestId: record.requestId,
        createdAt: record.createdAt,
      })),
    });
  };

  const followUpGraceMs = options.followUpGraceMs ?? DEFAULT_FOLLOWUP_GRACE_MS;
  const followUpPollMs = options.followUpPollMs ?? DEFAULT_FOLLOWUP_POLL_MS;
  for (const [name, value] of [
    ['followUpGraceMs', followUpGraceMs],
    ['followUpPollMs', followUpPollMs],
  ] as const) {
    if (!Number.isSafeInteger(value) || value < 0 || (name === 'followUpPollMs' && value < 1)) {
      throw new Error(`${name} must be a non-negative safe integer (poll ≥ 1 ms)`);
    }
  }
  const followUpsFor = (
    workspaceId: string,
    cards: readonly CreatorCard[],
    now: string,
  ): ReturnType<typeof deriveFollowUps> =>
    deriveFollowUps({
      workspaceId,
      cards,
      actions: store.listActionStates(workspaceId),
      receipts: store.listGateReceipts(workspaceId),
      now,
      graceMs: followUpGraceMs,
    });

  /**
   * What an autonomous prepare needs, read from CURRENT authority at fire
   * time: the open-task card, its settled dependency, the excerpt memory and
   * everything eligible to leave at this scope. Null when it is not due.
   */
  const resolveFollowUpContext = (
    workspaceId: string,
    scopePath: string,
    now: string,
  ): FollowUpContext | null => {
    const card =
      creatorCards(workspaceId).find((entry) => entry.scopePath === scopePath) ??
      null;
    if (card === null || card.advancedBy === null || card.state !== 'ready') {
      return null;
    }
    const selection = egressSelectionFor(workspaceId, scopePath, now);
    const projectScope = scopePath.replace(/\/tasks\/[^/]+$/u, '');
    const excerpt =
      store
        .listMemories(workspaceId)
        .find(
          (memory) =>
            memory.status === 'active' &&
            memory.subject === SOURCE_EXCERPT_MEMORY_SUBJECT &&
            (memory.scopePath === projectScope || memory.scopePath === scopePath),
        ) ?? null;
    const strip = (
      items: readonly {
        readonly memoryId: string;
        readonly version: number;
        readonly scopePath: string;
        readonly recordSha256: string;
        readonly utf8Bytes: number;
      }[],
    ): readonly FollowUpMemoryBinding[] =>
      items.map(({ memoryId, version, scopePath: bindingScope, recordSha256, utf8Bytes }) => ({
        memoryId,
        version,
        scopePath: bindingScope,
        recordSha256,
        utf8Bytes,
      }));
    return {
      scopePath,
      title: card.title,
      dependencyScopePath:
        card.dependsOnPlatform === null
          ? null
          : `${projectScope}/tasks/${card.dependsOnPlatform}`,
      dependencySimulationId: card.advancedBy.simulationId,
      dependencySettledAt: card.advancedBy.settledAt,
      excerpt: excerpt === null ? null : excerpt.canonicalClaim,
      exact: strip(selection.unselectedExactCandidates.items),
      parents: strip(selection.optionalParentCandidates.items),
    };
  };

  const mindsTaskRoutes = new MindsTaskRouteHandler({
    service: mindsTaskApi,
    store,
    operatorUserId: options.operatorUserId,
    listEgressCandidates: (workspaceId, scopePath) => {
      const snapshot = store.readGroundedSnapshot(workspaceId);
      const selection = egressSelectionFor(workspaceId, scopePath, nowIso());
      const byId = new Map(
        snapshot.memories.map((memory) => [memory.memoryId, memory] as const),
      );
      const decorate = (
        items: readonly { readonly memoryId: string }[],
      ): readonly unknown[] =>
        items.map((binding) => ({
          ...binding,
          subject: byId.get(binding.memoryId)?.subject ?? '',
          type: byId.get(binding.memoryId)?.type ?? '',
          canonicalClaim: byId.get(binding.memoryId)?.canonicalClaim ?? '',
        }));
      const governing = resolveConstraints({
        workspaceId,
        scopePath,
        now: nowIso(),
        records: snapshot.memories as unknown as readonly ResolvableRecord[],
        meta: continuity === null ? [] : continuity.listConstraintMeta(workspaceId),
      });
      return {
        protocol: 'continuum.minds-egress-candidates.v1',
        scopePath,
        authorityHead: selection.authorityHead,
        // Phase G2 · D2: which constraint-class candidates govern this lane
        // (Studio binds exactly these; suppressed ones are shown in Proof).
        governing: {
          applied: governing.applied.map((entry) => entry.memoryId),
          suppressed: governing.suppressed,
        },
        exact: decorate(selection.unselectedExactCandidates.items),
        exactTotalCount: selection.unselectedExactCandidates.totalCandidateCount,
        parents: decorate(selection.optionalParentCandidates.items),
        parentTotalCount:
          selection.optionalParentCandidates.totalCandidateCount,
      };
    },
  });

  // The API process owns the one durable Runner (design §11): single Store
  // lifecycle, single Broker trust boundary, no second key-holding process.
  const mindsTaskRunner =
    options.mindsTaskRunnerTransport !== undefined &&
    store.status().schemaCapabilities.mindsTaskAuthority ===
      'available_schema_14'
      ? (() => {
          const transport = options.mindsTaskRunnerTransport;
          const authority = mindsTaskRunnerAuthorityFromStore(store);
          return new MindsTaskRunner({
            authority,
            transport,
            recovery: new MindsTaskRecovery({
              authority,
              // Post-STARTED recovery hands out a structurally GET-only
              // port: the send-capable scoped client never reaches it.
              recoveryPortForInvocation: (context) => {
                const scoped = transport.forInvocation(context);
                return {
                  getMind: (mindId, signal) => scoped.getMind(mindId, signal),
                  getCognitionBalance: (mindId, signal) =>
                    scoped.getCognitionBalance(mindId, signal),
                  getHistory: (alias, historyOptions) =>
                    scoped.getHistory(alias, historyOptions),
                };
              },
            }),
          });
        })()
      : null;
  // ------------------------------------------------------------------
  // Phase G2 — continuity layer ports (Outcome → Proposal/Abstention →
  // Authorization-gated approval), all over authority projections.
  // ------------------------------------------------------------------
  let boundPort: number | null = null;
  const continuityLoopback = async (
    method: 'GET' | 'POST',
    workspaceId: string,
    rest: string,
    body?: unknown,
  ): Promise<{ readonly status: number; readonly payload: any }> => {
    if (boundPort === null) throw new Error('continuity loopback before listen');
    const base = `http://127.0.0.1:${String(boundPort)}`;
    const response = await fetch(`${base}/api/workspaces/${encodeURIComponent(workspaceId)}${rest}`, {
      method,
      headers: body === undefined ? {} : { 'content-type': 'application/json', origin: base },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, payload: await response.json().catch(() => ({})) };
  };
  const continuityMemories = (workspaceId: string): readonly ResolvableRecord[] =>
    store.listMemories(workspaceId) as unknown as readonly ResolvableRecord[];
  const continuityLanes = (workspaceId: string) =>
    creatorCards(workspaceId).map((card) => ({
      platform: card.platform,
      scopePath: card.scopePath,
      dependsOnPlatform: card.dependsOnPlatform,
      state: card.state,
      reliesOn: [card.memoryId],
    }));
  const continuitySettledTasks = (workspaceId: string) => {
    if (store.status().schemaCapabilities.mindsTaskAuthority !== 'available_schema_14') return [];
    const scopes = new Map(creatorCards(workspaceId).map((card) => [card.scopePath, card.platform] as const));
    return collectAllTaskProjections((before) =>
      store.listMindsTaskProjections(workspaceId, { view: 'all', limit: TASK_PROJECTION_PAGE_LIMIT, before }),
    ).tasks
      .filter((task) => task.actionState === 'settled_succeeded')
      .map((task) => {
        const privateInput = task.preparation.canonicalProviderRequest.privateInput as Record<string, unknown>;
        const scopePath = typeof privateInput['scopePath'] === 'string' ? privateInput['scopePath'] : '';
        const stored = store.getMindsTaskSimulationResultByActionId(workspaceId, task.preparation.actionId);
        const concepts = ((stored?.record as { result?: { concepts?: readonly Record<string, unknown>[] } } | undefined)?.result?.concepts ?? []);
        const conceptTexts = concepts.flatMap((concept, index) => [
          { where: `concept[${String(index)}].title`, text: String(concept['title'] ?? '') },
          { where: `concept[${String(index)}].description`, text: String(concept['description'] ?? '') },
        ]);
        const regenerated = concepts.some((concept) =>
          Array.isArray(concept['constraintWarnings']) && (concept['constraintWarnings'] as unknown[]).includes('regenerated:1'),
        ) ? 1 : 0;
        const occurredAt = (task.latestAudit as { occurredAt?: unknown } | null)?.occurredAt;
        return {
          actionId: task.preparation.actionId,
          requestId: task.preparation.requestId,
          scopePath,
          platform: scopes.get(scopePath) ?? scopePath.split('/').at(-1) ?? '',
          settledAt: typeof occurredAt === 'string' ? occurredAt : nowIso(),
          conceptTexts,
          regenerated,
        };
      });
  };
  const continuityPorts: ContinuityPorts | null = continuity === null ? null : {
    continuity,
    nowIso: () => nowIso(),
    graceMs: options.followUpGraceMs ?? DEFAULT_FOLLOWUP_GRACE_MS,
    settledTasks: continuitySettledTasks,
    memories: continuityMemories,
    lanes: continuityLanes,
    pendingConfirmations: () => mindsTaskApi.activeChallengeCount(),
    // Phase H invariant B: the resolver's applied set for a lane, cited by every proposal issued for it.
    governingFor: (workspaceId, scopePath) => resolveConstraints({
      workspaceId, scopePath, now: nowIso(), records: continuityMemories(workspaceId), meta: continuity.listConstraintMeta(workspaceId),
    }).applied.map((entry) => entry.memoryId),
  };
  const continuityAttention = (workspaceId: string) =>
    continuityPorts === null
      ? { count: 0, pendingConfirmations: 0, pendingProposals: 0, budget: 3 }
      : continuityAttentionItems(continuityPorts, workspaceId);
  const continuityRoutes = continuity === null ? null : new ContinuityRoutes({
    continuity,
    operatorUserId: options.operatorUserId,
    nowIso: () => nowIso(),
    loopback: continuityLoopback,
    memories: continuityMemories,
    resolveAt: (workspaceId, scopePath) => resolveConstraints({
      workspaceId, scopePath, now: nowIso(), records: continuityMemories(workspaceId), meta: continuity.listConstraintMeta(workspaceId),
    }),
    lanes: continuityLanes,
    projectScope: (workspaceId) => {
      const first = creatorCards(workspaceId)[0];
      return first === undefined ? null : first.scopePath.replace(/\/tasks\/[^/]+$/u, '');
    },
    attention: continuityAttention,
    refresh: () => wakeMindsTaskRunner(),
  });
  /** One continuity pass: outcomes (INV-5) → proposals/abstentions (INV-2) → executed/expired. */
  const runContinuityPass = (workspaceId: string): void => {
    if (continuityPorts === null) return;
    try {
      continuityEnsureOutcomes(continuityPorts, workspaceId);
      continuityProposePending(continuityPorts, workspaceId);
      const prepared = new Set(
        followUpsFor(workspaceId, creatorCards(workspaceId), nowIso())
          .filter((view) => view.status === 'prepared')
          .map((view) => view.scopePath),
      );
      settleExecutedProposals(continuityPorts, workspaceId, prepared);
      expireStaleProposals(continuityPorts, workspaceId, 24 * 3_600_000);
    } catch (error) {
      options.onRuntimeError?.(error instanceof Error ? error : new Error(String(error)));
    }
  };
  // The follow-up preparer fires for a lane when an Authorization object covers
  // it (AU2) or when the creator approved that lane's Proposal ("Yes, prepare
  // it" = the human's standing `action.request`, C3); a revoked authorization or
  // a declined proposal halts it.
  const continuityAuthorizes = (workspaceId: string, scopePath: string): boolean =>
    continuity === null ||
    continuity.listActiveAuthorizations(workspaceId, nowIso(), scopePath, 'prepare').length > 0 ||
    continuity.listProposals(workspaceId).some((proposal) => proposal.status === 'approved' && proposal.proposedAction.scopePath === scopePath);

  const wakeMindsTaskRunner = (): void => {
    // A settlement is what makes a follow-up due: whenever the Runner is
    // woken, the follow-up pass re-derives shortly after.
    queueMicrotask(() => {
      void runFollowUps();
    });
    if (mindsTaskRunner !== null) {
      mindsTaskRunner.wake();
      return;
    }
    options.wakeMindsTaskRunner?.();
  };
  const abortMindsTaskRecovery = (actionId: string): void => {
    if (mindsTaskRunner !== null) {
      mindsTaskRunner.abortRecovery(actionId);
      return;
    }
    options.abortMindsTaskRecovery?.(actionId);
  };

  // ---------------------------------------------------------------------
  // Follow-up preparer (R3 W4): a poll over the derived card projection
  // consulting the injected clock — not a scheduler. Runs at startup, after
  // every Runner wake, on a timer to the next due time, and at a short
  // interval only while a creator task is running or a follow-up is due.
  // ---------------------------------------------------------------------
  const followUpPrincipal = (workspaceId: string): PrincipalBinding => ({
    protocol: 'continuum.principal-binding.v1',
    principalId: CONTINUUM_FOLLOWUP_PREPARER_SERVICE_ID as PrincipalBinding['principalId'],
    kind: 'service',
    displayName: 'follow-up preparer',
    workspaceId: workspaceId as PrincipalBinding['workspaceId'],
    mindId: null,
    ruleId: null,
    ruleVersion: null,
  });
  const followUpScanScope = options.followUpScanScope ?? 'default_workspace';
  /** Workspaces the follow-up pass derives, in a stable order, default first. */
  const followUpWorkspaceIds = (): readonly string[] => {
    const ids: string[] = [];
    if (options.defaultWorkspaceId !== null) ids.push(options.defaultWorkspaceId);
    if (followUpScanScope === 'all_bound_workspaces') {
      for (const workspaceId of store.listBoundWorkspaceIds()) {
        if (!ids.includes(workspaceId)) ids.push(workspaceId);
      }
    }
    return ids;
  };
  let followUpTimer: NodeJS.Timeout | null = null;
  let followUpInFlight: Promise<void> | null = null;
  let followUpStopped = false;
  const scheduleFollowUps = (delayMs: number): void => {
    if (followUpStopped) return;
    if (followUpTimer !== null) clearTimeout(followUpTimer);
    followUpTimer = setTimeout(
      () => {
        followUpTimer = null;
        void runFollowUps();
      },
      Math.min(Math.max(delayMs, 0), MAX_FOLLOWUP_TIMER_MS),
    );
    followUpTimer.unref();
  };
  const runFollowUps = (): Promise<void> => {
    if (followUpStopped) return Promise.resolve();
    if (followUpInFlight !== null) return followUpInFlight;
    followUpInFlight = (async () => {
      try {
        // E1.3.2: the scan scope is a feature flag; the default derives the
        // default workspace only, exactly as before.
        const workspaceIds = followUpWorkspaceIds();
        let active = false;
        let next: string | null = null;
        for (const workspaceId of workspaceIds) {
          if (!store.workspaceHasAuthority(workspaceId)) continue;
          // Phase G2: outcomes/proposals first, then the preparer fires only
          // for lanes an active Authorization object covers (AU2 revoke halts).
          runContinuityPass(workspaceId);
          const result = await runFollowUpPass({
            workspaceId,
            store,
            gate,
            principal: followUpPrincipal(workspaceId),
            clock: nowIso,
            graceMs: followUpGraceMs,
            cards: () => creatorCards(workspaceId).filter((card) => continuityAuthorizes(workspaceId, card.scopePath)),
          });
          const workspaceNext = nextFollowUpDueAt(result.views);
          if (workspaceNext !== null && (next === null || workspaceNext < next)) {
            next = workspaceNext;
          }
          active ||=
            result.views.some((view) => view.status === 'due' || view.status === 'preparing') ||
            creatorCards(workspaceId).some((card) => card.state === 'running');
        }
        if (active) scheduleFollowUps(followUpPollMs);
        else if (next !== null) {
          scheduleFollowUps(Date.parse(next) - Date.parse(nowIso()));
        }
      } catch (error) {
        options.onRuntimeError?.(error instanceof Error ? error : new Error(String(error)));
        scheduleFollowUps(followUpPollMs * 5);
      } finally {
        followUpInFlight = null;
      }
    })();
    return followUpInFlight;
  };

  const mindSeatPrincipal = (workspaceId: string): PrincipalBinding => {
    if (options.mindId === null) {
      // A nil-shaped placeholder would validate and then sit forever inside
      // append-only simulation_records and gate_receipts as a Mind identity
      // that does not exist. Refuse the route instead of fabricating one.
      // The stable code lets the web render the first-run recovery path
      // (a free read-only directory listing yields the UUID) instead of a
      // dead-end prose message.
      throw new HttpError(503, 'mind_seat_unbound');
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

  const nowIso: () => string =
    options.now ?? ((): string => new Date().toISOString());
  const processStartedAt = new Date().toISOString();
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
    for (const map of [
      preparedColophon,
      preparedColophonSeals,
      capsulePreviews,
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

  /**
   * A conflict cannot be honestly adjudicated from two bare memory IDs. This
   * read model keeps both claims, their original SourceEvents and the exact
   * quote/offset bindings together. It is a projection only; authority still
   * moves exclusively through ProposalGate.compileResolution.
   */
  const evidenceForConflictMemory = (
    memory: MemoryRecord,
  ): Readonly<Record<string, unknown>> => {
    const proposalSource = store.getProposalSourceEvent(memory.memoryId);
    if (
      proposalSource === null ||
      proposalSource.workspaceId !== memory.workspaceId
    ) {
      throw new Error(
        `conflict memory ${memory.memoryId} has no same-workspace proposal source`,
      );
    }
    const evidenceBindings = store.getEvidenceBindings(memory.memoryId);
    if (evidenceBindings.length === 0) {
      throw new Error(`conflict memory ${memory.memoryId} has no evidence`);
    }
    const evidenceSources = [
      ...new Map(
        evidenceBindings.map((binding) => {
          const source = store.getSource(binding.sourceEventId);
          if (source === null || source.workspaceId !== memory.workspaceId) {
            throw new Error(
              `conflict evidence ${binding.sourceEventId} is absent or crosses Workspace`,
            );
          }
          return [source.sourceEventId, source] as const;
        }),
      ).values(),
    ];
    return Object.freeze({
      memory,
      proposalSource,
      evidenceBindings,
      evidenceSources,
    });
  };

  const conflictReviewCase = (
    workspaceId: string,
    proposedMemoryId: string,
  ): Readonly<Record<string, unknown>> | null => {
    const proposedMemory = store.getMemory(proposedMemoryId);
    if (
      proposedMemory === null ||
      proposedMemory.workspaceId !== workspaceId
    ) {
      return null;
    }
    const conflictHistory = store.listConflictsForProposedMemory(
      proposedMemoryId,
      null,
    );
    if (
      conflictHistory.length === 0 ||
      conflictHistory.some((conflict) => conflict.workspaceId !== workspaceId)
    ) {
      return null;
    }
    // The Gate resolves the complete *currently unresolved* set. Keep that
    // exact set in `conflicts` so the review UI and its confirmation hash
    // cannot drift if this memory also has older resolved history.
    const unresolvedConflicts = conflictHistory.filter(
      (conflict) => conflict.status === 'unresolved',
    );
    const conflicts =
      unresolvedConflicts.length > 0 ? unresolvedConflicts : conflictHistory;
    const existing = conflicts.map((conflict) => {
      const memory = store.getMemory(conflict.existingMemoryId);
      if (memory === null || memory.workspaceId !== workspaceId) {
        throw new Error(
          `conflict ${conflict.conflictId} names an absent or cross-workspace existing memory`,
        );
      }
      return Object.freeze({
        conflict,
        evidence: evidenceForConflictMemory(memory),
      });
    });
    const availableActions =
      unresolvedConflicts.length > 0 && proposedMemory.status === 'conflicted'
        ? CONFLICT_RESOLUTION_ACTIONS.filter(
            (action) =>
              action !== 'SPLIT_SCOPE' || unresolvedConflicts.length === 1,
          )
        : [];
    return Object.freeze({
      protocol: 'continuum.conflict-review-case.v1',
      workspaceId,
      proposed: evidenceForConflictMemory(proposedMemory),
      existing,
      conflicts,
      conflictHistory,
      availableActions,
    });
  };

  const actionOperationFields = (
    state: Parameters<typeof actionExecutionPresentation>[0],
  ): Readonly<Record<string, unknown>> => {
    const adapter = actionAdapterRegistry.find(state.capabilityId);
    const canExecute =
      adapter !== null &&
      (state.state === 'authorized' || state.state === 'settled_failed');
    const canCancel = state.state === 'authorized';
    const canReconcile =
      adapter !== null &&
      (state.state === 'completion_unknown' ||
        state.state === 'started' ||
        state.state === 'compensation_started');
    const canCompensate =
      state.state === 'settled_succeeded' &&
      adapter?.compensate !== undefined;
    const availableOperations = [
      ...(canExecute ? (['execute'] as const) : []),
      ...(canCancel ? (['cancel'] as const) : []),
      ...(canReconcile ? (['reconcile'] as const) : []),
      ...(canCompensate ? (['compensate'] as const) : []),
    ];
    const rendered = (
      operation: 'execute' | 'reconcile' | 'compensate' | 'cancel',
    ) => {
      const presentation = actionExecutionPresentation(state, operation);
      return {
        [`${operation}ContextSha256`]: sha256CanonicalJson(presentation),
        [`${operation}Presentation`]: presentation,
      };
    };
    return Object.freeze({
      availableOperations,
      ...(canExecute ? rendered('execute') : {}),
      ...(canCancel ? rendered('cancel') : {}),
      ...(canReconcile ? rendered('reconcile') : {}),
      ...(canCompensate ? rendered('compensate') : {}),
    });
  };

  const assertReviewOperationIsCurrent = (
    memory: MemoryRecord,
    action: 'APPROVE' | 'REJECT' | 'RETRACT',
  ): void => {
    const requiredStatus = action === 'RETRACT' ? 'active' : 'pending_review';
    if (memory.status !== requiredStatus) {
      // In particular, a conflicted candidate must travel through the
      // evidence-backed conflict Gate. Publishing a generic review hash for
      // it would offer the owner a confirmation that can only fail later.
      throw new HttpError(409, 'state_conflict');
    }
  };

  const handle = async (
    method: string,
    pathname: string,
    searchParams: URLSearchParams,
    body: () => Promise<unknown>,
  ): Promise<{
    status: number;
    payload: unknown;
    wakeRunnerAfterResponse?: boolean;
    abortRecoveryForActionId?: string | null;
  } | null> => {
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
    if (method === 'GET' && pathname === '/api/health') {
      // E1.3.3 (Phase E): a four-field liveness/readiness view for operators
      // and supervisors. No paths, no identifiers, no balances; reading it
      // never wakes the Runner or the follow-up pass.
      const storeStatus = store.status();
      const ready =
        storeStatus.mode !== 'CLOSED' &&
        storeStatus.authorityIntegrity === 'verified' &&
        storeStatus.issues.length === 0;
      const engine =
        mindsTaskRunner === null
          ? 'none'
          : (options.studioMode ?? 'demo') === 'live'
            ? 'live_minds'
            : 'deterministic_stub';
      const workspaceId = options.defaultWorkspaceId;
      const TERMINAL = new Set(['settled_succeeded', 'settled_failed', 'compensated']);
      let lastSettlementAt: string | null = null;
      if (
        workspaceId !== null &&
        storeStatus.schemaCapabilities.mindsTaskAuthority === 'available_schema_14' &&
        store.workspaceHasAuthority(workspaceId)
      ) {
        for (const task of collectAllTaskProjections((before) =>
          store.listMindsTaskProjections(workspaceId, {
            view: 'all',
            limit: TASK_PROJECTION_PAGE_LIMIT,
            before,
          }),
        ).tasks) {
          if (!TERMINAL.has(task.actionState)) continue;
          const occurredAt = task.latestAudit?.['occurredAt'];
          const at = typeof occurredAt === 'string' ? occurredAt : null;
          if (at !== null && (lastSettlementAt === null || at > lastSettlementAt)) {
            lastSettlementAt = at;
          }
        }
      }
      return {
        status: 200,
        payload: {
          ready,
          engine,
          pendingConfirms: mindsTaskApi.activeChallengeCount(),
          lastSettlementAt,
          // Phase G2 · E1
          state: ready ? 'ok' : 'degraded',
          queues: {
            pendingConfirms: mindsTaskApi.activeChallengeCount(),
            pendingProposals: workspaceId === null || continuity === null
              ? 0
              : continuity.listProposals(workspaceId).filter((p) => p.status === 'pending' || p.status === 'approved').length,
          },
          lastRestartAt: processStartedAt,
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
      const studioMode = options.studioMode ?? 'demo';
      const liveMindBinding =
        options.defaultWorkspaceId !== null && options.mindId !== null
          ? store.getActiveMindsPrincipalBinding(
              options.defaultWorkspaceId,
              options.mindId,
            )
          : null;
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
          identity: options.identity ?? null,
          studioMode,
          followUpScanScope,
          workspaceLabel: options.workspaceLabel ?? null,
          continuity: continuity !== null,
          studioPreflight: {
            mindsConnection:
              studioMode === 'demo' || mindsTaskRunner !== null,
            mindBinding: studioMode === 'demo' || liveMindBinding !== null,
            // No health probe is performed here: live mode stays fail-closed
            // until a separately verified Broker health signal is available.
            brokerHealth: studioMode === 'demo',
            paidAttemptCap: Number.isSafeInteger(
              mindsTaskSafetyPolicy.maxAttemptedSendsPerWindow,
            ),
            paidAttemptCapValue:
              mindsTaskSafetyPolicy.maxAttemptedSendsPerWindow,
            mode: true,
          },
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
          liveCallsFromApi:
            'confirmed durable Minds tasks only; every legacy synchronous Cognition-spending entry point is closed',
          trustLens: {
            publicBazaar: 'available',
            mindsExplanation: 'paid_path_moved',
            liveCallsFromApi: 'none outside confirmed durable Minds tasks',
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

    if (continuityRoutes !== null && rest.startsWith('/continuity')) {
      if (method === 'GET') {
        runContinuityPass(workspaceId);
        wakeMindsTaskRunner();
      }
      try {
        const continuityResult = await continuityRoutes.handle(method, workspaceId, rest, body);
        if (continuityResult !== null) return continuityResult;
      } catch (error) {
        if (error instanceof ContinuityRefusal) throw new HttpError(error.status, error.code);
        throw error;
      }
    }

    const mindsTaskResult = await mindsTaskRoutes.handle(
      method,
      workspaceId,
      rest,
      searchParams,
      body,
    );
    if (mindsTaskResult !== null) {
      // Phase G2 · INV-5: a blocked Outcome replaces the draft with a designed
      // refusal — the reason names the constraint; the draft never renders.
      const resultMatch = /^\/minds-tasks\/([^/]+)\/result$/u.exec(rest);
      if (continuity !== null && method === 'GET' && resultMatch !== null && mindsTaskResult.status === 200) {
        const outcome = continuity.getOutcomeByAction(workspaceId, decodePathSegment(resultMatch[1] ?? ''));
        if (outcome !== null && outcome.status === 'blocked') {
          return { status: 200, payload: { blocked: true, reason: outcome.reason, outcome, result: null } };
        }
      }
      return mindsTaskResult;
    }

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
      const conflictCaseMatch = /^\/conflicts\/([^/]+)$/u.exec(rest);
      if (conflictCaseMatch !== null) {
        const memoryId = MemoryIdSchema.parse(
          decodePathSegment(conflictCaseMatch[1] ?? ''),
        );
        const conflictCase = conflictReviewCase(workspaceId, memoryId);
        if (conflictCase === null) {
          throw new HttpError(404, 'conflict case not found');
        }
        return { status: 200, payload: { conflictCase } };
      }
      switch (rest) {
        case '/creator-cards': {
          // Phase G2: reads drive the (idempotent, append-only) continuity pass
          // too, so Today never shows a settlement without its Outcome and
          // Proposal/Abstention.
          runContinuityPass(workspaceId);
          const cards = creatorCards(workspaceId);
          const now = nowIso();
          const followUps = followUpsFor(workspaceId, cards, now);
          return {
            status: 200,
            payload: {
              cards: cards.map((card) => ({
                ...card,
                followUp:
                  followUps.find((entry) => entry.scopePath === card.scopePath) ??
                  null,
              })),
              derivedView: true,
              storageWrites: 0,
              followUpGraceMs,
              now,
            },
          };
        }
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
                  ...(memory.status === 'pending_review'
                    ? {
                        reviewContextSha256: {
                          APPROVE: reviewPresentationSha256(
                            memory,
                            'APPROVE',
                            null,
                          ),
                          REJECT: reviewPresentationSha256(
                            memory,
                            'REJECT',
                            null,
                          ),
                        },
                        reviewPresentation: {
                          APPROVE: reviewPresentation(memory, 'APPROVE', null),
                          REJECT: reviewPresentation(memory, 'REJECT', null),
                        },
                      }
                    : {}),
                })),
            },
          };
        case '/conflicts': {
          const conflicts = store.listConflicts(workspaceId);
          const proposedMemoryIds = [
            ...new Set(
              conflicts
                .filter((conflict) => conflict.status === 'unresolved')
                .map((conflict) => conflict.proposedMemoryId),
            ),
          ].sort();
          return {
            status: 200,
            payload: {
              conflicts,
              cases: proposedMemoryIds.map((memoryId) => {
                const conflictCase = conflictReviewCase(workspaceId, memoryId);
                if (conflictCase === null) {
                  throw new Error(
                    `unresolved conflict set for ${memoryId} has no review case`,
                  );
                }
                return conflictCase;
              }),
            },
          };
        }
        case '/simulations':
          return {
            status: 200,
            payload: { simulations: store.listSimulationRecords(workspaceId) },
          };
        case '/receipts':
          return { status: 200, payload: { receipts: store.listGateReceipts(workspaceId) } };
        case '/trust-lens/explanations': {
          // v2 rows store only a bounded disclosure; the personal layer
          // (question, statement, memory selection) lives in the bound
          // Preparation journal, tied by receipt.contextSha256 ==
          // payloadSha256. Join it read-only by requestId so a saved
          // explanation can show what personally grounded it. A missing
          // preparation degrades to the undecorated row, never to an error.
          const explanations = store
            .listPersonalTrustLensExplanations(workspaceId)
            .map((entry) => {
              const record = (
                entry as {
                  readonly record?: {
                    readonly protocol?: unknown;
                    readonly receipt?: { readonly requestId?: unknown };
                  };
                }
              ).record;
              if (
                record?.protocol !== 'continuum.personal-trust-lens-record.v2'
              ) {
                return entry;
              }
              const requestId = record.receipt?.requestId;
              if (typeof requestId !== 'string') return entry;
              let confirmed: ReturnType<
                typeof findConfirmedMindsTaskByRequest
              > = null;
              try {
                confirmed = findConfirmedMindsTaskByRequest(
                  workspaceId,
                  requestId,
                );
              } catch {
                confirmed = null;
              }
              if (confirmed === null) return entry;
              const privateInput = confirmed.preparation
                .canonicalProviderRequest.privateInput as {
                readonly personalContext?: readonly {
                  readonly kind: string;
                  readonly text?: string;
                }[];
              };
              const personalContext = privateInput.personalContext ?? [];
              return {
                ...(entry as unknown as Record<string, unknown>),
                personalLayer: {
                  question:
                    personalContext.find((item) => item.kind === 'question')
                      ?.text ?? null,
                  temporaryContext:
                    personalContext.find(
                      (item) => item.kind === 'temporary_context',
                    )?.text ?? null,
                  personalMemoryCount:
                    confirmed.preparation.canonicalProviderRequest
                      .allowedMemoryIds.length,
                },
              };
            });
          return { status: 200, payload: { explanations } };
        }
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
                // Publish only operations the current state machine and
                // installed adapter can actually admit. A hash for an
                // impossible operation is a broken promise to the owner.
                ...actionOperationFields(state),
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
        // Zero-authority local preview only. It deliberately mints no
        // confirmation token: the paid explanation is confirmed exclusively
        // through the durable Minds task Prepare/Confirm flow.
        const parsed = TrustLensPrepareBodySchema.parse(await body());
        const summary = getBazaarSummary(parsed.kind, parsed.candidateId);
        const prepared = await trustLens.prepare(
          { ...parsed, workspaceId },
          summary,
        );
        return {
          status: 200,
          payload: {
            ...prepared,
            mindsExplanation: 'paid_path_moved',
            paidPreparePath: `/api/workspaces/${encodeURIComponent(workspaceId)}/minds-tasks/prepare`,
            paidConfirmPath: `/api/workspaces/${encodeURIComponent(workspaceId)}/minds-tasks/confirm`,
          },
        };
      }
      case rest === '/trust-lens/explain': {
        // The old synchronous path waited on a non-idempotent Provider POST
        // inside this request. It is permanently incapable of satisfying the
        // durable STARTED-before-POST and GET-only recovery contract.
        return {
          status: 410,
          payload: {
            error: 'paid_path_moved',
            preparePath: `/api/workspaces/${encodeURIComponent(workspaceId)}/minds-tasks/prepare`,
            confirmPath: `/api/workspaces/${encodeURIComponent(workspaceId)}/minds-tasks/confirm`,
          },
        };
      }
      case rest === '/attention/sweep': {
        const sweep = desk.sweep(workspaceId, nowIso());
        return { status: 200, payload: { sweep } };
      }
      case rest === '/conflicts/presentation': {
        const parsed = ConflictResolutionDraftBodySchema.parse(await body());
        const rendered = store.getMemory(parsed.memoryId);
        if (rendered === null || rendered.workspaceId !== workspaceId) {
          throw new HttpError(404, 'conflicted memory not found');
        }
        if (
          rendered.status !== 'conflicted' ||
          store.listConflictsForProposedMemory(
            parsed.memoryId,
            'unresolved',
          ).length === 0
        ) {
          throw new HttpError(409, 'conflict set is no longer unresolved');
        }
        if (rendered.version !== parsed.expectedVersion) {
          throw new HttpError(409, 'conflict resolution version is stale');
        }
        const at = nowIso();
        const compiled = gate.compileResolution({
          requestId: freshRequestId() as `req_${string}`,
          workspaceId,
          memoryId: parsed.memoryId,
          expectedVersion: parsed.expectedVersion,
          action: parsed.action,
          principal: humanPrincipal(workspaceId),
          at,
          rationale: parsed.rationale,
          ...(parsed.correction === undefined
            ? {}
            : { correction: parsed.correction }),
        });
        const presentation = compiled.confirmationPresentation;
        if (presentation === null) {
          throw new HttpError(
            500,
            'conflict resolution has no confirmation presentation',
          );
        }
        return {
          status: 200,
          payload: {
            presentation,
            renderedContextSha256: sha256CanonicalJson(presentation),
          },
        };
      }
      case rest === '/conflicts/resolve': {
        const parsed = ConflictResolutionBodySchema.parse(await body());
        const rendered = store.getMemory(parsed.memoryId);
        if (rendered === null || rendered.workspaceId !== workspaceId) {
          throw new HttpError(404, 'conflicted memory not found');
        }
        if (
          rendered.status !== 'conflicted' ||
          store.listConflictsForProposedMemory(
            parsed.memoryId,
            'unresolved',
          ).length === 0
        ) {
          throw new HttpError(409, 'conflict set is no longer unresolved');
        }
        if (rendered.version !== parsed.expectedVersion) {
          throw new HttpError(409, 'conflict resolution version is stale');
        }
        const at = nowIso();
        const compiled = gate.compileResolution({
          requestId: freshRequestId() as `req_${string}`,
          workspaceId,
          memoryId: parsed.memoryId,
          expectedVersion: parsed.expectedVersion,
          action: parsed.action,
          principal: humanPrincipal(workspaceId),
          at,
          rationale: parsed.rationale,
          ...(parsed.correction === undefined
            ? {}
            : { correction: parsed.correction }),
        });
        const presentation = compiled.confirmationPresentation;
        if (presentation === null) {
          throw new HttpError(
            500,
            'conflict resolution has no confirmation presentation',
          );
        }
        const confirmedHash = requireConfirmedPresentation(
          parsed.renderedContextSha256,
          presentation,
          'conflict resolution',
        );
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
            evidenceTaint: decision.evidenceTaint,
            receipt: execution.receipt,
            result: execution.result,
            conflictCase: conflictReviewCase(workspaceId, parsed.memoryId),
          },
        };
      }
      case rest === '/review/presentation': {
        const parsed = ReviewPresentationBodySchema.parse(await body());
        const rendered = store.getMemory(parsed.memoryId);
        if (rendered === null || rendered.workspaceId !== workspaceId) {
          throw new HttpError(404, 'memory not found');
        }
        assertReviewOperationIsCurrent(rendered, parsed.action);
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
        assertReviewOperationIsCurrent(rendered, parsed.action);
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
        if (
          (state.state !== 'authorized' && state.state !== 'settled_failed') ||
          actionAdapterRegistry.find(state.capabilityId) === null
        ) {
          throw new HttpError(409, 'state_conflict');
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
        if (state.state !== 'authorized') {
          throw new HttpError(409, 'state_conflict');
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
        if (
          rest === '/actions/reconcile' &&
          (state.state !== 'completion_unknown' &&
            state.state !== 'started' &&
            state.state !== 'compensation_started')
        ) {
          // The action exists and the presentation can be current, but a
          // terminal/settled state is not an internal server failure. Mirror
          // the Controller's unresolved-state invariant as a stable HTTP
          // conflict before compiling anything or appending authority.
          throw new HttpError(409, 'state_conflict');
        }
        const adapter = actionAdapterRegistry.find(state.capabilityId);
        if (
          (rest === '/actions/reconcile' && adapter === null) ||
          (rest === '/actions/compensate' &&
            (state.state !== 'settled_succeeded' ||
              adapter?.compensate === undefined))
        ) {
          throw new HttpError(409, 'state_conflict');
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
  const studioAssets = loadStudioAssets(options.studioRootPath);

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
      // MD-1 option (b), ruled 2026-08-27: `/` serves Studio; the Console stays
      // reachable at `/index.html` ("Advanced → Console" in Studio's Help).
      // Studio is a same-origin native-module app rooted at `/studio/`, so `/`
      // is a redirect to it rather than a second copy of its markup.
      if (
        studioAssets.size > 0 &&
        request.method === 'GET' &&
        url.pathname === '/'
      ) {
        response.writeHead(302, {
          ...BASE_RESPONSE_HEADERS,
          location: '/studio/#today',
          'content-type': 'text/plain; charset=utf-8',
        });
        response.end('Studio: /studio/#today · Console (Advanced): /index.html');
        return;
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
      const studioAsset = studioAssets.get(url.pathname);
      if (
        studioAsset !== undefined &&
        (request.method === 'GET' || request.method === 'HEAD')
      ) {
        response.writeHead(200, {
          ...BASE_RESPONSE_HEADERS,
          'content-type': studioAsset.contentType,
          'content-length': String(studioAsset.body.byteLength),
          ...(studioAsset.html
            ? {
                'content-security-policy': STUDIO_CONTENT_SECURITY_POLICY,
                'x-frame-options': 'DENY',
              }
            : {}),
        });
        response.end(request.method === 'HEAD' ? undefined : studioAsset.body);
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
      if (result.wakeRunnerAfterResponse === true) {
        response.once('finish', () => {
          queueMicrotask(() => wakeMindsTaskRunner());
        });
      }
      // Not deferred to 'finish' like the wake: the durable pause is already
      // committed and the point of the abort is that the check in flight
      // stops now. The Runner refuses it during the one paid POST, so what
      // this reaches is a GET-only recovery cycle.
      if (
        typeof result.abortRecoveryForActionId === 'string' &&
        result.abortRecoveryForActionId.length > 0
      ) {
        abortMindsTaskRecovery(result.abortRecoveryForActionId);
      }
      send(result.status, result.payload);
    } catch (error) {
      if (error instanceof HttpError) {
        send(error.status, { error: error.message });
        return;
      }
      if (error instanceof MindsTaskApiError) {
        send(error.status, { error: error.code });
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
          boundPort = (server.address() as AddressInfo).port;
          // Startup scan: recover durable started/unknown tasks and pick up
          // authorized-but-undispatched work from a previous process life.
          mindsTaskRunner?.start();
          void runFollowUps();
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
        // Shutdown order (design §11): stop accepting first, stop the Runner
        // claiming/dispatching and drain its in-flight recovery, and release
        // the Store only after both have finished. Authorized but
        // not-yet-STARTED tasks stay authorized for the next startup scan.
        //
        // Stopping the Runner used to happen INSIDE the HTTP close callback,
        // i.e. after the drain, which left it free to claim a task and begin
        // a brand-new paid dispatch for the whole drain window. Doing it
        // strictly before the drain instead would delay closing the listener
        // for as long as an in-flight Broker read takes. Both must therefore
        // start at once, and the Store waits for both.
        mindsTaskApi.clear();
        challengeJournal?.close();
        continuity?.close();
        let closeError: Error | undefined;
        const httpDrained = new Promise<void>((drained) => {
          server.close((error) => {
            closeError = error ?? undefined;
            drained();
          });
          // Idle keep-alive sockets from the operator's browser must not hold
          // the close callback (and therefore the Store) open indefinitely.
          server.closeIdleConnections();
        });
        void (async () => {
          // allSettled, never await-then-close: a rejected stop must not be
          // able to strand this promise unsettled with the Store still open.
          followUpStopped = true;
          if (followUpTimer !== null) {
            clearTimeout(followUpTimer);
            followUpTimer = null;
          }
          const outcomes = await Promise.allSettled([
            httpDrained,
            mindsTaskRunner?.stop() ?? Promise.resolve(),
            followUpInFlight ?? Promise.resolve(),
          ]);
          let storeError: unknown;
          try {
            store.close();
          } catch (error) {
            // A checkpoint or close failure must be reported, not thrown out
            // of this detached task after the promise has already settled.
            storeError = error;
          }
          const rejected = outcomes.find(
            (outcome) => outcome.status === 'rejected',
          ) as PromiseRejectedResult | undefined;
          const failure = closeError ?? storeError ?? rejected?.reason;
          if (failure === undefined) resolve();
          else reject(failure instanceof Error ? failure : new Error(String(failure)));
        })().catch(reject);
      }),
  };
};
