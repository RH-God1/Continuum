# Continuum 备份策略

> status: minds_readonly_gate_completion_baseline_verified

## 项目与外部位置

- 项目根目录：`/Users/r/Documents/ChatGPT/香港黑马`
- 外部备份根目录：`/Users/r/Backups/Continuum`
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
- 当前 Journal Head Anchor：`/Users/r/Backups/Continuum/journal-anchors/continuum-live-anchor.sqlite`（Schema v4 真实本地库；仓库外、数据库目录外、同文件系统；不是第二设备备份）
- 上一已验证基线：`CONTINUUM-BASELINE-20260806-100917-ee5afdc8`（ADR-003 与 Steps 10—12 后）
- 历史已验证基线：`CONTINUUM-BASELINE-20260806-080605-585947d7`（主体系统落地后，含 git 历史与 live 数据库）
- 更早已验证基线：`CONTINUUM-BASELINE-20260806-061201-3a50bd5f`（首次真实 Minds 闭环后）
- 更早已验证基线：`CONTINUUM-BASELINE-20260806-033029-f6480969`（Step 9 完成后里程碑）
- 历史已验证基线：`CONTINUUM-BASELINE-20260805-173138-5674b730`（Step 9 修改前）、`CONTINUUM-BASELINE-20260805-163818-f64be252`（Step 7.5/8 前）、`CONTINUUM-BASELINE-20260805-220156-8f2cdfa3`（Step 1—7 前，均保留）
- 当前恢复来源：已验证外部基线、尚未提交的 Git 工作树与本轮补丁记录。Git 不能替代外部基线。

外部备份根目录已由用户确认为上述绝对路径。任何后续高风险范围若超出当前基线，仍须在首次修改前重新判断是否需要新的范围级恢复点。Journal Anchor 与快照承担不同职责：前者检测 Memory Journal Head 回退，后者提供可恢复文件副本；二者不能互相替代。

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

创建前计算源内容指纹并查询 `BACKUP_MANIFEST.md`；相同源路径、范围和内容哈希的已验证备份必须复用。正式文件清单统一排除任意层级的 `node_modules`、`dist`、`coverage` 和 `.agent-tmp`。验证至少包含文件数、大小、逐文件 SHA-256 清单和抽样读取；数据库阶段还必须执行隔离恢复演练。带锚点的数据库恢复必须同时验证数据库实例身份、锚点文件、Head Vector 与 `pnpm journal-anchor:verify`。

## 恢复规则

恢复前停止 Continuum API、CLI、Worker 和 Web 写入；把当前失败版本保存为独立候选；从 Manifest 中的准确路径恢复 `snapshot/`；使用 `manifest/SOURCE_SHA256SUMS.txt` 核对逐文件哈希、权限和依赖；恢复与数据库实例匹配的 Journal Anchor（不得对旧主库沿用新锚点）；重新安装未纳入备份的依赖；运行 `pnpm check`、`pnpm journal-anchor:verify`、受影响包测试和重启恢复测试。外部备份与锚点不得由智能体自行删除。
