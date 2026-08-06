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
