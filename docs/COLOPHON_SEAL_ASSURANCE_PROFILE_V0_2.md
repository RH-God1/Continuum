# Colophon Seal Assurance Profile v0.2

> document_id: `CONTINUUM-COLOPHON-SEAL-ASSURANCE-PROFILE`
> profile_version: `0.2.0-experimental`
> status: `implemented_local_assurance_profile`
> supplements: `COLOPHON_SEAL_SECURITY_AND_EVIDENCE_SPEC.md` v0.1.0
> frozen_v0_1_sha256: `d40525a359791d1607ec63d8c6c61c28dfde9c0adf4c01d392da3be49cf2f010`
> independent_design_review: `not_performed`
> independent_implementation_review: `not_performed`
> production_security_approval: `false`
> publication_status: `not_published`

## 1. 规范关系与解释规则

v0.1 安全与证据规范继续保持原字节和原 SHA-256，不被本文件追溯改写。v0.2 是当前
实现的保证程序补充：它替换 v0.1 中任何可能把“第二 Verifier 一致”“测试数量”或
“外部锚点存在”直接等同于更高可信度的简单解释，同时保留 v0.1 的 Claim、签名、
Checkpoint、Bundle、Audience Binding、Disclosure 与 Non-claims 语义。

解释优先级如下：

1. 对 v0.1 Bundle 的精确字节、签名、Claim 和 A0—A4 证据含义，使用冻结 v0.1；
2. 对非等价、缺陷发现强度、Verifier 信任独立性和外部可用门，使用本 v0.2；
3. 旧报告不因新代码出现而自动升级。缺少 N/D/T/审查字段时必须显示 `unknown` 或由旧版
   Verifier 按旧版协议解释，禁止回填更高等级；
4. Errata 只能通过版本化记录澄清文字或修复实现，不得改写旧 Bundle、旧 Receipt、旧
   报告或旧审查结论；
5. 当前 Bundle wire protocol 仍是 `continuum.colophon-seal.experimental-json.v1`。
   v0.2 改变的是保证程序和报告，不伪装成新的 Bundle wire format。

## 2. 四条正交保证轴

四条轴不得合并成单一分数，也不得互相推导。

### 2.1 A：Evidence Assurance

| level | meaning |
|---|---|
| `A0_observed` | Controller 边界内的观察 Claim 与结构有效 |
| `A1_unilateral_attested` | 至少一个符合策略的有资格主体签名 |
| `A2_mutually_attested` | 策略要求的全部 role/principal pair 被至少两个不同主体覆盖 |
| `A3_transparency_anchored` | A2、Checkpoint、包含证明和受信外部登记 Receipt 成立 |
| `A4_current_status_checked` | A3 加新鲜、有效且与所选 Claim 绑定的 Supersession/Status 证据 |

A 只回答所披露证据链达到哪里；它不回答运营方是否隐藏另一条历史、实现是否有共同
缺陷、Verifier 是否能被相信，亦不证明现实内容为真。

### 2.2 N：Non-equivocation Assurance

| level | meaning |
|---|---|
| `N0_operator_only` | 只有运营方控制的 Checkpoint |
| `N1_externally_published` | 有外部比较点，但没有满足单独固定的 consistency policy |
| `N2_consistency_validated_and_anchored` | 外部主体先验证当前 Bundle/前缀一致性，再按单独固定的 k-of-n policy 签名完整锚定负载 |
| `N3_independently_monitored` | N2 加至少一个与运营方和所用 Witness 不同控制边界的持续 Monitor 阈值 |

不同 Key、不同 principal 名称或同一组织内的不同进程不自动构成独立控制边界。Trust
Store 必须从 Bundle 之外提供 `trust_boundary_id`；缺失时最多保留基础签名意义，不能
建立 N2/N3。

### 2.3 D：Defect Assurance

| level | meaning |
|---|---|
| `D0_basic_examples` | 只有基本示例 |
| `D1_normative_accept_and_reject_vectors` | 有规范性 accept/reject 向量和完整 Reject Coverage Matrix |
| `D2_naive_oracles_property_testing_fuzzing` | D1 加朴素 Oracle、P1—P8 属性测试和结构感知 fuzz |
| `D3_independently_reviewed_spec_and_corpus` | D2 加独立设计审查、规范审查和向量集审查 |
| `D4_independent_spec_implementation` | D3 加按规范独立实现、差分执行和实现级独立审查 |

