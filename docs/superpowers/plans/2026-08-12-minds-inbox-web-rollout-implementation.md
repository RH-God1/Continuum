# Minds Task Inbox, Web, and Local Rollout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 durable Minds tasks 变成用户能理解、关闭页面后仍能找回、可取消／暂停／继续、执行身份与费用表述诚实的 Task Inbox，并用隔离启动—重启 smoke 证明本地运行闭环。

**Architecture:** API 从 Action/Audit/result/control/notification journals 构建稳定 `MindsTaskSummary`，以稳定 keyset cursor 和 query-bound revision/ETag 支持有界分页、前台 5 秒、后台 30 秒和 focus refresh。单文件 Web 新增任务入口与 Inbox，但不保存 private payload 或建立浏览器任务权威；技术 ID 放折叠详情。Stub Continue Work 保留为 `simulation` 的延续实验室，paid Continue Work 与其余 variants 统一走 Prepare/Confirm；通知先持久化 outbox，再由显式用户手势启用浏览器本地通知。

**Tech Stack:** Node loopback API、TypeScript/Zod、HTML/CSS/vanilla JS、Vitest、fake timers、disposable SQLite/Anchor、root operational smoke。

## Global Constraints

- Consent/API/CLI Gate C 必须已通过；旧 paid sync path 保持 410/无发送。
- Inbox 只投影 authority，不保存任务状态到 localStorage；浏览器关闭不能影响 API Runner。
- 列表默认 `open_or_unread`、每分区 50 条、最大 100 条；Action task 以 Preparation `(createdAt, actionId)`、legacy v1 以 `(occurredAt, interactionId)` 分别做 keyset cursor。不得读取全部 append-only 历史后在内存截断。cursor 是包含 Workspace／view／limit 的自描述导航令牌，不是授权、完整性证明或新权威；每次 SQL 仍独立强制当前 Workspace。
- UI 不显示百分比、进度条、ETA、Provider SLA、逐笔 Cognition、退款承诺或“已取消 Provider”。
- 状态文案只使用：等待发送、等待发送前检查、Minds 可能正在处理、尚未确认结果、正在恢复、本机检查已暂停、自动检查已暂停、已完成、未完成、已取消且未发送、未发送：需要重新准备、未发送：确认已过期。waiting／blocked／expired 都是 `authorized` Action 上的 dispatch 投影，不是 cancelled 终态；“本机检查已暂停”来自用户 pause，“自动检查已暂停”来自 unknown + `recovery_window_exhausted`，二者都不是 Provider 失败。
- 取消只在 authorized 时承诺 task-body POST=0；幂等 ensureConversation 可能已创建空会话，技术详情必须披露。
- pause 只停止本机 GET；24 小时 horizon 后自动停止；普通 resume 只在 horizon 内恢复 timer，exhausted 后的“再检查一次”调用独立 check-once endpoint 并只开放一个 bounded GET cycle；归档／已读不改变 Action state 或 effect key。
- polling 固定前台 5,000 ms、后台 30,000 ms、focus immediate；不使用 SSE/EventSource/WebSocket。
- notification 只含 generic title + taskId；不得包含问题、brief、memory、reply、Key、alias 或 payload digest。
- `executionMode` 由服务端返回；Stub=`simulation`，paid=`minds_paid`，不存在的本地能力不得冒充 `continuum_local`。
- UI 要通过键盘、焦点、aria-live、窄屏和 reduced-motion 检查。
- smoke 只使用 fake Provider 与 disposable DB/Anchor；live calls、安装、部署和 live migration 为零。

---

### Task 1: 冻结 Task Summary、Revision 与 ETag API

**Files:**
- Create: `apps/api/src/minds-task-summary.ts`
- Create: `apps/api/test/minds-task-summary.test.ts`
- Modify: `packages/contracts/src/minds-task.ts`
- Modify: `packages/contracts/test/schema-boundaries.test.ts`
- Modify: `packages/storage-sqlite/src/store.ts`
- Modify: `apps/api/src/minds-task-routes.ts`
- Modify: `apps/api/test/minds-task-api.test.ts`

**Interfaces:**
- Consumes: Store `listMindsTaskProjections()` 与 task results。
- Produces: strict `MindsTaskSummarySchema`、deterministic digest `revision`、weak ETag、304 response。

- [ ] **Step 1: 写普通用户摘要、无虚假字段和 ETag 失败测试**

