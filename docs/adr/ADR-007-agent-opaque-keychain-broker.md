# ADR-007 — Codex / Claude Code 不可见密钥通道

> status: accepted_implemented_live_verified  
> date: 2026-08-08; revised 2026-08-09  
> scope: `macOS Keychain → native broker → Unix socket → MCP → Codex / Claude Code`

## 用户决定与目标

所有者要求 Codex 与 Claude Code 根据当前项目所需的环境名，自主使用
已存入 macOS Keychain 的 API Key 完成 API 调用；两个 Agent、MCP、Shell
子进程、日志和聊天均不能取得 Key 值。该决定授权本机通道及当前
Minds 只读实调，不自动授权付费、写入、发送、Equip、记忆出站或部署。

## 决策

不再把 Key 导出为环境变量，也不让 Codex／Claude Code 直接执行
`security find-generic-password -w`。新增一个独立编译、hardened-runtime ad-hoc 签名
的 macOS 原生 Broker：只有它能从 Keychain 读取规范服务项、加入认证并
完成网络调用。Agent 只看到一个状态工具和一个调用工具；provider、
origin、认证方式、operation、effect 和参数规则都编译在 Broker 中。

```text
macOS Keychain（service = 项目环境名，account = 当前 macOS 用户）
  → trusted application ACL：只信任已安装 Broker
  → ContinuumSecretBroker（编译期 provider/operation 注册表）
  → 0700 runtime dir + 0600 Unix socket
  → 无密钥 TypeScript client
     ├─ keychain_api_status
     └─ keychain_api_call
          ├─ Codex user-scoped stdio MCP
          └─ Claude Code user-scoped stdio MCP
```

当前唯一具体 provider 是 `minds`，只注册 `list|get|balance|usage|history`
五项 GET/read-only operation。请求不能指定 URL、Host、Header、HTTP 方法、
任意路径或 Keychain 服务名。Broker 先解析 provider/operation 并完成全部参数
预检，再读 Key；未知或恶意路由在 Keychain 访问前拒绝。成功响应离开
Broker 前降敏值和字段名，MCP 再执行一层不知道真实 Key 的降敏。

## OS 与进程边界

- 安装根、bin、client、run、log 均为所有者 `0700`；Broker 与 ACL 工具 `0500`，
  client JavaScript `0400`，LaunchAgent `0600`，Socket `0600`。
- Keychain ACL 必须**替换所有** decrypt／derive／export-clear／export-wrapped／MAC／
  sign ACL 的 trusted application；只新增一条 Broker ACL 而保留 `/usr/bin/security`
  属失败状态，服务不得启动。
- 每个 provider 的 origin/auth/path/operation 固定在签名 Broker 中；使用
  ephemeral URLSession、禁用 cookie/cache/proxy、拒绝 redirect；请求
  32 KiB、响应 1 MiB、30 次/分钟、4 并发。
- 审计日志只记录 operation、outcome、HTTP status、时间和 `keyExposed=false`，不记录
  参数、URL query、请求／响应正文、错误 cause 或凭据。
- Broker 更新会改变 designated requirement 时，必须先构建和验证新二进制，再由
  所有者通过原生 Keychain 授权把 ACL 切换到新签名；禁止覆盖后假设旧 ACL 仍有效。

## 宿主配置与旧代码处置

Codex 与 Claude Code 的 user-scoped MCP 同名为 `continuum_keychain_api`，只保存
Node、MCP 文件和 Socket 路径，不保存 Key、Keychain 服务名或认证 Header。
Claude 的无提示权限只允许两个精确工具名，不允许整个 server 或任何其他 MCP。
原有 `protocol/broker-client/tooling` 重复模块已由 `channel.ts` 取代，MCP 由
`mcp-server.ts` 承担。Shell 兼容需求由单一 `cli.ts` 显式承担：它复用同一 channel，
只映射已编译的只读 operation，不恢复把 Key 注入任意子进程的旧行为。安装面保留
`channel.js`、`cli.js`、`mcp-server.js` 三份从源码构建的客户端。

## 当前验证证据

- Codex 和 Claude Code 的 `continuum_keychain_api` user-scoped MCP 均 connected；
- Keychain 两个 secret-read ACL 均只信任已安装 Broker，连续两次读取无弹窗；
- 未知 provider 与夹带 URL 均在读 Keychain 前拒绝；
- 最终签名版本的 `minds.get` 实调 HTTP 200，证据只输出响应长度与哈希；
- Broker 正常退出后 launchd 恢复到新 PID，恢复后完整安全门通过；
- 根门 257 个正式路径、516 项测试通过。

## 不能过度声称

这是“智能体进程不可获得 Key 值”的实用隔离，不是抵抗同一 macOS 用户、root、内核、
调试器或已经获得本机交互授权的恶意程序的硬件安全模块。旧 Keychain ACL API 已被
Apple 标记 deprecated；使用它是因为现代 generic-password API 不提供按 trusted
application 原位编辑的等价接口，系统升级后必须重测。

Swift 在把认证头交给 URLSession 时不可避免地短暂构造 `Data`／`String`；原始
Keychain 缓冲区会在 `defer` 中用 `memset_s` 清零，但不能证明 Foundation 的全部内部
副本即时清零。安全主张是 Key 不跨越 Broker 进程边界，不是“进程内从未出现 Key”。

MCP 的 read-only annotation 是工具提示，不是唯一安全控制；真正的控制位于 Broker
代码内的操作 allowlist、固定 GET transport 和 Keychain ACL。本轮没有不同模型、
第三方人员或渗透团队审查：`independent_review: not_performed`。

## 恢复与回滚

本次多 provider 重构前恢复点为
`CONTINUUM-SECRET-CHANNEL-BASELINE-20260809-002351-00627311`，准确路径、文件数、
哈希、数据库／Anchor 成对验证与宿主配置副本登记在 `BACKUP_MANIFEST.md`。备份不含
任何 Key 值。回滚必须先停止 LaunchAgent，保留当前失败版本，再恢复宿主配置；Keychain
ACL 只能由所有者通过原生授权明确改回指定可信应用，不能从备份复制秘密或静默放宽。
