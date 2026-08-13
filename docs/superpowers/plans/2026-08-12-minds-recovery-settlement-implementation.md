# Minds Recovery and Settlement Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在假 Provider 下证明每个已确认任务最多执行一次 `message.send`，崩溃或重启后只做 GET 恢复，并把六 task／八 variant 的合法结果在重验原始 Gate 授权后原子结算到 Action、Audit、Observation、领域结果和通知。

**Architecture:** Adapter 拆出 v2 prompt envelope 与纯 recovery matcher；Direct/Broker transport 移除 message POST retry。API-owned `MindsTaskRunner` 在发送前完成只读／幂等检查，调用 Store 原子写 `STARTED` 与尝试预算，再发送一次；Recovery Core 永远只 GET，并把唯一合法 reply 交给 variant finalizer。Store 提供 tagged completion bundle，避免一个通用 `unknown` blob 绕过任务专用不变量。

**Tech Stack:** TypeScript、Zod、Minds adapter ports、Action/Gate、SQLite/Anchor、Vitest fake timers/fake Provider、Node API lifecycle。

## Global Constraints

- Foundation Gate A 必须已通过；Schema 14／Anchor v5 和任务合同名称不得在本计划中重命名。
- Provider message send 为 at-most-once；任何 `STARTED` 后路径只能调用 `getMind|getCognitionBalance|conversation.get|history|usage` 类只读操作。
- 文档化幂等的 `ensureConversation` 只能在 `STARTED` 前调用；空会话创建可能发生，必须作为已披露的非任务正文效果。
- 每个 v2 recovery context 必须先通过 Action／Preparation／Audit 的本地 request-digest 链；reply 自身再匹配 response nonce、task variant、alias、Mind 和 pre-send history snapshot。不得让 reply 回显自引用的完整 request digest，也不得排序 opaque fingerprint。
- v1 legacy audits 可 GET recovery，但不得追溯伪造 Action 或 v2 nonce。
- 成功结算必须原子包含领域结果、COMPLETED audit、Action settlement、OutcomeObservation 和 notification event，并在事务内重验原始 `action.request` receipt 与 Preparation-bound runtime authorization；后台不得新增 Gate receipt。
- 无效回复是确定性失败；无回复／暂态 GET／冲突回复保持 unknown；不能把 timeout 伪装成 failed。
- 当前 `apps/worker` 不修改为网络进程；API stop 必须先 stop Runner 再 close Store。
- 正式 API Runner 只能使用 Keychain-backed `BrokerMindsClient`；Direct HTTP client 仅做隔离单元回归，不得由 `apps/api` 生产 factory 构造，也不得读取 API key env。
- 所有测试使用 fake Broker／fake Provider／disposable DB；真实 Minds、Cognition 和 Keychain 为零。

---

### Task 1: 建立 v2 Prompt/Reply Envelope 与纯 Recovery Matcher

**Files:**
- Create: `packages/minds-adapter/src/task-envelope.ts`
- Create: `packages/minds-adapter/src/recovery.ts`
- Create: `packages/minds-adapter/test/recovery.test.ts`
- Modify: `packages/minds-adapter/src/types.ts`
- Modify: `packages/minds-adapter/src/adapter.ts:760-1040`
- Modify: `packages/minds-adapter/src/index.ts`
- Modify: `packages/minds-adapter/test/minds-adapter.test.ts`

**Interfaces:**
- Consumes: Foundation 已冻结的 `MindsTaskProviderRequestV2Schema`／`MindsTaskVariant`、task input/output schemas、`MindsMessage`。
- Produces: `buildMindsTaskEnvelopeV2()`、`buildMindsTaskReplyEnvelopeSchema()`、`selectMindsRecoveryReply()`、`MindsReplySelection`、Minds Audit v1/v2 union 与 v1 compatibility selector。Adapter 不再定义第二份 Provider request schema，只可兼容重导出 contracts 的类型。

- [ ] **Step 1: 写迟到回复、错误 nonce 与冲突回复失败测试**

```ts
it('does not attribute a late reply from the previous task', () => {
  const selected = selectMindsRecoveryReply(contextFor('nonce-new'), [
    mindReply({ nonce: 'nonce-old', fingerprint: '0002' }),
    userEcho({ nonce: 'nonce-new', fingerprint: '0003' }),
  ]);
  expect(selected).toEqual({ disposition: 'not_found' });
});

it('marks two distinct valid replies for one nonce as ambiguous', () => {
  const selected = selectMindsRecoveryReply(contextFor('nonce-one'), [
    mindReply({ nonce: 'nonce-one', fingerprint: '0002', answer: 'A' }),
    mindReply({ nonce: 'nonce-one', fingerprint: '0003', answer: 'B' }),
  ]);
  expect(selected).toMatchObject({
    disposition: 'ambiguous',
    code: 'AMBIGUOUS_REPLY',
  });
});

it('does not choose between a valid and an invalid reply for one nonce', () => {
  const selected = selectMindsRecoveryReply(contextFor('nonce-one'), [
    mindReply({ nonce: 'nonce-one', fingerprint: '0002', answer: 'valid' }),
    mindReply({ nonce: 'nonce-one', fingerprint: '0003', result: { malformed: true } }),
  ]);
  expect(selected).toMatchObject({ disposition: 'ambiguous' });
});

it('does not attribute malformed or wrong-nonce traffic in the shared alias', () => {
  expect(selectMindsRecoveryReply(contextFor('nonce-new'), [
    mindText({ fingerprint: '0002', text: 'not json' }),
    mindReply({ nonce: 'nonce-old', fingerprint: '0003', answer: 'old' }),
  ])).toEqual({ disposition: 'not_found' });
});
```

- [ ] **Step 2: 运行 adapter 定向测试并确认 matcher 不存在**

Run: `corepack pnpm exec vitest run --config packages/minds-adapter/vitest.config.ts packages/minds-adapter/test/recovery.test.ts`

Expected: FAIL，报告 `selectMindsRecoveryReply` 未导出。

- [ ] **Step 3: 实现 v2 envelope**

