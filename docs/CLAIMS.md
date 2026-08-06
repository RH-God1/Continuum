# Continuum Claims

> updated: 2026-08-06

## 当前有证据支持

- Continuum 拥有独立 Git 根。
- 项目级规则明确禁止运行时依赖或修改 Diel。
- Diel 最新已提交来源身份已固定为 Commit `3be8d24...`、Tree `587604f1...` 和 617 个跟踪文件的 SHA-256 清单；这不是 Diel Release 声明。
- `platform-crypto` 的 4 个原始文件与 Diel `digest.ts` 已进入 Continuum Vendor 区，当前验证为 5/5 字节一致；来源仓库读取为 false。
- Diel 严格 Plain JSON 拒绝语义已由 Adapter 合同测试对比；Continuum 权威 Canonical JSON 改用不依赖 Locale/ICU 的 UTF-16 代码单元排序。
- 最小内存事件核心已通过 Append、Hash Chain、Payload/Event Digest、Operation/Event ID 冲突、Snapshot Restore、Replay、非确定性检测、冻结和篡改拒绝测试。
- Contracts 已提供可导入的 Zod v1 Schema（含 Conflict Resolution Outcome 交叉约束、Context Nonce、自绑定 Grounded Context Receipt 与来源三态），18/18 边界测试通过。
- Memory Domain 已提供证据专用入口、状态机、冲突候选、Capture 深度提案验证、Recall Firewall（含 evidence_overflow）、单点诚实规则、确定性 Nonce/规范弃答与字节预算入选策略，14/14 测试通过。
- SQLite Store（Schema v2）已提供文件型只追加事件权威、单事件／批量事务内派生投影、计划式事务内追加（planDomainEvents）、每次追加事务末尾的冲突准入断言、原子 Capture 完成提交、原子 Grounded 完成提交与本地弃答回执、打开时的审计-提取与审计-回执双向配对校验（含回执序列连续性与规范弃答重算）、单事务 Grounded 快照读、FTS5 Active-only 索引、逐 Workspace 重放、篡改只读模式，20/20 测试通过。
- 已验证完整本地持久路径：Source Capture → 原子 COMPLETED+Extraction 提交 → Evidence Binding → Pending Review → 审批冲突准入 → Active / Conflicted → 人工冲突裁决 → 关闭 → 重开 Replay。
- 已验证投影全删可重建、旧事件字节改变可检测、Writer Lock 无半写入、陈旧并发审批只有一条成功、checkpoint 后冷文件副本可恢复，以及配对破坏（缺提取或缺完成审计）在重开时失败关闭。
- Step 7.5 原子交接已实现并验证：Adapter 不再自行持久化 COMPLETED，改由 Controller 与 Validated Extraction 单事务提交；"完成审计已存而结果丢失"的窗口结构性关闭；崩溃模拟测试证明提交后恢复不需要第二次 Minds 调用。
- Minds Adapter 已实现官方 SDK 隔离、五类 Alias、隐私出站批准、预算／禁用／Kill Switch、SSE/History Recovery、严格 JSON/ID 验证、Capture 深度输出验证（Quote/Offset/去重/Simulation 前移为 FAILED）与完成审计交接；16/16 本地合同测试通过，没有真实 Minds 调用。
- Step 8 冲突与纠正已实现并验证：审批冲突准入（含多冲突集与检测后新增 Active 的失败关闭）、KEEP_EXISTING / SUPERSEDE_EXISTING / MERGE_INTO_NEW / SPLIT_SCOPE 四种人工裁决、人工纠正作为 `manual` SourceEvent 的完整证据链、supersession 回链与重启重放；Controller 22/22 测试通过。
- 存储层冲突准入不变量（不变量 9）在每次事件追加事务内强制执行，绕过 Controller 的直接追加同样会被回滚；该断言有专门的负向测试。
- Step 9 Grounded Recall 已实现并本地验证：请求身份幂等（workspace/question/scope 漂移失败关闭）、Nonce 回显绑定、单事务快照装配、Recall Firewall 过滤与排除直方图、确定性 scope-深度入选与自声明截断、字节预算不足失败关闭、本地弃答零调用零消耗、Mind 弃答三态来源、conversation 审计-回执同事务提交与按 interactionId 的打开时双向配对、Controller 独立复验（越界引用记 FAILED CONTROLLER_REJECTED）、重放处置标注与过期记忆注记、完整性失败先拒绝后装配；Controller 35/35 测试通过（含 Step 7/7.5/8 回归）。
- 真实调用门禁已离线验证：环境解析失败关闭（含 Cognition 地板必须为正的 SDK 形状漂移防护）、悬挂 STARTED 必须逐一确认、以审计表为准的持久化每日上限、出站清单绑定精确 payloadSha256；`scripts/live-minds.ts` 提供只读 doctor 与双重同意的 capture-once/recall-once，本回合未发出任何真实调用。
- 当前根级 7、Kernel 27、Contracts 18、Domain 14、Storage 20、Minds Adapter 16、Controller 35，共 137/137 通过；六个实现包的类型检查、构建和 5 文件抽取门禁通过（115 个结构路径）。
- 构建产物（dist，无 Vitest 别名）已通过 Step 8 端到端烟雾：capture → approve → conflicted → SUPERSEDE → 重开重放，13 个事件、配对校验 verified，退出码 0。
- 构建产物已另通过 Step 9 端到端烟雾：capture → approve → grounded answer → 关闭重开（配对校验 verified）→ 同请求重放（零 Provider 调用）→ 界外 scope 本地弃答（零 Provider 调用），2 张回执、退出码 0。
- 官方 Minds 文档（Documentation / API Reference / Changelog / Client Library / CLI / Building Skills / Circles / Account Setup）已于 2026-08-06 全量复读；SDK 固定版本 0.1.3 仍为 Changelog 最新（2026-07-19），协议记录已更新。
- 2026-08-06 经用户明确授权完成首次真实平台合同验证：真实 Mind「Diel」上 doctor 就绪断言、introduce 授权握手（Mind 确认记录 tenet）、capture 成功（Quote/UTF-16 Offset 逐字正确）、本地人工审批激活、grounded recall 成功（Nonce 逐字回显、单一引用、`partial` 不确定度并主动申报 `unsupportedClaims`）、同 requestId 重放 `replayed` 零消耗、重开数据库全部配对校验通过。真实回执与审计对保存于 live 数据库并已冷备份。
- 首次连接实测发现并当日修复三个真实缺陷：平台 HTML 传输框架（`<p>`/`<pre>`/实体）导致合法 JSON 被拒；`/histories` 实际最新在前且 SDK 水位线助手共享错误假设，导致静默 Mind 情形下把上一轮回复误归因给新 Prompt（已改为本地最大指纹水位线 + 严格新于水位线才接受）；`doctor` 异常路径曾裸打印错误堆栈（已统一固定字段渲染）。各有离线回归测试。
- 环境类缺陷一并修复：跨行 shell 导出的 API Key 尾随换行会破坏 HTTP Header，客户端构造已 trim。
- 较早阶段曾在独立临时 Git 根、无 `node_modules` 的环境中完成 frozen lockfile 离线安装；该结果早于官方 Minds SDK 依赖加入，不能冒充当前锁文件的干净环境复测。
- 构建后的 SHA-256 出口已用 4 个额外向量与 Node `crypto` 做差分并通过。

## 当前不能声称

- 完整 Diel Memory Kernel 已抽取；当前只完成最小通用事件核心；
- 操作系统断电耐久性、部署持久卷、跨进程压力或 Schema Migration 已验证（Schema v1→v2 无迁移路径，v1 库直接失败关闭——预发布状态下不存在已部署库）；
- 冲突裁决或 Grounded Recall 已有用户界面；当前只有 Controller 编程接口；
- Minds Live 已在生产规模验证：目前只有单 Mind、单 Workspace、单记忆、单人的一次完整闭环；并发、多记忆大上下文、SSE 中断恢复、真实 401/429、长期漂移均未覆盖；
- 引用支持度（被引记忆是否真的蕴含回答内容）可被本地验证；本地只能验证成员资格、Nonce 回显与自洽性；
- API、Worker、Web UI 已可运行；
- SQLite 数据已通过部署重启／重新部署恢复；
- Continuum 已部署、生产就绪或通过独立审查。
