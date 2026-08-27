# Continuum Archive Manifest

> created: 2026-08-06（ADR-004 全面切断）
> updated: 2026-08-06（证据束整体外移出仓库）
> rule: 归档而非删除；归档内容不参与任何验证、构建或运行时；仅供所有者查阅。

## 前身证据束（已外移出仓库）

ADR-004 裁定 Continuum 与其前身零关系。承载前身名称的全部溯源证据
（适配日志、抽取审计与清单、来源基线收据、抽取验证器及其测试、
内核 vendor 原件、ADR-001）先于 2026-08-06 移入仓库内
`archive/2026-08-06-severance/`，同日整束外移至外部备份根，
仓库工作树自此不再含任何前身名称文件。

| 项 | 值 |
|---|---|
| archive_id | `SEV-BUNDLE-20260806` |
| 外移原因 | ADR-004：产品仓库不得与前身存在任何关系；证据必须可定位、可恢复 |
| 归档束绝对路径 | `/Users/r/Backups/Continuum/continuum-severance-archive（Archive）__20260806-213109__ADR-004__b504e4b5/` |
| 内容 | 26 个文件（束内 `2026-08-06-severance/`），原仓库路径逐条记录于束内 `README.md` 与各文件的历史注册行 |
| 校验 | 束内 `CONTENT_HASHES.sha256`（26 条 SHA-256，外移后逐字节比对通过，聚合指纹 `b504e4b5`） |
| 恢复方式 | 见束内 `README.md`（含验证命令；恢复前需先以新 ADR 推翻 ADR-004，并放宽边界门禁） |
| 其他恢复源 | git 历史（`33c3e91` 及更早提交）；已验证外部基线 `ee5afdc8`（见 `BACKUP_MANIFEST.md`） |
| duplicate_status | 与基线 `ee5afdc8` 部分重叠（基线为切断前全仓快照；本束为切断证据的独立可定位副本） |
| retention_status | RETAIN（清理需所有者按 `BACKUP_POLICY.md` 明示批准） |

归档完整性：束内文件先经 `git mv` 移入仓库归档目录（字节与移动前提交
完全一致），再经哈希比对外移；git 历史保留全部演变。

## 外部项目工作副本（2026-08-11 外移出仓库）

`.agent-tmp/` 下曾有一个以**前身名称**命名的任务目录，内含另一个项目（前身项目）
的完整工作副本，含其自带 `.git`。它是 2026-08-05 某次任务的 `source` + `candidate`
对照基线，从未登记在 `FILE_REGISTRY.md`、任何 ADR 或 `docs/IDEA_PROVENANCE.md` 中。

它之所以必须外移而不是留下：`scripts/lib/repository-boundary.ts` 的
`ignoredNames` 含 `.agent-tmp`，因此 `verify:boundary` 的仓库独立性不变式
**看不到**这个目录——ADR-004 要求的边界在这一处只是扫描器的盲区，不是事实。
外移把声明与事实对齐。

它之所以是外移而不是删除：这是另一个项目的材料，不由本仓库处置。

外移后**另行改名**为不含前身名称的归档名。原目录名本身带有前身名称，因此本文件
按 ADR-004 只能以占位形式指代它——这正是 `SEV-BUNDLE-20260806` 采用可命名归档名的
同一理由。恢复时以下方内容校验为准，不依赖原名。

| 项 | 值 |
|---|---|
| archive_id | `EXT-PREDECESSOR-BASELINE-20260811` |
| 外移原因 | 另一项目的源码副本位于 Continuum 仓库内，且处于 `verify:boundary` 扫描盲区 |
| 归档束绝对路径 | `/Users/r/Backups/Continuum/archive/2026-08-11/external-predecessor-baseline（Archive）__20260805__EXT-PREDECESSOR-BASELINE-20260811__8539643e/` |
| 原仓库路径 | `.agent-tmp/CONTINUUM-<前身名称>-BASELINE-20260805/`（束内 `source/` 与 `candidate-7357954/`） |
| 内容 | 10,472 个文件；111,352,286 字节 |
| 校验 | 与路径无关的内容指纹（逐文件 SHA-256 排序后再哈希）`d334461ba74b348fb174adc36ef796c4c03e18265947857864b2370c1c0ad658`；外移与改名前后文件数一致（10,472/10,472） |
| 恢复方式 | 整目录移回 `.agent-tmp/` 下任意名称即可；它不参与 Continuum 的任何构建、测试、运行时或证据链。若恢复为原名，`verify:boundary` 会立即报 `SEVERED_NAME_PRESENT`——那是预期行为，不是回归 |
| 其他恢复源 | 该项目本体仍存在于仓库之外其自身的工作目录中；本副本另自带 `.git` 历史 |
| duplicate_status | 与该项目本体高度重叠；`candidate-7357954/` 可能是该次任务独有产物，因此整束保留而非删除 |
| retention_status | RETAIN（清理需该项目所有者决定，不由 Continuum 处置） |

