# @continuum/api

Continuum 引擎的本地 HTTP 面。当前状态：`LOCAL_OPERABLE_NOT_DEPLOYED`。

## 安全边界

- 网络绑定固定为 `127.0.0.1`；
- 完整 Host 必须是允许的 IPv4／IPv6 回环 authority 与合法端口；
- Mutation 必须带与 Host 完全相同的 `http:` Origin；
- Mutation 只接受 `application/json`，Body 上限 1 MiB；
- 状态与错误响应不暴露数据库／锚点绝对路径、堆栈或凭据；
- 服务端从 Web 实际显示的 memoryId、版本、状态、类型、标题、正文、scope 与按钮
  动作计算 action-specific 确认摘要；审批时重新计算并拒绝过期、伪造或动作不匹配的
  摘要，客户端不能自行声明另一个已渲染内容；
- 所有权威变化仍经过 Controller Proposal Gate；
- API 不读取 Minds Key，也不提供 Cognition 消耗路由。

回环监听本身不足以防浏览器跨站简单表单或 DNS rebinding，因此 Host、Origin 和
媒体类型三道请求级检查都是必要条件。尽管如此，本 API 没有账户认证、TLS、RBAC、
反向代理信任或远程部署模型，不得暴露到局域网或互联网。

## 启动

```bash
pnpm --filter @continuum/api build

CONTINUUM_DB_PATH=/absolute/continuum.sqlite \
CONTINUUM_JOURNAL_ANCHOR_PATH=/absolute/continuum-anchor.sqlite \
CONTINUUM_OPERATOR_USER_ID=usr_... \
CONTINUUM_WORKSPACE_ID=wsp_... \
CONTINUUM_MIND_ID=<configured-mind-id> \
node apps/api/dist/src/main.js
```

`CONTINUUM_DB_PATH`、`CONTINUUM_JOURNAL_ANCHOR_PATH` 和
`CONTINUUM_OPERATOR_USER_ID` 必需。没有 `CONTINUUM_MIND_ID` 时，Continue Work
返回 503，避免把不存在的 nil Mind 身份写入 append-only 记录。该端点仍使用零消耗
Stub Provider；真实 Minds 调用只存在于 `scripts/live-minds.ts`。

静态页面由 `apps/web/index.html` 提供。集成测试通过真实 HTTP socket 走
continue → promote → review → attention → receipts，并覆盖 Host／Origin／JSON／
大小限制与 nil Mind 失败路径。精确数量见 `docs/STATUS.md`。
