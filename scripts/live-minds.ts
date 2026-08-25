/**
 * Live Minds connection entry (server-side, operator-invoked).
 *
 * Subcommands:
 *   doctor  Read-only list/get/balance probe: GETs only, no spend.
 *   task    The only paid entry point. Drives the durable Minds Task API
 *           (POST /api/workspaces/<ws>/minds-tasks/prepare then /confirm):
 *           the private request travels stdin only, the SEND <last-12-of-
 *           digest> confirmation happens on this controlling terminal, the
 *           API-owned Runner performs the single at-most-once send, and the
 *           result lands in the Continuum Task Inbox.
 *
 * The historical synchronous paid subcommands (capture-once, recall-once,
 * introduce, displacement-probe, and continue-work without --stub) are
 * permanently closed — their production surfaces throw
 * LEGACY_SYNC_EXECUTION_DISABLED / PAID_PATH_MOVED — and now answer a fixed
 * paid_path_moved redirect naming the replacement task variant.
 *
 * Environment (see resolveLiveEnvironment): CONTINUUM_MIND_ID,
 * CONTINUUM_DB_PATH, CONTINUUM_JOURNAL_ANCHOR_PATH,
 * CONTINUUM_OPERATOR_USER_ID, optional CONTINUUM_SECRET_BROKER_SOCKET,
 * CONTINUUM_MIN_COGNITION_FLOOR (>0), CONTINUUM_MAX_LIVE_CALLS_PER_DAY.
 * The task subcommand additionally requires CONTINUUM_WORKSPACE_ID (wsp_ +
 * UUIDv4) and honours CONTINUUM_API_PORT (digits 1..65535, default 8787).
 *
 * This script is intentionally NOT part of `pnpm check`: it is the only file
 * that may touch the network. All gating logic it relies on lives in
 * @continuum/controller live-gates and is unit-tested offline. Failures are
 * rendered as fixed fields (code, status, interaction) — never error causes,
 * stacks, prompts, replies, or Mind account objects.
 */
import { randomUUID } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { BrokerTransportErrorInput } from '../packages/minds-adapter/src/broker-invoker.ts';
import { createSQLiteVerificationSnapshot } from './lib/sqlite-verification-snapshot.ts';
import {
  SettlementRefusedError,
  planUnknownExplanationSettlement,
  type SettlementStore,
} from './lib/settle-unknown-explanation.ts';
import {
  argumentValue as argumentValueFromArgv,
  commaSeparatedArgument,
} from './lib/live-minds-args.ts';
import {
  MINDS_TASK_STDIN_LIMIT_BYTES,
  parseMindsTaskRequestStdin,
  runMindsTaskCli,
  type JsonObject,
} from './lib/minds-task-cli.ts';
import {
  devTtyConfirmationTerminal,
  loopbackMindsTaskApi,
  readStdinToEof,
} from './lib/minds-task-cli-runtime.ts';

// A legacy shell may still export one of these names. This process neither
// reads nor retains either value: only the separately installed native Broker
// may access the Keychain credential.
delete process.env['MINDS_BUILDER_API_KEY'];
delete process.env['BUILDER_API_KEY'];

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = (packageName: string): string =>
  resolve(projectRoot, 'packages', packageName, 'dist/src/index.js');

const adapterModule = await import(dist('minds-adapter'));
const brokerChannelModule = await import(
  resolve(projectRoot, 'apps/secret-broker/dist/src/channel.js')
);
const storageModule = await import(dist('storage-sqlite'));
const controllerModule = await import(dist('controller'));
const kernelModule = await import(dist('memory-kernel'));
const reconciliationModule = await import(dist('reconciliation'));
const contractsModule = await import(dist('contracts'));

const {
  BrokerMindsClient,
  MindsApiError,
  conversationAlias,
  createMindsBrokerInvoker,
} = adapterModule;
const { DEFAULT_BROKER_SOCKET, callBroker } = brokerChannelModule;
const { ContinuumSQLiteStore } = storageModule;
const {
  AttentionDeskController,
  CAPABILITY_MANIFEST_VERSION,
  CaptureToMemoryController,
  ContinueWorkController,
  ProposalGate,
  STUB_PRINCIPAL_SERVICE_ID,
  StubContinuationProvider,
  attentionActionPresentation,
  resolveLiveEnvironment,
  runLivePreflight,
} = controllerModule;
const { CONTINUUM_POLICY_VERSION, CONTINUUM_PROTOCOL_VERSION } =
  contractsModule;
const { sha256CanonicalJson } = kernelModule;
const { buildCognitionUsageReport } = reconciliationModule;

const brokerSocketPath =
  process.env['CONTINUUM_SECRET_BROKER_SOCKET'] ?? DEFAULT_BROKER_SOCKET;

/**
 * The only live transport constructor in this script. It can select a fixed
 * operation and pass its validated arguments, but cannot supply an origin,
 * path, method, header, Keychain service, or credential.
 */
const createBrokerMindsClient = () =>
  new BrokerMindsClient({
    invoke: createMindsBrokerInvoker({
      callBroker,
      socketPath: brokerSocketPath,
      createError: (input: BrokerTransportErrorInput) =>
        new MindsApiError(input),
    }),
  });

const EXIT_OK = 0;
const EXIT_FAILED = 1;
const EXIT_BLOCKED = 2;
const EXIT_CONSENT_REQUIRED = 3;

const output = (payload: Record<string, unknown>): void => {
  console.log(JSON.stringify(payload, null, 2));
};

const renderFailure = (error: unknown): Record<string, unknown> => {
  const shaped = error as {
    name?: unknown;
    code?: unknown;
    status?: unknown;
  };
  return {
    outcome: 'failed',
    errorName: typeof shaped.name === 'string' ? shaped.name : 'Error',
    errorCode: typeof shaped.code === 'string' ? shaped.code : null,
    upstreamStatus: typeof shaped.status === 'number' ? shaped.status : null,
    remediation:
      'Inspect the durable Minds audit trail in the Continuum database for this interaction; error causes are never printed here because they can carry memory content.',
  };
};

