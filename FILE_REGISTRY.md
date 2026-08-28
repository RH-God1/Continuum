# Continuum File Registry

> current_task: RC1-R2.1-W0-20260826
> generated: false
> current_pre_mutation_backup: CONTINUUM-SCORE90-REPAIR-BASELINE-20260816-125535-2849bfd1
> severance_note: ADR-004（2026-08-06）全面切断——原以前身命名的内核包更名为 `packages/memory-kernel`；全部来源证据与对照验证器已整束外移出仓库（archive_id `SEV-BUNDLE-20260806`，绝对路径与校验见 `ARCHIVE_MANIFEST.md`），仓库工作树不再含任何前身名称文件，不参与任何验证或运行时。

`backup_reference` 指向首次核心修改前逐文件验证的外部基线。该恢复点位于
`/Users/r/Backups/Continuum`；生成目录和依赖不在备份范围内，可由锁文件重建。

本文件是人类可读的职责总览；每一个 Git 已跟踪路径和未被忽略的正式
工作树路径同时在 `docs/project-map/file-registry.json` 中精确登记。该投影由
`scripts/generate-file-registry.ts` 生成，根门禁使用 `--check` 逐字节复验；
因此本表保留细粒度历史与用途，机器投影负责防止新文件漏登。

| path | type | purpose | created_or_modified_by_task | dependencies | called_by | generated | editable | status | backup_reference |
|---|---|---|---|---|---|---|---|---|---|
| `.gitignore` | config | 排除临时、依赖、构建和秘密文件 | CONTINUUM-FOUNDATION-20260805 | Git | Git/tools | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `AGENTS.md` | policy | Continuum 项目权威补充规则 | CONTINUUM-FOUNDATION-20260805 | global AGENTS | all work | no | owner-approved changes only | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `CLAUDE.md` | guide | 开发读取入口 | CONTINUUM-FOUNDATION-20260805 | AGENTS.md | agents | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `README.md` | guide | 产品边界与当前状态 | CONTINUUM-STEP-7-5-AND-8-20260806 | docs | users/developers | no | yes | step_7_capture_verified | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `PROJECT_STRUCTURE.md` | map | 目录与组件状态地图 | CONTINUUM-STEP-7-5-AND-8-20260806 | repository | all work | no | yes | step_7_capture_verified | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `FILE_REGISTRY.md` | registry | 非生成文件登记 | CONTINUUM-CORE-BUILD-20260805 | repository | task reports | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `BACKUP_POLICY.md` | policy | 外部恢复与风险门禁 | CONTINUUM-STEP-7-5-AND-8-20260806 | global AGENTS | high-risk work | no | owner-approved changes only | external_baseline_verified | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `BACKUP_MANIFEST.md` | registry | 准确备份索引 | CONTINUUM-STEP-7-5-AND-8-20260806 | BACKUP_POLICY.md | restore work | no | yes | one_verified_one_failed_candidate | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `package.json` | config | 根命令与运行版本 | CONTINUUM-PRINCIPAL-SYSTEM-20260806 | Node/pnpm | pnpm | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `pnpm-lock.yaml` | lockfile | 固定 Zod 与 Workspace 解析（零厂商 SDK，ADR-003） | CONTINUUM-STEP-7-5-AND-8-20260806 | pnpm 11.9.0 | pnpm | yes | no, use pnpm | active | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `pnpm-workspace.yaml` | config | Workspace 范围 | CONTINUUM-FOUNDATION-20260805 | pnpm | pnpm | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `tsconfig.base.json` | config | 后续 TS 严格选项 | CONTINUUM-FOUNDATION-20260805 | TypeScript future | packages future | no | yes | foundational | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `apps/README.md` | index | 应用目录边界 | CONTINUUM-FOUNDATION-20260805 | PROJECT_STRUCTURE | developers | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `apps/web/README.md` | index | Web 计划职责 | CONTINUUM-FOUNDATION-20260805 | contracts future | web future | no | yes | not_implemented | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `apps/api/README.md` | index | API 计划职责 | CONTINUUM-FOUNDATION-20260805 | controller future | api future | no | yes | not_implemented | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `apps/worker/README.md` | index | Worker 计划职责 | CONTINUUM-FOUNDATION-20260805 | controller future | worker future | no | yes | not_implemented | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/README.md` | index | 包目录边界 | CONTINUUM-FOUNDATION-20260805 | PROJECT_STRUCTURE | developers | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/contracts/README.md` | index | 合同包职责、边界和验证范围 | CONTINUUM-CORE-BUILD-20260805 | verified kernel | all runtime packages | no | yes | unit_verified | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/memory-kernel/README.md` | index | 第一方内核边界与当前能力 | CONTINUUM-CORE-BUILD-20260805 | extraction audit | domain future | no | yes | event_core_unit_verified_no_persistence | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/continuum-memory-domain/README.md` | index | 证据、状态、冲突和 Recall 领域职责 | CONTINUUM-CORE-BUILD-20260805 | kernel/contracts | controller/storage future | no | yes | unit_verified_no_persistence | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/minds-adapter/README.md` | index | Minds 服务端边界 | CONTINUUM-OPERATIONAL-20260806 | first-party HTTP transport + local port | controller | no | yes | live_contract_verified_once | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/controller/README.md` | index | 模型外工作流职责 | CONTINUUM-CORE-BUILD-20260805 | contracts/domain/storage/minds | apps future | no | yes | step_7_capture_verified | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/storage-sqlite/README.md` | index | 事件存储职责 | CONTINUUM-CORE-BUILD-20260805 | kernel/contracts/domain | controller | no | yes | persistence_audit_replay_verified | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/reconciliation/README.md` | index | 原生记忆对账职责 | CONTINUUM-FOUNDATION-20260805 | minds/domain future | controller future | no | yes | not_implemented | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/demo-data/README.md` | index | 合成演示数据职责 | CONTINUUM-FOUNDATION-20260805 | contracts future | tests/demo future | no | yes | not_implemented | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `docs/README.md` | index | 文档目录入口 | CONTINUUM-FOUNDATION-20260805 | docs | readers | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `docs/adr/ADR-002-principal-system.md` | doc | 主体系统方向：对称合同/不对称策略、污点、CAS、生成式清单、置换测试与注意力预算命名 | CONTINUUM-PRINCIPAL-SYSTEM-20260806 | — | 全项目 | no | yes | authoritative | git 814039f 起点；外部基线 3a50bd5f |
| `docs/adr/ADR-003-licensing-first-party-transport.md` | doc | 许可门禁关闭：前身所有者授权记录 + 厂商 SDK 移除、第一方传输决定与实现纪律 | CONTINUUM-OPERATIONAL-20260806 | — | 全项目 | no | yes | authoritative | git aeea3d1 起点；外部基线 585947d7 |
| `docs/CAPABILITIES.md` | generated doc | 能力注册表投影（勿手改；pnpm docs:capabilities 再生成） | CONTINUUM-PRINCIPAL-SYSTEM-20260806 | capabilities.ts | 读者 | yes | no | generated | git 814039f 起点；外部基线 3a50bd5f |
| `docs/STATUS.md` | generated doc | 真实 pnpm check 运行投影（勿手改；pnpm status:generate 再生成） | CONTINUUM-PRINCIPAL-SYSTEM-20260806 | check 输出 | 读者 | yes | no | generated | git 814039f 起点；外部基线 3a50bd5f |
| `docs/ARCHITECTURE.md` | architecture | 目标组件、当前状态与信任边界 | CONTINUUM-STEP-7-5-AND-8-20260806 | frozen plan + implementation | implementation | no | yes | step_7_reflected | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `docs/INVARIANTS.md` | policy | 可测试不变量 | CONTINUUM-STEP-7-5-AND-8-20260806 | frozen plan | implementation/tests | no | owner-approved changes only | active_with_digest_and_idempotency_rules | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `docs/MEMORY_MODEL.md` | design | v1 记忆对象、状态路径、权威与来源规则 | CONTINUUM-STEP-7-5-AND-8-20260806 | contracts/domain | storage/controller future | no | yes | unit_verified_model | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `docs/CLAIMS.md` | evidence | 当前可证声明 | CONTINUUM-STEP-7-5-AND-8-20260806 | tests/runtime | reports | no | evidence-controlled | step_7_local_evidence | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `docs/CAPABILITY_GAP_MAP.md` | doc | Mind 自述七项能力缺口到 Continuum 机制与实施步骤的权威映射 | CONTINUUM-STEP-7-5-AND-8-20260806 | none | roadmap decisions | no | yes | authoritative_design_map | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `docs/LIMITATIONS.md` | evidence | 缺口与残余风险 | CONTINUUM-STEP-7-5-AND-8-20260806 | current state | reports | no | yes | active | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `docs/TEST_REPORT.md` | evidence | 当前验证命令与结果 | CONTINUUM-STEP-7-5-AND-8-20260806 | tests | reports | no | evidence-controlled | 108_tests_passed | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `docs/DEMO.md` | guide | 演示入口与状态 | CONTINUUM-FOUNDATION-20260805 | product future | users future | no | yes | not_available | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `scripts/README.md` | index | 脚本目录入口 | CONTINUUM-FOUNDATION-20260805 | scripts | developers | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `scripts/check.ts` | executable | 六个实现包的根检查编排 | CONTINUUM-CORE-BUILD-20260805 | Node/pnpm | pnpm check | no | yes | 6_packages_wired | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `scripts/verify-project-structure.ts` | executable | 107 个必需正式路径验证 | CONTINUUM-PRINCIPAL-SYSTEM-20260806 | Node | check.ts | no | yes | verified | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `scripts/verify-repository-boundary.ts` | executable | 独立仓库边界验证 | CONTINUUM-FOUNDATION-20260805 | boundary lib | check.ts | no | yes | written | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `scripts/lib/repository-boundary.ts` | source | 可测试边界审计核心 | CONTINUUM-FOUNDATION-20260805 | Node/Git | verifier/tests | no | yes | written | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `tests/README.md` | index | 测试目录入口 | CONTINUUM-FOUNDATION-20260805 | tests | developers | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `tests/repository-boundary.test.ts` | test | 边界正反向测试 | CONTINUUM-FOUNDATION-20260805 | boundary lib | node test | no | yes | written | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/memory-kernel/package.json` | config | 第一方内核包入口与 test/typecheck/build 命令 | CONTINUUM-KERNEL-HISTORY-20260805 | root toolchain | pnpm | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/memory-kernel/tsconfig.json` | config | 抽取包严格类型检查与 Vendor 测试别名 | CONTINUUM-CORE-BUILD-20260805 | root tsconfig | tsc | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/memory-kernel/tsconfig.build.json` | config | 内核包 ESM/声明构建 | CONTINUUM-KERNEL-HISTORY-20260805 | package tsconfig | tsc | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/memory-kernel/vitest.config.ts` | config | 运行 Vendor 原测试与 Continuum 合同测试，并解析只读 Vendor 别名 | CONTINUUM-CORE-BUILD-20260805 | Vitest | package test | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/memory-kernel/src/index.ts` | source | Continuum-facing 摘要与事件核心公共入口 | CONTINUUM-CORE-BUILD-20260805 | Vendor crypto + adapter/event core | future domain | no | yes | unit_verified | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/memory-kernel/test/sha256.test.ts` | test | 便携 SHA-256 差分、Unicode、块边界与发布向量测试 | CONTINUUM-KERNEL-HISTORY-HARDENING-20260805 | Node crypto + Continuum export seam | Vitest | no | yes | 3_tests_passed_main_and_clean | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/memory-kernel/src/sha256.ts` | source | 第一方便携 SHA-256（无 Node/WebCrypto 依赖） | CONTINUUM-SEVERANCE-20260806 | TextEncoder/TypedArray | digest.ts | no | yes with tests | unit_verified | git f6acb73 起点 |
| `scripts/live-minds.ts` | script | 唯一真实 Minds 入口：doctor（只读断言）、capture-once/recall-once（双重同意+预检+每日上限+固定字段渲染）；不入 pnpm check，从未执行 | CONTINUUM-PRINCIPAL-SYSTEM-20260806 | 六个 dist 包 | 操作者手动 | no | yes | written_never_executed_live | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `scripts/generate-capability-docs.ts` | script | 从能力注册表生成 docs/CAPABILITIES.md（生成式清单投影） | CONTINUUM-PRINCIPAL-SYSTEM-20260806 | controller dist | pnpm docs:capabilities | no | yes | operable | git 814039f 起点；外部基线 3a50bd5f |
| `scripts/generate-status.ts` | script | 运行真实 pnpm check 并把结果投影为 docs/STATUS.md | CONTINUUM-PRINCIPAL-SYSTEM-20260806 | pnpm, git | pnpm status:generate | no | yes | operable | git 814039f 起点；外部基线 3a50bd5f |
| `packages/memory-kernel/src/digest.ts` | source | Continuum 严格 JSON与代码单元 Canonical JSON Adapter | CONTINUUM-CORE-BUILD-20260805 | unchanged Vendor crypto + audited 前身digest semantics | event journal/domain future | no | yes with contract tests | 7_contract_tests_passed | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/memory-kernel/src/event-journal.ts` | source | 无 前身领域耦合的 Append、幂等、哈希链、Restore 与 Replay 内核 | CONTINUUM-CORE-BUILD-20260805 | digest adapter | storage/domain future | no | yes with invariant tests | 9_tests_passed_no_persistence | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/memory-kernel/test/digest-contract.test.ts` | test | Vendor 严格 JSON语义、敌意对象、Unicode 键序和 Node 摘要差分 | CONTINUUM-CORE-BUILD-20260805 | Vendor digest + Continuum adapter | Vitest | no | yes | 7_tests_passed | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/memory-kernel/test/event-journal.test.ts` | test | Append、双 ID、链、Restore、Replay、非确定性和篡改负向测试 | CONTINUUM-CORE-BUILD-20260805 | event journal | Vitest | no | yes | 9_tests_passed | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/contracts/package.json` | config | Contracts 入口、Zod 4.4.3 与验证命令 | CONTINUUM-CORE-BUILD-20260805 | pnpm | package consumers | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/contracts/tsconfig.json` | config | Contracts 严格类型检查 | CONTINUUM-CORE-BUILD-20260805 | root TypeScript | tsc | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/contracts/tsconfig.build.json` | config | Contracts ESM 声明构建 | CONTINUUM-CORE-BUILD-20260805 | package tsconfig | tsc | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/contracts/vitest.config.ts` | config | Contracts 测试入口 | CONTINUUM-CORE-BUILD-20260805 | Vitest | package test | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/contracts/src/primitives.ts` | source | ID、时间、Hash、Scope 与文本基础 Schema | CONTINUUM-PRINCIPAL-SYSTEM-20260806 | Zod | all contracts | no | yes with tests | unit_verified | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/contracts/src/source.ts` | source | SourceEvent v1 Schema | CONTINUUM-PRINCIPAL-SYSTEM-20260806 | primitives | domain/controller future | no | yes with tests | unit_verified | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/contracts/src/memory.ts` | source | Proposal、Record、Evidence、Transition、Conflict Schema | CONTINUUM-PRINCIPAL-SYSTEM-20260806 | primitives/Zod | domain/storage future | no | yes with tests | unit_verified | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `packages/contracts/src/grounding.ts` | source | Grounded Context、Answer 与 Receipt Schema | CONTINUUM-STEP-9-GROUNDED-RECALL-20260806 | primitives/memory | controller/Minds future | no | yes with tests | unit_verified | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/contracts/src/principal.ts` | source | 泛主体绑定：kind ∈ human/mind/worker/service 与身份/角色交叉约束（ADR-002） | CONTINUUM-PRINCIPAL-SYSTEM-20260806 | zod | proposal, controller | no | yes with tests | unit_verified | git 814039f 起点；外部基线 3a50bd5f |
| `packages/contracts/src/proposal.ts` | source | 泛主体 Proposal 信封、轴推导 PolicyDecision（义务+过期）、ExecutionReceipt（执行时游标+渲染上下文哈希） | CONTINUUM-PRINCIPAL-SYSTEM-20260806 | zod, principal | controller, 未来 API/Web | no | yes with tests | unit_verified | git 814039f 起点；外部基线 3a50bd5f |
| `packages/contracts/src/continuity.ts` | source | Simulation、Commitment、Follow-up 与 Reconciliation Schema | CONTINUUM-CORE-BUILD-20260805 | primitives | controller/worker future | no | yes with tests | unit_verified | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/contracts/src/index.ts` | source | Contracts 公共出口 | CONTINUUM-PRINCIPAL-SYSTEM-20260806 | contract modules | consumers | no | yes | unit_verified | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/contracts/test/schema-boundaries.test.ts` | test | 正常、缺失、枚举、ID、越权、超长、Null 与跨字段负向测试 | CONTINUUM-PRINCIPAL-SYSTEM-20260806 | all contracts | Vitest | no | yes | 16_tests_passed | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `packages/continuum-memory-domain/package.json` | config | Memory Domain 入口、Workspace 依赖与验证命令 | CONTINUUM-CORE-BUILD-20260805 | contracts/kernel | pnpm | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/continuum-memory-domain/tsconfig.json` | config | Domain 严格类型检查 | CONTINUUM-CORE-BUILD-20260805 | root TypeScript | tsc | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/continuum-memory-domain/tsconfig.build.json` | config | Domain ESM 声明构建 | CONTINUUM-CORE-BUILD-20260805 | package tsconfig | tsc | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/continuum-memory-domain/vitest.config.ts` | config | Domain 测试源码别名与入口 | CONTINUUM-CORE-BUILD-20260805 | Vitest/workspaces | package test | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/continuum-memory-domain/src/evidence.ts` | source | Source Hash 与精确 Quote/Offset/Workspace 绑定 | CONTINUUM-CORE-BUILD-20260805 | contracts/kernel SHA | state machine/controller future | no | yes with tests | unit_verified | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/continuum-memory-domain/src/state-machine.ts` | source | 证据专用入口、Actor、CAS 和状态转换守卫 | CONTINUUM-STEP-7-5-AND-8-20260806 | evidence/contracts/kernel | storage/controller future | no | yes with tests | unit_verified | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `packages/continuum-memory-domain/src/conflicts.ts` | source | 层级 Scope 重叠与保守冲突候选 | CONTINUUM-CORE-BUILD-20260805 | contracts | controller future | no | yes with tests | unit_verified | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/continuum-memory-domain/src/grounded.ts` | source | Grounded Recall 领域规则：确定性 contextNonce、规范本地弃答、单点诚实评估、非内容冲突摘要、scope 深度+字节预算入选 | CONTINUUM-STEP-9-GROUNDED-RECALL-20260806 | contracts, memory-kernel | minds-adapter, storage-sqlite, controller | no | yes with tests | unit_verified | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `packages/continuum-memory-domain/src/taint.ts` | source | sourceType→provenance 确定性映射与最大严重度污点合并（fail-closed） | CONTINUUM-PRINCIPAL-SYSTEM-20260806 | contracts | controller gate | no | yes with tests | unit_verified | git 814039f 起点；外部基线 3a50bd5f |
| `packages/continuum-memory-domain/src/proposal-validation.ts` | source | Capture 提案对 Source 的深度验证（Quote/Offset/候选去重/Simulation 禁入），供 Adapter 输出关口与 Controller 复验共用 | CONTINUUM-STEP-7-5-AND-8-20260806 | contracts, memory-kernel | minds-adapter, controller | no | yes with tests | unit_verified | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `packages/continuum-memory-domain/src/recall.ts` | source | Recall Eligibility 与排除原因 | CONTINUUM-STEP-9-GROUNDED-RECALL-20260806 | contracts/conflicts | controller future | no | yes with tests | unit_verified | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/continuum-memory-domain/src/index.ts` | source | Memory Domain 公共出口 | CONTINUUM-PRINCIPAL-SYSTEM-20260806 | domain modules | consumers | no | yes | unit_verified | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `packages/continuum-memory-domain/test/domain-invariants.test.ts` | test | 来源、证据、审批、CAS、Simulation、冲突和 Recall Firewall | CONTINUUM-STEP-9-GROUNDED-RECALL-20260806 | domain/contracts/kernel | Vitest | no | yes | 11_tests_passed | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `docs/MINDS_PROTOCOL.md` | protocol | 官方资料基线、Alias、调用顺序、安全与限制 | CONTINUUM-STEP-7-5-AND-8-20260806 | official Minds docs + implementation | adapter/controller/reviewers | no | yes | local_contract_verified_no_live | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `packages/storage-sqlite/package.json` | config | SQLite 包入口和验证命令 | CONTINUUM-CORE-BUILD-20260805 | workspace dependencies | pnpm | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/storage-sqlite/tsconfig.json` | config | SQLite 严格类型检查 | CONTINUUM-CORE-BUILD-20260805 | root TypeScript | tsc | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/storage-sqlite/tsconfig.build.json` | config | SQLite ESM 声明构建 | CONTINUUM-CORE-BUILD-20260805 | package tsconfig | tsc | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/storage-sqlite/vitest.config.ts` | config | SQLite 测试别名和入口 | CONTINUUM-CORE-BUILD-20260805 | Vitest/workspaces | package test | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/storage-sqlite/src/schema.ts` | source | 事件权威、投影、Minds 审计和 Extraction Cache DDL | CONTINUUM-STEP-9-GROUNDED-RECALL-20260806 | node:sqlite | Store initialization | no | yes with migration review | 17_tests_passed | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `packages/storage-sqlite/src/domain-event.ts` | source | 领域事件 Payload Schema 与 Workspace 解析 | CONTINUUM-STEP-7-5-AND-8-20260806 | contracts/domain | SQLite store | no | yes with tests | unit_verified | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `packages/storage-sqlite/src/store.ts` | source | Append-only SQLite、批量事务、Replay、Integrity 与查询 | CONTINUUM-STEP-9-GROUNDED-RECALL-20260806 | schema/kernel/domain | controller | no | yes with tests | 17_tests_passed | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `packages/storage-sqlite/src/index.ts` | source | SQLite 包公共出口 | CONTINUUM-CORE-BUILD-20260805 | storage modules | consumers | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/storage-sqlite/test/sqlite-store.test.ts` | test | 持久、重放、并发、篡改、批量、审计与缓存测试 | CONTINUUM-STEP-9-GROUNDED-RECALL-20260806 | SQLite store | Vitest | no | yes | 17_tests_passed | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `packages/minds-adapter/package.json` | config | Adapter 入口；零第三方运行时依赖（仅 zod + workspace，ADR-003） | CONTINUUM-OPERATIONAL-20260806 | workspaces/zod | pnpm | no | yes | active | git aeea3d1 起点；外部基线 585947d7 |
| `packages/minds-adapter/tsconfig.json` | config | Adapter 严格类型检查 | CONTINUUM-CORE-BUILD-20260805 | root TypeScript | tsc | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/minds-adapter/tsconfig.build.json` | config | Adapter ESM 声明构建 | CONTINUUM-CORE-BUILD-20260805 | package tsconfig | tsc | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/minds-adapter/vitest.config.ts` | config | Adapter 本地 Port 合同测试入口 | CONTINUUM-CORE-BUILD-20260805 | Vitest/workspaces | package test | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/minds-adapter/src/port.ts` | source | 与官方 SDK 隔离的 Minds Client Port | CONTINUUM-CORE-BUILD-20260805 | TypeScript contracts | adapter/tests | no | yes with tests | local_contract_verified | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/minds-adapter/src/http-client.ts` | source | 第一方 Minds HTTP 传输（ADR-003）：认证、重试、SSE 等待、History 回退、`/credits` 漂移类型化失败 | CONTINUUM-OPERATIONAL-20260806 | port（fetch 全局） | adapter, scripts/live-minds.ts | no | yes with tests | contract_tested_offline | git aeea3d1 起点；外部基线 585947d7 |
| `packages/minds-adapter/src/official-client.ts`（已删除） | source | 原官方 SDK 包装；被 http-client.ts 取代 | CONTINUUM-OPERATIONAL-20260806 | —（曾依赖 SDK 0.1.3） | — | no | no | removed_superseded（恢复：`git show aeea3d1:packages/minds-adapter/src/official-client.ts`） | git aeea3d1；外部基线 585947d7 |
| `packages/minds-adapter/src/types.ts` | source | Minds 任务、授权、输出、审计与回执合同 | CONTINUUM-STEP-9-GROUNDED-RECALL-20260806 | contracts/Zod | adapter/controller | no | yes with tests | unit_verified | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `packages/minds-adapter/src/json.ts` | source | 单一 JSON／JSON Fence 回复提取 | CONTINUUM-LIVE-CONNECT-20260806 | strict JSON | adapter | no | yes with tests | unit_verified | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/minds-adapter/src/control.ts` | source | Kill Switch 与本地调用窗口 | CONTINUUM-CORE-BUILD-20260805 | clock | adapter | no | yes with tests | unit_verified | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/minds-adapter/src/audit.ts` | source | Minds Audit Sink 接口与内存测试实现 | CONTINUUM-STEP-7-5-AND-8-20260806 | Minds types | adapter/controller | no | yes with tests | unit_verified | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `packages/minds-adapter/src/adapter.ts` | source | Alias、授权、预算、发送、恢复、验证与去重编排 | CONTINUUM-LIVE-CONNECT-20260806 | port/control/audit/contracts | controller | no | yes with tests | 15_local_tests_passed | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `packages/minds-adapter/src/index.ts` | source | Minds Adapter 公共出口 | CONTINUUM-CORE-BUILD-20260805 | adapter modules | consumers | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/minds-adapter/test/minds-adapter.test.ts` | test | Alias、授权、恢复、错误、JSON/ID 与重复回复合同测试 | CONTINUUM-OPERATIONAL-20260806 | local Port double | Vitest | no | yes | contract_tests_passed_no_live | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/minds-adapter/test/http-client.test.ts` | test | 第一方传输合同测试：认证头、错误映射、409/502 重试、`/credits` 漂移≠真零、会话回退、清洗、SSE 帧/跨块/回复判定、轮询回退与超时后至少一次检查 | CONTINUUM-OPERATIONAL-20260806 | ScriptedFetch double | Vitest | no | yes | contract_tests_passed_no_live | git aeea3d1 起点；外部基线 585947d7 |
| `packages/controller/package.json` | config | Step 7 Controller 入口与依赖 | CONTINUUM-CORE-BUILD-20260805 | five runtime packages | pnpm | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/controller/tsconfig.json` | config | Controller 严格类型检查 | CONTINUUM-CORE-BUILD-20260805 | root TypeScript | tsc | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/controller/tsconfig.build.json` | config | Controller ESM 声明构建 | CONTINUUM-CORE-BUILD-20260805 | package tsconfig | tsc | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/controller/vitest.config.ts` | config | Controller 跨包源码测试别名 | CONTINUUM-CORE-BUILD-20260805 | Vitest/workspaces | package test | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/controller/src/grounded-recall.ts` | source | Step 9 Grounded Recall Controller：请求幂等、完整性门、快照装配、防火墙、入选、Provider 复验、原子回执提交、重放与过期注记 | CONTINUUM-STEP-9-GROUNDED-RECALL-20260806 | contracts, memory-kernel, memory-domain, minds-adapter, storage-sqlite | future API/Worker, tests | no | yes with tests | unit_verified | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `packages/controller/src/live-gates.ts` | source | 真实调用门禁：环境失败关闭解析、悬挂 STARTED 预检、持久化每日上限、出站清单构建；离线可测 | CONTINUUM-STEP-9-GROUNDED-RECALL-20260806 | contracts, memory-kernel, storage-sqlite | scripts/live-minds.ts, tests | no | yes with tests | unit_verified | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `packages/controller/src/minds-grounded.ts` | source | GroundedAnswerProvider 的 Minds Adapter 桥（出站批准注入） | CONTINUUM-STEP-9-GROUNDED-RECALL-20260806 | contracts, minds-adapter | scripts/live-minds.ts, future API | no | yes with tests | unit_verified | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `packages/controller/src/ids.ts` | source | Namespace-separated deterministic UUIDv4-shaped IDs | CONTINUUM-PRINCIPAL-SYSTEM-20260806 | canonical digest | capture controller | no | yes with tests | unit_verified | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `packages/controller/src/types.ts` | source | Capture、Extraction、Review 输入输出边界 | CONTINUUM-STEP-7-5-AND-8-20260806 | contracts/Minds receipt | controller/API future | no | yes with tests | unit_verified | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `packages/controller/src/minds-capture.ts` | source | MindsAdapter 到 Capture Extractor 的组合桥 | CONTINUUM-STEP-7-5-AND-8-20260806 | Minds interface | API composition future | no | yes with live gate | local_contract_only | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `packages/controller/src/sqlite-minds-audit.ts` | source | 持久 Minds 审计与完成回复去重桥 | CONTINUUM-STEP-7-5-AND-8-20260806 | adapter/storage | adapter composition | no | yes with tests | unit_verified | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `packages/controller/src/capabilities.ts` | source | 生成式能力注册表：轴、主体、污点封顶、义务、dispatch 状态；驱动策略/文档/属性测试 | CONTINUUM-PRINCIPAL-SYSTEM-20260806 | contracts | policy, gate, docs 生成器 | no | yes with tests | unit_verified | git 814039f 起点；外部基线 3a50bd5f |
| `packages/controller/src/policy.ts` | source | 确定性策略引擎：主体画像×能力轴×污点→verdict+理由+义务+过期 | CONTINUUM-PRINCIPAL-SYSTEM-20260806 | contracts, capabilities | gate | no | yes with tests | unit_verified | git 814039f 起点；外部基线 3a50bd5f |
| `packages/controller/src/proposal-gate.ts` | source | 首道主体 gate：compile/decide/execute，决策重推导、过期、确认义务、CAS 切片新鲜度、回执 | CONTINUUM-PRINCIPAL-SYSTEM-20260806 | contracts, storage, capture-controller, policy | live CLI, 未来 API/Web | no | yes with tests | unit_verified | git 814039f 起点；外部基线 3a50bd5f |
| `packages/controller/src/capture-controller.ts` | source | Source 到 Evidence/Pending/Human Decision 的模型外编排 | CONTINUUM-STEP-7-5-AND-8-20260806 | contracts/domain/storage/extractor | API future | no | yes with tests | step_7_verified | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `packages/controller/src/index.ts` | source | Controller 公共出口 | CONTINUUM-PRINCIPAL-SYSTEM-20260806 | controller modules | consumers | no | yes | active | CONTINUUM-BASELINE-20260805-220156-8f2cdfa3 |
| `packages/controller/test/grounded-recall.test.ts` | test | Step 9 集成测试：诚实/幂等/弃答/重放/过期注记/预算失败关闭/重启配对/完整性拒绝 + 真实调用门禁 | CONTINUUM-STEP-9-GROUNDED-RECALL-20260806 | controller, storage-sqlite, contracts, memory-domain | pnpm check | no | yes | passing | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `packages/controller/src/promote-simulation.ts` | source | Step 12 本地采纳管线：概念→manual Source→确定性单候选提案→evidence_bound→pending_review；同一深度验证器，绝不伪造 Minds 工件 | CONTINUUM-OPERATIONAL-20260806 | contracts, memory-domain, storage-sqlite | CLI promote, API /promote | no | yes with tests | http_loop_verified | git f4f551e 起点 |
| `packages/reconciliation/src/recall-reconciliation.ts` | source | 置换环路本地半环：v1 保守分类器（逐字包含）、非权威观测记录、类型化纠正简报 | CONTINUUM-OPERATIONAL-20260806 | contracts, zod | CLI displacement-probe | no | yes with tests | unit_verified | git f4f551e 起点 |
| `packages/reconciliation/src/usage-reconciliation.ts` | source | 用量对账报告：本地审计对照平台 usage，明示异步计费归因边界 | CONTINUUM-OPERATIONAL-20260806 | contracts, zod | CLI reconcile | no | yes with tests | live_read_verified | git f4f551e 起点 |
| `packages/reconciliation/test/reconciliation.test.ts` | test | 分类器六分支+双 Claim 组合、观测/简报（含拒绝对齐）、用量报告窗口/悬空/平台缺失 | CONTINUUM-OPERATIONAL-20260806 | fixtures | Vitest | no | yes | 10_tests_passed | git f4f551e 起点 |
| `apps/api/src/server.ts` | source | 127.0.0.1 HTTP 面：状态/记忆/待审/冲突/模拟/回执/注意力读，审批/注意力动作/延续(stub)/采纳写，全部经门 | CONTINUUM-OPERATIONAL-20260806 | controller, storage-sqlite, contracts | main.ts, tests, browser | no | yes with tests | http_loop_verified | git f4f551e 起点 |
| `apps/api/src/main.ts` | source | API 操作员入口：环境读取、静态页服务、回环监听 | CONTINUUM-OPERATIONAL-20260806 | server.ts | operator | no | yes | operable | git f4f551e 起点 |
| `apps/api/test/api.test.ts` | test | 纯 HTTP 完整环路：continue→promote→approve→新权威被引用→attention sweep/act→回执齐备+错误路径 | CONTINUUM-OPERATIONAL-20260806 | fetch + temp store | Vitest | no | yes | 8_tests_passed | git f4f551e 起点 |
| `apps/web/index.html` | source | 单文件演示页：注意力台、待审、Continue Work、采纳、权威、回执；无外部依赖 | CONTINUUM-OPERATIONAL-20260806 | API | browser | no | yes | operable | git f4f551e 起点 |
| `packages/controller/src/attention-desk.ts` | source | Step 11 注意力台：注册规则确定性派生、Worker 主体经门发射、7/日发射上限、推送硬预算 7、TTL 过期与 snooze 复浮、驳回反馈进版本化排序 v1 | CONTINUUM-OPERATIONAL-20260806 | contracts, storage-sqlite, gate | scripts/live-minds.ts, future API | no | yes with tests | live_db_verified | git 101d033 起点 |
| `packages/controller/test/attention-desk.test.ts` | test | Step 11：规则派生+门发射、去重、日上限与跨日推送预算、驳回排序惩罚、污点驳回需确认、snooze 复浮、TTL 过期、发射 CAS void_stale、越规则发射拒绝 | CONTINUUM-OPERATIONAL-20260806 | in-memory store | Vitest | no | yes | 8_tests_passed | git 101d033 起点 |
| `packages/controller/src/continue-work.ts` | source | Step 10 Continue Work Controller：切片装配→任意 Provider 生成→本地引用复验→信封→策略→模拟空间落账；requestId 幂等与竞态收养 | CONTINUUM-OPERATIONAL-20260806 | contracts, memory-domain, minds-adapter(types), storage-sqlite, gate | scripts/live-minds.ts, future API | no | yes with tests | stub_loop_live_db_verified | git 577fe6b 起点；live 库备份 22aeb545 |
| `packages/controller/src/creative-slice.ts` | source | 创作切片唯一装配点：Controller 的上下文与 Gate 的 CAS 切片共用，防两处漂移 | CONTINUUM-OPERATIONAL-20260806 | contracts, memory-domain, storage-sqlite | continue-work, proposal-gate | no | yes with tests | unit_verified | git 577fe6b 起点 |
| `packages/controller/src/stub-principal.ts` | source | 脚本化 stub 主体：创作切片的纯函数，零消耗驱动全环路；provenance 恒为 stub | CONTINUUM-OPERATIONAL-20260806 | contracts, minds-adapter(types) | continue-work, tests, CLI --stub | no | yes with tests | live_db_verified | git 577fe6b 起点 |
| `packages/controller/src/minds-creative.ts` | source | 持久 Mind 延续臂：COMPLETED creation 审计随草稿进 commitSimulationRecord 原子落账 | CONTINUUM-OPERATIONAL-20260806 | minds-adapter, storage-sqlite | continue-work (live) | no | yes with live gate | wired_not_live_executed | git 577fe6b 起点 |
| `packages/controller/test/continue-work.test.ts` | test | Step 10 全环路：mind/human/worker 三种裁决、幂等重放、CAS void_stale、TTL void_expired、越界引用拒绝、64/日限速、重开配对与篡改失败关闭 | CONTINUUM-OPERATIONAL-20260806 | in-memory + file store | Vitest | no | yes | 11_tests_passed | git 577fe6b 起点 |
| `packages/storage-sqlite/test/principal-tables.test.ts` | test | v3 表合同：原子提交、重复 requestId、live 记录缺审计拒绝、SQL 层追加不可改、注意力生命周期合法性、去重键、投影重建、v2→v3 迁移与更老版本拒绝 | CONTINUUM-OPERATIONAL-20260806 | raw sqlite double | Vitest | no | yes | 8_tests_passed | git 577fe6b 起点 |
| `packages/continuum-memory-domain/src/simulation-validation.ts` | source | 模拟概念引用规则唯一声明点（Adapter 与 Controller 共用） | CONTINUUM-OPERATIONAL-20260806 | contracts | minds-adapter, continue-work | no | yes with tests | unit_verified | git 577fe6b 起点 |
| `packages/controller/test/proposal-gate.test.ts` | test | 注册表属性测试（禁止主体/污点封顶/确定性/Mind 永不 ALLOW）+ gate 全流程（确认义务、伪造决策、过期、CAS 失效、污点重推导） | CONTINUUM-PRINCIPAL-SYSTEM-20260806 | controller | pnpm check | no | yes | passing | git 814039f 起点；外部基线 3a50bd5f |
| `packages/controller/test/capture-to-memory.test.ts` | test | Step 7 闭环、Adapter 集成、攻击面、幂等、原子和重启测试 | CONTINUUM-STEP-9-GROUNDED-RECALL-20260806 | all Step 7 packages | Vitest | no | yes | 15_tests_passed | CONTINUUM-BASELINE-20260805-163818-f64be252 |
| `docs/adr/ADR-004-total-severance.md` | doc | 全面切断裁定：第一方内核身份、名字门禁、冻结线格式豁免、证据归档 | CONTINUUM-SEVERANCE-20260806 | — | 全项目 | no | yes | authoritative | git f6acb73 起点 |
| `ARCHIVE_MANIFEST.md` | registry | 归档登记：切断证据的原路径、新路径与恢复方式 | CONTINUUM-SEVERANCE-20260806 | — | owner | no | yes | active | git f6acb73 起点 |

## CONTINUUM-AUDIT-REMEDIATION-20260806 变更登记

本节是本轮增量登记；上表保留文件首次建立时的历史记录。共同恢复点为
`CONTINUUM-BASELINE-20260806-224334-2294d79f`，共同验证状态为
`LOCAL_GATE_PASSED`（最终数量以生成的 `docs/STATUS.md` 为准）。

| path | type | purpose | created_or_modified_by_task | dependencies | called_by | generated | editable | status | backup_reference |
|---|---|---|---|---|---|---|---|---|---|
| `.gitignore` | config | 保留 `data/README.md`，继续忽略 live 数据 | CONTINUUM-AUDIT-REMEDIATION-20260806 | Git | Git/tools | no | yes | local_gate_passed | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `README.md` | guide | 当前能力、事实等级、Schema v7 与验证入口 | CONTINUUM-AUDIT-REMEDIATION-20260806 | implementation/docs | users/developers | no | yes | evidence_aligned | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `PROJECT_STRUCTURE.md` | map | 当前目录、入口、数据与恢复边界 | CONTINUUM-AUDIT-REMEDIATION-20260806 | repository | all work | no | yes | evidence_aligned | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `FILE_REGISTRY.md` | registry | 本轮非生成文件增量登记 | CONTINUUM-AUDIT-REMEDIATION-20260806 | repository | task reports | no | yes | active | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `BACKUP_POLICY.md` | policy | 当前恢复点、v4 Anchor 与成对恢复规则 | CONTINUUM-AUDIT-REMEDIATION-20260806 | global protocol | high-risk work | no | owner-approved | active | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `BACKUP_MANIFEST.md` | registry | 本轮变更前验证快照与后续恢复登记 | CONTINUUM-AUDIT-REMEDIATION-20260806 | backup policy | restore work | no | yes | active | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `data/README.md` | index | live 数据、凭据、复制与恢复边界 | CONTINUUM-AUDIT-REMEDIATION-20260806 | backup policy | operators | no | yes | active | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `docs/ARCHITECTURE.md` | architecture | 当前组件、数据流、Gate、v4 与 API 信任边界 | CONTINUUM-AUDIT-REMEDIATION-20260806 | implementation | reviewers/developers | no | yes | evidence_aligned | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `docs/CLAIMS.md` | evidence | 当前可证与不可证声明 | CONTINUUM-AUDIT-REMEDIATION-20260806 | tests/runtime | reports | no | evidence-controlled | evidence_aligned | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `docs/LIMITATIONS.md` | evidence | 原子性、Anchor、API、Minds 与部署残余 | CONTINUUM-AUDIT-REMEDIATION-20260806 | self-review | reports | no | evidence-controlled | active | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `docs/INVARIANTS.md` | policy | 三段 Gate、原子回执、Workspace、规则 Worker 和 Anchor 不变量 | CONTINUUM-AUDIT-REMEDIATION-20260806 | contracts/storage/controller | implementation/tests | no | owner-approved | active | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `docs/TEST_REPORT.md` | evidence | 250 项门禁、真实库 v4 迁移与未测范围 | CONTINUUM-AUDIT-REMEDIATION-20260806 | live test output | reports | no | evidence-controlled | current | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `docs/DEMO.md` | guide | 本地 API/Web、配置、Anchor 与停止边界 | CONTINUUM-AUDIT-REMEDIATION-20260806 | apps/api, apps/web | operator | no | yes | local_operable | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `docs/MINDS_PROTOCOL.md` | protocol | 当前传输、Alias、Audited Introduce、同意与历史 live 证据 | CONTINUUM-AUDIT-REMEDIATION-20260806 | adapter/controller | live CLI/reviewers | no | evidence-controlled | offline_reverified | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `scripts/README.md` | index | 根级脚本、外部效果与操作说明 | CONTINUUM-AUDIT-REMEDIATION-20260806 | scripts | developers/operators | no | yes | active | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `package.json` | config | 显式 root tests 与 Journal Anchor 命令 | CONTINUUM-AUDIT-REMEDIATION-20260806 | Node/pnpm | operator/CI | no | yes | local_gate_passed | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `scripts/run-root-tests.ts` | executable | 执行显式根级测试 inventory | CONTINUUM-AUDIT-REMEDIATION-20260806 | test inventory, Node test | pnpm test/check | no | yes with tests | new_unit_verified | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `scripts/lib/test-inventory.ts` | source | 根级测试唯一清单与漏登记检测 | CONTINUUM-AUDIT-REMEDIATION-20260806 | filesystem | root test runner/structure | no | yes with tests | new_unit_verified | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `tests/test-inventory.test.ts` | test | Inventory 漏测失败关闭回归 | CONTINUUM-AUDIT-REMEDIATION-20260806 | test inventory | root test runner | no | yes | new_passing | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `scripts/journal-anchor.ts` | executable | v4 外部 Journal Head Anchor bootstrap／verify | CONTINUUM-AUDIT-REMEDIATION-20260806 | storage dist, SQLite | operator | no | yes | new_live_db_verified | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `scripts/check.ts` | executable | 使用显式 root test runner 的根级编排 | CONTINUUM-AUDIT-REMEDIATION-20260806 | pnpm/scripts | pnpm check | no | yes | local_gate_passed | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `scripts/generate-status.ts` | generator | 读取 `formal_paths_checked` 并生成当前状态 | CONTINUUM-AUDIT-REMEDIATION-20260806 | pnpm check/git | status:generate | no | yes | corrected | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `scripts/verify-project-structure.ts` | executable | Git inventory、167 正式路径、21 关键启动路径 | CONTINUUM-AUDIT-REMEDIATION-20260806 | Git/filesystem | pnpm check | no | yes | hardened | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `scripts/lib/repository-boundary.ts` | source | 嵌套 package 本地依赖与文件名边界解析 | CONTINUUM-AUDIT-REMEDIATION-20260806 | Git/filesystem | boundary verifier/tests | no | yes with tests | hardened | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `tests/repository-boundary.test.ts` | test | 嵌套 `file:`／`link:` 与边界负向回归 | CONTINUUM-AUDIT-REMEDIATION-20260806 | boundary lib | root tests | no | yes | passing | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `scripts/live-minds.ts` | executable | Anchor 必需配置、审计 introduce、因果时间与精确同意 | CONTINUUM-AUDIT-REMEDIATION-20260806 | controller/storage/adapter dist | operator | no | yes | offline_verified_not_live_retested | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/memory-kernel/src/digest.ts` | source | 未配对 surrogate 拒绝与确定性对象键序 | CONTINUUM-AUDIT-REMEDIATION-20260806 | sha256 | all hashed records | no | yes with tests | unit_verified | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/memory-kernel/src/sha256.ts` | source | 一次性字节复制，避免可变视图污染摘要 | CONTINUUM-AUDIT-REMEDIATION-20260806 | typed arrays | digest/events | no | yes with tests | unit_verified | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/memory-kernel/tsconfig.json` | config | 第一方内核源码别名 | CONTINUUM-AUDIT-REMEDIATION-20260806 | TypeScript | typecheck | no | yes | boundary_aligned | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/memory-kernel/vitest.config.ts` | config | 第一方内核测试别名 | CONTINUUM-AUDIT-REMEDIATION-20260806 | Vitest | package tests | no | yes | boundary_aligned | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/contracts/src/proposal.ts` | source | Proposal／Decision／Execution 精确输入与确认绑定合同 | CONTINUUM-AUDIT-REMEDIATION-20260806 | Zod/principal | Gate/storage | no | yes with tests | unit_verified | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/contracts/src/continuity.ts` | source | Simulation Provider 来源与引用上限收紧 | CONTINUUM-AUDIT-REMEDIATION-20260806 | Zod/primitives | controller/storage | no | yes with tests | unit_verified | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/contracts/test/schema-boundaries.test.ts` | test | 输入绑定、上限和恶意形状边界回归 | CONTINUUM-AUDIT-REMEDIATION-20260806 | contracts | Vitest | no | yes | passing | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/continuum-memory-domain/src/evidence.ts` | source | Evidence Workspace 一致性 | CONTINUUM-AUDIT-REMEDIATION-20260806 | contracts/kernel | controller | no | yes with tests | unit_verified | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/continuum-memory-domain/src/recall.ts` | source | Recall Eligibility 强制 Workspace | CONTINUUM-AUDIT-REMEDIATION-20260806 | contracts | grounded recall | no | yes with tests | unit_verified | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/continuum-memory-domain/test/domain-invariants.test.ts` | test | 跨 Workspace Recall/Evidence 回归 | CONTINUUM-AUDIT-REMEDIATION-20260806 | memory domain | Vitest | no | yes | passing | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/storage-sqlite/src/schema.ts` | source | Schema v7：rate ledger、instance identity、agency/action/observation/impact 日志、delegation_uses 与迁移 | CONTINUUM-AUDIT-REMEDIATION-20260806 | node:sqlite | store open | no | yes with migration review | live_db_migrated | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/storage-sqlite/src/store.ts` | source | Savepoint、原子 authority receipt、Workspace 重放、Anchor、可信限速与完整性 | CONTINUUM-AUDIT-REMEDIATION-20260806 | schema/kernel/domain | controllers/apps/scripts | no | yes with tests | integrated_verified | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/storage-sqlite/test/sqlite-store.test.ts` | test | Anchor、尾部截断、迁移、事务和查询回归 | CONTINUUM-AUDIT-REMEDIATION-20260806 | storage | Vitest | no | yes | passing | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/storage-sqlite/test/principal-tables.test.ts` | test | v4 Gate／Simulation／Attention／Rate／Anchor 表合同 | CONTINUUM-AUDIT-REMEDIATION-20260806 | storage/contracts | Vitest | no | yes | passing | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/minds-adapter/src/port.ts` | source | Transport caller AbortSignal 合同 | CONTINUUM-AUDIT-REMEDIATION-20260806 | TypeScript | adapter/http client | no | yes with tests | contract_verified | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/minds-adapter/src/http-client.ts` | source | Signal 传播、错误归一化与回复判定 | CONTINUUM-AUDIT-REMEDIATION-20260806 | fetch/port | adapter/live CLI | no | yes with tests | contract_verified_offline | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/minds-adapter/src/adapter.ts` | source | Prompt echo 拒绝、历史水位线与取消传播 | CONTINUUM-AUDIT-REMEDIATION-20260806 | port/control/contracts | controllers | no | yes with tests | contract_verified_offline | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/minds-adapter/test/minds-adapter.test.ts` | test | echo、AbortSignal 与恢复归因回归 | CONTINUUM-AUDIT-REMEDIATION-20260806 | adapter double | Vitest | no | yes | passing | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/controller/src/capabilities.ts` | source | Attention 污点敏感与持久限速能力声明 | CONTINUUM-AUDIT-REMEDIATION-20260806 | contracts | policy/docs/tests | no | yes with tests | unit_verified | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/controller/src/policy.ts` | source | Provider／Evidence 污点封顶策略 | CONTINUUM-AUDIT-REMEDIATION-20260806 | capabilities/contracts | Proposal Gate | no | yes with tests | unit_verified | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/controller/src/proposal-gate.ts` | source | 三段精确绑定、因果校验、污点重推导、原子权威 dispatch | CONTINUUM-AUDIT-REMEDIATION-20260806 | storage/policy/controllers | API/CLI | no | yes with tests | integrated_verified | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/controller/src/attention-rules.ts` | source | 注册 Attention 规则与确定性 Card 派生 | CONTINUUM-AUDIT-REMEDIATION-20260806 | contracts/kernel | attention desk/gate | no | yes with tests | new_unit_verified | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/controller/src/attention-desk.ts` | source | 规则限定发射、handled 去重、污点和持久预算 | CONTINUUM-AUDIT-REMEDIATION-20260806 | gate/storage/rules | API/CLI | no | yes with tests | integrated_verified | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/controller/src/audited-operator-message.ts` | source | Introduce STARTED／COMPLETED／FAILED 审计与每日上限 | CONTINUUM-AUDIT-REMEDIATION-20260806 | adapter/storage/live gates | live CLI | no | yes with tests | new_unit_verified | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/controller/src/continue-work.ts` | source | Workspace 重放、Provider taint 与 Simulation 原子提交 | CONTINUUM-AUDIT-REMEDIATION-20260806 | gate/storage/providers | API/CLI | no | yes with tests | integrated_verified | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/controller/src/grounded-recall.ts` | source | Workspace 严格召回与 receipt 绑定 | CONTINUUM-AUDIT-REMEDIATION-20260806 | domain/storage/provider | CLI | no | yes with tests | integrated_verified | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/controller/src/live-gates.ts` | source | 精确 egress manifest 与可信限速预检 | CONTINUUM-AUDIT-REMEDIATION-20260806 | storage/kernel | live CLI | no | yes with tests | unit_verified | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/controller/src/promote-simulation.ts` | source | Gate 驱动、Workspace 绑定与四事件原子采纳 | CONTINUUM-AUDIT-REMEDIATION-20260806 | gate/storage/domain | API/CLI | no | yes with tests | integrated_verified | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/controller/src/index.ts` | source | 新规则与 audited operator message 公共出口 | CONTINUUM-AUDIT-REMEDIATION-20260806 | controller modules | apps/scripts/tests | no | yes | active | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/controller/test/proposal-gate.test.ts` | test | 输入漂移、时间、确认、污点与原子回滚回归 | CONTINUUM-AUDIT-REMEDIATION-20260806 | controller/storage | Vitest | no | yes | passing | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/controller/test/attention-desk.test.ts` | test | 规则 Card、handled、预算与远程污点回归 | CONTINUUM-AUDIT-REMEDIATION-20260806 | attention controller | Vitest | no | yes | passing | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/controller/test/continue-work.test.ts` | test | Workspace 重放、Provider 与限速回归 | CONTINUUM-AUDIT-REMEDIATION-20260806 | continue controller | Vitest | no | yes | passing | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/controller/test/grounded-recall.test.ts` | test | 外 Workspace 排除与精确 egress 回归 | CONTINUUM-AUDIT-REMEDIATION-20260806 | grounded controller | Vitest | no | yes | passing | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/controller/test/audited-operator-message.test.ts` | test | Introduce 审计、失败、Abort 与每日上限 | CONTINUUM-AUDIT-REMEDIATION-20260806 | audited operator message | Vitest | no | yes | new_passing | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `apps/api/src/main.ts` | source | API 必需 Journal Anchor 配置 | CONTINUUM-AUDIT-REMEDIATION-20260806 | server/storage | operator | no | yes | local_operable | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `apps/api/src/server.ts` | source | Host／Origin／JSON 防护、状态降敏、服务端确认哈希、nil Mind 拒绝 | CONTINUUM-AUDIT-REMEDIATION-20260806 | controller/storage/http | main/tests/web | no | yes with tests | local_operable | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `apps/api/test/api.test.ts` | test | 回环 Host／Origin／media type 与完整本地用户环路 | CONTINUUM-AUDIT-REMEDIATION-20260806 | API/temp store | Vitest | no | yes | passing | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `apps/web/index.html` | source | 展示服务端确认摘要与真实能力边界 | CONTINUUM-AUDIT-REMEDIATION-20260806 | local API | browser | no | yes | local_operable | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/README.md` | index | 七个实现包、demo-data 与应用现状 | CONTINUUM-AUDIT-REMEDIATION-20260806 | package map | developers | no | yes | evidence_aligned | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/contracts/README.md` | index | Gate 绑定等当前合同范围 | CONTINUUM-AUDIT-REMEDIATION-20260806 | contracts/tests | developers | no | yes | evidence_aligned | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/continuum-memory-domain/README.md` | index | Workspace 证据与 Recall 领域边界 | CONTINUUM-AUDIT-REMEDIATION-20260806 | domain/tests | developers | no | yes | evidence_aligned | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/memory-kernel/README.md` | index | 未配对 surrogate 等严格 JSON 边界 | CONTINUUM-AUDIT-REMEDIATION-20260806 | kernel/tests | developers | no | yes | evidence_aligned | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/minds-adapter/README.md` | index | 六 Alias、echo、signal 与 live 证据等级 | CONTINUUM-AUDIT-REMEDIATION-20260806 | adapter/tests | developers | no | yes | evidence_aligned | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/storage-sqlite/README.md` | index | Schema v7、原子提交、Rate Ledger 与 Anchor | CONTINUUM-AUDIT-REMEDIATION-20260806 | storage/tests | developers/operators | no | yes | evidence_aligned | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `packages/controller/README.md` | index | 当前 Controller、Gate 与未完成部署边界 | CONTINUUM-AUDIT-REMEDIATION-20260806 | controller/tests | developers | no | yes | evidence_aligned | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `apps/api/README.md` | index | Host／Origin／JSON、Anchor 与本地启动边界 | CONTINUUM-AUDIT-REMEDIATION-20260806 | API/tests | operators | no | yes | evidence_aligned | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `apps/web/README.md` | index | 同源本地 Web 与服务端确认摘要 | CONTINUUM-AUDIT-REMEDIATION-20260806 | web/API | users | no | yes | evidence_aligned | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `apps/worker/README.md` | index | 规则逻辑已本地验证、常驻进程未实现 | CONTINUUM-AUDIT-REMEDIATION-20260806 | controller | future worker | no | yes | evidence_aligned | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `docs/CAPABILITY_GAP_MAP.md` | roadmap evidence | 七项缺口到当前已建／后置能力的事实映射 | CONTINUUM-AUDIT-REMEDIATION-20260806 | architecture/runtime | roadmap reviews | no | yes | evidence_aligned | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `docs/MEMORY_MODEL.md` | design | Schema v7、Gate 原子审阅与 Journal Head 边界 | CONTINUUM-AUDIT-REMEDIATION-20260806 | contracts/domain/storage | developers/reviewers | no | yes | evidence_aligned | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `scripts/lib/sqlite-verification-snapshot.ts` | source | 用 SQLite backup API 为 verify 建立一致副本，源文件只读 | CONTINUUM-AUDIT-REMEDIATION-20260806 | node:sqlite, .agent-tmp | journal-anchor CLI | no | yes with tests | new_unit_verified | CONTINUUM-BASELINE-20260806-224334-2294d79f |
| `tests/sqlite-verification-snapshot.test.ts` | test | 一致副本逻辑内容、源字节不变与清理回归 | CONTINUUM-AUDIT-REMEDIATION-20260806 | snapshot helper, node:sqlite | root tests | no | yes | new_passing | CONTINUUM-BASELINE-20260806-224334-2294d79f |

## CONTINUUM-MINDS-READONLY-GATE-20260807 变更登记

本节只登记相对变更前恢复点由本任务新增或修改的文件；接管时已经存在的其余脏树
修改仍归属于上一节，不冒充本任务新写。共同恢复点为
`CONTINUUM-BASELINE-20260807-181408-04d70b67`；完成态恢复点为
`CONTINUUM-COMPLETION-20260807-184110-ade61882`，共同状态为
`MINDS_READONLY_GATE_PASSED_AWAITING_CONTINUATION_APPROVAL`。

| path | type | purpose | created_or_modified_by_task | dependencies | called_by | generated | editable | status | backup_reference |
|---|---|---|---|---|---|---|---|---|---|
| `README.md` | guide | 当前 GET-only 真实证据与 continuation 批准边界 | CONTINUUM-MINDS-READONLY-GATE-20260807 | runtime/tests/docs | users/developers | no | yes | evidence_aligned | CONTINUUM-BASELINE-20260807-181408-04d70b67 |
| `PROJECT_STRUCTURE.md` | map | Adapter 健康面、Web 审阅绑定与 live script 副作用 | CONTINUUM-MINDS-READONLY-GATE-20260807 | repository | all work | no | yes | evidence_aligned | CONTINUUM-BASELINE-20260807-181408-04d70b67 |
| `FILE_REGISTRY.md` | registry | 本任务非生成文件增量登记 | CONTINUUM-MINDS-READONLY-GATE-20260807 | repository | task reports | no | yes | active | CONTINUUM-BASELINE-20260807-181408-04d70b67 |
| `BACKUP_POLICY.md` | policy | 登记本任务变更前恢复点 | CONTINUUM-MINDS-READONLY-GATE-20260807 | global protocol | restore work | no | owner-approved | active | CONTINUUM-BASELINE-20260807-181408-04d70b67 |
| `BACKUP_MANIFEST.md` | registry | 941 文件与配对 Anchor 的已验证恢复记录 | CONTINUUM-MINDS-READONLY-GATE-20260807 | backup policy | restore work | no | yes | verified | CONTINUUM-BASELINE-20260807-181408-04d70b67 |
| `docs/TEST_REPORT.md` | evidence | 254 项门禁、真实库重开与只读集成结果 | CONTINUUM-MINDS-READONLY-GATE-20260807 | current test output | reports | no | evidence-controlled | current | CONTINUUM-BASELINE-20260807-181408-04d70b67 |
| `docs/LIMITATIONS.md` | evidence | 官方探测部分失败、付费未复验和日志边界 | CONTINUUM-MINDS-READONLY-GATE-20260807 | current evidence | reports | no | evidence-controlled | active | CONTINUUM-BASELINE-20260807-181408-04d70b67 |
| `docs/STATUS.md` | generated doc | 最终 `status:generate` 的 254 项机器投影 | CONTINUUM-MINDS-READONLY-GATE-20260807 | check output | readers | yes | no | generated | CONTINUUM-BASELINE-20260807-181408-04d70b67 |
| `packages/minds-adapter/README.md` | index | 只读清单、错误降敏与 echo 语义 | CONTINUUM-MINDS-READONLY-GATE-20260807 | adapter/tests | developers | no | yes | evidence_aligned | CONTINUUM-BASELINE-20260807-181408-04d70b67 |
| `packages/minds-adapter/src/http-client.ts` | source | `listMinds`、有界错误码和 raw response／cause 丢弃 | CONTINUUM-MINDS-READONLY-GATE-20260807 | fetch/port | adapter/live CLI | no | yes with tests | readonly_live_verified | CONTINUUM-BASELINE-20260807-181408-04d70b67 |
| `packages/minds-adapter/src/adapter.ts` | source | 固定错误分类／消息且不保留上游 cause | CONTINUUM-MINDS-READONLY-GATE-20260807 | port/control/contracts | controllers | no | yes with tests | contract_verified | CONTINUUM-BASELINE-20260807-181408-04d70b67 |
| `packages/minds-adapter/test/http-client.test.ts` | test | 清单协议、缺失身份失败关闭和反射认证材料不留存 | CONTINUUM-MINDS-READONLY-GATE-20260807 | scripted fetch | Vitest | no | yes | passing | CONTINUUM-BASELINE-20260807-181408-04d70b67 |
| `packages/minds-adapter/test/minds-adapter.test.ts` | test | 完整／逐 Concept 回显、合法标题复用、错误对象降敏 | CONTINUUM-MINDS-READONLY-GATE-20260807 | adapter doubles | Vitest | no | yes | passing | CONTINUUM-BASELINE-20260807-181408-04d70b67 |
| `scripts/README.md` | index | doctor GET-only 行为与安全输出合同 | CONTINUUM-MINDS-READONLY-GATE-20260807 | live script | operators | no | yes | evidence_aligned | CONTINUUM-BASELINE-20260807-181408-04d70b67 |
| `scripts/live-minds.ts` | executable | Adapter 清单／详情／双余额只读健康检查和降敏输出 | CONTINUUM-MINDS-READONLY-GATE-20260807 | adapter/storage/controller dist | operator | no | yes | readonly_live_verified | CONTINUUM-BASELINE-20260807-181408-04d70b67 |
| `apps/api/README.md` | index | action-specific Web 展示摘要绑定 | CONTINUUM-MINDS-READONLY-GATE-20260807 | API/tests | operators | no | yes | evidence_aligned | CONTINUUM-BASELINE-20260807-181408-04d70b67 |
| `apps/api/src/server.ts` | source | 由真实显示字段和动作签发并重验 review 摘要 | CONTINUUM-MINDS-READONLY-GATE-20260807 | controller/storage/http | main/tests/web | no | yes with tests | local_operable | CONTINUUM-BASELINE-20260807-181408-04d70b67 |
| `apps/api/test/api.test.ts` | test | 伪造、动作不匹配和精确回执摘要回归 | CONTINUUM-MINDS-READONLY-GATE-20260807 | API/temp store | Vitest | no | yes | passing | CONTINUUM-BASELINE-20260807-181408-04d70b67 |
| `apps/web/README.md` | index | 实际显示字段与服务端摘要关系 | CONTINUUM-MINDS-READONLY-GATE-20260807 | web/API | users | no | yes | evidence_aligned | CONTINUUM-BASELINE-20260807-181408-04d70b67 |
| `apps/web/index.html` | source | 显示 type 并提交所选动作对应的服务端摘要 | CONTINUUM-MINDS-READONLY-GATE-20260807 | local API | browser | no | yes | local_operable | CONTINUUM-BASELINE-20260807-181408-04d70b67 |
| `data/live/continuum.sqlite` | local authority data | 正常 Store 重开后派生投影重建；九个权威／追加表与变更前副本逐表相同 | CONTINUUM-MINDS-READONLY-GATE-20260807 | storage/Anchor | local runtime | no | never hand-edit | authority_unchanged_projection_rebuilt | CONTINUUM-BASELINE-20260807-181408-04d70b67 |

## CONTINUUM-DESKTOP-LANDING-20260807 增量登记

桌面落地任务：check 门禁 corepack 环境修复（D1）、`/api/status` 锚点路径泄露
修复（D2）、幂等 GET 连接级单次重试、桌面启动器与 `Continuum.app` 打包、
授权范围内的第二次窄范围付费 recall 复验。变更前基线
`CONTINUUM-BASELINE-20260807-195549-7fb07f2d`；完成态见 `BACKUP_MANIFEST.md`。

| path | type | purpose | created_or_modified_by_task | dependencies | called_by | generated | editable | status | backup_reference |
|---|---|---|---|---|---|---|---|---|---|
| `scripts/lib/nested-pnpm.ts` | source | 嵌套 pnpm 调用解析（npm_execpath → corepack → 裸 pnpm） | CONTINUUM-DESKTOP-LANDING-20260807 | node:fs/path | check.ts / generate-status.ts | no | yes with tests | unit_verified | CONTINUUM-BASELINE-20260807-195549-7fb07f2d |
| `tests/nested-pnpm.test.ts` | test | 解析顺序与非可执行拒绝的 6 项回归 | CONTINUUM-DESKTOP-LANDING-20260807 | nested-pnpm lib | node --test | no | yes | passing | CONTINUUM-BASELINE-20260807-195549-7fb07f2d |
| `scripts/check.ts` | executable | 门禁步骤显式失败报告 + 嵌套 pnpm/node 解析 | CONTINUUM-DESKTOP-LANDING-20260807 | nested-pnpm lib | pnpm check | no | yes | gate_verified | CONTINUUM-BASELINE-20260807-195549-7fb07f2d |
| `scripts/generate-status.ts` | executable | 门禁无法运行时拒绝生成 STATUS 投影 | CONTINUUM-DESKTOP-LANDING-20260807 | nested-pnpm lib | pnpm status:generate | no | yes | gate_verified | CONTINUUM-BASELINE-20260807-195549-7fb07f2d |
| `scripts/verify-project-structure.ts` | executable | 关键启动路径补充桌面启动器/构建器/解析库 | CONTINUUM-DESKTOP-LANDING-20260807 | git inventory | pnpm check | no | yes | gate_verified | CONTINUUM-BASELINE-20260807-195549-7fb07f2d |
| `scripts/lib/repository-boundary.ts` | source | 运行时/切断扫描扩展 `.zsh`/`.sh` 文本 | CONTINUUM-DESKTOP-LANDING-20260807 | node:fs | verify:boundary | no | yes with tests | gate_verified | CONTINUUM-BASELINE-20260807-195549-7fb07f2d |
| `package.json` | config | 根脚本改用 corepack pnpm；新增 desktop:build/install | CONTINUUM-DESKTOP-LANDING-20260807 | corepack/Node 24 | pnpm | no | yes | active | CONTINUUM-BASELINE-20260807-195549-7fb07f2d |
| `apps/desktop/README.md` | index | 桌面启动器目录边界、行为、钩子与测试说明 | CONTINUUM-DESKTOP-LANDING-20260807 | launcher/builder | developers/operators | no | yes | evidence_aligned | CONTINUUM-BASELINE-20260807-195549-7fb07f2d |
| `apps/desktop/launcher-template.zsh` | source | 启动器唯一事实源（Node 解析、身份读取、启动/打开/停止、失败关闭） | CONTINUUM-DESKTOP-LANDING-20260807 | live-identity.json / api dist | Continuum.app | no | yes with tests | e2e_verified | CONTINUUM-BASELINE-20260807-195549-7fb07f2d |
| `scripts/build-desktop-app.ts` | executable | 组装/校验/安装 Continuum.app；仅替换自有标识 Bundle | CONTINUUM-DESKTOP-LANDING-20260807 | launcher template / identity | desktop:build/install | no | yes with tests | e2e_verified | CONTINUUM-BASELINE-20260807-195549-7fb07f2d |
| `tests/desktop-launcher.test.ts` | test | Bundle 组装、dry-run、失败关闭与替换边界 6 项 | CONTINUUM-DESKTOP-LANDING-20260807 | builder/template | node --test | no | yes | passing | CONTINUUM-BASELINE-20260807-195549-7fb07f2d |
| `apps/api/src/main.ts` | source | SIGTERM/SIGINT 守卫式优雅停机（launcher 停止路径） | CONTINUUM-DESKTOP-LANDING-20260807 | server.js | operator/launcher | no | yes with tests | e2e_verified | CONTINUUM-BASELINE-20260807-195549-7fb07f2d |
| `apps/api/src/server.ts` | source | 状态响应剥离锚点路径（D2）；stop 关闭空闲连接 | CONTINUUM-DESKTOP-LANDING-20260807 | controller/storage | main/tests/web | no | yes with tests | live_reverified | CONTINUUM-BASELINE-20260807-195549-7fb07f2d |
| `apps/api/test/api.test.ts` | test | 状态响应双路径键缺失断言（D2 回归） | CONTINUUM-DESKTOP-LANDING-20260807 | API/temp store | Vitest | no | yes | passing | CONTINUUM-BASELINE-20260807-195549-7fb07f2d |
| `packages/minds-adapter/src/http-client.ts` | source | 幂等 GET 连接级单次重试；POST 明确排除 | CONTINUUM-DESKTOP-LANDING-20260807 | fetch/port | adapter/live CLI | no | yes with tests | live_reverified | CONTINUUM-BASELINE-20260807-195549-7fb07f2d |
| `packages/minds-adapter/test/http-client.test.ts` | test | GET 重试/POST 零重试/abort 不重试 3 项新回归 | CONTINUUM-DESKTOP-LANDING-20260807 | scripted fetch | Vitest | no | yes | passing | CONTINUUM-BASELINE-20260807-195549-7fb07f2d |
| `data/live/live-identity.json` | local identity data | 增补 journalAnchorPath 与 apiPort（非秘密；启动器唯一配置源） | CONTINUUM-DESKTOP-LANDING-20260807 | live pair | launcher/live CLI | no | task-audited updates only | active | CONTINUUM-BASELINE-20260807-195549-7fb07f2d |
| `.gitignore` |（继承）config | data/* 忽略但保留 data/README.md（继承自上任务，未再修改） | CONTINUUM-MINDS-READONLY-GATE-20260807 | Git | Git/tools | no | yes | active | CONTINUUM-BASELINE-20260807-181408-04d70b67 |
| `README.md` | guide | 状态 DESKTOP_SLICE_LANDED_LIVE_RECALL_REVERIFIED；桌面入口与复验边界 | CONTINUUM-DESKTOP-LANDING-20260807 | docs | users/developers | no | yes | evidence_aligned | CONTINUUM-BASELINE-20260807-195549-7fb07f2d |
| `PROJECT_STRUCTURE.md` | map | 桌面启动器/构建器/解析库条目与身份记录说明 | CONTINUUM-DESKTOP-LANDING-20260807 | repository | all work | no | yes | evidence_aligned | CONTINUUM-BASELINE-20260807-195549-7fb07f2d |
| `docs/ARCHITECTURE.md` | design | apps/desktop 组件行与启动器/GET 重试边界 | CONTINUUM-DESKTOP-LANDING-20260807 | components | reviews | no | yes | evidence_aligned | CONTINUUM-BASELINE-20260807-195549-7fb07f2d |
| `docs/MINDS_PROTOCOL.md` | contract | 连接级重试语义（GET 单次/POST 禁止） | CONTINUUM-DESKTOP-LANDING-20260807 | transport | reviews | no | evidence-controlled | evidence_aligned | CONTINUUM-BASELINE-20260807-195549-7fb07f2d |
| `docs/CLAIMS.md` | evidence | 桌面产品面声明与第二次付费闭环证据边界 | CONTINUUM-DESKTOP-LANDING-20260807 | current evidence | reports | no | evidence-controlled | active | CONTINUUM-BASELINE-20260807-195549-7fb07f2d |
| `docs/LIMITATIONS.md` | evidence | 复验腿边界、平台边缘重置、未签名 App 限制 | CONTINUUM-DESKTOP-LANDING-20260807 | current evidence | reports | no | evidence-controlled | active | CONTINUUM-BASELINE-20260807-195549-7fb07f2d |
| `docs/DEMO.md` | guide | 桌面启动方式 | CONTINUUM-DESKTOP-LANDING-20260807 | desktop app | users | no | yes | evidence_aligned | CONTINUUM-BASELINE-20260807-195549-7fb07f2d |
| `docs/TEST_REPORT.md` | evidence | 269 项门禁、D1/D2、桌面 E2E、doctor/recall 付费复验全证据 | CONTINUUM-DESKTOP-LANDING-20260807 | real runs | reports | no | evidence-controlled | current | CONTINUUM-BASELINE-20260807-195549-7fb07f2d |
| `docs/STATUS.md` | generated doc | 收尾 status:generate 的机器投影 | CONTINUUM-DESKTOP-LANDING-20260807 | check output | readers | yes | no | generated | CONTINUUM-BASELINE-20260807-195549-7fb07f2d |
| `BACKUP_POLICY.md` | policy | 本任务变更前基线登记 | CONTINUUM-DESKTOP-LANDING-20260807 | global protocol | restore work | no | owner-approved | active | CONTINUUM-BASELINE-20260807-195549-7fb07f2d |
| `BACKUP_MANIFEST.md` | registry | 972 文件 + Anchor 基线与完成态恢复记录 | CONTINUUM-DESKTOP-LANDING-20260807 | backup policy | restore work | no | yes | verified | CONTINUUM-BASELINE-20260807-195549-7fb07f2d |
| `FILE_REGISTRY.md` | registry | 本任务非生成文件增量登记 | CONTINUUM-DESKTOP-LANDING-20260807 | repository | task reports | no | yes | active | CONTINUUM-BASELINE-20260807-195549-7fb07f2d |

## CONTINUUM-CONTINUITY-DESK-20260807 增量登记

六合同落地 + Continuity Desk。变更前基线 `CONTINUUM-BASELINE-20260807-212311-b67993d0`；完成态见 `BACKUP_MANIFEST.md`。

| path | type | purpose | created_or_modified_by_task | dependencies | called_by | generated | editable | status | backup_reference |
|---|---|---|---|---|---|---|---|---|---|
| `packages/contracts/src/minds-binding.ts` | source | MindsPrincipalBinding 合同（证据等级、supersession、别名/范围/版本） | CONTINUUM-CONTINUITY-DESK-20260807 | primitives/proposal | storage/CLI/API | no | yes with tests | live_recorded | CONTINUUM-BASELINE-20260807-212311-b67993d0 |
| `packages/contracts/src/primitives.ts` | source | 新增 mpb_ 前缀 ID | CONTINUUM-CONTINUITY-DESK-20260807 | zod | contracts | no | yes with tests | unit_verified | CONTINUUM-BASELINE-20260807-212311-b67993d0 |
| `packages/contracts/src/index.ts` | source | 导出 minds-binding | CONTINUUM-CONTINUITY-DESK-20260807 | — | consumers | no | yes | active | CONTINUUM-BASELINE-20260807-212311-b67993d0 |
| `packages/contracts/test/schema-boundaries.test.ts` | test | 绑定合同正负例（证据等级双向绑定等） | CONTINUUM-CONTINUITY-DESK-20260807 | contracts | Vitest | no | yes | passing | CONTINUUM-BASELINE-20260807-212311-b67993d0 |
| `packages/storage-sqlite/src/schema.ts` | source | Schema v5：minds_principal_bindings 追加表 | CONTINUUM-CONTINUITY-DESK-20260807 | — | store | no | yes with tests | live_migrated | CONTINUUM-BASELINE-20260807-212311-b67993d0 |
| `packages/storage-sqlite/src/store.ts` | source | 绑定记录/读取、开库链校验、status 计数、迁移集 {2,3,4} | CONTINUUM-CONTINUITY-DESK-20260807 | contracts/kernel | controllers/API/CLI | no | yes with tests | live_migrated | CONTINUUM-BASELINE-20260807-212311-b67993d0 |
| `packages/storage-sqlite/test/principal-tables.test.ts` | test | 绑定链/篡改/迁移 4 项 + 迁移断言随版本常量 | CONTINUUM-CONTINUITY-DESK-20260807 | store | Vitest | no | yes | passing | CONTINUUM-BASELINE-20260807-212311-b67993d0 |
| `packages/controller/src/capabilities.ts` | source | 清单补齐六类声明 + 推导风险 + 清单版本 | CONTINUUM-CONTINUITY-DESK-20260807 | contracts | policy/docs/API/UI | no | yes with tests | gate_verified | CONTINUUM-BASELINE-20260807-212311-b67993d0 |
| `packages/controller/test/proposal-gate.test.ts` | test | 清单声明完整性 + 风险推导 2 项 | CONTINUUM-CONTINUITY-DESK-20260807 | registry | Vitest | no | yes | passing | CONTINUUM-BASELINE-20260807-212311-b67993d0 |
| `apps/api/src/server.ts` | source | /api/capabilities、/binding、evidenceSourceIds 注入 | CONTINUUM-CONTINUITY-DESK-20260807 | controller/storage | main/web | no | yes with tests | live_verified | CONTINUUM-BASELINE-20260807-212311-b67993d0 |
| `apps/api/test/api.test.ts` | test | 目录/绑定路由与证据断言 | CONTINUUM-CONTINUITY-DESK-20260807 | API | Vitest | no | yes | passing | CONTINUUM-BASELINE-20260807-212311-b67993d0 |
| `apps/web/index.html` | source | Continuity Desk（合流卡片、按钮自述、就地回执、座席面板） | CONTINUUM-CONTINUITY-DESK-20260807 | 本地 API | browser | no | yes | live_verified | CONTINUUM-BASELINE-20260807-212311-b67993d0 |
| `scripts/live-minds.ts` | executable | 新增 binding 子命令（本地零消耗；attested/audited 证据判定） | CONTINUUM-CONTINUITY-DESK-20260807 | dist 六包 | operator | no | yes | live_verified | CONTINUUM-BASELINE-20260807-212311-b67993d0 |
| `scripts/generate-capability-docs.ts` | executable | 渲染新声明与推导风险 | CONTINUUM-CONTINUITY-DESK-20260807 | controller dist | docs:capabilities | no | yes | gate_verified | CONTINUUM-BASELINE-20260807-212311-b67993d0 |
| `docs/CAPABILITY_GAP_MAP.md` | design | 六合同 → 实现映射与连续性原则核对 | CONTINUUM-CONTINUITY-DESK-20260807 | evidence | reviews | no | evidence-controlled | evidence_aligned | CONTINUUM-BASELINE-20260807-212311-b67993d0 |
| `docs/ARCHITECTURE.md`、`README.md`、`docs/DEMO.md`、`docs/CLAIMS.md`、`docs/LIMITATIONS.md`、`PROJECT_STRUCTURE.md`、`docs/TEST_REPORT.md` | docs | 状态、Desk、v5、六合同与限制（23–25）对齐 | CONTINUUM-CONTINUITY-DESK-20260807 | evidence | readers | no | evidence-controlled | evidence_aligned | CONTINUUM-BASELINE-20260807-212311-b67993d0 |
| `docs/STATUS.md`、`docs/CAPABILITIES.md` | generated docs | 收尾再生成 | CONTINUUM-CONTINUITY-DESK-20260807 | check/registry | readers | yes | no | generated | CONTINUUM-BASELINE-20260807-212311-b67993d0 |
| `data/live/continuum.sqlite` | local authority data | v4→v5 迁移（先隔离演练）；新增 1 条座席绑定记录；权威事件不变 | CONTINUUM-CONTINUITY-DESK-20260807 | storage/anchor | runtime | no | never hand-edit | v5_bound | CONTINUUM-BASELINE-20260807-212311-b67993d0 |
| `packages/contracts/src/agency.ts` | source | 可验证智能体层全部 Zod 合同：Intent、Constraint（含 verdict_cap 与关系）、Decision、Goal/PlanTask、DelegationGrant、ActionRequest/Event/Settlement、OutcomeObservation、ImpactEdge、RepairProposal、CapabilityGap、AcquisitionCandidate、AgencyEvent、ContextPackage、双向 CapabilityReliability | CONTINUUM-AGENCY-20260808 | zod | storage/controller/agency/api | no | yes | UNIT_VERIFIED | CONTINUUM-BASELINE-20260808-011029-0aa753db |
| `packages/contracts/test/agency-boundaries.test.ts` | test | agency 合同的正负边界（15 例） | CONTINUUM-AGENCY-20260808 | contracts | check | no | yes | UNIT_VERIFIED | 同上 |
| `packages/storage-sqlite/src/schema.ts` | source | v6：agency_events/agency_records、action_events/action_state、outcome_observations、impact_edges 及其触发器与唯一索引 | CONTINUUM-AGENCY-20260808 | — | store | no | yes | INTEGRATED | 同上 |
| `packages/storage-sqlite/src/store.ts` | source | v6 提交与开库校验：commitAgencyTransition、commitActionTransition、beginActionAttempt、动作状态机重放、结算↔观察双向配对、effectKey 单开放不变量 | CONTINUUM-AGENCY-20260808 | contracts/kernel | controller/api/worker | no | yes | INTEGRATED | 同上 |
| `packages/storage-sqlite/test/agency-store.test.ts` | test | 存储层 11 例：声明/取代原子性、effectKey 碰撞、无观察不得成功、reconciling 路径、投影重建等价 | CONTINUUM-AGENCY-20260808 | store | check | no | yes | UNIT_VERIFIED | 同上 |
| `packages/agency/**` | package | 确定性引擎：constraint-graph、context-compiler、planning、delegation、impact-graph、reliability（23 例测试） | CONTINUUM-AGENCY-20260808 | contracts/domain/kernel | controller/worker | no | yes | UNIT_VERIFIED | 同上 |
| `packages/controller/src/capabilities.ts` | source | 新增 agency.declare、agency.repair.propose、action.request、export.continuity.brief 四项能力 | CONTINUUM-AGENCY-20260808 | contracts | policy/gate/docs/api | no | yes | INTEGRATED | 同上 |
| `packages/controller/src/policy.ts` | source | 策略读取存储事实：约束上限与授权（限 memory_authority/external_egress/agency_authority/local_effect 域），只收紧不放宽；决策绑定 policyContext | CONTINUUM-AGENCY-20260808 | agency/contracts | gate | no | yes | INTEGRATED | 同上 |
| `packages/controller/src/proposal-gate.ts` | source | #preflight 抽取（同步与异步路径共用全部校验）、agency/action 编译与派发、executeAction 四步真实效果流程、治理状态漂移作废 | CONTINUUM-AGENCY-20260808 | store/agency/adapters | api/worker | no | yes | INTEGRATED | 同上 |
| `packages/controller/src/action-adapters.ts` | source | 适配器契约（execute 与 verify 必须独立）+ 连续性简报导出器（write-then-rename、路径逃逸拒绝、撤回标记补偿） | CONTINUUM-AGENCY-20260808 | store/kernel | gate/api | no | yes | INTEGRATED | 同上 |
| `packages/controller/src/agency-declarations.ts` | source | 声明批构建：取代双事件、派生影响边、同 id 不同内容拒绝（碰撞防护） | CONTINUUM-AGENCY-20260808 | store/contracts | gate | no | yes | INTEGRATED | 同上 |
| `packages/controller/src/agency-desk.ts` | source | 读取侧：可达能力、计划推导、双向可靠性、上下文编译、修复提案、能力缺口 | CONTINUUM-AGENCY-20260808 | store/agency | api/worker | no | yes | INTEGRATED | 同上 |
| `packages/controller/test/action-plane.test.ts` | test | 行动平面 17 例：真实导出与独立读回、谎报成功被拒、completion_unknown、effectKey 占用、约束/授权治理、同步路径拒绝真实效果、重开重放、声明碰撞 | CONTINUUM-AGENCY-20260808 | controller | check | no | yes | UNIT_VERIFIED | 同上 |
| `packages/controller/test/behavioral-ci.test.ts` | test | 行为回归 16 例：范围压缩、取代、Worker 触及范围、无适配器能力、决策取代保留否决理由 | CONTINUUM-AGENCY-20260808 | controller/agency | check | no | yes | UNIT_VERIFIED | 同上 |
| `apps/worker/**` | app | 常驻扫描进程：bin 入口、必填 Journal Anchor、确定性 pass、latch 停止、硬上限、最小间隔、SIGTERM 优雅停机（14 例测试，含真实 spawn） | CONTINUUM-AGENCY-20260808 | controller/store/agency | operator | no | yes | UNIT_VERIFIED | 同上 |
| `apps/api/src/server.ts` | source | agency/plan/actions/reliability/impact/context 只读路由 + declare/repair/actions.request/actions.execute 经门变更路由；exportRoot 选项 | CONTINUUM-AGENCY-20260808 | controller/store | web/desktop | no | yes | LOCAL_OPERABLE | 同上 |
| `apps/api/test/agency-api.test.ts` | test | HTTP 端到端：声明→约束→计划→请求→真实执行→读回复验→可靠性→修复提案→上下文包 | CONTINUUM-AGENCY-20260808 | api | check | no | yes | UNIT_VERIFIED | 同上 |
| `apps/web/index.html` | source | Continuity Desk 新增治理层面板与计划/真实动作面板（记录状态 vs 推导状态、是否经独立读回复验） | CONTINUUM-AGENCY-20260808 | api | operator | no | yes | LOCAL_OPERABLE | 同上 |
| `docs/IDEA_PROVENANCE.md` | docs | 每个组件的来源标注，以及本轮明确**没有**发明的东西 | CONTINUUM-AGENCY-20260808 | — | readers | no | yes | current | 同上 |
| `docs/ARCHITECTURE.md`、`docs/INVARIANTS.md`、`docs/CLAIMS.md`、`docs/LIMITATIONS.md`、`PROJECT_STRUCTURE.md` | docs | v6 智能体回路、不变量 21—30、证据与限制更新 | CONTINUUM-AGENCY-20260808 | — | readers | no | yes | current | 同上 |
| `scripts/check.ts` | source | 门禁接入 @continuum/agency 与 @continuum/worker | CONTINUUM-AGENCY-20260808 | — | operator | no | yes | INTEGRATED | 同上 |
| `packages/controller/src/acquisition.ts` | source | 能力获取流水线：从缺口提案、无外部效果的 shadow test、以及「shadow test 通过且能力已在编译注册表中」才允许注册的结论函数 | CONTINUUM-AGENCY-COMPLETION-20260808 | contracts/kernel/capabilities | api/desk | no | yes | UNIT_VERIFIED | CONTINUUM-COMPLETION-20260808 |
| `packages/controller/src/critic.ts` | source | 独立批评器：五种裁决（ORIGINAL／COMBINATION_INNOVATION／EXISTING／RENAMED_EXISTING／UNSUPPORTED_CLAIM），`criticIsIndependent` 恒 false | CONTINUUM-AGENCY-COMPLETION-20260808 | capabilities | readers | no | yes | UNIT_VERIFIED | 同上 |
| `packages/controller/test/acquisition-and-critic.test.ts` | test | 获取与批评器 11 例：无 shadow test 拒绝注册、失败即失败、通过但未发货仍拒绝、绑定输入/输出哈希、五种裁决 | CONTINUUM-AGENCY-COMPLETION-20260808 | controller | check | no | yes | UNIT_VERIFIED | 同上 |
| `apps/worker/src/main.ts`、`apps/worker/src/bin.ts` | source | Worker 进程入口：环境配置失败关闭、拒绝在非 READ_WRITE 上运行、首轮立即执行、SIGTERM/SIGINT 优雅停机 | CONTINUUM-AGENCY-COMPLETION-20260808 | controller/store/agency | operator | no | yes | UNIT_VERIFIED | 同上 |
| `packages/controller/src/attention-rules.ts` | source | 新增四条规则：effect-notice（执行 notifyOwner 义务，排除注意力域自身）、unsettled-action、capability-gap、repair-open | CONTINUUM-AGENCY-COMPLETION-20260808 | store/capabilities | desk/worker | no | yes | INTEGRATED | 同上 |
| `apps/api/src/server.ts` | source | 新增 `/repairs` 只读、`/agency/presentation` 与 `/actions/presentation` 两步确认、`/actions/reconcile` 与 `/actions/compensate` 恢复路由；status 暴露 operatorUserId | CONTINUUM-AGENCY-COMPLETION-20260808 | controller/store | web/desktop | no | yes | LOCAL_OPERABLE | 同上 |
| `apps/web/index.html` | source | 治理声明表单、真实动作请求/执行/对账/撤销控件、修复面板、记录状态可见并降级非生效记录 | CONTINUUM-AGENCY-COMPLETION-20260808 | api | operator | no | yes | LOCAL_OPERABLE | 同上 |
| `packages/storage-sqlite/src/store.ts` | source | 完成轮：阶段→授权能力映射、前置标记需已授权、预算前置预留、effectKey 只在进行中占用、锚点载荷版本化（v1 兼容并上报覆盖范围）、`inspectOnly` 只读检查 | CONTINUUM-AGENCY-COMPLETION-20260808 | contracts/kernel | controller/api/worker | no | yes | INTEGRATED | 同上 |
| `packages/controller/src/manual-candidate.ts` | source | 本机「所有者文本 → 待审候选」唯一计划构建器：verifyCaptureProposal 深校验、内容身份、重放识别、四事件原子批；命名空间由调用方冻结传入 | CONTINUUM-PRODUCT-ROUND-20260808 | contracts/domain/kernel/store | promote-simulation/capture-note | no | yes | UNIT_VERIFIED | CONTINUUM-BASELINE-20260808-152359-eaa640fd |
| `packages/controller/src/capture-note.ts` | source | `memory.note.capture` 计划：所有者直接写下的记忆，本机零消耗，落在 pending_review；身份含 workspace/scope/type/subject/claim/note | CONTINUUM-PRODUCT-ROUND-20260808 | manual-candidate/contracts | proposal-gate/api | no | yes | INTEGRATED | 同上 |
| `packages/controller/test/note-capture.test.ts` | test | 笔记 11 例：落在待审、证据绑定原话、无 Minds 审计行、重放不重复、不同内容不同身份、同主题碰撞、不同 scope 分离、golden 身份钉住、requestId 不入身份 | CONTINUUM-PRODUCT-ROUND-20260808 | controller | check | no | yes | UNIT_VERIFIED | 同上 |
| `packages/agency/README.md` | index | agency 包职责表、用量必须来自存储层预留计数的原因、已登记限制与测试入口 | CONTINUUM-PRODUCT-ROUND-20260808 | agency | developers | no | yes | evidence_aligned | 同上 |
| `apps/worker/README.md` | index | 重写：常驻进程说明、必需环境变量、为什么 Journal Anchor 不是可选的、尚未实现清单（此前误称本目录为不含代码的占位） | CONTINUUM-PRODUCT-ROUND-20260808 | worker | operators | no | yes | evidence_aligned | 同上 |

## CONTINUUM-BAZAAR-TRUST-LENS-20260808 增量登记

公开 Minds Bazaar 的只读候选能力尽调模块。变更前恢复点为
`CONTINUUM-TRUST-LENS-BASELINE-20260808-172235-c5be1ce5`；共同状态为
`LOCAL_OPERABLE_READONLY_CATALOG_VERIFIED`。`.agent-tmp/` 中的真实 GET 报告与截图
是可重建测试产物，不进入正式登记或备份。

| path | type | purpose | created_or_modified_by_task | dependencies | called_by | generated | editable | status | backup_reference |
|---|---|---|---|---|---|---|---|---|---|
| `packages/bazaar-trust-lens/README.md` | index | 产品定位、功能取舍、信任边界、CLI、文件地图与验证入口 | CONTINUUM-BAZAAR-TRUST-LENS-20260808 | ADR-005 / package source | users/developers | no | yes | evidence_aligned | CONTINUUM-TRUST-LENS-BASELINE-20260808-172235-c5be1ce5 |
| `packages/bazaar-trust-lens/package.json`、`tsconfig.json`、`tsconfig.build.json`、`vitest.config.ts` | config | ESM 出口、CLI bin、严格类型、声明构建与 Vitest inventory | CONTINUUM-BAZAAR-TRUST-LENS-20260808 | root toolchain | pnpm/check | no | yes | active | 同上 |
| `packages/bazaar-trust-lens/src/types.ts` | source | Candidate、证据、六维画像、Blast Radius、signals、报告与 delta 公共合同 | CONTINUUM-BAZAAR-TRUST-LENS-20260808 | TypeScript | all trust-lens modules | no | yes with tests | UNIT_VERIFIED | 同上 |
| `packages/bazaar-trust-lens/src/public-client.ts`、`src/normalize.ts` | source | 固定官方主机 GET-only 无凭据 transport；不可信目录对象的有界规范化、补齐与 list/detail 矛盾保留 | CONTINUUM-BAZAAR-TRUST-LENS-20260808 | fetch / types | CLI/analyzer | no | yes with tests | LIVE_READONLY_CATALOG_VERIFIED | 同上 |
| `packages/bazaar-trust-lens/src/analyze.ts` | source | 确定性六维能力、Blast Radius、六类 signals、透明度与 Observed/Inference/Unknown 账本 | CONTINUUM-BAZAAR-TRUST-LENS-20260808 | normalized candidate | CLI/report | no | yes with tests | UNIT_VERIFIED_LIVE_SMOKE | 同上 |
| `packages/bazaar-trust-lens/src/fingerprint.ts`、`src/diff.ts` | source | locale-independent observable-surface SHA-256、同候选两报告 delta 与保存报告防篡改解析 | CONTINUUM-BAZAAR-TRUST-LENS-20260808 | node:crypto / types | CLI/users | no | yes with tests | UNIT_VERIFIED_LIVE_UNCHANGED_DELTA | 同上 |
| `packages/bazaar-trust-lens/src/report.ts` | source | 文本、无脚本/无外部资源的响应式 HTML、delta 文本；catalog 数据统一转义 | CONTINUUM-BAZAAR-TRUST-LENS-20260808 | report contracts | CLI/browser | no | yes with tests | CHROME_DESKTOP_MOBILE_VERIFIED | 同上 |
| `packages/bazaar-trust-lens/src/cli.ts`、`src/index.ts` | executable/source | `search`、`inspect`、`diff` 实际入口与包公共出口；HTML/JSON 只写 stdout | CONTINUUM-BAZAAR-TRUST-LENS-20260808 | public client/analyzer/report | operator/pnpm bin | no | yes with tests | LOCAL_OPERABLE | 同上 |
| `packages/bazaar-trust-lens/test/fixtures.ts`、`test/*.test.ts` | test | transport、边界、误报、差异、篡改、HTML 注入/离线性、CLI 的 25 项回归 | CONTINUUM-BAZAAR-TRUST-LENS-20260808 | Vitest / package source | pnpm check | no | yes | 25_TESTS_PASSING | 同上 |
| `docs/adr/ADR-005-bazaar-trust-lens-boundary.md` | ADR | Candidate Due-Diligence 定位、证据修正、不变量、后续进入条件与恢复 | CONTINUUM-BAZAAR-TRUST-LENS-20260808 | official/public evidence + user attachment | architecture/reviews | no | owner-approved changes | accepted_v0.1 | 同上 |
| `scripts/check.ts` | executable | 将 trust-lens typecheck/test/build 接入根级顺序门禁 | CONTINUUM-BAZAAR-TRUST-LENS-20260808 | nested pnpm / package scripts | pnpm check | no | yes | INTEGRATED_491_TEST_GATE | 同上 |
| `pnpm-lock.yaml` | generated lock | 登记零依赖 workspace importer | CONTINUUM-BAZAAR-TRUST-LENS-20260808 | pnpm workspace | pnpm | yes | no, use pnpm | current | 同上 |
| `README.md`、`PROJECT_STRUCTURE.md`、`packages/README.md`、`docs/README.md`、`docs/ARCHITECTURE.md` | docs/maps | 模块入口、状态、独立数据流、权威边界和阅读路径 | CONTINUUM-BAZAAR-TRUST-LENS-20260808 | implementation/ADR | readers | no | yes | evidence_aligned | 同上 |
| `docs/CLAIMS.md`、`docs/LIMITATIONS.md`、`docs/TEST_REPORT.md`、`docs/IDEA_PROVENANCE.md` | evidence | 可证/不可证声明、残余限制、首轮失败与最终证据、所有者主张来源归属 | CONTINUUM-BAZAAR-TRUST-LENS-20260808 | tests/live read-only smoke/review | reports | no | evidence-controlled | current | 同上 |
| `docs/STATUS.md` | generated doc | 最终全绿根门禁的机器投影 | CONTINUUM-BAZAAR-TRUST-LENS-20260808 | status generator / pnpm check | readers | yes | no | generated_current | 同上 |
| `BACKUP_POLICY.md`、`BACKUP_MANIFEST.md` | policy/registry | 1604 文件 + live Schema v7 DB + 匹配 Anchor 的变更前恢复点与准确路径 | CONTINUUM-BAZAAR-TRUST-LENS-20260808 | external backup root | restore work | no | owner-approved / registry | VERIFIED | 同上 |
| `FILE_REGISTRY.md` | registry | 本节非生成文件增量登记 | CONTINUUM-BAZAAR-TRUST-LENS-20260808 | repository | task report | no | yes | active | 同上 |

## CONTINUUM-PERSONAL-TRUST-LENS-20260808 增量登记

在公开确定性报告之上增加选择性个人上下文、两步精确出站确认、专用 Minds
`explanation` 合同、SQLite v8 原子收据与 Continuity Desk 真实入口。变更前恢复点为
`CONTINUUM-PERSONAL-TRUST-LENS-BASELINE-20260808-200949-c3df34f8`，准确路径
`/Users/r/Backups/Continuum/Continuum（备份）__20260808-200949__CONTINUUM-PERSONAL-TRUST-LENS-20260808__c3df34f8`。

| path | type | purpose | created_or_modified_by_task | dependencies | called_by | generated | editable | status | backup_reference |
|---|---|---|---|---|---|---|---|---|---|
| `packages/contracts/src/trust-lens.ts`、`src/primitives.ts`、`src/index.ts` | contract/source | 选择性上下文、六维报告投影、固定解释 schema、引用边界、调用与解释收据、原子记录合同及 ID | CONTINUUM-PERSONAL-TRUST-LENS-20260808 | Zod / kernel identity | adapter/controller/storage/API | no | yes with tests | UNIT_VERIFIED | CONTINUUM-PERSONAL-TRUST-LENS-BASELINE-20260808-200949-c3df34f8 |
| `packages/contracts/test/trust-lens-boundaries.test.ts` | test | 六维唯一性、证据／上下文引用、候选／回执绑定和越界拒绝 | CONTINUUM-PERSONAL-TRUST-LENS-20260808 | contracts | pnpm check | no | yes | UNIT_VERIFIED | 同上 |
| `packages/minds-adapter/src/types.ts`、`src/adapter.ts` | source | 新增 `explanation` task、严格 JSON schema prompt、候选 fingerprint、证据和批准上下文引用复验 | CONTINUUM-PERSONAL-TRUST-LENS-20260808 | contracts / Minds port | PersonalTrustLens provider | no | yes with tests | CONTRACT_VERIFIED_OFFLINE | 同上 |
| `packages/minds-adapter/test/minds-adapter.test.ts` | test | 解释成功、出站审批、未知证据／未批准上下文引用与候选漂移拒绝 | CONTINUUM-PERSONAL-TRUST-LENS-20260808 | adapter fixtures | pnpm check | no | yes | UNIT_VERIFIED | 同上 |
| `packages/storage-sqlite/src/schema.ts`、`src/store.ts` | authority source | Schema v8 `trust_lens_explanations`、摘要／序列／审计双向开库校验、解释+COMPLETED 单事务提交、通用 completion 绕过拒绝、状态计数 | CONTINUUM-PERSONAL-TRUST-LENS-20260808 | contracts / node:sqlite / anchor | controller/API/store open | no | yes with migration review | LIVE_DB_V8_PAIR_VERIFIED | 同上 |
| `packages/storage-sqlite/test/trust-lens-store.test.ts` | test | 原子提交、绕过拒绝、错误回滚、重复提交、关闭重开和完整性复验 | CONTINUUM-PERSONAL-TRUST-LENS-20260808 | storage/contracts | pnpm check | no | yes | UNIT_VERIFIED | 同上 |
| `packages/controller/src/personal-trust-lens.ts`、`src/ids.ts`、`src/index.ts`、`package.json` | source/config | 公开检索／检查、active human-approved 上下文选择、字节预算、prepare 双哈希、再次取证、provider 绑定、原子提交、requestId 回放与 stale memory 标记 | CONTINUUM-PERSONAL-TRUST-LENS-20260808 | Bazaar package/contracts/adapter/storage | API/Web | no | yes with tests | INTEGRATED | 同上 |
| `packages/controller/test/personal-trust-lens.test.ts` | test | 零调用 prepare、越界记忆、候选漂移、哈希伪造、一次调用、回放、stale memory 与结构化边界 | CONTINUUM-PERSONAL-TRUST-LENS-20260808 | controller fixtures | pnpm check | no | yes | UNIT_VERIFIED | 同上 |
| `apps/api/src/server.ts`、`src/main.ts`、`package.json` | source/config | 公开 Bazaar GET、workspace prepare/explain/history、可选服务端 provider、同进程单调用、live preflight、精确悬空 interaction 恢复配置与状态外显 | CONTINUUM-PERSONAL-TRUST-LENS-20260808 | controller/adapter/store | Continuity Desk / operator | no | yes with tests | LOCAL_OPERABLE_LIVE_CALL_READY | 同上 |
| `apps/api/test/trust-lens-api.test.ts` | integration test | 真实 HTTP socket 上无 Key 降级、公开检索、prepare、配置 provider 的一次调用、SQLite 计数与同 requestId 零重复消费回放 | CONTINUUM-PERSONAL-TRUST-LENS-20260808 | API in-memory authority | pnpm check | no | yes | INTEGRATED_OFFLINE_PROVIDER | 同上 |
| `apps/web/index.html` | product UI | Continuity Desk 新增响应式 Trust Lens：搜索、候选、六维报告、证据／未知、记忆选择、临时上下文、精确出站清单、Ask Mind 与解释历史 | CONTINUUM-PERSONAL-TRUST-LENS-20260808 | loopback API | operator browser | no | yes | LOCAL_BROWSER_RUNTIME_VERIFIED_NO_KEY | 同上 |
| `packages/bazaar-trust-lens/src/analyze.ts`、`src/public-client.ts`、`test/normalize-analyze.test.ts`、`test/public-client.test.ts` | source/test | 真实 Animoca 候选暴露后的通用 action broker、OAuth 连接、声明／返回工具数矛盾与未知下游修正；保留读取型 POST 防误报；真实 Chrome 连接失败后为无副作用 GET 增加一次仅 network_error 重试 | CONTINUUM-PERSONAL-TRUST-LENS-20260808 | normalized public candidate / fixed public host | report/API/CLI | no | yes with tests | LIVE_PUBLIC_CANDIDATE_RECHECKED_AND_RETRY_VERIFIED | 同上 |
| `data/live/continuum.sqlite` | authority data | live Schema v7→v8 纯追加迁移；座席绑定 v1→v2 明确增加 `explanation`，原 8 条记忆事件保持；解释记录仍为 0 | CONTINUUM-PERSONAL-TRUST-LENS-20260808 | matching external anchor | local API/CLI | no | no direct editing | LIVE_PAIR_VERIFIED_ZERO_EXPLANATIONS | 同上 |
| `docs/adr/ADR-006-personal-trust-lens-explanation.md`、`docs/adr/ADR-005-bazaar-trust-lens-boundary.md` | ADR | 确定性报告优先、选择性个人上下文、真实 explanation、无 Equip、原子收据、凭据和故障恢复决定 | CONTINUUM-PERSONAL-TRUST-LENS-20260808 | user claim + official Minds contracts + implementation | architecture/review | no | owner-approved changes | ACCEPTED_IMPLEMENTED_LIVE_CALL_PENDING | 同上 |
| `README.md`、`PROJECT_STRUCTURE.md`、`packages/README.md`、`apps/api/README.md`、`apps/desktop/README.md`、`docs/README.md`、`docs/ARCHITECTURE.md` | docs/maps | v8 架构、真实入口、默认无 Key 降级、桌面秘密边界、恢复配置与阅读地图 | CONTINUUM-PERSONAL-TRUST-LENS-20260808 | code/ADR | users/operators/developers | no | yes | evidence_aligned | 同上 |
| `docs/CLAIMS.md`、`docs/LIMITATIONS.md`、`docs/TEST_REPORT.md`、`docs/IDEA_PROVENANCE.md` | evidence | 可证／不可证、真实候选误分类发现、live public 浏览器证据、凭据阻塞、残余风险与主张归属 | CONTINUUM-PERSONAL-TRUST-LENS-20260808 | tests/runtime/self-review | reports | no | evidence-controlled | current | 同上 |
| `pnpm-lock.yaml`、`scripts/check.ts` | generated lock/source | 新包 importer 与根级顺序门禁接线 | CONTINUUM-PERSONAL-TRUST-LENS-20260808 | workspace toolchain | pnpm/check | mixed | lock only via pnpm / script editable | current | 同上 |
| `BACKUP_POLICY.md`、`BACKUP_MANIFEST.md` | policy/registry | 1750 文件 + live Schema v7 DB + 匹配 Anchor 的任务前恢复点、清单、哈希与成对恢复方法 | CONTINUUM-PERSONAL-TRUST-LENS-20260808 | external backup root | restore work | no | owner-approved / registry | VERIFIED | 同上 |
| `docs/STATUS.md` | generated doc | 最终根门禁的机器投影；只能由 `status:generate` 在真实检查后更新 | CONTINUUM-PERSONAL-TRUST-LENS-20260808 | pnpm check output | readers | yes | no | GENERATED_CURRENT_331_PATHS_642_TESTS | 同上 |
| `FILE_REGISTRY.md` | registry | 本节非生成文件增量登记 | CONTINUUM-PERSONAL-TRUST-LENS-20260808 | repository | task report | no | yes | active | 同上 |

## CONTINUUM-SECRET-CHANNEL-MULTIPROVIDER-20260809 增量登记

Codex／Claude Code 共用的不可见 Keychain API 执行通道。变更前恢复点为
`CONTINUUM-SECRET-CHANNEL-BASELINE-20260809-002351-00627311`；它包含当时完整
脏工作树、已安装运行时、Codex/Claude MCP 片段与 ACL 元数据，不含任何
Key 值。当前只有 Minds 是真实 provider；新 API 需先加入审计过的编译期定义。

| path | type | purpose | created_or_modified_by_task | dependencies | called_by | generated | editable | status | backup_reference |
|---|---|---|---|---|---|---|---|---|---|
| `apps/secret-broker/README.md`、`package.json`、`tsconfig*.json`、`vitest.config.ts` | index/config | 最小组件地图、provider 接入流程、包命令与严格 TS/Vitest 配置 | CONTINUUM-SECRET-CHANNEL-MULTIPROVIDER-20260809 | root toolchain/macOS | developers/check | no | yes | CURRENT | CONTINUUM-SECRET-CHANNEL-BASELINE-20260809-002351-00627311 |
| `apps/secret-broker/native/SecretBroker.swift` | native source | 编译期 provider/operation、读 Key、固定 HTTPS 路由、全参数预检、拒绝 redirect/proxy、限速/并发、值与字段名降敏和最小审计 | CONTINUUM-SECRET-CHANNEL-MULTIPROVIDER-20260809 | Foundation/Security/Darwin | LaunchAgent | no | yes with native/live tests | MINDS_GET_LIVE_200_VERIFIED | 同上 |
| `apps/secret-broker/native/KeychainACLManager.swift` | native maintenance source | 不读秘密；把每个 secret-read ACL 的可信应用精确替换为已安装 Broker，零 prompt selector 允许重复自主读 | CONTINUUM-SECRET-CHANNEL-MULTIPROVIDER-20260809 | deprecated Keychain ACL API | owner-authorized install/upgrade | no | yes with native prompt/metadata gate | ACL_REBOUND_AND_VERIFIED | 同上 |
| `apps/secret-broker/launchd/com.continuum.secret-broker.plist.template` | launch config | RunAtLoad + KeepAlive 常驻恢复、固定 Broker/Socket、严格 Umask 与最小日志 | CONTINUUM-SECRET-CHANNEL-MULTIPROVIDER-20260809 | installed broker | launchd | no | yes | CLEAN_EXIT_RESTART_VERIFIED | 同上 |
| `apps/secret-broker/src/channel.ts`、`src/cli.ts`、`src/mcp-server.ts` | source/executable | 合并协议、降敏、只读 Shell 兼容入口和两项通用 MCP 工具；启动前连接可有界重试，已连接请求绝不重放 | CONTINUUM-SECRET-CHANNEL-MULTIPROVIDER-20260809 / CONTINUUM-SECRET-BROKER-CLI-REPAIR-20260809 | node:net/crypto/readline | Shell/Codex/Claude | no | yes with tests | 3_SOURCE_FILES_3_INSTALLED_JS | CONTINUUM-SECRET-BROKER-CLI-BASELINE-20260809-141113-c9f63f9c |
| `apps/secret-broker/test/secret-broker-client.test.ts`、`test/native-policy.test.ts` | test | 协议绑定、值/字段名凭据降敏、Key 暴露 fail-closed、两工具 inventory、启动等待、恶意路由、CLI 只读映射、任意进程拒绝、ACL 不变量与单次审计行写入 | CONTINUUM-SECRET-CHANNEL-MULTIPROVIDER-20260809 / CONTINUUM-SECRET-BROKER-CLI-REPAIR-20260809 | Vitest/source | pnpm check | no | yes | 15_TESTS_PASSING | CONTINUUM-SECRET-BROKER-CLI-BASELINE-20260809-141113-c9f63f9c |
| `scripts/build-secret-broker.ts` | executable | Swift 优化构建、hardened-runtime ad-hoc 签名、签名验证和无 Key/无网络自检 | CONTINUUM-SECRET-CHANNEL-MULTIPROVIDER-20260809 | Xcode/Swift/codesign | pnpm/check/operator | no | yes | BUILD_SELF_TEST_PASS | 同上 |
| `scripts/install-secret-broker.ts` | executable | 原子安装两个原生产物、三个 JS、`continuum-minds` 与受限 `with-minds-keychain`；精确清理旧生成客户端 | CONTINUUM-SECRET-CHANNEL-MULTIPROVIDER-20260809 / CONTINUUM-SECRET-BROKER-CLI-REPAIR-20260809 | build artifacts/user Library | operator | no | yes | HOST_REINSTALLED_NO_KEYCHAIN_MUTATION | CONTINUUM-SECRET-BROKER-CLI-BASELINE-20260809-141113-c9f63f9c |
| `scripts/verify-secret-broker.ts` | executable | 权限、签名、Socket、ACL、Codex/Claude/Shell 连接、任意进程拒绝、双恶意请求预拒绝、日志/进程环境泄漏门 | CONTINUUM-SECRET-CHANNEL-MULTIPROVIDER-20260809 / CONTINUUM-SECRET-BROKER-CLI-REPAIR-20260809 | installed host/security metadata | operator | no | yes | LIVE_GATE_PASS | CONTINUUM-SECRET-BROKER-CLI-BASELINE-20260809-141113-c9f63f9c |
| `package.json`、`pnpm-lock.yaml`、`scripts/check.ts`、`scripts/verify-project-structure.ts` | config/generated/source | workspace importer、build/install/verify 命令、根门与关键路径 | CONTINUUM-SECRET-CHANNEL-MULTIPROVIDER-20260809 | pnpm/root checks | CI/operator | mixed | lock via pnpm; scripts editable | INTEGRATED | 同上 |
| `docs/adr/ADR-007-agent-opaque-keychain-broker.md` | ADR | 用户授权、多 provider 安全模型、OS/进程边界、精简、恢复与不过度声称 | CONTINUUM-SECRET-CHANNEL-MULTIPROVIDER-20260809 | user decision/implementation | architecture/security review | no | owner-approved changes | ACCEPTED_IMPLEMENTED_LIVE_VERIFIED | 同上 |
| `README.md`、`PROJECT_STRUCTURE.md`、`apps/README.md`、`scripts/README.md`、`docs/README.md`、`docs/ARCHITECTURE.md` | docs/maps | Keychain API Channel 阅读入口、组件路径、验证命令与付费边界 | CONTINUUM-SECRET-CHANNEL-MULTIPROVIDER-20260809 | implementation/ADR | users/operators/developers | no | yes | EVIDENCE_ALIGNED | 同上 |
| `docs/CLAIMS.md`、`docs/LIMITATIONS.md`、`docs/TEST_REPORT.md` | evidence | 可证主张、同用户/旧 API/内存清零局限、首轮失败、修复与实调证据 | CONTINUUM-SECRET-CHANNEL-MULTIPROVIDER-20260809 | tests/ACL metadata/live GET | reports | no | evidence-controlled | CURRENT | 同上 |
| `BACKUP_POLICY.md`、`BACKUP_MANIFEST.md` | policy/registry | 1887 项目文件、匹配 Anchor、宿主运行时、两端 MCP 和 1 个 ACL metadata 的无 Key 恢复点 | CONTINUUM-SECRET-CHANNEL-MULTIPROVIDER-20260809 | external backup root | restore work | no | owner-approved/registry | VERIFIED | 同上 |
| `FILE_REGISTRY.md` | registry | 本节非生成文件增量登记 | CONTINUUM-SECRET-CHANNEL-MULTIPROVIDER-20260809 | repository | task report | no | yes | active | 同上 |

### Secret Broker CLI 修复补记（2026-08-09）

真实根因是多 provider 精简时有意移除了旧 CLI 源码/构建物，安装器也清理
`client/cli.js`，但宿主 `minds` wrapper 仍引用该旧路径。修复只增加一个复用
`channel.ts` 的源码型只读 CLI，并把 build/install/verify 与兼容 wrapper 纳入同一
路径；未新增第二套 Broker、未恢复环境变量注入、未修改 Keychain 条目或 ACL。

## CONTINUUM-COMPLETION-AUDIT-20260809 增量登记

完成既有本地构建后，对代码整洁、Workspace 隔离、回执授权、Socket 输入、测试
隔离、Web 可访问性和 live Schema 迁移执行闭环修复。变更前恢复点为
`CONTINUUM-COMPLETION-AUDIT-BASELINE-20260809-200844-1b436750`；`.agent-tmp/` 中的
UI DB、Anchor 与运行探针是可重建测试产物，不进入正式登记。

| path | type | purpose | created_or_modified_by_task | dependencies | called_by | generated | editable | status | backup_reference |
|---|---|---|---|---|---|---|---|---|---|
| `packages/storage-sqlite/src/schema.ts`、`src/store.ts` | authority source | Schema v9 Workspace-scoped agency 投影；capability-bound agency/action/impact 回执；pre-effect reservation 授权；动态状态表白名单 | CONTINUUM-COMPLETION-AUDIT-20260809 | contracts/kernel/node:sqlite/v2 Anchor | controller/API/worker | no | yes with migration review | LIVE_DB_V9_PAIR_VERIFIED | CONTINUUM-COMPLETION-AUDIT-BASELINE-20260809-200844-1b436750 |
| `packages/storage-sqlite/test/agency-store.test.ts`、`test/principal-tables.test.ts` | test | 跨 Workspace 同 recordId、v6／v7／v8→v9 权威不变、回执能力绑定、pre-effect proposal/capability 与清理后的严格类型回归 | CONTINUUM-COMPLETION-AUDIT-20260809 | storage/contracts | pnpm check | no | yes | 64_STORAGE_TESTS_PASSING | 同上 |
| `packages/controller/src/agency-declarations.ts`、`src/proposal-gate.ts`、`test/action-plane.test.ts` | source/test | Workspace-scoped agency 读取、production-like pre-effect marker 路径与动作回归 | CONTINUUM-COMPLETION-AUDIT-20260809 | store/contracts/agency | API/worker/check | no | yes with tests | 164_CONTROLLER_TESTS_PASSING | 同上 |
| `apps/api/src/server.ts` | source | agency 查询显式绑定默认 Workspace；与 v9 getter 合同一致 | CONTINUUM-COMPLETION-AUDIT-20260809 | controller/store | Web/API clients | no | yes with tests | LOCAL_OPERABLE | 同上 |
| `apps/secret-broker/src/channel.ts`、`src/mcp-server.ts`、`test/secret-broker-client.test.ts` | source/test | 32 KiB 请求在 Socket 连接前／stdio 有界字节流中失败关闭，超限行不被累积且下一合法行可恢复，并清理死符号 | CONTINUUM-COMPLETION-AUDIT-20260809 | node:net/stdin | Shell/Codex/Claude | no | yes with tests | 17_TESTS_PASSING_OFFLINE | 同上 |
| `packages/bazaar-trust-lens/src/diff.ts`、`packages/minds-adapter/src/types.ts` | source | 删除未使用 import／类型，满足根严格 unused 门 | CONTINUUM-COMPLETION-AUDIT-20260809 | package contracts | package builds | no | yes | TYPECHECK_PASS | 同上 |
| `tsconfig.base.json` | config | 全仓库启用 `noUnusedLocals` 与 `noUnusedParameters` | CONTINUUM-COMPLETION-AUDIT-20260809 | TypeScript | all workspaces | no | yes | 12_WORKSPACES_TYPECHECK_PASS | 同上 |
| `tests/desktop-launcher.test.ts` | test | 用 test-owned ephemeral TCP guard 取代固定端口探测，隔离无关本机进程 | CONTINUUM-COMPLETION-AUDIT-20260809 | Node TCP / launcher fixture | root check | no | yes | 6_TESTS_PASSING | 同上 |
| `apps/web/index.html`、`tests/web-accessibility.test.ts`、`tests/README.md` | UI/test/index | standalone select accessible name、语言与 landmark 回归；隔离浏览器验证桌面／390px 无溢出 | CONTINUUM-COMPLETION-AUDIT-20260809 | loopback API / Node test | operator/root check | no | yes | LOCAL_BROWSER_FLOW_VERIFIED | 同上 |
| `data/live/continuum.sqlite` | authority data | live v8→v9 仅重建 agency 投影；16 张受保护表摘要与 v2 Anchor heads digest 不变 | CONTINUUM-COMPLETION-AUDIT-20260809 | matching external Anchor | local API/CLI | no | no direct editing | LIVE_PAIR_VERIFIED_V9 | 同上 |
| `README.md`、`PROJECT_STRUCTURE.md`、`packages/storage-sqlite/README.md`、`docs/ARCHITECTURE.md`、`docs/INVARIANTS.md`、`docs/CLAIMS.md`、`docs/LIMITATIONS.md`、`docs/TEST_REPORT.md` | docs/maps/evidence | v9、v2 Anchor、修复、残余边界、测试与迁移证据对齐 | CONTINUUM-COMPLETION-AUDIT-20260809 | implementation/runtime evidence | readers/reviewers | no | evidence-controlled | CURRENT | 同上 |
| `docs/STATUS.md` | generated doc | 最终真实根门禁投影：259 paths / 529 tests | CONTINUUM-COMPLETION-AUDIT-20260809 | status generator / pnpm check | readers | yes | no | GENERATED_CURRENT | 同上 |
| `BACKUP_POLICY.md`、`BACKUP_MANIFEST.md` | policy/registry | 1950 文件 + live v8 DB + 匹配 v2 Anchor 的变更前恢复点、哈希、权限与成对恢复说明 | CONTINUUM-COMPLETION-AUDIT-20260809 | external backup root | restore work | no | owner-approved / registry | VERIFIED | 同上 |
| `FILE_REGISTRY.md` | registry | 本节非生成正式文件增量登记 | CONTINUUM-COMPLETION-AUDIT-20260809 | repository | task report | no | yes | active | 同上 |

## CONTINUUM-COLOPHON-MVP-20260809 增量登记

唯一产品主线 `Continuum Colophon — Verifiable Lineage for Persistent Minds` 的本地
MVP。Contribution Airlock 内嵌在 Colophon 中；本轮没有真实 Minds 调用、Cognition、
Circle/Equip、付款、发布或外部写入。变更前恢复点为
`CONTINUUM-COLOPHON-MVP-BASELINE-20260809-234236-3f7bfd8e`，准确路径
`/Users/r/Backups/Continuum/Continuum（备份）__20260809-234236__CONTINUUM-COLOPHON-MVP-20260809__3f7bfd8e`。

| path | type | purpose | created_or_modified_by_task | dependencies | called_by | generated | editable | status | backup_reference |
|---|---|---|---|---|---|---|---|---|---|
| `packages/contracts/src/colophon.ts`、`src/primitives.ts`、`src/proposal.ts`、`src/index.ts` | contract/source | Colophon Project/Artifact/Capsule/Receipt/Contribution/Derivation/Dispute/Recall/Event/Projection 合同、ID 与 lineage authority capability domain | CONTINUUM-COLOPHON-MVP-20260809 | Zod / kernel identifiers | colophon/controller/storage/API | no | yes with tests | UNIT_VERIFIED | CONTINUUM-COLOPHON-MVP-BASELINE-20260809-234236-3f7bfd8e |
| `packages/contracts/test/colophon-boundaries.test.ts` | test | Literal claim boundary、Workspace/Project 嵌套范围、Capsule/Receipt/Contribution 与非法升级负向测试 | CONTINUUM-COLOPHON-MVP-20260809 | contracts | pnpm check | no | yes | UNIT_VERIFIED | 同上 |
| `packages/colophon/README.md`、`package.json`、`tsconfig.json`、`tsconfig.build.json`、`vitest.config.ts` | package/index/config | 内嵌 Contribution Airlock 包边界、命令与严格 TS/Vitest 配置 | CONTINUUM-COLOPHON-MVP-20260809 | contracts/kernel | developers/check | no | yes | INTEGRATED_IN_ROOT_GATE | 同上 |
| `packages/colophon/src/index.ts`、`src/lineage.ts` | source | Artifact/Context/Capsule 摘要、单调收窄、Disclosure Receipt 校验、谱系 seal/reduce/replay、recall 分类 | CONTINUUM-COLOPHON-MVP-20260809 | contracts/kernel | controller/storage | no | yes with tests | UNIT_VERIFIED | 同上 |
| `packages/colophon/test/lineage.test.ts` | test | 正常流、私有上下文新增/变形/遗漏排除/复活拒绝、篡改/断链/状态机与四类 recall | CONTINUUM-COLOPHON-MVP-20260809 | colophon | pnpm check | no | yes | UNIT_VERIFIED | 同上 |
| `packages/storage-sqlite/src/schema.ts`、`src/store.ts`、`package.json`、`vitest.config.ts` | authority source/config | Schema v10 Colophon 只追加权威、Workspace-scoped 投影、Gate Receipt 双向配对、Anchor v2 head、v9→v10 迁移与状态计数 | CONTINUUM-COLOPHON-MVP-20260809 | contracts/colophon/kernel/node:sqlite | controller/API/store open | no | yes with migration review | LIVE_DB_V10_PAIR_VERIFIED | 同上 |
| `packages/storage-sqlite/test/colophon-store.test.ts`、`test/agency-store.test.ts`、`test/principal-tables.test.ts` | test | 多事件原子提交、authorizer/trigger、重建/重开、篡改/断链/孤儿配对、v9→v10 与相邻回归 | CONTINUUM-COLOPHON-MVP-20260809 | storage/contracts | pnpm check | no | yes | UNIT_VERIFIED | 同上 |
| `packages/controller/src/colophon-controller.ts`、`src/capabilities.ts`、`src/proposal-gate.ts`、`src/ids.ts`、`src/index.ts`、`package.json`、`vitest.config.ts` | source/config | 模型外 Capsule preview、9 个 human-only 高风险计划、Project Slice/展示摘要绑定与原子 dispatch | CONTINUUM-COLOPHON-MVP-20260809 | contracts/colophon/storage/gate | API/Web | no | yes with tests | INTEGRATED | 同上 |
| `packages/controller/test/colophon-controller.test.ts`、`test/action-plane.test.ts`、`test/proposal-gate.test.ts` | test | 完整项目流、preview 0 写入、单调收窄前置拒绝、actor/TTL/hash/state drift 与相邻 Gate 回归 | CONTINUUM-COLOPHON-MVP-20260809 | controller fixtures | pnpm check | no | yes | UNIT_VERIFIED | 同上 |
| `apps/api/src/server.ts`、`src/main.ts`、`package.json` | source/config | Workspace-scoped Colophon GET、0 写入 preview、有界易失 prepare、跨 Workspace/摘要/TTL/状态重验 execute 与零外部效果响应 | CONTINUUM-COLOPHON-MVP-20260809 | controller/store | Creator Web/operator | no | yes with tests | LOCAL_OPERABLE | 同上 |
| `apps/api/test/colophon-api.test.ts` | integration test | 真实 HTTP socket 上创建、交接回执、贡献/派生、审批、边界、发布观察、recall、争议、一次性执行与跨 Workspace 拒绝 | CONTINUUM-COLOPHON-MVP-20260809 | API in-memory authority | pnpm check | no | yes | INTEGRATED_LOCAL | 同上 |
| `apps/web/index.html` | product UI | editorial Creator Colophon Page；真实 API 的项目、Capsule、贡献、审批、边界、争议、发布观察和 recall 流；保留 Continuity Desk | CONTINUUM-COLOPHON-MVP-20260809 | loopback API | operator browser | no | yes | LOCAL_BROWSER_FLOW_VERIFIED | 同上 |
| `tests/web-accessibility.test.ts` | root test | Colophon landmark/dialog/表单标签、Provider unknown、法律 claim boundary、隐藏状态与原有 Desk 回归 | CONTINUUM-COLOPHON-MVP-20260809 | static HTML | pnpm check | no | yes | ROOT_VERIFIED | 同上 |
| `docs/adr/ADR-008-continuum-colophon.md` | ADR | 唯一产品主线、Airlock 内嵌、冻结合同、状态机、claim/Provider/外部效果边界与实现映射 | CONTINUUM-COLOPHON-MVP-20260809 | owner materials/implementation | architecture/review | no | owner-approved changes | ACCEPTED_LOCALLY_IMPLEMENTED | 同上 |
| `docs/COLOPHON_TRACEABILITY.md` | traceability | COL-001—012 从用户目标到架构、实现、运行路径、验证与证据等级 | CONTINUUM-COLOPHON-MVP-20260809 | ADR/code/tests | review/report | no | evidence-controlled | CURRENT | 同上 |
| `README.md`、`PROJECT_STRUCTURE.md`、`packages/README.md`、`apps/README.md`、`apps/web/README.md`、`apps/api/README.md`、`apps/desktop/README.md`、`packages/storage-sqlite/README.md`、`scripts/README.md`、`tests/README.md`、`docs/README.md`、`docs/ARCHITECTURE.md`、`docs/DEMO.md` | docs/maps | Colophon 产品定位、Schema v10、组件/入口/数据/运行/测试与阅读地图 | CONTINUUM-COLOPHON-MVP-20260809 | implementation/ADR | users/operators/developers | no | yes | EVIDENCE_ALIGNED | 同上 |
| `docs/INVARIANTS.md`、`docs/IDEA_PROVENANCE.md`、`docs/CLAIMS.md`、`docs/LIMITATIONS.md`、`docs/TEST_REPORT.md` | policy/evidence | Colophon 可测试不变量、创意来源、当前可证/不可证、缺陷与修复、浏览器/迁移/根门证据、未验证范围和残余风险 | CONTINUUM-COLOPHON-MVP-20260809 | ADR/tests/runtime/self-review | implementation/reports | no | evidence-controlled | CURRENT | 同上 |
| `docs/CAPABILITIES.md`、`docs/STATUS.md` | generated docs | 9 个 Colophon 能力的 typed registry 投影与最终根门机器投影 | CONTINUUM-COLOPHON-MVP-20260809 | generators/current check | readers | yes | no | GENERATED_CURRENT_AFTER_FINAL_CHECK | 同上 |
| `package.json`、`pnpm-lock.yaml`、`tsconfig.base.json`、`scripts/check.ts`、`scripts/verify-project-structure.ts` | config/lock/source | workspace importer/路径、Colophon 根级 dependency order、关键路径失败关闭 | CONTINUUM-COLOPHON-MVP-20260809 | pnpm/TypeScript/Node | build/check | mixed | lock via pnpm; scripts/config editable | INTEGRATED | 同上 |
| `data/live/continuum.sqlite` | authority data | live v9→v10 纯追加迁移；新 Colophon 日志/投影为空，既有权威行保持，匹配外部 v2 Anchor | CONTINUUM-COLOPHON-MVP-20260809 | matching external Anchor | local API/CLI | no | no direct editing | LIVE_PAIR_VERIFIED_V10_ZERO_COLOPHON_EVENTS | 同上 |
| `BACKUP_POLICY.md`、`BACKUP_MANIFEST.md` | policy/registry | 2003 项目文件 + live Schema v9 DB + 匹配 Anchor 的任务前恢复点、哈希、权限与成对恢复说明 | CONTINUUM-COLOPHON-MVP-20260809 | external backup root | restore work | no | owner-approved/registry | VERIFIED | 同上 |
| `FILE_REGISTRY.md` | registry | 本节非生成正式文件增量登记 | CONTINUUM-COLOPHON-MVP-20260809 | repository | task report | no | yes | active | 同上 |

## CONTINUUM-COLOPHON-SEAL-SPEC-20260810 增量登记

项目所有者裁决用 `Countersigned, Transparency-Anchored, Claim-Scoped
Lineage Attestation` 替换 Colophon 面向外部的运营方中心信任核心，同时保留
Claim Compiler、Proof Airlock、Audience Binding、Metadata Leakage Report 和
Non-claims。本轮只冻结候选安全/证据规范与具名独立审查包；依用户裁决，
不在密码学审查前实现或声明生产 Seal。

变更前恢复点为
`CONTINUUM-COLOPHON-SEAL-SPEC-BASELINE-20260810-122807-9f593498`，准确路径为
`/Users/r/Backups/Continuum/Continuum（备份）__20260810-122807__CONTINUUM-COLOPHON-SEAL-SPEC-20260810__9f593498`。

| path | type | purpose | created_or_modified_by_task | dependencies | called_by | generated | editable | status | backup_reference |
|---|---|---|---|---|---|---|---|---|---|
| `docs/COLOPHON_SEAL_SECURITY_AND_EVIDENCE_SPEC.md` | security/evidence specification | 冻结 Threat Model、Controller Observation、Canonical Claim、Signer Authority、WebAuthn/COSE 候选、A0–A4、每作品树/Checkpoint/Anchor Slot、Supersession/Status、Proof Airlock、Bundle/Verifier、密钥周期、隐私与 28 类向量 | CONTINUUM-COLOPHON-SEAL-SPEC-20260810 | owner ruling / RFC 9943, 9942, 9162, 3161 / WebAuthn L3 | named independent crypto reviewer / future implementation | no | only by versioned reviewed change | CANDIDATE_FROZEN_SHA256_D40525A3 | CONTINUUM-COLOPHON-SEAL-SPEC-BASELINE-20260810-122807-9f593498 |
| `docs/COLOPHON_SEAL_CRYPTO_REVIEW_PACKET.md` | review packet | 绑定规范 v0.1.0 精确 SHA-256，规定独立性、必审范围、10 个必答问题、Finding 结构与允许 Verdict | CONTINUUM-COLOPHON-SEAL-SPEC-20260810 | exact spec bytes / primary standards | named independent crypto reviewer | no | update whenever reviewed digest changes | READY_FOR_NAMED_REVIEW_REVIEW_NOT_PERFORMED | 同上 |
| `docs/adr/ADR-009-colophon-seal-trust-core.md` | ADR | 记录产品方向已裁决、安全性仍是候选，以及规范→独立审查→实现的门禁 | CONTINUUM-COLOPHON-SEAL-SPEC-20260810 | owner ruling / spec | architecture/review | no | owner decision plus reviewed amendments | ACCEPTED_DIRECTION_SECURITY_CANDIDATE | 同上 |
| `docs/adr/ADR-008-continuum-colophon.md` | ADR amendment | 将现有 Colophon 实现明确限定为 MVP；Gate 不是交易对手签名，本地 Anchor 不是独立收据 | CONTINUUM-COLOPHON-SEAL-SPEC-20260810 | ADR-009 / implemented MVP | architecture/review | no | owner-approved changes | MVP_TRUST_BOUNDARY_NARROWED | 同上 |
| `docs/ARCHITECTURE.md`、`docs/INVARIANTS.md`、`docs/COLOPHON_TRACEABILITY.md` | architecture/policy/traceability | 加入 Seal 候选数据流、六条防升格不变量与 SEAL-001—008 实现/审查追溯 | CONTINUUM-COLOPHON-SEAL-SPEC-20260810 | ADR-008/009 / spec / current runtime | implementation/review/report | no | evidence-controlled | CANDIDATE_BOUNDARY_TRACED | 同上 |
| `docs/CLAIMS.md`、`docs/LIMITATIONS.md`、`docs/IDEA_PROVENANCE.md` | evidence/provenance | 分开 MVP 当前可证能力与 Seal 候选；记录 Gate/Anchor/WebAuthn/SCITT/Status/隐私限制及创意来源 | CONTINUUM-COLOPHON-SEAL-SPEC-20260810 | runtime evidence / owner ruling / primary standards | readers/reviewers | no | evidence-controlled | NO_PRODUCTION_SECURITY_CLAIM | 同上 |
| `README.md`、`PROJECT_STRUCTURE.md`、`docs/README.md`、`docs/DEMO.md` | guide/map/demo boundary | 增加 Seal 规范/审查包阅读路径，明确无新运行 package，旧本地演示不产生 Seal 证据 | CONTINUUM-COLOPHON-SEAL-SPEC-20260810 | spec / ADRs / current runtime | users/operators/developers | no | yes | EVIDENCE_ALIGNED | 同上 |
| `apps/web/README.md`、`apps/api/README.md`、`packages/colophon/README.md` | component boundary docs | 防止展示 HTML、本地 API 和 lineage `seal` 哈希封装冒充 Trusted Verifier、共同签名或透明度收据 | CONTINUUM-COLOPHON-SEAL-SPEC-20260810 | current MVP / ADR-009 | developers/reviewers | no | yes | MVP_SEAL_NAME_COLLISION_DISAMBIGUATED | 同上 |
| `tests/colophon-seal-spec.test.ts`、`tests/README.md` | root policy test/index | 硬绑候选状态、承重章节、A0–A4、逐属性结果、Non-claims、MVP 防冒充、Verifier 分离、一手引用和审查包 Digest | CONTINUUM-COLOPHON-SEAL-SPEC-20260810 | specification/docs / node:test | root check | no | yes with spec version changes | ROOT_VERIFIED_CURRENT_8_OF_8 | 同上 |
| `scripts/verify-project-structure.ts` | structural gate | 将规范、ADR、追溯、审查包与专用测试加入关键启动路径 | CONTINUUM-COLOPHON-SEAL-SPEC-20260810 | Git inventory / filesystem | pnpm check | no | yes | ROOT_VERIFIED_331_PATHS_61_CRITICAL | 同上 |
| `docs/TEST_REPORT.md` | test evidence | 记录规范首轮失败、修复、定向/根级回归、数据对未变与未做独立审查 | CONTINUUM-COLOPHON-SEAL-SPEC-20260810 | actual commands/results | final report | no | evidence-controlled | CURRENT_THROUGH_ASSURANCE_V0_2 | 同上 |
| `BACKUP_POLICY.md`、`BACKUP_MANIFEST.md` | policy/registry | 2100 文件 + live Schema v10 DB + 匹配 v2 Anchor 的已验证变更前恢复点；明确排除秘密 | CONTINUUM-COLOPHON-SEAL-SPEC-20260810 | external backup root / manifests | restore work | no | owner-approved / registry | VERIFIED | 同上 |
| `FILE_REGISTRY.md` | registry | 本任务非生成文件增量登记 | CONTINUUM-COLOPHON-SEAL-SPEC-20260810 | repository / task evidence | task report | no | yes | ACTIVE | 同上 |
| `docs/STATUS.md` | generated evidence | 最终根门数量与时间投影；只允许 `status:generate` 在完整门禁后更新 | CONTINUUM-COLOPHON-SEAL-SPEC-20260810 | actual `pnpm check` output | readers | yes | no | GENERATED_CURRENT_331_PATHS_642_TESTS | 同上 |

## CONTINUUM-COLOPHON-SEAL-IMPLEMENTATION-20260810 增量登记

依项目所有者的新顺序，本轮在 Continuum 内先完成实验 Profile 的真实实现和同主体
对抗性审查，再生成可交给具名独立审查人的精确源码摘要包。实现不调用真实 Minds，
不读取 API Key，不产生 Cognition、付款、消息、发布、部署或外部系统写入；live v10
数据库和仓库外 Anchor 仅在最终阶段以只读方式校验，绝不由 Schema v11 Store 打开。

变更前恢复点为
`CONTINUUM-COLOPHON-SEAL-IMPLEMENTATION-BASELINE-20260810-130858-9cb6cac5`，准确路径为
`/Users/r/Backups/Continuum/Continuum（备份）__20260810-130858__CONTINUUM-COLOPHON-SEAL-IMPLEMENTATION-20260810__9cb6cac5`。

| path | type | purpose | created_or_modified_by_task | dependencies | called_by | generated | editable | status | backup_reference |
|---|---|---|---|---|---|---|---|---|---|
| `packages/colophon-seal/package.json`、`tsconfig.json`、`tsconfig.build.json`、`vitest.config.ts`、`README.md` | package/config/index | 实验 Profile 的第一方包边界、命令、非生产声明与严格 TS/Vitest 配置 | CONTINUUM-COLOPHON-SEAL-IMPLEMENTATION-20260810 | Node crypto / Zod | verifier/controller/root gate | no | yes with review | LOCAL_EXPERIMENTAL | CONTINUUM-COLOPHON-SEAL-IMPLEMENTATION-BASELINE-20260810-130858-9cb6cac5 |
| `packages/colophon-seal/src/*.ts` | security/source | canonical JSON、安全整数、域分离与长度框架、salted commitment、Ed25519 实验凭据、角色/主体策略、RFC 9162 风格 Merkle、Checkpoint/Receipt/Status、Bundle 编译与逐属性 verifier | CONTINUUM-COLOPHON-SEAL-IMPLEMENTATION-20260810 | package config / external Trust Store input | CLI/controller/API | no | yes only with vectors and digest refresh | WRITTEN_COMPILES_UNIT_VERIFIED | 同上 |
| `packages/colophon-seal/test/*.test.ts` | security/vector tests | 正向 A0–A4、双主体、阈值、规范字节、篡改、错误 proof、过期/撤销/妥协、状态链、泄漏报告重算、资源上限与 failure-result 回归 | CONTINUUM-COLOPHON-SEAL-IMPLEMENTATION-20260810 | colophon-seal | root gate | no | yes | 32_TARGETED_TESTS_PASS | 同上 |
| `apps/colophon-verifier/package.json`、`tsconfig.json`、`tsconfig.build.json`、`vitest.config.ts`、`README.md` | app/config/index | 与 API 分进程的本地离线 verifier，明确共享核心包所以不是独立实现/审查 | CONTINUUM-COLOPHON-SEAL-IMPLEMENTATION-20260810 | colophon-seal / Node filesystem | operator / root gate | no | yes with review | LOCAL_OPERABLE | 同上 |
| `apps/colophon-verifier/src/*.ts`、`test/*.test.ts` | app/source/test | Bundle/Trust Store 分文件、无网络/无私钥、O_NOFOLLOW、稳定 inode/时间戳、精确有界读取、退出码 0/1/2 与负向文件竞态测试 | CONTINUUM-COLOPHON-SEAL-IMPLEMENTATION-20260810 | colophon-seal | CLI operator | no | yes | TYPECHECK_BUILD_4_TESTS_PASS | 同上 |
| `packages/storage-sqlite/src/schema.ts`、`src/store.ts`、`package.json`、`vitest.config.ts` | authority source/config | Schema v11 只追加 Seal verification、完整纯数据 Bundle/Report、Gate 双向配对、execution-input 摘要、authorizer 与 v2 Anchor 原子提交 | CONTINUUM-COLOPHON-SEAL-IMPLEMENTATION-20260810 | contracts/kernel/colophon-seal/node:sqlite | controller/API | no | yes with migration review | ISOLATED_V9_V10_TO_V11_VERIFIED_LIVE_UNTOUCHED | 同上 |
| `packages/storage-sqlite/test/colophon-store.test.ts`、`test/agency-store.test.ts`、`test/principal-tables.test.ts` | storage tests | Seal 追加/触发器/authorizer/篡改/重开/迁移，及既有 Colophon、agency、principal 相邻回归 | CONTINUUM-COLOPHON-SEAL-IMPLEMENTATION-20260810 | storage fixtures | root gate | no | yes | 71_TARGETED_TESTS_PASS | 同上 |
| `packages/controller/src/colophon-seal-controller.ts`、`src/capabilities.ts`、`src/proposal-gate.ts`、`src/index.ts`、`package.json`、`vitest.config.ts` | controller/source/config | `colophon.seal.import` 0 写 prepare、服务端复验、确定性 ID/展示绑定、human-only 二次确认、Project Slice CAS 与原子持久化 | CONTINUUM-COLOPHON-SEAL-IMPLEMENTATION-20260810 | colophon-seal/storage/gate | API/Web | no | yes | INTEGRATED_LOCAL | 同上 |
| `packages/controller/test/colophon-controller.test.ts`、`test/action-plane.test.ts`、`test/proposal-gate.test.ts` | controller tests | Seal import 正常流、FAIL 拒绝、过期/摘要/actor/state drift/replay 与原有动作面回归 | CONTINUUM-COLOPHON-SEAL-IMPLEMENTATION-20260810 | controller fixtures | root gate | no | yes | 168_TARGETED_TESTS_PASS_RECORDED | 同上 |
| `apps/api/src/server.ts`、`src/main.ts`、`package.json`、`vitest.config.ts`、`test/colophon-api.test.ts` | API/source/integration | verify/prepare/execute/list 路由、服务端时间、verify/prepare 0 写、精确确认、无 Key 返回、完整 Bundle 仅落库且列表只返回摘要 | CONTINUUM-COLOPHON-SEAL-IMPLEMENTATION-20260810 | controller/storage/colophon-seal | Web/local clients | no | yes | LOCAL_HTTP_INTEGRATED | 同上 |
| `apps/web/index.html`、`tests/web-accessibility.test.ts` | UI/root test | Seal Laboratory 文件级严格装载、Trust Store 分离、逐属性结果、Non-claims、完整 Pure-data Bundle 落库披露、二次确认与桌面/390px 可访问布局 | CONTINUUM-COLOPHON-SEAL-IMPLEMENTATION-20260810 | local API / browser | creator/operator | no | yes | LOCAL_BROWSER_FLOW_VERIFIED | 同上 |
| `docs/adr/ADR-010-colophon-seal-implementation-before-review.md` | ADR | 记录所有者“先实现、再审查”的新顺序，同时保留生产采用必须独立审查的门 | CONTINUUM-COLOPHON-SEAL-IMPLEMENTATION-20260810 | owner decision / ADR-009 | architecture/reviewer | no | owner decision plus reviewed amendments | ACCEPTED | 同上 |
| `docs/COLOPHON_SEAL_IMPLEMENTATION_REVIEW_PACKET.md`、`tests/colophon-seal-implementation-review.test.ts` | review handoff/test | 绑定实现范围内精确 SHA-256、威胁边界、已修 finding、必审问题与审查 Verdict；机器重算清单防漂移 | CONTINUUM-COLOPHON-SEAL-IMPLEMENTATION-20260810 | exact source/test bytes | named independent reviewer/root gate | no | update after any pinned file byte changes | SELF_REVIEW_COMPLETE_INDEPENDENT_REVIEW_NOT_PERFORMED | 同上 |
| `scripts/check.ts`、`scripts/verify-project-structure.ts`、`scripts/README.md`、`tests/nested-pnpm.test.ts`、`package.json`、`pnpm-workspace.yaml`、`pnpm-lock.yaml`、`tsconfig.base.json` | root config/source/test/lock/index | 新 package/app 依赖顺序、关键路径门、严格类型、根命令、安全依赖覆盖与 nested-pnpm 临时夹具自动清理；锁定 nanoid 3.3.17、postcss 8.5.23 | CONTINUUM-COLOPHON-SEAL-IMPLEMENTATION-20260810 | pnpm/Node/TypeScript | root gate | mixed | lock via pnpm; others reviewed edits | INTEGRATED_AUDIT_ZERO_ADVISORIES_RECORDED | 同上 |
| `README.md`、`PROJECT_STRUCTURE.md`、`apps/README.md`、`apps/api/README.md`、`apps/web/README.md`、`apps/desktop/README.md`、`packages/README.md`、`packages/storage-sqlite/README.md`、`docs/README.md`、`tests/README.md` | guide/map/index | 实验运行路径、Schema source/live 分离、入口、文件、测试与不可升格边界 | CONTINUUM-COLOPHON-SEAL-IMPLEMENTATION-20260810 | implementation/test evidence | readers/operators/developers | no | yes | EVIDENCE_ALIGNED | 同上 |
| `docs/ARCHITECTURE.md`、`docs/INVARIANTS.md`、`docs/CLAIMS.md`、`docs/LIMITATIONS.md`、`docs/COLOPHON_TRACEABILITY.md`、`docs/DEMO.md`、`docs/TEST_REPORT.md` | architecture/policy/evidence | 组件/数据流、不变量、可证/不可证、限制、追溯、实验演示、两轮测试和 live 未变证据 | CONTINUUM-COLOPHON-SEAL-IMPLEMENTATION-20260810 | code/tests/self-review | review/report | no | evidence-controlled | FINAL_GATE_EVIDENCE_CURRENT | 同上 |
| `docs/CAPABILITIES.md`、`docs/STATUS.md` | generated docs | 26 个 typed capabilities 与最终根门的机器投影 | CONTINUUM-COLOPHON-SEAL-IMPLEMENTATION-20260810 | generators/current gate | readers | yes | no | GENERATED_CURRENT_312_PATHS_606_TESTS | 同上 |
| `BACKUP_POLICY.md`、`BACKUP_MANIFEST.md` | policy/registry | 2139 项目文件 + live v10 DB + 匹配 v2 Anchor 的已验证基线，秘密明确排除，成对恢复步骤可执行 | CONTINUUM-COLOPHON-SEAL-IMPLEMENTATION-20260810 | external backup root / manifests | restore work | no | owner-approved/registry | VERIFIED | 同上 |
| `data/live/continuum.sqlite`、`/Users/r/Backups/Continuum/journal-anchors/continuum-live-anchor.sqlite` | authority data/external anchor | 最终以原生 SQLite readOnly+query_only 执行 hash/quick_check/计数；未用 v11 Store 打开或迁移 | CONTINUUM-COLOPHON-SEAL-IMPLEMENTATION-20260810 | exact pair | future live runtime | no | no direct editing | VERIFIED_UNCHANGED_DB_060065D0_ANCHOR_811B7F5F_SCHEMA_V10 | 同上 |
| `FILE_REGISTRY.md` | registry | 本任务全部非生成正式文件的增量登记 | CONTINUUM-COLOPHON-SEAL-IMPLEMENTATION-20260810 | repository / actual evidence | task report | no | yes | CURRENT | 同上 |

## CONTINUUM-COLOPHON-ASSURANCE-PROGRAM-20260810 增量登记

项目所有者最终裁决保留 A0—A4，并以 N/D/T/review 正交保证、Reject Coverage Matrix、
朴素 Oracle、P1—P8、Checkpoint 生命周期、k-of-n 完整锚定 Receipt 与 Verifier
分歧隔离替换简单的“一致即可信”逻辑。本轮只在 Continuum 内实现、测试和整理可审查
工件；没有访问真实 Minds、API Key、Cognition、消息、Circle/Equip、付款、发布、部署
或 live 数据写入。

变更前恢复点为
`CONTINUUM-COLOPHON-ASSURANCE-PROGRAM-BASELINE-20260810-162903-dd225d51`，准确路径为
`/Users/r/Backups/Continuum/Continuum（备份）__20260810-162903__CONTINUUM-COLOPHON-ASSURANCE-PROGRAM-20260810__dd225d51`。

| path | type | purpose | created_or_modified_by_task | dependencies | called_by | generated | editable | status | backup_reference |
|---|---|---|---|---|---|---|---|---|---|
| `packages/colophon-seal/package.json`、`README.md`、`src/index.ts` | package/config/public surface | v0.2 模块入口、公开 Producer/Verifier/Oracle/Assurance API、脚本与非生产边界 | CONTINUUM-COLOPHON-ASSURANCE-PROGRAM-20260810 | Node/TypeScript/Zod | CLI/controller/root gate | no | versioned only | TYPECHECK_BUILD_ROOT_VERIFIED | CONTINUUM-COLOPHON-ASSURANCE-PROGRAM-BASELINE-20260810-162903-dd225d51 |
| `packages/colophon-seal/src/constants.ts`、`schemas.ts`、`assurance.ts` | contract/source | report/stored protocol v2；A/N/D/T/review、外部门、生命周期、分歧结构与本地 D2/T0 program | CONTINUUM-COLOPHON-ASSURANCE-PROGRAM-20260810 | frozen v0.1 Bundle / owner ruling | verifier/controller/tests | no | versioned only | TYPECHECK_UNIT_ROOT_VERIFIED | CONTINUUM-COLOPHON-ASSURANCE-PROGRAM-BASELINE-20260810-162903-dd225d51 |
| `packages/colophon-seal/src/non-equivocation.ts`、`signatures.ts` | security/source | Bundle 外 policy digest、N0—N3、k-of-n、trust-boundary 去重、safe validate-then-sign Receipt Producer | 同上 | Bundle/Trust Store/Merkle proof | verifier/CLI/API | no | yes with vectors/review | UNIT_VERIFIED_NO_LIVE_WITNESS | 同上 |
| `packages/colophon-seal/src/conformance.ts`、`conformance/*.json`、`conformance/README.md` | security corpus | 五类 provenance、24 vectors、19-rule Reject Coverage Matrix 与固定 corpus digest | 同上 | v0.2 profile | root/package gate/reviewer | no | versioned only | D2_LOCAL_CORPUS_VERIFIED | 同上 |
| `packages/colophon-seal/src/oracles.ts`、`merkle.ts` | reference/source | 不复用生产 encoder 的 Canonical/Commitment/Merkle/Inclusion/Checkpoint/Supersession Oracle 与 incremental root | 同上 | Node crypto / v0.2 properties | property tests/reviewer | no | yes with differential tests | D2_SAME_REPO_ORACLE | 同上 |
| `packages/colophon-seal/src/verifier.ts`、`record.ts` | security/source | v2 report A/N/D/T/gates、decision transcript digest、外部证据 identity/持久化绑定与篡改拒绝 | 同上 | schemas/assurance/non-equivocation | controller/storage/CLI/API | no | versioned only | UNIT_INTEGRATION_ROOT_VERIFIED | 同上 |
| `packages/colophon-seal/test/assurance.test.ts`、`non-equivocation.test.ts`、`conformance-corpus.test.ts`、`oracles-property.test.ts`、`structure-fuzz.test.ts`、`record-integrity.test.ts`、`fixture.ts` | security/test | 门组合、N2/N3、自边界拒绝、新鲜阈值子集、每向量执行、P1—P8、512 结构变异、报告/记录防篡改 | 同上 | exact source/corpus | package/root gate | no | yes | 66_PACKAGE_TESTS_PASS_ROOT_VERIFIED | 同上 |
| `apps/colophon-verifier/src/cli.ts`、`test/cli.test.ts`、`README.md`、`package.json` | executable/test/docs | 可选第三个 canonical Non-equivocation 文件、A/N/D/T 报告、真实构建进程与稳定文件守卫 | 同上 | colophon-seal | operator/root gate | no | yes | TYPECHECK_BUILD_5_TESTS_ROOT_VERIFIED | 同上 |
| `packages/controller/src/colophon-seal-controller.ts`、`apps/api/src/server.ts`、`apps/api/test/colophon-api.test.ts`、`apps/web/index.html`、`tests/web-accessibility.test.ts` | integration/UI/test | 传递/绑定/保存外部证据，展示正交轴和 external blockers；畸形输入 0 写入失败关闭 | 同上 | verifier/storage/Gate | local Web/API | no | yes | TARGETED_API_30_ROOT_SPEC_WEB_15_PASS | 同上 |
| `docs/COLOPHON_SEAL_ASSURANCE_PROFILE_V0_2.md`、`docs/adr/ADR-011-colophon-seal-orthogonal-assurance-program.md` | normative supplement/ADR | 冻结最终裁决、轴/门/向量/Oracle/属性/生命周期/分歧/版本规则 | 同上 | owner ruling / v0.1 digest | implementation/reviewer | no | versioned only | IMPLEMENTED_LOCAL_REVIEW_NONE | 同上 |
| `docs/colophon-seal/README.md`、`PROFILE_HISTORY.md`、`CLARIFICATION_LOG.md`、`ERRATA.md` | version docs/index | 保留旧 Bundle 解释、显式澄清与不追溯勘误规则 | 同上 | v0.1/v0.2 docs | readers/reviewer | no | yes | CURRENT | 同上 |
| `docs/COLOPHON_SEAL_CRYPTO_REVIEW_PACKET.md`、`docs/COLOPHON_SEAL_IMPLEMENTATION_REVIEW_PACKET.md`、`tests/colophon-seal-spec.test.ts`、`tests/colophon-seal-implementation-review.test.ts` | review packet/root test | 同时绑定冻结 v0.1、v0.2 supplement、corpus 和 78 个精确实现源码/测试文件；保持 review none/production false | 同上 | exact digests/source | named reviewers/root gate | no | refresh on byte change | MANIFEST_FROZEN_ROOT_VERIFIED | 同上 |
| `README.md`、`PROJECT_STRUCTURE.md`、`packages/README.md`、`apps/README.md`、`apps/api/README.md`、`apps/web/README.md`、`packages/storage-sqlite/README.md`、`docs/README.md`、`tests/README.md` | guide/map/index | v0.2 路径、入口、文件与不可升格边界 | 同上 | implementation evidence | users/operators/developers | no | yes | EVIDENCE_ALIGNED | 同上 |
| `docs/ARCHITECTURE.md`、`docs/INVARIANTS.md`、`docs/CLAIMS.md`、`docs/LIMITATIONS.md`、`docs/COLOPHON_TRACEABILITY.md`、`docs/IDEA_PROVENANCE.md` | architecture/policy/evidence | 正交保证架构、9 条新不变量、可证/不可证、SEAL-009—014 追溯与来源 | 同上 | owner ruling/code/tests | readers/reviewer | no | evidence-controlled | ROOT_VERIFIED_CURRENT | 同上 |
| `scripts/verify-project-structure.ts`、`scripts/README.md`、`tests/README.md` | root gate/index | 把 v0.2 规范、ADR、corpus、Oracle、测试和版本文档纳入关键路径与测试地图 | 同上 | Git inventory/filesystem | `pnpm check` | no | yes | 331_PATHS_61_CRITICAL_PATHS_VERIFIED | 同上 |
| `docs/TEST_REPORT.md`、`docs/STATUS.md` | evidence/generated projection | 两轮根门、缺陷修复、依赖审计、live 未变与最终 642 测试证据；STATUS 仅由生成器写入 | 同上 | actual commands/results | readers/final report | mixed | TEST_REPORT evidence-controlled; STATUS generated only | FINAL_EVIDENCE_CURRENT | 同上 |
| `BACKUP_POLICY.md`、`BACKUP_MANIFEST.md` | policy/registry | 2267 文件、10,718,757 bytes、live v10 DB 与匹配 Anchor 的经验证基线；秘密排除、成对恢复已演练 | 同上 | external backup root | restore work | no | owner-approved/registry | VERIFIED | 同上 |
| `FILE_REGISTRY.md` | registry | 本任务全部非生成正式文件增量登记 | 同上 | repository/actual evidence | task report | no | yes | CURRENT | 同上 |

## CONTINUUM-ADAPTER-POLL-HARDENING-20260812（付费等待轮询硬化与第二次真实付费对话）

| path | type | purpose | created_or_modified_by_task | dependencies | called_by | generated | editable | status | backup_reference |
|---|---|---|---|---|---|---|---|---|---|
| `packages/minds-adapter/src/http-client.ts` | transport/classifier | 新增 `isRetryableWaitPollFailure`（status 0 与 429/502/503/504）、`waitSignalAborted`、`WAIT_FINAL_PASS_ATTEMPTS`；`waitForReply` 轮询失败改为有界重试而非中止已付费等待 | CONTINUUM-ADAPTER-POLL-HARDENING-20260812 | MindsApiError/fetch | adapter、broker-client | no | yes | LIVE_VERIFIED | CONTINUUM-ADAPTER-POLL-HARDENING-PRESPEND-20260812-023648-f67abf17 |
| `packages/minds-adapter/src/broker-client.ts` | transport | Broker 传输的 `waitForReply` 同样有界重试；这是真实付费路径实际使用的 transport | 同上 | http-client 分类器 | VerifiableMindsAdapter | no | yes | LIVE_VERIFIED | 同上 |
| `packages/minds-adapter/src/adapter.ts` | adapter | 等待后 history 恢复读改为 `#recoverHistoryAfterWait` 有界重试（3 次）；新增可注入 `sleep` 测试缝；耗尽后仍诚实落 `COMPLETION_UNKNOWN` | 同上 | 分类器/MindsClientPort | 控制器、API trust-lens | no | yes | LIVE_VERIFIED | 同上 |
| `packages/minds-adapter/test/broker-client.test.ts`、`test/http-client.test.ts`、`test/minds-adapter.test.ts` | test | 10 项故障注入回归：瞬断后恢复、有界耗尽、操作者中止、未定型错误、确定性 200 判定不自旋 | 同上 | vitest | `pnpm check` | no | yes | PASSING | 同上 |
| `packages/reconciliation/src/usage-reconciliation.ts` | reconciliation | 识别真实平台用量形状 `{items:[{bucket,value}]}`，仍剥离无界同级字段 | 同上 | zod | `live-minds reconcile` | no | yes | LIVE_VERIFIED | 同上 |
| `packages/reconciliation/test/reconciliation.test.ts` | test | 新增真实 bucket/value 投影回归 | 同上 | vitest | `pnpm check` | no | yes | PASSING | 同上 |
| `scripts/live-minds.ts` | operator entry | `reconcile` 改为裸调用 usage 端点（实测唯一返回 200 的形状） | 同上 | broker client | operator | no | yes | LIVE_VERIFIED | 同上 |
| `scripts/generate-status.ts` | generator | 门禁子进程钉定无颜色环境（`NO_COLOR=1`，移除 FORCE_COLOR/CLICOLOR/CLICOLOR_FORCE）；元数据检查改用 `statusGitLineDisposition` | 同上 | status-transcript lib、git | `pnpm check`、`status:generate` | no | yes | CURRENT | 同上 |
| `scripts/lib/status-transcript.ts` | gate lib | 新增 `statusGitLine`／`statusGitLineDisposition`：接受落地提交投影，其余一律 stale | 同上 | — | generate-status、root test | no | yes | CURRENT | 同上 |
| `tests/status-transcript.test.ts` | root test | 落地提交投影与漂移检测的 6 项断言回归 | 同上 | node:test | `pnpm check` | no | yes | PASSING | 同上 |
| `docs/LIVE-MINDS-INBAND-COMPLETION-EVIDENCE-2026-08-11.json` | evidence | 本轮机器证据：根因修复、14 项对抗探针、真实付费对话带内 `STARTED → COMPLETED`、事后验证与全部残留披露 | 同上 | 真实运行输出 | readers/final report | no | evidence-controlled | LIVE_VERIFIED | 同上 |
| `docs/LIMITATIONS.md`、`docs/CLAIMS.md` | policy/evidence | 137 条标记为已修复并给出 live 证据；纠正 140 条对平台的错误归因；新增 142—144 条 | 同上 | 实测结果 | readers | no | evidence-controlled | CORRECTED_CURRENT | 同上 |
| `BACKUP_POLICY.md`、`BACKUP_MANIFEST.md`、`FILE_REGISTRY.md` | policy/registry | 登记本轮 pre-spend 已验证快照并把头指针指向它 | 同上 | external backup root | restore work / `verify:structure` | no | owner-approved/registry | VERIFIED | 同上 |

## CONTINUUM-MINDS-PRODUCT-RECOVERY-DESIGN-20260812 增量登记

本轮只固化经所有者批准方向的书面设计，并同步文档索引与项目地图；没有修改产品运行代码、
SQLite／Anchor、Secret Broker、凭据、live 数据或部署状态，也没有调用真实 Minds 或消耗
Cognition。变更前仓库为干净 `main`，基线提交
`4ca836ace0130cfbff7ff1be51ff3c1f33e74fd2`；本轮文档变更可由 Git 精确恢复，未触发需要
外部范围快照的高风险变更。

| path | type | purpose | created_or_modified_by_task | dependencies | called_by | generated | editable | status | backup_reference |
|---|---|---|---|---|---|---|---|---|---|
| `docs/superpowers/README.md` | directory index | 说明已批准设计与后续实施计划的证据边界 | CONTINUUM-MINDS-PRODUCT-RECOVERY-DESIGN-20260812 | project protocol | owners／implementers／reviewers | no | yes | CURRENT | Git baseline `4ca836a` |
| `docs/superpowers/specs/README.md` | directory index | 索引书面规格并防止把设计状态升格为实现状态 | 同上 | parent index | owners／implementers／reviewers | no | yes | CURRENT | 同上 |
| `docs/superpowers/specs/2026-08-12-minds-reliable-task-recovery-design.md` | approved design | 定义持久任务、应用侧至多一次 POST、GET-only 恢复、六 task／八 variant 结算、exact-scope 确认、Inbox、成本真相与验收门 | 同上 | owner-approved direction／current code evidence | implementation planning／review | no | versioned only | REVISED_UNDER_DELEGATED_TECHNICAL_JUDGMENT | 同上 |
| `docs/README.md` | documentation index | 增加 `superpowers/specs` 入口并声明设计不是实现证据 | 同上 | design directory | readers | no | yes | CURRENT | 同上 |
| `docs/STATUS.md` | generated evidence projection | 从本轮真实根门生成 801 项通过与当前 landing projection；不手工编辑 | 同上 | `scripts/generate-status.ts`／root gate | readers／metadata gate | yes | generator only | ROOT_GATE_PASS_CURRENT | 同上 |
| `PROJECT_STRUCTURE.md` | project map | 登记新增的正式二级文档目录 | 同上 | tracked filesystem | structure gate／readers | no | yes | CURRENT_PENDING_GATE | 同上 |
| `docs/project-map/file-registry.json` | generated registry | 从 Git 已跟踪／未跟踪正式文件重新投影精确文件清单 | 同上 | generator／filesystem | structure gate | yes | generator only | REGENERATE_AND_VERIFY | 同上 |
| `FILE_REGISTRY.md` | registry | 登记本轮全部正式非生成文档变更与恢复基线 | 同上 | actual task diff | completion report | no | yes | CURRENT | 同上 |

## CONTINUUM-MINDS-RELIABLE-TASK-PLAN-20260812 增量登记

本轮基于 34/100 HARD NO-GO 反馈，对既有规格做正向、中向、反向和负面影响复核，新增
ADR-012 与四阶段测试驱动实施计划。产品代码、live SQLite／Anchor、Secret Broker、Keychain、
真实 Minds、Cognition、安装与部署均未修改或调用。任务开始时 Git HEAD 为
`841fcc35574caec6b0345b4f37005828bdf7402c`；本轮仅为可由 Git diff 精确恢复的文档与生成
投影，没有创建新的外部备份。真正实施前由 Gate 0 计算源码与 live DB／Anchor 指纹并复用或
建立经验证恢复点。

| path | type | purpose | created_or_modified_by_task | dependencies | called_by | generated | editable | status | backup_reference |
|---|---|---|---|---|---|---|---|---|---|
| `docs/adr/ADR-012-prepared-minds-task-runtime-authorization.md` | ADR | 冻结 Prepared Minds Action 的固定 service、single-post、post-start GET-only 与窄 reopen verifier 决定 | CONTINUUM-MINDS-RELIABLE-TASK-PLAN-20260812 | Action/Gate、Broker、Provider public contract | Foundation／Recovery implementers | no | versioned only | ACCEPTED_PENDING_IMPLEMENTATION | Git HEAD `841fcc3` + current diff |
| `docs/superpowers/plans/README.md` | plan index | 给出总计划与四个子计划的顺序、外部效果边界、cap=0 和 check-once 规则 | 同上 | revised design／ADR-012 | implementers／reviewers | no | yes | VERIFIED_READY_FOR_GATE_0 | 同上 |
| `docs/superpowers/plans/2026-08-12-minds-reliable-task-recovery-program.md` | program plan | 汇总多方向结论、Gate 0/A/B/C/D、负面影响停止条件和 live canary 决策门 | 同上 | revised design／four subplans | implementation entry | no | versioned only | VERIFIED_READY_FOR_GATE_0 | 同上 |
| `docs/superpowers/plans/2026-08-12-minds-task-foundation-implementation.md` | implementation plan | 规划 parser 修复、合同、Schema 14、Anchor v5、四 journals、权限与消费安全地基 | 同上 | Gate 0／ADR-012 | Gate A execution | no | versioned only | NOT_STARTED | 同上 |
| `docs/superpowers/plans/2026-08-12-minds-recovery-settlement-implementation.md` | implementation plan | 规划 v2 nonce、single-send、API Runner、bounded GET recovery 和八 variant 原子 finalizer | 同上 | Gate A | Gate B execution | no | versioned only | NOT_STARTED | 同上 |
| `docs/superpowers/plans/2026-08-12-minds-consent-api-cli-implementation.md` | implementation plan | 规划 exact-scope、Bazaar GET 预告、幂等 Prepare、精确 Confirm、通用 API、TTY CLI 与旧旁路关闭 | 同上 | Gate B | Gate C execution | no | versioned only | NOT_STARTED | 同上 |
| `docs/superpowers/plans/2026-08-12-minds-inbox-web-rollout-implementation.md` | implementation plan | 规划 Workspace-filtered keyset Inbox、ETag、控制、通知、simulation identity 和隔离重启 smoke | 同上 | Gate C | Gate D execution | no | versioned only | NOT_STARTED | 同上 |
| `docs/superpowers/specs/2026-08-12-minds-reliable-task-recovery-design.md` | approved design revision | 修正同步等待、同意、scope、身份、费用、恢复、长期资源和正式上线边界 | 同上 | feedback／repo evidence／ADR-012／official Provider docs | all four plans | no | versioned only | VERIFIED_READY_FOR_GATE_0 | 同上 |
| `docs/superpowers/README.md`、`docs/superpowers/specs/README.md`、`docs/README.md` | documentation indexes | 索引规格、计划与设计非实现证据边界 | 同上 | docs tree | readers | no | yes | CURRENT_PENDING_GATE | 同上 |
| `PROJECT_STRUCTURE.md` | project map | 登记 `docs/superpowers/plans` 正式目录 | 同上 | tracked filesystem | structure gate／readers | no | yes | CURRENT_PENDING_GATE | 同上 |
| `docs/project-map/file-registry.json` | generated registry | 登记 Git tracked 与未忽略正式文件，包括 ADR 与五份计划文档 | 同上 | generator／filesystem／本文件 backup pointer | structure gate | yes | generator only | GENERATED_PENDING_CHECK | current external pointer + Git HEAD `841fcc3` |
| `FILE_REGISTRY.md` | registry | 更新当前任务指针并登记本轮全部正式文件与恢复边界 | 同上 | actual task diff | completion report | no | yes | CURRENT_PENDING_GATE | current external pointer + Git HEAD `841fcc3` |
| `docs/STATUS.md` | generated evidence projection | 通过 `CI=true corepack pnpm status:generate` 更新为当前 `841fcc3`、372 paths 与 801/801；不作为新任务能力证据 | 同上 | complete root gate transcript／generator | metadata gate／readers | yes | generator only | ROOT_GATE_PASS_CURRENT | current external pointer + Git HEAD `841fcc3` |

## RC1 基线保全（2026-08-25 · RC1-W1.2 / W1.3，工作单 `CLAUDE_CODE_WORK_ORDER.md` Rev 2.1）

| path | type | purpose | created_or_modified_by_task | dependencies | called_by | generated | editable | status | backup_reference |
|---|---|---|---|---|---|---|---|---|---|
| `request.json`（已外移，不在树内） | historical evidence | 2026-08-15 `probe.native_recall` 首次付费投递探针的历史合成载荷；原始字节只存于外部安全证据存储，永不提交、永不打印 | RC1-W1.2 | 无（无代码读取） | 无 | no | no（externalized） | `REQUIRES_EXTERNAL_SECURE_EVIDENCE_STORAGE` | `EV-REQUEST-JSON-20260815`（见 `ARCHIVE_MANIFEST.md`；SHA `1b3794ba…`，0600） |
| `.gitignore` | config | 新增 `request.json` 条目，阻止历史探针载荷再次入库 | RC1-W1.2 | Git | Git/tools | no | yes | active | EV-REQUEST-JSON-20260815 |
| `ARCHIVE_MANIFEST.md` | registry | 新增 `EV-REQUEST-JSON-20260815` 外部证据登记 | RC1-W1.2 | BACKUP_POLICY.md | restore work | no | yes | active | 同上 |
| `AGENTS.md` | policy | 修正第 16 与 44 行两处已失效的仓库内 ADR-004 归档路径为外部归档束绝对路径（`SEV-BUNDLE-20260806`；所有者批准，2026-08-25）；事实清单所记 `AGENTS.md:18` 实为第 16 行，已作勘误记录 | RC1-W1.3 | ARCHIVE_MANIFEST.md | all work | no | owner-approved changes only | active | Git HEAD `4bf0dd4` |
| `docs/CLAUDE_CODE_WORK_ORDER.md` | execution work order | RC1 会话唯一执行权威（所有者裁定 2026-08-25）：W0–W6 任务、停止条件与 HUMAN 边界；SHA-256 `2706eb28…` 与 `/Users/r/Downloads/CLAUDE_CODE_WORK_ORDER.md` 逐字节一致 | RC1-W1.6 | 无 | Claude Code / owner | no | owner-approved changes only | authoritative_for_rc1_session | Downloads 原件 + Git |
| `docs/JAM_REQUIREMENTS_VERBATIM.md` | evidence citation source | 两条分立记录：逐字节比赛要求引文（来源 URL、取回日期、字节来源与 SHA `2a97a892…`）与所有者裁定（三项要求为合取、全部强制）；W6 评委材料的引用源；非执行指令集 | RC1-W1.6 | 无 | W6 artifacts / readers | no | append-only corrections | authoritative_citation_source | 外部备份 `8abb7dc3…` + Git |
| `packages/controller/test/minds-task-expired-dispatch.test.ts` | test | W2.2：真实 SQLite 权威 + 模拟 Broker 客户端下，过期授权任务零发送结算为 `dispatch_expired`，新鲜任务单次发送不受影响（合成夹具，非 live 副本） | RC1-W2.2 | controller Runner／storage-sqlite | vitest | no | yes | UNIT_VERIFIED | Git |
| `docs/LIMITATIONS.md` | disclosure | 新增第 167 条：过期任务保留于权威历史并经测试证明不可派发（fail-closed 展品） | RC1-W2.2 | 无 | readers | no | yes | active | Git |

## RC1 测试求真（2026-08-25 · RC1-W2.3）

| path | type | purpose | created_or_modified_by_task | dependencies | called_by | generated | editable | status | backup_reference |
|---|---|---|---|---|---|---|---|---|---|
| `scripts/dev-gate.ts` | gate runner | 无 `data/live` 的检出（dev worktree／新克隆）里运行根门禁：门禁时生成自声明 dev 身份夹具（绑定 worktree 与提交）并仅对单次子进程传入 `CONTINUUM_LIVE_IDENTITY_PATH`；规范检出下拒绝覆盖并原样运行门禁。Erratum §2 模式第二实例（所有者三项控制 2026-08-25） | RC1-W2.3 | scripts/check.ts、scripts/generate-status.ts | `pnpm check:dev` | no | yes | OPERABLE | Git |
| `scripts/build-desktop-app.ts` | build script | 新增 `CONTINUUM_LIVE_IDENTITY_PATH` 最小向后兼容覆盖：默认路径与行为不变（测试钉定）；构建回执新增 `identityRecord.{path,identitySource}`，W4.3 验收要求 RC 构建为 `default` | RC1-W2.3 | 身份记录、product-identity | pnpm build／desktop:build | no | yes | OPERABLE | Git |
| `tests/desktop-launcher.test.ts` | test | 新增默认行为测试（无覆盖时读取项目自身 `data/live`，回执 `identitySource: default`）与覆盖测试（回执 `override` + 精确路径）；`runBuilder` 默认剥离环境覆盖以隔离夹具构建 | RC1-W2.3 | build-desktop-app.ts | root tests | no | yes | UNIT_VERIFIED | Git |
| `tests/installed-launcher-report.test.ts` | test | 修复机器态耦合：构建证据缺失的检出上改为断言 reporter 的 `BUILD_EVIDENCE_ABSENT` 设计行为（exit 0），不再对未构建的 worktree 硬性 ENOENT | RC1-W2.3 | verify-installed-launcher.ts | root tests | no | yes | UNIT_VERIFIED | Git |
| `docs/COLOPHON_SEAL_IMPLEMENTATION_REVIEW_PACKET.md` | review packet | 0.2.15/0.2.16 重冻结：钉定漂移 `store.ts`（61abee2a→696a300c，耐久 Minds 任务批次）与 `check.ts`（03321adc→7b6d15bc，所有者批准的 worktree 门禁语义），Seal 本体零变更 | RC1-W2.3 | pinned sources | root tests | no | versioned only | REFROZEN_0_2_16 | Git |
| `BACKUP_MANIFEST.md` | registry | SCORE90 基线（2849bfd1）保留状态经所有者批准升级 `RETAIN`（2026-08-25），解除 BACKUP_POINTER_STALE | RC1-W2.3 | BACKUP_POLICY.md | structure gate | no | yes | active | Git |
| `ARCHIVE_MANIFEST.md` | registry | `EV-REQUEST-JSON-20260815` 重构为可机器校验的归档束目录（1 文件，SHA 复验一致），通过 verify-recovery-assets | RC1-W2.3 | BACKUP_POLICY.md | recovery gate | no | yes | active | Git |
| `package.json` | config | 新增 `check:dev` 入口 | RC1-W2.3 | dev-gate.ts | pnpm | no | yes | active | Git |
| `scripts/lib/gate-build-plan.ts` | gate lib | 从文件系统自检（`.git` 目录 vs 普通文件）推导门禁构建计划：linked worktree 下桌面构建证据结构性不可产出（反篡改边界），改为 workspace+broker 构建并响亮宣告；无环境变量、规范检出不可绕过（所有者四项控制 2026-08-25） | RC1-W2.3 | node:fs | scripts/check.ts | no | yes | UNIT_VERIFIED | Git |
| `tests/gate-build-plan.test.ts` | test | 双向断言（控制 a）：`.git` 文件 → skipped_linked_worktree 且不含 desktop 构建步骤；`.git` 目录 → executed 完整构建；缺 `.git` → executed（绝不静默缩减） | RC1-W2.3 | gate-build-plan.ts | root tests | no | yes | UNIT_VERIFIED | Git |
| `scripts/check.ts` | gate | 接入 gate-build-plan：worktree 下跳过桌面构建/桌面工件合同并输出机器可读记录；成功时输出 `check_passed` + `desktopBuildEvidence` 门禁回执（控制 b；W4.3 要求 canonical 为 executed） | RC1-W2.3 | gate-build-plan.ts | pnpm check | no | yes | OPERABLE | Git |
| `packages/controller/test/minds-task-expired-dispatch.test.ts` | test | 改用生产适配器 `mindsTaskRunnerAuthorityFromStore` 组装 Runner（与 API 完全一致的路径），修正类型并保持绿色 | RC1-W2.3 | controller/storage-sqlite | vitest | no | yes | UNIT_VERIFIED | Git |

## RC1 创作者卡片流（2026-08-25 · RC1-W3）

| path | type | purpose | created_or_modified_by_task | dependencies | called_by | generated | editable | status | backup_reference |
|---|---|---|---|---|---|---|---|---|---|
| `packages/controller/src/creation-context-template.ts` | template module | W3.5 版本化上下文装配模板：`creation.continue_work` 的 privateInput 渲染（分类分组、硬约束/禁用模式框架、平台输出合同、scopePath 携带平台）；渲染即 payloadSha256 所哈希的字节 | RC1-W3.5 | contracts | minds-task-preparation | no | versioned only | UNIT_VERIFIED | Git |
| `packages/controller/test/creation-context-template.test.ts` | test | 模板：平台推导/回退、分类即数据、确定性渲染与哈希敏感性 | RC1-W3.5 | 同上 | vitest | no | yes | UNIT_VERIFIED | Git |
| `packages/controller/src/creator-cards.ts` | derived view | W3.3/W3.4 创作者任务卡派生（纯函数、零存储）：open-task 记忆 + 结算态 → ready/waiting_on/running/settled，AFU 翻转与 provenance 均为派生 | RC1-W3.4 | contracts | API `/creator-cards` | no | yes | UNIT_VERIFIED | Git |
| `packages/controller/test/creator-cards.test.ts` | test | AFU：结算即翻转（零人工输入）、无结算不翻转、失败结算不算结算、幂等重算、每任务恰一卡、provenance | RC1-W3.4 | 同上 | vitest | no | yes | UNIT_VERIFIED | Git |
| `packages/controller/src/minds-task-preparation.ts` | controller | creation 分支改用 W3.5 模板渲染 disclosure/privateInput | RC1-W3.5 | creation-context-template | prepare 路径 | no | yes | INTEGRATED | Git |
| `packages/controller/src/stub-principal.ts` | stub provider | Stub 平台化草稿（LinkedIn/X thread，标注「模拟」），dry run 与后备镜头即产品观感；provenance 恒 stub | RC1-W3.5 | contracts | Offline Simulation Lab | no | yes | UNIT_VERIFIED | Git |
| `packages/storage-sqlite/src/store.ts` | authority store | `resultRef` 新增 creation→simulation 回落 + `getMindsTaskSimulationResultByActionId` 只读解析器（无新表；LIMITATIONS #165 同类修复） | RC1-W3.3 | simulation_records | result 路由/投影 | no | yes | INTEGRATED | Git |
| `apps/api/src/minds-task-routes.ts` | routes | result 路由三段回落（operational → grounded → simulation） | RC1-W3.3 | store 解析器 | web/CLI | no | yes | INTEGRATED | Git |
| `apps/api/src/server.ts` | server | 新增只读 `GET /api/workspaces/:id/creator-cards` 派生视图路由 | RC1-W3.3 | deriveCreatorCards | web | no | yes | INTEGRATED | Git |
| `apps/api/test/minds-task-api-service.test.ts` | test | W3.1(4)：authority head 变化后确认被拒（AUTHORITY_HEAD_CHANGED），零授权零扣费，单次 bearer 已消耗 | RC1-W3.1 | 同上 | vitest | no | yes | UNIT_VERIFIED | Git |
| `scripts/dev-instance-main.ts` | dev entry | W3.6 dev 实例入口（绝非 RC/生产入口）：真实 API/HTTP/存储/Runner + 进程内模拟 Minds 传输（W3.1 mocked-client 形态；无 socket、无 Broker、无凭据，结构性零消耗）；拒绝规范 live 路径；首启在 dev 库播种 operator/seat 绑定 | RC1-W3.6 | api dist、storage dist、minds-adapter dist | dry-run／手动 dev | no | yes | OPERABLE | Git |
| `scripts/creator-demo-seed.ts` | seed script | W3.2 演示数据：经真实 notes→review APPROVE HTTP 路径写入 4 条记忆 + 2 个 open-task（幂等） | RC1-W3.2 | dev instance HTTP | dry-run／手动 | no | yes | OPERABLE | Git |
| `scripts/creator-demo-dry-run.ts` | C3 harness | W3.6 零消耗全弧线 dry run：seed → 卡片 → 气闸 prepare/confirm → 结算 → AFU 翻转（provenance）→ 纠正 → 全停/重启 → 卡片与纠正仍在 → 确认时纳入纠正 → Session B 结算 → 解析器读回 + 出站回执 → credits 数据；输出机器可读 C3 回执 | RC1-W3.6 | dev-instance-main、seed | `node scripts/creator-demo-dry-run.ts` | no | yes | OPERABLE | Git |
| `apps/web/index.html` | web surface | W3.3/W3.7 四个演示表面：创作任务卡片收件箱（派生状态 + provenance）、出站气闸（逐条勾选 + 每条 SHA-256 + 确认时刻精确清单）、成果视图（三份草稿 + 出站回执 + 接受/拒绝并纠正）、Colophon 字幕页（Mind 贡献/人的纠正/从未出站，全派生）；Stub 迁往「离线模拟室」并明示非主路径；共享耐久任务 plumbing 将 taskVariant 参数化（原 2750 行硬编码解除）；四表面统一 palette/type/间距 | RC1-W3.3/W3.7 | 本地 API | 浏览器 | no | yes | LOCAL_OPERABLE | Git |
| `tests/web-accessibility.test.ts` | test | 钉定参数化 taskVariant 合同与离线模拟室新文案；33 用例全部保持绿色（含两主题对比度与内联程序语法有效性） | RC1-W3.7 | index.html | root tests | no | yes | UNIT_VERIFIED | Git |
| `apps/api/src/main.ts` | entry | W4.1：组装非秘密 build/runtime 身份视图（构建证据记录展示读取 + 入口自哈希 + pid/启动时刻/平台），传入 server `identity` 选项 | RC1-W4.1 | 构建证据记录（可缺席） | 启动 | no | yes | INTEGRATED | Git |
| `docs/CANARY_RUNBOOK.md` | runbook | W5：live canary 全流程（Moon 亲自执行）：两卡两确认、AFU 观察、纠正、全停/重启、四个哈希采集点、COMPLETION_UNKNOWN GET-only 语义、STOP 与降级；含 Moon 待审合成源文与 live 播种清单。本文档零 requestId、零 prepare/confirm、零 Broker 调用 | RC1-W5 | 工作单 §9/§10、verbatim 引文 | Moon | no | owner-approved changes only | STAGED_ONLY | Git |
| `scripts/verify.ts` | judge entry | W6.1 `pnpm verify`：指纹重算 + 身份一致性（构建证据/已安装报告/缺席如实报告）+ 完整根门禁（dev-gate 语义继承），单一 PASS/FAIL 摘要；吸收独立审计脚本职责 | RC1-W6.1 | dev-gate、verify-installed-launcher | 评委三命令路径 | no | yes | OPERABLE | Git |
| `README.md` | guide | W6.2 评委 60 秒路径：一段话定位、三命令 verify、三项要求映射表（合取裁定 + 主动权/花钱权治理论点）、90 秒架构；中文深度文档保留在下方 | RC1-W6.2 | JAM_REQUIREMENTS_VERBATIM | judges/users | no | yes | active | Git |
| `docs/EVIDENCE_MANIFEST.md` | evidence scaffold | W6.3：knowable-now 字段已填（W0/W1/W2/W3 回执），canary 与 W4 字段为显式空槽；§L6.1 精确字段集待 Moon 确认（所有者裁定 (b) 下不可从许可来源恢复） | RC1-W6.3 | receipts | Moon/judges | no | yes | SCAFFOLD | Git |
| `docs/BUIDL_SUBMISSION_DRAFT.md` | submission copy | W6.4：问题、用户任务、三要求逐条演示、verify 路径、诚实限制；⚠PENDING 行待官方回复后修订 | RC1-W6.4 | README、verbatim 引文 | Moon | no | owner-approved changes only | DRAFT | Git |
| `docs/VIDEO_SCRIPT.md` | video script | W6.5：三拍一弧线镜头表（四个表面、无 schema/哈希墙/Broker 日志；等待剪除并注明；模拟标注不得裁剪） | RC1-W6.5 | 四表面 | Moon | no | owner-approved changes only | DRAFT | Git |
| `docs/LIMITATIONS.md` | disclosure | 新增 #168 不公证、#169 creation 变体 live 未证（staged+rehearsed）、#170 independent_review not_performed | RC1-W6.5 | 无 | readers | no | yes | active | Git |
| `docs/HANDOFF_REPORT.md` | session handoff | 工作单 §10 最终交付物：C1–C4 状态与 SHA、W0 结果、回执索引（log SHA-256）、停止条件与解决、Erratum/发现项/剪裁记录、Moon 队列原文 + 本会话新增待决 | RC1-§10 | 全部会话回执 | Moon | no | append-only corrections | CURRENT | Git |
| `DECISIONS.md` | decision log | R2.1 §7 决策记录：Moon 裁定 (a)–(d) 带署名登记；Claude Code 的 D1/FACT 类偏离与选择（选择／理由／最强被拒方案）；只追加 | RC1-R2.1-W0-20260826 | docs/EXECUTION_PLAN_R2.1.md | Moon / Claude Code | no | append-only | active | Git |
| `BACKLOG.md` | backlog | R2.1 §6 一行式延期项（桌面安装仪式 B-001、rc1 重指 B-002、语义检索、提交流程守卫、余额差额归因等） | RC1-R2.1-W0-20260826 | 无 | Moon / Claude Code | no | yes | active | Git |
| `JAM-RULES.md` | competition rules authority | R2.1 §1/§9：比赛规则仓库内权威；由 verbatim 引文播种（引文块 SHA `2a97a892…` 保持），表头五字段 `PENDING_MOON_SIGNATURE` | RC1-R2.1-W0-20260826 | docs/JAM_REQUIREMENTS_VERBATIM.md | W5a scope freeze / claim audit | no | Moon signs header; corrections append | PROVISIONAL_SEED | Git |
| `docs/EXECUTION_PLAN_R2.1.md` | execution plan (repo copy) | Moon 于 2026-08-25T16:03Z 粘贴文本的副本（原文 25,563 B，SHA `db794246…7315`；正文由标记行界定，仅 1 处 ADR-004 切断名以可见标记脱敏，脱敏后正文 SHA `c1a6837c…`，D-010）+ 附录 §A 修订 A1（自主模型选项 (iii)，Moon 裁定 (b)） | RC1-R2.1-W0-20260826 | 无 | all work | no | body verbatim; amendments append on Moon ruling only | authoritative_constraints | Git |
| `docs/GROUND_TRUTH_STATEMENT.md` | ground-truth statement | R2.1 §3 W0 出口工件（2026-08-26 重执行）：访问证据、权威测试命令与计数、Broker 余额、H1–H6 裁决、AFU／耐久任务合同、Minds adapter 状态、重试权威与对账、组件清单（执行证据）、未跟踪文件处置、发现 F1–F3 与修复、live 实例状态与重启前置清单 | RC1-R2.1-W0-20260826 | verify/status/dry-run logs | Moon | no | append-only corrections | CURRENT | Git |
| `docs/CLAUDE_CODE_WORK_ORDER.md` | execution work order (superseded) | 2026-08-26 按 Moon 裁定 (a) 顶部加注 SUPERSEDED 头（引用 R2.1、重置两处 HUMAN 门归属、正文 SHA `2706eb28…` 原样保留）；不再是执行权威 | RC1-R2.1-W0-20260826 | docs/EXECUTION_PLAN_R2.1.md | historical readers | no | header only; body frozen | superseded_historical_record | Git |
| `docs/VIDEO_SCRIPT.md` | video script | Beat 2 按 D-002/A1 调整：新增 5b–5d（时钟触发自主 prepare、确认即产品、拒绝 beat；⚠PENDING-W4(iii)），标题与头注更新 | RC1-R2.1-W0-20260826 | docs/EXECUTION_PLAN_R2.1.md §A | Moon | no | owner-approved changes only | DRAFT | Git |
| `docs/LIMITATIONS.md` | disclosure | 新增 #171 rc1 标签未复验重指（已修复投影）、#172 规范检出 verify 身份腿与构建顺序耦合 | RC1-R2.1-W0-20260826 | 无 | readers | no | yes | active | Git |
| `docs/TEST_REPORT.md` | test evidence | 新增「RC1 · R2.1-W0 re-execution（2026-08-26）」：run1 FAIL 如实记录、dry run 再执行、landing 门禁、post-commit verify 约定 | RC1-R2.1-W0-20260826 | logs | readers | no | yes | active | Git |
| `docs/HANDOFF_REPORT.md` | session handoff | 追加 §7 Correction：verify PASS 实际检出／HEAD、b17d92e 未复验、权威变更 | RC1-R2.1-W0-20260826 | 无 | Moon | no | append-only corrections | CURRENT | Git |
| `docs/EVIDENCE_MANIFEST.md` | evidence scaffold | 新增 2026-08-26 Broker/余额重读、dry run 再执行、run1 FAIL 行；rc1_tag_commit 填入 `b17d92e` | RC1-R2.1-W0-20260826 | receipts | Moon/judges | no | yes | SCAFFOLD | Git |
| `README.md` | guide | 追加执行权威与决策记录指引段（R2.1 副本、DECISIONS、BACKLOG、JAM-RULES、GROUND_TRUTH） | RC1-R2.1-W0-20260826 | docs | users/developers | no | yes | active | Git |
| `PROJECT_STRUCTURE.md` | map | updated 2026-08-26；登记规则新增根级 DECISIONS/BACKLOG/JAM-RULES 与 R2.1 副本／W0 陈述位置 | RC1-R2.1-W0-20260826 | repository | all work | no | yes | active | Git |
| `docs/EXECUTION_PLAN_R3.md` | execution plan (sole binding) | Moon 签发的合并执行计划 R3（2026-08-26）：按 landing instruction 原样提交；文件 SHA-256 `e6915f7b839d6c8d…`（D-011）；取代 R2.1+A1 与全部 08-26 裁定 | RC1-R3-LANDING-20260826 | 无 | all work | no | Moon amends only | authoritative_sole_binding | Git |
| `docs/JAM-RULES.md` | competition rules authority | 自仓库根 `JAM-RULES.md` 按 R3 §8 路径迁移（`git mv`，内容不变，引文块 SHA `2a97a892…` 保持；自引用与标题改为 R3）；表头五值仍 `PENDING_MOON_SIGNATURE` | RC1-R3-LANDING-20260826 | docs/JAM_REQUIREMENTS_VERBATIM.md | W5a scope freeze / claim audit | no | Moon signs header; corrections append | PROVISIONAL_SEED | Git |
| `docs/EXECUTION_PLAN_R2.1.md` | execution plan (superseded) | 顶部 SUPERSEDED 状态行 + 追加 §B（引用 R3 SHA）；标记界定正文与两个哈希不变 | RC1-R3-LANDING-20260826 | docs/EXECUTION_PLAN_R3.md | historical readers | no | append-only | superseded_historical_record | Git |
| `DECISIONS.md` | decision log | 追加 D-011（R3 落地、rc2 标签、JAM-RULES 迁移、四项事实差异） | RC1-R3-LANDING-20260826 | docs/EXECUTION_PLAN_R3.md | Moon / Claude Code | no | append-only | active | Git |
| `docs/GROUND_TRUTH_STATEMENT.md` | ground-truth statement | 追加 §11 因果／计量账本首次对账（R3 §3）与 §4 状态复验 | RC1-R3-LANDING-20260826 | live task inbox (GET), Broker usage | Moon | no | append-only corrections | CURRENT | Git |
| `README.md` / `PROJECT_STRUCTURE.md` | guide / map | 权威指引改指 R3；JAM-RULES 路径改为 `docs/` | RC1-R3-LANDING-20260826 | docs | readers | no | yes | active | Git |
| `scripts/lib/ancestry.ts` | operator-tool library | R3 W5a scene 3：七个只读 GET → 确定性谱系模型 → 文本报告（完整哈希、从未出站、座席模拟披露） | RC1-R3-W5A-20260826 | API read routes | scripts/ancestry.ts, creator-demo-dry-run.ts, tests/demo-scenes.test.ts | no | yes | UNIT_VERIFIED + dry-run beat | Git |
| `scripts/ancestry.ts` | operator tool (CLI) | `pnpm demo:scene3`：`--base/--workspace/--action|--latest/--json`；退出码 0/1/2 | RC1-R3-W5A-20260826 | scripts/lib/ancestry.ts | Moon / judges | no | yes | OPERABLE | Git |
| `scripts/demo-scenes.ts` | operator tool (CLI) | `pnpm demo:scene1|2|3` 分发器；scene 2 在 W4 前诚实以 `scene_pending`（退出码 2）退出（E4） | RC1-R3-W5A-20260826 | creator-demo-dry-run.ts, ancestry.ts | Moon / judges | no | yes | OPERABLE | Git |
| `scripts/lib/dev-data-root.ts` | operator-tool library | dev 实例数据根分类（空／仓库根／非 dev 作用域／规范 live 路径一律拒绝）；纯函数 | RC1-R3-W5A-20260826 | 无 | scripts/dev-instance-main.ts | no | yes | UNIT_VERIFIED | Git |
| `scripts/dev-instance-main.ts` | dev instance entry | 接入 `classifyDevDataRoot`：空 `--data` 不再解析为仓库根（2026-08-26 stray instance 回归） | RC1-R3-W5A-20260826 | scripts/lib/dev-data-root.ts | creator-demo-dry-run.ts | no | yes | OPERABLE | Git |
| `scripts/creator-demo-dry-run.ts` | dry run (scene 1) | 新增第 22 个 beat `ancestry_command`：对 Session B 输出运行谱系折叠并与脚本自身观测核对 | RC1-R3-W5A-20260826 | scripts/lib/ancestry.ts | pnpm demo:scene1 | no | yes | OPERABLE | Git |
| `tests/demo-scenes.test.ts` | root test | scene 脚本存在与分发语义；谱系折叠／渲染在合成夹具上的确定性与披露断言 | RC1-R3-W5A-20260826 | scripts/lib/ancestry.ts | root gate | no | yes | active | Git |
| `tests/dev-data-root.test.ts` | root test | dev 数据根分类回归（空值、仓库根、非 dev 作用域、live 路径、允许位置） | RC1-R3-W5A-20260826 | scripts/lib/dev-data-root.ts | root gate | no | yes | active | Git |
| `package.json` | config | 新增 `demo:scene1/2/3` 脚本 | RC1-R3-W5A-20260826 | scripts | pnpm | no | yes | active | Git |
| `README.md` / `docs/VIDEO_SCRIPT.md` / `scripts/README.md` | guide | 可运行场景表（claim→command→engine）；视频每场景秒预算改为 1:30–2:00 总长；scripts 目录登记三项新入口 | RC1-R3-W5A-20260826 | 无 | readers | no | yes | active | Git |
| `packages/controller/src/followup-prepare.ts` | source | R3 W4：`creation.followup.prepare` 适配器（解析器 + 确认服务双端口，独立读回）、派生 followUp 视图、到期 pass（服务主体执行人类事先授权的动作） | RC1-R3-W4-20260826 | action-adapters, proposal-gate, creator-cards | apps/api server, tests | no | yes | UNIT_VERIFIED + dry-run scene 2 | Git |
| `packages/controller/src/action-adapter-set.ts` | source | 适配器集合的唯一来源（API 与行为钉定共用），避免手抄漂移 | RC1-R3-W4-20260826 | action-adapters, followup-prepare | server, behavioral-ci | no | yes | UNIT_VERIFIED | Git |
| `packages/controller/src/policy.ts` | source | 新增服务主体的 `preparation` 域自主车道（其余裁决不变，不变量 80） | RC1-R3-W4-20260826 | capabilities | proposal-gate | no | yes | UNIT_VERIFIED | Git |
| `packages/controller/src/capabilities.ts` | source | 登记 `creation.followup.prepare`（preparation 域，none approver，service+human，notifyOwner） | RC1-R3-W4-20260826 | contracts | policy, docs generator | no | yes | UNIT_VERIFIED | Git |
| `packages/controller/src/proposal-gate.ts` | source | ADAPTER_BACKED 集合纳入 preparation 域；action.request 无显式 scope 时由适配器声明效果范围 | RC1-R3-W4-20260826 | capabilities | all gate callers | no | yes | UNIT_VERIFIED | Git |
| `packages/controller/src/service-identities.ts` | source | 新增 `CONTINUUM_FOLLOWUP_PREPARER_SERVICE_ID` | RC1-R3-W4-20260826 | 无 | server, tests | no | yes | active | Git |
| `packages/contracts/src/proposal.ts` | source | EffectDomain 新增 `preparation` | RC1-R3-W4-20260826 | 无 | controller | no | yes | UNIT_VERIFIED | Git |
| `packages/controller/test/followup-prepare.test.ts` | test | 注入时钟触发、完整审计链、幂等、撤销授权拒绝、约束拒绝、依赖未结算失败、三次失败隔离、策略车道 | RC1-R3-W4-20260826 | followup-prepare | controller gate | no | yes | active | Git |
| `packages/controller/test/behavioral-ci.test.ts` | test | 适配器覆盖钉定改用规范适配器集合；新增 preparation 域自主车道钉定（previewBaseVerdict） | RC1-R3-W4-20260826 | capabilities, policy | controller gate | no | yes | active | Git |
| `apps/api/src/server.ts` | source | `now`／`followUpGraceMs`／`followUpPollMs` 选项；规范适配器集合与晚绑定确认端口；`creatorCards`／`egressSelectionFor`／`resolveFollowUpContext` 提升；到期 pass 轮询（启动／唤醒／定时）；`/creator-cards` 附 followUp | RC1-R3-W4-20260826 | controller | web, scripts | no | yes | INTEGRATED | Git |
| `apps/api/src/minds-task-routes.ts` | source | `findLive`／`discard`；`GET /minds-tasks/prepared?requestId=`（404 `PREPARATION_NOT_LIVE`） | RC1-R3-W4-20260826 | 无 | web, adapter port | no | yes | INTEGRATED | Git |
| `apps/api/test/followup-api.test.ts` | test | HTTP：followUp 派生视图、人类 standing authorization、注入时钟、prepared 路由诚实 404 | RC1-R3-W4-20260826 | server | api gate | no | yes | active | Git |
| `apps/web/index.html` | source | 卡片 followUp 状态（scheduled／due／prepared／refused／failed）、「授权一次」按钮、「审阅代理准备的清单并确认」路径；newsletter 平台标签 | RC1-R3-W4-20260826 | API | users | no | yes | LOCAL_OPERABLE | Git |
| `scripts/creator-demo-seed.ts` | operator tool | `--with-followups`：excerpt 记忆、第三张卡、grant、禁止约束、两条 standing authorization（全部人类身份、幂等） | RC1-R3-W4-20260826 | API | dry run | no | yes | OPERABLE | Git |
| `scripts/creator-demo-dry-run.ts` | operator tool | `--scene 2` 弧线（scheduled → correction → fired → agent manifest includes correction → human confirm → refused → restart → result/ancestry）；scene 1 尾部复用 | RC1-R3-W4-20260826 | seed, dev-instance, ancestry | demo:scene1/2 | no | yes | OPERABLE | Git |
| `scripts/dev-instance-main.ts` | dev instance entry | `--followup-grace-ms`／`--followup-poll-ms` | RC1-R3-W4-20260826 | server | dry run | no | yes | OPERABLE | Git |
| `scripts/demo-scenes.ts` / `tests/demo-scenes.test.ts` | operator tool / test | scene 2 改为委托 dry run `--scene 2`（占位符移除） | RC1-R3-W4-20260826 | dry run | judges | no | yes | OPERABLE | Git |
| `docs/INVARIANTS.md` / `docs/LIMITATIONS.md` / `docs/ARCHITECTURE.md` / `docs/CAPABILITIES.md` | docs | 不变量 80、限制 #174、§3.6 自主后续准备数据流、能力表重生成（38 项） | RC1-R3-W4-20260826 | 无 | readers | CAPABILITIES generated | yes | active | Git |
| `docs/VIDEO_SCRIPT.md` / `README.md` / `scripts/README.md` / `DECISIONS.md` | docs | scene 2 行 5a–5d 落地；README 场景表与要求映射更新；脚本登记；D-013 | RC1-R3-W4-20260826 | 无 | Moon / judges | no | yes | active | Git |
| `docs/TEST_REPORT.md` / `docs/EVIDENCE_MANIFEST.md` / `docs/GROUND_TRUTH_STATEMENT.md` / `docs/LIMITATIONS.md` | evidence | W4 切片证据段（scene 2 22/22、controller 295、api 71、root 178、修复前失败如实记录）、证据行、§13 H4/§5 差异、#175 更正 | RC1-R3-W4-20260826 | logs | Moon / judges | no | append-only | CURRENT | Git |
| `docs/COLOPHON_SEAL_IMPLEMENTATION_REVIEW_PACKET.md` | review packet | 重冻结 `0.2.19-experimental`：四个钉定文件因 W4 切片变更；Seal 本体未变；审查状态不变 | RC1-R3-W4-20260826 | pinned sources | tests/colophon-seal-implementation-review.test.ts | no | refreeze only | experimental_not_reviewed | Git |
| `tests/preparation-lane-cannot-spend.test.ts` | root test | D-013 条件：`preparation` 车道结构性不可花费（适配器无传输句柄；端口仅 prepare/findLive/discard；模块不命名发送路径；API 绑定不含 confirm；登记项无花费记录；单发送者门仍在） | RC1-R3-CLOSE-20260826 | production sources | root gate | no | yes | active | Git |
| `packages/controller/test/followup-prepare.test.ts` | test | 新增密封 Proxy 端口用例：完整门路径下只触达 prepare/findLive（D-014） | RC1-R3-CLOSE-20260826 | followup-prepare | controller gate | no | yes | active | Git |
| `DECISIONS.md` / `docs/HANDOFF_REPORT.md` | decision log / session handoff | Moon 收盘裁定 D-014–D-018（D-013 确认+条件、rc2 确认、cap 与差额归因 NOT YET GIVEN、重启 HOLD 两阶段）；会话收盘记录 §8 | RC1-R3-CLOSE-20260826 | 无 | Moon | no | append-only | CURRENT | Git |

| `docs/CANARY_SHOT_LIST.md` | docs | 录制的 live canary 的分镜、旁白与 D-022 #4–#6 屏幕泄露标记（P2） | RC1-LANDING-20260826 | `docs/VIDEO_SCRIPT.md`、`docs/CANARY_RUNBOOK.md` | Moon（录制） | no | yes | staged | Git + file-recovery `RC1-LANDING-20260826` |
| `docs/SUBMISSION_STAGING.md` | docs | DoraHacks BUIDL 表单字段、描述、赛道理由、可见性引文状态、声明→证据审计（P1；取代 `docs/BUIDL_SUBMISSION_DRAFT.md`） | RC1-LANDING-20260826 | `docs/JAM-RULES.md`、README | Moon（提交） | no | yes | staged | Git |
| `DECISIONS.md` / `docs/CANARY_RUNBOOK.md` / `docs/EVIDENCE_MANIFEST.md` / `docs/LIMITATIONS.md` / `BACKLOG.md` / `README.md` / `docs/BUIDL_SUBMISSION_DRAFT.md` | docs | D-022 槽位 + D-023–D-025；runbook §6 修订；证据 §5；#176；B-011；README 三场景 quickstart；草稿标注 SUPERSEDED | RC1-LANDING-20260826 | 无 | Moon / judges | no | yes | staged | file-recovery `DECISIONS.md（备份）__20260826-223232__RC1-LANDING-20260826__c58722ae.md` |
| `docs/EVIDENCE_PACKET_PUBLIC_20260826.md` | evidence | 录制 live canary 的公开层证据包（ID→内容哈希标签、余额→标签、差额保留；A2 重放比对与 Anchor 复验） | RC1-LANDING-20260826 | `.agent-tmp/evidence-20260826/` 实录文件 + `build-evidence-packet.mjs` | judges / video description | generated from live records | regenerate only | staged | private full layer in `.agent-tmp/evidence-20260826/EVIDENCE_PACKET_FULL_20260826.md` |
| `docs/CANARY_RUNBOOK.md` / `docs/HANDOFF_REPORT.md` / `DECISIONS.md` / `docs/EVIDENCE_MANIFEST.md` | docs | Phase 0 FREEZE：runbook §7（rc3 身份、余额区间、STOP 阶梯、优雅停止）、handoff §9、D-027、证据行 | RC1-FREEZE-20260827 | `.agent-tmp/evidence-20260826/P0-stop.log` | Moon | no | yes | staged | Git（bundle 见 BACKUP_MANIFEST 下一提交） |
| `apps/web/studio/js/views/{app,help,memory,proof,refusal,result}.js` / `js/flows.js` / `js/components/toast.js` / `styles/content.css` | source | Studio SHOULD 面（Memory 出处芯片与 why-retained、Result/Credits 五节点谱系与逐字 as-sent、Proof 抽屉、五问 Help、Toast）：由 `5f00619` 逐字节恢复自 `788209d`，再由 `6644cf3` 补齐到规格 | ELEVATION-E1-20260827 | `js/api.js`、`js/dom.js`、`js/components/*`、i18n | `js/main.js` | no | yes | operable_stub_lane_browser_verified | Git（tag `pre-elevation`；bundle 见 `docs/elevation-20260827/`） |
| `apps/web/studio/js/notifications.js` / `js/domain/notification-policy.{js,d.ts}` | source | E1.2：每次任务/卡片状态转换的 aria-live + toast；浏览器 Notification 仅在所有者按铃、浏览器授权、标签页隐藏且转换为 settled/refused 时触发（默认关闭，权限只在铃的点击处理器内请求） | ELEVATION-E1-20260827 | `js/domain/state-display.js`、`js/store.js` | `js/main.js` | no | yes | operable_stub_lane_browser_verified | Git |
| `apps/api/src/minds-task-routes.ts`（新增 `POST /minds-tasks/discard`） | source | 取消气闸时释放一条在册确认挑战（零权威写入、绝不重新 prepare、已确认/过期/未知回 `not_live`），消除 `CONFIRMATION_CAPACITY_REACHED` 死角 | ELEVATION-E1-20260827 | `MindsTaskApiService.findLive/discard` | Studio `api.js` Cancel | no | yes | unit_verified_and_stub_lane_verified | Git |
| `scripts/studio-browser-qa.ts` | script | 系统 Chrome headless + DevTools 协议的 Studio 浏览器 QA（J1–J11、64 格矩阵、axe 注入、泄漏/溢出扫描、contact sheet 与账本） | ELEVATION-E1-20260827 | 运行中的 stub dev lane、可选本地 `axe.min.js` | 操作者 / Phase E 证据 | no | yes | operable | Git |
| `tests/studio-notifications.test.ts` / `tests/studio-elevation-evidence.test.ts` | test | E1.2 纯策略与壳合同；`docs/elevation-20260827/screens` 账本必须完整（64/64 真 PNG、J1–J11 PASS、axe 0、泄漏 0、溢出 0），否则根门失败 | ELEVATION-E1-20260827 | 上述源码与账本 | `pnpm check` 根级测试清单 | no | yes | active | Git |
| `docs/elevation-20260827/README.md` / `E1-EXPERIENCE-SYSTEM.md` / `screens/**` | evidence | Phase E 证据目录说明、E1.1+E1.2 报告、真实截图（78 PNG）、`qa-ledger.json` 与 contact sheet | ELEVATION-E1-20260827 | `scripts/studio-browser-qa.ts` | Moon / judges | screens 由脚本生成 | 报告可改；截图只能由重跑生成 | evidence | Git |
| `apps/api/src/task-projection-paging.ts` / `apps/api/test/task-projection-paging.test.ts` | source/test | E1.3.1：沿 store 既有 `(createdAt, actionId)` 游标走完全部任务投影页（每页 100、上限 200 页、游标不前进即失败关闭）；`creatorCards()` 与 `/api/health` 使用，派生不再止于最新 100 条 | ELEVATION-E1-20260827 | `ContinuumSQLiteStore.listMindsTaskProjections` | `apps/api/src/server.ts` | no | yes | unit_verified_integrated | Git |
| `apps/api/src/server.ts`（`GET /api/health`、`followUpScanScope`）/ `apps/api/src/main.ts`（`CONTINUUM_FOLLOWUP_SCAN_SCOPE`）/ `apps/api/test/health-api.test.ts` | source/test | E1.3.2 特性开关（默认 `default_workspace`，行为不变；`all_bound_workspaces` 逐 Workspace 跑同一 follow-up pass）与 E1.3.3 四字段健康视图（无路径/ID/余额，只读不唤醒） | ELEVATION-E1-20260827 | store、MindsTaskApiService.activeChallengeCount | 操作者/监督器、Studio | no | yes | unit_verified_integrated_stub_lane | Git；审查包重冻结 0.2.21 |
| `packages/storage-sqlite/src/store.ts`（`listBoundWorkspaceIds`）/ `packages/storage-sqlite/test/bound-workspaces.test.ts` | source/test | E1.3.2：只读枚举持有操作者绑定的 Workspace（首次绑定顺序）；无 schema 变更 | ELEVATION-E1-20260827 | `workspace_operator_bindings` | `apps/api/src/server.ts` follow-up pass | no | yes | unit_verified | Git；审查包重冻结 0.2.21 |
| `docs/COLOPHON_SEAL_IMPLEMENTATION_REVIEW_PACKET.md`（0.2.21） | docs | Phase E E1.3 重冻结：恰好 `server.ts`/`main.ts`/`store.ts` 三个钉定集成文件摘要更新；Seal 本体逐字节未变 | ELEVATION-E1-20260827 | 钉定文件 | `tests/colophon-seal-implementation-review.test.ts` | no | refreeze only | active | Git |
| `docs/elevation-20260827/E1.3-BACKEND-ERGONOMICS.md` / `screens/E1.3-health.png` | evidence | E1.3 报告与 `/api/health` 真实渲染截图（stub lane 三个时刻的 JSON 记录） | ELEVATION-E1-20260827 | dev lane | Moon | 截图由 Chrome headless 生成 | 报告可改 | evidence | Git |
| `docs/elevation-20260827/PROPOSAL_AUTONOMY_DESIGN.md` / `MOON_DECISIONS.md` / `docs/ELEVATION_ROADMAP.md` | docs | E1.4 提案自治设计（无代码；G1–G11 门、成本边界、拒绝路径、证据形状、stub/live 精确边界；待 Moon 审阅）；E1.5 等待 Moon 决定清单（未假设）；E3 赛后路线图（Moon 顺序、逐项所有者决定点） | ELEVATION-E1-20260827 | `docs/INVARIANTS.md` #80、E2.2 | Moon | no | yes | awaiting_moon_review | Git |
| `apps/api/src/challenge-journal.ts` / `apps/api/test/challenge-journal.test.ts` / `apps/api/test/durable-challenges-restart.test.ts` | source/test | E2.3：确认挑战日志——独立 SQLite 文件中的单张只追加表（issued→consumed/discarded/expired，0600，惰性 TTL）；确认服务在进程重启后从日志恢复在册挑战；stub-lane 重启证明（真实文件权威对 + Anchor + 模拟传输：prepare→全停→重启→confirm→settled，零消耗；过期与丢弃跨重启保持） | ELEVATION-E2-20260827 | `node:sqlite`、`MindsTaskApiService` | `apps/api/src/server.ts`（`confirmationChallengeJournalPath`）、`main.ts`（`CONTINUUM_CHALLENGE_JOURNAL_PATH`）、`scripts/dev-instance-main.ts` | no | yes | unit_verified_integrated_stub_lane_restart_proven | Git；审查包重冻结 0.2.22 |
| `docs/elevation-20260827/E2.3-DURABLE-CHALLENGES.md` / `screens/E2.3-working-after-restart.png` | evidence | E2.3 报告（为何用独立文件而非 schema v15 → MD-8）、测试与 8899 stub lane 重启 transcript、重启后结算任务的 Studio 截图 | ELEVATION-E2-20260827 | dev lane | Moon | 截图由 Chrome headless 生成 | 报告可改 | evidence | Git |
| `ELEVATION_REPORT.md` | report | Phase E 落地报告：前后对照、逐项交付（测试+截图）、切除项、门禁、备份、监听证明、Moon 决定清单与 [WORK COMPLETION REPORT] | ELEVATION-GATE-20260827 | `docs/elevation-20260827/`、`docs/STATUS.md` | Moon / judges | no | yes | partially_completed_disclosed | Git |
| `README_SUBMISSION.md` | guide | 评委 10 分钟路径（按 tag 克隆 → 打开 `screens/index.html` → `verify` → 三个场景）、层级声明（FLOOR live / TARGET 确定性）、`PARTIALLY_COMPLETED` 框架、未裁决 MD 以「recommendation, unruled」呈现、canary 状态行、相对链接 | PHASE-F-20260827 | `ELEVATION_REPORT.md`、`docs/elevation-20260827/` | judges / Moon | no | yes | judge_entry | Git |
| `docs/elevation-20260827/F-STATE-PROBE.md` / `submission/jam-page-2026-08-27.{png,txt}` / `submission/jam-page-curl-405-human-verification.html` | evidence | Phase F S0 只读状态探针逐字输出、canary 账本推导（RETIRED）、评审页要求提取（截止 2026-08-28 23:59 HKT；视频与仓库链接必需）与页面证据 | PHASE-F-20260827 | headless Chrome / DevTools | Moon / judges | 页面证据由浏览器生成 | 探针文件只追加 | evidence | Git |
| `docs/elevation-20260827/MOON_DECISIONS.md`（Phase F rulings 段）/ `docs/EXECUTION_PLAN_R3.md`（§13–§14） | docs | R1–R5 逐字记录（MD-1 (b)、MD-2 GO、MD-4 GO 改序、MD-5..8 OPEN、E2.1/E2.2 不启动）；R3 追加 Phase E 行状态与 §Phase F 指针（只追加） | PHASE-F-20260827 | Moon 传输 | all work | no | append-only | active | Git |
| `docs/elevation-20260827/F-REHEARSAL.md` / `submission/judge-contact-sheet-rc5-file-url.png` / `README.md`（克隆位置说明）/ `README_SUBMISSION.md`（同上，指针改为 `rc5.1-elevation`）/ `docs/LIMITATIONS.md` #178 | docs/evidence | Phase F S3 干净克隆彩排记录：README 链接全部解析、`file://` contact sheet 64/64 渲染（截图）、`verify` 在 `/private/tmp` 克隆下失败 → DEFECT-01（#178）→ 唯一 docs 级修正（克隆到主目录）→ 重新门禁与 `rc5.1-elevation` | PHASE-F-20260827 | `scripts/build-secret-broker.ts`、`apps/secret-broker/native/KeychainACLManager.swift` | judges / Moon | 截图由 headless Chrome 生成 | yes | active | Git |
| `docs/elevation-20260827/submission/FORM_PAYLOAD.md` | docs | Phase F S5：DoraHacks BUIDL 表单逐字段最终内容（仓库链接与视频链接留 OWNER 占位；联系人留空）、登录墙证据说明与所有者提交步骤；提交本身只能由 Moon 完成 | PHASE-F-20260827 | `F-STATE-PROBE.md`、`README_SUBMISSION.md` | Moon | no | yes | ready_for_owner | Git |
| `apps/api/src/continuity/{resolver,store,engine,pass,routes}.ts` | source | Phase G2 连续性核心：约束解析器（纯函数：作用域包含、过期、取代、优先级、K=5、INV-4/INV-5 规则提取）、附属只追加存储（`continuum-continuity.sqlite`：Constraint 元数据、Resolution、Outcome、Proposal、Abstention、Authorization）、引擎（Outcome 后验、INV-2 提案/弃权谓词、INV-1 仅读 Authorization 的验证器）、pass（结算后跑）、路由（`/continuity`、remember-this→仅约束、decline→候选约束、grant/revoke） | PHASE-G2-20260827 | 权威投影、loopback 至既有门禁路由 | `apps/api/src/server.ts` | no | yes | integrated_stub_lane_rehearsed | Git |
| `apps/api/test/continuity-{resolver,engine,store,core-story}.test.ts` | test | INV-1..INV-5、D2、C1–C4、FB1–FB3、AU2 的单元与 HTTP 级彩排（真实文件权威 + Anchor + 模拟传输：纠正→全停→重启→下一任务输出改变→Outcome 引用约束；硬约束违规→重生成一次→阻断；提案→拒绝+理由→确认约束→重启→同触发→弃权引用；授权→自动准备→撤销→停止） | PHASE-G2-20260827 | continuity 模块 | `pnpm check` | no | yes | active | Git |
| `scripts/check.ts`（P0）/ `apps/api/src/server.ts`（A2 `/`→Studio、G2 接线）/ `apps/api/src/main.ts`（`CONTINUUM_CONTINUITY_STORE_PATH`）/ `scripts/dev-instance-main.ts`（D3 stub 遵循软约束、硬约束一次重生成）/ `apps/web/studio/js/views/help.js`（Advanced → Console） | source | DEFECT-02 环境归一（快照前预建 `.agent-tmp` 任务父目录，检测不变）；MD-1(b) 落地；G2 接线 | PHASE-G2-20260827 | — | 根门、Studio | no | yes | active | Git；审查包重冻结 0.2.23 |
| `docs/phase-h/AUTHORITATIVE_TIMELINE.md`、`docs/phase-h/PHASE_H_AMENDMENTS.md`、`docs/phase-h/live/ATTEMPT_LEDGER.md`、`docs/phase-h/live/C3_LIVE_READINESS.md`、`docs/phase-h/live/c3-dry-run/c3-dry-run.json`、`docs/phase-h/time-source-capture.txt`、`docs/phase-h/ws7/ADJUDICATION_TABLE.md`、`docs/phase-h/ws7/EVIDENCE_HYGIENE.md` | evidence/ruling | Phase H C2 closing amendments (owner rulings R-H1…R-H6, WS-7 adjudication, evidence hygiene, authoritative timeline, C3 live readiness) — landed in `0a214d0` without registry rows; registered here as rc7.1 gate bookkeeping | PHASE-H-C2-20260828 (registered by RC7.1-ENGLISH-FIXTURE-20260828) | — | readers, root gate | no | yes | active | Git |
| `scripts/creator-demo-seed.ts`、`scripts/sample-seed.ts`、`scripts/dev-instance-main.ts`（presentation only）、`scripts/creator-demo-dry-run.ts`、`tests/demo-scenes.test.ts`、`DEMO_FLOWS.md`、`CAPABILITIES.md`、`docs/phase-h/WS8_STORY_AND_VIDEO.md` | source/test/docs | rc7.1-elevation: English SAMPLE fixture and deterministic SAMPLE reply presentation (`Applied remembered guidance: …`, `SAMPLE · …` titles), exact-string regression pins, truthful judge-facing wording; semantics (memory types, subjects, scopes, task dependencies, the machine-checkable rejected phrase) unchanged | RC7.1-ENGLISH-FIXTURE-20260828 | `apps/api/dist`（built） | `pnpm up`、`demo:scene1/2`、root gate | no | yes | active | Git；untracked closing docs: executor recovery copies (`pre-edit-RC7.1/MANIFEST.md`, out-of-tree) |
| `docs/STATUS.md`、`docs/project-map/file-registry.json` | generated | regenerated by `status:generate` / `generate-file-registry` for the rc7.1 landing projection (gate bookkeeping only) | RC7.1-ENGLISH-FIXTURE-20260828 | root gate | root gate | yes | regenerate-only | active | Git |
| `scripts/creator-demo-seed.ts`（`--with-followups` records the Phase-G2 prepare Authorizations）、`packages/controller/src/followup-prepare.ts`（`Task:` label）、`apps/web/studio/i18n/{en,zh-Hans}.json`（empty-state copy）、`tests/cold-start-journey.test.ts`（new: the judge's first minute on a fresh lane） | source/test/i18n | rc7.1 follow-up S′: 4a scene-2 preparer gating (seed-only), 4b presentation label, 4c empty-state copy + cold-start journey gate test (`RC7_1_GATE_X_RECORD.md` §4) | RC7.1-DECISIVE-20260828 | `apps/api/dist`（built） | `demo:scene2`、`pnpm up`、root gate | no | yes | active | Git |
