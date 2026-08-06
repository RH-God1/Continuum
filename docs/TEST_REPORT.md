# Continuum Test Report

> status: STEP_9_GATE_PASSED_AND_LIVE_CONTRACT_VERIFIED_ONCE
> environment: macOS, Node v24.16.0, pnpm 11.9.0（corepack 按 `packageManager` 固定解析）
> recorded_at: 2026-08-06

## 真实平台合同记录（2026-08-06，用户明确授权）

| step | command | 真实网络效果 | 结果 |
|---|---|---|---|
| 发现 | SDK `listMinds`（只读 GET） | 无消耗 | 唯一 Mind「Diel」（minimax-m3, enabled） |
| 就绪 | `live-minds.ts doctor` | 只读 GET | ready；余额 30.10；预检 0/8 |
| 首次 capture | `capture-once` | 1 次回复 | 失败（预期外形态）：Mind 人格化拒绝未引荐系统，HTML 散文 → `PROTOCOL_INVALID`，FAILED 审计留 `replySha256` |
| 授权握手 | `introduce` | 1 次回复 | Mind 确认四条规则并记录 tenet；瞬断导致本端未等到 ack，经只读 history 复核确认送达 |
| 重试 capture | `capture-once` | 1 次回复（迟到 ~200s） | 超时+误归因暴露水位线缺陷 → 当日修复（详见 MINDS_PROTOCOL） |
| 第三次 capture | `capture-once` | 发送前瞬断 | `UPSTREAM`，零消耗、零线程污染 |
| 第四次 capture | `capture-once` | 1 次回复 | **成功**：候选 Quote/Offset 逐字正确（UTF-16 0..28），原子提交，`mem_8c2fab56…` pending_review |
| 人工审批 | `review --approve` | 无网络 | active v4，冲突准入通过 |
| recall 清单 | `recall-once`（无 egress 同意） | 无消耗 | 出站清单：1 条记忆 / 619 字节 / 精确 payloadSha256，退出码 3 |
| 首次 recall | `recall-once`（双同意） | 1 次回复 | **成功**：Nonce 逐字回显、引用唯一记忆、`partial` + 主动 `unsupportedClaims`，回执 `gcr_ba339847…` 原子入库 |
| 重放 | `recall-once`（同 requestId） | 零消耗 | `replayed`，零 Provider 调用 |
| 重开校验 | `doctor` | 只读 | live 库 READ_WRITE：哈希链 + 双配对不变量 + 回执序列全部通过 |

Cognition：起始 30.10 → 结束 12.76（计费异步入账，单回复实测扣减 0.000016—0.695 不等；对账属 Step 12）。每日上限 8 未触顶；无悬空 STARTED 遗留。

## 最终门禁

