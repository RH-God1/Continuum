# Minds Exact Consent, API, and CLI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让每个付费 Minds 任务先展示最终 exact-scope 外发清单，再由 Web/CLI 对同一 hash 与 authority head 做第二次确认，随后通过唯一 durable Action API 入队；所有旧同步付费旁路停止发送。

**Architecture:** Outbound selector 与现有 recall selector 分离，默认只选 path 完全相等的 active verified memories，父 scope 仅作为未选候选。API Prepare 生成一次高熵 nonce 与 10 分钟、单次使用的进程内 confirmation challenge，基于当前 authority snapshot 确定性渲染 manifest，零 authority write；Confirm 使用 challenge 内的同一 nonce 重新 Prepare 并比较 request、selection、payload、rendered presentation 与 head，再调用 Foundation 的原子 coordinator。CLI 通过 loopback API 完成 Prepare/Confirm 与输出 task ID，不再直接打开 Provider send path；API Runner 是唯一 message sender。

**Tech Stack:** TypeScript/Zod、Continuum Store snapshot、ProposalGate/MindsTaskCoordinator、Node loopback HTTP、CLI argv parser、Vitest。

## Global Constraints

- Recovery Gate B 必须已通过；任何 Confirm 后自动等待 Provider 的旧行为都不得保留。
- Prepare 允许公开只读 Bazaar lookup，但 authority row count、Action count、Provider task-body POST count必须不变。
- Web／CLI 必须在发起可能包含 Bazaar lookup 的 Prepare 前预告“将读取公开候选资料且不会发送任务／记忆正文”；Prepare 完成后再逐项展示实际 GET。事后披露不能替代事前预告。
- exact scope 判断必须是路径完全相等；不得修改 `scopesOverlap` 或本地 `assembleGroundedContext` 的 recall 语义。
- 父 scope memory 只有同 Workspace、active、证据完整、version/digest 精确匹配且用户逐项选中时才能进入 payload。
- unresolved conflicts 不因 memory selection 自动外发；只有 conflict explanation variant 的明确 conflict binding 可加入。
- Confirm challenge 必须在 10 分钟内消费且成功确认生成不晚于 10 分钟后的 `sendBy`；过期／重启丢失／漂移只允许重新 Prepare。
- 生产 Broker lane 未获 rollout 配置时 paid attempted-send cap 固定为 0；Prepare 在生成 nonce/challenge 前返回 `PAID_MINDS_DISABLED`。fake Provider fixture 可显式设 8，单次获批 canary 只能设 1，HTTP/Web/request body 不得覆盖。
- 新 API mutations 继承 loopback Host、same-Origin、JSON media type 与 Workspace 404 边界。
- CLI 的第二个明确动作必须发生在同一进程的控制终端：私人 request 经 strict stdin，完整预览和完整 digest 显示后输入 `SEND <digest 末12位>`；API 仍校验完整 digest，confirmation token 只驻内存且不得输出。第一版不提供非交互付费 Confirm 或 `confirm-task` 子命令；宽泛 consent flags 不构成授权。无控制终端必须在 Prepare/challenge 前失败关闭，不能把私人 preview 写进 stdout/JSON。
- 旧 Trust Lens `/explain` 和 CLI direct paid paths 不能绕过 durable task flow。
- 本计划不调用真实 Broker/Minds，不迁移 live DB，不改变 Keychain。

---

### Task 1: 建立 outbound-only exact-scope selector

**Files:**
- Create: `packages/controller/src/minds-egress-selection.ts`
- Create: `packages/controller/test/minds-egress-selection.test.ts`
- Modify: `packages/controller/src/index.ts`
- Modify: `packages/controller/src/grounded-recall.ts`
- Modify: `packages/controller/src/creative-slice.ts`

**Interfaces:**
- Consumes: `GroundedSnapshot`、requested scope、显式 selected exact／parent memory bindings。
- Produces: `selectMindsEgressContext()` → exact selected memories、显式排除的 exact、eligible-but-unselected parent candidates、overflow metadata、authority binding。

- [ ] **Step 1: 写 `/evaluation` 不自动选 `/` 的失败测试**

```ts
it('keeps parent scope out of paid egress unless selected exactly', () => {
  const result = selectMindsEgressContext({
    snapshot: snapshotWith([
      activeMemory({ id: EXACT_ID, scopePath: '/evaluation', version: 1 }),
      activeMemory({ id: ROOT_ID, scopePath: '/', version: 3 }),
    ]),
    requestedScopePath: '/evaluation',
    selectedExactBindings: null,
    selectedParentBindings: [],
  });
  expect(result.selected.map((row) => row.memoryId)).toEqual([EXACT_ID]);
  expect(result.optionalParentCandidates.map((row) => row.memoryId)).toEqual([ROOT_ID]);
});

it('does not change the existing local recall parent semantics', () => {
  expect(assembleGroundedContext(existingRecallInput).memories.map(idOf))
    .toEqual([ROOT_ID, EXACT_ID]);
});
```

- [ ] **Step 2: 运行 selector 与 grounded recall tests 并确认新 selector 不存在**

Run: `corepack pnpm exec vitest run --config packages/controller/vitest.config.ts packages/controller/test/minds-egress-selection.test.ts packages/controller/test/grounded-recall.test.ts`

Expected: FAIL 仅因 `selectMindsEgressContext` 未定义；既有 recall test 保持当前结果。

- [ ] **Step 3: 实现 exact/default 与 explicit parent selection**

```ts
export interface SelectedMemoryBinding {
  readonly memoryId: string;
  readonly version: number;
  readonly recordSha256: Sha256Digest;
  readonly scopePath: string;
}

export const selectMindsEgressContext = (
  input: SelectMindsEgressContextInput,
): MindsEgressSelection => {
  const exact = input.snapshot.memories.filter(
    (memory) => memory.status === 'active' &&
      memory.scopePath === input.requestedScopePath,
  );
  const selectedExact = input.selectedExactBindings === null
    ? requireDefaultExactFits(exact, 64)
    : resolveExplicitExactBindings(exact, input.selectedExactBindings);
  const selectedParents = resolveExplicitParentBindings(
    input.snapshot,
    input.requestedScopePath,
    input.selectedParentBindings,
  );
  return MindsEgressSelectionSchema.parse({
    selected: [...selectedExact, ...selectedParents].map(bindMemoryVersion),
    unselectedExactCandidates: exact
      .filter((candidate) => !selectedExact.some((selected) => selected.memoryId === candidate.memoryId))
      .map(bindMemoryVersion),
    optionalParentCandidates: eligibleParentCandidates(input.snapshot, input.requestedScopePath)
      .filter((candidate) => !selectedParents.some((selected) => selected.memoryId === candidate.memoryId))
      .map(bindMemoryVersion),
    authorityHead: input.snapshot.head,
  });
};
```

