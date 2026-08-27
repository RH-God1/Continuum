# Continuum Project Structure

> updated: 2026-08-27
> project_root: `/Users/r/Documents/ChatGPT/香港黑马`

## 顶层目录

| path | purpose | runtime authority | edit policy |
|---|---|---|---|
| `apps/` | 本地产品入口：API、Web、Seal Verifier CLI、桌面启动器与 Worker 扫描库 | API/Web/CLI 是本地操作面，不是记忆权威 | 源码可改；`dist/` 为生成产物 |
| `packages/` | Kernel、合同、Colophon、领域、存储、Adapter、Controller、Agency、Reconciliation 与只读 Bazaar Trust Lens | `storage-sqlite` 中的记忆事件与 Colophon 谱系日志是各自权威；投影和 Trust Lens 报告非权威 | 按包 README 与测试修改 |
| `scripts/` | 根级验证、生成文档、Journal Anchor 操作与唯一 live Minds CLI | 操作入口；本身不是权威数据 | 任何外部效果必须保留显式门禁 |
| `tests/` | 根级结构／边界／测试清单负向测试 | 无 | 必须由显式 inventory 收录 |
| `bin/` | 所有者演示助手（Phase G2 · H3）：`demo-reset` 把 SAMPLE 开发通道恢复到演示前状态（停开发实例、把 `data/dev/up` 改名搁置、重启并重新播种） | 无；仅回环与 `data/dev/` | 只可修改脚本；不得放数据 |
| `docs/` | 架构、合同、ADR、Colophon Seal 安全审查规范、声明、限制和测试证据 | 文档；生成文档除外 | `STATUS.md`／`CAPABILITIES.md` 禁止手改 |
| `data/` | 本机运行数据；当前 `data/live/` 保存窄范围真实合同证据 | `continuum.sqlite` 是本地权威数据库 | 禁止手工编辑、覆盖或删除 |
| `archive/` | 不再参与运行的只读保留物；当前保存切换前的 v12 数据库，匹配 Anchor 位于项目外归档路径 | 无；归档内容不是当前产品输入 | 只读保留、成对恢复；禁止删除或接回运行时 |
| `.agent-tmp/` | 可重建的任务临时产物与隔离 rehearsal | 无 | 不进入正式清单、备份或 Git |
| `.git/` | Continuum 独立版本历史 | 版本证据，不替代数据备份 | 禁止破坏性重写 |
| `node_modules/` | 包管理器生成依赖 | 无 | 生成产物，不进入备份 |

`archive/2026-08-11-live-v12-retirement/` 保存切换前的 v12 数据库及精确归档清单；
匹配 Anchor 位于
`/Users/r/Backups/Continuum/journal-anchors/archive/2026-08-11-live-v12-retirement/`。
该数据对仅供所有者审计和成对恢复，不参与运行、构建或验证。
`archive/2026-08-13-legacy-sync-paid-path/` 保存 Gate C 关闭后按「归档而非删除」
移入的旧同步付费 Trust Lens Provider 工厂源码（原 `apps/api/src/live-trust-lens.ts`），
恢复条件见其 `README.md` 与根 `ARCHIVE_MANIFEST.md`；它不参与构建、验证或运行时，
静态单发送者门禁（`tests/minds-single-sender.test.ts`）阻止其回到产品面。ADR-004 的更早历史证据束
仍按其 `ARCHIVE_MANIFEST.md` 登记保留于外部位置，也不参与当前产品。
`archive/2026-08-27-g2-superseded-screens/` 保存 Phase G2 浏览器 QA 不再生成的 Phase F 截图（`J7-airlock-x-thread.png`，`git mv` 归档而非删除；见其 `README.md` 与 `ARCHIVE_MANIFEST.md` `G2-SUPERSEDED-SCREENS-20260827`），不参与任何构建、测试、门禁或运行时。

