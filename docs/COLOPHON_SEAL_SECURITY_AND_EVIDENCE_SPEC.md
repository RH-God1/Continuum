# Colophon Seal Security and Evidence Specification

> document_id: `CONTINUUM-COLOPHON-SEAL-SECURITY-AND-EVIDENCE-SPEC`
> version: `0.1.0`
> updated: `2026-08-10`
> product_name: `Colophon Seal`
> formal_name: `Countersigned, Transparency-Anchored, Claim-Scoped Lineage Attestation`
> design_status: `candidate_for_independent_crypto_review`
> product_direction: `approved_by_project_owner`
> model_review: `adversarial_review_only`
> independent_crypto_review: `required_not_performed`
> production_security_approval: `false`
> implementation_status: `specification_only`
> scitt_status: `profile_alignment_only_not_claimed_compliant`

## 0. 规范地位

本文件冻结 Colophon Seal 的候选安全与证据边界，供具名密码学专家进行书面审查。
它不是安全认证，也不是生产上线批准。项目所有者已经决定采用本产品方向；该决定不把
密码学正确性审批权交给模型、项目所有者或同一实现主体。

当前 Continuum 运行时仍是 ADR-008 所记录的 Colophon MVP：内部 SQLite 只追加谱系、
本地 Journal Anchor、Proposal Gate、Contribution Airlock 和 Creator Web surface。
截至本文件版本，运行时尚未实现交易对手共同签名、独立透明度收据、公开分叉监视、
Seal Bundle、状态查询或独立可信 Verifier。任何实现或页面都不得把本规范描述成已经
运行的能力。

本文件中的 `MUST`、`MUST NOT`、`SHOULD` 和 `MAY` 表示候选 Profile 的规范性要求；
它们只有在外部审查通过、项目所有者采纳审查结论并完成实现验证后，才成为生产合同。

## 1. 目标与非目标

### 1.1 目标

Colophon Seal 要把以下五类事实分开证明：

1. Continuum Controller 在自己的观察边界内看到了什么；
2. 哪个凭据在什么声明上表达了同意；
3. 该声明是否进入了可审计的追加历史；
4. 某个 Checkpoint 是否被独立透明度机制登记；
5. 截至哪个状态时间点，是否存在纠正、争议、撤回、替代或密钥妥协。

最终输出不是“谱系是真的”，而是逐属性结果，例如：

```text
claim_bytes_integrity             PASS
controller_observation            PASS
required_counterparty_signatures  PASS
external_transparency_receipt     PASS
current_supersession_status        STALE
legal_authorship                   NOT_PROVEN
complete_contributor_list          NOT_PROVEN
```

### 1.2 明确非目标

Seal 不证明、也不得暗示：

- 法律作者身份、版权、专利权、税务责任或收益权归属；
- 原创性、未抄袭、作品质量或内容真实；
- Mind 的内部推理、底层模型、训练来源、意识或所有权；
- Provider 对归因、保留、传播、删除或账号身份的内部真相；
- 所有贡献者均已出现、没有隐藏事件或日志绝对完整；
- 完全阻止恶意运营方尝试分叉；
- 永久离线条件下的“当前仍有效”；
- 单一 HTML 报告自身是可信验证器；
- 当前实现符合 SCITT、WebAuthn、RFC 3161 或任何链协议。

## 2. 核心证据词汇

| term | 严格含义 | 不能被替换成 |
|---|---|---|
| `observation` | Controller 在指定通道收到并记录了一组字节 | 作者事实、原创事实 |
| `provider_attribution` | Provider 元数据当时把字节标为来自某个主体 | Provider 内部事实、法律身份 |
| `attestation` | 某凭据对精确声明摘要执行了可验证签名仪式 | 法律身份自动成立 |
| `agreement` | 声明所要求的全部角色都对同一摘要完成有效 Attestation | 任意数量签名 |
| `registration` | 透明度服务把 Signed/Registered Artifact 纳入其 VDS 并返回收据 | 声明内容真实 |
| `historical_integrity` | Bundle 中的声明、签名和 Checkpoint 在指定历史点一致 | 目前仍有效 |
| `current_status` | 在明确 `status_as_of` 时点查询到的最新有效状态 | 永久有效 |
| `presentation` | 从已验证数据生成的人类可读页面 | 信任根或验证器 |

### 2.1 必须公开的安全属性

每个 Bundle 必须逐项输出：

```text
tamper_evidence
append_only_from_known_checkpoint
equivocation_detectability
real_world_correspondence
history_completeness
historical_integrity
current_status
current_status_freshness
```

默认且诚实的边界是：

```text
tamper_evidence = conditional_on_verified_primitives
append_only_from_known_checkpoint = conditional_on_valid_consistency_evidence
equivocation_detectability = conditional
real_world_correspondence = not_proven
history_completeness = not_proven
```

`non_equivocation = absolute` 是禁止声明。

## 3. 信任角色

### 3.1 Continuum Controller

Controller 是模型外的确定性编排者。它可以：

- 记录观察通道、Provider 归因元数据和收到的字节；
- 计算 Commitment、Claim Digest 和私有工作树；
- 验证本地合同、角色要求、签名证据和状态流；
- 编译最小披露 Bundle；
- 向外部透明度服务提交已经授权的公开承诺。

