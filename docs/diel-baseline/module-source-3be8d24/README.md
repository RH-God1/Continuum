# Diel 最新逐模块来源冻结

> status: IMMUTABLE_MODULE_SOURCE_IDENTITY
> source_usage: read_only_only
> whole_repository_reproducibility: FAILED_STALE_COMMITTED_LOCKFILE

本目录固定用户已确认的方案 2 来源：Diel 最新已提交 Commit。它是逐模块
抽取的不可变来源身份，不是 Diel Release 基线，也不意味着整仓通过。

- Commit: `3be8d24adffd0068a771a07f693b630dc11196b3`
- Tree: `587604f1cd6ec90a0a5e97efba6dee2498b03c5d`
- Git archive SHA-256: `1cf98521c5a41c6ef8f3e4f43a15e0ac9d508e02d4bcb4e929172f7bb5bb2f1c`
- Tracked files: `617`
- Diel worktree mutation: `NONE`

`SOURCE_HASHES.json` 由 `scripts/capture-diel-baseline.ts` 从 Continuum
`.agent-tmp/` 下的 clean detached clone 生成。正式抽取验证只读取本仓库保存的
哈希证据，不读取 Diel 私人路径。

整仓 frozen install 失败原因仍保留：该 Commit 的已提交 `pnpm-lock.yaml`
缺少 `packages/revision3-capability-registry/package.json` 所声明的
`zod@^4.1.11`。因此每个被选模块都必须在 Continuum 中重建最小依赖闭包，
重新运行原测试、类型检查和构建。
