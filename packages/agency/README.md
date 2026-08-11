# @continuum/agency

确定性智能体引擎。这个包是纯计算：给定已登记的声明与当前状态，推导出裁决上限、
上下文切片、计划状态、授权结论、影响传播与可靠性统计。

**它不写任何东西。** 所有持久化都由 `@continuum/storage-sqlite` 经
`@continuum/controller` 的 Proposal Gate 完成。这条边界是刻意的：推导可以随时
重跑并得到同样的结果，因此门可以重新推导并拒绝与自己结论不符的提案。

| 文件 | 职责 |
|---|---|
| `src/constraint-graph.ts` | 解析生效约束，得出裁决上限（只收紧，永不放宽）；同时输出 `advisory` 与 `excluded` |
| `src/context-compiler.ts` | 编译一个座席应当看到的世界切片，含预算裁剪与显式省略提示 |
| `src/planning.ts` | 目标／任务的依赖图、环检测与完成状态推导 |
| `src/delegation.ts` | 给定授权与**已消耗用量**，判断某能力对某主体是否被准入 |
| `src/impact-graph.ts` | 沿已登记的边传播纠正，产出修复提案 |
| `src/reliability.ts` | 双向能力可靠性：拒绝、作废与未执行同等计数 |

## 用量从哪里来

`resolveDelegation` 接受 `usesByGrantId`，它自己不数。唯一权威的数法是
`store.delegationUsesByGrantId()`——**预留**计数，不是已结算回执计数。回执要到
结算后才存在，按回执计数会让一次已预留未结算的用量读作 0，于是调用方放行一个
存储层随后拒绝的能力。调用方（门的 policy context、桌面的能力清单）曾各自
按回执计数，本轮已统一。

## 边界与限制

- 约束的机器可判定部分只有 `verdict_cap` 与 `declarative_only`，更细的条件表达式
  尚未实现（`docs/LIMITATIONS.md` 第 28 条）；
- 影响图只包含被显式声明的边，不自动发现隐式依赖（第 29 条）；
- 上下文编译器的预算裁剪按 ID 排序保留，没有相关性排序（第 31 条）；
- `CapabilityReliability.userCorrections` 已从指向 `action` 的 RepairProposal 推导，并按
  动作保存的 capabilityId 归属；所有者未在 Continuum 中提交修复提案而直接在外部
  手工纠正的结果仍不可见（第 30 条）。

## 测试

`corepack pnpm --filter @continuum/agency test`
