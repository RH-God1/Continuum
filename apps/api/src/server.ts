import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';

import {
  AgencyRecordSchema,
  CanonicalTimestampSchema,
  ImpactNodeSchema,
  MemoryScopePathSchema,
  MemoryTypeSchema,
  Sha256DigestSchema,
  WorkspaceIdSchema,
  type MemoryRecord,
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
  createContinuityBriefExporter,
  deriveCapabilityRiskLevel,
  ProposalGate,
  StubContinuationProvider,
  STUB_PRINCIPAL_SERVICE_ID,
} from '@continuum/controller';
import { sha256CanonicalJson } from '@continuum/memory-kernel';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';
import { z } from 'zod';

const CONTROLLER_SERVICE_ID = 'svc_00000000-0000-4000-8000-000000000101';
const MAX_BODY_BYTES = 1_048_576;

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

type ReviewAction = 'APPROVE' | 'REJECT';

/** Exact fields rendered by apps/web, plus the action printed on its button. */
const reviewPresentation = (
  memory: MemoryRecord,
  action: ReviewAction,
): Readonly<Record<string, unknown>> =>
  Object.freeze({
    protocol: 'continuum.review-presentation.v1',
    memoryId: memory.memoryId,
    version: memory.version,
    status: memory.status,
    type: memory.type,
    subject: memory.subject,
    canonicalClaim: memory.canonicalClaim,
    scopePath: memory.scopePath,
    action,
  });

const reviewPresentationSha256 = (
  memory: MemoryRecord,
  action: ReviewAction,
) => sha256CanonicalJson(reviewPresentation(memory, action));

const ReviewBodySchema = z
  .object({
    memoryId: z.string(),
    expectedVersion: z.number().int().positive(),
    action: z.enum(['APPROVE', 'REJECT']),
    rationale: z.string().min(1).max(8_000).nullable().default(null),
    renderedContextSha256: Sha256DigestSchema,
  })
  .strict();

const AttentionActionBodySchema = z
  .object({
    action: z.enum(['dismissed', 'snoozed', 'acted']),
    snoozedUntil: CanonicalTimestampSchema.nullable().default(null),
  })
  .strict();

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
const agencyDeclarationPresentation = (
  record: unknown,
  kind: 'declared' | 'updated',
): Readonly<Record<string, unknown>> =>
  Object.freeze({
    protocol: 'continuum.agency-declaration-presentation.v1',
    kind,
    record,
  });

const actionRequestPresentation = (
  capabilityId: string,
  params: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> =>
  Object.freeze({
    protocol: 'continuum.action-request-presentation.v1',
    capabilityId,
    params,
  });

const actionExecutionPresentation = (state: {
  readonly actionId: string;
  readonly capabilityId: string;
  readonly effectKey: string;
  readonly state: string;
  readonly attemptNumber: number;
}): Readonly<Record<string, unknown>> =>
  Object.freeze({
    protocol: 'continuum.action-execution-presentation.v1',
    actionId: state.actionId,
    capabilityId: state.capabilityId,
    effectKey: state.effectKey,
    state: state.state,
    attemptNumber: state.attemptNumber,
  });

const simulationPromotionPresentation = (
  simulation: unknown,
  conceptIndex: number,
): Readonly<Record<string, unknown>> =>
  Object.freeze({
    protocol: 'continuum.simulation-promotion-presentation.v1',
    simulation,
    conceptIndex,
  });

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
  })
  .strict();

const AgencyPresentationBodySchema = z
  .object({
    record: AgencyRecordSchema,
    kind: z.enum(['declared', 'updated']).default('declared'),
  })
  .strict();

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

