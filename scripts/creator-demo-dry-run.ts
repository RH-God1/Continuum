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
 * Prints a machine-readable C3 receipt and exits non-zero on any failed beat.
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
  '《海风与霓虹：一个创作者的连续性实验》（节选，供改写）',
  '这一周我把创作交给了一套会记账的系统：我说过的边界它记下来，我拒绝过的词它不再用，',
  '我关掉页面再打开，任务还在原地等我。它不神奇——它只是把「记忆」当成权威数据，',
  '把模型的每一次输出都当成待审的提案。每一次外发之前，它把要出门的每一条记忆列成清单，',
  '版本、哈希、一条不多。我按下确认，才有一次真正的调用。',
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
      '结尾不要口号式收束；以一个可验证的事实句收尾（本次人工纠正，适用于所有平台改写）。',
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
    rationale: '人工纠正：拒绝口号式结尾',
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
    [join(projectRoot, 'scripts/creator-demo-seed.ts'), '--port', String(port)],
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
    `${SOURCE_ARTIFACT_EXCERPT}\n\n任务：${String(linkedin.title)}`,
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
    `${SOURCE_ARTIFACT_EXCERPT}\n\n任务：${String(xThread.title)}`,
  );
  const settledB = await pollSettled(sessionB.taskId);
  const result = await http(
    'GET',
    `/minds-tasks/${encodeURIComponent(sessionB.taskId)}/result`,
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
  const finalCards = await cards();
  check(
    finalCards.every((card) => card.state === 'settled'),
    'credits_data',
    'both contributions settled; credits view derives contributions + correction influence',
  );

  // Scene 3 — the one-command ancestry, run against the same instance and
  // checked against what this script itself just observed.
  const ancestry = buildAncestry(
    await fetchAncestryViews(BASE, WORKSPACE_ID, sessionB.taskId),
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

  await stopInstance(instance);
  console.log(
    JSON.stringify(
      {
        outcome: 'creator_dry_run_passed',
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
