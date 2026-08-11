# Colophon Seal Profile History

## v0.1.0 — frozen evidence candidate

- 规范文件：`docs/COLOPHON_SEAL_SECURITY_AND_EVIDENCE_SPEC.md`；
- SHA-256：`d40525a359791d1607ec63d8c6c61c28dfde9c0adf4c01d392da3be49cf2f010`；
- Bundle protocol：`continuum.colophon-seal.experimental-json.v1`；
- 状态：字节冻结、候选、独立审查未执行。

v0.1 定义 Claim、Signer Policy、A0—A4、Checkpoint、Proof、Receipt、Status、Bundle、
Audience 和 Non-claims。任何既有 v0.1 Bundle 仍按这些字节语义解释。

## v0.2.0-experimental — orthogonal assurance supplement

- 补充文件：`docs/COLOPHON_SEAL_ASSURANCE_PROFILE_V0_2.md`；
- Bundle protocol：仍为 v1；
- Verifier report protocol：`continuum.colophon-verifier.report.experimental.v2`；
- Stored verification protocol：`continuum.colophon-seal.stored-verification.experimental.v2`；
- 新增：N/D/T/review 轴、外部使用门、Reject Coverage Matrix、provenance class、Oracle、
  P1—P8、Checkpoint lifecycle、k-of-n Receipt 和 disagreement quarantine；
- 当前证据：D2/T0/review none/production false。

## 兼容与恢复规则

- 新 Verifier 可以读取合法 v1 Bundle，但不得把旧报告缺失的 N/D/T 字段推断为更高等级；
- v1 Verifier report 或 v1 stored verification 是历史证据，不由 v2 parser 静默重写；
- 需要迁移时必须保留旧对象，使用新 Verifier 对原 Bundle 和单独 Trust input 重新验证，
  产生新的 v2 记录和新时间戳；
- 任何规范性改变都要新增版本、更新 corpus digest，并重新进行受影响范围审查；
- 当前没有完成外部发布、标准登记或生产迁移。
