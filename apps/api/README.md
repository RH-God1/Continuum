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
- Colophon 提供 Workspace-scoped list/detail/events、Capsule preview、prepare 与
  execute；preview 0 权威写入，prepare 只产生有界进程内计划，execute 重新绑定
  Workspace、确认期限、服务端展示摘要和最新权威状态切片。重启会有意丢弃未执行
  计划，调用方必须重新准备；
- Colophon 路径不实例化 Minds Transport，不自动发送 Capsule、不发布、不 Equip；
  响应显式返回 `liveMindsCalls: 0` / `externalEffectsPerformed: 0`；
- Seal 实验端点提供 `POST /colophon/seals/verify`、`prepare`、`execute` 与项目级
  `GET /colophon/:projectId/seals`：verify 只读且由服务端决定验证时间；prepare 重新
  验证并绑定精确 Bundle/Trust Store/可选 Non-equivocation input/Report/展示摘要，
  execute 只在 human-only 精确
  二次确认和 Project Slice CAS 仍成立时原子追加验证摘要、Gate Receipt 与 Anchor；
- Seal 请求不会签名或读取私钥；数据库保留完整纯数据 Bundle 和报告作为审计对象，但
  不保存 Trust Store 公钥，普通列表响应也不返回 Bundle；
  它实现 ADR-010/011 的本地 JSON/Ed25519 v0.2 Profile，报告 A/N/D/T 和全部外部门；
  它不发起 WebAuthn/Steward 共同签名、不联网请求 Witness/Anchor，也不声明
  SCITT/COSE 合规、现实身份、D4/T2 或独立审查；
- 公开 Bazaar search/inspect 与 Trust Lens prepare 不需要 Key；
  `/trust-lens/prepare` 只做零权威本地预览，不再铸造确认 token。唯一的
  Cognition 消耗路由是耐久任务对 `POST .../minds-tasks/prepare` →
  `POST .../minds-tasks/confirm`（八个 task variant 全部接受）：confirm 必须
  原样回显 prepare 的四个摘要（`prepareRequestSha256`、`requestSha256`、
  `payloadSha256`、`renderedManifestSha256`）加 `authorityHead` 与单次
  `confirmationToken`，服务端重演并逐摘要重验后在同一事务建立不可变
  Preparation + Action，发送只由 API 内 Runner 执行。旧
  `POST .../trust-lens/explain` 永久 410 `paid_path_moved`，响应体给出替代
  prepare/confirm 路径。API 进程不读取 Key；Key 值永不进入
  Web、进程环境、日志或数据库。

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
Stub Provider。

要启用 Personal Trust Lens 的真实 Ask Mind，必须运行已经安装且通过当前
trusted-application ACL 验证的 `ContinuumSecretBroker`，并确保 active
`WorkspaceOperatorBinding` 与 `MindsPrincipalBinding` 都绑定同一操作者、座席允许
`explanation`。`CONTINUUM_SECRET_BROKER_SOCKET` 可选地指定绝对 Socket 路径；
`CONTINUUM_MIN_COGNITION_FLOOR` 与 `CONTINUUM_MAX_LIVE_CALLS_PER_DAY` 控制余额
下限和 24 小时完成上限。API 启动时会主动移除继承的
`MINDS_BUILDER_API_KEY`／`BUILDER_API_KEY`；不要把 Key 写进命令示例、Git、网页、
普通日志或 API 进程环境。

崩溃留下 STARTED-only interaction 时，浏览器路径默认禁止盲重试，也不接受环境变量
绕过。操作者必须先用受审计的 CLI 检查本地记录与 Minds 历史，再按 CLI 的精确
interaction 恢复流程处理；旧审计不会被删除或伪造成失败。

静态页面由 `apps/web/index.html` 提供。集成测试通过真实 HTTP socket 走
continue → promote → review → attention → receipts，并覆盖 Host／Origin／JSON／
大小限制与 nil Mind 失败路径；Trust Lens 集成覆盖无 Key 降级、prepare、一次解释、
确认窗口内授权、窗口外拒绝、并发消费串行化、Broker 读／外部效果分道、SQLite
原子记录和同 requestId 零重复消费回放。Colophon 集成覆盖项目创建、0 写入
Capsule preview、人工披露回执、贡献/派生、审批、边界复核、发布观察、recall、
争议、跨 Workspace execute 拒绝与同一确认的一次性消费。Seal 集成另覆盖只读验证
0 写、未来/非 canonical/跨范围 Bundle 与畸形 Non-equivocation input 拒绝、prepare 后
状态漂移、精确确认、原子导入、
重放拒绝以及列表/API 不返回 Trust Store 公钥或原 Bundle。精确数量见
`docs/STATUS.md`。
