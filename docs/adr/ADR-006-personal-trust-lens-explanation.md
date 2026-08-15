# ADR-006 — Personal Trust Lens 的 Minds 解释与真实运行边界

> status: accepted_and_implemented_live_call_pending_credential  
> date: 2026-08-08  
> superseded_by: ADR-012（explanation 消耗腿）
> scope: `contracts → bazaar-trust-lens → controller → minds-adapter → storage-sqlite → api/web`

> 2026-08-15 注：本 ADR 的同步 explain 腿已被 ADR-012 的耐久任务路径取代——
> `POST .../trust-lens/explain` 现固定 410 `paid_path_moved`，付费解释走
> `/minds-tasks/prepare → confirm`；以下正文保留为历史决定记录，未改写。
>
> 2026-08-15 补：本 ADR 定义的个人层（所有者问题、当轮临时陈述、明确批准的
> Active 记忆选择）已在耐久任务路径上恢复：prepare 请求携带这三类输入，服务端
> 逐字节复核记忆绑定并把每一项完整列入确认授权呈现，payload 以
> `ctx.operator.*`／`ctx.memory.<memoryId>` 携带可引用上下文，深度校验只接受
> 已披露的 contextId。v2 结算记录结构未变——个人层经
> receipt.contextSha256（= payloadSha256）密码学绑定。详见
> `docs/LIMITATIONS.md` 第 157 条。

## 决策

在 ADR-005 的确定性 Candidate Capability Report 之上增加 **Personal Trust
Lens**。它不是第二套风险分类器，而是一条可选的解释路径：所有者先看公开证据和
六维能力报告，再主动选择少量个人上下文，最后明确确认一次精确出站后由已绑定的
Mind 生成结构化、非权威解释。

因此本次不照搬“给候选一个 AI 风险分数”的原主张，也不继续把个性化解释永久排除。
确定性事实层与个人判断层同时保留：前者即使没有 Builder Key 也能运行，后者只有在
服务端凭据、座席绑定、预算门和当轮精确确认同时成立时才运行。

## 为什么这样修正

1. 公开 Bazaar 数据能支持“当前观察到了什么”，不能证明运行时行为、安全性、
   发布者法律身份或真实 OAuth grant。由模型重新分类不会补足缺失证据。
2. 用户真正需要的不只是静态清单，而是“这个候选是否适合我现在的工作方式”。这需要
   个人上下文，但上下文不应默认整库出站，也不能让 Mind 取得记忆批准权。
3. 官方 Builder 流程把浏览、消息调用与 Equip 分成不同操作；因此解释可以真实运行，
   同时仍与 Equip 保持隔离。Personal Trust Lens 不调用 Equip 路由。
4. 完全拒绝模型解释会损失产品价值；自动解释、自动装备或无回执重试又会改变信任边界。
   两步精确披露是当前规模下同时保留可用性和可追溯性的平衡点。

## 运行数据流

```text
公开 Bazaar search / detail（无 Key）
  → 确定性 Candidate Capability Report
  → 所有者选择 active + human_approved 记忆及本次临时陈述
  → prepare：重取候选、冻结报告、生成完整上下文与 payload SHA-256
  → Web 展示问题、批准上下文、发送字段、候选 fingerprint 与精确哈希
  → 所有者点击一次“确认披露并 Ask Mind”
  → explain：再次重取候选并重算两个哈希；漂移即拒绝发送
  → 已绑定 Mind 的 explanation task（一次 Cognition 调用）
  → 严格结构化解释；每个观点只能引用随 payload 发送的 evidence/context ID
  → COMPLETED Minds audit + explanation record 在 SQLite v8 单事务提交
  → 同 workspace + requestId 只回放，不重复调用
```

## 权威性与出站不变量

- Candidate Capability Report 仍由确定性代码生成；Mind 不能改写报告、evidence、
  fingerprint 或 signals。
- 解释固定标注为 `non_authoritative_explanation_only`；它不能创建、批准、纠正或
  supersede 权威记忆，也不能装备、禁用或卸载候选。
- 只有 `active` 且 `human_approved`、同 Workspace 的记忆能进入批准上下文；
  rejected、pending、simulation、跨 Workspace 或已变化的记忆均拒绝。