Controller 不能：

- 代表 Human Steward 共同签名；
- 把 Proposal Gate 回执冒充独立密码学签名；
- 断言 Provider 内部状态或现实作者身份；
- 成为唯一 Transparency Service、唯一 Witness 和唯一 Verifier；
- 自己批准自己设计的密码学安全声明。

### 3.2 Human Steward 与经济利益相关方

Human Steward 只对自己有资格知道和同意的声明签名。受声明影响的主体集合由 Claim
Profile 确定，不能由调用方随意减少。收益比例声明必须由全部经济利益相关方签署同一
摘要；署名声明必须由所有被加入、删除或改变署名的相关方签署。

### 3.3 Provider 与 Mind

Provider 和 Mind 是外部不受信来源。除非未来存在单独、经过验证的签名接口，否则
Provider/Mind 名称只能作为 `provider_attributed_source` 出现在 Controller Observation
中。Minds Builder 消息返回不是 Mind 密钥签名。

### 3.4 Transparency Service、Witness、Monitor 与 Auditor

- Transparency Service 维护 VDS，并对登记结果签发 Receipt；
- Witness 可对 Checkpoint 共同签名并执行冲突槽规则；
- Monitor 比较 Checkpoint、检查冲突槽和一致性；
- Auditor 重放公开记录并生成可归责的违规证据。

Continuum 本机 Journal Anchor 与主数据库受同一运营边界控制，不属于独立
Transparency Service 或独立 Witness。

### 3.5 Trusted Verifier

Trusted Verifier 是独立安装、固定版本、来源可信的验证程序。它的信任根必须来自：

- Verifier 内置且版本化的 Trust Store；或
- 用户通过独立可信通道明确安装的 Trust Store。

Bundle 内自带的公钥、根证书、策略或 Verifier JavaScript 一律是待验证数据，不能因为
“在 Bundle 里”就自动受信。

### 3.6 模型与审查者

模型可以起草规范、构造攻击、生成测试向量和定位矛盾。模型输出只能标记为
`adversarial_review_only`。正式密码学审查者必须是真实姓名、明确范围、书面结论、
可公开承担专业责任的人员；同一模型、同一上下文或同一系统内角色切换不构成独立审查。

## 4. Threat Model

### 4.1 受保护资产

- Canonical Claim 的精确语义与字节；
- Human Steward 对声明的真实签名证据；
- Artifact、正文和摘要的 Commitment；
- 每作品追加历史和 Checkpoint 前驱关系；
- 外部 Receipt、Witness Signature 和 Status Snapshot；
- Trust Store、Credential Registry 与 Key 生命周期事件；
- 私有作品身份、贡献者关系、时间节奏和未披露内容。

### 4.2 攻击者能力

候选设计必须考虑：

1. 恶意或被攻破的 Continuum Operator；
2. 能修改数据库、页面、Bundle 或展示 HTML 的本机管理员；
3. 会返回错误归因或错误字节的 Provider；
4. 会故意签署虚假声明的 Issuer；
5. 被盗、轮换、恢复或错误绑定的 Steward Credential；
6. 向不同验证者展示不同视图的 Transparency Service；
7. 用过期 Bundle 隐瞒新争议或替代状态的谈判方；
8. 修改 Bundle 内 Verifier 代码让页面恒显绿色的攻击者；
9. 对短标题、短备注进行字典枚举的观察者；
10. 通过 Tree Size、时间、稳定标识符和锚定频率重建协作图的观察者；
11. 重放 WebAuthn challenge、跨 Origin 使用断言或替换展示内容的攻击者；
12. 构造超大、递归、路径穿越或压缩炸弹 Bundle 的攻击者；
13. 把另一个 Workspace、Project、Audience 或 Purpose 的证据拼接进当前 Bundle 的攻击者；
14. 在创世时为不同交易对手制造两个互不相认 `work_subject` 的运营方。

### 4.3 信任假设

必须显式配置而不能默认为真的假设包括：

- 使用的散列和签名算法在验证时仍满足安全策略；
- 至少一个受信外部 Transparency Service/Witness 未与运营方共同作恶；
- 验证者取得了正确的外部 Trust Store；
- Human Steward 的认证器私钥没有在签名时被攻破；
- `work_subject` 创世绑定已由相关方看到、签署并外部登记；
- 当前状态查询到达了受信状态服务或拿到了新鲜的签名状态快照。

任何假设不成立时，Verifier 必须降级为 `PARTIAL`、`STALE` 或 `NOT_PROVEN`，不得
自动给出总绿色结果。

### 4.4 安全目标

- 修改已披露声明、签名、Artifact Commitment 或 Checkpoint 后应被检测；
- 对已知 Checkpoint 的后续历史可验证为只追加；
- 同一已绑定作品、同一 Checkpoint 槽出现两个不同后继时，可形成可携带的冲突证据；
- 未满足角色资格和完整签名集合时，不得达到 `mutually_attested`；
- 旧声明的历史密码学有效性与当前权威性分开；
- 用户只选择要证明的 Claim，系统自动闭包必要证据和反面状态；
- Bundle 不携带可执行的唯一信任判断逻辑；
- 所有泄漏、Non-claims 和新鲜度限制与正面结果同级显示。