```ts
it('returns a bounded task summary with no invented progress or price', async () => {
  const response = await getJson(TASKS_PATH);
  expect(response.body.tasks[0]).toEqual(expect.objectContaining({
    taskId: ACTION_ID,
    actionId: ACTION_ID,
    executionMode: 'minds_paid',
    state: 'completion_unknown',
    userMessage: 'Continuum 暂时还没有确认结果',
    canCancel: false,
    canPause: true,
    canResume: false,
    canCheckOnce: false,
  }));
  expect(response.body.tasks[0]).not.toHaveProperty('percent');
  expect(response.body.tasks[0]).not.toHaveProperty('eta');
  expect(response.body.tasks[0]).not.toHaveProperty('perCallCost');
  expect(response.body.tasks[0]).not.toHaveProperty('refund');
});

it('returns 304 for an unchanged task revision', async () => {
  const first = await getJson(TASKS_PATH);
  const second = await getJson(TASKS_PATH, { 'if-none-match': first.headers.etag });
  expect(second.status).toBe(304);
  expect(second.rawBody).toBe('');
});

it('does not change this Workspace ETag for another Workspace write', async () => {
  const first = await getJson(TASKS_PATH);
  seedTaskInAnotherWorkspace();
  const second = await getJson(TASKS_PATH, { 'if-none-match': first.headers.etag });
  expect(second.status).toBe(304);
});

it('does not describe an expired send window as a user cancellation', async () => {
  seedAuthorizedTaskWithControl({ kind: 'dispatch_expired' });
  const response = await getJson(TASKS_PATH);
  expect(response.body.tasks[0]).toMatchObject({
    state: 'authorized',
    dispatchEligibility: 'expired',
    terminalReasonCode: 'none',
    userMessage: '未发送：确认已过期',
    canCancel: true,
    canReprepare: true,
  });
});

it.each([
  ['preflight_waiting', 'waiting', '等待发送前检查', 'BALANCE_BELOW_FLOOR'],
  ['dispatch_blocked', 'blocked', '未发送：需要重新准备', 'MIND_BINDING_MISMATCH'],
] as const)('projects %s without pretending it was sent', async (
  controlKind,
  dispatchEligibility,
  userMessage,
  attentionCode,
) => {
  seedAuthorizedTaskWithControl({ kind: controlKind, reasonCode: attentionCode });
  const response = await getJson(TASKS_PATH);
  expect(response.body.tasks[0]).toMatchObject({
    state: 'authorized',
    dispatchEligibility,
    userMessage,
    attentionCode,
    startedAt: null,
    canCancel: true,
  });
});

it.each([
  ['paused', '本机检查已暂停', true, false],
  ['exhausted', '自动检查已暂停', false, true],
] as const)('keeps %s recovery controls semantically distinct', async (
  recoveryAutomation,
  userMessage,
  canResume,
  canCheckOnce,
) => {
  seedUnknownTask({ recoveryAutomation });
  const response = await getJson(TASKS_PATH);
  expect(response.body.tasks[0]).toMatchObject({
    state: 'completion_unknown',
    recoveryAutomation,
    userMessage,
    canResume,
    canCheckOnce,
  });
});

it('keeps legacy v1 interactions out of the Action-backed task array', async () => {
  seedLegacyV1Audit();
  const response = await getJson(TASKS_PATH);
  expect(response.body.tasks).toHaveLength(0);
  expect(response.body.legacy).toEqual([
    expect.objectContaining({
      protocol: 'continuum.legacy-minds-interaction-summary.v1',
      recoveryMode: 'legacy_get_only',
    }),
  ]);
});
```

- [ ] **Step 2: 运行 API summary tests 并确认 schema/304 不存在**

Run: `corepack pnpm exec vitest run --config apps/api/vitest.config.ts apps/api/test/minds-task-summary.test.ts apps/api/test/minds-task-api.test.ts`

Expected: FAIL，summary schema/ETag 未实现。

- [ ] **Step 3: 定义 strict summary contract**

```ts
export const MindsTaskTechnicalDetailSchema = z.object({
  preparationId: MindsTaskPreparationIdSchema,
  interactionId: InteractionIdSchema.nullable(),
  transportTask: MindsTransportTaskSchema,
  alias: MindsAliasSchema,
  prepareRequestSha256: Sha256DigestSchema,
  requestSha256: Sha256DigestSchema,
  payloadSha256: Sha256DigestSchema,
  renderedManifestSha256: Sha256DigestSchema,
  auditProtocol: z.enum(['none', 'continuum.minds-audit.v2']),
  auditPhase: MindsAuditPhaseSchema.nullable(),
  authorityHead: WorkspaceAuthorityHeadSchema,
}).strict();

export const MindsTaskSummarySchema = z.object({
  protocol: z.literal('continuum.minds-task-summary.v1'),
  taskId: ActionIdSchema,
  actionId: ActionIdSchema,
  requestId: RequestIdSchema,
  taskVariant: MindsTaskVariantSchema,
  executionMode: MindsExecutionModeSchema,
  state: ActionStateSchema,
  dispatchEligibility: z.enum(['eligible', 'waiting', 'expired', 'blocked', 'not_applicable']),
  recoveryAutomation: z.enum(['not_started', 'running', 'paused', 'exhausted', 'terminal']),
  userMessage: BoundedTextSchema,
  attentionCode: z.enum([
    'NONE',
    'ATTENTION_DUE',
    'SEND_WINDOW_EXPIRED',
    'CIRCUIT_OPEN',
    'AMBIGUOUS_REPLY',
    'HISTORY_SNAPSHOT_UNUSABLE',
    'HISTORY_ORDER_UNPROVEN',
    'HISTORY_SCAN_LIMITED',
    'NONCE_PREEXISTED',
    'RECOVERY_PRINCIPAL_MISMATCH',
    'RECOVERY_WINDOW_EXHAUSTED',
    'PREFLIGHT_UNAVAILABLE',
    'BALANCE_BELOW_FLOOR',
    'MIND_BINDING_MISMATCH',
  ]),
  terminalReasonCode: z.enum(['none', 'user_cancelled', 'provider_reply_invalid', 'authority_drift']),
  createdAt: CanonicalTimestampSchema,
  startedAt: CanonicalTimestampSchema.nullable(),
  settledAt: CanonicalTimestampSchema.nullable(),
  canCancel: z.boolean(),
  canPause: z.boolean(),
  canResume: z.boolean(),
  canCheckOnce: z.boolean(),
  canReprepare: z.boolean(),
  unread: z.boolean(),
  resultRef: z.object({ kind: z.string().min(1).max(64), id: z.string().min(1).max(128) }).strict().nullable(),
  costObservation: MindsCostObservationSchema.nullable(),
  technical: MindsTaskTechnicalDetailSchema,
}).strict().superRefine((value, context) => {
  if (value.taskId !== value.actionId) context.addIssue({ code: 'custom', message: 'taskId must equal actionId' });
});

export const LegacyMindsInteractionSummarySchema = z.object({
  protocol: z.literal('continuum.legacy-minds-interaction-summary.v1'),
  interactionId: InteractionIdSchema,
  transportTask: MindsTransportTaskSchema,
  phase: MindsAuditPhaseSchema,
  occurredAt: CanonicalTimestampSchema,
  recoveryMode: z.literal('legacy_get_only'),
  userMessage: BoundedTextSchema,
}).strict();

export const MindsTaskListSchema = z.object({
  protocol: z.literal('continuum.minds-task-list.v1'),
  revision: Sha256DigestSchema,
  view: z.enum(['open_or_unread', 'all']),
  tasks: z.array(MindsTaskSummarySchema),
  legacy: z.array(LegacyMindsInteractionSummarySchema),
  nextTaskCursor: z.string().min(1).max(512).nullable(),
  nextLegacyCursor: z.string().min(1).max(512).nullable(),
}).strict();
```

