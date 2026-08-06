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
  CanonicalTimestampSchema,
  MemoryScopePathSchema,
  WorkspaceIdSchema,
  type PrincipalBinding,
} from '@continuum/contracts';
import {
  AttentionDeskController,
  CaptureToMemoryController,
  ContinueWorkController,
  ProposalGate,
  SimulationPromotionController,
  StubContinuationProvider,
  STUB_PRINCIPAL_SERVICE_ID,
} from '@continuum/controller';
import { sha256CanonicalJson } from '@continuum/diel-memory-kernel';
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';
import { z } from 'zod';

const CONTROLLER_SERVICE_ID = 'svc_00000000-0000-4000-8000-000000000101';
const MAX_BODY_BYTES = 1_048_576;

const ReviewBodySchema = z
  .object({
    memoryId: z.string(),
    expectedVersion: z.number().int().positive(),
    action: z.enum(['APPROVE', 'REJECT']),
    rationale: z.string().min(1).max(8_000).nullable().default(null),
    /** The exact payload the UI rendered; hashed into the receipt. */
    rendered: z.unknown(),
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

const PromoteBodySchema = z
  .object({
    simulationId: z.string(),
    conceptIndex: z.number().int().min(0).max(2),
  })
  .strict();

export interface ContinuumApiOptions {
  readonly databasePath: string;
  readonly operatorUserId: string;
  readonly defaultWorkspaceId: string | null;
  /** Absolute path of the static demo page; null serves API only. */
  readonly webIndexPath: string | null;
  /** Platform Mind bound to the mind-seat principal for stub runs. */
  readonly mindId: string | null;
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
 * 127.0.0.1 — that binding is the demo's trust boundary; multi-writer or
 * remote deployment is explicitly Step 13 territory (LIMITATIONS 14). Every
 * mutation travels the same proposal gate as the CLI, and live Minds calls
 * are deliberately unreachable from here: the only spending entry points
 * stay behind the CLI consent flags.
 */
export const createContinuumApiServer = (
  options: ContinuumApiOptions,
): ContinuumApiServer => {
  const store = ContinuumSQLiteStore.open({
    databasePath: options.databasePath,
    ...(options.allowInMemory === true ? { allowInMemory: true } : {}),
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
  const gate = new ProposalGate({ store, controller });
  const desk = new AttentionDeskController({ store, gate });
  const continueWork = new ContinueWorkController({
    store,
    gate,
    provider: new StubContinuationProvider(),
  });
  const promotion = new SimulationPromotionController({
    store,
    controllerServiceId: CONTROLLER_SERVICE_ID,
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

  const mindSeatPrincipal = (workspaceId: string): PrincipalBinding => ({
    protocol: 'continuum.principal-binding.v1',
    principalId: STUB_PRINCIPAL_SERVICE_ID as PrincipalBinding['principalId'],
    kind: 'mind',
    displayName: 'Diel（stub 演练）',
    workspaceId: workspaceId as PrincipalBinding['workspaceId'],
    mindId: options.mindId ?? '00000000-0000-4000-8000-000000000000',
    ruleId: null,
    ruleVersion: null,
  });

  const nowIso = (): string => new Date().toISOString();
  const freshRequestId = (): string => `req_${randomUUID()}`;

  const handle = async (
    method: string,
    pathname: string,
    body: () => Promise<unknown>,
  ): Promise<{ status: number; payload: unknown } | null> => {
    if (method === 'GET' && pathname === '/api/status') {
      return {
        status: 200,
        payload: {
          store: store.status(),
          defaultWorkspaceId: options.defaultWorkspaceId,
          pushBudget: 7,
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
          return { status: 200, payload: { memories: store.listMemories(workspaceId) } };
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
                ),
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
            renderedContextSha256: sha256CanonicalJson(parsed.rendered),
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
        const result = promotion.promote({
          requestId: freshRequestId() as `req_${string}`,
          workspaceId,
          simulationId: parsed.simulationId as `sim_${string}`,
          conceptIndex: parsed.conceptIndex,
          promotedBy: options.operatorUserId as `usr_${string}`,
          at: nowIso(),
        });
        return { status: 200, payload: result };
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
        request.method ?? 'GET',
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
      }),
  };
};
