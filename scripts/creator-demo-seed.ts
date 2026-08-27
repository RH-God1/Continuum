/**
 * Creator-demo seed (W3.2) — drives the REAL product path over HTTP against
 * a running dev instance: note capture (Proposal Gate) followed by human-role
 * review APPROVE, exactly the writes a person makes in the web surface. No
 * direct SQL, no schema additions; categories and open platform tasks are
 * data inside existing memory records:
 *
 *   preference     voice/style          constraint  hard rule
 *   mistake        rejected pattern     project_state  facts
 *   commitment     open-task:<platform>[:after=<platform>]  (the two cards)
 *
 * Idempotent: a subject that already has an active memory is skipped.
 *
 * `--with-followups` (scene 2, R3 W4) additionally seeds, all as the human:
 *   - the source excerpt memory (`source.artifact.excerpt`) the autonomous
 *     prepare reads its brief from;
 *   - a third card `open-task:newsletter_post:after=x_thread`;
 *   - a delegation grant letting the follow-up preparer SERVICE execute
 *     `creation.followup.prepare` under the project scope;
 *   - a constraint that FORBIDS autonomous preparation on the newsletter
 *     scope (the refusal beat);
 *   - two standing authorizations (`action.request`, human-confirmed):
 *     "prepare the X thread when it is due" and the same for the newsletter.
 * Everything is idempotent by id/effect key; nothing spends.
 */
import process from 'node:process';

const port = Number(
  process.argv[process.argv.indexOf('--port') + 1] ?? '8788',
);
const WITH_FOLLOWUPS = process.argv.includes('--with-followups');
// Phase G2: seeder provenance for every reviewed row (`pnpm up` passes `seeder:continuum.sample.v1`).
const RATIONALE = process.argv.includes('--rationale')
  ? (process.argv[process.argv.indexOf('--rationale') + 1] ?? 'creator-demo seed')
  : 'creator-demo seed';
const OPERATOR_ID = 'usr_00000000-0000-4000-8000-00000000d002';
const FOLLOWUP_PREPARER_ID = 'svc_00000000-0000-4000-8000-000000000102';
const FOLLOWUP_CAPABILITY = 'creation.followup.prepare';
const GRANT_ID = 'dlg_00000000-0000-4000-8000-00000000d0a1';
const CONSTRAINT_ID = 'cns_00000000-0000-4000-8000-00000000d0a2';
export const SOURCE_EXCERPT =
  '《海风与霓虹：一个创作者的连续性实验》（节选，供改写）\n这一周我把创作交给了一套会记账的系统：我说过的边界它记下来，我拒绝过的词它不再用，我关掉页面再打开，任务还在原地等我。它不神奇——它只是把「记忆」当成权威数据，把模型的每一次输出都当成待审的提案。每一次外发之前，它把要出门的每一条记忆列成清单，版本、哈希、一条不多。我按下确认，才有一次真正的调用。';
const WORKSPACE_ID = 'wsp_00000000-0000-4000-8000-00000000d001';
const BASE = `http://127.0.0.1:${String(port)}`;
const WS = `${BASE}/api/workspaces/${encodeURIComponent(WORKSPACE_ID)}`;
const PROJECT_SCOPE = '/creator/hong-kong-notes';