根门禁要求下列由当前正式文件推导的一、二级目录全部在本图中明示：
`apps`, `apps/api`, `apps/colophon-verifier`, `apps/desktop`,
`apps/secret-broker`, `apps/web`, `apps/worker`, `data`, `docs`, `docs/adr`,
`docs/colophon-seal`, `docs/project-map`, `docs/superpowers`,
`docs/review-20260827`, `docs/video-kit-20260827`, `docs/elevation-20260827`, `docs/phase-h`,
`docs/elevation-20260827/screens`, `docs/superpowers/specs`,
`docs/superpowers/plans`, `packages`, `packages/agency`,
`packages/bazaar-trust-lens`, `packages/colophon`, `packages/colophon-seal`,
`packages/continuum-memory-domain`, `packages/contracts`, `packages/controller`,
`packages/demo-data`, `packages/memory-kernel`, `packages/minds-adapter`,
`packages/reconciliation`, `packages/storage-sqlite`, `scripts`, `scripts/lib`,
`tests`, `bin`, `archive`, `archive/2026-08-11-live-v12-retirement`,
`archive/2026-08-13-legacy-sync-paid-path`, `archive/2026-08-27-g2-superseded-screens`。逐文件精确投影位于
`docs/project-map/file-registry.json`。

## Package Map

