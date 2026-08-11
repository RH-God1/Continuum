import { afterEach, describe, expect, it } from 'vitest';

import {
  PERSONAL_TRUST_LENS_EXPLANATION_BOUNDARY,
  type PersonalTrustLensContext,
} from '@continuum/contracts';
import {
  type BazaarCandidate,
  type BazaarSearchItem,
} from '@continuum/bazaar-trust-lens';
import { sha256CanonicalJson, sha256Utf8 } from '@continuum/memory-kernel';
import type {
  BazaarTrustLensPort,
  PersonalTrustLensExplanationProvider,
} from '@continuum/controller';

import {
  createContinuumApiServer,
  type TrustLensConfirmedExecutionGuard,
  type ContinuumApiServer,
} from '../src/index.js';

const prefixedId = (prefix: string, seed: number): string =>
  `${prefix}_00000000-0000-4000-8000-${String(seed).padStart(12, '0')}`;
const digest = (value: string): `sha256:${string}` =>
  `sha256:${sha256Utf8(value)}`;
const WORKSPACE_ID = prefixedId('wsp', 1);
const OPERATOR_ID = prefixedId('usr', 2);
const T0 = '2026-08-08T15:00:00.000Z';
const T1 = '2026-08-08T15:01:00.000Z';
const ALIAS = 'ctm-00000000000000000000-explanation';

const item: BazaarSearchItem = {
  kind: 'app',
  id: 'github',
  name: 'GitHub',
  description: 'Repository capability surface.',
  provider: 'Minds',
  tier: 'official',
  source: 'public-bazaar',
  version: '1',
  createdAt: null,
  equippedCount: 5,
  declaredToolCount: 1,
};

class ApiBazaar implements BazaarTrustLensPort {
  async searchApps() {
    return { totalCount: 1, page: 1, pageSize: 12, items: [item] };
  }
  async searchSkills() {
    return { totalCount: 0, page: 1, pageSize: 12, items: [] };
  }
  async inspectApp(): Promise<BazaarCandidate> {
    return {
      ...item,
      authType: 'oauth',
      approvedCatalogField: true,
      minCoreVersion: null,
      tools: [
        {
          name: 'list_repositories',
          slug: 'list-repositories',
          description: 'List repositories.',
          method: 'GET',
        },
      ],
      toolSurface: 'observed',
      normalizationIssues: [],
      sourceEndpoint: '/v1/bazaar/apps/github',
      observedAt: T0,
    };
  }
  async inspectSkill(): Promise<BazaarCandidate> {
    throw new Error('unexpected skill inspection');
  }
}

class ApiProvider implements PersonalTrustLensExplanationProvider {
  calls = 0;
  async explain(context: PersonalTrustLensContext) {
    this.calls += 1;
    const evidenceId = context.evidence.observed[0]?.id;
    if (!evidenceId) throw new Error('fixture expected observed evidence');
    const explanation = {
      protocol: 'continuum.personal-trust-lens-explanation.v1' as const,
      candidateId: context.candidate.id,
      candidateFingerprint: context.candidate.observableSurfaceFingerprint,
      summary: 'The read-only repository surface matches the stated context.',
      fit: 'good_fit' as const,
      recommendation: 'consider_equipping' as const,
      benefits: [
        {
          text: 'Repository listing supports inspection.',
          evidenceIds: [evidenceId],
          contextIds: ['ctx.operator.001'],
        },
      ],
      concerns: [],
      conditions: [],
      unknowns: [],
      uncertainty: 'partial' as const,
      boundary: PERSONAL_TRUST_LENS_EXPLANATION_BOUNDARY,
    };
    const interactionId = prefixedId('min', 100 + this.calls);
    const requestSha256 = sha256CanonicalJson(context as never);
    const replySha256 = sha256CanonicalJson(explanation as never);
    const replyFingerprint = digest(`reply-${String(this.calls)}`);
    const receipt = {
      protocol: 'continuum.minds-invocation-receipt.v1' as const,
      interactionId,
      task: 'explanation' as const,
      alias: ALIAS,
      requestSha256,
      replySha256,
      replyFingerprint,
      deliveryPath: 'wait_for_reply' as const,
      historyFingerprintBefore: null,
      cognitionBalanceBefore: 40,
      completedAt: T1,
    };
    return {
      value: explanation,
      receipt,
      completedAudit: {
        protocol: 'continuum.minds-audit.v1' as const,
        interactionId,
        phase: 'COMPLETED' as const,
        task: 'explanation' as const,
        workspaceId: context.workspaceId,
        alias: ALIAS,
        requestSha256,
        replySha256,
        replyFingerprint,
        deliveryPath: 'wait_for_reply' as const,
        cognitionBalanceBefore: 40,
        errorCode: null,
        occurredAt: T1,
      },
    };
  }
}

