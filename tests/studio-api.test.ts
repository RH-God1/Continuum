import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createApi } from '../apps/web/studio/js/api.js';

const json = (payload: unknown, status = 200): Response =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });

describe('Studio API boundary', () => {
  it('keeps server card shapes private and prepares from exact server candidates', async () => {
    const calls: { url: string; init: RequestInit | undefined }[] = [];
    const fetcher = async (url: string | URL | Request, init?: RequestInit) => {
      const href = String(url);
      calls.push({ url: href, init });
      if (href.endsWith('/api/status')) {
        return json({
          defaultWorkspaceId: 'wsp_private',
          studioMode: 'demo',
          studioPreflight: {
            mindsConnection: true,
            mindBinding: true,
            brokerHealth: true,
            paidAttemptCap: true,
            paidAttemptCapValue: 8,
            mode: true,
          },
        });
      }
      if (href.endsWith('/creator-cards')) {
        return json({ cards: [
          {
            memoryId: 'mem_private',
            platform: 'linkedin_post',
            title: 'Continue the essay',
            scopePath: '/private/scope',
            state: 'ready',
            dependsOnPlatform: null,
            settlement: null,
            advancedBy: null,
            latestTask: null,
          },
          {
            memoryId: 'mem_refused',
            platform: 'newsletter_post',
            title: 'Protected lane',
            scopePath: '/private/protected',
            state: 'ready',
            dependsOnPlatform: null,
            followUp: {
              status: 'refused',
              refusal: { proposalId: 'prp_private', reasons: ['internal'] },
            },
            settlement: null,
            advancedBy: null,
            latestTask: null,
          },
        ] });
      }
      if (href.includes('/egress-candidates?')) {
        return json({
          exact: [{ memoryId: 'mem_one', version: 2, scopePath: '/private/scope', recordSha256: 'a'.repeat(64), utf8Bytes: 24 }],
          parents: [{ memoryId: 'mem_two', version: 1, scopePath: '/private', recordSha256: 'b'.repeat(64), utf8Bytes: 20 }],
        });
      }
      if (href.endsWith('/minds-tasks/prepare')) {
        return json({
          requestId: 'req_test',
          confirmationToken: 'token',
          prepareRequestSha256: 'a'.repeat(64),
          requestSha256: 'b'.repeat(64),
          payloadSha256: 'c'.repeat(64),
          renderedManifestSha256: 'd'.repeat(64),
          authorityHead: { lastEventSequence: 1, lastEventHash: 'e'.repeat(64) },
          presentation: {
            preparationPreview: {
              disclosure: { platform: 'linkedin_post', brief: 'Continue the essay' },
              validators: [{ id: 'linkedin.max_characters', ok: true, detail: 'Bound.' }],
            },
          },
        });
      }
      if (href.endsWith('/minds-tasks/discard')) {
        return json({ requestId: 'req_test', disposition: 'discarded', storageWrites: 0 });
      }
      throw new Error(`unexpected request ${href}`);
    };
    const api = createApi({ fetcher: fetcher as typeof fetch });
    await api.status();
    const [card, refused] = await api.cards();
    assert.ok(card);
    assert.ok(refused);
    assert.equal(refused.state, 'refused');
    assert.ok(refused.refusal);
    assert.equal(refused.refusal.reasonKey, 'refusal.declaredBoundary');
    assert.equal('scopePath' in card, false);
    assert.match(card.ref, /^card-/u);
    const preparation = await api.prepareCard(card.ref);
    assert.equal(preparation.validators[0]?.ok, true);
    const sent = JSON.parse(String(calls.at(-1)?.init?.body)) as Record<string, unknown>;
    assert.equal(sent['scopePath'], '/private/scope');
    assert.equal((sent['selectedExactBindings'] as unknown[]).length, 1);
    assert.equal((sent['selectedParentBindings'] as unknown[]).length, 1);
    // Cancel releases the live challenge by requestId; a second cancel is inert.
    const discarded = await api.discard(preparation.ref);
    assert.equal(discarded.disposition, 'discarded');
    const discardCall = calls.at(-1);
    assert.ok(discardCall?.url.endsWith('/minds-tasks/discard'));
    assert.deepEqual(JSON.parse(String(discardCall?.init?.body)), { requestId: 'req_test' });
    const again = await api.discard(preparation.ref);
    assert.equal(again.disposition, 'not_live');
    assert.equal(calls.at(-1), discardCall, 'no second request for a released preparation');
  });

  it('maps memory evidence and reads settled result through an opaque task ref', async () => {
    const fetcher = async (url: string | URL | Request) => {
      const href = String(url);
      if (href.endsWith('/api/status')) {
        return json({ defaultWorkspaceId: 'wsp_private', studioMode: 'demo', studioPreflight: {} });
      }
      if (href.endsWith('/memories')) {
        return json({ memories: [{
          memoryId: 'mem_private',
          canonicalClaim: 'A retained fact.',
          subject: 'project.fact',
          type: 'project_state',
          status: 'active',
          scopePath: '/creator/sample',
          createdAt: '2026-08-27T01:00:00.000Z',
          epistemicMode: 'human_approved',
          evidenceSourceIds: ['src_private'],
          reviewContextSha256: { RETRACT: `sha256:${'c'.repeat(64)}` },
        }] });
      }
      if (href.endsWith('/minds-tasks?view=all&limit=20')) {
        return json({ tasks: [{
          actionState: 'settled_succeeded',
          resultRef: { kind: 'simulation', id: 'sim_private' },
          preparation: {
            actionId: 'acn_private',
            taskVariant: 'creation.continue_work',
            confirmedAt: '2026-08-27T01:01:00.000Z',
            renderedManifestSha256: `sha256:${'d'.repeat(64)}`,
            authorityHead: { lastEventHash: `sha256:${'e'.repeat(64)}` },
            canonicalProviderRequest: { privateInput: { brief: 'Exact request.' } },
          },
          latestAudit: {
            occurredAt: '2026-08-27T01:01:04.000Z',
            replySha256: `sha256:${'f'.repeat(64)}`,
          },
        }] });
      }
      if (href.endsWith('/minds-tasks/acn_private/result')) {
        return json({ result: {
          createdAt: '2026-08-27T01:01:04.000Z',
          result: { concepts: [{
            title: 'Draft A',
            description: 'A grounded draft.',
            respectsMemoryIds: ['mem_private'],
          }] },
        } });
      }
      throw new Error(`unexpected request ${href}`);
    };
    const api = createApi({ fetcher: fetcher as typeof fetch });
    await api.status();
    const [memory] = await api.memories();
    assert.ok(memory);
    assert.equal(memory.sources[0]?.visible.includes('src_'), false);
    assert.equal(memory.proof.receipt.copy, `sha256:${'c'.repeat(64)}`);
    // Provenance: a project-scoped memory has no lane (never a fake one).
    assert.equal(memory['project'], 'sample');
    assert.equal(memory['lane'], '');
    assert.equal(memory['kind'], 'project_state');
    assert.equal(memory['version'], 1);
    assert.equal(memory['whyKey'], 'memory.whyHumanApproved');
    const [task] = await api.tasks();
    assert.ok(task);
    assert.equal(task.outbound.brief, 'Exact request.');
    assert.equal('copy' in task, false);
    const result = await api.result(task.ref);
    assert.equal(result.draft.title, 'Draft A');
    assert.equal(result.memories[0]?.copy, 'mem_private');
  });
});