```ts
export type MindsTaskEnvelopeV2 = MindsTaskProviderRequestV2;

export interface BuildEnvelopeInput<Output extends z.ZodType> {
  readonly task: MindsTransportTask;
  readonly taskVariant: MindsTaskVariant;
  readonly responseNonce: string;
  readonly allowedMemoryIds: readonly string[];
  readonly privateInput: CanonicalJsonObject;
  readonly resultSchema: Output;
}

const materializeJsonSchema = (schema: z.ZodType): CanonicalJsonObject => {
  const encoded = JSON.stringify(z.toJSONSchema(schema));
  if (encoded === undefined) throw new Error('Zod produced no JSON Schema document');
  return CanonicalJsonObjectSchema.parse(JSON.parse(encoded) as unknown);
};

export const buildMindsTaskReplyEnvelopeSchema = <Output extends z.ZodType>(
  taskVariant: MindsTaskVariant,
  responseNonce: string,
  outputSchema: Output,
) => z.object({
  protocol: z.literal('continuum.minds-task-reply.v2'),
  taskVariant: z.literal(taskVariant),
  responseNonce: z.literal(responseNonce),
  result: outputSchema,
}).strict();

export const buildMindsTaskEnvelopeV2 = <Output extends z.ZodType>(
  input: BuildEnvelopeInput<Output>,
): {
  readonly envelope: MindsTaskEnvelopeV2;
  readonly prompt: string;
  readonly requestSha256: Sha256Digest;
  readonly responseNonceSha256: Sha256Digest;
} => {
  assertPlainJsonData(input.privateInput, '$privateInput');
  const replySchema = buildMindsTaskReplyEnvelopeSchema(
    input.taskVariant,
    input.responseNonce,
    input.resultSchema,
  );
  const envelope = MindsTaskProviderRequestV2Schema.parse({
    protocol: 'continuum.minds-task.v2',
    task: input.task,
    taskVariant: input.taskVariant,
    responseNonce: input.responseNonce,
    instruction: 'Return exactly one JSON object. Echo responseNonce exactly. Do not add prose.',
    allowedMemoryIds: [...new Set(input.allowedMemoryIds)].sort(),
    privateInput: input.privateInput,
    outputSchema: materializeJsonSchema(replySchema),
    responseFormatExample: {
      exampleOnly: true,
      instruction: 'Do not return this wrapper. Replace every placeholder.',
      reply: {
        protocol: 'continuum.minds-task-reply.v2',
        taskVariant: input.taskVariant,
        responseNonce: '<copy request.responseNonce exactly>',
        result: '<object conforming to request.outputSchema>',
      },
    },
  });
  const prompt = canonicalJson(envelope);
  if (new TextEncoder().encode(prompt).byteLength > 1_048_576) {
    throw new Error('Minds task prompt exceeds the 1048576-byte local limit');
  }
  return Object.freeze({
    envelope,
    prompt,
    requestSha256: sha256CanonicalJson(envelope),
    responseNonceSha256: `sha256:${sha256Utf8(envelope.responseNonce)}`,
  });
};
```

不要把原始 nonce 写入普通日志或 notification；Preparation 的受保护 record 只保存一次 canonical Provider request（其中包含 nonce 和 private input），不另存 prompt 字符串，并另存 request／nonce digest。Runner 必须用 `canonicalJson(preparation.canonicalProviderRequest)` 还原精确 prompt，Action params、Audit 摘要和通知只保存 digest。未选择的父 scope candidate 只存在本地 presentation，连 memory ID 都不得进入 Provider envelope。`responseFormatExample` 故意不是合法 reply：真实 nonce 不进入示例，`exampleOnly` wrapper 与占位符使原样或嵌套回显无法通过 strict reply schema；不得再用“result 恰好等于示例”作为拒绝条件，以免误伤合法结果。任务内容真实性仍由八个 task-specific validator／evidence contract 判断。测试覆盖完整示例回显、只回显内层 reply、替换 nonce 但保留占位符，以及 1,048,575／1,048,576／1,048,577 UTF-8 bytes（以完整 canonical envelope 计，不按 JavaScript 字符数）；超限在写 Preparation 或 STARTED 前失败关闭。

八个变体的 result schema 与语义 validator 必须显式映射，不能只用“JSON parse 成功”代替领域验证：

| task variant | strict result contract | 必须复用／新增的语义验证 | 可过 schema 但必须失败的代表反例 |
|---|---|---|---|
| `capture.memory_extraction` | `MemoryProposalSchema` | `verifyCaptureProposal(source, proposal)`；sourceEvent、UTF-16 quote offsets、原文逐字绑定 | quote 文本正确但 offset 指向另一段；伪造 sourceEventId |
| `conversation.grounded_recall` | `GroundedAnswerSchema` | `assessGroundedAnswerHonesty` + context nonce + allowed/prohibited Memory ID 集 | 流畅答案引用父候选／rejected ID；高置信但零证据 |
| `creation.continue_work` | `SimulationProposalListSchema` | 恰好三项、`verifySimulationConcepts`、active/rejected 规则、无 format placeholder | 合法 shape 引用未选 memory；复制模板概念；authority head 漂移 |
| `explanation.personal_trust_lens` | `PersonalTrustLensExplanationSchema` | `validatePersonalTrustLensExplanationBinding`，candidate fingerprint、evidence/context IDs、boundary 全绑定 | 换 candidateId 但其余内容合理；引用未提供证据 |
| `explanation.memory_conflict` | `ConflictExplanationSchema` | Workspace/conflict/current records 一致；`usedMemoryIds` 严格等于冲突双方；只解释不裁决 | 少引用一方；输出 KEEP/MERGE 等权威裁决 |
| `followup.operator_message` | 新 `OperatorMessageReplySchema`：protocol、bounded text | 本地 request digest 链完整、外层 nonce/variant 匹配、Mind sender、非空、非原文／格式示意回显；authorityEffect=`none` | 只回显 operator message；带旧 nonce 的合理文本 |
| `followup.commitment_draft` | `FollowUpDraftOutputSchema` | cited IDs 只能来自已确认 commitments/context；`proposedAt` 必须等于 Preparation 固定时间；只生成草稿不发送 | 自造 commitment ID；Provider 自选未来时间；声称已发送 |
| `probe.native_recall` | `NativeRecallProbeResultSchema` | isolation mode 固定、Provider request 的 allowedMemoryIds 为空；结果只作观察，不提升为 verified memory | 返回本地未注入 ID 并被自动提升；把非 abstention 当成事实证明 |

`OperatorMessageReplySchema` 放在 adapter task contracts 中并 strict parse；不得把旧 `sendAuditedOperatorMessage()` 的任意非空文本判断直接沿用为 v2 成功条件。所有 validator 都接收 Preparation 与当前 authority snapshot，不信任 reply 自报的 Workspace、时间、IDs 或 effect。

同一步把 audit contract 改成兼容 union：

```ts
export const MindsAuditRecordV1Schema = z.object({
  protocol: z.literal('continuum.minds-audit.v1'),
  interactionId: InteractionIdSchema,
  phase: MindsAuditPhaseSchema,
  task: MindsTransportTaskSchema,
  workspaceId: WorkspaceIdSchema,
  alias: MindsAliasSchema,
  requestSha256: Sha256DigestSchema,
  replySha256: Sha256DigestSchema.nullable(),
  replyFingerprint: Sha256DigestSchema.nullable(),
  deliveryPath: z.enum(['none', 'wait_for_reply', 'history_recovery']).nullable(),
  cognitionBalanceBefore: z.number().finite().nonnegative().nullable(),
  errorCode: z.string().min(1).max(128).nullable(),
  occurredAt: CanonicalTimestampSchema,
}).strict();

export const MindsAuditRecordV2Schema = z.object({
  protocol: z.literal('continuum.minds-audit.v2'),
  interactionId: InteractionIdSchema,
  actionId: ActionIdSchema,
  preparationId: MindsTaskPreparationIdSchema,
  phase: MindsAuditPhaseSchema,
  task: MindsTransportTaskSchema,
  taskVariant: MindsTaskVariantSchema,
  workspaceId: WorkspaceIdSchema,
  alias: MindsAliasSchema,
  requestSha256: Sha256DigestSchema,
  responseNonceSha256: Sha256DigestSchema,
  historySnapshotBefore: MindsHistorySnapshotSchema.nullable(),
  historySnapshotBeforeSha256: Sha256DigestSchema,
  replySha256: Sha256DigestSchema.nullable(),
  replyFingerprint: Sha256DigestSchema.nullable(),
  deliveryPath: z.enum(['none', 'history_recovery']).nullable(),
  cognitionBalanceBefore: z.number().finite().nonnegative().nullable(),
  errorCode: z.string().min(1).max(128).nullable(),
  occurredAt: CanonicalTimestampSchema,
}).strict();

export const MindsAuditRecordSchema = z.discriminatedUnion('protocol', [
  MindsAuditRecordV1Schema,
  MindsAuditRecordV2Schema,
]);
```