`selectedExactBindings: null` 表示默认选择全部 exact-scope memory；只有 exact 数量超过总上限 64 时返回 `EGRESS_SELECTION_TOO_LARGE`，附带 exact／parent count、总 bytes 与 limit，且不生成 challenge／authority row。用户随后可显式提交 exact 子集；被排除的 exact 项必须与未选 parent 分区展示，不能伪装成“全部 exact 已使用”。helper 必须拒绝 cross Workspace、非 active、版本／digest 漂移、exact binding 指向非 exact scope、parent binding 不是真实祖先 scope、重复 ID，以及 exact + parent 合计 65 条。禁止 `slice(0, 64)` 或其他静默截断。

`unselectedExactCandidates` 与 `optionalParentCandidates` 各只返回按 scope/path/ID 稳定排序的前 64 个本地摘要，并同时返回 `totalCandidateCount`、`returnedCandidateCount`、`candidateSetSha256`；overflow 不是外发内容，也不能阻止用户使用 exact-only 默认路径。Web／CLI 必须显示“还有 N 条未展示”，并允许通过本地 ID/search 重新 Prepare，不能把前 64 条描述为完整集合。测试覆盖 exact 63/64/65、63 exact + 1 parent、64 + 1、重复 ID、候选 64/65 和非 ASCII byte 计数。

- [ ] **Step 4: 处理 conflict 最小披露**

普通 capture/conversation/creation/followup/probe selector 返回 `unresolvedConflicts: []`；`explanation.memory_conflict` 使用单独 `selectConflictExplanationEgress()`，只绑定一个 conflict、existing/proposed 两条指定 memory 及其版本。Personal Trust Lens 不读取一般 private memory，继续只使用候选报告上下文。

- [ ] **Step 5: 运行 controller 全包测试**

Run: `corepack pnpm --filter @continuum/controller test`

Expected: PASS；新增测试证明 outbound exact，而既有本地 recall parent visibility 无变化。

- [ ] **Step 6: 提交 scope selector**

```bash
git add packages/controller/src/minds-egress-selection.ts packages/controller/src/index.ts packages/controller/src/grounded-recall.ts packages/controller/src/creative-slice.ts packages/controller/test/minds-egress-selection.test.ts
git commit -m "feat: require exact scope for Minds egress"
```

### Task 2: 为八个变体建立确定性 Prepare builders

**Files:**
- Create: `packages/controller/src/minds-task-preparation.ts`
- Create: `packages/controller/test/minds-task-preparation.test.ts`
- Modify: `packages/controller/src/minds-task-coordinator.ts`
- Modify: `packages/controller/src/live-gates.ts`
- Modify: `packages/controller/src/index.ts`

**Interfaces:**
- Consumes: strict `MindsTaskPrepareRequest` union、Task 1 selector、authority snapshot、public Bazaar evidence port。
- Produces: `prepareMindsTask()` → exact manifest + hashes + presentation + expiry，零 authority write。

- [ ] **Step 1: 写八变体 deterministic hash 与 zero-write 失败测试**

```ts
it.each(PREPARE_FIXTURES)(
  'prepares $taskVariant deterministically without authority writes',
  async ({ request, expectedTransportTask }) => {
    const before = authorityCounts(store);
    const first = await preparation.prepare(request, { responseNonce: FIXED_NONCE });
    const second = await preparation.prepare(request, { responseNonce: FIXED_NONCE });
    expect(second.payloadSha256).toBe(first.payloadSha256);
    expect(second.renderedManifestSha256).toBe(first.renderedManifestSha256);
    expect(second.presentation).toEqual(first.presentation);
    expect(first.transportTask).toBe(expectedTransportTask);
    expect(authorityCounts(store)).toEqual(before);
    expect(provider.messageSendCount).toBe(0);
  },
);

it('reports public Bazaar GETs without leaking private memory into that request', async () => {
  const preview = await preparation.prepare(TRUST_LENS_REQUEST, {
    responseNonce: FIXED_NONCE,
  });
  expect(preview.externalReads).toEqual([
    expect.objectContaining({ kind: 'public_bazaar_evidence', method: 'GET' }),
  ]);
  expect(publicEvidencePort.requests).toHaveLength(1);
  expect(JSON.stringify(publicEvidencePort.requests[0])).not.toContain(PRIVATE_MEMORY_TEXT);
  expect(preview.externalWritesPerformed).toBe(0);
  expect(preview.providerMessagePostsPerformed).toBe(0);
});

it('replays one active Prepare without a second Bazaar GET or a second challenge', async () => {
  const first = await route.prepare(TRUST_LENS_REQUEST);
  const replay = await route.prepare(TRUST_LENS_REQUEST);
  expect(replay).toEqual(first);
  expect(publicEvidencePort.requests).toHaveLength(1);
  expect(challengeStore.countForRequest(WORKSPACE_ID, TRUST_LENS_REQUEST.requestId)).toBe(1);
});

it('rejects the same active requestId with different private input', async () => {
  await route.prepare(TRUST_LENS_REQUEST);
  await expect(route.prepare({ ...TRUST_LENS_REQUEST, candidateId: OTHER_CANDIDATE }))
    .rejects.toMatchObject({ code: 'PREPARE_REQUEST_CONFLICT' });
  expect(challengeStore.countForRequest(WORKSPACE_ID, TRUST_LENS_REQUEST.requestId)).toBe(1);
});
```

- [ ] **Step 2: 运行测试并确认 preparation module 不存在**

Run: `corepack pnpm exec vitest run --config packages/controller/vitest.config.ts packages/controller/test/minds-task-preparation.test.ts`

Expected: FAIL，模块未导出。

- [ ] **Step 3: 定义 strict discriminated request union**

