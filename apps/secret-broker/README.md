# Continuum Keychain API Channel

这是 Codex 与 Claude Code 共用的**无 Key 执行通道**：原生 Broker 在自己的
进程内读取 macOS Keychain、组装认证并调用 API；Agent 只能选择编译进
Broker 的 provider 和 operation，不能获取 Key、指定 URL/Header/HTTP 方法或
切换 Keychain 项。当前实例是 Minds；框架支持继续注册其他 API，但不伪造
未存在的 provider。

## 组件

- `native/SecretBroker.swift`：编译期 provider/operation 注册表、请求预检、
  Keychain 读取、固定上游调用、响应降敏、Socket 与最小审计。
- `native/KeychainACLManager.swift`：不读取秘密数据，只把指定 Keychain 项的可信读取
  应用切换到已安装 Broker；同一工具可把 ACL 恢复到明确指定的应用。
- `src/channel.ts`：协议、有界启动重试、二次降敏与两项通用工具。
- `src/cli.ts`：`minds` Shell 兼容入口的只读客户端；只把固定命令映射为
  Broker 已编译的 Minds GET operation，不读取 Keychain，也不接受任意进程。
- `src/mcp-server.ts`：Codex/Claude 的 stdio MCP；只暴露
  `keychain_api_status` 和 `keychain_api_call`。
- `scripts/build-secret-broker.ts`、`scripts/install-secret-broker.ts`：构建、签名、
  安装入口；`scripts/verify-secret-broker.ts` 是只读安全门。

## 安全边界

- Broker 不支持调用方自定义 Host、Header、HTTP 方法、路径、代理或
  Keychain 服务名；未知 provider/operation/参数在读 Keychain 前失败关闭。
- 返回 Socket 前移除精确 Key、敏感值以及响应值/字段名中的凭据形状；
  MCP 再执行一层不知道真实 Key 的降敏。
- Socket 目录 `0700`、Socket `0600`；请求 32 KiB、响应 1 MiB、30 次/分钟、4 并发。
- 日志只有 operation、outcome、HTTP status 与 `keyExposed=false`，不记录参数、请求体、
  响应体或异常 cause。
- 本阶段不开放 POST、消息、Conversation 创建、Equip、付费调用或记忆出站。它们需要
  后续独立的一次性、哈希绑定、限额授权票据，不能从“能使用 Key”推导出来。

## 新增 API provider

1. 所有者把 Key 存为 macOS Keychain generic password：`service` 与项目环境
   变量同名，`account` 为当前 macOS 用户；Key 不进入聊天、Shell 参数或代码。
2. 在 `ProviderDefinition`/`OperationDefinition` 中加入固定 origin、认证方式、
   effect 和参数预检；不接受 Agent 可写的动态路由清单。
3. 重新构建/安装，由所有者在 macOS 原生弹窗中把该 Keychain 项的读权
   绑定到新 Broker，然后运行验证器和一次最小只读实调。

## 本地验证

```bash
corepack pnpm --filter @continuum/secret-broker typecheck
corepack pnpm --filter @continuum/secret-broker test
corepack pnpm --filter @continuum/secret-broker build
node scripts/build-secret-broker.ts
node scripts/install-secret-broker.ts
node scripts/verify-secret-broker.ts
```

安装器从 `dist/src/cli.js` 安装
`~/Library/Application Support/ContinuumSecretBroker/client/cli.js`，并原子更新
`~/.local/bin/continuum-minds` 与受限的 `with-minds-keychain` 兼容入口。后者只转发
已登记的只读命令；`with-minds-keychain <任意进程>` 必须退出 64。

`independent_review: not_performed`
