# packages

Continuum 的内核和业务包。所有包必须独立声明职责、依赖、错误行为和测试；不得包含指向任何外部仓库的路径或本地链接（ADR-004）。

当前已实现并接入根门禁的运行包：`memory-kernel`、`contracts`、
`colophon`、`colophon-seal`、`continuum-memory-domain`、`storage-sqlite`、`minds-adapter`、`controller`、
`agency`、`reconciliation` 与公开只读的 `bazaar-trust-lens`。Personal Trust Lens
的个性化解释在 Controller/API 组合层接线，公开包本身仍无 Key、无消息、无 Equip。
`demo-data` 只保留隐私
安全的演示数据边界说明，尚未提供可执行数据生成器。API、Web 与常驻 Worker 入口
位于 `apps/`；生产部署仍未实现。

`colophon` 是 Creator 产品主线的内嵌 Contribution Airlock，不是独立第二产品；它只
包含确定性的哈希、单调收窄、事件链、重放和 recall 分类，不访问 Minds、网络、Key
或 SQLite。权威追加由 `storage-sqlite` 承担，人类决定由 `controller`/Gate 承担。

`colophon-seal` 是同一产品主线内的本地实验 Trust Core：实现 Canonical Claim、域分离
Ed25519 证据、A/N/D/T 正交保证、k-of-n Non-equivocation、版本化 conformance corpus、
Reject Coverage Matrix、朴素 Oracle、P1—P8、Merkle/Checkpoint/Status、纯数据 Bundle
与逐属性验证报告；它不读文件/网络/SQLite/私钥。当前 D2/T0/review none，不是
COSE/SCITT/WebAuthn Profile，也未通过独立审查。
