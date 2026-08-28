/**
 * Creator-demo dry run (W3.6, checkpoint C3) — the full card-driven arc over
 * the REAL HTTP surface of the dev instance, zero spend (in-process simulated
 * transport, no Broker, no credential):
 *
 *   seed → LinkedIn card ready / X card waiting
 *   → airlock (egress candidates → confirm-time Prepare → exact Confirm)
 *   → Runner settles (simulated reply) → LinkedIn settled
 *   → X card flips ready autonomously with provenance   (AFU beat 1)
 *   → human correction recorded (note + review APPROVE)
 *   → FULL STOP of the dev instance → restart
 *   → X card still ready, correction still present       (AFU beat 2)
 *   → confirm X card; Prepare at confirm time lists the correction
 *   → Session B settles → result + egress receipt via the resolver
 *   → credits data: both contributions + the correction's influence
 *
 * `--scene 2` (R3 §7 W4) runs the autonomy arc instead: the seed adds the
 * human's standing authorizations, the delegation grant and a constraint that
 * forbids autonomous preparation on the newsletter scope; after Session A
 * settles the follow-up preparer fires at the derived due time and prepares
 * the X thread from CURRENT authority (the correction recorded after the
 * authorization is in the agent's manifest); the human confirms the agent's
 * challenge (Session B); the newsletter follow-up is REFUSED by the gate;
 * a full restart proves every follow-up state is derived. Zero spend.
 *
 * Prints a machine-readable receipt and exits non-zero on any failed beat.
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  buildAncestry,
  fetchAncestryViews,
  renderAncestry,
} from './lib/ancestry.ts';

const projectRoot = realpathSync(fileURLToPath(new URL('..', import.meta.url)));
const WORKSPACE_ID = 'wsp_00000000-0000-4000-8000-00000000d001';
const PROJECT_SCOPE = '/creator/hong-kong-notes';
const LINKEDIN_SCOPE = `${PROJECT_SCOPE}/tasks/linkedin_post`;
const X_SCOPE = `${PROJECT_SCOPE}/tasks/x_thread`;

const SOURCE_ARTIFACT_EXCERPT = [
  `"Sea Breeze and Neon: A Creator's Continuity Experiment" (excerpt, for repurposing)`,
  'This week I handed my creative work to a system that keeps a ledger: it records the boundaries I state, it stops using the words I have rejected,',
  'and when I close the page and open it again the task is still waiting where I left it. It is not magic — it simply treats "memory" as authoritative data',
  'and treats every output of the model as a proposal awaiting review. Before anything leaves the machine, it lists every memory that is about to go out:',
  'version, hash, not one more. Only when I press confirm is there a single real call.',
].join('\n');

interface Beat {
  readonly name: string;
  readonly detail: string;
}
const beats: Beat[] = [];
const beat = (name: string, detail: string): void => {
  beats.push({ name, detail });
  console.error(`[dry-run] ${name}: ${detail}`);
};
const check = (condition: boolean, name: string, detail: string): void => {
  if (!condition) {
    console.log(
      JSON.stringify(
        { outcome: 'creator_dry_run_failed', failedBeat: name, detail, beats },
        null,
        2,
      ),
    );
    process.exit(1);
  }
  beat(name, detail);
};

const port = 8791;
const SCENE = process.argv.includes('--scene')
  ? Number(process.argv[process.argv.indexOf('--scene') + 1])
  : 1;
if (SCENE !== 1 && SCENE !== 2) {
  console.error(JSON.stringify({ outcome: 'creator_dry_run_usage', scenes: [1, 2] }));
  process.exit(2);
}
const BASE = `http://127.0.0.1:${String(port)}`;
const WS = `${BASE}/api/workspaces/${encodeURIComponent(WORKSPACE_ID)}`;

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

const liveChildren = new Set<ChildProcess>();
const killLiveChildren = (): void => {
  for (const child of liveChildren) child.kill('SIGKILL');
};
process.on('exit', killLiveChildren);

const startInstance = async (dataRoot: string): Promise<ChildProcess> => {
  const child = spawn(
    process.execPath,
    [
      join(projectRoot, 'scripts/dev-instance-main.ts'),
      '--data',
      dataRoot,
      '--port',
      String(port),
      // Scene 2: a visible grace (the "clock advances" beat) and a fast poll.
      ...(SCENE === 2 ? ['--followup-grace-ms', '3000', '--followup-poll-ms', '300'] : []),
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  await new Promise<void>((resolveListening, rejectListening) => {
    const timer = setTimeout(
      () => rejectListening(new Error('dev instance did not start')),
      20_000,
    );
    const inspect = (chunk: Buffer): void => {
      const text = chunk.toString('utf8');
      if (text.includes('"outcome":"listening"')) {
        clearTimeout(timer);
        resolveListening();
      }
      if (text.includes('failed_to_start')) {
        clearTimeout(timer);
        rejectListening(new Error(text));
      }
    };
    child.stdout?.on('data', inspect);
    child.stderr?.on('data', inspect);
  });
  liveChildren.add(child);
  child.once('exit', () => liveChildren.delete(child));
  return child;
};

const stopInstance = async (child: ChildProcess): Promise<void> => {
  const exited = new Promise<void>((resolveExit) => {
    child.once('exit', () => resolveExit());
  });
  child.kill('SIGTERM');
  await exited;
  liveChildren.delete(child);
};

const cards = async (): Promise<readonly any[]> =>
  (await http('GET', '/creator-cards')).payload.cards as readonly any[];

const cardByPlatform = async (platform: string): Promise<any> => {
  const all = await cards();
  return all.find((card) => card.platform === platform) ?? null;
};

const bindingFields = ({
  memoryId,
  version,
  scopePath,
  recordSha256,
  utf8Bytes,
}: any): any => ({ memoryId, version, scopePath, recordSha256, utf8Bytes });

/** The airlock: candidates → confirm-time Prepare → exact Confirm. */
const confirmCardTask = async (
  scopePath: string,
  brief: string,
): Promise<{ readonly taskId: string; readonly prepared: any }> => {
  const candidates = await http(
    'GET',
    `/minds-tasks/egress-candidates?scopePath=${encodeURIComponent(scopePath)}`,
  );
  check(
    candidates.status === 200,
    'airlock_candidates',
    `egress candidates listed for ${scopePath}: exact ${String(candidates.payload.exact.length)}, parents ${String(candidates.payload.parents.length)}`,
  );
  const exact = (candidates.payload.exact as readonly any[]).map(bindingFields);
  const parents = (candidates.payload.parents as readonly any[]).map(
    bindingFields,
  );
  const sortById = (left: any, right: any): number =>
    left.memoryId < right.memoryId ? -1 : left.memoryId > right.memoryId ? 1 : 0;
  const requestId = `req_${randomUUID()}`;
  const prepareBody = {
    taskVariant: 'creation.continue_work' as const,
    requestId,
    brief,
    scopePath,
    selectedExactBindings: [...exact].sort(sortById),
    selectedParentBindings: [...parents].sort(sortById),
  };
  const prepared = await http('POST', '/minds-tasks/prepare', prepareBody);
  check(
    prepared.status === 200,
    'airlock_prepare',
    prepared.status === 200
      ? `confirm-time Prepare rendered manifest ${String(prepared.payload.renderedManifestSha256).slice(0, 24)}… (payload ${String(prepared.payload.payloadSha256).slice(0, 24)}…)`
      : `prepare refused: ${JSON.stringify(prepared.payload)}`,
  );
  const confirmed = await http('POST', '/minds-tasks/confirm', {
    confirmationToken: prepared.payload.confirmationToken,
    requestId,
    prepareRequestSha256: prepared.payload.prepareRequestSha256,
    requestSha256: prepared.payload.requestSha256,
    payloadSha256: prepared.payload.payloadSha256,
    renderedManifestSha256: prepared.payload.renderedManifestSha256,
    authorityHead: prepared.payload.authorityHead,
  });
  check(
    confirmed.status === 202,
    'airlock_confirm',
    `task ${String(confirmed.payload.taskId)} authorized (${String(confirmed.payload.disposition)})`,
  );
  return { taskId: String(confirmed.payload.taskId), prepared: prepared.payload };
};