const http = async (
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
): Promise<{ readonly status: number; readonly payload: any }> => {
  const response = await fetch(`${WS}${path}`, {
    method,
    headers:
      body === undefined
        ? {}
        : { 'content-type': 'application/json', origin: BASE },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, payload: await response.json() };
};

interface Seed {
  readonly type: string;
  readonly subject: string;
  readonly claim: string;
  readonly scopePath: string;
}

const SEEDS: readonly Seed[] = [
  {
    type: 'preference',
    subject: 'voice.style',
    claim:
      '语气冷静、精确，第一人称；短句优先；先给事实，再给观点；不使用感叹号堆砌情绪。',
    scopePath: PROJECT_SCOPE,
  },
  {
    type: 'constraint',
    subject: 'claims.no-exaggeration',
    claim:
      '不得使用夸大或不可验证的宣传语；每一个能力表述都必须能指向一条可验证的记录或收据。',
    scopePath: PROJECT_SCOPE,
  },
  {
    type: 'mistake',
    subject: 'rejected.phrase.revolutionary',
    claim:
      '拒绝使用「革命性」及同类夸饰词（颠覆性、划时代、全网首个）；此前草稿因此被退回。',
    scopePath: PROJECT_SCOPE,
  },
  {
    type: 'project_state',
    subject: 'project.facts',
    claim:
      '长文《海风与霓虹：一个创作者的连续性实验》约 4200 字，记录在香港用本地记忆权威系统维持创作连续性的一周；核心事实：记忆是权威、模型只能提案、每次出站都有精确清单、重启不丢任务。',
    scopePath: PROJECT_SCOPE,
  },
  {
    type: 'commitment',
    subject: 'open-task:linkedin_post',
    claim:
      '把《海风与霓虹》改写为一条 LinkedIn 帖子：中文、第一人称、专业但不夸饰、折叠线以上完整可读。',
    scopePath: `${PROJECT_SCOPE}/tasks/linkedin_post`,
  },
  {
    type: 'commitment',
    subject: 'open-task:x_thread:after=linkedin_post',
    claim:
      '把《海风与霓虹》改写为一条 X thread（4–8 条，每条 ≤280 字符，首条必须独立成立）；此任务在 LinkedIn 帖子结算后开启。',
    scopePath: `${PROJECT_SCOPE}/tasks/x_thread`,
  },
];

const FOLLOWUP_SEEDS: readonly Seed[] = [
  {
    type: 'project_state',
    subject: 'source.artifact.excerpt',
    claim: SOURCE_EXCERPT,
    scopePath: PROJECT_SCOPE,
  },
  {
    type: 'commitment',
    subject: 'open-task:newsletter_post:after=x_thread',
    claim:
      '把《海风与霓虹》改写为一期 newsletter 段落（约 300 字，结尾给出一个可验证的事实句）；此任务在 X thread 结算后开启。',
    scopePath: `${PROJECT_SCOPE}/tasks/newsletter_post`,
  },
];

/** Two-step human declaration through the real gate (presentation → declare). */
const declare = async (record: Record<string, unknown>): Promise<string> => {
  const presented = await http('POST', '/agency/presentation', {
    record,
    kind: 'declared',
    changeSummary: null,
  });
  if (presented.status !== 200) {
    throw new Error(`agency presentation failed: ${JSON.stringify(presented.payload)}`);
  }
  const declared = await http('POST', '/agency/declare', {
    record,
    kind: 'declared',
    changeSummary: null,
    renderedContextSha256: presented.payload.renderedContextSha256,
  });
  if (declared.status !== 200 || declared.payload.outcome !== 'confirmed_executed') {
    throw new Error(`agency declare failed: ${JSON.stringify(declared.payload)}`);
  }
  return String(declared.payload.outcome);
};

/** The human's standing authorization: "prepare this follow-up when it is due". */
const authorizeFollowUp = async (scopePath: string): Promise<string> => {
  const body = {
    capabilityId: FOLLOWUP_CAPABILITY,
    params: { scopePath, selection: 'exact_and_parents' },
    goalId: null,
    taskId: null,
  };
  const presented = await http('POST', '/actions/presentation', body);
  if (presented.status !== 200) {
    throw new Error(`action presentation failed: ${JSON.stringify(presented.payload)}`);
  }
  const requested = await http('POST', '/actions/request', {
    ...body,
    renderedContextSha256: presented.payload.renderedContextSha256,
  });
  if (requested.status !== 200 || requested.payload.outcome !== 'confirmed_executed') {
    throw new Error(`action request failed: ${JSON.stringify(requested.payload)}`);
  }
  return String(requested.payload.result?.actionId ?? '');
};

const seedFollowUps = async (nowIso: string): Promise<Record<string, unknown>> => {
  const agency = await http('GET', '/agency');
  const grants = (agency.payload.grants as readonly { grantId: string }[]) ?? [];
  const constraints = (agency.payload.constraints as readonly { constraintId: string }[]) ?? [];
  const summary: Record<string, unknown> = {};
  if (!grants.some((grant) => grant.grantId === GRANT_ID)) {
    summary['grant'] = await declare({
      protocol: 'continuum.delegation-grant.v1',
      grantId: GRANT_ID,
      workspaceId: WORKSPACE_ID,
      grantedBy: OPERATOR_ID,
      granteePrincipalId: FOLLOWUP_PREPARER_ID,
      granteeKind: 'service',
      capabilityIds: [FOLLOWUP_CAPABILITY],
      scopePath: PROJECT_SCOPE,
      expiresAt: new Date(Date.parse(nowIso) + 7 * 24 * 3_600_000).toISOString(),
      maxUses: null,
      status: 'active',
      createdAt: nowIso,
    });
  } else summary['grant'] = 'existing';
  if (!constraints.some((constraint) => constraint.constraintId === CONSTRAINT_ID)) {
    summary['constraint'] = await declare({
      protocol: 'continuum.constraint-record.v1',
      constraintId: CONSTRAINT_ID,
      workspaceId: WORKSPACE_ID,
      statement: 'newsletter 段落不得由代理自主准备：这个平台我要亲自开气闸。',
      scope: {
        principalKinds: [],
        capabilityIds: [FOLLOWUP_CAPABILITY],
        capabilityPrefixes: [],
        scopePath: `${PROJECT_SCOPE}/tasks/newsletter_post`,
      },
      effect: 'forbid',
      machineCheck: { kind: 'verdict_cap', cap: 'FORBIDDEN' },
      exceptions: [],
      relations: [],
      intentId: null,
      evidenceMemoryIds: [],
      sourceEventId: null,
      status: 'active',
      supersedesConstraintId: null,
      declaredBy: OPERATOR_ID,
      createdAt: nowIso,
    });
  } else summary['constraint'] = 'existing';
  const actions = await http('GET', '/actions');
  const authorized = new Set(
    ((actions.payload.actions as readonly { effectKey: string; state: string }[]) ?? [])
      .filter((action) => action.state === 'authorized' || action.state === 'settled_succeeded')
      .map((action) => action.effectKey),
  );
  for (const platform of ['x_thread', 'newsletter_post']) {
    const scopePath = `${PROJECT_SCOPE}/tasks/${platform}`;
    const effectKey = `followup-prepare:${scopePath.split('/').filter(Boolean).join(':')}`;
    summary[`authorization:${platform}`] = authorized.has(effectKey)
      ? 'existing'
      : await authorizeFollowUp(scopePath);
  }
  return summary;
};

const main = async (): Promise<void> => {
  const existing = await http('GET', '/memories');
  const activeSubjects = new Set(
    (existing.payload.memories as readonly { subject: string; status: string }[])
      .filter((memory) => memory.status === 'active')
      .map((memory) => memory.subject),
  );
  const seeded: string[] = [];
  // Phase G2 · A1: the Sample lane needs the third lane (newsletter, after X) so
  // an approved proposal has somewhere to go — but NOT the standing follow-up
  // authorizations or the newsletter refusal; those are the owner's choices in
  // the product (AU2 grants, Memory boundaries).
  const WITH_NEWSLETTER_LANE = process.argv.includes('--with-newsletter-lane');
  const plan = WITH_FOLLOWUPS
    ? [...SEEDS, ...FOLLOWUP_SEEDS]
    : WITH_NEWSLETTER_LANE
      ? [...SEEDS, ...FOLLOWUP_SEEDS.filter((seed) => seed.subject.startsWith('open-task:newsletter_post'))]
      : SEEDS;
  for (const seed of plan) {
    if (activeSubjects.has(seed.subject)) continue;
    const noteBody = {
      claim: seed.claim,
      subject: seed.subject,
      type: seed.type,
      scopePath: seed.scopePath,
      note: null,
    };
    const presented = await http('POST', '/notes/presentation', noteBody);
    if (presented.status !== 200) {
      throw new Error(
        `note presentation failed for ${seed.subject}: ${JSON.stringify(presented.payload)}`,
      );
    }
    const captured = await http('POST', '/notes', {
      ...noteBody,
      renderedContextSha256: presented.payload.renderedContextSha256,
    });
    if (captured.status !== 200) {
      throw new Error(
        `note capture failed for ${seed.subject}: ${JSON.stringify(captured.payload)}`,
      );
    }
    const pending = await http('GET', '/pending');
    const candidate = (
      pending.payload.pending as readonly {
        memoryId: string;
        subject: string;
        version: number;
      }[]
    ).find((memory) => memory.subject === seed.subject);
    if (candidate === undefined) {
      throw new Error(`captured note never reached pending: ${seed.subject}`);
    }
    const reviewBody = {
      memoryId: candidate.memoryId,
      expectedVersion: candidate.version,
      action: 'APPROVE' as const,
      rationale: RATIONALE,
    };
    const reviewPresented = await http('POST', '/review/presentation', reviewBody);
    if (reviewPresented.status !== 200) {
      throw new Error(
        `review presentation failed for ${seed.subject}: ${JSON.stringify(reviewPresented.payload)}`,
      );
    }
    const approved = await http('POST', '/review', {
      ...reviewBody,
      renderedContextSha256: reviewPresented.payload.renderedContextSha256,
    });
    if (approved.status !== 200 || approved.payload.memory?.status !== 'active') {
      throw new Error(
        `review approve failed for ${seed.subject}: ${JSON.stringify(approved.payload)}`,
      );
    }
    seeded.push(seed.subject);
  }
  const followUps = WITH_FOLLOWUPS
    ? await seedFollowUps(new Date().toISOString())
    : null;
  const cards = await http('GET', '/creator-cards');
  console.log(
    JSON.stringify(
      {
        outcome: 'creator_demo_seeded',
        seeded,
        skippedExisting: plan.length - seeded.length,
        followUps,
        cards: cards.payload.cards,
      },
      null,
      2,
    ),
  );
};

main().catch((error: unknown) => {
  console.error(
    JSON.stringify({
      outcome: 'creator_demo_seed_failed',
      error: error instanceof Error ? error.message : String(error),
    }),
  );
  process.exit(1);
});
