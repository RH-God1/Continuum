# @continuum/contracts

定义跨包稳定合同、协议版本、ID 语法、大小边界和不可信输入拒绝规则。

当前状态：`UNIT_VERIFIED`。

已实现：

- `SourceEvent`、`MemoryProposal`、`MemoryRecord`、`EvidenceBinding`；
- Human Approval、Conflict、Grounded Context、Grounded Answer 与 Context Receipt；
- Simulation、Commitment、Follow-up 与 Reconciliation Observation；
- 前缀 UUIDv4、Canonical UTC Timestamp、SHA-256、层级 Scope Path；
- Quote Offset 明确使用 `utf16_code_unit`；
- Zod `4.4.3` 严格对象和跨字段不变量。

测试覆盖正常输入、缺字段、错误枚举、假 ID、越权 `active`／`approvedBy`、
超长输入、Null、Offset 漂移、Simulation Laundering、Supersession、重复 ID、
Verified 标签伪造、Gate 三段输入摘要、Provider 来源和非权威对账。当前精确数量
以根级生成的 `docs/STATUS.md` 为准。

本包只定义可验证 Wire Contract，不执行数据库写入、模型调用或批准。