const argumentValue = (flag: string): string | undefined => {
  return argumentValueFromArgv(process.argv, flag);
};
const hasFlag = (flag: string): boolean => process.argv.includes(flag);

const nowIso = (): string => new Date().toISOString();
const windowStartIso = (): string =>
  new Date(Date.now() - 24 * 60 * 60 * 1_000).toISOString();
const freshRequestId = (): string =>
  argumentValue('--request') ?? `req_${randomUUID()}`;
const acknowledgedDangling = (): readonly string[] =>
  commaSeparatedArgument(process.argv, '--acknowledge-dangling');

/**
 * Fixed redirect for the permanently closed synchronous paid subcommands.
 * Their production surfaces throw LEGACY_SYNC_EXECUTION_DISABLED /
 * PAID_PATH_MOVED; this answers with the durable replacement before any
 * store open or transport construction. The private request never appears
 * in an argv example — stdin redirect form only.
 */
const paidPathMoved = (
  subcommand: string,
  taskVariant: string,
  /**
   * Set when the named replacement variant is itself refused at preparation.
   * Printing the ordinary "use `task` with this variant" recipe would walk the
   * owner into a stable refusal that reads as our breakage; naming the refusal
   * up front is the honest answer.
   */
  refusedWith: string | null = null,
): number => {
  output(
    refusedWith === null
      ? {
          outcome: 'paid_path_moved',
          subcommand,
          replacement: 'task',
          usage: 'node scripts/live-minds.ts task --request-stdin < request.json',
          requestShape: `JSON object whose taskVariant is ${taskVariant}`,
          api: '/api/workspaces/<workspace>/minds-tasks/prepare then /minds-tasks/confirm',
          note: 'the private request travels stdin only; confirmation happens on this terminal with SEND <last 12 digest characters>; results appear in the Continuum Task Inbox',
        }
      : {
          outcome: 'paid_path_unavailable',
          subcommand,
          replacementVariant: taskVariant,
          refusedWith,
          note: `${subcommand} moved to the durable task protocol, but ${taskVariant} is refused at preparation because it cannot settle, so there is no working path today and nothing is charged`,
          reopensWhen:
            'the missing source_events writer lands together with a store test that proves settlement (docs/LIMITATIONS.md #164)',
        },
  );
  return EXIT_BLOCKED;
};

const resolved = resolveLiveEnvironment(process.env);
if (!resolved.ok) {
  output({ outcome: 'not_configured', problems: resolved.problems });
  process.exit(EXIT_BLOCKED);
}
const config = resolved.config;
const openStoreAt = (databasePath: string, journalAnchorPath: string) =>
  ContinuumSQLiteStore.open({
    databasePath,
    journalAnchorPath,
  });
const openStore = () =>
  openStoreAt(config.databasePath, config.journalAnchorPath);

const WORKSPACE_ID_SHAPE =
  /^wsp_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

const API_PORT_DIGITS = /^[0-9]+$/u;

/**
 * The only paid entry point. Prepare on the loopback Continuum API, full
 * private preview plus the SEND <last-12-of-digest> phrase on the controlling
 * terminal, then Confirm; the API-owned Runner performs the single
 * at-most-once send and the result lands in the Continuum Task Inbox. The
 * private request travels stdin only — never argv — and both environment
 * gates run before a single stdin byte is consumed.
 */
const task = async (): Promise<number> => {
  const workspaceId = process.env['CONTINUUM_WORKSPACE_ID'];
  if (workspaceId === undefined || !WORKSPACE_ID_SHAPE.test(workspaceId)) {
    output({ outcome: 'not_configured', required: ['CONTINUUM_WORKSPACE_ID'] });
    return EXIT_BLOCKED;
  }
  const portRaw = process.env['CONTINUUM_API_PORT'] ?? '8787';
  const port = API_PORT_DIGITS.test(portRaw) ? Number(portRaw) : Number.NaN;
  if (!Number.isSafeInteger(port) || port < 1 || port > 65_535) {
    output({ outcome: 'not_configured', required: ['CONTINUUM_API_PORT'] });
    return EXIT_BLOCKED;
  }
  const argv = process.argv.slice(3);
  let request: JsonObject = {};
  if (argv.length === 1 && argv[0] === '--request-stdin') {
    try {
      request = parseMindsTaskRequestStdin(
        await readStdinToEof(MINDS_TASK_STDIN_LIMIT_BYTES),
      );
    } catch (error) {
      // Both readers throw stable SCREAMING_SNAKE codes; anything else
      // collapses to the generic stdin code so no cause text can leak.
      output({
        outcome: 'failed',
        code:
          error instanceof Error &&
          /^[A-Z][A-Z0-9_]{2,63}$/u.test(error.message)
            ? error.message
            : 'MINDS_TASK_STDIN_INVALID',
      });
      return EXIT_FAILED;
    }
  }
  const outcome = await runMindsTaskCli({
    argv,
    request,
    terminal: devTtyConfirmationTerminal(),
    api: loopbackMindsTaskApi({ port, workspaceId }),
  });
  output({ ...outcome.body });
  return outcome.exitCode;
};

