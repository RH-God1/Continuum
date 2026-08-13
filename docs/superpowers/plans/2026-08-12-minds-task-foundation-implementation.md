# Minds Task Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 建立 Action-backed Minds 任务的严格合同、Schema 14／Anchor v5 权威记录、精确确认和按发送尝试计数的消费安全地基，整个阶段不调用网络。

**Architecture:** 新的任务合同单独放在 `packages/contracts/src/minds-task.ts`，任务 ID 复用 Action ID；Capability Registry 增加 deferred Action lane，但不伪装成同步 ActionAdapter。Store 以四张 append-only journals 保存 Preparation、Control、Notification、当前缺失的 memory-conflict explanation／followup／probe 结果及仅 authority-drifted creation recovered draft，并把它们纳入 Anchor v5；确认通过一个窄原子 bundle 同时提交 Preparation、Action requested／authorized 和 Gate receipt。

**Tech Stack:** TypeScript、Zod、Continuum Action/Gate contracts、SQLite STRICT tables、Journal Anchor、Vitest。

## Global Constraints

- 所有测试必须离线，Provider message count 必须保持 0。
- `taskId` 必须直接等于 `actionId`；不得新增 Job ID 或第二状态机。
- 六个 transport task 和八个 task variant 必须 exhaustively mapped。
- `executionMode` 与 `MindsTaskSafetyPolicy` 只能由服务端创建；所有 schemas 使用 `.strict()`。
- 默认安全策略：一个 unresolved／Mind、5 分钟 attention、15 分钟 circuit、自动 GET recovery 最长 24 小时、confirmation `sendBy` 不超过 10 分钟。生产 Broker lane 的 attempted-send cap 默认 0；8 仅是 fake Provider 的合同上界，获批单次 canary 只能是 1。
- Schema 14 与 Anchor v5 只能在 disposable fixture／clone 中测试；live DB／Anchor 不得打开迁移。新 build 必须继续支持 Schema 13／Anchor v4 的旧能力，但在该模式下新 Minds Task writes 稳定拒绝。
- 新 authority tables 必须 append-only、digest verified、Workspace scoped、Anchor covered。
- 不改动现有本地 recall scope 语义，不读取 API Key，不引入网络依赖。

### Task 0: 建立或复用经验证的恢复基线

**Files:**
- Read: `BACKUP_POLICY.md`
- Read/Modify only when a new verified backup is created: `BACKUP_MANIFEST.md`
- Create only when content changed: external backup under `/Users/r/Backups/Continuum/`
- Create temporary manifests/scripts only under `.agent-tmp/CONTINUUM-MINDS-TASK-RECOVERY-20260812/`

**Interfaces:**
- Consumes: current tracked/untracked worktree fingerprint、current live DB/Anchor pair fingerprint、existing verified manifest rows。
- Produces: a reused `backup_id` or a new verified scope baseline and executable restore receipt；零 product code／DB mutation。

- [ ] **Step 1: 记录 pre-mutation 状态与精确范围**

记录 `git rev-parse HEAD`、branch、`git status --short`，列出后续四个计划会修改的源码／测试／文档；检查 API/Worker 是否在写 active pair。不能用 `git clean/reset/checkout`，不能为了干净状态覆盖当前计划文档。

- [ ] **Step 2: 去重后建立恢复点**

按 `BACKUP_POLICY.md` 计算正式工作树与 live pair 指纹并查询 Manifest。若同 source/scope/hash 已有 VERIFIED 项，记录 `REUSED_EXISTING_BACKUP`；否则建立名称清晰的新外部范围备份。对 active SQLite 只使用 `scripts/lib/sqlite-verification-snapshot.ts` 提供的一致性 snapshot；禁止普通 Store open，因为它可能重建投影或改变字节。备份不含 Key、Keychain item、Broker Socket/log。

- [ ] **Step 3: 验证与恢复演练**

比较文件数、bytes、mode、SHA-256；对快照 DB 执行 `quick_check`，对复制后的 DB/Anchor pair 做只读 reopen/Anchor verification；在隔离路径演练恢复，不能覆盖 active files。写入 Manifest 的准确 path、验证结果和停止服务→保留失败版→成对恢复→重验→启动顺序。

- [ ] **Step 4: Gate 0 判定**

只有 VERIFIED 或 REUSED_EXISTING_BACKUP 才进入 Task 1。失败候选保留审计但不能用于恢复；状态 `VALIDATION_INCOMPLETE`，零实现修改。该基线只授权源码实施中的恢复，不授权 live migration。

---

### Task 1: 修复悬空任务补救命令的真实语法

**Files:**
- Create: `scripts/lib/live-minds-args.ts`
- Create: `tests/live-minds-args.test.ts`
- Modify: `scripts/live-minds.ts:139-154`
- Modify: `packages/controller/src/live-gates.ts:128-151`
- Modify: `packages/controller/test/grounded-recall.test.ts:630-680`

**Interfaces:**
- Consumes: Node `argv: readonly string[]`。
- Produces: `argumentValue(argv, flag): string | undefined`、`commaSeparatedArgument(argv, flag): readonly string[]`、`renderDanglingAcknowledgement(ids): string`。

- [ ] **Step 1: 写 parser 与生成文案的失败测试**

```ts
import {
  argumentValue,
  commaSeparatedArgument,
  renderDanglingAcknowledgement,
} from '../scripts/lib/live-minds-args.js';

it('renders the exact grammar accepted by the parser', () => {
  const ids = ['min_11111111-1111-4111-8111-111111111111'];
  const rendered = renderDanglingAcknowledgement(ids);
  expect(rendered).toBe('--acknowledge-dangling min_11111111-1111-4111-8111-111111111111');
  const argv = ['node', 'live-minds.ts', ...rendered.split(' ')];
  expect(commaSeparatedArgument(argv, '--acknowledge-dangling')).toEqual(ids);
});

it('keeps historical equals-form remediation executable', () => {
  expect(
    argumentValue(
      ['node', 'live-minds.ts', '--acknowledge-dangling=min_11111111-1111-4111-8111-111111111111'],
      '--acknowledge-dangling',
    ),
  ).toBe('min_11111111-1111-4111-8111-111111111111');
});

it('rejects duplicate mixed forms instead of choosing one', () => {
  expect(() => argumentValue([
    'node', 'live-minds.ts',
    '--acknowledge-dangling', 'min_11111111-1111-4111-8111-111111111111',
    '--acknowledge-dangling=min_22222222-2222-4222-8222-222222222222',
  ], '--acknowledge-dangling')).toThrow(/exactly once/u);
});
```

- [ ] **Step 2: 运行测试并确认失败原因是模块不存在**

Run: `corepack pnpm exec vitest run tests/live-minds-args.test.ts`

Expected: FAIL，包含 `Cannot find module '../scripts/lib/live-minds-args.js'`。

- [ ] **Step 3: 实现单一 parser 事实源与正确 remediation**

```ts
export const argumentValue = (
  argv: readonly string[],
  flag: string,
): string | undefined => {
  const candidates: string[] = [];
  let occurrences = 0;
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === flag) {
      occurrences += 1;
      const next = argv[index + 1];
      if (next !== undefined && !next.startsWith('--')) candidates.push(next);
    } else if (argv[index]?.startsWith(`${flag}=`) === true) {
      occurrences += 1;
      const inline = argv[index]!.slice(flag.length + 1);
      if (inline.length > 0) candidates.push(inline);
    }
  }
  if (occurrences > 1) throw new Error(`${flag} must appear exactly once`);
  return candidates[0];
};

export const commaSeparatedArgument = (
  argv: readonly string[],
  flag: string,
): readonly string[] =>
  Object.freeze(
    (argumentValue(argv, flag) ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter((value) => value.length > 0),
  );

export const renderDanglingAcknowledgement = (
  ids: readonly string[],
): string => `--acknowledge-dangling ${ids.join(',')}`;
```

在 `live-minds.ts` 中改为 `argumentValue(process.argv, flag)`；`runLivePreflight` 的错误文案调用 `renderDanglingAcknowledgement`，不再手写 `=<id,id>`。生成器统一输出空格形式，parser 为已经留在旧日志或操作记录中的等号形式保留兼容；两种形式同时出现时失败关闭。

- [ ] **Step 4: 运行定向与相邻测试**

Run: `corepack pnpm exec vitest run tests/live-minds-args.test.ts packages/controller/test/grounded-recall.test.ts`

Expected: PASS；grounded-recall 断言新文案包含 `--acknowledge-dangling min_...` 且不含 `--acknowledge-dangling=`；parser 同时对历史等号形式通过。

- [ ] **Step 5: 提交补救命令修复**

```bash
git add scripts/lib/live-minds-args.ts scripts/live-minds.ts tests/live-minds-args.test.ts packages/controller/src/live-gates.ts packages/controller/test/grounded-recall.test.ts
git commit -m "fix: make Minds recovery command executable"
```

### Task 2: 冻结任务、变体、身份和安全策略合同

**Files:**
- Create: `packages/contracts/src/minds-task.ts`
- Create: `packages/controller/src/service-identities.ts`
- Modify: `packages/contracts/src/primitives.ts:1-90`
- Modify: `packages/contracts/src/index.ts`
- Modify: `packages/contracts/test/schema-boundaries.test.ts`
- Modify: `packages/minds-adapter/src/types.ts:29-190`
- Modify: `packages/controller/src/capture-note.ts`
- Modify: `packages/controller/src/index.ts`
- Modify: `packages/controller/src/capabilities.ts:15-275`
- Modify: `packages/controller/test/behavioral-ci.test.ts`
- Modify: `apps/api/src/server.ts`
- Modify: `apps/api/test/api.test.ts`

**Interfaces:**
- Consumes: `ActionIdSchema`、`RequestIdSchema`、`WorkspaceIdSchema`、`ServiceIdSchema`、`Sha256DigestSchema`。
- Produces: 合同层唯一六值 `MindsTransportTaskSchema`、`MindsAuditPhaseSchema`、`MindsAliasSchema`、`MindsTaskVariantSchema`、`MindsExecutionModeSchema`、`MindsTaskSafetyPolicySchema`、`MindsTaskProviderRequestV2Schema`、`MindsTaskRuntimeAuthorizationSchema`、`ConfirmedMindsTaskPreparationSchema`、`MindsTaskGateExecutionReferenceSchema`、`MindsTaskControlEventSchema`、`MindsTaskNotificationEventSchema`、`MindsOperationalResultSchema`、`transportTaskForVariant()`、`mindsCapabilityIdForVariant()`，以及全运行时唯一的 `CONTINUUM_API_CONTROLLER_SERVICE_ID`。Adapter 只做 `MindsTaskSchema = MindsTransportTaskSchema` 兼容重导出，并从 contracts 重用 audit phase，不再拥有另一份枚举。

- [ ] **Step 1: 写八变体 exhaustiveness 与 strictness 失败测试**

