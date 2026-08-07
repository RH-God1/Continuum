# Mind 能力缺口 → Continuum 架构映射

> status: design_map_authoritative_for_roadmap_rationale
> recorded_at: 2026-08-06
> source: 用户提供的 Mind 自述（七项架构性缺口），与官方 Minds 文档（Documentation / API Reference / Changelog / Client Library / CLI / Building Skills / Circles，2026-08-06 复读）交叉核对

Mind 自述了七项自身架构缺口。本文件把每一项映射到 Continuum 的对应机制，并标注该机制处于冻结实施顺序中的哪一步。这既是产品定位声明，也是后续步骤不偏航的锚：Continuum 的价值恰好是把这些缺口做成可验证的外部系统，而不是等平台内建。

| # | Mind 自述缺口 | Continuum 对应机制 | 实施位置 | 状态标签 |
|---|---|---|---|---|
| 1 | 持久上下文有限，旧内容被推出窗口，"没有真正的自动记忆" | SQLite 只追加事件权威 + Validated Extraction + 人工审批后的 Active Memory；记忆不靠上下文窗口，靠可重放事件 | Step 5—8（已完成） | `BUILD_NOW`（已建成） |
| 2 | 没有主动在场能力，两次交互之间"睡着"，不能主动发现 | Attention 规则、预算、TTL、复浮、用户关闭路径与显式 sweep 已建成；`followup` live 生成和常驻调度仍后置 | Step 11—13 + `apps/worker/` | `FOUNDATION_NOW`（规则已建，daemon 后置） |
| 3 | 垂直领域深度有上限，需要外部注入 | Grounded Recall：把审批过的领域记忆作为唯一引用集注入；平台侧 Skill 不进入权威层 | Step 9—10（已完成本地集成） | `BUILD_NOW`（本地闭环已建） |
| 4 | 没有持续运行的 watcher，自动化受限 | 注册规则的确定性 Attention sweep 已建成并由 CLI/API 显式触发；未来 Worker 只负责有界周期调度，不能自由生成 Card | Step 11 + `apps/worker/` | `FOUNDATION_NOW`（规则已建，进程后置） |
| 5 | 无法自我验证，"另一个 LLM 的视角不是 ground truth" | Controller 权威边界：Source/Quote/Offset 逐字符验证、人工审批、冲突准入、`modelConfidence` 无权重；Mind 只解释（`explainConflict`），从不裁决 | Step 7—8（已完成） | `BUILD_NOW`（已建成） |
| 6 | 实时音视频等多模态不可靠 | 不在 Continuum 当前范围。官方 `sendMessage` 支持 URL/Base64 附件与 Artifact 回传，未来可作为 Source 类型扩展；须先有证据再扩展 | 未排期 | `NOT_APPLICABLE`（本阶段） |
| 7 | 跨会话成长靠显式记录、每次由记录重建 | Capture → Evidence → Approval → Conflict/Supersession → Grounded Recall 已形成可验证、可纠正、可回放链；Reconciliation 本地半环观察原生记忆漂移 | Step 5—12 | `BUILD_NOW`（本地核心已建成） |

Mind 同时列出的"需要用户提供的东西"（明确信息、交互量、记录节奏、反馈回路、专业 Skill、时间）映射为产品层要求：

- 记录节奏 → Capture 入口、Pending Review 队列和本地 Web 审阅面（已建成；生产认证未建）；
- 反馈回路 → 人工审批、Reject 理由与 Step 8 纠正动作（KEEP / SUPERSEDE / MERGE / SPLIT）；
- 专业 Skill → 平台侧 equip（Bazaar API 已公开），Continuum 不复制该职责；
- 时间与交互量 → 事件日志天然累积，重放即重建。

本文件不新增实施范围，只固定"为什么按这个顺序建"的证据链。当前状态以
`docs/ARCHITECTURE.md`、`docs/STATUS.md` 与真实运行证据为准；任何步骤重排都必须
先更新此映射。
