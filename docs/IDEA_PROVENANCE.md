# Idea Provenance — Verifiable Agency Layer

> updated: 2026-08-10
> purpose: 防止“把已有东西改个名字当成创新”，也防止把外部来源的思路说成原创。

每个新组件都必须标注来源。分类：

- `continuum_original`：本仓库为解决自身暴露的失败模式而设计；
- `video_inspired`：来自所有者提供的 ERP AI 架构视频的概念，本仓库独立重写；
- `clean_room_derived`：概念来自外部，实现完全第一方，无运行时依赖；
- `minds_platform`：Minds 平台既有能力的集成；
- `industry_standard`：行业通用做法，无需归属；
- `session_derived`：本轮任务分析中新提出的。
- `owner_proposal`：所有者附件中明确提出的产品主张；实现前仍需证据复核与修正。

## 组件来源表

| component | origin | what is genuinely new | what is not new |
|---|---|---|---|
| Shared Action Plane（`action.request` + adapter registry） | `video_inspired` + `clean_room_derived` | 人类与 Mind 共用同一能力目录与同一道门；能力缺失时拒绝改写为“假工具” | “统一业务动作面”本身是视频提出的概念 |
| Go / No-Go 控制 | `industry_standard`（概念）→ 本仓库**已有** | **无新增**：现有 `ProposalGate` + `evaluateProposal` 就是该控制层。本轮只是扩展了它的输入 | 没有第二道门；发明第二道门会制造两套语义 |
| Agent Identity / Permission 分离 | `video_inspired` → `DelegationGrant` | 授权用**包含**而非重叠匹配 scope；按 effectDomain 限定需要授权的范围（模拟空间不需要授权） | 身份与权限分离是通用做法 |
| Intent Authority | `continuum_original` | 存储 `allowed` 与 `forbidden` 两侧信封 + scope，专门防止“X 受限”被读成“凡与 X 相关皆禁” | — |
| Constraint Graph | `continuum_original` | `does_not_override` 表达“许可不废止禁令”；排除项全部登记原因；上限只能收紧不能放宽 | 约束/例外建模本身常见 |
| Decision Ledger | `industry_standard`（ADR 传统）+ `continuum_original` | 保留被否决方案与否决理由；取代必须显式且与旧记录在同一事务内翻转 | 记录决策理由不是新事 |
| Context Compiler | `industry_standard`（概念）+ `continuum_original` | **排除审计**：被withheld的记录连同原因一起返回；自排除内容哈希可被回执绑定 | “编译上下文而非拼接历史”是通用做法 |
| Planning Engine | `industry_standard` + `continuum_original` | `done_verified` 在 schema 层就不可达，除非绑定验证记录；缺口区分 absent / gated | 目标—任务—依赖建模是通用做法 |
| Transactional Executor | `industry_standard`（saga/幂等）+ `continuum_original` | 尝试记录先于效果落地；`completion_unknown` 即使读回一致也不升格为成功 | 幂等键、补偿、重试是通用模式 |
| Outcome Verifier | `continuum_original` | execute 与 verify 必须是两条独立路径；成功结算与观察记录在同一事务内配对，开库双向校验 | “调用后再查一次”本身很常见 |
| Impact Graph + Repair Engine | `continuum_original` | 纠正传播保留到每个受影响节点的**路径**；已执行效果只标为候选，永不自动修改；截断显式上报 | 依赖图本身是通用结构 |
| Outcome Learning | `industry_standard`（成功率统计）+ `continuum_original` | **双向账本**：拒绝、作废、未执行的确认与失败同等计数，因此模型能报告“摩擦过高”而不只会要求更多谨慎；样本不足时明确拒绝下结论 | 记录工具成功率是通用做法 |
| Capability Gap Detector | `continuum_original` | `absent` / `gated` / `precondition_unmet` 三态；缺失能力导致拒绝执行而非伪造 | — |
| Behavioral CI | `session_derived` + `continuum_original` | 用**实际发货的**注册表与解析器跑固定场景，专门守护“纠正过一次的行为不会被下次重构悄悄撤销” | 回归测试是通用做法 |
| Bounded Worker | `industry_standard` | 停止latch、最小间隔、unref 定时器、错误上报而非抛出 | 常驻扫描进程是通用做法 |
| Minds Cognition Seat | `minds_platform` | 无变化 | — |
| Bazaar Trust Lens | `owner_proposal` + `minds_platform` + `session_derived` | 所有者提出六维画像、Blast Radius、signals、装备前尽调与个性化解释；实现经真实合同修正为“确定性公开报告优先 + 主动选择个人上下文 + 两步精确出站 + 结构化非权威 Mind 解释 + SQLite v8 原子收据”。无 Key GET-only transport、list/detail 矛盾保留、稳定 fingerprint、本地 explicit delta 与无脚本 HTML 仍是底层 | 不是原创安全扫描概念；不是运行时审计、自动 Equip、完整 Tool Schema、发布者验证或 AI 风险认证。真实 explanation 尚待服务端 Key 才能完成 live 证据 |
| Continuum Colophon | `owner_proposal` + `session_derived` + `industry_standard` | 所有者最终裁决 Colophon 为唯一 Creator 产品主线并提出 Contribution Capsule/Lineage；本轮把它收敛成模型外 Airlock、非公开 creator context 单调收窄、诚实的 Provider-unknown Disclosure Receipt、Gate Receipt 原子配对、边界变化只暂停未来 handoff、零上下文 recall 核对，以及 editorial Creator surface。`Policy-constrained Context Minimization` 是为避免“绝对最小化”过度声称而形成的本仓库精确定义 | 不是法律作者/版权认证；append-only event sourcing、content hash、人工审批和 provenance graph 是行业通用机制；不是 Witness、自动 Circle、自动发布、Provider 删除证明或付费 live Minds 流 |
| Colophon Seal Trust Core + Assurance Program | `owner_proposal` + `industry_standard` + `session_derived` | 所有者决定以交易对手共同确认、透明度锚、Supersession 与 Trusted Verifier 替换运营方中心信任核心，并保留 Claim Compiler/Proof Airlock/Audience/Leakage 外层；最终裁决再把 A/N/D/T/review 拆成正交轴，以 Reject Coverage Matrix、五类 provenance、朴素 Oracle、P1—P8、Checkpoint lifecycle、k-of-n 完整锚定 Receipt 和 disagreement quarantine 替换“第二 Verifier 一致即可”的简单逻辑。行业标准提供 SCITT/COSE Receipt、CT Merkle、RFC 3161 与 WebAuthn 原语；具体 v0.2 gate、控制边界去重、decision transcript 和 fail-closed 存储绑定是本轮工程实现 | 没有发明新密码学算法；没有声称 SCITT 合规；已实现本地实验 Bundle/Verifier/N2/N3/D2 路径，但没有现实 WebAuthn/Witness/外部 TS、D4/T2、独立审查、外部发布或生产批准 |