```ts
const VARIANTS = [
  'capture.memory_extraction',
  'conversation.grounded_recall',
  'creation.continue_work',
  'explanation.personal_trust_lens',
  'explanation.memory_conflict',
  'followup.operator_message',
  'followup.commitment_draft',
  'probe.native_recall',
] as const;

it('maps every task variant to one explicit capability', () => {
  expect(VARIANTS.map(mindsCapabilityIdForVariant)).toEqual([
    'source.capture',
    'recall.answer',
    'minds.creation.continue-work',
    'minds.explanation.personal-trust-lens',
    'minds.explanation.memory-conflict',
    'minds.followup.operator-message',
    'minds.followup.commitment-draft',
    'minds.probe.native-recall',
  ]);
});

it('keeps execution mode and the safety policy strict', () => {
  expect(MindsExecutionModeSchema.safeParse('client_selected').success).toBe(false);
  expect(() => MindsTaskSafetyPolicySchema.parse({
    protocol: 'continuum.minds-task-safety-policy.v1',
    baseUnresolvedPerMind: 1,
    maxDifferentAliasOverrides: 1,
    attentionAfterMs: 300_000,
    circuitOpenAfterMs: 900_000,
    attemptWindowMs: 86_400_000,
    automaticRecoveryHorizonMs: 86_400_000,
    attemptBudgetScope: 'continuum_instance_minds_credential',
    preflightRetryMs: 30_000,
    minimumCognitionBalance: 1,
    maxAttemptedSendsPerWindow: 8,
    maxSendDelayMs: 600_000,
    allowOneDifferentAliasOverride: true,
    clientOverride: true,
  })).toThrow();
});

it('uses one stable API controller identity across authorization and restart', () => {
  expect(CONTINUUM_API_CONTROLLER_SERVICE_ID).toBe(
    'svc_00000000-0000-4000-8000-000000000101',
  );
  expect(NOTE_CAPTURE_CONTROLLER_SERVICE_ID).toBe(
    CONTINUUM_API_CONTROLLER_SERVICE_ID,
  );
  expect(createTestApi().mindsTaskServicePrincipalId).toBe(
    CONTINUUM_API_CONTROLLER_SERVICE_ID,
  );
});
```

- [ ] **Step 2: 运行 contracts 测试并确认 symbols 尚不存在**

Run: `corepack pnpm --filter @continuum/contracts test`

Expected: FAIL，TypeScript/Vitest 报 `MindsTaskVariantSchema` 或 `mindsCapabilityIdForVariant` 未导出。

- [ ] **Step 3: 添加 IDs 与严格合同**

在 `primitives.ts` 增加：

```ts
export const MindsTaskPreparationIdSchema = prefixedUuid('mtp');
export const MindsTaskControlEventIdSchema = prefixedUuid('mtc');
export const MindsTaskNotificationEventIdSchema = prefixedUuid('mtn');
export const MindsOperationalResultIdSchema = prefixedUuid('mor');

export type ActionId = z.infer<typeof ActionIdSchema>;
export type RequestId = z.infer<typeof RequestIdSchema>;
export type PrincipalId = z.infer<typeof PrincipalIdSchema>;
export type MindsTaskPreparationId = z.infer<typeof MindsTaskPreparationIdSchema>;
export type MindsTaskControlEventId = z.infer<typeof MindsTaskControlEventIdSchema>;
export type MindsTaskNotificationEventId = z.infer<typeof MindsTaskNotificationEventIdSchema>;
export type MindsOperationalResultId = z.infer<typeof MindsOperationalResultIdSchema>;
export type CanonicalTimestamp = z.infer<typeof CanonicalTimestampSchema>;
```

在 `minds-task.ts` 实现核心枚举和策略：

```ts
export const MindsTransportTaskSchema = z.enum([
  'capture',
  'conversation',
  'creation',
  'explanation',
  'followup',
  'probe',
]);

export const MindsAuditPhaseSchema = z.enum([
  'STARTED',
  'COMPLETION_UNKNOWN',
  'COMPLETED',
  'FAILED',
  'REJECTED',
]);

export const MindsAliasSchema = z.string().regex(
  /^ctm-[0-9a-f]{20}-(?:capture|conversation|creation|explanation|followup|probe)$/u,
);

export const MindsTaskVariantSchema = z.enum([
  'capture.memory_extraction',
  'conversation.grounded_recall',
  'creation.continue_work',
  'explanation.personal_trust_lens',
  'explanation.memory_conflict',
  'followup.operator_message',
  'followup.commitment_draft',
  'probe.native_recall',
]);

export const MindsExecutionModeSchema = z.enum([
  'continuum_local',
  'minds_paid',
  'simulation',
]);

export const MindsTaskSafetyPolicySchema = z.object({
  protocol: z.literal('continuum.minds-task-safety-policy.v1'),
  baseUnresolvedPerMind: z.literal(1),
  maxDifferentAliasOverrides: z.literal(1),
  attentionAfterMs: z.literal(300_000),
  circuitOpenAfterMs: z.literal(900_000),
  attemptWindowMs: z.literal(86_400_000),
  automaticRecoveryHorizonMs: z.literal(86_400_000),
  attemptBudgetScope: z.literal('continuum_instance_minds_credential'),
  preflightRetryMs: z.literal(30_000),
  minimumCognitionBalance: z.number().finite().positive().max(1_000_000_000),
  maxAttemptedSendsPerWindow: z.number().int().min(0).max(8),
  maxSendDelayMs: z.number().int().min(1).max(600_000),
  allowOneDifferentAliasOverride: z.literal(true),
}).strict();

export type MindsTransportTask = z.infer<typeof MindsTransportTaskSchema>;
export type MindsAuditPhase = z.infer<typeof MindsAuditPhaseSchema>;
export type MindsTaskVariant = z.infer<typeof MindsTaskVariantSchema>;
export type MindsTaskSafetyPolicy = z.infer<typeof MindsTaskSafetyPolicySchema>;
```

`ConfirmedMindsTaskPreparationSchema` 使用以下明确 shape。合同层只表达可序列化 JSON 形状；HTTP JSON 本身无法表达循环引用，而 Controller 构造器仍必须在哈希前用 `assertPlainJsonData()` 显式拒绝内部 caller 传入的 function、undefined、BigInt、非有限数字和循环引用：

```ts
export type CanonicalJsonValue =
  | null
  | boolean
  | number
  | string
  | readonly CanonicalJsonValue[]
  | { readonly [key: string]: CanonicalJsonValue };

export type CanonicalJsonObject = {
  readonly [key: string]: CanonicalJsonValue;
};

export const CanonicalJsonValueSchema: z.ZodType<CanonicalJsonValue> = z.lazy(() =>
  z.union([
    z.null(),
    z.boolean(),
    z.number().finite(),
    z.string(),
    z.array(CanonicalJsonValueSchema),
    z.record(z.string(), CanonicalJsonValueSchema),
  ]),
);

export const CanonicalJsonObjectSchema = z.record(
  z.string(),
  CanonicalJsonValueSchema,
);

export const MindsTaskProviderRequestV2Schema = z.object({
  protocol: z.literal('continuum.minds-task.v2'),
  task: MindsTransportTaskSchema,
  taskVariant: MindsTaskVariantSchema,
  responseNonce: z.string().regex(/^[A-Za-z0-9_-]{32,128}$/u),
  instruction: z.string().min(1).max(2_000),
  allowedMemoryIds: z.array(MemoryIdSchema).max(64),
  privateInput: CanonicalJsonObjectSchema,
  outputSchema: CanonicalJsonObjectSchema,
  responseFormatExample: CanonicalJsonObjectSchema,
}).strict().superRefine((value, context) => {
  if (transportTaskForVariant(value.taskVariant) !== value.task) {
    context.addIssue({ code: 'custom', path: ['task'], message: 'transport task does not match task variant' });
  }
});

export type MindsTaskProviderRequestV2 = z.infer<typeof MindsTaskProviderRequestV2Schema>;

export const MindsTaskActionParamsSchema = z.object({
  protocol: z.literal('continuum.minds-task-action-params.v1'),
  preparationId: MindsTaskPreparationIdSchema,
  preparationSha256: Sha256DigestSchema,
  transportTask: MindsTransportTaskSchema,
  taskVariant: MindsTaskVariantSchema,
  payloadSha256: Sha256DigestSchema,
  prepareRequestSha256: Sha256DigestSchema,
  requestSha256: Sha256DigestSchema,
  renderedManifestSha256: Sha256DigestSchema,
  sendBy: CanonicalTimestampSchema,
}).strict();

export const SelectedMemoryBindingSchema = z.object({
  memoryId: MemoryIdSchema,
  version: z.number().int().positive(),
  scopePath: MemoryScopePathSchema,
  recordSha256: Sha256DigestSchema,
  utf8Bytes: z.number().int().nonnegative().max(1_048_576),
}).strict();

export const WorkspaceAuthorityHeadSchema = z.object({
  sequence: z.number().int().nonnegative(),
  digest: Sha256DigestSchema,
}).strict();

export const MindsTaskRuntimeAuthorizationSchema = z.object({
  protocol: z.literal('continuum.minds-task-runtime-authorization.v1'),
  preparationId: MindsTaskPreparationIdSchema,
  actionId: ActionIdSchema,
  requestSha256: Sha256DigestSchema,
  servicePrincipalId: ServiceIdSchema,
  mode: z.literal('single_post_then_get_only'),
  allowedPreStartOperations: z.tuple([
    z.literal('mind.get'),
    z.literal('balance.get'),
    z.literal('conversation.get'),
    z.literal('conversation.ensure_idempotent'),
    z.literal('conversation.history.get'),
  ]),
  allowedSendOperation: z.literal('message.send_once_after_started'),
  allowedPostStartProviderReads: z.tuple([
    z.literal('mind.get'),
    z.literal('balance.get'),
    z.literal('conversation.get'),
    z.literal('conversation.history.get'),
    z.literal('usage.get_optional'),
  ]),
  allowedLocalTransitions: z.tuple([
    z.literal('completion_unknown'),
    z.literal('reconciling'),
    z.literal('settled_succeeded'),
    z.literal('settled_failed'),
  ]),
}).strict();

export const ConfirmedMindsTaskPreparationSchema = z.object({
  protocol: z.literal('continuum.confirmed-minds-task-preparation.v1'),
  preparationId: MindsTaskPreparationIdSchema,
  actionId: ActionIdSchema,
  taskId: ActionIdSchema,
  requestId: RequestIdSchema,
  workspaceId: WorkspaceIdSchema,
  mindId: z.string().uuid(),
  transportTask: MindsTransportTaskSchema,
  taskVariant: MindsTaskVariantSchema,
  executionMode: z.literal('minds_paid'),
  alias: MindsAliasSchema,
  selectedMemoryBindings: z.array(SelectedMemoryBindingSchema).max(64),
  canonicalProviderRequest: MindsTaskProviderRequestV2Schema,
  payloadSha256: Sha256DigestSchema,
  prepareRequestSha256: Sha256DigestSchema,
  requestSha256: Sha256DigestSchema,
  renderedManifestSha256: Sha256DigestSchema,
  confirmationTokenSha256: Sha256DigestSchema,
  authorityHead: WorkspaceAuthorityHeadSchema,
  responseNonceSha256: Sha256DigestSchema,
  confirmedBy: UserIdSchema,
  confirmedAt: CanonicalTimestampSchema,
  sendBy: CanonicalTimestampSchema,
  safetyPolicy: MindsTaskSafetyPolicySchema,
  runtimeAuthorization: MindsTaskRuntimeAuthorizationSchema,
}).strict().superRefine((value, context) => {
  if (value.taskId !== value.actionId) context.addIssue({ code: 'custom', message: 'taskId must equal actionId' });
  if (value.sendBy <= value.confirmedAt) context.addIssue({ code: 'custom', path: ['sendBy'], message: 'sendBy must follow confirmation' });
  if (value.runtimeAuthorization.actionId !== value.actionId) context.addIssue({ code: 'custom', path: ['runtimeAuthorization', 'actionId'], message: 'runtime authorization must bind the action' });
  if (value.runtimeAuthorization.preparationId !== value.preparationId) context.addIssue({ code: 'custom', path: ['runtimeAuthorization', 'preparationId'], message: 'runtime authorization must bind the preparation' });
  if (value.runtimeAuthorization.requestSha256 !== value.requestSha256) context.addIssue({ code: 'custom', path: ['runtimeAuthorization', 'requestSha256'], message: 'runtime authorization must bind the provider request' });
});

/**
 * The Gate authorizes a durable local Action request. It must not duplicate
 * the private Provider payload that is already bound by the Preparation.
 */
export const MindsTaskGateExecutionReferenceSchema = z.object({
  kind: z.literal('action.request'),
  requestId: RequestIdSchema,
  actionId: ActionIdSchema,
  capabilityId: CapabilityIdSchema,
  params: MindsTaskActionParamsSchema,
  effectKey: EffectKeySchema,
  goalId: z.null(),
  taskId: z.null(),
  scopePath: MemoryScopePathSchema,
}).strict();
```

