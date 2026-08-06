# Continuum 架构

> status: target_architecture_with_step_9_grounded_recall_verified

## 产品边界

Continuum 是独立 Web 产品。Diel 仅提供经代码审计后可选择性抽取的通用机制；Minds Adapter 已建立服务端合同边界，用于自然语言理解、生成和原生连续性；Continuum Controller 始终位于模型之外，负责验证、审批、冲突处理、来源约束和状态转换。

```text
Continuum Web
    |
Continuum API
    |
Continuum Controller ---- Worker
    |              |
    |              +---- Minds Adapter (server-only, local contract verified)
    |
    +---- Continuum Memory Domain
              |
              +---- Diel Memory Kernel (digest + event core verified)
              |
              +---- SQLite Event Store / Replay / FTS5 (unit verified)
```

## 组件状态

| 组件 | 分类 | 当前状态 | 说明 |
|---|---|---|---|
| 仓库身份与边界验证 | `FOUNDATIONAL` | `UNIT_VERIFIED` | 不允许运行时回读 Diel；当前根级负向/正向测试通过 |
| Diel 来源基线 | `REQUIRED` | `MODULE_SOURCE_FROZEN` | `3be8d24...` 只读；整仓锁缺口公开，不修改来源仓库 |
| Extraction Audit | `REQUIRED` | `PHASE_2_DIGEST_EVENT_VERIFIED` | 候选已分类；DX-001—DX-003 已按各自策略验证 |
| Diel Memory Kernel | `REQUIRED` | `EVENT_CORE_UNIT_VERIFIED` | SHA-256 与严格 JSON 来源可追溯；确定性摘要、Append/Replay/Restore 已验证；持久化由独立 Storage 包承担 |
| Contracts | `REQUIRED` | `UNIT_VERIFIED` | Zod v1：来源、候选、记忆、证据、审批、Grounding、Simulation、Commitment、Reconciliation |
| Continuum Memory Domain | `REQUIRED` | `UNIT_VERIFIED` | 证据入口、状态机、CAS、Simulation 隔离、冲突候选、Recall Firewall（含 evidence_overflow）、单点诚实规则、Nonce/规范弃答与字节预算入选策略 |
| SQLite Storage/Replay | `REQUIRED` | `UNIT_VERIFIED` | Node 内置 SQLite（Schema v2）；只追加事件权威、事务／批量原子投影、计划式事务内追加（planDomainEvents）、冲突准入断言、原子 Capture/Grounded 完成提交、本地弃答回执、打开时审计-提取与审计-回执双向配对校验、单事务 Grounded 快照读、FTS5、重放、篡改只读、冷复制恢复 |
| Minds Adapter | `REQUIRED` | `LOCAL_CONTRACT_VERIFIED` | 服务端、出站批准、预算/Kill Switch、SSE/History Recovery、Capture 深度输出验证、Grounded Nonce 回显与诚实规则（HONESTY_VIOLATION 保留 replySha256）；六任务 Alias（conversation 专属 recall，explanation 独立）；COMPLETED 审计交接而非自持久化；尚无 Live Test |
| Principal Gate（capabilities/policy/proposal-gate） | `REQUIRED` | `UNIT_VERIFIED` | ADR-002：泛主体信封唯一入口；确定性策略（画像×轴×污点）、决策重推导、TTL 过期、CAS 切片新鲜度、回执；操作者 CLI 已走同一代码路径 |
| Controller | `REQUIRED` | `STEP_12_SURFACE_VERIFIED` | Capture、证据绑定、审批冲突准入、冲突集裁决、人工纠正来源链、Grounded Recall、真实调用门禁、主体 Proposal 门（回执持久化+CAS+过期+污点）、Continue Work（stub/live Provider）、注意力台（规则 Worker/预算/排序）、本地采纳管线 |
| Live 入口（scripts/live-minds.ts） | `FOUNDATIONAL` | `LIVE_CONTRACT_VERIFIED_ONCE` | 2026-08-06 真实闭环一次（introduce 握手→capture→人工审批→recall→重放）；review 子命令经 Principal Gate 编译执行；门禁逻辑离线测试，脚本不入 pnpm check |
| Reconciliation | `REQUIRED` | `PENDING` | 只能观察外部行为，不宣称控制 Minds 内部记忆 |
| API/Worker/Web | `REQUIRED` | `PENDING` | 底层合同成立后实施 |
| Deployment | `REQUIRED` | `PENDING` | 必须验证持久卷、重启和重新部署 |

## 信任边界

1. 用户输入和 Minds 输出均为不可信输入。
2. Memory Proposal 不等于批准后的 Memory。
3. 来源 Quote 必须绑定真实 SourceEvent，不能由模型改写后继续冒充原文。
4. confidence 只描述模型自评，不授予批准权。
5. FTS5、缓存和当前状态投影是派生物；损坏后必须能从事件日志重建。
6. Continuum 不拥有或直接管理 Minds 的底层原生记忆数据库。
7. 没有真实合同测试和部署回执时，不得声称 Minds 或生产环境可用。

## 运行生命周期（目标）

配置检查 → SQLite 完整性检查 → 事件重放 → API/Worker 启动 → Capture → Proposal → 验证/审批 → Append Event → 派生索引更新 → Grounded Recall/Continue Work → 审计 → 停止 → 重启重放。

当前完成仓库级门禁、确定性摘要、事件核心、Zod 合同、领域守卫、SQLite 本地权威层、Minds 本地合同适配器、Step 7 Capture、Step 7.5 原子完成交接、Step 8 冲突/纠正编排与 Step 9 Grounded Recall（冻结顺序第 10 项）。已验证的持久路径是 Source Capture → 严格 Proposal/Receipt → 原子 COMPLETED+Extraction 提交 → Evidence → Pending Review → 审批冲突准入 → Active / Conflicted → 人工冲突裁决（KEEP/SUPERSEDE/MERGE/SPLIT，含人工纠正来源链）→ Grounded Recall（单事务快照 → 防火墙 → 入选 → Nonce 绑定回答 → 原子审计+回执 → 重放/弃答）→ Restart Replay；测试没有发出 Minds 网络请求。Step 10—12 已实现：Continue Work（stub 全环路真实库验证）、注意力台、127.0.0.1 API/Web 演示面、本地采纳管线、用量对账与置换环路本地半环。尚未实现：followup 的 live 生成、常驻 Worker 调度、部署生命周期（Step 13）。