```ts
export const MindsTaskPrepareRequestSchema = z.discriminatedUnion('taskVariant', [
  z.object({ taskVariant: z.literal('capture.memory_extraction'), requestId: RequestIdSchema, rawText: BoundedTextSchema, sourceType: SourceTypeSchema, scopePath: MemoryScopePathSchema }).strict(),
  z.object({ taskVariant: z.literal('conversation.grounded_recall'), requestId: RequestIdSchema, question: BoundedTextSchema, scopePath: MemoryScopePathSchema, selectedExactBindings: z.array(SelectedMemoryBindingSchema).max(64).nullable(), selectedParentBindings: z.array(SelectedMemoryBindingSchema).max(64) }).strict(),
  z.object({ taskVariant: z.literal('creation.continue_work'), requestId: RequestIdSchema, brief: BoundedTextSchema, scopePath: MemoryScopePathSchema, selectedExactBindings: z.array(SelectedMemoryBindingSchema).max(64).nullable(), selectedParentBindings: z.array(SelectedMemoryBindingSchema).max(64) }).strict(),
  PersonalTrustLensTaskPrepareRequestSchema,
  ConflictExplanationTaskPrepareRequestSchema,
  OperatorMessageTaskPrepareRequestSchema,
  CommitmentDraftTaskPrepareRequestSchema,
  NativeRecallProbeTaskPrepareRequestSchema,
]);
```

上述四个具名 schemas 在同文件中定义为严格对象，不是隐含占位：

```ts
const PersonalTrustLensTaskPrepareRequestSchema = z.object({
  taskVariant: z.literal('explanation.personal_trust_lens'),
  requestId: RequestIdSchema,
  candidateKind: z.enum(['app', 'skill']),
  candidateId: z.string().min(1).max(256),
  candidateFingerprint: Sha256DigestSchema,
}).strict();

const ConflictExplanationTaskPrepareRequestSchema = z.object({
  taskVariant: z.literal('explanation.memory_conflict'),
  requestId: RequestIdSchema,
  conflictId: ConflictIdSchema,
}).strict();

const OperatorMessageTaskPrepareRequestSchema = z.object({
  taskVariant: z.literal('followup.operator_message'),
  requestId: RequestIdSchema,
  messageText: BoundedTextSchema,
}).strict();

const CommitmentDraftTaskPrepareRequestSchema = z.object({
  taskVariant: z.literal('followup.commitment_draft'),
  requestId: RequestIdSchema,
  commitmentMemoryIds: z.array(MemoryIdSchema).min(1).max(64),
  scopePath: MemoryScopePathSchema,
  selectedExactBindings: z.array(SelectedMemoryBindingSchema).max(64).nullable(),
  selectedParentBindings: z.array(SelectedMemoryBindingSchema).max(64),
}).strict();

const NativeRecallProbeTaskPrepareRequestSchema = z.object({
  taskVariant: z.literal('probe.native_recall'),
  requestId: RequestIdSchema,
  question: BoundedTextSchema,
  isolationMode: z.literal('NO_VERIFIED_MEMORY_INJECTED'),
}).strict();
```

每个分支显式列出字段，不使用 `z.record` 接收任意参数；Workspace ID 由 route/coordinator 注入，不由 body 决定。`prepare(request, { responseNonce })` 对相同 nonce/input/head 必须稳定；route 负责生成 nonce 与 challenge，service 不自行读 clock 或 random。

- [ ] **Step 4: 生成 canonical payload 与人类 presentation**

```ts
return Object.freeze({
  protocol: 'continuum.minds-task-preparation-preview.v1',
  requestId: request.requestId,
  workspaceId,
  transportTask,
  taskVariant: request.taskVariant,
  selectedMemoryBindings: selection.selected,
  optionalParentCandidates: selection.optionalParentCandidates,
  prepareRequestSha256: sha256CanonicalJson({ workspaceId, request }),
  requestSha256: preparedEnvelope.requestSha256,
  payloadSha256: sha256CanonicalJson(privateInput),
  renderedManifestSha256: sha256CanonicalJson(presentation),
  authorityHead: selection.authorityHead,
  presentation,
  externalReads: publicEvidenceReceipts,
  externalWritesPerformed: 0,
  providerMessagePostsPerformed: 0,
  authorityWritesPerformed: 0,
});
```

presentation 必须列出 task、将实际外发的完整问题／brief／消息文本、每条 selected memory 的完整人类可读内容与 ID/version/scope/content digest/bytes、显式未选 exact 与未选父候选的标识／摘要／overflow count、总 bytes、payload hash、费用未知声明、固定 runtime service／single-send／GET recovery 权限、取消边界与 send window。只给 digest 不能证明用户看过外发内容。若该 variant 可能执行公开 Bazaar GET，Web 按钮旁与 CLI 启动提示必须在调用 Prepare 前预告；如实际执行，presentation 再单列方法、公开对象标识和时间，不得用 `externalEffectsPerformed: 0` 把外部读取隐去。完整 canonical Provider request 上限 1,048,576 UTF-8 bytes；本地 presentation 上限 2,097,152 UTF-8 bytes。任一超限返回稳定错误和实际 byte count，零 challenge／authority write／POST。presentation 只通过当次同源 loopback response交给 Web DOM，或直接写到 CLI 控制终端；不得进入普通 stdout JSON、服务日志、Action params、notification、localStorage、IndexedDB 或 Cache API。

- [ ] **Step 5: 运行 controller tests**

Run: `corepack pnpm --filter @continuum/controller test`

Expected: PASS；八 fixtures hash 稳定，选项顺序 canonical，未知字段拒绝，prepare row count 不变。

- [ ] **Step 6: 提交 preparation builders**

```bash
git add packages/controller/src/minds-task-preparation.ts packages/controller/src/minds-task-coordinator.ts packages/controller/src/live-gates.ts packages/controller/src/index.ts packages/controller/test/minds-task-preparation.test.ts
git commit -m "feat: prepare exact Minds task manifests"
```

### Task 3: 提供通用 Minds Task API

**Files:**
- Create: `apps/api/src/minds-task-routes.ts`
- Create: `apps/api/test/minds-task-api.test.ts`
- Modify: `apps/api/src/server.ts`
- Modify: `apps/api/src/main.ts`
- Modify: `apps/api/src/index.ts`

**Interfaces:**
- Consumes: `MindsTaskPreparationService`、`MindsTaskCoordinator`、Runner wake/control、Store task projection。
- Produces: Prepare/Confirm/List/Detail/Pause/Resume/Check-Once loopback routes；10 分钟单次 confirmation challenge store。发送前取消复用已有 hash-bound `/actions/cancel`，不新建第二个取消权威入口。

- [ ] **Step 1: 写 API 状态码、零写和边界失败测试**