## 5. Controller Observation Boundary

### 5.1 规范观察记录

Controller Observation 的逻辑字段至少为：

```text
protocol
observation_id
workspace_id
project_id
observer = continuum_controller
observed_channel
provider_id
provider_interaction_id | null
provider_attributed_source
provider_claim_status = unverified_external_attribution
request_commitment
response_artifact_commitment
response_summary_commitment | null
observation_time_bucket
controller_policy_version
```

`provider_attributed_source` 对外默认使用项目内 Alias 或不可逆 Commitment，不使用真实
Mind ID、人名或账号名。

### 5.2 允许的自然语言

允许：

> Continuum Controller 在指定消息通道观察到该输出；当时的 Provider 元数据把它归因
> 给项目内 Alias X。

禁止：

> Mind X 创作、拥有或原创了该作品。

### 5.3 观察等级

- `controller_observed`：由第一方 Adapter 形成，绑定 interaction ID、响应指纹和实际字节；
- `operator_attested`：操作者粘贴或描述，Controller 只观察到操作者提交；
- `provider_attributed`：Provider 元数据的外部归因；
- `unverified_statement`：只有文本陈述，无可复验观察证据。

四者不得相互升格。当前 Colophon MVP 的人工粘贴输出只能进入
`operator_attested`。

## 6. Canonical Claim Model

### 6.1 Claim Body v1

候选逻辑模型：

```text
CanonicalClaimV1 = {
  protocol: "continuum.colophon.claim.v1",
  claim_id,
  workspace_id,
  project_id,
  work_subject_commitment,
  claim_type,
  claim_version,
  predicate,
  subject_refs[],
  object_commitments[],
  evidence_refs[],
  affected_principals[],
  required_signer_roles[],
  policy_version,
  created_at_bucket,
  valid_from_bucket | null,
  valid_until_bucket | null,
  prior_claim_digest | null
}
```

`claim_id` 是本地引用，不进入密码学身份判断；`claim_digest` 只由规范字节计算。
`affected_principals` 和 `required_signer_roles` 是签名权限计算输入，不能在披露时删除。

### 6.2 Claim 类型与签名权限矩阵

| claim_type | 有资格签署／签发者 | 最强允许表述 |
|---|---|---|
| `controller_observation` | Controller Credential | Controller 观察到了指定通道字节 |
| `provider_attribution_observed` | Controller Credential | Provider 当时这样标记来源 |
| `contribution_accepted` | 接受该贡献进入项目的 Steward | 该凭据当时接受该贡献 |
| `credit_agreed` | 全部受署名增删改影响的 Steward | 所有列明凭据同意精确署名表 |
| `revenue_split_agreed` | 全部经济利益相关方 | 所有列明凭据同意精确比例和适用范围 |
| `final_artifact_approved` | 项目策略列明的全部批准角色 | 这些凭据批准了精确 Artifact Commitment |
| `dispute_opened` | 任一受影响方 | 该方提出争议；不自动证明争议理由为真 |
| `claim_corrected` | 原声明与替代声明策略要求的签名集合 | 相关方共同采用新的精确声明 |
| `attestation_withdrawn` | 原 Attestation 的凭据或受信密钥状态机构 | 该签名者撤回自己的 Attestation |
| `key_compromised` | Credential Authority/Key Owner，按策略验证 | 指定密钥状态被报告为受影响 |
| `transparency_registered` | Transparency Service Receipt Key | 指定 Artifact 已进入该 VDS |
| `timestamp_existence` | RFC 3161 TSA 或等价受信时间服务 | 指定摘要不晚于该可信时间存在 |

以下 Claim 没有合法签名者，因为本 Profile 无权证明：

```text
legal_authorship
copyright_ownership
originality
complete_contributor_list
absence_of_hidden_events
internal_mind_state
provider_retention_or_deletion
```

### 6.3 收益比例不变量

`revenue_split_agreed` 必须：

- 使用整数最小单位或有界有理数，不使用浮点数；
- 明确总量、货币/收入定义、地区、时间范围、扣除项和舍入规则；
- 对同一适用范围的分配总和精确等于策略要求值；
- 所有受影响经济利益相关方签署同一 Claim Digest；
- 任何比例、主体或范围变化都形成新 Claim 和 Supersession。

Seal 验证这些字节和签名，不判断合同法律效力。

## 7. Canonical Encoding 与 Commitment

### 7.1 编码原则

- Wire Profile 的最终 CBOR/COSE 选择必须经独立审查；
- 逻辑 Claim 必须有唯一规范字节表示，拒绝重复键、未配对 Unicode surrogate、
  非有限数字、无界整数、未知关键字段和非规范顺序；
- 编码必须携带 `profile_version` 与 `crypto_suite_id`；
- 未识别关键版本或算法时失败关闭；
- 不得把 JSON 字符串化的实现偶然行为当跨语言规范。

首选候选是 Deterministic CBOR + COSE，但在通过测试向量和互操作测试前只能称为
`SCITT-aligned candidate`，不能称为 `SCITT compliant`。

