# Approved Design Specifications

这里保存已经形成明确方向、但仍需与实现证据严格分开的设计规格。

当前规格：

- `2026-08-12-minds-reliable-task-recovery-design.md`：经正向、中向、反向与负面影响复核后，把 Minds 付费调用定义为 Action-backed、应用侧至多一次发送、可恢复、可查看、可暂停并精确确认外发内容的产品任务。
- `2026-08-13-continuum-authoritative-root-and-bundle-identity-design.md`：所有者批准的 `unsigned-local-v1`，定义唯一 Authoritative Root、两个受管 Bundle 角色、可重算 Build Identity Record、total classification 和 mandatory QUARANTINE。
- `2026-08-13-continuum-impact-lineage-closure-design.md`：修复既有 Repair Engine 的因果链缺口，把模拟引用、采纳来源和 promoted memory 以原子、可重放验证的 Impact edges 连起来；不自动执行修复。

规格中的 `OWNER_CONFIRMED` 表示产品方向获项目所有者认可，不表示代码已经实现、数据库已经迁移、真实 Minds 已经调用或系统已经上线。实施步骤见相邻 `../plans/`；真实私人记忆与正式付费上线仍为 HARD NO-GO。