`MindsHistorySnapshotSchema` 必须在同一合同文件定义为 strict object：protocol v1、`capturedAt`、`rowCount`（0..200）、严格升序且唯一的 `fingerprintDigests`（最多 200）、`firstCursor`／`lastCursor`（各 nullable、最大 256 bytes）和 `windowMayBeTruncated`。空页要求两个 cursor 为 null；非空页要求每行都有 fingerprint、两个边界 cursor 非空且其 digest 在集合中；在 Provider 没有额外 total/hasMore 证据时，`windowMayBeTruncated` 必须等价于 `rowCount === 200`。不能把“正好返回 limit”写成已经证实截断。fingerprint 当作不透明 cursor，仅对原始字节做 hash／相等比较，任何 v2 代码都禁止 `<`、`>` 或 parse timestamp。STARTED audit 保存完整 snapshot 和 `sha256CanonicalJson(snapshot)`；后续 phase 的 snapshot 为 null，只重复同一 digest，避免每轮复制最多约 52 KiB 的 fingerprint 集合。

v2 Runner 不使用 `wait_for_reply`；它只记录 `none` 或 `history_recovery`。Store 保持 v1 rows 可读，并按 protocol 分支验证。v2 append 同时写 Foundation 已加入 `mind_audit_events` 的 `action_id`、`preparation_id`、`task_variant` 显式列，并对同 interaction 的所有 phase 重验 action/preparation/variant/workspace/request/nonce/snapshot digest 一致；v1 三列恒为 NULL。pre-send 页若非空但任一 row 没有 fingerprint，或已经出现匹配当次 nonce／variant 的合法 envelope，必须在 STARTED／POST 前分别以 `HISTORY_SNAPSHOT_UNUSABLE` 或 `NONCE_PREEXISTED` 失败关闭。

Store 的历史转移也必须按 protocol 分支：v1 保留既有“`COMPLETION_UNKNOWN` 后不允许 FAILED/REJECTED”行为，不追溯改写旧规则；v2 则允许 GET recovery 在后续拿到确定性 invalid reply 时从 `COMPLETION_UNKNOWN` 结算为 `FAILED`，但仍拒绝 `REJECTED`，并要求同 Action／Preparation／interaction 的完整绑定。增加 v1 不变与 v2 unknown→failed 的对照测试，防止为了新恢复语义破坏历史证据。

- [ ] **Step 4: 实现纯 selector 的四种结果**

```ts
export type MindsReplySelection =
  | { readonly disposition: 'selected'; readonly message: MindsMessage; readonly parsed: JsonValue }
  | { readonly disposition: 'not_found' }
  | { readonly disposition: 'ambiguous'; readonly code: 'AMBIGUOUS_REPLY'; readonly fingerprints: readonly string[] }
  | { readonly disposition: 'invalid'; readonly code: 'PROTOCOL_INVALID'; readonly replySha256: Sha256Digest };
```

调用 selector 前先验证 Action／Preparation／STARTED audit 的 requestSha256、nonce digest、Workspace、Mind 与 alias 链一致。selector 再按 Mind／alias／sender 排除，要求 fingerprint 存在且其 digest 不在 pre-send snapshot。每行先解析为单一 JSON，再用一个只识别 `protocol='continuum.minds-task-reply.v2'`、正确 taskVariant、正确 responseNonce 和未知 `result` 的 strict outer-attribution schema 判断是否属于本任务；无法解析、错误 protocol／variant／nonce 或只包含 nonce 文本的消息都不是本任务的 invalid reply。对已归属候选按完整 canonical reply digest 去重：零个为 not_found；恰好一个才交给 task-specific schema／semantic validator，合法为 selected，不合法为 deterministic invalid；两个及以上不同归属候选一律 ambiguous，不因其中一个合法就任选成功，也不因其中一个无效就任选失败。v2 不用 fingerprint 排序证明 freshness；唯一 nonce 是主要相关性证据，snapshot membership 是 pre-existing row 的第二道拒绝线。相同内容的重复 history row 视为一个候选。只要候选来自结构有效、由真实 cursor 请求取得且增加了未见 fingerprint 的页，就不再额外要求证明该 opaque fingerprint 的全局时间顺序；否则会把合法回复重新变成产品性 unknown。`history_order_unproven` 只用于尚未找到候选、且两端 cursor 都不能证明扫描继续推进的情况。v1 selector 保留现有 watermark 规则，并在结果上标 `legacy: true`。

- [ ] **Step 5: 把 Adapter 的 prompt 构造迁移到 v2 builder**

`StructuredTask` 增加 `taskVariant`；两个 explanation method 分别固定自己的 variant。现有 `draftFollowUp()` 增加显式 `variant: 'followup.operator_message' | 'followup.commitment_draft'` 输入，拒绝缺省值；其余方法固定自己的 variant。`isMindReply` 只负责 transport identity，最终归属统一调用 selector。

- [ ] **Step 6: 运行 adapter 全包测试**

Run: `corepack pnpm --filter @continuum/minds-adapter test`

Expected: PASS；旧 v1 fixtures 仍可解析，新 v2 错误 nonce／示例回显／歧义均不返回成功。

- [ ] **Step 7: 提交 envelope 与 matcher**

```bash
git add packages/minds-adapter/src/task-envelope.ts packages/minds-adapter/src/recovery.ts packages/minds-adapter/src/types.ts packages/minds-adapter/src/adapter.ts packages/minds-adapter/src/index.ts packages/minds-adapter/test/recovery.test.ts packages/minds-adapter/test/minds-adapter.test.ts
git commit -m "feat: bind Minds replies to task nonces"
```

### Task 2: 移除非幂等 message POST 自动重试

**Files:**
- Modify: `packages/minds-adapter/src/broker-client.ts:250-320`
- Modify: `packages/minds-adapter/src/http-client.ts:560-620`
- Modify: `packages/minds-adapter/test/broker-client.test.ts`
- Modify: `packages/minds-adapter/test/http-client.test.ts`

**Interfaces:**
- Consumes: existing `MindsClientPort.sendMessage()`。
- Produces: one invocation → at most one Broker `message.send` or HTTP `POST /v1/messaging/message` attempt。

- [ ] **Step 1: 写 409、reset、timeout 调用次数失败测试**

```ts
it.each([
  ['409', new MindsApiError({ status: 409, code: 'conflict', message: 'conflict' })],
  ['reset', Object.assign(new Error('reset'), { code: 'ECONNRESET' })],
  ['timeout', Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })],
] as const)('does not retry message.send after %s', async (_name, failure) => {
  transport.failMessageSendWith(failure);
  await expect(client.sendMessage({ alias: ALIAS, messageText: PROMPT }))
    .rejects.toBe(failure);
  expect(transport.messageSendCount).toBe(1);
});
```

- [ ] **Step 2: 运行两个 transport 测试并观察当前 409 count 大于 1**

Run: `corepack pnpm exec vitest run --config packages/minds-adapter/vitest.config.ts packages/minds-adapter/test/broker-client.test.ts packages/minds-adapter/test/http-client.test.ts`

Expected: FAIL；至少 409 case 观察到多次 POST。

- [ ] **Step 3: 删除 Broker message.send retry loop**

`BrokerMindsClient.sendMessage()` 只保留一次：

```ts
const raw = asMindsRecord(
  await this.#execute(
    'message.send',
    { alias: input.alias, messageText: input.messageText },
    input.signal,
  ),
  'Broker message.send',
);
```

