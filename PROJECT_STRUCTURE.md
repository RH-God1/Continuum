# Continuum 项目结构

> status: step_8_conflict_and_correction_locally_verified
> authoritative_for: repository layout and directory boundaries

## 顶层结构

| 路径 | 用途 | 当前状态 | 可否手工修改 |
|---|---|---|---|
| `apps/` | 产品运行入口：Web、API、Worker | 仅目录说明，未实现 | 是 |
| `packages/` | 内核、合同、领域、存储、适配、控制器与主体系统 gate | Step 1—9（含 7.5 原子交接与 ADR-002 主体系统）已实现并通过本地门禁；Step 10 以后未开始 | 是 |
| `docs/` | 架构、ADR、记忆模型、抽取证据、声明、限制、测试和演示；`CAPABILITIES.md` 与 `STATUS.md` 为生成投影（勿手改） | 地基文档已建立 | 是（生成文件除外） |
| `scripts/` | 离线验证、抽取和维护入口 | 边界/结构检查已实现 | 是 |
| `tests/` | 根级不变量和跨包合同测试 | 边界测试已实现 | 是 |
| `.agent-tmp/` | 当前任务的被忽略临时空间 | 按任务创建，可再生成 | 禁止放正式实现或用户数据 |

## 应用

| 路径 | 计划职责 | 当前状态 |
|---|---|---|
| `apps/web/` | Continuum Web UI | `NOT_IMPLEMENTED` |
| `apps/api/` | 服务端 HTTP API、认证后业务入口 | `NOT_IMPLEMENTED` |
| `apps/worker/` | 主动跟进、重试与后台任务 | `NOT_IMPLEMENTED` |

## 包

| 路径 | 计划职责 | 当前状态 |
|---|---|---|
| `packages/contracts/` | 跨包协议和稳定 Schema | `ZOD_V1_UNIT_VERIFIED` |
| `packages/diel-memory-kernel/` | 经审计抽取的 Diel 通用记忆机制 | `DIGEST_AND_IN_MEMORY_EVENT_CORE_UNIT_VERIFIED`; 持久化由独立 Storage 包承担 |
| `packages/continuum-memory-domain/` | Continuum 证据、状态、冲突、Capture 深度验证、Recall 规则与 Grounded 诚实/入选/弃答规则 | `DOMAIN_GUARDS_UNIT_VERIFIED_NO_PERSISTENCE` |
| `packages/minds-adapter/` | 仅服务端的 Minds Builder API 边界（COMPLETED 审计交接制） | `LOCAL_CONTRACT_VERIFIED_NO_LIVE_CALL` |
| `packages/controller/` | 模型外审批、冲突准入、冲突裁决、Grounded Recall 编排与真实调用门禁 | `STEP_9_GROUNDED_RECALL_VERIFIED`; Step 10+ 职责未实现 |
| `packages/storage-sqlite/` | Append-only Event Log、计划式事务追加、冲突准入断言、原子 Capture 完成提交、Replay、只读恢复与 FTS5 派生索引 | `PERSISTENCE_AND_REPLAY_UNIT_VERIFIED` |
| `packages/reconciliation/` | Minds 原生行为与 Verified Memory 对账 | `NOT_IMPLEMENTED` |
| `packages/demo-data/` | 明确隔离、可重建的合成演示数据 | `NOT_IMPLEMENTED` |

## 主要入口与配置

- `package.json`：根命令和 Node/pnpm 约束；
- `pnpm-workspace.yaml`：工作区边界；
- `tsconfig.base.json`：后续 TypeScript 包共享的严格选项；
- `scripts/check.ts`：当前根级验证入口；
- `scripts/live-minds.ts`：仓库唯一的真实 Minds 入口（只读 doctor 与双重同意的单次调用）；不进入 `pnpm check`，从未执行真实调用；
- `scripts/verify-diel-extraction.ts`：不读取 Diel 源路径的 Vendor 字节验证入口；
- `AGENTS.md`：Continuum 项目级权威补充规范；
- `FILE_REGISTRY.md`：所有非生成变更文件登记；
- `BACKUP_POLICY.md` / `BACKUP_MANIFEST.md`：恢复边界和备份索引。

## 生成文件与数据边界

- `node_modules/`、`dist/`、`coverage/`、`.agent-tmp/` 是可再生成内容，不登记为正式源文件。
- 当前测试会在 `.agent-tmp/` 生成并清理合成 SQLite 文件；仓库没有正式数据库、真实用户数据、真实 Minds 响应、凭据或部署产物；`dist/` 仅为可再生成的本地构建验证产物。
- 产品 SQLite 的准确绝对路径仍须由 API/部署层配置，且不得位于临时文件系统；部署前还必须验证重启和重新部署持久性。
