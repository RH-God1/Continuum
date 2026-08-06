# Diel Adaptation Log

> status: DIGEST_AND_EVENT_CORE_ADAPTATIONS_RECORDED

Vendor 文件本身没有修改。后续每项记录必须链接 `DIEL_EXTRACTION_MANIFEST.md` 中的来源条目和对应合同测试。

| adaptation_id | source_manifest_entry | continuum_path | change | reason | semantic_effect | contract_test | status |
|---|---|---|---|---|---|---|---|
| `DA-001` | `DX-001` / platform-crypto | `packages/diel-memory-kernel/src/index.ts` | 新增 Continuum-facing re-export；Vendor 源码保持原字节 | 给独立 Package 提供稳定入口，不让消费者导入 Vendor 内部路径 | none to `sha256Utf8`; export surface only | 原测试 8/8 + extraction verifier + built artifact differential probe | `UNIT_VERIFIED` |
| `DA-002` | `DX-002` / brain-kernel-local digest | `packages/diel-memory-kernel/src/digest.ts` | 保留 Diel Plain JSON／Deep Freeze 语义；权威键排序从 `localeCompare('en')` 改为 UTF-16 代码单元比较 | 事件哈希不得随 Host Locale 或 ICU 版本变化 | 有意改变 Canonical JSON 的键排序规则；未改变 JSON 拒绝边界 | `digest-contract.test.ts` 7/7：有效／敌意对象、冻结、Unicode 排序、插入顺序、Node SHA-256 差分 | `UNIT_VERIFIED` |
| `DA-003` | `DX-003` / brain-kernel-local kernel + contracts | `packages/diel-memory-kernel/src/event-journal.ts` | 只重建 Sequence、Append、双 ID 冲突、Payload/Event Digest、Hash Chain、Restore、Replay 与 Freeze | 原 Kernel 强耦合已排除的 Chamber/Arena/Cognition；Continuum 需要无领域依赖的地基 | 保留选定不变量，不声称保留完整 Diel Kernel API、领域投影或持久性 | `event-journal.test.ts` 9/9：正常、反向、篡改、非确定性和失败前零写入 | `IN_MEMORY_UNIT_VERIFIED` |