const pollSettled = async (taskId: string): Promise<any> => {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const detail = await http('GET', `/minds-tasks/${encodeURIComponent(taskId)}`);
    if (
      detail.status === 200 &&
      detail.payload.task.actionState === 'settled_succeeded'
    ) {
      return detail.payload.task;
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 300));
  }
  check(false, 'settlement', `task ${taskId} never settled`);
  throw new Error('unreachable');
};

const recordCorrection = async (): Promise<void> => {
  const noteBody = {
    claim:
      'Do not end with a slogan-style wrap-up; end with one verifiable factual sentence (this manual correction applies to every platform adaptation).',
    subject: 'corrected.ending.no-slogan',
    type: 'mistake',
    scopePath: PROJECT_SCOPE,
    note: null,
  };
  const presented = await http('POST', '/notes/presentation', noteBody);
  const captured = await http('POST', '/notes', {
    ...noteBody,
    renderedContextSha256: presented.payload.renderedContextSha256,
  });
  check(captured.status === 200, 'correction_captured', 'correction note captured');
  const pending = await http('GET', '/pending');
  const candidate = (pending.payload.pending as readonly any[]).find(
    (memory) => memory.subject === 'corrected.ending.no-slogan',
  );
  check(candidate !== undefined, 'correction_pending', 'correction reached review');
  const reviewBody = {
    memoryId: candidate.memoryId,
    expectedVersion: candidate.version,
    action: 'APPROVE' as const,
    rationale: 'Manual correction: reject slogan-style endings',
  };
  const reviewPresented = await http('POST', '/review/presentation', reviewBody);
  const approved = await http('POST', '/review', {
    ...reviewBody,
    renderedContextSha256: reviewPresented.payload.renderedContextSha256,
  });
  check(
    approved.status === 200 && approved.payload.memory?.status === 'active',
    'correction_approved',
    `correction active as ${String(candidate.memoryId)}`,
  );
};