| command | exit_code | passed | failed | skipped | scope | result |
|---|---:|---:|---:|---:|---|---|
| `pnpm check` | 0 | 115 required paths + 3 verifiers + 143 tests + 6 package typechecks/builds | 0 | 0 | Step 1—9 root gate（含 live 缺陷回归） | PASS |
| `node scripts/verify-diel-extraction.ts` | 0 | 5 byte-identical files | 0 | 0 | frozen `3be8d24...` evidence versus Vendor tree; source repository read false | PASS |
| `pnpm --filter @continuum/diel-memory-kernel test` | 0 | 4 files / 27 tests | 0 | 0 | original SHA-256 tests, export seam, digest contract, event journal | PASS |
| `pnpm --filter @continuum/contracts test` | 0 | 1 file / 18 tests | 0 | 0 | Source, Proposal, Memory, Evidence, Grounding（Nonce/自绑定回执/来源三态）, Simulation, Reconciliation, Conflict Resolution Outcome schemas | PASS |
| `pnpm --filter @continuum/memory-domain test` | 0 | 1 file / 14 tests | 0 | 0 | evidence, state machine, CAS, conflict candidate, Simulation and Recall rules, grounded nonce/abstention/honesty/summary/selection | PASS |
| `pnpm --filter @continuum/storage-sqlite test` | 0 | 1 file / 20 tests | 0 | 0 | persistence, replay, atomicity, integrity, atomic capture completion, atomic grounded completion + local abstention + reopen pairing + deletion detection, planned appends, conflict admission assertion | PASS |
| `pnpm --filter @continuum/minds-adapter test` | 0 | 1 file / 22 tests | 0 | 0 | local Minds protocol, deep capture validation, grounded nonce echo + honesty violations, completion handoff, HTML transport framing, freshness watermark（silent-Mind misattribution regression）, recovery ordering, controls, failure mapping | PASS |
| `pnpm --filter @continuum/controller test` | 0 | 2 files / 35 tests | 0 | 0 | Step 7 capture, Step 7.5 crash-window recovery, Step 8 conflict admission and all four resolutions, Step 9 grounded recall（10 tests）+ live gates（3 tests） | PASS |
| `node .agent-tmp/CONTINUUM-STEP-7-5-AND-8-20260806/smoke-step8.mjs` | 0 | built dist artifacts, file-backed store | 0 | 0 | capture → approve → conflicted → SUPERSEDE → restart replay; 13 events; pairing verified | PASS |
| `node .agent-tmp/CONTINUUM-STEP9/step9-smoke.mjs` | 0 | built dist artifacts, file-backed store | 0 | 0 | capture → approve → grounded answer → reopen（配对 verified）→ replay（0 provider calls）→ out-of-scope local abstention（0 provider calls）；2 receipts | PASS |
| verified external baseline manifest comparison | 0 | 373 source files / 373 backup files | 0 | 0 | pre-mutation external recovery point `CONTINUUM-BASELINE-20260805-163818-f64be252`, per-file SHA-256 | PASS |

每个实现包在上述最终 `pnpm check` 中分别执行 `typecheck → test → build`；六个
包均退出 0。测试总数为：根级 7 + Kernel 27 + Contracts 18 + Domain 14 +
Storage 20 + Minds Adapter 22 + Controller 35 = 143。

历史说明：Step 7 轮次的 108/108 与 Step 7.5+8 轮次的 120/120 门禁及早期
frozen-lockfile 离线安装证据仍然成立，见本文件既往版本描述。Step 9 未新增
外部依赖，未执行 `pnpm install`。

## Step 9 验证范围

- 请求身份幂等：同 requestId 精确重放返回 `replayed`；workspace／question／
  scope 任一漂移以命名字段失败关闭；重放附带过期记忆注记（supersession 后
  重放标注被替代记忆）。
- Nonce 回显绑定：Adapter 与 Controller 双层独立校验；错误 Nonce、越界引用、
  跨 Workspace 审计、九字段审计-回执不一致各有负向测试；Controller 拒绝以
  FAILED `CONTROLLER_REJECTED` 记账。
- 诚实规则单点化：零引用回复必须 `high` 且记为 `mind_abstention`；
  `unsupportedClaims` 非空拒绝零不确定度；Adapter 端四类违规以
  `HONESTY_VIOLATION` FAILED 记账并保留 `replySha256`。
- 防火墙与装配：单事务快照；rejected/pending 记忆进入 prohibited 集与排除
  直方图；scope 过滤触发本地弃答（零 Provider 调用、零 Cognition）；字节预算
  截断至零时失败关闭并命名预算。
- 存储配对：`commitGroundedCompletion` 与 `saveLocalAbstentionReceipt` 的
  committed / already_committed / superseded_by_prior（先提交者赢）/ 身份漂移
  失败关闭；重开后按 interactionId 双向配对 + 回执序列连续性 + 规范弃答重算；
  物理删除回执行触发只读完整性失败。
- 完整性门：事件字节被篡改的库重开后 recall 直接拒绝（不装配、不调用、
  不落盘）。
- 真实调用门禁（离线验证）：环境解析失败关闭、悬挂 STARTED 确认、持久化
  每日上限、出站清单 payloadSha256 绑定；`scripts/live-minds.ts` 本身不进入
  离线门禁，也从未被执行。

## Step 7.5 + Step 8 验证范围

