import { afterAll, beforeAll, describe, expect, it } from 'vitest';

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
    headers: { 'content-type': 'application/json' },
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

describe('the whole product loop over HTTP, zero fixtures, zero spend', () => {
  let simulationId = '';
  let promotedMemoryId = '';

  it('reports status and the loopback contract', async () => {
    const status = await get('/api/status');
    expect(status.store.mode).toBe('READ_WRITE');
    expect(status.defaultWorkspaceId).toBe(WORKSPACE_ID);
    expect(status.liveCallsFromApi).toMatch(/CLI-only/u);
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

    const simulations = await get(ws('/simulations'));
    expect(simulations.simulations).toHaveLength(1);
  });

  it('promoting a concept creates a pending candidate awaiting human review', async () => {
    const result = await post(ws('/promote'), {
      simulationId,
      conceptIndex: 2,
    });
    expect(result.replayed).toBe(false);
    expect(result.memoryStatus).toBe('pending_review');
    promotedMemoryId = result.memoryId;

    const pending = await get(ws('/pending'));
    expect(pending.pending).toHaveLength(1);
    expect(pending.pending[0].memoryId).toBe(promotedMemoryId);
  });

  it('human review through the gate turns the candidate into authority', async () => {
    const pending = await get(ws('/pending'));
    const memory = pending.pending[0];
    const result = await post(ws('/review'), {
      memoryId: memory.memoryId,
      expectedVersion: memory.version,
      action: 'APPROVE',
      rationale: '演示环路验收',
      rendered: { memoryId: memory.memoryId, action: 'APPROVE' },
    });
    expect(result.outcome).toBe('confirmed_executed');
    expect(result.verdict).toBe('CONFIRM_REQUIRED');
    expect(result.evidenceTaint).toBe('user_authored');
    expect(result.memory.status).toBe('active');

    const memories = await get(ws('/memories'));
    expect(
      memories.memories.filter((entry: any) => entry.status === 'active'),
    ).toHaveLength(1);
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
    const acted = await post(ws(`/attention/${card.cardId}`), {
      action: 'dismissed',
      snoozedUntil: null,
    });
    expect(['executed', 'confirmed_executed']).toContain(acted.outcome);
  });

  it('every mutation above left a durable gate receipt', async () => {
    const receipts = await get(ws('/receipts'));
    const capabilities = receipts.receipts.map(
      (entry: any) => entry.proposal.capabilityId,
    );
    expect(capabilities).toContain('simulation.continue');
    expect(capabilities).toContain('memory.review.approve');
    expect(capabilities).toContain('attention.emit');
    expect(capabilities).toContain('attention.dismiss');
    const status = await get('/api/status');
    expect(status.store.gateReceiptCount).toBe(receipts.receipts.length);
    expect(status.store.simulationCount).toBe(2);
  });

  it('rejects malformed bodies and unknown routes cleanly', async () => {
    const bad = await fetch(`${base}${ws('/review')}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"nope":true}',
    });
    expect(bad.status).toBe(400);
    const missing = await fetch(`${base}/api/nothing`);
    expect(missing.status).toBe(404);
  });
});
