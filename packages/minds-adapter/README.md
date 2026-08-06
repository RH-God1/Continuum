# @continuum/minds-adapter

仅服务端 Minds Builder API 边界。当前状态：
`LOCAL_CONTRACT_VERIFIED_NO_LIVE_CALL`。

传输层为第一方实现 `http-client.ts`（ADR-003）：不再依赖任何厂商 SDK。
线协议事实（Base URL、`X-Api-Key`、端点路径、载荷字段、重试节奏、SSE 帧、
回复判定规则）经对官方客户端 0.1.3 的本地审计提取，并由 2026-08-06 真实
平台合同验证确认。Controller 面向 Continuum 自有 Port 和 `MindsAdapter`
接口，不接触传输细节。与被替换客户端的刻意差异：`/credits` 载荷形状漂移
抛出 `credits_protocol_drift` 类型化错误，而不是静默强制余额为 0。

当前实现包括五类隔离 Alias、完整 Prompt 协议、严格出站批准、Prompt 字节上限、
Kill Switch、本地调用窗口、Mind enabled/Cognition 检查、SSE 等待、History
Recovery、单一 JSON 提取、Zod/业务 ID 二次验证、Reply Fingerprint 和审计去重。

```bash
pnpm --filter @continuum/minds-adapter typecheck
pnpm --filter @continuum/minds-adapter test
pnpm --filter @continuum/minds-adapter build
```

本地合同测试全部离线：没有真实网络调用、API Key 或 Cognition 消耗。依赖树
中已无 `UNLICENSED` 第三方代码，原许可门禁按 ADR-003 关闭。详细协议与官方
资料基线见 `docs/MINDS_PROTOCOL.md`。