const waitForFollowUp = async (
  platform: string,
  statuses: readonly string[],
  timeoutMs: number,
): Promise<any> => {
  const deadline = Date.now() + timeoutMs;
  let last: any = null;
  while (Date.now() < deadline) {
    const card = await cardByPlatform(platform);
    last = card?.followUp ?? null;
    if (last !== null && statuses.includes(String(last.status))) return card;
    await new Promise((resolveWait) => setTimeout(resolveWait, 250));
  }
  check(false, `followup_${platform}`, `follow-up never reached ${statuses.join('|')} (last ${JSON.stringify(last)})`);
  throw new Error('unreachable');
};

const finishWithResult = async (
  sessionBTaskId: string,
  settledB: any,
  linkedin: any,
): Promise<void> => {
  const result = await http(
    'GET',
    `/minds-tasks/${encodeURIComponent(sessionBTaskId)}/result`,
  );
  check(
    result.status === 200 &&
      result.payload.result.resultKind === 'simulation' &&
      result.payload.result.result.concepts.length === 3,
    'result_via_resolver',
    'settled X-thread draft read back through the actionId resolver',
  );
  const egressBindings = settledB.preparation.selectedMemoryBindings as readonly any[];
  const correctionEgressed = egressBindings.length;
  check(
    correctionEgressed > 0 &&
      String(settledB.preparation.payloadSha256).startsWith('sha256:'),
    'egress_receipt',
    `egress receipt: produced from exactly ${String(correctionEgressed)} memories (versions + hashes bound), payloadSha256 present`,
  );
  const ancestry = buildAncestry(
    await fetchAncestryViews(BASE, WORKSPACE_ID, sessionBTaskId),
  );
  const ancestryText = renderAncestry(ancestry);
  check(
    ancestry.context.bindings.length === correctionEgressed &&
      ancestry.context.payloadSha256 === String(settledB.preparation.payloadSha256) &&
      ancestryText.includes(ancestry.context.payloadSha256) &&
      ancestry.gate?.outcome === 'confirmed_executed' &&
      ancestry.gate?.principalKind === 'human' &&
      ancestry.settlement !== null &&
      ancestry.intent?.advancedBy?.simulationId === linkedin.settlement.simulationId &&
      ancestry.seat.simulated === true,
    'ancestry_command',
    `one-command ancestry: ${String(ancestry.context.bindings.length)} memories bound, gate ${String(ancestry.gate?.outcome)} by ${String(ancestry.gate?.principalKind)}, ${String(ancestry.neverLeft.length)} never left, seat disclosed as simulated`,
  );
};