```ts
it('prepares with zero authority writes and confirms asynchronously', async () => {
  const before = fixture.authorityCounts();
  const prepared = await postJson(taskPath('/prepare'), REQUEST);
  expect(prepared.status).toBe(200);
  expect(fixture.authorityCounts()).toEqual(before);
  const confirmed = await postJson(taskPath('/confirm'), {
    confirmationToken: prepared.body.confirmationToken,
    requestId: REQUEST.requestId,
    prepareRequestSha256: prepared.body.prepareRequestSha256,
    requestSha256: prepared.body.requestSha256,
    payloadSha256: prepared.body.payloadSha256,
    renderedManifestSha256: prepared.body.renderedManifestSha256,
    authorityHead: prepared.body.authorityHead,
  });
  expect(confirmed.status).toBe(202);
  expect(confirmed.body.taskId).toBe(confirmed.body.actionId);
  expect(fixture.provider.messageSendCountAtResponse).toBe(0);
});

it.each(['foreign-origin', 'cross-workspace', 'stale-head', 'expired-preview'])(
  'fails closed for %s',
  async (caseName) => expect(await runBoundaryCase(caseName)).toMatchObject({ ok: false }),
);

it('makes a lost Confirm response idempotent without reusing the challenge', async () => {
  const prepared = await postJson(taskPath('/prepare'), REQUEST);
  const body = confirmBodyFrom(prepared.body, REQUEST.requestId);
  const first = await postJson(taskPath('/confirm'), body);
  const replay = await postJson(taskPath('/confirm'), body);
  expect(first.status).toBe(202);
  expect(replay.status).toBe(202);
  expect(replay.body.actionId).toBe(first.body.actionId);
  expect(fixture.store.countPreparationsByRequest(REQUEST.requestId)).toBe(1);
});

it('does not expose a committed task to a different confirmation token', async () => {
  const prepared = await postJson(taskPath('/prepare'), REQUEST);
  const body = confirmBodyFrom(prepared.body, REQUEST.requestId);
  await postJson(taskPath('/confirm'), body);
  const replay = await postJson(taskPath('/confirm'), {
    ...body,
    confirmationToken: anotherToken(),
  });
  expect(replay.status).toBe(410);
  expect(replay.body).not.toHaveProperty('taskId');
});

it('refuses a consumed challenge for a different request', async () => {
  const prepared = await postJson(taskPath('/prepare'), REQUEST);
  await postJson(taskPath('/confirm'), confirmBodyFrom(prepared.body, REQUEST.requestId));
  const replay = await postJson(
    taskPath('/confirm'),
    confirmBodyFrom(prepared.body, anotherRequestId()),
  );
  expect(replay.status).toBe(410);
});

it('keeps a schema-13 API usable while refusing only the new task capability', async () => {
  const api = await startApiWithV13Fixture();
  expect((await api.get('/api/health')).status).toBe(200);
  expect((await api.get(existingMemoryRoute())).status).toBe(200);
  const prepared = await api.post(taskPath('/prepare'), REQUEST);
  expect(prepared.status).toBe(503);
  expect(prepared.body).toMatchObject({ error: 'MINDS_TASK_MIGRATION_REQUIRED' });
  expect(api.provider.messageSendCount).toBe(0);
  expect(readUserVersion(api.databasePath)).toBe(13);
  expect(readAnchorProtocol(api.anchorPath)).toBe('continuum.journal-anchor.v4');
});
```

- [ ] **Step 2: 运行 API test 并确认 routes 404**

Run: `corepack pnpm exec vitest run --config apps/api/vitest.config.ts apps/api/test/minds-task-api.test.ts`

Expected: FAIL，prepare endpoint 返回 404。

- [ ] **Step 3: 实现固定 route contract**

```text
POST /api/workspaces/:workspaceId/minds-tasks/prepare        -> 200 preview
POST /api/workspaces/:workspaceId/minds-tasks/confirm        -> 202 {taskId, actionId, state}
GET  /api/workspaces/:workspaceId/minds-tasks                -> 200 {revision,tasks,legacy}
GET  /api/workspaces/:workspaceId/minds-tasks/:actionId      -> 200 summary or 404
POST /api/workspaces/:workspaceId/minds-tasks/:actionId/pause  -> 200
POST /api/workspaces/:workspaceId/minds-tasks/:actionId/resume -> 200
POST /api/workspaces/:workspaceId/minds-tasks/:actionId/check-once -> 200
```

Task detail 对 authorized 动作返回现有 `actionExecutionPresentation(state, 'cancel')` 与 digest；Web 将该 digest 提交到现有 `POST /api/workspaces/:workspaceId/actions/cancel`。该入口已经使用 `ProposalGate.compileActionCancellation()` 和 Action/Gate 原子事务，不得在 Minds route 里直接写 `cancelled`。

pause/resume/check-once body 只接受下方 strict request ID；同 Workspace/request ID 的网络重放返回 already_committed，同 request ID 改换 Action 或 kind 必须冲突。普通 resume 对 exhausted 稳定返回 `RECOVERY_WINDOW_EXHAUSTED` 且零 GET；只有 check-once 可开启一个 bounded cycle。Web 在一次用户手势中生成 request ID，在该请求得到确定响应前仅在内存中复用，不在超时后自动换 ID 连发。

```ts
const MindsTaskConfirmRequestSchema = z.object({
  confirmationToken: z.string().uuid(),
  requestId: RequestIdSchema,
  prepareRequestSha256: Sha256DigestSchema,
  requestSha256: Sha256DigestSchema,
  payloadSha256: Sha256DigestSchema,
  renderedManifestSha256: Sha256DigestSchema,
  authorityHead: WorkspaceAuthorityHeadSchema,
}).strict();

const MindsTaskRecoveryControlRequestSchema = z.object({
  requestId: RequestIdSchema,
}).strict();

interface ConfirmationChallenge {
  readonly workspaceId: WorkspaceId;
  readonly request: MindsTaskPrepareRequest;
  readonly prepareRequestSha256: Sha256Digest;
  readonly requestSha256: Sha256Digest;
  readonly responseNonce: string;
  readonly payloadSha256: Sha256Digest;
  readonly renderedManifestSha256: Sha256Digest;
  readonly authorityHead: WorkspaceAuthorityHead;
  readonly expiresAtMs: number;
}
```

