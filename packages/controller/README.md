# @continuum/controller

Continuum 的模型外业务编排层。当前状态：`LOCAL_INTEGRATED_AUDIT_REMEDIATED`。

## 已实现

- Capture-to-Memory 与原子 COMPLETED／Extraction 交接；
- Evidence Binding、Pending Review、Human Approve／Reject；
- 冲突准入及 KEEP／SUPERSEDE／MERGE／SPLIT 整组裁决；
- Grounded Recall：单事务快照、防火墙、Nonce、诚实复验、回执、弃答与重放；
- Principal Proposal Gate：typed capability registry、三阶段精确输入摘要、TTL、
  确认义务、CAS、执行时 taint 重推导与持久限速；
- Continue Work：Stub／Mind／Stateless Provider、Workspace 重放与 append-only
  Simulation；
- Attention Desk：注册规则确定性 Card、Worker Gate、每日预算、handled 去重、
  dismiss／snooze／acted 生命周期；
- Simulation Promotion：经 Gate 原子创建 manual Source → Proposed →
  Evidence Bound → Pending Review；
- Live Gates：精确 Egress Manifest、悬空 STARTED 预检、Cognition 同意；
- Audited Operator Message：introduce STARTED／COMPLETED／FAILED 与每日上限。

## Gate 原则

外部主体只提供 Proposal 或 Simulation。执行前重新读取 Workspace 事实和证据；
调用方不能降低 taint、替换 Principal、换目标、复用另一输入的确认或绕过 Rule
Registry。审阅／裁决权威事件与成功 Gate Receipt 同一最外层 SQLite 事务提交。

`MindsBackedCaptureExtractor`、`MindsGroundedAnswerProvider` 与 Creation Provider
只依赖 Adapter Port；Controller 不读取 API Key。真实网络调用仍只能由
`scripts/live-minds.ts` 的显式同意入口组合。

## 验证

```bash
pnpm --filter @continuum/controller typecheck
pnpm --filter @continuum/controller test
pnpm --filter @continuum/controller build
```

测试覆盖正常路径、错误路径、跨 Workspace、请求／输入漂移、并发 CAS、原子回滚、
重启重放、远程 Provider 污点、规则 Worker、可信限速和 audited introduce。精确
数量见 `docs/STATUS.md`。

## 未完成边界

常驻 Worker 进程、followup 的真实生成调度、多进程部署、远程认证和生产运维不在
本包内；本地集成测试不能冒充真实 Minds 再验证或生产发布。
