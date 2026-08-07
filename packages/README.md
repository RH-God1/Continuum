# packages

Continuum 的内核和业务包。所有包必须独立声明职责、依赖、错误行为和测试；不得包含指向任何外部仓库的路径或本地链接（ADR-004）。

当前已实现并接入根门禁的运行包：`memory-kernel`、`contracts`、
`continuum-memory-domain`、`storage-sqlite`、`minds-adapter`、`controller`、
`reconciliation`。`demo-data` 只保留隐私安全的演示数据边界说明，尚未提供可执行
数据生成器。API 与 Web 入口位于 `apps/`；常驻 Worker 和生产部署仍未实现。