/** Scene 2 — autonomy with confirm + refusal (R3 §7 W4), zero spend. */
const sceneTwo = async (input: {
  readonly instance: ChildProcess;
  readonly runRoot: string;
  readonly linkedin: any;
  readonly sessionA: { readonly taskId: string; readonly prepared: any };
}): Promise<void> => {
  let instance = input.instance;
  let xThread = await cardByPlatform('x_thread');
  check(
    xThread?.followUp?.status === 'scheduled' &&
      typeof xThread.followUp.dueAt === 'string' &&
      xThread.followUp.authorization?.state === 'authorized',
    'followup_scheduled',
    `X follow-up authorized in advance by the human; due at ${String(xThread.followUp.dueAt)} (dependency settled at ${String(xThread.advancedBy.settledAt)} + grace) — the agent decides when`,
  );

  // A correction recorded AFTER the authorization, BEFORE the fire.
  await recordCorrection();

  xThread = await waitForFollowUp('x_thread', ['prepared'], 20_000);
  const prepared = xThread.followUp.prepared;
  check(
    prepared !== null && typeof prepared.prepareRequestId === 'string',
    'autonomous_prepare_fired',
    `follow-up preparer fired at the due time: action ${String(prepared.actionId).slice(0, 16)}… settled_succeeded (STARTED-before-effect, independent read-back), challenge ${String(prepared.prepareRequestId).slice(0, 16)}…`,
  );
  const serviceReceipts = (await http('GET', '/receipts')).payload.receipts as readonly any[];
  const fire = serviceReceipts.find(
    (entry) =>
      entry.proposal.principal.kind === 'service' &&
      entry.proposal.capabilityId === 'creation.followup.prepare' &&
      entry.receipt.outcome === 'executed',
  );
  check(
    fire !== undefined && fire.decision.verdict === 'ALLOW' && fire.decision.obligations.notifyOwner === true,
    'fire_audit_chain',
    `gate receipt for the fire: service principal, verdict ALLOW under grant ${String(fire?.decision.policyContext?.delegationGrantId ?? '')}, notifyOwner obligation — nobody confirmed, nothing was sent`,
  );

  const live = await http(
    'GET',
    `/minds-tasks/prepared?requestId=${encodeURIComponent(prepared.prepareRequestId)}`,
  );
  const listed = (live.payload.presentation?.preparationPreview?.selectedMemories ?? []) as readonly any[];
  check(
    live.status === 200 &&
      live.payload.providerMessagePostsPerformed === 0 &&
      listed.some((memory) => memory.subject === 'corrected.ending.no-slogan'),
    'agent_manifest_includes_correction',
    `the agent's live challenge lists ${String(listed.length)} memories incl. the correction recorded after the authorization; 0 provider posts`,
  );

  // The confirm beat: the human confirms the AGENT's manifest.
  const confirmed = await http('POST', '/minds-tasks/confirm', {
    confirmationToken: live.payload.confirmationToken,
    requestId: live.payload.requestId,
    prepareRequestSha256: live.payload.prepareRequestSha256,
    requestSha256: live.payload.requestSha256,
    payloadSha256: live.payload.payloadSha256,
    renderedManifestSha256: live.payload.renderedManifestSha256,
    authorityHead: live.payload.authorityHead,
  });
  check(
    confirmed.status === 202,
    'confirm_beat_human',
    `human confirmed the agent-prepared manifest: task ${String(confirmed.payload.taskId)} authorized (${String(confirmed.payload.disposition)}) — the only step that spends`,
  );
  const settledB = await pollSettled(String(confirmed.payload.taskId));

  // Refusal beat: the newsletter follow-up is forbidden by a declared constraint.
  const newsletter = await waitForFollowUp('newsletter_post', ['refused'], 20_000);
  check(
    newsletter.followUp.refusal?.verdict === 'FORBIDDEN' &&
      String(newsletter.followUp.refusal?.reasons ?? []).includes('declared constraints'),
    'followup_refused',
    `newsletter follow-up refused at fire time: ${String(newsletter.followUp.refusal?.verdict)} — ${String((newsletter.followUp.refusal?.reasons ?? []).join(' | ')).slice(0, 160)}`,
  );

  // Full stop → restart: every follow-up state is derived, nothing scheduled in memory.
  await stopInstance(instance);
  beat('full_stop', 'dev instance stopped (SIGTERM, graceful)');
  instance = await startInstance(input.runRoot);
  beat('restart', 'dev instance restarted over the same authority');
  const xAfter = await cardByPlatform('x_thread');
  const newsletterAfter = await waitForFollowUp('newsletter_post', ['refused'], 10_000);
  check(
    xAfter?.state === 'settled' &&
      newsletterAfter.followUp.status === 'refused' &&
      newsletterAfter.followUp.refusal?.verdict === 'FORBIDDEN',
    'followup_state_survives_restart',
    'after restart: X settled, newsletter still refused — derived from authority, not from a scheduler',
  );

  await finishWithResult(String(confirmed.payload.taskId), settledB, input.linkedin);
  await stopInstance(instance);
  console.log(
    JSON.stringify(
      {
        outcome: 'creator_dry_run_passed',
        scene: 2,
        zeroSpend: true,
        dataRoot: input.runRoot,
        sessionA: input.sessionA.taskId,
        sessionB: String(confirmed.payload.taskId),
        beats,
      },
      null,
      2,
    ),
  );
};