schema 明确不包含 percent、ETA、SLA、perCallCost、refundStatus。query schema 只接受 `view=open_or_unread|all`、`limit=1..100`、可选 `taskCursor` 和 `legacyCursor`；默认 50。两个 cursor 都是 base64url canonical tuple，解码后必须严格匹配当前 Workspace／view／limit 与各自边界字段；格式错误、超长、嵌入另一 Workspace 或换 filter 使用返回稳定 400 且不泄露 identity。第一版不引入 cursor 签名密钥，因此不得声称它“不可伪造”：同一 Workspace/view/limit 内人为改写合法形状的边界最多改变调用者自己的翻页位置，绝不能绕过 SQL 的 `workspace_id = ?`、状态过滤或行数上限。测试分别覆盖 task/legacy 的 0／50／51／100／101、相同时间戳 ID tie-break、分页期间插入新记录、任意合法形状边界仍不跨 Workspace，以及长期 append-only 历史不会被一次性 materialize。

- [ ] **Step 4: 用 Workspace authority tails 生成确定性 revision 与 ETag**

revision 使用影响当前 Workspace Inbox 的每一张 journal 各自 `MAX(sequence) WHERE workspace_id = ?` 组成定长 canonical vector 后 hash，不使用 wall clock，也不把多表 tail 压成一个 `MAX`。另一个 Workspace 的写入不得改变当前 Workspace 的 revision／ETag，否则既造成无意义重绘，也形成跨 Workspace 活动时序侧信道：

```ts
const etag = `W/"${sha256CanonicalJson({
  workspaceId,
  view,
  limit,
  taskCursorDigest: taskCursor === null ? null : sha256Utf8(taskCursor),
  legacyCursorDigest: legacyCursor === null ? null : sha256Utf8(legacyCursor),
  revisionVector,
})}"`;
```

response 的 `revision` 就是同一 digest；它只用于同一个 query page 的等值比较，不伪装成可跨 journal 排序的全局整数。不同 Workspace／view／limit／task cursor／legacy cursor 不能共享 ETag。测试必须证明当前 Workspace 相关 journal 任一分量增长都会改变 ETag，而其他 Workspace 的任意写入不会改变它。

请求 `If-None-Match === etag` 时 writeHead(304) 后 `end()`，不发送 JSON body；不同 Workspace 不能共享 ETag。

- [ ] **Step 5: 运行 contracts/storage/API tests**

Run: `corepack pnpm --filter @continuum/contracts test && corepack pnpm --filter @continuum/storage-sqlite test && corepack pnpm --filter @continuum/api test`

Expected: PASS；summary states 与 Action projection 一致，legacy items 单独数组，304 零 body。

- [ ] **Step 6: 提交 summary API**

```bash
git add packages/contracts/src/minds-task.ts packages/contracts/test/schema-boundaries.test.ts packages/storage-sqlite/src/store.ts apps/api/src/minds-task-summary.ts apps/api/src/minds-task-routes.ts apps/api/test/minds-task-summary.test.ts apps/api/test/minds-task-api.test.ts
git commit -m "feat: publish honest Minds task summaries"
```

### Task 2: 构建 Task Inbox 与有界轮询

**Files:**
- Modify: `apps/web/index.html`
- Modify: `tests/web-accessibility.test.ts`
- Create: `tests/web-minds-inbox.test.ts`
- Modify: `apps/web/README.md`

**Interfaces:**
- Consumes: `GET .../minds-tasks` summary/ETag 与 control endpoints。
- Produces: Inbox cards、filter/unread、有界“加载更多”、details、cancel/pause/resume/check-once actions、5s/30s/focus polling。

- [ ] **Step 1: 写 DOM、文案、无 SSE 和 polling 常量失败测试**

```ts
it('contains an accessible task inbox without invented progress', () => {
  expect(html).toContain('id="minds-task-inbox"');
  expect(html).toContain('aria-live="polite"');
  expect(html).toContain('const TASK_POLL_FOREGROUND_MS = 5000');
  expect(html).toContain('const TASK_POLL_BACKGROUND_MS = 30000');
  expect(html).not.toMatch(/EventSource|WebSocket|预计完成|% 完成|退款成功/u);
});
```

- [ ] **Step 2: 运行 Web tests 并确认 Inbox DOM 缺失**

Run: `corepack pnpm exec vitest run tests/web-minds-inbox.test.ts tests/web-accessibility.test.ts`

Expected: FAIL，找不到 `minds-task-inbox`。

- [ ] **Step 3: 添加 Inbox 结构与状态语言**

```html
<section class="panel task-inbox" aria-labelledby="minds-task-inbox-title">
  <div class="panel-head">
    <div>
      <p class="eyebrow">后台任务</p>
      <h2 id="minds-task-inbox-title">Task Inbox</h2>
    </div>
    <button id="task-refresh" type="button">立即刷新</button>
  </div>
  <p id="task-inbox-status" class="sr-status" aria-live="polite"></p>
  <div id="minds-task-inbox" role="list"></div>
