# Minds Reliable Task Recovery Program Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
> plan_status: VERIFIED_READY_FOR_GATE_0
> implementation_status: NOT_STARTED

**Goal:** 把 Continuum 的六类 Minds 传输任务改造成精确确认、应用侧至多一次发送、可重启恢复、八变体原子结算并能由普通用户在 Task Inbox 中找回的本地产品路径。

**Architecture:** 继续以 Action Events、原始 Gate receipt 与 Preparation-bound runtime authorization 为任务生命周期权威，`taskId` 直接等于 `actionId`；Schema 14／Anchor v5 只新增 Preparation、Control、Notification 与非权威 operational results journals，后者只容纳当前缺失的 memory-conflict explanation／followup／probe 结果和 authority-drifted creation recovered draft。Minds Runner 位于已拥有 Broker 信任边界的 API 进程；固定 service 只能按一次确认执行 preflight、原子 `STARTED`、至多一次 `message.send`，随后进入 GET-only 恢复；Web 从权威投影有界轮询，不新增 Jobs 或 SSE 权威。

**Tech Stack:** Node.js 24、TypeScript 5.9、Zod 4、better-sqlite3 封装的 `ContinuumSQLiteStore`、Vitest 3、loopback Node HTTP API、单文件 HTML/CSS/JavaScript Web、macOS native Secret Broker。

## Global Constraints

- 产品代码、运行时、测试和文档不得引用已切断前身或任何外部仓库路径。
- `taskId = actionId`；`requestId` 是客户端幂等身份；`interactionId` 是 Provider 交互身份；不得新增 Job ID。
- transport task 固定为 `capture|conversation|creation|explanation|followup|probe`，必须覆盖八个 task variant。
- `message.send` 是应用侧 at-most-once：`STARTED` 后只允许 GET，禁止自动 POST 重试；不能宣称 Provider exactly-once。
- 当前 `apps/worker` 保持无网络、无 Key、零 Cognition；Minds Runner 只能位于 `apps/api` 信任边界。
- exact scope 默认；父 scope 只能逐项 opt-in；不得改变现有本地 recall 的父子 scope 语义。
- 第一版 Inbox 前台 5 秒、后台 30 秒轮询并在 focus 时刷新；不实现 SSE／EventSource。
- 默认同一 Mind 一个 unresolved；5 分钟 `attention_due`、15 分钟 `circuit_open`；生产 Broker lane 在未获 rollout 授权时 attempted-send cap=0，fake Provider 可用 8 做边界测试，单次获批 canary=1；同一 Continuum instance／Minds credential 的滚动 24 小时计数不能靠切换 Workspace/Mind 绕过；自动 GET recovery 最长 24 小时，之后耐久暂停，用户每次 `check_once_requested` 只开放一个 bounded GET cycle。
- API／UI 只显示账户或时间窗口用量观测；没有 Provider 权威字段时禁止逐任务价格、退款和 SLA 表述。
- Stub Continue Work 必须标记为 `simulation` 并保留历史数据；不得冒充 `continuum_local` 或 `minds_paid`。
- Schema 14 与 Anchor payload v5 只在一次性 clone 中迁移；live DB／Anchor 切换需要新的外部恢复点和所有者授权。
- API Key 只能由原生 Broker 读取；禁止进入聊天、shell 参数、环境、仓库、日志、Action params、通知或测试 fixture。
- 正式 API authenticated transport 只能是 Broker；Direct client 仅保留隔离测试，生产 import graph 中不得实例化或注入。
- 本计划不授权真实 Minds POST、Cognition、Keychain ACL、live migration、安装、部署、发布或账户修改。
- 各子计划中的 `git add`／`git commit` 是可选的审计检查点，不是本计划自动授予的 Git 操作权限。执行时只有在确认目标文件不含用户既有重叠改动且当前任务明确允许提交时才可运行；否则跳过 commit，仅保留可验证工作树检查点。

---

## 1. 经过正向、中向、反向审查后的结论

