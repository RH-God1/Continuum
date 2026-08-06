# @continuum/reconciliation

对比 Minds **可观察的**原生召回行为与 Continuum Verified Memory，并对账平台
Cognition 用量。不宣称能够读取、删除或控制 Minds 内部记忆。

已实现（Step 12）：

- `recall-reconciliation.ts` — 置换环路的本地半环（ADR-002）：
  `classifyNativeRecall`（v1 保守分类器：规范化逐字包含判定；蕴含关系本地
  不可判定，判不了就 UNTESTABLE，绝不猜）→ 非权威
  `ReconciliationObservation` → 分歧时的类型化纠正简报
  `buildCorrectionBrief`。live 半环（真实探针）在
  `live-minds.ts displacement-probe`，受消耗同意门禁。
- `usage-reconciliation.ts` — `buildCognitionUsageReport`：本地审计轨迹
  （按任务的完成数、悬空 STARTED、余额观察）对照平台 usage 行；平台计费
  异步入账，报告明示归因边界，不做结算断言。

```bash
pnpm --filter @continuum/reconciliation test
```