</section>
```

每张卡主区域只显示任务名、userMessage、创建／完成时间、executionMode badge、允许操作；`<details>` 才显示 taskId、requestId、interactionId、payload digest、Action/Audit phase 和 cost observation 边界。

默认页只请求 `view=open_or_unread&limit=50`；历史切换使用 `view=all`。Task 与 legacy 各自的 next cursor 非空才显示对应“加载更多”，后续页分别在内存中按 actionId／interactionId 去重并追加；cursor 不写 localStorage。定时 polling 只刷新当前 view 的两个第一页，若 revision 改变则合并第一页并保留已加载旧页；任何已加载的非终态卡必须按身份用新摘要替换。切换 Workspace／view 时清空两个 cursor、已加载页、ETag 和 DOM。服务端 `open_or_unread` 保证非终态／unread task 以及仍为 unknown/reconciling 的 legacy 交互不会被最近已读终态挤出首批过滤集合；超过 50 时可分页，超过 100 单页仍不丢失。

- [ ] **Step 4: 实现 visibility-aware ETag polling**

```js
const TASK_POLL_FOREGROUND_MS = 5000;
const TASK_POLL_BACKGROUND_MS = 30000;
let taskEtag = null;
let taskPollTimer = null;
let taskPollAbort = null;
let taskPollInFlight = false;
let taskWorkspaceEpoch = 0;

async function refreshMindsTasks() {
  if (taskPollInFlight) return;
  const epoch = taskWorkspaceEpoch;
  const workspaceId = currentWorkspaceId;
  taskPollInFlight = true;
  taskPollAbort = new AbortController();
  const response = await fetch(wsPath('/minds-tasks?view=open_or_unread&limit=50'), {
    headers: taskEtag ? { 'If-None-Match': taskEtag } : {},
    signal: taskPollAbort.signal,
  });
  if (epoch !== taskWorkspaceEpoch || workspaceId !== currentWorkspaceId) return;
  if (response.status === 304) return;
  if (!response.ok) throw new Error(`Task Inbox refresh failed (${response.status})`);
  taskEtag = response.headers.get('etag');
  const page = await response.json();
  mergeAndRenderMindsTasks(page.tasks ?? [], page.legacy ?? []);
}

function scheduleTaskPoll() {
  clearTimeout(taskPollTimer);
  taskPollTimer = setTimeout(runTaskPoll,
    document.hidden ? TASK_POLL_BACKGROUND_MS : TASK_POLL_FOREGROUND_MS);
}
```

真实实现用 `try/finally` 复位 `taskPollInFlight` 并在 finally 安排下一轮；`visibilitychange` 只重排 timer；`focus` 在无 in-flight 时立即 refresh。Workspace 切换或 unload 必须先递增 epoch、abort 旧 fetch、清空 ETag/timer，再启动新 Workspace 请求；旧响应即使晚到也不能渲染。304 不重绘 DOM、不改 aria-live，避免焦点跳动和每 5 秒朗读。测试覆盖慢旧 Workspace 200 在新 Workspace 200 之后返回、focus/interval 同时触发、abort、网络失败后继续有界轮询且同时最多一个 fetch。

- [ ] **Step 5: 实现可用操作与明确边界文案**

cancel 按钮只在 `canCancel`；它展示 Task detail 中的现有 Action cancel presentation，并把对应 digest 发给现有 `/actions/cancel`，不调用新的 Minds cancel route。pause/resume/check-once 分别按 summary flags，每次手势生成一个 request ID，网络结果不明时复用该 ID 查询/重放，不自动生成新 ID。`RECOVERY_WINDOW_EXHAUSTED` 显示“自动检查已暂停”和“再检查一次”；该按钮只能调用 `/check-once` 并授权一个 bounded GET cycle，普通 `/resume` 对 exhausted 稳定拒绝，不能重启 24 小时后台窗口。确认对话写明：“取消只保证任务正文尚未发送；空会话可能已经由幂等准备步骤建立”“暂停只停止本机检查，不能撤回已发送请求”“再检查一次不会再次发送任务”。操作后立即 refresh，不自行修改 card state。

- [ ] **Step 6: 增加 responsive/a11y CSS 与测试**

窄屏 360px 下 card 单列、button target ≥44px、details focus visible、badge 不只靠颜色；`prefers-reduced-motion` 关闭 pulse/transition；新增 tests 检查按钮有可见文本、role=list/listitem、aria-live 不包含技术日志。

- [ ] **Step 7: 运行 Web tests**

Run: `corepack pnpm exec vitest run tests/web-minds-inbox.test.ts tests/web-accessibility.test.ts`

Expected: PASS；HTML 中不存在 EventSource/WebSocket 和虚假进度／费用文案。

- [ ] **Step 8: 提交 Inbox UI**

```bash
git add apps/web/index.html apps/web/README.md tests/web-minds-inbox.test.ts tests/web-accessibility.test.ts
git commit -m "feat: add a durable Minds Task Inbox"
```

### Task 3: 接入八变体入口并修正 Continue Work 身份

**Files:**
- Modify: `apps/web/index.html`
- Modify: `apps/api/src/server.ts`
- Modify: `apps/api/test/api.test.ts`
- Modify: `packages/controller/src/continue-work.ts`
- Modify: `packages/controller/test/continue-work.test.ts`
- Modify: `tests/web-minds-inbox.test.ts`

**Interfaces:**
- Consumes: task Prepare/Confirm API；simulation Continue Work controller。
- Produces: 八变体 task composer；simulation lab；一致 executionMode。

- [ ] **Step 1: 写 Stub identity 与 paid entry 失败测试**

```ts
it('labels the Stub continuation as simulation everywhere', async () => {
  const result = await postContinueWorkStub();
  expect(result.body.executionMode).toBe('simulation');
  expect(result.body.note).toMatch(/实验室|模拟/u);
  expect(result.body).not.toMatchObject({ executionMode: 'continuum_local' });
});

