/**
 * Live Minds connection entry (server-side, operator-invoked).
 *
 * Subcommands:
 *   doctor        Read-only list/get/balance probe: GETs only, no spend.
 *   capture-once  One real capture. Requires --consent-cognition-spend.
 *   recall-once   One real grounded recall. Requires --consent-cognition-spend
 *                 AND --consent-memory-egress (after reviewing the printed
 *                 egress manifest, which names the exact payload hash).
 *
 * Environment (see resolveLiveEnvironment): CONTINUUM_MIND_ID,
 * CONTINUUM_DB_PATH, CONTINUUM_JOURNAL_ANCHOR_PATH,
 * CONTINUUM_OPERATOR_USER_ID, optional CONTINUUM_SECRET_BROKER_SOCKET,
 * CONTINUUM_MIN_COGNITION_FLOOR (>0), CONTINUUM_MAX_LIVE_CALLS_PER_DAY.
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
const domainModule = await import(dist('continuum-memory-domain'));
const reconciliationModule = await import(dist('reconciliation'));
const contractsModule = await import(dist('contracts'));

const {
  BrokerMindsClient,
  MindsApiError,
  MindsRuntimeControl,
  VerifiableMindsAdapter,
  conversationAlias,
  createMindsBrokerInvoker,
  createMindsEgressApproval,
} = adapterModule;
const { DEFAULT_BROKER_SOCKET, callBroker } = brokerChannelModule;
const { ContinuumSQLiteStore } = storageModule;
const {
  AttentionDeskController,
  CAPABILITY_MANIFEST_VERSION,
  CaptureToMemoryController,
  ContinueWorkController,
  GroundedRecallController,
  MindsBackedCaptureExtractor,
  MindsBackedContinuationProvider,
  MindsBackedGroundedAnswerer,
  ProposalGate,
  SQLiteMindsAuditSink,
  STUB_PRINCIPAL_SERVICE_ID,
  StubContinuationProvider,
  attentionActionPresentation,
  buildExactEgressManifest,
  resolveLiveEnvironment,
  runLivePreflight,
  StoreBackedMindsAdmission,
  sendAuditedOperatorMessage,
} = controllerModule;
const { CONTINUUM_POLICY_VERSION, CONTINUUM_PROTOCOL_VERSION } =
  contractsModule;
const { sha256CanonicalJson } = kernelModule;
const { scopesOverlap } = domainModule;
const {
  buildCognitionUsageReport,
  buildCorrectionBrief,
  buildReconciliationObservation,
} = reconciliationModule;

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
  const index = process.argv.indexOf(flag);
  if (index === -1) return undefined;
  return process.argv[index + 1];
};
const hasFlag = (flag: string): boolean => process.argv.includes(flag);

const nowIso = (): string => new Date().toISOString();
const windowStartIso = (): string =>
  new Date(Date.now() - 24 * 60 * 60 * 1_000).toISOString();
const freshRequestId = (): string =>
  argumentValue('--request') ?? `req_${randomUUID()}`;
const acknowledgedDangling = (): readonly string[] =>
  (argumentValue('--acknowledge-dangling') ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

class ConsentRequiredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConsentRequiredError';
  }
}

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

const buildAdapter = (store: InstanceType<typeof ContinuumSQLiteStore>) => {
  const client = createBrokerMindsClient();
  const admission = new StoreBackedMindsAdmission({
    store,
    config,
    windowStartIso,
    acknowledgedInteractionIds: acknowledgedDangling,
    cognitionSpendApproved: () => hasFlag('--consent-cognition-spend'),
    personalMemoryEgressApproved: () => hasFlag('--consent-memory-egress'),
    observeManifest: (
      manifest: ReturnType<typeof buildExactEgressManifest>,
    ) => output({ egressManifest: manifest }),
  });
  return {
    client,
    adapter: new VerifiableMindsAdapter({
      mindId: config.mindId,
      client,
      audit: new SQLiteMindsAuditSink(store),
      runtimeControl: new MindsRuntimeControl({
        maxCallsPerWindow: 4,
        windowMs: 60_000,
      }),
      minimumCognitionBalance: config.minimumCognitionBalance,
      maxPromptUtf8Bytes: 1_048_576,
      // minimax-m3 reply latency was observed at ~90-155s live; 180s cut it
      // close, so the wait runs near the adapter's 300s ceiling.
      timeoutMs: 280_000,
      admission,
    }),
  };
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

const spendGate = (
  store: InstanceType<typeof ContinuumSQLiteStore>,
): number | null => {
  const preflight = runLivePreflight(
    store,
    config,
    windowStartIso(),
    acknowledgedDangling(),
  );
  if (preflight.blocked) {
    output({ outcome: 'blocked', reasons: preflight.reasons, preflight });
    return EXIT_BLOCKED;
  }
  if (!hasFlag('--consent-cognition-spend')) {
    output({
      outcome: 'consent_required',
      consent: '--consent-cognition-spend',
      detail:
        'This subcommand sends one real message to your Mind and consumes Cognition. Re-run with --consent-cognition-spend to proceed.',
      remainingInWindow: preflight.remainingInWindow,
    });
    return EXIT_CONSENT_REQUIRED;
  }
  return null;
};

const captureOnce = async (): Promise<number> => {
  const workspaceId = argumentValue('--workspace');
  const rawText = argumentValue('--text');
  if (workspaceId === undefined || rawText === undefined) {
    output({
      outcome: 'usage',
      usage:
        'live-minds.ts capture-once --workspace <wsp_uuid> --text <source text> [--source-type manual] [--request <req_uuid>] --consent-cognition-spend',
    });
    return EXIT_BLOCKED;
  }
  const store = openStore();
  try {
    const gate = spendGate(store);
    if (gate !== null) return gate;
    const { client, adapter } = buildAdapter(store);
    const extractor = new MindsBackedCaptureExtractor(
      adapter,
      async (source: { workspaceId: string }) => ({
        egressApproval: createMindsEgressApproval({
          workspaceId: source.workspaceId,
          task: 'capture',
          privateInput: source,
          approvedBy: config.operatorUserId,
          approvedAt: nowIso(),
          expiresAt: new Date(Date.now() + 10 * 60 * 1_000).toISOString(),
        }),
      }),
    );
    const controller = new CaptureToMemoryController({
      store,
      extractor,
      controllerServiceId: 'svc_00000000-0000-4000-8000-000000000101',
    });
    const before = await client.getCognitionBalance(config.mindId);
    const occurredAt = nowIso();
    const result = await controller.capture({
      requestId: freshRequestId(),
      workspaceId,
      sourceType: argumentValue('--source-type') ?? 'manual',
      authorId: config.operatorUserId,
      rawText,
      occurredAt,
      createdAt: occurredAt,
    });
    const after = await client.getCognitionBalance(config.mindId);
    output({
      outcome: 'captured',
      extractionDisposition: result.extractionDisposition,
      memories: result.memories.map(
        (item: { memory: { memoryId: string; status: string } }) => ({
          memoryId: item.memory.memoryId,
          status: item.memory.status,
        }),
      ),
      cognition: {
        before: before.cognition,
        after: after.cognition,
        delta: before.cognition - after.cognition,
      },
    });
    return EXIT_OK;
  } catch (error) {
    output(renderFailure(error));
    return EXIT_FAILED;
  } finally {
    store.close();
  }
};

const recallOnce = async (): Promise<number> => {
  const workspaceId = argumentValue('--workspace');
  const question = argumentValue('--question');
  if (workspaceId === undefined || question === undefined) {
    output({
      outcome: 'usage',
      usage:
        'live-minds.ts recall-once --workspace <wsp_uuid> --question <text> [--scope /path] [--request <req_uuid>] --consent-cognition-spend --consent-memory-egress',
    });
    return EXIT_BLOCKED;
  }
  const store = openStore();
  try {
    const gate = spendGate(store);
    if (gate !== null) return gate;
    const { client, adapter } = buildAdapter(store);
    const realAnswerer = new MindsBackedGroundedAnswerer(
      adapter,
      async (context: unknown) => ({
        egressApproval: createMindsEgressApproval({
          workspaceId,
          task: 'conversation',
          privateInput: context,
          approvedBy: config.operatorUserId,
          approvedAt: nowIso(),
          expiresAt: new Date(Date.now() + 10 * 60 * 1_000).toISOString(),
        }),
      }),
    );
    const controller = new GroundedRecallController({
      store,
      provider: realAnswerer,
      contextByteBudget: 900_000,
    });
    const before = await client.getCognitionBalance(config.mindId);
    const result = await controller.answerGrounded({
      requestId: freshRequestId(),
      workspaceId,
      question,
      ...(argumentValue('--scope') === undefined
        ? {}
        : { scopePath: argumentValue('--scope') }),
      askedAt: nowIso(),
    });
    const after = await client.getCognitionBalance(config.mindId);
    output({
      outcome: 'answered',
      disposition: result.disposition,
      answerOrigin: result.answerOrigin,
      answer: result.answer.answer,
      usedMemoryIds: result.answer.usedMemoryIds,
      uncertainty: result.answer.uncertainty,
      unsupportedClaims: result.answer.unsupportedClaims,
      receiptId: result.receipt.receiptId,
      staleMemoryIds: result.staleMemoryIds,
      cognition: {
        before: before.cognition,
        after: after.cognition,
        delta: before.cognition - after.cognition,
      },
    });
    return EXIT_OK;
  } catch (error) {
    if (error instanceof ConsentRequiredError) {
      output({
        outcome: 'consent_required',
        consent: '--consent-memory-egress',
        detail: error.message,
      });
      return EXIT_CONSENT_REQUIRED;
    }
    output(renderFailure(error));
    return EXIT_FAILED;
  } finally {
    store.close();
  }
};

/**
 * One-time alias onboarding. The live 2026-08-06 first-contact test showed
 * the persistent Mind correctly refusing contract payloads from a system it
 * was never introduced to; this operator-voiced message answers its
 * questions and grants the standing instruction, asked to be recorded as a
 * tenet. It costs one reply.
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

const introduce = async (): Promise<number> => {
  const workspaceId = argumentValue('--workspace');
  if (workspaceId === undefined) {
    output({
      outcome: 'usage',
      usage:
        'live-minds.ts introduce --workspace <wsp_uuid> --consent-cognition-spend',
    });
    return EXIT_BLOCKED;
  }
  const store = openStore();
  try {
    output({ introductionToSend: INTRODUCTION_TEXT });
    const gate = spendGate(store);
    if (gate !== null) return gate;
    const client = createBrokerMindsClient();
    const approval = createMindsEgressApproval({
      workspaceId,
      task: 'followup',
      privateInput: INTRODUCTION_TEXT,
      approvedBy: config.operatorUserId,
      approvedAt: nowIso(),
      expiresAt: new Date(Date.now() + 10 * 60 * 1_000).toISOString(),
    });
    const result = await sendAuditedOperatorMessage({
      store,
      client,
      mindId: config.mindId,
      workspaceId,
      messageText: INTRODUCTION_TEXT,
      egressApproval: approval,
      minimumCognitionBalance: config.minimumCognitionBalance,
      timeoutMs: 180_000,
      interactionIdFactory: () => `min_${randomUUID()}`,
      now: nowIso,
    });
    const balanceAfter = await client.getCognitionBalance(config.mindId);
    output({
      outcome: 'acknowledged',
      interactionId: result.interactionId,
      alias: result.alias,
      mindReply: result.replyText,
      cognition: {
        before: result.cognitionBalanceBefore,
        after: balanceAfter.cognition,
        delta: result.cognitionBalanceBefore - balanceAfter.cognition,
      },
      note: 'operator onboarding is durably audited as a followup interaction and consumes the same completed-call allowance as every other live message',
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
 * Step 10 Continue Work. `--stub` runs the scripted stub principal: the full
 * envelope → policy → CAS → durable-record loop with zero network and zero
 * Cognition. Without `--stub` it is a real Mind generation and requires the
 * same two consents as recall (the creative context egresses verified
 * memory content).
 */