### 7.2 域分离与长度分帧

所有自有散列输入必须使用固定 ASCII 域标签和长度分帧：

```text
frame(x) = uint64be(byte_length(x)) || x
H_v1(domain, parts...) = SHA-256(frame(domain) || frame(part_1) || ...)
```

候选域标签至少包括：

```text
continuum.colophon.claim.v1
continuum.colophon.content-commitment.v1
continuum.colophon.summary-commitment.v1
continuum.colophon.checkpoint.v1
continuum.colophon.anchor-slot.v1
continuum.colophon.status.v1
continuum.colophon.webauthn-challenge.v1
continuum.colophon.bundle-manifest.v1
```

不得复用同一 Digest 在没有域标签的不同协议角色中。

### 7.3 低熵内容

正文和摘要必须分别 Commitment：

```text
content_commitment = H_v1(content-domain, content_salt, content_bytes)
summary_commitment = H_v1(summary-domain, summary_salt, summary_bytes)
```

- 每个 Salt 必须由 CSPRNG 生成，最少 128 bits；
- 正文与摘要使用不同 Salt；
- Salt 不得从项目 ID、时间或内容确定性推导；
- Salt 只在需要打开对应 Commitment 的 Bundle 中披露；
- 披露摘要只能证明“这是当时被承诺的摘要”，不能证明摘要忠实于隐藏正文。

## 8. Countersignature Envelope

### 8.1 角色感知，而非数量感知

达到共同确认的条件是：

```text
valid_signer_principals == policy.required_principals
and every signature binds the same claim_digest
and every signer role is authorized for this claim_type
and no required attestation is withdrawn or invalidated
```

`3-of-3`、`2-of-3` 或签名总数本身不是 Assurance。三个运营方/Witness 签名不能替代
两个收益交易对手的同意。

### 8.2 多 Issuer 与 SCITT 的关系

RFC 9943 的基础 Statement 是单 Issuer。Colophon 不把多方签名伪装成一个 Issuer：

1. 先生成一个 Canonical Claim Digest；
2. 每个 Steward 分别生成一条 Attestation Evidence，引用同一 Digest；
3. 可使用真实 COSE Issuer Key 的主体，未来可产生独立 COSE_Sign1 Statement；
4. 使用 WebAuthn 的主体产生独立可验证的 WebAuthn Assertion Envelope；
5. Transparency Registration 只证明这些 Evidence/Checkpoint 被登记，不替代其内部验证。

WebAuthn Assertion 不是自动等同于 SCITT COSE_Sign1。二者的精确封装和媒体类型映射是
独立审查项目；在完成前不得声称 SCITT interoperability。

### 8.3 WebAuthn 候选签名仪式

邮件链接只负责把用户带到确认页面；点击链接本身不是签名。候选流程：

```text
server creates single-use ceremony_id + nonce + expiry
  -> server renders exact canonical claim and limitations
  -> client confirms
  -> WebAuthn assertion challenge binds:
       claim_digest
       presentation_digest
       ceremony_id
       nonce
       expires_at
       policy_version
  -> server verifies assertion
  -> immutable Attestation Evidence is appended
```

服务器验证必须包括：

- challenge 精确匹配且只使用一次；
- `type`、RP ID hash、Origin 和必要时 `topOrigin` 精确匹配 allowlist；
- User Presence 位存在；高影响 Claim 要求 User Verification 位；
- 签名算法、凭据公钥和签名有效；
- Credential 属于当轮 Claim 所要求的 Principal/Role；
- Claim、Presentation、Policy 和最新状态在签名完成前未漂移；
- 响应在 TTL 内；重放、跨 Workspace、跨 Audience、跨 Purpose 全部拒绝。

### 8.4 身份强度必须分栏

每条 Attestation 必须分别输出：

```text
credential_control_verified
account_identity_verified
legal_identity_verified
credential_registration_anchored
```

WebAuthn 只直接证明已注册凭据对挑战完成了有效断言；它不自动证明法律姓名。运营方仍
控制账号与 Credential Registry，因此初始 Credential Registration 必须形成可审计、
外部锚定的登记收据。没有独立身份核验时，`legal_identity_verified` 必须为
`false` 或 `unknown`。

## 9. Role-aware Assurance

| level | 必要证据 | 允许的最强说法 |
|---|---|---|
| `A0_observed` | 有效 Controller Observation | 系统在自身边界观察到该事件 |
| `A1_unilateral_attested` | 一名有资格主体对精确 Claim 签名 | 一方凭据当时确认该声明 |
| `A2_mutually_attested` | Claim Profile 要求的全部不同主体签同一 Digest | 列明的全部凭据共同确认该声明 |
| `A3_transparency_anchored` | A2 + 受信外部 Receipt/Witness + Checkpoint 链有效 | 共同声明在锚定后未被秘密改写，分叉可按声明条件检测 |
| `A4_current_status_checked` | A3 + 新鲜且受信的 Supersession/Status 证据 | 截至明确时点未发现使其失效的更新 |

Assurance 取所有必要检查中的最低等级。身份限定词必须与等级并列显示，例如：

```text
assurance = A2_mutually_attested
credential_control_verified = true
account_identity_verified = true
legal_identity_verified = unknown
```

