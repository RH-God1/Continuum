# Continuum Colophon MVP 追溯矩阵

> task_id: CONTINUUM-COLOPHON-MVP-20260809
> authority: 2026-08-09 MVP 裁决 + 2026-08-10 Colophon Seal 裁决/方案 B；后者替换
> 对外信任核心，前者的 Airlock/隐私/本地实现继续保留
> evidence_rule: `locally_verified` 只代表本仓库、本机 API/Web/SQLite 路径的当前证据；不代表真实 Minds、Provider retention、法律作者认证、部署或独立审查

| requirement_id | user_goal | requirement | architecture | implementation | runtime_path | validation | status |
|---|---|---|---|---|---|---|---|
| COL-001 | 一个参赛主产品 | Colophon 是唯一产品主线，Airlock 是内嵌内核 | ADR-008 | `packages/colophon` + 既有 Continuum 分层 | Web → API → Gate → Store | 边界/结构/根级门禁 | locally_verified |
| COL-002 | 最小必要交接 | Contribution Capsule 保存允许任务、最小上下文和显式排除 | Capsule v1 | `packages/contracts/src/colophon.ts` | preview → 人工交接 → exact presentation → confirm | 合同、Controller、API 与浏览器正负路径 | locally_verified |
| COL-003 | 私有背景不扩张 | A→B 私有 creator context 只能减少且不能变形/复活 | Airlock monotonic narrowing | `packages/colophon/src/lineage.ts` + Controller preview guard | child preview + replay | added/mutated/dropped/reintroduced；非法预览 0 写入 | locally_verified |
| COL-004 | 诚实披露证据 | Disclosure Receipt 固定 unknown retention/propagation 和执行标签 | Receipt v1 | contracts + lineage validator + Gate commit | confirmed disclosure → event+Gate Receipt 原子追加 | operator-mediated overclaim、过期、摘要绑定测试 | locally_verified |
| COL-005 | 多 Mind 贡献可验证 | Mind ID、Alias、Capsule、输入/输出 Artifact、fingerprint、时间形成观察记录 | ObservedContribution v1 | contracts + state machine + Controller | contribution record → contributed+derived | 完整交接流、单 Capsule 单贡献与范围测试 | locally_verified_operator_attested |
| COL-006 | 历史不可改写 | 每项目顺序、previous digest、event digest 形成追加链 | Lineage Event v1 + Schema v10 | seal/reduce/replay + `colophon_lineage_events` | Gate → SQLite authority → Journal Anchor | 篡改/断链/投影偏离/Receipt 配对/重开测试 | locally_verified |
| COL-007 | 人类拥有最终决定 | 批准、争议、边界复核、发布记录由 human actor 触发 | Proposal Gate + state machine | 9 个高风险能力、状态切片与展示摘要绑定 | prepare → CONFIRM_REQUIRED → execute | actor、过期、伪造摘要、Workspace 混用与状态漂移测试 | locally_verified |
| COL-008 | 边界改变不毁历史 | 只暂停未来交接并进入 review_required，过去谱系保留 | Boundary event bundle | state machine + Controller bundle | boundary_changed → pause → review → resolve | 三事件原子批次、pause/resume 与浏览器流 | locally_verified |
| COL-009 | 不伪造法律归属 | 只声明 observed contribution lineage，法律认证恒 false | claim boundary literals | schemas + API + Web | all projections and presentations | literal escalation negative tests + 页面检查 | locally_verified |
| COL-010 | 核对 Mind 自述 | 新 Alias 零旧内容注入；分类 match/partial/conflict/unknown | recall reconciler | deterministic classifier + non-authoritative event | 人工粘贴观察 → exact confirm → append | 四分类、预期集合与浏览器流 | locally_verified_operator_attested |
| COL-011 | 评审可理解 | Colophon Page 展示角色、时间线、哈希、派生、人类选择、边界和争议 | editorial Web surface | `apps/web/index.html` | same-origin GET/POST | 桌面完整流、390×844 响应式、a11y、控制台 0 错误 | browser_verified_local |
| COL-012 | 不产生未授权外部效果 | 本轮无付费、无发送、无发布、无 Circle/Equip | local-only API boundary | Colophon 路径不含 live transport | localhost only | API 响应计数、浏览器流、root smoke | locally_verified_zero_external_effects |