删除只服务该 loop 的 `POST_CONFLICT_RETRY_DELAYS_MS` 与 sleep 分支；GET polling retry 保持不变。

- [ ] **Step 4: 禁用 Direct transport 的 retryConflict**

```ts
await this.#requestJson({
  path: '/v1/messaging/message',
  method: 'POST',
  body: { alias: input.alias, messageText: input.messageText },
  ...(input.signal === undefined ? {} : { signal: input.signal }),
});
```

给 request helper 加测试：只有明确 GET／幂等 operation 可使用 retry flags；`message.send` 不得传 `retryConflict: true`。

- [ ] **Step 5: 运行 transport 与 adapter tests**

Run: `corepack pnpm --filter @continuum/minds-adapter test`

Expected: PASS；所有 message failure case count = 1，read-only wait/history retry tests 保持通过。

- [ ] **Step 6: 提交 single-send transport**

```bash
git add packages/minds-adapter/src/broker-client.ts packages/minds-adapter/src/http-client.ts packages/minds-adapter/test/broker-client.test.ts packages/minds-adapter/test/http-client.test.ts
git commit -m "fix: never retry Minds message sends"
```

### Task 3: 原子 pre-send marker 与 API-owned Runner

**Files:**
- Create: `packages/controller/src/minds-task-runner.ts`
- Create: `packages/controller/test/minds-task-runner.test.ts`
- Modify: `packages/controller/src/index.ts`
- Modify: `packages/storage-sqlite/src/store.ts`
- Modify: `packages/storage-sqlite/test/minds-task-authority.test.ts`

**Interfaces:**
- Consumes: authorized task summaries、`MindsClientPort` factory、fakeable clock/scheduler。
- Produces: `MindsTaskRunner.runOnce()`、`wake()`、`stop()`、Store `beginConfirmedMindsTaskAttempt()`。

- [ ] **Step 1: 写 preflight 顺序、sendBy 与 one-send 失败测试**

```ts
it('commits STARTED before exactly one message send', async () => {
  provider.onMessageSend(() => {
    expect(store.getActionState(ACTION_ID)?.state).toBe('started');
    expect(store.getMindsAuditPhases(INTERACTION_ID)).toContain('STARTED');
    expect(store.countCredentialWideAttemptedMindsSendsSince(WINDOW_START)).toBe(1);
  });
  await runner.runOnce();
  expect(provider.messageSendCount).toBe(1);
});

it('does not send an authorized task after sendBy', async () => {
  clock.set('2026-08-12T00:10:00.001Z');
  await runner.runOnce();
  expect(provider.messageSendCount).toBe(0);
  expect(store.getMindsTaskProjection(WORKSPACE_ID, ACTION_ID)).toMatchObject({
    actionState: 'authorized',
    dispatchEligibility: 'expired',
    attentionCode: 'SEND_WINDOW_EXPIRED',
    canCancel: true,
    canReprepare: true,
  });
});

it('refuses to send when non-empty history cannot form a durable snapshot', async () => {
  provider.history = [messageWithoutFingerprint()];
  await runner.runOnce();
  expect(provider.messageSendCount).toBe(0);
  expect(store.getActionState(ACTION_ID)?.state).toBe('authorized');
  expect(store.getMindsTaskProjection(WORKSPACE_ID, ACTION_ID)?.attentionCode)
    .toBe('HISTORY_SNAPSHOT_UNUSABLE');
});

it.each([
  ['broker unavailable', providerUnavailable(), 'PREFLIGHT_UNAVAILABLE'],
  ['balance below confirmed floor', providerBalance(0.5), 'BALANCE_BELOW_FLOOR'],
])('keeps the task authorized and retries only reads for %s', async (_name, setup, code) => {
  setup(provider);
  await runner.runOnce();
  expect(store.getActionState(ACTION_ID)?.state).toBe('authorized');
  expect(store.getMindsTaskProjection(WORKSPACE_ID, ACTION_ID)?.attentionCode).toBe(code);
  expect(provider.messageSendCount).toBe(0);
  expect(provider.conversationCreateCount).toBe(0);
  clock.advance(29_999);
  await runner.runDue();
  expect(provider.preflightReadCount).toBe(1);
  clock.advance(1);
  await runner.runDue();
  expect(provider.preflightReadCount).toBe(2);
});

it.each([
  ['mind binding drift', mindBindingDrift(), 'MIND_BINDING_MISMATCH'],
  ['nonce already present', noncePreexisted(), 'NONCE_PREEXISTED'],
])('permanently blocks this preparation for %s', async (_name, setup, code) => {
  setup(provider);
  await runner.runOnce();
  expect(store.getMindsTaskProjection(WORKSPACE_ID, ACTION_ID)).toMatchObject({
    actionState: 'authorized',
    dispatchEligibility: 'blocked',
    attentionCode: code,
    canReprepare: true,
  });
  expect(provider.messageSendCount).toBe(0);
});

it('never orders opaque provider fingerprints lexicographically', async () => {
  provider.historyBefore = [humanRow('z-old')];
  provider.historyAfter = [mindReply('a-new', VALID_NONCE_REPLY), humanRow('z-old')];
  await runner.runOnce();
  await recovery.runOnce();
  expect(store.getActionState(ACTION_ID)?.state).toBe('settled_succeeded');
});

it('rejects a second STARTED or attemptNumber two for a prepared task', () => {
  seedOneStartedMindsAction(store, ACTION_ID);
  expect(() => store.beginConfirmedMindsTaskAttempt(secondStartedBundle({ attemptNumber: 1 })))
    .toThrow(/already started|single send/iu);
  expect(() => reopenWithTamperedPreparedMindsAttempt(2))
    .toThrow(/attemptNumber=1/iu);
});
```

- [ ] **Step 2: 运行 runner 测试并确认 module/method 不存在**

Run: `corepack pnpm exec vitest run --config packages/controller/vitest.config.ts packages/controller/test/minds-task-runner.test.ts`

Expected: FAIL，`MindsTaskRunner` 未导出。

- [ ] **Step 3: 实现 Store 的原子 attempt bundle**

```ts
beginConfirmedMindsTaskAttempt(input: {
  readonly preparationId: string;
  readonly startedEvent: ActionEvent;
  readonly startedAudit: AppendMindsAuditInput;
  readonly responseNonceSha256: Sha256Digest;
  readonly attemptedSendReservation: {
    readonly policyVersion: 'continuum.minds-task-safety-policy.v1';
    readonly cap: number;
  };
}): { readonly disposition: 'started' | 'already_started' };
```

事务中再次验证 Action=authorized、Preparation/action/workspace/request/task variant 匹配、sendBy 未过期、Anchor verified、按 `now - policy.attemptWindowMs` 查询的滚动 attempted cap、one-unresolved／override policy，然后同事务写 Action started、带完整 pre-send `historySnapshotBefore` 及 digest 的 Minds Audit v2 STARTED 和尝试预算。安全评估排除正在 claim 的 Action 本身，并重验其持久 override receipt，不信任内存 flag。`already_started` 永远不能赋予 POST 权限。

若 `sendBy` 已过期，Runner 使用单一 Store bundle 写幂等 `dispatch_expired` control event 与一次 attention notification，不写 STARTED／attempt reservation，也不冒充用户写 `cancelled`。Action 保持 `authorized`，但 claim 与 unresolved 查询必须把有合法 `dispatch_expired` 观察的 Action 视为不可发送／不占消费位；旧 effect key 仍保留。用户可通过现有 Action cancel Gate 关闭旧动作，或以新 request ID 重新 Prepare。

