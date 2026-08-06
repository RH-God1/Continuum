# packages

Continuum 的内核和业务包。所有包必须独立声明职责、依赖、错误行为和测试；不得包含指向任何外部仓库的路径或本地链接（ADR-004）。

当前已实现并接入根门禁的包：`memory-kernel`、`contracts`、
`continuum-memory-domain`、`storage-sqlite`、`minds-adapter`、`controller`。
`reconciliation` 与 `demo-data` 仍未实现；应用入口尚未开始。