## Colophon Seal 本地实验实现追溯（2026-08-10）

以下 `locally_verified_experimental` 只表示同仓库实现、隔离测试和本机回环运行路径成立。
它不表示现实交易对手身份、外部透明度、互操作合规、独立实现、独立审查或生产批准。

| requirement_id | user_goal | requirement | architecture | implementation | runtime_path | validation | status |
|---|---|---|---|---|---|---|---|
| SEAL-001 | 替换信任核心而不拆成第二产品 | 交易对手共同确认、独立透明度锚、Claim-scoped Disclosure；保留 Airlock | ADR-009 + ADR-010 | `packages/colophon-seal` + 现有 Airlock；外部主体/锚未接入 | Core → CLI/API → Gate import | 正负签名/Bundle/Gate/边界测试 | locally_verified_experimental_external_missing |
| SEAL-002 | 只证明 Controller 真正看到的事实 | Provider 归因与现实作者身份分开 | Observation Boundary | Claim Compiler + mandatory Non-claims + subject/audience/purpose binding | compile → bundle → verify report | 跨 Workspace/Project/Subject、生成时间与 Non-claims 负向量 | locally_verified_experimental |
| SEAL-003 | 真正相关的人签真正相关的声明 | 角色感知 A0—A4；Credential/Account/Legal identity 分栏 | Countersignature Envelope | Ed25519 experimental profile + external Trust Store + role/principal/time/status policy | evidence signatures → deterministic assurance result | 缺角色、错主体、非 canonical SPKI、撤销/compromise/倒签向量 | locally_verified_experimental_no_real_counterparty |
| SEAL-004 | 让分裂视图可检测、可归责 | Per-work Tree、Checkpoint、前驱、冲突槽、外部 Receipt/Witness | Transparency Layer | RFC 9162 风格 Merkle、签名 checkpoint/receipt 与 successor proof；无外部服务 | proof/checkpoint/receipt → verifier checks | inclusion/index range/consistency、time regression、split-genesis Non-claim；裸 proof 的声明 size binding 明示 `NOT_PROVEN` | locally_verified_primitives_external_monitor_missing |
| SEAL-005 | 旧证明不永久冒充当前事实 | corrected/superseded/disputed/withdrawn/rights/key/boundary 状态流 | Supersession Stream | 签名 status snapshot、predecessor、freshness 和 compromised/revoked-at-verification 拒绝 | status evidence → `PASS/STALE/PARTIAL/FAIL` | stale、future、status predecessor、claim validity、credential status 向量 | locally_verified_experimental_completeness_not_proven |
| SEAL-006 | 最少披露且不隐藏反面证据 | Claim Compiler、Audience Binding、Leakage Report、Non-claims | Proof Airlock | salted commitments、精确 audience/purpose/nonce、disclosure/leakage counts 与 mandatory Non-claims | compile → exact canonical bundle → report | commitment/cross-scope/计数/已知秘密字段/非 canonical JSON 负向量 | locally_verified_experimental_not_general_dlp |
| SEAL-007 | Bundle 不给自己判定可信 | 纯数据 Seal + 独立固定版本 Verifier；HTML 只展示 | Verifier Trust Boundary | 纯 JSON Bundle + 无网络/无私钥 CLI + read-only API/Web verify；CLI 复用同一核心 | separate bundle/trust files → CLI or API → report → optional human-confirmed import | O_NOFOLLOW、file identity race、大小/UTF-8/canonical、exit 0/1/2、0-write verify | process_separated_not_independent_implementation |
| SEAL-008 | 禁止模型自批安全 | 具名专家审查精确规范、实现和向量 | Independent Review Gate | 冻结 v0.1 + v0.2 supplement + ADR-010/011 + digest-pinned review packets | production adoption blocked | self-review 明示、review none、production literal false、根级门禁 | blocked_on_named_crypto_and_implementation_review |
| SEAL-009 | 不把不同风险混成一个绿灯 | A、N、D、T 与 review 正交，报告每轴和三个外部门 blocker | Assurance Program v0.2 | `assurance.ts` + report v2 + API/CLI/Web presentation | verify → transcript → external gate evaluation | 轴推导、门组合、tamper digest 与 UI/API 回归 | locally_verified_D2_T0_review_none |
| SEAL-010 | 外部锚不能是自签 bare root | Bundle 外 policy digest、k-of-n、完整 protected anchor payload、control-boundary 去重 | Non-equivocation Receipt v1 | `non-equivocation.ts` + schemas + optional CLI/API input | validate bundle/operator/proof → sign receipt → verify N0—N3 | N2/N3、public anchor、自边界、policy rewrite、expiry、tamper | locally_verified_algorithm_no_live_witness |
| SEAL-011 | 缺陷门可审计且不可操纵百分比 | 版本化 provenance、24 vectors、19-rule Reject Coverage Matrix | Conformance Corpus v0.2 | `conformance/*.json` + `conformance.ts` | schema → exact rule closure → execute every vector → corpus digest | manifest/matrix/digest/real test reference 回归 | locally_verified_D2_not_independent |
| SEAL-012 | 生产与参考实现交叉找错 | Canonical/Commitment/Merkle/Inclusion/Checkpoint/Supersession Oracle 与 P1—P8 | Naive Oracle Family | `oracles.ts` + incremental Merkle + property/fuzz suites | generated inputs → production/reference differential checks | 66 package tests中含 P1—P8、512 structure mutations、1,000 canonical round trips | locally_verified_same_repo_oracles |
| SEAL-013 | 不让 Checkpoint 或裁决静默变绿 | lifecycle guard、报告 transcript、disagreement quarantine、禁止 override/majority/prefer official | Lifecycle + Decision Integrity | `assurance.ts` + `verifier.ts` + `record.ts` | construct→verify→anchor→usable；reports→compare→quarantine | 越级、重复 verifier、分歧、report/context tamper 回归 | locally_verified_external_second_verifier_absent |
| SEAL-014 | 保留旧 Bundle 的历史解释 | v0.1 字节冻结；v0.2 supplement/profile history/clarification/errata；旧报告不回填 | Versioned Interpretation | versioned docs + v1 Bundle/v2 report/v2 stored protocol | old bundle preserved → current reverify creates new v2 evidence | root SHA pin + profile/history/errata policy tests | locally_verified_no_external_publication |