`packages/controller/src/minds-task-preparation.ts` 中的构造 helper 必须先用 Minds v2 envelope schema 解析 `canonicalProviderRequest`，并对它、strict prepare request 和 presentation 调用 `assertPlainJsonData()`。Provider request 是唯一一份含私人 task／memory bytes 和原始 response nonce 的持久化副本；发送时只允许 `canonicalJson(canonicalProviderRequest)` 确定性生成 prompt，禁止同时保存另一份 `canonicalPrivateInput` 或 `canonicalPrompt`。helper 自行重算 `payloadSha256 = sha256CanonicalJson(canonicalProviderRequest.privateInput)`、`prepareRequestSha256 = sha256CanonicalJson({ workspaceId, request })`、`requestSha256 = sha256CanonicalJson(canonicalProviderRequest)`、`renderedManifestSha256 = sha256CanonicalJson(presentation)` 和 `responseNonceSha256 = \`sha256:${sha256Utf8(canonicalProviderRequest.responseNonce)}\``；不能信任 caller 传入的 digest。Coordinator 另从当次 Confirm 的 raw token 计算带前缀的 `confirmationTokenSha256`，只把 digest 交给 Store。token 明文不持久化；Provider request 不进入普通日志、通知、Action params 或 Gate execution input。

Provider request 的 `allowedMemoryIds` 必须严格升序、无重复，并与 `selectedMemoryBindings` 的 ID 集合逐字节相等；`transportTask`／`taskVariant`／alias suffix、payload/request/nonce digests、`confirmedAt < sendBy <= confirmedAt + safetyPolicy.maxSendDelayMs` 均由 Controller 构造器和 Store 在写入前独立重验。完整 canonical envelope 必须不超过 1,048,576 UTF-8 bytes；边界按 bytes 而非 JS 字符数测试。未选父 candidate 的任意 canary 不得出现在 Provider request。

`runtimeAuthorization` 是第一次 exact confirmation 的一部分，不是通用 service grant。Preparation builder 必须从当前 API runtime 的稳定 `ServiceId` 自行填入，caller 不得指定；确认 presentation 必须显示：固定 principal、Mind／alias、STARTED 前允许的 GET 与幂等 ensure、紧随耐久 STARTED 后对已确认 canonical request 的一次 `message.send`、STARTED 后 GET-only、持续到终态、pause 阻断 recovery GET，以及“不授权第二次 POST／新 Action／任意命令”。Store 同时重验 authorization 的 Action／Preparation／request digest 与 service kind。requested／authorized 事件 actor 是确认的人类；started、Minds Audit 与后台派生事件 actor 才是固定 service。重启后配置的 service ID 与记录不一致时只产出 `recovery_principal_mismatch` attention，不回退到别的 principal。

这里的稳定身份不是新生成的随机值。实现必须把 `apps/api/src/server.ts` 与
`packages/controller/src/capture-note.ts` 当前重复但相同的
`svc_00000000-0000-4000-8000-000000000101` 合并到
`packages/controller/src/service-identities.ts` 的
`CONTINUUM_API_CONTROLLER_SERVICE_ID` 单一事实源。`NOTE_CAPTURE_CONTROLLER_SERVICE_ID`
保留为兼容 alias，API、Preparation builder 和 restart fixture 都从该导出读取；配置、
HTTP body、环境变量和 caller 都不能覆盖它。该决定及禁止扩权边界冻结在
`docs/adr/ADR-012-prepared-minds-task-runtime-authorization.md`。

`MindsTaskGateExecutionReference` 是 Gate row 中唯一允许持久化的完整 execution input；其 `params` 同时成为 `ActionRequest.params`。Coordinator 必须从已构造的 Preparation 自行派生它，并重算 `preparationSha256 = sha256CanonicalJson(preparation)`；Store 在同一事务中逐字段重验 reference、Preparation 与 Proposal。它不得包含 `canonicalProviderRequest`、`privateInput`、`responseNonce`、`confirmationTokenSha256`、问题／brief／message、memory ID／正文或 reply。现有 Gate row 另有 `proposal_json`；为满足 Policy taint 重算，它的 `evidenceMemoryIds` 必须严格等于 Preparation 的已选 ID 集合，但不得含未选 ID、正文、scope 或版本内容。这里的 `taskId: null` 是有意为之：现有 `ActionRequest.taskId` 是 `PlanTaskId` 关联字段，不是公开 Minds task ID；公开 `taskId` 只在 Preparation／API summary 中等于 `actionId`。`confirmed_executed` 仅表示本地 `action.request` 已确认并持久化，绝不表示 `message.send` 已调用或 Provider 已收到；Provider 外部事实只由后续 Action STARTED 与 Minds Audit 记录。Contracts 不依赖 Memory Kernel，保持 `contracts ← memory-kernel/controller/adapter` 的依赖方向。

同文件还必须定义以下明确合同：

```ts
export const MindsCostObservationSchema = z.object({
  kind: z.enum(['balance_observed', 'usage_window_observed', 'provider_per_call_unavailable']),
  observedAt: CanonicalTimestampSchema,
  windowStart: CanonicalTimestampSchema.nullable(),
  windowEnd: CanonicalTimestampSchema.nullable(),
  balance: z.number().finite().nonnegative().nullable(),
  usagePayloadSha256: Sha256DigestSchema.nullable(),
  attribution: z.literal('account_or_window_only'),
}).strict();

export const MindsTaskControlKindSchema = z.enum([
  'dispatch_expired', 'dispatch_blocked', 'preflight_waiting',
  'paused', 'resumed', 'check_once_requested', 'attention_due',
  'override_granted', 'circuit_opened', 'recovery_window_exhausted',
]);

export const MindsTaskControlReasonCodeSchema = z.enum([
  'SEND_WINDOW_EXPIRED',
  'MIND_BINDING_MISMATCH',
  'NONCE_PREEXISTED',
  'PREFLIGHT_UNAVAILABLE',
  'BALANCE_BELOW_FLOOR',
  'HISTORY_SNAPSHOT_UNUSABLE',
  'USER_PAUSED',
  'USER_RESUMED',
  'USER_CHECK_ONCE',
  'ATTENTION_DUE',
  'OWNER_OVERRIDE_GRANTED',
  'CIRCUIT_OPEN',
  'RECOVERY_WINDOW_EXHAUSTED',
]);

export const MindsTaskNotificationKindSchema = z.enum([
  'attention_enqueued', 'terminal_enqueued', 'delivery_claimed', 'delivered', 'read',
]);

export const MindsTaskControlEventSchema = z.object({
  protocol: z.literal('continuum.minds-task-control-event.v1'),
  controlEventId: MindsTaskControlEventIdSchema,
  actionId: ActionIdSchema,
  workspaceId: WorkspaceIdSchema,
  kind: MindsTaskControlKindSchema,
  requestId: RequestIdSchema.nullable(),
  preparationId: MindsTaskPreparationIdSchema.nullable(),
  relatedActionId: ActionIdSchema.nullable(),
  sourceActionEventId: ActionEventIdSchema.nullable(),
  reasonCode: MindsTaskControlReasonCodeSchema,
  actorId: PrincipalIdSchema,
  occurredAt: CanonicalTimestampSchema,
}).strict().superRefine((value, context) => {
  const isOverride = value.kind === 'override_granted';
  const isUserRecoveryCommand = value.kind === 'paused' ||
    value.kind === 'resumed' ||
    value.kind === 'check_once_requested';
  const citesStarted = value.kind === 'attention_due' ||
    value.kind === 'circuit_opened' ||
    value.kind === 'recovery_window_exhausted';
  const invalidBinding = isOverride
    ? value.preparationId === null || value.relatedActionId === null
    : value.preparationId !== null || value.relatedActionId !== null;
  if (invalidBinding) {
    context.addIssue({
      code: 'custom',
      message: 'exactly override_granted binds preparationId and relatedActionId',
    });
  }
  if (isUserRecoveryCommand !== (value.requestId !== null)) {
    context.addIssue({
      code: 'custom',
      path: ['requestId'],
      message: 'exactly paused, resumed, and check_once_requested require a requestId',
    });
  }
  if (citesStarted !== (value.sourceActionEventId !== null)) {
    context.addIssue({
      code: 'custom',
      path: ['sourceActionEventId'],
      message: 'attention, circuit, and recovery horizon events must cite STARTED',
    });
  }
  const reasonsByKind = {
    dispatch_expired: ['SEND_WINDOW_EXPIRED'],
    dispatch_blocked: ['MIND_BINDING_MISMATCH', 'NONCE_PREEXISTED'],
    preflight_waiting: ['PREFLIGHT_UNAVAILABLE', 'BALANCE_BELOW_FLOOR', 'HISTORY_SNAPSHOT_UNUSABLE'],
    paused: ['USER_PAUSED'],
    resumed: ['USER_RESUMED'],
    check_once_requested: ['USER_CHECK_ONCE'],
    attention_due: ['ATTENTION_DUE'],
    override_granted: ['OWNER_OVERRIDE_GRANTED'],
    circuit_opened: ['CIRCUIT_OPEN'],
    recovery_window_exhausted: ['RECOVERY_WINDOW_EXHAUSTED'],
  } as const;
  if (!(reasonsByKind[value.kind] as readonly string[]).includes(value.reasonCode)) {
    context.addIssue({ code: 'custom', path: ['reasonCode'], message: 'reasonCode does not match kind' });
  }
});

export const MindsTaskNotificationEventSchema = z.object({
  protocol: z.literal('continuum.minds-task-notification-event.v1'),
  notificationEventId: MindsTaskNotificationEventIdSchema,
  actionId: ActionIdSchema,
  workspaceId: WorkspaceIdSchema,
  kind: MindsTaskNotificationKindSchema,
  sourceEventId: z.union([
    ActionEventIdSchema,
    MindsTaskControlEventIdSchema,
  ]),
  relatedNotificationEventId: MindsTaskNotificationEventIdSchema.nullable(),
  channel: z.enum(['inbox', 'browser_local']),
  actorId: PrincipalIdSchema,
  occurredAt: CanonicalTimestampSchema,
}).strict().superRefine((value, context) => {
  const isEnqueue = value.kind === 'attention_enqueued' || value.kind === 'terminal_enqueued';
  if (isEnqueue === (value.relatedNotificationEventId !== null)) {
    context.addIssue({
      code: 'custom',
      path: ['relatedNotificationEventId'],
      message: 'enqueue has no related event; delivery/read must reference its enqueue event',
    });
  }
  const isBrowserDelivery = value.kind === 'delivery_claimed' || value.kind === 'delivered';
  if (isBrowserDelivery !== (value.channel === 'browser_local')) {
    context.addIssue({
      code: 'custom',
      path: ['channel'],
      message: 'exactly delivery claim and delivery observation use browser_local',
    });
  }
  if (value.kind === 'terminal_enqueued' && !value.sourceEventId.startsWith('ace_')) {
    context.addIssue({ code: 'custom', path: ['sourceEventId'], message: 'terminal enqueue must cite its Action event' });
  }
  if (value.kind === 'attention_enqueued' && !value.sourceEventId.startsWith('mtc_')) {
    context.addIssue({ code: 'custom', path: ['sourceEventId'], message: 'attention enqueue must cite its control event' });
  }
});

export type MindsTaskControlKind = z.infer<typeof MindsTaskControlKindSchema>;
export type MindsTaskNotificationEvent = z.infer<typeof MindsTaskNotificationEventSchema>;

export const MindsOperationalResultSchema = z.object({
  protocol: z.literal('continuum.minds-operational-result.v1'),
  resultId: MindsOperationalResultIdSchema,
  actionId: ActionIdSchema,
  workspaceId: WorkspaceIdSchema,
  taskVariant: z.enum([
    'creation.continue_work',
    'explanation.memory_conflict',
    'followup.operator_message',
    'followup.commitment_draft',
    'probe.native_recall',
  ]),
  interactionId: InteractionIdSchema,
  replyFingerprint: Sha256DigestSchema,
  resultKind: z.enum(['authority_drifted_draft', 'non_authoritative_output']),
  authorityEffect: z.literal('none'),
  result: CanonicalJsonObjectSchema,
  createdAt: CanonicalTimestampSchema,
}).strict().superRefine((value, context) => {
  const creationDrift = value.taskVariant === 'creation.continue_work';
  if (creationDrift !== (value.resultKind === 'authority_drifted_draft')) {
    context.addIssue({
      code: 'custom',
      message: 'only creation.continue_work uses authority_drifted_draft',
    });
  }
});
```

