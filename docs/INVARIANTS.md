# Continuum 不变量

> status: authoritative_design_constraints

1. **独立仓库（ADR-004 全面切断）**：正式构建、测试、运行和部署不得读取任何外部仓库；运行时代码、脚本与测试不得出现被切断前身的名字（唯一豁免：封存于历史事件摘要链内的冻结线格式字面量）。
2. **选择性抽取**：没有文件、接口、直接测试、依赖闭包和授权证据，不得复制代码。
3. **原测试不冒充当前证据**：任何历史 PASS 只用于定位；当前包必须重新运行自己的测试。
4. **事件只追加**：历史 MemoryEvent 不原地修改；纠正通过新事件和 supersession 关系表达。
5. **单一权威来源**：事件日志是权威；当前状态、FTS5、缓存和 UI 标签均为派生。
6. **模型不能自证**：Minds confidence、措辞或重复回复不能批准记忆。
7. **来源可核验**：Grounded Recall 只能引用仍有效、未被替代、符合权限和模拟隔离规则的记忆。
8. **幂等**：重复 Minds 回复、SSE、History 或重试最多生成一个 Proposal/Event。
9. **并发守卫**：同一冲突集合不能有两个并发审批同时成为 Active。自 Step 8 起由存储层在每次事件追加事务内执行的冲突准入断言强制：违反即整体回滚，而不仅是 Controller 约定。
10. **规范化哈希**：事件摘要基于 UTF-16 代码单元键顺序的唯一规范序列化，不依赖 Locale/ICU；重启后相同事件必须产生相同摘要。
11. **损坏失败关闭**：事件链或数据库损坏时进入只读/恢复状态，不继续写入。
12. **模拟隔离**：Simulation 数据不得进入事实型 Grounded Recall。
13. **秘密服务端化**：Minds 凭据永不进入浏览器、Git、测试夹具或普通日志。
14. **主动跟进有界**：必须有预算、频率、取消、失败和用户关闭路径，不能无限运行。
15. **部署持久性**：没有重启与重新部署后的数据恢复证据，不得声称已部署可用。
16. **幂等键漂移失败关闭**：同一 Operation ID 或 Event ID 绑定不同字段或 Payload 时必须拒绝，不能静默选择其中一个。
17. **出站授权内容绑定**：Minds 调用必须绑定 Workspace、任务、Payload Hash 和短期有效期；无授权、过期或内容漂移均不得发送。
18. **提取批量全或无**：同一 Proposal 的全部 Candidate 必须先通过 Source/Quote/Offset/Simulation 验证；任一失败不得留下部分 Memory。该验证自 Step 7.5 起前移至 Adapter 输出关口：不合格回复记为 FAILED，不产生 COMPLETED。
19. **完成审计与提取结果同生同灭**：capture 任务的 COMPLETED 审计与 Validated Extraction 必须在同一事务提交，并在每次打开数据库时双向校验（同一 Reply Fingerprint 互为存在条件）；配对破坏进入只读完整性失败。Adapter 自身不落盘 COMPLETED，只交接。诚实残余：原子提交前进程终止会留下悬空 STARTED，重试将再次消耗 Cognition——远端计费无法纳入本地事务，官方 API 无幂等键。该残余同样适用于 conversation 任务。
20. **回答与请求互相绑定**：Grounded Context 携带 requestId 派生的 `contextNonce`，Mind 输出必须逐字回显；Adapter 与 Controller 独立校验。没有 Nonce 回显的回复不得作为本次请求的回答提交——共享线程上的启发式归属不构成证据。
21. **有依据回答同生同灭且回执自绑定**：conversation 任务的 COMPLETED 审计与 `grounded_receipts` 回执在同一事务提交，打开时按 `interactionId` 双向校验；回执的全部索引列必须能从规范 JSON 重算，`local_abstention` 回答必须与 requestId 重算结果逐字节一致。零引用回答只能作为弃答（`mind_abstention`/`local_abstention`）持久化，不得佩戴有依据回答的包装。
22. **Recall 请求身份幂等失败关闭**：`requestId` 的重放必须与首次提交的 (workspace, questionSha256, scopePath) 完全一致才返回持久化答案；任何一项漂移都以命名字段的错误失败关闭。`askedAt` 明确不参与身份，崩溃重试才能恢复。重放结果必须以 `replayed` 处置标注并附带过期记忆注记，不得冒充新鲜回答。
23. **合同对称、策略不对称**：所有主体（human/mind/worker/service）提交同一种 Proposal 信封，走同一 gate、留下同一种回执词汇；差别只存在于策略画像。Mind 在模拟空间之外什么都不能自批；Worker 只能发出其注册规则声明的注意力条目；不存在任何 AI 专用信封或旁路。
24. **污点失败关闭**：来源按 sourceType 确定性推导 provenance（可能携带他人话语的类型一律 external_untrusted）；污点按最大严重度传播进提案；污点敏感能力在证据含 external_untrusted 时按能力清单的 taintCap 封顶，且封顶事实必须出现在决策理由里。注入（合法权限被敌意内容驱动）而非越权，是这条防线针对的真实威胁。
25. **提案 CAS 与决策过期**：提案携带 basedOnProjectionCursor 与其推理切片的 sliceSha256；切片前进则裁决 void_stale，绝不静默按已变化的世界执行。决策带 TTL 过期（void_expired），gate 以确定性重推导验证决策真伪，不信任调用方递交的 verdict。CONFIRM 义务可要求渲染上下文哈希："批准时屏幕上是什么"必须可回答。
