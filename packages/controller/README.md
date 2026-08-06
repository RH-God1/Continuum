# @continuum/controller

模型外 Capture-to-Memory 控制器。当前状态：
`STEP_7_CAPTURE_TO_MEMORY_UNIT_AND_RESTART_VERIFIED`。

## 当前实现

- 从请求幂等键生成稳定 Source/Event/Operation/Memory UUIDv4 形 ID；
- 先保存不可变 SourceEvent，再调用可替换的 `CaptureMemoryExtractor`；
- 严格验证 Minds Invocation Receipt、Proposal、Source ID、Quote 和 UTF-16 Offset；
- 拒绝模型提供额外 `status`、重复候选和 Capture 中的 Simulation；
- 预验证全部候选后，原子追加 Proposed → Evidence Bound → Pending Review；
- 只允许 Human 将 Pending Review 变为 Active 或 Rejected；
- 保持审批 Version CAS、精确重试幂等和竞争审批失败关闭；
- 持久化 Validated Extraction，重启后不再次调用模型即可恢复；
- 以 `SQLiteMindsAuditSink` 持久化并去重 Minds 调用回执。

`MindsBackedCaptureExtractor` 只依赖 `MindsAdapter` 接口；API 层必须提供一次性、
内容绑定的出站授权，Controller 不读取 API Key。

## 验证

```bash
pnpm --filter @continuum/controller typecheck
pnpm --filter @continuum/controller test
pnpm --filter @continuum/controller build
```

15 项测试覆盖完整批准闭环、本地 Minds Adapter/SQLite Audit 集成、拒绝、越权字段、假 Source ID、假 Quote/Offset、
Unicode Offset、批量原子性、重复候选、Simulation 隔离、请求漂移、回复缓存、
审批幂等、竞争审批、SQLite 审计和进程重启恢复。

## 尚未实现

冲突检测／解决、Grounded Context Builder、Grounded Recall、Continue Work、
Commitment、交付防火墙和 API/Web 接线属于步骤 8 以后，本步骤没有提前实现。
