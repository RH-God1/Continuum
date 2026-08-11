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
import { ContinuumSQLiteStore } from '@continuum/storage-sqlite';

import {
  PersonalTrustLensController,
  type BazaarTrustLensPort,
  type PersonalTrustLensExplanationProvider,
} from '../src/index.js';

const prefixedId = (prefix: string, seed: number): string =>
  `${prefix}_00000000-0000-4000-8000-${String(seed).padStart(12, '0')}`;
const digest = (value: string): `sha256:${string}` =>
  `sha256:${sha256Utf8(value)}`;

const WORKSPACE_ID = prefixedId('wsp', 1);
const T0 = '2026-08-08T14:00:00.000Z';
const T1 = '2026-08-08T14:01:00.000Z';
const ALIAS = 'ctm-00000000000000000000-explanation';

const summary: BazaarSearchItem = {
  kind: 'app',
  id: 'github',
  name: 'GitHub',
  description: 'Inspect and act on repositories.',
  provider: 'Minds',
  tier: 'official',
  source: 'public-bazaar',
  version: '1',
  createdAt: null,
  equippedCount: 10,
  declaredToolCount: 2,
};

class FakeBazaar implements BazaarTrustLensPort {
  inspections = 0;

  async searchApps() {
    return { totalCount: 1, page: 1, pageSize: 20, items: [summary] };
  }

  async searchSkills() {
    return { totalCount: 0, page: 1, pageSize: 20, items: [] };
  }

  async inspectApp(): Promise<BazaarCandidate> {
    this.inspections += 1;
    return {
      ...summary,
      authType: 'oauth',
      approvedCatalogField: true,
      minCoreVersion: null,
      tools: [
        {
          name: 'list_repositories',
          slug: 'list-repositories',
          description: 'List repositories available to the account.',
          method: 'GET',
        },
        {
          name: 'create_issue',
          slug: 'create-issue',
          description: 'Create an issue in a repository.',
          method: 'POST',
        },
      ],
      toolSurface: 'observed',
      normalizationIssues: [],
      sourceEndpoint: `/v1/bazaar/apps/github?observation=${String(this.inspections)}`,
      observedAt: new Date(Date.parse(T0) + this.inspections * 1_000).toISOString(),
    };
  }

  async inspectSkill(): Promise<BazaarCandidate> {
    throw new Error('unexpected skill inspection');
  }
}

class FakeExplanationProvider implements PersonalTrustLensExplanationProvider {
  calls = 0;

  async explain(context: PersonalTrustLensContext) {
    this.calls += 1;
    const evidenceId = [
      ...context.evidence.observed,
      ...context.evidence.inferred,
      ...context.evidence.unknown,
    ][0]?.id;
    if (evidenceId === undefined) throw new Error('fixture expected evidence');
    const explanation = {
      protocol: 'continuum.personal-trust-lens-explanation.v1' as const,
      candidateId: context.candidate.id,
      candidateFingerprint: context.candidate.observableSurfaceFingerprint,
      summary: 'Useful for repository inspection; mutation needs an explicit condition.',
      fit: 'conditional_fit' as const,
      recommendation: 'equip_only_with_conditions' as const,
      benefits: [
        {
          text: 'The read surface supports repository inspection.',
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
      cognitionBalanceBefore: 50,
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
        cognitionBalanceBefore: 50,
        errorCode: null,
        occurredAt: T1,
      },
    };
  }
}

const stores: ContinuumSQLiteStore[] = [];
afterEach(() => {
  for (const store of stores.splice(0)) store.close();
});

const request = (seed: number) => ({
  requestId: prefixedId('req', seed),
  workspaceId: WORKSPACE_ID,
  kind: 'app' as const,
  candidateId: 'github',
  question: 'Is this candidate a fit for a read-mostly workflow?',
  selectedMemoryIds: [],
  operatorContext: ['Do not publish or mutate without another confirmation.'],
  askedAt: T0,
});

describe('Personal Trust Lens controller', () => {
  it('prepares an exact egress, commits once, and replays without a second call', async () => {
    const store = ContinuumSQLiteStore.open({
      databasePath: ':memory:',
      allowInMemory: true,
    });
    stores.push(store);
    const bazaar = new FakeBazaar();
    const provider = new FakeExplanationProvider();
    const controller = new PersonalTrustLensController({ store, bazaar, provider });

    const page = await controller.search('app', 'github');
    expect(page.items).toEqual([summary]);
    const input = request(1);
    const prepared = await controller.prepare(input, summary);
    if (prepared.disposition !== 'prepared') throw new Error('expected preparation');
    expect(prepared.egressManifest.activeMemoryIds).toEqual([]);
    expect(prepared.egressManifest.operatorContextIds).toEqual([
      'ctx.operator.001',
    ]);
    expect(prepared.presentation.effect).toBe('one_minds_explanation_call');

    const explained = await controller.explain(
      {
        ...input,
        payloadSha256: prepared.egressManifest.payloadSha256,
        renderedContextSha256: prepared.renderedContextSha256,
      },
      summary,
    );
    expect(explained.disposition).toBe('explained');
    expect(provider.calls).toBe(1);
    expect(store.status().trustLensExplanationCount).toBe(1);
    expect(store.status().mindsAuditCount).toBe(1);

    const replayed = await controller.explain(
      {
        ...input,
        payloadSha256: prepared.egressManifest.payloadSha256,
        renderedContextSha256: prepared.renderedContextSha256,
      },
      summary,
    );
    expect(replayed.disposition).toBe('replayed');
    expect(replayed.report).toBeNull();
    expect(provider.calls).toBe(1);
    expect(store.status().trustLensExplanationCount).toBe(1);
    await expect(
      controller.prepare({ ...input, question: 'Different question' }),
    ).rejects.toThrow(/identity drift/u);
  });

  it('rejects stale confirmation and non-authoritative memory selection before spend', async () => {
    const store = ContinuumSQLiteStore.open({
      databasePath: ':memory:',
      allowInMemory: true,
    });
    stores.push(store);
    const bazaar = new FakeBazaar();
    const provider = new FakeExplanationProvider();
    const controller = new PersonalTrustLensController({ store, bazaar, provider });
    const input = request(2);
    const prepared = await controller.prepare(input, summary);
    if (prepared.disposition !== 'prepared') throw new Error('expected preparation');
    await expect(
      controller.explain(
        {
          ...input,
          payloadSha256: digest('forged'),
          renderedContextSha256: prepared.renderedContextSha256,
        },
        summary,
      ),
    ).rejects.toThrow(/confirmation is stale/u);
    expect(provider.calls).toBe(0);
    expect(store.status().trustLensExplanationCount).toBe(0);

    await expect(
      controller.prepare({
        ...request(3),
        selectedMemoryIds: [prefixedId('mem', 999)],
      }),
    ).rejects.toThrow(/not active human-approved memory/u);
    expect(provider.calls).toBe(0);
  });
});