| 观察方向 | 核心问题 | 最终决定 | 如果忽略会怎样 |
|---|---|---|---|
| 正向：用户 → 结果 | 用户不应前台等待五分钟且超时后失去任务 | Confirm 立即返回 Action ID，API 后台恢复，Inbox 交付 | 继续 0/3 的“付费但无产物”体验 |
| 中向：运行链接缝 | Action、Minds Audit、领域结果目前不能统一原子结算 | 新增窄 Store bundle 方法，不建 Jobs 状态机 | 双权威、半成功、重启漂移 |
| 反向：最坏副作用 | POST 重试、隐式父 scope、回复串单最不可逆 | single send、exact scope、response nonce | 重复扣费、私人内容误发、错误结果归属 |
| 反向：完整性 | 新 journals 若未入 Anchor 会让 tamper 不可见 | Schema 14 与 Anchor v5 同阶段落地 | “审计很强”的核心信誉被破坏 |
| 中向：治理权限 | 自动运行若逐轮生成 `action.reconcile` receipt，会假装用户重复确认；若放宽通用能力又会扩大攻击面 | ADR-012：首次 exact confirmation 绑定单 Action、现有稳定 API service `svc_…0101`、single-post 与 post-start GET-only runtime authorization；Store 只对该 Prepared Minds Action 使用窄分支 | 伪造审批，或让任意后台 service 发送／对账通用 Action |
| 产品可用性：人机交互 | 完整 hash 手敲、主界面堆协议字段会重复 34/100 的“审计实验室”问题 | 主卡只说状态与动作；技术字段折叠；CLI 显示完整 hash 后输入短绑定码 | 修好安全却进一步降低真实使用率 |
| 反向：误配置与费用 | 安装新代码或存在 credential 不应自动打开付费发送 | production Broker cap=0；fake=8；单次获批 canary=1 | 未授权消费 Cognition，或把本地 PASS 当上线许可 |
| 中向：长期运行 | unknown 若永久轮询会泄漏句柄、网络与 journal | 24 小时自动 horizon；独立 check-once 只开一个 bounded GET cycle | 后台资源长期增长，且普通 resume 意外重开无限窗口 |
| 中向：长期数据增长 | append-only task/legacy 历史若全量投影会让 Inbox 随时间退化 | 两分区独立 keyset pagination，默认 50、单页最大 100；Workspace-local revision/ETag | 大库启动变慢、内存暴涨、跨 Workspace 活动导致无意义刷新 |
| 外向：Provider 证据 | 一笔 canary 成功不能推翻此前 0/3，也不能证明 SLA／费用 | 单笔只标 `LIVE_PATH_PROBED`；可靠性需另行预注册样本／预算／统计门 | 用偶然成功包装上线结论，再次误导用户 |
| 产品身份 | Stub 被用户理解成真实 Continue Work | 降级为 simulation lab，保留历史 | 用演示冒充产品能力 |

最终门：

- 本地工程实施：`GO`，但必须严格按四个子计划顺序。
- 原规格：`REVISE` 后才可执行；已修正 Worker、exactly-once、SSE 和任务覆盖错误。
- 真实私人记忆与正式付费上线：继续 `HARD NO-GO`。
- synthetic live canary：本地全部门通过后仍需单独所有者授权。

## 2. 文件与职责地图

| 子计划 | 主要新增文件 | 主要修改文件 | 可独立验收的产物 |
|---|---|---|---|
| Foundation | `packages/contracts/src/minds-task.ts` | contracts exports、storage schema/store/tests、docs | v14／Anchor v5 可验证任务权威，不触网 |
| Recovery | `packages/minds-adapter/src/task-envelope.ts`、`recovery.ts`；`packages/controller/src/minds-task-*.ts` | transports、adapter、Store completion bundles、API lifecycle | 假 Provider 下 single-send、restart、八 finalizer |
| Consent/API/CLI | `packages/controller/src/minds-egress-selection.ts`；`scripts/lib/live-minds-args.ts` | server/main、live CLI、controllers/tests | exact-scope 两阶段确认与通用 task API |
| Inbox/Web/Rollout | API summary/polling module、Web sections/tests | `apps/web/index.html`、API tests、docs/smoke | 普通用户可恢复任务，模式与成本文案诚实 |