## 10. Private Per-work Tree 与 Checkpoint

### 10.1 两层结构

```text
Private Per-work Event Tree
  -> Work Checkpoint
  -> Opaque Public Anchor Record
  -> External Transparency Service / Witness / Public Anchor
```

私有树保存：Observation、Claim、Attestation、Artifact Commitment、Boundary Change、
Supersession 和 Status。公共层不保存正文、真实作品名、真实 Mind ID 或人名。

### 10.2 RFC 9162 候选树

若采用 RFC9162_SHA256，叶和内部节点必须严格使用该算法的域前缀，并以官方测试向量
验证。Colophon 不另行发明“相似但不兼容”的 Merkle 算法。

### 10.3 Work Checkpoint v1

```text
WorkCheckpointV1 = {
  protocol,
  work_subject_commitment,
  checkpoint_sequence,
  previous_checkpoint_digest,
  tree_size,
  merkle_root,
  status_head_digest,
  policy_version,
  created_at_bucket,
  signing_key_id,
  crypto_suite_id
}
```

不变量：

- `checkpoint_sequence` 从 0/1 的 Profile 固定起点单调递增；
- 非创世 Checkpoint 必须引用上一 Digest；
- 同一逻辑序号只能有一个规范后继；
- `tree_size` 不得回退；
- Policy/Key 变化必须有前置状态声明；
- Inclusion Proof 与 Consistency Proof 必须分别验证，不能只验签名。

### 10.4 公开冲突槽

仅发布不透明 Root 仍可能让运营方创建两个互不相见的历史。候选公共记录至少包含：

```text
anchor_slot_id = H_v1(anchor-slot-domain, work_subject_secret, sequence)
checkpoint_commitment = H_v1(checkpoint-domain, canonical_checkpoint_bytes)
```

受信 Witness/Transparency Policy 必须拒绝同一 `anchor_slot_id` 的第二个不同
`checkpoint_commitment`，或至少返回能永久携带的冲突证据。`anchor_slot_id` 不暴露
作品名；不同序号默认不可由不知 `work_subject_secret` 的公众关联。

这一设计仍有创世分叉风险：恶意运营方可能给不相见的交易对手分配不同
`work_subject_secret`。因此创世 Subject Commitment 必须由相关 Steward 共同确认并
首先锚定。没有共同创世绑定时，`equivocation_detectability` 必须降级。

### 10.5 外部锚定最低合同

外部服务至少返回：

```text
service_id
receipt_profile
anchor_slot_id
checkpoint_commitment
registration_time
receipt_signature
receipt_key_id
policy_version
```

如果使用 SCITT/COSE Receipt，还必须验证 VDS、Proof Type、COSE Sign1、Inclusion
Proof 和需要的 Consistency Proof。若使用 RFC 3161，时间戳只证明摘要不晚于某时间
存在；它不能单独证明追加历史或无分叉。

链上锚定不是天然防分叉。协议仍必须定义冲突槽、唯一后继、前驱绑定、监视和
`equivocation_evidence`。

## 11. Supersession 与 Current Status

### 11.1 状态集合

```text
active
corrected
superseded
disputed
withdrawn
rights_changed
boundary_breach_detected
key_compromised
```

状态事件只追加，不删除旧 Bundle 或旧签名。

### 11.2 权限与效果

- `disputed`：任何受影响主体可以提出；立即使聚合结果至少为 `PARTIAL`；
- `withdrawn`：签名者只能撤回自己的 Attestation；Assurance 重新计算；
- `corrected` / `superseded` / `rights_changed`：必须满足替代 Claim 的角色矩阵；
- `boundary_breach_detected`：由 Controller、Auditor 或受影响方按 Profile 提出，
  触发人工复核，不静默删除历史；
- `key_compromised`：按 Credential/TS Key 状态策略处理；不得自动假定妥协前已锚定
  证据全部失效，也不得假定妥协后证据仍可信。

### 11.3 历史完整性与当前权威性

旧 Bundle 的正确输出示例：

```text
cryptographically_valid = true
historical_integrity = PASS
currently_authoritative = false
superseded_by = <new_statement_digest>
status_as_of = <timestamp>
```

离线 Verifier 只能断言：

> 截至 Bundle 内最后一个受信 Status Checkpoint，未发现替代。

它不能断言“现在仍没有替代”。新鲜度由 Claim Profile 定义；高影响收益声明可要求比
普通署名更短的状态有效期。过期必须显示 `STALE`，不能继续总绿。

### 11.4 状态遗漏防护

Claim Compiler 在生成 Bundle 时必须：

- 查询到 `status_as_of` 的全部相关状态；
- 包含使正面 Claim 降级的争议、撤回、密钥和边界事件；
- 提供状态查询来源、Receipt、时间和 freshness policy；
- 无法证明查询完整性时把 `history_completeness` 保持为 `not_proven`。

## 12. Claim Compiler 与 Proof Airlock

### 12.1 用户输入是 Claim，不是 Event 选择器

用户选择：

> 证明相关方曾同意 60/40 的精确收益分配。

用户不能直接勾选几条有利 Event。Compiler 必须自动计算证明闭包：