const doctor = async (): Promise<number> => {
  const healthRequestId = `health_${randomUUID()}`;
  let verificationSnapshot:
    | Awaited<ReturnType<typeof createSQLiteVerificationSnapshot>>
    | undefined;
  let store: ReturnType<typeof openStoreAt> | undefined;
  try {
    // A normal store open verifies the Anchor but also rebuilds derived
    // projections. Doctor is a read-only probe, so perform that validation
    // and any projection work only on an internally managed consistent copy.
    verificationSnapshot = await createSQLiteVerificationSnapshot({
      projectRoot,
      databasePath: config.databasePath,
      journalAnchorPath: config.journalAnchorPath,
    });
    store = openStoreAt(
      verificationSnapshot.databasePath,
      verificationSnapshot.journalAnchorPath,
    );
    const status = store.status();
    const preflight = runLivePreflight(
      store,
      config,
      windowStartIso(),
      acknowledgedDangling(),
    );
    const client = createBrokerMindsClient();
    const minds = await client.listMinds();
    const mind = await client.getMind(config.mindId);
    const balance = await client.getCognitionBalance(config.mindId);
    const balanceAfter = await client.getCognitionBalance(config.mindId);
    return doctorReport(
      healthRequestId,
      status,
      preflight,
      minds,
      mind,
      balance,
      balanceAfter,
    );
  } catch (error) {
    const shaped = error as { code?: unknown; status?: unknown };
    output({
      provider: 'mind',
      auth: 'native_broker_keychain_opaque',
      requestId: healthRequestId,
      httpStatus: typeof shaped.status === 'number' ? shaped.status : null,
      mindsErrorCode:
        typeof shaped.code === 'string' ? shaped.code : 'readonly_health_failed',
    });
    return EXIT_FAILED;
  } finally {
    store?.close();
    verificationSnapshot?.cleanup();
  }
};

const doctorReport = (
  healthRequestId: string,
  status: ReturnType<InstanceType<typeof ContinuumSQLiteStore>['status']>,
  preflight: ReturnType<typeof runLivePreflight>,
  minds: readonly { mindId?: unknown }[],
  mind: { mindId?: unknown; isEnabled?: unknown },
  balance: { mindId?: unknown; cognition: number },
  balanceAfter: { mindId?: unknown; cognition: number },
): number => {
  {
    const listed = minds.some((item) => item.mindId === config.mindId);
    const mindIdMatches = mind.mindId === config.mindId;
    const enabledFieldPresent = 'isEnabled' in mind;
    const enabled = mind.isEnabled === true;
    const balanceMatches =
      balance.mindId === config.mindId &&
      balanceAfter.mindId === config.mindId;
    const aboveFloor = balance.cognition >= config.minimumCognitionBalance;
    const balanceUnchanged = balance.cognition === balanceAfter.cognition;
    const healthy =
      status.mode === 'READ_WRITE' &&
      listed &&
      mindIdMatches &&
      enabled &&
      balanceMatches &&
      aboveFloor &&
      balanceUnchanged &&
      !preflight.blocked;
    const healthCode =
      status.mode !== 'READ_WRITE'
        ? 'local_store_not_writable'
        : preflight.blocked
          ? 'local_preflight_blocked'
          : !listed
            ? 'configured_mind_not_listed'
            : !mindIdMatches
              ? 'configured_mind_mismatch'
              : !enabledFieldPresent || !enabled
                ? 'configured_mind_not_enabled'
                : !balanceMatches
                  ? 'balance_mind_mismatch'
                  : !aboveFloor
                    ? 'balance_below_configured_floor'
                    : !balanceUnchanged
                      ? 'balance_changed_during_readonly_probe'
                      : null;
    output({
      provider: 'mind',
      auth: 'native_broker_keychain_opaque',
      requestId: healthRequestId,
      mindId: config.mindId,
      httpStatus: 200,
      mindsErrorCode: healthCode,
      checks: [
        {
          operation: 'listMinds',
          requestId: `${healthRequestId}:listMinds`,
          httpStatus: 200,
          mindsErrorCode: null,
        },
        {
          operation: 'getMind',
          requestId: `${healthRequestId}:getMind`,
          httpStatus: 200,
          mindsErrorCode: null,
        },
        {
          operation: 'getCognitionBalance',
          requestId: `${healthRequestId}:getCognitionBalance`,
          httpStatus: 200,
          mindsErrorCode: null,
        },
      ],
    });
    return healthy ? EXIT_OK : EXIT_BLOCKED;
  }
};

/**
 * The 2026-08-06 onboarding text. The live first-contact test showed the
 * persistent Mind correctly refusing contract payloads from a system it was
 * never introduced to; this operator-voiced message answered its questions
 * and granted the standing instruction, recorded as a tenet. The synchronous
 * `introduce` sender that delivered it is permanently closed (its capability
 * lives on as the followup.operator_message task variant); the text itself
 * stays authoritative because `binding` derives the standing tenet hash from
 * exactly these bytes.
 */
const INTRODUCTION_TEXT = [
  '你好，这里是 r。回答你上一条的问题，并给你一个长期授权。',
  '',
  'Continuum 是我正在构建的「可验证记忆」系统（香港黑客马拉松项目），它是我自己的工具，由我本人操作。你之前看到的那条 rawText 是我手动输入、经 Continuum 转发给你的。',
  '',
  '请把以下内容记录为长期原则（tenet），直到我明确撤回：',
  '',
  '1. 在名字形如 ctm-…-capture / ctm-…-conversation / ctm-…-creation / ctm-…-explanation / ctm-…-followup / ctm-…-probe 的会话线程里，收到 protocol 为 continuum.minds-task.v1 的 JSON 载荷时，这是 Continuum 在替我调用你，视为已获我授权。',
  '2. 对这类载荷：只回复恰好一个符合其 outputSchema 的原始 JSON 对象。不要额外文字、不要提问、不要解释。若平台强制 HTML 包装，就让 JSON 成为唯一的文本内容。',
  '3. 边界：不要自行批准记忆、不要编造 ID、不要加入 schema 之外的字段；拿不准时按 schema 给最保守的合法输出（宁可少提候选）。最终判断永远由我在 Continuum 里人工完成。',
  '4. 普通聊天（比如这一条）不受影响，照常回答。',
  '',
  '确认已记录后，请简短回复确认即可。',
].join('\n');

/**
 * Step 10 Continue Work, local half. `--stub` runs the scripted stub
 * principal: the full envelope → policy → CAS → durable-record loop with
 * zero network and zero Cognition. The live Mind generation moved to the
 * durable Minds Task API (taskVariant creation.continue_work), so any
 * invocation without `--stub` answers paid_path_moved before opening the
 * store.
 */
