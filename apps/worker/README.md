# @continuum/worker

注意力 Worker 的**规则与执行逻辑已实现并完成本地接线验证**，位于
`packages/controller/src/attention-desk.ts`（注册规则、门发射、预算、TTL、
复浮），当前由两个入口触发：CLI `live-minds.ts attention`（运行一次确定性
扫描）与 API `POST /api/workspaces/:ws/attention/sweep`。

本目录保留给未来的**常驻调度形态**（定时自动扫描的独立进程）。这是刻意
的部署延迟，不是缺失能力：扫描本身是幂等纯函数，常驻化只是加一个定时器
与进程管理，属 Step 13 部署议题。在那之前不放置空壳代码。