## 本轮明确**没有**发明的东西

诚实地说明这些，比夸大更有价值：

1. **没有新的门。** 视频里的 “AI Gateway” 在 Continuum 中早已存在（ADR-002 的
   Proposal Gate）。本轮扩展了它读取的事实（约束、授权），没有新增并行通道。
2. **没有新的风险引擎。** 风险等级仍由 `deriveCapabilityRiskLevel` 从既有维度
   推导，未引入第二套评分。
3. **没有远程能力。** Instagram 之类的发布能力**不存在**，也没有被伪装成存在；
   它们会成为 `CapabilityGap(availability: absent)` 记录。
4. **没有自动获取能力。** 采集流水线止步于 adapter 提案；能力注册表是代码，
   代码变更走代码审查，运行时不自我扩展。
5. **没有独立审查。** 本轮实现与自审查由同一执行主体完成（见
   `docs/CLAIMS.md` 的 `independent_review: not_performed`）。
6. **没有把目录浏览伪装成安全审计。** Trust Lens 只能描述公开返回的候选能力表面；
   真实 OAuth grants、租户策略、装备后行为、源码与发布者法律身份均未观察。
7. **没有自创并上线密码学。** Colophon Seal 已有本地实验 JSON/Ed25519/Merkle 实现、
   D2 语料和失败关闭门，但没有上线、外部发布或生产批准；SHA-256/Merkle/COSE/WebAuthn
   的存在不自动证明组合协议安全，规范审查与实现审查仍是两个分开的门。
