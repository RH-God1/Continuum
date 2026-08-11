# Colophon Seal Independent Cryptography Review Packet

> document_id: `CONTINUUM-COLOPHON-SEAL-CRYPTO-REVIEW-PACKET`
> version: `0.2.0`
> prepared_at: `2026-08-10`
> packet_status: `ready_for_named_independent_review`
> review_subject: `frozen v0.1 evidence spec plus v0.2 assurance supplement`
> frozen_v0_1_sha256: `d40525a359791d1607ec63d8c6c61c28dfde9c0adf4c01d392da3be49cf2f010`
> assurance_v0_2_sha256: `a93587fd7b78a1597a44739b3ab136449628f1324edc1a05805e11c676495f66`
> conformance_corpus_digest: `sha256:59d03f252b60e893c3d2c5b6732721a24ab5322e6e5e35c22ff5afb00f5eb9f3`
> model_review: `adversarial_review_only`
> independent_crypto_review: `none`
> production_security_approval: `false`
> runtime_implementation: `experimental_local_operable_not_production_approved`

## 1. 审查任务

请对下列两个精确、版本化对象以及机器语料做具名、书面、可追溯的独立密码学审查：

```text
file = docs/COLOPHON_SEAL_SECURITY_AND_EVIDENCE_SPEC.md
version = 0.1.0
sha256 = d40525a359791d1607ec63d8c6c61c28dfde9c0adf4c01d392da3be49cf2f010

file = docs/COLOPHON_SEAL_ASSURANCE_PROFILE_V0_2.md
version = 0.2.0-experimental
sha256 = a93587fd7b78a1597a44739b3ab136449628f1324edc1a05805e11c676495f66

corpus_digest = sha256:59d03f252b60e893c3d2c5b6732721a24ab5322e6e5e35c22ff5afb00f5eb9f3
```

在开始审查前必须从项目根目录复验：

```bash
shasum -a 256 \
  docs/COLOPHON_SEAL_SECURITY_AND_EVIDENCE_SPEC.md \
  docs/COLOPHON_SEAL_ASSURANCE_PROFILE_V0_2.md
```

哈希不匹配时不得沿用本审查包。规范发生实质变更后，旧结论只能适用于旧
Digest；修订版必须进行有范围的重审或完整重审。

## 2. 审批权与独立性

- 项目所有者已决定产品方向，但不承担密码学正确性审批。
- 模型、同一模型的角色切换、同一系统内的“反方”均不构成独立审查。
- 审查者必须提供真实姓名、公开专业资历或机构关联、利益冲突和精确审查范围。
- 口头肯定、匿名简评、营销认可、未绑定规范 Digest 的结论均不是有效审查。
- 如审查者参与了承重结构的协议重设计，必须披露这一点；修订后的最终独立结论应由
  未承担该实现的合格审查者给出，或明确降级独立性声明。

## 3. 当前事实基线

1. ADR-008 Colophon MVP 的本地只追加谱系、Contribution Airlock、Proposal Gate、
   SQLite 投影与 Journal Anchor 继续存在，但不冒充 Seal 外部证据。
2. 实验 JSON/Ed25519 Seal Bundle、Verifier report v2、N0—N3、D2 corpus/Oracle、
   Checkpoint lifecycle、k-of-n Receipt、离线 CLI、API/Web/Gate 和源码 Schema v11
   已在本地实现并进入测试路径。
3. 当前不存在现实外部 Witness/Monitor/Anchor、独立 key-status service、WebAuthn、
   COSE/SCITT 互操作、T2 独立构建或 D4 独立实现证据。
4. Proposal Gate/`approved` Event 不是交易对手控制凭据的密码签名；本地 Journal
   Anchor 与运营方处于同一信任边界，也不是 N2 Receipt。
5. 当前为 D2/T0/review `none`；`production_security_approval=false`。本审查包不
   解锁部署、真实凭据、Minds 调用、发布或任何外部写入。

## 4. 必审范围

请至少审查：

