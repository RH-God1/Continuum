# Diel Extraction Manifest

> status: DIGEST_AND_MINIMAL_EVENT_CORE_VERIFIED
> source_policy: read_only_clean_commit_only

Diel 当前脏工作树中的未提交文件明确排除在来源基线之外。用户已确认方案 2：最新版已提交 Commit 作为逐模块来源；较早的可整仓安装候选仅保留为比较证据。

## 来源基线

| field | value |
|---|---|
| source_repository | recorded only in `docs/diel-baseline/`; never a runtime dependency |
| source_commit | `3be8d24adffd0068a771a07f693b630dc11196b3` (immutable per-module source identity, not Diel release baseline) |
| source_tree | `587604f1cd6ec90a0a5e97efba6dee2498b03c5d` |
| source_archive_sha256 | `1cf98521c5a41c6ef8f3e4f43a15e0ac9d508e02d4bcb4e929172f7bb5bb2f1c` |
| source_worktree_policy | dirty and untracked content excluded |
| license_status | public redistribution unresolved; local user-directed audit only |

The selected Commit's committed lockfile is stale, so it is not treated as a
whole-repository reproducible release. Every selected file must instead pass
Continuum's byte verifier and its own independently reconstructed package tests.
The older `7357954e...` candidate supports an exact frozen install and source
tests, but two source-repository governance checks fail as recorded in
`docs/diel-baseline/BASELINE_RECEIPT.json`.

## 模块记录

每个模块必须使用以下字段，且只能在证据齐全后加入：

| id | classification | continuum_target | diel_source | diel_commit | source_sha256 | original_tests | current_test_result | dependencies | authorization | changes | semantic_preservation | adapter | status |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `DX-001` | `EXTRACT_UNCHANGED` | `packages/diel-memory-kernel/vendor/platform-crypto/` | `packages/platform-crypto/{package.json,src/index.ts,src/sha256.ts,test/sha256.test.ts}` | `3be8d24adffd0068a771a07f693b630dc11196b3` | `docs/diel-extraction/extracted-files.v1.json` + frozen hash manifest | `packages/platform-crypto/test/sha256.test.ts` | 8 original tests + 3 export-seam tests passed; typecheck/build passed; 4/4 files byte-identical | standard `TextEncoder`, typed arrays; test-only `node:crypto` and Vitest | local user-directed extraction; public redistribution pending | none inside Vendor bytes | exact for extracted files | stable Continuum export seam | `EXTRACTED_UNIT_VERIFIED` |
| `DX-002` | `EXTRACT_WITH_ADAPTER` | `vendor/brain-kernel-local/src/digest.ts` + `src/digest.ts` | `packages/brain-kernel-local/src/digest.ts` | `3be8d24adffd0068a771a07f693b630dc11196b3` | `0f765d6e0c84a1b4dfef92238e8c3e29be94f14abe94ac435d1dc2ace6b71888` | no independent source test file | 1 Vendor file byte-identical; 7 Adapter contract tests passed; typecheck/build passed | DX-001; no runtime model, credential, file, network or private path | local user-directed extraction; public redistribution pending | Vendor unchanged; Continuum runtime copy preserves strict JSON/deep-freeze semantics and changes only authoritative key ordering | UTF-16 code-unit canonicalization replaces `localeCompare('en')`; Node digest differential | `ADAPTER_UNIT_VERIFIED` |
| `DX-003` | `REIMPLEMENT_MINIMAL` | `packages/diel-memory-kernel/src/event-journal.ts` | `packages/brain-kernel-local/src/{kernel.ts,contracts.ts}` | `3be8d24adffd0068a771a07f693b630dc11196b3` | kernel `fc129d49e0a2de3d28df226e80119909545eb76b3c4dce94532dfbe020065bb1`; contracts `3a2e0434bcb75918c476676604c07d79811586e760c6d65baadf2b18854ee5c9` | `packages/brain-kernel-local/test/kernel.test.ts` (`a16332e1...c6e`) as scenario evidence only | 9 Continuum tests passed for append, idempotency conflict, hash chain, restore, replay, non-determinism, freeze and tamper paths | DX-001/DX-002 only; no Chamber, Arena, Cognition, model, credential, filesystem or Diel path | user-approved minimal reimplementation | preserves selected invariants, not Diel domain behavior or full Kernel API | Continuum generic EventAppendRequest/JournalSnapshot; SQLite adapter later | `IN_MEMORY_EVENT_CORE_UNIT_VERIFIED` |

允许的 `classification`：

- `EXTRACT_UNCHANGED`
- `EXTRACT_WITH_ADAPTER`
- `REIMPLEMENT_MINIMAL`
- `EXCLUDE`

禁止把“文档描述存在”作为“代码实现存在”的证据。