Prepare response 还包含 `confirmationToken: UUID` 与 `confirmationExpiresAt`。生产 route 用 `randomBytes(32).toString('base64url')` 生成 response nonce、用 `randomUUID()` 生成 challenge token；随机源作为 constructor dependency 注入测试，但 HTTP/caller 不能提供。每种值最多尝试 3 次，每次先通过合同并检查当前 Map 无碰撞；第三次仍冲突返回 503 `CONFIRMATION_IDENTITY_UNAVAILABLE`。测试固定随机源覆盖一次碰撞后成功与三次碰撞失败关闭。route 内 challenge store 最多保留 16 项、每个 Workspace 最多 4 项且完整私有内容合计最多 33,554,432 UTF-8 bytes；每项 byte weight 必须包含 strict request、canonical Provider request、presentation 与固定 metadata，不得只数其中一个字段。它记录 workspace、strict prepare request、prepare/provider request digests、response nonce、payload/presentation hashes、authority head 与 expiry，是短时 challenge，不是 task authority，API restart 后丢失是预期行为。同一 Workspace/request ID 若已有未过期 challenge：strict request digest 与 authority head 相同就原样返回同一 token／nonce／preview，且不重复 Bazaar GET；任一项不同返回 409 `PREPARE_REQUEST_CONFLICT` 且不替换旧 challenge。过期且尚未确认时可清理后生成新 challenge；已经存在 durable Preparation 时不得生成第二个 challenge。写入前先清理过期项；任一 count／per-Workspace／byte 上限已满且无过期项时 Prepare 返回 503 `CONFIRMATION_CAPACITY_REACHED`，不得静默挤掉仍有效的确认。测试覆盖重复 Prepare 响应丢失、同 request ID 输入漂移、4/5、16/17、33,554,431/33,554,432/33,554,433 bytes、过期释放与 stop 清空。消费或过期后立即删除所有强引用；JavaScript heap／GC 不能保证内存即时清零，必须作为限制公开。该 Map 不进日志，产品诊断禁止生成 heap dump。所有 mutation body 使用 `.strict()`；list 支持 `If-None-Match`/revision 但第一阶段可总返 200，polling 的 304 在 Inbox 计划启用。

- [ ] **Step 4: Confirm 重新 Prepare 而不是信任浏览器 payload**

```ts
const committed = store.findConfirmedMindsTaskByRequest(
  workspaceId,
  parsed.requestId,
);
const confirmationTokenSha256 = `sha256:${sha256Utf8(parsed.confirmationToken)}` as Sha256Digest;
if (committed !== undefined) {
  requireEqual(committed.confirmationTokenSha256, confirmationTokenSha256, 'challenge_mismatch');
  requireEqual(committed.prepareRequestSha256, parsed.prepareRequestSha256, 'request_id_conflict');
  requireEqual(committed.requestSha256, parsed.requestSha256, 'request_id_conflict');
  requireEqual(committed.payloadSha256, parsed.payloadSha256, 'request_id_conflict');
  requireEqual(committed.renderedManifestSha256, parsed.renderedManifestSha256, 'request_id_conflict');
  requireEqual(committed.authorityHead, parsed.authorityHead, 'request_id_conflict');
  const task = summarizeTask(committed.actionId);
  response.once('finish', () => runner.wake());
  writeJson(response, 202, task);
  return HANDLED;
}
const challenge = confirmationChallenges.consume(
  parsed.confirmationToken,
  workspaceId,
);
const current = await preparationService.prepare(
  { workspaceId, ...challenge.request },
  { responseNonce: challenge.responseNonce },
);
requireEqual(challenge.request.requestId, parsed.requestId, 'request_changed');
requireEqual(challenge.prepareRequestSha256, parsed.prepareRequestSha256, 'request_changed');
requireEqual(
  challenge.prepareRequestSha256,
  sha256CanonicalJson({ workspaceId, request: challenge.request }),
  'request_changed',
);
requireEqual(challenge.requestSha256, parsed.requestSha256, 'provider_request_changed');
requireEqual(challenge.payloadSha256, parsed.payloadSha256, 'payload_changed');
requireEqual(
  challenge.renderedManifestSha256,
  parsed.renderedManifestSha256,
  'presentation_changed',
);
requireEqual(challenge.authorityHead, parsed.authorityHead, 'authority_head_changed');
requireEqual(current.requestSha256, parsed.requestSha256, 'provider_request_changed');
requireEqual(parsed.payloadSha256, current.payloadSha256, 'payload_changed');
requireEqual(parsed.renderedManifestSha256, current.renderedManifestSha256, 'presentation_changed');
requireEqual(parsed.authorityHead, current.authorityHead, 'authority_head_changed');
const task = coordinator.confirm({
  current,
  confirmationTokenSha256,
  principal: humanPrincipal(workspaceId),
  at: nowIso(),
});
response.once('finish', () => runner.wake());
// wake() only schedules a later tick; it never runs a Provider call inline.
writeJson(response, 202, task);
return HANDLED;
```

Coordinator 将带 `sha256:` 前缀的 `confirmationTokenSha256`、`parsed.prepareRequestSha256` 和 `parsed.requestSha256` 写入不可变 Preparation，不写 token 明文。前者绑定 strict loopback prepare request，后者绑定含 response nonce 的实际 Provider prompt，不得混为一个 digest。Confirm 不接受 strict prepare request、response nonce、canonical private input、actionId、effectKey、executionMode、policy 或 sendBy 的 caller 值。重复 Confirm 先按 Workspace + request ID 查询已提交 Preparation：token/prepare-request/provider-request/payload/presentation digests 和 head 完全相同返回同一 Action；不同则不返回 task identity，并以 409/410 失败关闭。challenge 已消费但事务未提交时返回 410 并要求重新 Prepare，绝不创建第二任务。

Runner wake 只注册在 HTTP response `finish` 之后，保证服务端完成 202/task ID 响应前 message POST count = 0。若连接断开或进程在 commit 后崩溃，已授权 Action 由下次 API 启动扫描或幂等 Confirm 重放唤醒，不因为没有当场 wake 而创建新 Action。

- [ ] **Step 5: 继承 Host/Origin/Workspace error contract**

foreign origin 403、non-loopback Host 421、非 JSON mutation 415、另一 Workspace 的 task 404、active request drift `PREPARE_REQUEST_CONFLICT` 409、expired/stale prepare 409、safety circuit 429、未获 rollout 的生产 Broker `PAID_MINDS_DISABLED` 503、Schema 13 新任务 `MINDS_TASK_MIGRATION_REQUIRED` 503、Runner/Broker 未配置 503。`PAID_MINDS_DISABLED` 必须在 nonce/challenge/Action 前返回；Schema 13 分支不影响 health/旧 memory 路由，不自动迁移。错误只含稳定 code/taskId，不含 private input。

- [ ] **Step 6: 运行 API + controller tests**

Run: `corepack pnpm --filter @continuum/controller test && corepack pnpm --filter @continuum/api test`

Expected: PASS；Confirm HTTP response 返回时 provider send count 仍可为 0，随后 fake Runner wake 才执行。

- [ ] **Step 7: 提交通用 API**