- [ ] **Step 4: 实现 Runner claim 结果而不是 boolean**

```ts
export type MindsTaskClaim =
  | { readonly disposition: 'dispatch_allowed'; readonly task: DispatchableMindsTask }
  | { readonly disposition: 'recover_only'; readonly task: RecoverableMindsTask }
  | { readonly disposition: 'none' };
```

`runOnce()` 顺序固定：load claim → read-only identity/balance checks → conversation/history GET → idempotent ensureConversation → 重读并规范化一次 history snapshot → 扫描 nonce preexistence → `beginConfirmedMindsTaskAttempt` → 仅当 disposition=`started` 调用一次 send → 无阻塞地安排首次 GET recovery。Mind 身份必须同时匹配当前 Workspace seat binding、Preparation mindId 与 Provider GET；绑定漂移或 nonce 已存在时原子写 singleton `dispatch_blocked` + attention，永久排除该 Preparation 的 claim，只允许取消／重新 Prepare。Broker/Keychain/网络暂时不可用、余额低于 Preparation 已确认的 `minimumCognitionBalance` 或 history snapshot 暂不可用时写按 action+reason 去重的 `preflight_waiting`，保持 authorized，并以确认策略固定的 30 秒间隔只读重检到 `sendBy`；不得在每次 tick 重复写 row，不得在 identity/balance 成立前 ensure/create conversation。到期转 `dispatch_expired`。任何这些 preflight 分支的 STARTED、attempt reservation、conversation create 与 task-body POST 都为零。任何 POST 409/reset/timeout/不可分类错误都只写幂等 `COMPLETION_UNKNOWN`，不做第二次 POST；即使本地认为错误发生在发送前，也不把推测当成 Provider 未接收的证据。`already_started`、started、unknown、reconciling 只进入 Recovery Core。

生产 Runner 必须从 Preparation 自行派生现有 `MindsEgressApproval`：workspace/task/payload digest/approvedBy/approvedAt 来自不可变字段，`expiresAt = sendBy`，caller 不能覆盖。`BrokerMindsClient.forInvocation()` 再绑定 interactionId、requestSha256、egressPayloadSha256 和原生 Broker 计算的 exact `argumentsSha256`。`conversation.create` 只允许由 STARTED 前 `ensureConversation(exactAlias, exactMindId)` 触发；`message.send` arguments 必须逐字节等于 `{ alias, messageText: canonicalJson(preparation.canonicalProviderRequest) }`。错误 operation、过期 envelope、不同 alias/Mind/request/payload/arguments digest 在 Broker 调用前或原生验证处失败，POST count = 0。测试还断言任何持久 row／日志不含完整 Broker authorization envelope。

具有有效 `dispatch_blocked` 的 authorized Action 和 `dispatch_expired` 一样不再占用 unresolved 并发位，但 effect key、Preparation 与 Action 历史保留；`preflight_waiting` 仍占用，防止并发确认绕过。Store 的 claim、安全快照和 reopen 测试必须对三者采用同一分类，不能只在 UI 隐藏 blocked Action。

- [ ] **Step 5: 实现有界 scheduler 与优雅 stop**

Runner 每次最多处理一个 task；`wake()` 合并重复唤醒；timer 使用 `unref()`。每轮拥有一个覆盖 preflight／ensure／唯一 POST／recovery GET 的 `AbortController`；`stop()` 设置 latch、clear timer、abort 当前网络操作、等待其 catch/finally 与本地 transaction 结束，且不触发新 POST。STARTED 前 abort 保持 authorized，重启可重新 preflight；STARTED 后即使 POST abort 报错也按“可能已送达”提交 unknown 或保留 started，重启只能 GET。测试用 barrier 覆盖 stop-during-preflight、stop-during-ensure、stop-during-POST 与 stop-during-recovery，断言 stop 后 wake 无效果、POST 总数 ≤1、没有未处理 promise 和 timer handle。

- [ ] **Step 6: 运行 controller + storage tests**

Run: `corepack pnpm --filter @continuum/storage-sqlite test && corepack pnpm --filter @continuum/controller test`

Expected: PASS；sendBy expiry count 0，started commit failure count 0，started success count 1；任何第二条 STARTED 或 `attemptNumber != 1` 都失败关闭。

- [ ] **Step 7: 提交 Runner 与 attempt bundle**

```bash
git add packages/controller/src/minds-task-runner.ts packages/controller/src/index.ts packages/controller/test/minds-task-runner.test.ts packages/storage-sqlite/src/store.ts packages/storage-sqlite/test/minds-task-authority.test.ts
git commit -m "feat: run confirmed Minds tasks at most once"
```

### Task 4: 实现 GET-only Recovery Core 与崩溃矩阵

**Files:**
- Create: `packages/controller/src/minds-task-recovery.ts`
- Create: `packages/controller/test/minds-task-recovery.test.ts`
- Modify: `packages/controller/src/minds-task-runner.ts`
- Modify: `packages/controller/src/index.ts`
- Modify: `packages/minds-adapter/src/port.ts`
- Modify: `packages/minds-adapter/test/recovery.test.ts`

**Interfaces:**
- Consumes: recoverable task、read-only `MindsRecoveryPort`、Task 1 selector。
- Produces: `MindsTaskRecovery.recover()` → `not_found|candidate|invalid|ambiguous|history_order_unproven|history_scan_limited|recovery_principal_mismatch|transient_failure|recovery_window_exhausted`；Store `commitInitialMindsTaskUnknown()`、`begin/finishMindsTaskReconciliationUnknown()` 与 `commitMindsRecoveryWindowExhausted()` 窄 bundle；零 POST type surface。

- [ ] **Step 1: 用类型和运行 spy 写 GET-only 失败测试**

```ts
it.each(['after_started_before_send', 'after_send', 'after_reply_before_commit'])(
  'recovers %s without any POST',
  async (crashPoint) => {
    const fixture = await crashFixtureAt(crashPoint);
    await fixture.restartAndRecover();
    expect(fixture.provider.messageSendCountAfterRestart).toBe(0);
    expect(fixture.provider.readCountAfterRestart).toBeGreaterThan(0);
  },
);
```

- [ ] **Step 2: 运行测试并确认恢复仍依赖完整 MindsClientPort**

Run: `corepack pnpm exec vitest run --config packages/controller/vitest.config.ts packages/controller/test/minds-task-recovery.test.ts`

Expected: FAIL，Recovery class 不存在或 port 仍暴露 sendMessage。

- [ ] **Step 3: 定义无 sendMessage 的恢复端口**

```ts
export interface MindsRecoveryPort {
  getMind(mindId: string, signal?: AbortSignal): Promise<MindsMind>;
  getCognitionBalance(mindId: string, signal?: AbortSignal): Promise<MindsBalance>;
  getHistory(alias: string, options?: MindsHistoryOptions): Promise<readonly MindsMessage[]>;
  getCognitionUsage?(mindId: string, options?: MindsUsageOptions): Promise<unknown>;
}
```

Broker factory 返回该窄 view；Recovery module 无法在类型层访问 send/ensure/create。

生产 `MindsTaskRunnerFactory` 只接受 Broker-backed dispatch/recovery ports；Direct port 只能由测试显式注入 fake transport。新增 AST/import-graph 门：`apps/api` 非测试源码不得 import/construct authenticated Direct client，不得读取 `MINDS_BUILDER_API_KEY` 或任何 API key env；Broker wrapper 是唯一 authenticated edge。

