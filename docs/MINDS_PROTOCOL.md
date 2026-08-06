# Continuum Minds Protocol

> status: LIVE_CAPTURE_AND_GROUNDED_RECALL_VERIFIED_ONCE
> reviewed_at: 2026-08-06（官方八篇文档全部复读；同日完成首次真实平台合同验证）
> transport: 第一方 `http-client.ts`（ADR-003；线协议事实经对官方客户端 0.1.3 的本地审计提取，2026-08-06 真实合同验证确认；依赖树已无厂商 SDK）
> live_mind: `Diel`（minimax/minimax-m3, species moca），用户在对话中明确授权真实调用

## 权威边界

Minds 是自然语言理解、生成和可观察原生连续性层，不是 Continuum 的权威
记忆数据库。只有 Controller 可以验证输出、绑定来源、生成数据库 ID、执行状态
转换和接受人工审批。Mind 的 `confidence`、措辞或长期回忆都不能把候选变为
`active`。

官方资料基线：

- [Documentation](https://build.hellominds.ai/en/docs)
- [Account setup](https://build.hellominds.ai/en/docs/get-started/account-setup)
- [Client library](https://build.hellominds.ai/en/docs/get-started/client-library)
- [CLI](https://build.hellominds.ai/en/docs/get-started/cli)
- [Building skills](https://build.hellominds.ai/en/docs/guides/building-skills)
- [Circles](https://build.hellominds.ai/en/docs/guides/circles)
- [API reference](https://build.hellominds.ai/docs/api)
- [Changelog](https://build.hellominds.ai/en/changelog)

官方文档与已安装类型声明确认的当前接口包括 `ensureConversation`、
`sendMessage`、`waitForReply`、`getHistory`、Mind enable 状态和 Cognition balance。
`getHistory` 使用复数 `histories` 端点，旧 `history` 路径已弃用；
`waitForReply` 首选 SSE，并能由 History polling 恢复。Minds 平台地址由官方 SDK
固定为 `https://api.build.hellominds.ai`，Continuum 不允许调用者传入任意上游 URL。

## 服务端调用合同

任务分离为六个稳定、隐私化 Alias：

| task | alias suffix | 用途 |
|---|---|---|
| `capture` | `capture` | 从 SourceEvent 提取候选 |
| `conversation` | `conversation` | 仅 Grounded Recall 有依据回答 |
| `creation` | `creation` | 创作 Simulation |
| `explanation` | `explanation` | 冲突解释（只解释，不裁决） |
| `followup` | `followup` | 主动跟进草稿 |
| `probe` | `probe` | 原生记忆行为探针 |

Alias 形式为 `ctm-<workspace-id-sha256前20位>-<task>`，不发送原始 Workspace
ID。不同任务不得共享 Alias，避免提取协议、有依据回答、冲突解释、Simulation
和 Probe 历史互相污染。`conversation` 专属于 Grounded Recall：这是配对不变量
（见下）能按任务严格执行的前提；冲突解释因此拆分为独立的 `explanation` 任务。

每次调用必须携带：

1. 协议版本和任务；
2. 完整 JSON Schema 与一个正确示例；
3. 当前私有输入；
4. 允许和禁止使用的 Memory ID；
5. 严格 JSON 输出要求。

调用顺序固定为：

```text
本地 Kill Switch / 频率门禁
  -> 精确且未过期的隐私出站批准
  -> Prompt 字节上限
  -> Mind ID / enabled / Cognition floor
  -> ensureConversation
  -> History Fingerprint
  -> sendMessage
  -> waitForReply
  -> 必要时 History Recovery
  -> 单一 JSON 提取
  -> Zod、业务 ID 与 Capture 深度验证（Source ID / Quote / Offset / 去重 / Simulation）
  -> Reply Fingerprint
  -> 返回 COMPLETED 审计交接（Adapter 不落盘）
  -> 调用方以单一事务原子提交 COMPLETED 审计 + Validated Extraction
```

Adapter 自身只持久化 STARTED / FAILED / REJECTED。COMPLETED 记录作为
`completedAudit` 随结果返回，由 Capture Controller 调用
`commitCaptureCompletion` 与 Validated Extraction 在同一 `BEGIN IMMEDIATE`
事务内提交；Reply Fingerprint 去重在该事务内一次完成。存储层在每次打开
数据库时双向校验配对不变量：每条 `COMPLETED` 的 capture 审计必须有同指纹的
Validated Extraction，反之亦然；配对破坏立即进入只读完整性失败模式。因此
"完成审计已持久化但提取结果丢失"这一状态在结构上不可能出现。深度验证
（Quote/Offset 等）已前移到 Adapter 的 `validateOutput`：不合格回复以 FAILED
记账，绝不产生 COMPLETED。

## Grounded Recall（`conversation` 任务专属合同）

- 每次请求生成确定性 `contextNonce`（requestId 派生的 16 位十六进制可复制
  字面量），写入 Grounded Context 并要求 Mind 在输出中逐字回显。共享会话线程
  上的回复归属是启发式的；Nonce 回显是把回复绑定到本次请求的唯一硬证据，
  Adapter 与 Controller 各自独立校验一次。Nonce 同时保证重复提问的 Prompt 与
  回复指纹互不相同。
- 诚实规则由 `assessGroundedAnswerHonesty` 单点实现：零引用回答必须声明
  `high` 不确定度并被记账为 `mind_abstention`，永远不作为有依据回答呈现；
  `unsupportedClaims` 非空时不确定度不得为 `none`；违规以
  `HONESTY_VIOLATION` FAILED 记账并保留 `replySha256` 作为可追责证据。
- `conversation` COMPLETED 审计与 `grounded_receipts` 回执在
  `commitGroundedCompletion` 的单一事务中提交，打开时按 `interactionId`
  双向校验配对（指纹一致性一并校验）；本地弃答（`local_abstention`）不产生
  审计，其回答从 requestId 可完全重算，打开时逐条重验，不能用于隐藏真实出站。
- 回执自绑定：workspace/scope/askedAt/问题与上下文与回答摘要/来源
  （`mind` / `mind_abstention` / `local_abstention`）/interaction/指纹/事件日志
  头（sequence+digest）/入选策略与排除直方图全部入回执并受打开时校验约束。
- 共享线程残余：同一 Workspace 的全部 Grounded Recall 共用一条
  `conversation` 会话，历史轮次的上下文对 Mind 可见。回执记录
  `aliasHistoryFingerprintBefore` 标注线程位置；`contextSha256` 只证明本轮注入
  内容。该残余已在 LIMITATIONS 公开，Step 12 对账负责观测漂移。

## 真实调用入口（scripts/live-minds.ts）

- `doctor`：只读 GET（Mind 详情 + Cognition 余额 + 本地库状态与预检），按
  Adapter 的真实前置条件逐项断言，0 Cognition 消耗；余额为 0 时同时提示
  "真实耗尽"与"SDK 0.1.3 把 /credits 形状漂移强制为 0"两种可能。
- `capture-once` / `recall-once`：仓库中仅有的消耗 Cognition 的入口。门禁
  顺序：环境解析（API Key 只验存在，不读值）→ 悬挂 STARTED 交互必须逐一
  `--acknowledge-dangling` → 以审计表为准的持久化每日上限 →
  `--consent-cognition-spend`；recall 额外在装配上下文后打印出站清单
  （记忆数量/ID/字节数/精确 payloadSha256），要求 `--consent-memory-egress`
  对该哈希明示同意后才铸造出站批准。调用前后各读一次余额并报告差值。
- 失败渲染只输出 code/status/固定补救文本，绝不输出 error cause、堆栈、
  Prompt、回复或 Mind 账户对象（BuilderMind 含 email/钱包地址）。
- 门禁逻辑位于 `packages/controller/src/live-gates.ts` 并被离线单元测试覆盖；
  脚本本身不进入 `pnpm check`。

HTTP 传输只在 `packages/minds-adapter/src/http-client.ts` 出现（第一方实现，
ADR-003）；其余实现依赖 Continuum 自有 Port。API Key 只允许由服务端环境变量
`MINDS_BUILDER_API_KEY` 读取，不得进入 Web、Git、日志、回执或测试夹具。

## 当前本地证据

- Adapter 合同测试（数量以生成的 STATUS.md 为准）覆盖 Alias 隔离、出站批准、
  Kill Switch、预算、禁用、JSON/ID 验证、SSE/History 路径、401、429、超时、
  调用审计、Capture 深度验证、Grounded Nonce 回显与四类诚实违规（含 FAILED
  记账保留 `replySha256`）。第一方 HTTP 传输另有独立合同测试：认证头、错误
  映射、409/502 重试节奏、`/credits` 漂移与真零可区分、会话回退、消息清洗、
  SSE 帧解析／跨块重组／回复判定、History 轮询回退与超时后至少一次检查。
- SQLite 审计桥把 STARTED/FAILED/REJECTED 记录保存在只追加表中；capture 与
  conversation 的 COMPLETED 只能经由各自的原子提交进入，指纹去重按任务作用
  域（capture 全局去重；conversation 依赖 Nonce 保证指纹天然互异）。
- Step 7 Controller 的本地集成测试贯通 Minds Client Port、Adapter、SQLite
  Audit Sink 和 Capture Controller；Step 9 Controller 的 35 项测试贯通快照
  装配、防火墙过滤、字节预算入选、本地/Mind 弃答、回执配对、重启重放、
  身份漂移失败关闭与真实调用门禁。
- 2026-08-06 完成首次真实平台合同验证（见下节）。

## 真实平台合同证据（2026-08-06 首次连接）

经用户明确授权后，通过 `scripts/live-minds.ts` 对真实 Mind「Diel」完成了
完整闭环：`doctor`（只读就绪断言通过，余额 30.10）→ 首次 capture 被 Mind
以人格身份合理拒绝（"我不认识 Continuum…先不动"）→ `introduce` 发送操作者
签名的介绍与长期授权，Mind 确认并记录为 tenet/covenant → capture 成功
（候选 Quote/Offset 逐字正确，UTF-16 0..28）→ 本地人工审批激活 → 首次
Grounded Recall 成功：Nonce 逐字回显、只引用唯一已验证记忆、`partial`
不确定度并主动列出 `unsupportedClaims`（引用记忆未覆盖的部分）→ 同
requestId 重放返回 `replayed` 零消耗 → 重开数据库全部配对校验通过。

平台真实行为与文档的偏差（均已修复或披露）：

1. **回复以 HTML 传输**：`<p>`/`<pre>` 包装、实体转义。`parseSingleJsonReply`
   已把 HTML 视为传输框架剥离；周围散文仍然拒绝。
2. **`/histories` 实际为最新在前**（CLI 文档写 oldest-first），且 SDK 的
   `getLatestHistoryFingerprint` 助手共享了错误假设。Adapter 已改为本地采样
   最大指纹水位线，SSE 与恢复路径都只接受严格新于水位线的回复；无新回复
   诚实超时。此缺陷曾在真实环境把上一轮回复错误归因给新 Prompt。
3. **回复延迟 ~90—200 秒**（minimax-m3）：等待上限已提高到 280 秒。
4. **计费异步入账**：余额在无新回复时仍会下降（此前回复的滞后入账），
   单回复实测扣减从 0.000016 到 0.695 不等；Mind 自述的"runway"与
   `/credits` 余额单位不可直接换算。对账属 Step 12。
5. **持久 Mind 的同意模型**：Mind 不是无状态函数。未经引荐的合同载荷会被
   人格化拒绝——这验证了产品论点，也确立了 `introduce` 握手为正式协议步骤。
   授权文本随 `introduce` 子命令固化在脚本内；Mind 侧记录为长期 tenet。
6. **迟到回复不被收养**：超时后才到达的有效回复留在线程里，不会被后续
   调用采用（水位线保证不误归因）；重新提问是新的消耗。已知残余。
7. 传输层偶发 `network_error`（status 0）瞬断，重试即可；全部发生在只读
   GET 或发送前，未造成任何双重消耗。

首次连接同时修复了一个环境类缺陷：`.zshrc` 中的 Key 值跨行导致尾部换行
混入 HTTP Header；`createMindsClientFromEnvironment` 现在会 trim。

## 已知限制与许可风险

- 真实平台合同已于 2026-08-06 验证一次（见上节），但真实 401/429、SSE 长连
  接中断恢复、余额与响应形状的长期漂移仍未覆盖。传输层换为第一方实现后，
  线协议由离线合同测试与真实只读 doctor 复验共同背书；付费路径的再闭环随
  下一次真实调用完成。
- 许可门禁已按 ADR-003 关闭：依赖树中不再有任何 `UNLICENSED` 第三方代码。
  厂商 SDK 已整体移除，替换为第一方 HTTP 传输；线协议事实（端点、字段名、
  重试节奏）不受版权保护，且实现未复制厂商源码。Diel 由所有者本人构建，
  其使用授权由所有者于 2026-08-06 明确确认。
- Continuum 无法读取、逐条修改或证明删除 Minds 内部原生记忆，只能观察输出。
- 完成审计与 Validated Extraction 已并入同一事务（Step 7.5 原子交接），
  "审计已存而结果丢失"的窗口已结构性关闭并由打开时校验强制。仍然存在的
  诚实残余是：回复已在平台侧产生、但进程在原子提交前终止时，本地只留下
  悬空的 STARTED 记录，重试会再次消耗 Cognition。该残余源于远端计费与本地
  事务无法共享原子性，且官方 `sendMessage` 没有幂等键；平台侧用量可通过
  `cognition/usage` 端点事后对账（Step 12 范围）。
- 官方平台自 0.1.2/0.1.3 起还提供 Skills/Apps equip、Bazaar 目录、Circles
  管理、附件与 Artifact 回传、`cognition/usage(-by-tool)` 端点。当前 Adapter
  刻意不覆盖这些面：equip/Circles 属于账户管理操作（受全局账户保护约束），
  附件与用量对账分别属于未来 Source 扩展与 Step 12 对账；接入前须逐项立约。
