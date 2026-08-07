# @continuum/minds-adapter

仅服务端 Minds Builder API 边界。当前状态：
`LOCAL_CONTRACT_VERIFIED; READONLY_HEALTH_VERIFIED;
HISTORICAL_LIVE_CONTRACT_VERIFIED_ONCE`。

传输层为第一方实现 `http-client.ts`（ADR-003）：不再依赖任何厂商 SDK。
线协议事实（Base URL、`X-Api-Key`、端点路径、载荷字段、重试节奏、SSE 帧、
回复判定规则）经对官方客户端 0.1.3 的本地审计提取，并由 2026-08-06 真实
平台合同验证确认。Controller 面向 Continuum 自有 Port 和 `MindsAdapter`
接口，不接触传输细节。与被替换客户端的刻意差异：`/credits` 载荷形状漂移
抛出 `credits_protocol_drift` 类型化错误，而不是静默强制余额为 0。

当前实现包括六类隔离 Alias、完整 Prompt 协议、严格出站批准、Prompt 字节上限、
Kill Switch、本地调用窗口、Mind enabled/Cognition 检查、SSE 等待、History
Recovery、Prompt echo 拒绝、本地最大指纹水位线、caller AbortSignal 全链传播、
单一 JSON 提取、Zod/业务 ID 二次验证、Reply Fingerprint 和审计去重。只读
`listMinds` 只返回非秘密 Mind 标识与启用状态；上游响应体、原始消息、请求配置和
Error cause 不进入 Adapter 错误对象，网络错误只暴露固定分类与数字状态。

Simulation Prompt 的示例回显守卫同时覆盖：完整结构化示例回显、任一 Concept 的
标题与描述逐条回显；仅合法复用一个标题而描述不同不会误拒绝。

```bash
pnpm --filter @continuum/minds-adapter typecheck
pnpm --filter @continuum/minds-adapter test
pnpm --filter @continuum/minds-adapter build
```

合同测试全部离线。2026-08-07 另经操作者批准的受控启动边界执行了 Adapter
GET-only 健康检查：`listMinds`、`getMind`、`getCognitionBalance` 均成功，两次余额
观察一致；没有发送消息或产生可观察 Cognition 消耗。这不构成修复后付费 continuation
验证。历史上曾在用户明确授权下完成一次窄范围 live contract。依赖树中已无
`UNLICENSED` 第三方代码，原许可门禁按 ADR-003 关闭。详细协议与官方资料基线见
`docs/MINDS_PROTOCOL.md`。
