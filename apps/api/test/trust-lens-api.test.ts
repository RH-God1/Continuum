/**
 * Personal Trust Lens HTTP surface after the closure of the legacy
 * synchronous paid path.
 *
 * Public Bazaar search, deterministic inspection, and the zero-authority
 * prepare preview stay fully usable. The prepare response mints no
 * confirmation token — it routes to the durable Minds task Prepare/Confirm
 * flow — and the explain route is a permanent 410. The injectable
 * `trustLensProviderFactory` option and its `TrustLensConfirmedExecutionGuard`
 * seam are removed from the API surface, so the provider doubles that used
 * to live here are gone with them; zero-spend is now proven against the
 * store counters instead of provider call counts.
 */
import { afterEach, describe, expect, it } from 'vitest';

import {
  type BazaarCandidate,
  type BazaarSearchItem,
} from '@continuum/bazaar-trust-lens';
import type { BazaarTrustLensPort } from '@continuum/controller';

import {
  createContinuumApiServer,
  type ContinuumApiServer,
} from '../src/index.js';

const prefixedId = (prefix: string, seed: number): string =>
  `${prefix}_00000000-0000-4000-8000-${String(seed).padStart(12, '0')}`;
const WORKSPACE_ID = prefixedId('wsp', 1);
const OPERATOR_ID = prefixedId('usr', 2);
const T0 = '2026-08-08T15:00:00.000Z';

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

const running: ContinuumApiServer[] = [];
afterEach(async () => {
  for (const server of running.splice(0)) await server.stop();
});

const start = async () => {
  const server = createContinuumApiServer({
    databasePath: ':memory:',
    allowInMemory: true,
    operatorUserId: OPERATOR_ID,
    defaultWorkspaceId: WORKSPACE_ID,
    mindId: '11111111-1111-4111-8111-111111111111',
    webIndexPath: null,
    bazaarClient: new ApiBazaar(),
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
  it('keeps public search, deterministic inspection, and token-free preparation usable', async () => {
    const base = await start();
    const status = await json(base, '/api/status');
    expect(status.body.trustLens).toEqual({
      publicBazaar: 'available',
      mindsExplanation: 'paid_path_moved',
      liveCallsFromApi: 'none outside confirmed durable Minds tasks',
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
    // The preview mints no confirmation material; it routes to the durable
    // paid path instead.
    expect(prepared.body).not.toHaveProperty('confirmationToken');
    expect(prepared.body).not.toHaveProperty('confirmationExpiresAt');
    expect(prepared.body.mindsExplanation).toBe('paid_path_moved');
    expect(prepared.body.paidPreparePath).toBe(ws('/minds-tasks/prepare'));
    expect(prepared.body.paidConfirmPath).toBe(ws('/minds-tasks/confirm'));

    const blocked = await post(base, ws('/trust-lens/explain'), {
      ...request(1),
      payloadSha256: prepared.body.egressManifest.payloadSha256,
      renderedContextSha256: prepared.body.renderedContextSha256,
    });
    expect(blocked.status).toBe(410);
    expect(blocked.body).toMatchObject({
      error: 'paid_path_moved',
      preparePath: ws('/minds-tasks/prepare'),
      confirmPath: ws('/minds-tasks/confirm'),
    });
  });

  it('keeps the explain route a permanent 410 with zero explanations, audits, or history rows', async () => {
    const base = await start();
    const input = request(2);
    const prepared = await post(base, ws('/trust-lens/prepare'), input);
    expect(prepared.status).toBe(200);
    expect(prepared.body.mindsExplanation).toBe('paid_path_moved');
    const execution = {
      ...input,
      payloadSha256: prepared.body.egressManifest.payloadSha256,
      renderedContextSha256: prepared.body.renderedContextSha256,
    };
    const explained = await post(base, ws('/trust-lens/explain'), execution);
    expect(explained.status).toBe(410);
    expect(explained.body.error).toBe('paid_path_moved');

    const replayed = await post(base, ws('/trust-lens/explain'), execution);
    expect(replayed.status).toBe(410);
    const replayFromPrepare = await post(
      base,
      ws('/trust-lens/prepare'),
      input,
    );
    expect(replayFromPrepare.status).toBe(200);
    expect(replayFromPrepare.body.disposition).toBe('prepared');
    expect(replayFromPrepare.body).not.toHaveProperty('confirmationToken');
    const history = await json(base, ws('/trust-lens/explanations'));
    expect(history.body.explanations).toHaveLength(0);
    const finalStatus = await json(base, '/api/status');
    expect(finalStatus.body.store.trustLensExplanationCount).toBe(0);
    expect(finalStatus.body.store.mindsAuditCount).toBe(0);
  });

  it('rejects concurrent delayed legacy bodies before either can spend', async () => {
    const base = await start();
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
    // Both handlers have received headers and may still be streaming bodies.
    await new Promise((resolve) => setTimeout(resolve, 25));
    delayed.forEach((entry) => entry.send());
    const responses = await Promise.all(delayed.map((entry) => entry.response));
    expect(responses.map((response) => response.status).sort()).toEqual([
      410,
      410,
    ]);
    // Neither delayed body produced any spend or durable record.
    const finalStatus = await json(base, '/api/status');
    expect(finalStatus.body.store.trustLensExplanationCount).toBe(0);
    expect(finalStatus.body.store.mindsAuditCount).toBe(0);
  });
});