恢复扫描复用现有 `HISTORY_PAGE_SIZE = 200` 和每响应 4 MiB 字节上限，并新增本地安全界 `MAX_RECOVERY_HISTORY_PAGES = 4`（最多 800 行／理论 16 MiB 一轮）。这是面向当前单用户、单 unresolved alias 的保守本地资源假设，不是 Provider 限额；实现阶段要用 1/200/201/800/801 行与 4 MiB 边界测试校准。第一页不带 cursor；若未找到 nonce，scanner 维护 page digest／fingerprint digest 集，依次尝试文档化的 last cursor 与历史实测 newest-first 的 first cursor，只接受能增加未见 row 的页，最多四个 GET。cursor 永远只传回 Provider，不作大小比较；尚未找到候选且两端都重复、缺 fingerprint 或不能证明进展时返回 `history_order_unproven`／`history_scan_limited`，写一次 attention control/notification，不任取无 nonce 的消息、不结算失败，也不连续翻页占满 API 进程。若合法 nonce candidate 已在一个有未见 fingerprint 的结构有效页出现，则进入 selector，不因无法给 opaque cursor 建立全局时间序而丢弃。selector／scanner 测试必须覆盖 newest-first、oldest-first、非单调 fingerprint（`z-old` 后接 `a-new`）、页重复、两端 cursor 停滞、无 fingerprint、候选在方向未知但有效推进页出现，以及在第四页才出现的合法 reply。

- [ ] **Step 4: 实现符合现有 Action 合同的恢复转换**

```ts
commitInitialMindsTaskUnknown(input: {
  readonly actionId: ActionId;
  readonly interactionId: InteractionId;
  readonly unknownSettlementEvent: ActionEvent; // kind=settled, outcome=completion_unknown
  readonly unknownAudit: AppendMindsAuditInput; // v2 COMPLETION_UNKNOWN
}): ControlCommitResult;

beginMindsTaskReconciliation(input: {
  readonly actionId: ActionId;
  readonly reconcilingEvent: ActionEvent; // kind=reconciling
}): ControlCommitResult;

finishMindsTaskReconciliationUnknown(input: {
  readonly actionId: ActionId;
  readonly unknownSettlementEvent: ActionEvent; // reconciling -> completion_unknown
}): ControlCommitResult;

commitMindsRecoveryWindowExhausted(input: {
  readonly actionId: ActionId;
  readonly sourceEventId: ActionEventId | MindsTaskControlEventId;
  readonly exhaustedControlEvent: MindsTaskControlEvent;
  readonly attentionNotification: MindsTaskNotificationEvent;
}): ControlCommitResult;
```

现有 Action transition 只允许 `started → settled(completion_unknown) → reconciling → settled(...)`，因此禁止从 started 直接写 reconciling。`recover()` 对 paused 返回不读网络；对 started 直接 GET，若无候选／暂态失败，使用 `commitInitialMindsTaskUnknown()` 在一个事务内重验 confirmed Preparation、原始 `action.request` receipt、固定 runtime service principal 与 post-start GET audit，再写 Action unknown settlement和 v2 COMPLETION_UNKNOWN audit。对 completion_unknown 先用 `beginMindsTaskReconciliation()` 进入 reconciling，GET 仍无证据时用 `finishMindsTaskReconciliationUnknown()` 回到 completion_unknown；对崩溃后已经处于 reconciling 的 Action 直接继续同一轮 GET，不再写第二个 reconciling event。重复 v2 COMPLETION_UNKNOWN audit 不新增第二行。三个 bundle 都必须以 Action state CAS 幂等，不暴露 raw Action append，也不生成新的 Proposal、PolicyDecision 或 Gate receipt。

恢复轮次不占用 Action `attemptNumber`：该字段始终表示唯一可能的 Provider send attempt。每个 reconciliation cycle ordinal 由已锚定的 reconciling Action event 数量推导，并用 `actionId + 'minds-recovery' + ordinal` 只生成确定性 Action／Audit／Control／Notification event IDs；所有后台派生 Action event 的 `proposalId` 固定引用第一次确认的 `action.request` proposal。两个并发 tick 因此产生同一 cycle identity，只有一个能通过 Store CAS；不依赖内存计数器，不会撞上 Action schema 的 `attemptNumber <= 64` 上限，也不会用伪造的新 receipt 暗示人类逐轮确认。

任何自动 tick 在网络前先比较 `now - startedAt` 与 Preparation 固定的 `automaticRecoveryHorizonMs`。在 86,399,999 ms 仍可按 due time GET；从 86,400,000 ms 起必须用 `commitMindsRecoveryWindowExhausted()` 原子写 singleton `recovery_window_exhausted` control 与引用它的 attention outbox，然后清除该 Action timer，Action 保持 completion_unknown。重启只从 journal 重建 exhausted，不能再次 GET 或重复通知。用户对 exhausted Action 发出带严格 requestId 的 `check_once_requested` 时，只开放一个最多四页／16 MiB 的 recovery cycle；普通 `resumed` 对 exhausted 返回 `RECOVERY_WINDOW_EXHAUSTED` 且零 GET，不能暗中变成 check-once。无候选／暂态失败／顺序不明时保留原 sticky exhausted 投影，不再写第二个 exhausted control/outbox，也不开启新的 24 小时自动窗口。每个 check-once event 自身提供幂等身份。该规则测试 86,399,999／86,400,000 ms、stop/restart、两个并发 horizon tick、连续两次不同 requestId 的 check-once、同 requestId 重放、普通 resume 拒绝，以及 exhausted 空闲期间 Provider GET count=0。

这不是对现有 `action.reconcile` 的放宽。Store 写入与 reopen verifier 都必须证明：Action 有同 Workspace 的 confirmed Preparation；原始 proposal／receipt 完整且 receipt outcome 为 `confirmed_executed`；调用 actor 等于 `runtimeAuthorization.servicePrincipalId`；Action／Preparation／request digest、Mind／alias 一致；控制状态未 paused；对应 Broker 审计只含 post-start allowlisted GET；事件属于 Preparation 明示的 local transition allowlist。任一条件失败为零写入。额外回归测试构造一个没有 Preparation 的普通 completion_unknown Action，证明它仍必须经 owner-human `action.reconcile` Gate 才能进入 reconciling／reconciled settlement。

candidate 从 started 或 reconciling 都可直接交给 finalizer；invalid 交失败 finalizer；ambiguous 先回到/settle 为 completion_unknown 并只写一次 attention；history_scan_limited 同样保持 unknown 并写关注观察。下一轮 due time 从最后一个 unknown settlement 的 `occurredAt`、cycle ordinal 和 taskId digest 确定性重建，不另存一个可漂移 timer truth。退避为 5s、15s、30s、60s、120s、300s、900s、1800s，之后最大 3600s，并以 taskId digest 派生 ±10% deterministic jitter；15 分钟 circuit 之后不再每 5 分钟无限写 journal，24 小时 horizon 后停止全部自动 GET 与 reconciliation events。测试不用随机数，覆盖 API stop/restart 后 due time 不变、并发 tick 只有一组 Action events，以及 horizon 后静置 48 小时仍无新 GET／journal row。

- [ ] **Step 5: 覆盖六个崩溃点**

测试精确断言：