`packages/minds-adapter/src/types.ts` 删除本地 transport task 和 audit phase 定义，改为兼容重导出，并使旧 import 不立即破坏：

```ts
import {
  MindsAuditPhaseSchema,
  MindsTransportTaskSchema,
} from '@continuum/contracts';

export const MindsTaskSchema = MindsTransportTaskSchema;
export type MindsTask = z.infer<typeof MindsTaskSchema>;
export { MindsAuditPhaseSchema };
```

- [ ] **Step 4: 把 Capability Registry 迁移到 deferred Action lane**

把 `CapabilityDefinition['dispatch']` 扩为：

```ts
readonly dispatch: 'gate' | 'deferred-action' | 'dedicated-flow' | 'declared';
```

`source.capture` 与 `recall.answer` 改为 `deferred-action`；新增六个 paid variant capabilities。`simulation.continue` 保持 `gate` + `effectDomain: 'simulation'`，不再描述 provider=mind。每个 paid capability 使用：

```ts
{
  capabilityId: 'minds.probe.native-recall',
  title: 'Minds 原生回忆探针',
  summary: '发送无 verified memory 注入的付费探针并通过 Task Inbox 恢复。',
  effectDomain: 'external_egress',
  reversibility: 'irreversible',
  requiredApprover: 'owner_human',
  allowedPrincipals: ['human'],
  taintSensitive: true,
  taintCap: 'CONFIRM_REQUIRED',
  obligations: obligations({ requireRenderedContextHash: true, rateLimitPerDay: null }),
  dispatch: 'deferred-action',
  inputContract: 'MindsTaskActionParamsSchema — probe.native_recall; exact Provider bytes live only in the bound Preparation',
  outputContract: 'MindsOperationalResult + Action settlement + notification event',
  prerequisiteState: 'exact preparation confirmed; sendBy fresh; one-unresolved policy allows dispatch',
  expectedEvents: ['action_events', 'mind_audit_events', 'minds_operational_results', 'minds_task_notification_events'],
  idempotencyRule: 'taskId equals Action ID; after STARTED the effect key permits GET recovery only',
  failureRecovery: 'no automatic POST retry; unresolved work remains visible in Task Inbox',
}
```

`deferred-action` 不是描述性标签。新增 behavioral-CI 表驱动测试，逐个证明八个 capability 都有 variant mapping、Coordinator admission、server renderer、Runner claim 与 finalizer；其 `requiredApprover`、`taintCap` 和 `requireRenderedContextHash` 都有实际执行点。特殊 `action.request` proposal 必须把选中 memory IDs 作为 evidence 输入，使 taint 从当次权威记录重算；目标 capability 的 allowed principal／effect domain／reversibility 与本地安全策略由 `compileDeferredMindsActionRequest()` 验证。现有通用 `rateLimitPerDay` 按 Workspace + capability + 日历日计数，不能表达同一 Broker credential 的跨 Workspace／Mind滚动窗口，因此八个 Minds capability 在此字段固定为 null；真正的 24 小时 attempted-send cap 只在 `beginConfirmedMindsTaskAttempt()` 的 credential-wide 原子 reservation 执行。测试要证明切换 variant／Workspace／Mind 不能绕过，同时普通 capability 的既有 daily limit 无回归。任何新增 deferred capability 少一个执行点都让生成门失败，不能重犯 registry 字段无人读取的问题。

- [ ] **Step 5: 运行合同、能力生成与边界测试**

Run: `corepack pnpm --filter @continuum/contracts test && corepack pnpm --filter @continuum/controller test && corepack pnpm docs:capabilities:check`

Expected: PASS；如 generator 报 drift，先运行 `corepack pnpm docs:capabilities`，审阅只包含八变体能力变更，再重跑 check。

- [ ] **Step 6: 提交合同冻结**

```bash
git add packages/contracts packages/minds-adapter/src/types.ts packages/controller/src/capabilities.ts packages/controller/test/behavioral-ci.test.ts docs/CAPABILITIES.md
git commit -m "feat: define Action-backed Minds task contracts"
```

### Task 3: 升级 Schema 14 与 Anchor payload v5

**Files:**
- Modify: `packages/storage-sqlite/src/schema.ts:1-1100`
- Modify: `packages/storage-sqlite/src/store.ts`
- Modify: `packages/storage-sqlite/test/sqlite-store.test.ts`
- Create: `packages/storage-sqlite/test/minds-task-authority.test.ts`

**Interfaces:**
- Consumes: Task 2 的四个 append-only record schemas，以及现有 `mind_audit_events` v1 rows。
- Produces: SQLite user_version 14、Anchor protocol `continuum.journal-anchor.v5`、四张新 authority journals，以及旧 Audit journal 上为 v2 新增的 nullable action/preparation/variant 查询列与索引。

- [ ] **Step 1: 写 v13 兼容/无自动迁移与 Anchor tail-tamper 失败测试**

```ts
it('keeps existing v13 features operable without changing schema or Anchor protocol', () => {
  const legacy = openV13Fixture();
  expect(legacy.status().schemaCapabilities.mindsTaskAuthority)
    .toBe('unavailable_schema_13');
  appendAndReplayExistingV13Feature(legacy);
  legacy.close();
  expect(readUserVersion(databasePath)).toBe(13);
  expect(readAnchorProtocol(anchorPath)).toBe('continuum.journal-anchor.v4');
});

it.each(V13_EXISTING_WRITE_FIXTURES)(
  'keeps v13 authority path $name byte-compatible',
  ({ execute, verify }) => {
    const legacy = openV13Fixture();
    execute(legacy);
    verify(legacy);
    legacy.close();
    expect(readUserVersion(databasePath)).toBe(13);
    expect(readAnchorProtocol(anchorPath)).toBe('continuum.journal-anchor.v4');
    expect(reopenV13Compat(databasePath, anchorPath).status().authorityIntegrity)
      .toBe('verified');
  },
);

it('refuses a v14-required open before touching a v13 database or anchor', () => {
  const before = artifactDigests(databasePath, anchorPath);
  expect(() => ContinuumSQLiteStore.open({
    databasePath,
    journalAnchorPath: anchorPath,
    requireMindsTaskAuthority: true,
  })).toThrow(/MINDS_TASK_MIGRATION_REQUIRED/u);
  expect(artifactDigests(databasePath, anchorPath)).toEqual(before);
});

it('rejects new Minds task writes on a normally opened v13 store', () => {
  const legacy = openV13Fixture();
  const before = legacy.authorityCounts();
  expect(() => legacy.commitConfirmedMindsTaskAuthorization(BUNDLE))
    .toThrow(/MINDS_TASK_MIGRATION_REQUIRED/u);
  expect(legacy.authorityCounts()).toEqual(before);
});

it.each([
  ['confirmed_minds_task_preparations', 'preparation_sequence'],
  ['minds_task_control_events', 'control_sequence'],
  ['minds_task_notification_events', 'notification_sequence'],
  ['minds_operational_results', 'result_sequence'],
] as const)('detects a truncated %s tail through Anchor v5', (table, sequence) => {
  seedOneMindsTaskAuthorityRow(store, table);
  store.close();
  deleteLastRowBySequence(databasePath, table, sequence);
  expect(() => openStore(databasePath, { journalAnchorPath: anchorPath }))
    .toThrow(/journal anchor/u);
});

it('preserves v1 audit JSON while indexing v2 audits by Action', () => {
  const migrated = migrateV13FixtureToV14();
  expect(migrated.readAuditJson(LEGACY_INTERACTION_ID)).toBe(LEGACY_RECORD_JSON);
  migrated.appendMindsAuditRecord({
    interactionId: V2_STARTED.interactionId,
    phase: V2_STARTED.phase,
    task: V2_STARTED.task,
    workspaceId: V2_STARTED.workspaceId,
    replyFingerprint: V2_STARTED.replyFingerprint,
    createdAt: V2_STARTED.occurredAt,
    actionId: V2_STARTED.actionId,
    preparationId: V2_STARTED.preparationId,
    taskVariant: V2_STARTED.taskVariant,
    record: V2_STARTED,
  });
  expect(migrated.listMindsAuditRecordsForAction(WORKSPACE_ID, ACTION_ID))
    .toEqual([V2_STARTED]);
});
```

- [ ] **Step 2: 运行 storage 测试并确认 v14/v5 尚不存在**

Run: `corepack pnpm --filter @continuum/storage-sqlite test`

Expected: FAIL，包含 schema version 13 或新表不存在。

- [ ] **Step 3: 添加四张 STRICT append-only tables 与 triggers**

在 `CONTINUUM_SQLITE_SCHEMA` 增加明确列与唯一约束：