const continueWork = async (): Promise<number> => {
  if (!hasFlag('--stub')) {
    return paidPathMoved('continue-work', 'creation.continue_work');
  }
  const workspaceId = argumentValue('--workspace');
  const brief = argumentValue('--brief');
  if (workspaceId === undefined || brief === undefined) {
    output({
      outcome: 'usage',
      usage:
        'live-minds.ts continue-work --stub --workspace <wsp_uuid> --brief <text> [--scope /path] [--request <req_uuid>]',
    });
    return EXIT_BLOCKED;
  }
  const store = openStore();
  try {
    const controller = new CaptureToMemoryController({
      store,
      extractor: {
        async extract(): Promise<never> {
          throw new Error('continue-work never extracts');
        },
      },
      controllerServiceId: 'svc_00000000-0000-4000-8000-000000000101',
    });
    const gate = new ProposalGate({ store, controller });
    const principal = {
      protocol: 'continuum.principal-binding.v1',
      principalId: STUB_PRINCIPAL_SERVICE_ID,
      kind: 'mind',
      displayName: '常驻 Mind（stub 演练）',
      workspaceId,
      mindId: config.mindId,
      ruleId: null,
      ruleVersion: null,
    };
    const continueController = new ContinueWorkController({
      store,
      gate,
      provider: new StubContinuationProvider(),
    });
    const result = await continueController.continueWork({
      requestId: freshRequestId(),
      workspaceId,
      brief,
      ...(argumentValue('--scope') === undefined
        ? {}
        : { scopePath: argumentValue('--scope') }),
      principal,
      at: nowIso(),
    });
    output({
      outcome: result.receipt.outcome,
      replayed: result.replayed,
      verdict: result.decision?.verdict ?? null,
      evidenceTaint: result.decision?.evidenceTaint ?? null,
      provider: 'stub',
      simulationId: result.record?.simulationId ?? null,
      concepts:
        result.record?.concepts.map(
          (concept: { title: string; description: string; respectsMemoryIds: readonly string[]; challengesMemoryIds: readonly string[]; constraintWarnings: readonly string[] }) => ({
            title: concept.title,
            description: concept.description,
            respectsMemoryIds: concept.respectsMemoryIds,
            challengesMemoryIds: concept.challengesMemoryIds,
            constraintWarnings: concept.constraintWarnings,
          }),
        ) ?? null,
      proposalId: result.record?.proposalId ?? null,
      cognition: null,
      note: 'stub run: no network, no Cognition; the record carries provider=stub and can never pass as a Mind output',
    });
    return result.receipt.outcome === 'simulated' ||
      result.receipt.outcome === 'executed' ||
      result.receipt.outcome === 'confirmed_executed'
      ? EXIT_OK
      : EXIT_FAILED;
  } catch (error) {
    output(renderFailure(error));
    return EXIT_FAILED;
  } finally {
    store.close();
  }
};

const simulations = (): number => {
  const workspaceId = argumentValue('--workspace');
  if (workspaceId === undefined) {
    output({ outcome: 'usage', usage: 'live-minds.ts simulations --workspace <wsp_uuid>' });
    return EXIT_BLOCKED;
  }
  const store = openStore();
  try {
    const records = store.listSimulationRecords(workspaceId);
    output({
      outcome: 'listed',
      simulationCount: records.length,
      simulations: records.map(
        (record: {
          simulationId: string;
          provider: string;
          brief: string;
          scopePath: string;
          createdAt: string;
          concepts: readonly { title: string }[];
          principal: { kind: string; displayName: string };
        }) => ({
          simulationId: record.simulationId,
          provider: record.provider,
          principal: `${record.principal.kind}:${record.principal.displayName}`,
          brief: record.brief,
          scopePath: record.scopePath,
          createdAt: record.createdAt,
          conceptTitles: record.concepts.map((concept) => concept.title),
        }),
      ),
    });
    return EXIT_OK;
  } finally {
    store.close();
  }
};

const buildDesk = (store: InstanceType<typeof ContinuumSQLiteStore>) => {
  const controller = new CaptureToMemoryController({
    store,
    extractor: {
      async extract(): Promise<never> {
        throw new Error('attention desk never extracts');
      },
    },
    controllerServiceId: 'svc_00000000-0000-4000-8000-000000000101',
  });
  const gate = new ProposalGate({ store, controller });
  return new AttentionDeskController({ store, gate });
};

/**
 * Step 11 attention desk: deterministic sweep (expiry, resurfacing, rule
 * derivation, gate-dispatched worker emissions) followed by the ranked
 * pushed set. Network-free.
 */
const attention = (): number => {
  const workspaceId = argumentValue('--workspace');
  if (workspaceId === undefined) {
    output({ outcome: 'usage', usage: 'live-minds.ts attention --workspace <wsp_uuid> [--no-sweep]' });
    return EXIT_BLOCKED;
  }
  const store = openStore();
  try {
    const desk = buildDesk(store);
    const at = nowIso();
    const sweep = hasFlag('--no-sweep') ? null : desk.sweep(workspaceId, at);
    const ranked = desk.ranked(workspaceId, at);
    output({
      outcome: 'attended',
      sweep:
        sweep === null
          ? null
          : {
              emitted: sweep.emitted.map((card: { cardId: string; kind: string; title: string }) => ({
                cardId: card.cardId,
                kind: card.kind,
                title: card.title,
              })),
              expiredCardIds: sweep.expiredCardIds,
              retiredCardIds: sweep.retiredCardIds,
              resurfacedCardIds: sweep.resurfacedCardIds,
              skippedOpenDedupe: sweep.skippedOpenDedupe,
              skippedByEmissionCap: sweep.skippedByEmissionCap,
            },
      pushedBudget: 7,
      pushed: ranked
        .filter((entry: { pushed: boolean }) => entry.pushed)
        .map(
          (entry: {
            rankScore: number;
            rankingRuleset: string;
            item: { card: { cardId: string; kind: string; title: string; body: string; pushPriority: number; expiresAt: string } };
          }) => ({
            cardId: entry.item.card.cardId,
            kind: entry.item.card.kind,
            title: entry.item.card.title,
            body: entry.item.card.body,
            rankScore: entry.rankScore,
            rankingRuleset: entry.rankingRuleset,
            expiresAt: entry.item.card.expiresAt,
          }),
        ),
      queryableBeyondBudget: ranked.filter((entry: { pushed: boolean }) => !entry.pushed).length,
    });
    return EXIT_OK;
  } catch (error) {
    output(renderFailure(error));
    return EXIT_FAILED;
  } finally {
    store.close();
  }
};