## 旧同步付费路径（2026-08-13 仓库内归档）

Gate C 关闭旧同步付费入口后，API 的旧 Personal Trust Lens 付费 Provider 工厂
（在一次 HTTP 请求内 mint egress approval 并前台等待非幂等 `message.send`）
与耐久任务协议结构性冲突。按"归档而非删除"，文件整体移入仓库内归档目录；
静态单发送者门禁 `tests/minds-single-sender.test.ts` 阻止其重新出现在产品面。

| 项 | 值 |
|---|---|
| archive_id | `LEGACY-SYNC-PAID-20260813` |
| task_id | `CONTINUUM-TRUE-LANDING-20260813` |
| 归档束绝对路径 | `/Users/r/Documents/ChatGPT/香港黑马/archive/2026-08-13-legacy-sync-paid-path` |
| 内容 | 2 个文件（`README.md` 与 `apps/api/src/live-trust-lens.ts` 原字节） |
| 原仓库路径 | `apps/api/src/live-trust-lens.ts` |
| 替代能力 | `explanation.personal_trust_lens` Minds Task（`/minds-tasks/prepare` → `/confirm` → API 内 Runner 单次发送 → Task Inbox） |
| 校验 | 文件按字节原样移动（git 历史保留全部演变；归档目录含 README 说明恢复条件） |
| 恢复方式 | 见 `archive/2026-08-13-legacy-sync-paid-path/README.md`：恢复即违反单发送者门禁与 ADR-012，需先以新 ADR 推翻 |
| duplicate_status | 与 git 历史重叠（独立可定位副本） |
| retention_status | RETAIN |

## 历史探针载荷证据外移（2026-08-25 外部安全证据存储）

`request.json`（仓库根部，222 字节）是 2026-08-15 `probe.native_recall` 首次付费
投递探针的历史合成载荷（requestId／问题／`NO_VERIFIED_MEMORY_INJECTED`；无凭据、
无个人内容、从未提交进 git、无任何代码读取）。按 RC1 工作单 W1.2，它的原始字节
只保存在外部安全证据存储；仓库不再保留该文件，`.gitignore` 阻止其再次入库。
原始字节永不提交、永不打印。

| 项 | 值 |
|---|---|
| archive_id | `EV-REQUEST-JSON-20260815` |
| task_id | `RC1-W1.2`（工作单 `CLAUDE_CODE_WORK_ORDER.md` Rev 2.1） |
| classification | `REQUIRES_EXTERNAL_SECURE_EVIDENCE_STORAGE` |
| purpose | historical synthetic probe evidence（2026-08-15 首次付费投递链的关联句柄） |
| 归档束绝对路径 | `/Users/r/Backups/Continuum/evidence/request-json-live-probe（Evidence）__20260825-133507__RC1-W1.2__1b3794ba/` |
| 内容 | 1 个文件（`request.json（Evidence）__20260825-133507__RC1-W1.2__1b3794ba.json`，222 字节） |
| 权限 | 文件 `0600`（仅所有者可读写） |
| SHA-256 | `1b3794bab9701f0627a56c93ff58f392a3f34823afb90a371c1bca5ed255d054`（外移后在目标位置逐字节复验通过，先验后删；移入束目录后再次复验一致） |
| 原仓库路径 | `request.json`（仓库根部，untracked） |
| 恢复方式 | 复制回仓库根部 `request.json` 并以上述 SHA-256 校验；`.gitignore` 会继续阻止提交（预期行为） |
| duplicate_status | NEW（此前无任何已登记副本） |
| retention_status | RETAIN（清理需所有者按 `BACKUP_POLICY.md` 明示批准） |

## Phase G2 被替代的浏览器 QA 截图（2026-08-27 仓库内归档）

| 字段 | 值 |
|---|---|
| archive_id | `G2-SUPERSEDED-SCREENS-20260827` |
| task_id | `CONTINUUM-G2-20260827` |
| classification | `SUPERSEDED_EVIDENCE_RETAINED_IN_REPO` |
| purpose | Phase F 的 J7 第二次气闸截图；G2 的 J7 改为硬边界拒绝（INV-5），账本不再引用该文件 |
| 归档束绝对路径 | `/Users/r/Documents/ChatGPT/香港黑马/archive/2026-08-27-g2-superseded-screens` |
| 内容 | 2 个文件（`README.md` 与 `J7-airlock-x-thread.png` 原字节：200,148 字节，sha256 `7d8e89f4cadc9e63…`；`git mv`，历史保留于 `524a1a6` 与 tag `rc5.1-elevation`） |
| 原仓库路径 | `docs/elevation-20260827/screens/J7-airlock-x-thread.png` |
| 恢复方式 | `git mv` 回原路径，或从 tag `rc5.1-elevation` 检出 |
| duplicate_status | NEW（唯一副本随 Git 历史保留） |
| retention_status | RETAIN |

