import { request as httpRequest } from 'node:http';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { CAPABILITY_REGISTRY, deterministicId } from '@continuum/controller';
import { sha256CanonicalJson } from '@continuum/memory-kernel';
import { createContinuumApiServer, type ContinuumApiServer } from '../src/index.js';

const prefixedId = (prefix: string, value: number): string =>
  `${prefix}_00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;

const WORKSPACE_ID = prefixedId('wsp', 1);
const OPERATOR_ID = prefixedId('usr', 2);

let api: ContinuumApiServer;
let base = '';

beforeAll(async () => {
  api = createContinuumApiServer({
    databasePath: ':memory:',
    allowInMemory: true,
    operatorUserId: OPERATOR_ID,
    defaultWorkspaceId: WORKSPACE_ID,
    mindId: '11111111-1111-4111-8111-111111111111',
    webIndexPath: null,
  });
  const port = await api.start(0);
  base = `http://127.0.0.1:${String(port)}`;
});

afterAll(async () => {
  await api.stop();
});

const get = async (path: string): Promise<any> => {
  const response = await fetch(`${base}${path}`);
  const payload = (await response.json()) as any;
  if (!response.ok) {
    throw new Error(`GET ${path} -> ${String(response.status)}: ${JSON.stringify(payload)}`);
  }
  return payload;
};

const post = async (path: string, body: unknown): Promise<any> => {
  const response = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify(body),
  });
  const payload = (await response.json()) as any;
  if (!response.ok) {
    throw new Error(`POST ${path} -> ${String(response.status)}: ${JSON.stringify(payload)}`);
  }
  return payload;
};

const ws = (rest: string): string =>
  `/api/workspaces/${encodeURIComponent(WORKSPACE_ID)}${rest}`;

/**
 * The hash the caller must echo: the SERVER's rendering of the stored
 * simulation it is about to promote, read back from the API.
 */
const promotionHash = async (
  simulationId: string,
  conceptIndex: number,
): Promise<string> => {
  const { simulations } = await get(ws('/simulations'));
  const simulation = simulations.find(
    (entry: any) => entry.simulationId === simulationId,
  );
  return sha256CanonicalJson({
    protocol: 'continuum.simulation-promotion-presentation.v1',
    simulation,
    conceptIndex,
  } as never);
};

const captureNote = async (note: {
  readonly subject: string;
  readonly claim: string;
  readonly scopePath: string;
}): Promise<any> => {
  const body = { ...note, type: 'decision', note: null };
  const published = await post(ws('/notes/presentation'), body);
  return post(ws('/notes'), {
    ...body,
    renderedContextSha256: published.renderedContextSha256,
  });
};

const reviewMemory = async (
  memoryId: string,
  action: 'APPROVE' | 'REJECT',
  rationale: string,
): Promise<any> => {
  const { pending } = await get(ws('/pending'));
  const memory = pending.find((entry: any) => entry.memoryId === memoryId);
  expect(memory).toBeDefined();
  const published = await post(ws('/review/presentation'), {
    memoryId,
    expectedVersion: memory.version,
    action,
    rationale,
  });
  return post(ws('/review'), {
    memoryId,
    expectedVersion: memory.version,
    action,
    rationale,
    renderedContextSha256: published.renderedContextSha256,
  });
};

const openConflict = async (
  label: string,
): Promise<{
  readonly existingMemoryId: string;
  readonly proposedMemoryId: string;
  readonly proposedVersion: number;
  readonly scopePath: string;
  readonly existingClaim: string;
  readonly proposedClaim: string;
}> => {
  const scopePath = `/conflict-tests/${label.toLowerCase()}`;
  const subject = `冲突闭环 ${label}`;
  const existingClaim = `${label} 保留现有方向`;
  const proposedClaim = `${label} 改用新方向`;
  const existing = await captureNote({ subject, claim: existingClaim, scopePath });
  await reviewMemory(existing.memoryId, 'APPROVE', '建立现有权威记忆');
  const proposed = await captureNote({ subject, claim: proposedClaim, scopePath });
  const conflicted = await reviewMemory(
    proposed.memoryId,
    'APPROVE',
    '故意发现矛盾并转入人工裁决',
  );
  expect(conflicted.memory.status).toBe('conflicted');
  return {
    existingMemoryId: existing.memoryId,
    proposedMemoryId: proposed.memoryId,
    proposedVersion: conflicted.memory.version,
    scopePath,
    existingClaim,
    proposedClaim,
  };
};