```text
Canonical Claim
required signer set
all required Attestation Evidence
credential registrations and identity qualifiers
artifact/summary commitments needed to interpret the claim
inclusion and consistency evidence
external transparency receipts
current supersession/status snapshot
audience/purpose binding
limitations and non-claims
metadata leakage report
```

### 12.2 Audience Binding

私人 Bundle 必须绑定：

```text
audience
purpose
challenge_nonce
issued_at
expires_at
status_as_of
compiler_policy_version
```

Audience Binding 不能阻止文件复制；它只让越界复用、过期和错误目的可被识别。

### 12.3 Non-claims

每个 Bundle 必须包含且 Verifier 必须显示：

```text
not_proven:
  - legal_authorship
  - originality
  - copyright_ownership
  - complete_contributor_list
  - absence_of_hidden_events
  - internal_mind_state
  - provider_retention_or_deletion
  - current_status_after_status_as_of
```

不得允许 Presentation 隐藏 Non-claims。

### 12.4 Metadata Leakage Report

至少报告：

```text
disclosed_claim_count
disclosed_event_count
time_precision
work_tree_size_disclosed
transparency_log_position_disclosed
stable_identity_linkability
cross_bundle_linkability
cross_work_linkability
work_relationships_disclosed
content_openings_disclosed
summary_openings_disclosed
hidden_content_commitments_count
unproven_claims
status_freshness
```

## 13. Seal Bundle 与 Verifier Trust Boundary

### 13.1 Bundle 是纯数据

`.colophon-seal` 必须是纯数据证明包。最终容器格式需要独立审查，但必须满足：

- 有根 Manifest、版本、媒体类型、每个对象摘要和长度；
- 文件名规范化，无绝对路径、`..`、符号链接或设备文件；
- 有对象数、单对象大小、总展开大小和嵌套深度上限；
- 未知关键媒体类型失败关闭；
- 不执行脚本、宏、外部资源或 Bundle 内 Verifier；
- 不从 Bundle 自动安装 Trust Anchor、证书、扩展或策略；
- 解析与验证在资源限制内完成，防止压缩炸弹和内存耗尽。

### 13.2 Trusted Verifier

Verifier 必须分阶段验证并输出每项结果：

1. 容器和 Manifest；
2. Canonical Claim；
3. Artifact/summary Commitment；
4. Signer Authority Matrix；
5. 每条 Credential/Signature Evidence；
6. Work Tree Inclusion/Consistency；
7. 外部 Receipt 与 Trust Store；
8. Supersession/Status 与 freshness；
9. Audience/Purpose/Expiry；
10. Leakage Report 与 Non-claims。

检查状态至少为：

```text
PASS
FAIL
PARTIAL
STALE
NOT_PROVEN
```

总状态只能写 `Selected cryptographic checks passed`，不能写 `This lineage is true`。

### 13.3 Presentation HTML

`report.html` 可以是单文件、离线、精美的 Colophon Page，但必须：

- 从已验证结果生成；
- 明确标注 `presentation_only`；
- 显示 Verifier 名称、版本和验证时间；
- 显示同级 Non-claims、STALE/PARTIAL 项和 Leakage Report；
- 写明独立验证需要可信 Verifier；
- 不因自身 JavaScript 计算结果而获得信任。

## 14. Key Lifecycle

### 14.1 Key 角色隔离

Controller Observation、Human Attestation、Transparency Receipt、Timestamp 和 Bundle
发行必须使用不同用途的 Key/凭据。Key ID、算法、有效期、状态来源和策略版本必须进入
被签名数据或受保护 Header。

### 14.2 Steward Credential

- 私钥优先留在设备/认证器；
- Credential Registration 必须绑定 Principal、Role、RP ID、Origin、创建时间、
  公钥和策略版本；
- 登记本身应外部锚定并向 Steward 提供可保存收据；
- 增加/替换/移除 Credential 形成只追加状态事件；
- 多设备 Passkey、备份状态和 sign counter 只能按 WebAuthn 语义解释，不能单独作为
  克隆或妥协的绝对证明。

### 14.3 Rotation 与 Compromise

- Rotation 必须引用旧 Key、声明生效点并锚定；
- 旧 Evidence 保留历史验证路径；
- 妥协时间不确定时，相关区间结果必须为 `PARTIAL`；
- 妥协后旧 Bundle 仍可证明“当时存在这些字节”，但签名归属 Assurance 可能下降；
- 长期验证必须保留算法、证书链、状态和可信时间证据；
- TS Receipt Key 妥协与 Steward Key 妥协分开处理。

## 15. 隐私分层

### 15.1 Layer 1 可进入实现候选

- 每作品独立私有树；
- 每事件高熵随机 Salt；
- 正文/摘要分别 Commitment；
- 提交时降低时间精度；
- 公共署名身份与封闭贡献身份分离；
- 公共 Anchor 不放真实作品名、Mind ID 或人名；
- Claim Compiler、Audience Binding、Leakage Report 和 Non-claims；
- 公开冲突槽与不透明 Checkpoint Commitment。

这些仍需规范审查和实现审查，不因使用成熟原语而自动获批。

