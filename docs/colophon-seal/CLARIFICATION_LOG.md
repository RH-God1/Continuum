# Colophon Seal Clarification Log

| id | clarification | effect |
|---|---|---|
| `CSP-CLAR-001` | A 只表示披露证据等级；N、D、T 和审查相互正交 | 禁止从 A3/A4 推断防分叉、实现正确或 Verifier 独立 |
| `CSP-CLAR-002` | 不同 Key/进程/principal 名称不等于不同控制边界 | N2/N3 按外部 Trust Store 的 `trust_boundary_id` 去重 |
| `CSP-CLAR-003` | 第二 Verifier 一致不是独立性充分条件 | T2 需要可独立构建；D4 需要独立规范实现与实现审查 |
| `CSP-CLAR-004` | bare Merkle root 不是完整公共锚 | Receipt 必须绑定 work、sequence、previous、size、root、profile、operator key 等字段 |
| `CSP-CLAR-005` | 本地 Oracle/属性/fuzz 是 D2，不是独立审查 | 当前 review 保持 `none` |
| `CSP-CLAR-006` | 负向覆盖不使用百分比 | 使用精确 required rule set 的 Reject Coverage Matrix |
| `CSP-CLAR-007` | A4 external 不只要求新鲜 Claim status | 还要求新鲜 key/anchor status、D4、T2 和实现审查 |
| `CSP-CLAR-008` | Verifier 分歧不是多数票问题 | 分歧必须 quarantine，修复需新版本/Errata 后重验 |
| `CSP-CLAR-009` | “可发布”不等于已发布或获准发布 | 当前 publication status 为 `not_published` |
| `CSP-CLAR-010` | 当前 N2/N3 测试夹具不证明现实外部组织存在 | 只证明实现能验证所定义的输入与失败路径 |
| `CSP-CLAR-011` | 裸 RFC 9162 proof 验证 Root/路径与索引范围，不独立认证任意声明的 Tree Size | 当前 Verifier 固定输出 `tree_size_binding=NOT_PROVEN`；升级需额外邻接根、注册日志大小或独立证据 |