| package | responsibility | current state |
|---|---|---|
| `packages/memory-kernel` | 严格 JSON、Canonical JSON、SHA-256、事件链 | UNIT_VERIFIED |
| `packages/contracts` | 跨层 Zod 合同与 branded identifiers | UNIT_VERIFIED |
| `packages/colophon` | Contribution Airlock：Artifact/Capsule/Context 哈希、单调收窄、谱系状态机、重放与 recall 分类 | UNIT_VERIFIED |
| `packages/continuum-memory-domain` | 证据、状态、冲突、Recall／Simulation 规则 | UNIT_VERIFIED |
| `packages/colophon-seal` | 实验 Canonical Claim、Ed25519 证据、A/N/D/T 正交保证、Non-equivocation、Conformance Corpus/Oracle、Merkle/Checkpoint、Bundle 与逐属性 Verifier | EXPERIMENTAL_LOCAL_OPERABLE_D2_T0 |
| `packages/storage-sqlite` | Schema v14（v13 兼容读 + 显式 v13→v14 迁移）、记忆与 Colophon 只追加权威／投影、Seal 验证观察、审计／回执、Personal Trust Lens explanation、独立 Workspace 操作者和 Mind 座席绑定、Workspace-scoped agency 投影、agency／action／observation／impact 日志、重放、Anchor 绑定准入 | INTEGRATED |
| `packages/minds-adapter` | 第一方 Minds 合同、可验证 Adapter、Broker read/effect 双通道客户端与降敏故障分类 | INTEGRATED_DURABLE_TASKS_LANDED_BROKER_PATH_REVERIFIED |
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
| `apps/api/src/main.ts` | 打开主库和预建锚点，启动 127.0.0.1 API 并服务 Web；SIGTERM/SIGINT 优雅停机；组合本地 Colophon；为 Personal Trust Lens 组合只经原生 Broker 的 explanation provider，并立即清除继承的旧 Key 环境变量 | Colophon 仅本地 SQLite 写入、零 Minds；公开报告零消耗；只有服务端消费精确一次性确认后才允许 Broker 发起一次 Minds 调用 |
| `apps/web/index.html` | Creator Colophon Page + Continuity Desk；Colophon 使用准备→精确展示→人工确认→执行，并把人工交接与 Provider unknown 边界持续显示 | 仅调用同源本地 API；复制 Capsule 由用户显式点击，Continuum 不自动发送 |
| `apps/web/studio/index.html` → `js/main.js` | Studio 原生 ESM 工作室（Phase E）：Today、Working、Memory（出处芯片、why-retained、项目/工作线筛选）、气闸、预检、Result/Credits（逐字 as-sent、五节点谱系）、Proof 抽屉、五问 Help、Toast、通知铃（默认关闭、权限门控、仅隐藏标签页且 settled/refused）与双语主题壳；Console 仍是默认入口（MD-1 待 Moon） | 同源本地 API；DEMO 为确定性零消耗，任何真实发送仍必须人工确认；取消气闸释放服务端挑战；真实浏览器渲染门禁于 Phase E 通过（J1–J11、64 格、axe 0，见 `docs/elevation-20260827/`） |
| `apps/web/studio/js/continuity-flows.js`, `views/today.js`, `views/memory.js`, `views/result.js`, `views/authorizations.js`, `views/decline.js`, `components/proposal.js`, `continuity-view.js`, `dto-views.js` | Studio Phase G2 面：Today 注意力预算 3、待确认折成一张卡、提案卡（批准／不是现在→候选边界）、Memory 边界区（序号、来源、通道、撤回／替换、记录表单）、结果出处芯片与阻断拒绝面、授权抽屉（锁按钮，与边界分离 — INV-3）、健康横幅 | 仅调用本地 `/continuity*`、`/api/health` |
| `apps/colophon-verifier/src/cli.ts` | 离线实验 Seal 验证进程；分离读取 Bundle、Trust Store 和可选 Non-equivocation input，输出 A/N/D/T、外部门与稳定退出码 | 无网络、无 SQLite 写入、无私钥；共享核心/T0，不是独立实现或生产批准 |
| `apps/desktop/launcher-template.zsh` | 桌面启动器唯一事实源；构建时替换项目根占位符 | 生成 `Continuum.app`；运行期启动/停止本地 API 并打开浏览器 |
| `apps/worker/src/bin.ts` → `main.ts` → `scanner.ts` | 常驻扫描进程（`corepack pnpm worker:start`）：环境配置失败关闭（含必填 Journal Anchor）、拒绝在非 READ_WRITE 上运行、首轮立即执行、确定性 pass、latch 停止、最小间隔、SIGTERM/SIGINT 优雅停机 | 仅经门写入（注意力发射）；无网络、不读 API Key |
| `apps/secret-broker/native/SecretBroker.swift` | Codex／Claude Code 共用的原生 Keychain API Broker；编译期 provider/operation、读 Key、固定路由、降敏与最小审计 | 六个固定 Minds GET 走 read lane；`conversation.create`／`message.send` 仅接受短时、精确参数哈希绑定的 admitted-effect ticket；Key 仅存在于 Broker 进程内 |
| `apps/secret-broker/src/channel.ts` → `cli.ts` / `mcp-server.ts` | 无 Key 协议、受限 `minds` 兼容 CLI 与 stdio MCP；把无副作用 call 与需准入 execute 分离 | 只访问本机 `0600` Unix Socket；不读 Keychain，不接收任意 URL/Header/HTTP 方法，也不向任意进程注入凭据 |
| `packages/bazaar-trust-lens/dist/src/cli.js` | `search`／`inspect` 只读访问公开 Bazaar；`diff` 比较两份本地 JSON；HTML 只写 stdout | `search`／`inspect` 仅固定官方公开 GET；无 Key、无 Equip、无 Minds 消息；`diff` 零网络 |
| `scripts/check.ts` | 根级结构、边界、测试、类型和构建门禁；步骤无法运行或失败时显式报告 | 无网络；生成包 `dist/` |
| `scripts/up.ts` | `corepack pnpm up`（Phase G2 · A1）：一条命令启动 stub 开发通道（`data/dev/up/`，端口 `CONTINUUM_UP_PORT`，默认 8899）、首次自动构建、运行幂等 Sample 播种并打开 Studio；`--reset` 只改名搁置旧数据、从不删除 | 仅回环；零消耗；不触碰已安装实例 |
| `scripts/sample-seed.ts` | 幂等 Sample 播种：经 `creator-demo-seed.ts --rationale seeder:continuum.sample.v1 --with-newsletter-lane` 播种记忆，走 prepare→confirm 结算一条 LinkedIn 任务，在结算之后记录一条带后果的纠正（软边界 #1），并由连续性 pass 产生一条待定提案 | 仅回环；每行带播种者出处、可撤回 |
| `bin/demo-reset` | 见 `bin/README.md`：停 8899 开发实例（拒绝杀非开发进程）、搁置 `data/dev/up`、后台重启 `up --no-open` 并等待就绪 | 仅回环与 `data/dev/` |
| `apps/api/src/continuity/` | 行为连续性核心（Phase G2）：resolver（纯：边界解析与硬约束检查）、engine（纯：提案/弃权/验证，验证不读记忆 — INV-1）、store（追加式 sidecar SQLite）、pass、routes（`/continuity*`）；见目录 `README.md` | 仅本地 sidecar 文件；授权经回环写 W4 通道的 `action.request` 与 DelegationGrant |
| `docs/phase-h/` (`PHASE_H_CANONICAL.md` 在 `docs/` 根) | Phase H 证据目录：`INTERIM_CHECKPOINT.md`（§0.3 中期检查点与 §14 绑定）、`ws0/`（登出状态的 DoraHacks 公开页观察：截图＋文本＋`observations.json`）、`h0/attempt-N/`（两会话持久性证明脚本 `scratchpad/h0-two-session.mjs` 的每次尝试：`h0-evidence.json`、会话日志、`session-B-inputs.json`）、`ws7/RAW_HITS.md`（密钥扫描原始命中，待所有者裁决） | 只读证据；不参与运行、构建或门禁（`tests/` 不引用） |
| `scripts/studio-browser-qa.ts` | Studio 浏览器 QA：用系统 Chrome headless + DevTools 协议（Node 内建 `WebSocket`/`fetch`，零 npm 依赖）在 stub-only dev lane 上执行 J1–J11、64 格截图矩阵、可选 axe 注入、DOM 泄漏扫描与溢出检查，写入 `docs/elevation-20260827/screens/` | 只连接 `--base` 指定的 127.0.0.1 dev lane（拒绝非 demo 模式）；两次模拟确认发生在 stub 进程内；不触碰安装 API、`data/live` 或 Broker |
| `scripts/dev-gate.ts` | 无 `data/live` 检出的门禁入口（`pnpm check:dev`）：门禁时生成自声明 dev 身份夹具并仅对单次门禁子进程传入身份覆盖；规范检出下原样运行门禁 | 无网络；写 `data/dev/live-identity.json`（gitignored 夹具） |
| `scripts/build-desktop-app.ts` | 组装 `Continuum.app`（Info.plist、启动器、zsh/plutil 校验），可安装到指定目录 | 写 `apps/desktop/dist` 与安装目标；仅替换自有标识的旧 Bundle |
| `scripts/lib/nested-pnpm.ts` | 嵌套 pnpm 调用解析（npm_execpath → corepack → 裸 pnpm） | 无 |
| `scripts/run-root-tests.ts` | 将根级测试发现结果解析为具体文件后运行 Node tests；空目录失败 | 无 |
| `scripts/journal-anchor.ts` | 本地主库／外部日志头锚点 bootstrap 或 verify | 仅本地 SQLite 文件 |
| `scripts/live-minds.ts` | 显式操作员真实 Minds CLI；所有调用均走 Broker，doctor 只执行清单／详情／余额 GET | doctor 只读；其他命令还须 Workspace 操作者、Mind 座席、任务授权、预算和精确效果准入才可产生 Cognition／记忆出站 |
| `scripts/build-secret-broker.ts` | 编译 Swift Broker/ACL 工具、hardened-runtime ad-hoc 签名、签名验证与无网络自检 | 只写生成产物；不读取 Keychain、不联网 |
| `scripts/install-secret-broker.ts` | 原子安装 Broker、三份无 Key 客户端、受限 Shell 兼容入口与 LaunchAgent 文件；不启动服务 | 写用户级安装路径；不读取或修改 Keychain ACL |
| `scripts/verify-secret-broker.ts` | 核验权限、签名、Socket、ACL、两端 MCP、Shell 兼容入口、任意进程拒绝、恶意路由预拒绝与日志/进程环境泄漏 | 只读验证；不读或输出 Key 值 |
| `scripts/generate-status.ts` | 运行完整门禁并生成 `docs/STATUS.md` | 无网络；修改生成文档 |
| `scripts/generate-capability-docs.ts` | 从 typed registry 生成能力表 | 无网络；修改生成文档 |