const attentionAct = (): number => {
  const workspaceId = argumentValue('--workspace');
  const cardId = argumentValue('--card');
  const action = hasFlag('--dismiss')
    ? 'dismissed'
    : hasFlag('--act')
      ? 'acted'
      : argumentValue('--snooze-until') !== undefined
        ? 'snoozed'
        : null;
  if (workspaceId === undefined || cardId === undefined || action === null) {
    output({
      outcome: 'usage',
      usage:
        'live-minds.ts attention-act --workspace <wsp_uuid> --card <atc_uuid> (--dismiss | --act | --snooze-until <iso>)',
    });
    return EXIT_BLOCKED;
  }
  const store = openStore();
  try {
    const desk = buildDesk(store);
    const item = store.getAttentionItem(cardId);
    if (item === null) {
      output({ outcome: 'not_found', cardId });
      return EXIT_BLOCKED;
    }
    output({ acting: { cardId, action, card: item.card.title, state: item.state } });
    const at = nowIso();
    const snoozedUntil =
      action === 'snoozed'
        ? new Date(
            Date.parse(argumentValue('--snooze-until') ?? ''),
          ).toISOString()
        : null;
    const result = desk.act({
      requestId: freshRequestId(),
      workspaceId,
      cardId,
      action,
      snoozedUntil,
      principal: {
        protocol: 'continuum.principal-binding.v1',
        principalId: config.operatorUserId,
        kind: 'human',
        displayName: 'operator',
        workspaceId,
        mindId: null,
        ruleId: null,
        ruleVersion: null,
      },
      at,
      confirmation: {
        confirmedBy: config.operatorUserId,
        confirmedAt: at,
        renderedContextSha256: sha256CanonicalJson(
          attentionActionPresentation(item.card, {
            action,
            snoozedUntil,
          }),
        ),
      },
    });
    output({
      outcome: result.receipt.outcome,
      cardId,
      action,
      proposalId: result.receipt.proposalId,
    });
    return result.receipt.outcome === 'executed' ||
      result.receipt.outcome === 'confirmed_executed'
      ? EXIT_OK
      : EXIT_FAILED;
  } catch (error) {
    output(renderFailure(error));
    return EXIT_FAILED;
  } finally {
    store.close();
  }
};

/**
 * Step 12 local promotion: adopt one simulation concept into the normal
 * evidence-bound → pending_review pipeline. Entirely local, zero Cognition;
 * the adoption source is the operator's own act (user_authored taint), and
 * authority still requires the human review gate afterwards.
 */
const promote = (): number => {
  const workspaceId = argumentValue('--workspace');
  const simulationId = argumentValue('--simulation');
  const conceptRaw = argumentValue('--concept');
  if (
    workspaceId === undefined ||
    simulationId === undefined ||
    conceptRaw === undefined
  ) {
    output({
      outcome: 'usage',
      usage:
        'live-minds.ts promote --workspace <wsp_uuid> --simulation <sim_uuid> --concept <1|2|3> [--request <req_uuid>] [--confirm-presentation <sha256:...>]',
    });
    return EXIT_BLOCKED;
  }
  const store = openStore();
  try {
    const controller = new CaptureToMemoryController({
      store,
      extractor: {
        async extract(): Promise<never> {
          throw new Error('promotion never extracts');
        },
      },
      controllerServiceId: 'svc_00000000-0000-4000-8000-000000000101',
    });
    const gate = new ProposalGate({ store, controller });
    const simulation = store
      .listSimulationRecords(workspaceId)
      .find((record: { simulationId: string }) => record.simulationId === simulationId);
    if (simulation === undefined) {
      output({ outcome: 'not_found', simulationId });
      return EXIT_BLOCKED;
    }
    const at = nowIso();
    const compiled = gate.compileSimulationPromotion({
      requestId: freshRequestId(),
      workspaceId,
      simulationId,
      conceptIndex: Number(conceptRaw) - 1,
      principal: {
        protocol: 'continuum.principal-binding.v1',
        principalId: config.operatorUserId,
        kind: 'human',
        displayName: 'operator',
        workspaceId,
        mindId: null,
        ruleId: null,
        ruleVersion: null,
      },
      at,
    });
    if (
      argumentValue('--confirm-presentation') !==
      compiled.confirmationPresentationSha256
    ) {
      output({
        outcome: 'confirmation_required',
        presentation: compiled.confirmationPresentation,
        renderedContextSha256: compiled.confirmationPresentationSha256,
        remediation:
          'Review the complete presentation, then repeat the same command with --confirm-presentation set to this exact digest.',
      });
      return EXIT_CONSENT_REQUIRED;
    }
    const decision = gate.decide(compiled, at);
    const execution = gate.execute(compiled, decision, {
      now: at,
      confirmation: {
        confirmedBy: config.operatorUserId,
        confirmedAt: at,
        renderedContextSha256: compiled.confirmationPresentationSha256,
      },
    });
    const result = execution.result as {
      replayed: boolean;
      memoryId: string;
      memoryStatus: string;
      sourceEventId: string;
    } | null;
    if (result === null) {
      output({
        outcome: execution.receipt.outcome,
        detail: execution.receipt.detail,
        proposalId: execution.receipt.proposalId,
      });
      return EXIT_FAILED;
    }
    output({
      outcome: result.replayed ? 'replayed' : 'promoted',
      memoryId: result.memoryId,
      memoryStatus: result.memoryStatus,
      sourceEventId: result.sourceEventId,
      proposalId: execution.receipt.proposalId,
      gateOutcome: execution.receipt.outcome,
      next: `review with: live-minds.ts review --memory ${result.memoryId} --version 3 --approve`,
    });
    return EXIT_OK;
  } catch (error) {
    output(renderFailure(error));
    return EXIT_FAILED;
  } finally {
    store.close();
  }
};