- Adapter 不再持久化 COMPLETED：正常回复返回 `completedAudit` 交接对象，审计
  Sink 只收 STARTED/FAILED/REJECTED；针对 COMPLETED capture 直写的存储守卫有
  专门负向测试。
- 深度输出验证前移：Quote/Offset 漂移、重复 Candidate、假 Source ID、
  Simulation 候选在 Adapter 内以 `PROTOCOL_INVALID`/FAILED 记账，不产生
  COMPLETED。
- `commitCaptureCompletion` 单事务提交审计+提取：committed / already_committed /
  跨 Interaction 指纹冲突 / 指纹不一致 / 索引漂移各有断言。
- 打开时双向配对校验：人为删除提取或删除完成审计后重开，均进入
  `READ_ONLY_INTEGRITY_FAILURE` 并给出精确原因。
- 崩溃窗口模拟：在原子提交与事件批量之间注入崩溃后重试，恢复走缓存路径，
  Extractor 不被第二次调用，重开后配对校验通过。
- 审批冲突准入：无矛盾激活不变；有矛盾转 `conflicted` 并写入整组冲突
  （多冲突用例覆盖 2 条 Active 同时冲突）；先批准者赢，后批准者进入冲突集
  （不变量 9 的顺序化语义）；精确重试幂等，竞争审批仍然失败。
- 存储层准入断言：绕过 Controller、直接通过 `planDomainEvents` 追加会造成
  两条矛盾 Active 的事件批被整体回滚。
- 四种裁决全部经过真实事件链验证：KEEP（拒候选、旧记录不动）、SUPERSEDE
  （候选激活、全部仍活跃冲突对象 superseded 并回链）、MERGE（人工陈述落为
  `manual` Source，新记录带 `supersedes` 与完整证据链）、SPLIT（严格后代
  Scope 校验，含两个负向用例）；SUPERSEDE 用例含文件重开重放。
- 裁决与冲突集外 Active 的矛盾失败关闭（检测后新增 Active 的用例）。
- 裁决精确重试从持久化 Outcome 重建结果；换 Request ID 的二次裁决失败。

## Step 7 验证范围

Controller 测试真实使用 SQLite Store 和领域状态机，不以固定成功响应代替业务
路径。已验证：

- 原始 Source 先写入只追加事件；
- Proposal 必须绑定真实 Source ID；
- Quote 与 UTF-16 Code Unit Offset 必须逐字符吻合，包含 Quote 前有 Emoji 的用例；
- Mind 额外返回 `status: active` 会被严格 Schema 拒绝；
- `modelConfidence` 不进入 MemoryRecord，也不参与转换；
- 多 Candidate 全部预验证，任一失败只保留 Source，不产生部分 Memory；
- 重复 Candidate 与 Capture 中的 Simulation 失败关闭；
- Proposed → Evidence Bound → Pending Review 由 Controller 执行；
- Pending Review → Active/Rejected 只能由 Human Decision 执行；
- 同一 Capture/Approval 精确重试不增加事件；Request ID Payload 漂移被拒绝；
- 竞争审批只有首个成功；
- 关闭并重开数据库后，Validated Extraction 和 Active 状态可以恢复，不再次调用
  Extractor。
- 本地 Minds Client Port → Verifiable Adapter → SQLite Audit Sink →
  MindsBackedCaptureExtractor → Controller 已在一个集成测试中贯通，并产生 STARTED、
  COMPLETED、Validated Extraction 和四个权威事件；该 Port 是测试 Double，不是网络。

SQLite 新增测试还覆盖最多 256 个事件的单事务批量追加、后续事件失败时全量
回滚、Minds 完成回执的持久化 Reply Fingerprint 去重，以及辅助审计／缓存摘要
篡改后全库进入 `READ_ONLY_INTEGRITY_FAILURE`。进一步负向测试确认 Source Actor
必须等于 Source Author，且只篡改 Minds 审计 Workspace 索引、保持 Canonical
Record 不变也会在重启校验时失败关闭。