## 数据与恢复边界

- `data/live/continuum.sqlite`：当前 Schema v14 权威数据库（2026-08-14 由所有者以
  `authority.legacy-impact-lineage.repair` 回执补齐三条历史 impact 边后执行
  `schema-migrate apply`，`migrated_and_verified`，Anchor 覆盖 all_authority_journals）。
  它保留干净切换后经正常 ProposalGate Capture → 人工 Review → APPROVE 恢复的活动记忆、
  此后真实本地运行产生的 Simulation、Attention、Gate Receipt 与 Minds 审计，以及首个
  durable Minds 任务的授权与 dispatch_expired 控制记录，以及 2026-08-15 首次真实
  付费投递的完整链（STARTED／COMPLETION_UNKNOWN／COMPLETED 审计、`settled_succeeded`
  与一条 `minds_operational_results`）；不得用 `sqlite3` 直接修改业务表。
- `data/live/live-identity.json`：live Workspace／User／Request 身份、匹配
  Anchor 路径与 API 端口的非秘密记录（桌面启动器的唯一配置来源）；不得放
  API Key。
- `/Users/r/Backups/Continuum/journal-anchors/continuum-live-anchor.sqlite`：
  与 live v14 数据库配对的仓库外 v5 Journal Head Anchor，覆盖 Memory Workspace heads 与全部
  已登记 authority journal heads；不覆盖所有派生／证据表，也不是第二设备备份。
