# ADR-012：Prepared Minds Task 窄运行授权与至多一次恢复

> status: accepted_and_implemented
> date: 2026-08-12
> decision_owner: project owner, with delegated technical judgment
> implementation_status: landed（实现于 commit a3a1af8 落地）
> independent_review: not_performed
> production_paid_launch: hard_no_go

## Context

Continuum 现有 Action Plane 由人类提案、Policy、精确确认和 Gate receipt 共同授权。
通用 `action.reconcile` 也要求 Workspace 所有者再次确认。Minds 付费任务若要在 API
重启后继续检查 Provider history，就必须允许固定的本地服务主体推进一组后台状态；但若
每轮伪造新的人工 receipt，会篡改授权事实；若把通用 reconciliation 放宽给 service，
又会让任意后台代码获得过宽的 Action 权限。

Provider 公开文档把 `ensureConversation` 描述为幂等操作，并提供 history cursor 恢复；
公开 `sendMessage` 合同没有调用方幂等键。因此本地实现只能保证应用侧至多调用一次
非幂等发送，不能保证 Provider 恰好一次，也不能把 timeout 当作未送达证据：

- <https://build.hellominds.ai/en/docs/get-started/client-library>
- <https://build.hellominds.ai/docs/api>

## Decision

1. 继续使用 Action Events 和原始 `action.request` Gate receipt 作为任务生命周期权威；
   不新增 `minds_jobs` 或第二套状态机。
2. 每个已确认付费任务保存一条不可变 Preparation。它绑定 Action、request、精确
   Provider request digest、Mind、alias、发送时限，以及一份
   `single_post_then_get_only` runtime authorization。
3. runtime authorization 只能绑定现有 API Controller 的稳定服务身份
   `svc_00000000-0000-4000-8000-000000000101`。Foundation 实施时必须把目前重复定义的
   常量合并为一个 Controller 导出；caller 不能指定或替换该身份。
4. 人类仍是 Proposal、requested／authorized Action 和首次精确确认的唯一授权者。
   服务身份不能创建 Proposal、PolicyDecision、人工确认或新 Gate receipt，也不能调用
   通用 `action.reconcile`。
5. 该窄授权只允许：
   - `STARTED` 前针对已绑定 Mind／alias 做固定身份、余额、conversation、history GET，
     以及 Provider 文档化幂等的 conversation ensure；
   - 原子持久化唯一一条 `attemptNumber=1` 的 STARTED 后，对已确认 canonical request
     调用一次 `message.send`；
   - STARTED 后只做 allowlisted GET，并写入同一 Action 的
     `completion_unknown`、`reconciling` 或终态派生事件。
6. Store 只对同时具有同 Workspace confirmed Preparation、原始 confirmed Gate receipt、
   相同 proposal、固定 service、相同 request/Mind/alias 和完整 allowlisted 因果链的
   Prepared Minds Action 启用窄 reopen verifier。其他 Action 保持现有 owner-human
   reconciliation 规则。
7. 每个 Prepared Minds Action 全历史最多一条 STARTED，所有 Action events 的
   `attemptNumber` 恒为 1；现有 `settled_failed → started` 通用重试边不适用于此路径。
8. `paused` 先耐久记录并阻止后续 recovery GET；迟到 GET 在 finalizer CAS 前发现暂停后
   必须丢弃。24 小时自动恢复 horizon 后，普通 `resumed` 不能重新打开 timer；只有独立的
   request-bound `check_once_requested` 可授权一个 bounded GET cycle。取消只允许在
   STARTED 前经现有 Action Gate 完成。
9. Broker 的短时精确票据仍是外部效果准入的第二道边界；Preparation runtime
   authorization 不能替代 Broker、生成第二个 POST 票据或延长 `sendBy`。
10. 服务身份、Preparation、receipt、Anchor 或任一绑定在重启后漂移时失败关闭，产生
    降敏 attention；不得回退到任意 service 或猜测修复。

## Consequences and accepted negative effects