## 3. 依赖与禁止并行的边界

```text
Foundation contracts
  -> Schema 14 + Anchor v5
     -> Recovery envelope + single send
        -> API-owned Runner + atomic finalizers
           -> exact-scope Prepare/Confirm + CLI migration
              -> Inbox polling + notifications + identity cleanup
                 -> isolated restart smoke
                    -> live canary decision package (no live call)
```

以下工作不得跨阶段抢跑：

- 未有 Schema 14／Anchor v5，不得写 Runner 或 Inbox 状态。
- 未有 single-send 与 crash matrix，不得开放通用 Confirm route。
- 未关闭旧 direct paid path、未移除 Adapter 同步 send/wait 执行面或调用图中存在 Runner 之外的 send owner，不得把新 Inbox 描述为唯一任务入口。
- 未有八 variant finalizer，不得用“所有任务可恢复”文案。
- 未通过隔离 restart smoke，不得准备 live canary。

## 4. 跨计划不变量

计划执行者必须把以下测试命名保留为跨阶段检索锚点：

```ts
expect(task.taskId).toBe(task.actionId);
expect(provider.messageSendCount).toBeLessThanOrEqual(1);
expect(store.getActionEvents(task.actionId).filter((event) => event.kind === 'started')).toHaveLength(1);
expect(store.getActionEvents(task.actionId).every((event) => event.attemptNumber === 1)).toBe(true);
expect(recovered.transportPolicy).toBe('get_only_after_started');
expect(recovered.gateReceiptCount).toBe(1); // initial action.request only
expect(prepared.selectedMemoryIds).not.toContain(parentMemoryId);
expect(task.executionMode).toBe('minds_paid');
expect(notification.privateText).toBeUndefined();
```

任何阶段发现现有 Action schema 无法表达一个必要状态时，优先增加 task control observation；只有 Action 生命周期本身缺失时才修订 Action contract，并先追加 ADR。禁止用新的 `minds_jobs.status` 旁路。

## 5. 阶段执行门

### Gate 0 — Verified recovery baseline

- [ ] 重新读取 `BACKUP_POLICY.md`／`BACKUP_MANIFEST.md`，确认外部根仍是 `/Users/r/Backups/Continuum`，记录当前 Git branch/HEAD/status 与全部相关未提交文件；不得覆盖或清理用户改动。
- [ ] 对正式工作树范围与当前 live DB／匹配 Anchor 分别计算内容指纹并查 manifest。相同 source/scope/hash 的 VERIFIED 恢复点必须复用；内容改变才创建 `CONTINUUM-MINDS-TASK-RECOVERY-BASELINE-<timestamp>-<hash8>`。
- [ ] 新范围基线若需要创建，包含 tracked/untracked 正式源码、文档、测试、Git 恢复信息与 live DB/Anchor/非秘密 identity；排除 `node_modules`、`dist`、`coverage`、`.agent-tmp`、Socket、日志和全部 Key/Keychain 内容。逐文件数量、bytes、mode、SHA-256 验证；DB/Anchor 只能经 `createSQLiteVerificationSnapshot`／只读成对 verifier 校验，不通过普通 Store 打开 active pair。
- [ ] 写明准确 backup ID/path、包含／排除范围和可执行恢复步骤；任何 source fingerprint 不稳定、pair 不匹配或 restore rehearsal 失败都停止，状态 `BLOCKED`／`VALIDATION_INCOMPLETE`。
- [ ] Gate 0 只建立恢复点，不迁移、不安装、不调用 Minds，不修改 Keychain；完成后才允许 Foundation Task 1 的第一个失败测试。

### Gate A — Foundation complete