- `archive/2026-08-11-live-v12-retirement/data/live/continuum.sqlite` 与项目外匹配
  Anchor：切换前 v12 对，精确哈希、大小与恢复方法见同目录 `ARCHIVE_MANIFEST.md`；只读、
  不参与当前运行，必须成对恢复。
- `data/live/continuum-challenges.sqlite`（E2.3，所有者下次重启后出现）：确认挑战日志——权威数据库
  旁的独立 SQLite 文件，单张只追加表（issued→consumed/discarded/expired，0600，10 分钟 TTL），
  让未确认的准备跨重启保留；它**不是**权威、不参与 Anchor，含短时 bearer secret，因此不进入外部备份
  与公开导出；`CONTINUUM_CHALLENGE_JOURNAL_PATH=off` 恢复纯进程内行为。
- `/Users/r/Backups/Continuum/...`：经 `BACKUP_MANIFEST.md` 登记的外部恢复点。
- `/Users/r/Backups/Continuum/evidence/`：外部安全证据存储。当前保存 2026-08-15
  首次付费投递探针的历史合成载荷（原仓库根部 `request.json`，`EV-REQUEST-JSON-20260815`，
  0600，SHA `1b3794ba…`；精确登记见 `ARCHIVE_MANIFEST.md`）。原始字节永不提交、
  永不打印；`.gitignore` 阻止其再次入库。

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
- `docs/review-20260827/` 保存 Studio 封面、64 格视觉矩阵账本与 QA 证据边界；
  未捕获的浏览器单元显式标记为未验证，不生成假截图。
- `docs/video-kit-20260827/` 保存 105 秒英中双语单故事脚本、SRT 与不覆盖输出的
  ffmpeg 脚手架；没有源录屏时不冒充已渲染视频。
- `docs/elevation-20260827/` 保存 Phase E（Moon，2026-08-27）逐项证据：E1/E1.3 报告、
  E1.4 设计文档、Moon 决定清单，以及 `screens/` 下由 `scripts/studio-browser-qa.ts`
  在 stub-only dev lane 上用系统 Chrome（headless，DevTools 协议）真实截取的 J1–J11 与
  64 格矩阵、`qa-ledger.json` 与 `index.html`；`tests/studio-elevation-evidence.test.ts`
  拒绝任何缺格、空 PNG、axe serious/critical、泄漏或溢出。
- 根级 `NOON_REVIEW.md` 是 Studio v1 的午间审查回执：分开已实现、已验证、
  未验证、主动删减、安全事件、Part L 自审与 Moon 决定点；它不是运行时权威。
- 根级 `DECISIONS.md`（决策／偏离记录，只追加）与 `BACKLOG.md`（一行式延期项）自 2026-08-26 起为正式
  文件；`docs/JAM-RULES.md` 为比赛规则仓库内权威（表头由 Moon 签署）；当前唯一约束权威为
  `docs/EXECUTION_PLAN_R3.md`（Moon 合并计划），`docs/EXECUTION_PLAN_R2.1.md`（逐字节正文 + 附录）与
  `docs/CLAUDE_CODE_WORK_ORDER.md` 均为已标注 SUPERSEDED 的历史记录；W0 事实陈述位于
  `docs/GROUND_TRUTH_STATEMENT.md`。