const noteCapturePresentation = (
  note: z.infer<typeof NoteBodySchema>,
): Readonly<Record<string, unknown>> => ({
  kind: 'note.capture',
  claim: note.claim,
  subject: note.subject,
  type: note.type,
  scopePath: note.scopePath,
  note: note.note,
});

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
  /** Where verified exports land; defaults to `exports/` beside the database. */
  readonly exportRoot?: string;
  readonly allowInMemory?: boolean;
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
 * and live Minds calls are deliberately unreachable from here: the only
 * spending entry points stay behind the CLI consent flags.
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
  const controller = new CaptureToMemoryController({
    store,
    extractor: {
      async extract(): Promise<never> {
        throw new Error('the API surface never extracts');
      },
    },
    controllerServiceId: CONTROLLER_SERVICE_ID,
  });
  const exportRoot =
    options.exportRoot ?? join(dirname(options.databasePath), 'exports');
  const gate = new ProposalGate({
    store,
    controller,
    adapters: new ActionAdapterRegistry([
      createContinuityBriefExporter(exportRoot),
    ]),
  });
  const desk = new AttentionDeskController({ store, gate });
  const agencyDesk = new AgencyDeskController({ store, gate });
  const continueWork = new ContinueWorkController({
    store,
    gate,
    provider: new StubContinuationProvider(),
  });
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
    body: () => Promise<unknown>,
  ): Promise<{ status: number; payload: unknown } | null> => {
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
          store: { ...storeStatus, issueCount: issues.length },
          defaultWorkspaceId: options.defaultWorkspaceId,
          // The desk needs the declaring identity to build a record; it is
          // a non-secret local operator id, and every write still travels
          // the gate with a server-rendered confirmation.
          operatorUserId: options.operatorUserId,
          pushBudget: ATTENTION_PUSH_BUDGET,
          liveCallsFromApi: 'never; Cognition-spending entry points are CLI-only with explicit consent flags',
        },
      };
    }
    const workspaceMatch = /^\/api\/workspaces\/([^/]+)(\/.*)?$/u.exec(
      pathname,
    );
    if (workspaceMatch === null) return null;
    const workspaceId = WorkspaceIdSchema.parse(
      decodeURIComponent(workspaceMatch[1] ?? ''),
    );
    const rest = workspaceMatch[2] ?? '';

    if (method === 'GET') {
      switch (rest) {
        case '/memories':
          return {
            status: 200,
            payload: {
              memories: store.listMemories(workspaceId).map(withEvidence),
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
                    APPROVE: reviewPresentationSha256(memory, 'APPROVE'),
                    REJECT: reviewPresentationSha256(memory, 'REJECT'),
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
                  actionExecutionPresentation(state),
                ),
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
      case rest === '/attention/sweep': {
        const sweep = desk.sweep(workspaceId, nowIso());
        return { status: 200, payload: { sweep } };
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
      case /^\/attention\/atc_[0-9a-f-]+$/u.test(rest): {
        const cardId = rest.slice('/attention/'.length);
        const parsed = AttentionActionBodySchema.parse(await body());
        const item = store.getAttentionItem(cardId);
        if (item === null) throw new HttpError(404, 'card not found');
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
            renderedContextSha256: sha256CanonicalJson(item.card),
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
            renderedContextSha256: sha256CanonicalJson(
              agencyDeclarationPresentation(parsed.record, parsed.kind),
            ),
            record: parsed.record,
            kind: parsed.kind,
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
            renderedContextSha256: sha256CanonicalJson(
              actionRequestPresentation(parsed.capabilityId, parsed.params),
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
          agencyDeclarationPresentation(parsed.record, parsed.kind),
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
          actionRequestPresentation(parsed.capabilityId, parsed.params),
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
          actionExecutionPresentation(state),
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
          actionExecutionPresentation(state),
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
                agencyDeclarationPresentation(gap, 'declared'),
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
        const stored = store.getAgencyRecord(parsed.recordId);
        if (stored === null || stored.record.workspaceId !== workspaceId) {
          throw new HttpError(404, 'record not found');
        }
        if (
          stored.recordKind !== 'gap' &&
          stored.recordKind !== 'repair'
        ) {
          throw new HttpError(
            409,
            'only a capability gap or a repair proposal is resolved this way',
          );
        }
        const updated = { ...stored.record, status: parsed.status };
        const published = agencyDeclarationPresentation(updated, 'updated');
        requireConfirmedPresentation(
          parsed.renderedContextSha256,
          published,
          'record resolution',
        );
        const compiled = gate.compileAgencyDeclaration({
          requestId: freshRequestId() as `req_${string}`,
          workspaceId,
          record: updated as never,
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
            record: store.getAgencyRecord(parsed.recordId),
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
              agencyDeclarationPresentation(proposal, 'declared'),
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

  const route = async (
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    const send = (status: number, payload: unknown): void => {
      const encoded = JSON.stringify(payload, null, 2);
      response.writeHead(status, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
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
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
        });
        response.end(webIndex);
        return;
      }
      const result = await handle(
        method,
        url.pathname,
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
      if (error instanceof z.ZodError) {
        send(400, { error: 'invalid_request', issues: error.issues });
        return;
      }
      send(500, {
        error:
          error instanceof Error ? error.message.slice(0, 512) : 'internal',
      });
    }
  };

  return {
    server,
    start: (port: number) =>
      new Promise<number>((resolve, reject) => {
        server.once('error', reject);
        // 127.0.0.1 is deliberate and non-configurable: the loopback
        // binding is this surface's entire trust boundary.
        server.listen(port, '127.0.0.1', () => {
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