```bash
git add apps/api/src/minds-task-routes.ts apps/api/src/server.ts apps/api/src/main.ts apps/api/src/index.ts apps/api/test/minds-task-api.test.ts
git commit -m "feat: expose durable Minds task API"
```

### Task 4: 把 CLI 改成同进程交互式精确确认

**Files:**
- Create: `scripts/lib/minds-task-cli.ts`
- Create: `tests/minds-task-cli.test.ts`
- Modify: `scripts/live-minds.ts`
- Modify: `scripts/README.md`

**Interfaces:**
- Consumes: loopback task API；paid request 从 strict stdin JSON 读取；确认从同一进程单独打开的控制终端读取与完整 presentation digest 绑定的短确认短语。
- Produces: 先验证 TTY → token 只驻内存的 prepare → 完整 preview/hash → typed `SEND <末12位>` → confirm；durable task ID；CLI 返回前零 Provider send。私人正文和 bearer confirmation token 均不进入 argv、stdout JSON、错误或日志；非交互环境在 Prepare/challenge 前失败关闭。

- [ ] **Step 1: 写交互确认、非 TTY 与泄漏失败测试**

```ts
it('confirms only after the operator types the short phrase bound to the displayed digest', async () => {
  const result = await runCli(PREPARE_ARGS, {
    stdinJson: PRIVATE_PREPARE_REQUEST,
    terminal: fakeTerminal(({ preview }) => confirmationPhraseForDigest(preview.renderedManifestSha256)),
  });
  expect(result.exitCode).toBe(0);
  expect(result.json.taskId).toBe(result.json.actionId);
  expect(terminalTranscript(result)).toContain(PRIVATE_TASK_TEXT);
  expect(deepValues(result.json)).not.toContain(api.lastConfirmationToken);
  expect(provider.messageSendCount).toBe(0);
});

it('does not confirm a wrong phrase, EOF, or interrupt', async () => {
  for (const terminal of [
    fakeTerminal(() => 'SEND deadbeefdead'),
    fakeTerminalEof(),
    fakeTerminalInterrupt(),
  ]) {
    const result = await runCli(PREPARE_ARGS, {
      stdinJson: PRIVATE_PREPARE_REQUEST,
      terminal,
    });
    expect(result.exitCode).toBe(3);
    expect(result.json.code).toMatch(/CONFIRMATION_(MISMATCH|INTERRUPTED|REQUIRES_TTY)/u);
    expect(deepValues(result.json)).not.toContain(api.lastConfirmationToken);
    expect(api.confirmRequests).toHaveLength(0);
    expect(provider.messageSendCount).toBe(0);
  }
});

it('rejects a non-interactive run before Prepare or private preview', async () => {
  const result = await runCli(PREPARE_ARGS, {
    stdinJson: PRIVATE_PREPARE_REQUEST,
    terminal: noControllingTerminal(),
  });
  expect(result).toMatchObject({
    exitCode: 3,
    json: { code: 'CONFIRMATION_REQUIRES_TTY' },
  });
  expect(api.prepareRequests).toHaveLength(0);
  expect(api.confirmRequests).toHaveLength(0);
  expect(terminalTranscript(result)).not.toContain(PRIVATE_TASK_TEXT);
});

it('keeps private requests and the confirmation bearer out of process arguments and output', async () => {
  const result = await runCli(PREPARE_ARGS, {
    stdinJson: PRIVATE_PREPARE_REQUEST,
    terminal: noControllingTerminal(),
  });
  expect(processArgvCanaries(result)).not.toContain(PRIVATE_TASK_TEXT);
  expect(JSON.stringify(result.json)).not.toContain(api.lastConfirmationToken);
  expect(await runCli(['confirm-task', '--confirmation-stdin']))
    .toMatchObject({ exitCode: 2, json: { code: 'NON_INTERACTIVE_PAID_CONFIRM_FORBIDDEN' } });
});

it('refuses the old broad consent flags as confirmation', async () => {
  const result = await runCli([...BASE_ARGS, '--consent-memory-egress', '--consent-cognition-spend']);
  expect(result.json.outcome).toBe('confirmation_required');
});
```

- [ ] **Step 2: 运行 CLI test 并确认当前命令会进入同步 Provider path**

Run: `corepack pnpm exec vitest run tests/minds-task-cli.test.ts`

Expected: FAIL；当前 output/exit code 或 provider call 与新合同不符。

- [ ] **Step 3: 实现 token 不离开进程的交互 executor**

```ts
export interface MindsTaskPreparationHttpPreview {
  readonly requestId: RequestId;
  readonly confirmationToken: string;
  readonly confirmationExpiresAt: string;
  readonly prepareRequestSha256: Sha256Digest;
  readonly requestSha256: Sha256Digest;
  readonly payloadSha256: Sha256Digest;
  readonly renderedManifestSha256: Sha256Digest;
  readonly authorityHead: WorkspaceAuthorityHead;
  readonly presentation: CanonicalJsonValue;
}

export interface MindsTaskConfirmationHttpRequest {
  readonly confirmationToken: string;
  readonly requestId: RequestId;
  readonly prepareRequestSha256: Sha256Digest;
  readonly requestSha256: Sha256Digest;
  readonly renderedManifestSha256: Sha256Digest;
  readonly payloadSha256: Sha256Digest;
  readonly authorityHead: WorkspaceAuthorityHead;
}

export interface MindsTaskConfirmationResult {
  readonly taskId: ActionId;
  readonly actionId: ActionId;
  readonly state: 'authorized';
  readonly sendBy: string;
}

export interface ConfirmationTerminal {
  readonly available: boolean;
  showPrivatePreview(preview: CanonicalJsonValue): Promise<void>;
  readLine(prompt: string): Promise<string>;
}

export type MindsTaskCliInput = {
  readonly argv: readonly string[];
  readonly request: MindsTaskPrepareRequest;
  readonly terminal: ConfirmationTerminal;
  readonly api: {
    prepare(request: MindsTaskPrepareRequest): Promise<MindsTaskPreparationHttpPreview>;
    confirm(request: MindsTaskConfirmationHttpRequest): Promise<MindsTaskConfirmationResult>;
  };
};

export const confirmationPhraseForDigest = (digest: Sha256Digest): string =>
  `SEND ${digest.slice(-12)}`;

export const runMindsTaskCli = async (input: MindsTaskCliInput): Promise<CliOutcome> => {
  if (!input.terminal.available) {
    return {
      exitCode: 3,
      body: {
        outcome: 'confirmation_required',
        code: 'CONFIRMATION_REQUIRES_TTY',
      },
    };
  }
  const preview = await input.api.prepare(input.request);
  await input.terminal.showPrivatePreview(publicPreviewWithoutBearer(preview));
  const expectedPhrase = confirmationPhraseForDigest(preview.renderedManifestSha256);
  const typed = await input.terminal.readLine(
    `Type ${expectedPhrase} exactly to authorize the displayed task: `,
  );
  if (typed !== expectedPhrase) {
    return { exitCode: 3, body: { outcome: 'confirmation_required', code: 'CONFIRMATION_MISMATCH' } };
  }
  return {
    exitCode: 0,
    body: await input.api.confirm(confirmationRequestFromInMemoryPreview(preview)),
  };
};
```