### 15.2 Layer 2 禁止在审查前上线

- Tree Size Padding；
- Bundle 间不可关联假名；
- 隐藏中间节点的派生证明；
- Predicate Proof；
- 零知识证明；
- 复杂跨 Bundle 防关联；
- 任何项目自创密码学构造。

### 15.3 Tree Size 的诚实边界

RFC 9162/9942 Inclusion Proof 会暴露私有树的精确 `tree_size` 和叶位置。公共锚可只
登记不透明 Checkpoint Commitment，但交给某个 Audience 的私有证明仍可能泄漏规模。
在 Padding 通过独立审查前，Leakage Report 必须如实显示这一点。

## 16. 失败状态与恢复

| failure | 必须行为 |
|---|---|
| Canonical bytes 不唯一 | `FAIL`，拒绝签名/登记 |
| 缺少必要角色签名 | `PARTIAL`，不得 A2 |
| 签名有效但身份绑定未知 | 保留签名 PASS，身份限定为 unknown |
| Inclusion 有效但 Receipt Key 不受信 | `PARTIAL` 或 `FAIL`，不得 A3 |
| Consistency Proof 缺失 | 只证明单点 Inclusion，不得声称追加历史 |
| 同一 Anchor Slot 两个不同 Commitment | `FAIL` + 输出 `equivocation_evidence` |
| Status Snapshot 过期 | `STALE`，不得 A4 |
| Bundle 内公钥要求被信任 | 拒绝该 Trust Anchor |
| HTML 显示与 Verifier 结果不符 | 报告不可信，保留纯数据证据 |
| Credential/TS Key 妥协 | 按时间与状态策略重新计算所有受影响项 |
| Workspace/Project/Audience 不匹配 | `FAIL`，禁止拼接 |

任何失败都不得删除旧声明。修复通过新 Claim、Attestation、Checkpoint 或 Status Event
表达。

## 17. Test Vector 冻结清单

独立审查前至少需要版本化、跨实现可复现的以下向量：

1. 同一逻辑 Claim 在两个实现中产生相同规范字节和 Digest；
2. 字段顺序、Unicode、整数边界、重复键和未知关键字段的正负向量；
3. 同一短标题用不同 Salt 产生不同 Commitment；
4. 错 Salt、错正文、错摘要和正文/摘要域互换均失败；
5. 所有所需角色签名完整时达到 A2；
6. 只增加无资格 Witness 签名仍不能达到 A2；
7. 一名必要主体缺失、重复 Credential 或同一主体重复签名时降级；
8. 邮件链接点击但没有 WebAuthn Assertion 时不能达到 A1；
9. WebAuthn challenge、Claim Digest、Presentation Digest、Origin、RP ID、UV、TTL
   任一不匹配时失败；
10. WebAuthn Assertion 重放和跨 Workspace 使用失败；
11. Credential Registry 被替换但缺少受信登记收据时身份绑定降级；
12. RFC 9162 空树、单叶、奇数叶、包含证明和一致性证明官方向量；
13. Inclusion 有效但错误 Root/Leaf Index/Tree Size 失败；
14. Checkpoint 序号回退、前驱不匹配、Tree Size 回退失败；
15. 同一 Anchor Slot 两个不同 Commitment 生成确定性冲突证据；
16. 不同创世 Subject 的 split genesis 被标为不可比较且 Assurance 降级；
17. Receipt 签名正确但 Trust Anchor 仅来自 Bundle 时不受信；
18. RFC 3161 时间戳只提升存在时间证据，不提升追加/共同签名等级；
19. 旧 Claim 被 `superseded` 后历史完整性 PASS、当前权威性 false；
20. 单方 `disputed` 使聚合结果 PARTIAL，但不抹除旧签名；
21. Status Snapshot 刚好到期、时钟偏差和未来时间边界；
22. Compiler 试图遗漏争议/撤回/密钥妥协时失败；
23. Audience、Purpose、Nonce、Expiry 任一漂移时失败；
24. Metadata Leakage Report 对每个披露对象与时间精度计数准确；
25. Bundle 路径穿越、符号链接、压缩炸弹、超大对象和未知关键媒体类型失败；
26. 修改 Presentation HTML 不能改变 Trusted Verifier 的结果；
27. Legacy MVP Event 不能被回填为历史独立签名；
28. 所有明确 Non-claims 即使其他检查 PASS 仍保持 NOT_PROVEN。

规范批准只批准规范版本；实现完成后必须对实际代码、依赖、构建产物和部署配置进行
第二次独立审查。

## 18. 现有 MVP 的迁移规则

### 18.1 不改写旧历史

Schema v10 的 `colophon_lineage_events` 继续作为 Continuum 内部谱系权威。迁移必须
只追加新表/事件，不能修改旧 Event Digest、Gate Receipt 或 Project Sequence。

### 18.2 Legacy Evidence 分类

现有事件最高只能分类为：

```text
legacy_controller_log_evidence
legacy_operator_recorded_human_action
legacy_local_journal_anchor
```

- Proposal Gate 表示 Continuum 内部的人类授权路径，不是交易对手独立签名；
- 本地 Journal Anchor 检测本机日志头回退，不是外部 Transparency Receipt；
- 现有 `approved` 事件不能自动成为 A1/A2；
- 现有人工贡献不能自动升格为 `controller_observed`。

