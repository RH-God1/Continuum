# ADR-001: Continuum 保持独立的治理词汇

> status: ACCEPTED（用户裁定原则，方案由本 ADR 固化）
> date: 2026-08-06

## 背景

Continuum 正在形成 gate / verdict / receipt / policy 一类治理机制。Diel 已经
形式化了一套相邻的不变量词汇（外部裁决、分级保证、失败关闭门）。悬而未决的
问题是：Continuum 采用 Diel 词汇并成为其首个参考实现，还是保持完全独立。
两套治理方言在同一批项目里漂移是最昂贵的结局，所以这必须是决定，不是漂移。

## 决定

Continuum **保持独立**。用户原则：Continuum 不是 Diel，它是为本次 Minds
黑客马拉松构建的独立产品；Diel 只是经代码级审计后选择性抽取能力、机制与
架构思想的来源，Continuum 不得成为换名或缩水的 Diel。

具体边界：

1. Continuum 的治理词汇以本仓库 `docs/` 与 `packages/contracts` 为唯一权威：
   `Proposal / PolicyDecision / PolicyVerdict / ExecutionReceipt / Obligation`。
   不引入 Diel 的术语、Schema 或运行时。
2. Diel → Continuum 只有一条单向通道：代码级抽取审计
   （`docs/DIEL_EXTRACTION_MANIFEST.md`）。概念借鉴不需要审计，但**命名**必须
   是 Continuum 自己的。
3. 防漂移手段不是统一词汇，而是**冻结边界**：两个项目互不引用对方的治理
   术语；若未来要convergence，那是一次显式的、双向评审的决定，落在新的 ADR。
4. 对应关系记录在案但不产生依赖：Diel 的"外部裁决"≈ Continuum 的
   `requiredApprover` 轴；"分级保证"≈ verdict 轴推导；"失败关闭门"≈
   Controller gate 的 fail-closed 语义。此表仅供人读，不生成代码。

## 后果

- Continuum 可以按黑客马拉松节奏自由演进治理合同，不受 Diel 版本牵制。
- Diel 若将来需要参考实现，需要独立评估，而不是默认得到 Continuum。
- 成本：概念上的重复劳动。接受，因为它买断了跨项目耦合。
