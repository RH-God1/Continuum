# ADR-008：Continuum Colophon 与 Contribution Airlock

> status: accepted_and_locally_implemented
> decided_at: 2026-08-09
> implementation_started_at: 2026-08-09
> local_implementation_verified_at: 2026-08-10
> product_line: `Continuum Colophon — Verifiable Lineage for Persistent Minds`

> trust_core_notice: 2026-08-10 的 ADR-009 已用交易对手共同确认、独立透明度锚和
> Supersession/Status 候选模型替换本 ADR 中可能被理解为对外证明核心的运营方日志
> 解释；本 ADR 继续权威描述已实现的 MVP、Contribution Airlock 和内部只追加谱系。
> 新核心仍是 `candidate_for_independent_crypto_review`，不是已实现能力。

## 1. 决定

Continuum 只建设一个参赛产品主线：面向创作者的 Colophon。Contribution Airlock
是 Colophon 的内嵌基础设施，不是第二个平行产品；完整 Memory Airlock 留到赛后。

固定一句话：

> Continuum Colophon turns every multi-Mind creative handoff into a minimal
> context capsule and an independently verifiable contribution record.

产品能证明的是：

`Machine-verifiable Observed Contribution Lineage`

产品不能证明或认证法律作者身份、版权归属、税务责任、收入分配权或 Provider 内部
保留/传播/删除状态。

## 2. 权威与信任边界

- SQLite 的 `colophon_lineage_events` 是 Colophon 谱系权威；项目页是可重建投影。
- 模型外 Controller 形成 Capsule、校验单调收窄、追加贡献观察和核对结果。
- Mind 可以创作、解释或回忆，但不能批准、争议、发布、删除或改写历史。
- Creator 的批准、争议、边界变更、复核和发布记录必须经过现有 Proposal Gate，绑定
  服务端渲染展示哈希，并和成功 Gate Receipt 原子提交。
- 每个 Mind 使用独立 Alias；Controller 只路由用户批准的 Capsule 或前一 Artifact，
  不依赖直接 Mind-to-Mind Circle API、Telegram 或未文档化参数。
- 本地人工交接只记录 `operator_mediated`，其 Context Lease 必须标记
  `not_enforceable_externally`；Provider retention 永远为 `provider_unknown`，传播为
  `unknown`。
- Proposal Gate 只证明 Continuum 内部的人类授权路径，不是交易对手控制凭据的独立
  密码学签名；本机 Journal Anchor 也不是独立 Transparency Receipt。未来 Seal 的
  角色权限、共同签名、外部锚定、状态与 Verifier 边界由 ADR-009 和安全规范约束。

## 3. 冻结合同

### 3.1 Contribution Capsule v1

必须包含：`recipientMindId`、`purpose`、`sourceArtifactHash`、`allowedTask`、
`minimalContext`、`excludedContext`、`userApprovedAt`、`leaseExpiresAt`，并增加
Workspace/Project/ID、Alias 和父 Capsule 摘要以支持隔离、路由和单调收窄证明。

`minimalContext` 保存实际披露内容；`excludedContext` 只保存 contextId、原因和替代
标签，不复制被排除的敏感原文。

### 3.2 单调收窄

父→子 Capsule 中，`creator_context` 且非 public 的私有 Atom：

1. 子集只能缩小；
2. 保留项摘要必须逐字节相同；
3. 被删除项必须留下 exclusion 条目；
4. 父 Capsule 已排除的 contextId 不得重新出现；
5. 新增的 `prior_artifact` 内容必须绑定子 Capsule 的 `sourceArtifactHash`。

该机制称为 `Policy-constrained Context Minimization`。它证明策略约束与私有上下文
不增，不声称找到了语义上的绝对最小 Prompt。

### 3.3 Disclosure Receipt v1

冻结字段：`disclosed_to`、`disclosed_at`、`content_hash`、`purpose`、
`retention_status=provider_unknown`、`propagation_status=unknown`；另带 Capsule、
Workspace、Project、执行标签和 egress mode。准备页面本身不写 Receipt；只有用户
确认精确人工交接后才追加。

### 3.4 Lineage Event v1

每个事件绑定 Workspace、Project、Proposal、Actor、时间、Project Sequence、前序
摘要和事件摘要。主事件：

- `created`
- `capsule_approved`
- `contributed`
- `derived`
- `approved`
- `disputed`
- `published`
- `boundary_changed`
- `future_handoffs_paused`
- `review_required`
- `review_resolved`
- `recall_reconciled`

`published` 只记录用户提供的外部发布观察，固定
`externalPublicationPerformedByContinuum=false`，不会替用户发布。

## 4. 状态机

```text
ABSENT --created--> active
active --contribution capsule/contributed/derived--> active
active --approved--> approved
approved --published--> published
active|approved|published|disputed --boundary_changed--> review_required
review_required --review_resolved--> prior state
active|approved|published --disputed--> disputed
any existing state --recall_reconciled--> unchanged
```

`review_required` 必须同时 `future handoffs paused`；过去的 Artifact、贡献、批准和发布
事件保持有效。Circle/权限/接收者边界变化不是谱系断链。

## 5. 召回核对

向同一 Mind 的新 Alias 提问时不注入旧贡献内容，记录 `contextInjected=false` 和 Prompt
摘要。Controller 只按 contributionId + outputArtifactHash 做保守比较：

- 全部精确匹配：`memory_match`
- 只匹配有效子集：`partial`
- 出现非账本 ID 或摘要冲突：`conflict`
- 无可判定内容或弃答：`unknown`

核对记录固定 `authoritative=false`。即使 Mind 自述错误，历史账本也不改变。

## 6. 明确不做

本轮不实现 Witness Mind、完整 Disclosure Debt Ledger、canary、自动分账/付款、钱包、
法律作者认证、自动 Mind-to-Mind Circle、Telegram、强删除保证、未文档化 API 或真实
Minds 付费调用。任何 live Minds 路径仍需要用户另行授权 Cognition 与精确出站。

## 7. 本地实现映射

| boundary | implementation | evidence |
|---|---|---|
| 冻结合同与 literal claim boundary | `packages/contracts/src/colophon.ts` | contract negative tests |
| Airlock 哈希、单调收窄、事件链与 recall 分类 | `packages/colophon/src/lineage.ts` | Colophon package tests |
| 人类门禁与模型外计划 | `packages/controller/src/colophon-controller.ts`、`proposal-gate.ts` | Controller/Gate tests |
| 只追加谱系权威、投影与锚点 | `packages/storage-sqlite/src/schema.ts`、`store.ts` | v9→v10、篡改、重放、配对测试 |
| 本机产品路径 | `apps/api/src/server.ts`、`apps/web/index.html` | API、浏览器桌面/移动与 a11y tests |
| 需求追溯 | `docs/COLOPHON_TRACEABILITY.md` | 根级结构门禁 |

本状态只表示上述本地路径已实现并通过当前验证。它不表示真实 Minds 交接已执行，
不表示 Provider retention/propagation 可验证，不表示法律作者认证，也不表示生产部署
或独立第三方审查完成；也不表示 ADR-009 的 Colophon Seal Trust Core 已实现。
