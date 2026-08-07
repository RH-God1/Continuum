# @continuum/memory-kernel

Continuum 的第一方内核，零运行时依赖：

- `sha256.ts` — 便携同步 SHA-256（仅依赖 TextEncoder 与 TypedArray，可在
  Node/WebKit/任意 ES2022 宿主运行）；
- `digest.ts` — 严格 JSON 守卫（拒绝访问器、Symbol 键、自定义原型、循环、
  稀疏数组、非有限数与未配对 Unicode surrogate）与宿主无关的 UTF-16 码元序
  规范化 JSON／摘要；
- `event-journal.ts` — 只追加事件日志：operation_id 幂等、逐事件摘要自
  Genesis 链接、确定性重放、失败关闭的快照恢复。

事件 Schema 标签：新事件写 `continuum.memory-kernel.event.v1`；2026-08-06
之前追加的事件在其摘要链内封存了旧标签 `FROZEN_V1_EVENT_SCHEMA_VERSION`，
读取永久接受、写入永不再用（ADR-004：改写已存历史会破坏全部摘要）。

```bash
pnpm --filter @continuum/memory-kernel typecheck
pnpm --filter @continuum/memory-kernel test
pnpm --filter @continuum/memory-kernel build
```