- **可能零发送且永久未知。** STARTED 与 POST 之间崩溃时，恢复只能 GET，不能重发。
  这是避免重复扣费和重复消息所接受的损失。
- **Action reopen 验证更复杂。** 复杂度被限制在两个 tagged verifier 和固定事件
  allowlist 中；禁止导出 raw append 或建立通用 service bypass。
- **首次确认授权页面关闭后的后台行为。** 确认 presentation 必须逐项显示固定 service、
  一次 POST、后续 GET、暂停含义和终止条件，不能只显示“同意使用 Minds”。
- **服务身份变更会冻结旧任务。** 旧任务进入 `recovery_principal_mismatch`，只能由新的
  明确治理决定处理，不能静默迁移授权。
- **至多一次会降低表面成功率。** 产品必须显示 `completion_unknown` 和 Inbox 恢复入口，
  不得用隐式 POST 重试换取较好完成率。
- **API 退出时不会伪装成后台仍在恢复。** 页面关闭不影响 API Runner，但应用／API 进程
  退出后自动 GET 暂停，只有再次启动才从耐久状态恢复；第一版不擅自安装常驻服务。
- **实现不会自动打开真实付费执行。** 生产 Broker lane 默认 attempted-send cap 为 0；
  fake Provider 测试和另行获批的单次 canary 分别使用显式测试值与 1。该配置不属于 HTTP
  request，也不能被 Web／CLI 覆盖。

## Rejected alternatives

- 每轮生成新的人工 `action.reconcile` receipt：伪造用户再次确认，拒绝。
- 允许任意 service 直接推进通用 Action：扩大权限和攻击面，拒绝。
- 建立独立 Jobs 权威：与 Action/Gate/effect key 形成双权威，拒绝。
- STARTED 后自动重发：Provider 没有公开 caller idempotency key，可能重复扣费，拒绝。
- 把 Runner 放入无网络 Worker：扩大 Key 与网络信任边界，拒绝。

## Required verification before implementation can pass Gate A/B

- 既有固定 API service ID 在 server、controller、Preparation builder 和重启 fixture 中完全
  相同；错 ID 或 caller-supplied ID 失败关闭。
- Prepared Action 只能写一条 STARTED，所有 event `attemptNumber=1`；第二条 STARTED、
  通用 retry edge 和 STARTED 后 POST intent 均零写入。
- 错 Workspace、Preparation、proposal、receipt、request digest、Mind、alias、service、
  pause 状态或 allowlist 任一项都使 reopen 失败。
- 相同形状但没有 confirmed Preparation 的普通 Action，仍必须提供 owner-human
  `action.reconcile` receipt。
- background recovery 的 Gate receipt 数恒为 1，且不得生成新的 Proposal、Policy 或
  人工确认记录。
- STARTED 前崩溃最多一次发送；STARTED 后任意崩溃点均只 GET；所有路径
  `message.send` 调用数不超过 1。

## Migration and external-effect boundary

该决定只能先在 Schema 14／Anchor v5 的 disposable clone 中实现和验证。它不授权打开或
迁移 live DB／Anchor，不授权真实 Minds POST、Cognition、Keychain ACL、安装、部署或
发布。真实私人记忆和正式付费上线保持 `HARD NO-GO`。

> 2026-08-15 注：上段是本 ADR 通过时的原始边界，保留不改。live 迁移与单次付费
> canary 随后由所有者经
> `docs/superpowers/plans/2026-08-13-live-authorization-package.md` **单独授权**并于
> 2026-08-14 执行：三条历史 impact 边先以 `authority.legacy-impact-lineage.repair`
> 回执补齐，随后 `schema-migrate` 报告 `migrated_and_verified`（live 对现为
> Schema v14 + v5 Anchor）。同日获授权的单次 canary 以零发送、零消耗过期，见
> `docs/LIMITATIONS.md` 第 156 条。正式付费上线的 `HARD NO-GO` 不因该单独授权
> 而改变。
