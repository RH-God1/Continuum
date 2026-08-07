# Continuum Capabilities

> GENERATED — do not edit. Source: `packages/controller/src/capabilities.ts`.
> Regenerate with `pnpm docs:capabilities` after changing the registry.

同一注册表同时驱动策略引擎的 gate 表与按能力展开的属性测试（ADR-002：
生成式清单）。裁决线格式为 ALLOW / CONFIRM_REQUIRED / SIMULATION_ONLY /
FORBIDDEN，由 效果域 × 所需批准者 × 可逆性 三条正交轴推导，污点封顶后附带义务。

| capability | effect domain | reversibility | approver | principals | taint cap | decision TTL | rate/day | dispatch |
|---|---|---|---|---|---|---|---|---|
| `memory.review.approve` | memory_authority | compensable | owner_human | human | CONFIRM_REQUIRED | 15m | — | gate |
| `memory.review.reject` | memory_authority | compensable | owner_human | human | CONFIRM_REQUIRED | 15m | — | gate |
| `conflict.resolve` | memory_authority | compensable | owner_human | human | CONFIRM_REQUIRED | 15m | — | gate |
| `source.capture` | external_egress | irreversible | owner_human | human | CONFIRM_REQUIRED | 15m | — | dedicated-flow |
| `recall.answer` | external_egress | irreversible | owner_human | human | SIMULATION_ONLY | 15m | — | dedicated-flow |
| `simulation.continue` | simulation | reversible | none | human, mind | — | 15m | 64 | gate |
| `simulation.promote` | memory_authority | compensable | owner_human | human | CONFIRM_REQUIRED | 15m | — | gate |
| `attention.emit` | attention | reversible | none | worker | SIMULATION_ONLY | 15m | 7 | gate |
| `attention.dismiss` | attention | reversible | none | human | — | 15m | — | gate |

## `memory.review.approve` — 批准候选记忆

把 pending_review/conflicted 候选提升为权威 Active 记忆（经冲突准入）。

- 义务：决策 TTL 15 分钟；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `memory.review.reject` — 拒绝候选记忆

把候选记忆置为 rejected 终态。

- 义务：决策 TTL 15 分钟；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `conflict.resolve` — 裁决冲突集

KEEP / SUPERSEDE / MERGE / SPLIT 四种人工整组裁决。

- 义务：决策 TTL 15 分钟；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `source.capture` — 抓取来源并提取候选

把 SourceEvent 出站给 Mind 提取记忆候选；出站批准绑定精确 Payload。

- 义务：决策 TTL 15 分钟；通知所有者
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `recall.answer` — 有依据回答

把已验证记忆投影出站给 Mind 生成 Nonce 绑定的有依据回答。

- 义务：决策 TTL 15 分钟；通知所有者
- 污点：external_untrusted 证据封顶 SIMULATION_ONLY

## `simulation.continue` — 创作延续（Simulation）

Step 10：在模拟空间生成延续草稿；永不触及权威记忆。

- 义务：决策 TTL 15 分钟；每日上限 64
- 污点：不敏感（本能力不消费证据内容）

## `simulation.promote` — 采纳模拟概念为候选记忆

Step 12：把一个明确选择的模拟概念送入 evidence_bound → pending_review；不直接取得权威状态。

- 义务：决策 TTL 15 分钟；确认必须携带渲染上下文哈希
- 污点：external_untrusted 证据封顶 CONFIRM_REQUIRED

## `attention.emit` — 发出注意力条目

Step 11：确定性 Worker 按注册规则发出 AttentionItem，受注意力预算约束。

- 义务：决策 TTL 15 分钟；每日上限 7；通知所有者
- 污点：external_untrusted 证据封顶 SIMULATION_ONLY

## `attention.dismiss` — 处理注意力卡片

Step 11：人类对卡片的 dismissed/snoozed/acted 生命周期动作。

- 义务：决策 TTL 15 分钟
- 污点：不敏感（本能力不消费证据内容）
