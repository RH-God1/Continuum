# Diel Code-Level Extraction Audit

> audit_id: CONTINUUM-DIEL-AUDIT-20260805-PHASE-1
> status: PHASE_2_DIGEST_AND_EVENT_CORE_VERIFIED
> source_commit: `3be8d24adffd0068a771a07f693b630dc11196b3`
> source_tree: `587604f1cd6ec90a0a5e97efba6dee2498b03c5d`
> source_policy: latest_committed_files_only
> diel_mutation: NONE
> independent_review: not_performed

## 已确认的实施方向

`[USER DECISION]` 采用方案 2：Diel 保持只读冻结，Continuum 以最新版已提交
Commit 作为逐模块来源身份；每个候选模块在 Continuum 中重建最小依赖闭包并
重新验证。Diel 的脏工作树、未跟踪文件和私人绝对路径不进入 Continuum。

`[CONFIRMED FACT]` 最新 Commit 的整仓 frozen install 因已提交 Lockfile 陈旧而
失败。这不被修复或隐藏，也不阻止对精确文件做模块级验证。较早 Commit
`7357954e...` 的整仓测试只作为“相同字节曾在完整测试中运行”的辅助证据，
不能替代 Continuum 当前测试。

## 审计判定

| id | 候选机制 | Diel 实现证据 | 直接测试/失败路径 | 独立性与风险 | 分类 | 当前决定 |
|---|---|---|---|---|---|---|
| DX-001 | 可移植 SHA-256 | `packages/platform-crypto/src/sha256.ts`，SHA-256 `087649c0...acdc` | 原测试 `sha256.test.ts`；7 个 Node 差分向量 + 1 个公布向量 | 无模型、凭据、文件、网络或平台私有路径；仅需标准 `TextEncoder`/TypedArray | `EXTRACT_UNCHANGED` | 已把 4 个原始文件逐字节抽取；8/8 原测试、类型检查、构建通过 |
| DX-002 | 严格 JSON、Canonical JSON、对象摘要、Deep Freeze | `brain-kernel-local/src/digest.ts`，SHA-256 `0f765d6e...71888` | 没有独立原测试；当前 7 个 Adapter 合同测试覆盖有效／敌意对象、冻结、Unicode 与摘要差分 | 依赖 DX-001；原键排序使用 `localeCompare('en')`，不能证明跨 ICU 字节一致 | `EXTRACT_WITH_ADAPTER` | 用户已批准平衡方案；Vendor 文件逐字节保留，Adapter 改用代码单元排序，7/7 通过 |
| DX-003 | Event Envelope、Append、Hash Chain、Idempotency、Replay、Restore | `brain-kernel-local/src/kernel.ts`，SHA-256 `fc129d49...5bb1`；合同 `3a2e0434...e5c9` | 原 `kernel.test.ts` 作为场景证据；当前 9 个 Continuum Event Journal 测试覆盖重放、篡改、断链、双 ID、冻结、非确定性 | 整文件直接导入 Reserve Chamber 与 First-response Arena，两者已被范围明确排除；领域合同过宽 | `REIMPLEMENT_MINIMAL` | 已只迁移可证明的不变量；内存事件核心 9/9 通过，不含持久化或 Diel 领域对象 |
| DX-004 | Intent/Result Journal 与 CAS 幂等 | `revision3-agent-gateway/src/journal.ts` `d3f7aa43...7381`；`concurrency.ts` `7b1e43ed...0807` | 原测试覆盖 crash 点、重复、篡改、越界和错误绑定 | 源码明确声明 synthetic、in-memory、non-durable、zero domain effect；不是运行时日志 | `REIMPLEMENT_MINIMAL` | 后续将其 crash/idempotency 场景转为 Continuum 合同测试，不复制其 Diel 工具领域 |
| DX-005 | Phase 0 TaskEvent、乐观序列、命令幂等 | `contracts/src/index.ts` `c9ca9c1d...538e`；`persistence/src/index.ts` `2abdad74...8f60` | 由 Domain 测试间接覆盖，无独立 Persistence 包测试 | `MemoryPersistence` 实际是进程内 Map；接口混入多租户、计费、Council 和完整 Cognition；Contracts 包还隐式依赖根级 Zod | `REIMPLEMENT_MINIMAL` | 只借鉴 expected sequence、fingerprint conflict 和 Brain scope，不抽取文件 |
| DX-006 | 文件快照持久化 | `persistence/src/file.ts`，SHA-256 `4e96e9e4...cffa` | Cognition 文件持久化测试间接覆盖 | 损坏时会移动唯一快照并从空状态启动；无事件哈希链、事务日志、SQLite/FTS、fsync 或只读隔离 | `EXCLUDE` | 不进入 Continuum；与损坏后 fail-closed/read-only 要求冲突 |
| DX-007 | PostgreSQL 辅助层 | `persistence/src/postgres.ts`，SHA-256 `cb68d0f8...7874` | 无 Continuum 所需 SQLite 测试 | 只提供 Pool/事务/迁移辅助；本阶段明确不抽取 PostgreSQL RLS | `EXCLUDE` | 不进入当前产品内核 |
| DX-008 | Recall Provenance / Source Monitoring | `cognition/src/provenance.ts`，SHA-256 `6e57b338...0150` | 有 provenance/degeneracy 测试 | 绑定 Diel `CognitiveNodeKind`、激活图和经验公式；不是 Source Quote Binding 合同 | `REIMPLEMENT_MINIMAL` | 作为“后续结合 A 优点”的设计来源，B 的事件地基完成后再实现 |
| DX-009 | Knowledge Cortex 与 Associative Graph | `cognition/src/regions/knowledge.ts`，SHA-256 `afb7fa98...3d9d` | 多个 Cognition 测试 | 依赖整个 cognition/domain/persistence；知识更新为直接 upsert，不满足 Continuum 原事件不可改 | `EXCLUDE` | 不复制整个 Cognition，也不把派生图当权威记忆 |
| DX-010 | Project Continuity Recovery Gate | `revision3-project-continuity/src/recovery.ts` `4de42ebc...2588`；合同 `3371778b...abf20` | `project-continuity.test.ts` `eee32523...ff7e` 覆盖 mismatch/quarantine | 纯离线合同但绑定 tenant/Brain/workspace/capability；README 明确无数据库、写入器或 Runtime | `REIMPLEMENT_MINIMAL` | 在 Continue Work 阶段重定义为 Continuum Workspace/Thread 恢复合同 |
| DX-011 | SQLite、FTS5、持久 Event Store | Diel 已提交树中未找到 SQLite/FTS 实现 | 无 | 目标能力在 Diel 中不存在 | `REIMPLEMENT_MINIMAL` | 必须由 Continuum 原生建设，不能声称来自 Diel |