当前构建只达到本仓库、本执行主体的 D2。测试通过不能自我升级到 D3/D4。

### 2.4 T：Verifier Trust Independence

| level | meaning |
|---|---|
| `T0_official_binary_only` | 官方 CLI/API 复用同一核心 |
| `T1_open_spec_and_open_verifier` | 规范和 Verifier 可公开获取并检查 |
| `T2_independently_buildable_verifier` | 相信方可以从固定源码/依赖独立构建并验证产物 |
| `T3_externally_maintained_implementation` | 有外部维护、独立发布和独立生命周期的实现 |

进程分离不是实现独立。当前 CLI 与 API 共享 `@continuum/colophon-seal`，所以是 T0。

### 2.5 Cryptographic Review

审查状态只有 `none`、`design`、`implementation`。同一模型的自审、同一上下文中的
反方角色、内部子流程和本仓库测试都不是独立审查。当前值为 `none`。

## 3. 外部使用门

重量级控制只放在声明需要它们的最高保证用途上；普通本地实验结果不会被强行改名为
外部可用结果。

| target | mandatory gate |
|---|---|
| `A3_external` | A≥A3、N≥N2、D≥D2、独立设计审查完成 |
| `A4_external` | A≥A4、A3 external 全部条件、新鲜 supersession/key/anchor 状态、D≥D4、T≥T2、独立实现审查完成 |
| `cross_org_untrusted` | A3 external 的适用证据条件，并且 T≥T2 |

每次验证必须输出三个门的 `eligible` 和完整 `blockers`。当前程序固定
`production_security_approval=false`，且由于审查、D4、T2 和独立 key-status receipt
缺失，任何报告都不能把 A3/A4 本地密码学结果描述成外部生产批准。

## 4. 向量来源与一致性语义

唯一允许的 provenance class 是：

```text
normative_spec_vector
independent_oracle_vector
adversarial_reject_vector
implementation_regression_vector
fuzz_discovered_vector
```

只有前三类定义 conformance。回归用例和 fuzz 发现可以修复实现、增加测试并提出
Errata，但不得静默创造规范意义。

机器可读语料位于：

- `packages/colophon-seal/conformance/vector-manifest.json`；
- `packages/colophon-seal/conformance/reject-coverage-matrix.json`。

本地 corpus digest 为
`sha256:59d03f252b60e893c3d2c5b6732721a24ab5322e6e5e35c22ff5afb00f5eb9f3`。
该摘要标识当前向量与矩阵字节语义，不表示外部发布或独立审查。

## 5. Reject Coverage Matrix

负向保障使用规则闭包，不使用“负面测试百分比”。矩阵必须恰好覆盖当前冻结的 19 个
required rule ID，并且每行至少引用一个由前三类来源之一提供的 reject vector 和一个
真实可读取的测试文件。缺行、多行、未知向量、非拒绝向量或只引用 regression/fuzz
向量都使门禁失败。

受保护表面包括：Producer Encoding、Commitment Construction、Proof Generation、
Proof Verification、Bundle Verification、Checkpoint Lifecycle、Supersession State、
Non-equivocation 与 Verifier Disagreement。

## 6. 独立朴素 Oracle

Oracle 必须在结构上避免复用被检查实现：

- Canonical Byte Oracle：独立递归 encoder，不导入生产 encoder；
- Commitment Oracle：独立 8-byte length framing、domain separation 与 SHA-256；
- Batch Merkle Root Oracle：朴素递归树；
- Checkpoint Link Oracle：持有完整 old/new leaf list，直接比较前缀，不复用 compact
  consistency proof；
- Supersession State Oracle：独立选择最新状态、检查歧义和 freshness；
- Inclusion Proof Oracle：递归 proof fold，与生产 bit-walk 结构不同。

Oracle 与生产代码仍在同一仓库、由同一主体维护，所以只能支撑 D2，不能称为独立实现。

## 7. 冻结属性 P1—P8

```text
P1 batch_root(leaves) == incremental_root(leaves)
P2 every valid inclusion proof verifies
P3 every old-prefix consistency proof verifies
P4 mutate any signed protected field => fail
P5 decode(encode(event)) re-encode exact canonical bytes
P6 unknown profile/algorithm/duplicate key fail closed
P7 legal Producer output accepted by production Verifier and Reference Oracle
P8 single-field malicious mutation cannot remain PASS without explicit rule
```

