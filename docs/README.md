# docs

Continuum 的架构、证据、限制和运行说明。文档中的计划能力必须带状态；只有代码、运行路径和当前验证共同支持的内容才能进入 `CLAIMS.md` 的已实现区域。

主要入口：`ARCHITECTURE.md`、`INVARIANTS.md`、`MINDS_PROTOCOL.md`、`CLAIMS.md`、
`LIMITATIONS.md` 和 `TEST_REPORT.md`。唯一参赛产品主线 Colophon 的冻结边界与本地
实现映射见 `adr/ADR-008-continuum-colophon.md`，需求到运行证据见
`COLOPHON_TRACEABILITY.md`。面向外部的 Colophon Seal Trust Core 候选决定见
`adr/ADR-009-colophon-seal-trust-core.md`，具名密码学专家的审查输入见
`COLOPHON_SEAL_SECURITY_AND_EVIDENCE_SPEC.md`，其精确 Digest、规范审查范围、必答问题
和交付格式见 `COLOPHON_SEAL_CRYPTO_REVIEW_PACKET.md`。v0.1 证据规范保持原字节；当前
A/N/D/T 正交保证、Reject Coverage Matrix、P1—P8、Checkpoint lifecycle 和分歧隔离
见 `COLOPHON_SEAL_ASSURANCE_PROFILE_V0_2.md` 与
`adr/ADR-011-colophon-seal-orthogonal-assurance-program.md`，版本解释/澄清/勘误索引见
`colophon-seal/README.md`。所有者此前决定“先实现，再审查”，见
`adr/ADR-010-colophon-seal-implementation-before-review.md`；当前实验源码、测试摘要与
实现级审查输入见 `COLOPHON_SEAL_IMPLEMENTATION_REVIEW_PACKET.md`。本地实现仍不是安全
批准。Bazaar Trust Lens 的边界决定见
`adr/ADR-005-bazaar-trust-lens-boundary.md`；选择性个人上下文、真实 Minds 解释、
原子收据与失败恢复见 `adr/ADR-006-personal-trust-lens-explanation.md`。公开包的运行与
文件地图见 `../packages/bazaar-trust-lens/README.md`。Codex／Claude Code 的
Keychain 隔离、编译期多 provider API Broker、旧环境变量通道停用与宿主安装边界见
`adr/ADR-007-agent-opaque-keychain-broker.md`。

Minds 持久任务首次确认后，固定 API service 能做什么、不能做什么，以及为何不能伪造
逐轮人工 reconciliation receipt，冻结在
`adr/ADR-012-prepared-minds-task-runtime-authorization.md`。该 ADR 的实现已于
commit a3a1af8 落地，耐久任务路径现在就是唯一付费路径；首个真实付费 canary 以
零发送过期（`LIMITATIONS.md` 第 156 条，已于 2026-08-15 下午 live-verified），
第二条任务于 2026-08-15 完成真实投递并 `settled_succeeded`（第 158 条，许可等级
`LIVE_PATH_PROBED`）；其余七个付费变体仍未在真实付费通道上运行过。

经所有者批准、尚未实现的跨子系统设计保存在 `superpowers/specs/`，逐文件实施计划保存在
`superpowers/plans/`。这些规格和计划只记录方向、权威边界、失败语义、执行顺序与验收条件，
不能作为能力已经实现、已经运行、已经迁移或已经上线的证据。当前 Minds 可靠任务恢复入口见
`superpowers/plans/2026-08-12-minds-reliable-task-recovery-program.md`；真实私人记忆与正式付费上线仍为
HARD NO-GO。
