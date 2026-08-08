# Continuum

Continuum 是一个完全独立的连续性记忆产品。它以模型外、只追加的 SQLite
事件日志作为记忆权威，以严格合同、人工审批、证据绑定和可验证回执约束
Minds 或其他生成主体。ADR-004 规定本产品与任何前身项目零关系；
`verify:boundary` 在机器门禁中强制该边界。

## 当前状态

`VERIFIABLE_AGENCY_SLICE_LOCAL_OPERABLE`（此前状态 `CONTINUITY_DESK_LANDED` 与
`DESKTOP_SLICE_LANDED_LIVE_RECALL_REVERIFIED` 全部保持）

本轮刻意**不**使用 `LANDED`：该阶段没有部署验证，行动平面只有一个本机适配器，
常驻 Worker 没有守护、重启策略或告警。按 `docs/INVARIANTS.md` 的事实等级，
`LOCAL_OPERABLE` 是当前证据支持的最高等级。

当前代码已经形成可在本机运行和重启恢复的产品切片：

- 第一方 Memory Kernel：严格 Plain JSON、Canonical JSON、SHA-256、只追加事件链；
- Zod 合同与 Memory Domain：Source、Proposal、Evidence、Memory、Grounding、
  Simulation、Commitment、Conflict 与 Reconciliation；
- SQLite Schema v7：权威事件、投影重放、Minds 审计、Grounded 回执、Gate
  回执、模拟、注意力事件、可信时钟限速账本、不可变实例身份；
- 仓库外日志头锚点：真实本地库已绑定到
  `/Users/r/Backups/Continuum/journal-anchors/continuum-live-anchor.sqlite`，
  每次最外层权威事务与锚点在同一 SQLite 事务边界内推进；
- Controller：Capture-to-Memory、人工审阅、冲突裁决、Grounded Recall、
  Continue Work、注意力台、本地采纳、真实调用门禁；
- 第一方 Minds HTTP Transport 与 Adapter：严格协议解析、只读 Mind 清单／详情／
  余额健康检查、出站批准、预算与 Kill Switch、AbortSignal 传播、历史水位线、
  回声防误归因以及错误对象降敏；
- 127.0.0.1 API 与无外部依赖 Web 演示面：Host/Origin/JSON 媒体类型防护，
  所有权威写入仍经过 Proposal Gate；状态响应不含数据库／锚点绝对路径；
- 用量与原生记忆置换对账的本地半环；
- 桌面启动器 `Continuum.app`（`apps/desktop` + `scripts/build-desktop-app.ts`）：
  指向规范仓库的薄壳，从非秘密身份记录读取配置，启动／打开／优雅停止本地
  产品面；不接触 API Key，不复制仓库或数据库；
- 可验证智能体层（v6）：意图、约束、决策、目标／任务、授权、能力缺口、修复提案
  以只追加 `agency_events` 记录并投影为最新快照；约束图按 scope／主体／能力前缀
  解析且只能收紧裁决；上下文编译器把被排除的记录连同原因一起返回；计划的
  `done_verified` 在合同层就必须绑定验证记录；
- 行动平面（v6）：`action.request` 占用 effectKey，`export.continuity.brief` 产生
  真实本机效果并按「尝试先于效果 → 执行 → 独立读回 → 结算与观察同事务」四步落地；
  超时结算为 `completion_unknown` 而非失败；读回不一致的成功声明被拒绝；
- 影响图与修复引擎：纠正沿已登记依赖边传播，保留到每个受影响项的路径，已执行
  效果只标记为需要所有者决定的修复候选，永不自动改动；
- 双向能力可靠性：拒绝、作废与未执行的确认与失败同等计数，样本不足时明确拒绝
  下结论；
- 常驻扫描进程（`apps/worker`）：确定性 pass、latch 停止、最小间隔、错误上报，
  具备真实进程入口与 SIGTERM 优雅退出（`corepack pnpm worker:start`）；
- 恢复路径：`action.reconcile` 按真实世界状态结算未确定的动作，
  `action.compensate` 以「目标不再匹配原始预期」证明撤销确实发生；
- 获取与批评：能力获取止于适配器提案（运行期不自我扩展注册表），
  独立批评器输出五种裁决且恒不自称独立审查；
- Continuity Desk（`apps/web`）：事件/意图驱动的连续性工作台——「现在需要你」
  卡片流（触发原因、涉及记忆与证据、动作后果、事后回执）、模拟空间、权威
  记忆、AI 座席授权面板与审计轨迹；按钮自述来自与 Mind 座席共用的能力目录
  （`GET /api/capabilities`，风险等级由注册表推导）；