- Threat Model 的攻击者能力、信任假设与降级结果；
- Claim Type、Affected Principal、Required Signer Role 和签名权限矩阵；
- Deterministic CBOR/COSE 候选、未知关键字段、Critical Header、域分离与长度分帧；
- 正文/摘要 Commitment、Salt 生成、低熵枚举和选择性披露语义；
- WebAuthn challenge、RP ID、Origin、User Presence/User Verification、重放、恢复和
  同步 Passkey 的威胁；
- WebAuthn Assertion Evidence 与 SCITT 单 Issuer Signed Statement 的映射是否精确；
- Credential Registry 的身份绑定、变更权限、密钥轮换、撤销、丢失和妥协；
- 每作品私有追加树、Checkpoint、`anchor_slot_id`、Consistency/Conflict Evidence；
- 创世 `work_subject` 的共同绑定与 split-genesis 攻击；
- Transparency Service、Witness、Monitor 与 Auditor 的独立性、阈值、分叉和可用性；
- Historical Integrity、Supersession、Dispute、Withdrawal、Key Compromise 和
  `status_as_of` 的时间语义；
- Claim Compiler/Proof Airlock 的依赖闭包、已知负面状态、泄漏报告和不诚实省略；
- `.colophon-seal` 纯数据容器、Trust Store 和固定版本 Trusted Verifier 的供应链；
- 资源上限、递归/压缩炸弹、路径穿越、跨 Workspace/Project/Audience 证据拼接；
- 规范第 17 节的正向、负向、边界、互操作和恢复测试向量是否充分。
- A/N/D/T 四轴是否真正正交，A3 external 与 A4 external 门是否充分且不过度；
- Reject Coverage Matrix 的 19 个 required rule 是否完整，五类 provenance 和只有
  前三类定义 conformance 的规则是否可接受；
- 五类朴素 Oracle、P1—P8 的生成域、失败归因和共同缺陷风险；
- k-of-n policy digest、`trust_boundary_id`、完整 anchor payload、Receipt freshness、
  Checkpoint lifecycle 与 N2/N3 升级条件；
- decision transcript 和 Verifier disagreement quarantine 是否足以禁止静默裁决覆盖。

## 5. 明确不在批准范围内

审查不得把下列事项批准或暗示为 Seal 已证明：

```text
legal_authorship
copyright_ownership
originality
complete_contributor_list
absence_of_hidden_events
internal_mind_state
provider_retention_or_deletion
real_world_correspondence
absolute_non_equivocation
permanent_offline_current_status
```

密码学有效性只能证明精确字节、凭据行为、登记和一致性证据，不证明声明的现实
内容为真。审查者如发现其他必须列入 Non-claims 的内容，应将其列为负载性
修改。

## 6. 十个必答问题

1. Deterministic CBOR/COSE 的精确 Profile、Critical Header 和算法升级规则是否充分？
2. WebAuthn Assertion Evidence 如何与 SCITT 的单 Issuer Statement 安全映射？
3. Credential Registration 的实名/账号/控制权分层与外部锚定信任根是否足够？
4. `anchor_slot_id` 是否在防分叉、可监视性与元数据泄漏之间取得可接受平衡？
5. 创世 `work_subject` 的双方/多方绑定是否仍允许 split-genesis？是否需要额外公开
   命名、一次性标识或第三方登记机制？
6. Checkpoint、Receipt、Status、Withdrawal 和 Key Compromise 的时间语义是否支持长期验证？
7. 多 Transparency Service/Witness 的选择、阈值、故障模式和冲突证据格式应如何冻结？
8. Claim Compiler 如何证明未故意遗漏已知负面状态，同时不谎称具有完整历史？
9. Bundle 容器、Trust Store 更新、Verifier 发布和 Presentation 生成链如何防篡改？
10. 哪些产品用语在现有证据下仍然越权？哪些逐属性表述可在什么前提下使用？

每题必须给出 `accepted`、`accepted_with_changes`、`rejected` 或
`insufficient_evidence`，并附理由、必需变更和残余风险。

## 7. 必需审查记录

请用下列字段交付；缺少其中任一负荷性字段时，审查状态仍为
`not_performed`：