- [ ] Schema 14 clone migration、v13 旧能力兼容且无自动升级、v14-required 预检查 byte preservation、Anchor v5 tail-deletion tests 全部通过。
- [ ] task／variant／executionMode／safety policy contracts strict parse 通过。
- [ ] `taskId = actionId` 与 Preparation duplicate／drift semantics 通过。
- [ ] Preparation-bound runtime authorization 绑定固定 service／Action／request、single-post 与 post-start GET allowlist；普通 Action 的 `action.reconcile` owner gate 回归通过。
- [ ] API、Controller、Preparation builder 与 restart fixture 只使用 ADR-012 指定的单一稳定 service 常量；caller／配置不能覆盖。
- [ ] 运行 `corepack pnpm --filter @continuum/contracts test`、`corepack pnpm --filter @continuum/storage-sqlite test`；预期均 exit 0。
- [ ] 提交后工作树只包含下一阶段明确开始的变更；否则停止。

### Gate B — Recovery complete

- [ ] Broker 与 Direct transport 单元面的 409／reset／timeout 都证明 `message.send` count = 1；生产 API import graph 只存在 Broker authenticated edge。
- [ ] 六 task／八 variant 成功、invalid、duplicate、authority drift 均原子结算。
- [ ] crash matrix、cancel/claim race、pause/resume/check-once、API stop/restart 通过。
- [ ] background cycles 不新增 Gate receipt；错 principal／proposal／Preparation／Mind／alias 与 paused GET 全部失败关闭。
- [ ] 运行 adapter、controller、storage、API 包测试；预期 exit 0。

### Gate C — Consent/API/CLI complete

- [ ] Prepare 零 authority write／零 task-body POST；Confirm 202 返回同一 Action ID。
- [ ] exact scope 默认、parent opt-in、cross-Workspace／stale hash／head drift 拒绝；CLI 显示完整 digest 后以 `SEND <末12位>` 形成第二动作，API 仍重验完整 digest 与 bearer。
- [ ] production Broker cap=0 在 challenge 前稳定拒绝；fake=8 与获批 canary=1 只能由服务端 rollout 配置注入，客户端不能覆盖。
- [ ] 所有生成 remediation 命令能被真实 CLI parser 接受。
- [ ] 旧付费 Trust Lens／CLI direct bypass 被迁移或明确拒绝，不能绕过 Action task flow。

### Gate D — Product surface complete

- [ ] Inbox 两分区 keyset pagination、Workspace-local ETag、轮询、未读、通知、取消／暂停／继续／check-once、三种 executionMode 和 simulation lab 通过 API/Web tests；普通 resume 对 exhausted 零 GET。
- [ ] 隔离 start → prepare → confirm → stop → restart → GET-only recover → settle → stop 通过。
- [ ] `CI=true corepack pnpm check`、生成文件检查、结构和边界检查全部 exit 0。
- [ ] 文档明确本地 `OPERABLE` 与 live `NOT_VERIFIED`，不得使用 `LANDED`。

## 6. 负面影响与停止条件