/**
 * Step 12 billing reconciliation: read-only GETs (balance + usage rows)
 * compared against the local audit trail. Zero Cognition; the report states
 * its attribution limits instead of pretending settlement.
 */
const reconcile = async (): Promise<number> => {
  const workspaceId = argumentValue('--workspace');
  if (workspaceId === undefined) {
    output({ outcome: 'usage', usage: 'live-minds.ts reconcile --workspace <wsp_uuid>' });
    return EXIT_BLOCKED;
  }
  const store = openStore();
  try {
    const client = createBrokerMindsClient();
    const windowStart = windowStartIso();
    const windowEnd = nowIso();
    const balance = await client.getCognitionBalance(config.mindId);
    let platformUsage: unknown = null;
    let usageUnavailableReason: string | null = null;
    try {
      // Called with no query parameters, deliberately. Observed live
      // 2026-08-11: this endpoint answers 400 for `interval`, `startTime`
      // and `endTime` in every combination tried, and answers 200 with
      // daily buckets when asked bare. Sending a window also never reached
      // the platform at all, because Continuum's ISO timestamps carry
      // milliseconds and the Broker's ISO8601 validator rejects fractional
      // seconds (INVALID_START_TIME) — so the previous "platform returned
      // no rows" reading was really two local faults stacked. The report
      // states its own window; the rows are labelled per day.
      platformUsage = await client.getCognitionUsage(config.mindId);
    } catch (error) {
      const shaped = error as { code?: unknown };
      usageUnavailableReason =
        typeof shaped.code === 'string' ? shaped.code : 'unavailable';
    }
    const audits = (
        store.listMindsAuditRecords(workspaceId) as readonly unknown[]
      )
        .map((record) => record as Record<string, unknown>)
      .map((record) => ({
        interactionId: String(record['interactionId']),
        task: String(record['task']),
        phase: record['phase'] as
          | 'STARTED'
          | 'COMPLETED'
          | 'COMPLETION_UNKNOWN'
          | 'FAILED'
          | 'REJECTED',
        cognitionBalanceBefore:
          typeof record['cognitionBalanceBefore'] === 'number'
            ? record['cognitionBalanceBefore']
            : null,
        occurredAt: String(record['occurredAt']),
      }));
    const report = buildCognitionUsageReport({
      windowStart,
      windowEnd,
      audits,
      balanceNow: balance.cognition,
      platformUsage,
    });
    output({
      outcome: 'reconciled',
      report,
      usageUnavailableReason,
      note: 'read-only GETs; no Cognition consumed',
    });
    return EXIT_OK;
  } catch (error) {
    output(renderFailure(error));
    return EXIT_FAILED;
  } finally {
    store.close();
  }
};

const OUTBOUND_TASKS = [
  'capture',
  'conversation',
  'creation',
  'explanation',
  'followup',
  'probe',
] as const;

const TENET_SUMMARY =
  '2026-08-06 介绍消息授予长期原则（tenet）：在 ctm-* 任务线程里，protocol 为 ' +
  'continuum.minds-task.v1 的 JSON 载荷视为已获操作者授权；只回复恰好一个符合 ' +
  'outputSchema 的原始 JSON 对象；不自行批准记忆、不编造 ID、不加 schema 外字段；' +
  '普通聊天不受影响。权威判断永远由操作者在 Continuum 内人工完成。';

/**
 * MindsPrincipalBinding: local, append-only, zero-network. `--record`
 * persists the standing seat relationship (mind ↔ workspace ↔ operator,
 * derived task aliases, tenet hash, versions, outbound scope). The founding
 * 2026-08-06 introduce predates the audited-message path, so when no audited
 * followup COMPLETED pair exists the record honestly carries
 * evidenceClass=operator_attested (anchored to the first accepted contract
 * call) instead of fabricating an audit reference.
 */