- 临时 operator context 只进入当轮解释记录，不写入 `memory_events`。
- prepare 零 Cognition；最终 explain 需要回显服务端生成的 payload SHA-256 与
  presentation SHA-256。候选表面、问题或批准上下文变化后必须重新 prepare。
- Adapter 必须返回固定 JSON schema，并至少引用随请求发送的确定性证据；一旦发送了
  个人上下文，输出也必须至少引用一条批准的 context fact。
- 直接追加 `COMPLETED explanation` 审计被存储层拒绝；只能通过
  `commitPersonalTrustLensExplanation` 与解释记录原子提交。

## 失败、恢复与不过度僵化

- 没有 Key、绑定未允许 `explanation`、余额下限不足、每日完成上限耗尽或完整性不通过
  时，只禁用 Ask Mind；公开搜索和确定性报告继续运行。
- 远端发送与本地事务无法组成分布式原子提交。若进程在两者之间崩溃，STARTED 记录
  保留，默认不盲重试，以避免同一解释重复消费 Cognition。
- 该状态不是永久停机：操作者先检查持久审计及 Minds 历史，再以
  `CONTINUUM_ACKNOWLEDGE_DANGLING=min_<uuid>[,...]` 精确确认已审查的旧 interaction，
  重启后即可继续。确认不会删除、完成或重写旧记录，也不能预先确认未来 interaction。
- 同一进程一次只允许一个 Ask Mind；错误后按钮恢复可用。对同 requestId 的已完成
  调用只回放本地收据。

## 凭据与桌面边界

- `MINDS_BUILDER_API_KEY` 只能由服务端进程环境提供，不进入 Web、SQLite、Git、
  普通日志或本 ADR。
- 默认 `Continuum.app` 薄壳不读取 Key，因此双击启动始终可运行公开报告，但不会凭空
  启用真实解释。当前真实解释入口是以受信任终端／服务管理器注入 Key 后启动同一个
  API main。
- 是否把 macOS Keychain 接入桌面启动器会改变秘密读取和账户信任边界，必须作为
  独立用户决定处理；本 ADR 不偷偷引入。
- 2026-08-08 的后续用户决定已在 ADR-007 中批准 Codex／Claude Code 专用、GET-only
  Secret Broker；它不接入桌面 API、不提供 `explanation` POST，也不改变本 ADR 的
  两步精确出站确认和 Cognition 门。

## 当前证据与未完成项

- 已实现并通过合同、Adapter、SQLite、Controller、HTTP 与 Web 回归；真实 live 库已
  纯追加迁移至 Schema v8，座席绑定 v2 已明确允许 `explanation`，数据库与外部 Anchor
  重开验证通过。
- 真实本地 API/Web 已用公开 Bazaar 搜索 `github`、检查候选、选择一条 active
  human-approved 记忆并完成 prepare；Key 缺失时最终按钮按设计禁用，零 Cognition，
  `trust_lens_explanations` 仍为 0。
- 真实候选 Animoca Minds Auth 暴露了 list 声明 135、detail 返回 9 以及通用
  `ExecuteAction`/OAuth 连接能力。首版分类器错误显示为“未观察到写入”；修复后重取
  报告为 BROAD，并将通用执行器的下游删除、通信、财务能力标为 unknown，而不是伪称
  不存在。读取型 POST 的回归确保修复不会把所有 RPC 查询机械判为写入。
- 尚未执行本轮授权的一次真实 Minds explanation，因为运行环境没有可用的 Builder
  Key 值。现有 Builder Console 只显示 Key 记录，不允许取回其秘密值。完成该调用需要
  所有者安全配置现有 Key，或明确授权创建新的专用 Key；在此之前不得声称 live
  explanation 已验证。
- Equip、自动 Equip、真实候选运行时审计、OAuth grant 读取、生产部署与独立审查均未
  执行。

`independent_review: not_performed`

## 恢复

本次变更前恢复点为
`CONTINUUM-PERSONAL-TRUST-LENS-BASELINE-20260808-200949-c3df34f8`，准确路径与
成对恢复步骤登记在 `BACKUP_MANIFEST.md`。恢复必须同时处理主库与匹配 Anchor；不得
删除本轮后生成的 live 数据，必须先把当前状态另存为待审候选。
