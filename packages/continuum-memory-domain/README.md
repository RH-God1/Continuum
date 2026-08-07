# @continuum/memory-domain

在模型之外执行 Continuum 的证据、状态、冲突候选和 Recall 规则；它不修改抽取内核来迎合 UI。

当前状态：`UNIT_VERIFIED`；持久化由下层 SQLite 包负责。

已实现：

- SourceEvent 原文 SHA-256 验证；
- Quote／UTF-16 Offset／Source／Memory／Workspace 精确绑定；
- `proposed → evidence_bound → pending_review → active` 专用审批路径；
- `evidence_bound` 只能通过证据验证入口到达；
- Mind 无权执行状态转换，confidence 不进入 MemoryRecord；
- Version CAS、时间倒流、非法跳转和错误 Actor 拒绝；
- Supersession 不改写旧 Claim；Simulation 只能保持 Proposed 或被拒绝；
- 层级 Scope Conflict 候选和 Recall Eligibility 解释。

测试还覆盖 Recall 的 Workspace 隔离与 Evidence Workspace 一致性。精确数量以
`docs/STATUS.md` 为准。并发事务、双记录原子 Supersession、持久化 Replay 与只读
Recovery 属于下一层 SQLite Store，不能由本包的纯领域测试冒充。