it.each(TASK_VARIANTS)('provides prepare and confirm UI for %s', (variant) => {
  expect(html).toContain(`data-task-variant="${variant}"`);
});

it('disables only Minds task composers when schema migration is required', async () => {
  const page = await openWebAgainstSchema13Api();
  expect(page.existingMemoryWorkbench.enabled).toBe(true);
  expect(page.mindsTaskComposer.enabled).toBe(false);
  expect(page.mindsTaskComposer.statusText).toMatch(/需要由所有者迁移/u);
  expect(page.api.migrationRequests).toBe(0);
});

it('shows exact outbound text only in the transient confirmation sheet', async () => {
  const page = await openPreparedTask(PRIVATE_TASK_FIXTURE);
  expect(page.confirmationSheet.textContent).toContain(PRIVATE_TASK_FIXTURE.question);
  expect(page.confirmationSheet.textContent).toContain(PRIVATE_TASK_FIXTURE.memoryText);
  expect(page.storage.localStorageWrites).toBe(0);
  expect(page.storage.indexedDbWrites).toBe(0);
  expect(page.storage.cacheApiWrites).toBe(0);
  await page.closeConfirmationSheet();
  expect(page.document.body.textContent).not.toContain(PRIVATE_TASK_FIXTURE.memoryText);
});

it('renders task and preview text as text, never executable markup', async () => {
  const canary = '<img src=x onerror="globalThis.__xss = true"><script>globalThis.__xss = true</script>';
  const page = await openPreparedTask({ ...PRIVATE_TASK_FIXTURE, question: canary });
  expect(page.confirmationSheet.textContent).toContain(canary);
  expect(page.confirmationSheet.querySelector('img')).toBeNull();
  expect(page.confirmationSheet.querySelector('script')).toBeNull();
  expect(page.window.__xss).toBeUndefined();
  expect(page.renderAudit.privateFieldsWrittenViaTextContent).toBe(true);
});

it.each(['challenge-expired', 'workspace-changed', 'page-hidden-and-navigated'])
  ('clears private confirmation DOM on %s', async (event) => {
    const page = await openPreparedTask(PRIVATE_TASK_FIXTURE);
    await page.trigger(event);
    expect(page.document.body.textContent).not.toContain(PRIVATE_TASK_FIXTURE.question);
    expect(page.document.body.textContent).not.toContain(PRIVATE_TASK_FIXTURE.memoryText);
  });