```text
before STARTED -> restart may send once
after STARTED before send -> restart sends zero, state unknown
after send before dispatch observation -> GET only
reply visible before local commit -> GET then one finalizer commit
injected finalizer transaction failure -> zero partial rows, GET then retry commit
after finalizer commit -> no duplicate result, audit, observation, notification; original receipt count unchanged
```

- [ ] **Step 6: 运行 recovery、runner、adapter tests**

Run: `corepack pnpm --filter @continuum/minds-adapter test && corepack pnpm --filter @continuum/controller test`

Expected: PASS；所有 restart-after-start case 新 POST count = 0。

- [ ] **Step 7: 提交 GET-only recovery**

```bash
git add packages/minds-adapter/src/port.ts packages/minds-adapter/test/recovery.test.ts packages/controller/src/minds-task-recovery.ts packages/controller/src/minds-task-runner.ts packages/controller/src/index.ts packages/controller/test/minds-task-recovery.test.ts
git commit -m "feat: recover Minds tasks with reads only"
```

### Task 5: 实现八变体原子 Finalizer

**Files:**
- Create: `packages/controller/src/minds-task-finalizers.ts`
- Create: `packages/controller/test/minds-task-finalizers.test.ts`
- Modify: `packages/contracts/src/minds-task.ts`
- Modify: `packages/contracts/test/schema-boundaries.test.ts`
- Modify: `packages/controller/src/index.ts`
- Modify: `packages/controller/src/minds-task-recovery.ts`
- Modify: `packages/storage-sqlite/src/store.ts`
- Modify: `packages/storage-sqlite/test/minds-task-authority.test.ts`

**Interfaces:**
- Consumes: validated recovery candidate、Preparation、Action、current authority snapshot。
- Produces: discriminated `MindsTaskCompletionBundle` 与 `commitMindsTaskCompletion()`。

- [ ] **Step 1: 写八变体表驱动失败测试与 fault injection**

```ts
it.each(VALID_VARIANT_FIXTURES)(
  'atomically finalizes $taskVariant',
  ({ taskVariant, candidate, assertDomainResult }) => {
    const before = authorityCounts(store);
    const result = finalizers.finalize({ taskVariant, candidate });
    expect(result.disposition).toBe('committed');
    assertDomainResult(store);
    expectCompleteActionBundle(store, ACTION_ID);
    expect(authorityCounts(store)).not.toEqual(before);
  },
);

it.each(ATOMIC_WRITE_STEPS)(
  'rolls back every success component when %s fails',
  (step) => {
    store.injectFailureAt(step);
    const before = authorityCounts(store);
    expect(() => finalizers.finalize(validCandidate)).toThrow();
    expect(authorityCounts(store)).toEqual(before);
  },
);
```

- [ ] **Step 2: 运行定向测试并确认 finalizer/Store bundle 不存在**

Run: `corepack pnpm exec vitest run --config packages/controller/vitest.config.ts packages/controller/test/minds-task-finalizers.test.ts`

Expected: FAIL，`MindsTaskFinalizers` 未导出。

- [ ] **Step 3: 定义 tagged completion bundle**

```ts
export type MindsTaskCompletionBundle =
  | CaptureCompletionBundle
  | GroundedRecallCompletionBundle
  | ContinueWorkCompletionBundle
  | PersonalTrustLensCompletionBundle
  | ConflictExplanationCompletionBundle
  | OperatorMessageCompletionBundle
  | CommitmentDraftCompletionBundle
  | NativeRecallProbeCompletionBundle;

commitMindsTaskCompletion(
  bundle: MindsTaskCompletionBundle,
): { readonly disposition: 'committed' | 'already_committed' | 'superseded_by_prior' };
```

每个 union member 以 `taskVariant` 为 discriminator，并携带具体领域 schema；Store switch 必须 exhaustive，default 分支使用 `const neverBundle: never = bundle` 使新增 variant 编译失败。

finalizer 必须调用 Task 1 表中的同一 validator export；禁止在 matcher、旧同步 Adapter 与 finalizer 各维护一份稍有不同的规则。表驱动测试对每个变体至少包含：一个合法结果、一个 schema-invalid、一个 schema-valid/semantic-invalid、一个跨 Action reply、一个 duplicate，以及适用时的 authority drift／abstention。只有 schema 与语义都通过才可构造 completion bundle。

- [ ] **Step 4: 复用现有四类领域 insert，不复制 truth**

capture 调用 validated extraction internal insert；conversation 调用 grounded receipt internal insert；当前 authority binding 未漂移的 creation 调用 simulation record internal insert；Personal Trust Lens 调用 explanation internal insert。memory-conflict explanation 与三个 followup/probe variants 写 `minds_operational_results`，因为当前仓库没有它们的领域结果表；creation 只在 authority drift 时写该表的 `authority_drifted_draft`。所有 operational result 明确 `authorityEffect: 'none'`，不能改变 conflict、creative slice 或 memory 状态。把现有 public `commitCaptureCompletion`、`commitGroundedCompletion`、`commitPersonalTrustLensExplanation` 保留为兼容 wrapper，内部委托 tagged bundle，避免两套事务逻辑。

- [ ] **Step 5: 同事务写完整成功 bundle**

顺序固定为：verify Action/Preparation/original receipt/runtime authorization/audit/reply fingerprints → insert domain result → append COMPLETED audit → insert succeeded Action settlement → insert matching Observation → insert terminal_enqueued notification → Anchor advance。后台 finalizer 不插入 Gate receipt；`gate_receipts` 行数必须保持与首次确认后一致。重复 bundle 若 digest 相同返回 already_committed；相同 identity 不同 digest 返回 drift error。

- [ ] **Step 6: 实现 deterministic invalid 与 authority drift 语义**

invalid reply 写 failed Action settlement + FAILED audit + terminal notification，不写领域结果；该分支必须覆盖“v2 已先写 `COMPLETION_UNKNOWN`，后续 history 才出现确定性 invalid reply”。ambiguous/no reply 保持 unknown。creation 的 authority head 漂移时，不改 `SimulationRecord v1`；而是在同一失败结算事务内保存 taskVariant=`creation.continue_work`、resultKind=`authority_drifted_draft`、authorityEffect=`none` 的 operational result，Action 以 failed 结算并给出 resultRef。Store 必须断言同 actionId 不能同时出现于 `simulation_records` 和 `minds_operational_results`；测试禁止 drifted draft 进入 current slice、自动 promote 或自动覆盖任何记忆。

- [ ] **Step 7: 运行 controller + storage 全包测试**

Run: `corepack pnpm --filter @continuum/storage-sqlite test && corepack pnpm --filter @continuum/controller test`

Expected: PASS；八 variant 每个至少覆盖 success、invalid、duplicate、authority drift/不适用分支。

- [ ] **Step 8: 提交原子 finalizers**

```bash
git add packages/contracts/src/minds-task.ts packages/contracts/test/schema-boundaries.test.ts packages/controller/src/minds-task-finalizers.ts packages/controller/src/minds-task-recovery.ts packages/controller/src/index.ts packages/controller/test/minds-task-finalizers.test.ts packages/storage-sqlite/src/store.ts packages/storage-sqlite/test/minds-task-authority.test.ts
git commit -m "feat: settle every Minds task atomically"
```

### Task 6: 接入 API 生命周期、控制事件与 Recovery Gate B

**Files:**
- Modify: `apps/api/src/server.ts`
- Modify: `apps/api/src/main.ts:180-280`
- Create: `apps/api/test/minds-task-runtime.test.ts`
- Modify: `packages/controller/src/minds-task-runner.ts`
- Modify: `packages/controller/src/minds-task-recovery.ts`
- Modify: `packages/controller/test/minds-task-runner.test.ts`
- Modify: `apps/worker/README.md`