### 18.3 禁止追溯性伪造

未来 Steward 可以在当前时间签署“我现在确认/接受该历史 Observation”的新 Claim，
但必须保留真实 `attested_at`，不得回填旧时间或声称当时已经完成密码学签名。新
Attestation 可以引用旧 Event Digest，不能替换旧事件。

## 19. 分阶段实施门

### Stage 0 — 当前阶段

```text
security/evidence specification
threat model
claim matrix
signer authority matrix
anchoring contract
supersession semantics
verifier trust boundary
test vector plan
```

出口条件：具名密码学专家对精确版本完成书面审查。当前状态：`BLOCKED_ON_REVIEW`。

### Stage 1 — 审查后实验实现

- Canonical Claim/Commitment 合同与测试向量；
- Legacy Evidence 适配器；
- 角色感知 Assurance 纯函数；
- 私有 Per-work Tree 与 Checkpoint；
- 纯数据 Bundle parser；
- 独立 Verifier 原型。

必须标记 `experimental_not_for_production`，不得连接真实商业争议或公开安全声明。

### Stage 2 — Layer 1 产品实现

- WebAuthn Registration/Assertion；
- Credential Registry 与外部登记收据；
- 独立 Transparency Service/Witness；
- Supersession/Status 服务；
- Claim Compiler + Proof Airlock；
- Trusted Verifier PWA/桌面应用；
- 派生 Presentation HTML；
- 真实互操作、安全、恢复、升级和部署验证。

必须再次进行实现级独立审查。

### Stage 3 — Layer 2 隐私增强

Padding、不可关联假名、Predicate/ZK 等只有在独立规范审查、实现审查和明确用户决定后
才可进入。

## 20. 独立审查交付要求

审查记录至少包含：

```text
reviewer_legal_name
reviewer_public_profile_or_affiliation
review_scope
spec_version_and_digest
review_date
conflicts_of_interest
algorithms_and_profiles_reviewed
threats_accepted
threats_rejected_or_missing
required_changes
open_questions
security_claims_approved
security_claims_prohibited
implementation_review_required
reviewer_signature_or_verifiable_public_record
```

允许的结论：`approve_with_scope`、`approve_with_required_changes`、`reject`、
`insufficient_scope`。没有上述记录时：

```text
independent_crypto_review = not_performed
production_security_approval = false
```

## 21. 外部审查必须回答的问题

1. Deterministic CBOR/COSE 的具体 Profile 和 Critical Header 是否完整？
2. WebAuthn Assertion Evidence 如何与 SCITT 单 Issuer Statement 安全映射？
3. Credential Registration 的独立身份与外部锚定信任根是否足够？
4. `anchor_slot_id` 是否在防分叉与元数据泄漏之间取得可接受平衡？
5. 创世 `work_subject` 分叉是否需要额外第三方命名或公开登记机制？
6. Checkpoint、Receipt、Status 和 Key Compromise 的时间语义是否可长期验证？
7. 多 Transparency Service/Witness 的选择、阈值和冲突证据格式如何定义？
8. Claim Compiler 如何证明没有故意遗漏已知负面状态，同时不谎称全历史完整？
9. Bundle 容器、Trust Store 更新和 Verifier 软件供应链如何防篡改？
10. 哪些宣传用语在现有证据下仍然越权？

## 22. 规范引用

- [RFC 9943 — An Architecture for Trustworthy and Transparent Digital Supply Chains](https://www.rfc-editor.org/rfc/rfc9943.html)
- [RFC 9942 — CBOR Object Signing and Encryption (COSE) Receipts](https://www.rfc-editor.org/rfc/rfc9942.html)
- [RFC 9162 — Certificate Transparency Version 2.0](https://www.rfc-editor.org/rfc/rfc9162.html)
- [RFC 3161 — Internet X.509 Public Key Infrastructure Time-Stamp Protocol](https://www.rfc-editor.org/rfc/rfc3161.html)
- [W3C Web Authentication Level 3](https://www.w3.org/TR/webauthn-3/)
- [RFC 8949 — Concise Binary Object Representation](https://www.rfc-editor.org/rfc/rfc8949.html)
- [RFC 9052 — CBOR Object Signing and Encryption Structures](https://www.rfc-editor.org/rfc/rfc9052.html)

## 23. 冻结结论

Colophon Seal 的候选正式定义是：

> Controller 只对其观察到的消息边界负责；相关 Human Stewards 对自己有资格同意的
> 精确声明分别签名；声明和状态进入每作品追加历史并由独立透明度机制登记；后续争议
> 只能通过可发现的只追加状态更新表达；Claim Compiler 为指定 Audience/Purpose 编译
> 最小必要证据；独立、固定版本、来源可信的 Verifier 逐项验证，而 Bundle 和展示页面
> 不得给自己判定可信。

在具名密码学专家审查本文件的精确版本、并在实现后再次审查实际代码前：

```text
architecture_candidate = true
jam_prototype = permitted_only_with_explicit_experimental_label
independent_crypto_review = not_performed
production_security_claims = prohibited
```
