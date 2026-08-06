# @continuum/minds-adapter

仅服务端 Minds Builder API 边界。当前状态：
`LOCAL_CONTRACT_VERIFIED_NO_LIVE_CALL`。

官方 SDK 固定为 `@animocabrands/minds-client-lib@0.1.3`，且只出现在
`official-client.ts`。Controller 面向 Continuum 自有 Port 和 `MindsAdapter`
接口，不接触 SDK 细节。

当前实现包括五类隔离 Alias、完整 Prompt 协议、严格出站批准、Prompt 字节上限、
Kill Switch、本地调用窗口、Mind enabled/Cognition 检查、SSE 等待、History
Recovery、单一 JSON 提取、Zod/业务 ID 二次验证、Reply Fingerprint 和审计去重。

```bash
pnpm --filter @continuum/minds-adapter typecheck
pnpm --filter @continuum/minds-adapter test
pnpm --filter @continuum/minds-adapter build
```

15 项本地合同测试通过。没有真实网络调用、API Key 或 Cognition 消耗；SDK npm
元数据为 `UNLICENSED`，公开提交前的许可核验仍是外部门禁。详细协议与官方资料
基线见 `docs/MINDS_PROTOCOL.md`。
