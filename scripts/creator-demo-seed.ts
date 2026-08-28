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
 *     "prepare the X thread when it is due" and the same for the newsletter;
 *   - (rc7.1) the Phase-G2 continuity Authorization (class `prepare`) for each
 *     dependent lane — since 852c4df the follow-up preparer fires only for
 *     lanes such an Authorization covers; the newsletter lane is still refused
 *     at fire time by the constraint above (the scene's refusal beat).
 * Everything is idempotent by id/effect key/scope; nothing spends.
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
  `"Sea Breeze and Neon: A Creator's Continuity Experiment" (excerpt, for repurposing)\nThis week I handed my creative work to a system that keeps a ledger: it records the boundaries I state, it stops using the words I have rejected, and when I close the page and open it again the task is still waiting where I left it. It is not magic — it simply treats "memory" as authoritative data and treats every output of the model as a proposal awaiting review. Before anything leaves the machine, it lists every memory that is about to go out: version, hash, not one more. Only when I press confirm is there a single real call.`;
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
      'Calm, precise voice, first person; short sentences first; facts before opinions; no stacking exclamation marks for effect.',
    scopePath: PROJECT_SCOPE,
  },
  {
    type: 'constraint',
    subject: 'claims.no-exaggeration',
    claim:
      'Do not use exaggerated or unverifiable promotional claims; every capability statement must point to a verifiable record or receipt.',
    scopePath: PROJECT_SCOPE,
  },
  {
    type: 'mistake',
    subject: 'rejected.phrase.revolutionary',
    claim:
      'Reject "revolutionary" and similar hype words (disruptive, epoch-making, first-ever); an earlier draft was returned for this.',
    scopePath: PROJECT_SCOPE,
  },
  {
    type: 'project_state',
    subject: 'project.facts',
    claim:
      `The long-form piece "Sea Breeze and Neon: A Creator's Continuity Experiment" (about 4,200 characters) records one week of maintaining creative continuity in Hong Kong with a local memory-authority system; core facts: memory is the authority, the model can only propose, every outbound call has an exact manifest, tasks survive a restart.`,
    scopePath: PROJECT_SCOPE,
  },
  {
    type: 'commitment',
    subject: 'open-task:linkedin_post',
    claim:
      'Repurpose "Sea Breeze and Neon" as a LinkedIn post: English, first person, professional without hype, fully readable above the fold.',
    scopePath: `${PROJECT_SCOPE}/tasks/linkedin_post`,
  },
  {
    type: 'commitment',
    subject: 'open-task:x_thread:after=linkedin_post',
    claim:
      'Repurpose "Sea Breeze and Neon" as an X thread (4–8 posts, each ≤ 280 characters, the first post must stand on its own); this task opens after the LinkedIn post settles.',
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
      'Repurpose "Sea Breeze and Neon" as a newsletter paragraph (about 300 words, ending with one verifiable factual sentence); this task opens after the X thread settles.',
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
      statement: 'The newsletter paragraph must not be prepared autonomously by the agent: I open the airlock for this platform myself.',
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
  // rc7.1: the Phase-G2 Authorization object (what the Studio's lock button
  // writes) — the only input the preparer's lane filter and the proposal
  // validator accept (INV-1: no memory row can do this). One per dependent
  // lane; the route tolerates the standing requests recorded above.
  const continuity = await http('GET', '/continuity');
  const active = ((continuity.payload.authorizations as readonly { scopePath: string; class: string; status?: string }[]) ?? [])
    .filter((entry) => entry.class === 'prepare' && (entry.status ?? 'active') === 'active');
  for (const platform of ['x_thread', 'newsletter_post']) {
    const scopePath = `${PROJECT_SCOPE}/tasks/${platform}`;
    if (active.some((entry) => entry.scopePath === scopePath)) {
      summary[`continuityAuthorization:${platform}`] = 'existing';
      continue;
    }
    const granted = await http('POST', '/continuity/authorizations', {
      scopePath,
      class: 'prepare',
      expiresAt: new Date(Date.parse(nowIso) + 7 * 24 * 3_600_000).toISOString(),
      maxPerDay: 3,
    });
    if (granted.status !== 200) {
      throw new Error(`continuity authorization failed for ${platform}: ${JSON.stringify(granted.payload)}`);
    }
    summary[`continuityAuthorization:${platform}`] = String(granted.payload.authorization?.authorizationId ?? 'granted');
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
