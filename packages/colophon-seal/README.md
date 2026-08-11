# @continuum/colophon-seal

Colophon Seal 的实验证据核心。该包实现可运行的 Canonical Claim、域分离
Commitment、Ed25519 实验签名证据、角色感知 Assurance、RFC 9162 风格
Merkle 证明、Checkpoint/Anchor Slot、Supersession/Status、纯数据 Bundle 和
Verifier 逻辑。

## 安全状态

```text
implementation = experimental_local
wire_profile = continuum.colophon-seal.experimental-json.v1
signature_profile = continuum.ed25519-software.experimental.v1
verifier_report = continuum.colophon-verifier.report.experimental.v2
stored_verification = continuum.colophon-seal.stored-verification.experimental.v2
defect_assurance = D2_naive_oracles_property_testing_fuzzing
trust_independence = T0_official_binary_only
independent_crypto_review = none
production_security_approval = false
```

实验 JSON Profile 为了先验证证据语义和失败路径；它不是 COSE/SCITT Profile。
软件 Ed25519 密钥只用于测试和本地实验，不代替 WebAuthn 凭据、账户身份或法律
身份。不得把本包接到真实收益、版权或商业争议。

包本身不读文件、不访问网络、不保存私钥、不信任 Bundle 内带的公钥或策略。
外部可执行入口位于 `apps/colophon-verifier`。

v0.2 保证程序把 A（已披露证据）、N（非等价）、D（缺陷发现强度）、T（Verifier
信任独立性）和密码学审查分开。机器可读向量与 Reject Coverage Matrix 位于
`conformance/`；`src/oracles.ts` 提供结构不同但仍属同仓库的朴素参考 Oracle。
当前报告可以验证 N0—N3 输入，但项目没有部署现实 Witness/Monitor；本地向量、P1—P8
与结构 fuzz 只建立 D2，CLI 共享核心所以保持 T0。

完整性边界包括：所有数值必须是 JSON safe integer、字符串必须是合法 Unicode、对象
键按 UTF-16 代码单元排序、输入必须匹配精确 canonical bytes、Bundle 最大 4 MiB，
并限制对象/叶数量。Trust Store 的 Ed25519 SPKI 必须是 canonical DER；签名证据 ID、
Checkpoint predecessor、Merkle proof size、生成/签名/状态时间与 credential 的
revoked/compromised 状态都会重新计算或重验。由于 Profile 没有可信签名时间戳，验证
时已 compromise/revoke 的 credential 不接受历史 `signed_at` 规避。

Verifier 报告只表示所列属性在指定 Trust Store、audience、purpose、nonce 和验证时刻
下的结果；状态完整性、隐藏事件不存在、法律作者、原创性和完整贡献者集合始终是显式
Non-claims。外部审计需要保留摘要完全一致的 Bundle 与 Trust Store。

完整当前解释见 `../../docs/COLOPHON_SEAL_ASSURANCE_PROFILE_V0_2.md`。冻结 v0.1
Bundle 规范保持原字节；旧报告不会因 v0.2 出现而自动升级。

测试：

```bash
corepack pnpm --filter @continuum/colophon-seal typecheck
corepack pnpm --filter @continuum/colophon-seal test
corepack pnpm --filter @continuum/colophon-seal build
```