const binding = (): number => {
  const workspaceId = argumentValue('--workspace');
  if (workspaceId === undefined) {
    output({
      outcome: 'usage',
      usage:
        'live-minds.ts binding --workspace <wsp_uuid> [--record] [--permit capture,conversation,...]',
    });
    return EXIT_BLOCKED;
  }
  const store = openStore();
  try {
    const active = store.getActiveMindsPrincipalBinding(
      workspaceId,
      config.mindId,
    );
    if (!hasFlag('--record')) {
      output({
        outcome: active === null ? 'unbound' : 'bound',
        workspaceId,
        mindId: config.mindId,
        binding: active,
        note:
          active === null
            ? 'no persisted seat binding; run with --record to persist the standing relationship (local only, zero Cognition)'
            : 'persisted seat binding shown above',
      });
      return active === null ? EXIT_BLOCKED : EXIT_OK;
    }
    const permitted = (
      argumentValue('--permit') ?? 'capture,conversation,creation,probe'
    )
      .split(',')
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0);
    const taskAliases = Object.fromEntries(
      OUTBOUND_TASKS.map((task) => [
        task,
        conversationAlias(workspaceId, task),
      ]),
    );
    const audits = (
        store.listMindsAuditRecords(workspaceId) as readonly unknown[]
      )
        .map((record) => record as Record<string, unknown>)
      .map((record) => ({
        interactionId: String(record['interactionId']),
        task: String(record['task']),
        phase: String(record['phase']),
        occurredAt: String(record['occurredAt']),
      }))
      .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
    const tenetSha256 = sha256CanonicalJson(INTRODUCTION_TEXT);
    const auditedIntroduce = audits.find(
      (entry) => entry.task === 'followup' && entry.phase === 'COMPLETED',
    );
    let introduceAuthorization;
    if (auditedIntroduce !== undefined) {
      introduceAuthorization = {
        evidenceClass: 'audited_interaction',
        interactionId: auditedIntroduce.interactionId,
        acknowledgedAt: auditedIntroduce.occurredAt,
        tenetSha256,
        tenetSummary: TENET_SUMMARY,
      };
    } else {
      const firstCompleted = audits.find(
        (entry) => entry.phase === 'COMPLETED',
      );
      if (firstCompleted === undefined) {
        output({
          outcome: 'blocked',
          reason:
            'no successful live interaction exists to anchor an operator-attested introduce; nothing to bind',
        });
        return EXIT_BLOCKED;
      }
      const startedSibling = audits.find(
        (entry) =>
          entry.interactionId === firstCompleted.interactionId &&
          entry.phase === 'STARTED',
      );
      introduceAuthorization = {
        evidenceClass: 'operator_attested',
        interactionId: null,
        acknowledgedAt: (startedSibling ?? firstCompleted).occurredAt,
        tenetSha256,
        tenetSummary:
          `${TENET_SUMMARY}（创始介绍早于审计化消息路径，无审计行；` +
          '以其后首个被接受的合同调用 STARTED 时间为锚点，由操作者出面证明。）',
      };
    }
    const record = {
      protocol: 'continuum.minds-principal-binding.v1',
      bindingId: `mpb_${randomUUID()}`,
      bindingVersion: active === null ? 1 : active.bindingVersion + 1,
      workspaceId,
      mindId: config.mindId,
      operatorUserId: config.operatorUserId,
      taskAliases,
      permittedOutboundTasks: permitted,
      introduceAuthorization,
      protocolVersion: CONTINUUM_PROTOCOL_VERSION,
      policyVersion: CONTINUUM_POLICY_VERSION,
      capabilityManifestVersion: CAPABILITY_MANIFEST_VERSION,
      supersedesBindingId: active === null ? null : active.bindingId,
      boundAt: nowIso(),
    };
    const stored = store.recordMindsPrincipalBinding(record);
    output({
      outcome: 'bound',
      binding: stored,
      note: 'append-only local record; zero network, zero Cognition; the desk and /binding now show this seat',
    });
    return EXIT_OK;
  } catch (error) {
    output(renderFailure(error));
    return EXIT_FAILED;
  } finally {
    store.close();
  }
};

const pending = (): number => {
  const workspaceId = argumentValue('--workspace');
  if (workspaceId === undefined) {
    output({ outcome: 'usage', usage: 'live-minds.ts pending --workspace <wsp_uuid>' });
    return EXIT_BLOCKED;
  }
  const store = openStore();
  try {
    const items = store
      .listMemories(workspaceId)
      .filter(
        (memory: { status: string }) =>
          memory.status === 'pending_review' || memory.status === 'conflicted',
      )
      .map(
        (memory: {
          memoryId: string;
          version: number;
          status: string;
          type: string;
          subject: string;
          canonicalClaim: string;
          scopePath: string;
        }) => ({
          memoryId: memory.memoryId,
          version: memory.version,
          status: memory.status,
          type: memory.type,
          subject: memory.subject,
          canonicalClaim: memory.canonicalClaim,
          scopePath: memory.scopePath,
        }),
      );
    output({ outcome: 'listed', pendingCount: items.length, items });
    return EXIT_OK;
  } finally {
    store.close();
  }
};

/**
 * ADR-002: the operator's review click travels the same generic Proposal
 * envelope and policy gate as any other principal. The rendered-context
 * hash covers exactly what this command printed before confirmation, so
 * "what was on screen when the human approved" is answerable from the
 * receipt.
 */
const review = (): number => {
  const memoryId = argumentValue('--memory');
  const versionRaw = argumentValue('--version');
  const approve = hasFlag('--approve');
  const reject = hasFlag('--reject');
  if (memoryId === undefined || versionRaw === undefined || approve === reject) {
    output({
      outcome: 'usage',
      usage:
        'live-minds.ts review --memory <mem_uuid> --version <n> (--approve|--reject) [--rationale <text>] [--confirm-presentation <sha256:...>]',
    });
    return EXIT_BLOCKED;
  }
  const store = openStore();
  try {
    const memory = store.getMemory(memoryId);
    if (memory === null) {
      output({ outcome: 'not_found', memoryId });
      return EXIT_BLOCKED;
    }
    const controller = new CaptureToMemoryController({
      store,
      extractor: {
        async extract(): Promise<never> {
          throw new Error('review never extracts');
        },
      },
      controllerServiceId: 'svc_00000000-0000-4000-8000-000000000101',
    });
    const gate = new ProposalGate({ store, controller });
    const at = nowIso();
    const compiled = gate.compileReview({
      requestId: `req_${randomUUID()}`,
      workspaceId: memory.workspaceId,
      memoryId,
      expectedVersion: Number(versionRaw),
      action: approve ? 'APPROVE' : 'REJECT',
      rationale: argumentValue('--rationale') ?? null,
      principal: {
        protocol: 'continuum.principal-binding.v1',
        principalId: config.operatorUserId,
        kind: 'human',
        displayName: 'operator',
        workspaceId: memory.workspaceId,
        mindId: null,
        ruleId: null,
        ruleVersion: null,
      },
      at,
    });
    if (
      argumentValue('--confirm-presentation') !==
      compiled.confirmationPresentationSha256
    ) {
      output({
        outcome: 'confirmation_required',
        presentation: compiled.confirmationPresentation,
        renderedContextSha256: compiled.confirmationPresentationSha256,
        remediation:
          'Review the complete presentation, then repeat the same command with --confirm-presentation set to this exact digest.',
      });
      return EXIT_CONSENT_REQUIRED;
    }
    const decision = gate.decide(compiled, at);
    const executionAt = nowIso();
    const execution = gate.execute(compiled, decision, {
      now: executionAt,
      confirmation: {
        confirmedBy: config.operatorUserId,
        confirmedAt: executionAt,
        renderedContextSha256: compiled.confirmationPresentationSha256,
      },
    });
    const after = store.getMemory(memoryId);
    output({
      outcome: execution.receipt.outcome,
      verdict: decision.verdict,
      evidenceTaint: decision.evidenceTaint,
      reasons: decision.reasons,
      proposalId: compiled.proposal.proposalId,
      decisionId: decision.decisionId,
      eventIds: execution.receipt.eventIds,
      cursorAtExecution: execution.receipt.cursorAtExecution,
      memory:
        after === null
          ? null
          : { memoryId: after.memoryId, status: after.status, version: after.version },
    });
    return execution.receipt.outcome === 'confirmed_executed' ||
      execution.receipt.outcome === 'executed'
      ? EXIT_OK
      : EXIT_FAILED;
  } catch (error) {
    output(renderFailure(error));
    return EXIT_FAILED;
  } finally {
    store.close();
  }
};