class BlockingApiProvider extends ApiProvider {
  entered = 0;
  readonly #released: Promise<void>;
  #release!: () => void;

  constructor() {
    super();
    this.#released = new Promise((resolve) => {
      this.#release = resolve;
    });
  }

  release(): void {
    this.#release();
  }

  override async explain(context: PersonalTrustLensContext) {
    this.entered += 1;
    await this.#released;
    return super.explain(context);
  }
}

class GuardedApiProvider extends ApiProvider {
  confirmation: TrustLensConfirmedExecutionGuard | null = null;
  lastContext: PersonalTrustLensContext | null = null;

  override async explain(context: PersonalTrustLensContext) {
    if (this.confirmation === null) {
      throw new Error('server did not provide a confirmation guard');
    }
    this.confirmation.assertConfirmed(context);
    this.lastContext = context;
    return super.explain(context);
  }
}

const running: ContinuumApiServer[] = [];
afterEach(async () => {
  for (const server of running.splice(0)) await server.stop();
});

const start = async (provider?: ApiProvider) => {
  const server = createContinuumApiServer({
    databasePath: ':memory:',
    allowInMemory: true,
    operatorUserId: OPERATOR_ID,
    defaultWorkspaceId: WORKSPACE_ID,
    mindId: '11111111-1111-4111-8111-111111111111',
    webIndexPath: null,
    bazaarClient: new ApiBazaar(),
    ...(provider === undefined
      ? {}
      : {
          trustLensProviderFactory: (
            _store: unknown,
            confirmation: TrustLensConfirmedExecutionGuard,
          ) => {
            if (provider instanceof GuardedApiProvider) {
              provider.confirmation = confirmation;
            }
            return provider;
          },
        }),
  });
  running.push(server);
  const port = await server.start(0);
  return `http://127.0.0.1:${String(port)}`;
};

const json = async (
  base: string,
  path: string,
  options?: RequestInit,
): Promise<{ status: number; body: any }> => {
  const response = await fetch(`${base}${path}`, options);
  return { status: response.status, body: await response.json() };
};
const post = (base: string, path: string, body: unknown) =>
  json(base, path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify(body),
  });
const ws = (rest: string) =>
  `/api/workspaces/${encodeURIComponent(WORKSPACE_ID)}${rest}`;
const request = (seed: number) => ({
  requestId: prefixedId('req', seed),
  kind: 'app',
  candidateId: 'github',
  question: 'Does this app fit a read-only workflow?',
  selectedMemoryIds: [],
  operatorContext: ['Do not publish or write.'],
  askedAt: T0,
});

