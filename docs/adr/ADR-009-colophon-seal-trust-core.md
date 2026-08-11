# ADR-009：Colophon Seal 信任核心替换与独立审查门

> status: `accepted_product_direction_security_candidate`
> decided_by: `project_owner`
> decided_at: `2026-08-10`
> security_review_status: `independent_crypto_review_required_not_performed`
> production_security_approval: `false`
> supersedes: `ADR-008 operator-centric proof interpretation only`
> retains: `ADR-008 Contribution Airlock and internal append-only lineage`

## 1. 决定

Colophon 仍是 Continuum 唯一参赛产品主线，不建设第二个平行产品。ADR-009 用以下
候选信任核心替换 ADR-008 中可能被理解为“运营方日志本身足以成为对外证明”的部分：

```text
Controller Observation
  -> Canonical Claim
  -> role-authorized counterparty attestations
  -> private per-work append-only history
  -> independently registered checkpoint
  -> supersession/status stream
  -> claim-scoped Proof Airlock
  -> trusted independent verifier
```

保留 ADR-008 已实现的：

- Contribution Capsule 与单调收窄；
- Claim Compiler/Proof Airlock 的最小披露方向；
- Audience Binding、Metadata Leakage Report 和 Non-claims；
- SQLite 内部只追加谱系、Proposal Gate 与恢复纪律；
- Controller Observation Boundary 与法律声明限制。

完整候选合同见
[`COLOPHON_SEAL_SECURITY_AND_EVIDENCE_SPEC.md`](../COLOPHON_SEAL_SECURITY_AND_EVIDENCE_SPEC.md)。

## 2. 决定理由

现有本地事件链和 Journal Anchor 能发现一部分本机篡改/回退，但二者仍在同一运营边界；
它们不能证明交易对手自己对精确声明签名，也不能独立阻止运营方向互不见面的验证者
展示两个各自自洽的视图。

新核心把不同主体的责任拆开：

- Controller 只签自己的观察；
- Human Steward 只签自己有资格同意的声明；
- Transparency Service/Witness 只证明登记与追加属性；
- Status Stream 只表达后续纠正、争议和密钥状态；
- Verifier 只验证证据，不判断现实作者身份。

## 3. 审批与审查权

项目所有者决定产品方向和是否投入资源。模型可以起草、构造攻击和生成测试向量，但
不能批准密码学安全。生产安全声明必须由具名、明确范围、书面负责的密码学专家审查；
规范审查也不能替代实现完成后的代码审查。

固定状态：

```text
design_status = candidate
model_review = adversarial_review_only
independent_crypto_review = required_not_performed
production_security_approval = false
```

## 4. 当前实现状态

本 ADR 只冻结方向和安全门，不表示新 Trust Core 已实现。当前 Schema v10、API/Web 和
Colophon 包仍是 ADR-008 MVP。现有数据不得追溯性升格：

- Gate Receipt 不是交易对手密码学签名；
- 本机 Journal Anchor 不是独立 Transparency Receipt；
- `operator_attested` 不是 `controller_observed`；
- 旧 `approved` 事件不能自动成为 A1/A2；
- 不得回填过去不存在的签名时间。

## 5. Assurance 决定

不使用简单签名数量评分，采用角色感知等级：

| level | evidence |
|---|---|
| `A0_observed` | Controller Observation |
| `A1_unilateral_attested` | 一名有资格主体签名 |
| `A2_mutually_attested` | Claim 要求的全部主体签同一摘要 |
| `A3_transparency_anchored` | A2 + 独立透明度收据/见证证据 |
| `A4_current_status_checked` | A3 + 新鲜状态证据 |

Credential control、Account identity 和 Legal identity 必须分别显示。

## 6. 外层隐私与呈现决定

用户选择要证明的 Claim，而不是手选 Event。Compiler 必须自动包含必要签名、Receipt、
当前负面状态、限制和泄漏报告。`.colophon-seal` 是纯数据；Trusted Verifier 独立安装。
单文件 HTML 只作为 `presentation_only` 派生产物。

## 7. SCITT 对齐边界

长期方向是 Colophon SCITT Profile，而不是自创类似 CT 的协议。RFC 9943 基础 Statement
是单 Issuer，因此多方共同确认应由多个 Issuer Evidence 引用同一 Claim Digest，而非
把多人伪装成一个签发者。WebAuthn Assertion 与 COSE_Sign1/SCITT Statement 的精确映射
仍需独立审查；当前禁止 `SCITT compliant` 声明。

## 8. 实施顺序

1. 冻结安全/证据规范、威胁模型、声明与权限矩阵；
2. 具名密码学专家书面审查；
3. 由项目所有者决定采纳修订；
4. 先做实验合同、测试向量和独立 Verifier；
5. 再接 WebAuthn、外部 Transparency/Status 与 Claim Compiler；
6. 实现级独立审查后才允许生产安全声明；
7. Padding、不可关联假名、Predicate/ZK 等 Layer 2 另行审查和决定。

## 9. 外部效果

本 ADR 与本轮规范工作不访问真实 Minds、不消费 Cognition、不发送消息、不发布、
不 Equip、不改变 Circle/权限、不登记 WebAuthn 凭据、不调用 Witness/链/TSA，也不修改
live SQLite 数据。