```

- [ ] **Step 2: 运行 Continue Work/Web tests 并确认身份不一致**

Run: `corepack pnpm exec vitest run --config packages/controller/vitest.config.ts packages/controller/test/continue-work.test.ts && corepack pnpm exec vitest run --config apps/api/vitest.config.ts apps/api/test/api.test.ts && corepack pnpm exec vitest run tests/web-minds-inbox.test.ts`

Expected: FAIL，API 缺 executionMode 或 Web 缺 task variants。

- [ ] **Step 3: 把现有 Stub 固定为 simulation lab**

`ContinueWorkResult` 增加 `executionMode: 'simulation'`；API `/continue-work` 返回该字段，principal 显示 `Continuum Stub Simulation`，不称“常驻 Mind”。Web 标题改“延续实验室（模拟）”，说明零 Cognition、不会联系 Minds、结果仍需人工采纳。保留既有 simulation records 和 promote flow，不迁移／删除。

- [ ] **Step 4: 为 paid Continue Work 走 task composer**

主产品的“交给 Minds 延续”选择 `creation.continue_work`，先 POST prepare 展示 manifest，再打开统一 exact confirmation sheet，confirm 后立即转到 Inbox 并高亮 taskId。它不调用 `/continue-work`。完成结果即使复用历史 `simulation_records` 作为“三个可审阅创意提案”的领域容器，卡片仍必须同时标记 `minds_paid`、Provider=`mind` 和“提案未执行／未自动采纳”；不得因为表名或 `simulation: true` 抹掉真实付费来源，也不得把提案误写成已执行工作。

- [ ] **Step 5: 为其余七 variant 建立字段明确的表单**

每个 `data-task-variant` form 只序列化对应 contract 字段；parent memory candidates 使用 unchecked checkboxes；Trust Lens 显示 public candidate evidence；conflict explanation 只能从一个 open conflict 进入；followup/operator action 明确“这里只生成草稿，不发送消息”；probe 显示 `NO_VERIFIED_MEMORY_INJECTED`。用户不能编辑 executionMode/policy/actionId。

若 Prepare/List 返回 `MINDS_TASK_MIGRATION_REQUIRED`，Web 只禁用 Minds task composer/Inbox mutation，显示“需要所有者建立恢复点后迁移”，不提供一键自动迁移；记忆浏览、本地 recall 和既有 Schema 13 功能继续可用。

- [ ] **Step 6: 实现统一 exact confirmation sheet**

sheet 显示服务端 presentation 中将实际外发的完整问题／brief／message 和每条 selected memory 正文，同时显示 bindings、未选父候选、bytes、payload hash、费用未知、sendBy、“确认后任务原文保留在本地 append-only 数据库”和取消边界。所有服务端／用户文本只能经 `textContent`／`createTextNode` 写入，禁止拼接 `innerHTML`；用恶意 HTML/SVG/事件属性 canary 测试。面板明确提示屏幕/截图隐私，但不得用 digest-only 卡片替代知情同意。Confirm body 只回传 request ID + confirmation token + prepare/provider request digests + payload hash + presentation hash + authority head，不重发私人正文；若 409 漂移，关闭执行按钮并要求重新 Prepare，不自动重试。关闭 sheet、challenge 过期、Workspace 切换、页面导航或完成 Confirm 后立即释放 DOM 参考，测试断言不调用 localStorage、IndexedDB 或 Cache API。

- [ ] **Step 7: 运行 controller/API/Web tests**

Run: `corepack pnpm --filter @continuum/controller test && corepack pnpm --filter @continuum/api test && corepack pnpm exec vitest run tests/web-minds-inbox.test.ts tests/web-accessibility.test.ts`

Expected: PASS；Stub 始终 simulation，八 variants 有入口，Web 没有 direct paid endpoint。

- [ ] **Step 8: 提交入口和身份修正**

```bash
git add apps/web/index.html apps/api/src/server.ts apps/api/test/api.test.ts packages/controller/src/continue-work.ts packages/controller/test/continue-work.test.ts tests/web-minds-inbox.test.ts
git commit -m "feat: separate paid tasks from simulation work"
```

### Task 4: 实现耐久未读与隐私安全本地通知

**Files:**
- Modify: `packages/contracts/src/minds-task.ts`
- Modify: `packages/storage-sqlite/src/store.ts`
- Modify: `packages/storage-sqlite/test/minds-task-authority.test.ts`
- Modify: `apps/api/src/minds-task-routes.ts`
- Modify: `apps/api/test/minds-task-api.test.ts`
- Modify: `apps/web/index.html`
- Modify: `tests/web-minds-inbox.test.ts`

**Interfaces:**
- Consumes: terminal/attention notification events。
- Produces: mark-read API、atomic browser-delivery claim、explicit notification enablement、generic browser Notification。浏览器气泡采用 at-most-once-possibly-zero；至少一个页面打开时才可能投递，Inbox unread 始终是可靠退路。

- [ ] **Step 1: 写去重、已读和正文泄漏失败测试**

```ts
it('enqueues one generic notification for a terminal task', () => {
  finalizeTwice(store, SUCCESS_BUNDLE);
  const rows = store.listPendingMindsTaskNotifications(WORKSPACE_ID);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ actionId: ACTION_ID, eventKind: 'terminal_enqueued' });
  expect(JSON.stringify(rows[0])).not.toContain(PRIVATE_QUESTION);
  expect(JSON.stringify(rows[0])).not.toContain(PRIVATE_MEMORY_TEXT);
});

it('lets only one of two browser tabs claim a notification', async () => {
  const [left, right] = await Promise.all([
    claimAndDisplayNotification(ENQUEUE_ID, TAB_LEFT),
    claimAndDisplayNotification(ENQUEUE_ID, TAB_RIGHT),
  ]);
  expect([left.disposition, right.disposition].sort())
    .toEqual(['already_claimed', 'claimed']);
  expect(fakeNotifications.constructCount).toBe(1);
});