`MindsTaskPreparationHttpPreview` 还必须带 `requestId`。CLI 对私人 request 使用大小上限 1,048,576 bytes、恰好一个 strict JSON object、EOF 后才 Prepare 的 stdin parser；随后单独打开 `/dev/tty` 作为控制终端，避免把确认短语混进已经 EOF 的 request stream。TTY 可用性在 API Prepare 前检查；无 TTY 时不生成 challenge，也不把私人 preview 放进 stdout／JSON。禁止 `--confirmation-token`、`--question`、`--brief`、`--text`、`--message` 和 `confirm-task` 等付费私人／bearer flags 或子命令。`publicPreviewWithoutBearer()` 只交给控制终端 renderer，并必须在任何 serialization 前删除 token；token 只在同一函数栈内用于一次 Confirm。短码只是完整 digest 的末 12 位，不是 bearer；Confirm body 仍从内存 preview 发送完整 digest/token。challenge 过期、TTY 不可用、EOF、Ctrl-C 或短码不符都不落 Action。

第一版有意不支持 headless／管道式付费 Confirm，因为把 API 返回的完整 confirmation packet 原样喂回第二个命令只证明字节绑定，不能证明发生了第二个操作者动作。需要自动化付费任务时必须另立用户决策和服务主体权限模型，不能复活宽泛 consent flag。CLI 无法保证 JavaScript heap、OS swap、终端滚屏或录屏即时清除，必须在限制中公开。

- [ ] **Step 4: 迁移所有 paid subcommands**

`capture-once`、`recall-once`、paid `continue-work`、conflict explanation、Trust Lens explanation、operator followup、commitment draft、displacement probe 都用 `--request-stdin` 读取各自 strict request，显示完整 preview/hash 后从 `/dev/tty` 读取 `SEND <末12位>`，并在同一进程调用 Confirm。非 TTY 执行稳定返回 `CONFIRMATION_REQUIRES_TTY`，不能通过 pipe、环境变量、flag 或第二个 CLI 子命令确认。旧私人 flags 返回稳定迁移错误和不含原值的示例；`--stub continue-work` 可保留其本地输入方式，因为它不出站、不生成付费 task。CLI 为 mutation 设置与目标 URL 完全匹配的 `Origin` 和 `application/json`，不伪造浏览器 cookie。

- [ ] **Step 5: 明确 API Runner 要求与 send window**

CLI 成功输出：`taskId`、`state: authorized`、`sendBy`、`next: open Continuum Task Inbox`；若 API 未运行或 challenge 因重启失效，CLI 不自行打开 Store/Broker、不发送、不后台伪装运行，只要求启动 Continuum 后重新 Prepare。文案说明超过 sendBy 会保持未发送并需要重新准备。

- [ ] **Step 6: 运行 root CLI tests 与 controller tests**

Run: `corepack pnpm exec vitest run tests/live-minds-args.test.ts tests/minds-task-cli.test.ts && corepack pnpm --filter @continuum/controller test`

Expected: PASS；所有 paid CLI fixtures provider message count = 0；argv、JSON output、error 和 log canary scan 找不到私人正文或 bearer token；stdin 超限、多个 JSON、trailing bytes、无 TTY、TTY 短码不符、EOF／interrupt 和过期 challenge 都零 Confirm；无 TTY 时 Prepare request count=0。

- [ ] **Step 7: 提交 CLI 两阶段流程**

```bash
git add scripts/lib/minds-task-cli.ts scripts/live-minds.ts scripts/README.md tests/minds-task-cli.test.ts
git commit -m "feat: require exact second consent for Minds tasks"
```

### Task 5: 关闭旧同步付费旁路

**Files:**
- Modify: `apps/api/src/server.ts:1680-1800`
- Modify: `apps/api/test/trust-lens-api.test.ts`
- Modify: `apps/api/test/minds-task-api.test.ts`
- Modify: `packages/minds-adapter/src/adapter.ts`
- Modify: `packages/minds-adapter/src/types.ts`
- Modify: `packages/minds-adapter/src/index.ts`
- Modify: `packages/minds-adapter/test/minds-adapter.test.ts`
- Modify: `packages/controller/src/personal-trust-lens.ts`
- Modify: `packages/controller/src/audited-operator-message.ts`
- Modify: `packages/controller/src/index.ts`
- Modify: `packages/controller/test/personal-trust-lens.test.ts`
- Modify: `packages/controller/test/audited-operator-message.test.ts`
- Modify: `scripts/live-minds.ts`
- Create: `tests/minds-send-owner.test.ts`

**Interfaces:**
- Consumes: 新 task API/coordinator。
- Produces: 所有 paid invocation 只有一个 durable task entry；旧 routes/flags 无发送能力；生产 TypeScript 中唯一 `sendMessage()` 调用点是 `MindsTaskRunner`。

- [ ] **Step 1: 写 bypass refusal 失败测试**

```ts
it('does not let the legacy Trust Lens execute route call the provider', async () => {
  const response = await postJson('/api/workspaces/W/trust-lens/explain', LEGACY_BODY);
  expect(response.status).toBe(410);
  expect(response.body).toMatchObject({
    error: 'paid_path_moved',
    preparePath: '/api/workspaces/W/minds-tasks/prepare',
  });
  expect(provider.messageSendCount).toBe(0);
});

it('keeps exactly one production message-send owner', () => {
  expect(findProductionCallSites('sendMessage')).toEqual([
    'packages/controller/src/minds-task-runner.ts',
  ]);
  expect(findProductionCallSites('waitForReply')).toEqual([]);
});
```

- [ ] **Step 2: 运行 Trust Lens API test 并确认当前 route 会直接等待 provider**

Run: `corepack pnpm exec vitest run --config apps/api/vitest.config.ts apps/api/test/trust-lens-api.test.ts apps/api/test/minds-task-api.test.ts`

Expected: FAIL；legacy route 不是 410 或 provider count 不为 0。

