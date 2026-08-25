# Continuum 备份策略

> status: colophon_assurance_program_v0_2_baseline_verified

## 项目与外部位置

- 项目根目录：`/Users/r/Documents/ChatGPT/香港黑马`
- 外部备份根目录：`/Users/r/Backups/Continuum`
- 当前 SCORE90 修复轮变更前基线（gate 指针 `current_pre_mutation_backup` 现指向此点）：`CONTINUUM-SCORE90-REPAIR-BASELINE-20260816-125535-2849bfd1`（准确路径 `/Users/r/Backups/Continuum/Continuum（备份）__20260816-125535__CONTINUUM-SCORE90-REPAIR-20260816__2849bfd1`；snapshot/ 421 个源文件与源逐一 SHA-256 相等，DB+Anchor 在线一致副本成对重开 verified/issues=[]（Schema 14），布局满足 verify-recovery-assets 的 receipt/sums/pair 合约；不含 .git、node_modules、生成物与秘密；.git 历史与 85c00158 全量克隆是相互独立的第二恢复源）
- 当前 Mutation 可逆恢复点：`CONTINUUM-TRUE-LANDING-20260813-20260813-034255-85c00158`（准确路径 `/Users/r/Backups/Continuum/Continuum（备份-可逆恢复点-非合规）__20260813-034255__CONTINUUM-TRUE-LANDING-20260813__85c00158`；同一 APFS Data 卷上的 Copy-on-Write Clone；完整保护 7,425 个项目对象（含 dirty tracked/untracked 工作树、Git 元数据、生成物与 live DB）、Desktop `Continuum.app` 和匹配 Anchor；DB/Anchor 在同一 `ATTACH` + `BEGIN IMMEDIATE` 锁窗口捕获；三份 exact/no-follow `mtree`、Git 状态、源/快照内容与独立字节级恢复演练均已复验；标记 `VERIFIED / NON_CONFORMING`，不得当作 clean/release baseline；当前 Schema 13/Anchor v4 在最新 impact-lineage 不变量下会因缺失一个 managed `derived_from` 关系而 fail closed，恢复点保真记录而不伪造合规性；不覆盖内部 SSD 物理故障）
- 已降级的历史恢复点：`CONTINUUM-IDENTITY-REVERSIBILITY-20260812-235005-389850df` 保留作审计证据，但其 `snapshot-project.mtree` 对 `.git/index` 的期望 SHA-256 `988b57c0…` 与实际 `cc6e2255…` 不符，当前只读复验 exit 2；它不再是 Reversibility Gate，不得传入 Bundle migration。一次误用 `mtree -U` 只涉及该快照 `.git`/`.git/index` 的 mtime，已精确恢复到操作前值；实际 index 哈希不一致在该操作前已存在，且恢复后的只读复验稳定再现。
- 当前活动对快照（第二次真实付费对话前，用于验证轮询重试硬化能否让调用带内完成）：`CONTINUUM-ADAPTER-POLL-HARDENING-PRESPEND-20260812-023648-f67abf17`（仅 live Schema v13 数据库 + 匹配 v4 Anchor + 非秘密 identity；每个源/副本对逐字节一致，快照 DB 只读重开 `quick_check=ok`、`user_version=13`，快照 DB+Anchor 成对只读重开 `outcome=verified`、`all_authority_journals`、0 issues；准确路径 `/Users/r/Backups/Continuum/live-data-presnapshots/continuum-live-v13（备份）__20260812-023648__CONTINUUM-ADAPTER-POLL-HARDENING-20260812__f67abf17`；理由：上一次 pre-spend 快照捕获的是首次付费与其结算之前的字节，DB `7ede7f34…`→`f67abf17…`、Anchor `b7502c07…`→`19c7b09c…`，按 23.8 属内容变更而非重复备份）
- 上一次真实付费对话前活动对快照：`CONTINUUM-MINDS-LIVE-CONVERSATION-PRESPEND-20260811-212423-7ede7f34`（仅 live Schema v13 数据库 + 匹配 v4 Anchor + 非秘密 identity；逐字节一致、只读重开 `quick_check=ok`；准确路径 `/Users/r/Backups/Continuum/live-data-presnapshots/continuum-live-v13（备份）__20260811-212423__CONTINUUM-MINDS-LIVE-CONVERSATION-20260811__7ede7f34`；理由：全树基线 `715f64e6` 捕获的是 v12 字节，不覆盖付费调用将追加的 v13 活动对）
- 当前 Minds 全面落地与结构修复前基线：`CONTINUUM-MINDS-FULL-LANDING-BASELINE-20260811-162904-715f64e6`（clean `32628da`、完整 tracked/untracked Git 工作树、live Schema v12 数据库与匹配 v3 Anchor；2598/2598 文件 SHA-256 和权限清单一致，源前后指纹稳定，checksum dry-run 零差异，DB/Anchor 成对按最终路径只读重开 verified；不含 Keychain 条目、Key 值、Broker 日志或 Socket）
- 当前 Minds 全面落地基线准确路径：`/Users/r/Backups/Continuum/Continuum（备份）__20260811-162904__CONTINUUM-MINDS-FULL-LANDING-20260811__715f64e6`
- 当前全面审查与修复前基线：`CONTINUUM-FULL-AUDIT-REPAIR-BASELINE-20260810-212011-71b0dc19`（当前完整 tracked/untracked Git 工作树、live Schema v10 数据库与匹配 v2 Anchor；2373/2373 文件 SHA-256 和权限清单一致，忽略目录时间戳后的 checksum dry-run 零差异，DB/Anchor 成对只读重开 verified；不含 Keychain 条目、Key 值、Broker 日志或 Socket）
- 当前全面审查与修复基线准确路径：`/Users/r/Backups/Continuum/Continuum（备份）__20260810-212011__CONTINUUM-FULL-AUDIT-REPAIR-20260810__71b0dc19`
- 当前 Colophon Assurance Program v0.2 实施前基线：`CONTINUUM-COLOPHON-ASSURANCE-PROGRAM-BASELINE-20260810-162903-dd225d51`（当前完整 tracked/untracked Git 工作树、live Schema v10 数据库与匹配 v2 Anchor；2267/2267 文件 SHA-256 和权限清单一致，checksum dry-run 零差异，DB/Anchor 成对只读重开 verified；不含 Keychain 条目、Key 值、Broker 日志或 Socket）
- 当前 Colophon Assurance Program v0.2 基线准确路径：`/Users/r/Backups/Continuum/Continuum（备份）__20260810-162903__CONTINUUM-COLOPHON-ASSURANCE-PROGRAM-20260810__dd225d51`
- 当前 Colophon Seal 实验实现前基线：`CONTINUUM-COLOPHON-SEAL-IMPLEMENTATION-BASELINE-20260810-130858-9cb6cac5`（当前完整 tracked/untracked Git 工作树、live Schema v10 数据库与匹配 v2 Anchor；2139/2139 文件 SHA-256 和权限清单一致，DB/Anchor 成对只读重开 verified；不含 Keychain 条目、Key 值、Broker 日志或 Socket）
- 当前 Colophon Seal 实验实现基线准确路径：`/Users/r/Backups/Continuum/Continuum（备份）__20260810-130858__CONTINUUM-COLOPHON-SEAL-IMPLEMENTATION-20260810__9cb6cac5`
- 当前 Colophon Seal 规范变更前基线：`CONTINUUM-COLOPHON-SEAL-SPEC-BASELINE-20260810-122807-9f593498`（当前完整 tracked/untracked Git 工作树、live Schema v10 数据库与匹配 v2 Anchor；2100/2100 文件 SHA-256 和权限清单已生成，内容校验无差异，DB/Anchor 成对只读重开 verified；不含 Keychain 条目、Key 值、Broker 日志或 Socket）
- 当前 Colophon Seal 规范基线准确路径：`/Users/r/Backups/Continuum/Continuum（备份）__20260810-122807__CONTINUUM-COLOPHON-SEAL-SPEC-20260810__9f593498`
- 当前 Colophon MVP 变更前基线：`CONTINUUM-COLOPHON-MVP-BASELINE-20260809-234236-3f7bfd8e`（当前完整 tracked/untracked Git 工作树、live Schema v9 数据库与匹配 v2 Anchor；2003/2003 文件 SHA-256 和权限一致，DB/Anchor 成对只读重开 verified；不含 Keychain 条目、Key 值、Broker 日志或 Socket）
- 当前 Colophon MVP 基线准确路径：`/Users/r/Backups/Continuum/Continuum（备份）__20260809-234236__CONTINUUM-COLOPHON-MVP-20260809__3f7bfd8e`
- 当前全量完成审计变更前基线：`CONTINUUM-COMPLETION-AUDIT-BASELINE-20260809-200844-1b436750`（当前完整 tracked/untracked Git 工作树、Schema v8 live 数据库与匹配 v2 Anchor；1950/1950 文件 SHA-256 和权限一致，DB/Anchor 成对只读重开 verified；不含 Keychain 条目、Key 值、Broker 日志或 Socket）
- 当前全量完成审计基线准确路径：`/Users/r/Backups/Continuum/Continuum（备份）__20260809-200844__CONTINUUM-COMPLETION-AUDIT-20260809__1b436750`
- 当前 Secret Broker CLI 修复前范围化基线：`CONTINUUM-SECRET-BROKER-CLI-BASELINE-20260809-141113-c9f63f9c`（51 个仓库源码/文档、已安装 Broker/client、LaunchAgent 与安全 Shell wrapper；逐文件 SHA-256 和权限一致；不含 Keychain 条目、Key 值、日志、Socket 或数据库）
- 当前 Secret Broker CLI 修复基线准确路径：`/Users/r/Backups/Continuum/Continuum（备份）__20260809-141113__CONTINUUM-SECRET-BROKER-CLI-REPAIR-20260809__c9f63f9c`
- 当前多 Provider Secret Channel 变更前基线：`CONTINUUM-SECRET-CHANNEL-BASELINE-20260809-002351-00627311`（当前完整脏工作树、Schema v8 live 数据库、匹配 Anchor、已安装 Broker、Codex/Claude MCP 条目及 Keychain ACL 元数据；1887/1887 文件哈希一致并成对只读重开验证；不含 Key 值）
- 当前多 Provider Secret Channel 基线准确路径：`/Users/r/Backups/Continuum/Continuum（备份）__20260809-002351__CONTINUUM-SECRET-CHANNEL-MULTIPROVIDER-20260809__00627311`
- 当前 Secret Broker 变更前基线：`CONTINUUM-SECRET-BROKER-BASELINE-20260808-230557-27e7e276`（当前完整脏工作树、Schema v8 live 数据库、匹配 Anchor、Codex/Claude/shell 主机配置及 Keychain ACL 元数据；1825/1825 文件哈希一致并成对只读重开验证；不含 Key 值）
- 当前 Secret Broker 基线准确路径：`/Users/r/Backups/Continuum/Continuum（备份）__20260808-230557__CONTINUUM-SECRET-BROKER-20260808__27e7e276`
- 当前 Personal Trust Lens 产品接线前基线：`CONTINUUM-PERSONAL-TRUST-LENS-BASELINE-20260808-200949-c3df34f8`（完整脏工作树、Schema v7 live 数据库与匹配 Anchor；1750/1750 文件哈希一致并成对只读重开验证）
- 当前 Personal Trust Lens 基线准确路径：`/Users/r/Backups/Continuum/Continuum（备份）__20260808-200949__CONTINUUM-PERSONAL-TRUST-LENS-20260808__c3df34f8`
- 当前 Bazaar Trust Lens 任务变更前基线：`CONTINUUM-TRUST-LENS-BASELINE-20260808-172235-c5be1ce5`（完整脏工作树、Schema v7 live 数据库与匹配 Anchor；1604/1604 文件哈希一致并成对只读重开验证）
- 当前 Bazaar Trust Lens 基线准确路径：`/Users/r/Backups/Continuum/Continuum（备份）__20260808-172235__CONTINUUM-BAZAAR-TRUST-LENS-20260808__c5be1ce5`
- 当前 Continuity Desk 任务完成态恢复点：`CONTINUUM-COMPLETION-20260807-220749-d2e2cebb`（commit `c1efbfe`、281 项门禁、v5 live 库与座席绑定；准确路径 `/Users/r/Backups/Continuum/Continuum（备份）__20260807-220749__CONTINUUM-CONTINUITY-DESK-20260807__d2e2cebb`）
- 当前 Continuity Desk 任务变更前基线：`CONTINUUM-BASELINE-20260807-212311-b67993d0`（clean `e7f4083`、Schema v4 live 库与匹配 Anchor；成对重开验证；准确路径 `/Users/r/Backups/Continuum/Continuum（备份）__20260807-212311__CONTINUUM-CONTINUITY-DESK-20260807__b67993d0`）
- 当前桌面落地任务完成态恢复点：`CONTINUUM-COMPLETION-20260807-205433-895a1c13`（commit `dcfba78`、269 项门禁、桌面 App 与付费 recall 复验后的完整树与匹配 Anchor）
- 当前完成态准确路径：`/Users/r/Backups/Continuum/Continuum（备份）__20260807-205433__CONTINUUM-DESKTOP-LANDING-20260807__895a1c13`
- 当前桌面落地任务变更前基线：`CONTINUUM-BASELINE-20260807-195549-7fb07f2d`（桌面落地任务首次修改前的完整脏树、live v4 数据库与匹配 Anchor；成对重开验证）
- 当前桌面落地任务基线准确路径：`/Users/r/Backups/Continuum/Continuum（备份）__20260807-195549__CONTINUUM-DESKTOP-LANDING-20260807__7fb07f2d`
- 当前只读 Minds 门禁任务完成态恢复点：`CONTINUUM-COMPLETION-20260807-184110-ade61882`（修复、254 项门禁、live 数据库复验与 GET-only 集成后的完整脏树和匹配 Anchor）
- 当前完成态准确路径：`/Users/r/Backups/Continuum/Continuum（备份）__20260807-184110__CONTINUUM-MINDS-READONLY-GATE-20260807__ade61882`
- 当前只读 Minds 门禁任务变更前基线：`CONTINUUM-BASELINE-20260807-181408-04d70b67`（完整脏工作树、live Schema v4 数据库与匹配 Anchor；成对只读重开验证）
- 当前只读 Minds 门禁任务基线准确路径：`/Users/r/Backups/Continuum/Continuum（备份）__20260807-181408__CONTINUUM-MINDS-READONLY-GATE-20260807__04d70b67`
- 当前完成后已验证基线：`CONTINUUM-BASELINE-20260807-004516-72e5f7f6`（本轮修复、Schema v4、匹配 Anchor、250 项门禁与源只读 verify）
- 当前完成后基线准确路径：`/Users/r/Backups/Continuum/Continuum（备份）__20260807-004516__CONTINUUM-AUDIT-REMEDIATION-20260806__72e5f7f6`
- 本轮变更前已验证基线：`CONTINUUM-BASELINE-20260806-224334-2294d79f`（接管暂停时脏树、开始本轮修复前）
- 本轮中间已验证基线：`CONTINUUM-BASELINE-20260807-003734-f9658061`（在发现旧 verify 改写派生 FTS 页之前，保留审计；由 `72e5f7f6` 取代）
- 当前 Journal Head Anchor：`/Users/r/Backups/Continuum/journal-anchors/continuum-live-anchor.sqlite`（匹配新建 live Schema v13 主库；v4 payload 覆盖全部 authority journals，含独立 Workspace 操作者链；仓库外、数据库目录外、同文件系统；不是第二设备备份）
- 上一已验证基线：`CONTINUUM-BASELINE-20260806-100917-ee5afdc8`（ADR-003 与 Steps 10—12 后）
- 历史已验证基线：`CONTINUUM-BASELINE-20260806-080605-585947d7`（主体系统落地后，含 git 历史与 live 数据库）
- 更早已验证基线：`CONTINUUM-BASELINE-20260806-061201-3a50bd5f`（首次真实 Minds 闭环后）
- 更早已验证基线：`CONTINUUM-BASELINE-20260806-033029-f6480969`（Step 9 完成后里程碑）
- 历史已验证基线：`CONTINUUM-BASELINE-20260805-173138-5674b730`（Step 9 修改前）、`CONTINUUM-BASELINE-20260805-163818-f64be252`（Step 7.5/8 前）、`CONTINUUM-BASELINE-20260805-220156-8f2cdfa3`（Step 1—7 前，均保留）
- 当前恢复来源：已验证外部基线、尚未提交的 Git 工作树与本轮补丁记录。Git 不能替代外部基线。