Minds Adapter 的本地 Port Double 测试覆盖 Alias 隔离、完整 Schema Prompt、
出站批准、Kill Switch、本地频率、Mind Disabled、Cognition Floor、SSE 正常回复、
History Recovery、无效 JSON、假 Memory/Source ID、重复 Reply、401、429、Timeout
和审计记录。它们证明本地合同与失败行为，不证明真实平台当前可用。

## 发现并修复的问题

1. Adapter 首轮 15 项测试中 12 项失败：Zod `toJSONSchema` 结果包含非普通的
   `~standard` 属性，Diel Strict JSON 正确拒绝。修复方式是在进入 Canonical
   Prompt 前执行 JSON materialization；随后 15/15 重跑通过。
2. SQLite 辅助层首轮类型检查拒绝带可选 `modelConfidence` 的 Proposal 作为
   `JsonValue`。修复为输入边界接收 `unknown`、立即 Strict JSON clone，并把读取
   记录继续收窄为 `JsonValue`；15/15 重跑通过。
3. 审查发现 `validated_extractions` 若外键指向可删除重建的 `source_events`
   投影，会阻断完整 Replay。移除该派生外键，保留写入时 Source/Workspace 显式
   验证；投影重建和重启测试通过。
4. Controller 竞争审批负向测试首次捕获的真实错误比断言更底层。Controller
   增加明确的 stale/completed-decision 错误边界，当时 14/14 重跑通过；加入
   Adapter/SQLite 联合测试后的最终结果为 15/15。

没有删除失败测试，没有弱化 Quote、状态机、哈希、幂等或审批守卫。

## 本轮（Step 7.5 + 8）发现并修复的问题

1. 实现中自审查发现：最初的审批幂等快路径按"版本+1 且状态一致"判定重试，
   会让携带不同 Request ID 的竞争审批被静默当作成功。改为按确定性 Operation
   ID 在事件日志中核对"同一请求确已完成"，竞争审批恢复为显式失败；既有
   负向测试随后通过。
2. 缓存恢复路径最初错误地要求重新提供完成审计；改为专用的
   `parseCachedCaptureExtraction`（缓存行本身由原子提交保证配对，重开校验
   兜底），并保留 Proposal/Receipt 复验。
3. Dist 烟雾首跑失败：期望事件数写错（12，实际正确行为是 13：两条捕获链
   4+4、首批准 1、冲突检测 1、裁决 3）。系统行为正确，修正断言后通过；
   失败与修正均如实记录。
4. 各包 workspace 通过 `dist` 相互解析，新增导出需按依赖序重建后再
   typecheck；本轮按 contracts → domain → storage/adapter → controller 顺序
   重建，全部通过。

## 边界与外部副作用

- 结构门禁检查 109 个正式路径。
- 仓库门禁确认独立 Git 根、无 Submodule、无符号链接、无仓库外本地依赖、
  Runtime 不读取 Diel 私人路径。
- Diel 抽取门禁确认 5/5 Vendor 文件字节一致，并报告
  `source_repository_read: false`。
- 未调用真实 Minds、未读取或输出 API Key、未消耗 Cognition。
- 未启动 API/Worker/Web，未部署，未提交、暂存或推送 Git。
- `pnpm install --offline --frozen-lockfile` 验证当前锁文件能从现有安装／缓存状态
  解析；本阶段没有在全新、空 pnpm Store 中重做安装，因此不能称为当前依赖的
  完全无缓存安装证明。

## 尚未测试

- Minds Live Contract、真实 SSE 中断、401/429、余额与平台输出漂移；
- Grounded Recall、Continue Work、Commitment、Reconciliation（Step 9—12）；
- API、Worker、Web UI 和完整用户端到端；
- 操作系统突然断电、网络文件系统、跨进程高负载、Schema Migration；
- 部署持久卷、重新部署恢复、监控、回滚和生产安全；
- 官方 Minds SDK 的公开再分发许可；
- 原子提交前进程终止导致的悬空 STARTED 与重复 Cognition 消耗的平台侧对账
  （本地已验证不会产生不配对的 COMPLETED；对账属 Step 12）。

`independent_review: not_performed`。本报告是同一执行主体的实现与自我审查证据，
不冒充第三方安全或发布认证。
