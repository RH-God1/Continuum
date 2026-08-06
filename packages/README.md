# packages

Continuum 的内核和业务包。所有包必须独立声明职责、依赖、错误行为和测试；不得包含指向 Diel 原仓库的路径或本地链接。

当前 Step 1—7 已实现并接入根门禁的包：`diel-memory-kernel`、`contracts`、
`continuum-memory-domain`、`storage-sqlite`、`minds-adapter`、`controller`。
`reconciliation` 与 `demo-data` 仍未实现；应用入口尚未开始。