## 验收演示

唯一核心证明：两个持久化 Minds 可以共同完成一项创作；Continuum 能在不暴露无关
私人上下文的情况下，独立记录每个 Mind 的实际贡献，并在之后验证它对自己贡献的
记忆是否与历史相符。

本地无付费演示必须把 Mind 输出标为 `operator_attested`；只有由现有第一方 Adapter
产生且有 interactionId + reply fingerprint 的结果才可标为 `controller_observed`。

ADR-008 的现有 Gate、`approved` Event 与 Journal Anchor 不能追溯性映射成 SEAL-003
或 SEAL-004 的独立证据；未来迁移只能追加当前时间的新 Attestation/Receipt，不能
回填历史签名。

## 当前证据边界

- 本地实现覆盖 contracts、确定性 Colophon/Seal 内核、源码 Schema v12 权威日志/投影/
  Seal 验证记录、Gate、API、Creator Web surface 和 verifier CLI；真实 live 库保持 v10，
  未在本轮打开或迁移。实际计数以 `docs/STATUS.md` 和 `docs/TEST_REPORT.md` 的本轮收尾段
  为准。
- 浏览器验证使用隔离的内存/临时数据库，走真实本地 API，不使用假成功响应；测试进程
  结束后没有留下测试项目到 live 数据库。
- 本轮没有向 Minds 发送 Capsule、没有消费 Cognition、没有自动发布或 Equip；因此所有
  Mind 贡献/回忆证据均只能是 `operator_attested`。
- `independent_review: not_performed`；当前证据不是安全认证、Provider 内部审计或生产
  部署证明。