| 风险 | 可接受上限 | 自动停止条件 | 恢复方式 |
|---|---|---|---|
| API Runner 增加进程负载 | 单用户、单 Mind、一个 unresolved；GET 退避 | 句柄泄漏、stop 超时、Store close 竞态 | 禁用 runner factory，回退 API 只读任务列表 |
| unknown 任务无限轮询与 journal 膨胀 | 首次自动恢复最多 24 小时；到期只写一次 suspension/outbox；每次人工继续最多一个 GET cycle | 到期后仍有 timer/GET，或无用户动作持续新增 Action/Audit/Control rows | 停止 Gate B；关闭 runner recovery，保留只读 Inbox 与人工恢复入口 |
| 新 schema 损坏现有 authority | clone-only migration，旧 rows byte preserved | 任一 Anchor journal 未覆盖或 restore drill 失败 | 恢复 v13 clone；不触碰 live pair |
| 新 build 使 v13 整体停机 | v13 旧功能继续可用，仅新 Minds Task 拒绝 | 普通 v13 open 失败或暗中升级 schema/Anchor | 停止 Gate A；恢复双版本 Store 分支，不迁移 live pair |
| single-send 降低成功率 | 允许零发送 unknown | 代码出现任何 STARTED 后 POST 路径 | 移除路径，恢复到 GET-only commit |
| exact scope 降低回答质量 | 用户可逐项加父 scope | selector 改变本地 recall 或默认选父 scope | 回退 outbound selector，不改 recall |
| UI 隐藏技术细节过度 | 主文案简化，详情可展开 | 无法找到 task ID／hash／状态原因 | 恢复折叠审计详情，不污染主文案 |
| 浏览器通知被误解为常驻系统通知 | 全部页面关闭时只保留 unread/outbox，不弹气泡 | 文案声称关闭应用仍通知，或测试把 unread 当 delivered | 停止 Gate D；改正文案并加入 all-tabs-closed 零气泡回归 |
| Task Inbox 随 append-only 历史无界增长 | 每分区默认 50、最大 100，keyset SQL 查询 | 任一路径先全量读取再 `slice()`，或其他 Workspace 写入改变当前 ETag | 停止 Gate D；恢复 Workspace-filtered keyset 查询与 revision vector |
| Provider 无逐笔费用证据 | 本地仅展示账户／窗口观测 | UI 或文档推导单价、退款或任务归因 | 正式付费上线继续 HARD NO-GO；等 Provider receipt 或所有者单独批准吸收成本模型 |
| 完整预览的屏幕暴露 | 只在用户发起的专用面板显示 | 预览进入浏览器持久存储、日志或通知 | 停止发布；清除持久路径，取消/过期/离开清 DOM |
| CLI argv／shell history 泄漏私人任务或确认 bearer，或管道伪造二次确认 | 付费 request 只走 strict stdin；显示完整 digest 后从 `/dev/tty` 输入 `SEND <末12位>`；token 只驻内存且无非交互 paid Confirm | argv/output/log 出现正文/token，存在 `confirm-task`／headless Confirm，或错误短码/EOF 仍创建 Action | 停止 Gate C；拒绝旧私人 flags与非交互确认，重跑进程参数、输出、日志与 TTY 反例 |
| production paid path 被实现代码意外打开 | Broker lane 默认 cap=0；只有单独 rollout/canary 配置可改变 | 未授权环境能生成 challenge、Action 或 POST | 停止 Gate C/D；恢复 fail-closed policy factory，证明零 Action／零 POST |
| 两个实例共享 credential 绕过本地预算 | 当前 rollout 只允许单实例独占 credential | 发现并行实例或无法证明 credential 独占 | 不执行 live canary；先建立外部原子预算协调或隔离 credential |
| Preparation 扩大本地敏感保留面 | 只保存一份完整 canonical egress snapshot；不再保存第二份 prompt/private input | DB/Anchor/WAL/SHM 可被其他主体访问、承载目录可被 group/world 写入、路径经 symlink，或任何第二份正文副本出现 | Confirm 零写入拒绝；允许安全的 0755 只读遍历目录，修正文件／写权限或重复后重新 Prepare |
| 通用 Gate execution input 复制私人正文 | execution input 只保存 schema-validated bounded Preparation reference；proposal 仅保存已选 memory IDs 供 taint policy | execution input／Action／log／audit 出现 task 或 memory-body canary，或 proposal 出现未选 ID | Gate A 停止；零 Provider 调用，修正 Store 交叉绑定后重跑泄漏矩阵 |
| 后台 recovery 弱化通用 Action 权限 | 仅 Prepared Minds Action、固定 service、原始 proposal、GET allowlist 和派生转移可复用首次授权 | 普通 Action 无新 `action.reconcile` receipt 也能结算，或后台生成假的人工 receipt | 停止 Gate B；移除宽松分支，恢复 owner gate 并重跑 reopen／伪造事件矩阵 |
| 旧付费入口被关闭 | 明确 410 和机器可读新路径 | 任一 legacy route/CLI 仍能调用 send/wait | 停止 Gate C，修复唯一 send owner 后重跑调用图测试 |
| v13 与旧付费入口形成空窗 | v13 继续本地／只读／legacy audit 查看，但旧 paid route 410、新 task mutation 503 | 未迁移 build 被单独安装后用户误以为付费功能仍可用，或为避免空窗重新开放旧旁路 | 不部署本地实施产物；安装与获授权的 v14 clone cutover 合并成独立 rollout，绝不回退到旧同步发送 |