```sql
-- Existing v1 rows keep these columns NULL; every v2 insert fills all three.
-- The v13 -> v14 migration uses ALTER TABLE ADD COLUMN for these fields and
-- does not rewrite record_json or record_digest.
ALTER TABLE mind_audit_events ADD COLUMN action_id TEXT;
ALTER TABLE mind_audit_events ADD COLUMN preparation_id TEXT;
ALTER TABLE mind_audit_events ADD COLUMN task_variant TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS mind_audit_v2_action_phase
  ON mind_audit_events (workspace_id, action_id, phase)
  WHERE action_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS confirmed_minds_task_preparations (
  preparation_sequence INTEGER PRIMARY KEY,
  preparation_id TEXT NOT NULL UNIQUE,
  action_id TEXT NOT NULL UNIQUE,
  request_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  task_variant TEXT NOT NULL,
  alias TEXT NOT NULL,
  payload_sha256 TEXT NOT NULL,
  rendered_manifest_sha256 TEXT NOT NULL,
  send_by TEXT NOT NULL,
  record_json TEXT NOT NULL CHECK (json_valid(record_json)),
  record_digest TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (workspace_id, request_id)
) STRICT;

CREATE TABLE IF NOT EXISTS minds_task_control_events (
  control_sequence INTEGER PRIMARY KEY,
  control_event_id TEXT NOT NULL UNIQUE,
  action_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  event_kind TEXT NOT NULL CHECK (event_kind IN
    ('dispatch_expired','dispatch_blocked','preflight_waiting','paused','resumed','check_once_requested',
     'attention_due','override_granted','circuit_opened','recovery_window_exhausted')),
  reason_code TEXT NOT NULL CHECK (
    (event_kind = 'dispatch_expired' AND reason_code = 'SEND_WINDOW_EXPIRED') OR
    (event_kind = 'dispatch_blocked' AND reason_code IN ('MIND_BINDING_MISMATCH','NONCE_PREEXISTED')) OR
    (event_kind = 'preflight_waiting' AND reason_code IN ('PREFLIGHT_UNAVAILABLE','BALANCE_BELOW_FLOOR','HISTORY_SNAPSHOT_UNUSABLE')) OR
    (event_kind = 'paused' AND reason_code = 'USER_PAUSED') OR
    (event_kind = 'resumed' AND reason_code = 'USER_RESUMED') OR
    (event_kind = 'check_once_requested' AND reason_code = 'USER_CHECK_ONCE') OR
    (event_kind = 'attention_due' AND reason_code = 'ATTENTION_DUE') OR
    (event_kind = 'override_granted' AND reason_code = 'OWNER_OVERRIDE_GRANTED') OR
    (event_kind = 'circuit_opened' AND reason_code = 'CIRCUIT_OPEN') OR
    (event_kind = 'recovery_window_exhausted' AND reason_code = 'RECOVERY_WINDOW_EXHAUSTED')
  ),
  request_id TEXT,
  preparation_id TEXT,
  related_action_id TEXT,
  source_action_event_id TEXT,
  record_json TEXT NOT NULL CHECK (json_valid(record_json)),
  record_digest TEXT NOT NULL,
  created_at TEXT NOT NULL,
  CHECK (
    (event_kind IN ('attention_due','circuit_opened','recovery_window_exhausted') AND source_action_event_id IS NOT NULL) OR
    (event_kind NOT IN ('attention_due','circuit_opened','recovery_window_exhausted') AND source_action_event_id IS NULL)
  ),
  CHECK (
    (event_kind IN ('paused','resumed','check_once_requested') AND request_id IS NOT NULL) OR
    (event_kind NOT IN ('paused','resumed','check_once_requested') AND request_id IS NULL)
  ),
  CHECK (
    (event_kind = 'override_granted' AND preparation_id IS NOT NULL AND related_action_id IS NOT NULL) OR
    (event_kind <> 'override_granted' AND preparation_id IS NULL AND related_action_id IS NULL)
  )
) STRICT;

CREATE UNIQUE INDEX IF NOT EXISTS minds_task_singleton_control
  ON minds_task_control_events (action_id, event_kind)
  WHERE event_kind IN
    ('dispatch_expired','dispatch_blocked','attention_due','circuit_opened',
     'recovery_window_exhausted');

CREATE UNIQUE INDEX IF NOT EXISTS minds_task_preflight_reason
  ON minds_task_control_events (action_id, event_kind, reason_code)
  WHERE event_kind = 'preflight_waiting';

CREATE UNIQUE INDEX IF NOT EXISTS minds_task_control_request
  ON minds_task_control_events (workspace_id, request_id)
  WHERE request_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS minds_task_override_preparation
  ON minds_task_control_events (preparation_id)
  WHERE event_kind = 'override_granted';

CREATE TABLE IF NOT EXISTS minds_task_notification_events (
  notification_sequence INTEGER PRIMARY KEY,
  notification_event_id TEXT NOT NULL UNIQUE,
  action_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  event_kind TEXT NOT NULL CHECK (event_kind IN
    ('attention_enqueued','terminal_enqueued','delivery_claimed','delivered','read')),
  source_event_id TEXT NOT NULL,
  related_notification_event_id TEXT,
  channel TEXT NOT NULL CHECK (channel IN ('inbox','browser_local')),
  record_json TEXT NOT NULL CHECK (json_valid(record_json)),
  record_digest TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (action_id, source_event_id, event_kind, channel)
) STRICT;

CREATE UNIQUE INDEX IF NOT EXISTS minds_task_notification_relation
  ON minds_task_notification_events (related_notification_event_id, event_kind, channel)
  WHERE related_notification_event_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS minds_operational_results (
  result_sequence INTEGER PRIMARY KEY,
  result_id TEXT NOT NULL UNIQUE,
  action_id TEXT NOT NULL UNIQUE,
  workspace_id TEXT NOT NULL,
  task_variant TEXT NOT NULL CHECK (task_variant IN
    ('creation.continue_work','explanation.memory_conflict','followup.operator_message',
     'followup.commitment_draft','probe.native_recall')),
  result_kind TEXT NOT NULL CHECK (result_kind IN
    ('authority_drifted_draft','non_authoritative_output')),
  authority_effect TEXT NOT NULL CHECK (authority_effect = 'none'),
  interaction_id TEXT NOT NULL UNIQUE,
  reply_fingerprint TEXT NOT NULL UNIQUE,
  record_json TEXT NOT NULL CHECK (json_valid(record_json)),
  record_digest TEXT NOT NULL,
  created_at TEXT NOT NULL,
  CHECK ((task_variant = 'creation.continue_work') =
         (result_kind = 'authority_drifted_draft'))
) STRICT;
```

同一步向 storage-owned `AppendMindsAuditInput` 增加三个可选索引字段，不让 storage 反向依赖 Minds Adapter：

```ts
export interface AppendMindsAuditInput {
  // Existing fields stay unchanged for v1 callers.
  readonly actionId?: string;
  readonly preparationId?: string;
  readonly taskVariant?: string;
}
```

parser 从 `record.protocol` 分支：`continuum.minds-audit.v1` 必须三个字段全缺省且显式列全 `NULL`；`continuum.minds-audit.v2` 必须三个字段全存在，并与 record 的 Action／Preparation／variant 逐字节相等。此阶段只建立 storage 索引边界；Adapter 的 v1/v2 Zod union 在 Recovery 计划 Task 1 接入，不制造循环依赖。

为每表添加 `BEFORE UPDATE`／`BEFORE DELETE` abort trigger；把 schema version 改为 14。

Store 写入时必须逐列比对 `record_json` 内的 action/workspace/kind/reason code/request/preparation/related action/source event/related notification/channel/result kind/authority effect，不允许显式列与 digest 保护的 record 漂移。Notification unique key 把终态 Action event 或 attention control event 绑定到唯一 enqueue；`delivery_claimed` 引用 enqueue，`delivered` 引用 claim，`read` 直接引用 enqueue。Store 必须验证整条引用链同 Workspace／Action／source authority event，这是重启、多标签页与并发重扫的去重边界。pause/resume/check-once 用 request ID 幂等，singleton 策略事件以 action/kind 幂等，preflight waiting 以 action/kind/reason 幂等，override 则绑定具体 Preparation 和其指向的旧 unresolved Action。

新建 v14 数据库的 `mind_audit_events` DDL 直接包含三个 nullable 列；上面的 `ALTER TABLE` 只属于 v13 migration step，不能混入无条件 schema bootstrap。v1 record 必须三列全 NULL；v2 record 必须三列全非 NULL并与 `record_json` 一致。同 action/phase 的不同 interaction 不得绕过唯一性。

实现不能假设把 `CONTINUUM_SQLITE_SCHEMA_VERSION` 改成 14 后现有 Store 会自动兼容 v13；当前构造器对较旧版本会要求 migration，并会执行当前 schema/stamp。必须显式拆成三个 schema profile：

```ts
type SQLiteSchemaProfile =
  | 'existing_v13_compat'
  | 'current_v14'
  | 'migrate_v13_to_v14';
```

- `existing_v13_compat`：用现有 open 前 SQLite header inspection 识别 user_version 13；在未设置 `allowSchemaMigration` 时允许 RW 打开，但只运行冻结的 v13 verifier、v13 journal vector 和既有 methods，绝不执行 v14 schema SQL、ALTER、user_version stamp 或 Anchor v5 write。
- `current_v14`：新库或已有 v14 使用包含 v2 nullable audit columns 与四个新 journals 的 v14 bootstrap，并只生成 Anchor v5。
- `migrate_v13_to_v14`：仅 `allowSchemaMigration: true`，先通过 v13 DB/Anchor verification，再在单一受控 migration transaction 中 ALTER/add/index/trigger/stamp，并和 Anchor v4→v5 replacement 一起验证；中途故障保留原 pair 可恢复。

Schema module 保留一份冻结 `CONTINUUM_SQLITE_SCHEMA_V13_COMPAT`（由本任务开始提交 `841fcc…` 的当前 schema 字节生成/校验）以及清晰的 v14 bootstrap/migration fragments；不得靠字符串 replace 改写 DDL。正常 v13 open 的构造路径测试用 spy 断言 v14 fragment 执行次数为零。`requireMindsTaskAuthority` 使用现有打开前 header/Anchor inspection 在创建 SQLite RW handle、WAL/rollback journal 或临时文件之前拒绝，并比较 DB、Anchor、`-wal`、`-shm`、目录 listing 的前后状态。Store 内所有新表 SQL 都必须位于 `#assertMindsTaskAuthorityAvailable()` 之后或 profile-specific lazy path；构造器不能无条件 prepare v14 table statements。

`V13_EXISTING_WRITE_FIXTURES` 不能只测一个简化 memory row；必须覆盖当前 v13 已有的 memory capture/review、Gate receipt、simulation/promotion、principal/operator binding、agency/action/observation/impact、Minds v1 audit、Trust Lens explanation、Colophon lineage、Seal verification 和 Anchor binding 路径中适用的代表性正常写入与 reopen。它们只使用 disposable v13 pair，证明双 profile 没有为了新任务破坏旧产品；现有全包测试仍全部保留。

Store status 同时增加可机器检查的能力，API 不能靠捕获“no such table”猜 schema：

```ts
readonly schemaCapabilities: {
  readonly mindsTaskAuthority:
    | 'available_schema_14'
    | 'unavailable_schema_13';
};
```

所有新 Minds Task Store methods 第一行调用共享 `#assertMindsTaskAuthorityAvailable()`，v13 稳定抛 `MINDS_TASK_MIGRATION_REQUIRED`，不执行 SQL。旧 Store methods 继续使用 v13 原 DDL／Anchor v4，不得为兼容而忽略 Anchor 验证。

- [ ] **Step 4: 实现 Anchor v5 head vector**

