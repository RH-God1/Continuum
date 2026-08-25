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
 */
import process from 'node:process';

const port = Number(
  process.argv[process.argv.indexOf('--port') + 1] ?? '8788',
);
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

const main = async (): Promise<void> => {
  const existing = await http('GET', '/memories');
  const activeSubjects = new Set(
    (existing.payload.memories as readonly { subject: string; status: string }[])
      .filter((memory) => memory.status === 'active')
      .map((memory) => memory.subject),
  );
  const seeded: string[] = [];
  for (const seed of SEEDS) {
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
      rationale: 'creator demo seed: owner-approved boundary/style/task record',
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
  const cards = await http('GET', '/creator-cards');
  console.log(
    JSON.stringify(
      {
        outcome: 'creator_demo_seeded',
        seeded,
        skippedExisting: SEEDS.length - seeded.length,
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