## DX-001—DX-003 当前验证证据

- `scripts/verify-diel-extraction.ts` 只读取 Continuum 保存的冻结哈希，不读取
  Diel 源仓库；5 个 Vendor 文件与 `3be8d24...` 字节完全一致。
- 原始 Diel 测试文件保持原字节，当前在 Continuum 内运行：1 个 Test File、
  8 个 Tests，全部通过。
- `pnpm --filter @continuum/diel-memory-kernel typecheck`：退出码 0。
- `pnpm --filter @continuum/diel-memory-kernel build`：退出码 0。
- `digest-contract.test.ts`：7/7 通过；敌意对象未触发 Getter，Unicode 键序与
  Node SHA-256 字节差分通过。
- `event-journal.test.ts`：9/9 通过；覆盖 Append、双 ID 冲突、Chain、Restore、
  Replay、非确定性检测、冻结、严格头部和篡改失败关闭。
- `pnpm install --frozen-lockfile --offline`：当前安装状态退出码 0。
- 初次人工录入曾让一个 SHA-256 常量缺少两个十六进制字符；字节验证在测试
  声明前发现并修复，随后 4/4 文件重新通过。这是验证器必须永久保留的回归理由。

## 不能被提升的证据

- DX-001—DX-003 只证明摘要和内存事件核心；不证明 SQLite 持久化、事务并发、
  损坏后只读恢复、Memory Domain 或产品已完成。
- `7357954e...` 的 1453 个单元测试不等于当前 Continuum 测试。
- `3be8d24...` 的 Commit 信息中陈述的测试数不等于本次实际运行结果。
- 当前审计与测试均由同一执行系统完成，不是独立审查。

## 许可证与发布边界

`[USER REQUIREMENT]` 用户已明确授权从自己的 Diel 工作中提取代码并生成
Continuum，因此本地受控抽取可以继续。

`[CONFIRMED FACT]` Diel 已提交树中没有找到 `LICENSE`、`LICENCE`、`COPYING`
或 `NOTICE` 文件。这个事实不否定用户所有权，但不足以向比赛评委或公开仓库
证明第三方再分发条款。

`[USER DECISION REQUIRED BEFORE PUBLIC RELEASE]` 在公开提交前，需要由项目所有者
确认 Diel 源码权属与共同作者/第三方贡献边界，并为 Continuum 的抽取代码选择
明确许可证或保持私有提交。该事项不阻止当前本地实现和测试。

## 下一阶段门

用户已经批准 DX-002 平衡方案与 DX-003 最小重实现。下一阶段固定为 Continuum
Contracts 与 Memory State Machine；在其 Schema、不变量和越权负向测试通过前，
不得开始 SQLite 写入路径或 Web UI。