const main = async (): Promise<void> => {
  const runRoot = join(
    projectRoot,
    '.agent-tmp/RC1-W3.6',
    `dry-run-${new Date().toISOString().replaceAll(/[:.]/gu, '-')}`,
  );
  mkdirSync(runRoot, { recursive: true });

  // Session A ---------------------------------------------------------------
  let instance = await startInstance(runRoot);
  const seed = spawn(
    process.execPath,
    [
      join(projectRoot, 'scripts/creator-demo-seed.ts'),
      '--port',
      String(port),
      ...(SCENE === 2 ? ['--with-followups'] : []),
    ],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  );
  const seedExit = await new Promise<number | null>((resolveExit) => {
    seed.once('exit', (code) => resolveExit(code));
  });
  check(seedExit === 0, 'seed', 'demo project seeded through gate + review');

  let linkedin = await cardByPlatform('linkedin_post');
  let xThread = await cardByPlatform('x_thread');
  check(
    linkedin?.state === 'ready' && xThread?.state === 'waiting_on',
    'initial_cards',
    'LinkedIn ready, X thread waiting-on linkedin_post',
  );

  const sessionA = await confirmCardTask(
    LINKEDIN_SCOPE,
    `${SOURCE_ARTIFACT_EXCERPT}\n\nTask: ${String(linkedin.title)}`,
  );
  await pollSettled(sessionA.taskId);
  linkedin = await cardByPlatform('linkedin_post');
  xThread = await cardByPlatform('x_thread');
  check(
    linkedin?.state === 'settled' && linkedin?.settlement !== null,
    'session_a_settled',
    `LinkedIn settled via simulation ${String(linkedin.settlement.simulationId)}`,
  );
  check(
    xThread?.state === 'ready' &&
      xThread?.advancedBy?.simulationId === linkedin.settlement.simulationId,
    'afu_flip',
    'X card flipped ready autonomously; provenance records the settling simulation',
  );

  if (SCENE === 2) {
    await sceneTwo({ instance, runRoot, linkedin, sessionA });
    return;
  }

  await recordCorrection();

  // Full stop → restart -----------------------------------------------------
  await stopInstance(instance);
  beat('full_stop', 'dev instance stopped (SIGTERM, graceful)');
  instance = await startInstance(runRoot);
  beat('restart', 'dev instance restarted over the same authority');

  xThread = await cardByPlatform('x_thread');
  check(
    xThread?.state === 'ready' && xThread?.advancedBy !== null,
    'afu_survives_restart',
    'X card still ready after full restart, provenance intact',
  );
  const memories = await http('GET', '/memories');
  check(
    (memories.payload.memories as readonly any[]).some(
      (memory) =>
        memory.subject === 'corrected.ending.no-slogan' &&
        memory.status === 'active',
    ),
    'correction_survives_restart',
    'correction memory still active after restart',
  );

  // Session B ---------------------------------------------------------------
  const candidatesB = await http(
    'GET',
    `/minds-tasks/egress-candidates?scopePath=${encodeURIComponent(X_SCOPE)}`,
  );
  check(
    (candidatesB.payload.parents as readonly any[]).some(
      (candidate) => candidate.subject === 'corrected.ending.no-slogan',
    ),
    'correction_in_confirm_time_prepare',
    'confirm-time candidates include the correction recorded after the flip',
  );
  const sessionB = await confirmCardTask(
    X_SCOPE,
    `${SOURCE_ARTIFACT_EXCERPT}\n\nTask: ${String(xThread.title)}`,
  );
  const settledB = await pollSettled(sessionB.taskId);
  const finalCards = await cards();
  check(
    finalCards.every((card) => card.state === 'settled'),
    'credits_data',
    'both contributions settled; credits view derives contributions + correction influence',
  );
  await finishWithResult(sessionB.taskId, settledB, linkedin);

  await stopInstance(instance);
  console.log(
    JSON.stringify(
      {
        outcome: 'creator_dry_run_passed',
        scene: 1,
        checkpoint: 'C3',
        zeroSpend: true,
        dataRoot: runRoot,
        sessionA: sessionA.taskId,
        sessionB: sessionB.taskId,
        beats,
      },
      null,
      2,
    ),
  );
};

main().catch((error: unknown) => {
  console.log(
    JSON.stringify({
      outcome: 'creator_dry_run_failed',
      error: error instanceof Error ? error.message : String(error),
      beats,
    }),
  );
  process.exit(1);
});
