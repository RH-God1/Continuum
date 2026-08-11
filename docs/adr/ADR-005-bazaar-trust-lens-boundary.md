# ADR-005 — Bazaar Trust Lens 的候选能力尽调边界

> status: accepted_v0.1_and_extended_by_ADR-006  
> date: 2026-08-08  
> scope: `packages/bazaar-trust-lens`

## 决策

Continuum 增加 Bazaar Trust Lens，但将 v0.1 定义为 **Candidate Capability
Due-Diligence Layer**，而不是安全认证、漏洞扫描、Equip 决策器或运行时权限门。

本轮实现公开搜索、详情读取、规范化、六维能力暴露、Blast Radius、保守 signals、
证据账本、文本/JSON/独立 HTML 报告、可观察表面 fingerprint，以及两份本地报告的
delta。所有公开目录数据均为候选证据，不能成为 Continuum 权威记忆。

## 证据与修正

1. 官方文档将 Bazaar 浏览与需要 Builder 身份的 Equip 区分，因此公开读取和外部变更
   必须是两个不同边界。
2. 2026-08-08 的只读实测显示 App detail 可以暴露工具元数据，但 list/detail 的工具
   数量可能不一致；Skill detail 可能只有描述性字段。由此不能声称完整 Tool Schema、
   实际 OAuth scope、运行时行为或发布者身份已经验证。
3. 因此附件中的六维画像、Blast Radius、命名/声明范围不一致和透明度检查可以实现；
   “Risk Report”“SAFE”“恶意”“越权”及 0–100 分数不具备证据资格。
4. 附件提出的 Minds 个性化解释具有产品价值，但不能直接接到本轮确定性事实层：它需要
   新的 egress approval、结构化输出、用户上下文选择和付费 Cognition 边界。该方向是
   `VALIDATE_BEFORE_BUILD`，不是永久拒绝。
5. 自动 Equip 明确不进入 v0.1；它既违背附件的 MVP 排除项，也会引入真实账户变更。

## 不变量

- 固定官方公开 Bazaar 主机，GET-only，无 Builder API Key、Authorization 或请求体。
- 输出名称为 `Candidate Capability Report`；每份报告携带四条否定性免责声明。
- 观察、推断和未知必须分开；`NONE_OBSERVED` 不等于不存在，catalog tier 不等于安全。
- list/detail 矛盾不得静默覆盖；目录文本不得执行或形成 HTML 注入。
- fingerprint 只描述可观察目录表面，排除观察时间、endpoint 与热度。
- delta 只比较用户提供的两份报告，不声称自动历史、持久化监控或真实能力漂移。
- 本包不得调用 Equip、Minds 消息、Controller、SQLite authority path 或主 Web/API。

## 后续进入条件

- **Minds 个性化解释**：用户批准的上下文切片、egress receipt、固定输出 schema、成本上限、
  失败降级和“不得改写确定性报告”测试全部成立。
- **Skill 相似度**：公开或获授权的稳定合同能够提供 Skill→App→Tool 关系；没有这些字段时
  不输出伪精确百分比。
- **持久化漂移检测**：事件合同、采样身份、缺失响应语义、重放/纠正和通知批准边界先经独立
  设计审查；当前 fingerprint/delta 仅提供底层原语。

### 2026-08-08 修正

Minds 个性化解释的进入条件现已由 ADR-006 的选择性上下文、精确出站确认、固定输出
合同、预算／悬空调用门、SQLite v8 原子收据和“不改写确定性报告”回归满足。实现位于
Controller/API 组合层；本公开 Bazaar 包仍保持无 Key、GET-only、无 Minds 消息和无
Equip 的独立边界。真实 explanation 调用仍以服务端 Builder Key 为最后运行门槛，
不能用离线测试替代。

## 恢复

本模块是隔离的新包；恢复时解除根级检查接线并归档整个目录即可，不需要迁移或修改现有
SQLite 数据。任务前恢复点登记在根目录 `BACKUP_MANIFEST.md`。