## 7. 总验证命令

每个子计划自身通过后，最终运行：

```bash
corepack pnpm docs:file-registry
corepack pnpm status:generate
corepack pnpm docs:file-registry:check
corepack pnpm docs:capabilities:check
corepack pnpm verify:structure
corepack pnpm verify:boundary
CI=true corepack pnpm check
git diff --check
git status --short --branch
```

预期：所有命令 exit 0；测试报告给出当前真实 pass／fail／skip／todo 数；`git status` 只包含该阶段计划列明的文件。根门绿色不提升真实 Minds 状态。

## 8. 计划执行顺序

- [ ] **Step 1: 执行 Foundation 计划**

先完成 Gate 0，再打开 `2026-08-12-minds-task-foundation-implementation.md` 逐任务执行；Gate A 未通过不进入 Step 2。

- [ ] **Step 2: 执行 Recovery 计划**

打开 `2026-08-12-minds-recovery-settlement-implementation.md`，逐任务执行；Gate B 未通过不进入 Step 3。

- [ ] **Step 3: 执行 Consent/API/CLI 计划**

打开 `2026-08-12-minds-consent-api-cli-implementation.md`，逐任务执行；Gate C 未通过不进入 Step 4。

- [ ] **Step 4: 执行 Inbox/Web/Rollout 计划**

打开 `2026-08-12-minds-inbox-web-rollout-implementation.md`，逐任务执行；Gate D 未通过不准备 live canary。

- [ ] **Step 5: 形成 live canary 决策回执但不执行 live call**

写明 synthetic payload、精确 manifest、Broker paid cap 从 0 临时绑定为 1 的精确配置、最大一笔 Cognition、15 分钟止损、余额观测、停止条件和恢复入口；状态保持 `AWAITING_USER_DECISION`，等待单独授权。该 canary 只用非私人 synthetic 输入；即使成功，也只得到 `LIVE_PATH_PROBED`，不能证明可靠性或打开私人上线。任何多样本可靠性评测必须先提交另一份预注册协议，列出目标成功率／时限、样本量与停止规则、最大 Cognition、任务分层、置信区间和费用证据边界。私人上线决策包还必须单列不可变 Preparation 的保留期与 at-rest 保护方案，以及 Provider task-bound usage/refund 证据或由所有者单独批准的封顶吸收成本模型。

## 9. 计划验证回执（不是实现回执）

截至 2026-08-12，本计划在产品代码未修改、真实 Provider 调用为零的前提下完成以下验证：

- 四个子计划的 `Create/Modify/Read` 顺序化路径检查：4 份计划、164 个引用、34 个计划创建文件、悬空引用 0；检查过程中发现并修正一个不存在的 API test 文件名和四个把多个行号区间误写进路径的条目。
- `corepack pnpm docs:file-registry:check`：372 个正式条目，exit 0。
- `corepack pnpm docs:capabilities:check`：31 个能力，exit 0。
- `corepack pnpm verify:structure`：372 条正式路径、61 条关键启动路径，exit 0。
- `corepack pnpm verify:boundary`：927 个文件扫描，正式边界不变量通过；scratch/archive marker 仅作为已披露 observation。
- 首次 `CI=true corepack pnpm check` 完成 801 项测试但因 `docs/STATUS.md` 仍指向旧 Git 投影而总门 exit 1；没有把测试通过冒充根门通过。
- 随后按唯一生成路径运行 `CI=true corepack pnpm status:generate`，重新执行完整门并生成当前 `841fcc3`、372 paths、801/801、failed/skipped/todo=0 的状态投影。

这份回执只能把“实施计划”提升为 `VERIFIED_READY_FOR_GATE_0`。Schema 14、Anchor v5、Runner、Inbox、八 variant finalizer 和真实 Minds 可靠性都仍是 `NOT_IMPLEMENTED`／`NOT_VERIFIED`。