it('keeps Inbox unread when the browser crashes after claim', async () => {
  await claimNotification(ENQUEUE_ID);
  simulateTabCrashBeforeNotificationConstruction();
  expect(await claimNotification(ENQUEUE_ID)).toMatchObject({ disposition: 'already_claimed' });
  expect(store.getMindsTaskProjection(WORKSPACE_ID, ACTION_ID)?.unread).toBe(true);
});
```

- [ ] **Step 2: 运行 storage/API/Web tests 并确认 read/delivery contract 缺失**

Run: `corepack pnpm --filter @continuum/storage-sqlite test && corepack pnpm --filter @continuum/api test && corepack pnpm exec vitest run tests/web-minds-inbox.test.ts`

Expected: FAIL，pending/read endpoints 或 notification enable UI 不存在。

- [ ] **Step 3: 锁定 notification idempotency 与 read semantics**

enqueue identity = `actionId + sourceEventId + kind`；terminal 引用结算 Action event ID，attention 引用 singleton control event ID，同一权威事件的重扫返回 already_committed。浏览器在显示前调用 claim endpoint：Store 原子写 `delivery_claimed`（引用 enqueue），只有 `claimed` 响应允许构造 Notification；第二标签页得到 `already_claimed` 且不显示。显示成功后 `delivered` 引用 claim；claim 后崩溃允许“零气泡”，不允许跨重启重复气泡，Inbox unread 仍完整。`POST .../:taskId/read` 查出当前未读 enqueue IDs，并为每条写引用原 enqueue ID 的 append-only `read` event；并发重复请求由 `related_notification_event_id + read + inbox` 唯一约束去重。已读只影响 unread projection，不归档 Action、不释放 effect key、不删除 outbox。

- [ ] **Step 4: 添加显式用户手势启用通知**

```js
async function enableTaskNotifications() {
  if (!('Notification' in window)) {
    toast('此浏览器不支持本地通知，Task Inbox 未读仍会保留');
    return;
  }
  const permission = await Notification.requestPermission();
  NOTIFICATIONS_ENABLED = permission === 'granted';
  toast(NOTIFICATIONS_ENABLED ? '已启用本地任务通知' : '未启用通知，Inbox 未读仍会保留');
}
```

只从用户点击调用；不在 boot 自动请求权限，不存储私人内容。

- [ ] **Step 5: 投递 generic message 并记录 delivered event**

浏览器只构造：

```js
new Notification(
  task.attentionCode === 'ATTENTION_DUE' ? 'Continuum 任务需要关注' : 'Continuum 任务状态已更新',
  { body: `任务 ${task.taskId}`, tag: `continuum-task-${task.taskId}` },
);
```

只有 `Notification.permission === 'granted'` 才请求 claim；成功 claim 后构造，成功构造后 POST delivered observation。权限 denied 时不 claim；claim 后构造失败不标 delivered也不重新 claim，Inbox unread 保持。浏览器 permission 已是 granted 时可在 reload 后启用本地通知，不再自动调用 permission prompt；requestPermission 始终只来自用户点击。

本阶段不注册 Service Worker，不调用 `osascript`／UserNotifications，不安装 LaunchAgent。测试关闭所有 fake tabs 后提交终态，断言 browser construction/claim count = 0、pending outbox 与 unread = 1；重新打开页面后可 claim 一次。UI 按钮旁必须写“浏览器页面打开时通知”，不得写“关闭应用也会通知”或“macOS 常驻通知”。

- [ ] **Step 6: 运行 storage/API/Web 与泄漏扫描 tests**

Run: `corepack pnpm --filter @continuum/storage-sqlite test && corepack pnpm --filter @continuum/api test && corepack pnpm exec vitest run tests/web-minds-inbox.test.ts tests/repository-boundary.test.ts`

Expected: PASS；notification records/JS literals 不含 fixture private text、Key names 或 Authorization header。

- [ ] **Step 7: 提交通知与未读**

```bash
git add packages/contracts/src/minds-task.ts packages/storage-sqlite/src/store.ts packages/storage-sqlite/test/minds-task-authority.test.ts apps/api/src/minds-task-routes.ts apps/api/test/minds-task-api.test.ts apps/web/index.html tests/web-minds-inbox.test.ts
git commit -m "feat: notify users about durable Minds tasks"
```

### Task 5: 隔离运行、崩溃与重启 Smoke

**Files:**
- Create: `scripts/minds-task-operational-smoke.ts`
- Create: `tests/minds-task-operational-smoke.test.ts`
- Modify: `scripts/check.ts`
- Modify: `scripts/README.md`
- Modify: `apps/api/test/minds-task-runtime.test.ts`

**Interfaces:**
- Consumes: built API、fake Broker server、disposable DB/Anchor clone。
- Produces: machine-readable local smoke receipt；零 live network。

- [ ] **Step 1: 写 smoke harness 失败测试**

```ts
it('starts, confirms, stops, restarts, recovers and settles with one send', async () => {
  const result = await runMindsTaskOperationalSmoke({
    crashPoint: 'after_message_send_before_reply_commit',
  });
  expect(result).toMatchObject({
    outcome: 'passed',
    authorityIntegrity: 'verified',
    messageSendCount: 1,
    restartMessageSendCount: 0,
    finalActionState: 'settled_succeeded',
    privateLeakCount: 0,
    realMindsCalls: 0,
  });
});
```

- [ ] **Step 2: 运行 root test 并确认 smoke module 不存在**

Run: `corepack pnpm exec vitest run tests/minds-task-operational-smoke.test.ts`

Expected: FAIL，找不到 smoke module。

- [ ] **Step 3: 实现固定 fake Provider 与 disposable artifacts**

smoke 使用 `.agent-tmp/<task-id>/` 下由测试创建的 DB/Anchor；fake Broker 只监听临时 loopback port，记录 operation 与 count，不读取 Keychain。回复 fixture 包含 v2 response nonce；脚本输出只含 IDs、digests、counts 和 states，不打印 prompt/reply正文。

- [ ] **Step 4: 实现 start/interact/stop/restart 序列**

```text
create schema14 + anchor5 fixture
start API on port 0 with fake runner factory
prepare exact-scope synthetic task
confirm and receive taskId
wait for STARTED and one fake message send
stop API before reply commit
make reply visible in fake history
restart API against same DB/Anchor
wait for GET-only recovery and atomic settlement
mark notification read
stop API
reopen verification snapshot and assert Anchor verified
```

- [ ] **Step 5: 添加反向 smoke cases**

参数化运行：cancel-before-start、crash-after-start-before-send、ambiguous reply、pause/restart/resume、horizon/check-once（普通 resume 零 GET）、Anchor mismatch、sendBy expiry、preflight waiting、dispatch blocked、second unresolved circuit、notification permission denied（API unread only）。每例 assert messageSendCount ≤1 和无半状态。

- [ ] **Step 6: 把 smoke 纳入 root check 的离线阶段**

`scripts/check.ts` 在 build/package tests 后运行 smoke test；必须有 60 秒内的总超时、清楚失败 phase 和 child cleanup。临时文件只位于任务目录且由测试创建；本任务不手动删除用户数据。

- [ ] **Step 7: 运行 smoke 与完整 API tests**

Run: `corepack pnpm exec vitest run tests/minds-task-operational-smoke.test.ts && corepack pnpm --filter @continuum/api test`

Expected: PASS；每例 `realMindsCalls: 0`、Anchor verified、child processes stopped。

- [ ] **Step 8: 提交 operational smoke**

```bash
git add scripts/minds-task-operational-smoke.ts scripts/check.ts scripts/README.md tests/minds-task-operational-smoke.test.ts apps/api/test/minds-task-runtime.test.ts
git commit -m "test: verify Minds task restart recovery"
```

### Task 6: 全面回归、文档和 live canary 决策包

**Files:**
- Create: `docs/MINDS-TASK-LOCAL-ACCEPTANCE-2026-08-12.md`
- Create: `docs/MINDS-LIVE-CANARY-DECISION-PACKET.md`
- Modify: `docs/ARCHITECTURE.md`
- Modify: `docs/MINDS_PROTOCOL.md`
- Modify: `docs/CLAIMS.md`
- Modify: `docs/LIMITATIONS.md`
- Modify: `docs/TEST_REPORT.md`
- Modify: `docs/STATUS.md`
- Modify: `docs/DEMO.md`
- Modify: `apps/web/README.md`
- Modify: `apps/api/README.md`
- Modify: `PROJECT_STRUCTURE.md`
- Modify: `FILE_REGISTRY.md`（generator）
- Modify: `docs/project-map/file-registry.json`（generator）

**Interfaces:**
- Consumes: Tasks 1–5 的当前运行和测试证据。
- Produces: local acceptance receipt 与等待所有者决定的 synthetic live canary packet；不执行 live call。

- [ ] **Step 1: 运行定向回归并保存实际计数**

Run: `corepack pnpm --filter @continuum/contracts test && corepack pnpm --filter @continuum/minds-adapter test && corepack pnpm --filter @continuum/storage-sqlite test && corepack pnpm --filter @continuum/controller test && corepack pnpm --filter @continuum/api test && corepack pnpm --filter @continuum/worker test && corepack pnpm exec vitest run tests/web-minds-inbox.test.ts tests/web-accessibility.test.ts tests/minds-task-cli.test.ts tests/minds-task-operational-smoke.test.ts`

Expected: 全部 exit 0；记录实际 pass/fail/skip/todo，不把预期数字当结果。

- [ ] **Step 2: 运行生成、结构、边界和完整根门**

Run: `corepack pnpm docs:file-registry && corepack pnpm status:generate && corepack pnpm docs:file-registry:check && corepack pnpm docs:capabilities:check && corepack pnpm verify:structure && corepack pnpm verify:boundary && CI=true corepack pnpm check && git diff --check`

Expected: 全部 exit 0；根门实际计数写入 acceptance doc。

- [ ] **Step 3: 写 local acceptance receipt**

文档逐项报告：六 task／八 variant、single-send counts、crash matrix、API restart、exact scope、confirmation drift、Schema14/Anchor5 tamper、notification leak、executionMode、CLI grammar、root gate。状态最高只能 `OPERABLE_LOCAL_FAKE_PROVIDER`；真实 Provider 为 `NOT_VERIFIED`，independent review 为 `not_performed`。

- [ ] **Step 4: 写 live canary 决策包但停在授权门**

packet 固定：一个 `probe.native_recall` 或所有者批准的最低披露 variant、synthetic non-private input、exact manifest/hash、one message maximum、15 分钟 stop window、开始/结束 balance 与 usage window observations、无逐笔归因、无自动 retry、未结算即停止、禁止进入第二 task。末尾写 `authorization_status: AWAITING_OWNER_DECISION`。packet 还必须单列 `paid_launch_billing_gate: BLOCKED`：只有 Provider 提供 task-bound 逐笔证据，或所有者另行批准 Continuum 吸收成本的限额模型，才能重审正式付费上线。

- [ ] **Step 5: 更新产品文档与 claims 边界**

`CLAIMS.md` 只加入本地 fake-provider 可验证能力；`LIMITATIONS.md` 保留 Provider 0/3 历史、per-call cost/refund/SLA 缺失与 App 退出暂停；`DEMO.md` 把 simulation lab 与 paid task 区分；不得写“生产就绪”“真实可靠”“已上线”。

- [ ] **Step 6: 审阅 Git diff 与用户数据边界**

Run: `git status --short --branch && git diff --stat && git diff --check && git diff --name-only`

Expected: 只包含四个计划列出的源码、测试、文档和生成投影；无 live DB、Anchor、identity file、Keychain artifact、`.agent-tmp` 或 secret-bearing file。

- [ ] **Step 7: 提交本地 rollout 证据**

```bash
git add docs/MINDS-TASK-LOCAL-ACCEPTANCE-2026-08-12.md docs/MINDS-LIVE-CANARY-DECISION-PACKET.md docs/ARCHITECTURE.md docs/MINDS_PROTOCOL.md docs/CLAIMS.md docs/LIMITATIONS.md docs/TEST_REPORT.md docs/STATUS.md docs/DEMO.md apps/web/README.md apps/api/README.md PROJECT_STRUCTURE.md FILE_REGISTRY.md docs/project-map/file-registry.json
git commit -m "docs: record local Minds task acceptance"
```

- [ ] **Step 8: 建立最终本地检查点并停止**

报告当前 commit、实际 test counts、local runtime receipt、未测试 live scope、live canary packet path、Git 状态和 `next_required_action: owner decision on one synthetic live canary`。不得自行运行 canary、迁移 live pair、安装或部署。