const rawStatus = (host: string): Promise<number> =>
  new Promise((resolve, reject) => {
    const target = new URL(base);
    const request = httpRequest(
      {
        hostname: target.hostname,
        port: Number(target.port),
        path: '/api/status',
        method: 'GET',
        headers: { host },
      },
      (response) => {
        response.resume();
        response.once('end', () => resolve(response.statusCode ?? 0));
      },
    );
    request.once('error', reject);
    request.end();
  });

const rawPath = (
  path: string,
): Promise<{ readonly status: number; readonly payload: any }> =>
  new Promise((resolve, reject) => {
    const target = new URL(base);
    const request = httpRequest(
      {
        hostname: target.hostname,
        port: Number(target.port),
        path,
        method: 'GET',
        headers: { host: target.host },
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.once('end', () => {
          resolve({
            status: response.statusCode ?? 0,
            payload: JSON.parse(Buffer.concat(chunks).toString('utf8')),
          });
        });
      },
    );
    request.once('error', reject);
    request.end();
  });

describe('the whole product loop over HTTP, zero fixtures, zero spend', () => {
  let simulationId = '';
  let promotedMemoryId = '';
  let promotedSourceEventId = '';
  let continuationRecord: any = null;

  it('reports status and the loopback contract', async () => {
    const status = await get('/api/status');
    expect(status.store.mode).toBe('READ_WRITE');
    // ARCHITECTURE §6: absolute host paths never leave the server. The
    // anchor path leaked in the 2026-08-07 live launch check because only
    // databasePath was stripped — both keys must be absent, not merely null.
    expect(status.store.databasePath).toBeUndefined();
    expect('journalAnchorPath' in status.store).toBe(false);
    expect(status.store.issues).toBeUndefined();
    expect(status.defaultWorkspaceId).toBe(WORKSPACE_ID);
    expect(status.studioMode).toBe('demo');
    expect(status.liveCallsFromApi).toBe(
      'confirmed durable Minds tasks only; every legacy synchronous Cognition-spending entry point is closed',
    );
    expect(status.service).toMatchObject({
      protocol: 'continuum.local-api.status.v1',
      id: 'continuum-local-api',
      ready: true,
      loopbackOnly: true,
    });
    // W4.1: identity is a composition-level input (main.ts supplies the
    // build/runtime views); a server created without one reports null
    // honestly instead of fabricating an identity it cannot know.
    expect('identity' in status).toBe(true);
    expect(status.identity).toBeNull();
    expect(api.server.maxConnections).toBe(256);
    expect(api.server.requestTimeout).toBe(15_000);
    expect(api.server.headersTimeout).toBe(5_000);
    expect(api.server.keepAliveTimeout).toBe(5_000);
    expect(api.server.maxRequestsPerSocket).toBe(100);
  });

  it('classifies malformed percent-encoding as a bad request, not an invariant failure', async () => {
    for (const path of [
      '/api/workspaces/%',
      `/api/workspaces/${WORKSPACE_ID}/colophon/%`,
      `/api/workspaces/${WORKSPACE_ID}/colophon/%/seals`,
    ]) {
      const response = await rawPath(path);
      expect(response.status).toBe(400);
      expect(response.payload).toEqual({
        error: 'path_segment_invalid_percent_encoding',
      });
    }
  });

  it('serves the real desk with anti-framing and browser hardening headers', async () => {
    const webServer = createContinuumApiServer({
      databasePath: ':memory:',
      allowInMemory: true,
      operatorUserId: OPERATOR_ID,
      defaultWorkspaceId: WORKSPACE_ID,
      mindId: '11111111-1111-4111-8111-111111111111',
      webIndexPath: fileURLToPath(
        new URL('../../web/index.html', import.meta.url),
      ),
      studioRootPath: fileURLToPath(
        new URL('../../web/studio', import.meta.url),
      ),
    });
    const webPort = await webServer.start(0);
    try {
      // MD-1 option (b), ruled 2026-08-27: `/` serves Studio (a same-origin
      // redirect to /studio/#today); the Console stays at /index.html.
      const root = await fetch(`http://127.0.0.1:${String(webPort)}/`, { redirect: 'manual' });
      expect(root.status).toBe(302);
      expect(root.headers.get('location')).toBe('/studio/#today');
      const response = await fetch(`http://127.0.0.1:${String(webPort)}/index.html`);
      expect(response.status).toBe(200);
      expect(response.headers.get('x-frame-options')).toBe('DENY');
      expect(response.headers.get('content-security-policy')).toContain(
        "frame-ancestors 'none'",
      );
      expect(response.headers.get('content-security-policy')).toContain(
        "object-src 'none'",
      );
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      expect(response.headers.get('referrer-policy')).toBe('no-referrer');
      expect(await response.text()).toContain('<title>Continuum Colophon');

      const studioBase = `http://127.0.0.1:${String(webPort)}`;
      const status = await fetch(`${studioBase}/api/status`).then((value) =>
        value.json(),
      ) as any;
      expect(status.studioPreflight).toEqual({
        mindsConnection: true,
        mindBinding: true,
        brokerHealth: true,
        paidAttemptCap: true,
        paidAttemptCapValue: 0,
        mode: true,
      });

      const studio = await fetch(`${studioBase}/studio/`);
      expect(studio.status).toBe(200);
      expect(studio.headers.get('content-type')).toContain('text/html');
      expect(studio.headers.get('content-security-policy')).toContain(
        "script-src 'self'",
      );
      expect(studio.headers.get('content-security-policy')).not.toContain(
        "script-src 'unsafe-inline'",
      );
      expect(await studio.text()).toContain('<title>Continuum Studio</title>');

      for (const [path, mediaType] of [
        ['/studio/styles/tokens.css', 'text/css'],
        ['/studio/js/main.js', 'text/javascript'],
        ['/studio/i18n/zh-Hans.json', 'application/json'],
        ['/studio/assets/continuum-mark.svg', 'image/svg+xml'],
      ] as const) {
        const asset = await fetch(`${studioBase}${path}`);
        expect(asset.status).toBe(200);
        expect(asset.headers.get('content-type')).toContain(mediaType);
        expect((await asset.text()).length).toBeGreaterThan(20);
      }

      const declaration = await fetch(`${studioBase}/studio/js/i18n.d.ts`);
      expect(declaration.status).toBe(404);
      const directoryReadme = await fetch(
        `${studioBase}/studio/assets/README.md`,
      );
      expect(directoryReadme.status).toBe(404);

      for (const path of [
        '/studio/not-present.js',
        '/studio/%2e%2e/package.json',
        '/studio/%2f..%2fpackage.json',
      ]) {
        const refused = await fetch(`${studioBase}${path}`);
        expect(refused.status).toBe(404);
      }
    } finally {
      await webServer.stop();
    }
  });

  it('serves the shared capability manifest that also constrains the mind seat', async () => {
    const manifest = await get('/api/capabilities');
    expect(manifest.manifestVersion).toBe('continuum.capabilities.v1');
    expect(manifest.capabilities).toHaveLength(CAPABILITY_REGISTRY.length);
    const byId = Object.fromEntries(
      manifest.capabilities.map((entry: any) => [entry.capabilityId, entry]),
    ) as Record<string, any>;
    expect(byId['memory.review.approve'].riskLevel).toBe('high');
    expect(byId['memory.review.approve'].requiresHumanConfirmation).toBe(true);
    expect(byId['memory.review.approve'].mindMayRequest).toBe(false);
    expect(byId['simulation.continue'].mindMayRequest).toBe(true);
    expect(byId['simulation.continue'].riskLevel).toBe('low');
    expect(byId['source.capture'].riskLevel).toBe('high');
    expect(byId['attention.emit'].expectedEvents.length).toBeGreaterThan(0);
    for (const entry of manifest.capabilities) {
      expect(entry.inputContract.length).toBeGreaterThan(0);
      expect(entry.prerequisiteState.length).toBeGreaterThan(0);
    }
  });

  it('reports the mind seat binding honestly instead of inventing one', async () => {
    const binding = await get(ws('/binding'));
    expect(binding.binding).toBeNull();
    expect(binding.bindingCount).toBe(0);
  });

  it('refuses DNS rebinding, cross-origin requests, and browser-simple mutation media types', async () => {
    const host = new URL(base).host;
    expect(await rawStatus('attacker.example')).toBe(421);
    expect(await rawStatus('[::1].attacker.example')).toBe(421);
    const foreignOrigin = await fetch(`${base}/api/status`, {
      headers: { origin: 'https://attacker.example' },
    });
    expect(foreignOrigin.status).toBe(403);
    const wrongScheme = await fetch(`${base}/api/status`, {
      headers: { origin: `https://${host}` },
    });
    expect(wrongScheme.status).toBe(403);
    const sameOrigin = await fetch(`${base}/api/status`, {
      headers: { origin: base },
    });
    expect(sameOrigin.status).toBe(200);
    const crossSiteMetadata = await fetch(`${base}/api/status`, {
      headers: { 'sec-fetch-site': 'cross-site' },
    });
    expect(crossSiteMetadata.status).toBe(403);
    const missingOrigin = await fetch(`${base}${ws('/continue-work')}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ brief: 'must not execute' }),
    });
    expect(missingOrigin.status).toBe(403);
    for (const contentType of ['text/plain', 'application/jsonp']) {
      const simpleMutation = await fetch(`${base}${ws('/continue-work')}`, {
        method: 'POST',
        headers: { 'content-type': contentType, origin: base },
        body: JSON.stringify({ brief: 'must not execute' }),
      });
      expect(simpleMutation.status).toBe(415);
    }
  });

  it('continue-work runs the stub principal through the gate', async () => {
    const result = await post(ws('/continue-work'), {
      brief: '从零开始规划第一章',
    });
    expect(result.outcome).toBe('simulated');
    expect(result.verdict).toBe('SIMULATION_ONLY');
    expect(result.record.provider).toBe('stub');
    expect(result.record.concepts).toHaveLength(3);
    simulationId = result.record.simulationId;
    continuationRecord = result.record;

    const simulations = await get(ws('/simulations'));
    expect(simulations.simulations).toHaveLength(1);
  });

  it('promoting a concept creates a pending candidate awaiting human review', async () => {
    const result = await post(ws('/promote'), {
      simulationId,
      conceptIndex: 2,
      renderedContextSha256: await promotionHash(simulationId, 2),
    });
    expect(result.outcome).toBe('confirmed_executed');
    expect(result.verdict).toBe('CONFIRM_REQUIRED');
    expect(result.receipt.eventIds).toHaveLength(4);
    expect(result.replayed).toBe(false);
    expect(result.memoryStatus).toBe('pending_review');
    promotedMemoryId = result.memoryId;
    promotedSourceEventId = result.sourceEventId;
    const concept = continuationRecord.concepts[2];
    const compactSimulationId = simulationId
      .slice('sim_'.length)
      .replaceAll('-', '');
    const candidate = {
      type: 'decision',
      subject: concept.title,
      canonicalClaim: `采纳延续方向:${concept.title}`,
      conflictKey: `continuation.${compactSimulationId.slice(0, 12)}.c2`,
      scopePath: continuationRecord.scopePath,
      epistemicMode: 'observed',
      quote: concept.title,
      startOffset: 7,
      endOffset: 7 + concept.title.length,
      offsetUnit: 'utf16_code_unit',
      rationale: `由所有者采纳自 ${continuationRecord.provider} 模拟 ${simulationId}(概念 3)`,
    } as const;
    expect(promotedMemoryId).toBe(
      deterministicId('mem', 'continuum.promotion.memory.v1', [
        simulationId,
        2,
        sha256CanonicalJson(candidate),
      ]),
    );

    const pending = await get(ws('/pending'));
    expect(pending.pending).toHaveLength(1);
    expect(pending.pending[0].memoryId).toBe(promotedMemoryId);
    // The desk shows which evidence a candidate rests on.
    expect(pending.pending[0].evidenceSourceIds).toHaveLength(1);

    const impact = await get(ws('/impact'));
    const promotedMemoryEdges = impact.edges.filter(
      (edge: any) =>
        edge.from.kind === 'memory' &&
        edge.from.id === promotedMemoryId &&
        edge.to.kind === 'source' &&
        edge.to.id === promotedSourceEventId &&
        edge.edgeKind === 'derived_from',
    );
    const promotedSourceEdges = impact.edges.filter(
      (edge: any) =>
        edge.from.kind === 'source' &&
        edge.from.id === promotedSourceEventId &&
        edge.to.kind === 'simulation' &&
        edge.to.id === simulationId &&
        edge.edgeKind === 'derived_from',
    );
    expect(promotedMemoryEdges).toHaveLength(1);
    expect(promotedSourceEdges).toHaveLength(1);
    expect(promotedMemoryEdges[0].proposalId).toBe(result.receipt.proposalId);
    expect(promotedSourceEdges[0].proposalId).toBe(result.receipt.proposalId);
  });

  it('replays an already promoted concept without duplicating authority events', async () => {
    const before = await get('/api/status');
    const impactBefore = await get(ws('/impact'));
    const replay = await post(ws('/promote'), {
      simulationId,
      conceptIndex: 2,
      renderedContextSha256: await promotionHash(simulationId, 2),
    });
    const after = await get('/api/status');
    const impactAfter = await get(ws('/impact'));
    expect(replay.outcome).toBe('confirmed_executed');
    expect(replay.replayed).toBe(true);
    expect(replay.memoryId).toBe(promotedMemoryId);
    expect(replay.receipt.eventIds).toEqual([]);
    expect(after.store.eventCount).toBe(before.store.eventCount);
    expect(impactAfter.edges).toEqual(impactBefore.edges);
  });

  it('human review through the gate turns the candidate into authority', async () => {
    const pending = await get(ws('/pending'));
    const memory = pending.pending[0];
    expect(memory.reviewContextSha256.APPROVE).toMatch(/^sha256:[0-9a-f]{64}$/u);
    expect(memory.reviewContextSha256.REJECT).toMatch(/^sha256:[0-9a-f]{64}$/u);
    expect(memory.reviewContextSha256.APPROVE).not.toBe(
      memory.reviewContextSha256.REJECT,
    );
    const forged = await fetch(`${base}${ws('/review')}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify({
        memoryId: memory.memoryId,
        expectedVersion: memory.version,
        action: 'APPROVE',
        rationale: 'must not execute',
        renderedContextSha256: `sha256:${'0'.repeat(64)}`,
      }),
    });
    expect(forged.status).toBe(409);
    const reviewPlan = await post(ws('/review/presentation'), {
      memoryId: memory.memoryId,
      expectedVersion: memory.version,
      action: 'APPROVE',
      rationale: '演示环路验收',
    });
    expect(reviewPlan.presentation.rationale).toBe('演示环路验收');
    const result = await post(ws('/review'), {
      memoryId: memory.memoryId,
      expectedVersion: memory.version,
      action: 'APPROVE',
      rationale: '演示环路验收',
      renderedContextSha256: reviewPlan.renderedContextSha256,
    });
    expect(result.outcome).toBe('confirmed_executed');
    expect(result.verdict).toBe('CONFIRM_REQUIRED');
    expect(result.evidenceTaint).toBe('user_authored');
    expect(result.memory.status).toBe('active');
    expect(result.receipt.renderedContextSha256).toBe(
      reviewPlan.renderedContextSha256,
    );

    const memories = await get(ws('/memories'));
    const active = memories.memories.filter(
      (entry: any) => entry.status === 'active',
    );
    expect(active).toHaveLength(1);
    expect(active[0].evidenceSourceIds).toHaveLength(1);
  });

  it('a second continuation cites the new authority', async () => {
    const result = await post(ws('/continue-work'), {
      brief: '在新权威之上推进第二章',
    });
    expect(result.outcome).toBe('simulated');
    expect(result.record.concepts[0].respectsMemoryIds).toContain(
      promotedMemoryId,
    );
  });

  it('the attention desk sweeps, pushes within budget, and takes actions', async () => {
    const sweep = await post(ws('/attention/sweep'), {});
    expect(sweep.sweep.emitted.length).toBeGreaterThanOrEqual(1);
    const attention = await get(ws('/attention'));
    expect(attention.pushed.length).toBeGreaterThanOrEqual(1);
    expect(attention.pushed.length).toBeLessThanOrEqual(7);

    const card = attention.pushed[0].item.card;
    const viewPlan = await post(
      ws(`/attention/${card.cardId}/presentation`),
      { action: 'viewed', snoozedUntil: null },
    );
    const viewed = await post(ws(`/attention/${card.cardId}`), {
      action: 'viewed',
      snoozedUntil: null,
      renderedContextSha256: viewPlan.renderedContextSha256,
    });
    expect(viewed.outcome).toBe('executed');
    const afterView = await get(ws('/attention'));
    expect(
      afterView.pushed.find(
        (entry: any) => entry.item.card.cardId === card.cardId,
      ).viewedAt,
    ).toMatch(/^\d{4}-\d{2}-\d{2}T/u);

    const attentionPlan = await post(
      ws(`/attention/${card.cardId}/presentation`),
      {
        action: 'dismissed',
        snoozedUntil: null,
      },
    );
    expect(attentionPlan.presentation.action).toBe('dismissed');
    const acted = await post(ws(`/attention/${card.cardId}`), {
      action: 'dismissed',
      snoozedUntil: null,
      renderedContextSha256: attentionPlan.renderedContextSha256,
    });
    expect(['executed', 'confirmed_executed']).toContain(acted.outcome);
  });

  it('every mutation above left a durable gate receipt', async () => {
    const receipts = await get(ws('/receipts'));
    const capabilities = receipts.receipts.map(
      (entry: any) => entry.proposal.capabilityId,
    );
    expect(capabilities).toContain('simulation.continue');
    expect(capabilities).toContain('simulation.promote');
    expect(capabilities).toContain('memory.review.approve');
    expect(capabilities).toContain('attention.emit');
    expect(capabilities).toContain('attention.view');
    expect(capabilities).toContain('attention.dismiss');
    const status = await get('/api/status');
    expect(status.store.gateReceiptCount).toBe(receipts.receipts.length);
    expect(status.store.simulationCount).toBe(2);
  });

  /**
   * The desk's own flow, end to end. `/promote` requires a confirmation hash
   * and the page sent none, so 「采纳方向」 returned 400 on every click while
   * this suite passed — it had been computing the hash by hand. The route the
   * page now uses must exist and must agree with the one the gate demands.
   */
  it('publishes the promotion hash the desk needs, and refuses without it', async () => {
    const { simulations } = await get(ws('/simulations'));
    const simulationId = simulations[0].simulationId;

    const published = await post(ws('/promote/presentation'), {
      simulationId,
      conceptIndex: 0,
    });
    expect(published.renderedContextSha256).toBe(
      await promotionHash(simulationId, 0),
    );

    // The exact payload the page used to send.
    const withoutHash = await fetch(`${base}${ws('/promote')}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify({ simulationId, conceptIndex: 0 }),
    });
    expect(withoutHash.status).toBe(400);
  });

  it('captures a note the owner typed and leaves it awaiting review', async () => {
    const note = {
      subject: 'API 端口',
      claim: '端口只从 live-identity.json 读取。',
      type: 'decision',
      scopePath: '/',
      note: null,
    };
    const published = await post(ws('/notes/presentation'), note);
    const captured = await post(ws('/notes'), {
      ...note,
      renderedContextSha256: published.renderedContextSha256,
    });
    expect(captured.outcome).toBe('confirmed_executed');
    expect(captured.memoryStatus).toBe('pending_review');

    const { pending } = await get(ws('/pending'));
    expect(
      pending.some((entry: any) => entry.memoryId === captured.memoryId),
    ).toBe(true);

    // Same note again: a replay, not a second candidate.
    const again = await post(ws('/notes'), {
      ...note,
      renderedContextSha256: published.renderedContextSha256,
    });
    expect(again.replayed).toBe(true);
    expect(again.memoryId).toBe(captured.memoryId);
  });

  it('exposes both evidence-backed sides and resolves KEEP/SUPERSEDE/MERGE/SPLIT through the existing gate', async () => {
    const actions = [
      'KEEP_EXISTING',
      'SUPERSEDE_EXISTING',
      'MERGE_INTO_NEW',
      'SPLIT_SCOPE',
    ] as const;

    for (const action of actions) {
      const opened = await openConflict(action);
      const listing = await get(ws('/conflicts'));
      const listedCase = listing.cases.find(
        (entry: any) => entry.proposed.memory.memoryId === opened.proposedMemoryId,
      );
      expect(listedCase.protocol).toBe('continuum.conflict-review-case.v1');
      expect(listedCase.conflicts).toHaveLength(1);
      expect(listedCase.availableActions).toEqual(actions);
      expect(listedCase.proposed.memory.canonicalClaim).toBe(opened.proposedClaim);
      expect(listedCase.proposed.proposalSource.rawText).toContain(opened.proposedClaim);
      expect(listedCase.proposed.evidenceBindings[0].quote).toBe(opened.proposedClaim);
      expect(listedCase.existing).toHaveLength(1);
      expect(listedCase.existing[0]).toMatchObject({
        conflict: { existingMemoryId: opened.existingMemoryId },
        evidence: {
          memory: {
            memoryId: opened.existingMemoryId,
            canonicalClaim: opened.existingClaim,
          },
        },
      });
      expect(listedCase.existing[0].evidence.proposalSource.rawText).toContain(
        opened.existingClaim,
      );
      expect(listedCase.existing[0].evidence.evidenceBindings[0].quote).toBe(
        opened.existingClaim,
      );
      const pending = await get(ws('/pending'));
      const conflictedPending = pending.pending.find(
        (entry: any) => entry.memoryId === opened.proposedMemoryId,
      );
      expect(conflictedPending.reviewPresentation).toBeUndefined();
      expect(conflictedPending.reviewContextSha256).toBeUndefined();
      const genericReview = await fetch(`${base}${ws('/review/presentation')}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: base },
        body: JSON.stringify({
          memoryId: opened.proposedMemoryId,
          expectedVersion: opened.proposedVersion,
          action: 'APPROVE',
          rationale: null,
        }),
      });
      expect(genericReview.status).toBe(409);
      expect(await genericReview.json()).toMatchObject({
        error: 'state_conflict',
      });

      const dedicated = await get(
        ws(`/conflicts/${encodeURIComponent(opened.proposedMemoryId)}`),
      );
      expect(dedicated.conflictCase).toEqual(listedCase);

      const correction =
        action === 'MERGE_INTO_NEW'
          ? { statement: `${action} 合并后的人工表述` }
          : action === 'SPLIT_SCOPE'
            ? {
                statement: `${action} 仅对印刷物生效`,
                scopePath: `${opened.scopePath}/print`,
              }
            : undefined;
      const draft = {
        memoryId: opened.proposedMemoryId,
        expectedVersion: opened.proposedVersion,
        action,
        rationale: `${action} 的人工裁决理由`,
        ...(correction === undefined ? {} : { correction }),
      };
      const published = await post(ws('/conflicts/presentation'), draft);
      expect(published.presentation).toMatchObject({
        protocol: 'continuum.conflict-resolution-presentation.v1',
        memory: { memoryId: opened.proposedMemoryId },
        expectedVersion: opened.proposedVersion,
        action,
        correction: correction ?? null,
      });
      expect(published.presentation.conflicts).toHaveLength(1);
      expect(published.presentation.existingMemories[0].memoryId).toBe(
        opened.existingMemoryId,
      );

      if (action === 'KEEP_EXISTING') {
        const forged = await fetch(`${base}${ws('/conflicts/resolve')}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: base },
          body: JSON.stringify({
            ...draft,
            renderedContextSha256: `sha256:${'0'.repeat(64)}`,
          }),
        });
        expect(forged.status).toBe(409);
        const unchanged = await get(
          ws(`/conflicts/${encodeURIComponent(opened.proposedMemoryId)}`),
        );
        expect(unchanged.conflictCase.conflicts[0].status).toBe('unresolved');
      }

      const resolved = await post(ws('/conflicts/resolve'), {
        ...draft,
        renderedContextSha256: published.renderedContextSha256,
      });
      expect(resolved).toMatchObject({
        outcome: 'confirmed_executed',
        verdict: 'CONFIRM_REQUIRED',
        result: { outcome: { action } },
      });
      expect(resolved.receipt.renderedContextSha256).toBe(
        published.renderedContextSha256,
      );

      const closed = await get(
        ws(`/conflicts/${encodeURIComponent(opened.proposedMemoryId)}`),
      );
      expect(closed.conflictCase.conflicts).toHaveLength(1);
      expect(closed.conflictCase.conflicts[0]).toMatchObject({
        status: 'resolved',
        resolution: action,
        resolvedBy: OPERATOR_ID,
      });
      expect(closed.conflictCase.availableActions).toEqual([]);
    }

    const receipts = await get(ws('/receipts'));
    expect(
      receipts.receipts.filter(
        (entry: any) => entry.proposal.capabilityId === 'conflict.resolve',
      ),
    ).toHaveLength(actions.length);
  });

  it('refuses a note whose confirmation does not cover the text being written', async () => {
    const note = {
      subject: 'API 端口',
      claim: '端口写死在启动器里。',
      type: 'decision',
      scopePath: '/',
      note: null,
    };
    const published = await post(ws('/notes/presentation'), note);
    const swapped = await fetch(`${base}${ws('/notes')}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify({
        ...note,
        claim: '完全不同的一句话。',
        renderedContextSha256: published.renderedContextSha256,
      }),
    });
    expect(swapped.status).toBe(409);
  });

  it('rejects malformed bodies and unknown routes cleanly', async () => {
    const bad = await fetch(`${base}${ws('/review')}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base },
      body: '{"nope":true}',
    });
    expect(bad.status).toBe(400);
    const missing = await fetch(`${base}/api/nothing`);
    expect(missing.status).toBe(404);
  });

  it('retracts active authority through the same server-rendered confirmation gate', async () => {
    const before = await get(ws('/memories'));
    const active = before.memories.find(
      (entry: any) => entry.status === 'active',
    );
    expect(active.reviewPresentation.RETRACT.action).toBe('RETRACT');
    expect(active.reviewContextSha256.RETRACT).toMatch(
      /^sha256:[0-9a-f]{64}$/u,
    );

    const forged = await fetch(`${base}${ws('/review')}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify({
        memoryId: active.memoryId,
        expectedVersion: active.version,
        action: 'RETRACT',
        rationale: null,
        renderedContextSha256: `sha256:${'0'.repeat(64)}`,
      }),
    });
    expect(forged.status).toBe(409);

    const result = await post(ws('/review'), {
      memoryId: active.memoryId,
      expectedVersion: active.version,
      action: 'RETRACT',
      rationale: null,
      renderedContextSha256: active.reviewContextSha256.RETRACT,
    });
    expect(result).toMatchObject({
      outcome: 'confirmed_executed',
      verdict: 'CONFIRM_REQUIRED',
      memory: { status: 'retracted', version: active.version + 1 },
    });

    const after = await get(ws('/memories'));
    expect(
      after.memories.find((entry: any) => entry.memoryId === active.memoryId),
    ).toMatchObject({ status: 'retracted' });
    const receipts = await get(ws('/receipts'));
    expect(
      receipts.receipts.at(-1).proposal.capabilityId,
    ).toBe('memory.retract');
  });
});
