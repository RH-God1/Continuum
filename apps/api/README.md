# @continuum/api

Continuum 引擎的本地 HTTP 面（Step 12）。**只绑定 127.0.0.1**——回环绑定就是
本演示面的信任边界；多写入方与远程部署形态属于 Step 13（LIMITATIONS 14）。

- 每个变更（审批、注意力动作、延续、采纳）都走与 CLI 完全相同的主体
  Proposal 门，回执持久化在 gate_receipts。
- 该面**不能消耗 Cognition**：延续端点永远运行零消耗 stub 主体；真实
  Minds 调用只存在于 `scripts/live-minds.ts` 的显式同意子命令。
- 静态演示页从 `apps/web/index.html` 提供。

启动：

```bash
pnpm --filter @continuum/api build
CONTINUUM_DB_PATH=... CONTINUUM_OPERATOR_USER_ID=usr_... \
CONTINUUM_WORKSPACE_ID=wsp_... CONTINUUM_MIND_ID=... \
node apps/api/dist/src/main.js
```

集成测试（`test/api.test.ts`）在临时库上通过纯 HTTP 走完整环路：
continue → promote → review approve → 新权威被后续延续引用 → attention
sweep/dismiss → 全部动作留下门回执。
