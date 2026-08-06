# Continuum Archive Manifest

> created: 2026-08-06（ADR-004 全面切断）
> rule: 归档而非删除；本目录不参与任何验证、构建或运行时；仅供所有者查阅。

## `archive/2026-08-06-severance/`

| 原路径 | 归档路径 | 归档原因 | 恢复方式 |
|---|---|---|---|
| `packages/<severed>-memory-kernel/vendor/brain-kernel-local/src/digest.ts` | `kernel-provenance/brain-kernel-local/src/digest.ts` | 字节保留的前身原件；切断后内核为第一方代码，不再对照 | `git mv` 回原位（不建议；ADR-004 需先被新 ADR 推翻） |
| `packages/<severed>-memory-kernel/vendor/platform-crypto/package.json` | `kernel-provenance/platform-crypto-package.json` | 内嵌子包身份文件；crypto 已并入 `packages/memory-kernel/src/sha256.ts` | 同上 |
| `docs/DIEL_ADAPTATION_LOG.md` | `docs-provenance/DIEL_ADAPTATION_LOG.md` | 前身适配日志（证据） | 同上 |
| `docs/DIEL_EXTRACTION_AUDIT.md` | `docs-provenance/DIEL_EXTRACTION_AUDIT.md` | 前身抽取审计（证据） | 同上 |
| `docs/DIEL_EXTRACTION_MANIFEST.md` | `docs-provenance/DIEL_EXTRACTION_MANIFEST.md` | 前身抽取清单（证据） | 同上 |
| `docs/diel-baseline/**` | `docs-provenance/diel-baseline/**` | 前身来源基线收据与逐模块哈希（证据） | 同上 |
| `docs/diel-extraction/**` | `docs-provenance/diel-extraction/**` | 机器可读抽取清单（证据） | 同上 |
| `docs/adr/ADR-001-independent-governance-vocabulary.md` | `docs-provenance/ADR-001-…md` | 其对象（受控词汇边界）随零关系裁定失去意义，被 ADR-004 吸收 | 同上 |
| `scripts/capture-diel-baseline.ts` | `provenance-verifiers/capture-diel-baseline.ts` | 来源基线捕获器；无上游可对照 | 同上 |
| `scripts/verify-diel-extraction.ts` | `provenance-verifiers/verify-diel-extraction.ts` | 抽取字节验证器；已退出 `pnpm check` | 同上 |
| `scripts/lib/diel-extraction.ts` | `provenance-verifiers/diel-extraction.ts` | 验证器核心库 | 同上 |
| `tests/diel-extraction.test.ts` | `provenance-verifiers/diel-extraction.test.ts` | 验证器测试 | 同上 |

归档完整性：以上文件均经 `git mv` 移动，字节内容与移动前提交完全一致，
git 历史保留全部演变。切断前的完整仓库状态另有已验证外部基线
`ee5afdc8`（见 `BACKUP_MANIFEST.md`）。