```yaml
reviewer_legal_name:
reviewer_public_profile_or_affiliation:
reviewer_contact_or_public_record:
review_date:
conflicts_of_interest:
independence_statement:
review_scope:
frozen_evidence_spec_version: 0.1.0
frozen_evidence_spec_sha256: d40525a359791d1607ec63d8c6c61c28dfde9c0adf4c01d392da3be49cf2f010
assurance_profile_version: 0.2.0-experimental
assurance_profile_sha256: a93587fd7b78a1597a44739b3ab136449628f1324edc1a05805e11c676495f66
conformance_corpus_digest: sha256:59d03f252b60e893c3d2c5b6732721a24ab5322e6e5e35c22ff5afb00f5eb9f3
standards_and_profiles_reviewed:
algorithms_reviewed:
verdict: approve_with_scope | approve_with_required_changes | reject | insufficient_scope
threats_accepted:
threats_rejected_or_missing:
required_changes:
open_questions:
security_claims_approved:
security_claims_prohibited:
implementation_review_required: true
reviewer_signature_or_verifiable_public_record:
```

每个 Finding 还必须记录：

| field | requirement |
|---|---|
| `finding_id` | 稳定编号 |
| `severity` | `critical` / `high` / `medium` / `low` / `informational` |
| `spec_section` | 精确章节 |
| `threat_or_invariant` | 对应攻击或不变量 |
| `evidence` | 可重现推理、反例或标准依据 |
| `impact` | 对声明、资产或相信方的影响 |
| `required_change` | 可验收的修改 |
| `claim_blocked_until_fixed` | 在修复前禁止的声明 |
| `retest` | 必需测试向量/互操作证据 |

## 8. 结论规则

- `approve_with_scope`：只批准明列的逐属性声明；不是“系统安全”的空白认可。
- `approve_with_required_changes`：修改、新 Digest 和复审完成前不解锁运行时安全声明。
- `reject`：候选 Trust Core 不得进入安全实现；保留旧 MVP 的诚实边界。
- `insufficient_scope`：已审查部分可作为证据，但 `independent_crypto_review` 不得整体标记完成。
- 规范/设计审查不能替代已经完成的本地实现所需的实现级独立审查。

下列用语在当前仍禁止：

```text
Colophon Seal is production secure
Colophon Seal is SCITT compliant
This lineage is true
The Mind authored this work
All contributors are present
No fork can exist
Current status is permanently proven offline
```

## 9. 参考材料

规范性审查对象：

- `docs/COLOPHON_SEAL_SECURITY_AND_EVIDENCE_SPEC.md`
- `docs/COLOPHON_SEAL_ASSURANCE_PROFILE_V0_2.md`
- `packages/colophon-seal/conformance/vector-manifest.json`
- `packages/colophon-seal/conformance/reject-coverage-matrix.json`

产品决定、当前实现与声明边界：

- `docs/adr/ADR-009-colophon-seal-trust-core.md`
- `docs/adr/ADR-011-colophon-seal-orthogonal-assurance-program.md`
- `docs/adr/ADR-008-continuum-colophon.md`
- `docs/COLOPHON_TRACEABILITY.md`
- `docs/CLAIMS.md`
- `docs/LIMITATIONS.md`

一手标准材料：

- [RFC 9943 — SCITT Architecture](https://www.rfc-editor.org/rfc/rfc9943.html)
- [RFC 9942 — COSE Receipts](https://www.rfc-editor.org/rfc/rfc9942.html)
- [RFC 9162 — Certificate Transparency v2](https://www.rfc-editor.org/rfc/rfc9162.html)
- [RFC 3161 — Time-Stamp Protocol](https://www.rfc-editor.org/rfc/rfc3161.html)
- [W3C Web Authentication Level 3](https://www.w3.org/TR/webauthn-3/)
- [RFC 8949 — CBOR](https://www.rfc-editor.org/rfc/rfc8949.html)
- [RFC 9052 — COSE Structures](https://www.rfc-editor.org/rfc/rfc9052.html)

## 10. 当前门禁

在本包所指的精确规范获得合格的具名独立审查、必需修改被验证且结论绑定新
Digest 之前：

```text
architecture_candidate = true
experimental_runtime_implementation = local_operable
local_defect_assurance = D2
verifier_trust_independence = T0
model_adversarial_review = performed_not_independent
independent_crypto_review = none
external_assurance_gates = blocked
production_security_claims = prohibited
```
