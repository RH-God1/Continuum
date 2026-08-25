import type { MemoryRecord } from '@continuum/contracts';
import { sha256CanonicalJson, type JsonValue } from '@continuum/memory-kernel';
import { describe, expect, it } from 'vitest';

import {
  CREATION_CONTEXT_TEMPLATE_PROTOCOL,
  CREATION_CONTEXT_TEMPLATE_VERSION,
  buildCreationContext,
  creationPlatformContract,
  deriveCreationPlatform,
} from '../src/creation-context-template.js';

const id = (n: number): string =>
  `mem_00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const WORKSPACE = 'wsp_00000000-0000-4000-8000-000000000001';

const record = (
  n: number,
  type: MemoryRecord['type'],
  subject: string,
  claim: string,
): MemoryRecord => ({
  protocol: 'continuum.memory-record.v1',
  memoryId: id(n),
  workspaceId: WORKSPACE,
  type,
  status: 'active',
  subject,
  canonicalClaim: claim,
  conflictKey: `${type}:${subject}`,
  scopePath: '/creator/demo',
  epistemicMode: 'human_approved',
  validFrom: '2026-08-20T00:00:00.000Z',
  supersedes: [],
  version: 1,
  createdAt: '2026-08-20T00:00:00.000Z',
  updatedAt: '2026-08-20T00:00:00.000Z',
});

const demoRecords = [
  record(1, 'preference', 'voice.style', '冷静、精确、第一人称；短句优先'),
  record(2, 'constraint', 'claims.no-exaggeration', '不得使用夸大宣传语'),
  record(3, 'mistake', 'rejected.phrase.revolutionary', '拒绝使用「革命性」及同类词'),
  record(4, 'project_state', 'project.facts', '长文主题是香港创作者的连续性记忆'),
  record(5, 'commitment', 'open-task:linkedin_post', '把长文改写为一条 LinkedIn 帖子'),
];

describe('creation context-assembly template', () => {
  it('derives the platform from the task scope path and falls back generically', () => {
    expect(deriveCreationPlatform('/creator/demo/tasks/linkedin_post')).toBe(
      'linkedin_post',
    );
    expect(deriveCreationPlatform('/creator/demo/tasks/x_thread/')).toBe(
      'x_thread',
    );
    expect(deriveCreationPlatform('/creator/demo')).toBeNull();
    expect(creationPlatformContract('linkedin_post').platform).toBe(
      'linkedin_post',
    );
    expect(creationPlatformContract('unknown_platform').platform).toBe(
      'unspecified',
    );
    expect(creationPlatformContract(null).platform).toBe('unspecified');
  });

  it('groups selected memories by category as data and frames hard rules', () => {
    const context = buildCreationContext({
      workspaceId: WORKSPACE,
      brief: '继续这篇长文的平台改写。',
      scopePath: '/creator/demo/tasks/x_thread',
      selectedRecords: demoRecords,
    }) as Record<string, unknown>;
    expect(context['protocol']).toBe(CREATION_CONTEXT_TEMPLATE_PROTOCOL);
    expect(context['templateVersion']).toBe(CREATION_CONTEXT_TEMPLATE_VERSION);
    expect(context['platform']).toBe('x_thread');
    const contract = context['platformContract'] as Record<string, unknown>;
    expect(contract['platform']).toBe('x_thread');
    expect((context['voiceAndStyle'] as unknown[]).length).toBe(1);
    const hard = context['hardConstraints'] as Record<string, unknown>;
    expect(String(hard['framing'])).toMatch(/MUST satisfy/u);
    expect((hard['entries'] as unknown[]).length).toBe(1);
    const prohibited = context['prohibitedPatterns'] as Record<string, unknown>;
    expect(String(prohibited['framing'])).toMatch(/MUST NOT/u);
    expect(
      (prohibited['entries'] as readonly Record<string, unknown>[])[0]?.[
        'subject'
      ],
    ).toBe('rejected.phrase.revolutionary');
    expect((context['projectFacts'] as unknown[]).length).toBe(1);
    expect((context['openTasks'] as unknown[]).length).toBe(1);
    expect((context['additionalContext'] as unknown[]).length).toBe(0);
    const output = context['outputContract'] as Record<string, unknown>;
    expect(output['concepts']).toBe(3);
  });

  it('renders deterministically: identical inputs hash identically, any input change changes the hash', () => {
    const input = {
      workspaceId: WORKSPACE,
      brief: '继续这篇长文的平台改写。',
      scopePath: '/creator/demo/tasks/linkedin_post',
      selectedRecords: demoRecords,
    };
    const first = sha256CanonicalJson(
      buildCreationContext(input) as unknown as JsonValue,
    );
    const second = sha256CanonicalJson(
      buildCreationContext(input) as unknown as JsonValue,
    );
    expect(first).toBe(second);
    const corrected = sha256CanonicalJson(
      buildCreationContext({
        ...input,
        selectedRecords: [
          ...demoRecords,
          record(6, 'mistake', 'corrected.tone', '语气修正：删除口号式结尾'),
        ],
      }) as unknown as JsonValue,
    );
    expect(corrected).not.toBe(first);
  });
});
