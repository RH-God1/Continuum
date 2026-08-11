# Continuum Project Structure

> updated: 2026-08-10
> project_root: `/Users/r/Documents/ChatGPT/香港黑马`

## 顶层目录

| path | purpose | runtime authority | edit policy |
|---|---|---|---|
| `apps/` | 本地产品入口：API、Web、Seal Verifier CLI、桌面启动器与 Worker 扫描库 | API/Web/CLI 是本地操作面，不是记忆权威 | 源码可改；`dist/` 为生成产物 |
| `packages/` | Kernel、合同、Colophon、领域、存储、Adapter、Controller、Agency、Reconciliation 与只读 Bazaar Trust Lens | `storage-sqlite` 中的记忆事件与 Colophon 谱系日志是各自权威；投影和 Trust Lens 报告非权威 | 按包 README 与测试修改 |
| `scripts/` | 根级验证、生成文档、Journal Anchor 操作与唯一 live Minds CLI | 操作入口；本身不是权威数据 | 任何外部效果必须保留显式门禁 |
| `tests/` | 根级结构／边界／测试清单负向测试 | 无 | 必须由显式 inventory 收录 |
| `docs/` | 架构、合同、ADR、Colophon Seal 安全审查规范、声明、限制和测试证据 | 文档；生成文档除外 | `STATUS.md`／`CAPABILITIES.md` 禁止手改 |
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
| `packages/colophon` | Contribution Airlock：Artifact/Capsule/Context 哈希、单调收窄、谱系状态机、重放与 recall 分类 | UNIT_VERIFIED |
| `packages/continuum-memory-domain` | 证据、状态、冲突、Recall／Simulation 规则 | UNIT_VERIFIED |
| `packages/colophon-seal` | 实验 Canonical Claim、Ed25519 证据、A/N/D/T 正交保证、Non-equivocation、Conformance Corpus/Oracle、Merkle/Checkpoint、Bundle 与逐属性 Verifier | EXPERIMENTAL_LOCAL_OPERABLE_D2_T0 |
| `packages/storage-sqlite` | Schema v12、记忆与 Colophon 只追加权威／投影、Seal 验证观察、审计／回执、Personal Trust Lens explanation、座席绑定、Workspace-scoped agency 投影、agency／action／observation／impact 日志、重放、Anchor 绑定准入 | INTEGRATED |
| `packages/minds-adapter` | 第一方 Minds Transport、降敏错误边界和可验证 Adapter | READONLY_HEALTH_VERIFIED |
| `packages/bazaar-trust-lens` | 公开 Minds Bazaar 的只读装备前能力尽调、证据账本、离线报告与本地 delta；个性化解释由 Controller 组合，不污染公开包 | LOCAL_OPERABLE_READONLY_CATALOG_VERIFIED |
| `packages/controller` | Capture、Gate、Review、Recall、Continue、Attention、Promotion，以及模型外 Colophon 计划/确认路径 | INTEGRATED |
| `packages/agency` | 确定性智能体引擎：约束图、上下文编译器、计划推导、授权解析、影响传播与修复、双向可靠性 | UNIT_VERIFIED |
| `packages/reconciliation` | 用量与原生记忆置换观测 | UNIT_VERIFIED |
| `packages/demo-data` | 演示数据边界说明；不得混入 live 数据 | DOCUMENTED_ONLY |

`apps/secret-broker` 不是领域 package，而是用户级宿主集成应用：源码与回归在仓库内，
签名安装产物位于 `~/Library/Application Support/ContinuumSecretBroker`，不进入 Git、
SQLite 或项目备份中的秘密数据。

Colophon Seal 的实验核心位于 `packages/colophon-seal`，分离进程入口位于
`apps/colophon-verifier`。冻结 v0.1 规范及其原始审查 Digest 仍位于
`docs/COLOPHON_SEAL_SECURITY_AND_EVIDENCE_SPEC.md` 与
`docs/COLOPHON_SEAL_CRYPTO_REVIEW_PACKET.md`。当前 v0.2 Assurance supplement、
ADR-011 和版本解释位于 `docs/COLOPHON_SEAL_ASSURANCE_PROFILE_V0_2.md`、
`docs/adr/ADR-011-colophon-seal-orthogonal-assurance-program.md` 与
`docs/colophon-seal/`；它们没有改写冻结 v0.1，也没有批准生产密码学。精确实现源码摘要、
修复清单、开放问题与审查结论模板位于
`docs/COLOPHON_SEAL_IMPLEMENTATION_REVIEW_PACKET.md`，并由根级测试逐文件校验。现有
`packages/colophon` 继续代表 ADR-008 MVP/Airlock。

## 应用与入口

