# Continuum 当前限制

1. Diel 的两个来源证据都不是 Release 基线：较早候选的 V2 Freeze/Manifest 有缺口；最新逐模块来源的已提交 Lockfile 不自洽。
2. 方案 2 只允许按文件哈希和最小依赖闭包验证最新版 Commit，不能把模块通过扩张为 Diel 整仓通过。
3. 当前已完成严格 JSON、确定性 Canonical JSON、Event Envelope／Append／Replay／Restore，以及 SQLite Persistence、事务、投影重建与损坏只读门禁；尚未做真实突然断电、网络文件系统或跨进程高负载耐久测试。
4. Diel 根目录没有公开许可证文件，但所有者已于 2026-08-06 明确确认：Diel 由本人构建，Continuum 对其的审计提取与直接使用均获完全授权（ADR-003 记录该决定）。残余边界：该授权覆盖本项目的使用与提取；若未来要公开再分发 Diel 仓库本身，需所有者另行决定发布形式。
5. 外部备份根目录已配置为 `/Users/r/Backups/Continuum`，变更前基线已逐文件验证；SQLite 已完成 checkpoint 后冷文件复制和隔离重开验证，但这不是生产数据库备份策略或断电恢复证明。
6. Contracts、Memory Domain、SQLite、本地 Minds Adapter 合同、Step 7 Capture-to-Memory、Step 7.5 原子完成交接、Step 8 冲突／纠正、Step 9 Grounded Recall Controller、Step 10 Continue Work（stub 主体全环路已在真实数据库上验证；live Mind 生成路径已接线并受双同意门禁，尚未真实执行）、Step 11 注意力台（真实数据库上已发射并排序）、Step 12 API/Web（127.0.0.1 演示面，集成测试经纯 HTTP 走完整环路）、本地采纳管线、用量对账与置换环路本地半环均已实现。未实现：主动跟进（followup 草稿的 live 生成）、常驻 Worker 调度形态、部署（Step 13）。
7. 2026-08-06 已完成一次完整的真实平台合同验证（doctor → introduce 握手 → capture → 人工审批 → grounded recall → 重放 → 重开配对校验），但范围极窄：单 Mind、单 Workspace、单条记忆、单人操作。未覆盖：并发、多记忆大上下文、SSE 长连接中断恢复、401/429 真实路径、平台输出长期漂移。实测新增残余：平台计费异步入账（余额在无新回复时仍会下降，单回复扣减实测 0.000016—0.695 不等，Mind 自述 runway 与 `/credits` 单位不可换算，对账属 Step 12）；回复延迟 ~90—200 秒；超时后才到达的有效回复不被后续调用收养（水位线防误归因的代价），重新提问是新的消耗；传输层偶发瞬断 `network_error`。`/credits` 载荷形状漂移在第一方传输层（ADR-003）抛出 `credits_protocol_drift` 类型化错误而非静默强制为 0；正的 Cognition 地板仍保留为纵深防御。首次连接还确认：持久 Mind 会人格化拒绝未经引荐的合同载荷，`introduce` 握手（操作者授权 + Mind 侧 tenet）是协议的正式前置步骤，且该 tenet 的持续有效性依赖 Mind native memory，Continuum 无法本地证明——探针属 Step 12。
8. 部署目标与持久卷未选择；本地文件重启已验证，但部署重启和重新部署持久性未验证。
9. `independent_review: not_performed`。
10. 初始依赖安装中 `esbuild` 安装脚本触发过 npm 回退；日志无法证明该次回退没有网络访问。较早的无 `node_modules` 离线 frozen install 发生在 Minds SDK 加入前；此后 SDK 已于 2026-08-06 整体移除（ADR-003），当前锁文件只在现有安装／缓存状态下通过 `--offline --frozen-lockfile`，尚无当前依赖的空 Store 重装证据。
11. 已解决（2026-08-06，ADR-003）：原官方 SDK `@animocabrands/minds-client-lib@0.1.3`（npm 元数据 `UNLICENSED`）已从依赖树整体移除，替换为第一方 HTTP 传输 `packages/minds-adapter/src/http-client.ts`。仓库与锁文件中不再引用任何 `UNLICENSED` 第三方代码；线协议事实经本地审计提取，实现未复制厂商源码。残余：付费路径在新传输层上的真实再闭环随下一次授权的真实调用完成（只读路径已由 doctor 复验）。
12. Step 7.5 已把 Minds 完成审计与 Validated Extraction 并入同一事务，并在每次打开数据库时双向校验配对；"审计已存而结果丢失"不再可能。诚实残余：回复产生后、原子提交前进程终止只留下悬空 STARTED，重试会再次消耗 Cognition——远端计费无法进入本地事务，且官方 `sendMessage` 无幂等键；平台侧用量对账属于 Step 12。
13. Step 8 冲突守卫已接入审批路径并由存储层断言强制。仍存的裁决边界：若冲突检测之后又有同 Key 的新记录被激活，SUPERSEDE/MERGE/SPLIT 裁决会失败关闭并要求先处理对方（尚无环内自动重检测）；SPLIT_SCOPE 当前限定冲突集内恰有一条仍活跃记录；`active → retracted` 尚无 Controller 入口；冲突裁决没有 UI，只有编程接口。
14. SQLite 并发写采用 `BEGIN IMMEDIATE` + 5 秒忙等待，冲突时直接报错而不重试；当前定位是单进程产品内核，多写入方部署形态须由 API 层（Step 13）另行设计并验证。
15. Grounded Recall 的共享线程残余：同一 Workspace 的全部 recall 共用一条 `conversation` 会话线程，历史轮次注入的上下文对 Mind 的原生连续性可见；回执的 `contextSha256` 只证明本轮注入内容，线程位置以 `aliasHistoryFingerprintBefore` 记录。Nonce 回显绑定回复与请求，但不能阻止 Mind 从旧轮次改写措辞；漂移观测属于 Step 12 对账。
16. Grounded 回执的删除留痕边界：中间回执被删除会被序列连续性发现，`mind`/`mind_abstention` 回执被删除会被反向配对发现；但最后一张 `local_abstention` 回执被物理删除后没有独立留痕（与审计表的末行相同）。回执删除本身已被触发器与 Authorizer 双重禁止。
17. 重放路径返回持久化答案并以 `replayed` + 过期记忆注记标注；同一 requestId 永远得到同一答案（含弃答），询问新鲜状态必须换新 requestId。竞态下先提交者获胜，落败调用的 COMPLETED 不入库（留下悬挂 STARTED，与限制 12 相同的诚实残余，适用于 conversation 任务）。
18. Controller 拒绝 Provider 结果（越界引用等）时以 FAILED `CONTROLLER_REJECTED` 记账并保留 `replySha256`；该拒绝不写回执，重试将再次消耗 Cognition。引用支持度（蕴含关系）本地不可验证，只验证成员资格与自洽性；诚实规则只约束低引用高置信一侧，过度引用不可本地检出，已通过示例去引导化缓解。
19. Step 12 残余：(a) 平台 `cognition/usage` 端点对当前参数形状返回 Bad Request（live 实测 2026-08-06）；对账报告把平台半边标记为不可用并给出原因，本地半边（按任务完成数、悬空 STARTED、余额观察）不受影响。参数形状的线上探索是纯读操作，留待下次 live 会话。(b) 置换环路的 live 半环（真实探针 → 分类 → 纠正简报 → 复测 → 轮换）已接线于 `displacement-probe` 并受消耗同意门禁，尚未真实执行；分类器 v1 只做规范化逐字包含判定，蕴含关系本地不可判定（判不了即 UNTESTABLE）。观测记录当前随命令输出，不落库；持久化随首次真实执行决定形态。(c) API 面是 127.0.0.1 单进程演示边界：无认证层（回环绑定即边界）、与 CLI 并发写靠 BEGIN IMMEDIATE 5 秒忙等；多写入方部署是 Step 13。(d) live 三主体实验（stub / stateless / 持久 Mind 同题对比）与 stateless 对照臂仍未执行，等待所有者授权真实消耗。
20. Schema v3（2026-08-06，主体系统持久化）：gate_receipts／simulation_records／attention_events 追加不可改，attention_items 为可重建投影；v2→v3 迁移为纯增量，迁移前 live 数据库文件级备份 `22aeb545` 已登记。诚实残余：(a) 审阅／裁决路径的 gate 回执在权威效果提交之后单独追加——两者之间进程终止会留下"有事件、无回执"的窗口（权威真相始终在事件日志；开库校验不要求审阅回执配对）；模拟路径无此窗口（记录+回执+审计同事务）。(b) 延续提案的 CAS 切片覆盖整个创作切片（Scope 内 active+rejected+未决冲突），切片任何移动都会 `void_stale` 作废整批草稿——stub 重生成免费，live 重生成是新的 Cognition 消耗。(c) live 三主体实验与 stateless 对照臂尚未执行（等待所有者授权真实消耗）。
