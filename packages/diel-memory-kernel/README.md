# @continuum/diel-memory-kernel

经代码级审计后选择性抽取的通用 Diel Memory Kernel。该包最终必须：

- 保留可核验的原始语义和测试；
- 自包含构建、测试和运行；
- 不读取 Diel 原仓库；
- 不包含模型、凭据、私人数据、端口或治理权威；
- 每个文件都登记来源 Commit、SHA-256、测试和适配差异。

当前状态：`EVENT_CORE_UNIT_VERIFIED_NO_PERSISTENCE`。

已完成：

- Diel `platform-crypto` 的 package metadata、SHA-256 源码、入口和原测试共
  4 个文件，以及 `brain-kernel-local/src/digest.ts`，从 Commit
  `3be8d24...` 原样抽取；
- 5/5 Vendor 文件由 Continuum 保存的来源哈希验证为逐字节一致；
- 原 SHA-256 测试 8/8 与 Continuum 测试 19/19 通过，共 27/27；
- 导出接缝测试覆盖确定性 Unicode 语料、SHA-256 块边界、输出格式和
  Node `crypto` 差分对比；
- Diel 严格 Plain JSON 与 Deep Freeze 拒绝语义通过差分合同测试；
- Continuum Adapter 不使用 Diel 的 `localeCompare('en')` 权威排序，改用不依赖
  ICU／Locale 的 UTF-16 代码单元顺序，并与 Node SHA-256 对比；
- `AppendOnlyEventJournal` 已验证 Sequence、Operation/Event ID 幂等冲突、
  Payload/Event Digest、Hash Chain、严格 Restore、确定性 Replay、冻结和篡改拒绝；
- 当前类型检查和构建通过；`src/` 是 Continuum 适配／最小重实现区，Vendor
  字节不在此处被改写。

尚未完成：SQLite 持久化、事务并发、损坏只读隔离、领域状态转换守卫、召回、
派生索引和恢复演练。当前结果是经过单元验证的内存事件核心，不是持久 Event
Store，也不能称为完整 Memory Kernel 或可运行产品。
