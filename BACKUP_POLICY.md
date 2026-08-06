# Continuum 备份策略

> status: external_baseline_verified

## 项目与外部位置

- 项目根目录：`/Users/r/Documents/ChatGPT/香港黑马`
- 外部备份根目录：`/Users/r/Backups/Continuum`
- 当前已验证基线：`CONTINUUM-BASELINE-20260806-080605-585947d7`（主体系统落地后，含 git 历史与 live 数据库）
- 已验证基线准确路径：`/Users/r/Backups/Continuum/Continuum（备份）__20260806-080605__CONTINUUM-PRINCIPAL-SYSTEM-20260806__585947d7`
- 上一已验证基线：`CONTINUUM-BASELINE-20260806-061201-3a50bd5f`（首次真实 Minds 闭环后）
- 上一已验证基线：`CONTINUUM-BASELINE-20260806-033029-f6480969`（Step 9 完成后里程碑）
- 历史已验证基线：`CONTINUUM-BASELINE-20260805-173138-5674b730`（Step 9 修改前）、`CONTINUUM-BASELINE-20260805-163818-f64be252`（Step 7.5/8 前）、`CONTINUUM-BASELINE-20260805-220156-8f2cdfa3`（Step 1—7 前，均保留）
- 当前恢复来源：已验证外部基线、尚未提交的 Git 工作树与本轮补丁记录。Git 不能替代外部基线。

外部备份根目录已由用户确认为上述绝对路径。任何后续高风险范围若超出当前基线，仍须在首次修改前重新判断是否需要新的范围级恢复点。

## 触发条件

- 修改抽取后仍需保持原语义的 Memory Kernel；
- 修改安全、审批、权威状态或哈希链；
- 数据库 Schema 或迁移；
- 跨包大规模重构；
- 部署配置和持久卷迁移；
- 用户未提交内容可能被覆盖。

## 命名、去重与验证

备份名称采用：

```text
Continuum（备份）__<YYYYMMDD-HHMMSS>__<task-id>__<sha256前8位>
```

创建前计算源内容指纹并查询 `BACKUP_MANIFEST.md`；相同源路径、范围和内容哈希的已验证备份必须复用。正式文件清单统一排除任意层级的 `node_modules`、`dist`、`coverage` 和 `.agent-tmp`。验证至少包含文件数、大小、逐文件 SHA-256 清单和抽样读取；数据库阶段还必须执行隔离恢复演练。

## 恢复规则

恢复前停止 Continuum API、Worker 和 Web 写入；把当前失败版本保存为独立候选；从 Manifest 中的准确路径恢复 `snapshot/`；使用 `manifest/SOURCE_SHA256SUMS.txt` 核对逐文件哈希、权限和依赖；重新安装未纳入备份的依赖；运行 `pnpm check`、受影响包测试和重启恢复测试。外部备份不得由智能体自行删除。