属性测试必须使用确定性 seed 或冻结输入，失败时可重现。P4/P8 的有限生成域必须在测试
中可见，不能把抽样测试描述成对所有可能输入的数学证明。

## 8. Checkpoint 生命周期

唯一正常前进序列是：

```text
constructed
  -> locally_verified
  -> pending_non_equivocation
  -> externally_anchored
  -> usable
```

`externally_anchored` 至少要求 N1；`usable` 至少要求 N2。`usable` 之后只允许进入
`superseded`、`disputed` 或 `key_compromised`；这些状态不能被静默改回绿色。实现中的
状态迁移守卫拒绝越级和缺证据迁移。

## 9. Witness、Monitor 与 Public Anchor

Witness/Anchor 必须先做本地验证，之后才能签名。安全 Producer API 不允许调用方填写
`consistency_validated=true` 或任意指定被保护的 Checkpoint 字段；它从经过完整性验证的
Bundle、operator checkpoint signature 和 consistency proof 推导这些值。

每个有效 N2 Receipt 至少绑定：

```text
work_anchor_id
checkpoint_sequence
checkpoint_digest
previous_checkpoint_digest
tree_size
merkle_root
profile_version
operator_key_id
consistency_proof_digest
policy_id
policy_digest
observed_at
valid_until
```

只发布 bare Merkle root 不足以建立 N2。阈值由 Bundle 外单独固定的 policy digest
选择；Receipt 不能携带并自行选择使自己通过的政策。k-of-n 计数同时按 principal 和
`trust_boundary_id` 去重；运营方自己的橡皮图章不构成外部 Witness。

## 10. Verifier 分歧

多个 Verifier 的判定使用完整 decision transcript digest 比较。分歧时结果必须进入
`quarantined`，并固定：

```text
manual_override = prohibited
majority_vote = prohibited
prefer_official = prohibited
clarification_required = true
```

人工可以发布新规范、Errata、新向量或新实现并重新验证，但不能修改一次既有判定使其
表面一致。当前只有一个实现核心，因此报告中的 `disagreement_status=none` 只表示本次
没有第二份判定输入，不表示不存在实现缺陷。

## 11. 报告、存储与运行路径

- Verifier report protocol：`continuum.colophon-verifier.report.experimental.v2`；
- Stored verification protocol：`continuum.colophon-seal.stored-verification.experimental.v2`；
- 每份报告的全部字段（除摘要本身）进入 `decision_transcript_digest`；
- 独立提供的 Non-equivocation policy/receipt input 进入 verification identity，并随
  纯数据验证记录保存；
- Trust Store 本体不写入 SQLite，只保存其标识和摘要；任何私钥都不得进入 Bundle、
  API、SQLite、日志或报告；
- CLI 的第三个可选文件 `--non-equivocation-input` 与 Bundle/Trust Store 一样执行
  regular-file、no-symlink、稳定 inode/size/time 和有界 canonical JSON 检查；
- API read-only verify 写入 0 个权威事件；只有非 `FAIL` 结果可以 prepare，并在精确
  二次人工确认后导入只追加验证记录。

## 12. 当前证据与禁止声明

当前本地实现状态是：A 由具体 Bundle 决定，N0—N3 算法可验证，D2，T0，review
`none`，production `experimental`。N2/N3 测试使用本地生成的不同控制边界夹具，仅证明
算法路径，不证明现实世界已经部署 Witness/Monitor。

以下声明继续禁止：法律作者、版权所有权、原创性、完整贡献者集合、隐藏事件不存在、
绝对 non-equivocation、现实组织独立、永久离线当前状态、SCITT/COSE/WebAuthn 合规、
生产安全批准以及已完成外部发布。

## 13. 验证入口

```bash
corepack pnpm --filter @continuum/colophon-seal typecheck
corepack pnpm --filter @continuum/colophon-seal test
corepack pnpm --filter @continuum/colophon-seal build
corepack pnpm --filter @continuum/colophon-verifier build
corepack pnpm --filter @continuum/colophon-verifier test
corepack pnpm check
```

根门通过只允许结论为 `experimental_local_operable`。提升 D3/D4/T1/T2、外部可用或
production 状态，必须由新的、摘要绑定的外部证据和版本化变更完成。