```ts
const V5_AUTHORITY_JOURNALS = Object.freeze([
  ...V4_AUTHORITY_JOURNALS,
  ['confirmed_minds_task_preparations', 'preparation_sequence'],
  ['minds_task_control_events', 'control_sequence'],
  ['minds_task_notification_events', 'notification_sequence'],
  ['minds_operational_results', 'result_sequence'],
] as const);
```

新增 `#journalAnchorPayloadV5()`，协议字面量使用 `continuum.journal-anchor.v5`，open-time verifier 接受 v1–v5 并对当前 schema 14 只生成 v5。把四表加入 `AUTHORITY_WRITE_TABLES`，确保只有 Store 窄方法可写。

- [ ] **Step 5: 实现 clone migration 与 restore drill 测试**

测试步骤必须是：复制 v13 DB／Anchor fixture → `allowSchemaMigration: true` 打开 → assert user_version 14 → close → reopen verified → replay projections → 复制迁移前 pair 回测试路径 → 新 build 的 v13 compatibility verifier 按 Anchor v4 通过。测试不能调用 live identity 文件。

- [ ] **Step 6: 运行 storage 全包测试**

Run: `corepack pnpm --filter @continuum/storage-sqlite test`

Expected: PASS；四表尾删分别被 Anchor 拒绝；v13 旧能力可读写重放、schema/Anchor protocol 不升级；v14-required 预检查 digest 完全一致。

- [ ] **Step 7: 提交 schema 与 anchor 升级**

```bash
git add packages/storage-sqlite/src/schema.ts packages/storage-sqlite/src/store.ts packages/storage-sqlite/test/sqlite-store.test.ts packages/storage-sqlite/test/minds-task-authority.test.ts
git commit -m "feat: anchor Minds task authority in schema 14"
```

### Task 4: 实现任务 authority Store API 与可重建投影

**Files:**
- Modify: `packages/storage-sqlite/src/store.ts`
- Modify: `packages/storage-sqlite/src/index.ts`
- Modify: `packages/storage-sqlite/test/minds-task-authority.test.ts`

**Interfaces:**
- Consumes: `ConfirmedMindsTaskPreparation`、`MindsTaskControlEvent`、`MindsTaskNotificationEvent`、`MindsOperationalResult`。
- Produces: 原子 `commitConfirmedMindsTaskAuthorization()`、窄状态方法 `commitMindsTaskPause()`／`commitMindsTaskResume()`／`commitMindsTaskCheckOnce()`／`commitMindsTaskDispatchExpired()`／`commitMindsTaskDispatchBlocked()`／`commitMindsTaskPreflightWaiting()`／`commitMindsRecoveryWindowExhausted()`／`commitMindsTaskAttention()`／`commitMindsTaskNotificationRead()`／`claimMindsTaskNotificationDelivery()`／`commitMindsTaskNotificationDelivery()`、内部 `MindsTaskProjection`、`getMindsTaskProjection()`、`listMindsTaskProjections()`、`countCredentialWideAttemptedMindsSendsSince()`。Preparation、control、notification 和 operational result 都不存在无状态检查的单行 public append API。

- [ ] **Step 1: 写 duplicate、drift、Workspace isolation 与 attempted-count 失败测试**

```ts
it('replays the same preparation but refuses request identity drift', () => {
  const authorizationBundle = confirmedAuthorizationBundleFixture(preparation);
  expect(store.commitConfirmedMindsTaskAuthorization(authorizationBundle).disposition)
    .toBe('committed');
  expect(store.commitConfirmedMindsTaskAuthorization(authorizationBundle).disposition)
    .toBe('already_committed');
  expect(() => store.commitConfirmedMindsTaskAuthorization({
    ...authorizationBundle,
    preparation: { ...preparation, payloadSha256: OTHER_DIGEST },
  })).toThrow(/request identity drift/u);
});

it('stores only a bounded Gate reference and does not claim Provider dispatch', () => {
  const bundle = confirmedAuthorizationBundleFixture(preparation);
  store.commitConfirmedMindsTaskAuthorization(bundle);
  const trail = store.listGateReceipts(preparation.workspaceId);
  expect(trail.at(-1)?.executionInput).toEqual(bundle.executionInput);
  expect(JSON.stringify(trail.at(-1))).not.toContain(PRIVATE_QUESTION);
  expect(JSON.stringify(trail.at(-1))).not.toContain(PRIVATE_MEMORY_TEXT);
  expect(trail.at(-1)?.proposal.capabilityId).toBe('action.request');
  expect(store.listMindsAuditEvents(preparation.workspaceId)).toHaveLength(0);
});

it('rejects a Gate reference that does not bind the exact Preparation', () => {
  const bundle = confirmedAuthorizationBundleFixture(preparation);
  expect(() => store.commitConfirmedMindsTaskAuthorization({
    ...bundle,
    executionInput: { ...bundle.executionInput, preparationSha256: OTHER_DIGEST },
  })).toThrow(/preparation.*digest/u);
  expect(store.listMindsTaskProjections(preparation.workspaceId, {
    view: 'open_or_unread',
    limit: 50,
    before: null,
  }).tasks).toHaveLength(0);
});

it('counts attempted sends from Minds Action STARTED events rather than COMPLETED audits', () => {
  seedAuthorizedTask(store, preparation);
  seedMindsActionStarted(store, preparation.actionId, '2026-08-12T00:00:01.000Z');
  expect(store.countCredentialWideAttemptedMindsSendsSince(WINDOW_START))
    .toBe(1);
  expect(store.countCompletedAuditsSince(WINDOW_START)).toBe(0);
});
```

- [ ] **Step 2: 运行定向测试并确认 Store methods 缺失**

Run: `corepack pnpm exec vitest run --config packages/storage-sqlite/vitest.config.ts packages/storage-sqlite/test/minds-task-authority.test.ts`

Expected: FAIL，报告目标 Store methods 不存在。

- [ ] **Step 3: 实现窄 append/read methods 与 task summary projection**

公开接口固定为：

```ts
commitConfirmedMindsTaskAuthorization(input: {
  readonly preparation: ConfirmedMindsTaskPreparation;
  readonly actionEvents: readonly [ActionEvent, ActionEvent];
  readonly overrideEvent: MindsTaskControlEvent | null;
  readonly proposal: ProposalEnvelope;
  readonly decision: PolicyDecision;
  readonly receipt: ExecutionReceipt;
  readonly executionInput: MindsTaskGateExecutionReference;
}): { readonly disposition: 'committed' | 'already_committed'; readonly actionId: ActionId };

interface MindsTaskControlCommandBase {
  readonly workspaceId: WorkspaceId;
  readonly actionId: ActionId;
  readonly actorId: PrincipalId;
  readonly occurredAt: CanonicalTimestamp;
}
interface MindsTaskUserControlCommandBase extends MindsTaskControlCommandBase {
  readonly requestId: RequestId;
}
type MindsTaskPauseCommand = MindsTaskUserControlCommandBase;
type MindsTaskResumeCommand = MindsTaskUserControlCommandBase;
type MindsTaskCheckOnceCommand = MindsTaskUserControlCommandBase;
type MindsTaskDispatchExpiredCommand = MindsTaskControlCommandBase;
type MindsTaskDispatchBlockedCommand = MindsTaskControlCommandBase & {
  readonly reasonCode: 'MIND_BINDING_MISMATCH' | 'NONCE_PREEXISTED';
};
type MindsTaskPreflightWaitingCommand = MindsTaskControlCommandBase & {
  readonly reasonCode: 'PREFLIGHT_UNAVAILABLE' | 'BALANCE_BELOW_FLOOR' | 'HISTORY_SNAPSHOT_UNUSABLE';
};
type MindsTaskRecoveryWindowExhaustedCommand = MindsTaskControlCommandBase & {
  readonly startedEventId: ActionEventId;
};
type MindsTaskAttentionCommand = MindsTaskControlCommandBase & {
  readonly kind: 'attention_due' | 'circuit_opened';
  readonly startedEventId: ActionEventId;
};
type MindsTaskNotificationReadCommand = MindsTaskControlCommandBase & {
  readonly enqueuedNotificationEventIds: readonly MindsTaskNotificationEventId[];
};
type MindsTaskNotificationDeliveryCommand = MindsTaskControlCommandBase & {
  readonly claimedNotificationEventId: MindsTaskNotificationEventId;
};
type MindsTaskNotificationClaimCommand = MindsTaskControlCommandBase & {
  readonly enqueuedNotificationEventId: MindsTaskNotificationEventId;
};
type ControlCommitResult = {
  readonly disposition: 'committed' | 'already_committed';
};

commitMindsTaskPause(input: MindsTaskPauseCommand): ControlCommitResult;
commitMindsTaskResume(input: MindsTaskResumeCommand): ControlCommitResult;
commitMindsTaskCheckOnce(input: MindsTaskCheckOnceCommand): ControlCommitResult;
commitMindsTaskDispatchExpired(input: MindsTaskDispatchExpiredCommand): ControlCommitResult;
commitMindsTaskDispatchBlocked(input: MindsTaskDispatchBlockedCommand): ControlCommitResult;
commitMindsTaskPreflightWaiting(input: MindsTaskPreflightWaitingCommand): ControlCommitResult;
commitMindsRecoveryWindowExhausted(input: MindsTaskRecoveryWindowExhaustedCommand): ControlCommitResult;
commitMindsTaskAttention(input: MindsTaskAttentionCommand): ControlCommitResult;
commitMindsTaskNotificationRead(input: MindsTaskNotificationReadCommand): ControlCommitResult;
claimMindsTaskNotificationDelivery(input: MindsTaskNotificationClaimCommand):
  ControlCommitResult & { readonly claimEventId: MindsTaskNotificationEventId | null };
commitMindsTaskNotificationDelivery(input: MindsTaskNotificationDeliveryCommand): ControlCommitResult;

interface MindsTaskProjection {
  readonly preparation: ConfirmedMindsTaskPreparation;
  readonly actionState: ActionState;
  readonly latestAudit: CanonicalJsonObject | null;
  readonly latestControlKind: MindsTaskControlKind | null;
  readonly paused: boolean;
  readonly dispatchEligibility: 'eligible' | 'waiting' | 'expired' | 'blocked' | 'not_applicable';
  readonly recoveryAutomation: 'not_started' | 'running' | 'paused' | 'exhausted' | 'terminal';
  readonly resultRef: { readonly kind: string; readonly id: string } | null;
  readonly unread: boolean;
  readonly revisionVector: readonly number[];
}

getMindsTaskProjection(
  workspaceId: string,
  actionId: string,
): MindsTaskProjection | null;

listMindsTaskProjections(
  workspaceId: string,
  options: {
    readonly view: 'open_or_unread' | 'all';
    readonly limit: number;
    readonly before: { readonly createdAt: CanonicalTimestamp; readonly actionId: ActionId } | null;
  },
): {
  readonly revisionVector: readonly number[];
  readonly tasks: readonly MindsTaskProjection[];
  readonly nextBefore: { readonly createdAt: CanonicalTimestamp; readonly actionId: ActionId } | null;
};
```

