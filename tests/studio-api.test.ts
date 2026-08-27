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
        return json({ cards: [{
          memoryId: 'mem_private',
          platform: 'linkedin_post',
          title: 'Continue the essay',
          scopePath: '/private/scope',
          state: 'ready',
          dependsOnPlatform: null,
          settlement: null,
          advancedBy: null,
          latestTask: null,
        }] });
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
      throw new Error(`unexpected request ${href}`);
    };
    const api = createApi({ fetcher: fetcher as typeof fetch });
    await api.status();
    const [card] = await api.cards();
    assert.ok(card);
    assert.equal('scopePath' in card, false);
    assert.match(card.ref, /^card-/u);
    const preparation = await api.prepareCard(card.ref);
    assert.equal(preparation.validators[0]?.ok, true);
    const sent = JSON.parse(String(calls.at(-1)?.init?.body)) as Record<string, unknown>;
    assert.equal(sent['scopePath'], '/private/scope');
    assert.equal((sent['selectedExactBindings'] as unknown[]).length, 1);
    assert.equal((sent['selectedParentBindings'] as unknown[]).length, 1);
  });
});
