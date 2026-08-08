# Continuum Project Structure

> updated: 2026-08-08
> project_root: `/Users/r/Documents/ChatGPT/香港黑马`

## 顶层目录

| path | purpose | runtime authority | edit policy |
|---|---|---|---|
| `apps/` | 本地产品入口：API、Web、桌面启动器与 Worker 扫描库 | API/Web 是本地操作面，不是记忆权威 | 源码可改；`dist/` 为生成产物 |
| `packages/` | Kernel、合同、领域、存储、Adapter、Controller、Agency、Reconciliation | `storage-sqlite` 中的事件日志是权威记录 | 按包 README 与测试修改 |
| `scripts/` | 根级验证、生成文档、Journal Anchor 操作与唯一 live Minds CLI | 操作入口；本身不是权威数据 | 任何外部效果必须保留显式门禁 |
| `tests/` | 根级结构／边界／测试清单负向测试 | 无 | 必须由显式 inventory 收录 |
| `docs/` | 架构、合同、ADR、声明、限制和测试证据 | 文档；生成文档除外 | `STATUS.md`／`CAPABILITIES.md` 禁止手改 |
| `data/` | 本机运行数据；当前 `data/live/` 保存窄范围真实合同证据 | `continuum.sqlite` 是本地权威数据库 | 禁止手工编辑、覆盖或删除 |
| `.agent-tmp/` | 可重建的任务临时产物与隔离 rehearsal | 无 | 不进入正式清单、备份或 Git |
| `.git/` | Continuum 独立版本历史 | 版本证据，不替代数据备份 | 禁止破坏性重写 |
| `node_modules/` | 包管理器生成依赖 | 无 | 生成产物，不进入备份 |

仓库当前没有 `archive/` 目录。ADR-004 的历史证据束已可恢复地外移到
`ARCHIVE_MANIFEST.md` 登记的外部位置，不参与运行、构建或验证。

## Package Map

| package | responsibility | current state |
|---|---|---|
| `packages/memory-kernel` | 严格 JSON、Canonical JSON、SHA-256、事件链 | UNIT_VERIFIED |
| `packages/contracts` | 跨层 Zod 合同与 branded identifiers | UNIT_VERIFIED |
| `packages/continuum-memory-domain` | 证据、状态、冲突、Recall／Simulation 规则 | UNIT_VERIFIED |
| `packages/storage-sqlite` | Schema v7、事件／投影、审计／回执、座席绑定、agency／action／observation／impact 日志、重放、锚点 | INTEGRATED |
| `packages/minds-adapter` | 第一方 Minds Transport、降敏错误边界和可验证 Adapter | READONLY_HEALTH_VERIFIED |
| `packages/controller` | Capture、Gate、Review、Recall、Continue、Attention、Promotion | INTEGRATED |
| `packages/agency` | 确定性智能体引擎：约束图、上下文编译器、计划推导、授权解析、影响传播与修复、双向可靠性 | UNIT_VERIFIED |
| `packages/reconciliation` | 用量与原生记忆置换观测 | UNIT_VERIFIED |
| `packages/demo-data` | 演示数据边界说明；不得混入 live 数据 | DOCUMENTED_ONLY |

## 应用与入口

| entry | purpose | external effect |
|---|---|---|
| `apps/api/src/main.ts` | 打开主库和预建锚点，启动 127.0.0.1 API 并服务 Web；SIGTERM/SIGINT 优雅停机释放 SQLite 对 | 本地 SQLite 写入；无 Minds 调用 |
| `apps/web/index.html` | Continuity Desk：需要你的事按触发原因排队；按钮自述来自 `GET /api/capabilities` 共享能力目录；审批提交动作特定的服务端展示摘要 | 仅调用同源本地 API |
| `apps/desktop/launcher-template.zsh` | 桌面启动器唯一事实源；构建时替换项目根占位符 | 生成 `Continuum.app`；运行期启动/停止本地 API 并打开浏览器 |
| `apps/worker/src/bin.ts` → `main.ts` → `scanner.ts` | 常驻扫描进程（`corepack pnpm worker:start`）：环境配置失败关闭（含必填 Journal Anchor）、拒绝在非 READ_WRITE 上运行、首轮立即执行、确定性 pass、latch 停止、最小间隔、SIGTERM/SIGINT 优雅停机 | 仅经门写入（注意力发射）；无网络、不读 API Key |
| `scripts/check.ts` | 根级结构、边界、测试、类型和构建门禁；步骤无法运行或失败时显式报告 | 无网络；生成包 `dist/` |
| `scripts/build-desktop-app.ts` | 组装 `Continuum.app`（Info.plist、启动器、zsh/plutil 校验），可安装到指定目录 | 写 `apps/desktop/dist` 与安装目标；仅替换自有标识的旧 Bundle |
| `scripts/lib/nested-pnpm.ts` | 嵌套 pnpm 调用解析（npm_execpath → corepack → 裸 pnpm） | 无 |
| `scripts/run-root-tests.ts` | 将根级测试发现结果解析为具体文件后运行 Node tests；空目录失败 | 无 |
| `scripts/journal-anchor.ts` | 本地主库／外部日志头锚点 bootstrap 或 verify | 仅本地 SQLite 文件 |
| `scripts/live-minds.ts` | 唯一真实 Minds 操作入口；doctor 仅执行清单／详情／余额 GET | doctor 只读；其他命令须经双重同意才可产生 Cognition／记忆出站 |
| `scripts/generate-status.ts` | 运行完整门禁并生成 `docs/STATUS.md` | 无网络；修改生成文档 |
| `scripts/generate-capability-docs.ts` | 从 typed registry 生成能力表 | 无网络；修改生成文档 |

## 数据与恢复边界

- `data/live/continuum.sqlite`：Schema v7（2026-08-08 有人值守迁移并复验）、本机真实合同证据；不得直接用 sqlite
  命令修改业务表。
- `data/live/live-identity.json`：live Workspace／User／Request 身份、匹配
  Anchor 路径与 API 端口的非秘密记录（桌面启动器的唯一配置来源）；不得放
  API Key。
- `/Users/r/Backups/Continuum/journal-anchors/continuum-live-anchor.sqlite`：
  同文件系统、仓库外的 Memory Journal Head Anchor；不是第二设备备份。
- `/Users/r/Backups/Continuum/...`：经 `BACKUP_MANIFEST.md` 登记的外部恢复点。

停止服务后才能复制数据库。恢复必须先保留失败版本、按 Manifest 校验哈希，再运行
`pnpm check` 与 `pnpm journal-anchor:verify`。禁止自动删除备份、live 数据或归档。

## 生成与登记规则

- `dist/`、`coverage/`、`node_modules/`、`.agent-tmp/` 是生成或临时内容，不登记为
  正式源文件；
- 所有新增或修改的非生成正式文件登记在 `FILE_REGISTRY.md`；
- `docs/STATUS.md` 与 `docs/CAPABILITIES.md` 由脚本生成；
- 项目级规范在 `AGENTS.md`，全局规范在 `/Users/r/.codex/AGENTS.md`；
- 当前完整结构清单由 `scripts/verify-project-structure.ts` 使用 Git inventory 与
  显式关键启动路径验证。