该查询以 Preparation `createdAt DESC, actionId DESC` 作稳定 keyset pagination，`limit` 必须在 1..100；不能先把全历史投影进内存再 `slice()`。`open_or_unread` 包含所有非终态或仍未读任务，`all` 用于历史浏览。cursor key 由 API 编码并携带 Workspace／view／limit；它是导航 token，不是任务权威或防篡改票据，Store 每次仍强制显式 Workspace/filter 条件。legacy v1 audits 继续通过独立、同样 keyset-bounded 的旧交互查询读取，不能混入 Action projection，也不能无界 materialize。测试覆盖 0／50／51／100／101 条、同一时间戳 actionId tie-break、跨 Workspace cursor、同 Workspace 人为边界、页间新任务插入和旧任务状态更新，保证不越权且旧的 active/unread 不会因只加载最近终态而消失。

`commitConfirmedMindsTaskAuthorization()` 的 Preparation insert 只是 Store private `#appendConfirmedMindsTaskPreparationInTransaction()`；不导出 raw append。Store 先用 `MindsTaskGateExecutionReferenceSchema` 解析 execution input，再逐字段比对 Preparation，并重算完整 Preparation digest；任何 drift 都使整个事务零写入。Gate receipt 持久化的只能是该 bounded reference，不得复用当前通用 Gate 的“完整 compiled input”惯例复制 private task bytes。Control/notification 的 private insert 也只能由上述窄方法和后续原子 finalizer bundle 调用；`override_granted` 只能在 authorization bundle 中写。Operational result 同样只在后续 `commitMindsTaskCompletion()` tagged bundle 内有 private insert。每个窄方法先验证 Workspace、Action state、actor kind、时间边界和幂等 identity；例如 pause 只适用于 started/unknown/reconciling，dispatch-expired 只适用于 authorized 且 `now >= sendBy`。Control 显式列必须增加并逐字节重验 `reason_code` 和适用的 `source_action_event_id`；`preflight_waiting` 按 action + reason 去重，`dispatch_blocked` 与 `recovery_window_exhausted` 为 sticky singleton。exhausted 后每次用户 check-once 只写新的 request-bound `check_once_requested` event；它不能解除 sticky exhausted，也不能复用普通 `resumed` 语义。失败后仍投影原 singleton exhausted，不重复 control/outbox。`commitMindsTaskDispatchExpired()`、`commitMindsTaskDispatchBlocked()`、`commitMindsRecoveryWindowExhausted()` 与 `commitMindsTaskAttention()` 必须分别在同一事务中写控制事件与引用其 ID 的 attention enqueue；terminal finalizer 必须引用同事务内的 settlement Action event ID。read/delivery 只能引用已存在且同 Workspace/Action 的 enqueue event。projection 必须从 Preparation + Action state + latest audit/control/notification + 对应领域结果重建；不得创建 `minds_task_state` 权威表。Workspace 不匹配返回 null／空列表，不能形成存在性 oracle。

Store 的 open-time Action verifier 增加两个先于通用 `authorizingCapabilityFor()` 的窄分支。`verifyPreparedMindsStarted()` 只接受 authorized → started、`attemptNumber=1`、原始 proposal／receipt、固定 service actor、同事务唯一 v2 STARTED audit 与 runtime authorization；每个 Prepared Minds Action 全历史最多一条 started，禁止使用通用 `settled_failed → started` 重试边。`verifyPreparedMindsDerivedTransition()` 只接受拥有同 Workspace confirmed Preparation 的 Action、原始 `action.request` proposal／`confirmed_executed` receipt、Preparation 中固定 service actor、allowlisted GET audit／result／observation 因果链，以及 `completion_unknown|reconciling|settled` 派生事件；不接受 `requested|authorized|cancelled|compensation_*`，也不接受任何新的外部 effect。两分支都不插入新的 Gate receipt；Prepared Minds Action 的所有 events 必须保持 `attemptNumber=1`。所有非 Minds Action 和缺少有效 Preparation 的伪造 Action 继续走现有规则，其中 `reconciling` 与 `reconciled=true` settlement 必须由 `action.reconcile` owner receipt 授权。对 verifier 的每个条件做 reopen 篡改测试，不能只在写入 API 做内存检查。

- [ ] **Step 4: 实现 attempted send 与 unresolved 查询**

```ts
countCredentialWideAttemptedMindsSendsSince(sinceIso: string): number;
listUnresolvedMindsTaskProjectionsForMind(
  workspaceId: string,
  mindId: string,
): readonly MindsTaskProjection[];
```

attempt count 以和 Action `started` 同事务写入、按 action/interaction 唯一的 Minds Audit v2 `STARTED` row 作为保守 reservation；它表示“已进入可能发送窗口”，不伪称 Provider 已收到。查询不接收 Workspace／Mind／variant 参数，必须对当前数据库实例的全部 v2 STARTED 汇总，拒绝结果也不返回其他 Workspace identity。安全策略版本从该 Action 的不可变 Preparation 读取。不新增第五张预算权威表，也不能回退到 `COMPLETED` audit count。有合法 `dispatch_expired` 或永久 `dispatch_blocked` 观察的 authorized Action必须从 unresolved 消费位查询中排除，但仍保留 Action/effect key 供审计和用户取消；`preflight_waiting` 仍占位。

- [ ] **Step 5: 运行定向与 storage 包测试**

Run: `corepack pnpm --filter @continuum/storage-sqlite test`

Expected: PASS；重复写幂等、drift 拒绝、跨 Workspace 404 语义和 Workspace-local revision-vector 分量单调测试通过。测试必须包含“Action tail 已较大，但同 Workspace control/notification 的较小 tail 增长仍使整个 vector 改变”，不得用跨表 `MAX(sequence)` 压成一个会丢变更的整数；另一个 Workspace 的 journal 增长不得改变当前 Workspace vector。

- [ ] **Step 6: 提交 Store API**

```bash
git add packages/storage-sqlite/src/store.ts packages/storage-sqlite/src/index.ts packages/storage-sqlite/test/minds-task-authority.test.ts
git commit -m "feat: persist and project Minds tasks"
```

### Task 5: 原子确认 Action 与消费安全准入

**Files:**
- Create: `packages/controller/src/minds-task-coordinator.ts`
- Create: `packages/controller/src/minds-task-safety.ts`
- Create: `packages/controller/test/minds-task-coordinator.test.ts`
- Modify: `packages/controller/src/proposal-gate.ts`
- Modify: `packages/controller/src/index.ts`
- Modify: `packages/storage-sqlite/src/store.ts`
- Modify: `packages/storage-sqlite/test/minds-task-authority.test.ts`

**Interfaces:**
- Consumes: exact prepared draft、human `PrincipalBinding`、Gate confirmation、Task 4 Store API。
- Produces: `MindsTaskCoordinator.confirm()`（原子 Preparation + Action requested/authorized + Gate receipt）、`evaluateMindsTaskSafety()`。Prepare builder 属于后续 Consent 计划，本阶段只用严格 fixture 验证确认边界。

- [ ] **Step 1: 写零写 Prepare、Action ID 复用与安全熔断失败测试**

```ts
it('confirms one already-rendered draft as one durable Action', () => {
  const before = authorityCounts(store);
  const draft = confirmedDraftFixture(input);
  const confirmed = coordinator.confirm({
    ...input,
    preparation: draft,
    renderedContextSha256: draft.renderedManifestSha256,
  });
  expect(confirmed.taskId).toBe(confirmed.actionId);
  expect(store.getMindsTaskProjection(input.workspaceId, confirmed.taskId)?.actionState)
    .toBe('authorized');
  expect(store.listMindsAuditEvents(input.workspaceId)).toHaveLength(0);
});

it('blocks a second unresolved task before creating authority rows', () => {
  seedOneUnresolvedTask(store, MIND_ID);
  const before = authorityCounts(store);
  expect(() => coordinator.confirm(secondTask)).toThrow(/one unresolved/u);
  expect(authorityCounts(store)).toEqual(before);
});

it('refuses authority files readable by another principal', () => {
  makeAuthorityFilesMode(disposableDatabasePath, disposableAnchorPath, 0o640);
  const before = authorityCounts(store);
  expect(() => coordinator.confirm(confirmedTask)).toThrow(/private authority permissions/u);
  expect(authorityCounts(store)).toEqual(before);
});

it('accepts non-writable 0755 authority directories used by the current checkout', () => {
  makeAuthorityDirectoriesMode(disposableDatabasePath, disposableAnchorPath, 0o755);
  expect(coordinator.confirm(confirmedTask).state).toBe('authorized');
});

it('refuses a group-writable authority directory or a symlinked authority file', () => {
  expect(() => confirmWithAuthorityDirectoryMode(0o775)).toThrow(/private authority permissions/u);
  expect(() => confirmWithSymlinkedAuthorityFile()).toThrow(/private authority permissions/u);
});

it('has no Broker or Minds adapter dependency in the confirmation coordinator', () => {
  expect(readProductionImports('packages/controller/src/minds-task-coordinator.ts'))
    .not.toMatch(/minds-adapter|secret-broker|sendMessage/u);
});

it('keeps public Minds task identity out of the legacy PlanTask link', () => {
  const bundle = coordinator.buildAuthorizationBundle(confirmedTask);
  expect(bundle.actionEvents[0].request?.taskId).toBeNull();
  expect(bundle.actionEvents[0].request?.params).toEqual(bundle.executionInput.params);
  expect(bundle.preparation.taskId).toBe(bundle.preparation.actionId);
});

it('re-renders the server presentation instead of trusting a supplied digest', () => {
  const forged = { ...confirmedTask, renderedContextSha256: OTHER_DIGEST };
  expect(() => coordinator.confirm(forged)).toThrow(/controller-rendered presentation/u);
  expect(authorityCounts(store)).toEqual(ZERO_COUNTS);
});
```

- [ ] **Step 2: 运行 controller 测试并确认 coordinator 不存在**

Run: `corepack pnpm exec vitest run --config packages/controller/vitest.config.ts packages/controller/test/minds-task-coordinator.test.ts`

Expected: FAIL，模块或 class 未定义。

- [ ] **Step 3: 实现服务端安全策略评估**

```ts
export interface MindsTaskSafetySnapshot {
  readonly credentialWideAttemptedSendsInWindow: number;
  readonly requestedAlias: string;
  readonly overrideForActionId: string | null;
  readonly policy: MindsTaskSafetyPolicy;
  readonly unresolved: readonly {
    readonly actionId: string;
    readonly alias: string;
    readonly ageMs: number;
    readonly responseConflict: boolean;
  }[];
}

export type MindsTaskSafetyDecision =
  | { readonly allowed: true; readonly overrideUsed: false }
  | { readonly allowed: true; readonly overrideUsed: true; readonly unresolvedActionId: string }
  | { readonly allowed: false; readonly code: 'PAID_MINDS_DISABLED' | 'ROLLING_ATTEMPT_CAP' | 'UNRESOLVED_TASK' | 'CIRCUIT_OPEN' | 'ALIAS_CONFLICT'; readonly detail: string };

export const evaluateMindsTaskSafety = (
  snapshot: MindsTaskSafetySnapshot,
): MindsTaskSafetyDecision => {
  if (snapshot.policy.maxAttemptedSendsPerWindow === 0) {
    return { allowed: false, code: 'PAID_MINDS_DISABLED', detail: 'paid Minds execution is disabled by local policy' };
  }
  if (snapshot.credentialWideAttemptedSendsInWindow >= snapshot.policy.maxAttemptedSendsPerWindow) {
    return { allowed: false, code: 'ROLLING_ATTEMPT_CAP', detail: 'rolling 24-hour attempted-send cap reached' };
  }
  if (snapshot.unresolved.some((task) => task.responseConflict || task.ageMs >= snapshot.policy.circuitOpenAfterMs)) {
    return { allowed: false, code: 'CIRCUIT_OPEN', detail: 'an unresolved task opened the local spend circuit' };
  }
  if (snapshot.unresolved.some((task) => task.alias === snapshot.requestedAlias)) {
    return { allowed: false, code: 'ALIAS_CONFLICT', detail: 'the requested alias already has unresolved work' };
  }
  if (snapshot.unresolved.length === 0) {
    return { allowed: true, overrideUsed: false };
  }
  if (
    snapshot.unresolved.length === 1 &&
    snapshot.overrideForActionId === snapshot.unresolved[0]!.actionId
  ) {
    return { allowed: true, overrideUsed: true, unresolvedActionId: snapshot.unresolved[0]!.actionId };
  }
  return { allowed: false, code: 'UNRESOLVED_TASK', detail: 'one unresolved task already occupies this Mind' };
};
```