**Interfaces:**
- Consumes: `MindsTaskRunnerFactory(store)`；API server lifecycle。
- Produces: API start wakes Runner，stop awaits Runner before Store close；pause/resume/check-once control calls 与复用既有 Action Gate 的 pre-start cancel coordinator available to later routes。

- [ ] **Step 1: 写页面关闭无影响、API stop/restart 和 cancel/claim race 失败测试**

```ts
it('stops the runner before closing the shared Store and resumes GET recovery', async () => {
  const api = fixture.startApi();
  await fixture.confirmTask();
  await fixture.waitUntilStarted();
  await api.stop();
  expect(fixture.lifecycle).toEqual([
    'server.reject-new',
    'runner.stop',
    'server.drain',
    'store.close',
  ]);
  const restarted = fixture.startApi();
  await fixture.waitUntilRecovered();
  expect(fixture.provider.messageSendCount).toBe(1);
  expect(fixture.provider.historyGetCount).toBeGreaterThan(0);
  await restarted.stop();
});

it('resolves cancel versus claim without a double send', async () => {
  const result = await raceCancelAndClaim();
  expect([
    'cancelled_without_send',
    'started_cancel_rejected',
  ]).toContain(result.disposition);
  expect(result.messageSendCount).toBeLessThanOrEqual(1);
});

it('keeps resume and exhausted check-once as different commands', async () => {
  seedRecoveryWindowExhausted();
  expect(await controls.resumeRecovery(WORKSPACE_ID, ACTION_ID, RESUME_REQUEST_ID, NOW))
    .toBe('recovery_window_exhausted');
  expect(provider.historyGetCount).toBe(0);
  expect(await controls.checkRecoveryOnce(WORKSPACE_ID, ACTION_ID, CHECK_REQUEST_ID, NOW))
    .toBe('check_once_started');
  expect(provider.historyGetCount).toBeGreaterThan(0);
});
```

- [ ] **Step 2: 运行 API runtime test 并确认 lifecycle 未接线**

Run: `corepack pnpm exec vitest run --config apps/api/vitest.config.ts apps/api/test/minds-task-runtime.test.ts`

Expected: FAIL，runner factory/lifecycle 不存在。

- [ ] **Step 3: 扩展 API options 和 server lifecycle**

```ts
readonly mindsTaskRunnerFactory?: (
  store: ContinuumSQLiteStore,
) => MindsTaskRunner;
```

create server 后构造 runner；`start()` listen 成功后调用 `runner.start()`。`stop()` 的顺序固定为：原子设置 shutdown latch（新 mutation 503 且不触碰 Store）并调用 listener close 阻止新连接 → `await runner.stop()` abort/排空恢复工作 → 等待已经进入的 HTTP request 完成／连接 drain → `store.close()`。在 latch 前已经进入且最终提交 authorized Action 的 Confirm 可以完成 202，但 stop 后 wake 是 no-op，该 Action 由下次启动领取；不得为关机方便回滚或删除它。若 Runner start 失败，立即关 listener、排空、关闭 Store，启动 promise 失败。测试注入 fake factory，不接网络。

Schema 13 兼容是明确分支：若 `store.status().schemaCapabilities.mindsTaskAuthority === 'unavailable_schema_13'`，API 不构造 Runner/Broker client，但仍正常 listen 并服务旧路由；新 task routes 返回 503 migration-required。测试断言 Runner factory call count = 0、Keychain/Broker call count = 0、health 与旧 memory 路由可用，且 stop 仍按 listener → drain → Store、只关闭 Store 一次。

- [ ] **Step 4: 实现 cancel/pause/resume/check-once coordinator methods**

```ts
cancelBeforeStart(workspaceId: string, actionId: string, at: string): 'cancelled' | 'already_started';
pauseRecovery(workspaceId: string, actionId: string, requestId: RequestId, at: string): 'paused' | 'already_committed' | 'terminal';
resumeRecovery(workspaceId: string, actionId: string, requestId: RequestId, at: string): 'resumed_continuous' | 'recovery_window_exhausted' | 'already_committed' | 'terminal';
checkRecoveryOnce(workspaceId: string, actionId: string, requestId: RequestId, at: string): 'check_once_started' | 'already_committed' | 'not_exhausted' | 'terminal';
```

cancel 和 claim 共享 Store transaction/CAS；pause 只写带严格 requestId 的 control event，不能改变 Action terminal state。pause 事务提交后，Runner abort 该 Action 当前的 recovery `AbortController`；已经上网的 GET 可能仍使 transport call count 增加一次，因此文案不能声称远端读取被追溯取消。Recovery 在每次 GET 返回后与 finalizer 事务内都重验最新 control tail：若 pause 先提交，候选被丢弃、Action 保持 unknown 且零领域／终态写入；若 terminal finalizer 先提交，pause 返回 terminal 且不写虚假 paused event。等待 in-flight promise 结束后，pause 期间不得出现新的 GET。普通 resume 用 requestId 写幂等 `resumed` event、创建新 controller 并 `wake()`，但只适用于 horizon 内且未 exhausted 的 paused task；exhausted task 必须使用 `checkRecoveryOnce()` 写独立 `check_once_requested` event，并在一个 bounded GET cycle 后成功结算或保留原 sticky exhausted。check-once 不改变 paused/resumed truth，也不开新 timer window。同 requestId 重放返回相同 disposition；同 requestId 改换 Action／kind 冲突且零写入。

测试用两个 barrier 覆盖 `pause-before-GET`、`pause-during-GET`、`pause-after-reply-before-finalizer` 和 `pause-vs-terminal-commit`；合法结果只能是“paused + no settlement”或“terminal + pause rejected”。API stop 复用同一 abort/await 机制，但 stop 不写 paused control observation。

- [ ] **Step 5: 锁定 Worker 无网络边界**

在 `apps/worker/README.md` 和现有 worker tests 增加断言：package dependencies 不含 `@continuum/minds-adapter`／`@continuum/secret-broker`，source 不含 Broker socket、Minds URL 或 `sendMessage`。这不是把 Runner 搬进 Worker。

- [ ] **Step 6: 运行 Recovery Gate B**

Run: `corepack pnpm --filter @continuum/minds-adapter test && corepack pnpm --filter @continuum/storage-sqlite test && corepack pnpm --filter @continuum/controller test && corepack pnpm --filter @continuum/api test && corepack pnpm --filter @continuum/worker test && git diff --check`

Expected: 全部 exit 0；fake Provider 的每个 Action message send ≤ 1；真实 network count 0。

- [ ] **Step 7: 提交 API lifecycle 与控制事件**

```bash
git add apps/api/src/server.ts apps/api/src/main.ts apps/api/test/minds-task-runtime.test.ts apps/worker/README.md packages/controller/src/minds-task-runner.ts packages/controller/src/minds-task-recovery.ts packages/controller/test/minds-task-runner.test.ts
git commit -m "feat: recover Minds tasks across API restarts"
```

- [ ] **Step 8: 记录 Recovery 检查点**

记录八 variant 测试表、六崩溃点、transport message counts、API stop/restart 顺序和未执行的真实 Provider 范围。任何 POST count > 1 或半状态都使阶段状态为 `VALIDATION_INCOMPLETE`，不得进入 Consent/API/CLI 计划。