| entry | purpose | external effect |
|---|---|---|
| `apps/api/src/main.ts` | 打开主库和预建锚点，启动 127.0.0.1 API 并服务 Web；SIGTERM/SIGINT 优雅停机；组合本地 Colophon；服务端凭据齐备时另行组合唯一的 Personal Trust Lens explanation provider | Colophon 仅本地 SQLite 写入、零 Minds；公开报告零消耗；最终 Ask Mind 才可能产生一次 Minds 调用 |
| `apps/web/index.html` | Creator Colophon Page + Continuity Desk；Colophon 使用准备→精确展示→人工确认→执行，并把人工交接与 Provider unknown 边界持续显示 | 仅调用同源本地 API；复制 Capsule 由用户显式点击，Continuum 不自动发送 |
| `apps/colophon-verifier/src/cli.ts` | 离线实验 Seal 验证进程；分离读取 Bundle、Trust Store 和可选 Non-equivocation input，输出 A/N/D/T、外部门与稳定退出码 | 无网络、无 SQLite 写入、无私钥；共享核心/T0，不是独立实现或生产批准 |
| `apps/desktop/launcher-template.zsh` | 桌面启动器唯一事实源；构建时替换项目根占位符 | 生成 `Continuum.app`；运行期启动/停止本地 API 并打开浏览器 |
| `apps/worker/src/bin.ts` → `main.ts` → `scanner.ts` | 常驻扫描进程（`corepack pnpm worker:start`）：环境配置失败关闭（含必填 Journal Anchor）、拒绝在非 READ_WRITE 上运行、首轮立即执行、确定性 pass、latch 停止、最小间隔、SIGTERM/SIGINT 优雅停机 | 仅经门写入（注意力发射）；无网络、不读 API Key |
| `apps/secret-broker/native/SecretBroker.swift` | Codex／Claude Code 共用的原生 Keychain API Broker；编译期 provider/operation、读 Key、固定路由、降敏与最小审计 | 当前只注册只读 Minds GET；Key 仅存在于 Broker 进程内 |
| `apps/secret-broker/src/channel.ts` → `cli.ts` / `mcp-server.ts` | 无 Key 协议、只读 `minds` 兼容 CLI 与 stdio MCP；Shell、Codex、Claude Code 共用同一受限客户端 | 只访问本机 `0600` Unix Socket；不读 Keychain，不接收任意 URL/Header/HTTP 方法，也不向任意进程注入凭据 |
| `packages/bazaar-trust-lens/dist/src/cli.js` | `search`／`inspect` 只读访问公开 Bazaar；`diff` 比较两份本地 JSON；HTML 只写 stdout | `search`／`inspect` 仅固定官方公开 GET；无 Key、无 Equip、无 Minds 消息；`diff` 零网络 |
| `scripts/check.ts` | 根级结构、边界、测试、类型和构建门禁；步骤无法运行或失败时显式报告 | 无网络；生成包 `dist/` |
| `scripts/build-desktop-app.ts` | 组装 `Continuum.app`（Info.plist、启动器、zsh/plutil 校验），可安装到指定目录 | 写 `apps/desktop/dist` 与安装目标；仅替换自有标识的旧 Bundle |
| `scripts/lib/nested-pnpm.ts` | 嵌套 pnpm 调用解析（npm_execpath → corepack → 裸 pnpm） | 无 |
| `scripts/run-root-tests.ts` | 将根级测试发现结果解析为具体文件后运行 Node tests；空目录失败 | 无 |
| `scripts/journal-anchor.ts` | 本地主库／外部日志头锚点 bootstrap 或 verify | 仅本地 SQLite 文件 |
| `scripts/live-minds.ts` | 唯一真实 Minds 操作入口；doctor 仅执行清单／详情／余额 GET | doctor 只读；其他命令须经双重同意才可产生 Cognition／记忆出站 |
| `scripts/build-secret-broker.ts` | 编译 Swift Broker/ACL 工具、hardened-runtime ad-hoc 签名、签名验证与无网络自检 | 只写生成产物；不读取 Keychain、不联网 |
| `scripts/install-secret-broker.ts` | 原子安装 Broker、三份无 Key 客户端、受限 Shell 兼容入口与 LaunchAgent 文件；不启动服务 | 写用户级安装路径；不读取或修改 Keychain ACL |
| `scripts/verify-secret-broker.ts` | 核验权限、签名、Socket、ACL、两端 MCP、Shell 兼容入口、任意进程拒绝、恶意路由预拒绝与日志/进程环境泄漏 | 只读验证；不读或输出 Key 值 |
| `scripts/generate-status.ts` | 运行完整门禁并生成 `docs/STATUS.md` | 无网络；修改生成文档 |
| `scripts/generate-capability-docs.ts` | 从 typed registry 生成能力表 | 无网络；修改生成文档 |

## 数据与恢复边界

- `data/live/continuum.sqlite`：仍为 Schema v10（2026-08-10 v9→v10 纯追加加入
  Colophon 权威日志与空投影；迁移前既有权威摘要保持不变）、本机真实合同证据；不得直接用 sqlite
  命令修改业务表。当前源码 Schema v12（v11 Seal 记录 + v12 Anchor 准入）只在隔离
  测试库验证，未打开或迁移 live 数据库。
- `data/live/live-identity.json`：live Workspace／User／Request 身份、匹配
  Anchor 路径与 API 端口的非秘密记录（桌面启动器的唯一配置来源）；不得放
  API Key。
- `/Users/r/Backups/Continuum/journal-anchors/continuum-live-anchor.sqlite`：
  与 live v10 数据库配对的仓库外 v2 Journal Head Anchor，覆盖 Memory Workspace heads 与全部
  已登记 authority journal heads；不覆盖所有派生／证据表，也不是第二设备备份。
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