- [ ] **Step 3: 使旧 route 明确终止并给出新入口**

保留 public Bazaar search/inspect 和 deterministic Trust Lens prepare 数据获取；`/trust-lens/explain` 不再持有 `trustLensSpendInFlight`、in-memory confirmation token 或 provider call，统一返回 410 JSON。删除未再使用的 live provider confirmation window；生产 authenticated client factory 只能在 Runner 内构造 Broker client，不能有 Direct authenticated 或 HTTP 直达路径。Direct client 只允许测试注入，public Bazaar 无凭据读取不受此限制。

- [ ] **Step 4: 用静态调用图测试锁定唯一 send owner**

使用 TypeScript AST（不用简单字符串匹配）新增调用图测试：接口声明和 transport 方法定义不算 call site，生产源码中 `sendMessage()` 只允许 `packages/controller/src/minds-task-runner.ts`，`waitForReply()` 不允许任何 call site；`apps/web`、`scripts/live-minds.ts`、legacy controllers/API routes 更不得直达 send/wait。

将 `VerifiableMindsAdapter` 的旧“构建 prompt → send → wait → 返回结果”生产执行面拆除：可复用的 envelope builder、output schemas、recovery selector 和纯 validation helpers 保留并导出；发送、等待、直接 audit sink 协调不再从 adapter 导出。已有调用者先迁移到 Prepare/Runner/finalizer，再删除执行类。若为过渡保留旧符号，它只能是一个不持有 client、在任何外部读写前立即抛出 `PAID_PATH_MOVED_TO_TASK_API` 的 fail-closed shim，并由测试证明 Broker/HTTP call count 全为 0。

把 `audited-operator-message.ts` 改成只构建 `followup.operator_message` Prepare request 的纯 helper，移除其 client/send/wait/audit 写入；旧导出名称同样改为上述 fail-closed shim，并在下一主版本删除的决定另写 ADR，不能留下可调用的第二发送器。

- [ ] **Step 5: 运行 API、controller、adapter 与 root tests**

Run: `corepack pnpm --filter @continuum/minds-adapter test && corepack pnpm --filter @continuum/controller test && corepack pnpm --filter @continuum/api test && corepack pnpm exec vitest run tests/minds-task-cli.test.ts tests/minds-send-owner.test.ts`

Expected: PASS；旧 route 与 CLI 均 message send count 0，新 Runner single-send tests 保持通过。

- [ ] **Step 6: 提交旁路关闭**

```bash
git add apps/api/src/server.ts apps/api/test/trust-lens-api.test.ts apps/api/test/minds-task-api.test.ts packages/minds-adapter/src/adapter.ts packages/minds-adapter/src/types.ts packages/minds-adapter/src/index.ts packages/minds-adapter/test/minds-adapter.test.ts packages/controller/src/personal-trust-lens.ts packages/controller/src/audited-operator-message.ts packages/controller/src/index.ts packages/controller/test/personal-trust-lens.test.ts packages/controller/test/audited-operator-message.test.ts scripts/live-minds.ts tests/minds-task-cli.test.ts tests/minds-send-owner.test.ts
git commit -m "refactor: route all paid Minds work through Actions"
```

### Task 6: Consent/API/CLI 文档与 Gate C

**Files:**
- Modify: `apps/api/README.md`
- Modify: `scripts/README.md`
- Modify: `docs/MINDS_PROTOCOL.md`
- Modify: `docs/LIMITATIONS.md`
- Modify: `docs/ARCHITECTURE.md`
- Modify: `PROJECT_STRUCTURE.md`
- Modify: `FILE_REGISTRY.md`（generator）
- Modify: `docs/project-map/file-registry.json`（generator）

**Interfaces:**
- Consumes: Tasks 1–5 的实际 API/CLI contracts。
- Produces: exact-scope 与 two-pass 使用说明；旧命令迁移说明；不声称 live verified。

- [ ] **Step 1: 写清用户流程和不可撤销边界**

文档必须给出不含私人 literal 的可复制命令（命令启动后从 stdin 粘贴 strict JSON），并在调用 Prepare 前说明适用 variant 可能读取公开 Bazaar 候选资料但不会把任务／记忆正文放进该 GET。CLI 随后从 `/dev/tty` 显示完整 manifest 与完整 presentation hash，要求操作者输入 `SEND <hash 末12位>`；短时 bearer 始终不打印，API Confirm 仍重验完整 hash/head。非交互运行在 Prepare 前返回 `CONFIRMATION_REQUIRES_TTY`，不输出私人 preview；不得提供可把输出直接 pipe 回输入的 `confirm-task`。测试把文档 argv 送回真实 parser，并验证完整 hash/head 绑定、错误短码／EOF／interrupt／无 TTY 都零 Action。文档同时写明：Prepare 零发送、Confirm 只入队、取消只保证 STARTED 前零 task-body POST、pause 不取消 Provider、API 退出暂停恢复。

- [ ] **Step 2: 更新限制与能力状态**

明确：旧同步 paid paths 已关闭；local fake-provider flow 可测；真实 Provider reply reliability、per-call cost/refund、SLA 均未验证；private/live launch 仍 HARD NO-GO。

- [ ] **Step 3: 生成 registries 并运行 Gate C**

Run: `corepack pnpm docs:file-registry && corepack pnpm status:generate && corepack pnpm docs:file-registry:check && corepack pnpm docs:capabilities:check && corepack pnpm verify:structure && corepack pnpm verify:boundary && corepack pnpm --filter @continuum/api test && corepack pnpm --filter @continuum/controller test && corepack pnpm exec vitest run tests/live-minds-args.test.ts tests/minds-task-cli.test.ts && git diff --check`

Expected: 所有命令 exit 0；文档与 API paths／CLI flags 一致；真实 network count 0。

- [ ] **Step 4: 提交文档与生成投影**

```bash
git add apps/api/README.md scripts/README.md docs/MINDS_PROTOCOL.md docs/LIMITATIONS.md docs/ARCHITECTURE.md docs/STATUS.md PROJECT_STRUCTURE.md FILE_REGISTRY.md docs/project-map/file-registry.json
git commit -m "docs: explain exact Minds task consent"
```

- [ ] **Step 5: 记录 Consent/API/CLI 检查点**

列出每个 paid entry 的新 task variant、Prepare/Confirm paths、remediation parser test、旧旁路拒绝证据、Provider send count 0 和下一步 `Inbox/Web/Rollout Task 1`。任何可绕过确认的 path 使状态为 `VALIDATION_INCOMPLETE`。