const continueWork = async (): Promise<number> => {
  const workspaceId = argumentValue('--workspace');
  const brief = argumentValue('--brief');
  const useStub = hasFlag('--stub');
  if (workspaceId === undefined || brief === undefined) {
    output({
      outcome: 'usage',
      usage:
        'live-minds.ts continue-work --workspace <wsp_uuid> --brief <text> [--scope /path] [--request <req_uuid>] (--stub | --consent-cognition-spend --consent-memory-egress)',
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
      displayName: useStub ? '常驻 Mind（stub 演练）' : '常驻 Mind',
      workspaceId,
      mindId: config.mindId,
      ruleId: null,
      ruleVersion: null,
    };
    let provider;
    let client = null;
    if (useStub) {
      provider = new StubContinuationProvider();
    } else {
      const gateResult = spendGate(store);
      if (gateResult !== null) return gateResult;
      const built = buildAdapter(store);
      client = built.client;
      provider = new MindsBackedContinuationProvider(
        built.adapter,
        async (context: { workspaceId: string; activeMemories: readonly { memoryId: string; subject: string; canonicalClaim: string }[]; rejectedMemories: readonly { memoryId: string }[] }) => {
          output({
            egressManifest: buildExactEgressManifest(
              'creation',
              context.workspaceId,
              context,
            ),
          });
          if (!hasFlag('--consent-memory-egress')) {
            throw new ConsentRequiredError(
              'the manifest above lists the verified memory content that would leave this machine; re-run with --consent-memory-egress to approve exactly this payload hash',
            );
          }
          return {
            egressApproval: createMindsEgressApproval({
              workspaceId: context.workspaceId,
              task: 'creation',
              privateInput: context,
              approvedBy: config.operatorUserId,
              approvedAt: nowIso(),
              expiresAt: new Date(Date.now() + 10 * 60 * 1_000).toISOString(),
            }),
          };
        },
      );
    }
    const continueController = new ContinueWorkController({
      store,
      gate,
      provider,
    });
    const before = client === null ? null : await client.getCognitionBalance(config.mindId);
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
    const after = client === null ? null : await client.getCognitionBalance(config.mindId);
    output({
      outcome: result.receipt.outcome,
      replayed: result.replayed,
      verdict: result.decision?.verdict ?? null,
      evidenceTaint: result.decision?.evidenceTaint ?? null,
      provider: useStub ? 'stub' : 'mind',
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
      cognition:
        before === null || after === null
          ? null
          : {
              before: before.cognition,
              after: after.cognition,
              delta: before.cognition - after.cognition,
            },
      note: useStub
        ? 'stub run: no network, no Cognition; the record carries provider=stub and can never pass as a Mind output'
        : 'live Mind generation through the same envelope and gate as the stub',
    });
    return result.receipt.outcome === 'simulated' ||
      result.receipt.outcome === 'executed' ||
      result.receipt.outcome === 'confirmed_executed'
      ? EXIT_OK
      : EXIT_FAILED;
  } catch (error) {
    if (error instanceof ConsentRequiredError) {
      output({
        outcome: 'consent_required',
        consent: '--consent-memory-egress',
        detail: error.message,
      });
      return EXIT_CONSENT_REQUIRED;
    }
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

/**
 * Step 12 displacement loop, live half. Without consent it prints the probe
 * plan (question, expectations, classifier version) and exits; with
 * --consent-cognition-spend it sends one real isolated probe (no verified
 * memory injected), classifies the observable reply locally, and prints the
 * non-authoritative observation plus — on divergence — the typed correction
 * brief. Rotation stays an operator decision.
 */
const displacementProbe = async (): Promise<number> => {
  const workspaceId = argumentValue('--workspace');
  const question = argumentValue('--question');
  if (workspaceId === undefined || question === undefined) {
    output({
      outcome: 'usage',
      usage:
        'live-minds.ts displacement-probe --workspace <wsp_uuid> --question <text> [--scope /path] --consent-cognition-spend',
    });
    return EXIT_BLOCKED;
  }
  const store = openStore();
  try {
    const scope = argumentValue('--scope') ?? '/';
    const memories = store.listMemories(workspaceId);
    const expectedActive = memories.filter(
      (memory: { status: string; scopePath: string }) =>
        memory.status === 'active' && scopesOverlap(memory.scopePath, scope),
    );
    const stalePredecessors = memories.filter(
      (memory: { status: string }) =>
        memory.status === 'superseded' || memory.status === 'retracted',
    );
    output({
      probePlan: {
        question,
        isolationMode: 'NO_VERIFIED_MEMORY_INJECTED',
        classifier: 'v1 (normalized verbatim containment; entailment is not locally decidable)',
        expectedActiveClaims: expectedActive.map(
          (memory: { memoryId: string; canonicalClaim: string }) => ({
            memoryId: memory.memoryId,
            canonicalClaim: memory.canonicalClaim,
          }),
        ),
        stalePredecessorCount: stalePredecessors.length,
      },
    });
    const gate = spendGate(store);
    if (gate !== null) return gate;
    const { adapter } = buildAdapter(store);
    const probe = {
      workspaceId,
      question,
      isolationMode: 'NO_VERIFIED_MEMORY_INJECTED' as const,
    };
    const invocation = await adapter.probeNativeRecall(probe, {
      egressApproval: createMindsEgressApproval({
        workspaceId,
        task: 'probe',
        privateInput: probe,
        approvedBy: config.operatorUserId,
        approvedAt: nowIso(),
        expiresAt: new Date(Date.now() + 10 * 60 * 1_000).toISOString(),
      }),
    });
    const observation = buildReconciliationObservation(
      {
        interactionId: invocation.receipt.interactionId,
        workspaceId,
        observedAt: nowIso(),
      },
      {
        outcome: {
          observedText: invocation.value.observedText,
          abstained: invocation.value.abstained,
        },
        expectedActive,
        stalePredecessors,
      },
    );
    const divergent =
      observation.classification !== 'ALIGNED' &&
      observation.classification !== 'ABSTAINED' &&
      observation.classification !== 'UNTESTABLE' &&
      expectedActive.length > 0;
    output({
      outcome: 'probed',
      observation,
      correctionBrief: divergent
        ? buildCorrectionBrief(observation, expectedActive)
        : null,
      note: divergent
        ? 'divergence observed: send the correction brief in a normal message, re-probe, and rotate the alias if divergence persists (ADR-002)'
        : 'no correction needed from this probe',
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
  case 'introduce':
    exitCode = await introduce();
    break;
  case 'capture-once':
    exitCode = await captureOnce();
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
    exitCode = await displacementProbe();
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
    exitCode = await recallOnce();
    break;
  case 'settle-unknown':
    exitCode = await settleUnknown();
    break;
  default:
    output({
      outcome: 'usage',
      usage:
        'live-minds.ts <doctor|introduce|binding|capture-once|pending|review|recall-once|continue-work|simulations|attention|attention-act|promote|reconcile|displacement-probe|settle-unknown> [options]',
      note: 'doctor/binding/pending/review/simulations/attention/attention-act/promote and continue-work --stub are network-free or local; reconcile and settle-unknown issue read-only GETs and never spend; introduce, the -once subcommands, live continue-work, and displacement-probe require explicit consent flags and are the only Cognition-spending entry points in this repository',
    });
    exitCode = EXIT_BLOCKED;
}
process.exit(exitCode);