实现的精确优先级：paid execution disabled → rolling 24-hour cap → response conflict／circuit → same alias unresolved → zero unresolved allow → one different alias requires one explicit override → two unresolved refuse。生产 Broker lane 在没有单独 rollout 配置时必须构造 `maxAttemptedSendsPerWindow: 0`，Prepare 在生成 challenge 前返回 `PAID_MINDS_DISABLED`，零 Action／零 POST；假 Provider fixture 可设为 8 以做边界测试，单次获批 synthetic canary 只能在其专属启动包中设为 1。这个值不能从 HTTP、Web 或 task request 覆盖。rolling cap 按当前 Continuum instance 使用的同一 Minds Broker credential 统计全部 Workspace／Mind 的 v2 STARTED，不按 Workspace 或 Mind 分桶；拒绝响应只给稳定 code 和窗口，不暴露其他 Workspace 的 Action。用两个 Workspace、两个 Mind 的 8/9 次测试证明不能横向绕过，并增加 Broker 默认 0、canary=1、client override 拒绝的测试。该计数不能覆盖两个同时运行且共享 credential 的独立 Continuum 实例；在未来支持多实例前，付费 rollout 必须禁止共享 credential 或引入外部原子预算协调。未来多 credential／多租户必须新增预算域合同，不能改写本 v1 policy。Override 不是 boolean，必须绑定确认页列出的那一个 unresolved Action ID；错误／陌生 ID 与未提供效果相同。测试使用 fake clock 覆盖 299999／300000／899999／900000 ms，以及滚动窗口开始前 1 ms／恰好边界的包含性，不使用本地日历零点。

因为 Preparation 会持久化一份完整 canonical egress snapshot，其中包括任务原文和本次已选记忆正文，Coordinator 在任何写入前还必须检查 disposable/active Store 报告的 DB、Anchor 以及存在时的 SQLite `-wal`／`-shm`：都必须是当前用户拥有的普通非符号链接文件，且不能有 group/world read、write 或 execute bits；其承载目录与从已配置 authority root 到文件的每个路径组件必须是普通目录、不能经符号链接，且不能有 group/world write bits。目录的只读／遍历 `0755` 本身不泄露 `0600` 文件内容，也与当前 checkout 的真实 `data/live` 权限一致，不得误要求所有父目录 `0700` 而把产品锁死。若文件尚未创建，Store 必须用安全 umask／原子 create，并在创建后重验实际模式。不符合时零写入失败关闭。静态／运行测试还必须扫描不存在第二份 `canonicalPrivateInput`、`canonicalPrompt` 或相同正文 canary。不由应用静默 `chmod`、不检查或修改 Keychain/ACL。macOS extended ACL、swap、终端录制与整盘加密不在此 POSIX 本地门的证明范围，必须在限制中公开。

- [ ] **Step 4: 增加 deferred Action 的窄 Gate 编译路径**

不要让 `compileActionRequest()` 接受无 adapter capability。新增：

```ts
compileDeferredMindsActionRequest(
  request: GateDeferredMindsActionRequest,
): CompiledProposal;
```

方法必须验证目标 Minds capability 在 Capability Registry 中的 `dispatch === 'deferred-action'` 和 `effectDomain === 'external_egress'`，但编译出的 Gate proposal capability 必须仍为 `action.request`；被请求的 Action 自身才携带目标 Minds capability。它从 `workspaceId + taskVariant + requestId` 自行生成 effect key 和 Action ID，使用 `MindsTaskActionParamsSchema` 构造 bounded params，强制 `goalId=null`、现有 PlanTask link `taskId=null`，并拒绝 caller-supplied effect key／actionId／executionMode／policy／params。

不能直接复用当前 `actionRequestPresentation(params)`，因为它只看 bounded params，无法证明人看过完整外发内容；也不能把 presentation 私密正文塞回 Gate input。新增 deferred-only Gate admission method：它从 API challenge 中的 strict request 重新调用 server-owned Preparation builder，按当前 Store 快照和版本化 renderer 重建完整 presentation，再将其 hash 与 confirmation 比较；外部 caller 不能提交 presentation、Provider request 或期望 hash 来替代该重建。完整 presentation 还必须逐项展示 Preparation-bound runtime authorization；改变 service principal、pre-start operations、single-send rule、post-start reads／transitions、Mind／alias、pause 语义或 authorization protocol version 都改变确认 hash。只有重建成功后才产出 Proposal／Decision／Action events／receipt bundle，Store 再在同一事务重验 bounded execution reference 与 Preparation。用 property test 证明任意修改问题、selected binding、public evidence、候选顺序、renderer version、runtime authorization 或 authority head 都使确认零写入失败。确认后的 `confirmed_executed` Gate receipt 只证明这次本地 `action.request` 已执行并授权该 Preparation 内披露的单次运行范围，不得产生 Minds Audit STARTED、Broker 调用或 Provider interaction ID。

- [ ] **Step 5: 实现一个事务的确认 bundle**

Task 4 已建立的 Store 原子方法签名保持不变：

```ts
commitConfirmedMindsTaskAuthorization(input: {
  readonly preparation: ConfirmedMindsTaskPreparation;
  readonly actionEvents: readonly [ActionEvent, ActionEvent];
  readonly overrideEvent: MindsTaskControlEvent | null;
  readonly proposal: ProposalEnvelope;
  readonly decision: PolicyDecision;
  readonly receipt: ExecutionReceipt;
  readonly executionInput: MindsTaskGateExecutionReference;
}): { readonly disposition: 'committed' | 'already_committed'; readonly actionId: ActionId };
```

Coordinator 从 Preparation 派生并重新哈希 bounded Gate reference，构造上述 bundle 后调用 Store。Store 的同一事务内顺序：重新检查 request identity 与 unresolved safety snapshot → 验证 Gate reference 与 Preparation 的完整绑定且无 private fields → 验证 `proposal.evidenceMemoryIds` 严格等于已选 binding ID 集 → insert Preparation → 如果使用 override，写一条绑定该 Preparation 与旧 unresolved Action 的 `override_granted` control event → insert requested/authorized Action events → insert `action.request` Gate receipt → Anchor advance。任一步故障整体回滚。测试必须枚举所有禁止进入 execution input／Action params／decision／receipt body 的字段，对嵌套对象执行 key/path 与已知正文 canary 扫描，并另行断言 proposal 只有已选 ID、没有未选 ID；不能只检查顶层 key。

- [ ] **Step 6: 运行 controller + storage + contracts 测试**

Run: `corepack pnpm --filter @continuum/contracts test && corepack pnpm --filter @continuum/storage-sqlite test && corepack pnpm --filter @continuum/controller test`

Expected: PASS；确认重放返回同一 Action，input drift／cross Workspace／expired sendBy／head drift 均零新 rows。

- [ ] **Step 7: 提交任务确认地基**

```bash
git add packages/controller/src/minds-task-coordinator.ts packages/controller/src/minds-task-safety.ts packages/controller/src/proposal-gate.ts packages/controller/src/index.ts packages/controller/test/minds-task-coordinator.test.ts packages/storage-sqlite/src/store.ts packages/storage-sqlite/test/minds-task-authority.test.ts
git commit -m "feat: authorize durable Minds tasks atomically"
```

### Task 6: Foundation 文档、注册表与阶段门

**Files:**
- Modify: `packages/contracts/README.md`
- Modify: `packages/storage-sqlite/README.md`
- Modify: `packages/controller/README.md`
- Modify: `docs/ARCHITECTURE.md`
- Modify: `docs/INVARIANTS.md`
- Modify: `docs/MINDS_PROTOCOL.md`
- Modify: `docs/adr/ADR-012-prepared-minds-task-runtime-authorization.md`
- Modify: `PROJECT_STRUCTURE.md`
- Modify: `FILE_REGISTRY.md`（由 generator 生成）
- Modify: `docs/project-map/file-registry.json`（由 generator 生成）

**Interfaces:**
- Consumes: Tasks 1–5 的最终 public exports 与真实测试输出。
- Produces: 可追溯的 Schema 14／Anchor v5／Action-backed task 文档；不产生能力上线声明。

- [ ] **Step 1: 更新文档中的权威与非权威边界**

写明以下准确状态：

```text
Action Events + original Gate receipt + Preparation-bound runtime authorization = task lifecycle authority
Confirmed preparation = exact egress authority
Minds Audit = provider interaction evidence
Domain result table = validated result authority
Task Inbox = rebuildable projection
Schema 14 / Anchor v5 = implemented locally, live migration not authorized
ADR-012 runtime authorization = implemented only if stable-service and reopen-forgery tests pass
```

把 ADR-012 的 `implementation_status` 从 `not_started` 更新为当轮真实结果；只有其全部
required verification 和 Gate A/B 当前输出通过时才能写 `locally_verified`，否则保持
`in_progress` 或 `validation_incomplete`。ADR 的 `production_paid_launch` 始终不因本地测试
自动改变。

- [ ] **Step 2: 生成文件注册与状态文档**

Run: `corepack pnpm docs:file-registry && corepack pnpm status:generate`

Expected: exit 0；新增源文件和测试均进入 registry，生成内容不声称 live Minds verified。

- [ ] **Step 3: 运行 Foundation Gate A**

Run: `corepack pnpm docs:file-registry:check && corepack pnpm docs:capabilities:check && corepack pnpm verify:structure && corepack pnpm verify:boundary && corepack pnpm --filter @continuum/contracts test && corepack pnpm --filter @continuum/storage-sqlite test && corepack pnpm --filter @continuum/controller test && git diff --check`

Expected: 所有命令 exit 0；Provider/network call count 仍为 0。

- [ ] **Step 4: 提交 Foundation 文档与生成投影**

```bash
git add packages/contracts/README.md packages/storage-sqlite/README.md packages/controller/README.md docs/ARCHITECTURE.md docs/INVARIANTS.md docs/MINDS_PROTOCOL.md PROJECT_STRUCTURE.md FILE_REGISTRY.md docs/project-map/file-registry.json docs/STATUS.md
git commit -m "docs: record Minds task foundation boundaries"
```

- [ ] **Step 5: 建立阶段检查点**

记录实际提交、命令、pass／fail／skip／todo、未测试范围、Git 状态和下一步 `Minds recovery settlement plan Task 1`。若任一门失败，状态是 `VALIDATION_INCOMPLETE`，不得进入 Recovery 计划。