- Schema v5 持久 `MindsPrincipalBinding`：座席 ↔ Workspace ↔ 操作者、任务
  别名、introduce tenet 摘要与哈希（证据等级如实区分 audited/attested）、
  协议/策略/清单版本与允许出站范围；CLI `binding` 登记与展示，开库校验
  supersession 链。六合同映射见 `docs/CAPABILITY_GAP_MAP.md`。

本轮修复后，Gate 会把 Proposal、Decision、Execution 的精确输入摘要相互绑定，
执行时重新推导证据污点；审阅／冲突的权威事件与成功回执在同一事务提交；
Worker 只能发出注册规则确定性派生的卡片；Workspace 隔离同时覆盖召回、重放、
延续和采纳。当前测试数量和结构路径以机器生成的 `docs/STATUS.md` 为准。

## 能力边界

以下结论必须严格区分：

- `OPERABLE_LOCAL_SLICE`：本地 API/Web、SQLite 重放、stub Continue Work 和人工
  审阅路径可运行并有集成测试；桌面启动器完成真实启动→探测→优雅停止循环；
- `LIVE_CONTRACT_VERIFIED_ONCE`：2026-08-06 曾在用户明确授权下完成一次极小
  范围的真实 Minds capture／审批／grounded recall 闭环；
- `AGENCY_LOCAL_VERIFIED`：2026-08-08 的可验证智能体层有本机自动化证据——
  根级门禁全部通过（数量见 `docs/STATUS.md`），含一次真实本机文件导出并由独立读回路径复验；v5→v6 迁移已先在隔离副本演练、
  再在**真实 live 库**上有人值守执行并复验（完整性与锚点 verified，8 条权威事件
  不变）；本轮**没有**发生任何付费 Minds 调用；
- `LIVE_RECALL_REVERIFIED_POST_FIX`：2026-08-07 晚，在所有者按
  doctor→consent 顺序的明确授权下，修复后的发送路径完成第二次窄范围付费
  闭环（单次 grounded recall）：出站清单以当轮 payload SHA-256 绑定双同意，
  Mind 引用恰好一条注入记忆并如实标注未覆盖部分，回执与审计在库内 2/2
  配对，锚点复验通过，约消耗 2.90 Cognition；capture／continue-work／
  introduce 的付费路径未在本轮重发；
- `NOT_DEPLOYED`：没有生产部署、持久卷、远程认证、多进程写入或发布证据；
- `INDEPENDENT_REVIEW_NOT_PERFORMED`：本轮是同一执行主体的实现与自审查，
  不是第三方安全或发布认证。

2026-08-07 白天曾执行 GET-only 复验（官方清单成功、官方 doctor 构建服务探测
未通过、Adapter 三项只读全部成功）。晚间桌面落地任务另发现并修复：纯
corepack 环境下门禁静默死亡（嵌套 pnpm ENOENT 且 spawn 错误未上报）与
`/api/status` 泄露锚点绝对路径两项缺陷；并观测到平台边缘间歇 `ECONNRESET`，
Transport 为幂等 GET 增加单次有界连接重试（POST 明确排除以防重复计费）。
认证材料始终未进入仓库、数据库或应用输出。常驻 Worker 调度形态、followup
的 live 生成以及生产部署仍未实现。

## 验证入口

```bash
corepack pnpm check
corepack pnpm status:generate
corepack pnpm docs:capabilities
```

桌面应用构建与安装（薄壳启动器，详见 `apps/desktop/README.md`）：

```bash
corepack pnpm desktop:build
corepack pnpm desktop:install   # 复制到 ~/Desktop/Continuum.app
```

`pnpm check` 依次验证结构清单、Git／仓库边界、根级负向测试，以及每个实现包的
类型检查、测试和构建。根级 runner 先把 `tests/*.test.ts` 发现结果解析为具体文件
列表，空目录失败关闭，不把可能零匹配的 shell 通配符当成成功。

真实数据库的锚点只读复验：

```bash
CONTINUUM_DB_PATH=/absolute/path/to/continuum.sqlite \
CONTINUUM_JOURNAL_ANCHOR_PATH=/absolute/path/to/continuum-anchor.sqlite \
pnpm journal-anchor:verify
```

## 阅读顺序

1. `AGENTS.md`
2. `PROJECT_STRUCTURE.md`
3. `docs/ARCHITECTURE.md`
4. `docs/INVARIANTS.md`
5. `docs/adr/ADR-004-total-severance.md`
6. `docs/MINDS_PROTOCOL.md`
7. `docs/CLAIMS.md`
8. `docs/LIMITATIONS.md`
9. `docs/IDEA_PROVENANCE.md`
10. `docs/TEST_REPORT.md`