外部备份根目录已由用户确认为上述绝对路径。任何后续高风险范围若超出当前基线，仍须在首次修改前重新判断是否需要新的范围级恢复点。Journal Anchor 与快照承担不同职责：当前 v4 Anchor 检测已登记 authority journals 的头向量回退，快照提供可恢复文件副本；二者不能互相替代。旧 live v12 数据库和匹配 v3 Anchor 已分别只读归档在项目与外部 Anchor archive；它们是审计/恢复材料，不参与当前运行，也不得自动删除。

## Reversibility Gate 与 Durability Gate

Mutation 的阻塞条件只覆盖由 Mutation 新增的逻辑风险，不再把第二物理介质放在开发 Critical Path 上：

- `Reversibility Gate`（每次风险范围首次 Mutation 前，阻塞）：记录 Git HEAD 与完整 dirty/untracked 状态；以单一 SQLite Connection `ATTACH` 主库和 Anchor 并取得 `BEGIN IMMEDIATE` 锁窗口（它在 DELETE/WAL 模式下同时阻止两库 writer，又允许只读 Backup/Clone 连接；Node SQLite Backup API 在持有 IMMEDIATE 或 EXCLUSIVE 事务的同一连接上均会失败）；建立源驱动 Hash/Metadata Manifest；建立同盘 APFS Clone；用不带 `-e`/`-u`/`-U` 的 no-follow `mtree` 验证精确对象集、元数据和内容；验证 DB/Anchor 成对字节可恢复，并把当前 runtime authority 合规性作为独立字段报告。Git 只保护它实际捕获的内容，脏工作树的主要恢复责任由 Local Clone 承担。
- `Durability Gate`（周期性，非阻塞）：把已验证恢复点复制到第二物理介质、对象存储或其他独立故障域，用于覆盖内部 SSD 故障。未完成时必须报告耐久性风险，但不得据此把 `mutation_status` 置为 blocked。