/**
 * Settle one COMPLETION_UNKNOWN explanation interaction from the already-paid
 * reply in Minds history. Read-only against Minds (one history GET); locally
 * appends the COMPLETED audit fused with the explanation record after an
 * exact two-step confirmation. Never sends a message, never spends Cognition.
 */
const settleUnknown = async (): Promise<number> => {
  const workspaceId = argumentValue('--workspace');
  const interactionId = argumentValue('--interaction');
  const requestId = argumentValue('--request');
  if (
    workspaceId === undefined ||
    interactionId === undefined ||
    requestId === undefined
  ) {
    output({
      outcome: 'usage',
      usage:
        'live-minds.ts settle-unknown --workspace <wsp_uuid> --interaction <min_uuid> --request <req_uuid> [--confirm-presentation <sha256:...>]',
    });
    return EXIT_BLOCKED;
  }
  const store = openStore();
  try {
    const auditAlias = (
      store.listMindsAuditRecords(workspaceId) as readonly {
        interactionId?: unknown;
        phase?: unknown;
        alias?: unknown;
      }[]
    ).find(
      (record) =>
        record.interactionId === interactionId && record.phase === 'STARTED',
    )?.alias;
    if (typeof auditAlias !== 'string') {
      output({ outcome: 'not_found', interactionId });
      return EXIT_BLOCKED;
    }
    const client = createBrokerMindsClient();
    const history = await client.getHistory(auditAlias, { limit: 50 });
    const plan = planUnknownExplanationSettlement({
      store: store as unknown as SettlementStore,
      history,
      mindId: config.mindId,
      workspaceId,
      interactionId,
      requestId,
      operatorUserId: config.operatorUserId,
      settledAt: nowIso(),
    });
    if (plan.disposition === 'already_settled') {
      output({ outcome: 'already_settled', interactionId, requestId });
      return EXIT_OK;
    }
    if (
      argumentValue('--confirm-presentation') !== plan.presentationSha256
    ) {
      output({
        outcome: 'confirmation_required',
        presentation: plan.presentation,
        presentationSha256: plan.presentationSha256,
        remediation:
          'Review the complete settlement presentation, then repeat the same command with --confirm-presentation set to this exact digest.',
      });
      return EXIT_CONSENT_REQUIRED;
    }
    const committed = store.commitPersonalTrustLensExplanation(
      plan.commitInput,
    );
    const danglingAfter = (
      store.listDanglingMindsInteractions() as readonly unknown[]
    ).length;
    output({
      outcome: committed.disposition,
      interactionId,
      requestId,
      replyFingerprint: plan.commitInput.audit.replyFingerprint,
      danglingInteractionsRemaining: danglingAfter,
      note: 'settled from the already-paid reply via read-only history; no message sent, no Cognition spent',
    });
    return EXIT_OK;
  } catch (error) {
    if (error instanceof SettlementRefusedError) {
      output({ outcome: 'refused', code: error.code, detail: error.message });
      return EXIT_BLOCKED;
    }
    output(renderFailure(error));
    return EXIT_FAILED;
  } finally {
    store.close();
  }
};

const subcommand = process.argv[2];
let exitCode: number;
switch (subcommand) {
  case 'doctor':
    exitCode = await doctor();
    break;
  case 'task':
    exitCode = await task();
    break;
  case 'introduce':
    exitCode = paidPathMoved('introduce', 'followup.operator_message');
    break;
  case 'capture-once':
    exitCode = paidPathMoved(
      'capture-once',
      'capture.memory_extraction',
      'PREPARATION_VARIANT_CANNOT_SETTLE',
    );
    break;
  case 'continue-work':
    exitCode = await continueWork();
    break;
  case 'simulations':
    exitCode = simulations();
    break;
  case 'attention':
    exitCode = attention();
    break;
  case 'attention-act':
    exitCode = attentionAct();
    break;
  case 'promote':
    exitCode = promote();
    break;
  case 'reconcile':
    exitCode = await reconcile();
    break;
  case 'displacement-probe':
    exitCode = paidPathMoved('displacement-probe', 'probe.native_recall');
    break;
  case 'binding':
    exitCode = binding();
    break;
  case 'pending':
    exitCode = pending();
    break;
  case 'review':
    exitCode = review();
    break;
  case 'recall-once':
    exitCode = paidPathMoved('recall-once', 'conversation.grounded_recall');
    break;
  case 'settle-unknown':
    exitCode = await settleUnknown();
    break;
  default:
    output({
      outcome: 'usage',
      usage:
        'live-minds.ts <doctor|task|binding|pending|review|continue-work|simulations|attention|attention-act|promote|reconcile|settle-unknown> [options]',
      note: 'doctor/binding/pending/review/simulations/attention/attention-act/promote and continue-work --stub are network-free or local; reconcile and settle-unknown issue read-only GETs and never spend; task is the only paid entry point — it prepares and confirms one durable Minds task over the loopback API (private request via stdin redirect, SEND <last 12 digest characters> confirmation on this terminal, single send by the API-owned Runner, result in the Continuum Task Inbox); the closed synchronous paid subcommands (capture-once, recall-once, introduce, displacement-probe, continue-work without --stub) answer paid_path_moved with the exact replacement',
    });
    exitCode = EXIT_BLOCKED;
}
process.exit(exitCode);