describe('Personal Trust Lens HTTP product path', () => {
  it('keeps public search, deterministic inspection, and preparation usable without a key', async () => {
    const base = await start();
    const status = await json(base, '/api/status');
    expect(status.body.trustLens).toEqual({
      publicBazaar: 'available',
      mindsExplanation: 'not_configured',
      liveCallsFromApi: 'none',
    });
    const search = await json(base, '/api/bazaar/search?kind=app&q=github&max=12');
    expect(search.status).toBe(200);
    expect(search.body.page.items[0].id).toBe('github');
    const inspect = await json(base, '/api/bazaar/inspect?kind=app&id=github');
    expect(inspect.status).toBe(200);
    expect(inspect.body.report.reportType).toBe('Candidate Capability Report');
    const prepared = await post(base, ws('/trust-lens/prepare'), request(1));
    expect(prepared.status).toBe(200);
    expect(prepared.body.disposition).toBe('prepared');
    expect(prepared.body.mindsExplanation).toBe('not_configured');
    const blocked = await post(base, ws('/trust-lens/explain'), {
      ...request(1),
      payloadSha256: prepared.body.egressManifest.payloadSha256,
      renderedContextSha256: prepared.body.renderedContextSha256,
      confirmationToken: prepared.body.confirmationToken,
    });
    expect(blocked.status).toBe(503);
    expect(blocked.body.error).toMatch(/not configured/u);
  });

  it('executes one configured explanation and replays the same request without repeat spend', async () => {
    const provider = new GuardedApiProvider();
    const base = await start(provider);
    const input = request(2);
    const prepared = await post(base, ws('/trust-lens/prepare'), input);
    expect(prepared.body.mindsExplanation).toBe('configured');
    const execution = {
      ...input,
      payloadSha256: prepared.body.egressManifest.payloadSha256,
      renderedContextSha256: prepared.body.renderedContextSha256,
      confirmationToken: prepared.body.confirmationToken,
    };
    const explained = await post(base, ws('/trust-lens/explain'), execution);
    expect(explained.status).toBe(200);
    expect(explained.body.disposition).toBe('explained');
    expect(explained.body.record.explanation.fit).toBe('good_fit');
    expect(provider.calls).toBe(1);
    expect(provider.lastContext).not.toBeNull();
    expect(() =>
      provider.confirmation?.assertConfirmed(provider.lastContext!),
    ).toThrow(/outside the exact consumed confirmation window/u);

    const replayed = await post(base, ws('/trust-lens/explain'), execution);
    expect(replayed.status).toBe(410);
    expect(provider.calls).toBe(1);
    const replayFromPrepare = await post(
      base,
      ws('/trust-lens/prepare'),
      input,
    );
    expect(replayFromPrepare.status).toBe(200);
    expect(replayFromPrepare.body.disposition).toBe('replayed');
    const history = await json(base, ws('/trust-lens/explanations'));
    expect(history.body.explanations).toHaveLength(1);
    const finalStatus = await json(base, '/api/status');
    expect(finalStatus.body.store.trustLensExplanationCount).toBe(1);
    expect(finalStatus.body.store.mindsAuditCount).toBe(1);
  });

  it('serializes delayed-body explanation requests before either can spend', async () => {
    const provider = new BlockingApiProvider();
    const base = await start(provider);
    const inputs = [request(30), request(31)];
    const prepared = await Promise.all(
      inputs.map((input) => post(base, ws('/trust-lens/prepare'), input)),
    );
    const encoder = new TextEncoder();
    const delayed = inputs.map((input, index) => {
      let streamController!: ReadableStreamDefaultController<Uint8Array>;
      const payload = JSON.stringify({
        ...input,
        payloadSha256: prepared[index]!.body.egressManifest.payloadSha256,
        renderedContextSha256: prepared[index]!.body.renderedContextSha256,
        confirmationToken: prepared[index]!.body.confirmationToken,
      });
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          streamController = controller;
        },
      });
      const response = fetch(`${base}${ws('/trust-lens/explain')}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: base },
        body,
        duplex: 'half',
      } as RequestInit & { duplex: 'half' });
      return {
        response,
        send() {
          streamController.enqueue(encoder.encode(payload));
          streamController.close();
        },
      };
    });
    // Both handlers have received headers and are waiting in body parsing.
    await new Promise((resolve) => setTimeout(resolve, 25));
    delayed.forEach((entry) => entry.send());
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(provider.entered).toBe(1);
    provider.release();
    const responses = await Promise.all(delayed.map((entry) => entry.response));
    expect(responses.map((response) => response.status).sort()).toEqual([
      200,
      429,
    ]);
    expect(provider.calls).toBe(1);
  });
});