Durability Archive 优先让容器承担保真，而不是把目标文件系统能力作为前置条件：先枚举源中真实存在的 metadata，再用能够保存这些字段的 archive 格式和工具生成单文件容器，对容器整体加密并做 Hash/离线恢复验证。普通 USB、exFAT 或对象存储可以承载该容器；只有测得源数据确实需要且 archive 无法表达的属性，才升级 Destination 能力要求。密码或密钥仍不得进入聊天、命令参数、日志或普通项目文件。

## 触发条件

- 修改抽取后仍需保持原语义的 Memory Kernel；
- 修改安全、审批、权威状态或哈希链；
- 数据库 Schema 或迁移；
- Journal Anchor 的首次 bootstrap、重建或位置变更；
- 跨包大规模重构；
- 部署配置和持久卷迁移；
- 用户未提交内容可能被覆盖。

## 命名、去重与验证

备份名称采用：

```text
Continuum（备份）__<YYYYMMDD-HHMMSS>__<task-id>__<sha256前8位>
```

创建前计算源内容指纹并查询 `BACKUP_MANIFEST.md`；相同源路径、范围和内容哈希的已验证备份必须复用。正式发布/登记清单可以排除任意层级的 `node_modules`、`dist`、`coverage` 和 `.agent-tmp`；Reversibility Gate 的项目恢复点必须按风险范围捕获实际 dirty/untracked 状态及恢复所需 Git 元数据，不能用发布清单替代文件系统快照。验证至少包含文件数、大小、源中实际存在的 metadata、逐文件 SHA-256 清单和抽样读取；数据库阶段还必须执行隔离恢复演练。带锚点的数据库恢复必须同时报告数据库实例身份、锚点文件、Head Vector 和 `pnpm journal-anchor:verify` 结果。对已知 `NON_CONFORMING` 现场，字节/元数据恢复可以标记 `VERIFIED`，但 runtime authority 不得伪标为 verified；迁移必须在隔离副本上 fail closed 且证明失败前后 DB/Anchor 哈希不变。

## 恢复规则

恢复前停止 Continuum API、CLI、Worker 和 Web 写入；把当前失败版本保存为独立候选；从 Manifest 中的准确路径恢复 `snapshot/`；对当前恢复点使用三份 `manifest/snapshot-*.mtree` 以 `/usr/sbin/mtree -P -f <spec> -p <root>` 只读核对，严禁 `-e`、`-u` 或 `-U`；恢复与数据库实例匹配的 Journal Anchor（不得对旧主库沿用新锚点）；重新安装未纳入备份的依赖；先在隔离副本上运行 `pnpm journal-anchor:verify`。如 receipt 已记录 runtime `NON_CONFORMING`，先经明确、可追溯且 append-only 的修复/迁移闭合该 issue，再要求 authority/Anchor verified；随后运行 `pnpm check`、受影响包测试和重启恢复测试。外部备份与锚点不得由智能体自行删除。
